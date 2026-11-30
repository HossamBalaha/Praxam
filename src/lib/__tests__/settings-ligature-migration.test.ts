/**
 * settings-ligature-migration.test.ts — unit tests for the
 * editing-round settings schema migration v3 (font ligatures OFF by
 * default). The old default (`codeLigatures: true`) was persisted into
 * every earlier localStorage save, so merely changing DEFAULT_SETTINGS
 * would never reach returning browsers — the flip ships as a one-time
 * migration stamped through `settingsSchemaVersion`:
 *
 *   ▸ a pre-0.2.0 blob (no stamp)  → migrated once to false (+ the v2
 *     codeCollapsedByDefault flip), stamped 3;
 *   ▸ a v2 blob (ligatures true)   → migrated once to false, stamped 3;
 *   ▸ a v3 blob                    → NEVER touched again — an explicit
 *     post-migration choice (on OR off) sticks forever;
 *   ▸ keys the migration does not own pass through untouched.
 *
 * migrateSettingsBlob is PURE (it mutates only the parsed blob), so the
 * suite runs identically under vitest AND `bun test` — the same
 * runner-agnostic contract as the rest of the unit suite.
 */
import {describe, expect, it} from "vitest";
import {migrateSettingsBlob, type Settings} from "@/lib/settings";

/** Parse a JSON blob, run the migration, return the result. */
function migrate(blob: string): Partial<Settings> {
    const parsed = JSON.parse(blob) as Partial<Settings>;
    migrateSettingsBlob(parsed);
    return parsed;
}

describe("migrateSettingsBlob (schema v3 — font ligatures off by default)", () => {
    it("a pre-0.2.0 blob (no schema stamp) migrates ONCE: ligatures + collapsed-by-default flip to the defaults.", () => {
        const out = migrate(JSON.stringify({
            pythonInterpreter: "",
            codeLigatures: true,
            codeCollapsedByDefault: true,
        }));
        expect(out.codeLigatures).toBe(false);
        // The v2 flip rides along on the same first migration.
        expect(out.codeCollapsedByDefault).toBe(false);
        expect(out.settingsSchemaVersion).toBe(3);
    });

    it("a v2 blob (ligatures true) migrates to false and stamps 3.", () => {
        const out = migrate(JSON.stringify({
            settingsSchemaVersion: 2,
            codeLigatures: true,
        }));
        expect(out.codeLigatures).toBe(false);
        expect(out.settingsSchemaVersion).toBe(3);
        // The v2 flip does NOT re-run on an already-stamped blob.
        expect(out.codeCollapsedByDefault).toBeUndefined();
    });

    it("a v3 blob is NEVER re-migrated — an explicit post-migration choice sticks.", () => {
        // The user turned ligatures back ON after the migration ran.
        const keptOn = migrate(JSON.stringify({settingsSchemaVersion: 3, codeLigatures: true}));
        expect(keptOn.codeLigatures).toBe(true);
        expect(keptOn.settingsSchemaVersion).toBe(3);

        // And an explicit OFF choice stays off, stamp unchanged.
        const keptOff = migrate(JSON.stringify({settingsSchemaVersion: 3, codeLigatures: false}));
        expect(keptOff.codeLigatures).toBe(false);
        expect(keptOff.settingsSchemaVersion).toBe(3);
    });

    it("a FUTURE stamp (4+) is left alone — forward compatibility.", () => {
        const out = migrate(JSON.stringify({settingsSchemaVersion: 4, codeLigatures: true}));
        expect(out.settingsSchemaVersion).toBe(4);
        expect(out.codeLigatures).toBe(true);
    });

    it("keys the migration does not own pass through untouched.", () => {
        const out = migrate(JSON.stringify({
            settingsSchemaVersion: 2,
            codeLigatures: true,
            codeFontSize: 15,
            editorIndentWidth: 4,
            codeWordWrap: true,
        }));
        expect(out.codeFontSize).toBe(15);
        expect(out.editorIndentWidth).toBe(4);
        expect(out.codeWordWrap).toBe(true);
    });
});