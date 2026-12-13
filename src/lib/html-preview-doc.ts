"use client";

import * as React from "react";
import {decodeSlug, encodeSlug} from "@/lib/slug-codec";

/**
 * html-preview-doc.ts — the srcDoc builder for the FILE VIEWER's HTML
 * preview (read mode + edit-mode live preview).
 *
 * The viewer's sandboxed iframe renders the HTML through srcDoc, where
 * RELATIVE URLs resolve against the APP — so `<link href="styles.css"
 * rel="stylesheet">` silently loaded nothing. This module fixes that:
 *
 *  • every relative `<link rel="stylesheet">` is resolved against the
 *    HTML file's own folder, FETCHED through /api/file, and INLINED as
 *    a `<style data-praxam-src="…">` block — the preview shows the
 *    linked CSS exactly as the browser would;
 *  • relative `url(...)` references INSIDE that CSS are rewritten to
 *    /api/file URLs so fonts and images load too;
 *  • relative src/href on media tags (<img>, <script>, <video>,
 *    <audio>, <source>, <track>) are rewritten to /api/file URLs;
 *  • absolute URLs (http(s):, data:, //, #, ?) stay untouched.
 *
 * The build is async (the CSS fetch), so the hook returns the LAST
 * completed document — the raw HTML renders immediately and the
 * linked-styles version replaces it the moment it lands.
 */

/** True when the URL must stay untouched (absolute / inline forms). */
function isExternalUrl(val: string): boolean {
    const lower = val.toLowerCase();
    return (
        lower.startsWith("http:") ||
        lower.startsWith("https:") ||
        lower.startsWith("//") ||
        lower.startsWith("data:") ||
        lower.startsWith("#") ||
        lower.startsWith("?")
    );
}

/** Normalize "a/./b/../c"; null when it escapes above the folder root. */
function normalizeRelPath(rel: string): string | null {
    const out: string[] = [];
    for (const seg of rel.split("/")) {
        if (seg === "" || seg === ".") continue;
        if (seg === "..") {
            if (out.length === 0) return null;
            out.pop();
        } else {
            out.push(seg);
        }
    }
    return out.join("/");
}

/** The /api/file URL addressing one sibling file (or null when the
 *  reference is unusable). */
function siblingFileUrl(
    rawHref: string,
    folderSlug: string,
    fileDir: string
): string | null {
    const trimmed = rawHref.trim();
    if (!trimmed || isExternalUrl(trimmed)) return null;
    // Strip query/fragment before resolving (styles.css?v=2 → styles.css).
    const bare = trimmed.split(/[?#]/)[0];
    if (!bare) return null;
    const joined = bare.startsWith("/")
        ? bare.slice(1)
        : fileDir
            ? `${fileDir}/${bare}`
            : bare;
    const norm = normalizeRelPath(joined);
    if (!norm) return null;
    return `/api/file?folder=${encodeURIComponent(folderSlug)}&file=${encodeURIComponent(encodeSlug(norm))}`;
}

/** One collected stylesheet reference. */
interface StyleRef {
    /** Full <link …> tag as it appears in the HTML. */
    tag: string;
    /** Resolved /api/file URL for the CSS file (null = skip). */
    cssUrl: string | null;
}

/** Collect every relative stylesheet <link> in the document. */
function collectStyleLinks(html: string, folderSlug: string, fileDir: string): StyleRef[] {
    const refs: StyleRef[] = [];
    const linkRe = /<link\b[^>]*>/gi;
    let match: RegExpExecArray | null;
    while ((match = linkRe.exec(html)) !== null) {
        const tag = match[0];
        // Only <link rel="stylesheet"> (rel first or after other attrs).
        const relMatch = /\brel\s*=\s*("([^"]*)"|'([^']*)')/i.exec(tag);
        const rel = (relMatch?.[2] ?? relMatch?.[3] ?? "").trim().toLowerCase();
        if (rel !== "stylesheet") continue;
        const hrefMatch = /\bhref\s*=\s*("([^"]*)"|'([^']*)')/i.exec(tag);
        const href = hrefMatch?.[2] ?? hrefMatch?.[3] ?? "";
        if (!href) continue;
        const cssUrl = siblingFileUrl(href, folderSlug, fileDir);
        // External stylesheets (CDN, data:) stay as-is — the sandboxed
        // iframe fetches them itself; only RELATIVE links are inlined.
        if (cssUrl === null) continue;
        refs.push({tag, cssUrl});
    }
    return refs;
}

