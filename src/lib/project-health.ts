/**
 * PROJECT HEALTH SCORE — the one-glance card's engine (pure scoring,
 * unit-tested): TODO density, test coverage and dependency staleness
 * computed from data the IDE already has, blended into one score.
 *
 *   • TODO density — TODO/FIXME/XXX/HACK markers per 1000 source
 *     lines across the project (0 is perfect; ≥20 per kloc is a
 *     maintenance debt red flag).
 *   • Test coverage — two honest layers: TEST PRESENCE (test files /
 *     source files, plus the count of test functions) blended with
 *     LINE COVERAGE from the latest coverage run when one exists (a
 *     project without any run yet scores on presence alone).
 *   • Dependency staleness — outdated packages / installed packages
 *     of the selected environment (0 outdated is perfect).
 *
 * The overall score weights the pillars (tests 40%, TODO 30%,
 * staleness 30%) and maps to a letter grade. Everything is local and
 * on-demand — no telemetry, no network beyond the app's own APIs.
 */

/* ── TODO density ───────────────────────────────────────────────── */

/** The marker words that count as maintenance debt. */
const TODO_WORDS: readonly string[] = ["TODO", "FIXME", "XXX", "HACK"];

/** One file's scan input. */
import {parseCoverageValue} from "@/lib/branch-coverage";

export interface HealthFileText {
    path: string;
    text: string;
}

/** The TODO scan result. */
export interface TodoStats {
    files: number;
    lines: number;
    markers: number;
    /** Markers per 1000 lines (0 when no lines). */
    perKloc: number;
    /** The files carrying the most markers (top 5). */
    top: Array<{path: string; count: number}>;
}

/** Scan project texts for maintenance markers. */
export function countTodoMarkers(texts: HealthFileText[]): TodoStats {
    let lines = 0;
    const perFile: Array<{path: string; count: number}> = [];
    for (const f of texts) {
        const fileLines = f.text.length === 0 ? 0 : f.text.split("\n").length;
        lines += fileLines;
        let count = 0;
        for (const line of f.text.split("\n")) {
            const upper = line.toUpperCase();
            for (const word of TODO_WORDS) {
                if (upper.includes(word)) {
                    count += 1;
                    break; // one marker per line at most
                }
            }
        }
        if (count > 0) perFile.push({path: f.path, count});
    }
    const markers = perFile.reduce((m, x) => m + x.count, 0);
    return {
        files: texts.length,
        lines,
        markers,
        perKloc: lines > 0 ? (markers / lines) * 1000 : 0,
        top: perFile.sort((a, b) => b.count - a.count).slice(0, 5),
    };
}

/** Score the TODO pillar: 100 at 0 markers/kloc, 0 at 20+. */
export function scoreTodo(stats: TodoStats): number {
    if (stats.markers === 0) return 100;
    return Math.round(Math.max(0, 100 - (stats.perKloc / 20) * 100));
}

/* ── Test coverage ──────────────────────────────────────────────── */

/** The test scan result. */
export interface TestStats {
    /** test_*.py / *_test.py files found. */
    testFiles: number;
    /** `def test_*` functions across those files. */
    testFunctions: number;
    /** Python source files that are NOT test files. */
    sourceFiles: number;
    /** Line coverage of the latest coverage run, or null when none
     *  exists yet (0..1). */
    lineCoverage: number | null;
}

/** Scan project texts for test files + test functions. */
export function countTests(texts: HealthFileText[], lineCoverage: number | null = null): TestStats {
    let testFiles = 0;
    let testFunctions = 0;
    let sourceFiles = 0;
    for (const f of texts) {
        const isPython = /\.pyw?$/i.test(f.path);
        const isTest = /(^|\/)(test_[^/]*|[^/]*_test)\.pyw?$/i.test(f.path);
        if (isTest) {
            testFiles += 1;
            testFunctions += (f.text.match(/\bdef\s+test_\w+/g) ?? []).length;
            continue;
        }
        if (isPython) sourceFiles += 1;
    }
    return {testFiles, testFunctions, sourceFiles, lineCoverage};
}

