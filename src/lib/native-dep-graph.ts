/**
 * native-dep-graph.ts — the pure native build-manifest dependency-graph parsers.
 *
 * The IDE's Visual Dependency Graph also covers the native side of polyglot projects: CMakeLists.txt, Makefiles, Cargo.toml and go.mod are turned into the same node/edge shape the JS/TS graph renders. Each parser is a best-effort line scanner: it strips comments ("#" for cmake/make/go.mod, "#" outside strings for TOML), recognizes the manifest's own declaration syntax, links dependencies onto the matching nodes and flags the honest issues it can actually prove (link-before-define, duplicate definitions, two-node cycles, conflicting duplicate versions, unpinned git dependencies, indirect requires, exclude/replace directives).
 *
 * PURE: string analysis only. No DOM, no fs, no process spawning and no fetch — the callers hand it manifest text and get a fresh graph back; nothing is ever executed or contacted.
 */

/** One node of a native dependency graph: a build target, a library, a crate or a Go module. */
export interface NativeDepNode {
  /** The node identifier — the target name, library name, crate name or module path. */
  id: string;
  /** What the manifest declared the node to be. */
  kind: "target" | "lib" | "crate" | "module";
  /** The display label (same as the id for every supported system). */
  label: string;
  /** The ids of the nodes this one depends on, in declaration order. */
  deps: string[];
  /** Per-node notes: informational flags such as "optional: x" or "indirect: path ver". */
  issues: string[];
}

/** One parsed native dependency graph. */
export interface NativeDepGraph {
  /** Which manifest system the text was parsed as. */
  system: "cmake" | "makefile" | "cargo" | "gomod";
  /** All nodes found, in declaration order. */
  nodes: NativeDepNode[];
  /** Manifest-level issues, in the order they were discovered. */
  issues: string[];
}

/**
 * Parse a CMakeLists.txt source into a dependency graph: add_executable and add_library define target nodes, target_link_libraries links dependencies onto the matching target, print/message lines are ignored, and unknown link names are flagged.
 * PURE: reads the string, returns a fresh graph; never executes or contacts anything.
 */
export function ParseCmakeDeps(source: string): NativeDepGraph {
  const nodes: NativeDepNode[] = [];
  const byName = new Map<string, NativeDepNode>();
  const issues: string[] = [];
  const definedTargets = new Set<string>();
  const systemLibs = new Set(["m", "pthread", "dl", "rt", "z", "stdc++", "gcc", "gcc_s", "crypto", "ssl", "uuid", "resolv"]);
  const lines = source.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = StripHashComment(rawLine).trim();
    if (line.length === 0) continue;
    // add_executable(...) and add_library(...) define targets; ALIAS and IMPORTED variants are references, not definitions.
    const execMatch = line.match(/^add_executable\s*\(\s*([A-Za-z0-9_.-]+)([\s\S]*)\)$/);
    if (execMatch) {
      RegisterCmakeTarget(byName, nodes, definedTargets, issues, execMatch[1]!, false, execMatch[2] ?? "");
      continue;
    }
    const libMatch = line.match(/^add_library\s*\(\s*([A-Za-z0-9_.-]+)([\s\S]*)\)$/);
    if (libMatch) {
      RegisterCmakeTarget(byName, nodes, definedTargets, issues, libMatch[1]!, true, libMatch[2] ?? "");
      continue;
    }
    // target_link_libraries(name deps...) attaches the listed dependencies to the matching target node.
    const linkMatch = line.match(/^target_link_libraries\s*\(\s*([A-Za-z0-9_.-]+)([\s\S]*)\)$/);
    if (linkMatch) {
      LinkCmakeTarget(byName, nodes, definedTargets, systemLibs, issues, linkMatch[1]!, linkMatch[2] ?? "");
      continue;
    }
    // print() and message() lines are configuration chatter — deliberately ignored, like every other unrecognized line.
  }
  return {system: "cmake", nodes, issues};
}

