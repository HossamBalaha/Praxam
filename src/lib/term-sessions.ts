import {ChildProcess, spawn} from "node:child_process";
import {randomUUID} from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {getScriptsRoot} from "@/lib/scripts";
import {findInterpreter} from "@/lib/python-interpreter";

/* ──────────────────────────────────────────────────────────────────
 * The PTY TIER — an OPTIONAL upgrade of the persistent sessions.
 *
 * node-pty (a native module) gives the session a REAL pseudo-terminal,
 * so interactive TUI programs (vim, htop, piped REPLs, full-screen
 * curses apps) render and respond exactly like they do in a desktop
 * terminal. It is deliberately NOT a package.json dependency: the app
 * must keep working without it, so the module is loaded at runtime
 * through a guarded dynamic import — when the probe fails the sessions
 * keep today's child_process behavior and the /api/term responses say
 * so honestly ({pty: false}).
 * ────────────────────────────────────────────────────────────────── */

/** The minimal node-pty spawn handle surface this module consumes. */
export interface PtyHandle {
    pid: number;
    cols: number;
    rows: number;
    write(data: string): void;
    resize(cols: number, rows: number): void;
    kill(signal?: string): void;
    on(event: "data", listener: (data: string) => void): unknown;
    on(event: "exit", listener: (exitCode: number, signal: number) => void): unknown;
}

/** The minimal node-pty module surface this module consumes. */
export interface PtyModule {
    spawn(
        file: string,
        args: string[],
        options: {name?: string; cols?: number; rows?: number; cwd?: string; env?: Record<string, string>}
    ): PtyHandle;
}

/** Structural guard for the optional module — PURE so the unit tests
 *  can feed it fakes without installing node-pty. */
export function isPtyModule(mod: unknown): mod is PtyModule {
    return (
        typeof mod === "object" &&
        mod !== null &&
        typeof (mod as PtyModule).spawn === "function"
    );
}

/** Probe a module loader for node-pty — PURE (the loader is injected),
 *  the cached production wrapper below delegates here. Returns null for
 *  a rejected import (module not installed), a garbage module, or a
 *  loader that throws synchronously. */
export async function probePtyModule(loader: (id: string) => Promise<unknown>): Promise<PtyModule | null> {
    try {
        const mod = await loader("node-pty");
        return isPtyModule(mod) ? mod : null;
    } catch {
        return null;
    }
}

/** Cached probe result — undefined = not probed yet, null = probed and
 *  absent (the honest degraded mode), otherwise the live module. */
let cachedPtyModule: PtyModule | null | undefined;

/** Load node-pty ONCE per process (guarded, cached). The magic comments
 *  tell BOTH bundlers (webpack + turbopack) to leave this runtime-only
 *  import out of the server bundle. */
export async function loadPtyModule(): Promise<PtyModule | null> {
    if (cachedPtyModule !== undefined) return cachedPtyModule;
    cachedPtyModule = await probePtyModule((id) =>
        import(/* webpackIgnore: true */ /* turbopackIgnore: true */ id)
    );
    return cachedPtyModule;
}

/** Default pty geometry until the client reports its real size. */
export const PTY_DEFAULT_COLS = 80;
export const PTY_DEFAULT_ROWS = 24;

/**
 * Shared state for the integrated terminal's persistent sessions —
 * used by BOTH /api/term (POST: start / write / kill / exec) and
 * /api/term/stream (GET: the SSE reader), which is why it lives in a
 * lib module instead of inside one route file.
 */
