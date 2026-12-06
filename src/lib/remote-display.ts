"use client";

/**
 * remote-display.ts — the shared WIRE CONTRACT of the remodeled
 * collaboration: a true remote-desktop-style remote display.
 *
 * The owner's actually running application is captured as frames
 * (DOM serialization to a self-contained SVG, or screen-video frames
 * rasterized off a getDisplayMedia track) and STREAMED to every
 * connected guest's draggable popup — the guest is literally looking
 * at the owner's screen. Guest input is captured in the popup,
 * mapped from the popup's viewport into the FRAME's coordinate
 * space, relayed to the host, mapped back into the host viewport and
 * INJECTED into the host DOM; the next transmitted frames reflect
 * the visual change.
 *
 * Transport: the same /api/collab relay as always (SSE + POST,
 * door-password rooms, AES-GCM sealed op payloads). New op kinds:
 *   {kind:"frame"}  host → everyone (the stream);
 *   {kind:"input"}  guest → host only (the injected events);
 * and the presence kinds:
 *   {kind:"viewport"}  popups' shared zoom level — relayed ONLY in
 *      Mirror mode (in Individual mode each popup's viewport is
 *      local, the relay drops the frame);
 *   {kind:"uiaction"}  human-readable activity labels;
 *   {kind:"cryptocap"}  AES-GCM capability handshake (sealing).
 *
 * Everything in this module is pure + framework-free (unit-tested
 * in __tests__/remote-display.test.ts) so the host transport
 * (components/collab-session.tsx) and the thin guest client
 * (lib/remote-client.ts) share one implementation of the math.
 */

/* ── The frame wire shapes ─────────────────────────────────────── */

/** How the pixels of a frame are carried. */
export type RemoteFrameFormat = "svg" | "jpeg";

/** The placeholder that marks where a frame's CSS block belongs. The
 *  DOM engine's frames ship WITHOUT the (typically hundreds of KB)
 *  stylesheet — the SVG carries this stub instead, plus a `styleHash`
 *  of the block it expects; the guest stitches its cached CSS for
 *  that hash over the stub before rendering (see stitchFrameCss).
 *  The CSS text itself rides only the frames where it CHANGED (the
 *  `cssData` field) — a whole-app stylesheet on every frame was the
 *  single biggest byte cost of the DOM engine's stream. */
export const REMOTE_FRAME_CSS_STUB = "__PRAXAM_FRAME_CSS__";

/** Splice a frame's CSS block over the stub — the guest-side half of
 *  the CSS channel. Pure + unit-tested. */
export function stitchFrameCss(text: string, css: string): string {
    if (!text.includes(REMOTE_FRAME_CSS_STUB)) return text;
    // Function replacement: a CSS body containing `$&`-style
    // sequences must never be interpreted as replacement patterns.
    return text.replace(REMOTE_FRAME_CSS_STUB, () => css);
}

/** The sealed CSS block may reach this size (a big inlined-font
 *  stylesheet, base64-inflated by sealing) — anything larger falls
 *  back to the host stitching the CSS into the frame itself. */
export const REMOTE_FRAME_CSS_MAX_CHARS = 2 * 1024 * 1024;

/** The transport encoding of the frame text: "z" = raw-DEFLATE +
 *  base64 (CompressionStream — an SVG frame shrinks ~8–12×), "p" =
 *  plain text (the fallback when CompressionStream is missing). */
export type RemoteFrameEncoding = "z" | "p";

/** Which capture engine produced the frame:
 *   "dom"    — DOM serialization of the app shell (the default; works
 *              everywhere, fires only on visual change);
 *   "screen" — WebRTC screen capture (getDisplayMedia of the app
 *              window, rasterized to JPEG at a capped fps). */
export type RemoteCaptureEngine = "dom" | "screen";

/** One outbound/inbound frame as it rides the relay (the `data` is
 *  AES-GCM sealed; everything else is routing-safe metadata). */
