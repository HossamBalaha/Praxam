"use client";

/**
 * JoinClient — the GUEST's whole world on /join: the thin remote-
 * display surface. NO IDE, no workspace, no runs — this page is a
 * door, a transport and a draggable popup that renders the owner's
 * actually running application (see RemoteDisplayGuest) while the
 * guest's clicks and keys execute on the owner's machine.
 *
 * Phases:
 *   entry   — the door card: paste an invite link / room code and the
 *             door password (a deep ?collab link prefills the code but
 *             NEVER skips the door — the code is not a password by
 *             itself; one tap fills it for room-code rooms). A same-tab
 *             REFRESH inside the rejoin grace window slips straight
 *             back in; anything older shows the door card with the
 *             remembered door prefilled (the guest always SEES the door
 *             being knocked on);
 *   joining — probing the door (waiting-for-host / full / wrong
 *             password / unreachable each get their honest card);
 *   live    — the transport streams; the popup + the roster card;
 *   ended   — the guest left (or the host ended): a summary + the
 *             door stays remembered for a same-tab rejoin.
 */

import * as React from "react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Skeleton} from "@/components/ui/skeleton";
import {SiteAssetUrl} from "@/lib/site-nav";
import {cn} from "@/lib/utils";
import {
    collabCodeFromUrl,
    recallLiveSession,
    rememberLiveSession,
    forgetLiveSession,
    REJOIN_GRACE_MS,
} from "@/lib/collab-store";
import type {CollabInteractionMode} from "@/lib/collab-modes";
import {RemoteDisplayClient, type GuestConnStatus, type GuestUser} from "@/lib/remote-client";
import type {RemoteFrameView, RemoteInputOp, RemoteStreamQuality, RemoteViewportWire} from "@/lib/remote-display";
import type {BoardOp} from "@/lib/whiteboard-ops";
import type {ReviewAction, ReviewWireAction} from "@/lib/review-comments";
import {RemoteDisplayGuest} from "@/components/remote-display-guest";
import {Check, Coffee, KeyRound, Link2, LogIn, Monitor, TriangleAlert, Users, X, Wand2} from "lucide-react";

type JoinPhase = "entry" | "joining" | "live" | "ended";

/** The high-frequency inbound channels (whiteboard ops, review
 * actions, voice chunks, terminal output) flow through a REF of
 * handler slots the popup assigns on mount — one transport callback
 * per kind, zero state churn per chunk (a voice chunk every ~500 ms or
 * a terminal burst must never re-render the whole join page). */
interface GuestEventSinks {
    board?: (op: BoardOp, user: GuestUser) => void;
    review?: (action: ReviewAction) => void;
    voice?: (user: GuestUser, mime: string, seq: number, data: string) => void;
    term?: (user: GuestUser, chunk: {kind: "out" | "end"; text: string}) => void;
    peerLeave?: (userId: string) => void;
}

/** One OTHER guest's live cursor — the multi-cursor presence map the
 *  popup paints as labeled arrows (frame coordinates). */
interface GuestPointerEntry {
    id: string;
    name: string;
    color: string;
    x: number;
    y: number;
    inside: boolean;
    at: number;
}

/** How long a guest cursor survives without a fresh op before the
 *  arrow hides (the host-arrow idle pattern — a resting hand never
 *  leaves a frozen second cursor on someone else's popup). */
const GUEST_POINTER_IDLE_MS = 1_200;

interface DoorDiagnostics {
    waitingForHost: boolean;
    unreachable: boolean;
    passwordRejected: boolean;
    full: { max: number; participants: number } | null;
}

const EMPTY_DIAGNOSTICS: DoorDiagnostics = {
    waitingForHost: false,
    unreachable: false,
    passwordRejected: false,
    full: null,
};

/** Extract a room code from whatever the user pasted — a full invite
 * URL (?collab=swift-falcon-42), a bare code, or a code with stray
 * spaces. Returns null when nothing code-shaped is present. */
function extractRoomCode(input: string): string | null {
    const trimmed = input.trim();
    if (!trimmed) return null;
    const paramMatch = trimmed.match(/[?&]collab=([a-z0-9-]{3,40})/i);
    if (paramMatch) return paramMatch[1].toLowerCase();
    if (/^[a-z0-9-]{3,40}$/i.test(trimmed)) return trimmed.toLowerCase();
    return null;
}

