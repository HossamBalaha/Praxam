/**
 * RENDER-PAGE CORE — the pure halves of /api/render-page (the
 * server-side page renderer): the URL guard (SSRF: the route must
 * NEVER proxy localhost / private / link-local targets) and the
 * output serializer (strip scripts, inline event handlers and
 * external resource loads from the rendered DOM before it ships).
 *
 * The renderer itself (jsdom, an OPTIONAL dependency loaded through a
 * guarded dynamic import) lives in the route; everything testable
 * without a DOM lives here.
 */
import * as Parse5 from "parse5";
import {isBlockedHost} from "@/lib/reader-view-core";

/** The render fetch ceiling (mirrors the http-proxy hardening). */
export const RENDER_MAX_BODY_BYTES = 2 * 1024 * 1024;
/** The inline-script evaluation budget inside jsdom. */
export const RENDER_SCRIPT_BUDGET_MS = 3_000;

/** The guard's verdict. */
export type UrlGuardResult =
    | {ok: true; url: URL}
    | {ok: false; error: string};

/** Guard a requested URL — PURE: http(s) only, and the SSRF rule the
 *  reader-view pipeline already enforces (loopback / private /
 *  link-local / CGNAT / .local hosts are refused BEFORE any fetch).
 *  Mirrors the documented CSP posture: this route must never proxy
 *  localhost or private IPs. */
export function guardRenderUrl(raw: string): UrlGuardResult {
    const trimmed = raw.trim();
    if (!trimmed) return {ok: false, error: "A url is required."};
    let parsed: URL;
    try {
        parsed = new URL(trimmed);
    } catch {
        return {ok: false, error: `Invalid URL: ${trimmed.slice(0, 200)}`};
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return {ok: false, error: `Scheme ${parsed.protocol} is not allowed — use http or https.`};
    }
    if (isBlockedHost(parsed.hostname)) {
        return {
            ok: false,
            error: `Refusing to render ${parsed.hostname} — localhost and private-network addresses are blocked on this route.`,
        };
    }
    return {ok: true, url: parsed};
}

/* ── The serializer — strip every executable / loading surface ──── */

/** Elements whose whole subtree is dropped (no script ships). */
const DROP_ELEMENTS = new Set(["script", "iframe", "object", "embed", "noscript"]);
/** Inline event-handler attributes (onclick, onerror, …). */
const ON_ATTR_RE = /^on[a-zA-Z]{3,}$/;
/** The attributes that trigger a LOAD when the HTML is displayed. */
const LOAD_ATTRS = new Set(["src", "srcset", "poster", "background", "data"]);

/** One parser-walk pass over a parse5 tree — pure, no regex. */
function StripParse5Node(node: unknown): void {
    if (!node || typeof node !== "object") return;
    const el = node as {
        nodeName?: string;
        tagName?: string;
        attrs?: Array<{name: string; value: string}>;
        childNodes?: unknown[];
        parentNode?: {childNodes?: unknown[]} | null;
    };
    // Element handling: executable/embeddable subtrees go entirely.
    const tag = (el.tagName ?? el.nodeName ?? "").toLowerCase();
    if (tag && DROP_ELEMENTS.has(tag)) {
        const parent = el.parentNode as {childNodes?: unknown[]} | null;
        if (parent && Array.isArray(parent.childNodes)) {
            const idx = parent.childNodes.indexOf(node);
            if (idx >= 0) parent.childNodes.splice(idx, 1);
        }
        return;
    }
    // Attribute handling: event handlers and resource loads go.
    if (Array.isArray(el.attrs)) {
        el.attrs = el.attrs.filter((attr) => {
            const name = attr.name.toLowerCase();
            if (!/^[a-zA-Z_:][-a-zA-Z0-9_:.]*$/.test(attr.name)) return false;
            if (ON_ATTR_RE.test(name)) return false;
            // External resource loads are neutralized: the attribute
            // stays (shape preserved) but points at nothing.
            if (LOAD_ATTRS.has(name)) {
                attr.value = "";
            }
            return true;
        });
    }
    // Recurse (a detached child's siblings still walk).
    if (Array.isArray(el.childNodes)) {
        for (const child of [...el.childNodes]) {
            StripParse5Node(child);
        }
    }
}

/** Serialize the rendered DOM with every script, inline handler and
 *  resource load stripped — PURE (parse5 parse → walk → serialize;
 *  the regex fallback below covers a parser failure). */
export function stripInteractiveSurfaces(html: string): string {
    try {
        const document = Parse5.parse(html);
        StripParse5Node(document);
        return Parse5.serialize(document);
    } catch {
        // The belt-and-braces fallback (same discipline as
        // reader-view's sanitizer): script blocks and on-attributes
        // die to regexes instead of shipping raw.
        return html
            .replace(/<script[\s\S]*?<\/script>/gi, "")
            .replace(/\son[a-zA-Z]{3,}\s*=\s*("[^"]*"|'[^']*'|[^\s>]+)/gi, "");
    }
}

/** Whether a DOM has grown past the element budget (the route refuses
 *  to render unbounded trees). PURE. */
export function domTooLarge(html: string): boolean {
    // A cheap, honest proxy: the open-tag count. 50k elements is far
    // beyond any sane page and bounds both parse and walk time.
    const openTags = html.match(/<[a-zA-Z]/g)?.length ?? 0;
    return openTags > 50_000;
}
