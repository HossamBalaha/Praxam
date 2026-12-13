import {NextResponse} from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import {deslugify, getScriptsRoot, slugify} from "@/lib/scripts";
import {buildGalleryHtml, type GalleryFigure, type GalleryFile} from "@/lib/gallery-html";

/**
 * POST /api/publish/gallery
 *
 * Body: {
 *   folder: <slug>,               // the project folder to publish
 *   files?:  [<file slug>…],       // subset (default: every text/code file)
 * }
 *
 * ONE-CLICK STATIC PUBLISH — bundles the folder (or the picked subset
 * of it) into a single self-contained, syntax-highlighted, read-only
 * gallery page: every text/code file renders as a line-numbered
 * highlighted section, every in-folder image (the captured figures of
 * the project) embeds as base64, and the page needs no server at all.
 *
 * Response: { ok: true, html: string, filename: string }
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The extensions that join the gallery as text (code + docs).
 *  NOTE: no ".svg" here — it used to sit in BOTH this set and
 *  IMAGE_EXTS, and the walk's `if TEXT … else if IMAGE` order let the
 *  text branch win, so SVG figures rendered as raw XML text instead of
 *  embedded images; ".svg" lives ONLY in IMAGE_EXTS so the figure
 *  branch wins. */
const TEXT_EXTS: ReadonlySet<string> = new Set([
    ".py", ".pyw", ".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx", ".sql", ".sh", ".bash",
    ".md", ".markdown", ".txt", ".csv", ".tsv", ".json", ".toml", ".yml", ".yaml", ".ini",
    ".html", ".css", ".scss", ".xml",
]);

/** The extensions that join the gallery as embedded figures. */
const IMAGE_EXTS: ReadonlySet<string> = new Set([".png", ".jpg", ".jpeg", ".gif", ".webp", ".svg"]);

/** The hard caps of one publication (a gallery is a page, not an archive). */
const MAX_TEXT_FILES = 60;
const MAX_FILE_BYTES = 512 * 1024;
const MAX_FIGURES = 40;
const MAX_FIGURE_BYTES = 2 * 1024 * 1024;

/** MIME types for the embedded figures. */
function mimeOf(ext: string): string {
    const map: Record<string, string> = {
        ".png": "image/png",
        ".jpg": "image/jpeg",
        ".jpeg": "image/jpeg",
        ".gif": "image/gif",
        ".webp": "image/webp",
        ".svg": "image/svg+xml",
    };
    return map[ext] ?? "application/octet-stream";
}

export async function POST(request: Request) {
    // Malformed JSON is a client error — answer 400 like the sibling routes.
    let body: {folder?: unknown; files?: unknown};
    try {
        body = (await request.json()) as {folder?: unknown; files?: unknown};
    } catch {
        return NextResponse.json({ok: false, error: "Invalid JSON body."}, {status: 400});
    }
    try {
        if (typeof body.folder !== "string" || body.folder.length === 0) {
            return NextResponse.json({ok: false, error: "Missing folder."}, {status: 400});
        }
        const root = getScriptsRoot();
        const folderName = deslugify(body.folder);
        const folderPath = path.resolve(root, folderName);
        // Proper containment check: a plain startsWith would also accept a
        // SIBLING directory whose name merely shares the root's prefix (e.g.
        // "python_scripts-backup" next to "python_scripts"). path.relative
        // only yields a ".." escape or an absolute path when the candidate
        // folder sits outside the root.
        const relToRoot = path.relative(path.resolve(root), folderPath);
        if (relToRoot.startsWith("..") || path.isAbsolute(relToRoot)) {
            return NextResponse.json({ok: false, error: "Invalid folder."}, {status: 400});
        }
        // Read the folder tree (files of subfolders included — a project
        // is a tree, not a flat list).
        const wanted = Array.isArray(body.files)
            ? new Set(body.files.filter((f): f is string => typeof f === "string"))
            : null;
        const textFiles: GalleryFile[] = [];
        const figureFiles: Array<{rel: string; abs: string}> = [];
        const walk = async (dir: string, rel: string) => {
            const entries = await fs.readdir(dir, {withFileTypes: true}).catch(() => []);
            for (const entry of entries) {
                if (entry.name.startsWith(".")) continue;
                const abs = path.join(dir, entry.name);
                const relPath = rel ? `${rel}/${entry.name}` : entry.name;
                if (entry.isDirectory()) {
                    await walk(abs, relPath);
                    continue;
                }
                const ext = path.extname(entry.name).toLowerCase();
                // The client sends file slugs built from the RELATIVE path
                // (subfolder prefix included — see listFilesAndDataFiles in
                // scripts.ts), so the slug must be derived from relPath, not
                // the bare file name, or nested files never match the filter
                // and the publish dies with "Nothing publishable". This one
                // filter gates BOTH the text and the figure branches.
                const slug = slugify(relPath);
                if (wanted !== null && !wanted.has(slug)) continue;
                if (TEXT_EXTS.has(ext) && textFiles.length < MAX_TEXT_FILES) {
                    const stat = await fs.stat(abs).catch(() => null);
                    if (stat && stat.size <= MAX_FILE_BYTES) {
                        const text = await fs.readFile(abs, "utf8").catch(() => "");
                        if (text.length > 0) {
                            textFiles.push({name: entry.name, path: relPath, text});
                        }
                    }
                } else if (IMAGE_EXTS.has(ext) && figureFiles.length < MAX_FIGURES) {
                    const stat = await fs.stat(abs).catch(() => null);
                    if (stat && stat.size <= MAX_FIGURE_BYTES) {
                        figureFiles.push({rel: relPath, abs});
                    }
                }
            }
        };
        await walk(folderPath, "");
        if (textFiles.length === 0 && figureFiles.length === 0) {
            return NextResponse.json(
                {ok: false, error: "Nothing publishable in that folder — pick a folder with code, docs or figures."},
                {status: 400}
            );
        }
        // Embed the figures as data URLs.
        const figures: GalleryFigure[] = [];
        for (const fig of figureFiles) {
            const bytes = await fs.readFile(fig.abs).catch(() => null);
            if (!bytes) continue;
            const ext = path.extname(fig.rel).toLowerCase();
            figures.push({
                name: fig.rel,
                dataUrl: `data:${mimeOf(ext)};base64,${bytes.toString("base64")}`,
            });
        }
        // Compose the page (the pure builder — unit-tested).
        const projectName = folderName || "The project";
        const html = buildGalleryHtml(projectName, textFiles, figures);
        const safeName = slugify(projectName) || "praxam-gallery";
        return NextResponse.json({
            ok: true,
            html,
            filename: `${safeName}-gallery.html`,
        });
    } catch (err) {
        return NextResponse.json(
            {ok: false, error: (err as Error).message || "The gallery could not be built."},
            {status: 500}
        );
    }
}
