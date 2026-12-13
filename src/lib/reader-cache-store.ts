/**
 * reader-cache-store.ts — the persistent half of the reader-view client
 * cache ("reader cache is per-session memory": every reload threw the
 * snapshots away and re-fetched every destination).
 *
 * The in-memory Map (newest 6, 10-minute TTL) stays the source of
 * truth inside a session; this module mirrors it into localStorage
 * under praxam.readerCache.v1 so a RELOAD keeps serving the newest
 * snapshots until their TTL lapses — same entries, same 10-minute
 * honesty, zero network on repeat opens.
 *
 * Bounds: localStorage is a small shared pool (~5 MB, already used by
 * settings/history/undo), so the persisted mirror carries at most
 * READER_CACHE_MAX_ENTRIES entries and at most
 * READER_CACHE_MAX_TOTAL_CHARS characters of snapshot HTML — a
 * 2 MB snapshot simply does not persist (a re-fetch on the next open
 * is the honest cheaper answer), and the budget trims oldest-first.
 * Every operation is total: a blocked/quota-exceeded storage never
 * throws (the cache degrades to per-session, exactly the old
 * behavior).
 */

/** The persisted key — version-stamped like every praxam.* payload. */
export const READER_CACHE_STORAGE_KEY = "praxam.readerCache.v1";

/** Snapshot lifetime — identical to the in-memory cache. */
export const READER_CACHE_TTL_MS = 600_000;

/** At most as many entries as the in-memory cache holds. */
export const READER_CACHE_MAX_ENTRIES = 6;

/** The persisted-HTML budget (characters — UTF-16 code units). */
export const READER_CACHE_MAX_TOTAL_CHARS = 1_200_000;

/** One persisted snapshot. */
export interface ReaderCacheRecord {
    url: string;
    at: number;
    title: string;
    finalUrl: string;
    jsShell: boolean | undefined;
    html: string;
    /** The server's strong ETag for the snapshot (quoted hex — see
     * /api/reader-view). Present on records persisted after the
     * revalidation upgrade; older records without one simply keep
     * revalidating as unconditional fetches. */
    etag?: string;
}

/** Prune by TTL, entry count and total-HTML budget (oldest first) —
 * pure, shared by the load and the persist paths. */
export function PruneReaderCache(records: ReaderCacheRecord[], now: number): ReaderCacheRecord[] {
    const live = records.filter((r) => typeof r.url === "string" && r.url.length > 0 && now - r.at < READER_CACHE_TTL_MS);
    live.sort((a, b) => b.at - a.at);
    const bounded: ReaderCacheRecord[] = [];
    let total = 0;
    for (const record of live) {
        if (bounded.length >= READER_CACHE_MAX_ENTRIES) break;
        if (total + record.html.length > READER_CACHE_MAX_TOTAL_CHARS) continue;
        bounded.push(record);
        total += record.html.length;
    }
    return bounded;
}

/** Mirror the live cache into localStorage — never throws (a full or
 * blocked storage keeps the per-session behavior). */
export function PersistReaderCache(records: ReaderCacheRecord[], store: Pick<Storage, "setItem">): void {
    try {
        store.setItem(READER_CACHE_STORAGE_KEY, JSON.stringify(PruneReaderCache(records, Date.now())));
    } catch {
        // Quota exceeded or storage blocked — the in-memory cache is
        // unaffected.
    }
}

/** Load the persisted mirror — a missing/corrupt/foreign payload
 * yields an empty list, never a throw. */
export function LoadPersistedReaderCache(store: Pick<Storage, "getItem">, now: number = Date.now()): ReaderCacheRecord[] {
    try {
        const raw = store.getItem(READER_CACHE_STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) return [];
        const records: ReaderCacheRecord[] = [];
        for (const entry of parsed) {
            if (!entry || typeof entry !== "object") continue;
            const candidate = entry as Partial<ReaderCacheRecord>;
            if (typeof candidate.url !== "string" || candidate.url.length === 0) continue;
            if (typeof candidate.html !== "string" || candidate.html.length === 0) continue;
            if (typeof candidate.at !== "number" || !Number.isFinite(candidate.at)) continue;
            records.push({
                url: candidate.url,
                at: candidate.at,
                title: typeof candidate.title === "string" ? candidate.title : candidate.url,
                finalUrl: typeof candidate.finalUrl === "string" ? candidate.finalUrl : candidate.url,
                jsShell: candidate.jsShell === true ? true : undefined,
                html: candidate.html,
                etag: typeof candidate.etag === "string" && candidate.etag.length > 0 ? candidate.etag : undefined,
            });
        }
        return PruneReaderCache(records, now);
    } catch {
        return [];
    }
}

/** The lookup plan for a cached reader entry: "hit" while the TTL
 * window still covers it (serve with zero network), "revalidate" once
 * the window lapsed but the entry carries an ETag (ask the server
 * whether the snapshot changed BEFORE re-downloading it — a 304
 * reuses the cached document and refreshes the window), "miss"
 * otherwise (a plain fetch). */
export type ReaderCacheLookup = {plan: "hit"} | {plan: "revalidate"; etag: string} | {plan: "miss"};

/** Pure — the client fetch pipeline (components/menu-bar.tsx) reads it
 * to decide between the cache, a conditional request and a plain
 * refetch; unit-tested beside the pruning policy. */
export function PlanReaderCacheLookup(cached: {at: number; etag?: string} | undefined, now: number): ReaderCacheLookup {
    if (!cached) return {plan: "miss"};
    if (now - cached.at < READER_CACHE_TTL_MS) return {plan: "hit"};
    if (typeof cached.etag === "string" && cached.etag.length > 0) return {plan: "revalidate", etag: cached.etag};
    return {plan: "miss"};
}
