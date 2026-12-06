/**
 * The DEPENDENCY GRAPH engine — parses import statements out of a
 * project's source files, resolves them to project files, and lays
 * out the node map the IDE's Visual Dependency Graph renders: an
 * interactive, node-based map of file imports and module dependencies
 * that helps users navigate complex codebases.
 *
 * Pure functions only (no DOM, no React): the extractor reads Python
 * (`import x`, `from x import y`, relative dots, `from . import y`),
 * JavaScript / TypeScript (`import … from "x"`, `require("x")`) and
 * CSS (`@import "x"`) — the three import dialects the IDE's polyglot
 * projects actually carry — and the resolver maps each module name
 * onto a real file of the project:
 *   • relative specifiers resolve against the IMPORTER's directory
 *     (Python `from .utils import x` → the sibling `utils.py`;
 *     JS `../lib/parse` from `src/app.ts` → `lib/parse.ts`);
 *   • dotted package names map onto slash paths with package-init
 *     fallbacks (`pkg.mod` may be `pkg/mod.py` or `pkg/__init__.py`);
 *   • bare stems resolve only when unambiguous across the project.
 * External dependencies (stdlib and pip/npm packages) are collected
 * separately so the view can dim them.
 *
 * The layout is a deterministic layered arrangement (longest-chain
 * layering): entry points left, the modules they import rightward —
 * identical for identical graphs, so the map never jumps between
 * opens. `layoutGraph` centers every layer vertically so the DAG
 * reads as a balanced tree, and `findCycleEdges` flags the edges that
 * participate in import cycles so the dialog can warn about them.
 */

/** One project file, as the graph sees it. */
export interface GraphFile {
    /** The project-relative path with slashes ("Python Projects/HelloPraxam.py"). */
    path: string;
    /** Lower-case extension WITHOUT the dot ("py", "js"). */
    ext: string;
    /** The file's text ("" when not loaded — such nodes import nothing). */
    text: string;
}

/** One resolved import edge. */
export interface GraphEdge {
    /** Index of the importing file in the files array. */
    from: number;
    /** Index of the imported file (resolved), or -1 for external. */
    to: number;
    /** The raw imported module specifier ("os", "./utils", "pkg.mod"). */
    specifier: string;
    /** True when the import resolved to a project file. */
    internal: boolean;
}

/** One laid-out node of the map. */
export interface GraphNodeLayout {
    file: GraphFile;
    index: number;
    /** Layer 0..N (roots at 0, dependents grow rightward). */
    layer: number;
    /** Position within the layer (row). */
    row: number;
    /** How many files import this one (in-degree). */
    importers: number;
    /** How many project files this one imports (out-degree, internal). */
    imports: number;
    /** External (unresolved) package names this file imports. */
    externals: string[];
}

/** The full computed map. */
export interface DependencyGraph {
    nodes: GraphNodeLayout[];
    edges: GraphEdge[];
    externalNames: string[];
}

/** The file extensions whose imports the extractor understands. */
export const GRAPH_SUPPORTED_EXTS: ReadonlySet<string> = new Set([
    "py", "pyw", "js", "jsx", "mjs", "cjs", "ts", "tsx", "css", "scss",
]);

/** Extract the raw import specifiers of one file's text. */
export function extractImports(file: GraphFile): string[] {
    const out: string[] = [];
    if (file.ext === "py" || file.ext === "pyw") {
        return extractPythonImports(file.text, out);
    }
    if (["js", "jsx", "mjs", "cjs", "ts", "tsx"].includes(file.ext)) {
        return extractJsImports(file.text, out);
    }
    if (file.ext === "css" || file.ext === "scss") {
        return extractCssImports(file.text, out);
    }
    return out;
}

/** Python: import x / import x as y / from x import y / from .x import y /
 *  from . import y (the package-relative forms both land as dotted specs). */
