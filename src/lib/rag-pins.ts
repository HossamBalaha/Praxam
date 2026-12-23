/**
 * rag-pins.ts — the "chat with the codebase" CONTEXT PINNING store
 * (the RAG pinning half of the AiChatSidebar).
 *
 * A pinned file rides EVERY codebase-grounded chat request even when
 * it is not @-mentioned: at send time the sidebar prepends the pinned
 * files' contents ahead of the semantic-search chunks, inside a
 * 12,000-character pinned budget, so the assistant always sees the
 * files the user cares about first.
 *
 * Split in two halves:
 *
 *   · the PIN STORE — a tiny localStorage-backed list of
 *     project-relative paths under its OWN key ("praxam.ragPins"),
 *     deliberately decoupled from the settings schema: load/save are
 *     best-effort and never throw (corrupted storage degrades to no
 *     pins), capped at RAG_PIN_CAP distinct files.
 *
 *   · MergePinnedContext — the PURE pin-merge the sidebar's request
 *     assembly calls: pinned entries first (in pin order, each
 *     chunked to the server's per-entry cap so nothing is silently
 *     trimmed), the retrieved chunks exactly as today, all inside
 *     the pinned character budget. Unit-tested in
 *     src/lib/__tests__/rag-pins.test.ts.
 *
 * Server-safe (no DOM imports at module top level; the store halves
 * guard `typeof window`) so the vitest node environment imports it.
 */

/** The pins' OWN localStorage key — no settings-schema coupling. */
export const RAG_PINS_STORAGE_KEY = "praxam.ragPins";

/** How many files may be pinned at once (a friendly note fires past it). */
export const RAG_PIN_CAP = 10;

/** The cumulative character budget pinned file contents may occupy in
 *  one request (pinned first; the retrieved chunks ride after it as
 *  today, outside this budget). */
export const PINNED_BUDGET_CHARS = 12_000;

/** Max characters of ONE pinned entry's text — the /api/ai-chat route
 *  documents the same per-chunk cap for the `retrieved` payload, so a
 *  pinned entry that survives this cap here is never silently trimmed
 *  server-side. */
export const PINNED_CHUNK_CHARS = 2_000;

/** One pinned file with its fetched content (the merge's input). A pin
 *  whose content could not be read (offline, binary, not in the
 *  current project) carries "" and is skipped by the merge — never
 *  shipped as an empty block. */
export interface PinnedFileContent {
    /** Project-relative display path (the chip + payload identity). */
    path: string;
    /** The file's text (already sliced to the pinned budget by the
     *  fetcher; "" when unreadable). */
    content: string;
}

/** One codebase-context entry in the request's `retrieved` payload
 *  shape — the same {file, line, text} the semantic search returns and
 *  the server sanitizes + injects as a grounded, citation-instructed
 *  block. */
export interface CodebaseContextEntry {
    file: string;
    line: number;
    text: string;
}

/* ── The pin store ────────────────────────────────────────────────── */

/** Validate + normalize an untrusted pin list (the localStorage payload
 *  or a caller's array): string entries only, trimmed, non-empty,
 *  deduplicated (first occurrence wins), capped at RAG_PIN_CAP. Pure. */
export function sanitizeRagPins(raw: unknown): string[] {
    if (!Array.isArray(raw)) return [];
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of raw) {
        if (out.length >= RAG_PIN_CAP) break;
        if (typeof item !== "string") continue;
        const path = item.trim();
        if (!path) continue;
        if (seen.has(path)) continue;
        seen.add(path);
        out.push(path);
    }
    return out;
}

/** Read the pinned paths from localStorage (best-effort — corrupted or
 *  absent storage, storage-disabled privacy modes and SSR all degrade
 *  to "no pins" instead of throwing). */
export function LoadRagPins(): string[] {
    if (typeof window === "undefined") return [];
    try {
        const raw = window.localStorage?.getItem(RAG_PINS_STORAGE_KEY);
        if (!raw) return [];
        return sanitizeRagPins(JSON.parse(raw));
    } catch {
        return [];
    }
}

/** Persist the pinned paths (best-effort — a full or disabled storage
 *  keeps the pins alive for the session; they just do not survive a
 *  reload). */
