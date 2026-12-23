/**
 * user-css — the custom CSS snippets feature (Settings → Editor →
 * Custom CSS): a small textarea of user-authored CSS persisted under
 * its OWN versioned key (`praxam.userCss.v1`, deliberately outside the
 * Settings blob — a multi-kilobyte stylesheet would ride along inside
 * every settings save/export otherwise) and injected as ONE
 * `<style id="praxam-user-css">` element in document.head.
 *
 * The style element is appended AFTER the app's own stylesheet links
 * (last child of <head>), so the user's rules win the cascade the way
 * a hand-written override in a plain HTML page would.
 *
 * VALIDATION — CSS is inert (it cannot execute script), so no
 * sanitization of the rules themselves is attempted; the only guards
 * reject the lines that DO turn a stylesheet into a fetch surface:
 *   ▸ `@import` — a REMOTE stylesheet pull, on ONE of two lanes. A
 *     SAME-ORIGIN RELATIVE URL ("theme.css", "/static/a.css") keeps
 *     the direct browser fetch. An ABSOLUTE http(s) URL is RE-ROUTED
 *     through the app's own server-side relay (/api/http-proxy) — the
 *     browser never opens the cross-origin connection itself. SSRF
 *     POSTURE: the relay is the defense (its http/https-only scheme
 *     allowlist, its 2 MB body ceiling, its ≤ 3 redirect cap, its
 *     hop-by-hop header hygiene and its abort deadline), with the
 *     client-side caps stacked on top — at most 3 nesting levels, a
 *     32 KB cap per imported file, a fetched-file ceiling, and the
 *     expanded sheet stays under the snippet cap (60 KB). Every other
 *     scheme (`data:` / `javascript:` / `file:` / …), protocol-relative
 *     `//…`, backslash tricks and fragments keep the outright refusal
 *     with the offending line named. The imported rules are fetched
 *     at APPLY time and inlined in place of the directive (never
 *     stored).
 *   ▸ `javascript:` — a script-URL payload (legacy behaviors, data
 *     URIs carrying JS).
 * A size cap keeps a paste from blowing the localStorage quota.
 */
import * as React from "react";
import {STORAGE_PREFIX} from "@/lib/config";

/** The versioned storage key (the praxam.* key family). */
export const USER_CSS_KEY = `${STORAGE_PREFIX}.userCss.v1`;

/** The injected style element's id (also the Reset target). */
export const USER_CSS_STYLE_ID = "praxam-user-css";

/** How big the snippet may be before Apply refuses it. */
export const USER_CSS_MAX_CHARS = 60_000;

/** How big a fetched @import body may be before the expansion refuses it. */
export const USER_CSS_IMPORT_MAX_CHARS = 32_000;

/** How deep an @import chain may nest: the snippet's own imports are
 *  level 1; a file fetched at level 3 may not pull anything further. */
export const USER_CSS_IMPORT_MAX_DEPTH = 3;

/** How many files ONE expansion may fetch in total — bounds the tree
 *  fan-out the size budget alone cannot see (a file full of empty
 *  imports costs no budget bytes but would otherwise fan out without
 *  end). */
export const USER_CSS_IMPORT_MAX_FILES = 32;

/** The server-side relay path cross-origin http(s) imports are
 *  rewritten through (see resolveUserCssImportUrl — the app's own
 *  /api/http-proxy, whose allowlist + caps are the SSRF defense). */
export const USER_CSS_PROXY_IMPORT_PATH = "/api/http-proxy";

/** The outcome of validating one snippet. */
export interface UserCssValidation {
    ok: boolean;
    /** The human-readable refusal for the toast (absent when ok). */
    reason?: string;
}

/** The outcome of the apply-time @import expansion. */
export interface UserCssExpansion {
    ok: boolean;
    /** The fully inlined stylesheet (absent when the expansion refused). */
    css?: string;
    /** The human-readable refusal (absent when ok). */
    reason?: string;
}

/** One parsed @import directive: its URL spec, media tail and raw text. */
interface UserCssImportDirective {
    /** 1-based line number the directive starts on. */
    line: number;
    /** The URL spec exactly as written ("theme.css", "/static/a.css"). */
    url: string;
    /** The optional media tail ("screen and (min-width: 600px)"). */
    media: string;
    /** The directive's full raw text (replaced in place on expansion). */
    raw: string;
}

