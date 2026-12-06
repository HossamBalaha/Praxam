"use client";

import * as React from "react";
import {Copy, Regex} from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {cn} from "@/lib/utils";
import {
    buildHighlightSegments,
    compileRegex,
    DEFAULT_REGEX_FLAGS,
    findMatches,
    flagsToString,
    REGEX_FLAG_CATALOG,
    toPythonSnippet,
    type RegexFlagToggles,
} from "@/lib/regex-lab";

/**
 * RegexLabDialog — the EMBEDDED REGEX LAB of the IDE: a side panel
 * (non-modal dialog) that live-highlights every match AND its groups
 * against the text it was opened on — the current buffer, or just the
 * selection when one exists — and generates the equivalent Python
 * `re` snippet ready to paste into the script.
 *
 * The Lab is pure front-end: pattern + flags compile through
 * lib/regex-lab (which never throws — a bad pattern paints its error
 * inline), matches re-enumerate on every keystroke, and the match
 * list below the text shows each match with its numbered/named group
 * chips. The source of the test text is labeled honestly (buffer vs.
 * selection) and a refresh button re-reads it from the editor.
 */

/** The demo text used when the dialog opens with no buffer (e.g.
 *  opened from the menu with nothing editable on screen). */
const SAMPLE_TEXT = [
    "Meeting notes — 2026-12-04",
    "Reach hossam@example.com or sales@example.com before Q3.",
    "The invoice totals: $1,204.50, $87.00 and $9,999.99.",
    "Follow-ups: #1234 fixed, #42 reopened, #777 closed.",
].join("\n");

/** A rotating pastel per group number, so nested groups read at a glance. */
const GROUP_COLORS = [
    "bg-emerald-500/20 text-emerald-700 dark:text-emerald-300",
    "bg-sky-500/20 text-sky-700 dark:text-sky-300",
    "bg-violet-500/20 text-violet-700 dark:text-violet-300",
    "bg-amber-500/20 text-amber-700 dark:text-amber-300",
    "bg-rose-500/20 text-rose-700 dark:text-rose-300",
];

