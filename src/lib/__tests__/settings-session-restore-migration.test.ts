/**
 * settings-session-restore-migration.test.ts — unit tests for the
 * sessionRestore re-scope (boolean → "auto" | "ask" | "off" mode). The
 * setting used to be a plain switch that gated only the welcome card's
 * "Reopen last session" button; the refresh-loses-my-state report
 * asked for a REAL auto-restore on reload, so the field became a mode:
 *
 *   ▸ "auto" — every launch/refresh restores the saved session
 *     automatically (the new DEFAULT, what legacy `true` folds into);
 *   ▸ "ask"  — clean launch; the welcome card offers the one-click
 *     reopen (legacy behavior for users who opted back in);
 *   ▸ "off"  — never offer, never restore (what legacy `false` folds
 *     into).
 *
 * migrateSettingsBlob is PURE (mutates only the parsed blob), so the
 * suite runs identically under vitest AND `bun test` — the same
 * runner-agnostic contract as the rest of the unit suite.
 */
import {describe, expect, it} from "vitest";
import {DEFAULT_SETTINGS, migrateSettingsBlob, type Settings} from "@/lib/settings";

/** Parse a JSON blob, run the migration, return the result. */
function migrate(blob: string): Partial<Settings> {
    const parsed = JSON.parse(blob) as Partial<Settings>;
    migrateSettingsBlob(parsed);
    return parsed;
}

describe("migrateSettingsBlob (sessionRestore boolean → mode)", () => {
    it("legacy `true` folds into \"auto\" — the refresh-restore default.", () => {
        const out = migrate(JSON.stringify({sessionRestore: true}));
        expect(out.sessionRestore).toBe("auto");
    });

    it("legacy `false` folds into \"off\" — the opted-out stays opted out.", () => {
        const out = migrate(JSON.stringify({sessionRestore: false}));
        expect(out.sessionRestore).toBe("off");
    });

    it("an explicit mode (auto / ask / off) passes through untouched.", () => {
        expect(migrate(JSON.stringify({sessionRestore: "auto"})).sessionRestore).toBe("auto");
        expect(migrate(JSON.stringify({sessionRestore: "ask"})).sessionRestore).toBe("ask");
        expect(migrate(JSON.stringify({sessionRestore: "off"})).sessionRestore).toBe("off");
    });

    it("an INVALID value (garbage string, number, null) falls back to \"auto\".", () => {
        expect(migrate(JSON.stringify({sessionRestore: "sometimes"})).sessionRestore).toBe("auto");
        expect(migrate(JSON.stringify({sessionRestore: 3})).sessionRestore).toBe("auto");
        expect(migrate(JSON.stringify({sessionRestore: null})).sessionRestore).toBe("auto");
    });

    it("an ABSENT sessionRestore also normalizes to \"auto\" (the default).", () => {
        const out = migrate(JSON.stringify({pythonInterpreter: ""}));
        expect(out.sessionRestore).toBe("auto");
    });

    it("the migration is idempotent — a migrated blob migrates to itself.", () => {
        const once = migrate(JSON.stringify({sessionRestore: true}));
        const twice = migrate(JSON.stringify(once));
        expect(twice.sessionRestore).toBe("auto");
    });

    it("DEFAULT_SETTINGS ships the \"auto\" mode (auto-restore is the default).", () => {
        expect(DEFAULT_SETTINGS.sessionRestore).toBe("auto");
    });
});
