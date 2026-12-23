/**
 * rate-limit-store.test.ts — the PLUGGABLE store behind the proxy's
 * per-IP sliding windows: the memory implementation's window math
 * (counts, refusal, retry-after), the interface contract through a
 * FAKE store, the redis tier against a scripted fake client, the
 * env-driven selector's honest degraded-mode fallbacks, and the
 * client CONSTRUCTION seam — plain vs cluster shape through fake
 * Ctor injection.
 */
import {describe, expect, it} from "vitest";
import {
    BuildRedisClient,
    MemoryRateLimitStore,
    RedisRateLimitStore,
    selectRateLimitStore,
    WantsRedisCluster,
    type IoredisModule,
    type RateLimitStore,
    type RedisLike,
} from "@/lib/rate-limit-store";

describe("MemoryRateLimitStore — the sliding window", () => {
    it("allows hits under the cap and counts them", async () => {
        const store = new MemoryRateLimitStore();
        const first = await store.hit("exec:client-a", 60_000, 3);
        const second = await store.hit("exec:client-a", 60_000, 3);
        expect(first).toEqual({count: 1, allowed: true, retryAfterMs: 0});
        expect(second.count).toBe(2);
        expect(second.allowed).toBe(true);
    });

    it("refuses the hit past the cap with a retry-after inside the window", async () => {
        const store = new MemoryRateLimitStore();
        for (let i = 0; i < 3; i++) {
            await store.hit("exec:client-b", 60_000, 3);
        }
        const refused = await store.hit("exec:client-b", 60_000, 3);
        expect(refused.allowed).toBe(false);
        expect(refused.count).toBe(3);
        // The retry-after points at the OLDEST hit leaving the window:
        // strictly positive, never exceeding the window itself.
        expect(refused.retryAfterMs).toBeGreaterThan(0);
        expect(refused.retryAfterMs).toBeLessThanOrEqual(60_000);
    });

    it("keeps keys independent (per class + per client budgets)", async () => {
        const store = new MemoryRateLimitStore();
        await store.hit("exec:client-c", 60_000, 1);
        const otherClass = await store.hit("other:client-c", 60_000, 1);
        const otherClient = await store.hit("exec:client-d", 60_000, 1);
        expect(otherClass.allowed).toBe(true);
        expect(otherClient.allowed).toBe(true);
        const sameKey = await store.hit("exec:client-c", 60_000, 1);
        expect(sameKey.allowed).toBe(false);
    });

    it("ages hits out of the window (an expired hit frees the budget)", async () => {
        const store = new MemoryRateLimitStore();
        // A 10 ms window: the first hit ages out before the third.
        await store.hit("k", 10, 1);
        await new Promise((r) => setTimeout(r, 25));
        const afterWindow = await store.hit("k", 10, 1);
        expect(afterWindow.allowed).toBe(true);
        expect(afterWindow.count).toBe(1);
    });
});

describe("the RateLimitStore interface — through a fake store", () => {
    it("the proxy can consume any implementation uniformly", async () => {
        const calls: Array<[string, number, number]> = [];
        const fake: RateLimitStore = {
            kind: "redis",
            hit: async (key, windowMs, max) => {
                calls.push([key, windowMs, max]);
                return {count: 1, allowed: true, retryAfterMs: 0};
            },
        };
        const result = await fake.hit("ai:1.2.3.4", 60_000, 40);
        expect(result.allowed).toBe(true);
        expect(calls).toEqual([["ai:1.2.3.4", 60_000, 40]]);
    });
});

