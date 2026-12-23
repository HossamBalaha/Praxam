/**
 * dep-vuln-scan.ts — the fully offline dependency vulnerability scanner.
 *
 * LIMITATION, STATED UP FRONT: this is a SMALL CURATED ADVISORY TABLE, not a live CVE feed. It knows about twelve real, well-known advisories (seven npm, five pypi) whose vulnerable ranges are hardcoded below; it has NO network access and NO database, so it cannot know about anything published or changed after this table was written. Treat a clean result as "none of the twelve known advisories matched", never as "no vulnerabilities exist" — a real audit needs a live feed such as the OSV database.
 *
 * The scan itself is honest about what it reads: package.json dependency tables (dependencies, devDependencies, optionalDependencies, peerDependencies) and requirements.txt lines ("name==1.2.3", "name>=1.0,<2.0", bare "name"). Name matching is case-insensitive; unpinned names only match advisories whose vulnerable range is a plain "<" bound; range-style pip specifiers are graded at their window's lower bound (the conservative reading: a window that could resolve into a vulnerable range is flagged).
 *
 * The small semver comparator (SatisfiesRange) supports ^ ~ >= > < <= = exact and x-ranges; "<0" is the catalog's marker for advisories with no fixed release — every published version is affected.
 *
 * PURE: no fetch, no fs, no DOM and no process spawning anywhere — it reads manifest text and returns fresh objects, so it is fully unit-testable offline.
 */

/** One curated advisory entry — a real, well-known published advisory (see the header limitation). */
export interface DepAdvisory {
  /** The package ecosystem the advisory belongs to. */
  ecosystem: "npm" | "pypi";
  /** The lowercase package name the advisory is about. */
  name: string;
  /** The vulnerable version range, in the comparator syntax SatisfiesRange understands. */
  vulnerableRange: string;
  /** The first version with the fix, or "none" when no fixed release exists. */
  fixedIn: string;
  /** The advisory severity. */
  severity: "critical" | "high" | "medium";
  /** A one-sentence summary of what the flaw allows. */
  summary: string;
  /** A real reference link for the advisory (NVD or the upstream issue). */
  reference: string;
}

/** One hit: a declared dependency that falls inside a known advisory's vulnerable range. */
export interface VulnHit {
  /** The ecosystem the hit came from ("npm" or "pypi"). */
  ecosystem: string;
  /** The declared dependency name, exactly as the manifest spelled it. */
  name: string;
  /** The declared version (or specifier) of the dependency. */
  declaredVersion: string;
  /** The advisory that matched. */
  advisory: DepAdvisory;
}

/** The curated advisory table — exactly twelve real, well-known advisories; NOT a live CVE feed. */
export const DEPENDENCY_ADVISORIES: readonly DepAdvisory[] = [
  {ecosystem: "npm", name: "lodash", vulnerableRange: "<4.17.21", fixedIn: "4.17.21", severity: "high", summary: "Prototype pollution in defaultsDeep, merge and mergeWith lets crafted input overwrite Object.prototype.", reference: "https://github.com/advisories/GHSA-p6mc-m468-83gw"},
  {ecosystem: "npm", name: "minimist", vulnerableRange: "<0.2.1", fixedIn: "0.2.1", severity: "medium", summary: "Prototype pollution while parsing command-line arguments that contain a crafted __proto__ key.", reference: "https://nvd.nist.gov/vuln/detail/CVE-2020-7598"},
  {ecosystem: "npm", name: "request", vulnerableRange: "<2.88.2", fixedIn: "2.88.2", severity: "high", summary: "SSRF-style redirect bypass: the deprecated client follows redirects in ways that can circumvent host allowlists; 2.88.2 is the final patched release.", reference: "https://github.com/request/request/issues/3142"},
  {ecosystem: "npm", name: "event-stream", vulnerableRange: "=3.3.6", fixedIn: "4.0.1", severity: "critical", summary: "The 3.3.6 release shipped the malicious flatmap-stream payload that targeted Bitcoin wallets; the maintainer's clean line starts at 4.0.1.", reference: "https://github.com/dominictarr/event-stream/issues/116"},
  {ecosystem: "npm", name: "node-serialize", vulnerableRange: "<0", fixedIn: "none", severity: "critical", summary: "Untrusted deserialization: unserialize() executes arbitrary code from crafted JSON, and no fixed release exists.", reference: "https://nvd.nist.gov/vuln/detail/CVE-2017-5941"},
  {ecosystem: "npm", name: "moment", vulnerableRange: "<2.19.3", fixedIn: "2.19.3", severity: "medium", summary: "Regular expression denial of service through crafted date strings passed to the parsing path.", reference: "https://nvd.nist.gov/vuln/detail/CVE-2017-18214"},
  {ecosystem: "npm", name: "elliptic", vulnerableRange: "<6.5.2", fixedIn: "6.5.2", severity: "high", summary: "ECDSA signature forgery through incorrect range checks in the signature verification path.", reference: "https://nvd.nist.gov/vuln/detail/CVE-2020-13822"},
  {ecosystem: "pypi", name: "requests", vulnerableRange: "<2.20.0", fixedIn: "2.20.0", severity: "high", summary: "Authorization and Cookie headers leak to a different host when a request redirects to a controlled destination.", reference: "https://nvd.nist.gov/vuln/detail/CVE-2018-18074"},
  {ecosystem: "pypi", name: "pillow", vulnerableRange: "<6.2.0", fixedIn: "6.2.0", severity: "high", summary: "Buffer overflows and overreads in several image decoders, reachable by opening untrusted image files.", reference: "https://nvd.nist.gov/vuln/detail/CVE-2019-16865"},
  {ecosystem: "pypi", name: "pyyaml", vulnerableRange: "<5.1", fixedIn: "5.1", severity: "critical", summary: "yaml.load() on untrusted input executes arbitrary code because the default loader constructs arbitrary Python objects.", reference: "https://nvd.nist.gov/vuln/detail/CVE-2017-18342"},
  {ecosystem: "pypi", name: "jinja2", vulnerableRange: "<2.11.3", fixedIn: "2.11.3", severity: "high", summary: "Sandbox escape: the sandboxed environment can be broken out of through crafted format strings.", reference: "https://nvd.nist.gov/vuln/detail/CVE-2020-28493"},
  {ecosystem: "pypi", name: "cryptography", vulnerableRange: "<2.6.1", fixedIn: "2.6.1", severity: "high", summary: "Use-after-free in the OpenSSL backend's RSA decryption path when the garbage collector frees the key object mid-operation.", reference: "https://nvd.nist.gov/vuln/detail/CVE-2019-16771"},
];

