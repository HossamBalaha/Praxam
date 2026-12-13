"use client";

/**
 * CollabSession — the HOST half of the remodeled live collaboration:
 * a true remote-desktop-style remote display.
 *
 * While `open`, this component owns ONE EventSource on
 * `/api/collab?room=…` and a POST relay to the same route; identity
 * comes from `@/lib/collab-store`. On top of the transport it runs
 * the REMOTE DISPLAY ENGINE:
 *
 *   ▸ FRAME STREAMING (outbound): the owner's actually running
 *     application is captured as frames and broadcast to every
 *     connected guest's popup — the DOM engine (default) serializes
 *     the live app shell into a self-contained SVG on every visual
 *     change (MutationObserver + scroll + resize triggers, throttled,
 *     raw-DEFLATE compressed); the SCREEN engine (opt-in, live
 *     switchable from the session card) captures the app window
 *     through WebRTC getDisplayMedia and rasters JPEG pixel frames at
 *     a capped fps. Every frame carries the owner's pointer position
 *     so popups can draw the host's cursor. Frames are AES-GCM sealed
 *     with the room's session secret.
 *
 *   ▸ INPUT INJECTION (inbound): guests' events arrive as sealed ops,
 *     are validated (lib/remote-display.parseRemoteInput), mapped
 *     from the frame's coordinate space into this viewport and
 *     INJECTED into the live DOM (lib/remote-input) — the host
 *     processes the action, and the next transmitted frames reflect
 *     the visual change back to every popup. While injecting, the
 *     engine renders the acting guest's ghost cursor over the owner's
 *     screen (the "watch their hands" layer, switchable in Settings).
 *
 *   ▸ Session surfaces: a draggable floating session bar (status, peer
 *     count, the session mode, the live engine + fps) and the session
 *     card (roster, room code, the door password with rotation, the
 *     invite link + QR for phone guests, the mode switch, the engine
 *     switch, the action feed, end session).
 *
 * ── Window events this component LISTENS for ────────────────────
 *   "praxam:collab-action"  detail { label } — the page's uiaction
 *       labels (opened/saved/ran…) → presence POST (guest activity
 *       feeds). The page's collabMirror() helper now emits these.
 *   "praxam:collab-set-mode" detail { mode } — the host's live
 *       Mirror/Individual switch (the card's buttons).
 *   "praxam:collab-engine"  detail { engine } — the host's live
 *       DOM-frames ↔ screen-video engine switch (the card's buttons).
 *
 * ── Window events this component DISPATCHES ─────────────────────
 *   "praxam:collab-peer-join" / "praxam:collab-peer-leave"
 *       { user, color } — roster moments (Session Replay Studio).
 *   "praxam:collab-peer-action" { user, color, label } — every
 *       inbound guest input label + the uiaction labels (the host's
 *       activity line + the replay recorder).
 */

import * as React from "react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Skeleton} from "@/components/ui/skeleton";
import {cn} from "@/lib/utils";
import {useStableEvent} from "@/lib/use-stable-event";
import {STORAGE_PREFIX} from "@/lib/config";
import {loadCollabIdentity, loadCollabSettings, localInviteWarning, rememberLiveSession, roomInviteUrl} from "@/lib/collab-store";
import {COLLAB_MODE_META, type CollabInteractionMode} from "@/lib/collab-modes";
import {deriveRoomKey, isEncryptedOp, openOp, sealOp, supportsAesGcm} from "@/lib/collab-crypto";
import {encodeQr, qrMaxTextLength, qrToSvg} from "@/lib/qr";
import {
    computeFpsEma,
    compressFrameText,
    describeRemoteInput,
    domEngineIntervalMs,
    HasNonStandardWindowChrome,
    mapFrameToHost,
    mergeStreamTargets,
    parseRemoteInput,
    parseRemoteQuality,
    REMOTE_FRAME_CSS_MAX_CHARS,
    REMOTE_FRAME_MAX_CHARS,
    DOM_CONTENT_INTERVAL_FLOOR_MS,
    REMOTE_GUEST_CURSOR_TTL_MS,
    REMOTE_HOST_POINTER_POST_MS,
    REMOTE_QUALITY_TIERS,
    resolveStreamFps,
    resolveStreamQuality,
    resolveStreamResolution,
    stitchFrameCss,
    type RemoteAudioChunk,
    type RemoteStreamQualityWire,
} from "@/lib/remote-display";
import type {RemoteCaptureEngine} from "@/lib/remote-display";
import {DomFrameCapturer, primeCaptureCaches, ScreenFrameCapturer} from "@/lib/remote-capture";
import {
    answerDestructiveApproval,
    guestInputJournalEntries,
    injectRemoteInput,
    subscribeDestructiveApprovals,
    undoLastGuestInput,
    type DestructiveApprovalRequest,
} from "@/lib/remote-input";
// The page-level toast store (the app-root <Toaster/> renders it) —
// the session component itself has no toast surface of its own.
import {toast} from "@/hooks/use-toast";
import {
    Check,
    Copy,
    Crown,
    Eye,
    KeyRound,
    Link2,
    Lock,
    LogOut,
    Monitor,
    SlidersHorizontal,
    TriangleAlert,
    Users,
    Video,
    X,
} from "lucide-react";

/* ── Public shapes ─────────────────────────────────────────────── */

export interface CollabPeer {
    id: string;
    name: string;
    color: string;
    /** The peer's last UI action ("opened the File menu", "clicked")
     *  and when it arrived — rendered as a live activity line. */
    action?: { label: string; at: number };
}

export interface CollabSessionProps {
    open: boolean;
    room: string;
    onClose: () => void;
    /** What guests may do in sessions this host runs ("read" rooms
     *  refuse guest input at the relay). */
    guestPermission: "read" | "edit";
    /** Roster + action snapshot, called whenever the peers change. */
    onPeers?: (peers: CollabPeer[]) => void;
    /** The effective join password — hosts bring theirs (the room code
     *  or a custom password); joiners arrive without one and get
     *  prompted when the server rejects theirs. */
    roomPassword?: string;
    /** Password rotation cadence in minutes (0 = never) — honored when
     *  this connection is the one that creates the room. */
    rotationMinutes?: number;
    /** Participant cap announced by the host when creating the room
     *  (2–16; the server clamps). Joiners' value is ignored. */
    maxUsers?: number;
    /** A joiner's password typed in the Join Session dialog — becomes
     *  the first door attempt WITHOUT making this client the host. */
    initialJoinPassword?: string;
    /** Reports this connection's ROLE to the host page on connect. */
    onRoleChange?: (isHost: boolean) => void;
    /** The interaction mode this HOST wants for the room they are
     *  creating — honored by the GET that CREATES the room only. */
    mode?: CollabInteractionMode;
}

/* ── Wire shapes (mirror of /api/collab) ───────────────────────── */

interface CollabUser {
    id: string;
    name: string;
    color: string;
}

interface PeerState extends CollabUser {
    /** Last mirrored UI action and when it arrived — dropped after
     *  ACTION_TTL_MS so the activity line never shows stale actions. */
    action?: { label: string; at: number };
    /** Whether this peer can run AES-GCM (a secure context) — false
     *  until its cryptocap presence arrives, so senders conservatively
     *  seal with the v0 stream cipher rather than frames the peer
     *  could never open. */
    aead?: boolean;
}

type SseEvent =
    | { kind: "hello"; user: CollabUser; peers: CollabUser[]; secret: string; maxUsers?: number; participants?: number; guestPermission?: string; mode?: string; hostUser?: {id: string; name: string; color: string} | null }
    | { kind: "join"; user: CollabUser }
    | { kind: "leave"; user: CollabUser }
    | { kind: "presence"; payload: PresencePayload }
    | { kind: "op"; payload: OpPayload }
    | { kind: "password"; password: string }
    | { kind: "secret"; secret: string }
    | { kind: "mode"; mode: "mirror" | "individual" };

type PresencePayload =
    | { kind: "uiaction"; user: CollabUser; label: string }
    | { kind: "cryptocap"; user: CollabUser; aead: boolean }
    | { kind: "viewport"; user: CollabUser; scale: number; fit: boolean }
    /* A guest missed a stub frame's stylesheet (a dropped frame) — the
     *  HOST re-ships the CSS on its next DOM capture (the cssReship
     *  flag + the praxam:collab-cssmiss nudge). */
    | { kind: "cssmiss"; user: CollabUser; hash: string }
    | { kind: "quality"; user: CollabUser; fps: number; resolution: number; quality: "sharp" | "balanced" | "fast" }
    /* LIVE LINK TELEMETRY (#20) - a guest's ping (its own clock) and
     *  the host's pong echo; the guest derives rtt + jitter from them. */
    | { kind: "ping"; user: CollabUser; t: number }
    | { kind: "pong"; user: CollabUser; t: number }
    /* A guest's DOM-mirror scope request (#19) - the host consumes it. */
    | { kind: "scopereq"; user: CollabUser; scope: "content" | "app" };

type OpPayload =
    | { kind: "frame"; user: CollabUser; data: string }
    | { kind: "input"; user: CollabUser; data: string };

interface SelfIdentity {
    id: string;
    name: string;
    color: string;
}

type ConnStatus = "connecting" | "connected" | "reconnecting" | "offline";

const MAX_RETRY_ATTEMPTS = 5;
const RETRY_DELAY_MS = 2_000;
/** UI-action mirroring: how long a peer's last action stays "live" on
 *  the roster and how long a repeated identical action is suppressed. */
const ACTION_TTL_MS = 8_000;
const ACTION_REPEAT_SUPPRESS_MS = 1_200;
/** The persistent action feed: how many entries the session card
 *  keeps (newest first) and how long an entry stays listed. */
const ACTION_FEED_MAX = 120;
/** How many feed entries render before the "Show all" expander —
 * "the activity feed caps with no load more". */
const ACTION_FEED_VISIBLE = 8;

/* ── The frame engine constants ─────────────────────────────────── */

/** DOM engine: the idle heartbeat — catches timer-driven repaints
 *  (spinners, elapsed counters) that mutate nothing we observe. */
const DOM_FRAME_HEARTBEAT_MS = 2_500;
/** Frame POSTs allowed on the wire at once (the bounded-latency
 *  pipeline). One awaited POST in flight capped the stream at
 *  1000/RTT — a 150 ms relay round trip is a hard ~7 fps ceiling no
 *  fps ask could lift ("the collaboration is very slow", both
 *  engines). Two lift the ceiling; the guest's seq guard drops
 *  late-landing older frames, so pipelining never shows stale
 *  state. ENGINE-AWARE (this round): the DOM engine — whose deflated
 *  content-scope frames are a few KB and whose cadence now runs at
 *  the 40 ms content floor — gets THREE slots so a fast cadence is
 *  never self-throttled back to ~13 fps by its own pipeline on a
 *  70 ms relay; the screen engine's JPEG frames are two orders
 *  heavier and stay at two (bandwidth discipline beats headroom
 *  there). The dirtyAfterFlight coalescing still collapses whatever
 *  overflows: only the newest state ships. */
const FRAME_POST_PIPELINE = 2;
const FRAME_POST_PIPELINE_DOM = 3;
/** Screen engine: JPEG quality floor/ceiling (adapts down when the
 *  encoded frame balloons) — now driven per-tier (see
 *  REMOTE_QUALITY_TIERS) with this as the fallback. */
const SCREEN_JPEG_FALLBACK_QUALITY = 0.72;
/** Ghost-cursor TTL sweep on the host overlay. */
const GHOST_SWEEP_MS = 500;

/** Persisted drag position for the floating session bar. */
const POS_KEY = `${STORAGE_PREFIX}.collab.session-pos`;

function clampNum(v: number, lo: number, hi: number): number {
    return Math.min(Math.max(v, lo), hi);
}

function isFiniteInt(v: unknown): v is number {
    return typeof v === "number" && Number.isFinite(v) && v >= 0;
}

/** Dispatch a roster moment (join/leave) for the Session Replay Studio
 *  and any roster-listening consumer — the SSE handler's only job is
 *  the name + color, wrapped best-effort (never throws into the SSE
 *  loop). */
function dispatchRosterEvent(type: "praxam:collab-peer-join" | "praxam:collab-peer-leave", user: CollabUser): void {
    try {
        window.dispatchEvent(
            new CustomEvent(type, {
                detail: {user: user.name, color: user.color},
            })
        );
    } catch {
        /* SSR / detached — roster moments are best-effort */
    }
}

/* ── The component ─────────────────────────────────────────────── */

