/**
 * compose-graph.ts — the pure docker-compose YAML subset parser.
 *
 * Turns a docker-compose file into the service graph the compose visualizer renders: services with image/build, depends_on edges, ports, volumes, networks and environment, plus the top-level network and volume declarations and the issues the file actually proves (a depends_on entry naming an unknown service, the same service declared twice, a service with neither image nor build).
 *
 * The YAML support is a pragmatic subset, implemented with no external library: two-space indentation, "key: value" scalars, "key:" nested blocks, "- item" lists, "- key: value" inline map items, quoted strings, "{}"/"[]" empty flow forms and "#" inline comments outside quotes. Flow mappings with entries, anchors and multi-document streams are not supported — malformed input is skipped or shaped into something renderable, never fabricated.
 *
 * PURE: string analysis only. It never touches the DOM, never reads files and never shells out to docker — the caller hands it the compose text and gets a fresh graph back.
 */

/** One service of a compose file, with the fields the graph and the issue checks need. */
export interface ComposeService {
  /** The service key exactly as declared under "services:". */
  name: string;
  /** The declared image tag, or null when the service declares none. */
  image: string | null;
  /** The build context (or dockerfile when no context exists), or null when the service declares neither form. */
  build: string | null;
  /** The names this service depends on, in declaration order. */
  dependsOn: string[];
  /** The declared port mappings as written ("8080:80"). */
  ports: string[];
  /** The declared volume mounts as written ("./api:/srv/app"). */
  volumes: string[];
  /** The networks the service joins. */
  networks: string[];
  /** Environment entries normalized to "KEY=value" strings, in declaration order. */
  environment: string[];
}

/** The parsed compose graph. */
export interface ComposeGraph {
  /** Every declared service, in declaration order. */
  services: ComposeService[];
  /** The top-level declared network names. */
  networks: string[];
  /** The top-level declared volume names. */
  volumes: string[];
  /** Issues the file proves: unknown depends_on targets, duplicate service names and image-less, build-less services. */
  issues: string[];
}

/** The YAML subset value: a scalar string, a list or a nested mapping. */
type YamlValue = string | YamlValue[] | { [key: string]: YamlValue };

/** One prepared line: its indentation plus its comment-stripped content. */
interface YamlLine {
  indent: number;
  content: string;
}

/** The shared parse cursor that walks the prepared lines. */
interface ParseCursor {
  index: number;
}

/** The shared parse context that collects duplicate keys wherever they occur. */
interface ParseContext {
  duplicateKeys: string[];
}

/**
 * Parse a docker-compose source into the service graph.
 * PURE: reads the string and returns fresh objects; it never reads the filesystem and never runs docker.
 */
export function ParseComposeFile(source: string): ComposeGraph {
  const issues: string[] = [];
  const ctx: ParseContext = {duplicateKeys: []};
  const lines = PrepareLines(source);
  const cursor: ParseCursor = {index: 0};
  const root: YamlValue = lines.length > 0 ? ParseBlock(cursor, lines, lines[0]!.indent, ctx) : {};
  const rootMap = IsMap(root) ? root : {};
  // Build one ComposeService per key under "services:", reading the fields the graph and the issue checks need.
  const services: ComposeService[] = [];
  const servicesNode = rootMap["services"];
  const servicesMap = IsMap(servicesNode) ? servicesNode : {};
  for (const [name, config] of Object.entries(servicesMap)) {
    const configMap = IsMap(config) ? config : {};
    services.push({
      name,
      image: ExtractScalar(configMap["image"]),
      build: ExtractBuild(configMap["build"]),
      dependsOn: ExtractStringList(configMap["depends_on"]),
      ports: ExtractStringList(configMap["ports"]),
      volumes: ExtractStringList(configMap["volumes"]),
      networks: ExtractStringList(configMap["networks"]),
      environment: ExtractEnvironment(configMap["environment"]),
    });
  }
  // Duplicate keys anywhere in the document that shadow a service name mean the same service was declared twice (the first definition wins).
  for (const key of ctx.duplicateKeys) {
    if (services.some((service) => service.name === key) && !issues.includes("duplicate service name: " + key)) issues.push("duplicate service name: " + key);
  }
  // A service with neither image nor build is unrunnable and compose would reject it.
  for (const service of services) {
    if (service.image === null && service.build === null) issues.push("service " + service.name + " has no image and no build");
  }
  // Every depends_on entry must name another service declared in the same file.
  for (const service of services) {
    for (const dep of service.dependsOn) {
      if (!services.some((candidate) => candidate.name === dep)) issues.push("service " + service.name + " depends on unknown service " + dep);
    }
  }
  return {services, networks: ExtractTopLevelNames(rootMap["networks"]), volumes: ExtractTopLevelNames(rootMap["volumes"]), issues};
}

