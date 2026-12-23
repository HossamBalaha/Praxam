/**
 * license-compliance.test.ts — the Project Health LICENSE pillar's pure
 * halves (lib/project-health.ts):
 *
 *  1. THE PYPI TABLE — the built-in lookup normalizes case/dashes vs
 *     underscores, and entries the table does not carry return null
 *     (the caller reports those as UNKNOWN).
 *  2. requirements parsing — names only: version specifiers, markers,
 *     extras, comments and option lines are stripped; blanks dropped.
 *  3. the npm license field — every shape packages use: the SPDX
 *     string, the legacy {type} object, the legacy "licenses" array,
 *     and the "SEE LICENSE IN …" / "UNLICENSED" strings pass through
 *     verbatim (the risk assessment treats them as UNKNOWN).
 *  4. AssessLicenseRisk — the documented, INFORMATIONAL policy:
 *     AGPL/SSPL/EPL/MPL flag "high"; GPL/LGPL flag "notice"; UNKNOWN
 *     flags "notice" with the verify-manually hint; permissive
 *     licenses produce NO flag; the summary line reports the counts.
 */
import {describe, expect, it} from "vitest";
import {
    AssessLicenseRisk,
    extractNpmLicenseField,
    lookupPyPiLicense,
    parseRequirementsEntries,
    PYPI_LICENSE_TABLE,
} from "@/lib/project-health";

describe("the built-in PyPI license table", () => {
    it("carries the ~30 most common packages with license strings", () => {
        expect(Object.keys(PYPI_LICENSE_TABLE).length).toBeGreaterThanOrEqual(30);
        expect(PYPI_LICENSE_TABLE["numpy"]).toBe("BSD-3-Clause");
        expect(PYPI_LICENSE_TABLE["requests"]).toBe("Apache-2.0");
        expect(PYPI_LICENSE_TABLE["pylint"]).toBe("GPL-3.0-or-later");
        expect(PYPI_LICENSE_TABLE["certifi"]).toBe("MPL-2.0");
    });

    it("normalizes case and dash/underscore equivalence (PyPI's own rule)", () => {
        expect(lookupPyPiLicense("NumPy")).toBe("BSD-3-Clause");
        expect(lookupPyPiLicense("python_dateutil")).toBe("Apache-2.0 OR BSD-3-Clause");
        expect(lookupPyPiLicense("  beautifulsoup4 ")).toBe("MIT");
    });

    it("returns null for packages the table does not carry", () => {
        expect(lookupPyPiLicense("some-internal-package")).toBeNull();
        expect(lookupPyPiLicense("")).toBeNull();
    });
});

describe("parseRequirementsEntries", () => {
    it("extracts plain names with version specifiers, markers and extras stripped", () => {
        const text = [
            "# core dependencies",
            "numpy>=1.24",
            "pandas==2.0.0",
            "requests>=2.28,<3",
            "black[colors]==23.7.0 ; python_version > '3.8'",
            "scipy~=1.11",
            "django>=4.2 ; sys_platform != 'win32'",
            "",
            "  flask  ",
        ].join("\n");
        expect(parseRequirementsEntries(text)).toEqual([
            "numpy", "pandas", "requests", "black", "scipy", "django", "flask",
        ]);
    });

    it("skips option and include lines", () => {
        const text = [
            "--index-url https://example.com/simple",
            "-r other-requirements.txt",
            "-e .",
            "pytest",
        ].join("\n");
        expect(parseRequirementsEntries(text)).toEqual(["pytest"]);
    });
});

describe("extractNpmLicenseField", () => {
    it("reads the modern SPDX string", () => {
        expect(extractNpmLicenseField({name: "a", license: "MIT"})).toBe("MIT");
    });

    it("reads the legacy object and the legacy licenses array", () => {
        expect(extractNpmLicenseField({license: {type: "Apache-2.0"}})).toBe("Apache-2.0");
        expect(extractNpmLicenseField({licenses: [{type: "MIT"}, {type: "Apache-2.0"}]})).toBe("MIT");
        expect(extractNpmLicenseField({licenses: ["BSD-3-Clause"]})).toBe("BSD-3-Clause");
    });

    it("passes the unknown-ish tokens through verbatim and returns \"\" for junk", () => {
        expect(extractNpmLicenseField({license: "UNLICENSED"})).toBe("UNLICENSED");
        expect(extractNpmLicenseField({license: "SEE LICENSE IN LICENSE"})).toBe("SEE LICENSE IN LICENSE");
        expect(extractNpmLicenseField({name: "b"})).toBe("");
        expect(extractNpmLicenseField(null)).toBe("");
    });
});

