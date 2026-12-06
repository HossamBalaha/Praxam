/**
 * The ONE-CLICK STATIC PUBLISH engine — the builder behind File ▸
 * Publish Static Gallery…: bundle the current project (or the picked
 * subset of it) into ONE self-contained, syntax-highlighted,
 * read-only gallery page — no server, no git, no account: the .html
 * file IS the publication.
 *
 * Pure functions (unit-tested): the route reads the files, this
 * module composes the page — a cover header, a table of contents,
 * one section per file with line numbers + a compact multi-language
 * highlighter (Python / JS / TS / SQL / shell / Markdown), and every
 * in-folder figure embedded as base64 so the page renders offline,
 * forever.
 */

/** One file of the gallery (text content). */
export interface GalleryFile {
    /** Display name ("HelloPraxam.py"). */
    name: string;
    /** Project-relative path ("Python Projects/HelloPraxam.py"). */
    path: string;
    /** The file's text. */
    text: string;
}

/** One embedded figure (already a data URL). */
export interface GalleryFigure {
    name: string;
    /** The full data: URL ("data:image/png;base64,…"). */
    dataUrl: string;
}

/** HTML-escape a string for safe embedding. */
function escapeHtml(text: string): string {
    return text
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&#39;");
}

/** The keyword sets of the compact highlighter, per language family. */
const KEYWORDS: Record<string, string[]> = {
    python: [
        "def", "class", "return", "import", "from", "as", "if", "elif", "else", "for", "while",
        "try", "except", "finally", "with", "raise", "yield", "lambda", "pass", "assert", "in",
        "is", "not", "and", "or", "None", "True", "False", "async", "await", "global", "del",
    ],
    js: [
        "function", "class", "return", "import", "from", "export", "default", "const", "let",
        "var", "if", "else", "for", "while", "try", "catch", "finally", "throw", "new", "typeof",
        "instanceof", "async", "await", "yield", "null", "undefined", "true", "false", "this",
    ],
    sql: [
        "SELECT", "FROM", "WHERE", "GROUP", "ORDER", "BY", "JOIN", "LEFT", "RIGHT", "INNER",
        "OUTER", "INSERT", "INTO", "VALUES", "UPDATE", "SET", "DELETE", "CREATE", "TABLE",
        "ALTER", "DROP", "AS", "ON", "AND", "OR", "NOT", "NULL", "LIMIT", "HAVING", "DISTINCT",
    ],
    shell: [
        "if", "then", "else", "elif", "fi", "for", "in", "do", "done", "while", "case", "esac",
        "function", "return", "export", "local", "echo", "cd", "set", "exit",
    ],
};

/** Map a file extension to a highlighter family. */
function familyOf(name: string): "python" | "js" | "sql" | "shell" | "plain" {
    const ext = name.includes(".") ? name.split(".").pop()!.toLowerCase() : "";
    if (["py", "pyw"].includes(ext)) return "python";
    if (["js", "jsx", "mjs", "cjs", "ts", "tsx"].includes(ext)) return "js";
    if (["sql"].includes(ext)) return "sql";
    if (["sh", "bash", "zsh"].includes(ext)) return "shell";
    return "plain";
}

/** The comment token per family ("" = plain). */
function commentToken(family: string): string {
    if (family === "python" || family === "shell") return "#";
    if (family === "js") return "//";
    if (family === "sql") return "--";
    return "";
}

/** Highlight ESCAPED text into span-wrapped tokens (the compact
 *  highlighter: comments, strings, keywords, numbers — one alternation
 *  pass keeps each character consumed at most once). */
