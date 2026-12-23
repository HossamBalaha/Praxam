/**
 * run-order.ts — the pure scheduler core of the "Run-All Dependency
 * Graph Execution" feature (src/app/api/run-all/route.ts).
 *
 * The batch route used to walk its queued files in plain queue order
 * (bounded-parallel, MAX_PARALLEL=4). When the folder's Python files
 * import EACH OTHER, that order is wrong half the time: a script that
 * imports a sibling generator runs before the data it needs exists.
 * This module turns the queue into a dependency-aware schedule:
 *
 *   ▸ ExtractRunOrderEdges(files) — builds the DAG's edges: each queued
 *     PYTHON file's local imports are resolved to SIBLING files in the
 *     same folder root (`import util` / `from util import x` from
 *     "sub/a.py" resolves to "sub/util.py", relative dots climb and
 *     package names map to `pkg/mod.py` or `pkg/__init__.py`), using
 *     dep-graph.ts's battle-tested import extractor as the reference
 *     implementation. Non-Python files carry no edges — they keep queue
 *     order. Imports that resolve to nothing in the queue (stdlib, pip
 *     packages, files outside the batch) are ignored.
 *   ▸ ScheduleRunOrder(names, edges) — the pure topo scheduler: Kahn's
 *     algorithm over the edge set, emitting WAVES (wave k starts only
 *     after wave k-1 fully finished, so a file never runs before its
 *     dependencies; independent files all land in wave 0 and still
 *     saturate the bounded pool). A CYCLE (a↔b, self-import, or anything
 *     stuck behind one) cannot be topologically scheduled — those files
 *     FALL BACK to queue order as one final wave, and every cycle is
 *     reported in `cycles` so the route can log it honestly in the
 *     batch result instead of silently mangling the order.
 *
 * Pure only: no fs, no spawn, no DOM — the unit tests cover dependency
 * chains, diamonds, cycles and the empty input.
 */

import {extractImports} from "@/lib/dep-graph";

/** One queued file as the scheduler sees it. */
export interface RunOrderFile {
    /** The queue-relative file path ("app.py", "pkg/util.py" — the same
     *  identity the batch's BatchResult.file carries). */
    name: string;
    /** True for Python sources — the only kind parsed for imports. */
    python: boolean;
    /** The file's text ("" for non-Python files — they carry no edges). */
    source: string;
}

/** One dependency edge: `from` WAITS for `to` (from imports to). */
export interface RunOrderEdge {
    from: string;
    to: string;
}

/** The full scheduling plan. */
export interface RunOrderPlan {
    /** Ordered execution waves — every file in wave k depends only on
     *  files in earlier waves, so wave k can start once wave k-1 is
     *  fully finished (the route's worker pool drains each wave). */
    waves: string[][];
    /** Every import CYCLE discovered, each an ordered node list (the
     *  route logs these honestly in the batch result). Empty for a
     *  well-formed DAG. */
    cycles: string[][];
    /** The files that fell back to queue order (cycle members plus
     *  everything stuck behind a cycle) — always the FINAL wave. */
    fallback: string[];
    /** The flattened execution order (concatenated waves). */
    order: string[];
}

/** The directory part of a queue-relative path ("" at the root). */
function dirOf(name: string): string {
    const slash = name.lastIndexOf("/");
    return slash >= 0 ? name.slice(0, slash) : "";
}

/** Join a directory and a dotted/slash module path into one relative
 *  path ("sub", "pkg.mod" → "sub/pkg/mod"). */
function joinDir(dir: string, modPath: string): string {
    const segments = modPath.split(".");
    return dir ? [dir, ...segments].join("/") : segments.join("/");
}

/** The candidate queue-relative paths one import specifier can name:
 *  the module file (`<base>.py`) and the package init
 *  (`<base>/__init__.py`) — the first one present in the queue wins. */
function candidateTargets(base: string): string[] {
    return [`${base}.py`, `${base}/__init__.py`];
}

