#!/usr/bin/env node
/**
 * ratchet-max-lines.mjs — the autofix companion for the max-lines
 * ratchets (#90). The ESLint max-lines rules pin each guarded file's
 * CURRENT line count so new growth fails the lint gate; every legit
 * growth needed a MANUAL budget edit, which reviewers forgot as often
 * as they remembered.
 *
 *   bun scripts/ratchet-max-lines.mjs           # bump every failing file's cap to its current count
 *   bun scripts/ratchet-max-lines.mjs --check   # CI mode: list files OVER their cap, exit 1 (no writes)
 *
 * The direction is one-way by design: caps only ever go UP to the
 * current size (a shrunk file keeps its smaller cap — shrinkage is
 * free, growth costs a ratchet entry in the commit).
 */
import {readFileSync, writeFileSync} from "node:fs";
import {dirname, resolve} from "node:path";
import {fileURLToPath} from "node:url";

const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const eslintConfigPath = resolve(rootDir, "eslint.config.mjs");
const checkOnly = process.argv.includes("--check");

const configText = readFileSync(eslintConfigPath, "utf-8");

/** One per-file max-lines override block: path + cap. */
const overrides = [];
const lines = configText.split("\n");
for (let i = 0; i < lines.length; i++) {
    if (!/^\s*files:\s*\[/.test(lines[i])) continue;
    // Walk this override's block for its max-lines rule. Each override
    // owns exactly ONE rules object on ONE line, in the shape the
    // config actually writes:
    //   rules: {"max-lines": ["error", {max: N}]},
    // so the walk stops at the first max-lines key it meets — a cap
    // line is captured, a `"max-lines": "off"` line ends the walk with
    // nothing to ratchet, and the NEXT override's `files:` line is the
    // hard boundary (the old 40-line window could bleed into a
    // neighbor's block and its `\[\s*max-lines` regex never matched
    // this tuple shape at all — the check parsed 0 overrides and
    // always reported "holds").
    for (let j = i + 1; j < lines.length; j++) {
        if (/^\s*files:\s*\[/.test(lines[j])) break; // next override
        const cap = lines[j].match(
            /"max-lines"\s*:\s*\[\s*"error"\s*,\s*\{\s*max\s*:\s*(\d+)/
        );
        if (cap) {
            // The files array sits between i and j.
            const fileMatches = lines.slice(i, j).join("\n").match(/"([^"]+\.(?:tsx?|mjs))"/g);
            if (fileMatches) {
                for (const raw of fileMatches) {
                    overrides.push({file: raw.slice(1, -1), cap: Number(cap[1]), capLine: j});
                }
            }
            i = j; // continue the outer scan after this rules line
            break;
        }
        if (/"max-lines"/.test(lines[j])) break; // "off" — no cap here
    }
}

let ratcheted = 0;
const overCap = [];
for (const entry of overrides) {
    let count;
    try {
        count = readFileSync(resolve(rootDir, entry.file), "utf-8").split("\n").length;
    } catch {
        continue; // a config entry for a removed file — eslint flags it separately
    }
    if (count > entry.cap) {
        overCap.push(`${entry.file}: ${count} lines > cap ${entry.cap}`);
        if (!checkOnly) {
            // Bump the cap on its exact line (the digits inside the
            // ["error", {max: N}] tuple on that line).
            const target = lines[entry.capLine];
            const bumped = target.replace(
                /("max-lines"\s*:\s*\[\s*"error"\s*,\s*\{\s*max\s*:\s*)\d+/,
                `$1${count}`
            );
            if (bumped !== target) {
                lines[entry.capLine] = bumped;
                ratcheted += 1;
            }
        }
    }
}

if (checkOnly) {
    if (overrides.length === 0) {
        // The old parser's failure mode: 0 overrides parsed means the
        // check says "holds" about NOTHING — fail loudly instead so a
        // config-shape drift can never silence the ratchet again.
        console.error("[ratchet] parsed 0 max-lines overrides from eslint.config.mjs — the config's override shape changed; fix the parser.");
        process.exit(1);
    }
    if (overCap.length > 0) {
        console.error(`[ratchet] ${overCap.length} file(s) over their max-lines cap:`);
        for (const line of overCap) console.error(`  ${line}`);
        console.error("[ratchet] run `bun scripts/ratchet-max-lines.mjs` locally and commit the new caps.");
        process.exit(1);
    }
    console.log("[ratchet] every max-lines cap holds. No action needed.");
    process.exit(0);
}

if (ratcheted > 0) {
    writeFileSync(eslintConfigPath, lines.join("\n"), "utf-8");
    console.log(`[ratchet] bumped ${ratcheted} max-lines cap(s) to the current counts:`);
    for (const line of overCap) console.log(`  ${line}`);
} else {
    console.log("[ratchet] every cap already holds — nothing to bump.");
}
process.exit(0);
