import {NextRequest} from "next/server";
import path from "node:path";
import {type ChildProcess, spawn} from "node:child_process";
import {getScriptsRoot, resolveScriptPath} from "@/lib/scripts";
import {workspaceTrustGate} from "@/lib/server-trust";
import {isNodeDebuggableFileName, parseInspectorWsUrl} from "@/lib/node-inspector";
import {killChildGroup} from "@/lib/term-sessions";

/**
 * POST /api/debug/node — the EXPERIMENTAL "Debug With Node" launcher.
 *
 * This route is a LAUNCHER, not a debugger: it spawns
 * `node --inspect-brk=0 <file>` (port 0 = auto-pick), captures the
 * inspector banner node prints on stderr, and hands the client the
 * WebSocket URL so the user can attach Chrome DevTools
 * (chrome://inspect → "Open dedicated DevTools for Node") or any other
 * CDP client. No CDP protocol is spoken here.
 *
 * Three POST shapes:
 *
 *   {action: "start", folder: <slug>, file: <slug>}
 *     → {ok: true, wsUrl, pid, file}   (waits ≤5 s for the banner)
 *     → {ok: false, error}             (404 outside the scripts root,
 *                                       400 for non-.js/.mjs/.cjs,
 *                                       504 when the banner never came)
 *
 *   {action: "stop"}   → {ok: true}    (kills the process group)
 *   {action: "status"} → {ok: true, running, wsUrl?, pid?, file?}
 *
 * ── Session registry ───────────────────────────────────────────────
 * A single module-level session (the local, single-user IDE runs one
 * server process; two competing inspector sessions would only confuse
 * the user). START replaces any live session; the child's exit
 * (or "stop") clears it. POSIX children spawn DETACHED so they lead
 * their own process group — killChildGroup then reaches node AND any
 * grandchild it spawned, the same contract the terminal sessions use.
 */

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** How long START waits for node's "Debugger listening on ws://…" banner. */
const INSPECTOR_TIMEOUT_MS = 5_000;

interface NodeDebugSession {
    child: ChildProcess;
    /** The inspector WebSocket URL extracted from the banner. */
    wsUrl: string;
    pid: number | null;
    /** Display file name (basename). */
    file: string;
    startedAt: number;
    /** True once the child exited — the registry entry clears then. */
    exited: boolean;
}

/** The single in-memory session. */
let session: NodeDebugSession | null = null;

function json(obj: Record<string, unknown>, status = 200): Response {
    return new Response(JSON.stringify(obj), {
        status,
        headers: {"Content-Type": "application/json"},
    });
}

/** Kill the live session's whole process group (idempotent). */
function stopSession(): void {
    const s = session;
    session = null;
    if (!s) return;
    s.exited = true;
    try {
        killChildGroup(s.child, "SIGTERM");
    } catch {
        /* already dead */
    }
}

