/**
 * pre-run.ts — the PURE decision core of the pre-run hook feature
 * (Settings → Python → "Pre-run hook").
 *
 * A pre-run hook is a shell command the user can configure to run
 * automatically BEFORE the main file is executed (lint a file, seed a
 * fixture, warm a cache…). The route (src/app/api/run/route.ts) owns
 * the actual child spawn, timeout and output-cap guards; everything
 * decidable without I/O lives HERE so it is unit-testable:
 *
 *   · ShouldRunHook — when the hook runs at all;
 *   · FormatHookLabel / FormatHookOutput — how the hook's captured
 *     output is labeled in the SSE stream so the console shows it as
 *     a distinct block instead of mixing into the script's stdout;
 *   · FormatHookFailure — the abort reason reported when the hook
 *     exits non-zero (the main file is NOT run in that case);
 *   · PreRunFailureMode / PreRunFailureModeFromSettings /
 *     NormalizePreRunFailureMode / FormatHookWarnOutput — the "Warn but
 *     Continue" mode: a failing hook downgraded to a streamed warning
 *     while the main execution still runs.
 *
 * No window, no fs, no child_process — pure string/boolean logic only.
 */

/** The console-facing label pinned on every hook output block. */
const HOOK_LABEL = "Pre-run hook";

/** True when the hook should execute for this run. The command must
 * carry at least one non-whitespace character — a configured-but-blank
 * command (or a toggle left on with an empty field) is a no-op, not an
 * error: the run proceeds exactly as a hook-less one. */
export function ShouldRunHook(enabled: boolean, command: string): boolean {
    return enabled === true && typeof command === "string" && command.trim().length > 0;
}

/** The label stamped on the hook's output block (and failure reason).
 * Kept as a function (not a bare constant) so call sites read like the
 * other formatting helpers and future localization has one seam. */
export function FormatHookLabel(): string {
    return HOOK_LABEL;
}

/**
 * The labeled output block for the SSE stream. The command itself is
 * echoed first (so the console shows WHAT ran), then the captured
 * stdout+stderr verbatim. Empty output still emits the header — the
 * user sees the hook ran silently instead of wondering whether it ran.
 */
export function FormatHookOutput(command: string, output: string): string {
    const trimmed = command.trim();
    const body = typeof output === "string" && output.length > 0 ? output : "(no output)";
    const trail = output.endsWith("\n") ? "" : "\n";
    return `[${HOOK_LABEL}] $ ${trimmed}\n${body}${trail}`;
}

/**
 * The abort reason for a failed hook (non-zero exit or a timeout kill).
 * The message states the two facts the user needs: the hook is what
 * failed, and the main file was never started.
 */
export function FormatHookFailure(
    command: string,
    exitCode: number | null,
    timedOut: boolean
): string {
    const trimmed = command.trim();
    if (timedOut) {
        return `${HOOK_LABEL} timed out and was killed — the run was aborted before the main file started. Command: ${trimmed}`;
    }
    const code = exitCode === null || exitCode === undefined ? "unknown" : String(exitCode);
    return `${HOOK_LABEL} exited with code ${code} — the run was aborted before the main file started. Command: ${trimmed}`;
}

/* ── "Warn but Continue" mode ────────────────────────────────────────
 * A failing hook used to ALWAYS abort the run. The continuation mode
 * lets the user downgrade that verdict: preRunFailureMode "warn" keeps
 * the main execution going after a failed hook, with the hook's output
 * still streamed — this time clearly marked as a FAILED hook warning
 * instead of an abort reason. The route normalizes the request body
 * with {@link NormalizePreRunFailureMode}; the client derives the value
 * from the settings schema through {@link PreRunFailureModeFromSettings}
 * (the settings key `preRunFailureMode` defaults to "abort"). */

/** What a failing pre-run hook does to the run. */
export type PreRunFailureMode = "abort" | "warn";

/** Normalize any request-body / config value into a valid failure mode —
 *  anything other than the literal "warn" is the safe default "abort". */
export function NormalizePreRunFailureMode(value: unknown): PreRunFailureMode {
    return value === "warn" ? "warn" : "abort";
}

/** Read the failure mode out of a settings object WITHOUT importing the
 *  settings schema (the client builds the run POST from loadSettings();
 *  this keeps lib/pre-run.ts the one seam that owns the semantics).
 *  Accepts the whole settings object (anything object-shaped); a missing,
 *  mistyped or junk `preRunFailureMode` value is the safe "abort". */
export function PreRunFailureModeFromSettings(settings: unknown): PreRunFailureMode {
    if (!settings || typeof settings !== "object") return "abort";
    return NormalizePreRunFailureMode((settings as {preRunFailureMode?: unknown}).preRunFailureMode);
}

/** The FAILED-hook warning block streamed when "warn" mode lets the run
 *  continue past a failed hook: the command echo + captured output (the
 *  same labeled shape {@link FormatHookOutput} produces) PLUS an
 *  unmistakable FAILED verdict that names the exit reason and states
 *  that the main file is being run anyway. The block always ends with a
 *  newline so the interpreter's first stdout line never glues onto it. */
export function FormatHookWarnOutput(
    command: string,
    output: string,
    exitCode: number | null,
    timedOut: boolean
): string {
    const trimmed = command.trim();
    const body = typeof output === "string" && output.length > 0 ? output : "(no output)";
    const trail = body.endsWith("\n") ? "" : "\n";
    const code = exitCode === null || exitCode === undefined ? "unknown" : String(exitCode);
    const reason = timedOut ? "timed out and was killed" : `exited with code ${code}`;
    return `[${HOOK_LABEL}] $ ${trimmed}\n${body}${trail}[${HOOK_LABEL}] FAILED — ${reason}. Continuing with the main file anyway (Warn but Continue mode).\n`;
}