export function CollabSession({
                                  open,
                                  room,
                                  onClose,
                                  guestPermission,
                                  onPeers,
                                  roomPassword,
                                  rotationMinutes,
                                  maxUsers,
                                  initialJoinPassword,
                                  onRoleChange,
                                  mode,
                              }: CollabSessionProps) {
    const [self, setSelf] = React.useState<SelfIdentity | null>(null);
    const [peers, setPeers] = React.useState<PeerState[]>([]);
    const [status, setStatus] = React.useState<ConnStatus>("connecting");
    const [cardOpen, setCardOpen] = React.useState(false);
    const [copied, setCopied] = React.useState<"code" | "link" | "password" | null>(null);
    const copyTimer = React.useRef<number | undefined>(undefined);
    // The password currently TRIED on the door — hosts start with the
    // prop's effective password, joiners fill it through the prompt.
    const [passwordAttempt, setPasswordAttempt] = React.useState<{ value: string; nonce: number }>(
        {value: roomPassword ?? initialJoinPassword ?? "", nonce: 0}
    );
    const [passwordPrompt, setPasswordPrompt] = React.useState(false);
    const [pwDraft, setPwDraft] = React.useState("");
    // The CURRENT door password the HOST's card displays — starts as the
    // prop and is replaced live when a rotation frame arrives.
    const [roomPasswordNow, setRoomPasswordNow] = React.useState<string | null>(roomPassword ?? null);
    const [passwordRotated, setPasswordRotated] = React.useState(false);
    // Room capacity from the hello frame.
    const [capacity, setCapacity] = React.useState<{ max: number; participants: number } | null>(null);
    const [sessionFull, setSessionFull] = React.useState<{ max: number; participants: number } | null>(null);
    // Joiner-side door diagnoses (probe-driven).
    const [waitingForHost, setWaitingForHost] = React.useState(false);
    const [unreachableNotice, setUnreachableNotice] = React.useState(false);
    // ── The persistent ACTION FEED ──────────────────────────────
    const [actionFeedExpanded, setActionFeedExpanded] = React.useState(false);
    const [actionFeed, setActionFeed] = React.useState<
        Array<{ user: CollabUser; label: string; at: number }>
    >([]);
    // The local user's live-session access mode (drives the invite hint
    // through localInviteWarning — no separate state needed in the
    // remote-display era).
    // AES-GCM room key + raw secret (v0 material).
    const roomKeyRef = React.useRef<CryptoKey | null>(null);
    const roomSecretRef = React.useRef<string>("");
    // Whether every connected peer has CONFIRMED AES-GCM capability.
    const peersAeadRef = React.useRef(false);
    // The ROOM's guest policy from the hello frame.
    const roomGuestPermissionRef = React.useRef<"edit" | "read">("edit");
    const [roomGuestPermission, setRoomGuestPermission] = React.useState<"edit" | "read">("edit");
    // Whoever brings the room password is the host.
    const isHost = roomPassword !== undefined;
    // The SESSION's live interaction mode (hello + mode frames).
    const [sessionMode, setSessionMode] = React.useState<CollabInteractionMode>(mode ?? "mirror");
    const sessionModeRef = React.useRef<CollabInteractionMode>(mode ?? "mirror");
    const createModeRef = React.useRef<CollabInteractionMode>(mode ?? "mirror");
    createModeRef.current = mode ?? "mirror";
    // ── The remote-display engine state (host) ──────────────────
    // The live capture engine + its health stats for the bar/card.
    const [engine, setEngine] = React.useState<RemoteCaptureEngine>(
        () => (typeof window === "undefined" ? "dom" : loadCollabSettings().displayEngine === "screen" ? "screen" : "dom")
    );
    const engineRef = React.useRef<RemoteCaptureEngine>("dom");
    React.useEffect(() => {
        engineRef.current = engine;
    }, [engine]);
    // SYSTEM-AUDIO TOGGLE (host) — whether the screen engine's share
    // grant REQUESTS a system-audio track. Session-local, defaults ON
    // (the previous always-on behavior). Applies when the screen
    // engine starts; turning it OFF mid-share kills the live audio
    // path immediately (capturer.stopAudio), while turning it back ON
    // mid-share needs the next share grant (the picker only offers
    // audio at request time) — the UI hint says so honestly.
    const [shareSystemAudio, setShareSystemAudio] = React.useState(true);
    const shareSystemAudioRef = React.useRef(true);
    React.useEffect(() => {
        shareSystemAudioRef.current = shareSystemAudio;
    }, [shareSystemAudio]);
    // HOST PAUSE STREAM (#15) — a host-side "pause stream" toggle that
    // stops the capture loops mid-session (screen sharing paused, the
    // DOM capture loop idles) without ending the session or dropping
    // guests; the last shipped frame stays on every popup. Resuming
    // schedules a fresh capture at once.
    const [streamPaused, setStreamPaused] = React.useState(false);
    const streamPausedRef = React.useRef(false);
    React.useEffect(() => {
        streamPausedRef.current = streamPaused;
        try {
            window.dispatchEvent(new CustomEvent("praxam:collab-stream-paused", {detail: {paused: streamPaused}}));
        } catch {
            /* detached — the loops re-read the ref anyway */
        }
    }, [streamPaused]);
    // DESTRUCTIVE-CLICK APPROVALS (#2) — the NON-BLOCKING gate's queue:
    // the card renders every parked guest click; Allow re-injects it,
    // Deny drops it, 15 s times out to Deny. window.confirm() used to
    // freeze the whole host loop while the dialog sat open.
    const [pendingApprovals, setPendingApprovals] = React.useState<DestructiveApprovalRequest[]>([]);
    React.useEffect(() => {
        if (!open || !isHost) return;
        return subscribeDestructiveApprovals(setPendingApprovals);
    }, [open, isHost]);
    // UNDO GUEST INPUT (#25) — one click restores the most recent guest
    // text injection (the journal lives in remote-input; the button
    // re-renders on a poll while the card is open).
    const [guestUndoCount, setGuestUndoCount] = React.useState(0);
    React.useEffect(() => {
        if (!open || !isHost || !cardOpen) return;
        const id = window.setInterval(() => {
            setGuestUndoCount(guestInputJournalEntries().length);
        }, 1_000);
        return () => window.clearInterval(id);
    }, [open, isHost, cardOpen]);
    const [streamStats, setStreamStats] = React.useState<{ fps: number; lastBytes: number; frames: number; at: number }>({
        fps: 0,
        lastBytes: 0,
        frames: 0,
        at: 0,
    });
    // The acting guests' ghost cursors over the owner's screen.
    const [guestCursors, setGuestCursors] = React.useState<
        Array<{ id: string; name: string; color: string; x: number; y: number; at: number }>
    >([]);
    // The engine-effect's live view of the roster (stream gating).
    const peersRef = React.useRef<PeerState[]>([]);
    React.useEffect(() => {
        peersRef.current = peers;
    }, [peers]);
    // Frame dimensions of the LAST SENT frame — the coordinate space
    // inbound input maps through.
    const lastFrameDims = React.useRef<{ w: number; h: number; ox: number; oy: number }>({w: 0, h: 0, ox: 0, oy: 0});

    // ── The stream-quality targets (the engines' live knobs) ──────
    // The host's own defaults (Settings → Collaboration → Stream
    // defaults — each field may carry the "auto" sentinel, resolved
    // per engine/viewport at use time) fused with every ACTIVE guest
    // request (the guest popups' Stream menu) — max fps, max
    // resolution, sharpest tier: the stream is one broadcast, so
    // nobody's lower ask may degrade anyone else's picture.
    const resolveBaseline = useStableEvent((): RemoteStreamQualityWire => {
        const s = loadCollabSettings();
        const engine = engineRef.current;
        return {
            kind: "quality",
            fps: resolveStreamFps(s.streamFps, engine),
            resolution: resolveStreamResolution(
                s.streamResolution,
                typeof window === "undefined" ? 1280 : window.innerWidth
            ),
            quality: resolveStreamQuality(s.streamQuality, engine),
        };
    });
    const [streamTargets, setStreamTargets] = React.useState<RemoteStreamQualityWire>(() => resolveBaseline());
    const streamTargetsRef = React.useRef<RemoteStreamQualityWire>(streamTargets);
    const guestQualityRef = React.useRef<Map<string, RemoteStreamQualityWire>>(new Map());
    // The CSS channel's re-ship flag: a guest joined (never saw the
    // stylesheet) or reported a missed css frame (cssmiss) — the next
    // DOM capture re-sends the stylesheet alongside the frame stub.
    const cssReshipRef = React.useRef(false);
    // Whether the DOCKED-DEVTOOLS disclosure toast (issue #37 residual)
    // already fired this session — the honest one-time warning that the
    // screen engine's cursor math is skewed while a panel insets the
    // window. A ref (not state): only the toast path reads it.
    const devtoolsToastShownRef = React.useRef(false);

    /** Recompute the effective targets (a guest's Stream menu changed,
     *  a requester left, or the ENGINE switched — the "auto" sentinels
     *  resolve per engine) — the engines read the ref live, and the
     *  "praxam:collab-stream" event nudges a fresh capture so the tier
     *  change (fonts / JPEG quality) lands in the next frame. */
    const recomputeStreamTargets = useStableEvent(() => {
        // TIER POLICY (#11) — guests' tier asks only escalate beyond the
        // host's own default when the host opted in; the cheap axes
        // (fps, resolution) always merge by max.
        const allowTier = loadCollabSettings().guestTierEscalation === true;
        const next = mergeStreamTargets(resolveBaseline(), Array.from(guestQualityRef.current.values()), allowTier);
        const prev = streamTargetsRef.current;
        if (next.fps !== prev.fps || next.resolution !== prev.resolution || next.quality !== prev.quality) {
            streamTargetsRef.current = next;
            setStreamTargets(next);
            try {
                window.dispatchEvent(new CustomEvent("praxam:collab-stream"));
            } catch {
                /* detached — the next scheduled read picks it up */
            }
        }
    });

    // A fresh room resets the session mode to the host's creation pick.
    React.useEffect(() => {
        sessionModeRef.current = createModeRef.current;
        setSessionMode(createModeRef.current);
    }, [room]);

    // Identity + settings hydrate once on mount (client-only).
    React.useEffect(() => {
        const identity = loadCollabIdentity();
        const settings = loadCollabSettings();
        setSelf({
            id: identity.id,
            name: settings.displayName || identity.name,
            color: settings.cursorColor || identity.color,
        });
    }, []);

    // A changed roomPassword prop means a NEW room.
    React.useEffect(() => {
        setPasswordAttempt({value: roomPassword ?? initialJoinPassword ?? "", nonce: 0});
        setRoomPasswordNow(roomPassword ?? null);
        setPasswordRotated(false);
        setPasswordPrompt(false);
        setPwDraft("");
        setCapacity(null);
        setSessionFull(null);
        setActionFeed([]);
        setWaitingForHost(false);
        setUnreachableNotice(false);
    }, [roomPassword, initialJoinPassword]);

    const notifyPeers = useStableEvent((list: CollabPeer[]) => {
        onPeers?.(list);
    });

    // Report this connection's ROLE once per mount.
    const notifyRole = useStableEvent((host: boolean) => {
        onRoleChange?.(host);
    });
    React.useEffect(() => {
        notifyRole(roomPassword !== undefined);
    }, [notifyRole, roomPassword]);

    // Fan the peers list out to the page whenever it changes.
    React.useEffect(() => {
        notifyPeers(
            peers.map((p) => ({
                id: p.id,
                name: p.name,
                color: p.color,
                ...(p.action ? {action: {...p.action}} : {}),
            }))
        );
    }, [peers, notifyPeers]);

    // Whether EVERY connected peer has confirmed AES capability.
    React.useEffect(() => {
        peersAeadRef.current =
            peers.length > 0 && peers.every((p) => p.aead === true);
    }, [peers]);

    /* ── Transport: one EventSource + POST relay while open ───────── */

    React.useEffect(() => {
        if (!open || !self) return;
        const user = self;
        let es: EventSource | null = null;
        let attempts = 0;
        let retryTimer: number | undefined;
        let intentionalClose = false;
        let disposed = false;
        let gotHello = false;
        roomKeyRef.current = null;

        const pw = passwordAttempt.value;

        const post = (action: string, payload?: unknown) => {
            void fetch("/api/collab", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({room, action, user, password: pw, payload}),
            }).catch(() => {
                /* relay is best-effort — the reconnect ladder re-syncs state */
            });
        };

        const handleEvent = (raw: string) => {
            let ev: SseEvent;
            try {
                ev = JSON.parse(raw) as SseEvent;
            } catch {
                return; // malformed frame — ignore
            }
            if (typeof ev?.kind !== "string") return;
            switch (ev.kind) {
                case "hello":
                    gotHello = true;
                    roomGuestPermissionRef.current = ev.guestPermission === "read" ? "read" : "edit";
                    setRoomGuestPermission(roomGuestPermissionRef.current);
                    sessionModeRef.current = ev.mode === "individual" ? "individual" : "mirror";
                    setSessionMode(sessionModeRef.current);
                    // Announce THIS page's crypto capability immediately.
                    post("presence", {kind: "cryptocap", aead: supportsAesGcm()});
                    setPasswordPrompt(false);
                    setSessionFull(null);
                    setWaitingForHost(false);
                    setUnreachableNotice(false);
                    if (isFiniteInt(ev.maxUsers) && isFiniteInt(ev.participants)) {
                        setCapacity({max: ev.maxUsers, participants: ev.participants});
                    }
                    setPeers(
                        (ev.peers ?? [])
                            .filter((p) => p.id !== user.id)
                            .map((p) => ({id: p.id, name: p.name, color: p.color}))
                    );
                    if (typeof ev.secret === "string" && ev.secret.length > 0) {
                        roomSecretRef.current = ev.secret;
                        roomKeyRef.current = null;
                        void deriveRoomKey(ev.secret).then((key) => {
                            if (!disposed) roomKeyRef.current = key;
                        });
                    }
                    break;
                case "join":
                    if (ev.user.id !== user.id) {
                        setPeers((prev) =>
                            prev.some((p) => p.id === ev.user.id)
                                ? prev
                                : [
                                    ...prev,
                                    {id: ev.user.id, name: ev.user.name, color: ev.user.color},
                                ]
                        );
                        post("presence", {kind: "cryptocap", aead: supportsAesGcm()});
                        dispatchRosterEvent("praxam:collab-peer-join", ev.user);
                        // The newcomer never saw the session's stylesheet
                        // (the CSS channel ships it only on change) — flag
                        // a re-ship so their first frames render styled.
                        cssReshipRef.current = true;
                        try {
                            window.dispatchEvent(new CustomEvent("praxam:collab-cssmiss"));
                        } catch {
                            /* detached — the heartbeat covers it */
                        }
                    }
                    break;
                case "leave":
                    setPeers((prev) => prev.filter((p) => p.id !== ev.user.id));
                    setGuestCursors((prev) => prev.filter((c) => c.id !== ev.user.id));
                    // Their stream-quality request leaves with them — the
                    // effective targets recompute without the departed ask.
                    if (guestQualityRef.current.delete(ev.user.id)) recomputeStreamTargets();
                    dispatchRosterEvent("praxam:collab-peer-leave", ev.user);
                    break;
                case "presence": {
                    const payload = ev.payload;
                    if (!payload || payload.user.id === user.id) break;
                    setPeers((prev) => {
                        const idx = prev.findIndex((p) => p.id === payload.user.id);
                        const base: PeerState =
                            idx >= 0
                                ? prev[idx]
                                : {id: payload.user.id, name: payload.user.name, color: payload.user.color};
                        const next: PeerState = {
                            ...base,
                            name: payload.user.name,
                            color: payload.user.color,
                        };
                        if (payload.kind === "uiaction") {
                            next.action = {label: payload.label, at: Date.now()};
                            setActionFeed((feedPrev) =>
                                [
                                    {user: payload.user, label: payload.label, at: Date.now()},
                                    ...feedPrev,
                                ].slice(0, ACTION_FEED_MAX)
                            );
                            try {
                                window.dispatchEvent(
                                    new CustomEvent("praxam:collab-peer-action", {
                                        detail: {
                                            user: payload.user,
                                            color: payload.user.color,
                                            label: payload.label,
                                        },
                                    })
                                );
                            } catch {
                                /* feed is best-effort */
                            }
                        } else if (payload.kind === "cryptocap") {
                            next.aead = payload.aead === true;
                        } else if (payload.kind === "cssmiss") {
                            // A guest missed the stylesheet a stub frame
                            // referenced (a dropped frame — the relay skips
                            // frames for a backed-up pipe). Flag a re-ship:
                            // the next DOM capture carries the CSS again.
                            // The HOST is the consumer; the event reaches
                            // the capture loop even while the DOM engine is
                            // idle (nothing mutates a quiet screen).
                            cssReshipRef.current = true;
                            try {
                                window.dispatchEvent(new CustomEvent("praxam:collab-cssmiss"));
                            } catch {
                                /* detached — the heartbeat covers it */
                            }
                        } else if (payload.kind === "quality") {
                            // A guest's Stream menu changed — validate,
                            // remember the request, re-derive the engine
                            // knobs (fps / resolution / tier) at once.
                            const parsed = parseRemoteQuality(payload);
                            if (parsed) {
                                guestQualityRef.current.set(payload.user.id, parsed);
                                recomputeStreamTargets();
                            }
                        } else if (payload.kind === "ping") {
                            // LIVE LINK TELEMETRY (#20) — the HOST echoes
                            // the guest's own timestamp back as a pong so
                            // the guest measures rtt + jitter in-app.
                            if (isHost && typeof payload.t === "number") {
                                post("presence", {kind: "pong", t: payload.t});
                            }
                        } else if (payload.kind === "scopereq") {
                            // GUEST SCOPE REQUEST (#19) — a guest asks for
                            // the OTHER mirror scope; the host applies it
                            // when its settings allow guest scope requests
                            // (the mirror scope used to be host-global with
                            // no guest path to ask).
                            if (isHost && (payload.scope === "content" || payload.scope === "app")) {
                                const settingsNow = loadCollabSettings();
                                if (settingsNow.allowGuestScopeRequests !== false) {
                                    try {
                                        window.dispatchEvent(new CustomEvent("praxam:collab-scope", {detail: {scope: payload.scope}}));
                                    } catch {
                                        /* detached — the next capture keeps the old scope */
                                    }
                                }
                            }
                        }
                        const copy = prev.slice();
                        if (idx >= 0) copy[idx] = next;
                        else copy.push(next);
                        return copy;
                    });
                    break;
                }
                case "op": {
                    const payload = ev.payload;
                    if (!payload || payload.user.id === user.id) break;
                    // Guest INPUT: the host is the executor — unseal,
                    // validate, map into this viewport, inject.
                    if (payload.kind === "input") {
                        if (!isHost) break; // only the host injects
                        if (!isEncryptedOp(payload.data)) break;
                        const key = roomKeyRef.current;
                        if (!key && !roomSecretRef.current) break;
                        void openOp(key, roomSecretRef.current, payload.data)
                            .then((plain) => {
                                if (plain === null || disposed) return;
                                let raw: unknown;
                                try {
                                    raw = JSON.parse(plain);
                                } catch {
                                    return;
                                }
                                const op = parseRemoteInput(raw);
                                if (!op) return;
                                // The frame's coordinate space → this viewport.
                                const dims = lastFrameDims.current;
                                const injected = injectRemoteInput(op, {
                                    frameWidth: dims.w || window.innerWidth,
                                    frameHeight: dims.h || window.innerHeight,
                                    frameOriginX: dims.ox,
                                    frameOriginY: dims.oy,
                                    engine: engineRef.current,
                                    // PER-GUEST flood buckets + the destructive-click
                                    // gate's setting (see remote-input.ts).
                                    senderId: payload.user.id,
                                    senderName: payload.user.name,
                                    guardDestructive: loadCollabSettings().confirmDestructiveGuestClicks !== false
                                });
                                if (!injected) return;
                                // The ghost cursor + the friendly label.
                                if (op.type === "pointer" || op.type === "click" || op.type === "dblclick" || op.type === "contextmenu") {
                                    const x = op.x ?? 0;
                                    const y = op.y ?? 0;
                                    // The ghost cursor uses the SAME engine-aware mapping the
                                    // injector uses — the old raw innerWidth/frame scale
                                    // painted it proportionally off the injected point (the
                                    // twin of the click-offset bug).
                                    const dims2 = lastFrameDims.current;
                                    const scaled = mapFrameToHost(
                                        x, y,
                                        dims2.w || window.innerWidth,
                                        dims2.h || window.innerHeight,
                                        window.innerWidth,
                                        window.innerHeight,
                                        engineRef.current,
                                        dims2.ox,
                                        dims2.oy
                                    );
                                    setGuestCursors((prev) => {
                                        const rest = prev.filter((c) => c.id !== payload.user.id);
                                        return [
                                            ...rest,
                                            {id: payload.user.id, name: payload.user.name, color: payload.user.color, x: scaled.x, y: scaled.y, at: Date.now()},
                                        ].slice(-16);
                                    });
                                }
                                try {
                                    window.dispatchEvent(
                                        new CustomEvent("praxam:collab-peer-action", {
                                            detail: {
                                                user: payload.user,
                                                color: payload.user.color,
                                                label: describeRemoteInput(op),
                                            },
                                        })
                                    );
                                } catch {
                                    /* feed is best-effort */
                                }
                            })
                            .catch(() => {
                                /* undecryptable — skip */
                            });
                    }
                    // Host-side frames we never receive (the relay
                    // excludes the sender); a joiner-mounted IDE ignores.
                    break;
                }
                case "password":
                    // Rotation frame — every AUTHENTICATED participant
                    // receives the fresh door password now (the host's
                    // card updates live; guests' share surfaces refresh).
                    if (isHost && typeof ev.password === "string" && ev.password.length > 0) {
                        setRoomPasswordNow(ev.password);
                        setPasswordRotated(true);
                    } else if (!isHost && typeof ev.password === "string" && ev.password.length > 0) {
                        rememberLiveSession(room, ev.password, false);
                    }
                    break;
                case "secret":
                    // The room's CONTENT key rotated (host reconnect) —
                    // every client re-derives its AES-GCM room key at
                    // once; frames sealed before the rotation are
                    // undecryptable by design (an old dump decrypts
                    // nothing of the ongoing session).
                    if (typeof ev.secret === "string" && ev.secret.length > 0) {
                        roomSecretRef.current = ev.secret;
                        roomKeyRef.current = null;
                        void deriveRoomKey(ev.secret).then((key) => {
                            if (!disposed) roomKeyRef.current = key;
                        });
                    }
                    break;
                case "mode":
                    // The host switched the interaction mode LIVE.
                    sessionModeRef.current = ev.mode === "individual" ? "individual" : "mirror";
                    setSessionMode(sessionModeRef.current);
                    break;
            }
        };

        const connect = () => {
            if (disposed) return;
            setStatus(attempts === 0 ? "connecting" : "reconnecting");
            // The API access token rides a query param — EventSource
            // cannot set the Authorization header the guard expects.
            const url =
                `/api/collab?room=${encodeURIComponent(room)}` +
                `&uid=${encodeURIComponent(user.id)}` +
                `&name=${encodeURIComponent(user.name)}` +
                `&color=${encodeURIComponent(user.color)}` +
                `&pw=${encodeURIComponent(pw)}` +
                `&rot=${Math.max(0, Math.round(rotationMinutes ?? 0))}` +
                `&max=${Math.max(2, Math.min(16, Math.round(maxUsers ?? 8)))}` +
                `&perm=${guestPermission === "read" ? "read" : "edit"}` +
                `&mode=${sessionModeRef.current === "individual" ? "individual" : "mirror"}`;
            // NOTE (#96): the server-wide API token used to ride this
            // URL as &token=... — a query param leaks into server logs
            // and browser history. The /api/collab subtree is exempt
            // from the token wall in src/proxy.ts (the room's own door
            // password is its auth), so the token is simply NOT sent.
            gotHello = false;
            es = new EventSource(url);
            es.onopen = () => {
                if (disposed) {
                    es?.close();
                    return;
                }
                attempts = 0;
                setStatus("connected");
                post("join");
            };
            es.onmessage = (msg) => handleEvent(msg.data);
            es.onerror = () => {
                if (intentionalClose || disposed) return;
                es?.close();
                es = null;
                if (!gotHello) {
                    void (async () => {
                        let probeJson: {
                            full?: boolean;
                            exists?: boolean;
                        } | null = null;
                        let probeReachedServer = false;
                        try {
                            const probeRes = await fetch(
                                `/api/collab?room=${encodeURIComponent(room)}&probe=1&pw=${encodeURIComponent(pw)}`
                            );
                            probeReachedServer = true;
                            probeJson = (await probeRes.json()) as { full?: boolean; exists?: boolean };
                        } catch {
                            probeReachedServer = false;
                        }
                        if (probeReachedServer && probeJson?.full) {
                            setSessionFull({
                                max: (probeJson as { maxUsers?: number }).maxUsers ?? 8,
                                participants: (probeJson as { participants?: number }).participants ?? 0,
                            });
                            setStatus("offline");
                            setCardOpen(true);
                            return;
                        }
                        if (probeReachedServer && probeJson && probeJson.exists === false) {
                            setWaitingForHost(true);
                            if (attempts < MAX_RETRY_ATTEMPTS) {
                                attempts += 1;
                                setStatus("reconnecting");
                                retryTimer = window.setTimeout(connect, RETRY_DELAY_MS);
                                return;
                            }
                            setStatus("offline");
                            setCardOpen(true);
                            return;
                        }
                        if (!probeReachedServer) {
                            setUnreachableNotice(true);
                            setStatus("offline");
                            setCardOpen(true);
                            return;
                        }
                        setStatus("offline");
                        setPwDraft(pw);
                        setPasswordPrompt(true);
                        setCardOpen(true);
                    })();
                    return;
                }
                if (attempts >= MAX_RETRY_ATTEMPTS) {
                    setStatus("offline");
                    return;
                }
                attempts += 1;
                setStatus("reconnecting");
                retryTimer = window.setTimeout(connect, RETRY_DELAY_MS);
            };
        };

        setPeers([]);
        setStatus("connecting");
        connect();

        return () => {
            disposed = true;
            intentionalClose = true;
            if (retryTimer !== undefined) window.clearTimeout(retryTimer);
            post("leave");
            es?.close();
            roomKeyRef.current = null;
            setPeers([]);
            setStatus("connecting");
        };
    }, [open, room, self, passwordAttempt, rotationMinutes, maxUsers, guestPermission, isHost, recomputeStreamTargets]);

    /* ── The remote display engine (HOST): frame streaming ──────── */

    React.useEffect(() => {
        if (!open || !self || !isHost) return;
        const settings = loadCollabSettings();
        // The DOM engine's MIRROR SCOPE (Settings → Collaboration → DOM
        // mirror scope; default "content"):
        //   content — the WORKSPACE region (editor + output panels —
        // [data-screenshot-root]) serialized as clean themeless HTML:
        // no host theme classes/vars, no whole-page CSS, no IDE chrome
        // around it. "the (DOM frame) mirroring is not too accurate; it
        // should view without themes/design — like html only; not
        // everything mirrored" — AND the far smaller subtree makes the
        // capture visibly cheaper (the "also slower than the other
        // option" report).
        //   app — document.body: the app shell PLUS every body-level
        // portal overlay (open dialogs, menus, popovers, toasts, the
        // host's theme) — the full remote-desktop mirror.
        let mirrorScope: "content" | "app" = settings.domScope === "app" ? "app" : "content";
        // GUEST SCOPE REQUESTS (#19) — a guest's scopereq presence (the
        // popup's View menu) flips the LIVE capture root when the host's
        // settings allow it; the change lands on the very next capture
        // (the capturer callback + every scope consumer read the local).
        const onScopeRequest = (e: Event) => {
            if (stopped) return;
            const detail = (e as CustomEvent<{scope?: string}>).detail;
            if (detail?.scope !== "content" && detail?.scope !== "app") return;
            if (mirrorScope === detail.scope) return;
            mirrorScope = detail.scope;
            domCapturer.reset();
            scheduleCapture(0);
        };
        window.addEventListener("praxam:collab-scope", onScopeRequest);
        const domCapturer = new DomFrameCapturer(() => {
            if (mirrorScope === "content") {
                // The WORKSPACE region only — NO document.body fallback:
                // when the root is (briefly) missing, mirroring the whole
                // app shell with plain styling still on shipped the entire
                // IDE unstyled ("not everything mirrored"). Returning null
                // skips the frame; the next real capture re-streams. (The
                // welcome screen carries data-screenshot-root itself, so
                // even a blank workspace keeps its content region.)
                return document.querySelector("[data-screenshot-root]");
            }
            return document.body;
        });
        const screenCapturer = new ScreenFrameCapturer();
        let seq = 0;
        // The rolling ship-time window behind the fps moving average (#12).
        const shipTimes: number[] = [];
        let inFlight = 0;
        let dirtyAfterFlight = false;
        let captureTimer: number | undefined;
        let screenTimer: number | undefined;
        let observer: MutationObserver | null = null;
        let stopped = false;
        // The CSS channel's ship state: the hash of the stylesheet the
        // guests were last sent ("" = nothing shipped yet — the first
        // frame always carries the stylesheet).
        let shippedCssHash = "";
        // Whether the last DOM capture hit the serialization walk cap —
        // rides the frame meta so guests can badge "Simplified mirror".
        let lastFrameCapped = false;
        // The audio chunk counter (RemoteAudioChunk.Seq) — resets whenever
        // the screen engine (re)starts its recorder.
        let audioSeq = 0;
        const hostPointer = {x: 0, y: 0};
        const user = self;
        const pw = passwordAttempt.value;

        // The engines' live knobs — read the MERGED stream targets (the
        // host defaults + every active guest request) at each use, so a
        // Stream-menu change lands on the very next capture/tick. The DOM
        // engine's minimum spacing now honors the fps CAP too (scaled off
        // the tier's baseline — the old domMinInterval() ignored fps
        // entirely, which is why the Stream menu's fps picker looked dead
        // while the DOM engine was streaming).
        /* CONGESTION-ADAPTED TIER — "no automatic bandwidth adaptation
         * (quality tiers are manual; no congestion-triggered downgrade)".
         * Every frame POST's round trip feeds a small rolling window; a
         * sustained slow relay (avg > 1.1 s over the window) steps the
         * EFFECTIVE tier down (sharp → balanced → fast), a healthy one
         * (avg < 450 ms) steps it back up toward the user's choice. The
         * override is session-local — the Settings value is untouched. */
        const TIER_ORDER: Array<"sharp" | "balanced" | "fast"> = ["fast", "balanced", "sharp"];
        let postRtts: number[] = [];
        let adaptiveTier: "sharp" | "balanced" | "fast" | null = null;
        const effectiveQuality = (): "sharp" | "balanced" | "fast" => {
            const userTier = streamTargetsRef.current.quality;
            if (adaptiveTier === null) return userTier;
            // Never EXCEED the user's ask — only adapt downward / back up
            // toward it.
            return TIER_ORDER.indexOf(adaptiveTier) > TIER_ORDER.indexOf(userTier) ? userTier : adaptiveTier;
        };
        const notePostRtt = (ms: number) => {
            postRtts.push(ms);
            if (postRtts.length > 6) postRtts = postRtts.slice(-6);
            if (postRtts.length < 4) return;
            const avg = postRtts.reduce((a, b) => a + b, 0) / postRtts.length;
            const current = effectiveQuality();
            if (avg > 1_100 && current !== "fast") {
                adaptiveTier = TIER_ORDER[Math.max(0, TIER_ORDER.indexOf(current) - 1)];
                postRtts = [];
            } else if (avg < 450 && adaptiveTier !== null && current !== streamTargetsRef.current.quality) {
                adaptiveTier = TIER_ORDER[Math.min(TIER_ORDER.length - 1, TIER_ORDER.indexOf(current) + 1)];
                if (effectiveQuality() === streamTargetsRef.current.quality) adaptiveTier = null;
                postRtts = [];
            }
        };
        /* CONTENT-SCOPE CADENCE — the plain-HTML workspace subtree the DOM
         * engine serializes in content scope is a few dozen elements and a
         * ~2 KB deflated frame: run at ONE QUARTER the tier baseline with
         * the 40 ms content floor, so typing/scrolling streams at up to
         * ~25 fps instead of ~6 (the "is also slower than the other
         * option" report, and the "flickering in the DOM like refreshing
         * the DOM not smooth" feel — fewer, bigger picture steps read as
         * slow flickers; quartering puts even the sharp tier at the 75 ms
         * spacing, where the old half kept it at 150 ms ≈ 6-7 fps).
         * APP scope keeps the full tier baseline + the 80 ms floor:
         * whole-shell captures are the expensive ones. */
        const domMinInterval = () => {
            const tierMs = REMOTE_QUALITY_TIERS[effectiveQuality()].domMinIntervalMs;
            const baseMs = mirrorScope === "content" ? Math.ceil(tierMs / 4) : tierMs;
            return domEngineIntervalMs(baseMs, streamTargetsRef.current.fps, DOM_CONTENT_INTERVAL_FLOOR_MS);
        };
        const screenJpegQuality = () => REMOTE_QUALITY_TIERS[effectiveQuality()].jpegQuality ?? SCREEN_JPEG_FALLBACK_QUALITY;
        const screenTargetWidth = () => streamTargetsRef.current.resolution;

        // Warm the CSS + image caches once (the first frame then ships
        // at steady-state cost).
        void primeCaptureCaches().then(() => {
            if (stopped) return;
            scheduleCapture(0);
        });

        /** POST the session envelope. `awaited` — frame posts WAIT for
         *  the relay's answer and ride the shipFrame inFlight gate:
         *  while every frame POST slot is busy, every newer capture
         *  coalesces into dirtyAfterFlight and only the LATEST state
         *  ships next. The old fire-and-forget POSTs queued unboundedly
         *  in the browser's connection pool whenever the relay or uplink
         *  was slower than the capture cadence — the stream lagged ever
         *  further behind (the "collaboration is very slow" report, on
         *  BOTH engines). */
        const post = (action: string, payload?: unknown, awaited = false) => {
            const req = fetch("/api/collab", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({room, action, user, password: pw, payload}),
            }).catch(() => {
                /* relay best-effort */
            });
            return awaited ? req : void req;
        };

        /** Ship one frame (seal + compress + POST), coalescing when every POST slot is busy — the latest captured state wins. THE PIPELINE IS TWO DEEP: one awaited POST caps the stream at 1000/RTT fps (a 150 ms round trip ≈ 7 fps), two concurrent slots double the ceiling and anything newer coalesces — the guest's seq guard drops late older frames. THE CSS CHANNEL: DOM frames ship as SVG stubs + a styleHash; the stylesheet text (`cssData`) rides only when it changed, a guest joined, or a cssmiss re-ship was asked; an oversized-to-seal sheet is stitched into the frame itself (the legacy self-contained shape). */
        const shipFrame = async (
            text: string,
            fmt: "svg" | "jpeg",
            w: number,
            h: number,
            fromEngine: RemoteCaptureEngine,
            css?: {text: string; hash: string},
            frameOriginX = 0,
            frameOriginY = 0
        ) => {
            // ENGINE-AWARE DEPTH (see FRAME_POST_PIPELINE_DOM): the DOM
            // engine's small deflated frames get the deeper pipeline;
            // the screen engine's JPEGs keep the conservative two.
            const pipelineDepth = fromEngine === "dom" ? FRAME_POST_PIPELINE_DOM : FRAME_POST_PIPELINE;
            if (inFlight >= pipelineDepth) {
                dirtyAfterFlight = true;
                return;
            }
            if (text.length > REMOTE_FRAME_MAX_CHARS) return; // never relayed anyway
            // Sequence at ENTRY, before any await: two concurrent
            // shipFrames interleave their async work, and the NEWER
            // capture must always carry the higher seq.
            inFlight += 1;
            seq += 1;
            const mySeq = seq;
            try {
                // Decide the CSS channel: too-large-to-seal stylesheets
                // fall back to a self-contained (stitched) frame.
                let cssText: string | undefined;
                let styleHash: string | undefined;
                let frameText = text;
                if (css && (css.text.length * 4) / 3 + 128 <= REMOTE_FRAME_CSS_MAX_CHARS) {
                    cssText = css.text;
                    styleHash = css.hash;
                } else if (css) {
                    frameText = stitchFrameCss(text, css.text);
                }
                let enc: "z" | "p" = "p";
                let payload = frameText;
                let cssData: string | undefined;
                if (fmt === "svg") {
                    const compressed = await compressFrameText(frameText);
                    const compressedCss = cssText !== undefined ? await compressFrameText(cssText) : null;
                    // The wire's single `enc` describes BOTH payloads —
                    // compress both or neither (the guest decodes cssData
                    // with the same codec it decodes data with).
                    if (
                        compressed && compressed.length < frameText.length &&
                        (cssText === undefined || (compressedCss !== null && compressedCss.length < cssText.length))
                    ) {
                        enc = "z";
                        payload = compressed;
                        if (cssText !== undefined && compressedCss !== null) cssData = compressedCss;
                    } else if (cssText !== undefined) {
                        cssData = cssText;
                    }
                }
                const key = peersAeadRef.current ? roomKeyRef.current : null;
                if (!key && !roomSecretRef.current) return;
                const wrapped = await sealOp(key, roomSecretRef.current, payload);
                if (!wrapped) return;
                let wrappedCss: string | undefined;
                if (cssData !== undefined) {
                    wrappedCss = (await sealOp(key, roomSecretRef.current, cssData)) ?? undefined;
                    if (!wrappedCss) return; // the guests' cache would never fill
                }
                if (styleHash !== undefined) shippedCssHash = styleHash;
                lastFrameDims.current = {w, h, ox: frameOriginX, oy: frameOriginY};
                // The host pointer rides FRAME-RELATIVE: the capture root
                // (content scope) starts at (originX, originY) in client
                // space, so a client-space cursor inside the region is
                // (cx − originX, cy − originY) in frame space. Shipping raw
                // client coords painted the guest's mirrored host arrow
                // DOWN-RIGHT of the host's real cursor — the second,
                // drifting "mouse" in the two-mice report. Outside the
                // region (over the sidebar / menus) the arrow is clamped
                // to the frame edge instead of floating in the margin.
                // CURSOR VISIBILITY - a host pointer OUTSIDE the mirrored
                // region (over the sidebar / menus / another monitor) hides
                // the guest's arrow entirely instead of CLAMPING it to the
                // frame edge, where it used to sit like a stuck pointer.
                const pointerInside =
                    hostPointer.x >= frameOriginX && hostPointer.x <= frameOriginX + w &&
                    hostPointer.y >= frameOriginY && hostPointer.y <= frameOriginY + h;
                const frameCx = Math.round(Math.max(0, Math.min(w, hostPointer.x - frameOriginX)));
                const frameCy = Math.round(Math.max(0, Math.min(h, hostPointer.y - frameOriginY)));
                const postStartedAt = performance.now();
                await post("op", {
                    kind: "frame",
                    data: wrapped,
                    ...(wrappedCss !== undefined ? {cssData: wrappedCss} : {}),
                    ...(styleHash !== undefined ? {styleHash} : {}),
                    fmt,
                    enc,
                    w,
                    h,
                    ox: Math.round(frameOriginX),
                    oy: Math.round(frameOriginY),
                    seq: mySeq,
                    ...(pointerInside && (hostPointer.x > 0 || hostPointer.y > 0) ? {cx: frameCx, cy: frameCy} : {}),
                    engine: fromEngine,
                    // MIRROR SCOPE + WALK CAP - the guest popup's badges
                    // ("Workspace content" vs "Whole app"; "Simplified
                    // mirror" when the serialization walk hit its cap).
                    ...(fromEngine === "dom" ? {scope: mirrorScope} : {}),
                    ...(fromEngine === "dom" && lastFrameCapped ? {capped: true} : {}),
                    // NON-STANDARD WINDOW CHROME (issue #37 residual) — a
                    // docked DevTools/side panel insets the viewport and
                    // skews the screen engine's cursor math; the flag rides
                    // the frame meta so the guest badges "Cursor
                    // approximate". Evaluated LIVE per frame — the badge
                    // clears as soon as the host undocks/closes the panel.
                    ...(fromEngine === "screen" && HasNonStandardWindowChrome() ? {chromeSkew: true} : {}),
                }, true);
                // SESSION-REPLAY FRAME TRACK — every shipped frame is
                // announced to the window with its PRE-SEAL payload; the
                // Session Replay Studio's recorder (when armed) samples
                // these into the recording's watchable picture track. The
                // event fires on the WINDOW (never the network), is
                // reference-cheap, and carries exactly what a guest
                // decodes: payload + cssData + styleHash + enc/fmt/w/h.
                try {
                    window.dispatchEvent(new CustomEvent("praxam:collab-frame-sent", {
                        detail: {
                            fmt,
                            enc,
                            w,
                            h,
                            data: payload,
                            ...(cssData !== undefined ? {cssData} : {}),
                            ...(styleHash !== undefined ? {styleHash} : {}),
                        },
                    }));
                } catch {
                    /* the recorder (if any) sees one fewer frame — never fatal */
                }
                // RTT accounting — the awaited POST resolved; the plain
                // Promise.resolve wrap keeps the union return honest.
                await Promise.resolve().then(() => notePostRtt(performance.now() - postStartedAt));
                const now = Date.now();
                // TRUE MOVING AVERAGE (#12) — the old 1000/max(80, delta)
                // read one inter-frame gap as the whole cadence and
                // over-reported after every pause (2 s idle + one frame
                // showed 12 fps). The rolling 5 s window counts frames
                // over elapsed time (computeFpsEma, pure + unit-tested).
                shipTimes.push(now);
                while (shipTimes.length > 0 && now - shipTimes[0] > 5_000) shipTimes.shift();
                setStreamStats((prev) => ({
                    fps: Math.round(computeFpsEma(shipTimes, now)),
                    lastBytes: wrapped.length,
                    frames: prev.frames + 1,
                    at: now,
                }));
            } finally {
                inFlight -= 1;
                if (dirtyAfterFlight && inFlight < pipelineDepth) {
                    dirtyAfterFlight = false;
                    scheduleCapture(domMinInterval());
                }
            }
        };

        /** Ship one MediaRecorder chunk of the screen share's AUDIO (issue #33) as its own DISTINCT droppable op kind — never in the at-rest frame cache, never a praxam:collab-frame-sent event (session replay records pictures only), never on the frame pipeline's in-flight gates. The chunk's base64 body is AES-GCM sealed like every op; the fire-and-forget POST is deliberate. */
        const shipAudioChunk = async (blob: Blob, mime: string) => {
            if (stopped) return;
            if (blob.size === 0) return;
            const key = peersAeadRef.current ? roomKeyRef.current : null;
            if (!key && !roomSecretRef.current) return;
            let data = "";
            try {
                // Chunked btoa — a single string spread of tens of KB
                // would blow the argument limit.
                const bytes = new Uint8Array(await blob.arrayBuffer());
                let binary = "";
                const CHUNK = 0x8000;
                for (let i = 0; i < bytes.length; i += CHUNK) {
                    binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
                }
                data = btoa(binary);
            } catch {
                return;
            }
            const wrapped = await sealOp(key, roomSecretRef.current, data);
            if (!wrapped) return;
            audioSeq += 1;
            void post("op", {Kind: "audio", Mime: mime, Seq: audioSeq, Data: wrapped} satisfies RemoteAudioChunk);
            // SESSION-REPLAY AUDIO TRACK (#14) — every shipped chunk is
            // announced on the window (never the network) with its
            // PRE-SEAL base64 payload; the Session Replay Studio's
            // recorder (when armed) samples these into the recording's
            // audio track. Replays used to carry pictures only — audio,
            // pointers and input labels were missing.
            try {
                window.dispatchEvent(new CustomEvent("praxam:collab-audio-sent", {
                    detail: {mime, seq: audioSeq, data},
                }));
            } catch {
                /* the recorder (if any) sees one fewer chunk — never fatal */
            }
        };

        /** Run one DOM capture — only when guests are watching, only
         *  when the serialization or the stylesheet actually changed.
         *  The tier decides whether the webfonts ride the frame
         *  ("sharp"); the stylesheet rides the CSS channel (once per
         *  change, plus on every cssmiss re-ship ask and the session's
         *  first frame). */
        const runDomCapture = async () => {
            if (stopped || engineRef.current !== "dom") return;
            if (streamPausedRef.current) return; // host paused the stream (#15)
            if (peersRef.current.length === 0) return; // no audience
            const result = await domCapturer.capture({
                inlineFonts: REMOTE_QUALITY_TIERS[effectiveQuality()].inlineFonts,
                // Content scope ships the neutral baseline (plain) — the
                // app scope keeps the whole-page CSS + theme context.
                plain: mirrorScope === "content",
            });
            if (!result) return;
            const {frame, domChanged, cssChanged} = result;
            lastFrameCapped = frame.capped === true;
            const reship = cssReshipRef.current;
            if (!domChanged && !cssChanged && !reship) return;
            cssReshipRef.current = false;
            const css =
                cssChanged || reship || shippedCssHash !== frame.cssHash
                    ? {text: frame.css, hash: frame.cssHash}
                    : undefined;
            await shipFrame(frame.dom, "svg", frame.width, frame.height, "dom", css, frame.originX, frame.originY);
        };

        /** Schedule a capture with the minimum spacing (trailing
         *  edge kept — the newest visual state always ships). */
        const scheduleCapture = (delay: number) => {
            if (stopped) return;
            if (captureTimer !== undefined) return; // one pending is enough
            captureTimer = window.setTimeout(() => {
                captureTimer = undefined;
                void runDomCapture();
            }, delay);
        };

        // Visual change triggers: any DOM mutation, scroll (capture phase) or resize, spaced by the live quality tier. CHROME IS INVISIBLE: the data-collab-chrome subtree is stripped from every frame, so its mutations (guest pointer echoes, the session bar's own stats) never trigger a paid capture for nothing.
        observer = new MutationObserver((muts) => {
            if (engineRef.current !== "dom") return;
            for (const m of muts) {
                const el = m.target instanceof Element ? m.target : m.target.parentElement;
                if (el && el.closest("[data-collab-chrome]")) continue;
                scheduleCapture(domMinInterval());
                return;
            }
        });
        observer.observe(document.body, {
            subtree: true,
            childList: true,
            attributes: true,
            characterData: true,
        });
        const onScroll = () => {
            if (engineRef.current === "dom") scheduleCapture(domMinInterval());
        };
        window.addEventListener("scroll", onScroll, {capture: true, passive: true});
        const onResize = () => {
            if (engineRef.current !== "dom") return;
            // DEVTOOLS-DOCK / RESIZE COMPENSATION — docking or undocking
            // DevTools (and any window resize) moves the capture root's
            // viewport origin (ox/oy) AND the frame geometry; a guest click
            // in the debounce window mapped through the STALE origin landed
            // offset from where it pointed on their screen. The old fixed
            // 120 ms schedule also RACED the pending-capture gate (a
            // tier-spaced timer already pending swallowed the resize's
            // request outright — the re-origined frame could wait a full
            // tier interval). The pending timer is CANCELLED and the
            // re-origined frame is scheduled ~one frame out (16 ms — short
            // enough to outrun any guest click, long enough to coalesce a
            // drag-resize storm into one capture).
            if (captureTimer !== undefined) {
                window.clearTimeout(captureTimer);
                captureTimer = undefined;
            }
            scheduleCapture(16);
        };
        window.addEventListener("resize", onResize, {passive: true});

        // The idle heartbeat — timer-driven repaints mutate nothing we
        // observe (elapsed counters), so a slow probe keeps the stream
        // honest while idle.
        const heartbeatTimer = window.setInterval(() => {
            if (engineRef.current === "dom") scheduleCapture(0);
        }, DOM_FRAME_HEARTBEAT_MS);
        // ANIMATION-AWARE TRIGGER (#9) — CSS-only changes (spinners,
        // progress bars, pulsing toasts) mutate NOTHING the
        // MutationObserver sees; they used to wait for the 2.5 s idle
        // heartbeat ("CSS-animation-only changes wait for the
        // heartbeat"). animationstart/animationiteration bubble, fire
        // only while something is actually animating, and schedule a
        // tier-spaced capture — animated UI streams at the live cadence,
        // and the listener is silent the moment the animation ends.
        const onAnimationActivity = (e: AnimationEvent) => {
            if (engineRef.current !== "dom") return;
            const el = e.target instanceof Element ? e.target : null;
            if (el && el.closest("[data-collab-chrome]")) return;
            scheduleCapture(domMinInterval());
        };
        window.addEventListener("animationstart", onAnimationActivity, {passive: true});
        window.addEventListener("animationiteration", onAnimationActivity, {passive: true});
        // INPUT-EVENT TRIGGER — a React-CONTROLLED <textarea>/<input> carries
        // its live value as a DOM PROPERTY, not an attribute: every keystroke
        // in the editor's edit surface mutates NOTHING the MutationObserver
        // sees, so the DOM mirror sat FROZEN between 2.5 s heartbeats while
        // the host typed (the "collaboration is very slow" + "flickering in
        // the DOM like refreshing the DOM not smooth" report — the guest
        // jumped once per heartbeat instead of streaming). The `input` event
        // fires on EVERY real edit (captured at the window so editors that
        // stopPropagation at their root still count), and schedules the
        // tier-spaced capture — typing streams at the live cadence now.
        const onInputActivity = (e: Event) => {
            if (engineRef.current !== "dom") return;
            if (streamPausedRef.current) return;
            const el = e.target instanceof Element ? e.target : null;
            if (el && el.closest("[data-collab-chrome]")) return;
            scheduleCapture(domMinInterval());
        };
        window.addEventListener("input", onInputActivity, {capture: true, passive: true});

        // The host's own pointer rides every frame's metadata (the
        // popups draw the owner's cursor from it) — but ONLY the host's
        // PHYSICAL pointer. The pointermove events the injector
        // dispatches on behalf of guests are synthetic (isTrusted:
        // false): recording them would feed a moving guest's own
        // position back as the "host cursor", and the popup would paint
        // it right under the guest's local pointer — two mice moving in
        // lockstep, a true guest→host→guest echo loop (the report).
        //
        // LIVE POINTER PRESENCE — DOM frames ship only on visual change, so
        // a quiet screen + a moving host mouse left the guests' arrow
        // frozen or absent ("i don't see the cursors and when to move the
        // mouse"): a tiny throttled presence op now streams the host's
        // physical pointer in FRAME coordinates — the guests' arrows track
        // the owner's hand in real time even on an idle screen. The screen
        // engine skips it (its pixels carry the owner's real cursor).
        const lastPointerPostAt = {at: 0};
        /* POINTER SELF-HEAL (#5) — pointer ops ride the DROPPABLE relay
         * lane exactly like frames; a dropped op left the guests' arrow
         * stale until the next frame (a quiet screen ships none). A slow
         * 800 ms re-echo of the LAST position heals any single loss
         * within a beat — at a few dozen bytes, the cost is noise. */
        const lastPointerPos = {x: 0, y: 0, inside: false};
        const pointerHealTimer = window.setInterval(() => {
            if (stopped || streamPausedRef.current) return;
            if (engineRef.current !== "dom") return;
            if (peersRef.current.length === 0) return;
            if (!lastPointerPos.inside) return;
            lastPointerPostAt.at = 0; // bypass the move throttle for the echo
            shipPointerPresence(lastPointerPos.x, lastPointerPos.y, true);
        }, 800);
        const shipPointerPresence = (x: number, y: number, inside: boolean) => {
            if (peersRef.current.length === 0) return;
            if (engineRef.current !== "dom") return;
            if (streamPausedRef.current) return; // paused — no live pointer echo
            const now = Date.now();
            if (now - lastPointerPostAt.at < REMOTE_HOST_POINTER_POST_MS) return;
            lastPointerPostAt.at = now;
            const dims = lastFrameDims.current;
            const inRegion = x >= dims.ox && y >= dims.oy && x <= dims.ox + dims.w && y <= dims.oy + dims.h;
            lastPointerPos.x = x;
            lastPointerPos.y = y;
            lastPointerPos.inside = inside && inRegion;
            void post("presence", {kind: "pointer", x: inside ? Math.round(Math.max(0, x - dims.ox)) : 0, y: inside ? Math.round(Math.max(0, y - dims.oy)) : 0, inside: inside && inRegion});
            // SESSION-REPLAY POINTER TRACK (#14) — the host's live hand
            // positions ride the window event bus so an armed recorder
            // captures the owner's cursor trail between frames.
            try {
                window.dispatchEvent(new CustomEvent("praxam:collab-pointer-sent", {
                    detail: {x: inside ? Math.round(Math.max(0, x - dims.ox)) : 0, y: inside ? Math.round(Math.max(0, y - dims.oy)) : 0, inside: inside && inRegion},
                }));
            } catch {
                /* best-effort — the recorder samples what it can */
            }
        };
        const onPointerMove = (e: PointerEvent) => {
            if (!e.isTrusted) return;
            hostPointer.x = e.clientX;
            hostPointer.y = e.clientY;
            shipPointerPresence(hostPointer.x, hostPointer.y, true);
        };
        window.addEventListener("pointermove", onPointerMove, {passive: true});
        // Leaving the window (or the document losing focus) hides the
        // guests' arrow instead of freezing it at the last in-window spot.
        const onPointerLeave = (e: PointerEvent) => {
            if (!e.isTrusted) return;
            if (e.relatedTarget !== null) return;
            shipPointerPresence(0, 0, false);
        };
        const onWindowBlur = () => {
            if (stopped) return;
            shipPointerPresence(0, 0, false);
        };
        window.addEventListener("pointerout", onPointerLeave, {passive: true});
        window.addEventListener("blur", onWindowBlur, {passive: true});

        // The SCREEN engine's tick loop — a SELF-ADJUSTING setTimeout
        // chain: every tick re-reads the merged targets' fps, so a guest
        // raising their ask (or a requester leaving) retunes the cadence
        // without restarting anything.
        const screenTick = () => {
            if (stopped || engineRef.current !== "screen") return;
            if (streamPausedRef.current) return; // host paused the stream (#15)
            if (peersRef.current.length === 0) return;
            if (screenCapturer.ended) {
                // The user hit the browser's "stop sharing" bar — fall
                // back to the DOM engine automatically.
                switchEngine("dom", true);
                return;
            }
            const shot = screenCapturer.capture(screenTargetWidth(), screenJpegQuality());
            if (shot && shot.changed) {
                void shipFrame(shot.dataUrl, "jpeg", shot.w, shot.h, "screen");
            }
        };
        const scheduleScreenTick = () => {
            if (screenTimer !== undefined || stopped) return;
            const fps = Math.max(1, streamTargetsRef.current.fps);
            screenTimer = window.setTimeout(() => {
                screenTimer = undefined;
                screenTick();
                if (!stopped && engineRef.current === "screen") scheduleScreenTick();
            }, Math.round(1000 / fps));
        };
        const startScreenLoop = () => {
            scheduleScreenTick();
        };
        const stopScreenLoop = () => {
            if (screenTimer !== undefined) {
                window.clearTimeout(screenTimer);
                screenTimer = undefined;
            }
        };

        /** Live engine switch (the session card's buttons + the
         *  settings default at mount). Switching also RE-RESOLVES the
         *  stream targets — "auto" defaults resolve per engine (the
         *  DOM engine's fps cap/tier and the screen engine's differ),
         *  so the knobs follow the engine that is actually live. */
        const switchEngine = (next: RemoteCaptureEngine, silent: boolean) => {
            if (stopped) return;
            if (engineRef.current === next) return;
            if (next === "screen") {
                void screenCapturer.start(shareSystemAudioRef.current).then((ok) => {
                    if (stopped) return;
                    if (!ok) {
                        if (!silent) setEngine("dom");
                        return;
                    }
                    engineRef.current = "screen";
                    setEngine("screen");
                    // SYSTEM AUDIO (issue #33) — when the share grant
                    // included an audio track the capturer has ALREADY
                    // started its MediaRecorder (500 ms timeslices);
                    // wire each slice to the relay op path. The host
                    // never plays it — only the guests do.
                    const audio = screenCapturer.audio;
                    if (audio) {
                        audioSeq = 0;
                        audio.recorder.ondataavailable = (ev: BlobEvent) => {
                            if (!ev.data || ev.data.size === 0) return;
                            void shipAudioChunk(ev.data, audio.recorder.mimeType);
                        };
                    }
                    // DOCKED-DEVTOOLS DISCLOSURE (issue #37 residual) —
                    // a side/bottom-docked panel insets the viewport and
                    // silently skews the screen engine's cursor math; a
                    // one-time honest warning per session (the guest
                    // side badges it from the frames' chromeSkew flag).
                    if (HasNonStandardWindowChrome() && !devtoolsToastShownRef.current) {
                        devtoolsToastShownRef.current = true;
                        try {
                            toast({
                                title: "Mirrored cursor is approximate",
                                description: "DevTools or a docked panel is inset in the window — the mirrored cursor position may be slightly off. Undock/close it for exact tracking.",
                                variant: "warning",
                            });
                        } catch {
                            /* the toast store is best-effort */
                        }
                    }
                    domCapturer.reset();
                    recomputeStreamTargets();
                    startScreenLoop();
                });
                return;
            }
            screenCapturer.stop();
            stopScreenLoop();
            engineRef.current = "dom";
            setEngine("dom");
            domCapturer.reset();
            recomputeStreamTargets();
            scheduleCapture(0);
        };

        // The page/card dispatches "praxam:collab-engine" for the live
        // switch; the initial engine honors the settings default.
        const onEngineSwitch = (e: Event) => {
            const detail = (e as CustomEvent<{engine?: string}>).detail;
            if (detail?.engine === "screen") switchEngine("screen", false);
            else if (detail?.engine === "dom") switchEngine("dom", false);
        };
        window.addEventListener("praxam:collab-engine", onEngineSwitch);
        // SYSTEM-AUDIO TOGGLE — the card's checkbox dispatches this
        // when the host turns system audio OFF mid-share: the live
        // audio path dies immediately (recorder + track) while the
        // video frames continue. Re-enabling waits for the next share
        // grant (the toggle's hint says so).
        const onSystemAudioOff = () => {
            if (stopped) return;
            if (engineRef.current === "screen") screenCapturer.stopAudio();
        };
        window.addEventListener("praxam:collab-system-audio-off", onSystemAudioOff);
        // A Stream-menu change (merged targets moved) — the screen loop
        // re-reads the fps at its next scheduling, and the DOM engine
        // gets a fresh capture so a tier flip (fonts / cadence) lands
        // immediately instead of on the next mutation.
        const onStreamTargets = () => {
            if (stopped) return;
            if (engineRef.current === "dom") scheduleCapture(0);
        };
        window.addEventListener("praxam:collab-stream", onStreamTargets);
        // A CSS-channel re-ship ask (a guest's cssmiss presence, a
        // newcomer's join): the flag is already set by the sender —
        // this only nudges an immediate capture so the stylesheet
        // returns without waiting for the idle heartbeat (up to
        // 2.5 s) on an otherwise quiet screen.
        const onCssReship = () => {
            if (stopped) return;
            if (engineRef.current === "dom") scheduleCapture(0);
        };
        window.addEventListener("praxam:collab-cssmiss", onCssReship);
        // The initial engine from settings (screen requests the share
        // permission only when the session actually starts hosting).
        if (settings.displayEngine === "screen") {
            // Defer one tick so the effect's cleanup wiring is complete.
            window.setTimeout(() => switchEngine("screen", false), 50);
        }

        return () => {
            stopped = true;
            observer?.disconnect();
            if (captureTimer !== undefined) window.clearTimeout(captureTimer);
            if (heartbeatTimer !== undefined) window.clearInterval(heartbeatTimer);
            stopScreenLoop();
            window.removeEventListener("scroll", onScroll, {capture: true} as EventListenerOptions);
            window.removeEventListener("resize", onResize);
            window.removeEventListener("pointermove", onPointerMove);
            window.removeEventListener("pointerout", onPointerLeave);
            window.removeEventListener("blur", onWindowBlur);
            window.removeEventListener("praxam:collab-engine", onEngineSwitch);
            window.removeEventListener("praxam:collab-system-audio-off", onSystemAudioOff);
            window.removeEventListener("praxam:collab-stream", onStreamTargets);
            window.removeEventListener("praxam:collab-cssmiss", onCssReship);
            window.removeEventListener("praxam:collab-scope", onScopeRequest);
            window.removeEventListener("animationstart", onAnimationActivity, {passive: true} as EventListenerOptions);
            window.removeEventListener("animationiteration", onAnimationActivity, {passive: true} as EventListenerOptions);
            // The input-event trigger leaves with the engine (capture-phase removal must mirror the add's capture flag).
            window.removeEventListener("input", onInputActivity, {capture: true} as EventListenerOptions);
            window.clearInterval(pointerHealTimer);
            screenCapturer.stop();
        };
    }, [open, room, self, isHost, passwordAttempt, recomputeStreamTargets]);

    /* ── Outbound uiaction labels (the activity feed's host side) ── */

    React.useEffect(() => {
        if (!open || !self) return;
        const user = self;
        const pw = passwordAttempt.value;
        let lastLabel = "";
        let lastLabelAt = 0;

        const post = (action: string, payload?: unknown) => {
            void fetch("/api/collab", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({room, action, user, password: pw, payload}),
            }).catch(() => {
                /* best-effort */
            });
        };

        // The page's high-signal labels (opened/saved/ran…) + the
        // collabMirror() helper's describeMirrorAction lines — both ride
        // the one uiaction presence channel now.
        const onAppAction = (e: Event) => {
            const detail = (e as CustomEvent<{label?: string}>).detail;
            const label = detail?.label;
            if (!label || typeof label !== "string" || label.length === 0 || label.length > 120) return;
            const now = Date.now();
            if (label === lastLabel && now - lastLabelAt < ACTION_REPEAT_SUPPRESS_MS) return;
            lastLabel = label;
            lastLabelAt = now;
            post("presence", {kind: "uiaction", label});
        };

        // Delegated capture-phase click labeler — menu opens and menu
        // items ("opened the File menu" / "used Run ▸ Run file") keep
        // the feed human even though the frames carry the visuals.
        const onMirrorClick = (e: Event) => {
            const target = e.target;
            if (!(target instanceof Element)) return;
            const trigger = target.closest("button[aria-haspopup='menu'], [role='menuitem'], [role='menuitemcheckbox'], [role='menuitemradio']");
            if (!trigger) return;
            const label = (trigger.textContent ?? "").replace(/\s+/g, " ").trim();
            if (!label) return;
            const now = Date.now();
            if (label === lastLabel && now - lastLabelAt < ACTION_REPEAT_SUPPRESS_MS) return;
            lastLabel = label;
            lastLabelAt = now;
            post("presence", {kind: "uiaction", label: `used ${label}`});
        };

        // The host's live interaction-mode switch (the session card's
        // Mirror / Individual buttons).
        const onSetMode = (e: Event) => {
            const detail = (e as CustomEvent<{mode?: string}>).detail;
            const next: CollabInteractionMode = detail?.mode === "individual" ? "individual" : "mirror";
            if (!isHost) return; // only the host may switch the session mode
            post("mode", {mode: next});
        };

        window.addEventListener("praxam:collab-action", onAppAction);
        window.addEventListener("click", onMirrorClick, {capture: true, passive: true});
        window.addEventListener("praxam:collab-set-mode", onSetMode);
        return () => {
            window.removeEventListener("praxam:collab-action", onAppAction);
            window.removeEventListener("click", onMirrorClick, {capture: true} as EventListenerOptions);
            window.removeEventListener("praxam:collab-set-mode", onSetMode);
        };
    }, [open, room, self, passwordAttempt, isHost]);

    /* ── Session-card plumbing ───────────────────────────────────── */

    React.useEffect(() => {
        if (!open) setCardOpen(false);
    }, [open]);

    /* Ghost-cursor TTL sweeper: a guest who stops acting must not
     * keep a frozen flag on the owner's screen. The TTL is the shared
     * constant (REMOTE_GUEST_CURSOR_TTL_MS) — the hardcoded twin had
     * already drifted once. */
    React.useEffect(() => {
        if (!open || !isHost) return;
        const id = window.setInterval(() => {
            setGuestCursors((prev) => {
                const now = Date.now();
                // GHOST-CURSOR IDENTITY (#18) — a guest who stops acting
                // keeps a DIMMED ghost (not deleted): the overlay's hover
                // tooltip names WHO was pointing there ("ghost-cursor
                // flags are TTL-dropped; no hover-for-identity"). Only
                // truly ancient markers (10x the live TTL) are swept, and
                // departing guests' markers go with their leave event.
                const next = prev.filter((c) => now - c.at < REMOTE_GUEST_CURSOR_TTL_MS * 10);
                return next.length === prev.length ? prev : next;
            });
        }, GHOST_SWEEP_MS);
        return () => window.clearInterval(id);
    }, [open, isHost]);

    /* A seconds ticker that only runs while the session card is OPEN. */
    const [feedNow, setFeedNow] = React.useState(() => Date.now());
    React.useEffect(() => {
        if (!open || !cardOpen) return;
        setFeedNow(Date.now());
        const id = window.setInterval(() => setFeedNow(Date.now()), 5_000);
        return () => window.clearInterval(id);
    }, [open, cardOpen]);

    // The invite honors the external-host override from Settings.
    const inviteUrl = React.useMemo(
        () => (typeof window === "undefined" ? "" : roomInviteUrl(room)),
        [room]
    );

    // The invite QR (phone guests scan straight into /join).
    const inviteQr = React.useMemo(() => {
        if (!inviteUrl || inviteUrl.length > qrMaxTextLength("L")) return null;
        try {
            return qrToSvg(encodeQr(inviteUrl, {level: "L"}), {margin: 2, cellSize: 3});
        } catch {
            return null;
        }
    }, [inviteUrl]);

    const copyText = useStableEvent(async (text: string, tag: "code" | "link" | "password") => {
        let ok = false;
        try {
            await navigator.clipboard.writeText(text);
            ok = true;
        } catch {
            // Fallback for non-secure contexts.
            try {
                const ta = document.createElement("textarea");
                ta.value = text;
                ta.style.position = "fixed";
                ta.style.opacity = "0";
                document.body.appendChild(ta);
                ta.select();
                ok = document.execCommand("copy");
                ta.remove();
            } catch {
                ok = false;
            }
        }
        if (!ok) return;
        setCopied(tag);
        if (copyTimer.current !== undefined) window.clearTimeout(copyTimer.current);
        copyTimer.current = window.setTimeout(() => setCopied(null), 1600);
    });
    React.useEffect(() => {
        return () => {
            if (copyTimer.current !== undefined) window.clearTimeout(copyTimer.current);
        };
    }, []);

    const endSession = React.useCallback(() => {
        setCardOpen(false);
        onClose();
    }, [onClose]);

    // Join with the drafted password (joiner-in-IDE path).
    const submitPassword = useStableEvent(() => {
        const next = pwDraft;
        if (!next) return;
        setPasswordAttempt({value: next, nonce: Date.now()});
        setPasswordPrompt(false);
        setStatus("connecting");
        rememberLiveSession(room, next, isHost);
    });

    /* ── Floating bar drag (focus-timer pattern) ─────────────────── */

    const barRef = React.useRef<HTMLDivElement | null>(null);
    const dragRef = React.useRef<{
        pointerId: number;
        offsetX: number;
        offsetY: number;
    } | null>(null);
    const [pos, setPos] = React.useState<{ x: number; y: number } | null>(null);

    React.useEffect(() => {
        try {
            const raw = window.localStorage.getItem(POS_KEY);
            if (raw) {
                const p = JSON.parse(raw) as { x?: number; y?: number };
                if (typeof p.x === "number" && typeof p.y === "number") {
                    setPos({
                        x: clampNum(p.x, 8, Math.max(8, window.innerWidth - 140)),
                        y: clampNum(p.y, 8, Math.max(8, window.innerHeight - 60)),
                    });
                }
            }
        } catch {
            /* corrupted — keep the anchored default position */
        }
    }, []);

    const persistPos = React.useCallback((x: number, y: number) => {
        try {
            window.localStorage.setItem(POS_KEY, JSON.stringify({x, y}));
        } catch {
            /* storage */
        }
    }, []);

    React.useEffect(() => {
        const onResize = () => {
            setPos((prev) => {
                if (!prev) return prev;
                const el = barRef.current;
                const width = el?.offsetWidth ?? 280;
                const height = el?.offsetHeight ?? 44;
                const next = {
                    x: clampNum(prev.x, 8, Math.max(8, window.innerWidth - width - 8)),
                    y: clampNum(prev.y, 8, Math.max(8, window.innerHeight - height - 8)),
                };
                if (next.x !== prev.x || next.y !== prev.y) persistPos(next.x, next.y);
                return next;
            });
        };
        window.addEventListener("resize", onResize);
        return () => window.removeEventListener("resize", onResize);
    }, [persistPos]);

    const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        if ((e.target as HTMLElement).closest('button, input, a, [role="switch"]')) return;
        const el = barRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const base = pos ?? {x: rect.left, y: rect.top};
        dragRef.current = {
            pointerId: e.pointerId,
            offsetX: e.clientX - rect.left,
            offsetY: e.clientY - rect.top,
        };
        setPos(base);
        el.setPointerCapture(e.pointerId);
    };

    const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== e.pointerId) return;
        const el = barRef.current;
        if (!el) return;
        const width = el.offsetWidth;
        const height = el.offsetHeight;
        setPos({
            x: clampNum(
                e.clientX - drag.offsetX,
                8,
                Math.max(8, window.innerWidth - width - 8)
            ),
            y: clampNum(
                e.clientY - drag.offsetY,
                8,
                Math.max(8, window.innerHeight - height - 8)
            ),
        });
    };

    const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
        const drag = dragRef.current;
        if (!drag || drag.pointerId !== e.pointerId) return;
        dragRef.current = null;
        try {
            barRef.current?.releasePointerCapture(e.pointerId);
        } catch {
            /* already released */
        }
        setPos((prev) => {
            if (prev) persistPos(prev.x, prev.y);
            return prev;
        });
    };

    /* ── Derived render values ───────────────────────────────────── */

    if (!open) return null;

    const statusMeta: Record<ConnStatus, { label: string; chip: string; dot: string }> = {
        connected: {
            label: "Connected",
            chip: "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400",
            dot: "bg-emerald-500",
        },
        connecting: {
            label: "Connecting",
            chip: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
            dot: "bg-amber-500 animate-pulse",
        },
        reconnecting: {
            label: "Reconnecting",
            chip: "bg-amber-500/10 text-amber-600 dark:text-amber-400",
            dot: "bg-amber-500 animate-pulse",
        },
        offline: {
            label: "Offline",
            chip: "bg-destructive/10 text-destructive",
            dot: "bg-destructive",
        },
    };
    const statusInfo = statusMeta[status];

    const showGuestCursors = loadCollabSettings().showGuestCursors !== false;

    return (
        <>
            {/* Acting guests' ghost cursors — the remote-desktop
                 "watch their hands" layer over the owner's own screen.
                 Every injected input's position renders as a colored
                 flag (pointer-events-none, TTL-dropped, switchable in
                 Settings → Collaboration; never part of the DOM frames
                 — data-collab-chrome is stripped at capture, so a
                 guest's own pointer never echoes back at them). HIDDEN
                 while the SCREEN engine streams: its pixels are the
                 shared picture itself, so an on-screen ghost flag would
                 ride the video back and echo each guest's own pointer
                 to them — the "two mice moving in lockstep" report. The
                 host still sees who is acting in the session card's
                 roster + activity feed. */}
            {open && isHost && showGuestCursors && engine !== "screen" && guestCursors.length > 0 && (
                /* GHOST-CURSOR IDENTITY (#18) — hover-for-identity: the
                 * arrow carries the guest's name as its tooltip, and a
                 * guest who stopped acting keeps a DIMMED marker (the
                 * flags used to be TTL-deleted with no way to tell WHO
                 * was pointing where). The layer stays pointer-events
                 * none for the host's own input path — the whole layer
                 * AND its markers: a pointer-events-AUTO full-viewport
                 * overlay (the old code) swallowed every host click
                 * that landed between markers and made the injector's
                 * document.elementFromPoint resolve to the overlay
                 * instead of the intended target; the guest's name is
                 * always painted beside the arrow anyway, so hover
                 * tooltips cost nothing here. */
                <div data-collab-chrome="true"
                     className="pointer-events-none fixed inset-0 z-30 overflow-hidden">
                    {guestCursors.map((c) => {
                        const idle = Date.now() - c.at > REMOTE_GUEST_CURSOR_TTL_MS;
                        return (
                            <div
                                key={c.id}
                                className="absolute -translate-x-1 -translate-y-1 transition-opacity duration-500"
                                style={{left: `${c.x}px`, top: `${c.y}px`, opacity: idle ? 0.35 : 1}}
                                title={`${c.name}${idle ? " (idle)" : ""} — last input here`}
                            >
                                <svg width="18" height="24" viewBox="0 0 18 24" className="drop-shadow-md">
                                    <path
                                        d="M2 1.5 L2 19.5 L6.6 15.2 L9.6 22.5 L12.4 21.3 L9.4 14.2 L15.5 13.6 Z"
                                        fill={c.color}
                                        stroke="white"
                                        strokeWidth="1.4"
                                        strokeLinejoin="round"
                                    />
                                </svg>
                                {!idle ? (
                                    <span
                                        className="ml-3.5 -mt-1 inline-block max-w-[140px] truncate rounded-md px-1.5 py-0.5 text-[10px] font-medium text-white shadow-sm"
                                        style={{backgroundColor: c.color}}
                                    >
                                        {c.name}
                                    </span>
                                ) : null}
                            </div>
                        );
                    })}
                </div>
            )}
            {/* Floating session bar — draggable, position persisted. */}
            <div
                ref={barRef}
                data-collab-chrome="true"
                role="toolbar"
                aria-label="Collaboration session controls"
                style={pos ? {left: pos.x, top: pos.y} : undefined}
                className={cn(
                    "fixed z-40 flex max-w-[calc(100vw-2rem)] select-none touch-none flex-wrap items-center justify-center gap-2 rounded-2xl border border-border/70 bg-background/95 px-2.5 py-1.5 shadow-lg backdrop-blur",
                    !pos && "right-4 top-4"
                )}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
            >
        <span
            className={cn(
                "inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-medium",
                statusInfo.chip
            )}
            aria-live="polite"
        >
          <span className={cn("size-1.5 rounded-full", statusInfo.dot)} aria-hidden="true"/>
            {statusInfo.label}
        </span>
                <span className="text-xs text-muted-foreground tabular-nums">
          {peers.length === 1 ? "1 peer" : `${peers.length} peers`}
        </span>
                {/* The session's LIVE interaction mode. */}
                <span
                    className={cn(
                        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium",
                        sessionMode === "mirror"
                            ? "border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-400"
                            : "border-violet-500/40 bg-violet-500/10 text-violet-600 dark:text-violet-400"
                    )}
                    title={COLLAB_MODE_META[sessionMode].blurb}
                >
                    {sessionMode === "mirror" ? "Mirror" : "Individual"}
                </span>
                {/* The live capture engine + stream health (host only). */}
                {isHost && (
                    <span
                        className="inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium tabular-nums"
                        title={`Streaming ${engine === "dom" ? `DOM frames on visual change (min spacing ${REMOTE_QUALITY_TIERS[streamTargets.quality].domMinIntervalMs} ms${REMOTE_QUALITY_TIERS[streamTargets.quality].inlineFonts ? ", webfonts embedded" : ""})` : `screen video at up to ${streamTargets.fps} fps · ${streamTargets.resolution}px`} — the strongest of your defaults and every guest's request — ${streamStats.frames} frames sent`}
                    >
                        {engine === "dom" ? <Monitor className="size-3" aria-hidden="true"/> : <Video className="size-3" aria-hidden="true"/>}
                        {engine === "dom" ? "DOM frames" : "Screen video"}
                        {streamStats.lastBytes > 0 && (
                            <span className="text-muted-foreground">· {Math.round(streamStats.lastBytes / 1024)} KB</span>
                        )}
                    </span>
                )}
                <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-7 gap-1.5 px-2 text-xs"
                    onClick={() => setCardOpen(true)}
                    aria-label="Open the session card"
                >
                    <Users className="size-3.5"/>
                    Session
                </Button>
                <Button
                    type="button"
                    size="icon"
                    variant="ghost"
                    className="size-7"
                    onClick={endSession}
                    aria-label="End collaboration session"
                >
                    <X className="size-3.5"/>
                </Button>
            </div>

            {/* Session card dialog */}
            <Dialog open={cardOpen} onOpenChange={setCardOpen}>
                <DialogContent className="gap-4 p-4 sm:max-w-md max-w-[calc(100vw-2rem)] overflow-y-auto">
                    <DialogHeader>
                        <DialogTitle>Live session</DialogTitle>
                        <DialogDescription>
                            Share the invite link — guests open the thin <b>/join</b> page, get a
                            draggable popup with your live screen, and their clicks and keys
                            execute here.
                        </DialogDescription>
                    </DialogHeader>

                    {/* The interaction-mode switcher (host-owned, live). */}
                    <div className="flex flex-col gap-1.5 rounded-md border border-border/60 bg-muted/20 p-2.5">
                        <div className="flex items-center gap-1.5 text-[10.5px] text-muted-foreground">
                            <span
                                className={cn(
                                    "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 font-medium",
                                    sessionMode === "mirror"
                                        ? "border-sky-500/40 bg-sky-500/10 text-sky-600 dark:text-sky-400"
                                        : "border-violet-500/40 bg-violet-500/10 text-violet-600 dark:text-violet-400"
                                )}
                            >
                                {COLLAB_MODE_META[sessionMode].label}
                            </span>
                        </div>
                        <p className="text-[11px] leading-relaxed text-muted-foreground">
                            {COLLAB_MODE_META[sessionMode].blurb}
                        </p>
                        {isHost ? (
                            <div className="flex items-center gap-1.5">
                                <span className="text-[10px] text-muted-foreground">Switch:</span>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    aria-pressed={sessionMode === "mirror"}
                                    className={cn(
                                        "h-6 gap-1 px-2 text-[10.5px]",
                                        sessionMode === "mirror" && "border-sky-500/50 bg-sky-500/10 text-sky-600 dark:text-sky-400"
                                    )}
                                    onClick={() => {
                                        if (sessionMode === "mirror") return;
                                        window.dispatchEvent(
                                            new CustomEvent("praxam:collab-set-mode", {detail: {mode: "mirror"}})
                                        );
                                    }}
                                >
                                    Mirror mode
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    aria-pressed={sessionMode === "individual"}
                                    className={cn(
                                        "h-6 gap-1 px-2 text-[10.5px]",
                                        sessionMode === "individual" && "border-violet-500/50 bg-violet-500/10 text-violet-600 dark:text-violet-400"
                                    )}
                                    onClick={() => {
                                        if (sessionMode === "individual") return;
                                        window.dispatchEvent(
                                            new CustomEvent("praxam:collab-set-mode", {detail: {mode: "individual"}})
                                        );
                                    }}
                                >
                                    Individual mode
                                </Button>
                            </div>
                        ) : null}
                    </div>

                    {/* The capture-engine switcher (host-owned, live). */}
                    {isHost ? (
                        <div className="flex flex-col gap-1.5 rounded-md border border-border/60 bg-muted/20 p-2.5">
                            <div className="flex items-center gap-1.5">
                                <span className="text-[10px] text-muted-foreground">Capture engine:</span>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    aria-pressed={engine === "dom"}
                                    className={cn(
                                        "h-6 gap-1 px-2 text-[10.5px]",
                                        engine === "dom" && "border-sky-500/50 bg-sky-500/10 text-sky-600 dark:text-sky-400"
                                    )}
                                    onClick={() => window.dispatchEvent(
                                        new CustomEvent("praxam:collab-engine", {detail: {engine: "dom"}})
                                    )}
                                    title="DOM serialization frames — on-change, vector-sharp, works everywhere"
                                >
                                    <Monitor className="size-3" aria-hidden="true"/>
                                    DOM frames
                                </Button>
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    aria-pressed={engine === "screen"}
                                    className={cn(
                                        "h-6 gap-1 px-2 text-[10.5px]",
                                        engine === "screen" && "border-violet-500/50 bg-violet-500/10 text-violet-600 dark:text-violet-400"
                                    )}
                                    onClick={() => window.dispatchEvent(
                                        new CustomEvent("praxam:collab-engine", {detail: {engine: "screen"}})
                                    )}
                                    title="WebRTC screen capture of this app window — smoothest, one share prompt"
                                >
                                    <Video className="size-3" aria-hidden="true"/>
                                    Screen video
                                </Button>
                            </div>
                            {/* PAUSE STREAM (#15) — the host-side pause: the
                                capture loops idle (the last shipped frame
                                stays on every popup), guests stay connected,
                                and resuming schedules a fresh capture at
                                once. The toggle also stops the live pointer
                                echo so a paused stream is truly frozen. */}
                            <div className="flex flex-wrap items-center gap-1.5">
                                <Button
                                    type="button"
                                    size="sm"
                                    variant={streamPaused ? "default" : "outline"}
                                    aria-pressed={streamPaused}
                                    className={cn("h-6 gap-1 px-2 text-[10.5px]", streamPaused && "border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-400")}
                                    onClick={() => setStreamPaused((p) => !p)}
                                    title={streamPaused ? "Resume the stream — a fresh capture ships immediately" : "Pause the stream mid-session — the last frame stays on every popup; guests stay connected"}
                                >
                                    {streamPaused ? "Resume stream" : "Pause stream"}
                                </Button>
                                {/* UNDO GUEST INPUT (#25) — restores the most
                                    recent guest text injection (per-file
                                    Ctrl+Z only covered editor buffers). */}
                                <Button
                                    type="button"
                                    size="sm"
                                    variant="outline"
                                    disabled={guestUndoCount === 0}
                                    className="h-6 gap-1 px-2 text-[10.5px]"
                                    onClick={() => {
                                        if (undoLastGuestInput()) {
                                            setGuestUndoCount(Math.max(0, guestUndoCount - 1));
                                            toast({title: "Guest input undone", description: "The most recent text a guest injected was reverted.", variant: "default"});
                                        }
                                    }}
                                    title="Revert the most recent text a guest injected into an input or field (Ctrl+Z inside a file only covers editor buffers)"
                                >
                                    Undo guest input{guestUndoCount > 0 ? ` (${Math.min(guestUndoCount, 32)})` : ""}
                                </Button>
                            </div>
                            <p className="text-[11px] leading-relaxed text-muted-foreground">
                                {engine === "dom"
                                    ? "The app view is serialized and streamed on every visual change — zero traffic while idle, sharp at any zoom."
                                    : "A live screen video of this window, rasterized to pixel frames — the smoothest tier."}
                                {streamStats.frames > 0 && (
                                    <span className="tabular-nums"> {streamStats.frames} frames sent · last {Math.round(streamStats.lastBytes / 1024)} KB.</span>
                                )}
                            </p>
                            {/* DESTRUCTIVE-CLICK APPROVALS (#2) — the non-blocking
                                gate's queue: every parked guest click renders
                                here; Allow re-injects, Deny drops, 15 s times
                                out to Deny. The old window.confirm() froze the
                                host's capture loop while the dialog was open. */}
                            {pendingApprovals.length > 0 && (
                                <div className="flex flex-col gap-1.5 rounded-md border border-amber-500/50 bg-amber-500/10 p-2" role="alertdialog" aria-label="Guest destructive-click approvals">
                                    {pendingApprovals.map((req) => (
                                        <div key={req.id} className="flex flex-wrap items-center gap-1.5 text-[10.5px]">
                                            <TriangleAlert className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden="true"/>
                                            <span className="min-w-0 flex-1">
                                                <span className="font-medium">{req.senderName}</span> wants to {req.action === "dblclick" ? "double-click" : req.action === "contextmenu" ? "right-click" : "click"}{" "}
                                                <span className="font-mono">&ldquo;{req.label}&rdquo;</span>
                                            </span>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="default"
                                                className="h-6 px-2 text-[10.5px]"
                                                onClick={() => answerDestructiveApproval(req.id, true)}
                                            >
                                                Allow
                                            </Button>
                                            <Button
                                                type="button"
                                                size="sm"
                                                variant="outline"
                                                className="h-6 px-2 text-[10.5px]"
                                                onClick={() => answerDestructiveApproval(req.id, false)}
                                            >
                                                Deny
                                            </Button>
                                        </div>
                                    ))}
                                    <p className="text-[10px] text-muted-foreground">Timed-out requests are denied automatically (15 s).</p>
                                </div>
                            )}
                            {/* SYSTEM-AUDIO TOGGLE (screen engine) — whether the
                                share grant requests a system-audio track. The
                                toggle applies when the screen engine (re)starts;
                                turning it OFF mid-share kills the live audio
                                immediately (the event the setup effect listens
                                for); turning it back ON mid-share waits for the
                                next grant — the hint says so. */}
                            <label
                                className="inline-flex w-fit cursor-pointer items-center gap-2 rounded-md border bg-muted/30 px-2 py-1 text-[10.5px] text-muted-foreground hover:bg-muted/60"
                                title="System audio — whether the screen share requests your system's audio track (applies when Screen video starts; turning it off stops the live audio immediately, turning it back on applies to the next share)"
                            >
                                <input
                                    type="checkbox"
                                    className="size-3.5 accent-violet-500"
                                    checked={shareSystemAudio}
                                    onChange={(e) => {
                                        setShareSystemAudio(e.target.checked);
                                        if (!e.target.checked) {
                                            window.dispatchEvent(new CustomEvent("praxam:collab-system-audio-off"));
                                        }
                                    }}
                                />
                                Share system audio
                                <span className="text-muted-foreground/70">(Screen video{engine === "screen" && shareSystemAudio ? " — live" : ""})</span>
                            </label>
                            {/* The live stream targets — the host's defaults fused
                                with every active guest request (the popups'
                                Stream menu); the strongest ask wins. */}
                            <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-muted-foreground">
                                <span className="inline-flex items-center gap-1 rounded-full border bg-muted/40 px-1.5 py-0.5 tabular-nums">
                                    <SlidersHorizontal className="size-3" aria-hidden="true"/>
                                    {streamTargets.resolution}px · {streamTargets.fps} fps · {REMOTE_QUALITY_TIERS[streamTargets.quality].label}
                                </span>
                                <span title="The guest popups' Stream menu sends resolution / fps / quality requests; the host serves the strongest of all asks and its own defaults">
                                    (the strongest of your defaults + every guest&rsquo;s request — guests retune this live)
                                </span>
                            </div>
                        </div>
                    ) : null}

                    {/* Roster */}
                    <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between text-xs font-medium">
                            <span className="inline-flex items-center gap-1.5">
                                <Users className="size-3.5" aria-hidden="true"/>
                                Participants
                            </span>
                            {capacity ? (
                                <span className="text-muted-foreground tabular-nums">
                                    {capacity.participants} of {capacity.max}
                                </span>
                            ) : null}
                        </div>
                        <div className="flex flex-col gap-1">
                            {self && (
                                <div className="flex items-center gap-2 rounded-md border bg-muted/30 px-2 py-1.5 text-xs">
                                    <span
                                        className="flex size-5 shrink-0 items-center justify-center rounded-full text-[9px] font-semibold text-white"
                                        style={{backgroundColor: self.color}}
                                        aria-hidden="true"
                                    >
                                        {self.name.slice(0, 2).toUpperCase()}
                                    </span>
                                    <span className="min-w-0 flex-1 truncate">
                                        {self.name} {isHost && <span className="text-muted-foreground">(host — your screen)</span>}
                                    </span>
                                    {isHost && <Crown className="size-3.5 shrink-0 text-amber-500" aria-hidden="true"/>}
                                </div>
                            )}
                            {peers.map((p) => (
                                <div key={p.id} className="flex items-center gap-2 rounded-md border bg-muted/30 px-2 py-1.5 text-xs">
                                    <span
                                        className="flex size-5 shrink-0 items-center justify-center rounded-full text-[9px] font-semibold text-white"
                                        style={{backgroundColor: p.color}}
                                        aria-hidden="true"
                                    >
                                        {p.name.slice(0, 2).toUpperCase()}
                                    </span>
                                    <span className="min-w-0 flex-1 truncate">{p.name}</span>
                                    {p.action && Date.now() - p.action.at < ACTION_TTL_MS ? (
                                        <span className="max-w-32 truncate text-[10px] text-muted-foreground"
                                              title={p.action.label}>
                                            {p.action.label}
                                        </span>
                                    ) : null}
                                </div>
                            ))}
                            {peers.length === 0 && (
                                <p className="rounded-md border border-dashed px-2 py-2 text-[11px] text-muted-foreground">
                                    No guests yet — share the invite link (guests join on the thin /join page and
                                    watch your live screen in a draggable popup).
                                </p>
                            )}
                        </div>
                    </div>

                    {/* Room code + invite link + QR */}
                    <div className="flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/30 px-2 py-1.5">
                            <span className="text-xs font-medium">Room</span>
                            <code className="min-w-0 flex-1 truncate text-xs">{room}</code>
                            <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-6 shrink-0 gap-1 px-2 text-[10px]"
                                onClick={() => void copyText(room, "code")}
                                aria-label="Copy the room code"
                            >
                                {copied === "code" ? <Check className="size-3"/> : <Copy className="size-3"/>}
                                {copied === "code" ? "Copied" : "Copy"}
                            </Button>
                        </div>
                        <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/30 px-2 py-1.5">
                            <Link2 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true"/>
                            <span className="min-w-0 flex-1 truncate text-xs">{inviteUrl || "…"}</span>
                            <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="h-6 shrink-0 gap-1 px-2 text-[10px]"
                                onClick={() => void copyText(inviteUrl, "link")}
                                aria-label="Copy the invite link"
                            >
                                {copied === "link" ? <Check className="size-3"/> : <Copy className="size-3"/>}
                                {copied === "link" ? "Copied" : "Copy"}
                            </Button>
                        </div>
                        {inviteQr && (
                            <div className="mb-3 flex items-center gap-3 rounded-md border bg-muted/30 p-2.5">
                                <div
                                    className="shrink-0 rounded-md bg-white px-1.5 pt-1.5 pb-4 text-foreground"
                                    // The QR is generated in-app from the invite link
                                    // (lib/qr.ts — the same stack the snapshot
                                    // share sheet uses); the SVG markup is ours.
                                    dangerouslySetInnerHTML={{__html: inviteQr}}
                                    style={{width: 96, height: 108}}
                                    role="img"
                                    aria-label="A QR code of the invite link — phone guests scan this to open the join page"
                                />
                                <p className="text-[11px] leading-relaxed text-muted-foreground">
                                    Phone guests can scan this QR — it opens <b>/join?collab={room}</b> with
                                    the remote-display popup, no app install needed.
                                </p>
                            </div>
                        )}
                        {localInviteWarning(inviteUrl || "http://localhost") && (
                            <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-amber-600 dark:text-amber-400">
                                <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true"/>
                                {localInviteWarning(inviteUrl)}
                            </p>
                        )}
                    </div>

                    {/* The door password (host sees + copies; rotation aware). */}
                    {isHost ? (
                        <div className="flex flex-col gap-2">
                            <div className="flex items-center justify-between gap-2 rounded-md border bg-muted/30 px-2 py-1.5">
                                <KeyRound className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true"/>
                                <span className="min-w-0 flex-1 truncate text-xs">
                                    {roomPasswordNow ?? "—"}
                                    {passwordRotated && <span className="text-muted-foreground"> (rotated)</span>}
                                </span>
                                {roomPasswordNow && (
                                    <Button
                                        type="button"
                                        size="sm"
                                        variant="ghost"
                                        className="h-6 shrink-0 gap-1 px-2 text-[10px]"
                                        onClick={() => void copyText(roomPasswordNow, "password")}
                                        aria-label="Copy the door password"
                                    >
                                        {copied === "password" ? <Check className="size-3"/> : <Copy className="size-3"/>}
                                        {copied === "password" ? "Copied" : "Copy"}
                                    </Button>
                                )}
                            </div>
                            <p className="text-[11px] leading-relaxed text-muted-foreground">
                                Guests paste the invite link (or scan the QR) and enter this password —
                                connected guests stay through rotations.
                            </p>
                        </div>
                    ) : null}

                    {/* Read-only room notice (guest view of the policy). */}
                    {!isHost && roomGuestPermission === "read" && (
                        <p className="flex items-start gap-1.5 text-[11px] leading-relaxed text-amber-600 dark:text-amber-400">
                            <Eye className="mt-0.5 size-3.5 shrink-0" aria-hidden="true"/>
                            This room is read-only: you watch the owner's screen, but your clicks do not
                            drive anything.
                        </p>
                    )}

                    {/* The persistent action feed. */}
                    {actionFeed.length > 0 && (
                        <div className="flex flex-col gap-1.5">
                            <span className="text-xs font-medium">Activity</span>
                            <div className="flex max-h-40 flex-col gap-1 overflow-y-auto rounded-md border bg-muted/20 p-2">
                                {actionFeed.slice(0, actionFeedExpanded ? actionFeed.length : ACTION_FEED_VISIBLE).map((x, i) => (
                                    <div key={`${x.at}-${i}`} className="flex items-center gap-1.5 text-[11px]">
                                        <span className="size-1.5 shrink-0 rounded-full" style={{backgroundColor: x.user.color}}/>
                                        <span className="shrink-0 font-medium">{x.user.name}</span>
                                        <span className="min-w-0 flex-1 truncate text-muted-foreground">{x.label}</span>
                                        <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                                            {Math.max(0, Math.round((feedNow - x.at) / 1000))}s ago
                                        </span>
                                    </div>
                                ))}
                                {actionFeed.length > ACTION_FEED_VISIBLE && (
                                    <button
                                        type="button"
                                        className="mt-0.5 text-[10px] text-muted-foreground underline decoration-dotted underline-offset-2 hover:text-foreground"
                                        onClick={() => setActionFeedExpanded((v) => !v)}
                                    >
                                        {actionFeedExpanded ? "Show less" : `Show all ${actionFeed.length} entries`}
                                    </button>
                                )}
                            </div>
                        </div>
                    )}

                    {/* The joiner password prompt (door rejected). */}
                    {passwordPrompt && !isHost && (
                        <div className="flex flex-col gap-2 rounded-md border border-amber-500/40 bg-amber-500/10 p-3">
                            <p className="flex items-center gap-1.5 text-xs font-medium text-amber-700 dark:text-amber-300">
                                <Lock className="size-3.5" aria-hidden="true"/>
                                This room needs its password
                            </p>
                            <Input
                                value={pwDraft}
                                onChange={(e) => setPwDraft(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter") submitPassword();
                                }}
                                placeholder="The door password (the room code or the host's custom one)"
                                className="h-8 text-xs"
                                aria-label="The room's door password"
                            />
                            <Button
                                type="button"
                                size="sm"
                                variant="outline"
                                className="h-7 w-fit gap-1 text-xs"
                                onClick={submitPassword}
                            >
                                <KeyRound className="size-3.5"/>
                                Join the room
                            </Button>
                        </div>
                    )}

                    {/* Join diagnoses (waiting / full / unreachable). */}
                    {waitingForHost && (
                        <div className="flex flex-col gap-2 rounded-md border bg-muted/30 p-3">
                            <div className="flex items-center gap-2 text-xs font-medium">
                                <Skeleton className="size-4 rounded-full"/>
                                Waiting for the host to open their session…
                            </div>
                            <p className="text-[11px] leading-relaxed text-muted-foreground">
                                The room does not exist yet — the host has not started their session
                                (or already ended it). This card keeps polling and joins the moment
                                the room appears.
                            </p>
                        </div>
                    )}
                    {sessionFull && (
                        <div className="flex flex-col gap-1 rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
                            <span className="flex items-center gap-1.5 font-medium">
                                <Users className="size-3.5" aria-hidden="true"/>
                                The session is full
                            </span>
                            <p className="text-[11px] leading-relaxed">
                                {sessionFull.participants} of {sessionFull.max} participants are already
                                connected — the host can raise the cap in the Create Session dialog.
                            </p>
                        </div>
                    )}
                    {unreachableNotice && (
                        <div className="flex flex-col gap-1 rounded-md border border-destructive/40 bg-destructive/10 p-3 text-xs text-destructive">
                            <span className="flex items-center gap-1.5 font-medium">
                                <TriangleAlert className="size-3.5" aria-hidden="true"/>
                                This server cannot be reached
                            </span>
                            <p className="text-[11px] leading-relaxed">
                                The join probe could not reach the host's machine at all (NAT / firewall /
                                tunnel down). Nothing a password can fix — the host needs Settings →
                                Collaboration → external access with a tunnel in front of this server.
                            </p>
                        </div>
                    )}

                    <DialogFooter className="gap-2 sm:justify-between">
                        <span className="text-[10px] text-muted-foreground">
                            Frames + inputs are AES-GCM sealed with the room's session secret.
                        </span>
                        <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="h-7 gap-1.5 text-xs"
                            onClick={endSession}
                        >
                            <LogOut className="size-3.5"/>
                            {isHost ? "End session" : "Leave session"}
                        </Button>
                    </DialogFooter>
                </DialogContent>
            </Dialog>
        </>
    );
}
