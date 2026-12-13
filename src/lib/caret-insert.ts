/**
 * Caret-position insertion — the shared engine behind the
 * `editor.insertText` extension signal (Say hello, Lorem Ipsum, the
 * Timestamp Inserter) and the page-level insert watchdog.
 *
 * The v0.3.0 insert contract: a text-generating extension lands its
 * text AT THE CURRENT CARET of the active editor — never a blind
 * append at the end of the file. The caret is resolved in tiers by the
 * caller (the live textarea first, then the tracked view-mode caret
 * line, then the DOM selection mapped through the rendered code body);
 * this module supplies the offset math and the buffer splicing so all
 * three insert consumers (the Python CodeViewer, the FileViewer and
 * the DraftFilePane) share ONE definition of "insert at the cursor".
 *
 * Every function is pure string math (no DOM) except
 * `viewSelectionOffset`, which reads the live DOM selection and is
 * therefore client-only by construction.
 */

/** Clamp a character offset into [0, buffer.length]. */
export function clampOffset(buffer: string, offset: number): number {
    // Negative or non-finite offsets fall back to 0; anything past the
    // end lands on the buffer's length (the caret-after-end position).
    if (!Number.isFinite(offset) || offset < 0) return 0;
    return Math.min(offset, buffer.length);
}

/** Character offset of the START of a 1-based line, clamped to the
 *  buffer (line 1 → 0; a line past the end → the buffer end, so a
 *  stale tracked caret can never slice out of bounds). */
export function lineStartOffset(buffer: string, line: number): number {
    // A missing/zero line means "no tracked caret" — the top of the
    // file is the only defensible anchor then.
    if (!Number.isFinite(line) || line <= 1) return 0;
    let remaining = Math.floor(line) - 1;
    let idx = -1;
    while (remaining > 0) {
        idx = buffer.indexOf("\n", idx + 1);
        if (idx === -1) return buffer.length;
        remaining -= 1;
    }
    return Math.min(idx + 1, buffer.length);
}

/** Character offset of a 1-based line + 1-based column pair, with the
 *  column clamped into the line's own length (a column past the line
 *  end lands just after the line's last character — the position a
 *  click there would produce). */
export function offsetAtLineCol(buffer: string, line: number, col: number): number {
    // Resolve the line start first, then walk at most (col - 1)
    // characters forward without crossing the line's newline.
    const start = lineStartOffset(buffer, line);
    const maxWalk = Math.max(0, Math.floor(Number.isFinite(col) ? col : 1) - 1);
    let walked = 0;
    let idx = start;
    while (walked < maxWalk && idx < buffer.length && buffer[idx] !== "\n") {
        idx += 1;
        walked += 1;
    }
    return idx;
}

/** Splice `text` into `buffer` replacing the [start, end) range —
 *  paste semantics: an active selection is replaced, a collapsed caret
 *  is a pure insertion. Both bounds are clamped first so a stale
 *  selection can never corrupt the buffer. */
export function spliceAtOffset(buffer: string, start: number, end: number, text: string): string {
    // Normalize the range (start ≤ end) before slicing.
    const from = clampOffset(buffer, Math.min(start, end));
    const to = clampOffset(buffer, Math.max(start, end));
    return buffer.slice(0, from) + text + buffer.slice(to);
}

/** Map the browser's CURRENT DOM selection onto a buffer offset, for
 *  read-only rendered views that have no textarea. The selection's
 *  anchor must live inside a preformatted code body (the rendered
 *  container class `whitespace-pre` / `whitespace-pre-wrap` — token
 *  spans and spell chips are inline children, so the FIRST
 *  preformatted ancestor is the code body itself), and the rendered
 *  text before the anchor must mirror the buffer exactly; anything
 *  else returns null so the caller keeps its documented fallback
 *  landing instead of guessing wrong. */
export function viewSelectionOffset(buffer: string): number | null {
    // Client-only by construction — a server render has no selection.
    if (typeof window === "undefined" || typeof document === "undefined") return null;
    const selection = window.getSelection();
    const anchor = selection?.anchorNode ?? null;
    if (!selection || !anchor) return null;
    // Climb from the anchor to the nearest preformatted ancestor.
    let container: HTMLElement | null =
        anchor instanceof HTMLElement ? anchor : anchor.parentElement;
    while (container && container !== document.body) {
        const cls = typeof container.className === "string" ? container.className : "";
        if (/(^|\s)(whitespace-pre|whitespace-pre-wrap)(\s|$)/.test(cls)) break;
        container = container.parentElement;
    }
    if (!container || container === document.body) return null;
    try {
        // The text stream from the container's start to the anchor —
        // exactly what a Range spanning them stringifies to.
        const range = document.createRange();
        range.selectNodeContents(container);
        range.setEnd(anchor, selection.anchorOffset);
        const before = range.toString().replace(/\r\n/g, "\n");
        // Validation: the rendered prefix must BE the buffer's prefix —
        // a transformed view (headers, wrapped chips, previews) can
        // never be mapped safely, so it opts itself out.
        if (before.length > buffer.length || !buffer.startsWith(before)) return null;
        return before.length;
    } catch {
        // Range arithmetic failed (detached node, cross-shadow anchor) —
        // no safe mapping exists.
        return null;
    }
}

/* ── Caret remapping through buffer edits ───────────────────────── */

/** One buffer edit, in ORIGINAL-buffer coordinates: the range
 * [start, start + oldLen) became newLen characters. */
export interface CaretEdit {
    start: number;
    oldLen: number;
    newLen: number;
}

/** Remap ONE offset through a set of edits (ascending, non-overlapping —
 * find/replace matches are exactly that). An offset before an edit
 * stays; one after the edit shifts by the length delta; one INSIDE a
 * replaced range lands just after the replacement (the caret moves out
 * of text that no longer exists). Pure. */
export function remapCaretOffset(offset: number, edits: readonly CaretEdit[]): number {
    let out = Math.max(0, Math.floor(Number.isFinite(offset) ? offset : 0));
    for (const e of edits) {
        if (out <= e.start) break; // ascending edits — nothing later can touch it
        const editEnd = e.start + e.oldLen;
        if (out >= editEnd) {
            out += e.newLen - e.oldLen;
            continue;
        }
        // Inside the replaced range — collapse to the replacement's end.
        return e.start + e.newLen;
    }
    return out;
}

/** Remap a whole extra-caret set through the same edits — both the
 * start and the end of every range travel independently (a caret set
 * SURVIVES find/replace instead of being collapsed: each caret rides
 * the buffer shift, so the next keystroke still lands where the user
 * put it — "find/replace across a live multi-caret set"). */
export function remapExtraCarets(
    extras: ReadonlyArray<{ start: number; end: number }>,
    edits: readonly CaretEdit[]
): Array<{ start: number; end: number }> {
    return extras.map((c) => ({
        start: remapCaretOffset(c.start, edits),
        end: remapCaretOffset(c.end, edits),
    }));
}
