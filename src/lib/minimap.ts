/**
 * minimap.ts — the PURE math behind the FileViewer's edit-surface
 * minimap (the slim right-rail canvas next to the auto-growing edit
 * textarea). Everything here is layout-free and unit-tested; the
 * component in file-viewer.tsx owns the canvas, the pointer events
 * and the scroll-container reads.
 *
 * Density model (cheap on purpose — no tokenization):
 *   · one canvas pixel row per buffer line when the line count fits
 *     the rail's height; taller-than-rail buffers squeeze
 *     proportionally (line → floor(i·H/lineCount)),
 *   · each line's bar is gray-coded by its LEADING-WHITESPACE bucket
 *     (0 / 1 / 2+ indent levels → three gray tones), so the block
 *     structure of the file reads at a glance,
 *   · bar width follows the line's trimmed length (capped by the
 *     component to the rail's width).
 *
 * Buffers over {@link MINIMAP_MAX_LINES} lines skip the minimap
 * entirely (the rail shows a static note) — walking 8k+ lines per
 * keystroke would cost more than the overview is worth.
 */

/** Buffers longer than this (in LINES) render no minimap at all. */
export const MINIMAP_MAX_LINES = 8000;

/** Is a buffer of `lineCount` lines small enough to minimap? */
export function minimapShouldRender(lineCount: number): boolean {
    return lineCount > 0 && lineCount <= MINIMAP_MAX_LINES;
}

/**
 * The leading-whitespace bucket of a line → 3 gray tones.
 * A tab counts as `tabWidth` columns (default 4). 0–3 columns →
 * bucket 0 (flush), 4–7 → bucket 1 (one level), 8+ → bucket 2
 * (deep). Stops scanning at the first non-whitespace char.
 */
export function indentBucketOf(line: string, tabWidth = 4): 0 | 1 | 2 {
    let cols = 0;
    for (let i = 0; i < line.length; i++) {
        const ch = line.charCodeAt(i);
        if (ch === 32) cols += 1; // space
        else if (ch === 9) cols += tabWidth; // tab
        else break;
    }
    if (cols <= 3) return 0;
    if (cols <= 7) return 1;
    return 2;
}

/** SEARCH-HIT HIGHLIGHTS - the 0-based indices of lines matching
 *  a (non-empty) query, capped at 2,000 rows so a pathological
 *  single-char query on a huge file stays cheap. Case-insensitive by
 *  default. Pure + unit-tested. */
export function minimapMatchRows(lines: readonly string[], query: string, caseSensitive = false): number[] {
    const q = caseSensitive ? query : query.toLowerCase();
    if (q.length === 0) return [];
    const rows: number[] = [];
    for (let i = 0; i < lines.length && rows.length < 2_000; i++) {
        const hay = caseSensitive ? lines[i] : lines[i].toLowerCase();
        if (hay.includes(q)) rows.push(i);
    }
    return rows;
}

/**
 * The canvas pixel row for buffer line `lineIndex` (0-based) in a rail
 * `height` px tall. Exact 1px-per-line while the line count fits the
 * height; proportional squeeze beyond that (clamped to the last row so
 * the final line is always drawn).
 */
export function minimapLineY(lineIndex: number, lineCount: number, height: number): number {
    if (height <= 0 || lineCount <= 0) return 0;
    if (lineCount <= height) return lineIndex;
    return Math.min(height - 1, Math.floor((lineIndex * height) / lineCount));
}

/**
 * The translucent viewport-indicator rectangle for a scroll container
 * with the given geometry, mapped into a rail `height` px tall.
 * `top` is in rail pixels; the height is proportional to the visible
 * share of the content (min 8px so the handle never vanishes).
 * A non-scrollable container pins the full-height rect at the top.
 */
export function minimapViewportRect(
    geo: { scrollTop: number; scrollHeight: number; clientHeight: number },
    height: number
): { top: number; height: number } {
    if (height <= 0 || geo.scrollHeight <= 0) return {top: 0, height: 0};
    const scrollable = Math.max(0, geo.scrollHeight - geo.clientHeight);
    const h = Math.max(8, (geo.clientHeight / geo.scrollHeight) * height);
    const clampedH = Math.min(h, height);
    const top =
        scrollable > 0 ? (geo.scrollTop / scrollable) * (height - clampedH) : 0;
    return {top: Math.max(0, Math.min(height - clampedH, top)), height: clampedH};
}

/**
 * Map a click/drag position on the rail (as a 0..1 ratio of the rail
 * height) to the scroll container's target scrollTop — the viewport
 * CENTERS on the clicked ratio, clamped to the scrollable range.
 * Non-scrollable containers stay at 0.
 */
