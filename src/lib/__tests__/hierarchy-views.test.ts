/**
 * hierarchy-views.test.ts — unit tests for the pure tree builders
 * (src/lib/hierarchy-views.ts): callers/callees and
 * ancestors/descendants from the flat walker rows, plus the v0.4.0
 * hardening round — name-resolution disambiguation (#34) and the
 * recursive call trees with cycle guard + node cap (#38).
 */
import {describe, expect, it} from "vitest";
import {
    MAX_DEPTH,
    MAX_NODES,
    buildCallView,
    buildTypeView,
    type HierarchyCallRow,
    type HierarchyDefRow,
    type HierarchyNode,
} from "@/lib/hierarchy-views";

const defs: HierarchyDefRow[] = [
    {kind: "def", name: "main", cls: null, file: "app/main.py", line: 10, bases: []},
    {kind: "def", name: "helper", cls: null, file: "app/utils.py", line: 3, bases: []},
    {kind: "def", name: "run", cls: "Engine", file: "app/engine.py", line: 12, bases: []},
    {kind: "def", name: "start", cls: "Engine", file: "app/engine.py", line: 20, bases: []},
    {kind: "class", name: "Base", cls: null, file: "app/models.py", line: 1, bases: ["object"]},
    {kind: "class", name: "Animal", cls: null, file: "app/models.py", line: 5, bases: ["Base"]},
    {kind: "class", name: "Dog", cls: null, file: "app/models.py", line: 9, bases: ["Animal"]},
    {kind: "class", name: "Cat", cls: null, file: "app/models.py", line: 13, bases: ["Animal"]},
    {kind: "class", name: "Robot", cls: null, file: "app/robot.py", line: 2, bases: ["Animal", "Base"]},
];

const calls: HierarchyCallRow[] = [
    {name: "helper", caller: "main", file: "app/main.py", line: 12},
    {name: "run", caller: "main", file: "app/main.py", line: 13},
    {name: "helper", caller: "main", file: "app/main.py", line: 14},
    {name: "print", caller: "Engine.start", file: "app/engine.py", line: 22},
    {name: "run", caller: "Engine.start", file: "app/engine.py", line: 23},
];

/** Flatten a row tree (depth-first) — helper for the recursion tests. */
const collect = (rows: HierarchyNode[] | undefined): HierarchyNode[] => {
    const out: HierarchyNode[] = [];
    const walk = (list: HierarchyNode[] | undefined) => {
        list?.forEach((n) => {
            out.push(n);
            walk(n.children);
        });
    };
    walk(rows);
    return out;
};

describe("buildCallView", () => {
    it("finds direct callers (deduped) and direct callees of the target", () => {
        const view = buildCallView(defs, calls, "helper")!;
        expect(view.target).toMatchObject({label: "helper", file: "app/utils.py", line: 3});
        // main calls helper twice on adjacent lines — ONE caller row.
        expect(view.callers).toHaveLength(1);
        expect(view.callers[0]).toMatchObject({label: "main", file: "app/main.py", line: 10});
        // helper calls nothing.
        expect(view.callees).toHaveLength(0);
    });

    it("callee rows resolve to the callee's def location, builtins flagged", () => {
        const view = buildCallView(defs, calls, "start")!;
        // Engine.start calls print + run.
        expect(view.callers).toHaveLength(0);
        const labels = view.callees.map((c) => c.label);
        expect(labels).toContain("Engine.run");
        expect(labels.find((l) => l.startsWith("print"))).toMatch(/builtin/);
        // The def-backed callee resolves to its definition site.
        const runRow = view.callees.find((c) => c.label === "Engine.run");
        expect(runRow).toMatchObject({file: "app/engine.py", line: 12});
    });

    it("method targets match Class.method callers", () => {
        const view = buildCallView(defs, calls, "run")!;
        // main and Engine.start both call run.
        expect(view.callers.map((c) => c.label).sort()).toEqual(["Engine.start", "main"]);
    });

    it("returns null for an unknown symbol", () => {
        expect(buildCallView(defs, calls, "nope")).toBeNull();
    });
});

