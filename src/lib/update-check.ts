/**
 * update-check.ts — the GitHub release checker with reminders.
 *
 * Praxam ships as a browser PWA and a desktop build; new code arrives
 * as GitHub pushes / releases on the project repository. This module
 * answers "is a newer release out?" and "should I remind the user
 * now?" without any build service:
 *
 *  • `fetchLatestRelease` reads the PUBLIC GitHub releases API
 *    (`/repos/<owner>/<repo>/releases/latest`) — no token needed for
 *    public repos, `cache: "no-store"` so a check is always fresh;
 *  • `compareVersions` is a lenient semver compare (v-prefixes and
 *    pre-release suffixes tolerated);
 *  • the CHECK CADENCE and the reminder are settings-driven
 *    (`updateCheckMode`: startup / daily / weekly / off, plus the repo
 *    `updateRepo`), with a per-version "Skip this version" mute stored
 *    locally at praxam.updateCheck;
 *  • `dueUpdateCheck` / `noteUpdateCheckRan` keep the timestamps so a
 *    daily check runs once a day even across reloads.
 */

/** The persisted bookkeeping of the checker. */
export interface UpdateCheckState {
    /** ISO timestamp of the last completed check. */
    lastCheck: string | null;
    /** The newest version seen so far (normalized, no v-prefix). */
    lastSeenVersion: string | null;
    /** The version the user explicitly skipped reminders for. */
    skippedVersion: string | null;
}

/** One release asset with its pinned sha256 digest — the update feed
 *  carries these so a client can VERIFY a downloaded artifact against
 *  the release before trusting it ("the update feed has no checksum or
 *  signature pinning"). The /download page renders the same digests. */
export interface UpdateCheckAsset {
    name: string;
    url: string;
    digest: string;
    size: number;
}

/** The result of one update check. */
export interface UpdateCheckResult {
    /** True when the check succeeded. */
    ok: boolean;
    /** True when the fetched release is NEWER than the running app. */
    updateAvailable: boolean;
    /** The latest release's version (normalized) — null on failure. */
    latestVersion: string | null;
    /** The browser URL of the latest release page. */
    releaseUrl: string | null;
    /** The release's publish date (ISO). */
    publishedAt: string | null;
    /** Human title of the release. */
    releaseName: string | null;
    /** First paragraph of the release notes (already trimmed). */
    releaseNotes: string | null;
    /** The release's assets with pinned sha256 digests — the client-side
     *  half of digest verification (the feed always carried them; they
     *  used to be dropped on the floor here, so no client could check). */
    assets: UpdateCheckAsset[];
    /** Failure description when ok is false. */
    error: string | null;
}

/** The localStorage key for the checker's bookkeeping. */
const UPDATE_STATE_KEY = "praxam.updateCheck";

/** Normalize a version tag: strip v/V prefix and surrounding spaces. */
export function normalizeVersion(tag: string): string {
    return tag.trim().replace(/^[vV]/, "");
}

/** Lenient semver compare: a negative number when a < b, 0 when equal,
 *  positive when a > b. Pre-release suffixes (-rc.1) sort BELOW the
 *  plain version, mirroring semver precedence. */
export function compareVersions(a: string, b: string): number {
    const parse = (v: string) => {
        const [core, pre] = normalizeVersion(v).split("-", 2);
        const parts = core.split(".").map((p) => Number.parseInt(p, 10) || 0);
        while (parts.length < 3) parts.push(0);
        return {parts, pre: pre ?? ""};
    };
    const left = parse(a);
    const right = parse(b);
    for (let i = 0; i < 3; i++) {
        if (left.parts[i] !== right.parts[i]) return left.parts[i] - right.parts[i];
    }
    // Same core: a pre-release is OLDER than the release.
    if (left.pre === right.pre) return 0;
    if (left.pre === "") return 1;
    if (right.pre === "") return -1;
    return left.pre.localeCompare(right.pre);
}

/** Load the persisted checker state (never throws). */
export function loadUpdateCheckState(): UpdateCheckState {
    if (typeof window === "undefined") return {lastCheck: null, lastSeenVersion: null, skippedVersion: null};
    try {
        const raw = window.localStorage.getItem(UPDATE_STATE_KEY);
        if (raw) {
            const parsed = JSON.parse(raw) as Partial<UpdateCheckState>;
            return {
                lastCheck: typeof parsed.lastCheck === "string" ? parsed.lastCheck : null,
                lastSeenVersion: typeof parsed.lastSeenVersion === "string" ? parsed.lastSeenVersion : null,
                skippedVersion: typeof parsed.skippedVersion === "string" ? parsed.skippedVersion : null,
            };
        }
    } catch { /* corrupted — defaults */
    }
    return {lastCheck: null, lastSeenVersion: null, skippedVersion: null};
}