/**
 * Strip comments and blank lines, and pair every remaining line with its indentation.
 * PURE: builds and returns a fresh list; the input string is never mutated.
 */
function PrepareLines(source: string): YamlLine[] {
  const lines: YamlLine[] = [];
  for (const rawLine of source.split(/\r?\n/)) {
    const stripped = StripYamlComment(rawLine);
    const content = stripped.trim();
    // Blank lines carry no structure.
    if (content.length === 0) continue;
    const indent = stripped.length - stripped.trimStart().length;
    lines.push({indent, content});
  }
  return lines;
}

/**
 * Strip an inline "#" comment from a YAML line, but only outside quoted strings and only at line start or after whitespace (a "#" glued into a token is data, not a comment).
 * PURE: character scanning only.
 */
function StripYamlComment(line: string): string {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (ch === "\"" && !inSingle) inDouble = !inDouble;
    else if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === "#" && !inSingle && !inDouble) {
      if (i === 0 || /\s/.test(line[i - 1]!)) return line.slice(0, i);
    }
  }
  return line;
}

/**
 * Parse the block starting at the cursor into a YAML subset value: a list when the block opens with "- ", a mapping otherwise.
 * PURE: reads the prepared lines through the shared cursor and returns a fresh value.
 */
function ParseBlock(cursor: ParseCursor, lines: YamlLine[], indent: number, ctx: ParseContext): YamlValue {
  const first = lines[cursor.index]!;
  if (first.content === "-" || first.content.startsWith("- ")) return ParseListBlock(cursor, lines, indent, ctx);
  return ParseMapBlock(cursor, lines, indent, ctx);
}

/**
 * Parse a "- item" list block at one indentation level.
 * PURE: consumes lines through the shared cursor and returns a fresh list.
 */
function ParseListBlock(cursor: ParseCursor, lines: YamlLine[], indent: number, ctx: ParseContext): YamlValue {
  const items: YamlValue[] = [];
  while (cursor.index < lines.length) {
    const line = lines[cursor.index]!;
    if (line.indent !== indent || (line.content !== "-" && !line.content.startsWith("- "))) break;
    const itemText = line.content === "-" ? "" : line.content.slice(2).trim();
    // A bare "-" opens a nested block on any deeper indent.
    if (itemText.length === 0) {
      cursor.index += 1;
      if (cursor.index < lines.length && lines[cursor.index]!.indent > indent) items.push(ParseBlock(cursor, lines, lines[cursor.index]!.indent, ctx));
      else items.push("");
      continue;
    }
    if (LooksLikeKeyValue(itemText)) {
      // "- key: value" starts a map item whose first key rides on the dash line; parse it by virtually indenting the remainder.
      lines[cursor.index] = {indent: indent + 2, content: itemText};
      items.push(ParseBlock(cursor, lines, indent + 2, ctx));
      continue;
    }
    items.push(ParseScalar(itemText));
    cursor.index += 1;
  }
  return items;
}

/**
 * Parse a "key: value" mapping block at one indentation level; duplicate keys keep the first definition and record the collision.
 * PURE: consumes lines through the shared cursor and returns a fresh map.
 */
