"use client";

/**
 * RemoteDisplayGuest — the GUEST's draggable popup window: a live
 * remote display of the owner's actually running application screen.
 *
 * Every connected guest gets their OWN popup (multi-collaborator
 * support): the incoming frame stream renders inside a movable,
 * resizable, minimizable floating window over the join page. The
 * popup is the whole remote-display surface —
 *
 *   ▸ FRAME RENDERING: the host's serialized SVG frames (or JPEG
 *     pixel frames) draw through a local viewport transform (zoom /
 *     pan / fit), with the owner's synthetic cursor painted at the
 *     position the frames carry;
 *   ▸ INPUT MAPPING: every click, double-click, right-click, scroll
 *     and keystroke on the surface is mapped from popup-space into
 *     FRAME-space (the owner's screen) and handed to the transport,
 *     which relays it for injection on the host — the next frames
 *     reflect the change;
 *   ▸ MODE POLICY: Mirror mode shares one zoom level across every
 *     popup (viewport changes broadcast); Individual mode keeps this
 *     popup's viewport strictly local. Input works identically in
 *     both modes (it always executes on the owner's machine).
 */

import * as React from "react";
import {cn} from "@/lib/utils";
import type {CollabInteractionMode} from "@/lib/collab-modes";
import {COLLAB_MODE_META} from "@/lib/collab-modes";
import {loadCollabIdentity, loadCollabSettings, recallLiveSession, saveCollabSettings} from "@/lib/collab-store";
import {
    mapPopupToFrame,
    parseRemoteFrameMeta,
    REMOTE_POINTER_MIN_DELTA,
    REMOTE_POINTER_THROTTLE_MS,
    REMOTE_TEXT_OP_MAX_CHARS,
    REMOTE_QUALITY_TIERS,
    REMOTE_STREAM_RESOLUTIONS,
    REMOTE_STREAM_FPS_MAX,
    REMOTE_ZOOM_MAX,
    REMOTE_ZOOM_MIN,
    resolveStreamFps,
    resolveStreamQuality,
    resolveStreamResolution,
    StepQualityTier,
    EvaluateFrameHealth,
    type FrameArrivalSample,
    type RemoteFrameView,
    type RemoteInputOp,
    type RemoteStreamQuality,
    type StreamFpsSetting,
    type StreamQualitySetting,
    type StreamResolutionSetting,
} from "@/lib/remote-display";
import {ConcealmentRemoveRange, NextExpectedSeq, ParseRemoteAudioChunk, ShouldFlush} from "@/lib/audio-frames";
import {deriveRoomKey, openOp} from "@/lib/collab-crypto";
import type {GuestConnStatus} from "@/lib/remote-client";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {
    GripHorizontal,
    Maximize2,
    Minimize2,
    MousePointer2,
    Hand,
    SlidersHorizontal,
    Users,
    Volume2,
    VolumeX,
    X,
    ZoomIn,
    ZoomOut,
} from "lucide-react";

export interface RemoteDisplayGuestProps {
    room: string;
    hostUser: { name: string; color: string } | null;
    mode: CollabInteractionMode;
    status: GuestConnStatus;
    capacity: { max: number; participants: number } | null;
    guestPermission: "edit" | "read";
    frame: RemoteFrameView | null;
    fps: number;
    /** LIVE LINK TELEMETRY — rtt (ms) + jitter (ms) from the ping/pong
     *  presence loop; null until the first pong lands ("slow" becomes
     *  diagnosable in-app: high rtt + healthy fps = the relay; low rtt
     *  + low fps = the host's capture). */
    telemetry?: {rtt: number; jitter: number} | null;
    /** The mode-shared viewport announcement (Mirror mode only). */
    remoteViewport: { scale: number; fit: boolean } | null;
    /** The host's LIVE cursor position — tiny {kind:"pointer"} presence ops
     *  streamed between frames (DOM frames only ship on visual change, so
     *  the frame-carried cx/cy goes stale on a quiet screen; this keeps the
     *  owner's arrow moving in real time). `inside` false hides the arrow. */
    hostPointer: { x: number; y: number; inside: boolean; at: number } | null;
    onSendInput: (op: RemoteInputOp) => void;
    onSendViewport: (scale: number, fit: boolean) => void;
    /** Ship the guest's stream-quality request (the Stream menu) to the
     *  host's live engine — resolution / fps / quality tier. */
    onSendQuality: (request: { fps: number; resolution: number; quality: RemoteStreamQuality }) => void;
    onLeave: () => void;
}

/* ── Window geometry (persisted per room) ───────────────────────── */

interface WindowGeometry {
    x: number;
    y: number;
    w: number;
    h: number;
    maximized: boolean;
}

const MIN_W = 420;
const MIN_H = 320;
const GEOM_RESERVE = 16;

function geometryKey(room: string): string {
    return `praxam.collab.guestdisplay.${room}`;
}

function loadGeometry(room: string): WindowGeometry | null {
    try {
        const raw = window.localStorage.getItem(geometryKey(room));
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<WindowGeometry>;
        if (
            typeof parsed.x !== "number" || typeof parsed.y !== "number" ||
            typeof parsed.w !== "number" || typeof parsed.h !== "number"
        ) {
            return null;
        }
        return {
            x: parsed.x,
            y: parsed.y,
            w: Math.max(MIN_W, parsed.w),
            h: Math.max(MIN_H, parsed.h),
            maximized: parsed.maximized === true,
        };
    } catch {
        return null;
    }
}

function defaultGeometry(): WindowGeometry {
    // WIDER + SHORTER (the "increase the Live session width a bit to
    // decrease the height" ask): 80% of the viewport wide (was 72%)
    // and 55% tall (was 70%) — the popup reads as a wide screen-share
    // window instead of a near-square box, and a wider fit scale shows
    // the mirrored workspace at a larger effective size without
    // scrolling the join page.
    const w = Math.min(Math.max(860, window.innerWidth * 0.8), Math.max(MIN_W, window.innerWidth - 64));
    const h = Math.min(Math.max(420, window.innerHeight * 0.55), Math.max(MIN_H, window.innerHeight - 96));
    return {
        x: Math.max(16, (window.innerWidth - w) / 2),
        y: Math.max(16, (window.innerHeight - h) / 2 - 24),
        w,
        h,
        maximized: false,
    };
}

function clampGeometry(g: WindowGeometry): WindowGeometry {
    const maxX = Math.max(16, window.innerWidth - 120);
    const maxY = Math.max(16, window.innerHeight - 60);
    return {
        ...g,
        x: Math.min(Math.max(-g.w + 120, g.x), maxX),
        y: Math.min(Math.max(0, g.y), maxY),
        // Floor at MIN_W/MIN_H too: clampGeometry previously only capped
        // from above, so a resize-grip drag could shrink the popup to
        // ~0×0 and persist that degenerate geometry — only loadGeometry
        // applied the minimum, and the live drag path never did.
        w: Math.max(MIN_W, Math.min(g.w, window.innerWidth - GEOM_RESERVE)),
        h: Math.max(MIN_H, Math.min(g.h, window.innerHeight - GEOM_RESERVE)),
    };
}

/** Keys that must never ride to the host (they belong to THIS guest's
 *  browser — reloading the page or opening devtools is a local act). */
function shouldForwardKey(e: React.KeyboardEvent): boolean {
    const k = e.key;
    if (k === "F5" || k === "F11" || k === "F12" || k === "F1") return false;
    const ctrlOrMeta = e.ctrlKey || e.metaKey;
    if (ctrlOrMeta && ["l", "t", "w", "n", "r", "j", "d"].includes(k.toLowerCase())) return false;
    return true;
}

const INTERACT_TOOL = "interact" as const;
const PAN_TOOL = "pan" as const;

