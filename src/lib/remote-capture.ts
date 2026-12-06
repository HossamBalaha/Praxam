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
import {REMOTE_FRAME_CSS_STUB} from "@/lib/remote-display";

/* ── Shared CSS / image caches (both engines serialize; only the
 *    DOM engine needs them — kept module-local so a re-created
 *    engine does not pay the warm-up again) ─────────────────────── */

interface CssCacheEntry {
    text: string;
    signature: string;
    withFonts: boolean;
}

let cachedCss: CssCacheEntry | null = null;

/** Signature of the document's stylesheet set — detects a theme
 *  switch (the app swaps <style> text) or a late-loaded sheet. */
function stylesheetSignature(): string {
    const sheets = Array.from(document.styleSheets);
    const parts = sheets.map((s) => (s as CSSStyleSheet).href ?? "inline");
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
                fontUrlCache.set(raw, "");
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
                fontBytesInlined += buf.byteLength;
                fontUrlCache.set(raw, data);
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
    cachedCss = {text, signature, withFonts: inlineFonts};
    return text;
}

/** Per-src data-URL cache for external images (a workspace logo
 *  re-appears in every frame; the fetch+encode happens once). */
const imageUrlCache = new Map<string, string>();
const IMAGE_CACHE_MAX = 128;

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
            try {
                const res = await fetch(src, {cache: "force-cache"});
                if (!res.ok) return;
                const blob = await res.blob();
                const dataUrl = await new Promise<string>((resolve) => {
                    const fr = new FileReader();
                    fr.onload = () => resolve(String(fr.result));
                    fr.onerror = () => resolve("");
                    fr.readAsDataURL(blob);
                });
                if (!dataUrl) return;
                if (imageUrlCache.size >= IMAGE_CACHE_MAX) {
                    const oldest = imageUrlCache.keys().next().value;
                    if (oldest !== undefined) imageUrlCache.delete(oldest);
                }
                imageUrlCache.set(src, dataUrl);
                img.setAttribute("src", dataUrl);
            } catch {
                /* offline / expired blob — leave the attribute */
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
 *  ship it only when it changes (the CSS channel). */
export interface DomFrame {
    dom: string;
    css: string;
    cssHash: string;
    width: number;
    height: number;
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
 *  most visible “not everything mirrored” hole of the old engine).
 *  Tainted canvases (CORS-drawn content) keep the gray placeholder. */
function snapshotCanvases(root: Element, clone: HTMLElement): void {
    const liveCanvases = Array.from(root.querySelectorAll("canvas"));
    const copyCanvases = Array.from(clone.querySelectorAll("canvas"));
    if (liveCanvases.length !== copyCanvases.length || liveCanvases.length === 0) return;
    const cap = Math.min(liveCanvases.length, CANVAS_SNAPSHOT_CAP);
    for (let i = 0; i < cap; i++) {
        const live = liveCanvases[i];
        const rect = live.getBoundingClientRect();
        if (live.width === 0 || live.height === 0 || rect.width < 1 || rect.height < 1) {
            copyCanvases[i].replaceWith(placeholderBox(rect.width, rect.height, ""));
            continue;
        }
        try {
            const dataUrl = live.toDataURL("image/png");
            const img = document.createElement("img");
            img.setAttribute("src", dataUrl);
            img.setAttribute("alt", "");
            img.setAttribute("draggable", "false");
            img.style.width = `${Math.round(rect.width)}px`;
            img.style.height = `${Math.round(rect.height)}px`;
            img.style.display = "block";
            copyCanvases[i].replaceWith(img);
        } catch {
            copyCanvases[i].replaceWith(placeholderBox(rect.width, rect.height, ""));
        }
    }
    // Beyond the cap: the honest gray box (a page with 100 canvases
    // keeps the first 48 live; the rest degrade visibly, not silently).
    for (let i = cap; i < copyCanvases.length; i++) {
        const rect = liveCanvases[i].getBoundingClientRect();
        copyCanvases[i].replaceWith(placeholderBox(rect.width, rect.height, ""));
    }
}

/** Snapshot live <video> elements into their current-frame image —
 *  a paused-or-playing video's frame rides as a JPEG still. */
function snapshotVideos(root: Element, clone: HTMLElement): void {
    const liveVideos = Array.from(root.querySelectorAll("video"));
    const copyVideos = Array.from(clone.querySelectorAll("video"));
    if (liveVideos.length !== copyVideos.length || liveVideos.length === 0) return;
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
                    const img = document.createElement("img");
                    img.setAttribute("src", dataUrl);
                    img.setAttribute("alt", "");
                    img.setAttribute("draggable", "false");
                    img.style.width = `${Math.round(rect.width)}px`;
                    img.style.height = `${Math.round(rect.height)}px`;
                    img.style.display = "block";
                    copyVideos[i].replaceWith(img);
                    continue;
                }
            } catch {
                /* tainted video — placeholder below */
            }
        }
        copyVideos[i].replaceWith(placeholderBox(rect.width, rect.height, "Live embedded video"));
    }
    for (let i = cap; i < copyVideos.length; i++) {
        const rect = liveVideos[i].getBoundingClientRect();
        copyVideos[i].replaceWith(placeholderBox(rect.width, rect.height, "Live embedded video"));
    }
}