describe("RedisRateLimitStore — the sorted-set window (scripted client)", () => {
    /** A fake ioredis client recording commands, backed by one map. */
    function fakeRedis(): {client: RedisLike; log: string[]} {
        const log: string[] = [];
        const sets = new Map<string, Array<{score: number; member: string}>>();
        const client: RedisLike = {
            zremrangebyscore: async (key, min, max) => {
                log.push(`zrem:${key}:${min}:${max}`);
                const set = sets.get(key) ?? [];
                const kept = set.filter((m) => m.score > Number(max));
                sets.set(key, kept);
                return set.length - kept.length;
            },
            zcard: async (key) => {
                log.push(`zcard:${key}`);
                return (sets.get(key) ?? []).length;
            },
            zadd: async (key, score, member) => {
                log.push(`zadd:${key}:${score}`);
                const set = sets.get(key) ?? [];
                set.push({score, member});
                sets.set(key, set);
                return 1;
            },
            zrange: async (key, start, stop, withScores) => {
                log.push(`zrange:${key}:${start}:${stop}:${withScores ?? ""}`);
                const sorted = [...(sets.get(key) ?? [])].sort((a, b) => a.score - b.score);
                const slice = sorted.slice(start, stop === -1 ? undefined : stop + 1);
                return slice.flatMap((m) => (withScores ? [m.member, String(m.score)] : [m.member]));
            },
            expire: async (key, seconds) => {
                log.push(`expire:${key}:${seconds}`);
                return 1;
            },
        };
        return {client, log};
    }

    it("records allowed hits under the praxam namespace with a TTL", async () => {
        const {client, log} = fakeRedis();
        const store = new RedisRateLimitStore(client);
        const result = await store.hit("exec:1.2.3.4", 60_000, 10);
        expect(result).toEqual({count: 1, allowed: true, retryAfterMs: 0});
        // Every command addressed the namespaced key.
        expect(log.filter((l) => l.startsWith("zrem:praxam:ratelimit:exec:1.2.3.4")).length).toBe(1);
        expect(log.some((l) => l.startsWith("expire:praxam:ratelimit:"))).toBe(true);
    });

    it("refuses past the cap and computes the retry-after from the oldest member", async () => {
        const {client} = fakeRedis();
        const store = new RedisRateLimitStore(client);
        // Seed two existing members inside the window (score = now-5s).
        const now = Date.now();
        await client.zadd("praxam:ratelimit:exec:k", now - 5000, "old-1");
        await client.zadd("praxam:ratelimit:exec:k", now - 1000, "old-2");
        const refused = await store.hit("exec:k", 60_000, 2);
        expect(refused.allowed).toBe(false);
        expect(refused.count).toBe(2);
        // Oldest member is now-5000; it leaves at +60s → retry-after ~55s.
        expect(refused.retryAfterMs).toBeGreaterThan(50_000);
        expect(refused.retryAfterMs).toBeLessThanOrEqual(60_000);
    });

    it("drops window-expired members before counting (the window slides)", async () => {
        const {client} = fakeRedis();
        const store = new RedisRateLimitStore(client);
        const now = Date.now();
        // A member far outside a 1-second window.
        await client.zadd("praxam:ratelimit:exec:s", now - 10_000, "ancient");
        const result = await store.hit("exec:s", 1_000, 1);
        expect(result.allowed).toBe(true);
        expect(result.count).toBe(1);
    });
});

describe("selectRateLimitStore — the env-driven selection", () => {
    it("defaults to memory without touching the loader", async () => {
        const selection = await selectRateLimitStore(
            {store: "memory", url: ""},
            async () => {
                throw new Error("the loader must not run for memory");
            }
        );
        expect(selection.effectiveKind).toBe("memory");
        expect(selection.store.kind).toBe("memory");
        expect(selection.warning).toBeNull();
    });

    it("selects redis when the module loads", async () => {
        const selection = await selectRateLimitStore(
            {store: "redis", url: "redis://127.0.0.1:6379"},
            async () => new MemoryRateLimitStore() as unknown as RedisLike
        );
        expect(selection.effectiveKind).toBe("redis");
        expect(selection.store.kind).toBe("redis");
        expect(selection.warning).toBeNull();
    });

    it("degrades to memory-fallback (with the one-time warning) when the import fails", async () => {
        const selection = await selectRateLimitStore(
            {store: "redis", url: "redis://127.0.0.1:6379"},
            async () => null
        );
        expect(selection.effectiveKind).toBe("memory-fallback");
        expect(selection.store.kind).toBe("memory");
        expect(selection.warning).toContain("ioredis");
    });

    it("degrades to memory-fallback when the URL is missing", async () => {
        const selection = await selectRateLimitStore(
            {store: "redis", url: "  "},
            async () => {
                throw new Error("the loader must not run without a URL");
            }
        );
        expect(selection.effectiveKind).toBe("memory-fallback");
        expect(selection.warning).toContain("APP_REDIS_URL");
    });

    it("treats an unknown store name as memory (never crashes)", async () => {
        const selection = await selectRateLimitStore(
            {store: "sqlite", url: "whatever"},
            async () => null
        );
        expect(selection.effectiveKind).toBe("memory");
    });
});

