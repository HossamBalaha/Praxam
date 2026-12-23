/**
 * whiteboard-ops.test.ts — unit tests for the pure model of the
 * collaborative WHITEBOARD overlay (src/lib/whiteboard-ops.ts):
 *
 *   • ParseBoardStroke / ParseBoardOp — the shared validator (the
 *     relay's door check): op enum, point caps, coord bounds, #hex
 *     colors, snapshot caps;
 *   • ApplyBoardOp — the reducer both surfaces run: stroke append,
 *     duplicate-id dedupe, undo's sender scoping, clear, snapshot;
 *   • BuildBoardSnapshot — the late-joiner catch-up (last 200 strokes,
 *     wire-budget trimmed);
 *   • MakeStrokeId / StrokeIdBelongsTo — the id-prefix ownership rule.
 */
import {describe, expect, it} from "vitest";
import {
    ApplyBoardOp,
    BOARD_MAX_POINTS,
    BOARD_SNAPSHOT_MAX_STROKES,
    BuildBoardSnapshot,
    MakeStrokeId,
    ParseBoardOp,
    StrokeIdBelongsTo,
    type BoardOp,
    type BoardStroke,
} from "@/lib/whiteboard-ops";

/** One valid stroke — the base every mutation test starts from. */
function stroke(overrides: Partial<BoardStroke> = {}): BoardStroke {
    return {id: "guest-1:1", color: "#ef4444", width: 4, points: [[10, 20], [30, 40]], ...overrides};
}

/** One valid stroke OP — the wire shape. */
function strokeOp(overrides: Partial<Extract<BoardOp, {op: "stroke"}>> = {}): BoardOp {
    return {kind: "board", op: "stroke", ...stroke(), ...overrides};
}

describe("MakeStrokeId / StrokeIdBelongsTo (the ownership rule)", () => {
    it("scopes a stroke id to its sender by prefix.", () => {
        expect(MakeStrokeId("guest-1", 3)).toBe("guest-1:3");
        expect(StrokeIdBelongsTo("guest-1:3", "guest-1")).toBe(true);
        expect(StrokeIdBelongsTo("guest-1:3", "guest-2")).toBe(false);
        // A crafted prefix must not leak ownership across senders.
        expect(StrokeIdBelongsTo("guest-11:1", "guest-1")).toBe(false);
    });
});

describe("ParseBoardOp (the relay's door check)", () => {
    it("accepts a well-formed stroke.", () => {
        const parsed = ParseBoardOp(strokeOp());
        expect(parsed).toEqual(strokeOp());
    });

    it("refuses a stroke with too many points.", () => {
        const points = Array.from({length: BOARD_MAX_POINTS + 1}, (_, i) => [i, i] as [number, number]);
        expect(ParseBoardOp(strokeOp({points}))).toBeNull();
    });

    it("accepts a stroke at exactly the point cap.", () => {
        const points = Array.from({length: BOARD_MAX_POINTS}, (_, i) => [i, i] as [number, number]);
        expect(ParseBoardOp(strokeOp({points}))).not.toBeNull();
    });

    it("refuses out-of-range or non-finite coordinates.", () => {
        expect(ParseBoardOp(strokeOp({points: [[-1, 5]]}))).toBeNull();
        expect(ParseBoardOp(strokeOp({points: [[5, 30001]]}))).toBeNull();
        expect(ParseBoardOp(strokeOp({points: [[Number.NaN, 5]]}))).toBeNull();
        expect(ParseBoardOp(strokeOp({points: [[5, "20" as unknown as number]]}))).toBeNull();
    });

    it("refuses non-hex colors and out-of-band widths.", () => {
        expect(ParseBoardOp(strokeOp({color: "red"}))).toBeNull();
        expect(ParseBoardOp(strokeOp({color: "#12345"}))).toBeNull();
        expect(ParseBoardOp(strokeOp({width: 0}))).toBeNull();
        expect(ParseBoardOp(strokeOp({width: 99}))).toBeNull();
    });

    it("accepts undo and clear with bounded ids.", () => {
        expect(ParseBoardOp({kind: "board", op: "undo", id: "guest-1:2"})).toEqual({kind: "board", op: "undo", id: "guest-1:2"});
        expect(ParseBoardOp({kind: "board", op: "clear", id: ""})).toEqual({kind: "board", op: "clear", id: ""});
        // A control-character id must never ride.
        expect(ParseBoardOp({kind: "board", op: "undo", id: "a\u0000b"})).toBeNull();
    });

    it("validates every stroke inside a snapshot and caps its size.", () => {
        const good = {kind: "board", op: "snapshot", id: "", strokes: [stroke(), stroke({id: "host:9"})]};
        expect(ParseBoardOp(good)).toEqual(good);
        expect(ParseBoardOp({kind: "board", op: "snapshot", id: "", strokes: [stroke(), {kind: "board"} as unknown as BoardStroke]})).toBeNull();
        // The relay-side cap: BOARD_SNAPSHOT_MAX_STROKES + 40 refuses.
        const tooMany = Array.from({length: BOARD_SNAPSHOT_MAX_STROKES + 41}, (_, i) => stroke({id: `host:${i}`}));
        expect(ParseBoardOp({kind: "board", op: "snapshot", id: "", strokes: tooMany})).toBeNull();
    });

    it("refuses unknown op kinds and non-board payloads.", () => {
        expect(ParseBoardOp({kind: "board", op: "erase", id: ""})).toBeNull();
        expect(ParseBoardOp({kind: "nope", op: "stroke"})).toBeNull();
        expect(ParseBoardOp(null)).toBeNull();
    });
});

