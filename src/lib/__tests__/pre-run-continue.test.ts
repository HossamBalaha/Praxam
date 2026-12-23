/**
 * pre-run-continue.test.ts — the "Pre-Run Hook Continuation Mode"
 * tests (lib/pre-run.ts):
 *
 *   - PreRunFailureModeFromSettings — the settings-shape reader the
 *     client uses when building the run POST ("warn" only for the exact
 *     literal; missing / mistyped / junk / non-object → "abort")
 *   - NormalizePreRunFailureMode — the route's body normalizer
 *   - FormatHookWarnOutput — the FAILED-hook warning block streamed in
 *     "warn" mode (the command echo + output + the unmistakable FAILED
 *     verdict naming the exit reason and the continuation)
 *   - the legacy abort contract stays byte-identical (FormatHookFailure
 *     keeps aborting wording — "warn" must never change "abort")
 */
import {describe, expect, it} from "vitest";
import {
    FormatHookFailure,
    FormatHookOutput,
    FormatHookWarnOutput,
    NormalizePreRunFailureMode,
    PreRunFailureModeFromSettings,
} from "@/lib/pre-run";

describe("NormalizePreRunFailureMode", () => {
    it("accepts exactly the two literal modes", () => {
        expect(NormalizePreRunFailureMode("abort")).toBe("abort");
        expect(NormalizePreRunFailureMode("warn")).toBe("warn");
    });

    it("treats everything unrecognized as the safe default abort", () => {
        expect(NormalizePreRunFailureMode(undefined)).toBe("abort");
        expect(NormalizePreRunFailureMode(null)).toBe("abort");
        expect(NormalizePreRunFailureMode("Warn")).toBe("abort");
        expect(NormalizePreRunFailureMode("warn ")).toBe("abort");
        expect(NormalizePreRunFailureMode("continue")).toBe("abort");
        expect(NormalizePreRunFailureMode(1)).toBe("abort");
        expect(NormalizePreRunFailureMode({mode: "warn"})).toBe("abort");
    });
});

describe("PreRunFailureModeFromSettings", () => {
    it("reads warn out of a settings object", () => {
        expect(PreRunFailureModeFromSettings({preRunFailureMode: "warn"})).toBe("warn");
        expect(PreRunFailureModeFromSettings({preRunFailureMode: "abort"})).toBe("abort");
    });

    it("defaults to abort when the key is missing", () => {
        expect(PreRunFailureModeFromSettings({})).toBe("abort");
        expect(PreRunFailureModeFromSettings({preRunCommand: "ruff check ."})).toBe("abort");
    });

    it("defaults to abort for junk values and non-object inputs", () => {
        expect(PreRunFailureModeFromSettings({preRunFailureMode: "yolo"})).toBe("abort");
        expect(PreRunFailureModeFromSettings({preRunFailureMode: 42})).toBe("abort");
        expect(PreRunFailureModeFromSettings({preRunFailureMode: true})).toBe("abort");
        expect(PreRunFailureModeFromSettings(undefined)).toBe("abort");
        expect(PreRunFailureModeFromSettings(null)).toBe("abort");
        // The default the orchestrator's settings schema stamps (abort)
        // reads back as abort, never as a missing value.
        expect(PreRunFailureModeFromSettings({preRunFailureMode: "abort"})).toBe("abort");
    });
});

describe("FormatHookWarnOutput (the warn-mode block the run STILL streams)", () => {
    it("labels the block, echoes the command, and carries the captured output", () => {
        const block = FormatHookWarnOutput("ruff check .", "1 error found\n", 1, false);
        expect(block.startsWith("[Pre-run hook] $ ruff check .\n")).toBe(true);
        expect(block).toContain("1 error found\n");
    });

    it("marks the block FAILED with the exit reason and the continuation", () => {
        const block = FormatHookWarnOutput("ruff check .", "boom", 2, false);
        expect(block).toContain("[Pre-run hook] FAILED — exited with code 2.");
        expect(block).toContain("Continuing with the main file anyway (Warn but Continue mode).");
        // The verdict must be distinguishable from an abort reason.
        expect(block).not.toContain("aborted");
    });

    it("names a timeout kill distinctly from a non-zero exit", () => {
        const block = FormatHookWarnOutput("sleep 600", "", 137, true);
        expect(block).toContain("[Pre-run hook] FAILED — timed out and was killed.");
        expect(block).not.toContain("exited with code");
    });

    it("handles a null exit code (spawn failure) as unknown", () => {
        const block = FormatHookWarnOutput("make build", "", null, false);
        expect(block).toContain("exited with code unknown");
    });

    it("shows the placeholder and still warns when the hook printed nothing", () => {
        const block = FormatHookWarnOutput("true", "", 1, false);
        expect(block).toContain("(no output)");
        expect(block).toContain("[Pre-run hook] FAILED — exited with code 1.");
    });

    it("always terminates with a newline so the interpreter's stdout never glues on", () => {
        expect(FormatHookWarnOutput("printf x", "x", 1, false).endsWith("\n")).toBe(true);
        expect(FormatHookWarnOutput("printf x", "x\n", 1, false).endsWith("\n")).toBe(true);
    });

    it("trims the echoed command like the success block does", () => {
        const block = FormatHookWarnOutput("  ruff check .  ", "", 1, false);
        expect(block.startsWith("[Pre-run hook] $ ruff check .\n")).toBe(true);
    });
});

describe("the abort contract stays unchanged (warn never leaks into abort)", () => {
    it("FormatHookFailure keeps aborting for non-zero exits", () => {
        const msg = FormatHookFailure("ruff check .", 2, false);
        expect(msg).toContain("exited with code 2");
        expect(msg).toContain("aborted before the main file started");
        expect(msg).not.toContain("Continuing");
    });

    it("FormatHookOutput keeps the plain success label with no verdict", () => {
        const block = FormatHookOutput("ruff check .", "ok\n");
        expect(block).toBe("[Pre-run hook] $ ruff check .\nok\n");
        expect(block).not.toContain("FAILED");
    });
});
