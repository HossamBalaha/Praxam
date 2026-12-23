"use client";

/**
 * DiffFileView — the git-style PATCH visualization for .diff / .patch
 * files ("the diff files should be visualized in a better way
 * (like what happens with git files)").
 *
 * A raw unified-diff FILE used to open as plain (grammar-colored) text:
 * every `+`/`-`/`@@` line colored, but nothing else. This surface
 * parses the patch and renders it the way the Git panel renders a
 * repository diff — but directly from the FILE CONTENT:
 *
 *   ▸ per-FILE sections (every `diff --git a/x b/y` header starts a
 *     card) with the file path, the a/b pair and the +N/−M stats;
 *   ▸ GIT-STYLE rows — context / removed / added lines with the OLD and
 *     NEW line-number gutters, red/green row tints, the sign column,
 *     hunk-header bands (`@@ -a,b +c,d @@`) and the muted file-meta
 *     lines (index / --- / +++ / mode / rename markers);
 *   ▸ WORD-LEVEL intra-line highlights on paired removed+added lines
 *     (lib/word-diff — the same segments the git panel and the
 *     compare-files dialog use), so the exact edited words stand out
 *     inside the red/green rows;
 *   ▸ a Patch ⇄ Source toggle (persisted at praxam.diffFileLayout):
 *     Source keeps the diff-grammar syntax coloring; Patch is the
 *     rich view. A file whose content does not parse as a unified
 *     diff falls back to Source automatically;
 *   ▸ chunked rendering (content-visibility) with a 20,000-row cap,
 *     the code-viewer pattern for very large patches;
 *   ▸ the view-mode spell zigzags + column ruler of the Source view
 *     stay available (they live on the caller's rawText node).
 *
 * The caller (file-viewer.tsx) mounts it for kind "text" files whose
 * name ends in .diff / .patch, passing the already-rendered Source
 * node; Edit mode is untouched (the textarea editor + its backdrop).
 */
import * as React from "react";
import {cn} from "@/lib/utils";
import {Button} from "@/components/ui/button";
import {FileCode2, FileDiff, Plus, Minus} from "lucide-react";
import {wordDiffSegments, type WordSegment} from "@/lib/word-diff";

/* ── Tunables ─────────────────────────────────────────────────────── */

/** Rows per content-visibility chunk (the code-viewer / DiffView value). */
const CHUNK_ROWS = 200;
/** Hard render cap — beyond this the patch is truncated with a notice. */
const MAX_RENDER_ROWS = 20_000;
/** How many paired rows get word-level segments (perf guard). */
const MAX_WORD_SEGMENT_PAIRS = 4_000;
/** The layout persistence key (Patch ⇄ Source). */
const LAYOUT_KEY = "praxam.diffFileLayout";

/* ── Parsing ──────────────────────────────────────────────────────── */

/** One rendered row of one file section. */
interface PatchRow {
    kind: "context" | "removed" | "added" | "modified" | "hunk" | "meta";
    /** 1-based OLD-file line number (null = filler / not applicable). */
    oldNumber: number | null;
    /** 1-based NEW-file line number (null = filler / not applicable). */
    newNumber: number | null;
    /** OLD-side text (null = this row has no old side). */
    oldText: string | null;
    /** NEW-side text (null = this row has no new side). */
    newText: string | null;
}

/** One file section of a multi-file patch. */
interface PatchSection {
    /** Display path (the `+++ b/<path>` side, fallback the diff --git b side). */
    path: string;
    /** The a/ side of the header (rename FROM). */
    aPath: string;
    /** The b/ side of the header (rename TO). */
    bPath: string;
    /** The raw meta lines (index / --- / +++ …) rendered muted. */
    meta: string[];
    /** The parsed content rows. */
    rows: PatchRow[];
    /** Added line count (for the stats chip). */
    added: number;
    /** Removed line count (for the stats chip). */
    removed: number;
    /** True when the section carries NO hunk header (a meta-only section). */
    hunks: number;
}

/** True when the content parses as a real unified diff (at least one
 *  hunk header anywhere) — otherwise the caller falls back to Source. */
function LooksLikeUnifiedDiff(content: string): boolean {
    return /^@@ -\d+(?:,\d+)? \+\d+(?:,\d+)? @@/m.test(content);
}