export interface RemoteFrameWire {
    kind: "frame";
    /** The sealed frame text (compressed SVG or JPEG data-URL). */
    data: string;
    /** The sealed CSS block (DOM engine) — present ONLY on frames
     *  where the stylesheet changed since the host's last shipped
     *  one; the guest caches it by `styleHash`. */
    cssData?: string;
    /** Hash of the frame's CSS block (DOM engine, stub frames) — the
     *  guest's cache key; a frame without it carries the CSS inline
     *  (the legacy/oversized-stylesheet shape). */
    styleHash?: string;
    fmt: RemoteFrameFormat;
    enc: RemoteFrameEncoding;
    /** Frame dimensions in the HOST's CSS pixels — the coordinate
     *  space every input maps through. */
    w: number;
    h: number;
    /** Monotonic frame sequence (quality diagnostics on the guest). */
    seq: number;
    /** The HOST's last known pointer position in frame coordinates —
     *  the popup renders a synthetic host cursor from it. */
    cx?: number;
    cy?: number;
    engine: RemoteCaptureEngine;
}

/** The decoded, display-ready frame on the guest side. */
export interface RemoteFrameView {
    /** Displayable URL: a blob: URL for SVG frames, a data: URL for
     *  JPEG frames. */
    url: string;
    fmt: RemoteFrameFormat;
    w: number;
    h: number;
    seq: number;
    cx: number | null;
    cy: number | null;
    engine: RemoteCaptureEngine;
    at: number;
}

/* ── The input wire shapes ─────────────────────────────────────── */

export type RemoteInputKind =
    | "pointer"
    | "click"
    | "dblclick"
    | "contextmenu"
    | "wheel"
    | "key"
    | "text";

/** One guest input event, in FRAME coordinates (the host maps them
 *  into its own viewport before injecting — see mapFrameToHost). */
export interface RemoteInputOp {
    type: RemoteInputKind;
    /** Frame-space coordinates (required for the pointer-shaped
     *  kinds; the frame IS the host's screen, so frame px ≈ host CSS
     *  px — see mapFrameToHost for the engine-dependent scale). */
    x?: number;
    y?: number;
    /** Mouse button (0 = left, 1 = middle, 2 = right). */
    button?: number;
    /** Wheel deltas (clamped by the validator). */
    deltaX?: number;
    deltaY?: number;
    /** Keyboard event data (kind "key"). */
    key?: string;
    code?: string;
    ctrl?: boolean;
    shift?: boolean;
    alt?: boolean;
    meta?: boolean;
    /** down=false marks the keyup half of a keystroke. */
    down?: boolean;
    /** Literal text to type (kind "text"). */
    text?: string;
}

/** The viewport announcement a popup broadcasts in Mirror mode —
 *  the shared zoom level every popup follows. In Individual mode
 *  these are never sent (each popup's viewport is local-only). */
export interface RemoteViewportWire {
    kind: "viewport";
    /** Shared zoom scale (1 = 100%). */
    scale: number;
    /** Whether the sender returned to fit-to-window. */
    fit: boolean;
}

/* ── The stream-quality wire (guest → host) ───────────────────── */

/** The quality tiers of the stream: they pick the screen engine's JPEG
 *  quality, the DOM engine's capture cadence, and whether the webfonts
 *  ride DOM frames (the "sharp" fidelity tier). */
export type RemoteStreamQuality = "sharp" | "balanced" | "fast";

/** One guest's stream-quality REQUEST (a presence op — the guest's
 *  popup sends it when the guest tunes Resolution / FPS / Quality in
 *  the popup's Stream menu; the HOST merges every active request
 *  against its own defaults and adapts the live engine). The frames
 *  are broadcast to everyone, so the host serves the MAXIMUM of all
 *  active requests — a lower ask never degrades anyone else. */
export interface RemoteStreamQualityWire {
    kind: "quality";
    /** Wanted frame-rate cap, 1–30 fps. */
    fps: number;
    /** Wanted raster width (the screen engine's pixel cap), in px. */
    resolution: number;
    quality: RemoteStreamQuality;
}

/** The fps bounds a request may carry (the screen engine's tick and
 *  the DOM engine's minimum capture spacing both derive from it). */
export const REMOTE_STREAM_FPS_MIN = 1;
export const REMOTE_STREAM_FPS_MAX = 30;
/** The raster-width caps the picker offers (the screen engine downscales
 *  to the largest of these the guests accept; the DOM engine is vector
 *  and ignores it). */
export const REMOTE_STREAM_RESOLUTIONS = [640, 960, 1280, 1600, 1920] as const;

/** The engine knobs each quality tier maps to (the host consumes these
 *  when it merges the active requests). */
