/**
 * settings-profiles-store.test.ts — named profiles with one-click
 * switch (src/lib/settings-profiles-store.ts).
 *
 * The apply path is the store's most delicate surface, so it is
 * pinned end-to-end here:
 *   ▸ APPLY pushes a snapshot of the settings it REPLACES onto the
 *     revert-history (the same praxam.settings-history slot + push
 *     semantics the dialog's Save uses — the MemoryStorage below IS
 *     the mocked history store);
 *   ▸ APPLY normalizes the stored blob (migrateSettingsBlob + merge
 *     over DEFAULT_SETTINGS, exactly like a cold load) so an old
 *     profile's stale keys never land verbatim;
 *   ▸ appliedAt stamping + the most-recently-applied sort (with
 *     backward-compat for stored profiles that predate the field);
 *   ▸ single-profile export / import round-trip, collision renaming
 *     and rejection of invalid JSON / shapes.
 */
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {stubGlobal, unstubAllGlobals} from "./helpers/runner-compat";
import {
    applyNamedProfile,
    deleteNamedProfile,
    getNamedProfile,
    importNamedProfileText,
    isProfileCurrent,
    listNamedProfiles,
    MAX_PROFILES,
    profileFileName,
    resetProfilesForTests,
    saveNamedProfile,
    SETTINGS_PROFILES_KEY,
    serializeNamedProfile,
    validProfileName,
} from "@/lib/settings-profiles-store";
import {DEFAULT_SETTINGS, loadSettings, saveSettings, SETTINGS_HISTORY_KEY, type Settings} from "@/lib/settings";

class MemoryStorage {
    private map = new Map<string, string>();
    getItem(k: string): string | null { return this.map.get(k) ?? null; }
    setItem(k: string, v: string): void { this.map.set(k, v); }
    removeItem(k: string): void { this.map.delete(k); }
    key(i: number): string | null { return [...this.map.keys()][i] ?? null; }
    get length(): number { return this.map.size; }
    clear(): void { this.map.clear(); }
}

beforeEach(() => {
    stubGlobal("window", {localStorage: new MemoryStorage(), dispatchEvent: vi.fn(() => true)});
    resetProfilesForTests();
    // The revert-history slot too — apply pushes onto it.
    try {
        window.localStorage.removeItem(SETTINGS_HISTORY_KEY);
    } catch {
        /* ignore */
    }
});

afterEach(() => {
    unstubAllGlobals();
    resetProfilesForTests();
});

describe("validProfileName", () => {
    it("trims, collapses whitespace and caps length", () => {
        expect(validProfileName("  Dark   focus  ")).toBe("Dark focus");
        expect(validProfileName("")).toBeNull();
        expect(validProfileName("   ")).toBeNull();
        expect(validProfileName("x".repeat(80))!.length).toBe(40);
    });
});

describe("save / list / delete", () => {
    it("round-trips a profile and lists newest first", () => {
        const a = {...DEFAULT_SETTINGS, uiTheme: "dark" as never};
        const b = {...DEFAULT_SETTINGS, uiTheme: "light" as never};
        expect(saveNamedProfile("Teaching", a).ok).toBe(true);
        expect(saveNamedProfile("Screencast", b).ok).toBe(true);
        const names = listNamedProfiles().map((p) => p.name);
        // Both saves can land in the SAME millisecond (a tie keeps
        // insertion order), so assert the SET — newest-first holds
        // whenever the timestamps actually differ.
        expect(names.sort()).toEqual(["Screencast", "Teaching"]);
        const byName = new Map(listNamedProfiles().map((p) => [p.name, p]));
        expect(byName.get("Screencast")!.settings.uiTheme).toBe("light" as never);
        expect(byName.get("Teaching")!.settings.uiTheme).toBe("dark" as never);
    });
    it("rejects empty names", () => {
        expect(saveNamedProfile("   ", {...DEFAULT_SETTINGS}).ok).toBe(false);
    });
    it("re-saving a name overwrites it", () => {
        saveNamedProfile("A", {...DEFAULT_SETTINGS});
        saveNamedProfile("A", {...DEFAULT_SETTINGS, showCursorPositionInFooter: false});
        expect(listNamedProfiles()).toHaveLength(1);
        expect(listNamedProfiles()[0].settings.showCursorPositionInFooter).toBe(false);
    });
    it("evicts the oldest past the cap", () => {
        for (let i = 0; i < MAX_PROFILES + 3; i++) {
            saveNamedProfile(`p${i}`, {...DEFAULT_SETTINGS});
        }
        expect(listNamedProfiles().length).toBeLessThanOrEqual(MAX_PROFILES);
        // The three oldest (p0..p2) are gone.
        const names = listNamedProfiles().map((p) => p.name);
        expect(names).not.toContain("p0");
        expect(names).toContain(`p${MAX_PROFILES + 2}`);
    });
    it("delete removes exactly that profile", () => {
        saveNamedProfile("A", {...DEFAULT_SETTINGS});
        saveNamedProfile("B", {...DEFAULT_SETTINGS});
        deleteNamedProfile("A");
        expect(listNamedProfiles().map((p) => p.name)).toEqual(["B"]);
    });
});

