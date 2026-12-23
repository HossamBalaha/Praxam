/**
 * coverage-predictor.ts — a PURE, static "which branches are probably
 * untested?" predictor (the engine behind POST /api/ai-coverage-predict
 * and the editor's "Predict untested branches" panel).
 *
 * Given one Python source string plus the PLAIN SOURCE STRINGS of its
 * test files, it NEVER RUNS ANYTHING: a lightweight indentation +
 * AST-lite scan maps every def/class (decorators included) to its
 * branch structure (if / elif / else / for / while / try / except /
 * match-case), the test sources are scanned for calls of — and
 * @pytest.mark.parametrize mentions of — the defined function names,
 * and each branch is scored 0–1 for "likely untested" with a reason
 * that states the STATIC evidence (never a measured fact).
 *
 * The output shape is the wire contract the route returns verbatim:
 *   { file, functions: [{ file, function, line, untestedBranches:
 *     [{ line, kind, reason }], confidence }], … }
 *
 * Scoring rules (deterministic, explainable):
 *   · a function NO test file even mentions → every one of its branch
 *     headers is predicted untested at 0.9 ("no test file references
 *     it");
 *   · a CALLED function keeps its top-level decisions (the first if /
 *     for / while directly under the def — the path every caller
 *     drives) but scores nested decisions (depth ≥ 2), elif arms,
 *     else arms, case arms and except arms as likely-untested (0.4–0.5)
 *     with arm-specific reasons;
 *   · a function referenced ONLY through a @pytest.mark.parametrize
 *     mention (never called) is treated as unreferenced with a reason
 *     that says exactly that.
 *
 * Everything here is string math — unit-tested in
 * __tests__/coverage-predictor.test.ts. Measured truth stays with the
 * run tracer (lib/branch-coverage.ts); this predictor only says what
 * is LIKELY, before anything runs.
 */

/** One predicted-untested branch header. */
export interface UntestedBranchPrediction {
    /** 1-based source line of the branch header. */
    line: number;
    /** Which branch construct the line opens. */
    kind: "if" | "elif" | "else" | "for" | "while" | "try" | "except" | "case";
    /** The static evidence sentence (why this branch is predicted untested). */
    reason: string;
}

/** One function's prediction — the wire shape the route returns. */
export interface FunctionCoveragePrediction {
    /** The file the prediction is about (echoed from the input). */
    file: string;
    /** The qualified function name ("Class.method" for methods). */
    function: string;
    /** 1-based line of the def header (decorator lines are skipped). */
    line: number;
    /** The predicted-untested branch headers, ascending by line. */
    untestedBranches: UntestedBranchPrediction[];
    /** 0–1 — how confident the predictor is that these branches are untested. */
    confidence: number;
}

/** The whole prediction over one source file. */
export interface CoveragePredictionResult {
    /** The file the prediction is about (echoed from the input). */
    file: string;
    /** One row per function that has at least one predicted-untested branch. */
    functions: FunctionCoveragePrediction[];
    /** Function names the test sources DO call directly. */
    testedFunctions: string[];
    /** Function names only mentioned via @pytest.mark.parametrize. */
    parametrizeMentions: string[];
    /** How many test file sources were analyzed. */
    testFilesSeen: number;
    /** The overall confidence band (the highest per-function confidence). */
    confidence: number;
}

/** The predictor's inputs — plain strings, nothing runs. */
export interface PredictCoverageInput {
    /** The file path/name the prediction is about (echoed into every row). */
    file: string;
    /** The Python source of the file under analysis. */
    source: string;
    /** The plain sources of the test files (the caller decides which files count). */
    tests: string[];
}

/** A branch decision while walking a function body. */
interface BranchSite {
    line: number;
    kind: UntestedBranchPrediction["kind"];
    /** 1-based nesting depth inside the function (1 = directly under the def). */
    depth: number;
}

