"use client";

import * as React from "react";
import {Copy, Gauge, Regex, TriangleAlert} from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Tabs, TabsContent, TabsList, TabsTrigger} from "@/components/ui/tabs";
import {cn} from "@/lib/utils";
import {
    buildHighlightSegments,
    compileRegex,
    DEFAULT_REGEX_FLAGS,
    findMatches,
    flagsToString,
    ProfileRegex,
    REGEX_FLAG_CATALOG,
    REGEX_PROFILE_CAP_MS,
    REGEX_PROFILE_MAX_ITERATIONS,
    REGEX_PROFILE_MIN_ITERATIONS,
    toPythonSnippet,
    type RegexFlagToggles,
    type RegexProfileResult,
} from "@/lib/regex-lab";

/**
 * RegexLabDialog — the EMBEDDED REGEX LAB of the IDE: a side panel
 * (non-modal dialog) with two tabs. The Matches tab live-highlights
 * every match AND its groups against the text it was opened on — the
 * current buffer, or just the selection when one exists — and generates
 * the equivalent Python `re` snippet ready to paste into the script.
 * The Performance tab times N passes of the compiled pattern over the
 * same test text (median / p95 / ops-per-second) and probes for
 * catastrophic backtracking by racing one execution against a 1500 ms
 * cap (lib/regex-lab's ProfileRegex).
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
    "bg-icon-info/20 text-icon-info dark:text-icon-info",
    "bg-violet-500/20 text-violet-700 dark:text-violet-300",
    "bg-amber-500/20 text-amber-700 dark:text-amber-300",
    "bg-rose-500/20 text-rose-700 dark:text-rose-300",
];

/** Format a profile duration — two decimals under 10 ms, one under 100, none above. */
function FormatProfileMs(ms: number): string {
    const text = ms >= 100 ? ms.toFixed(0) : ms >= 10 ? ms.toFixed(1) : ms.toFixed(2);
    return `${text} ms`;
}

