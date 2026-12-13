/**
 * debug-breakpoints-store — the F5-survival persistence for the
 * debugger's breakpoint list (gutter dots AND the per-line
 * condition / logpoint extras).
 *
 * Both surfaces — the editor's gutter (code-viewer.tsx) and the
 * Diagnostics panel's Debug tab (diagnostics-panel.tsx) — used to keep
 * their breakpoint state in React state only, so every reload (and
 * every viewer remount) lost the whole list. This module is the single
 * localStorage document both surfaces read from and write to, keyed
 * per file identity (`folderSlug/fileSlug`), so a reload restores the
 * gutter dots AND the panel's enriched specs — and the two surfaces
 * stay consistent through the same store (plus the existing
 * `praxam:breakpoints-changed` window events for live updates).
 *
 * Storage: localStorage "praxam.debug-breakpoints" — a small JSON doc
 * `{version, files, savedAt}` (same doc conventions as
 * workspace-session / console-scrollback: migration-safe parse, every
 * entry re-validated, a hard entry cap). Corrupt or shape-violating
 * documents degrade to "no breakpoints" — never a half-restored list.
 *
 * Pure core (sanitize/cap/merge helpers) so the vitest suite can pin
 * the contract without a DOM (src/lib/__tests__/debug-breakpoints-store.test.ts).
 */

import {sanitizeBreakpointCondition, sanitizeLogMessage} from "@/lib/breakpoint-list";

/** One persisted breakpoint: a line plus optional extras. */
export interface StoredDebugBreakpoint {
    line: number;
    condition?: string;
    logMessage?: string;
}

/** Per-file breakpoint lists, keyed by "folderSlug/fileSlug". */
export type DebugBreakpointFiles = Record<string, StoredDebugBreakpoint[]>;

/** The persisted document. */
export interface DebugBreakpointsDoc {
    version: 1;
    files: DebugBreakpointFiles;
    savedAt: number;
}

const KEY = "praxam.debug-breakpoints";

/** Hard cap on TOTAL persisted entries (across files) — a runaway
 *  import or a very clicky user must never eat the localStorage
 *  quota. Oldest-file-first entries win; the tail is dropped. */
export const DEBUG_BREAKPOINTS_MAX_ENTRIES = 500;

/** The store's file key for a file identity (the same identity the
 *  `praxam:breakpoints-changed` events carry). */
export function debugBreakpointsFileKey(folderSlug: string | null | undefined, fileSlug: string | null | undefined): string {
    return `${folderSlug ?? ""}/${fileSlug ?? ""}`;
}

/** Sanitize one raw entry; null when it cannot be a breakpoint. */
function sanitizeStoredEntry(raw: unknown): StoredDebugBreakpoint | null {
    if (!raw || typeof raw !== "object") return null;
    const o = raw as {line?: unknown; condition?: unknown; logMessage?: unknown};
    if (typeof o.line !== "number" || !Number.isInteger(o.line) || o.line <= 0) return null;
    const out: StoredDebugBreakpoint = {line: o.line};
    const condition = sanitizeBreakpointCondition(o.condition);
    if (condition) out.condition = condition;
    const logMessage = sanitizeLogMessage(o.logMessage);
    if (logMessage) out.logMessage = logMessage;
    return out;
}

/**
 * Migration-safe parse of the raw localStorage value (or any parsed
 * JSON value): accepts the `{version, files}` document AND a bare
 * per-file map (an older/future writer's shape), re-validates every
 * entry, de-duplicates lines (first spec per line wins) and applies
 * the total-entry cap. Anything unusable comes back as {}.
 */
export function sanitizeDebugBreakpointsDoc(raw: unknown): DebugBreakpointFiles {
    if (!raw || typeof raw !== "object") return {};
    let filesRaw: unknown;
    const rawFiles = (raw as {files?: unknown}).files;
    if (rawFiles && typeof rawFiles === "object" && !Array.isArray(rawFiles)) {
        // The document form: {version, files: {<fileKey>: specs}}.
        filesRaw = rawFiles;
    } else if (Array.isArray(rawFiles)) {
        // `files` must be a per-file MAP — an array there is a shape
        // violation, not a migration form.
        return {};
    } else {
        // Bare per-file map form (migration-safe).
        filesRaw = raw;
    }
    if (!filesRaw || typeof filesRaw !== "object" || Array.isArray(filesRaw)) return {};
    const files: DebugBreakpointFiles = {};
    for (const [fileKey, listRaw] of Object.entries(filesRaw as Record<string, unknown>)) {
        if (!fileKey || fileKey.length > 300 || !Array.isArray(listRaw)) continue;
        const seen = new Set<number>();
        const specs: StoredDebugBreakpoint[] = [];
        for (const item of listRaw) {
            const spec = sanitizeStoredEntry(item);
            if (!spec || seen.has(spec.line)) continue;
            seen.add(spec.line);
            specs.push(spec);
        }
        if (specs.length > 0) {
            specs.sort((a, b) => a.line - b.line);
            files[fileKey] = specs;
        }
    }
    return capDebugBreakpointFiles(files);
}

/** Apply the total-entry cap: files keep their insertion order, the
 *  earliest entries win, everything past the cap is dropped. */
