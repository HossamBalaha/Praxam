import {NextResponse} from "next/server";
import {createHash, randomBytes, randomUUID} from "node:crypto";

/**
 * /api/collab — the live-collaboration relay (the remote display).
 *
 *   GET  /api/collab?room=<id>&uid=<id>&name=<n>&color=<c>&pw=<password>&rot=<min>
 *        → text/event-stream. Registers the caller as a room client
 *          (EventSource cannot POST, so identity — and the join
 *          password — ride the query). Frames pushed to the stream:
 *            data: {"kind":"hello","user":{…},"peers":[{id,name,color}…],"secret":"…"}
 *              — first frame: the connecting user, the current roster
 *                and the room's per-session content-encryption secret.
 *            data: {"kind":"join","user":{…}}     (POST-driven)
 *            data: {"kind":"leave","user":{…}}    (POST leave / stream close)
 *            data: {"kind":"presence","payload":{…}}  (uiaction/cryptocap/viewport/quality)
 *            data: {"kind":"op","payload":{…}}        (frame / input)
 *            data: {"kind":"password","password":"…"}  (host-only — the
 *              rotated door password; connected clients are unaffected)
 *            data: {"kind":"mode","mode":"mirror"|"individual"}
 *            : ping  — heartbeat comment every 15 s.
 *          On stream close the client is removed and a leave is
 *          announced once the user's LAST connection drops (multi-tab
 *          friendly). Rooms are ephemeral: a fresh process simply
 *          starts empty — nobody owes anybody a leave.
 *
 *   POST /api/collab  { room, password, action: "join"|"leave"|"presence"|"op"|"mode",
 *                       user: { id, name, color }, payload? }
 *        → validates (password included), stamps the user into the
 *          payload, and relays it per the remote-display routing:
 *            op {kind:"frame"}   — HOST only, broadcast to every OTHER
 *                                 client (the stream of the owner's
 *                                 running application; every guest's
 *                                 popup renders it).
 *            op {kind:"input"}   — GUEST only, relayed to the HOST
 *                                 alone (the executor); refused in a
 *                                 read-only room (guestPermission
 *                                 "read" — input drives nothing there).
 *            presence viewport   — relayed in MIRROR mode only (the
 *                                 shared zoom level across popups); in
 *                                 INDIVIDUAL mode each popup's viewport
 *                                 is local by contract, so the frame
 *                                 is dropped.
 *          { ok: true } on success (unknown rooms relay to nobody —
 *          still ok, rooms are ephemeral). A wrong password gets
 *          401 {error:"password"} on every action.
 *
 * Room security model (remote-desktop-style):
 *   • Every room has a DOOR PASSWORD. The first GET to a room id
 *     creates it: that joiner is the host, and their pw (falling
 *     back to the room id itself — the room code doubles as the
 *     password in "room-code" mode) becomes the door password.
 *     EXCEPT guest connections (&guest=1, the thin /join client):
 *     they never create a room — a knock on a nonexistent room gets
 *     404 {error:"not-open"} (the join card shows "waiting for the
 *     host" and keeps polling) so an early knocker cannot steal
 *     hostship and block the real host's stream.
 *   • Every GET and every POST re-derives sha256(`${roomId}:${attempt}`)
 *     and compares against the stored verifier — mismatch → 401.
 *   • The hello frame carries a per-room sessionSecret (64 hex
 *     chars, random at creation) that connected clients use as the
 *     AES-GCM key material for op payloads (frames + input).
 *   • Optional rotation (rot=N minutes): a timer replaces the door
 *     password with a fresh random one and tells the HOST only —
 *     rotation changes the door, not the session: already-connected
 *     clients were authenticated at the door and stay connected.
 *
 * Room state lives on globalThis (survives dev-mode module reloads —
 * same pattern as console-sessions/term-sessions) and is capped:
 * MAX_ROOMS rooms, MAX_CLIENTS_PER_ROOM connections per room, with
 * least-recently-active pruning for both. Heartbeats + a
 * missed-heartbeat TTL keep the registry from accumulating zombies.
 * The current door password is kept in MEMORY only
 * (passwordPlainVisibleToHost) so the host's session card can share
 * it — it is never persisted and never leaves except to the host.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/* ── Wire shapes ───────────────────────────────────────────────── */

interface CollabUser {
    id: string;
    name: string;
    color: string;
}

interface CollabClient {
    connId: string;
    user: CollabUser;
    /** Enqueue an SSE `data:` frame (JSON string). `droppable` marks a
     *  payload that may be SKIPPED while this client's stream is still
     *  draining a previous one (a frame: the guest is already behind,
     *  only a fresher frame can catch them up — queueing another one
     *  would just deepen the lag). */
    send: (data: string, droppable?: boolean) => void;
    /** Terminate the response stream. */
    close: () => void;
    /** Remove from the room + clear the heartbeat (idempotent). */
    dispose: () => void;
    joinedAt: number;
    lastSeenAt: number;
}

