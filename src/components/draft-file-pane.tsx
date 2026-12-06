"use client";

import * as React from "react";
import {FileQuestion, Save} from "lucide-react";
import {Button} from "@/components/ui/button";
import {clampOffset, spliceAtOffset} from "@/lib/caret-insert";

/**
 * DraftFilePane — the in-memory surface for a GENERAL untitled draft
 * (the example-preview flow: an example opened with NO project loaded
 * becomes a draft tab instead of a file on disk).
 *
 * The draft is previewable AND editable: the textarea live-syncs into
 * the page's draft map (nothing touches disk), and Save As… opens the
 * destination picker. Run presses are intercepted by the page — the
 * file must be saved before it can run.
 *
 * Extension/snippet inserts (the page's {content, nonce} signal) land
 * here too — the same consume contract the disk-file editors use
 * (append at the end, acknowledge through onSnippetConsumed so the
 * page's watchdog stays quiet). Without it, running "Say hello" or
 * inserting a snippet while a draft was the active surface died on
 * the "no editor open" watchdog even though an editor was front and
 * center.
 */
export function DraftFilePane({
                                  fileName,
                                  content,
                                  onChange,
                                  onSaveAs,
                                  insertSnippet,
                                  onSnippetConsumed,
                              }: {
    fileName: string;
    content: string;
    onChange: (next: string) => void;
    onSaveAs: () => void;
    /** The page-level insert signal (extension insertText / snippet palette). */
    insertSnippet?: { content: string; nonce: number } | null;
    /** Called after this pane applies the insert — disarms the page watchdog. */
    onSnippetConsumed?: () => void;
}) {
    const lineCount = React.useMemo(() => content.split("\n").length, [content]);
    // The live textarea — the draft's only editor surface, and the
    // caret source for the insert contract below.
    const draftTextareaRef = React.useRef<HTMLTextAreaElement>(null);
    // Apply an incoming insert ONCE per nonce: splice it in AT THE
    // CARET of the live textarea (paste semantics — a selection is
    // replaced), then acknowledge so the page's watchdog never fires.
    const lastAppliedNonceRef = React.useRef(0);
    React.useEffect(() => {
        if (!insertSnippet || insertSnippet.nonce === 0) return;
        if (insertSnippet.nonce === lastAppliedNonceRef.current) return;
        lastAppliedNonceRef.current = insertSnippet.nonce;
        const ta = draftTextareaRef.current;
        // The caret range against the CURRENT buffer (clamped so a
        // stale selection can never slice out of bounds); with no
        // textarea the end of the buffer is the only anchor left.
        const start = ta ? clampOffset(content, ta.selectionStart) : content.length;
        const end = ta ? clampOffset(content, ta.selectionEnd) : start;
        const next = spliceAtOffset(content, start, end, insertSnippet.content);
        onChange(next);
        onSnippetConsumed?.();
        // The caret lands AFTER the inserted text so typing continues
        // from there.
        requestAnimationFrame(() => {
            const t = draftTextareaRef.current;
            if (!t) return;
            const at = Math.min(start + insertSnippet.content.length, t.value.length);
            t.focus();
            t.setSelectionRange(at, at);
        });
    }, [insertSnippet, content, onChange, onSnippetConsumed]);
    return (
        <div className="flex h-full min-h-0 flex-col rounded-xl border overflow-hidden bg-card/60 shadow-sm">
            {/* Draft header — name + the in-memory badge + Save As. */}
            <div className="flex items-center gap-2 border-b bg-muted/30 px-3 py-1.5 shrink-0">
                <FileQuestion className="size-3.5 shrink-0 text-emerald-500"/>
                <span className="truncate text-xs font-medium">{fileName}</span>
                <span className="shrink-0 text-[10px] text-muted-foreground">
                    unsaved preview — in memory only ({lineCount} line{lineCount === 1 ? "" : "s"})
                </span>
                <Button
                    variant="outline"
                    size="sm"
                    className="ml-auto h-6 gap-1 px-2 text-[11px]"
                    onClick={onSaveAs}
                    title="Pick a folder and file name for this draft (Ctrl/Cmd+S) — nothing is written until you confirm"
                >
                    <Save className="size-3"/> Save As…
                </Button>
            </div>
            {/* The editable draft body — a live-synced textarea, no disk I/O. */}
            <textarea
                ref={draftTextareaRef}
                value={content}
                onChange={(e) => onChange(e.target.value)}
                spellCheck={false}
                aria-label={`Draft content of ${fileName}`}
                className="min-h-0 flex-1 resize-none bg-transparent p-3 font-mono text-xs leading-relaxed outline-none"
            />
            <p className="shrink-0 border-t bg-muted/20 px-3 py-1.5 text-[10px] leading-snug text-muted-foreground">
                Previewing an example with no project open — nothing was written to disk. Edit freely, Save
                As… to keep it (a project folder is needed first), and Run will ask you to save before it
                executes. Open a project from the Explorer or File → Open project to work with real files.
            </p>
        </div>
    );
}
