"use client";

/**
 * file-open-presence.ts — the cross-tab same-file guard (#40).
 *
 * Two browser tabs editing the SAME file share one server-side buffer
 * but nothing on the client told them about each other: both wrote,
 * both kept separate undo pools, and the loser's save silently
 * clobbered the winner's. This module is a tiny localStorage presence
 * registry: every tab announces the file it holds open (with a
 * heartbeat timestamp); opening a file that ANOTHER live tab already
 * holds returns that tab's identity so the page can warn once per
 * file.
 *
 * Shape (localStorage key "praxam.file-presence"):
 *   { "<folderSlug>/<fileSlug>": { tabId, name, at } , … }
 *
 * A record is LIVE while `at` is fresher than PRESENCE_TTL_MS; a tab
 * refreshes its own record on focus + every ANNOUNCE_MS while a file
 * is open, and sweeps dead records on every announce. Pure-ish and
 * unit-testable (the storage edge is injectable).
 */

/** How long a presence record stays live without a refresh. */
export const PRESENCE_TTL_MS = 15_000;
/** The announce cadence while a file is held open. */
export const ANNOUNCE_MS = 5_000;

export const PRESENCE_KEY = "praxam.file-presence";

export interface PresenceRecord {
    tabId: string;
    name: string;
    at: number;
}

export type PresenceMap = Record<string, PresenceRecord>;

/** Storage edge (injectable for tests). */
export interface PresenceStorage {
    read(): PresenceMap;
    write(map: PresenceMap): void;
}

/** The browser localStorage edge (fails closed to an empty map). */
export function browserPresenceStorage(): PresenceStorage {
    return {
        read(): PresenceMap {
            try {
                const raw = window.localStorage.getItem(PRESENCE_KEY);
                return raw ? (JSON.parse(raw) as PresenceMap) : {};
            } catch {
                return {};
            }
        },
        write(map: PresenceMap): void {
            try {
                window.localStorage.setItem(PRESENCE_KEY, JSON.stringify(map));
            } catch {
                /* quota / private mode — the guard silently disarms */
            }
        },
    };
}

/** Drop records older than the TTL (pure). */
export function sweepDeadRecords(map: PresenceMap, now: number): PresenceMap {
    const next: PresenceMap = {};
    for (const [key, rec] of Object.entries(map)) {
        if (rec && typeof rec.at === "number" && now - rec.at <= PRESENCE_TTL_MS) {
            next[key] = rec;
        }
    }
    return next;
}

/** Announce THIS tab's hold on a file (writes the heartbeat). */
export function announceFileOpen(
    storage: PresenceStorage,
    fileKey: string,
    tab: { tabId: string; name: string },
    now: number
): void {
    const map = sweepDeadRecords(storage.read(), now);
    map[fileKey] = {tabId: tab.tabId, name: tab.name, at: now};
    storage.write(map);
}

/** Remove THIS tab's hold (tab close / file switch). */
export function announceFileClose(storage: PresenceStorage, fileKey: string, tabId: string): void {
    const map = storage.read();
    if (map[fileKey]?.tabId === tabId) {
        delete map[fileKey];
        storage.write(map);
    }
}

/** Does ANOTHER live tab hold this file open? Returns its name (or
 *  null). Own records never count. Pure. */
export function otherTabHoldsFile(
    map: PresenceMap,
    fileKey: string,
    ownTabId: string,
    now: number
): string | null {
    const rec = map[fileKey];
    if (!rec || rec.tabId === ownTabId) return null;
    if (now - rec.at > PRESENCE_TTL_MS) return null;
    return rec.name || "another tab";
}
