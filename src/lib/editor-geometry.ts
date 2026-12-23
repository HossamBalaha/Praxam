/**
 * editor-geometry.ts — tab-stop + soft-wrap geometry for overlays.
 *
 * Overlays that paint at a (line, col) — spell chips, bracket-pair
 * marks, occurrence highlights — map a LOGICAL column to a pixel x
 * with `x = col * charWidth`. That formula assumes every glyph is one
 * cell, which breaks twice:
 *
 *   1. TABS: a tab advances the caret to the next multiple of
 *      tabSize, so a tab-indented line's chip drifts right of the
 *  glyph. `visualColumnOf` walks the line and expands
 *      tabs to tab stops.
 *   2. SOFT WRAP: when the editor wraps, a logical line renders as
 *      several visual rows; the chip must land on the correct one
 *  — "segment-aware positioning"). `visualPositionOf`
 *      splits the line into wrap-width segments and offsets the row.
 *
 * Pure module — unit-tested in __tests__/editor-geometry.test.ts.
 *
 * (The split-pane share math that used to live here moved to
 * src/layout/split-pane-engine.ts in the Phase 2 extraction, with its
 * own dedicated test suite.)
 */

/** Visual column of a LOGICAL column on one line, tabs expanded.
 *
 * Chars before `logicalCol` are laid out on the tab grid; the returned
 * column is where the caret/glyph actually renders. A tab jumps to
 * the next multiple of `tabSize` (the textarea's CSS tab-size). */
export function visualColumnOf(lineText: string, logicalCol: number, tabSize: number): number {
    const n = Math.min(lineText.length, Math.max(0, logicalCol));
    const t = Math.max(1, tabSize);
    let col = 0;
    for (let i = 0; i < n; i++) {
        if (lineText[i] === "\t") {
            col += t - (col % t);
        } else {
            col += 1;
        }
    }
    return col;
}

/** Pixel x of a logical column (tab-aware) — charWidth per visual cell. */
export function pixelXOfColumn(
    lineText: string,
    logicalCol: number,
    tabSize: number,
    charWidth: number
): number {
    return visualColumnOf(lineText, logicalCol, tabSize) * charWidth;
}

/** How many visual columns fit before soft-wrap cuts the line. */
export function wrapColumnCount(
    usableWidthPx: number,
    charWidth: number,
    /** Chars already reserved on every row (gutter/padding in columns). */
    reservedCols = 0
): number {
    if (charWidth <= 0 || usableWidthPx <= 0) return Infinity;
    return Math.max(1, Math.floor(usableWidthPx / charWidth) - Math.max(0, reservedCols));
}

/** One visual row of a wrapped logical line. */
export interface WrapSegment {
    /** 0-based visual row (0 = the first physical row of the line). */
    row: number;
    /** Logical col (index into lineText) where this segment starts. */
    start: number;
    /** Logical col where it ends (exclusive). */
    end: number;
}

/** Split a logical line into visual segments at the wrap column.
 *
 * Character-grid approximation of the textarea's soft wrap: each
 * segment holds up to `wrapCols` visual cells (tabs expanded), then
 * the row breaks. The browser wraps at word boundaries when it can —
 * this grid is the plan's stated approximation and keeps chips on
 * the correct ROW, which is what fixes the suspended underlines. */
export function splitWrapSegments(
    lineText: string,
    wrapCols: number,
    tabSize: number
): WrapSegment[] {
    const width = Math.max(1, Math.min(wrapCols, Infinity));
    if (!Number.isFinite(width)) {
        return [{row: 0, start: 0, end: lineText.length}];
    }
    const segs: WrapSegment[] = [];
    const t = Math.max(1, tabSize);
    let row = 0;
    let segStart = 0;
    let col = 0;
    for (let i = 0; i < lineText.length; i++) {
        col += lineText[i] === "\t" ? t - (col % t) : 1;
        if (col >= width) {
            // The char at i is the LAST one that still fits on this row.
            segs.push({row, start: segStart, end: i + 1});
            row++;
            segStart = i + 1;
            col = 0;
        }
    }
    // The tail segment — only when it has content (a wrap that lands
    // exactly on the line's end must NOT mint a phantom extra row).
    if (segs.length === 0 || segStart < lineText.length) {
        segs.push({row, start: segStart, end: lineText.length});
    }
    return segs;
}

/** Visual (row, col) of a logical column on a wrapped line. */
export function visualPositionOf(
    lineText: string,
    logicalCol: number,
    tabSize: number,
    wrapCols: number
): { row: number; col: number } {
    const segs = splitWrapSegments(lineText, wrapCols, tabSize);
    const n = Math.max(0, Math.min(lineText.length, logicalCol));
    for (const s of segs) {
        if (n >= s.start && n <= s.end) {
            return {row: s.row, col: visualColumnOf(lineText.slice(s.start, n), n - s.start, tabSize)};
        }
    }
    const last = segs[segs.length - 1];
    return {row: last.row, col: visualColumnOf(lineText.slice(last.start), n - last.start, tabSize)};
}

/** Total visual rows a logical line occupies when wrapped. */
export function wrappedRowCount(lineText: string, tabSize: number, wrapCols: number): number {
    if (!Number.isFinite(wrapCols)) return 1;
    const segs = splitWrapSegments(lineText, wrapCols, tabSize);
    return segs[segs.length - 1].row + 1;
}

