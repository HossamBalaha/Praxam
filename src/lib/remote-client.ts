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
 *     announcement.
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

    // Frame bookkeeping: the blob URLs of the last few frames (a
    // shallow ring — see consumeFrame) + the rolling 5 s window behind
    // the fps estimate.
    private static readonly URL_RING = 4;
    private frameUrlRing: {url: string; isBlob: boolean}[] = [];
    private frameTimes: number[] = [];

    // The CSS channel's guest-side cache: styleHash → the stylesheet
    // text the host sealed alongside a frame once. The DOM engine's
    // frames arrive as SVG stubs; the stylesheet rides only when it
    // CHANGED, so a cache hit is the normal path (the whole-app CSS
    // no longer downloads on every frame — it downloads once per
    // theme switch). A missed hash (the css frame was dropped by the
    // relay's droppable-frame policy) is requested back (cssmiss).
    private static readonly CSS_CACHE_MAX = 6;
    private cssByHash = new Map<string, string>();
    private lastCssMissAt = 0;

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
        void this.post("leave");
        this.es?.close();
        this.es = null;
        this.revokeLastFrame();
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
        this.es = new EventSource(`/api/collab?${params.toString()}`);
        this.es.onopen = () => {
            this.attempts = 0;
            this.cb.onStatus("connected");
            void this.post("join");
            void this.post("presence", {kind: "cryptocap", aead: supportsAesGcm()});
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
            this.cb.onUnreachable(true);
            this.cb.onStatus("offline");
            return;
        }
        if (probeJson?.full) {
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
                const peers = (Array.isArray(ev.peers) ? ev.peers : []) as GuestUser[];
                this.cb.onRoster(peers.filter((p) => p.id !== this.identity.id));
                this.cb.onMode(
                    ev.mode === "individual" ? "individual" : "mirror",
                    (ev.hostUser as GuestUser | null) ?? null
                );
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
                    | {kind?: string; user?: GuestUser; label?: string; scale?: number; fit?: boolean}
                    | undefined;
                if (!payload?.user || payload.user.id === this.identity.id) break;
                if (payload.kind === "uiaction" && typeof payload.label === "string") {
                    this.cb.onHostAction(payload.user, payload.label);
                } else if (payload.kind === "viewport") {
                    const parsed = parseRemoteViewport(payload);
                    if (parsed) this.cb.onViewport(parsed);
                }
                break;
            }
            case "op": {
                const payload = ev.payload as ({kind?: string; user?: GuestUser; data?: string} & Record<string, unknown>) | undefined;
                if (!payload?.user || payload.user.id === this.identity.id) break;
                if (payload.kind === "frame") void this.consumeFrame(payload);
                break;
            }
            case "mode": {
                this.cb.onMode(ev.mode === "individual" ? "individual" : "mirror", null);
                break;
            }
            case "password": {
                // Door rotation — connected guests are unaffected (they
                // authenticated at the door).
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
        // (the frame is dropped — an unstyled frame is worse than no
        // frame; the previous picture stays on screen).
        const styleHash = meta.styleHash ?? null;
        if (styleHash !== null) {
            const cssData = payload.cssData;
            if (typeof cssData === "string" && cssData.length > 0 && cssData.length <= REMOTE_FRAME_CSS_MAX_CHARS) {
                const css = await this.unsealFramePart(cssData, meta.enc);
                if (css !== null && css.length > 0) {
                    this.cssByHash.set(styleHash, css);
                    while (this.cssByHash.size > RemoteDisplayClient.CSS_CACHE_MAX) {
                        const oldest = this.cssByHash.keys().next().value;
                        if (oldest === undefined) break;
                        this.cssByHash.delete(oldest);
                    }
                }
            }
            const css = this.cssByHash.get(styleHash) ?? null;
            if (css === null) {
                void this.requestCss(styleHash);
                return;
            }
            text = stitchFrameCss(text, css);
        }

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
                seq: meta.seq,
                cx: meta.cx ?? null,
                cy: meta.cy ?? null,
                engine: meta.engine,
                at: now,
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

    /* ── Outbound ops ────────────────────────────────────────────── */

    /** Ship one input op to the host (sealed; read-only rooms never
     *  ship — the popup renders the view-only badge instead). */
    async sendInput(op: RemoteInputOp, allowed: boolean): Promise<void> {
        if (!allowed) return;
        if (!this.roomKey && !this.roomSecret) return;
        const wrapped = await sealOp(this.roomKey, this.roomSecret, JSON.stringify(op));
        if (wrapped) await this.post("op", {kind: "input", data: wrapped});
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
}
