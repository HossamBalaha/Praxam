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

/** The CONTENT-scope DOM frames' entire stylesheet — a tiny NEUTRAL
 *  baseline (font stacks, code/pre shape, list rhythm) instead of the
 *  host's whole-page CSS. Content scope ("it should view without
 *  themes/design — like html only; not everything mirrored") shows the
 *  workspace's HTML as a clean plain document: no host theme classes, no
 *  theme variables, no IDE chrome — readable text, none of the host's
 *  look. Ships inside every content frame (it is a few hundred bytes —
 *  sealed+deflate makes it near-free; no CSS channel needed). */
export const REMOTE_FRAME_PLAIN_CSS = `
html,body{margin:0;}
body{font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:#111;background:#fff;line-height:1.45;}
pre,code,textarea{font-family:ui-monospace,"Cascadia Code","JetBrains Mono",Menlo,Consolas,monospace;}
pre{white-space:pre-wrap;overflow:hidden;margin:0.25em 0;}
code{font-size:0.95em;}
textarea{display:block;width:100%;min-height:1.4em;resize:none;border:0;background:transparent;color:inherit;font-size:0.95em;padding:0;}
img,svg,canvas,video{max-width:100%;height:auto;}
table{border-collapse:collapse;}
td,th{border:1px solid #d4d4d8;padding:2px 6px;text-align:left;}
th{background:#f4f4f5;}
h1,h2,h3,h4{margin:0.4em 0;}
h2,h3{border-bottom:1px solid #e4e4e7;padding-bottom:0.15em;}
p{margin:0.3em 0;}
ul,ol{margin:0.3em 0;padding-left:1.4em;}
blockquote{margin:0.3em 0;padding-left:0.8em;border-left:3px solid #e4e4e7;color:#555;}
a{color:#2563eb;}
[hidden]{display:none;}
`;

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
    /** The capture root's top-left in HOST CLIENT coordinates (DOM
     *  engine) — the CONTENT scope's root sits inside the app shell, so
     *  frame (0,0) is NOT viewport (0,0). Every frame↔host mapping adds
     *  this origin; the host's cx/cy pointer rides FRAME-relative. The
     *  SCREEN engine leaves both undefined (its frame IS the window). */
    ox?: number;
    oy?: number;
    /** Monotonic frame sequence (quality diagnostics on the guest). */
    seq: number;
    /** The HOST's last known pointer position in frame coordinates —
     *  the popup renders a synthetic host cursor from it. */
    cx?: number;
    cy?: number;
    engine: RemoteCaptureEngine;
    /** DOM engine only: which region is mirrored — "content" (the
     *  workspace, themeless) or "app" (the whole shell). Guests badge
     * the scope in the popup ("no indicator showing which mirror scope
     * they are watching"). */
    scope?: "content" | "app";
    /** DOM engine only: the serialization walk hit its cap — deep
     *  scrolled regions render pinned; the guest badges the
     *  simplification instead of silently degrading. */
    capped?: boolean;
    /** Screen engine only: the HOST evaluated its window and found
     *  NON-STANDARD chrome (docked DevTools or a docked side panel
     *  insetting the viewport — see HasNonStandardWindowChrome). The
     *  chrome-compensation math (mapFrameToHost) assumes a title bar
     *  on top + symmetric side borders, so the flag honestly warns
     *  the guest that mirrored cursor positions are approximate
     *  (the amber "Cursor approximate" badge) instead of silently
     *  skewing. */
    chromeSkew?: boolean;
}

/** One chunk of the SCREEN engine's AUDIO path (issue #33: the screen
 *  share used to be video-only). The host records the getDisplayMedia
 *  grant's audio track with MediaRecorder (Opus-in-WebM at a ~500 ms
 *  timeslice, 24 kbps) and posts each chunk through the same op relay
 *  the frames ride — a DISTINCT op kind, so the relay treats it like a
 *  droppable frame under congestion, never stores it in the at-rest
 *  frame cache and never records it in session replay. The fields are
 *  the wire shape as they ride the relay payload. */
export interface RemoteAudioChunk {
    Kind: "audio";
    /** The recorder's mimeType (e.g. "audio/webm;codecs=opus"). */
    Mime: string;
    /** Monotonic chunk counter, starting at 1 per capture session. */
    Seq: number;
    /** The AES-GCM-sealed base64 payload of one recorder chunk — the
     *  guest unseals it with the room key before appending. */
    Data: string;
}

