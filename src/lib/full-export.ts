/**
 * full-export — "export EVERYTHING at once".
 *
 * The user's ask: "The export to html has only the output (stdout) but
 * has not other tabs like tasks, notes, variables, async, replay,
 * tutor, etc. (Everything!); also make this for other export types like
 * the PDF, md, etc. all things must be exported at once; make this
 * configurable also in the settings and by default all are exported."
 *
 * This module is the single collector + renderer for that:
 *
 *  • collectFullExportSections() gathers ONE section per bottom-panel
 *    surface — Notes, TODOs, Tasks (task runner), Variables (kernel
 *    namespace), Async tasks, Replay (time-travel trace), Tutor
 *    (step-through walkthrough with narration) and the Line & Memory
 *    Profile runs — from the exact APIs the live tabs read
 *    (/api/todos, /api/tasks, /api/console inspect+tasks) plus the
 *    page-held state (notes pocket, recorded traces, profile runs).
 *    Every fetch is allSettled: one failing surface never blocks the
 *    export, it ships with an error note instead.
 *
 *  • The section set is GATED by Settings.exportSections (Settings ▸
 *    Export; default = every box checked, a missing key means
 *    included) via isExportSectionEnabled(). The base export parts
 *    (source / stdout / stderr / figures) are gated by the same map's
 *    "source" / "output" / "figures" keys in the page handlers.
 *
 *  • The renderers turn the collected document into per-format
 *    additions: Markdown sections (appended to the .md route's report),
 *    a styled dark HTML fragment (injected into the standalone .html
 *    before </body>), plain text (the .txt export), and a structured
 *    object (embedded in the .json bundle). The PDF print-sheet and
 *    the LaTeX/RST builders in page.tsx consume the same document.
 *
 * Everything here is pure string building + fetch — no React, no DOM
 * (the download helper stays in trace-export).
 */
import {EXPORT_SECTION_IDS, isExportSectionEnabled, type Settings} from "@/lib/settings";
import {narrate} from "@/lib/tutor-narration";
import type {TraceLike} from "@/lib/trace-export";
import {traceStepDiagramSvg} from "@/lib/tutor-diagram";

/* ── document model ──────────────────────────────────────────────── */

/** A preformatted / prose block. */
export interface FullExportTextBlock {
    kind: "text";
    /** Optional sub-caption above the text. */
    title?: string;
    text: string;
    /** Render the text as an error callout (failed surface). */
    error?: boolean;
}

/** A table block — every renderer (MD / HTML / TXT / JSON / PDF)
 *  understands tables, so structured surfaces ship as tables. */
export interface FullExportTableBlock {
    kind: "table";
    headers: string[];
    rows: string[][];
}

/** A figure block ("export the figure") — a standalone SVG
 *  string in BOTH palettes: dark for the dark .html export and the
 *  PNG raster, light for the print/PDF sheet and Markdown. Text-only
 *  renderers (TXT / JSON / LaTeX / RST) degrade to a pointer line. */
export interface FullExportSvgBlock {
    kind: "svg";
    title?: string;
    svgDark: string;
    svgLight: string;
}

export type FullExportBlock = FullExportTextBlock | FullExportTableBlock | FullExportSvgBlock;

/** One tab-surface's contribution to the export. */
export interface FullExportSection {
    id: string;
    title: string;
    /** Optional one-line provenance note (e.g. "5 tasks · npm scripts"). */
    note?: string;
    blocks: FullExportBlock[];
}

/** The whole collected document (meta + sections). */
export interface FullExportDoc {
    fileName: string;
    folderName: string;
    exportedAt: string;
    sections: FullExportSection[];
}

/* ── minimal structural input types (no component imports) ───────── */

/** The kernel variable shape /api/console inspect returns (the subset
 *  the export reads — structural, so variable-explorer's richer type
 *  satisfies it). */
export interface ExportVariableEntry {
    name: string;
    kind: string;
    type: string;
    preview: string;
    shape?: string;
}

/** The asyncio task shape /api/console tasks returns. */
export interface ExportAsyncTask {
    id: string;
    name: string;
    state: string;
    awaiting?: string;
}

/** The profile-run snapshot the page passes in (structural subset of
 *  LineProfileRun from line-profile-panel.tsx). */
