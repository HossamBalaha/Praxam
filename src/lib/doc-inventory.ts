/**
 * doc-inventory.ts — the PURE project-documentation inventory behind
 * Docstring Studio's "Generate README section" action.
 *
 * BuildDocInventory takes the project's Python module sources (plain
 * strings — the server route walks the folder, the tests feed
 * fixtures) and extracts, per module, the PUBLIC surface: the module
 * docstring, every def / async def with its parameter names and 1-based
 * line, every class with its methods, and the `__all__` export list.
 * _private and __dunder__ names are skipped (they are not API).
 *
 * RenderReadmeSection turns that inventory into a deterministic
 * Markdown draft — one section per module, one bullet per public
 * function / class with the docstring's first sentence as the
 * description and the source line for reference. Pure string math in
 * both directions: the inventory needs no AI, and the draft is
 * completely offline; the optional AI polish pass lives in the
 * component (one /api/ai-chat call), never here.
 *
 * Unit-tested in __tests__/doc-inventory.test.ts (counts, line refs,
 * the __all__ parsing, private-name skipping, the renderer's shape).
 */

/** One public function (or method) of a module. */
export interface InventoryFunction {
    /** The bare function name. */
    name: string;
    /** 1-based line of the def keyword (decorator lines are skipped). */
    line: number;
    /** The parameter names (self/cls included — the renderer strips them). */
    params: string[];
    /** The first sentence of the docstring, when present. */
    doc: string | null;
}

/** One public class of a module. */
export interface InventoryClass {
    /** The bare class name. */
    name: string;
    /** 1-based line of the class keyword. */
    line: number;
    /** The first sentence of the docstring, when present. */
    doc: string | null;
    /** The class's public methods (already self/cls-stripped params). */
    methods: InventoryFunction[];
}

/** One module's public surface. */
export interface InventoryModule {
    /** The module's project-relative path ("pkg/service.py"). */
    path: string;
    /** The first sentence of the module docstring, when present. */
    doc: string | null;
    /** The module-level public functions, line-ascending. */
    functions: InventoryFunction[];
    /** The public classes, line-ascending. */
    classes: InventoryClass[];
    /** The names listed in `__all__` (empty when the module has none). */
    exports: string[];
}

/** The whole project's inventory + totals. */
export interface DocInventory {
    modules: InventoryModule[];
    totals: {modules: number; functions: number; classes: number; exports: number};
}

/** The def / class header patterns (matched on comment/string-masked lines). */
const DEF_RE = /^(\s*)(?:async\s+)?def\s+([A-Za-z_]\w*)\s*\(([^)]*)\)/;
const CLASS_RE = /^(\s*)class\s+([A-Za-z_]\w*)/;

/** True for names the README deliberately skips (private + dunder). */
function isPublicName(name: string): boolean {
    return !name.startsWith("_");
}

/** The first sentence (or first line, whichever ends first) of a
 *  docstring body, trimmed — the one-line description the bullets show. */
function firstSentence(text: string): string | null {
    const flat = text.trim();
    if (flat.length === 0) return null;
    // The first sentence ends at the first . ! ? — else the whole first line.
    const stop = flat.search(/[.!?](\s|$)/);
    const cut = stop >= 0 ? stop + 1 : flat.indexOf("\n");
    const out = (cut >= 0 ? flat.slice(0, cut) : flat).trim();
    return out.length > 0 ? out : null;
}

/** Extract the docstring that immediately follows a header line (the
 *  first body statement being a string literal). Handles one-liners
 *  and multi-line triple-quoted bodies; returns null when absent.
 *  headerIdx −1 scans from the file's first line (the module level).
 *  Blank and comment-only lines are skipped — a shebang or license
 *  header never hides the module docstring. */
function docstringAfterHeader(lines: string[], headerIdx: number): string | null {
    for (let i = headerIdx + 1; i < lines.length; i++) {
        const t = lines[i].trim();
        if (t.length === 0 || t.startsWith("#")) continue;
        // The first statement decides: a string literal is a docstring,
        // anything else means there is none.
        const q = t.startsWith('"""') ? '"""' : t.startsWith("'''") ? "'''" : null;
        if (q === null) return null;
        const rest = t.slice(q.length);
        const close = rest.indexOf(q);
        if (close >= 0) return rest.slice(0, close); // one-liner
        const collected: string[] = [rest];
        for (let k = i + 1; k < lines.length; k++) {
            const end = lines[k].indexOf(q);
            if (end >= 0) {
                collected.push(lines[k].slice(0, end));
                return collected.join("\n");
            }
            collected.push(lines[k]);
        }
        return collected.join("\n"); // unterminated — best-effort
    }
    return null;
}

