/**
 * Project Health Score tests — the pillar scans, scorings and the
 * blend.
 */
import {describe, expect, it} from "vitest";
import {
    countTests,
    countTodoMarkers,
    healthGrade,
    overallHealth,
    projectLineCoverage,
    scoreStaleness,
    scoreTests,
    scoreTodo,
} from "@/lib/project-health";

describe("TODO density", () => {
    it("counts markers once per line and computes per-kloc density", () => {
        const stats = countTodoMarkers([
            {path: "a.py", text: "x = 1\n# TODO fix\n# TODO and FIXME both here\ny = 2"},
            {path: "b.py", text: "z = 3\n# unrelated"},
        ]);
        expect(stats.markers).toBe(2);
        expect(stats.lines).toBe(6);
        expect(stats.top[0]!.path).toBe("a.py");
        expect(stats.perKloc).toBeCloseTo((2 / 6) * 1000, 5);
    });

    it("scores 100 with no markers, 0 at 20+ per kloc", () => {
        expect(scoreTodo(countTodoMarkers([{path: "a.py", text: "x = 1"}]))).toBe(100);
        const dense = Array.from({length: 100}, () => "# TODO debt").join("\n");
        expect(scoreTodo(countTodoMarkers([{path: "a.py", text: dense}]))).toBe(0);
    });
});

describe("test coverage pillar", () => {
    const texts = [
        {path: "main.py", text: "def f():\n    pass"},
        {path: "lib.py", text: "def g():\n    pass"},
        {path: "test_main.py", text: "def test_f():\n    assert True\n\ndef test_f2():\n    assert True"},
    ];

    it("counts test files and test functions separately from sources", () => {
        const stats = countTests(texts);
        expect(stats.testFiles).toBe(1);
        expect(stats.testFunctions).toBe(2);
        expect(stats.sourceFiles).toBe(2);
    });

    it("scores higher with a real coverage number than presence alone", () => {
        const noRun = scoreTests(countTests(texts, null));
        const fullRun = scoreTests(countTests(texts, 0.95));
        expect(fullRun).toBeGreaterThan(noRun);
        expect(fullRun).toBeLessThanOrEqual(100);
    });

    it("scores low with zero tests", () => {
        expect(scoreTests(countTests([{path: "a.py", text: "x = 1"}], null))).toBe(10);
    });

    it("computes project line coverage from a run map", () => {
        const cov = projectLineCoverage({"main.py": [1, 2]}, texts);
        // main.py has 2 lines, 2 covered → but the map covers only files
        // present in it; lib.py/test_main.py are excluded.
        expect(cov).toBeCloseTo(1, 5);
        expect(projectLineCoverage({}, texts)).toBeNull();
    });
});

describe("staleness and the blend", () => {
    it("scores staleness from the outdated ratio", () => {
        expect(scoreStaleness(0, 40)).toBe(100);
        expect(scoreStaleness(5, 40)).toBe(75);
        expect(scoreStaleness(20, 40)).toBe(0);
        expect(scoreStaleness(0, 0)).toBe(100);
    });

    it("blends pillars with weights and grades", () => {
        const score = overallHealth({todo: 100, tests: 100, staleness: 100});
        expect(score).toBe(100);
        expect(healthGrade(score)).toBe("A");
        expect(healthGrade(overallHealth({todo: 0, tests: 0, staleness: 0}))).toBe("E");
        // The weights: tests carry the most.
        const testsHeavy = overallHealth({todo: 0, tests: 100, staleness: 0});
        expect(testsHeavy).toBe(40);
    });
});
