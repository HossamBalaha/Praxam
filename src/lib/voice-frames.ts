/**
 * voice-frames.ts — the shared helpers of the VOICE CHAT layer (guest
 * microphones with spatial audio playback).
 *
 * A voice chunk is one ~500 ms Opus-in-WebM MediaRecorder slice of a
 * participant's microphone, AES-GCM sealed with the room key exactly
 * like an input op and broadcast through the relay's "voice" OP kind —
 * DROPPABLE like a frame (a backed-up pipe skips a chunk rather than
 * queueing behind it), never stored in the at-rest frame cache. The
 * gap arithmetic is therefore the SAME as the screen-audio player's
 * (audio-frames.ts): a hole flushes + re-anchors the sealed stream.
 *
 * SPATIAL MIX: each sender plays through a PannerNode (HRTF) whose
 * position is derived from the sender's LIVE cursor in frame
 * coordinates — you HEAR where the other participant's hand is on the
 * shared screen:
 *   pannerX = (x − frameW/2) / frameW × 2.5   (−1.25 … +1.25)
 *   pannerZ = 1 + (1 − y/frameH) × 2          (1 … 3 — depth)
 *
 * The pure helpers are unit-tested (__tests__/voice-frames.test.ts);
 * SpatialVoicePlayer is the browser-only per-sender MediaSource +
 * PannerNode pipeline both the guest popup and the host card share.
 */

import {ConcealmentRemoveRange, NextExpectedSeq, ShouldFlush, type AudioSeqAnchor} from "@/lib/audio-frames";

/* Re-exported for the players' shared gap logic — one implementation
 * behind both audio paths. */
export {ConcealmentRemoveRange, NextExpectedSeq, ShouldFlush};
export type {AudioSeqAnchor};

/** One voice chunk on the wire — the same capitalized shape as the
 *  screen-audio RemoteAudioChunk, discriminated by Kind "voice". */
export interface RemoteVoiceChunk {
    Kind: "voice";
    Mime: string;
    Seq: number;
    Data: string;
}

/** The sealed base64 payload of one chunk may reach this size (24 kbps
 *  Opus × ~500 ms, × 4/3 base64 inflation, × the sealing envelope) —
 *  anything past it is hostile and refused. Mirrored by the relay's
 *  own cap. */
export const VOICE_CHUNK_MAX_CHARS = 64 * 1024;

/** Parse + validate one inbound voice-chunk op payload — the players
 *  trust only what this returns (a hostile peer must never push
 *  arbitrary bytes into a MediaSource path). Mirrors the relay's own
 *  validation. */
export function ParseRemoteVoiceChunk(raw: unknown): RemoteVoiceChunk | null {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    if (r.Kind !== "voice") return null;
    const mime = r.Mime;
    const seq = r.Seq;
    const data = r.Data;
    if (typeof mime !== "string" || mime.length === 0 || mime.length > 64) return null;
    if (/[\u0000-\u001f\u007f]/.test(mime)) return null;
    if (typeof seq !== "number" || !Number.isInteger(seq) || seq < 0 || seq > Number.MAX_SAFE_INTEGER) return null;
    if (typeof data !== "string" || data.length === 0 || data.length > VOICE_CHUNK_MAX_CHARS) return null;
    return {Kind: "voice", Mime: mime, Seq: seq, Data: data};
}

/** The spatial position of one sender, from their LIVE cursor in
 *  frame coordinates — the panner mapping documented in the header.
 *  Pure; degenerate frame dims fall back to the centered listener
 *  position (x=0, z=2). */
export function ComputeSpatialPosition(x: number, y: number, frameW: number, frameH: number): { x: number; z: number } {
    if (!(frameW > 0) || !(frameH > 0) || !Number.isFinite(x) || !Number.isFinite(y)) {
        return {x: 0, z: 2};
    }
    const pannerX = ((x - frameW / 2) / frameW) * 2.5;
    const pannerZ = 1 + (1 - y / frameH) * 2;
    return {x: pannerX, z: pannerZ};
}

/* ── The browser-only per-sender player ─────────────────────────── */

/** The lazy shared AudioContext every SpatialVoicePlayer routes
 *  through (browsers cap AudioContexts; one per page is plenty). */