/** The INVERSE pair of visualPositionOf — column selection needs to map
 * a POINTER's (visual row, visual column) back into the buffer:
 *
 *   logicalLineOfVisualRow — which logical line (and which visual row
 *     WITHIN it) owns a global visual row, walking the wrapped row
 *     budget of every line above (row of a NO-wrap document is the line
 *     index itself — the callers' fast path).
 *   logicalColOfVisual — which logical column of a line lands at the
 *     given visual column on one of its visual rows (tabs expand during
 *     the walk; a column past the row's end clamps to the row's last
 *     cell, exactly where the browser's own caret would sit).
 *
 * Both are pure and unit-tested beside their forward twins. */
export function logicalLineOfVisualRow(
    editLines: readonly string[],
    visualRow: number,
    tabSize: number,
    wrapCols: number
): { lineIndex: number; rowInLine: number } {
    const row = Math.max(0, Math.floor(visualRow));
    if (!Number.isFinite(wrapCols)) {
        // Unwrapped — one visual row per logical line.
        return {lineIndex: Math.min(row, Math.max(0, editLines.length - 1)), rowInLine: 0};
    }
    let cursor = 0;
    for (let i = 0; i < editLines.length; i++) {
        const rows = wrappedRowCount(editLines[i] ?? "", tabSize, wrapCols);
        if (row < cursor + rows) return {lineIndex: i, rowInLine: row - cursor};
        cursor += rows;
    }
    // Past the end — clamp to the last line's last row.
    const last = Math.max(0, editLines.length - 1);
    const lastRows = wrappedRowCount(editLines[last] ?? "", tabSize, wrapCols);
    return {lineIndex: last, rowInLine: Math.max(0, lastRows - 1)};
}

/** Logical column of a visual (rowInLine, visualCol) on one line. */
export function logicalColOfVisual(
    lineText: string,
    rowInLine: number,
    visualCol: number,
    tabSize: number,
    wrapCols: number
): number {
    if (!Number.isFinite(wrapCols)) {
        // Unwrapped — walk the whole line on row 0.
        return visualColToLogical(lineText, 0, lineText.length, Math.max(0, visualCol), tabSize);
    }
    const segs = splitWrapSegments(lineText, wrapCols, tabSize);
    const seg = segs.find((s) => s.row === rowInLine) ?? segs[segs.length - 1];
    return visualColToLogical(lineText, seg.start, seg.end, Math.max(0, visualCol), tabSize);
}

/** Walk chars in [from, to) expanding tabs until the visual column is
 * reached — the shared walker of the unwrapped/wrapped branches. */
function visualColToLogical(
    lineText: string,
    from: number,
    to: number,
    visualCol: number,
    tabSize: number
): number {
    const t = Math.max(1, tabSize);
    let col = 0;
    for (let i = from; i < to; i++) {
        const next = lineText[i] === "\t" ? col + (t - (col % t)) : col + 1;
        if (next > visualCol) return i;
        col = next;
    }
    return to;
}

/** One row of a COLUMN (box) selection: the buffer range of the
 * [colA, colB] visual column band on one visual row, plus whether this
 * row carries the HEAD (the pointer's row — its range becomes the
 * native selection, the others become extra carets). */
export interface ColumnSelectionRange {
    start: number;
    end: number;
    isHead: boolean;
}

/** The per-row caret set of a column (box) selection between two
 * visual cells — the the desktop editor Shift+Alt+drag gesture. Every visual row
 * between the anchor and the head gets ONE range spanning the column
 * band (clamped to the row's own content — a short/empty line collapses
 * to a caret at its end); the head row's range is the native selection
 * and the rest ride the multi-caret engine as extras. Buffer offsets
 * are computed against `editLines` (buffer.split("\n") — no trailing
 * newline), wrap-aware through logicalLineOfVisualRow/logicalColOfVisual
 * above. Pure; unit-tested with its wrapped/unwrapped/tabbed twins. */
export function columnSelectionRanges(
    editLines: readonly string[],
    anchorRow: number,
    anchorCol: number,
    headRow: number,
    headCol: number,
    tabSize: number,
    wrapCols: number
): ColumnSelectionRange[] {
    // Line-start prefix sums (buffer offsets of every logical line).
    const lineStarts: number[] = [];
    let acc = 0;
    for (const ln of editLines) {
        lineStarts.push(acc);
        acc += ln.length + 1;
    }
    const rowFrom = Math.max(0, Math.floor(Math.min(anchorRow, headRow)));
    const rowTo = Math.max(0, Math.floor(Math.max(anchorRow, headRow)));
    const colA = Math.max(0, Math.min(anchorCol, headCol));
    const colB = Math.max(0, Math.max(anchorCol, headCol));
    const out: ColumnSelectionRange[] = [];
    for (let r = rowFrom; r <= rowTo; r++) {
        const {lineIndex, rowInLine} = logicalLineOfVisualRow(editLines, r, tabSize, wrapCols);
        const lineText = editLines[lineIndex] ?? "";
        const lcA = logicalColOfVisual(lineText, rowInLine, colA, tabSize, wrapCols);
        const lcB = logicalColOfVisual(lineText, rowInLine, colB, tabSize, wrapCols);
        out.push({
            start: lineStarts[lineIndex] + lcA,
            end: lineStarts[lineIndex] + Math.max(lcA, lcB),
            isHead: r === Math.floor(Math.max(0, headRow)),
        });
    }
    // Rows past the buffer's end all clamp onto the LAST line's final
    // row — identical (start, end) pairs. Keep ONE caret per unique
    // spot (typing at N duplicate carets inserts the text N times);
    // the head flag survives the merge so the native selection still
    // rides the pointer's row.
    const seen = new Map<string, ColumnSelectionRange>();
    for (const entry of out) {
        const key = `${entry.start}:${entry.end}`;
        const prev = seen.get(key);
        if (!prev) {
            seen.set(key, {...entry});
        } else if (entry.isHead) {
            prev.isHead = true;
        }
    }
    return [...seen.values()];
}
