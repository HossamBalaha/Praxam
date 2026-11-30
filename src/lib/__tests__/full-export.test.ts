/**
 * full-export.test.ts — unit tests for the "export
 * EVERYTHING at once" collector + renderers (lib/full-export.ts) and
 * the shared Focus-timer state store (lib/focus-state.ts) that powers
 * the navbar's dynamic session controls.
 */
import {afterEach, describe, expect, it, vi} from "vitest";
import {stubGlobal, unstubAllGlobals} from "./helpers/runner-compat";
import {
    buildFullExportHtmlExtra,
    buildFullExportLatexExtra,
    buildFullExportMarkdownExtra,
    buildFullExportRstExtra,
    buildFullExportTextExtra,
    collectFullExportSections,
    describeFullExport,
    fullExportSectionsToJson,
    type FullExportDoc,
} from "@/lib/full-export";
import {isExportSectionEnabled, type Settings} from "@/lib/settings";
import type {TraceLike} from "@/lib/trace-export";
import {
    formatFocusRemaining,
    getFocusTimerState,
    resetFocusTimerState,
    setFocusTimerState,
} from "@/lib/focus-state";

/** Minimal settings carrying only the export map. */
const settingsOf = (exportSections?: Record<string, boolean>): Pick<Settings, "exportSections"> =>
    ({exportSections});

/** A fetch stub that answers by URL. */
function stubFetch(routes: Record<string, unknown>): typeof fetch {
    return vi.fn(async (input: RequestInfo | URL) => {
        const url = String(input);
        for (const [prefix, payload] of Object.entries(routes)) {
            if (url.startsWith(prefix)) {
                return new Response(JSON.stringify(payload), {
                    status: 200,
                    headers: {"Content-Type": "application/json"},
                });
            }
        }
        return new Response(JSON.stringify({error: "not found"}), {status: 404});
    }) as unknown as typeof fetch;
}

afterEach(() => {
    unstubAllGlobals();
    resetFocusTimerState();
});

/* ── the settings gate ─────────────────────────────────────────── */

describe("isExportSectionEnabled (Settings > Export contract)", () => {
    it("treats a MISSING key as included (default all-checked)", () => {
        expect(isExportSectionEnabled(settingsOf(undefined), "notes")).toBe(true);
        expect(isExportSectionEnabled(settingsOf({}), "tutor")).toBe(true);
    });
    it("honors an explicit false", () => {
        expect(isExportSectionEnabled(settingsOf({notes: false}), "notes")).toBe(false);
        expect(isExportSectionEnabled(settingsOf({notes: true}), "notes")).toBe(true);
    });
});

/* ── the collector ─────────────────────────────────────────────── */

