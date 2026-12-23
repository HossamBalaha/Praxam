/**
 * run-order.test.ts — the "Run-All Dependency Graph Execution" tests
 * (lib/run-order.ts):
 *
 *   - ExtractRunOrderEdges: local imports resolved to sibling files in
 *     the same root (plain `import x`, `from x import y`, relative
 *     dots, dotted package paths, `__init__.py` fallbacks), stdlib /
 *     external / self imports ignored, non-Python files edgeless;
 *   - ScheduleRunOrder: dependency CHAINS, DIAMOND graphs, cycle
 *     fallback to queue order with honest cycle reporting, wave-0
 *     saturation for independent files, and the EMPTY input.
 */
import {describe, expect, it} from "vitest";
import {ExtractRunOrderEdges, ScheduleRunOrder, type RunOrderFile} from "@/lib/run-order";

/** A queued python file. */
const py = (name: string, source: string): RunOrderFile => ({name, python: true, source});

/** A queued non-python file (edgeless by contract). */
const other = (name: string): RunOrderFile => ({name, python: false, source: ""});

describe("ExtractRunOrderEdges (local import resolution)", () => {
    it("resolves plain sibling imports against the importer's directory", () => {
        const edges = ExtractRunOrderEdges([
            py("main.py", "import util\nfrom stats import summarize\n"),
            py("util.py", ""),
            py("stats.py", ""),
        ]);
        expect(edges).toEqual([
            {from: "main.py", to: "util.py"},
            {from: "main.py", to: "stats.py"},
        ]);
    });

    it("resolves subfolder imports relative to the subfolder, not the root", () => {
        const edges = ExtractRunOrderEdges([
            py("pkg/tool.py", "import helper\nfrom . import sibling\n"),
            py("pkg/helper.py", ""),
            py("pkg/sibling.py", ""),
            // A ROOT helper.py must NOT satisfy pkg/tool.py's import —
            // the route runs scripts with cwd = the file's directory.
            py("helper.py", ""),
        ]);
        expect(edges).toHaveLength(2);
        expect(edges).toEqual(expect.arrayContaining([
            {from: "pkg/tool.py", to: "pkg/helper.py"},
            {from: "pkg/tool.py", to: "pkg/sibling.py"},
        ]));
    });

    it("resolves relative dots (one dot = own dir, extra dots climb)", () => {
        const edges = ExtractRunOrderEdges([
            py("a/b/c.py", "from . import local\nfrom .. import rootmod\nfrom .deep import leaf\n"),
            py("a/b/local.py", ""),
            py("a/rootmod.py", ""),
            py("a/b/deep.py", ""),
        ]);
        expect(edges).toHaveLength(3);
        expect(edges).toEqual(expect.arrayContaining([
            {from: "a/b/c.py", to: "a/b/local.py"},
            {from: "a/b/c.py", to: "a/rootmod.py"},
            {from: "a/b/c.py", to: "a/b/deep.py"},
        ]));
    });

    it("resolves dotted package names to pkg/mod.py and falls back to pkg/__init__.py", () => {
        const viaModule = ExtractRunOrderEdges([
            py("app.py", "import pkg.mod\n"),
            py("pkg/mod.py", ""),
        ]);
        expect(viaModule).toEqual([{from: "app.py", to: "pkg/mod.py"}]);
        const viaInit = ExtractRunOrderEdges([
            py("app.py", "import pkg\nfrom pkg import thing\n"),
            py("pkg/__init__.py", ""),
        ]);
        expect(viaInit).toEqual([{from: "app.py", to: "pkg/__init__.py"}]);
    });

    it("ignores stdlib, pip packages, files outside the queue, and self-imports", () => {
        const edges = ExtractRunOrderEdges([
            py("main.py", "import os\nimport numpy\nimport ghost\nimport main\n"),
            py("util.py", ""),
        ]);
        expect(edges).toEqual([]);
    });

    it("ignores commented-out and line-triple-quoted import prose (the extractor's line anchors)", () => {
        const edges = ExtractRunOrderEdges([
            py("main.py", '"""docs: import util"""\n# import util\nimport util\n'),
            py("util.py", ""),
        ]);
        expect(edges).toEqual([{from: "main.py", to: "util.py"}]);
    });

    it("deduplicates repeated imports and skips non-python files entirely", () => {
        const edges = ExtractRunOrderEdges([
            py("main.py", "import util\nimport util\nfrom util import x\n"),
            py("util.py", ""),
            other("build.js"),
            other("run.sh"),
        ]);
        expect(edges).toEqual([{from: "main.py", to: "util.py"}]);
    });
});

