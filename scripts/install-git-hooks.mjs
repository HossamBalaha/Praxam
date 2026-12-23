#!/usr/bin/env node
/**
 * install-git-hooks.mjs — the one-time, IDEMPOTENT installer behind the
 * "Next.js Agent Rules Suppression Enforcement" feature.
 *
 * Writes the repo's pre-commit hook so every commit runs the
 * agent-rules gate (scripts/check-agent-rules.mjs):
 *
 *   ▸ when a .git directory (or a .git worktree pointer file) exists,
 *     the hook lands at .git/hooks/pre-commit — or, when core.hooksPath
 *     is configured, at <hooksPath>/pre-commit instead. The repository's
 *     own .git/config is read FIRST (no git binary needed, deterministic
 *     under tests); a `git config --get core.hooksPath` probe follows
 *     for the global/system scopes that file cannot see;
 *   ▸ the write is IDEMPOTENT: an already-correct hook is left alone
 *     (and reported); a different one is replaced;
 *   ▸ when there is no git repository at all (source exports, the
 *     release tarball) the script no-ops with a friendly line — the
 *     package.json `prepare` script runs it on every `bun install`,
 *     which must never fail on a git-less machine. The same friendly
 *     no-op applies when git is absent entirely: nothing can be
 *     installed for git that is not there.
 *
 * The hook content is exactly two lines — the sh shebang and the exec
 * of the gate (git runs hooks from the working-tree root, so the
 * relative scripts/ path holds):
 *
 *   #!/bin/sh
 *   exec node scripts/check-agent-rules.mjs "$@"
 */
import {execSync} from "node:child_process";
import {chmodSync, mkdirSync, readFileSync, statSync, writeFileSync} from "node:fs";
import {dirname, isAbsolute, join, resolve} from "node:path";
import {fileURLToPath} from "node:url";

// The repository root (this script lives in <root>/scripts/).
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

// The hook file this installer owns.
const hookFilename = "pre-commit";

// The exact hook content — byte-stable so idempotency can compare.
const hookContent = "#!/bin/sh\nexec node scripts/check-agent-rules.mjs \"$@\"\n";

/** Resolve the .git entry: a plain directory (normal clone) or a
 *  pointer file (worktree / submodule: "gitdir: <path>"). Returns null
 *  when neither exists (no git repository at this root). */
function ResolveGitDir() {
  const dotGit = join(repoRoot, ".git");
  let stats;
  try {
    stats = statSync(dotGit);
  } catch {
    return null;
  }
  if (stats.isDirectory()) return dotGit;
  if (stats.isFile()) {
    try {
      const text = readFileSync(dotGit, "utf8");
      const match = text.match(/^gitdir:\s*(\S+)/m);
      if (match) return match[1];
    } catch {
      return null;
    }
  }
  return null;
}

/** Read core.hooksPath from the repository's own .git/config — no git
 *  binary needed (and fully deterministic under tests). Returns "" when
 *  the key is absent or the config is unreadable. */
function ReadLocalHooksPath(gitDir) {
  try {
    const text = readFileSync(join(gitDir, "config"), "utf8");
    let section = "";
    for (const rawLine of text.split("\n")) {
      const line = rawLine.trim();
      const sectionMatch = line.match(/^\[([^\]]+)\]$/);
      if (sectionMatch) {
        section = sectionMatch[1].toLowerCase();
        continue;
      }
      if (section === "core") {
        const hookMatch = line.match(/^hooksPath\s*=\s*(\S+)$/i);
        if (hookMatch) return hookMatch[1];
      }
    }
  } catch {
    return "";
  }
  return "";
}

/** Ask the git binary for core.hooksPath — covers the global and
 *  system scopes a plain .git/config read cannot see. Returns "" when
 *  git is absent (ENOENT) or the key is unset (nonzero exit). */
function ProbeGitHooksPath() {
  try {
    const out = execSync("git config --get core.hooksPath", {cwd: repoRoot, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"]});
    return out.trim();
  } catch {
    return "";
  }
}

// No .git at all (source export, release tarball, git absent) — a
// friendly no-op; `bun install` must never fail here.
const gitDir = ResolveGitDir();
if (!gitDir) {
  console.log(`[install-git-hooks] no git repository at ${repoRoot} — nothing to install (this is fine for source exports).`);
  process.exit(0);
}

// Resolve the hooks directory: the repository's core.hooksPath first
// (honor it when set — relative paths resolve against the repo root,
// exactly like git), the git binary's answer second (global scope),
// the default .git/hooks last.
const localHooksPath = ReadLocalHooksPath(gitDir);
const hooksPath = localHooksPath !== "" ? localHooksPath : ProbeGitHooksPath();
let hooksDir;
if (hooksPath === "") {
  hooksDir = join(gitDir, "hooks");
} else if (isAbsolute(hooksPath)) {
  hooksDir = hooksPath;
} else {
  hooksDir = resolve(repoRoot, hooksPath);
}

// Write the hook idempotently: the hooks directory may not exist yet
// (a custom hooksPath), then compare-or-write.
mkdirSync(hooksDir, {recursive: true});
const hookFile = join(hooksDir, hookFilename);
let existing = null;
try {
  existing = readFileSync(hookFile, "utf8");
} catch {
  existing = null;
}
if (existing === hookContent) {
  console.log(`[install-git-hooks] ${hookFile} is already up to date — nothing to do.`);
  process.exit(0);
}
writeFileSync(hookFile, hookContent, {encoding: "utf8", mode: 0o755});
// writeFileSync only applies the mode at creation — chmod keeps a
// replaced pre-existing file executable too.
chmodSync(hookFile, 0o755);
console.log(`[install-git-hooks] wrote ${hookFile} (runs node scripts/check-agent-rules.mjs on every commit).`);
process.exit(0);
