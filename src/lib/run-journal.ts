import fs from "node:fs/promises";
import path from "node:path";
import {getScriptsRoot} from "@/lib/scripts";
import {APP_VERSION} from "@/lib/config";

/**
 * run-journal.ts — the structured RUN METADATA journal: one JSON line
 * per finished run, appended to `<project-root>/.praxam/runs.jsonl`.
 *
 * The two existing per-run stores are UI-shaped — `.praxam/outputs.json`
 * (the LAST run per file, for restore-on-reopen) and `.praxam/outputs/`
 * (full archived run bodies). This journal is the DATA-SHAPED layer the
 * future run-comparison UI builds on: a compact, append-only event log
 * with one line per finished run (file, language, interpreter, exit
 * code, duration, timeout/stop flags, output byte counts, figure count)
 * that cheaply answers "how did this file's runs trend over time",
 * "which files regress duration", "which runtime fails most" — without
 * loading a single run body.
 *
 * Bounded: the file is trimmed (oldest first) once it grows past
 * MAX_JOURNAL_LINES + a 10% hysteresis margin, so a long-lived project
 * keeps a steady window between MAX and MAX + 10% lines (the trim
 * rewrites down to MAX, the gate re-arms at the hysteresis margin) and
 * the rewrite cost only happens on the rare crossing, not every append.
 *
 * Best-effort by design: a read-only project (or a missing .praxam
 * folder) silently skips the journal — a run's result must never fail
 * because its metadata could not be recorded.
 */

/** One journal line — everything a run-comparison view needs. */
export interface RunJournalEntry {
    /** Wall-clock finish time (epoch ms). */
    At: number;
    /** Where the run came from. */
    Kind: "run" | "run-all" | "cell" | "test";
    /** The project-relative file label ("Folder/file.py"). */
    File: string;
    /** The language runtime that ran it (python / node / go …). */
    Language: string;
    /** The interpreter binary, when known (python paths). */
    Interpreter?: string;
    /** Exit success (exitCode 0, no kill, no timeout). */
    Ok: boolean;
    /** The raw exit code (null when killed/never exited). */
    ExitCode: number | null;
    /** Wall time in ms. */
    DurationMs: number;
    /** Died by the hard timeout. */
    TimedOut: boolean;
    /** Killed by a user stop. */
    Stopped: boolean;
    /** Captured stdout/stderr sizes in bytes (byte counts, not text). */
    StdoutBytes: number;
    StderrBytes: number;
    /** How many figures the run captured. */
    Figures: number;
    /** The app version that produced the run (schema drift context). */
    AppVersion: string;
}

/** The steady-state window the journal keeps (FIFO, oldest trimmed). */
export const MAX_JOURNAL_LINES = 2_000;
/** Trim only after the file exceeds the cap by this margin — the
 *  append path stays O(1) instead of rewriting on every line. */
export const TRIM_HYSTERESIS = Math.floor(MAX_JOURNAL_LINES * 0.1);

/** The byte gate's per-line estimate. 160 is the conservative DEFAULT —
 *  a real line weighs ~190-260 bytes, so the first probe fires EARLY
 *  (never late). Once a probe fires, the read path replaces this with
 *  the file's OWN measured average line size, which re-arms the gate
 *  past the hysteresis margin: without that recalibration the gate
 *  stays at 2200 x 160 = 352 KB while a trimmed file of 2 000 real
 *  lines already weighs ~430 KB — the file sits above the gate forever
 *  and EVERY append pays the O(file) read+parse+rewrite (the defect
 *  this calibration closed). Per-process module state; a fresh process
 *  recalibrates on its first crossing, paying one extra read. */
let probeBytesPerLine = 160;

/** The journal file path — per-project (the active scripts root). */
export function runJournalPath(): string {
    return path.join(getScriptsRoot(), ".praxam", "runs.jsonl");
}

/** Parse one journal line defensively — a torn write (kill -9 mid-line)
 *  or a hand-edited row drops out as null, never throws. */