/** Swap live <iframe> elements for placeholders — cross-origin frames
 *  cannot be serialized; the box keeps the layout honest. */
function placeholderIframes(clone: HTMLElement): void {
    clone.querySelectorAll("iframe").forEach((el) => {
        const r = (el as HTMLElement).getBoundingClientRect();
        el.replaceWith(placeholderBox(r.width, r.height, "Live embedded frame"));
    });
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
        if (live.type !== "file") copy.setAttribute("value", live.value);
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
function repairLiveState(root: Element, clone: HTMLElement): string {
    const liveEls = root.querySelectorAll("*");
    const copyEls = clone.querySelectorAll("*");
    if (liveEls.length !== copyEls.length || liveEls.length === 0) return "";
    const rules: string[] = [];
    const cap = Math.min(liveEls.length, MIRROR_WALK_CAP);
    for (let i = 0; i < cap; i++) {
        const live = liveEls[i];
        mirrorFormStateAt(live, copyEls[i]);
        if (live instanceof HTMLElement) emulateScrollOffsetsAt(live, copyEls[i], rules);
    }
    return rules.length > 0 ? "\n" + rules.join("\n") : "";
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

    constructor(rootProvider: () => Element | null) {
        this.rootProvider = rootProvider;
    }

    /** Forget the last capture (a fresh session re-streams the very
     *  first frame even when the screen did not change since). */
    reset(): void {
        this.lastDom = "";
        this.lastCss = "";
    }

    async capture(opts: {inlineFonts?: boolean} = {}): Promise<{frame: DomFrame; domChanged: boolean; cssChanged: boolean} | null> {
        const root = this.rootProvider();
        if (!root) return null;
        const rect = root.getBoundingClientRect();
        const width = Math.max(1, Math.round(rect.width));
        const height = Math.max(1, Math.round(rect.height));

        // Clone + faithfully repair what a detached tree cannot carry.
        // The preferred root is document.body — the app shell PLUS every
        // body-level portal overlay (open dialogs, menus, popovers,
        // tooltips, toasts) lives under it, so a host mid-dialog streams
        // the dialog too instead of the bare shell behind it.
        const isBody = root === document.body;
        const clone = root.cloneNode(true) as HTMLElement;
        clone.removeAttribute("id");
        snapshotCanvases(root, clone);
        snapshotVideos(root, clone);
        placeholderIframes(clone);
        const scrollRules = repairLiveState(root, clone);
        // srcset/srcset-dpr would pick an alternative resource the image
        // cache never encoded — the plain src wins in the frame.
        clone.querySelectorAll("img[srcset]").forEach((img) => {
            img.removeAttribute("srcset");
            img.removeAttribute("sizes");
        });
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

        const css = (await collectPageCssCached(opts.inlineFonts === true)) + scrollRules;
        const cssHash = cssBlockHash(css);
        const backdrop = pageBackdropColor();
        // The THEME context — the wrapper div carries the <html>/body
        // classes (the class-based dark mode being the big one: without
        // `dark` on an ancestor every dark-scoped rule misses and
        // dark-mode frames render in light colors) plus their runtime
        // inline CSS variables (theme family vars, text scaling).
        const theme = themeContextForFrame();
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
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}"><defs><style><![CDATA[${REMOTE_FRAME_CSS_STUB}]]></style></defs><foreignObject x="0" y="0" width="${width}" height="${height}"><div xmlns="http://www.w3.org/1999/xhtml"${wrapperClass} style="${wrapperStyle}">${inner}</div></foreignObject></svg>`;
        const domChanged = svg !== this.lastDom;
        const cssChanged = css !== this.lastCss;
        this.lastDom = svg;
        this.lastCss = css;
        return {frame: {dom: svg, css, cssHash, width, height}, domChanged, cssChanged};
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

    get active(): boolean {
        return this.stream !== null;
    }

    /** Ask for the app window/region. Resolves false when the user
     *  cancelled the picker or the API is unavailable. */
    async start(): Promise<boolean> {
        if (typeof navigator === "undefined" || !navigator.mediaDevices?.getDisplayMedia) return false;
        try {
            this.stream = await navigator.mediaDevices.getDisplayMedia({
                video: {frameRate: 30},
                audio: false,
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
        return true;
    }

    stop(): void {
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
     *  false` for a byte-identical frame (idle screens emit nothing). */
    capture(targetW: number, quality: number): { dataUrl: string; w: number; h: number; changed: boolean } | null {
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
            return {dataUrl, w, h, changed};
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