export function minimapScrollTargetForRatio(
    ratio: number,
    geo: { scrollHeight: number; clientHeight: number }
): number {
    const scrollable = Math.max(0, geo.scrollHeight - geo.clientHeight);
    if (scrollable <= 0) return 0;
    const raw = ratio * geo.scrollHeight - geo.clientHeight / 2;
    return Math.max(0, Math.min(scrollable, Math.round(raw)));
}

/** Per-line density inputs: indent bucket + trimmed line length. */
export interface MinimapLineStat {
    bucket: 0 | 1 | 2;
    /** Length of the line WITHOUT leading whitespace (0 = blank). */
    length: number;
}

/* ── DIAGNOSTIC MARKS ────────────────────────────────────────────────
 * The squiggle source (the editor's shown diagnostics) fed to the minimap
 * rail as 1-based error/warning line numbers; the rail paints thin red /
 * amber marks at those lines on the RIGHT EDGE (see minimap-column.tsx).
 * Pure + capped so a pathological squiggle flood stays cheap. */

/** One diagnostic mark: a 0-based line index + its severity. */
export interface MinimapDiagnosticMark {
    line: number;
    severity: "error" | "warning";
}

/** Cap on rendered diagnostic marks — the quadtree index below keeps 2,000 of them cheap to paint. */
export const MINIMAP_DIAGNOSTIC_MARK_CAP = 2_000;

/**
 * Build the (capped) diagnostic mark set from 1-based error/warning line
 * numbers. A line carrying BOTH severities keeps the error (the stronger
 * signal); the output is line-ascending so the cap drops the deepest
 * lines, not the first ones. `capped` is how many marks fell past the cap
 * (the "+N more" title suffix).
 */
export function minimapDiagnosticMarks(
    errorLines: readonly number[] | undefined,
    warningLines: readonly number[] | undefined,
    cap: number = MINIMAP_DIAGNOSTIC_MARK_CAP
): { marks: MinimapDiagnosticMark[]; capped: number } {
    const toIndexSet = (rows: readonly number[] | undefined): Set<number> => {
        const out = new Set<number>();
        for (const n of rows ?? []) {
            if (Number.isFinite(n) && n >= 1) out.add(Math.floor(n) - 1);
        }
        return out;
    };
    const errors = toIndexSet(errorLines);
    const warnings = toIndexSet(warningLines);
    const marks: MinimapDiagnosticMark[] = [];
    const all = new Set<number>([...errors, ...warnings]);
    const sorted = [...all].sort((a, b) => a - b);
    for (const line of sorted) {
        marks.push(errors.has(line) ? {line, severity: "error"} : {line, severity: "warning"});
    }
    const capped = Math.max(0, marks.length - cap);
    return {marks: marks.slice(0, cap), capped};
}

/* ── DIAGNOSTIC LEVEL-OF-DETAIL ──────────────────────────────────────
 * The hard cap above DROPS every mark past 2,000 — a squiggle flood (a
 * generated file, a vendored bundle) silently loses its tail. The LOD
 * function below keeps the whole picture at every scale instead:
 *   · at or under the cap → the EXACT marks (nothing changes);
 *   · beyond the cap → the marks aggregate into per-severity BANDS —
 *     one bar per MINIMAP_DIAGNOSTIC_BAND_PX slice of the rail's
 *     height, colored by the band's DOMINANT severity (ties go to
 *     error, matching the error-wins rule of the mark set) and carrying
 *     the exact per-severity counts for its tooltip. */

/** One LOD band: a horizontal slice of the rail with its exact counts. */
export interface MinimapDiagnosticBand {
    /** The band's top edge in rail pixels (bandIndex × bandPx). */
    y: number;
    /** The band's height in pixels (bandPx, clamped to the rail bottom). */
    height: number;
    /** The band's dominant severity (ties → error, the stronger signal). */
    severity: "error" | "warning";
    /** Exact error-mark count inside the band. */
    errors: number;
    /** Exact warning-mark count inside the band. */
    warnings: number;
}

/** The size of one aggregation band, in rail pixels. */
export const MINIMAP_DIAGNOSTIC_BAND_PX = 24;

/** The LOD plan for a diagnostic set — exact marks or aggregated bands. */
export type MinimapDiagnosticLod =
    | { mode: "marks"; marks: MinimapDiagnosticMark[]; capped: 0 }
    | { mode: "bands"; bands: MinimapDiagnosticBand[]; total: number; capped: 0 };

