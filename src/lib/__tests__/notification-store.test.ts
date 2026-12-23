/**
 * notification-store.test — the persisted notification center's
 * contract, pinned with a stubbed window.localStorage plus the same
 * minimal fake IndexedDB the idb-kv suite uses (the store now lives in
 * IndexedDB through lib/idb-kv; localStorage is only the migration
 * source).
 *
 *  1. KIND INFERENCE — destructive toasts map to "error", run-titled
 *     toasts to "run", batch/scheduled/task titles to "task", the
 *     rest to "info".
 *  2. HYDRATION — the store boots empty with hydrating true, the
 *     async IndexedDB load lands once, subscribers fire when it does,
 *     and mutations that arrive mid-flight replay on top of it.
 *  3. RETENTION — the default keeps the newest 500; the policy prunes
 *     on save, "Keep all" is unbounded, and the choice persists.
 *  4. MIGRATION — the legacy localStorage record merges in once and
 *     its key is removed only after the merge reached IndexedDB.
 *  5. FOCUS SUPPRESSION — a running focus block drops arrivals into
 *     suppressedCount; breaks and a disabled gate let them through.
 *  6. SAFE PARSING — a corrupt record reads as the empty store.
 */
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {stubGlobal, unstubAllGlobals} from "./helpers/runner-compat";
import {ResetIdbKvForTests} from "@/lib/idb-kv";
import {resetFocusTimerState, setFocusTimerState} from "@/lib/focus-state";
import {
    clearNotifications,
    compactRelativeTime,
    DEFAULT_NOTIFICATION_RETENTION,
    getNotificationState,
    getNotificationStateForServer,
    hydrateNotifications,
    markAllNotificationsRead,
    mirrorToastToNotifications,
    NOTIFICATIONS_IDB_KEY,
    NOTIFICATIONS_KEY,
    notificationKindForToast,
    pushNotification,
    resetNotificationStoreForTests,
    SetNotificationFocusGate,
    setNotificationRetention,
    ShouldSuppressNotificationsNow,
    subscribeNotifications,
} from "@/lib/notification-store";

/* ─── A minimal IndexedDB double (the idb-kv test pattern) ──────────── */

/** One async event source — handlers fire on a MICROTASK, like the real task queue. */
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

/** The fake database's one object store — a plain Map shared across this file's tests. */
const fakeKv = new Map<string, string>();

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
    // A MACROTASK so every request microtask (the puts included) drains first.
    setTimeout(() => transaction.oncomplete?.(), 0);
    return transaction;
}