interface CollabRoom {
    id: string;
    /** connId → client (one user may hold several connections/tabs). */
    clients: Map<string, CollabClient>;
    createdAt: number;
    lastActiveAt: number;
    /** User id of the first joiner — the room's host (the owner whose
     *  screen every popup displays; rotation frames are addressed to
     *  this user only). */
    hostId: string;
    /** The session-wide INTERACTION MODE (the remote-display contract):
     *    "mirror"     — one broadcast stream; popups share the zoom
     *                  level (viewport presence relays);
     *    "individual" — the same stream, but every popup's viewport
     *                  is local (viewport presence is dropped). Guest
     *                  INPUT still routes to the host in both modes. */
    mode: "mirror" | "individual";
    /** Participant cap for this room (distinct user ids, 2–16) — joins
     *  beyond the cap are refused with 409 {error:"full"}. */
    maxUsers: number;
    /** What GUESTS may do in this room ("edit" | "read") — the HOST's
     *  guest-permission setting, fixed at creation and announced in
     *  the hello frame. In a read-only room the relay refuses guest
     *  input ops outright (their clicks would drive nothing); read-only
     *  guests keep RECEIVING every frame. */
    guestPermission: "edit" | "read";
    /** hex sha256 of `${roomId}:${password}` — the stored verifier; the
     *  raw password is never derivable from it. */
    passwordVerifier: string;
    /** The CURRENT door password, in memory only — needed so the host's
     *  session card can display/copy it and share with guests. */
    passwordPlainVisibleToHost: string;
    /** Rotation cadence in minutes (0 = never rotate). */
    rotationMinutes: number;
    /** Armed rotation timer (null when not rotating). */
    rotateTimer: NodeJS.Timeout | null;
    /** Per-room content-encryption secret (64 hex chars, random at
     *  creation) — handed to every authenticated client in the hello
     *  frame and used by them as the AES-GCM key material. */
    sessionSecret: string;
}

interface CollabRegistry {
    rooms: Map<string, CollabRoom>;
}

interface CollabPostBody {
    room?: unknown;
    password?: unknown;
    action?: unknown;
    user?: { id?: unknown; name?: unknown; color?: unknown };
    payload?: unknown;
}

/** Discriminated payloads that leave this route (user stamped in). */
type ValidPresence =
    /* UI-action mirroring (the "what are they doing" layer): a short
     *  label of the interface action the sender just took ("opened the
     *  File menu", "ran Notes.py"). Length-capped,
     *  control-character-free, rendered as TEXT by peers — never
     *  applied to their UI, never markup. */
    | { kind: "uiaction"; user: CollabUser; label: string }
    /* Crypto capability announcement: whether the peer's page is a
     *  secure context (it can open v1 AES-GCM op frames). Senders pick
     *  the v1/v0 envelope by the room's collected capabilities. */
    | { kind: "cryptocap"; user: CollabUser; aead: boolean }
    /* Viewport announcement (popups' shared zoom level — Mirror mode
     *  only; the relay DROPS it in Individual mode: each popup's
     *  viewport is local by contract). */
    | { kind: "viewport"; user: CollabUser; scale: number; fit: boolean }
    /* CSS-channel re-ship request (guest → host): the guest missed the
     *  sealed stylesheet a stub frame references (a dropped frame) and
     *  asks the host to re-send it on the next frame. Validated as a
     *  short, control-free hash token; broadcast like every presence —
     *  the HOST is the consumer. */
    | { kind: "cssmiss"; user: CollabUser; hash: string }
    /* Stream-quality request (guest → everyone; the HOST consumes it):
     *  the popup's Stream menu — resolution / fps / quality — rides the
     *  same authenticated presence channel; the host merges every
     *  active request (the max) and adapts the live engine. */
    | { kind: "quality"; user: CollabUser; fps: number; resolution: number; quality: "sharp" | "balanced" | "fast" };

type ValidOp =
    /* The remote-display stream: one frame of the owner's running
     *  application (a sealed, optionally deflated SVG serialization
     *  or a JPEG data-URL). HOST only — broadcast to every OTHER
     *  client (both modes: every guest watches the same owner). The
     *  CSS channel: DOM-engine frames carry a `styleHash` of the
     *  stylesheet they reference plus — only when it CHANGED — the
     *  sealed stylesheet text itself (`cssData`); the guest stitches
     *  its cached copy over the frame's stub. */
    | {
    kind: "frame";
    user: CollabUser;
    data: string;
    cssData?: string;
    styleHash?: string;
    fmt: "svg" | "jpeg";
    enc: "z" | "p";
    w: number;
    h: number;
    seq: number;
    cx?: number;
    cy?: number;
    engine: "dom" | "screen";
}
    /* Guest input (clicks, keys, wheel, text) — sealed, tiny, and
     *  routed to the HOST alone (the executor injects it into the
     *  owner's DOM; the next frames carry the change back). GUEST
     *  only; refused outright in a read-only room. */
    | { kind: "input"; user: CollabUser; data: string };

/* ── Registry (globalThis pattern) ─────────────────────────────── */

const GLOBAL_KEY = "__praxam_collab_registry__";
const MAX_ROOMS = 20;
/** Connections per room (tabs + reconnects) — deliberately above the
 *  participant cap so one user can hold several tabs without evicting
 *  anyone. */
const MAX_CLIENTS_PER_ROOM = 32;
/** Per-room PARTICIPANT cap (distinct user ids) — the host sets it when
 *  creating the room (the Create Session dialog clamps to this range). */