/**
 * The dynamic level-of-detail: exact marks at or under the cap, banded
 * aggregation beyond it. `lineCount` maps line numbers to rail pixels
 * (the same minimapLineY the density rows use) and `height` is the
 * rail's painted height. Pure + unit-tested.
 */
export function minimapDiagnosticLod(
    errorLines: readonly number[] | undefined,
    warningLines: readonly number[] | undefined,
    lineCount: number,
    height: number,
    cap: number = MINIMAP_DIAGNOSTIC_MARK_CAP,
    bandPx: number = MINIMAP_DIAGNOSTIC_BAND_PX
): MinimapDiagnosticLod {
    // The FULL mark set first — nothing is dropped at this stage.
    const {marks} = minimapDiagnosticMarks(errorLines, warningLines, Number.POSITIVE_INFINITY);
    if (marks.length <= cap) {
        return {mode: "marks", marks, capped: 0};
    }
    // Band aggregation: bucket each mark by the rail pixel its line maps
    // to, count severities per bucket, and let the dominant severity win.
    const bandCount = Math.max(1, Math.ceil(height / bandPx));
    const errors = new Array<number>(bandCount).fill(0);
    const warnings = new Array<number>(bandCount).fill(0);
    for (const mark of marks) {
        if (mark.line >= lineCount) continue;
        const y = minimapLineY(mark.line, lineCount, height);
        const band = Math.min(bandCount - 1, Math.floor(y / bandPx));
        if (mark.severity === "error") errors[band]!++;
        else warnings[band]!++;
    }
    const bands: MinimapDiagnosticBand[] = [];
    for (let b = 0; b < bandCount; b++) {
        const e = errors[b]!;
        const w = warnings[b]!;
        if (e === 0 && w === 0) continue;
        bands.push({
            y: b * bandPx,
            height: Math.max(1, Math.min(bandPx, height - b * bandPx)),
            severity: e >= w ? "error" : "warning",
            errors: e,
            warnings: w,
        });
    }
    return {mode: "bands", bands, total: marks.length, capped: 0};
}

/* ── DIAGNOSTIC MARK QUADTREE ──────────────────────────────────────
 * The cap at 2,000 means the canvas renderer's mark pass must not
 * degrade per frame with the mark count — a flat per-paint loop over
 * every mark is O(n) on every scroll tick. The quadtree below is the
 * spatial index that replaces the scan: each mark's painted rectangle
 * (its line's y under the SAME minimapLineY mapping, the right-edge x
 * band) is inserted once per diagnostic/geometry change (the component
 * memoizes the tree), and every paint frame range-queries just the
 * band it draws — O(log n + visible) per frame with the exact
 * per-line geometry preserved. Pure geometry, float-safe, unit-tested. */

