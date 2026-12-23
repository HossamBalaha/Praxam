"use client";

import * as React from "react";
import {ChevronDown, ChevronUp, FlaskConical, X} from "lucide-react";
import {Button} from "@/components/ui/button";
import {cn} from "@/lib/utils";
import {ReadModeFindBar} from "@/components/read-mode-find-bar";
import {compileRegex, findMatches, stringToFlags} from "@/lib/regex-lab";

export interface CodeViewerFindBarsProps {
    /** True while the find bar is open. */
    showFind: boolean;
    /** True while the editor surface is in edit mode. */
    editMode: boolean;
    /** True while the replace row is expanded. */
    showReplace: boolean;
    /** The live find query. */
    findText: string;
    /** The live replace text. */
    replaceText: string;
    /** True when the query is a regex pattern. */
    useRegex: boolean;
    /** 0-based index of the current match. */
    currentMatch: number;
    /** Total matches for the current mode. */
    totalMatches: number;
    /** View-mode occurrence matches (row + column). */
    viewFindMatches: Array<{ row: number; start: number; end: number }>;
    /** The measured code row height in px. */
    measuredLineHeight: number;
    /** The measured top padding of the code body in px. */
    measuredCodeTop: number;
    /** The find input (focused by the opener). */
    findInputRef: React.RefObject<HTMLInputElement | null>;
    /** The replace input. */
    replaceInputRef: React.RefObject<HTMLInputElement | null>;
    /** The scroll container the view bar scrolls. */
    scrollContainerRef: React.RefObject<HTMLDivElement | null>;
    /** Closes/opens the bar. */
    setShowFind: React.Dispatch<React.SetStateAction<boolean>>;
    /** Expands/collapses the replace row. */
    setShowReplace: React.Dispatch<React.SetStateAction<boolean>>;
    /** Updates the query. */
    setFindText: React.Dispatch<React.SetStateAction<string>>;
    /** Updates the replace text. */
    setReplaceText: React.Dispatch<React.SetStateAction<string>>;
    /** Toggles regex mode. */
    setUseRegex: React.Dispatch<React.SetStateAction<boolean>>;
    /** Steps/clamps the match index. */
    setCurrentMatch: React.Dispatch<React.SetStateAction<number>>;
    /** Advances to the next match. */
    handleFindNext: () => void;
    /** Steps back to the previous match. */
    handleFindPrev: () => void;
    /** Replaces the current match and advances. */
    handleReplaceCurrent: () => void;
    /** Replaces every match in one pass. */
    handleReplaceAll: () => void;
    /** The buffer the regex Test panel matches against (edit mode's
     *  live content — the same text findMatchesIn scans). Optional so
     *  hosts without a buffer render no dead panel. */
    bufferText?: string;
}

/** How many matches the regex Test panel shows with their group
 *  breakdown (the count above stays the LIVE total). */
const REGEX_TEST_SAMPLE = 5;

/** The find bar's regex Test panel — an inline expandable row (NOT the
 *  standalone Regex Lab dialog) that compiles the CURRENT pattern with
 *  the flags the find machinery actually uses ("gi" — see
 *  findMatchesIn), counts the live matches in the buffer, and breaks
 *  down the first few with their numbered/named groups. All of the
 *  matching math is imported from lib/regex-lab (compileRegex /
 *  findMatches / the flag helpers) — nothing is re-implemented here. */
