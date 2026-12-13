import {NextResponse} from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import {deslugify, getScriptsRoot, listFolders, sanitizeSubPath} from "@/lib/scripts";

/**
 * GET /api/full-text-search?q=<query>&limit=<N>[&folder=<slug>][&sub=<relative path>]
 *
 * Searches the content of every .py file across every folder for the
 * given query (case-insensitive substring match). Returns up to `limit`
 * (default 50) hits, each with a 2-line context snippet.
 * `sub` scopes the search to files INSIDE that nested
 * subfolder (the subfolder rows' "Search in folder…" action) and the
 * per-file path now resolves through the file's path-encoding slug,
 * so NESTED files are finally searchable at all (the old basename
 * join silently missed every file below the folder root).
 *
 * POST — the LIVE-BUFFER twin: body `{ q, limit?, liveFile, liveContent }`.
 * The Usages button sends the editor's UNSAVED buffer for the file it
 * launched from ("the Usages button ... refers to old line and it
 * requires me to save the code first"); the search uses THAT text for
 * that one file — every other file still comes from disk. Same response
 * shape as GET.
 *
 * Response: {
 *   query,
 *   hits: [{ folder, folderSlug, file, fileSlug, line, snippet }]
 * }
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface Hit {
    folder: string;
    folderSlug: string;
    file: string;
    fileSlug: string;
    line: number;
    snippet: string;
}

/** The shared search loop — reads each file from disk EXCEPT the one
 *  file whose live buffer was supplied (it uses the buffer verbatim). */
async function searchAll(q: string, limit: number, folderScope: string, subScope: string, liveFile: string, liveContent: string): Promise<Hit[]> {
    const folders = await listFolders();
    const hits: Hit[] = [];
    const qLower = q.toLowerCase();

    outer:
        for (const folder of folders) {
            if (folder.isEmpty) continue;
            if (folderScope && folder.slug !== folderScope) continue;
            for (const file of folder.files) {
                // scope to the subfolder when `sub` is set.
                if (subScope) {
                    const dir = file.dir ?? "";
                    if (dir !== subScope && !dir.startsWith(subScope + "/")) continue;
                }
                // The live buffer rides along for ITS file — the disk copy
                // of a dirty editor is stale by definition.
                const useLive = liveFile !== "" && (file.name === liveFile || file.path === liveFile);
                let source: string;
                if (useLive) {
                    source = liveContent;
                } else {
                    // resolve through the file's slug (which encodes the
                    // RELATIVE path) — the old basename join missed nested files.
                    const relFile = file.path ?? deslugify(file.slug);
                    const abs = path.join(getScriptsRoot(), folder.name, ...relFile.split("/"));
                    try {
                        source = await fs.readFile(abs, "utf-8");
                    } catch {
                        continue;
                    }
                }
                const lines = source.split("\n");
                for (let i = 0; i < lines.length; i++) {
                    if (lines[i].toLowerCase().includes(qLower)) {
                        const start = Math.max(0, i - 1);
                        const end = Math.min(lines.length, i + 2);
                        const snippet = lines.slice(start, end).join("\n");
                        hits.push({
                            folder: folder.name,
                            folderSlug: folder.slug,
                            file: file.name,
                            fileSlug: file.slug,
                            line: i + 1,
                            snippet,
                        });
                        if (hits.length >= limit) break outer;
                    }
                }
            }
        }
    return hits;
}

export async function GET(request: Request) {
    const {searchParams} = new URL(request.url);
    const q = (searchParams.get("q") ?? "").toLowerCase().trim();
    const parsedLimit = parseInt(searchParams.get("limit") ?? "50", 10);
    const limit = Number.isFinite(parsedLimit) ? Math.min(100, Math.max(1, parsedLimit)) : 50;
    // optional folder scope — the explorer's "Find in
    // folder…" full-text action searches only that folder.
    const folderScope = searchParams.get("folder") ?? "";
    // optional sub-folder scope INSIDE the folder ("" = whole
    // folder, matching by exact dir or descendants).
    const subScope = sanitizeSubPath(searchParams.get("sub")) ?? "";
    if (!q) {
        return NextResponse.json({query: "", hits: []});
    }
    const hits = await searchAll(q, limit, folderScope, subScope, "", "");
    return NextResponse.json({query: q, hits, ...(folderScope ? {folderScope} : {}), ...(subScope ? {subScope} : {})});
}

export async function POST(request: Request) {
    let body: {q?: string; limit?: number; liveFile?: string; liveContent?: string; folder?: string; sub?: string};
    try {
        body = await request.json();
    } catch {
        return NextResponse.json({error: "Invalid JSON body."}, {status: 400});
    }
    const q = (body.q ?? "").toLowerCase().trim();
    if (!q) {
        return NextResponse.json({query: "", hits: []});
    }
    const parsedLimit = parseInt(String(body.limit ?? "50"), 10);
    const limit = Number.isFinite(parsedLimit) ? Math.min(100, Math.max(1, parsedLimit)) : 50;
    const liveFile = typeof body.liveFile === "string" ? body.liveFile : "";
    const liveContent = typeof body.liveContent === "string" ? body.liveContent : "";
    if (liveFile && liveContent === "") {
        // No buffer supplied — plain disk search.
    }
    const folderScope = typeof body.folder === "string" ? body.folder : "";
    const subScope = sanitizeSubPath(typeof body.sub === "string" ? body.sub : "") ?? "";
    const hits = await searchAll(q, limit, folderScope, subScope, liveFile, liveContent);
    return NextResponse.json({query: q, hits, ...(liveFile ? {liveFile} : {})});
}
