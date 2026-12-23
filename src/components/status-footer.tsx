"use client";

/**
 * status-footer.tsx — the editor-conventional status bar (extracted from
 * src/app/page.tsx in the "start unloaded" change, where the
 * page hit its max-lines ratchet).
 *
 * Everything here is deliberately SELF-SUFFICIENT: the live chips
 * (cursor position, selection, word/char counts, vim mode, extension
 * status items) subscribe to their own external stores
 * (lib/footer-store, lib/extensions-registry) or window events, so
 * caret moves and background updates re-render only the tiny chip —
 * never the whole IDE page.
 *
 * Contents:
 *   - ExtensionStatusChip — the enabled sandboxed extensions' status
 *     items (external store).
 *   - VimModeChip — NORMAL / INSERT / VISUAL indicator fed by the
 *     CodeViewer's praxam:vim-state events.
 *   - FooterCursorChip / FooterCountsChip — the live "Ln/Col", "Sel N"
 *     and "N words · M chars" chips (footerStore external store).
 *   - Footer — the bar itself (project chip, file path, size, run and
 *     batch indicators, interpreter pill, git branch picker, …).
 */

import * as React from "react";
import dynamic from "next/dynamic";
import {Layers, Timer, Wifi} from "lucide-react";
import {footerStore} from "@/lib/footer-store";
import {getExtensionState, subscribeExtensions} from "@/lib/extensions-registry";
import {cn} from "@/lib/utils";
import {OfflineIndicator} from "@/components/offline-indicator";
import {TestStatusBadge} from "@/components/test-status-badge";
import {EnvInterpreterPill} from "@/components/env-interpreter-pill";
import {
    formatFocusRemaining,
    toggleFocusSession,
    useFocusTimerState,
} from "@/lib/focus-state";
import {NotificationCenterBell} from "@/components/notification-center";

// The branch picker is a code-split dialog host — same dynamic import
// (ssr: false) the page used for it.
const GitBranchPicker = dynamic(() => import("@/components/git-branch-picker").then((m) => m.GitBranchPicker), {ssr: false});

/* ------------------------------------------------------------------ */
/*  Footer / Status bar                                                */
/* ------------------------------------------------------------------ */
/**
 * the live "Ln / Col" + "Sel N" footer indicators.
 *
 * This tiny component subscribes to the `footerStore` external store via
 * useSyncExternalStore. Every caret move (i.e. every keystroke) updates
 * the store — with the old page-level state that re-rendered the ENTIRE
 * IDE page per keystroke ("editing in the editor is very slow like
 * lagging"); now only this ~10-element chip re-renders.
 */

/**
 * Vim mode indicator — the status-bar chip showing NORMAL / INSERT /
 * VISUAL (+ pending keys + macro recording) while vim mode is on. The
 * CodeViewer pushes praxam:vim-state events; this chip re-renders on
 * them alone (never the page).
 */
/**
 * Extension status-bar items — the contributions registered by the
 * enabled sandboxed extensions (word count, clocks, ...). Reads the
 * extensions registry's external store directly so the page never
 * re-renders for it.
 */
function ExtensionStatusChip() {
    const state = React.useSyncExternalStore(subscribeExtensions, getExtensionState, getExtensionState);
    if (state.statusBar.length === 0) return null;
    return (
        <>
            {state.statusBar.slice(0, 4).map((item) => (
                <span
                    key={`${item.extId}:${item.id}`}
                    className="hidden md:inline shrink-0 rounded border bg-muted/40 px-1.5 text-[10px] text-muted-foreground"
                    title={item.tooltip ?? `Extension status item (${item.extId})`}
                >
          {item.text}
        </span>
            ))}
        </>
    );
}

/** The SERVER PORT chip — shows the port the IDE is being served on
 *  (the default is 3333; when busy, the dev server / desktop app
 *  auto-increments by 1 until a free port is found, so the ACTUAL
 *  port can differ). Rendered as a tiny mono chip next to the
 *  interpreter pill. Hidden on the default browser ports (80/443 →
 *  an empty location.port).
 *
 *  The port is read in an EFFECT, never in the state initializer: the
 *  SSR'd first render has no `window` (port ""), while the client's
 *  first render has one (port "3333") — a `typeof window` branch in
 *  the initializer is the textbook hydration mismatch, which
 *  regenerates the whole root on the client. The chip mounts empty
 *  and fills in one effect tick later. */
