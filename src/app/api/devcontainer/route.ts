import {NextResponse} from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import {execFile} from "node:child_process";
import {deslugify, getScriptsRoot, sanitizeSubPath} from "@/lib/scripts";

/**
 * GET /api/devcontainer?folder=<slug>[&sub=<relative path>]
 *
 * The Dev Container probe — the data behind the folder tree's
 * "Open Dev Container" context-menu action ("one-click Dev Container
 * open (devcontainer.json) from the folder tree").
 *
 * Answers three questions for a folder (optionally a nested subfolder):
 *   { found: true, relPath: "devcontainer.json" | ".devcontainer/devcontainer.json" | ".devcontainer/<name>/devcontainer.json",
 *     cliInstalled: true|false, command: "devcontainer up --workspace-folder ." }
 *
 * The search covers the three locations the Dev Containers spec allows
 * (the folder root, the .devcontainer/ directory, and a single named
 * subfolder of .devcontainer/). The CLI probe (`devcontainer --version`)
 * is cached for a minute so opening context menus does not spawn
 * processes — a miss costs one bounded exec, never a hang.
 *
 * Read-only: nothing here writes or spawns the container itself; the
 * actual `devcontainer up` runs in the user's own terminal session
 * (the tree dispatches praxam:term-cd with the command), which keeps
 * the long-lived container build OUT of a request handler and inside
 * the stream-cancellable terminal where it belongs.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The probe cache — one spawn per minute, process-wide. */
let cliProbeCache: {at: number; installed: boolean} | null = null;
const CLI_PROBE_TTL_MS = 60_000;
/** The CLI probe's own timeout — a wedged PATH lookup never blocks the menu. */
const CLI_PROBE_TIMEOUT_MS = 2_500;

/** Probe the devcontainer CLI once per minute (module-level cache). */
async function cliInstalled(): Promise<boolean> {
    // Fresh enough — reuse.
    if (cliProbeCache && Date.now() - cliProbeCache.at < CLI_PROBE_TTL_MS) {
        return cliProbeCache.installed;
    }
    const installed = await new Promise<boolean>((resolve) => {
        try {
            // --version is the cheap liveness check (no container, no network).
            const child = execFile(
                "devcontainer",
                ["--version"],
                {timeout: CLI_PROBE_TIMEOUT_MS, windowsHide: true},
                (err) => resolve(!err)
            );
            // Belt-and-braces: the callback's timeout already resolves, but a
            // kill signal path can skip it on some platforms.
            child.on("error", () => resolve(false));
        } catch {
            resolve(false);
        }
    });
    cliProbeCache = {at: Date.now(), installed};
    return installed;
}

export async function GET(request: Request) {
    const {searchParams} = new URL(request.url);
    // The folder slug (required) + the optional nested subfolder path.
    const folderSlug = searchParams.get("folder") ?? "";
    const cleanSub = sanitizeSubPath(searchParams.get("sub"));
    if (cleanSub === null) {
        return NextResponse.json({error: "Invalid sub-folder path."}, {status: 400});
    }
    if (!folderSlug) {
        return NextResponse.json({error: "Missing 'folder' query parameter."}, {status: 400});
    }
    // The folder name from the slug (same guards as resolve-path).
    const folderName = deslugify(folderSlug);
    if (!folderName) {
        return NextResponse.json({error: "Invalid folder slug."}, {status: 400});
    }
    if (folderName.includes("/") || folderName.includes("\\") || folderName.includes("..")) {
        return NextResponse.json({error: "Invalid folder name."}, {status: 400});
    }
    // The candidate base (the folder or its nested subfolder).
    const base = path.join(getScriptsRoot(), folderName, cleanSub);
    // The three spec locations, in priority order.
    const candidates = [
        path.join(base, "devcontainer.json"),
        path.join(base, ".devcontainer", "devcontainer.json"),
    ];
    // The named-subfolder shape (.devcontainer/<name>/devcontainer.json)
    // needs a directory listing to find.
    let named: string | null = null;
    try {
        const entries = await fs.readdir(path.join(base, ".devcontainer"), {withFileTypes: true});
        for (const entry of entries) {
            if (!entry.isDirectory() || entry.name.startsWith(".")) continue;
            const candidate = path.join(base, ".devcontainer", entry.name, "devcontainer.json");
            try {
                await fs.access(candidate);
                named = path.relative(base, candidate).split(path.sep).join("/");
                break;
            } catch {
                // Not this subfolder — keep looking.
            }
        }
    } catch {
        // No .devcontainer directory (or unreadable) — the first two
        // candidates and this absence are the whole answer.
    }
    // The first existing candidate wins.
    let relPath: string | null = null;
    for (const candidate of candidates) {
        try {
            await fs.access(candidate);
            relPath = path.relative(base, candidate).split(path.sep).join("/");
            break;
        } catch {
            // Keep looking.
        }
    }
    if (!relPath) relPath = named;
    // The honest answer.
    return NextResponse.json({
        ok: true,
        found: relPath !== null,
        relPath,
        cliInstalled: relPath !== null ? await cliInstalled() : false,
        // The command the terminal runs — RELATIVE to the folder (the
        // tree's term-cd already cd's into it first).
        command: "devcontainer up --workspace-folder .",
    });
}
