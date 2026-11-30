/**
 * tutor-diagram — the PURE memory-model pipeline behind the
 * Step-through tutor's visualization, extracted from
 * src/components/tutor-view.tsx ("export the figure" round) so
 * BOTH the live panel AND the export builders (trace-export.ts,
 * full-export.ts) share one implementation:
 *
 *   events ──deriveFrames──▶ stack frames ──buildDiagram──▶ laid-out
 *   Diagram {frames, nodes, edges} ──<svg>──▶ the live panel renders
 *   it with framer-motion; diagramToSvg() serializes the SAME layout
 *   into a standalone, self-contained SVG string for the exports
 *   (HTML / PNG / PDF / Markdown / the page-level "export everything").
 *
 * Everything here is pure and React-free (unit-testable in node).
 */

import {truncateValue, visibleLocals} from "@/lib/tutor-narration";

/* ── backend contract (shared with the panel) ────────────────────── */

export type TraceEventKind = "line" | "call" | "return" | "exception";

export interface TimeTravelEvent {
    line: number;
    event: TraceEventKind;
    locals: Record<string, string>;
    func?: string;
}

export interface TimeTravelTrace {
    ok: boolean;
    fileName: string;
    totalEvents: number;
    capped: boolean;
    stdout: Array<{ afterEvent: number; text: string }>;
    events: TimeTravelEvent[];
    error?: string;
}

/** Structural event shape the derivation accepts — TimeTravelEvent
 *  itself, AND the looser trace-export TraceLike events (whose `event`
 *  is a plain string), so the full-export collector can build figures
 *  straight from its TraceLike payloads. */
export interface TraceEventLike {
    line: number;
    event: string;
    locals: Record<string, string>;
    func?: string;
}

/* ── stack derivation (pure) ─────────────────────────────────────── */

export interface DerivedFrame {
    key: string;
    func: string;
    locals: Record<string, string>;
    returning: boolean;
}

/** Frames at step `upto`: calls push, returns pop — but a return at r
 * keeps its frame visible (tinted) AT step r and pops it from r+1 on,
 * so the learner sees the frame "leave" as they scrub past the return. */
export function deriveFrames(events: TraceEventLike[], upto: number): DerivedFrame[] {
    const frames: DerivedFrame[] = [];
    const pops: number[] = []; // event index whose FOLLOWING event pops the frame
    for (let j = 0; j <= upto && j < events.length; j++) {
        const ev = events[j];
        if (!ev) continue;
        while (pops.length > 0 && pops[0] !== undefined && pops[0] <= j) {
            pops.shift();
            if (frames.length > 0) frames.pop();
        }
        if (ev.event === "call") {
            frames.push({key: `call-${j}`, func: ev.func ?? "<module>", locals: ev.locals, returning: false});
        } else if (ev.event === "return") {
            if (frames.length === 0) {
                frames.push({key: `frame-${j}`, func: ev.func ?? "<module>", locals: ev.locals, returning: true});
            } else {
                const top = frames[frames.length - 1]!;
                top.locals = ev.locals;
                top.returning = true;
                if (ev.func && top.func === "<module>") top.func = ev.func;
            }
            pops.push(j + 1);
        } else {
            // line / exception — execution is in the top frame; a first event
            // without a call (module-level) seeds the frame defensively.
            if (frames.length === 0) {
                frames.push({key: `frame-${j}`, func: ev.func ?? "<module>", locals: ev.locals, returning: false});
            } else {
                const top = frames[frames.length - 1]!;
                top.locals = ev.locals;
                top.returning = false;
                if (ev.func && top.func === "<module>") top.func = ev.func;
            }
        }
    }
    return frames;
}

/* ── minimal repr parsing (pure, unit-testable style) ────────────── */

export interface Parsed {
    val: HeapVal;
    repr: string;
}

export type HeapVal =
    | { kind: "int" | "float" | "bool" | "none" | "str"; text: string }
    | { kind: "list" | "tuple"; items: Parsed[]; total: number }
    | { kind: "dict"; pairs: Array<{ key: string; value: Parsed }>; total: number }
    | { kind: "other"; text: string };