function highlightEscaped(escaped: string, family: string): string {
    const token = commentToken(family);
    const keywords = KEYWORDS[family] ?? [];
    let out = escaped;
    // 1. Comments (to end of line).
    if (token) {
        const esc = escapeHtml(token);
        out = out.replace(
            new RegExp(`(^|\\n)([ \\t]*${esc.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}[^\\n]*)`, "g"),
            (_m, lead, comment) => `${lead}<span class="tok-com">${comment}</span>`
        );
    }
    // 2. Strings (single line, both quote kinds — already escaped).
    out = out.replace(
        /(&quot;(?:\\.|[^&\n])*?&quot;|&#39;(?:\\.|[^&\n])*?&#39;|`(?:\\.|[^`\\\n])*?`)/g,
        '<span class="tok-str">$1</span>'
    );
    // 3. Keywords (outside existing spans).
    if (keywords.length > 0) {
        const kwRe = new RegExp(`\\b(${keywords.join("|")})\\b`, "g");
        out = out
            .split(/(<span class="tok-[a-z]+">[\s\S]*?<\/span>)/g)
            .map((part) =>
                part.startsWith('<span class="tok-') ? part : part.replace(kwRe, '<span class="tok-kw">$1</span>')
            )
            .join("");
    }
    // 4. Numbers (outside existing spans).
    out = out.replace(/\b(\d+\.?\d*(?:[eE][+-]?\d+)?)\b/g, (m, _g, offset: number, full: string) => {
        const before = full.slice(Math.max(0, offset - 30), offset);
        if (/<span class="tok-[a-z]+"[^>]*>[^<]*$/.test(before)) return m;
        return `<span class="tok-num">${m}</span>`;
    });
    return out;
}

/** Render one file's section (the line-numbered highlighted code). */
function renderFile(file: GalleryFile): string {
    const family = familyOf(file.name);
    const escaped = escapeHtml(file.text);
    const highlighted =
        family === "plain"
            ? escaped
            : highlightEscaped(escaped, family);
    const lines = file.text.split("\n").length;
    const gutter = Array.from({length: lines}, (_, i) => i + 1).join("\n");
    const anchor = `f${escapeHtml(file.path).replace(/[^a-z0-9]+/gi, "-")}`;
    return [
        `<section class="file" id="${anchor}">`,
        `<header><h2>${escapeHtml(file.name)}</h2><span class="path">${escapeHtml(file.path)}</span></header>`,
        `<div class="code"><pre class="gutter">${gutter}</pre><pre class="src">${highlighted}</pre></div>`,
        `</section>`,
    ].join("\n");
}

/** Build the whole self-contained gallery page. */
export function buildGalleryHtml(
    projectName: string,
    files: GalleryFile[],
    figures: GalleryFigure[],
    opts: {generatedAt?: Date} = {}
): string {
    const when = opts.generatedAt ?? new Date();
    const toc = files
        .map((f) => {
            const anchor = `f${escapeHtml(f.path).replace(/[^a-z0-9]+/gi, "-")}`;
            return `<li><a href="#${anchor}">${escapeHtml(f.name)}</a></li>`;
        })
        .join("\n");
    const sections = files.map(renderFile).join("\n");
    const figureCards = figures
        .map(
            (fig) =>
                `<figure><img src="${fig.dataUrl}" alt="${escapeHtml(fig.name)}" loading="lazy"/><figcaption>${escapeHtml(fig.name)}</figcaption></figure>`
        )
        .join("\n");
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8"/>
<meta name="viewport" content="width=device-width, initial-scale=1"/>
<meta name="generator" content="Praxam — static gallery publish"/>
<meta name="robots" content="noindex, nofollow"/>
<title>${escapeHtml(projectName)} — a Praxam static gallery</title>
<style>
:root{color-scheme:light dark}
*{box-sizing:border-box}
body{margin:0;font:14px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;background:#fafaf9;color:#292524}
body.dark{background:#18181b;color:#e4e4e7}
@media(prefers-color-scheme:dark){body{background:#18181b;color:#e4e4e7}}
main{max-width:56rem;margin:0 auto;padding:2rem 1.25rem 4rem}
header.cover{border-bottom:2px solid #10b981;padding-bottom:1rem;margin-bottom:1.5rem}
h1{margin:0 0 .25rem;font-size:1.6rem;letter-spacing:-.01em}
.meta{color:#78716c;font-size:.85rem}
body.dark .meta{color:#a8a29e}
nav.toc{background:#f5f5f4;border:1px solid #e7e5e4;border-radius:.75rem;padding:1rem 1.25rem;margin:1.25rem 0}
body.dark nav.toc{background:#27272a;border-color:#3f3f46}
nav.toc ol{margin:.5rem 0 0;padding-left:1.25rem}
nav.toc a{color:#059669}
section.file{margin:2.25rem 0}
section.file header{display:flex;align-items:baseline;gap:.75rem;flex-wrap:wrap}
section.file h2{margin:0;font-size:1.05rem}
section.file .path{color:#78716c;font-size:.8rem;font-family:ui-monospace,monospace}
body.dark section.file .path{color:#a8a29e}
div.code{display:flex;overflow:auto;border:1px solid #e7e5e4;border-radius:.75rem;background:#fff}
body.dark div.code{border-color:#3f3f46;background:#202023}
pre{margin:0;padding:1rem .5rem;font:12px/1.7 ui-monospace,SFMono-Regular,Menlo,monospace}
pre.gutter{color:#a8a29e;text-align:right;user-select:none;border-right:1px solid #e7e5e4;min-width:2.5rem}
body.dark pre.gutter{border-color:#3f3f46}
pre.src{flex:1;padding-left:1rem}
.tok-kw{color:#0284c7;font-weight:600}.tok-str{color:#d97706}.tok-com{color:#78716c;font-style:italic}.tok-num{color:#7c3aed}
body.dark .tok-kw{color:#38bdf8}body.dark .tok-com{color:#a8a29e}
figure{margin:1.75rem 0;text-align:center}
figure img{max-width:100%;border:1px solid #e7e5e4;border-radius:.75rem}
figcaption{color:#78716c;font-size:.8rem;margin-top:.4rem}
footer{margin-top:3rem;border-top:1px solid #e7e5e4;padding-top:1rem;color:#78716c;font-size:.8rem}
</style>
</head>
<body>
<main>
<header class="cover">
<h1>${escapeHtml(projectName)}</h1>
<p class="meta">A read-only static gallery — published from Praxam. ${files.length} file${files.length === 1 ? "" : "s"}${figures.length > 0 ? `, ${figures.length} figure${figures.length === 1 ? "" : "s"}` : ""} · generated ${escapeHtml(when.toISOString())} · renders offline, forever.</p>
</header>
<nav class="toc" aria-label="The gallery files">
<strong>Files</strong>
<ol>
${toc}
</ol>
</nav>
${figures.length > 0 ? `<h2>Figures</h2>\n${figureCards}` : ""}
${sections}
<footer>Published with Praxam — the browser &amp; desktop polyglot IDE. This page is fully self-contained: no network requests, no tracking, no server.</footer>
</main>
</body>
</html>`;
}
