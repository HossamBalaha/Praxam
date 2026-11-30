/**
 * editor-tutor-figure.test.ts — unit tests for the
 * "persistent editor colors + export the tutor figure" round:
 *
 *  • tokenizeSyncMain (lib/highlight-client.ts) — the MAIN-THREAD
 *    synchronous tokenizer that colors the edited region on the very
 *    keystroke. It must run the SAME grammars the view mode registers
 *    (the refractor/core singleton PrismLight populates) and share the
 *    SerializedToken shape with the worker.
 *  • tutor-diagram (lib/tutor-diagram.ts) — the extracted pure
 *    memory-model pipeline + the standalone SVG serializer the
 *    exports embed.
 *  • the tutor export builders with figures (lib/trace-export.ts).
 *  • the full-export collector's svg block across its renderers.
 */
import {describe, expect, it} from "vitest";

// MUST come before highlight-client: importing the shared highlighter
// registers every grammar on the refractor/core singleton — exactly
// what the app's module graph guarantees at runtime.
import {SyntaxHighlighter} from "@/lib/highlighter";
import {tokenizeSyncMain} from "@/lib/highlight-client";
import {
    buildDiagram,
    deriveFrames,
    diagramToSvg,
    traceStepDiagramSvg,
} from "@/lib/tutor-diagram";
import {
    buildTraceRows,
    buildTutorHtml,
    buildTutorMarkdown,
    buildTutorPdfSections,
    type TraceLike,
} from "@/lib/trace-export";
import {buildFullExportHtmlExtra, buildFullExportMarkdownExtra, buildFullExportTextExtra, collectFullExportSections} from "@/lib/full-export";

/* ── fixtures ────────────────────────────────────────────────────── */

const PY_SNIPPET = [
    "def greet(name):",
    '    """Say hello."""',
    "    return f\"hi {name}\"",
    "",
    "x = [1, 2, 3]",
].join("\n");

const trace: TraceLike = {
    fileName: "t.py",
    totalEvents: 3,
    capped: false,
    stdout: [{afterEvent: 2, text: "done\n"}],
    events: [
        {line: 1, event: "call", locals: {"__name__": "__main__", "data": "[1, 2]"}, func: "<module>"},
        {line: 2, event: "line", locals: {"__name__": "__main__", "data": "[1, 2]", "total": "3"}},
        {line: 2, event: "return", locals: {"__name__": "__main__", "total": "3"}, func: "<module>"},
    ],
};

const srcLines = ["data = [1, 2]", "total = len(data)", "print(total)"];

/* ── the synchronous main-thread tokenizer ────────────────────────── */

describe("tokenizeSyncMain", () => {
    it("tokenizes python through the PrismLight-registered grammars", () => {
        const tokens = tokenizeSyncMain(PY_SNIPPET, "python");
        expect(tokens).not.toBeNull();
        // Flatten the serialized tree and collect the token types.
        const types = new Set<string>();
        const walk = (list: NonNullable<ReturnType<typeof tokenizeSyncMain>>): void => {
            for (const t of list ?? []) {
                for (const ty of t.types) types.add(ty);
                if (t.children) walk(t.children);
            }
        };
        walk(tokens!);
        // Keywords, strings and comments must be recognized — the exact
        // classes the edit backdrop's keep-color pipeline styles.
        expect(types.has("keyword")).toBe(true);
        expect(types.has("string")).toBe(true);
        expect(types.has("comment") || types.has("docstring") || types.has("triple-quoted-string")).toBe(true);
    });

    it("shares the SerializedToken shape with the worker serializer", () => {
        const tokens = tokenizeSyncMain("x = 1", "python");
        expect(tokens).not.toBeNull();
        for (const t of tokens!) {
            // Leaf: {types, value}. Branch: {types, children}. Never both.
            expect(Array.isArray(t.types)).toBe(true);
            if (t.value !== undefined) expect(t.children).toBeUndefined();
            if (t.children !== undefined) expect(t.value).toBeUndefined();
        }
        // The joined literal text reproduces the source.
        const text = (function join(list: NonNullable<typeof tokens>): string {
            let out = "";
            for (const t of list) out += t.value !== undefined ? t.value : join(t.children ?? []);
            return out;
        })(tokens!);
        expect(text).toBe("x = 1");
    });

    it("falls back to the python grammar for unknown languages", () => {
        // An unregistered id must never throw — it degrades to python.
        const tokens = tokenizeSyncMain("x = 1", "not-a-language");
        expect(tokens).not.toBeNull();
    });

    it("is wired to the same singleton PrismLight populated", () => {
        // The registry PrismLight registers on must be visible to the
        // sync tokenizer (the "one module instance" guarantee).
        expect((SyntaxHighlighter as unknown as {registerLanguage?: unknown}).registerLanguage).toBeTypeOf("function");
        const js = tokenizeSyncMain("const a = 1;", "javascript");
        expect(js).not.toBeNull();
    });
});

