/**
 * file-age-lens.ts — pure bucketing for the explorer's file-age lens
 * (the Git timeline view's "file-age" tint). Pure date math only —
 * unit-tested without a DOM (file-age-lens.test.ts).
 */

export type AgeBucket = "day" | "week" | "month" | "halfyear" | "ancient" | "never";

/** The bucket thresholds (ms). */
export const AGE_BOUNDS: Readonly<Record<Exclude<AgeBucket, "never">, number>> = {
    day: 24 * 3600 * 1000,
    week: 7 * 24 * 3600 * 1000,
    month: 30 * 24 * 3600 * 1000,
    halfyear: 182 * 24 * 3600 * 1000,
    ancient: Number.POSITIVE_INFINITY,
};

/** Bucket a last-commit timestamp (unix SECONDS) against now. */
export function ageBucket(tsSec: number | null | undefined, nowMs: number): AgeBucket {
    if (typeof tsSec !== "number" || !Number.isFinite(tsSec)) return "never";
    const age = nowMs - tsSec * 1000;
    if (age < 0) return "day"; // future-dated commit clocks — freshest bucket
    if (age <= AGE_BOUNDS.day) return "day";
    if (age <= AGE_BOUNDS.week) return "week";
    if (age <= AGE_BOUNDS.month) return "month";
    if (age <= AGE_BOUNDS.halfyear) return "halfyear";
    return "ancient";
}

/** Human "3d ago" style label for a bucket. */
export function ageBucketLabel(bucket: AgeBucket): string {
    switch (bucket) {
        case "day": return "< 1d";
        case "week": return "< 7d";
        case "month": return "< 30d";
        case "halfyear": return "< 6mo";
        case "ancient": return "6mo+";
        case "never": return "never committed";
    }
}

/** The tint class for the row's clock dot + name. */
export function ageBucketColor(bucket: AgeBucket): string {
    switch (bucket) {
        case "day": return "text-emerald-500";
        case "week": return "text-lime-500";
        case "month": return "text-amber-500";
        case "halfyear": return "text-orange-500";
        case "ancient": return "text-rose-500";
        case "never": return "text-zinc-400";
    }
}

/** Compact relative age ("3d ago", "2mo ago") for tooltips. */
export function relativeAge(tsSec: number, nowMs: number): string {
    const ms = Math.max(0, nowMs - tsSec * 1000);
    const minutes = Math.floor(ms / 60_000);
    if (minutes < 60) return `${Math.max(1, minutes)}m ago`;
    const hours = Math.floor(minutes / 60);
    if (hours < 24) return `${hours}h ago`;
    const days = Math.floor(hours / 24);
    if (days < 30) return `${days}d ago`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${months}mo ago`;
    return `${Math.floor(months / 12)}y ago`;
}

/** One path's last-commit info — the record shape the
 *  /api/git-file-ages route returns (and the gitFileAges map holds). */
export interface FileAgeInfo {
    /** Unix seconds. */
    ts: number;
    author: string;
    subject: string;
}

/** Build the git lookup key for one explorer FILE row — the map key the
 *  gitFileAges (and gitStatusMap) records use. Git paths are relative to
 *  the scripts root, and a tree file's `path` is relative to its FOLDER
 *  (including any nested subfolders), so a regular folder's key is
 *  `${folderName}/${path}`. The synthetic PROJECT-ROOT entry's files sit
 *  directly in the root, so their key is the bare path. Rows without a
 *  path fall back to the bare name (path === name at a folder root). */
export function gitAgeKey(
    folderName: string,
    file: {name: string; path?: string},
    isRoot?: boolean
): string {
    const p = file.path || file.name;
    return isRoot ? p : `${folderName}/${p}`;
}

/** Aggregate a folder/subfolder row's age: the MEDIAN last-commit ts of
 *  the descendant files that HAVE ages. Never-committed files are
 *  ignored by the median; when NO file has an age the aggregate is null
 *  (the row renders no dot). `count` is the median's population — the
 *  "N files" the row's tooltip reports. */
export function aggregateMedianAge(
    ages: Array<number | null | undefined>
): {ts: number; count: number} | null {
    const list: number[] = [];
    for (const a of ages) {
        if (typeof a === "number" && Number.isFinite(a)) list.push(a);
    }
    if (list.length === 0) return null;
    list.sort((a, b) => a - b);
    const mid = Math.floor(list.length / 2);
    const ts =
        list.length % 2 === 1
            ? list[mid]
            : Math.round((list[mid - 1] + list[mid]) / 2);
    return {ts, count: list.length};
}

/** "Sort by last commit" comparator: ts DESCENDING (newest first) with
 *  `dir` = 1 flipping to oldest-first, never-committed (null/undefined)
 *  files ALWAYS last, and equal timestamps broken by name so the order
 *  is stable (the alpha fallback). */
export function compareByLastCommit(
    aTs: number | null | undefined,
    bTs: number | null | undefined,
    aName: string,
    bName: string,
    dir: number = -1
): number {
    const av = typeof aTs === "number" && Number.isFinite(aTs) ? aTs : null;
    const bv = typeof bTs === "number" && Number.isFinite(bTs) ? bTs : null;
    if (av === null && bv === null) {
        return aName.localeCompare(bName, "en", {sensitivity: "base"}) * dir;
    }
    // Never-committed files sink to the bottom in BOTH directions.
    if (av === null) return 1;
    if (bv === null) return -1;
    // dir = -1 (the default, "descending") → newest first; dir = 1 →
    // oldest first — matching the Ascending/Descending menu titles.
    if (av !== bv) return (av - bv) * dir;
    return aName.localeCompare(bName, "en", {sensitivity: "base"}) * dir;
}
