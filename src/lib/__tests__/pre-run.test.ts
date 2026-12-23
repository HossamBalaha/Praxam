/**
 * pre-run.test.ts — unit tests for src/lib/pre-run.ts (the pure
 * decision core of the pre-run hook feature).
 *
 * Covered:
 *   - ShouldRunHook: the enabled+non-empty gate (blank / whitespace-only
 *     commands are no-ops, not errors)
 *   - FormatHookLabel: the exact console label
 *   - FormatHookOutput: the labeled output block — command echo, the
 *     "(no output)" placeholder for silent hooks, newline normalization
 *     so the next stream event never glues onto the block
 *   - FormatHookFailure: the abort reason for a non-zero exit, a null
 *     exit code and a timeout kill
 */
import {describe, expect, it} from "vitest";
import {FormatHookFailure, FormatHookLabel, FormatHookOutput, ShouldRunHook} from "@/lib/pre-run";

describe("ShouldRunHook", () => {
    it("runs only when enabled AND the command is non-empty", () => {
        expect(ShouldRunHook(true, "echo hi")).toBe(true);
    });

    it("never runs when disabled, whatever the command", () => {
        expect(ShouldRunHook(false, "echo hi")).toBe(false);
        expect(ShouldRunHook(false, "")).toBe(false);
    });

    it("treats a blank command as a no-op even when enabled", () => {
        expect(ShouldRunHook(true, "")).toBe(false);
        expect(ShouldRunHook(true, "   ")).toBe(false);
        expect(ShouldRunHook(true, "\t\n")).toBe(false);
    });

    it("accepts a command that is only whitespace-surrounded content", () => {
        expect(ShouldRunHook(true, "  ruff check . ")).toBe(true);
    });
});

describe("FormatHookLabel", () => {
    it("returns the exact console label", () => {
        expect(FormatHookLabel()).toBe("Pre-run hook");
    });
});

describe("FormatHookOutput", () => {
    it("echoes the command then the captured output under the label", () => {
        expect(FormatHookOutput("echo hi", "hi\n")).toBe("[Pre-run hook] $ echo hi\nhi\n");
    });

    it("trims the echoed command", () => {
        expect(FormatHookOutput("  echo hi  ", "hi\n")).toBe("[Pre-run hook] $ echo hi\nhi\n");
    });

    it("shows a placeholder when the hook printed nothing", () => {
        expect(FormatHookOutput("true", "")).toBe("[Pre-run hook] $ true\n(no output)\n");
    });

    it("always terminates the block with a newline", () => {
        expect(FormatHookOutput("printf x", "x").endsWith("\n")).toBe(true);
        expect(FormatHookOutput("printf x", "x\n").endsWith("\n")).toBe(true);
    });

    it("keeps multi-line output verbatim between the header and the trailing newline", () => {
        const block = FormatHookOutput("ruff check .", "1 error\n2 warnings\n");
        expect(block.startsWith("[Pre-run hook] $ ruff check .\n")).toBe(true);
        expect(block).toContain("1 error\n2 warnings\n");
    });
});

describe("FormatHookFailure", () => {
    it("reports the exit code and names the aborted stage", () => {
        const msg = FormatHookFailure("ruff check .", 2, false);
        expect(msg).toContain("Pre-run hook");
        expect(msg).toContain("exited with code 2");
        expect(msg).toContain("aborted before the main file started");
        expect(msg).toContain("ruff check .");
    });

    it("handles a null exit code (spawn failure / kill without a code)", () => {
        const msg = FormatHookFailure("make build", null, false);
        expect(msg).toContain("exited with code unknown");
    });

    it("handles a timeout kill distinctly from a plain non-zero exit", () => {
        const msg = FormatHookFailure("sleep 600", 137, true);
        expect(msg).toContain("timed out and was killed");
        expect(msg).not.toContain("exited with code");
    });
});
