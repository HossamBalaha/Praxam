/**
 * storage-migrations.ts — the GENERAL MIGRATION STORY for praxam.*
 * localStorage keys.
 *
 * Every key rename used to be an ad-hoc one-off read fallback buried in
 * its consumer ("read the new key, else the old key"), which only works
 * while BOTH code paths stay wired and silently rots once the fallback
 * is cleaned up. This module is the registry those renames belong to:
 * ONE versioned, ordered table of {from → to} moves, applied ONCE per
 * boot (guarded by a version stamp), each move only when the SOURCE
 * holds a value and the TARGET does not — forward-only, never
 * overwriting newer data.
 *
 * The table is append-only: a future rename appends its row and bumps
 * the version; the runner then re-scans once. Pure and unit-tested
 * (__tests__/storage-migrations.test.ts) with a Map-backed Storage
 * stub; the boot wiring (theme-provider) calls it once per session.
 */
import * as React from "react";

/** One key move. `transform` maps the old value to the new shape (the
 *  identity by default); returning null DROPS the value (an unreadable
 *  or obsolete payload is removed, not copied). A HEALING row sets
 *  `drop: true` — the source is DELETED unconditionally (the normal
 *  "never clobber the target" guard must not save a stale twin). */
export interface StorageMigration {
    from: string;
    to: string;
    transform?: (raw: string) => string | null;
    /** Healing row: delete the source, ignoring the target's state. */
    drop?: boolean;
    note: string;
}

/** The runner's version stamp (praxam.storageMigrations). Bump when the
 *  table gains rows — the one-time pass re-runs on the next boot. */
export const STORAGE_MIGRATION_VERSION = 2;

/** Clamp + box the legacy output-zoom scalar into the per-tab shape. */
function legacyOutputZoomToTabs(raw: string): string | null {
    const legacy = Number(raw);
    if (!Number.isFinite(legacy) || legacy < 0.6 || legacy > 2.5) return null;
    return JSON.stringify({output: legacy});
}

/** HEALING DROP — the v1 rows for bookmarks/plots/schedules/session were
 * directed OPPOSITE to their consumers: the table moved the LIVE
 * praxam.X value INTO the legacy praxam.X.v1 key, the consumer's
 * legacy-fallback then copied it back to the canonical key, and the
 * frozen .v1 twin stayed forever — a later "clear" (which removes only
 * the canonical key) resurrected the pre-upgrade data on the next load
 * from the twin. These rows DELETE the stale twins: the value they hold
 * was either already copied into the canonical key (the live case) or
 * deliberately cleared by the user (the resurrect case) — in both, the
 * twin is garbage. The drop runs only when the source exists, so fresh
 * installs see nothing at all. */
function dropAlways(): string | null {
    return null;
}

/** The healing rows share one shape — a stale twin to delete. */
function healingRow(from: string, to: string, note: string): StorageMigration {
    return {from, to, drop: true, transform: dropAlways, note};
}

/** The registry — every known praxam.* key rename, ordered. */
export const STORAGE_MIGRATIONS: readonly StorageMigration[] = [
    {
        from: "praxam.outputZoom",
        to: "praxam.outputZoomTabs",
        transform: legacyOutputZoomToTabs,
        note: "The panel-wide scalar zoom became the PER-BOTTOM-TAB map (output / console each keep theirs).",
    },
    {
        // HEALING (see dropAlways): the v1 row moved the LIVE key into
        // the legacy .v1 twin; this row removes the stale twin for good.
        ...healingRow(
            "praxam.bookmarks.v1",
            "praxam.bookmarks",
            "Removes the stale legacy bookmark twin left by the v1 migration pass (the canonical praxam.bookmarks key already holds the value)."
        ),
    },
    {
        ...healingRow(
            "praxam.plots.v1",
            "praxam.plots",
            "Removes the stale legacy plot-history twin left by the v1 migration pass (deleted plots were resurrecting from it)."
        ),
    },
    {
        ...healingRow(
            "praxam.schedules.v1",
            "praxam.schedules",
            "Removes the stale legacy schedule twin left by the v1 migration pass (the canonical key already holds the value)."
        ),
    },
    {
        ...healingRow(
            "praxam.session.v1",
            "praxam.session",
            "Removes the stale legacy session-restore twin left by the v1 migration pass (a cleared session was resurrecting from it)."
        ),
    },
    {
        from: "praxam.profileColWidths",
        to: "praxam.profileColWidths.v1",
        note: "The profiler's column widths moved to a versioned key.",
    },
];

/** The runner's guard key. */
const GUARD_KEY = "praxam.storageMigrations";

export interface MigrationOutcome {
    /** False when the version stamp says this boot needed no pass. */
    ran: boolean;
    /** How many keys moved to their new home. */
    moved: number;
    /** How many stale payloads were dropped (transform returned null). */
    dropped: number;
}

/** Apply the registry once — forward-only (source present + target
 *  absent). Never throws: a blocked/broken storage reports a no-run. */
export function migrateLocalStorage(
    store: Pick<Storage, "getItem" | "setItem" | "removeItem">
): MigrationOutcome {
    try {
        const stamp = store.getItem(GUARD_KEY);
        if (stamp !== null && Number(stamp) >= STORAGE_MIGRATION_VERSION) {
            return {ran: false, moved: 0, dropped: 0};
        }
        let moved = 0;
        let dropped = 0;
        for (const m of STORAGE_MIGRATIONS) {
            const raw = store.getItem(m.from);
            if (raw === null) continue; // nothing at the old home
            // A HEALING row deletes its source unconditionally — the
            // "newer data wins" guard is exactly what must NOT apply
            // (the stale twin sits next to a live canonical key and
            // must go either way).
            if (m.drop === true) {
                store.removeItem(m.from);
                dropped += 1;
                continue;
            }
            if (store.getItem(m.to) !== null) continue; // newer data wins
            const next = m.transform ? m.transform(raw) : raw;
            if (next === null) {
                store.removeItem(m.from);
                dropped += 1;
            } else {
                store.setItem(m.to, next);
                store.removeItem(m.from);
                moved += 1;
            }
        }
        store.setItem(GUARD_KEY, String(STORAGE_MIGRATION_VERSION));
        return {ran: true, moved, dropped};
    } catch {
        // Storage blocked (private mode) or quota exceeded — the app
        // reads every feature's own fallback either way.
        return {ran: false, moved: 0, dropped: 0};
    }
}

/** ONE boot pass, React-side — the root providers mount this; the
 *  runner's guard makes it a genuine no-op after the first visit. */
export function useLocalStorageMigrations(): void {
    React.useEffect(() => {
        if (typeof window === "undefined") return;
        migrateLocalStorage(window.localStorage);
    }, []);
}
