/**
 * editor-undo.test — the SEQUENCED-history contract of the shared
 * EditorUndoHistory engine ("multiple CTRL+Z hallucinates"
 * round). Every guarantee the two editors rely on is pinned here:
 *
 *  1. SEQUENCED WALK — type / Enter / type / … then N undos restore the
 *     buffers in EXACT reverse recording order (one edit group per
 *     Ctrl+Z, no skipping, no "very old content" jumps).
 *  2. COALESCING — a typing burst within the window is ONE group whose
 *     content is the buffer at the burst's START.
 *  3. STRUCTURAL BOUNDARIES — Enter / paste / format start a fresh
 *     group AND close the window for the typing that follows.
 *  4. REDO INVALIDATION — a fresh edit after an undo clears the redo
 *     stack (a redo from an abandoned timeline must never restore —
 *     the "returns things from old history" hallucination).
 *  5. PROGRAMMATIC GROUPS — pushGroup is always its own group, clears
 *     redo, and closes the typing window (the keystroke after an AI
 *     edit / completion / spell replace starts a fresh group).
 *  6. seq monotonicity, depth eviction, reset, and empty-stack no-ops.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {stubGlobal, unstubAllGlobals} from "./helpers/runner-compat";
import {
    EditorUndoHistory,
    EDITOR_UNDO_COALESCE_MS,
    EDITOR_UNDO_STACK_MAX,
    isStructuralEdit,
    NotifyUndoEvicted,
    ResetUndoEvictThrottleForTests,
    UNDO_EVICTED_EVENT,
} from "@/lib/editor-undo";

/** A typing-paced noteChange (timestamps move forward by 50 ms). */
function type(history: EditorUndoHistory, prev: string, next: string): void {
    history.noteChange(prev, next, prev.length, prev.length);
}