function RegexTestPanel({pattern, bufferText}: {pattern: string; bufferText: string}) {
    // Compile + enumerate with the shared regex-lab helpers (the find
    // bar's matcher runs `new RegExp(query, "gi")` — stringToFlags
    // rebuilds exactly those toggles).
    const result = React.useMemo(() => {
        const toggles = stringToFlags("gi");
        const compiled = compileRegex(pattern, toggles);
        if (compiled.re === null || pattern.length === 0) {
            return {compiled, matches: [], total: 0, lineStarts: [0]};
        }
        // The full match list (the count is the LIVE total; the panel
        // renders only the first REGEX_TEST_SAMPLE with groups).
        const matches = findMatches(compiled.re, bufferText);
        // Line-start offsets for the line:col display of each sample.
        const lineStarts: number[] = [0];
        for (let i = 0; i < bufferText.length; i++) {
            if (bufferText[i] === "\n") lineStarts.push(i + 1);
        }
        return {compiled, matches, total: matches.length, lineStarts};
    }, [pattern, bufferText]);
    /** The 1-based line:col of a buffer offset (monospace-safe). */
    const lineColOf = (offset: number): string => {
        let lo = 0;
        let hi = result.lineStarts.length - 1;
        while (lo < hi) {
            const mid = (lo + hi + 1) >> 1;
            if (result.lineStarts[mid] <= offset) lo = mid;
            else hi = mid - 1;
        }
        return `${lo + 1}:${offset - result.lineStarts[lo] + 1}`;
    };
    return (
        <div
            className="max-w-[26rem] border-t pt-1"
            role="region"
            aria-label="Regex test panel — live matches in this buffer"
        >
            {/* The pattern + the flags the find machinery uses. */}
            <p className="font-mono text-[10px] text-muted-foreground">
                /{pattern || "…"}/{"gi"}
            </p>
            {/* The invalid-pattern hint — the RegExp exception's own message. */}
            {result.compiled.error !== null ? (
                <p className="mt-1 font-mono text-[10px] leading-snug text-red-600 dark:text-red-400" role="alert">
                    Invalid pattern — {result.compiled.error}
                </p>
            ) : (
                <p className="mt-1 text-[10px] text-muted-foreground" aria-live="polite">
                    {result.total} match{result.total === 1 ? "" : "es"} in this buffer
                    {result.total === 0 && pattern.length > 0 ? " — the pattern compiles but matches nothing" : ""}
                </p>
            )}
            {/* The first REGEX_TEST_SAMPLE matches with their group breakdown. */}
            {result.compiled.error === null && result.matches.length > 0 && (
                <ul className="mt-1 max-h-28 space-y-0.5 overflow-y-auto">
                    {result.matches.slice(0, REGEX_TEST_SAMPLE).map((m, i) => (
                        <li key={`${m.start}-${i}`} className="font-mono text-[10px] leading-snug">
                            <span className="text-muted-foreground">{lineColOf(m.start)}</span>{" "}
                            <span className="text-emerald-600 dark:text-emerald-400">{m.text.length > 40 ? `${m.text.slice(0, 40)}…` : m.text}</span>
                            {m.groups.slice(1).map((g) => (
                                <span key={g.number} className="ms-1.5 text-amber-600 dark:text-amber-400">
                                    {g.name ?? `$${g.number}`}={g.text.length > 24 ? `${g.text.slice(0, 24)}…` : g.text}
                                </span>
                            ))}
                        </li>
                    ))}
                    {result.total > REGEX_TEST_SAMPLE && (
                        <li className="text-[10px] text-muted-foreground">+{result.total - REGEX_TEST_SAMPLE} more…</li>
                    )}
                </ul>
            )}
        </div>
    );
}