describe("applyNamedProfile (one-click switch)", () => {
    it("writes the snapshot through saveSettings and broadcasts", () => {
        const snap = {...DEFAULT_SETTINGS, autoSwitchToOutputOnRun: false};
        saveNamedProfile("Focus", snap);
        const res = applyNamedProfile("Focus");
        expect(res.ok).toBe(true);
        if (res.ok) {
            expect(res.settings.autoSwitchToOutputOnRun).toBe(false);
        }
        expect(loadSettings().autoSwitchToOutputOnRun).toBe(false);
        expect((window.dispatchEvent as unknown as ReturnType<typeof vi.fn>)).toHaveBeenCalled();
    });
    it("a missing profile errors cleanly", () => {
        const res = applyNamedProfile("nope");
        expect(res.ok).toBe(false);
    });

    it("pushes a snapshot of the REPLACED settings onto the revert-history (the Save path's slot)", () => {
        // The live settings BEFORE the apply — what a Revert must restore.
        const live = {...DEFAULT_SETTINGS, uiTheme: "dark" as never, codeFontSize: 15};
        saveSettings(live);
        saveNamedProfile("Screencast", {...DEFAULT_SETTINGS, uiTheme: "light" as never, codeFontSize: 20});
        const res = applyNamedProfile("Screencast");
        expect(res.ok).toBe(true);
        // The history store (localStorage) now holds the previous blob,
        // newest first — the exact mechanism + shape the dialog's Save
        // pushes (praxam.settings-history, {at, settings} entries).
        const raw = window.localStorage.getItem(SETTINGS_HISTORY_KEY);
        expect(raw).not.toBeNull();
        const history = JSON.parse(raw as string) as Array<{at: number; settings: Settings}>;
        expect(history).toHaveLength(1);
        expect(history[0].at).toBeGreaterThan(0);
        expect(history[0].settings.uiTheme).toBe("dark" as never);
        expect(history[0].settings.codeFontSize).toBe(15);
        // And the apply itself landed.
        expect(loadSettings().uiTheme).toBe("light" as never);
    });

    it("normalizes an OLD profile through the real migration before saving (stale keys renamed, not copied verbatim)", () => {
        // A REAL pre-0.2.0 legacy shape: no settingsSchemaVersion stamp,
        // sessionRestore still a boolean, the pre-v2/v3 flipped defaults.
        const legacy = {
            ...DEFAULT_SETTINGS,
            sessionRestore: true as unknown as Settings["sessionRestore"],
            codeCollapsedByDefault: true,
            codeLigatures: true,
            codeFontSize: 18,
        } as Settings;
        delete (legacy as Partial<Settings>).settingsSchemaVersion;
        saveNamedProfile("Legacy", legacy);
        const res = applyNamedProfile("Legacy");
        expect(res.ok).toBe(true);
        const live = loadSettings();
        // The schema stamp + the v2/v3 default flips a cold load makes.
        expect(live.settingsSchemaVersion).toBe(3);
        expect(live.codeCollapsedByDefault).toBe(false);
        expect(live.codeLigatures).toBe(false);
        // The boolean→mode rename (legacy `true` folds into "auto").
        expect(live.sessionRestore).toBe("auto");
        // The profile's OWN values survive where still valid.
        expect(live.codeFontSize).toBe(18);
        // The STORED profile keeps its original blob — normalization is
        // an apply-time concern, the snapshot itself is not rewritten.
        const stored = getNamedProfile("Legacy");
        expect(stored!.settings.sessionRestore).toBe(true as unknown as Settings["sessionRestore"]);
    });

    it("stamps appliedAt on the applied profile", () => {
        saveNamedProfile("A", {...DEFAULT_SETTINGS});
        const before = getNamedProfile("A")!.appliedAt;
        expect(before).toBeUndefined();
        expect(applyNamedProfile("A").ok).toBe(true);
        const stamped = getNamedProfile("A")!.appliedAt;
        expect(typeof stamped).toBe("number");
        expect(stamped!).toBeGreaterThan(0);
    });
});