/** Format the ops-per-second figure — whole numbers with separators, one decimal below a thousand. */
function FormatProfileOps(ops: number): string {
    if (!Number.isFinite(ops) || ops <= 0) return "—";
    return ops >= 1000 ? Math.round(ops).toLocaleString() : ops.toFixed(1);
}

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
    // The Performance tab inputs and results.
    const [iterationsInput, setIterationsInput] = React.useState("500");
    const [profileResult, setProfileResult] = React.useState<RegexProfileResult | null>(null);
    const [profiling, setProfiling] = React.useState(false);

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

    // Run the performance profile — synchronous, but ProfileRegex's
    // 1500 ms budget bounds the worst-case freeze on every path.
    const runProfile = React.useCallback(() => {
        if (!compile.re || profiling) return;
        setProfiling(true);
        try {
            const requested = parseInt(iterationsInput, 10);
            setProfileResult(ProfileRegex(pattern, flagsToString(flags), text, Number.isNaN(requested) ? 0 : requested));
        } finally {
            setProfiling(false);
        }
    }, [compile.re, profiling, iterationsInput, pattern, flags, text]);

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

                    {/* ── The tab row: live matches / performance profiling ── */}
                    <Tabs defaultValue="matches" className="flex min-h-0 flex-col gap-3">
                        <TabsList className="grid w-full grid-cols-2">
                            <TabsTrigger value="matches">Matches</TabsTrigger>
                            <TabsTrigger value="performance" className="gap-1.5">
                                <Gauge className="size-3.5" aria-hidden="true"/>
                                Performance
                            </TabsTrigger>
                        </TabsList>

                        {/* ── The Matches tab: live highlight, groups, snippet ── */}
                        <TabsContent value="matches" className="flex flex-col gap-4">
                            {/* The live-highlighted test text. */}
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

                            {/* The matches + their groups. */}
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

                            {/* The generated Python snippet. */}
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
                        </TabsContent>

                        {/* ── The Performance tab: the profile runner ── */}
                        <TabsContent value="performance" className="flex flex-col gap-3">
                            {/* The profiling controls: the iteration count and the run button. */}
                            <div className="flex flex-wrap items-center gap-2">
                                <label htmlFor="regex-lab-profile-iterations" className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                    Iterations
                                </label>
                                <input
                                    id="regex-lab-profile-iterations"
                                    type="number"
                                    min={REGEX_PROFILE_MIN_ITERATIONS}
                                    max={REGEX_PROFILE_MAX_ITERATIONS}
                                    value={iterationsInput}
                                    onChange={(e) => setIterationsInput(e.target.value)}
                                    aria-label="Profile iterations, clamped between 10 and 5000"
                                    title="Timed passes over the test text — clamped between 10 and 5000 (500 when empty)."
                                    className="h-8 w-28 rounded-lg border border-border bg-background px-2.5 font-mono text-xs outline-none focus:border-emerald-500/60"
                                />
                                <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    onClick={runProfile}
                                    disabled={!compile.re || profiling}
                                    aria-label="Run the regex performance profile"
                                    title={`Time the pattern over the test text and race one execution against the ${REGEX_PROFILE_CAP_MS} ms catastrophic-backtracking cap.`}
                                    className="h-8 gap-1.5 px-3 text-xs"
                                >
                                    <Gauge className="size-3.5" aria-hidden="true"/>
                                    {profiling ? "Profiling…" : "Run profile"}
                                </Button>
                                <span className="text-[11px] text-muted-foreground">
                                    Each pass is one full match sweep of the test text on the Matches tab.
                                </span>
                            </div>
                            {profileResult ? (
                                <>
                                    {/* The results table — median, p95, ops-per-second, matches. */}
                                    <table className="w-full max-w-md border-separate border-spacing-0 text-[12px]" aria-label="The performance profile results">
                                        <thead>
                                            <tr className="text-left text-[11px] uppercase tracking-wide text-muted-foreground">
                                                <th scope="col" className="border-b border-border/60 pb-1.5 pr-3 font-semibold">Metric</th>
                                                <th scope="col" className="border-b border-border/60 pb-1.5 font-semibold">Value</th>
                                            </tr>
                                        </thead>
                                        <tbody className="font-mono">
                                            <tr>
                                                <th scope="row" className="py-1 pr-3 text-left font-medium text-foreground">Median</th>
                                                <td className="py-1 tabular-nums">{FormatProfileMs(profileResult.medianMs)}</td>
                                            </tr>
                                            <tr>
                                                <th scope="row" className="py-1 pr-3 text-left font-medium text-foreground">p95</th>
                                                <td className="py-1 tabular-nums">{FormatProfileMs(profileResult.p95Ms)}</td>
                                            </tr>
                                            <tr>
                                                <th scope="row" className="py-1 pr-3 text-left font-medium text-foreground">Ops per second</th>
                                                <td className="py-1 tabular-nums">{FormatProfileOps(profileResult.opsPerSecond)}</td>
                                            </tr>
                                            <tr>
                                                <th scope="row" className="py-1 pr-3 text-left font-medium text-foreground">Matches</th>
                                                <td className="py-1 tabular-nums">{profileResult.matchCount.toLocaleString()}{profileResult.timedOut ? " (from the probe pass)" : ""}</td>
                                            </tr>
                                        </tbody>
                                    </table>
                                    {/* The bar visualization — pure SVG: median against p95, scaled to the slower of the two. */}
                                    <svg viewBox="0 0 320 60" role="img" aria-label={`Median ${FormatProfileMs(profileResult.medianMs)} versus p95 ${FormatProfileMs(profileResult.p95Ms)}`} className="h-[60px] w-full max-w-md">
                                        {(() => {
                                            const maxMs = Math.max(profileResult.medianMs, profileResult.p95Ms, 0.000001);
                                            const medianWidth = (profileResult.medianMs / maxMs) * 200;
                                            const p95Width = (profileResult.p95Ms / maxMs) * 200;
                                            return (
                                                <>
                                                    <text x="0" y="14" fontSize="9.5" className="fill-muted-foreground">median</text>
                                                    <rect x="52" y="4" width={medianWidth} height="12" rx="2" className="fill-emerald-500/70"/>
                                                    <text x={54 + medianWidth} y="14" fontSize="9.5" className="fill-foreground">{FormatProfileMs(profileResult.medianMs)}</text>
                                                    <text x="0" y="44" fontSize="9.5" className="fill-muted-foreground">p95</text>
                                                    <rect x="52" y="34" width={p95Width} height="12" rx="2" className="fill-violet-500/70"/>
                                                    <text x={54 + p95Width} y="44" fontSize="9.5" className="fill-foreground">{FormatProfileMs(profileResult.p95Ms)}</text>
                                                </>
                                            );
                                        })()}
                                    </svg>
                                    {/* The catastrophic-backtracking warning — amber, announced when the probe flagged the pattern. */}
                                    {profileResult.catastrophic && (
                                        <div role="alert" className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[12px] text-amber-700 dark:text-amber-400">
                                            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true"/>
                                            <span>
                                                Catastrophic backtracking detected — one execution hit the {REGEX_PROFILE_CAP_MS} ms probe cap. This pattern can freeze the editor on unlucky inputs; restructure the nested quantifiers.
                                            </span>
                                        </div>
                                    )}
                                    {/* The partial-statistics note when the profiling loop hit its budget. */}
                                    {profileResult.timedOut && !profileResult.catastrophic && (
                                        <p role="status" className="text-[12px] text-muted-foreground">
                                            The profile hit its {REGEX_PROFILE_CAP_MS} ms budget before every pass finished — the numbers above come from the passes that completed.
                                        </p>
                                    )}
                                </>
                            ) : (
                                <p className="text-[12px] text-muted-foreground">
                                    Run the profile to time the pattern over the test text — the median, the p95 and the ops-per-second of the timed passes, plus a one-execution probe for catastrophic backtracking.
                                </p>
                            )}
                        </TabsContent>
                    </Tabs>
                </div>
            </DialogContent>
        </Dialog>
    );
}