/** Rewrite relative url(...) references inside fetched CSS to /api/file
 *  URLs so fonts / background images resolve inside the srcDoc. */
function rewriteCssUrls(css: string, folderSlug: string, cssDir: string): string {
    return css.replace(/url\(\s*("([^"]*)"|'([^']*)'|([^)'"]+))\s*\)/gi, (full, _all, _dq, dqVal, sqVal, bareVal) => {
        const raw = dqVal ?? sqVal ?? (bareVal ?? "").trim();
        if (!raw || isExternalUrl(raw)) return full;
        const next = siblingFileUrl(raw, folderSlug, cssDir);
        return next ? `url("${next.replace(/"/g, "%22")}")` : full;
    });
}

/** Rewrite relative src/href attributes on media/script tags to
 *  /api/file URLs (string-level pass — same approach as the live
 *  preview route). */
function rewriteMediaSources(html: string, folderSlug: string, fileDir: string): string {
    return html.replace(
        /(<(?:img|script|video|audio|source|track)\b[^>]*?\b(?:src|href)\s*=\s*)("([^"]*)"|'([^']*)')/gi,
        (full, lead: string, _quoted: string, dqVal: string, sqVal: string) => {
            const raw = dqVal ?? sqVal ?? "";
            const next = siblingFileUrl(raw, folderSlug, fileDir);
            const quote = dqVal !== undefined ? '"' : "'";
            return next ? `${lead}${quote}${next}${quote}` : full;
        }
    );
}

/** Inject an explicit CSP into the live-preview document — the preview
 *  iframe carries a SANDBOX but no CSP of its own ("live-preview and
 *  reader iframes carry sandbox but no explicit CSP header inside the
 *  frame"). The policy mirrors exactly what the sandbox already permits
 *  (inline scripts/styles — user HTML, /api/file media, external
 *  http(s) resources) while explicitly refusing plugin content and the
 *  odd schemes: object-src 'none' plus the scheme allow-list close the
 *  gap a sandbox alone leaves open (e.g. file:// and jar-style
 *  navigations). */
function injectPreviewCsp(html: string): string {
    const cspTag = `<meta http-equiv="Content-Security-Policy" content="default-src http: https: data: blob:; script-src 'unsafe-inline' 'unsafe-eval' data: blob:; style-src 'unsafe-inline' http: https: data: blob:; img-src http: https: data: blob:; font-src http: https: data: blob:; media-src http: https: data: blob:; connect-src http: https: ws: wss: data: blob:; frame-src http: https: data:; object-src 'none'; base-uri *;">`;
    if (/<head[^>]*>/i.test(html)) {
        return html.replace(/<head([^>]*)>/i, (m) => `${m}${cspTag}`);
    }
    return `${cspTag}${html}`;
}

/** Build the preview document: linked CSS inlined, media URLs
 *  rewritten. Missing CSS files are noted as a comment instead of
 *  failing the whole preview. */
