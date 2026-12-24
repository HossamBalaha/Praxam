"use client";

/**
 * remote-client.ts — the GUEST-side transport of the remote display.
 *
 * A framework-free client (the /join page's thin surface is its only
 * consumer) that owns:
 *   • the door-password room join (probe-first diagnostics: missing
 *     room / wrong password / full / unreachable, the SSE reconnect
 *     ladder) — the same contract the IDE's host transport uses;
 *   • the roster, the session mode + guest policy, and the per-room
 *     session secret;
 *   • INBOUND frames: AES-GCM unsealing → decompression → a fresh
 *     blob/data URL the popup renders, with per-frame revocation so a
 *     long session never leaks object URLs;
 *   • OUTBOUND input ops (sealed) and the Mirror-mode viewport
 *     announcement — plus the whiteboard, review, voice and shared-
 *     terminal channels, and the DIRECT P2P datachannel that carries
 *     the heavy op kinds while a one-on-one session keeps it open.
 */

import {loadCollabIdentity, loadCollabSettings} from "@/lib/collab-store";
import {deriveRoomKey, openOp, sealOp, supportsAesGcm} from "@/lib/collab-crypto";
import {
    decompressFrameText,
    parseRemoteFrameMeta,
    parseRemoteQuality,
    parseRemoteViewport,
    REMOTE_FRAME_CSS_MAX_CHARS,
    stitchFrameCss,
    type RemoteFrameView,
    type RemoteInputOp,
    type RemoteStreamQualityWire,
    type RemoteViewportWire,
} from "@/lib/remote-display";
import type {CollabInteractionMode} from "@/lib/collab-modes";
import type {BoardOp} from "@/lib/whiteboard-ops";
import type {ReviewAction, ReviewWireAction} from "@/lib/review-comments";
import {ParseWebrtcSignal, WebRTCDirectTransport} from "@/lib/webrtc-transport";
import {ParseRemoteVoiceChunk} from "@/lib/voice-frames";

export type GuestConnStatus = "connecting" | "connected" | "reconnecting" | "offline";

export interface GuestUser {
    id: string;
    name: string;
    color: string;
}

export interface RemoteClientCallbacks {
    onStatus: (status: GuestConnStatus) => void;
    /** The full roster snapshot (hello frames) — this client excluded. */
    onRoster: (peers: GuestUser[]) => void;
    /** One roster moment (a peer joined / left). */
    onPeerEvent: (user: GuestUser, kind: "join" | "leave") => void;
    onMode: (mode: CollabInteractionMode, hostUser: GuestUser | null) => void;
    onRoomPolicy: (guestPermission: "edit" | "read", capacity: {max: number; participants: number} | null) => void;
    /** The door verdict — `true` when the attempt was REJECTED, `false`
     *  when a hello lands (the card clears). */
    onPasswordRejected: (rejected: boolean) => void;
    onWaitingForHost: (waiting: boolean) => void;
    onUnreachable: (unreachable: boolean) => void;
    onFull: (full: {max: number; participants: number} | null) => void;
    onFrame: (frame: RemoteFrameView, fps: number) => void;
    onViewport: (viewport: RemoteViewportWire) => void;
    onHostAction: (user: GuestUser, label: string) => void;
    /** The HOST's live cursor position (DOM engine) — frame coordinates
     *  plus the in-region flag; the popup paints the owner's arrow from
     *  it between frames (frames only ship on visual change). */
    onHostPointer: (x: number, y: number, inside: boolean) => void;
    /** LIVE LINK TELEMETRY — the round-trip time (ms) and jitter (mean
     *  absolute deviation of consecutive RTTs, ms) measured by the
     *  ping/pong presence loop. "slow" used to be undiagnosable in-app
     *  (fps alone cannot separate a slow relay from a slow capture). */
    onLinkTelemetry: (rttMs: number, jitterMs: number) => void;
    /** The room's door password ROTATED — connected guests are already
     *  through the door, but any share/QR surface they render must
     *  refresh (the rotation used to reach the host card only). */
    onPasswordRotated: (password: string) => void;
    /** ANOTHER GUEST's live cursor position (frame coordinates + the
     *  in-region flag) — multi-cursor presence: every participant's
     *  popup paints every other participant's labeled arrow from these
     *  ops (the host paints its ghost-cursor overlay from the same
     *  stream). */
    onGuestPointer: (user: GuestUser, x: number, y: number, inside: boolean) => void;
    /** ONE inbound WHITEBOARD op from another participant (validated
     *  by the relay with the shared pure parser) — the popup applies it
     *  to its stroke list and paints it on the overlay canvas. */
    onBoardOp?: (op: BoardOp, user: GuestUser) => void;
    /** ONE inbound REVIEW-COMMENT action from another participant —
     *  the popup's Reviews panel applies it to the thread list. */
    onReviewOp?: (action: ReviewAction) => void;
    /** ONE inbound VOICE chunk from another participant — `data` is
     *  the UNSEALED base64 recorder chunk, ready for the per-sender
     *  spatial player. */
    onVoiceChunk?: (user: GuestUser, mime: string, seq: number, data: string) => void;
    /** ONE inbound SHARED-TERMINAL chunk from the host — `chunk` is
     *  the UNSEALED payload ("out" appends text; "end" marks the share
     *  stopped). */
    onTermOutput?: (user: GuestUser, chunk: {kind: "out" | "end"; text: string}) => void;
    /** The DIRECT P2P datachannel state — true while the one-on-one
     *  WebRTC transport carries the heavy op kinds (frames, voice,
     *  terminal), false when the relay is the transport again. */
    onP2pState?: (open: boolean) => void;
}

