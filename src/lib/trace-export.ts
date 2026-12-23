/**
 * trace-export — shared, PURE builders for exporting a recorded
 * /api/time-travel trace from the Step-through tutor and the
 * Time-travel debugger ("export options" round).
 *
 * Three formats per surface, mirroring the Output panel's export
 * family (Markdown report / CSV table / JSON raw):
 *  • Markdown (.md) — a human-readable report: header, summary, the
 *    step table (with the tutor's narration when present), the
 *    watchpoints / time breakpoints (debugger), and the full stdout.
 *  • CSV (.csv) — one row per recorded event (kind, line, function,
 *    source line, narration, locals as JSON) — spreadsheet-friendly.
 *  • JSON (.json) — the full structured document (trace + surface
 *    extras), lossless.
 *
 * Everything here is pure string building plus a tiny DOM download
 * helper (the same Blob + anchor technique the Output panel uses).
 */

/** The (identically-shaped) trace both run-mode components hold. */
export interface TraceLike {
    fileName: string;
    totalEvents: number;
    capped: boolean;
    stdout: Array<{ afterEvent: number; text: string }>;
    events: Array<{
        line: number;
        event: string;
        locals: Record<string, string>;
        func?: string;
    }>;
}

/** One exportable step row (event + derived per-surface text). */
export interface TraceStepRow {
    step: number;
    kind: string;
    line: number;
    func: string;
    source: string;
    narration: string;
    locals: Record<string, string>;
}

/** Build the per-step rows shared by every export format. The optional
 *  narrationOf callback lets the tutor pass its rule-based narrator
 *  (the debugger exports leave narration empty). */
export function buildTraceRows(
    trace: TraceLike,
    srcLines: string[],
    narrationOf?: (i: number) => string
): TraceStepRow[] {
    return trace.events.map((e, i) => ({
        step: i + 1,
        kind: e.event,
        line: e.line,
        func: e.func ?? "",
        source: (e.line >= 1 ? srcLines[e.line - 1] ?? "" : "").trim(),
        narration: narrationOf ? narrationOf(i) : "",
        locals: e.locals,
    }));
}

/** stdout accumulated up to (and including) event i. */
export function stdoutUpToIndex(trace: TraceLike, i: number): string {
    return trace.stdout
        .filter((d) => d.afterEvent <= i)
        .map((d) => d.text)
        .join("");
}

/** CSV field escaping — quotes doubled, newlines flattened. */
function csvCell(value: string): string {
    const flat = value.replace(/\r?\n/g, "\\n");
    return `"${flat.replace(/"/g, '""')}"`;
}

/** The full stdout as one string. */
function fullStdout(trace: TraceLike): string {
    return trace.stdout.map((d) => d.text).join("");
}

/** A compact single-line "a=1, b=2" locals summary (dunder names and
 *  huge values trimmed so table rows stay readable). */
function localsSummary(locals: Record<string, string>, maxLen = 160): string {
    const parts: string[] = [];
    for (const [k, v] of Object.entries(locals)) {
        if (k.length > 4 && k.startsWith("__") && k.endsWith("__")) continue;
        parts.push(`${k}=${v.length > 40 ? `${v.slice(0, 39)}…` : v}`);
    }
    const joined = parts.join(", ");
    return joined.length > maxLen ? `${joined.slice(0, maxLen - 1)}…` : joined;
}

/** The CSV document — one row per event. */
export function buildTraceCsv(rows: TraceStepRow[]): string {
    const header = ["step", "kind", "line", "function", "source", "narration", "locals"].map(csvCell).join(",");
    const body = rows.map((r) =>
        [
            String(r.step),
            r.kind,
            String(r.line),
            r.func,
            r.source,
            r.narration,
            JSON.stringify(r.locals),
        ]
            .map(csvCell)
            .join(",")
    );
    return [header, ...body].join("\n");
}

/** The Markdown report header both surfaces share. */
function markdownHeader(title: string, fileName: string, trace: TraceLike): string[] {
    const lines: string[] = [];
    lines.push(`# Praxam ${title} — ${fileName}`);
    lines.push("");
    lines.push(`- Recorded: ${new Date().toLocaleString()}`);
    lines.push(`- File: ${fileName}`);
    lines.push(`- Events: ${trace.events.length}${trace.capped ? ` (capped at ${trace.totalEvents})` : ""}`);
    lines.push("");
    return lines;
}

