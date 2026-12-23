/**
 * replay-input.test.ts — the "Interactive Input (SSE) Replay" tests:
 *
 *   - the JOURNAL SHAPE: RunJournalEntry gains the optional `stdinLines`
 *     field (round-trips through appendRunJournal/readRunJournal,
 *     parses back through parseRunJournalLine, and stays ABSENT for
 *     runs without interactive input);
 *   - the accumulator lib/run-journal.ts exposes so /api/run-input can
 *     record every client-sent line (recordRunStdinLine →
 *     takeRunStdinLines, the bounded cap marker, clearRunStdinLines);
 *   - the PURE ReplayPlan builder (BuildReplayPlan): base gaps, jitter
 *     collapse for sub-second recorded deltas, the long-pause clamp,
 *     and the always-250 first step;
 *   - the feed executor (FeedReplayPlan) against a stubbed fetch:
 *     lines POST to /api/run-input in order, spaced by the plan, and an
 *     AbortSignal (the stop affordance) cuts the feed short.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import fs from "node:fs/promises";
import {readFileSync} from "node:fs";
import path from "node:path";
import {resolve} from "node:path";
import os from "node:os";
import {advanceTimersByTimeAsync, stubGlobal, unstubAllGlobals} from "./helpers/runner-compat";

// The journal path derives from the scripts root — mock it to a fresh
// temp dir per test (vi.mock is hoisted; the factory reads the mutable
// at CALL time, the same pattern run-journal.test.ts uses).
let tmpRoot = "";
vi.mock("@/lib/scripts", () => ({
    getScriptsRoot: () => tmpRoot,
    restoreActiveProjectRoot: async () => undefined,
}));

import {
    appendRunJournal,
    clearRunStdinLines,
    MAX_RECORDED_STDIN_LINES,
    parseRunJournalLine,
    readRunJournal,
    recordRunStdinLine,
    takeRunStdinLines,
    type RunJournalEntry,
} from "@/lib/run-journal";
import {
    BuildReplayPlan,
    FeedReplayPlan,
    REPLAY_JITTER_COLLAPSE_MS,
    REPLAY_MAX_GAP_MS,
    REPLAY_STEP_GAP_MS,
} from "@/lib/replay-input";

/** One well-formed journal entry (without the stamped AppVersion). */
const entry = (i: number, stdinLines?: string[]): Omit<RunJournalEntry, "AppVersion"> => ({
    At: 1_700_000_000_000 + i,
    Kind: "run",
    File: `Demo/quiz${i}.py`,
    Language: "python",
    Ok: true,
    ExitCode: 0,
    DurationMs: 1_000 + i,
    TimedOut: false,
    Stopped: false,
    StdoutBytes: 10,
    StderrBytes: 0,
    Figures: 0,
    ...(stdinLines ? {stdinLines} : {}),
});

beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "praxam-replay-"));
});

afterEach(async () => {
    await fs.rm(tmpRoot, {recursive: true, force: true});
    unstubAllGlobals();
});

describe("the journal entry shape gains stdinLines", () => {
    it("round-trips the recorded lines in order", async () => {
        await appendRunJournal(entry(0, ["alice", "42", "y"]));
        const rows = await readRunJournal();
        expect(rows).toHaveLength(1);
        expect(rows[0].stdinLines).toEqual(["alice", "42", "y"]);
    });

    it("keeps the field ABSENT for runs without interactive input", async () => {
        await appendRunJournal(entry(1));
        const rows = await readRunJournal();
        expect(rows[0].stdinLines).toBeUndefined();
        // The line on disk never carries the key — the same JSON the
        // run-comparison consumers will read.
        const raw = await fs.readFile(path.join(tmpRoot, ".praxam", "runs.jsonl"), "utf8");
        expect(raw).not.toContain("stdinLines");
    });

    it("parses back through parseRunJournalLine with and without the field", () => {
        const withLines = JSON.stringify({...entry(2, ["yes"]), AppVersion: "0.5.0"});
        expect(parseRunJournalLine(withLines)?.stdinLines).toEqual(["yes"]);
        const without = JSON.stringify({...entry(3), AppVersion: "0.5.0"});
        expect(parseRunJournalLine(without)?.stdinLines).toBeUndefined();
        // The minimal trustworthy shape is still enforced — a line missing
        // any of At/File/Ok drops out as null even when it carries stdinLines.
        expect(parseRunJournalLine('{"At":12,"Ok":true,"stdinLines":["x"]}')).toBeNull();
        expect(parseRunJournalLine('{"At":12,"File":"a.py","stdinLines":["x"]}')).toBeNull();
    });

    it("tolerates a junk stdinLines value on a hand-edited row", () => {
        const junk = JSON.stringify({
            At: 1,
            Kind: "run",
            File: "a.py",
            Language: "python",
            Ok: true,
            ExitCode: 0,
            DurationMs: 1,
            TimedOut: false,
            Stopped: false,
            StdoutBytes: 0,
            StderrBytes: 0,
            Figures: 0,
            stdinLines: "not an array",
            AppVersion: "0.5.0",
        });
        // parseRunJournalLine returns the cast object — a consumer MUST
        // use Array.isArray on stdinLines before feeding it anywhere.
        const parsed = parseRunJournalLine(junk);
        expect(parsed).not.toBeNull();
        expect(Array.isArray(parsed!.stdinLines)).toBe(false);
    });
});