function extractPythonImports(text: string, out: string[]): string[] {
    const patterns = [
        /^\s*import\s+([A-Za-z_][\w.]*(?:\s*,\s*[A-Za-z_][\w.]*)*)/gm,
        /^\s*from\s+([.\s]*[A-Za-z_][\w.]*)\s+import\b/gm,
        // "from . import a, b" / "from .. import a" — the bare package form:
        // each imported name is a module in that (parent) package.
        /^\s*from\s+(\.+)\s+import\s+([A-Za-z_][\w.]*(?:\s*,\s*[A-Za-z_][\w.]*)*)/gm,
    ];
    for (const re of patterns) {
        let m: RegExpExecArray | null;
        while ((m = re.exec(text)) !== null) {
            // "import a, b" yields both a and b.
            const parts = m.length >= 3 ? m[2]!.split(/\s*,\s*/) : m[1]!.split(/\s*,\s*/);
            const prefix = m.length >= 3 ? m[1]! : "";
            for (const part of parts) {
                const spec = (prefix + part).trim().split(/\s+as\s+/)[0]!.trim();
                if (spec && spec !== "." && !out.includes(spec)) out.push(spec);
            }
        }
    }
    return out;
}

/** JS/TS: import … from "x" / import "x" / require("x") / dynamic import("x"). */
function extractJsImports(text: string, out: string[]): string[] {
    const patterns = [
        /(?:^|\n)\s*import\s+(?:[\w*{},\s]+?\s+from\s+)?["']([^"']+)["']/g,
        /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
        /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
    ];
    for (const re of patterns) {
        let m: RegExpExecArray | null;
        while ((m = re.exec(text)) !== null) {
            const spec = m[1]!.trim();
            if (spec && !out.includes(spec)) out.push(spec);
        }
    }
    return out;
}

/** CSS: @import "x" / @import url("x"). */
function extractCssImports(text: string, out: string[]): string[] {
    const re = /@import\s+(?:url\(\s*)?["']([^"']+)["']/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
        const spec = m[1]!.trim();
        if (spec && !out.includes(spec)) out.push(spec);
    }
    return out;
}

/** The directory part of a project path ("" at the root). */
function dirOf(path: string): string {
    const slash = path.lastIndexOf("/");
    return slash >= 0 ? path.slice(0, slash) : "";
}

/** Normalize one relative specifier against the importing file's
 *  directory: Python dots (".x", "..x") and JS paths ("./x",
 *  "../y/z") both resolve to a slash path, with ".." segments
 *  resolved and leading "./" stripped. Returns null when the spec is
 *  not relative. */
export function resolveRelativeSpec(spec: string, importerPath: string): string | null {
    const s = spec.trim();
    // JS-style relative: starts with ./ or ../
    if (/^\.{1,2}\//.test(s)) {
        const segs = dirOf(importerPath) ? dirOf(importerPath).split("/") : [];
        for (const part of s.split("/")) {
            if (part === "." || part === "") continue;
            if (part === "..") {
                segs.pop();
                continue;
            }
            segs.push(part.replace(/\.(py|js|jsx|ts|tsx|mjs|cjs|css|scss)$/i, ""));
        }
        return segs.join("/");
    }
    // Python-style relative: leading dots without a slash (".x", "..x", ".").
    if (/^\./.test(s)) {
        const dots = s.match(/^\.+/)![0].length;
        const rest = s.slice(dots).replace(/\.(py|js|jsx|ts|tsx|mjs|cjs|css|scss)$/i, "");
        let segs = dirOf(importerPath) ? dirOf(importerPath).split("/") : [];
        // One dot = the current package directory itself; each extra dot
        // climbs one level.
        for (let i = 1; i < dots; i++) segs.pop();
        if (dots === 1 && rest === "") {
            // "from . import x" with the package dir as the target — the
            // caller resolves each NAME; a bare "." names the package's
            // __init__, handled by moduleKeysOf.
            return segs.join("/");
        }
        if (rest) segs = [...segs, ...rest.split(".")];
        return segs.join("/");
    }
    return null;
}

/** Normalize one specifier to comparable module form: strip the JS
 *  relative prefixes and extensions; Python dotted names stay dotted. */
function normalizeSpecifier(spec: string): string {
    let s = spec.trim();
    if (/^\.{1,2}\//.test(s) || s.startsWith("./") || s.startsWith("../")) {
        s = s.replace(/^(\.{1,2}\/)+/, "");
    }
    s = s.replace(/\.(py|js|jsx|ts|tsx|mjs|cjs|css|scss)$/i, "");
    return s;
}