/** The tutor's Markdown report — the step table WITH narration.
 *  "export the figure": when a diagram SVG is supplied it is
 *  inlined at the top (raw SVG inside Markdown renders in the desktop editor,
 *  Typora, GitHub's HTML-sanitized pipeline and most local viewers;
 *  the light palette keeps it legible on white surfaces). */
export function buildTutorMarkdown(
    fileName: string,
    trace: TraceLike,
    rows: TraceStepRow[],
    opts?: { currentStep?: number; diagramSvg?: string }
): string {
    const lines = markdownHeader("Step-through tutor", fileName, trace);
    if (opts?.diagramSvg) {
        const stepNo = opts.currentStep !== undefined ? opts.currentStep + 1 : trace.events.length;
        lines.push(`## Memory model (step ${stepNo})`);
        lines.push("");
        lines.push(`<p align="center">${opts.diagramSvg}</p>`);
        lines.push("");
    }
    lines.push("## Step-by-step walkthrough");
    lines.push("");
    lines.push("| Step | Kind | Line | Source | What happens | Variables |");
    lines.push("|---:|---|---:|---|---|---|");
    for (const r of rows) {
        lines.push(`| ${r.step} | ${r.kind} | ${r.line} | ${r.source || "—"} | ${r.narration || "—"} | ${localsSummary(r.locals) || "—"} |`);
    }
    lines.push("");
    lines.push("## Terminal output (full run)");
    lines.push("");
    lines.push("```text");
    lines.push(fullStdout(trace));
    lines.push("```");
    return lines.join("\n");
}

/** The debugger's Markdown report — events plus watchpoints, time
 *  breakpoints and the scrubbed position. */
export function buildDebuggerMarkdown(
    fileName: string,
    trace: TraceLike,
    rows: TraceStepRow[],
    watches: Array<{ name: string; changes: number }>,
    markers: number[],
    currentIndex: number
): string {
    const lines = markdownHeader("Time-travel debugger", fileName, trace);
    lines.push(`- Current position: event ${currentIndex + 1} of ${trace.events.length}`);
    lines.push(
        `- Time breakpoints: ${markers.length === 0 ? "none" : markers.map((m) => m + 1).join(", ")}`
    );
    lines.push(
        `- Watchpoints: ${
            watches.length === 0
                ? "none"
                : watches.map((w) => `${w.name} (${w.changes} change${w.changes === 1 ? "" : "s"})`).join(", ")
        }`
    );
    lines.push("");
    lines.push("## Event log");
    lines.push("");
    lines.push("| Event | Kind | Line | Function | Source | Variables |");
    lines.push("|---:|---|---:|---|---|---|");
    for (const r of rows) {
        lines.push(`| ${r.step} | ${r.kind} | ${r.line} | ${r.func || "—"} | ${r.source || "—"} | ${localsSummary(r.locals) || "—"} |`);
    }
    lines.push("");
    lines.push("## Terminal output (full run)");
    lines.push("");
    lines.push("```text");
    lines.push(fullStdout(trace));
    lines.push("```");
    return lines.join("\n");
}

/** The lossless JSON document (trace + surface extras). */
export function buildTraceJson(
    surface: "tutor" | "debugger",
    fileName: string,
    trace: TraceLike,
    rows: TraceStepRow[],
    extras?: { watches?: string[]; markers?: number[]; currentIndex?: number }
): string {
    return JSON.stringify(
        {
            surface,
            exportedAt: new Date().toISOString(),
            fileName,
            totalEvents: trace.totalEvents,
            capped: trace.capped,
            events: rows.map((r) => ({
                step: r.step,
                kind: r.kind,
                line: r.line,
                func: r.func || undefined,
                source: r.source || undefined,
                narration: r.narration || undefined,
                locals: r.locals,
            })),
            stdout: trace.stdout,
            ...(extras?.watches !== undefined ? {watches: extras.watches} : {}),
            ...(extras?.markers !== undefined ? {timeBreakpoints: extras.markers} : {}),
            ...(extras?.currentIndex !== undefined ? {currentIndex: extras.currentIndex} : {}),
        },
        null,
        2
    );
}

/** Turn a display file name into a safe export base name. */
export function exportBaseName(fileName: string): string {
    const base = fileName.replace(/\.[A-Za-z0-9]+$/, "").trim();
    const safe = (base || "run").replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+|-+$/g, "");
    return safe || "run";
}

