/**
 * RENDER-PAGE CACHE — the small time-based, LRU-capped store behind
 * /api/render-page (the server-side page renderer). The route used to
 * re-render EVERY request, so previewing the same public page ran the
 * whole fetch + jsdom pipeline again and again; this module keeps the
 * last few FINISHED renders around for a few minutes instead.
 *
 * Shape: url → {html, at}, anchored on globalThis (the project's
 * server-store pattern — Turbopack HMR re-instantiations keep ONE
 * cache per process). Rules, all enforced by the helpers below:
 *   ▸ TTL — an entry older than the TTL is a miss (and is dropped on
 *     the spot); five minutes by default, APP_RENDER_CACHE_TTL_MS
 *     overrides (a positive number; anything else falls back).
 *   ▸ LRU cap — at most RENDER_CACHE_MAX_ENTRIES live entries; the
 *     LEAST recently used one is evicted at the cap, and a hit
 *     refreshes recency.
 *   ▸ Keys — the REQUESTED url string only (no headers, no body, no
 *     render settings).
 *   ▸ Bypass — the route skips the layer entirely (no read, no write)
 *     when the request carries ?fresh=1 (RenderCacheBypassed below).
 *
 * The clock is injectable so the unit tests drive TTL expiry and
 * eviction deterministically; the route passes nothing (Date.now
 * applies).
 */

/** The default entry TTL: five minutes (a render is a snapshot of a
 *  public page — minutes are the honest staleness budget). */
export const RENDER_CACHE_TTL_MS = 300_000;

/** The entry ceiling — 16 finished renders (each already bounded by
 *  the route's 2 MB body cap) is the whole footprint; the least
 *  recently used entry is evicted at the cap. */
export const RENDER_CACHE_MAX_ENTRIES = 16;

/** One cached render. */
export interface RenderCacheEntry {
  /** The fully serialized (sanitized) html a fresh render would ship. */
  html: string;
  /** When the render finished — the TTL basis (recency is the map
   *  order, not this stamp: a hit never re-times an entry). */
  at: number;
}

/** The module-global store, globalThis-anchored so one cache survives
 *  across HMR re-instantiations (the pattern the rate-limit store,
 *  the code route's cache and the lint cache all follow). */
const g = globalThis as unknown as { __praxamRenderPageCache?: Map<string, RenderCacheEntry> };

/** The backing map (created lazily, once per process). */
function RenderCacheStore(): Map<string, RenderCacheEntry> {
  if (!g.__praxamRenderPageCache) {
    g.__praxamRenderPageCache = new Map();
  }
  return g.__praxamRenderPageCache;
}

/** The injectable clock — tests pass a stepper, production defaults to
 *  Date.now. */
export type RenderCacheClock = () => number;

/** Resolve the TTL: APP_RENDER_CACHE_TTL_MS when it holds a positive
 *  number, the five-minute default otherwise (an unset, unparsable or
 *  non-positive value never breaks the route — it falls back). */
export function RenderCacheTtlMs(): number {
  const raw = (process.env.APP_RENDER_CACHE_TTL_MS ?? "").trim();
  if (raw === "") return RENDER_CACHE_TTL_MS;
  const parsed = Number(raw);
  if (Number.isFinite(parsed) && parsed > 0) return parsed;
  return RENDER_CACHE_TTL_MS;
}

/** The verdict of one cache lookup. */
export type RenderCacheLookup = {hit: true; html: string} | {hit: false};

/** Read one render — TTL-checked, recency-refreshing. An expired entry
 *  is dropped immediately (the cap counts LIVE entries only), and a
 *  hit moves its key to the map's tail so eviction always drops the
 *  least recently USED entry. */
export function TryGetRenderCache(url: string, clock: RenderCacheClock = Date.now): RenderCacheLookup {
  const store = RenderCacheStore();
  const entry = store.get(url);
  if (!entry) return {hit: false};
  if (clock() - entry.at > RenderCacheTtlMs()) {
    store.delete(url);
    return {hit: false};
  }
  // Refresh recency: reinserting moves the key to the tail.
  store.delete(url);
  store.set(url, entry);
  return {hit: true, html: entry.html};
}

/** Store one render — reinserted at the tail (most recent) and the
 *  least recently used entry evicted while the store is over the cap. */
export function PutRenderCache(url: string, html: string, clock: RenderCacheClock = Date.now): void {
  const store = RenderCacheStore();
  store.delete(url);
  store.set(url, {html, at: clock()});
  while (store.size > RENDER_CACHE_MAX_ENTRIES) {
    const lru = store.keys().next().value;
    if (lru === undefined) break;
    store.delete(lru);
  }
}

/** Drop every cached render (the tests isolate with this; a future
 *  invalidation hook can call it too). */
export function ClearRenderCache(): void {
  RenderCacheStore().clear();
}

/** Whether a request opts OUT of the cache layer entirely: the query
 *  carries fresh=1 (the caller wants a re-render now — the route then
 *  neither reads nor writes the cache). PURE. */
export function RenderCacheBypassed(rawRequestUrl: string): boolean {
  try {
    return new URL(rawRequestUrl).searchParams.get("fresh") === "1";
  } catch {
    return false;
  }
}