describe("ApplyBoardOp (the shared reducer)", () => {
    it("appends a stroke.", () => {
        const next = ApplyBoardOp([], strokeOp(), "guest-1");
        expect(next).toHaveLength(1);
        expect(next[0].id).toBe("guest-1:1");
    });

    it("never double-draws a duplicate stroke id.", () => {
        const first = ApplyBoardOp([], strokeOp(), "guest-1");
        const again = ApplyBoardOp(first, strokeOp(), "guest-1");
        expect(again).toBe(first);
    });

    it("undo removes the SENDER's last stroke by id prefix.", () => {
        const board = ApplyBoardOp(
            ApplyBoardOp(
                ApplyBoardOp([], strokeOp({id: "guest-1:1"}), "guest-1"),
                strokeOp({id: "guest-2:1", color: "#3b82f6"}),
                "guest-2"
            ),
            strokeOp({id: "guest-1:2"}),
            "guest-1"
        );
        expect(board.map((s) => s.id)).toEqual(["guest-1:1", "guest-2:1", "guest-1:2"]);
        // guest-2 undoes: their OWN last stroke goes, not guest-1's.
        const afterGuest2 = ApplyBoardOp(board, {kind: "board", op: "undo", id: ""}, "guest-2");
        expect(afterGuest2.map((s) => s.id)).toEqual(["guest-1:1", "guest-1:2"]);
        // guest-1 undoes next.
        const afterGuest1 = ApplyBoardOp(afterGuest2, {kind: "board", op: "undo", id: ""}, "guest-1");
        expect(afterGuest1.map((s) => s.id)).toEqual(["guest-1:1"]);
    });

    it("undo with an explicit id removes that exact stroke — but only when it belongs to the sender.", () => {
        const board = ApplyBoardOp(
            ApplyBoardOp([], strokeOp({id: "guest-1:1"}), "guest-1"),
            strokeOp({id: "guest-2:1"}),
            "guest-2"
        );
        // A guest may never erase another participant's stroke.
        const hostile = ApplyBoardOp(board, {kind: "board", op: "undo", id: "guest-2:1"}, "guest-1");
        expect(hostile).toBe(board);
        // The owner removes their own.
        const own = ApplyBoardOp(board, {kind: "board", op: "undo", id: "guest-1:1"}, "guest-1");
        expect(own.map((s) => s.id)).toEqual(["guest-2:1"]);
    });

    it("clear wipes the board for everyone.", () => {
        const board = ApplyBoardOp([], strokeOp(), "guest-1");
        expect(ApplyBoardOp(board, {kind: "board", op: "clear", id: ""}, "guest-1")).toEqual([]);
    });

    it("snapshot replaces the whole board.", () => {
        const board = ApplyBoardOp([], strokeOp(), "guest-1");
        const snap = BuildBoardSnapshot([stroke({id: "host:1"}), stroke({id: "host:2", color: "#10b981"})]);
        const next = ApplyBoardOp(board, snap, "host");
        expect(next.map((s) => s.id)).toEqual(["host:1", "host:2"]);
    });
});

describe("BuildBoardSnapshot (the late-joiner catch-up)", () => {
    it("keeps only the LAST BOARD_SNAPSHOT_MAX_STROKES strokes.", () => {
        const many = Array.from({length: BOARD_SNAPSHOT_MAX_STROKES + 50}, (_, i) => stroke({id: `host:${i}`}));
        const snap = BuildBoardSnapshot(many);
        // Narrow the union to the snapshot variant (the guard also fails
        // the test loudly if the builder ever returns another shape).
        if (snap.op !== "snapshot") throw new Error("BuildBoardSnapshot must return a snapshot op");
        expect(snap.op).toBe("snapshot");
        expect(snap.strokes).toHaveLength(BOARD_SNAPSHOT_MAX_STROKES);
        // The LAST 200 survive (the newest state wins).
        expect(snap.strokes[0].id).toBe(`host:${BOARD_SNAPSHOT_MAX_STROKES + 50 - BOARD_SNAPSHOT_MAX_STROKES}`);
        expect(snap.strokes[snap.strokes.length - 1].id).toBe(`host:${BOARD_SNAPSHOT_MAX_STROKES + 49}`);
    });

    it("trims oldest strokes until the serialized op fits the wire budget.", () => {
        // Fat strokes — 256 points of WIDE coordinates (5-digit + 4-digit
        // pairs, ~3.4 KB serialized each) push 200 strokes past the
        // 512 KB wire budget, so the builder must drop the OLDEST until
        // the kept list fits (a 4-digit-only pair would stay under it and
        // never exercise the trim path).
        const fat = (i: number) => stroke({id: `host:${i}`, points: Array.from({length: 256}, (_, p) => [20000 + p, 2000 + p] as [number, number])});
        const many = Array.from({length: 250}, (_, i) => fat(i));
        const snap = BuildBoardSnapshot(many);
        // Narrow the union to the snapshot variant before reading .strokes.
        if (snap.op !== "snapshot") throw new Error("BuildBoardSnapshot must return a snapshot op");
        // The 200-stroke cap bites first, the char budget trims further
        // (well past 200 down to the ~155 the budget holds) — and the
        // NEWEST stroke always survives, the oldest go first.
        expect(snap.strokes.length).toBeLessThan(200);
        expect(snap.strokes.length).toBeGreaterThan(140);
        expect(JSON.stringify(snap.strokes).length).toBeLessThanOrEqual(512 * 1024);
        expect(snap.strokes[snap.strokes.length - 1].id).toBe("host:249");
        // The survivors are the NEWEST slice: the first kept stroke is
        // one of the last ~155 of the original 250, never host:0.
        expect(snap.strokes[0].id).not.toBe("host:0");
    });
});