function ServerPortChip() {
    const [port, setPort] = React.useState("");
    React.useEffect(() => {
        setPort(window.location.port);
    }, []);
    const [copied, setCopied] = React.useState(false);
    if (!port) return null;
    // CLICK-TO-COPY — the chip copies the full serving URL (host +
    // port + /ide) so sharing the local instance is one click instead of
    // reconstructing the address by hand.
    const copyUrl = async () => {
        const url = `${window.location.protocol}//${window.location.hostname}:${port}/ide`;
        try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
        } catch {
            /* clipboard unavailable — the chip stays informational */
        }
    };
    return (
        <button
            type="button"
            onClick={() => void copyUrl()}
            className="hidden sm:inline-flex items-center gap-1 shrink-0 tabular-nums rounded px-0.5 transition-colors hover:bg-foreground/10 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            title={`This IDE is being served on port ${port} — click to copy ${`${window.location.protocol}//${window.location.hostname}:${port}/ide`} (the default is 3333; busy ports auto-increment by 1).`}
            aria-label={`Serving on port ${port} — click to copy the full URL`}
        >
            <Wifi className="size-3 shrink-0" aria-hidden="true"/>
            <code className="font-mono text-[9px] text-foreground/80">{copied ? "copied!" : `:${port}`}</code>
        </button>
    );
}

function VimModeChip() {
    // Self-sufficient: the CodeViewer pushes praxam:vim-state events
    // only while vim mode is ON (payload null when it goes off), so the
    // chip needs no settings prop.
    const [state, setState] = React.useState<{
        mode: string;
        pending?: string;
        message?: string | null;
        recording?: string | null
    } | null>(null);
    React.useEffect(() => {
        const onState = (e: Event) => {
            const d = (e as CustomEvent).detail as {
                mode: string;
                pending?: string;
                message?: string | null;
                recording?: string | null
            } | null;
            setState(d);
        };
        window.addEventListener("praxam:vim-state", onState);
        return () => window.removeEventListener("praxam:vim-state", onState);
    }, []);
    if (!state) return null;
    const mode = state?.mode ?? "normal";
    return (
        <span
            className="hidden md:inline shrink-0 rounded border px-1.5 font-mono text-[10px] uppercase tracking-wide"
            style={{
                borderColor: mode === "insert" ? "rgba(16,185,129,0.4)" : mode === "visual" ? "rgba(59,130,246,0.4)" : "rgba(245,158,11,0.4)",
                color: mode === "insert" ? "#059669" : mode === "visual" ? "#2563eb" : "#b45309",
            }}
            title={`Vim mode — ${mode}${state?.recording ? ` · recording @${state.recording}` : ""}${state?.pending ? ` · pending: ${state.pending}` : ""}`}
        >
      {mode}
            {state?.pending ? ` ${state.pending}` : ""}
            {state?.recording ? " @rec" : ""}
    </span>
    );
}

/** The FOCUS chip — the shared focus session's status-bar twin. It
 *  subscribes to the SAME external store the navbar's Focus menu reads
 *  (lib/focus-state — the FocusSessions widget publishes every
 *  mode/phase/clock change), so the live mm:ss here is exactly the
 *  floating timer's. Clicking drives the SAME praxam:focus-command
 *  events through toggleFocusSession — no timer logic is duplicated
 *  here (idle click = arm + begin the default 25-minute pomodoro;
 *  running/paused click = pause/resume).
 *
 *  FIXED WIDTH + tabular-nums so the countdown never shifts the
 *  footer layout as the digits tick. */
