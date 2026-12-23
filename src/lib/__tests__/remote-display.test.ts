/**
 * remote-display.test.ts — unit tests for the shared WIRE CONTRACT of
 * the remodeled collaboration (the true remote-desktop-style
 * remote display): the frame + input + viewport + stream-quality wire
 * shapes, the defensive validators, the coordinate mapping math
 * (popup-space → frame-space → host-viewport), the stream-target
 * merge (the strongest of all asks wins), the raw-DEFLATE frame codec,
 * and the friendly input labels.
 */

import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {
    clampStreamFps,
    clampStreamResolution,
    compressFrameText,
    decompressFrameText,
    describeRemoteInput,
    domEngineIntervalMs,
    HasNonStandardWindowChrome,
    SourceImpliesUnreportedChrome,
    mapFrameToHost,
    mapPopupToFrame,
    clampWheelDelta,
    computeFpsEma,
    mergeStreamTargets,
    parseRemoteFrameMeta,
    parseRemoteInput,
    parseRemoteQuality,
    parseRemoteViewport,
    REMOTE_FRAME_CSS_STUB,
    REMOTE_QUALITY_TIERS,
    REMOTE_STREAM_FPS_MAX,
    REMOTE_ZOOM_MAX,
    StepQualityTier,
    EvaluateFrameHealth,
    REMOTE_ZOOM_MIN,
    resolveStreamFps,
    resolveStreamQuality,
    resolveStreamResolution,
    stitchFrameCss,
} from "@/lib/remote-display";

describe("parseRemoteInput (the injection gate)", () => {
    it("accepts the pointer-shaped kinds with clamped buttons.", () => {
        expect(parseRemoteInput({type: "pointer", x: 10, y: 20})).toEqual({type: "pointer", x: 10, y: 20, button: 0});
        expect(parseRemoteInput({type: "click", x: 5, y: 6, button: 2})).toEqual({type: "click", x: 5, y: 6, button: 2});
        expect(parseRemoteInput({type: "dblclick", x: 5, y: 6})).toEqual({type: "dblclick", x: 5, y: 6, button: 0});
        expect(parseRemoteInput({type: "contextmenu", x: 5, y: 6})).toEqual({type: "contextmenu", x: 5, y: 6, button: 0});
    });

    it("rejects pointer kinds without finite coordinates.", () => {
        expect(parseRemoteInput({type: "click", y: 5})).toBeNull();
        expect(parseRemoteInput({type: "click", x: -1, y: 5})).toBeNull();
        expect(parseRemoteInput({type: "pointer", x: Number.NaN, y: 5})).toBeNull();
        expect(parseRemoteInput({type: "click", x: 99_999, y: 5})).toBeNull();
        expect(parseRemoteInput({type: "click", x: 5, y: 5, button: 9})).toBeNull();
    });

    it("clamps wheel deltas and keeps the position.", () => {
        const wheel = parseRemoteInput({type: "wheel", x: 100, y: 200, deltaY: 9_999});
        expect(wheel).toEqual({type: "wheel", x: 100, y: 200, deltaX: 0, deltaY: 2_000});
        expect(parseRemoteInput({type: "wheel", x: 100, y: 200, deltaX: -9_999})).toEqual({
            type: "wheel",
            x: 100,
            y: 200,
            deltaX: -2_000,
            deltaY: 0,
        });
    });

    it("accepts key ops with modifiers and rejects empty or oversized keys.", () => {
        expect(parseRemoteInput({type: "key", key: "Enter", code: "Enter", ctrl: true, down: false})).toEqual({
            type: "key",
            key: "Enter",
            code: "Enter",
            ctrl: true,
            shift: false,
            alt: false,
            meta: false,
            down: false,
        });
        expect(parseRemoteInput({type: "key", key: ""})).toBeNull();
        expect(parseRemoteInput({type: "key"})).toBeNull();
        expect(parseRemoteInput({type: "key", key: "x".repeat(40)})).toBeNull();
    });

    it("accepts literal text and rejects control characters.", () => {
        expect(parseRemoteInput({type: "text", text: "hello"})).toEqual({type: "text", text: "hello"});
        expect(parseRemoteInput({type: "text", text: ""})).toBeNull();
        expect(parseRemoteInput({type: "text", text: "a\u0000b"})).toBeNull();
        // The per-op cap is the CHUNK size now (large pastes split into
        // ordered chunks - see RemoteInputOp.seq/part); 600 chars is a
        // legal chunk, anything past the cap is refused.
        expect(parseRemoteInput({type: "text", text: "x".repeat(600)})).toEqual({type: "text", text: "x".repeat(600)});
        expect(parseRemoteInput({type: "text", text: "x".repeat(2_049)})).toBeNull();
    });

    it("carries chunk sequencing fields for ordered pastes.", () => {
        expect(parseRemoteInput({type: "text", text: "a", seq: 3, part: true})).toEqual({type: "text", text: "a", seq: 3, part: true});
        expect(parseRemoteInput({type: "text", text: "a", seq: -1})).toEqual({type: "text", text: "a"});
        expect(parseRemoteInput({type: "text", text: "a", seq: "3" as unknown as number})).toEqual({type: "text", text: "a"});
    });

    it("validates the drag gesture kinds.", () => {
        expect(parseRemoteInput({type: "dragstart", x: 5, y: 6, button: 0})).toEqual({type: "dragstart", x: 5, y: 6, button: 0});
        expect(parseRemoteInput({type: "dragmove", x: 5, y: 6, button: 0})).toEqual({type: "dragmove", x: 5, y: 6, button: 0});
        expect(parseRemoteInput({type: "dragend", x: 5, y: 6, button: 0})).toEqual({type: "dragend", x: 5, y: 6, button: 0});
        expect(parseRemoteInput({type: "dragstart", x: -5, y: 6})).toBeNull();
        expect(parseRemoteInput({type: "dragmove"})).toBeNull();
    });

    it("clamps wheel deltas to the per-op APPLY budget.", () => {
        expect(clampWheelDelta(5_000)).toBe(400);
        expect(clampWheelDelta(-5_000)).toBe(-400);
        expect(clampWheelDelta(-120)).toBe(-120);
        expect(clampWheelDelta(Number.NaN)).toBe(0);
    });

    it("computes a true fps moving average, not a per-frame reciprocal.", () => {
        const now = 10_000;
        // 10 frames over 5 s = 2 fps - a 2 s idle gap before them must
        // not inflate the reading (the old 1000/max(80, delta) showed
        // 12+ fps for exactly this shape).
        const arrivals = [now - 5_000, now - 4_500, now - 4_000, now - 3_500, now - 3_000, now - 2_500, now - 2_000, now - 1_500, now - 1_000, now];
        expect(Math.round(computeFpsEma(arrivals, now))).toBe(2);
        expect(computeFpsEma([], now)).toBe(0);
        expect(computeFpsEma([now], now)).toBe(1);
    });

    it("rejects unknown kinds outright.", () => {
        expect(parseRemoteInput({type: "buffer", file: "a.py", content: "x"})).toBeNull();
        expect(parseRemoteInput(null)).toBeNull();
        expect(parseRemoteInput({})).toBeNull();
    });
});

