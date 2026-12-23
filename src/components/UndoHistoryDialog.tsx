"use client";

/**
 * UndoHistoryDialog — the visual undo TIMELINE modal .
 *
 * Standard Ctrl+Z walks the history strictly one group at a time; this
 * modal lists EVERY recorded state (each typing burst, each structural
 * edit, each programmatic rewrite — AI edits, completions, formats,
 * spell replaces) and lets the user JUMP straight to any of them,
 * backward OR forward, with one click. The jump is timeline-preserving:
 * it is the exact equivalent of pressing Ctrl+Z / Ctrl+Shift+Z the
 * required number of times, so the walk stays consistent afterwards.
 *
 * The data comes from the ACTIVE editor through the UndoHistoryRegistry
 * (the Python CodeViewer and the FileViewer each register on mount) —
 * the modal re-reads the list on every registry change, after every
 * jump, and on a light 400 ms poll while open so live typing keeps the
 * newest groups flowing in.
 */
import * as React from "react";
import {Dialog, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {ResizableDialogContent} from "@/components/ui/resizable-dialog";
import {Button} from "@/components/ui/button";
import {Badge} from "@/components/ui/badge";
import {History, RotateCcw, CornerDownRight, Clock} from "lucide-react";
import {
    ActiveUndoHistoryApi,
    SubscribeUndoHistoryApi,
} from "@/lib/UndoHistoryRegistry";
import type {EditorUndoSnapshot, EditorUndoHistoryView} from "@/lib/editor-undo";

/** The refresh cadence while the modal is open (ms). */
const LIVE_POLL_MS = 400;

/** The preview length for each state row's first-line snippet. */
const PREVIEW_CHARS = 96;

/** Format a wall-clock stamp for the state rows. */
function formatStamp(at?: number): string {
    if (!at) return "—";
    const date = new Date(at);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** The first non-empty line of a buffer, trimmed to PREVIEW_CHARS. */
function previewOf(content: string): string {
    for (const line of content.split("\n")) {
        const trimmed = line.trim();
        if (trimmed.length > 0) {
            return trimmed.length > PREVIEW_CHARS ? trimmed.slice(0, PREVIEW_CHARS) + "…" : trimmed;
        }
    }
    return "(empty buffer)";
}

/** One timeline row — an undo state, the live buffer, or a redo state. */
function HistoryRow({
                        seq,
                        content,
                        recordedAt,
                        isCurrent,
                        stack,
                        onJump,
                    }: {
    seq?: number;
    content: string;
    recordedAt?: number;
    isCurrent?: boolean;
    stack: "undo" | "current" | "redo";
    onJump: (seq: number, stack: "undo" | "redo") => void;
}) {
    // Line + char counts for the row's stats chips.
    const lineCount = content ? content.split("\n").length : 0;
    const charCount = content.length;
    return (
        <div
            className={
                "group flex items-center gap-2.5 rounded-md border px-2.5 py-1.5 text-xs " +
                (isCurrent
                    ? "border-emerald-500/60 bg-emerald-500/10"
                    : "border-border/60 bg-muted/30 hover:bg-muted/60")
            }
        >
            {/* The timeline glyph — the current row gets the "now" marker. */}
            <span className="flex size-5 shrink-0 items-center justify-center">
                {isCurrent ? (
                    <CornerDownRight className="size-3.5 text-emerald-500"/>
                ) : (
                    <Clock className={"size-3.5 " + (stack === "undo" ? "text-icon-info" : "text-violet-500")}/>
                )}
            </span>
            {/* The group's sequence number (blank for the live row). */}
            <span className="w-10 shrink-0 font-mono text-[10px] text-muted-foreground">
                {seq !== undefined ? `#${seq}` : "now"}
            </span>
            {/* The recorded time. */}
            <span className="w-16 shrink-0 font-mono text-[10px] text-muted-foreground">
                {formatStamp(recordedAt)}
            </span>
            {/* The buffer preview line. */}
            <span className="min-w-0 flex-1 truncate font-mono" title={previewOf(content)}>
                {previewOf(content)}
            </span>
            {/* The size chips. */}
            <Badge variant="secondary" className="h-4 shrink-0 px-1.5 text-[9px] font-normal">
                {lineCount} L
            </Badge>
            <Badge variant="secondary" className="h-4 shrink-0 px-1.5 text-[9px] font-normal">
                {charCount.toLocaleString()} ch
            </Badge>
            {/* The jump action (the live row is where you already are). */}
            {!isCurrent && seq !== undefined ? (
                <Button
                    variant="ghost"
                    size="sm"
                    className="h-6 shrink-0 gap-1 px-2 text-[10px]"
                    onClick={() => onJump(seq, stack as "undo" | "redo")}
                    title={stack === "undo" ? "Restore this state (walks Ctrl+Z back to it)" : "Restore this state (walks Ctrl+Shift+Z forward to it)"}
                >
                    <RotateCcw className="size-3"/>
                    Restore
                </Button>
            ) : (
                <span className="shrink-0 text-[9px] font-medium uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                    Current
                </span>
            )}
        </div>
    );
}

export function UndoHistoryDialog({
                                      open,
                                      onOpenChange,
                                  }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    // The live timeline snapshot (null until the first read).
    const [view, setView] = React.useState<EditorUndoHistoryView | null>(null);
    // The file name the active history belongs to.
    const [fileName, setFileName] = React.useState<string>("");
    // Bumped by the poll / subscription to re-read the registry.
    const [nonce, setNonce] = React.useState(0);

    // Re-read the active editor's timeline whenever a refresh is due.
    React.useEffect(() => {
        if (!open) return;
        const api = ActiveUndoHistoryApi();
        if (!api) {
            setView(null);
            setFileName("");
            return;
        }
        setView(api.getHistory());
        setFileName(api.fileName());
    }, [open, nonce]);

    // Live updates while the modal is open: the registry subscription
    // (editor / file switches) plus the light poll (fresh typing groups).
    React.useEffect(() => {
        if (!open) return;
        const bump = () => setNonce((n) => n + 1);
        const unsubscribe = SubscribeUndoHistoryApi(bump);
        const timer = setInterval(bump, LIVE_POLL_MS);
        return () => {
            unsubscribe();
            clearInterval(timer);
        };
    }, [open]);

    // The jump handler — routes to the active editor's api and refreshes.
    const handleJump = React.useCallback((seq: number, stack: "undo" | "redo") => {
        const api = ActiveUndoHistoryApi();
        if (!api) return;
        // The editor restores the state (timeline-preserving jump); true
        // means a state actually landed (false = stale row, view-mode).
        const restored = api.jumpTo(seq, stack);
        if (restored) {
            // Refresh the list from the post-jump stacks immediately.
            setView(api.getHistory());
        }
        setNonce((n) => n + 1);
    }, []);

    // The undo states render NEWEST first (the direction Ctrl+Z walks);
    // the redo states render in the order Ctrl+Shift+Z re-applies them.
    const undoNewestFirst = view ? [...view.undo].reverse() : [];
    const totalGroups = (view?.undo.length ?? 0) + (view?.redo.length ?? 0);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <ResizableDialogContent id="undo-history" defaultW={720} defaultH={560}>
                <DialogHeader className="shrink-0 pb-2.5">
                    <DialogTitle className="flex items-center gap-2 text-base">
                        <History className="size-4 text-icon-info"/>
                        Undo History
                        {fileName ? (
                            <span className="truncate font-mono text-xs text-muted-foreground">
                                {fileName}
                            </span>
                        ) : null}
                    </DialogTitle>
                    <DialogDescription className="text-xs">
                        Every recorded edit group, newest first. Click <b>Restore</b> to jump straight
                        to any state — the timeline keeps walking with Ctrl+Z / Ctrl+Shift+Z after the
                        jump. States below the current buffer are the redo future.
                    </DialogDescription>
                </DialogHeader>

                {/* The timeline body. */}
                <div className="min-h-0 flex-1 overflow-y-auto pr-1">
                    {!view ? (
                        // No active editor with a history (nothing open / view mode).
                        <div className="flex h-full flex-col items-center justify-center gap-2 py-10 text-center">
                            <History className="size-8 text-muted-foreground/50"/>
                            <p className="text-sm text-muted-foreground">
                                No editable file is open with undo history.
                            </p>
                            <p className="text-xs text-muted-foreground/80">
                                Open a file in <b>Edit</b> mode and type — every edit group lands here.
                            </p>
                        </div>
                    ) : totalGroups === 0 ? (
                        // An editor is active but nothing was recorded yet.
                        <div className="flex h-full flex-col items-center justify-center gap-2 py-10 text-center">
                            <Clock className="size-8 text-muted-foreground/50"/>
                            <p className="text-sm text-muted-foreground">
                                No edit groups recorded in this buffer yet.
                            </p>
                        </div>
                    ) : (
                        <div className="space-y-1.5">
                            {/* The undo past — newest first. */}
                            {undoNewestFirst.map((snap: EditorUndoSnapshot) => (
                                <HistoryRow
                                    key={`undo-${snap.seq}`}
                                    seq={snap.seq}
                                    content={snap.content}
                                    recordedAt={snap.recordedAt}
                                    stack="undo"
                                    onJump={handleJump}
                                />
                            ))}
                            {/* The live buffer — the "now" marker row. */}
                            <HistoryRow content={view.current} stack="current" isCurrent onJump={handleJump}/>
                            {/* The redo future — the order Ctrl+Shift+Z re-applies. */}
                            {view.redo.map((snap: EditorUndoSnapshot) => (
                                <HistoryRow
                                    key={`redo-${snap.seq}`}
                                    seq={snap.seq}
                                    content={snap.content}
                                    recordedAt={snap.recordedAt}
                                    stack="redo"
                                    onJump={handleJump}
                                />
                            ))}
                        </div>
                    )}
                </div>

                {/* The footer stats. */}
                <div
                    className="flex shrink-0 items-center justify-between gap-2 border-t pt-2 text-[10px] text-muted-foreground">
                    <span>
                        {view
                            ? `${view.undo.length} past state${view.undo.length === 1 ? "" : "s"} · ${view.redo.length} redo state${view.redo.length === 1 ? "" : "s"}`
                            : "No history"}
                    </span>
                    <span>The grouping timeout and stack size are configurable in Settings → History.</span>
                </div>
            </ResizableDialogContent>
        </Dialog>
    );
}