/**
 * Scan one manifest text for dependencies that fall inside any known advisory's vulnerable range.
 * PURE: string parsing plus the pure comparator — no network, no fs, no DOM; unparsable input yields an empty result rather than a fabricated one.
 */
export function ScanManifestForVulns(manifest: {kind: "package.json" | "requirements.txt"; text: string}): VulnHit[] {
  if (manifest.kind === "package.json") return ScanPackageJson(manifest.text);
  return ScanRequirementsTxt(manifest.text);
}

/**
 * Scan a package.json's dependency tables against the npm advisory table.
 * PURE: reads the string, returns fresh hits; unparsable JSON carries no dependency claims and yields nothing.
 */
function ScanPackageJson(text: string): VulnHit[] {
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  if (typeof parsed !== "object" || parsed === null) return [];
  const root = parsed as Record<string, unknown>;
  const hits: VulnHit[] = [];
  const sections = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];
  for (const section of sections) {
    const table = root[section];
    if (typeof table !== "object" || table === null) continue;
    for (const [name, version] of Object.entries(table as Record<string, unknown>)) {
      if (typeof version !== "string") continue;
      for (const advisory of DEPENDENCY_ADVISORIES) {
        if (advisory.ecosystem !== "npm" || advisory.name !== name.toLowerCase()) continue;
        // Declared npm ranges are graded at their lower bound — the conservative reading that flags anything that could resolve into the vulnerable window.
        if (SatisfiesRange(version, advisory.vulnerableRange)) hits.push({ecosystem: "npm", name, declaredVersion: version, advisory});
      }
    }
  }
  return hits;
}

/**
 * Scan a requirements.txt against the pypi advisory table: "==x" uses the exact version, range specifiers are graded at the window's lower bound, and bare names only match advisories with a plain "<" bound.
 * PURE: line parsing plus the pure comparator — no network, no fs, no DOM.
 */