export interface ExportProfileRun {
    id: string;
    fileName: string;
    mode: string;
    startedAt: number;
    phase: string;
    result?: {
        ok: boolean;
        totalUs?: number;
        error?: string;
        slowest?: Array<{ line: number; us: number; text: string }>;
        memory?: Array<{ func: string; bytes: number; count: number }>;
    } | null;
}

/** Everything collectFullExportSections needs from the page. */
export interface FullExportCollectInput {
    settings: Pick<Settings, "exportSections">;
    folderSlug?: string;
    folderName?: string;
    fileSlug?: string;
    fileName?: string;
    /** The file's source text (drives the tutor narration). */
    source?: string | null;
    /** The ScriptNotes pocket content for this file, if any. */
    notes?: string;
    /** Kernel session id — Variables + Async need it; without it both
     *  sections degrade to a "no attached kernel session" note. */
    consoleSessionId?: string | null;
    /** The LAST recorded time-travel trace (the Replay surface). */
    replayTrace?: TraceLike | null;
    /** The LAST recorded tutor trace (the Tutor surface). */
    tutorTrace?: TraceLike | null;
    /** This session's profile runs (the Profile surface). */
    profileRuns?: ExportProfileRun[];
}

/** The collector's result — the doc plus what shipped/skipped, so the
 *  success toast can say exactly what went in. */
export interface FullExportCollectResult {
    doc: FullExportDoc;
    /** Section ids that produced content. */
    included: string[];
    /** Section ids the settings disabled. */
    disabled: string[];
    /** Section ids that had no data this session (omitted, listed for
     *  the toast). */
    empty: string[];
}

/* ── shared micro-helpers ────────────────────────────────────────── */

/** Format microseconds like the Profile panel does. */
function fmtUs(us: number): string {
    if (us >= 1_000_000) return `${(us / 1_000_000).toFixed(2)} s`;
    if (us >= 1_000) return `${(us / 1_000).toFixed(1)} ms`;
    return `${Math.round(us)} µs`;
}

