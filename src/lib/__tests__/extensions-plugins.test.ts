/**
 * extensions-registry plugin validation tests — every branch of
 * validatePluginManifest (the gatekeeper of the installed-plugin flow),
 * the detailed verify-before-install report, the example gallery
 * manifests, and the pure parts of the test-mode API. Nothing may be
 * stored or executed before the pure rules accept it. jsdom worker
 * behavior stays untested — only the pure decision paths run here.
 */
import {describe, expect, it} from "vitest";
import {
    beginPluginTest,
    endPluginTest,
    EXAMPLE_PLUGINS,
    getExtensionState,
    validatePluginManifest,
    verifyPluginManifestDetailed,
} from "../extensions-registry";

/** A minimal VALID manifest stand-in. */
function validManifest(): Record<string, unknown> {
    return {
        id: "my-plugin",
        name: "My Plugin",
        description: "Does something small.",
        permissions: ["statusbar"],
        contributions: {
            statusBar: [{id: "x", text: "hi", tooltip: "says hi"}],
        },
        code: 'praxam.registerStatusBar("x", "hi");',
    };
}

describe("validatePluginManifest", () => {
    it("accepts a minimal valid manifest and returns it", () => {
        const verdict = validatePluginManifest(validManifest());
        expect(verdict.ok).toBe(true);
        if (verdict.ok) {
            expect(verdict.manifest.id).toBe("my-plugin");
            expect(verdict.manifest.permissions).toEqual(["statusbar"]);
        }
    });

    it("rejects non-objects, arrays and nulls outright", () => {
        for (const bad of [null, undefined, 42, "plugin", [], () => null]) {
            expect(validatePluginManifest(bad).ok).toBe(false);
        }
    });

    it("rejects a malformed id", () => {
        for (const id of ["", "x", "has space", "a".repeat(65), "no/slashes"]) {
            const m = validManifest();
            m.id = id;
            expect(validatePluginManifest(m).ok).toBe(false);
        }
    });

    it("rejects a built-in extension's id", () => {
        // The builtins own their ids — an installed plugin may not shadow one.
        for (const builtin of ["word-count", "hello-praxam", "snippet-pack-basics"]) {
            const m = validManifest();
            m.id = builtin;
            const verdict = validatePluginManifest(m);
            expect(verdict.ok).toBe(false);
            if (!verdict.ok) expect(verdict.error).toContain(builtin);
        }
    });

    it("rejects empty/oversized names, descriptions and authors", () => {
        const long = "x".repeat(401);
        const nameBad = validManifest();
        nameBad.name = "  ";
        expect(validatePluginManifest(nameBad).ok).toBe(false);
        const descBad = validManifest();
        descBad.description = long;
        expect(validatePluginManifest(descBad).ok).toBe(false);
        const authorBad = validManifest();
        authorBad.author = long;
        expect(validatePluginManifest(authorBad).ok).toBe(false);
    });

    it("rejects unknown or non-string permissions", () => {
        const permMissing = validManifest();
        delete permMissing.permissions;
        expect(validatePluginManifest(permMissing).ok).toBe(false);
        const permUnknown = validManifest();
        permUnknown.permissions = ["statusbar", "root-access"];
        expect(validatePluginManifest(permUnknown).ok).toBe(false);
        const permWrongType = validManifest();
        permWrongType.permissions = ["statusbar", 42];
        expect(validatePluginManifest(permWrongType).ok).toBe(false);
    });

    it("rejects empty or oversized code", () => {
        const emptyCode = validManifest();
        emptyCode.code = "   ";
        expect(validatePluginManifest(emptyCode).ok).toBe(false);
        const hugeCode = validManifest();
        hugeCode.code = "x".repeat(128 * 1024 + 1);
        expect(validatePluginManifest(hugeCode).ok).toBe(false);
    });

    it("rejects malformed contributions and plugin theme contributions", () => {
        const listNotArray = validManifest();
        listNotArray.contributions = {commands: "not-an-array"};
        expect(validatePluginManifest(listNotArray).ok).toBe(false);
        const entryNotObject = validManifest();
        entryNotObject.contributions = {statusBar: ["not-an-object"]};
        expect(validatePluginManifest(entryNotObject).ok).toBe(false);
        // Themes are declared-only — installed plugins may not ship them.
        const themes = validManifest();
        themes.contributions = {themes: [{id: "t", label: "T"}]};
        expect(validatePluginManifest(themes).ok).toBe(false);
    });

    it("accepts an omitted author and omitted contributions", () => {
        const lean = validManifest();
        delete lean.author;
        delete lean.contributions;
        const verdict = validatePluginManifest(lean);
        expect(verdict.ok).toBe(true);
        if (verdict.ok) {
            expect(verdict.manifest.contributions).toEqual({});
        }
    });
});