function FocusFooterChip() {
    const snap = useFocusTimerState();
    const active = snap.mode !== "idle";
    // The clock: the live/paused remainder while a session exists; the
    // default 25:00 hint while idle (what a click would start).
    const clock = active
        ? formatFocusRemaining(snap.remainingMs)
        : formatFocusRemaining(25 * 60_000);
    const phaseLabel = snap.phase === "focus" ? "Focus" : "Break";
    const stateLabel =
        snap.mode === "running"
            ? `running — ${clock} of this ${snap.phase === "focus" ? "focus" : "break"} block left`
            : snap.mode === "paused"
                ? `paused — ${clock} held`
                : snap.mode === "armed"
                    ? `armed — ${clock} ready to start`
                    : "idle — click to start a 25-minute focus session";
    return (
        <button
            type="button"
            onClick={() => toggleFocusSession()}
            className={cn(
                "hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded min-w-[4.75rem] justify-center shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring",
                snap.mode === "running"
                    ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20"
                    : snap.mode === "paused"
                        ? "bg-amber-500/10 text-amber-600 dark:text-amber-400 hover:bg-amber-500/20"
                        : snap.mode === "armed"
                            ? "bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20"
                            : "text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
            )}
            title={`Focus session — ${stateLabel}. Click to ${snap.mode === "running" ? "pause" : snap.mode === "paused" ? "resume" : snap.mode === "armed" ? "start the countdown" : "start a 25-minute pomodoro"} (the floating timer carries the full controls).`}
            aria-label={`Focus timer: ${stateLabel}`}
        >
            <Timer className="size-3 shrink-0" aria-hidden="true"/>
            {snap.mode === "running" && (
                <span className="size-1.5 shrink-0 rounded-full bg-emerald-500 animate-pulse" aria-hidden="true"/>
            )}
            <span className="font-mono text-[10px] tabular-nums">
                {phaseLabel} {clock}
            </span>
        </button>
    );
}

function FooterCursorChip({show}: { show: boolean }) {
    const cursorPos = React.useSyncExternalStore(
        footerStore.subscribe,
        footerStore.getCursor,
        footerStore.getCursor
    );
    const selectionInfo = React.useSyncExternalStore(
        footerStore.subscribe,
        footerStore.getSelection,
        footerStore.getSelection
    );
    if (!show) return null;
    return (
        <>
            {cursorPos && (
                <span className="hidden md:inline font-mono tabular-nums shrink-0" title="Cursor position">
          Ln {cursorPos.line}, Col {cursorPos.col}
        </span>
            )}
            {selectionInfo && selectionInfo.chars > 0 && (
                <span
                    className="hidden lg:inline font-mono tabular-nums shrink-0 text-foreground/80"
                    title={`${selectionInfo.chars} characters selected across ${selectionInfo.lines} line${selectionInfo.lines === 1 ? "" : "s"}`}
                >
          Sel {selectionInfo.chars}
        </span>
            )}
        </>
    );
}

/**
 * the live "N words · M chars" footer chip — reads the
 * counts from the same external store, so content changes never
 * re-render the page either.
 */
function FooterCountsChip({show}: { show: boolean }) {
    const counts = React.useSyncExternalStore(
        footerStore.subscribe,
        footerStore.getCounts,
        footerStore.getCounts
    );
    if (!show || !counts) return null;
    // The same counts in two densities: the full "N words · M chars"
    // form on wide bars, and a compact "Nw · Mc" chip below the lg
    // breakpoint — the word/char counts never vanish on narrow panes,
    // they just condense (the full detail stays one hover away).
    const countsTitle = `${counts.words.toLocaleString()} words · ${counts.chars.toLocaleString()} characters · ~${counts.readingMinutes} min read`;
    return (
        <>
            <span
                className="hidden lg:inline font-mono tabular-nums shrink-0"
                title={countsTitle}
            >
                {counts.words.toLocaleString()} words · {counts.chars.toLocaleString()} chars
            </span>
            <span
                className="lg:hidden font-mono tabular-nums shrink-0"
                title={countsTitle}
            >
                {counts.words.toLocaleString()}w · {counts.chars.toLocaleString()}c
            </span>
        </>
    );
}

/**
 * A editor-conventional status bar at the bottom of the screen.
 *
 * Always visible (regardless of `showCursorPositionInFooter` setting)
 * and shows a rich set of contextual information:
 *
 *   Left side:
 *     - Active project name (or "Default")
 *     - Active file path: "folder › file.py"
 *     - File size (e.g., "0.4 KB")
 *     - Cursor position: "Ln 1, Col 1"
 *     - Selection info: "2 chars selected" (when there is one)
 *
 *   Right side:
 *     - Line ending: "LF"
 *     - Encoding: "UTF-8"
 *     - Language mode: "Python"
 *     - Indentation: "Spaces: 4"
 *     - Git branch + dirty file count (when git is available)
 *     - Keyboard shortcuts hint
 *
 * The live cursor position + selection size are read from the
 * `footerStore` external store by the small `FooterCursorChip` below
 * ((U4)) — gated by `showCursorPositionInFooter` — so caret
 * moves no longer re-render the whole page.
 */
