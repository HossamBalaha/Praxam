/**
 * tab-session — dedicated persistence for the EDITOR-TAB session
 * (open tabs + active tab + caret line).
 *
 * final: this document USED to live at the same localStorage key
 * as the workspace LAYOUT snapshot ("praxam.session", owned by
 * workspace-session.ts) — two different shapes, one key, last writer
 * wins. The tab save (500 ms debounce after every tab change) and the
 * layout saves (split panes, bottom panel, dirty buffers every 4 s,
 * terminal/console session ids) silently clobbered each other, so which
 * one "restored" after a reload depended on whichever wrote last. The
 * tab session now has its OWN key — "<prefix>.session.tabs" — and a
 * one-time migration moves a legacy tab-shaped document (has `tabs`,
 * no `version`) out of the shared key WITHOUT touching a valid layout
 * snapshot.
 *
 * The launch itself stays CLEAN (nothing auto-opens); the document is
 * read on demand — the welcome card's "Reopen last session" button and
 * page.tsx's restoreSavedSession().
 */

import {STORAGE_PREFIX} from "@/lib/config";

/** The dedicated tab-session key (final). */
const TAB_SESSION_KEY = `${STORAGE_PREFIX}.session.tabs`;
/** The LEGACY shared key — layout snapshot territory now; only read
 *  once for the migration below. */
const LEGACY_SHARED_KEY = `${STORAGE_PREFIX}.session`;

/** The persisted tab-session document. */
export interface TabSessionDocument {
    /** The open editor tabs (folder/file slugs + display names). */
    tabs: Array<{
        folderSlug: string;
        fileSlug: string;
        fileName: string;
        folderName: string;
    }>;
    /** The active tab's id ("folderSlug/fileSlug"), null when none. */
    activeId?: string | null;
    /** The caret line of the active tab (for the post-restore jump). */
    caretLine?: number | null;
    /** When the document was written (ms epoch). */
    savedAt?: number;
}

/** Whether a raw parsed document looks like a TAB session (the legacy
 *  shared key could equally hold the LAYOUT snapshot — keyed by
 *  `version`, never by `tabs`). */
function isTabShaped(parsed: unknown): parsed is TabSessionDocument {
    if (!parsed || typeof parsed !== "object") return false;
    const doc = parsed as { tabs?: unknown; version?: unknown };
    return Array.isArray(doc.tabs) && doc.version === undefined;
}

/** One-time migration flag (module scope — runs once per page load). */
let migrated = false;

/** Move a legacy tab document from the shared key to the dedicated key.
 *  Best-effort: any error simply leaves things as they were. */
function migrateLegacyTabSession(): void {
    if (migrated || typeof window === "undefined") return;
    migrated = true;
    try {
        if (window.localStorage.getItem(TAB_SESSION_KEY) !== null) return;
        const raw = window.localStorage.getItem(LEGACY_SHARED_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw) as unknown;
        if (isTabShaped(parsed)) {
            // Copy the tab document to its own key; the shared key is left
            // alone — the layout snapshot (if any) was already destroyed
            // by the legacy writes, and writing anything else now could
            // only clobber fresh layout data.
            window.localStorage.setItem(TAB_SESSION_KEY, JSON.stringify(parsed));
        }
    } catch {
        /* unreadable legacy document — nothing to migrate */
    }
}

/** Read the tab-session document (null when absent/unreadable). Runs
 *  the one-time legacy migration first, so the very first read after
 *  updating sees the pre-update session. */
export function readTabSession(): TabSessionDocument | null {
    if (typeof window === "undefined") return null;
    migrateLegacyTabSession();
    try {
        const raw = window.localStorage.getItem(TAB_SESSION_KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as unknown;
        if (!isTabShaped(parsed)) return null;
        return parsed;
    } catch {
        return null;
    }
}

/** The number of tabs in the saved session (0 = nothing to reopen) —
 *  the welcome card's affordance check. */
export function savedTabSessionCount(): number {
    const doc = readTabSession();
    return doc ? doc.tabs.length : 0;
}

/** Persist the tab-session document (best-effort; quota errors are
 *  ignored, same as every other localStorage writer in the app). */
export function writeTabSession(doc: TabSessionDocument): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(TAB_SESSION_KEY, JSON.stringify(doc));
    } catch {
        /* quota exceeded — ignore */
    }
}