/** Parse the names out of `__all__ = [...]` / `__all__ += [...]`. */
function parseAllExports(source: string): string[] {
    const out: string[] = [];
    const re = /__all__\s*(?:\+?=)\s*\[([^\]]*)\]/g;
    for (const m of source.matchAll(re)) {
        for (const entry of m[1].split(",")) {
            const name = entry.trim().replace(/^["']|["']$/g, "");
            if (name.length > 0 && !out.includes(name)) out.push(name);
        }
    }
    return out;
}

/** Parse the parameter names out of a def's parameter-list text. */
function parseParamNames(paramText: string): string[] {
    const out: string[] = [];
    for (const raw of paramText.split(",")) {
        const entry = raw.trim();
        if (entry.length === 0 || entry === "*" || entry === "/") continue;
        // Strip defaults, annotations and the variadic markers.
        const name = entry.split(/[:=]/)[0].replace(/^[*]+/, "").trim();
        if (/^[A-Za-z_]\w*$/.test(name) && !out.includes(name)) out.push(name);
    }
    return out;
}

/** Build one module's inventory from its source (pure). */
export function BuildModuleInventory(path: string, source: string): InventoryModule {
    const lines = source.split("\n");
    const functions: InventoryFunction[] = [];
    const classes: InventoryClass[] = [];
    // The open class scopes (name + indent) so methods land in their class.
    const classStack: Array<{name: string; indent: number; methods: InventoryFunction[]}> = [];
    for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.trim().length === 0 || line.trim().startsWith("#")) continue;
        const indent = /^[\t ]*/.exec(line)?.[0].replace(/\t/g, "    ").length ?? 0;
        // Close class scopes at a lower-or-equal indent.
        while (classStack.length > 0 && classStack[classStack.length - 1].indent >= indent) classStack.pop();
        const dm = DEF_RE.exec(line);
        if (dm) {
            if (!isPublicName(dm[2])) continue;
            const params = parseParamNames(dm[3]);
            const doc = firstSentence(docstringAfterHeader(lines, i) ?? "");
            const fn: InventoryFunction = {name: dm[2], line: i + 1, params, doc};
            if (classStack.length > 0) {
                // A method (self/cls never appear in the README bullet).
                classStack[classStack.length - 1].methods.push({
                    ...fn,
                    params: params.filter((p) => p !== "self" && p !== "cls"),
                });
            } else {
                functions.push(fn);
            }
            continue;
        }
        const cm = CLASS_RE.exec(line);
        if (cm) {
            if (!isPublicName(cm[2])) continue;
            const cls: InventoryClass = {
                name: cm[2],
                line: i + 1,
                doc: firstSentence(docstringAfterHeader(lines, i) ?? ""),
                methods: [],
            };
            classes.push(cls);
            classStack.push({name: cm[2], indent, methods: cls.methods});
        }
    }
    // The module docstring: the file's first statement (comments skipped).
    const moduleDoc = firstSentence(docstringAfterHeader(lines, -1) ?? "");
    return {path, doc: moduleDoc, functions, classes, exports: parseAllExports(source)};
}

/** Build the whole project's inventory from its module sources (pure).
 *  Modules are processed in the given order; totals count every public
 *  function (module-level + methods) and class. */
export function BuildDocInventory(modules: Array<{path: string; source: string}>): DocInventory {
    const out: InventoryModule[] = [];
    let functions = 0;
    let classes = 0;
    let exports = 0;
    for (const m of modules) {
        const inv = BuildModuleInventory(m.path, m.source);
        functions += inv.functions.length + inv.classes.reduce((n, c) => n + c.methods.length, 0);
        classes += inv.classes.length;
        exports += inv.exports.length;
        out.push(inv);
    }
    return {modules: out, totals: {modules: out.length, functions, classes, exports}};
}

/** Strip a path's extension + leading "./" for the section heading
 *  ("./pkg/service.py" → "pkg/service"). */
function moduleTitle(path: string): string {
    return path.replace(/^\.\//, "").replace(/\.py$/i, "");
}

/** Render the inventory as a Markdown "API overview" section (pure and
 *  deterministic — the AI polish pass, when enabled, rewrites this
 *  draft through /api/ai-chat in the component, never here). */
export function RenderReadmeSection(
    inventory: DocInventory,
    opts?: {projectName?: string}
): string {
    const head = opts?.projectName ? `${opts.projectName} — API overview` : "API overview";
    const lines: string[] = [
        `## ${head}`,
        "",
        `Generated from the project's ${inventory.totals.modules} Python module${inventory.totals.modules === 1 ? "" : "s"} — ${inventory.totals.functions} public function${inventory.totals.functions === 1 ? "" : "s"}, ${inventory.totals.classes} class${inventory.totals.classes === 1 ? "" : "es"}${inventory.totals.exports > 0 ? `, ${inventory.totals.exports} exported name${inventory.totals.exports === 1 ? "" : "s"}` : ""}.`,
        "",
    ];
    if (inventory.modules.length === 0) {
        lines.push("_No Python modules found in this project._", "");
        return lines.join("\n");
    }
    for (const mod of inventory.modules) {
        lines.push(`### \`${moduleTitle(mod.path)}\``, "");
        if (mod.doc) lines.push(mod.doc, "");
        if (mod.exports.length > 0) {
            lines.push(`**Exports:** ${mod.exports.map((e) => `\`${e}\``).join(", ")}`, "");
        }
        if (mod.classes.length > 0) {
            lines.push("**Classes**", "");
            for (const cls of mod.classes) {
                lines.push(`- \`${cls.name}\` (L${cls.line})${cls.doc ? ` — ${cls.doc}` : ""}`);
                for (const m of cls.methods) {
                    lines.push(`  - \`${m.name}(${m.params.join(", ")})\` (L${m.line})${m.doc ? ` — ${m.doc}` : ""}`);
                }
            }
            lines.push("");
        }
        if (mod.functions.length > 0) {
            lines.push("**Functions**", "");
            for (const fn of mod.functions) {
                lines.push(`- \`${fn.name}(${fn.params.join(", ")})\` (L${fn.line})${fn.doc ? ` — ${fn.doc}` : ""}`);
            }
            lines.push("");
        }
        if (mod.classes.length === 0 && mod.functions.length === 0 && mod.exports.length === 0) {
            lines.push("_No public functions or classes._", "");
        }
    }
    return lines.join("\n").trimEnd() + "\n";
}
