import {NextResponse} from "next/server";
import pkg from "../../../../package.json";
import {compareVersions, normalizeVersion} from "@/lib/update-check";

/**
 * GET /api/update-check?repo=<owner/name>
 *
 * Server-side proxy for the GitHub releases check — the app's CSP pins
 * connect-src to 'self', so the browser can never call api.github.com
 * directly. This route performs the check with Node's fetch, compares
 * the latest tag against the RUNNING version (package.json), and
 * returns the verdict + release metadata for the reminder toast.
 *
 * Response:
 *   { ok, currentVersion, latestVersion, updateAvailable,
 *     releaseUrl, releaseName, publishedAt, releaseNotes, error }
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The GitHub releases/latest payload this route consumes. */
interface GithubRelease {
    tag_name?: string;
    name?: string;
    html_url?: string;
    published_at?: string;
    body?: string;
}

export async function GET(request: Request) {
    // Repository: query param (the settings field) → the canonical
    // project repo.
    const url = new URL(request.url);
    const fromQuery = (url.searchParams.get("repo") ?? "").trim();
    const fallback = "HossamBalaha/Praxam";
    const raw = fromQuery || fallback;
    const ownerSlashRepo = raw
        .replace(/^https?:\/\/github\.com\//i, "")
        .replace(/^git\+/i, "")
        .replace(/\.git$/i, "")
        .replace(/\/+$/, "");

    if (!/^[\w.-]+\/[\w.-]+$/.test(ownerSlashRepo)) {
        return NextResponse.json(
            {
                ok: false,
                currentVersion: pkg.version,
                latestVersion: null,
                updateAvailable: false,
                releaseUrl: null,
                releaseName: null,
                publishedAt: null,
                releaseNotes: null,
                error: `Invalid repository "${raw}" — expected owner/name.`,
            },
            {status: 400}
        );
    }

    try {
        const res = await fetch(`https://api.github.com/repos/${ownerSlashRepo}/releases/latest`, {
            headers: {
                Accept: "application/vnd.github+json",
                // A UA is required by the GitHub API guidelines.
                "User-Agent": "Praxam-Update-Check",
            },
            cache: "no-store",
        });
        if (res.status === 404) {
            return NextResponse.json({
                ok: false,
                currentVersion: pkg.version,
                latestVersion: null,
                updateAvailable: false,
                releaseUrl: null,
                releaseName: null,
                publishedAt: null,
                releaseNotes: null,
                error: `No published release found on ${ownerSlashRepo} (yet).`,
            });
        }
        if (!res.ok) {
            return NextResponse.json({
                ok: false,
                currentVersion: pkg.version,
                latestVersion: null,
                updateAvailable: false,
                releaseUrl: null,
                releaseName: null,
                publishedAt: null,
                releaseNotes: null,
                error: `GitHub API HTTP ${res.status}.`,
            });
        }
        const release = (await res.json()) as GithubRelease;
        const latestVersion = release.tag_name ? normalizeVersion(release.tag_name) : null;
        if (!latestVersion) {
            return NextResponse.json({
                ok: false,
                currentVersion: pkg.version,
                latestVersion: null,
                updateAvailable: false,
                releaseUrl: null,
                releaseName: null,
                publishedAt: null,
                releaseNotes: null,
                error: "The latest release has no version tag.",
            });
        }
        const notes = (release.body ?? "")
            .split("\n")
            .map((l) => l.trim())
            .filter(Boolean);
        return NextResponse.json({
            ok: true,
            currentVersion: pkg.version,
            latestVersion,
            updateAvailable: compareVersions(latestVersion, pkg.version) > 0,
            releaseUrl: release.html_url ?? `https://github.com/${ownerSlashRepo}/releases/latest`,
            releaseName: release.name ?? null,
            publishedAt: release.published_at ?? null,
            releaseNotes: notes.length > 0 ? notes.slice(0, 6).join("\n") : null,
            error: null,
        });
    } catch (err) {
        return NextResponse.json(
            {
                ok: false,
                currentVersion: pkg.version,
                latestVersion: null,
                updateAvailable: false,
                releaseUrl: null,
                releaseName: null,
                publishedAt: null,
                releaseNotes: null,
                error: `Update check failed: ${(err as Error).message}`,
            },
            {status: 502}
        );
    }
}