describe("AssessLicenseRisk — the informational policy", () => {
    it("flags AGPL/SSPL/EPL/MPL as high", () => {
        const {flags} = AssessLicenseRisk([
            {name: "pkg-a", license: "AGPL-3.0-only"},
            {name: "pkg-b", license: "SSPL-1.0"},
            {name: "pkg-c", license: "EPL-2.0"},
            {name: "pkg-d", license: "MPL-2.0"},
        ]);
        expect(flags).toHaveLength(4);
        expect(flags.every((f) => f.risk === "high")).toBe(true);
        expect(flags.map((f) => f.family)).toEqual(["AGPL", "SSPL", "EPL", "MPL"]);
    });

    it("flags GPL/LGPL as notice (and does not misread AGPL/LGPL as plain GPL)", () => {
        const {flags} = AssessLicenseRisk([
            {name: "pkg-g", license: "GPL-3.0-or-later"},
            {name: "pkg-l", license: "LGPL-2.1-only"},
        ]);
        expect(flags).toHaveLength(2);
        expect(flags.every((f) => f.risk === "notice")).toBe(true);
        expect(flags.map((f) => f.family)).toEqual(["GPL", "LGPL"]);
        const agpl = AssessLicenseRisk([{name: "x", license: "GNU Affero General Public License v3"}]);
        expect(agpl.flags[0].family).toBe("AGPL");
        expect(agpl.flags[0].risk).toBe("high");
    });

    it("flags UNKNOWN as notice with the verify-manually hint", () => {
        const {flags} = AssessLicenseRisk([
            {name: "missing", license: ""},
            {name: "unlicensed", license: "UNLICENSED"},
            {name: "see-file", license: "SEE LICENSE IN LICENSE"},
            {name: "table-miss", license: "UNKNOWN"},
        ]);
        expect(flags).toHaveLength(4);
        expect(flags.every((f) => f.risk === "notice" && f.family === "UNKNOWN")).toBe(true);
        expect(flags.every((f) => f.note === "license unknown — verify manually")).toBe(true);
        // A missing license string reports as UNKNOWN in the flag.
        expect(flags[0].license).toBe("UNKNOWN");
    });

    it("produces NO flag for permissive licenses", () => {
        const {flags, summary} = AssessLicenseRisk([
            {name: "mit-pkg", license: "MIT"},
            {name: "apache-pkg", license: "Apache-2.0"},
            {name: "bsd-pkg", license: "BSD-3-Clause"},
            {name: "psf-pkg", license: "PSF-2.0"},
            {name: "dual-pkg", license: "Apache-2.0 OR BSD-3-Clause"},
        ]);
        expect(flags).toEqual([]);
        expect(summary).toContain("No strong-copyleft or unknown licenses among 5 scanned dependencies.");
    });

    it("keeps the entries' order and reports the counts in the summary", () => {
        const entries = [
            {name: "clean-one", license: "MIT"},
            {name: "high-one", license: "AGPL-3.0"},
            {name: "notice-one", license: "GPL-2.0-only"},
            {name: "unknown-one", license: "UNKNOWN"},
            {name: "clean-two", license: "ISC"},
        ];
        const {flags, summary} = AssessLicenseRisk(entries);
        expect(flags.map((f) => f.name)).toEqual(["high-one", "notice-one", "unknown-one"]);
        expect(summary).toContain("1 high-risk and 2 notice-level license flags among 5 scanned dependencies");
        expect(summary).toContain("high-one (AGPL-3.0, high)");
        expect(summary).toContain("unknown-one (UNKNOWN, notice)");
    });

    it("says so when nothing was scanned", () => {
        expect(AssessLicenseRisk([])).toEqual({flags: [], summary: "No dependencies were scanned."});
    });
});
