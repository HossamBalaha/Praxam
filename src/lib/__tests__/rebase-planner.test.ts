/**
 * rebase-planner.test.ts — the INTERACTIVE-REBASE PLANNER's pure
 * halves (lib/rebase-planner.ts): the todo-file builder (order,
 * verbs, drop omission, the reword pick+exec pair) and the
 * GIT_SEQUENCE_EDITOR script content (decodes back to the exact todo;
 * no quoting hazard survives the base64 envelope).
 */
import {describe, expect, it} from "vitest";
import {
    buildRebaseTodo,
    buildSequenceEditorScript,
    safeRebaseSubject,
} from "@/lib/rebase-planner";

describe("buildRebaseTodo — the planned todo file", () => {
    it("emits pick lines in the plan's order, oldest first", () => {
        const todo = buildRebaseTodo([
            {hash: "abc1234", action: "pick", subject: "First commit"},
            {hash: "def5678", action: "pick", subject: "Second commit"},
        ]);
        expect(todo).toBe("pick abc1234 First commit\npick def5678 Second commit\n");
    });

    it("OMITS drop rows entirely (deleting the line is the drop)", () => {
        const todo = buildRebaseTodo([
            {hash: "abc1234", action: "pick", subject: "Keep me"},
            {hash: "def5678", action: "drop", subject: "Remove me"},
            {hash: "aabbccd", action: "pick", subject: "Also keep"},
        ]);
        expect(todo).toBe("pick abc1234 Keep me\npick aabbccd Also keep\n");
    });

    it("maps edit / squash / fixup to their native todo verbs", () => {
        const todo = buildRebaseTodo([
            {hash: "1111111", action: "pick", subject: "base"},
            {hash: "2222222", action: "edit", subject: "will stop here"},
            {hash: "3333333", action: "squash", subject: "folds with message"},
            {hash: "4444444", action: "fixup", subject: "folds silently"},
        ]);
        const lines = todo.split("\n").filter(Boolean);
        expect(lines[0]).toBe("pick 1111111 base");
        expect(lines[1]).toBe("edit 2222222 will stop here");
        expect(lines[2]).toBe("squash 3333333 folds with message");
        expect(lines[3]).toBe("fixup 4444444 folds silently");
    });

    it("reword becomes pick + an exec amend carrying the NEW subject", () => {
        const todo = buildRebaseTodo([
            {hash: "abc1234", action: "reword", subject: "A clearer history"},
        ]);
        expect(todo).toBe("pick abc1234 A clearer history\nexec git commit --amend --no-edit -m 'A clearer history'\n");
    });

    it("an all-drop plan yields an empty todo", () => {
        expect(buildRebaseTodo([{hash: "abc1234", action: "drop", subject: "x"}])).toBe("");
        expect(buildRebaseTodo([])).toBe("");
    });
});

describe("safeRebaseSubject — the exec-line subject guard", () => {
    it("accepts plain one-line subjects and collapses newlines", () => {
        expect(safeRebaseSubject("Fix the parser")).toBe("Fix the parser");
        // A newline would forge a second todo line — collapsed instead.
        expect(safeRebaseSubject("line one\npick 0000000 evil")).toBe("line one pick 0000000 evil");
    });

    it("refuses quotes, operators and overlong subjects (they ride sh -c)", () => {
        expect(safeRebaseSubject("it's quoted")).toBeNull();
        expect(safeRebaseSubject('say "hi"')).toBeNull();
        expect(safeRebaseSubject("a; rm -rf /")).toBeNull();
        expect(safeRebaseSubject("$(whoami)")).toBeNull();
        expect(safeRebaseSubject("back\\slash")).toBeNull();
        expect(safeRebaseSubject("")).toBeNull();
        expect(safeRebaseSubject("x".repeat(101))).toBeNull();
        expect(safeRebaseSubject(42)).toBeNull();
    });
});

describe("buildSequenceEditorScript — the GIT_SEQUENCE_EDITOR script", () => {
    it("is a /bin/sh script that exits 0", () => {
        const script = buildSequenceEditorScript("pick abc x\n");
        expect(script.startsWith("#!/bin/sh\n")).toBe(true);
        expect(script.trimEnd().endsWith("exit 0")).toBe(true);
    });

    it("decodes back to the EXACT todo (base64 envelope — no quoting hazard)", () => {
        const todo = buildRebaseTodo([
            {hash: "abc1234", action: "reword", subject: "subject with 'quotes' would break heredocs"},
        ]);
        const script = buildSequenceEditorScript(todo);
        // Extract the base64 payload from the printf line and decode it.
        const match = /printf '%s' '([A-Za-z0-9+/=]+)' \| base64 -d/.exec(script);
        expect(match).not.toBeNull();
        const decoded = Buffer.from(match![1], "base64").toString("utf-8");
        expect(decoded).toBe(todo);
    });

    it("writes to the todo path git passes as $1", () => {
        const script = buildSequenceEditorScript("pick abc x\n");
        expect(script).toContain('> "$1"');
    });
});
