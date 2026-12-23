"use client";

import * as React from "react";
import {
    ChevronRight,
    CircleCheck,
    CircleX,
    Clock,
    Download,
    FolderArchive,
    History,
    Keyboard,
    Play,
    RotateCcw,
    Square,
    Timer,
    Trash2,
    Trophy,
} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Badge} from "@/components/ui/badge";
import {ScrollArea} from "@/components/ui/scroll-area";
import {Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle,} from "@/components/ui/sheet";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {cn} from "@/lib/utils";
import {STORAGE_PREFIX} from "@/lib/config";
import {loadSettings} from "@/lib/settings";
import {EffectiveRunDurationWarningMs, getRunDurationThresholdOverride, setRunDurationThresholdOverride} from "@/lib/run-configs";
import {StartReplayInputRun} from "@/lib/replay-input";
import {toast} from "@/hooks/use-toast";

export interface HistoryEntry {
    /** Unique id (timestamp + random). */
    id: string;
    /** ISO timestamp of when the run started. */
    startedAt: number;
    /** Folder display name. */
    folder: string;
    /** File display name. */
    file: string;
    /** Outcome of the run. */
    ok: boolean;
    /** Exit code (or -1 if killed/failed to start). */
    exitCode: number;
    /** Run duration in ms. */
    durationMs: number;
    /** Captured stdout. */
    stdout: string;
    /** Captured stderr. */
    stderr: string;
    /** Captured figure URLs. */
    figures: { url: string; name: string }[];
    /** Was the output truncated? */
    truncated: boolean;
    /** Was the run killed (timeout / stop)? */
    killed: boolean;
    /** ── RERUN CONTEXT (optional; recorded by the run launcher so the
     *  rerun affordance can relaunch the EXACT same run) ──
     *  Older entries simply lack these fields — the rerun then falls back
     *  to resolving the file by its display name (exactly what selecting
     *  an entry does today), so the feature degrades gracefully instead
     *  of breaking. All fields are optional so saveHistory keeps
     *  accepting every historical entry shape. */
    /** The folder's URL-safe slug (the `folder` field is a display name
     *  only — slugs are how the app actually addresses files). */
    folderSlug?: string;
    /** The file's URL-safe slug. */
    fileSlug?: string;
    /** The interpreter the run used (Settings → pythonInterpreter at
     *  run time) so a rerun hits the SAME env even after a settings
     *  change. */
    interpreter?: string;
    /** The CLI args the run was launched with (the Run args input,
     *  whitespace-split — the app's own run path takes an array). */
    args?: string[];
    /** ── INTERACTIVE INPUT REPLAY: the stdin lines the client answered
     *  during this run, in order (the run journal's stdinLines —
     *  lib/run-journal.ts records them; the page's run launcher copies
     *  them onto the history entry). Entries without interactive input
     *  simply lack the field — the replay affordance hides. */
    stdinLines?: string[];
}

const STORAGE_KEY = `${STORAGE_PREFIX}.run-history`;
const DEFAULT_MAX_ENTRIES = 25;

/**
 * Resolve the configured max-history-entries at call time. Reads the
 * live settings so that a user changing the limit in Settings is
 * honored immediately on the next load/save. Falls back to the
 * default if settings can't be read or the value is invalid.
 */
function getMaxEntries(): number {
    try {
        const s = loadSettings().historyMaxEntries;
        return typeof s === "number" && s >= 1 ? s : DEFAULT_MAX_ENTRIES;
    } catch {
        return DEFAULT_MAX_ENTRIES;
    }
}

/** Load history from localStorage; newest first. */
export function loadHistory(): HistoryEntry[] {
    if (typeof window === "undefined") return [];
    try {
        const raw = window.localStorage.getItem(STORAGE_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw) as HistoryEntry[];
        if (!Array.isArray(parsed)) return [];
        return parsed.slice(0, getMaxEntries());
    } catch {
        return [];
    }
}