/** The decoded, display-ready frame on the guest side. */
export interface RemoteFrameView {
    /** Displayable URL: a blob: URL for SVG frames, a data: URL for
     *  JPEG frames. */
    url: string;
    fmt: RemoteFrameFormat;
    w: number;
    h: number;
    /** The capture root's viewport origin (DOM engine) — see
     *  RemoteFrameWire.ox/oy. */
    ox: number;
    oy: number;
    seq: number;
    cx: number | null;
    cy: number | null;
    engine: RemoteCaptureEngine;
    at: number;
    scope: "content" | "app";
    capped: boolean;
    /** Screen-engine chromeSkew flag (see RemoteFrameWire.chromeSkew)
     *  — optional because the main transport does not forward it yet;
     *  the guest popup reads the live value from the frame META ops on
     *  its audio sidecar (see remote-display-guest.tsx). */
    chromeSkew?: boolean;
}

/* ── The input wire shapes ─────────────────────────────────────── */

export type RemoteInputKind =
    | "pointer"
    | "click"
    | "dblclick"
    | "contextmenu"
    | "wheel"
    | "key"
    | "text"
    /* DRAG SUPPORT — the press/move/release triple the injector needs
     * to execute guest drags (resizing splits, dragging tabs/files): a
     * plain click op carries no lifetime, so a press-hold-move-release
     * gesture could never reach the host as one continuous sequence
     * ("guest drags never execute"). The three kinds map to the DOM
     * contract: dragstart = pointerdown+mousedown, dragmove =
     * pointermove+mousemove with buttons held, dragend =
     * pointerup+mouseup. */
    | "dragstart"
    | "dragmove"
    | "dragend";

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
    /** Per-sender monotonically increasing text-op sequence number —
     * large pastes ride MULTIPLE text ops (the cap is per-op), and
     * under congestion the relay can land them out of order; the host
     * reassembles by (senderId, seq) instead of trusting wire order. */
    seq?: number;
    /** Whether this text op CONTINUES the previous one (a chunked
     * paste) — set on every chunk after the first. */
    part?: boolean;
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
        domMinIntervalMs: 300,
        inlineFonts: true,
    },
    balanced: {
        label: "Balanced",
        blurb: "The default trade-off: no webfont embedding, mid JPEG quality, a nimbler capture cadence — crisp and light.",
        jpegQuality: 0.72,
        domMinIntervalMs: 180,
        inlineFonts: false,
    },
    fast: {
        label: "Fast",
        blurb: "Latency first: lower JPEG quality, the tightest capture spacing — for demonstrations where responsiveness beats polish.",
        jpegQuality: 0.55,
        domMinIntervalMs: 110,
        inlineFonts: false,
    },
};

/** The quality ranking used when merging requests (sharpest wins). */
const QUALITY_ORDER: Record<RemoteStreamQuality, number> = {fast: 0, balanced: 1, sharp: 2};

/* TIER ESCALATION POLICY (#11) — the tier is the EXPENSIVE axis of a
 * merged stream: "sharp" embeds webfonts into every DOM frame and
 * raises JPEG quality, so ONE guest picking Sharp inflated EVERYONE'S
 * frames through the shared uplink. The cheap axes (fps cap, raster
 * resolution) still merge by max — a higher ask costs nothing for the
 * others — but the tier escalates beyond the host's own default only
 * when the host explicitly allows it (Settings → Collaboration →
 * "Let guests raise the quality tier"; default OFF). */