export function Footer({
                    showCursor = false,
                    showCounts = false,
                    folderName,
                    fileName,
                    fileSize,
                    isPythonFile,
                    indentWidth,
                    gitBranch,
                    gitDirtyCount,
                    projectName,
                    running,
                    batchRunning = false,
                    batchDone = 0,
                    batchTotal = 0,
                    onOpenBatchDialog,
                    dirty,
                    folderSlug,
                    pythonInterpreter,
                    onPinnedInterpreter,
                    onOpenDependencyManager,
                    onBranchChanged,
                }: {
    showCursor?: boolean;
    /** show the live word/char counts chip. */
    showCounts?: boolean;
    folderName?: string;
    fileName?: string;
    fileSize?: number;
    isPythonFile?: boolean;
    indentWidth?: number;
    gitBranch?: string | null;
    gitDirtyCount?: number;
    projectName?: string;
    running?: boolean;
    /** A "Run All In Folder" batch is streaming in the background —
     *  shows the clickable Run-All chip : the batch
     *  keeps running after its dialog is dismissed, so the footer
     *  carries the always-visible indicator; clicking reopens the
     *  live dialog. */
    batchRunning?: boolean;
    /** Finished files in the running batch (results.length). */
    batchDone?: number;
    /** Total files in the running batch (0 = not announced yet). */
    batchTotal?: number;
    /** Reopen the Run All dialog for the running batch. */
    onOpenBatchDialog?: () => void;
    dirty?: boolean;
    /** The active folder slug + configured interpreter — feed the
     *  EnvInterpreterPill (which also auto-applies the folder's pinned
     *  interpreter, once per folder). */
    folderSlug?: string | null;
    pythonInterpreter?: string | null;
    onPinnedInterpreter?: (pinnedPath: string) => void;
    onOpenDependencyManager?: () => void;
    /** fired after a branch switch/create — the page re-fetches
     *  git status AND refreshes the file tree (a branch swap can change
     *  the files on disk). */
    onBranchChanged?: () => void;
}) {
    // Format the file size human-readably (B / KB / MB).
    const sizeStr = (() => {
        if (fileSize == null) return "";
        if (fileSize < 1024) return `${fileSize} B`;
        if (fileSize < 1024 * 1024) return `${(fileSize / 1024).toFixed(1)} KB`;
        return `${(fileSize / 1024 / 1024).toFixed(1)} MB`;
    })();

    const langMode = isPythonFile ? "Python" : fileName ? "Plain Text" : "";

    return (
        <footer
            className="shrink-0 border-t bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60"
            role="contentinfo"
            aria-label="Status bar"
        >
            <div
                className="px-3 py-1 flex items-center justify-between gap-2 text-[10px] text-muted-foreground overflow-hidden">
                {/* ─── Left side: project, file, size, cursor pos ─────── */}
                <p className="flex items-center gap-2 min-w-0 truncate">
                    {/* Active project chip */}
                    <span
                        className="hidden sm:inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-muted/60 text-foreground/80 font-medium shrink-0"
                        title={`Active project: ${projectName ?? "Default (python_scripts/)"}`}
                    >
            <code className="font-mono text-[9px]">{projectName ?? "Default"}</code>
          </span>

                    {/* File path: folder › file */}
                    {fileName && (
                        <span
                            className="hidden md:inline-flex items-center gap-1 min-w-0 truncate"
                            title={folderName ? `${folderName}/${fileName}` : fileName}
                        >
              {folderName && (
                  <>
                      <span className="truncate text-foreground/70">{folderName}</span>
                      <span className="text-muted-foreground/60">›</span>
                  </>
              )}
                            <span className="truncate text-foreground/90 font-medium">{fileName}</span>
                            {dirty && (
                                <span className="text-amber-500 ml-0.5" title="Unsaved Changes">●</span>
                            )}
            </span>
                    )}

                    {/* File size */}
                    {sizeStr && (
                        <span className="hidden lg:inline tabular-nums shrink-0" title="File size">
              {sizeStr}
            </span>
                    )}

                    {/* Cursor position + selection info — rendered
              by the tiny FooterCursorChip, which subscribes to the
              footerStore external store directly. Typing updates the
              chip WITHOUT re-rendering this page. */}
                    <VimModeChip/>
                    <ExtensionStatusChip/>
                    <OfflineIndicator/>
                    <TestStatusBadge/>
                    <FooterCursorChip show={showCursor}/>

                    {/* live word/char counts — same external-store
              pattern as the cursor chip. */}
                    <FooterCountsChip show={showCounts}/>

                    {/* The shared focus session chip + the notification
              center's bell — same self-sufficient chip pattern (their
              own external stores / window events). */}
                    <FocusFooterChip/>
                    <NotificationCenterBell/>

                    {/* Running indicator */}
                    {running && (
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 shrink-0"
                              title="A script is currently running">
              <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse"/>
              Running
            </span>
                    )}

                    {/* RUN-ALL BATCH INDICATOR : a
              dismissed batch keeps running in the background — this
              always-visible CLICKABLE chip tracks its progress and
              reopens the faded-out dialog on click. */}
                    {batchRunning && (
                        <button
                            type="button"
                            onClick={onOpenBatchDialog}
                            title="A Run All batch is running in the background — click to reopen its dialog"
                            aria-label={`Run All in progress: ${batchDone} of ${batchTotal > 0 ? batchTotal : "an unknown number of"} files finished. Reopen the Run All dialog.`}
                            className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/20 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-emerald-500 transition-colors shrink-0"
                        >
                            <Layers className="size-3 shrink-0"/>
                            <span className="size-1.5 rounded-full bg-emerald-500 animate-pulse shrink-0"/>
                            <span className="font-medium tabular-nums">
                Run All {batchDone}{batchTotal > 0 ? `/${batchTotal}` : ""}
              </span>
                        </button>
                    )}
                </p>

                {/* ─── Right side: interpreter pill, port, lang, indent, encoding, EOL, git ── */}
                <p className="flex flex-wrap items-center gap-2 justify-end shrink-0">
                    <EnvInterpreterPill
                        folderSlug={folderSlug}
                        pythonInterpreter={pythonInterpreter}
                        onPinnedInterpreter={onPinnedInterpreter}
                        onOpenDependencyManager={onOpenDependencyManager}
                    />
                    {/* ── SERVER PORT chip — the port the IDE is actually
              being served on (default 3333; the dev server and the
              desktop app auto-increment by 1 when it is busy). Read
              from window.location ONCE — the port never changes while
              the app runs. Hidden on the default ports 80/443 (empty
              location.port). */}
                    <ServerPortChip/>
                    {langMode && (
                        <span className="hidden sm:inline shrink-0" title="Language mode">
              {langMode}
            </span>
                    )}
                    {indentWidth != null && (
                        <span className="hidden sm:inline shrink-0" title={`Indentation: ${indentWidth} spaces`}>
              Spaces: {indentWidth}
            </span>
                    )}
                    <span className="hidden md:inline shrink-0" title="Encoding">UTF-8</span>
                    <span className="hidden md:inline shrink-0" title="Line ending">LF</span>

                    {/* Git status chip — now a branch PICKER (click to
              switch / create branches) instead of a static label. */}
                    {gitBranch && (
                        <GitBranchPicker
                            current={gitBranch}
                            dirtyCount={gitDirtyCount ?? 0}
                            onBranchSwitched={onBranchChanged}
                        />
                    )}

                    {/* Keyboard shortcut hints */}
                    <span className="flex items-center gap-1 shrink-0">
            <kbd className="px-1 py-0.5 rounded bg-muted text-foreground/80 font-mono text-[9px]">⌘K</kbd>
            <span className="hidden sm:inline">search</span>
          </span>
                    <span className="hidden sm:flex items-center gap-1 shrink-0">
            <kbd className="px-1 py-0.5 rounded bg-muted text-foreground/80 font-mono text-[9px]">⌘↵</kbd>
            <span>run</span>
          </span>
                </p>
            </div>
        </footer>
    );
}