const PY_ESCAPES: Record<string, string> = {
    "\\": "\\",
    n: "\n",
    t: "\t",
    r: "\r",
    "'": "'",
    '"': '"',
};

function unescapePy(s: string): string {
    let out = "";
    for (let i = 0; i < s.length; i++) {
        const c = s[i]!;
        if (c === "\\" && i + 1 < s.length) {
            const nxt = s[i + 1]!;
            const mapped = PY_ESCAPES[nxt];
            if (mapped !== undefined) {
                out += mapped;
                i++;
                continue;
            }
        }
        out += c;
    }
    return out;
}

/** Split `body` on `sep` at bracket depth 0, quote-aware. */
function splitTopLevel(body: string, sep: string): string[] {
    const out: string[] = [];
    let depth = 0;
    let start = 0;
    let quote: string | null = null;
    for (let i = 0; i < body.length; i++) {
        const c = body[i]!;
        if (quote !== null) {
            if (c === "\\") i++;
            else if (c === quote) quote = null;
            continue;
        }
        if (c === "'" || c === '"') {
            quote = c;
        } else if (c === "[" || c === "(" || c === "{") {
            depth++;
        } else if (c === "]" || c === ")" || c === "}") {
            depth = Math.max(0, depth - 1);
        } else if (c === sep && depth === 0) {
            out.push(body.slice(start, i));
            start = i + 1;
        }
    }
    out.push(body.slice(start));
    return out
        .map((s) => s.trim())
        .filter((s) => s.length > 0);
}

const truncate = truncateValue;

/** Parse a python repr minimally: scalars, str, list/tuple, dict.
 * Anything else (or too deeply nested) degrades to "other". */
export function parseRepr(raw: string, depth: number): Parsed {
    const s = raw.trim();
    if (s === "True" || s === "False") return {val: {kind: "bool", text: s}, repr: s};
    if (s === "None") return {val: {kind: "none", text: "None"}, repr: s};
    if (/^[+-]?\d+$/.test(s)) return {val: {kind: "int", text: s}, repr: s};
    if (/^[+-]?(\d+\.\d*|\.\d+|\d+)([eE][+-]?\d+)?$/.test(s) && /[.eE]/.test(s)) {
        return {val: {kind: "float", text: s}, repr: s};
    }
    if (s.length >= 2 && (s[0] === "'" || s[0] === '"') && s[s.length - 1] === s[0]) {
        return {val: {kind: "str", text: unescapePy(s.slice(1, -1))}, repr: s};
    }
    if (depth < 3) {
        if (s.startsWith("[") && s.endsWith("]")) {
            const items = splitTopLevel(s.slice(1, -1), ",").map((p) => parseRepr(p, depth + 1));
            return {val: {kind: "list", items, total: items.length}, repr: s};
        }
        if (s.startsWith("(") && s.endsWith(")")) {
            const items = splitTopLevel(s.slice(1, -1), ",").map((p) => parseRepr(p, depth + 1));
            return {val: {kind: "tuple", items, total: items.length}, repr: s};
        }
        if (s.startsWith("{") && s.endsWith("}")) {
            const pairs = splitTopLevel(s.slice(1, -1), ",").map((entry): { key: string; value: Parsed } => {
                const parts = splitTopLevel(entry, ":");
                if (parts.length < 2) {
                    return {key: truncate(entry, 10), value: parseRepr(entry, depth + 1)};
                }
                const keyParsed = parseRepr(parts[0]!, depth + 1);
                // dict keys render as inline text: unquote strings, raw otherwise
                const keyText = keyParsed.val.kind === "str" ? keyParsed.val.text : truncate(parts[0]!, 10);
                return {key: keyText, value: parseRepr(parts.slice(1).join(":"), depth + 1)};
            });
            return {val: {kind: "dict", pairs, total: pairs.length}, repr: s};
        }
    }
    return {val: {kind: "other", text: truncate(s, 60)}, repr: s};
}

/* ── memory-model layout (pure) ──────────────────────────────────── */
/* viewBox geometry: stack column left, heap in two columns right
 * (col A = objects referenced straight from a stack local, col B =
 * values referenced only through a list slot / dict row). */