describe("the redis client construction — plain vs cluster (fake Ctor injection)", () => {
    /** A fake ioredis module surface recording how each client was
     *  constructed (the same structural shape the guarded dynamic
     *  import yields in production). */
    function FakeIoredisModule() {
        const constructions: Array<{kind: "plain" | "cluster"; args: unknown[]}> = [];
        class FakePlain {
            constructor(_url: string, _opts?: unknown) {
                constructions.push({kind: "plain", args: [_url, _opts]});
            }
        }
        class FakeCluster {
            constructor(_nodes: Array<{url: string}>, _opts?: unknown) {
                constructions.push({kind: "cluster", args: [_nodes, _opts]});
            }
        }
        return {
            mod: {default: FakePlain, Cluster: FakeCluster} as unknown as IoredisModule,
            constructions,
        };
    }

    it("builds the PLAIN client for a single URL with no cluster ask", () => {
        const {mod, constructions} = FakeIoredisModule();
        const client = BuildRedisClient(mod, "redis://127.0.0.1:6379", false);
        expect(client).not.toBeNull();
        expect(constructions).toHaveLength(1);
        expect(constructions[0]!.kind).toBe("plain");
        expect(constructions[0]!.args[0]).toBe("redis://127.0.0.1:6379");
        const opts = constructions[0]!.args[1] as {maxRetriesPerRequest: number; lazyConnect: boolean};
        expect(opts.maxRetriesPerRequest).toBe(2);
        expect(opts.lazyConnect).toBe(false);
    });

    it("builds the CLUSTER shape when the URL carries a comma-separated seed list", () => {
        const {mod, constructions} = FakeIoredisModule();
        const url = "redis://10.0.0.1:6379, redis://10.0.0.2:6379 ,redis://10.0.0.3:6379";
        expect(WantsRedisCluster({store: "redis", url, cluster: ""})).toBe(true);
        const client = BuildRedisClient(mod, url, true);
        expect(client).not.toBeNull();
        expect(constructions[0]!.kind).toBe("cluster");
        // The seed list is split, trimmed and shaped into startup nodes.
        expect(constructions[0]!.args[0]).toEqual([
            {url: "redis://10.0.0.1:6379"},
            {url: "redis://10.0.0.2:6379"},
            {url: "redis://10.0.0.3:6379"},
        ]);
    });

    it("builds the CLUSTER shape for one URL when APP_REDIS_CLUSTER=1", () => {
        const {mod, constructions} = FakeIoredisModule();
        expect(WantsRedisCluster({store: "redis", url: "redis://10.0.0.1:6379", cluster: "1"})).toBe(true);
        expect(WantsRedisCluster({store: "redis", url: "redis://10.0.0.1:6379,redis://10.0.0.2:6379", cluster: "0"})).toBe(true);
        expect(WantsRedisCluster({store: "redis", url: "redis://10.0.0.1:6379", cluster: "yes"})).toBe(false);
        BuildRedisClient(mod, "redis://10.0.0.1:6379", true);
        expect(constructions[0]!.kind).toBe("cluster");
        expect(constructions[0]!.args[0]).toEqual([{url: "redis://10.0.0.1:6379"}]);
    });

    it("gives the cluster client sane defaults: ready check + bounded retry backoff", () => {
        const {mod, constructions} = FakeIoredisModule();
        BuildRedisClient(mod, "redis://n1:6379,redis://n2:6379", true);
        const opts = constructions[0]!.args[1] as {
            enableReadyCheck: boolean;
            connectionRetryStrategy: (times: number) => number;
            maxRetriesPerRequest: number;
            lazyConnect: boolean;
        };
        expect(opts.enableReadyCheck).toBe(true);
        expect(opts.maxRetriesPerRequest).toBe(2);
        expect(opts.lazyConnect).toBe(false);
        // The retry backoff grows with each attempt and caps at 5 s.
        expect(opts.connectionRetryStrategy(1)).toBe(200);
        expect(opts.connectionRetryStrategy(10)).toBe(2_000);
        expect(opts.connectionRetryStrategy(50)).toBe(5_000);
    });

    it("returns null (the honest fallback) when the module has no Cluster export", () => {
        const mod = {default: class {}} as unknown as IoredisModule;
        expect(BuildRedisClient(mod, "redis://a:1,redis://b:2", true)).toBeNull();
    });

    it("returns null when a cluster ask carries only empty seeds", () => {
        const {mod, constructions} = FakeIoredisModule();
        expect(BuildRedisClient(mod, " , , ", true)).toBeNull();
        expect(constructions).toHaveLength(0);
    });

    it("feeds the cluster-built client through the SAME namespaced keyspace", async () => {
        const keysSeen: string[] = [];
        class RecordingCluster {
            constructor(_nodes: Array<{url: string}>, _opts?: unknown) {}
            async zremrangebyscore(key: string, _min: number | string, _max: number | string) {
                keysSeen.push(key);
                return 0;
            }
            async zcard(_key: string) {
                return 0;
            }
            async zadd(key: string, _score: number, _member: string) {
                keysSeen.push(key);
                return 1;
            }
            async zrange(_key: string, _start: number, _stop: number, _withScores?: "WITHSCORES") {
                return [];
            }
            async expire(key: string, _seconds: number) {
                keysSeen.push(key);
                return 1;
            }
        }
        const client = BuildRedisClient(
            {Cluster: RecordingCluster} as unknown as IoredisModule,
            "redis://n1:6379,redis://n2:6379",
            true
        );
        expect(client).not.toBeNull();
        // The cluster instance flows into the SAME store — every command
        // addresses the praxam:ratelimit: keyspace.
        const store = new RedisRateLimitStore(client!);
        const result = await store.hit("exec:1.2.3.4", 60_000, 10);
        expect(result.allowed).toBe(true);
        expect(keysSeen.length).toBeGreaterThan(0);
        for (const key of keysSeen) {
            expect(key.startsWith("praxam:ratelimit:")).toBe(true);
        }
    });

    it("tells the loader which shape to build (the selector passes the cluster verdict)", async () => {
        const calls: Array<[string, boolean]> = [];
        const selection = await selectRateLimitStore(
            {store: "redis", url: "redis://a:1,redis://b:2"},
            async (url, cluster) => {
                calls.push([url, cluster]);
                return null;
            }
        );
        expect(calls).toEqual([["redis://a:1,redis://b:2", true]]);
        expect(selection.effectiveKind).toBe("memory-fallback");
    });
});
