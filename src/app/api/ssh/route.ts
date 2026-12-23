import {NextResponse} from "next/server";
import {spawn, type ChildProcess} from "node:child_process";
import {createHash} from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import {getScriptsRoot, resolveScriptPath} from "@/lib/scripts";
import {sseResponse} from "@/lib/term-sessions";
import {
    buildScpArgs,
    buildScpDownloadArgs,
    buildSshChecksumCommand,
    buildSshCommandArgs,
    buildSshFindCommand,
    buildSshMkdirCommand,
    buildSshRmCommand,
    capSshOutput,
    countSshSyncTransfers,
    normalizeSshConfig,
    normalizeSshSyncBaseline,
    parseSshChecksumOutput,
    parseSshFindOutput,
    PlanSshFileSync,
    SSH_COMMAND_TIMEOUT_MS,
    SSH_SYNC_MAX_FILES,
    SSH_SYNC_MAX_TRANSFERS,
    summarizeSshSyncPlan,
    validateSshPath,
    validateSshSyncPath,
    type SshConfig,
    type SshSyncBaseline,
    type SshSyncFileEntry,
    type SshSyncPlanEntry,
} from "@/lib/ssh-remote";

/**
 * POST /api/ssh — the remote-execution workbench's server half.
 *
 * Body: { action: "test" | "run" | "upload" | "download" | "sync",
 *         config: {host, port, user, keyPath},
 *         command?: string,            (run)
 *         folder?/file? | localPath?,  (upload/download — the CURRENT file)
 *         remotePath?: string,         (upload/download)
 *         dryRun?: boolean,             (download — compare only, no overwrite)
 *         mode?: "dry-run" | "apply",  (sync)
 *         remoteDir?: string,          (sync — the synced remote directory)
 *         mirrorFolder?: string,       (sync — the local mirror subfolder)
 *         confirm?: string }           (sync apply — MUST be exactly "sync")
 *
 * SCOPE, honestly: this runs commands on the REMOTE host as the
 * configured user while the IDE itself stays local. Auth is the
 * user's own key or agent — BatchMode=yes makes ssh FAIL instead of
 * prompting (no passwords exist anywhere in this feature, and the
 * localStorage config carries paths only).
 *
 * Limits: the connect timeout is 5 s (BatchMode + ConnectTimeout),
 * one command runs at most 60 s, output is capped at 1 MB, and the
 * upload/download path is the CURRENT project file resolved through
 * the same slug discipline every file route uses (no arbitrary local
 * reads or writes). The sync's local side is ONE named subfolder of
 * the project root; the remote side is ONE configured remote
 * directory; a download overwrites only after a size+sha256
 * comparison; and the sync moves NOTHING until the user has typed
 * "sync" — the dry-run table comes first, every time.
 * No command allowlist BY DESIGN — the user owns the host — but every
 * spawn is argv-array based (no shell on the local side).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The test connection's own (shorter) ceiling. */
const TEST_TIMEOUT_MS = 15_000;

/* ── The sync feature's server-side plumbing (all of it file/argv
 *   plumbing; every DECISION lives in the pure lib). */

/** The last-sync manifest — a dotfile inside the mirror folder (the
 *  recursive walk and the explorer both ignore hidden entries, so the
 *  bookkeeping never shows up as a synced file). */
const SYNC_MANIFEST_NAME = ".ssh-sync-manifest.json";

/** The captured result of one non-streamed ssh/scp call. */
interface SshCaptureResult {
    /** null = the spawn itself failed (ssh/scp absent, ENOENT). */
    code: number | null;
    stdout: string;
    stderr: string;
    spawnError: string | null;
}

/** Run one ssh/scp argv array to completion, capturing both streams —
 *  the shared plumbing the download and sync actions use (the run
 *  action keeps its own SSE-streaming path). */
function runSshCapture(cmd: string, args: string[]): Promise<SshCaptureResult> {
    return new Promise((resolve) => {
        let child: ChildProcess;
        try {
            child = spawn(cmd, args, {stdio: ["ignore", "pipe", "pipe"]});
        } catch (err) {
            resolve({code: null, stdout: "", stderr: "", spawnError: (err as Error).message});
            return;
        }
        let stdout = "";
        let stderr = "";
        child.stdout?.on("data", (c: Buffer) => (stdout += c.toString("utf-8")));
        child.stderr?.on("data", (c: Buffer) => (stderr += c.toString("utf-8")));
        const timer = setTimeout(() => {
            try {
                child.kill("SIGKILL");
            } catch {
                /* already dead */
            }
        }, SSH_COMMAND_TIMEOUT_MS);
        child.on("error", (err) => {
            clearTimeout(timer);
            resolve({code: null, stdout, stderr, spawnError: err.message});
        });
        child.on("close", (code) => {
            clearTimeout(timer);
            resolve({code, stdout, stderr, spawnError: null});
        });
    });
}