describe("verifyPluginManifestDetailed", () => {
    it("returns ok with every check passing for a valid manifest", () => {
        const report = verifyPluginManifestDetailed(validManifest());
        expect(report.ok).toBe(true);
        expect(report.checks.length).toBeGreaterThan(5);
        for (const check of report.checks) {
            expect(check.ok).toBe(true);
        }
    });

    it("flags a malformed id on the id check", () => {
        const m = validManifest();
        m.id = "has space";
        const report = verifyPluginManifestDetailed(m);
        expect(report.ok).toBe(false);
        expect(report.checks.find((check) => check.id === "id")?.ok).toBe(false);
    });

    it("flags an unknown permission on the permissions check", () => {
        const m = validManifest();
        m.permissions = ["statusbar", "root-access"];
        const report = verifyPluginManifestDetailed(m);
        expect(report.ok).toBe(false);
        const permCheck = report.checks.find((check) => check.id === "permissions");
        expect(permCheck?.ok).toBe(false);
        expect(permCheck?.detail).toContain("root-access");
    });

    it("flags oversized code on the code check", () => {
        const m = validManifest();
        m.code = "x".repeat(128 * 1024 + 1);
        const report = verifyPluginManifestDetailed(m);
        expect(report.ok).toBe(false);
        expect(report.checks.find((check) => check.id === "code")?.ok).toBe(false);
    });

    it("flags malformed contributions on the contributions check", () => {
        const m = validManifest();
        m.contributions = {commands: "not-an-array"};
        const report = verifyPluginManifestDetailed(m);
        expect(report.ok).toBe(false);
        expect(report.checks.find((check) => check.id === "contributions")?.ok).toBe(false);
    });

    it("flags an id collision with a built-in extension", () => {
        const m = validManifest();
        m.id = "word-count";
        const report = verifyPluginManifestDetailed(m);
        expect(report.ok).toBe(false);
        const collision = report.checks.find((check) => check.id === "id-collision");
        expect(collision?.ok).toBe(false);
        expect(collision?.detail).toContain("word-count");
    });

    it("flags an id collision with an example plugin", () => {
        const m = validManifest();
        m.id = EXAMPLE_PLUGINS[0]!.id;
        const report = verifyPluginManifestDetailed(m);
        expect(report.ok).toBe(false);
        const collision = report.checks.find((check) => check.id === "id-collision");
        expect(collision?.ok).toBe(false);
        expect(collision?.detail).toContain(EXAMPLE_PLUGINS[0]!.id);
    });

    it("stops at the shape check for non-objects", () => {
        for (const bad of [null, 42, "plugin", []]) {
            const report = verifyPluginManifestDetailed(bad);
            expect(report.ok).toBe(false);
            expect(report.checks.find((check) => check.id === "shape")?.ok).toBe(false);
        }
    });
});

describe("EXAMPLE_PLUGINS", () => {
    it("ships twelve manifests with unique kebab-case ids", () => {
        expect(EXAMPLE_PLUGINS.length).toBe(12);
        const ids = EXAMPLE_PLUGINS.map((plugin) => plugin.id);
        expect(new Set(ids).size).toBe(12);
        for (const id of ids) {
            expect(id).toMatch(/^[a-z0-9][a-z0-9._-]*$/);
        }
    });

    it("has every entry pass validatePluginManifest", () => {
        for (const plugin of EXAMPLE_PLUGINS) {
            const verdict = validatePluginManifest(plugin);
            expect(verdict.ok, `example "${plugin.id}" must validate`).toBe(true);
        }
    });

    it("declares only the six known permissions", () => {
        const known = new Set([
            "commands",
            "statusbar",
            "notify",
            "clipboard",
            "editor.insertText",
            "storage",
        ]);
        for (const plugin of EXAMPLE_PLUGINS) {
            for (const permission of plugin.permissions) {
                expect(known.has(permission), `${plugin.id}: ${permission}`).toBe(true);
            }
        }
    });

    it("flags exactly four examples as defaultEnabled", () => {
        expect(EXAMPLE_PLUGINS.filter((plugin) => plugin.defaultEnabled === true).length).toBe(4);
    });
});

describe("beginPluginTest (pure parts)", () => {
    it("rejects an invalid manifest without starting anything", async () => {
        const m = validManifest();
        m.id = "x"; // One char — invalid id.
        const result = await beginPluginTest(m);
        expect(result.ok).toBe(false);
        if (!result.ok) {
            expect(result.error).toContain("id");
        }
        expect(getExtensionState().testActive).toBeNull();
        expect(getExtensionState().testLog).toEqual([]);
    });

    it("rejects an id that is not running", async () => {
        const result = await beginPluginTest("word-count");
        expect(result.ok).toBe(false);
        expect(getExtensionState().testActive).toBeNull();
    });

    it("endPluginTest is a safe no-op when idle", () => {
        expect(() => endPluginTest()).not.toThrow();
        expect(getExtensionState().testActive).toBeNull();
        expect(getExtensionState().testLog).toEqual([]);
    });
});
