/**
 * storage-migrations.test.ts — unit tests for the GENERAL praxam.*
 * localStorage migration story (src/lib/storage-migrations.ts): the
 * one-time versioned pass moves old keys to their new homes
 * (forward-only, transformed when the shape changed), drops unreadable
 * payloads, never clobbers newer data, and no-ops after the stamp.
 */
import {describe, expect, it} from "vitest";
import {migrateLocalStorage, STORAGE_MIGRATIONS, STORAGE_MIGRATION_VERSION} from "@/lib/storage-migrations";

/** A Map-backed Storage stub (getItem/setItem/removeItem). */
function makeStore(seed: Record<string, string> = {}): Pick<Storage, "getItem" | "setItem" | "removeItem"> & {dump(): Record<string, string>} {
    const map = new Map<string, string>(Object.entries(seed));
    return {
        getItem: (k: string) => map.get(k) ?? null,
        setItem: (k: string, v: string) => void map.set(k, v),
        removeItem: (k: string) => void map.delete(k),
        dump: () => Object.fromEntries(map),
    };
}

describe("migrateLocalStorage", () => {
    it("moves a legacy scalar with its shape transform (outputZoom → per-tab map)", () => {
        const store = makeStore({"praxam.outputZoom": "1.3"});
        const out = migrateLocalStorage(store);
        expect(out.ran).toBe(true);
        expect(out.moved).toBe(1);
        const dump = store.dump();
        expect(dump["praxam.outputZoom"]).toBeUndefined();
        expect(JSON.parse(dump["praxam.outputZoomTabs"]!)).toEqual({output: 1.3});
    });

    it("drops the stale .v1 twins the v1 pass left behind (healing rows)", () => {
        // The v1 pass moved live values INTO the legacy .v1 key; the
        // consumer's fallback copied them back, leaving a frozen twin.
        // A later "clear" of the canonical key resurrected from it.
        const store = makeStore({
            "praxam.bookmarks": "[[1,2]]",
            "praxam.bookmarks.v1": "[[9,9]]",
            "praxam.plots.v1": "[]",
            "praxam.session.v1": "{}",
            "praxam.schedules.v1": "[]",
        });
        const out = migrateLocalStorage(store);
        expect(out.ran).toBe(true);
        expect(out.dropped).toBe(4);
        const dump = store.dump();
        // The twins are gone; the canonical key was never touched.
        expect(dump["praxam.bookmarks.v1"]).toBeUndefined();
        expect(dump["praxam.plots.v1"]).toBeUndefined();
        expect(dump["praxam.session.v1"]).toBeUndefined();
        expect(dump["praxam.schedules.v1"]).toBeUndefined();
        expect(dump["praxam.bookmarks"]).toBe("[[1,2]]");
    });

    it("a healed user who had CLEARED the canonical key keeps it cleared", () => {
        // No canonical key (the user cleared the gallery) — the stale
        // .v1 twin must NOT resurrect it; the drop removes the twin.
        const store = makeStore({"praxam.plots.v1": "[\"stale\"]"});
        migrateLocalStorage(store);
        const dump = store.dump();
        expect(dump["praxam.plots"]).toBeUndefined();
        expect(dump["praxam.plots.v1"]).toBeUndefined();
    });

    it("fresh installs see nothing (no sources exist, no-op rows)", () => {
        const store = makeStore({});
        const out = migrateLocalStorage(store);
        expect(out.ran).toBe(true);
        expect(out.moved).toBe(0);
        expect(out.dropped).toBe(0);
    });

    it("drops unreadable payloads instead of copying garbage", () => {
        const store = makeStore({"praxam.outputZoom": "not-a-number"});
        const out = migrateLocalStorage(store);
        expect(out.dropped).toBe(1);
        expect(out.moved).toBe(0);
        expect(store.dump()["praxam.outputZoom"]).toBeUndefined();
    });

    it("never clobbers data already at the new key (forward-only)", () => {
        const store = makeStore({
            "praxam.outputZoom": "1.5",
            "praxam.outputZoomTabs": JSON.stringify({output: 1, console: 2}),
        });
        const out = migrateLocalStorage(store);
        expect(out.moved).toBe(0);
        // The stale source is left in place (the new key owns the truth;
        // a future pass with the source still absent never re-reads it).
        expect(store.dump()["praxam.outputZoom"]).toBe("1.5");
        expect(JSON.parse(store.dump()["praxam.outputZoomTabs"]!)).toEqual({output: 1, console: 2});
    });

    it("the version stamp makes the pass a one-time no-op", () => {
        const store = makeStore({
            "praxam.bookmarks": "[[1,2]]",
            "praxam.storageMigrations": String(STORAGE_MIGRATION_VERSION),
        });
        const out = migrateLocalStorage(store);
        expect(out.ran).toBe(false);
        expect(store.dump()["praxam.bookmarks"]).toBe("[[1,2]]"); // untouched
    });
    it("stamps the version after a run", () => {
        const store = makeStore();
        migrateLocalStorage(store);
        expect(store.dump()["praxam.storageMigrations"]).toBe(String(STORAGE_MIGRATION_VERSION));
    });

    it("a thrown storage access reports a no-run (never throws)", () => {
        const broken = {
            getItem: () => {
                throw new Error("blocked");
            },
            setItem: () => undefined,
            removeItem: () => undefined,
        } as unknown as Pick<Storage, "getItem" | "setItem" | "removeItem">;
        expect(migrateLocalStorage(broken)).toEqual({ran: false, moved: 0, dropped: 0});
    });

    it("every registry row has distinct sources and non-empty notes", () => {
        const froms = new Set(STORAGE_MIGRATIONS.map((m) => m.from));
        expect(froms.size).toBe(STORAGE_MIGRATIONS.length);
        for (const m of STORAGE_MIGRATIONS) {
            expect(m.note.length).toBeGreaterThan(10);
            expect(m.to.startsWith("praxam.")).toBe(true);
        }
    });
});