/** Resolve ONE import specifier of `importer` against the queued file
 *  set. Python script semantics: a plain `import x` from a file in
 *  directory D resolves against D (the route spawns with cwd = the
 *  file's directory, so sys.path[0] is D), relative dots climb from D,
 *  and dotted names map to nested paths. Returns the resolved queued
 *  name, or null when the specifier names nothing in the queue (stdlib,
 *  a pip package, an external file). Pure. */
function resolveSpecifier(spec: string, importer: string, nameSet: Set<string>): string | null {
    if (!spec || spec === ".") return null;
    if (spec.startsWith(".")) {
        // Python-relative: one dot = the importer's own directory, each
        // extra dot climbs one level ("..mod" from "a/b.py" → "a/mod").
        const dots = spec.match(/^\.+/)![0].length;
        const rest = spec.slice(dots);
        let dir = dirOf(importer);
        for (let i = 1; i < dots; i++) {
            const slash = dir.lastIndexOf("/");
            dir = slash >= 0 ? dir.slice(0, slash) : "";
        }
        if (!rest) return null;
        const base = joinDir(dir, rest);
        for (const candidate of candidateTargets(base)) {
            if (nameSet.has(candidate)) return candidate;
        }
        return null;
    }
    // Bare or dotted absolute-looking module — resolved against the
    // importer's directory ("import util" from sub/a.py → sub/util.py;
    // "import pkg.mod" → sub/pkg/mod.py).
    const base = joinDir(dirOf(importer), spec);
    for (const candidate of candidateTargets(base)) {
        if (nameSet.has(candidate)) return candidate;
    }
    return null;
}

/** Build the batch's dependency edges: every queued PYTHON file's local
 *  imports resolved to queued sibling files. Self-imports and
 *  duplicate edges are dropped; non-Python files contribute nothing.
 *  Pure. */
export function ExtractRunOrderEdges(files: RunOrderFile[]): RunOrderEdge[] {
    const nameSet = new Set(files.map((f) => f.name));
    const edges: RunOrderEdge[] = [];
    const seen = new Set<string>();
    for (const file of files) {
        if (!file.python || !file.source) continue;
        // The reference Python import extractor (dep-graph.ts) — the
        // same dialect the Visual Dependency Graph parses.
        const specifiers = extractImports({path: file.name, ext: "py", text: file.source});
        for (const spec of specifiers) {
            const target = resolveSpecifier(spec, file.name, nameSet);
            if (!target || target === file.name) continue;
            const key = `${file.name}\u0000${target}`;
            if (seen.has(key)) continue;
            seen.add(key);
            edges.push({from: file.name, to: target});
        }
    }
    return edges;
}

/** The pure TOPOLOGICAL scheduler — files + edges → ordered waves.
 *
 *  Kahn's algorithm with input-order tie-breaking: wave 0 is every
 *  file with no dependencies (the route's pool saturates on it),
 *  wave k+1 is everything unblocked by the waves before it, and
 *  orderings inside a wave preserve the queue's. Whatever never
 *  unblocks is CYCLE-INVOLVED: those files fall back to queue order as
 *  one final wave (so the batch still runs them, in the order the user
 *  queued them) and each actual cycle is reported via Tarjan SCC over
 *  the leftover subgraph. Pure. */