export function JoinClient() {
    const [phase, setPhase] = React.useState<JoinPhase>("entry");
    const [room, setRoom] = React.useState("");
    const [doorDraft, setDoorDraft] = React.useState("");
    const [status, setStatus] = React.useState<GuestConnStatus>("connecting");
    const [peers, setPeers] = React.useState<GuestUser[]>([]);
    const [mode, setMode] = React.useState<CollabInteractionMode>("mirror");
    const [hostUser, setHostUser] = React.useState<GuestUser | null>(null);
    const [policy, setPolicy] = React.useState<{ permission: "edit" | "read"; capacity: { max: number; participants: number } | null }>({
        permission: "edit",
        capacity: null,
    });
    const [frame, setFrame] = React.useState<RemoteFrameView | null>(null);
    const [fps, setFps] = React.useState(0);
    /* LIVE LINK TELEMETRY — the popup's stats row shows rtt + jitter
     * next to fps ("slow" becomes diagnosable in-app: a high rtt with
     * healthy fps is the relay; low rtt with low fps is the capture). */
    const [telemetry, setTelemetry] = React.useState<{rtt: number; jitter: number} | null>(null);
    /* The room's CURRENT door password — rotations reach the guest now
     * too, so any share surface the guest renders stays fresh. */
    const [, setDoorNow] = React.useState("");
    /* The host's LIVE cursor position — the tiny {kind:"pointer"} presence
     * ops the owner's page streams between frames (DOM frames only ship on
     * visual change, so the frame-carried cx/cy goes stale on a quiet
     * screen). The popup paints the owner's arrow from it between frames. */
    const [hostPointer, setHostPointer] = React.useState<{ x: number; y: number; inside: boolean; at: number } | null>(null);
    /* OTHER GUESTS' live cursors (multi-cursor presence) — one entry
     * per peer, refreshed by their {kind:"gpointer"} ops and swept
     * after the idle window. */
    const [guestPointers, setGuestPointers] = React.useState<GuestPointerEntry[]>([]);
    /* The high-frequency inbound sinks — the popup assigns them on
     * mount; see the GuestEventSinks comment above. */
    const guestSinksRef = React.useRef<GuestEventSinks>({});
    /* The DIRECT P2P transport state — true while the one-on-one
     * datachannel carries the heavy op kinds (the popup's link-stats
     * chip shows "Direct P2P" vs "Relay"). */
    const [p2pOpen, setP2pOpen] = React.useState(false);
    const [remoteViewport, setRemoteViewport] = React.useState<{ scale: number; fit: boolean } | null>(null);
    const [diagnostics, setDiagnostics] = React.useState<DoorDiagnostics>(EMPTY_DIAGNOSTICS);
    const [hostFeed, setHostFeed] = React.useState<Array<{ name: string; color: string; label: string; at: number }>>([]);
    const [codeInput, setCodeInput] = React.useState("");
    // Whether the door field was prefilled from this tab's REMEMBERED door
    // (a stale rejoin record) — the entry card says so instead of looking
    // like the door was skipped.
    const [doorRemembered, setDoorRemembered] = React.useState(false);
    const clientRef = React.useRef<RemoteDisplayClient | null>(null);

    // Merge a roster event into the peers list + the multi-cursor map.
    const mergePeerEvent = React.useCallback((user: GuestUser, kind: "join" | "leave") => {
        setPeers((prev) => {
            if (kind === "join") {
                return prev.some((p) => p.id === user.id) ? prev : [...prev, {id: user.id, name: user.name, color: user.color}];
            }
            return prev.filter((p) => p.id !== user.id);
        });
        if (kind === "leave") {
            setGuestPointers((prev) => prev.filter((p) => p.id !== user.id));
        }
    }, []);

    /* GUEST-CURSOR IDLE SWEEP — the host-arrow idle pattern applied to
     * every other guest's arrow: an entry without a fresh op inside the
     * idle window hides (a resting hand never leaves a frozen cursor).
     * A cheap 400 ms sweep; the map is capped at 15 entries. */
    React.useEffect(() => {
        const id = window.setInterval(() => {
            setGuestPointers((prev) => {
                const now = Date.now();
                const next = prev.filter((p) => p.inside && now - p.at <= GUEST_POINTER_IDLE_MS);
                return next.length === prev.length ? prev : next;
            });
        }, 400);
        return () => window.clearInterval(id);
    }, []);

    /** Boot the transport for a room + door attempt. */
    const startClient = React.useCallback((targetRoom: string, door: string) => {
        clientRef.current?.stop();
        const client = new RemoteDisplayClient({
            room: targetRoom,
            password: door,
            callbacks: {
                onStatus: setStatus,
                onRoster: (list) => setPeers(list),
                onPeerEvent: (user, kind) => {
                    mergePeerEvent(user, kind);
                    // A departing participant's voice player dies with
                    // their leave (the popup's spatial mixer drops them).
                    if (kind === "leave") guestSinksRef.current.peerLeave?.(user.id);
                },
                onMode: (nextMode, host) => {
                    setMode(nextMode);
                    if (host) setHostUser(host);
                },
                onRoomPolicy: (permission, capacity) => setPolicy({permission, capacity}),
                onPasswordRejected: (rejected) => setDiagnostics((d) => ({...d, passwordRejected: rejected})),
                onWaitingForHost: (waiting) => setDiagnostics((d) => ({...d, waitingForHost: waiting})),
                onUnreachable: (unreachable) => setDiagnostics((d) => ({...d, unreachable})),
                onFull: (full) => setDiagnostics((d) => ({...d, full})),
                onFrame: (nextFrame, measuredFps) => {
                    setFrame(nextFrame);
                    setFps(measuredFps);
                },
                onViewport: (viewport: RemoteViewportWire) => setRemoteViewport({scale: viewport.scale, fit: viewport.fit}),
                onHostAction: (user, label) => {
                    setHostFeed((prev) => [{name: user.name, color: user.color, label, at: Date.now()}, ...prev].slice(0, 12));
                },
                onHostPointer: (x, y, inside) => {
                    setHostPointer({x, y, inside, at: Date.now()});
                },
                onGuestPointer: (user, x, y, inside) => {
                    setGuestPointers((prev) => {
                        const rest = prev.filter((p) => p.id !== user.id);
                        if (!inside) return rest;
                        return [...rest, {id: user.id, name: user.name, color: user.color, x, y, inside, at: Date.now()}].slice(-15);
                    });
                },
                onBoardOp: (op, user) => {
                    guestSinksRef.current.board?.(op, user);
                },
                onReviewOp: (action) => {
                    guestSinksRef.current.review?.(action);
                },
                onVoiceChunk: (user, mime, seq, data) => {
                    guestSinksRef.current.voice?.(user, mime, seq, data);
                },
                onTermOutput: (user, chunk) => {
                    guestSinksRef.current.term?.(user, chunk);
                },
                onP2pState: (open) => setP2pOpen(open),
                onLinkTelemetry: (rtt, jitter) => setTelemetry({rtt, jitter}),
                onPasswordRotated: (password) => {
                    setDoorNow(password);
                    // The rotated door also refreshes the same-tab rejoin
                    // record — the popup's audio sidecar (and a refresh)
                    // must knock with the CURRENT door, not the one that
                    // opened the session.
                    rememberLiveSession(targetRoom, password, false);
                },
            },
        });
        clientRef.current = client;
        setRoom(targetRoom);
        setStatus("connecting");
        setDiagnostics(EMPTY_DIAGNOSTICS);
        setFrame(null);
        setPeers([]);
        setHostFeed([]);
        setTelemetry(null);
        // STALE-STATE RESET — the old client never cleared these on a
        // (re)connect: after Leave → Rejoin, the STALE host identity made
        // showPopup true during "joining", so the frozen OLD popup (stale
        // mode/viewport/telemetry) rendered ON TOP of the door card — two
        // overlapping live surfaces until the new session actually opened.
        setHostUser(null);
        setHostPointer(null);
        setGuestPointers([]);
        setRemoteViewport(null);
        setMode("mirror");
        setFps(0);
        setP2pOpen(false);
        setDoorNow(door);
        setPhase("joining");
        client.start();
    }, [mergePeerEvent]);

    // The deep link (?collab=…) + the same-tab rejoin record — the
    // door lives in sessionStorage so a MID-SESSION REFRESH (a fresh
    // record, inside REJOIN_GRACE_MS) slips back in without re-prompting.
    // Anything older — reopening the link minutes later — shows the ENTRY
    // CARD with the remembered door prefilled: the guest always SEES the
    // door being knocked on (the "never asked for a password" report),
    // and one tap enters. A fresh deep link without a record asks for
    // the door as always — the room code in the URL is NOT a password by
    // itself.
    React.useEffect(() => {
        const code = collabCodeFromUrl();
        if (!code) return;
        setCodeInput(code);
        const rejoin = recallLiveSession(code);
        if (rejoin?.door && !rejoin.host) {
            setDoorDraft(rejoin.door);
            if (Date.now() - rejoin.at <= REJOIN_GRACE_MS) {
                // A genuine mid-session refresh — the remembered door
                // re-enters without a re-prompt.
                startClient(code, rejoin.door);
            } else {
                // A stale record — prefill, never auto-join.
                setDoorRemembered(true);
            }
        }
        // No remembered door: stay in "entry" — the door card asks.
    }, [startClient]);

    React.useEffect(() => {
        return () => {
            clientRef.current?.stop();
        };
    }, []);

    // Once the stream lands (the first frame), the popup goes live.
    React.useEffect(() => {
        if (phase === "joining" && frame) setPhase("live");
    }, [frame, phase]);

    // HOST-ENDED / TERMINAL-OFFLINE — the transport's retry ladder gave
    // up (or the host ended the session and the stream died): the guest
    // used to stay in phase "live" forever with a frozen popup because
    // only leave() ever set "ended" (the file's own doc comment promises
    // the summary card for "the host ended" too). Landing here shows the
    // ended card; the Rejoin button re-enters in this tab.
    React.useEffect(() => {
        if (status === "offline" && phase === "live") {
            setPhase("ended");
        }
    }, [status, phase]);

    const leave = React.useCallback(() => {
        if (room) forgetLiveSession(room);
        clientRef.current?.stop();
        setFrame(null);
        setPhase("ended");
    }, [room]);

    const sendInput = React.useCallback((op: RemoteInputOp) => {
        void clientRef.current?.sendInput(op, policy.permission === "edit");
    }, [policy.permission]);

    const sendViewport = React.useCallback((scale: number, fit: boolean) => {
        void clientRef.current?.sendViewport(scale, fit);
    }, []);

    /** The guest popup's stream-quality requests (the Stream menu) —
     *  resolution / fps / quality tier ride the presence channel to
     *  the host's live engine. */
    const sendQuality = React.useCallback((request: { fps: number; resolution: number; quality: RemoteStreamQuality }) => {
        void clientRef.current?.sendQuality(request);
    }, []);

    /** Broadcast this guest's live cursor (multi-cursor presence) —
     *  presence, not input: it ships in read-only rooms too, and the
     *  client throttles at 50 ms. */
    const sendGuestPointer = React.useCallback((x: number, y: number, inside: boolean) => {
        void clientRef.current?.sendGuestPointer(x, y, inside);
    }, []);

    /** Ask the host to switch the DOM mirror's scope (the View menu's
     *  radio pair) — the host's settings gate whether it is honored. */
    const sendScopeRequest = React.useCallback((scope: "content" | "app") => {
        void clientRef.current?.sendScopeRequest(scope);
    }, []);

    /** Ship one WHITEBOARD op (a finished stroke, undo or clear). */
    const sendBoardOp = React.useCallback((op: BoardOp) => {
        void clientRef.current?.sendBoardOp(op);
    }, []);

    /** Ship one REVIEW-COMMENT action (add / reply / resolve / list). */
    const sendReviewOp = React.useCallback((action: ReviewWireAction) => {
        void clientRef.current?.sendReviewOp(action);
    }, []);

    /** Ship one sealed VOICE chunk — the recorder path hands the RAW
     *  base64 body here; the sealing (the room key) happens inside the
     *  client, then the sealed chunk rides the relay or the direct
     *  datachannel. */
    const sendVoiceChunk = React.useCallback(async (mime: string, seq: number, plainBase64: string) => {
        const client = clientRef.current;
        if (!client) return;
        const sealed = await client.sealVoiceChunk(plainBase64);
        if (!sealed) return;
        await client.sendVoiceChunk(mime, seq, sealed);
    }, []);

    /** Ship one TERMINAL input line to the shared session's stdin on
     *  the host machine (read-only rooms never ship). */
    const sendTermInput = React.useCallback((text: string) => {
        void clientRef.current?.sendTermInput(text, policy.permission === "edit");
    }, [policy.permission]);

    const startFromForm = () => {
        const code = extractRoomCode(codeInput);
        const door = doorDraft.trim();
        if (!code || !door) return;
        rememberLiveSession(code, door, false);
        startClient(code, door);
    };

    const retryWithDoor = () => {
        const door = doorDraft.trim();
        if (!door || !room) return;
        rememberLiveSession(room, door, false);
        startClient(room, door);
    };

    const connected = status === "connected";
    // Parenthesized so the phase gate covers the frame fallback too:
    // the bare `|| !!frame` precedence kept a leftover frame mounting
    // the frozen popup over the ended card, whose text promises the
    // popup is closed.
    const showPopup = (phase === "live" || phase === "joining") && (!!hostUser || !!frame);

    return (
        <main className="flex min-h-screen flex-col bg-gradient-to-b from-background to-muted/40 text-foreground">
            {/* The brand strip — the only chrome the guest needs. */}
            <header className="flex items-center gap-2 border-b border-border/60 px-4 py-2.5">
                <Monitor className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                <span className="text-sm font-semibold">Praxam live session</span>
                <span className="text-xs text-muted-foreground">the remote-display guest</span>
                <span className="ml-auto text-[11px] text-muted-foreground">
                    {room ? <code className="rounded bg-muted/60 px-1.5 py-0.5">{room}</code> : null}
                </span>
            </header>

            {/* The stage: the popup floats over the diagnostics/backdrop. */}
            <div className="relative min-h-0 flex-1">
                {showPopup ? (
                    <RemoteDisplayGuest
                        room={room}
                        hostUser={hostUser ? {id: hostUser.id, name: hostUser.name, color: hostUser.color} : null}
                        mode={mode}
                        status={status}
                        capacity={policy.capacity}
                        guestPermission={policy.permission}
                        frame={frame}
                        fps={fps}
                        telemetry={telemetry}
                        remoteViewport={remoteViewport}
                        hostPointer={hostPointer}
                        guestPointers={guestPointers.map((p) => ({id: p.id, name: p.name, color: p.color, x: p.x, y: p.y, at: p.at}))}
                        guestSinksRef={guestSinksRef}
                        p2pOpen={p2pOpen}
                        onSendInput={sendInput}
                        onSendViewport={sendViewport}
                        onSendQuality={sendQuality}
                        onSendGuestPointer={sendGuestPointer}
                        onSendScopeRequest={sendScopeRequest}
                        onSendBoardOp={sendBoardOp}
                        onSendReviewOp={sendReviewOp}
                        onSendVoiceChunk={sendVoiceChunk}
                        onSendTermInput={sendTermInput}
                        onLeave={leave}
                    />
                ) : null}

                {/* The join-phase cards (entry / waiting / password /
                    full / unreachable / ended) — centered, honest. */}
                {phase === "entry" && (
                    <div className="flex min-h-[70vh] items-center justify-center p-6">
                        <div className="w-full max-w-md rounded-2xl border border-border/70 bg-background p-5 shadow-xl">
                            <h1 className="flex items-center gap-2 text-lg font-semibold">
                                <LogIn className="size-5" aria-hidden="true"/>
                                Join a live session
                            </h1>
                            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                                Paste the invite link (or the room code) you got from the host, then knock with the
                                room&rsquo;s door password — you get a draggable popup showing the owner&rsquo;s live
                                screen, and your clicks and keys run on their machine.
                            </p>
                            <div className="mt-4 grid gap-2.5">
                                <label className="grid gap-1">
                                    <span className="text-xs font-medium">Invite link or room code</span>
                                    <Input
                                        value={codeInput}
                                        onChange={(e) => setCodeInput(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === "Enter") startFromForm();
                                        }}
                                        placeholder="https://<host>/join?collab=swift-falcon-42"
                                        spellCheck={false}
                                        aria-label="The invite link or the room code"
                                    />
                                </label>
                                <div className="grid gap-1">
                                    <div className="flex items-center justify-between">
                                        <span className="text-xs font-medium">Door password / key</span>
                                        {/* The quick fill stays OUTSIDE any <label> — a
                                            button inside a label hijacks its accessible
                                            name (and label clicks). */}
                                        <button
                                            type="button"
                                            className="inline-flex items-center gap-1 text-[10px] font-medium text-muted-foreground hover:text-foreground"
                                            onClick={() => {
                                                const code = extractRoomCode(codeInput);
                                                if (code) setDoorDraft(code);
                                            }}
                                            title="Rooms in room-code mode use the room code itself as the door password — fill it in one tap"
                                        >
                                            <Wand2 className="size-3" aria-hidden="true"/>
                                            Use the room code
                                        </button>
                                    </div>
                                    <Input
                                        value={doorDraft}
                                        onChange={(e) => setDoorDraft(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === "Enter") startFromForm();
                                        }}
                                        placeholder="swift-falcon-42"
                                        spellCheck={false}
                                        aria-label="The room's door password"
                                    />
                                    <span className="text-[10px] leading-relaxed text-muted-foreground">
                                        The door is always password-gated — the link alone never enters a room. Hosts
                                        in room-code mode: the code IS the password (one tap above); hosts with a
                                        custom password hand it over separately.
                                    </span>
                                    {/* A stale remembered door: say WHY the field is filled — the
                                        door is still shown and still knocked on, never skipped. */}
                                    {doorRemembered && (
                                        <span className="text-[10px] leading-relaxed text-icon-info dark:text-icon-info">
                                            This tab remembers this room&apos;s door from your last visit — it is filled
                                            in for you; tap <b>Knock on the door</b> to enter.
                                        </span>
                                    )}
                                </div>
                                <Button
                                    onClick={startFromForm}
                                    className="mt-1 gap-1.5"
                                    disabled={!extractRoomCode(codeInput) || !doorDraft.trim()}
                                >
                                    <Link2 className="size-4" aria-hidden="true"/>
                                    Knock on the door
                                </Button>
                            </div>
                        </div>
                    </div>
                )}

                {(phase === "joining" || phase === "live") && !frame && (
                    <div className="flex min-h-[60vh] items-center justify-center p-6">
                        <div className="w-full max-w-sm rounded-2xl border border-border/70 bg-background p-5 shadow-xl">
                            <div className="flex items-center gap-2" role="status" aria-live="polite">
                                <span className={cn(
                                    "size-2 rounded-full",
                                    connected ? "bg-emerald-500" : "bg-amber-500 animate-pulse"
                                )}/>
                                <span className="text-sm font-medium">
                                    {connected ? "Connected — waiting for the host's first frame…" : "Knocking on the room's door…"}
                                </span>
                            </div>
                            <div className="mt-3 space-y-2" aria-hidden="true">
                                <Skeleton className="h-3 w-full"/>
                                <Skeleton className="h-3 w-10/12"/>
                                <Skeleton className="h-3 w-8/12"/>
                            </div>
                            {diagnostics.waitingForHost && (
                                <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
                                    The room does not exist yet — the host has not started their session. This card
                                    keeps polling and connects the moment the room appears.
                                </p>
                            )}
                            {diagnostics.passwordRejected && (
                                <div className="mt-3 grid gap-2">
                                    <p className="flex items-center gap-1.5 text-xs font-medium text-amber-600 dark:text-amber-400">
                                        <KeyRound className="size-3.5" aria-hidden="true"/>
                                        The door needs its password
                                    </p>
                                    <Input
                                        value={doorDraft}
                                        onChange={(e) => setDoorDraft(e.target.value)}
                                        onKeyDown={(e) => {
                                            if (e.key === "Enter") retryWithDoor();
                                        }}
                                        aria-label="The room's door password"
                                    />
                                    <Button size="sm" variant="outline" className="w-fit gap-1.5" onClick={retryWithDoor}>
                                        <Check className="size-3.5" aria-hidden="true"/>
                                        Try this password
                                    </Button>
                                </div>
                            )}
                            {diagnostics.full && (
                                <p className="mt-3 text-xs leading-relaxed text-amber-600 dark:text-amber-400">
                                    The session is full — {diagnostics.full.participants} of {diagnostics.full.max}{" "}
                                    participants are already connected. Ask the host to raise the cap.
                                </p>
                            )}
                            {diagnostics.unreachable && (
                                <p className="mt-3 flex items-start gap-1.5 text-xs leading-relaxed text-destructive">
                                    <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true"/>
                                    This server cannot be reached from your network (NAT / firewall / tunnel down) —
                                    nothing a password can fix.
                                </p>
                            )}
                            <Button variant="ghost" size="sm" className="mt-3 gap-1.5" onClick={leave}>
                                <X className="size-3.5" aria-hidden="true"/>
                                Cancel
                            </Button>
                        </div>
                    </div>
                )}

                {phase === "ended" && (
                    <div className="flex min-h-[70vh] items-center justify-center p-6">
                        <div className="w-full max-w-sm rounded-2xl border border-border/70 bg-background p-5 text-center shadow-xl">
                            <Monitor className="mx-auto size-6 text-muted-foreground" aria-hidden="true"/>
                            <h1 className="mt-2 text-lg font-semibold">You left the session</h1>
                            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                                The popup is closed and the transport is down. The Rejoin button re-enters this room in
                                this tab; a fresh page load asks for the door password again (leaving clears the
                                remembered door — it is never silently reused).
                            </p>
                            {room && (
                                <Button variant="outline" size="sm" className="mt-3 gap-1.5"
                                        onClick={() => {
                                            // REJOIN RE-MEMBERS THE DOOR — leave() forgets the
                                            // rejoin record (a door is never silently reused
                                            // across a LEAVE), but the audio sidecar and a
                                            // same-tab refresh both knock through
                                            // recallLiveSession(room)?.door; a deliberate
                                            // rejoin re-remembers the door being knocked
                                            // with, so the sidecar opens after the rejoin.
                                            const door = doorDraft.trim() || room;
                                            rememberLiveSession(room, door, false);
                                            startClient(room, door);
                                        }}>
                                    <LogIn className="size-3.5" aria-hidden="true"/>
                                    Rejoin {room}
                                </Button>
                            )}
                        </div>
                    </div>
                )}
            </div>

            {/* The side roster + the host's activity line (live only). */}
            {phase === "live" && (peers.length > 0 || hostUser) && (
                <div className="flex flex-wrap items-center gap-2 border-t bg-muted/20 px-4 py-1.5 text-[11px]">
                    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                        <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true"/>
                        live
                    </span>
                    {hostUser && (
                        <span className="inline-flex items-center gap-1 rounded-full border bg-muted/40 px-1.5 py-0.5"
                              title="The owner of the screen you are watching">
                            <span className="size-1.5 rounded-full" style={{backgroundColor: hostUser.color}}/>
                            <span className="font-medium">{hostUser.name}</span>
                            <span className="text-muted-foreground">host</span>
                        </span>
                    )}
                    {peers.map((p) => (
                        <span key={p.id} className="inline-flex items-center gap-1 rounded-full border bg-muted/40 px-1.5 py-0.5">
                            <span className="size-1.5 rounded-full" style={{backgroundColor: p.color}}/>
                            <span className="max-w-24 truncate">{p.name}</span>
                        </span>
                    ))}
                    {hostFeed[0] && Date.now() - hostFeed[0].at < 8_000 && (
                        <span className="inline-flex min-w-0 items-center gap-1 rounded-full border bg-background/60 px-1.5 py-0.5"
                              title={`${hostFeed[0].name} — ${hostFeed[0].label}`}>
                            <span className="size-1.5 shrink-0 rounded-full" style={{backgroundColor: hostFeed[0].color}}/>
                            <span className="max-w-20 truncate font-medium">{hostFeed[0].name}</span>
                            <span className="text-muted-foreground truncate">{hostFeed[0].label}</span>
                        </span>
                    )}
                    <span className="ml-auto text-muted-foreground">
                        {policy.permission === "read" ? "view-only room" : "your clicks run on the host"}
                    </span>
                </div>
            )}

            {/* The footer — the project's home + the optional coffee. The home link's href goes through
                SiteAssetUrl so the STATIC site export (served under /Praxam/) still lands on the site's
                own root — a raw "/" would jump to the host origin, one level above the deployed root
                (on the live guest page the deployed base path is empty, so the href stays exactly "/",
                the running server's own landing page). */}
            <footer className="flex items-center gap-3 border-t border-border/60 px-4 py-2 text-[11px] text-muted-foreground">
                <a href={SiteAssetUrl("/")} className="inline-flex items-center gap-1 hover:underline">
                    <Monitor className="size-3" aria-hidden="true"/>
                    The host&rsquo;s Praxam site
                </a>
                <a
                    href="https://www.buymeacoffee.com/hossammbalaha"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 hover:underline"
                    title="Praxam is free and stays free — an optional way to say thanks."
                >
                    <Coffee className="size-3" aria-hidden="true"/>
                    Support the project ☕
                </a>
                <span className="ml-auto inline-flex items-center gap-1">
                    <Users className="size-3" aria-hidden="true"/>
                    Praxam live collaboration
                </span>
            </footer>
        </main>
    );
}
