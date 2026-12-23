"use client";

/**
 * remote-capture.ts — the HOST-side frame capture engines of the
 * remote display.
 *
 * Two engines, one wire kind ({kind:"frame"}):
 *
 *   DOM ENGINE ("dom", the default) — DOM serialization: the app
 *   shell is cloned and — for a faithful picture, not a rough sketch —
 *   every <canvas> is snapshot to a same-sized <img> (plots, charts,
 *   minimaps and previews survive), every <video> carries its current
 *   frame, every <iframe> is swapped for a same-sized placeholder,
 *   every external <img> is re-encoded to a data: URL (cached across
 *   frames), srcset/srcset-dpr overrides are stripped, the live FORM
 *   state (input values, checkboxes, selected options, textarea
 *   text, progress values) is mirrored into the clone (the clone only
 *   carries attributes, never the live properties), and every
 *   element's SCROLL OFFSET is emulated with generated CSS rules (a
 *   scrolled container gets overflow:hidden + its direct children
 *   translated by −scrollTop/−scrollLeft — byte-identical to what the
 *   owner sees). Optionally (the "sharp" quality tier) the page's
 *   @font-face webfonts are fetched and embedded as data: URLs so the
 *   guest's frame renders the REAL fonts instead of fallbacks (SVG-as-
 *   image loads no external resources). The clone is wrapped into a
 *   self-contained SVG `<foreignObject>` with the page CSS attached;
 *   the frame ships as VECTOR TEXT compressed with raw DEFLATE
 *   ~8–12×. The CSS block travels on its own channel: it rides only
 *   the frames where it CHANGED (theme switches, late sheets) — a
 *   frame carries a stub plus a short hash of the stylesheet, and
 *   the guest stitches its cached copy over the stub before rendering
 *   (the stylesheet was the bulk of every frame, and it almost never
 *   changes). Capture fires ON VISUAL CHANGE (MutationObserver +
 *   scroll + resize triggers, tier-scaled min-interval throttle, plus a
 *   slow heartbeat that catches timer-driven repaints), so an idle host
 *   emits zero traffic while a busy one streams at up to the cap.
 *
 *   SCREEN ENGINE ("screen", opt-in) — WebRTC screen capture: one
 *   getDisplayMedia() of the app's own window (the desktop build
 *   auto-picks its window through electron-main's display-media
 *   handler; a plain browser shows the OS picker once), rasterized
 *   onto a canvas at the guests' requested resolution cap, fps cap and
 *   JPEG quality tier and shipped as pixel frames — the remote-desktop-grade
 *   smooth tier.
 */

import type {RemoteCaptureEngine} from "@/lib/remote-display";
import {REMOTE_FRAME_CSS_STUB, REMOTE_FRAME_PLAIN_CSS} from "@/lib/remote-display";

/* ── Shared CSS / image caches (both engines serialize; only the
 *    DOM engine needs them — kept module-local so a re-created
 *    engine does not pay the warm-up again) ─────────────────────── */

interface CssCacheEntry {
    text: string;
    signature: string;
    withFonts: boolean;
    /** Precomputed cssBlockHash of `text` — capture() used to re-hash
     *  the ENTIRE cached stylesheet on every frame; in app scope that is
     *  hundreds of KB of FNV-1a per capture, a pure per-frame tax with
     *  no signal (the hash changes only when the text does). */
    hash: string;
}

let cachedCss: CssCacheEntry | null = null;

/** Signature of the document's stylesheet set — detects a theme
 *  switch (the app swaps <style> text) or a late-loaded sheet. */
function stylesheetSignature(): string {
    const sheets = Array.from(document.styleSheets);
    // INLINE CONTENT — the old signature hashed only the sheet count +
    // hrefs, so swapping the TEXT of an inline <style> (the very
    // theme-switch path the doc comment above cites) never changed it:
    // cachedCss stayed "valid" and every DOM frame kept shipping the
    // STALE stylesheet. Inline sheets now fold in a cheap content
    // fingerprint (rule count + total cssText length) — enough to move
    // on any real theme edit. Protected/cross-origin sheets throw on
    // cssRules; those keep the old token shape.
    const parts = sheets.map((s) => {
        const sheet = s as CSSStyleSheet;
        if (sheet.href) return sheet.href;
        try {
            const rules = sheet.cssRules;
            let textLen = 0;
            for (let i = 0; i < rules.length; i++) textLen += rules[i].cssText.length;
            return `inline:${rules.length}:${textLen}`;
        } catch {
            return "inline"; // unreadable — fall back to the old token
        }
    });
    return `${sheets.length}|${parts.join(",")}`;
}

/* ── @font-face inlining (the "sharp" tier) ───────────────────── */

/** url → data: URL of the fetched font ("" when unfetchable/oversized
 *  — remembered so the miss never retries per capture). */
const fontUrlCache = new Map<string, string>();
/** Total raw font bytes ever inlined — the budget that keeps one wild
 *  theme from ballooning every frame. */
let fontBytesInlined = 0;
const FONT_INLINE_FILE_CAP = 260 * 1024;
const FONT_INLINE_TOTAL_CAP = 480 * 1024;

function arrayBufferToBase64(buf: ArrayBuffer): string {
    const bytes = new Uint8Array(buf);
    let binary = "";
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) {
        binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
    }
    return btoa(binary);
}

function fontMime(url: string): string {
    if (/\.woff2?(\?|$)/i.test(url)) return "font/woff2";
    if (/\.woff(\?|$)/i.test(url)) return "font/woff";
    if (/\.ttf(\?|$)/i.test(url)) return "font/ttf";
    if (/\.otf(\?|$)/i.test(url)) return "font/otf";
    return "font/woff2";
}

/** Embed every @font-face url() in one sheet's CSS as a fetched data:
 *  URL — SVG-as-image loads no external resources, so without this the
 *  guest's frame renders fallback fonts (the biggest quiet fidelity
 *  loss in the DOM engine). Best-effort + bounded: unfetchable fonts
 *  keep their original url (rendering as fallback), a hard file/total
 *  byte budget stops a heavy theme from bloating every frame. */
