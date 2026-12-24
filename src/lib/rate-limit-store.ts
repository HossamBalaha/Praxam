/**
 * THE PLUGGABLE RATE-LIMIT STORE — the shared counters behind the
 * proxy's per-IP sliding windows (src/proxy.ts).
 *
 * The counters used to live in the proxy's own module memory, which is
 * accurate for the supported single-process deployment but is NOT a
 * distributed limiter: N replicas carry N independent budgets. This
 * module extracts the window logic behind one interface with two
 * implementations:
 *
 *   ▸ MemoryRateLimitStore — the DEFAULT, exactly the previous
 *     in-process behavior (per-key hit arrays + the amortized sweep),
 *     now unit-testable on its own;
 *   ▸ RedisRateLimitStore — the OPTIONAL multi-instance tier, loaded
 *     through a guarded dynamic import of "ioredis" (NOT a package.json
 *     dependency — when the module is missing the selector logs once
 *     and falls back to memory, the honest degraded mode). The client
 *     takes the PLAIN shape (new Redis(url, opts)) or — when
 *     APP_REDIS_CLUSTER=1 or the URL is a comma-separated seed list —
 *     the CLUSTER shape (new Cluster([{url}, …], opts)) with sane
 *     retry/ready defaults; either way the store commands address the
 *     SAME praxam:ratelimit: keyspace.
 *
 * Selection is env-driven: APP_RATELIMIT_STORE=memory|redis,
 * APP_REDIS_URL and APP_REDIS_CLUSTER (documented in .env.example).
 */
import {randomUUID} from "node:crypto";

/** The outcome of one hit against a window. */
export interface RateLimitCount {
    /** Hits inside the window, INCLUDING this one when allowed. */
    count: number;
    /** Whether the hit was allowed under the max. */
    allowed: boolean;
    /** When refused: milliseconds until the OLDEST hit ages out (≥ 1). */
    retryAfterMs: number;
}

/** The pluggable store contract every implementation satisfies. */
export interface RateLimitStore {
    /** Record one hit for `key` against a sliding window of
     *  `windowMs` with a cap of `max` hits. */
    hit(key: string, windowMs: number, max: number): Promise<RateLimitCount>;
    /** The implementation's name (memory | redis) — surfaced honestly
     *  in logs and the degraded-mode note. */
    readonly kind: "memory" | "redis";
}

/** A store whose decision is available SYNCHRONOUSLY — the memory
 *  tier. The proxy keeps a synchronous fast path for it (its callers
 *  and unit tests invoke the guard without awaiting); the async
 *  `hit` on the interface still exists so every store is consumed
 *  uniformly where awaiting is fine. */
export interface SyncRateLimitStore extends RateLimitStore {
    /** The synchronous sliding-window decision (same semantics as hit). */
    hitNow(key: string, windowMs: number, max: number): RateLimitCount;
}

/** Whether a store decides synchronously (the memory tier). */
export function isSyncRateLimitStore(store: RateLimitStore): store is SyncRateLimitStore {
    return typeof (store as SyncRateLimitStore).hitNow === "function";
}

/* ──────────────────────────────────────────────────────────────────
 * The memory tier — the previous in-proxy logic, extracted verbatim
 * (per-key hit timestamp arrays + the time-gated, batch-capped sweep).
 * ────────────────────────────────────────────────────────────────── */

/** One in-memory bucket: the recent hit timestamps. */
interface MemoryBucket {
    hits: number[];
}

/** The sweep tuning (carried over from proxy.ts unchanged). */
const SWEEP_THRESHOLD = 10_000;
const SWEEP_MIN_INTERVAL_MS = 30_000;
const SWEEP_MAX_DELETIONS = 1_024;

export class MemoryRateLimitStore implements SyncRateLimitStore {
    readonly kind = "memory" as const;
    private buckets = new Map<string, MemoryBucket>();
    private lastSweepAt = 0;

    /** The async interface method — the synchronous core below. */
    async hit(key: string, windowMs: number, max: number): Promise<RateLimitCount> {
        return this.hitNow(key, windowMs, max);
    }

