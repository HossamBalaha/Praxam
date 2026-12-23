/**
 * notification-retention.test — the retention policy's PURE logic
 * (src/lib/notification-store.ts), pinned over injected item lists
 * and policies — no window, no IndexedDB, no store state.
 *
 *  1. PRUNING — "all" keeps everything; "count" keeps the newest
 *     `max` (items are newest-first, so the tail is the oldest);
 *     exact-at-the-limit and one-past boundaries; max 0 and negative
 *     or fractional maxima clamp honestly; the input is never mutated.
 *  2. SANITIZING — a persisted policy that is valid round-trips
 *     (fractions floor); anything malformed reads as the default
 *     {mode: "count", max: 500}.
 *  3. MERGING — groups union newest-first, earlier groups win id
 *     collisions, ties keep priority order.
 *  4. PARSING — malformed rows drop while valid ones survive, with
 *     kind coerced to info and detail kept only when a string.
 */
import {describe, expect, it} from "vitest";
import {
    DEFAULT_NOTIFICATION_RETENTION,
    type NotificationItem,
    mergeNotificationItems,
    parseNotificationItems,
    pruneNotificationItems,
    sanitizeNotificationRetention,
} from "@/lib/notification-store";

/** `count` items newest-first (at = count - i, so items[0] is the newest). */
function makeItems(count: number, prefix = "n"): NotificationItem[] {
    return Array.from({length: count}, (_, i) => ({
        id: `${prefix}-${i}`,
        kind: "info",
        title: `Item ${i}`,
        at: count - i,
    }));
}

describe("pruneNotificationItems (the retention policy over injected items)", () => {
    it('mode "all" keeps everything — the unbounded history', () => {
        const items = makeItems(700);
        expect(pruneNotificationItems(items, {mode: "all", max: 0})).toHaveLength(700);
    });

    it('mode "count" keeps the newest `max` and evicts the oldest tail', () => {
        const items = makeItems(700);
        const kept = pruneNotificationItems(items, {mode: "count", max: 500});
        expect(kept).toHaveLength(500);
        expect(kept[0]!.id).toBe("n-0"); // the newest survives.
        expect(kept[499]!.id).toBe("n-499");
        expect(kept.some((i) => i.id === "n-500")).toBe(false); // the oldest dropped.
    });

    it("keeps the boundary exactly at the limit and drops exactly one past it", () => {
        const atLimit = pruneNotificationItems(makeItems(500), {mode: "count", max: 500});
        expect(atLimit).toHaveLength(500);
        expect(atLimit[0]!.id).toBe("n-0");
        expect(atLimit[499]!.id).toBe("n-499");
        const pastLimit = pruneNotificationItems(makeItems(501), {mode: "count", max: 500});
        expect(pastLimit).toHaveLength(500);
        expect(pastLimit.some((i) => i.id === "n-500")).toBe(false);
    });

    it("max 0 keeps nothing; negative and fractional maxima clamp honestly", () => {
        expect(pruneNotificationItems(makeItems(10), {mode: "count", max: 0})).toEqual([]);
        expect(pruneNotificationItems(makeItems(10), {mode: "count", max: -5})).toEqual([]);
        expect(pruneNotificationItems(makeItems(10), {mode: "count", max: 3.9})).toHaveLength(3);
    });

    it("is pure — the injected list is never mutated and the output is a fresh array", () => {
        const items = makeItems(4);
        const kept = pruneNotificationItems(items, {mode: "count", max: 2});
        expect(items).toHaveLength(4);
        expect(kept).not.toBe(items);
        expect(pruneNotificationItems([], {mode: "count", max: 500})).toEqual([]);
    });
});

