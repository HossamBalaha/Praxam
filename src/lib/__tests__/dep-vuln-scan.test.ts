/**
 * Unit tests for the offline dependency vulnerability scanner: manifest hits, clean manifests, the advisory catalog shape and the semver comparator.
 */
import {describe, expect, it} from "vitest";
import {DEPENDENCY_ADVISORIES, SatisfiesRange, ScanManifestForVulns} from "@/lib/dep-vuln-scan";

describe("the offline vulnerability scanner", () => {
  it("flags lodash 4.17.15 and moment 2.10.0 in a package.json", () => {
    const packageJsonText = JSON.stringify({
      name: "praxam-lab",
      dependencies: {lodash: "4.17.15", moment: "2.10.0", express: "4.18.2"},
      devDependencies: {minimist: "0.2.1"},
    }, null, 2);
    const hits = ScanManifestForVulns({kind: "package.json", text: packageJsonText});
    expect(hits).toHaveLength(2);
    expect(hits.map((hit) => hit.name)).toEqual(["lodash", "moment"]);
    expect(hits[0]!.ecosystem).toBe("npm");
    expect(hits[0]!.declaredVersion).toBe("4.17.15");
    expect(hits[0]!.advisory.fixedIn).toBe("4.17.21");
    expect(hits[1]!.declaredVersion).toBe("2.10.0");
    expect(hits[1]!.advisory.fixedIn).toBe("2.19.3");
  });

  it("flags Jinja2==2.10 in a requirements.txt with a case-insensitive name match", () => {
    const requirementsText = [
      "# Runtime dependencies for the converter toolbox.",
      "Jinja2==2.10",
      "MarkupSafe==2.1.3",
      "numpy==1.24.0",
      "",
      "-r base-requirements.txt",
      "-e .",
    ].join("\n");
    const hits = ScanManifestForVulns({kind: "requirements.txt", text: requirementsText});
    expect(hits).toHaveLength(1);
    expect(hits[0]!.ecosystem).toBe("pypi");
    expect(hits[0]!.name).toBe("Jinja2");
    expect(hits[0]!.declaredVersion).toBe("2.10");
    expect(hits[0]!.advisory.fixedIn).toBe("2.11.3");
  });

  it("reports zero hits for manifests that declare only fixed versions", () => {
    const cleanPackageJson = JSON.stringify({
      dependencies: {lodash: "4.17.21", express: "4.18.2"},
      devDependencies: {typescript: "5.4.5"},
    });
    expect(ScanManifestForVulns({kind: "package.json", text: cleanPackageJson})).toEqual([]);
    const cleanRequirements = ["requests==2.31.0", "pyyaml==6.0.1", "pillow==10.2.0"].join("\n");
    expect(ScanManifestForVulns({kind: "requirements.txt", text: cleanRequirements})).toEqual([]);
  });

  it("carries exactly the twelve curated advisories with the node-serialize exception", () => {
    expect(DEPENDENCY_ADVISORIES).toHaveLength(12);
    expect(DEPENDENCY_ADVISORIES.filter((advisory) => advisory.ecosystem === "npm")).toHaveLength(7);
    expect(DEPENDENCY_ADVISORIES.filter((advisory) => advisory.ecosystem === "pypi")).toHaveLength(5);
    const nodeSerialize = DEPENDENCY_ADVISORIES.find((advisory) => advisory.name === "node-serialize")!;
    expect(nodeSerialize.fixedIn).toBe("none");
    expect(nodeSerialize.severity).toBe("critical");
    for (const advisory of DEPENDENCY_ADVISORIES) {
      expect(advisory.vulnerableRange.length > 0).toBe(true);
      expect(advisory.summary.length > 0).toBe(true);
      expect(advisory.reference.startsWith("https://")).toBe(true);
    }
  });
});

describe("the semver comparator SatisfiesRange", () => {
  it("handles caret windows", () => {
    expect(SatisfiesRange("1.4.2", "^1.2.0")).toBe(true);
    expect(SatisfiesRange("2.0.0", "^1.2.0")).toBe(false);
    expect(SatisfiesRange("1.1.9", "^1.2.0")).toBe(false);
  });

  it("handles tilde windows", () => {
    expect(SatisfiesRange("1.2.3", "~1.2.0")).toBe(true);
    expect(SatisfiesRange("1.3.0", "~1.2.0")).toBe(false);
  });

  it("handles exact versions with and without the equals sign", () => {
    expect(SatisfiesRange("3.3.6", "=3.3.6")).toBe(true);
    expect(SatisfiesRange("3.3.5", "=3.3.6")).toBe(false);
    expect(SatisfiesRange("3.3.6", "3.3.6")).toBe(true);
  });

  it("handles lower-than bounds, x-ranges, ordered operators and the no-fix marker", () => {
    expect(SatisfiesRange("4.17.15", "<4.17.21")).toBe(true);
    expect(SatisfiesRange("4.17.21", "<4.17.21")).toBe(false);
    expect(SatisfiesRange("1.5.0", "1.x")).toBe(true);
    expect(SatisfiesRange("2.0.0", "1.x")).toBe(false);
    expect(SatisfiesRange("2.0.0", ">=1.9.0")).toBe(true);
    expect(SatisfiesRange("0.0.4", "<0")).toBe(true);
  });
});
