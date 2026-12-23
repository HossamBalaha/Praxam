/**
 * search-history — the persisted recent-queries list behind the
 * Find-in-Files surface (search-dialog.tsx), the mirror of the
 * recent-FILES list that has always lived in that component.
 *
 * The reducer itself is PURE (push / remove / clear) so the whole
 * contract is unit-testable without a window:
 *
 *   ▸ push — newest first, deduplicated on the exact query (a re-run
 *     moves it back to the top, never a duplicate row);
 *   ▸ cap — at most SEARCH_HISTORY_MAX entries (8) survive, the
 *     oldest evicted first;
 *   ▸ remove — drops one query wherever it sits;
 *   ▸ clear — empties the list.
 *
 * Persistence follows the same safe-parsing contract as the dialog's
 * own recent-scripts store: every storage access is wrapped, a corrupt
 * or missing payload reads as an empty list, and a blocked/quota-full
 * write is ignored (the in-session list still works).
 */
import {STORAGE_PREFIX} from "@/lib/config";

/** The versioned storage key (the praxam.* naming — see
 *  lib/storage-migrations.ts for the registry this key family uses;
 *  a brand-new key with no predecessor has no rename to migrate, so
 *  no row is registered there). */
export const SEARCH_HISTORY_KEY = `${STORAGE_PREFIX}.search-history.v1`;

/** How many queries the chips row shows / keeps. */
export const SEARCH_HISTORY_MAX = 8;

/** One history action — the pure reducer's input. */
export type SearchHistoryAction =
    | { type: "push"; query: string }
    | { type: "remove"; query: string }
    | { type: "clear" };

/** The pure history reducer. Always returns a NEW array (except the
 *  no-op branches, which return the input reference unchanged) so a
 *  React `setState(next)` never re-renders on a rejected push. */
export function searchHistoryReducer(
    list: readonly string[],
    action: SearchHistoryAction
): readonly string[] {
    switch (action.type) {
        case "push": {
            const q = action.query.trim();
            // An empty/whitespace query is never worth remembering, and a
            // query identical to the newest entry is a re-run of the same
            // search — both leave the list untouched.
            if (!q || list[0] === q) return list;
            return [q, ...list.filter((x) => x !== q)].slice(0, SEARCH_HISTORY_MAX);
        }
        case "remove":
            if (!list.includes(action.query)) return list;
            return list.filter((x) => x !== action.query);
        case "clear":
            return [];
    }
}

/** Read the persisted list (newest first). Safe: a missing, corrupt or
 *  non-array payload — or no window at all — reads as empty. */
export function loadSearchHistory(): string[] {
    if (typeof window === "undefined") return [];
    try {
        const raw = window.localStorage.getItem(SEARCH_HISTORY_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) return [];
        // Per-entry hygiene: only string rows survive, capped.
        return parsed
            .filter((x): x is string => typeof x === "string" && x.trim().length > 0)
            .slice(0, SEARCH_HISTORY_MAX);
    } catch {
        return [];
    }
}

/** Persist the list (best-effort — a blocked storage keeps the
 *  in-session copy working). */
export function saveSearchHistory(list: readonly string[]): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(
            SEARCH_HISTORY_KEY,
            JSON.stringify(list.slice(0, SEARCH_HISTORY_MAX))
        );
    } catch { /* quota or private mode — ignore */
    }
}

/** Record one query (dedupe + cap on the way in). Returns the new list. */
export function pushSearchHistoryQuery(query: string): string[] {
    const next = searchHistoryReducer(loadSearchHistory(), {type: "push", query});
    saveSearchHistory(next);
    return [...next];
}

/** Forget one query. Returns the new list. */
export function removeSearchHistoryQuery(query: string): string[] {
    const next = searchHistoryReducer(loadSearchHistory(), {type: "remove", query});
    saveSearchHistory(next);
    return [...next];
}

/** Empty the history. */
export function clearSearchHistory(): void {
    saveSearchHistory([]);
}
