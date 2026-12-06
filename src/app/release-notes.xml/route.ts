import {readFile} from "node:fs/promises";
import {join} from "node:path";

/**
 * GET /release-notes.xml — the RSS 2.0 feed of the release notes.
 *
 * The repository-root CHANGELOG.md is the single source of truth: the
 * route reads it with node:fs AT BUILD TIME (force-static means the
 * XML is prerendered — there is no runtime filesystem access) and
 * emits one <item> per "## [version] - date" release. ZERO entries
 * are hardcoded; the /release-notes page renders the same file.
 *
 * Valid RSS 2.0: the channel carries title/link/description, and each
 * item a title, link (the GitHub release tag), an RFC 822 pubDate
 * built with toUTCString(), a permalink guid, and a plain-text
 * description (the first ~3 entries joined, capped at 240 characters)
 * with &, < and > properly escaped.
 */

/** Prerendered at build time — the CHANGELOG.md read happens then. */
export const dynamic = "force-static";

/** The canonical repository — the channel link and the item links. */
const REPO_URL = "https://github.com/HossamBalaha/Praxam";

/** One release section: a "### Heading" plus its "- " bullet entries. */
interface ReleaseSection {
    heading: string;
    entries: string[];
}

/** One release: a "## [version] - date" heading plus its sections. */
interface Release {
    version: string;
    date: string;
    sections: ReleaseSection[];
}

/** Escape the XML-special characters (attributes and text alike). */
function escapeXml(value: string): string {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
}

/** Strip markdown emphasis — "**bold**" becomes plain text; backticks
 * stay as plain literal characters (valid in XML). */
function cleanEntryText(raw: string): string {
    return raw.replace(/\*\*/g, "").trim();
}

/** Parse the Keep-a-Changelog format minimally: split on
 * /^## \[(.+?)\] - (\d{4}-\d{2}-\d{2})/ release headings, then collect
 * each "### Section" with its "- " entries until the next ## or ###. */
function parseChangelog(raw: string): Release[] {
    const releases: Release[] = [];
    let current: Release | null = null;
    let currentSection: ReleaseSection | null = null;

    for (const line of raw.split("\n")) {
        // "## [0.3.0] - 2026-12-04" — a new release starts here.
        const releaseMatch = /^## \[(.+?)] - (\d{4}-\d{2}-\d{2})/.exec(line);
        if (releaseMatch) {
            current = {version: releaseMatch[1], date: releaseMatch[2], sections: []};
            releases.push(current);
            currentSection = null;
            continue;
        }

        // "### Added" — a section heading inside the current release.
        const sectionMatch = /^### (.+)$/.exec(line);
        if (sectionMatch && current) {
            currentSection = {heading: sectionMatch[1].trim(), entries: []};
            current.sections.push(currentSection);
            continue;
        }

        // "- entry" — a bullet of the current section (until the next
        // ## or ### resets the context above).
        if (current && currentSection && line.startsWith("- ")) {
            currentSection.entries.push(cleanEntryText(line.slice(2)));
        }
    }

    return releases;
}

/** A plain-text summary of a release: its first ~3 entries joined,
 * capped at 240 characters (section headings are the fallback when a
 * release carries no bullets). */
function releaseSummary(release: Release): string {
    const entries = release.sections.flatMap((section) => section.entries).slice(0, 3);
    const text = entries.length > 0
        ? entries.join(" ")
        : release.sections.map((section) => section.heading).join(", ");
    if (text.length <= 240) {
        return text;
    }
    return `${text.slice(0, 240).trimEnd()}…`;
}

/** Build one <item> block for a release. */
function releaseItemXml(release: Release): string {
    const link = `${REPO_URL}/releases/tag/v${release.version}`;
    const pubDate = new Date(`${release.date}T00:00:00Z`).toUTCString();
    return [
        "        <item>",
        `            <title>Praxam ${escapeXml(release.version)}</title>`,
        `            <link>${link}</link>`,
        `            <pubDate>${pubDate}</pubDate>`,
        `            <guid isPermaLink="true">${link}</guid>`,
        `            <description>${escapeXml(releaseSummary(release))}</description>`,
        "        </item>",
    ].join("\n");
}

export async function GET() {
    // The single source of truth, read once at build time.
    const raw = await readFile(join(process.cwd(), "CHANGELOG.md"), "utf8");
    const releases = parseChangelog(raw);

    const xml = [
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
        "<rss version=\"2.0\">",
        "    <channel>",
        "        <title>Praxam release notes</title>",
        `        <link>${REPO_URL}</link>`,
        `        <description>The dated changelog of Praxam, the browser and desktop polyglot IDE (Python first, plus 29 more languages) — every release, parsed straight from CHANGELOG.md.</description>`,
        "        <language>en-us</language>",
        ...releases.map((release) => releaseItemXml(release)),
        "    </channel>",
        "</rss>",
    ].join("\n");

    return new Response(xml, {
        headers: {
            "Content-Type": "application/rss+xml; charset=utf-8",
        },
    });
}