describe("buildCallView name resolution (#34)", () => {
    // beta: same-file candidate (m1.py) + a foreign duplicate (m2.py).
    // gamma: the unique global. delta: two defs in different files and
    // no same-file match anywhere. alpha: duplicated TARGET name.
    const resDefs: HierarchyDefRow[] = [
        {kind: "def", name: "alpha", cls: null, file: "m1.py", line: 10, bases: []},
        {kind: "def", name: "alpha", cls: null, file: "m2.py", line: 3, bases: []},
        {kind: "def", name: "beta", cls: null, file: "m1.py", line: 20, bases: []},
        {kind: "def", name: "beta", cls: null, file: "m2.py", line: 5, bases: []},
        {kind: "def", name: "gamma", cls: null, file: "m3.py", line: 7, bases: []},
        {kind: "def", name: "delta", cls: null, file: "m4.py", line: 2, bases: []},
        {kind: "def", name: "delta", cls: null, file: "m5.py", line: 9, bases: []},
        {kind: "def", name: "omega", cls: null, file: "m1.py", line: 40, bases: []},
    ];
    const resCalls: HierarchyCallRow[] = [
        // Callers of alpha — beta's call sits in m1.py (same-file win),
        // gamma is the unique global, delta's call sits in m9.py (no
        // same-file def anywhere).
        {name: "alpha", caller: "beta", file: "m1.py", line: 22},
        {name: "alpha", caller: "gamma", file: "m1.py", line: 23},
        {name: "alpha", caller: "delta", file: "m9.py", line: 30},
        // Callees of omega (its body is in m1.py).
        {name: "beta", caller: "omega", file: "m1.py", line: 41},
        {name: "delta", caller: "omega", file: "m1.py", line: 42},
        {name: "epsilon", caller: "omega", file: "m1.py", line: 43},
    ];

    it("prefers a same-file definition over foreign duplicates", () => {
        const view = buildCallView(resDefs, resCalls, "alpha")!;
        const beta = view.callers.find((c) => c.label === "beta")!;
        expect(beta).toMatchObject({file: "m1.py", line: 20, ambiguous: false});
        expect(beta.ambiguous).toBe(false);
        // Callee side: omega (m1.py) calling beta resolves same-file too.
        const omegaView = buildCallView(resDefs, resCalls, "omega")!;
        const betaCallee = omegaView.callees.find((c) => c.label === "beta")!;
        expect(betaCallee).toMatchObject({file: "m1.py", line: 20, ambiguous: false});
    });

    it("uses the unique global def when there is one", () => {
        const view = buildCallView(resDefs, resCalls, "alpha")!;
        const gamma = view.callers.find((c) => c.label === "gamma")!;
        expect(gamma).toMatchObject({file: "m3.py", line: 7, ambiguous: false});
    });

    it("marks a multi-def name ambiguous and points at the first def", () => {
        const view = buildCallView(resDefs, resCalls, "alpha")!;
        const delta = view.callers.find((c) => c.label === "delta")!;
        expect(delta).toMatchObject({file: "m4.py", line: 2, ambiguous: true, defCount: 2});
        // Callee side: omega's delta call has no same-file def either.
        const omegaView = buildCallView(resDefs, resCalls, "omega")!;
        const deltaCallee = omegaView.callees.find((c) => c.label === "delta")!;
        expect(deltaCallee).toMatchObject({file: "m4.py", line: 2, ambiguous: true, defCount: 2});
        // Unknown callees stay builtin-labeled and unambiguous.
        const eps = omegaView.callees.find((c) => c.label.startsWith("epsilon"))!;
        expect(eps).toMatchObject({label: "epsilon (builtin/unknown)", file: "m1.py", line: 43});
        expect(eps.ambiguous).toBe(false);
    });

    it("marks an ambiguous TARGET (multiple defs, different files)", () => {
        const view = buildCallView(resDefs, resCalls, "alpha")!;
        expect(view.target).toMatchObject({file: "m1.py", line: 10, ambiguous: true, defCount: 2});
    });
});