/** A parsed function (defs only — classes just qualify the names). */
interface ParsedFunction {
    /** Qualified name ("Class.method" for methods, plain name otherwise). */
    qualName: string;
    /** 1-based line of the def keyword (decorators skipped). */
    line: number;
    /** The branch decisions found in the body. */
    branches: BranchSite[];
}

/* ── thresholds (exported for tests / future settings rows) ────────── */

/** The score at or above which a branch is reported as likely-untested. */
export const PREDICT_THRESHOLD = 0.3;
/** Confidence for a function no test file references at all. */
export const UNREFERENCED_CONFIDENCE = 0.9;
/** Confidence for arm-shaped decisions (else / except) of a called function. */
export const ARM_CONFIDENCE = 0.5;
/** Confidence for elif / case arms and nested decisions of a called function. */
export const NESTED_CONFIDENCE = 0.4;

/** Best-effort mask of comments and string literals to SPACES (line
 *  numbers and column offsets preserved) — the same state machine the
 *  code-smell detector uses, exported there as maskNonCodeForScan.
 *  Masking keeps structural keywords out of docstrings and prose. */
import {maskNonCodeForScan} from "@/lib/code-smells";

/** The `def` / `async def` header pattern on a masked line. */
const DEF_RE = /^(\s*)(?:async\s+)?def\s+([A-Za-z_]\w*)/;
/** The `class` header pattern on a masked line. */
const CLASS_RE = /^(\s*)class\s+([A-Za-z_]\w*)/;
/** The branch-header patterns on a masked line (kind → regex). */
const BRANCH_RES: Array<{kind: UntestedBranchPrediction["kind"]; re: RegExp}> = [
    {kind: "elif", re: /^\s*elif\b/},
    {kind: "if", re: /^\s*if\b/},
    {kind: "else", re: /^\s*else\b/},
    {kind: "for", re: /^\s*(?:async\s+)?for\b/},
    {kind: "while", re: /^\s*while\b/},
    {kind: "except", re: /^\s*except\b/},
    {kind: "case", re: /^\s*case\b/},
];
/** The `match` subject header — not a decision itself (its case arms are). */
const MATCH_RE = /^\s*match\b/;
/** The `if __name__ == "__main__"` guard — never a coverage concern.
 *  Only the prefix is tested: the string literal is already masked to
 *  spaces by the time this regex runs. */
const MAIN_GUARD_RE = /^\s*if\s+__name__\s*==/;

/** Leading-indent columns of a line (a tab counts as 4). */
function indentColumns(line: string): number {
    let cols = 0;
    for (let i = 0; i < line.length; i++) {
        const code = line.charCodeAt(i);
        if (code === 32) cols += 1;
        else if (code === 9) cols += 4;
        else break;
    }
    return cols;
}

/** Parse the masked source into functions with their branch structure.
 *  Decorated defs report the DEF line (the decorator rows are skipped
 *  by the header regexes and never mistaken for structure). */