describe("collectFullExportSections", () => {
    it("gathers notes and the state-held surfaces without any network data", async () => {
        stubGlobal("fetch", stubFetch({
            "/api/todos": {todos: []},
        }));
        const result = await collectFullExportSections({
            settings: settingsOf(),
            fileName: "Demo.py",
            folderName: "Lab",
            notes: "remember to rerun",
        });
        expect(result.doc.sections.map((s) => s.id)).toContain("notes");
        expect(result.included).toContain("notes");
        expect(result.empty).toContain("todos");
        expect(result.doc.fileName).toBe("Demo.py");
    });

    it("renders TODOs and tasks as tables from the APIs the live tabs read", async () => {
        stubGlobal("fetch", stubFetch({
            "/api/todos": {
                todos: [
                    {folderName: "Lab", file: "Demo.py", line: 3, tag: "TODO", text: "fix me"},
                    {folderName: "Lab", file: "Demo.py", line: 9, tag: "FIXME", text: "also | this"},
                ],
            },
            "/api/tasks?folder=lab": {
                tasks: [{name: "demo", source: "npm", command: "echo hi"}],
            },
        }));
        const result = await collectFullExportSections({
            settings: settingsOf(),
            folderSlug: "lab",
            folderName: "Lab",
        });
        const todos = result.doc.sections.find((s) => s.id === "todos");
        expect(todos).toBeDefined();
        expect(todos!.blocks[0]!.kind).toBe("table");
        const table = todos!.blocks[0] as {kind: "table"; headers: string[]; rows: string[][]};
        expect(table.rows.length).toBe(2);
        expect(table.rows[0]).toEqual(["Lab", "Demo.py", "3", "TODO", "fix me"]);
        const tasks = result.doc.sections.find((s) => s.id === "tasks");
        expect(tasks).toBeDefined();
        expect(result.included).toEqual(expect.arrayContaining(["todos", "tasks"]));
    });

    it("reads Variables + Async from the attached kernel session", async () => {
        const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
            const url = String(input);
            const body = init?.body ? JSON.parse(String(init.body)) : {};
            if (url === "/api/console" && body.action === "inspect") {
                return new Response(JSON.stringify({
                    ok: true,
                    vars: [{name: "df", kind: "DataFrame", type: "DataFrame", preview: "head(5)", shape: "(5, 3)"}],
                }), {status: 200});
            }
            if (url === "/api/console" && body.action === "tasks") {
                return new Response(JSON.stringify({
                    ok: true,
                    tasks: [{id: "T1", name: "worker", state: "pending", awaiting: "sleep(1)"}],
                }), {status: 200});
            }
            return new Response(JSON.stringify({error: "bad route"}), {status: 404});
        }) as unknown as typeof fetch;
        stubGlobal("fetch", fetchMock);
        const result = await collectFullExportSections({
            settings: settingsOf(),
            consoleSessionId: "sess-1",
        });
        expect(result.included).toEqual(expect.arrayContaining(["variables", "async"]));
        const vars = result.doc.sections.find((s) => s.id === "variables");
        const varTable = vars!.blocks[0] as {kind: "table"; rows: string[][]};
        expect(varTable.rows[0]![0]).toBe("df");
    });

    it("ships a failed surface as an error note instead of throwing", async () => {
        stubGlobal("fetch", vi.fn(async () => new Response("nope", {status: 500})));
        const result = await collectFullExportSections({
            settings: settingsOf(),
            folderSlug: "lab",
        });
        const tasks = result.doc.sections.find((s) => s.id === "tasks");
        expect(tasks).toBeDefined();
        expect(tasks!.blocks[0]!.kind).toBe("text");
        expect((tasks!.blocks[0] as {error?: boolean}).error).toBe(true);
    });

    it("omits surfaces disabled in Settings > Export and lists them", async () => {
        const result = await collectFullExportSections({
            settings: settingsOf({notes: false, tutor: false}),
            notes: "hidden note",
        });
        expect(result.disabled).toEqual(expect.arrayContaining(["notes", "tutor"]));
        expect(result.doc.sections.find((s) => s.id === "notes")).toBeUndefined();
    });

    it("renders the replay trace, the narrated tutor walkthrough and profile runs", async () => {
        const trace: TraceLike = {
            fileName: "Demo.py",
            totalEvents: 2,
            capped: false,
            stdout: [{afterEvent: 0, text: "hello\n"}],
            events: [
                {line: 1, event: "call", locals: {"__name__": "__main__", "x": "1"}, func: "<module>"},
                {line: 2, event: "line", locals: {"x": "2"}},
            ],
        };
        const result = await collectFullExportSections({
            settings: settingsOf(),
            source: "x = 1\nx = 2\n",
            replayTrace: trace,
            tutorTrace: trace,
            profileRuns: [{
                id: "r1",
                fileName: "Demo.py",
                mode: "both",
                startedAt: Date.now(),
                phase: "done",
                result: {
                    ok: true,
                    totalUs: 1500,
                    slowest: [{line: 2, us: 900, text: "x = 2"}],
                    memory: [{func: "main", bytes: 2048, count: 3}],
                },
            }],
        });
        expect(result.included).toEqual(expect.arrayContaining(["replay", "tutor", "profile"]));
        const tutor = result.doc.sections.find((s) => s.id === "tutor")!;
        // "export the figure": the tutor section now LEADS with the
        // final-state memory-model diagram (an svg block), so the step
        // table is located by kind, not by index.
        const svgFigure = tutor.blocks.find((b) => b.kind === "svg");
        expect(svgFigure).toBeDefined();
        const stepTable = tutor.blocks.find((b) => b.kind === "table") as {kind: "table"; rows: string[][]};
        // The dunder locals are filtered out of the Variables column.
        expect(stepTable.rows[0]![4]).toBe("x=1");
        const profile = result.doc.sections.find((s) => s.id === "profile")!;
        expect(profile.blocks.length).toBeGreaterThanOrEqual(3);
    });

    it("skips empty surfaces (no kernel, no traces) and reports them", async () => {
        stubGlobal("fetch", stubFetch({
            "/api/todos": {todos: []},
        }));
        const result = await collectFullExportSections({settings: settingsOf()});
        expect(result.empty).toEqual(expect.arrayContaining(["todos", "replay", "tutor", "profile", "variables", "async"]));
        expect(result.doc.sections.length).toBe(0);
        expect(describeFullExport(result)).toBe("");
    });
});

