import {NextResponse} from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import {getScriptsRoot, safeFolderName} from "@/lib/scripts";
import {BuildDocInventory, type DocInventory} from "@/lib/doc-inventory";

/**
 * GET /api/doc-inventory?folder=<slug>
 *
 * The pure inventory behind Docstring Studio's "Generate README
 * section" action: walks the workspace folder for .py files (same
 * prune rules the other walkers use), reads each (capped), and runs
 * the SHARED pure parser (lib/doc-inventory.ts — the same module the
 * unit tests exercise) to extract every module's public surface
 * (docstring, functions with params + line refs, classes + methods,
 * `__all__` exports). No AI, no Python process — pure text extraction.
 *
 * The response also carries the folder's EXISTING README.md content
 * (when present) so the client can offer append-vs-replace on save
 * through the ordinary /api/file-write route.
 *
 * Response: { ok, inventory: DocInventory, modulesSeen: number,
 *             readme: string | null }
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Cap on walked .py files (the inventory is a summary, not a dump). */
const MAX_MODULES = 300;
/** Cap on one module's bytes (a monster module adds no API surface). */
const MAX_MODULE_BYTES = 256 * 1024;

/** Walk a folder dir for .py files (dot-dirs / node_modules /
 *  __pycache__ / venv pruned — the same skip rules every walker uses). */
async function discoverPythonFiles(folderDir: string): Promise<string[]> {
    const out: string[] = [];
    // The recursive step (a BFS queue keeps the walk shallow-first).
    const queue: string[] = [folderDir];
    while (queue.length > 0 && out.length < MAX_MODULES) {
        const dir = queue.shift() as string;
        let entries: Array<{name: string; isDirectory: () => boolean}> = [];
        try {
            entries = (await fs.readdir(dir, {withFileTypes: true})) as unknown as Array<{name: string; isDirectory: () => boolean}>;
        } catch {
            continue; // unreadable dir — skip it
        }
        for (const entry of entries) {
            if (out.length >= MAX_MODULES) break;
            if (entry.name.startsWith(".")) continue;
            if (entry.isDirectory()) {
                if (entry.name === "node_modules" || entry.name === "__pycache__" || entry.name === "venv" || entry.name === ".venv") continue;
                queue.push(path.join(dir, entry.name));
                continue;
            }
            if (entry.name.toLowerCase().endsWith(".py")) out.push(path.join(dir, entry.name));
        }
    }
    return out.sort();
}

export async function GET(request: Request) {
    const {searchParams} = new URL(request.url);
    const folder = searchParams.get("folder");
    if (!folder) {
        return NextResponse.json({error: "Missing 'folder' query parameter."}, {status: 400});
    }
    // safeFolderName rejects separators / ".." / dot-names and
    // re-verifies containment inside the scripts root.
    const folderName = safeFolderName(folder);
    if (!folderName) {
        return NextResponse.json({error: "Invalid folder slug."}, {status: 400});
    }
    const folderDir = path.join(getScriptsRoot(), folderName);
    try {
        const stat = await fs.stat(folderDir);
        if (!stat.isDirectory()) {
            return NextResponse.json({error: "Folder not found."}, {status: 404});
        }
    } catch {
        return NextResponse.json({error: "Folder not found."}, {status: 404});
    }
    // Read every module (relative paths, capped, binary refused).
    const absPaths = await discoverPythonFiles(folderDir);
    const modules: Array<{path: string; source: string}> = [];
    for (const abs of absPaths) {
        try {
            const info = await fs.stat(abs);
            if (!info.isFile() || info.size > MAX_MODULE_BYTES) continue;
            const buf = await fs.readFile(abs);
            // A NUL byte means binary despite the .py suffix — skip it.
            if (buf.includes(0)) continue;
            modules.push({
                path: path.relative(folderDir, abs).split(path.sep).join("/"),
                source: buf.toString("utf-8"),
            });
        } catch {
            continue; // unreadable file — absent from the inventory
        }
    }
    // The pure, shared inventory (the same function the unit tests run).
    const inventory: DocInventory = BuildDocInventory(modules);
    // The existing README (the client appends to it when present).
    let readme: string | null = null;
    try {
        const buf = await fs.readFile(path.join(folderDir, "README.md"));
        if (!buf.includes(0)) readme = buf.toString("utf-8");
    } catch {
        readme = null; // absent — the client offers a fresh save
    }
    return NextResponse.json({ok: true, inventory, modulesSeen: modules.length, readme});
}