export const REMOTE_QUALITY_TIERS: Record<RemoteStreamQuality, {
    label: string;
    blurb: string;
    /** Screen engine JPEG quality. */
    jpegQuality: number;
    /** DOM engine minimum capture spacing (ms). */
    domMinIntervalMs: number;
    /** Whether @font-face webfonts are inlined into DOM frames. */
    inlineFonts: boolean;
}> = {
    sharp: {
        label: "Sharp",
        blurb: "Full-fidelity frames: webfonts embedded into DOM frames, higher-JPEG screen video — the most faithful picture (heavier frames).",
        jpegQuality: 0.85,
        domMinIntervalMs: 400,
        inlineFonts: true,
    },
    balanced: {
        label: "Balanced",
        blurb: "The default trade-off: no webfont embedding, mid JPEG quality, a nimbler capture cadence — crisp and light.",
        jpegQuality: 0.72,
        domMinIntervalMs: 250,
        inlineFonts: false,
    },
    fast: {
        label: "Fast",
        blurb: "Latency first: lower JPEG quality, the tightest capture spacing — for demonstrations where responsiveness beats polish.",
        jpegQuality: 0.55,
        domMinIntervalMs: 150,
        inlineFonts: false,
    },
};

/** The quality ranking used when merging requests (sharpest wins). */
const QUALITY_ORDER: Record<RemoteStreamQuality, number> = {fast: 0, balanced: 1, sharp: 2};

/** The effective stream targets the host's engines run at: the host's
 *  own defaults fused with every ACTIVE guest request — max fps, max
 *  resolution, sharpest tier (the stream is one broadcast; nobody's
 *  lower ask may degrade anyone else's picture). Pure + unit-tested. */
export function mergeStreamTargets(
    defaults: RemoteStreamQualityWire,
    requests: RemoteStreamQualityWire[]
): RemoteStreamQualityWire {
    let fps = defaults.fps;
    let resolution = defaults.resolution;
    let quality = defaults.quality;
    for (const r of requests) {
        if (r.fps > fps) fps = r.fps;
        if (r.resolution > resolution) resolution = r.resolution;
        if (QUALITY_ORDER[r.quality] > QUALITY_ORDER[quality]) quality = r.quality;
    }
    return {kind: "quality", fps, resolution, quality};
}

/** Clamp a wanted fps to the protocol bounds (settings + pickers stay
 *  honest even when a stale store carries an outlier). */
export function clampStreamFps(fps: number): number {
    return Math.max(REMOTE_STREAM_FPS_MIN, Math.min(REMOTE_STREAM_FPS_MAX, Math.round(fps) || REMOTE_STREAM_FPS_MIN));
}

/* ── The "Auto" stream settings (the Store + pickers carry the
    sentinel; the wire only ever carries concrete numbers) ───────── */

/** The stored stream-fps setting: a concrete cap, or "auto" (resolved
 *  per engine at use time — see resolveStreamFps). */
export type StreamFpsSetting = number | "auto";
/** The stored stream-resolution setting: a concrete cap, or "auto". */
export type StreamResolutionSetting = number | "auto";
/** The stored stream-quality setting: a concrete tier, or "auto". */
export type StreamQualitySetting = RemoteStreamQuality | "auto";

/** What "Auto" resolves to per capture engine — the DOM engine is a
 *  fidelity-first vector stream (its tier's spacing already throttles
 *  the cadence, so a livelier cap is safe); the screen engine ships
 *  JPEG pixel frames through the POST relay, where every extra frame
 *  is real uplink bandwidth — 10 fps keeps the auto tier inside a
 *  typical home uplink while still reading as live video (a guest
 *  who wants more picks a concrete fps explicitly). */
const AUTO_FPS: Record<RemoteCaptureEngine, number> = {dom: 8, screen: 10};
const AUTO_QUALITY: Record<RemoteCaptureEngine, RemoteStreamQuality> = {dom: "sharp", screen: "balanced"};

/** Resolve a stored fps setting ("auto" → engine-appropriate) to the
 *  concrete cap the wire and the engines use. */
export function resolveStreamFps(setting: StreamFpsSetting, engine: RemoteCaptureEngine): number {
    return clampStreamFps(setting === "auto" ? AUTO_FPS[engine] : setting);
}