export function parseRunJournalLine(line: string): RunJournalEntry | null {
    // Empty/whitespace lines (the trailing newline shape) are fine.
    const trimmed = line.trim();
    if (!trimmed) return null;
    try {
        const obj = JSON.parse(trimmed) as Record<string, unknown>;
        // The minimal shape a consumer can trust.
        if (typeof obj.At !== "number" || typeof obj.File !== "string" || typeof obj.Ok !== "boolean") return null;
        return obj as unknown as RunJournalEntry;
    } catch {
        return null;
    }
}

/** Read the journal, newest-last, bounded — the future comparison UI's
 *  base (also used by the trim pass and the unit tests). */
export async function readRunJournal(limit = MAX_JOURNAL_LINES): Promise<RunJournalEntry[]> {
    try {
        const raw = await fs.readFile(runJournalPath(), "utf8");
        // Drop torn lines, keep order, honor the limit from the tail.
        const lines = raw.split("\n").map(parseRunJournalLine);
        const clean = lines.filter((l): l is RunJournalEntry => l !== null);
        return limit > 0 ? clean.slice(-limit) : clean;
    } catch {
        // No journal yet (or unreadable) — an empty history.
        return [];
    }
}

/** Append one run line (best-effort, bounded). Never throws.
 *  Accepts the entry WITHOUT AppVersion — the stamp comes from the
 *  running build, so callers cannot drift a hand-typed number. */
export async function appendRunJournal(entry: Omit<RunJournalEntry, "AppVersion">): Promise<void> {
    try {
        // The stamped line — one JSON object, one trailing newline.
        const line = `${JSON.stringify({...entry, AppVersion: APP_VERSION})}\n`;
        // The .praxam folder may not exist yet on a fresh project.
        await fs.mkdir(path.dirname(runJournalPath()), {recursive: true});
        // The size probe — a steady-state journal is a few hundred KB;
        // only a file that grew past the calibrated byte estimate pays a
        // full read (the default 160-per-line estimate fires EARLY, so
        // the first crossing is never missed; the read path then
        // recalibrates from the file's own real line size).
        let size = 0;
        let shouldTrim = false;
        try {
            const stat = await fs.stat(runJournalPath());
            size = stat.size;
            shouldTrim = size > (MAX_JOURNAL_LINES + TRIM_HYSTERESIS) * probeBytesPerLine;
        } catch {
            // No journal yet — the append below creates it.
        }
        if (shouldTrim) {
            const rows = await readRunJournal();
            if (rows.length > 0 && rows.length < MAX_JOURNAL_LINES) {
                // The probe fired EARLY (the default estimate undershot
                // the real line size) — the file is still inside the
                // window: plain append, and recalibrate so the next read
                // only happens at the true crossing.
                probeBytesPerLine = Math.max(160, Math.ceil(size / rows.length));
                await fs.appendFile(runJournalPath(), line, "utf8");
            } else {
                // The real crossing (or a corrupt/bloated file the read
                // could not parse): rewrite the bounded tail (oldest
                // lines dropped) + the new line — the only O(file) pass,
                // and it runs once per trim crossing, not per append.
                // Keep room for the new line: MAX-1 old + 1 new = MAX.
                const kept = rows.slice(-(MAX_JOURNAL_LINES - 1));
                kept.push({...entry, AppVersion: APP_VERSION});
                const body = kept.map((e) => JSON.stringify(e)).join("\n") + (kept.length > 0 ? "\n" : "");
                await fs.writeFile(runJournalPath(), body, "utf8");
                // Recalibrate from the file just written so the gate
                // re-arms past the hysteresis margin.
                probeBytesPerLine = Math.max(160, Math.ceil(Buffer.byteLength(body) / kept.length));
            }
        } else {
            await fs.appendFile(runJournalPath(), line, "utf8");
        }
    } catch {
        // Read-only project / disk full — the run stands, the journal skips.
    }
}