describe("the stdin-line accumulator (recordRunStdinLine / takeRunStdinLines)", () => {
    it("records lines in order and the finalize drain returns them exactly once", () => {
        recordRunStdinLine("run-1", "alice");
        recordRunStdinLine("run-1", "42");
        expect(takeRunStdinLines("run-1")).toEqual(["alice", "42"]);
        // Drained — a second take (a duplicate finalize) is empty, so a
        // journal entry can never double-carry the lines.
        expect(takeRunStdinLines("run-1")).toEqual([]);
    });

    it("returns an empty array for runs nobody answered", () => {
        expect(takeRunStdinLines("never-seen")).toEqual([]);
    });

    it("bounds a wedged run's buffer with an honest marker", () => {
        for (let i = 0; i < MAX_RECORDED_STDIN_LINES + 10; i++) {
            recordRunStdinLine("run-2", `line ${i}`);
        }
        const drained = takeRunStdinLines("run-2");
        expect(drained).toHaveLength(MAX_RECORDED_STDIN_LINES + 1);
        expect(drained[0]).toBe("line 0");
        expect(drained[MAX_RECORDED_STDIN_LINES]).toContain("were not recorded");
    });

    it("clearRunStdinLines drops the buffer without draining it", () => {
        recordRunStdinLine("run-3", "answer");
        clearRunStdinLines("run-3");
        expect(takeRunStdinLines("run-3")).toEqual([]);
    });

    it("ignores a blank runId instead of polluting the registry", () => {
        recordRunStdinLine("", "answer");
        expect(takeRunStdinLines("")).toEqual([]);
    });
});

describe("BuildReplayPlan (the pure timed-plan builder)", () => {
    it("spaces every recorded line at the base gap without timestamps", () => {
        const plan = BuildReplayPlan(["a", "b", "c"]);
        expect(plan.steps).toHaveLength(3);
        for (const step of plan.steps) {
            expect(step.line).toBeDefined();
            expect(step.delayMs).toBe(REPLAY_STEP_GAP_MS);
            expect(step.delayMs).toBe(250);
        }
        expect(plan.steps.map((s) => s.line)).toEqual(["a", "b", "c"]);
    });

    it("collapses sub-second recorded deltas (typing jitter) to the base gap", () => {
        const now = 1_000_000;
        const plan = BuildReplayPlan(["a", "b", "c"], [now, now + 30, now + 120]);
        expect(plan.steps[0]!.delayMs).toBe(REPLAY_STEP_GAP_MS);
        expect(plan.steps[1]!.delayMs).toBe(REPLAY_STEP_GAP_MS);
        expect(plan.steps[2]!.delayMs).toBe(REPLAY_STEP_GAP_MS);
    });

    it("reproduces real pauses beyond the jitter window", () => {
        const now = 1_000_000;
        const plan = BuildReplayPlan(["a", "b", "c"], [now, now + REPLAY_JITTER_COLLAPSE_MS + 1, now + REPLAY_JITTER_COLLAPSE_MS + 1 + 4_000]);
        expect(plan.steps[1]!.delayMs).toBe(REPLAY_JITTER_COLLAPSE_MS + 1);
        expect(plan.steps[2]!.delayMs).toBe(4_000);
    });

    it("clamps human-length pauses to the max gap", () => {
        const now = 1_000_000;
        const plan = BuildReplayPlan(["a", "b"], [now, now + 600_000]);
        expect(plan.steps[1]!.delayMs).toBe(REPLAY_MAX_GAP_MS);
    });

    it("always waits the base gap before the FIRST line (the run needs a beat to reach input())", () => {
        const now = 1_000_000;
        const plan = BuildReplayPlan(["a", "b"], [now + 5_000, now + 7_000]);
        expect(plan.steps[0]!.delayMs).toBe(REPLAY_STEP_GAP_MS);
    });

    it("honors the tunables (tests shrink the gaps) and builds an empty plan from no lines", () => {
        const plan = BuildReplayPlan(["a"], [0], {gapMs: 0});
        expect(plan.steps[0]!.delayMs).toBe(0);
        expect(BuildReplayPlan([]).steps).toEqual([]);
        // An out-of-order timestamp pair (clock skew) falls back to the
        // base gap instead of a negative delay.
        const skewed = BuildReplayPlan(["a", "b"], [1_000, 500]);
        expect(skewed.steps[1]!.delayMs).toBe(REPLAY_STEP_GAP_MS);
    });
});