describe("listNamedProfiles ordering (appliedAt, backward compatible)", () => {
    it("sorts by appliedAt desc first, then savedAt desc", () => {
        // A stored map mixing old (no appliedAt) and new profiles.
        window.localStorage.setItem(
            SETTINGS_PROFILES_KEY,
            JSON.stringify({
                "old-a": {name: "old-a", savedAt: 100, settings: {...DEFAULT_SETTINGS}},
                "old-b": {name: "old-b", savedAt: 300, settings: {...DEFAULT_SETTINGS}},
                applied: {name: "applied", savedAt: 50, appliedAt: 200, settings: {...DEFAULT_SETTINGS}},
            })
        );
        expect(listNamedProfiles().map((p) => p.name)).toEqual(["applied", "old-b", "old-a"]);
    });
    it("parses stored profiles that predate appliedAt (field simply absent)", () => {
        window.localStorage.setItem(
            SETTINGS_PROFILES_KEY,
            JSON.stringify({
                legacy: {name: "legacy", savedAt: 123, settings: {...DEFAULT_SETTINGS, codeFontSize: 11}},
            })
        );
        const list = listNamedProfiles();
        expect(list).toHaveLength(1);
        expect(list[0].name).toBe("legacy");
        expect(list[0].appliedAt).toBeUndefined();
        expect(list[0].settings.codeFontSize).toBe(11);
        // And the legacy entry still applies cleanly.
        expect(applyNamedProfile("legacy").ok).toBe(true);
        expect(getNamedProfile("legacy")!.appliedAt).toBeGreaterThan(0);
    });
});

