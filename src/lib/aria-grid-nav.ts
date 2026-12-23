/**
 * aria-grid-nav.ts — the PURE cell-movement math behind ARIA grid
 * keyboard navigation (the CSV editor's roving-tabindex pattern, lifted
 * into a reusable core so every grid — the SQLite Data editor today,
 * the workbenches' read-only result grids whenever their owners adopt
 * it — shares one tested implementation).
 *
 * The contract mirrors WAI-ARIA's grid pattern:
 *   · ArrowUp / ArrowDown move one row, clamped at the edges;
 *   · ArrowLeft / ArrowRight move one column — but only when the
 *     caret sits at the START / END of an editable cell's text, so
 *     in-cell caret editing keeps working (the CSV editor rule);
 *   · Home / End jump to the row's first / last column (caret-aware
 *     in editable cells, unconditional in browse mode);
 *   · PageUp / PageDown jump ARIA_GRID_PAGE_ROWS rows;
 *   · Ctrl/Cmd+Home / Ctrl/Cmd+End jump to the table's first / last
 *     cell (handled by the caller when the modifiers are held);
 *   · Tab is NEVER intercepted — it moves naturally through the DOM
 *     (exactly one cell is the grid's tab stop; see the components).
 *
 * Pure: no DOM, no state — callers pass the caret position and get the
 * next coordinates back.
 */

/** How many rows PageUp / PageDown jump. */
export const ARIA_GRID_PAGE_ROWS = 10;

/** The caret position of the focused element, when it is an editable
 *  input (a cell in browse mode passes neither flag). */
export interface AriaGridCaret {
    /** True when the whole selection sits before the first character. */
    atStart: boolean;
    /** True when the whole selection sits after the last character. */
    atEnd: boolean;
}

/** Which movement keys this core understands (the caller routes
 *  Enter / Escape / F2 / Tab itself — they are edit-mode concerns). */
export type AriaGridMoveKey =
    | "ArrowUp"
    | "ArrowDown"
    | "ArrowLeft"
    | "ArrowRight"
    | "Home"
    | "End"
    | "PageUp"
    | "PageDown"
    | "tableHome"
    | "tableEnd";

/**
 * The next cell for a movement key, or null when the move would leave
 * the grid (the caller lets the browser handle that keystroke).
 *
 * `rows` / `cols` are the grid's data dimensions (>= 0); `r` / `c` are
 * the current 0-based coordinates; `editable` says whether the current
 * cell is an editable input (caret-aware Left/Right/Home/End) or a
 * browse-mode cell (unconditional Home/End, plain Left/Right).
 */
export function nextAriaGridCell(
    key: AriaGridMoveKey,
    r: number,
    c: number,
    rows: number,
    cols: number,
    editable: boolean,
    caret?: AriaGridCaret
): { r: number; c: number } | null {
    // Degenerate grids never move (the caller renders no cells anyway).
    if (rows <= 0 || cols <= 0) return null;
    const lastRow = rows - 1;
    const lastCol = cols - 1;
    const atStart = caret?.atStart ?? true;
    const atEnd = caret?.atEnd ?? true;
    switch (key) {
        case "tableHome":
            return {r: 0, c: 0};
        case "tableEnd":
            return {r: lastRow, c: lastCol};
        case "ArrowUp":
            return r > 0 ? {r: r - 1, c} : null;
        case "ArrowDown":
            return r < lastRow ? {r: r + 1, c} : null;
        case "ArrowLeft":
            // In an editable cell the caret owns Left until it hits the start.
            return (editable ? atStart : true) && c > 0 ? {r, c: c - 1} : null;
        case "ArrowRight":
            return (editable ? atEnd : true) && c < lastCol ? {r, c: c + 1} : null;
        case "Home":
            return (editable ? atStart : true) && c > 0 ? {r, c: 0} : null;
        case "End":
            return (editable ? atEnd : true) && c < lastCol ? {r, c: lastCol} : null;
        case "PageUp":
            return r > 0 ? {r: Math.max(0, r - ARIA_GRID_PAGE_ROWS), c} : null;
        case "PageDown":
            return r < lastRow ? {r: Math.min(lastRow, r + ARIA_GRID_PAGE_ROWS), c} : null;
        default:
            return null;
    }
}