export const STACK_X = 16;
const STACK_W = 248;
const FRAME_HEADER = 26;
const CHIP_H = 22;
const FRAME_GAP = 12;
const STACK_TOP = 34;
export const COL_A_X = 330;
const COL_A_W = 190;
const COL_A_TOP = 34;
const COL_B_X = 544;
const COL_B_W = 112;
const COL_B_TOP = 34;
const VIEW_W = 672;
const MAX_FRAME_LOCALS = 10;
const MAX_LIST_SLOTS = 8;
const MAX_DICT_SLOTS = 6;

export const KIND_LABEL: Record<HeapVal["kind"], string> = {
    int: "int",
    float: "float",
    bool: "bool",
    none: "None",
    str: "str",
    list: "list",
    tuple: "tuple",
    dict: "dict",
    other: "object",
};

export interface Chip {
    name: string;
    value: string;
    cy: number;
}

export interface LaidFrame {
    key: string;
    func: string;
    x: number;
    y: number;
    w: number;
    h: number;
    chips: Chip[];
    moreLocals: number;
    returning: boolean;
    current: boolean;
    empty: boolean;
}

export interface SlotRow {
    label: string;
    targetId: string;
    cy: number;
}

export interface LaidNode {
    id: string;
    kind: HeapVal["kind"];
    text: string; // main value / repr text
    shape: "circle" | "pill" | "box";
    x: number;
    cx: number;
    y: number;
    w: number;
    r: number;
    shapeH: number; // shape only
    boxH: number; // shape + type-label strip
    labelY: number;
    slots: SlotRow[];
    slotMore: number;
    refs: number;
}

export interface LaidEdge {
    d: string;
    ax: number;
    ay: number;
    deg: number;
    emphasis: boolean;
}

export interface Diagram {
    width: number;
    height: number;
    frames: LaidFrame[];
    nodes: LaidNode[];
    edges: LaidEdge[];
}

type ScalarVal = Extract<HeapVal, { kind: "int" | "float" | "bool" | "none" | "str" }>;
type ContainerVal = Extract<HeapVal, { kind: "list" | "tuple" | "dict" }>;
type ListLikeVal = Extract<HeapVal, { kind: "list" | "tuple" }>;

export function isListLike(val: ContainerVal): val is ListLikeVal {
    return val.kind !== "dict";
}

export function isScalar(val: HeapVal): val is ScalarVal {
    return val.kind !== "list" && val.kind !== "tuple" && val.kind !== "dict" && val.kind !== "other";
}

export function isContainer(val: HeapVal): val is ContainerVal {
    return val.kind === "list" || val.kind === "tuple" || val.kind === "dict";
}