describe("buildCallView recursion (#38)", () => {
    const ddefs: HierarchyDefRow[] = [
        {kind: "def", name: "leaf", cls: null, file: "f.py", line: 1, bases: []},
        {kind: "def", name: "mid", cls: null, file: "f.py", line: 4, bases: []},
        {kind: "def", name: "top", cls: null, file: "f.py", line: 7, bases: []},
        {kind: "def", name: "main", cls: null, file: "f.py", line: 10, bases: []},
    ];
    const dcalls: HierarchyCallRow[] = [
        {name: "leaf", caller: "mid", file: "f.py", line: 5},
        {name: "mid", caller: "top", file: "f.py", line: 8},
        {name: "top", caller: "main", file: "f.py", line: 11},
    ];

    it("expands callers-of-callers with depth + children", () => {
        const view = buildCallView(ddefs, dcalls, "leaf")!;
        expect(view.callers).toHaveLength(1);
        expect(view.callers[0]).toMatchObject({label: "mid", depth: 1});
        const top = view.callers[0].children?.[0];
        expect(top).toMatchObject({label: "top", depth: 2, file: "f.py", line: 7});
        const main = top?.children?.[0];
        expect(main).toMatchObject({label: "main", depth: 3, file: "f.py", line: 10});
        // main calls nothing — the chain ends in empty children.
        expect(main?.children).toEqual([]);
        // The callers tree holds mid@1, top@2 and main@3.
        expect(collect(view.callers)).toHaveLength(3);
    });

    it("expands callees-of-callees with depth + children", () => {
        const view = buildCallView(ddefs, dcalls, "main")!;
        expect(view.callees.map((c) => c.label)).toEqual(["top"]);
        const top = view.callees[0];
        expect(top).toMatchObject({depth: 1, file: "f.py", line: 7});
        expect(top.children?.map((c) => c.label)).toEqual(["mid"]);
        const mid = top.children![0];
        expect(mid).toMatchObject({depth: 2, file: "f.py", line: 4});
        expect(mid.children?.map((c) => c.label)).toEqual(["leaf"]);
        expect(mid.children![0].children).toEqual([]);
    });

    it("terminates on caller and callee cycles (depth-capped)", () => {
        const cycDefs: HierarchyDefRow[] = [
            {kind: "def", name: "ping", cls: null, file: "c.py", line: 1, bases: []},
            {kind: "def", name: "pong", cls: null, file: "c.py", line: 5, bases: []},
            {kind: "def", name: "main", cls: null, file: "c.py", line: 9, bases: []},
        ];
        const cycCalls: HierarchyCallRow[] = [
            {name: "ping", caller: "pong", file: "c.py", line: 6},
            {name: "pong", caller: "ping", file: "c.py", line: 2},
            {name: "ping", caller: "main", file: "c.py", line: 10},
        ];
        // Callers direction: ping <- pong <- ping <- ...
        const cview = buildCallView(cycDefs, cycCalls, "ping")!;
        const callerNodes = collect(cview.callers);
        expect(callerNodes.length).toBeGreaterThan(0);
        for (const n of callerNodes) expect(n.depth).toBeLessThanOrEqual(MAX_DEPTH);
        expect(callerNodes.map((n) => n.label)).toContain("pong");
        // Callees direction: main -> ping -> pong -> ping -> ...
        const mview = buildCallView(cycDefs, cycCalls, "main")!;
        const calleeNodes = collect(mview.callees);
        expect(calleeNodes.length).toBeGreaterThan(0);
        for (const n of calleeNodes) expect(n.depth).toBeLessThanOrEqual(MAX_DEPTH);
    });

    it("caps the view at MAX_NODES and reports the dropped rows", () => {
        const capDefs: HierarchyDefRow[] = [
            {kind: "def", name: "target", cls: null, file: "t.py", line: 1, bases: []},
        ];
        const capCalls: HierarchyCallRow[] = [];
        // 30 direct callers, each with 25 callers of their own — 780
        // candidate rows, well past the 400-node budget.
        for (let i = 0; i < 30; i++) {
            capDefs.push({kind: "def", name: `c${i}`, cls: null, file: `f${i}.py`, line: 1, bases: []});
            capCalls.push({name: "target", caller: `c${i}`, file: `f${i}.py`, line: 2});
            for (let j = 0; j < 25; j++) {
                capDefs.push({kind: "def", name: `s${i}_${j}`, cls: null, file: `g${i}_${j}.py`, line: 1, bases: []});
                capCalls.push({name: `c${i}`, caller: `s${i}_${j}`, file: `g${i}_${j}.py`, line: 2});
            }
        }
        const view = buildCallView(capDefs, capCalls, "target")!;
        const nodes = collect(view.callers);
        expect(nodes.length).toBeLessThanOrEqual(MAX_NODES);
        expect(nodes.length).toBe(MAX_NODES);
        // Every node the builder kept + every row it had to drop stays
        // within the candidate total; the cap note is non-empty.
        expect(nodes.length + (view.truncated?.callers ?? 0)).toBeLessThanOrEqual(780);
        expect(view.truncated?.callers ?? 0).toBeGreaterThan(0);
        expect(view.truncated?.callees ?? 0).toBe(0);
        for (const n of nodes) expect(n.depth).toBeLessThanOrEqual(MAX_DEPTH);
    });
});