describe("sanitizeNotificationRetention (a persisted policy reads back honestly)", () => {
    it("round-trips a valid count policy, flooring a fractional max", () => {
        expect(sanitizeNotificationRetention({mode: "count", max: 2000})).toEqual({mode: "count", max: 2000});
        expect(sanitizeNotificationRetention({mode: "count", max: 100.9})).toEqual({mode: "count", max: 100});
        expect(sanitizeNotificationRetention({mode: "count", max: 0})).toEqual({mode: "count", max: 0});
    });

    it('normalizes "all" regardless of the stored max', () => {
        expect(sanitizeNotificationRetention({mode: "all", max: 0})).toEqual({mode: "all", max: 0});
        expect(sanitizeNotificationRetention({mode: "all", max: 9999})).toEqual({mode: "all", max: 0});
    });

    it("reads anything malformed as the default — keep the newest 500", () => {
        expect(DEFAULT_NOTIFICATION_RETENTION).toEqual({mode: "count", max: 500});
        for (const bad of [null, undefined, "count", 42, [], {mode: "everything"}, {mode: "count"}, {mode: "count", max: -1}, {mode: "count", max: Number.NaN}, {mode: "count", max: "500"}, {mode: "counts", max: 500}, {}]) {
            expect(sanitizeNotificationRetention(bad)).toEqual({mode: "count", max: 500});
        }
    });
});

describe("mergeNotificationItems (hydration's newest-first union)", () => {
    it("unions groups sorted newest-first by timestamp", () => {
        const merged = mergeNotificationItems([
            [{id: "a", kind: "info", title: "A", at: 100}],
            [{id: "b", kind: "info", title: "B", at: 300}, {id: "c", kind: "info", title: "C", at: 200}],
        ]);
        expect(merged.map((i) => i.id)).toEqual(["b", "c", "a"]);
    });

    it("earlier groups win id collisions and ties keep the priority order", () => {
        const merged = mergeNotificationItems([
            [{id: "same", kind: "error", title: "in-memory", at: 50}],
            [{id: "same", kind: "info", title: "stored", at: 50}, {id: "other", kind: "info", title: "Other", at: 10}],
        ]);
        expect(merged).toHaveLength(2);
        expect(merged[0]!.title).toBe("in-memory");
        expect(merged[1]!.id).toBe("other");
    });

    it("returns a fresh list and never duplicates across a deep stack of groups", () => {
        const groups = Array.from({length: 20}, (_, g) =>
            Array.from({length: 30}, (_, i) => ({id: `id-${(g + i) % 40}`, kind: "info" as const, title: `T${g}-${i}`, at: 1000 - ((g + i) % 40)}))
        );
        const merged = mergeNotificationItems(groups);
        const ids = merged.map((i) => i.id);
        expect(new Set(ids).size).toBe(ids.length);
        expect(merged).toHaveLength(40);
        for (let i = 1; i < merged.length; i++) {
            expect(merged[i]!.at).toBeLessThanOrEqual(merged[i - 1]!.at);
        }
    });
});

describe("parseNotificationItems (the strict row schema)", () => {
    it("keeps valid rows and drops malformed ones", () => {
        const parsed = parseNotificationItems([
            {id: "a", kind: "run", title: "ok", at: 123},
            {id: "b", title: "no kind"}, // missing at.
            {id: "c", kind: "error", title: "zero at", at: 0}, // at must be > 0.
            {id: "d", kind: "error", title: "negative at", at: -5},
            "junk",
            null,
            {title: "no id", at: 9},
            {id: "e", kind: "bogus", title: "unknown kind coerces", at: 7},
            {id: "f", kind: "error", title: "with detail", detail: "kept", at: 8},
            {id: "g", kind: "error", title: "non-string detail", detail: 42, at: 9},
        ]);
        expect(parsed.map((i) => i.id)).toEqual(["a", "e", "f", "g"]);
        expect(parsed[1]!.kind).toBe("info");
        expect(parsed[2]!.detail).toBe("kept");
        expect(parsed[3]!.detail).toBeUndefined();
    });

    it("reads a non-array as empty", () => {
        expect(parseNotificationItems(undefined)).toEqual([]);
        expect(parseNotificationItems({items: []})).toEqual([]);
        expect(parseNotificationItems("nope")).toEqual([]);
    });
});