export function RemoteDisplayGuest({
                                       room,
                                       hostUser,
                                       mode,
                                       status,
                                       capacity,
                                       guestPermission,
                                       frame,
                                       fps,
                                       telemetry,
                                       remoteViewport,
                                       hostPointer,
                                       onSendInput,
                                       onSendViewport,
                                       onSendQuality,
                                       onLeave,
                                   }: RemoteDisplayGuestProps) {
    /* ── Window geometry ─────────────────────────────────────────── */
    const [geometry, setGeometry] = React.useState<WindowGeometry | null>(null);
    const dragRef = React.useRef<{ pointerId: number; kind: "move" | "resize"; offsetX: number; offsetY: number } | null>(null);
    const surfaceRef = React.useRef<HTMLDivElement | null>(null);
    const imgRef = React.useRef<HTMLDivElement | null>(null);

    React.useEffect(() => {
        setGeometry(clampGeometry(loadGeometry(room) ?? defaultGeometry()));
    }, [room]);

    const persistGeometry = React.useCallback((g: WindowGeometry) => {
        try {
            window.localStorage.setItem(geometryKey(room), JSON.stringify(g));
        } catch {
            /* storage */
        }
    }, [room]);

    React.useEffect(() => {
        const onResize = () => setGeometry((prev) => (prev ? clampGeometry(prev) : prev));
        window.addEventListener("resize", onResize);
        return () => window.removeEventListener("resize", onResize);
    }, []);

    /* ── The viewport (zoom / pan over the owner's screen) ───────── */
    // scale=0 means "fit" (computed at render); pan offsets are in
    // surface pixels. Mirror mode syncs the SCALE (broadcast) — the pan
    // stays local by necessity (each window has its own geometry).
    const [zoom, setZoom] = React.useState(0); // 0 = fit
    const [pan, setPan] = React.useState({x: 0, y: 0});
    const [tool, setTool] = React.useState<"interact" | "pan">(INTERACT_TOOL);
    const readonlyRoom = guestPermission === "read";

    // The surface's LIVE size — a ResizeObserver keeps it reactive so the
    // FIT viewport re-measures whenever the popup's box changes
    // (maximize, restore, resize grip, the browser window resizing). The
    // old measure() memo read clientWidth non-reactively: a fit-mode frame
    // kept its stale zoom after the window's box changed.
    const [surfaceSize, setSurfaceSize] = React.useState<{w: number; h: number}>({w: 0, h: 0});
    React.useEffect(() => {
        const surface = surfaceRef.current;
        if (!surface || typeof ResizeObserver === "undefined") return;
        const observer = new ResizeObserver((entries) => {
            const entry = entries[0];
            if (entry) {
                setSurfaceSize({
                    w: Math.round(entry.contentRect.width),
                    h: Math.round(entry.contentRect.height),
                });
            }
        });
        observer.observe(surface);
        return () => observer.disconnect();
    }, []);

    // Apply a mode-shared viewport announcement (Mirror).
    React.useEffect(() => {
        if (remoteViewport && mode === "mirror") {
            if (remoteViewport.fit) {
                setZoom(0);
            } else {
                setZoom(remoteViewport.scale);
            }
        }
    }, [remoteViewport, mode]);

    /* ── Frame presentation: preload-then-swap ───────────────────── */
    // The popup NEVER swaps the visible picture to a URL that has not
    // finished loading + decoding. A raw src swap on the visible <img>
    // blanks it while the new frame (a heavy SVG <foreignObject>, or a
    // JPEG) fetches and decodes — every frame briefly flashed empty,
    // which read as "flickering, like the DOM refreshes". Each incoming
    // frame is preloaded offscreen first; only once its bitmap is ready
    // does the COMMITTED frame (shownFrame) advance — the old picture
    // stays on screen right up to the instant the new one replaces it.
    // A commit may resolve after a newer frame already landed (decode
    // is async); the seq guard keeps only the newest winner. The client
    // keeps the last few frame URLs alive (a revocation ring), so the
    // URL being decoded never vanishes mid-load.
    const [shownFrame, setShownFrame] = React.useState<RemoteFrameView | null>(null);
    /* ── DOUBLE BUFFER (this round) — on top of preload-then-swap. Even
     *  a preloaded, decoded src swap repaints the SAME <img> DOM node:
     *  Chrome/Safari briefly clear the old picture during the re-raster
     *  of a heavy SVG <foreignObject>, which still read as "i see like
     *  flickering in the DOM like refreshing the DOM not smooth". The
     *  ring keeps the last TWO committed frames mounted as TWO stacked
     * <img> nodes — the NEWEST on top, the PREVIOUS still painted
     * underneath. A new frame never replaces pixels in place; it lands
     * on a fresh node above the old one, and the old one only unmounts
     * when the NEXT one arrives (by then the newer picture has been
     * fully painted for a whole frame). At every instant, at least one
     * complete picture is on screen — the flicker window is gone. */
    const [frameRing, setFrameRing] = React.useState<RemoteFrameView[]>([]);
    const shownSeqRef = React.useRef(0);
    const unmountedRef = React.useRef(false);
    React.useEffect(() => {
        // RESET on every setup: React StrictMode (on in dev) mounts →
        // runs cleanup → remounts each component once, and the cleanup
        // had already flipped this flag to true — without the reset,
        // every frame commit after the double-mount no-op'd and the
        // popup stayed on "Waiting for the host's first frame…" FOREVER
        // in dev builds ("the collaboration is very slow … blank").
        // Production never double-mounts, but the reset is free and
        // makes both builds behave identically.
        unmountedRef.current = false;
        return () => {
            unmountedRef.current = true;
        };
    }, []);
    React.useEffect(() => {
        if (!frame) return;
        if (frame.url === shownFrame?.url) return;
        const commit = () => {
            if (unmountedRef.current) return;
            if (frame.seq >= shownSeqRef.current) {
                shownSeqRef.current = frame.seq;
                setShownFrame(frame);
                // Advance the double buffer: the committed frame lands on
                // TOP; the previous stays painted below (2-deep ring).
                setFrameRing((ring) => {
                    const next = ring.filter((f) => f.url !== frame.url);
                    next.push(frame);
                    return next.slice(-2);
                });
            }
        };
        const pre = new Image();
        pre.onload = commit;
        pre.onerror = () => {
            /* undecodable frame — keep the current picture on screen */
        };
        pre.src = frame.url;
        if (typeof pre.decode === "function") {
            pre.decode().then(commit, () => {
                /* decode rejected — onload/onerror still arbitrate */
            }).catch(() => {
                /* never throw into the render loop */
            });
        }
    }, [frame, shownFrame?.url]);

    /* ── CONGESTION-ADAPTIVE QUALITY (the auto tier's self-tuning) ──
     *
     * The guest MEASURES its own stream health: every arriving frame
     * feeds a rolling window of arrival samples (timestamp + wire
     * seq), and EvaluateFrameHealth turns that into a verdict — seq
     * holes (the relay drops frame ops under congestion) or a median
     * inter-arrival gap far above the wanted cadence read as
     * "congested"; static content (no traffic) reads as "idle" and
     * never downgrades a healthy link. While the guest's quality knob
     * is the "auto" sentinel, a congested verdict steps the EFFECTIVE
     * tier one rung down the fidelity ladder (sharp → balanced →
     * fast) after a short cooldown, and a sustained healthy window
     * steps it back up toward the resolved baseline. A MANUALLY
     * picked tier is never touched — only "auto" adapts. */
    const frameArrivalsRef = React.useRef<FrameArrivalSample[]>([]);
    const lastArrivalSeqRef = React.useRef<number | null>(null);
    const [autoTierOffset, setAutoTierOffset] = React.useState(0);
    const autoTierOffsetRef = React.useRef(0);
    const lastAutoDowngradeAtRef = React.useRef(0);
    const lastAutoUpgradeAtRef = React.useRef(0);
    React.useEffect(() => {
        const seq = frame?.seq;
        if (typeof seq !== "number" || seq < 0) return;
        const now = performance.now();
        // A seq RESET (host engine restart) re-anchors the window
        // instead of counting the jump as one giant drop burst.
        if (lastArrivalSeqRef.current !== null && seq < lastArrivalSeqRef.current) {
            frameArrivalsRef.current = [];
        }
        lastArrivalSeqRef.current = seq;
        frameArrivalsRef.current.push({at: now, seq});
        if (frameArrivalsRef.current.length > 240) {
            frameArrivalsRef.current = frameArrivalsRef.current.slice(-120);
        }
    }, [frame?.seq]);

    /* The host's authoritative cursor re-adopts the arrow once the local
     * hand has been still for a beat (the single-cursor prediction — see
     * onSurfacePointerMove). DOM frames only: the SCREEN engine's pixels
     * already carry the owner's REAL cursor.
     * OFF-REGION HIDE: the host omits cx/cy when its pointer leaves the
     * mirrored content region — the guest must HIDE the arrow then (it
     * used to FREEZE at its last in-region position and read as a stuck
     * ghost cursor). */
    React.useEffect(() => {
        if (!shownFrame || shownFrame.engine !== "dom") return;
        if (shownFrame.cx == null || shownFrame.cy == null) {
            setArrow(null);
            return;
        }
        if (Date.now() - lastLocalPointerAt.current < 400) return;
        setArrow({x: shownFrame.cx, y: shownFrame.cy, src: "host"});
    }, [shownFrame]);
    /* LIVE HOST POINTER — the tiny {kind:"pointer"} presence ops the host's
     * page streams between frames. The frame-carried cx/cy only refreshes
     * when a frame SHIPS (a visual change), so an idle screen + a moving
     * host mouse used to leave the guest staring at a frozen (or absent)
     * arrow ("in the guest i don't see the cursors and when to move the
     * mouse"). This effect paints the owner's real hand at the ops'
     * cadence while the local hand is still — the single-cursor contract
     * stays intact (a moving local hand keeps prediction priority). */
    React.useEffect(() => {
        if (!hostPointer) return;
        if (!shownFrame || shownFrame.engine !== "dom") return;
        if (!hostPointer.inside) {
            if (Date.now() - lastLocalPointerAt.current >= 400) setArrow(null);
            return;
        }
        if (Date.now() - lastLocalPointerAt.current < 400) return;
        setArrow({x: hostPointer.x, y: hostPointer.y, src: "host"});
    }, [hostPointer, shownFrame]);

    /* MODE-SWITCH TRANSITION - a live mirror->individual switch used to
     * re-render the popup with NO state between the two layouts. A brief
     * "Syncing view mode" chip covers the switch so the jump reads as a
     * transition, not a glitch. */
    const [modeSwitchFlash, setModeSwitchFlash] = React.useState(false);
    const prevModeRef = React.useRef<CollabInteractionMode | null>(null);
    React.useEffect(() => {
        if (prevModeRef.current !== null && prevModeRef.current !== mode) {
            setModeSwitchFlash(true);
            const t = window.setTimeout(() => setModeSwitchFlash(false), 700);
            prevModeRef.current = mode;
            return () => window.clearTimeout(t);
        }
        prevModeRef.current = mode;
    }, [mode]);

    /** The current effective scale + the frame's placement rect inside
     *  the surface (every input maps through this). Depends on the LIVE
     *  surface size, so a fit (zoom 0) re-fits whenever the box moves.
     *  Measured against the SHOWN frame — the one actually on screen —
     *  so input always maps into the coordinate space the guest sees. */
    const measure = React.useMemo(() => {
        const fw = shownFrame?.w ?? 0;
        const fh = shownFrame?.h ?? 0;
        const vw = surfaceSize.w;
        const vh = surfaceSize.h;
        let scale = zoom;
        if (!scale && fw > 0 && fh > 0 && vw > 0 && vh > 0) {
            scale = Math.min(vw / fw, vh / fh);
        }
        const dw = fw * scale;
        const dh = fh * scale;
        // The frame's top-left inside the surface (centered when fit).
        const originX = zoom === 0 ? (vw - dw) / 2 : pan.x;
        const originY = zoom === 0 ? (vh - dh) / 2 : pan.y;
        return {scale: scale || 1, originX, originY, vw, vh};
    }, [zoom, pan, shownFrame?.w, shownFrame?.h, surfaceSize]);

    const announceViewport = React.useCallback((nextZoom: number) => {
        onSendViewport(nextZoom === 0 ? 1 : nextZoom, nextZoom === 0);
    }, [onSendViewport]);

    const applyZoom = React.useCallback((nextZoom: number) => {
        const clamped = Math.min(REMOTE_ZOOM_MAX, Math.max(REMOTE_ZOOM_MIN, nextZoom));
        setZoom(clamped);
        announceViewport(clamped);
    }, [announceViewport]);

    /** Auto-fit: zoom 0 + a centered pan — the same thing the Fit button
     *  does, used when the window's GEOMETRY moves (maximize, restore,
     *  minimize) so the frame always settles into the new box cleanly. */
    const autoFit = React.useCallback(() => {
        setZoom(0);
        setPan({x: 0, y: 0});
        announceViewport(0);
    }, [announceViewport]);

    /* ── The stream-quality request (the Stream menu) ─────────────── */

    // The request's MODES — each knob carries either a concrete value or
    // the "auto" sentinel. Seeded from this browser's collab settings
    // (Settings → Collaboration → Stream defaults), and every change
    // PERSISTS: the next session starts right where this one was tuned.
    const [streamModes, setStreamModes] = React.useState<{
        fps: StreamFpsSetting;
        resolution: StreamResolutionSetting;
        quality: StreamQualitySetting;
    }>(() => {
        const s = loadCollabSettings();
        return {fps: s.streamFps, resolution: s.streamResolution, quality: s.streamQuality};
    });

    // The capture engine actually feeding this popup — known from the
    // arriving frames (dom before the first one lands).
    const liveEngine = shownFrame?.engine === "screen" ? "screen" : "dom";


    // The RESOLVED request (concrete numbers only — the wire never
    // carries "auto"): "auto" resolves per engine and, for the
    // resolution, per this popup's actual surface width — a maximized
    // popup asks for more raster, a small one for less (the
    // "auto-fit when maximized/minimized" ask, applied to the stream
    // itself, not just the view). The auto QUALITY additionally rides
    // the congestion ladder (autoTierOffset above): a measured
    // congested window steps the effective tier down from the resolved
    // baseline; a manual tier is passed through untouched.
    const resolvedRequest = React.useMemo(
        () => ({
            fps: resolveStreamFps(streamModes.fps, liveEngine),
            resolution: resolveStreamResolution(streamModes.resolution, surfaceSize.w || 1280),
            quality: streamModes.quality === "auto"
                ? StepQualityTier(resolveStreamQuality(streamModes.quality, liveEngine), autoTierOffset)
                : resolveStreamQuality(streamModes.quality, liveEngine),
        }),
        [streamModes, liveEngine, surfaceSize.w, autoTierOffset]
    );

    // The auto-tier governor — a 2 s evaluation tick over the rolling
    // 12 s arrival window (see the congestion block above for the
    // measurement design). Only acts while the quality knob is the
    // "auto" sentinel and the transport is connected; cooldowns
    // separate every step so the tier can never oscillate: a
    // downgrade needs an 8 s gap, the climb back up needs the link
    // healthy for a sustained window AND 15 s since the last step
    // down. Leaving "auto" (a manual pick) resets the ladder to the
    // baseline — the manual tier is final.
    React.useEffect(() => {
        if (status !== "connected") return;
        if (streamModes.quality !== "auto") return;
        const timer = window.setInterval(() => {
            const now = performance.now();
            const verdict = EvaluateFrameHealth(frameArrivalsRef.current, now, 12_000, resolveStreamFps(streamModes.fps, liveEngine));
            if (verdict === "congested" && now - lastAutoDowngradeAtRef.current > 8_000 && autoTierOffsetRef.current < 2) {
                autoTierOffsetRef.current += 1;
                lastAutoDowngradeAtRef.current = now;
                setAutoTierOffset(autoTierOffsetRef.current);
            } else if (
                verdict === "healthy" &&
                autoTierOffsetRef.current > 0 &&
                now - lastAutoDowngradeAtRef.current > 15_000 &&
                now - lastAutoUpgradeAtRef.current > 10_000
            ) {
                autoTierOffsetRef.current -= 1;
                lastAutoUpgradeAtRef.current = now;
                setAutoTierOffset(autoTierOffsetRef.current);
            }
        }, 2_000);
        return () => window.clearInterval(timer);
    }, [status, streamModes.quality, streamModes.fps, liveEngine]);

    // Leaving the auto tier resets the ladder to the baseline.
    React.useEffect(() => {
        if (streamModes.quality === "auto") return;
        if (autoTierOffsetRef.current !== 0) {
            autoTierOffsetRef.current = 0;
            setAutoTierOffset(0);
        }
    }, [streamModes.quality]);

    // Ship the request whenever it MOVES while the transport is live —
    // once on connect (so the host's engine starts at this guest's
    // wanted targets, not merely the host's defaults) and again whenever
    // the resolved values change (a mode picked, the engine switching
    // dom ⇄ screen re-resolving "auto", the popup's surface resizing
    // into a new raster bucket).
    const lastSentRequestRef = React.useRef<string>("");
    React.useEffect(() => {
        if (status !== "connected") return;
        const signature = `${resolvedRequest.fps}|${resolvedRequest.resolution}|${resolvedRequest.quality}`;
        if (signature === lastSentRequestRef.current) return;
        lastSentRequestRef.current = signature;
        onSendQuality(resolvedRequest);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [status, resolvedRequest]);

    const applyStreamModes = (
        patch: Partial<{ fps: StreamFpsSetting; resolution: StreamResolutionSetting; quality: StreamQualitySetting }>
    ) => {
        const next = {...streamModes, ...patch};
        setStreamModes(next);
        // Persist as this guest's defaults (their own store — the same
        // fields Settings → Collaboration → Stream defaults edits), with
        // the "auto" sentinel intact so the next session re-resolves it.
        try {
            saveCollabSettings({...loadCollabSettings(), streamFps: next.fps, streamResolution: next.resolution, streamQuality: next.quality});
        } catch {
            /* storage — the request still rides */
        }
    };

    /* ── The screen-share AUDIO channel + the cursor-skew disclosure ──
     *
     * The main transport (lib/remote-client.ts) consumes only frame
     * ops, so while the SCREEN engine streams the popup runs its own
     * LIGHTWEIGHT SIDECAR: one extra SSE connection on the same relay
     * (?audio=1) that carries the AUDIO CHUNKS plus META-ONLY frame
     * ops — the relay strips the heavy frame payloads for it, so the
     * video is never downloaded twice. The first chunk boots a
     * MediaSource player (Opus-in-WebM); a dropped chunk (the relay
     * treats audio ops like droppable frames under congestion) is
     * bridged by a flush + re-anchor, not a dead track. The same
     * meta-only ops drive the amber "Cursor approximate" badge when
     * the host flags non-standard window chrome (docked DevTools —
     * issue #37). */
    const [audioActive, setAudioActive] = React.useState(false);
    const [audioUnsupported, setAudioUnsupported] = React.useState(false);
    const [audioMuted, setAudioMuted] = React.useState(false);
    const [audioVolume, setAudioVolume] = React.useState(1);
    const [cursorApprox, setCursorApprox] = React.useState(false);
    // The ref twins the muted state for the imperative element creation
    // inside the sidecar effect (a ref read beats a stale closure).
    const audioMutedRef = React.useRef(false);
    // Guards the one-time unsupported note within an engine run.
    const audioUnsupportedRef = React.useRef(false);
    const audioElRef = React.useRef<HTMLAudioElement | null>(null);
    const audioMsRef = React.useRef<MediaSource | null>(null);
    const audioSbRef = React.useRef<SourceBuffer | null>(null);
    const audioUrlRef = React.useRef("");
    // Typed to a concrete backing buffer — SourceBuffer.appendBuffer
    // takes a BufferSource, and Uint8Array<ArrayBuffer> is exactly that.
    const audioPendingRef = React.useRef<Uint8Array<ArrayBuffer>[]>([]);
    // The player's seq anchor — the seq expected next, null before the
    // first chunk (see lib/audio-frames.ts for the pure logic).
    const audioExpectedRef = React.useRef<number | null>(null);

    React.useEffect(() => {
        if (status !== "connected" || liveEngine !== "screen") return;
        if (typeof window === "undefined" || typeof EventSource === "undefined") return;
        // The sidecar needs the same door the main connection used —
        // the same-tab rejoin record carries it (written by the join
        // flow). Without it there is no audio (silent degradation).
        const rejoin = recallLiveSession(room);
        if (!rejoin?.door) return;
        const identity = loadCollabIdentity();
        const settings = loadCollabSettings();
        let disposed = false;
        let sidecarKey: CryptoKey | null = null;
        let sidecarSecret = "";

        /** lib.dom's MediaSource typings predate close(); the runtime
         *  method exists everywhere MSE does — call it defensively. */
        const closeMediaSource = (ms: MediaSource | null) => {
            if (!ms) return;
            const maybeClose = ms as MediaSource & {close?: () => void};
            try {
                if (typeof maybeClose.close === "function") maybeClose.close();
            } catch {
                /* already closed */
            }
        };

        /** Flush + re-anchor the SourceBuffer after a dropped chunk or
         *  an append error: abort any in-flight append, drop the
         *  buffered ranges and clear the pending queue. A brief audible
         *  gap follows — the chunk AFTER a hole may not decode
         *  standalone until the next self-contained cluster lands, so
         *  the stream picks up from there (a short gap beats a dead
         *  track); the seq anchor re-anchors on the next arrival. */
        const flushAudioBuffer = () => {
            audioPendingRef.current = [];
            const sb = audioSbRef.current;
            if (!sb) return;
            try {
                if (sb.updating) sb.abort();
            } catch {
                /* not abortable — remove() below still runs */
            }
            try {
                // PACKET-LOSS CONCEALMENT (#13) - a gap used to drop the
                // WHOLE buffer (every un-played second went silent with
                // the lost chunk). Only the un-decodable TAIL seam is
                // trimmed now; the buffered prefix keeps playing and the
                // audible hole shrinks to the seam itself.
                if (sb.buffered.length > 0) {
                    const start = sb.buffered.start(0);
                    const end = sb.buffered.end(sb.buffered.length - 1);
                    const trim = ConcealmentRemoveRange(start, end);
                    if (trim) sb.remove(trim.start, trim.end);
                }
            } catch {
                /* nothing buffered */
            }
        };

        /** Feed one appended chunk when the SourceBuffer is idle — the
         *  updateend listener re-drains after each append. */
        const drainAudio = () => {
            const sb = audioSbRef.current;
            if (!sb || sb.updating || audioPendingRef.current.length === 0) return;
            const next = audioPendingRef.current.shift();
            if (!next) return;
            try {
                sb.appendBuffer(next);
            } catch {
                // An append failure (a mid-stream cluster after a gap, a
                // decode error) — the same flush + re-anchor recovery.
                flushAudioBuffer();
            }
        };

        /** Boot the player on the FIRST chunk: a MediaSource + a
         *  detached <audio> element at volume 1. Unsupported browsers
         *  (no MediaSource, no Opus-in-WebM SourceBuffer) get the
         *  honest inline note instead of dead controls. */
        const ensureAudioPlayer = (): boolean => {
            if (audioUnsupportedRef.current) return false;
            if (audioMsRef.current) return true;
            if (typeof MediaSource === "undefined") {
                audioUnsupportedRef.current = true;
                setAudioUnsupported(true);
                return false;
            }
            let mediaSource: MediaSource;
            try {
                mediaSource = new MediaSource();
            } catch {
                audioUnsupportedRef.current = true;
                setAudioUnsupported(true);
                return false;
            }
            const url = URL.createObjectURL(mediaSource);
            audioUrlRef.current = url;
            audioMsRef.current = mediaSource;
            mediaSource.addEventListener("sourceopen", () => {
                if (disposed) return;
                let sb: SourceBuffer;
                try {
                    sb = mediaSource.addSourceBuffer("audio/webm; codecs=opus");
                } catch {
                    // The mandatory codec profile is not decodable here —
                    // same honest fallback as no MediaSource at all.
                    closeMediaSource(mediaSource);
                    audioMsRef.current = null;
                    audioUnsupportedRef.current = true;
                    setAudioUnsupported(true);
                    setAudioActive(false);
                    return;
                }
                sb.mode = "sequence";
                audioSbRef.current = sb;
                sb.addEventListener("updateend", drainAudio);
                sb.addEventListener("error", () => flushAudioBuffer());
                drainAudio();
            });
            const el = document.createElement("audio");
            el.volume = 1;
            el.muted = audioMutedRef.current;
            el.src = url;
            audioElRef.current = el;
            setAudioActive(true);
            try {
                void el.play().catch(() => {
                    /* autoplay policy — the mute/volume controls let the guest start it */
                });
            } catch {
                /* play() refused — the controls remain usable */
            }
            return true;
        };

        /** One unsealed base64 chunk arrived: guard the seq, then append. */
        const appendAudioChunk = (seq: number, base64: string) => {
            if (disposed) return;
            let binary = "";
            try {
                binary = atob(base64);
            } catch {
                return; // not base64 — skip
            }
            if (binary.length === 0) return;
            if (!ensureAudioPlayer()) return;
            const expected = audioExpectedRef.current;
            // A STALE/DUPLICATE arrival (a late-landing older chunk after
            // a flush re-anchored the stream) is dropped — never rewound.
            if (expected !== null && seq < expected) return;
            // A GAP (the relay dropped a chunk — audio ops are droppable
            // like frames) breaks the sealed stream: flush, re-anchor the
            // offset counter on THIS chunk and continue from it.
            if (ShouldFlush(expected, seq)) flushAudioBuffer();
            audioExpectedRef.current = NextExpectedSeq(audioExpectedRef.current, seq);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            audioPendingRef.current.push(bytes);
            drainAudio();
        };

        const handleSidecarEvent = (raw: string) => {
            let ev: { kind?: string; [k: string]: unknown };
            try {
                ev = JSON.parse(raw) as { kind?: string; [k: string]: unknown };
            } catch {
                return; // malformed — ignore
            }
            if (ev.kind === "hello") {
                if (typeof ev.secret === "string" && ev.secret.length > 0) {
                    sidecarSecret = ev.secret;
                    sidecarKey = null;
                    void deriveRoomKey(ev.secret).then((key) => {
                        if (!disposed) sidecarKey = key;
                    });
                }
                return;
            }
            if (ev.kind !== "op") return;
            const payload = ev.payload as ({Kind?: unknown; kind?: unknown; user?: {id?: unknown}} & Record<string, unknown>) | undefined;
            if (!payload?.user || payload.user.id === identity.id) return;
            if (payload.Kind === "audio") {
                const chunk = ParseRemoteAudioChunk(payload);
                if (!chunk) return;
                // The chunk body is sealed with the room key like every
                // op payload — unseal, then append.
                if (!sidecarKey && !sidecarSecret) return;
                void openOp(sidecarKey, sidecarSecret, chunk.Data)
                    .then((plain) => {
                        if (plain === null || disposed) return;
                        appendAudioChunk(chunk.Seq, plain);
                    })
                    .catch(() => {
                        /* undecryptable — skip */
                    });
                return;
            }
            if (payload.kind === "frame") {
                // META-ONLY frame op (the sidecar never carries the
                // payloads) — the chromeSkew disclosure rides it.
                const meta = parseRemoteFrameMeta(payload);
                if (meta) setCursorApprox(meta.chromeSkew === true && meta.engine === "screen");
            }
        };

        const params = new URLSearchParams({
            room,
            uid: identity.id,
            name: settings.displayName || identity.name,
            color: settings.cursorColor || identity.color,
            pw: rejoin.door,
            rot: "0",
            max: "8",
            // A /join guest never creates the room (same rule as the
            // main transport).
            guest: "1",
            // The AUDIO SIDECAR mark — the relay addresses audio ops
            // here and mirrors frame META only.
            audio: "1",
        });
        const es = new EventSource(`/api/collab?${params.toString()}`);
        es.onmessage = (msg) => handleSidecarEvent(String(msg.data));

        return () => {
            disposed = true;
            es.close();
            // TEARDOWN on engine change/stop: the player, the buffer, the
            // object URL and the badge state all die with the sidecar.
            audioPendingRef.current = [];
            audioExpectedRef.current = null;
            const sb = audioSbRef.current;
            audioSbRef.current = null;
            const ms = audioMsRef.current;
            audioMsRef.current = null;
            const el = audioElRef.current;
            audioElRef.current = null;
            const url = audioUrlRef.current;
            audioUrlRef.current = "";
            try {
                if (ms && ms.readyState === "open" && sb && !sb.updating) ms.removeSourceBuffer(sb);
            } catch {
                /* already detached */
            }
            try {
                if (el) {
                    el.pause();
                    el.removeAttribute("src");
                    el.load();
                }
            } catch {
                /* already torn down */
            }
            try {
                if (ms && ms.readyState === "open") ms.endOfStream();
            } catch {
                /* pending appends — close() below still runs */
            }
            closeMediaSource(ms);
            if (url) {
                try {
                    URL.revokeObjectURL(url);
                } catch {
                    /* already revoked */
                }
            }
            audioUnsupportedRef.current = false;
            setAudioActive(false);
            setAudioUnsupported(false);
            setCursorApprox(false);
        };
        // The sidecar follows the LIVE engine: it opens once screen
        // frames arrive and tears down when the engine changes/stops
        // (every other value it reads is an import or a ref).
    }, [room, status, liveEngine]);

    // Volume + mute apply to the live element directly (the element is
    // imperative — created inside the sidecar effect; the ref keeps a
    // later re-creation honest about the current choice).
    React.useEffect(() => {
        audioMutedRef.current = audioMuted;
        const el = audioElRef.current;
        if (!el) return;
        el.muted = audioMuted;
        el.volume = audioVolume;
    }, [audioMuted, audioVolume]);

    /* ── Input mapping: popup-space → frame-space → the host ──────── */

    const lastPointerSent = React.useRef<{ x: number; y: number; at: number }>({x: -1, y: -1, at: 0});
    /* The synthetic arrow's predicted position + the timestamp of the
     * guest's last LOCAL hand movement (see onSurfacePointerMove). */
    const [arrow, setArrow] = React.useState<{x: number; y: number; src: "local" | "host"} | null>(null);
    const lastLocalPointerAt = React.useRef(0);
    /* The guest's OWN identity (settings overrides first, the generated
     * identity otherwise) — the arrow rendered while THIS guest's hand
     * moves carries THEIR color + name; the host-echo state carries the
     * hostUser's. One arrow, honestly labeled with who it belongs to. */
    const ownIdentity = React.useMemo(() => {
        try {
            const identity = loadCollabIdentity();
            const settings = loadCollabSettings();
            return {color: settings.cursorColor || identity.color, name: settings.displayName || identity.name};
        } catch {
            return {color: "#0ea5e9", name: "You"};
        }
    }, []);
    /* The arrow's paint identity — resolved per source so a single element
     * tells the truth about WHO it is (the local hand or the owner). */
    const arrowColor = arrow?.src === "local" ? ownIdentity.color : hostUser?.color ?? "#0f172a";
    const arrowLabel = arrow?.src === "local" ? "You" : hostUser?.name ?? "Host";

    /* SCREEN-ENGINE LOCAL ARROW LIFETIME — over the screen video the pixels
     * already carry the owner's REAL cursor, but the guest's OWN pointer was
     * invisible while moving (the OS arrow is cursor-none over the surface
     * and no synthetic arrow rendered for the screen engine — "in the mirror
     * when screen sharing i can see but when i move the mouse, i don't see
     * it"). The local prediction arrow now renders for BOTH engines; on the
     * screen engine it is purely the guest's own hand and HIDES once the
     * hand rests (the video's own cursor takes over — a lingering frozen
     * local arrow would read as a second mouse). */
    React.useEffect(() => {
        if (!arrow || arrow.src !== "local") return;
        if (liveEngine !== "screen") return;
        const t = window.setTimeout(() => setArrow(null), 700);
        return () => window.clearTimeout(t);
    }, [arrow, liveEngine]);

    /* Read-only local arrows hide on rest TOO (the screen-engine rule
     * above applies to them as well) — without this a read-only guest's
     * arrow froze forever at its last spot once they stopped moving,
     * reading as a stuck second cursor next to the host's real one. */
    React.useEffect(() => {
        if (!arrow || arrow.src !== "local") return;
        if (liveEngine === "screen") return; // the engine effect above owns it
        const t = window.setTimeout(() => setArrow(null), 900);
        return () => window.clearTimeout(t);
    }, [arrow, liveEngine]);

    const framePointAt = (clientX: number, clientY: number) => {
        const surface = surfaceRef.current;
        if (!surface) return {x: 0, y: 0};
        const rect = surface.getBoundingClientRect();
        return mapPopupToFrame(clientX - rect.left, clientY - rect.top, measure.originX, measure.originY, measure.scale);
    };

    const onSurfacePointerDown = (e: React.PointerEvent) => {
        if (readonlyRoom) return;
        if (tool === PAN_TOOL && !e.ctrlKey) {
            // Pan drag: viewport-only — never reaches the host.
            const rect = surfaceRef.current?.getBoundingClientRect();
            if (!rect) return;
            dragRef.current = {
                pointerId: e.pointerId,
                kind: "move",
                offsetX: e.clientX - rect.left - measure.originX,
                offsetY: e.clientY - rect.top - measure.originY,
            };
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            return;
        }
        const p = framePointAt(e.clientX, e.clientY);
        // GESTURE-AWARE PRESS — the press now opens a DRAG SESSION
        // (dragstart) instead of firing the click immediately: the
        // click/dblclick/contextmenu decision moved to pointer UP, once
        // the hand's actual gesture (tap vs drag) is known. A guest
        // dragging a slider/tab/split on the host executes as a real
        // press → held moves → release sequence ("guest drags never
        // execute on the host").
        if (e.button === 2) {
            onSendInput({type: "contextmenu", x: p.x, y: p.y, button: 2});
            (e.currentTarget as HTMLElement).focus({preventScroll: true});
            return;
        }
        remoteDragRef.current = {
            pointerId: e.pointerId,
            startX: p.x,
            startY: p.y,
            lastX: p.x,
            lastY: p.y,
            moved: false,
            button: e.button,
            startAt: Date.now(),
        };
        onSendInput({type: "dragstart", x: p.x, y: p.y, button: e.button});
        // Focus the surface so keyboard input routes here.
        (e.currentTarget as HTMLElement).focus({preventScroll: true});
    };

    /* The LIVE drag session — press-hold state for the remote hand.
     * A tap (no movement past the slop radius inside the hold window)
     * resolves to click/dblclick on release; anything past it is a drag
     * and only dragmoves flow. */
    const remoteDragRef = React.useRef<{
        pointerId: number;
        startX: number;
        startY: number;
        lastX: number;
        lastY: number;
        moved: boolean;
        button: number;
        startAt: number;
    } | null>(null);

    const onSurfacePointerMove = (e: React.PointerEvent) => {
        const drag = dragRef.current;
        if (drag && drag.pointerId === e.pointerId) {
            const surface = surfaceRef.current;
            if (!surface) return;
            const rect = surface.getBoundingClientRect();
            setPan({
                x: e.clientX - rect.left - drag.offsetX,
                y: e.clientY - rect.top - drag.offsetY,
            });
            return;
        }
        /* The local prediction arrow renders for EVERY watcher —
         * read-only and pan-tool moves included ("in the mirror when
         * screen sharing i can see but when i move the mouse, i don't
         * see it"): the arrow is the guest's OWN hand feedback and
         * never sends anything; the input paths below keep their
         * read-only/pan guards. Without this, a read-only room's guest
         * moved a perfectly invisible pointer over the video. */
        if (tool === INTERACT_TOOL || readonlyRoom) {
            const pMove = framePointAt(e.clientX, e.clientY);
            lastLocalPointerAt.current = Date.now();
            setArrow({x: pMove.x, y: pMove.y, src: "local"});
        }
        if (readonlyRoom || tool !== INTERACT_TOOL) return;
        const p = framePointAt(e.clientX, e.clientY);
        /* SINGLE-CURSOR PREDICTION — the guest's OS pointer is HIDDEN
         * over the frame (cursor-none below), so the synthetic arrow is
         * the ONE mouse on screen. While THIS guest moves, the arrow
         * tracks the local hand instantly (client-side prediction); the
         * host's authoritative cursor position (frames' cx/cy) re-adopts
         * the arrow once the local hand is still for a beat — the two
         * never fight for the same pixels ("i see the two mouses moving
         * in the guest; why?"). */
        lastLocalPointerAt.current = Date.now();
        setArrow({x: p.x, y: p.y, src: "local"});
        // THE LIVE DRAG SESSION — while the hand holds the press, every
        // move rides a dragmove (buttons held) so the host's drag logic
        // (sliders, split resizers, tab reordering) executes for real.
        const remote = remoteDragRef.current;
        if (remote && remote.pointerId === e.pointerId) {
            if (Math.abs(p.x - remote.startX) >= REMOTE_DRAG_SLOP_PX || Math.abs(p.y - remote.startY) >= REMOTE_DRAG_SLOP_PX) {
                remote.moved = true;
            }
            if (remote.moved && (Math.abs(p.x - remote.lastX) >= REMOTE_POINTER_MIN_DELTA || Math.abs(p.y - remote.lastY) >= REMOTE_POINTER_MIN_DELTA)) {
                remote.lastX = p.x;
                remote.lastY = p.y;
                onSendInput({type: "dragmove", x: p.x, y: p.y, button: remote.button});
            }
            return;
        }
        const now = Date.now();
        const last = lastPointerSent.current;
        const moved = Math.abs(p.x - last.x) >= REMOTE_POINTER_MIN_DELTA || Math.abs(p.y - last.y) >= REMOTE_POINTER_MIN_DELTA;
        if (!moved || now - last.at < REMOTE_POINTER_THROTTLE_MS) return;
        lastPointerSent.current = {x: p.x, y: p.y, at: now};
        onSendInput({type: "pointer", x: p.x, y: p.y});
    };

    const onSurfacePointerUp = (e: React.PointerEvent) => {
        const drag = dragRef.current;
        if (drag && drag.pointerId === e.pointerId) {
            dragRef.current = null;
            try {
                (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
            } catch {
                /* already released */
            }
            return;
        }
        // CLOSE THE DRAG SESSION — the release decides the gesture: a
        // TAP (never left the slop radius, and a dblclick when the
        // second tap lands inside the double-click window) ships the
        // click op; a real DRAG ships dragend only (the host already
        // received the press + the held moves).
        const remote = remoteDragRef.current;
        if (remote && remote.pointerId === e.pointerId) {
            remoteDragRef.current = null;
            const p = framePointAt(e.clientX, e.clientY);
            onSendInput({type: "dragend", x: p.x, y: p.y, button: remote.button});
            if (!remote.moved) {
                const now = Date.now();
                const isDouble = now - lastTapAt.current < 450 && Math.abs(lastTapX.current - p.x) < 24 && Math.abs(lastTapY.current - p.y) < 24;
                if (isDouble) {
                    lastTapAt.current = 0;
                    onSendInput({type: "dblclick", x: p.x, y: p.y, button: remote.button});
                } else {
                    lastTapAt.current = now;
                    lastTapX.current = p.x;
                    lastTapY.current = p.y;
                    onSendInput({type: "click", x: p.x, y: p.y, button: remote.button});
                }
            }
        }
    };

    /* The last TAP (click decision bookkeeping for dblclick). */
    const lastTapAt = React.useRef(0);
    const lastTapX = React.useRef(0);
    const lastTapY = React.useRef(0);
    /** Movement (frame px) beyond which a press counts as a drag —
     *  taps jitter a few px; anything past this executes as a drag. */
    const REMOTE_DRAG_SLOP_PX = 6;

    const onSurfaceWheel = (e: React.WheelEvent) => {
        if (readonlyRoom) return;
        if (tool === PAN_TOOL || e.ctrlKey || e.metaKey) {
            // Local viewport zoom — the popup's own view only.
            const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
            applyZoom((zoom || measure.scale) * factor);
            return;
        }
        // A scroll over the owner's screen — an ACTION: it executes on
        // the host (both modes; the viewport-only scroll is the pan tool).
        const p = framePointAt(e.clientX, e.clientY);
        onSendInput({type: "wheel", x: p.x, y: p.y, deltaX: e.deltaX, deltaY: e.deltaY});
    };

    /* IME COMPOSITION - while a CJK IME composes text on the popup
     * surface, keydown must NOT forward (each candidate stroke would
     * land on the host as literal text). The composed string rides ONE
     * text op on compositionend ("forwarded guest keys have no
     * IME/composition support"). */
    const composingRef = React.useRef(false);
    const onCompositionStart = () => {
        composingRef.current = true;
    };
    const onCompositionEnd = (e: React.CompositionEvent) => {
        composingRef.current = false;
        const composed = e.data ?? "";
        if (readonlyRoom || composed.length === 0) return;
        sendTextChunks(composed);
    };

    /* CHUNKED TEXT — the wire caps one text op; a longer paste splits
     *  into ordered chunks, each stamped with this guest's monotonic
     *  seq so the host reassembles them in order even when the relay
     *  lands them shuffled (see drainTextQueue on the host). */
    const textSeqRef = React.useRef(0);
    const sendTextChunks = (text: string) => {
        const total = Math.ceil(text.length / REMOTE_TEXT_OP_MAX_CHARS);
        for (let i = 0; i < total; i++) {
            const piece = text.slice(i * REMOTE_TEXT_OP_MAX_CHARS, (i + 1) * REMOTE_TEXT_OP_MAX_CHARS);
            textSeqRef.current += 1;
            onSendInput({type: "text", text: piece, seq: textSeqRef.current, ...(i > 0 ? {part: true} : {})});
        }
    };

    const onSurfaceKeyDown = (e: React.KeyboardEvent) => {
        if (composingRef.current || e.nativeEvent.isComposing) return;
        if (readonlyRoom || !shouldForwardKey(e)) return;
        /* KEYBOARD-LAYOUT ADAPTATION — non-Latin and AltGr layouts.
         *  AltGr (Windows reports it as Ctrl+Alt) produces PRINTABLE
         *  characters whose keydown carries ctrlKey+altKey — the old
         *  rule forwarded them as raw key events, which the host could
         *  never type (editors insert text, not ctrl-alt keydowns). A
         *  printable key under AltGraph rides the TEXT op instead.
         *  DEAD KEYS (´ ` ^ ˜) fire a "Dead" keydown first and the
         *  composed character as the NEXT keydown — the Dead press is
         *  swallowed locally; the composed result arrives as text. */
        const altGraph = (() => {
            try {
                return e.nativeEvent.getModifierState("AltGraph");
            } catch {
                return false;
            }
        })();
        if (e.key === "Dead") {
            e.preventDefault();
            return; // the composed char lands on the next keydown
        }
        if (altGraph && e.key.length === 1) {
            e.preventDefault();
            sendTextChunks(e.key);
            return;
        }
        e.preventDefault();
        const mod = {ctrl: e.ctrlKey, shift: e.shiftKey, alt: e.altKey, meta: e.metaKey};
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) {
            // Printable characters ride the text op (the host inserts
            // them through the focused element's value path).
            onSendInput({type: "text", text: e.key, ...mod});
            return;
        }
        onSendInput({
            type: "key",
            key: e.key,
            code: e.code,
            ...mod,
            down: true,
        });
    };

    const onSurfaceKeyUp = (e: React.KeyboardEvent) => {
        // IME GUARD (same as keydown): a keyup mid-composition belongs to
        // the IME, not the host — forwarding it used to leak stray key
        // releases (non-printable candidates: Enter/arrows) onto the
        // host surface.
        if (composingRef.current || e.nativeEvent.isComposing) return;
        if (readonlyRoom || !shouldForwardKey(e)) return;
        e.preventDefault();
        if (e.key.length === 1 && !e.ctrlKey && !e.metaKey && !e.altKey) return; // text ops have no keyup
        onSendInput({
            type: "key",
            key: e.key,
            code: e.code,
            ctrl: e.ctrlKey,
            shift: e.shiftKey,
            alt: e.altKey,
            meta: e.metaKey,
            down: false,
        });
    };

    const onSurfaceContextMenu = (e: React.MouseEvent) => {
        // The surface's own menu is never useful — the right-click is a
        // remote input (already shipped on pointerdown).
        e.preventDefault();
    };

    /* ── Window chrome (drag / resize / minimize / maximize) ──────── */

    const onTitlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        if (geometry?.maximized) return;
        if ((e.target as HTMLElement).closest("button")) return;
        const el = e.currentTarget.parentElement;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        dragRef.current = {
            pointerId: e.pointerId,
            kind: "move",
            offsetX: e.clientX - rect.left,
            offsetY: e.clientY - rect.top,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
    };

    const onTitlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== e.pointerId || drag.kind !== "move") return;
        setGeometry((prev) =>
            prev
                ? clampGeometry({
                    ...prev,
                    x: e.clientX - drag.offsetX,
                    y: e.clientY - drag.offsetY,
                })
                : prev
        );
    };

    const onTitlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== e.pointerId) return;
        dragRef.current = null;
        try {
            e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
            /* already released */
        }
        setGeometry((prev) => {
            if (prev) persistGeometry(prev);
            return prev;
        });
    };

    const onGripPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        const el = surfaceRef.current?.parentElement;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        dragRef.current = {
            pointerId: e.pointerId,
            kind: "resize",
            offsetX: rect.right - e.clientX,
            offsetY: rect.bottom - e.clientY,
        };
        e.currentTarget.setPointerCapture(e.pointerId);
    };

    const onGripPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== e.pointerId || drag.kind !== "resize") return;
        setGeometry((prev) =>
            prev
                ? clampGeometry({
                    ...prev,
                    w: e.clientX + drag.offsetX - prev.x,
                    h: e.clientY + drag.offsetY - prev.y,
                })
                : prev
        );
    };

    const onGripPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== e.pointerId) return;
        dragRef.current = null;
        try {
            e.currentTarget.releasePointerCapture(e.pointerId);
        } catch {
            /* already released */
        }
        setGeometry((prev) => {
            if (prev) persistGeometry(prev);
            return prev;
        });
    };

    const toggleMaximize = () => {
        setGeometry((prev) => {
            if (!prev) return prev;
            const next = {...prev, maximized: !prev.maximized};
            persistGeometry(next);
            return next;
        });
        // Maximized or restored — the frame re-fits the new window box.
        autoFit();
    };

    const [minimized, setMinimized] = React.useState(false);

    const toggleMinimize = () => {
        setMinimized((m) => !m);
        // Collapsed to the title bar or re-expanded — the frame
        // re-fits the restored surface instead of resuming a stale zoom.
        autoFit();
    };

    /* ── Render ───────────────────────────────────────────────────── */

    const statusMeta: Record<GuestConnStatus, { label: string; chip: string; dot: string }> = {
        connected: {label: "Live", chip: "text-emerald-600 dark:text-emerald-400", dot: "bg-emerald-500"},
        connecting: {label: "Connecting", chip: "text-amber-600 dark:text-amber-400", dot: "bg-amber-500 animate-pulse"},
        reconnecting: {label: "Reconnecting", chip: "text-amber-600 dark:text-amber-400", dot: "bg-amber-500 animate-pulse"},
        offline: {label: "Offline", chip: "text-destructive", dot: "bg-destructive"},
    };
    const statusInfo = statusMeta[status];
    const effectiveScale = measure.scale;
    const g = geometry;
    const winStyle: React.CSSProperties = g
        ? g.maximized
            ? {left: 8, top: 8, width: "calc(100vw - 16px)", height: "calc(100vh - 16px)"}
            : {left: g.x, top: g.y, width: g.w, height: minimized ? "auto" : g.h}
        : {visibility: "hidden"};

    return (
        <section
            role="dialog"
            aria-label={`${hostUser?.name ?? "The host"}'s screen — the live remote display`}
            className={cn(
                "fixed z-50 flex flex-col overflow-hidden rounded-xl border border-border/70 bg-background shadow-2xl",
                !g && "right-4 bottom-4 w-[min(900px,calc(100vw-2rem))] h-[min(460px,calc(100vh-2rem))]"
            )}
            style={winStyle}
        >
            {/* Title bar — the drag handle + the remote story. The row
                WRAPS: the mode/scope/cap badges are always visible (phone
                guest windows included), so wrapping is the overflow answer. */}
            <div
                className="flex select-none touch-none flex-wrap items-center gap-2 border-b bg-muted/40 px-2.5 py-1.5"
                onPointerDown={onTitlePointerDown}
                onPointerMove={onTitlePointerMove}
                onPointerUp={onTitlePointerUp}
                onPointerCancel={onTitlePointerUp}
                onDoubleClick={toggleMaximize}
            >
                <span className="flex size-1.5 shrink-0 rounded-full" style={{backgroundColor: hostUser?.color ?? "#10b981"}} aria-hidden="true"/>
                <span className="min-w-0 truncate text-xs font-semibold">
                    {hostUser?.name ?? "The host"}&rsquo;s screen
                </span>
                <span className={cn("inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-0.5 text-[10px] font-medium", statusInfo.chip)}>
                    <span className={cn("size-1.5 rounded-full", statusInfo.dot)} aria-hidden="true"/>
                    {statusInfo.label}
                </span>
                <span
                    className={cn(
                        // ALWAYS visible (the hidden…sm:inline-flex form kept the
                        // mode badge invisible on phone-sized guest windows);
                        // the header row wraps so nothing overflows.
                        "inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium",
                        mode === "mirror"
                            ? "border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-400"
                            : "border-violet-500/40 bg-violet-500/10 text-violet-600 dark:text-violet-400"
                    )}
                    title={COLLAB_MODE_META[mode].blurb}
                >
                    {mode === "mirror" ? "Mirror" : "Individual"}
                </span>
                {/* MIRROR SCOPE - which region the host streams ("guests
                    have no indicator showing which mirror scope they are
                    watching"): Workspace content (themeless) vs Whole app. */}
                {shownFrame?.engine === "dom" && (
                    <span
                        className={cn(
                            // ALWAYS visible — same phone-window visibility fix.
                            "inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium",
                            shownFrame.scope === "content"
                                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                : "border-orange-500/40 bg-orange-500/10 text-orange-600 dark:text-orange-400"
                        )}
                        title={shownFrame.scope === "content" ? "The host streams the workspace content only — clean, themeless HTML." : "The host streams the whole app — the full remote-desktop mirror."}
                    >
                        {shownFrame.scope === "content" ? "Workspace content" : "Whole app"}
                    </span>
                )}
                {/* WALK-CAP BADGE - the mirror was simplified (deep
                    scrolled regions render pinned past the cap). */}
                {shownFrame?.capped === true && (
                    <span
                        className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-400"
                        title="The mirrored page is very large — beyond the serialization cap, deep scrolled regions render pinned."
                    >
                        Simplified mirror
                    </span>
                )}
                {/* CURSOR-APPROXIMATE BADGE (issue #37 residual) — the
                    host flagged non-standard window chrome (a docked
                    DevTools / side panel insets the viewport, which no
                    web API can compensate for): the screen engine's
                    chrome-compensation math is skewed and mirrored
                    cursor positions are approximate. Clears when the
                    host's frames stop carrying the flag (the host
                    undocked/closed the panel). */}
                {cursorApprox && shownFrame?.engine === "screen" && (
                    <span
                        className="inline-flex shrink-0 items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-400"
                        title="DevTools or a docked panel is inset in the host's window — the mirrored cursor position may be slightly off. Undocking/closing it restores exact tracking."
                    >
                        Cursor approximate (non-standard window chrome)
                    </span>
                )}
                {/* MODE-SWITCH TRANSITION chip (see the modeSwitchFlash
                    effect) - covers the mirror/individual re-render. */}
                {modeSwitchFlash && (
                    <span className="shrink-0 animate-pulse rounded-full border border-sky-500/40 bg-sky-500/10 px-1.5 py-0.5 text-[10px] font-medium text-sky-600 dark:text-sky-400">
                        Syncing view mode…
                    </span>
                )}
                <span className="ml-auto flex shrink-0 items-center gap-1">
                    <button
                        type="button"
                        className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
                        onClick={toggleMinimize}
                        aria-label={minimized ? "Restore the remote display window" : "Minimize the remote display window"}
                    >
                        <Minimize2 className="size-3.5" aria-hidden="true"/>
                    </button>
                    <button
                        type="button"
                        className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
                        onClick={toggleMaximize}
                        aria-label="Maximize or restore the remote display window"
                    >
                        <Maximize2 className="size-3.5" aria-hidden="true"/>
                    </button>
                    <button
                        type="button"
                        className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-destructive/10 hover:text-destructive"
                        onClick={onLeave}
                        aria-label="Leave the session"
                    >
                        <X className="size-3.5" aria-hidden="true"/>
                    </button>
                </span>
            </div>

            {!minimized && (
                <>
                    {/* Control strip — viewport tools + stream + health. */}
                    <div className="flex flex-wrap items-center gap-1.5 border-b bg-muted/20 px-2.5 py-1.5">
                        <div className="inline-flex overflow-hidden rounded-md border" role="group" aria-label="Pointer tool">
                            <button
                                type="button"
                                aria-pressed={tool === INTERACT_TOOL}
                                className={cn(
                                    "inline-flex h-6 items-center gap-1 px-2 text-[10px] font-medium",
                                    tool === INTERACT_TOOL ? "bg-sky-500/15 text-sky-600 dark:text-sky-400" : "text-muted-foreground hover:bg-muted"
                                )}
                                onClick={() => setTool(INTERACT_TOOL)}
                                title="Interact — clicks, scrolls and keys execute on the owner's machine"
                            >
                                <MousePointer2 className="size-3" aria-hidden="true"/>
                                Interact
                            </button>
                            <button
                                type="button"
                                aria-pressed={tool === PAN_TOOL}
                                className={cn(
                                    "inline-flex h-6 items-center gap-1 px-2 text-[10px] font-medium",
                                    tool === PAN_TOOL ? "bg-violet-500/15 text-violet-600 dark:text-violet-400" : "text-muted-foreground hover:bg-muted"
                                )}
                                onClick={() => setTool(PAN_TOOL)}
                                title="Pan — move and zoom this popup's own view only (never affects the owner's screen)"
                            >
                                <Hand className="size-3" aria-hidden="true"/>
                                Pan view
                            </button>
                        </div>
                        <div className="inline-flex items-center gap-0.5" role="group" aria-label="Zoom controls">
                            <button
                                type="button"
                                className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted disabled:opacity-40"
                                disabled={zoom !== 0 && zoom <= REMOTE_ZOOM_MIN}
                                onClick={() => applyZoom((zoom || effectiveScale) / 1.25)}
                                aria-label="Zoom the remote view out"
                                title="Zoom out (this popup's viewport)"
                            >
                                <ZoomOut className="size-3" aria-hidden="true"/>
                            </button>
                            <span className="w-10 text-center text-[10px] tabular-nums text-muted-foreground"
                                  aria-live="off">
                                {Math.round(effectiveScale * 100)}%
                            </span>
                            <button
                                type="button"
                                className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted disabled:opacity-40"
                                disabled={zoom !== 0 && zoom >= REMOTE_ZOOM_MAX}
                                onClick={() => applyZoom((zoom || effectiveScale) * 1.25)}
                                aria-label="Zoom the remote view in"
                                title="Zoom in (this popup's viewport)"
                            >
                                <ZoomIn className="size-3" aria-hidden="true"/>
                            </button>
                            <button
                                type="button"
                                className="ml-1 rounded-md px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-muted"
                                onClick={() => {
                                    setZoom(0);
                                    setPan({x: 0, y: 0});
                                    announceViewport(0);
                                }}
                                aria-label="Fit the remote view to the window"
                                title="Fit to window (this popup's viewport)"
                            >
                                Fit
                            </button>
                        </div>
                        {/* Stream — the guest's quality REQUESTS (resolution /
                            fps / quality tier): sent to the host's live
                            engine, persisted as this guest's defaults. */}
                        <Popover>
                            <PopoverTrigger asChild>
                                <button
                                    type="button"
                                    className="inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[10px] font-medium text-muted-foreground hover:bg-muted"
                                    aria-label="Open the stream quality menu"
                                    title={`Stream — resolution, frame rate and quality (currently ${resolvedRequest.resolution}px @ ${resolvedRequest.fps} fps · ${REMOTE_QUALITY_TIERS[resolvedRequest.quality].label}${streamModes.fps === "auto" || streamModes.resolution === "auto" || streamModes.quality === "auto" ? " · auto" : ""})`}
                                >
                                    <SlidersHorizontal className="size-3" aria-hidden="true"/>
                                    Stream
                                </button>
                            </PopoverTrigger>
                            <PopoverContent align="start" className="w-64 p-3 text-xs">
                                <p className="text-[11px] font-semibold">
                                    Stream quality
                                </p>
                                <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                                    Your requests steer the owner&rsquo;s live capture engine — the host serves the
                                    strongest of its own defaults and every guest&rsquo;s ask. Applied live; saved as
                                    your default. <b>Auto</b> follows the live engine and this popup&rsquo;s size.
                                </p>
                                <div className="mt-2.5 grid gap-2.5">
                                    <div className="grid gap-1">
                                        <span className="text-[10px] font-medium text-muted-foreground">
                                            Resolution <span className="font-normal">(screen video · raster width)</span>
                                        </span>
                                        <div className="grid grid-cols-3 gap-1">
                                            {/* Auto — tracks this popup's surface width (a maximized
                                                popup asks for more raster, a small one for less). */}
                                            <button
                                                type="button"
                                                aria-pressed={streamModes.resolution === "auto"}
                                                className={cn(
                                                    "h-6 rounded-md border text-[10px] font-medium",
                                                    streamModes.resolution === "auto"
                                                        ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                                        : "text-muted-foreground hover:bg-muted"
                                                )}
                                                title={`Auto — resolves from this popup's current width (${surfaceSize.w || 1280}px → ${resolvedRequest.resolution}px raster)`}
                                                onClick={() => applyStreamModes({resolution: "auto"})}
                                            >
                                                Auto
                                            </button>
                                            {REMOTE_STREAM_RESOLUTIONS.map((r) => (
                                                <button
                                                    key={r}
                                                    type="button"
                                                    aria-pressed={streamModes.resolution === r}
                                                    className={cn(
                                                        "h-6 rounded-md border text-[10px] tabular-nums",
                                                        streamModes.resolution === r
                                                            ? "border-sky-500/50 bg-sky-500/10 text-sky-600 dark:text-sky-400"
                                                            : "text-muted-foreground hover:bg-muted"
                                                    )}
                                                    onClick={() => applyStreamModes({resolution: r})}
                                                >
                                                    {r}
                                                </button>
                                            ))}
                                        </div>
                                        {streamModes.resolution === "auto" && (
                                            <p className="text-[10px] leading-relaxed text-emerald-600 dark:text-emerald-400">
                                                Auto — currently {resolvedRequest.resolution} px for this popup size.
                                            </p>
                                        )}
                                    </div>
                                    <div className="grid gap-1">
                                        <span className="text-[10px] font-medium text-muted-foreground">
                                            Frame rate <span className="font-normal">(fps cap)</span>
                                        </span>
                                        <div className="grid grid-cols-4 gap-1">
                                            {/* Auto — engine-aware: the DOM engine's on-change cadence
                                                wants a livelier cap than the pixel-heavy screen engine. */}
                                            <button
                                                type="button"
                                                aria-pressed={streamModes.fps === "auto"}
                                                className={cn(
                                                    "h-6 rounded-md border text-[10px] font-medium",
                                                    streamModes.fps === "auto"
                                                        ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                                        : "text-muted-foreground hover:bg-muted"
                                                )}
                                                title={`Auto — currently ${resolvedRequest.fps} fps for the ${liveEngine === "dom" ? "DOM frames" : "screen video"} engine`}
                                                onClick={() => applyStreamModes({fps: "auto"})}
                                            >
                                                Auto
                                            </button>
                                            {[2, 5, 10, 15, 20, 30].map((f) => (
                                                <button
                                                    key={f}
                                                    type="button"
                                                    aria-pressed={streamModes.fps === f}
                                                    disabled={f > REMOTE_STREAM_FPS_MAX}
                                                    className={cn(
                                                        "h-6 rounded-md border text-[10px] tabular-nums",
                                                        streamModes.fps === f
                                                            ? "border-sky-500/50 bg-sky-500/10 text-sky-600 dark:text-sky-400"
                                                            : "text-muted-foreground hover:bg-muted"
                                                    )}
                                                    onClick={() => applyStreamModes({fps: f})}
                                                >
                                                    {f}
                                                </button>
                                            ))}
                                        </div>
                                        {streamModes.fps === "auto" && (
                                            <p className="text-[10px] leading-relaxed text-emerald-600 dark:text-emerald-400">
                                                Auto — currently {resolvedRequest.fps} fps for the {liveEngine === "dom" ? "DOM frames" : "screen video"} engine.
                                            </p>
                                        )}
                                    </div>
                                    <div className="grid gap-1">
                                        <span className="text-[10px] font-medium text-muted-foreground">
                                            Quality <span className="font-normal">(JPEG quality · capture speed)</span>
                                        </span>
                                        <div className="grid grid-cols-4 gap-1">
                                            {/* Auto — engine-aware: fidelity first on the vector DOM
                                                engine, bandwidth first on the pixel screen engine. */}
                                            <button
                                                type="button"
                                                aria-pressed={streamModes.quality === "auto"}
                                                className={cn(
                                                    "h-6 rounded-md border text-[10px] font-medium",
                                                    streamModes.quality === "auto"
                                                        ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                                        : "text-muted-foreground hover:bg-muted"
                                                )}
                                                title={`Auto — currently the ${REMOTE_QUALITY_TIERS[resolvedRequest.quality].label} tier for the ${liveEngine === "dom" ? "DOM frames" : "screen video"} engine`}
                                                onClick={() => applyStreamModes({quality: "auto"})}
                                            >
                                                Auto
                                            </button>
                                            {(Object.keys(REMOTE_QUALITY_TIERS) as RemoteStreamQuality[]).map((q) => (
                                                <button
                                                    key={q}
                                                    type="button"
                                                    aria-pressed={streamModes.quality === q}
                                                    className={cn(
                                                        "h-6 rounded-md border text-[10px] font-medium",
                                                        streamModes.quality === q
                                                            ? "border-violet-500/50 bg-violet-500/10 text-violet-600 dark:text-violet-400"
                                                            : "text-muted-foreground hover:bg-muted"
                                                    )}
                                                    title={REMOTE_QUALITY_TIERS[q].blurb}
                                                    onClick={() => applyStreamModes({quality: q})}
                                                >
                                                    {REMOTE_QUALITY_TIERS[q].label}
                                                </button>
                                            ))}
                                        </div>
                                        <p className="text-[10px] leading-relaxed text-muted-foreground">
                                            {REMOTE_QUALITY_TIERS[resolvedRequest.quality].blurb}
                                        </p>
                                        {/* CONGESTION ADAPTATION DISCLOSURE — the auto tier's
                                            self-tuning is never silent: while the measured link
                                            health has the effective tier below its baseline, an
                                            amber line says what happened and that it recovers
                                            on its own. */}
                                        {streamModes.quality === "auto" && autoTierOffset > 0 && (
                                            <p className="text-[10px] leading-relaxed text-amber-600 dark:text-amber-400">
                                                Auto tier stepped down to {REMOTE_QUALITY_TIERS[resolvedRequest.quality].label} — the link measured congestion (dropped or late frames). It climbs back automatically when the stream stays healthy.
                                            </p>
                                        )}
                                    </div>
                                </div>
                            </PopoverContent>
                        </Popover>
                        {/* SYSTEM AUDIO (screen engine, issue #33) — the
                            share grant included audio and chunks are
                            flowing: a compact mute + volume control
                            (36 px hit targets, tucked next to the
                            stream/status badges). Absent when the host
                            shared without audio. */}
                        {audioActive && (
                            <span className="inline-flex items-center gap-1.5" role="group" aria-label="The host's system audio playback">
                                <button
                                    type="button"
                                    className="inline-flex size-9 items-center justify-center rounded-md border text-muted-foreground hover:bg-muted"
                                    aria-pressed={audioMuted}
                                    aria-label={audioMuted ? "Unmute the host's system audio" : "Mute the host's system audio"}
                                    title={audioMuted ? "Unmute the host's system audio" : "Mute the host's system audio"}
                                    onClick={() => setAudioMuted((m) => !m)}
                                >
                                    {audioMuted
                                        ? <VolumeX className="size-3.5" aria-hidden="true"/>
                                        : <Volume2 className="size-3.5" aria-hidden="true"/>}
                                </button>
                                <input
                                    type="range"
                                    min={0}
                                    max={1}
                                    step={0.05}
                                    value={audioVolume}
                                    onChange={(e) => setAudioVolume(Number(e.target.value))}
                                    className="h-9 w-20 accent-emerald-600"
                                    aria-label="The host's system audio volume"
                                />
                            </span>
                        )}
                        {/* Playback unsupported — the honest one-time
                            note instead of dead controls (no MediaSource,
                            or no Opus-in-WebM SourceBuffer here). */}
                        {audioUnsupported && (
                            <span
                                className="inline-flex shrink-0 items-center rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-400"
                                title="The host is sharing system audio, but this browser cannot play it (no MediaSource support)."
                            >
                                System audio detected — playback unsupported in this browser
                            </span>
                        )}
                        <span className="ml-auto flex items-center gap-2 text-[10px] tabular-nums text-muted-foreground">
                            {shownFrame && (
                                <>
                                    <span title="The capture engine producing the stream">
                                        {shownFrame.engine === "dom" ? "DOM frames" : "screen video"}
                                    </span>
                                    <span title="The measured frame rate over the last seconds">{fps} fps</span>
                                    {telemetry ? (
                                        <span title="Relay round-trip time and jitter (ping/pong over the last 8 samples) — a high RTT with healthy fps is the relay; low RTT with low fps is the host's capture.">
                                            {telemetry.rtt} ms · ±{telemetry.jitter}
                                        </span>
                                    ) : null}
                                </>
                            )}
                            {capacity ? (
                                <span className="inline-flex items-center gap-1" title="Connected participants">
                                    <Users className="size-3" aria-hidden="true"/>
                                    {capacity.participants}/{capacity.max}
                                </span>
                            ) : null}
                            <span className="text-muted-foreground/70" title="The room code">room {room}</span>
                        </span>
                    </div>

                    {/* The remote display surface. */}
                    <div
                        ref={surfaceRef}
                        tabIndex={0}
                        role="img"
                        aria-label={`The live remote display of ${hostUser?.name ?? "the host"}'s screen`}
                        className={cn(
                            "relative min-h-0 flex-1 overflow-hidden bg-neutral-100 dark:bg-neutral-950 outline-none",
                            "focus-visible:ring-2 focus-visible:ring-sky-500/60",
                            /* cursor-none in INTERACT mode hides the guest's OS
                         * pointer — the ONE mouse on screen is the synthetic
                         * arrow (client-side predicted, host-reconciled) instead
                         * of TWO independent pointers ("i see the two mouses
                         * moving in the guest"). Read-only hides it TOO now:
                         * the mirrored HOST arrow is the pointer that matters
                         * while watching — the guest's own OS arrow next to it
                         * was exactly the two-mice effect (the local arrow
                         * prediction is disabled in read-only, so the two
                         * pointers moved independently); pan keeps its grab
                         * hand. */
                            tool === PAN_TOOL ? "cursor-grab" : "cursor-none"
                        )}
                        onPointerDown={onSurfacePointerDown}
                        onPointerMove={onSurfacePointerMove}
                        onPointerUp={onSurfacePointerUp}
                        onPointerCancel={onSurfacePointerUp}
                        onWheel={onSurfaceWheel}
                        onKeyDown={onSurfaceKeyDown}
                        onKeyUp={onSurfaceKeyUp}
                        onContextMenu={onSurfaceContextMenu}
                        onCompositionStart={onCompositionStart}
                        onCompositionEnd={onCompositionEnd}
                    >
                        {shownFrame ? (
                            <div
                                ref={imgRef}
                                style={{
                                    position: "absolute",
                                    left: measure.originX,
                                    top: measure.originY,
                                    transform: `scale(${measure.scale})`,
                                    transformOrigin: "0 0",
                                    width: shownFrame.w,
                                    height: shownFrame.h,
                                }}
                            >
                                {/* The frame itself — an SVG blob URL or a
                                    JPEG data URL, stretched to the frame's
                                    own dimensions. Its src only ever
                                    receives a URL that already preloaded +
                                    decoded (see shownFrame), so the swap
                                    paints instantly — no blank flash. */}
                                {/* The frame itself — DOUBLE-BUFFERED (2-deep ring;
                                    see frameRing's comment): the NEWEST frame's
                                    <img> renders on TOP (in flow), the PREVIOUS
                                    one stays painted underneath (absolute,
                                    full-size) so a src change never blanks the
                                    surface. Its src only ever receives a URL
                                    that already preloaded + decoded (see
                                    shownFrame), so the swap paints instantly. */}
                                {frameRing.map((f, idx) => (
                                    <img
                                        key={`${f.seq}-${f.url}`}
                                        src={f.url}
                                        alt=""
                                        width={f.w}
                                        height={f.h}
                                        style={
                                            idx === frameRing.length - 1
                                                ? {display: "block", width: "100%", height: "100%"}
                                                : {position: "absolute", inset: 0, width: "100%", height: "100%"}
                                        }
                                        draggable={false}
                                    />
                                ))}
                                {/* The ONE synthetic cursor — the guest's OS pointer is hidden
                                    (cursor-none) and this arrow carries BOTH sides: while THIS
                                    guest moves it tracks the local hand instantly
                                    (client-side prediction, onSurfacePointerMove), and once the
                                    hand rests the host's authoritative position (the frames' cx/cy)
                                    re-adopts it. DOM frames only: the SCREEN engine's pixels already
                                    carry the owner's REAL cursor. HIDDEN while the PAN tool is
                                    active — the pan hand un-hides the OS pointer, and a stale
                                    frozen arrow next to it read as the second "mouse" of the
                                    two-mice report. */}
                                {arrow && shownFrame && tool !== PAN_TOOL && (
                                    <div className="pointer-events-none absolute"
                                         style={{
                                             left: arrow.x,
                                             top: arrow.y,
                                             /* COUNTER-SCALED — this arrow lives INSIDE the
                                              * frame's scale() transform; without the counter
                                              * scale a 3× zoom rendered a 3× oversized arrow
                                              * ("the cursor arrow scales with the frame
                                              * transform"). 1/scale keeps the arrow at a
                                              * constant on-screen size at every zoom. */
                                             transform: measure.scale > 0 ? `scale(${1 / measure.scale})` : undefined,
                                             transformOrigin: "0 0",
                                         }}>
                                        <svg width="18" height="24" viewBox="0 0 18 24"
                                             className="drop-shadow-md">
                                            <path
                                                d="M2 1.5 L2 19.5 L6.6 15.2 L9.6 22.5 L12.4 21.3 L9.4 14.2 L15.5 13.6 Z"
                                                fill={arrowColor}
                                                stroke="white"
                                                strokeWidth="1.4"
                                                strokeLinejoin="round"
                                            />
                                        </svg>
                                        <span
                                            className="ml-3.5 -mt-1 inline-block max-w-[140px] truncate rounded-md px-1.5 py-0.5 text-[10px] font-medium text-white shadow-sm"
                                            style={{backgroundColor: arrowColor}}
                                        >
                                            {arrowLabel}
                                        </span>
                                    </div>
                                )}
                            </div>
                        ) : (
                            <div className="flex h-full w-full flex-col items-center justify-center gap-3 bg-muted/30">
                                <div className="w-full max-w-xs space-y-2" role="status" aria-live="polite">
                                    <div className="h-3 w-full animate-pulse rounded bg-muted"/>
                                    <div className="h-3 w-10/12 animate-pulse rounded bg-muted"/>
                                    <div className="h-3 w-8/12 animate-pulse rounded bg-muted"/>
                                </div>
                                <p className="text-xs text-muted-foreground">
                                    {status === "connected"
                                        ? "Waiting for the host's first frame…"
                                        : "Connecting to the owner's machine…"}
                                </p>
                            </div>
                        )}

                        {/* Read-only room: input is off — the badge says why. */}
                        {readonlyRoom && frame && (
                            <div
                                className="pointer-events-none absolute inset-0 flex items-start justify-center pt-8"
                                aria-live="polite"
                            >
                                <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-3 py-1 text-[11px] font-medium text-amber-700 dark:text-amber-300">
                                    View-only room — the host allowed watch access only; your clicks do not drive
                                    the owner's machine.
                                </span>
                            </div>
                        )}
                        {/* The Individual-mode reminder chip (subtle, one
                            glance: this viewport is yours alone). */}
                        {mode === "individual" && zoom !== 0 && (
                            <span
                                className="pointer-events-none absolute bottom-2 right-2 rounded-full border border-violet-500/30 bg-background/80 px-2 py-0.5 text-[10px] text-violet-600 dark:text-violet-400"
                                title={COLLAB_MODE_META.individual.blurb}
                            >
                                Your own viewport — zoom affects only this popup
                            </span>
                        )}
                    </div>

                    {/* The resize grip. */}
                    {!g?.maximized && (
                        <div
                            role="separator"
                            aria-label="Resize the remote display window"
                            aria-orientation="horizontal"
                            tabIndex={-1}
                            className="group absolute bottom-0 right-0 flex size-4 cursor-nwse-resize touch-none items-center justify-center"
                            onPointerDown={onGripPointerDown}
                            onPointerMove={onGripPointerMove}
                            onPointerUp={onGripPointerUp}
                            onPointerCancel={onGripPointerUp}
                        >
                            <GripHorizontal className="size-3 text-muted-foreground/60 group-hover:text-muted-foreground"/>
                        </div>
                    )}
                </>
            )}
        </section>
    );
}