/**
 * Register one add_executable/add_library definition, flagging duplicate add_library declarations with the same name.
 * PURE: mutates only the accumulators it is handed (the node table, node list and issue list).
 */
function RegisterCmakeTarget(byName: Map<string, NativeDepNode>, nodes: NativeDepNode[], definedTargets: Set<string>, issues: string[], name: string, isLibrary: boolean, rest: string): void {
  const firstArg = rest.trim().split(/\s+/)[0] ?? "";
  if (firstArg === "ALIAS" || firstArg === "IMPORTED") return;
  if (definedTargets.has(name)) {
    if (isLibrary) issues.push("duplicate add_library: " + name);
    return;
  }
  // A name that was first seen as a linked library is upgraded to a real target here.
  const node = EnsureNode(byName, nodes, name, "target");
  node.kind = "target";
  definedTargets.add(name);
}

/**
 * Link the listed dependency names onto one target, flagging names that exist neither as defined targets nor as known libs at link time.
 * PURE: mutates only the accumulators it is handed.
 */
function LinkCmakeTarget(byName: Map<string, NativeDepNode>, nodes: NativeDepNode[], definedTargets: Set<string>, systemLibs: Set<string>, issues: string[], targetName: string, rest: string): void {
  const linkNode = byName.get(targetName);
  // A target_link_libraries call for a name that never got a node has nothing to attach to and is dropped.
  if (!linkNode) return;
  const args = rest.trim().split(/\s+/).filter((token) => token.length > 0);
  for (const token of args) {
    // Visibility keywords, flag-like tokens and generator expressions are not library names.
    if (["PUBLIC", "PRIVATE", "INTERFACE", "debug", "optimized", "general"].includes(token)) continue;
    if (token.startsWith("-") || token.startsWith("$")) continue;
    if (definedTargets.has(token)) {
      if (!linkNode.deps.includes(token)) linkNode.deps.push(token);
      continue;
    }
    // System libraries and previously-linked names are known libs — plain edges, no complaint.
    if (systemLibs.has(token) || byName.has(token)) {
      EnsureNode(byName, nodes, token, "lib");
      if (!linkNode.deps.includes(token)) linkNode.deps.push(token);
      continue;
    }
    // Nothing knows this name yet: it is either defined later in the file or not at all, and both are worth the flag.
    issues.push("target " + targetName + " links target " + token + " before it is defined");
    EnsureNode(byName, nodes, token, "lib");
    if (!linkNode.deps.includes(token)) linkNode.deps.push(token);
  }
}

/**
 * Parse a Makefile source into a dependency graph: "name: dep1 dep2" rules become nodes with edges, tab-indented recipe lines, ".PHONY" and "%" pattern rules are skipped, duplicate target definitions are flagged and direct two-node mutual edges are reported as cycles.
 * PURE: reads the string, returns a fresh graph; never executes make.
 */