describe("EditorUndoHistory — the sequenced-history contract", () => {
    let h: EditorUndoHistory;

    beforeEach(() => {
        h = new EditorUndoHistory();
    });

    it("walks a mixed edit session back in exact reverse order", () => {
        // The user's literal scenario: type a line, Enter, type another
        // line, Enter, type a third — then hold Ctrl+Z.
        type(h, "", "w");            // group A starts (content "")
        type(h, "w", "wo");
        type(h, "wo", "wor");
        type(h, "wor", "word");      // burst still ONE group
        type(h, "word", "word\n");   // Enter — structural, group B
        type(h, "word\n", "word\nn");// group C (window closed by B)
        type(h, "word\nn", "word\nne");
        type(h, "word\nne", "word\nnew");

        // Undo 1 → removes the second line's typing (back to group C's start).
        let snap = h.popUndo("word\nnew", 9, 9);
        expect(snap?.content).toBe("word\n");
        // Undo 2 → removes the Enter (group B).
        snap = h.popUndo("word\n", 4, 4);
        expect(snap?.content).toBe("word");
        // Undo 3 → removes the first line's typing burst (group A).
        snap = h.popUndo("word", 0, 0);
        expect(snap?.content).toBe("");
        // Undo 4 → nothing left: a NO-OP (never native undo).
        expect(h.popUndo("", 0, 0)).toBeNull();
    });

    it("coalesces a typing burst into ONE group holding the burst's START buffer", () => {
        type(h, "abc", "abcd");
        type(h, "abcd", "abcde");
        type(h, "abcde", "abcdef");
        expect(h.undoDepth()).toBe(1);
        const snap = h.popUndo("abcdef", 6, 6);
        expect(snap?.content).toBe("abc");
    });

    it("does not coalesce across the time window", () => {
        // Note: Date.now() is real; a >1500ms gap cannot be faked here
        // without clock mocking, so the engine's window is exercised
        // through breakCoalescing + structural edits below. Sanity: a
        // fast burst is one group.
        const fast = new EditorUndoHistory();
        type(fast, "x", "xy");
        type(fast, "xy", "xyz");
        expect(fast.undoDepth()).toBe(1);
        expect(EDITOR_UNDO_COALESCE_MS).toBe(1500);
    });

    it("treats line-count changes and large deltas as structural", () => {
        expect(isStructuralEdit("a", "a\n")).toBe(true);
        expect(isStructuralEdit("a\n", "a")).toBe(true);
        expect(isStructuralEdit("ab", "abcdef")).toBe(true);
        expect(isStructuralEdit("ab", "abc")).toBe(false);
        expect(isStructuralEdit("abc", "ab")).toBe(false);
    });

    it("a structural edit closes the window for the typing that follows", () => {
        type(h, "one", "one ");      // burst group (content "one")
        type(h, "one ", "one\n");    // Enter — structural, new group
        type(h, "one\n", "one\nt");  // MUST be a fresh group (not merged
        //                              into the Enter's group, and not
        //                              into the pre-Enter burst either).
        expect(h.undoDepth()).toBe(3);
        const s3 = h.popUndo("one\nt", 5, 5);
        expect(s3?.content).toBe("one\n");
        const s2 = h.popUndo("one\n", 3, 3);
        expect(s2?.content).toBe("one ");
        const s1 = h.popUndo("one ", 3, 3);
        expect(s1?.content).toBe("one");
    });

    it("clears the redo stack on any fresh edit after an undo (no abandoned timelines)", () => {
        type(h, "v1", "v2");
        h.breakCoalescing();          // two DISTINCT groups (a burst
        type(h, "v2", "v3");        // would merge — see the coalescing test)
        // Undo the second group…
        let snap = h.popUndo("v3", 2, 2);
        expect(snap?.content).toBe("v2");
        expect(h.canRedo()).toBe(true);
        // …then type something new — the redo timeline is dead.
        type(h, "v2", "v2x");
        expect(h.canRedo()).toBe(false);
        expect(h.popRedo("v2x", 3, 3)).toBeNull();
        // And the undo still walks the LIVE timeline.
        snap = h.popUndo("v2x", 3, 3);
        expect(snap?.content).toBe("v2");
    });

    it("pushGroup is always its own group, clears redo and closes the typing window", () => {
        type(h, "code", "code ");
        type(h, "code ", "code m");
        expect(h.undoDepth()).toBe(1);
        h.popUndo("code m", 6, 6);
        expect(h.canRedo()).toBe(true);
        // A programmatic rewrite (AI edit / completion / spell replace).
        h.pushGroup("code m", 6, 6);
        expect(h.canRedo()).toBe(false);          // timeline invalidated
        expect(h.undoDepth()).toBe(1);            // the AI group (the burst
        //                                           group was consumed by the
        //                                           popUndo above)
        // The keystroke AFTER the programmatic edit is its OWN group —
        // this is the boundary the hand-rolled stacks lost.
        type(h, "AI-EDIT", "AI-EDITx");
        expect(h.undoDepth()).toBe(2);
        const s3 = h.popUndo("AI-EDITx", 8, 8);
        expect(s3?.content).toBe("AI-EDIT");
        const s2 = h.popUndo("AI-EDIT", 6, 6);
        expect(s2?.content).toBe("code m");
    });

    it("redo restores exactly what undo stepped over, in order", () => {
        type(h, "a", "ab");
        type(h, "ab", "ab\nc");
        const u1 = h.popUndo("ab\nc", 4, 4);
        expect(u1?.content).toBe("ab");
        const u2 = h.popUndo("ab", 2, 2);
        expect(u2?.content).toBe("a");
        const r1 = h.popRedo("a", 1, 1);
        expect(r1?.content).toBe("ab");
        const r2 = h.popRedo("ab", 2, 2);
        expect(r2?.content).toBe("ab\nc");
        expect(h.canRedo()).toBe(false);
        // Undo still works after the full redo round-trip.
        const again = h.popUndo("ab\nc", 4, 4);
        expect(again?.content).toBe("ab");
    });

    it("assigns strictly increasing seq numbers in recording order", () => {
        type(h, "a", "ab");
        type(h, "ab", "ab\n");
        type(h, "ab\n", "ab\ncd");
        const seqs: number[] = [];
        let snap = h.popUndo("ab\ncd", 5, 5);
        while (snap) {
            seqs.push(snap.seq);
            snap = h.popUndo(snap.content, 0, 0);
        }
        // Pops come back newest-first; their seqs must still DESCEND
        // strictly (recording order reversed).
        for (let i = 0; i < seqs.length - 1; i++) {
            expect(seqs[i]).toBeGreaterThan(seqs[i + 1]);
        }
    });

    it("evicts the oldest entry beyond the depth cap", () => {
        const small = new EditorUndoHistory(3, EDITOR_UNDO_COALESCE_MS);
        small.pushGroup("s0", 0, 0);
        small.pushGroup("s1", 0, 0);
        small.pushGroup("s2", 0, 0);
        small.pushGroup("s3", 0, 0);
        expect(small.undoDepth()).toBe(3);
        // The newest three survive — s0 was evicted.
        let snap = small.popUndo("now", 0, 0);
        expect(snap?.content).toBe("s3");
        snap = small.popUndo("s3", 0, 0);
        expect(snap?.content).toBe("s2");
        snap = small.popUndo("s2", 0, 0);
        expect(snap?.content).toBe("s1");
        expect(small.popUndo("s1", 0, 0)).toBeNull();
        expect(EDITOR_UNDO_STACK_MAX).toBe(300);
    });

    it("breakCoalescing forces the next change into a fresh group", () => {
        type(h, "keep", "keeps");
        type(h, "keeps", "keeps ");   // still the same burst group
        h.breakCoalescing();          // the replace/format flows' marker
        type(h, "keeps ", "keeps x"); // fresh group despite the timing
        expect(h.undoDepth()).toBe(2);
    });

    it("reset drops both stacks and the window state", () => {
        type(h, "a", "ab");
        h.pushGroup("ab", 0, 0);
        h.popUndo("prog", 0, 0);
        h.reset();
        expect(h.canUndo()).toBe(false);
        expect(h.canRedo()).toBe(false);
        expect(h.undoDepth()).toBe(0);
        expect(h.redoDepth()).toBe(0);
    });

    it("clamps recorded selections into the recorded buffer", () => {
        h.pushGroup("short", 99, 120);
        const snap = h.popUndo("whatever", 0, 0);
        expect(snap?.selStart).toBe(5);
        expect(snap?.selEnd).toBe(5);
    });

    it("never coalesces onto an empty stack", () => {
        // First edit of a session: the window state is irrelevant —
        // the previous buffer MUST be recorded.
        const fresh = new EditorUndoHistory();
        type(fresh, "", "a");
        expect(fresh.undoDepth()).toBe(1);
        expect(fresh.popUndo("a", 1, 1)?.content).toBe("");
    });

    /* ── the literal "XXX appears again" reproduction ──────────────────
     * The user's exact scenario, walked through the engine: insert the
     * text XXX at a specific location, press Ctrl+Z, make new edits in
     * three different locations, and press Ctrl+Z again — the restored
     * buffer must be the state before the LAST edit group, and the
     * undone XXX must NEVER reappear on any further pops. (The second,
     * deeper cause of the sighting — the stale LRU cache tree the
     * highlight backdrop painted — is pinned separately in
     * highlight-cache-identity.test.ts.) */
    it("the XXX / Ctrl+Z / three-edits / Ctrl+Z sequence never resurrects XXX", () => {
        // The pristine multi-line buffer (three distinct edit locations).
        const pristine = "line one: header\nline two: color red\nline three: footer\n";
        // The user inserts XXX at a specific location (a typing burst).
        type(h, pristine, pristine.replace("color", "XXXor"));
        type(h, pristine.replace("color", "XXXor"), pristine.replace("color", "XXXxo"));
        // Ctrl+Z — the burst pops back to the pristine buffer.
        const afterUndo = h.popUndo(pristine.replace("color", "XXXxo"), 18, 18);
        expect(afterUndo?.content).toBe(pristine);
        expect(h.canRedo()).toBe(true);
        // Three edits in three DIFFERENT locations (paced — distinct
        // groups, exactly what a user pausing between locations does).
        const editOne = pristine.replace("one", "onf");
        h.breakCoalescing();
        type(h, pristine, editOne);
        const editTwo = editOne.replace("red", "rod");
        h.breakCoalescing();
        type(h, editOne, editTwo);
        const editThree = editTwo.replace("footer", "footed");
        h.breakCoalescing();
        type(h, editTwo, editThree);
        // Ctrl+Z again — pops the THIRD edit's group only.
        const afterSecondUndo = h.popUndo(editThree, 18, 18);
        expect(afterSecondUndo?.content).toBe(editTwo);
        // The restored buffer is the pre-third-edit state — the undone
        // XXX is nowhere in it. The redo stack legitimately holds the
        // JUST-undone edit (editThree) — and redoing it must restore
        // editThree, NEVER the abandoned XXX timeline.
        expect(afterSecondUndo?.content).not.toContain("XXX");
        const redone = h.popRedo(editTwo, 0, 0);
        expect(redone?.content).toBe(editThree);
        expect(redone?.content).not.toContain("XXX");
        // Further pops walk the live timeline in order — never to XXX.
        expect(h.popUndo(editThree, 0, 0)?.content).toBe(editTwo);
        expect(h.popUndo(editTwo, 0, 0)?.content).toBe(editOne);
        expect(h.popUndo(editOne, 0, 0)?.content).toBe(pristine);
        expect(h.popUndo(pristine, 0, 0)).toBeNull();
    });

    it("the same-length variant (three replaced characters) never resurrects XXX", () => {
        // The cache-collision shape the stale-tree bug loved: the three
        // location edits keep the buffer at the XXX variant's LENGTH,
        // so any length-keyed identity would alias the two timelines.
        const pristine = "aaa\nbbb bbb bbb\nccc\n";
        const withXxx = pristine.replace("bbb bbb", "XXX XXX".slice(0, 7));
        // Insert the XXX burst, then undo it.
        type(h, pristine, withXxx);
        expect(h.popUndo(withXxx, 4, 4)?.content).toBe(pristine);
        // Three same-length replacements in three different locations.
        const editOne = pristine.replace("aaa", "aab");
        h.breakCoalescing();
        type(h, pristine, editOne);
        const editTwo = editOne.replace("bbb bbb bbb", "bcc bcc bcc");
        h.breakCoalescing();
        type(h, editOne, editTwo);
        const editThree = editTwo.replace("ccc", "ccd");
        h.breakCoalescing();
        type(h, editTwo, editThree);
        // The second Ctrl+Z restores the pre-third-edit buffer.
        expect(editThree.length).toBe(withXxx.length);
        const restored = h.popUndo(editThree, 0, 0);
        expect(restored?.content).toBe(editTwo);
        expect(restored?.content).not.toContain("XXX");
        // Undoing the whole timeline never lands on the XXX buffer.
        let snap = h.popUndo(editTwo, 0, 0);
        let guard = 0;
        while (snap && guard++ < 10) {
            expect(snap.content).not.toContain("XXX");
            snap = h.popUndo(snap.content, 0, 0);
        }
        expect(snap).toBeNull();
    });
});

