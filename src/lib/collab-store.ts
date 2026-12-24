"use client";

/**
 * Live-collaboration client store — the identity + settings half of
 * the collab feature (the server half is /api/collab, the transport
 * half is CollabSession — the host side — and RemoteDisplayClient —
 * the thin /join guest).
 *
 * The identity is PER-TAB (id + color from sessionStorage; the
 * display name from the browser-wide localStorage identity below) —
 * a second tab of the same browser joins as its own participant, so
 * two-tab testing mirrors everything. Everything persists under
 * `${STORAGE_PREFIX}.collab`:
 *   .identity — the stable per-BROWSER identity (id + display name +
 *               palette color) generated once and reused forever
 *               (the NAME carries into every tab's wire identity).
 *   .settings — user preferences (display-name override, cursor-color
 *               override, guest permission, capture engine).
 *
 * Identity vs settings: the identity is the GENERATED fallback; the
 * settings fields override it when non-empty. Consumers resolve:
 *   name  = settings.displayName || identity.name
 *   color = settings.cursorColor || identity.color
 * Empty string in the settings fields means "unset — use identity".
 */

import {STORAGE_PREFIX} from "@/lib/config";
import type {CollabInteractionMode} from "@/lib/collab-modes";
import type {StreamFpsSetting, StreamQualitySetting, StreamResolutionSetting} from "@/lib/remote-display";
import {presentableOrigin} from "@/lib/presentable-origin";

const COLLAB_ROOT = `${STORAGE_PREFIX}.collab`;
const IDENTITY_KEY = `${COLLAB_ROOT}.identity`;
const SETTINGS_KEY = `${COLLAB_ROOT}.settings`;

/** The sessionStorage key of a room's live-session rejoin record. */
const liveSessionKey = (room: string): string => `${COLLAB_ROOT}.session.${room}`;

export interface LiveSessionRejoin {
    /** The room's door password (the room code itself in room-code mode). */
    door: string;
    /** True when THIS window was the HOST of the room (the role must
     *  survive the reload — whoever brings the door is the host). */
    host: boolean;
    /** When the record was written — only a FRESH record (a genuine
     *  mid-session F5, within REJOIN_GRACE_MS) may re-enter without
     *  re-prompting; anything older shows the door card (with the
     *  remembered door prefilled) so the guest always SEES the door
     *  being knocked on. */
    at: number;
}

/** How fresh a remembered door must be to slip back in without a
 *  prompt — a real page refresh happens within seconds; a link
 *  revisited minutes later must ask for the door again. */
export const REJOIN_GRACE_MS = 90_000;

/**
 * Remember a live session so rejoining happens in the same tab. sessionStorage —
 * NOT localStorage — is deliberate: the record survives a page refresh in
 * THIS tab (the mid-session F5 that used to drop the whole room) but dies
 * with the tab, never touching the shared, disk-backed store. The door
 * password only ever travels between this tab's reloads. Records older
 * than REJOIN_GRACE_MS stop auto-rejoining — the door card asks again,
 * with the remembered door prefilled.
 */
export function rememberLiveSession(room: string, door: string, host: boolean): void {
    if (typeof window === "undefined") return;
    try {
        window.sessionStorage.setItem(
            liveSessionKey(room),
            JSON.stringify({door, host, at: Date.now()} satisfies LiveSessionRejoin)
        );
    } catch {
        /* storage full/blocked — the rejoin simply prompts again */
    }
}

/** The stored rejoin record of a room (null when absent/unreadable). A
 *  legacy record without an `at` stamp reads as 0 — i.e. stale, which
 *  asks for the door (the safe default for the always-gated posture). */
export function recallLiveSession(room: string): LiveSessionRejoin | null {
    if (typeof window === "undefined") return null;
    try {
        const raw = window.sessionStorage.getItem(liveSessionKey(room));
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<LiveSessionRejoin>;
        if (typeof parsed.door !== "string" || parsed.door.length === 0) return null;
        if (typeof parsed.host !== "boolean") return null;
        return {door: parsed.door, host: parsed.host, at: typeof parsed.at === "number" ? parsed.at : 0};
    } catch {
        return null;
    }
}