export function buildDiagram(frames: DerivedFrame[]): Diagram {
    /* pass 1 — lay the stack frames and their local chips */
    const laidFrames: LaidFrame[] = [];
    const chipRefs: Array<{ chip: Chip; id: string; frameIdx: number }> = [];
    const seeds = new Map<string, { val: HeapVal; repr: string }>();
    // scalars dedupe by value (python interns small ints / common strings —
    // one node, many arrows, identity made visible); containers dedupe by
    // repr so the SAME list passed into a call renders as one shared node.
    const register = (val: HeapVal, repr: string): string => {
        const id = isScalar(val) ? `${val.kind}:${val.text}` : `r:${repr}`;
        if (!seeds.has(id)) seeds.set(id, {val, repr});
        return id;
    };

    let fy = STACK_TOP;
    for (let fi = 0; fi < frames.length; fi++) {
        const f = frames[fi]!;
        const entries = visibleLocals(f.locals);
        const shown = entries.slice(0, MAX_FRAME_LOCALS);
        const more = entries.length - shown.length;
        const h =
            FRAME_HEADER + shown.length * CHIP_H + (more > 0 ? 16 : 0) + (entries.length === 0 ? 14 : 0) + 8;
        const chips: Chip[] = shown.map(([name, value], i) => ({
            name,
            value,
            cy: fy + FRAME_HEADER + i * CHIP_H + CHIP_H / 2,
        }));
        for (const chip of chips) {
            const id = register(parseRepr(chip.value, 0).val, chip.value);
            chipRefs.push({chip, id, frameIdx: fi});
        }
        laidFrames.push({
            key: f.key,
            func: f.func,
            x: STACK_X,
            y: fy,
            w: STACK_W,
            h,
            chips,
            moreLocals: more,
            returning: f.returning,
            current: fi === frames.length - 1,
            empty: entries.length === 0,
        });
        fy += h + FRAME_GAP;
    }

    /* pass 2 — expand container nodes: each slot references an element node */
    interface InnerRef {
        containerId: string;
        row: number;
        label: string;
        targetId: string;
    }

    const innerRefs: InnerRef[] = [];
    const colBOrder: string[] = [];
    const colBSeen = new Set<string>();
    const chipIds = new Set(chipRefs.map((r) => r.id));
    const enqueueColB = (id: string) => {
        if (!chipIds.has(id) && !colBSeen.has(id)) {
            colBSeen.add(id);
            colBOrder.push(id);
        }
    };
    for (const [id, seed] of seeds) {
        const val = seed.val;
        if (!isContainer(val)) continue;
        // only containers referenced straight from the stack render slots —
        // nested ones are compact boxes, so their children stay inline text
        if (!chipIds.has(id)) continue;
        if (isListLike(val)) {
            const shown = Math.min(val.items.length, MAX_LIST_SLOTS);
            for (let i = 0; i < shown; i++) {
                const child = val.items[i]!;
                const childId = register(child.val, child.repr);
                enqueueColB(childId);
                innerRefs.push({containerId: id, row: i, label: String(i), targetId: childId});
            }
        } else {
            const shown = Math.min(val.pairs.length, MAX_DICT_SLOTS);
            for (let i = 0; i < shown; i++) {
                const pair = val.pairs[i]!;
                const childId = register(pair.value.val, pair.value.repr);
                enqueueColB(childId);
                innerRefs.push({containerId: id, row: i, label: pair.key, targetId: childId});
            }
        }
    }

    /* pass 3 — column assignment: col A = referenced straight from the stack */
    const colAList = [...chipIds];

    /* pass 4 — order col A by the y of its lowest referencing chip, so the
     * reference arrows fan out in roughly parallel bands instead of crossing */
    const minCy = new Map<string, number>();
    for (const r of chipRefs) {
        const cur = minCy.get(r.id);
        if (cur === undefined || r.chip.cy < cur) minCy.set(r.id, r.chip.cy);
    }
    colAList.sort((a, b) => (minCy.get(a) ?? 0) - (minCy.get(b) ?? 0));

    /* pass 5 — stack both heap columns */
    const laid = new Map<string, LaidNode>();
    const layScalar = (id: string, val: ScalarVal, col: 0 | 1, y: number): LaidNode => {
        if (val.kind === "str") {
            const maxChars = col === 0 ? 24 : 13;
            const text = truncate(val.text, maxChars);
            const w = Math.min(col === 0 ? COL_A_W - 8 : COL_B_W, Math.max(46, 26 + text.length * 6.2));
            const x = (col === 0 ? COL_A_X : COL_B_X) + ((col === 0 ? COL_A_W : COL_B_W) - w) / 2;
            const shapeH = col === 0 ? 26 : 22;
            return {
                id, kind: val.kind, text, shape: "pill",
                x, cx: x + w / 2, y, w, r: 0, shapeH,
                boxH: shapeH + 12, labelY: y + shapeH + 9,
                slots: [], slotMore: 0, refs: 0,
            };
        }
        const r = col === 0 ? 17 : 14;
        const colX = col === 0 ? COL_A_X : COL_B_X;
        const colW = col === 0 ? COL_A_W : COL_B_W;
        const text = truncate(val.text, col === 0 ? 14 : 9);
        return {
            id, kind: val.kind, text, shape: "circle",
            x: colX + (colW - r * 2) / 2, cx: colX + colW / 2, y, w: r * 2, r,
            shapeH: r * 2, boxH: r * 2 + 12, labelY: y + r * 2 + 9,
            slots: [], slotMore: 0, refs: 0,
        };
    };
    const layContainer = (id: string, val: ContainerVal, repr: string, col: 0 | 1, y: number): LaidNode => {
        const kind = val.kind;
        if (col === 1) {
            // nested containers render compact — their own repr in a small box
            return {
                id, kind, text: truncate(repr, 13), shape: "box",
                x: COL_B_X, cx: COL_B_X + COL_B_W / 2, y, w: COL_B_W, r: 0,
                shapeH: 22, boxH: 34, labelY: y + 31,
                slots: [], slotMore: 0, refs: 0,
            };
        }
        const pairs: Array<{ label: string; childId: string }> = [];
        let total = 0;
        if (isListLike(val)) {
            total = val.total;
            const shown = Math.min(val.items.length, MAX_LIST_SLOTS);
            for (let i = 0; i < shown; i++) pairs.push({
                label: String(i),
                childId: register(val.items[i]!.val, val.items[i]!.repr)
            });
        } else {
            total = val.total;
            const shown = Math.min(val.pairs.length, MAX_DICT_SLOTS);
            for (let i = 0; i < shown; i++) pairs.push({
                label: val.pairs[i]!.key,
                childId: register(val.pairs[i]!.value.val, val.pairs[i]!.value.repr)
            });
        }
        const shownRows = pairs.length;
        const slotMore = Math.max(0, total - shownRows);
        const shapeH = 22 + shownRows * 20 + (slotMore > 0 ? 16 : 0) + 6;
        const slots: SlotRow[] = pairs.map((p, i) => ({
            label: p.label,
            targetId: p.childId,
            cy: y + 22 + i * 20 + 10,
        }));
        return {
            id, kind, text: "", shape: "box",
            x: COL_A_X, cx: COL_A_X + COL_A_W / 2, y, w: COL_A_W, r: 0,
            shapeH, boxH: shapeH, labelY: -1,
            slots, slotMore, refs: 0,
        };
    };
    const layOther = (id: string, repr: string, col: 0 | 1, y: number): LaidNode => {
        if (col === 0) {
            return {
                id, kind: "other", text: truncate(repr, 26), shape: "box",
                x: COL_A_X, cx: COL_A_X + COL_A_W / 2, y, w: COL_A_W, r: 0,
                shapeH: 24, boxH: 36, labelY: y + 33,
                slots: [], slotMore: 0, refs: 0,
            };
        }
        return {
            id, kind: "other", text: truncate(repr, 13), shape: "box",
            x: COL_B_X, cx: COL_B_X + COL_B_W / 2, y, w: COL_B_W, r: 0,
            shapeH: 22, boxH: 34, labelY: y + 31,
            slots: [], slotMore: 0, refs: 0,
        };
    };

    let ya = COL_A_TOP;
    for (const id of colAList) {
        const seed = seeds.get(id);
        if (!seed) continue;
        const val = seed.val;
        let n: LaidNode;
        if (isScalar(val)) n = layScalar(id, val, 0, ya);
        else if (isContainer(val)) n = layContainer(id, val, seed.repr, 0, ya);
        else n = layOther(id, seed.repr, 0, ya);
        laid.set(id, n);
        ya += n.boxH + 14;
    }
    let yb = COL_B_TOP;
    for (const id of colBOrder) {
        const seed = seeds.get(id);
        if (!seed) continue;
        const val = seed.val;
        let n: LaidNode;
        if (isScalar(val)) n = layScalar(id, val, 1, yb);
        else if (isContainer(val)) n = layContainer(id, val, seed.repr, 1, yb);
        else n = layOther(id, seed.repr, 1, yb);
        laid.set(id, n);
        yb += n.boxH + 14;
    }

    /* pass 6 — reference edges. Ports fan along the target's left/top edge
     * so several arrows into one shared node stay distinguishable. */
    const incoming = new Map<string, Array<{ x1: number; y1: number; emphasis: boolean; mode: "left" | "top" }>>();
    const pushIncoming = (targetId: string, e: { x1: number; y1: number; emphasis: boolean; mode: "left" | "top" }) => {
        const list = incoming.get(targetId);
        if (list) list.push(e);
        else incoming.set(targetId, [e]);
    };
    for (const r of chipRefs) {
        pushIncoming(r.id, {
            x1: STACK_X + STACK_W + 2,
            y1: r.chip.cy,
            emphasis: r.frameIdx === laidFrames.length - 1,
            mode: "left",
        });
    }
    for (const ir of innerRefs) {
        const container = laid.get(ir.containerId);
        const target = laid.get(ir.targetId);
        if (!container || !target) continue;
        const slot = container.slots[ir.row];
        if (!slot) continue;
        // a slot pointing at a value that is ALSO a stack local (col A)
        // wraps over the node's top edge; col-B targets enter from the left.
        pushIncoming(ir.targetId, {
            x1: container.x + container.w + 2,
            y1: slot.cy,
            emphasis: false,
            mode: chipIds.has(ir.targetId) ? "top" : "left",
        });
    }
    const edges: LaidEdge[] = [];
    const refsCount = new Map<string, number>();
    for (const [targetId, list] of incoming) {
        refsCount.set(targetId, list.length);
        const n = laid.get(targetId);
        if (!n) continue;
        const sorted = [...list].sort((a, b) => a.y1 - b.y1);
        const lefts = sorted.filter((e) => e.mode === "left");
        const tops = sorted.filter((e) => e.mode === "top");
        lefts.forEach((e, i) => {
            const py = n.y + (n.shapeH * (i + 1)) / (lefts.length + 1);
            const x2 = n.x;
            const dx = Math.max(30, Math.abs(x2 - e.x1) * 0.5);
            const c1x = e.x1 + dx;
            const c2x = x2 - dx;
            // control P2 shares the target y → the end tangent is horizontal,
            // so the arrowhead points straight into the left edge.
            edges.push({
                d: `M ${e.x1} ${e.y1} C ${c1x} ${e.y1}, ${c2x} ${py}, ${x2} ${py}`,
                ax: x2,
                ay: py,
                deg: 0,
                emphasis: e.emphasis,
            });
        });
        tops.forEach((e, i) => {
            const px = n.x + (n.w * (i + 1)) / (tops.length + 1);
            const x2 = px;
            const y2 = n.y - 1;
            // end tangent is vertical (pointing down into the top edge)
            edges.push({
                d: `M ${e.x1} ${e.y1} C ${e.x1 + 46} ${e.y1}, ${x2} ${y2 - 46}, ${x2} ${y2}`,
                ax: x2,
                ay: y2,
                deg: 90,
                emphasis: e.emphasis,
            });
        });
    }

    const height = Math.max(fy, ya, yb) + 12;
    return {
        width: VIEW_W,
        height: Math.max(height, 120),
        frames: laidFrames,
        nodes: [...laid.values()].map((n) => ({...n, refs: refsCount.get(n.id) ?? 0})),
        edges,
    };
}