describe("parseRemoteFrameMeta (what a popup may trust)", () => {
    it("accepts a well-formed frame envelope.", () => {
        const meta = parseRemoteFrameMeta({
            kind: "frame",
            fmt: "svg",
            enc: "z",
            w: 1280,
            h: 800,
            seq: 7,
            cx: 12,
            cy: 30,
            engine: "dom",
        });
        expect(meta).toMatchObject({fmt: "svg", enc: "z", w: 1280, h: 800, seq: 7, cx: 12, cy: 30, engine: "dom"});
    });

    it("carries the screen-engine chromeSkew disclosure flag and defaults it absent.", () => {
        const flagged = parseRemoteFrameMeta({fmt: "jpeg", enc: "p", w: 10, h: 10, seq: 1, engine: "screen", chromeSkew: true});
        expect(flagged?.chromeSkew).toBe(true);
        // Absent or falsy → undefined (the badge clears when the host
        // undocks the panel).
        const plain = parseRemoteFrameMeta({fmt: "jpeg", enc: "p", w: 10, h: 10, seq: 1, engine: "screen"});
        expect(plain?.chromeSkew).toBeUndefined();
        const off = parseRemoteFrameMeta({fmt: "jpeg", enc: "p", w: 10, h: 10, seq: 1, engine: "screen", chromeSkew: false});
        expect(off?.chromeSkew).toBeUndefined();
    });

    it("rejects bad enums, dimensions and sequences.", () => {
        expect(parseRemoteFrameMeta({fmt: "png", enc: "z", w: 10, h: 10, seq: 1, engine: "dom"})).toBeNull();
        expect(parseRemoteFrameMeta({fmt: "jpeg", enc: "q", w: 10, h: 10, seq: 1, engine: "dom"})).toBeNull();
        expect(parseRemoteFrameMeta({fmt: "jpeg", enc: "z", w: 0, h: 10, seq: 1, engine: "dom"})).toBeNull();
        expect(parseRemoteFrameMeta({fmt: "jpeg", enc: "z", w: 10, h: 10, seq: -1, engine: "screen"})).toBeNull();
        expect(parseRemoteFrameMeta({fmt: "jpeg", enc: "z", w: 10, h: 10, seq: 1, engine: "webrtc"})).toBeNull();
    });

    it("clamps out-of-range host cursor positions.", () => {
        const meta = parseRemoteFrameMeta({fmt: "jpeg", enc: "p", w: 10, h: 10, seq: 1, cx: 99_999, engine: "dom"});
        expect(meta?.cx).toBe(30_000);
        // An absent coordinate is simply not carried (undefined).
        expect(meta?.cy).toBeUndefined();
    });

    it("carries a valid CSS-channel styleHash and rejects malformed ones.", () => {
        const meta = parseRemoteFrameMeta({fmt: "svg", enc: "z", w: 10, h: 10, seq: 1, styleHash: "1a2b3c4d:58210", engine: "dom"});
        expect(meta?.styleHash).toBe("1a2b3c4d:58210");
        // Absent stays absent (a self-contained frame).
        expect(parseRemoteFrameMeta({fmt: "svg", enc: "z", w: 10, h: 10, seq: 1, engine: "dom"})?.styleHash).toBeUndefined();
        // Malformed hashes never reach the guest's cache lookup.
        expect(parseRemoteFrameMeta({fmt: "svg", enc: "z", w: 10, h: 10, seq: 1, styleHash: "nope", engine: "dom"})).toBeNull();
        expect(parseRemoteFrameMeta({fmt: "svg", enc: "z", w: 10, h: 10, seq: 1, styleHash: "", engine: "dom"})).toBeNull();
        expect(parseRemoteFrameMeta({fmt: "svg", enc: "z", w: 10, h: 10, seq: 1, styleHash: "x".repeat(80), engine: "dom"})).toBeNull();
        expect(parseRemoteFrameMeta({fmt: "svg", enc: "z", w: 10, h: 10, seq: 1, styleHash: "a b:5", engine: "dom"})).toBeNull();
    });
});