/** Forget a room's rejoin record (the session ended here). */
export function forgetLiveSession(room: string): void {
    if (typeof window === "undefined") return;
    try {
        window.sessionStorage.removeItem(liveSessionKey(room));
    } catch {
        /* ignore */
    }
}

export interface CollabIdentity {
    /** Stable per-browser id (never changes once generated). */
    id: string;
    /** Fallback display name, e.g. "Guest-4821". */
    name: string;
    /** Fallback color from the palette below. */
    color: string;
}

export interface CollabSettings {
    /** Display-name override; "" = use the identity's generated name. */
    displayName: string;
    /** Cursor color override; "" = use the identity's generated color. */
    cursorColor: string;
    /** What guests may do in sessions this user hosts. */
    guestPermission: "read" | "edit";
    /** The capture ENGINE the host streams with by default (Settings →
     *  Collaboration → Capture engine): "dom" — DOM serialization
     *  frames of the app shell (on-change, vector-sharp, works
     *  everywhere); "screen" — WebRTC screen capture of the app window
     *  rasterized to pixel frames (smoothest; one share prompt). The
     *  host can also switch it live from the session card. */
    displayEngine: "dom" | "screen";
    /** What the DOM engine MIRRORS (Settings → Collaboration → DOM mirror
     *  scope): "content" — the workspace region (editor + output) as
     *  clean themeless HTML ("it should view without themes/design —
     *  like html only; not everything mirrored" — the default); "app"
     *  — the whole app shell with the host's theme and chrome (the
     *  remote-desktop look). Ignored by the screen engine. */
    domScope: "content" | "app";
    /** CONFIRM DESTRUCTIVE GUEST ACTIONS — when on (default), a guest
     *  click landing on a delete/remove/clear-styled control asks the
     *  HOST for confirmation before it is injected ("destructive guest
     *  clicks inject with no host-side confirmation gate"). */
    confirmDestructiveGuestClicks: boolean;
    /** Whether a GUEST may ask the host to switch the DOM mirror scope
     *  (content vs app) from their popup — the host applies honored
     *  requests live. Off = guest scope requests are ignored (the
     *  scope stays host-controlled, the old behavior). */
    allowGuestScopeRequests: boolean;
    /** Whether guests' Stream-menu TIER asks (sharp/balanced/fast) may
     *  raise the session's tier above the HOST's own default. The tier
     *  is the expensive axis (webfont embedding + JPEG quality — one
     *  guest picking Sharp used to inflate EVERYONE's frames through
     *  the shared uplink); fps and resolution asks still merge by max
     *  either way. Default OFF: the host's tier is authoritative. */
    guestTierEscalation: boolean;
    /** The stream-quality defaults (Settings → Collaboration → Stream
     *  defaults): the targets your HOSTED sessions capture at AND the
     *  request your guest popup sends when you join someone else.
     *  Effective targets are the merge of the host defaults with every
     *  active guest request (the max — see mergeStreamTargets). Each
     *  field carries either a concrete value or the "auto" sentinel,
     *  resolved per capture engine at use time (lib/remote-display.ts). */
    streamFps: StreamFpsSetting;
    /** The raster-width cap the screen engine downscales to (the DOM
     *  engine is vector and ignores it). "auto" tracks the reference
     *  width — the host's viewport, or the guest's popup surface. */
    streamResolution: StreamResolutionSetting;
    /** The quality tier (JPEG quality, DOM capture cadence, font
     *  embedding) — see REMOTE_QUALITY_TIERS; "auto" picks the
     *  engine-appropriate tier. */
    streamQuality: StreamQualitySetting;
    /** The host-side ghost cursors: render every acting guest's input
     *  position as a colored flag over the owner's screen (the
     *  remote-desktop "watch their hands" layer — inputs are invisible
     *  otherwise). Off = the session runs behind the scenes (the
     *  roster + activity feed only). */
    showGuestCursors: boolean;
    /** Master switch for hosting + joining live sessions. When off, the
     *  Collaborate share actions are disabled app-wide (Settings →
     *  Collaboration → Live sessions). */
    liveSessionsEnabled: boolean;
    /** Who may reach a hosted session: "local" (this machine / LAN only)
     *  or "external" (anyone who can reach the host — needs a tunnel or
     *  a reverse proxy, plus the external host set below). */
    liveSessionAccess: "local" | "external";
    /** Base URL used to build invite links when access = "external"
     *  (e.g. "https://praxam.example.com"). "" = fall back to the
     *  current origin (a localhost invite stays local — the report
     *  "why only locals are allowed"). */
    liveSessionExternalHost: string;
    /** Room password policy: "room-code" — the room code doubles as the
     *  join password; "custom" — the host's own password. */
    liveSessionPasswordMode: "room-code" | "custom";
    /** Host password for passwordMode = "custom". "" = fall back to the
     *  room code. */
    liveSessionPassword: string;
    /** Auto-rotate the room's join password every N minutes (0 = never
     *  rotate). Rotation changes the door password only — already
     *  connected participants keep working; new joiners need the fresh
     *  password from the host's session card. */
    liveSessionRotationMinutes: number;
    /** Session interaction mode (the remote-display viewport contract):
     *    "mirror"     — one broadcast stream of the owner's screen; the
     *                   popups share one zoom level, every guest sees
     *                   the exact same picture;
     *    "individual" — the same stream, but each guest's popup keeps
     *                   fully independent viewport controls (zoom, pan)
     *                   that only affect that popup. Guest ACTIONS are
     *                   injected on the host in BOTH modes. */
    collabInteractionMode: CollabInteractionMode;
    /** Participant cap for sessions this user HOSTS (distinct users,
     *  2–16) — the Create Session dialog's "Max participants" and the
     *  value the room is created with; the server refuses joins past
     *  the cap with "session full". */
    liveSessionMaxParticipants: number;
    /** The TURN relay the direct P2P datachannel adds to its ICE
     *  config, appended AFTER the STUN entry (Settings →
     *  Collaboration → TURN relay server): covers pairs a direct/
     *  STUN path cannot reach — symmetric NAT, strict firewalls. Must
     *  be a turn: or turns: URL with a host (IsTurnServerUrl — the
     *  save path validates and drops anything else). "" = unconfigured
     *  (STUN + the relay hop remain the reach). */
    turnUrl: string;
    /** The TURN server's long-term username (empty = anonymous). */
    turnUsername: string;
    /** The TURN server's credential/secret — stored locally only,
     *  masked in the settings UI, never sent anywhere but the P2P
     *  handshake's ICE authentication. */
    turnCredential: string;
}