export interface TermSession {
    id: string;
    kind: "shell" | "python";
    child: ChildProcess;
    /** The node-pty handle when the session runs through the PTY tier,
     *  or null when the optional module is absent and `child` (the
     *  plain child_process fallback) owns the session. */
    pty: PtyHandle | null;
    /** POSIX: spawned detached, so the child leads its OWN process group —
     *  group-wide signals then reach foreground commands (real Ctrl+C
     *  semantics) without touching the Next.js server's group. Always
     *  false for pty sessions (the pty owns the process group). */
    detached: boolean;
    cwd: string;
    /** Per-session environment DELTA merged over process.env at spawn
     *  (the "PTY terminal session persistence" contract: the record
     *  round-trips through the terminal-sessions persistence file so a
     *  restarted server re-creates the SAME environment). Null = the
     *  plain inherited environment (today's behavior). */
    extraEnv: Record<string, string> | null;
    createdAt: number;
    /** LAST-ACTIVITY stamp (output chunk, stdin write or reader attach) —
     *  the TTL pruner used to measure from createdAt, so an hour-old but
     *  ACTIVELY USED terminal (live SSE listeners, ongoing I/O) was
     *  SIGTERM'd mid-use once it crossed SESSION_TTL_MS. */
    lastUsedAt: number;
    closed: boolean;
    exitCode: number | null;
    /** Output backlog (capped) replayed when an SSE reader connects. */
    history: string[];
    /** Running sum of history lengths — pushToSession used to re-reduce
     *  the WHOLE backlog per output chunk (O(n²) CPU on chatty sessions
     *  with thousands of chunks). */
    historyChars: number;
    listeners: Set<(payload: string) => void>;
}

const sessions = new Map<string, TermSession>();
const MAX_SESSIONS = 4;
const MAX_HISTORY_CHARS = 200_000;
export const SESSION_TTL_MS = 30 * 60_000;
/** Hard silence cap for one-shot exec (12 min). */
export const EXEC_TIMEOUT_MS = 12 * 60_000;

/* ── TERMINAL SESSION PERSISTENCE (across SERVER restarts) ────────
 * The live sessions die with the server process; the persistence
 * record (the workspace's .praxam/terminal-sessions.json) carries each
 * session's CONTEXT — kind, working directory (probed LIVE on Linux
 * via /proc/<pid>/cwd so a `cd` survives too) and the per-session
 * environment delta — so a restarted Praxam re-creates every terminal
 * in its exact context. The client re-attaches by id after a plain
 * page reload (the module map survives that); THIS record covers the
 * restart the map cannot. */
/** The persistence record's file name (inside the workspace .praxam/). */
export const TERM_SESSIONS_PERSIST_NAME = "terminal-sessions.json";

/** One persisted session context. */
export interface PersistedTermSession {
    kind: "shell" | "python";
    cwd: string;
    extraEnv: Record<string, string> | null;
    savedAt: number;
}

/** The persistence file's absolute path (the workspace .praxam/ dir). */
function persistedTermSessionsPath(): string {
    return path.join(getScriptsRoot(), ".praxam", TERM_SESSIONS_PERSIST_NAME);
}

/** The session's LIVE working directory — probed through /proc/<pid>/cwd
 *  on Linux (a `cd` mid-session is captured); other platforms fall back
 *  to the spawn cwd. PURE over an injected prober for the tests. */
export function liveCwdOfSession(s: {child: {pid?: number}; pty: {pid: number} | null; cwd: string}, readlink: (p: string) => string | null = defaultProcCwdProbe): string {
    const pid = s.pty?.pid ?? s.child.pid;
    if (pid && process.platform === "linux") {
        const probed = readlink(`/proc/${pid}/cwd`);
        if (probed) return probed;
    }
    return s.cwd;
}

/** The production /proc readlink (null on any failure). */
function defaultProcCwdProbe(p: string): string | null {
    try {
        return fs.readlinkSync(p);
    } catch {
        return null;
    }
}

/** Write the live sessions' contexts to the persistence record — called
 *  on every start, close and prune so the file always mirrors the live
 *  set (a dead record is as harmful as none). Best-effort: a read-only
 *  workspace keeps the feature silently off. */
