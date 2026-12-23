/**
 * webrtc-ice-servers.test.ts — unit tests for the WebRTC transport's
 * TURN support (the "WebRTC Transport NAT Traversal Enhancement"):
 *
 *   • BuildIceServers — the transport's ICE builder: the STUN entry
 *     first, the configured TURN relay appended AFTER it (with its
 *     username/credential when present), and nothing at all for an
 *     unconfigured or invalid URL;
 *   • IsTurnServerUrl — the shared URL contract (turn:/turns: scheme
 *     with a host) the settings store and the builder both enforce;
 *   • the collab-store TURN fields — defaults empty, the save path
 *     DROPS an invalid URL (the username/credential survive so a typo
 *     does not wipe the credentials), and a hand-edited store cannot
 *     smuggle a bogus relay past the load-time shape check.
 */
import {afterEach, describe, expect, it, vi} from "vitest";
import {BuildIceServers, WEBRTC_STUN_SERVERS} from "@/lib/webrtc-transport";
import {IsTurnServerUrl, loadCollabSettings, saveCollabSettings, type CollabSettings} from "@/lib/collab-store";

/** The STUN URL every build starts from. */
const STUN_URL = WEBRTC_STUN_SERVERS[0].urls;

/** A tiny synchronous storage mock (getItem / setItem / removeItem). */
function makeStorage(): Storage {
    const map = new Map<string, string>();
    return {
        get length() {
            return map.size;
        },
        clear: () => map.clear(),
        getItem: (k) => (map.has(k) ? (map.get(k) as string) : null),
        key: () => null,
        removeItem: (k) => void map.delete(k),
        setItem: (k, v) => void map.set(k, String(v)),
    } as Storage;
}

