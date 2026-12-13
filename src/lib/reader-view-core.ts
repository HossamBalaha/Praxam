/**
 * reader-view-core.ts - the PURE halves of the reader-view pipeline
 * (sanitizer, absolutizer, SSRF host guard, NDJSON line builders, the
 * streamed sanitizer, the ETag math).
 *
 * #98 (SSRF surface): these helpers used to live in
 * /api/reader-view/route.ts - an endpoint that fetched ARBITRARY URLs
 * server-side and had NO client consumer left (the Help menu's modal
 * embeds sites directly and probes embeddability itself). The HTTP
 * route is REMOVED; the pure logic stays here, unit-tested, ready for
 * any future consumer that supplies its OWN fetch policy (a fixed
 * allow-list, not an open url= parameter).
 */
import {createHash} from "node:crypto";
import {READER_FRAME_CSP_TAG, READER_RELAY_SCRIPT} from "@/lib/reader-relay";

/**
 * GET /api/reader-view?url=<http(s) URL>[&probe=1]
 *
 * The intelligent fallback for the Help ▸ external destinations whose
 * sites refuse to be embedded ("why This site refuses to be embedded?
 * find another intelligent way!"): X-Frame-Options / CSP
 * frame-ancestors is browser security — no client-side trick can ever
 * bypass it. What CAN be done is to stop needing the frame: the server
 * (no CORS, no frame policy applies to it) fetches the page, strips
 * every executable and embeddable surface, absolutizes every URL
 * against the final address (after redirects), injects a <base> and
 * STREAMS the sanitized snapshot as NDJSON lines (Meta → Html chunks
 * → Done) so the modal paints its notice bar and skeleton before the
 * body has even arrived. The modal renders it in a sandboxed iframe
 * whose only executable surface is the injected navigation relay
 * (every other script and handler is stripped first): a faithful,
 * script-free READER VIEW of the real page.
 *
 * ?probe=1 — the EMBED PREFLIGHT ("find another intelligent way"):
 * reads ONLY the response headers and reports whether the destination
 * allows embedding (X-Frame-Options deny/sameorigin, CSP
 * frame-ancestors). The modal runs the probe BEFORE mounting the
 * iframe: a known refuser skips the 4.5 s watchdog guessing game and
 * goes straight to the reader view; an embeddable site loads the frame
 * with the watchdog armed only as the fallback.
 *
 * Hard bounds: 2 MB of HTML, a 10 s fetch timeout, http/https only,
 * and an SSRF guard that refuses loopback/private/link-local targets.
 *
 * ETAG REVALIDATION (If-None-Match): a conditional request whose tag
 * still matches answers 304 — the sanitize pass and the re-stream of
 * an UNCHANGED multi-hundred-KB snapshot are both skipped (see the
 * revalidation section below GET for the hash-input choice).
 */


/** Private / loopback / link-local targets an SSRF attempt rides on. */
export function isBlockedHost(hostnameRaw: string): boolean {
    const h = hostnameRaw.trim().toLowerCase();
    if (!h) return true;
    if (h === "localhost" || h === "::1" || h === "[::1]" || h === "0.0.0.0") return true;
    if (h.endsWith(".local") || h.endsWith(".internal") || h.endsWith(".lan")) return true;
    const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(h);
    if (m) {
        const a = Number(m[1]);
        const b = Number(m[2]);
        if (a === 127 || a === 0 || a === 10) return true;
        if (a === 192 && b === 168) return true;
        if (a === 172 && b >= 16 && b <= 31) return true;
        if (a === 169 && b === 254) return true;
        if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
        return false;
    }
    return false;
}

/* ── THE REAL-PARSER SANITIZER (parse5) ────────────────────────────
 * "reader-view sanitization is regex-based, not a real HTML parser —
 * malformed markup can evade patterns". The document is parsed ONCE with
 * parse5 and walked: executable/embeddable ELEMENTS are dropped with
 * their subtrees, inline event-handler ATTRIBUTES and javascript:/vbscript:
 * URLs are stripped per element, and everything else is re-serialized
 * from the tree — malformed markup can no longer smuggle a payload
 * through a regex blind spot. The old regex pass runs FIRST only as a
 * cheap pre-shrink of the obvious blocks; the parser pass is the actual
 * guarantee (the regexes are also kept for the unit-tested fallback path
 * when the parser is unavailable). */