/** The candidate module keys a file path can be known by: "pkg/mod"
 *  (dotted dir form), "pkg/mod" (slash form) and the bare stem. */
function moduleKeysOf(path: string): string[] {
    const noExt = path.replace(/\.[^./]+$/, "");
    const keys = new Set<string>();
    keys.add(noExt);
    keys.add(noExt.replace(/\//g, "."));
    // The bare stem is the weakest key — only added when unambiguous
    // at resolve time, but kept as a fallback candidate.
    const stem = noExt.split("/").pop() ?? noExt;
    keys.add(stem);
    // Package __init__ files also answer to their directory name.
    if (/__init__$/i.test(noExt)) {
        const dir = noExt.replace(/\/?__init__$/, "");
        if (dir) {
            keys.add(dir);
            keys.add(dir.replace(/\//g, "."));
        }
    }
    return [...keys].filter((k) => k.length > 0);
}

/** Compute the full dependency graph: edges resolved to file indexes
 *  (external specifiers kept separately) + the layered layout. */
export function buildDependencyGraph(files: GraphFile[]): DependencyGraph {
    // Precompute each file's module keys, and a stem→indexes table for
    // bare-name resolution (a bare stem only resolves when unique).
    const keysOf: string[][] = files.map((f) => moduleKeysOf(f.path));
    const byKey = new Map<string, number[]>();
    files.forEach((_, i) => {
        for (const k of keysOf[i]!) {
            const list = byKey.get(k) ?? [];
            list.push(i);
            byKey.set(k, list);
        }
    });
    const edges: GraphEdge[] = [];
    const externalsPerFile: string[][] = files.map(() => []);
    const externalSet = new Set<string>();
    files.forEach((file, i) => {
        const seen = new Set<number>();
        for (const rawSpec of extractImports(file)) {
            // Relative specifiers (JS ./ ../ and Python . ..) resolve
            // against THIS file's directory first — the fix that makes
            // package-style projects resolve instead of piling into
            // "external".
            const relative = resolveRelativeSpec(rawSpec, file.path);
            const spec = relative ?? normalizeSpecifier(rawSpec);
            // Resolve: exact dotted/slash key first, then the bare stem
            // (only when it is unambiguous across the project).
            const exact = byKey.get(spec);
            const candidates = exact ?? (spec.includes(".") || spec.includes("/") ? [] : byKey.get(spec));
            let target = -1;
            if (candidates && candidates.length === 1) {
                target = candidates[0]!;
            } else if (candidates && candidates.length > 1) {
                // Ambiguous — prefer a file in the same directory as the importer.
                const dir = file.path.includes("/") ? file.path.slice(0, file.path.lastIndexOf("/")) : "";
                target = candidates.find((c) => files[c]!.path.startsWith(dir)) ?? candidates[0]!;
            }
            if (target >= 0 && target !== i && !seen.has(target)) {
                seen.add(target);
                edges.push({from: i, to: target, specifier: rawSpec, internal: true});
            } else if (target < 0) {
                if (!externalsPerFile[i]!.includes(rawSpec)) externalsPerFile[i]!.push(rawSpec);
                externalSet.add(rawSpec);
            }
        }
    });
    // Layer by longest import chain: entry points (files nobody
    // imports) stay at layer 0 on the LEFT, the modules they import
    // grow rightward (layer(to) = 1 + max(layer(importers))).
    // Iterative relaxation, clamped under files.length so import
    // CYCLES (a imports b imports a) cannot inflate layers forever —
    // cyclic modules simply settle at the right edge.
    const layers = files.map(() => 0);
    const inDegree = files.map(() => 0);
    for (const e of edges) inDegree[e.to]! += 1;
    const cap = files.length;
    for (let pass = 0; pass < files.length; pass++) {
        let changed = false;
        for (const e of edges) {
            const next = layers[e.from]! + 1;
            if (next >= cap || next <= layers[e.to]!) continue;
            layers[e.to]! = next;
            changed = true;
        }
        if (!changed) break;
    }
    // Count rows within each layer.
    const rowsInLayer = new Map<number, number>();
    const nodes: GraphNodeLayout[] = files.map((file, i) => {
        const layer = layers[i] ?? 0;
        const row = rowsInLayer.get(layer) ?? 0;
        rowsInLayer.set(layer, row + 1);
        return {
            file,
            index: i,
            layer,
            row,
            importers: inDegree[i]!,
            imports: edges.filter((e) => e.from === i && e.internal).length,
            externals: externalsPerFile[i]!,
        };
    });
    return {
        nodes,
        edges,
        externalNames: [...externalSet].sort(),
    };
}

/** The canvas-space size of one layer/row cell of the map. */
export const GRAPH_CELL = {width: 260, height: 74};

/** The node CARD height drawn inside one cell (the dialog's card
 *  geometry — the layout centers cards, not cells). */
export const GRAPH_CARD = {width: 224, height: 52};

/** Compute a node's x/y position (the deterministic base layout; the
 *  dialog can drag nodes off it freely). */
export function nodePosition(node: GraphNodeLayout): {x: number; y: number} {
    return {x: node.layer * GRAPH_CELL.width, y: node.row * GRAPH_CELL.height};
}

/** The map's bounding size (in cells) — for the SVG viewBox. */
export function graphExtent(graph: DependencyGraph): {width: number; height: number} {
    const maxLayer = graph.nodes.reduce((m, n) => Math.max(m, n.layer), 0);
    const rowsPerLayer = new Map<number, number>();
    for (const n of graph.nodes) rowsPerLayer.set(n.layer, (rowsPerLayer.get(n.layer) ?? 0) + 1);
    const maxRows = Math.max(1, ...rowsPerLayer.values());
    return {
        width: (maxLayer + 1) * GRAPH_CELL.width,
        height: maxRows * GRAPH_CELL.height,
    };
}

/** A laid-out position map (index → canvas x/y). Positions are
 *  deterministic; the dialog may offset them through user drags. */
export interface GraphLayout {
    /** index → {x, y} canvas position (node top-left). */
    positions: Map<number, {x: number; y: number}>;
    /** The full canvas extent (adds one cell of margin on all sides). */
    extent: {width: number; height: number};
    /** How many rows the TALLEST layer carries (for the legend). */
    maxRowsInLayer: number;
    /** How many separate ISLANDS (connected components with edges) the
     *  map carries — 0 when every file stands alone (the status line
     *  says so instead of implying a broken build). */
    islands: number;
    /** How many orphan files (no importers, no internal imports) flow in
     *  the wrapped grid section. */
    orphans: number;
}

/** Compute the layout of the whole graph as ISLANDS + an orphan grid:
 *
 *  • every CONNECTED component (island) keeps the balanced layered-DAG
 *    arrangement (entry points left, dependencies rightward, every
 *    layer centered vertically) inside its own bounding box;
 *  • the islands are shelf-packed left-to-right (wrapping to a new
 *    band when a shelf grows too wide) so a project with several
 *    small import clusters reads as separate little maps instead of
 *    one mashed column;
 *  • ORPHANS (files with no internal imports at all — the default
 *    example project is 100% orphans) flow in a wrapped GRID (a
 *    browsable wall of cards) instead of stacking into one
 *    sixty-row column that auto-fit had to shrink to unreadable dots
 *    (the "poorly designed / not functioning" report).
 *
 *  Deterministic: island order is size-descending (then path), the
 *  orphan grid is path-sorted, so identical graphs always lay out
 *  identically. */
export function layoutGraph(graph: DependencyGraph): GraphLayout {
    // ── 1. Union-find the connected components over internal edges. ──
    const parent = graph.nodes.map((_, i) => i);
    const find = (i: number): number => {
        let root = i;
        while (parent[root]! !== root) root = parent[root]!;
        // Path compression keeps repeated finds near O(1).
        while (parent[i]! !== root) {
            const next = parent[i]!;
            parent[i] = root;
            i = next;
        }
        return root;
    };
    for (const e of graph.edges) {
        if (!e.internal) continue;
        const a = find(e.from);
        const b = find(e.to);
        if (a !== b) parent[b] = a;
    }
    const componentOf = graph.nodes.map((n) => find(n.index));

    // ── 2. Split into islands (≥2 nodes) and orphans (singletons). ──
    const members = new Map<number, number[]>();
    graph.nodes.forEach((n) => {
        const root = componentOf[n.index]!;
        const list = members.get(root) ?? [];
        list.push(n.index);
        members.set(root, list);
    });
    const islandGroups = [...members.values()].filter((idxs) => idxs.length >= 2);
    // Size-descending, then by smallest path — stable regardless of input order.
    islandGroups.sort((a, b) => {
        if (b.length !== a.length) return b.length - a.length;
        return (graph.nodes[a[0]!]!.file.path > graph.nodes[b[0]!]!.file.path ? 1 : -1);
    });
    // Orphans sort by path so same-folder files sit adjacent in the grid.
    const orphanIdx = [...members.values()]
        .filter((idxs) => idxs.length === 1)
        .map((idxs) => idxs[0]!)
        .sort((a, b) => (graph.nodes[a]!.file.path > graph.nodes[b]!.file.path ? 1 : -1));

    // ── 3. Lay out each island with the per-layer vertical centering. ──
    interface IslandBox {
        positions: Array<{index: number; x: number; y: number}>;
        width: number;
        height: number;
        maxRows: number;
    }
    const islandsOut: IslandBox[] = islandGroups.map((idxs) => {
        // Rows per layer + the island's own layer span.
        const rowsPerLayer = new Map<number, number>();
        for (const i of idxs) {
            const layer = graph.nodes[i]!.layer;
            rowsPerLayer.set(layer, (rowsPerLayer.get(layer) ?? 0) + 1);
        }
        const rows = idxs.map((i) => graph.nodes[i]!);
        const maxRows = Math.max(1, ...rowsPerLayer.values());
        const maxLayer = rows.reduce((m, n) => Math.max(m, n.layer), 0);
        const width = (maxLayer + 1) * GRAPH_CELL.width;
        const height = maxRows * GRAPH_CELL.height;
        // The row counter restarts per island (the global node.row counts
        // within the WHOLE graph's layer — recompute locally instead).
        const localRow = new Map<number, number>();
        const positions = rows.map((n) => {
            const row = localRow.get(n.layer) ?? 0;
            localRow.set(n.layer, row + 1);
            const inLayer = rowsPerLayer.get(n.layer) ?? 1;
            const y =
                (row - (inLayer - 1) / 2) * GRAPH_CELL.height +
                (maxRows * GRAPH_CELL.height - GRAPH_CARD.height) / 2;
            return {index: n.index, x: n.layer * GRAPH_CELL.width, y};
        });
        return {positions, width, height, maxRows};
    });

    // ── 4. Shelf-pack the islands left-to-right (wrap on overflow). ──
    const GUTTER = 90;
    const MARGIN = 48;
    // A shelf holds at most ~3 islands' width or 4 cells — whichever is
    // wider — so clusters read as a small gallery of maps, not a stripe.
    const shelfLimit = Math.max(
        4 * GRAPH_CELL.width,
        ...islandsOut.slice(0, 3).map((b) => b.width + GUTTER)
    );
    const positions = new Map<number, {x: number; y: number}>();
    let cursorX = MARGIN;
    let cursorY = MARGIN;
    let shelfHeight = 0;
    for (const island of islandsOut) {
        if (cursorX > MARGIN && cursorX + island.width - MARGIN > shelfLimit) {
            // Wrap to the next shelf band.
            cursorX = MARGIN;
            cursorY += shelfHeight + GUTTER;
            shelfHeight = 0;
        }
        for (const p of island.positions) {
            positions.set(p.index, {x: cursorX + p.x, y: cursorY + p.y});
        }
        cursorX += island.width + GUTTER;
        shelfHeight = Math.max(shelfHeight, island.height);
    }

    // ── 5. The orphan grid — wrapped columns below the islands. ──
    let gridTop = MARGIN;
    if (islandsOut.length > 0) {
        gridTop = cursorY + shelfHeight + GUTTER + 24;
    }
    // Columns tuned for a ~2:1 wall of cards, clamped to a sane range:
    // 62 orphans → 7 columns × 9 rows (readable at ~60% zoom) instead of
    // one 62-row column that fit-to-view had to crush to 28%.
    const orphanCols = Math.min(7, Math.max(3, Math.ceil(Math.sqrt(orphanIdx.length * (GRAPH_CELL.width / GRAPH_CELL.height) / 1.9))));
    orphanIdx.forEach((index, i) => {
        const col = i % orphanCols;
        const row = Math.floor(i / orphanCols);
        positions.set(index, {
            x: MARGIN + col * GRAPH_CELL.width,
            y: gridTop + row * GRAPH_CELL.height,
        });
    });

    // ── 6. The full extent (one margin all around). ──
    let extentW = MARGIN;
    let extentH = MARGIN;
    for (const p of positions.values()) {
        extentW = Math.max(extentW, p.x + GRAPH_CARD.width + MARGIN);
        extentH = Math.max(extentH, p.y + GRAPH_CARD.height + MARGIN);
    }
    const maxRowsInLayer = islandsOut.reduce((m, b) => Math.max(m, b.maxRows), 0);

    return {
        positions,
        extent: {width: extentW, height: extentH},
        maxRowsInLayer,
        islands: islandsOut.length,
        orphans: orphanIdx.length,
    };
}

/** The indexes of edges that participate in an import CYCLE (a→b→a
 *  or longer loops) — the dialog strokes those differently and warns
 *  about them, instead of silently laying cycles flat. */
export function findCycleEdges(graph: DependencyGraph): Set<number> {
    // Build the adjacency of internal edges only.
    const adj = new Map<number, number[]>();
    for (const e of graph.edges) {
        if (!e.internal) continue;
        const list = adj.get(e.from) ?? [];
        list.push(e.to);
        adj.set(e.from, list);
    }
    const cycleEdges = new Set<number>();
    // Iterative DFS with edge coloring (white/gray/black).
    const state = graph.nodes.map(() => 0); // 0 unvisited, 1 in-stack, 2 done
    const stack: Array<{node: number; iter: number}> = [];
    for (const start of graph.nodes.map((n) => n.index)) {
        if (state[start]! !== 0) continue;
        state[start] = 1;
        stack.push({node: start, iter: 0});
        const pathEdges: number[] = [];
        while (stack.length > 0) {
            const top = stack[stack.length - 1]!;
            const neighbors = adj.get(top.node) ?? [];
            if (top.iter < neighbors.length) {
                const next = neighbors[top.iter]!;
                top.iter += 1;
                if (state[next]! === 1) {
                    // Back edge — a cycle: mark the back edge itself plus
                    // every path edge from `next` onward.
                    const backIdx = graph.edges.findIndex(
                        (e) => e.internal && e.from === top.node && e.to === next
                    );
                    if (backIdx >= 0) cycleEdges.add(backIdx);
                    const cycleStartNode = next;
                    let pathIdx = stack.findIndex((f) => f.node === cycleStartNode);
                    if (pathIdx < 0) pathIdx = 0;
                    for (let k = pathIdx; k < pathEdges.length; k++) cycleEdges.add(pathEdges[k]!);
                } else if (state[next]! === 0) {
                    state[next] = 1;
                    // Find the edge index for this step (first match).
                    const eIdx = graph.edges.findIndex(
                        (e) => e.internal && e.from === top.node && e.to === next
                    );
                    pathEdges.push(eIdx);
                    stack.push({node: next, iter: 0});
                }
            } else {
                state[top.node] = 2;
                stack.pop();
                pathEdges.pop();
            }
        }
    }
    return cycleEdges;
}

/** Quick structural stats for the dialog's status bar: orphan files
 *  (no importers and no internal imports), hub node (most imported),
 *  and the max import chain depth (the layer count). */
export function graphStats(graph: DependencyGraph): {
    orphans: number;
    hub: {path: string; importers: number} | null;
    depth: number;
} {
    const orphans = graph.nodes.filter((n) => n.importers === 0 && n.imports === 0).length;
    const hubNode = graph.nodes.reduce<(typeof graph.nodes)[number] | null>(
        (best, n) => (!best || n.importers > best.importers ? n : best),
        null
    );
    const depth = graph.nodes.reduce((m, n) => Math.max(m, n.layer), 0) + 1;
    return {
        orphans,
        hub: hubNode && hubNode.importers > 0 ? {path: hubNode.file.path, importers: hubNode.importers} : null,
        depth,
    };
}
