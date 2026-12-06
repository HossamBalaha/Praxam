/**
 * The v0.3.1 ecosystem-round unit tests: the DEPENDENCY GRAPH engine —
 * the import extractors, the module resolution and the layered layout.
 */
import {describe, expect, it} from "vitest";
import {
    buildDependencyGraph,
    extractImports,
    findCycleEdges,
    graphExtent,
    graphStats,
    layoutGraph,
    nodePosition,
    resolveRelativeSpec,
    GRAPH_CARD,
    GRAPH_CELL,
    type GraphFile,
} from "@/lib/dep-graph";

const py = (path: string, text: string): GraphFile => ({path, ext: "py", text});
const js = (path: string, text: string): GraphFile => ({path, ext: "ts", text});

describe("the dependency graph extractors", () => {
    it("extracts Python import specifiers (import / from-import, dotted, aliased)", () => {
        const specs = extractImports(py("main.py", [
            "import os",
            "import numpy as np",
            "from utils import helper",
            "from pkg.sub import thing",
            "",
            "x = 1",
        ].join("\n")));
        expect(specs).toEqual(["os", "numpy", "utils", "pkg.sub"]);
    });

    it("extracts JS/TS import specifiers (from / require / dynamic)", () => {
        const specs = extractImports(js("app.ts", [
            'import { a } from "./utils";',
            'import fs from "node:fs";',
            'const b = require("legacy");',
            'const c = await import("lazy");',
        ].join("\n")));
        expect(specs).toEqual(["./utils", "node:fs", "legacy", "lazy"]);
    });
});

describe("the dependency graph resolution + layout", () => {
    it("resolves project modules onto file indexes and keeps stdlib external", () => {
        const graph = buildDependencyGraph([
            py("main.py", "import random\nimport utils"),
            py("utils.py", "import random\nimport json"),
        ]);
        // main → utils is internal (the only cross-file import).
        const internal = graph.edges.filter((e) => e.internal);
        expect(internal).toHaveLength(1);
        expect(internal[0]!.from).toBe(0);
        expect(internal[0]!.to).toBe(1);
        // random + json stay external.
        expect(graph.externalNames.sort()).toEqual(["json", "random"]);
    });

    it("lays entry points left and their dependencies rightward", () => {
        const graph = buildDependencyGraph([
            py("main.py", "import utils"),
            py("utils.py", "import core"),
            py("core.py", "import json"),
        ]);
        const byPath = new Map(graph.nodes.map((n) => [n.file.path, n]));
        expect(byPath.get("main.py")!.layer).toBe(0);
        expect(byPath.get("utils.py")!.layer).toBe(1);
        expect(byPath.get("core.py")!.layer).toBe(2);
        // The extents grow by cells.
        const extent = graphExtent(graph);
        expect(extent.width).toBe(3 * GRAPH_CELL.width);
        // nodePosition is deterministic.
        const main = byPath.get("main.py")!;
        expect(nodePosition(main)).toEqual({x: 0, y: 0});
    });

    it("clamps import cycles instead of inflating layers forever", () => {
        const graph = buildDependencyGraph([
            py("a.py", "import b"),
            py("b.py", "import a"),
        ]);
        const layers = graph.nodes.map((n) => n.layer);
        expect(Math.max(...layers)).toBeLessThan(3);
    });

    it("counts in/out degrees and per-file externals on the nodes", () => {
        const graph = buildDependencyGraph([
            py("main.py", "import utils\nimport os"),
            py("utils.py", "import sys"),
        ]);
        const utils = graph.nodes.find((n) => n.file.path === "utils.py")!;
        expect(utils.importers).toBe(1);
        expect(utils.externals).toEqual(["sys"]);
        const main = graph.nodes.find((n) => n.file.path === "main.py")!;
        expect(main.imports).toBe(1);
    });
});

describe("relative-import resolution (packages actually resolve)", () => {
    it("resolves Python package-relative from-imports onto sibling files", () => {
        const graph = buildDependencyGraph([
            py("pkg/__init__.py", ""),
            py("pkg/main.py", "from .utils import helper"),
            py("pkg/utils.py", "import json"),
        ]);
        const mainIdx = graph.nodes.findIndex((n) => n.file.path === "pkg/main.py")!;
        const utilsIdx = graph.nodes.findIndex((n) => n.file.path === "pkg/utils.py")!;
        const edge = graph.edges.find((e) => e.from === mainIdx && e.internal);
        expect(edge?.to).toBe(utilsIdx);
        // json stays the only external.
        expect(graph.externalNames).toEqual(["json"]);
    });

    it("resolves 'from . import x' bare package imports and parent-dot climbs", () => {
        expect(resolveRelativeSpec(".utils", "pkg/main.py")).toBe("pkg/utils");
        expect(resolveRelativeSpec("..shared.helpers", "pkg/main.py")).toBe("shared/helpers");
        const graph = buildDependencyGraph([
            py("pkg/__init__.py", ""),
            py("pkg/main.py", "from . import runner"),
            py("pkg/runner.py", "from ..shared import base"),
            py("shared/__init__.py", ""),
            py("shared/base.py", ""),
        ]);
        const runnerIdx = graph.nodes.findIndex((n) => n.file.path === "pkg/runner.py")!;
        const sharedIdx = graph.nodes.findIndex((n) => n.file.path === "shared/__init__.py")!;
        const edge = graph.edges.find((e) => e.from === runnerIdx && e.internal);
        expect(edge?.to).toBe(sharedIdx);
    });

    it("resolves JS ../ paths against the importing file's directory", () => {
        const graph = buildDependencyGraph([
            js("src/app/main.ts", 'import { x } from "../lib/parse";'),
            js("src/lib/parse.ts", ""),
        ]);
        const edge = graph.edges.find((e) => e.internal);
        expect(edge).toBeTruthy();
        expect(graph.nodes[edge!.to]!.file.path).toBe("src/lib/parse.ts");
    });
});