const MAX_USERS_MIN = 2;
const MAX_USERS_MAX = 16;
const DEFAULT_MAX_USERS = 8;
const HEARTBEAT_MS = 15_000;
/** 3 missed heartbeats and a connection is considered gone. */
const CLIENT_TTL_MS = 45_000;
/** Empty rooms are forgotten after this long. */
const ROOM_IDLE_TTL_MS = 10 * 60_000;
/** Frame payloads are AES-GCM sealed + (usually) deflated + base64 —
 *  a big-workspace SVG frame inflates to this ceiling. */
const MAX_FRAME_CHARS = 4 * 1024 * 1024;
/** The sealed CSS block of a DOM frame (the CSS channel) — bounded by
 *  its own ceiling; a stylesheet beyond it ships stitched into the
 *  frame text instead (the guest treats a frame without a styleHash
 *  as self-contained). */
const MAX_FRAME_CSS_CHARS = 2 * 1024 * 1024;
/** The styleHash tokens the CSS channel carries (the guest's cache
 *  key — short, control-free, hex + length). */
const STYLE_HASH_RE = /^[a-z0-9]+:[0-9]+$/;
/** Input ops are one event each — anything past this is hostile. */
const MAX_INPUT_CHARS = 8 * 1024;
const MAX_PASSWORD_CHARS = 128;
const MAX_ROTATION_MINUTES = 1440;
const ROOM_ID_RE = /^[a-z0-9-]{3,40}$/;
/** Frame/view coordinate ceiling (CSS pixels of the owner's screen). */
const MAX_COORD = 30_000;
const MAX_DIM = 30_000;
/** Viewport zoom clamps (mirrors lib/remote-display.ts). */
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 4;

function getRegistry(): CollabRegistry {
    const g = globalThis as unknown as { [k: string]: unknown };
    if (!g[GLOBAL_KEY]) {
        g[GLOBAL_KEY] = {rooms: new Map()} as CollabRegistry;
    }
    return g[GLOBAL_KEY] as CollabRegistry;
}

function getRoom(roomId: string): CollabRoom | undefined {
    return getRegistry().rooms.get(roomId);
}

function touchRoom(room: CollabRoom): void {
    room.lastActiveAt = Date.now();
}

/* ── Room password machinery ──────────────────────────────────── */

/** Verifier = hex sha256 of `${roomId}:${password}` — the room id salts
 * the hash so equal passwords in different rooms verify differently. */
function makePasswordVerifier(roomId: string, password: string): string {
    return createHash("sha256").update(`${roomId}:${password}`).digest("hex");
}

/** 64 random hex chars — the per-room session secret handed to
 * authenticated clients in the hello frame. */
function makeSessionSecret(): string {
    return randomBytes(32).toString("hex");
}

const BASE36_ALPHABET = "0123456789abcdefghijklmnopqrstuvwxyz";

/** Fresh readable door password, e.g. "prx-k3f9x0mzq1a8c2" — 12
 *  random base36 chars (rejection sampling keeps them uniform). */
function makeRotatedPassword(): string {
    let suffix = "";
    while (suffix.length < 12) {
        for (const byte of randomBytes(16)) {
            // 216 = 6×36 — accepting only byte values below it avoids
            // modulo bias in the alphabet pick.
            if (byte < 216 && suffix.length < 12) {
                suffix += BASE36_ALPHABET[byte % 36];
            }
        }
    }
    return `prx-${suffix}`;
}

/** Arm the rotation timer (no-op when rotation is off). Rotation
 * changes the DOOR password only: the verifier + the host-visible
 * plain value update, and the fresh password is told to the host
 * alone — already-connected clients stay (their streams were
 * authenticated at the door). */
function armRotation(room: CollabRoom): void {
    clearRotationTimer(room);
    if (!(room.rotationMinutes > 0)) return;
    room.rotateTimer = setInterval(() => {
        const next = makeRotatedPassword();
        room.passwordPlainVisibleToHost = next;
        room.passwordVerifier = makePasswordVerifier(room.id, next);
        broadcastToUser(
            room,
            JSON.stringify({kind: "password", password: next}),
            room.hostId
        );
    }, room.rotationMinutes * 60_000);
}

/** Clear the rotation timer (idempotent) — called on eviction and
 * on any registry deletion so the interval cannot outlive its room. */
function clearRotationTimer(room: CollabRoom): void {
    if (room.rotateTimer !== null) {
        clearInterval(room.rotateTimer);
        room.rotateTimer = null;
    }
}

function broadcast(room: CollabRoom, data: string, excludeUserId?: string, opts?: {droppable?: boolean}): void {
    const droppable = opts?.droppable === true;
    for (const client of room.clients.values()) {
        // Exclude by user id: the sender never hears their own relay
        // (other tabs of the same user are silent too — they already have
        // the local state).
        if (excludeUserId !== undefined && client.user.id === excludeUserId) continue;
        try {
            client.send(data, droppable);
        } catch {
            /* dead stream — TTL/cap pruning collects it */
        }
    }
}

/** Send a frame to every connection held by ONE user (the host's
 * rotation frames use this — nobody else may see the door password;
 * the guest INPUT routing uses this too — only the host injects). */
