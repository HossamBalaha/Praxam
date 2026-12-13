/**
 * settings-profiles-store.ts — NAMED local settings profiles with
 * one-click switch (parity item). A profile is a FULL settings
 * snapshot under a user-chosen name, stored in localStorage
 * (`praxam.settings-profiles`). Applying one is a single click: the
 * snapshot is normalized (migrate + merge over defaults, exactly like
 * a cold load), a snapshot of the PREVIOUS settings is pushed onto
 * the revert-history (the same mechanism the Save button uses), and
 * the result is written through saveSettings — the
 * praxam:settings-saved broadcast fires, so every reactive consumer
 * refreshes without a reload.
 *
 * Distinct from the Gist cloud sync (which travels the SAME snapshot
 * shape between machines): profiles are the LOCAL quick-switcher.
 * A single profile is also portable on its own — export downloads a
 * `<name>.praxam-profile.json` file, import brings it back (with a
 * collision-renaming pass).
 */
import {
    DEFAULT_SETTINGS,
    loadSettings,
    migrateSettingsBlob,
    pushSettingsHistory,
    saveSettings,
    type Settings,
} from "@/lib/settings";

export const SETTINGS_PROFILES_KEY = "praxam.settings-profiles";
/** How many named profiles are kept (oldest evicted first). */
export const MAX_PROFILES = 12;
/** Profile name budget. */
export const MAX_PROFILE_NAME = 40;

export interface NamedProfile {
    name: string;
    savedAt: number;
    /** When this profile was LAST applied (absent on profiles saved
     *  before the field existed — old stored blobs parse fine and
     *  simply sort by savedAt). */
    appliedAt?: number;
    settings: Settings;
}

/** The portable single-profile payload (export / import round-trip);
 *  `<name>.praxam-profile.json` files carry exactly this shape. */
export interface ProfileExportPayload {
    profileName: string;
    savedAt: number;
    appliedAt?: number;
    settings: Settings;
}

function readMap(): Record<string, NamedProfile> {
    if (typeof window === "undefined") return {};
    try {
        const raw = window.localStorage.getItem(SETTINGS_PROFILES_KEY);
        const parsed = raw ? JSON.parse(raw) : null;
        // An array (or other non-object) sneaking in here would make
        // JSON.stringify silently drop every named-key write.
        return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
    } catch {
        return {};
    }
}

function writeMap(map: Record<string, NamedProfile>): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(SETTINGS_PROFILES_KEY, JSON.stringify(map));
    } catch {
        /* quota — the in-memory view still works this session */
    }
}

/** Validate a profile name (nonempty, trimmed, capped). */
export function validProfileName(name: string): string | null {
    const clean = name.trim().replace(/\s+/g, " ");
    if (!clean) return null;
    return clean.slice(0, MAX_PROFILE_NAME);
}

/** Filesystem-safe rendering of a profile name for the exported
 *  `<name>.praxam-profile.json` filename (path separators, globs and
 *  control characters are replaced with a dash). */
export function profileFileName(name: string): string {
    const clean = name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, "-").trim().replace(/^\.+/, "");
    return clean || "profile";
}

/** All profiles, most-recently-APPLIED first, then newest saved. */
export function listNamedProfiles(): NamedProfile[] {
    return Object.values(readMap()).sort(
        (a, b) => (b.appliedAt ?? 0) - (a.appliedAt ?? 0) || b.savedAt - a.savedAt
    );
}

/** Save the CURRENT settings under a name (overwrite on re-save).
 *  Returns {ok, error?}. Evicts the OLDEST profile past the cap. */
export function saveNamedProfile(name: string, settings: Settings): {ok: true} | {ok: false; error: string} {
    const clean = validProfileName(name);
    if (!clean) return {ok: false, error: "Profile name cannot be empty."};
    const map = readMap();
    map[clean] = {name: clean, savedAt: Date.now(), settings};
    const names = Object.keys(map);
    if (names.length > MAX_PROFILES) {
        // Evict the OLDEST by savedAt.
        const oldest = names.reduce((acc, n) => (map[n].savedAt < map[acc].savedAt ? n : acc), names[0]);
        delete map[oldest];
    }
    writeMap(map);
    return {ok: true};
}

/** Delete one profile by name. */
export function deleteNamedProfile(name: string): void {
    const map = readMap();
    if (name in map) {
        delete map[name];
        writeMap(map);
    }
}

/** Normalize a settings blob the way a cold load does — run the
 *  one-time schema migrations, then merge over DEFAULT_SETTINGS — so
 *  an OLD profile applied into a NEWER schema gets its stale keys
 *  renamed / re-defaulted instead of being written verbatim. */
function normalizeSettings(blob: Settings): Settings {
    const migrated = {...blob} as Partial<Settings>;
    migrateSettingsBlob(migrated);
    return {...DEFAULT_SETTINGS, ...migrated} as Settings;
}

/** ONE-CLICK apply: snapshots the CURRENT settings onto the
 *  revert-history (the exact push the Save button uses), normalizes
 *  the stored blob, writes it through saveSettings and broadcasts
 *  praxam:settings-saved. Returns the applied snapshot (null + error
 *  when the profile is missing). */