/** A painted rectangle in minimap canvas space (CSS pixels). */
export interface MinimapRect {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** One indexed item: a diagnostic mark plus the rect its paint draws. */
export interface MinimapQuadtreeItem {
    rect: MinimapRect;
    mark: MinimapDiagnosticMark;
}

/** Entries a quadtree leaf holds before it subdivides into quadrants. */
export const MINIMAP_QUADTREE_CAPACITY = 8;

/** The mark tick's width and height on the rail's right edge, in pixels. */
export const MINIMAP_DIAGNOSTIC_MARK_PX = 2;
/** The tick's x offset from the rail's right edge, in pixels. */
export const MINIMAP_DIAGNOSTIC_MARK_INSET = 3;

/** Do two rects share interior area? — pixel-style half-open edges, pure. */
function RectsOverlap(a: MinimapRect, b: MinimapRect): boolean {
    return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

/** Does `inner` sit entirely inside `outer`? — pure. */
function RectContains(outer: MinimapRect, inner: MinimapRect): boolean {
    return inner.x >= outer.x && inner.y >= outer.y && inner.x + inner.w <= outer.x + outer.w && inner.y + inner.h <= outer.y + outer.h;
}

/** A pure containment quadtree over axis-aligned rects — the marks' spatial index.
 *  Each item is stored exactly once at the DEEPEST node that fully
 *  contains its rect (items straddling a split's center line stay at
 *  the splitting node, so queries never see duplicates); a range query
 *  walks only the nodes whose bounds overlap the query and returns the
 *  stored items whose rects intersect it. */
export class Quadtree {
    private readonly bounds: MinimapRect;
    private readonly capacity: number;
    private leafItems: MinimapQuadtreeItem[] = [];
    private children: Quadtree[] | null = null;
    private storedCount = 0;

    public constructor(bounds: MinimapRect, capacity: number = MINIMAP_QUADTREE_CAPACITY) {
        this.bounds = bounds;
        this.capacity = Math.max(1, Math.floor(capacity));
    }

    /** How many items the whole subtree stores. */
    public get size(): number {
        return this.storedCount;
    }

    /** Insert one item — false (and no count) when its rect misses the bounds entirely. */
    public insert(item: MinimapQuadtreeItem): boolean {
        if (!RectsOverlap(this.bounds, item.rect)) return false;
        this.storedCount += 1;
        if (this.children === null && this.leafItems.length < this.capacity) {
            this.leafItems.push(item);
            return true;
        }
        if (this.children === null) this.subdivide();
        return this.insertIntoChild(item);
    }

    /** Every stored item whose rect intersects `range` (in tree order, not line order). */
    public queryRange(range: MinimapRect): MinimapQuadtreeItem[] {
        const out: MinimapQuadtreeItem[] = [];
        this.collect(range, out);
        return out;
    }

    /** Drop every item, keeping the bounds and capacity for a rebuild. */
    public clear(): void {
        this.leafItems = [];
        this.children = null;
        this.storedCount = 0;
    }

    /** Split into four quadrants and re-seat the leaf's items (center-straddlers stay here). */
    private subdivide(): void {
        const {x, y, w, h} = this.bounds;
        const halfW = w / 2;
        const halfH = h / 2;
        this.children = [
            new Quadtree({x, y, w: halfW, h: halfH}, this.capacity),
            new Quadtree({x: x + halfW, y, w: halfW, h: halfH}, this.capacity),
            new Quadtree({x, y: y + halfH, w: halfW, h: halfH}, this.capacity),
            new Quadtree({x: x + halfW, y: y + halfH, w: halfW, h: halfH}, this.capacity),
        ];
        const reseat = this.leafItems;
        this.leafItems = [];
        for (const item of reseat) this.insertIntoChild(item);
    }

    /** Descend into the one child that fully contains the rect, or keep it at this node. */
    private insertIntoChild(item: MinimapQuadtreeItem): boolean {
        for (const child of this.children ?? []) {
            if (RectContains(child.bounds, item.rect)) return child.insert(item);
        }
        this.leafItems.push(item);
        return true;
    }

    /** Depth-first collection — each node tests its own items, then the overlapping children. */
    private collect(range: MinimapRect, out: MinimapQuadtreeItem[]): void {
        if (!RectsOverlap(this.bounds, range)) return;
        for (const item of this.leafItems) {
            if (RectsOverlap(item.rect, range)) out.push(item);
        }
        for (const child of this.children ?? []) child.collect(range, out);
    }
}

/**
 * Build the diagnostic-marks quadtree for a `width` × `height` rail — one
 * right-edge tick rect per mark, at the exact minimapLineY its line's
 * density row uses. Marks outside the buffer never enter the tree, so a
 * paint's range query over the tick band draws exactly the in-range
 * marks. Pure + unit-tested.
 */
export function minimapDiagnosticQuadtree(
    marks: readonly MinimapDiagnosticMark[],
    lineCount: number,
    width: number,
    height: number
): Quadtree {
    const tree = new Quadtree({x: 0, y: 0, w: Math.max(1, width), h: Math.max(1, height)});
    if (lineCount <= 0 || width <= 0 || height <= 0) return tree;
    const tickX = width - MINIMAP_DIAGNOSTIC_MARK_INSET;
    for (const mark of marks) {
        if (mark.line < 0 || mark.line >= lineCount) continue;
        tree.insert({
            rect: {x: tickX, y: minimapLineY(mark.line, lineCount, height), w: MINIMAP_DIAGNOSTIC_MARK_PX, h: MINIMAP_DIAGNOSTIC_MARK_PX},
            mark,
        });
    }
    return tree;
}

/**
 * Compute the per-line stats for the whole buffer (one pass, no
 * allocation beyond the result array). `text.split("\n")` semantics —
 * a trailing newline yields a final empty line, matching the line
 * count the gutter and the 8000-line cap use.
 */
export function minimapLineStats(text: string): MinimapLineStat[] {
    const lines = text.split("\n");
    const out: MinimapLineStat[] = new Array(lines.length);
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        out[i] = {bucket: indentBucketOf(line), length: leadingTrimmedLength(line)};
    }
    return out;
}

/** Length of the line minus its LEADING whitespace (module-private —
 *  only the leading side shortens the bar; trailing spaces never
 *  pushed pixels anyway, but the intent stays explicit + testable). */
function leadingTrimmedLength(line: string): number {
    let start = 0;
    while (start < line.length) {
        const ch = line.charCodeAt(start);
        if (ch === 32 || ch === 9) start++;
        else break;
    }
    return line.length - start;
}