describe("buildTypeView", () => {
    it("walks ancestors outward and lists direct descendants", () => {
        const view = buildTypeView(defs, "Dog")!;
        expect(view.target).toMatchObject({label: "Dog", file: "app/models.py", line: 9});
        expect(view.ancestors.map((a) => a.label)).toEqual(["Animal", "Base"]);
        expect(view.descendants).toHaveLength(0);
    });

    it("Animal has Base as ancestor and Dog/Cat/Robot as subclasses", () => {
        const view = buildTypeView(defs, "Animal")!;
        expect(view.ancestors.map((a) => a.label)).toEqual(["Base"]);
        expect(view.descendants.map((d) => d.label).sort()).toEqual(["Cat", "Dog", "Robot"]);
    });

    it("external bases are labeled and never crash the walk", () => {
        const view = buildTypeView(defs, "Base")!;
        // object is skipped; Base has no ancestors.
        expect(view.ancestors).toHaveLength(0);
        // Cycle safety: a self-referencing synthetic set must terminate.
        const cyclic: HierarchyDefRow[] = [
            {kind: "class", name: "A", cls: null, file: "x.py", line: 1, bases: ["B"]},
            {kind: "class", name: "B", cls: null, file: "x.py", line: 2, bases: ["A"]},
        ];
        const cview = buildTypeView(cyclic, "A")!;
        expect(cview.ancestors.map((a) => a.label)).toEqual(["B"]);
    });

    it("returns null for an unknown class", () => {
        expect(buildTypeView(defs, "Nope")).toBeNull();
    });
});

describe("buildTypeView name resolution (#34)", () => {
    const tdefs: HierarchyDefRow[] = [
        {kind: "class", name: "Base", cls: null, file: "c1.py", line: 1, bases: []},
        {kind: "class", name: "Base", cls: null, file: "c2.py", line: 1, bases: []},
        // Sub declares `class Sub(Base)` in c3.py — no Base def there.
        {kind: "class", name: "Sub", cls: null, file: "c3.py", line: 1, bases: ["Base"]},
        // Sub2 declares it in c1.py — the same-file Base wins.
        {kind: "class", name: "Sub2", cls: null, file: "c1.py", line: 5, bases: ["Base"]},
    ];

    it("an ambiguous base (no same-file def) points at the first and is flagged", () => {
        const view = buildTypeView(tdefs, "Sub")!;
        expect(view.ancestors).toHaveLength(1);
        expect(view.ancestors[0]).toMatchObject({
            label: "Base",
            file: "c1.py",
            line: 1,
            ambiguous: true,
            defCount: 2,
        });
    });

    it("a base written where a same-file def exists resolves unambiguously", () => {
        const view = buildTypeView(tdefs, "Sub2")!;
        expect(view.ancestors[0]).toMatchObject({file: "c1.py", line: 1, ambiguous: false});
    });

    it("marks an ambiguous TARGET class (multiple defs, different files)", () => {
        const view = buildTypeView(tdefs, "Base")!;
        expect(view.target).toMatchObject({file: "c1.py", line: 1, ambiguous: true, defCount: 2});
    });
});