export function ScheduleRunOrder(names: string[], edges: RunOrderEdge[]): RunOrderPlan {
    // Index by input order for deterministic tie-breaking.
    const indexOf = new Map(names.map((n, i) => [n, i]));
    // Only edges with BOTH endpoints in the queue count.
    const deps = new Map<string, Set<string>>();
    const dependents = new Map<string, Set<string>>();
    for (const name of names) {
        deps.set(name, new Set());
        dependents.set(name, new Set());
    }
    for (const e of edges) {
        if (!deps.has(e.from) || !deps.has(e.to)) continue;
        if (e.from === e.to) continue;
        deps.get(e.from)!.add(e.to);
        dependents.get(e.to)!.add(e.from);
    }

    // Kahn waves — newly-ready files sort by queue index so a wave is
    // deterministic regardless of the edge iteration order.
    const waves: string[][] = [];
    const scheduled = new Set<string>();
    let frontier = names.filter((n) => (deps.get(n)?.size ?? 0) === 0);
    while (frontier.length > 0) {
        waves.push(frontier);
        const next: string[] = [];
        for (const name of frontier) {
            scheduled.add(name);
            for (const dependent of dependents.get(name) ?? []) {
                deps.get(dependent)!.delete(name);
            }
        }
        for (const name of names) {
            if (scheduled.has(name)) continue;
            if (next.includes(name)) continue;
            if ((deps.get(name)?.size ?? 0) === 0) next.push(name);
        }
        next.sort((a, b) => (indexOf.get(a) ?? 0) - (indexOf.get(b) ?? 0));
        frontier = next;
    }

    // The leftovers are cycle members plus everything stuck behind a
    // cycle — queue order is the honest fallback for all of them.
    const leftover = names.filter((n) => !scheduled.has(n));
    const cycles = leftover.length > 0 ? findCycles(leftover, edges) : [];
    // SELF-IMPORTS never block scheduling (the deps table skips them —
    // a file importing itself still lands in wave 0, which IS queue
    // order, so no fallback wave is needed), but they ARE import cycles
    // and the batch result must log them honestly too. Ones among the
    // leftover were reported above; this pass covers the scheduled ones.
    const nameSet = new Set(names);
    const reportedSelfLoops = new Set<string>();
    for (const e of edges) {
        if (e.from !== e.to || !nameSet.has(e.from) || leftover.includes(e.from)) continue;
        if (reportedSelfLoops.has(e.from)) continue;
        reportedSelfLoops.add(e.from);
        cycles.push([e.from]);
    }

    const wavesOut: string[][] = [...waves];
    if (leftover.length > 0) {
        wavesOut.push(leftover);
    }
    return {
        waves: wavesOut,
        cycles,
        fallback: leftover,
        order: wavesOut.flat(),
    };
}

/** Every import CYCLE among the leftover nodes — Tarjan's strongly
 *  connected components over the leftover subgraph, keeping components
 *  of size > 1 and self-looping singletons. Each cycle list is sorted
 *  by queue order for a stable, readable report. Pure. */
function findCycles(leftover: string[], edges: RunOrderEdge[]): string[][] {
    const leftoverSet = new Set(leftover);
    const indexOf = new Map(leftover.map((n, i) => [n, i]));
    const adj = new Map<string, string[]>(leftover.map((n) => [n, []]));
    for (const e of edges) {
        if (!leftoverSet.has(e.from) || !leftoverSet.has(e.to)) continue;
        adj.get(e.from)!.push(e.to);
    }
    // Tarjan SCC (iterative-friendly via recursion over ≤50 nodes).
    let index = 0;
    const stack: string[] = [];
    const onStack = new Set<string>();
    const indices = new Map<string, number>();
    const low = new Map<string, number>();
    const cycles: string[][] = [];
    const strongConnect = (v: string): void => {
        indices.set(v, index);
        low.set(v, index);
        index++;
        stack.push(v);
        onStack.add(v);
        for (const w of adj.get(v) ?? []) {
            if (!indices.has(w)) {
                strongConnect(w);
                low.set(v, Math.min(low.get(v)!, low.get(w)!));
            } else if (onStack.has(w)) {
                low.set(v, Math.min(low.get(v)!, indices.get(w)!));
            }
        }
        if (low.get(v) === indices.get(v)) {
            const component: string[] = [];
            let w: string | undefined;
            do {
                w = stack.pop();
                if (w === undefined) break;
                onStack.delete(w);
                component.push(w);
            } while (w !== v);
            // A single node is only a cycle when it imports ITSELF.
            const selfLoop = component.length === 1 && adj.get(component[0]!)?.includes(component[0]!) === true;
            if (component.length > 1 || selfLoop) {
                component.sort((a, b) => (indexOf.get(a) ?? 0) - (indexOf.get(b) ?? 0));
                cycles.push(component);
            }
        }
    };
    for (const v of leftover) {
        if (!indices.has(v)) strongConnect(v);
    }
    return cycles;
}
