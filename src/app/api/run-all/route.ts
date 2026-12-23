import {NextResponse} from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import {type ChildProcess, spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import {createRunTmpDir, deslugify, getScriptsRoot, listFigures, listFolders, slugify,} from "@/lib/scripts";
import {wrapScript} from "@/lib/python-prelude";
import {findInterpreter} from "@/lib/python-interpreter";
import {runMeta, runningChildren, stopRequested} from "@/lib/run-registry";
import {appendRunJournal} from "@/lib/run-journal";
// the timeout-marker line — byte-identical to the one /api/run stamps
// (sniffed downstream by src/lib/run-format.ts's isTimeoutRun).
import {runTimeoutMarkerLine} from "@/lib/run-format";
// the batch runs EVERY runnable language — python keeps its
// full pipeline; every other kind routes through the runtime registry
// (node / tsx / MATLAB / Octave / Rscript / bash / java / gcc / g++ /
// ruby / php / go), same as POST /api/run.
import {runLanguageForFile} from "@/lib/run-languages";
import {resolveLanguageRun} from "@/lib/language-runtimes";
// platform-aware inline `-c` limit — Windows caps the whole
// CreateProcess command line at 32 767 chars (ENAMETOOLONG /
// uv_spawn error); large wrapped scripts run from a temp file instead.
import {MAX_INLINE_SCRIPT_BYTES} from "@/lib/spawn-limits";
// the pure dependency-graph scheduler — queued python files' local
// imports become edges, the edges become TOPOLOGICAL WAVES (a file
// starts only after its dependencies finished; independent files still
// saturate the bounded pool; cycles fall back to queue order and are
// reported honestly).
import {ExtractRunOrderEdges, ScheduleRunOrder, type RunOrderFile} from "@/lib/run-order";

/**
 * POST /api/run-all (Server-Sent Events stream)
 *
 * Body: { folder: <slug>, sub?: <relative subfolder> }
 *
 * this route used to run every.py file in the
 * folder strictly sequentially and return ONE unbuffered JSON response
 * after the last file finished — the dynamic probe measured 40.6 s of
 * blank waiting for twenty ~2 s scripts, the batch could not be stopped,
 * and the children were never registered with /api/stop. It then:
 * - streams per-file results as SSE events (file-start / file-end),
 * so the batch dialog fills in progressively like /api/run does;
 * - registers each child in the shared run registry under the batch
 * runId AND a per-file runId, so /api/stop can cancel the batch;
 * - caps the folder size (a runaway 500-file folder can no longer
 * hold the connection open for hours).
 *
 *: the batch no longer filters to.py — EVERY runnable file in
 * the folder runs, each with its own language runtime:
 * -.py keeps the full Python pipeline (prelude, figure capture,
 * variables/dataframes written into the run temp dir);
 * -.js /.ts /.m /.R /.sh /.java /.c /.cpp /.rb /.php /.go
 * resolve a RUNTIME PLAN through the registry — a missing runtime
 * marks just THAT file failed with the install hint (the batch
 * keeps going), C/C++ compile first and stream the compiler's
 * diagnostics on failure.
 *
 * Events emitted:
 * data: {"type":"start","batchId":"...","folder":"...","total":N}
 * data: {"type":"file-start","file":"...","index":i,"total":N}
 * data: {"type":"file-end","result":{...BatchResult...}}
 * data: {"type":"dep-cycle","cycle":[...],"fallback":[...]}
 *   (dependency-graph execution: each import CYCLE among the queued
 *   python files, logged honestly, plus the files that fell back to
 *   queue order because of it)
 * data: {"type":"end","totalMs":N,"passCount":N,"failCount":N,"stopped":bool}
 * data: {"type":"error","message":"..."} (bad request / not found)
 *
 * DEPENDENCY-ORDERED SCHEDULING: before the pool starts, the queued
 * PYTHON files' local imports (sibling files in the same folder root)
 * become dependency edges and the queue becomes TOPOLOGICAL WAVES — a
 * file runs only after its dependencies finished, while the
 * dependency-free files (all non-Python files included) still fill the
 * bounded pool in parallel. A CYCLE cannot be topologically scheduled:
 * the involved files fall back to QUEUE ORDER (one final wave) and the
 * cycle itself is streamed as dep-cycle events + the end event's
 * depCycles field.
 *
 * Each per-file child ALSO registers runMeta (label = the file, kind
 * "run-all", truthful startedAt) so the Run Queue (/api/run/queue)
 * shows real rows instead of "Background run" / startedAt 0 — and a
 * per-file hard timeout now stamps the SAME stderr marker /api/run
 * uses (plus a timedOut flag on the result), so downstream history
 * shows "Timed out" instead of the misleading "Stopped".
 */
export const runtime = "nodejs";
// SSE: do not buffer the response.
export const dynamic = "force-dynamic";

const MAX_OUTPUT_BYTES = 200_000; // 200 KB per file (batch is more tolerant)
const TIMEOUT_MS = 60_000;
/** Hard cap on batch size. */
const MAX_BATCH_FILES = 50;
/** BOUNDED-PARALLEL EXECUTION — the batch runs MIN(MAX_PARALLEL, files)
 *  files at once instead of strictly one-after-another ("bounded-
 *  parallel run-all (worker pool) instead of sequential batch
 *  execution"): a folder of twenty ~2 s scripts spends its wall time in
 *  2s*ceil(20/4) ≈ 10 s, not 40 s of serial waiting. The bound stays
 *  SMALL on purpose — each parallel file is a real spawned runtime with
 *  its own output caps and temp dir, and a herd of 20 concurrent
 *  interpreters on a laptop thrashes harder than it parallelizes.
 *  Overridable with APP_RUN_ALL_CONCURRENCY (clamped to [1, 8]; the
 *  default 4 keeps a quad-core dev box busy without starving the
 *  primary run). */
const MAX_PARALLEL_DEFAULT = 4;
const MAX_PARALLEL_CEILING = 8;
const MAX_PARALLEL = (() => {
    const raw = Number(process.env.APP_RUN_ALL_CONCURRENCY);
    if (!Number.isFinite(raw) || raw < 1) return MAX_PARALLEL_DEFAULT;
    return Math.min(MAX_PARALLEL_CEILING, Math.max(1, Math.floor(raw)));
})();
/** The registry key every batch child ALSO registers under, so the
 *  batch's own cancel/end paths can sweep ALL live children of the
 *  batch (with parallel children the old single `runningChildren.set
 *  (batchId, child)` entry held only the LAST spawn — the rest were
 *  unreachable for the sweep and kept running as orphans). */
const batchChildKey = (batchId: string, runId: string) => `${batchId}#${runId}`;

interface BatchResult {
    file: string;
    fileSlug: string;
    runId: string;
    ok: boolean;
    exitCode: number;
    durationMs: number;
    stdout: string;
    stderr: string;
    truncated: boolean;
    killed: boolean;
    /** True when THIS file died by the batch's hard timeout (not by a
     * user stop) — the explicit flag the client's history/cache copies,
     * alongside the stderr marker below. */
    timedOut: boolean;
    figures: string[];
    figureUrls: { url: string; name: string }[];
    stdoutBytes: number;
    stderrBytes: number;
    interpreter?: string;
    /** which language runtime ran (or tried to run) the file. */
    language?: string;
}

/** Shared spawn-and-collect machinery for the batch: registers the
 * child under the per-file AND batch ids, caps output, kills at the
 * timeout. `launch` builds the ChildProcess (python -c / temp file /
 * runtime plan command). `meta` carries the display info for the Run
 * Queue (label + interpreter) — see the runMeta.set below. */
function collectChild(
    runId: string,
    batchId: string,
    started: number,
    meta: { label: string; interpreter?: string },
    launch: () => ChildProcess,
    onStdout: (text: string) => void,
    onStderr: (text: string) => void
): Promise<{ code: number | null; killed: boolean; truncated: boolean; timedOut: boolean }> {
    let stdoutBytes = 0;
    let stderrBytes = 0;
    let truncated = false;
    let killed = false;
    let timedOut = false;
    return new Promise((resolve) => {
        let child: ChildProcess;
        try {
            child = launch();
        } catch (err) {
            // Spawn-level failure (ENOENT etc.) — surfaces as stderr via the
            // caller's onStderr hook.
            onStderr(`Failed to launch: ${(err as Error).message}\n`);
            resolve({code: -1, killed, truncated, timedOut});
            return;
        }
        // register the child under BOTH ids so /api/stop
        // (which knows the per-file id) and any per-file lookup can cancel
        // it, PLUS the composite batch key so the batch's cancel/end sweep
        // reaches EVERY live child of the batch (parallel batches have
        // several at once — a single batchId entry would hold only the
        // last spawn).
        runningChildren.set(runId, child);
        runningChildren.set(batchChildKey(batchId, runId), child);
        // (Run Queue): batch children used to register ONLY the
        // child process, so /api/run/queue listed them as label "Background
        // run", kind "run", startedAt 0 → durationMs 0. Mirror api/run/
        // route.ts:165 — truthful label, kind "run-all" (the registry kind
        // that existed but was never assigned) and the accurate startedAt.
        runMeta.set(runId, {
            label: meta.label,
            kind: "run-all",
            startedAt: started,
            pid: child.pid,
            ...(meta.interpreter ? {interpreter: meta.interpreter} : {}),
        });
        const timeoutHandle = setTimeout(() => {
            killed = true;
            timedOut = true;
            // Stopped vs Timed out: the batch's hard 60 s
            // SIGKILL used to emit NO marker, so the client could not tell a
            // timeout from a stop and the history showed "Stopped". Stamp
            // the SAME stderr line /api/run stamps right before the kill —
            // flushed through the caller's onStderr accumulator, so it lands
            // in this file's BatchResult.stderr (the per-file SSE "end"
            // payload) — plus the explicit timedOut flag on the result.
            onStderr(runTimeoutMarkerLine(TIMEOUT_MS));
            try {
                child.kill("SIGKILL");
            } catch { /* dead */
            }
        }, TIMEOUT_MS);
        const cleanup = () => {
            clearTimeout(timeoutHandle);
            runningChildren.delete(runId);
            runningChildren.delete(batchChildKey(batchId, runId));
            // mirror api/run/route.ts's finalize cleanup — the meta entry must
            // not outlive the child (the Run Queue would list a dead run).
            runMeta.delete(runId);
            // NOTE: the batchId entry is deleted by the batch loop when the
            // whole batch finishes (the next file re-registers it).
        };
        child.stdout?.on("data", (chunk: Buffer) => {
            const text = chunk.toString("utf-8");
            stdoutBytes += Buffer.byteLength(text, "utf-8");
            if (stdoutBytes > MAX_OUTPUT_BYTES) {
                truncated = true;
                return;
            }
            onStdout(text);
        });
        child.stderr?.on("data", (chunk: Buffer) => {
            const text = chunk.toString("utf-8");
            stderrBytes += Buffer.byteLength(text, "utf-8");
            if (stderrBytes > MAX_OUTPUT_BYTES) {
                truncated = true;
                return;
            }
            onStderr(text);
        });
        child.on("close", (code) => {
            cleanup();
            resolve({code, killed, truncated, timedOut});
        });
        child.on("error", (err: Error) => {
            cleanup();
            onStderr(`Failed to launch: ${err.message}\n`);
            resolve({code: -1, killed, truncated, timedOut});
        });
    });
}

/** Run a single file, emitting its BatchResult. Registers the child in
 *  the run registry (per-file runId) so /api/stop can kill it.
 * `language` routes python → the prelude pipeline; every
 *  other language → the runtime registry (resolveLanguageRun). */
async function runOne(
    folderName: string,
    fileName: string,
    batchId: string,
    language: string
): Promise<BatchResult> {
    const absPath = path.join(getScriptsRoot(), folderName, fileName);
    const userSource = await fs.readFile(absPath, "utf-8");
    const runId = randomUUID();
    const runTmpDir = await createRunTmpDir(runId);
    const started = Date.now();
    let stdoutBuf = "";
    let stderrBuf = "";

    const base = (over: Partial<BatchResult> = {}): BatchResult => ({
        file: fileName,
        fileSlug: slugify(fileName),
        runId,
        ok: false,
        exitCode: -1,
        durationMs: Date.now() - started,
        stdout: stdoutBuf,
        stderr: stderrBuf,
        truncated: false,
        killed: false,
        timedOut: false,
        figures: [],
        figureUrls: [],
        stdoutBytes: Buffer.byteLength(stdoutBuf, "utf-8"),
        stderrBytes: Buffer.byteLength(stderrBuf, "utf-8"),
        language,
        ...over,
    });

    // ── the NON-PYTHON languages (runtime registry) ─────────
    if (language !== "python") {
        const cwd = path.dirname(absPath);
        const resolvedRun = await resolveLanguageRun(language, absPath, [], cwd, runTmpDir);
        if (!resolvedRun.plan) {
            // Missing runtime — THIS file fails with the install hint; the
            // batch keeps going so the hint is visible per file.
            return base({
                stderr: `${resolvedRun.installHint ?? `No runtime found for language "${language}".`}\n`,
                interpreter: language,
            });
        }
        const plan = resolvedRun.plan;

        // C / C++: compile first; the compiler's diagnostics stream into
        // the file's stderr on failure.
        if (plan.compile && plan.runCompiled) {
            const compileResult = await new Promise<{ ok: boolean; output: string }>((resolveP) => {
                let out = "";
                try {
                    const cc = spawn(plan.compile!.command, plan.compile!.argv, {
                        cwd,
                        stdio: ["ignore", "pipe", "pipe"]
                    });
                    cc.stdout?.on("data", (d: Buffer) => (out += d.toString()));
                    cc.stderr?.on("data", (d: Buffer) => (out += d.toString()));
                    cc.on("error", (err) => resolveP({ok: false, output: out + String(err.message)}));
                    cc.on("close", (code) => resolveP({ok: code === 0, output: out}));
                } catch (err) {
                    resolveP({ok: false, output: String((err as Error).message)});
                }
            });
            if (!compileResult.ok) {
                return base({
                    stderr: stderrBuf + (compileResult.output || "compilation failed") + "\n",
                    interpreter: plan.command
                });
            }
        }

        const command = plan.runCompiled ? plan.runCompiled.command : plan.command;
        const argv = plan.runCompiled ? plan.runCompiled.argv : plan.argv;
        const outcome = await collectChild(
            runId,
            batchId,
            started,
            // Run Queue display meta — label = folder/file (mirrors
            // api/run/route.ts:165), interpreter = the resolved command.
            {label: `${folderName}/${fileName}`, interpreter: command},
            () => spawn(command, argv, {cwd, env: {...process.env}, stdio: ["ignore", "pipe", "pipe"]}),
            (t) => {
                stdoutBuf += t;
            },
            (t) => {
                stderrBuf += t;
            }
        );
        return base({
            ok: !outcome.killed && outcome.code === 0,
            exitCode: outcome.code ?? (outcome.killed ? -1 : 0),
            killed: outcome.killed,
            truncated: outcome.truncated,
            timedOut: outcome.timedOut,
            interpreter: command,
        });
    }

    // ── The Python pipeline (unchanged) ───────────────────────────────
    const wrapped = wrapScript(userSource, runTmpDir, {
        inspectVariables: true,
        captureDataframes: true,
        // Real path → __file__ / tracebacks point at the actual file.
        scriptPath: absPath,
    });
    const interpreter = await findInterpreter();

    // platform-aware `-c` guard — Windows caps the whole
    // CreateProcess command line at 32 767 chars, so an oversized
    // wrapped script (prelude alone is ~11.5 KB) fails with
    // ENAMETOOLONG / uv_spawn. Large payloads run from a temp file.
    let argv: string[];
    if (Buffer.byteLength(wrapped, "utf-8") <= MAX_INLINE_SCRIPT_BYTES) {
        argv = ["-c", wrapped];
    } else {
        const scriptPath = path.join(runTmpDir, "__wrapped_script__.py");
        await fs.writeFile(scriptPath, wrapped, "utf-8");
        argv = [scriptPath];
    }

    const outcome = await collectChild(
        runId,
        batchId,
        started,
        // Run Queue display meta — label = folder/file (mirrors
        // api/run/route.ts:703), interpreter = the Python interpreter.
        {label: `${folderName}/${fileName}`, interpreter},
        () =>
            spawn(interpreter, argv, {
                cwd: path.dirname(absPath),
                env: {
                    ...process.env,
                    MPLBACKEND: "Agg",
                    PYTHONUNBUFFERED: "1",
                    PYTHONIOENCODING: "utf-8",
                    STATCOMP_RUN_TMP_DIR: runTmpDir,
                    STATCOMP_RUN_ID: runId,
                },
                stdio: ["ignore", "pipe", "pipe"],
            }),
        (t) => {
            stdoutBuf += t;
        },
        (t) => {
            stderrBuf += t;
        }
    );

    const figures = await listFigures(runTmpDir);
    const figureUrls = figures.map((name) => ({
        url: `/api/figure/${encodeURIComponent(runId)}/${encodeURIComponent(name)}`,
        name,
    }));
    return {
        file: fileName,
        fileSlug: slugify(fileName),
        runId,
        ok: !outcome.killed && outcome.code === 0,
        exitCode: outcome.code ?? (outcome.killed ? -1 : 0),
        durationMs: Date.now() - started,
        stdout: stdoutBuf,
        stderr: stderrBuf,
        truncated: outcome.truncated,
        killed: outcome.killed,
        timedOut: outcome.timedOut,
        figures,
        figureUrls,
        stdoutBytes: Buffer.byteLength(stdoutBuf, "utf-8"),
        stderrBytes: Buffer.byteLength(stderrBuf, "utf-8"),
        interpreter,
        language: "python",
    };
}

export async function POST(request: Request) {
    let body: { folder?: string; sub?: string };
    try {
        body = await request.json();
    } catch {
        return NextResponse.json({error: "Invalid JSON body."}, {status: 400});
    }

    const {folder: folderSlug} = body;
    if (!folderSlug) {
        return NextResponse.json(
            {error: "Body must include 'folder'."},
            {status: 400}
        );
    }

    const folderName = deslugify(folderSlug);
    if (!folderName) {
        return NextResponse.json(
            {error: "Invalid folder slug."},
            {status: 400}
        );
    }

    // Find the folder in the live filesystem.
    const folders = await listFolders();
    const folder = folders.find(
        (c) => c.slug === folderSlug || c.name === folderName
    );
    if (!folder) {
        return NextResponse.json(
            {error: `Folder "${folderName}" not found.`},
            {status: 404}
        );
    }
    if (folder.files.length === 0) {
        return NextResponse.json({
            folder: folder.name,
            folderSlug: slugify(folder.name),
            results: [],
            totalMs: 0,
            passCount: 0,
            failCount: 0,
            message: "Folder is empty.",
        });
    }
    //
    // main folder — same options, just nested"): an optional `sub` (a
    // relative folder path INSIDE the folder) scopes the batch to that
    // SUBFOLDER only — files in the folder root, sibling subfolders and
    // deeper descendants of other branches are excluded. Sanitized with
    // the same guard /api/folder-delete uses.
    const cleanSub = (body.sub ?? "").trim();
    if (cleanSub && (
        cleanSub.includes("..") || cleanSub.includes("\\") ||
        cleanSub.startsWith("/") || cleanSub.endsWith("/") ||
        cleanSub.split("/").some((seg) => !seg || seg.startsWith("."))
    )) {
        return NextResponse.json({error: "Invalid sub-folder path."}, {status: 400});
    }
    //
    // work"): the batch takes EVERY runnable file — python keeps the
    // legacy `.py`/`.pyw` name fallback for entries with an unknown kind,
    // and each non-python kind resolves through the shared
    // runLanguageForFile table (the SAME one the Run button, the tree
    // badges and the confirm dialog use, so all counts agree). A folder
    // holding many kinds of files still only runs the runnable ones — a
    // PDF or a .csv is skipped exactly like before.
    // with `sub` set, only the runnable files INSIDE that
    // subfolder (directly or in deeper descendants) are kept.
    const runnableFiles = folder.files.filter(
        (f) =>
            runLanguageForFile(f.kind, f.name) !== undefined &&
            (!cleanSub ||
                (f.dir ?? "") === cleanSub ||
                (f.dir ?? "").startsWith(cleanSub + "/"))
    );
    if (runnableFiles.length === 0) {
        return NextResponse.json({
            folder: folder.name,
            folderSlug: slugify(folder.name),
            ...(cleanSub ? {sub: cleanSub} : {}),
            results: [],
            totalMs: 0,
            passCount: 0,
            failCount: 0,
            message: cleanSub
                ? `No runnable scripts in "${cleanSub}".`
                : "No runnable scripts in this folder.",
        });
    }
    // cap the batch size — an oversized folder used to
    // hold a single unbuffered response open for hours.
    if (runnableFiles.length > MAX_BATCH_FILES) {
        return NextResponse.json(
            {
                error: `Folder has ${runnableFiles.length} runnable scripts; the batch limit is ${MAX_BATCH_FILES}. Run them in smaller groups.`,
            },
            {status: 413}
        );
    }

    const batchId = randomUUID();
    const started = Date.now();
    const encoder = new TextEncoder();

    // ── DEPENDENCY GRAPH SCHEDULING ──────────────────────
    // The queued PYTHON files' local imports (sibling files inside the
    // same folder root) become edges and the queue becomes topological
    // WAVES (lib/run-order.ts): a file runs only after its dependencies
    // finished; independent files — every non-Python file included —
    // keep queue order inside wave 0 and still saturate the bounded
    // pool. A cycle falls back to queue order for the involved files
    // and is reported honestly (dep-cycle events + the end event's
    // depCycles). Reading the python sources here (bounded by
    // MAX_BATCH_FILES) doubles as the freshness probe runOne relies on.
    const batchEntryName = (f: (typeof runnableFiles)[number]) => f.path ?? f.name;
    const orderFiles: RunOrderFile[] = [];
    for (const f of runnableFiles) {
        const lang = runLanguageForFile(f.kind, f.name) ?? "python";
        let source = "";
        if (lang === "python") {
            try {
                source = await fs.readFile(path.join(getScriptsRoot(), folder.name, batchEntryName(f)), "utf-8");
            } catch {
                source = ""; // vanished / unreadable — no edges; runOne fails it honestly.
            }
        }
        orderFiles.push({name: batchEntryName(f), python: lang === "python", source});
    }
    const depEdges = ExtractRunOrderEdges(orderFiles);
    const depPlan = ScheduleRunOrder(orderFiles.map((f) => f.name), depEdges);

    const stream = new ReadableStream({
        async start(controller) {
            let streamClosed = false;
            const send = (obj: Record<string, unknown>) => {
                if (streamClosed) return;
                try {
                    controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
                } catch {
                    streamClosed = true;
                }
            };

            send({
                type: "start",
                batchId,
                folder: folder.name,
                folderSlug: slugify(folder.name),
                ...(cleanSub ? {sub: cleanSub} : {}),
                total: runnableFiles.length,
            });

            // (Run Queue): the batchId is registered in
            // runningChildren for every per-file child, but carried NO meta —
            // the queue row showed "Background run" / startedAt 0. Give the
            // batch its own truthful entry (the label shape /api/run/queue
            // documents: "Run all — Folder"), cleaned up when the batch ends
            // or the stream cancels.
            runMeta.set(batchId, {
                label: `Run all — ${folder.name}${cleanSub ? `/${cleanSub}` : ""}`,
                kind: "run-all",
                startedAt: started,
            });

            const results: BatchResult[] = [];
            // ── DEPENDENCY-ORDERED, BOUNDED-PARALLEL POOL ─────────────────────────
            // The queue became topological WAVES (lib/run-order.ts): wave
            // k+1 starts only after wave k fully finished, so a file NEVER
            // runs before the sibling it imports; within a wave — wave 0
            // holds every dependency-free file, non-Python files included
            // in queue order — MIN(MAX_PARALLEL, wave) workers pull the
            // next file off the shared cursor exactly like the old pool, so
            // the batch dialog still fills in COMPLETION order (the honest
            // progressive view of a parallel batch). A stop request stops
            // every worker's scheduling; the sweep below kills the
            // still-running children.
            const fileByName = new Map(runnableFiles.map((f) => [f.path ?? f.name, f] as const));
            const scheduleIndex = new Map(depPlan.order.map((n, i) => [n, i] as const));
            // CYCLES — logged honestly, BEFORE the fallback wave runs: one
            // dep-cycle SSE event per cycle, each naming the files that fall
            // back to queue order because of it (the end event repeats the
            // full list in its depCycles field).
            for (const cycle of depPlan.cycles) {
                send({type: "dep-cycle", cycle, fallback: depPlan.fallback});
            }
            const runScheduledFile = async (file: (typeof runnableFiles)[number], fileIndex: number): Promise<void> => {
                {
                    send({type: "file-start", file: file.name, index: fileIndex, total: runnableFiles.length});
                    // nested files carry their relative path in
                    // `path` (their `name` is just the basename) — resolving via
                    // the basename used to ENOENT on every subfolder file.
                    const language = runLanguageForFile(file.kind, file.name) ?? "python";
                    // LOOP-BODY GUARD: runOne reads the file, mkdirs the run
                    // tmp dir and spawns — ANY of that can throw (the file
                    // vanished between listing and run, ENOENT, a spawn
                    // rejection). Unhandled, the throw rejected start() itself:
                    // the SSE stream died with NO end event, the client saw a
                    // truncated batch, and the runningChildren/runMeta entries
                    // under this batchId leaked forever (a phantom Run Queue
                    // row /api/stop could still act on). One failing file now
                    // reports as its own failed result and the batch continues;
                    // the registry cleanup below always runs.
                    let result: BatchResult;
                    try {
                        result = await runOne(folder.name, file.path ?? file.name, batchId, language);
                    } catch (err) {
                        const fileName = file.path ?? file.name;
                        result = {
                            file: fileName,
                            fileSlug: slugify(fileName),
                            runId: randomUUID(),
                            ok: false,
                            exitCode: -1,
                            durationMs: 0,
                            stdout: "",
                            stderr: `batch scheduler: file failed to run — ${(err as Error)?.message ?? String(err)}`,
                            truncated: false,
                            killed: false,
                            timedOut: false,
                            figures: [],
                            figureUrls: [],
                            stdoutBytes: 0,
                            stderrBytes: 0,
                            language,
                        };
                    }
                    results.push(result);
                    send({type: "file-end", result});
                    // The structured run metadata journal — one JSON line
                    // per finished file-run (.praxam/runs.jsonl), same
                    // shape the primary run route writes. Fire-and-forget
                    // and best-effort (see lib/run-journal.ts).
                    void appendRunJournal({
                        At: Date.now(),
                        Kind: "run-all",
                        File: `${folder.name}/${result.file}`,
                        Language: result.language ?? "python",
                        Interpreter: result.interpreter,
                        Ok: result.ok,
                        ExitCode: result.exitCode,
                        DurationMs: result.durationMs,
                        TimedOut: result.timedOut,
                        Stopped: result.killed && !result.timedOut,
                        StdoutBytes: result.stdoutBytes,
                        StderrBytes: result.stderrBytes,
                        Figures: result.figures.length,
                    });
                }
            };
            for (let w = 0; w < depPlan.waves.length; w++) {
                if (stopRequested.has(batchId)) break;
                const wave = depPlan.waves[w]!;
                let waveCursor = 0;
                const runWaveWorker = async (): Promise<void> => {
                    while (true) {
                        // Claim the next file in THIS wave (single cursor,
                        // no double claims).
                        const i = waveCursor;
                        if (i >= wave.length) return;
                        waveCursor = i + 1;
                        // Stop requested for the batch → stop scheduling
                        // new files (the sweep kills the running children).
                        if (stopRequested.has(batchId)) return;
                        const name = wave[i]!;
                        const file = fileByName.get(name);
                        // A wave entry missing from the queue is scheduler
                        // noise — skip it instead of crashing the batch.
                        if (!file) continue;
                        await runScheduledFile(file, scheduleIndex.get(name) ?? i);
                    }
                };
                // Launch the wave's pool — MIN(concurrency, wave size)
                // workers saturate the bound within the wave.
                const workerCount = Math.min(MAX_PARALLEL, wave.length);
                await Promise.all(Array.from({length: workerCount}, () => runWaveWorker()));
            }

            const stopped = stopRequested.has(batchId);
            // Sweep EVERY composite-registered child of the batch (a stop
            // request or a normal end both clear stragglers; with the
            // sequential loop the single batchId delete covered the only
            // child, the pool needs the scan).
            for (const key of Array.from(runningChildren.keys())) {
                if (!key.startsWith(`${batchId}#`)) continue;
                const child = runningChildren.get(key);
                try {
                    if (stopped) child?.kill("SIGKILL");
                } catch { /* dead */
                }
                runningChildren.delete(key);
            }
            runningChildren.delete(batchId);
            runMeta.delete(batchId);
            stopRequested.delete(batchId);

            send({
                type: "end",
                totalMs: Date.now() - started,
                passCount: results.filter((r) => r.ok).length,
                failCount: results.filter((r) => !r.ok).length,
                stopped,
                results,
                // The dependency-graph execution's honest report — every
                // import cycle the scheduler hit (empty for a clean DAG;
                // already streamed live as dep-cycle events).
                depCycles: depPlan.cycles,
            });
            try {
                controller.close();
            } catch { /* already closed */
            }
        },
        cancel() {
            // Client disconnected — kill EVERY child running under the
            // batch (the composite keys cover the whole pool) and drop the
            // registry entries.
            for (const key of Array.from(runningChildren.keys())) {
                if (!key.startsWith(`${batchId}#`)) continue;
                const child = runningChildren.get(key);
                try {
                    child?.kill("SIGKILL");
                } catch { /* dead */
                }
                runningChildren.delete(key);
            }
            const child = runningChildren.get(batchId);
            try {
                child?.kill("SIGKILL");
            } catch { /* dead */
            }
            runningChildren.delete(batchId);
            runMeta.delete(batchId);
            stopRequested.add(batchId); // stops every worker from scheduling more
        },
    });

    return new Response(stream, {
        headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            // Disable proxy buffering for SSE.
            "X-Accel-Buffering": "no",
        },
    });
}