/** Format bytes like the Profile panel does. */
function fmtBytes(bytes: number): string {
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${bytes} B`;
}

/** HTML-escape a string for the styled fragment. */
function escapeHtml(text: string): string {
    return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

/** Markdown table cell escaping — pipes and newlines flattened. */
function mdCell(value: string): string {
    return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

/** Compact value preview for tables. */
function clampText(value: string, max: number): string {
    const flat = value.replace(/\s+/g, " ").trim();
    return flat.length > max ? `${flat.slice(0, max - 1)}…` : flat;
}

/* ── the collector ───────────────────────────────────────────────── */

/** Collect every enabled export section. Pure orchestration: the
 *  network surfaces (todos / tasks / variables / async) resolve in
 *  PARALLEL via allSettled and never throw; the state-held surfaces
 *  (notes / replay / tutor / profile) are read directly. */
export async function collectFullExportSections(
    input: FullExportCollectInput
): Promise<FullExportCollectResult> {
    const {settings} = input;
    const sections: FullExportSection[] = [];
    const included: string[] = [];
    const disabled: string[] = [];
    const empty: string[] = [];
    const enabled = (id: (typeof EXPORT_SECTION_IDS)[number]) => {
        if (!isExportSectionEnabled(settings, id)) {
            disabled.push(id);
            return false;
        }
        return true;
    };

    /* Notes — the ScriptNotes pocket (localStorage, passed in). */
    if (enabled("notes")) {
        const notes = (input.notes ?? "").trim();
        if (notes) {
            sections.push({
                id: "notes",
                title: "Notes",
                blocks: [{kind: "text", text: notes}],
            });
            included.push("notes");
        } else {
            empty.push("notes");
        }
    }

    /* TODOs — the whole-project scan the TODOs tab runs. */
    if (enabled("todos")) {
        const todos = await fetchTodosSafe();
        if (todos.error) {
            sections.push({
                id: "todos",
                title: "TODOs / FIXMEs",
                blocks: [{kind: "text", text: todos.error, error: true}],
            });
            included.push("todos");
        } else if (todos.rows.length === 0) {
            empty.push("todos");
        } else {
            sections.push({
                id: "todos",
                title: "TODOs / FIXMEs",
                note: `${todos.rows.length} markers across the project`,
                blocks: [{
                    kind: "table",
                    headers: ["Folder", "File", "Line", "Tag", "Text"],
                    rows: todos.rows,
                }],
            });
            included.push("todos");
        }
    }

    /* Tasks — the task-runner scan for the ACTIVE folder. */
    if (enabled("tasks")) {
        if (!input.folderSlug) {
            empty.push("tasks");
        } else {
            const tasks = await fetchTasksSafe(input.folderSlug);
            if (tasks.error) {
                sections.push({
                    id: "tasks",
                    title: "Tasks (task runner)",
                    blocks: [{kind: "text", text: tasks.error, error: true}],
                });
                included.push("tasks");
            } else if (tasks.rows.length === 0) {
                empty.push("tasks");
            } else {
                sections.push({
                    id: "tasks",
                    title: "Tasks (task runner)",
                    note: `${tasks.rows.length} tasks in ${input.folderName ?? input.folderSlug}`,
                    blocks: [{
                        kind: "table",
                        headers: ["Task", "Source", "Command"],
                        rows: tasks.rows,
                    }],
                });
                included.push("tasks");
            }
        }
    }

    /* Variables + Async — both need the attached kernel session. */
    if (enabled("variables") || enabled("async")) {
        if (!input.consoleSessionId) {
            if (enabled("variables")) empty.push("variables");
            if (enabled("async")) empty.push("async");
        } else {
            const [vars, asyncTasks] = await Promise.all([
                enabled("variables") ? fetchVariablesSafe(input.consoleSessionId) : Promise.resolve(null),
                enabled("async") ? fetchAsyncTasksSafe(input.consoleSessionId) : Promise.resolve(null),
            ]);
            if (vars) {
                if (vars.error) {
                    sections.push({
                        id: "variables",
                        title: "Variables (kernel namespace)",
                        blocks: [{kind: "text", text: vars.error, error: true}],
                    });
                    included.push("variables");
                } else if (vars.rows.length === 0) {
                    empty.push("variables");
                } else {
                    sections.push({
                        id: "variables",
                        title: "Variables (kernel namespace)",
                        note: `${vars.rows.length} live variables`,
                        blocks: [{
                            kind: "table",
                            headers: ["Name", "Type", "Value"],
                            rows: vars.rows,
                        }],
                    });
                    included.push("variables");
                }
            }
            if (asyncTasks) {
                if (asyncTasks.error) {
                    sections.push({
                        id: "async",
                        title: "Async tasks",
                        blocks: [{kind: "text", text: asyncTasks.error, error: true}],
                    });
                    included.push("async");
                } else if (asyncTasks.rows.length === 0) {
                    empty.push("async");
                } else {
                    sections.push({
                        id: "async",
                        title: "Async tasks",
                        note: `${asyncTasks.rows.length} asyncio tasks`,
                        blocks: [{
                            kind: "table",
                            headers: ["Task", "State", "Awaiting"],
                            rows: asyncTasks.rows,
                        }],
                    });
                    included.push("async");
                }
            }
        }
    }

    /* Replay — the last recorded time-travel trace (event log). */
    if (enabled("replay")) {
        const trace = input.replayTrace;
        if (trace && trace.events.length > 0) {
            sections.push({
                id: "replay",
                title: "Replay (time-travel trace)",
                note: `${trace.events.length} events${trace.capped ? ` (capped at ${trace.totalEvents})` : ""}`,
                blocks: [
                    {
                        kind: "table",
                        headers: ["Event", "Kind", "Line", "Function", "Variables"],
                        rows: trace.events.slice(0, 2000).map((e, i) => [
                            String(i + 1),
                            e.event,
                            String(e.line),
                            e.func ?? "",
                            clampText(
                                Object.entries(e.locals)
                                    .filter(([k]) => !(k.length > 4 && k.startsWith("__") && k.endsWith("__")))
                                    .map(([k, v]) => `${k}=${clampText(v, 40)}`)
                                    .join(", "),
                                160
                            ),
                        ]),
                    },
                    {
                        kind: "text",
                        title: "Terminal output (recorded run)",
                        text: trace.stdout.map((d) => d.text).join(""),
                    },
                ],
            });
            included.push("replay");
        } else {
            empty.push("replay");
        }
    }

    /* Tutor — the last recorded tutor trace WITH the plain-language
     *  narration (same narrator the panel renders). */
    if (enabled("tutor")) {
        const trace = input.tutorTrace;
        if (trace && trace.events.length > 0) {
            const srcLines = (input.source ?? "").split("\n");
            const stdoutAt = (i: number) =>
                trace.stdout
                    .filter((d) => d.afterEvent <= i)
                    .map((d) => d.text)
                    .join("");
            const prevPrinted = (i: number) =>
                trace.stdout
                    .filter((d) => d.afterEvent <= i - 1)
                    .map((d) => d.text)
                    .join("");
            sections.push({
                id: "tutor",
                title: "Tutor (step-through walkthrough)",
                note: `${trace.events.length} narrated steps${trace.capped ? ` (capped at ${trace.totalEvents})` : ""}`,
                blocks: [
                    {
                        // "export the figure": the memory-model diagram
                        // at the FINAL step (the end state of the run), in both
                        // palettes — the dark one feeds the .html export and
                        // the PNG raster, the light one the print/PDF sheet
                        // and the Markdown.
                        kind: "svg",
                        title: "Memory model (final state)",
                        svgDark: traceStepDiagramSvg(trace.events, trace.events.length - 1, {dark: true}),
                        svgLight: traceStepDiagramSvg(trace.events, trace.events.length - 1, {dark: false}),
                    },
                    {
                        kind: "table",
                        headers: ["Step", "Line", "Source", "What happens", "Variables"],
                        rows: trace.events.slice(0, 2000).map((e, i) => [
                            String(i + 1),
                            String(e.line),
                            clampText(e.line >= 1 ? srcLines[e.line - 1] ?? "" : "", 60),
                            narrate(e, i > 0 ? trace.events[i - 1] : undefined, e.line >= 1 ? srcLines[e.line - 1] : undefined, stdoutAt(i).slice(prevPrinted(i).length)),
                            clampText(
                                Object.entries(e.locals)
                                    .filter(([k]) => !(k.length > 4 && k.startsWith("__") && k.endsWith("__")))
                                    .map(([k, v]) => `${k}=${clampText(v, 30)}`)
                                    .join(", "),
                                120
                            ),
                        ]),
                    },
                    {
                        kind: "text",
                        title: "Terminal output (recorded run)",
                        text: trace.stdout.map((d) => d.text).join(""),
                    },
                ],
            });
            included.push("tutor");
        } else {
            empty.push("tutor");
        }
    }

    /* Profile — every finished run of this session, newest first. */
    if (enabled("profile")) {
        const runs = (input.profileRuns ?? []).filter((r) => r.phase === "done" && r.result?.ok);
        if (runs.length === 0) {
            empty.push("profile");
        } else {
            const blocks: FullExportBlock[] = [];
            for (const run of runs.slice(0, 10)) {
                const result = run.result!;
                blocks.push({
                    kind: "text",
                    title: `${run.fileName} — ${run.mode === "both" ? "timing + memory" : run.mode} — total ${fmtUs(result.totalUs ?? 0)} — ${new Date(run.startedAt).toLocaleString()}`,
                    text: "",
                });
                const slowest = result.slowest ?? [];
                if (slowest.length > 0) {
                    blocks.push({
                        kind: "table",
                        headers: ["Line", "Time", "Source"],
                        rows: slowest.slice(0, 25).map((s) => [
                            String(s.line),
                            fmtUs(s.us),
                            clampText(s.text, 80),
                        ]),
                    });
                }
                const memory = (result.memory ?? []).filter((m) => m.bytes > 0);
                if (memory.length > 0) {
                    blocks.push({
                        kind: "table",
                        headers: ["Function", "Bytes", "Allocs"],
                        rows: memory.slice(0, 15).map((m) => [m.func, fmtBytes(m.bytes), String(m.count)]),
                    });
                }
            }
            sections.push({
                id: "profile",
                title: "Line & Memory Profile runs",
                note: `${runs.length} run${runs.length === 1 ? "" : "s"} this session`,
                blocks,
            });
            included.push("profile");
        }
    }

    const doc: FullExportDoc = {
        fileName: input.fileName ?? "",
        folderName: input.folderName ?? "",
        exportedAt: new Date().toISOString(),
        sections,
    };
    return {doc, included, disabled, empty};
}

/* ── network surfaces (allSettled-safe) ──────────────────────────── */

interface TodoFetch {
    rows: string[][];
    error?: string;
}

/** GET /api/todos — the TODOs tab's scan. */
async function fetchTodosSafe(): Promise<TodoFetch> {
    try {
        const res = await fetch("/api/todos");
        const data = (await res.json().catch(() => null)) as {
            todos?: Array<{ folderName?: string; file?: string; line?: number; tag?: string; text?: string }>;
            error?: string;
        } | null;
        if (!res.ok || !data) return {rows: [], error: `TODO scan failed (HTTP ${res.status}).`};
        if (data.error) return {rows: [], error: data.error};
        return {
            rows: (data.todos ?? []).map((t) => [
                t.folderName ?? "",
                t.file ?? "",
                String(t.line ?? ""),
                t.tag ?? "",
                clampText(t.text ?? "", 120),
            ]),
        };
    } catch (err) {
        return {rows: [], error: `TODO scan failed: ${(err as Error).message}`};
    }
}

interface TasksFetch {
    rows: string[][];
    error?: string;
}

/** GET /api/tasks?folder= — the Tasks tab's scan. */
async function fetchTasksSafe(folderSlug: string): Promise<TasksFetch> {
    try {
        const res = await fetch(`/api/tasks?folder=${encodeURIComponent(folderSlug)}`);
        const data = (await res.json().catch(() => null)) as {
            tasks?: Array<{ name: string; source: string; command: string }>;
            error?: string;
        } | null;
        if (!res.ok || !data) return {rows: [], error: `Task scan failed (HTTP ${res.status}).`};
        if (data.error) return {rows: [], error: data.error};
        return {
            rows: (data.tasks ?? []).map((t) => [t.name, t.source, clampText(t.command, 120)]),
        };
    } catch (err) {
        return {rows: [], error: `Task scan failed: ${(err as Error).message}`};
    }
}

interface VariablesFetch {
    rows: string[][];
    error?: string;
}

/** POST /api/console inspect — the Variables tab's namespace refresh. */
async function fetchVariablesSafe(session: string): Promise<VariablesFetch> {
    try {
        const res = await fetch("/api/console", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({action: "inspect", session, deep: 0}),
        });
        const data = (await res.json().catch(() => null)) as {
            ok?: boolean;
            vars?: ExportVariableEntry[];
            error?: string;
        } | null;
        if (!res.ok || !data) return {rows: [], error: `Kernel namespace unreadable (HTTP ${res.status}).`};
        if (!data.ok || data.error) return {rows: [], error: data.error ?? "Kernel namespace unreadable."};
        return {
            rows: (data.vars ?? [])
                .filter((v) => !(v.name.length > 4 && v.name.startsWith("__") && v.name.endsWith("__")))
                .map((v) => [v.name, clampText(v.shape ? `${v.type} ${v.shape}` : v.type, 60), clampText(v.preview, 120)]),
        };
    } catch (err) {
        return {rows: [], error: `Kernel namespace unreadable: ${(err as Error).message}`};
    }
}

interface AsyncFetch {
    rows: string[][];
    error?: string;
}

/** POST /api/console tasks — the Async tab's task tree (flattened). */
async function fetchAsyncTasksSafe(session: string): Promise<AsyncFetch> {
    try {
        const res = await fetch("/api/console", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({action: "tasks", session}),
        });
        const data = (await res.json().catch(() => null)) as {
            ok?: boolean;
            tasks?: ExportAsyncTask[];
            error?: string;
        } | null;
        if (!res.ok || !data) return {rows: [], error: `Async task scan failed (HTTP ${res.status}).`};
        if (!data.ok || data.error) return {rows: [], error: data.error ?? "Async task scan failed."};
        return {
            rows: (data.tasks ?? []).map((t) => [
                clampText(t.name || t.id, 80),
                t.state,
                t.awaiting ?? "—",
            ]),
        };
    } catch (err) {
        return {rows: [], error: `Async task scan failed: ${(err as Error).message}`};
    }
}

/* ── renderers ───────────────────────────────────────────────────── */

/** The extra sections as MARKDOWN — appended to the .md route's report
 *  (the base already carries source + output + figures). */
export function buildFullExportMarkdownExtra(doc: FullExportDoc): string {
    if (doc.sections.length === 0) return "";
    const out: string[] = [];
    for (const section of doc.sections) {
        out.push(`## ${section.title}`);
        if (section.note) out.push(`*${section.note}*`);
        out.push("");
        for (const block of section.blocks) {
            if (block.kind === "text") {
                if (block.title) out.push(`### ${block.title}`, "");
                if (block.error) {
                    out.push(`> ${block.text.replace(/\r?\n/g, " ")}`, "");
                } else if (block.text.trim()) {
                    out.push("```text", block.text.replace(/\n$/, ""), "```", "");
                }
            } else if (block.kind === "svg") {
                // The figure — inlined as raw SVG (light palette; renders
                // in the desktop editor / Typora / GitHub's sanitized HTML).
                if (block.title) out.push(`### ${block.title}`, "");
                out.push(`<p align="center">${block.svgLight}</p>`, "");
            } else {
                out.push(`| ${block.headers.map(mdCell).join(" | ")} |`);
                out.push(`| ${block.headers.map(() => "---").join(" | ")} |`);
                for (const row of block.rows) {
                    out.push(`| ${row.map((c) => mdCell(c || "—")).join(" | ")} |`);
                }
                out.push("");
            }
        }
    }
    return out.join("\n");
}

