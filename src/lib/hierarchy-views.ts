/**
 * hierarchy-views.ts — pure builders for the Call / Type hierarchy
 * views (parity item). Input: the flat rows /api/hierarchy's fixed
 * Python snippet emits; output: the trees the dialog renders.
 *
 * Resolution model (v0.4.0, name-based — no cross-module import
 * resolution): a call matches a def by NAME; a class base matches a
 * ClassDef by NAME (the LAST identifier of dotted bases). Methods
 * carry their enclosing class ("Class.method"). Pure + unit-tested.
 *
 * Duplicate names (#34): every symbol reference goes through
 * resolveDef — (1) a def in the referencing file wins, (2) else the
 * unique project-wide def with that name, (3) else the FIRST def,
 * and the node is marked ambiguous (the dialog shows a "?" badge and
 * the file column so the user can double-check).
 *
 * Recursion (#38): call views expand callers-of-callers and
 * callees-of-callees. Each node carries depth + a children array;
 * repeated subtrees are built once (subtrees memo) and the whole
 * view is capped at MAX_NODES (truncated reports the dropped rows —
 * the dialog renders "+N more not shown").
 */

/** One def/class row from the Python walker. */
export interface HierarchyDefRow {
    kind: "def" | "class";
    /** Bare name for defs at module level / any class name. */
    name: string;
    /** Enclosing class for methods ("Class"), else null. */
    cls: string | null;
    file: string;
    line: number;
    /** Base class names (classes only; the LAST identifier of dotted). */
    bases: string[];
}

/** One call site row. */
export interface HierarchyCallRow {
    /** The callee's bare name as written at the call site. */
    name: string;
    /** Enclosing function ("Class.method" for methods), "<module>" at top level. */
    caller: string;
    file: string;
    line: number;
}

/** A tree node the dialog renders. */
export interface HierarchyNode {
    /** Display label — qualified for methods ("Class.method"). */
    label: string;
    /** The bare symbol name — what "Find references" searches and what
     *  the debug frame highlight compares against. */
    name: string;
    file: string;
    line: number;
    depth: number;
    /** True when this name maps to several defs in different files and
     *  none of them sits in the referencing file (#34) — the row points
     *  at the FIRST def; check the file column. */
    ambiguous: boolean;
    /** How many defs share this name (present on ambiguous rows — the
     *  dialog's badge title). */
    defCount?: number;
    /** Recursive children (#38): callers-of-callers / callees-of-callees.
     *  Undefined for flat (type-view) rows; empty for leaves. */
    children?: HierarchyNode[];
}

/** The call-hierarchy answer. */
export interface CallHierarchyView {
    target: HierarchyNode;
    /** Callers of the target, each with its own callers as children. */
    callers: HierarchyNode[];
    /** Callees of the target, each with its own callees as children. */
    callees: HierarchyNode[];
    /** Rows dropped once the MAX_NODES cap hit (per section) — the dialog
     *  shows "+N more not shown". Zeroed when nothing was dropped. */
    truncated: {callers: number; callees: number};
}

/** The type-hierarchy answer. */
export interface TypeHierarchyView {
    target: HierarchyNode;
    /** Base classes, outermost first. */
    ancestors: HierarchyNode[];
    /** Direct subclasses. */
    descendants: HierarchyNode[];
}

/** Deepest expansion level for call views (#38): depth 1 is direct
 *  callers/callees, MAX_DEPTH is the last expanded level. */
export const MAX_DEPTH = 5;
/** Total node budget per call view (both directions share it). */
export const MAX_NODES = 400;

/** def rows keyed by bare name → EVERY definition with that name
 *  (the per-reference disambiguation happens in resolveDef). */
function defsByName(defs: HierarchyDefRow[]): Map<string, HierarchyDefRow[]> {
    const m = new Map<string, HierarchyDefRow[]>();
    for (const d of defs) {
        const list = m.get(d.name) ?? [];
        list.push(d);
        m.set(d.name, list);
    }
    return m;
}

/** One resolved symbol reference (#34). */
interface ResolvedRef {
    def: HierarchyDefRow | null;
    ambiguous: boolean;
    count: number;
}

/** Resolve a symbol reference against every def sharing its name:
 *  (1) a definition in the referencing file (sameFile) wins —
 *  (2) else the unique project-wide def with that name —
 *  (3) else the FIRST def, marked ambiguous. */
function resolveDef(
    list: HierarchyDefRow[] | undefined,
    kind: "def" | "class",
    sameFile: string | null
): ResolvedRef {
    const candidates = (list ?? []).filter((d) => d.kind === kind);
    if (candidates.length === 0) return {def: null, ambiguous: false, count: 0};
    const local = sameFile ? candidates.find((d) => d.file === sameFile) : undefined;
    if (local) return {def: local, ambiguous: false, count: candidates.length};
    if (candidates.length === 1) return {def: candidates[0], ambiguous: false, count: 1};
    return {def: candidates[0], ambiguous: true, count: candidates.length};
}

