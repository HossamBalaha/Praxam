"use client";

import * as React from "react";
import Ansi from "ansi-to-react";
import {Button} from "@/components/ui/button";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
    Columns2,
    ArrowDown,
    Check,
    ChevronDown,
    ChevronUp,
    Copy,
    Loader2,
    Lock,
    Plus,
    RotateCcw,
    Search,
    ShieldCheck,
    Square,
    TerminalSquare,
    Trash2,
    X,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {STORAGE_PREFIX} from "@/lib/config";
// term-text — pure helpers for the scrollback FIND bar (match offsets
// over the ANSI-laden buffer). term-links — the URL LINK segmentation
// of the raw buffer (http(s) AND scheme-less www.); rendering layers
// it into clickable anchors below (TerminalScrollback).
import {findScrollbackMatches, type TermLinkSegment,} from "@/lib/term-text";
import {splitTerminalLinks, terminalLinkHref} from "@/lib/term-links";
// term-sanitize — the shared terminal-output sanitizer (security):
// scrollback is attacker-controlled text (any command can print
// crafted bytes); only printable characters + SGR color codes may
// reach the ANSI renderer, and React HTML-escapes the result.
import {sanitizeTerminalText} from "@/lib/term-sanitize";
import {
    clampTerminalSplitRatio,
    loadWorkspaceSession,
    sanitizeTerminalSplitRatio,
    saveWorkspaceSession,
    TERMINAL_SPLIT_RATIO_DEFAULT,
} from "@/lib/workspace-session";
// the restricted-mode gate: the terminal is an execution
// surface (arbitrary shell commands), so the panel re-uses the trust
// hook (its praxam:trust-changed listener re-renders this panel on
// every decision) and opens the page-mounted trust dialog through
// the window-event bridge instead of its own (unrendered) open().
import {OPEN_TRUST_DIALOG_EVENT, useWorkspaceTrust} from "@/components/workspace-trust-dialog";
// residual — token mode: EventSource cannot send the
// Authorization header, so stream URLs are decorated with a
// single-use ticket first (fail-soft: falls back to the plain URL).
import {OpenTicketedEventSource} from "@/lib/api-auth";
// rafThrottle — coalesces the split-resize drag into one render per
// frame (the same pattern the page's panel gutters use).
import {rafThrottle} from "@/lib/raf-batch";
// Perf HUD — counts every render of the terminal panel into the
// per-panel registry (Settings → Editor → performance HUD).
import {reportPanelRender} from "@/lib/perf-metrics";

interface TermSessionInfo {
    id: string;
    kind: "shell" | "python";
    cwd: string;
    shell: string;
}

interface TerminalPanelProps {
    /** The project root shown as the default working directory. */
    projectRoot?: string;
    /** Show the panel (drives connecting on visibility). */
    active: boolean;
}

/** Cap on rendered output — the head is trimmed beyond this. */
const MAX_RENDERED = 120_000;

/** — persisted command history (survives reloads). */
const HISTORY_KEY = `${STORAGE_PREFIX}-term-history`;
const HISTORY_CAP = 500;

/** (5) after a submitted command's output has been quiet for this long,
 *  the client-side "a foreground command is running" tracker presumes
 *  the prompt returned (streaming commands: pip / git / builds print
 *  continuously while they run). Commands that never printed anything
 *  keep the flag — there is no completion signal for a piped shell. */
const RUNNING_QUIET_MS = 1500;

/** SGR escape codes — stripped when copying the scrollback. */
const ANSI_RE = /\x1b\[[0-9;?]*[A-Za-z]/g;

function loadHistory(): string[] {
    try {
        const raw = window.localStorage.getItem(HISTORY_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.every((x) => typeof x === "string")) {
            return parsed.slice(-HISTORY_CAP);
        }
    } catch {
        /* ignore */
    }
    return [];
}

function saveHistory(h: string[]): void {
    try {
        window.localStorage.setItem(HISTORY_KEY, JSON.stringify(h.slice(-HISTORY_CAP)));
    } catch {
        /* quota exceeded — ignore */
    }
}

/** One session-start request, isolated from the panel: fetch + parse +
 *  BOTH failure classes (the HTTP error body and the transport/JSON
 *  rejection) fold into one discriminated outcome, so the panel's
 *  memoized handler stays a thin, compiler-friendly wrapper. */
async function requestTermStart(
    kind: "shell" | "python",
    cwd: string | undefined,
    extraEnv: Record<string, string> | null | undefined
): Promise<{ok: true; info: TermSessionInfo} | {ok: false; error: string}> {
    // An absent cwd serializes away (JSON.stringify drops undefined) —
    // the server then starts the session at its own default root.
    const body: Record<string, unknown> = {action: "start", kind};
    if (cwd) body.cwd = cwd;
    // The per-session environment delta (the restart-restore path passes
    // the persisted record's extras verbatim).
    if (extraEnv) body.extraEnv = extraEnv;
    try {
        const res = await fetch("/api/term", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify(body),
        });
        const data = await res.json();
        if (!res.ok) return {ok: false, error: data.error ?? `HTTP ${res.status}`};
        return {ok: true, info: {id: data.id, kind: data.kind, cwd: data.cwd, shell: data.shell}};
    } catch (err) {
        // The fetch can reject (offline) and a non-JSON error body throws
        // at res.json() — both must reach the user as an [error] line,
        // never as an escaped unhandled rejection.
        return {ok: false, error: (err as Error).message || "the session could not be started"};
    }
}

/**
 * Integrated terminal panel — persistent shell / Python REPL sessions
 * streamed over SSE from /api/term.
 *
 * No PTY: the server spawns cmd.exe / $SHELL / `python -i` with pipes,
 * and this panel renders its OWN prompt line, so the dependency-free
 * approach works identically on Windows, macOS and Linux, under both
 * the Node and Bun standalone servers. Output is rendered with
 * ansi-to-react so colors survive.
 *
 * "the terminal needs to be more advanced":
 * • local echo — submitted lines are echoed with a colored prompt
 * ($ / >>>), because piped shells never echo piped stdin
 * • readline-style line editing — Ctrl+A/E (home/end), Ctrl+U/K
 * (kill line halves), Ctrl+W (kill word), Ctrl+L (clear screen —
 * also wipes the SERVER backlog via action "clear" so the SSE
 * replay stays consistent), Ctrl+D (EOF byte for the REPL),
 * Ctrl+C (SIGINT via the signal action — including an EMPTY input
 * line while a foreground command is presumed running; an idle
 * piped shell is spared because SIGINT kills it)
 * • Ctrl+R reverse history search with an inline (reverse-i-search)
 * banner — Enter runs the match, Esc cancels, Ctrl+R steps older
 * • history with draft preservation (↑/↓ keep the unsent line),
 * deduplicated and persisted to localStorage across reloads
 * • session buffer reset on switch — the server REPLAY used to be
 * appended onto the previous session's scrollback (bug fix)
 * • copy-scrollback button (strips ANSI codes), restart button when
 * a session exits, per-session close (×) chips, scroll-to-bottom
 * floating button when the view is scrolled up
 * • split pane  — a DRAGGABLE 20–80% divider
 * between the panes (persisted as terminalSplitRatio), the side pane
 * sharing the main pane's link-splitting scrollback, ↑/↓ history and
 * Ctrl+F find bar, a Split DROPDOWN (new shell / move an existing
 * session in / close), an explicit dead-session state with restart,
 * and full split restore across reloads (terminalSplitId, validated
 * against the live session list)
 * • restricted mode — a restricted/undecided workspace replaces
 * the whole panel with a gate notice (existing sessions keep their
 * server-side state; nothing is killed) and no session is spawned
 *
 * Limitations (by design, documented in the README): no full-screen
 * TUI apps (vim/less), no interactive stdin prompts beyond line input
 * — it's for pip / git / quick REPL work.
 */
