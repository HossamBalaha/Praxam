/**
 * webrtc-transport.ts — the direct P2P datachannel transport for
 * ONE-ON-ONE collab sessions.
 *
 * With exactly one host and one guest connected, the heavy op kinds
 * (frames, audio/voice chunks, terminal output) no longer need the
 * relay hop: the host offers an RTCPeerConnection with one ORDERED
 * RELIABLE DataChannel ("praxam"), the guest answers, and signaling
 * (SDP + ICE) rides the relay's {kind:"webrtc"} PRESENCE ops — a tiny
 * control channel either side can address to the other participant
 * only. While the channel is open both sides route those op kinds
 * through it as the same JSON op envelopes the SSE stream carries
 * (both paths parse through ONE handler); the relay POST for them is
 * SKIPPED. On close/error both sides resume relay-only instantly —
 * the datachannel is a pure accelerator, never a dependency.
 *
 * Flow control: the sender pauses above 1 MB of buffered data and
 * resumes on bufferedamountlow (SendFlowController — pure, tested). A
 * hard 5 s timeout to channel open falls back silently.
 *
 * NAT traversal: the connection is configured with STUN plus — when
 * the collaboration settings carry one — a TURN relay entry appended
 * AFTER the STUN entry (BuildIceServers, pure + injectable), so pairs
 * a direct/STUN path cannot reach (symmetric NAT, strict firewalls)
 * still connect P2P through the user's own TURN server instead of
 * silently dropping to the relay hop.
 *
 * Big messages: SCTP rejects single frames near ~256 KB, so send()
 * transparently chunks oversized payloads into ≤200 KB chunk frames
 * (lib/webrtc-chunking.ts — pure, tested) and the channel's receive
 * wiring reassembles them before onMessage fires — an oversized frame
 * no longer bounces to the relay; the relay fallback stays for
 * transport-level failures only.
 *
 * The pure parts (signal envelope parse/build, the flow-control state
 * machine, the ICE-server builder, the chunk send/receive paths) are
 * unit-tested in __tests__/webrtc-transport.test.ts and
 * __tests__/webrtc-chunking.test.ts; the transport class is
 * framework-free and takes an injectable RTCPeerConnection factory so
 * the tests can mock it.
 */

import {IsTurnServerUrl, loadCollabSettings} from "@/lib/collab-store";
import {
    CreateChunkReassemblyBuffer,
    DecodeChunkedMessage,
    EncodeChunkedMessage,
    Utf8ByteLength,
    WEBRTC_CHUNK_FRAME_BYTES,
    WEBRTC_CHUNK_REASSEMBLY_CAP_BYTES,
    type ChunkReassemblyBuffer,
} from "@/lib/webrtc-chunking";

/* ── The signal envelope (rides presence {kind:"webrtc"}) ────────── */

export type WebrtcPhase = "offer" | "answer" | "ice" | "bye";

/** The signaling body a phase carries (JSON): an SDP description or
 *  one ICE candidate. */
export interface WebrtcSignalBody {
    sdp?: {type: string; sdp: string};
    candidate?: {candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null; usernameFragment?: string | null};
}

export const WEBRTC_CHANNEL_NAME = "praxam";
export const WEBRTC_SIGNAL_BODY_MAX_CHARS = 16 * 1024;
export const WEBRTC_TARGET_MAX_CHARS = 64;

/** The STUN servers the connection is configured with (a public STUN
 *  server covers most direct pairs; a configured TURN relay — see
 *  BuildIceServers — extends the reach through NATs a direct path
 *  cannot cross, and the relay remains the last fallback). */
export const WEBRTC_STUN_SERVERS: Array<{urls: string}> = [{urls: "stun:stun.l.google.com:19302"}];

/** The TURN relay credentials as the collaboration settings carry
 *  them (strings, empty = unconfigured — see lib/collab-store.ts). */