describe("stitchFrameCss (the CSS channel's guest half)", () => {
    it("splices the stylesheet over the stub exactly once.", () => {
        const svg = `<svg><defs><style><![CDATA[${REMOTE_FRAME_CSS_STUB}]]></style></defs><g>body{color:red}</g></svg>`;
        const stitched = stitchFrameCss(svg, "body{background:#111}");
        expect(stitched).toContain("<![CDATA[body{background:#111}]]>");
        expect(stitched).not.toContain(REMOTE_FRAME_CSS_STUB);
    });

    it("never interprets replacement patterns in the CSS body.", () => {
        const svg = `<style><![CDATA[${REMOTE_FRAME_CSS_STUB}]]></style>`;
        // $& / $1 in the stylesheet must land verbatim.
        expect(stitchFrameCss(svg, "content:'$&$1$$'")).toContain("content:'$&$1$$'");
    });

    it("leaves a self-contained frame untouched.", () => {
        const svg = "<svg><style>body{}</style></svg>";
        expect(stitchFrameCss(svg, "body{}")).toBe(svg);
    });
});

describe("parseRemoteViewport (the Mirror-mode zoom sync)", () => {
    it("accepts in-range scales and rejects nonsense.", () => {
        expect(parseRemoteViewport({scale: 1.5, fit: false})).toEqual({kind: "viewport", scale: 1.5, fit: false});
        expect(parseRemoteViewport({scale: REMOTE_ZOOM_MIN, fit: true})).toEqual({kind: "viewport", scale: REMOTE_ZOOM_MIN, fit: true});
        expect(parseRemoteViewport({scale: 0.01})).toBeNull();
        expect(parseRemoteViewport({scale: REMOTE_ZOOM_MAX + 1})).toBeNull();
        expect(parseRemoteViewport({scale: Number.POSITIVE_INFINITY})).toBeNull();
        expect(parseRemoteViewport({})).toBeNull();
    });
});

