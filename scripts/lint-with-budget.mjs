#!/usr/bin/env node
/**
 * Budget-ratcheted lint runner — the implementation behind
 * `bun run lint`.
 *
 * Reads the warning budget from .lint-warning-budget, then runs eslint
 * with `--max-warnings <budget>` so that: errors always fail, and any
 * warning count above the budget fails. This makes the gate strict for
 * NEW code (zero new warnings allowed) while the recorded legacy debt
 * shrinks over time — see the contract documented in the budget file.
 *
 * `bun run lint:raw` (plain `eslint .`) remains available for humans
 * who want the ungated report while working the debt down.
 */
import {spawnSync} from "node:child_process";
import {existsSync, readFileSync} from "node:fs";
import {dirname, resolve} from "node:path";
import {fileURLToPath} from "node:url";

/** Repository root (this script lives in <root>/scripts/). */
const rootDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** Absolute path of the budget file. */
const budgetPath = resolve(rootDir, ".lint-warning-budget");

/** Absolute path of the local eslint binary. */
const eslintBin = resolve(rootDir, "node_modules", "eslint", "bin", "eslint.js");

/**
 * Resolve the node binary to run eslint under.
 *
 * `bun run lint` executes THIS script under bun, and eslint spawned under
 * bun's node-compat layer dies with SIGKILL (exit 137) on this codebase —
 * so when the current runtime is bun, prefer a real node from PATH (the
 * same interpreter the node_modules/.bin shims shebang to, which is why
 * plain `bun run lint:raw` has always worked). If no node exists, fall
 * back to the current runtime as a last resort.
 */
function resolveRunnerPath() {
  if (!process.execPath.includes("bun")) {
    return process.execPath;
  }
  const probe = spawnSync("node", ["--version"], {encoding: "utf8"});
  if (probe.status === 0) {
    return "node";
  }
  return process.execPath;
}

/**
 * Parse the budget file and return the budget number.
 *
 * The file's last non-empty, non-comment line holds the number; comment
 * lines start with "#". Anything unparsable is a hard error — a broken
 * ratchet must never silently pass.
 */
function readBudget() {
  let raw = "";
  try {
    raw = readFileSync(budgetPath, "utf8");
  } catch {
    console.error(`[lint] cannot read ${budgetPath} — the budget file is required for the ratchet gate.`);
    process.exit(1);
  }
  const lines = raw.split("\n").filter((line) => line.trim() !== "" && !line.trim().startsWith("#"));
  const budget = Number.parseInt(lines[lines.length - 1] ?? "", 10);
  if (!Number.isFinite(budget) || budget < 0) {
    console.error(`[lint] ${budgetPath} does not end in a non-negative integer — fix the budget file.`);
    process.exit(1);
  }
  return budget;
}

// Announce the gate before the eslint report so the first line explains the rule.
const budget = readBudget();
console.log(`[lint] warning budget: ${budget} (errors always fail; warnings fail only above the budget — see .lint-warning-budget)`);

// Run eslint under the resolved runner with the budget cap; the report
// on screen stays the familiar eslint output, summary line included.
// BATCHED MODE (#77): when enabled, each top-level tree runs in its OWN
// eslint process (N small heaps instead of one giant one — `eslint .`
// OOM-kills on 2 GB runners); the exit code is the worst batch's, and
// the batches' announced warnings are SUMMED against the single budget
// — N batches must never open the gate to N×budget warnings (#68).
//
// The batch set = the repo's TS/TSX trees (`eslint .` covers exactly
// these; node_modules/public/python_scripts are ignored by the flat
// config). e2e/ and the root config files are small enough to join the
// LAST batch — they exist everywhere this repo is cloned.
const lintBatches = [
    "src",
    "e2e",
    "scripts",
    "next.config.ts", "playwright.config.ts", "tailwind.config.ts", "vitest.config.ts",
    "eslint.config.mjs", "postcss.config.mjs",
];
const batched = process.env.PRAXAM_LINT_BATCHED === "1";
const runnerPath = resolveRunnerPath();