/** Scoped CSS for the injected HTML fragment — matches the standalone
 *  export's dark theme (bg #0d1117, pre blocks, #58a6ff headers). */
const FULL_EXPORT_HTML_CSS_DARK = `
.fx-section { margin: 0 0 32px 0; }
.fx-section > h2 { color: #58a6ff; font-size: 16px; margin: 0 0 4px 0; padding-bottom: 6px; border-bottom: 1px solid #21262d; }
.fx-note { color: #8b949e; font-size: 12px; margin: 0 0 12px 0; }
.fx-block-title { color: #c9d1d9; font-size: 13px; font-weight: 600; margin: 14px 0 6px 0; }
.fx-section pre { background: #161b22; border: 1px solid #30363d; border-radius: 6px; padding: 16px; overflow-x: auto; margin: 0; white-space: pre; tab-size: 4; }
.fx-error { color: #f85149; font-style: italic; }
.fx-table-wrap { overflow-x: auto; }
.fx-section table { border-collapse: collapse; width: 100%; font-size: 12px; }
.fx-section th { text-align: left; color: #8b949e; font-weight: 600; border-bottom: 1px solid #30363d; padding: 6px 10px 6px 0; white-space: nowrap; }
.fx-section td { border-bottom: 1px solid #21262d; padding: 5px 10px 5px 0; vertical-align: top; }
.fx-section td:first-child, .fx-section th:first-child { white-space: nowrap; }
.fx-empty { color: #8b949e; font-style: italic; }
.fx-figure { margin: 4px 0 14px 0; }
.fx-figure svg { display: block; width: 100%; height: auto; }
`;