/* ── the extracted tutor diagram pipeline ─────────────────────────── */

describe("tutor-diagram", () => {
    it("derives frames with call/return semantics", () => {
        const frames = deriveFrames(trace.events, 0);
        expect(frames.length).toBe(1);
        expect(frames[0]!.func).toBe("<module>");
        // The return at step 2 keeps its frame visible (tinted) AT step 2.
        expect(deriveFrames(trace.events, 2)[0]!.returning).toBe(true);
    });

    it("lays out a diagram with stack frames, heap nodes and edges", () => {
        const diagram = buildDiagram(deriveFrames(trace.events, 1));
        expect(diagram.width).toBeGreaterThan(0);
        expect(diagram.height).toBeGreaterThan(0);
        expect(diagram.frames.length).toBe(1);
        // data=[1, 2] is a container referenced from the stack → a heap node.
        expect(diagram.nodes.some((n) => n.kind === "list")).toBe(true);
        // The stack local points at it → at least one reference edge.
        expect(diagram.edges.length).toBeGreaterThan(0);
    });

    it("serializes a well-formed standalone SVG in both palettes", () => {
        const diagram = buildDiagram(deriveFrames(trace.events, 1));
        const dark = diagramToSvg(diagram, {dark: true});
        const light = diagramToSvg(diagram, {dark: false});
        for (const svg of [dark, light]) {
            expect(svg.startsWith("<svg xmlns=")).toBe(true);
            expect(svg.trimEnd().endsWith("</svg>")).toBe(true);
            // Both column headers ship.
            expect(svg).toContain("CALL STACK");
            expect(svg).toContain("HEAP — OBJECTS");
            // Geometry: frames are rects, the list renders a slotted box.
            expect(svg).toContain("<rect ");
            expect(svg).toContain("list");
            // Well-formedness basics: no unclosed tags, all attrs quoted.
            expect(svg).not.toMatch(/<[a-z]+ [^>]*[=]'/);
        }
        // The palettes differ (dark fg #c9d1d9 vs light #1f2328).
        expect(dark).toContain("#c9d1d9");
        expect(light).toContain("#1f2328");
    });

    it("builds a step figure straight from a loose TraceLike payload", () => {
        // full-export's TraceLike events carry `event: string` — the
        // structural type must accept them without casts.
        const svg = traceStepDiagramSvg(trace.events, 1, {dark: true});
        expect(svg).toContain("<svg");
        expect(svg).toContain("CALL STACK");
    });

    it("escapes hostile identifiers instead of injecting markup", () => {
        const hostile = deriveFrames(
            [{line: 1, event: "call", locals: {"<x>": '"<b>&"'}, func: "<script>"}],
            0
        );
        const svg = diagramToSvg(buildDiagram(hostile), {dark: true});
        expect(svg).not.toContain("<script>");
        expect(svg).not.toContain("<b>");
        expect(svg).toContain("&lt;script&gt;");
    });
});

/* ── the tutor export builders with figures ──────────────────────── */

describe("tutor exports with the figure", () => {
    const rows = buildTraceRows(trace, srcLines, () => "narration");

    it("buildTutorMarkdown inlines the supplied diagram", () => {
        const svg = traceStepDiagramSvg(trace.events, 1, {dark: false});
        const md = buildTutorMarkdown(trace.fileName, trace, rows, {currentStep: 1, diagramSvg: svg});
        expect(md).toContain("## Memory model (step 2)");
        expect(md).toContain("<svg");
        // Without the option the markdown is unchanged (back-compat).
        expect(buildTutorMarkdown(trace.fileName, trace, rows)).not.toContain("<svg");
    });

    it("buildTutorHtml pins the current figure and galleries every step", () => {
        const diagrams = trace.events.map((_, i) => traceStepDiagramSvg(trace.events, i, {dark: true}));
        const html = buildTutorHtml(trace.fileName, trace, rows, {diagrams, currentStep: 1});
        expect(html).toContain("Memory model (at step 2 of 3)");
        expect(html).toContain("Memory model by step");
        // Every step's figure is present as a collapsible details block.
        expect(html.match(/<details class="figure-details"/g)?.length).toBe(3);
        // The current step's gallery entry is the pre-opened one.
        expect(html).toContain('<details class="figure-details" open>');
        // The pinned top figure paints (no details wrapper).
        expect(html).toContain('<div class="figure"><svg');
    });

    it("buildTutorPdfSections ships the rasterized figure section", () => {
        const plain = buildTutorPdfSections(trace.fileName, trace, rows);
        expect(plain.some((s) => s.image)).toBe(false);
        const withFigure = buildTutorPdfSections(trace.fileName, trace, rows, {
            currentStep: 1,
            diagramPng: "data:image/png;base64,AAAA",
        });
        const figure = withFigure.find((s) => s.image);
        expect(figure).toBeDefined();
        expect(figure!.title).toContain("step 2");
        expect(figure!.image!.pngDataUrl).toBe("data:image/png;base64,AAAA");
    });
});

/* ── the full-export collector's figure block ────────────────────── */

describe("full-export tutor figure", () => {
    const collect = async () =>
        await collectFullExportSections({
            settings: {exportSections: {}},
            folderSlug: "f",
            folderName: "F",
            fileSlug: "t",
            fileName: "t.py",
            source: srcLines.join("\n"),
            notes: "",
            consoleSessionId: null,
            replayTrace: null,
            tutorTrace: trace,
            profileRuns: [],
        });

    it("embeds the final-state diagram as an svg block in the tutor section", async () => {
        const result = await collect();
        expect(result.included).toContain("tutor");
        const tutor = result.doc.sections.find((s) => s.id === "tutor")!;
        const svgBlock = tutor.blocks.find((b) => b.kind === "svg");
        expect(svgBlock).toBeDefined();
        if (svgBlock?.kind === "svg") {
            expect(svgBlock.svgDark).toContain("CALL STACK");
            expect(svgBlock.svgLight).toContain("CALL STACK");
            expect(svgBlock.title).toContain("final state");
        }
    });

    it("renders the figure into markdown, html (both variants) and text", async () => {
        const {doc} = await collect();
        const md = buildFullExportMarkdownExtra(doc);
        expect(md).toContain("<svg");
        const htmlDark = buildFullExportHtmlExtra(doc, "dark");
        expect(htmlDark).toContain("fx-figure");
        expect(htmlDark).toContain("#c9d1d9");
        const htmlPrint = buildFullExportHtmlExtra(doc, "print");
        expect(htmlPrint).toContain("#1f2328");
        const txt = buildFullExportTextExtra(doc);
        expect(txt).toContain("vector figure");
    });
});