/** 10-color peer palette — remote cursors and avatar circles pick
 *  from this so peers are visually distinguishable at a glance. */
const PALETTE: readonly string[] = [
    "#f43f5e", // rose
    "#f97316", // orange
    "#f59e0b", // amber
    "#10b981", // emerald
    "#14b8a6", // teal
    "#0ea5e9", // sky
    "#8b5cf6", // violet
    "#d946ef", // fuchsia
    "#ec4899", // pink
    "#84cc16", // lime
];

const DEFAULT_SETTINGS: CollabSettings = {
    displayName: "",
    cursorColor: "",
    guestPermission: "edit",
    displayEngine: "dom",
    domScope: "content",
    confirmDestructiveGuestClicks: true,
    // SCOPE REQUESTS OFF BY DEFAULT — a guest flipping the host's mirror
    // scope to the themed whole-app shell silently changed what the host
    // shares ("the mirroring is not too accurate; it should view without
    // themes/design"): the themeless content scope is the contract, and
    // the host can grant the switch explicitly in the collaboration
    // settings when a session truly wants it.
    allowGuestScopeRequests: false,
    guestTierEscalation: false,
    // The stream defaults start in "auto": the DOM engine resolves to
    // 10 fps + the Sharp tier (fidelity first), the screen engine to
    // 10 fps + Balanced (bandwidth first), and the resolution tracks
    // the actual viewport — concrete picks in the settings tab override.
    streamFps: "auto",
    streamResolution: "auto",
    streamQuality: "auto",
    showGuestCursors: true,
    collabInteractionMode: "mirror",
    liveSessionsEnabled: true,
    liveSessionAccess: "local",
    liveSessionExternalHost: "",
    liveSessionPasswordMode: "room-code",
    liveSessionPassword: "",
    liveSessionRotationMinutes: 0,
    liveSessionMaxParticipants: 8,
    // The TURN relay starts UNCONFIGURED — a public STUN server covers
    // most direct pairs, and the relay hop carries what P2P cannot;
    // the fields exist for the NAT pairs that need the extra hop.
    turnUrl: "",
    turnUsername: "",
    turnCredential: "",
};