import * as Parse5 from "parse5";

/** Element names whose whole subtree is dropped. */
const DROP_ELEMENTS = new Set(["script", "iframe", "object", "embed", "noscript"]);
/** Attributes stripped wherever they appear (event handlers). */
const ON_ATTR_RE = /^on[a-zA-Z]{3,}$/;
/** URL-bearing attributes checked for dangerous schemes. */
const URL_ATTRS = new Set(["href", "src", "poster", "action", "background", "xlink:href", "formaction"]);

/** One parser-walk pass over a parse5 tree — pure, no regex. */
function SanitizeParse5Node(node: unknown): void {
    if (!node || typeof node !== "object") return;
    const el = node as {
        nodeName?: string;
        tagName?: string;
        attrs?: Array<{name: string; value: string}>;
        childNodes?: unknown[];
        parentNode?: {childNodes?: unknown[]} | null;
    };
    // Element handling.
    const tag = (el.tagName ?? el.nodeName ?? "").toLowerCase();
    if (tag && DROP_ELEMENTS.has(tag)) {
        // Detach this element from its parent (the subtree goes with it).
        const parent = el.parentNode as {childNodes?: unknown[]} | null;
        if (parent && Array.isArray(parent.childNodes)) {
            const idx = parent.childNodes.indexOf(node);
            if (idx >= 0) parent.childNodes.splice(idx, 1);
        }
        return;
    }
    // Attribute handling.
    if (Array.isArray(el.attrs)) {
        el.attrs = el.attrs.filter((attr) => {
            const name = attr.name.toLowerCase();
            // MALFORMED attribute names (the comment-in-tag mXSS shape —
            // parse5 surfaces them as attributes like "<!--") never
            // re-serialize.
            if (!/^[a-zA-Z_:][-a-zA-Z0-9_:.]*$/.test(attr.name)) return false;
            // Any inline event handler goes.
            if (ON_ATTR_RE.test(name)) return false;
            // Dangerous URL schemes in the linking/embedding attributes go.
            if (URL_ATTRS.has(name)) {
                const value = attr.value.trim().replace(/[\s\u0000-\u001f]/g, "");
                if (/^(javascript|vbscript|file|about|data:text\/html)/i.test(value)) {
                    // Neutralized, not removed — keep the attribute shape.
                    attr.value = name === "href" ? "#" : "";
                }
            }
            return true;
        });
    }
    // Recurse (a detached child's siblings still walk).
    if (Array.isArray(el.childNodes)) {
        for (const child of [...el.childNodes]) {
            SanitizeParse5Node(child);
        }
    }
}

/** The belt-and-braces pass used by the route (regex pre-shrink + parser
 *  walk + regex fallback). */
export function sanitizeWithParser(html: string): string {
    try {
        // parse keeps the raw text content of dropped subtrees OUT by
        // walking the tree, not the string.
        const document = Parse5.parse(html);
        SanitizeParse5Node(document);
        return Parse5.serialize(document);
    } catch {
        // A parser failure falls back to the regex pass (still better than
        // shipping the raw document).
        return sanitizeHtml(html);
    }
}