export function TerminalPanel({projectRoot, active}: TerminalPanelProps) {
    // Count THIS render into the Perf HUD's per-panel registry.
    reportPanelRender("Terminal");
    // the trust gate: the hook's praxam:trust-changed listener
    // re-renders this panel on every decision; UNDECIDED counts as
    // restricted (the dialog is still pending). "loading" does NOT
    // gate the display, but the auto-start waits for it to resolve.
    const trust = useWorkspaceTrust();
    const restricted = trust.status === "restricted" || trust.status === "undecided";
    const trustResolved = trust.status !== "loading";
    const restrictedRef = React.useRef(false);
    restrictedRef.current = restricted;
    const [sessions, setSessions] = React.useState<TermSessionInfo[]>([]);
    /* ── SPLIT PANE (parity): a second session shown side-by-side.
     * The side pane is its own component with its OWN EventSource —
     * both panes stream independently; the split state survives a
     * reload through the workspace snapshot (terminalSplitId). */
    const [splitId, setSplitId] = React.useState<string | null>(null);
    /* the split's MAIN-pane width share (0.2–0.8), draggable via
     * the separator below and persisted as terminalSplitRatio so a
     * reload lands on the same layout. */
    const [splitRatio, setSplitRatio] = React.useState<number>(TERMINAL_SPLIT_RATIO_DEFAULT);
    const splitIdRef = React.useRef<string | null>(null);
    splitIdRef.current = splitId;

    // ── SESSION RESTORE: the server's terminal sessions SURVIVE a page
    //    reload (module-level map + 30 min TTL) — only the client used
    //    to forget their ids. On mount, re-attach to the sessions the
    //    workspace snapshot remembers (validated against /api/term
    //    action:"list" so dead ids are dropped instead of showing a
    //    "conn lost" chip forever).
    const restoredRef = React.useRef(false);
    React.useEffect(() => {
        if (restoredRef.current) return;
        restoredRef.current = true;
        const snap = loadWorkspaceSession();
        // the split ratio round-trips independently of the session
        // list (it applies the moment a split opens, restored or new).
        const storedRatio = snap?.terminalSplitRatio;
        if (typeof storedRatio === "number") setSplitRatio(storedRatio);
        const stored = snap?.terminalSessions ?? [];
        if (stored.length === 0) return;
        (async () => {
            try {
                const res = await fetch("/api/term", {
                    method: "POST",
                    headers: {"Content-Type": "application/json"},
                    body: JSON.stringify({action: "list"}),
                });
                if (!res.ok) return;
                const data = (await res.json()) as {
                    sessions?: Array<{
                        id: string;
                        kind: "shell" | "python";
                        cwd: string;
                        shell: string;
                        closed: boolean
                    }>;
                };
                const live = new Set((data.sessions ?? []).filter((s) => !s.closed).map((s) => s.id));
                const stillLive = stored.filter((s) => live.has(s.id));
                if (stillLive.length === 0) return;
                setSessions(stillLive.map((s) => ({id: s.id, kind: s.kind, cwd: s.cwd, shell: s.shell})));
                setActiveId(stillLive[0].id);
                activeIdRef.current = stillLive[0].id;
                // restore the split pane when its stored session is
                // still alive; a DEAD stored id is simply not restored (the
                // persist effect below writes the cleared null back on the
                // next session change, so the stale id can never resurrect).
                const storedSplit = snap?.terminalSplitId ?? null;
                if (storedSplit && live.has(storedSplit)) setSplitId(storedSplit);
            } catch {
                /* offline / server down — start clean like before */
            }
        })();
    }, []);
    // ── Persist the live session list (debounced) for the next reload.
    React.useEffect(() => {
        if (sessions.length === 0) return;
        const snap = loadWorkspaceSession();
        saveWorkspaceSession({
            ...(snap ?? {
                version: 1, openTabs: [], activeTab: null, splitPane: null,
                dirtyBuffers: {}, terminalSessions: [], consoleSessionId: null, savedAt: 0,
            }),
            terminalSessions: sessions.map((s) => ({id: s.id, kind: s.kind, cwd: s.cwd, shell: s.shell})),
            terminalSplitId: splitId,
            // the dragged ratio round-trips (sanitized on write so a
            // corrupt value can never reach localStorage).
            terminalSplitRatio: sanitizeTerminalSplitRatio(splitRatio) ?? TERMINAL_SPLIT_RATIO_DEFAULT,
        });
    }, [sessions, splitId, splitRatio]);
    const [activeId, setActiveId] = React.useState<string | null>(null);
    const [starting, setStarting] = React.useState(false);
    const [lines, setLines] = React.useState("");
    const [input, setInput] = React.useState("");
    const [exited, setExited] = React.useState<number | null>(null);
    const [copied, setCopied] = React.useState(false);
    const [stick, setStick] = React.useState(true);
    // Reverse-i-search state — { on, q (query), i (match index, 0 = newest) }.
    const [search, setSearch] = React.useState<{ on: boolean; q: string; i: number }>({
        on: false,
        q: "",
        i: 0,
    });
    // ── scrollback FIND bar (Ctrl+Shift+F): case-insensitive
    // substring matches over the ANSI-STRIPPED text, next/prev stepping,
    // the current hit highlighted in place (a <mark> in the rendered
    // stream) and scrolled to. `i` is the match index; the query is
    // deferred so keystrokes don't re-scan a 120 k-char buffer on the
    // hot path.
    const [find, setFind] = React.useState<{ on: boolean; q: string; i: number }>({
        on: false,
        q: "",
        i: 0,
    });
    const findInputRef = React.useRef<HTMLInputElement | null>(null);
    const deferredFindQ = React.useDeferredValue(find.q);

    const historyRef = React.useRef<string[]>([]);
    const historyIdxRef = React.useRef(-1);
    /** The unsent input line, preserved while navigating history. */
    const draftRef = React.useRef("");
    // (5) client-side "a foreground command is (probably) running" for
    // the ACTIVE session. The server spawns NON-INTERACTIVE shells with
    // pipes — they never print a prompt — so completion is not directly
    // observable; the tracker is set when a line is submitted, and
    // cleared when the session exits/switches, when the user submits an
    // EMPTY line (the "I'm at the prompt" gesture), or when the
    // command's output goes quiet for RUNNING_QUIET_MS. It only feeds
    // the Ctrl+C decision (see onInputKeyDown).
    const runningRef = React.useRef(false);
    const runningQuietTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const armRunningQuiet = React.useCallback(() => {
        if (!runningRef.current) return;
        if (runningQuietTimerRef.current) clearTimeout(runningQuietTimerRef.current);
        runningQuietTimerRef.current = setTimeout(() => {
            runningQuietTimerRef.current = null;
            runningRef.current = false;
        }, RUNNING_QUIET_MS);
    }, []);
    const clearRunning = React.useCallback(() => {
        runningRef.current = false;
        if (runningQuietTimerRef.current) {
            clearTimeout(runningQuietTimerRef.current);
            runningQuietTimerRef.current = null;
        }
    }, []);
    const scrollRef = React.useRef<HTMLDivElement | null>(null);
    const inputRef = React.useRef<HTMLInputElement | null>(null);
    const stickBottomRef = React.useRef(true);
    const activeIdRef = React.useRef<string | null>(null);
    const sessionsRef = React.useRef<TermSessionInfo[]>([]);
    const esRef = React.useRef<EventSource | null>(null);
    const bufRef = React.useRef("");
    /** Header line stamped by startSession, consumed by the attach effect. */
    const pendingHeaderRef = React.useRef("");
    const flushTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const startedOnceRef = React.useRef(false);

    activeIdRef.current = activeId;
    sessionsRef.current = sessions;

    // ─── Publish the live session count (Terminal ▸ menu disables its
    // session-management items until a session exists — the terminal
    // twin of the Run & Go menu's "nothing runnable selected" state).
    // One event on every change (and once at mount with the restored
    // count) so the menu bar's badge + disabled states stay true.
    React.useEffect(() => {
        window.dispatchEvent(
            new CustomEvent("praxam:terminal-sessions", {detail: {count: sessions.length}})
        );
    }, [sessions.length]);

    // ─── Batched output flush: SSE chunks can arrive in bursts; render
    // at most every 60 ms so typing-heavy REPL output stays smooth.
    const scheduleFlush = React.useCallback(() => {
        if (flushTimerRef.current) return;
        flushTimerRef.current = setTimeout(() => {
            flushTimerRef.current = null;
            const next = bufRef.current;
            if (next.length > MAX_RENDERED) {
                bufRef.current = next.slice(next.length - MAX_RENDERED);
            }
            setLines(bufRef.current);
        }, 60);
    }, []);

    // ─── Persisted history: load once on mount.
    React.useEffect(() => {
        historyRef.current = loadHistory();
    }, []);

    // ─── Auto-start on first show — RESTART-RESTORE AWARE. A plain
    //    reload re-attaches to the SURVIVING server sessions (the
    //    id-restore effect below); a server restart kills them all, and
    //    the persisted contexts (.praxam/terminal-sessions.json) then
    //    re-create every terminal in its exact kind + directory +
    //    environment. Only a workspace with NO record falls back to the
    //    plain first shell. Never auto-start while restricted, and WAIT
    //    for the trust status to resolve ("loading") so an undecided
    //    workspace can't race a shell into existence before its gate
    //    lands.
    React.useEffect(() => {
        if (active && !startedOnceRef.current && sessions.length === 0 && !restricted && trustResolved) {
            startedOnceRef.current = true;
            void (async () => {
                try {
                    // The liveness probe FIRST — live sessions mean a reload is
                    // re-attaching (the id-restore effect owns that path).
                    const listRes = await fetch("/api/term", {
                        method: "POST",
                        headers: {"Content-Type": "application/json"},
                        body: JSON.stringify({action: "list"}),
                    });
                    if (listRes.ok) {
                        const listData = (await listRes.json()) as {sessions?: Array<{closed: boolean}>};
                        const anyLive = (listData.sessions ?? []).some((s) => !s.closed);
                        if (anyLive) return;
                    }
                    // Cold start — read the persisted contexts and re-create them.
                    const res = await fetch("/api/term", {
                        method: "POST",
                        headers: {"Content-Type": "application/json"},
                        body: JSON.stringify({action: "persisted"}),
                    });
                    if (res.ok) {
                        const data = (await res.json()) as {records?: Array<{kind: "shell" | "python"; cwd: string; extraEnv: Record<string, string> | null}>};
                        const records = data.records ?? [];
                        if (records.length > 0) {
                            bufRef.current += `[restored] re-creating ${records.length} terminal session${records.length === 1 ? "" : "s"} from the last run\n`;
                            scheduleFlush();
                            for (const record of records) {
                                await startSession(record.kind, record.cwd, record.extraEnv ? {extraEnv: record.extraEnv} : undefined);
                            }
                            return;
                        }
                    }
                } catch {
                    /* offline — the plain first shell below */
                }
                void startSession("shell");
            })();
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [active, sessions.length, restricted, trustResolved]);

    // ─── Attach the SSE stream for the active session. the
    // buffer is RESET first — the server replays the session's full
    // history on connect, which used to be appended onto the PREVIOUS
    // session's scrollback when switching sessions.
    React.useEffect(() => {
        esRef.current?.close();
        esRef.current = null;
        // (5) the running tracker belongs to the ACTIVE session — a fresh
        // attach (session switch / restart) starts it clean.
        clearRunning();
        if (!activeId) {
            bufRef.current = "";
            setLines("");
            return;
        }
        bufRef.current = pendingHeaderRef.current;
        pendingHeaderRef.current = "";
        setLines(bufRef.current);
        // residual — the URL may need a one-shot ticket minted
        // first (token mode), so construction is async; a cleanup
        // before the mint lands just never connects.
        let es: EventSource | null = null;
        const wireStream = (stream: EventSource) => {
            stream.onmessage = (ev: MessageEvent<string>) => {
                if (!ev.data) return; // keep-alive comment
                try {
                    const msg = JSON.parse(ev.data) as { out?: string; exit?: number };
                    if (typeof msg.out === "string") {
                        bufRef.current += msg.out;
                        scheduleFlush();
                        // (5) live output while a command is presumed running — the
                        // quiet timer decides when the prompt has come back.
                        armRunningQuiet();
                    }
                    if (typeof msg.exit === "number") {
                        setExited(msg.exit);
                        clearRunning();
                        bufRef.current += `\n[process exited with code ${msg.exit}]\n`;
                        scheduleFlush();
                    }
                } catch {
                    /* malformed event — ignore */
                }
            };
            // (6) a successful (re)connect clears a TRANSIENT "conn lost"
            // sentinel — but never a real exit code, which came from the
            // session itself (EventSource auto-reconnects in the background).
            stream.onopen = () => {
                setExited((prev) => (prev === -1 ? null : prev));
            };
            stream.onerror = () => {
                // (6) Stream dropped (server restart / session gone / network).
                // The old handler rendered this as "exit 0" — success-looking
                // fiction. -1 is the distinct CONNECTION-LOST sentinel: it shows
                // a "conn lost" chip (not an exit code) and disables the input
                // until a reconnect (onopen) or a genuine exit event resolves
                // the real state.
                if (activeIdRef.current === activeId) {
                    setExited((prev) => prev ?? -1);
                }
            };
        };
        // THE RESILIENT TICKETED STREAM — every (re)connect mints a fresh
        // single-use ticket (token mode) and the wrapper owns the retry
        // ladder, so a mid-session drop reconnects instead of dying on a
        // consumed ticket (see OpenTicketedEventSource).
        const stream = OpenTicketedEventSource(`/api/term/stream?id=${encodeURIComponent(activeId)}`);
        es = stream;
        esRef.current = stream;
        wireStream(stream);
        return () => {
            es?.close();
            if (flushTimerRef.current) {
                clearTimeout(flushTimerRef.current);
                flushTimerRef.current = null;
            }
            if (runningQuietTimerRef.current) {
                clearTimeout(runningQuietTimerRef.current);
                runningQuietTimerRef.current = null;
            }
        };
    }, [activeId, scheduleFlush, clearRunning, armRunningQuiet]);

    // Keep the view pinned to the bottom while the user hasn't scrolled up.
    React.useEffect(() => {
        const el = scrollRef.current;
        if (el && stickBottomRef.current) {
            el.scrollTop = el.scrollHeight;
        }
    }, [lines]);

    /** startSession gained an optional cwd OVERRIDE — the
     *  "Open in Terminal" context-menu action (folders, subfolders and
     *  files) resolves the target's absolute path and starts a shell
     *  session right there (or `cd`s an existing session — see the
     *  praxam:term-cd listener below). */
    const startSession = React.useCallback(
        async (kind: "shell" | "python", cwdOverride?: string, opts?: {asSplit?: boolean; extraEnv?: Record<string, string> | null}) => {
            if (restrictedRef.current) return;
            setStarting(true);
            try {
                const outcome = await requestTermStart(kind, cwdOverride || projectRoot, opts?.extraEnv);
                if (!outcome.ok) {
                    bufRef.current += `\n[error] ${outcome.error}\n`;
                    scheduleFlush();
                    return;
                }
                const info: TermSessionInfo = outcome.info;
                pendingHeaderRef.current = opts?.asSplit
                    ? ""
                    : `[${info.kind === "python" ? "python" : info.shell} in ${info.cwd}]\n`;
                setSessions((prev) => [...prev, info]);
                if (opts?.asSplit) {
                    setSplitId(info.id);
                } else {
                    setActiveId(info.id);
                }
                setExited(null);
                scheduleFlush();
                if (!opts?.asSplit) requestAnimationFrame(() => inputRef.current?.focus());
            } finally {
                setStarting(false);
            }
        },
        [projectRoot, scheduleFlush]
    );

    const killActive = React.useCallback(async () => {
        if (!activeId) return;
        await fetch("/api/term", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({action: "kill", id: activeId}),
        }).catch(() => undefined);
    }, [activeId]);

    /** — kill + remove one session chip; activates a sibling. */
    // eslint's memoization check requires the setters this closes over to be
    // listed even though React guarantees their identity — see the dep array.
    const closeSession = React.useCallback(async (id: string) => {
        await fetch("/api/term", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({action: "kill", id}),
        }).catch(() => undefined);
        // closing the SPLIT session closes the pane with it (the
        // pane used to keep rendering the dead session id forever).
        if (splitIdRef.current === id) setSplitId(null);
        const rest = sessionsRef.current.filter((s) => s.id !== id);
        // Keep the ref mirror in sync with the state write: callers invoke
        // this in tight loops (Kill-all), and the mirror is render-time —
        // without the sync assignment every later call in the SAME tick
        // recomputed from the STALE pre-close list, resurrecting chips the
        // user had just killed.
        sessionsRef.current = rest;
        setSessions(rest);
        if (activeIdRef.current === id) {
            if (rest.length > 0) {
                setActiveId(rest[rest.length - 1].id);
                setExited(null);
            } else {
                setActiveId(null);
                setExited(null);
            }
        }
    }, [setActiveId, setExited, setSessions, setSplitId]);

    const sendInput = React.useCallback(
        async (text: string) => {
            // Fix: read the active id from the REF, not the closure.
            // The "Run in Terminal" flow queues its command ~600ms after
            // startSession resolves; the captured submit/sendInput still saw
            // the PREVIOUS render's activeId (null for the first session) and
            // silently dropped the write — the command echoed locally but
            // never reached the shell.
            const id = activeIdRef.current;
            if (!id || exited !== null) return;
            await fetch("/api/term", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({action: "write", id, input: text}),
            }).catch(() => undefined);
        },
        [exited]
    );

    // ── SIGINT/SIGTERM for the active session (2a) ──
    // /api/term has had an `action:"signal"` branch for a while, but
    // NOTHING ever called it — the Ctrl+C handler below wrote the raw
    // \x03 byte into the session's stdin instead, which with piped
    // (non-PTY) sessions is just data: it never interrupts anything and
    // merely litters the shell's input line. This finally fires the
    // signal path.
    const sendSignal = React.useCallback(
        async (signal: "SIGINT" | "SIGTERM") => {
            const id = activeIdRef.current;
            if (!id || exited !== null) return;
            await fetch("/api/term", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({action: "signal", id, signal}),
            }).catch(() => undefined);
        },
        [exited]
    );

    const activeSession = sessions.find((s) => s.id === activeId) ?? null;

    /* the Split dropdown's move-in candidates: every session that
     * could move into the split pane (NOT the split session itself, and
     * NOT the active session — the tab-hover picker's guard, so the
     * same session can never appear in both panes at once), capped at
     * the ~6 most recent. */
    const splitCandidates = React.useMemo(
        () => sessions.filter((s) => s.id !== splitId && s.id !== activeId).slice(-6),
        [sessions, splitId, activeId]
    );

    // ── scrollback find matches + the current hit's absolute range ──
    // Computed against the RAW buffer (with ANSI codes) so the highlight
    // can slice the raw stream; matching itself runs on the stripped text
    // (a query for "0" must not hit the digits inside color escapes).
    const findMatches = React.useMemo(
        () => (find.on ? findScrollbackMatches(lines, deferredFindQ) : []),
        [find.on, lines, deferredFindQ]
    );
    const currentFindMatch =
        findMatches.length > 0
            ? findMatches[Math.min(find.i, findMatches.length - 1)]
            : null;
    // Memoized so the find-overlay effect below sees a stable hit identity
    // (the element out of findMatches is referentially stable per flush).
    const currentHit = React.useMemo(
        () =>
            currentFindMatch
                ? {
                    start: currentFindMatch.bufOffset + currentFindMatch.rawStart,
                    end: currentFindMatch.bufOffset + currentFindMatch.rawEnd,
                }
                : null,
        [currentFindMatch]
    );
    // URL segmentation of the raw buffer — memoized per flush.
    const linkSegments = React.useMemo(() => splitTerminalLinks(lines), [lines]);

    const findNext = React.useCallback(() => {
        if (findMatches.length === 0) return;
        setFind((f) => ({...f, i: (f.i + 1) % findMatches.length}));
    }, [findMatches.length]);
    const findPrev = React.useCallback(() => {
        if (findMatches.length === 0) return;
        setFind((f) => ({...f, i: (f.i - 1 + findMatches.length) % findMatches.length}));
    }, [findMatches.length]);
    const openFind = React.useCallback(() => {
        setFind({on: true, q: "", i: 0});
        requestAnimationFrame(() => findInputRef.current?.focus());
    }, []);
    const closeFind = React.useCallback(() => {
        setFind({on: false, q: "", i: 0});
        requestAnimationFrame(() => inputRef.current?.focus());
    }, []);

    // Scroll the CURRENT find hit to the middle of the scrollback —
    // the hit renders as a real <mark> element, so its offsetTop (the
    // container is position:relative) is exact even across wrapped
    // lines; no row-height estimation needed.
    React.useEffect(() => {
        if (!find.on || !currentHit) return;
        const container = scrollRef.current;
        const mark = container?.querySelector<HTMLElement>("mark[data-term-find-hit]");
        if (container && mark) {
            container.scrollTop = Math.max(0, mark.offsetTop - container.clientHeight / 2);
            // Scrolled away from the bottom — drop the stick so new output
            // doesn't yank the view off the match.
            stickBottomRef.current = false;
            setStick(false);
        }
    }, [find.on, find.i, deferredFindQ, currentHit]);

    /** — local echo: piped shells never echo stdin, so the
     *  transcript would show bare output. Echo the submitted line with a
     *  colored prompt. (Client-side only: a session re-attach replays the
     *  raw server history, so echo lines don't survive a switch.) */
    const echoCommand = React.useCallback(
        (cmd: string) => {
            const p = activeSession?.kind === "python" ? "\x1b[32m>>>\x1b[0m " : "\x1b[36m$\x1b[0m ";
            bufRef.current += `${p}\x1b[1m${cmd}\x1b[0m\n`;
            scheduleFlush();
        },
        [activeSession, scheduleFlush]
    );

    /* — scrollback find is ANSI-aware on both ends: the
      *  matches are computed over the stripped text (see term-text.ts)
      *  while the highlighted <mark> slices the RAW buffer, so colors
      *  inside the hit survive. */
    const findTotal = findMatches.length;
    const findCurrent = findTotal > 0 ? Math.min(find.i, findTotal - 1) + 1 : 0;

    const submit = React.useCallback(
        (value: string, opts?: { skipHistory?: boolean }) => {
            historyIdxRef.current = -1;
            draftRef.current = "";
            setInput("");
            setSearch({on: false, q: "", i: 0});
            if (!value.trim()) {
                // Still send a bare newline so the REPL advances. An EMPTY
                // Enter is also the "I'm at the prompt" gesture (5) — it
                // clears the running tracker, so a later empty-input Ctrl+C
                // stays cosmetic instead of SIGINTing a session that is idle
                // at its prompt.
                clearRunning();
                void sendInput("\n");
                return;
            }
            // (5) a foreground command is now (presumed) running — a piped
            // shell prints no prompt, so Ctrl+C while the input is EMPTY must
            // still fire the signal (see onInputKeyDown).
            runningRef.current = true;
            if (runningQuietTimerRef.current) {
                clearTimeout(runningQuietTimerRef.current);
                runningQuietTimerRef.current = null;
            }
            if (!opts?.skipHistory) {
                const h = historyRef.current;
                if (h[h.length - 1] !== value) {
                    h.push(value);
                    saveHistory(h);
                }
            }
            echoCommand(value);
            void sendInput(value + "\n");
        },
        [echoCommand, sendInput, clearRunning]
    );

    // ─── "Open in Terminal" ──────────────────────────────────
    /** The Explorer's Open-in-Terminal action dispatches
     *  praxam:term-cd { cwd } (the page switches to the Terminal tab).
     *  Here: with a live SHELL session, `cd` into the directory (quoted —
     *  paths may contain spaces); without one, start a fresh shell
     *  session rooted there. A python REPL session is left alone — cd is
     *  a shell concept — and a new shell session is started instead.
     *  RACE GUARD: claiming startedOnceRef BEFORE the async start keeps
     *  the auto-start effect (which fires when the page switches this
     *  tab active a tick later, while sessions state is still empty)
     *  from spawning a SECOND default-cwd session. */
    React.useEffect(() => {
        const onTermCd = (e: Event) => {
            const cwd = (e as CustomEvent).detail?.cwd;
            // optional `command` — "Run in Terminal" (the file
            // right-click action) cds to the directory and then executes the
            // command (e.g. `python3 "QuickSort.py"`) in the shell session,
            // exactly like typing it. When no shell session exists yet, the
            // command rides the fresh session's startup queue below.
            const command = (e as CustomEvent).detail?.command;
            if (typeof cwd !== "string" || !cwd.trim()) return;
            const session = sessionsRef.current.find((s) => s.id === activeIdRef.current);
            if (session && session.kind === "shell" && exited === null) {
                submit(`cd "${cwd}"`, {skipHistory: true});
                if (typeof command === "string" && command.trim()) {
                    // A tick later so the cd lands in the SAME session first.
                    setTimeout(() => submit(command, {skipHistory: true}), 120);
                }
                // Keep the rendered prompt label in sync with the shell's new
                // working directory (the label shows the session's creation cwd
                // otherwise — typed `cd`s update it too, see submit usage note).
                setSessions((prev) => prev.map((s) => (s.id === activeIdRef.current ? {...s, cwd} : s)));
                requestAnimationFrame(() => inputRef.current?.focus());
            } else {
                startedOnceRef.current = true;
                void startSession("shell", cwd).then(() => {
                    if (typeof command === "string" && command.trim()) {
                        // Fresh shell: give the process + its SSE stream a beat to
                        // come up before the command rides in.
                        setTimeout(() => submit(command, {skipHistory: true}), 600);
                    }
                });
            }
        };
        window.addEventListener("praxam:term-cd", onTermCd);
        return () => window.removeEventListener("praxam:term-cd", onTermCd);
    }, [exited, submit, startSession]);

    /** — Ctrl+L: clear the client scrollback AND the server
     *  backlog so a later re-attach doesn't resurrect it. */
    const clearScreen = React.useCallback(async () => {
        bufRef.current = "";
        setLines("");
        if (activeIdRef.current) {
            await fetch("/api/term", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({action: "clear", id: activeIdRef.current}),
            }).catch(() => undefined);
        }
    }, []);

    /** the menubar's View ▸ Clear terminal item pops the same
     *  clearScreen as the panel's trash button / Ctrl+L. */
    React.useEffect(() => {
        const onClear = () => void clearScreen();
        window.addEventListener("praxam:term-clear", onClear);
        return () => window.removeEventListener("praxam:term-clear", onClear);
    }, [clearScreen]);

    /** the Terminal menu's commands — new sessions,
     *  clear / kill / kill-all, send-selection and focus. Same events the
     *  navbar dispatches; `active` gates focus to the visible panel. */
    React.useEffect(() => {
        const onCommand = (e: Event) => {
            const detail = (e as CustomEvent).detail as
                | { command: string; text?: string }
                | undefined;
            const cmd = detail?.command;
            if (!cmd) return;
            if (cmd === "new-shell") {
                void startSession("shell");
            } else if (cmd === "new-python") {
                void startSession("python");
            } else if (cmd === "clear") {
                void clearScreen();
            } else if (cmd === "kill-active") {
                if (activeIdRef.current) void closeSession(activeIdRef.current);
            } else if (cmd === "kill-all") {
                for (const s of sessionsRef.current) void closeSession(s.id);
            } else if (cmd === "send-selection") {
                const text = (detail.text ?? "").trim();
                if (text) void sendInput(text.endsWith("\n") ? text : `${text}\n`);
            } else if (cmd === "focus") {
                if (active) requestAnimationFrame(() => inputRef.current?.focus());
            }
        };
        window.addEventListener("praxam:terminal-command", onCommand);
        return () => window.removeEventListener("praxam:terminal-command", onCommand);
    }, [startSession, clearScreen, closeSession, sendInput, active]);

    /** Reverse-i-search matches, newest-first. */
    const searchMatches = React.useMemo(() => {
        if (!search.on) return [] as string[];
        const q = search.q.toLowerCase();
        return historyRef.current
            .slice()
            .reverse()
            .filter((h) => h.toLowerCase().includes(q));
    }, [search.on, search.q]);

    const currentMatch = searchMatches.length > 0 ? searchMatches[Math.min(search.i, searchMatches.length - 1)] : null;

    const scrollToBottom = React.useCallback(() => {
        const el = scrollRef.current;
        if (el) el.scrollTop = el.scrollHeight;
        stickBottomRef.current = true;
        setStick(true);
    }, []);

    const copyScrollback = React.useCallback(async () => {
        const plain = lines.replace(ANSI_RE, "");
        try {
            await navigator.clipboard.writeText(plain);
            setCopied(true);
            setTimeout(() => setCopied(false), 1200);
        } catch {
            /* clipboard denied — ignore */
        }
    }, [lines]);

    // Readline-style line editing. All operate on the native
    // input's caret so the user sees exactly what a terminal would do.
    const onInputKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
        const el = inputRef.current;
        const caret = el?.selectionStart ?? input.length;
        const end = el?.selectionEnd ?? input.length;

        // ── Reverse-i-search mode (Ctrl+R) ─────────────────────────────
        if (search.on) {
            if (e.key === "Enter") {
                e.preventDefault();
                if (currentMatch != null) submit(currentMatch);
                else setSearch({on: false, q: "", i: 0});
                return;
            }
            if (e.key === "Escape") {
                e.preventDefault();
                setSearch({on: false, q: "", i: 0});
                setInput(draftRef.current);
                return;
            }
            if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "r") {
                e.preventDefault();
                setSearch((s) => ({...s, i: Math.min(s.i + 1, Math.max(0, searchMatches.length - 1))}));
                return;
            }
            if (e.key === "ArrowUp" || e.key === "ArrowDown") {
                e.preventDefault();
                return;
            }
            // Everything else falls through to the input (query editing) —
            // reset the match index on any query change via onChange below.
            return;
        }

        if (e.key === "Enter") {
            e.preventDefault();
            submit(input);
            return;
        }
        if (e.key === "ArrowUp") {
            e.preventDefault();
            // ENTERING history fresh (idx === -1) — RE-SYNC from the
            // persisted store first: the SPLIT pane (or another app
            // window) pushes commands into the same store, and a
            // mount-only snapshot made ↑ replay a stale tail (commands
            // typed in the other pane after this one opened never
            // appeared here). Mid-navigation keeps the snapshot — the
            // indexes must stay stable while walking.
            if (historyIdxRef.current === -1) {
                historyRef.current = loadHistory();
            }
            const h = historyRef.current;
            if (h.length === 0) return;
            if (historyIdxRef.current === -1) {
                draftRef.current = input;
                historyIdxRef.current = h.length - 1;
            } else {
                historyIdxRef.current = Math.max(0, historyIdxRef.current - 1);
            }
            const value = h[historyIdxRef.current] ?? "";
            setInput(value);
            requestAnimationFrame(() => el?.setSelectionRange(value.length, value.length));
            return;
        }
        if (e.key === "ArrowDown") {
            e.preventDefault();
            const h = historyRef.current;
            if (historyIdxRef.current === -1) return;
            historyIdxRef.current += 1;
            if (historyIdxRef.current >= h.length) {
                historyIdxRef.current = -1;
                setInput(draftRef.current);
            } else {
                const value = h[historyIdxRef.current] ?? "";
                setInput(value);
                requestAnimationFrame(() => el?.setSelectionRange(value.length, value.length));
            }
            return;
        }

        // ── Control keys (readline emulation) ──────────────────────────
        if (e.ctrlKey || e.metaKey) {
            const k = e.key.toLowerCase();
            // Ctrl+Shift+F — open the scrollback find bar (2b). The app's
            // global Ctrl+Shift+F (format file) ignores keystrokes from an
            // <input>, so the terminal owns the combo while its input is
            // focused.
            if (k === "f" && e.shiftKey) {
                e.preventDefault();
                openFind();
                return;
            }
            // Ctrl+C — send a REAL SIGINT to the session via /api/term's
            // signal action (2a). The old handler wrote the raw \x03 byte
            // into the session's stdin — with piped (non-PTY) sessions that
            // byte is just input data; it never interrupts the foreground
            // process and only dirties the shell's input line. The local
            // "^C" echo stays as the tty-style visual and the pending line is
            // cleared exactly like the line discipline would.
            //
            // (5) The guard used to skip the signal whenever the input was
            // EMPTY on a shell session — but the most common Ctrl+C use is
            // interrupting the RUNNING foreground command, exactly when the
            // input line IS empty. Now the client-side tracker decides: fire
            // the SIGINT whenever it believes a command is running. The
            // idle-at-prompt guard survives for the genuinely idle case
            // (empty input + nothing running) as tty semantics — Ctrl+C at
            // an idle prompt clears the line rather than signaling. Server
            // side, /api/term signals the session's whole PROCESS GROUP
            // (sessions spawn detached) and the shell runs `trap 'true' INT`,
            // so the foreground command dies while the session survives —
            // verified empirically; a python session's kernel takes the
            // signal as a KeyboardInterrupt and the prompt returns.
            if (k === "c" && !e.shiftKey) {
                e.preventDefault();
                const hasLine = input.length > 0;
                const isPython = activeSession?.kind === "python";
                if (hasLine || isPython || runningRef.current) void sendSignal("SIGINT");
                bufRef.current += "^C\n";
                scheduleFlush();
                setInput("");
                setSearch({on: false, q: "", i: 0});
                return;
            }
            // Ctrl+D — EOF byte (exits the Python REPL).
            if (k === "d") {
                e.preventDefault();
                if (!input) {
                    void sendInput("\x04");
                    bufRef.current += "^D\n";
                    scheduleFlush();
                }
                return;
            }
            // Ctrl+L — clear screen (client + server backlog).
            if (k === "l") {
                e.preventDefault();
                void clearScreen();
                return;
            }
            // Ctrl+A / Ctrl+E — home / end.
            if (k === "a") {
                e.preventDefault();
                el?.setSelectionRange(0, 0);
                return;
            }
            if (k === "e") {
                e.preventDefault();
                const len = input.length;
                el?.setSelectionRange(len, len);
                return;
            }
            // Ctrl+U — kill from line start to the caret.
            if (k === "u") {
                e.preventDefault();
                setInput(input.slice(Math.min(caret, end)));
                requestAnimationFrame(() => el?.setSelectionRange(0, 0));
                return;
            }
            // Ctrl+K — kill from the caret to the line end.
            if (k === "k") {
                e.preventDefault();
                setInput(input.slice(0, Math.min(caret, end)));
                requestAnimationFrame(() => el?.setSelectionRange(input.length, input.length));
                return;
            }
            // Ctrl+W — kill the word before the caret.
            if (k === "w") {
                e.preventDefault();
                let i = Math.min(caret, end);
                while (i > 0 && input[i - 1] === " ") i -= 1;
                while (i > 0 && input[i - 1] !== " ") i -= 1;
                setInput(input.slice(0, i) + input.slice(Math.min(caret, end)));
                requestAnimationFrame(() => el?.setSelectionRange(i, i));
                return;
            }
            // Ctrl+R — enter reverse-i-search.
            if (k === "r") {
                e.preventDefault();
                draftRef.current = input;
                setSearch({on: true, q: input, i: 0});
                return;
            }
        }
    };

    // restricted mode replaces the WHOLE panel body with the gate
    // notice (all hooks above keep running: existing sessions keep their
    // server-side state — nothing is killed — and re-render the moment
    // a trust decision lands via praxam:trust-changed).
    if (restricted) {
        return (
            <div
                className="h-full flex flex-col items-center justify-center gap-3 bg-zinc-950 px-6 text-center"
                data-tutorial="terminal-panel"
            >
                <Lock className="size-5 text-amber-400" aria-hidden/>
                <p className="text-xs text-zinc-300">
                    Terminal disabled — this workspace is in restricted mode.
                </p>
                <Button
                    variant="outline"
                    size="sm"
                    className="h-7 gap-1.5 text-[11px]"
                    onClick={() => {
                        // The page-mounted trust dialog opens through the
                        // window-event bridge (this panel's own hook
                        // instance renders no dialog).
                        window.dispatchEvent(new CustomEvent(OPEN_TRUST_DIALOG_EVENT));
                    }}
                >
                    <ShieldCheck className="size-3.5"/>
                    Review trust
                </Button>
            </div>
        );
    }

    return (
        <div
            className="h-full flex flex-col overflow-hidden bg-zinc-950"
            data-tutorial="terminal-panel"
            onClick={() => {
                // Click anywhere in the terminal focuses the input line.
                if (document.activeElement !== inputRef.current && exited === null && activeId) {
                    inputRef.current?.focus();
                }
            }}
        >
            {/* Session toolbar — role="tablist" supplies the missing parent
                list for the session tabs below (they were role="tab" divs
                orphaned from any tablist semantics). */}
            <div
                role="tablist"
                className="flex items-center gap-1 px-2 py-1.5 border-b border-zinc-800 bg-zinc-900/60 shrink-0 flex-wrap">
                <TerminalSquare className="size-3.5 text-zinc-400"/>
                <span className="text-xs font-medium text-zinc-200">Terminal</span>
                {sessions.map((s, i) => (
                    <div
                        key={s.id}
                        role="tab"
                        tabIndex={0}
                        aria-selected={s.id === activeId}
                        onClick={() => {
                            setActiveId(s.id);
                            setExited(null);
                        }}
                        // Keyboard parity: the tab was click-only (no
                        // tabIndex / key handler), so keyboard users could
                        // never switch sessions — Enter/Space now run the
                        // exact same activation logic as the click.
                        onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                                e.preventDefault();
                                setActiveId(s.id);
                                setExited(null);
                            }
                        }}
                        className={cn(
                            "group flex items-center h-6 pl-2 pr-1 rounded-md text-[10px] font-medium transition-colors cursor-default",
                            s.id === activeId ? "bg-zinc-700 text-zinc-100" : "text-zinc-400 hover:bg-zinc-800"
                        )}
                        title={`${s.kind === "python" ? "Python REPL" : s.shell} — ${s.cwd}`}
                    >
            <span>
              {s.kind === "python" ? "python" : s.shell} {i + 1}
            </span>
                        {s.id === activeId && exited !== null && (
                            <span className="ml-1 size-1.5 rounded-full bg-rose-500" title="exited"/>
                        )}
                        <button
                            className="ml-1 opacity-0 group-hover:opacity-100 transition-opacity text-zinc-500 hover:text-icon-info"
                            onClick={(ev) => {
                                ev.stopPropagation();
                                // Open THIS session in the split pane (an
                                // already-split pane switches to it). The
                                // active session never splits into itself.
                                if (s.id !== activeId) setSplitId(s.id);
                            }}
                            aria-label={`Open ${s.kind === "python" ? "Python" : s.shell} session ${i + 1} in the split pane`}
                            title="Open in split pane"
                        >
                            <Columns2 className="size-2.5"/>
                        </button>
                        <button
                            className="ml-1 opacity-0 group-hover:opacity-100 transition-opacity text-zinc-500 hover:text-zinc-200"
                            onClick={(ev) => {
                                ev.stopPropagation();
                                void closeSession(s.id);
                            }}
                            aria-label={`Close ${s.kind === "python" ? "Python" : s.shell} session ${i + 1}`}
                            title="Kill and remove this session"
                        >
                            <X className="size-2.5"/>
                        </button>
                    </div>
                ))}
                <div className="flex-1"/>
                {exited !== null && (
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={() => void startSession(activeSession?.kind ?? "shell")}
                        disabled={starting}
                        className="h-6 px-2 gap-1 text-[10px] text-emerald-300 hover:bg-zinc-800 hover:text-emerald-200"
                        title="Start a fresh session of the same kind"
                    >
                        {starting ? <Loader2 className="size-3 animate-spin"/> : <RotateCcw className="size-3"/>}
                        Restart
                    </Button>
                )}
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void startSession("shell")}
                    disabled={starting}
                    className="h-6 px-2 gap-1 text-[10px] text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
                    title="Start a new shell session"
                >
                    {starting ? <Loader2 className="size-3 animate-spin"/> : <Plus className="size-3"/>}
                    Shell
                </Button>
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void startSession("python")}
                    disabled={starting}
                    className="h-6 px-2 gap-1 text-[10px] text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
                    title="Start a Python REPL session (python -i)"
                >
                    {starting ? <Loader2 className="size-3 animate-spin"/> : <Plus className="size-3"/>}
                    Python
                </Button>
                {/* — Split is a DROPDOWN now, not a toggle: a brand-new
                    shell, any existing session moved into the side pane
                    (the tab-hover picker's move, surfaced), and — when a
                    split is open — the close action (the session stays
                    open as a tab). */}
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button
                            variant="ghost"
                            size="sm"
                            disabled={starting}
                            className={cn(
                                "h-6 px-2 gap-1 text-[10px] hover:bg-zinc-800 hover:text-zinc-100",
                                splitId ? "text-icon-info" : "text-zinc-300"
                            )}
                            title={splitId ? "The split pane — pick a session for it or close it" : "Split the terminal — a second session side-by-side"}
                        >
                            <Columns2 className="size-3"/>
                            Split
                            <ChevronDown className="size-2.5"/>
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-72">
                        <DropdownMenuItem
                            onClick={() => void startSession("shell", undefined, {asSplit: true})}
                            className="gap-2 cursor-pointer"
                            title="Start a fresh shell session in the side pane"
                        >
                            <Plus className="size-3.5"/>
                            <span className="flex-1">New shell in split</span>
                        </DropdownMenuItem>
                        {splitCandidates.length > 0 && (
                            <>
                                <DropdownMenuSeparator/>
                                {splitCandidates.map((s) => (
                                    <DropdownMenuItem
                                        key={s.id}
                                        onClick={() => setSplitId(s.id)}
                                        className="gap-2 cursor-pointer"
                                        title={`Move this session into the split pane — ${s.cwd}`}
                                    >
                                        <Columns2 className="size-3.5 text-icon-info"/>
                                        {/* The tab-hover picker's label: shell kind + its
                                    working-directory hint. */}
                                        <span className="flex-1 truncate font-mono text-[10px]">
                                            {s.kind === "python" ? "python" : s.shell} — {s.cwd}
                                        </span>
                                    </DropdownMenuItem>
                                ))}
                            </>
                        )}
                        {splitId && (
                            <>
                                <DropdownMenuSeparator/>
                                <DropdownMenuItem
                                    onClick={() => setSplitId(null)}
                                    className="gap-2 cursor-pointer"
                                    title="Close the side pane — the session stays open as a tab"
                                >
                                    <X className="size-3.5"/>
                                    <span className="flex-1">Close split pane</span>
                                </DropdownMenuItem>
                            </>
                        )}
                    </DropdownMenuContent>
                </DropdownMenu>
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={openFind}
                    className="h-6 px-2 gap-1 text-[10px] text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
                    title="Find in the scrollback (Ctrl+Shift+F) — case-insensitive substring, Enter / Shift+Enter steps through matches"
                >
                    <Search className="size-3"/>
                    Find
                </Button>
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void copyScrollback()}
                    disabled={!lines}
                    className="h-6 px-2 gap-1 text-[10px] text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
                    title="Copy the scrollback (ANSI codes stripped)"
                >
                    {copied ? <Check className="size-3 text-emerald-400"/> : <Copy className="size-3"/>}
                    {copied ? "Copied" : "Copy"}
                </Button>
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void clearScreen()}
                    className="h-6 px-2 gap-1 text-[10px] text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
                    title="Clear the scrollback (Ctrl+L) — also wipes the server replay backlog"
                >
                    <Trash2 className="size-3"/>
                    Clear
                </Button>
                <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void killActive()}
                    disabled={!activeId || exited !== null}
                    className="h-6 px-2 gap-1 text-[10px] text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
                    title="Terminate the active session"
                >
                    <Square className="size-3"/>
                    Kill
                </Button>
            </div>

            {/* Split row: the main scrollback + (open) the resize handle
                + the side pane. The panes' widths are RATIO-DRIVEN
                (splitRatio = the main pane's share, 20–80%), so the drag
                and the keyboard resize share one source of truth. */}
            <div className="flex-1 min-h-0 flex">
            {/* Output scrollback — flex-1 when no split is open; a fixed
                share of the row when one is (the side pane takes the rest). */}
            <div
                ref={scrollRef}
                onScroll={(e) => {
                    const el = e.currentTarget;
                    const stuck = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
                    stickBottomRef.current = stuck;
                    setStick(stuck);
                }}
                className={cn(
                    "relative min-w-0 overflow-y-auto px-3 py-2 font-mono text-[11px] leading-relaxed text-zinc-200 whitespace-pre-wrap break-words",
                    splitId ? "shrink" : "flex-1"
                )}
                style={splitId ? {width: `${(splitRatio * 100).toFixed(2)}%`} : undefined}
            >
                {/* whitespace-pre-wrap — newlines in the PTY
            scrollback were collapsing into spaces (the container used
            normal white-space flow), so `print("a\n\nb")` and command
            output ran together on one line. pre-wrap keeps the line
            breaks AND still wraps over-long lines; break-words keeps a
            single 500-char token from stretching the panel. */}
                {/* The scrollback renders through TerminalScrollback (2c):
            http(s) and www. URLs become clickable links (target _blank,
            rel noreferrer) and the CURRENT find hit is wrapped in a
            <mark> whose offsetTop drives the find bar's scroll. */}
                <TerminalScrollback segments={linkSegments} hit={find.on ? currentHit : null}/>
                {/* Scroll-to-bottom — shown while the view is scrolled up. */}
                {!stick && (
                    <button
                        onClick={scrollToBottom}
                        className="sticky bottom-2 ml-auto flex items-center gap-1 h-6 px-2 rounded-md bg-zinc-800/95 border border-zinc-700 text-[10px] text-zinc-200 hover:bg-zinc-700 shadow-lg"
                        title="Scroll to the latest output"
                    >
                        <ArrowDown className="size-3"/>
                        Latest
                    </button>
                )}
            </div>
            {/* — the split RESIZE handle (the page's panel-gutter
                pattern): a vertical separator with pointer-drag (pointer
                capture + window listeners, rAF-coalesced), keyboard
                arrows (±5%) and double-click-to-reset (50%). The ratio
                clamps to 20–80% so neither pane can vanish. */}
            {splitId && (
                <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="Resize terminal split panes"
                    aria-valuenow={Math.round(splitRatio * 100)}
                    aria-valuemin={20}
                    aria-valuemax={80}
                    tabIndex={0}
                    className="w-1 cursor-col-resize bg-zinc-800 hover:bg-icon-info/60 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-icon-info"
                    onPointerDown={(e) => {
                        if (e.pointerType === "mouse" && e.button !== 0) return;
                        e.preventDefault();
                        (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
                        const container = e.currentTarget.parentElement;
                        if (!container) return;
                        const rect = container.getBoundingClientRect();
                        // rAF-coalesced resize (one render per frame max).
                        const applyRatio = rafThrottle((r: number) => setSplitRatio(r));
                        const onMove = (ev: PointerEvent) => {
                            applyRatio(clampTerminalSplitRatio((ev.clientX - rect.left) / rect.width));
                        };
                        const onUp = () => {
                            applyRatio.cancel();
                            window.removeEventListener("pointermove", onMove);
                            window.removeEventListener("pointerup", onUp);
                            window.removeEventListener("blur", onUp);
                            document.body.style.cursor = "";
                            document.body.style.userSelect = "";
                        };
                        window.addEventListener("blur", onUp);
                        window.addEventListener("pointermove", onMove);
                        window.addEventListener("pointerup", onUp);
                        document.body.style.cursor = "col-resize";
                        document.body.style.userSelect = "none";
                    }}
                    onKeyDown={(e) => {
                        if (e.key === "ArrowLeft") {
                            e.preventDefault();
                            setSplitRatio((r) => clampTerminalSplitRatio(r - 0.05));
                        } else if (e.key === "ArrowRight") {
                            e.preventDefault();
                            setSplitRatio((r) => clampTerminalSplitRatio(r + 0.05));
                        }
                    }}
                    onDoubleClick={() => setSplitRatio(TERMINAL_SPLIT_RATIO_DEFAULT)}
                    title="Drag to resize — arrow keys ±5%, double-click to reset (50%)"
                />
            )}
            {splitId && (
                <TerminalSidePane
                    sessionId={splitId}
                    sessions={sessions}
                    widthPercent={1 - splitRatio}
                    busy={starting}
                    onClose={() => setSplitId(null)}
                    onRestart={() => void startSession("shell", undefined, {asSplit: true})}
                />
            )}
            </div>
            {/* Scrollback find bar (Ctrl+Shift+F / the Find button) — sits
          between the scrollback and the input line. Enter = next,
          Shift+Enter = prev, Esc closes and returns focus to the input.
          (— the markup lives in the shared TerminalFindBar below so
          the SPLIT pane fields the identical affordance.) */}
            {find.on && (
                <TerminalFindBar
                    inputRef={findInputRef}
                    query={find.q}
                    onQueryChange={(q) => setFind((f) => ({...f, q, i: 0}))}
                    onPrev={findPrev}
                    onNext={findNext}
                    onClose={closeFind}
                    current={findCurrent}
                    total={findTotal}
                />
            )}

            {/* Reverse-i-search banner (Ctrl+R) */}
            {search.on && (
                <div
                    className="px-3 py-1 border-t border-amber-500/30 bg-amber-500/10 shrink-0 font-mono text-[10px] text-amber-200 truncate">
                    {currentMatch != null ? (
                        <>
                            <span className="opacity-70">(reverse-i-search)</span>`{search.q}`:{" "}
                            <span className="text-amber-100">{currentMatch}</span>
                        </>
                    ) : (
                        <>
                            <span className="opacity-70">(failed reverse-i-search)</span>`{search.q}`
                        </>
                    )}
                    <span className="ml-2 opacity-60">Enter = run · Ctrl+R = older · Esc = cancel</span>
                </div>
            )}

            {/* Input line */}
            <div className="flex items-center gap-2 px-3 py-1.5 border-t border-zinc-800 bg-zinc-900/60 shrink-0">
                {exited === null ? (
                    <span className="font-mono text-[11px] shrink-0 select-none" aria-hidden>
            {activeSession?.kind === "python" ? (
                <span className="text-emerald-400">&gt;&gt;&gt;</span>
            ) : (
                <span className="text-icon-info">$</span>
            )}
          </span>
                ) : exited === -1 ? (
                    // (6) the distinct connection-lost state — NOT a fake exit
                    // code. Amber like a warning, with the recovery hint on
                    // hover; matched to the size/style of the exit chip.
                    <span
                        className="text-[10px] text-amber-400 shrink-0 font-mono"
                        title="The event stream dropped (server restart / network) — the session may or may not still be alive. Restart above (or start a new Shell / Python) to continue."
                    >
            conn lost
          </span>
                ) : (
                    <span className="text-[10px] text-rose-400 shrink-0 font-mono">exit {exited}</span>
                )}
                <input
                    ref={inputRef}
                    value={input}
                    onChange={(e) => {
                        setInput(e.target.value);
                        if (search.on) setSearch((s) => ({...s, q: e.target.value, i: 0}));
                    }}
                    onKeyDown={onInputKeyDown}
                    disabled={!activeId || exited !== null}
                    spellCheck={false}
                    autoComplete="off"
                    placeholder={
                        exited !== null
                            ? exited === -1
                                ? "Connection lost — Restart above (or start a new Shell / Python)"
                                : "Session exited — Restart above (or start a new Shell / Python)"
                            : activeSession?.kind === "python"
                                ? "Python REPL — expressions, statements, help()… (↑ history · Ctrl+R search)"
                                : "Type a command… (↑ history · Ctrl+R search · Ctrl+L clear · Ctrl+Shift+F find · Ctrl+C interrupt)"
                    }
                    className="flex-1 bg-transparent outline-none font-mono text-[11px] text-zinc-100 placeholder:text-zinc-600"
                    aria-label="Terminal input"
                />
                {activeSession && (
                    <span className="text-[9px] text-zinc-500 truncate max-w-[40%]" title={activeSession.cwd}>
            {activeSession.cwd}
          </span>
                )}
            </div>
        </div>
    );
}