function toNode(d: HierarchyDefRow, depth: number, res: ResolvedRef): HierarchyNode {
    return {
        label: d.cls ? `${d.cls}.${d.name}` : d.name,
        name: d.name,
        file: d.file,
        line: d.line,
        depth,
        ambiguous: res.ambiguous,
        ...(res.ambiguous ? {defCount: res.count} : {}),
    };
}

/** Shared mutable state for one buildCallView run. */
interface BuildCtx {
    byName: Map<string, HierarchyDefRow[]>;
    calls: HierarchyCallRow[];
    /** Remaining node budget (MAX_NODES, shared by both directions). */
    budget: {left: number};
    /** Rows encountered after the cap hit (per section). */
    dropped: {callers: number; callees: number};
    /** Subtree memo + cycle guard (#38), keyed
     *  `${kind}:${file}:${name}:${depth}`: a built subtree is REUSED
     *  when the same def shows up at the same depth again (diamond
     *  graphs); null marks the subtree currently being built, so a
     *  reentrant request (a cycle on the build path) is cut to a leaf.
     *  Recursion is depth-bounded by MAX_DEPTH regardless. */
    subtrees: Map<string, HierarchyNode[] | null>;
}

/** The caller row for one call-site row (the CALLER's resolved def
 *  location, preferring a def in the call site's file). */
function callerRowFromCall(c: HierarchyCallRow, depth: number, ctx: BuildCtx): HierarchyNode {
    // Resolve the caller's def location — its name = the bare tail.
    const callerName = c.caller === "<module>" ? null : c.caller.split(".").pop() ?? null;
    const r = callerName
        ? resolveDef(ctx.byName.get(callerName), "def", c.file)
        : {def: null, ambiguous: false, count: 0};
    return {
        label: c.caller,
        name: callerName ?? c.caller,
        file: r.def?.file ?? c.file,
        line: r.def?.line ?? c.line,
        depth,
        ambiguous: r.ambiguous,
        ...(r.ambiguous ? {defCount: r.count} : {}),
        children: [],
    };
}

/** The callee row for one call-site row (the CALLEE's resolved def
 *  location, preferring a def in the caller's file). */
function calleeRowFromCall(c: HierarchyCallRow, depth: number, ctx: BuildCtx): HierarchyNode {
    const r = resolveDef(ctx.byName.get(c.name), "def", c.file);
    return {
        label: r.def ? (r.def.cls ? `${r.def.cls}.${r.def.name}` : r.def.name) : `${c.name} (builtin/unknown)`,
        name: c.name,
        file: r.def?.file ?? c.file,
        line: r.def?.line ?? c.line,
        depth,
        ambiguous: r.ambiguous,
        ...(r.ambiguous ? {defCount: r.count} : {}),
        children: [],
    };
}

/** Children of a node — memoized per (kind, file, name, depth). */
function expand(node: HierarchyNode, kind: "callers" | "callees", ctx: BuildCtx): HierarchyNode[] {
    if (node.depth + 1 > MAX_DEPTH) return [];
    const key = `${kind}:${node.file}:${node.name}:${node.depth}`;
    const memo = ctx.subtrees.get(key);
    if (memo === null) return [];
    if (memo) return memo;
    ctx.subtrees.set(key, null);
    const out = kind === "callers" ? callerRows(node, ctx) : calleeRows(node, ctx);
    ctx.subtrees.set(key, out);
    return out;
}

/** Callers of `node`'s symbol: every call row whose callee name
 *  matches, deduped by (caller, file), each row's own callers as its
 *  children (callers-of-callers). */
function callerRows(node: HierarchyNode, ctx: BuildCtx): HierarchyNode[] {
    const out: HierarchyNode[] = [];
    const seen = new Set<string>();
    for (const c of ctx.calls) {
        if (c.name !== node.name) continue;
        const dk = `${c.file}:${c.caller}`;
        if (seen.has(dk)) continue;
        seen.add(dk);
        if (ctx.budget.left <= 0) {
            ctx.dropped.callers += 1;
            continue;
        }
        const row = callerRowFromCall(c, node.depth + 1, ctx);
        ctx.budget.left -= 1;
        row.children = expand(row, "callers", ctx);
        out.push(row);
    }
    out.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
    return out;
}

/** Callees of `node`'s def (matched by its qualified label): distinct
 *  callee names inside its body, each row's own callees as children
 *  (callees-of-callees). */