function broadcastToUser(room: CollabRoom, data: string, userId: string): void {
    for (const client of room.clients.values()) {
        if (client.user.id !== userId) continue;
        try {
            client.send(data);
        } catch {
            /* dead stream — TTL/cap pruning collects it */
        }
    }
}

function removeConnection(room: CollabRoom, connId: string): void {
    const client = room.clients.get(connId);
    if (!client) return;
    room.clients.delete(connId);
    try {
        client.close();
    } catch {
        /* stream already closed */
    }
    // Announce the leave only when the user's LAST connection drops —
    // a second tab closing must not make a present user vanish.
    const stillConnected = [...room.clients.values()].some(
        (c) => c.user.id === client.user.id
    );
    if (!stillConnected) {
        broadcast(room, JSON.stringify({kind: "leave", user: client.user}));
    }
}

/** Drop every connection of a user; the last removal announces one
 * leave event. Closing their streams makes their EventSources die
 * instead of dangling on heartbeats. */
function dropUser(room: CollabRoom, user: CollabUser): void {
    const conns = [...room.clients.values()].filter((c) => c.user.id === user.id);
    for (const c of conns) c.dispose();
}

function evictRoom(room: CollabRoom): void {
    // The rotation interval must never outlive its room.
    clearRotationTimer(room);
    getRegistry().rooms.delete(room.id);
    // Disposing broadcasts leaves to whoever is left in the room while
    // it drains — the evicted peers' reconnects re-create the room.
    for (const c of [...room.clients.values()]) c.dispose();
}

function getOrCreateRoom(
    roomId: string,
    create: {hostId: string; password: string; rotationMinutes: number; maxUsers: number; guestPermission: "edit" | "read"; mode: "mirror" | "individual"}
): CollabRoom {
    const reg = getRegistry();
    const existing = reg.rooms.get(roomId);
    if (existing) return existing;
    while (reg.rooms.size >= MAX_ROOMS) {
        let oldest: CollabRoom | null = null;
        for (const r of reg.rooms.values()) {
            if (oldest === null || r.lastActiveAt < oldest.lastActiveAt) oldest = r;
        }
        if (!oldest) break;
        evictRoom(oldest);
    }
    // First joiner creates (and hosts) the room — their password
    // (falling back to the room id — the code IS the password in
    // room-code mode) becomes the door password, verified on every
    // later GET/POST.
    const room: CollabRoom = {
        id: roomId,
        clients: new Map(),
        createdAt: Date.now(),
        lastActiveAt: Date.now(),
        hostId: create.hostId,
        mode: create.mode,
        maxUsers: create.maxUsers,
        guestPermission: create.guestPermission,
        passwordVerifier: makePasswordVerifier(roomId, create.password),
        passwordPlainVisibleToHost: create.password,
        rotationMinutes: create.rotationMinutes,
        rotateTimer: null,
        sessionSecret: makeSessionSecret(),
    };
    reg.rooms.set(roomId, room);
    armRotation(room);
    return room;
}

function enforceClientCap(room: CollabRoom): void {
    while (room.clients.size > MAX_CLIENTS_PER_ROOM) {
        // Oldest connection goes first; the just-registered newcomer is
        // always the newest, so its own admission never evicts itself.
        let oldest: CollabClient | null = null;
        for (const c of room.clients.values()) {
            if (oldest === null || c.joinedAt < oldest.joinedAt) oldest = c;
        }
        if (!oldest) break;
        oldest.dispose();
    }
}

/** TTL sweep: forget idle empty rooms and silently-dead connections. */
function pruneRegistry(): void {
    const reg = getRegistry();
    const now = Date.now();
    for (const [id, room] of reg.rooms) {
        if (room.clients.size === 0 && now - room.lastActiveAt > ROOM_IDLE_TTL_MS) {
            // Forgotten room — its rotation interval dies with it.
            clearRotationTimer(room);
            reg.rooms.delete(id);
            continue;
        }
        for (const [connId, client] of room.clients) {
            if (now - client.lastSeenAt > CLIENT_TTL_MS) {
                removeConnection(room, connId);
            }
        }
    }
}

/* ── Validation helpers ────────────────────────────────────────── */

function validateUser(raw: CollabPostBody["user"]): CollabUser | null {
    if (!raw || typeof raw !== "object") return null;
    const {id, name, color} = raw;
    if (typeof id !== "string" || id.length === 0 || id.length > 64) return null;
    if (typeof name !== "string" || name.length === 0 || name.length > 40) return null;
    if (typeof color !== "string" || color.length === 0 || color.length > 32) return null;
    return {id, name, color};
}

