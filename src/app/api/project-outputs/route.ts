import {NextResponse} from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import {getScriptsRoot, restoreActiveProjectRoot} from "@/lib/scripts";

/**
 * Per-project run-output store — `<project-root>/.praxam/`.
 *
 * TWO layers, both inside the project (so moving the project folder to
 * another machine — or re-opening it after a browser-wipe — keeps its
 * previous outputs: "i need output per project is stored in that
 * project; so when i move the project to another place, it have its
 * previous outputs; so mainly, anything related to the project should be
 * kept in the project .praxam folder; design the data structure and
 * storage u want"):
 *
 *  1. `.praxam/outputs.json` — the LAST finished run of every file, one
 *     GET away for the instant restore-on-reopen path:
 *     { "FolderName/fileName.py": { at, ok, stdout, stderr, exitCode,
 *                                   durationMs }, … }
 *
 *  2. `.praxam/outputs/` — the per-run ARCHIVE, one JSON file per
 *     finished run: `<sanitized file key>-<finished-at ms>.json` holding
 *     the full stored run (same fields). FIFO-capped (MAX_ARCHIVED_RUNS
 *     files, oldest first) so a long-lived project stays bounded.
 *     Summaries load with the list; a body loads on demand via ?load=.
 *
 * GET  (no params)  — the whole last-output map.
 * GET  ?file=<key>  — last output + that file's archived run summaries
 *                     (at/ok/exitCode/durationMs only).
 * GET  ?load=<fn>   — one archived run's full body (the file name from
 *                     the summary listing; path-traversal scrubbed).
 * POST — body { file, result, archive? } — upserts the last-output entry
 *        (stdout/stderr capped at 40 000 chars, 60-entry FIFO) and, when
 *        archive is true, files the run into the archive. Fire-and-forget
 *        from the client at run completion.
 * DELETE            — clears both layers.
 *
 * Every handler awaits restoreActiveProjectRoot() FIRST — without it a
 * cold server's first call resolved getScriptsRoot() against the DEFAULT
 * project instead of the active one (the /api/project-settings call that
 * normally restores the pointer may not have fired yet).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Per-field text cap — a runaway loop's 2 MB stdout must not bloat
 *  the project config to megabytes. */
const MAX_FIELD_CHARS = 40_000;
/** How many files keep their last output (oldest evicted first). */
const MAX_ENTRIES = 60;
/** How many archived runs the .praxam/outputs/ folder keeps (FIFO). */
const MAX_ARCHIVED_RUNS = 200;

interface StoredRunOutput {
    at: number;
    ok: boolean;
    stdout: string;
    stderr: string;
    exitCode: number | null;
    durationMs: number | null;
}

function outputsFilePath(): string {
    return path.join(getScriptsRoot(), ".praxam", "outputs.json");
}

function archiveDir(): string {
    return path.join(getScriptsRoot(), ".praxam", "outputs");
}

/** Filesystem-safe name for one archived run: the file key with every
 *  path separator / unsafe char flattened, plus the finished-at stamp. */
function archiveFileName(fileKey: string, at: number): string {
    const safe = fileKey.replace(/[^A-Za-z0-9._-]+/g, "_").slice(0, 120);
    return `${safe}-${at}.json`;
}

function clampResult(raw: unknown): StoredRunOutput | null {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    const clip = (v: unknown): string =>
        typeof v === "string" ? (v.length > MAX_FIELD_CHARS ? v.slice(0, MAX_FIELD_CHARS) : v) : "";
    return {
        at: Number.isFinite(Number(r.at)) ? Number(r.at) : Date.now(),
        ok: r.ok !== false,
        stdout: clip(r.stdout),
        stderr: clip(r.stderr),
        exitCode: Number.isFinite(Number(r.exitCode)) ? Number(r.exitCode) : null,
        durationMs: Number.isFinite(Number(r.durationMs)) ? Number(r.durationMs) : null
    };
}

async function readStore(): Promise<Record<string, StoredRunOutput>> {
    try {
        const text = await fs.readFile(outputsFilePath(), "utf-8");
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
            return parsed as Record<string, StoredRunOutput>;
        }
    } catch {
        /* absent or torn — fresh store */
    }
    return {};
}

async function writeStore(store: Record<string, StoredRunOutput>): Promise<void> {
    const file = outputsFilePath();
    await fs.mkdir(path.dirname(file), {recursive: true});
    const text = JSON.stringify(store, null, 2) + "\n";
    try {
        const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
        await fs.writeFile(tmp, text, "utf-8");
        await fs.rename(tmp, file);
    } catch {
        // Windows EBUSY/EPERM on rename — direct write fallback.
        await fs.writeFile(file, text, "utf-8");
    }
}

/** Archived run summary — the listable projection of one file in the
 *  archive folder (bodies load on demand via ?load=). */
interface ArchivedRunSummary {
    file: string;      // the archive file name (for ?load=)
    key: string;       // the original file key ("Folder/file.py")
    at: number;
    ok: boolean;
    exitCode: number | null;
    durationMs: number | null;
}

/** List every archived run, newest first. Best-effort: unreadable or
 *  foreign files are skipped rather than failing the listing. */