export async function POST(request: NextRequest) {
    // #90 — server-side workspace-trust gate (fail-open mirror): the
    // start action spawns node --inspect-brk; an explicitly declined
    // workspace gets a 403 (status/stop are gated with it — a
    // restricted workspace must not drive a debugger at all).
    const trustGate = workspaceTrustGate(getScriptsRoot());
    if (trustGate) return trustGate;
    let body: {action?: unknown; folder?: unknown; file?: unknown};
    try {
        body = await request.json();
    } catch {
        return json({ok: false, error: "Invalid JSON body."}, 400);
    }
    const action = typeof body.action === "string" ? body.action : "";

    // ── status ──────────────────────────────────────────────────────
    if (action === "status") {
        const s = session;
        return json({
            ok: true,
            running: !!s && !s.exited,
            ...(s ? {wsUrl: s.wsUrl, pid: s.pid, file: s.file} : {}),
        });
    }

    // ── stop ────────────────────────────────────────────────────────
    if (action === "stop") {
        stopSession();
        return json({ok: true});
    }

    // ── start ───────────────────────────────────────────────────────
    if (action === "start") {
        const folder = typeof body.folder === "string" ? body.folder : "";
        const file = typeof body.file === "string" ? body.file : "";
        if (!folder || !file) {
            return json({ok: false, error: "Body must include 'folder' and 'file' slugs."}, 400);
        }
        // Path-safety resolution — the same resolveScriptPath contract
        // every execution route uses (inside the scripts root, must
        // exist, must be a file). anyKind: the launcher is for .js /
        // .mjs / .cjs files.
        const resolved = await resolveScriptPath(folder, file, {anyKind: true});
        if (!resolved) {
            return json({ok: false, error: "File not found inside the scripts root."}, 404);
        }
        if (!isNodeDebuggableFileName(resolved.fileName)) {
            return json(
                {ok: false, error: "Only .js / .mjs / .cjs files can be debugged with Node (JSX needs a transpiler)."},
                400
            );
        }

        // One session at a time — starting a new launch replaces the old.
        stopSession();

        let child: ChildProcess;
        try {
            // TURBOPACK — the literal "node" spawn used to trip the
            // bundler's request analysis ("Can't resolve
            // ('--inspect-brk=0' | <dynamic>)"); the ignore marker opts
            // the spawn out of bundling — the binary resolves at RUNTIME
            // from PATH (the same contract term-sessions.ts uses).
            child = spawn(
                /*turbopackIgnore: true*/ "node",
                // ARGUMENT ARRAY — never a shell string (the Windows
                // contract every spawn here follows).
                ["--inspect-brk=0", resolved.absPath],
                {
                    cwd: path.dirname(resolved.absPath),
                    stdio: ["pipe", "pipe", "pipe"],
                    // POSIX: own process group so stop reaches the whole
                    // tree; Windows falls back to child.kill inside
                    // killChildGroup.
                    detached: process.platform !== "win32",
                }
            );
        } catch (err) {
            return json({ok: false, error: `Failed to launch node: ${(err as Error).message}`}, 500);
        }

        // The banner lands on stderr; keep a bounded ACCUMULATED tail so
        // a banner split across chunk boundaries still parses, and the
        // timeout error can show WHY nothing came.
        let bannerBuf = "";
        const appendErr = (chunk: Buffer) => {
            bannerBuf = (bannerBuf + chunk.toString("utf-8")).slice(-4000);
        };
        child.stderr?.on("data", appendErr);
        child.stdout?.on("data", appendErr);

        const wsUrl = await new Promise<string | null>((resolve) => {
            let settled = false;
            const finish = (url: string | null) => {
                if (settled) return;
                settled = true;
                clearTimeout(timer);
                child.stderr?.off("data", onChunk);
                child.stdout?.off("data", onChunk);
                child.off("close", onClose);
                child.off("error", onError);
                // BANNER-TAIL LEAK — finish() detached the banner-wait's
                // listeners but NOT appendErr, so the 4 KB accumulated-tail
                // collector stayed attached to BOTH streams for the whole
                // debug session; nothing needs the LIVE tail after settle
                // (the 504 path below reads bannerBuf, which keeps what
                // already accumulated — detaching ≠ clearing), so the
                // listener only burned CPU per chunk. Detach it with the rest.
                child.stderr?.off("data", appendErr);
                child.stdout?.off("data", appendErr);
                resolve(url);
            };
            const onChunk = () => {
                const url = parseInspectorWsUrl(bannerBuf);
                if (url) finish(url);
            };
            const onClose = () => finish(null);
            const onError = () => finish(null);
            const timer = setTimeout(() => finish(null), INSPECTOR_TIMEOUT_MS);
            child.stderr?.on("data", onChunk);
            child.stdout?.on("data", onChunk);
            child.on("close", onClose);
            child.on("error", onError);
            // The client hung up while we were waiting — kill the child
            // instead of leaking a paused node process.
            request.signal.addEventListener("abort", () => {
                stopSession();
                finish(null);
            });
        });

        if (!wsUrl) {
            try {
                killChildGroup(child, "SIGKILL");
            } catch {
                /* already dead */
            }
            const reason =
                bannerBuf.trim() ||
                "node did not print its inspector banner in time. Is node installed and on PATH?";
            return json(
                {ok: false, error: `Node inspector did not start: ${reason}`},
                504
            );
        }

        const entry: NodeDebugSession = {
            child,
            wsUrl,
            pid: typeof child.pid === "number" ? child.pid : null,
            file: resolved.fileName,
            startedAt: Date.now(),
            exited: false,
        };
        session = entry;
        child.once("close", () => {
            // A natural exit (the script finished after a DevTools session,
            // or the debugger killed it) clears the registry entry.
            if (session === entry) {
                session = null;
            }
        });

        return json({ok: true, wsUrl, pid: entry.pid, file: entry.file});
    }

    return json({ok: false, error: "Unknown action. Use start, stop or status."}, 400);
}