/** "1 file" / "3 files" — the honest plural for the sync messages. */
function plural(n: number, word: string): string {
    return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/** Validate a MIRROR folder name — ONE workspace directory segment:
 *  no separators, no traversal, not hidden, sane length (the mirror is
 *  always INSIDE the project root, never a path of its own). */
function validateMirrorFolder(raw: unknown): string | null {
    if (typeof raw !== "string") return null;
    const name = raw.trim();
    if (!name || name.length > 120) return null;
    if (name === "." || name === ".." || name.startsWith(".")) return null;
    if (name.includes("/") || name.includes("\\") || /[\u0000-\u001f]/.test(name)) return null;
    return name;
}

/** Compose one relative sync path into its ABSOLUTE remote path and
 *  validate it (null = the composed path cannot be safely argued into a
 *  remote command — the caller fails the row with the exact reason). */
function remoteAbsForSyncPath(remoteDir: string, relPath: string): string | null {
    return validateSshSyncPath(`${remoteDir}/${relPath}`);
}

/** Compose one relative sync path into its ABSOLUTE local path inside
 *  the mirror and verify it stays there (null = traversal or an unsafe
 *  segment — never handed to fs). */
function localAbsForSyncPath(mirrorAbs: string, relPath: string): string | null {
    const segments = relPath.split("/");
    if (segments.some((segment) => (segment === "" || segment === "." || segment === ".."))) return null;
    const abs = path.join(mirrorAbs, ...segments);
    const rel = path.relative(mirrorAbs, abs);
    if (rel.startsWith("..") || path.isAbsolute(rel)) return null;
    return abs;
}

/** Walk the local mirror folder recursively — every non-hidden FILE
 *  with its size and mtime, as relative POSIX paths. An absent folder
 *  is an honest EMPTY listing (the first-sync state); a tree past the
 *  file cap throws (the caller refuses the sync). */
async function walkMirrorFolder(mirrorAbs: string): Promise<SshSyncFileEntry[]> {
    // The absent-mirror case — nothing synced locally yet.
    try {
        const stat = await fs.stat(mirrorAbs);
        if (!stat.isDirectory()) throw new Error("the mirror path exists but is not a folder");
    } catch (err) {
        if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
        throw err;
    }
    const entries: SshSyncFileEntry[] = [];
    const queue: string[] = [""];
    while (queue.length > 0) {
        const dirRel = queue.shift() ?? "";
        const dirAbs = dirRel === "" ? mirrorAbs : path.join(mirrorAbs, ...dirRel.split("/"));
        const listing = await fs.readdir(dirAbs, {withFileTypes: true});
        for (const entry of listing) {
            // Hidden entries stay out — the manifest and OS litter are
            // bookkeeping, not content to sync.
            if (entry.name.startsWith(".")) continue;
            if (entry.isDirectory()) {
                queue.push(dirRel === "" ? entry.name : `${dirRel}/${entry.name}`);
                continue;
            }
            if (!entry.isFile()) continue;
            const abs = path.join(dirAbs, entry.name);
            const stat = await fs.stat(abs);
            entries.push({path: dirRel === "" ? entry.name : `${dirRel}/${entry.name}`, size: stat.size, mtimeMs: Math.round(stat.mtimeMs)});
            if (entries.length > SSH_SYNC_MAX_FILES) {
                throw new Error(`the mirror folder holds more than ${SSH_SYNC_MAX_FILES} files — the sync refuses such a large tree`);
            }
        }
    }
    // A deterministic order (the planner sorts its own union too).
    entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
    return entries;
}

/** List the remote synced directory through ONE ssh find call — the
 *  error string carries the exact reason when the listing cannot be
 *  trusted (a failed listing must NEVER reach the planner, where a
 *  missing file would masquerade as a deletion). */
async function listRemoteSyncDir(config: SshConfig, remoteDir: string): Promise<{entries: SshSyncFileEntry[]; error: string | null}> {
    const res = await runSshCapture("ssh", buildSshCommandArgs(config, buildSshFindCommand(remoteDir)));
    if (res.spawnError) {
        return {entries: [], error: `ssh is not available on this machine (${res.spawnError}).`};
    }
    if (res.code !== 0) {
        return {entries: [], error: `the remote directory could not be listed (ssh exited ${res.code})${res.stderr.trim() ? `: ${res.stderr.trim()}` : ""} — it may not exist, or the remote find lacks GNU -printf.`};
    }
    const parsed = parseSshFindOutput(res.stdout);
    if (parsed.skipped > 0) {
        return {entries: [], error: `${parsed.skipped} remote listing line(s) could not be parsed — the sync refuses to plan around an incomplete listing.`};
    }
    if (parsed.entries.length > SSH_SYNC_MAX_FILES) {
        return {entries: [], error: `the remote directory holds more than ${SSH_SYNC_MAX_FILES} files — the sync refuses such a large tree.`};
    }
    return {entries: parsed.entries, error: null};
}

/** Read the mirror's last-sync manifest into a planner baseline — null
 *  when absent or corrupt (the honest first-sync behavior: nothing is
 *  deleted, everything unpaired is new). */
async function readSyncBaseline(mirrorAbs: string): Promise<SshSyncBaseline | null> {
    try {
        const raw = await fs.readFile(path.join(mirrorAbs, SYNC_MANIFEST_NAME), "utf-8");
        return normalizeSshSyncBaseline(JSON.parse(raw));
    } catch {
        return null;
    }
}

/** Write the mirror's manifest ATOMICALLY (temp file + rename, the same
 *  discipline the .praxam settings store uses) — a crash mid-write can
 *  never truncate the baseline. */
async function writeSyncBaseline(mirrorAbs: string, baseline: SshSyncBaseline): Promise<void> {
    const payload = JSON.stringify({version: 1, savedAt: Date.now(), remote: baseline.remote, local: baseline.local});
    const tmp = path.join(mirrorAbs, `${SYNC_MANIFEST_NAME}.tmp`);
    const target = path.join(mirrorAbs, SYNC_MANIFEST_NAME);
    await fs.mkdir(mirrorAbs, {recursive: true});
    await fs.writeFile(tmp, payload, "utf-8");
    await fs.rename(tmp, target);
}

export async function POST(request: Request) {
    let body: {
        action?: string;
        config?: unknown;
        command?: string;
        folder?: string;
        file?: string;
        localPath?: string;
        remotePath?: string;
        dryRun?: boolean;
        mode?: string;
        remoteDir?: string;
        mirrorFolder?: string;
        confirm?: string;
    };
    try {
        body = await request.json();
    } catch {
        return NextResponse.json({ok: false, error: "Invalid JSON body."}, {status: 400});
    }

    // The config must validate BEFORE anything spawns.
    const config = normalizeSshConfig(body.config);
    if (!config) {
        return NextResponse.json(
            {ok: false, error: "A valid config is required: host, user, port 1–65535, and (optionally) a local key path."},
            {status: 400}
        );
    }

    /* ── test: one BatchMode round-trip (exit 0 = the key works) ── */
    if (body.action === "test") {
        const result = await new Promise<{code: number | null; stderr: string}>((resolve) => {
            const args = [...buildSshCommandArgs(config, "exit 0")];
            const child = spawn("ssh", args, {stdio: ["ignore", "pipe", "pipe"]});
            let stderr = "";
            child.stderr?.on("data", (c: Buffer) => (stderr += c.toString("utf-8")));
            const timer = setTimeout(() => {
                try {
                    child.kill("SIGKILL");
                } catch {
                    /* already dead */
                }
            }, TEST_TIMEOUT_MS);
            child.on("error", () => {
                clearTimeout(timer);
                resolve({code: null, stderr: "ssh is not installed on this machine."});
            });
            child.on("close", (code) => {
                clearTimeout(timer);
                resolve({code, stderr});
            });
        });
        if (result.code === 0) {
            return NextResponse.json({
                ok: true,
                message: `Connected as ${config.user}@${config.host}:${config.port} (key or agent auth).`,
            });
        }
        return NextResponse.json({
            ok: false,
            error: result.stderr.trim() || `ssh exited ${result.code}.`,
        });
    }

    /* ── run: one command, STREAMED (SSE), 60 s / 1 MB caps ─────── */
    if (body.action === "run") {
        const command = typeof body.command === "string" ? body.command : "";
        if (!command.trim()) {
            return NextResponse.json({ok: false, error: "A command is required."}, {status: 400});
        }
        if (command.length > 8_000) {
            return NextResponse.json({ok: false, error: "The command is too long (8 KB cap)."}, {status: 400});
        }
        const args = buildSshCommandArgs(config, command);
        let child: ChildProcess;
        try {
            child = spawn("ssh", args, {stdio: ["ignore", "pipe", "pipe"]});
        } catch (err) {
            return NextResponse.json({ok: false, error: `Failed to launch ssh: ${(err as Error).message}`}, {status: 500});
        }
        const started = Date.now();
        const timeout = setTimeout(() => {
            try {
                child.kill("SIGKILL");
            } catch {
                /* already dead */
            }
        }, SSH_COMMAND_TIMEOUT_MS);
        // The SSE stream reuses the term route's wrapper (send/done/
        // comment + keep-alive comments + teardown-on-close).
        return sseResponse((send, done, comment) => {
            send(JSON.stringify({start: true, target: `${config.user}@${config.host}:${config.port}`}));
            // The 1 MB cap accumulator.
            let output = "";
            let capped = false;
            const onData = (c: Buffer) => {
                if (capped) return;
                const chunk = c.toString("utf-8");
                const next = capSshOutput(output, chunk);
                output = next.text;
                capped = next.capped;
                send(JSON.stringify({out: chunk}));
            };
            child.stdout?.on("data", onData);
            child.stderr?.on("data", onData);
            child.on("error", (err) => {
                clearTimeout(timeout);
                send(JSON.stringify({error: err.message}));
            });
            child.on("close", (code) => {
                clearTimeout(timeout);
                send(JSON.stringify({exit: code, durationMs: Date.now() - started, capped}));
                done();
            });
            // The keep-alive comment channel (a quiet remote command
            // must not look dead to proxies).
            const keepAlive = setInterval(() => comment("ping"), 20_000);
            return () => {
                clearInterval(keepAlive);
                clearTimeout(timeout);
                try {
                    child.kill("SIGKILL");
                } catch {
                    /* already dead */
                }
            };
        });
    }

    /* ── upload: scp the CURRENT file (path-checked) ─────────────── */
    if (body.action === "upload") {
        // The current file: folder + file slugs through the shared
        // resolver (the same discipline /api/code and the git routes
        // use) — arbitrary localPath reads are refused by design.
        const resolved = await resolveScriptPath(String(body.folder ?? ""), String(body.file ?? ""), {
            anyKind: true,
        });
        if (!resolved) {
            return NextResponse.json(
                {ok: false, error: "The current file could not be resolved — save it in the project first."},
                {status: 400}
            );
        }
        const remotePath = validateSshPath(body.remotePath);
        if (!remotePath) {
            return NextResponse.json(
                {ok: false, error: "A valid remote path is required (absolute, no spaces, no shell characters)."},
                {status: 400}
            );
        }
        const args = buildScpArgs(config, resolved.absPath, remotePath);
        const result = await new Promise<{code: number | null; stdout: string; stderr: string; spawnError: string | null}>((resolve) => {
            const child = spawn("scp", args, {stdio: ["ignore", "pipe", "pipe"]});
            let stdout = "";
            let stderr = "";
            child.stdout?.on("data", (c: Buffer) => (stdout += c.toString("utf-8")));
            child.stderr?.on("data", (c: Buffer) => (stderr += c.toString("utf-8")));
            const timer = setTimeout(() => {
                try {
                    child.kill("SIGKILL");
                } catch {
                    /* already dead */
                }
            }, SSH_COMMAND_TIMEOUT_MS);
            child.on("error", (err) => {
                clearTimeout(timer);
                resolve({code: null, stdout, stderr, spawnError: err.message});
            });
            child.on("close", (code) => {
                clearTimeout(timer);
                resolve({code, stdout, stderr, spawnError: null});
            });
        });
        if (result.spawnError) {
            return NextResponse.json(
                {ok: false, error: `scp is not available on this machine (${result.spawnError}).`},
                {status: 500}
            );
        }
        if (result.code !== 0) {
            return NextResponse.json({
                ok: false,
                error: result.stderr.trim() || `scp exited ${result.code}.`,
            });
        }
        return NextResponse.json({
            ok: true,
            message: `Uploaded ${resolved.fileName} to ${config.user}@${config.host}:${remotePath}.`,
        });
    }

    /* ── download: scp a remote file into the CURRENT file — but only
     * after a size+sha256 dry-run comparison ran: identical files are
     * left alone (idempotent), and a remote that cannot produce its
     * size and checksum gets an honest refusal, never a blind copy. */
    if (body.action === "download") {
        // The overwrite TARGET: the current file, resolved through the
        // same slug discipline the upload uses (arbitrary local writes
        // are refused by design — save the file locally first).
        const resolved = await resolveScriptPath(String(body.folder ?? ""), String(body.file ?? ""), {
            anyKind: true,
        });
        if (!resolved) {
            return NextResponse.json(
                {ok: false, error: "The target file could not be resolved — save it in the project first."},
                {status: 400}
            );
        }
        const remotePath = validateSshSyncPath(body.remotePath);
        if (!remotePath) {
            return NextResponse.json(
                {ok: false, error: "A valid remote file path is required (absolute or ~/, no spaces, no shell or glob characters)."},
                {status: 400}
            );
        }
        // The size+checksum dry-run: the REMOTE probe (wc -c plus
        // sha256sum, shasum as the BSD fallback) — its output parsing
        // and command building are the pure module's job.
        const probeRes = await runSshCapture("ssh", buildSshCommandArgs(config, buildSshChecksumCommand(remotePath)));
        if (probeRes.spawnError) {
            return NextResponse.json(
                {ok: false, error: `ssh is not available on this machine (${probeRes.spawnError}).`},
                {status: 500}
            );
        }
        if (probeRes.code !== 0) {
            return NextResponse.json(
                {ok: false, error: `The remote checksum probe failed (ssh exited ${probeRes.code})${probeRes.stderr.trim() ? `: ${probeRes.stderr.trim()}` : ""}.`},
                {status: 502}
            );
        }
        const probe = parseSshChecksumOutput(probeRes.stdout);
        if (probe.missing) {
            return NextResponse.json(
                {ok: false, error: `The remote file ${remotePath} does not exist (or is not a regular file).`},
                {status: 404}
            );
        }
        if (probe.sizeBytes === null || probe.sha256 === null) {
            return NextResponse.json(
                {ok: false, error: `The remote host could not report a size and sha256 for ${remotePath} (no sha256sum, no shasum) — the overwrite comparison was refused instead of guessed.`},
                {status: 502}
            );
        }
        // The LOCAL side of the comparison — read once, hash once.
        const localBytes = await fs.readFile(resolved.absPath);
        const localSha256 = createHash("sha256").update(localBytes).digest("hex");
        if (localBytes.length === probe.sizeBytes && localSha256 === probe.sha256) {
            return NextResponse.json({
                ok: true,
                identical: true,
                downloaded: false,
                remoteSizeBytes: probe.sizeBytes,
                localSizeBytes: localBytes.length,
                message: `Already identical — ${resolved.fileName} and ${remotePath} match in size and sha256, so nothing was downloaded.`,
            });
        }
        // The comparison-only mode: report the difference, overwrite
        // nothing (the dialog uses it for the honest preview).
        if (body.dryRun === true) {
            return NextResponse.json({
                ok: true,
                identical: false,
                downloaded: false,
                dryRun: true,
                remoteSizeBytes: probe.sizeBytes,
                localSizeBytes: localBytes.length,
                message: `The two files differ (remote ${probe.sizeBytes} bytes, local ${localBytes.length} bytes) — downloading would overwrite ${resolved.fileName}.`,
            });
        }
        // The comparison confirmed a difference — NOW the overwrite.
        const result = await runSshCapture("scp", buildScpDownloadArgs(config, remotePath, resolved.absPath));
        if (result.spawnError) {
            return NextResponse.json(
                {ok: false, error: `scp is not available on this machine (${result.spawnError}).`},
                {status: 500}
            );
        }
        if (result.code !== 0) {
            return NextResponse.json({
                ok: false,
                error: result.stderr.trim() || `scp exited ${result.code}.`,
            });
        }
        return NextResponse.json({
            ok: true,
            identical: false,
            downloaded: true,
            remoteSizeBytes: probe.sizeBytes,
            localSizeBytes: localBytes.length,
            message: `Downloaded ${config.user}@${config.host}:${remotePath} → ${resolved.fileName} (the size+checksum comparison confirmed the two differed before the overwrite).`,
        });
    }

    /* ── sync: BIDIRECTIONAL synchronization of the remote workbench's
     * configured remote directory against ONE local mirror subfolder
     * of the project root. mode "dry-run" lists both sides and answers
     * with the exact plan table — NOTHING moves; mode "apply" demands
     * the typed confirmation (exactly "sync"), re-plans from a FRESH
     * listing (the table the user confirmed is never trusted blindly),
     * then runs the transfers/deletions through the same scp/ssh argv
     * plumbing, and every failure names its exact reason. */
    if (body.action === "sync") {
        if (body.mode !== "dry-run" && body.mode !== "apply") {
            return NextResponse.json(
                {ok: false, error: "The sync mode must be dry-run or apply."},
                {status: 400}
            );
        }
        const remoteDir = validateSshSyncPath(body.remoteDir);
        if (!remoteDir) {
            return NextResponse.json(
                {ok: false, error: "A valid remote directory is required (absolute or ~/, no spaces, no shell or glob characters)."},
                {status: 400}
            );
        }
        const mirrorFolder = validateMirrorFolder(body.mirrorFolder);
        if (!mirrorFolder) {
            return NextResponse.json(
                {ok: false, error: "A valid local mirror folder name is required — one folder name inside the project, not hidden."},
                {status: 400}
            );
        }
        // turbopackIgnore: mirrorFolder is a runtime-validated folder name
        // (see validateMirrorFolder above) — path.join on a dynamic value makes
        // Turbopack trace the whole project into the standalone output, which
        // is how stale build artifacts once nested inside .next/standalone.
        const mirrorAbs = path.join(/*turbopackIgnore: true*/ getScriptsRoot(), mirrorFolder);
        // List BOTH sides (the remote through one find call, the local
        // through the recursive walk) — a side that cannot be listed
        // ends the sync before any planning, with the exact reason.
        const remoteListing = await listRemoteSyncDir(config, remoteDir);
        if (remoteListing.error) {
            return NextResponse.json(
                {ok: false, error: `The sync refused to start: ${remoteListing.error}`},
                {status: 502}
            );
        }
        let localList: SshSyncFileEntry[];
        try {
            localList = await walkMirrorFolder(mirrorAbs);
        } catch (err) {
            return NextResponse.json(
                {ok: false, error: `The local mirror folder could not be listed (${(err as Error).message}).`},
                {status: 500}
            );
        }
        // The baseline (last-sync manifest) — deletions and both-edited
        // conflicts are only ever judged against the recorded past.
        const baseline = await readSyncBaseline(mirrorAbs);
        const plan = PlanSshFileSync(remoteListing.entries, localList, baseline);
        const summary = summarizeSshSyncPlan(plan);
        const transfers = countSshSyncTransfers(summary);

        // The DRY RUN — the exact table, nothing moved.
        if (body.mode === "dry-run") {
            return NextResponse.json({
                ok: true,
                mode: "dry-run",
                remoteDir,
                mirrorFolder,
                summary,
                totalEntries: plan.length,
                entries: plan.slice(0, 300),
                truncated: plan.length > 300,
                message: transfers === 0
                    ? `Nothing to transfer — ${remoteDir} and the local mirror ${mirrorFolder}/ already match (${plural(summary.upToDate, "file")} in sync${summary.conflicts > 0 ? `, ${plural(summary.conflicts, "conflict")} left for you to resolve` : ""}).`
                    : `Dry run complete: ${plural(summary.downloads, "download")}, ${plural(summary.uploads, "upload")}, ${plural(summary.deleteRemote + summary.deleteLocal, "deletion")}, ${plural(summary.conflicts, "conflict")}. Nothing was transferred — type sync and press Apply to run them.`,
            });
        }

        // The APPLY — the typed confirmation gate comes first: no
        // "sync", no transfer, no exception.
        if (body.confirm !== "sync") {
            return NextResponse.json(
                {ok: false, error: `The apply gate refused: the confirmation box must contain exactly "sync" (it said ${JSON.stringify(body.confirm ?? "")}).`},
                {status: 400}
            );
        }
        const pending = plan.filter((entry) => (entry.direction !== "conflict" && entry.direction !== "up-to-date"));
        if (pending.length === 0) {
            return NextResponse.json({
                ok: true,
                mode: "apply",
                applied: 0,
                failed: 0,
                skipped: summary.conflicts + summary.upToDate,
                summary,
                results: [],
                message: `Nothing to apply — both sides already match (${plural(summary.upToDate, "file")} in sync${summary.conflicts > 0 ? `, ${plural(summary.conflicts, "conflict")} left for you to resolve` : ""}).`,
            });
        }
        // The EMPTY-LISTING GUARD — deletions planned while the listing
        // of the side that "lost" the files came back completely empty
        // and the baseline still records entries there is exactly what
        // a WRONG directory looks like: a typo must never become a wall
        // of removals, so the apply refuses and names itself (the dry
        // run still SHOWED the rows — honesty first, motion second).
        const remoteVanished = (summary.deleteLocal > 0 && remoteListing.entries.length === 0 && (baseline !== null && baseline.remote.length > 0));
        const localVanished = (summary.deleteRemote > 0 && localList.length === 0 && (baseline !== null && baseline.local.length > 0));
        if (remoteVanished || localVanished) {
            return NextResponse.json(
                {ok: false, error: `The apply refused: deletions are planned while one side's listing came back completely empty (the last-sync manifest still records files there) — a wrong directory would masquerade as a wall of deletions. Re-check the paths, or delete the mirror's ${SYNC_MANIFEST_NAME} file to restart a clean first sync.`},
                {status: 409}
            );
        }
        if (pending.length > SSH_SYNC_MAX_TRANSFERS) {
            return NextResponse.json(
                {ok: false, error: `The sync would move ${pending.length} files — the cap is ${SSH_SYNC_MAX_TRANSFERS} per apply. Sync a smaller remote directory or apply in batches.`},
                {status: 413}
            );
        }

        // Pass 1 — compose and validate every pending row's ABSOLUTE
        // paths before anything moves (a row whose path cannot be
        // safely argued into argv fails here with its exact reason
        // instead of surfacing as a mid-sync surprise).
        const results: {path: string; direction: string; ok: boolean; error?: string}[] = [];
        const executable: {entry: SshSyncPlanEntry; remoteAbs: string | null; localAbs: string | null}[] = [];
        for (const entry of pending) {
            const remoteAbs = remoteAbsForSyncPath(remoteDir, entry.path);
            const localAbs = localAbsForSyncPath(mirrorAbs, entry.path);
            const needsRemote = (entry.direction === "download" || entry.direction === "upload" || entry.direction === "delete-remote");
            const needsLocal = (entry.direction === "download" || entry.direction === "upload" || entry.direction === "delete-local");
            if ((needsRemote && !remoteAbs) || (needsLocal && !localAbs)) {
                results.push({
                    path: entry.path,
                    direction: entry.direction,
                    ok: false,
                    error: `the composed path "${remoteDir}/${entry.path}" carries characters this feature refuses to move (spaces, quotes, globs or traversal)`,
                });
                continue;
            }
            executable.push({entry, remoteAbs, localAbs});
        }

        // Pass 2 — one remote mkdir -p for every UPLOAD's missing parent
        // directory (scp refuses to invent them); a failure here fails
        // the upload rows with the exact reason, downloads still run.
        const uploadParents = [...new Set(executable
            .filter((item) => (item.entry.direction === "upload" && item.remoteAbs !== null))
            .map((item) => {
                const abs = item.remoteAbs ?? "";
                const parent = abs.slice(0, Math.max(abs.lastIndexOf("/"), 0));
                return parent === abs ? null : parent;
            })
            .filter((parent): parent is string => parent !== null))];
        let mkdirError: string | null = null;
        if (uploadParents.length > 0) {
            const mkdirRes = await runSshCapture("ssh", buildSshCommandArgs(config, buildSshMkdirCommand(uploadParents)));
            if (mkdirRes.spawnError) {
                mkdirError = `ssh is not available on this machine (${mkdirRes.spawnError})`;
            } else if (mkdirRes.code !== 0) {
                mkdirError = `the remote parent directories could not be created (ssh exited ${mkdirRes.code})${mkdirRes.stderr.trim() ? `: ${mkdirRes.stderr.trim()}` : ""}`;
            }
        }

        // Pass 3 — the transfers and deletions, one argv-based call per
        // row, every transfer with -p so the moved file KEEPS its mtime
        // (the idempotence contract: the next dry run sees both sides
        // as one and transfers nothing).
        for (const item of executable) {
            const {entry} = item;
            if (mkdirError !== null && entry.direction === "upload") {
                results.push({path: entry.path, direction: entry.direction, ok: false, error: mkdirError});
                continue;
            }
            if (entry.direction === "download" || entry.direction === "upload") {
                const localAbs = item.localAbs ?? "";
                const remoteAbs = item.remoteAbs ?? "";
                try {
                    await fs.mkdir(path.dirname(localAbs), {recursive: true});
                } catch (err) {
                    results.push({path: entry.path, direction: entry.direction, ok: false, error: `the local parent directory could not be created (${(err as Error).message})`});
                    continue;
                }
                const args = entry.direction === "download"
                    ? buildScpDownloadArgs(config, remoteAbs, localAbs, {preserveTimes: true})
                    : buildScpArgs(config, localAbs, remoteAbs, {preserveTimes: true});
                const res = await runSshCapture("scp", args);
                if (res.spawnError) {
                    results.push({path: entry.path, direction: entry.direction, ok: false, error: `scp is not available on this machine (${res.spawnError})`});
                } else if (res.code !== 0) {
                    results.push({path: entry.path, direction: entry.direction, ok: false, error: res.stderr.trim() || `scp exited ${res.code}`});
                } else {
                    results.push({path: entry.path, direction: entry.direction, ok: true});
                }
                continue;
            }
            if (entry.direction === "delete-remote") {
                const res = await runSshCapture("ssh", buildSshCommandArgs(config, buildSshRmCommand(item.remoteAbs ?? "")));
                if (res.spawnError) {
                    results.push({path: entry.path, direction: entry.direction, ok: false, error: `ssh is not available on this machine (${res.spawnError})`});
                } else if (res.code !== 0) {
                    results.push({path: entry.path, direction: entry.direction, ok: false, error: res.stderr.trim() || `the remote rm exited ${res.code}`});
                } else {
                    results.push({path: entry.path, direction: entry.direction, ok: true});
                }
                continue;
            }
            // delete-local — one contained removal inside the mirror.
            try {
                await fs.rm(item.localAbs ?? "", {force: true});
                results.push({path: entry.path, direction: entry.direction, ok: true});
            } catch (err) {
                results.push({path: entry.path, direction: entry.direction, ok: false, error: `the local file could not be removed (${(err as Error).message})`});
            }
        }

        // The post-apply state becomes the new baseline — but ONLY when
        // no conflict remains (writing a baseline over an unresolved
        // conflict would erase the evidence that made it one) and both
        // sides could still be listed.
        const applied = results.filter((row) => row.ok).length;
        const failed = results.length - applied;
        const freshRemote = await listRemoteSyncDir(config, remoteDir);
        let freshLocal: SshSyncFileEntry[] | null = null;
        try {
            freshLocal = await walkMirrorFolder(mirrorAbs);
        } catch {
            freshLocal = null;
        }
        let freshSummary = summary;
        let manifestNote = "";
        if (!freshRemote.error && freshLocal !== null) {
            const freshPlan = PlanSshFileSync(freshRemote.entries, freshLocal, baseline);
            freshSummary = summarizeSshSyncPlan(freshPlan);
            if (freshSummary.conflicts === 0) {
                try {
                    await writeSyncBaseline(mirrorAbs, {remote: freshRemote.entries, local: freshLocal});
                } catch (err) {
                    manifestNote = ` The last-sync manifest could not be saved (${(err as Error).message}) — the next dry run works from the older baseline.`;
                }
            } else {
                manifestNote = ` The last-sync manifest was left untouched: ${plural(freshSummary.conflicts, "conflict")} still need you to pick a side by hand.`;
            }
        } else {
            manifestNote = " The last-sync manifest was left untouched — a side could not be re-listed after the transfers.";
        }
        return NextResponse.json({
            ok: failed === 0,
            mode: "apply",
            applied,
            failed,
            skipped: summary.conflicts + summary.upToDate,
            summary: freshSummary,
            results,
            message: `Applied ${applied} of ${pending.length} planned transfer${pending.length === 1 ? "" : "s"}${failed > 0 ? `; ${failed} failed and each failure names its exact reason` : ""}. The fresh dry run shows ${plural(countSshSyncTransfers(freshSummary), "pending transfer")}.${manifestNote}`,
        });
    }

    return NextResponse.json(
        {ok: false, error: "Unknown action. Use test | run | upload | download | sync."},
        {status: 400}
    );
}