export interface TurnIceSettings {
    turnUrl: string;
    turnUsername: string;
    turnCredential: string;
}

/** The ICE server entries the transport configures its peer
 *  connection with: the STUN entry first, the configured TURN entry
 *  appended AFTER it. The TURN entry appears only when its URL has the
 *  turn:/turns: scheme with a host (IsTurnServerUrl's contract, shared
 *  with the settings store); username/credential ride along whenever
 *  they are non-empty (RTCIceServer treats both as optional). Pure +
 *  injectable — tests pass settings directly; the default transport
 *  factory reads them from the collab store at connect time. */
export function BuildIceServers(settings: TurnIceSettings): Array<{urls: string[]; username?: string; credential?: string}> {
    const servers: Array<{urls: string[]; username?: string; credential?: string}> = [{urls: [WEBRTC_STUN_SERVERS[0]!.urls]}];
    if (IsTurnServerUrl(settings.turnUrl)) {
        const turn: {urls: string[]; username?: string; credential?: string} = {urls: [settings.turnUrl]};
        if (settings.turnUsername.length > 0) turn.username = settings.turnUsername;
        if (settings.turnCredential.length > 0) turn.credential = settings.turnCredential;
        servers.push(turn);
    }
    return servers;
}

/** Read the TURN settings for the default peer-connection factory —
 *  the collab store when a window exists, empty (STUN-only) otherwise.
 *  Both peers run this independently: each browser contributes its
 *  own relay credentials to its own ICE gathering. */
function loadTurnIceSettings(): TurnIceSettings {
    try {
        const settings = loadCollabSettings();
        return {turnUrl: settings.turnUrl, turnUsername: settings.turnUsername, turnCredential: settings.turnCredential};
    } catch {
        return {turnUrl: "", turnUsername: "", turnCredential: ""};
    }
}

/** Build one signal envelope for the relay presence channel. Pure. */
export function BuildWebrtcSignal(phase: WebrtcPhase, body: string, to?: string): { kind: "webrtc"; phase: WebrtcPhase; body: string; to?: string } {
    return to !== undefined ? {kind: "webrtc", phase, body, to} : {kind: "webrtc", phase, body};
}

/** Parse + validate one inbound webrtc signal payload — the relay's
 *  door check and both peers' trust boundary. `to` (≤64 chars) is the
 *  TARGET participant id (absent = broadcast); `body` is the JSON
 *  signal (≤16 KB). Returns null on any violation. Pure. */
export function ParseWebrtcSignal(raw: unknown): { phase: WebrtcPhase; body: string; to?: string } | null {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    if (r.kind !== "webrtc") return null;
    if (r.phase !== "offer" && r.phase !== "answer" && r.phase !== "ice" && r.phase !== "bye") return null;
    if (typeof r.body !== "string" || r.body.length === 0 || r.body.length > WEBRTC_SIGNAL_BODY_MAX_CHARS) return null;
    if (r.to !== undefined && r.to !== null) {
        if (typeof r.to !== "string" || r.to.length === 0 || r.to.length > WEBRTC_TARGET_MAX_CHARS) return null;
    }
    return {
        phase: r.phase,
        body: r.body,
        ...(typeof r.to === "string" && r.to.length > 0 ? {to: r.to} : {}),
    };
}

/** Serialize one signal body to the envelope's JSON string. Pure. */
export function BuildSignalBody(body: WebrtcSignalBody): string {
    return JSON.stringify(body);
}

/** Parse one envelope body back into its SDP/candidate shape — null
 *  on malformed JSON or an empty body. Pure. */
