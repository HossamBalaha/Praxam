/**
 * console-scrollback — the F5-survival scrollback for the persistent
 * Python console (the "executed code" half of the refresh-state bug).
 *
 * The kernel session itself already survives a reload (the server keeps
 * the process; the panel re-adopts the stored session id), and the
 * input history (↑ recall) was already persisted — but the VISIBLE
 * scrollback (the echoed In[N] lines and their Out[N] results) lived
 * only in component state, so a refresh landed on an empty Console tab
 * even though every variable was still alive. This module is the single
 * debounced snapshot the Console panel writes and reads: capped
 * entries + the kernel session id + the mirrored In[N] counter, so a
 * reload lands on the SAME scrollback and (when the kernel survived)
 * numbering continues instead of restarting at 1.
 *
 * Storage: localStorage "<prefix>.console.scrollback" — small, JSON,
 * entries capped by count AND per-text size; a corrupted or oversized
 * document is dropped wholesale (a fresh console is always usable).
 */

import {STORAGE_PREFIX} from "@/lib/config";

/** The persisted entry — the panel's ConsoleEntry minus the render id. */
export interface ConsoleScrollbackEntry {
    kind: "in" | "out" | "err" | "sys" | "figure";
    text?: string;
    /** Submission counter for the In [N] prompt ("in" entries). */
    exec?: number;
    /** Figure entries: the served figure url + name. */
    url?: string;
    name?: string;
}

/** The persisted scrollback document. */
export interface ConsoleScrollbackDoc {
    entries: ConsoleScrollbackEntry[];
    /** The kernel session id the scrollback belongs to (null when no
     *  kernel was ever started). Used to decide whether the mirrored
     *  In[N] counter is still valid after a reload. */
    sessionId: string | null;
    /** The mirrored kernel submission counter at save time. */
    execCount: number;
    /** When the document was written (ms epoch). */
    savedAt: number;
}

const KEY = `${STORAGE_PREFIX}.console.scrollback`;

/** How many entries ride the snapshot (the panel renders at most 800). */
const MAX_ENTRIES = 300;
/** Per-entry text cap — keeps a runaway print from evicting the rest
 *  of the scrollback (or the quota). Longer texts are truncated with a
 *  visible marker, exactly like the render-side tail cap. */
const MAX_TEXT = 4000;
/** Figure url/name caps (defensive — server-built strings). */
const MAX_URL = 512;
const MAX_NAME = 200;

const KINDS = new Set(["in", "out", "err", "sys", "figure"]);

/** Only same-origin-served or absolute http(s) figure urls may render — a
 * crafted localStorage document must never inject a javascript:/data: href
 * into the panel (the module's own sanitization contract). */
function isSafeFigureUrl(url: string): boolean {
    if (url.startsWith("/api/")) return true;
    try {
        const parsed = new URL(url);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
        return false;
    }
}

function clampString(v: unknown, max: number): string | undefined {
    if (typeof v !== "string") return undefined;
    if (v.length <= max) return v;
    // The documented contract — "longer texts are truncated with a visible
    // marker" — the restored entry shows an ellipsis prefix so the head's
    // loss is visible, never silent.
    return "\u2026" + v.slice(v.length - max + 1);
}

/** Sanitize a raw parsed entry (unknown kinds, oversized fields and
 *  shape violations are dropped — never persist what cannot render). */
function sanitizeEntry(raw: unknown): ConsoleScrollbackEntry | null {
    if (!raw || typeof raw !== "object") return null;
    const e = raw as Record<string, unknown>;
    if (typeof e.kind !== "string" || !KINDS.has(e.kind)) return null;
    const out: ConsoleScrollbackEntry = {kind: e.kind as ConsoleScrollbackEntry["kind"]};
    if (e.kind === "figure") {
        if (typeof e.url !== "string" || e.url.length === 0) return null;
        if (!isSafeFigureUrl(e.url)) return null;
        out.url = e.url.slice(0, MAX_URL);
        if (typeof e.name === "string" && e.name.length > 0) out.name = e.name.slice(0, MAX_NAME);
        return out;
    }
    if (e.kind === "in") {
        if (typeof e.text !== "string" || e.text.length === 0) return null;
        out.text = clampString(e.text, MAX_TEXT);
        if (typeof e.exec === "number" && Number.isFinite(e.exec) && e.exec > 0) {
            out.exec = Math.floor(e.exec);
        }
        return out;
    }
    if (typeof e.text !== "string" || e.text.length === 0) return null;
    out.text = clampString(e.text, MAX_TEXT);
    return out;
}

/** Read the persisted scrollback (null when absent/unreadable). */
export function readConsoleScrollback(): ConsoleScrollbackDoc | null {
    if (typeof window === "undefined") return null;
    try {
        const raw = window.localStorage.getItem(KEY);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<ConsoleScrollbackDoc>;
        if (!Array.isArray(parsed.entries)) return null;
        const entries = parsed.entries
            .map(sanitizeEntry)
            .filter((e): e is ConsoleScrollbackEntry => !!e)
            .slice(-MAX_ENTRIES);
        return {
            entries,
            sessionId:
                typeof parsed.sessionId === "string" && parsed.sessionId.length > 0 && parsed.sessionId.length <= 128
                    ? parsed.sessionId
                    : null,
            execCount:
                typeof parsed.execCount === "number" && Number.isFinite(parsed.execCount) && parsed.execCount >= 0
                    ? Math.floor(parsed.execCount)
                    : 0,
            savedAt: typeof parsed.savedAt === "number" && Number.isFinite(parsed.savedAt) ? parsed.savedAt : 0,
        };
    } catch {
        return null;
    }
}

/** Persist the scrollback (best-effort; quota errors are ignored — the
 *  console stays usable, the snapshot is just lost). */
export function writeConsoleScrollback(doc: ConsoleScrollbackDoc): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(
            KEY,
            JSON.stringify({
                entries: doc.entries.slice(-MAX_ENTRIES),
                sessionId: doc.sessionId ?? null,
                execCount: doc.execCount,
                savedAt: Date.now(),
            })
        );
    } catch {
        /* quota exceeded — the scrollback stays session-only */
    }
}

/** Drop the persisted scrollback (the panel's Clear button — the
 *  session state itself is kept, but a reload must not resurrect what
 *  the user erased). */
export function clearConsoleScrollback(): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.removeItem(KEY);
    } catch {
        /* ignore */
    }
}