export function RegexLabDialog({
    open,
    onOpenChange,
    initialText,
    textSource,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** The editor text the Lab opened on (buffer or selection). */
    initialText?: string;
    /** Which editor surface initialText came from — for the honest label. */
    textSource?: "selection" | "buffer";
}) {
    // The pattern and flags — the Lab's inputs.
    const [pattern, setPattern] = React.useState("(?<user>[a-z0-9._%+-]+)@(?<host>[a-z0-9.-]+)");
    const [flags, setFlags] = React.useState<RegexFlagToggles>({...DEFAULT_REGEX_FLAGS});
    // The editable test text (seeded from the editor on open).
    const [text, setText] = React.useState<string>(SAMPLE_TEXT);
    const [seeded, setSeeded] = React.useState(false);
    // The copied-snippet flash state.
    const [copied, setCopied] = React.useState(false);

    // Seed the test text from the editor each time the dialog opens
    // (a re-open after editing picks the fresh buffer/selection).
    React.useEffect(() => {
        if (open && !seeded) {
            setText(initialText && initialText.length > 0 ? initialText : SAMPLE_TEXT);
            setSeeded(true);
        }
        if (!open) setSeeded(false);
    }, [open, initialText, seeded]);

    // Compile + enumerate on every keystroke (the "live" in live-match).
    const compile = React.useMemo(
        () => compileRegex(pattern, flags),
        [pattern, flags]
    );
    const matches = React.useMemo(
        () => (compile.re ? findMatches(compile.re, text) : []),
        [compile.re, text]
    );
    const segments = React.useMemo(
        () => buildHighlightSegments(text, matches),
        [text, matches]
    );
    const snippet = React.useMemo(
        () => (compile.re ? toPythonSnippet(pattern, flags) : ""),
        [compile.re, pattern, flags]
    );

    // Copy the generated Python snippet to the clipboard.
    const copySnippet = React.useCallback(async () => {
        try {
            await navigator.clipboard.writeText(snippet);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1600);
        } catch {
            /* clipboard blocked — the snippet stays selectable below */
        }
    }, [snippet]);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[85vh] w-[min(56rem,94vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(56rem,94vw)]">
                <DialogHeader className="border-b border-border/60 px-5 py-4">
                    <DialogTitle className="flex items-center gap-2 text-base">
                        <Regex className="size-4.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                        Regex Lab
                    </DialogTitle>
                    <DialogDescription className="text-[12.5px]">
                        Live-match a pattern against {textSource === "selection" ? "your selection" : textSource === "buffer" ? "the current buffer" : "the sample text"},
                        inspect every group, and copy the equivalent Python <code className="rounded bg-muted px-1 font-mono">re</code> snippet.
                    </DialogDescription>
                </DialogHeader>

                <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-5 py-4">
                    {/* ── The pattern row + flag toggles ─────────────── */}
                    <div className="flex flex-col gap-2">
                        <div className="flex items-center gap-2">
                            <span className="font-mono text-[13px] text-muted-foreground">/</span>
                            <input
                                value={pattern}
                                onChange={(e) => setPattern(e.target.value)}
                                spellCheck={false}
                                aria-label="The regular expression pattern"
                                placeholder="type a pattern…"
                                className={cn(
                                    "min-w-0 flex-1 rounded-lg border bg-background px-2.5 py-1.5 font-mono text-[13px] outline-none transition-colors",
                                    compile.error
                                        ? "border-red-500/60 focus:border-red-500"
                                        : "border-border focus:border-emerald-500/60"
                                )}
                            />
                            <span className="font-mono text-[13px] text-muted-foreground">/{flagsToString(flags)}</span>
                        </div>
                        {/* The compile error — painted inline, never a throw. */}
                        {compile.error && (
                            <p role="alert" className="text-[12px] text-red-600 dark:text-red-400">
                                {compile.error}
                            </p>
                        )}
                        {/* The flag toggles. */}
                        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Regex flags">
                            {REGEX_FLAG_CATALOG.map((f) => (
                                <button
                                    key={f.letter}
                                    type="button"
                                    title={f.name}
                                    aria-pressed={flags[f.key]}
                                    onClick={() => setFlags((prev) => ({...prev, [f.key]: !prev[f.key]}))}
                                    className={cn(
                                        "rounded-full border px-2.5 py-0.5 font-mono text-[11px] transition-colors",
                                        flags[f.key]
                                            ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                            : "border-border text-muted-foreground hover:bg-accent"
                                    )}
                                >
                                    {f.letter}
                                </button>
                            ))}
                        </div>
                    </div>

                    {/* ── The live-highlighted test text ────────────── */}
                    <div className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                Test text {textSource === "selection" ? "(from your selection)" : textSource === "buffer" ? "(from the buffer)" : "(sample)"}
                            </span>
                            <span className="text-[11px] tabular-nums text-muted-foreground">
                                {matches.length} match{matches.length === 1 ? "" : "es"}
                            </span>
                        </div>
                        <div
                            className="relative max-h-56 overflow-y-auto rounded-xl border border-border/60 bg-muted/20 p-3 font-mono text-[12.5px] leading-[1.8]"
                            aria-label="The test text with live match highlights"
                        >
                            {segments.map((seg, i) =>
                                seg.matchOrdinal ? (
                                    <mark
                                        key={i}
                                        className="rounded bg-emerald-500/25 px-0.5 text-foreground"
                                        title={`Match ${seg.matchOrdinal}`}
                                    >
                                        {seg.text}
                                    </mark>
                                ) : (
                                    <span key={i} className="whitespace-pre-wrap text-foreground/90">{seg.text}</span>
                                )
                            )}
                            {/* The raw textarea rides invisibly ON TOP of the
                                highlighted text (same metrics, transparent
                                caret) so the user can edit and highlight in
                                the same box — the classic overlay trick. */}
                            <textarea
                                value={text}
                                onChange={(e) => setText(e.target.value)}
                                spellCheck={false}
                                aria-label="Edit the test text"
                                className="absolute inset-0 size-full resize-none bg-transparent p-3 font-mono text-[12.5px] leading-[1.8] text-transparent caret-foreground outline-none"
                            />
                        </div>
                    </div>

                    {/* ── The matches + their groups ─────────────────── */}
                    {matches.length > 0 && (
                        <div className="flex flex-col gap-1.5">
                            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                Matches &amp; groups
                            </span>
                            <ul className="flex max-h-40 flex-col gap-1.5 overflow-y-auto" aria-label="Every match and its groups">
                                {matches.map((m, i) => (
                                    <li key={i} className="flex flex-wrap items-center gap-1.5 rounded-lg border border-border/50 bg-muted/20 px-2.5 py-1.5">
                                        <span className="font-mono text-[11px] font-semibold text-muted-foreground">#{i + 1}</span>
                                        <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11.5px]">{m.text || "∅"}</code>
                                        {m.groups.filter((g) => g.number > 0).map((g) => (
                                            <span
                                                key={g.number}
                                                className={cn("rounded-full px-2 py-0.5 font-mono text-[10.5px]", GROUP_COLORS[(g.number - 1) % GROUP_COLORS.length])}
                                                title={`Group ${g.number}${g.name ? ` (${g.name})` : ""} — character ${g.start + 1}`}
                                            >
                                                {g.name ?? `group ${g.number}`} = {g.text || "∅"}
                                            </span>
                                        ))}
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}

                    {/* ── The generated Python snippet ───────────────── */}
                    <div className="flex flex-col gap-1.5">
                        <div className="flex items-center justify-between">
                            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                The Python re snippet
                            </span>
                            <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                onClick={copySnippet}
                                disabled={!compile.re}
                                className="h-7 gap-1.5 px-2.5 text-[11.5px]"
                            >
                                <Copy className="size-3"/>
                                {copied ? "Copied" : "Copy"}
                            </Button>
                        </div>
                        <pre className="overflow-x-auto rounded-xl border border-border/60 bg-muted/40 p-3.5 font-mono text-[12px] leading-relaxed">
                            {snippet || "— fix the pattern to generate the snippet —"}
                        </pre>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}