export function ParseSignalBody(body: string): WebrtcSignalBody | null {
    let parsed: unknown;
    try {
        parsed = JSON.parse(body);
    } catch {
        return null;
    }
    if (!parsed || typeof parsed !== "object") return null;
    const r = parsed as Record<string, unknown>;
    const out: WebrtcSignalBody = {};
    if (r.sdp && typeof r.sdp === "object") {
        const sdp = r.sdp as Record<string, unknown>;
        if (typeof sdp.type !== "string" || typeof sdp.sdp !== "string") return null;
        out.sdp = {type: sdp.type, sdp: sdp.sdp};
    }
    if (r.candidate && typeof r.candidate === "object") {
        const c = r.candidate as Record<string, unknown>;
        if (typeof c.candidate !== "string") return null;
        out.candidate = {
            candidate: c.candidate,
            ...(typeof c.sdpMid === "string" || c.sdpMid === null ? {sdpMid: c.sdpMid as string | null} : {}),
            ...(typeof c.sdpMLineIndex === "number" ? {sdpMLineIndex: c.sdpMLineIndex} : {}),
            ...(typeof c.usernameFragment === "string" || c.usernameFragment === null ? {usernameFragment: c.usernameFragment as string | null} : {}),
        };
    }
    if (!out.sdp && !out.candidate) return null;
    return out;
}

/* ── The flow-control state machine (pure) ───────────────────────── */

/**
 * The datachannel send gate: pause once `bufferedAmount` crosses the
 * pause threshold (default 1 MB), resume when it drains back to the
 * resume threshold (default 256 KB — the bufferedamountlow event's
 * neighborhood). Pure and synchronous; the transport queries it per
 * send and the channel's bufferedamountlow handler simply lets the
 * next canSend un-pause.
 */
export class SendFlowController {
    private paused = false;

    constructor(
        private readonly pauseBytes: number = 1_048_576,
        private readonly resumeBytes: number = 262_144
    ) {}

    /** Whether a send is allowed at the current buffered amount. */
    canSend(bufferedAmount: number): boolean {
        if (this.paused) {
            if (bufferedAmount <= this.resumeBytes) {
                this.paused = false;
                return true;
            }
            return false;
        }
        if (bufferedAmount > this.pauseBytes) {
            this.paused = true;
            return false;
        }
        return true;
    }

    /** Whether sends are currently paused (the UI may surface it). */
    get isPaused(): boolean {
        return this.paused;
    }

    /** Force the paused state (testing / explicit resume hooks). */
    reset(): void {
        this.paused = false;
    }
}

/* ── The transport ───────────────────────────────────────────────── */

/** The channel-open deadline — a pair that cannot connect within it
 *  falls back to relay-only silently (no session interruption). */
export const WEBRTC_OPEN_TIMEOUT_MS = 5_000;

/** The minimal peer-connection surface the transport needs (the real
 *  RTCPeerConnection satisfies it; tests inject a fake). */
export interface PeerConnectionLike {
    createDataChannel: (label: string, options?: {ordered?: boolean}) => DataChannelLike;
    createOffer: () => Promise<{type: string; sdp: string}>;
    createAnswer: () => Promise<{type: string; sdp: string}>;
    setLocalDescription: (desc: {type: string; sdp: string}) => Promise<void>;
    setRemoteDescription: (desc: {type: string; sdp: string}) => Promise<void>;
    addIceCandidate: (candidate: {candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null}) => Promise<void>;
    onicecandidate: ((event: {candidate: unknown}) => void) | null;
    onconnectionstatechange: (() => void) | null;
    /** The ANSWERER's channel arrival (the offerer creates its own via
     *  createDataChannel; the answerer receives it here). */
    ondatachannel: ((event: {channel: DataChannelLike}) => void) | null;
    close: () => void;
    getStats: () => Promise<ArrayLike<Record<string, unknown>>>;
    connectionState?: string;
}

/** The minimal datachannel surface the transport needs. */
export interface DataChannelLike {
    ordered: boolean;
    readyState: string;
    bufferedAmount: number;
    bufferedAmountLowThreshold: number;
    onopen: (() => void) | null;
    onmessage: ((event: {data: string}) => void) | null;
    onclose: (() => void) | null;
    onerror: (() => void) | null;
    onbufferedamountlow: (() => void) | null;
    send: (data: string) => void;
    close: () => void;
}