/** Per-field cap for persisted stdout/stderr: the full
 *  output used to be embedded in every localStorage entry, so a couple
 *  of large runs pushed the whole history over localStorage's ~5 MB
 *  quota — after which every write threw and was silently dropped, and
 *  run history quietly stopped persisting. */
const MAX_PERSISTED_OUTPUT_CHARS = 100_000;
const OUTPUT_TRIM_NOTE = "\n…[output trimmed for history storage]";

function trimEntryForPersist(e: HistoryEntry): HistoryEntry {
    const stdoutTooLong = (e.stdout?.length ?? 0) > MAX_PERSISTED_OUTPUT_CHARS;
    const stderrTooLong = (e.stderr?.length ?? 0) > MAX_PERSISTED_OUTPUT_CHARS;
    if (!stdoutTooLong && !stderrTooLong) return e;
    return {
        ...e,
        stdout: stdoutTooLong
            ? e.stdout.slice(0, MAX_PERSISTED_OUTPUT_CHARS) + OUTPUT_TRIM_NOTE
            : e.stdout,
        stderr: stderrTooLong
            ? e.stderr.slice(0, MAX_PERSISTED_OUTPUT_CHARS) + OUTPUT_TRIM_NOTE
            : e.stderr,
    };
}

/** Persist history to localStorage. */
export function saveHistory(entries: HistoryEntry[]) {
    if (typeof window === "undefined") return;
    const max = getMaxEntries();
    const trimmed = entries.slice(0, max).map(trimEntryForPersist);
    try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
        // quota exceeded even after per-entry trimming.
        // Drop the oldest entries progressively until it fits, instead of
        // silently discarding the whole write (entries are newest-first, so
        // slice(0, n) keeps the newest n).
        for (let n = trimmed.length - 1; n > 0; n--) {
            try {
                window.localStorage.setItem(STORAGE_KEY, JSON.stringify(trimmed.slice(0, n)));
                return;
            } catch { /* still too big — keep trimming */
            }
        }
        // Even a single entry doesn't fit — clear rather than keep stale data.
        try {
            window.localStorage.removeItem(STORAGE_KEY);
        } catch { /* ignore */
        }
    }
}

interface RunHistoryProps {
    entries: HistoryEntry[];
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onSelect: (entry: HistoryEntry) => void;
    onClear: () => void;
    /** Re-run one entry with its recorded interpreter/args — the
     *  prop-based wiring for the rerun affordance (every entry row gets
     *  a small play button). Called AFTER the APP_RERUN_RUN window
     *  event has been dispatched, so EITHER wiring works on its own:
     *  pass the prop, or listen for the event, or both. Optional — the
     *  rows stay functional without it (the event still fires). */
    onRerun?: (entry: HistoryEntry) => void;
    /** Archived runs from the ACTIVE project's .praxam/outputs/ folder —
     *  the per-project run archive that travels with the project folder
     *  (unlike this drawer's localStorage history). Rendered as their own
     *  section; click loads the archived run's body. Optional. */
    projectArchive?: ArchivedRunSummary[];
    /** Loads one archived run's full body (the page fetches ?load=<file>
     *  and restores it into the output panel). */
    onSelectArchive?: (archiveFile: string) => void;
}

/** One archived run in the project's .praxam/outputs/ folder — the
 *  summary projection /api/project-outputs lists. */
export interface ArchivedRunSummary {
    file: string;
    key: string;
    at: number;
    ok: boolean;
    exitCode: number | null;
    durationMs: number | null;
}

/** The window event every rerun dispatches (detail: the FULL entry,
 *  including the recorded folderSlug/fileSlug/interpreter/args when
 *  the launcher filled them). Page-level code can listen for it with
 *  a plain addEventListener — no prop plumbing required. */
export const RERUN_EVENT_NAME = "APP_RERUN_RUN";

/** Per-file duration threshold popover state key: the file whose popover
 *  is open plus the input's working text ("1.5", "0.5", "60" — SECONDS;
 *  the store converts to ms on save). */
interface ThresholdDraft {
    fileName: string;
    text: string;
}

