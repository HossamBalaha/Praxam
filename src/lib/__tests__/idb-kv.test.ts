/**
 * idb-kv — the TOTAL (never-throws) IndexedDB key-value mirror. The
 * covered contract:
 *
 * — GRACEFUL DEGRADATION (the load-bearing half): with indexedDB
 *   undefined (SSR, node, disabled storage) IdbGet resolves null and
 *   IdbSet / IdbDelete resolve without ever rejecting; a factory whose
 *   open() throws or errors (Safari private mode, a blocked database)
 *   degrades exactly the same way — no throw, no unhandled rejection;
 * — a factory that comes BACK after a failed open is honored (a failed
 *   open never wedges the store for the session);
 * — with a factory present — the node vitest environment has no
 *   indexedDB, so a minimal fake is installed per test via the
 *   runner-compat stubGlobal (the same pattern the storage tests use)
 *   and the cached open is reset with ResetIdbKvForTests — get/set/
 *   delete round-trip, keys are isolated, deletes remove;
 * — the open is CACHED: many operations open the database once;
 * — IdbAvailable() mirrors the factory's presence synchronously.
 */
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {stubGlobal, unstubAllGlobals} from "./helpers/runner-compat";
import {IdbAvailable, IdbDelete, IdbGet, IdbSet, ResetIdbKvForTests} from "@/lib/idb-kv";

/* ─── A minimal IndexedDB double ────────────────────────────────────── */

/** One async event source — the handler slots are assigned
 * synchronously right after creation, and the events fire on a
 * MICROTASK, exactly like the real API's task-queue semantics. */
class FakeIdbRequest<T> {
    public onsuccess: (() => void) | null = null;
    public onerror: (() => void) | null = null;
    public onupgradeneeded: (() => void) | null = null;
    public constructor(public result: T) {}
    public succeed(): void {
        queueMicrotask(() => this.onsuccess?.());
    }
    public fail(): void {
        queueMicrotask(() => this.onerror?.());
    }
}

/** The fake database's one "object store" — a plain Map (module scope:
 * like the real praxam-kv, the data survives close/reopen within this
 * test file, which is what makes reopen tests honest). */
const fakeKv = new Map<string, string>();

/** Counted opens — pins the open-CACHING contract. */
let fakeOpenCount = 0;

function makeFakeObjectStore() {
    return {
        get: (key: string) => {
            const request = new FakeIdbRequest<string | undefined>(fakeKv.get(key));
            request.succeed();
            return request;
        },
        put: (value: string, key: string) => {
            const request = new FakeIdbRequest<unknown>(undefined);
            queueMicrotask(() => {
                fakeKv.set(key, value);
                request.onsuccess?.();
            });
            return request;
        },
        delete: (key: string) => {
            const request = new FakeIdbRequest<unknown>(undefined);
            queueMicrotask(() => {
                fakeKv.delete(key);
                request.onsuccess?.();
            });
            return request;
        },
    };
}

function makeFakeTransaction() {
    const transaction = {
        objectStore: () => makeFakeObjectStore(),
        oncomplete: null as (() => void) | null,
        onerror: null as (() => void) | null,
        onabort: null as (() => void) | null,
    };
    // A MACROTASK, so every request microtask (including the puts) has
    // drained before the transaction commits — the real ordering.
    setTimeout(() => transaction.oncomplete?.(), 0);
    return transaction;
}

/** The fake database — open() runs the upgrade exactly once (creating
 * the store), then succeeds with the shared database. */
const fakeDatabase = {
    transaction: (_storeNames: string, _mode?: string) => makeFakeTransaction(),
    createObjectStore: (_name: string) => makeFakeObjectStore(),
    objectStoreNames: {contains: (name: string) => name === "kv"},
    close: () => {},
};

/** The fake indexedDB factory. */
function makeFakeIndexedDB() {
    let upgraded = fakeOpenCount > 0;
    return {
        open: () => {
            fakeOpenCount += 1;
            const request = new FakeIdbRequest<typeof fakeDatabase>(fakeDatabase);
            queueMicrotask(() => {
                if (!upgraded) {
                    upgraded = true;
                    request.onupgradeneeded?.();
                }
                request.onsuccess?.();
            });
            return request;
        },
    };
}

/* ─── Fixture install/teardown ──────────────────────────────────────── */

beforeEach(() => {
    fakeKv.clear();
    fakeOpenCount = 0;
    ResetIdbKvForTests();
});

afterEach(() => {
    unstubAllGlobals();
    ResetIdbKvForTests();
});

/** Install the fake factory as the realm's indexedDB. */
function installFakeIndexedDB(): void {
    stubGlobal("indexedDB", makeFakeIndexedDB());
}

/** Explicitly kill the global (the node environment has none anyway —
 * this keeps the degradation tests honest in any environment). */