/** Room ids must stay URL- and regex-safe (^[a-z0-9-]{3,40}$ on the
 *  server) — makeRoomCode guarantees that shape by construction. */
const ROOM_ID_RE = /^[a-z0-9-]{3,40}$/;

/** The length caps the TURN fields accept (shape is validated by
 *  IsTurnServerUrl; these bound the stored strings themselves). */
const TURN_URL_MAX_CHARS = 512;
const TURN_USERNAME_MAX_CHARS = 128;
const TURN_CREDENTIAL_MAX_CHARS = 256;

/** Whether a TURN server URL is well-formed: the turn: or turns:
 *  scheme (case-insensitive, per RFC 7065/8444) followed by a host —
 *  "turn:turn.example.com:3478", "turns:relay.example.com?transport=tcp".
 *  The host may be a name, an IPv4 literal or a bracketed IPv6
 *  literal, optionally with a port and query; whitespace anywhere is
 *  refused. Pure — the transport's ICE builder and the save path
 *  below share this one contract. */
export function IsTurnServerUrl(url: string): boolean {
    const trimmed = url.trim();
    const schemeMatch = /^(turns?):/i.exec(trimmed);
    if (!schemeMatch) return false;
    const rest = trimmed.slice(schemeMatch[0].length);
    if (rest.length === 0) return false;
    const authority = rest.replace(/[?#].*$/, "");
    if (authority.length === 0) return false;
    // No whitespace survives into an ICE URL; the host is the
    // authority minus an optional trailing :port (a bracketed IPv6
    // literal keeps its own colons).
    if (/\s/.test(rest)) return false;
    const host = authority.replace(/:(\d{1,5})$/, "");
    const hostPart = host.startsWith("[") ? host.replace(/\]$/, "").slice(1) : host;
    return hostPart.length > 0 && !/[/\\]/.test(hostPart);
}

function randomId(): string {
    // crypto.randomUUID when available (all modern browsers), a
    // two-part Math.random fallback otherwise.
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return crypto.randomUUID();
    }
    return Array.from({length: 2}, () =>
        Math.floor(Math.random() * 0x100000000).toString(36)
    ).join("-");
}

function generateIdentity(): CollabIdentity {
    // "Guest-4821" — four digits keep the name short and readable
    // while avoiding the clumsy collisions of tiny ranges.
    const digits = String(Math.floor(Math.random() * 9000) + 1000);
    return {
        id: randomId(),
        name: `Guest-${digits}`,
        color: PALETTE[Math.floor(Math.random() * PALETTE.length)] ?? "#10b981",
    };
}

/** The sessionStorage key of this TAB's collab identity id. */
const TAB_ID_KEY = `${COLLAB_ROOT}.tab-id`;