function parseFunctions(maskedLines: string[]): ParsedFunction[] {
    const out: ParsedFunction[] = [];
    // The enclosing class stack (name + indent) — pops when a symbol at
    // a lower-or-equal indent closes the class.
    const classStack: Array<{name: string; indent: number}> = [];
    // The open function stack (indent + collected branches). Only ONE
    // function is usually open at a time, but nested defs are legal.
    const fnStack: Array<{indent: number; fn: ParsedFunction}> = [];
    for (let i = 0; i < maskedLines.length; i++) {
        const line = maskedLines[i];
        if (line.trim().length === 0) continue;
        const indent = indentColumns(line);
        // Close functions whose body ended (a line at indent <= the def's own).
        while (fnStack.length > 0 && indent <= fnStack[fnStack.length - 1].indent) {
            fnStack.pop();
        }
        // A def header opens a function (decorators don't match the regex).
        const dm = DEF_RE.exec(line);
        if (dm) {
            while (classStack.length > 0 && classStack[classStack.length - 1].indent >= indent) classStack.pop();
            const qualName = classStack.length > 0
                ? `${classStack.map((c) => c.name).join(".")}.${dm[2]}`
                : dm[2];
            const fn: ParsedFunction = {qualName, line: i + 1, branches: []};
            out.push(fn);
            fnStack.push({indent, fn});
            continue;
        }
        // A class header opens a class scope (its methods qualify).
        const cm = CLASS_RE.exec(line);
        if (cm) {
            while (classStack.length > 0 && classStack[classStack.length - 1].indent >= indent) classStack.pop();
            classStack.push({name: cm[2], indent});
            continue;
        }
        // The `if __name__ == "__main__":` guard never counts as a branch.
        if (MAIN_GUARD_RE.test(line)) continue;
        // A `match` header only changes depth context for its case arms.
        if (MATCH_RE.test(line)) continue;
        // Inside a function: branch headers register on the INNERMOST fn.
        if (fnStack.length > 0) {
            for (const {kind, re} of BRANCH_RES) {
                if (re.test(line)) {
                    const fnIndent = fnStack[fnStack.length - 1].indent;
                    // Depth 1 = a statement DIRECTLY in the function body
                    // (one indent step under the def); each further step
                    // nests one level deeper.
                    const depth = Math.max(1, Math.round((indent - fnIndent) / 4));
                    fnStack[fnStack.length - 1].fn.branches.push({line: i + 1, kind, depth});
                    break;
                }
            }
        }
    }
    return out;
}

/** Call-like references in a masked test source: `\bname\s*(`. */
function callsInMaskedTest(maskedTest: string): Set<string> {
    const out = new Set<string>();
    const callRe = /\b([A-Za-z_]\w*)\s*\(/g;
    for (const m of maskedTest.matchAll(callRe)) {
        out.add(m[1]);
    }
    return out;
}

/** Function names mentioned inside @pytest.mark.parametrize(...) /
 *  pytest.param(...) decorators — the parametrize-mention channel. */
function parametrizeMentionsInTest(testSource: string): Set<string> {
    const out = new Set<string>();
    const decoRe = /@(?:pytest\.mark\.)?parametrize\s*\(([^)]*)\)|pytest\.param\s*\(([^)]*)\)/g;
    for (const m of testSource.matchAll(decoRe)) {
        const inner = m[1] ?? m[2] ?? "";
        for (const idm of inner.matchAll(/\b([A-Za-z_]\w*)\b/g)) {
            out.add(idm[1]);
        }
    }
    return out;
}

/** The per-branch score + reason for a CALLED function's decision. */
function scoreCalledBranch(
    fnName: string,
    site: BranchSite
): {score: number; reason: string} {
    // Arm-shaped decisions: the paired arm only runs on the path the
    // caller did not visibly drive — statically unverifiable, so the
    // reason says exactly that.
    if (site.kind === "else") {
        return {score: ARM_CONFIDENCE, reason: `the else arm only executes when the paired condition is false — no test input for ${fnName} statically drives it`};
    }
    if (site.kind === "except") {
        return {score: ARM_CONFIDENCE, reason: `defensive except arm — no test for ${fnName} visibly raises inside the try`};
    }
    // elif / case arms: chains multiply the paths a caller must cover.
    if (site.kind === "elif") {
        return {score: NESTED_CONFIDENCE, reason: `elif arm of a chain — tests calling ${fnName} rarely parametrize every arm`};
    }
    if (site.kind === "case") {
        return {score: NESTED_CONFIDENCE, reason: `match-case arm — tests calling ${fnName} rarely parametrize every case`};
    }
    // Top-level decisions (depth 1) sit on the path every caller takes.
    if (site.depth <= 1) {
        return {score: 0.15, reason: "top-level decision — every call drives it"};
    }
    // Nested decisions (depth ≥ 2) need deliberate inputs.
    return {score: NESTED_CONFIDENCE, reason: `nested decision (depth ${site.depth}) inside ${fnName} — requires a call that drives the enclosing branch first`};
}

