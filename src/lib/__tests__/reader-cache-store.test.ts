import {describe, expect, it} from "vitest";
import {LoadPersistedReaderCache, PersistReaderCache, PlanReaderCacheLookup, PruneReaderCache, READER_CACHE_MAX_ENTRIES, READER_CACHE_MAX_TOTAL_CHARS, READER_CACHE_TTL_MS, type ReaderCacheRecord} from "@/lib/reader-cache-store";

/**
 * reader-cache-store — the persistent mirror of the reader-view client
 * cache ("reader cache is per-session memory"). The contract:
 *
 * — TTL: 10 minutes, then the entry is gone;
 * — at most 6 entries, newest first;
 * — the persisted-HTML budget trims oldest-first and skips entries
 *   that do not fit;
 * — a corrupt/missing/foreign payload loads as empty, never throws;
 * — a blocked or quota-exceeded storage never throws on persist;
 * — the optional etag field (the server's strong ETag) round-trips
 *   through persist/load, survives pruning and stays OPTIONAL — old
 *   records without one load unchanged (and revalidate as plain
 *   fetches via the lookup planner);
 * — the lookup planner (the client fetch site's pure decision):
 *   "hit" inside the TTL window, "revalidate" past it when an etag
 *   exists, "miss" otherwise.
 */
class MemoryStorage {
    private readonly map = new Map<string, string>();
    public getItem(key: string): string | null {
        return this.map.has(key) ? (this.map.get(key) as string) : null;
    }
    public setItem(key: string, value: string): void {
        this.map.set(key, value);
    }
}

class ThrowingStorage {
    public getItem(): string | null {
        return null;
    }
    public setItem(): void {
        throw new Error("quota exceeded");
    }
}

function record(url: string, at: number, html: string, title = url, etag?: string): ReaderCacheRecord {
    return {url, at, title, finalUrl: url, jsShell: false, html, etag};
}

describe("reader-cache-store pruning", () => {
    it("drops expired entries by the 10-minute TTL", () => {
        const now = 1_000_000;
        const live = record("https://a.example/", now - 60_000, "<p>a</p>");
        const expired = record("https://b.example/", now - READER_CACHE_TTL_MS - 1, "<p>b</p>");
        const kept = PruneReaderCache([expired, live], now);
        expect(kept.map((r) => r.url)).toEqual(["https://a.example/"]);
    });

    it("keeps at most the 6 newest entries", () => {
        const now = Date.now();
        const entries = Array.from({length: 10}, (_v, i) => record(`https://r${i}.example/`, now - i * 1000, `<p>${i}</p>`));
        const kept = PruneReaderCache(entries, now);
        expect(kept.length).toBe(READER_CACHE_MAX_ENTRIES);
        // Newest first.
        expect(kept.map((r) => r.url)).toEqual(["https://r0.example/", "https://r1.example/", "https://r2.example/", "https://r3.example/", "https://r4.example/", "https://r5.example/"]);
    });

    it("trims oldest-first against the total-HTML budget and skips entries that do not fit", () => {
        const now = Date.now();
        const big = "x".repeat(Math.ceil(READER_CACHE_MAX_TOTAL_CHARS * 0.7));
        const entries = [record("https://big1.example/", now - 1000, big), record("https://big2.example/", now - 2000, big), record("https://small.example/", now - 3000, "<p>small</p>")];
        const kept = PruneReaderCache(entries, now);
        // The newest big entry fits; the second big does not (budget) but
        // the small one still does — over-budget entries are SKIPPED, not
        // fatal to the rest.
        expect(kept.map((r) => r.url)).toEqual(["https://big1.example/", "https://small.example/"]);
    });
});

describe("reader-cache-store persistence", () => {
    it("persists and loads back a bounded roundtrip", () => {
        const store = new MemoryStorage();
        const now = Date.now();
        PersistReaderCache([record("https://a.example/", now, "<p>a</p>", "A"), record("https://b.example/", now, "<p>b</p>", "B")], store);
        const loaded = LoadPersistedReaderCache(store);
        expect(loaded.map((r) => r.url)).toEqual(["https://a.example/", "https://b.example/"]);
        expect(loaded[0]?.html).toBe("<p>a</p>");
        expect(loaded[0]?.title).toBe("A");
        expect(loaded[0]?.finalUrl).toBe("https://a.example/");
    });

    it("never throws on a quota-exceeded storage (degrades to per-session)", () => {
        expect(() => PersistReaderCache([record("https://a.example/", Date.now(), "<p>a</p>")], new ThrowingStorage())).not.toThrow();
    });

    it("loads a missing payload as empty", () => {
        expect(LoadPersistedReaderCache(new MemoryStorage())).toEqual([]);
    });

    it("loads a corrupt payload as empty, never throws", () => {
        const store = new MemoryStorage();
        store.setItem("praxam.readerCache.v1", "{not json");
        expect(LoadPersistedReaderCache(store)).toEqual([]);
        store.setItem("praxam.readerCache.v1", "42");
        expect(LoadPersistedReaderCache(store)).toEqual([]);
    });

    it("validates every entry's shape (foreign fields and bad types are dropped)", () => {
        const store = new MemoryStorage();
        const now = Date.now();
        // A hand-built payload: one good entry, one url-less, one
        // html-less, one with a non-numeric timestamp.
        store.setItem("praxam.readerCache.v1", JSON.stringify([
            {url: "https://ok.example/", at: now, html: "<p>ok</p>", title: "OK", finalUrl: "https://ok.example/", jsShell: false},
            {at: now, html: "<p>no url</p>"},
            {url: "https://no-html.example/", at: now},
            {url: "https://bad-time.example/", at: "yesterday", html: "<p>bad time</p>"},
        ]));
        const loaded = LoadPersistedReaderCache(store);
        expect(loaded.map((r) => r.url)).toEqual(["https://ok.example/"]);
        // Defaults: a missing title falls back to the url; a missing
        // finalUrl falls back to the url; jsShell only survives as true.
        const store2 = new MemoryStorage();
        store2.setItem("praxam.readerCache.v1", JSON.stringify([{url: "https://bare.example/", at: Date.now(), html: "<p>bare</p>"}]));
        const bare = LoadPersistedReaderCache(store2)[0];
        expect(bare.title).toBe("https://bare.example/");
        expect(bare.finalUrl).toBe("https://bare.example/");
        expect(bare.jsShell).toBeUndefined();
    });

    it("prunes on load too — an expired persisted entry does not hydrate", () => {
        const store = new MemoryStorage();
        const stale = Date.now() - READER_CACHE_TTL_MS - 5000;
        store.setItem("praxam.readerCache.v1", JSON.stringify([record("https://old.example/", stale, "<p>old</p>")]));
        expect(LoadPersistedReaderCache(store)).toEqual([]);
    });
});

