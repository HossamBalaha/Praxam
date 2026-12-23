/**
 * Unit tests for the environment doctor: the catalog shape (seven checks, unique ids, real per-platform fixes) and the result grading (all healthy, optional-only gaps and missing required tools).
 */
import {describe, expect, it} from "vitest";
import {ENV_DOCTOR_CHECKS, GradeEnvDoctorResults, type EnvDoctorResult} from "@/lib/env-doctor";

/** Build one healthy result for the given check id. */
const okFor = (id: string): EnvDoctorResult => ({id, ok: true, version: "1.0.0", error: null});

/** Build one failed result for the given check id. */
const failFor = (id: string): EnvDoctorResult => ({id, ok: false, version: null, error: "command not found"});

describe("the environment-doctor catalog", () => {
  it("defines exactly the seven checks with unique ids and real per-platform fixes", () => {
    expect(ENV_DOCTOR_CHECKS).toHaveLength(7);
    const ids = ENV_DOCTOR_CHECKS.map((check) => check.id);
    expect(new Set(ids).size).toBe(7);
    expect(ids).toEqual(["python3", "git", "node", "docker", "bun", "curl", "make"]);
    expect(ENV_DOCTOR_CHECKS.filter((check) => check.optional)).toHaveLength(4);
    expect(ENV_DOCTOR_CHECKS.filter((check) => !check.optional)).toHaveLength(3);
    expect(ENV_DOCTOR_CHECKS.find((check) => check.id === "python3")!.why).toBe("runs the Python-first pipeline, the console kernel and the toolbox converters");
    for (const check of ENV_DOCTOR_CHECKS) {
      expect(check.why.length > 0).toBe(true);
      expect(check.commandHint.length > 0).toBe(true);
      for (const platform of ["windows", "macos", "linux"] as const) {
        expect(check.fixCommands[platform].length > 0).toBe(true);
      }
    }
    expect(ENV_DOCTOR_CHECKS.find((check) => check.id === "python3")!.fixCommands.windows).toBe("winget install -e --id Python.Python.3.12");
    expect(ENV_DOCTOR_CHECKS.find((check) => check.id === "curl")!.fixCommands.windows).toContain("winget install -e --id cURL.cURL");
  });
});

describe("the environment-doctor grading", () => {
  it("scores a fully healthy environment 100", () => {
    const report = GradeEnvDoctorResults(ENV_DOCTOR_CHECKS.map((check) => okFor(check.id)));
    expect(report.score).toBe(100);
    expect(report.missingRequired).toEqual([]);
    expect(report.missingOptional).toEqual([]);
    expect(report.healthy).toHaveLength(7);
  });

  it("keeps required checks clear and lowers the score when optional tools are missing", () => {
    const results = ENV_DOCTOR_CHECKS.map((check) => (check.id === "docker" || check.id === "bun" ? failFor(check.id) : okFor(check.id)));
    const report = GradeEnvDoctorResults(results);
    expect(report.score).toBe(80);
    expect(report.score).toBeLessThan(100);
    expect(report.missingRequired).toEqual([]);
    expect(report.missingOptional.map((check) => check.id).sort()).toEqual(["bun", "docker"]);
    expect(report.healthy).toHaveLength(5);
  });

  it("lists a missing python3 in missingRequired", () => {
    const results = ENV_DOCTOR_CHECKS.map((check) => (check.id === "python3" || check.id === "curl" ? failFor(check.id) : okFor(check.id)));
    const report = GradeEnvDoctorResults(results);
    expect(report.missingRequired.map((check) => check.id)).toEqual(["python3"]);
    expect(report.missingOptional.map((check) => check.id)).toEqual(["curl"]);
    expect(report.score).toBe(70);
  });

  it("grades an empty probe list as a zero score with everything missing", () => {
    const report = GradeEnvDoctorResults([]);
    expect(report.score).toBe(0);
    expect(report.missingRequired).toHaveLength(3);
    expect(report.missingOptional).toHaveLength(4);
    expect(report.healthy).toEqual([]);
    expect(report.results).toEqual([]);
  });
});