function validatePresence(
    kind: string,
    payload: Record<string, unknown>,
    user: CollabUser
): ValidPresence | null {
    if (kind === "uiaction") {
        const {label} = payload;
        if (typeof label !== "string" || label.length === 0 || label.length > 120) return null;
        if (/[\u0000-\u001f\u007f]/.test(label)) return null;
        return {kind: "uiaction", user, label};
    }
    if (kind === "cryptocap") {
        const {aead} = payload;
        if (typeof aead !== "boolean") return null;
        return {kind: "cryptocap", user, aead};
    }
    if (kind === "viewport") {
        // The shared zoom level of the popup layer (Mirror mode) —
        // clamped here so a hostile peer can never push nonsense
        // scales into every other popup's transform math.
        const {scale, fit} = payload;
        if (typeof scale !== "number" || !Number.isFinite(scale)) return null;
        if (scale < ZOOM_MIN || scale > ZOOM_MAX) return null;
        return {kind: "viewport", user, scale, fit: fit === true};
    }
    if (kind === "cssmiss") {
        // The CSS channel's re-ship ask — a short hash token, nothing
        // more. A hostile value must never ride to the host.
        const {hash} = payload;
        if (typeof hash !== "string" || hash.length === 0 || hash.length > 64) return null;
        if (!STYLE_HASH_RE.test(hash)) return null;
        return {kind: "cssmiss", user, hash};
    }
    if (kind === "quality") {
        // The guest's stream-quality request — clamped the same way the
        // client clamps (parseRemoteQuality), so a hostile peer can
        // never steer the host's engines into nonsense targets.
        const {fps, resolution, quality} = payload;
        if (typeof fps !== "number" || !Number.isInteger(fps) || fps < 1 || fps > 30) return null;
        if (typeof resolution !== "number" || !Number.isFinite(resolution) || resolution < 64 || resolution > 7680) return null;
        if (quality !== "sharp" && quality !== "balanced" && quality !== "fast") return null;
        const snapped = [640, 960, 1280, 1600, 1920].find((r) => resolution <= r) ?? 1920;
        return {kind: "quality", user, fps, resolution: snapped, quality};
    }
    return null;
}

function validateOp(
    kind: string,
    payload: Record<string, unknown>,
    user: CollabUser
): ValidOp | null {
    if (kind === "frame") {
        const {data, cssData, styleHash, fmt, enc, w, h, seq, cx, cy, engine} = payload;
        if (typeof data !== "string" || data.length === 0 || data.length > MAX_FRAME_CHARS) {
            return null;
        }
        if (fmt !== "svg" && fmt !== "jpeg") return null;
        if (enc !== "z" && enc !== "p") return null;
        if (engine !== "dom" && engine !== "screen") return null;
        // The CSS channel: styleHash is the guest's cache key (a short,
        // controlled token); cssData is the sealed stylesheet text,
        // bounded by its own cap. Either may be absent — a frame without
        // a styleHash is self-contained (screen-engine JPEGs, oversized
        // stylesheets stitched host-side).
        if (styleHash !== undefined && styleHash !== null) {
            if (typeof styleHash !== "string" || !STYLE_HASH_RE.test(styleHash)) return null;
        }
        if (cssData !== undefined && cssData !== null) {
            if (typeof cssData !== "string" || cssData.length === 0 || cssData.length > MAX_FRAME_CSS_CHARS) {
                return null;
            }
        }
        if (
            typeof w !== "number" || !Number.isInteger(w) || w < 1 || w > MAX_DIM ||
            typeof h !== "number" || !Number.isInteger(h) || h < 1 || h > MAX_DIM
        ) {
            return null;
        }
        if (typeof seq !== "number" || !Number.isInteger(seq) || seq < 0 || seq > Number.MAX_SAFE_INTEGER) {
            return null;
        }
        const base: {kind: "frame"; user: CollabUser; data: string; fmt: "svg" | "jpeg"; enc: "z" | "p"; w: number; h: number; seq: number; engine: "dom" | "screen"; cssData?: string; styleHash?: string} = {
            kind: "frame",
            user,
            data,
            fmt,
            enc,
            w,
            h,
            seq,
            engine,
            ...(cssData !== undefined && cssData !== null ? {cssData} : {}),
            ...(styleHash !== undefined && styleHash !== null ? {styleHash} : {}),
        };
        // Host cursor position in frame coordinates — optional, finite,
        // clamped; a hostile value must never reach the popups' cursor
        // overlay math.
        if (cx !== undefined && cx !== null) {
            if (typeof cx !== "number" || !Number.isFinite(cx) || cx < 0 || cx > MAX_COORD) return null;
        }
        if (cy !== undefined && cy !== null) {
            if (typeof cy !== "number" || !Number.isFinite(cy) || cy < 0 || cy > MAX_COORD) return null;
        }
        const out: ValidOp = {
            ...base,
            ...(cx !== undefined && cx !== null ? {cx} : {}),
            ...(cy !== undefined && cy !== null ? {cy} : {}),
        };
        return out;
    }
    if (kind === "input") {
        const {data} = payload;
        if (typeof data !== "string" || data.length === 0 || data.length > MAX_INPUT_CHARS) {
            return null;
        }
        return {kind: "input", user, data};
    }
    return null;
}

/* ── Op delivery — the remote-display routing ──────────────────
 * The contract (see CollabRoom.mode + lib/remote-display.ts):
 *
 *   FRAMES: the host's stream of the owner's running application,
 *   broadcast to every OTHER client. Identical in BOTH modes — the
 *   modes differ in the popups' VIEWPORT policy, never in the
 *   stream itself:
 *     • Mirror     — popups share one zoom level (the viewport
 *                    presence relays below); every guest sees the
 *                    exact same picture.
 *     • Individual — each popup zooms/pans its own local view of the
 *                    same stream (viewport presence is dropped).
 *
 *   INPUT: a guest's events route to the HOST ONLY (the owner's
 *   machine is the executor — in both modes); the host injects them
 *   into its DOM and the resulting frames go back to everyone.
 *   Read-only rooms refuse guest input at the door.
 *
 *   Defense in depth: the host validates every unsealed input op
 *   before injecting (lib/remote-display.parseRemoteInput), so even
 *   a relay bug cannot push a malformed event into the owner DOM. */