export interface WebRTCTransportOptions {
    /** This participant's id (never rides the wire — only logging). */
    selfId: string;
    /** The peer's participant id (signals are addressed to them). */
    peerId: string;
    /** Ship one signal envelope to the peer (a presence POST). */
    sendSignal: (payload: {kind: "webrtc"; phase: WebrtcPhase; body: string; to?: string}) => void;
    onOpen?: () => void;
    onMessage?: (text: string) => void;
    onClose?: () => void;
    /** Fired on failure — always followed by onClose (relay resumes). */
    onError?: (message: string) => void;
    /** Injectable factory (tests mock it; the default is the browser's). */
    peerConnectionFactory?: () => PeerConnectionLike;
}

/**
 * One direct P2P transport instance. The HOST calls createOffer(); the
 * GUEST answers an arriving offer through handleSignal() (which builds
 * and sends the answer). All SDP/ICE exchange goes through the
 * sendSignal callback — the relay presence channel.
 */
export class WebRTCDirectTransport {
    private readonly opts: WebRTCTransportOptions;
    private readonly pc: PeerConnectionLike;
    private channel: DataChannelLike | null = null;
    private readonly flow = new SendFlowController();
    /* The receive-side chunk reassembly buffer — a partial oversized
     * message lands here frame by frame until its last chunk arrives
     * (the buffer cap + stale sweep in lib/webrtc-chunking.ts keep a
     * dead peer's half-message from squatting memory). */
    private readonly assembly: ChunkReassemblyBuffer = CreateChunkReassemblyBuffer();
    private open = false;
    private disposed = false;
    /* The channel-open deadline handle — the GLOBAL timer (the browser's
     * window.setTimeout IS the global; the node test environment only has
     * globalThis.setTimeout). ReturnType keeps the number/Timeout union
     * honest across both worlds. */
    private openTimer: ReturnType<typeof setTimeout> | undefined;
    private pendingCandidates: Array<{candidate: string; sdpMid?: string | null; sdpMLineIndex?: number | null}> = [];
    private remoteReady = false;

    constructor(opts: WebRTCTransportOptions) {
        this.opts = opts;
        const factory = opts.peerConnectionFactory ?? (() => new RTCPeerConnection({iceServers: BuildIceServers(loadTurnIceSettings())}) as unknown as PeerConnectionLike);
        this.pc = factory();
        // HARD OPEN TIMEOUT — a pair that cannot connect within it
        // falls back to relay-only silently.
        this.openTimer = setTimeout(() => {
            if (!this.open && !this.disposed) {
                this.opts.onError?.("webrtc: channel-open timeout");
                this.close(false);
            }
        }, WEBRTC_OPEN_TIMEOUT_MS);
        this.pc.onicecandidate = (event) => {
            if (this.disposed) return;
            const candidate = event.candidate as {candidate?: string; sdpMid?: string | null; sdpMLineIndex?: number | null} | null;
            if (!candidate || typeof candidate.candidate !== "string" || candidate.candidate.length === 0) return;
            this.opts.sendSignal(BuildWebrtcSignal("ice", BuildSignalBody({candidate: {candidate: candidate.candidate, sdpMid: candidate.sdpMid ?? null, sdpMLineIndex: candidate.sdpMLineIndex ?? null}}), this.opts.peerId));
        };
        this.pc.onconnectionstatechange = () => {
            if (this.disposed) return;
            const state = this.pc.connectionState ?? "";
            if (state === "failed" || state === "disconnected" || state === "closed") {
                this.opts.onError?.(`webrtc: connection ${state}`);
                this.close(false);
            }
        };
        // The ANSWERER receives the offerer's channel here (the offerer
        // wired its own through createDataChannel).
        this.pc.ondatachannel = (event) => {
            if (this.disposed) return;
            this.attachChannel(event.channel);
        };
    }