describe("parseRemoteQuality (the Stream-menu wire)", () => {
    it("accepts a well-formed request and snaps the resolution to the offered caps.", () => {
        expect(parseRemoteQuality({fps: 10, resolution: 1280, quality: "sharp"})).toEqual({
            kind: "quality",
            fps: 10,
            resolution: 1280,
            quality: "sharp",
        });
        // An odd width snaps UP to the nearest offered cap.
        expect(parseRemoteQuality({fps: 5, resolution: 1000, quality: "fast"})?.resolution).toBe(1280);
        expect(parseRemoteQuality({fps: 5, resolution: 200, quality: "fast"})?.resolution).toBe(640);
    });

    it("rejects out-of-range fps, resolutions and unknown tiers.", () => {
        expect(parseRemoteQuality({fps: 0, resolution: 1280, quality: "balanced"})).toBeNull();
        expect(parseRemoteQuality({fps: REMOTE_STREAM_FPS_MAX + 1, resolution: 1280, quality: "balanced"})).toBeNull();
        expect(parseRemoteQuality({fps: 5, resolution: 8_000, quality: "balanced"})).toBeNull();
        expect(parseRemoteQuality({fps: 5, resolution: 1280, quality: "ultra"})).toBeNull();
        expect(parseRemoteQuality({fps: 5, resolution: 1280})).toBeNull();
        expect(parseRemoteQuality(null)).toBeNull();
    });

    it("maps every tier to its engine knobs.", () => {
        // The tiers drive the screen engine's JPEG quality, the DOM
        // engine's minimum capture spacing, and font embedding.
        expect(REMOTE_QUALITY_TIERS.sharp.jpegQuality).toBeGreaterThan(REMOTE_QUALITY_TIERS.balanced.jpegQuality);
        expect(REMOTE_QUALITY_TIERS.balanced.jpegQuality).toBeGreaterThan(REMOTE_QUALITY_TIERS.fast.jpegQuality);
        expect(REMOTE_QUALITY_TIERS.sharp.domMinIntervalMs).toBeGreaterThan(REMOTE_QUALITY_TIERS.balanced.domMinIntervalMs);
        expect(REMOTE_QUALITY_TIERS.fast.domMinIntervalMs).toBeLessThan(REMOTE_QUALITY_TIERS.balanced.domMinIntervalMs);
        expect(REMOTE_QUALITY_TIERS.sharp.inlineFonts).toBe(true);
        expect(REMOTE_QUALITY_TIERS.balanced.inlineFonts).toBe(false);
    });
});

describe("mergeStreamTargets (the host's effective knobs)", () => {
    const defaults = {kind: "quality" as const, fps: 5, resolution: 1280, quality: "sharp" as const};

    it("serves the strongest of all asks — a lower ask never degrades anyone.", () => {
        expect(mergeStreamTargets(defaults, [
            {kind: "quality", fps: 2, resolution: 640, quality: "fast"},
        ])).toEqual({kind: "quality", fps: 5, resolution: 1280, quality: "sharp"});
    });

    it("raises to a guest's stronger ask — but never below the host's own baseline.", () => {
        // fps + resolution raise to the guests' asks; the tier stays at
        // the host's own "sharp" baseline (the sharpest of all inputs —
        // a "balanced" ask never degrades the host's picture).
        expect(mergeStreamTargets(defaults, [
            {kind: "quality", fps: 30, resolution: 640, quality: "fast"},
            {kind: "quality", fps: 10, resolution: 1920, quality: "balanced"},
        ])).toEqual({kind: "quality", fps: 30, resolution: 1920, quality: "sharp"});
    });

    it("returns the host defaults verbatim with no requests.", () => {
        expect(mergeStreamTargets(defaults, [])).toEqual(defaults);
    });

    it("does NOT escalate the tier past the host default unless the host allows it.", () => {
        // One guest asking "sharp" must not inflate everyone's frames:
        // the tier stays at the host's own baseline by default; the
        // cheap axes (fps, resolution) still raise to the max ask.
        expect(mergeStreamTargets(
            {kind: "quality", fps: 5, resolution: 1280, quality: "balanced"},
            [{kind: "quality", fps: 2, resolution: 640, quality: "sharp"}]
        )).toEqual({kind: "quality", fps: 5, resolution: 1280, quality: "balanced"});
    });

    it("escalates the tier past the host default when the host opts in.", () => {
        expect(mergeStreamTargets(
            {kind: "quality", fps: 5, resolution: 1280, quality: "balanced"},
            [{kind: "quality", fps: 30, resolution: 640, quality: "sharp"}],
            true
        )).toEqual({kind: "quality", fps: 30, resolution: 1280, quality: "sharp"});
    });
});

describe("the stream clamps", () => {
    it("clampStreamFps pins odd values into the 1–30 protocol bounds.", () => {
        expect(clampStreamFps(0)).toBe(1);
        expect(clampStreamFps(7.6)).toBe(8);
        expect(clampStreamFps(99)).toBe(REMOTE_STREAM_FPS_MAX);
        expect(clampStreamFps(Number.NaN)).toBe(1);
    });

    it("clampStreamResolution snaps to the nearest offered cap at or above.", () => {
        expect(clampStreamResolution(640)).toBe(640);
        expect(clampStreamResolution(700)).toBe(960);
        expect(clampStreamResolution(1280)).toBe(1280);
        expect(clampStreamResolution(5000)).toBe(1920);
    });
});

