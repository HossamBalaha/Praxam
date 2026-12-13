import {describe, expect, it} from "vitest";
import {DEFAULT_SETTINGS} from "@/lib/settings";
import {sanitizeSettingsBlob} from "@/lib/settings-schema";

/**
 * settings-schema tests — the zod shape-hygiene layer: unknown keys
 * dropped, wrong-typed values replaced by defaults, valid values passed
 * through untouched. THE DEFECT CLASS: "a stale settings key survived
 * every load and re-persisted forever; a wrong-typed value crashed a
 * consumer far from its cause".
 */

describe("sanitizeSettingsBlob", () => {
    it("returns an empty object for non-object inputs", () => {
        expect(sanitizeSettingsBlob(null)).toEqual({});
        expect(sanitizeSettingsBlob(undefined)).toEqual({});
        expect(sanitizeSettingsBlob("settings")).toEqual({});
        expect(sanitizeSettingsBlob([])).toEqual({});
        expect(sanitizeSettingsBlob(42)).toEqual({});
    });

    it("drops unknown (stale) keys", () => {
        const out = sanitizeSettingsBlob({
            someRemovedFeature: true,
            anotherOldKey: "x",
            codeFontSize: 14,
        });
        expect("someRemovedFeature" in out).toBe(false);
        expect("anotherOldKey" in out).toBe(false);
        expect(out.codeFontSize).toBe(14);
    });

    it("keeps valid values of every primitive type untouched", () => {
        const out = sanitizeSettingsBlob({
            showLineNumbers: false,
            codeFontSize: 17,
            pythonInterpreter: "/usr/local/bin/python3.12",
            runTimeoutSeconds: 90,
        });
        expect(out.showLineNumbers).toBe(false);
        expect(out.codeFontSize).toBe(17);
        expect(out.pythonInterpreter).toBe("/usr/local/bin/python3.12");
        expect(out.runTimeoutSeconds).toBe(90);
    });

    it("replaces wrong-typed values with the DEFAULTS (never throws)", () => {
        const out = sanitizeSettingsBlob({
            codeFontSize: "eighteen" as unknown as number,
            showLineNumbers: "yes" as unknown as boolean,
            runTimeoutSeconds: NaN as unknown as number,
        });
        expect(out.codeFontSize).toBe(DEFAULT_SETTINGS.codeFontSize);
        expect(out.showLineNumbers).toBe(DEFAULT_SETTINGS.showLineNumbers);
        expect(out.runTimeoutSeconds).toBe(DEFAULT_SETTINGS.runTimeoutSeconds);
    });

    it("validates the structured fields with their explicit schemas", () => {
        const out = sanitizeSettingsBlob({
            // Providers: a row missing its required fields is dropped,
            // the ARRAY shape survives for the valid rows.
            aiChatProviders: [
                {id: "p1", name: "Local", baseUrl: "http://localhost:1234/v1", model: "m"},
                "garbage row",
            ],
            // The spell enum: an unknown language falls back to auto.
            spellLanguage: "klingon",
            // The export record: booleans only.
            exportSections: {source: false, output: "yes" as unknown as boolean},
        });
        expect(out.aiChatProviders).toHaveLength(1);
        expect(out.aiChatProviders?.[0]?.id).toBe("p1");
        expect(out.spellLanguage).toBe("auto");
        expect(out.exportSections?.source).toBe(false);
    });

    it("sanitizes the FULL default blob without loss (round-trip)", () => {
        // Every default must survive its own schema — a mismatch here
        // means a default's type drifted from its declared kind.
        const out = sanitizeSettingsBlob({...DEFAULT_SETTINGS});
        // The sanitized subset covers every known key.
        expect(Object.keys(out).length).toBe(Object.keys(DEFAULT_SETTINGS).length);
        // Spot-check values across kinds.
        expect(out.codeFontSize).toBe(DEFAULT_SETTINGS.codeFontSize);
        expect(out.pythonInterpreter).toBe(DEFAULT_SETTINGS.pythonInterpreter);
        expect(out.showLineNumbers).toBe(DEFAULT_SETTINGS.showLineNumbers);
    });

    it("is idempotent (a second pass changes nothing)", () => {
        const first = sanitizeSettingsBlob({
            codeFontSize: 15,
            staleKey: 1,
            spellLanguage: "french",
        });
        const second = sanitizeSettingsBlob(first);
        expect(second).toEqual(first);
    });
});