export function SaveRagPins(pins: readonly string[]): void {
    if (typeof window === "undefined") return;
    try {
        const clean = sanitizeRagPins(pins);
        if (clean.length === 0) {
            window.localStorage?.removeItem(RAG_PINS_STORAGE_KEY);
            return;
        }
        window.localStorage?.setItem(RAG_PINS_STORAGE_KEY, JSON.stringify(clean));
    } catch {
        /* storage full / disabled — non-fatal */
    }
}

/** True when pinning one more DISTINCT path would exceed the cap — the
 *  caller shows the friendly "too many pins" note instead. Pure. */
export function IsPinLimitReached(pins: readonly string[], path: string): boolean {
    const distinct = new Set(pins.map((p) => p.trim()).filter(Boolean));
    if (distinct.has(path.trim())) return false;
    return distinct.size >= RAG_PIN_CAP;
}

/* ── The pure pin merge ───────────────────────────────────────────── */

/**
 * Slice one pinned file's content into budget-fitting, line-aligned
 * entries. Chunks prefer cutting at a newline (so a chunk's `line`
 * stays a real file line), each stays within PINNED_CHUNK_CHARS, and
 * the loop stops the moment `remaining` budget hits zero. Pure.
 */
function chunkPinnedContent(path: string, content: string, remaining: number): {entries: CodebaseContextEntry[]; used: number} {
    const entries: CodebaseContextEntry[] = [];
    let rest = content;
    let startLine = 1;
    let used = 0;
    while (rest.length > 0 && remaining - used > 0) {
        const take = Math.min(PINNED_CHUNK_CHARS, remaining - used);
        if (rest.length <= take) {
            // The whole remainder fits — one entry, no artificial cut.
            entries.push({file: path, line: startLine, text: rest});
            used += rest.length;
            break;
        }
        // More content than this entry may carry: prefer cutting at the
        // last newline inside the window so the entry ends on a real
        // file line (and its `line` stays a real line number).
        let window = rest.slice(0, take);
        let cut = take;
        const nl = window.lastIndexOf("\n");
        if (nl > 0) {
            window = rest.slice(0, nl + 1);
            cut = nl + 1;
        }
        entries.push({file: path, line: startLine, text: window});
        used += window.length;
        startLine += window.split("\n").length - 1;
        rest = rest.slice(cut);
    }
    return {entries, used};
}

/**
 * Merge the pinned files into a request's codebase context — PURE,
 * the heart of the pinning feature.
 *
 * The result is the merged `retrieved` payload: the PINNED entries
 * first (in pin order — "pinned files ride every codebase-grounded
 * request even when not @-mentioned"), then `contextFiles` — the
 * semantic-search chunks exactly as today. The pinned section stays
 * inside `budget` characters (default PINNED_BUDGET_CHARS); a pin
 * whose content does not fit anymore simply stops riding THIS request
 * (it stays pinned — smaller requests pick it up again). Pinned paths
 * listed in `mentionedPaths` are skipped: the @-mention already rides
 * the request's contextFiles block with the full server-side read, so
 * the file would reach the model twice.
 *
 * Entries whose content is empty, whitespace-only or NUL-bearing (a
 * binary file served as bytes) never ride — shipping mojibake as
 * grounding would be worse than shipping nothing.
 */
export function MergePinnedContext(
    pinned: readonly PinnedFileContent[],
    contextFiles: readonly CodebaseContextEntry[],
    budget: number = PINNED_BUDGET_CHARS,
    mentionedPaths: readonly string[] = []
): CodebaseContextEntry[] {
    const mentioned = new Set(mentionedPaths.map((p) => p.trim()).filter(Boolean));
    const seenPins = new Set<string>();
    const out: CodebaseContextEntry[] = [];
    let remaining = Math.max(0, Math.floor(budget));
    for (const pin of pinned) {
        if (remaining <= 0) break;
        const path = (pin?.path ?? "").trim();
        const content = typeof pin?.content === "string" ? pin.content : "";
        if (!path || !content.trim()) continue;
        if (mentioned.has(path) || seenPins.has(path)) continue;
        // A NUL byte means the "content" is really binary bytes — skip.
        if (content.includes("\u0000")) continue;
        seenPins.add(path);
        const {entries, used} = chunkPinnedContent(path, content, remaining);
        out.push(...entries);
        remaining -= used;
    }
    // Pinned first, then the retrieved chunks exactly as today.
    return [...out, ...contextFiles];
}