let sharedVoiceContext: AudioContext | null = null;

function getSharedVoiceContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    const w = window as unknown as {AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext};
    const Ctor = w.AudioContext ?? w.webkitAudioContext;
    if (!Ctor) return null;
    if (sharedVoiceContext === null) {
        try {
            sharedVoiceContext = new Ctor();
        } catch {
            return null;
        }
    }
    return sharedVoiceContext;
}

/** lib.dom's MediaSource typings predate close(); the runtime method
 *  exists everywhere MSE does — call it defensively. */
function closeMediaSource(ms: MediaSource | null): void {
    if (!ms) return;
    const maybeClose = ms as MediaSource & {close?: () => void};
    try {
        if (typeof maybeClose.close === "function") maybeClose.close();
    } catch {
        /* already closed */
    }
}

/**
 * One sender's spatial voice player: a per-sender MediaSource pipeline
 * (the same pattern as the popup's screen-audio player) PLUS a
 * PannerNode (HRTF) the cursor streams position live. Dropped chunks
 * (voice ops are droppable) flush + re-anchor the sealed stream;
 * `blocked` reports the autoplay-policy state so the UI can offer the
 * "tap to enable audio" affordance.
 */
export class SpatialVoicePlayer {
    private readonly senderId: string;
    private ms: MediaSource | null = null;
    private sb: SourceBuffer | null = null;
    private el: HTMLAudioElement | null = null;
    private url = "";
    private panner: PannerNode | null = null;
    private pending: Uint8Array<ArrayBuffer>[] = [];
    private expected: AudioSeqAnchor = null;
    private closed = false;
    /** The autoplay-policy verdict — true while play() is blocked; the
     *  UI offers a tap affordance (a user gesture retries). */
    public blocked = false;
    /** Best-effort callback surface for the UI (a level meter, the
     *  blocked flag). */
    public onStateChange: (() => void) | null = null;

    constructor(senderId: string) {
        this.senderId = senderId;
    }

    /** Ensure the player exists (idempotent) — booted lazily by the
     *  first chunk; returns false when MSE/Opus is unsupported here. */
    private ensurePlayer(): boolean {
        if (this.closed) return false;
        if (this.ms) return true;
        if (typeof MediaSource === "undefined") return false;
        let mediaSource: MediaSource;
        try {
            mediaSource = new MediaSource();
        } catch {
            return false;
        }
        const url = URL.createObjectURL(mediaSource);
        this.url = url;
        this.ms = mediaSource;
        mediaSource.addEventListener("sourceopen", () => {
            if (this.closed) return;
            let sb: SourceBuffer;
            try {
                sb = mediaSource.addSourceBuffer("audio/webm; codecs=opus");
            } catch {
                closeMediaSource(mediaSource);
                this.ms = null;
                return;
            }
            sb.mode = "sequence";
            this.sb = sb;
            sb.addEventListener("updateend", () => this.drain());
            sb.addEventListener("error", () => this.flush());
            this.drain();
        });
        const el = document.createElement("audio");
        el.volume = 1;
        this.el = el;
        el.src = url;
        // SPATIAL MIX — route the element through a shared-AudioContext
        // PannerNode (HRTF) positioned by the sender's live cursor.
        const ctx = getSharedVoiceContext();
        if (ctx) {
            try {
                const source = ctx.createMediaElementSource(el);
                const panner = ctx.createPanner();
                panner.panningModel = "HRTF";
                panner.positionX.value = 0;
                panner.positionZ.value = 2;
                panner.positionY.value = 0;
                source.connect(panner);
                panner.connect(ctx.destination);
                this.panner = panner;
            } catch {
                /* no spatial mix — the element plays dry */
            }
        }
        try {
            void el.play().then(() => {
                this.blocked = false;
                this.onStateChange?.();
            }).catch(() => {
                // Autoplay policy — a later user gesture retries.
                this.blocked = true;
                this.onStateChange?.();
            });
        } catch {
            /* play() refused — the retry affordance covers it */
        }
        return true;
    }