/** Persist the checker state (never throws). */
export function saveUpdateCheckState(state: UpdateCheckState): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(UPDATE_STATE_KEY, JSON.stringify(state));
    } catch { /* quota — session-only */
    }
}

/** Record "the user does not want reminders about THIS version". */
export function skipUpdateVersion(version: string): void {
    const state = loadUpdateCheckState();
    saveUpdateCheckState({...state, skippedVersion: normalizeVersion(version)});
}

/** True when a check is DUE given the cadence mode and the last run. */
export function dueUpdateCheck(mode: string, now: Date = new Date()): boolean {
    if (mode === "off") return false;
    if (mode === "startup") return true;
    const state = loadUpdateCheckState();
    if (!state.lastCheck) return true;
    const last = new Date(state.lastCheck).getTime();
    if (!Number.isFinite(last)) return true;
    const dayMs = 24 * 60 * 60 * 1000;
    const interval = mode === "weekly" ? 7 * dayMs : dayMs;
    return now.getTime() - last >= interval;
}

/** Record that a check just completed. */
export function noteUpdateCheckRan(latestVersion: string | null, now: Date = new Date()): void {
    const state = loadUpdateCheckState();
    saveUpdateCheckState({
        ...state,
        lastCheck: now.toISOString(),
        lastSeenVersion: latestVersion ?? state.lastSeenVersion,
    });
}

/** Fetch the latest release verdict through the app's own proxy route
 *  (the CSP pins connect-src to 'self', so api.github.com is only
 *  reachable server-side). Network failures degrade to {ok: false} —
 *  callers surface the error but never block the app. */
export async function checkForUpdate(
    currentVersion: string,
    repo: string
): Promise<UpdateCheckResult> {
    const ownerSlashRepo = (repo || "").trim().replace(/^https?:\/\/github\.com\//i, "").replace(/\.git$/i, "").replace(/\/+$/, "");
    if (!/^[\w.-]+\/[\w.-]+$/.test(ownerSlashRepo)) {
        return {
            ok: false,
            updateAvailable: false,
            latestVersion: null,
            releaseUrl: null,
            publishedAt: null,
            releaseName: null,
            releaseNotes: null,
            assets: [],
            error: `Invalid repository "${repo}" — expected owner/name.`,
        };
    }
    try {
        const res = await fetch(`/api/update-check?repo=${encodeURIComponent(ownerSlashRepo)}`, {
            cache: "no-store",
        });
        const json = (await res.json()) as UpdateCheckResult & {currentVersion?: string; assets?: Array<{name?: unknown; url?: unknown; digest?: unknown; size?: unknown}>};
        // The ASSET DIGESTS ride through to the client — the feed pins
        // every artifact's sha256; callers (the reminder toast, the
        // /download page) surface them so a user can VERIFY a download
        // instead of trusting the transport.
        const assets: UpdateCheckAsset[] = (json.assets ?? []).filter(
            (a): a is {name: string; url: string; digest: string; size: number} =>
                typeof a.name === "string" &&
                typeof a.url === "string" &&
                typeof a.digest === "string" &&
                a.digest.startsWith("sha256:")
        ).map((a) => ({name: a.name, url: a.url, digest: a.digest, size: typeof a.size === "number" ? a.size : 0}));
        return {
            ok: !!json.ok,
            updateAvailable: !!json.updateAvailable,
            latestVersion: json.latestVersion ?? null,
            releaseUrl: json.releaseUrl ?? null,
            publishedAt: json.publishedAt ?? null,
            releaseName: json.releaseName ?? null,
            releaseNotes: json.releaseNotes ?? null,
            assets,
            error: json.error ?? null,
        };
    } catch (err) {
        return {
            ok: false,
            updateAvailable: false,
            latestVersion: null,
            releaseUrl: null,
            publishedAt: null,
            releaseName: null,
            releaseNotes: null,
            assets: [],
            error: (err as Error).message,
        };
    }
}
