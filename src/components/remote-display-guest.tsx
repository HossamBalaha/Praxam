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
import {loadCollabSettings, saveCollabSettings} from "@/lib/collab-store";
import {
    mapPopupToFrame,
    REMOTE_POINTER_MIN_DELTA,
    REMOTE_POINTER_THROTTLE_MS,
    REMOTE_QUALITY_TIERS,
    REMOTE_STREAM_RESOLUTIONS,
    REMOTE_STREAM_FPS_MAX,
    REMOTE_ZOOM_MAX,
    REMOTE_ZOOM_MIN,
    resolveStreamFps,
    resolveStreamQuality,
    resolveStreamResolution,
    type RemoteFrameView,
    type RemoteInputOp,
    type RemoteStreamQuality,
    type StreamFpsSetting,
    type StreamQualitySetting,
    type StreamResolutionSetting,
} from "@/lib/remote-display";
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
    /** The mode-shared viewport announcement (Mirror mode only). */
    remoteViewport: { scale: number; fit: boolean } | null;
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
    const w = Math.min(Math.max(720, window.innerWidth * 0.72), Math.max(MIN_W, window.innerWidth - 64));
    const h = Math.min(Math.max(480, window.innerHeight * 0.7), Math.max(MIN_H, window.innerHeight - 96));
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
        w: Math.min(g.w, window.innerWidth - GEOM_RESERVE),
        h: Math.min(g.h, window.innerHeight - GEOM_RESERVE),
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
                                       remoteViewport,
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
    const shownSeqRef = React.useRef(0);
    const unmountedRef = React.useRef(false);
    React.useEffect(() => () => {
        unmountedRef.current = true;
    }, []);
    React.useEffect(() => {
        if (!frame) return;
        if (frame.url === shownFrame?.url) return;
        const commit = () => {
            if (unmountedRef.current) return;
            if (frame.seq >= shownSeqRef.current) {
                shownSeqRef.current = frame.seq;
                setShownFrame(frame);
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
    // itself, not just the view).
    const resolvedRequest = React.useMemo(
        () => ({
            fps: resolveStreamFps(streamModes.fps, liveEngine),
            resolution: resolveStreamResolution(streamModes.resolution, surfaceSize.w || 1280),
            quality: resolveStreamQuality(streamModes.quality, liveEngine),
        }),
        [streamModes, liveEngine, surfaceSize.w]
    );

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

    /* ── Input mapping: popup-space → frame-space → the host ──────── */

    const lastPointerSent = React.useRef<{ x: number; y: number; at: number }>({x: -1, y: -1, at: 0});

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
        if (e.button === 2) {
            onSendInput({type: "contextmenu", x: p.x, y: p.y, button: 2});
        } else if (e.detail >= 2) {
            onSendInput({type: "dblclick", x: p.x, y: p.y, button: e.button});
        } else {
            onSendInput({type: "click", x: p.x, y: p.y, button: e.button});
        }
        // Focus the surface so keyboard input routes here.
        (e.currentTarget as HTMLElement).focus({preventScroll: true});
    };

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
        if (readonlyRoom || tool !== INTERACT_TOOL) return;
        const p = framePointAt(e.clientX, e.clientY);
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
        }
    };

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

    const onSurfaceKeyDown = (e: React.KeyboardEvent) => {
        if (readonlyRoom || !shouldForwardKey(e)) return;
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
                !g && "right-4 bottom-4 w-[min(760px,calc(100vw-2rem))] h-[min(520px,calc(100vh-2rem))]"
            )}
            style={winStyle}
        >
            {/* Title bar — the drag handle + the remote story. */}
            <div
                className="flex select-none touch-none items-center gap-2 border-b bg-muted/40 px-2.5 py-1.5"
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
                        "hidden shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-medium sm:inline-flex",
                        mode === "mirror"
                            ? "border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-400"
                            : "border-violet-500/40 bg-violet-500/10 text-violet-600 dark:text-violet-400"
                    )}
                    title={COLLAB_MODE_META[mode].blurb}
                >
                    {mode === "mirror" ? "Mirror" : "Individual"}
                </span>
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
                                    </div>
                                </div>
                            </PopoverContent>
                        </Popover>
                        <span className="ml-auto flex items-center gap-2 text-[10px] tabular-nums text-muted-foreground">
                            {shownFrame && (
                                <>
                                    <span title="The capture engine producing the stream">
                                        {shownFrame.engine === "dom" ? "DOM frames" : "screen video"}
                                    </span>
                                    <span title="The measured frame rate over the last seconds">{fps} fps</span>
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
                            tool === PAN_TOOL ? "cursor-grab" : readonlyRoom ? "cursor-default" : "cursor-crosshair"
                        )}
                        onPointerDown={onSurfacePointerDown}
                        onPointerMove={onSurfacePointerMove}
                        onPointerUp={onSurfacePointerUp}
                        onPointerCancel={onSurfacePointerUp}
                        onWheel={onSurfaceWheel}
                        onKeyDown={onSurfaceKeyDown}
                        onKeyUp={onSurfaceKeyUp}
                        onContextMenu={onSurfaceContextMenu}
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
                                {shownFrame.fmt === "jpeg" ? (
                                    <img src={shownFrame.url} alt="" width={shownFrame.w} height={shownFrame.h}
                                         style={{display: "block", width: "100%", height: "100%"}} draggable={false}/>
                                ) : (
                                    <img src={shownFrame.url} alt="" width={shownFrame.w} height={shownFrame.h}
                                         style={{display: "block", width: "100%", height: "100%"}}
                                         draggable={false}/>
                                )}
                                {/* The owner's synthetic cursor — painted at
                                    the position the frames carry, LABELED
                                    with the owner's name: the guest's own
                                    real pointer is the other one on screen,
                                    and the label tells the two apart at a
                                    glance (one is yours; the colored,
                                    labeled one is the owner's — not an
                                    echo). DOM frames only: the SCREEN
                                    engine's pixels already carry the
                                    owner's REAL cursor, and painting the
                                    synthetic one on top doubled it (the
                                    "two mouses" report). */}
                                {shownFrame.cx !== null && shownFrame.cy !== null && shownFrame.engine === "dom" && (
                                    <div className="pointer-events-none absolute"
                                         style={{left: shownFrame.cx, top: shownFrame.cy}}>
                                        <svg width="18" height="24" viewBox="0 0 18 24"
                                             className="drop-shadow-md">
                                            <path
                                                d="M2 1.5 L2 19.5 L6.6 15.2 L9.6 22.5 L12.4 21.3 L9.4 14.2 L15.5 13.6 Z"
                                                fill={hostUser?.color ?? "#0f172a"}
                                                stroke="white"
                                                strokeWidth="1.4"
                                                strokeLinejoin="round"
                                            />
                                        </svg>
                                        {hostUser?.name && (
                                            <span
                                                className="ml-3.5 -mt-1 inline-block max-w-[140px] truncate rounded-md px-1.5 py-0.5 text-[10px] font-medium text-white shadow-sm"
                                                style={{backgroundColor: hostUser?.color ?? "#0f172a"}}
                                            >
                                                {hostUser.name}
                                            </span>
                                        )}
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
