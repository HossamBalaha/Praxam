import {NextResponse} from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import {deslugify, getScriptsRoot, listFolders, sanitizeSubPath, slugify, getDefaultScriptsRoot, getProjectsParentRoot, listCreatedProjects, scanPythonFiles, FORBIDDEN_ROOT_NAMES, projectRootRejectionReason} from "@/lib/scripts";
import {MAX_ROOTS} from "@/lib/workspace-sessions";

/**
 * GET /api/full-text-search?q=<query>&limit=<N>[&folder=<slug>][&sub=<relative path>][&roots=<abs path>]…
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
 * MULTI-ROOT — repeat `roots=<absolute path>` (up to MAX_ROOTS) to
 * search SEVERAL workspace project roots in one query (the unified
 * search's multi-root mode). Every requested root is validated against
 * the server's KNOWN roots (the active root, the default
 * python_scripts/ root, every registered project and every scanned
 * project child of the projects parent root — the same set the
 * project switcher offers; a session's roots can only ever come from
 * that list, so anything outside it is refused with 400). Each hit is
 * TAGGED with the root it came from (`root` display name + `rootPath`
 * absolute path) so the caller can group and filter across roots.
 * With NO `roots` parameter the endpoint searches the ACTIVE root
 * only — the single-root behavior every existing consumer relies on.
 *
 * POST — the LIVE-BUFFER twin: body `{ q, limit?, liveFile, liveContent, roots? }`.
 * The Usages button sends the editor's UNSAVED buffer for the file it
 * launched from ("the Usages button ... refers to old line and it
 * requires me to save the code first"); the search uses THAT text for
 * that one file — every other file still comes from disk. `roots` is
 * the same multi-root array the GET accepts. Same response shape
 * as GET.
 *
 * Response: {
 *   query,
 *   hits: [{ folder, folderSlug, file, fileSlug, line, snippet, root?, rootPath? }]
 * }
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export interface Hit {
    folder: string;
    folderSlug: string;
    file: string;
    fileSlug: string;
    line: number;
    snippet: string;
}

/** A hit TAGGED with the multi-root root it was found in — the fields
 *  every multi-root result carries so the caller can group by root. */
