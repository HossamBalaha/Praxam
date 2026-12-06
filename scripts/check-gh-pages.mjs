#!/usr/bin/env node
/**
 * check-gh-pages — the GitHub Pages bundle validator.
 *
 * Runs INSIDE the gh-pages workflow (and locally via
 * `node scripts/check-gh-pages.mjs out`) right after the site export
 * (scripts/build-site-export.mjs) is assembled and BEFORE it is
 * uploaded: a broken site (a missing asset, a dead local link, an
 * http:// link that trips mixed-content on the https-only GitHub Pages
 * host) must fail the deploy loudly instead of shipping to the public
 * URL.
 *
 * What it checks, in order:
 *   1. `<dir>/index.html` exists and is non-empty.
 *   2. Every `href="…"` / `src="…"` in every *.html file:
 *        • a LOCAL reference (./…, ../…, or a bare path) resolves to
 *          a real file on disk — no 404s on the published page;
 *        • an EXTERNAL reference is https:// — GitHub Pages serves
 *          https, and an http:// subresource dies as mixed content.
 *   3. The site-export bundle shape: `.nojekyll` exists (without it
 *      Jekyll silently deletes the `_next/` asset directory — the
 *      underscore is a Jekyll special) and `_next/` itself exists
 *      (the export's JS/CSS chunks actually made it into the bundle).
 *
 * Exit code 0 = the bundle may ship; 1 = it must not.
 */

import { readdirSync, readFileSync, statSync, existsSync } from "node:fs";
import path from "node:path";

const siteDir = process.argv[2] ?? "out";
// The deploy's base path (a GitHub Pages PROJECT site serves under
// /<repo-name>/). Absolute in-page references carry it; strip it before
// resolving against the bundle. Optional: --basePath /Praxam.
const baseArgIdx = process.argv.indexOf("--basePath");
const basePath =
    baseArgIdx !== -1 && process.argv[baseArgIdx + 1]
        ? process.argv[baseArgIdx + 1].replace(/\/+$/, "")
        : "";

/** Recursively list every file under a directory. */
function walk(dir) {
    const out = [];
    for (const entry of readdirSync(dir, {withFileTypes: true})) {
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) out.push(...walk(full));
        else out.push(full);
    }
    return out;
}

/** Resolve a LOCAL reference against the bundle: absolute refs strip
 * the base path (the bundle IS the base path's document root), then
 * directory-style URLs (trailing slash) resolve to index.html. */
function resolvesInBundle(fromFile, ref) {
    let p = ref;
    if (p.startsWith("/")) {
        if (basePath && p.startsWith(`${basePath}/`)) p = p.slice(basePath.length);
        else if (p === basePath) p = "/";
        const resolved = path.resolve(siteDir, `.${p}`);
        if (existsSync(resolved)) return true;
        // Directory-style URL (trailing slash) → the index inside it.
        return existsSync(path.join(resolved.endsWith("/") ? resolved : `${resolved}/`, "index.html")) ||
            existsSync(`${resolved}/index.html`);
    }
    const resolved = path.resolve(path.dirname(fromFile), ref);
    if (existsSync(resolved)) return true;
    // A directory link (…/tour/) or an extension-less link both mean
    // the index document inside.
    return existsSync(`${resolved.replace(/\/+$/, "")}/index.html`);
}

const problems = [];
const notes = [];

// 1 — the entrypoint.
const indexPath = path.join(siteDir, "index.html");
if (!existsSync(indexPath) || statSync(indexPath).size === 0) {
    console.error(`[gh-pages] FAIL: ${indexPath} is missing or empty.`);
    process.exit(1);
}

// 2 — every link/asset reference in every shipped HTML file.
const htmlFiles = walk(siteDir).filter((f) => f.endsWith(".html"));
let localChecked = 0;
let externalChecked = 0;
for (const file of htmlFiles) {
    const html = readFileSync(file, "utf8");
    const refs = [...html.matchAll(/(?:href|src)\s*=\s*"([^"]+)"/g)].map((m) => m[1]);
    for (const ref of refs) {
        // Anchors, data: URLs and the page itself never fetch anything.
        if (ref.startsWith("#") || ref.startsWith("data:")) continue;
        // Fragment-suffixed AND query-suffixed links (the templates page
        // deep-links /ide/?template=<id>) — strip both before resolving.
        const noHash = ref.split(/[?#]/)[0];
        if (!noHash) continue;
        if (/^https?:\/\//i.test(noHash)) {
            externalChecked += 1;
            if (noHash.toLowerCase().startsWith("http://")) {
                problems.push(`${path.relative(siteDir, file)}: http:// link "${ref}" — GitHub Pages is https-only (mixed content).`);
            }
            continue;
        }
        if (/^[a-z][a-z0-9+.-]*:/i.test(noHash)) continue; // mailto:, tel:, …
        localChecked += 1;
        if (!resolvesInBundle(file, noHash)) {
            problems.push(`${path.relative(siteDir, file)}: local reference "${ref}" does not exist in the bundle.`);
        }
    }
}

// 3 — the site-export bundle shape: .nojekyll (Jekyll would delete
// _next/ otherwise) and the _next/ chunks directory itself.
if (!existsSync(path.join(siteDir, ".nojekyll"))) {
    problems.push(".nojekyll is missing — GitHub Pages runs the bundle through Jekyll, which silently deletes the _next/ asset directory.");
} else {
    notes.push(".nojekyll present");
}
if (!existsSync(path.join(siteDir, "_next"))) {
    problems.push("The _next/ asset directory is missing — the export's JS/CSS chunks did not make it into the bundle.");
} else {
    notes.push(`_next/: ${walk(path.join(siteDir, "_next")).length} file(s)`);
}

console.log(`[gh-pages] bundle: ${htmlFiles.length} HTML file(s), ${localChecked} local reference(s), ${externalChecked} external link(s) checked.`);
for (const note of notes) console.log(`[gh-pages] ${note}`);

if (problems.length > 0) {
    console.error(`[gh-pages] FAIL: ${problems.length} problem(s) — the page was NOT uploaded:`);
    for (const problem of problems) console.error(`  - ${problem}`);
    process.exit(1);
}
console.log("[gh-pages] OK — the bundle may ship.");