async function listArchive(): Promise<ArchivedRunSummary[]> {
    let names: string[] = [];
    try {
        names = await fs.readdir(archiveDir());
    } catch {
        return []; // no archive yet
    }
    const summaries: ArchivedRunSummary[] = [];
    for (const name of names) {
        if (!name.endsWith(".json") && !name.endsWith(".json.tmp")) continue;
        if (name.endsWith(".tmp")) continue;
        try {
            const text = await fs.readFile(path.join(archiveDir(), name), "utf-8");
            const parsed = JSON.parse(text) as Partial<StoredRunOutput> & {key?: string};
            if (!parsed || typeof parsed !== "object") continue;
            summaries.push({
                file: name,
                key: typeof parsed.key === "string" ? parsed.key : "",
                at: Number.isFinite(Number(parsed.at)) ? Number(parsed.at) : 0,
                ok: parsed.ok !== false,
                exitCode: Number.isFinite(Number(parsed.exitCode)) ? Number(parsed.exitCode) : null,
                durationMs: Number.isFinite(Number(parsed.durationMs)) ? Number(parsed.durationMs) : null
            });
        } catch {
            /* torn file — skip */
        }
    }
    summaries.sort((a, b) => b.at - a.at);
    return summaries;
}

/** FIFO cap for the archive folder — oldest mtime first. */
async function capArchive(): Promise<void> {
    try {
        const names = (await fs.readdir(archiveDir())).filter(
            (n) => n.endsWith(".json")
        );
        if (names.length <= MAX_ARCHIVED_RUNS) return;
        const statted = await Promise.all(
            names.map(async (n) => {
                try {
                    const st = await fs.stat(path.join(archiveDir(), n));
                    return {n, mtime: st.mtimeMs};
                } catch {
                    return {n, mtime: Infinity};
                }
            })
        );
        statted.sort((a, b) => a.mtime - b.mtime);
        for (const {n} of statted.slice(0, names.length - MAX_ARCHIVED_RUNS)) {
            try {
                await fs.unlink(path.join(archiveDir(), n));
            } catch {
                /* raced away — fine */
            }
        }
    } catch {
        /* folder absent — nothing to cap */
    }
}

export async function GET(request: Request) {
    // Restore the ACTIVE project root before resolving any path — see
    // the route header (the pointer file may not have been applied yet
    // on a cold server).
    await restoreActiveProjectRoot();
    const url = new URL(request.url);
    const load = url.searchParams.get("load");
    if (load) {
        // One archived run's full body. The name must be a PLAIN file
        // name (no separators, no dots leading anywhere) — anything else
        // is rejected before it ever reaches the filesystem.
        if (!/^[A-Za-z0-9._-]+\.json$/.test(load) || load.includes("..")) {
            return NextResponse.json({error: "Bad archive file name."}, {status: 400});
        }
        try {
            const text = await fs.readFile(path.join(archiveDir(), load), "utf-8");
            return NextResponse.json({ok: true, run: JSON.parse(text)});
        } catch {
            return NextResponse.json({error: "Archived run not found."}, {status: 404});
        }
    }
    const file = url.searchParams.get("file");
    const store = await readStore();
    if (file) {
        // The file's archived summaries only — newest first.
        const archive = (await listArchive()).filter((s) => s.key === file);
        return NextResponse.json({ok: true, outputs: store, archive});
    }
    return NextResponse.json({ok: true, outputs: store, archive: []});
}

export async function POST(request: Request) {
    await restoreActiveProjectRoot();
    let body: {file?: string; result?: unknown; archive?: boolean};
    try {
        body = await request.json();
    } catch {
        return NextResponse.json({error: "Invalid JSON body."}, {status: 400});
    }
    const fileKey = typeof body.file === "string" ? body.file.trim() : "";
    if (!fileKey || fileKey.length > 300) {
        return NextResponse.json({error: "Body must include a 'file' key."}, {status: 400});
    }
    const result = clampResult(body.result);
    if (!result) {
        return NextResponse.json({error: "Body must include a 'result' object."}, {status: 400});
    }
    const store = await readStore();
    store[fileKey] = result;
    // FIFO eviction — keep the store bounded for huge projects.
    const keys = Object.keys(store);
    if (keys.length > MAX_ENTRIES) {
        const sorted = keys.sort((a, b) => (store[a].at ?? 0) - (store[b].at ?? 0));
        for (const k of sorted.slice(0, keys.length - MAX_ENTRIES)) delete store[k];
    }
    try {
        await writeStore(store);
    } catch {
        return NextResponse.json({ok: false, error: "Could not write .praxam/outputs.json (read-only project?)"}, {status: 500});
    }
    // The ARCHIVE copy — fire-and-forget (a read-only project still got
    // its store entry above; the archive failure is non-fatal).
    if (body.archive) {
        try {
            const dir = archiveDir();
            await fs.mkdir(dir, {recursive: true});
            const name = archiveFileName(fileKey, result.at);
            await fs.writeFile(
                path.join(dir, name),
                JSON.stringify({...result, key: fileKey}, null, 2) + "\n",
                "utf-8"
            );
            await capArchive();
        } catch {
            /* read-only project / raced shutdown — the store entry stands */
        }
    }
    return NextResponse.json({ok: true});
}

export async function DELETE() {
    await restoreActiveProjectRoot();
    try {
        await fs.unlink(outputsFilePath());
    } catch {
        /* absent — fine */
    }
    try {
        await fs.rm(archiveDir(), {recursive: true, force: true});
    } catch {
        /* absent — fine */
    }
    return NextResponse.json({ok: true});
}