/** Parse a full multi-file unified diff into sections + git-style rows.
 *  Mirrors the git-diff-panel's parseUnifiedDiff semantics (hunk headers
 *  reset the counters; adjacent −/+ runs pair up) with the file-meta
 *  lines kept for display instead of dropped. */
function ParsePatch(content: string): PatchSection[] {
    const lines = content.split("\n");
    const sections: PatchSection[] = [];
    let current: PatchSection | null = null;
    let oldLine = 0;
    let newLine = 0;
    // Pending adjacent - / + runs — flushed (paired up) on the next
    // context line or hunk header; pairing produces "modified" rows.
    let pendingRemovals: {num: number; text: string}[] = [];
    let pendingAdditions: {num: number; text: string}[] = [];

    const flush = () => {
        if (!current) return;
        const pairCount = Math.min(pendingRemovals.length, pendingAdditions.length);
        for (let i = 0; i < pairCount; i++) {
            current.rows.push({
                kind: "modified",
                oldNumber: pendingRemovals[i].num,
                newNumber: pendingAdditions[i].num,
                oldText: pendingRemovals[i].text,
                newText: pendingAdditions[i].text,
            });
        }
        for (let i = pairCount; i < pendingRemovals.length; i++) {
            current.rows.push({
                kind: "removed",
                oldNumber: pendingRemovals[i].num,
                newNumber: null,
                oldText: pendingRemovals[i].text,
                newText: null,
            });
        }
        for (let i = pairCount; i < pendingAdditions.length; i++) {
            current.rows.push({
                kind: "added",
                oldNumber: null,
                newNumber: pendingAdditions[i].num,
                oldText: null,
                newText: pendingAdditions[i].text,
            });
        }
        pendingRemovals = [];
        pendingAdditions = [];
    };

    const newSection = (line: string) => {
        flush();
        // diff --git a/<path> b/<path> — start the next file's card.
        const m = line.match(/^diff --git a\/(.*) b\/(.*)$/);
        current = {
            path: m?.[2] ?? "file",
            aPath: m?.[1] ?? "",
            bPath: m?.[2] ?? "",
            meta: [line],
            rows: [],
            added: 0,
            removed: 0,
            hunks: 0,
        };
        sections.push(current);
        oldLine = 0;
        newLine = 0;
    };

    // A patch with NO diff --git header (a bare single-file hunk set) —
    // synthesize one section from the top.
    if (!lines.some((l) => l.startsWith("diff --git"))) {
        current = {
            path: "",
            aPath: "",
            bPath: "",
            meta: [],
            rows: [],
            added: 0,
            removed: 0,
            hunks: 0,
        };
        sections.push(current);
    }

    for (const line of lines) {
        // A new file header starts the next section (also flushes runs).
        if (line.startsWith("diff --git ")) {
            newSection(line);
            continue;
        }
        if (!current) continue;
        // Hunk header — reset counters, flush pending runs.
        const hunkMatch = line.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/);
        if (hunkMatch) {
            flush();
            current.hunks += 1;
            oldLine = parseInt(hunkMatch[1], 10);
            newLine = parseInt(hunkMatch[3], 10);
            current.rows.push({kind: "hunk", oldNumber: null, newNumber: null, oldText: null, newText: line});
            continue;
        }
        // File-level meta lines (index / --- / +++ / mode / rename …).
        if (
            line.startsWith("--- ") ||
            line.startsWith("+++ ") ||
            line.startsWith("index ") ||
            line.startsWith("old mode ") ||
            line.startsWith("new mode ") ||
            line.startsWith("similarity index ") ||
            line.startsWith("dissimilarity index ") ||
            line.startsWith("rename from ") ||
            line.startsWith("rename to ") ||
            line.startsWith("copy from ") ||
            line.startsWith("copy to ") ||
            line.startsWith("deleted file ") ||
            line.startsWith("new file ") ||
            line.startsWith("Binary files ") ||
            line.startsWith("git binary patch")
        ) {
            flush();
            // The +++ line upgrades the section's display path when the
            // header lacked one (bare hunks / no-index diffs).
            if (line.startsWith("+++ b/") && !current.path) current.path = line.slice(6).trim();
            if (line.startsWith("--- a/")) current.aPath = line.slice(6).trim();
            current.meta.push(line);
            continue;
        }
        if (line.startsWith("-")) {
            pendingRemovals.push({num: oldLine++, text: line.slice(1)});
            current.removed += 1;
        } else if (line.startsWith("+")) {
            pendingAdditions.push({num: newLine++, text: line.slice(1)});
            current.added += 1;
        } else if (line.startsWith("\\")) {
            // "\ No newline at end of file" — no counter advance.
            current.rows.push({kind: "meta", oldNumber: null, newNumber: null, oldText: null, newText: line});
        } else if (line === "" && pendingRemovals.length === 0 && pendingAdditions.length === 0 && current.rows.length === 0) {
            // Leading blank lines before any content — skip.
            continue;
        } else {
            // Context line — leading " " (or empty at EOF).
            flush();
            const text = line.startsWith(" ") ? line.slice(1) : line;
            current.rows.push({
                kind: "context",
                oldNumber: oldLine++,
                newNumber: newLine++,
                oldText: text,
                newText: text,
            });
        }
    }
    flush();
    return sections;
}