describe("the centered layout, cycle flags and stats", () => {
    it("centers every layer vertically inside its island band", () => {
        const graph = buildDependencyGraph([
            py("a.py", "import core"),
            py("b.py", "import core"),
            py("c.py", "import core"),
            py("core.py", "import json"),
        ]);
        const layout = layoutGraph(graph);
        // The whole graph is ONE island — its cards' vertical span defines
        // the band, and every layer centers inside it.
        const ys = [...layout.positions.values()].map((p) => p.y);
        const top = Math.min(...ys);
        const bottom = Math.max(...ys) + GRAPH_CARD.height;
        const midline = (top + bottom) / 2;
        const core = graph.nodes.find((n) => n.file.path === "core.py")!;
        const corePos = layout.positions.get(core.index)!;
        // The single-node layer centers its CARD on the midline.
        expect(corePos.y + GRAPH_CARD.height / 2).toBeCloseTo(midline, 5);
        // The three entry files straddle the midline symmetrically.
        const entryYs = ["a.py", "b.py", "c.py"].map((p) => {
            const n = graph.nodes.find((x) => x.file.path === p)!;
            return layout.positions.get(n.index)!.y;
        });
        expect(entryYs[1]! + GRAPH_CARD.height / 2).toBeCloseTo(midline, 5);
        expect(entryYs[0]).toBeLessThan(entryYs[1]!);
        expect(entryYs[2]).toBeGreaterThan(entryYs[1]!);
    });

    it("wraps orphans into a readable grid instead of one tall column", () => {
        // 62 standalone files — the degenerate default-project shape that
        // used to stack into a single 62-row column at 28% zoom.
        const files = Array.from({length: 62}, (_, i) => py(`f${String(i).padStart(2, "0")}.py`, "import os"));
        const graph = buildDependencyGraph(files);
        const layout = layoutGraph(graph);
        expect(layout.islands).toBe(0);
        expect(layout.orphans).toBe(62);
        // The grid WRAPS: the column count stays far below the file count,
        // and the extent aspect stays map-like (wider than tall).
        const xs = new Set([...layout.positions.values()].map((p) => p.x));
        expect(xs.size).toBeGreaterThanOrEqual(3);
        expect(xs.size).toBeLessThanOrEqual(7);
        expect(layout.extent.width).toBeGreaterThan(layout.extent.height);
        // Every card sits inside the extent with a margin on all sides.
        for (const p of layout.positions.values()) {
            expect(p.x).toBeGreaterThanOrEqual(0);
            expect(p.y).toBeGreaterThanOrEqual(0);
            expect(p.x + GRAPH_CARD.width).toBeLessThanOrEqual(layout.extent.width + 1);
            expect(p.y + GRAPH_CARD.height).toBeLessThanOrEqual(layout.extent.height + 1);
        }
    });

    it("never overlaps cards between islands or between island and grid", () => {
        // Two disjoint import clusters plus an orphan.
        const graph = buildDependencyGraph([
            py("m1.py", "import u1"),
            py("u1.py", "import os"),
            py("m2.py", "import u2"),
            py("u2.py", "import os"),
            py("solo.py", "x = 1"),
        ]);
        const layout = layoutGraph(graph);
        expect(layout.islands).toBe(2);
        expect(layout.orphans).toBe(1);
        const boxes = [...layout.positions.entries()].map(([index, p]) => ({
            index,
            x1: p.x,
            y1: p.y,
            x2: p.x + GRAPH_CARD.width,
            y2: p.y + GRAPH_CARD.height,
        }));
        for (let i = 0; i < boxes.length; i++) {
            for (let j = i + 1; j < boxes.length; j++) {
                const a = boxes[i]!;
                const b = boxes[j]!;
                const overlaps = a.x1 < b.x2 && b.x1 < a.x2 && a.y1 < b.y2 && b.y1 < a.y2;
                expect(overlaps).toBe(false);
            }
        }
    });

    it("flags the edges that participate in import cycles", () => {
        const graph = buildDependencyGraph([
            py("a.py", "import b"),
            py("b.py", "import a"),
            py("c.py", "import a"),
        ]);
        const cycles = findCycleEdges(graph);
        expect(cycles.size).toBeGreaterThanOrEqual(2);
    });

    it("reports orphans, the hub node and the depth", () => {
        const graph = buildDependencyGraph([
            py("main.py", "import utils"),
            py("utils.py", "import core"),
            py("core.py", "import json"),
            py("orphan.py", "x = 1"),
        ]);
        const stats = graphStats(graph);
        expect(stats.orphans).toBe(1);
        expect(stats.hub?.path).toBe("utils.py");
        expect(stats.depth).toBe(3);
    });
});