/** This tab's stable participant id — sessionStorage is PER-TAB: a NEW
 *  tab of the same browser is a NEW participant (a fresh id, so two
 *  tabs of one browser mirror EVERYTHING between them — the relay
 *  excludes frames by user id, so the old shared identity made the
 *  second tab silently deaf: no projection, no edits, no presence,
 *  the "editing is not showing" two-tab test), while a RELOAD of the
 *  same tab keeps its id (the roster does not churn mid-session and
 *  the rejoin record still matches). Storage-blocked contexts fall
 *  back to a per-boot id — the best available isolation. */
function ensureTabIdentityId(): string {
    if (typeof window === "undefined") return "local";
    try {
        const existing = window.sessionStorage.getItem(TAB_ID_KEY);
        if (existing && existing.length > 0 && existing.length <= 64) return existing;
        const fresh = randomId();
        window.sessionStorage.setItem(TAB_ID_KEY, fresh);
        return fresh;
    } catch {
        return randomId();
    }
}

/** A per-tab color: a deterministic palette pick hashed from the tab
 *  id, so two tabs of one browser are distinguishable at a glance in
 *  the roster (same human, same display name — different color). The
 *  settings cursor-color override still wins (applied by the
 *  CollabSession mount). */
function colorForTabId(tabId: string): string {
    let hash = 0;
    for (let i = 0; i < tabId.length; i++) {
        hash = (hash * 31 + tabId.charCodeAt(i)) >>> 0;
    }
    return PALETTE[hash % PALETTE.length] ?? "#10b981";
}

/** The browser-wide identity (name/color continuity across visits) —
 *  the stored localStorage record, or a freshly generated one. Only
 *  the NAME rides the wire identity; the id and color are per-tab. */
function readBrowserIdentity(): CollabIdentity {
    if (typeof window === "undefined") {
        return {id: "local", name: "Guest", color: PALETTE[0] ?? "#10b981"};
    }
    try {
        const raw = window.localStorage.getItem(IDENTITY_KEY);
        if (raw) {
            const parsed = JSON.parse(raw) as Partial<CollabIdentity>;
            if (
                typeof parsed.id === "string" &&
                parsed.id.length > 0 &&
                parsed.id.length <= 64 &&
                typeof parsed.name === "string" &&
                parsed.name.length > 0 &&
                parsed.name.length <= 40 &&
                typeof parsed.color === "string" &&
                parsed.color.length > 0 &&
                parsed.color.length <= 32
            ) {
                return {id: parsed.id, name: parsed.name, color: parsed.color};
            }
        }
    } catch {
        /* corrupted — fall through to a fresh identity */
    }
    const fresh = generateIdentity();
    saveCollabIdentity(fresh);
    return fresh;
}

/** The collab identity of THIS TAB: a per-tab id + color (see
 *  ensureTabIdentityId) with the browser identity's display name.
 * The identity is what the relay, the roster and the peer cursors
 * travel under. */
export function loadCollabIdentity(): CollabIdentity {
    const browser = readBrowserIdentity();
    const tabId = ensureTabIdentityId();
    return {
        id: tabId,
        name: browser.name,
        color: colorForTabId(tabId),
    };
}

export function saveCollabIdentity(identity: CollabIdentity): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(IDENTITY_KEY, JSON.stringify(identity));
    } catch {
        /* storage full/blocked — identity regenerates next visit */
    }
}