export function capDebugBreakpointFiles(
    files: DebugBreakpointFiles,
    cap: number = DEBUG_BREAKPOINTS_MAX_ENTRIES
): DebugBreakpointFiles {
    let budget = cap;
    const out: DebugBreakpointFiles = {};
    for (const [fileKey, specs] of Object.entries(files)) {
        if (budget <= 0) break;
        if (specs.length <= budget) {
            out[fileKey] = specs;
            budget -= specs.length;
            continue;
        }
        out[fileKey] = specs.slice(0, budget);
        budget = 0;
    }
    return out;
}

/** The localStorage handle the store talks to (window.localStorage in
 *  the app; a plain stub in tests). */
type StorageLike = Pick<Storage, "getItem" | "setItem">;

function defaultStorage(): StorageLike | null {
    if (typeof window === "undefined") return null;
    try {
        return window.localStorage;
    } catch {
        return null; // storage blocked — the store degrades to a no-op
    }
}

/** Read + parse the whole document ({} when absent/corrupt). */
export function loadDebugBreakpoints(storage?: StorageLike): DebugBreakpointFiles {
    const store = storage ?? defaultStorage();
    if (!store) return {};
    try {
        const raw = store.getItem(KEY);
        if (!raw) return {};
        return sanitizeDebugBreakpointsDoc(JSON.parse(raw));
    } catch {
        return {};
    }
}

/** Write the whole document (best-effort; quota errors are ignored —
 *  breakpoints stay session-only, the UI never breaks). */
export function saveDebugBreakpoints(files: DebugBreakpointFiles, storage?: StorageLike): void {
    const store = storage ?? defaultStorage();
    if (!store) return;
    try {
        const doc: DebugBreakpointsDoc = {
            version: 1,
            files: capDebugBreakpointFiles(files),
            savedAt: Date.now(),
        };
        store.setItem(KEY, JSON.stringify(doc));
    } catch {
        /* quota exceeded — the list stays session-only */
    }
}

/** The stored specs for ONE file ([] when it has none). */
export function readDebugBreakpointsForFile(
    fileKey: string,
    storage?: StorageLike
): StoredDebugBreakpoint[] {
    return loadDebugBreakpoints(storage)[fileKey] ?? [];
}

/** Replace ONE file's specs in the document (the read-modify-write the
 *  panel's extras edits and the gutter's toggles use). */
export function writeDebugBreakpointsForFile(
    fileKey: string,
    specs: readonly StoredDebugBreakpoint[],
    storage?: StorageLike
): void {
    const files = loadDebugBreakpoints(storage);
    if (specs.length > 0) files[fileKey] = [...specs].sort((a, b) => a.line - b.line);
    else delete files[fileKey];
    saveDebugBreakpoints(files, storage);
}

/* ── Shape adapters (panel / gutter ↔ store) ────────────────────── */

/** Lines-only view of a stored spec list (what the gutter shows). */
export function storedSpecsToLines(specs: readonly StoredDebugBreakpoint[]): number[] {
    return [...specs].map((s) => s.line).sort((a, b) => a - b);
}

/** The per-line extras view (what the panel's condition/log inputs
 *  bind to), keyed by line. */
export function storedSpecsToExtras(
    specs: readonly StoredDebugBreakpoint[]
): Record<number, {condition?: string; logMessage?: string}> {
    const out: Record<number, {condition?: string; logMessage?: string}> = {};
    for (const s of specs) {
        const clean = {
            ...(s.condition ? {condition: s.condition} : {}),
            ...(s.logMessage ? {logMessage: s.logMessage} : {}),
        };
        if (Object.keys(clean).length > 0) out[s.line] = clean;
    }
    return out;
}

/** Build the stored spec list from the panel's two state shapes
 *  (ascending by line; extras only for lines that exist). */
export function debugBreakpointSpecs(
    lines: readonly number[],
    extras: Readonly<Record<number, {condition?: string; logMessage?: string}>>
): StoredDebugBreakpoint[] {
    const uniq = [...new Set(lines.filter((n) => Number.isInteger(n) && n > 0))].sort((a, b) => a - b);
    return uniq.map((line) => {
        const ex = extras[line];
        const condition = ex ? sanitizeBreakpointCondition(ex.condition) : "";
        const logMessage = ex ? sanitizeLogMessage(ex.logMessage) : "";
        return {
            line,
            ...(condition ? {condition} : {}),
            ...(logMessage ? {logMessage} : {}),
        };
    });
}

/** Replace the LINES of a stored spec list, keeping the extras of every
 *  surviving line and adding plain entries for new lines (what a
 *  gutter toggle does — it owns lines, the panel owns extras). */
export function mergeStoredBreakpointLines(
    specs: readonly StoredDebugBreakpoint[],
    lines: readonly number[]
): StoredDebugBreakpoint[] {
    const byLine = new Map<number, StoredDebugBreakpoint>();
    for (const s of specs) byLine.set(s.line, s);
    const next: StoredDebugBreakpoint[] = [];
    const seen = new Set<number>();
    for (const line of [...new Set(lines)].sort((a, b) => a - b)) {
        if (!Number.isInteger(line) || line <= 0 || seen.has(line)) continue;
        seen.add(line);
        next.push(byLine.get(line) ?? {line});
    }
    return next;
}