describe("the \"auto\" stream resolvers (the engine-aware sentinels)", () => {
    it("resolveStreamFps picks the livelier cap for DOM, the uplink-sane one for screen.", () => {
        // 10, matching the screen engine's auto tier: the DOM engine's
        // tier spacing already throttles the capture cadence, and the
        // old 8 read noticeably laggier than the screen engine
        // ("is also slower than the other option").
        expect(resolveStreamFps("auto", "dom")).toBe(10);
        // 12, not 15: the screen engine ships JPEG frames through the
        // POST relay, where every frame is real uplink bandwidth — but
        // 10 read sluggish on a healthy link, so the auto tier sits at
        // 12 (the congestion ladder steps the raster down, not the fps).
        expect(resolveStreamFps("auto", "screen")).toBe(12);
        // Concrete settings pass through the same clamp as everywhere else.
        expect(resolveStreamFps(5, "dom")).toBe(5);
        expect(resolveStreamFps(30, "screen")).toBe(30);
        expect(resolveStreamFps(99, "dom")).toBe(REMOTE_STREAM_FPS_MAX);
    });

    it("resolveStreamQuality resolves auto to the balanced cadence for both engines.", () => {
        // DOM "auto" is BALANCED (not sharp): the sharp tier's app-scope
        // baseline read laggier than the screen engine (the "is also
        // slower than the other option" report) — balanced halves the
        // spacing at the same capped, deflated payload discipline.
        expect(resolveStreamQuality("auto", "dom")).toBe("balanced");
        expect(resolveStreamQuality("auto", "screen")).toBe("balanced");
        expect(resolveStreamQuality("fast", "dom")).toBe("fast");
        expect(resolveStreamQuality("fast", "screen")).toBe("fast");
    });

    it("resolveStreamResolution tracks the reference width for auto (capped at 1280) and clamps concrete picks.", () => {
        // A small popup surface → the smallest cap; a maximized one never
        // forces heavy 1920-px JPEGs on every participant through a
        // shared uplink — auto caps at 1280 (explicit picks go higher).
        expect(resolveStreamResolution("auto", 500)).toBe(640);
        expect(resolveStreamResolution("auto", 1000)).toBe(1280);
        expect(resolveStreamResolution("auto", 1700)).toBe(1280);
        expect(resolveStreamResolution("auto", 4000)).toBe(1280);
        // A nonsense reference falls back to the auto cap; a concrete pick ignores it.
        expect(resolveStreamResolution("auto", 0)).toBe(1280);
        expect(resolveStreamResolution(960, 100)).toBe(960);
        expect(resolveStreamResolution(1920, 300)).toBe(1920);
    });
});

describe("domEngineIntervalMs (the DOM engine's fps-aware cadence)", () => {
    it("keeps today's cadence exactly at the 5 fps reference point.", () => {
        // The tier baseline × ratio 1 — the pre-Auto behavior is preserved
        // for every default configuration.
        expect(domEngineIntervalMs(REMOTE_QUALITY_TIERS.sharp.domMinIntervalMs, 5)).toBe(
            REMOTE_QUALITY_TIERS.sharp.domMinIntervalMs
        );
        expect(domEngineIntervalMs(REMOTE_QUALITY_TIERS.fast.domMinIntervalMs, 5)).toBe(
            REMOTE_QUALITY_TIERS.fast.domMinIntervalMs
        );
    });

    it("tightens toward the floor on a higher ask and relaxes on a lower one.", () => {
        // 30 fps pulls the sharp tier's 300 ms to the 80 ms floor
        // (the cadence tiers + floor were tightened — see
        // DOM_INTERVAL_FLOOR_MS's comment).
        expect(domEngineIntervalMs(REMOTE_QUALITY_TIERS.sharp.domMinIntervalMs, 30)).toBe(80);
        // 10 fps halves it; 2 fps doubles it (the 2× clamp).
        expect(domEngineIntervalMs(REMOTE_QUALITY_TIERS.sharp.domMinIntervalMs, 10)).toBe(150);
        expect(domEngineIntervalMs(REMOTE_QUALITY_TIERS.sharp.domMinIntervalMs, 2)).toBe(600);
    });

    it("never leaves the [floor, 2× baseline] window even for runaway asks.", () => {
        expect(domEngineIntervalMs(REMOTE_QUALITY_TIERS.fast.domMinIntervalMs, 30)).toBe(80); // the floor guards the fast tier
        expect(domEngineIntervalMs(REMOTE_QUALITY_TIERS.fast.domMinIntervalMs, 1)).toBe(220); // the 2× clamp guards slow asks
    });
});

