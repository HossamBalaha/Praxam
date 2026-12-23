/**
 * project-health-deps.test.ts — the DEPENDENCIES health factor
 * (lib/project-health.ts): the pip-audit and npm audit JSON counters
 * (fixture payloads from both tools), the documented scoring formula,
 * and the four-pillar blend (with the three-pillar blend preserved
 * for callers that never scanned dependencies).
 */
import {describe, expect, it} from "vitest";
import {
    countNpmAuditVulnerabilities,
    countPipAuditVulnerabilities,
    PIP_ADVISORY_WEIGHT,
    scoreDependencies,
    scoreStaleness,
    overallHealth,
    HEALTH_WEIGHTS_V2,
} from "@/lib/project-health";

/** A realistic pip-audit --format json fixture. */
const PIP_AUDIT_JSON = {
    dependencies: [
        {name: "requests", version: "2.25.0", vulns: [{id: "GHSA-1"}, {id: "PYSEC-2"}]},
        {name: "urllib3", version: "1.25.0", vulns: [{id: "GHSA-3"}]},
        {name: "flask", version: "3.0.0", vulns: []},
    ],
};

/** A realistic npm audit --json fixture. */
const NPM_AUDIT_JSON = {
    auditReportVersion: 2,
    vulnerabilities: {
        lodash: {severity: "high"},
        chalk: {severity: "low"},
        "some-critical-thing": {severity: "critical"},
        unnamed: {},
    },
    metadata: {totalDependencies: 312},
};

describe("the audit JSON counters", () => {
    it("counts pip-audit advisories across dependencies (fixture JSON)", () => {
        expect(countPipAuditVulnerabilities(PIP_AUDIT_JSON)).toBe(3);
        expect(countPipAuditVulnerabilities({dependencies: []})).toBe(0);
        expect(countPipAuditVulnerabilities({})).toBe(0);
        expect(countPipAuditVulnerabilities(null)).toBe(0);
        expect(countPipAuditVulnerabilities("junk")).toBe(0);
    });

    it("counts AND severity-weights npm audit advisories (fixture JSON)", () => {
        // high ×2 + low ×0.5 + critical ×3 + unknown (defaults ×1).
        expect(countNpmAuditVulnerabilities(NPM_AUDIT_JSON)).toEqual({total: 4, weighted: 6.5});
        expect(countNpmAuditVulnerabilities({vulnerabilities: {}})).toEqual({total: 0, weighted: 0});
        expect(countNpmAuditVulnerabilities({error: {code: "ENOTFOUND"}})).toEqual({total: 0, weighted: 0});
        expect(countNpmAuditVulnerabilities(null)).toEqual({total: 0, weighted: 0});
    });
});

describe("scoreDependencies — the documented formula", () => {
    it("equals the staleness score at zero advisories", () => {
        expect(scoreDependencies(0, 40, 0)).toBe(scoreStaleness(0, 40));
        expect(scoreDependencies(0, 40, 0)).toBe(100);
    });

    it("subtracts 15 points per weighted advisory, floored at 0", () => {
        // 5/40 outdated = staleness 75; one moderate pip advisory (×1).
        expect(scoreDependencies(5, 40, 1)).toBe(60);
        // One critical npm advisory (×3) costs 45.
        expect(scoreDependencies(0, 40, 3)).toBe(55);
        // Enough advisories floor at 0.
        expect(scoreDependencies(5, 40, 20)).toBe(0);
    });

    it("uses the ×1 pip convention (PIP_ADVISORY_WEIGHT)", () => {
        expect(PIP_ADVISORY_WEIGHT).toBe(1);
        // Two pip advisories weigh 2 — the same as one high npm one.
        expect(scoreDependencies(0, 40, 2)).toBe(70);
    });
});

describe("the blend with the Dependencies pillar", () => {
    it("re-weights when dependencies is present", () => {
        const v2 = overallHealth({todo: 100, tests: 100, staleness: 100, dependencies: 100});
        expect(v2).toBe(100);
        const zero = overallHealth({todo: 0, tests: 0, staleness: 0, dependencies: 0});
        expect(zero).toBe(0);
        // Tests still carry the most weight in the V2 table.
        expect(overallHealth({todo: 0, tests: 100, staleness: 0, dependencies: 0})).toBe(35);
        // Dependencies second.
        expect(overallHealth({todo: 0, tests: 0, staleness: 0, dependencies: 100})).toBe(25);
        // The V2 weights sum to 1.
        const total = Object.values(HEALTH_WEIGHTS_V2).reduce((a, b) => a + b, 0);
        expect(total).toBeCloseTo(1, 10);
    });

    it("preserves the historic three-pillar blend when dependencies is absent", () => {
        expect(overallHealth({todo: 100, tests: 100, staleness: 100})).toBe(100);
        expect(overallHealth({todo: 0, tests: 100, staleness: 0})).toBe(40);
    });

    it("a vulnerable environment drags the whole score (end-to-end fixture blend)", () => {
        // Clean-ish project: todo 90, tests 80, staleness 75 (5/40
        // outdated) — but 2 pip + a critical npm advisory (weight 5).
        const dependencies = scoreDependencies(5, 40, 5);
        expect(dependencies).toBe(0);
        const overall = overallHealth({todo: 90, tests: 80, staleness: 75, dependencies});
        // 22.5 (todo) + 28 (tests) + 11.25 (staleness) + 0 (deps) = 61.75 → 62.
        expect(overall).toBe(62);
        // The same project with the advisories patched scores much better.
        const patched = overallHealth({todo: 90, tests: 80, staleness: 75, dependencies: 75});
        expect(patched).toBeGreaterThan(overall);
    });
});