export async function buildHtmlPreviewDoc(
    html: string,
    folderSlug: string,
    fileSlug: string
): Promise<string> {
    if (!folderSlug || !fileSlug) return injectPreviewCsp(html);
    // The HTML file's own directory ("" = folder root).
    const relPath = decodeSlug(fileSlug);
    if (!relPath) return html;
    const rawDir = relPath.includes("/") ? relPath.slice(0, relPath.lastIndexOf("/")) : "";
    const fileDir = rawDir.replace(/\/+$/, "");

    const styleRefs = collectStyleLinks(html, folderSlug, fileDir);
    if (styleRefs.length === 0) {
        // Nothing to inline — only the media pass.
        return injectPreviewCsp(rewriteMediaSources(html, folderSlug, fileDir));
    }

    // Fetch every referenced stylesheet (parallel; failures degrade to
    // a placeholder comment).
    const cssBlocks = await Promise.all(
        styleRefs.map(async (ref) => {
            if (!ref.cssUrl) {
                return `<style data-praxam-src="(unresolvable)">/* Praxam: stylesheet reference left as-is */</style>`;
            }
            try {
                const res = await fetch(ref.cssUrl, {cache: "no-store"});
                if (!res.ok) {
                    return `<!-- Praxam: ${ref.cssUrl} → HTTP ${res.status} -->`;
                }
                const cssText = await res.text();
                // url(...) inside the CSS resolve against the CSS FILE's dir.
                const cssDirMatch = /file=([^&]+)/.exec(ref.cssUrl);
                let cssDir = fileDir;
                if (cssDirMatch) {
                    const decoded = decodeSlug(decodeURIComponent(cssDirMatch[1]));
                    if (decoded && decoded.includes("/")) {
                        cssDir = decoded.slice(0, decoded.lastIndexOf("/"));
                    } else {
                        cssDir = "";
                    }
                }
                const rewritten = rewriteCssUrls(cssText, folderSlug, cssDir);
                return `<style data-praxam-css="${ref.cssUrl.replace(/"/g, "&quot;")}">\n${rewritten}\n</style>`;
            } catch (err) {
                return `<!-- Praxam: stylesheet fetch failed — ${(err as Error).message} -->`;
            }
        })
    );

    // Replace each <link rel="stylesheet"> with its inlined <style>.
    // The regex matches rel ANYWHERE inside the tag (rel-first and
    // href-first orderings alike); the tag-text fallback then covers
    // any collector match the regex somehow missed.
    let index = 0;
    const replaced = html.replace(
        /<link\b[^>]*\brel\s*=\s*("stylesheet"|'stylesheet')[^>]*>/gi,
        () => cssBlocks[index++] ?? ""
    );
    const finalDoc = styleRefs.reduce((doc, ref) => {
        if (doc.includes(ref.tag)) {
            const block = cssBlocks[styleRefs.indexOf(ref)] ?? "";
            // Function replacer — the fetched CSS can legitimately contain
            // $-sequences (SCSS output, content: "$&"), which must land
            // verbatim instead of splicing the matched <link> tag in.
            return doc.replace(ref.tag, () => block);
        }
        return doc;
    }, replaced);
    return injectPreviewCsp(rewriteMediaSources(finalDoc, folderSlug, fileDir));
}

/**
 * The React hook form — re-builds the preview doc whenever the HTML
 * text, the folder or the file changes. Returns the raw HTML first
 * (instant paint) and the enriched doc once the stylesheets land.
 * `enabled` false (non-HTML kinds) short-circuits to the raw text so
 * no fetch work happens for other file types.
 */
export function useHtmlPreviewDoc(
    html: string,
    folderSlug: string,
    fileSlug: string,
    enabled: boolean
): string {
    const [doc, setDoc] = React.useState(html);

    React.useEffect(() => {
        if (!enabled) {
            setDoc(html);
            return;
        }
        let cancelled = false;
        // Immediate: raw HTML with media URLs rewritten (no awaits).
        setDoc(html);
        void buildHtmlPreviewDoc(html, folderSlug, fileSlug).then((built) => {
            if (!cancelled) setDoc(built);
        });
        return () => {
            cancelled = true;
        };
    }, [html, folderSlug, fileSlug, enabled]);

    return doc;
}