export function loadCollabSettings(): CollabSettings {
    if (typeof window === "undefined") return {...DEFAULT_SETTINGS};
    try {
        const raw = window.localStorage.getItem(SETTINGS_KEY);
        if (raw) {
            const parsed = JSON.parse(raw) as Partial<CollabSettings> & Record<string, unknown>;
            const legacyScreenFrameFps = parsed.screenFrameFps;
            return {
                displayName:
                    typeof parsed.displayName === "string" && parsed.displayName.length <= 40
                        ? parsed.displayName
                        : "",
                cursorColor:
                    typeof parsed.cursorColor === "string" && parsed.cursorColor.length <= 32
                        ? parsed.cursorColor
                        : "",
                guestPermission: parsed.guestPermission === "read" ? "read" : "edit",
                displayEngine: parsed.displayEngine === "screen" ? "screen" : "dom",
                domScope: parsed.domScope === "app" ? "app" : "content",
                confirmDestructiveGuestClicks: parsed.confirmDestructiveGuestClicks !== false,
                allowGuestScopeRequests: parsed.allowGuestScopeRequests === true,
                guestTierEscalation: parsed.guestTierEscalation === true,
                // Stream defaults — the legacy 2–10 screenFrameFps migrates
                // into the fps cap; the "auto" sentinel is preserved and
                // resolved per engine at use time; anything odd falls to
                // "auto" as well.
                streamFps:
                    parsed.streamFps === "auto"
                        ? "auto"
                        : typeof parsed.streamFps === "number" &&
                            Number.isFinite(parsed.streamFps) &&
                            parsed.streamFps >= 1 &&
                            parsed.streamFps <= 30
                            ? Math.round(parsed.streamFps)
                            : typeof legacyScreenFrameFps === "number" &&
                                Number.isFinite(legacyScreenFrameFps) &&
                                legacyScreenFrameFps >= 2 &&
                                legacyScreenFrameFps <= 10
                                ? Math.round(legacyScreenFrameFps)
                                : "auto",
                streamResolution:
                    parsed.streamResolution === "auto"
                        ? "auto"
                        : typeof parsed.streamResolution === "number" &&
                            Number.isFinite(parsed.streamResolution) &&
                            parsed.streamResolution >= 640 &&
                            parsed.streamResolution <= 1920
                            ? Math.round(parsed.streamResolution)
                            : "auto",
                streamQuality:
                    parsed.streamQuality === "fast" || parsed.streamQuality === "balanced" ||
                    parsed.streamQuality === "sharp" || parsed.streamQuality === "auto"
                        ? parsed.streamQuality
                        : "auto",
                showGuestCursors:
                    typeof parsed.showGuestCursors === "boolean" ? parsed.showGuestCursors : true,
                collabInteractionMode:
                    parsed.collabInteractionMode === "individual" ? "individual" : "mirror",
                liveSessionsEnabled:
                    typeof parsed.liveSessionsEnabled === "boolean" ? parsed.liveSessionsEnabled : true,
                liveSessionAccess: parsed.liveSessionAccess === "external" ? "external" : "local",
                liveSessionExternalHost:
                    typeof parsed.liveSessionExternalHost === "string" &&
                    parsed.liveSessionExternalHost.length <= 200
                        ? parsed.liveSessionExternalHost
                        : "",
                liveSessionPasswordMode:
                    parsed.liveSessionPasswordMode === "custom" ? "custom" : "room-code",
                liveSessionPassword:
                    typeof parsed.liveSessionPassword === "string" && parsed.liveSessionPassword.length <= 128
                        ? parsed.liveSessionPassword
                        : "",
                liveSessionRotationMinutes:
                    typeof parsed.liveSessionRotationMinutes === "number" &&
                    Number.isFinite(parsed.liveSessionRotationMinutes) &&
                    parsed.liveSessionRotationMinutes >= 0 &&
                    parsed.liveSessionRotationMinutes <= 1440
                        ? Math.round(parsed.liveSessionRotationMinutes)
                        : 0,
                liveSessionMaxParticipants:
                    typeof parsed.liveSessionMaxParticipants === "number" &&
                    Number.isFinite(parsed.liveSessionMaxParticipants) &&
                    parsed.liveSessionMaxParticipants >= 2 &&
                    parsed.liveSessionMaxParticipants <= 16
                        ? Math.round(parsed.liveSessionMaxParticipants)
                        : 8,
                // The TURN fields — typed + length-capped, and the URL's
                // SHAPE re-checked here too (a hand-edited store must not
                // smuggle a bogus relay into the ICE config; the transport
                // re-validates before use regardless).
                turnUrl:
                    typeof parsed.turnUrl === "string" && parsed.turnUrl.length <= TURN_URL_MAX_CHARS && IsTurnServerUrl(parsed.turnUrl)
                        ? parsed.turnUrl.trim()
                        : "",
                turnUsername:
                    typeof parsed.turnUsername === "string" && parsed.turnUsername.length <= TURN_USERNAME_MAX_CHARS
                        ? parsed.turnUsername
                        : "",
                turnCredential:
                    typeof parsed.turnCredential === "string" && parsed.turnCredential.length <= TURN_CREDENTIAL_MAX_CHARS
                        ? parsed.turnCredential
                        : "",
            };
        }
    } catch {
        /* corrupted — defaults below */
    }
    return {...DEFAULT_SETTINGS};
}