/** Matches one @import directive — url(…) or quoted-string form, an
 *  optional media tail, optional semicolon. Global on purpose: several
 *  directives may share a line. */
const USER_CSS_IMPORT_RE =
    /@import\s+(?:url\(\s*(['"]?)([^'")]*)\1\s*\)|(['"])([^'"]*)\3)\s*([^;]*)\s*;?/gi;

/** The verdict of the same-origin-relative URL policy. */
export interface UserCssImportUrlAllowed { ok: true; url: string }

export interface UserCssImportUrlRefused { ok: false; reason: string }

export type UserCssImportUrlPolicy = UserCssImportUrlAllowed | UserCssImportUrlRefused;

/**
 * The @import URL policy — PURE, with two allowed lanes. SAME-ORIGIN
 * RELATIVE URLs (document-relative "theme.css", "./theme.css",
 * "../lib/x.css", site-absolute "/static/theme.css", each with an
 * optional ?query) keep today's direct fetch. An ABSOLUTE http(s) URL
 * is REWRITTEN through the app's own relay
 * ("/api/http-proxy?url=<encoded>") so the browser's fetch stays
 * same-origin and the relay performs the actual cross-origin fetch
 * server-side under its allowlist + caps (the SSRF posture — see the
 * header and fetchUserCssImport). Refused: every other scheme (data:,
 * javascript:, file:, mailto:, … — the scheme check is generic, so
 * nothing new slips through), protocol-relative "//cdn.example/x.css",
 * backslash tricks, fragments and the empty spec.
 */
export function resolveUserCssImportUrl(spec: string): UserCssImportUrlPolicy {
    const url = (spec ?? "").trim();
    if (url.length === 0) {
        return {ok: false, reason: "the URL is empty"};
    }
    // protocol-relative URLs resolve against the page's scheme — the
    // relay allowlist needs an explicit scheme, so refuse.
    if (url.startsWith("//")) {
        return {ok: false, reason: `"${url}" is protocol-relative (starts with //) — use a full https:// URL or a same-origin relative path`};
    }
    // backslashes never appear in a sane URL and smuggle path tricks
    // on some resolvers — refuse outright on BOTH lanes.
    if (url.includes("\\")) {
        return {ok: false, reason: `"${url}" contains a backslash — backslashes are not allowed in import URLs`};
    }
    // a fragment is meaningless for a stylesheet fetch — refuse rather
    // than silently dropping it.
    if (url.includes("#")) {
        return {ok: false, reason: `"${url}" carries a fragment (#) — fragments are not allowed in import URLs`};
    }
    // control characters / angle brackets never belong in a URL.
    if (/[<>"\s]/.test(url)) {
        return {ok: false, reason: `"${url}" contains invalid characters`};
    }
    // a scheme-bearing URL: http(s) is the ONLY relayed kind — every
    // other scheme (data:, javascript:, file:, mailto:, …) keeps the
    // outright refusal, so nothing new slips through.
    const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(url);
    if (schemeMatch) {
        const scheme = schemeMatch[1]!.toLowerCase();
        if (scheme !== "http" && scheme !== "https") {
            return {ok: false, reason: `"${url}" carries the ${scheme}: scheme — only http(s) imports and same-origin relative URLs are allowed`};
        }
        // THE RELAY REWRITE: the returned URL is the app's own API path
        // with the target encoded in ?url= — a same-origin fetch for
        // the browser, a relayed (allowlisted, capped) fetch for the
        // actual cross-origin host.
        return {ok: true, url: `${USER_CSS_PROXY_IMPORT_PATH}?url=${encodeURIComponent(url)}`};
    }
    return {ok: true, url};
}

/** Collect every @import directive of a snippet with its line number.
 *  Line-based on purpose (the same tolerance the validator always had). */
function collectUserCssImports(css: string): UserCssImportDirective[] {
    const out: UserCssImportDirective[] = [];
    const lines = css.split("\n");
    for (let i = 0; i < lines.length; i++) {
        USER_CSS_IMPORT_RE.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = USER_CSS_IMPORT_RE.exec(lines[i]!)) !== null) {
            const url = (m[2] ?? m[4] ?? "").trim();
            // a bare "@import" with no url()/string body does not parse —
            // record it so the policy refuses it with the line named.
            out.push({line: i + 1, url, media: (m[5] ?? "").trim(), raw: m[0]});
        }
    }
    return out;
}

/** True when the text contains any @import directive (nesting check). */
function containsUserCssImport(text: string): boolean {
    USER_CSS_IMPORT_RE.lastIndex = 0;
    return USER_CSS_IMPORT_RE.test(text);
}

/** The injectable fetcher — tests pass a fake (no network, sync-ish);
 *  the DEFAULT one enforces same-origin + the 32 KB cap for real. */
export type UserCssImportFetcher = (url: string) => Promise<{ ok: true; text: string } | { ok: false; reason: string }>;

/** The default fetcher: a same-origin http(s) GET with a 32 KB body
 *  cap for relative imports; a RELAYED import arrives as the app's
 *  own /api/http-proxy?url=… URL and is POSTed through the relay. */
export function fetchUserCssImport(url: string): Promise<{ ok: true; text: string } | { ok: false; reason: string }> {
    if (typeof window === "undefined" || typeof fetch !== "function") {
        return Promise.resolve({ok: false, reason: "imports need a browser fetch — none is available here"});
    }
    let resolved: URL;
    try {
        resolved = new URL(url, window.location.href);
    } catch {
        return Promise.resolve({ok: false, reason: `"${url}" does not resolve against this page`});
    }
    // THE RELAY LANE: the policy rewrote a cross-origin http(s) import
    // into the app's own relay URL with the target in ?url= — POST the
    // target through the server-side relay instead of fetching the
    // host from the browser. The relay's allowlist + caps (http(s)
    // only, a 2 MB body ceiling, ≤ 3 redirects, hop-by-hop header
    // hygiene, an abort deadline) are the SSRF defense; the 32 KB
    // check below re-bounds the relay's ceiling for this feature.
    if (resolved.origin === window.location.origin && resolved.pathname.endsWith(USER_CSS_PROXY_IMPORT_PATH)) {
        const target = resolved.searchParams.get("url") ?? "";
        if (!target) {
            return Promise.resolve({ok: false, reason: "the relay URL carries no ?url= target"});
        }
        return fetch(resolved.href, {
            method: "POST",
            headers: {"content-type": "application/json"},
            body: JSON.stringify({url: target, method: "GET", timeoutMs: 15_000}),
            credentials: "omit",
        })
            .then(async (res) => {
                if (!res.ok) {
                    return {ok: false as const, reason: `the relay answered HTTP ${res.status}`};
                }
                const payload = await res.json() as {ok?: boolean; bodyText?: string; error?: string};
                if (!payload.ok || typeof payload.bodyText !== "string") {
                    return {ok: false as const, reason: `"${target}" could not be relayed (${payload.error ?? "the relay refused the import"})`};
                }
                if (payload.bodyText.length > USER_CSS_IMPORT_MAX_CHARS) {
                    return {ok: false as const, reason: `"${target}" is ${payload.bodyText.length.toLocaleString()} characters — the import cap is ${USER_CSS_IMPORT_MAX_CHARS.toLocaleString()}`};
                }
                return {ok: true as const, text: payload.bodyText};
            })
            .catch((err: unknown) => ({
                ok: false as const,
                reason: `"${target}" could not be relayed (${err instanceof Error ? err.message : "network error"})`,
            }));
    }
    // The direct lane — SAME-ORIGIN http(s) only. A cross-origin URL
    // reaching this point means the policy was bypassed somewhere:
    // refuse it (the relay lane above is the only cross-origin door).
    if (resolved.origin !== window.location.origin) {
        return Promise.resolve({ok: false, reason: `"${url}" resolves to ${resolved.origin} — cross-origin imports go through the ${USER_CSS_PROXY_IMPORT_PATH} relay`});
    }
    if (resolved.protocol !== "http:" && resolved.protocol !== "https:") {
        return Promise.resolve({ok: false, reason: `"${url}" resolves to ${resolved.protocol} — only http(s) is fetched`});
    }
    return fetch(resolved.href, {credentials: "omit"})
        .then(async (res) => {
            if (!res.ok) {
                return {ok: false as const, reason: `"${url}" answered HTTP ${res.status}`};
            }
            const text = await res.text();
            if (text.length > USER_CSS_IMPORT_MAX_CHARS) {
                return {ok: false as const, reason: `"${url}" is ${text.length.toLocaleString()} characters — the import cap is ${USER_CSS_IMPORT_MAX_CHARS.toLocaleString()}`};
            }
            return {ok: true as const, text};
        })
        .catch((err: unknown) => ({
            ok: false as const,
            reason: `"${url}" could not be fetched (${err instanceof Error ? err.message : "network error"})`,
        }));
}

/** The shared work ledger of one expansion: how many files the whole
 *  tree has fetched so far (the fan-out ceiling is tree-global). */
interface UserCssImportWork {
    fetchedFiles: number;
}

/**
 * Expand ONE text's directives at ONE depth — fetch each allowed URL,
 * inline the fetched rules IN PLACE of the directive (a media tail
 * wraps them in a matching @media block), and RECURSE for imported
 * files that themselves @import, one level deeper, until the depth
 * cap refuses. The first refusal aborts the whole tree (the apply
 * path keeps the import-free base rather than half a sheet). PURE
 * CORE + the INJECTABLE fetcher: tests stay deterministic, the
 * component passes nothing (the default fetcher applies).
 */
async function ExpandUserCssImportsAtDepth(
    css: string,
    depth: number,
    work: UserCssImportWork,
    fetcher: UserCssImportFetcher
): Promise<UserCssExpansion> {
    const directives = collectUserCssImports(css);
    if (directives.length === 0) {
        return {ok: true, css};
    }
    // fetch every directive in order — the FIRST refusal aborts (the
    // apply path keeps the import-free base rather than half a sheet).
    const inlined: string[] = [];
    // this level's running output size: the input text, plus each
    // inlined body, minus the directive it replaces — so the total
    // expanded size is refused DURING the walk, never after building
    // an oversized sheet.
    let levelChars = css.length;
    for (const directive of directives) {
        const policy = resolveUserCssImportUrl(directive.url);
        if (!policy.ok) {
            return {ok: false, reason: `Line ${directive.line}: @import ${policy.reason}.`};
        }
        // the fan-out ceiling comes FIRST so a pathological tree is
        // cut before it costs another network round-trip.
        work.fetchedFiles += 1;
        if (work.fetchedFiles > USER_CSS_IMPORT_MAX_FILES) {
            return {ok: false, reason: `Line ${directive.line}: @import "${directive.url}" pushes the expansion past the ${USER_CSS_IMPORT_MAX_FILES}-file ceiling.`};
        }
        const fetched = await fetcher(policy.url);
        if (!fetched.ok) {
            return {ok: false, reason: `Line ${directive.line}: @import ${fetched.reason}.`};
        }
        // the per-import cap is enforced HERE too (not only in the
        // default fetcher) so an injected fetcher can never smuggle an
        // unbounded body — and it bounds every recursion level's input.
        if (fetched.text.length > USER_CSS_IMPORT_MAX_CHARS) {
            return {
                ok: false,
                reason: `Line ${directive.line}: @import "${directive.url}" is ${fetched.text.length.toLocaleString()} characters — the import cap is ${USER_CSS_IMPORT_MAX_CHARS.toLocaleString()}.`,
            };
        }
        let body = fetched.text.trim();
        if (containsUserCssImport(body)) {
            // the DEPTH cap: a file fetched at the ceiling may not pull
            // anything further (the cap also bounds cyclic chains —
            // A → B → A runs out of levels, never out of stack).
            if (depth >= USER_CSS_IMPORT_MAX_DEPTH) {
                return {ok: false, reason: `Line ${directive.line}: @import "${directive.url}" pulls an import chain deeper than the ${USER_CSS_IMPORT_MAX_DEPTH}-level cap.`};
            }
            const nested = await ExpandUserCssImportsAtDepth(body, depth + 1, work, fetcher);
            if (!nested.ok || typeof nested.css !== "string") {
                return {ok: false, reason: `Line ${directive.line}: @import "${directive.url}" → ${nested.reason}`};
            }
            body = nested.css.trim();
        }
        levelChars += body.length - directive.raw.length;
        if (levelChars > USER_CSS_MAX_CHARS) {
            return {ok: false, reason: `Line ${directive.line}: @import "${directive.url}" pushes the expanded sheet past ${USER_CSS_MAX_CHARS.toLocaleString()} characters — the limit is ${USER_CSS_MAX_CHARS.toLocaleString()}.`};
        }
        inlined.push(
            directive.media
                ? `@media ${directive.media} {\n${body}\n}`
                : body
        );
    }
    // splice the inlined bodies back in, directive by directive.
    let out = css;
    for (let i = 0; i < directives.length; i++) {
        out = out.replace(directives[i]!.raw, () => inlined[i]!);
    }
    return {ok: true, css: out};
}

/**
 * Expand a snippet's @import directives — the entry point. Fetch each
 * allowed URL (same-origin direct or cross-origin through the relay —
 * the policy decides), recurse for imported files that themselves
 * @import up to USER_CSS_IMPORT_MAX_DEPTH levels, and keep the caps
 * stacked around the work: 32 KB per file, a 32-file ceiling, and the
 * expanded sheet stays under the snippet-size cap (an import chain
 * can never produce more than a paste could). PURE CORE + the
 * INJECTABLE fetcher: tests stay deterministic, the component passes
 * nothing (the default fetcher applies).
 */
export async function expandUserCssImports(
    css: string,
    fetcher: UserCssImportFetcher = fetchUserCssImport
): Promise<UserCssExpansion> {
    const expanded = await ExpandUserCssImportsAtDepth(css, 1, {fetchedFiles: 0}, fetcher);
    if (!expanded.ok || typeof expanded.css !== "string") {
        return expanded;
    }
    // the FINAL sheet (base + every inlined body) keeps the snippet
    // cap — the exact close-out of the running per-level checks.
    if (expanded.css.length > USER_CSS_MAX_CHARS) {
        return {ok: false, reason: `the expanded sheet is ${expanded.css.length.toLocaleString()} characters — the limit is ${USER_CSS_MAX_CHARS.toLocaleString()}.`};
    }
    return expanded;
}

/** Validate a snippet — PURE (no DOM, no storage; unit-testable). The
 *  size cap and the javascript: refusal are unchanged; @import lines
 *  pass when their URL satisfies the import policy (same-origin
 *  relative for the direct lane, absolute http(s) for the relay lane)
 *  and are refused (line named) otherwise. */
export function validateUserCss(css: string): UserCssValidation {
    if (css.length > USER_CSS_MAX_CHARS) {
        return {
            ok: false,
            reason: `The snippet is ${css.length.toLocaleString()} characters — the limit is ${USER_CSS_MAX_CHARS.toLocaleString()}.`,
        };
    }
    const lines = css.split("\n");
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!.toLowerCase();
        if (line.includes("@import")) {
            // the URL policy decides — a same-origin relative import
            // fetches directly and an absolute http(s) import goes
            // through the relay (both expanded at apply time); every
            // other shape refuses.
            const directives = collectUserCssImports(lines[i]!);
            for (const directive of directives) {
                const policy = resolveUserCssImportUrl(directive.url);
                if (!policy.ok) {
                    return {
                        ok: false,
                        reason: `Line ${i + 1}: @import is not allowed for "${directive.url}" — ${policy.reason} (paste the rules into the snippet instead).`,
                    };
                }
            }
            // a line that says @import but parses to no directive at all
            // (bare keyword, malformed url()) keeps today's refusal.
            if (directives.length === 0) {
                return {
                    ok: false,
                    reason: `Line ${i + 1}: @import is not allowed — paste the imported rules into the snippet instead.`,
                };
            }
        }
        if (line.includes("javascript:")) {
            return {
                ok: false,
                reason: `Line ${i + 1}: javascript: URLs are not allowed.`,
            };
        }
    }
    return {ok: true};
}

/** Read the persisted snippet (safe: missing/corrupt/no window → ""). */
export function loadUserCss(): string {
    if (typeof window === "undefined") return "";
    try {
        const raw = window.localStorage.getItem(USER_CSS_KEY);
        return typeof raw === "string" ? raw.slice(0, USER_CSS_MAX_CHARS) : "";
    } catch {
        return "";
    }
}

/** Persist the snippet (best-effort — a blocked write keeps the live
 *  style element working for this session). */
export function saveUserCss(css: string): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(USER_CSS_KEY, css.slice(0, USER_CSS_MAX_CHARS));
    } catch { /* quota or private mode — ignore */
    }
}

