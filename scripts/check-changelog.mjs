#!/usr/bin/env node
/**
 * check-changelog.mjs — the release-time CHANGELOG cross-check (#100).
 *
 * Validates the canonical Keep-a-Changelog structure this repo now follows:
 *   1. exactly ONE `## [version]` heading per version (no duplicate version
 *      sections — the bug this script pins was 0.4.0 carrying two separate
 *      "### Added" blocks across eleven round-sections);
 *   2. within every version section, at most one `### Added`, `### Changed`,
 *      `### Fixed` and `### Deferred` umbrella (rounds live one level down as
 *      `####` sub-sections);
 *   3. every `### Deferred` bullet follows the machine-checkable shape:
 *      starts with `- Deferred: ` and carries a parenthesized standing
 *      replacement / tracking note — so the release checklist can diff this
 *      list against the issue tracker instead of re-reading prose. The note
 *      is tested on the bullet's LOGICAL text (wrapped continuation lines
 *      are joined first): commit-time formatters hard-wrap prose, and the
 *      note routinely lands past the wrap width on the continuation line;
 *   4. the "Deferred" umbrella exists whenever a version's body mentions a
 *      "Deferred" item (guards against deferrals hiding inside prose).
 *
 * Exit 0 = structure holds; exit 1 = a violation with file:line detail.
 * An optional argv[2] overrides the changelog path (defaults to the repo's
 * root CHANGELOG.md) so the checks can be exercised against fixtures.
 */
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {dirname, join, resolve} from "node:path";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const changelogPath = process.argv[2] ? resolve(process.argv[2]) : join(root, "CHANGELOG.md");
const text = readFileSync(changelogPath, "utf8");
const lines = text.split("\n");

const problems = [];

/** Split into version sections: {version, startLine, endLine, body} */
const sections = [];
let current = null;
for (let i = 0; i < lines.length; i++) {
    const versionMatch = lines[i].match(/^## \[([^\]]+)\]/);
    if (versionMatch) {
        if (current) current.endLine = i;
        current = {version: versionMatch[1], startLine: i, endLine: lines.length, body: []};
        sections.push(current);
    } else if (/^## /.test(lines[i])) {
        // Any other H2 (e.g. "## Previous releases") ENDS the current
        // version section — its trailing bullets are not part of it.
        current = null;
    } else if (current) {
        current.body.push({text: lines[i], line: i + 1});
    }
}

// 1. One heading per version.
const seen = new Map();
for (const section of sections) {
    if (seen.has(section.version)) {
        problems.push(`line ${section.startLine + 1}: duplicate version section "## [${section.version}]" (first at line ${seen.get(section.version) + 1})`);
    } else {
        seen.set(section.version, section.startLine);
    }
}

const UMBRELLAS = ["Added", "Changed", "Fixed", "Deprecated", "Removed", "Security", "Deferred"];

for (const section of sections) {
    // Skip the pointer sections ("Previous releases" has no version match anyway).
    if (!/^\d/.test(section.version) && section.version !== "Unreleased") continue;

    // 2. One umbrella of each type per version.
    const umbrellaCounts = new Map();
    let deferredStart = -1;
    for (const entry of section.body) {
        const umbrellaMatch = entry.text.match(/^### ([A-Za-z]+)/);
        if (umbrellaMatch) {
            const kind = umbrellaMatch[1];
            umbrellaCounts.set(kind, (umbrellaCounts.get(kind) ?? 0) + 1);
            if (kind === "Deferred") deferredStart = entry.line;
        }
    }
    for (const [kind, count] of umbrellaCounts) {
        if (UMBRELLAS.includes(kind) && count > 1) {
            problems.push(`version [${section.version}]: ${count} "### ${kind}" umbrellas — merge into one (rounds belong under "####" sub-sections)`);
        }
    }

    // 3. Deferred bullet shape.
    if (deferredStart > 0) {
        let inDeferred = false;
        let bullets = 0;
        let currentBullet = null; // {line, text} — text joins wrapped continuation lines
        const flushBullet = () => {
            if (!currentBullet) return;
            bullets++;
            if (!currentBullet.text.startsWith("- Deferred: ")) {
                problems.push(`line ${currentBullet.line}: Deferred bullet must start with "- Deferred: " (got: "${currentBullet.text.slice(0, 60)}…")`);
            }
            // The note regex runs on the LOGICAL bullet text: a formatter's
            // hard wrap moves the parenthetical onto a continuation line, and
            // the note's PRESENCE — not its column position — is the contract.
            if (!/\(.*\)|—/.test(currentBullet.text)) {
                problems.push(`line ${currentBullet.line}: Deferred bullet carries no parenthesized tracking/standing-replacement note`);
            }
            currentBullet = null;
        };
        for (const entry of section.body) {
            if (entry.line === deferredStart) { inDeferred = true; continue; }
            if (inDeferred && /^(## |### )/.test(entry.text)) break;
            if (inDeferred && entry.text.startsWith("- ")) {
                flushBullet();
                currentBullet = {line: entry.line, text: entry.text};
            } else if (inDeferred && currentBullet && entry.text.trim()) {
                currentBullet.text += " " + entry.text.trim();
            }
        }
        flushBullet();
        if (bullets === 0) {
            problems.push(`version [${section.version}]: "### Deferred" section exists but lists no bullets`);
        }
    }

    // 4. A body that mentions Deferred items must have the umbrella.
    const mentionsDeferred = section.body.some((e) => /- \*\*Deferred\b/.test(e.text));
    if (mentionsDeferred && deferredStart < 0) {
        problems.push(`version [${section.version}]: the body mentions Deferred items but has no "### Deferred" section — extract them`);
    }
}

if (problems.length > 0) {
    console.error(`[check-changelog] ${changelogPath}: ${problems.length} structural problem(s):`);
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
}
console.log(`[check-changelog] ${changelogPath}: structure holds (${sections.length} version section(s), one umbrella per type, Deferred bullets machine-checkable).`);