export function saveCollabSettings(settings: CollabSettings): void {
    if (typeof window === "undefined") return;
    try {
        // VALIDATE ON SAVE — the TURN URL must carry the turn:/turns:
        // scheme with a host; anything else drops back to unconfigured
        // (the username/credential stay, so a typo'd URL does not wipe
        // the credentials the user already typed for it).
        const turnUrl = IsTurnServerUrl(settings.turnUrl) ? settings.turnUrl.trim() : "";
        window.localStorage.setItem(SETTINGS_KEY, JSON.stringify({...settings, turnUrl}));
    } catch {
        /* storage full/blocked */
    }
}

const CODE_ADJECTIVES = [
    "swift", "calm", "bright", "bold", "quiet", "amber", "ivory", "coral",
    "noble", "lucky", "brisk", "mellow", "gentle", "crisp", "vivid", "zesty",
];
const CODE_ANIMALS = [
    "falcon", "otter", "heron", "lynx", "puma", "koala", "tapir", "ibex",
    "marten", "wren", "finch", "crane", "badger", "ferret", "gibbon", "lemur",
];

/** Readable shareable room code, e.g. "swift-falcon-42" — matches the
 *  server's ^[a-z0-9-]{3,40}$ room-id contract by construction. */
export function makeRoomCode(): string {
    const adjective = CODE_ADJECTIVES[Math.floor(Math.random() * CODE_ADJECTIVES.length)] ?? "swift";
    const animal = CODE_ANIMALS[Math.floor(Math.random() * CODE_ANIMALS.length)] ?? "falcon";
    const number = Math.floor(Math.random() * 99) + 1;
    return `${adjective}-${animal}-${number}`;
}

/** The /join path the guest's thin remote-display page lives at —
 * every invite URL points here (the guest never runs the IDE).
 * `collabCodeParam` is the shared URL-builder's parameter suffix. */
const GUEST_JOIN_PATH = "/join";

/** Absolute invite URL for a room code — the GUEST JOIN page
 * (`/join?collab=<code>`) — the thin remote-display surface: a
 * lightweight page whose only job is the door, the transport and the
 * draggable popup (never a local instance of the project). The origin
 * passes through presentableOrigin so an invite minted while
 * browsing a wildcard bind address (the terminal's
 * "Network: http://0.0.0.0:3333" line) still opens (Windows browsers
 * refuse 0.0.0.0 as a destination). */
export function roomUrl(code: string): string {
    const param = `collab=${encodeURIComponent(code)}`;
    if (typeof window === "undefined") return `${GUEST_JOIN_PATH}?${param}`;
    return `${presentableOrigin(window.location.origin)}${GUEST_JOIN_PATH}?${param}`;
}