/* ── Rendering ────────────────────────────────────────────────────── */

/** The word-level segments for one modified row's two sides (computed
 *  lazily per visible pair, bounded). */
function SegmentsFor(oldText: string, newText: string): {oldSegs: WordSegment[]; newSegs: WordSegment[]} {
    return {
        oldSegs: wordDiffSegments(oldText, newText),
        newSegs: wordDiffSegments(newText, oldText),
    };
}

/** One intra-line segment run — highlighted when changed. */
function SegmentSpan({seg, tone}: {seg: WordSegment; tone: "old" | "new"}) {
    if (!seg.changed) return <>{seg.text}</>;
    return (
        <span
            className={
                tone === "old"
                    ? "rounded-[2px] bg-red-500/25 text-red-700 dark:text-red-300"
                    : "rounded-[2px] bg-emerald-500/25 text-emerald-700 dark:text-emerald-300"
            }
        >
      {seg.text}
    </span>
    );
}

/** One row of the unified grid: old gutter | new gutter | sign | text. */
function PatchRowView({row, segs}: {row: PatchRow; segs?: {oldSegs: WordSegment[]; newSegs: WordSegment[]}}) {
    // Hunk header band — the @@ line spans the full width.
    if (row.kind === "hunk") {
        return (
            <div
                className="flex items-center gap-3 bg-icon-info/10 px-2 py-0.5 font-mono text-[11px] text-icon-info dark:text-icon-info border-y border-icon-info/20"
                role="row"
                aria-label={`hunk header ${row.newText ?? ""}`}
            >
        <span className="min-w-0 flex-1 truncate">{row.newText}</span>
            </div>
        );
    }
    // Meta lines (index / --- / +++ …) — muted, full width.
    if (row.kind === "meta") {
        return (
            <div className="px-2 py-0.5 font-mono text-[11px] text-muted-foreground/70 truncate" role="row">
                {row.newText}
            </div>
        );
    }
    const tone =
        row.kind === "added"
            ? "bg-emerald-500/10"
            : row.kind === "removed"
                ? "bg-red-500/10"
                : row.kind === "modified"
                    ? "bg-amber-500/5"
                    : "";
    const sign =
        row.kind === "added" ? (
            <Plus className="size-3 text-emerald-600 dark:text-emerald-400 shrink-0"/>
        ) : row.kind === "removed" ? (
            <Minus className="size-3 text-red-600 dark:text-red-400 shrink-0"/>
        ) : row.kind === "modified" ? (
            <span className="w-3 shrink-0 text-center text-[10px] text-muted-foreground">±</span>
        ) : (
            <span className="w-3 shrink-0"/>
        );
    return (
        <div className={cn("flex items-start gap-1 px-2 font-mono text-xs leading-5 whitespace-pre", tone)} role="row">
            {/* The OLD line-number gutter. */}
            <span className="w-10 shrink-0 select-none text-right text-muted-foreground/50 tabular-nums">
        {row.oldNumber ?? ""}
      </span>
            {/* The NEW line-number gutter. */}
            <span className="w-10 shrink-0 select-none text-right text-muted-foreground/50 tabular-nums">
        {row.newNumber ?? ""}
      </span>
            {/* The sign column. */}
            <span className="flex w-4 shrink-0 items-center justify-center pt-0.5">{sign}</span>
            {/* The line text — modified rows render BOTH sides stacked
                (old red, new green) with the word highlights; single-kind
                rows render their one side. */}
            <span className="min-w-0 flex-1">
        {row.kind === "modified" ? (
            <>
                <span className="block truncate text-red-700 dark:text-red-300">
                    {(segs?.oldSegs ?? [{text: row.oldText ?? "", changed: false}]).map((s, i) => (
                        <SegmentSpan key={`o-${i}`} seg={s} tone="old"/>
                    ))}
                </span>
                <span className="block truncate text-emerald-700 dark:text-emerald-300">
                    {(segs?.newSegs ?? [{text: row.newText ?? "", changed: false}]).map((s, i) => (
                        <SegmentSpan key={`n-${i}`} seg={s} tone="new"/>
                    ))}
                </span>
            </>
        ) : row.kind === "removed" ? (
            <span className="block truncate text-red-700 dark:text-red-300">{row.oldText}</span>
        ) : row.kind === "added" ? (
            <span className="block truncate text-emerald-700 dark:text-emerald-300">{row.newText}</span>
        ) : (
            <span className="block truncate">{row.newText}</span>
        )}
      </span>
        </div>
    );
}