export function persistTermSessions(): void {
    try {
        const records: PersistedTermSession[] = [...sessions.values()]
            .filter((s) => !s.closed)
            .map((s) => ({kind: s.kind, cwd: liveCwdOfSession(s), extraEnv: s.extraEnv, savedAt: Date.now()}))
            .slice(0, MAX_SESSIONS);
        const file = persistedTermSessionsPath();
        fs.mkdirSync(path.dirname(file), {recursive: true});
        fs.writeFileSync(file, JSON.stringify({records}, null, 2), "utf-8");
    } catch {
        /* unwritable workspace — persistence stays off, the feature degrades to reload-only */
    }
}

/** The persisted session contexts (validated: a vanished directory is
 *  dropped; at most MAX_SESSIONS). Read-side twin of persistTermSessions. */
export function listPersistedTermSessions(): PersistedTermSession[] {
    try {
        const raw = JSON.parse(fs.readFileSync(persistedTermSessionsPath(), "utf-8")) as {records?: unknown};
        const list = Array.isArray(raw.records) ? raw.records : [];
        const out: PersistedTermSession[] = [];
        for (const entry of list) {
            const rec = entry as Partial<PersistedTermSession>;
            if ((rec.kind !== "shell" && rec.kind !== "python") || typeof rec.cwd !== "string") continue;
            try {
                if (!fs.statSync(path.resolve(rec.cwd)).isDirectory()) continue;
            } catch {
                continue;
            }
            const env =
                rec.extraEnv && typeof rec.extraEnv === "object" && !Array.isArray(rec.extraEnv)
                    ? Object.fromEntries(Object.entries(rec.extraEnv).filter(([k, v]) => typeof k === "string" && typeof v === "string"))
                    : null;
            out.push({kind: rec.kind, cwd: path.resolve(rec.cwd), extraEnv: env && Object.keys(env).length > 0 ? env : null, savedAt: typeof rec.savedAt === "number" ? rec.savedAt : 0});
            if (out.length >= MAX_SESSIONS) break;
        }
        return out;
    } catch {
        return [];
    }
}

export function getTermSession(id: string): TermSession | undefined {
    return sessions.get(id);
}

/** All live sessions (pruned first) — the /api/term "list" action and
 *  the client's session-restore validation. Child handles stay inside
 *  this module; callers get the session objects but must not spawn or
 *  write through them outside the route's own helpers. */
export function listTermSessions(): TermSession[] {
    pruneTermSessions();
    return [...sessions.values()];
}

export function isWindows(): boolean {
    return process.platform === "win32";
}

export function shellCommand(): { cmd: string; args: string[]; label: string } {
    if (isWindows()) {
        const comspec = process.env.Comspec ?? "cmd.exe";
        return {cmd: comspec, args: ["/Q"], label: "cmd"};
    }
    const shell = process.env.SHELL && fs.existsSync(process.env.SHELL)
        ? process.env.SHELL
        : "/bin/sh";
    return {cmd: shell, args: [], label: path.basename(shell)};
}

/** Resolve + validate the requested working directory. */
export function resolveCwd(requested?: string): string {
    const fallback = getScriptsRoot();
    if (!requested || typeof requested !== "string") return fallback;
    const abs = path.resolve(requested);
    try {
        const stat = fs.statSync(abs);
        if (stat.isDirectory()) return abs;
    } catch {
        /* fall through */
    }
    return fallback;
}

export function pushToSession(s: TermSession, chunk: string): void {
    // ACTIVITY — any output refreshes the TTL clock (see lastUsedAt).
    s.lastUsedAt = Date.now();
    s.history.push(chunk);
    // RUNNING TOTAL (was a full reduce over the whole backlog per chunk).
    s.historyChars += chunk.length;
    while (s.historyChars > MAX_HISTORY_CHARS && s.history.length > 1) {
        s.historyChars -= s.history[0].length;
        s.history.shift();
    }
    const payload = JSON.stringify({out: chunk});
    for (const l of s.listeners) {
        try {
            l(payload);
        } catch {
            /* listener went away — ignore */
        }
    }
}