/* ------------------------------------------------------------------ */
/*  Scrollback rendering — URL links + find-hit highlight              */

/* ------------------------------------------------------------------ */

/** Renders the terminal scrollback as alternating plain / URL segments
 *  (2c) and, while the find bar is open, wraps the CURRENT match in a
 *  <mark> (2b).
 *
 *  • Plain pieces go through the shared Ansi pass exactly like the old
 *    single-block render; splitting into per-link pieces is free
 *    because URLs are rare. ESCAPING HARDENING: every piece — URL text
 *    included (the href itself is scheme-constrained by
 *    terminalLinkHref) — is funneled through sanitizeTerminalText so
 *    only printable characters + SGR color codes ever reach <Ansi>;
 *    crafted output can no longer corrupt the surrounding DOM.
 *  • URLs render as anchors (target _blank, rel "noopener noreferrer")
 *    with the linkified styling; scheme-less www. links navigate via
 *    the https:// form (terminalLinkHref — a bare www… href would be
 *    resolved as a relative path). ANSI escapes can never be swallowed
 *    into a URL because the detector excludes control bytes.
 *  • When the find hit overlaps a segment, the segment is split into
 *    head / marked / tail. For a URL piece the anchor is dropped for
 *    that one hit (a partial href would navigate somewhere wrong) —
 *    the text still shows, just marked. The <mark> carries
 *    data-term-find-hit so the find bar's scroll effect can locate it
 *    by offsetTop (the scroll container is position:relative). */