describe("ScheduleRunOrder (the pure topo scheduler)", () => {
    it("returns an empty plan for empty input", () => {
        const plan = ScheduleRunOrder([], []);
        expect(plan.waves).toEqual([]);
        expect(plan.order).toEqual([]);
        expect(plan.cycles).toEqual([]);
        expect(plan.fallback).toEqual([]);
    });

    it("puts every independent file in wave 0, queue order preserved", () => {
        const plan = ScheduleRunOrder(["a.py", "b.js", "c.py", "d.R"], []);
        expect(plan.waves).toEqual([["a.py", "b.js", "c.py", "d.R"]]);
        expect(plan.cycles).toEqual([]);
    });

    it("orders a dependency CHAIN into successive waves", () => {
        const plan = ScheduleRunOrder(
            ["c.py", "b.py", "a.py"],
            [
                {from: "c.py", to: "b.py"},
                {from: "b.py", to: "a.py"},
            ]
        );
        expect(plan.waves).toEqual([["a.py"], ["b.py"], ["c.py"]]);
        expect(plan.cycles).toEqual([]);
        expect(plan.fallback).toEqual([]);
        expect(plan.order).toEqual(["a.py", "b.py", "c.py"]);
    });

    it("orders a DIAMOND: the shared dependency first, the two branches in one wave, the join last", () => {
        const plan = ScheduleRunOrder(
            ["top.py", "shared.py", "left.py", "right.py"],
            [
                {from: "left.py", to: "shared.py"},
                {from: "right.py", to: "shared.py"},
                {from: "top.py", to: "left.py"},
                {from: "top.py", to: "right.py"},
            ]
        );
        expect(plan.waves).toEqual([["shared.py"], ["left.py", "right.py"], ["top.py"]]);
        // The two branches share a wave → the bounded pool runs them in
        // parallel, exactly the saturation the feature promises.
        expect(plan.cycles).toEqual([]);
    });

    it("saturates wave 0 with the dependency-free files while dependents wait", () => {
        const plan = ScheduleRunOrder(
            ["free1.py", "main.py", "free2.js", "dep.py"],
            [{from: "main.py", to: "dep.py"}]
        );
        expect(plan.waves).toEqual([
            ["free1.py", "free2.js", "dep.py"], // every dependency-free file, queue order (dep.py imports nothing)
            ["main.py"], // waits for its dependency's wave to finish
        ]);
    });

    it("falls back to QUEUE ORDER for a two-file cycle and reports the cycle", () => {
        const plan = ScheduleRunOrder(
            ["a.py", "b.py", "c.py"],
            [
                {from: "a.py", to: "b.py"},
                {from: "b.py", to: "a.py"},
                {from: "c.py", to: "a.py"},
            ]
        );
        // c.py imports the cycle → stuck behind it too: ALL leftovers
        // fall back to queue order as the final wave.
        expect(plan.waves).toEqual([["a.py", "b.py", "c.py"]]);
        expect(plan.fallback).toEqual(["a.py", "b.py", "c.py"]);
        expect(plan.cycles).toEqual([["a.py", "b.py"]]);
        expect(plan.order).toEqual(["a.py", "b.py", "c.py"]);
    });

    it("reports a self-import as its own cycle without blocking anything", () => {
        const plan = ScheduleRunOrder(["solo.py", "plain.py"], [{from: "solo.py", to: "solo.py"}]);
        // A self-loop never blocks others: the file still runs in queue
        // order (wave 0), but the cycle IS reported honestly.
        expect(plan.waves).toEqual([["solo.py", "plain.py"]]);
        expect(plan.cycles).toEqual([["solo.py"]]);
        expect(plan.fallback).toEqual([]);
    });

    it("keeps a LONG cycle's fallback in queue order and reports every SCC", () => {
        const plan = ScheduleRunOrder(
            ["n1.py", "n2.py", "n3.py", "outsider.py"],
            [
                {from: "n1.py", to: "n2.py"},
                {from: "n2.py", to: "n3.py"},
                {from: "n3.py", to: "n1.py"},
            ]
        );
        expect(plan.waves).toEqual([["outsider.py"], ["n1.py", "n2.py", "n3.py"]]);
        expect(plan.fallback).toEqual(["n1.py", "n2.py", "n3.py"]);
        expect(plan.cycles).toEqual([["n1.py", "n2.py", "n3.py"]]);
    });

    it("ignores edges whose endpoints are not in the queue", () => {
        const plan = ScheduleRunOrder(["a.py"], [{from: "a.py", to: "ghost.py"}, {from: "ghost.py", to: "a.py"}]);
        expect(plan.waves).toEqual([["a.py"]]);
        expect(plan.cycles).toEqual([]);
        expect(plan.fallback).toEqual([]);
    });

    it("end-to-end: extracts a diamond from sources and schedules it", () => {
        const files = [
            py("main.py", "import left\nimport right\n"),
            py("left.py", "import shared\n"),
            py("right.py", "from shared import base\n"),
            py("shared.py", ""),
        ];
        const plan = ScheduleRunOrder(files.map((f) => f.name), ExtractRunOrderEdges(files));
        expect(plan.waves).toEqual([["shared.py"], ["left.py", "right.py"], ["main.py"]]);
        expect(plan.cycles).toEqual([]);
    });
});