/** Resolve a stored resolution setting to the concrete raster cap. For
 *  "auto", the caller's reference width (the popup surface the guest
 *  actually sees, or the host's viewport) picks the nearest offered
 *  step — capped at 1280: the raster ask follows the popup's size but
 *  a maximized popup must not force 1920-px JPEG frames on every
 *  participant through a shared uplink (the "collaboration is very
 *  slow" report; a guest who genuinely wants the full raster picks a
 *  concrete resolution explicitly). */
export function resolveStreamResolution(setting: StreamResolutionSetting, referenceWidth: number): number {
    if (setting !== "auto") return clampStreamResolution(setting);
    const width = Number.isFinite(referenceWidth) && referenceWidth > 0 ? referenceWidth : 1280;
    return clampStreamResolution(Math.min(1280, width));
}

/** Resolve a stored quality setting ("auto" → engine-appropriate) to the
 *  concrete tier the wire and the engines use. */
export function resolveStreamQuality(setting: StreamQualitySetting, engine: RemoteCaptureEngine): RemoteStreamQuality {
    return setting === "auto" ? AUTO_QUALITY[engine] : setting;
}

/** The DOM engine's live capture spacing for a tier + fps cap. The tier
 *  baseline (400/250/150 ms) is scaled by the fps ask relative to the
 *  5 fps reference point and clamped to [100 ms, 2× baseline] — so the
 *  default (5 fps, any tier) keeps today's cadence exactly, a HIGHER
 *  ask tightens the spacing (30 fps ≈ the 100 ms floor) and a LOWER
 *  ask relaxes it (2 fps ≈ 1 s between captures). The floor keeps a
 *  runaway ask from serializing the whole app shell at 30 Hz. */
const DOM_INTERVAL_FLOOR_MS = 100;
const DOM_FPS_REFERENCE = 5;
export function domEngineIntervalMs(tierIntervalMs: number, fps: number): number {
    const ratio = Math.min(2, Math.max(0.25, DOM_FPS_REFERENCE / Math.max(1, fps)));
    return Math.max(DOM_INTERVAL_FLOOR_MS, Math.min(tierIntervalMs * 2, Math.round(tierIntervalMs * ratio)));
}

/** The raster cap for a wanted width: the nearest offered resolution
 *  at or above the ask (below the smallest offer, the smallest). */
export function clampStreamResolution(resolution: number): number {
    const offered = [...REMOTE_STREAM_RESOLUTIONS];
    for (const r of offered) if (resolution <= r) return r;
    return offered[offered.length - 1] ?? 1920;
}

/* ── Protocol constants (mirrored by the relay's caps) ─────────── */

/** Sealed frame payloads may reach this size (an on-change SVG frame
 *  of a big workspace + the ~4/3 base64 inflation of compression). */
export const REMOTE_FRAME_MAX_CHARS = 4 * 1024 * 1024;
/** Input ops are tiny (one event each) — anything this size is
 *  hostile and rejected at the door. */
export const REMOTE_INPUT_MAX_CHARS = 8 * 1024;
/** Guest pointer-move cadence (the hover trail only). */
export const REMOTE_POINTER_THROTTLE_MS = 70;
/** Pointer moves only ship when they moved at least this far in frame
 *  space (sub-pixel jitter never becomes traffic). */
export const REMOTE_POINTER_MIN_DELTA = 3;
/** How long a guest's ghost cursor stays "live" on the host's screen
 *  after its last input. */
export const REMOTE_GUEST_CURSOR_TTL_MS = 2_500;
/** Zoom clamps for the popup viewport. */
export const REMOTE_ZOOM_MIN = 0.25;
export const REMOTE_ZOOM_MAX = 4;
/** Wheel deltas clamp (trackpad inertial scrolls included). */
export const REMOTE_WHEEL_MAX = 2_000;
/** Host-side injection cooldown per op kind — a flood of identical
 *  events (a stuck key, a runaway wheel) cannot hammer the host DOM. */
export const REMOTE_INPUT_MIN_INTERVAL_MS = 24;

/* ── Coordinate mapping ─────────────────────────────────────────── */

/**
 * Frame-space → host-viewport space. The DOM engine captures the app
 * shell at CSS-pixel resolution, so the mapping is the identity (the
 * frame coordinate IS the host viewport coordinate — the captured
 * root starts at the viewport origin). The SCREEN engine captures
 * the whole window at track resolution: scale down to the app's CSS
 * pixels and offset by the app shell's viewport origin.
 */