/** Absolute invite URL honoring the external-host override: when the
 *  host enabled external access AND configured an external base URL
 *  (a tunnel or reverse proxy that forwards to this Praxam instance),
 *  the invite must open THAT origin's /join page — the local origin
 *  would be unreachable for off-network guests. Falls back to the
 *  current origin's /join for local (LAN) sessions.
 *
 *  Scheme handling for scheme-less input: a plain DOMAIN is assumed to
 *  be behind TLS (https://), but a bare IP literal — optionally with a
 *  port, exactly the shape "Use device public IP" fills — is almost
 *  always a plain-HTTP self-hosted origin (this app serves HTTP), so
 *  forcing https:// there produced https links against an HTTP port
 *  and guests hit connection errors that read like "no access /
 *  firewall" (the reported bug). Bare IP:port now stays http://. */
export function roomInviteUrl(code: string): string {
    const param = `collab=${encodeURIComponent(code)}`;
    if (typeof window === "undefined") return `${GUEST_JOIN_PATH}?${param}`;
    try {
        const settings = loadCollabSettings();
        const trimmed = settings.liveSessionExternalHost.trim().replace(/\/+$/, "");
        if (settings.liveSessionAccess === "external" && trimmed) {
            if (/^https?:\/\//i.test(trimmed)) return `${trimmed}${GUEST_JOIN_PATH}?${param}`;
            // Bare IPv4/IPv6 literal (optionally :port) → plain HTTP.
            const hostPart = trimmed.replace(/\/.*$/, "");
            const isIpLiteral = /^\d{1,3}(\.\d{1,3}){3}(:\d+)?$/i.test(hostPart) || (/^\[[0-9A-Fa-f:]+\](:\d+)?$/i.test(hostPart)) || (/^[0-9A-Fa-f:]*:[0-9A-Fa-f:]*:[0-9A-Fa-f:.]+$/.test(hostPart) && !hostPart.includes("."));
            const scheme = isIpLiteral ? "http" : "https";
            return `${scheme}://${trimmed}${GUEST_JOIN_PATH}?${param}`;
        }
    } catch {
        /* storage unavailable — local invite below */
    }
    return `${presentableOrigin(window.location.origin)}${GUEST_JOIN_PATH}?${param}`;
}

/** Read the ?collab=<code> param off the current location, or null
 *  when absent/malformed (same regex the server validates with). */
export function collabCodeFromUrl(): string | null {
    if (typeof window === "undefined") return null;
    try {
        const value = new URLSearchParams(window.location.search).get("collab");
        if (!value) return null;
        // LOWERCASE-NORMALIZED — room ids are lowercase by contract, and
        // the paste box lowercases input; the raw test used to reject a
        // hand-mangled mixed-case invite URL ("Swift-Falcon-42") as "no
        // invite" while the SAME string pasted into the box worked.
        const normalized = value.toLowerCase();
        return ROOM_ID_RE.test(normalized) ? normalized : null;
    } catch {
        return null;
    }
}

/** Honest guidance for a copied invite link: when the link's origin is a
 *  loopback / private-LAN address (and access has not been switched to
 *  an external tunnel host), guests on OTHER networks can never reach
 *  it — the browser-side "no access / firewall" wall. Returns the
 *  one-sentence guidance to surface next to the copy, or null when the
 *  origin is already external. */
export function localInviteWarning(url: string): string | null {
    if (typeof window === "undefined") return null;
    try {
        const parsed = new URL(url);
        const host = parsed.hostname.toLowerCase();
        // Loopback + RFC-1918 private ranges (and link-local 169.254.).
        const isLoopback = host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "[::1]";
        const isPrivate =
            /^10\./.test(host) ||
            /^192\.168\./.test(host) ||
            /^172\.(1[6-9]|2\d|3[01])\./.test(host) ||
            /^169\.254\./.test(host);
        if (isLoopback || isPrivate) {
            return `This invite points at ${host} — guests outside your network cannot reach it (they see "no access" / firewall-style errors). For public sharing: Settings → Collaboration → set Access to External, put a tunnel (cloudflared, ngrok) or reverse proxy in front of this Praxam, and set its public base URL as the external host — the new link then works from anywhere.`;
        }
        return null;
    } catch {
        return null;
    }
}