function calleeRows(node: HierarchyNode, ctx: BuildCtx): HierarchyNode[] {
    const out: HierarchyNode[] = [];
    const seen = new Set<string>();
    for (const c of ctx.calls) {
        if (c.caller !== node.label) continue;
        if (seen.has(c.name)) continue;
        seen.add(c.name);
        if (ctx.budget.left <= 0) {
            ctx.dropped.callees += 1;
            continue;
        }
        const row = calleeRowFromCall(c, node.depth + 1, ctx);
        ctx.budget.left -= 1;
        row.children = expand(row, "callees", ctx);
        out.push(row);
    }
    out.sort((a, b) => a.label.localeCompare(b.label));
    return out;
}

/** Build the call view for a target symbol (bare name). */
export function buildCallView(
    defs: HierarchyDefRow[],
    calls: HierarchyCallRow[],
    targetName: string
): CallHierarchyView | null {
    const byName = defsByName(defs);
    // The target: the request carries only a name, so same-file
    // preference cannot apply — unique wins, else first + ambiguous.
    const targetRes = resolveDef(byName.get(targetName), "def", null);
    if (!targetRes.def) return null;
    const targetDefs = (byName.get(targetName) ?? []).filter((d) => d.kind === "def");
    const target = toNode(targetRes.def, 0, targetRes);

    const ctx: BuildCtx = {
        byName,
        calls,
        budget: {left: MAX_NODES},
        dropped: {callers: 0, callees: 0},
        subtrees: new Map(),
    };

    // Callers (depth 1): rows whose callee name matches the target,
    // deduped by (caller, file) — callers-of-callers ride expand().
    const callers = callerRows(
        {label: target.label, name: targetName, file: target.file, line: target.line, depth: 0, ambiguous: false},
        ctx
    );

    // Callees (depth 1): distinct callee names inside the target's
    // own body — approximated by call rows whose CALLER matches the
    // target's qualified names (bare or Class.method, any same-named
    // def). Callees-of-callees ride expand().
    const targetKeys = new Set<string>(targetDefs.map((d) => (d.cls ? `${d.cls}.${d.name}` : d.name)));
    const calleeSeen = new Set<string>();
    const callees: HierarchyNode[] = [];
    for (const c of calls) {
        if (!targetKeys.has(c.caller)) continue;
        if (calleeSeen.has(c.name)) continue;
        calleeSeen.add(c.name);
        if (ctx.budget.left <= 0) {
            ctx.dropped.callees += 1;
            continue;
        }
        const row = calleeRowFromCall(c, 1, ctx);
        ctx.budget.left -= 1;
        row.children = expand(row, "callees", ctx);
        callees.push(row);
    }
    callees.sort((a, b) => a.label.localeCompare(b.label));

    return {target, callers, callees, truncated: {callers: ctx.dropped.callers, callees: ctx.dropped.callees}};
}

/** Build the type view for a class name. */
export function buildTypeView(
    defs: HierarchyDefRow[],
    className: string
): TypeHierarchyView | null {
    const byName = defsByName(defs);
    const targetRes = resolveDef(byName.get(className), "class", null);
    if (!targetRes.def) return null;
    const targetDef = targetRes.def;
    const target = toNode(targetDef, 0, targetRes);

    // Ancestors: walk bases outward (name-based, cycle-guarded). A
    // base written in `x.py` prefers a def in x.py (#34) — same rules
    // as every other reference.
    const ancestors: HierarchyNode[] = [];
    const seen = new Set<string>([className]);
    let frontier: Array<{base: string; fromFile: string}> = targetDef.bases.map((b) => ({base: b, fromFile: targetDef.file}));
    let depth = 1;
    while (frontier.length > 0 && depth < 8) {
        const next: Array<{base: string; fromFile: string}> = [];
        for (const item of frontier) {
            if (item.base === "object" || seen.has(item.base)) continue;
            seen.add(item.base);
            const r = resolveDef(byName.get(item.base), "class", item.fromFile);
            if (r.def) {
                const bd = r.def;
                ancestors.push(toNode(bd, depth, r));
                next.push(...bd.bases.map((b) => ({base: b, fromFile: bd.file})));
            } else {
                ancestors.push({
                    label: `${item.base} (external)`,
                    name: item.base,
                    file: "-",
                    line: 0,
                    depth,
                    ambiguous: false,
                });
            }
        }
        frontier = next;
        depth += 1;
    }

    // Descendants: direct subclasses only (name-based).
    const descendants: HierarchyNode[] = [];
    for (const d of defs) {
        if (d.kind !== "class" || d.name === className) continue;
        if (d.bases.some((b) => b === className)) {
            descendants.push(toNode(d, 1, {def: d, ambiguous: false, count: 1}));
        }
    }
    descendants.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
    return {target, ancestors, descendants};
}