/* ── The component ────────────────────────────────────────────────── */

export interface DiffFileViewProps {
    /** The whole file content (the raw unified diff). */
    content: string;
    /** The file name (labels + the fallback section path). */
    fileName: string;
    /** The Source-mode node (the grammar-colored view) the toggle swaps to. */
    sourceView: React.ReactNode;
    /** Editor zoom (scales the row text). */
    fontScale?: number;
}

export function DiffFileView({content, fileName, sourceView, fontScale = 1}: DiffFileViewProps) {
    // Patch ⇄ Source — persisted so the next .diff file opens the same way.
    const [layout, setLayout] = React.useState<"patch" | "source">(() => {
        try {
            return window.localStorage.getItem(LAYOUT_KEY) === "source" ? "source" : "patch";
        } catch {
            return "patch";
        }
    });
    const setAndPersist = (next: "patch" | "source") => {
        setLayout(next);
        try {
            window.localStorage.setItem(LAYOUT_KEY, next);
        } catch { /* private mode */
        }
    };

    // The parsed sections (memoized on the exact content).
    const sections = React.useMemo(() => ParsePatch(content), [content]);
    const looksLikePatch = React.useMemo(() => LooksLikeUnifiedDiff(content), [content]);

    // Word segments for the first MAX_WORD_SEGMENT_PAIRS modified rows
    // per section (bounded: giant patches keep the plain red/green rows).
    const segmentsByKey = React.useMemo(() => {
        const map = new Map<string, {oldSegs: WordSegment[]; newSegs: WordSegment[]}>();
        if (!looksLikePatch) return map;
        let budget = MAX_WORD_SEGMENT_PAIRS;
        for (let s = 0; s < sections.length && budget > 0; s++) {
            for (let r = 0; r < sections[s].rows.length && budget > 0; r++) {
                const row = sections[s].rows[r];
                if (row.kind !== "modified" || !row.oldText || !row.newText) continue;
                map.set(`${s}:${r}`, SegmentsFor(row.oldText, row.newText));
                budget -= 1;
            }
        }
        return map;
    }, [sections, looksLikePatch]);

    // Total stats + the render cap.
    const totals = React.useMemo(() => {
        let added = 0;
        let removed = 0;
        let rowCount = 0;
        for (const s of sections) {
            added += s.added;
            removed += s.removed;
            rowCount += s.rows.length;
        }
        return {added, removed, rowCount};
    }, [sections]);
    const capped = totals.rowCount > MAX_RENDER_ROWS;

    // A file that does not parse as a patch renders the Source view.
    if (!looksLikePatch) {
        return <>{sourceView}</>;
    }

    return (
        <div className="flex h-full min-h-0 flex-col">
            {/* The toolbar — Patch ⇄ Source + the stats. */}
            <div className="flex shrink-0 flex-wrap items-center gap-2 border-b bg-muted/30 px-3 py-1.5">
                <FileDiff className="size-4 text-icon-info shrink-0"/>
                <span className="text-xs font-semibold shrink-0">{fileName}</span>
                <span className="flex items-center gap-1 text-[10px] font-mono shrink-0">
          <span className="text-emerald-600 dark:text-emerald-400">+{totals.added}</span>
          <span className="text-red-600 dark:text-red-400">−{totals.removed}</span>
          <span className="text-muted-foreground">{sections.length} file{sections.length === 1 ? "" : "s"}</span>
        </span>
                <div className="ml-auto flex items-center rounded-md border overflow-hidden h-7 shrink-0" role="group"
                     aria-label="Diff file view mode">
                    <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 rounded-none px-2.5 text-xs"
                        aria-pressed={layout === "patch"}
                        onClick={() => setAndPersist("patch")}
                        title="The git-style patch view — per-file sections, colored +/− lines with old/new line numbers and word-level highlights"
                    >
                        <FileDiff className="size-3.5"/>
                        Patch
                    </Button>
                    <Button
                        variant="ghost"
                        size="sm"
                        className="h-7 rounded-none border-l px-2.5 text-xs"
                        aria-pressed={layout === "source"}
                        onClick={() => setAndPersist("source")}
                        title="The raw source view — the diff grammar colors every +/−/@@ line (spell zigzags and the column ruler included)"
                    >
                        <FileCode2 className="size-3.5"/>
                        Source
                    </Button>
                </div>
            </div>

            {layout === "source" ? (
                // The caller's Source node (grammar colors + zigzags).
                <div className="min-h-0 flex-1 overflow-auto">{sourceView}</div>
            ) : (
                // The patch body — one card per file section.
                <div className="min-h-0 flex-1 overflow-y-auto px-3 py-2.5 space-y-3">
                    {sections.map((section, si) => (
                        <div key={`sec-${si}`} className="overflow-hidden rounded-lg border" role="table"
                             aria-label={`Patch for ${section.path || fileName}`}>
                            {/* The section header — path + stats. */}
                            <div className="flex items-center gap-2 border-b bg-muted/50 px-2.5 py-1.5">
                                <FileCode2 className="size-3.5 text-muted-foreground shrink-0"/>
                                <span className="min-w-0 flex-1 truncate font-mono text-xs font-medium"
                                      title={section.path || fileName}>
                  {section.path || fileName}
                </span>
                                <span className="flex shrink-0 items-center gap-1 font-mono text-[10px]">
                  <span className="text-emerald-600 dark:text-emerald-400">+{section.added}</span>
                  <span className="text-red-600 dark:text-red-400">−{section.removed}</span>
                  <span className="text-muted-foreground">{section.hunks} hunk{section.hunks === 1 ? "" : "s"}</span>
                </span>
                            </div>
                            {/* The meta lines (muted). */}
                            {section.meta.length > 0 && (
                                <div className="border-b bg-muted/20 px-2 py-1 space-y-0.5">
                                    {section.meta.map((m, i) => (
                                        <div key={`m-${si}-${i}`} className="font-mono text-[10px] text-muted-foreground/70 truncate"
                                             title={m}>
                                            {m}
                                        </div>
                                    ))}
                                </div>
                            )}
                            {/* The rows — chunked for content-visibility. */}
                            <div
                                style={{fontSize: `${12 * fontScale}px`}}
                                className="divide-y divide-border/30"
                                role="rowgroup"
                            >
                                {section.rows.slice(0, MAX_RENDER_ROWS).map((row, ri) => {
                                    const segs = segmentsByKey.get(`${si}:${ri}`);
                                    const chunkWrapped = ri % CHUNK_ROWS === CHUNK_ROWS - 1;
                                    if (!chunkWrapped) {
                                        return <PatchRowView key={`r-${si}-${ri}`} row={row} segs={segs}/>;
                                    }
                                    // Chunk boundary — content-visibility keeps
                                    // offscreen regions cheap (the code-viewer pattern).
                                    return (
                                        <div
                                            key={`r-${si}-${ri}`}
                                            style={{
                                                contentVisibility: "auto",
                                                containIntrinsicSize: "auto 400px",
                                            }}
                                        >
                                            <PatchRowView row={row} segs={segs}/>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    ))}
                    {capped && (
                        <p className="px-1 text-[11px] text-muted-foreground">
                            Rendering capped at {MAX_RENDER_ROWS.toLocaleString()} rows — the file itself is complete
                            (copy / export still use the full content; the Source view shows every line).
                        </p>
                    )}
                </div>
            )}
        </div>
    );
}
