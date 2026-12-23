/**
 * coverage-predictor.test.ts — unit tests for src/lib/coverage-predictor.ts
 * (the PURE static "which branches are likely untested?" engine behind
 * POST /api/ai-coverage-predict and the editor's Predict panel).
 *
 * Covered:
 *   - the no-tests case: every branch of every function is predicted at
 *     0.9 with the "no test file references" reason
 *   - a called function keeps its top-level decisions but gets its
 *     nested ifs (depth ≥ 2) predicted
 *   - elif chains: every elif arm is predicted for a called function
 *   - match-case: every case arm is predicted for a called function
 *   - else / except arms of a called function are predicted
 *   - decorated functions report the DEF line (the decorator row is
 *     never the prediction anchor)
 *   - methods qualify as Class.method; tests calling the bare method
 *     name mark the function tested
 *   - the if __name__ == "__main__" guard is never a predicted branch
 *   - structure keywords inside docstrings/comments never read as code
 *   - a @pytest.mark.parametrize mention counts as a (weak) reference
 *     with its own reason
 */
import {describe, expect, it} from "vitest";
import {
    PREDICT_THRESHOLD,
    PredictUntestedCoverage,
    type CoveragePredictionResult,
} from "@/lib/coverage-predictor";

/** The fixture under analysis: nested ifs, an elif chain, match-case,
 *  a decorated function and a main guard — one row per concern. */
const SOURCE = [
    "\"\"\"A module with every branch shape the predictor must see.\"\"\"",
    "",
    "def grade(score):",
    "    if score >= 90:",
    "        return \"A\"",
    "    elif score >= 80:",
    "        return \"B\"",
    "    else:",
    "        return \"F\"",
    "",
    "def nested(items):",
    "    if items:",
    "        for item in items:",
    "            if item > 10:",
    "                return item",
    "    return None",
    "",
    "def classify(value):",
    "    match value:",
    "        case 0:",
    "            return \"zero\"",
    "        case _:",
    "            return \"other\"",
    "",
    "import functools",
    "",
    "@functools.lru_cache(maxsize=128)",
    "def cached_double(x):",
    "    if x > 0:",
    "        return x * 2",
    "    return 0",
    "",
    "class Service:",
    "    def run(self, n):",
    "        try:",
    "            if n > 0:",
    "                return n",
    "        except ValueError:",
    "            return -1",
    "        return 0",
    "",
    "if __name__ == \"__main__\":",
    "    print(grade(95))",
].join("\n");

/** Run the predictor with the given test sources. */
function predict(tests: string[]): CoveragePredictionResult {
    return PredictUntestedCoverage({file: "service.py", source: SOURCE, tests});
}

describe("PredictUntestedCoverage — the no-tests case", () => {
    it("predicts every branch of every function at the unreferenced confidence", () => {
        const result = predict([]);
        // Every function with branches is reported.
        const names = result.functions.map((f) => f.function);
        expect(names).toEqual(expect.arrayContaining(["grade", "nested", "classify", "cached_double", "Service.run"]));
        // No test files were seen.
        expect(result.testFilesSeen).toBe(0);
        // Every row carries the unreferenced confidence + reason.
        for (const fn of result.functions) {
            expect(fn.confidence).toBe(0.9);
            for (const b of fn.untestedBranches) {
                expect(b.reason).toContain("no test file references");
            }
        }
        // Nothing is called.
        expect(result.testedFunctions).toEqual([]);
    });

    it("reports the def header lines (1-based) as each function's anchor", () => {
        const result = predict([]);
        const byName = new Map(result.functions.map((f) => [f.function, f]));
        // grade sits on line 3, nested on 11, classify on 18.
        expect(byName.get("grade")?.line).toBe(3);
        expect(byName.get("nested")?.line).toBe(11);
        expect(byName.get("classify")?.line).toBe(18);
        // The DECORATED function anchors at its def line (28), not the
        // @functools.lru_cache row (27).
        expect(byName.get("cached_double")?.line).toBe(28);
    });
});