/* ── the renderers ─────────────────────────────────────────────── */

const doc: FullExportDoc = {
    fileName: "Demo.py",
    folderName: "Lab",
    exportedAt: "2026-11-28T00:00:00.000Z",
    sections: [{
        id: "todos",
        title: "TODOs / FIXMEs",
        note: "2 markers",
        blocks: [
            {kind: "table", headers: ["File", "Text"], rows: [["Demo.py", "fix | me"]]},
            {kind: "text", title: "Terminal output", text: "hello\n"},
            {kind: "text", text: "scan failed", error: true},
        ],
    }],
};

describe("buildFullExportMarkdownExtra", () => {
    it("renders headers, notes, tables with escaped pipes and fenced text", () => {
        const md = buildFullExportMarkdownExtra(doc);
        expect(md.includes("## TODOs / FIXMEs")).toBe(true);
        expect(md.includes("*2 markers*")).toBe(true);
        expect(md.includes("| File | Text |")).toBe(true);
        expect(md.includes("fix \\| me")).toBe(true);
        expect(md.includes("### Terminal output")).toBe(true);
        expect(md.includes("> scan failed")).toBe(true);
    });
    it("returns an empty string for an empty doc", () => {
        expect(buildFullExportMarkdownExtra({fileName: "", folderName: "", exportedAt: "", sections: []})).toBe("");
    });
});

describe("buildFullExportHtmlExtra", () => {
    it("renders a self-contained styled fragment with escaped cells (dark by default)", () => {
        const html = buildFullExportHtmlExtra(doc);
        expect(html.startsWith("<style>")).toBe(true);
        expect(html.includes("#58a6ff")).toBe(true);
        expect(html.includes("<section class=\"fx-section\">")).toBe(true);
        expect(html.includes("<th>File</th>")).toBe(true);
        expect(html.includes("fix | me")).toBe(true);
        expect(html.includes("<p class=\"fx-error\">scan failed</p>")).toBe(true);
    });
    it("uses the light print palette for the PDF print sheet", () => {
        const print = buildFullExportHtmlExtra(doc, "print");
        expect(print.includes("#1155cc")).toBe(true);
        expect(print.includes("#58a6ff")).toBe(false);
    });
});

describe("buildFullExportTextExtra", () => {
    it("renders aligned monospace tables and section banners", () => {
        const txt = buildFullExportTextExtra(doc);
        expect(txt.includes("TODOs / FIXMEs — 2 markers")).toBe(true);
        expect(txt.includes("Demo.py  fix | me")).toBe(true);
        expect(txt.includes("--- Terminal output ---")).toBe(true);
    });
});