export interface RemoteClientOptions {
    room: string;
    /** The door password attempt (the room code itself in room-code
     *  mode; the custom password otherwise). */
    password: string;
    callbacks: RemoteClientCallbacks;
}

const MAX_RETRY_ATTEMPTS = 8;
const RETRY_DELAY_MS = 2_000;

interface SseEvent {
    kind: string;
    [k: string]: unknown;
}

export class RemoteDisplayClient {
    private readonly room: string;
    private readonly password: string;
    private readonly cb: RemoteClientCallbacks;
    private identity: GuestUser;

    private es: EventSource | null = null;
    private disposed = false;
    private attempts = 0;
    private retryTimer: number | undefined;
    private intentionalClose = false;
    private gotHello = false;

    private roomKey: CryptoKey | null = null;
    private roomSecret = "";
    // The HOST's participant id — set from the hello frame; only the
    // host's live-pointer presence op is trusted to move the owner's
    // arrow in this guest's popup.
    private hostId = "";
    // This connection's SERVER-ISSUED identity token (from the hello
    // frame) — presented on every POST so the relay can resolve the
    // sender through its live SSE connection instead of trusting the
    // client-claimed user object (anti-spoofing; see the relay's
    // userTokenMatches gate).
    private sessionToken = "";

    // Frame bookkeeping: the blob URLs of the last few frames (a
    // shallow ring — see consumeFrame) + the rolling 5 s window behind
    // the fps estimate. EIGHT SLOTS — content-scope DOM frames can
    // decode SLOWER than they arrive (heavy foreignObject rasters); a
    // four-deep ring revoked a still-decoding frame's URL mid-load on
    // bursty links and the commit never happened — a visible
    // stall-then-jump (the "flickering in the DOM like refreshing the
    // DOM" feel). Eight slots ride out any realistic decode burst.
    private static readonly URL_RING = 8;
    private frameUrlRing: {url: string; isBlob: boolean}[] = [];
    private frameTimes: number[] = [];
    // STALE-FRAME WATERMARK — the seq of the last frame RENDERED (handed
    // to onFrame). consumeFrame stays fire-and-forget, so an older
    // frame can finish after a newer one; anything below this mark is
    // stale by then and gets dropped instead of repainted.
    private lastRenderedSeq = -1;

    // The CSS channel's guest-side cache: styleHash → the stylesheet
    // text the host sealed alongside a frame once. The DOM engine's
    // frames arrive as SVG stubs; the stylesheet rides only when it
    // CHANGED, so a cache hit is the normal path (the whole-app CSS
    // no longer downloads on every frame — it downloads once per
    // theme switch). A missed hash (the css frame was dropped by the
    // relay's droppable-frame policy) is requested back (cssmiss) —
    // and while the exact block is in flight, the LAST KNOWN block
    // stitches the frame so the picture keeps flowing (a reconnecting
    // guest used to stare at a frozen frame until the re-ship landed).
    private static readonly CSS_CACHE_MAX = 6;
    private cssByHash = new Map<string, string>();
    private lastCssMissAt = 0;
    private lastKnownCss: string | null = null;

    /* ── The DIRECT P2P datachannel (one-on-one sessions) ───────────
     * When the single host offers a WebRTC datachannel, this client
     * answers; while the channel is OPEN the heavy op kinds (input,
     * voice) ride it instead of the relay POST, and inbound frames /
     * voice / terminal chunks arrive through onMessage — routed
     * through the SAME handleEvent the SSE stream uses (one parser,
     * two transports). The relay keeps carrying presence/control. */
    private p2p: WebRTCDirectTransport | null = null;
    private p2pOpen = false;

    // LIVE LINK TELEMETRY — a presence ping every 2 s; the host echoes
    // a pong carrying the guest's own timestamp back. rtt = now - t;
    // jitter = mean absolute deviation of the last 8 RTTs.
    private pingTimer: number | undefined;
    private rttSamples: number[] = [];
    private static readonly PING_INTERVAL_MS = 2_000;
    private static readonly RTT_SAMPLE_MAX = 8;

    constructor(opts: RemoteClientOptions) {
        this.room = opts.room;
        this.password = opts.password;
        this.cb = opts.callbacks;
        this.identity = this.resolveIdentity();
    }

    /** Effective identity: settings overrides (display name / cursor
     *  color) win over the generated per-tab identity — the same
     *  precedence the host transport applies. */
    private resolveIdentity(): GuestUser {
        const raw = loadCollabIdentity();
        const settings = loadCollabSettings();
        return {
            id: raw.id,
            name: settings.displayName || raw.name,
            color: settings.cursorColor || raw.color,
        };
    }