/** The PRINT-variant CSS — light, ink-friendly colors for the PDF print
 *  sheet (dark backgrounds waste toner and print muddy); the layout
 *  mirrors the dark variant so both renderers share one body builder. */
const FULL_EXPORT_HTML_CSS_PRINT = `
.fx-section { margin: 0 0 26px 0; }
.fx-section > h2 { color: #1155cc; font-size: 14px; margin: 0 0 4px 0; padding-bottom: 4px; border-bottom: 1px solid #d0d7de; }
.fx-note { color: #57606a; font-size: 11px; margin: 0 0 10px 0; }
.fx-block-title { color: #24292f; font-size: 12px; font-weight: 600; margin: 12px 0 5px 0; }
.fx-section pre { background: #f6f8fa; border: 1px solid #d0d7de; border-radius: 6px; padding: 10px; overflow-x: auto; margin: 0; white-space: pre-wrap; word-break: break-word; tab-size: 4; font-size: 10px; }
.fx-error { color: #cf222e; font-style: italic; }
.fx-table-wrap { overflow-x: auto; }
.fx-section table { border-collapse: collapse; width: 100%; font-size: 10px; }
.fx-section th { text-align: left; color: #57606a; font-weight: 600; border-bottom: 1px solid #afb8c1; padding: 4px 8px 4px 0; white-space: nowrap; }
.fx-section td { border-bottom: 1px solid #d0d7de; padding: 3px 8px 3px 0; vertical-align: top; }
.fx-empty { color: #57606a; font-style: italic; }
.fx-figure { margin: 4px 0 12px 0; }
.fx-figure svg { display: block; width: 100%; height: auto; }
`;

