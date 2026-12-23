/**
 * whiteboard-ops.ts — the pure model of the collaborative WHITEBOARD
 * overlay (the shared drawing layer over the mirrored view).
 *
 * A board op rides the relay's PRESENCE channel (kind "board") and is
 * broadcast non-droppable to everyone: a dropped stroke is a permanent
 * visual gap, unlike a frame (where a newer frame heals the loss).
 * Strokes carry points in FRAME coordinates so they stay anchored to
 * the mirrored content at any zoom/pan — the popups paint them inside
 * the same transformed frame container the picture lives in, and the
 * host paints them over the capture root's rect.
 *
 * Shapes:
 *   stroke   — one finished pen stroke (≤256 points, frame coords).
 *   undo     — removes the SENDER's last stroke (stroke ids are
 *              "<senderId>:<n>", so undo matches by id prefix; an
 *              explicit id removes that exact stroke when it belongs
 *              to the sender).
 *   clear    — wipes the board for everyone.
 *   snapshot — the host's full-state re-ship for a late joiner (the
 *              relay carries no board history): the last ≤200 strokes,
 *              trimmed to the wire budget.
 *
 * Pure + framework-free (unit-tested in __tests__/whiteboard-ops.test.ts);
 * the relay validates with ParseBoardOp and both the guest popup and
 * the host overlay reduce with ApplyBoardOp — one implementation.
 */

/** Points per stroke cap (a longer drag is truncated by the SENDER at
 *  capture time; the relay refuses anything past it). */
export const BOARD_MAX_POINTS = 256;

/** Frame-coordinate ceiling (CSS px of the owner's screen — matches
 *  the relay's MAX_COORD). */
export const BOARD_MAX_COORD = 30_000;

/** Stroke width bounds (surface px). */
export const BOARD_MIN_WIDTH = 1;
export const BOARD_MAX_WIDTH = 48;

/** Stroke/op id length bounds — ids are "<senderId>:<n>". */
export const BOARD_MAX_ID_CHARS = 96;

/** One validated stroke color: the exact CSS hex lengths (#rgb, #rgba,
 *  #rrggbb, #rrggbbaa) — a 5- or 7-char hex is malformed and must never
 *  ride (it would paint as an invalid canvas stroke). */
const BOARD_COLOR_RE = /^#(?:[0-9a-fA-F]{3,4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;

/** How many strokes a snapshot may carry (the host sends the LAST
 *  200 — older strokes fall off the wire, matching the task cap). */
export const BOARD_SNAPSHOT_MAX_STROKES = 200;

/** The serialized size budget of one snapshot op — the builder drops
 *  oldest strokes until the JSON fits (200 fat strokes ≈ 520 KB, so
 *  the budget trims only genuinely extreme boards). */
export const BOARD_SNAPSHOT_MAX_CHARS = 512 * 1024;

/** The stroke list cap the reducer keeps in memory (a very long
 *  session's board stops growing past this; oldest strokes drop). */
export const BOARD_STROKE_LIST_MAX = 2_048;

/** One finished pen stroke — points in FRAME coordinates. */
export interface BoardStroke {
    id: string;
    color: string;
    width: number;
    points: Array<[number, number]>;
}

/** The board wire ops (the relay stamps the sender's user). */
export type BoardOp =
    | { kind: "board"; op: "stroke"; id: string; color: string; width: number; points: Array<[number, number]> }
    | { kind: "board"; op: "undo"; id: string }
    | { kind: "board"; op: "clear"; id: string }
    | { kind: "board"; op: "snapshot"; id: string; strokes: BoardStroke[] };

/** Build a sender-scoped stroke id — "<senderId>:<n>". */
export function MakeStrokeId(senderId: string, seq: number): string {
    return `${senderId}:${seq}`;
}

/** Whether a stroke id belongs to the given sender (the id-prefix
 *  ownership check undo uses). */
export function StrokeIdBelongsTo(id: string, senderId: string): boolean {
    return id.startsWith(`${senderId}:`);
}

/** Parse + validate one stroke shape — the single validator both the
 *  relay and the receiving sides trust. Returns null on any violation. */