export function closeTermSession(s: TermSession, code: number | null): void {
    if (s.closed) return;
    s.closed = true;
    s.exitCode = code;
    const payload = JSON.stringify({exit: code});
    for (const l of s.listeners) {
        try {
            l(payload);
        } catch {
            /* ignore */
        }
    }
    // The persistence record mirrors the live set — a closed session
    // leaves it immediately (the restart-restore never resurrects the
    // dead).
    persistTermSessions();
}

/** — wipe a session's output backlog (Ctrl+L in the client).
 *  Clearing the SERVER history too keeps the SSE replay consistent:
 *  a re-attaching reader would otherwise resurrect the "cleared"
 *  scrollback. */
export function clearTermHistory(s: TermSession): void {
    s.history.length = 0;
    s.historyChars = 0;
}

/** Signal the session's whole process GROUP (POSIX) — the shell AND any
 *  foreground command it is currently running, exactly like Ctrl+C in a
 *  real terminal. A pid-only kill (the old behavior) never reached the
 *  foreground child because non-interactive bash does not forward
 *  SIGINT while waiting on a job — it just swallows it. Falls back to
 *  signaling the child alone on Windows / when the group is gone.
 *  PTY sessions take the terminal-native route instead: SIGINT is the
 *  ^C byte written to the pty master (the kernel's line discipline
 *  delivers it to the foreground group), other signals go to pty.kill. */
export function signalTermSession(s: TermSession, sig: NodeJS.Signals): void {
    if (s.pty) {
        try {
            if (sig === "SIGINT") {
                s.pty.write("\x03");
            } else {
                s.pty.kill(sig);
            }
        } catch {
            /* pty already dead — the exit event follows */
        }
        return;
    }
    const pid = s.child.pid;
    if (!pid) return;
    if (!isWindows() && s.detached) {
        try {
            process.kill(-pid, sig);
            return;
        } catch {
            /* group already reaped, or platform refused — fall through */
        }
    }
    try {
        s.child.kill(sig);
    } catch {
        /* already dead — the close event follows */
    }
}

/** Resize a session's PTY to the client's live geometry. Returns true
 *  when applied; false when the session is the child_process fallback
 *  (no pty to resize — the caller can surface that honestly). */
export function resizeTermSession(s: TermSession, cols: number, rows: number): boolean {
    if (!s.pty || s.closed) return false;
    const safeCols = Math.min(Math.max(Math.round(cols), 2), 500);
    const safeRows = Math.min(Math.max(Math.round(rows), 2), 300);
    try {
        s.pty.resize(safeCols, safeRows);
        return true;
    } catch {
        return false;
    }
}

/** Write input to a session — the pty master when the PTY tier owns
 *  the session, the child's stdin otherwise. Returns false when the
 *  write failed (the caller surfaces a 500). Refreshes the TTL clock. */
export function writeTermSession(s: TermSession, input: string): boolean {
    try {
        if (s.pty) {
            s.pty.write(input);
        } else {
            s.child.stdin?.write(input);
        }
        s.lastUsedAt = Date.now();
        return true;
    } catch {
        return false;
    }
}

/** Terminate a session: group SIGTERM first so foreground children die
 *  with their shell (a pid-only SIGTERM orphans them). */
function killTermTree(s: TermSession): void {
    signalTermSession(s, "SIGTERM");
}

/** Group-signal a RAW one-shot child (the exec path spawns `bash -c …`
 *  detached on POSIX for the same reason sessions are). Same fallback
 *  ladder as signalTermSession. */
export function killChildGroup(child: ChildProcess, sig: NodeJS.Signals = "SIGTERM"): void {
    const pid = child.pid;
    if (!pid) return;
    if (!isWindows()) {
        try {
            process.kill(-pid, sig);
            return;
        } catch {
            /* group gone — fall through */
        }
    }
    try {
        child.kill(sig);
    } catch {
        /* already dead */
    }
}