export function CodeViewerFindBars(props: CodeViewerFindBarsProps) {
    const {
        showFind,
        editMode,
        showReplace,
        findText,
        replaceText,
        useRegex,
        currentMatch,
        totalMatches,
        viewFindMatches,
        measuredLineHeight,
        measuredCodeTop,
        findInputRef,
        replaceInputRef,
        scrollContainerRef,
        setShowFind,
        setShowReplace,
        setFindText,
        setReplaceText,
        setUseRegex,
        setCurrentMatch,
        handleFindNext,
        handleFindPrev,
        handleReplaceCurrent,
        handleReplaceAll,
        bufferText,
    } = props;
    // The regex Test panel's expansion (regex mode only — the toggle
    // button below only renders while useRegex is on).
    const [showRegexTest, setShowRegexTest] = React.useState(false);
    return (
        <>
            {/* ─── find bars, PINNED to the viewer root ─────
         Both bars render here (children of the root, not the scroll
         container) so they stay put while the code scrolls. ArrowUp /
         ArrowDown cycle prev/next matches; Enter/Shift+Enter still do
         too. */}
            {showFind && editMode && (
                <div
                    className="absolute top-[58px] right-3 z-40 flex flex-col gap-1 rounded-md border bg-popover text-popover-foreground shadow-lg px-1.5 py-1">
                    <div className="flex items-center gap-1">
                        {/* Expand/collapse the replace row. */}
                        <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setShowReplace((v) => !v)}
                            className="size-6 shrink-0"
                            title={showReplace ? "Hide replace" : "Show replace"}
                            aria-label={showReplace ? "Hide replace" : "Show replace"}
                        >
                            <ChevronDown className={cn("size-3.5 transition-transform", showReplace && "rotate-180")}/>
                        </Button>
                        <input
                            ref={findInputRef}
                            type="text"
                            value={findText}
                            onChange={(e) => {
                                setFindText(e.target.value);
                                setCurrentMatch(0);
                            }}
                            onKeyDown={(e) => {
                                e.stopPropagation();
                                if (e.key === "Escape") {
                                    e.preventDefault();
                                    setShowFind(false);
                                } else if (e.key === "Enter") {
                                    e.preventDefault();
                                    if (e.shiftKey) handleFindPrev();
                                    else handleFindNext();
                                } else if (e.key === "ArrowDown") {
                                    e.preventDefault();
                                    handleFindNext();
                                } else if (e.key === "ArrowUp") {
                                    e.preventDefault();
                                    handleFindPrev();
                                }
                            }}
                            placeholder={useRegex ? "Find (regex)" : "Find"}
                            aria-label="Find in file"
                            className="h-6 w-40 rounded-sm bg-transparent text-xs outline-none px-1 font-mono focus-visible:ring-1 focus-visible:ring-ring"
                            spellCheck={false}
                        />
                        {/* Regex toggle button. */}
                        <Button
                            variant="ghost"
                            size="icon"
                            onClick={() => setUseRegex((v) => !v)}
                            className={cn("size-6 shrink-0 text-[10px] font-mono font-bold", useRegex && "bg-emerald-500/15 text-emerald-600")}
                            title={useRegex ? "Regex mode ON — click to switch to literal" : "Literal mode — click to switch to regex"}
                            aria-label={useRegex ? "Disable regex" : "Enable regex"}
                            aria-pressed={useRegex}
                        >
                            .*
                        </Button>
                        {/* Regex Test button — visible ONLY in regex mode: opens
                    the inline test panel (pattern + flags, the live match
                    count in this buffer, the first matches with their group
                    breakdown, and the RegExp error when the pattern is
                    invalid). The matching math is regex-lab's, imported. */}
                        {useRegex && (
                            <Button
                                variant="ghost"
                                size="icon"
                                onClick={() => setShowRegexTest((v) => !v)}
                                className={cn("size-6 shrink-0", showRegexTest && "bg-emerald-500/15 text-emerald-600")}
                                title={showRegexTest ? "Hide the regex test panel" : "Test this pattern — live match count, group breakdown and error hints for the current buffer"}
                                aria-label={showRegexTest ? "Hide the regex test panel" : "Open the regex test panel"}
                                aria-pressed={showRegexTest}
                            >
                                <FlaskConical className="size-3.5"/>
                            </Button>
                        )}
                        <span
                            className="text-[10px] text-muted-foreground tabular-nums shrink-0 min-w-[44px] text-center select-none">
             {totalMatches > 0 ? `${Math.min(currentMatch + 1, totalMatches)}/${totalMatches}` : "0/0"}
           </span>
                        <Button variant="ghost" size="icon" onClick={handleFindPrev} disabled={totalMatches === 0}
                                className="size-6" title="Previous match (↑ / Shift+Enter)"
                                aria-label="Previous match"><ChevronUp
                            className="size-3.5"/></Button>
                        <Button variant="ghost" size="icon" onClick={handleFindNext} disabled={totalMatches === 0}
                                className="size-6" title="Next match (↓ / Enter)"
                                aria-label="Next match"><ChevronDown
                            className="size-3.5"/></Button>
                        <Button variant="ghost" size="icon" onClick={() => {
                            setShowFind(false);
                            setShowReplace(false);
                        }} className="size-6" title="Close (Escape)" aria-label="Close find bar"><X
                            className="size-3.5"/></Button>
                    </div>
                    {showRegexTest && useRegex && bufferText !== undefined && (
                        <RegexTestPanel pattern={findText} bufferText={bufferText}/>
                    )}
                    {showReplace && (
                        <div className="flex items-center gap-1 border-t pt-1">
                            <input
                                ref={replaceInputRef}
                                type="text"
                                value={replaceText}
                                onChange={(e) => setReplaceText(e.target.value)}
                                onKeyDown={(e) => {
                                    e.stopPropagation();
                                    if (e.key === "Escape") {
                                        e.preventDefault();
                                        setShowFind(false);
                                    } else if (e.key === "Enter") {
                                        e.preventDefault();
                                        if (e.shiftKey) handleReplaceAll();
                                        else handleReplaceCurrent();
                                    }
                                }}
                                placeholder="Replace"
                                aria-label="Replace with"
                                className="h-6 w-40 rounded-sm bg-transparent text-xs outline-none px-1 font-mono focus-visible:ring-1 focus-visible:ring-ring"
                                spellCheck={false}
                            />
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={handleReplaceCurrent}
                                disabled={totalMatches === 0}
                                className="h-6 text-[10px] px-2"
                                title="Replace this match (Enter)"
                            >
                                Replace
                            </Button>
                            <Button
                                variant="ghost"
                                size="sm"
                                onClick={handleReplaceAll}
                                disabled={totalMatches === 0}
                                className="h-6 text-[10px] px-2"
                                title="Replace all matches (Shift+Enter)"
                            >
                                All
                            </Button>
                        </div>
                    )}
                </div>
            )}
            {showFind && !editMode && (
                <ReadModeFindBar
                    findText={findText}
                    onFindTextChange={(s) => {
                        setFindText(s);
                        setCurrentMatch(0);
                    }}
                    onClose={() => setShowFind(false)}
                    scrollContainerRef={scrollContainerRef}
                    matches={viewFindMatches}
                    currentMatch={currentMatch}
                    onNext={handleFindNext}
                    onPrev={handleFindPrev}
                    measuredLineHeight={measuredLineHeight}
                    measuredCodeTop={measuredCodeTop}
                />
            )}
        </>
    );
}