describe("reader-cache-store ETag revalidation fields", () => {
    it("round-trips an etag through persist/load", () => {
        const store = new MemoryStorage();
        const now = Date.now();
        PersistReaderCache([
            record("https://a.example/", now, "<p>a</p>", "A", "\"a1b2c3d4\""),
            record("https://b.example/", now, "<p>b</p>"),
        ], store);
        const loaded = LoadPersistedReaderCache(store);
        expect(loaded[0]?.etag).toBe("\"a1b2c3d4\"");
        // An entry stored without one keeps it undefined (optional field).
        expect(loaded[1]?.etag).toBeUndefined();
    });

    it("loads OLD records persisted before the etag field existed", () => {
        const store = new MemoryStorage();
        const now = Date.now();
        // The exact pre-upgrade shape — no etag key anywhere.
        store.setItem("praxam.readerCache.v1", JSON.stringify([
            {url: "https://legacy.example/", at: now, title: "Legacy", finalUrl: "https://legacy.example/", jsShell: false, html: "<p>legacy</p>"},
        ]));
        const loaded = LoadPersistedReaderCache(store);
        expect(loaded.map((r) => r.url)).toEqual(["https://legacy.example/"]);
        expect(loaded[0]?.etag).toBeUndefined();
    });

    it("drops a non-string etag on load (shape validation, like every other field)", () => {
        const store = new MemoryStorage();
        store.setItem("praxam.readerCache.v1", JSON.stringify([
            {url: "https://bad.example/", at: Date.now(), html: "<p>bad</p>", etag: 42},
        ]));
        const loaded = LoadPersistedReaderCache(store);
        expect(loaded[0]?.etag).toBeUndefined();
    });

    it("prune carries the etag through with the record", () => {
        const now = Date.now();
        const kept = PruneReaderCache([
            record("https://expired.example/", now - READER_CACHE_TTL_MS - 1, "<p>old</p>", "Old", "\"expired-tag\""),
            record("https://live.example/", now - 1000, "<p>live</p>", "Live", "\"live-tag\""),
        ], now);
        expect(kept.map((r) => r.url)).toEqual(["https://live.example/"]);
        expect(kept[0]?.etag).toBe("\"live-tag\"");
        // The persisted round-trip preserves it through the rebuild too.
        const store = new MemoryStorage();
        PersistReaderCache(kept, store);
        expect(LoadPersistedReaderCache(store)[0]?.etag).toBe("\"live-tag\"");
    });
});

describe("reader-cache-store revalidation planner (PlanReaderCacheLookup)", () => {
    it("serves a fresh entry as a hit (zero network)", () => {
        const now = 1_000_000;
        expect(PlanReaderCacheLookup({at: now - 1}, now)).toEqual({plan: "hit"});
        // The last instant inside the window still hits.
        expect(PlanReaderCacheLookup({at: now - READER_CACHE_TTL_MS + 1}, now)).toEqual({plan: "hit"});
    });

    it("revalidates an entry past its TTL that carries an etag", () => {
        const now = 1_000_000;
        expect(PlanReaderCacheLookup({at: now - READER_CACHE_TTL_MS, etag: "\"tag\""}, now)).toEqual({plan: "revalidate", etag: "\"tag\""});
        expect(PlanReaderCacheLookup({at: now - READER_CACHE_TTL_MS - 5000, etag: "\"tag\""}, now)).toEqual({plan: "revalidate", etag: "\"tag\""});
    });

    it("misses an expired entry without an etag (a plain refetch — the old behavior)", () => {
        const now = 1_000_000;
        expect(PlanReaderCacheLookup({at: now - READER_CACHE_TTL_MS}, now)).toEqual({plan: "miss"});
        // An empty-string etag is treated as absent (never send a bogus tag).
        expect(PlanReaderCacheLookup({at: now - READER_CACHE_TTL_MS, etag: ""}, now)).toEqual({plan: "miss"});
    });

    it("misses when nothing is cached at all", () => {
        expect(PlanReaderCacheLookup(undefined, Date.now())).toEqual({plan: "miss"});
    });
});