/** Prune closed/expired sessions; hard-cap concurrent sessions. The
 *  TTL measures LAST ACTIVITY (see TermSession.lastUsedAt), not age —
 *  an actively used terminal is never the prune pick. */
export function pruneTermSessions(): void {
    const now = Date.now();
    let prunedAny = false;
    for (const [id, s] of sessions) {
        if (now - s.lastUsedAt > SESSION_TTL_MS || (s.closed && s.listeners.size === 0)) {
            try {
                if (!s.closed) killTermTree(s);
            } catch {
                /* ignore */
            }
            sessions.delete(id);
            prunedAny = true;
        }
    }
    while (sessions.size > MAX_SESSIONS) {
        const oldest = [...sessions.values()].sort((a, b) => a.lastUsedAt - b.lastUsedAt)[0];
        if (!oldest) break;
        try {
            if (!oldest.closed) killTermTree(oldest);
        } catch {
            /* ignore */
        }
        sessions.delete(oldest.id);
        prunedAny = true;
    }
    // The record mirrors the live set — prune events update it too.
    if (prunedAny) persistTermSessions();
}

/** Spawn a new persistent session and register it. When the optional
 *  node-pty module is present the session is created through the PTY
 *  tier (a real pseudo-terminal: rows/cols geometry, TUI-friendly);
 *  otherwise the plain child_process path (today's behavior) runs. */
export async function startTermSession(
    kind: "shell" | "python",
    cwd: string,
    extraEnv: Record<string, string> | null = null
): Promise<TermSession | { error: string }> {
    let cmd: string;
    let args: string[];
    let label: string;
    if (kind === "python") {
        const interpreter = await findInterpreter();
        cmd = interpreter;
        args = ["-i"];
        label = "python";
    } else {
        const shell = shellCommand();
        cmd = shell.cmd;
        args = shell.args;
        label = shell.label;
    }
    // The per-session environment DELTA merged over the inherited one
    // (the persistence record's extraEnv round-trips through here).
    const mergedEnv: NodeJS.ProcessEnv = {...process.env, ...(extraEnv ?? {})};

    // The PTY tier is attempted FIRST for every kind — a real terminal
    // benefits shells AND the python REPL (prompt colors, line editing).
    const ptyModule = await loadPtyModule();
    if (ptyModule) {
        let ptyHandle: PtyHandle;
        try {
            // The SAME command the child_process path spawns, plus the
            // pty geometry — the client can refine it later via the
            // "resize" action on /api/term.
            ptyHandle = ptyModule.spawn(cmd, args, {
                name: "xterm-256color",
                cols: PTY_DEFAULT_COLS,
                rows: PTY_DEFAULT_ROWS,
                cwd,
                env: Object.fromEntries(Object.entries(mergedEnv).filter((pair): pair is [string, string] => typeof pair[1] === "string")),
            });
        } catch (err) {
            return {error: `Failed to launch ${label} (pty): ${(err as Error).message}`};
        }
        // A dummy child stand-in: the pty owns the real process, so the
        // TermSession.child slot carries an empty never-spawned object
        // (the interface needs one; every route helper branches on
        // session.pty first).
        const stubChild = new ChildProcess() as ChildProcess;
        const session: TermSession = {
            id: randomUUID(),
            kind,
            child: stubChild,
            pty: ptyHandle,
            detached: false,
            cwd,
            extraEnv,
            createdAt: Date.now(),
            lastUsedAt: Date.now(),
            closed: false,
            exitCode: null,
            history: [],
            historyChars: 0,
            listeners: new Set(),
        };
        sessions.set(session.id, session);
        // The persistence record mirrors the live set (restart-restore).
        persistTermSessions();
        ptyHandle.on("data", (chunk: string) => pushToSession(session, chunk));
        ptyHandle.on("exit", (code: number) => closeTermSession(session, code));
        return session;
    }

    let child: ChildProcess;
    const detached = !isWindows();
    try {
        // detached (POSIX): the session leads its own process group so a
        // group signal reaches foreground commands without ever hitting the
        // dev server itself. Windows has no process groups — plain spawn.
        child = spawn(/* turbopackIgnore: true */ cmd, args, {
            cwd,
            env: mergedEnv,
            detached,
        });
    } catch (err) {
        return {error: `Failed to launch ${label}: ${(err as Error).message}`};
    }

    const session: TermSession = {
        id: randomUUID(),
        kind,
        child,
        pty: null,
        detached,
        cwd,
        extraEnv,
        createdAt: Date.now(),
        lastUsedAt: Date.now(),
        closed: false,
        exitCode: null,
        history: [],
        historyChars: 0,
        listeners: new Set(),
    };
    sessions.set(session.id, session);
    // The persistence record mirrors the live set (restart-restore).
    persistTermSessions();

    // POSIX shell sessions: install a no-op SIGINT trap so a GROUP-wide
    // Ctrl+C (signalTermSession) interrupts the foreground command but
    // leaves the shell itself alive — verified empirically: without the
    // trap, non-interactive bash (no TTY → no job control) dies with the
    // command; with `trap 'true' INT` it catches the signal, the child
    // (default disposition) dies, and the session keeps executing. The
    // trap is silent ('true' prints nothing) and does not affect SIGTERM,
    // which still terminates the session on kill/prune.
    if (kind === "shell" && detached) {
        try {
            session.child.stdin?.write("trap 'true' INT\n");
        } catch {
            /* stdin closed instantly — session will error out anyway */
        }
    }

    child.stdout?.on("data", (c: Buffer) => pushToSession(session, c.toString("utf-8")));
    child.stderr?.on("data", (c: Buffer) => pushToSession(session, c.toString("utf-8")));
    child.on("error", (err) => pushToSession(session, `\n[spawn error] ${err.message}\n`));
    child.on("close", (code) => closeTermSession(session, code));

    return session;
}

