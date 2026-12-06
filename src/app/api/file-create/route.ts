import {NextResponse} from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import {deslugify, getScriptsRoot, slugify} from "@/lib/scripts";

/**
 * POST /api/file-create
 *
 * Body: { folder: string, fileName: string, content?: string, sub?: string }
 *      | { absoluteDir: string, fileName: string, content?: string }
 *
 * Creates a new file (with optional initial content) inside a folder
 * folder. Used by the "New file…" action in the Explorer sidebar and
 * by the Examples menu (which passes full file bodies). Default
 * content is provided for `.py` files (`# -*- coding: utf-8 -*-\n\n`),
 * and an empty string for everything else.
 *
 * The `absoluteDir` form (the Save As ▸ Browse everywhere… picker)
 * writes the file ANYWHERE on the machine — the picked directory may
 * be outside the current project. When the target turns out to live
 * INSIDE the active project root, the response carries the same
 * folder/slug shape as the classic form (so the caller swaps the draft
 * tab for a real one); otherwise it carries `external: true` and the
 * absolute path (the draft tab stays open — nothing in the project
 * tree changed).
 *
 * Safety:
 *   - folder is deslugged + path-traversal checked.
 *   - fileName must not contain path separators or `..`.
 *   - Hidden (dot) files are rejected — EXCEPT a small allowlist of
 *     standard, side-effect-free config files (.gitignore, …) that the
 *     Examples library creates.
 *   - Refuses to overwrite an existing file (409 Conflict).
 *
 * Response: { ok: true, name, slug, folder }  (in-project form)
 *         | { ok: true, name, absolutePath, external: true }  (external form)
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9 _\-.()]{0,200}\.[A-Za-z0-9]+$/;

/** Dotfiles the route will create (the Examples library ships a
 *  .gitignore preset). Anything else starting with "." is rejected —
 *  no .env, no arbitrary hidden files. */
const DOTFILE_ALLOWLIST = new Set([
    ".gitignore",
    ".gitattributes",
    ".dockerignore",
]);

const DEFAULT_CONTENT: Record<string, string> = {
    ".py": "# -*- coding: utf-8 -*-\n\n",
    ".md": "# \n",
    ".txt": "",
    ".json": "{\n  \n}\n",
    ".yaml": "# YAML\n",
    ".yml": "# YAML\n",
    ".toml": "# TOML\n",
    ".csv": "",
    ".sql": "-- SQL\n",
    ".R": "# R\n",
    ".r": "# R\n",
    ".sh": "#!/usr/bin/env bash\nset -euo pipefail\n\n",
};

