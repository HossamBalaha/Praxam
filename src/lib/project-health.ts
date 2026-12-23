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

/* ── Dependency VULNERABILITIES (the Dependencies factor) ──────── */

/** The parsed vulnerability half of the Dependencies pillar. */
export interface VulnerabilityStats {
    /** Advisories from the Python side (pip-audit). */
    pip: number;
    /** Advisories from the JS side (npm audit). */
    npm: number;
    /** Severity-weighted advisory count (npm carries severities;
     *  each pip advisory weighs like a moderate one). */
    weighted: number;
    /** Whether a side was SKIPPED honestly (tool absent / not a JS
     *  project) — the caption says so instead of inventing zeros. */
    pipSkipped: boolean;
    npmSkipped: boolean;
}

/** Count the advisories in pip-audit's --format json output — PURE
 *  (the /api/audit route's JSON shape: {dependencies:[{vulns:[…]}]}). */
export function countPipAuditVulnerabilities(json: unknown): number {
    if (typeof json !== "object" || json === null) return 0;
    const parsed = json as {dependencies?: Array<{vulns?: unknown[]}>};
    if (!Array.isArray(parsed.dependencies)) return 0;
    let total = 0;
    for (const dep of parsed.dependencies) {
        total += Array.isArray(dep?.vulns) ? dep.vulns.length : 0;
    }
    return total;
}

/** The severity weights npm audit carries (weighted advisory count). */
const NPM_SEVERITY_WEIGHTS: Record<string, number> = {
    critical: 3,
    high: 2,
    moderate: 1,
    low: 0.5,
};
/** pip-audit's JSON carries NO severity — each advisory weighs like a
 *  moderate npm one (the documented convention of the blend). */
export const PIP_ADVISORY_WEIGHT = 1;

/** Count + weight the advisories in `npm audit --json` output — PURE
 *  (the JSON shape: {vulnerabilities: {name: {severity: "high"}}}). */
export function countNpmAuditVulnerabilities(json: unknown): {total: number; weighted: number} {
    if (typeof json !== "object" || json === null) return {total: 0, weighted: 0};
    const parsed = json as {vulnerabilities?: Record<string, {severity?: unknown}>};
    if (!parsed.vulnerabilities || typeof parsed.vulnerabilities !== "object") {
        return {total: 0, weighted: 0};
    }
    let total = 0;
    let weighted = 0;
    for (const advisory of Object.values(parsed.vulnerabilities)) {
        total += 1;
        const severity = typeof advisory?.severity === "string" ? advisory.severity.toLowerCase() : "";
        weighted += NPM_SEVERITY_WEIGHTS[severity] ?? 1;
    }
    return {total, weighted};
}

/** Score the DEPENDENCIES pillar — the documented formula:
 *
 *   dependencies = staleness(outdated, installed) − 15 × weightedAdvisories
 *
 *  staleness is the EXISTING pillar math (100 at nothing outdated, 0
 *  at half the packages); every severity-weighted advisory (critical
 *  ×3, high ×2, moderate ×1, low ×0.5 — pip advisories weigh ×1)
 *  costs 15 points, floored at 0. Zero advisories on an up-to-date
 *  environment scores 100; one critical advisory costs 45. */
export function scoreDependencies(
    outdated: number,
    installed: number,
    weightedAdvisories: number
): number {
    const staleness = scoreStaleness(outdated, installed);
    const penalty = Math.min(100, weightedAdvisories * 15);
    return Math.round(Math.max(0, staleness - penalty));
}

/* ── The overall score ──────────────────────────────────────────── */

/** The blended inputs (each pillar already 0..100). */
export interface HealthPillars {
    todo: number;
    tests: number;
    staleness: number;
    /** The OPTIONAL Dependencies pillar (staleness blended with the
     *  vulnerability penalty). Absent = the historic three-pillar
     *  blend below, so every existing caller keeps its scores. */
    dependencies?: number;
}

/** The weights (tests carry the most — they catch regressions). */
export const HEALTH_WEIGHTS = {todo: 0.3, tests: 0.4, staleness: 0.3} as const;

/** The FOUR-pillar weights used when the Dependencies pillar is
 *  present (the documented re-balancing: dependencies — especially
 *  its vulnerability half — is second only to tests). */
export const HEALTH_WEIGHTS_V2 = {todo: 0.25, tests: 0.35, staleness: 0.15, dependencies: 0.25} as const;

/** Blend the pillars into the overall score (0..100). With the
 *  optional dependencies pillar the V2 weights apply; without it the
 *  historic 30/40/30 blend is preserved exactly. */