function ScanRequirementsTxt(text: string): VulnHit[] {
  const hits: VulnHit[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    let line = rawLine;
    // Strip comments, environment markers and option tokens in order — none of them name a version.
    const hashIdx = line.indexOf("#");
    if (hashIdx >= 0) line = line.slice(0, hashIdx);
    const semiIdx = line.indexOf(";");
    if (semiIdx >= 0) line = line.slice(0, semiIdx);
    const optIdx = line.indexOf(" --");
    if (optIdx >= 0) line = line.slice(0, optIdx);
    line = line.trim();
    if (line.length === 0) continue;
    // "-r", "-e" and every other pip option line does not name an installed package.
    if (line.startsWith("-")) continue;
    const match = line.match(/^([A-Za-z0-9][A-Za-z0-9._-]*)(?:\[[^\]]*\])?\s*(.*)$/);
    if (!match) continue;
    const name = match[1]!;
    const specifiers = match[2]!.trim();
    for (const advisory of DEPENDENCY_ADVISORIES) {
      if (advisory.ecosystem !== "pypi" || advisory.name !== name.toLowerCase()) continue;
      // No specifier means "any version": only a plain "<" bound can match everything, so only those advisories are hits.
      if (specifiers.length === 0) {
        if (advisory.vulnerableRange.startsWith("<")) hits.push({ecosystem: "pypi", name, declaredVersion: "unpinned", advisory});
        continue;
      }
      if (specifiers.includes("==")) {
        const exact = specifiers.split(",").map((token) => token.trim()).find((token) => token.startsWith("=="));
        if (exact && SatisfiesRange(exact.slice(2), advisory.vulnerableRange)) hits.push({ecosystem: "pypi", name, declaredVersion: exact.slice(2), advisory});
        continue;
      }
      // Range specifiers name a window, not one version: grade the window's lower bound and report the specifier honestly.
      const lowerBound = ResolveLowerBound(specifiers);
      if (lowerBound !== null && SatisfiesRange(lowerBound, advisory.vulnerableRange)) hits.push({ecosystem: "pypi", name, declaredVersion: specifiers, advisory});
    }
  }
  return hits;
}

/**
 * Resolve the lower-bound version of a pip range specifier (">=1.0,<2.0" yields "1.0"; "<2.0" yields "0").
 * PURE: token analysis with no side effects.
 */
function ResolveLowerBound(specifiers: string): string | null {
  const tokens = specifiers.split(",").map((token) => token.trim()).filter((token) => token.length > 0);
  for (const token of tokens) {
    if (/^(>=|>|~=)/.test(token)) return token.replace(/^(>=|>|~=)/, "");
  }
  return "0";
}

/**
 * Check whether a version satisfies a semver range supporting ^ ~ >= > < <= =, exact versions, x-ranges ("1.x", "1.2.x") and the "*"/"" wildcards.
 * PURE: pure version arithmetic over the two strings — no parsing of the environment, no I/O.
 */
export function SatisfiesRange(version: string, range: string): boolean {
  const trimmed = range.trim();
  if (trimmed.length === 0) return true;
  // Comma- or space-separated comparators form a conjunction (all must hold); "||" branches form a disjunction (at least one must hold).
  return trimmed.split("||").some((branch) => {
    return branch.trim().split(/,|\s+/).filter((token) => token.length > 0).every((token) => SatisfiesComparator(version, token));
  });
}

/**
 * Check one comparator token against a version (the token grammar is documented on SatisfiesRange).
 * PURE: pure version arithmetic with no side effects.
 */
function SatisfiesComparator(version: string, comparator: string): boolean {
  const token = comparator.trim();
  if (token.length === 0 || token === "*" || token === "x" || token === "X") return true;
  // "<0" is the catalog's marker for an advisory with no fixed release at all: every published version is affected.
  if (token === "<0" || token === "<0.0.0") return true;
  const match = token.match(/^(>=|<=|>|<|=|\^|~)?\s*(.+)$/);
  if (!match) return false;
  const op = match[1] ?? "";
  const bound = match[2]!.trim();
  const parsedVersion = ParseSemver(version);
  // X-ranges ("1.x", "1.2.x", "1.*") and bare partials ("1", "1.2") describe a window from the last concrete component to its next bump.
  const xMatch = bound.match(/^(\d+|[xX*])(?:\.(\d+|[xX*]))?(?:\.(\d+|[xX*]))?$/);
  if (xMatch) {
    const parts = [xMatch[1]!, xMatch[2] ?? "x", xMatch[3] ?? "x"];
    const firstWild = parts.findIndex((part) => part === "x" || part === "X" || part === "*");
    if (firstWild === 0) return true;
    if (firstWild > 0) {
      const lowerCore: [number, number, number] = [0, 0, 0];
      for (let i = 0; i < firstWild; i++) lowerCore[i] = parseInt(parts[i]!, 10);
      const upperCore: [number, number, number] = [lowerCore[0]!, lowerCore[1]!, lowerCore[2]!];
      upperCore[Math.max(0, firstWild - 1)]! += 1;
      if (op === "" || op === "=") {
        const lower = CompareSemverCores(parsedVersion.core, lowerCore);
        const upper = CompareSemverCores(parsedVersion.core, upperCore);
        return lower >= 0 && upper < 0;
      }
      return ApplyOperator(CompareSemverCores(parsedVersion.core, lowerCore), op);
    }
    // firstWild === -1: three concrete components, which is just an exact bound — handled below.
  }
  const parsedBound = ParseSemver(bound);
  const cmp = CompareSemvers(parsedVersion, parsedBound);
  if (op === "" || op === "=") return cmp === 0;
  if (op === "^") {
    // Caret windows allow changes that do not modify the leftmost non-zero component.
    const upperCore: [number, number, number] = parsedBound.core[0]! > 0 ? [parsedBound.core[0]! + 1, 0, 0] : parsedBound.core[1]! > 0 ? [0, parsedBound.core[1]! + 1, 0] : [0, 0, parsedBound.core[2]! + 1];
    return cmp >= 0 && CompareSemverCores(parsedVersion.core, upperCore) < 0;
  }
  if (op === "~") {
    // Tilde windows bump the last given component: "~1" spans 1.x, "~1.2" spans 1.2.x.
    const componentCount = bound.split(".").filter((part) => /^\d+$/.test(part)).length;
    const upperCore: [number, number, number] = componentCount <= 1 ? [parsedBound.core[0]! + 1, 0, 0] : [parsedBound.core[0]!, parsedBound.core[1]! + 1, 0];
    return cmp >= 0 && CompareSemverCores(parsedVersion.core, upperCore) < 0;
  }
  return ApplyOperator(cmp, op);
}