export function applyNamedProfile(name: string): {ok: true; settings: Settings} | {ok: false; error: string} {
    const map = readMap();
    const hit = map[name];
    if (!hit) return {ok: false, error: `No profile named “${name}”.`};
    // HISTORY FIRST — push a snapshot of the settings being REPLACED
    // through the shared pushSettingsHistory (same shape, dedupe and
    // cap as the dialog's Save), so Apply is revertable like Save.
    pushSettingsHistory(loadSettings());
    // Then normalize (migrate + merge over defaults, mirroring
    // loadSettings) so stale keys from an older schema never land in
    // the live store verbatim.
    const applied = normalizeSettings(hit.settings);
    saveSettings(applied);
    // Stamp last-applied (drives the most-recent sort + the dialog's
    // "applied …" note) and persist.
    map[name] = {...hit, appliedAt: Date.now()};
    writeMap(map);
    try {
        window.dispatchEvent(new CustomEvent("praxam:settings-saved"));
    } catch {
        /* non-DOM — ignore */
    }
    return {ok: true, settings: applied};
}

/** Serialize one profile into the portable .praxam-profile.json
 *  payload (null when no profile has that name). */
export function serializeNamedProfile(name: string): ProfileExportPayload | null {
    const hit = readMap()[name];
    if (!hit) return null;
    const payload: ProfileExportPayload = {
        profileName: hit.name,
        savedAt: hit.savedAt,
        settings: hit.settings,
    };
    if (typeof hit.appliedAt === "number") payload.appliedAt = hit.appliedAt;
    return payload;
}

/** Import one .praxam-profile.json text: parse, validate the shape
 *  (a settings object + a string profileName, sanitized to the
 *  profile-name rules), rename on collision ("<name> (imported)",
 *  then the next free suffix) and store it as a NEW profile. The
 *  settings blob is normalized like an APPLY, so an old exported
 *  profile does not carry stale keys into the store. */
export function importNamedProfileText(
    text: string
): {ok: true; name: string; renamed: boolean} | {ok: false; error: string} {
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch {
        return {ok: false, error: "The file is not valid JSON."};
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
        return {ok: false, error: "Not a Praxam profile file."};
    }
    const rec = parsed as Record<string, unknown>;
    if (!rec.settings || typeof rec.settings !== "object" || Array.isArray(rec.settings)) {
        return {ok: false, error: "The file has no settings object."};
    }
    const clean = validProfileName(typeof rec.profileName === "string" ? rec.profileName : "");
    if (!clean) return {ok: false, error: "The file has no valid profile name."};
    const settings = normalizeSettings(rec.settings as Settings);
    const map = readMap();
    // Collision: import under "<name> (imported)" (then the next free
    // suffix) — an import never silently overwrites an existing one.
    let name = clean;
    let renamed = false;
    let attempt = 0;
    while (name in map) {
        attempt += 1;
        if (attempt > MAX_PROFILES + 2) {
            return {ok: false, error: "Could not find a free name for the imported profile."};
        }
        const candidate = validProfileName(
            attempt === 1 ? `${clean} (imported)` : `${clean} (imported ${attempt})`
        );
        if (!candidate) return {ok: false, error: "Could not find a free name for the imported profile."};
        name = candidate;
        renamed = true;
    }
    map[name] = {
        name,
        savedAt: typeof rec.savedAt === "number" ? rec.savedAt : Date.now(),
        settings,
    };
    if (typeof rec.appliedAt === "number") map[name].appliedAt = rec.appliedAt;
    const names = Object.keys(map);
    if (names.length > MAX_PROFILES) {
        // Same eviction policy as saveNamedProfile (oldest savedAt).
        const oldest = names.reduce((acc, n) => (map[n].savedAt < map[acc].savedAt ? n : acc), names[0]);
        delete map[oldest];
    }
    writeMap(map);
    return {ok: true, name, renamed};
}

/** Order-insensitive JSON fingerprint (object keys sorted), so a
 *  deep-equal check is not thrown off by key ordering. */
function stableJson(value: unknown): string {
    if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
    if (Array.isArray(value)) return `[${value.map(stableJson).join(",")}]`;
    const entries = Object.entries(value as Record<string, unknown>).sort(([a], [b]) =>
        a < b ? -1 : a > b ? 1 : 0
    );
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(",")}}`;
}

/** Does the profile's settings match the LIVE saved settings (the
 *  dialog's "current" badge)? BOTH sides are normalized through the
 *  same migrate + merge-over-defaults path an APPLY uses first, so
 *  an old profile applied moments ago still matches its migrated
 *  result, and key ordering never spoils the comparison. */
export function isProfileCurrent(profile: NamedProfile, live: Settings = loadSettings()): boolean {
    return stableJson(normalizeSettings(profile.settings)) === stableJson(normalizeSettings(live));
}

/** The profile a name maps to (existence check for the UI). */
export function getNamedProfile(name: string): NamedProfile | null {
    return readMap()[name] ?? null;
}

/** Test hook. */
export function resetProfilesForTests(): void {
    if (typeof window !== "undefined") {
        try {
            window.localStorage.removeItem(SETTINGS_PROFILES_KEY);
        } catch {
            /* ignore */
        }
    }
}
