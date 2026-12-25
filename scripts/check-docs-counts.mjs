import {execFileSync} from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

/**
 * check-docs-counts.mjs — the counts-drift guard.
 *
 * docs/_static/counts.json is what the documentation pages quote (settings
 * rows, route counts, test-file counts, ...). It is regenerated at release
 * time by docs/CountDocsStats.py, and nothing re-derived it during builds —
 * the v0.5.0 tree shipped a counts.json that was FIFTEEN routes, thirty-four
 * test files and six settings rows behind the code, and every page that
 * quoted those numbers was wrong with it.
 *
 * This guard recomputes the counts from the tree (the same counter script)
 * and compares them with the committed JSON; any drift fails the gate with
 * the exact delta, so `bun run check` (and therefore CI, which runs exactly
 * that chain) can never again let the pages and the code disagree.
 *
 * Exit 0 = in sync; exit 1 = drift (printed as COUNTS DRIFT with the fix).
 */
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.join(__dirname, "..");
const counter = path.join(repoRoot, "docs", "CountDocsStats.py");
const committedPath = path.join(repoRoot, "docs", "_static", "counts.json");

const py = process.platform === "win32" ? "python" : "python3";
let recounted;
try {
  const out = execFileSync(py, [counter], {cwd: repoRoot, encoding: "utf8", maxBuffer: 16 * 1024 * 1024});
  recounted = JSON.parse(out);
} catch (err) {
  console.error(`[check-docs-counts] could not run docs/CountDocsStats.py (${py}): ${err.message}`);
  process.exit(1);
}
if (!fs.existsSync(committedPath)) {
  console.error("[check-docs-counts] docs/_static/counts.json is missing — run docs/CountDocsStats.py and commit it.");
  process.exit(1);
}
const committed = JSON.parse(fs.readFileSync(committedPath, "utf8"));
// counts.json must be byte-identical on every OS. The counter now pins its
// emitted paths to forward slashes (see docs/CountDocsStats.py), but a JSON
// regenerated on Windows by an older counter would carry native backslashes
// — normalize both sides before comparing so this gate flags COUNT drift,
// never separator cosmetics.
const normalizeSeparators = (value) => {
  if (typeof value === "string") return value.replaceAll("\\", "/");
  if (Array.isArray(value)) return value.map(normalizeSeparators);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, normalizeSeparators(v)]));
  }
  return value;
};
const keys = new Set([...Object.keys(committed), ...Object.keys(recounted)]);
const drift = [];
for (const key of [...keys].sort()) {
  const a = JSON.stringify(normalizeSeparators(committed[key]));
  const b = JSON.stringify(normalizeSeparators(recounted[key]));
  if (a !== b) {
    drift.push(`  ${key}: committed=${a} recounted=${b}`);
  }
}
if (drift.length > 0) {
  console.error("COUNTS DRIFT — the documentation's counts.json no longer matches the tree:");
  for (const line of drift) console.error(line);
  console.error(`Fix: run \`${py} docs/CountDocsStats.py > docs/_static/counts.json\`, then update the pages that quote the changed numbers, and re-run docs/DrawDocsFigures.py when a figure carries them.`);
  process.exit(1);
}
console.log(`[check-docs-counts] in sync (${keys.size} counters).`);