function installNoIndexedDB(): void {
    stubGlobal("indexedDB", undefined);
}

/* ─── Graceful degradation ───────────────────────────────────────────── */

describe("idb-kv graceful degradation (no usable IndexedDB)", () => {
    it("IdbAvailable() reports false when indexedDB is undefined", () => {
        installNoIndexedDB();
        expect(IdbAvailable()).toBe(false);
    });

    it("IdbGet resolves null when indexedDB is undefined", async () => {
        installNoIndexedDB();
        await expect(IdbGet("praxam.undo-file.a.b")).resolves.toBeNull();
    });

    it("IdbSet and IdbDelete resolve without throwing when indexedDB is undefined", async () => {
        installNoIndexedDB();
        await expect(IdbSet("praxam.undo-file.a.b", "{}")).resolves.toBeUndefined();
        await expect(IdbDelete("praxam.undo-file.a.b")).resolves.toBeUndefined();
    });

    it("an open() that THROWS (locked-down mode) degrades the same way", async () => {
        installNoIndexedDB();
        stubGlobal("indexedDB", {
            open: () => {
                throw new Error("SecurityError: the user denied access");
            },
        });
        expect(IdbAvailable()).toBe(true); // present but unusable — the callers' total paths carry it
        await expect(IdbGet("k")).resolves.toBeNull();
        await expect(IdbSet("k", "v")).resolves.toBeUndefined();
        await expect(IdbDelete("k")).resolves.toBeUndefined();
    });

    it("an open() that ERRORS (blocked database / private mode) resolves null, never rejects", async () => {
        installNoIndexedDB();
        stubGlobal("indexedDB", {
            open: () => {
                const request = new FakeIdbRequest<null>(null);
                request.fail();
                return request;
            },
        });
        await expect(IdbGet("k")).resolves.toBeNull();
        await expect(IdbSet("k", "v")).resolves.toBeUndefined();
        await expect(IdbDelete("k")).resolves.toBeUndefined();
    });

    it("a factory that comes back after a failed open is honored (failures never wedge the store)", async () => {
        installNoIndexedDB();
        stubGlobal("indexedDB", {
            open: () => {
                const request = new FakeIdbRequest<null>(null);
                request.fail();
                return request;
            },
        });
        await expect(IdbGet("k")).resolves.toBeNull();
        // The failed open uncached itself — the working factory takes
        // effect on the very next call, no ResetIdbKvForTests needed.
        stubGlobal("indexedDB", makeFakeIndexedDB());
        await IdbSet("k", "recovered");
        await expect(IdbGet("k")).resolves.toBe("recovered");
    });
});

/* ─── The working store (injected factory) ───────────────────────────── */

describe("idb-kv round-trip on an injected factory", () => {
    it("IdbAvailable() reports true when a factory is present", () => {
        installFakeIndexedDB();
        expect(IdbAvailable()).toBe(true);
    });

    it("get returns null for a key that was never set", async () => {
        installFakeIndexedDB();
        await expect(IdbGet("missing")).resolves.toBeNull();
    });

    it("set then get round-trips the exact string", async () => {
        installFakeIndexedDB();
        const payload = JSON.stringify({code: "print('hi')\n", timeline: {undo: [{seq: 1}], redo: []}});
        await IdbSet("praxam.undo-file.docs.readme", payload);
        await expect(IdbGet("praxam.undo-file.docs.readme")).resolves.toBe(payload);
    });

    it("keys are isolated — one key's write never bleeds into another", async () => {
        installFakeIndexedDB();
        await IdbSet("praxam.undo-file.docs.readme", "A");
        await IdbSet("praxam.undo-file.docs.notes", "B");
        await expect(IdbGet("praxam.undo-file.docs.readme")).resolves.toBe("A");
        await expect(IdbGet("praxam.undo-file.docs.notes")).resolves.toBe("B");
        await expect(IdbGet("praxam.undo-file.docs.other")).resolves.toBeNull();
    });

    it("set overwrites the previous value for the same key", async () => {
        installFakeIndexedDB();
        await IdbSet("k", "first");
        await IdbSet("k", "second");
        await expect(IdbGet("k")).resolves.toBe("second");
    });

    it("delete removes exactly its key", async () => {
        installFakeIndexedDB();
        await IdbSet("gone", "x");
        await IdbSet("kept", "y");
        await IdbDelete("gone");
        await expect(IdbGet("gone")).resolves.toBeNull();
        await expect(IdbGet("kept")).resolves.toBe("y");
    });

    it("caches the open — many operations open the database once", async () => {
        installFakeIndexedDB();
        await IdbSet("a", "1");
        await IdbSet("b", "2");
        await expect(IdbGet("a")).resolves.toBe("1");
        await IdbDelete("a");
        await expect(IdbGet("b")).resolves.toBe("2");
        expect(fakeOpenCount).toBe(1);
    });
});