export function mapFrameToHost(
    x: number,
    y: number,
    frameW: number,
    frameH: number,
    viewportW: number,
    viewportH: number
): { x: number; y: number } {
    const sx = frameW > 0 ? viewportW / frameW : 1;
    const sy = frameH > 0 ? viewportH / frameH : 1;
    return {x: x * sx, y: y * sy};
}

/**
 * Popup-space → frame-space on the GUEST: undo the viewport
 * transform (the popup draws the frame at `scale` with the pan
 * offset origin). This is the mapping every guest input passes
 * through before it is relayed.
 */
export function mapPopupToFrame(
    x: number,
    y: number,
    originX: number,
    originY: number,
    scale: number
): { x: number; y: number } {
    if (!(scale > 0)) return {x, y};
    return {x: (x - originX) / scale, y: (y - originY) / scale};
}

/* ── Frame text codec (CompressionStream deflation) ────────────── */

function bytesToBase64(bytes: Uint8Array): string {
    // Chunked conversion — a 300 KB frame cannot ride one
    // String.fromCharCode(...spread) call without blowing the stack.
    let binary = "";
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) {
        binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
    }
    return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
    const binary = atob(b64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    return bytes;
}

/** Compress a frame's text to `z` encoding (raw deflate + base64) —
 *  null when this browser lacks CompressionStream (the caller falls
 *  back to plain "p" text). */
export async function compressFrameText(text: string): Promise<string | null> {
    if (typeof CompressionStream === "undefined") return null;
    try {
        const stream = new Blob([text]).stream().pipeThrough(new CompressionStream("deflate-raw"));
        const buffer = await new Response(stream).arrayBuffer();
        return bytesToBase64(new Uint8Array(buffer));
    } catch {
        return null;
    }
}

/** Decompress a "z" frame back to its SVG/JPEG text — null when
 *  unsupported (the frame is skipped, never half-rendered). */
export async function decompressFrameText(encoded: string): Promise<string | null> {
    if (typeof DecompressionStream === "undefined") return null;
    try {
        const bytes = base64ToBytes(encoded);
        const stream = new Blob([bytes as unknown as BlobPart]).stream().pipeThrough(
            new DecompressionStream("deflate-raw")
        );
        return await new Response(stream).text();
    } catch {
        return null;
    }
}

/* ── Wire validators (defense in depth — every consumer parses with
 *    these before trusting a frame; the relay validates first) ─── */

function isFiniteNum(v: unknown): v is number {
    return typeof v === "number" && Number.isFinite(v);
}

function isIntIn(v: unknown, lo: number, hi: number): v is number {
    return isFiniteNum(v) && Number.isInteger(v) && v >= lo && v <= hi;
}

/** Parse + clamp one guest input op — the host calls this BEFORE
 *  injecting (lib/remote-input.ts) and the guest transport calls it
 *  on the way out for early feedback. Returns null for anything
 *  malformed or out of range. */
export function parseRemoteInput(raw: unknown): RemoteInputOp | null {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    const type = r.type;
    if (type === "pointer" || type === "click" || type === "dblclick" || type === "contextmenu") {
        if (!isFiniteNum(r.x) || !isFiniteNum(r.y)) return null;
        if (r.x < 0 || r.y < 0 || r.x > 30_000 || r.y > 30_000) return null;
        const button = r.button === undefined ? 0 : r.button;
        if (!isIntIn(button, 0, 2)) return null;
        return {type, x: r.x, y: r.y, button};
    }
    if (type === "wheel") {
        if (!isFiniteNum(r.x) || !isFiniteNum(r.y)) return null;
        if (r.x < 0 || r.y < 0 || r.x > 30_000 || r.y > 30_000) return null;
        const dx = typeof r.deltaX === "number" ? Math.max(-REMOTE_WHEEL_MAX, Math.min(REMOTE_WHEEL_MAX, r.deltaX)) : 0;
        const dy = typeof r.deltaY === "number" ? Math.max(-REMOTE_WHEEL_MAX, Math.min(REMOTE_WHEEL_MAX, r.deltaY)) : 0;
        if (!Number.isFinite(dx) || !Number.isFinite(dy)) return null;
        return {type, x: r.x, y: r.y, deltaX: dx, deltaY: dy};
    }
    if (type === "key") {
        const key = r.key;
        if (typeof key !== "string" || key.length === 0 || key.length > 32) return null;
        const code = typeof r.code === "string" && r.code.length <= 32 ? r.code : undefined;
        const down = typeof r.down === "boolean" ? r.down : true;
        return {
            type,
            key,
            ...(code ? {code} : {}),
            ctrl: r.ctrl === true,
            shift: r.shift === true,
            alt: r.alt === true,
            meta: r.meta === true,
            down,
        };
    }
    if (type === "text") {
        const text = r.text;
        if (typeof text !== "string" || text.length === 0 || text.length > 512) return null;
        // Control characters never ride text ops (they are keys, not text).
        if (/[\u0000-\u0008\u000e-\u001f\u007f]/.test(text)) return null;
        return {type, text};
    }
    return null;
}