export interface RootedHit extends Hit {
    root: string;
    rootPath: string;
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

/* ── Multi-root search — root resolution, per-root walk, tagging ── */

/** Parse the raw `roots` request input (the GET's repeated query params
 *  or the POST body's array) into cleaned strings — the shape check is
 *  PURE; empty input reads as the single-root default ([]). */
export function parseRequestedRoots(raw: unknown): string[] {
    if (!Array.isArray(raw)) return [];
    const cleaned: string[] = [];
    for (const entry of raw) {
        if (typeof entry !== "string") continue;
        const trimmed = entry.trim();
        if (trimmed.length === 0 || trimmed.length > 1024) continue;
        cleaned.push(trimmed);
    }
    return cleaned;
}

/** Resolve + validate the requested multi-root set against the known
 *  roots — PURE. Returns the deduped, resolved root list (in request
 *  order) and null, or an empty list and a human REFUSAL reason when
 *  any requested root is not a server-known project root (an absolute
 *  path outside the project switcher's list is never searched — the
 *  same discipline /api/projects applies to activation). */
export function resolveSearchRoots(requested: readonly string[], knownRoots: readonly string[]): {roots: string[]; error: string | null} {
    if (requested.length === 0) {
        return {roots: [], error: null};
    }
    if (requested.length > MAX_ROOTS) {
        return {roots: [], error: `A multi-root search may span at most ${MAX_ROOTS} roots (the workspace session cap) — ${requested.length} were requested.`};
    }
    const known = new Set(knownRoots.map((k) => path.resolve(k)));
    const seen = new Set<string>();
    const roots: string[] = [];
    for (const entry of requested) {
        if (!path.isAbsolute(entry)) {
            return {roots: [], error: `Root paths must be absolute — "${entry}" is not.`};
        }
        const resolved = path.resolve(entry);
        const rejection = projectRootRejectionReason(resolved);
        if (rejection) {
            return {roots: [], error: `Root "${entry}" is not searchable: ${rejection}`};
        }
        if (!known.has(resolved)) {
            return {roots: [], error: `Root "${entry}" is not one of this workspace's known project roots — open it as a project first (File ▸ Open Project).`};
        }
        if (!seen.has(resolved)) {
            seen.add(resolved);
            roots.push(resolved);
        }
    }
    return {roots, error: null};
}

/** Tag one hit with the root it was found in — PURE (the display name
 *  is the root's basename, the same label the project switcher uses). */
export function tagHitWithRoot(hit: Hit, rootPath: string): RootedHit {
    return {
        ...hit,
        root: path.basename(rootPath) || rootPath,
        rootPath,
    };
}

/** The directories the multi-root walk never descends into — the same
 *  set listFolders' walker skips (module-private in lib/scripts.ts, so
 *  the copy lives here; venvs, caches and build outputs are never user
 *  content). */
const ROOT_WALK_SKIPPED_DIRS = new Set([
    "node_modules", "__pycache__", ".venv", "venv", "env",
    ".pytest_cache", ".mypy_cache", ".ruff_cache", ".git", ".idea",
    ".vscode", "dist", "build", ".next", ".turbo",
]);

/** How deep the multi-root per-folder walk descends — the same depth
 *  listFolders' walker caps at. */
const ROOT_WALK_MAX_DEPTH = 8;

/** The dotfiles the walk keeps VISIBLE — the same exception list listFolders'
 *  walker makes (a project's .gitignore is searchable content, like it is
 *  in the single-root search). */
const ROOT_WALK_VISIBLE_DOTFILES = new Set([".gitignore", ".gitattributes", ".dockerignore"]);

/** One file the multi-root walk enumerated under an arbitrary root. */
interface RootWalkFile {
    /** Display name (the basename). */
    name: string;
    /** RELATIVE path inside the folder (POSIX separators) — the same
     *  shape listFolders' FileInfo.path carries. */
    relPath: string;
    /** The absolute path on disk (what the search actually reads). */
    absPath: string;
}

/** One folder enumerated under an arbitrary root. */
interface RootWalkFolder {
    /** The folder's display name. */
    name: string;
    /** The folder's path-encoding slug (the (folderSlug, fileSlug)
     *  addressing every file route already speaks). */
    slug: string;
    files: RootWalkFile[];
}

/** Enumerate one directory's FILES + SUBFOLDERS recursively (depth-
 *  capped, dotfiles and dot-directories skipped) — the walk half of
 *  listFolders for a root that is NOT the active one. */
async function walkRootDir(dir: string, relDir: string, depth: number): Promise<RootWalkFile[]> {
    let entries: import("node:fs").Dirent[];
    try {
        entries = await fs.readdir(dir, {withFileTypes: true});
    } catch {
        return [];
    }
    const files: RootWalkFile[] = [];
    const walkJobs: Promise<RootWalkFile[]>[] = [];
    for (const entry of entries) {
        // Dotfiles follow listFolders' visibility rule (the three visible
        // names stay); dot-DIRECTORIES are always skipped.
        if (entry.name.startsWith(".") && !ROOT_WALK_VISIBLE_DOTFILES.has(entry.name.toLowerCase())) continue;
        if (entry.isFile()) {
            const relPath = relDir ? `${relDir}/${entry.name}` : entry.name;
            files.push({
                name: entry.name,
                relPath,
                absPath: path.join(dir, entry.name),
            });
        } else if (entry.isDirectory() && depth < ROOT_WALK_MAX_DEPTH && !ROOT_WALK_SKIPPED_DIRS.has(entry.name)) {
            const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
            walkJobs.push(walkRootDir(path.join(dir, entry.name), rel, depth + 1));
        }
    }
    const nested = await Promise.all(walkJobs);
    for (const batch of nested) {
        files.push(...batch);
    }
    return files;
}

/** List the FOLDERS under an arbitrary multi-root root — mirroring
 *  listFolders' enumeration (a synthetic root entry for the files
 *  directly in the root, then one entry per top-level subdirectory,
 *  each walked recursively) but against the REQUESTED root instead of
 *  the active one (listFolders itself reads getScriptsRoot() only and
 *  is not parameterized). */
async function listSearchFoldersUnderRoot(root: string): Promise<RootWalkFolder[]> {
    const folders: RootWalkFolder[] = [];
    // The synthetic PROJECT-ROOT entry — the files sitting directly in
    // the root ride the same (folderSlug, fileSlug) machinery as files
    // inside real folders (listFolders unshifts the same entry).
    folders.push({
        name: path.basename(root) || root,
        slug: slugify("."),
        files: await walkRootDir(root, "", ROOT_WALK_MAX_DEPTH),
    });
    let entries: import("node:fs").Dirent[];
    try {
        entries = await fs.readdir(root, {withFileTypes: true});
    } catch {
        return folders;
    }
    for (const entry of entries) {
        if (!entry.isDirectory()) continue;
        // The top-level rule listFolders applies: hidden dot-folders
        // and node_modules are never listed (the deeper walker applies
        // the full skipped set).
        if (entry.name.startsWith(".") || entry.name === "node_modules") continue;
        folders.push({
            name: entry.name,
            slug: slugify(entry.name),
            files: await walkRootDir(path.join(root, entry.name), "", 0),
        });
    }
    return folders;
}

/** The MULTI-ROOT search loop — searches every requested root in
 *  request order and TAGS each hit with its root. The single-root
 *  searchAll above stays the default path; this loop only runs for
 *  requests that passed resolveSearchRoots. */
async function searchAllRoots(q: string, limit: number, roots: string[], folderScope: string, subScope: string, liveFile: string, liveContent: string): Promise<RootedHit[]> {
    const hits: RootedHit[] = [];
    const qLower = q.toLowerCase();

    outer:
        for (const rootPath of roots) {
            const folders = await listSearchFoldersUnderRoot(rootPath);
            for (const folder of folders) {
                if (folderScope && folder.slug !== folderScope) continue;
                for (const file of folder.files) {
                    // scope to the subfolder when `sub` is set (the same
                    // dir-or-descendant rule the single-root loop applies).
                    if (subScope) {
                        const slash = file.relPath.lastIndexOf("/");
                        const dir = slash === -1 ? "" : file.relPath.slice(0, slash);
                        if (dir !== subScope && !dir.startsWith(subScope + "/")) continue;
                    }
                    // The live buffer rides along for ITS file — the disk
                    // copy of a dirty editor is stale by definition.
                    const useLive = liveFile !== "" && (file.name === liveFile || file.relPath === liveFile);
                    let source: string;
                    if (useLive) {
                        source = liveContent;
                    } else {
                        try {
                            source = await fs.readFile(file.absPath, "utf-8");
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
                            hits.push(tagHitWithRoot({
                                folder: folder.name,
                                folderSlug: folder.slug,
                                file: file.name,
                                fileSlug: slugify(file.relPath),
                                line: i + 1,
                                snippet,
                            }, rootPath));
                            if (hits.length >= limit) break outer;
                        }
                    }
                }
            }
        }
    return hits;
}

/** The server-side KNOWN-ROOTS cache — the same short TTL pattern
 *  listFolders' cache uses: the scan readdirs the projects parent root
 *  and walks each child for .py files, so a per-keystroke search must
 *  not repeat it. */
const KNOWN_ROOTS_CACHE_TTL_MS = 5_000;
let knownRootsCache: { at: number; value: string[] } | null = null;

/** Collect the workspace's KNOWN roots — the set a multi-root session's
 *  roots can possibly contain: the ACTIVE root, the DEFAULT
 *  python_scripts/ root, every REGISTERED project (the created-projects
 *  registry) and every SCANNED project child of the projects parent
 *  root — the exact set the project switcher (/api/projects GET)
 *  offers. */
async function collectKnownSearchRoots(): Promise<string[]> {
    if (knownRootsCache && Date.now() - knownRootsCache.at < KNOWN_ROOTS_CACHE_TTL_MS) {
        return knownRootsCache.value;
    }
    const known = new Set<string>([getScriptsRoot(), getDefaultScriptsRoot()]);
    for (const registered of await listCreatedProjects()) {
        known.add(registered);
    }
    try {
        const parent = getProjectsParentRoot();
        const entries = await fs.readdir(parent, {withFileTypes: true});
        for (const entry of entries) {
            if (!entry.isDirectory()) continue;
            if (entry.name.startsWith(".") || FORBIDDEN_ROOT_NAMES.has(entry.name)) continue;
            const abs = path.join(parent, entry.name);
            if (abs === getDefaultScriptsRoot()) continue;
            const {hasPy} = await scanPythonFiles(abs);
            if (hasPy) known.add(abs);
        }
    } catch {
        /* an unreadable projects parent — the active, default and registered roots still stand */
    }
    const value = Array.from(known);
    knownRootsCache = {at: Date.now(), value};
    return value;
}

/** Resolve the requested roots for one request — the shared GET/POST
 *  path. Returns either the validated root list (possibly [] = the
 *  single-root default) or a ready-to-send 400 response. */
async function resolveRootsForRequest(rawRoots: unknown): Promise<{roots: string[]; refusal: NextResponse | null}> {
    const requested = parseRequestedRoots(rawRoots);
    if (requested.length === 0) {
        return {roots: [], refusal: null};
    }
    const known = await collectKnownSearchRoots();
    const {roots, error} = resolveSearchRoots(requested, known);
    if (error) {
        return {roots: [], refusal: NextResponse.json({error}, {status: 400})};
    }
    return {roots, refusal: null};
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
    // optional MULTI-ROOT scope — repeated `roots` params name the
    // workspace roots to search (each tagged onto its hits).
    const {roots, refusal} = await resolveRootsForRequest(searchParams.getAll("roots"));
    if (refusal) {
        return refusal;
    }
    const hits = (roots.length > 0)
        ? await searchAllRoots(q, limit, roots, folderScope, subScope, "", "")
        : await searchAll(q, limit, folderScope, subScope, "", "");
    return NextResponse.json({query: q, hits, ...(folderScope ? {folderScope} : {}), ...(subScope ? {subScope} : {}), ...(roots.length > 0 ? {roots} : {})});
}

export async function POST(request: Request) {
    let body: {q?: string; limit?: number; liveFile?: string; liveContent?: string; folder?: string; sub?: string; roots?: unknown};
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
    // optional MULTI-ROOT scope — the same roots array the GET's
    // repeated query params carry.
    const {roots, refusal} = await resolveRootsForRequest(body.roots);
    if (refusal) {
        return refusal;
    }
    const hits = (roots.length > 0)
        ? await searchAllRoots(q, limit, roots, folderScope, subScope, liveFile, liveContent)
        : await searchAll(q, limit, folderScope, subScope, liveFile, liveContent);
    return NextResponse.json({query: q, hits, ...(liveFile ? {liveFile} : {}), ...(roots.length > 0 ? {roots} : {})});
}