    /** Record one hit synchronously — the sliding-window decision,
     *  pure over the map (the proxy's default fast path). */
    hitNow(key: string, windowMs: number, max: number): RateLimitCount {
        const now = Date.now();
        const windowStart = now - windowMs;
        let bucket = this.buckets.get(key);
        if (!bucket) {
            bucket = {hits: []};
            this.buckets.set(key, bucket);
        }
        // Drop the hits that aged out of the window.
        bucket.hits = bucket.hits.filter((t) => t > windowStart);

        // Over the cap: refuse and report how long until the OLDEST hit
        // leaves the window (the retry-after the 429 advertises).
        if (bucket.hits.length >= max) {
            const retryAfterMs = Math.max(1, bucket.hits[0] + windowMs - now);
            this.maybeSweep(now, windowStart);
            return {count: bucket.hits.length, allowed: false, retryAfterMs};
        }
        bucket.hits.push(now);
        this.maybeSweep(now, windowStart);
        return {count: bucket.hits.length, allowed: true, retryAfterMs: 0};
    }

    /** Evict stale buckets — at most one batched, time-gated pass so
     *  eviction work stays bounded and spread across requests. */
    private maybeSweep(now: number, windowStart: number): void {
        if (this.buckets.size <= SWEEP_THRESHOLD) return;
        if (now - this.lastSweepAt < SWEEP_MIN_INTERVAL_MS) return;
        this.lastSweepAt = now;
        let deletions = 0;
        for (const [k, b] of this.buckets) {
            if (deletions >= SWEEP_MAX_DELETIONS) break;
            if (b.hits.length === 0 || b.hits.every((t) => t <= windowStart)) {
                this.buckets.delete(k);
                deletions += 1;
            }
        }
    }
}

/* ──────────────────────────────────────────────────────────────────
 * The Redis tier — the OPTIONAL multi-instance store.
 * ────────────────────────────────────────────────────────────────── */

/** The minimal ioredis surface the tier consumes (structural — the
 *  real module is optional and never type-imported). Exported so the
 *  unit tests' scripted fake client satisfies the same shape. */
export interface RedisLike {
    /** Drop window-expired members from the sorted set. */
    zremrangebyscore(key: string, min: number | string, max: number | string): Promise<unknown>;
    /** Count the members still inside the window. */
    zcard(key: string): Promise<number>;
    /** Add this hit's timestamp as a member. */
    zadd(key: string, score: number, member: string): Promise<unknown>;
    /** Read the oldest member's score (the retry-after basis). */
    zrange(key: string, start: number, stop: number, withScores?: "WITHSCORES"): Promise<string[]>;
    /** Expire the whole set once the window empties. */
    expire(key: string, seconds: number): Promise<unknown>;
    /** ATOMIC window evaluation (Lua) — OPTIONAL: the real ioredis has it;
     * test doubles without it fall back to the sequential path. See hit(). */
    eval?(script: string, numKeys: number, ...args: Array<string | number>): Promise<unknown>;
}

/** A key namespace prefix so several Praxam instances can share one
 *  Redis without colliding (the key still carries the class + client). */
const REDIS_KEY_PREFIX = "praxam:ratelimit:";

export class RedisRateLimitStore implements RateLimitStore {
    readonly kind = "redis" as const;
    constructor(private client: RedisLike) {
    }