/** Parse one inbound frame's METADATA (after unsealing, the payload
 *  itself is the frame text) — the guest popup trusts only what this
 *  returns. */
export function parseRemoteFrameMeta(raw: unknown): Omit<RemoteFrameWire, "data" | "cssData"> | null {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    if (r.fmt !== "svg" && r.fmt !== "jpeg") return null;
    if (r.enc !== "z" && r.enc !== "p") return null;
    if (r.engine !== "dom" && r.engine !== "screen") return null;
    if (!isIntIn(r.w, 1, 30_000) || !isIntIn(r.h, 1, 30_000)) return null;
    if (!isIntIn(r.seq, 0, Number.MAX_SAFE_INTEGER)) return null;
    // The CSS channel fields: a styleHash must be a short,
    // control-free token (the guest's cache key); cssData is the
    // sealed stylesheet text, bounded by its own cap (the sealed
    // payload is handled separately by the caller).
    let styleHash: string | undefined;
    if (r.styleHash !== undefined && r.styleHash !== null) {
        if (typeof r.styleHash !== "string" || r.styleHash.length === 0 || r.styleHash.length > 64) return null;
        if (!/^[a-z0-9]+:[0-9]+$/.test(r.styleHash)) return null;
        styleHash = r.styleHash;
    }
    const cx = isFiniteNum(r.cx) ? Math.max(0, Math.min(30_000, r.cx)) : null;
    const cy = isFiniteNum(r.cy) ? Math.max(0, Math.min(30_000, r.cy)) : null;
    return {
        kind: "frame",
        fmt: r.fmt,
        enc: r.enc,
        w: r.w,
        h: r.h,
        seq: r.seq,
        ...(styleHash !== undefined ? {styleHash} : {}),
        ...(cx !== null ? {cx} : {}),
        ...(cy !== null ? {cy} : {}),
        engine: r.engine,
    };
}

/** Parse one inbound viewport announcement (Mirror mode). */
export function parseRemoteViewport(raw: unknown): RemoteViewportWire | null {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    const scale = r.scale;
    if (!isFiniteNum(scale) || scale < REMOTE_ZOOM_MIN || scale > REMOTE_ZOOM_MAX) return null;
    return {kind: "viewport", scale, fit: r.fit === true};
}

/** Parse + clamp one inbound stream-quality request — the relay
 *  validates the same shape server-side; the guest popup runs this
 *  on the way out for early feedback, the host on the way in. */
export function parseRemoteQuality(raw: unknown): RemoteStreamQualityWire | null {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    const fps = r.fps;
    if (!isIntIn(fps, REMOTE_STREAM_FPS_MIN, REMOTE_STREAM_FPS_MAX)) return null;
    const resolution = r.resolution;
    if (!isFiniteNum(resolution) || resolution < 64 || resolution > 7680) return null;
    const quality = r.quality;
    if (quality !== "sharp" && quality !== "balanced" && quality !== "fast") return null;
    return {
        kind: "quality",
        fps,
        resolution: clampStreamResolution(resolution),
        quality,
    };
}

/** Activity label for one guest input op — the same friendly-copy
 *  style as describeMirrorAction (activity feed + Session Replay). */
export function describeRemoteInput(op: RemoteInputOp): string {
    switch (op.type) {
        case "pointer":
            return "moved their pointer";
        case "click":
            return "clicked";
        case "dblclick":
            return "double-clicked";
        case "contextmenu":
            return "right-clicked";
        case "wheel":
            return "scrolled";
        case "key":
            return `${op.down === false ? "released" : "pressed"} ${op.key === " " ? "Space" : op.key}`;
        case "text":
            return "typed";
    }
}