/** The flavor of HTML fragment a surface wants. "dark" matches the
 *  standalone .html export; "print" matches the PDF print sheet. */
export type FullExportHtmlVariant = "dark" | "print";

/** The extra sections as a styled HTML FRAGMENT — injected into the
 *  standalone .html export right before </body> (or the PDF print
 *  sheet with variant "print"). Self-contained: the wrapper carries
 *  its own scoped styles, so the host document's CSS stays untouched. */
export function buildFullExportHtmlExtra(doc: FullExportDoc, variant: FullExportHtmlVariant = "dark"): string {
    if (doc.sections.length === 0) return "";
    const css = variant === "print" ? FULL_EXPORT_HTML_CSS_PRINT : FULL_EXPORT_HTML_CSS_DARK;
    const parts: string[] = [`<style>${css}</style>`];
    for (const section of doc.sections) {
        parts.push(`<section class="fx-section">`);
        parts.push(`<h2>${escapeHtml(section.title)}</h2>`);
        if (section.note) parts.push(`<p class="fx-note">${escapeHtml(section.note)}</p>`);
        for (const block of section.blocks) {
            if (block.kind === "text") {
                if (block.title) parts.push(`<p class="fx-block-title">${escapeHtml(block.title)}</p>`);
                if (block.error) {
                    parts.push(`<p class="fx-error">${escapeHtml(block.text)}</p>`);
                } else if (block.text.trim()) {
                    parts.push(`<pre>${escapeHtml(block.text.replace(/\n$/, ""))}</pre>`);
                }
            } else if (block.kind === "svg") {
                // The figure — variant-appropriate palette (dark for the
                // .html export, light for the print/PDF sheet).
                if (block.title) parts.push(`<p class="fx-block-title">${escapeHtml(block.title)}</p>`);
                parts.push(`<div class="fx-figure">${variant === "print" ? block.svgLight : block.svgDark}</div>`);
            } else {
                parts.push(`<div class="fx-table-wrap"><table>`);
                parts.push(`<thead><tr>${block.headers.map((h) => `<th>${escapeHtml(h)}</th>`).join("")}</tr></thead>`);
                parts.push(`<tbody>`);
                for (const row of block.rows) {
                    parts.push(`<tr>${row.map((c) => `<td>${escapeHtml(c || "—")}</td>`).join("")}</tr>`);
                }
                parts.push(`</tbody></table></div>`);
            }
        }
        parts.push(`</section>`);
    }
    return parts.join("\n");
}

