#!/usr/bin/env node
/**
 * sync-citation.mjs — #93: the CITATION.cff version must stay in lock
 * step with package.json; hand-syncing drifted the moment a release
 * slipped. This script reads package.json's version + date and
 * rewrites CITATION.cff's `version:` and `date-released:` fields; run
 * from the release checklist (and CI --check mode) it FAILS when the
 * files disagree, so a tag can never ship with a stale citation.
 *
 *   bun scripts/sync-citation.mjs          # sync package.json -> CITATION.cff
 *   bun scripts/sync-citation.mjs --check  # CI: exit 1 when out of sync
 */
import {readFileSync, writeFileSync} from "node:fs";
import {dirname, resolve} from "node:path";
import {fileURLToPath} from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(resolve(rootDir, "package.json"), "utf-8"));
const citationPath = resolve(rootDir, "CITATION.cff");
const checkOnly = process.argv.includes("--check");

const version = String(pkg.version ?? "").trim();
if (!/^\d+\.\d+\.\d+/.test(version)) {
    console.error(`[citation] package.json carries no semver version ("${version}").`);
    process.exit(1);
}
// The release date: package.json has no date field, so the citation's
// existing date-released is PRESERVED unless it is missing — the sync
// contract here is the VERSION (the thing that drifted); the date is
// written by the release checklist itself.
const citation = readFileSync(citationPath, "utf-8");
const currentVersion = (citation.match(/^version:\s*(.+)$/m)?.[1] ?? "").trim();
const hasDate = /^date-released:/m.test(citation);
const today = new Date().toISOString().slice(0, 10);

if (currentVersion === version) {
    console.log(`[citation] CITATION.cff is in sync (v${version}).`);
    process.exit(0);
}
if (checkOnly) {
    console.error(`[citation] OUT OF SYNC: package.json is v${version} but CITATION.cff says v${currentVersion}.`);
    console.error("[citation] run `bun scripts/sync-citation.mjs` and commit the result before tagging.");
    process.exit(1);
}
let next = citation.replace(/^version:\s*.+$/m, `version: ${version}`);
if (!hasDate) {
    next = next.replace(/^cff-version:/m, `cff-version:`) + `\ndate-released: ${today}\n`;
}
writeFileSync(citationPath, next, "utf-8");
console.log(`[citation] CITATION.cff updated to v${version}.`);
