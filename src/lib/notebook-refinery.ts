/**
 * The NOTEBOOK ⇄ SCRIPT REFINERY — a one-click converter both ways:
 * Jupyter notebooks become clean SECTIONED scripts (markdown cells
 * carried as module docstrings or the classic commented `# %%`
 * blocks — the caller's choice), and scripts split back into
 * notebooks through the standard `# %%` cell convention. Round-trips
 * are stable: notebook → script → notebook preserves cell contents.
 *
 * Pure functions (unit-tested): used by the import route's docstring
 * mode and the Refinery dialog; no DOM, no fs.
 */

/** One notebook cell, in the Jupyter JSON shape. */
export interface NotebookCell {
    cell_type: "code" | "markdown" | "raw";
    source: string[] | string;
}

/** How markdown cells land in the script. */
export type MarkdownMode = "comments" | "docstring";

/** Normalize a cell's source into a plain string. */
function sourceText(cell: NotebookCell): string {
    return Array.isArray(cell.source) ? cell.source.join("") : cell.source;
}

/** The `# %%` marker flavors the script parser understands. */
const CELL_MARKER = /^\s*#\s*%%\s*(\[?([a-z]+)\]?)?(.*)$/i;

/** One sectioned script cell (the parsed `# %%` unit). */
export interface ScriptCell {
    kind: "code" | "markdown" | "raw";
    /** The marker's trailing text ("[markdown] title"). */
    title: string;
    lines: string[];
}

/** Convert a notebook's cells into a sectioned Python script. Code
 *  cells keep their body after a `# %%` marker; markdown cells become
 *  either the classic commented `# %% [markdown]` blocks or — the
 *  Refinery's signature — Python docstring sections that read as
 *  living documentation of the code that follows. */
export function notebookToScript(
    cells: NotebookCell[],
    opts: {markdownMode?: MarkdownMode} = {}
): string {
    const mode = opts.markdownMode ?? "comments";
    const out: string[] = [];
    for (const cell of cells) {
        const text = sourceText(cell).replace(/\n+$/, "");
        if (cell.cell_type === "code") {
            out.push("# %%");
            if (text.trim().length > 0) out.push(text);
            out.push("");
        } else if (cell.cell_type === "markdown") {
            if (mode === "docstring") {
                // A docstring section: the FIRST heading line becomes the
                // marker title, the body becomes a triple-quoted block.
                const lines = text.split("\n");
                const heading = (lines[0] ?? "").replace(/^#+\s*/, "").trim();
                out.push(`# %% [markdown]${heading ? ` ${heading}` : ""}`);
                const body = lines.slice(heading ? 1 : 0).join("\n").trim();
                if (body.length > 0) {
                    out.push('"""');
                    out.push(body.replace(/"""/g, '\\"\\"\\"'));
                    out.push('"""');
                }
                out.push("");
            } else {
                out.push("# %% [markdown]");
                for (const line of text.split("\n")) {
                    out.push(line.trim().length === 0 ? "#" : `# ${line}`);
                }
                out.push("");
            }
        } else {
            // Raw cells survive as commented blocks (the classic import
            // convention) — there is no docstring story for raw text.
            out.push("# %% [raw]");
            for (const line of text.split("\n")) {
                out.push(line.trim().length === 0 ? "#" : `# ${line}`);
            }
            out.push("");
        }
    }
    return `${out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd()}\n`;
}

/** Parse a script's `# %%` sections back into cells (both directions
 *  of the refinery read THIS parser, so round-trips agree). */
export function scriptToCells(source: string): ScriptCell[] {
    const cells: ScriptCell[] = [];
    let current: ScriptCell | null = null;
    let inDocstring = false;
    for (const line of source.split("\n")) {
        const marker = CELL_MARKER.exec(line);
        if (marker && !inDocstring) {
            if (current) cells.push(current);
            const kind = (marker[2] ?? "").toLowerCase() === "markdown" ? "markdown" : (marker[2] ?? "").toLowerCase() === "raw" ? "raw" : "code";
            current = {kind, title: (marker[3] ?? "").trim(), lines: []};
            continue;
        }
        if (!current) current = {kind: "code", title: "", lines: []};
        // Track triple quotes so a docstring BODY never trips the marker
        // parser (a `# %%` inside a docstring stays docstring text).
        if ((line.match(/"""/g) ?? []).length % 2 === 1) inDocstring = !inDocstring;
        current.lines.push(line);
    }
    if (current) cells.push(current);
    return cells;
}

/** Convert a sectioned script back into notebook cells. Docstring
 *  sections (the Refinery's signature mode) return to markdown cells
 *  with their body restored; commented markdown blocks return to
 *  markdown by stripping the leading "# ". */
export function scriptToNotebook(
    source: string
): Array<{cell_type: "code" | "markdown"; source: string[]; metadata: Record<string, unknown>}> {
    return scriptToCells(source)
        .map((cell) => {
            if (cell.kind === "markdown") {
                // Docstring body?
                const body = cell.lines.join("\n");
                const doc = /^\s*"""\n([\s\S]*?)\n?\s*"""\s*$/m.exec(body);
                const text = doc
                    ? (doc[1] ?? "")
                    : cell.lines
                          .map((l) => l.replace(/^\s*#\s?/, ""))
                          .join("\n")
                          .replace(/\n{3,}/g, "\n\n")
                          .trim();
                return {
                    cell_type: "markdown" as const,
                    source: (cell.title ? `# ${cell.title}\n\n${text}` : text).split("\n"),
                    metadata: {},
                };
            }
            return {
                cell_type: "code" as const,
                source: cell.lines.join("\n").replace(/^\n+|\n+$/g, "").split("\n"),
                metadata: {},
            };
        })
        .filter((cell) => cell.source.join("").trim().length > 0);
}