export function mergeStreamTargets(
    defaults: RemoteStreamQualityWire,
    requests: RemoteStreamQualityWire[],
    allowTierEscalation: boolean = false
): RemoteStreamQualityWire {
    let fps = defaults.fps;
    let resolution = defaults.resolution;
    let quality = defaults.quality;
    for (const r of requests) {
        if (r.fps > fps) fps = r.fps;
        if (r.resolution > resolution) resolution = r.resolution;
        if (allowTierEscalation && QUALITY_ORDER[r.quality] > QUALITY_ORDER[quality]) quality = r.quality;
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

/** What "Auto" resolves to per capture engine — BOTH engines now
 *  resolve to 10 fps in auto: the DOM engine is a fidelity-first
 *  vector stream (its tier's spacing already throttles the cadence,
 *  so a livelier cap is safe — it read noticeably laggier than the
 *  screen engine at the old 8, "is also slower than the other
 *  option"); the screen engine ships JPEG pixel frames through the
 *  POST relay, where every extra frame is real uplink bandwidth — 10
 *  fps keeps the auto tier inside a typical home uplink while still
 *  reading as live video (a guest who wants more picks a concrete fps
 *  explicitly). */
const AUTO_FPS: Record<RemoteCaptureEngine, number> = {dom: 10, screen: 10};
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

/* ── Congestion-adaptive quality (the auto tier's downgrade ladder) ── */

/** The downgrade ladder, highest fidelity first — a step count of 0 is
 *  the baseline the "auto" mode resolved to. */
const QUALITY_LADDER: readonly RemoteStreamQuality[] = ["sharp", "balanced", "fast"];

/** Step a resolved tier DOWN the fidelity ladder (steps <= 0 returns
 *  the tier unchanged; the ladder floors at "fast"). Pure — the guest
 *  popup's congestion adaptation calls this when its rolling frame
 *  health window says the link cannot carry the current tier. */
export function StepQualityTier(tier: RemoteStreamQuality, steps: number): RemoteStreamQuality {
    if (!Number.isFinite(steps) || steps <= 0) return tier;
    const idx = QUALITY_LADDER.indexOf(tier);
    if (idx < 0) return tier;
    return QUALITY_LADDER[Math.min(QUALITY_LADDER.length - 1, idx + Math.floor(steps))];
}

/** One arrival sample in the guest's rolling congestion window. */
export interface FrameArrivalSample {
    /** performance.now() of the frame's arrival. */
    at: number;
    /** The frame's wire seq (gaps in seq = frames the relay dropped
     *  under congestion — the relay treats frame ops as droppable). */
    seq: number;
}

/** Evaluate a rolling window of arrival samples against the wanted
 *  cadence. Returns the congestion VERDICT the auto tier reacts to:
 *  "congested" (seq drops or sustained slow cadence while frames ARE
 *  flowing), "healthy" (frames flowing at cadence, no drops), or
 *  "idle" (too little traffic to judge — static content ships nothing,
 *  which is NOT congestion). Pure. */
export function EvaluateFrameHealth(
    samples: readonly FrameArrivalSample[],
    now: number,
    windowMs: number,
    wantedFps: number
): "congested" | "healthy" | "idle" {
    const inWindow = samples.filter((s) => now - s.at <= windowMs);
    // Below the judging floor there is nothing to measure — a static
    // host screen ships no frames at all, and that must never read as
    // congestion (the auto tier would downgrade a healthy link).
    if (inWindow.length < 5) return "idle";
    let arrived = 0;
    let dropped = 0;
    for (let i = 1; i < inWindow.length; i++) {
        const seqDelta = inWindow[i].seq - inWindow[i - 1].seq;
        if (seqDelta > 1) dropped += seqDelta - 1;
        arrived += 1;
    }
    // PRIMARY signal — the relay drops frame ops under congestion, so
    // seq holes are direct evidence the link or the relay is choked.
    if (dropped / (arrived + dropped) > 0.2) return "congested";
    // SECONDARY signal — while frames ARE flowing steadily, a median
    // inter-arrival gap far above the wanted cadence says the pipe is
    // too slow for the current tier (judged on the median, not the
    // mean: one stall after tab-switch must not trip it).
    const gaps: number[] = [];
    for (let i = 1; i < inWindow.length; i++) {
        const gap = inWindow[i].at - inWindow[i - 1].at;
        if (gap > 0) gaps.push(gap);
    }
    if (gaps.length >= 4) {
        gaps.sort((a, b) => a - b);
        const median = gaps[Math.floor(gaps.length / 2)];
        const wanted = Math.max(1000 / Math.max(1, wantedFps), 80);
        if (median > wanted * 2.5) return "congested";
    }
    return "healthy";
}

/** The DOM engine's live capture spacing for a tier + fps cap. The tier
 *  baseline (300/180/110 ms) is scaled by the fps ask relative to the
 *  5 fps reference point and clamped to [80 ms, 2× baseline] — so the
 *  default ask keeps today's cadence, a HIGHER ask tightens the spacing
 *  (30 fps ≈ the 80 ms floor) and a LOWER ask relaxes it (2 fps ≈ 1 s
 *  between captures). The floor keeps a runaway ask from serializing
 *  the whole app shell at 30 Hz. the tiers + floor were tightened
 *  (400/250/150 → 300/180/110, floor 100 → 80): the DOM mirror read
 *  noticeably laggier than the screen engine ("is also slower than the
 *  other option ... flickering in the DOM like refreshing the DOM not
 *  smooth") while the payloads stay deflate-compressed, capped and
 *  droppable — a faster cadence, not heavier frames. */
const DOM_INTERVAL_FLOOR_MS = 80;
const DOM_FPS_REFERENCE = 5;
/** The CONTENT scope's tighter floor — the plain-HTML subtree the DOM
 *  engine serializes there is a few dozen elements and the deflated frame
 *  a couple of KB, so captures at 40 ms spacing are far cheaper than an
 *  APP-scope capture at its own floor. Content-scope callers pass this
 *  floor and HALF the tier baseline; app scope keeps the 80 ms floor.
 *  LOWERED 60 → 40 (the continuing "slower than the other option" +
 *  "flickering in the DOM like refreshing" report): at 60 ms the sharp
 *  tier's content-scope spacing was ~150 ms ≈ 6-7 fps — a typing stream
 *  read as big discrete picture jumps, exactly the flicker feel. At
 *  40 ms the same stream runs up to 25 fps and each step is small
 *  enough to read as motion; the payload stays a few KB (deflated) and
 *  the relay keeps its droppable-frame guard for congestion. */
export const DOM_CONTENT_INTERVAL_FLOOR_MS = 40;
export function domEngineIntervalMs(tierIntervalMs: number, fps: number, floorMs: number = DOM_INTERVAL_FLOOR_MS): number {
    const ratio = Math.min(2, Math.max(0.25, DOM_FPS_REFERENCE / Math.max(1, fps)));
    // The floor clamp honors the CONTENT scope's 40 ms (the lowered
    // DOM_CONTENT_INTERVAL_FLOOR_MS) while keeping app scope at its 80 ms
    // minimum — the hard min() keeps the whole-app serialization away
    // from a per-frame budget that would peg the host's main thread.
    const floor = Math.max(40, Math.min(DOM_INTERVAL_FLOOR_MS, floorMs));
    return Math.max(floor, Math.min(tierIntervalMs * 2, Math.round(tierIntervalMs * ratio)));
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
/** HOST live-pointer presence cadence — the tiny {kind:"pointer"} ops
 *  that keep the guests' owner-cursor arrows moving while the DOM
 *  engine's frames themselves only ship on visual change. 50 ms ≈ the
 *  frame rate of a smooth cursor stream, at a few dozen bytes each. */
export const REMOTE_HOST_POINTER_POST_MS = 50;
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
/** Per-op wheel delta the host will actually APPLY to a scroller — a
 *  single trackpad flick event can carry a delta of thousands of px
 *  (momentum scroll spikes), which used to scroll host panels by
 *  whole pages per event. The host clamps each op to this budget. */
export const REMOTE_WHEEL_APPLY_MAX = 400;
/** Host-side injection cooldown per op kind — a flood of identical
 *  events (a stuck key, a runaway wheel) cannot hammer the host DOM. */
export const REMOTE_INPUT_MIN_INTERVAL_MS = 24;
/** Token-bucket burst capacity for text/key ops per (sender, kind) — a
 *  fixed 24 ms cooldown throttled fast typists (a genuine burst of
 *  DIFFERENT keys or a chunked paste arrives well under 24 ms apart);
 *  the bucket allows short bursts while keeping the long-run rate at
 *  one op per REMOTE_INPUT_MIN_INTERVAL_MS. */
export const REMOTE_INPUT_BURST_TOKENS = 8;
/** One text op's payload cap — pastes larger than this split into
 *  multiple ordered chunks (see RemoteInputOp.seq/part). The wire
 *  validator enforces the same bound. */
export const REMOTE_TEXT_OP_MAX_CHARS = 2_048;

/** Clamp one wheel delta to the per-op APPLY budget the host injects
 *  into a scroller (the wire-level REMOTE_WHEEL_MAX bound stays wider
 *  so the validator can keep honest data; the APPLICATION budget is
 *  what a single op may scroll). Pure + unit-tested. */
export function clampWheelDelta(delta: number): number {
    if (!Number.isFinite(delta)) return 0;
    return Math.max(-REMOTE_WHEEL_APPLY_MAX, Math.min(REMOTE_WHEEL_APPLY_MAX, Math.round(delta)));
}

/** The fps estimate over a rolling window of frame timestamps — a
 *  TRUE moving average (frames / elapsed), not 1000/max(80, delta):
 *  the old per-frame reciprocal over-reported after every gap (a
 *  2 s idle followed by a frame read as 12+ fps). Pure + unit-tested. */
export function computeFpsEma(arrivals: number[], now: number, windowMs = 5_000): number {
    const inWindow = arrivals.filter((t) => now - t <= windowMs);
    if (inWindow.length < 2) return inWindow.length === 1 ? 1 : 0;
    const elapsed = (inWindow[inWindow.length - 1] - inWindow[0]) / 1000;
    if (elapsed <= 0.05) return inWindow.length;
    return inWindow.length / Math.max(0.25, elapsed);
}

/* ── Coordinate mapping ─────────────────────────────────────────── */

/**
 * Whether the HOST's window carries NON-STANDARD chrome — docked
 * DevTools or a docked side panel insets the page viewport INSIDE the
 * OS-level window (the panel eats width/height the window still owns),
 * which silently skews the screen engine's chrome-compensation math
 * above (SHAPE 2 assumes a title bar on top + symmetric side borders;
 * a side-docked DevTools shifts the viewport sideways, a bottom-docked
 * one eats height). No web platform API exposes the viewport's true
 * offset inside the window, so the honest fix is DETECTION +
 * DISCLOSURE: the host evaluates this when the screen engine starts
 * (toast) and flags its outgoing screen frames (chromeSkew) so the
 * guest can badge "Cursor approximate" — the mapping math itself is
 * untouched. The thresholds clear NORMAL chrome (title bar + borders +
 * scrollbars ≈ 16–100 px) and DevTools' minimum docked width, so only
 * a genuinely inset panel trips them.
 */
export function HasNonStandardWindowChrome(): boolean {
    try {
        if (typeof window === "undefined") return false;
        // Thresholds: NORMAL window chrome (title bar + borders +
        // scrollbars) tops out around 100-130 px; a docked DevTools or
        // side panel insets at least ~150 px. The previous 180/160 cut
        // MISSED docks in the 160-180 px band (a compact DevTools dock,
        // a narrow side panel) — those windows silently skewed the
        // screen engine's cursor math with no badge. 140 px clears the
        // normal-chrome ceiling (a 4K-maximized window's chrome can
        // reach ~130 px with borders + scrollbars) and catches every
        // real dock from 150 up.
        return window.outerWidth - window.innerWidth > 140 || window.outerHeight - window.innerHeight > 140;
    } catch {
        return false;
    }
}

/**
 * Frame-space → host-viewport space.
 *
 * DOM frames are captured at CSS-pixel resolution with the root's
 * top-left at (originX, originY) in CLIENT coordinates — APP scope
 * pins (0,0); the CONTENT scope's root sits right/below of the
 * sidebar + top chrome, and WITHOUT the origin every injected click
 * landed up-left of its target while the ghost cursor painted
 * down-right (the "mouse if offseted i think?" report). The origin
 * rides every DOM frame (RemoteFrameWire.ox/oy).
 *
 * SCREEN frames capture the WHOLE window at track resolution: the
 * window chrome sits around the app viewport, so the mapping scales
 * back to CSS pixels AND offsets by the viewport origin inside the
 * window (top bar = outerH − innerH; side borders ≈ symmetric).
 */
export function mapFrameToHost(
    x: number,
    y: number,
    frameW: number,
    frameH: number,
    viewportW: number,
    viewportH: number,
    engine: "dom" | "screen" = "dom",
    frameOriginX = 0,
    frameOriginY = 0
): { x: number; y: number } {
    if (engine !== "screen") {
        // DOM engine — the captured root starts at (originX, originY) in
        // client coordinates: translate frame px by the root's offset.
        return {x: x + frameOriginX, y: y + frameOriginY};
    }
    // Screen engine — captured surface → viewport CSS pixels. TWO shapes:
    try {
        const dpr = window.devicePixelRatio || 1;
        const outerW = window.outerWidth || viewportW;
        const outerH = window.outerHeight || viewportH;
        const innerW = window.innerWidth || viewportW;
        const innerH = window.innerHeight || viewportH;
        // The window's chrome around the viewport (titlebar on top,
        // ≈ symmetric side borders) — shared by both shapes below.
        const chromeLeft = Math.max(0, (outerW - innerW) / 2);
        const chromeTop = Math.max(0, outerH - innerH);
        // SHAPE 1 — the user shared the WHOLE MONITOR (the getDisplayMedia
        // picker's default surface in some setups): the track dims match the
        // monitor's device pixels, and the app window sits at (screenX,
        // screenY) INSIDE the captured area. The old math assumed the frame
        // WAS the window — every click landed offset by the window's
        // position on the monitor ("the collaboration is very slow also
        // when sharing the other approach; the mouse if offseted i
        // think?" — this is the offset).
        const monW = window.screen?.width ?? 0;
        const monH = window.screen?.height ?? 0;
        const monWDev = monW > 0 ? Math.round(monW * dpr) : 0;
        const monHDev = monH > 0 ? Math.round(monH * dpr) : 0;
        const tol = (v: number) => Math.max(4, v * 0.02);
        const sharedMonitor =
            monWDev > 0 &&
            monHDev > 0 &&
            frameW > 0 &&
            frameH > 0 &&
            Math.abs(frameW - monWDev) <= tol(monWDev) &&
            Math.abs(frameH - monHDev) <= tol(monHDev);
        if (sharedMonitor) {
            const winX = window.screenX ?? 0; // the window's origin, CSS px
            const winY = window.screenY ?? 0;
            // Frame px → monitor CSS px, then subtract the window origin
            // + its chrome → viewport-relative CSS px.
            const cssPerFrameX = frameW > 0 ? monW / frameW : 1;
            const cssPerFrameY = frameH > 0 ? monH / frameH : 1;
            return {
                x: x * cssPerFrameX - winX - chromeLeft,
                y: y * cssPerFrameY - winY - chromeTop,
            };
        }
        // SHAPE 2 — the user shared the APP WINDOW (or a browser tab):
        // the frame IS the window. Scale back to CSS pixels and offset by
        // the viewport origin inside the window.
        const s = outerW > 0 && frameW > 0 ? frameW / outerW : 1;
        const ox = chromeLeft * s;
        const oy = chromeTop * s;
        const c = s > 0 ? 1 / s : 1;
        return {x: (x - ox) * c, y: (y - oy) * c};
    } catch {
        const sx = frameW > 0 ? viewportW / frameW : 1;
        const sy = frameH > 0 ? viewportH / frameH : 1;
        return {x: x * sx, y: y * sy};
    }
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
    if (type === "pointer" || type === "click" || type === "dblclick" || type === "contextmenu" || type === "dragstart" || type === "dragmove" || type === "dragend") {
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
        if (typeof text !== "string" || text.length === 0 || text.length > REMOTE_TEXT_OP_MAX_CHARS) return null;
        // Control characters never ride text ops (they are keys, not text).
        if (/[\u0000-\u0008\u000e-\u001f\u007f]/.test(text)) return null;
        const seq = isFiniteNum(r.seq) && r.seq >= 0 && r.seq <= Number.MAX_SAFE_INTEGER ? r.seq : undefined;
        const part = r.part === true;
        return {type, text, ...(seq !== undefined ? {seq} : {}), ...(part ? {part: true} : {})};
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
    // The DOM engine's capture-root origin (client px) — bounded like
    // the dimensions; absent on legacy/screen frames (treated as 0,0).
    const ox = r.ox === undefined || r.ox === null ? 0 : (isFiniteNum(r.ox) ? Math.max(-30_000, Math.min(30_000, r.ox)) : 0);
    const oy = r.oy === undefined || r.oy === null ? 0 : (isFiniteNum(r.oy) ? Math.max(-30_000, Math.min(30_000, r.oy)) : 0);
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
    // Mirror-scope + walk-cap badges (DOM engine frames; absent on
    // legacy/screen frames → defaults).
    const scope = r.scope === "app" ? "app" : "content";
    const capped = r.capped === true;
    // The docked-DevTools disclosure flag (screen engine frames) — the
    // guest's "Cursor approximate" badge follows it live.
    const chromeSkew = r.chromeSkew === true;
    return {
        kind: "frame",
        fmt: r.fmt,
        enc: r.enc,
        w: r.w,
        h: r.h,
        ox,
        oy,
        seq: r.seq,
        ...(styleHash !== undefined ? {styleHash} : {}),
        ...(cx !== null ? {cx} : {}),
        ...(cy !== null ? {cy} : {}),
        engine: r.engine,
        scope,
        capped,
        ...(chromeSkew ? {chromeSkew: true} : {}),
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
        case "dragstart":
            return "started a drag";
        case "dragmove":
            return "dragged";
        case "dragend":
            return "finished a drag";
    }
}