/** The extra sections as PLAIN TEXT — the .txt export. */
export function buildFullExportTextExtra(doc: FullExportDoc): string {
    if (doc.sections.length === 0) return "";
    const out: string[] = [];
    for (const section of doc.sections) {
        const bar = "=".repeat(Math.max(8, section.title.length + 4));
        out.push(bar, `  ${section.title}${section.note ? ` — ${section.note}` : ""}`, bar, "");
        for (const block of section.blocks) {
            if (block.kind === "text") {
                if (block.title) out.push(`--- ${block.title} ---`, "");
                if (block.text.trim()) out.push(block.text.replace(/\n$/, ""), "");
            } else if (block.kind === "svg") {
                out.push(`--- ${block.title ?? "figure"} ---`, "");
                out.push("(vector figure — see the HTML/PDF export)", "");
            } else {
                out.push(...renderAlignedTable(block), "");
            }
        }
    }
    return out.join("\n");
}

/** One table block as aligned monospace rows — shared by the .txt
 *  renderer and the LaTeX / RST renderers (both wrap it in their own
 *  verbatim environments, so a table never needs per-format markup). */
function renderAlignedTable(block: FullExportTableBlock): string[] {
    const widths = block.headers.map((h, c) =>
        Math.min(
            60,
            Math.max(h.length, ...block.rows.map((r) => (r[c] ?? "").length))
        )
    );
    const out: string[] = [];
    out.push(block.headers.map((h, c) => h.padEnd(widths[c]!)).join("  "));
    out.push(widths.map((w) => "-".repeat(w)).join("  "));
    for (const row of block.rows) {
        out.push(row.map((cell, c) => (cell || "—").padEnd(widths[c]!)).join("  "));
    }
    return out;
}

/** The extra sections as a structured OBJECT — embedded in the .json
 *  bundle (kept JSON-safe; text blocks carry their payload verbatim). */
export function fullExportSectionsToJson(
    doc: FullExportDoc
): Array<{ id: string; title: string; note?: string; blocks: FullExportBlock[] }> {
    return doc.sections.map((s) => ({
        id: s.id,
        title: s.title,
        ...(s.note ? {note: s.note} : {}),
        blocks: s.blocks
            .filter((b) => b.kind !== "text" || b.text.trim() || b.error)
            // svg figures stay out of the JSON bundle (megabytes of
            // markup would drown the structured data; the figure ships
            // in the HTML/PDF/MD exports).
            .filter((b) => b.kind !== "svg")
            .map((b) => (b.kind === "text" ? {...b, text: b.text} : b)),
    }));
}