/**
 * Slide-in drawer showing the last N runs. Each entry is clickable to
 * re-open that run's stdout/stderr/figures in the main output panel
 * without re-running the script.
 *
 * Built on the shadcn Sheet primitive (Radix Dialog) so it gets
 * proper dialog semantics (role="dialog", aria-modal, focus trap,
 * Escape-to-close, focus restoration) for free — the previous
 * hand-rolled motion.aside had none of these.
 *
 * TWO per-row affordances join the rerun button:
 *   ▸ "Replay input" (Keyboard icon) — only on entries that carry
 *     recorded stdinLines: starts the file as a NEW run and feeds the
 *     recorded lines in order (each POSTed to /api/run-input for the
 *     new run id, spaced 250 ms — lib/replay-input.ts). The drawer's
 *     own replay row is abortable through the same Stop button.
 *   ▸ "+ Threshold" (Timer icon) — the per-file run-duration warning
 *     override popover (lib/run-configs.ts): a number in SECONDS
 *     (empty = use the global Settings threshold).
 */
export function RunHistory({
                               entries,
                               open,
                               onOpenChange,
                               onSelect,
                               onClear,
                               onRerun,
                               projectArchive,
                               onSelectArchive,
                           }: RunHistoryProps) {
    const maxEntries = getMaxEntries();
    /** The per-file threshold popover's working state (one open at a time). */
    const [thresholdDraft, setThresholdDraft] = React.useState<ThresholdDraft | null>(null);
    /** The entry currently replaying input + its abort controller — the
     *  row's own stop affordance reaches for exactly this controller. */
    const [replayingId, setReplayingId] = React.useState<string | null>(null);
    const replayAbortRef = React.useRef<AbortController | null>(null);

    /** Re-launch one history entry with its recorded run context. Two
     *  independent channels fire so either wiring works: the window
     *  event (APP_RERUN_RUN — the same event-bus pattern the app's
     *  praxam:export / praxam:file-saved dispatches use) and the onRerun
     *  prop. The drawer intentionally STAYS OPEN on a rerun — the run
     *  streams into the output panel and the user may want to fire
     *  several reruns in a row. */
    const handleRerun = React.useCallback(
        (entry: HistoryEntry) => {
            window.dispatchEvent(
                new CustomEvent<HistoryEntry>(RERUN_EVENT_NAME, {detail: entry})
            );
            onRerun?.(entry);
        },
        [onRerun]
    );

    /** Replay a recorded interactive session: starts the entry's file as
     *  a NEW run and feeds the recorded stdin lines in order (lib/
     *  replay-input.ts — first a cancelable host event so the page can
     *  route the run through the app's own machinery, else a direct
     *  POST /api/run + /api/run-input feed). The feed is abortable —
     *  the in-flight row shows a Stop button wired to the controller. */
    const handleReplayInput = React.useCallback(async (entry: HistoryEntry) => {
        if (replayingId) return;
        const controller = new AbortController();
        replayAbortRef.current?.abort();
        replayAbortRef.current = controller;
        setReplayingId(entry.id);
        try {
            const result = await StartReplayInputRun(entry, {signal: controller.signal});
            if (result.hostHandled) return;
            if (!result.ok && result.error) {
                toast({title: "Input replay failed", description: result.error, variant: "destructive"});
            }
        } catch (err) {
            // The stop affordance aborts silently; anything else is a
            // real failure worth surfacing.
            if ((err as Error)?.name !== "AbortError") {
                toast({title: "Input replay failed", description: (err as Error)?.message ?? "unknown error", variant: "destructive"});
            }
        } finally {
            if (replayAbortRef.current === controller) replayAbortRef.current = null;
            setReplayingId(null);
        }
    }, [replayingId]);

    /** Abort the in-flight input replay (the row's stop affordance). */
    const handleStopReplay = React.useCallback(() => {
        replayAbortRef.current?.abort();
        replayAbortRef.current = null;
        setReplayingId(null);
    }, []);

    /** Save the per-file duration threshold draft (seconds → the store's
     *  ms record; an empty field CLEARS the override back to global). */
    const commitThresholdDraft = React.useCallback(() => {
        if (!thresholdDraft) return;
        const raw = thresholdDraft.text.trim();
        if (raw.length === 0) {
            setRunDurationThresholdOverride(thresholdDraft.fileName, null);
        } else {
            const seconds = Number(raw);
            if (!Number.isFinite(seconds) || seconds <= 0) {
                toast({title: "Invalid threshold", description: "Enter a positive number of seconds (or leave it empty for the global setting).", variant: "destructive"});
                return;
            }
            setRunDurationThresholdOverride(thresholdDraft.fileName, seconds * 1000);
        }
        toast({
            title: raw.length === 0 ? "Threshold override cleared" : "Threshold override saved",
            description: raw.length === 0
                ? `${thresholdDraft.fileName} warns at the global Settings threshold again.`
                : `${thresholdDraft.fileName} warns after ${raw} s (was: the global Settings threshold).`,
        });
        setThresholdDraft(null);
    }, [thresholdDraft]);

    /** Export the history to a CSV file (file, ok, exitCode, durationMs,
     *  startedAt, folder, killed, truncated). Mirrors the BatchDialog's
     *  CSV export pattern. */
    const handleExportCsv = React.useCallback(() => {
        const headers = [
            "file",
            "folder",
            "ok",
            "exitCode",
            "durationMs",
            "startedAt",
            "killed",
            "truncated",
        ];
        const escape = (s: string) => `"${s.replace(/"/g, '""')}"`;
        const rows = entries.map((e) =>
            [
                escape(e.file),
                escape(e.folder),
                String(e.ok),
                String(e.exitCode),
                String(e.durationMs),
                new Date(e.startedAt).toISOString(),
                String(e.killed),
                String(e.truncated),
            ].join(",")
        );
        const csv = [headers.join(","), ...rows].join("\n");
        const blob = new Blob([csv], {type: "text/csv;charset=utf-8"});
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `praxam-run-history-${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
    }, [entries]);

    return (
        <Sheet open={open} onOpenChange={onOpenChange}>
            <SheetContent
                side="right"
                className="w-full sm:w-[420px] sm:max-w-none p-0 gap-0 flex flex-col"
                aria-describedby="run-history-desc"
            >
                <SheetHeader className="px-4 py-3 border-b shrink-0 space-y-1 pr-10">
                    <div className="flex items-center gap-2 min-w-0">
                        <History className="size-4 shrink-0 text-emerald-500"/>
                        <SheetTitle className="text-sm font-semibold truncate">
                            Run history
                        </SheetTitle>
                        <span className="text-xs text-muted-foreground">
              ({entries.length})
            </span>
                    </div>
                    <SheetDescription id="run-history-desc" className="sr-only">
                        Past script runs. Click an entry to re-open its output.
                    </SheetDescription>
                </SheetHeader>

                {/* Toolbar — Export + Clear buttons. */}
                <div className="flex items-center justify-end gap-1 px-3 py-1.5 border-b shrink-0">
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={handleExportCsv}
                        disabled={entries.length === 0}
                        className="h-8 gap-1.5 text-xs"
                        aria-label="Export run history as CSV"
                        title="Export run history as CSV"
                    >
                        <Download className="size-3.5"/>
                        Export CSV
                    </Button>
                    <Button
                        variant="ghost"
                        size="sm"
                        onClick={onClear}
                        disabled={entries.length === 0}
                        className="h-8 gap-1.5 text-xs text-destructive hover:text-destructive"
                        aria-label="Clear all history"
                        title="Clear all history"
                    >
                        <Trash2 className="size-3.5"/>
                        Clear
                    </Button>
                </div>

                <ScrollArea className="flex-1">
                    {/* ── PROJECT ARCHIVE — the .praxam/outputs/ section. The
              localStorage list above is per-BROWSER; this one lives IN the
              project, so it survives browser wipes and travels with the
              moved folder ("anything related to the project should be kept
              in the project .praxam folder"). */}
                    {(projectArchive?.length ?? 0) > 0 && (
                        <div className="px-3 pt-3 pb-1">
                            <div className="flex items-center gap-2 mb-2 px-1">
                                <FolderArchive className="size-3.5 text-icon-info shrink-0"/>
                                <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                                    From this project · .praxam
                                </span>
                                <span className="text-[10px] text-muted-foreground">({projectArchive!.length})</span>
                            </div>
                            <ul className="space-y-0.5">
                                {projectArchive!.slice(0, 20).map((a) => (
                                    <li key={a.file}>
                                        <button
                                            type="button"
                                            disabled={!onSelectArchive}
                                            onClick={() => onSelectArchive?.(a.file)}
                                            className="w-full flex items-center gap-3 px-2 py-2 rounded text-left hover:bg-accent transition-colors group disabled:opacity-50"
                                            title={`Restore the archived run from ${new Date(a.at).toLocaleString()} — stored in this project's .praxam/outputs folder`}
                                        >
                                            {a.ok ? (
                                                <CircleCheck className="size-4 mt-0.5 text-emerald-500 shrink-0"/>
                                            ) : (
                                                <CircleX className="size-4 mt-0.5 text-red-500 shrink-0"/>
                                            )}
                                            <div className="min-w-0 flex-1">
                                                <p className="text-sm truncate group-hover:text-icon-info dark:group-hover:text-icon-info">
                                                    {a.key || a.file}
                                                </p>
                                                <div className="flex items-center gap-2 mt-0.5 text-[10px] text-muted-foreground">
                                                    <span>{formatRelative(a.at)}</span>
                                                    {a.durationMs !== null && (
                                                        <>
                                                            <span>·</span>
                                                            <span>{(a.durationMs / 1000).toFixed(2)}s</span>
                                                        </>
                                                    )}
                                                    {a.exitCode !== null && a.exitCode !== 0 && (
                                                        <Badge variant="outline"
                                                               className="text-[9px] font-mono text-red-500 border-red-500/40 px-1 py-0">
                                                            exit {a.exitCode}
                                                        </Badge>
                                                    )}
                                                </div>
                                            </div>
                                            <ChevronRight
                                                className="size-4 text-muted-foreground/40 group-hover:text-icon-info shrink-0 mt-1"/>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                            {projectArchive!.length > 20 && (
                                <p className="text-[10px] text-muted-foreground px-2 pt-1">
                                    Newest 20 of {projectArchive!.length} archived runs (FIFO, capped at 200).
                                </p>
                            )}
                        </div>
                    )}
                    {entries.length === 0 && (projectArchive?.length ?? 0) === 0 ? (
                        // left-aligned, terminal-style.
                        <div className="px-4 py-6 text-left">
                            <div className="flex items-center gap-2 mb-2">
                                <History className="size-4 text-muted-foreground/40"/>
                                <span className="text-sm text-muted-foreground">No runs yet.</span>
                            </div>
                            <p className="text-xs text-muted-foreground/70 mt-1">
                                Click <strong>Run</strong> on any script — your last{" "}
                                {maxEntries} runs will appear here.
                            </p>
                        </div>
                    ) : (
                        <div>
                            {/* Top-5 most-run leaderboard */}
                            <MostRunLeaderboard entries={entries} onSelect={onSelect}/>
                            <ul className="divide-y border-t">
                                {entries.map((e) => (
                                    /* Each history entry: the row body (click = re-open the
                                     * recorded output) + its own RERUN affordance (the play
                                     * button re-launches the same file with the recorded
                                     * interpreter/args via the app's normal run path). The
                                     * play button is a SIBLING of the row button — a button
                                     * must never nest inside another button (invalid HTML,
                                     * broken focus/AT behavior), so the row became a flex
                                     * pair instead of a single w-full button. */
                                    <li key={e.id} className="flex items-center gap-1">
                                        <button
                                            onClick={() => onSelect(e)}
                                            className="flex-1 min-w-0 text-left px-4 py-3 hover:bg-accent/40 transition-colors flex items-start gap-3 group"
                                        >
                                            <StatusIcon entry={e}/>
                                            <div className="min-w-0 flex-1">
                                                <p className="text-sm font-medium truncate group-hover:text-emerald-600 dark:group-hover:text-emerald-400">
                                                    {e.file}
                                                </p>
                                                <p className="text-xs text-muted-foreground truncate">
                                                    {e.folder}
                                                </p>
                                                <div
                                                    className="flex items-center gap-2 mt-1 text-[10px] text-muted-foreground">
                                                    <span>{formatRelative(e.startedAt)}</span>
                                                    <span>·</span>
                                                    <span>{(e.durationMs / 1000).toFixed(2)}s</span>
                                                    {e.exitCode !== 0 && (
                                                        <Badge variant="outline"
                                                               className="text-[9px] font-mono text-red-500 border-red-500/40 px-1 py-0">
                                                            exit {e.exitCode}
                                                        </Badge>
                                                    )}
                                                    {e.killed && (
                                                        <>
                                                            <span>·</span>
                                                            <span className="text-amber-500">killed</span>
                                                        </>
                                                    )}
                                                    {e.truncated && (
                                                        <>
                                                            <span>·</span>
                                                            <span className="text-amber-500">truncated</span>
                                                        </>
                                                    )}
                                                    {e.figures.length > 0 && (
                                                        <>
                                                            <span>·</span>
                                                            <span>
                              {e.figures.length} fig
                                                                {e.figures.length === 1 ? "" : "s"}
                            </span>
                                                        </>
                                                    )}
                                                    {(e.stdinLines?.length ?? 0) > 0 && (
                                                        <>
                                                            <span>·</span>
                                                            <span
                                                                title={`This run answered ${e.stdinLines!.length} interactive input prompt${e.stdinLines!.length === 1 ? "" : "s"} — replay them with the keyboard icon`}
                                                            >
                              {e.stdinLines!.length} input
                                                            </span>
                                                        </>
                                                    )}
                                                </div>
                                            </div>
                                            <ChevronRight
                                                className="size-4 text-muted-foreground/40 group-hover:text-emerald-500 shrink-0 mt-1"/>
                                        </button>
                                        {/* ROW ACTIONS — replay input (recorded stdin
                   * lines), the per-file warning-threshold popover, and the
                   * RERUN affordance. The replay button is a SIBLING of the
                   * row body, never nested inside it (a button must never
                   * nest inside another button — same reason the rerun
                   * button sits beside the row). */}
                                        <div className="flex shrink-0 items-center pr-2">
                                            {(e.stdinLines?.length ?? 0) > 0 && (
                                                replayingId === e.id ? (
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        className="size-8 rounded-full"
                                                        aria-label={`Stop the input replay of ${e.file}`}
                                                        title="Stop the in-flight input replay (aborts the run and the pending lines)"
                                                        onClick={handleStopReplay}
                                                    >
                                                        <Square className="size-3.5 text-red-500"/>
                                                    </Button>
                                                ) : (
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        className="size-8 rounded-full"
                                                        aria-label={`Replay ${e.stdinLines!.length} recorded input line${e.stdinLines!.length === 1 ? "" : "s"} of ${e.file}`}
                                                        title={`Replay input — run ${e.file} again and feed the ${e.stdinLines!.length} recorded answer${e.stdinLines!.length === 1 ? "" : "s"} in order (250 ms apart; abortable)`}
                                                        disabled={replayingId !== null}
                                                        onClick={() => void handleReplayInput(e)}
                                                    >
                                                        <Keyboard className="size-3.5 text-icon-info"/>
                                                    </Button>
                                                )
                                            )}
                                            {/* ── "+ Threshold" — the per-file run-duration
                                           * warning override (Configurable
                                           * Run-Duration Warning Thresholds): the
                                           * popover seeds with the current override in
                                           * seconds (empty = the global Settings
                                           * threshold) and Apply/Clear writes the
                                           * localStorage store the confirm dialog's
                                           * effective threshold reads
                                           * (EffectiveRunDurationWarningMs). */}
                                            <Popover
                                                open={thresholdDraft?.fileName === e.file}
                                                onOpenChange={(next) => {
                                                    if (next) {
                                                        const overrideMs = getRunDurationThresholdOverride(e.file);
                                                        setThresholdDraft({
                                                            fileName: e.file,
                                                            text: typeof overrideMs === "number" ? String(overrideMs / 1000) : "",
                                                        });
                                                    } else if (thresholdDraft?.fileName === e.file) {
                                                        setThresholdDraft(null);
                                                    }
                                                }}
                                            >
                                                <PopoverTrigger asChild>
                                                    <Button
                                                        variant="ghost"
                                                        size="icon"
                                                        className="size-8 rounded-full"
                                                        aria-label={`Warning threshold for ${e.file}`}
                                                        title={`Warning threshold — before running ${e.file}, warn when the estimated duration exceeds this threshold (currently ${(() => {
                                                            const ms = EffectiveRunDurationWarningMs(e.file, loadSettings().runDurationWarningThreshold);
                                                            return ms > 0 ? `${ms / 1000} s` : "disabled";
                                                        })()})`}
                                                    >
                                                        <Timer className="size-3.5 text-amber-500/90"/>
                                                    </Button>
                                                </PopoverTrigger>
                                                <PopoverContent align="end" className="w-72 p-3">
                                                    <p className="text-xs font-semibold">Run-duration warning</p>
                                                    <p className="mt-0.5 text-[10px] text-muted-foreground">
                                                        Warn before <span className="font-medium">{e.file}</span> runs when the estimated duration exceeds this threshold. Empty = the global Settings threshold.
                                                    </p>
                                                    <input
                                                        value={thresholdDraft?.fileName === e.file ? thresholdDraft.text : ""}
                                                        onChange={(ev) => setThresholdDraft((prev) => (prev ? {...prev, text: ev.target.value} : prev))}
                                                        onKeyDown={(ev) => {
                                                            if (ev.key === "Enter") {
                                                                ev.preventDefault();
                                                                commitThresholdDraft();
                                                            }
                                                        }}
                                                        inputMode="decimal"
                                                        placeholder={`Seconds (global: ${loadSettings().runDurationWarningThreshold > 0 ? `${loadSettings().runDurationWarningThreshold} s` : "disabled"})`}
                                                        className="mt-2 h-7 w-full rounded-md border border-input bg-background px-2 text-xs outline-none focus:ring-2 focus:ring-ring"
                                                    />
                                                    <div className="mt-2 flex items-center justify-end gap-1.5">
                                                        <Button
                                                            variant="ghost"
                                                            size="sm"
                                                            className="h-7 gap-1 text-xs"
                                                            title="Remove this file's override — the global Settings threshold applies again"
                                                            onClick={() => {
                                                                setThresholdDraft((prev) => (prev ? {...prev, text: ""} : prev));
                                                            }}
                                                        >
                                                            Clear
                                                        </Button>
                                                        <Button
                                                            variant="outline"
                                                            size="sm"
                                                            className="h-7 gap-1 text-xs"
                                                            onClick={commitThresholdDraft}
                                                        >
                                                            Apply
                                                        </Button>
                                                    </div>
                                                </PopoverContent>
                                            </Popover>
                                            {/* RERUN affordance — dispatches APP_RERUN_RUN with
                   * the full entry and calls onRerun when provided.
                   * Entries recorded before the rerun context fields
                   * existed get an honest tooltip (the run context is
                   * missing — the app resolves the file by name). */}
                                            <Button
                                                variant="ghost"
                                                size="icon"
                                                className={cn("size-8 rounded-full")}
                                                aria-label={`Re-run ${e.file}`}
                                                title={
                                                    e.folderSlug && e.fileSlug
                                                        ? `Re-run ${e.file} with the recorded interpreter${e.args && e.args.length > 0 ? ` and ${e.args.join(" ")} arguments` : " (no CLI args were recorded)"}`
                                                        : `Re-run ${e.file} (older entry — no recorded run context; the app resolves the file by name)`
                                                }
                                                onClick={() => handleRerun(e)}
                                            >
                                                <Play className="size-3.5 text-emerald-600 dark:text-emerald-400"/>
                                            </Button>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                </ScrollArea>
            </SheetContent>
        </Sheet>
    );
}

function StatusIcon({entry}: { entry: HistoryEntry }) {
    if (entry.killed) {
        return <Clock className="size-4 mt-0.5 text-amber-500 shrink-0"/>;
    }
    if (entry.ok) {
        return <CircleCheck className="size-4 mt-0.5 text-emerald-500 shrink-0"/>;
    }
    return <CircleX className="size-4 mt-0.5 text-red-500 shrink-0"/>;
}

function formatRelative(ts: number): string {
    const delta = Date.now() - ts;
    if (delta < 60_000) return "just now";
    if (delta < 3_600_000) return `${Math.floor(delta / 60_000)}m ago`;
    if (delta < 86_400_000) return `${Math.floor(delta / 3_600_000)}h ago`;
    return new Date(ts).toLocaleDateString();
}

/** Small toolbar button that opens the history drawer. */
export function HistoryButton({
                                  onClick,
                                  count,
                              }: {
    onClick: () => void;
    count: number;
}) {
    return (
        <Button
            variant="ghost"
            size="icon"
            onClick={onClick}
            className="size-9 rounded-full relative"
            aria-label="Open run history"
            title="Run history"
        >
            <RotateCcw className="size-4"/>
            {count > 0 && (
                <span
                    className="absolute -top-0.5 -right-0.5 min-w-4 h-4 px-1 rounded-full bg-emerald-500 text-white text-[10px] font-medium flex items-center justify-center">
          {count > 99 ? "99+" : count}
        </span>
            )}
        </Button>
    );
}

/* ------------------------------------------------------------------ */
/*  Most-run leaderboard                                               */

/* ------------------------------------------------------------------ */
/**
 * Aggregates history entries by file name and shows the top 5 most-run
 * scripts at the top of the history drawer. Clicking a row loads the
 * most recent run of that script.
 */
function MostRunLeaderboard({
                                entries,
                                onSelect,
                            }: {
    entries: HistoryEntry[];
    onSelect: (entry: HistoryEntry) => void;
}) {
    const leaderboard = React.useMemo(() => {
        const counts = new Map<string, { file: string; folder: string; count: number; lastRun: HistoryEntry }>();
        for (const e of entries) {
            const key = `${e.folder}/${e.file}`;
            const existing = counts.get(key);
            if (existing) {
                existing.count++;
                if (e.startedAt > existing.lastRun.startedAt) {
                    existing.lastRun = e;
                }
            } else {
                counts.set(key, {
                    file: e.file,
                    folder: e.folder,
                    count: 1,
                    lastRun: e,
                });
            }
        }
        return Array.from(counts.values())
            .sort((a, b) => b.count - a.count)
            .slice(0, 5);
    }, [entries]);

    if (leaderboard.length === 0) return null;

    return (
        <div className="px-4 py-3 bg-muted/30">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground mb-2 flex items-center gap-1.5">
                <Trophy className="size-3"/>
                Most-run scripts
            </p>
            <div className="space-y-1">
                {leaderboard.map((item, i) => (
                    <button
                        key={`${item.folder}/${item.file}`}
                        onClick={() => onSelect(item.lastRun)}
                        className="w-full text-left px-2 py-1.5 rounded hover:bg-accent/40 flex items-center gap-2 text-xs group"
                    >
            <span className={
                      i === 0 ? "text-amber-500 font-bold w-4" :
                          i === 1 ? "text-zinc-400 font-bold w-4" :
                              i === 2 ? "text-orange-700 font-bold w-4" :
                                  "text-muted-foreground w-4"
                  }>
              {i + 1}
            </span>
                        <span
                            className="truncate flex-1 font-medium group-hover:text-emerald-600 dark:group-hover:text-emerald-400">
              {item.file}
            </span>
                        <Badge variant="secondary" className="text-[9px] px-1.5">
                            ×{item.count}
                        </Badge>
                    </button>
                ))}
            </div>
        </div>
    );
}