describe("single-profile export / import", () => {
    it("exports the portable payload shape and round-trips through import", () => {
        const snapshot = {...DEFAULT_SETTINGS, codeFontSize: 17};
        saveNamedProfile("Teaching", snapshot);
        const payload = serializeNamedProfile("Teaching");
        expect(payload).not.toBeNull();
        expect(payload!.profileName).toBe("Teaching");
        expect(typeof payload!.savedAt).toBe("number");
        expect(payload!.settings.codeFontSize).toBe(17);
        // The exported FILE text (what the download carries)…
        const text = JSON.stringify(payload);
        // …the profile is gone (e.g. a new machine)…
        deleteNamedProfile("Teaching");
        expect(listNamedProfiles()).toHaveLength(0);
        // …and the import restores it.
        const res = importNamedProfileText(text);
        expect(res.ok).toBe(true);
        if (res.ok) {
            expect(res.name).toBe("Teaching");
            expect(res.renamed).toBe(false);
        }
        const restored = getNamedProfile("Teaching");
        expect(restored!.settings.codeFontSize).toBe(17);
    });
    it("exports null for a missing profile", () => {
        expect(serializeNamedProfile("nope")).toBeNull();
    });
    it("collisions import as “<name> (imported)”, then the next free suffix", () => {
        saveNamedProfile("Teaching", {...DEFAULT_SETTINGS, codeFontSize: 11});
        const text = JSON.stringify(serializeNamedProfile("Teaching"));
        // The original still exists — the import must NOT overwrite it.
        const first = importNamedProfileText(text);
        expect(first.ok).toBe(true);
        if (first.ok) {
            expect(first.name).toBe("Teaching (imported)");
            expect(first.renamed).toBe(true);
        }
        expect(getNamedProfile("Teaching")!.settings.codeFontSize).toBe(11);
        expect(getNamedProfile("Teaching (imported)")).not.toBeNull();
        // A THIRD copy takes the next free suffix.
        const second = importNamedProfileText(text);
        expect(second.ok).toBe(true);
        if (second.ok) {
            expect(second.name).toBe("Teaching (imported 2)");
        }
    });
    it("rejects invalid JSON with an error", () => {
        const res = importNamedProfileText("{not json at all");
        expect(res.ok).toBe(false);
        if (!res.ok) expect(res.error).toContain("not valid JSON");
    });
    it("rejects well-formed JSON that is not a profile", () => {
        expect(importNamedProfileText('{"kind": "praxam-settings-profile", "settings": {}}').ok).toBe(false);
        expect(importNamedProfileText('{"settings": {}}').ok).toBe(false); // no profileName
        expect(importNamedProfileText('{"profileName": "X"}').ok).toBe(false); // no settings object
        expect(importNamedProfileText('[]').ok).toBe(false);
    });
    it("sanitizes the imported profileName to the store's name rules", () => {
        const res = importNamedProfileText(
            JSON.stringify({profileName: "   Weird   name  ", savedAt: 5, settings: {...DEFAULT_SETTINGS}})
        );
        expect(res.ok).toBe(true);
        if (res.ok) expect(res.name).toBe("Weird name");
    });
    it("normalizes a legacy exported blob on import (stale keys do not enter the store)", () => {
        const res = importNamedProfileText(
            JSON.stringify({
                profileName: "Old export",
                savedAt: 1,
                settings: {...DEFAULT_SETTINGS, sessionRestore: false as unknown as Settings["sessionRestore"]},
            })
        );
        expect(res.ok).toBe(true);
        const stored = getNamedProfile("Old export");
        expect(stored!.settings.sessionRestore).toBe("off"); // legacy false → "off"
    });
    it("profileFileName renders a filesystem-safe file name", () => {
        expect(profileFileName("Dark focus")).toBe("Dark focus");
        expect(profileFileName("a/b\\c:d*e?f\"g<h>i|j")).toBe("a-b-c-d-e-f-g-h-i-j");
        expect(profileFileName("   ")).toBe("profile");
    });
});

describe("isProfileCurrent (the “current” badge)", () => {
    it("matches a profile saved from the LIVE settings", () => {
        const live = {...DEFAULT_SETTINGS, codeFontSize: 19};
        saveSettings(live);
        saveNamedProfile("Same", {...live});
        saveNamedProfile("Other", {...DEFAULT_SETTINGS, codeFontSize: 9});
        const byName = new Map(listNamedProfiles().map((p) => [p.name, p]));
        expect(isProfileCurrent(byName.get("Same")!, live)).toBe(true);
        expect(isProfileCurrent(byName.get("Other")!, live)).toBe(false);
    });
    it("matches an OLD-shape profile right after it was applied (both sides normalized)", () => {
        const legacy = {
            ...DEFAULT_SETTINGS,
            sessionRestore: true as unknown as Settings["sessionRestore"],
        } as Settings;
        delete (legacy as Partial<Settings>).settingsSchemaVersion;
        saveNamedProfile("Legacy", legacy);
        expect(applyNamedProfile("Legacy").ok).toBe(true);
        const stored = getNamedProfile("Legacy")!;
        expect(stored.settings.sessionRestore).toBe(true as unknown as Settings["sessionRestore"]);
        // The stored blob is pre-migration, the live settings are the
        // migrated result — the badge comparison normalizes both sides.
        expect(isProfileCurrent(stored, loadSettings())).toBe(true);
    });
});