async function inlineFontFaces(css: string, baseUrl: string | null): Promise<string> {
    const fontFaceRe = /@font-face\s*\{[^}]*\}/g;
    const urlRe = /url\((['"]?)([^'")]+)\1\)/g;
    const wanted: string[] = [];
    let block: RegExpExecArray | null;
    while ((block = fontFaceRe.exec(css))) {
        let u: RegExpExecArray | null;
        urlRe.lastIndex = 0;
        while ((u = urlRe.exec(block[0]))) {
            const raw = u[2];
            if (!raw.startsWith("data:") && !wanted.includes(raw)) wanted.push(raw);
        }
    }
    if (wanted.length === 0) return css;
    await Promise.all(
        wanted.map(async (raw) => {
            if (fontUrlCache.has(raw)) return; // warm — or a remembered miss
            if (fontBytesInlined >= FONT_INLINE_TOTAL_CAP) {
                // BUDGET REFUSAL IS NOT A PERMANENT MISS — the old code
                // cached "" here, so a font refused once (a busy theme
                // moment) never retried for the process lifetime. The
                // next signature change (budget reset above) retries it.
                return;
            }
            try {
                const abs = new URL(raw, baseUrl ?? document.baseURI).toString();
                const res = await fetch(abs, {cache: "force-cache"});
                if (!res.ok) {
                    fontUrlCache.set(raw, "");
                    return;
                }
                const buf = await res.arrayBuffer();
                if (buf.byteLength === 0 || buf.byteLength > FONT_INLINE_FILE_CAP) {
                    fontUrlCache.set(raw, "");
                    return;
                }
                const data = `data:${res.headers.get("content-type") ?? fontMime(raw)};base64,${arrayBufferToBase64(buf)}`;
                // DOUBLE-COUNT GUARD — two concurrent collectors fetching
                // the same font both pass the has() check above before
                // either insert; only the first insert charges the budget.
                if (!fontUrlCache.has(raw)) {
                    fontBytesInlined += buf.byteLength;
                    fontUrlCache.set(raw, data);
                }
            } catch {
                fontUrlCache.set(raw, ""); // offline/expired — fallback font
            }
        })
    );
    return css.replace(fontFaceRe, (chunk) =>
        chunk.replace(urlRe, (m, _q: string, raw: string) => {
            if (raw.startsWith("data:")) return m;
            const data = fontUrlCache.get(raw);
            return data ? `url("${data}")` : m;
        })
    );
}

/** The whole page CSS as one string (the foreignObject <style> the
 *  SVG frame embeds). Cached until the stylesheet signature or the
 *  font knob moves. */
async function collectPageCssCached(inlineFonts: boolean): Promise<string> {
    const signature = stylesheetSignature();
    if (cachedCss && cachedCss.signature === signature && cachedCss.withFonts === inlineFonts) {
        return cachedCss.text;
    }
    // THEME-CYCLE BUDGET RESET — the webfont byte budget used to be
    // cumulative-forever: once ~480 KB of fonts had been inlined across
    // a few theme switches, every LATER theme rendered guests' frames
    // with fallback fonts for the rest of the process lifetime (a
    // refused font was remembered as a permanent miss). A signature
    // change means the sheets are being re-collected anyway — a fresh
    // budget per theme cycle keeps the cap meaningful per theme without
    // the permanent-miss trap.
    // SIGNATURE-SCOPED FONT CACHE — the budget reset below renews the
    // byte allowance on every theme cycle, but the map itself only ever
    // grew: each cycle re-inlined its fonts ON TOP of every prior theme's
    // entries, pinning ~480 KB per switch for the process lifetime. A
    // signature change re-collects the sheets wholesale, so the old
    // entries are unreachable by definition — drop them with the budget.
    if (cachedCss !== null && cachedCss.signature !== signature) fontUrlCache.clear();
    fontBytesInlined = 0;
    const parts: string[] = [];
    for (const sheet of Array.from(document.styleSheets)) {
        const href = (sheet as CSSStyleSheet).href;
        if (href) {
            try {
                const res = await fetch(href, {cache: "force-cache"});
                if (res.ok) {
                    const text = await res.text();
                    parts.push(
                        inlineFonts ? await inlineFontFaces(text, href) : text
                    );
                }
                continue;
            } catch {
                continue; // unreadable — skip
            }
        }
        try {
            let text = "";
            for (const rule of Array.from(sheet.cssRules)) text += rule.cssText + "\n";
            if (inlineFonts) text = await inlineFontFaces(text, null);
            parts.push(text);
        } catch {
            /* protected sheet — skip */
        }
    }
    const text = parts.join("\n");
    cachedCss = {text, signature, withFonts: inlineFonts, hash: cssBlockHash(text)};
    return text;
}

/** The plain baseline is a compile-time constant string — its hash is
 *  computed once per module lifetime instead of once per capture. */
const PLAIN_CSS_HASH = cssBlockHash(REMOTE_FRAME_PLAIN_CSS);

/** Per-src data-URL cache for external images (a workspace logo
 *  re-appears in every frame; the fetch+encode happens once). */
const imageUrlCache = new Map<string, string>();
const IMAGE_CACHE_MAX = 128;
// BYTE BUDGET — the count cap alone let a handful of LARGE external
// images pin tens of MB of data-URL strings for the process lifetime.
// Insertions now also evict oldest entries while the cumulative cached
// char count (data-URLs are ASCII base64 — one char ≈ one byte) is over
// the budget, in addition to the entry-count cap.
const IMAGE_CACHE_BYTE_CAP = 24 * 1024 * 1024;
let imageCacheBytes = 0;
/** Per-image inlining ceiling — one huge external image (a photo dump
 *  in the workspace) used to ride every frame as a multi-MB data URL,
 *  pushing DOM frames past the relay's 4 MB op cap so every frame
 *  containing it was silently dropped (guests froze on the last good
 *  frame). An image over the cap keeps its ORIGINAL src (the frame
 *  shows it unloaded rather than freezing the whole stream). */
const IMAGE_INLINE_FILE_CAP = 8 * 1024 * 1024;

/** The neutral inline placeholder a non-inlinable external image
 *  degrades to — an <img> that keeps its ORIGINAL external src inside
 *  the SVG blob frame renders as NOTHING (the blob's opaque origin
 *  cannot fetch it), a silent blank hole in the mirror. The labeled
 *  box is honest about what was not inlined. */
const IMAGE_PLACEHOLDER_DATA_URL =
    "data:image/svg+xml," +
    encodeURIComponent(
        '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="80"><rect width="120" height="80" fill="#f3f4f6"/><rect x="1.5" y="1.5" width="117" height="77" fill="none" stroke="#9ca3af" stroke-dasharray="5 4"/><text x="60" y="45" font-family="system-ui,sans-serif" font-size="12" fill="#6b7280" text-anchor="middle">image not mirrored</text></svg>'
    );
/** Remembered image-fetch misses — without the set every capture
 *  re-fetches a dead/oversized URL forever (per-frame network churn
 *  for content the mirror cannot show anyway). */
const imageMissCache = new Set<string>();
const IMAGE_MISS_CACHE_MAX = 128;

async function inlineImageSourcesCached(clone: HTMLElement): Promise<void> {
    const imgs = Array.from(clone.querySelectorAll("img"));
    await Promise.all(
        imgs.map(async (img) => {
            const src = img.getAttribute("src") ?? "";
            if (!src || src.startsWith("data:")) return;
            const cached = imageUrlCache.get(src);
            if (cached) {
                img.setAttribute("src", cached);
                return;
            }
            // A remembered miss degrades straight to the honest
            // placeholder — no per-capture refetch of a dead URL.
            if (imageMissCache.has(src)) {
                img.setAttribute("src", IMAGE_PLACEHOLDER_DATA_URL);
                return;
            }
            const miss = () => {
                img.setAttribute("src", IMAGE_PLACEHOLDER_DATA_URL);
                if (!imageMissCache.has(src)) {
                    if (imageMissCache.size >= IMAGE_MISS_CACHE_MAX) {
                        const oldestMiss = imageMissCache.keys().next().value;
                        if (oldestMiss !== undefined) imageMissCache.delete(oldestMiss);
                    }
                    imageMissCache.add(src);
                }
            };
            try {
                const res = await fetch(src, {cache: "force-cache"});
                if (!res.ok) {
                    miss();
                    return;
                }
                const blob = await res.blob();
                // The per-image cap: an oversized external image never
                // inlines (see IMAGE_INLINE_FILE_CAP) — and keeping its
                // original src rendered as an invisible hole, so the
                // labeled placeholder is the honest degradation.
                if (blob.size > IMAGE_INLINE_FILE_CAP) {
                    miss();
                    return;
                }
                const dataUrl = await new Promise<string>((resolve) => {
                    const fr = new FileReader();
                    fr.onload = () => resolve(String(fr.result));
                    fr.onerror = () => resolve("");
                    fr.readAsDataURL(blob);
                });
                if (!dataUrl) {
                    miss();
                    return;
                }
                // DOUBLE-COUNT GUARD — two elements sharing one src both
                // miss concurrently, both fetch, and the second insert
                // used to add the byte length AGAIN while the map holds
                // one entry; the overcount evicted other images early.
                // Only the FIRST insert ever charges the ledger.
                if (!imageUrlCache.has(src)) {
                    imageUrlCache.set(src, dataUrl);
                    imageCacheBytes += dataUrl.length;
                }
                img.setAttribute("src", dataUrl);
                while (
                    (imageUrlCache.size > IMAGE_CACHE_MAX || imageCacheBytes > IMAGE_CACHE_BYTE_CAP) &&
                    imageUrlCache.size > 0
                ) {
                    const oldest = imageUrlCache.keys().next().value;
                    if (oldest === undefined) break;
                    imageCacheBytes -= imageUrlCache.get(oldest)?.length ?? 0;
                    imageUrlCache.delete(oldest);
                }
                img.setAttribute("src", dataUrl);
            } catch {
                /* offline / expired blob — the labeled placeholder */
                miss();
            }
        })
    );
}

/** Warm both caches once when a session starts — the first frame
 *  then ships at the steady-state cost instead of paying the CSS +
 *  image fetches inline (both font variants warm, so a live tier
 *  switch never stalls either). */
export async function primeCaptureCaches(): Promise<void> {
    await collectPageCssCached(false);
    await collectPageCssCached(true);
}

/* ── The DOM engine ────────────────────────────────────────────── */

/** A short, cheap content hash for a CSS block — FNV-1a 32-bit hex +
 *  the text length (the length disambiguates the rare collision). It
 *  is a cache KEY, not a security claim. */
function cssBlockHash(css: string): string {
    let h = 0x811c9dc5;
    for (let i = 0; i < css.length; i++) {
        h ^= css.charCodeAt(i);
        h = Math.imul(h, 0x01000193);
    }
    return `${(h >>> 0).toString(16)}:${css.length}`;
}

/** One captured DOM frame. `dom` is the self-contained SVG with a
 *  CSS stub in place of the `<style>` block (`REMOTE_FRAME_CSS_STUB`)
 *  — the stylesheet itself rides separately in `css` so the wire can
 *  ship it only when it changes (the CSS channel). `originX/originY`
 *  are the capture root's top-left in HOST CLIENT coordinates — the
 *  CONTENT scope's root (`[data-screenshot-root]`) sits right/below of
 *  the sidebar + top chrome, so its frames are NOT anchored at the
 *  viewport origin; every frame→host and host→frame mapping needs the
 *  offset or guest clicks land up-left of their target and the host
 *  cursor paints down-right of the real one ("the collaboration is
 *  very slow also when sharing the other approach; the mouse if
 *  offseted i think?"). APP scope (document.body) pins (0,0). */
export interface DomFrame {
    dom: string;
    css: string;
    cssHash: string;
    width: number;
    height: number;
    originX: number;
    originY: number;
    /** True when the form/scroll walk hit MIRROR_WALK_CAP - elements
     *  beyond it lost their scroll emulation (deep scrolled regions
     *  render pinned). Guests surface a "Simplified mirror" badge. */
    capped: boolean;
}

/** Walk caps: a pathological page must never stall a capture. The
 *  form/scroll walk cap is deliberately generous (24k): a REAL Praxam
 *  shell with a large file open runs past 8k elements, and everything
 *  beyond the cap silently lost its scroll emulation + form mirroring —
 *  deep scrolled regions rendered pinned to their top, which read as
 *  "not everything mirrored". The walk itself is the cheap part of a
 *  capture (two querySelectorAll arrays + instanceof checks; the
 *  cloneNode + XMLSerializer dominate), so the honest cap is high. */
const MIRROR_WALK_CAP = 24_000;
const CANVAS_SNAPSHOT_CAP = 48;
const VIDEO_SNAPSHOT_CAP = 8;

/** The flat gray box a non-serializable element degrades to (the same
 *  visual the old engine gave every canvas/video/iframe). */
function placeholderBox(width: number, height: number, title: string): HTMLDivElement {
    const box = document.createElement("div");
    box.style.width = `${Math.max(1, Math.round(width))}px`;
    box.style.height = `${Math.max(1, Math.round(height))}px`;
    box.style.background = "rgba(127,127,127,0.15)";
    if (title) box.setAttribute("title", title);
    return box;
}

/** Snapshot live <canvas> elements into same-sized <img> tags — the
 *  plots, charts, minimaps and previews of the app are canvas-drawn,
 *  and without this the guest sees gray boxes where they were (the
 *  most visible "not everything mirrored" hole of the old engine).
 *  Tainted canvases (CORS-drawn content) keep the gray placeholder.
 *
 *  THROTTLED PER CANVAS: toDataURL is one of the most expensive steps
 *  of a capture (a big plot raster re-encodes EVERY frame), and large
 *  rasters re-encode far cheaper as downscaled JPEGs — each canvas
 *  re-snapshots at most once per CANVAS_SNAPSHOT_MIN_MS (live plots
 *  used to lag the text in the same frame by up to half a second);
 *  between snapshots the cached data URL rides again. Size changes
 *  always re-snapshot immediately. */
const CANVAS_SNAPSHOT_MIN_MS = 160;
/** Canvases wider/taller than this snapshot through a downscaled
 *  offscreen raster (JPEG) — a 4k-plot PNG is hundreds of KB per
 *  frame; the downscale caps the encode cost AND the frame size while
 *  the guest sees the plot at screen resolution anyway (the img is
 *  sized by CSS). */
const CANVAS_SNAPSHOT_RASTER_MAX = 1_280;
const canvasSnapshotCache = new WeakMap<HTMLCanvasElement, {url: string; w: number; h: number; at: number}>();
function snapshotCanvases(root: Element, clone: HTMLElement, plain: boolean): void {
    const liveCanvases = Array.from(root.querySelectorAll("canvas"));
    const copyCanvases = Array.from(clone.querySelectorAll("canvas"));
    if (liveCanvases.length !== copyCanvases.length || liveCanvases.length === 0) return;
    // DEFERRED REPLACEMENT — every replaceWith below used to happen in
    // place, so a caller that afterwards pairs the live tree against the
    // clone by document order (repairLiveState's parallel walk) saw the
    // counts diverge (canvas → img) and SILENTLY SKIPPED the whole walk
    // (form values + scroll emulation lost for the entire frame — a real
    // "not everything mirrored" defect). The replacements are now staged
    // and applied only after the capture() order finishes the repairs
    // (see applyStagedReplacements); the snapshot itself only computes.
    const staged: Array<{node: Node; replacement: Node}> = [];
    if (plain) {
        // PLAIN scope — no themed pixels ride the frame (and the whole
        // toDataURL path is skipped; the honest box keeps the layout).
        for (let i = 0; i < copyCanvases.length; i++) {
            const rect = liveCanvases[i].getBoundingClientRect();
            staged.push({node: copyCanvases[i], replacement: placeholderBox(rect.width, rect.height, `Live canvas #${i + 1} — not shown in the plain view`)});
        }
        applyStagedReplacements(staged);
        return;
    }
    const now = Date.now();
    const cap = Math.min(liveCanvases.length, CANVAS_SNAPSHOT_CAP);
    for (let i = 0; i < cap; i++) {
        const live = liveCanvases[i];
        const rect = live.getBoundingClientRect();
        if (live.width === 0 || live.height === 0 || rect.width < 1 || rect.height < 1) {
            staged.push({node: copyCanvases[i], replacement: placeholderBox(rect.width, rect.height, "")});
            continue;
        }
        try {
            const cached = canvasSnapshotCache.get(live);
            if (
                cached &&
                cached.w === live.width &&
                cached.h === live.height &&
                now - cached.at < CANVAS_SNAPSHOT_MIN_MS
            ) {
                // Fresh enough — reuse the last snapshot instead of
                // re-encoding the same pixels again this capture.
                staged.push({node: copyCanvases[i], replacement: imgOf(cached.url, rect)});
                continue;
            }
            const dataUrl = snapshotCanvasToDataUrl(live);
            canvasSnapshotCache.set(live, {url: dataUrl, w: live.width, h: live.height, at: now});
            staged.push({node: copyCanvases[i], replacement: imgOf(dataUrl, rect)});
        } catch {
            staged.push({node: copyCanvases[i], replacement: placeholderBox(rect.width, rect.height, "Live canvas — snapshot unavailable")});
        }
    }
    // Beyond the cap: the honest BADGED box — a page with 100
    // canvases keeps the first 48 live; the rest degrade visibly and
    // SAY so (the bare gray box told the guest nothing about WHAT was
    // paused or why).
    for (let i = cap; i < copyCanvases.length; i++) {
        const rect = liveCanvases[i].getBoundingClientRect();
        staged.push({node: copyCanvases[i], replacement: placeholderBox(rect.width, rect.height, `Live canvas #${i + 1} — preview paused (stream budget)`)});
    }
    applyStagedReplacements(staged);
}

/** A same-sized <img> standing in for a snapshot canvas — the shared
 *  builder of the cached and fresh snapshot paths above. */
function imgOf(url: string, rect: DOMRect): HTMLImageElement {
    const img = document.createElement("img");
    img.setAttribute("src", url);
    img.setAttribute("alt", "");
    img.setAttribute("draggable", "false");
    img.style.width = `${Math.round(rect.width)}px`;
    img.style.height = `${Math.round(rect.height)}px`;
    img.style.display = "block";
    return img;
}

/** Apply staged clone-side replacements AFTER the parallel repair walk:
 *  the walk pairs the live tree and the clone by document order, and
 *  every snapshot pass stages 1:1 replacements (canvas→img,
 *  video→img, iframe→box) that keep the counts aligned — the walk
 *  itself never sees a modified clone because the passes run BEFORE
 *  it and only ever swap one node for one node. No-op for an empty
 *  list. */
function applyStagedReplacements(staged: ReadonlyArray<{node: Node; replacement: Node}>): void {
    for (const item of staged) {
        try {
            // ChildNode.replaceWith — Node-typed staging keeps the list
            // shape shared; the runtime objects are always ChildNodes.
            (item.node as ChildNode).replaceWith(item.replacement);
        } catch {
            /* the node left the clone between staging and apply — skip */
        }
    }
}

/** Snapshot one canvas to a data URL — PNG for small rasters (crisp
 *  text, tiny encode), downscaled JPEG for large ones (live plots at
 *  the 160 ms cadence must not re-encode megapixel PNGs per capture). */
function snapshotCanvasToDataUrl(live: HTMLCanvasElement): string {
    if (live.width <= CANVAS_SNAPSHOT_RASTER_MAX && live.height <= CANVAS_SNAPSHOT_RASTER_MAX) {
        return live.toDataURL("image/png");
    }
    const scale = CANVAS_SNAPSHOT_RASTER_MAX / Math.max(live.width, live.height);
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(live.width * scale));
    c.height = Math.max(1, Math.round(live.height * scale));
    const ctx = c.getContext("2d");
    if (!ctx) return live.toDataURL("image/jpeg", 0.75);
    ctx.drawImage(live, 0, 0, c.width, c.height);
    return c.toDataURL("image/jpeg", 0.78);
}

/** Snapshot live <video> elements into their current-frame image —
 *  a paused-or-playing video's frame rides as a JPEG still. */
function snapshotVideos(root: Element, clone: HTMLElement, plain: boolean): void {
    const liveVideos = Array.from(root.querySelectorAll("video"));
    const copyVideos = Array.from(clone.querySelectorAll("video"));
    if (liveVideos.length !== copyVideos.length || liveVideos.length === 0) return;
    // DEFERRED REPLACEMENT — same staged-then-applied contract as
    // snapshotCanvases (the parallel repair walk must see the
    // unmodified clone; see applyStagedReplacements).
    const staged: Array<{node: Node; replacement: Node}> = [];
    if (plain) {
        // PLAIN scope — live video pixels are themed host content; the
        // honest box keeps the layout without the JPEG snapshot cost.
        for (let i = 0; i < copyVideos.length; i++) {
            const rect = liveVideos[i].getBoundingClientRect();
            staged.push({node: copyVideos[i], replacement: placeholderBox(rect.width, rect.height, `Live video #${i + 1} — not shown in the plain view`)});
        }
        applyStagedReplacements(staged);
        return;
    }
    const cap = Math.min(liveVideos.length, VIDEO_SNAPSHOT_CAP);
    for (let i = 0; i < cap; i++) {
        const live = liveVideos[i];
        const rect = live.getBoundingClientRect();
        if (live.readyState >= 2 && live.videoWidth > 0 && live.videoHeight > 0 && rect.width >= 1 && rect.height >= 1) {
            try {
                const c = document.createElement("canvas");
                c.width = live.videoWidth;
                c.height = live.videoHeight;
                const ctx = c.getContext("2d");
                if (ctx) {
                    ctx.drawImage(live, 0, 0, c.width, c.height);
                    const dataUrl = c.toDataURL("image/jpeg", 0.7);
                    staged.push({node: copyVideos[i], replacement: imgOf(dataUrl, rect)});
                    continue;
                }
            } catch {
                /* tainted video — placeholder below */
            }
        }
        staged.push({node: copyVideos[i], replacement: placeholderBox(rect.width, rect.height, `Live video #${i + 1} — current frame unavailable`)});
    }
    for (let i = cap; i < copyVideos.length; i++) {
        const rect = liveVideos[i].getBoundingClientRect();
        staged.push({node: copyVideos[i], replacement: placeholderBox(rect.width, rect.height, `Live video #${i + 1} — preview paused (stream budget)`)});
    }
    applyStagedReplacements(staged);
}

/** Swap live <iframe> elements for placeholders — cross-origin frames
 *  cannot be serialized; the box keeps the layout honest. Sizes come
 *  from the LIVE tree (a detached clone has NO layout — its rects are
 *  all 0×0, and the old clone-side measurement collapsed every
 *  mirrored iframe into a 1×1 px box that dragged the whole layout
 *  with it; canvases and videos already measured the live tree for
 *  exactly this reason). */
function placeholderIframes(root: Element, clone: HTMLElement): void {
    // DEFERRED REPLACEMENT — same staged-then-applied contract as the
    // canvas/video snapshot passes (a 1:1 node replacement; the staging
    // keeps this pass consistent with the others and leaves a single
    // apply path). See applyStagedReplacements.
    const staged: Array<{node: Node; replacement: Node}> = [];
    const liveFrames = Array.from(root.querySelectorAll("iframe"));
    const copyFrames = Array.from(clone.querySelectorAll("iframe"));
    const cap = Math.min(liveFrames.length, copyFrames.length);
    for (let i = 0; i < cap; i++) {
        // The LIVE iframe's rect — the box the guest sees must occupy
        // exactly the hole the real frame leaves in the host layout.
        const r = liveFrames[i].getBoundingClientRect();
        // The gray box carries the frame's OWN URL (truncated) - the old
        // anonymous "Live embedded frame" box gave no clue WHAT was
        // hidden behind it ("cross-origin iframes render as gray
        // placeholders" - the serialization limit is honest, the label
        // was not).
        const frameSrc = liveFrames[i].getAttribute("src") ?? "";
        const label = frameSrc
            ? `Live embedded frame — ${frameSrc.replace(/^https?:\/\//, "").slice(0, 70)}`
            : "Live embedded frame";
        staged.push({node: copyFrames[i], replacement: placeholderBox(r.width, r.height, label)});
    }
    applyStagedReplacements(staged);
}

/** Mirror the live FORM state into the clone: the cloned tree carries
 *  ATTRIBUTES, never the live properties — an input's typed value, a
 *  checked checkbox, the selected <option>s, a textarea's text and a
 *  progress bar's fill all live in properties and vanished from the
 *  old frames. Runs inside repairLiveState's ONE parallel walk (see
 *  below — the form + scroll passes share a single tree walk).
 */
function mirrorFormStateAt(live: Element, copy: Element): void {
    if (live instanceof HTMLInputElement) {
        if (live.type === "file") {
            // never mirrored below
        } else if (live.type === "password" || live.getAttribute("autocomplete")?.includes("secret") || live.type === "search" && /api[-_]?key|token|secret/i.test(live.name ?? live.id ?? "")) {
            // FIELD-LEVEL REDACTION - password and secret-named inputs ride
            // the mirror MASKED, never with their live value ("the DOM
            // mirror serializes the host's DOM to guests with no
            // field-level redaction policy").
            copy.setAttribute("value", "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022");
        } else {
            copy.setAttribute("value", live.value);
        }
        if (live.checked) copy.setAttribute("checked", "");
        else copy.removeAttribute("checked");
    } else if (live instanceof HTMLTextAreaElement) {
        copy.textContent = live.value;
    } else if (live instanceof HTMLSelectElement) {
        copy.setAttribute("value", live.value);
        const liveOpts = live.querySelectorAll("option");
        const copyOpts = copy.querySelectorAll("option");
        if (liveOpts.length === copyOpts.length) {
            for (let j = 0; j < liveOpts.length; j++) {
                if ((liveOpts[j] as HTMLOptionElement).selected) copyOpts[j].setAttribute("selected", "");
                else copyOpts[j].removeAttribute("selected");
            }
        }
    } else if (live instanceof HTMLProgressElement || live instanceof HTMLMeterElement) {
        copy.setAttribute("value", String(live.value));
    }
}

/** Emulate the live SCROLL OFFSETS in the clone with generated CSS:
 *  a detached tree cannot be scrolled (no layout), but scrolling is
 *  visually uniform — the whole content block shifts by
 *  (−scrollLeft, −scrollTop). So every scrolled element gets a key
 *  attribute, overflow:hidden, and a rule translating its DIRECT
 *  children by its offsets — the frame then shows the same scrolled
 *  window the owner stares at (the old engine rendered every scrolled
 *  region pinned to its top, which read as “half the screen missing").
 *  Appends this element's rules to the shared list (see repairLiveState
 *  — the form + scroll passes share a single tree walk). */
function emulateScrollOffsetsAt(live: HTMLElement, copy: Element, rules: string[]): void {
    const st = live.scrollTop;
    const sl = live.scrollLeft;
    if (st <= 0 && sl <= 0) return;
    const key = rules.length + 1;
    copy.setAttribute("data-prx-sc", String(key));
    rules.push(
        `[data-prx-sc="${key}"]{overflow:hidden!important}` +
        `[data-prx-sc="${key}"]>*{transform:translate(${-sl}px,${-st}px)!important}`
    );
}

/** ONE parallel walk over the live tree and the clone that mirrors the
 *  form state AND emulates the scroll offsets together. The old engine
 *  walked the whole tree twice — root.querySelectorAll("*") +
 *  clone.querySelectorAll("*") once per pass — which was the second
 *  biggest cost of every capture after serialization itself on a heavy
 *  IDE shell; merging the passes halves that walk cost per frame. */
function repairLiveState(root: Element, clone: HTMLElement): {rules: string; capped: boolean} {
    const liveEls = root.querySelectorAll("*");
    const copyEls = clone.querySelectorAll("*");
    if (liveEls.length !== copyEls.length || liveEls.length === 0) return {rules: "", capped: false};
    const rules: string[] = [];
    const cap = Math.min(liveEls.length, MIRROR_WALK_CAP);
    for (let i = 0; i < cap; i++) {
        const live = liveEls[i];
        mirrorFormStateAt(live, copyEls[i]);
        if (live instanceof HTMLElement) emulateScrollOffsetsAt(live, copyEls[i], rules);
    }
    return {rules: rules.length > 0 ? "\n" + rules.join("\n") : "", capped: liveEls.length > cap};
}

/** The frame wrapper's backdrop: the page's own computed background (a
 *  dark-mode app must not paint a light backdrop behind the clone —
 * the old fixed #f8fafc flashed behind dark frames). */
function pageBackdropColor(): string {
    const transparent = (c: string) => !c || c === "transparent" || c === "rgba(0, 0, 0, 0)";
    try {
        const bodyBg = window.getComputedStyle(document.body).backgroundColor;
        if (!transparent(bodyBg)) return bodyBg;
        const htmlBg = window.getComputedStyle(document.documentElement).backgroundColor;
        if (!transparent(htmlBg)) return htmlBg;
    } catch {
        /* detached — default below */
    }
    return "#f8fafc";
}

/** Escape a string for safe inclusion in an XML/SVG attribute value
 *  (the generated wrapper's class/style carry document-provided text). */
function escapeXmlAttr(value: string): string {
    return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

/** The THEME context the frame's wrapper must carry for the inlined CSS
 *  to cascade correctly inside the SVG: the <html> element's classes
 *  (the `dark` class of the class-based dark mode — without it every
 *  .dark-scoped rule misses and dark-mode frames render light) plus the
 *  runtime inline CSS variables set on <html>/body (theme families,
 *  text scaling, accent overrides). Returns the wrapper's class and
 *  style contributions. */
function themeContextForFrame(): { classes: string; style: string } {
    const classes: string[] = [];
    const styles: string[] = [];
    try {
        const doc = document.documentElement;
        const body = document.body;
        if (doc?.className) classes.push(doc.className);
        if (body?.className) classes.push(body.className);
        const docStyle = doc?.getAttribute("style") ?? "";
        const bodyStyle = body?.getAttribute("style") ?? "";
        if (docStyle) styles.push(docStyle.replace(/;\s*$/, ""));
        if (bodyStyle) styles.push(bodyStyle.replace(/;\s*$/, ""));
    } catch {
        /* detached — an empty context is the safe fallback */
    }
    return {classes: classes.join(" ").trim(), style: styles.join(";")};
}

/* ── CONTENT-SCOPE chrome strip (plain mirrors) ──────────────────── */

/** The class pair that marks the editor's TRANSPARENT OVERLAY <pre>s and
 *  absolute-positioned decorations (whitespace overlays, guide layers):
 *  with classes stripped they collapse into static flow and their text
 *  interleaves with the real content — the unreadable plain frames. */
const PLAIN_OVERLAY_CLASS_HINTS = ["absolute", "pointer-events-none"];

/** Remove the IDE's CONTROLS and DECORATION from a CONTENT-scope clone so
 *  the plain mirror reads as the honest document it promised: code text,
 *  output, tables, figures — NOT the editor's toolbar buttons, icon
 *  svgs, tiny icon images (also the source of the broken-image glyphs —
 *  icon data-URLs that fail to rasterize inside the SVG frame), dropdown
 *  selects, find-bar inputs and transparent overlays.
 *
 *  Runs AFTER the alignment-sensitive parallel walks (repairLiveState) and
 *  BEFORE inlineImageSourcesCached — it matches ORIGINAL img src strings,
 *  which the inliner would already have replaced with data: URLs. Sizes are
 *  measured on the LIVE tree (a detached clone has no layout): icon imgs
 *  (naturalWidth ≤ 48) and icon svgs (bounding rect ≤ 48px in both axes,
 *  leaving real inline SVG diagrams intact) are identified there, then the
 *  clone's 1:1-index-matched nodes are dropped. The plain class/style
 *  strip happens later in capture(); button/select/input/[aria-hidden]/
 *  overlay-hint removals below need no live measurement.
 *
 *  The edit-surface <textarea> STAYS (it carries the file's text — a
 *  controlled textarea's live value was already mirrored into the clone
 *  by repairLiveState); canvases stay (the snapshot pass already turned
 *  them into same-sized imgs — plots and figures survive as pictures). */
function stripPlainChrome(root: Element, clone: HTMLElement): void {
    // Icon imgs by ORIGINAL src — measured where they have dimensions.
    const iconImgSrcs = new Set<string>();
    try {
        root.querySelectorAll("img").forEach((img) => {
            const natural = img.naturalWidth || 0;
            const attr = img.getAttribute("src") ?? "";
            // A loaded, tiny raster is an icon; unloaded/zero are kept
            // (content images mid-load must not vanish from the mirror).
            if (natural > 0 && natural <= 48 && attr) iconImgSrcs.add(attr);
        });
    } catch {
        /* detached mid-capture — the tag-based rules below still apply */
    }
    // Icon svgs by INDEX — the clone is a 1:1 deep copy of the live root,
    // so document-order querySelectorAll lists align exactly.
    const smallSvgIdx = new Set<number>();
    try {
        const liveSvgs = Array.from(root.querySelectorAll("svg"));
        liveSvgs.forEach((svg, idx) => {
            const r = svg.getBoundingClientRect();
            // Only truly-rendered small boxes count (0×0 = hidden subtree).
            if (r.width > 0 && r.width <= 48 && r.height > 0 && r.height <= 48) smallSvgIdx.add(idx);
        });
    } catch {
        /* measure-free environment — keep every svg */
    }
    // Remove the clone's icon imgs (src match) and small svgs (index match).
    clone.querySelectorAll("img").forEach((img) => {
        if (iconImgSrcs.has(img.getAttribute("src") ?? "")) img.remove();
    });
    const cloneSvgs = Array.from(clone.querySelectorAll("svg"));
    cloneSvgs.forEach((svg, idx) => {
        if (smallSvgIdx.has(idx)) svg.remove();
    });
    // Tag-shaped IDE chrome: buttons (toolbar controls), selects
    // (dropdowns), inputs (find bars / number steppers — the edit-surface
    // TEXTAREA is a different tag and stays). No button, select or input
    // in the workspace carries content the guest reads.
    clone.querySelectorAll("button, select, input").forEach((el) => {
        el.remove();
    });
    // Screen-reader-only and explicitly-hidden nodes: decoration and
    // transparent overlays (the whitespace/line-number layers).
    clone.querySelectorAll('[aria-hidden="true"], .sr-only').forEach((el) => {
        el.remove();
    });
    // The transparent-overlay pattern (absolute + pointer-events-none):
    // decorative layers whose stripped-classes form interleaves garbage
    // text into the flow. Matched while the classes still exist (this runs
    // before the class strip).
    clone.querySelectorAll("*").forEach((el) => {
        const cls = typeof el.className === "string" ? ` ${el.className} ` : "";
        if (PLAIN_OVERLAY_CLASS_HINTS.every((hint) => cls.includes(` ${hint} `))) el.remove();
    });
}

/** Serialize the app shell's current visual into a self-contained
 *  SVG with a CSS stub — the frame payload of the DOM engine. The
 *  stylesheet block ships SEPARATELY (DomFrame.css): it changes only
 *  on theme switches, while the DOM changes on every capture — the
 *  old shape inlined the whole stylesheet into every single frame,
 *  which was the stream's dominant byte cost. `domChanged` compares
 *  the stub SVG against the last capture; `cssChanged` compares the
 *  stylesheet — the host ships a frame when either moved. */
export class DomFrameCapturer {
    private readonly rootProvider: () => Element | null;
    private lastDom = "";
    private lastCss = "";
    // ONE CAPTURE AT A TIME — the caller schedules a new capture while one
    // is still awaiting its image/CSS fetches, and two overlapping captures
    // COMPLETE in either order: the older clone then ships with the HIGHER
    // seq and the guest keeps a stale picture until the next frame. The
    // gate makes completion order match invocation order, and a queued
    // capture re-clones the NEWEST state once its turn comes.
    private captureQueue: Promise<void> = Promise.resolve();

    constructor(rootProvider: () => Element | null) {
        this.rootProvider = rootProvider;
    }

    /** Forget the last capture (a fresh session re-streams the very
     *  first frame even when the screen did not change since). */
    reset(): void {
        this.lastDom = "";
        this.lastCss = "";
    }

    /** The public capture — SERIALIZED through the captureQueue gate (see
     *  the field's comment): overlapping schedules queue in invocation
     *  order instead of racing their async fetches to completion. */
    async capture(opts: {inlineFonts?: boolean; plain?: boolean} = {}): Promise<{frame: DomFrame; domChanged: boolean; cssChanged: boolean} | null> {
        const prev = this.captureQueue;
        let release!: () => void;
        this.captureQueue = new Promise<void>((resolve) => {
            release = resolve;
        });
        await prev;
        try {
            return await this.captureNow(opts);
        } finally {
            release();
        }
    }

    /** Capture the root.
     *
     *  opts.plain — CONTENT scope ("the (DOM frame) mirroring is not too
     *  accurate; it should view without themes/design — like html only;
     *  not everything mirrored"): the caller points the root at the
     *  workspace CONTENT region and sets `plain`, and the frame ships
     *  with a NEUTRAL wrapper (white backdrop, no <html>/body theme
     *  classes, no theme CSS variables) and the tiny baseline stylesheet
     *  (REMOTE_FRAME_PLAIN_CSS) instead of the host's whole-page CSS —
     *  the guest sees the content's HTML, clean and themeless, at a
     *  fraction of the capture cost (no stylesheet fetch, no font
     *  inlining, a far smaller subtree to clone+serialize — also the
     *  "slower than the other option" part of the report). */
    private async captureNow(opts: {inlineFonts?: boolean; plain?: boolean} = {}): Promise<{frame: DomFrame; domChanged: boolean; cssChanged: boolean} | null> {
        const root = this.rootProvider();
        if (!root) return null;
        const rect = root.getBoundingClientRect();
        const width = Math.max(1, Math.round(rect.width));
        const height = Math.max(1, Math.round(rect.height));
        // The root's viewport offset — the coordinate-space anchor every
        // input mapping + cursor paint needs (see DomFrame.originX/Y).
        const originX = Math.round(rect.left);
        const originY = Math.round(rect.top);

        // Clone + faithfully repair what a detached tree cannot carry.
        // The preferred root is document.body — the app shell PLUS every
        // body-level portal overlay (open dialogs, menus, popovers,
        // tooltips, toasts) lives under it, so a host mid-dialog streams
        // the dialog too instead of the bare shell behind it.
        const isBody = root === document.body;
        const clone = root.cloneNode(true) as HTMLElement;
        clone.removeAttribute("id");
        // PLAIN-SCOPE PIXEL DISCIPLINE — the canvas/video snapshots carry
        // the HOST'S THEME COLORS (the minimap, the plots, any canvas-drawn
        // chrome) and toDataURL is the single most expensive per-capture
        // step; the content scope is a themeless plain-HTML document, so
        // live canvases and videos degrade to the honest placeholder box
        // there ("it should view without themes/design — like html only"),
        // which is both truer to the scope and faster per frame. APP scope
        // keeps the full snapshot fidelity.
        snapshotCanvases(root, clone, opts.plain === true);
        snapshotVideos(root, clone, opts.plain === true);
        placeholderIframes(root, clone);
        // The repair walk FIRST — it pairs the live tree against the
        // clone by document order and count; any pass that REMOVES
        // elements (the plain-chrome strip) must stay AFTER it (the
        // original contract: "runs after the alignment-sensitive
        // parallel walks"). The snapshot passes above only ever REPLACE
        // one node with one node (canvas→img), so the pairing survives
        // them; removals would not.
        const walk = repairLiveState(root, clone);
        const scrollRules = walk.rules;
        // srcset/srcset-dpr would pick an alternative resource the image
        // cache never encoded — the plain src wins in the frame.
        clone.querySelectorAll("img[srcset]").forEach((img) => {
            img.removeAttribute("srcset");
            img.removeAttribute("sizes");
        });
        // PLAIN-CHROME STRIP runs BEFORE the image inlining (it matches
        // ORIGINAL src strings, pre-data-URL) and AFTER the repair walk
        // (it REMOVES elements; the walk's live/clone pairing would not
        // survive a removal in between) — see stripPlainChrome.
        if (opts.plain) {
            stripPlainChrome(root, clone);
        }
        await inlineImageSourcesCached(clone);
        // AFTER the parallel-walk repairs (they need the live/clone
        // element counts to match), hollow out <script>/<noscript>/<template>
        // payloads — they would ride every frame as inert XML otherwise,
        // and hydration/inline scripts can be tens of KB of dead weight
        // per capture. The (near-)empty tags stay so the NEXT repair walk
        // still aligns 1:1 with the live tree.
        clone.querySelectorAll("script, noscript, template").forEach((el) => {
            el.textContent = "";
            el.removeAttribute("src");
            el.removeAttribute("integrity");
            el.removeAttribute("async");
            el.removeAttribute("defer");
        });
        // Same post-repair rule, still alignment-safe: strip the HOST's
        // session chrome — the floating session bar and the acting
        // guests' ghost-cursor overlay (every element marked
        // data-collab-chrome). Without this the chrome rode every DOM
        // frame and echoed back into the popups: a moving guest saw
        // their OWN pointer twice (their real cursor plus the ghost
        // cursor captured inside the frame — a true feedback loop,
        // guest input → host overlay → captured frame → back to the
        // guest), and the host-only session bar covered part of the
        // mirrored screen. The guest's popup chrome renders on the
        // guest side; host chrome belongs to the host screen only.
        clone.querySelectorAll("[data-collab-chrome]").forEach((el) => {
            el.remove();
        });
        // FIELD-LEVEL REDACTION, subtree flavor: any element marked
        // data-redact="block" is REMOVED from the mirror entirely (the
        // settings dialog marks itself - "a settings page open during a
        // share is streamed in app scope" never carries API keys again).
        clone.querySelectorAll('[data-redact="block"]').forEach((el) => {
            el.remove();
        });
        // PLAIN (content) scope — "it should view without themes/design —
        // like html only; not everything mirrored": the whole-page
        // stylesheet is already replaced by the neutral baseline, and the
        // IDE chrome (toolbar buttons, icon svgs, small icon imgs,
        // transparent overlays) is dropped by stripPlainChrome above — the
        // guest reads the CONTENT (code text, output, tables, figures),
        // none of the host's controls. What remains still carries its
        // inline `style="…"` attributes (syntax colors, theme fonts,
        // absolute overlay geometry) — without any stylesheet to counter
        // them, the theme bled straight through. Strip BOTH the inline
        // styles and the (now meaningless) class lists so the guest reads
        // a clean plain-HTML document: text flow, tables, images — none of
        // the host's look. Structural attributes (value/checked/hidden/
        // colspan…) stay; only presentation rides off. APP scope keeps
        // everything (the full remote-desktop mirror).
        if (opts.plain) {
            clone.querySelectorAll("*").forEach((el) => {
                el.removeAttribute("style");
                el.removeAttribute("class");
            });
        }

        // The STYLESHEET stays SCROLL-FREE — scroll-offset rules ride
        // INSIDE the frame's own SVG (a second <style> after the stub)
        // instead of the CSS channel: baking them into `css` changed the
        // cssHash on every scroll tick, so a scrolled APP-scope stream
        // re-shipped the ENTIRE page stylesheet with every frame (the
        // "collaboration is very slow" bulk case — the CSS channel's
        // whole point is that the stylesheet ships only when it truly
        // changes).
        const css = opts.plain
            // CONTENT scope — the neutral baseline ships in the frame
            // itself (tiny; no CSS channel round-trip for the guest).
            ? REMOTE_FRAME_PLAIN_CSS
            : await collectPageCssCached(opts.inlineFonts === true);
        const cssHash = opts.plain
            ? PLAIN_CSS_HASH
            : (cachedCss !== null && cachedCss.text === css ? cachedCss.hash : cssBlockHash(css));
        // CONTENT scope paints a plain white backdrop — the host's theme
        // color must NOT bleed into the mirrored frame.
        const backdrop = opts.plain ? "#ffffff" : pageBackdropColor();
        // The THEME context — APP scope only. The wrapper div carries the
        // <html>/body classes (the class-based dark mode being the big one: without
        // `dark` on an ancestor every dark-scoped rule misses and
        // dark-mode frames render in light colors) plus their runtime
        // inline CSS variables (theme family vars, text scaling). Content
        // scope deliberately carries NEITHER — the mirrored content reads
        // as the host's themed IDE only in app scope.
        const theme = opts.plain ? {classes: "", style: ""} : themeContextForFrame();
        const wrapperClass = theme.classes ? ` class="${escapeXmlAttr(theme.classes)}"` : "";
        const wrapperStyle =
            `width:${width}px;height:${height}px;background:${backdrop};` +
            (theme.style ? escapeXmlAttr(theme.style).replace(/;\s*$/, "") + ";" : "");
        const xml = new XMLSerializer().serializeToString(clone);
        // A body root serializes its CHILDREN (a <body> element inside
        // XHTML foreignObject renders oddly; the shell + portals render
        // exactly as children of the themed wrapper). Any other root
        // keeps serializing as itself (the legacy shell-selector path).
        const inner = isBody
            ? xml.replace(/^<body[^>]*>/, "").replace(/<\/body>\s*$/, "")
            : xml;
        // The scroll-emulation rules go in their own <style> AFTER the
        // CSS stub: the stub is the guest's stitch point for the cached
        // stylesheet, and the scroll rules must (a) ride every frame —
        // they describe THIS capture's offsets — and (b) still cascade
        // after the stylesheet (their declarations are !important, but
        // keeping source order stable is free).
        const scrollStyle = scrollRules ? `<style><![CDATA[${scrollRules}]]></style>` : "";
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs><style><![CDATA[${REMOTE_FRAME_CSS_STUB}]]></style>${scrollStyle}</defs><foreignObject x="0" y="0" width="${width}" height="${height}"><div xmlns="http://www.w3.org/1999/xhtml"${wrapperClass} style="${wrapperStyle}">${inner}</div></foreignObject></svg>`;
        const domChanged = svg !== this.lastDom;
        const cssChanged = css !== this.lastCss;
        this.lastDom = svg;
        this.lastCss = css;
        return {frame: {dom: svg, css, cssHash, width, height, originX, originY, capped: walk.capped}, domChanged, cssChanged};
    }
}

/* ── The screen engine ─────────────────────────────────────────── */

/** Rasterize the getDisplayMedia track onto an offscreen canvas at a
 *  capped resolution + JPEG quality — the pixel-frame engine. */
export class ScreenFrameCapturer {
    private stream: MediaStream | null = null;
    private video: HTMLVideoElement | null = null;
    private canvas: HTMLCanvasElement | null = null;
    private lastDataUrl = "";
    // The share grant's AUDIO side (issue the screen share used to
    // be video-only) — null until start() finds an audio track in the
    // grant and a MediaRecorder for it.
    private audioTrack: MediaStreamTrack | null = null;
    private audioRecorder: MediaRecorder | null = null;

    get active(): boolean {
        return this.stream !== null;
    }

    /** The share's decoded video element — exposed so the capture loop
     * can schedule FRAME-SYNCED ticks through requestVideoFrameCallback
     * (each capture lands right after the source produced a new frame;
     * null when no share is active). */
    get videoElement(): HTMLVideoElement | null {
        return this.video;
    }

    /** Ask for the app window/region. Resolves false when the user
     *  cancelled the picker or the API is unavailable. The ask includes
     *  SYSTEM AUDIO — withSystemAudio (the host's toggle)
     *  controls whether the grant even REQUESTS an audio track: the
     *  picker offers a "share audio" checkbox only when asked, and a
     *  grant without an audio track simply keeps the video-only
     *  behavior. */
    async start(withSystemAudio: boolean = true): Promise<boolean> {
        if (typeof navigator === "undefined" || !navigator.mediaDevices?.getDisplayMedia) return false;
        // A start() while a share is still live ORPHANS the old grant —
        // its tracks keep capturing with no owner stopping them. The
        // caller's engine guard only flips after this async ask resolves,
        // so a second ask can slip in; tear the old grant down first.
        this.stop();
        try {
            // IDEAL-BASED FRAME RATE — a flat `frameRate: 30` asked the
            // capturer to produce THIRTY frames per second regardless of
            // the shipping cap (12 fps auto), so the encoder skipped more
            // than half of every second's work at the capture source and
            // the picker/browsers that honor the ask burned CPU on frames
            // nobody ships. An `ideal` hint lets the browser deliver at
            // the capped cadence while keeping the `max` headroom for a
            // guest who explicitly picks a higher fps.
            this.stream = await navigator.mediaDevices.getDisplayMedia({
                video: {frameRate: {ideal: 12, max: 30}},
                audio: withSystemAudio,
            });
        } catch {
            return false; // permission denied / picker cancelled
        }
        const video = document.createElement("video");
        video.muted = true;
        video.playsInline = true;
        // The element never mounts — only the decoder pipeline is used.
        video.srcObject = this.stream;
        this.video = video;
        try {
            await video.play();
        } catch {
            /* autoplay policy — frames may still tick */
        }
        this.canvas = document.createElement("canvas");
        this.startAudio();
        return true;
    }

    /** Boot the audio path when the grant included a track: ONE
     *  MediaRecorder over the ISOLATED audio track (a recorder over
     *  the whole display stream would mux the video in), Opus-in-WebM
     *  at a 24 kbps target, emitting an ondataavailable chunk every
     *  ~500 ms for the session to relay. When the user shared WITHOUT
     *  audio (their picker's choice) or the browser cannot record,
     *  nothing happens — the video path is untouched. */
    private startAudio(): void {
        this.audioTrack = null;
        this.audioRecorder = null;
        const track = this.stream?.getAudioTracks()[0] ?? null;
        if (!track || typeof MediaRecorder === "undefined") return;
        let recorder: MediaRecorder | null = null;
        // Opus first; a browser without the codec profile takes plain
        // WebM (still chunkable through the same relay path).
        for (const mime of ["audio/webm;codecs=opus", "audio/webm"]) {
            try {
                if (typeof MediaRecorder.isTypeSupported === "function" && !MediaRecorder.isTypeSupported(mime)) continue;
                recorder = new MediaRecorder(new MediaStream([track]), {
                    mimeType: mime,
                    audioBitsPerSecond: 24000,
                });
                break;
            } catch {
                /* unsupported profile — try the next candidate */
            }
        }
        if (!recorder) return;
        this.audioTrack = track;
        this.audioRecorder = recorder;
        try {
            // timeslice 500 ms — a steady chunk cadence the relay's
            // droppable-op policy can shed under congestion.
            this.audioRecorder.start(500);
        } catch {
            // The track cannot be recorded (already ended?) — the
            // video engine continues alone.
            this.audioRecorder = null;
            this.audioTrack = null;
        }
    }

    /** The share's AUDIO pipeline when the grant included a track —
     *  the captured track plus the ALREADY-STARTED MediaRecorder (500 ms
     *  timeslices) whose ondataavailable the session wires to the
     *  relay. Null when the user shared video-only. */
    get audio(): {track: MediaStreamTrack; recorder: MediaRecorder} | null {
        if (!this.audioTrack || !this.audioRecorder) return null;
        return {track: this.audioTrack, recorder: this.audioRecorder};
    }

    /** Kill the share's AUDIO path MID-STREAM (the host's system-audio
     *  toggle turned off while the screen engine runs): the recorder
     *  stops (flushing its tail chunk) and the audio track ends — the
     *  video frames continue untouched. Re-enabling needs the NEXT
     *  share grant (the picker asks for audio at start only). */
    stopAudio(): void {
        if (this.audioRecorder && this.audioRecorder.state !== "inactive") {
            try {
                this.audioRecorder.stop();
            } catch {
                /* already stopped */
            }
        }
        this.audioRecorder = null;
        try {
            this.audioTrack?.stop();
        } catch {
            /* the track follows the stream's teardown anyway */
        }
        this.audioTrack = null;
    }

    stop(): void {
        // The recorder FIRST — recorder.stop() flushes its tail chunk
        // through ondataavailable before the track dies.
        if (this.audioRecorder && this.audioRecorder.state !== "inactive") {
            try {
                this.audioRecorder.stop();
            } catch {
                /* already stopped */
            }
        }
        this.audioRecorder = null;
        this.audioTrack = null;
        this.stream?.getTracks().forEach((t) => t.stop());
        this.stream = null;
        this.video = null;
        this.canvas = null;
        this.lastDataUrl = "";
    }

    /** The picker's "stop sharing" browser bar ends the track — the
     *  host engine falls back to the DOM engine when this flips. */
    get ended(): boolean {
        return this.stream !== null && this.stream.getVideoTracks().some((t) => t.readyState === "ended");
    }

    /** Capture one JPEG data-URL frame at ≤ targetW CSS px wide —
     *  null while the decoder has no dimensions yet, and `changed:
     *  false` for a byte-identical frame (idle screens emit nothing).
     *  srcW/srcH carry the SOURCE track's device-pixel dims (the
     *  share-shape detector's input — the shipped frame is downscaled,
     *  so the wire dims alone cannot tell a whole-monitor share from a
     *  window or browser-tab share). */
    capture(targetW: number, quality: number): { dataUrl: string; w: number; h: number; srcW: number; srcH: number; changed: boolean } | null {
        const video = this.video;
        const canvas = this.canvas;
        if (!video || !canvas) return null;
        const vw = video.videoWidth;
        const vh = video.videoHeight;
        if (!vw || !vh) return null;
        const scale = Math.min(1, targetW / vw);
        const w = Math.max(1, Math.round(vw * scale));
        const h = Math.max(1, Math.round(vh * scale));
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) return null;
        ctx.drawImage(video, 0, 0, w, h);
        try {
            const dataUrl = canvas.toDataURL("image/jpeg", quality);
            const changed = dataUrl !== this.lastDataUrl;
            this.lastDataUrl = dataUrl;
            return {dataUrl, w, h, srcW: vw, srcH: vh, changed};
        } catch {
            return null; // tainted canvas (should not happen — own capture)
        }
    }
}

/** Engine metadata for UI badges + the frame wire. */
export const REMOTE_ENGINE_META: Record<RemoteCaptureEngine, {label: string; blurb: string}> = {
    dom: {
        label: "DOM frames",
        blurb: "The app view is serialized and streamed on every visual change — vector-sharp at any zoom, works everywhere, zero traffic while idle.",
    },
    screen: {
        label: "Screen video",
        blurb: "A live screen-capture video of the app window, rasterized to pixel frames at a capped rate — the smoothest tier (needs the one-time share prompt; the desktop app auto-picks its own window).",
    },
};