export function overallHealth(pillars: HealthPillars): number {
    if (pillars.dependencies !== undefined) {
        return Math.round(
            pillars.todo * HEALTH_WEIGHTS_V2.todo +
                pillars.tests * HEALTH_WEIGHTS_V2.tests +
                pillars.staleness * HEALTH_WEIGHTS_V2.staleness +
                pillars.dependencies * HEALTH_WEIGHTS_V2.dependencies
        );
    }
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

/* ── License compliance (the informational fourth pillar) ───────── */

/** One scanned dependency's license (npm: the installed package's
 *  package.json license field; Python: the built-in table's value or
 *  "UNKNOWN" for requirements entries the table does not carry). */
export interface LicenseEntry {
    name: string;
    license: string;
}

/** The family-based risk assessment of one flagged dependency.
 *  INFORMATIONAL by design — never a legal verdict. */
export interface LicenseFlag {
    name: string;
    license: string;
    /** The matched license family ("AGPL" | "SSPL" | "EPL" | "MPL" |
     *  "LGPL" | "GPL" | "UNKNOWN"). */
    family: string;
    /** "high" for AGPL/SSPL/EPL/MPL (strong/network or weak copyleft
     *  the policy treats as review-first), "notice" for GPL/LGPL and
     *  unknown licenses. */
    risk: "high" | "notice";
    /** The human hint (the UNKNOWN flag carries the "verify manually"
     *  wording). */
    note?: string;
}

/** The built-in PyPI license table — the ~30 most common packages,
 *  best-effort (the project's own packaging metadata stays the source
 *  of truth; entries the table does not carry report as UNKNOWN and
 *  the flag says "verify manually"). Normalized package keys (see
 *  lookupPyPiLicense). */
export const PYPI_LICENSE_TABLE: Readonly<Record<string, string>> = {
    "numpy": "BSD-3-Clause",
    "pandas": "BSD-3-Clause",
    "scipy": "BSD-3-Clause",
    "matplotlib": "PSF-2.0",
    "requests": "Apache-2.0",
    "urllib3": "MIT",
    "certifi": "MPL-2.0",
    "idna": "BSD-3-Clause",
    "charset-normalizer": "MIT",
    "pip": "MIT",
    "setuptools": "MIT",
    "wheel": "MIT",
    "django": "BSD-3-Clause",
    "flask": "BSD-3-Clause",
    "fastapi": "MIT",
    "uvicorn": "BSD-3-Clause",
    "pydantic": "MIT",
    "sqlalchemy": "MIT",
    "psycopg2": "LGPL-2.1-or-later",
    "pillow": "MIT-CMU",
    "scikit-learn": "BSD-3-Clause",
    "torch": "BSD-3-Clause",
    "tensorflow": "Apache-2.0",
    "ipython": "BSD-3-Clause",
    "jupyter": "BSD-3-Clause",
    "notebook": "BSD-3-Clause",
    "pytest": "MIT",
    "black": "MIT",
    "beautifulsoup4": "MIT",
    "boto3": "Apache-2.0",
    "pylint": "GPL-3.0-or-later",
    "lxml": "BSD-3-Clause",
    "cryptography": "Apache-2.0 OR BSD-3-Clause",
    "pyyaml": "MIT",
    "httpx": "BSD-3-Clause",
    "python-dateutil": "Apache-2.0 OR BSD-3-Clause",
};

/** Normalize a PyPI package name for table lookup: lowercase with
 *  dashes and underscores equivalent (PyPI's own rule). */
function normalizePyPiName(name: string): string {
    return (name ?? "").trim().toLowerCase().replace(/_/g, "-");
}

/** Look one requirements entry up in the built-in PyPI table — the
 *  license string, or null when the table does not carry the package
 *  (the caller reports those as UNKNOWN). Pure. */
export function lookupPyPiLicense(name: string): string | null {
    return PYPI_LICENSE_TABLE[normalizePyPiName(name)] ?? null;
}

/** Parse a requirements.txt body into its package names — PURE.
 *  Comments, blank lines, option lines (--index-url, -r includes) and
 *  editable/VCS lines are skipped; version specifiers, environment
 *  markers and extras are stripped. Names are lowercased (the table
 *  lookup's convention). */
export function parseRequirementsEntries(text: string): string[] {
    const out: string[] = [];
    for (const rawLine of (text ?? "").split("\n")) {
        // Strip trailing comments (a " #" starts one outside quotes).
        const line = rawLine.split(" #")[0].trim();
        if (!line) continue;
        if (line.startsWith("-") || line.startsWith("#")) continue;
        // Drop the extras suffix ("package[extra1,extra2]").
        const noExtras = line.replace(/\[[^\]]*\]/g, "");
        // The name is everything before the first specifier/marker.
        const name = noExtras.split(/[<>=!~;@\s]/)[0] ?? "";
        if (!name) continue;
        out.push(name.toLowerCase());
    }
    return out;
}

/** Extract a package.json's license field — PURE, tolerant of every
 *  shape npm packages use: the modern SPDX string ("MIT"), the legacy
 *  {type: "MIT"} object, the legacy "licenses" array, and the
 *  "SEE LICENSE IN …" / "UNLICENSED" strings (returned verbatim — the
 *  risk assessment treats them as UNKNOWN). Missing/unparseable → "". */
