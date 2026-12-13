#!/usr/bin/env node
/**
 * check-bundle-guard.mjs — #85: the code-splitting guard. The IDE page
 * compiles to one giant client chunk (the 16k-line page + its
 * statically-imported components); the dev-server compile peaked at
 * ~2 GB RSS. This guard FAILS the build when a source file crosses
 * the MONSTER threshold (a new file may not join the top tier) and
 * reports the current top-N so growth is a deliberate, reviewed
 * ratchet (scripts/ratchet-max-lines.mjs owns the eslint side).
 *
 *   bun scripts/check-bundle-guard.mjs
 *
 * Exit 1 when: any file over MONSTER_LIMIT lines exists that is not
 * already in the KNOWN_MONSTERS list (the legacy set under reduction).
 */
import {readFileSync, readdirSync, statSync} from "node:fs";
import {dirname, join, relative, resolve, sep} from "node:path";
import {fileURLToPath} from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The "monster file" threshold — nothing NEW may cross it. */
const MONSTER_LIMIT = 9_000;

/** The legacy monsters (shrinking; a ratchet-down target, never up). */
const KNOWN_MONSTERS = new Set([
    "src/app/ide/page.tsx",
    "src/components/settings-dialog.tsx",
    "src/components/code-viewer.tsx",
    "src/components/folder-tree.tsx",
    "src/components/file-viewer.tsx",
]);

/** Recursively collect source files. */
function collect(dir, out = []) {
    for (const entry of readdirSync(dir)) {
        if (entry === "node_modules" || entry.startsWith(".")) continue;
        const full = join(dir, entry);
        const stats = statSync(full);
        if (stats.isDirectory()) collect(full, out);
        else if (/\.(tsx?|mjs)$/.test(entry)) out.push(full);
    }
    return out;
}

const sources = collect(join(rootDir, "src")).concat(collect(join(rootDir, "e2e")));
const sizes = sources
    // #64 — Windows joins paths with "\" (path.win32.sep) while the
    // KNOWN_MONSTERS keys are "/"-style: normalize to forward slashes
    // so the set matches on every platform (relative() also drops the
    // rootDir prefix without string surgery on separators).
    .map((p) => ({path: relative(rootDir, p).split(sep).join("/"), lines: readFileSync(p, "utf-8").split("\n").length}))
    .sort((a, b) => b.lines - a.lines);

const monsters = sizes.filter((s) => s.lines > MONSTER_LIMIT);
const unknown = monsters.filter((s) => !KNOWN_MONSTERS.has(s.path));

console.log("[bundle-guard] largest source files:");
for (const s of sizes.slice(0, 8)) {
    console.log(`  ${String(s.lines).padStart(7)}  ${s.path}${KNOWN_MONSTERS.has(s.path) ? "  (known monster — shrinking)" : ""}`);
}

if (unknown.length > 0) {
    console.error(`[bundle-guard] FAIL: ${unknown.length} NEW file(s) crossed the ${MONSTER_LIMIT}-line monster threshold:`);
    for (const s of unknown) console.error(`  ${s.lines}  ${s.path}`);
    console.error("[bundle-guard] split the file (extract components/modules) — the build's client chunk and dev-compile RSS grow with every monster.");
    process.exit(1);
}
console.log(`[bundle-guard] OK — no new monsters past ${MONSTER_LIMIT} lines; ${monsters.length} known monster(s) tracked.`);
process.exit(0);