function deliverOp(room: CollabRoom, stamped: ValidOp, senderId: string): void {
    const frame = JSON.stringify({kind: "op", payload: stamped});
    const senderIsHost = senderId === room.hostId;
    switch (stamped.kind) {
        case "frame":
            // Only the owner's machine streams its own screen. Frames
            // are DROPPABLE per client: a guest whose SSE pipe is
            // backed up skips the frame instead of queueing behind it
            // — the stream stays near-live at a lower fps rather than
            // arriving perfectly but ever later.
            if (!senderIsHost) return;
            broadcast(room, frame, senderId, {droppable: true});
            return;
        case "input":
            // Only guests inject; a read-only room refuses outright.
            if (senderIsHost) return;
            if (room.guestPermission === "read") return;
            broadcastToUser(room, frame, room.hostId);
            return;
    }
}

/* ── GET: the SSE room stream ──────────────────────────────────── */

export async function GET(request: Request) {
    const url = new URL(request.url);
    const roomId = url.searchParams.get("room") ?? "";
    if (!ROOM_ID_RE.test(roomId)) {
        return NextResponse.json({error: "Invalid room id."}, {status: 400});
    }
    // Probe mode — a JSON snapshot instead of a stream, so the join
    // surfaces can validate the room (exists / password / capacity)
    // BEFORE opening the EventSource. No identity is needed; the
    // password is only compared, never stored.
    if (url.searchParams.get("probe") === "1") {
        pruneRegistry();
        const pwProbe = url.searchParams.get("pw") ?? "";
        if (pwProbe.length > MAX_PASSWORD_CHARS) {
            return NextResponse.json({error: "Invalid password."}, {status: 400});
        }
        const probed = getRoom(roomId);
        if (!probed) {
            return NextResponse.json({exists: false});
        }
        const needsPassword = probed.passwordVerifier !== makePasswordVerifier(roomId, pwProbe);
        const distinct = new Set([...probed.clients.values()].map((c) => c.user.id));
        return NextResponse.json({
            exists: true,
            needsPassword,
            full: !needsPassword && distinct.size >= probed.maxUsers,
            maxUsers: probed.maxUsers,
            participants: distinct.size,
        });
    }
    // EventSource cannot send a body — identity rides the query string.
    const uid = url.searchParams.get("uid") ?? "";
    const name = url.searchParams.get("name") ?? "";
    const color = url.searchParams.get("color") ?? "";
    if (!uid || uid.length > 64 || !name || name.length > 40 || color.length > 32) {
        return NextResponse.json(
            {error: "Invalid or missing user identity (uid/name/color)."},
            {status: 400}
        );
    }
    const user: CollabUser = {
        id: uid,
        name,
        color: color || "#10b981",
    };

    // Join password attempt + rotation cadence (the rotation is honored
    // only by the GET that CREATES the room — a live room's cadence is
    // the host's, set when they opened the room).
    const pwAttempt = url.searchParams.get("pw") ?? "";
    if (pwAttempt.length > MAX_PASSWORD_CHARS) {
        return NextResponse.json({error: "Invalid password."}, {status: 400});
    }
    const rotRaw = Number(url.searchParams.get("rot") ?? "0");
    const rotationMinutes =
        Number.isFinite(rotRaw) && rotRaw > 0 && rotRaw <= MAX_ROTATION_MINUTES
            ? Math.round(rotRaw)
            : 0;

    pruneRegistry();
    const existing = getRoom(roomId);
    if (existing && existing.passwordVerifier !== makePasswordVerifier(roomId, pwAttempt)) {
        // The door password is checked on EVERY GET — the client sees
        // the 401 {error:"password"} and prompts for the real one.
        return NextResponse.json({error: "password"}, {status: 401});
    }
    // A /join GUEST connection never creates the room: knocking on a
    // nonexistent room must leave it nonexistent (the "waiting for the
    // host" story). Otherwise the first early knocker would become the
    // room's host — and the real host's frames would be refused with
    // 403 ("only the host streams frames") for the rest of the session.
    // Room creation stays the IDE-side host's privilege.
    if (!existing && url.searchParams.get("guest") === "1") {
        return NextResponse.json({error: "not-open", exists: false}, {status: 404});
    }
    // Room capacity — the host's "max participants" (clamped 2–16,
    // default 8) is honored by the GET that CREATES the room; a live
    // room keeps its own cap. Reconnecting users are always welcome
    // (a reload must never lock someone out of their own session).
    const maxRaw = Number(url.searchParams.get("max") ?? "0");
    const maxUsers =
        Number.isFinite(maxRaw) && maxRaw >= MAX_USERS_MIN && maxRaw <= MAX_USERS_MAX
            ? Math.round(maxRaw)
            : DEFAULT_MAX_USERS;
    // The HOST's guest-permission setting ("What guests may do in
    // sessions this user hosts") — honored by the GET that CREATES
    // the room and announced to every joiner in the hello frame. The
    // host's choice is what the room enforces.
    const guestPermission: "edit" | "read" =
        url.searchParams.get("perm") === "read" ? "read" : "edit";
    // The host's chosen INTERACTION MODE for the room — honored by the
    // GET that CREATES the room; a live room keeps its mode until the
    // host switches it through the "mode" POST. Anything but
    // "individual" is "mirror".
    const roomMode: "mirror" | "individual" =
        url.searchParams.get("mode") === "individual" ? "individual" : "mirror";
    if (existing) {
        const alreadyConnected = [...existing.clients.values()].some((c) => c.user.id === uid);
        const distinctUsers = new Set([...existing.clients.values()].map((c) => c.user.id));
        if (!alreadyConnected && distinctUsers.size >= existing.maxUsers) {
            // The room is at its participant cap — tell the joiner WHY
            // (the client shows "session full" instead of a password
            // prompt).
            return NextResponse.json(
                {error: "full", maxUsers: existing.maxUsers, participants: distinctUsers.size},
                {status: 409}
            );
        }
    }
    // First joiner creates (and hosts) the room — their attempt becomes
    // the door password, falling back to the room id itself (room-code
    // mode: the code doubles as the password; the client sends the
    // effective password either way).
    const room =
        existing ??
        getOrCreateRoom(roomId, {
            hostId: uid,
            password: pwAttempt || roomId,
            rotationMinutes,
            maxUsers,
            guestPermission,
            mode: roomMode,
        });
    touchRoom(room);

    const encoder = new TextEncoder();
    const connId = randomUUID();
    let cleanup: () => void = () => {
    };

    const stream = new ReadableStream<Uint8Array>({
        start(controller) {
            let closed = false;
            const send = (data: string, droppable = false) => {
                if (closed) return;
                // A droppable payload (a frame) is skipped only once the
                // stream's queue is actually FULL (desiredSize < 0 — with
                // the 1-chunk default capacity, 0 is the steady state
                // right after any enqueue, so a mere scheduling jitter
                // must never drop a frame): the client is behind, and
                // only a fresher frame can catch them up. Control
                // traffic (hello / join / mode / input) always enqueues
                // — commands must arrive.
                if (droppable && controller.desiredSize !== null && controller.desiredSize < 0) return;
                try {
                    controller.enqueue(encoder.encode(`data: ${data}\n\n`));
                } catch {
                    closed = true;
                }
            };
            const comment = (text: string) => {
                if (closed) return;
                try {
                    controller.enqueue(encoder.encode(`: ${text}\n\n`));
                } catch {
                    closed = true;
                }
            };
            const closeStream = () => {
                if (closed) return;
                closed = true;
                try {
                    controller.close();
                } catch {
                    /* already closed */
                }
            };

            const client: CollabClient = {
                connId,
                user,
                send,
                close: closeStream,
                dispose: () => {
                },
                joinedAt: Date.now(),
                lastSeenAt: Date.now(),
            };
            let disposed = false;
            const dispose = () => {
                if (disposed) return;
                disposed = true;
                clearInterval(heartbeat);
                removeConnection(room, connId);
            };
            client.dispose = dispose;

            room.clients.set(connId, client);
            enforceClientCap(room);

            // Heartbeat: a `:` comment ping every 15 s keeps proxies from
            // idling the stream and marks the connection as alive for the
            // TTL pruner.
            const heartbeat = setInterval(() => {
                comment("ping");
                client.lastSeenAt = Date.now();
                touchRoom(room);
            }, HEARTBEAT_MS);

            // hello — roster snapshot for the newcomer (unique users,
            // excluding the connecting one) + the per-room session
            // secret the client uses as AES-GCM key material. Joins
            // are POST-driven: the component announces itself right
            // after the stream opens.
            const seen = new Set<string>([user.id]);
            const peers: CollabUser[] = [];
            for (const c of room.clients.values()) {
                if (seen.has(c.user.id)) continue;
                seen.add(c.user.id);
                peers.push({id: c.user.id, name: c.user.name, color: c.user.color});
            }
            // The hello also carries the room's capacity + head count so
            // every client's session card can show "N of M participants".
            // The host's identity (for the guests' popup titles) — the
            // first CONNECTED client holding the host id, null when the
            // host is momentarily away (the popup then says "the host").
            const hostClient = [...room.clients.values()].find(
                (c) => c.user.id === room.hostId
            );
            send(
                JSON.stringify({
                    kind: "hello",
                    user,
                    peers,
                    secret: room.sessionSecret,
                    maxUsers: room.maxUsers,
                    participants: peers.length + 1,
                    // The room's guest policy — the joiner's SENDS gate on
                    // it (the host's choice, not each guest's local one).
                    guestPermission: room.guestPermission,
                    // The session's INTERACTION MODE (host-owned; the
                    // client renders it + applies the viewport policy by it).
                    mode: room.mode,
                    hostUser: hostClient
                        ? {id: hostClient.user.id, name: hostClient.user.name, color: hostClient.user.color}
                        : null,
                })
            );

            cleanup = dispose;
        },
        cancel() {
            // Client went away — remove + announce the leave.
            cleanup();
        },
    });

    return new Response(stream, {
        headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            "X-Accel-Buffering": "no",
        },
    });
}