/* ── standalone SVG serialization (the EXPORTED figure) ──────────── */

/** The two palettes the exported figure ships in — "dark" matches the
 * standalone HTML export surface (#0d1117 GitHub-dark), "light" the
 * ink-friendly PDF / Markdown surfaces. Literal colors: the SVG must
 * render with ZERO app CSS (no Tailwind currentColor tricks). */
export interface DiagramSvgOptions {
    dark?: boolean;
    /** Optional intrinsic pixel scale (rasterizers want ≥ 1.5 for
     * crisp text); does not affect the viewBox. */
    scale?: number;
}

/** Escape a text payload for XML character data / attributes. */
function svgEsc(text: string): string {
    return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;");
}

const N = (v: number): string => (Number.isFinite(v) ? String(Math.round(v * 100) / 100) : "0");

/** Serialize a laid-out Diagram into a standalone, self-contained SVG
 *  string — the SAME geometry the live panel renders (frames, chips,
 *  heap nodes, slot rows, curved reference edges with arrowheads), with
 *  literal colors and no external CSS, so it can be embedded in the
 *  HTML export, rasterized to PNG, inlined in Markdown, or drawn into
 *  the PDF report. Well-formed XML: every tag closed, every attribute
 *  quoted (a hard requirement of the XHTML foreignObject rasterizer). */
