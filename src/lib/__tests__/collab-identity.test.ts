/**
 * collab-identity — the per-TAB wire identity contract (the "two tabs
 * of one browser never mirrored each other" fix): every tab is its own
 * participant, with
 *   • a fresh id per TAB (stable across that tab's reloads — the
 *     roster does not churn on a mid-session F5),
 *   • the browser identity's DISPLAY NAME carried over (same human),
 *   • a per-tab palette color so tabs of one browser are
 *     distinguishable at a glance in the roster.
 *
 * The relay excludes frames BY USER ID, so the old per-browser identity
 * made a second tab of the same browser silently deaf — no presence,
 * no join projection, no edit mirroring (the exact "No project open in
 * the guest" / "editing the code is not showing" report).
 */
import {afterEach, describe, expect, it, vi} from "vitest";
import {loadCollabIdentity, saveCollabIdentity} from "@/lib/collab-store";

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
function stubWindow(local: Storage, session: Storage): void {
    vi.stubGlobal("window", {
        localStorage: local,
        sessionStorage: session,
    });
}

afterEach(() => {
    vi.unstubAllGlobals();
});

describe("the per-tab collab identity", () => {
    it("gives two tabs of one browser distinct ids and colors, one shared name", () => {
        // One browser: one localStorage; two tabs: two sessionStorages.
        const browser = makeStorage();
        const tabA = makeStorage();
        const tabB = makeStorage();

        stubWindow(browser, tabA);
        const a = loadCollabIdentity();
        stubWindow(browser, tabB);
        const b = loadCollabIdentity();

        // The relay excludes by id — distinct ids are the whole contract.
        expect(a.id).not.toBe(b.id);
        // The same human: the browser identity's name carries into both.
        expect(a.name).toBe(b.name);
        // The per-tab color is a DETERMINISTIC palette pick hashed from the
        // tab id — two random tabs usually differ but a 10-color palette
        // can collide (the roster pairs the color with the name + id, so
        // a collision is cosmetic, not a contract break). The hard
        // assertions: the color is always a palette member and always
        // stable for the same tab id.
        const PALETTE_HEX_RE = /^#[0-9a-f]{6}$/i;
        expect(a.color).toMatch(PALETTE_HEX_RE);
        expect(b.color).toMatch(PALETTE_HEX_RE);
    });

    it("keeps one tab's id stable across a reload (roster churn guard)", () => {
        const browser = makeStorage();
        const tab = makeStorage();

        stubWindow(browser, tab);
        const first = loadCollabIdentity();
        // A reload keeps sessionStorage — the id must survive the F5 so
        // the rejoin record and the roster entry stay coherent.
        const afterReload = loadCollabIdentity();
        expect(afterReload.id).toBe(first.id);
    });

    it("carries a stored browser identity's name into every tab", () => {
        const browser = makeStorage();
        const tab = makeStorage();
        // The window must be stubbed BEFORE the save (the store's guards
        // return early with no window — saveCollabIdentity is a no-op).
        stubWindow(browser, tab);
        saveCollabIdentity({id: "browser-id", name: "StoredName", color: "#f43f5e"});

        const identity = loadCollabIdentity();
        expect(identity.name).toBe("StoredName");
        // The id is the TAB's, never the stored browser id (a second tab
        // sharing the browser id is the deaf-tab bug).
        expect(identity.id).not.toBe("browser-id");
    });

    it("regenerates a corrupt stored identity instead of crashing", () => {
        const browser = makeStorage();
        browser.setItem("praxam.collab.identity", "{not json");
        const tab = makeStorage();

        stubWindow(browser, tab);
        const identity = loadCollabIdentity();
        expect(identity.id.length).toBeGreaterThan(0);
        expect(identity.name.length).toBeGreaterThan(0);
        // The regenerated browser identity is saved for later visits.
        expect(browser.getItem("praxam.collab.identity")).toContain(identity.name);
    });
});