describe("FeedReplayPlan (the executor against a stubbed /api/run-input)", () => {
    beforeEach(() => {
        vi.useFakeTimers();
    });

    afterEach(() => {
        vi.useRealTimers();
    });

    it("posts every line to /api/run-input for the NEW run id, spaced by the plan", async () => {
        const posts: Array<{runId: string; text: string}> = [];
        stubGlobal("fetch", vi.fn(async (_url: string, init?: {body?: string}) => {
            posts.push(JSON.parse(String(init?.body ?? "{}")) as {runId: string; text: string});
            return {ok: true};
        }));
        const plan = BuildReplayPlan(["alice", "42"], undefined, {gapMs: 250});
        // The feed promise starts BEFORE the timers advance.
        const started = FeedReplayPlan("run-new", plan);
        await advanceTimersByTimeAsync(250);
        expect(posts).toHaveLength(1);
        expect(posts[0]).toEqual({runId: "run-new", text: "alice"});
        await advanceTimersByTimeAsync(250);
        const outcome = await started;
        expect(posts).toHaveLength(2);
        expect(posts[1]).toEqual({runId: "run-new", text: "42"});
        expect(outcome).toEqual({ok: true, sent: 2, aborted: false});
    });

    it("stops feeding past a rejected write (the run exited early)", async () => {
        const posts: string[] = [];
        stubGlobal("fetch", vi.fn(async (_url: string, init?: {body?: string}) => {
            posts.push(String(init?.body ?? ""));
            return {ok: posts.length === 1};
        }));
        const plan = BuildReplayPlan(["a", "b", "c"], undefined, {gapMs: 10});
        const started = FeedReplayPlan("run-gone", plan);
        await advanceTimersByTimeAsync(10);
        expect(posts).toHaveLength(1);
        await advanceTimersByTimeAsync(10);
        const outcome = await started;
        expect(posts).toHaveLength(2);
        expect(outcome.ok).toBe(false);
        expect(outcome.sent).toBe(1);
        expect(outcome.error).toContain("run-input rejected line 2");
    });

    it("is abortable mid-feed through the stop affordance's AbortSignal", async () => {
        let posts = 0;
        stubGlobal("fetch", vi.fn(async () => {
            posts++;
            return {ok: true};
        }));
        const controller = new AbortController();
        const plan = BuildReplayPlan(["a", "b", "c", "d"], undefined, {gapMs: 100});
        const started = FeedReplayPlan("run-x", plan, {signal: controller.signal});
        await advanceTimersByTimeAsync(100);
        expect(posts).toBe(1);
        controller.abort();
        const outcome = await started;
        expect(outcome.aborted).toBe(true);
        expect(outcome.ok).toBe(false);
        expect(outcome.sent).toBe(1);
        expect(posts).toBe(1);
    });
});

describe("the route wiring (drift guard — the accumulator only works when the routes call it)", () => {
    const readRoute = (rel: string): string =>
        readFileSync(resolve(process.cwd(), rel), "utf8");

    it("/api/run-input records every line it writes into the journal accumulator", () => {
        const source = readRoute("src/app/api/run-input/route.ts");
        expect(source).toContain("recordRunStdinLine(runId");
        // The recording must sit INSIDE the successful-write branch (after
        // stdin.write, before the ok response) — a line that failed to
        // write must never land in the journal.
        const writeIdx = source.indexOf("stdin.write(line)");
        const recordIdx = source.indexOf("recordRunStdinLine(runId");
        expect(writeIdx).toBeGreaterThanOrEqual(0);
        expect(recordIdx).toBeGreaterThan(writeIdx);
        expect(source.indexOf("{ok: true, wrote: line.length}")).toBeGreaterThan(recordIdx);
    });

    it("/api/run drains the accumulator into the journal at finalize and clears it on cancel", () => {
        const source = readRoute("src/app/api/run/route.ts");
        expect(source).toContain("takeRunStdinLines(");
        expect(source).toContain("clearRunStdinLines(");
        // The drained lines ride the journal entry's optional field.
        expect(source).toContain("stdinLines: recordedStdinLines");
        // Pre-supplied stdin lines are recorded too (a replay covers the
        // full session, not just the live answers).
        expect(source).toContain("recordRunStdinLine(runId, line)");
    });
});