describe("the coordinate mapping math", () => {
    it("mapFrameToHost is the identity for DOM frames and scales for screen frames.", () => {
        // The DOM engine captures the app shell pinned to the viewport
        // origin — frame space IS host client space, 1:1, whatever the
        // viewport/body-rect size difference (the old spurious
        // viewportW/frameW scale drifted clicks off-target).
        expect(mapFrameToHost(400, 300, 1280, 800, 1280, 800, "dom")).toEqual({x: 400, y: 300});
        expect(mapFrameToHost(400, 300, 1280, 900, 1280, 800, "dom")).toEqual({x: 400, y: 300});
        // The default engine argument is the DOM identity.
        expect(mapFrameToHost(400, 300, 2560, 1600, 1280, 800)).toEqual({x: 400, y: 300});
        // The SCREEN engine at 2× track resolution halves (node env: no
        // window → the scale fallback path).
        expect(mapFrameToHost(400, 300, 2560, 1600, 1280, 800, "screen")).toEqual({x: 200, y: 150});
    });

    it("mapFrameToHost translates DOM frames by the capture-root origin (content-scope offset fix).", () => {
        // The CONTENT scope's root ([data-screenshot-root]) sits at, say,
        // (240, 96) in client space (sidebar + top chrome): frame (0,0) is
        // the root's top-left, NOT the viewport origin. Without the
        // origin, a guest click at frame (100, 100) injected at client
        // (100, 100) — up-left of the target; with it, the click lands on
        // the intended element at client (340, 196).
        expect(mapFrameToHost(100, 100, 1040, 704, 1280, 800, "dom", 240, 96)).toEqual({x: 340, y: 196});
        // Legacy frames (no origin fields) keep the 0,0 default — the
        // APP-scope behavior is unchanged.
        expect(mapFrameToHost(100, 100, 1040, 704, 1280, 800, "dom")).toEqual({x: 100, y: 100});
        expect(mapFrameToHost(100, 100, 1040, 704, 1280, 800, "dom", 0, 0)).toEqual({x: 100, y: 100});
        // The SCREEN engine ignores the DOM origin (its frame IS the window).
        expect(mapFrameToHost(400, 300, 2560, 1600, 1280, 800, "screen", 240, 96)).toEqual({x: 200, y: 150});
    });

    it("mapPopupToFrame undoes the viewport transform.", () => {
        // A frame drawn at 150% zoom, pan (40, 20): popup (190, 170) → frame (100, 100).
        expect(mapPopupToFrame(190, 170, 40, 20, 1.5)).toEqual({x: 100, y: 100});
        // Fit scale 0.5, centered origin (0,0): popup (200, 150) → frame (400, 300).
        expect(mapPopupToFrame(200, 150, 0, 0, 0.5)).toEqual({x: 400, y: 300});
        // A degenerate scale never divides by zero.
        expect(mapPopupToFrame(10, 10, 0, 0, 0)).toEqual({x: 10, y: 10});
    });
});

describe("HasNonStandardWindowChrome (the docked-DevTools disclosure)", () => {
    const chrome = (outerW: number, innerW: number, outerH: number, innerH: number) =>
        vi.stubGlobal("window", {outerWidth: outerW, innerWidth: innerW, outerHeight: outerH, innerHeight: innerH});
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("returns false with no window (SSR/node) or on a throw.", () => {
        vi.stubGlobal("window", undefined);
        expect(HasNonStandardWindowChrome()).toBe(false);
        vi.unstubAllGlobals();
        // A window whose geometry getters throw degrades to "not flagged".
        vi.stubGlobal("window", {
            get outerWidth(): number {
                throw new Error("detached");
            },
            innerWidth: 800,
            outerHeight: 600,
            innerHeight: 500,
        });
        expect(HasNonStandardWindowChrome()).toBe(false);
    });

    it("clears NORMAL chrome — title bar, borders, scrollbars.", () => {
        // ~16–100 px of symmetric borders + a top title bar.
        chrome(1280, 1264, 800, 736); // 16 px sides, 64 px top chrome
        expect(HasNonStandardWindowChrome()).toBe(false);
        chrome(1280, 1180, 800, 700); // 50 px sides, 100 px top
        expect(HasNonStandardWindowChrome()).toBe(false);
    });

    it("flags a side- or bottom-docked DevTools/side panel.", () => {
        // A 300 px side dock: outerW − innerW = 600 (both sides of the
        // inset) — far past normal chrome.
        chrome(1920, 1320, 1080, 1044);
        expect(HasNonStandardWindowChrome()).toBe(true);
        // A bottom dock eats inner height.
        chrome(1280, 1272, 800, 520);
        expect(HasNonStandardWindowChrome()).toBe(true);
    });
});