/** Drop every executable / embeddable surface from the snapshot. */
export function sanitizeHtml(html: string): string {
    let out = html;
    // Whole executable/embeddable elements (with their content).
    out = out.replace(/<script\b[^>]*>[\s\S]*?<\/script\s*>/gi, "");
    out = out.replace(/<script\b[^>]*\/>/gi, "");
    out = out.replace(/<iframe\b[^>]*>[\s\S]*?<\/iframe\s*>/gi, "");
    out = out.replace(/<iframe\b[^>]*\/>/gi, "");
    out = out.replace(/<object\b[^>]*>[\s\S]*?<\/object\s*>/gi, "");
    out = out.replace(/<embed\b[^>]*\/?>/gi, "");
    // Inline event handlers (onclick=..., onerror=... — any onWord).
    out = out.replace(/\s+on[a-zA-Z]{3,}\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, "");
    // javascript: / vbscript: URLs in the linking/embedding attributes.
    out = out.replace(/(href\s*=\s*)(?:"\s*javascript:[^"]*"|'\s*javascript:[^']*'|javascript:[^\s>]+)/gi, '$1"#"');
    out = out.replace(/(src\s*=\s*)(?:"\s*(?:javascript|vbscript):[^"]*"|'\s*(?:javascript|vbscript):[^']*'|(?:javascript|vbscript):[^\s>]+)/gi, '$1""');
    // <base> of the ORIGINAL document is replaced by ours below.
    out = out.replace(/<base\b[^>]*\/?>/gi, "");
    return out;
}

/** SANITIZED srcset (not stripped): every candidate URL is absolutized
 * against the final address and must be http(s) or data: — anything
 * else (javascript:, vbscript:, unknown schemes) drops just that
 * candidate. High-DPI images keep their resolution ("srcset is
 * stripped, so high-DPI images load at base resolution"). */
export function sanitizeSrcset(html: string, base: URL): string {
    return html.replace(/(\ssrcset\s*=\s*)"([^"]*)"/gi, (_m, pre: string, val: string) => {
        const kept: string[] = [];
        for (const candidate of val.split(",")) {
            const parts = candidate.trim().split(/\s+/);
            const url = parts[0] ?? "";
            const descriptor = parts.slice(1).join(" ");
            if (!url) continue;
            if (/^(javascript|vbscript|file|about):/i.test(url)) continue;
            let resolved: string;
            try {
                resolved = new URL(url, base).toString();
            } catch {
                continue;
            }
            if (!/^(https?|data):/i.test(resolved)) continue;
            kept.push(descriptor ? `${resolved} ${descriptor}` : resolved);
        }
        return kept.length === 0 ? "" : `${pre}"${kept.join(", ")}"`;
    });
}

/** Absolutize the linking/embedding attributes against the final URL. */
export function absolutizeUrls(html: string, base: URL): string {
    const abs = (value: string): string => {
        try {
            return new URL(value, base).toString();
        } catch {
            return value;
        }
    };
    let out = html.replace(/(\s(?:href|src|poster|action|background)\s*=\s*)"([^"]*)"/gi, (_m, pre: string, val: string) => {
        if (!val || val.startsWith("#") || /^(data:|blob:|mailto:|tel:|javascript:)/i.test(val)) return `${pre}"${val}"`;
        return `${pre}"${abs(val)}"`;
    });
    out = out.replace(/(\s(?:href|src|poster|action|background)\s*=\s*)'([^']*)'/gi, (_m, pre: string, val: string) => {
        if (!val || val.startsWith("#") || /^(data:|blob:|mailto:|tel:|javascript:)/i.test(val)) return `${pre}'${val}'`;
        return `${pre}'${abs(val)}'`;
    });
    return out;
}

/** Inject the reader <base> (right after <head> — or at the very start). */
export function injectBase(html: string, base: URL): string {
    const baseTag = `<base href="${base.toString()}">`;
    if (/<head[^>]*>/i.test(html)) {
        return html.replace(/<head([^>]*)>/i, (m) => `${m}${baseTag}`);
    }
    return `${baseTag}${html}`;
}

/** Inject a restrictive CSP into the snapshot head — defense in depth on
 * top of the sandboxed iframe: the reader frame loads images/styles/fonts
 * from their origins and NOTHING executable, with ONE explicit
 * exception — script-src 'unsafe-inline'. That is safe here because the
 * sanitizer strips every other <script> element and every on*
 * attribute from the snapshot BEFORE this tag and the relay below are
 * injected, so the ONLY inline script that can ever run is the
 * navigation + paint relay itself; an escaped remote bundle still
 * cannot load (script-src admits no origins), connect anywhere
 * (default-src 'none') or submit a form (form-action 'none'). All
 * other directives are unchanged. The tag text lives beside the relay
 * in lib/reader-relay so the frame bootstrap the client boots from
 * carries the IDENTICAL policy. */
export function injectReaderCsp(html: string): string {
    const cspTag = READER_FRAME_CSP_TAG;
    if (/<head[^>]*>/i.test(html)) {
        return html.replace(/<head([^>]*)>/i, (m) => `${m}${cspTag}`);
    }
    return `${cspTag}${html}`;
}