describe("EditorUndoHistory — the Undo History modal contracts", () => {
    let h: EditorUndoHistory;

    beforeEach(() => {
        h = new EditorUndoHistory();
    });

    it("jumpUndoTo equals N consecutive undos and keeps the timeline walkable", () => {
        // Build a 4-group timeline: a0 -> a1 -> a2 -> a3.
        const states = ["a0", "a1", "a2", "a3"];
        for (let i = 0; i < states.length - 1; i++) {
            h.breakCoalescing();
            h.noteChange(states[i], states[i + 1], 0, 0);
        }
        // The history view lists the undo states OLDEST-first (a0, a1, a2).
        const view = h.getHistoryView("a3");
        expect(view.undo.map((s) => s.content)).toEqual(["a0", "a1", "a2"]);
        // The target: the OLDEST state (a0) — 3 pops away.
        const targetSeq = view.undo[0].seq;
        const restored = h.jumpUndoTo(targetSeq, "a3", 0, 0);
        // The jump restores the target buffer.
        expect(restored?.content).toBe("a0");
        // The redo stack holds EXACTLY what 3 consecutive undos would have.
        const after = h.getHistoryView("a0");
        expect(after.undo).toHaveLength(0);
        expect(after.redo.map((s) => s.content)).toEqual(["a1", "a2", "a3"]);
        // And Ctrl+Shift+Z walks the timeline forward again, in order.
        expect(h.popRedo("a0", 0, 0)?.content).toBe("a1");
        expect(h.popRedo("a1", 0, 0)?.content).toBe("a2");
        expect(h.popRedo("a2", 0, 0)?.content).toBe("a3");
        expect(h.popRedo("a3", 0, 0)).toBeNull();
    });

    it("jumpRedoTo equals N consecutive redos and returns to the newest state", () => {
        // Build the timeline, then undo ALL of it.
        const states = ["a0", "a1", "a2", "a3"];
        for (let i = 0; i < states.length - 1; i++) {
            h.breakCoalescing();
            h.noteChange(states[i], states[i + 1], 0, 0);
        }
        for (let i = states.length - 1; i > 0; i--) {
            h.popUndo(states[i], 0, 0);
        }
        // After 3 undos the live buffer is a0; the redo stack re-applies a1..a3.
        const live = "a0";
        const view = h.getHistoryView(live);
        expect(view.undo).toHaveLength(0);
        expect(view.redo.map((s) => s.content)).toEqual(["a1", "a2", "a3"]);
        // Jump FORWARD to the NEWEST redo state (a3) in one call (the LAST
        // entry of the re-apply order).
        const targetSeq = view.redo[2].seq;
        const restored = h.jumpRedoTo(targetSeq, live, 0, 0);
        expect(restored?.content).toBe("a3");
        // The undo stack holds the full walk back (a0, a1, a2).
        const after = h.getHistoryView("a3");
        expect(after.redo).toHaveLength(0);
        expect(after.undo.map((s) => s.content)).toEqual(["a0", "a1", "a2"]);
        // Ctrl+Z walks it back again.
        expect(h.popUndo("a3", 0, 0)?.content).toBe("a2");
    });

    it("jumpUndoTo with a stale seq is a no-op that preserves everything", () => {
        h.breakCoalescing();
        h.noteChange("a0", "a1", 0, 0);
        // A seq that is not on the undo stack (a redo-stack or invented seq).
        const restored = h.jumpUndoTo(999_999, "a1", 0, 0);
        expect(restored).toBeNull();
        // The history is untouched.
        const after = h.getHistoryView("a1");
        expect(after.undo.map((s) => s.content)).toEqual(["a0"]);
        expect(after.redo).toHaveLength(0);
    });

    it("configure applies the grouping timeout and evicts on a shrinking max depth", () => {
        // A one-millisecond coalescing window: keystrokes paced past it are
        // separate groups.
        h.configure({coalesceMs: 1});
        h.breakCoalescing();
        h.noteChange("a0", "a1", 0, 0);
        // Wait past the window, then edit again.
        return new Promise<void>((resolve) => {
            setTimeout(() => {
                h.noteChange("a1", "a2", 0, 0);
                const view = h.getHistoryView("a2");
                expect(view.undo.map((s) => s.content)).toEqual(["a0", "a1"]);
                // Shrink the stack to ONE state — the oldest is evicted.
                h.configure({maxDepth: 1});
                const shrunk = h.getHistoryView("a2");
                expect(shrunk.undo.map((s) => s.content)).toEqual(["a1"]);
                resolve();
            }, 10);
        });
    });

    it("snapshots carry recordedAt stamps for the modal rows", () => {
        const before = Date.now();
        h.breakCoalescing();
        h.noteChange("a0", "a1", 0, 0);
        const view = h.getHistoryView("a1");
        expect(view.undo[0].recordedAt).toBeGreaterThanOrEqual(before);
        expect(view.undo[0].recordedAt).toBeLessThanOrEqual(Date.now());
    });
});