export function diagramToSvg(diagram: Diagram, opts: DiagramSvgOptions = {}): string {
    const dark = opts.dark !== false; // default dark — the HTML export surface
    const scale = opts.scale && opts.scale > 0 ? opts.scale : 1;
    const fg = dark ? "#c9d1d9" : "#1f2328";
    const muted = dark ? "#8b949e" : "#57606a";
    const emerald = dark ? "#3fb950" : "#1a7f37";
    const amber = dark ? "#e3b341" : "#9a6700";
    const out: string[] = [];

    out.push(
        `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${N(diagram.width)} ${N(diagram.height)}"` +
        ` width="${N(diagram.width * scale)}" height="${N(diagram.height * scale)}" role="img"` +
        ` font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"` +
        ` style="max-width:100%;height:auto">`
    );

    // Column headers.
    out.push(`<g fill="${muted}">`);
    out.push(`<text x="${STACK_X}" y="14" font-size="9" letter-spacing="1.2" font-weight="600">CALL STACK</text>`);
    out.push(`<text x="${COL_A_X}" y="14" font-size="9" letter-spacing="1.2" font-weight="600">HEAP — OBJECTS</text>`);
    out.push(`</g>`);

    // Reference edges under the boxes (arrowheads included).
    out.push(`<g fill="none">`);
    for (const e of diagram.edges) {
        const color = e.emphasis ? fg : muted;
        out.push(
            `<path d="${svgEsc(e.d)}" stroke="${color}" stroke-opacity="${e.emphasis ? 0.7 : 0.4}"` +
            ` stroke-width="${e.emphasis ? 1.5 : 1.1}" fill="none"/>`
        );
        out.push(
            `<path d="M0 0 L-9 4.2 L-9 -4.2 Z" transform="translate(${N(e.ax)} ${N(e.ay)}) rotate(${N(e.deg)})"` +
            ` fill="${color}" fill-opacity="0.8" stroke="none"/>`
        );
    }
    out.push(`</g>`);

    // Stack frames (current = emerald, returning = amber, else foreground).
    for (const f of diagram.frames) {
        const tint = f.returning ? amber : f.current ? emerald : fg;
        const strong = f.current || f.returning;
        out.push(`<g>`);
        out.push(
            `<rect x="${N(f.x)}" y="${N(f.y)}" width="${N(f.w)}" height="${N(f.h)}" rx="8"` +
            ` fill="${tint}" fill-opacity="${strong ? 0.05 : 0.03}"` +
            ` stroke="${tint}" stroke-opacity="${strong ? 0.8 : 0.3}" stroke-width="${strong ? 1.5 : 1}"/>`
        );
        out.push(
            `<text x="${N(f.x + 10)}" y="${N(f.y + 16)}" font-size="11" font-weight="600"` +
            ` fill="${f.current ? fg : muted}">${svgEsc(truncate(f.func, 24))}</text>`
        );
        for (const c of f.chips) {
            out.push(
                `<rect x="${N(f.x + 6)}" y="${N(c.cy - 9)}" width="${N(f.w - 12)}" height="18" rx="4"` +
                ` fill="${fg}" fill-opacity="0.06" stroke="none"/>`
            );
            out.push(
                `<text x="${N(f.x + 12)}" y="${N(c.cy + 3.5)}" font-size="10" fill="${fg}">${svgEsc(truncate(c.name, 15))}</text>`
            );
            out.push(
                `<text x="${N(f.x + 106)}" y="${N(c.cy + 3.5)}" font-size="9.5" fill="${muted}">${svgEsc(truncate(c.value, 24))}</text>`
            );
        }
        if (f.moreLocals > 0) {
            out.push(
                `<text x="${N(f.x + 10)}" y="${N(f.y + f.h - 6)}" font-size="8.5" fill="${muted}">` +
                `+${f.moreLocals} more local${f.moreLocals === 1 ? "" : "s"}</text>`
            );
        }
        if (f.empty) {
            out.push(`<text x="${N(f.x + 10)}" y="${N(f.y + 26 + 6)}" font-size="8.5" fill="${muted}">(no locals yet)</text>`);
        }
        out.push(`</g>`);
    }

    // Heap nodes — scalars as circles/pills, containers as slotted boxes.
    for (const n of diagram.nodes) {
        out.push(`<g fill="${fg}">`);
        if (n.shape === "circle") {
            out.push(
                `<circle cx="${N(n.cx)}" cy="${N(n.y + n.shapeH / 2)}" r="${N(n.r)}"` +
                ` stroke="${fg}" stroke-opacity="0.5" stroke-width="1.2" fill="${fg}" fill-opacity="0.05"/>`
            );
            out.push(
                `<text x="${N(n.cx)}" y="${N(n.y + n.shapeH / 2 + 3.5)}" text-anchor="middle" font-size="10.5">${svgEsc(n.text)}</text>`
            );
        } else if (n.shape === "pill") {
            out.push(
                `<rect x="${N(n.x)}" y="${N(n.y)}" width="${N(n.w)}" height="${N(n.shapeH)}" rx="${N(n.shapeH / 2)}"` +
                ` stroke="${fg}" stroke-opacity="0.5" stroke-width="1.2" fill="${fg}" fill-opacity="0.05"/>`
            );
            out.push(
                `<text x="${N(n.cx)}" y="${N(n.y + n.shapeH / 2 + 3.5)}" text-anchor="middle" font-size="10">${svgEsc(n.text)}</text>`
            );
        } else if (n.kind === "list" || n.kind === "tuple" || n.kind === "dict") {
            out.push(
                `<rect x="${N(n.x)}" y="${N(n.y)}" width="${N(n.w)}" height="${N(n.shapeH)}" rx="7"` +
                ` stroke="${fg}" stroke-opacity="0.4" stroke-width="1.1" fill="${fg}" fill-opacity="0.03"/>`
            );
            out.push(
                `<text x="${N(n.x + 8)}" y="${N(n.y + 13)}" font-size="8" letter-spacing="0.8" fill="${muted}">` +
                `${svgEsc(KIND_LABEL[n.kind])}${n.kind !== "dict" && n.slotMore === 0 && n.slots.length > 0 ? ` · ${n.slots.length}` : ""}</text>`
            );
            for (const s of n.slots) {
                out.push(
                    `<text x="${N(n.x + 10)}" y="${N(s.cy + 3)}" font-size="9" fill="${muted}">${svgEsc(truncate(s.label, 10))}</text>`
                );
            }
            if (n.slotMore > 0) {
                out.push(
                    `<text x="${N(n.x + 10)}" y="${N(n.y + 22 + n.slots.length * 20 + 10)}" font-size="8.5" fill="${muted}">+${n.slotMore} more</text>`
                );
            }
        } else {
            out.push(
                `<rect x="${N(n.x)}" y="${N(n.y)}" width="${N(n.w)}" height="${N(n.shapeH)}" rx="5"` +
                ` stroke="${fg}" stroke-opacity="0.4" stroke-width="1.1" fill="${fg}" fill-opacity="0.03"/>`
            );
            out.push(
                `<text x="${N(n.cx)}" y="${N(n.y + n.shapeH / 2 + 3.5)}" text-anchor="middle" font-size="9" fill="${muted}">${svgEsc(n.text)}</text>`
            );
        }
        // subtle type label — the "identity" tag under each node.
        if (n.labelY >= 0) {
            out.push(
                `<text x="${N(n.cx)}" y="${N(n.labelY)}" text-anchor="middle" font-size="8" fill="${muted}">` +
                `${svgEsc(KIND_LABEL[n.kind])}${n.refs > 1 ? ` · ${n.refs} refs` : ""}</text>`
            );
        }
        out.push(`</g>`);
    }

    out.push(`</svg>`);
    return out.join("\n");
}

/** Build the exported figure for one trace step: derive the frames at
 *  step `upto`, lay them out, serialize. The one-call helper the
 *  export builders (and the full-export collector) use. */
export function traceStepDiagramSvg(
    events: TraceEventLike[],
    upto: number,
    opts: DiagramSvgOptions = {}
): string {
    return diagramToSvg(buildDiagram(deriveFrames(events, upto)), opts);
}