/** Wrap a source/cleanup pair into a standard SSE Response. */
export function sseResponse(
    source: (
        send: (data: string) => void,
        done: () => void,
        comment: (text: string) => void
    ) => () => void
): Response {
    const encoder = new TextEncoder();
    let cleanup: () => void = () => {
    };
    const stream = new ReadableStream<Uint8Array>({
        start(controller) {
            const send = (data: string) => {
                try {
                    controller.enqueue(encoder.encode(`data: ${data}\n\n`));
                } catch {
                    /* stream closed — ignore */
                }
            };
            // COMMENT channel — a true `: ping` comment line: keepalive
            // pings used to ride send("") as `data: \n\n`, an EMPTY DATA
            // event that fired every attached EventSource's onmessage
            // (and parsers that treat it as an empty payload) every 20 s.
            const comment = (text: string) => {
                try {
                    controller.enqueue(encoder.encode(`: ${text}\n\n`));
                } catch {
                    /* stream closed — ignore */
                }
            };
            cleanup = source(send, () => {
                try {
                    controller.close();
                } catch {
                    /* already closed */
                }
                // TEARDOWN ON COMPLETION — the normal done() path (a
                // one-shot exec finishing, the watcher's timeout) never
                // ran the source's teardown, so every completed one-shot
                // leaked its keep-alive interval (a 20 s no-op timer) and
                // listener registrations for the process lifetime; only
                // cancel() (client disconnect) cleaned up. Idempotent by
                // contract — sources guard their own double-teardown.
                try {
                    cleanup();
                } catch {
                    /* teardown threw — the stream itself already closed */
                }
            }, comment);
        },
        cancel() {
            cleanup();
        },
    });
    return new Response(stream, {
        headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
        },
    });
}