/** Client-side download — the same Blob + anchor technique the Output
 *  panel uses (no server round-trip, works in the desktop shell). */
export function downloadTextFile(content: string, filename: string, mime: string): void {
    const blob = new Blob([content], {type: `${mime};charset=utf-8`});
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** Client-side BINARY download (PNG / PDF blobs — image + PDF
 *  export round). Same Blob + anchor technique as the text helper. */
export function downloadBlobFile(blob: Blob, filename: string): void {
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/* ════════════════════════════════════════════════════════════════════
 * styled HTML, PNG image and PDF exports for the
 * Step-through tutor, the Time-travel debugger and the Line & Memory
 * Profile panel ("Tutor tab can export as HTML (good view)? image?
 * and PDF?"). All three builders are PURE (string / async blob
 * factories) so they unit-test without a DOM (renderHtmlToPngBlob and
 * buildPdfReport need the browser and are exercised by e2e).
 * ════════════════════════════════════════════════════════════════════ */

/** HTML-escape for the standalone documents. */
function esc(text: string): string {
    return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

/** The shared dark stylesheet for the standalone HTML exports — the
 *  "good view": app-like dark surface, code font, step cards, badges. */
const STANDALONE_HTML_CSS = `
:root { color-scheme: dark; }
* { box-sizing: border-box; }
body {
  background: #0d1117; color: #c9d1d9; margin: 0; padding: 28px 32px 48px;
  font: 13px/1.6 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
header { border-bottom: 1px solid #30363d; padding-bottom: 14px; margin-bottom: 22px; }
header h1 { margin: 0 0 6px; font-size: 19px; color: #f0f6fc; display: flex; align-items: center; gap: 8px; }
header .meta { color: #8b949e; font-size: 11.5px; }
.badge { display: inline-block; border: 1px solid #30363d; border-radius: 999px; padding: 1px 9px; font-size: 10.5px; color: #8b949e; margin-left: 8px; }
.badge.amber { border-color: rgba(187,128,9,.45); background: rgba(187,128,9,.12); color: #e3b341; }
.badge.green { border-color: rgba(63,185,80,.4); background: rgba(63,185,80,.1); color: #3fb950; }
section { margin-bottom: 26px; }
h2 { color: #58a6ff; font-size: 14.5px; margin: 0 0 10px; padding-bottom: 5px; border-bottom: 1px solid #21262d; }
table { border-collapse: collapse; width: 100%; font-size: 11.5px; }
th { text-align: left; color: #8b949e; font-weight: 600; border-bottom: 1px solid #30363d; padding: 5px 10px 5px 0; white-space: nowrap; }
td { border-bottom: 1px solid #21262d; padding: 4px 10px 4px 0; vertical-align: top; }
td.num, th.num { text-align: right; }
tr:hover td { background: rgba(177,186,196,.04); }
code.k { color: #ff7b72; }
pre { background: #161b22; border: 1px solid #30363d; border-radius: 8px; padding: 14px 16px; overflow-x: auto; margin: 0; white-space: pre; tab-size: 4; font-size: 12px; }
.src { color: #8b949e; }
.nar { color: #c9d1d9; }
.vars { color: #8b949e; font-size: 10.5px; }
.k-call { color: #d2a8ff; }
.k-return { color: #79c0ff; }
.k-line { color: #7ee787; }
.k-exception { color: #f85149; font-weight: 600; }
.empty { color: #8b949e; font-style: italic; }
.figure { margin: 6px 0 18px 0; }
.figure svg { display: block; width: 100%; height: auto; }
.figure-details { border: 1px solid #21262d; border-radius: 8px; margin: 8px 0; padding: 0; }
.figure-details > summary { cursor: pointer; padding: 8px 12px; color: #8b949e; font-size: 11.5px; user-select: none; }
.figure-details[open] > summary { color: #c9d1d9; border-bottom: 1px solid #21262d; }
.figure-details > .figure { padding: 10px 12px; margin: 0; }
footer { margin-top: 34px; color: #484f58; font-size: 10.5px; border-top: 1px solid #21262d; padding-top: 10px; }
`;

/** The standalone document skeleton both HTML builders share. */
function standaloneHtmlShell(title: string, body: string): string {
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${esc(title)}</title>
<style>${STANDALONE_HTML_CSS}</style>
</head>
<body>
${body}
<footer>Exported from Praxam — self-contained document, opens offline in any browser.</footer>
</body>
</html>`;
}

/** The tutor's STANDALONE HTML export — the "good view": header with
 *  event/capped badges, the narrated step table (kind-colored), the
 *  current locals table and the full terminal output.
 *
 *  "export the figure": the memory-model DIAGRAM ships too —
 *  `opts.diagrams` (parallel to the step rows) renders a collapsible
 *  per-step figure section, and the CURRENT step's figure (or the
 *  first diagram) is pinned open at the top so the PNG raster of this
 *  document always carries a visible figure (collapsed <details>
 *  content does not paint). */
export function buildTutorHtml(
    fileName: string,
    trace: TraceLike,
    rows: TraceStepRow[],
    opts?: { diagrams?: string[]; currentStep?: number }
): string {
    const header =
        `<header>` +
        `<h1>Step-through tutor<span class="badge green">${trace.events.length} events</span>` +
        (trace.capped ? `<span class="badge amber">capped at ${trace.totalEvents} events</span>` : "") +
        `</h1>` +
        `<div class="meta">File: <strong>${esc(fileName)}</strong> · Recorded ${esc(new Date().toLocaleString())}</div>` +
        `</header>`;
    const stepRows = rows
        .map((r) => {
            const kindClass =
                r.kind === "call" ? "k-call" : r.kind === "return" ? "k-return" : r.kind === "exception" ? "k-exception" : "k-line";
            return (
                `<tr>` +
                `<td class="num">${r.step}</td>` +
                `<td><span class="${kindClass}">${esc(r.kind)}</span></td>` +
                `<td class="num">${r.line}</td>` +
                `<td class="src">${esc(r.source || "—")}</td>` +
                `<td class="nar">${esc(r.narration || "—")}</td>` +
                `<td class="vars">${esc(localsSummary(r.locals) || "—")}</td>` +
                `</tr>`
            );
        })
        .join("\n");
    // The pinned top figure — the diagram at the export position.
    const diagrams = opts?.diagrams ?? [];
    const currentIdx = opts?.currentStep !== undefined ? Math.max(0, Math.min(opts.currentStep, diagrams.length - 1)) : 0;
    const topFigure = diagrams[currentIdx];
    const topFigureSection = topFigure
        ? `<section>` +
          `<h2>Memory model (at step ${currentIdx + 1} of ${trace.events.length})</h2>` +
          `<div class="figure">${topFigure}</div>` +
          `</section>`
        : "";
    // The full per-step figure gallery — collapsed by default so a
    // 200-step trace stays navigable; the current step pre-opened.
    const gallery = diagrams.length > 1
        ? `<section>` +
          `<h2>Memory model by step</h2>` +
          diagrams
              .map((svg, i) => {
                  const row = rows[i];
                  const caption = row
                      ? `Step ${row.step} · ${esc(row.kind)} · line ${row.line}${row.source ? ` — ${esc(row.source)}` : ""}`
                      : `Step ${i + 1}`;
                  return (
                      `<details class="figure-details"${i === currentIdx ? ` open` : ""}>` +
                      `<summary>${caption}</summary>` +
                      `<div class="figure">${svg}</div>` +
                      `</details>`
                  );
              })
              .join("\n") +
          `</section>`
        : "";
    const body =
        header +
        topFigureSection +
        `<section>` +
        `<h2>Step-by-step walkthrough</h2>` +
        `<table><thead><tr><th class="num">Step</th><th>Kind</th><th class="num">Line</th><th>Source</th><th>What happens</th><th>Variables</th></tr></thead>` +
        `<tbody>${stepRows}</tbody></table>` +
        `</section>` +
        gallery +
        `<section>` +
        `<h2>Terminal output (full run)</h2>` +
        (fullStdout(trace).trim() ? `<pre>${esc(fullStdout(trace))}</pre>` : `<p class="empty">(no output)</p>`) +
        `</section>`;
    return standaloneHtmlShell(`Step-through tutor — ${fileName}`, body);
}

/** The debugger's STANDALONE HTML export — header with watchpoints /
 *  time breakpoints, the colored event log and the full stdout. */
export function buildDebuggerHtml(
    fileName: string,
    trace: TraceLike,
    rows: TraceStepRow[],
    watches: Array<{ name: string; changes: number }>,
    markers: number[],
    currentIndex: number
): string {
    const header =
        `<header>` +
        `<h1>Time-travel debugger<span class="badge green">${trace.events.length} events</span>` +
        (trace.capped ? `<span class="badge amber">capped at ${trace.totalEvents} events</span>` : "") +
        `</h1>` +
        `<div class="meta">File: <strong>${esc(fileName)}</strong> · Recorded ${esc(new Date().toLocaleString())} · ` +
        `Scrubbed to event ${currentIndex + 1} of ${trace.events.length}</div>` +
        `<div class="meta">Watchpoints: ${watches.length === 0 ? "none" : esc(watches.map((w) => `${w.name} (${w.changes})`).join(", "))} · ` +
        `Time breakpoints: ${markers.length === 0 ? "none" : markers.map((m) => m + 1).join(", ")}</div>` +
        `</header>`;
    const eventRows = rows
        .map(
            (r) => {
                const kindClass =
                    r.kind === "call" ? "k-call" : r.kind === "return" ? "k-return" : r.kind === "exception" ? "k-exception" : "k-line";
                return (
                    `<tr>` +
                    `<td class="num">${r.step}</td>` +
                    `<td><span class="${kindClass}">${esc(r.kind)}</span></td>` +
                    `<td class="num">${r.line}</td>` +
                    `<td>${esc(r.func || "—")}</td>` +
                    `<td class="src">${esc(r.source || "—")}</td>` +
                    `<td class="vars">${esc(localsSummary(r.locals) || "—")}</td>` +
                    `</tr>`
                );
            }
        )
        .join("\n");
    const body =
        header +
        `<section>` +
        `<h2>Event log</h2>` +
        `<table><thead><tr><th class="num">Event</th><th>Kind</th><th class="num">Line</th><th>Function</th><th>Source</th><th>Variables</th></tr></thead>` +
        `<tbody>${eventRows}</tbody></table>` +
        `</section>` +
        `<section>` +
        `<h2>Terminal output (full run)</h2>` +
        (fullStdout(trace).trim() ? `<pre>${esc(fullStdout(trace))}</pre>` : `<p class="empty">(no output)</p>`) +
        `</section>`;
    return standaloneHtmlShell(`Time-travel debugger — ${fileName}`, body);
}

/* ── PNG image export (SVG foreignObject → canvas) ────────────────── */

/** Render a self-contained HTML document to a PNG blob.
 *
 *  Technique: the XHTML body is embedded in an SVG <foreignObject>,
 *  rasterized through an <img> + <canvas>. This is the standard
 *  dependency-free "HTML to image" path in Chromium (the desktop
 *  shell) — no html2canvas, no network. Constraints honored:
 *   • the HTML must be WELL-FORMED XHTML (the builders above are:
 *     every tag closed, attributes quoted, entities escaped);
 *   • no external resources (the stylesheet is inlined above);
 *   • the height is capped at 20 000 px (Chromium's practical canvas
 *     ceiling) with a visible truncation note.
 */
export async function renderHtmlToPngBlob(html: string, width = 1080): Promise<Blob> {
    // Extract the <body> … </body> content and inline the <style> the
    // shell carries, so the SVG subtree is fully self-styled.
    const bodyMatch = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html);
    const styleMatch = /<style>([\s\S]*?)<\/style>/i.exec(html);
    const bodyHtml = bodyMatch ? bodyMatch[1]! : html;
    const css = styleMatch ? styleMatch[1]! : "";
    const xhtml =
        `<div xmlns="http://www.w3.org/1999/xhtml" style="width:${width}px;background:#0d1117;color:#c9d1d9;padding:28px 32px;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;">` +
        `<style>${css}</style>` +
        bodyHtml +
        `</div>`;

    // Probe the natural height with an offscreen iframe-less trick: a
    // temporary SVG at a tall height, measured via an Image.
    const svgFor = (h: number) =>
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${h}">` +
        `<foreignObject x="0" y="0" width="${width}" height="${h}">${xhtml}</foreignObject>` +
        `</svg>`;
    const svgDataUrl = (svg: string) =>
        `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

    // Measure the natural height FIRST (a hidden off-screen mount of
    // the same XHTML at the same width), then rasterize once at that
    // height. If the SVG is malformed the loadImage below throws.
    const measured = await measureForeignObjectHeight(xhtml, width, 2000);
    const MAX_PNG_HEIGHT = 20000;
    const height = Math.min(MAX_PNG_HEIGHT, Math.max(480, Math.ceil(measured)));

    const finalImage = await loadImage(svgDataUrl(svgFor(height)));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable.");
    ctx.fillStyle = "#0d1117";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(finalImage, 0, 0);
    if (measured > MAX_PNG_HEIGHT) {
        ctx.fillStyle = "#e3b341";
        ctx.font = "12px ui-monospace, Menlo, monospace";
        ctx.fillText(`… output truncated at ${MAX_PNG_HEIGHT} px (the full content is in the HTML export)`, 32, height - 14);
    }
    return await new Promise<Blob>((resolve, reject) => {
        canvas.toBlob((blob) => {
            if (blob) resolve(blob);
            else reject(new Error("PNG encoding failed."));
        }, "image/png");
    });
}

/** loadImage — decode a data-URL image, promise-wrapped. */
function loadImage(src: string): Promise<HTMLImageElement> {
    return new Promise((resolve, reject) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => reject(new Error("SVG rasterization failed."));
        img.src = src;
    });
}

/** Rasterize a standalone SVG string to a PNG data URL ("export
 *  the figure"): decode the SVG at its intrinsic size × scale, draw it
 *  on a canvas, encode as PNG. Used by the tutor PDF path (pdf-lib
 *  embeds PNGs, not SVGs). The SVG MUST carry explicit width/height
 *  attributes — diagramToSvg always does. */
export async function svgToPngDataUrl(svg: string, scale = 1.5): Promise<string> {
    const url = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    const img = await loadImage(url);
    const width = Math.max(1, Math.round(img.naturalWidth || img.width));
    const height = Math.max(1, Math.round(img.naturalHeight || img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("Canvas 2D context unavailable.");
    ctx.scale(scale, scale);
    ctx.drawImage(img, 0, 0, width, height);
    return canvas.toDataURL("image/png");
}

/** Measure the natural height of the XHTML block by mounting it in a
 *  hidden off-screen container with the same width. */
function measureForeignObjectHeight(xhtml: string, width: number, fallback: number): Promise<number> {
    return new Promise((resolve) => {
        try {
            const host = document.createElement("div");
            host.style.cssText = `position:fixed;left:-10000px;top:0;width:${width}px;visibility:hidden;pointer-events:none;`;
            host.innerHTML = xhtml;
            document.body.appendChild(host);
            // Two rAFs: one to lay out, one to settle fonts/tables.
            requestAnimationFrame(() => {
                requestAnimationFrame(() => {
                    const h = host.scrollHeight || fallback;
                    host.remove();
                    resolve(h + 4);
                });
            });
        } catch {
            resolve(fallback);
        }
    });
}

/* ── PDF export (pdf-lib, dependency already in the app) ──────────── */

/** Replace characters pdf-lib's WinAnsi standard fonts cannot encode
 *  (arrows, smart punctuation, ellipsis, micro sign …) with safe
 *  equivalents; anything else non-Latin-1 is dropped. */
export function toWinAnsi(text: string): string {
    const map: Record<string, string> = {
        "→": "->", "←": "<-", "↑": "^", "↓": "v",
        "▲": "^", "▼": "v", "✓": "ok", "✗": "x",
        "…": "...", "—": "-", "–": "-", "·": "-",
        "\u2018": "'", "\u2019": "'", "\u201C": '"', "\u201D": '"',
        "µ": "u", "≠": "!=", "≤": "<=", "≥": ">=",
        "\u00A0": " ", "\u200B": "", "\t": "    ",
    };
    let out = "";
    for (const ch of text) {
        if (map[ch] !== undefined) {
            out += map[ch]!;
        } else {
            const code = ch.codePointAt(0) ?? 63;
            out += code >= 32 && code <= 255 ? ch : code === 10 ? ch : "";
        }
    }
    return out;
}

/** One logical chunk of the PDF report. */
export interface PdfReportSection {
    /** Section heading. */
    title: string;
    /** Monospace body paragraphs (pre-wrapped by the caller or
     *  wrapped here against the page width). */
    paragraphs: string[];
    /** Optional tabular block rendered as aligned monospace columns. */
    table?: { headers: string[]; rows: string[][] };
    /** Optional rasterized figure ("export the figure") — a PNG
     *  data URL drawn scaled to the body width, with its caption. */
    image?: { pngDataUrl: string; caption?: string };
}

/** Build a REAL multi-page .pdf from titled sections using pdf-lib
 *  (dynamic import — keeps it out of the main bundle). A4 portrait,
 *  Helvetica for headings, Courier for body, word-wrapped, page
 *  numbers. Returns the bytes as a Blob. */
export async function buildPdfReport(
    docTitle: string,
    subtitle: string,
    sections: PdfReportSection[]
): Promise<Blob> {
    const {PDFDocument: Doc, StandardFonts, rgb} = await import("pdf-lib");
    const pdf = await Doc.create();
    const sans = await pdf.embedFont(StandardFonts.Helvetica);
    const sansBold = await pdf.embedFont(StandardFonts.HelveticaBold);
    const mono = await pdf.embedFont(StandardFonts.Courier);

    const pageW = 595.28;
    const pageH = 841.89;
    const margin = 40;
    const bodyW = pageW - margin * 2;
    let page = pdf.addPage([pageW, pageH]);
    let y = pageH - margin;
    let pageNo = 0;

    /** Start a new page (header rule + page number footer). */
    const newPage = () => {
        drawFooter();
        page = pdf.addPage([pageW, pageH]);
        pageNo += 1;
        y = pageH - margin;
    };
    const drawFooter = () => {
        page.drawText(toWinAnsi(`Praxam export - ${docTitle}`), {
            x: margin, y: margin - 18, size: 7, font: sans,
            color: rgb(0.55, 0.58, 0.62),
        });
        page.drawText(String(pageNo + 1), {
            x: pageW - margin - 12, y: margin - 18, size: 7, font: sans,
            color: rgb(0.55, 0.58, 0.62),
        });
    };
    /** Word-wrap one line of monospace text to the body width. */
    const wrap = (text: string, size: number): string[] => {
        const cleaned = toWinAnsi(text.replace(/\t/g, "    "));
        const maxChars = Math.floor(bodyW / mono.widthOfTextAtSize("0", size));
        const out: string[] = [];
        for (const rawLine of cleaned.split("\n")) {
            let line = rawLine;
            while (line.length > maxChars) {
                let cut = line.lastIndexOf(" ", maxChars);
                if (cut <= 0) cut = maxChars;
                out.push(line.slice(0, cut));
                line = line.slice(cut).replace(/^ +/, "");
            }
            out.push(line);
        }
        return out;
    };
    /** Draw wrapped text, paginating when the page fills. */
    const drawBody = (text: string, size = 8, color = rgb(0.13, 0.15, 0.17)) => {
        for (const line of wrap(text, size)) {
            if (y < margin + 24) newPage();
            page.drawText(line, {x: margin, y, size, font: mono, color});
            y -= size * 1.45;
        }
    };

    // Title block.
    pageNo = 0;
    page.drawText(toWinAnsi(docTitle), {
        x: margin, y, size: 16, font: sansBold, color: rgb(0.05, 0.3, 0.7),
    });
    y -= 20;
    for (const line of wrap(subtitle, 8.5)) {
        page.drawText(line, {x: margin, y, size: 8.5, font: sans, color: rgb(0.4, 0.43, 0.47)});
        y -= 12;
    }
    y -= 8;
    page.drawLine({
        start: {x: margin, y}, end: {x: pageW - margin, y},
        thickness: 0.8, color: rgb(0.8, 0.83, 0.86),
    });
    y -= 18;

    for (const section of sections) {
        if (y < margin + 60) newPage();
        page.drawText(toWinAnsi(section.title), {
            x: margin, y, size: 11, font: sansBold, color: rgb(0.05, 0.3, 0.7),
        });
        y -= 16;
        // The optional rasterized figure ("export the figure"):
        // embedded as a real PNG image, scaled to the body width (and
        // re-scaled down when taller than a page), caption underneath.
        if (section.image) {
            try {
                const png = await pdf.embedPng(section.image.pngDataUrl);
                const maxH = pageH - margin * 2 - 30;
                let w = bodyW;
                let h = (png.height / png.width) * w;
                if (h > maxH) {
                    h = maxH;
                    w = (png.width / png.height) * h;
                }
                if (y < margin + h + 24) newPage();
                const x = margin + (bodyW - w) / 2;
                page.drawImage(png, {x, y: y - h, width: w, height: h});
                y -= h + 12;
                if (section.image.caption) {
                    drawBody(section.image.caption, 7.5, rgb(0.4, 0.43, 0.47));
                }
                y -= 8;
            } catch {
                drawBody("(figure could not be embedded — see the HTML export)", 7.5, rgb(0.75, 0.78, 0.8));
            }
        }
        if (section.table) {
            // Column layout: natural width by longest cell, capped, then
            // rendered as aligned monospace rows.
            const cols = section.table.headers.length;
            const widths: number[] = [];
            for (let c = 0; c < cols; c++) {
                const longest = Math.max(
                    section.table.headers[c]?.length ?? 0,
                    ...section.table.rows.map((r) => (r[c] ?? "").length)
                );
                widths.push(Math.min(34, Math.max(6, longest)));
            }
            const sep = "  ";
            const rowText = (cells: string[]) =>
                cells
                    .map((cell, c) => {
                        const clipped = (cell ?? "").slice(0, widths[c]!);
                        return c === 0 ? clipped.padStart(widths[c]!) : clipped.padEnd(widths[c]!);
                    })
                    .join(sep);
            drawBody(rowText(section.table.headers), 7.5, rgb(0.4, 0.43, 0.47));
            drawBody(widths.map((w) => "-".repeat(w)).join(sep), 7.5, rgb(0.75, 0.78, 0.8));
            for (const row of section.table.rows) {
                drawBody(rowText(row), 7.5);
            }
            y -= 6;
        }
        for (const para of section.paragraphs) {
            drawBody(para);
            y -= 4;
        }
        y -= 8;
    }
    drawFooter();
    const bytes = await pdf.save();
    return new Blob([bytes as unknown as BlobPart], {type: "application/pdf"});
}

/** Build the tutor's PDF report sections (shared shape with the
 *  debugger/profile builders). "export the figure": when a
 *  rasterized diagram PNG is supplied it ships as its own figure
 *  section (the memory model at the export position). */
export function buildTutorPdfSections(
    fileName: string,
    trace: TraceLike,
    rows: TraceStepRow[],
    opts?: { currentStep?: number; diagramPng?: string }
): PdfReportSection[] {
    const stepNo = opts?.currentStep !== undefined ? opts.currentStep + 1 : trace.events.length;
    return [
        {
            title: "Summary",
            paragraphs: [
                `File: ${fileName}`,
                `Events: ${trace.events.length}${trace.capped ? ` (capped at ${trace.totalEvents})` : ""}`,
                `Exported: ${new Date().toLocaleString()}`,
            ],
        },
        ...(opts?.diagramPng
            ? [
                  {
                      title: `Memory model (at step ${stepNo})`,
                      paragraphs: [],
                      image: {
                          pngDataUrl: opts.diagramPng,
                          caption: `The stack/heap diagram at the export position (step ${stepNo} of ${trace.events.length}).`,
                      },
                  } as PdfReportSection,
              ]
            : []),
        {
            title: "Step-by-step walkthrough",
            paragraphs: [],
            table: {
                headers: ["Step", "Kind", "Line", "What happens"],
                rows: rows.map((r) => [
                    String(r.step),
                    r.kind,
                    String(r.line),
                    r.narration || r.source || "-",
                ]),
            },
        },
        {
            title: "Terminal output (full run)",
            paragraphs: [fullStdout(trace) || "(no output)"],
        },
    ];
}

/** Build the debugger's PDF report sections. */
export function buildDebuggerPdfSections(
    fileName: string,
    trace: TraceLike,
    rows: TraceStepRow[],
    watches: Array<{ name: string; changes: number }>,
    markers: number[],
    currentIndex: number
): PdfReportSection[] {
    return [
        {
            title: "Summary",
            paragraphs: [
                `File: ${fileName}`,
                `Events: ${trace.events.length}${trace.capped ? ` (capped at ${trace.totalEvents})` : ""}`,
                `Scrubbed position: event ${currentIndex + 1} of ${trace.events.length}`,
                `Time breakpoints: ${markers.length === 0 ? "none" : markers.map((m) => m + 1).join(", ")}`,
                `Watchpoints: ${watches.length === 0 ? "none" : watches.map((w) => `${w.name} (${w.changes} changes)`).join(", ")}`,
                `Exported: ${new Date().toLocaleString()}`,
            ],
        },
        {
            title: "Event log",
            paragraphs: [],
            table: {
                headers: ["Event", "Kind", "Line", "Function"],
                rows: rows.map((r) => [String(r.step), r.kind, String(r.line), r.func || "-"]),
            },
        },
        {
            title: "Terminal output (full run)",
            paragraphs: [fullStdout(trace) || "(no output)"],
        },
    ];
}
