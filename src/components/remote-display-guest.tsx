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
import {ApplyBoardOp, BOARD_MAX_POINTS, MakeStrokeId, ParseBoardOp, type BoardOp, type BoardStroke} from "@/lib/whiteboard-ops";
import {ApplyReviewAction, type ReviewAction, type ReviewComment, type ReviewWireAction} from "@/lib/review-comments";
import {ComputeFollowPan} from "@/lib/follow-mode";
import {SpatialVoiceMixer} from "@/lib/voice-frames";
import {stripAnsiCodes} from "@/lib/term-text";
import type {GuestConnStatus, GuestUser} from "@/lib/remote-client";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {
    GripHorizontal,
    Maximize2,
    MessageSquare,
    Mic,
    MicOff,
    Minimize2,
    MousePointer2,
    Hand,
    LocateFixed,
    PenLine,
    SlidersHorizontal,
    SquareTerminal,
    Users,
    Volume2,
    VolumeX,
    X,
    ZoomIn,
    ZoomOut,
} from "lucide-react";

export interface RemoteDisplayGuestProps {
    room: string;
    hostUser: { id?: string; name: string; color: string } | null;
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
    /** OTHER GUESTS' live cursors (frame coordinates) — the multi-cursor
     *  presence map; each entry paints a labeled arrow on the surface. */
    guestPointers: Array<{id: string; name: string; color: string; x: number; y: number; at: number}>;
    /** The high-frequency inbound sinks (whiteboard ops, review actions,
     *  voice chunks, terminal output) — this popup ASSIGNS the handlers
     *  on mount; the join page invokes them from the transport callbacks
     *  (no state churn per chunk). */
    guestSinksRef: {current: {
        board?: (op: BoardOp, user: GuestUser) => void;
        review?: (action: ReviewAction) => void;
        voice?: (user: GuestUser, mime: string, seq: number, data: string) => void;
        term?: (user: GuestUser, chunk: {kind: "out" | "end"; text: string}) => void;
        peerLeave?: (userId: string) => void;
    }};
    /** The DIRECT P2P transport state — true while the one-on-one
     *  datachannel carries the heavy op kinds (the link-stats chip
     *  shows "Direct P2P" instead of "Relay"). */
    p2pOpen: boolean;
    onSendInput: (op: RemoteInputOp) => void;
    onSendViewport: (scale: number, fit: boolean) => void;
    /** Ship the guest's stream-quality request (the Stream menu) to the
     *  host's live engine — resolution / fps / quality tier. */
    onSendQuality: (request: { fps: number; resolution: number; quality: RemoteStreamQuality }) => void;
    /** Broadcast this guest's live cursor (multi-cursor presence) —
     *  presence, not input: it ships in read-only rooms too, and the
     *  client throttles at 50 ms. */
    onSendGuestPointer: (x: number, y: number, inside: boolean) => void;
    /** Ask the host to switch the DOM mirror's scope (the View menu). */
    onSendScopeRequest: (scope: "content" | "app") => void;
    /** Ship one WHITEBOARD op (a finished stroke, undo, clear). */
    onSendBoardOp: (op: BoardOp) => void;
    /** Ship one REVIEW-COMMENT action (add / reply / resolve / list). */
    onSendReviewOp: (action: ReviewWireAction) => void;
    /** Ship one sealed VOICE chunk — the recorder path hands the RAW
     *  base64 body; the sealing happens in the transport. */
    onSendVoiceChunk: (mime: string, seq: number, plainBase64: string) => void;
    /** Ship one TERMINAL input line to the shared session's stdin on
     *  the host machine (read-only rooms never ship). */
    onSendTermInput: (text: string) => void;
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
                                       guestPointers,
                                       guestSinksRef,
                                       p2pOpen,
                                       onSendInput,
                                       onSendViewport,
                                       onSendQuality,
                                       onSendGuestPointer,
                                       onSendScopeRequest,
                                       onSendBoardOp,
                                       onSendReviewOp,
                                       onSendVoiceChunk,
                                       onSendTermInput,
                                       onLeave,
                                   }: RemoteDisplayGuestProps) {
    /* ── Window geometry ─────────────────────────────────────────── */
    const [geometry, setGeometry] = React.useState<WindowGeometry | null>(null);
    const dragRef = React.useRef<{ pointerId: number; kind: "move" | "resize"; offsetX: number; offsetY: number } | null>(null);
    const surfaceRef = React.useRef<HTMLDivElement | null>(null);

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

    /* ── Frame presentation: the A/B FLIP BUFFER ──────────────────── */
    // The popup NEVER swaps the visible picture to a URL that has not
    // finished loading + decoding. Each incoming frame is preloaded
    // offscreen first; only once its bitmap is ready does the COMMITTED
    // frame (shownFrame) advance — the old picture stays on screen right
    // up to the instant the new one replaces it. A commit may resolve
    // after a newer frame already landed (decode is async); the seq guard
    // keeps only the newest winner. The client keeps the last few frame
    // URLs alive (a revocation ring), so the URL being decoded never
    // vanishes mid-load.
    const [shownFrame, setShownFrame] = React.useState<RemoteFrameView | null>(null);
    /* THE A/B FLIP BUFFER — two PERMANENT <img> layers with STABLE keys
     * ("layerA"/"layerB"); a new frame is written into the BACK layer
     * and the front flips by z-index only. No <img> is ever mounted or
     * unmounted on a frame commit: the old mount/unmount churn re-created
     // DOM nodes at up to ~25 commits/s, and each fresh node's first paint
     // re-rastered the heavy SVG foreignObject — that churn read as
     // "flickering in the DOM like refreshing the DOM not smooth". With
     // the flip buffer the swap is a compositor-only z-index change: at
     // every instant one COMPLETE picture is on screen and the incoming
     // one is already decoded underneath. */
    const [buffer, setBuffer] = React.useState<{a: RemoteFrameView | null; b: RemoteFrameView | null; front: "a" | "b"}>({a: null, b: null, front: "a"});
    const shownSeqRef = React.useRef(0);
    const unmountedRef = React.useRef(false);
    /* rAF COMMIT COALESCING — decoded frames can resolve faster than the
     * compositor paints (a burst of small content-scope frames at 25 fps
     * with a fast link); committing every single one forced a re-render
     * per decode while the visible picture only changes once per paint.
     * The newest decoded frame per animation frame is the only one that
     * commits — intermediate frames are dropped before they ever touch
     * the layout, keeping the DOM mirror smooth under bursts (the
     * "flickering in the DOM like refreshing the DOM" feel). */
    const pendingCommitRef = React.useRef<RemoteFrameView | null>(null);
    const commitRafRef = React.useRef(0);
    const flushCommit = React.useRef(() => {
        commitRafRef.current = 0;
        const next = pendingCommitRef.current;
        pendingCommitRef.current = null;
        if (next === null || unmountedRef.current) return;
        // SEQ GUARD + RESET RE-ANCHOR — `>= shown` accepts the newer
        // frame; a LARGE backward jump (shown - 8+) is the host's ENGINE
        // RESTART (the engine effect re-mounts with seq back at 0 — most
        // visibly on a mid-session host refresh, a flow the relay
        // explicitly supports). The old plain `>=` guard froze the popup
        // on the pre-restart frame forever after that: fresh frames
        // 1,2,3… kept arriving but every one was "below" the stale
        // anchor (~500). The arrivals health-window twin below re-anchors
        // on any backward step for the same reason; the -8 band here
        // still drops the decode-race reorders (those lag by 1-3 seqs
        // only, well inside the band).
        if (
            next.seq >= shownSeqRef.current ||
            shownSeqRef.current - next.seq > 8
        ) {
            shownSeqRef.current = next.seq;
            setShownFrame(next);
            // Advance the flip buffer: the committed frame lands on
            // the BACK layer, then the front flips to it — a
            // z-index-only swap with zero DOM churn.
            setBuffer((prev) => {
                if (prev.front === "a") {
                    return {a: prev.a, b: next, front: "b"};
                }
                return {a: next, b: prev.b, front: "a"};
            });
        }
    }).current;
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
            if (commitRafRef.current !== 0) {
                window.cancelAnimationFrame(commitRafRef.current);
                commitRafRef.current = 0;
            }
        };
    }, []);
    React.useEffect(() => {
        if (!frame) return;
        if (frame.url === shownFrame?.url) return;
        const commit = () => {
            if (unmountedRef.current) return;
            // One commit per frame; SEQ-GUARDED so an older decode never steals the slot
            // (the >8 backward jump is the engine-restart reset — see
            // flushCommit's guard for the full story).
            if (
                pendingCommitRef.current === null ||
                (typeof frame.seq === "number" &&
                    (frame.seq >= (pendingCommitRef.current.seq ?? 0) ||
                        (pendingCommitRef.current.seq ?? 0) - frame.seq > 8))
            ) {
                pendingCommitRef.current = frame;
            }
            if (commitRafRef.current === 0) {
                commitRafRef.current = window.requestAnimationFrame(flushCommit);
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
    }, [frame, shownFrame?.url, flushCommit]);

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

    /* HOST CURSOR — the owner's hand as its OWN always-visible labeled
     * arrow. Painted from the live {kind:"pointer"} presence ops and the
     * frame-carried cx/cy (a between-ops fallback), and NEVER suppressed
     * by THIS guest's own hand: the host's hand and the guest's hand are
     * two different people's pointers, and hiding the host's arrow while
     * the guest moved was exactly "in the guest i don't see the cursors
     * and when to move the mouse". DOM frames only — the SCREEN engine's
     * pixels already carry the owner's REAL cursor, so an overlay arrow
     * would duplicate it ("i see the two mouses moving in the guest").
     * OFF-REGION HIDE: the host omits cx/cy when its pointer leaves the
     * mirrored content region — the guest hides the arrow then (it used
     * to FREEZE at its last in-region position and read as a stuck ghost).
     * DE-JITTER: once a LIVE pointer op has arrived (hostPointer set),
     * the frame-carried cx/cy NEVER repaints the arrow again — the
     * frame's position was captured BEFORE newer ops arrived, and
     * repainting it on every commit yanked the arrow backwards between
     * ops (the "not smooth" feel). The live stream owns the arrow from
     * the first op onward; frame data only covers the cold start (no
     * ops yet — the host paused the stream, a pre-op guest). */
    React.useEffect(() => {
        if (!shownFrame || shownFrame.engine !== "dom") return;
        if (shownFrame.cx == null || shownFrame.cy == null) {
            setHostArrow(null);
            return;
        }
        if (hostPointer) return;
        setHostArrow({x: shownFrame.cx, y: shownFrame.cy});
    }, [shownFrame, hostPointer]);
    /* LIVE HOST POINTER — the tiny {kind:"pointer"} presence ops the host's
     * page streams between frames. The frame-carried cx/cy only refreshes
     * when a frame SHIPS (a visual change), so an idle screen + a moving
     * host mouse used to leave the guest staring at a frozen (or absent)
     * arrow ("in the guest i don't see the cursors and when to move the
     * mouse"). This effect paints the owner's real hand at the ops'
     * cadence — unconditionally, whether or not the guest's own hand is
     * moving (the two arrows are labeled and colored per person, so both
     * can share the surface without reading as one flickering cursor). */
    React.useEffect(() => {
        if (!hostPointer) return;
        if (!shownFrame || shownFrame.engine !== "dom") return;
        if (!hostPointer.inside) {
            setHostArrow(null);
            return;
        }
        // DEDUPED — the host's 800 ms self-heal echo re-posts the SAME
        // resting position; without the dedupe every echo re-armed the
        // idle timer below and the resting arrow never faded (a
        // permanent "second mouse" next to the guest's own — the
        // "i see the two mouses moving in the guest" report).
        setHostArrow((prev) => (prev !== null && prev.x === hostPointer.x && prev.y === hostPointer.y ? prev : {x: hostPointer.x, y: hostPointer.y}));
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
     *  so input always maps into the coordinate space the guest sees.
     *  FIT-SCALE STABILITY: consecutive DOM frames can differ a couple of
     *  px in w/h (scrollbar appearance, rounding) — re-fitting on every
     *  wobble re-scales the whole picture frame-to-frame and reads as
     *  "flickering in the DOM like refreshing the DOM not smooth". A
     *  sub-3% fit-scale change (or ≤16 px width change) keeps the last
     *  scale; only a real resize re-fits. */
    const lastFitScaleRef = React.useRef(0);
    const lastFitWidthRef = React.useRef(0);
    const measure = React.useMemo(() => {
        const fw = shownFrame?.w ?? 0;
        const fh = shownFrame?.h ?? 0;
        const vw = surfaceSize.w;
        const vh = surfaceSize.h;
        let scale = zoom;
        if (!scale && fw > 0 && fh > 0 && vw > 0 && vh > 0) {
            const candidate = Math.min(vw / fw, vh / fh);
            const last = lastFitScaleRef.current;
            const widthStable = last > 0 && Math.abs(fw - lastFitWidthRef.current) <= 16;
            const scaleStable = last > 0 && Math.abs(candidate - last) / last <= 0.03;
            scale = widthStable && scaleStable ? last : candidate;
            if (!(widthStable && scaleStable)) {
                lastFitScaleRef.current = candidate;
                lastFitWidthRef.current = fw;
            }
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
    /* CONGESTION-DRIVEN RASTER — the screen engine's JPEG bytes are the
     * uplink's dominant cost ("the collaboration is very slow also when
     * sharing the other approach"), so the auto resolution steps DOWN
     * the raster ladder alongside the quality tier (one rung per
     * downgrade, never below 640) and climbs back when the link is
     * healthy. A manually picked resolution is passed through untouched. */
    const [autoResOffset, setAutoResOffset] = React.useState(0);
    const autoResOffsetRef = React.useRef(0);
    const resolvedRequest = React.useMemo(
        () => {
            let resolution = resolveStreamResolution(streamModes.resolution, surfaceSize.w || 1280);
            if (streamModes.resolution === "auto" && liveEngine === "screen" && autoResOffset > 0) {
                const rungs = REMOTE_STREAM_RESOLUTIONS.filter((r) => r <= resolution);
                const index = rungs.length - 1 - Math.min(autoResOffset, rungs.length - 1);
                resolution = rungs[Math.max(0, index)] ?? resolution;
            }
            return {
                fps: resolveStreamFps(streamModes.fps, liveEngine),
                resolution,
                quality: streamModes.quality === "auto"
                    ? StepQualityTier(resolveStreamQuality(streamModes.quality, liveEngine), autoTierOffset)
                    : resolveStreamQuality(streamModes.quality, liveEngine),
            };
        },
        [streamModes, liveEngine, surfaceSize.w, autoTierOffset, autoResOffset]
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
                // The raster steps down WITH the tier on the screen engine —
                // one rung per quality downgrade, never below the ladder's
                // floor (640), and it climbs back with the tier below.
                if (liveEngine === "screen" && streamModes.resolution === "auto" && autoResOffsetRef.current < 2) {
                    autoResOffsetRef.current += 1;
                    setAutoResOffset(autoResOffsetRef.current);
                }
            } else if (
                verdict === "healthy" &&
                autoTierOffsetRef.current > 0 &&
                now - lastAutoDowngradeAtRef.current > 15_000 &&
                now - lastAutoUpgradeAtRef.current > 10_000
            ) {
                autoTierOffsetRef.current -= 1;
                lastAutoUpgradeAtRef.current = now;
                setAutoTierOffset(autoTierOffsetRef.current);
                // The raster climbs back with the tier — fully healthy
                // again (offset 0) restores the popup-sized baseline.
                if (autoTierOffsetRef.current === 0 && autoResOffsetRef.current !== 0) {
                    autoResOffsetRef.current = 0;
                    setAutoResOffset(0);
                }
            }
        }, 2_000);
        return () => window.clearInterval(timer);
    }, [status, streamModes.quality, streamModes.fps, streamModes.resolution, liveEngine]);

    // Leaving the auto tier resets the ladder to the baseline.
    React.useEffect(() => {
        if (streamModes.quality === "auto") return;
        if (autoTierOffsetRef.current !== 0) {
            autoTierOffsetRef.current = 0;
            setAutoTierOffset(0);
        }
        if (autoResOffsetRef.current !== 0) {
            autoResOffsetRef.current = 0;
            setAutoResOffset(0);
        }
    }, [streamModes.quality, streamModes.resolution]);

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
     * the host flags non-standard window chrome (docked DevTools). */
    const [audioActive, setAudioActive] = React.useState(false);
    const [audioUnsupported, setAudioUnsupported] = React.useState(false);
    const [audioMuted, setAudioMuted] = React.useState(false);
    const [audioVolume, setAudioVolume] = React.useState(1);
    // AUTOPLAY-BLOCKED STATE — the initial play() rejection sets this; the
    // "Tap to enable audio" affordance + the mute/volume gestures retry.
    const [audioBlocked, setAudioBlocked] = React.useState(false);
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
                // PACKET-LOSS CONCEALMENT - a gap used to drop the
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
                // AUTOPLAY-BLOCKED RECOVERY — a rejected play() now SETS the
                // blocked state (it used to be swallowed with no recovery):
                // the surface renders a small "Tap to enable audio"
                // affordance, and any later user gesture on the mute/volume
                // controls retries play() (see the audioBlocked effect and
                // retryAudioPlayback below).
                void el.play().then(() => {
                    setAudioBlocked(false);
                }).catch(() => {
                    setAudioBlocked(true);
                });
            } catch {
                /* play() refused — the affordance + the controls cover it */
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
            // A LARGE backward jump (>8) is the host's ENGINE RESTART
            // (audioSeq resets with the recorder): accept it and let
            // ShouldFlush/NextExpectedSeq re-anchor — the old plain `seq <
            // expected` return muted the audio forever after a host
            // refresh (every fresh chunk 1,2,3… was "below" the stale
            // anchor).
            if (expected !== null && seq < expected && expected - seq <= 8) return;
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
    // later re-creation honest about the current choice). BOTH are user
    // gestures on the audio controls, so a blocked play() retries here
    // too (the browser honors play() inside a user-activation window).
    React.useEffect(() => {
        audioMutedRef.current = audioMuted;
        const el = audioElRef.current;
        if (!el) return;
        el.muted = audioMuted;
        el.volume = audioVolume;
        if (audioBlocked) {
            void el.play().then(() => {
                setAudioBlocked(false);
            }).catch(() => {
                /* still blocked — the tap affordance stays up */
            });
        }
    }, [audioMuted, audioVolume, audioBlocked]);

    /** The "Tap to enable audio" affordance's click — one explicit user
     *  gesture that retries the blocked playback (screen audio and the
     *  spatial voice players together). */
    const retryAudioPlayback = React.useCallback(() => {
        const el = audioElRef.current;
        if (el) {
            void el.play().then(() => {
                setAudioBlocked(false);
            }).catch(() => {
                /* still blocked — the affordance stays up */
            });
        }
        // The spatial voice players retry too (they carry their own
        // blocked state; a blocked element there is silent the same way).
        voiceMixerRef.current?.retryAll();
    }, []);

    /* ── Input mapping: popup-space → frame-space → the host ──────── */

    const lastPointerSent = React.useRef<{ x: number; y: number; at: number }>({x: -1, y: -1, at: 0});
    /* The timestamp of the guest's last LOCAL hand movement (see
     * onSurfacePointerMove) + the two cursors below it. */
    /* ── THE TWO-CURSOR MODEL ("i see the two mouses moving in the
     * guest" + "in the guest i don't see the cursors and when to move
     * the mouse", both fixed at once) ──────────────────────────── */
    /* HOST ARROW — the owner's hand, always visible while the host
     * pointer is inside the mirrored region. DOM engine only (the
     * screen engine's pixels already carry the real cursor). */
    const [hostArrow, setHostArrow] = React.useState<{x: number; y: number} | null>(null);
    /* LOCAL HAND — this guest's own pointer while it moves over the
     * surface (client-side prediction; read-only and pan-tool moves
     * included — it is the guest's own visual feedback and never sends
     * anything). Hidden after ~800 ms of stillness so a resting hand
     * never leaves a frozen second cursor. */
    const [localArrow, setLocalArrow] = React.useState<{x: number; y: number} | null>(null);
    /* The guest's OWN identity (settings overrides first, the generated
     * identity otherwise) — the LOCAL hand marker while THIS guest's hand
     * moves carries THEIR color + "You"; the HOST arrow carries the
     * hostUser's color + name. Each cursor honestly says who it is. The
     *  id rides the whiteboard stroke ids and the review author. */
    const ownIdentity = React.useMemo(() => {
        try {
            const identity = loadCollabIdentity();
            const settings = loadCollabSettings();
            return {id: identity.id, color: settings.cursorColor || identity.color, name: settings.displayName || identity.name};
        } catch {
            return {id: "guest", color: "#0ea5e9", name: "You"};
        }
    }, []);
    /* The cursors' paint identities — each arrow is honestly labeled
     * with WHO it is: the owner's (hostUser's color + name) and this
     * guest's own (their settings/identity color + "You"). */
    const hostArrowColor = hostUser?.color ?? "#0f172a";
    const hostArrowLabel = hostUser?.name ?? "Host";

    /* LOCAL-HAND LIFETIME — the prediction marker hides once the hand
     * rests (~800 ms on both engines): a lingering frozen local cursor
     * next to the host's real one reads as a stuck "second mouse"
     * ("i see the two mouses moving in the guest") on either engine. */
    React.useEffect(() => {
        if (!localArrow) return;
        const t = window.setTimeout(() => setLocalArrow(null), 800);
        return () => window.clearTimeout(t);
    }, [localArrow]);

    /* HOST-ARROW LIFETIME — the owner's arrow obeys the SAME idle rule
     * as the guest's own marker: a host who rests the mouse keeps a
     * labeled arrow on every guest's popup forever (the host's 800 ms
     * self-heal echo kept it alive), which read as a permanent second
     * cursor ("i see the two mouses moving in the guest"). The deduped
     * pointer effect above stops re-arming this timer on an unchanged
     * heal echo, so the arrow fades ~800 ms after the host's hand
     * actually stops, and reappears the moment it moves again. */
    React.useEffect(() => {
        if (!hostArrow) return;
        const t = window.setTimeout(() => setHostArrow(null), 800);
        return () => window.clearTimeout(t);
    }, [hostArrow]);

    /* ── FOLLOW MODE — the popup's viewport tracks the HOST's live cursor
     *
     * While ON (and zoomed in — fit has no pan), the pan continuously
     * eases so the host's hand stays visible (centered when it nears an
     * edge; the pure math lives in lib/follow-mode.ts). When the host
     * pointer hides (inside=false) the last position HOLDS. A manual pan
     * drag or the Fit button disables it (it must never fight the user).
     * The rAF loop reads the LATEST pan through setPan(prev => …) and the
     * geometry through refs, so the loop itself only restarts when the
     * zoom/surface/frame geometry truly changes. */
    const [followHost, setFollowHost] = React.useState(false);
    const followHostPointerRef = React.useRef<RemoteDisplayGuestProps["hostPointer"]>(null);
    React.useEffect(() => {
        followHostPointerRef.current = hostPointer;
    }, [hostPointer]);
    const followGeometryRef = React.useRef({scale: 1, surfaceW: 0, surfaceH: 0, frameW: 0, frameH: 0, zoom: 0});
    followGeometryRef.current = {scale: measure.scale, surfaceW: surfaceSize.w, surfaceH: surfaceSize.h, frameW: shownFrame?.w ?? 0, frameH: shownFrame?.h ?? 0, zoom};
    React.useEffect(() => {
        if (!followHost || zoom === 0) return;
        let raf = 0;
        let lastAt = performance.now();
        const tick = () => {
            const now = performance.now();
            const dt = now - lastAt;
            lastAt = now;
            const pointer = followHostPointerRef.current;
            const geo = followGeometryRef.current;
            // The host pointer HIDING holds the last position (nothing to
            // track — the pan simply stops moving).
            if (pointer && pointer.inside && geo.frameW > 0 && geo.frameH > 0 && geo.surfaceW > 0 && geo.surfaceH > 0) {
                setPan((prev) => {
                    const next = ComputeFollowPan({
                        cursorX: pointer.x,
                        cursorY: pointer.y,
                        frameW: geo.frameW,
                        frameH: geo.frameH,
                        surfaceW: geo.surfaceW,
                        surfaceH: geo.surfaceH,
                        viewport: {scale: geo.scale, panX: prev.x, panY: prev.y},
                        dtMs: dt,
                    });
                    return next.panX === prev.x && next.panY === prev.y ? prev : {x: next.panX, y: next.panY};
                });
            }
            raf = requestAnimationFrame(tick);
        };
        raf = requestAnimationFrame(tick);
        return () => cancelAnimationFrame(raf);
    }, [followHost, zoom, measure.scale, surfaceSize.w, surfaceSize.h, shownFrame?.w, shownFrame?.h]);

    /* ── VOICE CHAT (this guest's microphone + everyone's spatial playback)
     *
     * The mic toggle captures getUserMedia (echo cancellation + noise
     * suppression), records Opus at 24 kbps in ~500 ms timeslices, and
     * every chunk ships sealed through the transport's voice channel.
     * An AnalyserNode drives the little level meter; a denied permission
     * shows the honest inline note instead of dead controls. Inbound
     * chunks from every OTHER participant play through a per-sender
     * SPATIAL mixer (HRTF PannerNodes positioned by each sender's LIVE
     * cursor — you hear where their hand is). */
    const [voiceOn, setVoiceOn] = React.useState(false);
    const [voiceLevel, setVoiceLevel] = React.useState(0);
    const [voiceError, setVoiceError] = React.useState<string | null>(null);
    const voiceMixerRef = React.useRef<SpatialVoiceMixer | null>(null);
    const voiceRecorderRef = React.useRef<MediaRecorder | null>(null);
    const voiceStreamRef = React.useRef<MediaStream | null>(null);
    const voiceAudioCtxRef = React.useRef<AudioContext | null>(null);
    const voiceAnalyserRef = React.useRef<AnalyserNode | null>(null);
    const voiceSeqRef = React.useRef(0);
    const voiceLevelRafRef = React.useRef(0);
    const voiceLevelLastPushRef = React.useRef(0);
    /** The lazily-created per-sender spatial mixer (shared by the inbound
     *  voice sink, the cursor-position effects and the tap-to-enable
     *  retry). */
    const getVoiceMixer = React.useCallback(() => {
        if (voiceMixerRef.current === null) voiceMixerRef.current = new SpatialVoiceMixer();
        return voiceMixerRef.current;
    }, []);
    /** Toggle the microphone: ON captures + records, OFF stops the
     *  recorder, the tracks and the level meter. */
    const toggleVoice = React.useCallback(async () => {
        if (voiceOn) {
            // OFF — stop the recorder, the tracks and the meter loop.
            setVoiceOn(false);
            setVoiceLevel(0);
            cancelAnimationFrame(voiceLevelRafRef.current);
            try {
                const recorder = voiceRecorderRef.current;
                if (recorder && recorder.state !== "inactive") recorder.stop();
            } catch {
                /* already stopped */
            }
            voiceRecorderRef.current = null;
            try {
                voiceStreamRef.current?.getTracks().forEach((track) => track.stop());
            } catch {
                /* already stopped */
            }
            voiceStreamRef.current = null;
            voiceAnalyserRef.current = null;
            try {
                void voiceAudioCtxRef.current?.close();
            } catch {
                /* already closed */
            }
            voiceAudioCtxRef.current = null;
            return;
        }
        setVoiceError(null);
        if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
            setVoiceError("Voice is unavailable — this browser exposes no microphone API here.");
            return;
        }
        try {
            const stream = await navigator.mediaDevices.getUserMedia({audio: {echoCancellation: true, noiseSuppression: true}});
            voiceStreamRef.current = stream;
            // The level meter — one small AudioContext + analyser over the
            // live mic track (never routed to the speakers: no echo).
            try {
                const ctx = new AudioContext();
                const source = ctx.createMediaStreamSource(stream);
                const analyser = ctx.createAnalyser();
                analyser.fftSize = 512;
                source.connect(analyser);
                voiceAudioCtxRef.current = ctx;
                voiceAnalyserRef.current = analyser;
                const samples = new Uint8Array(analyser.fftSize);
                const meter = () => {
                    const node = voiceAnalyserRef.current;
                    if (!node) return;
                    node.getByteTimeDomainData(samples);
                    let sum = 0;
                    for (const s of samples) sum += (s - 128) * (s - 128);
                    const rms = Math.sqrt(sum / samples.length) / 128;
                    // Throttled state pushes — the meter is visual sugar.
                    const now = performance.now();
                    if (now - voiceLevelLastPushRef.current > 120) {
                        voiceLevelLastPushRef.current = now;
                        setVoiceLevel(Math.min(1, rms * 3));
                    }
                    voiceLevelRafRef.current = requestAnimationFrame(meter);
                };
                voiceLevelRafRef.current = requestAnimationFrame(meter);
            } catch {
                /* no meter — the voice itself still ships */
            }
            // The recorder — Opus-in-WebM at 24 kbps, ~500 ms timeslices.
            const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus"];
            const mimeType = candidates.find((c) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(c)) ?? "";
            let recorder: MediaRecorder;
            try {
                recorder = mimeType ? new MediaRecorder(stream, {mimeType, audioBitsPerSecond: 24_000}) : new MediaRecorder(stream);
            } catch {
                setVoiceError("Voice is unavailable — this browser cannot record audio.");
                stream.getTracks().forEach((track) => track.stop());
                voiceStreamRef.current = null;
                return;
            }
            voiceRecorderRef.current = recorder;
            recorder.ondataavailable = (ev: BlobEvent) => {
                if (!ev.data || ev.data.size === 0) return;
                // Blob → base64 (chunked btoa — a chunked spread would blow
                // the argument limit), then the transport seals + ships it.
                void ev.data.arrayBuffer().then((buffer) => {
                    const bytes = new Uint8Array(buffer);
                    let binary = "";
                    const CHUNK = 0x8000;
                    for (let i = 0; i < bytes.length; i += CHUNK) {
                        binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
                    }
                    voiceSeqRef.current += 1;
                    onSendVoiceChunk(recorder.mimeType || mimeType || "audio/webm", voiceSeqRef.current, btoa(binary));
                });
            };
            recorder.start(500);
            setVoiceOn(true);
        } catch (err) {
            // HONEST DENIAL — permission refused or no device: say so, never
            // a silently dead toggle.
            const name = (err as {name?: string})?.name ?? "";
            setVoiceError(name === "NotAllowedError" || name === "SecurityError"
                ? "Microphone permission was denied — allow it in the browser's site settings to use voice."
                : "No microphone is available on this device.");
        }
    }, [voiceOn, onSendVoiceChunk]);
    // Voice teardown on unmount — the recorder, the tracks and the mixer.
    React.useEffect(() => {
        return () => {
            cancelAnimationFrame(voiceLevelRafRef.current);
            try {
                const recorder = voiceRecorderRef.current;
                if (recorder && recorder.state !== "inactive") recorder.stop();
            } catch {
                /* already stopped */
            }
            try {
                voiceStreamRef.current?.getTracks().forEach((track) => track.stop());
            } catch {
                /* already stopped */
            }
            // The level meter's AudioContext closes too — an unmount with the mic on leaked it.
            try {
                void voiceAudioCtxRef.current?.close();
            } catch {
                /* already closed */
            }
            voiceMixerRef.current?.closeAll();
            voiceMixerRef.current = null;
        };
    }, []);

    /* ── THE SHARED WHITEBOARD — a collaborative drawing layer over the
     *
     * The toggle overlays a transparent canvas ABOVE the frame surface
     * (pointer events captured — drawing never reaches the host input
     * path). Strokes carry FRAME coordinates, so they stay anchored to
     * the content at any zoom/pan (the canvas lives inside the same
     * transformed container the picture does). Finished strokes ship as
     * board presence ops; inbound ops from every OTHER participant
     * render on the same canvas (the sender's color when a stroke
     * arrives without one). Undo removes this guest's LAST stroke;
     * Clear asks a two-step confirm (it clears for EVERYONE). */
    const [whiteboardOn, setWhiteboardOn] = React.useState(false);
    const [boardStrokes, setBoardStrokes] = React.useState<BoardStroke[]>([]);
    const [boardDraft, setBoardDraft] = React.useState<Array<[number, number]> | null>(null);
    const [boardColor, setBoardColor] = React.useState("#ef4444");
    const [boardWidth, setBoardWidth] = React.useState(4);
    const [boardClearArmed, setBoardClearArmed] = React.useState(false);
    const boardCanvasRef = React.useRef<HTMLCanvasElement | null>(null);
    const boardSeqRef = React.useRef(0);
    const boardPointerIdRef = React.useRef<number | null>(null);
    /** The preset pen colors — compact swatches, no picker dependency. */
    const BOARD_COLORS = ["#ef4444", "#f59e0b", "#10b981", "#3b82f6", "#8b5cf6", "#0f172a"];
    /** Render the whole board (every committed stroke + the live draft)
     *  onto the overlay canvas — FRAME-space drawing, so the CSS scale
     *  of the container does the anchoring. */
    React.useEffect(() => {
        const canvas = boardCanvasRef.current;
        if (!canvas || !whiteboardOn) return;
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        const w = shownFrame?.w ?? canvas.width;
        const h = shownFrame?.h ?? canvas.height;
        if (canvas.width !== w || canvas.height !== h) {
            canvas.width = Math.max(1, w);
            canvas.height = Math.max(1, h);
        }
        ctx.clearRect(0, 0, canvas.width, canvas.height);
        const paintStroke = (stroke: {color: string; width: number; points: Array<[number, number]>}) => {
            if (stroke.points.length === 0) return;
            ctx.strokeStyle = stroke.color;
            ctx.lineWidth = stroke.width;
            ctx.lineJoin = "round";
            ctx.lineCap = "round";
            ctx.beginPath();
            ctx.moveTo(stroke.points[0][0], stroke.points[0][1]);
            if (stroke.points.length === 1) {
                // A single-point tap renders a dot.
                ctx.lineTo(stroke.points[0][0] + 0.01, stroke.points[0][1] + 0.01);
            } else {
                for (let i = 1; i < stroke.points.length; i++) ctx.lineTo(stroke.points[i][0], stroke.points[i][1]);
            }
            ctx.stroke();
        };
        for (const stroke of boardStrokes) paintStroke(stroke);
        if (boardDraft && boardDraft.length > 0) paintStroke({color: boardColor, width: boardWidth, points: boardDraft});
    }, [whiteboardOn, boardStrokes, boardDraft, boardColor, boardWidth, shownFrame?.w, shownFrame?.h]);
    /** Commit the finished draft as a stroke op: apply locally (the relay
     *  never echoes the sender back) and ship to everyone. */
    const commitBoardStroke = React.useCallback((points: Array<[number, number]>) => {
        if (points.length === 0) return;
        boardSeqRef.current += 1;
        const op: BoardOp = {kind: "board", op: "stroke", id: MakeStrokeId(ownIdentity.id, boardSeqRef.current), color: boardColor, width: boardWidth, points: points.slice(0, BOARD_MAX_POINTS)};
        setBoardStrokes((prev) => ApplyBoardOp(prev, op, ownIdentity.id));
        onSendBoardOp(op);
    }, [boardColor, boardWidth, onSendBoardOp, ownIdentity.id]);
    /** The overlay's pointer handlers — drawing in FRAME space. */
    const onBoardPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (!whiteboardOn) return;
        e.preventDefault();
        boardPointerIdRef.current = e.pointerId;
        (e.currentTarget as HTMLCanvasElement).setPointerCapture(e.pointerId);
        const p = framePointAt(e.clientX, e.clientY);
        setBoardDraft([[p.x, p.y]]);
    };
    const onBoardPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (!whiteboardOn || boardPointerIdRef.current !== e.pointerId) return;
        e.preventDefault();
        const p = framePointAt(e.clientX, e.clientY);
        setBoardDraft((prev) => {
            if (prev === null) return [[p.x, p.y]] as Array<[number, number]>;
            const last = prev[prev.length - 1];
            // Point spacing — a sub-2px jitter adds nothing but points.
            if (last && Math.abs(p.x - last[0]) < 2 && Math.abs(p.y - last[1]) < 2) return prev;
            const next = [...prev, [p.x, p.y] as [number, number]];
            return next.length > BOARD_MAX_POINTS ? next.slice(next.length - BOARD_MAX_POINTS) : next;
        });
    };
    const onBoardPointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (boardPointerIdRef.current !== e.pointerId) return;
        boardPointerIdRef.current = null;
        try {
            (e.currentTarget as HTMLCanvasElement).releasePointerCapture(e.pointerId);
        } catch {
            /* already released */
        }
        setBoardDraft((prev) => {
            if (prev !== null) commitBoardStroke(prev);
            return null;
        });
    };
    /** Undo — removes THIS guest's last stroke (the id-prefix rule). */
    const undoBoardStroke = React.useCallback(() => {
        const op: BoardOp = {kind: "board", op: "undo", id: ""};
        setBoardStrokes((prev) => ApplyBoardOp(prev, op, ownIdentity.id));
        onSendBoardOp(op);
    }, [onSendBoardOp, ownIdentity.id]);
    /** Clear — the two-step confirm exists because it clears for EVERYONE. */
    const clearBoard = React.useCallback(() => {
        if (!boardClearArmed) {
            setBoardClearArmed(true);
            window.setTimeout(() => setBoardClearArmed(false), 2_500);
            return;
        }
        setBoardClearArmed(false);
        const op: BoardOp = {kind: "board", op: "clear", id: ""};
        setBoardStrokes([]);
        onSendBoardOp(op);
    }, [boardClearArmed, onSendBoardOp]);

    /* ── THE SHARED TERMINAL PANE — the host's streamed shell ─────── */
    const [termPaneOpen, setTermPaneOpen] = React.useState(false);
    const [termShared, setTermShared] = React.useState(false);
    const [termText, setTermText] = React.useState("");
    const [termInput, setTermInput] = React.useState("");
    const termScrollRef = React.useRef<HTMLDivElement | null>(null);
    /** The pane's scrollback cap — the tail is the useful part. */
    const TERM_TEXT_MAX_CHARS = 32_000;
    /** Auto-scroll to the newest output line (the classic terminal feel). */
    React.useEffect(() => {
        const el = termScrollRef.current;
        if (el) el.scrollTop = el.scrollHeight;
    }, [termText]);
    /** One input line + Enter ships to the host's shared session stdin. */
    const submitTermInput = () => {
        const line = termInput;
        if (!line.trim()) return;
        setTermInput("");
        onSendTermInput(`${line}\n`);
    };

    /* ── THE REVIEWS PANEL — PR-style async threads over the mirror ── */
    const [reviewsOpen, setReviewsOpen] = React.useState(false);
    const [reviewComments, setReviewComments] = React.useState<ReviewComment[]>([]);
    const [reviewFile, setReviewFile] = React.useState("");
    const [reviewLine, setReviewLine] = React.useState("");
    const [reviewBody, setReviewBody] = React.useState("");
    const [reviewReplyDraft, setReviewReplyDraft] = React.useState<Record<string, string>>({});
    /** Opening the panel asks the HOST for the current thread list (the
     *  host answers with a snapshot every participant applies). */
    React.useEffect(() => {
        if (reviewsOpen) onSendReviewOp({action: "list"});
    }, [reviewsOpen, onSendReviewOp]);
    /** This guest's author identity (their id/color/name on threads). */
    const ownReviewAuthor = React.useMemo(() => ({id: ownIdentity.id, name: ownIdentity.name, color: ownIdentity.color}), [ownIdentity]);
    /** Add a new thread (file + line + body — kept simple on purpose). */
    const submitReviewAdd = () => {
        const file = reviewFile.trim();
        const lineParsed = Number.parseInt(reviewLine, 10);
        const body = reviewBody.trim();
        if (!file || !body || !Number.isFinite(lineParsed) || lineParsed < 1) return;
        setReviewFile("");
        setReviewLine("");
        setReviewBody("");
        const comment: ReviewComment = {id: `${ownIdentity.id}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`, file, line: lineParsed, body, author: ownReviewAuthor, at: Date.now(), resolved: false, replies: []};
        setReviewComments((prev) => ApplyReviewAction(prev, {kind: "review", action: "add", user: ownReviewAuthor, comment}));
        onSendReviewOp({action: "add", comment});
    };
    /** Reply to one thread. */
    const submitReviewReply = (commentId: string) => {
        const body = (reviewReplyDraft[commentId] ?? "").trim();
        if (!body) return;
        setReviewReplyDraft((prev) => ({...prev, [commentId]: ""}));
        const reply = {id: `${ownIdentity.id}-${Date.now()}-${Math.floor(Math.random() * 1e6)}`, author: ownReviewAuthor, body, at: Date.now()};
        setReviewComments((prev) => ApplyReviewAction(prev, {kind: "review", action: "reply", user: ownReviewAuthor, id: commentId, reply}));
        onSendReviewOp({action: "reply", id: commentId, reply});
    };
    /** Flip one thread's resolved flag. */
    const toggleReviewResolved = (comment: ReviewComment) => {
        setReviewComments((prev) => ApplyReviewAction(prev, {kind: "review", action: "resolve", user: ownReviewAuthor, id: comment.id, resolved: !comment.resolved}));
        onSendReviewOp({action: "resolve", id: comment.id, resolved: !comment.resolved});
    };

    /* ── THE INBOUND SINKS — one assignment, every high-frequency channel
     *
     * The join page's transport callbacks invoke these handlers (board
     * ops, review actions, voice chunks, terminal output); the popup
     * assigns them once on mount so a chunk never re-renders the page. */
    React.useEffect(() => {
        // A local handle on the ref's object: the cleanup must clear THE
        // SAME object even if the ref's .current were swapped by a later
        // render (the exhaustive-deps ref-mutation rule).
        const sinks = guestSinksRef.current;
        sinks.board = (op, user) => {
            // Defense in depth: re-validate with the shared pure parser,
            // then apply with the SENDER's identity (undo scoping) — a
            // stroke without a color paints in the sender's color.
            const parsed = ParseBoardOp(op);
            if (!parsed) return;
            const normalized = parsed.op === "stroke" && parsed.color.length === 0 ? {...parsed, color: user.color} : parsed;
            setBoardStrokes((prev) => ApplyBoardOp(prev, normalized, user.id));
        };
        sinks.review = (action) => {
            setReviewComments((prev) => ApplyReviewAction(prev, action));
        };
        sinks.voice = (user, _mime, seq, data) => {
            void _mime;
            getVoiceMixer().append(user.id, seq, data);
        };
        // A departed participant's voice player dies with their leave
        // (the join page invokes this from its roster merge).
        sinks.peerLeave = (userId) => {
            voiceMixerRef.current?.drop(userId);
        };
        sinks.term = (_user, chunk) => {
            if (chunk.kind === "end") {
                setTermShared(false);
                return;
            }
            setTermShared(true);
            if (chunk.text.length > 0) {
                // Strip ANSI the same way the app's terminal surfaces do
                // (lib/term-text) — the pane renders plain text.
                const plain = stripAnsiCodes(chunk.text);
                setTermText((prev) => {
                    const next = prev + plain;
                    return next.length > TERM_TEXT_MAX_CHARS ? next.slice(next.length - TERM_TEXT_MAX_CHARS) : next;
                });
            }
        };
        return () => {
            sinks.board = undefined;
            sinks.review = undefined;
            sinks.voice = undefined;
            sinks.term = undefined;
            sinks.peerLeave = undefined;
        };
    }, [guestSinksRef, getVoiceMixer]);

    /* SPATIAL POSITIONS — every sender's panner follows their LIVE cursor:
     * the host's from the hostPointer stream, other guests' from the
     * multi-cursor map (both are frame coordinates; the mixer maps them
     * onto the HRTF panner axes). */
    React.useEffect(() => {
        const hostId = hostUser?.id ?? "__host__";
        if (hostPointer && hostPointer.inside && shownFrame) {
            getVoiceMixer().position(hostId, hostPointer.x, hostPointer.y, shownFrame.w, shownFrame.h);
        }
        // shownFrame itself is DELIBERATELY narrowed to its w/h: the panner
        // must re-position on pointer moves and dim changes, not on every
        // unrelated frame commit (a fresh picture at the same size never
        // moves anyone's audio stage).
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [hostPointer, hostUser?.id, shownFrame?.w, shownFrame?.h, getVoiceMixer]);
    React.useEffect(() => {
        if (!shownFrame) return;
        const mixer = voiceMixerRef.current;
        if (!mixer) return;
        for (const p of guestPointers) {
            mixer.position(p.id, p.x, p.y, shownFrame.w, shownFrame.h);
        }
        // Same deliberate w/h narrowing as the host-position effect above.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [guestPointers, shownFrame?.w, shownFrame?.h]);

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
        // MULTI-CURSOR PRESENCE — this guest's own hand broadcasts to the
        // whole room on EVERY move over the surface (read-only and pan
        // included: it is presence, never input; the client throttles at
        // 50 ms). The own arrow paints locally from the same point below.
        {
            const pPresence = framePointAt(e.clientX, e.clientY);
            onSendGuestPointer(pPresence.x, pPresence.y, true);
        }
        const drag = dragRef.current;
        if (drag && drag.pointerId === e.pointerId) {
            const surface = surfaceRef.current;
            if (!surface) return;
            const rect = surface.getBoundingClientRect();
            // A MANUAL pan drag disables FOLLOW — follow must never fight
            // the user's own hand (the toggle flips off and free panning
            // returns; a later toggle re-engages it).
            if (followHost) setFollowHost(false);
            setPan({
                x: e.clientX - rect.left - drag.offsetX,
                y: e.clientY - rect.top - drag.offsetY,
            });
            return;
        }
        /* The LOCAL-HAND marker renders for EVERY watcher — read-only
         * and pan-tool moves included ("in the mirror when screen sharing
         * i can see but when i move the mouse, i don't see it"): it is
         * the guest's OWN hand feedback and never sends anything; the
         * input paths below keep their read-only/pan guards. Without
         * this, a read-only room's guest moved a perfectly invisible
         * pointer over the video. */
        if (tool === INTERACT_TOOL || readonlyRoom) {
            const pMove = framePointAt(e.clientX, e.clientY);
            setLocalArrow({x: pMove.x, y: pMove.y});
        }
        if (readonlyRoom || tool !== INTERACT_TOOL) return;
        const p = framePointAt(e.clientX, e.clientY);
        /* LOCAL-HAND PREDICTION — the guest's OS pointer is HIDDEN over
         * the frame (cursor-none below), so the labeled local marker IS
         * this guest's mouse. The HOST's own labeled arrow is a separate,
         * always-visible element — two people, two pointers, both
         * visible while both move (no more one-shared-arrow identity
         * flips). */
        setLocalArrow({x: p.x, y: p.y});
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

    /** The hand LEFT the surface — broadcast the pointer-presence hide
     *  op (every other participant's arrow for THIS guest disappears)
     *  and clear the local prediction marker at once.
     *  A REMOTE DRAG in flight is ALSO closed here: the local drag paths
     *  all set pointer capture, but the remote-drag path does not — a
     *  mouse drag that crosses the popup border gets pointerleave (not
     *  pointerup), and without this close the host's injected drag (a
     *  slider thumb, a tab reorder) stayed pressed forever and the next
     *  hover RESUMED the stale drag session. The pointer-leave position
     *  is the last known frame point; the release lands there. */
    const onSurfacePointerLeave = () => {
        const remote = remoteDragRef.current;
        if (remote) {
            remoteDragRef.current = null;
            // The last known arrow position (frame coordinates) is the
            // best release point — the pointer is already outside the
            // surface, so there is no fresh event coordinate to map.
            const p = localArrow ? {x: localArrow.x, y: localArrow.y} : framePointAt(0, 0);
            onSendInput({type: "dragend", x: p.x, y: p.y, button: remote.button});
        }
        onSendGuestPointer(0, 0, false);
        setLocalArrow(null);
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
                            ? "border-icon-info/40 bg-icon-info/10 text-icon-info dark:text-icon-info"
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
                {/* CURSOR-APPROXIMATE BADGE (residual) — the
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
                    <span className="shrink-0 animate-pulse rounded-full border border-icon-info/40 bg-icon-info/10 px-1.5 py-0.5 text-[10px] font-medium text-icon-info dark:text-icon-info">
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
                                    tool === INTERACT_TOOL ? "bg-icon-info/15 text-icon-info dark:text-icon-info" : "text-muted-foreground hover:bg-muted"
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
                                    // FIT IS A MANUAL VIEWPORT MOVE — follow mode
                                    // must never fight it (the same rule as a
                                    // manual pan drag).
                                    if (followHost) setFollowHost(false);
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
                        {/* View — the viewport controls: FOLLOW MODE (the pan
                            tracks the host's live cursor) + the MIRROR-SCOPE
                            request radios (the host applies honored requests
                            live; the badge in the title bar shows which
                            scope the frames actually carry). */}
                        <Popover>
                            <PopoverTrigger asChild>
                                <button
                                    type="button"
                                    className="inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[10px] font-medium text-muted-foreground hover:bg-muted"
                                    aria-pressed={followHost}
                                    aria-label="Open the view menu"
                                    title={`View — follow the host's cursor and request the mirror scope${followHost ? " (following)" : ""}`}
                                >
                                    <LocateFixed className="size-3" aria-hidden="true"/>
                                    View
                                </button>
                            </PopoverTrigger>
                            <PopoverContent align="start" className="w-64 p-3 text-xs">
                                <p className="text-[11px] font-semibold">
                                    View
                                </p>
                                <label className="mt-2 flex cursor-pointer items-start gap-2 rounded-md border bg-muted/30 p-2">
                                    <input
                                        type="checkbox"
                                        className="mt-0.5 size-3.5 accent-icon-info"
                                        checked={followHost}
                                        onChange={(e) => setFollowHost(e.target.checked)}
                                    />
                                    <span className="min-w-0">
                                        <span className="block text-[11px] font-medium">Follow host</span>
                                        <span className="block text-[10px] leading-relaxed text-muted-foreground">
                                            The viewport pans so the host&rsquo;s live cursor stays visible (centered near the
                                            edge, eased). Zooming stays yours; panning manually turns this off.
                                        </span>
                                    </span>
                                </label>
                                <div className="mt-2 grid gap-1">
                                    <span className="text-[10px] font-medium text-muted-foreground">
                                        Mirror scope <span className="font-normal">(ask the host — applied when their settings allow)</span>
                                    </span>
                                    <div className="grid grid-cols-1 gap-1">
                                        <button
                                            type="button"
                                            role="radio"
                                            aria-checked={shownFrame?.scope === "content"}
                                            className={cn(
                                                "h-6 rounded-md border text-left px-2 text-[10px] font-medium",
                                                shownFrame?.scope === "content"
                                                    ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                                    : "text-muted-foreground hover:bg-muted"
                                            )}
                                            title="The workspace content only — clean, themeless HTML (smaller, sharper frames)"
                                            onClick={() => onSendScopeRequest("content")}
                                        >
                                            Workspace content (plain)
                                        </button>
                                        <button
                                            type="button"
                                            role="radio"
                                            aria-checked={shownFrame?.scope === "app"}
                                            className={cn(
                                                "h-6 rounded-md border text-left px-2 text-[10px] font-medium",
                                                shownFrame?.scope === "app"
                                                    ? "border-orange-500/50 bg-orange-500/10 text-orange-600 dark:text-orange-400"
                                                    : "text-muted-foreground hover:bg-muted"
                                            )}
                                            title="The whole app — the full remote-desktop mirror with the host's theme"
                                            onClick={() => onSendScopeRequest("app")}
                                        >
                                            Whole app (themed)
                                        </button>
                                    </div>
                                    <p className="text-[10px] leading-relaxed text-muted-foreground">
                                        The host&rsquo;s settings gate guest requests; the badge above the picture shows
                                        the scope you are actually watching.
                                    </p>
                                </div>
                            </PopoverContent>
                        </Popover>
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
                                                            ? "border-icon-info/50 bg-icon-info/10 text-icon-info dark:text-icon-info"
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
                                                            ? "border-icon-info/50 bg-icon-info/10 text-icon-info dark:text-icon-info"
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
                        {/* WHITEBOARD — the shared drawing layer. The toggle
                            overlays a canvas ABOVE the picture (pointer
                            events captured); the compact pen controls sit
                            beside it while it is on. */}
                        <button
                            type="button"
                            aria-pressed={whiteboardOn}
                            className={cn(
                                "inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[10px] font-medium",
                                whiteboardOn ? "border-rose-500/50 bg-rose-500/10 text-rose-600 dark:text-rose-400" : "text-muted-foreground hover:bg-muted"
                            )}
                            onClick={() => setWhiteboardOn((w) => !w)}
                            title={whiteboardOn ? "Whiteboard — turn the shared drawing layer off" : "Whiteboard — draw over the picture with everyone (strokes stay anchored to the content)"}
                        >
                            <PenLine className="size-3" aria-hidden="true"/>
                            Whiteboard
                        </button>
                        {whiteboardOn && (
                            <>
                                <div className="inline-flex items-center gap-1" role="group" aria-label="Whiteboard pen controls">
                                    {BOARD_COLORS.map((c) => (
                                        <button
                                            key={c}
                                            type="button"
                                            aria-label={`Pen color ${c}`}
                                            aria-pressed={boardColor === c}
                                            className={cn("size-4 rounded-full border", boardColor === c ? "border-foreground ring-2 ring-icon-info/60" : "border-border")}
                                            style={{backgroundColor: c}}
                                            onClick={() => setBoardColor(c)}
                                        />
                                    ))}
                                    <select
                                        value={boardWidth}
                                        onChange={(e) => setBoardWidth(Number(e.target.value))}
                                        className="h-6 rounded-md border bg-background px-1 text-[10px] text-muted-foreground"
                                        aria-label="Pen width"
                                        title="Pen width (frame px)"
                                    >
                                        {[2, 4, 8, 14].map((w) => (
                                            <option key={w} value={w}>{w}px</option>
                                        ))}
                                    </select>
                                </div>
                                <button
                                    type="button"
                                    className="rounded-md px-1.5 py-0.5 text-[10px] text-muted-foreground hover:bg-muted"
                                    onClick={undoBoardStroke}
                                    title="Undo your last stroke (for everyone)"
                                >
                                    Undo
                                </button>
                                <button
                                    type="button"
                                    className={cn("rounded-md px-1.5 py-0.5 text-[10px]", boardClearArmed ? "bg-destructive/15 font-medium text-destructive" : "text-muted-foreground hover:bg-muted")}
                                    onClick={clearBoard}
                                    title="Clear the whiteboard for EVERYONE"
                                >
                                    {boardClearArmed ? "Really clear everyone?" : "Clear"}
                                </button>
                            </>
                        )}
                        {/* VOICE — this guest's microphone toggle + the live
                            level meter. A denied permission shows the honest
                            note instead of a dead toggle. */}
                        <span className="inline-flex items-center gap-1.5" role="group" aria-label="Voice chat">
                            <button
                                type="button"
                                aria-pressed={voiceOn}
                                className={cn(
                                    "inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[10px] font-medium",
                                    voiceOn ? "border-emerald-500/50 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "text-muted-foreground hover:bg-muted"
                                )}
                                onClick={() => void toggleVoice()}
                                title={voiceOn ? "Voice — stop the microphone" : "Voice — share your microphone (spatial: others hear where your cursor is)"}
                            >
                                {voiceOn
                                    ? <Mic className="size-3" aria-hidden="true"/>
                                    : <MicOff className="size-3" aria-hidden="true"/>}
                                Voice
                            </button>
                            {voiceOn && (
                                <span className="inline-flex h-1.5 w-10 overflow-hidden rounded-full bg-muted" aria-hidden="true" title="Your live microphone level">
                                    <span className="h-full rounded-full bg-emerald-500 transition-[width] duration-100" style={{width: `${Math.round(voiceLevel * 100)}%`}}/>
                                </span>
                            )}
                        </span>
                        {voiceError && (
                            <span
                                className="inline-flex shrink-0 items-center rounded-full border border-amber-500/40 bg-amber-500/10 px-1.5 py-0.5 text-[10px] font-medium text-amber-600 dark:text-amber-400"
                                title={voiceError}
                            >
                                Voice unavailable — {voiceError}
                            </span>
                        )}
                        {/* TERMINAL — the host's shared shell (a collapsible
                            bottom pane). The dot says the host is streaming
                            one; the pane stays disabled + honest otherwise. */}
                        <button
                            type="button"
                            aria-pressed={termPaneOpen}
                            className={cn(
                                "relative inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[10px] font-medium",
                                termPaneOpen ? "border-icon-info/50 bg-icon-info/10 text-icon-info dark:text-icon-info" : "text-muted-foreground hover:bg-muted"
                            )}
                            onClick={() => setTermPaneOpen((t) => !t)}
                            title="Terminal — the host's shared shell (input runs on the host machine)"
                        >
                            <SquareTerminal className="size-3" aria-hidden="true"/>
                            Terminal
                            {termShared && <span className="absolute -right-0.5 -top-0.5 size-1.5 rounded-full bg-emerald-500" aria-hidden="true"/>}
                        </button>
                        {/* REVIEWS — the PR-style async comment threads. */}
                        <button
                            type="button"
                            aria-pressed={reviewsOpen}
                            className={cn(
                                "inline-flex h-6 items-center gap-1 rounded-md border px-2 text-[10px] font-medium",
                                reviewsOpen ? "border-violet-500/50 bg-violet-500/10 text-violet-600 dark:text-violet-400" : "text-muted-foreground hover:bg-muted"
                            )}
                            onClick={() => setReviewsOpen((r) => !r)}
                            title="Reviews — async PR-style comments over the mirrored workspace (persisted by the host)"
                        >
                            <MessageSquare className="size-3" aria-hidden="true"/>
                            Reviews{reviewComments.length > 0 ? ` (${reviewComments.length})` : ""}
                        </button>
                        {/* SYSTEM AUDIO (screen engine) — the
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
                        {/* TAP TO ENABLE AUDIO — the autoplay policy blocked the
                            initial play(); one explicit gesture retries it
                            (the mute/volume controls retry too). */}
                        {audioActive && audioBlocked && (
                            <button
                                type="button"
                                className="inline-flex h-6 items-center gap-1 rounded-md border border-amber-500/50 bg-amber-500/10 px-2 text-[10px] font-medium text-amber-600 dark:text-amber-400"
                                onClick={retryAudioPlayback}
                                title="The browser blocked audio autoplay — one tap starts it"
                            >
                                <Volume2 className="size-3" aria-hidden="true"/>
                                Tap to enable audio
                            </button>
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
                            {/* The transport chip — the direct P2P datachannel
                                (one-on-one sessions) vs the relay hop. */}
                            <span
                                className={cn(
                                    "inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 font-medium",
                                    p2pOpen
                                        ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                        : "border-border bg-muted/40 text-muted-foreground"
                                )}
                                title={p2pOpen ? "A direct WebRTC datachannel carries the heavy op kinds with the host — the relay still carries presence and control." : "Every op rides the relay (no direct datachannel — or it closed)."}
                            >
                                {p2pOpen ? "Direct P2P" : "Relay"}
                            </span>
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
                            /* The surface backdrop MATCHES the frame kind — the
                         * anti-flicker half of the picture: a CONTENT-scope
                         * DOM frame is a white document, so the surface it
                         * floats on must be white too (in dark mode the old
                         * near-black surface flashed visibly around/between
                         * white frames at every commit — "i see like
                         * flickering in the DOM like refreshing the DOM not
                         * smooth"). Screen frames keep the neutral gray. */
                            shownFrame?.engine === "dom" && shownFrame?.scope === "content"
                                ? "relative min-h-0 flex-1 overflow-hidden bg-white outline-none"
                                : "relative min-h-0 flex-1 overflow-hidden bg-neutral-100 dark:bg-neutral-950 outline-none",
                            "focus-visible:ring-2 focus-visible:ring-icon-info/60",
                            /* cursor-none in INTERACT mode hides the guest's OS
                         * pointer — over the surface the OS pointer is replaced
                         * by the labeled cursors: the HOST's arrow and THIS
                         * guest's own labeled marker — distinct, colored, never
                         * mistaken for one another's mouse ("i see the two
                         * mouses moving in the guest"). Read-only hides the OS
                         * pointer TOO: the mirrored HOST arrow is the pointer
                         * that matters while watching; pan keeps its grab
                         * hand. */
                            tool === PAN_TOOL ? "cursor-grab" : "cursor-none"
                        )}
                        onPointerDown={onSurfacePointerDown}
                        onPointerMove={onSurfacePointerMove}
                        onPointerUp={onSurfacePointerUp}
                        onPointerCancel={onSurfacePointerUp}
                        onPointerLeave={onSurfacePointerLeave}
                        onWheel={onSurfaceWheel}
                        onKeyDown={onSurfaceKeyDown}
                        onKeyUp={onSurfaceKeyUp}
                        onContextMenu={onSurfaceContextMenu}
                        onCompositionStart={onCompositionStart}
                        onCompositionEnd={onCompositionEnd}
                    >
                        {shownFrame ? (
                            <div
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
                                {/* The frame itself — the A/B FLIP BUFFER (see the
                                    buffer state's comment): two PERMANENT layers with
                                    stable keys; the newest committed frame flips to the
                                    FRONT by z-index while the previous stays painted
                                    underneath — a compositor-only swap with zero DOM
                                    churn, the anti-flicker contract ("i see like
                                    flickering in the DOM like refreshing the DOM not
                                    smooth"). Its src only ever receives a URL that
                                    already preloaded + decoded (see shownFrame). */}
                                {(["a", "b"] as const).map((slot) => {
                                    const f = slot === "a" ? buffer.a : buffer.b;
                                    if (!f) return null;
                                    const isFront = buffer.front === slot;
                                    return (
                                        <img
                                            key={`layer${slot.toUpperCase()}`}
                                            src={f.url}
                                            alt=""
                                            width={f.w}
                                            height={f.h}
                                            decoding="async"
                                            draggable={false}
                                            style={{
                                                position: "absolute",
                                                inset: 0,
                                                width: "100%",
                                                height: "100%",
                                                zIndex: isFront ? 2 : 1,
                                                /* Paint containment + its own layer: the
                                                 * z-index flip commits without a reflow of
                                                 * the popup around it. */
                                                contain: "layout paint style",
                                                willChange: "transform",
                                            }}
                                        />
                                    );
                                })}
                                {/* THE TWO CURSORS — two people, two pointers, both
                                    labeled and colored, both visible while either
                                    hand moves:
                                    • the HOST's arrow (DOM engine only — the screen
                                      engine's pixels already carry the real cursor,
                                      and an overlay copy would double it);
                                    • THIS guest's own hand marker (prediction — full
                                      arrow on the DOM engine where the OS pointer is
                                      cursor-none, a small labeled ring on the screen
                                      engine so it never reads as a second mouse).
                                    Both hidden while the PAN tool is active — the pan
                                    hand un-hides the OS pointer, and a stale frozen
                                    arrow next to it read as the second "mouse" of the
                                    two-mice report. */}
                                {hostArrow && shownFrame && shownFrame.engine === "dom" && tool !== PAN_TOOL && (
                                    <div className="pointer-events-none absolute" style={{left: hostArrow.x, top: hostArrow.y, zIndex: 4, transform: measure.scale > 0 ? `scale(${1 / measure.scale})` : undefined, transformOrigin: "0 0"}}>
                                        <svg width="18" height="24" viewBox="0 0 18 24" className="drop-shadow-md">
                                            <path
                                                d="M2 1.5 L2 19.5 L6.6 15.2 L9.6 22.5 L12.4 21.3 L9.4 14.2 L15.5 13.6 Z"
                                                fill={hostArrowColor}
                                                stroke="white"
                                                strokeWidth="1.4"
                                                strokeLinejoin="round"
                                            />
                                        </svg>
                                        <span className="ml-3.5 -mt-1 inline-block max-w-[140px] truncate rounded-md px-1.5 py-0.5 text-[10px] font-medium text-white shadow-sm" style={{backgroundColor: hostArrowColor}}>
                                            {hostArrowLabel}
                                        </span>
                                    </div>
                                )}
                                {localArrow && shownFrame && tool !== PAN_TOOL && shownFrame.engine === "dom" && (
                                    <div className="pointer-events-none absolute" style={{left: localArrow.x, top: localArrow.y, zIndex: 5, transform: measure.scale > 0 ? `scale(${1 / measure.scale})` : undefined, transformOrigin: "0 0"}}>
                                        <svg width="18" height="24" viewBox="0 0 18 24" className="drop-shadow-md">
                                            <path
                                                d="M2 1.5 L2 19.5 L6.6 15.2 L9.6 22.5 L12.4 21.3 L9.4 14.2 L15.5 13.6 Z"
                                                fill={ownIdentity.color}
                                                stroke="white"
                                                strokeWidth="1.4"
                                                strokeLinejoin="round"
                                            />
                                        </svg>
                                        <span className="ml-3.5 -mt-1 inline-block max-w-[140px] truncate rounded-md px-1.5 py-0.5 text-[10px] font-medium text-white shadow-sm" style={{backgroundColor: ownIdentity.color}}>
                                            You
                                        </span>
                                    </div>
                                )}
                                {localArrow && shownFrame && tool !== PAN_TOOL && shownFrame.engine === "screen" && (
                                    <div className="pointer-events-none absolute" style={{left: localArrow.x, top: localArrow.y, zIndex: 5, transform: measure.scale > 0 ? `scale(${1 / measure.scale})` : undefined, transformOrigin: "0 0"}}>
                                        <span className="flex items-center gap-1.5">
                                            <span className="grid size-4 place-items-center rounded-full border-2 shadow-md" style={{borderColor: ownIdentity.color, backgroundColor: "rgba(255,255,255,0.85)"}}>
                                                <span className="size-1.5 rounded-full" style={{backgroundColor: ownIdentity.color}}/>
                                            </span>
                                            <span className="inline-block max-w-[140px] truncate rounded-md px-1.5 py-0.5 text-[10px] font-medium text-white shadow-sm" style={{backgroundColor: ownIdentity.color}}>
                                                You
                                            </span>
                                        </span>
                                    </div>
                                )}
                                {/* OTHER GUESTS' ARROWS — the multi-cursor layer:
                                    every OTHER participant's live hand
                                    (frame coordinates, from their gpointer
                                    presence ops), each labeled + colored
                                    per person. DOM engine only (the screen
                                    engine's pixels carry the real cursors);
                                    hidden under the pan hand like the
                                    owner's arrow. */}
                                {shownFrame && shownFrame.engine === "dom" && tool !== PAN_TOOL && guestPointers.map((p) => (
                                    <div key={p.id} className="pointer-events-none absolute" style={{left: p.x, top: p.y, zIndex: 4, transform: measure.scale > 0 ? `scale(${1 / measure.scale})` : undefined, transformOrigin: "0 0"}}>
                                        <svg width="18" height="24" viewBox="0 0 18 24" className="drop-shadow-md">
                                            <path
                                                d="M2 1.5 L2 19.5 L6.6 15.2 L9.6 22.5 L12.4 21.3 L9.4 14.2 L15.5 13.6 Z"
                                                fill={p.color}
                                                stroke="white"
                                                strokeWidth="1.4"
                                                strokeLinejoin="round"
                                            />
                                        </svg>
                                        <span className="ml-3.5 -mt-1 inline-block max-w-[140px] truncate rounded-md px-1.5 py-0.5 text-[10px] font-medium text-white shadow-sm" style={{backgroundColor: p.color}}>
                                            {p.name}
                                        </span>
                                    </div>
                                ))}
                                {/* THE WHITEBOARD OVERLAY — a transparent canvas
                                    ABOVE the picture (and above the cursor
                                    labels) that captures pointer events
                                    while the whiteboard is on. It lives
                                    INSIDE the transformed frame container,
                                    so strokes drawn in FRAME coordinates
                                    stay anchored to the content at any
                                    zoom/pan for free. */}
                                {whiteboardOn && (
                                    <canvas
                                        ref={boardCanvasRef}
                                        className="absolute inset-0 z-10 cursor-crosshair touch-none"
                                        style={{width: "100%", height: "100%"}}
                                        onPointerDown={onBoardPointerDown}
                                        onPointerMove={onBoardPointerMove}
                                        onPointerUp={onBoardPointerUp}
                                        onPointerCancel={onBoardPointerUp}
                                        aria-label="The shared whiteboard overlay — draw with your pointer"
                                    />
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
                        {/* The follow-mode chip — says the pan is tracking the
                            host's hand (and that panning frees it again). */}
                        {followHost && zoom !== 0 && (
                            <span
                                className="pointer-events-none absolute bottom-2 left-2 rounded-full border border-icon-info/40 bg-icon-info/10 px-2 py-0.5 text-[10px] font-medium text-icon-info dark:text-icon-info"
                                title="Follow host — the viewport pans to keep the host's live cursor visible. Pan manually to stop following."
                            >
                                Following the host&rsquo;s cursor
                            </span>
                        )}
                        {/* THE REVIEWS PANEL — PR-style async threads. A right
                            side overlay inside the surface; opening it asks
                            the host for the current thread list. */}
                        {reviewsOpen && (
                            <div className="absolute inset-y-0 right-0 z-20 flex w-80 max-w-[85%] flex-col border-l bg-background/95 backdrop-blur" role="complementary" aria-label="Review comments">
                                <div className="flex items-center justify-between border-b px-2.5 py-1.5">
                                    <span className="text-xs font-semibold">Reviews</span>
                                    <button
                                        type="button"
                                        className="inline-flex size-6 items-center justify-center rounded-md text-muted-foreground hover:bg-muted"
                                        onClick={() => setReviewsOpen(false)}
                                        aria-label="Close the reviews panel"
                                    >
                                        <X className="size-3.5" aria-hidden="true"/>
                                    </button>
                                </div>
                                <div className="flex-1 overflow-y-auto p-2">
                                    {reviewComments.length === 0 && (
                                        <p className="px-1 text-[10px] leading-relaxed text-muted-foreground">
                                            No review threads yet — add the first one below (a file + line + your note).
                                            Threads persist with the host&rsquo;s session and everyone sees them.
                                        </p>
                                    )}
                                    {reviewComments.map((c) => (
                                        <div key={c.id} className={cn("mb-2 rounded-md border p-2", c.resolved ? "opacity-60" : "bg-muted/20")}>
                                            <div className="flex items-center gap-1.5 text-[10px]">
                                                <span className="size-1.5 shrink-0 rounded-full" style={{backgroundColor: c.author.color}}/>
                                                <span className="font-medium">{c.author.name}</span>
                                                <span className="min-w-0 flex-1 truncate font-mono text-muted-foreground" title={`${c.file}:${c.line}`}>{c.file}:{c.line}</span>
                                                <button
                                                    type="button"
                                                    className="rounded px-1 text-[10px] text-muted-foreground hover:bg-muted hover:text-foreground"
                                                    onClick={() => toggleReviewResolved(c)}
                                                    title={c.resolved ? "Reopen this thread" : "Mark this thread resolved"}
                                                >
                                                    {c.resolved ? "Reopen" : "Resolve"}
                                                </button>
                                            </div>
                                            <p className="mt-1 whitespace-pre-wrap break-words text-[11px] leading-relaxed">{c.body}</p>
                                            {c.replies.map((r) => (
                                                <div key={r.id} className="mt-1.5 border-l-2 pl-2" style={{borderColor: r.author.color}}>
                                                    <div className="flex items-center gap-1 text-[10px]">
                                                        <span className="font-medium">{r.author.name}</span>
                                                    </div>
                                                    <p className="whitespace-pre-wrap break-words text-[10.5px] leading-relaxed text-muted-foreground">{r.body}</p>
                                                </div>
                                            ))}
                                            <div className="mt-1.5 flex items-center gap-1">
                                                <input
                                                    value={reviewReplyDraft[c.id] ?? ""}
                                                    onChange={(e) => setReviewReplyDraft((prev) => ({...prev, [c.id]: e.target.value}))}
                                                    onKeyDown={(e) => {
                                                        if (e.key === "Enter") submitReviewReply(c.id);
                                                    }}
                                                    placeholder="Reply…"
                                                    className="h-6 min-w-0 flex-1 rounded-md border bg-background px-1.5 text-[10px]"
                                                    aria-label={`Reply to the thread on ${c.file}:${c.line}`}
                                                />
                                                <button
                                                    type="button"
                                                    className="h-6 rounded-md border px-1.5 text-[10px] text-muted-foreground hover:bg-muted"
                                                    onClick={() => submitReviewReply(c.id)}
                                                >
                                                    Reply
                                                </button>
                                            </div>
                                        </div>
                                    ))}
                                </div>
                                <div className="grid gap-1 border-t p-2">
                                    <div className="flex gap-1">
                                        <input
                                            value={reviewFile}
                                            onChange={(e) => setReviewFile(e.target.value)}
                                            placeholder="file.py"
                                            className="h-6 min-w-0 flex-1 rounded-md border bg-background px-1.5 text-[10px]"
                                            aria-label="The file the comment anchors to"
                                        />
                                        <input
                                            value={reviewLine}
                                            onChange={(e) => setReviewLine(e.target.value)}
                                            placeholder="42"
                                            inputMode="numeric"
                                            className="h-6 w-12 rounded-md border bg-background px-1.5 text-[10px]"
                                            aria-label="The line the comment anchors to"
                                        />
                                    </div>
                                    <textarea
                                        value={reviewBody}
                                        onChange={(e) => setReviewBody(e.target.value)}
                                        placeholder="Your comment…"
                                        rows={2}
                                        className="resize-none rounded-md border bg-background px-1.5 py-1 text-[10.5px]"
                                        aria-label="The comment body"
                                    />
                                    <button
                                        type="button"
                                        className="h-6 rounded-md border border-violet-500/50 bg-violet-500/10 px-2 text-[10px] font-medium text-violet-600 dark:text-violet-400"
                                        onClick={submitReviewAdd}
                                        disabled={!reviewFile.trim() || !reviewBody.trim()}
                                    >
                                        Add comment
                                    </button>
                                </div>
                            </div>
                        )}
                    </div>

                    {/* THE SHARED TERMINAL PANE — a collapsible bottom section.
                        Output arrives as the host's streamed shell text
                        (ANSI-stripped); the input line ships to the shared
                        session's stdin ON THE HOST MACHINE — the label says
                        so, and the pane stays disabled + honest until the
                        host actually shares. */}
                    {termPaneOpen && (
                        <div className="flex h-44 flex-col border-t bg-muted/20" role="region" aria-label="The shared terminal">
                            <div className="flex items-center gap-1.5 border-b bg-muted/30 px-2.5 py-1 text-[10px]">
                                <SquareTerminal className="size-3 text-muted-foreground" aria-hidden="true"/>
                                <span className="font-medium">Shared terminal</span>
                                <span className="text-muted-foreground">— shared by the host; commands run on the host machine</span>
                                <span className={cn("ml-auto inline-flex items-center gap-1 rounded-full px-1.5 py-0.5 font-medium", termShared ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400" : "bg-muted text-muted-foreground")}>
                                    {termShared ? "live" : "not shared"}
                                </span>
                                <button
                                    type="button"
                                    className="inline-flex size-5 items-center justify-center rounded text-muted-foreground hover:bg-muted"
                                    onClick={() => setTermPaneOpen(false)}
                                    aria-label="Close the terminal pane"
                                >
                                    <X className="size-3" aria-hidden="true"/>
                                </button>
                            </div>
                            <div ref={termScrollRef} className="min-h-0 flex-1 overflow-y-auto px-2.5 py-1.5">
                                <pre className="whitespace-pre-wrap break-words font-mono text-[10.5px] leading-relaxed text-foreground">{termText || (termShared ? "" : "The host has not shared a terminal yet — the pane activates the moment they turn on Share terminal.")}</pre>
                            </div>
                            <div className="flex items-center gap-1.5 border-t px-2.5 py-1.5">
                                <span className="font-mono text-[11px] text-muted-foreground" aria-hidden="true">$</span>
                                <input
                                    value={termInput}
                                    onChange={(e) => setTermInput(e.target.value)}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter") submitTermInput();
                                    }}
                                    disabled={!termShared || readonlyRoom}
                                    placeholder={termShared ? "Type a command and press Enter…" : "Disabled until the host shares a terminal"}
                                    className="h-6 min-w-0 flex-1 rounded-md border bg-background px-1.5 font-mono text-[10.5px] disabled:opacity-50"
                                    aria-label="The shared terminal input line"
                                />
                            </div>
                        </div>
                    )}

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