    /** Record one hit — a sorted-set sliding window: expired members
     *  leave first, the count decides, the new timestamp joins, and the
     *  TTL keeps idle sets from accumulating.
     *
     *  ATOMIC when the client speaks Lua: the old prune→count→add ran
     *  as four INDEPENDENT round-trips, so concurrent requests from
     *  separate replicas could BOTH read count < max and both add —
     *  the multi-instance cap overshot under bursts (exactly the
     *  scenario this tier exists for). The script below is the whole
     *  window in ONE server-side evaluation; clients without eval()
     *  (the unit-test doubles) keep the sequential shape. */
    async hit(key: string, windowMs: number, max: number): Promise<RateLimitCount> {
        const now = Date.now();
        const windowStart = now - windowMs;
        const redisKey = `${REDIS_KEY_PREFIX}${key}`;
        if (typeof this.client.eval === "function") {
            const ttlSeconds = Math.ceil(windowMs / 1000) + 1;
            const member = `${now}:${randomUUID()}`;
            const script = `
redis.call('ZREMRANGEBYSCORE', KEYS[1], 0, tonumber(ARGV[1]))
local count = redis.call('ZCARD', KEYS[1])
if count >= tonumber(ARGV[2]) then
  local oldest = redis.call('ZRANGE', KEYS[1], 0, 0, 'WITHSCORES')
  local oldestScore = #oldest >= 2 and tonumber(oldest[2]) or tonumber(ARGV[3])
  local retryAfter = math.max(1, oldestScore + tonumber(ARGV[5]) - tonumber(ARGV[3]))
  return {count, 0, retryAfter}
end
redis.call('ZADD', KEYS[1], tonumber(ARGV[3]), ARGV[4])
redis.call('EXPIRE', KEYS[1], tonumber(ARGV[6]))
return {count + 1, 1, 0}`;
            const res = (await this.client.eval(
                script, 1, redisKey,
                Math.round(windowStart), max, Math.round(now), member, Math.round(windowMs), ttlSeconds
            )) as number[];
            if (Array.isArray(res) && res.length >= 3) {
                return {
                    count: Number(res[0]),
                    allowed: Number(res[1]) === 1,
                    retryAfterMs: Math.max(0, Number(res[2])),
                };
            }
            // Unexpected shape — fall through to the sequential path.
        }
        // Drop everything that aged out of the window.
        await this.client.zremrangebyscore(redisKey, 0, windowStart);
        // Count what is left — the decision basis.
        const count = await this.client.zcard(redisKey);
        if (count >= max) {
            // The oldest surviving member decides the retry-after.
            const oldest = await this.client.zrange(redisKey, 0, 0, "WITHSCORES");
            const oldestScore = oldest.length >= 2 ? Number(oldest[1]) : now;
            const retryAfterMs = Math.max(1, oldestScore + windowMs - now);
            return {count, allowed: false, retryAfterMs};
        }
        // Record the hit; a random member id keeps same-millisecond
        // hits from overwriting each other.
        await this.client.zadd(redisKey, now, `${now}:${randomUUID()}`);
        // Expire the set one window out — an idle key self-destructs.
        await this.client.expire(redisKey, Math.ceil(windowMs / 1000) + 1);
        return {count: count + 1, allowed: true, retryAfterMs: 0};
    }
}

/* ──────────────────────────────────────────────────────────────────
 * Selection — env-driven, with the honest degraded-mode fallback.
 * ────────────────────────────────────────────────────────────────── */

/** The selector's outcome — what the proxy actually runs and why. */
export interface RateLimitSelection {
    store: RateLimitStore;
    /** memory | redis | memory-fallback (redis asked, import failed). */
    effectiveKind: "memory" | "redis" | "memory-fallback";
    /** The one-time degraded-mode warning text (null when nothing to say). */
    warning: string | null;
}

/** The env-shaped selection inputs (injected so tests stay pure). */
export interface RateLimitConfig {
    /** APP_RATELIMIT_STORE: "memory" (default) | "redis". */
    store: string;
    /** APP_REDIS_URL — required for the redis tier; a comma-separated
     *  seed list ("redis://n1:6379,redis://n2:6379") selects the
     *  cluster shape (see WantsRedisCluster). */
    url: string;
    /** APP_REDIS_CLUSTER — "1" forces the cluster shape even for a
     *  single URL (optional; anything but "1" defers to the comma
     *  rule). */
    cluster?: string;
}

/** The optional-module loader injected into the selector (the
 *  production wrapper passes the guarded dynamic import; tests pass
 *  fakes). The second argument tells it which SHAPE to build — the
 *  cluster seed-list client or the plain single-connection one.
 *  Returning null = module absent (or the shape's constructor
 *  missing). */
export type RedisLoader = (url: string, cluster: boolean) => Promise<RedisLike | null>;

/** The ioredis module surface the guarded dynamic import yields —
 *  structural (the real module is optional and never type-imported).
 *  Exported so the unit tests' fake constructors satisfy the same
 *  shape the production loader consumes. */
export interface IoredisModule {
    /** The standalone client constructor: new (url, opts). */
    default?: new (url: string, opts?: unknown) => RedisLike;
    /** The cluster client constructor: new (startupNodes, opts). */
    Cluster?: new (startupNodes: Array<{url: string}>, opts?: unknown) => RedisLike;
}

/** Whether the redis tier should take the CLUSTER shape — PURE: an
 *  explicit APP_REDIS_CLUSTER=1, or a comma-separated seed list in
 *  the URL. */
export function WantsRedisCluster(config: RateLimitConfig): boolean {
    if ((config.cluster ?? "").trim() === "1") return true;
    return config.url.includes(",");
}

/** Build the client from an injected module surface — PURE SEAM (the
 *  tests inject fake constructors and assert the cluster vs plain
 *  path; the production loader passes the guarded dynamic import's
 *  module). Null when the needed constructor is absent or the ask is
 *  empty — the caller turns that into the honest memory-fallback. */