function TerminalScrollback({
                                segments,
                                hit,
                            }: {
    /** URL-segmented raw buffer (see splitTerminalLinks). */
    segments: TermLinkSegment[];
    /** Absolute [start, end) range of the current find hit in the raw
     *  buffer, or null when the find bar is closed / no match. */
    hit: { start: number; end: number } | null;
}) {
    return (
        <>
            {segments.map((seg, i) => {
                const segStart = seg.start;
                const segEnd = seg.start + seg.text.length;
                const overlaps =
                    !!hit && hit.start < segEnd && hit.end > segStart;
                if (!overlaps) {
                    return seg.isUrl ? (
                        <a
                            key={i}
                            href={terminalLinkHref(seg.text)}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="text-icon-info underline decoration-dotted underline-offset-2 hover:text-icon-info"
                            title={sanitizeTerminalText(seg.text)}
                        >
                            {sanitizeTerminalText(seg.text)}
                        </a>
                    ) : (
                        <Ansi key={i} useClasses={false}>
                            {sanitizeTerminalText(seg.text)}
                        </Ansi>
                    );
                }
                const s = Math.max(segStart, hit!.start) - segStart;
                const e = Math.min(segEnd, hit!.end) - segStart;
                return (
                    <React.Fragment key={i}>
                        {s > 0 && (
                            <Ansi useClasses={false}>{sanitizeTerminalText(seg.text.slice(0, s))}</Ansi>
                        )}
                        <mark
                            data-term-find-hit
                            className="rounded-sm bg-amber-400/40 text-zinc-100 ring-1 ring-amber-400/60"
                        >
                            {seg.isUrl ? (
                                sanitizeTerminalText(seg.text.slice(s, e))
                            ) : (
                                <Ansi useClasses={false}>{sanitizeTerminalText(seg.text.slice(s, e))}</Ansi>
                            )}
                        </mark>
                        {e < seg.text.length && (
                            <Ansi useClasses={false}>{sanitizeTerminalText(seg.text.slice(e))}</Ansi>
                        )}
                    </React.Fragment>
                );
            })}
        </>
    );
}