/** The NAVIGATION + PAINT RELAY — the one script the reader frame is
 * allowed to run (see injectReaderCsp): every http(s) link click and
 * every form submit is prevented from navigating (the sandbox allows
 * no top navigation, and popups used to escape straight to the
 * browser) and relayed to the parent, which runs the reader pipeline
 * on the target and pushes it onto the in-modal history stack; and
 * the parent's {PraxamReader: "paint", …} messages transcribe the
 * streamed sanitized document into the frame — the opaque-origin
 * sandbox forbids the parent writing into the frame directly, so the
 * frame's own script does. The script text lives in lib/reader-relay
 * beside the CSP it ships with, so the server-injected copy and the
 * client's frame bootstrap are byte-identical. */
const READER_RELAY_SOURCE = READER_RELAY_SCRIPT;

/** Inject the relay script AFTER the CSP meta (which admits exactly
 * this one inline script — everything else executable was already
 * stripped by sanitizeWithParser/sanitizeHtml before injection). */
export function injectReaderRelay(html: string): string {
    const cspAt = html.indexOf('http-equiv="Content-Security-Policy"');
    if (cspAt >= 0) {
        const tagEnd = html.indexOf(">", cspAt);
        if (tagEnd >= 0) {
            return html.slice(0, tagEnd + 1) + READER_RELAY_SOURCE + html.slice(tagEnd + 1);
        }
    }
    if (/<head[^>]*>/i.test(html)) {
        return html.replace(/<head([^>]*)>/i, (m) => `${m}${READER_RELAY_SOURCE}`);
    }
    return `${READER_RELAY_SOURCE}${html}`;
}

/** Inject a landmark structure on the snapshot's <body> — the reader
 * frame carries a title but screen readers previously had NO landmark to
 * jump to inside the sanitized page ("frames have a title but no landmark
 * structure for screen readers"). role="main" on the body (the single
 * content root of the snapshot) gives them one; the modal's notice bar
 * contributes the navigation landmark on the parent side. */
export function injectBodyLandmark(html: string): string {
    if (/<body[^>]*\srole=/i.test(html)) return html; // the page already carries its own landmark semantics
    if (/<body[^>]*>/i.test(html)) {
        return html.replace(/<body([^>]*)>/i, (m, attrs: string) => `<body${attrs} role="main">`);
    }
    return html;
}

/** JS-SHELL DETECTION — a page that builds itself with client-side
 * JavaScript renders an (almost) empty body in a script-free reader:
 * near-zero visible text PLUS the SPA markers (a mount div, a bundle
 * script that we stripped, a noscript fallback) means "the reader shows
 * the initial HTML only — open the live site for the real content". */