export function BuildRedisClient(mod: IoredisModule, url: string, cluster: boolean): RedisLike | null {
    const trimmed = url.trim();
    if (cluster) {
        const Cluster = mod.Cluster;
        if (typeof Cluster !== "function") return null;
        // The seed list: the comma-separated startup nodes (a single
        // URL under APP_REDIS_CLUSTER=1 becomes a one-node seed).
        const startupNodes = trimmed
            .split(",")
            .map((part) => part.trim())
            .filter((part) => part !== "")
            .map((part) => ({url: part}));
        if (startupNodes.length === 0) return null;
        return new Cluster(startupNodes, {
            // Sane cluster defaults: the readiness gate (never serve a
            // window from a not-yet-ready node) and a bounded retry
            // backoff — each reconnect waits longer, capped at 5 s.
            enableReadyCheck: true,
            connectionRetryStrategy: (times: number) => Math.min(times * 200, 5_000),
            maxRetriesPerRequest: 2,
            lazyConnect: false,
        });
    }
    const Ctor = mod.default;
    if (typeof Ctor !== "function") return null;
    return new Ctor(trimmed, {maxRetriesPerRequest: 2, lazyConnect: false});
}

/** Select the store — PURE (loader injected): memory unless redis is
 *  explicitly asked AND the module loads; a failed import degrades to
 *  memory with the one-time warning the caller logs. */
export async function selectRateLimitStore(
    config: RateLimitConfig,
    loadRedis: RedisLoader
): Promise<RateLimitSelection> {
    const wanted = config.store.trim().toLowerCase();
    if (wanted !== "redis") {
        return {store: new MemoryRateLimitStore(), effectiveKind: "memory", warning: null};
    }
    if (!config.url.trim()) {
        return {
            store: new MemoryRateLimitStore(),
            effectiveKind: "memory-fallback",
            warning: "APP_RATELIMIT_STORE=redis but APP_REDIS_URL is unset — falling back to the in-memory limiter.",
        };
    }
    const client = await loadRedis(config.url.trim(), WantsRedisCluster(config));
    if (!client) {
        return {
            store: new MemoryRateLimitStore(),
            effectiveKind: "memory-fallback",
            warning: "APP_RATELIMIT_STORE=redis but the ioredis module is not installed — falling back to the in-memory limiter (npm/ioredis optional dependency).",
        };
    }
    return {store: new RedisRateLimitStore(client), effectiveKind: "redis", warning: null};
}

/** The module id kept in a VARIABLE (never a literal import()) — the
 *  bundler must not try to trace an optional dependency and tsc must
 *  not demand its type declarations. */
const IOREDIS_MODULE_ID = "ioredis";

/** The singleton holder on globalThis so Turbopack HMR
 *  re-instantiations keep ONE store (the same pattern the git
 *  command route's serialization chain uses). */
const g = globalThis as unknown as { __praxamRateLimitSelection?: Promise<RateLimitSelection> };

/** Load ioredis and build the minimal client — plain or cluster shape,
 *  per the selector's verdict — null when the module is absent (the
 *  honest degraded mode) or the needed constructor throws or is
 *  missing. */
async function loadIoredis(url: string, cluster: boolean): Promise<RedisLike | null> {
    try {
        const moduleId = IOREDIS_MODULE_ID;
        const mod = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ moduleId)) as IoredisModule;
        return BuildRedisClient(mod, url, cluster);
    } catch {
        return null;
    }
}

/** Resolve (once per process) the configured store. */
export function rateLimitStoreForProcess(): Promise<RateLimitSelection> {
    if (!g.__praxamRateLimitSelection) {
        g.__praxamRateLimitSelection = selectRateLimitStore(
            {
                store: process.env.APP_RATELIMIT_STORE ?? "memory",
                url: process.env.APP_REDIS_URL ?? "",
                cluster: process.env.APP_REDIS_CLUSTER ?? "",
            },
            loadIoredis
        );
    }
    return g.__praxamRateLimitSelection;
}

/** The synchronously-available DEFAULT selection — the in-memory
 *  store. The proxy starts here (its guard runs synchronously in the
 *  default configuration) and swaps to the redis tier — or the
 *  documented memory-fallback — only when the optional-module probe
 *  settles. */
export function defaultRateLimitSelection(): RateLimitSelection {
    return {store: new MemoryRateLimitStore(), effectiveKind: "memory", warning: null};
}