/** One-line human summary for the success toast, e.g.
 *  "HTML exported — +7 tab sections (notes, TODOs, tasks, …)". */
export function describeFullExport(result: FullExportCollectResult): string {
    if (result.doc.sections.length === 0) return "";
    const names = result.doc.sections
        .map((s) => s.title.replace(/ \(.*\)$/, "").toLowerCase())
        .join(", ");
    return `+${result.doc.sections.length} tab sections (${names})`;
}

/* ── LaTeX + RST renderers (the .tex / .rst report additions) ────── */

/** Escape a string for LaTeX body text (mirrors the page's own texEsc). */
function texEscape(text: string): string {
    return text
        .replace(/\\/g, "\\textbackslash{}")
        .replace(/[&$#_%{}]/g, (c) => `\\${c}`)
        .replace(/~/g, "\\textasciitilde{}")
        .replace(/\^/g, "\\textasciicircum{}")
        // Strip the control characters LaTeX chokes on (Bell & friends)
        // after the backslash mapping has run — they cannot occur in a
        // cell that came from JSON anyway.
        .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");
}

/** The extra sections as LaTeX — appended to the .tex export. Text
 *  blocks become lstlisting environments; tables ship as the SAME
 *  aligned monospace rows the .txt renderer builds (wrapped in a
 *  lstlisting), which keeps arbitrary cell content safe without a
 *  fragile per-format tabular. */
export function buildFullExportLatexExtra(doc: FullExportDoc): string {
    if (doc.sections.length === 0) return "";
    const out: string[] = [];
    for (const section of doc.sections) {
        out.push(`\\section*{${texEscape(section.title)}}`);
        if (section.note) out.push(`\\textit{${texEscape(section.note)}}`, "");
        for (const block of section.blocks) {
            if (block.kind === "text") {
                if (block.title) out.push(`\\subsection*{${texEscape(block.title)}}`);
                if (block.error) {
                    out.push(`\\textit{${texEscape(block.text.replace(/\r?\n/g, " "))}}`, "");
                } else if (block.text.trim()) {
                    out.push(
                        "\\begin{lstlisting}[breaklines]",
                        block.text.replace(/\n$/, ""),
                        "\\end{lstlisting}",
                        ""
                    );
                }
            } else if (block.kind === "svg") {
                out.push(`% ${texEscape(block.title ?? "figure")}: vector SVG — see the HTML/PDF export`, "");
            } else {
                out.push(
                    "\\begin{lstlisting}[breaklines]",
                    ...renderAlignedTable(block),
                    "\\end{lstlisting}",
                    ""
                );
            }
        }
    }
    return out.join("\n");
}

/** The extra sections as reStructuredText — appended to the .rst
 *  export. Sections get =-underlines, block titles get --underlines;
 *  text blocks become code-blocks (or a caution:: admonition when the
 *  surface errored) and tables ride the same aligned rows, indented
 *  under the directive. */
export function buildFullExportRstExtra(doc: FullExportDoc): string {
    if (doc.sections.length === 0) return "";
    const underline = (s: string, ch: string) => ch.repeat(Math.max(4, s.length));
    const out: string[] = [];
    for (const section of doc.sections) {
        out.push(section.title, underline(section.title, "="), "");
        if (section.note) out.push(`*${section.note}*`, "");
        for (const block of section.blocks) {
            if (block.kind === "text" && block.title) {
                out.push(block.title, underline(block.title, "-"), "");
            }
            if (block.kind === "text" && block.error) {
                // A failed surface ships as a caution admonition, not a
                // code block — the error reads like prose, not output.
                out.push(".. caution::", "", ...block.text.replace(/\r?\n/g, " ").split("\n").map((l) => `   ${l}`), "");
            } else if (block.kind === "svg") {
                out.push(`**${block.title ?? "Figure"}** — vector SVG; see the HTML/PDF export.`, "");
            } else if (block.kind === "text") {
                if (block.text.trim()) {
                    out.push(".. code-block:: none", "", ...block.text.replace(/\n$/, "").split("\n").map((l) => `   ${l}`), "");
                } else {
                    // Titled but empty — the heading above is the content.
                    out.push("");
                }
            } else {
                out.push(".. code-block:: none", "", ...renderAlignedTable(block).map((l) => `   ${l}`), "");
            }
        }
    }
    return out.join("\n");
}
