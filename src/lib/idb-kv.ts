/**
 * idb-kv.ts — a minimal TOTAL (never-throws) key-value store on top of
 * IndexedDB.
 *
 * Why: sessionStorage — the mirror Praxam's other persistence uses — is
 * scoped to ONE tab and capped around ~5 MB shared, so a reload in a
 * NEW tab, a browser restart with "continue where you left off", or a
 * quota eviction finds nothing. IndexedDB survives all of those with
 * orders of magnitude more room; this module hands the mirrors that
 * need the longer lifetime (the per-file undo timeline in
 * components/file-viewer.tsx) three async primitives with a Storage
 * flavor:
 *
 *   IdbGet(key) → string | null      IdbSet(key, value) → void
 *   IdbDelete(key) → void
 *
 * Design in one breath:
 *   ▸ ONE database ("praxam-kv") with ONE object store ("kv") whose
 *     records are addressed by the KEY ARGUMENT (no keyPath — the
 *     values are opaque strings, exactly like a Storage entry);
 *   ▸ the open promise is CACHED so repeated calls never reopen — but
 *     only a SUCCESSFUL open is cached: a failure resolves null and
 *     uncaches itself, so a transiently blocked database retries on
 *     the next call instead of wedging the mirror for the whole
 *     session (a missing indexedDB resolves null cheaply every time);
 *   ▸ every entry point is TOTAL: an unavailable, throwing or blocked
 *     indexedDB (Safari private mode, storage disabled, locked-down
 *     webviews) degrades to "no value" (IdbGet → null) and silent
 *     no-ops (IdbSet / IdbDelete) — callers treat IndexedDB purely as
 *     a best-effort bonus on top of their in-memory / sessionStorage
 *     paths, never as a load-bearing dependency;
 *   ▸ the factory is read from globalThis.indexedDB at CALL time (not
 *     import time), so SSR, test environments and embedded webviews
 *     all observe the truth of the current realm; IdbAvailable() is
 *     the synchronous feature check for callers that want to skip
 *     entirely.
 */

/** The single database every Praxam client-side mirror lives in. */
const IDB_KV_DB_NAME = "praxam-kv";
/** Bump when the store's shape changes (never has, never did). */
const IDB_KV_DB_VERSION = 1;
/** The one object store — values addressed by the key argument. */
const IDB_KV_STORE_NAME = "kv";

/** The structural slice of an IDBRequest the store touches — minimal
 * on purpose so a test double only implements these members. */
interface IdbKvRequest<T> {
    onsuccess: (() => void) | null;
    onerror: (() => void) | null;
    onupgradeneeded?: (() => void) | null;
    result: T;
}

/** The structural slice of an IDBObjectStore the store touches. */
interface IdbKvObjectStore {
    get(key: string): IdbKvRequest<string | undefined>;
    put(value: string, key: string): IdbKvRequest<unknown>;
    delete(key: string): IdbKvRequest<unknown>;
}

/** The structural slice of an IDBTransaction the store touches. */
interface IdbKvTransaction {
    objectStore(name: string): IdbKvObjectStore;
    oncomplete: (() => void) | null;
    onerror: (() => void) | null;
    onabort: (() => void) | null;
}

/** The structural slice of an IDBDatabase the store touches. */
interface IdbKvDatabase {
    transaction(storeNames: string, mode?: string): IdbKvTransaction;
    createObjectStore(name: string): IdbKvObjectStore;
    objectStoreNames: {contains(name: string): boolean};
    close(): void;
}

/** The structural slice of an IDBFactory the store touches. */
interface IdbKvFactory {
    open(name: string, version?: number): IdbKvRequest<IdbKvDatabase>;
}

/** Read the current realm's indexedDB — never throws (SSR and node
 * test environments simply have none; locked-down modes can even throw
 * on the property read itself). */
function idbFactory(): IdbKvFactory | undefined {
    try {
        const factory = (globalThis as {indexedDB?: unknown}).indexedDB;
        return typeof factory === "object" && factory !== null ? (factory as IdbKvFactory) : undefined;
    } catch {
        return undefined;
    }
}