    /** Retry playback after a user gesture (the tap affordance). */
    retryPlay(): void {
        const el = this.el;
        if (!el) return;
        try {
            void el.play().then(() => {
                this.blocked = false;
                this.onStateChange?.();
            }).catch(() => {
                this.blocked = true;
                this.onStateChange?.();
            });
        } catch {
            /* still blocked */
        }
    }

    /** Move the sender's panner to their live cursor position. */
    setPosition(x: number, y: number, frameW: number, frameH: number): void {
        if (!this.panner) return;
        const pos = ComputeSpatialPosition(x, y, frameW, frameH);
        try {
            this.panner.positionX.value = pos.x;
            this.panner.positionZ.value = pos.z;
            this.panner.positionY.value = 0;
        } catch {
            /* panner gone — the element keeps playing dry */
        }
    }

    /** Flush + re-anchor after a dropped chunk or an append error. */
    private flush(): void {
        this.pending = [];
        const sb = this.sb;
        if (!sb) return;
        try {
            if (sb.updating) sb.abort();
        } catch {
            /* not abortable — remove() below still runs */
        }
        try {
            if (sb.buffered.length > 0) {
                const start = sb.buffered.start(0);
                const end = sb.buffered.end(sb.buffered.length - 1);
                const trim = ConcealmentRemoveRange(start, end);
                if (trim) sb.remove(trim.start, trim.end);
            }
        } catch {
            /* nothing buffered */
        }
    }

    /** Feed one appended chunk when the SourceBuffer is idle. */
    private drain(): void {
        const sb = this.sb;
        if (!sb || sb.updating || this.pending.length === 0) return;
        const next = this.pending.shift();
        if (!next) return;
        try {
            sb.appendBuffer(next);
        } catch {
            this.flush();
        }
    }

    /** One UNSEALED base64 chunk arrived: guard the seq, then append. */
    appendChunk(seq: number, base64: string): void {
        if (this.closed) return;
        let binary = "";
        try {
            binary = atob(base64);
        } catch {
            return; // not base64 — skip
        }
        if (binary.length === 0) return;
        if (!this.ensurePlayer()) return;
        const expected = this.expected;
        // A stale/duplicate arrival is dropped — never rewound; a GAP
        // (the relay dropped a chunk) flushes + re-anchors.
        if (expected !== null && seq < expected) return;
        if (ShouldFlush(expected, seq)) this.flush();
        this.expected = NextExpectedSeq(this.expected, seq);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
        this.pending.push(bytes);
        this.drain();
    }

    /** Tear the player down (the sender left, the session ended). */
    close(): void {
        this.closed = true;
        this.pending = [];
        this.expected = null;
        const sb = this.sb;
        this.sb = null;
        const ms = this.ms;
        this.ms = null;
        const el = this.el;
        this.el = null;
        const url = this.url;
        this.url = "";
        this.panner = null;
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
    }
}

/** The sender-keyed registry of spatial players one surface keeps —
 *  a tiny wrapper so the popup/host share the lifecycle too. */
export class SpatialVoiceMixer {
    private players = new Map<string, SpatialVoicePlayer>();

    /** The mixer's autoplay-blocked verdict (any player blocked). */
    get anyBlocked(): boolean {
        for (const p of this.players.values()) {
            if (p.blocked) return true;
        }
        return false;
    }

    /** Retry every blocked player after a user gesture. */
    retryAll(): void {
        for (const p of this.players.values()) p.retryPlay();
    }

    /** Feed one unsealed chunk from a sender (creating their player on
     *  first voice). */
    append(senderId: string, seq: number, base64: string): void {
        let player = this.players.get(senderId);
        if (!player) {
            player = new SpatialVoicePlayer(senderId);
            this.players.set(senderId, player);
        }
        player.appendChunk(seq, base64);
    }

    /** Reposition one sender's panner to their live cursor. */
    position(senderId: string, x: number, y: number, frameW: number, frameH: number): void {
        this.players.get(senderId)?.setPosition(x, y, frameW, frameH);
    }

    /** Tear down one sender (they left). */
    drop(senderId: string): void {
        const player = this.players.get(senderId);
        if (player) {
            player.close();
            this.players.delete(senderId);
        }
    }

    /** Tear everything down (the session ended). */
    closeAll(): void {
        for (const player of this.players.values()) player.close();
        this.players.clear();
    }
}