export function extractNpmLicenseField(pkgJson: unknown): string {
    if (typeof pkgJson !== "object" || pkgJson === null) return "";
    const pkg = pkgJson as { license?: unknown; licenses?: unknown};
    if (typeof pkg.license === "string") return pkg.license.trim();
    if (typeof pkg.license === "object" && pkg.license !== null) {
        const type = (pkg.license as { type?: unknown }).type;
        if (typeof type === "string") return type.trim();
    }
    if (Array.isArray(pkg.licenses) && pkg.licenses.length > 0) {
        const first = pkg.licenses[0] as { type?: unknown } | string;
        if (typeof first === "string") return first.trim();
        if (first && typeof first === "object" && typeof first.type === "string") {
            return first.type.trim();
        }
    }
    return "";
}

/** Detect a flagged license family from its (uppercased) string.
 *  Order matters: AGPL/LGPL contain "GPL", so they must match first.
 *  Returns null for permissive or unlisted licenses (no flag). */
function licenseFamily(normalizedLicense: string): string | null {
    if (!normalizedLicense) return "UNKNOWN";
    if (normalizedLicense.includes("AGPL") || normalizedLicense.includes("AFFERO")) return "AGPL";
    if (normalizedLicense.includes("SSPL")) return "SSPL";
    if (normalizedLicense.includes("LGPL") || normalizedLicense.includes("LESSER")) return "LGPL";
    if (normalizedLicense.includes("GPL") || normalizedLicense.includes("GNU GENERAL PUBLIC")) return "GPL";
    if (/\bEPL\b/.test(normalizedLicense) || normalizedLicense.includes("ECLIPSE")) return "EPL";
    if (/\bMPL\b/.test(normalizedLicense) || normalizedLicense.includes("MOZILLA")) return "MPL";
    if (
        normalizedLicense.includes("UNKNOWN") ||
        normalizedLicense.includes("UNLICENSED") ||
        normalizedLicense.includes("SEE LICENSE") ||
        normalizedLicense.includes("CUSTOM") ||
        normalizedLicense.includes("PROPRIETARY") ||
        normalizedLicense.includes("ALL RIGHTS RESERVED")
    ) {
        return "UNKNOWN";
    }
    return null;
}

/**
 * Assess the license risk of a scanned dependency list — PURE and
 * INFORMATIONAL (never a legal verdict; the dialog states "informational
 * only, not legal advice").
 *
 * Families flagged (the documented policy):
 *   · AGPL / SSPL / EPL / MPL → risk "high" (review-first copyleft);
 *   · GPL / LGPL → risk "notice" (distribution obligations may apply);
 *   · UNKNOWN (missing, "UNLICENSED", "SEE LICENSE IN …", a
 *     requirements entry the table does not carry…) → risk "notice"
 *     with the "verify manually" hint.
 * Permissive licenses (MIT, Apache, BSD, ISC…) produce NO flag.
 * `flags` keeps the entries' order; `summary` is the one-line report.
 */
export function AssessLicenseRisk(entries: readonly LicenseEntry[]): {flags: LicenseFlag[]; summary: string} {
    const flags: LicenseFlag[] = [];
    for (const entry of entries) {
        const name = (entry?.name ?? "").trim();
        const license = (entry?.license ?? "").trim();
        if (!name) continue;
        const normalized = license.toUpperCase().replace(/\s+/g, " ");
        const family = licenseFamily(normalized);
        if (family === null) continue;
        if (family === "AGPL" || family === "SSPL" || family === "EPL" || family === "MPL") {
            flags.push({name, license: license || "UNKNOWN", family, risk: "high"});
        } else if (family === "UNKNOWN") {
            flags.push({
                name,
                license: license || "UNKNOWN",
                family,
                risk: "notice",
                note: "license unknown — verify manually",
            });
        } else {
            flags.push({name, license: license || "UNKNOWN", family, risk: "notice"});
        }
    }
    const high = flags.filter((f) => f.risk === "high");
    const notice = flags.filter((f) => f.risk === "notice");
    let summary: string;
    if (entries.length === 0) {
        summary = "No dependencies were scanned.";
    } else if (flags.length === 0) {
        summary = `No strong-copyleft or unknown licenses among ${entries.length} scanned dependencies.`;
    } else {
        const listing = flags
            .slice(0, 6)
            .map((f) => `${f.name} (${f.license}, ${f.risk})`)
            .join("; ");
        const more = flags.length > 6 ? ` +${flags.length - 6} more` : "";
        summary = `${high.length} high-risk and ${notice.length} notice-level license flags among ${entries.length} scanned dependencies: ${listing}${more}.`;
    }
    return {flags, summary};
}