    /** Whether the datachannel is open (the send-routing gate). */
    isOpen(): boolean {
        return this.open && !this.disposed && this.channel !== null && this.channel.readyState === "open";
    }

    /** HOST side: create the channel + offer and start signaling. */
    async createOffer(): Promise<void> {
        if (this.disposed || this.channel !== null) return;
        const channel = this.pc.createDataChannel(WEBRTC_CHANNEL_NAME, {ordered: true});
        this.wireChannel(channel);
        const offer = await this.pc.createOffer();
        await this.pc.setLocalDescription(offer);
        this.opts.sendSignal(BuildWebrtcSignal("offer", BuildSignalBody({sdp: {type: offer.type, sdp: offer.sdp}}), this.opts.peerId));
    }

    /** Wire one channel's events (the offer side creates it; the
     *  answer side receives it via ondatachannel semantics, which the
     *  fake-driven tests exercise through attachChannel). */
    private wireChannel(channel: DataChannelLike): void {
        this.channel = channel;
        channel.onopen = () => {
            if (this.disposed) return;
            this.open = true;
            if (this.openTimer !== undefined) {
                clearTimeout(this.openTimer);
                this.openTimer = undefined;
            }
            this.opts.onOpen?.();
        };
        channel.onmessage = (event) => {
            if (this.disposed) return;
            // The receive-side chunk codec: an ordinary op envelope
            // passes straight through; chunk frames assemble until the
            // ORIGINAL oversized message is whole — onMessage only ever
            // sees complete messages, on both peers.
            const decoded = DecodeChunkedMessage(this.assembly, String(event.data));
            if (decoded.status === "deliver") this.opts.onMessage?.(decoded.text);
        };
        channel.onclose = () => {
            if (this.disposed) return;
            this.open = false;
            this.opts.onClose?.();
        };
        channel.onerror = () => {
            if (this.disposed) return;
            this.opts.onError?.("webrtc: channel error");
            this.open = false;
            this.opts.onClose?.();
        };
        // The flow-control resume hook — the low event lets the next
        // canSend pass; no state to mutate eagerly.
        channel.onbufferedamountlow = () => {
            /* resumed lazily by canSend */
        };
    }

    /** TEST/ANSWER-side hook: attach a channel the pc surfaces
     *  (ondatachannel on the real API; the tests call it directly). */
    attachChannel(channel: DataChannelLike): void {
        if (this.disposed || this.channel !== null) return;
        this.wireChannel(channel);
    }

    /** Inbound signaling (answers, ICE candidates, a peer's bye). The
     *  GUEST side also creates its answer here when an offer arrives. */
    async handleSignal(signal: {phase: WebrtcPhase; body: string}): Promise<void> {
        if (this.disposed) return;
        if (signal.phase === "bye") {
            this.close(false);
            return;
        }
        const parsed = ParseSignalBody(signal.body);
        if (!parsed) return;
        if (signal.phase === "offer" && parsed.sdp) {
            await this.pc.setRemoteDescription(parsed.sdp);
            this.remoteReady = true;
            await this.drainPendingCandidates();
            const answer = await this.pc.createAnswer();
            await this.pc.setLocalDescription(answer);
            this.opts.sendSignal(BuildWebrtcSignal("answer", BuildSignalBody({sdp: {type: answer.type, sdp: answer.sdp}}), this.opts.peerId));
            return;
        }
        if (signal.phase === "answer" && parsed.sdp) {
            await this.pc.setRemoteDescription(parsed.sdp);
            this.remoteReady = true;
            await this.drainPendingCandidates();
            return;
        }
        if (signal.phase === "ice" && parsed.candidate) {
            const candidate = parsed.candidate;
            // ICE may arrive before the remote description — queue.
            if (!this.remoteReady) {
                this.pendingCandidates.push({candidate: candidate.candidate, sdpMid: candidate.sdpMid ?? null, sdpMLineIndex: candidate.sdpMLineIndex ?? null});
                return;
            }
            try {
                await this.pc.addIceCandidate({candidate: candidate.candidate, sdpMid: candidate.sdpMid ?? null, sdpMLineIndex: candidate.sdpMLineIndex ?? null});
            } catch {
                /* a stale/dupe candidate — ignore */
            }
        }
    }

