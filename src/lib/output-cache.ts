/**
 * Per-script output cache — stores the last run result for each
 * (folder, file) pair so the UI can restore it when the user
 * re-selects that script.
 *
 * Stored in localStorage (capped at MAX_ENTRIES). Each entry includes
 * the run result + a timestamp so the UI can show "cached · 2m ago".
 *
 * SIZE DISCIPLINE (the explorer-freeze fix): a long-running script can
 * emit megabytes of stdout; caching that verbatim made every
 * file-selection re-parse (and re-stringify) a multi-megabyte blob on
 * the main thread — the explorer tree stopped responding to
 * collapse/expand while that churn ran. Every entry is now TRIMMED to
 * MAX_ENTRY_CHARS (the tail keeps a truncation marker), the parsed map
 * is cached in memory so reads do not JSON.parse on every click, and a
 * quota failure retries after dropping the oldest entries.
 */
import {STORAGE_PREFIX} from "@/lib/config";
import type {RunResult} from "@/components/output-panel";

const CACHE_KEY = `${STORAGE_PREFIX}.output-cache`;
const MAX_ENTRIES = 200;
/** Per-entry output ceiling — stdout + stderr combined. */
const MAX_ENTRY_CHARS = 100_000;
/** Suffix appended when an entry's output was trimmed. */
const TRIM_MARKER = `\n… [output trimmed to ${MAX_ENTRY_CHARS} characters for caching]`;

export interface CachedRun {
    /** ISO timestamp of when the run finished. */
    cachedAt: number;
    /** Folder slug. */
    folderSlug: string;
    /** File slug. */
    fileSlug: string;
    /** Folder display name (for the UI). */
    folderName: string;
    /** File display name. */
    fileName: string;
    /** The run result (output trimmed to MAX_ENTRY_CHARS). */
    result: RunResult;
}

type CacheMap = Record<string, CachedRun>; // key = `${folderSlug}/${fileSlug}`

/** In-memory mirror of the parsed map — one JSON.parse per process
 * instead of one per getCachedRun call. Invalidated on every write. */
let memoryMap: CacheMap | null = null;

/** Trim one run result's output fields down to the ceiling, marking
 * the cut so the UI can say "output was trimmed for caching". */
function trimResult(result: RunResult): RunResult {
    const stdoutLen = result.stdout?.length ?? 0;
    const stderrLen = result.stderr?.length ?? 0;
    // Already within the budget — keep the result untouched.
    if (stdoutLen + stderrLen <= MAX_ENTRY_CHARS) {
        return result;
    }
    // Keep whichever side is smaller intact and trim the larger one to
    // the remaining budget — the combined output never exceeds the cap.
    let stdout = result.stdout ?? "";
    let stderr = result.stderr ?? "";
    if (stderrLen <= stdoutLen) {
        const budget = Math.max(0, MAX_ENTRY_CHARS - stderrLen);
        stdout = stdout.slice(0, budget) + TRIM_MARKER;
    } else {
        const budget = Math.max(0, MAX_ENTRY_CHARS - stdoutLen);
        stderr = stderr.slice(0, budget) + TRIM_MARKER;
    }
    return {...result, stdout, stderr};
}

function readAll(): CacheMap {
    if (memoryMap !== null) return memoryMap;
    if (typeof window === "undefined") return {};
    try {
        const raw = window.localStorage.getItem(CACHE_KEY);
        if (!raw) {
            memoryMap = {};
            return memoryMap;
        }
        memoryMap = JSON.parse(raw) as CacheMap;
        // A corrupted-but-valid-JSON value (a bare number/string/array)
        // would make later map[key] writes throw on the primitive — park
        // the empty map instead so cacheRun never crashes after a run.
        if (!memoryMap || typeof memoryMap !== "object" || Array.isArray(memoryMap)) {
            memoryMap = {};
        }
        return memoryMap;
    } catch {
        // MEMOIZE THE CORRUPT STATE — the old catch returned a fresh {}
        // WITHOUT caching it, so every subsequent read re-parsed the
        // same corrupt multi-MB localStorage blob on the main thread
        // (once per click). Parking the empty result in memoryMap makes
        // the failure sticky and cheap; the next successful write
        // replaces the map wholesale.
        memoryMap = {};
        return memoryMap;
    }
}

function writeAll(map: CacheMap) {
    if (typeof window === "undefined") return;
    // Cap by recency — keep the newest MAX_ENTRIES.
    const entries = Object.values(map).sort((a, b) => b.cachedAt - a.cachedAt);
    const kept = entries.slice(0, MAX_ENTRIES);
    const next: CacheMap = {};
    for (const e of kept) {
        next[`${e.folderSlug}/${e.fileSlug}`] = e;
    }
    try {
        window.localStorage.setItem(CACHE_KEY, JSON.stringify(next));
        memoryMap = next;
    } catch {
        /* quota exceeded — drop the OLDEST quarter and retry once, so a
         * giant entry cannot wedge the cache into permanent failure. */
        const shrunk: CacheMap = {};
        for (const e of kept.slice(0, Math.max(1, Math.floor(kept.length * 0.75)))) {
            shrunk[`${e.folderSlug}/${e.fileSlug}`] = e;
        }
        try {
            window.localStorage.setItem(CACHE_KEY, JSON.stringify(shrunk));
            memoryMap = shrunk;
        } catch {
            /* still over quota — give up silently, the memory map keeps
             * serving reads for this session. */
        }
    }
}

/** Cache a run result for later restoration (output trimmed). */
export function cacheRun(entry: Omit<CachedRun, "cachedAt">): void {
    const map = readAll();
    map[`${entry.folderSlug}/${entry.fileSlug}`] = {
        ...entry,
        // Trim BEFORE caching so the stored entry is bounded.
        result: trimResult(entry.result),
        cachedAt: Date.now(),
    };
    writeAll(map);
}

/** Look up a cached run for the given (folder, file) pair (no
 * JSON.parse — the in-memory map answers directly). */
export function getCachedRun(
    folderSlug: string,
    fileSlug: string
): CachedRun | null {
    const map = readAll();
    return map[`${folderSlug}/${fileSlug}`] ?? null;
}

/** Clear the entire cache (also resets the in-memory mirror). */
export function clearCache(): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.removeItem(CACHE_KEY);
    } catch {
        /* ignore */
    }
    memoryMap = {};
}
