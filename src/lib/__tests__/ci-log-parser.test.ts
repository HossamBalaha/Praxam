/**
 * ci-log-parser.test.ts — the CI Log Visualizer's pure parser
 * (lib/ci-log-parser.ts): jobs, steps with statuses, timestamps and
 * durations, failure excerpts, warning annotations, and the honest
 * degraded shapes (missing timestamps, non-Actions text).
 */
import {describe, expect, it} from "vitest";
import {formatDuration, parseGithubActionsLog, runSummary} from "@/lib/ci-log-parser";

describe("parseGithubActionsLog", () => {
    it("parses a successful single-job run: groups become steps with durations", () => {
        const log = [
            "2024-01-15T10:00:00.0000000Z ##[group]Set up job",
            "2024-01-15T10:00:01.0000000Z runner ready",
            "2024-01-15T10:00:01.5000000Z ##[endgroup]",
            "2024-01-15T10:00:02.0000000Z ##[group]Run npm test",
            "2024-01-15T10:00:03.0000000Z all 42 tests passed",
            "2024-01-15T10:00:04.0000000Z ##[endgroup]",
            "2024-01-15T10:00:05.0000000Z ##[group]Complete job",
            "2024-01-15T10:00:05.1000000Z ##[endgroup]",
        ].join("\n");
        const run = parseGithubActionsLog(log);
        expect(run.looksLikeActionsLog).toBe(true);
        expect(run.jobs).toHaveLength(1);
        const steps = run.jobs[0]!.steps.map((s) => s.name);
        expect(steps).toEqual(["Set up job", "Run npm test", "Complete job"]);
        // The test step: 02.0 → 04.0 = 2s.
        const testStep = run.jobs[0]!.steps[1]!;
        expect(testStep.status).toBe("success");
        expect(testStep.durationMs).toBe(2000);
        expect(run.jobs[0]!.status).toBe("success");
        const summary = runSummary(run);
        expect(summary).toEqual({jobs: 1, steps: 3, failed: 0, warnings: 0});
    });

    it("marks a step FAILED on ##[error] and captures the excerpt lines after it", () => {
        const log = [
            "2024-01-15T10:00:00.0000000Z ##[group]Run pytest",
            "2024-01-15T10:00:01.0000000Z collecting tests",
            "2024-01-15T10:00:02.0000000Z ##[error]test_login failed: assertion mismatch",
            "2024-01-15T10:00:02.1000000Z E   assert 401 == 200",
            "2024-01-15T10:00:02.2000000Z E   full diff omitted",
            "2024-01-15T10:00:02.3000000Z another trailing line",
            "2024-01-15T10:00:03.0000000Z ##[endgroup]",
        ].join("\n");
        const run = parseGithubActionsLog(log);
        const step = run.jobs[0]!.steps[0]!;
        expect(step.status).toBe("failed");
        expect(step.errors).toEqual(["test_login failed: assertion mismatch"]);
        // The excerpt carries the first lines AFTER the error (capped at 3).
        expect(step.excerpt).toEqual(["E   assert 401 == 200", "E   full diff omitted", "another trailing line"]);
        expect(run.jobs[0]!.status).toBe("failed");
        expect(runSummary(run).failed).toBe(1);
    });

    it("treats ##[warning] as a non-failing annotation on the step", () => {
        const log = [
            "2024-01-15T10:00:00.0000000Z ##[group]Run npm build",
            "2024-01-15T10:00:01.0000000Z ##[warning]nodejs 16 is deprecated — switch to 20",
            "2024-01-15T10:00:02.0000000Z build finished",
            "2024-01-15T10:00:02.5000000Z ##[endgroup]",
        ].join("\n");
        const run = parseGithubActionsLog(log);
        const step = run.jobs[0]!.steps[0]!;
        expect(step.status).toBe("warning");
        expect(step.warnings).toEqual(["nodejs 16 is deprecated — switch to 20"]);
        expect(run.jobs[0]!.status).toBe("warning");
        expect(runSummary(run).warnings).toBe(1);
    });

    it("splits multiple jobs on 'Set up job' groups and numbers them", () => {
        const log = [
            "2024-01-15T10:00:00.0000000Z ##[group]Set up job",
            "2024-01-15T10:00:00.5000000Z ##[endgroup]",
            "2024-01-15T10:00:01.0000000Z ##[group]Run lint",
            "2024-01-15T10:00:02.0000000Z ##[endgroup]",
            "2024-01-15T10:00:03.0000000Z ##[group]Set up job",
            "2024-01-15T10:00:03.5000000Z ##[endgroup]",
            "2024-01-15T10:00:04.0000000Z ##[group]Run test",
            "2024-01-15T10:00:05.0000000Z ##[error]boom",
            "2024-01-15T10:00:06.0000000Z ##[endgroup]",
        ].join("\n");
        const run = parseGithubActionsLog(log);
        expect(run.jobs.map((j) => j.name)).toEqual(["Job 1", "Job 2"]);
        expect(run.jobs[0]!.status).toBe("success");
        expect(run.jobs[1]!.status).toBe("failed");
        // The failing "Run test" step (index 1 — "Set up job" is 0).
        const runTest = run.jobs[1]!.steps.find((s) => s.name === "Run test")!;
        expect(runTest.errors).toEqual(["boom"]);
    });

    it("tolerates MISSING timestamps (durations null, nothing crashes)", () => {
        const log = [
            "##[group]Run build",
            "building…",
            "##[error]compiler exploded",
            "##[endgroup]",
        ].join("\n");
        const run = parseGithubActionsLog(log);
        const step = run.jobs[0]!.steps[0]!;
        expect(step.status).toBe("failed");
        expect(step.startedAt).toBeNull();
        expect(step.durationMs).toBeNull();
        expect(run.undatedLines).toBe(4);
        expect(runSummary(run).failed).toBe(1);
    });

    it("keeps orphan annotations outside any group honest", () => {
        const run = parseGithubActionsLog(
            "2024-01-15T10:00:00.0000000Z ##[error]workflow startup failed\nplain line\n"
        );
        expect(run.orphanErrors).toEqual(["workflow startup failed"]);
        // No group ever opened — no job, no steps; the orphans ARE the run.
        expect(run.jobs).toHaveLength(0);
    });

    it("flags text that is not a GitHub Actions export", () => {
        const run = parseGithubActionsLog("just some random console output\nnothing structured\n");
        expect(run.looksLikeActionsLog).toBe(false);
        expect(run.jobs).toHaveLength(0);
    });

    it("closes an unterminated final group at EOF", () => {
        const run = parseGithubActionsLog("2024-01-15T10:00:00.0000000Z ##[group]Run forever\nstill running\n");
        const step = run.jobs[0]!.steps[0]!;
        expect(step.name).toBe("Run forever");
        expect(step.lineCount).toBe(1);
    });
});

describe("formatDuration", () => {
    it("renders milliseconds, seconds and minutes humanly", () => {
        expect(formatDuration(null)).toBe("—");
        expect(formatDuration(250)).toBe("250ms");
        expect(formatDuration(1500)).toBe("1.5s");
        expect(formatDuration(125_000)).toBe("2m05s");
    });
});