/** The synchronous feature check — callers that want to skip IndexedDB
 * entirely (no promise, no database) test this first. */
export function IdbAvailable(): boolean {
    return idbFactory() !== undefined;
}

/** The cached open — null until the first call; a FAILED open resets
 * itself inside its own settlement (see OpenDb). */
let openDbPromise: Promise<IdbKvDatabase | null> | null = null;

/** Open (creating on first run) the praxam-kv database — resolves null
 * on ANY failure and never rejects. */
function OpenDbOnce(): Promise<IdbKvDatabase | null> {
    return new Promise((resolve) => {
        const factory = idbFactory();
        if (!factory) return resolve(null);
        try {
            const request = factory.open(IDB_KV_DB_NAME, IDB_KV_DB_VERSION);
            request.onupgradeneeded = () => {
                // First open (or a version bump) creates the one store.
                const db = request.result;
                if (!db.objectStoreNames.contains(IDB_KV_STORE_NAME)) db.createObjectStore(IDB_KV_STORE_NAME);
            };
            request.onsuccess = () => resolve(request.result ?? null);
            request.onerror = () => resolve(null);
        } catch {
            resolve(null);
        }
    });
}

/** The shared open — cached so repeated calls never reopen. Only a
 * SUCCESSFUL open stays cached: a failure resolved null, so the next
 * call retries (a permanently missing indexedDB just resolves null
 * cheaply each time — no IDB machinery is ever touched). */
function OpenDb(): Promise<IdbKvDatabase | null> {
    if (!openDbPromise) {
        openDbPromise = OpenDbOnce();
        void openDbPromise.then((db) => {
            if (!db) openDbPromise = null;
        });
    }
    return openDbPromise;
}

/** Read one string — null when the key is absent OR anything failed. */
export async function IdbGet(key: string): Promise<string | null> {
    try {
        const db = await OpenDb();
        if (!db) return null;
        return await new Promise<string | null>((resolve) => {
            try {
                const tx = db.transaction(IDB_KV_STORE_NAME, "readonly");
                const request = tx.objectStore(IDB_KV_STORE_NAME).get(key);
                request.onsuccess = () => resolve(typeof request.result === "string" ? request.result : null);
                request.onerror = () => resolve(null);
                tx.onerror = () => resolve(null);
                tx.onabort = () => resolve(null);
            } catch {
                resolve(null);
            }
        });
    } catch {
        return null;
    }
}

/** Write one string — resolves (never rejects) even when nothing was
 * stored: a blocked quota is a silent no-op, exactly like the caller's
 * best-effort contract. */
export async function IdbSet(key: string, value: string): Promise<void> {
    try {
        const db = await OpenDb();
        if (!db) return;
        await new Promise<void>((resolve) => {
            try {
                const tx = db.transaction(IDB_KV_STORE_NAME, "readwrite");
                tx.objectStore(IDB_KV_STORE_NAME).put(value, key);
                tx.oncomplete = () => resolve();
                tx.onerror = () => resolve();
                tx.onabort = () => resolve();
            } catch {
                resolve();
            }
        });
    } catch {
        /* never rejects — the mirror is best-effort */
    }
}

/** Remove one key — same silent no-op contract as IdbSet. */
export async function IdbDelete(key: string): Promise<void> {
    try {
        const db = await OpenDb();
        if (!db) return;
        await new Promise<void>((resolve) => {
            try {
                const tx = db.transaction(IDB_KV_STORE_NAME, "readwrite");
                tx.objectStore(IDB_KV_STORE_NAME).delete(key);
                tx.oncomplete = () => resolve();
                tx.onerror = () => resolve();
                tx.onabort = () => resolve();
            } catch {
                resolve();
            }
        });
    } catch {
        /* never rejects — the mirror is best-effort */
    }
}

/** TEST HOOK — drop the cached open so a freshly stubbed
 * globalThis.indexedDB takes effect on the next call (the store's own
 * test suite installs a minimal fake factory per test, exactly the
 * runner-compat pattern the other storage tests use). Production code
 * never needs this: the one real database per realm is precisely what
 * the cache is FOR. */
export function ResetIdbKvForTests(): void {
    openDbPromise = null;
}