describe("the screen-share shape detector (mapFrameToHost screen shapes)", () => {
    /** Stub the window the detector reads: geometry, dpr, the monitor
     *  and the window's origin on it. */
    const geometry = (opts: {
        outerW: number; innerW: number; outerH: number; innerH: number;
        dpr?: number; screenW?: number; screenH?: number; screenX?: number; screenY?: number;
    }) => {
        vi.stubGlobal("window", {
            outerWidth: opts.outerW,
            innerWidth: opts.innerW,
            outerHeight: opts.outerH,
            innerHeight: opts.innerH,
            devicePixelRatio: opts.dpr ?? 1,
            screen: {width: opts.screenW ?? opts.outerW, height: opts.screenH ?? opts.outerH},
            screenX: opts.screenX ?? 0,
            screenY: opts.screenY ?? 0,
        });
    };
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("SHAPE 1 — a whole-monitor share maps through the window origin + chrome.", () => {
        geometry({outerW: 1280, innerW: 1264, outerH: 800, innerH: 736, dpr: 1, screenW: 1920, screenH: 1080, screenX: 100, screenY: 50});
        // The share IS the 1920×1080 monitor; the raster ships at 1280 wide.
        expect(mapFrameToHost(200, 100, 1280, 720, 1280, 800, "screen", 0, 0, 1920, 1080)).toEqual({x: 192, y: 36});
    });

    it("SHAPE 2 — a window share offsets by the viewport origin inside the window.", () => {
        // Window 1280×800 (8 px side borders, 64 px title bar), dpr 2,
        // source track 2560×1600 device px, raster 1:1 at 1280×800. The
        // monitor is a distinct 1920×1080 so the monitor shape cannot
        // match first.
        geometry({outerW: 1280, innerW: 1264, outerH: 800, innerH: 736, dpr: 2, screenW: 1920, screenH: 1080});
        expect(mapFrameToHost(100, 100, 1280, 800, 1264, 736, "screen", 0, 0, 2560, 1600)).toEqual({x: 92, y: 36});
    });

    it("REGRESSION — a browser-tab share on a MAXIMIZED window maps as a tab, not as a window.", () => {
        // Maximized: outer 1920×1080, inner 1920×985 (95 px browser chrome).
        // A TAB share is 1920×985 device px (dpr 1): the width matches the
        // OUTER width within 2%, but the height does NOT — the old
        // width-only match funneled it into the window shape and
        // subtracted the 95 px chrome that the tab frame never carried,
        // landing every click up-left (the "mouse if offseted i think?"
        // report on a maximized share).
        geometry({outerW: 1920, innerW: 1920, outerH: 1080, innerH: 985, dpr: 1});
        // Raster capped at 1280 wide: scale = 1280/1920; the middle of the
        // 985-px-tall tab maps to the middle of the viewport — NO chrome
        // offset anywhere.
        const mid = mapFrameToHost(640, 492.5, 1280, 656.6666666666666, 1920, 985, "screen", 0, 0, 1920, 985);
        expect(mid.x).toBeCloseTo(960, 6);
        expect(mid.y).toBeCloseTo(738.75, 6);
    });

    it("REGRESSION — a misreporting window (outer === inner) still offsets by the captured chrome.", () => {
        // The packaged desktop's auto-share: the capture INCLUDES a 28 px
        // native title bar (source 2560×1656 device px at dpr 2) while the
        // window manager reports outerH === innerH (1280×800) — the
        // outer−inner chrome is ZERO. The source-derived top (828 − 800
        // = 28 px) carries the real chrome in the fallback so clicks do
        // not land 28 px down.
        geometry({outerW: 1280, innerW: 1280, outerH: 800, innerH: 800, dpr: 2, screenW: 1920, screenH: 1080});
        expect(mapFrameToHost(640, 100, 1280, 828, 1280, 800, "screen", 0, 0, 2560, 1656)).toEqual({x: 640, y: 72});
    });

    it("SourceImpliesUnreportedChrome flags exactly the misreporting case.", () => {
        geometry({outerW: 1280, innerW: 1280, outerH: 800, innerH: 800, dpr: 2});
        // Source carries 28 px of unreported chrome → flagged (the honest
        // "Cursor approximate" badge rides the frame).
        expect(SourceImpliesUnreportedChrome(2560, 1656)).toBe(true);
        // No meaningful gap → not flagged.
        expect(SourceImpliesUnreportedChrome(2560, 1600)).toBe(false);
        // A window that reports its chrome honestly → the classic check
        // covers it; this one stays silent.
        geometry({outerW: 1280, innerW: 1264, outerH: 800, innerH: 736, dpr: 2});
        expect(SourceImpliesUnreportedChrome(2560, 1600)).toBe(false);
        // Degenerate inputs never flag.
        expect(SourceImpliesUnreportedChrome(0, 0)).toBe(false);
    });
});

describe("the raw-DEFLATE frame codec", () => {
    beforeEach(() => {
        // Node 18+ ships CompressionStream/DecompressionStream globally;
        // the tests assert against the REAL implementation when present.
        vi.unstubAllGlobals();
    });
    afterEach(() => {
        vi.unstubAllGlobals();
    });

    it("round-trips a frame's text through z (deflate + base64).", async () => {
        const frameText = "<svg xmlns=\"http://www.w3.org/2000/svg\"><foreignObject>…big serialized workspace…</foreignObject></svg>";
        const compressed = await compressFrameText(frameText);
        if (typeof CompressionStream === "undefined") {
            // No codec in this runtime — the caller falls back to plain.
            expect(compressed).toBeNull();
            return;
        }
        expect(compressed).not.toBeNull();
        expect(await decompressFrameText(compressed as string)).toBe(frameText);
    });

    it("returns null (never throws) on corrupt input.", async () => {
        // atob throws on invalid base64 — the codec catches and resolves
        // null, never throwing into the transport loop.
        const result = await decompressFrameText("!!!not-base64!!!");
        expect(result).toBeNull();
    });
});