export function ParseMakefileDeps(source: string): NativeDepGraph {
  const nodes: NativeDepNode[] = [];
  const byName = new Map<string, NativeDepNode>();
  const issues: string[] = [];
  const lines = source.split(/\r?\n/);
  for (const rawLine of lines) {
    // Tab-indented lines are recipe commands — never graph structure.
    if (rawLine.startsWith("\t")) continue;
    const line = StripHashComment(rawLine).trim();
    if (line.length === 0) continue;
    const match = line.match(/^([^\s:#=%]+)\s*:\s*(.*)$/);
    if (!match) continue;
    // ":=" and friends are variable assignments, not rules.
    if (match[2]!.startsWith("=")) continue;
    const name = match[1]!;
    // .PHONY and pattern rules are metadata, not buildable targets.
    if (name === ".PHONY" || name.includes("%")) continue;
    const deps = match[2]!.split(/\s+/).filter((dep) => dep.length > 0 && !dep.includes("%"));
    const existing = byName.get(name);
    if (existing) {
      issues.push("duplicate target: " + name);
      for (const dep of deps) {
        if (!existing.deps.includes(dep)) existing.deps.push(dep);
      }
      continue;
    }
    const node: NativeDepNode = {id: name, kind: "target", label: name, deps: [], issues: []};
    nodes.push(node);
    byName.set(name, node);
    node.deps.push(...deps);
  }
  FlagMakefileCycles(nodes, issues);
  return {system: "makefile", nodes, issues};
}

/**
 * Flag direct two-node mutual edges ("cycle: a -> b -> a") — the only cycle shape the makefile scanner claims to detect.
 * PURE: reads the nodes, mutates only the issue list it is handed.
 */
function FlagMakefileCycles(nodes: NativeDepNode[], issues: string[]): void {
  for (const node of nodes) {
    for (const depName of node.deps) {
      const dep = nodes.find((candidate) => candidate.id === depName);
      if (!dep || dep.id === node.id) continue;
      if (!dep.deps.includes(node.id)) continue;
      // Report each unordered pair once, from the alphabetically-smaller side.
      if (node.id > dep.id) continue;
      issues.push("cycle: " + node.id + " -> " + dep.id + " -> " + node.id);
    }
  }
}

/**
 * Parse a Cargo.toml source into a dependency graph: [dependencies] and [dev-dependencies] entries and [dependencies.name] sub-tables become crate nodes (a flat, single-level graph — transitive crates live in the lockfile, not the manifest), git entries are flagged unpinned and duplicate crates are flagged only when their versions conflict.
 * PURE: reads the string, returns a fresh graph; never contacts crates.io.
 */
export function ParseCargoDeps(source: string): NativeDepGraph {
  const nodes: NativeDepNode[] = [];
  const byName = new Map<string, NativeDepNode>();
  const issues: string[] = [];
  const versions = new Map<string, string>();
  let section = "";
  let subTable: string | null = null;
  const lines = source.split(/\r?\n/);
  for (const rawLine of lines) {
    const line = StripTomlComment(rawLine).trim();
    if (line.length === 0) continue;
    // Table headers switch sections: [dependencies], [dev-dependencies] or the dotted [dependencies.name] sub-tables.
    const header = line.match(/^\[([^\]]+)\]$/);
    if (header) {
      const path = header[1]!;
      const parts = path.split(".");
      if (parts.length === 2 && (parts[0] === "dependencies" || parts[0] === "dev-dependencies")) {
        section = parts[0]!;
        subTable = parts[1]!;
        EnsureNode(byName, nodes, subTable, "crate");
        continue;
      }
      if (path === "dependencies" || path === "dev-dependencies") {
        section = path;
        subTable = null;
        continue;
      }
      section = "";
      subTable = null;
      continue;
    }
    if (section === "") continue;
    // Inside a [dependencies.name] sub-table, "version = ..." and friends are attributes of the crate named by the header.
    if (subTable !== null) {
      const attr = line.match(/^([A-Za-z0-9_-]+)\s*=\s*(.+)$/);
      if (attr) ApplyCrateAttribute(byName, versions, issues, subTable, attr[1]!, attr[2]!);
      continue;
    }
    // A table entry: name = "1.2.3" or name = { version = "...", optional = true } or name = { git = "..." }.
    const entry = line.match(/^([A-Za-z0-9_-]+)\s*=\s*(.+)$/);
    if (!entry) continue;
    RegisterCrateEntry(byName, nodes, versions, issues, entry[1]!, entry[2]!);
  }
  return {system: "cargo", nodes, issues};
}

/**
 * Register one [dependencies] table entry, extracting the version, optional flag and git marker from either the bare "name = \"version\"" or the inline-table form.
 * PURE: mutates only the accumulators it is handed.
 */
function RegisterCrateEntry(byName: Map<string, NativeDepNode>, nodes: NativeDepNode[], versions: Map<string, string>, issues: string[], name: string, rawValue: string): void {
  let version = "";
  let git = "";
  let optional = false;
  const inline = rawValue.match(/^\{(.*)\}$/);
  if (inline) {
    version = TomlQuotedAttr(inline[1]!, "version");
    git = TomlQuotedAttr(inline[1]!, "git");
    optional = TomlBareAttr(inline[1]!, "optional") === "true";
  } else {
    version = rawValue.replace(/^["']|["']$/g, "");
  }
  const node = EnsureNode(byName, nodes, name, "crate");
  if (git.length > 0) issues.push("git dependency: " + name + " (unpinned)");
  if (optional && !node.issues.includes("optional: " + name)) node.issues.push("optional: " + name);
  NoteCrateVersion(versions, issues, name, version);
}

/**
 * Apply one attribute line of a [dependencies.name] sub-table (version, git, optional) to the crate the header named.
 * PURE: mutates only the accumulators it is handed.
 */
function ApplyCrateAttribute(byName: Map<string, NativeDepNode>, versions: Map<string, string>, issues: string[], crateName: string, key: string, rawValue: string): void {
  const node = byName.get(crateName);
  if (!node) return;
  if (key === "version") {
    NoteCrateVersion(versions, issues, crateName, rawValue.replace(/^["']|["']$/g, ""));
    return;
  }
  if (key === "git") {
    issues.push("git dependency: " + crateName + " (unpinned)");
    return;
  }
  if (key === "optional" && rawValue.replace(/^["']|["']$/g, "") === "true" && !node.issues.includes("optional: " + crateName)) {
    node.issues.push("optional: " + crateName);
  }
}

/**
 * Record a crate version for conflict detection, flagging duplicates only when the versions actually conflict.
 * PURE: mutates only the version map and issue list it is handed.
 */
function NoteCrateVersion(versions: Map<string, string>, issues: string[], name: string, version: string): void {
  if (version.length === 0) return;
  const prev = versions.get(name);
  if (prev !== undefined && prev !== version) {
    issues.push("duplicate crate with conflicting versions: " + name + " (" + prev + " vs " + version + ")");
    return;
  }
  if (prev === undefined) versions.set(name, version);
}

/**
 * Read a quoted TOML attribute ("version = \"1.2\"") out of an inline table body; "" when absent.
 * PURE: a regex lookup with no side effects.
 */
function TomlQuotedAttr(body: string, key: string): string {
  const match = body.match(new RegExp(key + "\\s*=\\s*\"([^\"]*)\""));
  if (!match) return "";
  return match[1]!;
}

/**
 * Read a bare TOML attribute ("optional = true") out of an inline table body; "" when absent.
 * PURE: a regex lookup with no side effects.
 */
function TomlBareAttr(body: string, key: string): string {
  const match = body.match(new RegExp("\\b" + key + "\\s*=\\s*([A-Za-z0-9_.-]+)"));
  if (!match) return "";
  return match[1]!;
}

/**
 * Parse a go.mod source into a dependency graph: the module line becomes the root module node, single-line and block require forms become module nodes (with "// indirect" markers captured as informational node issues), the root links its direct requires, and duplicates with differing versions, exclude and replace directives are flagged.
 * PURE: reads the string, returns a fresh graph; never contacts a module proxy.
 */
export function ParseGoModDeps(source: string): NativeDepGraph {
  const nodes: NativeDepNode[] = [];
  const byName = new Map<string, NativeDepNode>();
  const issues: string[] = [];
  const seenVersions = new Map<string, string>();
  const rootDeps: string[] = [];
  let rootNode: NativeDepNode | null = null;
  let inRequireBlock = false;
  const lines = source.split(/\r?\n/);
  for (const rawLine of lines) {
    // The "// indirect" marker must be captured before generic comment stripping eats it.
    const indirect = /\/\/\s*indirect\s*$/.test(rawLine);
    let line = rawLine.replace(/\/\/\s*indirect\s*$/, "");
    line = StripHashComment(line).replace(/\/\/.*$/, "").trim();
    if (line.length === 0) continue;
    if (/^require\s*\(\s*$/.test(line)) {
      inRequireBlock = true;
      continue;
    }
    if (inRequireBlock && line === ")") {
      inRequireBlock = false;
      continue;
    }
    const moduleMatch = line.match(/^module\s+(\S+)$/);
    if (moduleMatch) {
      rootNode = EnsureNode(byName, nodes, moduleMatch[1]!, "module");
      continue;
    }
    const singleRequire = line.match(/^require\s+(\S+)\s+(\S+)$/);
    const blockRequire = inRequireBlock ? line.match(/^(\S+)\s+(\S+)$/) : null;
    if (singleRequire) {
      RegisterGoRequire(byName, nodes, seenVersions, rootDeps, issues, singleRequire[1]!, singleRequire[2]!, indirect);
      continue;
    }
    if (blockRequire) {
      RegisterGoRequire(byName, nodes, seenVersions, rootDeps, issues, blockRequire[1]!, blockRequire[2]!, indirect);
      continue;
    }
    const excludeMatch = line.match(/^exclude\s+(\S+)\s+(\S+)$/);
    if (excludeMatch) {
      issues.push("exclude: " + excludeMatch[1]! + " " + excludeMatch[2]!);
      continue;
    }
    const replaceMatch = line.match(/^replace\s+(.+?)\s+=>\s+(.+)$/);
    if (replaceMatch) {
      issues.push("replace: " + replaceMatch[1]! + " => " + replaceMatch[2]!);
      continue;
    }
    // go/toolchain directives and anything else carry no graph edges and are ignored.
  }
  if (rootNode) rootNode.deps.push(...rootDeps);
  return {system: "gomod", nodes, issues};
}

/**
 * Register one require entry: a first sighting creates the module node (with the indirect note when marked), a duplicate with the same version is ignored and a duplicate with a different version is flagged.
 * PURE: mutates only the accumulators it is handed.
 */
function RegisterGoRequire(byName: Map<string, NativeDepNode>, nodes: NativeDepNode[], seenVersions: Map<string, string>, rootDeps: string[], issues: string[], path: string, version: string, indirect: boolean): void {
  const prev = seenVersions.get(path);
  if (prev !== undefined) {
    if (prev !== version) issues.push("duplicate require with different versions: " + path + " " + prev + " vs " + version);
    return;
  }
  seenVersions.set(path, version);
  const node = EnsureNode(byName, nodes, path, "module");
  if (indirect) {
    node.issues.push("indirect: " + path + " " + version);
    return;
  }
  if (!rootDeps.includes(path)) rootDeps.push(path);
}

/**
 * Look a node up by name, creating it on demand with the given kind when missing.
 * PURE: mutates only the node table and node list it is handed.
 */
function EnsureNode(byName: Map<string, NativeDepNode>, nodes: NativeDepNode[], name: string, kind: NativeDepNode["kind"]): NativeDepNode {
  const existing = byName.get(name);
  if (existing) return existing;
  const node: NativeDepNode = {id: name, kind, label: name, deps: [], issues: []};
  nodes.push(node);
  byName.set(name, node);
  return node;
}

/**
 * Strip a "#" comment from a line — for the cmake/make/go.mod scanners, where "#" always starts a comment.
 * PURE: substring slicing only.
 */
function StripHashComment(line: string): string {
  const idx = line.indexOf("#");
  if (idx < 0) return line;
  return line.slice(0, idx);
}

/**
 * Strip a "#" comment from a TOML line, but only outside double-quoted strings (a "#" inside a quoted value is data, not a comment).
 * PURE: character scanning only.
 */
function StripTomlComment(line: string): string {
  let inString = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (inString && ch === "\\") {
      i += 1;
      continue;
    }
    if (ch === "\"") inString = !inString;
    if (ch === "#" && !inString) return line.slice(0, i);
  }
  return line;
}