/** Score the test pillar: test presence (files with tests / source
 *  files, capped at 1) blended with line coverage when a run exists
 *  (a project that never ran coverage scores on presence alone). */
export function scoreTests(stats: TestStats): number {
    const presence = stats.sourceFiles === 0 ? 1 : Math.min(1, stats.testFiles / Math.max(1, stats.sourceFiles));
    if (stats.lineCoverage == null) {
        // No coverage run yet: presence alone, with a floor for having
        // at least one test file at all.
        return Math.round(100 * (stats.testFiles > 0 ? 0.35 + 0.65 * presence : 0.1));
    }
    // With a real coverage number: 30% presence weight + 70% coverage.
    return Math.round(100 * (0.3 * presence + 0.7 * Math.max(0, Math.min(1, stats.lineCoverage))));
}

/** Compute project-level line coverage from a run's CoverageMap
 *  (file → covered lines) against the files' total line counts.
 *  Null when the map is empty. Approximate by design — covered /
 *  total lines (executable-line truth needs the tracer's own
 *  denominator, which is not retained). */
export function projectLineCoverage(
    // The run's CoverageMap (output-panel's shape) — legacy line arrays
    // and {lines, arcs} entries both normalize through lib/branch-coverage.
    coverage: Record<string, unknown>,
    texts: HealthFileText[]
): number | null {
    const covered = new Map<string, number>();
    for (const [path, raw] of Object.entries(coverage)) {
        covered.set(path, parseCoverageValue(raw).lines.length);
    }
    let coveredLines = 0;
    let totalLines = 0;
    for (const f of texts) {
        const hit = covered.get(f.path);
        if (hit == null) continue;
        coveredLines += hit;
        totalLines += f.text.split("\n").length;
    }
    if (totalLines === 0) return null;
    return coveredLines / totalLines;
}

/* ── Dependency staleness ───────────────────────────────────────── */

/** Score the staleness pillar: 100 when nothing is outdated, 0 when
 *  half the packages are. */
export function scoreStaleness(outdated: number, installed: number): number {
    if (installed <= 0) return 100; // nothing installed — not a debt
    const ratio = outdated / installed;
    return Math.round(Math.max(0, 100 - (ratio / 0.5) * 100));
}

/* ── The overall score ──────────────────────────────────────────── */

/** The blended inputs (each pillar already 0..100). */
export interface HealthPillars {
    todo: number;
    tests: number;
    staleness: number;
}

/** The weights (tests carry the most — they catch regressions). */
export const HEALTH_WEIGHTS = {todo: 0.3, tests: 0.4, staleness: 0.3} as const;

/** Blend the pillars into the overall score (0..100). */
export function overallHealth(pillars: HealthPillars): number {
    return Math.round(
        pillars.todo * HEALTH_WEIGHTS.todo +
            pillars.tests * HEALTH_WEIGHTS.tests +
            pillars.staleness * HEALTH_WEIGHTS.staleness
    );
}

/** The letter grade of an overall score. */
export function healthGrade(score: number): string {
    if (score >= 90) return "A";
    if (score >= 75) return "B";
    if (score >= 60) return "C";
    if (score >= 40) return "D";
    return "E";
}

/** The color class of a pillar meter by score. */
export function healthTone(score: number): string {
    if (score >= 75) return "text-emerald-600 dark:text-emerald-400";
    if (score >= 50) return "text-amber-600 dark:text-amber-400";
    return "text-rose-600 dark:text-rose-400";
}

/** The meter fill class of a pillar by score. */
export function healthBarTone(score: number): string {
    if (score >= 75) return "bg-emerald-500/80";
    if (score >= 50) return "bg-amber-500/80";
    return "bg-rose-500/80";
}