/** Apply-sequence token — a newer apply/clear supersedes any expansion
 *  still in flight (the late completion is dropped, never re-applied). */
let userCssApplySeq = 0;

/** Remove every @import directive from a snippet (the BASE text the
 *  style element carries while the imports are being fetched). */
function stripUserCssImports(css: string): string {
    let out = css;
    for (const directive of collectUserCssImports(css)) {
        out = out.replace(directive.raw, () => "");
    }
    return out;
}

/** Inject (or replace / remove) the user's style element. An empty
 *  snippet removes it. Returns true when document.head was touched.
 *
 *  @import directives (already policy-validated by validateUserCss)
 *  are handled at APPLY time: the import-free base applies
 *  synchronously, then the imported rules are fetched (same-origin
 *  direct or cross-origin through the relay; ≤ 3 nesting levels, a
 *  32 KB cap per file, the expanded sheet under the snippet cap — see
 *  expandUserCssImports) and the element's text is swapped to the
 *  FULLY INLINED sheet when they land. The STORED snippet keeps the
 *  directives; only the live style element ever sees the fetched rules. */
export function applyUserCss(css: string): boolean {
    if (typeof document === "undefined") return false;
    try {
        // bump the sequence FIRST so a pending older expansion dies.
        const seq = ++userCssApplySeq;
        const existing = document.getElementById(USER_CSS_STYLE_ID);
        const text = css.trim();
        if (!text) {
            if (existing) existing.remove();
            return true;
        }
        let el = existing as HTMLStyleElement | null;
        if (!el) {
            el = document.createElement("style");
            el.id = USER_CSS_STYLE_ID;
            // Appended LAST so the user's declarations win the cascade.
            document.head.appendChild(el);
        }
        const directives = collectUserCssImports(text);
        if (directives.length === 0) {
            el.textContent = text;
            return true;
        }
        // the base (directive-free) sheet applies NOW; the imported rules
        // inline into the SAME element once the fetch resolves.
        el.textContent = stripUserCssImports(text).trim();
        void expandUserCssImports(text).then((expanded) => {
            if (seq !== userCssApplySeq) return; // superseded — drop it
            const live = document.getElementById(USER_CSS_STYLE_ID) as HTMLStyleElement | null;
            if (!live) return; // cleared meanwhile
            if (expanded.ok && expanded.css) {
                live.textContent = expanded.css.trim();
            } else {
                // the base stays applied; the refusal is surfaced for
                // diagnostics (validation already caught the policy cases).
                console.warn(`[user-css] @import expansion kept the base sheet: ${expanded.reason ?? "unknown reason"}`);
            }
        });
        return true;
    } catch {
        return false;
    }
}

/** Reset: remove the style element AND the persisted snippet. */
export function clearUserCss(): void {
    applyUserCss("");
    if (typeof window === "undefined") return;
    try {
        window.localStorage.removeItem(USER_CSS_KEY);
    } catch { /* blocked storage — the live element is gone either way */
    }
}

/**
 * The boot hook — mounted once in the IDE root, right next to the
 * interface-theme application point, so the stored snippet paints with
 * the theme on every app mount (and a Reset-empty storage paints
 * nothing). Takes no reactive deps on purpose: Apply/Reset own the
 * live element, the boot only seeds it.
 */
export function useUserCssBoot(): void {
    React.useEffect(() => {
        applyUserCss(loadUserCss());
    }, []);
}