/* ── POST: the relay control channel ───────────────────────────── */

export async function POST(request: Request) {
    let body: CollabPostBody;
    try {
        body = (await request.json()) as CollabPostBody;
    } catch {
        return NextResponse.json({error: "Invalid JSON body."}, {status: 400});
    }

    const roomId = typeof body.room === "string" ? body.room : "";
    if (!ROOM_ID_RE.test(roomId)) {
        return NextResponse.json({error: "Invalid room id."}, {status: 400});
    }
    const action = body.action;
    if (
        action !== "join" &&
        action !== "leave" &&
        action !== "presence" &&
        action !== "op" &&
        action !== "mode"
    ) {
        return NextResponse.json({error: "Unknown action."}, {status: 400});
    }
    const user = validateUser(body.user);
    if (!user) {
        return NextResponse.json({error: "Invalid user identity."}, {status: 400});
    }
    const pwAttempt = typeof body.password === "string" ? body.password : "";
    if (pwAttempt.length > MAX_PASSWORD_CHARS) {
        return NextResponse.json({error: "Invalid password."}, {status: 400});
    }

    pruneRegistry();
    const room = getRoom(roomId);
    if (!room) {
        // Nobody holds a stream for this room — rooms are ephemeral, so
        // the relay simply has no audience.
        return NextResponse.json({ok: true});
    }
    if (room.passwordVerifier !== makePasswordVerifier(roomId, pwAttempt)) {
        // Same door check as the GET — every POST action is authenticated
        // against the room's password verifier.
        return NextResponse.json({error: "password"}, {status: 401});
    }
    touchRoom(room);
    for (const c of room.clients.values()) {
        if (c.user.id === user.id) c.lastSeenAt = Date.now();
    }

    if (action === "join") {
        broadcast(room, JSON.stringify({kind: "join", user}), user.id);
        return NextResponse.json({ok: true});
    }
    if (action === "leave") {
        // Disposes this user's connections; the last one announces the
        // leave (streams close instead of dangling on heartbeats).
        dropUser(room, user);
        return NextResponse.json({ok: true});
    }

    // "mode" — the HOST switches the session's interaction mode LIVE.
    // Only the room's host may flip it (guest attempts are a 403); the
    // room's routing changes at once and every connected client hears
    // the {kind:"mode"} frame so the popups' badges + viewport policy
    // follow without a reconnect.
    if (action === "mode") {
        if (user.id !== room.hostId) {
            return NextResponse.json({error: "Only the host can switch the session mode."}, {status: 403});
        }
        const rawMode = body.payload as {mode?: unknown} | undefined;
        const nextMode: "mirror" | "individual" =
            rawMode && typeof rawMode === "object" && (rawMode as Record<string, unknown>).mode === "individual"
                ? "individual"
                : "mirror";
        if (room.mode !== nextMode) {
            room.mode = nextMode;
            broadcast(room, JSON.stringify({kind: "mode", mode: nextMode}));
        }
        return NextResponse.json({ok: true, mode: room.mode});
    }

    // presence / op — validate the payload, stamp the authenticated
    // user into it, and relay it per the remote-display routing.
    const rawPayload = body.payload;
    if (!rawPayload || typeof rawPayload !== "object") {
        return NextResponse.json({error: "Missing payload."}, {status: 400});
    }
    const payload = rawPayload as Record<string, unknown>;
    const kind = typeof payload.kind === "string" ? payload.kind : "";

    if (action === "presence") {
        const stamped = validatePresence(kind, payload, user);
        if (!stamped) {
            return NextResponse.json({error: "Invalid presence payload."}, {status: 400});
        }
        // Viewport announcements are a MIRROR-mode concern only: the
        // shared zoom level across popups. In Individual mode each
        // popup's viewport is local by contract — the frame is dropped
        // (silently, {ok:true}: the sender did nothing wrong, the mode
        // simply says nobody follows).
        if (stamped.kind === "viewport" && room.mode !== "mirror") {
            return NextResponse.json({ok: true});
        }
        broadcast(room, JSON.stringify({kind: "presence", payload: stamped}), user.id);
        return NextResponse.json({ok: true});
    }

    const stamped = validateOp(kind, payload, user);
    if (!stamped) {
        return NextResponse.json({error: "Invalid op payload."}, {status: 400});
    }
    // Role walls (defense in depth on top of deliverOp's routing):
    // a non-host frame op and a host input op are protocol violations —
    // rejected with 403 instead of silently vanishing, so a miswired
    // client surfaces immediately.
    if (stamped.kind === "frame" && user.id !== room.hostId) {
        return NextResponse.json({error: "Only the host streams frames."}, {status: 403});
    }
    if (stamped.kind === "input" && user.id === room.hostId) {
        return NextResponse.json({error: "Hosts act locally; input ops are a guest channel."}, {status: 403});
    }
    // A read-only room refuses guest input AT THE DOOR — an explicit 400
    // instead of a silent drop (the guest's popup then shows the
    // view-only badge, and a miswired client surfaces immediately).
    if (stamped.kind === "input" && room.guestPermission === "read") {
        return NextResponse.json({error: "This room is read-only — guest input is disabled."}, {status: 400});
    }
    deliverOp(room, stamped, user.id);
    return NextResponse.json({ok: true});
}