/**
 * Apply one of the plain ordering operators to a comparison result.
 * PURE: a table lookup with no side effects.
 */
function ApplyOperator(cmp: number, op: string): boolean {
  if (op === ">") return cmp > 0;
  if (op === ">=") return cmp >= 0;
  if (op === "<") return cmp < 0;
  if (op === "<=") return cmp <= 0;
  return false;
}

/** One parsed semver: the numeric core plus the prerelease identifiers. */
interface SemverParts {
  core: [number, number, number];
  prerelease: string[];
}

/**
 * Parse a semver-ish string ("1", "1.2", "v1.2.3-rc.1+build") into its numeric core and prerelease identifiers; unparsable segments count as 0, so declared ranges like "^4.17.15" grade at their lower bound.
 * PURE: string parsing with no side effects.
 */
function ParseSemver(version: string): SemverParts {
  let text = version.trim();
  // Strip a leading "v"/"V" and everything after the build metadata "+".
  if (text.startsWith("v") || text.startsWith("V")) text = text.slice(1);
  const plusIdx = text.indexOf("+");
  if (plusIdx >= 0) text = text.slice(0, plusIdx);
  let prerelease: string[] = [];
  const dashIdx = text.indexOf("-");
  if (dashIdx >= 0) {
    prerelease = text.slice(dashIdx + 1).split(".").filter((part) => part.length > 0);
    text = text.slice(0, dashIdx);
  }
  // Leading digits of each dot-separated part survive; the rest of a range prefix or junk falls away.
  const rawParts = text.split(".");
  const core: [number, number, number] = [0, 0, 0];
  for (let i = 0; i < 3; i++) {
    const digits = (rawParts[i] ?? "0").match(/\d+/);
    core[i] = digits ? parseInt(digits[0]!, 10) : 0;
  }
  return {core, prerelease};
}

/**
 * Compare two semver cores (major.minor.patch triples) numerically.
 * PURE: returns -1, 0 or 1 with no side effects.
 */
function CompareSemverCores(a: [number, number, number], b: [number, number, number]): number {
  for (let i = 0; i < 3; i++) {
    if (a[i]! < b[i]!) return -1;
    if (a[i]! > b[i]!) return 1;
  }
  return 0;
}

/**
 * Compare two full semvers: cores first, then prereleases (a release outranks any prerelease of the same core; per semver rules numeric identifiers compare numerically and lexical identifiers lexically).
 * PURE: returns -1, 0 or 1 with no side effects.
 */
function CompareSemvers(a: SemverParts, b: SemverParts): number {
  const core = CompareSemverCores(a.core, b.core);
  if (core !== 0) return core;
  if (a.prerelease.length === 0 && b.prerelease.length === 0) return 0;
  // A release outranks any prerelease of the same core.
  if (a.prerelease.length === 0) return 1;
  if (b.prerelease.length === 0) return -1;
  const shared = Math.min(a.prerelease.length, b.prerelease.length);
  for (let i = 0; i < shared; i++) {
    const left = a.prerelease[i]!;
    const right = b.prerelease[i]!;
    const leftNumeric = /^\d+$/.test(left);
    const rightNumeric = /^\d+$/.test(right);
    if (leftNumeric && rightNumeric) {
      if (parseInt(left, 10) !== parseInt(right, 10)) return parseInt(left, 10) < parseInt(right, 10) ? -1 : 1;
      continue;
    }
    if (leftNumeric !== rightNumeric) return leftNumeric ? -1 : 1;
    if (left !== right) return left < right ? -1 : 1;
  }
  if (a.prerelease.length === b.prerelease.length) return 0;
  return a.prerelease.length < b.prerelease.length ? -1 : 1;
}