export async function POST(request: Request) {
    let body: { folder?: string; fileName?: string; content?: string; sub?: string; absoluteDir?: string };
    try {
        body = await request.json();
    } catch {
        return NextResponse.json({error: "Invalid JSON body."}, {status: 400});
    }
    const {folder, fileName, content, sub, absoluteDir} = body;
    if (!fileName) {
        return NextResponse.json(
            {error: "Body must include 'fileName'."},
            {status: 400}
        );
    }
    const cleanName = path.basename(fileName.trim());
    if (!cleanName) {
        return NextResponse.json({error: "Invalid slugs."}, {status: 400});
    }
    if (
        cleanName.includes("/") || cleanName.includes("\\") || cleanName.includes("..")
    ) {
        return NextResponse.json({error: "Path traversal blocked."}, {status: 400});
    }
    if (cleanName.startsWith(".")) {
        if (!DOTFILE_ALLOWLIST.has(cleanName.toLowerCase())) {
            return NextResponse.json(
                {error: "Hidden files cannot be created."},
                {status: 400}
            );
        }
    } else if (!NAME_RE.test(cleanName)) {
        return NextResponse.json(
            {error: "Invalid filename. Must be 1–200 chars, start with a letter/digit, and end with an extension."},
            {status: 400}
        );
    }

    /* ── The ABSOLUTE-DESTINATION form — the Save As ▸ Browse
     * everywhere… picker. The target may live outside the project
     * (mkdir creates it when missing); when it happens to fall INSIDE
     * the active project root the response degrades to the classic
     * folder/slug shape so the caller can swap the draft tab in. */
    if (absoluteDir !== undefined) {
        const rawDir = absoluteDir.trim();
        if (!rawDir || !path.isAbsolute(path.resolve(rawDir)) || rawDir.includes("\0")) {
            return NextResponse.json({error: "A valid absolute destination directory is required."}, {status: 400});
        }
        const targetDir = path.resolve(rawDir);
        const scriptsRoot = getScriptsRoot();
        const abs = path.join(targetDir, cleanName);
        // Refuse to overwrite.
        try {
            await fs.stat(abs);
            return NextResponse.json(
                {error: `A file named "${cleanName}" already exists in "${targetDir}".`},
                {status: 409}
            );
        } catch { /* good — doesn't exist */
        }
        const ext = path.extname(cleanName).toLowerCase();
        const initial = content ?? DEFAULT_CONTENT[ext] ?? "";
        try {
            await fs.mkdir(targetDir, {recursive: true});
            await fs.writeFile(abs, initial, "utf-8");
        } catch (e) {
            return NextResponse.json(
                {error: `Failed to create file: ${e instanceof Error ? e.message : String(e)}`},
                {status: 500}
            );
        }
        // Inside the ACTIVE project? Answer with the classic shape so
        // the caller swaps the draft tab for a real project file tab.
        const rel = path.relative(scriptsRoot, abs);
        if (rel && !rel.startsWith("..") && !path.isAbsolute(rel)) {
            const segments = rel.split(path.sep);
            const folderName = segments[0];
            const rest = segments.slice(1);
            const relPath = rest.join("/");
            return NextResponse.json({
                ok: true,
                name: cleanName,
                slug: slugify(relPath),
                folder: folderName,
                dir: rest.length > 1 ? rest.slice(0, -1).join("/") : "",
                path: relPath,
                absolutePath: abs,
                external: false,
            });
        }
        return NextResponse.json({
            ok: true,
            name: cleanName,
            absolutePath: abs,
            external: true,
        });
    }

    if (!folder) {
        return NextResponse.json(
            {error: "Body must include 'folder'."},
            {status: 400}
        );
    }
    const folderName = deslugify(folder);
    if (!folderName) {
        return NextResponse.json({error: "Invalid slugs."}, {status: 400});
    }
    if (
        folderName.includes("/") || folderName.includes("\\") || folderName.includes("..")
    ) {
        return NextResponse.json({error: "Path traversal blocked."}, {status: 400});
    }
    // optional `sub` — a relative folder path INSIDE the
    // folder where the file is created ("" / undefined = folder root).
    // Validated like every other nested path: no traversal, no absolute,
    // no hidden/empty segments, depth-capped.
    const cleanSub = (sub ?? "").trim();
    if (cleanSub) {
        if (
            cleanSub.includes("..") || cleanSub.includes("\\") ||
            cleanSub.startsWith("/") || cleanSub.endsWith("/") ||
            cleanSub.split("/").some((seg) => !seg || seg.startsWith(".")) ||
            cleanSub.split("/").length > 4
        ) {
            return NextResponse.json({error: "Invalid sub-folder path."}, {status: 400});
        }
    }
    if (cleanName.startsWith(".")) {
        if (!DOTFILE_ALLOWLIST.has(cleanName.toLowerCase())) {
            return NextResponse.json(
                {error: "Hidden files cannot be created."},
                {status: 400}
            );
        }
    } else if (!NAME_RE.test(cleanName)) {
        return NextResponse.json(
            {error: "Invalid filename. Must be 1–200 chars, start with a letter/digit, and end with an extension."},
            {status: 400}
        );
    }
    const scriptsRoot = getScriptsRoot();
    const folderDir = path.join(scriptsRoot, folderName);
    // target dir honors the `sub` path.
    const targetDir = cleanSub ? path.join(folderDir, cleanSub) : folderDir;
    const abs = path.join(targetDir, cleanName);
    const rel = path.relative(scriptsRoot, abs);
    if (rel.startsWith("..") || path.isAbsolute(rel)) {
        return NextResponse.json({error: "Path traversal blocked."}, {status: 400});
    }
    // Refuse to overwrite.
    try {
        await fs.stat(abs);
        return NextResponse.json(
            {error: `A file named "${cleanName}" already exists in "${folderName}${cleanSub ? "/" + cleanSub : ""}".`},
            {status: 409}
        );
    } catch { /* good — doesn't exist */
    }
    // Ensure folder dir (and any nested parent) exists.
    await fs.mkdir(targetDir, {recursive: true});
    // Determine content: explicit > default-by-extension > empty.
    const ext = path.extname(cleanName).toLowerCase();
    const initial = content ?? DEFAULT_CONTENT[ext] ?? "";
    try {
        await fs.writeFile(abs, initial, "utf-8");
    } catch (e) {
        return NextResponse.json(
            {error: `Failed to create file: ${e instanceof Error ? e.message : String(e)}`},
            {status: 500}
        );
    }
    // the slug encodes the relative PATH so the new
    // nested file resolves everywhere a listed file does.
    const relPath = cleanSub ? `${cleanSub}/${cleanName}` : cleanName;
    return NextResponse.json({
        ok: true,
        name: cleanName,
        slug: slugify(relPath),
        folder: folderName,
        dir: cleanSub,
        path: relPath,
    });
}
