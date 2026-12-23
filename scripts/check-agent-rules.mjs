#!/usr/bin/env node
/**
 * check-agent-rules.mjs — the pre-commit gate behind the "Next.js
 * Agent Rules Suppression Enforcement" feature.
 *
 * next.config.ts deliberately sets `agentRules: false` (Next 16
 * otherwise auto-generates an AGENTS.md in the repo root on every dev
 * run, and Praxam's contributor guidance lives in CONTRIBUTING.md and
 * the docs tree — the stray generated file kept reappearing). This
 * script makes that suppression ENFORCED:
 *
 *   (a) next.config.ts must carry the literal `agentRules: false` —
 *       a missing flag, or any other value, fails (comments do not
 *       count: they are stripped before the check);
 *   (b) no file named AGENTS.md may exist anywhere in the worktree
 *       (node_modules, .next, .dist-desktop, .git and dist* directories
 *       are excluded from the walk — they carry third-party files the
 *       repo does not own);
 *   (c) every failure prints its precise remediation lines and the
 *       run exits 1 (exit 0 = the repo holds).
 *
 * The repo root is resolved from THIS FILE's location (the script
 * lives at <root>/scripts/), never from the working directory — the
 * pre-commit hook and the unit-test fixtures both spawn it from
 * arbitrary cwd values.
 */
import {readFileSync, readdirSync} from "node:fs";
import {dirname, join, relative} from "node:path";
import {fileURLToPath} from "node:url";

// The repository root (this script lives in <root>/scripts/).
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

// The config file the agentRules flag lives in.
const configPath = join(repoRoot, "next.config.ts");

// Directories the AGENTS.md walk never enters (build outputs and the
// dependency tree; ".dist-desktop" is the dotted build-output twin the
// dist* prefix rule cannot see).
const excludedDirs = new Set(["node_modules", ".next", ".dist-desktop", ".git"]);

/** Whether one directory name is excluded from the walk (the fixed
 *  set above plus every dist* build-output directory). */
function IsExcludedDir(name) {
  return excludedDirs.has(name) || name.startsWith("dist");
}

/** Strip block comments (slash-star spans) and // line tails so a
 *  flag mentioned only inside a comment cannot satisfy the check. */
function StripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((line) => line.replace(/\/\/.*$/, ""))
    .join("\n");
}

/** Read next.config.ts and collect every ACTIVE `agentRules: <value>`
 *  occurrence (quoted keys count too). Returns null when the file is
 *  missing or unreadable. */
function ReadConfigFlagValues() {
  let text;
  try {
    text = readFileSync(configPath, "utf8");
  } catch {
    return null;
  }
  const stripped = StripComments(text);
  const values = [];
  for (const match of stripped.matchAll(/(?:^|[^\w$.])agentRules\s*:\s*([^,}\n]+)/g)) {
    values.push(match[1].trim());
  }
  return values;
}

/** Walk the worktree for stray AGENTS.md files, skipping the excluded
 *  directories. Unreadable directories are skipped and symlinks are
 *  never followed (no cycles, no escapes). */
function FindAgentsFiles(dir, found) {
  let entries;
  try {
    entries = readdirSync(dir, {withFileTypes: true});
  } catch {
    return;
  }
  for (const entry of entries) {
    if (entry.isDirectory()) {
      if (IsExcludedDir(entry.name)) continue;
      FindAgentsFiles(join(dir, entry.name), found);
    } else if (entry.isFile() && entry.name === "AGENTS.md") {
      found.push(join(dir, entry.name));
    }
  }
}

// Every failure line, printed with its remediation at the end.
const failures = [];

// (a) next.config.ts must set agentRules: false — and nothing else.
const flagValues = ReadConfigFlagValues();
if (flagValues === null) {
  failures.push(
    "[agent-rules] FAILED: next.config.ts is missing or unreadable, so agentRules cannot be verified.",
    "[next.config.ts] The agentRules suppression lives in the Next config.",
    "  Remediation: restore next.config.ts and keep the line:  agentRules: false,",
    "  Remediation: the flag must be exactly `false` — Next 16 otherwise regenerates AGENTS.md in the repo root on every dev run."
  );
} else if (flagValues.length === 0) {
  failures.push(
    "[agent-rules] FAILED: next.config.ts does not set agentRules: false.",
    "[next.config.ts] The agentRules flag is missing entirely (a comment mentioning it does not count).",
    "  Remediation: open next.config.ts and add the line:  agentRules: false,",
    "  Remediation: the flag must be exactly `false` — Next 16 otherwise regenerates AGENTS.md in the repo root on every dev run."
  );
} else {
  for (const value of flagValues) {
    if (value !== "false") {
      failures.push(
        `[agent-rules] FAILED: next.config.ts sets agentRules to \`${value}\` instead of \`false\`.`,
        `[next.config.ts] The agentRules flag must be exactly \`false\` (found \`${value}\`).`,
        "  Remediation: open next.config.ts and change the line to:  agentRules: false,",
        "  Remediation: any other value lets Next 16 regenerate AGENTS.md in the repo root on every dev run."
      );
    }
  }
}

// (b) no AGENTS.md may exist anywhere in the worktree.
const agentsFiles = [];
FindAgentsFiles(repoRoot, agentsFiles);
if (agentsFiles.length > 0) {
  const relPaths = agentsFiles.map((p) => relative(repoRoot, p) || p).join(", ");
  failures.push(
    `[agent-rules] FAILED: stray AGENTS.md file(s) present: ${relPaths}.`,
    "[AGENTS.md] Praxam's contributor guidance lives in CONTRIBUTING.md and the docs tree — the Next 16 generated file is not wanted here.",
    "  Remediation: delete the file(s) listed above (git rm <path>).",
    "  Remediation: keep next.config.ts's agentRules: false so the file never regenerates."
  );
}

// (c) the verdict — precise remediation lines, exit 1 on any failure.
if (failures.length > 0) {
  for (const line of failures) console.error(line);
  process.exit(1);
}
console.log("[agent-rules] ok — next.config.ts sets agentRules: false and no AGENTS.md exists anywhere in the worktree.");
process.exit(0);