/** The fake database — open() runs the upgrade once, then succeeds with the shared store. */
function makeFakeIndexedDB() {
    let upgraded = fakeOpenCount > 0;
    return {
        open: () => {
            fakeOpenCount += 1;
            const request = new FakeIdbRequest<object>(fakeDatabase);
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

const fakeDatabase = {
    transaction: (_storeNames: string, _mode?: string) => makeFakeTransaction(),
    createObjectStore: (_name: string) => makeFakeObjectStore(),
    objectStoreNames: {contains: (name: string) => name === "kv"},
    close: () => {},
};

let fakeOpenCount = 0;

/* ─── The localStorage stub (the migration source) ─────────────────── */

function makeLocalStorage(): Storage {
    const store = new Map<string, string>();
    return {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => void store.set(k, String(v)),
        removeItem: (k: string) => void store.delete(k),
        clear: () => void store.clear(),
        key: (i: number) => Array.from(store.keys())[i] ?? null,
        get length() {
            return store.size;
        },
    };
}

let storage: Storage;

/** The raw module state reads exactly what the bell's hook renders. */
function readState() {
    return getNotificationState();
}

/** The persisted IndexedDB record, parsed — fails loudly when absent. */
function readRecord(): { items: unknown[]; lastReadAt: number; retention: unknown } {
    return JSON.parse(fakeKv.get(NOTIFICATIONS_IDB_KEY)!);
}

/** Let the fire-and-forget writes settle (the put's microtask + the transaction's macrotask commit). */
async function flushIdbWrites(): Promise<void> {
    await new Promise((resolve) => setTimeout(resolve, 0));
}

beforeEach(() => {
    storage = makeLocalStorage();
    fakeKv.clear();
    fakeOpenCount = 0;
    stubGlobal("window", {localStorage: storage});
    stubGlobal("indexedDB", makeFakeIndexedDB());
    ResetIdbKvForTests();
    resetNotificationStoreForTests();
    resetFocusTimerState();
});

afterEach(() => {
    unstubAllGlobals();
    ResetIdbKvForTests();
    resetFocusTimerState();
});

/* ─── The toast→kind inference (unchanged contract) ────────────────── */

describe("notification-store — the toast→kind inference", () => {
    it("maps variants + titles to the four kinds", () => {
        expect(notificationKindForToast({variant: "destructive", title: "Run failed"})).toBe("error");
        expect(notificationKindForToast({title: "Run complete"})).toBe("run");
        expect(notificationKindForToast({title: "Ran with warnings"})).toBe("run");
        expect(notificationKindForToast({title: "Batch complete"})).toBe("task");
        expect(notificationKindForToast({title: "Scheduled run firing"})).toBe("task");
        expect(notificationKindForToast({title: "Saved"})).toBe("info");
        // A non-string title (JSX node) maps to info and is not mirrored.
        expect(notificationKindForToast({title: 42})).toBe("info");
    });
});

/* ─── Hydration (the async IndexedDB load path) ─────────────────────── */

describe("notification-store — the boot + hydrate contract", () => {
    it("boots empty with hydrating true, then lands and flips the flag", async () => {
        const boot = readState();
        expect(boot.items).toEqual([]);
        expect(boot.hydrating).toBe(true);
        expect(boot.retention).toEqual(DEFAULT_NOTIFICATION_RETENTION);
        expect(boot.suppressedCount).toBe(0);
        await hydrateNotifications();
        const settled = readState();
        expect(settled.hydrating).toBe(false);
        expect(settled.items).toEqual([]);
        expect(fakeKv.has(NOTIFICATIONS_IDB_KEY)).toBe(false); // nothing stored, nothing written.
    });

    it("fires subscribers when the stored state lands", async () => {
        fakeKv.set(NOTIFICATIONS_IDB_KEY, JSON.stringify({items: [{id: "x", kind: "error", title: "Stored error", at: 500}], lastReadAt: 0, retention: {mode: "count", max: 500}}));
        const seen: number[] = [];
        subscribeNotifications(() => seen.push(readState().items.length));
        expect(seen).toEqual([]); // the boot state never announces itself.
        await hydrateNotifications();
        expect(seen).toEqual([1]);
        expect(readState().items[0].title).toBe("Stored error");
    });

    it("the server snapshot is the eternal boot state (a stable reference)", () => {
        const first = getNotificationStateForServer();
        expect(getNotificationStateForServer()).toBe(first);
        expect(first.items).toEqual([]);
        expect(first.hydrating).toBe(true);
    });

    it("replays mutations that arrive while hydration is in flight", async () => {
        fakeKv.set(NOTIFICATIONS_IDB_KEY, JSON.stringify({items: [{id: "stored-1", kind: "run", title: "Stored", at: 100}], lastReadAt: 0, retention: {mode: "count", max: 500}}));
        // A toast BEFORE the load is awaited — captured against the boot
        // state, replayed on top of the landed history, then persisted.
        mirrorToastToNotifications({id: "fresh", title: "Fresh toast"});
        await hydrateNotifications();
        const state = readState();
        expect(state.items.map((i) => i.title)).toEqual(["Fresh toast", "Stored"]);
        expect(readRecord().items).toHaveLength(2);
    });

    it("re-hydrates what it persisted — the history and policy survive a reload", async () => {
        await hydrateNotifications();
        setNotificationRetention({mode: "count", max: 2000});
        mirrorToastToNotifications({id: "1", title: "Saved", description: "d1"});
        await flushIdbWrites();
        // Simulate the reload: un-hydrate and re-read from the store.
        resetNotificationStoreForTests();
        await hydrateNotifications();
        const state = readState();
        expect(state.items.map((i) => i.title)).toEqual(["Saved"]);
        expect(state.items[0].detail).toBe("d1");
        expect(state.retention).toEqual({mode: "count", max: 2000});
    });
});

/* ─── The persisted list + retention policy ────────────────────────── */

describe("notification-store — the IndexedDB list contract", () => {
    it("mirrors emitted toasts newest-first with their details, persisted under the record key", async () => {
        await hydrateNotifications();
        mirrorToastToNotifications({id: "1", title: "Saved", description: "notes.md written"});
        mirrorToastToNotifications({id: "2", variant: "destructive", title: "Run failed", description: "Exit code 1"});
        await flushIdbWrites();
        const state = readState();
        expect(state.items.map((i) => i.title)).toEqual(["Run failed", "Saved"]);
        expect(state.items[0].kind).toBe("error");
        expect(state.items[0].detail).toBe("Exit code 1");
        expect(state.items[1].kind).toBe("info");
        expect(readRecord().items).toHaveLength(2);
        expect(readRecord().retention).toEqual(DEFAULT_NOTIFICATION_RETENTION);
        expect(storage.getItem(NOTIFICATIONS_KEY)).toBe(null); // the legacy key is never (re)written.
    });

    it("prunes per the default policy on save — the newest 500, oldest evicted", async () => {
        await hydrateNotifications();
        for (let i = 1; i <= 505; i++) {
            mirrorToastToNotifications({id: String(i), title: `Toast ${i}`});
        }
        await flushIdbWrites();
        const items = readState().items;
        expect(items).toHaveLength(500);
        expect(items[0].title).toBe("Toast 505");
        expect(items.some((i) => i.title === "Toast 1")).toBe(false);
        expect(items.some((i) => i.title === "Toast 6")).toBe(true);
        expect(readRecord().items).toHaveLength(500);
    });

    it("setNotificationRetention prunes immediately and persists the policy", async () => {
        await hydrateNotifications();
        for (let i = 1; i <= 10; i++) {
            mirrorToastToNotifications({id: String(i), title: `Toast ${i}`});
        }
        setNotificationRetention({mode: "count", max: 3});
        await flushIdbWrites();
        const state = readState();
        expect(state.items.map((i) => i.title)).toEqual(["Toast 10", "Toast 9", "Toast 8"]);
        expect(readRecord().items).toHaveLength(3);
        expect(readRecord().retention).toEqual({mode: "count", max: 3});
    });

    it('"Keep all" lifts the cap — a big history persists unbounded', async () => {
        await hydrateNotifications();
        setNotificationRetention({mode: "all", max: 0});
        for (let i = 1; i <= 600; i++) {
            mirrorToastToNotifications({id: String(i), title: `Toast ${i}`});
        }
        await flushIdbWrites();
        expect(readState().items).toHaveLength(600);
        expect(readRecord().items).toHaveLength(600);
    });

    it("marks everything read and clears the list", async () => {
        await hydrateNotifications();
        mirrorToastToNotifications({id: "1", title: "Saved"});
        mirrorToastToNotifications({id: "2", title: "Run complete"});
        let state = readState();
        expect(state.items.filter((i) => i.at > state.lastReadAt)).toHaveLength(2);
        markAllNotificationsRead();
        state = readState();
        expect(state.items.filter((i) => i.at > state.lastReadAt)).toHaveLength(0);
        clearNotifications();
        await flushIdbWrites();
        state = readState();
        expect(state.items).toEqual([]);
        expect(readRecord().items).toEqual([]);
    });
});

/* ─── The legacy localStorage migration ────────────────────────────── */

describe("notification-store — the localStorage migration", () => {
    it("migrates the legacy items once — merges, persists, removes the old key", async () => {
        storage.setItem(NOTIFICATIONS_KEY, JSON.stringify({items: [{id: "old-1", kind: "error", title: "Old error", at: 100}], lastReadAt: 50}));
        await hydrateNotifications();
        const state = readState();
        expect(state.items.map((i) => i.title)).toEqual(["Old error"]);
        expect(state.lastReadAt).toBe(50);
        expect(storage.getItem(NOTIFICATIONS_KEY)).toBe(null); // removed after the merge.
        expect(readRecord().items).toHaveLength(1);
        // The second hydrate finds nothing left to migrate — the record carries it.
        resetNotificationStoreForTests();
        await hydrateNotifications();
        expect(readState().items.map((i) => i.title)).toEqual(["Old error"]);
    });

    it("merges the legacy + IndexedDB histories newest-first without duplicates", async () => {
        fakeKv.set(NOTIFICATIONS_IDB_KEY, JSON.stringify({items: [{id: "new-1", kind: "run", title: "From IDB", at: 900}], lastReadAt: 0, retention: {mode: "count", max: 500}}));
        storage.setItem(NOTIFICATIONS_KEY, JSON.stringify({items: [{id: "old-1", kind: "error", title: "From localStorage", at: 100}, {id: "new-1", kind: "info", title: "Duplicate id", at: 100}], lastReadAt: 0}));
        await hydrateNotifications();
        const items = readState().items;
        expect(items.map((i) => i.title)).toEqual(["From IDB", "From localStorage"]);
    });

    it("keeps the legacy key when indexedDB is unusable — nothing is lost", async () => {
        stubGlobal("indexedDB", undefined);
        ResetIdbKvForTests();
        storage.setItem(NOTIFICATIONS_KEY, JSON.stringify({items: [{id: "old-1", kind: "error", title: "Old error", at: 100}], lastReadAt: 0}));
        await hydrateNotifications();
        // The in-session store still hydrates the legacy items.
        expect(readState().items.map((i) => i.title)).toEqual(["Old error"]);
        // But the key survives — the merge never reached IndexedDB.
        expect(storage.getItem(NOTIFICATIONS_KEY)).not.toBe(null);
        expect(fakeKv.has(NOTIFICATIONS_IDB_KEY)).toBe(false);
    });
});

/* ─── Focus-block suppression (the Pomodoro integration) ──────────── */

describe("notification-store — focus-block suppression", () => {
    it("drops arrivals while a focus block runs, counting them instead of losing them", async () => {
        await hydrateNotifications();
        setFocusTimerState({mode: "running", phase: "focus", remainingMs: 25 * 60_000});
        expect(ShouldSuppressNotificationsNow()).toBe(true);
        expect(pushNotification({id: "s1", kind: "error", title: "Suppressed error"})).toBeNull();
        mirrorToastToNotifications({id: "s2", title: "Suppressed toast"});
        let state = readState();
        expect(state.items).toEqual([]);
        expect(state.suppressedCount).toBe(2);
        // The drops never reached the record.
        expect(fakeKv.has(NOTIFICATIONS_IDB_KEY)).toBe(false);
        // A break lets everything through again — the counter stands.
        setFocusTimerState({mode: "running", phase: "short", remainingMs: 5 * 60_000});
        expect(ShouldSuppressNotificationsNow()).toBe(false);
        mirrorToastToNotifications({id: "s3", title: "Break toast"});
        state = readState();
        expect(state.items.map((i) => i.title)).toEqual(["Break toast"]);
        expect(state.suppressedCount).toBe(2);
    });

    it("a paused timer suppresses nothing; the gate's master switch lets everything through", async () => {
        await hydrateNotifications();
        setFocusTimerState({mode: "paused", phase: "focus", remainingMs: 1000});
        expect(ShouldSuppressNotificationsNow()).toBe(false);
        setFocusTimerState({mode: "running", phase: "focus", remainingMs: 1000});
        SetNotificationFocusGate({enabled: false});
        expect(ShouldSuppressNotificationsNow()).toBe(false);
        expect(pushNotification({id: "g1", kind: "info", title: "Gate off"})).not.toBeNull();
        expect(readState().items).toHaveLength(1);
        // Restoring the gate re-arms suppression.
        SetNotificationFocusGate({enabled: true});
        expect(ShouldSuppressNotificationsNow()).toBe(true);
    });

    it("an idle timer suppresses nothing", async () => {
        await hydrateNotifications();
        expect(ShouldSuppressNotificationsNow()).toBe(false);
        mirrorToastToNotifications({id: "i1", title: "Idle toast"});
        expect(readState().items).toHaveLength(1);
        expect(readState().suppressedCount).toBe(0);
    });

    it("suppressed arrivals replay after hydration too (a toast during the load window)", async () => {
        setFocusTimerState({mode: "running", phase: "focus", remainingMs: 1000});
        mirrorToastToNotifications({id: "during-load", title: "During load"});
        await hydrateNotifications();
        const state = readState();
        expect(state.items).toEqual([]);
        expect(state.suppressedCount).toBe(1);
    });

    it("clearNotifications resets the suppressed counter", async () => {
        await hydrateNotifications();
        setFocusTimerState({mode: "running", phase: "focus", remainingMs: 1000});
        mirrorToastToNotifications({id: "x", title: "Hidden"});
        expect(readState().suppressedCount).toBe(1);
        clearNotifications();
        expect(readState().suppressedCount).toBe(0);
    });
});

/* ─── Safe parsing + the compact timestamps ────────────────────────── */

describe("notification-store — safe parsing and timestamps", () => {
    it("reads a corrupt IndexedDB record as the empty store", async () => {
        fakeKv.set(NOTIFICATIONS_IDB_KEY, "not json");
        await hydrateNotifications();
        expect(readState().items).toEqual([]);
    });

    it("drops malformed rows on load and defaults a broken retention policy", async () => {
        fakeKv.set(
            NOTIFICATIONS_IDB_KEY,
            JSON.stringify({items: [{id: "a", kind: "run", title: "ok", at: 123}, {id: "b", title: "no at"}], lastReadAt: 0, retention: {mode: "weird"}})
        );
        await hydrateNotifications();
        const state = readState();
        expect(state.items.map((i) => i.title)).toEqual(["ok"]);
        expect(state.retention).toEqual(DEFAULT_NOTIFICATION_RETENTION);
    });

    it("renders just now / m / h / d", () => {
        const now = 1_000_000_000_000;
        expect(compactRelativeTime(now - 30_000, now)).toBe("just now");
        expect(compactRelativeTime(now - 2 * 60_000, now)).toBe("2 m ago");
        expect(compactRelativeTime(now - 3 * 3_600_000, now)).toBe("3 h ago");
        expect(compactRelativeTime(now - 5 * 86_400_000, now)).toBe("5 d ago");
    });
});