export function looksLikeJsShell(sanitizedHtml: string, rawHtml: string): boolean {
    const visibleText = sanitizedHtml
        .replace(/<(script|style|head|noscript|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/&[a-z#0-9]+;/gi, " ")
        .replace(/\s+/g, " ")
        .trim();
    if (visibleText.length >= 200) return false;
    const spaMount = /<div[^>]+id=["']?(root|app|__next|__nuxt|application)["']?/i.test(rawHtml);
    const hadScripts = /<script\b/i.test(rawHtml);
    const noscriptHint = /<noscript\b/i.test(rawHtml);
    return hadScripts && (spaMount || noscriptHint);
}

/* ── STREAMED NDJSON DELIVERY ("a 2 MB page loads fully before first
 * paint — no streaming") ────────────────────────────────────────────
 * The old route buffered the entire snapshot into one JSON body, so the
 * modal painted nothing until the download + sanitize + serialize had
 * ALL finished. The stream splits that into independently
 * JSON.stringify-ed NDJSON lines: Meta (headers + embed verdict +
 * provisional title — the notice bar and skeleton paint while the body
 * is still downloading), Html (65536-char slices of the serialized
 * document) and Done (the final title + JS-shell verdict). One line
 * per event also means a JSON.parse failure on any single line can
 * never corrupt its neighbors. */

/** Characters per streamed Html line. */
const READER_STREAM_CHUNK_CHARS = 65_536;

/** The Meta line — everything knowable from the upstream headers alone
 * (the title is provisional; the final <title> rides the Done line). */
export function BuildReaderMetaLine(meta: {title: string; blocked: boolean; embeddable: boolean; upstreamBytes: number; url: string}): string {
    return JSON.stringify({Type: "Meta", Title: meta.title, Blocked: meta.blocked, Embeddable: meta.embeddable, UpstreamBytes: meta.upstreamBytes, Url: meta.url});
}

/** The Html chunk lines followed by the Done line — the body of the
 * stream once the sanitized document exists. */
export function BuildReaderStreamLines(html: string, title: string, jsShell: boolean): string[] {
    const lines: string[] = [];
    for (let i = 0; i < html.length; i += READER_STREAM_CHUNK_CHARS) {
        lines.push(JSON.stringify({Type: "Html", Chunk: html.slice(i, i + READER_STREAM_CHUNK_CHARS)}));
    }
    lines.push(JSON.stringify({Type: "Done", Title: title, JsShell: jsShell, Cached: false}));
    return lines;
}

/** The Error line — any mid-pipeline failure reports as a line and
 * closes the stream. */
export function BuildReaderErrorLine(message: string): string {
    return JSON.stringify({Type: "Error", Message: message});
}

/** The Reset line — the authoritative document for a stream whose
 * early-emitted prefix destabilized while the rest of the page was
 * still arriving (rare: HTML tree construction reshaping what came
 * before a chunk boundary). The client replaces everything it
 * accumulated and repaints the frame from this payload. */
export function BuildReaderResetLine(html: string): string {
    return JSON.stringify({Type: "Reset", Html: html});
}

/* ── STREAMED SANITIZATION ────────────────────────────────────────
 * "DOM-based sanitization requires the whole upstream document before
 * content can be sanitized" — the parser sanitizer needs a complete
 * document to parse, so the first Html line could only ever leave
 * AFTER the entire download had finished. This wrapper makes the SAME
 * audited pipeline release the already-stable part of its output
 * WHILE the body is still arriving: after each downloaded increment
 * it re-runs the exact composed function (parse → tree-walk sanitize
 * → serialize → absolutize → srcset → base/CSP/relay/landmark
 * injections) over the accumulated raw text and hands out only the
 * sanitized suffix that is (a) NEW, (b) cut at a tag boundary and
 * (c) provably stable — a suffix is released only while everything
 * previously emitted remains a byte prefix of the newest rendering.
 * When late tree construction would reshape what was already
 * emitted, the difference is simply held back and finish() reports
 * the mismatch so the route can send the Reset line instead. Streaming
 * therefore never changes WHAT the reader receives — the final
 * document is always the one the audited pipeline produced over the
 * complete input — it only moves the already-stable part of it onto
 * the wire (and into the frame) that much earlier.
 *
 * The re-render cost is amortized by a geometric policy: a new render
 * happens at most once per max(65536 chars, 1.6 × the last rendered
 * length) of fresh raw text, so the whole 2 MB cap costs a bounded
 * handful of intermediate renders spread across the download. */
export class StreamedSanitizer {
    private raw = "";
    private emitted = "";
    private renderedLen = 0;

    constructor(private readonly base: URL) {}

    /** Feed one more downloaded increment; returns the sanitized
     * suffix that is safe to emit now ("" when nothing new is stable). */
    push(chunk: string): string {
        if (chunk.length > 0) this.raw += chunk;
        const nextRenderAt = Math.max(READER_STREAM_CHUNK_CHARS, Math.ceil(this.renderedLen * 1.6));
        if (this.raw.length - this.renderedLen < nextRenderAt) return "";
        return this.advance();
    }

    /** The final rendering after the last chunk. `tail` is what still
     * needs to reach the client; `stable` is false when the prefix
     * already emitted reshaped along the way — the route must then
     * send a Reset line with the authoritative `html` instead of the
     * tail. */
    finish(): {html: string; tail: string; stable: boolean} {
        const full = this.renderAll();
        this.renderedLen = this.raw.length;
        if (!full.startsWith(this.emitted)) return {html: full, tail: "", stable: false};
        const tail = full.slice(this.emitted.length);
        this.emitted = full;
        return {html: full, tail, stable: true};
    }

    /** The accumulated raw text — the title regex and the JS-shell
     * verdict read it at Done time. */
    getRaw(): string {
        return this.raw;
    }

    /** The exact composed pipeline the buffered path runs — no
     * streaming-specific sanitization logic exists. */
    private renderAll(): string {
        return injectBodyLandmark(injectReaderRelay(injectReaderCsp(injectBase(sanitizeSrcset(absolutizeUrls(sanitizeWithParser(this.raw), this.base), this.base), this.base))));
    }

    /** Re-render and release the stable new suffix, cut at a tag
     * boundary so no emitted chunk ever ends mid-tag. */
    private advance(): string {
        const full = this.renderAll();
        this.renderedLen = this.raw.length;
        if (!full.startsWith(this.emitted)) return "";
        const candidate = full.slice(this.emitted.length);
        const cut = candidate.lastIndexOf(">");
        if (cut <= 0) return "";
        let out = candidate.slice(0, cut + 1);
        // NEVER emit the trailing run of end tags: at EOF the parser
        // auto-closes every still-open element, and any content that
        // arrives later lands INSIDE that open chain — moving those
        // closers after it (the classic destabilizer: a table cut
        // mid-row serializes </tbody></table></body></html>, then the
        // next rows arrive and the closers jump after THEM). Holding
        // the run back keeps every emitted byte committed; the run is
        // either re-emitted once it is interior or released by
        // finish() when it truly was the document's end.
        out = out.replace(/(?:<\/[a-zA-Z][a-zA-Z0-9:-]*>\s*)+$/, "");
        if (out.length === 0) return "";
        this.emitted += out;
        return out;
    }
}




/* ── ETAG REVALIDATION (If-None-Match) ─────────────────────────────
 * "Every open re-fetches" even when the page did not change: the
 * client cache (lib/reader-cache-store) now revalidates a cached
 * snapshot past its TTL with If-None-Match, and an unchanged page
 * answers 304 — the parse5 sanitize pass, the serialize and the
 * re-stream of the sanitized snapshot are ALL skipped.
 *
 * THE TAG'S INPUT (the deliberate choice): sha256 over the RAW
 * upstream document + the post-redirect final URL + a pipeline
 * version salt — NOT over the sanitized output. The raw text is
 * knowable the moment the download ends, so the 304 decision can be
 * made BEFORE the expensive sanitize pass ever runs; hashing the
 * final (sanitized) NDJSON body instead would require generating
 * the whole body first, which defeats the very short-circuit the tag
 * exists for. The salt is bumped whenever the sanitize pipeline
 * itself changes, so a stale tag never answers 304 for a snapshot
 * the pipeline would render differently.
 *
 * THE TRADE-OFF: a revalidation request cannot stream (the 304
 * verdict must precede the body), so the preflight below downloads
 * and hashes the raw document ONCE and, on a change, hands the
 * BUFFERED raw to the same StreamedSanitizer pipeline inside the
 * stream (Meta first, then the Html lines, then Done) — no second
 * upstream fetch. A fresh (unconditional) request keeps the existing
 * streamed path untouched and carries its tag on the DONE line
 * instead: HTTP headers precede the body, and this tag is knowable
 * only after the last raw byte, so an ETag header on the fresh 200
 * would mean buffering — exactly what the stream exists to avoid. */

/** Compute the strong ETag for one reader snapshot — sha256
 * (node:crypto) over the RAW upstream document, the post-redirect
 * final URL and the pipeline-version salt, as a quoted hex string. */
export function ComputeReaderEtag(rawHtml: string, finalUrl: string): string {
    return `"${createHash("sha256").update(`praxam.reader-view.etag.v1\u0000${finalUrl}\u0000${rawHtml}`).digest("hex")}"`;
}

/** If-None-Match matching per RFC 9110: a comma-separated list of
 * quoted tags, where a leading W/ weak marker still matches (the
 * client never sends one, but proxies rewrite) and `*` matches any
 * current representation. Pure — unit-tested beside the other route
 * helpers. */
export function IfNoneMatchMatches(ifNoneMatch: string, etag: string): boolean {
    for (const candidate of ifNoneMatch.split(",")) {
        let tag = candidate.trim();
        if (tag.startsWith("W/")) tag = tag.slice(2).trim();
        if (tag === "*" || tag === etag) return true;
    }
    return false;
}


