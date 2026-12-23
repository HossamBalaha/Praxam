#!/usr/bin/env node
/**
 * check-e2e-config.mjs — the artifact-completeness gate behind the
 * Playwright config's module references.
 *
 * The e2e config points Playwright at FILES (globalSetup, globalTeardown
 * and the stateful-spec lane list). A missing module does not fail one
 * test — it kills EVERY lane at config load:
 *
 *   Error: Cannot find module './e2e/probe-residue-teardown.mjs'
 *   (require stack: node_modules/playwright/lib/common/index.js …)
 *
 * That exact signature shipped once: the config referenced the residue
 * teardown while the published snapshot omitted the file, so both CI e2e
 * jobs died before running a single test. This script makes the class
 * impossible to ship silently:
 *
 *   (a) every string-literal module path the config hands Playwright
 *       (globalSetup / globalTeardown) must resolve to a real file —
 *       with the same extension-resolution Playwright performs (the
 *       bare "./e2e/trusted-workspace-setup" resolves through .ts/.js);
 *   (b) every file named in the stateful-specs lane list must exist
 *       under e2e/;
 *   (c) every *.spec.ts under e2e/ is listed by the config's testDir —
 *       the reverse guard: a spec Playwright cannot see fails the lane
 *       count, not silently skips (this catches a testDir typo the same
 *       way).
 *
 * The repo root is resolved from THIS FILE's location (the script lives
 * at <root>/scripts/), never from the working directory — the check
 * chain and the pre-commit hook both spawn it from arbitrary cwd values.
 */
import {existsSync, readdirSync, readFileSync} from "node:fs";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";

// The repository root (this script lives in <root>/scripts/).
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..");

const failures = [];

/** Strip block comments and // line tails so a path mentioned only in a
 *  comment can never satisfy (or trip) the check. */
function StripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .split("\n")
    .map((line) => line.replace(/\/\/.*$/, ""))
    .join("\n");
}

// ── (a) the config's module references ────────────────────────────
let configText = "";
try {
  configText = readFileSync(join(repoRoot, "playwright.config.ts"), "utf8");
} catch {
  failures.push(
    "[e2e-config] FAILED: playwright.config.ts is missing or unreadable.",
    "  Remediation: restore playwright.config.ts (it pins the webServer, the trust-seed globalSetup and the residue globalTeardown)."
  );
}
const strippedConfig = StripComments(configText);

/** Resolve one Playwright module reference the way the runner does:
 *  an explicit extension resolves directly, a bare path tries the
 *  .ts/.mjs/.js candidates. Returns the resolved path or null. */
function ResolveModuleRef(ref) {
  if (/\.(ts|tsx|mjs|js|cjs)$/.test(ref)) {
    const direct = join(repoRoot, ref);
    return existsSync(direct) ? direct : null;
  }
  for (const ext of [".ts", ".tsx", ".mjs", ".js"]) {
    const candidate = join(repoRoot, ref + ext);
    if (existsSync(candidate)) return candidate;
  }
  return null;
}

for (const key of ["globalSetup", "globalTeardown"]) {
  // The config may reference its module either as a STRING LITERAL or
  // through an identifier (globalSetup rides the trustedWorkspaceSetup
  // const — Playwright's Config typings no longer accept the function
  // reference). Follow the identifier to its string initializer first.
  let ref = null;
  const literal = strippedConfig.match(new RegExp(`${key}\\s*:\\s*["\\']([^"\\']+)["\\']`));
  if (literal) {
    ref = literal[1];
  } else {
    const ident = strippedConfig.match(new RegExp(`${key}\\s*:\\s*([A-Za-z_$][\\w$]*)`));
    if (ident && ident[1] !== "true" && ident[1] !== "false") {
      const decl = strippedConfig.match(new RegExp(`(?:const|let|var)\\s+${ident[1]}\\s*=\\s*["\\']([^"\\']+)["\\']`));
      if (decl) ref = decl[1];
    }
  }
  if (ref === null) continue; // a function-reference shape (or absent) — nothing to resolve
  const resolved = ResolveModuleRef(ref);
  if (resolved === null) {
    failures.push(
      `[e2e-config] FAILED: playwright.config.ts ${key} points at "${ref}" but that file does not exist in the tree.`,
      `[${ref}] Playwright dies at CONFIG LOAD with "Cannot find module" when this file is absent — every e2e lane fails before a single test runs.`,
      "  Remediation: restore the file (git checkout <path>), or drop the reference from playwright.config.ts.",
      "  Remediation: never ship an artifact that omits a file the config names — this guard exists to catch exactly that."
    );
  } else {
    console.log(`[e2e-config] ${key} → ${ref} resolves (present).`);
  }
}

// ── (b) the stateful-spec lane list ───────────────────────────────
const statefulMatch = strippedConfig.match(/statefulSpecs\s*[:=]\s*\[([\s\S]*?)\]/);
if (statefulMatch) {
  const specNames = [...statefulMatch[1].matchAll(/["\\']([^"\\']+\.spec\.ts)["\\']/g)].map((m) => m[1]);
  for (const name of specNames) {
    const specPath = join(repoRoot, "e2e", name);
    if (!existsSync(specPath)) {
      failures.push(
        `[e2e-config] FAILED: the stateful-spec lane lists "${name}" but e2e/${name} does not exist.`,
        "  Remediation: restore the spec file or remove it from the statefulSpecs list in playwright.config.ts."
      );
    } else {
      console.log(`[e2e-config] stateful spec e2e/${name} present.`);
    }
  }
}

// ── (c) the testDir sees every spec ───────────────────────────────
const e2eDir = join(repoRoot, "e2e");
if (existsSync(e2eDir)) {
  const files = readdirSync(e2eDir).filter((f) => f.endsWith(".spec.ts"));
  const testDirMatch = strippedConfig.match(/testDir\s*:\s*["\\']([^"\\']+)["\\']/);
  if (testDirMatch && testDirMatch[1] !== "./e2e") {
    failures.push(
      `[e2e-config] FAILED: testDir is "${testDirMatch[1]}" but the specs live under e2e/ — Playwright would run zero of the ${files.length} spec files.`,
      "  Remediation: point testDir back at \"./e2e\" (or move the spec tree)."
    );
  } else {
    console.log(`[e2e-config] testDir ./e2e sees ${files.length} spec files.`);
  }
} else {
  failures.push(
    "[e2e-config] FAILED: the e2e/ directory is missing — every Playwright lane would run zero tests.",
    "  Remediation: restore the e2e/ spec tree."
  );
}

// ── the verdict ───────────────────────────────────────────────────
if (failures.length > 0) {
  for (const line of failures) console.error(line);
  process.exit(1);
}
process.exit(0);
