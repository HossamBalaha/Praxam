import {NextResponse} from "next/server";
import {spawn} from "node:child_process";
import {getScriptsRoot} from "@/lib/scripts";
import {workspaceTrustGate} from "@/lib/server-trust";
import {
    clearTermHistory,
    EXEC_TIMEOUT_MS,
    getTermSession,
    isWindows,
    killChildGroup,
    listPersistedTermSessions,
    listTermSessions,
    loadPtyModule,
    pruneTermSessions,
    resizeTermSession,
    resolveCwd,
    shellCommand,
    signalTermSession,
    sseResponse,
    startTermSession,
    writeTermSession,
} from "@/lib/term-sessions";

/**
 * POST /api/term — the integrated terminal's control endpoint.
 *
 *   { action: "start", kind: "shell"|"python", cwd? }
 *       → { ok, id, kind, cwd, shell }   (then GET /api/term/stream?id=…)
 *   { action: "write", id, input }
 *       → writes to the session's stdin (commands, REPL lines)
 *   { action: "kill", id }
 *       → terminates the session
 * { action: "clear", id }
 *       → wipes the session's output backlog (Ctrl+L), so the SSE
 *         replay after a re-attach stays consistent with the cleared
 *         client scrollback
 *   { action: "exec", cmd, cwd? }
 *       → ONE-SHOT command streamed back as SSE (out chunks + exit)
 *
 * Sessions are persistent child processes (cmd.exe / $SHELL, or
 * `python -i` for the REPL) registered in the shared lib registry so
 * /api/term/stream can attach to them. When the OPTIONAL node-pty
 * native module is installed the sessions run through a real
 * pseudo-terminal instead (the PTY tier — interactive TUI programs
 * work); without it the plain child_process behavior remains and
 * every response says which tier is live via {pty: boolean} so the
 * UI can state it honestly. Localhost IDE: same local trust level as /api/run.
 * Workspace trust: the client gates its Terminal surfaces on
 * useWorkspaceTrust; the server ALSO enforces an explicit
 * "Keep restricted" decision on the spawn-capable actions below
 * (start / exec / write / signal) via the fail-open trust mirror in
 * lib/server-trust.ts — list, clear, kill and the SSE stream GET
 * stay open so the panel keeps working in restricted mode.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    let body: {
        action?: string;
        kind?: string;
        cwd?: string;
        cmd?: string;
        id?: string;
        input?: string;
        signal?: string;
        cols?: number;
        rows?: number;
        // The per-session environment delta (validated in the start branch).
        extraEnv?: Record<string, unknown>;
    };
    try {
        body = await request.json();
    } catch {
        return NextResponse.json({error: "Invalid JSON body."}, {status: 400});
    }

    // ─── Action whitelist ───────────────────────────────────────────
    // An unrecognized action used to fall through to "start a new
    // session" — a client typo spawned an unrequested persistent shell.
    // "persisted" belongs here too: the restart-restore reader below is
    // a first-class action, and leaving it off the list made the whole
    // branch unreachable (every persisted-contexts call answered 400).
    const KNOWN_TERM_ACTIONS = ["start", "exec", "write", "signal", "list", "kill", "clear", "resize", "persisted"];
    if (typeof body.action !== "string" || !KNOWN_TERM_ACTIONS.includes(body.action)) {
        return NextResponse.json({error: "Unknown action."}, {status: 400});
    }

    // ── — server-side workspace-trust gate (fail-open mirror) ─
    // The spawn-capable actions only: start/exec spawn children,
    // write/signal/resize drive an existing one. list/clear/kill (and the
    // stream GET, a separate route) stay open so the panel keeps
    // working in restricted mode.
    if (
        body.action === "start" ||
        body.action === "exec" ||
        body.action === "write" ||
        body.action === "signal" ||
        body.action === "resize"
    ) {
        const trustGate = workspaceTrustGate(getScriptsRoot());
        if (trustGate) return trustGate;
    }

    // ─── List live sessions ────────────────────────────────────────
    // Session-restore support: the client persists terminal session
    // ids across page reloads (the server sessions themselves survive
    // the reload); "list" lets it validate which ids are still alive
    // before re-attaching. No child handles are exposed — ids + labels
    // + liveness only.
    // ─── The persisted session contexts (restart-restore support) ──
    // The .praxam/terminal-sessions.json record (written on every
    // start/close/prune) carries each live session's kind + cwd +
    // environment delta; the terminal panel reads this on a COLD start
    // (no live ids) and re-creates every terminal in its exact context.
    if (body.action === "persisted") {
        return NextResponse.json({ok: true, records: listPersistedTermSessions()});
    }
    if (body.action === "list") {
        const shellLabel = shellCommand().label;
        const live = listTermSessions().map((s) => ({
            id: s.id,
            kind: s.kind,
            cwd: s.cwd,
            shell: s.kind === "shell" ? shellLabel : "python",
            // The tier flag — true when node-pty owns the session.
            pty: s.pty !== null,
            closed: s.closed,
            exitCode: s.exitCode,
            createdAt: s.createdAt,
        }));
        // The PROCESS-level capability — whether the optional node-pty
        // module is installed at all, so the panel can state honestly
        // whether NEW sessions would get a real pseudo-terminal.
        const ptyAvailable = (await loadPtyModule()) !== null;
        return NextResponse.json({sessions: live, ptyAvailable});
    }

    // ─── One-shot exec → SSE stream ────────────────────────────────
    if (body.action === "exec") {
        const cmd = (body.cmd ?? "").trim();
        if (!cmd) {
            return NextResponse.json({error: "Empty command."}, {status: 400});
        }
        if (cmd.length > 4_000) {
            return NextResponse.json({error: "Command too long (4,000-character cap)."}, {status: 400});
        }
        const cwd = resolveCwd(body.cwd);
        const shell = shellCommand();
        const args = isWindows() ? ["/c", cmd] : ["-c", cmd];
        let child;
        try {
            // detached (POSIX): own process group so the timeout/abort kill
            // below takes out the command the shell is running, not just the
            // shell (which would orphan it).
            child = spawn(shell.cmd, args, {cwd, env: process.env, detached: !isWindows()});
        } catch (err) {
            return NextResponse.json(
                {error: `Failed to launch shell: ${(err as Error).message}`},
                {status: 500}
            );
        }
        const started = Date.now();
        // HARD TIMEOUT — SIGTERM first, then a SIGKILL escalation 5 s
        // later (a process that traps/ignores SIGTERM must not outlive
        // its window; the run engine's stop ladder has the same shape).
        const killHard = (sig: NodeJS.Signals) => {
            killChildGroup(child, sig);
            if (sig === "SIGTERM") {
                const esk = setTimeout(() => {
                    if (child.exitCode === null && !child.killed) killChildGroup(child, "SIGKILL");
                }, 5_000);
                esk.unref?.();
            }
        };
        const timeout = setTimeout(() => {
            killHard("SIGTERM");
        }, EXEC_TIMEOUT_MS);
        return sseResponse((send, done, comment) => {
            // OUTPUT CAP — the one-shot exec used to forward EVERY byte for
            // up to 12 minutes (`yes`, `cat hugefile`): the run engine caps
            // its streams, exec now does too — past the cap the stream
            // stops forwarding, says so once, and the child is killed.
            let sent = 0;
            let truncated = false;
            const MAX_EXEC_OUTPUT_BYTES = 2 * 1024 * 1024;
            const onData = (c: Buffer) => {
                if (truncated) return;
                sent += c.length;
                if (sent > MAX_EXEC_OUTPUT_BYTES) {
                    truncated = true;
                    send(JSON.stringify({
                        out: "\n[output truncated at 2 MB — the command kept running and was killed]\n",
                        truncated: true,
                    }));
                    killHard("SIGTERM");
                    return;
                }
                send(JSON.stringify({out: c.toString("utf-8")}));
            };
            child.stdout?.on("data", onData);
            child.stderr?.on("data", onData);
            child.on("error", (err) => {
                send(JSON.stringify({error: err.message}));
            });
            child.on("close", (code) => {
                clearTimeout(timeout);
                send(JSON.stringify({exit: code, durationMs: Date.now() - started, truncated}));
                done();
            });
            // Keep-alive COMMENT so proxies don't idle the one-shot exec
            // stream (the comment channel writes `: ping`, never a data
            // event). Cleared with the rest of the teardown.
            const keepAlive = setInterval(() => comment("ping"), 20_000);
            return () => {
                clearInterval(keepAlive);
                clearTimeout(timeout);
                killHard("SIGTERM");
            };
        });
    }

    // ─── Write to a session's stdin (or pty master) ───────────────
    if (body.action === "write") {
        const session = getTermSession(body.id ?? "");
        if (!session) {
            return NextResponse.json({error: "Unknown session id."}, {status: 404});
        }
        if (session.closed) {
            return NextResponse.json({error: "Session has exited."}, {status: 409});
        }
        const input = typeof body.input === "string" ? body.input : "";
        if (!input) {
            return NextResponse.json({error: "Empty input."}, {status: 400});
        }
        // writeTermSession picks the pty master or the child's stdin
        // (whichever tier owns the session) and refreshes the TTL clock.
        if (!writeTermSession(session, input)) {
            return NextResponse.json({error: "Write failed."}, {status: 500});
        }
        return NextResponse.json({ok: true});
    }

    // ─── Clear a session's scrollback (Ctrl+L) ──────────
    if (body.action === "clear") {
        const session = getTermSession(body.id ?? "");
        if (!session) {
            return NextResponse.json({error: "Unknown session id."}, {status: 404});
        }
        clearTermHistory(session);
        return NextResponse.json({ok: true});
    }

    // ─── Signal a session (Ctrl+C) ───────────────────────
    if (body.action === "signal") {
        const session = getTermSession(body.id ?? "");
        if (!session) {
            return NextResponse.json({error: "Unknown session id."}, {status: 404});
        }
        if (session.closed) {
            return NextResponse.json({error: "Session has exited."}, {status: 409});
        }
        const sig = body.signal === "SIGTERM" ? "SIGTERM" : "SIGINT";
        // Group-wide signal (see signalTermSession): SIGINT cancels the
        // running foreground command the way Ctrl+C does in a real terminal
        // — the shell AND its foreground child both receive it, the session
        // survives. SIGTERM is the harder stop for stubborn processes.
        signalTermSession(session, sig);
        return NextResponse.json({ok: true, signal: sig});
    }

    // ─── Kill a session ────────────────────────────────────────────
    if (body.action === "kill") {
        const session = getTermSession(body.id ?? "");
        if (!session) {
            return NextResponse.json({error: "Unknown session id."}, {status: 404});
        }
        try {
            if (!session.closed) signalTermSession(session, "SIGTERM");
        } catch {
            /* ignore */
        }
        return NextResponse.json({ok: true});
    }

    // ─── Resize a session's PTY (the client's live geometry) ─────
    // Only meaningful for PTY-tier sessions — the child_process
    // fallback has no pty to resize, and the honest {applied: false}
    // response says so instead of pretending success.
    if (body.action === "resize") {
        const session = getTermSession(body.id ?? "");
        if (!session) {
            return NextResponse.json({error: "Unknown session id."}, {status: 404});
        }
        const cols = typeof body.cols === "number" ? body.cols : NaN;
        const rows = typeof body.rows === "number" ? body.rows : NaN;
        if (!Number.isFinite(cols) || !Number.isFinite(rows) || cols < 2 || rows < 2) {
            return NextResponse.json({error: "Valid cols and rows (≥ 2) are required."}, {status: 400});
        }
        const applied = resizeTermSession(session, cols, rows);
        return NextResponse.json({ok: true, applied, pty: session.pty !== null});
    }

    // ─── Start a session (default action) ──────────────────────────
    pruneTermSessions();
    const kind: "shell" | "python" =
        body.kind === "python" ? "python" : "shell";
    const cwd = resolveCwd(body.cwd);
    // The per-session environment DELTA — validated hard (identifier keys,
    // short string values, a 32-key cap) so a hand-edited request can
    // never smuggle anything but plain environment variables in.
    let extraEnv: Record<string, string> | null = null;
    if (body.extraEnv && typeof body.extraEnv === "object" && !Array.isArray(body.extraEnv)) {
        const entries = Object.entries(body.extraEnv ?? {}).filter(
            (pair): pair is [string, string] => /^[A-Za-z_][A-Za-z0-9_]*$/.test(pair[0]) && typeof pair[1] === "string" && pair[1].length <= 2048
        );
        if (entries.length > 0) extraEnv = Object.fromEntries(entries.slice(0, 32));
    }
    const session = await startTermSession(kind, cwd, extraEnv);
    if ("error" in session) {
        return NextResponse.json({error: session.error}, {status: 500});
    }
    return NextResponse.json({
        ok: true,
        id: session.id,
        kind: session.kind,
        cwd: session.cwd,
        shell: kind === "python" ? "python" : shellCommand().label,
        // The capability flag — the honest tier statement the UI shows.
        pty: session.pty !== null,
    });
}
