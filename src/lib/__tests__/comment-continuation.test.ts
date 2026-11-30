/**
 * comment-continuation.test.ts — unit tests for the Enter-key comment
 * continuation prefix helper (re-exported from line-ops.ts; the
 * canonical implementation lives in editor-block-ops.ts). The helper
 * drives BOTH editors (the Python CodeViewer and the all-language
 * FileViewer), so every behavior is pinned here once: full-line
 * comments continue with token + space, empty comments EXIT the run
 * (VS Code parity — the escape hatch), cell markers and non-comment
 * lines return null, and every token family (`#`, `//`, `--`, `%`, `;`,
 * `REM `) round-trips. The empty-comment + cell-marker expectations
 * here mirror editor-block-ops.test.ts exactly — the two suites are
 * the same spec written twice (the continuation entry points are
 * shared by both editors).
 */
import {describe, expect, it} from "vitest";
import {commentContinuationPrefix, commentTokenFor} from "@/lib/line-ops";

describe("commentContinuationPrefix", () => {
    it("continues a plain Python comment with token + one space.", () => {
        // The reported case: caret after "compute" mid-comment.
        expect(commentContinuationPrefix("# Define the function to compute", "#")).toBe("# ");
        // Only the text BEFORE the caret reaches the helper.
        expect(commentContinuationPrefix("# Define the function to compute ", "#")).toBe("# ");
    });

    it("ignores the line's own indentation (indentation is added by the caller).", () => {
        expect(commentContinuationPrefix("    # a nested comment", "#")).toBe("# ");
        expect(commentContinuationPrefix("\t\t// deep js comment", "//")).toBe("// ");
    });

    it("exits the run on an EMPTY comment line (VS Code parity — an empty string means plain auto-indent).", () => {
        expect(commentContinuationPrefix("#", "#")).toBe("");
        expect(commentContinuationPrefix("  #  ", "#")).toBe("");
        expect(commentContinuationPrefix("//", "//")).toBe("");
    });

    it("returns null for non-comment lines.", () => {
        expect(commentContinuationPrefix("def compute(x):", "#")).toBeNull();
        expect(commentContinuationPrefix("x = 1  # trailing comment", "#")).toBeNull();
        expect(commentContinuationPrefix('print("# not a comment")', "#")).toBeNull();
        expect(commentContinuationPrefix("", "#")).toBeNull();
        expect(commentContinuationPrefix("   ", "#")).toBeNull();
    });

    it("returns null for cell markers (cells open code, not comments).", () => {
        expect(commentContinuationPrefix("# %% [markdown]", "#")).toBeNull();
        expect(commentContinuationPrefix("#%%", "#")).toBeNull();
        expect(commentContinuationPrefix("# %%", "#")).toBeNull();
        // MATLAB `%%` section marker — token `%` + another `%`.
        expect(commentContinuationPrefix("%% section", "%")).toBeNull();
        // A plain MATLAB comment still continues.
        expect(commentContinuationPrefix("% a matlab comment", "%")).toBe("% ");
    });

    it("handles every comment-token family.", () => {
        expect(commentContinuationPrefix("// js line comment", "//")).toBe("// ");
        expect(commentContinuationPrefix("-- sql comment", "--")).toBe("-- ");
        expect(commentContinuationPrefix("; clojure comment", ";")).toBe("; ");
        // `REM ` already carries its space — the bare token is `REM`.
        expect(commentContinuationPrefix("REM batch comment", "REM ")).toBe("REM ");
        // A bare REM line is an EMPTY comment — the run exits.
        expect(commentContinuationPrefix("REM", "REM ")).toBe("");
        expect(commentContinuationPrefix("% matlab comment", "%")).toBe("% ");
    });

    it("treats an empty or whitespace token as nothing to continue.", () => {
        expect(commentContinuationPrefix("# comment", "")).toBeNull();
        expect(commentContinuationPrefix("# comment", "   ")).toBeNull();
        expect(commentContinuationPrefix("# comment", undefined as unknown as string)).toBeNull();
    });
});

describe("commentContinuationPrefix wired to commentTokenFor", () => {
    it("every file kind with a token continues its own token.", () => {
        const pythonLine = "# a python comment";
        const jsLine = "// a javascript comment";
        const sqlLine = "-- a sql comment";
        const matlabLine = "% a matlab comment";
        expect(commentContinuationPrefix(pythonLine, commentTokenFor("python") ?? "")).toBe("# ");
        expect(commentContinuationPrefix(pythonLine, commentTokenFor("yaml") ?? "")).toBe("# ");
        expect(commentContinuationPrefix(jsLine, commentTokenFor("javascript") ?? "")).toBe("// ");
        expect(commentContinuationPrefix(jsLine, commentTokenFor("rust") ?? "")).toBe("// ");
        expect(commentContinuationPrefix(sqlLine, commentTokenFor("sql") ?? "")).toBe("-- ");
        expect(commentContinuationPrefix(matlabLine, commentTokenFor("matlab") ?? "")).toBe("% ");
    });

    it("kinds without a comment token never continue.", () => {
        expect(commentTokenFor("markdown")).toBeUndefined();
        expect(commentTokenFor("json")).toBeUndefined();
        expect(commentTokenFor("html")).toBeUndefined();
        expect(commentTokenFor("text")).toBeUndefined();
    });
});
