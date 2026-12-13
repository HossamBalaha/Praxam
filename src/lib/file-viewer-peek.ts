/**
 * file-viewer-peek.ts — the ⇧F12 peek-references machinery for the
 * FileViewer (every non-Python file: go / typescript / rust and the
 * rest of the EDITABLE_TEXT_KINDS family).
 *
 * The Python editor's ⇧F12 lives in code-viewer.tsx + editor-lsp-actions
 * (the pyright session's referencesAt). Files opened HERE have no
 * pyright session, but the SERVER side of /api/lsp/references already
 * speaks the generic sidecars (gopls / tsserver / rust-analyzer) — this
 * module is the client half of that contract, kept out of the
 * 9,000-line viewer so it is unit-testable in plain node:
 *
 *   - lineColAtOffset — a buffer offset → the 1-based (line, col) the
 *     LSP wire wants (the inverse pair of caret-insert's
 *     lineStartOffset / offsetAtLineCol).
 *   - mapLspReferenceRows — the TOLERANT response parser: the route's
 *     pyright branch answers `{hits: ReferenceHit[]}` while its generic
 *     sidecar branch answers `{references: MappedReferenceLocation[]}`
 *     ({folderName, fileName, folderSlug, fileSlug, line, col}) — both
 *     normalize into the SAME ReferenceHit shape the popup renders, so
 *     the popup never branches on the source.
 *   - fetchViewerReferences — the POST + never-throws wrapper (the
 *     peek popup's full-text-search fetch stays the fallback when it
 *     answers []).
 *
 * Pure except fetchViewerReferences (client-only by construction);
 * unit-tested in __tests__/file-viewer-peek.test.ts.
 */

import type {ReferenceHit} from "@/lib/peek-references";

/** The wire arguments the /api/lsp/references POST body carries. */
export interface ViewerReferenceArgs {
    /** The folder slug (base64url — lib/scripts slugify). */
    folder: string;
    /** The file slug. */
    file: string;
    /** The CURRENT buffer text (edit buffer while editing). */
    content: string;
    /** 1-based line of the symbol under the caret. */
    line: number;
    /** 1-based column of the symbol under the caret. */
    col: number;
    /** The disabled server-group ids (#31/#32) — forwarded so the
     *  route's language gate agrees with the client's. */
    lspOff?: string[];
    /** Abort signal (a reopened popup cancels the superseded ask). */
    signal?: AbortSignal;
}

/**
 * The 1-based (line, col) of a buffer offset — the position form the
 * LSP wire wants. Pure; the inverse of caret-insert's
 * offsetAtLineCol. `col` counts characters from 1 (offset 0 of a line
 * is col 1, the LSP convention the /api/lsp/* routes document).
 */
export function lineColAtOffset(buffer: string, offset: number): { line: number; col: number } {
    // Clamp the offset into the buffer (a stale caret can never slice
    // out of bounds).
    const n = Math.max(0, Math.min(Math.floor(Number.isFinite(offset) ? offset : 0), buffer.length));
    // Walk to the offset counting newlines (indexOf walks are cheaper
    // than split() on large buffers — no intermediate array).
    let line = 1;
    let lineStart = 0;
    let idx = buffer.indexOf("\n");
    while (idx !== -1 && idx < n) {
        line += 1;
        lineStart = idx + 1;
        idx = buffer.indexOf("\n", lineStart);
    }
    return {line, col: n - lineStart + 1};
}

/**
 * Normalize one raw row (either wire shape) into a ReferenceHit, or
 * null when the row is malformed (validation mirrors fetchReferences
 * in lib/peek-references + fetchLspReferences in pyright-client).
 */
function mapOneRow(raw: unknown): ReferenceHit | null {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    const line = Number(r.line);
    // Slugs + a sane 1-based line are the hard requirements; names and
    // snippets are cosmetic and default to "".
    if (typeof r.folderSlug !== "string" || typeof r.fileSlug !== "string" || !Number.isFinite(line) || line < 1) {
        return null;
    }
    return {
        folder: typeof r.folder === "string" ? r.folder : (typeof r.folderName === "string" ? r.folderName : ""),
        folderSlug: r.folderSlug,
        file: typeof r.file === "string" ? r.file : (typeof r.fileName === "string" ? r.fileName : ""),
        fileSlug: r.fileSlug,
        line,
        snippet: typeof r.snippet === "string" ? r.snippet : "",
    };
}

/**
 * The tolerant /api/lsp/references response parser. Accepts BOTH wire
 * shapes the route emits — `hits` (the pyright branch, already
 * ReferenceHit-shaped) and `references` (the generic sidecar branch —
 * gopls / tsserver / rust-analyzer rows in the MappedReferenceLocation
 * shape) — plus `available:false` (server off / not installed → the
 * caller falls back to text search). Returns [] for anything else so a
 * malformed payload can never crash the popup.
 */
export function mapLspReferenceRows(data: unknown): ReferenceHit[] {
    if (!data || typeof data !== "object") return [];
    const d = data as Record<string, unknown>;
    // An unavailable sidecar is an empty answer, not an error.
    if (d.available === false) return [];
    const raw = Array.isArray(d.hits) ? d.hits : Array.isArray(d.references) ? d.references : [];
    const out: ReferenceHit[] = [];
    for (const row of raw) {
        const hit = mapOneRow(row);
        if (hit) out.push(hit);
    }
    return out;
}

/**
 * POST /api/lsp/references for the viewer's ⇧F12 — semantic references
 * for the symbol at (line, col) through the SAME route the Python
 * editor's popup uses. NEVER throws: network failures, non-OK answers
 * and malformed payloads all collapse to [] so the caller's
 * full-text-search fallback (the popup's own fetch) takes over.
 */
export async function fetchViewerReferences(args: ViewerReferenceArgs): Promise<ReferenceHit[]> {
    try {
        const res = await fetch("/api/lsp/references", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({...args, lspOff: args.lspOff?.length ? args.lspOff : undefined}),
            signal: args.signal,
        });
        if (!res.ok) return [];
        return mapLspReferenceRows(await res.json());
    } catch {
        // Aborted or network failure — the fallback owns the gesture.
        return [];
    }
}