/** Stub window with the given storages (the suite's node-env pattern). */
function stubWindow(local: Storage): void {
    vi.stubGlobal("window", {localStorage: local, sessionStorage: makeStorage()});
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("IsTurnServerUrl (the shared URL contract)", () => {
    it("accepts the canonical turn:/turns: shapes.", () => {
        expect(IsTurnServerUrl("turn:turn.example.com:3478")).toBe(true);
        expect(IsTurnServerUrl("turns:relay.example.com:5349")).toBe(true);
        expect(IsTurnServerUrl("turn:turn.example.com?transport=tcp")).toBe(true);
        expect(IsTurnServerUrl("turn:203.0.113.7")).toBe(true);
        expect(IsTurnServerUrl("turn:203.0.113.7:3478")).toBe(true);
        expect(IsTurnServerUrl("turn:[2001:db8::1]:3478")).toBe(true);
        // Scheme and host fold case (RFC 7065 says they do).
        expect(IsTurnServerUrl("TURNS:Relay.Example.COM:5349")).toBe(true);
        // Whitespace around the URL is the user's copy-paste, not a lie.
        expect(IsTurnServerUrl("  turn:turn.example.com:3478  ")).toBe(true);
    });

    it("refuses everything that is not a TURN URL with a host.", () => {
        expect(IsTurnServerUrl("")).toBe(false);
        expect(IsTurnServerUrl("turn:")).toBe(false);
        expect(IsTurnServerUrl("stun:stun.l.google.com:19302")).toBe(false);
        expect(IsTurnServerUrl("http://turn.example.com")).toBe(false);
        expect(IsTurnServerUrl("turn:turn.example.com with space")).toBe(false);
        expect(IsTurnServerUrl("turn:host/../../etc")).toBe(false);
    });
});

describe("BuildIceServers (the transport's ICE builder)", () => {
    it("builds STUN-only for unconfigured settings.", () => {
        expect(BuildIceServers({turnUrl: "", turnUsername: "", turnCredential: ""})).toEqual([{urls: [STUN_URL]}]);
    });

    it("appends the TURN entry AFTER the STUN entry when configured.", () => {
        const servers = BuildIceServers({
            turnUrl: "turn:turn.example.com:3478",
            turnUsername: "praxam",
            turnCredential: "secret",
        });
        expect(servers).toHaveLength(2);
        expect(servers[0]).toEqual({urls: [STUN_URL]});
        expect(servers[1]).toEqual({urls: ["turn:turn.example.com:3478"], username: "praxam", credential: "secret"});
    });

    it("carries the username/credential only when they exist (RTCIceServer treats both as optional).", () => {
        const servers = BuildIceServers({turnUrl: "turns:relay.example.com:5349", turnUsername: "", turnCredential: ""});
        expect(servers).toHaveLength(2);
        expect(servers[1]).toEqual({urls: ["turns:relay.example.com:5349"]});
        expect(servers[1]).not.toHaveProperty("username");
        expect(servers[1]).not.toHaveProperty("credential");
    });

    it("ignores an INVALID URL entirely — the STUN entry alone remains.", () => {
        expect(BuildIceServers({turnUrl: "stun:not-turn.example.com", turnUsername: "u", turnCredential: "p"})).toEqual([{urls: [STUN_URL]}]);
        expect(BuildIceServers({turnUrl: "http://relay.example.com", turnUsername: "u", turnCredential: "p"})).toEqual([{urls: [STUN_URL]}]);
    });
});

describe("the collab-store TURN fields", () => {
    /** One settings record with the TURN fields overridden. */
    const withTurn = (overrides: Partial<CollabSettings>): CollabSettings => ({...loadCollabSettings(), ...overrides});

    it("defaults to unconfigured (empty strings) on a cold store.", () => {
        stubWindow(makeStorage());
        const settings = loadCollabSettings();
        expect(settings.turnUrl).toBe("");
        expect(settings.turnUsername).toBe("");
        expect(settings.turnCredential).toBe("");
    });

    it("round-trips a valid TURN configuration.", () => {
        const store = makeStorage();
        stubWindow(store);
        saveCollabSettings(withTurn({turnUrl: "turn:turn.example.com:3478", turnUsername: "praxam", turnCredential: "secret"}));
        const loaded = loadCollabSettings();
        expect(loaded.turnUrl).toBe("turn:turn.example.com:3478");
        expect(loaded.turnUsername).toBe("praxam");
        expect(loaded.turnCredential).toBe("secret");
    });

    it("drops an INVALID URL on save — the username/credential survive a typo.", () => {
        const store = makeStorage();
        stubWindow(store);
        saveCollabSettings(withTurn({turnUrl: "not-a-turn-url", turnUsername: "praxam", turnCredential: "secret"}));
        const loaded = loadCollabSettings();
        expect(loaded.turnUrl).toBe("");
        expect(loaded.turnUsername).toBe("praxam");
        expect(loaded.turnCredential).toBe("secret");
    });

    it("trims a valid URL on save.", () => {
        const store = makeStorage();
        stubWindow(store);
        saveCollabSettings(withTurn({turnUrl: "  turn:turn.example.com:3478  "}));
        expect(loadCollabSettings().turnUrl).toBe("turn:turn.example.com:3478");
    });

    it("cannot be smuggled a bogus relay through a hand-edited store (the load path re-checks the shape).", () => {
        const store = makeStorage();
        stubWindow(store);
        const handEdited = {...loadCollabSettings(), turnUrl: "javascript:alert(1)"};
        store.setItem("praxam.collab.settings", JSON.stringify(handEdited));
        expect(loadCollabSettings().turnUrl).toBe("");
    });

    it("caps the stored strings at their field limits.", () => {
        const store = makeStorage();
        stubWindow(store);
        const capped = {...loadCollabSettings(), turnUsername: "u".repeat(129), turnCredential: "p".repeat(257)};
        store.setItem("praxam.collab.settings", JSON.stringify(capped));
        const loaded = loadCollabSettings();
        expect(loaded.turnUsername).toBe("");
        expect(loaded.turnCredential).toBe("");
    });
});