/* ------------------------------------------------------------------ */
/*  Find bar — the shared scrollback-search chrome              */

/* ------------------------------------------------------------------ */

/** The scrollback FIND bar's chrome, shared by the main pane and the
 *  split side pane (#61c): a query input (Enter = next, Shift+Enter =
 *  prev, F3 = next, Esc = close), the live "n / total" counter and
 *  prev/next/close buttons. The STATE and the match math stay with
 *  each caller — only the chrome is shared, so both panes highlight
 *  and step through matches identically. */
function TerminalFindBar({
                             inputRef,
                             query,
                             onQueryChange,
                             onPrev,
                             onNext,
                             onClose,
                             current,
                             total,
                         }: {
    inputRef: React.RefObject<HTMLInputElement | null>;
    query: string;
    onQueryChange: (q: string) => void;
    onPrev: () => void;
    onNext: () => void;
    onClose: () => void;
    /** 1-based index of the current match (0 when none). */
    current: number;
    /** Total matches in the pane's scrollback. */
    total: number;
}) {
    return (
        <div className="flex items-center gap-1.5 px-3 py-1.5 border-t border-zinc-800 bg-zinc-900/60 shrink-0">
            <Search className="size-3.5 text-zinc-400 shrink-0" aria-hidden/>
            <input
                ref={inputRef}
                value={query}
                onChange={(e) => onQueryChange(e.target.value)}
                onKeyDown={(e) => {
                    if (e.key === "Escape") {
                        e.preventDefault();
                        onClose();
                    } else if (e.key === "Enter") {
                        e.preventDefault();
                        if (e.shiftKey) onPrev();
                        else onNext();
                    } else if (e.key === "F3") {
                        e.preventDefault();
                        onNext();
                    }
                }}
                placeholder="Find in scrollback…"
                spellCheck={false}
                autoComplete="off"
                aria-label="Find in terminal scrollback"
                className="flex-1 min-w-0 bg-transparent outline-none font-mono text-[11px] text-zinc-100 placeholder:text-zinc-600"
            />
            <span
                className="text-[10px] tabular-nums text-zinc-400 shrink-0 select-none"
                aria-live="polite"
                title={`${total} match${total === 1 ? "" : "es"} in the scrollback`}
            >
                {current} / {total}
            </span>
            <button
                type="button"
                onClick={onPrev}
                disabled={total === 0}
                className="text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 rounded p-0.5 disabled:opacity-40"
                aria-label="Previous match"
                title="Previous match (Shift+Enter)"
            >
                <ChevronUp className="size-3.5"/>
            </button>
            <button
                type="button"
                onClick={onNext}
                disabled={total === 0}
                className="text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 rounded p-0.5 disabled:opacity-40"
                aria-label="Next match"
                title="Next match (Enter)"
            >
                <ChevronDown className="size-3.5"/>
            </button>
            <button
                type="button"
                onClick={onClose}
                className="text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 rounded p-0.5"
                aria-label="Close find bar"
                title="Close (Esc)"
            >
                <X className="size-3.5"/>
            </button>
        </div>
    );
}


