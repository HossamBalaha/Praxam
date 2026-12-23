/**
 * search-history.test — the persisted recent-queries store's contract.
 *
 *  1. PUSH — every recorded query lands newest-first.
 *  2. DEDUPE — re-recording an existing query moves it back to the top,
 *     never a duplicate row.
 *  3. CAP — beyond SEARCH_HISTORY_MAX the oldest is evicted.
 *  4. REMOVE — a single query is forgotten wherever it sits.
 *  5. CLEAR — the list empties.
 *  6. PERSISTENCE — the store round-trips through localStorage with a
 *     stubbed window (the same pattern clipboard-history.test.ts uses),
 *     and a corrupt payload reads as empty.
 *
 * RUNNER NOTE: this file runs identically under vitest AND `bun test`
 * (see helpers/runner-compat.ts) — no module reset is needed because
 * every test drives the store through its own load/push functions.
 */
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {stubGlobal, unstubAllGlobals} from "./helpers/runner-compat";
import {
    clearSearchHistory,
    loadSearchHistory,
    pushSearchHistoryQuery,
    removeSearchHistoryQuery,
    SEARCH_HISTORY_KEY,
    SEARCH_HISTORY_MAX,
    searchHistoryReducer,
} from "@/lib/search-history";

// The localStorage stub backing the store.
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

beforeEach(() => {
    storage = makeLocalStorage();
    stubGlobal("window", {localStorage: storage});
});

afterEach(() => {
    unstubAllGlobals();
});

describe("search-history — the pure reducer contract", () => {
    it("pushes every query newest-first", () => {
        let list: readonly string[] = [];
        list = searchHistoryReducer(list, {type: "push", query: "heatmap"});
        list = searchHistoryReducer(list, {type: "push", query: "kmeans clusters"});
        expect(list).toEqual(["kmeans clusters", "heatmap"]);
    });

    it("dedupes a re-pushed query to the top, never a duplicate row", () => {
        let list: readonly string[] = [];
        for (const q of ["alpha", "beta", "gamma"]) {
            list = searchHistoryReducer(list, {type: "push", query: q});
        }
        list = searchHistoryReducer(list, {type: "push", query: "alpha"});
        expect(list).toEqual(["alpha", "gamma", "beta"]);
        expect(list.filter((x) => x === "alpha")).toHaveLength(1);
    });

    it("rejects empty and whitespace-only pushes without touching the list", () => {
        const list = ["one", "two"];
        expect(searchHistoryReducer(list, {type: "push", query: ""})).toBe(list);
        expect(searchHistoryReducer(list, {type: "push", query: "   "})).toBe(list);
        expect(list).toEqual(["one", "two"]);
    });

    it("caps the list at SEARCH_HISTORY_MAX, evicting the oldest", () => {
        let list: readonly string[] = [];
        for (let i = 1; i <= SEARCH_HISTORY_MAX + 3; i++) {
            list = searchHistoryReducer(list, {type: "push", query: `query-${i}`});
        }
        expect(list).toHaveLength(SEARCH_HISTORY_MAX);
        // Newest first, the three oldest queries evicted.
        expect(list[0]).toBe(`query-${SEARCH_HISTORY_MAX + 3}`);
        expect(list.includes("query-1")).toBe(false);
        expect(list.includes("query-2")).toBe(false);
        expect(list.includes("query-3")).toBe(false);
        expect(list.includes(`query-${SEARCH_HISTORY_MAX}`)).toBe(true);
    });

    it("removes a query wherever it sits", () => {
        const list = ["head", "middle", "tail"];
        expect(searchHistoryReducer(list, {type: "remove", query: "middle"})).toEqual(["head", "tail"]);
        expect(searchHistoryReducer(list, {type: "remove", query: "head"})).toEqual(["middle", "tail"]);
        // Removing something absent leaves the list untouched (same reference).
        expect(searchHistoryReducer(list, {type: "remove", query: "nope"})).toBe(list);
    });

    it("clears the whole list", () => {
        const list = ["a", "b", "c"];
        expect(searchHistoryReducer(list, {type: "clear"})).toEqual([]);
    });

    it("trims pushed queries before recording them", () => {
        const list = searchHistoryReducer([], {type: "push", query: "  padded  "});
        expect(list).toEqual(["padded"]);
    });
});

describe("search-history — the persisted store contract", () => {
    it("round-trips through localStorage newest-first", () => {
        pushSearchHistoryQuery("first");
        pushSearchHistoryQuery("second");
        pushSearchHistoryQuery("third");
        expect(loadSearchHistory()).toEqual(["third", "second", "first"]);
        // The persisted payload is the capped JSON array under the versioned key.
        expect(JSON.parse(storage.getItem(SEARCH_HISTORY_KEY)!)).toEqual(["third", "second", "first"]);
    });

    it("persists the dedupe + cap across a fresh load", () => {
        for (let i = 1; i <= SEARCH_HISTORY_MAX + 2; i++) {
            pushSearchHistoryQuery(`q-${i}`);
        }
        // A re-run of the very first query: it moves back to the top and
        // evicts the next-oldest instead of growing past the cap.
        pushSearchHistoryQuery("q-1");
        const loaded = loadSearchHistory();
        expect(loaded).toHaveLength(SEARCH_HISTORY_MAX);
        expect(loaded[0]).toBe("q-1");
        expect(loaded.includes("q-1")).toBe(true);
        expect(loaded.filter((x) => x === "q-1")).toHaveLength(1);
    });

    it("removes one persisted query and clears the store", () => {
        pushSearchHistoryQuery("keep");
        pushSearchHistoryQuery("drop-me");
        pushSearchHistoryQuery("also-keep");
        expect(removeSearchHistoryQuery("drop-me")).toEqual(["also-keep", "keep"]);
        expect(loadSearchHistory()).toEqual(["also-keep", "keep"]);

        clearSearchHistory();
        expect(loadSearchHistory()).toEqual([]);
        expect(JSON.parse(storage.getItem(SEARCH_HISTORY_KEY)!)).toEqual([]);
    });

    it("reads an empty list from a corrupt payload (safe parsing)", () => {
        storage.setItem(SEARCH_HISTORY_KEY, "{not json at all");
        expect(loadSearchHistory()).toEqual([]);

        storage.setItem(SEARCH_HISTORY_KEY, JSON.stringify({not: "an array"}));
        expect(loadSearchHistory()).toEqual([]);

        // A non-string row is dropped on load, the valid ones survive.
        storage.setItem(SEARCH_HISTORY_KEY, JSON.stringify(["real", 42, null]));
        expect(loadSearchHistory()).toEqual(["real"]);
    });

    it("reads an empty list with no window at all (SSR safety)", () => {
        unstubAllGlobals();
        expect(loadSearchHistory()).toEqual([]);
    });
});