/** Predict which logical branches of `input.source` are likely untested,
 *  given the plain sources of its test files. Pure — nothing runs. */
export function PredictUntestedCoverage(input: PredictCoverageInput): CoveragePredictionResult {
    // Mask comments/strings in BOTH sides: structure keywords inside
    // docstrings and prose must not read as code.
    const maskedSource = maskNonCodeForScan(input.source, false);
    const functions = parseFunctions(maskedSource.split("\n"));
    const maskedTests = input.tests.map((t) => maskNonCodeForScan(t, false));
    // The direct-call channel (union across every test file).
    const called = new Set<string>();
    for (const mt of maskedTests) {
        for (const name of callsInMaskedTest(mt)) called.add(name);
    }
    // The parametrize-mention channel (raw text — the mentions live in
    // decorator argument lists, not necessarily calls).
    const parametrizeOnly = new Set<string>();
    for (const t of input.tests) {
        for (const name of parametrizeMentionsInTest(t)) {
            if (!called.has(name)) parametrizeOnly.add(name);
        }
    }
    // Per-function predictions.
    const rows: FunctionCoveragePrediction[] = [];
    const testedFunctions: string[] = [];
    for (const fn of functions) {
        // Methods are called as `obj.method(` / `self.method(` — the
        // call channel already records the bare name; the simple name
        // is what tests reference.
        const simpleName = fn.qualName.split(".").pop() ?? fn.qualName;
        const isCalled = called.has(simpleName);
        const isParametrizeOnly = !isCalled && parametrizeOnly.has(simpleName);
        if (isCalled) testedFunctions.push(fn.qualName);
        // No branches at all — nothing to predict for this function.
        if (fn.branches.length === 0) continue;
        const untested: UntestedBranchPrediction[] = [];
        if (!isCalled) {
            // Never called (at most a parametrize mention): every branch
            // header is predicted untested. The reason names the TEST
            // evidence only — "likely never executed" read as a runtime
            // claim (the function may run fine through __main__); the
            // honest statement is that no TEST drives it, so its
            // branches are presumed untested until a coverage run says
            // otherwise.
            const reason = isParametrizeOnly
                ? `referenced only through a @pytest.mark.parametrize mention — ${fn.qualName} itself is never called in the test files, so its branches are presumed untested`
                : `no test file references ${fn.qualName}( — no test drives it, so its branches are presumed untested (it may still run at runtime; only Run with coverage can measure it)`;
            for (const site of fn.branches) {
                untested.push({line: site.line, kind: site.kind, reason});
            }
            rows.push({
                file: input.file,
                function: fn.qualName,
                line: fn.line,
                untestedBranches: untested.sort((a, b) => a.line - b.line),
                confidence: UNREFERENCED_CONFIDENCE,
            });
            continue;
        }
        // Called: keep top-level decisions, predict arms + nesting.
        let maxScore = 0;
        for (const site of fn.branches) {
            const {score, reason} = scoreCalledBranch(fn.qualName, site);
            if (score >= PREDICT_THRESHOLD) {
                untested.push({line: site.line, kind: site.kind, reason});
                maxScore = Math.max(maxScore, score);
            }
        }
        if (untested.length > 0) {
            rows.push({
                file: input.file,
                function: fn.qualName,
                line: fn.line,
                untestedBranches: untested.sort((a, b) => a.line - b.line),
                confidence: maxScore,
            });
        }
    }
    // The overall band: the highest per-function confidence (0 when
    // nothing was predicted).
    const overall = rows.reduce((m, r) => Math.max(m, r.confidence), 0);
    return {
        file: input.file,
        functions: rows.sort((a, b) => a.line - b.line),
        testedFunctions,
        parametrizeMentions: [...parametrizeOnly],
        testFilesSeen: input.tests.length,
        confidence: overall,
    };
}