/**
 * Run ONE eslint invocation over the given target paths.
 *
 * stdout is PIPED (and echoed back to the console below) instead of
 * inherited so the batched mode can COUNT the warnings each report
 * announced (#68); the text on screen is byte-identical either way.
 *
 * maxBuffer is raised from spawnSync's 1 MiB default to 64 MiB so a
 * large report can never kill the runner with ENOBUFS: linting an
 * UNIGNORED build tree once produced a multi-megabyte report whose
 * pipe overflow made spawnSync return error ENOBUFS and fail
 * `bun run check` BEFORE the ignore list was completed (the ignores
 * keep that report from existing; the buffer headroom keeps any
 * future large-but-legitimate report printable instead of crashing).
 */
function runEslint(targets) {
  const invocation = spawnSync(runnerPath, [eslintBin, ...targets, "--max-warnings", String(budget)], {
    cwd: rootDir,
    stdio: ["inherit", "pipe", "inherit"],
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  if (invocation.stdout) process.stdout.write(invocation.stdout);
  return invocation;
}

/**
 * Count the warnings eslint's default (stylish) report announced.
 *
 * The summary line reads "\u2716 3 problems (1 error, 2 warnings)"; with
 * zero problems eslint prints nothing at all. ANSI color codes are
 * stripped first (a piped eslint can still emit them under FORCE_COLOR),
 * and an unparsable non-empty report yields NaN so the caller FAILS
 * CLOSED — a broken ratchet must never silently pass (#68).
 */
function countAnnouncedWarnings(stdoutText) {
  if (!stdoutText || stdoutText.trim() === "") return 0;
  const plain = stdoutText.replace(/\u001B\[[0-9;]*m/g, "");
  const match = plain.match(/\((\d+) errors?, (\d+) warnings?\)/);
  return match ? Number(match[2]) : NaN;
}

let result;
if (batched) {
  console.log("[lint] batched mode (PRAXAM_LINT_BATCHED) — one eslint process per tree (#77).");
  let worstStatus = 0;
  // #68 — every batch carried the FULL budget, so N batches together
  // allowed up to N×budget warnings; the documented contract (header)
  // caps the repo TOTAL. Sum the announced counts and compare the total
  // to the same single budget the unbatched gate enforces.
  let totalWarnings = 0;
  for (const batch of lintBatches) {
    if (!existsSync(resolve(rootDir, batch))) continue;
    console.log(`[lint] batch: ${batch}`);
    const batchResult = runEslint([batch]);
    if (batchResult.error) {
      console.error(`[lint] failed to start eslint for ${batch}: ${batchResult.error.message}`);
      process.exit(1);
    }
    const announced = countAnnouncedWarnings(batchResult.stdout);
    if (!Number.isFinite(announced)) {
      console.error(`[lint] cannot read the warning count from the eslint report for ${batch} — failing closed.`);
      process.exit(1);
    }
    totalWarnings += announced;
    if ((batchResult.status ?? 1) !== 0) worstStatus = batchResult.status ?? 1;
  }
  console.log(`[lint] batched total warnings: ${totalWarnings} (budget: ${budget})`);
  if (totalWarnings > budget) {
    console.error(`[lint] FAIL: the batched total (${totalWarnings}) exceeds the warning budget (${budget}).`);
    console.error("[lint]   run `bun run lint:raw` and fix warnings until the total is below the budget;");
    console.error("[lint]   then lower the number in .lint-warning-budget to the new count (never raise it).");
    process.exit(1);
  }
  result = {status: worstStatus, error: undefined};
} else {
  result = runEslint(["."]);
}

// Propagate spawn failures loudly instead of pretending lint ran.
if (result.error) {
  console.error(`[lint] failed to start eslint: ${result.error.message}`);
  process.exit(1);
}

// Non-zero exit while the summary shows warnings at or under budget means real errors; above budget means new debt. Either way, explain the ratchet.
if (result.status !== 0) {
  console.log("");
  console.log("[lint] gate tripped. Errors always fail. If the failure is the warning cap:");
  console.log("[lint]   1. run `bun run lint:raw` and fix warnings until the total is below the budget;");
  console.log("[lint]   2. lower the number in .lint-warning-budget to the new count (never raise it).");
}
process.exit(result.status ?? 1);
