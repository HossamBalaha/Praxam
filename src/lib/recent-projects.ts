"use client";

import {STORAGE_PREFIX} from "@/lib/config";

/** Recent-projects store — the MRU list of projects Praxam itself
 * opened (select / create / upload / deep link / restore). Distinct
 * from the registered-projects list: a project only appears here
 * after Praxam actually opened it, and the list is ordered by
 * recency, newest first (File ▸ Recent Projects). */

const KEY = `${STORAGE_PREFIX}.recent-projects`;
/** How many entries survive — the File menu shows at most this many. */
const MAX_RECENT = 10;

export interface RecentProjectEntry {
    /** Absolute project path (the value File ▸ Open Project expects). */
    path: string;
    /** Display name — the path's basename ("python_scripts" for the
     * default project). */
    name: string;
    /** When Praxam last opened it (epoch ms). */
    at: number;
}

/** Derive the display name from a filesystem path. */
function nameFromPath(path: string): string {
    const trimmed = path.replace(/[\\/]+$/, "");
    const base = trimmed.split(/[\\/]/).pop() ?? "";
    return base || trimmed || "project";
}

/** Read the list, newest first. Damaged storage yields an empty list. */
export function readRecentProjects(): RecentProjectEntry[] {
    if (typeof window === "undefined") return [];
    try {
        const raw = window.localStorage.getItem(KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) return [];
        const entries: RecentProjectEntry[] = [];
        for (const e of parsed) {
            if (typeof e !== "object" || e === null) continue;
            const rec = e as Record<string, unknown>;
            if (typeof rec.path !== "string" || !rec.path.trim()) continue;
            entries.push({
                path: rec.path,
                name: typeof rec.name === "string" && rec.name ? rec.name : nameFromPath(rec.path),
                at: typeof rec.at === "number" && Number.isFinite(rec.at) ? rec.at : 0,
            });
        }
        // Sort newest first and cap.
        return entries.sort((a, b) => b.at - a.at).slice(0, MAX_RECENT);
    } catch {
        return [];
    }
}

/** Record that Praxam just opened a project (deduped, newest first).
 * Returns the updated list so callers can setState directly. */
export function pushRecentProject(path: string, name?: string): RecentProjectEntry[] {
    const clean = path.trim();
    if (!clean || typeof window === "undefined") return readRecentProjects();
    const now = Date.now();
    const next: RecentProjectEntry[] = [
        {path: clean, name: name?.trim() || nameFromPath(clean), at: now},
        ...readRecentProjects().filter((e) => e.path !== clean),
    ].slice(0, MAX_RECENT);
    try {
        window.localStorage.setItem(KEY, JSON.stringify(next));
    } catch {
        /* quota — the list stays in-memory for this session only */
    }
    return next;
}

/** Drop the whole list (File ▸ Recent Projects ▸ Clear). */
export function clearRecentProjects(): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.removeItem(KEY);
    } catch {
        /* ignore */
    }
}
