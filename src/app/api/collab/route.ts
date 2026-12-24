import {NextResponse} from "next/server";
import {createHash, randomBytes, randomUUID} from "node:crypto";
import {ParseBoardOp, type BoardOp} from "@/lib/whiteboard-ops";
import {ParseReviewAction, type ReviewAction} from "@/lib/review-comments";
import {ParseWebrtcSignal} from "@/lib/webrtc-transport";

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
 *            op {Kind:"audio"}   — HOST only, one screen-share audio
 *                                 chunk): routed to the
 *                                 audio SIDECAR connections (?audio=1,
 *                                 the guest popups' players) exactly
 *                                 like a droppable frame — but never
 *                                 stored in the at-rest frame cache
 *                                 and never part of session replay.
 *            op {kind:"input"}   — GUEST only, relayed to the HOST
 *                                 alone (the executor); refused in a
 *                                 read-only room (guestPermission
 *                                 "read" — input drives nothing there).
 *            op {Kind:"voice"}   — ANY participant (a guest
 *                                 microphone chunk, sealed): routed
 *                                 DROPPABLE to every OTHER main
 *                                 connection, never stored at rest.
 *            op {kind:"term"}    — HOST only, the shared terminal's
 *                                 output: droppable broadcast to the
 *                                 main audience, never stored at rest.
 *            op {kind:"terminput"} — GUEST only, relayed to the HOST
 *                                 alone (the shared session's stdin);
 *                                 refused in a read-only room.
 *            presence {kind:"board"}   — the collaborative whiteboard
 *                                 (stroke/undo/clear/snapshot),
 *                                 NON-droppable broadcast to everyone.
 *            presence {kind:"review"}  — async review-comment actions
 *                                 (add/reply/resolve/list/snapshot),
 *                                 NON-droppable broadcast to everyone.
 *            presence {kind:"webrtc"}  — direct-P2P signaling; a `to`
 *                                 target routes to that user alone.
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
    /** This connection's SERVER-ISSUED identity token — every POST
     *  from this user must present it (see POST: the client-claimed
     *  `user` object alone is no longer trusted; identity is resolved
     *  from the token, so one authenticated guest can never post,
     *  stream or act as another participant — least of all as the
     *  host). */
    token: string;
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
    /** An AUDIO SIDECAR connection (GET ?audio=1 — the guest popups'
     *  screen-audio + frame-meta stream): it receives control traffic,
     *  audio ops and META-ONLY frame ops, never the heavy frame/video
     *  broadcast itself (see broadcast's audience split). */
    audioOnly: boolean;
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
    /** Recently-retired verifiers (door rotations) with their retirement
     *  timestamps — connected guests' POSTs still carry the password they
     *  authenticated with, so a rotation must not 401 clients that were
     *  already through the door (they receive the fresh password in the
     *  same rotation broadcast and switch over on their next send). */
    retiredVerifiers: Array<{verifier: string; at: number}>;
    /** Rotation cadence in minutes (0 = never rotate). */
    rotationMinutes: number;
    /** Armed rotation timer (null when not rotating). */
    rotateTimer: NodeJS.Timeout | null;
    /** Per-room content-encryption secret (64 hex chars, random at
     *  creation) — handed to every authenticated client in the hello
     *  frame and used by them as the AES-GCM key material. */
    sessionSecret: string;
    /* ── AT-REST FRAME CACHE (the relay's last-state storage) ─────────
     * The LAST validated frame op stays stored at the relay (sealed
     * ciphertext — the relay cannot read it) so a guest who REFRESHES
     * their popup or reconnects gets the current picture IMMEDIATELY
     * in the hello sequence instead of a blank stream until the host's
     * next visual change/heartbeat. Bounded by the frame cap at
     * validation time and a freshness TTL; dies with the room (the
     * session secret is random per room, so a cross-PROCESS replay is
     * cryptographically impossible — that is the documented boundary
     * of "at-rest relay storage" for an ephemeral-room relay). */
    lastFrame: {payload: string; at: number} | null;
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
    /** The SERVER-ISSUED identity token from the sender's hello frame
     *  — required on every POST once the room has issued tokens (see
     *  CollabRoom.userTokens). */
    token?: unknown;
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
    | { kind: "quality"; user: CollabUser; fps: number; resolution: number; quality: "sharp" | "balanced" | "fast" }
    /* Live host-pointer position (host → guests; the GUESTS consume it):
     *  the owner's cursor in FRAME coordinates plus an in-region flag.
     *  The DOM engine's frames only ship on VISUAL CHANGE, so the
     *  frame-carried cx/cy goes stale the moment the host's screen is
     *  quiet — an idle screen + a moving host mouse rendered NOTHING on
     *  the guests (the "i don't see the cursors and when to move the
     *  mouse" report). This tiny op streams at the host's pointer-move
     *  cadence instead, droppable under congestion exactly like a frame. */
    | { kind: "pointer"; user: CollabUser; x: number; y: number; inside: boolean }
    /* LIVE LINK TELEMETRY (guest → host): a ping carrying the guest's
     *  own Date.now() timestamp; the host echoes it back as a pong so
     *  the guest measures the relay's round-trip time + jitter ("slow"
     *  used to be undiagnosable in-app — fps alone cannot separate a
     *  slow relay from a slow capture). */
    | { kind: "ping"; user: CollabUser; t: number }
    /* The host's echo of a guest's ping (host → everyone; the pinging
     *  guest filters for its own timestamp). */
    | { kind: "pong"; user: CollabUser; t: number }
    /* A guest's request to switch the DOM mirror's scope (content ↔
     *  app) — the HOST consumes it and, when its settings allow guest
     *  scope requests, flips the capture root (the scope used to be
     *  host-global with no guest path to ask). */
    | { kind: "scopereq"; user: CollabUser; scope: "content" | "app" }
    /* A GUEST's live pointer position (guest → everyone; the HOST and
     *  every OTHER guest consume it): the same frame-coordinate cursor
     *  presence the host streams, mirrored for guests so multi-guest
     *  sessions show EVERY participant's cursor — the host paints its
     *  ghost-cursor overlay from it and the other guests' popups paint
     *  labeled arrows (before this op existed, guest pointers reached
     *  the HOST only, through the input channel — "in the guest i
     *  don't see the cursors and when to move the mouse" applied to
     *  every OTHER guest too). */
    | { kind: "gpointer"; user: CollabUser; x: number; y: number; inside: boolean }
    /* ONE WHITEBOARD OP (any participant → everyone): a finished pen
     *  stroke, an undo, a clear, or the host's full-state snapshot for
     *  a late joiner. NON-DROPPABLE by contract — a dropped stroke is
     *  a permanent visual gap (unlike a frame, where a newer frame
     *  heals the loss). Validated with the shared pure parser
     *  (lib/whiteboard-ops.ParseBoardOp): bounded points/coords/
     *  colors/ids, snapshot strokes capped. */
    | ({ kind: "board"; user: CollabUser } & BoardOp)
    /* ONE REVIEW-COMMENT ACTION (any participant → everyone): add /
     *  reply / resolve mutate the PR-style thread list, "list" asks
     *  the HOST for the state, and the HOST answers with "snapshot".
     *  NON-DROPPABLE (a dropped comment is lost forever — the relay
     *  keeps no review history). Validated with lib/review-comments.
     *  ParseReviewAction: file ≤200 chars, body ≤2000 chars, caps on
     *  list sizes. */
    | ({ kind: "review"; user: CollabUser } & ReviewAction)
    /* WEBRTC DIRECT-P2P SIGNALING (offer/answer/ice/bye): one-to-one
     *  sessions exchange SDP + ICE through this tiny presence channel
     *  while the heavy op kinds (frames, audio/voice/term) move to the
     *  datachannel. `to` addresses ONE participant (the relay routes
     *  it to that user's connections alone); an absent `to` broadcasts
     *  (older peers ignore unknown kinds). Body ≤16 KB, validated. */
    | { kind: "webrtc"; user: CollabUser; to?: string; phase: "offer" | "answer" | "ice" | "bye"; body: string };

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
    /* Screen engine only: the SOURCE track's device-pixel dims — the
     *  share-shape detector (monitor vs window vs browser tab) reads
     *  them instead of the downscaled wire dims. */
    sw?: number;
    sh?: number;
    cx?: number;
    cy?: number;
    engine: "dom" | "screen";
    /* DOM-engine mirror scope — "content" (the themeless workspace
     *  plain-HTML mirror) or "app" (the whole themed shell). Guests
     *  badge the scope, drive the popup's scope radios and pick the
     *  white content surface from it; a relay that dropped the field
     * mislabeled every content stream as the whole app. */
    scope?: "content" | "app";
    /* DOM-engine disclosure: the serialization walk hit its cap —
     *  deep scrolled regions render pinned; the guest badges the
     *  simplification. */
    capped?: boolean;
    /* Screen-engine disclosure (residual): the host's window
     *  carries non-standard chrome (docked DevTools/side panel) — the
     *  guest badges "Cursor approximate" from it. */
    chromeSkew?: boolean;
}
    /* Guest input (clicks, keys, wheel, text) — sealed, tiny, and
     *  routed to the HOST alone (the executor injects it into the
     *  owner's DOM; the next frames carry the change back). GUEST
     *  only; refused outright in a read-only room. */
    | { kind: "input"; user: CollabUser; data: string }
    /* One chunk of the SCREEN engine's system audio. The
     *  internal member carries the relay's lowercase `kind` tag; the
     *  BROADCAST payload is re-serialized into the RemoteAudioChunk
     *  wire shape (capitalized fields — see deliverOp) that the guest
     *  popups parse. HOST only; routed to the audio sidecars like a
     *  droppable frame, but never stored in the at-rest frame cache
     *  and never part of session replay. */
    | { kind: "audio"; user: CollabUser; Mime: string; Seq: number; Data: string }
    /* One VOICE-CHAT chunk (a guest's microphone): the same shape and
     *  validation as "audio" (sealed base64, ≤64 KB), but ANY
     *  participant may send — routed DROPPABLE to every OTHER MAIN
     *  connection (a backed-up pipe skips a chunk; the receiver's
     *  per-sender player flushes + re-anchors on the seq gap), never
     *  stored in the at-rest frame cache. */
    | { kind: "voice"; user: CollabUser; Mime: string; Seq: number; Data: string }
    /* COLLABORATIVE TERMINAL output — HOST-only sender, droppable
     *  broadcast to the main audience: one sealed chunk (~4 KB) of the
     *  shared terminal session's stdout/stderr. Never stored in the
     *  at-rest frame cache. */
    | { kind: "term"; user: CollabUser; seq: number; data: string }
    /* Guest TERMINAL INPUT — GUEST-only, routed to the HOST alone (the
     *  shared session's stdin lives on the host machine); refused in a
     *  read-only room exactly like input ops. */
    | { kind: "terminput"; user: CollabUser; data: string };

/* ── Registry (globalThis pattern) ─────────────────────────────── */

const GLOBAL_KEY = "__praxam_collab_registry__";
const MAX_ROOMS = 20;
/** Connections per room (tabs + reconnects + the guest popups' audio
 *  sidecar connections while the screen engine streams) — deliberately
 *  above the participant cap so one user can hold several tabs (and
 *  their popup's sidecar) without evicting anyone. */
const MAX_CLIENTS_PER_ROOM = 64;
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
/** The at-rest frame cache's freshness window — a reconnecting guest
 * gets the stored frame only while it still describes a RECENT host
 * state (a stale hour-old picture would mislead more than help). */
const FRAME_CACHE_TTL_MS = 10 * 60_000;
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
/** One screen-share AUDIO chunk (MediaRecorder's ~500 ms of 24 kbps
 *  Opus, sealed + base64 — mirrors AUDIO_CHUNK_MAX_CHARS in
 *  lib/audio-frames.ts). Doubles as the VOICE chunk cap. */
const MAX_AUDIO_CHUNK_CHARS = 64 * 1024;
/** One board op's serialized size — a stroke (≤256 points) or an
 *  undo/clear fits comfortably; the host's SNAPSHOT gets its own
 *  larger budget below. */
const MAX_BOARD_OP_CHARS = 64 * 1024;
/** The host's board snapshot budget (≤200 strokes, trimmed by the
 *  builder to fit — mirrors BOARD_SNAPSHOT_MAX_CHARS). */
const MAX_BOARD_SNAPSHOT_CHARS = 512 * 1024;
/** One review action's serialized size (a comment, a reply, a resolve
 *  or the host's snapshot — bounded by the model's own caps). */
const MAX_REVIEW_OP_CHARS = 512 * 1024;
/** One shared-TERMINAL output chunk (sealed + base64 — the host chunks
 *  its stream at ~4 KB). */
const MAX_TERM_CHARS = 64 * 1024;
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
 *  changes the DOOR password: the verifier + the host-visible plain
 *  value update, and the fresh password is broadcast to EVERY
 *  AUTHENTICATED participant (the host's card AND the guests' share
 *  surfaces refresh - the rotation used to reach the host card only).
 *  Already-connected clients stay; their still-in-flight POSTs carry
 *  the retired password, so the old verifier stays acceptable for a
 *  grace window (see verifyPassword). */
function armRotation(room: CollabRoom): void {
    clearRotationTimer(room);
    if (!(room.rotationMinutes > 0)) return;
    room.rotateTimer = setInterval(() => {
        const next = makeRotatedPassword();
        room.passwordPlainVisibleToHost = next;
        room.retiredVerifiers.push({verifier: room.passwordVerifier, at: Date.now()});
        if (room.retiredVerifiers.length > 3) room.retiredVerifiers.shift();
        room.passwordVerifier = makePasswordVerifier(room.id, next);
        broadcast(
            room,
            JSON.stringify({kind: "password", password: next})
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

/* ── PER-IP JOIN RATE LIMIT ──────────────────────────────────────
 * "collab join attempts have no per-IP rate limit at the route — door
 * password brute force is only bounded client-side." Failed password
 * attempts are counted per client IP AND PER ROOM (the registry key is
 * `ip::roomId`): a successful entry into one room clears only that
 * room's window, so an attacker holding one room's valid credential
 * can no longer interleave successes to reset the brute-force budget
 * against every OTHER room's door password. The threshold (10
 * failures per 60 s) blocks that IP for that room for 60 s. The
 * limiter is in-memory and per-process — it matches the relay's own
 * ephemeral, in-memory room registry. */
const PW_FAIL_LIMIT = 10;
const PW_FAIL_WINDOW_MS = 60_000;
/** How long a RETIRED door verifier still authenticates POSTs/GETs of
 *  already-connected clients after a rotation (they switch to the
 *  fresh password on their next send - the rotation broadcast carries
 *  it to everyone). */
const RETIRED_VERIFIER_GRACE_MS = 10 * 60_000;

/** The failure limiter's registry lives on globalThis with the room
 *  registry: Next.js dev-mode module reloads used to silently reset
 *  the brute-force budget, and the two registries must age together
 *  (same lifecycle, same process). */
function getPwFailureRegistry(): Map<string, number[]> {
    const g = globalThis as unknown as {[k: string]: unknown};
    const KEY = "__praxam_pw_failures__";
    if (!(g[KEY] instanceof Map)) g[KEY] = new Map<string, number[]>();
    return g[KEY] as Map<string, number[]>;
}

/** Verify a door attempt against the CURRENT verifier plus the
 *  recently-retired ones (rotation grace - see RETIRED_VERIFIER_GRACE_MS). */
function verifyPassword(room: CollabRoom, roomId: string, attempt: string): boolean {
    const candidate = makePasswordVerifier(roomId, attempt);
    if (candidate === room.passwordVerifier) return true;
    const now = Date.now();
    return room.retiredVerifiers.some(
        (r) => r.verifier === candidate && now - r.at <= RETIRED_VERIFIER_GRACE_MS
    );
}

function clientIpOf(request: Request): string {
    // PROXY-TRUST GATE — X-Forwarded-For / X-Real-IP are CLIENT-WRITABLE
    // headers. When the relay is reached directly (the documented LAN
    // sharing deployment), trusting them let a brute-forcer mint a fresh
    // fake IP per password attempt — every attempt landed in a NEW
    // limiter bucket and the 10-fails/60 s bound never triggered (while
    // the registry climbed toward its key cap). The headers are honored
    // ONLY when the operator explicitly fronted the app with a proxy and
    // said so (TRUST_PROXY=1); direct deployments bucket every
    // peer as "local" — which is exactly one bucket per room, and the
    // limiter becomes airtight for the local single-user case.
    const trustProxy = process.env.TRUST_PROXY === "1";
    if (trustProxy) {
        const fwd = request.headers.get("x-forwarded-for") ?? "";
        const first = fwd.split(",")[0]?.trim();
        if (first) return first;
        return request.headers.get("x-real-ip") ?? "local";
    }
    return "local";
}

/** The failure-registry key — per IP AND per room, so one room's
 * successful verification never resets another room's budget. */
function pwFailuresKey(ip: string, roomId: string): string {
    return `${ip}::${roomId}`;
}

/** Record a FAILED password attempt against one room; returns true
 * when that IP is now BLOCKED for that room (this attempt included). */
function notePasswordFailure(ip: string, roomId: string): boolean {
    const pwFailuresByIp = getPwFailureRegistry();
    const now = Date.now();
    const key = pwFailuresKey(ip, roomId);
    const window = (pwFailuresByIp.get(key) ?? []).filter((t) => now - t < PW_FAIL_WINDOW_MS);
    window.push(now);
    pwFailuresByIp.set(key, window);
    if (pwFailuresByIp.size > 5_000) {
        // Bounded registry — drop the oldest entries (a Map iterates in
        // insertion order).
        for (const staleKey of pwFailuresByIp.keys()) {
            pwFailuresByIp.delete(staleKey);
            if (pwFailuresByIp.size <= 5_000) break;
        }
    }
    return window.length > PW_FAIL_LIMIT;
}

/** Is this IP currently blocked for this room? */
function ipBlocked(ip: string, roomId: string): boolean {
    const window = getPwFailureRegistry().get(pwFailuresKey(ip, roomId)) ?? [];
    return window.filter((t) => Date.now() - t < PW_FAIL_WINDOW_MS).length > PW_FAIL_LIMIT;
}

/** A successful verification clears the IP's failure window FOR THAT
 * ROOM only — the alternating-credential reset stays impossible. */
function clearPasswordFailures(ip: string, roomId: string): void {
    getPwFailureRegistry().delete(pwFailuresKey(ip, roomId));
}

function broadcast(
    room: CollabRoom,
    data: string,
    excludeUserId?: string,
    opts?: {droppable?: boolean; audience?: "all" | "main" | "audioSidecar"}
): void {
    const droppable = opts?.droppable === true;
    const audience = opts?.audience ?? "all";
    for (const client of room.clients.values()) {
        // Exclude by user id: the sender never hears their own relay
        // (other tabs of the same user are silent too — they already have
        // the local state).
        if (excludeUserId !== undefined && client.user.id === excludeUserId) continue;
        // The AUDIENCE split keeps the popups' audio sidecars lean:
        // "main" skips them (a sidecar never downloads the video
        // stream twice), "audioSidecar" addresses ONLY them (audio
        // chunks + the meta-only frame mirror).
        const sidecar = client.audioOnly === true;
        if (audience === "main" && sidecar) continue;
        if (audience === "audioSidecar" && !sidecar) continue;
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
    // The client's heartbeat interval MUST die here too: the TTL sweep
    // below reaches this path for connections whose cancel() never fired
    // (a tab killed outright) — the interval otherwise keeps firing
    // forever against the removed client and its touchRoom() keeps an
    // empty room from ever expiring. dispose() re-enters
    // removeConnection, which no-ops (the id is already out of the map).
    try {
        client.dispose();
    } catch { /* dispose is always assigned before registration */
    }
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

/* ── SERVER-ISSUED IDENTITY TOKENS (anti-spoofing) ──────────────────
 * Identity is resolved from the sender's LIVE SSE CONNECTION, never
 * from the POSTed `user` object alone: every connection received a
 * random token in its hello frame, and a POST is only honored when
 * the presented token matches one of the claimed user's ACTIVE
 * connections. A guest holding the door password but not another
 * user's token can no longer claim to be them — the pre-token relay
 * let any authenticated guest POST as the host (stream frames, flip
 * the mode, even drop the host's connections with a forged leave). */
function userTokenMatches(room: CollabRoom, userId: string, presented: string): boolean {
    for (const c of room.clients.values()) {
        if (c.user.id === userId && c.token === presented) return true;
    }
    return false;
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
        retiredVerifiers: [],
        rotationMinutes: create.rotationMinutes,
        rotateTimer: null,
        sessionSecret: makeSessionSecret(),
        lastFrame: null,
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
    if (kind === "pointer") {
        // The HOST's live cursor position in frame coordinates (plus the
        // in-region flag that hides the guests' arrow when the pointer
        // leaves the mirrored region). Coordinates are bounded like
        // every frame coordinate the relay carries; a hostile value
        // must never ride to a guest.
        const {x, y, inside} = payload;
        if (typeof x !== "number" || !Number.isFinite(x) || x < 0 || x > 30000) return null;
        if (typeof y !== "number" || !Number.isFinite(y) || y < 0 || y > 30000) return null;
        return {kind: "pointer", user, x: Math.round(x), y: Math.round(y), inside: inside !== false};
    }
    if (kind === "ping" || kind === "pong") {
        // LIVE LINK TELEMETRY - the guest's timestamp echoed by the host.
        // Bounded to a sane clock range so a hostile peer cannot push
        // arbitrary numbers at every popup (the value is only ever
        // compared against the PINGER's own clock by its owner).
        const {t} = payload;
        if (typeof t !== "number" || !Number.isFinite(t) || t < 0 || t > Number.MAX_SAFE_INTEGER) return null;
        return {kind, user, t: Math.round(t)};
    }
    if (kind === "scopereq") {
        // A guest's DOM-mirror scope request (content vs app) - the HOST
        // consumes it and decides (its settings gate whether guests may
        // ask at all); the relay only validates the shape.
        const {scope} = payload;
        if (scope !== "content" && scope !== "app") return null;
        return {kind: "scopereq", user, scope};
    }
    if (kind === "gpointer") {
        // A GUEST's live cursor position in frame coordinates — the same
        // bounded shape as the host's "pointer" presence, broadcast to
        // everyone so every participant's cursor is visible to every
        // other participant (multi-cursor presence).
        const {x, y, inside} = payload;
        if (typeof x !== "number" || !Number.isFinite(x) || x < 0 || x > 30000) return null;
        if (typeof y !== "number" || !Number.isFinite(y) || y < 0 || y > 30000) return null;
        return {kind: "gpointer", user, x: Math.round(x), y: Math.round(y), inside: inside !== false};
    }
    if (kind === "board") {
        // ONE WHITEBOARD OP — the shared pure parser bounds the shape
        // (op enum, ≤256 points/stroke, frame coords ≤30000, #hex
        // colors, id lengths, snapshot stroke caps); the serialized
        // size stays inside the stroke/snapshot budgets. A hostile
        // value must never ride to a participant's canvas.
        const parsed = ParseBoardOp(payload);
        if (!parsed) return null;
        const size = JSON.stringify({...parsed, user}).length;
        if (parsed.op === "snapshot") {
            if (size > MAX_BOARD_SNAPSHOT_CHARS) return null;
        } else if (size > MAX_BOARD_OP_CHARS) {
            return null;
        }
        return {...parsed, user} as ValidPresence;
    }
    if (kind === "review") {
        // ONE REVIEW-COMMENT ACTION — the shared pure parser bounds the
        // model (file ≤200 chars, body ≤2000 chars, id/author caps,
        // snapshot list caps); the serialized size stays inside the
        // review budget.
        const parsed = ParseReviewAction(payload, user);
        if (!parsed) return null;
        const stamped = parsed as unknown as Omit<ReviewAction, "kind" | "user"> & {kind: "review"; user: CollabUser};
        if (JSON.stringify(stamped).length > MAX_REVIEW_OP_CHARS) return null;
        return stamped as ValidPresence;
    }
    if (kind === "webrtc") {
        // WEBRTC SIGNALING — phase enum, optional target (≤64 chars),
        // JSON body ≤16 KB. The payload rides to the TARGET user only
        // when `to` is set (see the presence POST below); the shape
        // check here is the shared pure parser.
        const parsed = ParseWebrtcSignal(payload);
        if (!parsed) return null;
        return {kind: "webrtc", user, phase: parsed.phase, body: parsed.body, ...(parsed.to !== undefined ? {to: parsed.to} : {})} as ValidPresence;
    }
    return null;
}

function validateOp(
    kind: string,
    payload: Record<string, unknown>,
    user: CollabUser
): ValidOp | null {
    if (kind === "frame") {
        const {data, cssData, styleHash, fmt, enc, w, h, seq, ox, oy, cx, cy, sw, sh, engine, chromeSkew, scope, capped} = payload;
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
        // The DOM frame's capture-root origin (client px, may be negative
        // on an unusual root but bounded) — the coordinate-space anchor
        // for guest input mapping + the host cursor paint (content
        // scope). Optional: legacy/screen frames ship without it.
        if (ox !== undefined && ox !== null) {
            if (typeof ox !== "number" || !Number.isFinite(ox) || Math.abs(ox) > MAX_COORD) return null;
        }
        if (oy !== undefined && oy !== null) {
            if (typeof oy !== "number" || !Number.isFinite(oy) || Math.abs(oy) > MAX_COORD) return null;
        }
        // The screen engine's SOURCE track dims (device px) — optional,
        // integer, bounded like every dimension; a hostile value must
        // never ride into the guest's share-shape detection.
        if (sw !== undefined && sw !== null) {
            if (typeof sw !== "number" || !Number.isInteger(sw) || sw < 1 || sw > MAX_DIM) return null;
        }
        if (sh !== undefined && sh !== null) {
            if (typeof sh !== "number" || !Number.isInteger(sh) || sh < 1 || sh > MAX_DIM) return null;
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
        // The screen-engine chromeSkew disclosure flag — a boolean, or
        // absent; a hostile value must never reach the guest's badge.
        if (chromeSkew !== undefined && chromeSkew !== null && typeof chromeSkew !== "boolean") return null;
        // The DOM-engine mirror scope + walk-cap disclosure — enum /
        // boolean or absent. Dropped here, every guest would default to
        // "app" (the whole-app badge) on a content stream and the
        // anti-flicker white surface would never engage; the relay
        // re-stamps them so the popup badges tell the truth.
        if (scope !== undefined && scope !== null && scope !== "content" && scope !== "app") return null;
        if (capped !== undefined && capped !== null && typeof capped !== "boolean") return null;
        const out: ValidOp = {
            ...base,
            ...(ox !== undefined && ox !== null ? {ox} : {}),
            ...(oy !== undefined && oy !== null ? {oy} : {}),
            ...(sw !== undefined && sw !== null ? {sw} : {}),
            ...(sh !== undefined && sh !== null ? {sh} : {}),
            ...(cx !== undefined && cx !== null ? {cx} : {}),
            ...(cy !== undefined && cy !== null ? {cy} : {}),
            ...(scope === "content" || scope === "app" ? {scope} : {}),
            ...(capped === true ? {capped: true} : {}),
            ...(chromeSkew === true ? {chromeSkew: true} : {}),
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
    if (kind === "audio") {
        // One screen-share audio chunk — the RemoteAudioChunk
        // wire shape (capitalized fields; see lib/remote-display.ts). The
        // base64 body is AES-GCM sealed ciphertext — opaque to the relay,
        // bounded like every op. Mirrors ParseRemoteAudioChunk in
        // lib/audio-frames.ts.
        const {Mime, Seq, Data} = payload;
        if (typeof Mime !== "string" || Mime.length === 0 || Mime.length > 64) return null;
        if (/[\u0000-\u001f\u007f]/.test(Mime)) return null;
        if (typeof Seq !== "number" || !Number.isInteger(Seq) || Seq < 0 || Seq > Number.MAX_SAFE_INTEGER) return null;
        if (typeof Data !== "string" || Data.length === 0 || Data.length > MAX_AUDIO_CHUNK_CHARS) return null;
        return {kind: "audio", user, Mime, Seq, Data};
    }
    if (kind === "voice") {
        // One VOICE-CHAT chunk — the same RemoteAudioChunk-shaped wire
        // (capitalized fields, Kind "voice") with the same caps; ANY
        // participant may send (guest microphones; the host may too).
        // The base64 body is AES-GCM sealed ciphertext — opaque to the
        // relay, bounded like every op.
        const {Mime, Seq, Data} = payload;
        if (typeof Mime !== "string" || Mime.length === 0 || Mime.length > 64) return null;
        if (/[\u0000-\u001f\u007f]/.test(Mime)) return null;
        if (typeof Seq !== "number" || !Number.isInteger(Seq) || Seq < 0 || Seq > Number.MAX_SAFE_INTEGER) return null;
        if (typeof Data !== "string" || Data.length === 0 || Data.length > MAX_AUDIO_CHUNK_CHARS) return null;
        return {kind: "voice", user, Mime, Seq, Data};
    }
    if (kind === "term") {
        // One COLLABORATIVE-TERMINAL output chunk — the host's sealed
        // serialization of ~4 KB of the shared session's stream; the
        // seq orders reassembly on the guest side.
        const {seq, data} = payload;
        if (typeof seq !== "number" || !Number.isInteger(seq) || seq < 0 || seq > Number.MAX_SAFE_INTEGER) return null;
        if (typeof data !== "string" || data.length === 0 || data.length > MAX_TERM_CHARS) return null;
        return {kind: "term", user, seq, data};
    }
    if (kind === "terminput") {
        // One guest TERMINAL INPUT line — sealed, tiny (one command),
        // bounded like an input op.
        const {data} = payload;
        if (typeof data !== "string" || data.length === 0 || data.length > MAX_INPUT_CHARS) return null;
        return {kind: "terminput", user, data};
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
            broadcast(room, frame, senderId, {droppable: true, audience: "main"});
            // META-ONLY MIRROR for the audio sidecars — the same frame
            // op minus the sealed payloads (data/cssData, typically the
            // whole frame): a few hundred bytes that let the guest
            // popup follow the live engine flags (the chromeSkew
            // disclosure) WITHOUT downloading the video a second time.
            const {data: _data, cssData: _cssData, ...metaOnly} = stamped;
            broadcast(
                room,
                JSON.stringify({kind: "op", payload: metaOnly}),
                senderId,
                {droppable: true, audience: "audioSidecar"}
            );
            // AT-REST STORAGE — the newest VALIDATED frame stays held at
            // the relay (sealed ciphertext) so the NEXT connecting client
            // gets an instant catch-up picture in their hello sequence
            // (see the GET registration below). A throw from the send
            // loop above cannot reach this record — broadcast guards its
            // own try/catch per client. (Audio chunks never reach this
            // record — see the audio case below.)
            room.lastFrame = {payload: frame, at: Date.now()};
            return;
        case "audio": {
            // The screen share's system audio  — HOST only,
            // and addressed to the AUDIO SIDECAR connections alone (the
            // guest popups' players; the main transports ignore unknown
            // op kinds). DROPPABLE exactly like a frame — a backed-up
            // pipe skips a chunk rather than queueing behind it, and
            // the guest's player flushes + re-anchors on the resulting
            // seq gap (see lib/audio-frames.ts). NEVER stored in the
            // at-rest frame cache (a reconnecting guest catches up on
            // the PICTURE, not mid-stream audio) and never recorded in
            // session replay (the host posts it outside the
            // frame-sent event's path). The payload is re-serialized
            // into the RemoteAudioChunk WIRE shape — the capitalized
            // fields the guest's parser (ParseRemoteAudioChunk)
            // expects.
            if (!senderIsHost) return;
            broadcast(
                room,
                JSON.stringify({
                    kind: "op",
                    payload: {Kind: "audio", user: stamped.user, Mime: stamped.Mime, Seq: stamped.Seq, Data: stamped.Data},
                }),
                senderId,
                {droppable: true, audience: "audioSidecar"}
            );
            return;
        }
        case "input":
            // Only guests inject; a read-only room refuses outright.
            if (senderIsHost) return;
            if (room.guestPermission === "read") return;
            broadcastToUser(room, frame, room.hostId);
            return;
        case "voice": {
            // VOICE CHAT — ANY participant may send (guest microphones);
            // the chunk rides DROPPABLE to every OTHER MAIN connection
            // (a backed-up pipe skips a chunk; the receiver's per-sender
            // player flushes + re-anchors on the seq gap). NEVER stored
            // in the at-rest frame cache and never part of session
            // replay. The payload is re-serialized into the
            // capitalized wire shape the receivers parse.
            broadcast(
                room,
                JSON.stringify({
                    kind: "op",
                    payload: {Kind: "voice", user: stamped.user, Mime: stamped.Mime, Seq: stamped.Seq, Data: stamped.Data},
                }),
                senderId,
                {droppable: true, audience: "main"}
            );
            return;
        }
        case "term": {
            // COLLABORATIVE TERMINAL output — HOST only (the shared
            // session's stdin/stdout live on the host machine), one
            // sealed ~4 KB chunk at a time, DROPPABLE to the main
            // audience exactly like a frame (a guest who is behind
            // skips chunks; the terminal pane keeps whatever text
            // landed — the next chunk carries the stream forward).
            // NEVER stored in the at-rest frame cache.
            if (!senderIsHost) return;
            broadcast(room, frame, senderId, {droppable: true, audience: "main"});
            return;
        }
        case "terminput":
            // Guest terminal input — the HOST alone consumes it (it
            // writes to the shared session's stdin on the host
            // machine); a read-only room refuses outright.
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
        const needsPassword = !verifyPassword(probed, roomId, pwProbe);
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
    const getIp = clientIpOf(request);
    if (ipBlocked(getIp, roomId)) {
        return NextResponse.json({error: "Too many attempts — try again in a minute."}, {status: 429});
    }
    const existing = getRoom(roomId);
    if (existing && !verifyPassword(existing, roomId, pwAttempt)) {
        // The door password is checked on EVERY GET — the client sees
        // the 401 {error:"password"} and prompts for the real one. The
        // failure feeds the per-IP limiter (brute force is server-bounded).
        const blockedNow = notePasswordFailure(getIp, roomId);
        return NextResponse.json(
            {error: blockedNow ? "Too many attempts — try again in a minute." : "password"},
            {status: blockedNow ? 429 : 401}
        );
    }
    if (existing) clearPasswordFailures(getIp, roomId);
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
    // SESSION-SECRET ROTATION ON HOST RECONNECT - the room's content
    // key used to live unchanged for the room's whole life (a relay
    // core dump exposed every live room's key). When the HOST opens a
    // NEW connection on an existing room while holding no live one
    // (a genuine reconnect after a drop/network change), the secret
    // rotates and every connected client re-derives its key from the
    // broadcast {kind:"secret"} frame - a pre-rotation dump decrypts
    // nothing of the ongoing session.
    if (existing && existing.hostId === uid) {
        const hostLive = [...existing.clients.values()].some((c) => c.user.id === uid);
        if (!hostLive && existing.clients.size > 0) {
            existing.sessionSecret = makeSessionSecret();
            broadcast(
                existing,
                JSON.stringify({kind: "secret", secret: existing.sessionSecret})
            );
        }
    }
    touchRoom(room);
    // An AUDIO SIDECAR connection (the guest popups' screen-audio +
    // frame-meta stream — see CollabClient.audioOnly): it receives
    // control traffic, audio ops and META-ONLY frame ops, never the
    // heavy frame broadcast itself. Same door, same identity rules.
    const audioOnly = url.searchParams.get("audio") === "1";

    const encoder = new TextEncoder();
    const connId = randomUUID();
    // This connection's SERVER-ISSUED identity token — the client must
    // present it on every POST (see POST: the claimed `user` is only
    // honored together with the matching token). 32 hex chars, unique
    // per connection; the room remembers the LATEST token per user id
    // (a reconnect supersedes the older token).
    const userToken = randomBytes(16).toString("hex");
    let cleanup: () => void = () => {
    };

    const stream = new ReadableStream<Uint8Array>({
        start(controller) {
            let closed = false;
            // PENDING-FRAME COUNTER — "presence updates and frames share
            // one SSE stream — a frame burst starves presence". Frames
            // already enqueued but not yet flushed count here; once TWO
            // are pending (a full frame burst), further frames are DROPPED
            // for this client instead of queueing ahead of the control
            // traffic (presence/mode/join) that follows. Control frames
            // always enqueue.
            let pendingFrames = 0;
            const send = (data: string, droppable = false) => {
                if (closed) return;
                // A droppable payload (a frame) is skipped once the
                // stream's queue is actually FULL (desiredSize < 0 — with
                // the 1-chunk default capacity, 0 is the steady state
                // right after any enqueue, so a mere scheduling jitter
                // must never drop a frame) — OR once two frames are
                // already pending (a frame burst must never starve the
                // control traffic behind it). The client is behind, and
                // only a fresher frame can catch them up. Control
                // traffic (hello / join / mode / input) always enqueues
                // — commands must arrive.
                if (droppable && pendingFrames >= 2) return;
                if (droppable && controller.desiredSize !== null && controller.desiredSize < 0) return;
                if (droppable) pendingFrames += 1;
                try {
                    controller.enqueue(encoder.encode(`data: ${data}\n\n`));
                    // The chunk flushed synchronously into the transport —
                    // flush progress resets the pending count (a healthy
                    // stream that keeps up never accumulates).
                    if (droppable) {
                        void Promise.resolve().then(() => {
                            if (pendingFrames > 0) pendingFrames -= 1;
                        });
                    }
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
                token: userToken,
                send,
                close: closeStream,
                dispose: () => {
                },
                audioOnly,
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
            // TTL pruner — but liveness is stamped ONLY when the ping
            // actually WENT OUT: the old unconditional refresh kept a
            // dead-but-uncancelled connection (a killed tab, a dropped
            // socket whose cancel() never fired) looking alive forever,
            // defeating CLIENT_TTL_MS and pinning an empty room in
            // memory. A ping that cannot be written means the stream is
            // a zombie — the connection is torn down properly (interval
            // cleared, registry entry removed, leave broadcast).
            const heartbeat = setInterval(() => {
                if (closed) {
                    dispose();
                    return;
                }
                comment("ping");
                if (closed) {
                    dispose();
                    return;
                }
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
                    // This connection's identity token — presented on
                    // every POST from now on (anti-spoofing; see POST).
                    token: userToken,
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

            // AT-REST CATCH-UP — a (re)connecting client immediately
            // receives the LAST stored frame (non-droppable, straight
            // after the hello): a refreshed guest popup paints the
            // current picture instead of a blank canvas until the host's
            // next heartbeat, and the host's own reconnection sees
            // nothing rendered anyway (it consumes no frames). The stored
            // payload is the exact validated op the relay broadcast —
            // same seq numbering, so a live frame that lands later
            // simply supersedes it. An AUDIO SIDECAR skips the catch-up
            // — its consumer reads META only (the main popup connection
            // already carries the picture).
            if (
                !audioOnly &&
                room.lastFrame &&
                Date.now() - room.lastFrame.at < FRAME_CACHE_TTL_MS
            ) {
                send(room.lastFrame.payload);
            }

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
    const postIp = clientIpOf(request);
    if (ipBlocked(postIp, roomId)) {
        return NextResponse.json({error: "Too many attempts — try again in a minute."}, {status: 429});
    }

    pruneRegistry();
    const room = getRoom(roomId);
    if (!room) {
        // Nobody holds a stream for this room — rooms are ephemeral, so
        // the relay simply has no audience.
        return NextResponse.json({ok: true});
    }
    if (!verifyPassword(room, roomId, pwAttempt)) {
        // Same door check as the GET — every POST action is authenticated
        // against the room's password verifier. A failure feeds the
        // per-IP limiter (door-password brute force is server-bounded).
        const blockedNow = notePasswordFailure(postIp, roomId);
        return NextResponse.json(
            {error: blockedNow ? "Too many attempts — try again in a minute." : "password"},
            {status: blockedNow ? 429 : 401}
        );
    }
    clearPasswordFailures(postIp, roomId);
    touchRoom(room);
    // ANTI-SPOOFING GATE — the claimed `user` is only honored together
    // with the SERVER-ISSUED token of one of that user's live
    // connections (see userTokenMatches). Empty rooms (no stream ever
    // opened, no token ever issued) stay permissive: every action
    // relays to nobody there.
    if (room.clients.size > 0) {
        const presentedToken = typeof body.token === "string" ? body.token : "";
        if (!userTokenMatches(room, user.id, presentedToken)) {
            return NextResponse.json({error: "Invalid or missing identity token."}, {status: 401});
        }
    }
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
    // The AUDIO op's discriminator is capitalized (the RemoteAudioChunk
    // wire shape — Kind/Mime/Seq/Data) while every other payload uses
    // the lowercase `kind`; accept both spellings at the door.
    const kind =
        typeof payload.kind === "string"
            ? payload.kind
            : (typeof payload.Kind === "string" ? payload.Kind : "");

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
        // WEBRTC SIGNALING is ADDRESSED traffic: a payload with `to`
        // rides to the TARGET USER's connections alone (SDP/ICE for one
        // pair is nobody else's business — and a misrouted offer must
        // never reach a third participant's popup). An absent `to`
        // broadcasts as usual (older peers ignore unknown kinds).
        if (stamped.kind === "webrtc" && stamped.to !== undefined) {
            broadcastToUser(room, JSON.stringify({kind: "presence", payload: stamped}), stamped.to);
            return NextResponse.json({ok: true});
        }
        // The host's live POINTER stream is small (a few dozen bytes) and
        // carries the owner's cursor position between frames — the
        // "i don't see the cursors and when to move the mouse" report.
        // It used to be DROPPABLE exactly like a frame op, so a frame
        // burst on a congested link silently ate the cursor stream and
        // the guest's arrow froze; a pointer op is TINY (never a
        // bandwidth problem) and self-healing (a newer op supersedes an
        // older one within 50 ms host-side), so it now rides
        // NON-droppable: control-traffic class, like hello/mode/join.
        // The host's own 50 ms throttle (REMOTE_HOST_POINTER_POST_MS)
        // keeps the volume bounded; the pointerHealTimer's 800 ms re-echo
        // still heals any single loss.
        broadcast(
            room,
            JSON.stringify({kind: "presence", payload: stamped}),
            user.id,
            // The live POINTER streams (the host's "pointer" and every
            // guest's "gpointer") are tiny and self-healing — a newer op
            // supersedes an older one within the sender's throttle
            // window — so they ride NON-droppable like control traffic
            // (a dropped pointer op froze that cursor until the next
            // move, which read as "i don't see the cursors").
            {droppable: stamped.kind === "pointer" || stamped.kind === "gpointer" ? false : undefined, audience: "main"}
        );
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
    // The audio twin of the frame wall — only the owner's machine
    // streams the shared screen's system audio.
    if (stamped.kind === "audio" && user.id !== room.hostId) {
        return NextResponse.json({error: "Only the host streams audio."}, {status: 403});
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
    // The TERMINAL twins of the input walls — only the host's machine
    // runs the shared session (guests may never stream its output as
    // if it were theirs), and only guests may type into it.
    if (stamped.kind === "term" && user.id !== room.hostId) {
        return NextResponse.json({error: "Only the host streams the shared terminal."}, {status: 403});
    }
    if (stamped.kind === "terminput" && user.id === room.hostId) {
        return NextResponse.json({error: "Hosts type locally; terminal input ops are a guest channel."}, {status: 403});
    }
    if (stamped.kind === "terminput" && room.guestPermission === "read") {
        return NextResponse.json({error: "This room is read-only — guest terminal input is disabled."}, {status: 400});
    }
    deliverOp(room, stamped, user.id);
    return NextResponse.json({ok: true});
}