/* ── Terminal split pane (parity) ───────────────────────────────────
 * A second session shown side-by-side with the main one. Self-
 * contained: its OWN EventSource (the server streams every session
 * independently), its own scrollback buffer and input line. Closing
 * the pane keeps the session alive as a tab.
 *
 * the pane now shares the MAIN pane's machinery instead of a
 * bare <Ansi> render: the same URL-splitting TerminalScrollback
 * (clickable http(s)/www. links open exactly like the main pane's),
 * ↑/↓ history over the SAME persisted command store (deduplicated,
 * draft-preserving) and the same find bar (Ctrl/Cmd+F while this
 * pane's input is focused — Ctrl+Shift+F also matches the main
 * pane's combo) with the identical <mark> hit highlight.
 *
 * a dead stream (the session's exit event OR the SSE onerror
 * conn-lost sentinel −1) renders an EXPLICIT ended banner with
 * "Close pane" / "Restart shell here" instead of a silent blank
 * pane; the input disables while dead. A pane rendered without a
 * session record shows an explicit empty state instead. The pane's
 * WIDTH comes from the parent's resize handle (widthPercent). */
function TerminalSidePane({
    sessionId,
    sessions,
    widthPercent,
    busy,
    onClose,
    onRestart,
}: {
    sessionId: string;
    sessions: TermSessionInfo[];
    /** The pane's share of the split row (0.2–0.8, driven by the drag). */
    widthPercent: number;
    /** The parent's starting flag — disables Restart while a session
     *  is being spawned (the toolbar buttons share the same state). */
    busy: boolean;
    onClose: () => void;
    onRestart: () => void;
}) {
    const info = sessions.find((s) => s.id === sessionId) ?? null;
    const [text, setText] = React.useState("");
    const [input, setInput] = React.useState("");
    const [exited, setExited] = React.useState<number | null>(null);
    // #61c — the side pane's own find state (the main pane's bar,
    // retargeted at THIS pane's scrollback).
    const [find, setFind] = React.useState<{ on: boolean; q: string; i: number }>({
        on: false,
        q: "",
        i: 0,
    });
    const scrollRef = React.useRef<HTMLDivElement | null>(null);
    const inputRef = React.useRef<HTMLInputElement | null>(null);
    const findInputRef = React.useRef<HTMLInputElement | null>(null);
    const bufRef = React.useRef("");
    const flushRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const stickBottomRef = React.useRef(true);
    // #61b — ↑/↓ history over the SAME persisted store the main pane
    // uses (one shared command history, like a shell's history file),
    // with the same draft preservation while navigating.
    const historyRef = React.useRef<string[]>([]);
    const historyIdxRef = React.useRef(-1);
    const draftRef = React.useRef("");

    React.useEffect(() => {
        historyRef.current = loadHistory();
    }, []);

    React.useEffect(() => {
        bufRef.current = "";
        setText("");
        setExited(null);
        stickBottomRef.current = true;
        // residual — token mode mints a one-shot ticket first
        // (fail-soft to the plain URL); a cleanup before the mint
        // lands just never connects.
        let es: EventSource | null = null;
        const wireStream = (stream: EventSource) => {
            stream.onmessage = (ev: MessageEvent<string>) => {
                if (!ev.data) return;
                try {
                    const msg = JSON.parse(ev.data) as { out?: string; exit?: number };
                    if (typeof msg.out === "string") {
                        bufRef.current = (bufRef.current + msg.out).slice(-MAX_RENDERED);
                    }
                    if (typeof msg.exit === "number") {
                        setExited(msg.exit);
                        bufRef.current += `\n[process exited with code ${msg.exit}]\n`;
                    }
                    if (flushRef.current) return;
                    flushRef.current = setTimeout(() => {
                        flushRef.current = null;
                        setText(bufRef.current);
                    }, 60);
                } catch {
                    /* ignore malformed frames */
                }
            };
            stream.onopen = () => setExited((prev) => (prev === -1 ? null : prev));
            // #65b — a dropped/404 stream flips the pane into the explicit
            // DEAD state (the main pane's conn-lost sentinel): EventSource
            // auto-reconnects in the background and a later onopen clears
            // the sentinel, exactly like the main pane.
            stream.onerror = () => setExited((prev) => (prev ?? -1));
        };
        const stream = OpenTicketedEventSource(`/api/term/stream?id=${encodeURIComponent(sessionId)}`);
        es = stream;
        wireStream(stream);
        return () => {
            es?.close();
            if (flushRef.current) {
                clearTimeout(flushRef.current);
                // The ref MUST be nulled, not just cleared: onmessage gates
                // on its truthiness, so a stale (already-cancelled) handle
                // left behind by a session switch would block every later
                // flush — the pane stopped rendering output forever.
                flushRef.current = null;
            }
        };
    }, [sessionId]);

    // Stick to the bottom while the pane is scrolled down (a find jump
    // drops the stick so new output doesn't yank the view off the hit).
    React.useEffect(() => {
        const el = scrollRef.current;
        if (el && stickBottomRef.current) {
            el.scrollTop = el.scrollHeight;
        }
    }, [text]);

    // #61a — the main pane's URL segmentation, memoized per flush.
    const linkSegments = React.useMemo(() => splitTerminalLinks(text), [text]);

    // #61c — the main pane's find math over THIS pane's buffer (the
    // deferred query keeps keystrokes off the re-scan hot path).
    const deferredFindQ = React.useDeferredValue(find.q);
    const findMatches = React.useMemo(
        () => (find.on ? findScrollbackMatches(text, deferredFindQ) : []),
        [find.on, text, deferredFindQ]
    );
    const currentFindMatch =
        findMatches.length > 0
            ? findMatches[Math.min(find.i, findMatches.length - 1)]
            : null;
    const currentHit = React.useMemo(
        () =>
            currentFindMatch
                ? {
                    start: currentFindMatch.bufOffset + currentFindMatch.rawStart,
                    end: currentFindMatch.bufOffset + currentFindMatch.rawEnd,
                }
                : null,
        [currentFindMatch]
    );
    const findTotal = findMatches.length;
    const findCurrent = findTotal > 0 ? Math.min(find.i, findTotal - 1) + 1 : 0;
    // Scroll the CURRENT hit to the middle of the pane — the main
    // pane's mark/offsetTop trick (the container is position:relative).
    React.useEffect(() => {
        if (!find.on || !currentHit) return;
        const container = scrollRef.current;
        const mark = container?.querySelector<HTMLElement>("mark[data-term-find-hit]");
        if (container && mark) {
            container.scrollTop = Math.max(0, mark.offsetTop - container.clientHeight / 2);
            stickBottomRef.current = false;
        }
    }, [find.on, find.i, deferredFindQ, currentHit]);

    const findNext = React.useCallback(() => {
        if (findMatches.length === 0) return;
        setFind((f) => ({...f, i: (f.i + 1) % findMatches.length}));
    }, [findMatches.length]);
    const findPrev = React.useCallback(() => {
        if (findMatches.length === 0) return;
        setFind((f) => ({...f, i: (f.i - 1 + findMatches.length) % findMatches.length}));
    }, [findMatches.length]);
    const openFind = React.useCallback(() => {
        setFind({on: true, q: "", i: 0});
        requestAnimationFrame(() => findInputRef.current?.focus());
    }, []);
    const closeFind = React.useCallback(() => {
        setFind({on: false, q: "", i: 0});
        requestAnimationFrame(() => inputRef.current?.focus());
    }, []);

    const send = React.useCallback((data: string) => {
        // FIXED IN PASSING: this used to POST {action:"input"} — an
        // action /api/term never had, so every Enter in the split pane
        // fell through to the route's DEFAULT branch and STARTED A NEW
        // SHELL instead of writing to this session. The write action is
        // the main pane's path.
        void fetch("/api/term", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({action: "write", id: sessionId, input: data}),
        }).catch(() => undefined);
    }, [sessionId]);

    return (
        <div
            style={{width: `${(widthPercent * 100).toFixed(2)}%`}}
            className="min-w-[240px] flex flex-col border-l border-zinc-800 bg-zinc-950/60"
            data-tutorial="terminal-split"
        >
            <div className="flex items-center gap-1 px-2 py-1 border-b border-zinc-800 bg-zinc-900/60 shrink-0">
                <span className="text-[10px] font-mono text-icon-info shrink-0">
                    {info?.kind === "python" ? "python" : info?.shell ?? "shell"} — split
                </span>
                {exited !== null && (
                    <span
                        className="text-[10px] text-rose-400 font-mono shrink-0"
                        title={exited === -1
                            ? "The event stream dropped (server restart / network) — restart below to continue"
                            : "The split session exited"}
                    >
                        {exited === -1 ? "conn lost" : `exit ${exited}`}
                    </span>
                )}
                <div className="flex-1"/>
                <button
                    onClick={openFind}
                    className="text-zinc-500 hover:text-zinc-200 p-0.5"
                    aria-label="Find in the split pane scrollback (Ctrl+F)"
                    title="Find in this pane's scrollback (Ctrl+F)"
                >
                    <Search className="size-3"/>
                </button>
                <button
                    onClick={onClose}
                    className="text-zinc-500 hover:text-zinc-200 p-0.5"
                    aria-label="Close the split pane (the session stays open as a tab)"
                    title="Close the split pane — the session stays open as a tab"
                >
                    <X className="size-3"/>
                </button>
            </div>
            {/* #65c — the empty state: the pane rendered without a session
                record (a stale id that missed the restore validation —
                rare). The SSE stream above still errors into the dead
                sentinel, but the banner below stays hidden without info. */}
            {!info ? (
                <div className="flex-1 min-h-0 flex items-center justify-center px-4">
                    <p className="text-[11px] text-zinc-500 text-center">
                        No session in this pane — use Split to add one.
                    </p>
                </div>
            ) : (
                <div
                    ref={scrollRef}
                    onScroll={(e) => {
                        const el = e.currentTarget;
                        stickBottomRef.current =
                            el.scrollHeight - el.scrollTop - el.clientHeight < 40;
                    }}
                    className="relative flex-1 min-h-0 overflow-y-auto px-2 py-1.5 font-mono text-[11px] leading-relaxed text-zinc-300 whitespace-pre-wrap break-words"
                >
                    {/* #61a — the main pane's link-splitting scrollback
                    renderer: identical anchors (target _blank, noopener
                    noreferrer) and find-hit <mark>s. */}
                    <TerminalScrollback segments={linkSegments} hit={find.on ? currentHit : null}/>
                </div>
            )}
            {/* #61c — the shared find bar chrome, retargeted at this pane. */}
            {find.on && (
                <TerminalFindBar
                    inputRef={findInputRef}
                    query={find.q}
                    onQueryChange={(q) => setFind((f) => ({...f, q, i: 0}))}
                    onPrev={findPrev}
                    onNext={findNext}
                    onClose={closeFind}
                    current={findCurrent}
                    total={findTotal}
                />
            )}
            {/* #65b — the DEAD state: an explicit ended banner with the
                two recovery paths; the input below stays disabled. */}
            {exited !== null && info && (
                <div className="flex flex-wrap items-center gap-2 px-2 py-1.5 border-t border-zinc-800 bg-zinc-900/60 shrink-0">
                    <span className="text-[10px] font-mono text-rose-400 shrink-0">
                        The split session ended{exited === -1 ? " (connection lost)" : ` (exit ${exited})`}.
                    </span>
                    <div className="flex-1"/>
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={onClose}
                        disabled={busy}
                        className="h-6 px-2 gap-1 text-[10px] text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100"
                        title="Close the pane — the ended session stays in the tabs"
                    >
                        <X className="size-3"/>
                        Close pane
                    </Button>
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={onRestart}
                        disabled={busy}
                        className="h-6 px-2 gap-1 text-[10px] text-emerald-300 hover:bg-zinc-800 hover:text-emerald-200"
                        title="Start a fresh shell session in this pane"
                    >
                        {busy ? <Loader2 className="size-3 animate-spin"/> : <RotateCcw className="size-3"/>}
                        Restart shell here
                    </Button>
                </div>
            )}
            <div className="flex items-center gap-2 px-2 py-1 border-t border-zinc-800 bg-zinc-900/60 shrink-0">
                <span className="font-mono text-[11px] shrink-0 select-none" aria-hidden>
                    {info?.kind === "python" ? <span className="text-emerald-400">&gt;&gt;&gt;</span> : <span className="text-icon-info">$</span>}
                </span>
                <input
                    ref={inputRef}
                    value={input}
                    onChange={(e) => setInput(e.target.value)}
                    onKeyDown={(e) => {
                        // the main pane's line discipline, trimmed to
                        // what a lean side pane needs: find toggle, Enter
                        // submit (persisted, deduplicated history) and ↑/↓
                        // navigation with draft preservation.
                        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
                            e.preventDefault();
                            openFind();
                            return;
                        }
                        if (e.key === "Enter") {
                            e.preventDefault();
                            if (exited !== null) return;
                            if (input.trim()) {
                                bufRef.current += `${info?.kind === "python" ? ">>> " : "$ "}${input}\n`;
                                setText(bufRef.current);
                                const h = historyRef.current;
                                if (h[h.length - 1] !== input) {
                                    h.push(input);
                                    saveHistory(h);
                                }
                            }
                            historyIdxRef.current = -1;
                            draftRef.current = "";
                            send(input + "\n");
                            setInput("");
                            return;
                        }
                        if (e.key === "ArrowUp") {
                            e.preventDefault();
                            // ENTERING history fresh (idx === -1) — RE-SYNC
                            // from the persisted store first: the MAIN pane
                            // (or another app window) pushes commands into
                            // the same store, and this pane's mount-only
                            // snapshot made ↑ replay a stale tail. See the
                            // main pane's twin for the full story.
                            if (historyIdxRef.current === -1) {
                                historyRef.current = loadHistory();
                            }
                            const h = historyRef.current;
                            if (h.length === 0) return;
                            if (historyIdxRef.current === -1) {
                                draftRef.current = input;
                                historyIdxRef.current = h.length - 1;
                            } else {
                                historyIdxRef.current = Math.max(0, historyIdxRef.current - 1);
                            }
                            const value = h[historyIdxRef.current] ?? "";
                            setInput(value);
                            requestAnimationFrame(() => inputRef.current?.setSelectionRange(value.length, value.length));
                            return;
                        }
                        if (e.key === "ArrowDown") {
                            e.preventDefault();
                            const h = historyRef.current;
                            if (historyIdxRef.current === -1) return;
                            historyIdxRef.current += 1;
                            if (historyIdxRef.current >= h.length) {
                                historyIdxRef.current = -1;
                                setInput(draftRef.current);
                            } else {
                                const value = h[historyIdxRef.current] ?? "";
                                setInput(value);
                                requestAnimationFrame(() => inputRef.current?.setSelectionRange(value.length, value.length));
                            }
                        }
                    }}
                    disabled={exited !== null || !info}
                    spellCheck={false}
                    autoComplete="off"
                    placeholder={
                        exited !== null
                            ? "Session ended — restart above"
                            : info?.kind === "python"
                                ? "Python REPL (↑ history · Ctrl+F find)"
                                : "Type a command… (↑ history · Ctrl+F find)"
                    }
                    className="flex-1 min-w-0 bg-transparent outline-none font-mono text-[11px] text-zinc-100 placeholder:text-zinc-600"
                    aria-label="Terminal split pane input"
                />
            </div>
        </div>
    );
}