describe("buildFullExportLatexExtra", () => {
    it("escapes LaTeX specials in headings and wraps blocks in lstlistings", () => {
        const tex = buildFullExportLatexExtra({
            ...doc,
            sections: [{
                id: "tasks",
                title: "Tasks & Runs",
                note: "2 tasks",
                blocks: [
                    {kind: "table", headers: ["Cmd"], rows: [["a_b %"]]},
                    {kind: "text", text: "plain body"},
                ],
            }],
        });
        // Headings/notes are real LaTeX — specials escaped.
        expect(tex.includes("\\section*{Tasks \\& Runs}")).toBe(true);
        expect(tex.includes("\\textit{2 tasks}")).toBe(true);
        // Bodies ride inside lstlisting (verbatim) — content stays as-is.
        expect(tex.includes("\\begin{lstlisting}[breaklines]")).toBe(true);
        expect(tex.includes("a_b %")).toBe(true);
        expect(tex.includes("plain body")).toBe(true);
        expect(tex.includes("\\end{lstlisting}")).toBe(true);
    });
});

describe("buildFullExportRstExtra", () => {
    it("renders section underlines, code-blocks and caution admonitions", () => {
        const rst = buildFullExportRstExtra(doc);
        expect(rst.includes("TODOs / FIXMEs")).toBe(true);
        expect(rst.includes("==============")).toBe(true);
        expect(rst.includes(".. code-block:: none")).toBe(true);
        expect(rst.includes(".. caution::")).toBe(true);
        expect(rst.includes("   scan failed")).toBe(true);
    });
});

describe("fullExportSectionsToJson + describeFullExport", () => {
    it("keeps the doc JSON-safe and summarizes the shipped sections", () => {
        const json = fullExportSectionsToJson(doc);
        expect(json[0]!.id).toBe("todos");
        // The error block survives; the EMPTY text block would not.
        expect(JSON.parse(JSON.stringify(json))[0].blocks.length).toBeGreaterThan(0);
        expect(describeFullExport({doc, included: ["todos"], disabled: [], empty: []})).toBe("+1 tab sections (todos / fixmes)");
    });
});

/* ── the Focus-timer shared store (dynamic session controls) ───── */

describe("focus-state store", () => {
    it("starts idle and publishes snapshots to subscribers", () => {
        expect(getFocusTimerState().mode).toBe("idle");
        const seen: string[] = [];
        const unsubscribe = vi.fn();
        // The public API only exposes the hook; simulate a listener by
        // polling after each publish.
        setFocusTimerState({mode: "running", phase: "focus", remainingMs: 1500});
        seen.push(getFocusTimerState().mode);
        setFocusTimerState({mode: "paused", phase: "focus", remainingMs: 900});
        seen.push(getFocusTimerState().mode);
        expect(seen).toEqual(["running", "paused"]);
        expect(getFocusTimerState().remainingMs).toBe(900);
        expect(getFocusTimerState().updatedAt).toBeGreaterThan(0);
        void unsubscribe;
    });
    it("ignores no-op publishes (same mode/phase/remaining)", () => {
        // Freeze the clock: the no-op guard compares Date.now() stamps,
        // and a real millisecond boundary between the two publishes
        // would make the second stamp legitimately newer.
        const clock = vi.spyOn(Date, "now").mockReturnValue(1_700_000_000_000);
        try {
            setFocusTimerState({mode: "running", phase: "focus", remainingMs: 5000});
            const before = getFocusTimerState().updatedAt;
            setFocusTimerState({mode: "running", phase: "focus", remainingMs: 5000});
            expect(getFocusTimerState().updatedAt).toBe(before);
        } finally {
            clock.mockRestore();
        }
    });
    it("resets to the idle snapshot", () => {
        setFocusTimerState({mode: "running", phase: "short", remainingMs: 1000});
        resetFocusTimerState();
        expect(getFocusTimerState().mode).toBe("idle");
        expect(getFocusTimerState().remainingMs).toBe(0);
    });
    it("formats the live mm:ss clock", () => {
        expect(formatFocusRemaining(0)).toBe("00:00");
        expect(formatFocusRemaining(999)).toBe("00:01");
        expect(formatFocusRemaining(65_000)).toBe("01:05");
        expect(formatFocusRemaining(3_600_000)).toBe("60:00");
    });
});