    get self(): GuestUser {
        return this.identity;
    }

    start(): void {
        this.identity = this.resolveIdentity();
        this.connect();
    }

    stop(): void {
        this.disposed = true;
        this.intentionalClose = true;
        if (this.retryTimer !== undefined) window.clearTimeout(this.retryTimer);
        if (this.pingTimer !== undefined) window.clearInterval(this.pingTimer);
        // The direct datachannel dies with the client (a silent close —
        // the peer resumes relay-only through their own onClose).
        this.p2p?.close(false);
        this.p2p = null;
        this.setP2pOpen(false);
        void this.post("leave");
        this.es?.close();
        this.es = null;
        this.revokeLastFrame();
    }

    /** Kill the presence-ping interval — every path that lands the
     *  client in a TERMINAL state (retry give-up, unreachable, full,
     *  rejected) must call this: the interval used to be cleared ONLY
     *  by stop(), so a dead-but-not-disposed client kept POSTing
     *  presence pings every 2 s forever. */
    private killPingTimer(): void {
        if (this.pingTimer !== undefined) {
            window.clearInterval(this.pingTimer);
            this.pingTimer = undefined;
        }
    }

    /* ── POST relay ─────────────────────────────────────────────── */

    private post(action: string, payload?: unknown): Promise<Response | null> {
        return fetch("/api/collab", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({
                room: this.room,
                action,
                user: {id: this.identity.id, name: this.identity.name, color: this.identity.color},
                password: this.password,
                // The hello frame's identity token — the relay resolves
                // the sender through it (anti-spoofing), never through
                // the claimed user object alone.
                ...(this.sessionToken ? {token: this.sessionToken} : {}),
                ...(payload !== undefined ? {payload} : {}),
            }),
        }).catch(() => null);
    }

    /* ── The SSE stream ──────────────────────────────────────────── */

    private connect(): void {
        if (this.disposed) return;
        this.cb.onStatus(this.attempts === 0 ? "connecting" : "reconnecting");
        const params = new URLSearchParams({
            room: this.room,
            uid: this.identity.id,
            name: this.identity.name,
            color: this.identity.color,
            pw: this.password,
            rot: "0",
            max: "8",
            // A /join guest NEVER creates the room — knocking on a
            // nonexistent room must leave it nonexistent (the "waiting
            // for the host" story; otherwise the first guest would
            // steal hostship and the real host's frames would 403).
            guest: "1",
        });
        this.gotHello = false;
        /* PROBE-FIRST GUEST CONNECT - opening the EventSource on a
         * not-yet-open room made the relay answer 404 {error:"not-open"}
         * on every retry during a join (each one logged a console error
         * the guest could not act on). The guest PROBES first - a plain
         * fetch that always answers 200 JSON - and only opens the stream
         * once the room exists; the waiting-for-host card explains the
         * pause. */
        void this.probeBeforeConnect(params);
    }

    /** Probe the room BEFORE opening the guest stream: the probe
     *  answers 200 JSON for every door state (no 404 console noise);
     *  only an existing, non-full room proceeds to the EventSource. */
    private async probeBeforeConnect(params: URLSearchParams): Promise<void> {
        if (this.disposed || this.intentionalClose) return;
        let exists = true;
        let full: {max: number; participants: number} | null = null;
        let reached = true;
        try {
            const res = await fetch(
                `/api/collab?room=${encodeURIComponent(this.room)}&probe=1&pw=${encodeURIComponent(this.password)}`
            );
            reached = res.ok;
            if (res.ok) {
                const json = (await res.json()) as {exists?: boolean; full?: boolean; maxUsers?: number; participants?: number};
                exists = json.exists !== false;
                if (json.full) full = {max: json.maxUsers ?? 8, participants: json.participants ?? 0};
            }
        } catch {
            reached = false;
        }
        if (this.disposed || this.intentionalClose) return;
        if (!reached) {
            this.cb.onUnreachable(true);
            this.cb.onStatus("offline");
            return;
        }
        if (full) {
            this.cb.onFull(full);
            this.cb.onStatus("offline");
            return;
        }
        if (!exists) {
            // The host has not opened their session yet - keep polling
            // quietly via probes (no 404s), the card explains the wait.
            this.cb.onWaitingForHost(true);
            this.cb.onStatus("reconnecting");
            this.retryTimer = window.setTimeout(() => this.connect(), RETRY_DELAY_MS);
            return;
        }
        this.cb.onWaitingForHost(false);
        this.es = new EventSource(`/api/collab?${params.toString()}`);
        this.wireEventSource();
    }

    /** The SSE handlers (split from connect so the probe-first path
     *  shares them). */
    private wireEventSource(): void {
        if (!this.es) return;
        const es = this.es;
        es.onopen = () => {
            this.attempts = 0;
            this.cb.onStatus("connected");
            void this.post("join");
            void this.post("presence", {kind: "cryptocap", aead: supportsAesGcm()});
            // LIVE LINK TELEMETRY — the ping loop starts with the
            // connection and dies with it (stop() clears the timer).
            if (this.pingTimer === undefined) {
                this.pingTimer = window.setInterval(() => {
                    if (!this.disposed) void this.post("presence", {kind: "ping", t: Date.now()});
                }, RemoteDisplayClient.PING_INTERVAL_MS);
                void this.post("presence", {kind: "ping", t: Date.now()});
            }
        };
        this.es.onmessage = (msg) => this.handleEvent(String(msg.data));
        this.es.onerror = () => {
            if (this.intentionalClose || this.disposed) return;
            this.es?.close();
            this.es = null;
            if (!this.gotHello) {
                void this.diagnoseDoorFailure();
                return;
            }
            if (this.attempts >= MAX_RETRY_ATTEMPTS) {
                // RETRY GIVE-UP IS TERMINAL — the ping interval started
                // in onopen used to survive this branch, so the
                // permanently-offline client kept POSTing presence
                // pings every 2 s forever.
                this.killPingTimer();
                this.cb.onStatus("offline");
                return;
            }
            this.attempts += 1;
            this.cb.onStatus("reconnecting");
            this.retryTimer = window.setTimeout(() => this.connect(), RETRY_DELAY_MS);
        };
    }

    /** The stream died before the hello — probe the door before blaming
     *  the password (full / not-yet-open / unreachable each need
     *  their own story on the join card). */
    private async diagnoseDoorFailure(): Promise<void> {
        let probeJson: {exists?: boolean; full?: boolean; maxUsers?: number; participants?: number} | null = null;
        let reachedServer = false;
        try {
            const res = await fetch(
                `/api/collab?room=${encodeURIComponent(this.room)}&probe=1&pw=${encodeURIComponent(this.password)}`
            );
            reachedServer = res.ok;
            probeJson = res.ok ? await res.json() : null;
        } catch {
            reachedServer = false;
        }
        if (!reachedServer) {
            this.killPingTimer(); // terminal — see killPingTimer
            this.cb.onUnreachable(true);
            this.cb.onStatus("offline");
            return;
        }
        if (probeJson?.full) {
            this.killPingTimer(); // terminal — see killPingTimer
            this.cb.onFull({max: probeJson.maxUsers ?? 8, participants: probeJson.participants ?? 0});
            this.cb.onStatus("offline");
            return;
        }
        if (probeJson && probeJson.exists === false) {
            // The host has not opened their session yet — keep polling
            // quietly; the join card explains the wait.
            this.cb.onWaitingForHost(true);
            this.cb.onStatus("reconnecting");
            this.retryTimer = window.setTimeout(() => this.connect(), RETRY_DELAY_MS);
            return;
        }
        this.killPingTimer(); // terminal — see killPingTimer
        this.cb.onPasswordRejected(true);
        this.cb.onStatus("offline");
    }

    private handleEvent(raw: string): void {
        let ev: SseEvent;
        try {
            ev = JSON.parse(raw) as SseEvent;
        } catch {
            return;
        }
        switch (ev.kind) {
            case "hello": {
                this.gotHello = true;
                // The connection's server-issued identity token — every
                // POST from now on presents it (anti-spoofing).
                if (typeof ev.token === "string" && ev.token.length > 0) this.sessionToken = ev.token;
                const peers = (Array.isArray(ev.peers) ? ev.peers : []) as GuestUser[];
                this.cb.onRoster(peers.filter((p) => p.id !== this.identity.id));
                this.cb.onMode(
                    ev.mode === "individual" ? "individual" : "mirror",
                    (ev.hostUser as GuestUser | null) ?? null
                );
                this.hostId = typeof (ev.hostUser as GuestUser | undefined)?.id === "string" ? (ev.hostUser as GuestUser).id : "";
                this.cb.onRoomPolicy(
                    ev.guestPermission === "read" ? "read" : "edit",
                    typeof ev.maxUsers === "number" && typeof ev.participants === "number"
                        ? {max: ev.maxUsers, participants: ev.participants}
                        : null
                );
                this.cb.onWaitingForHost(false);
                this.cb.onUnreachable(false);
                this.cb.onFull(null);
                this.cb.onPasswordRejected(false); // a hello clears the card
                if (typeof ev.secret === "string" && ev.secret.length > 0) {
                    this.roomSecret = ev.secret;
                    this.roomKey = null;
                    void deriveRoomKey(ev.secret).then((key) => {
                        if (!this.disposed) this.roomKey = key;
                    });
                }
                break;
            }
            case "join": {
                const user = ev.user as GuestUser | undefined;
                if (user && user.id !== this.identity.id) this.cb.onPeerEvent(user, "join");
                break;
            }
            case "leave": {
                const user = ev.user as GuestUser | undefined;
                if (user) this.cb.onPeerEvent(user, "leave");
                break;
            }
            case "presence": {
                const payload = ev.payload as
                    | {kind?: string; user?: GuestUser; label?: string; scale?: number; fit?: boolean; x?: number; y?: number; inside?: boolean; t?: number}
                    | undefined;
                if (!payload?.user || payload.user.id === this.identity.id) break;
                if (payload.kind === "uiaction" && typeof payload.label === "string") {
                    this.cb.onHostAction(payload.user, payload.label);
                } else if (payload.kind === "viewport") {
                    const parsed = parseRemoteViewport(payload);
                    if (parsed) this.cb.onViewport(parsed);
                } else if (payload.kind === "pointer") {
                    // The owner's live cursor — only the HOST's pointer op is
                    // consumed (any other sender is ignored: a guest must
                    // never paint a cursor into someone else's popup).
                    if (!this.hostId || payload.user.id !== this.hostId) break;
                    const x = payload.x;
                    const y = payload.y;
                    if (typeof x === "number" && Number.isFinite(x) && typeof y === "number" && Number.isFinite(y)) {
                        this.cb.onHostPointer(x, y, payload.inside !== false);
                    }
                } else if (payload.kind === "gpointer") {
                    // ANOTHER GUEST's live cursor — every participant
                    // except the host (whose "pointer" op is the owner's
                    // arrow) and ourselves (our own arrow is painted
                    // locally, never echoed back to us).
                    if (this.hostId && payload.user.id === this.hostId) break;
                    const gx = payload.x;
                    const gy = payload.y;
                    if (typeof gx === "number" && Number.isFinite(gx) && typeof gy === "number" && Number.isFinite(gy)) {
                        this.cb.onGuestPointer(payload.user, gx, gy, payload.inside !== false);
                    }
                } else if (payload.kind === "board") {
                    // ONE WHITEBOARD op from another participant — the
                    // relay validated it with the shared pure parser; the
                    // popup's stroke list + canvas consume it.
                    this.cb.onBoardOp?.(payload as unknown as BoardOp, payload.user);
                } else if (payload.kind === "review") {
                    // ONE REVIEW-COMMENT action from another participant —
                    // the popup's Reviews panel applies it to the thread
                    // list (the relay validated the shape).
                    this.cb.onReviewOp?.(payload as unknown as ReviewAction);
                } else if (payload.kind === "webrtc") {
                    // DIRECT-P2P SIGNALING — only the HOST's signaling
                    // is honored (an offer/answer/ice/bye exchange with
                    // the room's owner; any other sender is ignored).
                    if (!this.hostId || payload.user.id !== this.hostId) break;
                    void this.handleWebrtcSignal(payload as unknown as Record<string, unknown>);
                } else if (payload.kind === "pong") {
                    // The host's echo of THIS guest's ping — only our own
                    // timestamps count (the payload carries our clock).
                    if (typeof payload.t === "number" && payload.user.id === this.hostId) {
                        const rtt = Math.max(0, Date.now() - payload.t);
                        this.rttSamples.push(rtt);
                        if (this.rttSamples.length > RemoteDisplayClient.RTT_SAMPLE_MAX) this.rttSamples.shift();
                        let jitter = 0;
                        if (this.rttSamples.length >= 2) {
                            let devSum = 0;
                            for (let i = 1; i < this.rttSamples.length; i++) devSum += Math.abs(this.rttSamples[i] - this.rttSamples[i - 1]);
                            jitter = devSum / (this.rttSamples.length - 1);
                        }
                        this.cb.onLinkTelemetry(Math.round(rtt), Math.round(jitter));
                    }
                }
                break;
            }
            case "op": {
                const payload = ev.payload as ({kind?: string; Kind?: string; user?: GuestUser; data?: string} & Record<string, unknown>) | undefined;
                if (!payload?.user || payload.user.id === this.identity.id) break;
                if (payload.kind === "frame") void this.consumeFrame(payload);
                else if (payload.Kind === "voice") void this.consumeVoiceChunk(payload);
                else if (payload.kind === "term") void this.consumeTermChunk(payload);
                break;
            }
            case "mode": {
                this.cb.onMode(ev.mode === "individual" ? "individual" : "mirror", null);
                break;
            }
            case "password": {
                // Door rotation — connected guests authenticated at the
                // door and stay connected, but any share/QR surface they
                // render must refresh: the fresh password is forwarded
                // (the relay broadcasts it to every AUTHENTICATED
                // participant now, not the host card alone).
                if (typeof ev.password === "string" && ev.password.length > 0) {
                    this.cb.onPasswordRotated(ev.password);
                }
                break;
            }
        }
    }

    /* ── Inbound frames ─────────────────────────────────────────── */

    /** Ask the host to re-ship the stylesheet for a hash we missed
     *  (throttled — a burst of stub frames with an unknown hash is
     *  one ask, not one per frame). */
    private async requestCss(styleHash: string): Promise<void> {
        const now = Date.now();
        if (now - this.lastCssMissAt < 500) return;
        this.lastCssMissAt = now;
        await this.post("presence", {kind: "cssmiss", hash: styleHash});
    }

    /** Unseal (and, for "z" frames, inflate) one sealed frame-side
     *  payload — the SVG stub or the CSS block. */
    private async unsealFramePart(data: string, enc: "z" | "p"): Promise<string | null> {
        let text: string | null;
        try {
            text = await openOp(this.roomKey, this.roomSecret, data);
        } catch {
            return null; // undecryptable — skip
        }
        if (text === null) return null;
        if (enc === "z") {
            const inflated = await decompressFrameText(text);
            if (inflated === null) return null;
            return inflated;
        }
        return text;
    }

    private async consumeFrame(payload: {data?: string; cssData?: string; [k: string]: unknown}): Promise<void> {
        const meta = parseRemoteFrameMeta(payload);
        const data = payload.data;
        if (!meta || typeof data !== "string" || data.length === 0) return;
        if (!this.roomKey && !this.roomSecret) return;
        let text = await this.unsealFramePart(data, meta.enc);
        if (text === null) return;

        // The CSS channel: a frame that carries a styleHash is an SVG
        // STUB — splice the cached stylesheet over the stub before it
        // becomes a picture. The stylesheet text rides `cssData` only
        // when it changed; a cache miss asks the host to re-ship it
        // and — meanwhile — the LAST KNOWN stylesheet stitches the
        // frame (see the cssByHash comment above the class).
        const styleHash = meta.styleHash ?? null;
        if (styleHash !== null) {
            const cssData = payload.cssData;
            if (typeof cssData === "string" && cssData.length > 0 && cssData.length <= REMOTE_FRAME_CSS_MAX_CHARS) {
                const css = await this.unsealFramePart(cssData, meta.enc);
                if (css !== null && css.length > 0) {
                    this.cssByHash.set(styleHash, css);
                    this.lastKnownCss = css;
                    while (this.cssByHash.size > RemoteDisplayClient.CSS_CACHE_MAX) {
                        const oldest = this.cssByHash.keys().next().value;
                        if (oldest === undefined) break;
                        this.cssByHash.delete(oldest);
                    }
                }
            }
            const css = this.cssByHash.get(styleHash) ?? null;
            if (css === null) {
                // CSS-MISS FALLBACK — ask for the exact block, but keep
                // the stream ALIVE: the last known stylesheet stitches
                // this frame now (a near-identical block in almost every
                // case — the CSS changes rarely), and the exact block
                // replaces it on the next frame after the re-ship. Only
                // a guest with NO cached CSS at all keeps the previous
                // picture frozen (nothing better exists to show).
                void this.requestCss(styleHash);
                if (this.lastKnownCss === null) return;
                text = stitchFrameCss(text, this.lastKnownCss);
            } else {
                text = stitchFrameCss(text, css);
            }
        }

        // MONOTONIC SEQ GUARD — consumeFrame stays fire-and-forget, so
        // two in-flight frames can complete out of order and briefly
        // paint an OLDER frame over a newer one. Anything below the
        // last RENDERED seq is stale by now — drop it instead of
        // repainting (checked at the render decision point, after the
        // awaits, so the race itself is caught).
        // RESET RE-ANCHOR: a LARGE backward jump (>8) is the host's
        // ENGINE RESTART (the engine effect re-mounts with seq back at
        // 0 — a mid-session host refresh is the common case, and the
        // relay keeps the room alive through it). The old plain guard
        // froze the /join guest on the pre-restart frame forever after
        // a host refresh: fresh frames 1,2,3… all arrived "below" the
        // stale anchor. Decode-race reorders lag by 1-3 seqs only, so
        // the narrow band still drops them.
        if (meta.seq < this.lastRenderedSeq && this.lastRenderedSeq - meta.seq <= 8) return;
        this.lastRenderedSeq = meta.seq;

        // Build the displayable URL. Superseded URLs stay alive one
        // ring deep: the popup preloads each incoming frame and only
        // swaps the visible picture once it decoded, so the PREVIOUS
        // frame's URL is still the one on screen when this one arrives
        // — revoking it immediately could blank exactly the picture
        // the guest is looking at (the flicker report). The ring keeps
        // the newest few fetchable; anything older is revoked.
        let url: string;
        let isBlob = false;
        if (meta.fmt === "jpeg") {
            url = text.startsWith("data:") ? text : `data:image/jpeg;base64,${text}`;
        } else {
            url = URL.createObjectURL(new Blob([text], {type: "image/svg+xml;charset=utf-8"}));
            isBlob = true;
        }
        this.frameUrlRing.push({url, isBlob});
        while (this.frameUrlRing.length > RemoteDisplayClient.URL_RING) {
            const old = this.frameUrlRing.shift();
            if (old?.isBlob) {
                try {
                    URL.revokeObjectURL(old.url);
                } catch {
                    /* already gone */
                }
            }
        }

        const now = Date.now();
        this.frameTimes.push(now);
        while (this.frameTimes.length > 0 && now - this.frameTimes[0] > 5_000) this.frameTimes.shift();
        const window5s = this.frameTimes.length > 1 ? (now - this.frameTimes[0]) / 1000 : 1;
        const fps = this.frameTimes.length / Math.max(0.25, window5s);

        this.cb.onFrame(
            {
                url,
                fmt: meta.fmt,
                w: meta.w,
                h: meta.h,
                ox: meta.ox ?? 0,
                oy: meta.oy ?? 0,
                seq: meta.seq,
                cx: meta.cx ?? null,
                cy: meta.cy ?? null,
                engine: meta.engine,
                at: now,
                scope: meta.scope ?? "app",
                capped: meta.capped === true,
                sw: meta.sw ?? 0,
                sh: meta.sh ?? 0,
                ...(meta.chromeSkew === true ? {chromeSkew: true} : {}),
            },
            Math.round(fps)
        );
    }

    private revokeLastFrame(): void {
        while (this.frameUrlRing.length > 0) {
            const old = this.frameUrlRing.shift();
            if (old?.isBlob) {
                try {
                    URL.revokeObjectURL(old.url);
                } catch {
                    /* already gone */
                }
            }
        }
    }

    /* ── Inbound voice + terminal chunks ────────────────────────── */

    /** One inbound VOICE chunk (a guest microphone / the host's mic):
     *  re-validate with the shared pure parser (defense in depth — the
     *  relay already checked the shape at the door), unseal the base64
     *  body with the room key, then hand it to the popup's per-sender
     *  spatial player. */
    private async consumeVoiceChunk(payload: {Mime?: unknown; Seq?: unknown; Data?: unknown; user?: GuestUser}): Promise<void> {
        if (!payload.user) return;
        const chunk = ParseRemoteVoiceChunk(payload);
        if (!chunk) return;
        if (!this.roomKey && !this.roomSecret) return;
        const plain = await openOp(this.roomKey, this.roomSecret, chunk.Data);
        if (plain === null || this.disposed) return;
        this.cb.onVoiceChunk?.(payload.user, chunk.Mime, chunk.Seq, plain);
    }

    /** One inbound SHARED-TERMINAL chunk from the host: unseal the
     *  payload (a {t:"out"|"end", text} JSON envelope) and hand the
     *  decoded chunk to the popup's terminal pane. */
    private async consumeTermChunk(payload: {data?: unknown; user?: GuestUser}): Promise<void> {
        if (!payload.user) return;
        const data = payload.data;
        if (typeof data !== "string" || data.length === 0) return;
        if (!this.roomKey && !this.roomSecret) return;
        const plain = await openOp(this.roomKey, this.roomSecret, data);
        if (plain === null || this.disposed) return;
        let parsed: {t?: unknown; text?: unknown} | null = null;
        try {
            parsed = JSON.parse(plain) as {t?: unknown; text?: unknown};
        } catch {
            return; // malformed — skip
        }
        const text = typeof parsed?.text === "string" ? parsed.text : "";
        if (parsed?.t === "end") {
            this.cb.onTermOutput?.(payload.user, {kind: "end", text});
        } else if (parsed?.t === "out") {
            this.cb.onTermOutput?.(payload.user, {kind: "out", text});
        }
    }

    /* ── The DIRECT P2P datachannel (guest side) ─────────────────── */

    /** Announce the transport state (the popup's "Direct P2P" chip). */
    private setP2pOpen(open: boolean): void {
        if (this.p2pOpen === open) return;
        this.p2pOpen = open;
        this.cb.onP2pState?.(open);
    }

    /** Try one op envelope over the datachannel — false when the
     *  channel is closed/paused (the caller falls back to the relay
     *  POST). The envelope is the exact SSE event shape, so the HOST
     *  parses both transports through one handler. */
    private trySendP2p(envelope: {kind: string; payload: unknown}): boolean {
        if (!this.p2p || !this.p2p.isOpen()) return false;
        return this.p2p.send(JSON.stringify(envelope));
    }

    /** Inbound WEBRTC signaling from the host: an offer creates the
     *  transport (which answers), answers/ice feed it, a bye tears it
     *  down. Falls back silently when WebRTC is unavailable. */
    private async handleWebrtcSignal(payload: Record<string, unknown>): Promise<void> {
        if (this.disposed || this.intentionalClose) return;
        const signal = ParseWebrtcSignal({kind: "webrtc", phase: payload.phase, body: payload.body, to: payload.to});
        if (!signal) return;
        if (signal.phase === "bye") {
            this.p2p?.close(false);
            this.p2p = null;
            this.setP2pOpen(false);
            return;
        }
        if (typeof RTCPeerConnection === "undefined") return;
        if (!this.p2p) {
            const hostId = this.hostId;
            if (!hostId) return;
            this.p2p = new WebRTCDirectTransport({
                selfId: this.identity.id,
                peerId: hostId,
                sendSignal: (envelope) => {
                    void this.post("presence", envelope);
                },
                onOpen: () => this.setP2pOpen(true),
                onClose: () => {
                    // RELAY-ONLY RESUME — instant, silent: the next op
                    // POSTs through the relay again and the next frame
                    // re-ships (the CSS cache still holds the guest's
                    // stylesheet).
                    this.setP2pOpen(false);
                    if (this.p2p) {
                        this.p2p = null;
                    }
                },
                onMessage: (text) => this.handleEvent(text),
            });
        }
        await this.p2p.handleSignal(signal);
    }

    /* ── Outbound ops ────────────────────────────────────────────── */

    /** Ship one input op to the host (sealed; read-only rooms never
     *  ship — the popup renders the view-only badge instead). While
     *  the DIRECT P2P datachannel is open the sealed op rides it (the
     *  host parses both transports through one handler) and the relay
     *  POST is skipped. */
    async sendInput(op: RemoteInputOp, allowed: boolean): Promise<void> {
        if (!allowed) return;
        if (!this.roomKey && !this.roomSecret) return;
        const wrapped = await sealOp(this.roomKey, this.roomSecret, JSON.stringify(op));
        if (!wrapped) return;
        if (this.trySendP2p({kind: "op", payload: {kind: "input", user: this.identity, data: wrapped}})) return;
        await this.post("op", {kind: "input", data: wrapped});
    }

    /** Seal one voice-chunk base64 body with the room key (the same
     *  sealing sendInput uses) — the popup's recorder path asks for
     *  the sealed form, then ships it through sendVoiceChunk. */
    async sealVoiceChunk(plainBase64: string): Promise<string | null> {
        if (!this.roomKey && !this.roomSecret) return null;
        return sealOp(this.roomKey, this.roomSecret, plainBase64);
    }

    /** Ship one sealed VOICE chunk (this participant's microphone) —
     *  droppable like a frame; the direct datachannel takes it while
     *  open (the relay POST is skipped), the relay otherwise. */
    async sendVoiceChunk(mime: string, seq: number, sealedData: string): Promise<void> {
        if (this.trySendP2p({kind: "op", payload: {Kind: "voice", user: this.identity, Mime: mime, Seq: seq, Data: sealedData}})) return;
        await this.post("op", {Kind: "voice", Mime: mime, Seq: seq, Data: sealedData});
    }

    /** Ship one guest TERMINAL INPUT line (sealed) to the shared
     *  session's stdin on the host machine — refused by the relay in
     *  read-only rooms (the `allowed` gate mirrors the popup's own
     *  view-only policy). The direct datachannel takes it while open. */
    async sendTermInput(text: string, allowed: boolean): Promise<void> {
        if (!allowed) return;
        if (!this.roomKey && !this.roomSecret) return;
        const wrapped = await sealOp(this.roomKey, this.roomSecret, text);
        if (!wrapped) return;
        if (this.trySendP2p({kind: "op", payload: {kind: "terminput", user: this.identity, data: wrapped}})) return;
        await this.post("op", {kind: "terminput", data: wrapped});
    }

    /** Ship one WHITEBOARD op (a finished stroke, undo, clear or the
     *  host's snapshot) to everyone — presence-class, non-droppable. */
    async sendBoardOp(op: BoardOp): Promise<void> {
        await this.post("presence", {...op});
    }

    /** Ship one REVIEW-COMMENT action (add / reply / resolve / list)
     *  to everyone — presence-class, non-droppable. */
    async sendReviewOp(action: ReviewWireAction): Promise<void> {
        await this.post("presence", {kind: "review", ...action});
    }

    /** Announce this popup's viewport (Mirror mode only — the relay
     *  drops the frame in Individual mode by contract). */
    async sendViewport(scale: number, fit: boolean): Promise<void> {
        await this.post("presence", {kind: "viewport", scale, fit});
    }

    /** Ship the guest's stream-quality request (the popup's Stream menu —
     *  resolution / fps / quality) to the host's live engine. Validated
     *  client-side first (the relay re-validates; the host merges it
     *  against every active request and its own defaults). */
    async sendQuality(request: Omit<RemoteStreamQualityWire, "kind">): Promise<void> {
        const parsed = parseRemoteQuality({...request, kind: "quality"});
        if (!parsed) return;
        await this.post("presence", {
            kind: "quality",
            fps: parsed.fps,
            resolution: parsed.resolution,
            quality: parsed.quality,
        });
    }

    /* ── Multi-cursor presence (guest → everyone) ─────────────────── */

    /** The sender-side throttle of the guest's own pointer presence —
     *  the host's live-pointer stream runs at 50 ms; guests match it so
     *  a 16-participant room stays a few hundred tiny control ops per
     *  second at the absolute worst, and far below that in practice
     *  (a resting mouse ships nothing). */
    private static readonly GUEST_POINTER_POST_MS = 50;
    private lastGuestPointerPostAt = 0;

    /** Broadcast this guest's live cursor position (frame coordinates)
     *  to the whole room — the host paints its ghost-cursor overlay and
     *  every OTHER guest's popup paints our labeled arrow from it. The
     *  out=false variant hides the arrow (the pointer left the surface).
     *  Throttled; a hide op always ships immediately. */
    async sendGuestPointer(x: number, y: number, inside: boolean): Promise<void> {
        const now = Date.now();
        if (inside && now - this.lastGuestPointerPostAt < RemoteDisplayClient.GUEST_POINTER_POST_MS) return;
        this.lastGuestPointerPostAt = now;
        await this.post("presence", {kind: "gpointer", x: Math.max(0, Math.round(x)), y: Math.max(0, Math.round(y)), inside});
    }

    /* ── Mirror-scope requests (guest → host) ─────────────────────── */

    /** Ask the host to switch the DOM mirror's scope (content ↔ app).
     *  The host's settings gate whether guest requests are honored —
     *  a refusal keeps the current scope (the popup badges which scope
     *  it is watching either way). */
    async sendScopeRequest(scope: "content" | "app"): Promise<void> {
        await this.post("presence", {kind: "scopereq", scope});
    }
}