describe("PredictUntestedCoverage — a called function", () => {
    /** A test file that calls grade + classify + cached_double + run. */
    const CALLING_TEST = [
        "from service import grade, classify, cached_double, Service",
        "",
        "def test_grade():",
        "    assert grade(95) == \"A\"",
        "",
        "def test_classify():",
        "    assert classify(0) == \"zero\"",
        "",
        "def test_cached():",
        "    assert cached_double(2) == 4",
        "",
        "def test_run():",
        "    assert Service().run(1) == 1",
    ].join("\n");

    it("keeps top-level decisions and predicts elif / else / case arms", () => {
        const result = predict([CALLING_TEST]);
        const byName = new Map(result.functions.map((f) => [f.function, f]));
        // The called functions are listed as tested.
        expect(result.testedFunctions).toEqual(expect.arrayContaining(["grade", "classify", "cached_double", "Service.run"]));
        // grade's top-level `if` (line 4, depth 1) is NOT predicted, but
        // the elif (6) and else (8) arms are.
        const grade = byName.get("grade");
        expect(grade).toBeDefined();
        expect(grade?.untestedBranches.map((b) => b.line)).toEqual([6, 8]);
        expect(grade?.untestedBranches.find((b) => b.line === 6)?.kind).toBe("elif");
        expect(grade?.untestedBranches.find((b) => b.line === 8)?.kind).toBe("else");
        // classify: both case arms predicted, the match header is not a branch.
        const classify = byName.get("classify");
        expect(classify?.untestedBranches.map((b) => b.kind)).toEqual(["case", "case"]);
        // cached_double keeps its top-level if (depth 1) — no prediction.
        expect(byName.get("cached_double")).toBeUndefined();
    });

    it("predicts NESTED ifs (depth >= 2) but not the enclosing top-level ones", () => {
        // nested() is never called by CALLING_TEST — call it here.
        const withNested = CALLING_TEST + "\n\ndef test_nested():\n    assert nested([1]) is None\n";
        const result = predict([withNested]);
        const nested = result.functions.find((f) => f.function === "nested");
        expect(nested).toBeDefined();
        const kinds = nested?.untestedBranches.map((b) => b.kind) ?? [];
        // The top-level `if items:` (depth 1) stays; the for (depth 2)
        // and the inner if (depth 3) are predicted.
        expect(kinds).toEqual(["for", "if"]);
        // The per-row confidence sits at the nested band.
        expect(nested?.confidence).toBeGreaterThanOrEqual(PREDICT_THRESHOLD);
    });

    it("predicts the except arm of a called method", () => {
        const result = predict([[
            "from service import Service",
            "",
            "def test_run_ok():",
            "    assert Service().run(1) == 1",
        ].join("\n")]);
        const run = result.functions.find((f) => f.function === "Service.run");
        expect(run).toBeDefined();
        const exceptArm = run?.untestedBranches.find((b) => b.kind === "except");
        expect(exceptArm).toBeDefined();
        expect(exceptArm?.reason).toContain("except");
    });
});

describe("PredictUntestedCoverage — structure blindness", () => {
    it("never treats the __main__ guard as a branch", () => {
        const result = predict([]);
        const lines = result.functions.flatMap((f) => f.untestedBranches.map((b) => b.line));
        // The guard sits on line 42 — never among the predicted branches.
        expect(lines).not.toContain(42);
    });

    it("ignores branch keywords inside docstrings and comments", () => {
        const src = [
            "\"\"\"",
            "def ghost(x):",
            "    if x:",
            "        pass",
            "\"\"\"",
            "# if this comment said if, it must not count either",
            "def real():",
            "    return 1",
        ].join("\n");
        const result = PredictUntestedCoverage({file: "m.py", source: src, tests: []});
        // Only `real` exists and it has no branches — nothing reported.
        expect(result.functions).toEqual([]);
    });
});

describe("PredictUntestedCoverage — the parametrize channel", () => {
    it("counts a @pytest.mark.parametrize mention as a weak reference with its own reason", () => {
        const test = [
            "import pytest",
            "from service import grade",
            "",
            "@pytest.mark.parametrize(\"score, expected\", [(95, \"A\"), (85, \"B\")])",
            "def test_grades(score, expected):",
            "    assert grade(score) == expected",
        ].join("\n");
        const result = predict([test]);
        // grade is CALLED here — it lands in testedFunctions.
        expect(result.testedFunctions).toContain("grade");
        // Now the pure-mention case: the parametrize list names
        // `classify` without ever calling it.
        const mentionOnly = [
            "import pytest",
            "from service import classify",
            "",
            "@pytest.mark.parametrize(\"fn\", [classify])",
            "def test_presence(fn):",
            "    assert fn is not None",
        ].join("\n");
        const result2 = predict([mentionOnly]);
        const classify = result2.functions.find((f) => f.function === "classify");
        expect(classify).toBeDefined();
        expect(classify?.confidence).toBe(0.9);
        for (const b of classify?.untestedBranches ?? []) {
            expect(b.reason).toContain("parametrize");
        }
        // classify is NOT in testedFunctions (never called).
        expect(result2.testedFunctions).not.toContain("classify");
    });
});