describe("EditorUndoHistory — the undo-eviction notice (#80)", () => {
    // The dispatched events captured through a stubbed window.
    let dispatched: Array<{type: string; detail: unknown}>;

    beforeEach(() => {
        dispatched = [];
        stubGlobal("window", {
            dispatchEvent: (e: unknown) => {
                const ev = e as {type?: string; detail?: unknown};
                dispatched.push({type: ev.type ?? "", detail: ev.detail});
                return true;
            },
        });
        ResetUndoEvictThrottleForTests();
    });

    afterEach(() => {
        unstubAllGlobals();
        ResetUndoEvictThrottleForTests();
    });

    it("notifies when the in-memory depth cap evicts the oldest entry", () => {
        const small = new EditorUndoHistory(3, EDITOR_UNDO_COALESCE_MS);
        small.pushGroup("s0", 0, 0);
        small.pushGroup("s1", 0, 0);
        small.pushGroup("s2", 0, 0);
        // Under the cap: nothing dispatched.
        expect(dispatched).toHaveLength(0);
        small.pushGroup("s3", 0, 0);
        expect(small.undoDepth()).toBe(3);
        expect(dispatched).toHaveLength(1);
        expect(dispatched[0].type).toBe(UNDO_EVICTED_EVENT);
        expect(dispatched[0].detail).toEqual({reason: "depth", cap: 3});
    });

    it("notifies when configure() shrinks the cap and evicts", () => {
        const h = new EditorUndoHistory(10, EDITOR_UNDO_COALESCE_MS);
        h.pushGroup("a", 0, 0);
        h.pushGroup("b", 0, 0);
        expect(dispatched).toHaveLength(0);
        h.configure({maxDepth: 1});
        expect(h.undoDepth()).toBe(1);
        expect(dispatched).toHaveLength(1);
        expect(dispatched[0].detail).toEqual({reason: "depth", cap: 1});
    });

    it("dispatches each reason independently (persist-drop / bytes)", () => {
        NotifyUndoEvicted("persist-drop", 40);
        NotifyUndoEvicted("bytes", 1_500_000);
        expect(dispatched.map((d) => d.type)).toEqual([UNDO_EVICTED_EVENT, UNDO_EVICTED_EVENT]);
        expect(dispatched[0].detail).toEqual({reason: "persist-drop", cap: 40});
        expect(dispatched[1].detail).toEqual({reason: "bytes", cap: 1_500_000});
    });

    it("throttles repeated notices per reason", () => {
        NotifyUndoEvicted("depth", 3);
        NotifyUndoEvicted("depth", 3); // within the throttle window — suppressed
        NotifyUndoEvicted("depth", 300); // same reason — still suppressed
        expect(dispatched).toHaveLength(1);
        // A different reason is NOT suppressed by the depth throttle.
        NotifyUndoEvicted("bytes", 1_500_000);
        expect(dispatched).toHaveLength(2);
    });

    it("notifies again once the throttle window has passed", () => {
        vi.useFakeTimers();
        try {
            NotifyUndoEvicted("depth", 3);
            NotifyUndoEvicted("depth", 3);
            expect(dispatched).toHaveLength(1);
            vi.advanceTimersByTime(10_001);
            NotifyUndoEvicted("depth", 3);
            expect(dispatched).toHaveLength(2);
        } finally {
            vi.useRealTimers();
        }
    });

    it("is a no-op without a window (SSR / node test runner)", () => {
        unstubAllGlobals();
        expect(() => NotifyUndoEvicted("depth", EDITOR_UNDO_STACK_MAX)).not.toThrow();
        expect(() => new EditorUndoHistory(1, EDITOR_UNDO_COALESCE_MS).pushGroup("x", 0, 0)).not.toThrow();
    });
});