function ParseMapBlock(cursor: ParseCursor, lines: YamlLine[], indent: number, ctx: ParseContext): YamlValue {
  const map: { [key: string]: YamlValue } = {};
  while (cursor.index < lines.length) {
    const line = lines[cursor.index]!;
    if (line.indent !== indent) break;
    if (line.content === "-" || line.content.startsWith("- ")) break;
    const splitIdx = FindKeySplit(line.content);
    // Unparseable lines are skipped rather than guessed at.
    if (splitIdx < 0) {
      cursor.index += 1;
      continue;
    }
    const key = line.content.slice(0, splitIdx).trim().replace(/^["']|["']$/g, "");
    const rest = line.content.slice(splitIdx + 1).trim();
    if (map[key] !== undefined) {
      // A duplicate key keeps the first definition; the caller surfaces the collision as an issue.
      ctx.duplicateKeys.push(key);
      cursor.index += 1;
      if (rest.length === 0 && cursor.index < lines.length && lines[cursor.index]!.indent > indent) ParseBlock(cursor, lines, lines[cursor.index]!.indent, ctx);
      continue;
    }
    cursor.index += 1;
    if (rest.length > 0) {
      map[key] = ParseScalar(rest);
      continue;
    }
    // An empty value opens a nested block on the next deeper indent, or an empty value.
    if (cursor.index < lines.length && lines[cursor.index]!.indent > indent) map[key] = ParseBlock(cursor, lines, lines[cursor.index]!.indent, ctx);
    else map[key] = "";
  }
  return map;
}

/**
 * Parse one scalar: unquote it, and honor the "{}"/"[]" empty flow forms (the only flow syntax the subset supports).
 * PURE: returns a fresh value for the given text.
 */
function ParseScalar(text: string): YamlValue {
  const trimmed = text.trim();
  if (trimmed === "{}") return {};
  if (trimmed === "[]") return [];
  return trimmed.replace(/^"(.*)"$/, "$1").replace(/^'(.*)'$/, "$1");
}

/**
 * True when a text fragment carries a "key:" or "key: value" shape (quoted scalars stay scalars even when they contain colons).
 * PURE: a read-only shape check.
 */
function LooksLikeKeyValue(text: string): boolean {
  if (text.startsWith("\"") || text.startsWith("'")) return false;
  return FindKeySplit(text) >= 0;
}

/**
 * Find the index of the key/value colon in a line: the first ":" outside quotes that ends the line or is followed by a space (a colon glued to the next character, as in "8080:80", is scalar data).
 * PURE: a read-only scan.
 */
function FindKeySplit(content: string): number {
  let inSingle = false;
  let inDouble = false;
  for (let i = 0; i < content.length; i++) {
    const ch = content[i]!;
    if (ch === "\"" && !inSingle) inDouble = !inDouble;
    else if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === ":" && !inSingle && !inDouble) {
      if (i === content.length - 1 || content[i + 1] === " ") return i;
    }
  }
  return -1;
}

/**
 * Type guard for the mapping variant of a YAML subset value.
 * PURE: a read-only type test.
 */
function IsMap(value: YamlValue): value is { [key: string]: YamlValue } {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Extract a scalar string field, or null when the field is missing or empty.
 * PURE: returns a string or null without side effects.
 */
function ExtractScalar(value: YamlValue): string | null {
  if (typeof value === "string" && value.trim().length > 0) return value.trim();
  return null;
}

/**
 * Extract the build field: a scalar context string, or the context (falling back to the dockerfile) out of the build mapping form.
 * PURE: returns a string or null without side effects.
 */
function ExtractBuild(value: YamlValue): string | null {
  if (typeof value === "string" && value.trim().length > 0) return value.trim();
  if (IsMap(value)) {
    const context = ExtractScalar(value["context"]);
    if (context !== null) return context;
    return ExtractScalar(value["dockerfile"]);
  }
  return null;
}

/**
 * Extract a string-list field: list items as written, the keys of the mapping form, or a lone scalar as a single entry.
 * PURE: returns a fresh list without side effects.
 */
function ExtractStringList(value: YamlValue): string[] {
  if (Array.isArray(value)) return value.filter((item) => typeof item === "string");
  if (IsMap(value)) return Object.keys(value);
  if (typeof value === "string" && value.trim().length > 0) return [value.trim()];
  return [];
}

/**
 * Extract environment entries as "KEY=value" strings from either the list form ("KEY=value") or the mapping form ("KEY: value").
 * PURE: returns a fresh list without side effects.
 */
function ExtractEnvironment(value: YamlValue): string[] {
  if (Array.isArray(value)) return value.filter((item) => typeof item === "string");
  if (IsMap(value)) {
    const entries: string[] = [];
    for (const [key, entry] of Object.entries(value)) {
      entries.push(typeof entry === "string" && entry.length > 0 ? key + "=" + entry : key);
    }
    return entries;
  }
  return [];
}

/**
 * Extract the names of a top-level "volumes:" or "networks:" declaration (its keys, or its string list items).
 * PURE: returns a fresh list without side effects.
 */
function ExtractTopLevelNames(value: YamlValue): string[] {
  if (Array.isArray(value)) return value.filter((item) => typeof item === "string");
  if (IsMap(value)) return Object.keys(value);
  return [];
}