    /** Apply the candidates that arrived before the remote description. */
    private async drainPendingCandidates(): Promise<void> {
        const queued = this.pendingCandidates;
        this.pendingCandidates = [];
        for (const candidate of queued) {
            try {
                await this.pc.addIceCandidate(candidate);
            } catch {
                /* stale — ignore */
            }
        }
    }

    /** Send one op envelope — false while paused/closed (the caller
     *  falls back to the relay POST). An oversized message (SCTP
     *  rejects single frames near ~256 KB) is transparently chunked
     *  into ≤200 KB frames the receiving side reassembles — it stays
     *  on the P2P path; only payloads past the 8 MB reassembly cap
     *  refuse (false — the relay decides those on its own terms), and
     *  a mid-burst transport failure still returns false so the whole
     *  message re-rides the relay. */
    send(text: string): boolean {
        if (!this.isOpen()) return false;
        const channel = this.channel;
        if (!channel) return false;
        if (!this.flow.canSend(channel.bufferedAmount)) return false;
        const payloadBytes = Utf8ByteLength(text);
        if (payloadBytes > WEBRTC_CHUNK_REASSEMBLY_CAP_BYTES) return false;
        // BIG MESSAGES: chunk once the gate passes, then push every
        // frame of the split in one burst — an in-flight chunked
        // message must complete (a half-split would strand the peer's
        // assembly; the stale sweep would retire it later, but the
        // burst is bounded by the 8 MB cap and SCTP drains it).
        if (payloadBytes > WEBRTC_CHUNK_FRAME_BYTES) {
            const frames = EncodeChunkedMessage(text, WEBRTC_CHUNK_FRAME_BYTES);
            try {
                for (const frame of frames) channel.send(frame);
                return true;
            } catch {
                return false;
            }
        }
        try {
            channel.send(text);
            return true;
        } catch {
            return false;
        }
    }

    /** The connection's current round-trip time (ms) from getStats —
     *  null when no sample is available. */
    async getStatsRtt(): Promise<number | null> {
        if (this.disposed) return null;
        try {
            const stats = await this.pc.getStats();
            for (const entry of Array.from(stats) as Array<Record<string, unknown>>) {
                const rtt = entry.currentRoundTripTime;
                if (typeof rtt === "number" && rtt >= 0) {
                    return Math.round(rtt * 1000);
                }
            }
        } catch {
            /* stats unavailable */
        }
        return null;
    }

    /** Tear the transport down; `sendBye` tells the peer (the relay
     *  resumes on their side through their onClose). */
    close(sendBye = true): void {
        if (this.disposed) return;
        this.disposed = true;
        if (this.openTimer !== undefined) {
            clearTimeout(this.openTimer);
            this.openTimer = undefined;
        }
        if (sendBye) {
            try {
                // The bye body is an opaque marker — the peer's
                // handleSignal checks the PHASE before parsing it.
                this.opts.sendSignal(BuildWebrtcSignal("bye", "bye", this.opts.peerId));
            } catch {
                /* best-effort bye */
            }
        }
        const wasOpen = this.open;
        this.open = false;
        // A closing channel abandons every partial reassembly — its
        // chunks can never complete anyway.
        this.assembly.partials.clear();
        this.assembly.heldBytes = 0;
        try {
            this.channel?.close();
        } catch {
            /* already closed */
        }
        this.channel = null;
        try {
            this.pc.close();
        } catch {
            /* already closed */
        }
        if (wasOpen) this.opts.onClose?.();
    }
}
