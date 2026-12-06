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
    mapFrameToHost,
    mapPopupToFrame,
    mergeStreamTargets,
    parseRemoteFrameMeta,
    parseRemoteInput,
    parseRemoteQuality,
    parseRemoteViewport,
    REMOTE_FRAME_CSS_STUB,
    REMOTE_QUALITY_TIERS,
    REMOTE_STREAM_FPS_MAX,
    REMOTE_ZOOM_MAX,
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
        expect(parseRemoteInput({type: "text", text: "x".repeat(600)})).toBeNull();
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
        expect(resolveStreamFps("auto", "dom")).toBe(8);
        // 10, not 15: the screen engine ships JPEG frames through the
        // POST relay, where every frame is real uplink bandwidth.
        expect(resolveStreamFps("auto", "screen")).toBe(10);
        // Concrete settings pass through the same clamp as everywhere else.
        expect(resolveStreamFps(5, "dom")).toBe(5);
        expect(resolveStreamFps(30, "screen")).toBe(30);
        expect(resolveStreamFps(99, "dom")).toBe(REMOTE_STREAM_FPS_MAX);
    });

    it("resolveStreamQuality picks fidelity-first for DOM, bandwidth-first for screen.", () => {
        expect(resolveStreamQuality("auto", "dom")).toBe("sharp");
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
        // 30 fps pulls the sharp tier's 400 ms to the 100 ms floor.
        expect(domEngineIntervalMs(400, 30)).toBe(100);
        // 10 fps halves it; 2 fps doubles it (the 2× clamp).
        expect(domEngineIntervalMs(400, 10)).toBe(200);
        expect(domEngineIntervalMs(400, 2)).toBe(800);
    });

    it("never leaves the [floor, 2× baseline] window even for runaway asks.", () => {
        expect(domEngineIntervalMs(150, 30)).toBe(100); // the floor guards the fast tier
        expect(domEngineIntervalMs(150, 1)).toBe(300); // the 2× clamp guards slow asks
    });
});

describe("the coordinate mapping math", () => {
    it("mapFrameToHost scales frame px into viewport px.", () => {
        // The DOM engine captures at CSS resolution — identity.
        expect(mapFrameToHost(400, 300, 1280, 800, 1280, 800)).toEqual({x: 400, y: 300});
        // The screen engine at 2× track resolution halves.
        expect(mapFrameToHost(400, 300, 2560, 1600, 1280, 800)).toEqual({x: 200, y: 150});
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