export function ParseBoardStroke(raw: unknown): BoardStroke | null {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    if (typeof r.id !== "string" || r.id.length === 0 || r.id.length > BOARD_MAX_ID_CHARS) return null;
    if (typeof r.color !== "string" || !BOARD_COLOR_RE.test(r.color)) return null;
    if (typeof r.width !== "number" || !Number.isFinite(r.width) || r.width < BOARD_MIN_WIDTH || r.width > BOARD_MAX_WIDTH) return null;
    if (!Array.isArray(r.points) || r.points.length === 0 || r.points.length > BOARD_MAX_POINTS) return null;
    const points: Array<[number, number]> = [];
    for (const p of r.points) {
        if (!Array.isArray(p) || p.length !== 2) return null;
        const x = p[0];
        const y = p[1];
        if (typeof x !== "number" || !Number.isFinite(x) || x < 0 || x > BOARD_MAX_COORD) return null;
        if (typeof y !== "number" || !Number.isFinite(y) || y < 0 || y > BOARD_MAX_COORD) return null;
        points.push([Math.round(x), Math.round(y)]);
    }
    return {id: r.id, color: r.color, width: r.width, points};
}

/** Parse + validate one board op — the relay's door check and the
 *  receivers' trust boundary. Returns null on any violation. */
export function ParseBoardOp(raw: unknown): BoardOp | null {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    if (r.kind !== "board") return null;
    if (r.op === "stroke") {
        const stroke = ParseBoardStroke({id: r.id, color: r.color, width: r.width, points: r.points});
        if (!stroke) return null;
        return {kind: "board", op: "stroke", ...stroke};
    }
    if (r.op === "undo" || r.op === "clear") {
        // The id is shape filler for undo (the explicit target) and
        // empty for clear — either way a bounded string.
        const id = typeof r.id === "string" ? r.id : "";
        if (id.length > BOARD_MAX_ID_CHARS) return null;
        if (/[\u0000-\u001f\u007f]/.test(id)) return null;
        return {kind: "board", op: r.op, id};
    }
    if (r.op === "snapshot") {
        if (!Array.isArray(r.strokes) || r.strokes.length > BOARD_SNAPSHOT_MAX_STROKES + 40) return null;
        const strokes: BoardStroke[] = [];
        for (const s of r.strokes) {
            const parsed = ParseBoardStroke(s);
            if (!parsed) return null;
            strokes.push(parsed);
        }
        return {kind: "board", op: "snapshot", id: "", strokes};
    }
    return null;
}

/** Apply one validated op to a stroke list — the shared reducer both
 *  the guest popup and the host overlay run. `senderId` scopes undo to
 *  the sender's OWN strokes (one participant may never erase another's
 *  work). Pure: returns a new list (or the same reference when the op
 *  changes nothing). */
export function ApplyBoardOp(strokes: BoardStroke[], op: BoardOp, senderId: string): BoardStroke[] {
    if (op.op === "stroke") {
        // A duplicate id (a re-delivered op) never double-draws.
        if (strokes.some((s) => s.id === op.id)) return strokes;
        const next = [...strokes, {id: op.id, color: op.color, width: op.width, points: op.points}];
        return next.length > BOARD_STROKE_LIST_MAX ? next.slice(next.length - BOARD_STROKE_LIST_MAX) : next;
    }
    if (op.op === "undo") {
        // An explicit id removes that exact stroke — but only when it
        // belongs to the sender; otherwise the sender's LAST stroke
        // goes (the id-prefix rule).
        if (op.id.length > 0) {
            if (!StrokeIdBelongsTo(op.id, senderId)) return strokes;
            const idx = strokes.findIndex((s) => s.id === op.id);
            if (idx < 0) return strokes;
            return strokes.slice(0, idx).concat(strokes.slice(idx + 1));
        }
        for (let i = strokes.length - 1; i >= 0; i--) {
            if (StrokeIdBelongsTo(strokes[i].id, senderId)) {
                return strokes.slice(0, i).concat(strokes.slice(i + 1));
            }
        }
        return strokes;
    }
    if (op.op === "clear") {
        return [];
    }
    // snapshot — replace the whole board with the sender's state (the
    // host is the only snapshot sender by contract).
    return op.strokes.slice(-BOARD_STROKE_LIST_MAX);
}

/** Build the host's snapshot op from a stroke list: the LAST
 *  BOARD_SNAPSHOT_MAX_STROKES strokes, oldest-first dropped until the
 *  serialized op fits the wire budget. Pure. */
export function BuildBoardSnapshot(strokes: BoardStroke[]): BoardOp {
    let kept = strokes.slice(-BOARD_SNAPSHOT_MAX_STROKES);
    while (kept.length > 1) {
        const candidate = JSON.stringify(kept);
        if (candidate.length <= BOARD_SNAPSHOT_MAX_CHARS) break;
        kept = kept.slice(1);
    }
    return {kind: "board", op: "snapshot", id: "", strokes: kept};
}