describe("describeRemoteInput (the activity-feed labels)", () => {
    it("labels every input kind.", () => {
        expect(describeRemoteInput({type: "click", x: 1, y: 2, button: 0})).toBe("clicked");
        expect(describeRemoteInput({type: "dblclick", x: 1, y: 2, button: 0})).toBe("double-clicked");
        expect(describeRemoteInput({type: "contextmenu", x: 1, y: 2, button: 2})).toBe("right-clicked");
        expect(describeRemoteInput({type: "wheel", x: 1, y: 2, deltaX: 0, deltaY: 5})).toBe("scrolled");
        expect(describeRemoteInput({type: "pointer", x: 1, y: 2, button: 0})).toBe("moved their pointer");
        expect(describeRemoteInput({type: "key", key: "Enter", down: true})).toBe("pressed Enter");
        expect(describeRemoteInput({type: "key", key: " ", down: false})).toBe("released Space");
        expect(describeRemoteInput({type: "text", text: "hi"})).toBe("typed");
    });
});

describe("StepQualityTier (the congestion downgrade ladder)", () => {
    it("steps down the ladder one rung at a time and floors at fast.", () => {
        expect(StepQualityTier("sharp", 0)).toBe("sharp");
        expect(StepQualityTier("sharp", 1)).toBe("balanced");
        expect(StepQualityTier("sharp", 2)).toBe("fast");
        expect(StepQualityTier("sharp", 5)).toBe("fast");
        expect(StepQualityTier("balanced", 1)).toBe("fast");
        expect(StepQualityTier("fast", 1)).toBe("fast");
    });

    it("ignores non-positive or invalid step counts.", () => {
        expect(StepQualityTier("balanced", -3)).toBe("balanced");
        expect(StepQualityTier("balanced", 0)).toBe("balanced");
        expect(StepQualityTier("balanced", Number.NaN)).toBe("balanced");
    });
});

describe("EvaluateFrameHealth (the rolling congestion verdict)", () => {
    it("reads idle below the judging floor — static content is not congestion.", () => {
        const now = 10_000;
        expect(EvaluateFrameHealth([], now, 12_000, 5)).toBe("idle");
        const few = [
            {at: now - 6_000, seq: 1},
            {at: now - 5_000, seq: 2},
            {at: now - 4_000, seq: 3},
        ];
        expect(EvaluateFrameHealth(few, now, 12_000, 5)).toBe("idle");
    });

    it("reads congested when seq holes exceed the drop ratio.", () => {
        const now = 100_000;
        // Ten arrivals with four seq holes: 4 dropped / 13 total > 0.2.
        const samples = [] as Array<{at: number; seq: number}>;
        let seq = 1;
        for (let i = 0; i < 10; i++) {
            samples.push({at: now - 10_000 + i * 900, seq});
            seq += (i === 3 || i === 5 || i === 7) ? 2 : 1;
        }
        expect(EvaluateFrameHealth(samples, now, 12_000, 5)).toBe("congested");
    });

    it("reads congested when the median inter-arrival gap is far above cadence.", () => {
        const now = 100_000;
        // A steady trickle at ~1500 ms per frame against a 5 fps ask
        // (a 200 ms wanted cadence) — the median gap is 7.5x wanted.
        const samples = [] as Array<{at: number; seq: number}>;
        for (let i = 0; i < 8; i++) samples.push({at: now - 12_000 + i * 1500, seq: i + 1});
        expect(EvaluateFrameHealth(samples, now, 12_000, 5)).toBe("congested");
    });

    it("reads healthy on a steady at-cadence stream with no seq holes.", () => {
        const now = 100_000;
        const samples = [] as Array<{at: number; seq: number}>;
        for (let i = 0; i < 10; i++) samples.push({at: now - 10_000 + i * 200, seq: i + 1});
        expect(EvaluateFrameHealth(samples, now, 12_000, 5)).toBe("healthy");
    });

    it("ignores samples that fell out of the window.", () => {
        const now = 100_000;
        const samples = [] as Array<{at: number; seq: number}>;
        for (let i = 0; i < 10; i++) samples.push({at: now - 40_000 + i * 200, seq: i + 1});
        expect(EvaluateFrameHealth(samples, now, 12_000, 5)).toBe("idle");
    });
});
