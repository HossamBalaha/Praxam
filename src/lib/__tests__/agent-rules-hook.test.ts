/**
 * agent-rules-hook.test.ts — the pre-commit gate behind the "Next.js
 * Agent Rules Suppression Enforcement" feature, exercised END-TO-END:
 * the tests spawn `node scripts/check-agent-rules.mjs` (and the hook
 * installer) inside temp fixture trees that carry the REAL
 * next.config.ts and the REAL scripts, so what is asserted is exactly
 * the code a commit runs.
 *
 *  1. PASS — the real next.config.ts (agentRules: false present) and
 *     no AGENTS.md anywhere: exit 0.
 *  2. FAIL — an AGENTS.md present (root or nested): exit 1 with the
 *     precise remediation lines; files under excluded directories
 *     (node_modules, dist*, .dist-desktop, .next) are ignored by the walk.
 *  3. FAIL — the flag missing, set to something else, or mentioned
 *     only in a comment: exit 1.
 *  4. The installer — friendly no-op with no .git; core.hooksPath is
 *     honored; the second run is a byte-identical idempotent no-op.
 */
import {execFile} from "node:child_process";
import {cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {promisify} from "node:util";
import {afterEach, describe, expect, it} from "vitest";

const execFileAsync = promisify(execFile);

// The repository root (this file lives at src/lib/__tests__/).
const testsDir = fileURLToPath(new URL(".", import.meta.url));
const repoRoot = resolve(testsDir, "../../..");

/** The temp fixture trees created so far (removed after each test). */
const fixtures: string[] = [];

/** Build a fixture tree: the REAL next.config.ts and the REAL scripts
 *  copied to their in-repo relative locations, so a spawn from the
 *  fixture exercises the exact shipped code. */
function MakeFixtureTree(): string {
  const dir = mkdtempSync(join(tmpdir(), "praxam-agent-rules-"));
  mkdirSync(join(dir, "scripts"), {recursive: true});
  cpSync(join(repoRoot, "next.config.ts"), join(dir, "next.config.ts"));
  cpSync(join(repoRoot, "scripts", "check-agent-rules.mjs"), join(dir, "scripts", "check-agent-rules.mjs"));
  cpSync(join(repoRoot, "scripts", "install-git-hooks.mjs"), join(dir, "scripts", "install-git-hooks.mjs"));
  fixtures.push(dir);
  return dir;
}

/** Spawn a script inside a fixture tree and normalize the outcome
 *  (execFile rejects on any nonzero exit — that rejection IS the
 *  assertion material for the FAIL cases). */
async function RunScript(fixture: string, script: string): Promise<{code: number; stdout: string; stderr: string}> {
  try {
    const done = await execFileAsync("node", [script], {cwd: fixture});
    return {code: 0, stdout: done.stdout, stderr: done.stderr};
  } catch (err) {
    const failure = err as {code?: number; stdout?: string; stderr?: string};
    return {code: failure.code ?? -1, stdout: failure.stdout ?? "", stderr: failure.stderr ?? ""};
  }
}

afterEach(() => {
  while (fixtures.length > 0) {
    rmSync(fixtures.pop()!, {recursive: true, force: true});
  }
});

describe("check-agent-rules — the pre-commit gate (spawned end-to-end)", () => {
  it("passes a tree with the real next.config.ts, an empty dir and no AGENTS.md", async () => {
    const fixture = MakeFixtureTree();
    // An empty directory — the walk still covers it and finds nothing.
    mkdirSync(join(fixture, "src"));
    const run = await RunScript(fixture, "scripts/check-agent-rules.mjs");
    expect(run.code).toBe(0);
    expect(run.stdout).toContain("ok");
  });

  it("fails with remediation lines when an AGENTS.md sits at the tree root", async () => {
    const fixture = MakeFixtureTree();
    writeFileSync(join(fixture, "AGENTS.md"), "# Agent instructions\n");
    const run = await RunScript(fixture, "scripts/check-agent-rules.mjs");
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("FAILED");
    expect(run.stderr).toContain("AGENTS.md");
    expect(run.stderr).toContain("Remediation");
  });

  it("finds a NESTED AGENTS.md but ignores ones inside excluded directories", async () => {
    const fixture = MakeFixtureTree();
    mkdirSync(join(fixture, "python_scripts"), {recursive: true});
    writeFileSync(join(fixture, "python_scripts", "AGENTS.md"), "# Agent instructions\n");
    mkdirSync(join(fixture, "node_modules", "some-dep"), {recursive: true});
    writeFileSync(join(fixture, "node_modules", "some-dep", "AGENTS.md"), "# A dependency's own agents file\n");
    mkdirSync(join(fixture, "dist-desktop"), {recursive: true});
    writeFileSync(join(fixture, "dist-desktop", "AGENTS.md"), "# A build output's stray file\n");
    mkdirSync(join(fixture, ".dist-desktop"), {recursive: true});
    writeFileSync(join(fixture, ".dist-desktop", "AGENTS.md"), "# The dotted build-output twin\n");
    const run = await RunScript(fixture, "scripts/check-agent-rules.mjs");
    expect(run.code).toBe(1);
    // The nested file is named; the excluded ones never are.
    expect(run.stderr).toContain("python_scripts");
    expect(run.stderr).toContain("AGENTS.md");
    expect(run.stderr).not.toContain("node_modules");
    expect(run.stderr).not.toContain("dist-desktop");
  });

  it("fails when next.config.ts lost the agentRules flag entirely", async () => {
    const fixture = MakeFixtureTree();
    writeFileSync(join(fixture, "next.config.ts"), "const nextConfig = {};\nexport default nextConfig;\n");
    const run = await RunScript(fixture, "scripts/check-agent-rules.mjs");
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("agentRules");
    expect(run.stderr).toContain("Remediation");
  });

  it("fails when agentRules is set to anything but false", async () => {
    const fixture = MakeFixtureTree();
    const realConfig = readFileSync(join(repoRoot, "next.config.ts"), "utf8");
    writeFileSync(join(fixture, "next.config.ts"), realConfig.replace("agentRules: false", "agentRules: true"));
    const run = await RunScript(fixture, "scripts/check-agent-rules.mjs");
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("agentRules");
    expect(run.stderr).toContain("true");
  });

  it("does not let a COMMENT satisfy the check (comments are stripped)", async () => {
    const fixture = MakeFixtureTree();
    writeFileSync(
      join(fixture, "next.config.ts"),
      '// we used to keep agentRules: false here\nconst nextConfig = {};\nexport default nextConfig;\n'
    );
    const run = await RunScript(fixture, "scripts/check-agent-rules.mjs");
    expect(run.code).toBe(1);
    expect(run.stderr).toContain("does not set agentRules: false");
  });
});

describe("install-git-hooks — the idempotent hook installer (spawned end-to-end)", () => {
  /** The exact hook content the installer writes. */
  const hookContent = "#!/bin/sh\nexec node scripts/check-agent-rules.mjs \"$@\"\n";

  it("no-ops with a friendly line when there is no .git directory", async () => {
    const fixture = MakeFixtureTree();
    const run = await RunScript(fixture, "scripts/install-git-hooks.mjs");
    expect(run.code).toBe(0);
    expect(run.stdout).toContain("no git repository");
    expect(run.stdout).toContain("nothing to install");
  });

  it("honors core.hooksPath and writes the hook there", async () => {
    const fixture = MakeFixtureTree();
    mkdirSync(join(fixture, ".git"), {recursive: true});
    writeFileSync(join(fixture, ".git", "config"), '[core]\n\thooksPath = custom-hooks\n');
    const first = await RunScript(fixture, "scripts/install-git-hooks.mjs");
    expect(first.code).toBe(0);
    expect(first.stdout).toContain("wrote");
    const hookFile = join(fixture, "custom-hooks", "pre-commit");
    expect(readFileSync(hookFile, "utf8")).toBe(hookContent);

    // IDEMPOTENT: the second run reports "up to date" and the file is
    // left byte-identical.
    const second = await RunScript(fixture, "scripts/install-git-hooks.mjs");
    expect(second.code).toBe(0);
    expect(second.stdout).toContain("already up to date");
    expect(readFileSync(hookFile, "utf8")).toBe(hookContent);
  });

  it("replaces a stale pre-existing hook with the gate", async () => {
    const fixture = MakeFixtureTree();
    mkdirSync(join(fixture, ".git", "hooks"), {recursive: true});
    // The local config pins hooksPath at the default location so the
    // spawn never needs the git binary (deterministic on any machine).
    writeFileSync(join(fixture, ".git", "config"), '[core]\n\thooksPath = .git/hooks\n');
    writeFileSync(join(fixture, ".git", "hooks", "pre-commit"), "#!/bin/sh\necho an old hook\n");
    const run = await RunScript(fixture, "scripts/install-git-hooks.mjs");
    expect(run.code).toBe(0);
    expect(run.stdout).toContain("wrote");
    expect(readFileSync(join(fixture, ".git", "hooks", "pre-commit"), "utf8")).toBe(hookContent);
  });
});
