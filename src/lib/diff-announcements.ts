import {type DiffOp} from "@/lib/word-diff";

/**
 * diff-announcements.ts — the SCREEN-READER surface of the diff view:
 * pure functions that turn a diff's line ops into plain-language hunks
 * ("announcement mode").
 *
 * A screen reader over a side-by-side visual diff hears a soup of
 * numbers and code fragments — gutters, two panes, intra-line word
 * highlights — with no way to answer the three questions a diff
 * exists to answer: WHAT changed, WHERE, and HOW MUCH. This module
 * builds the alternative reading order: one ANNOUNCEMENT per hunk
 * (location, size, then the removed and added lines as plain text,
 * capped so a 20 000-row diff never floods the SR buffer), plus a
 * one-sentence summary for the aria-live region.
 *
 * Pure + framework-free; unit-tested in __tests__/diff-announcements.test.ts.
 */

/** One announced hunk — everything the screen reader needs, nothing it
 *  does not. */
export interface DiffHunkAnnouncement {
    /** 1-based hunk number in reading order. */
    hunk: number;
    /** The FIRST changed line's 1-based number on the OLD side (the
     *  "where" — 0 when the hunk only adds). */
    startLine: number;
    /** Removed line count. */
    removed: number;
    /** Added line count. */
    added: number;
    /** The removed lines (capped, see MAX_LINES_PER_SIDE). */
    removedLines: string[];
    /** The added lines (capped). */
    addedLines: string[];
}

/** Per-side line cap inside one hunk announcement — the summary stays
 *  speakable; the visual panes remain the place to READ a large hunk. */
export const MAX_LINES_PER_SIDE = 5;

/** The longest single line included verbatim — a minified 4 000-char
 *  line inside an announcement is its own accessibility problem. */
const MAX_LINE_CHARS = 120;

/** Group a diff's line ops into change hunks (consecutive non-equal
 *  ops merge into one hunk — the same grouping a unified diff uses). */
export function buildDiffHunkAnnouncements(
    ops: readonly DiffOp[],
    leftLines: readonly string[],
    rightLines: readonly string[]
): DiffHunkAnnouncement[] {
    const hunks: DiffHunkAnnouncement[] = [];
    let current: {
        startLine: number;
        removedLines: string[];
        addedLines: string[];
    } | null = null;
    const flush = () => {
        if (!current) return;
        hunks.push({
            hunk: hunks.length + 1,
            startLine: current.startLine,
            removed: current.removedLines.length,
            added: current.addedLines.length,
            removedLines: current.removedLines.slice(0, MAX_LINES_PER_SIDE),
            addedLines: current.addedLines.slice(0, MAX_LINES_PER_SIDE),
        });
        current = null;
    };
    for (const op of ops) {
        if (op.type === "equal") {
            flush();
            continue;
        }
        if (!current) {
            // The hunk's anchor: the first changed OLD-side line (0 for
            // a pure addition — the NEW-side line announces it).
            current = {startLine: op.type === "remove" ? op.aIndex + 1 : 0, removedLines: [], addedLines: []};
        }
        const line = (text: string) =>
            text.length > MAX_LINE_CHARS ? `${text.slice(0, MAX_LINE_CHARS)}…` : text;
        if (op.type === "remove") {
            if (current.startLine === 0) current.startLine = op.aIndex + 1;
            current.removedLines.push(line(leftLines[op.aIndex] ?? ""));
        } else {
            current.addedLines.push(line(rightLines[op.bIndex] ?? ""));
        }
    }
    flush();
    return hunks;
}

/** The one-sentence summary for the aria-live region. */
export function diffAnnouncementSummary(
    hunks: readonly DiffHunkAnnouncement[],
    addedCount: number,
    removedCount: number
): string {
    if (hunks.length === 0) return "The two sides are identical. No hunks to announce.";
    const parts: string[] = [`${hunks.length} hunk${hunks.length === 1 ? "" : "s"}`];
    if (addedCount > 0) parts.push(`${addedCount} line${addedCount === 1 ? "" : "s"} added`);
    if (removedCount > 0) parts.push(`${removedCount} line${removedCount === 1 ? "" : "s"} removed`);
    return `Diff loaded: ${parts.slice(0, 1).join("")} — ${parts.slice(1).join(", ")}. Use the hunk list to step through the changes.`;
}

/** One hunk's announcement as speakable plain text. */
export function hunkAnnouncementText(h: DiffHunkAnnouncement): string {
    const where = h.startLine > 0 ? `at line ${h.startLine}` : "at the top of the new side";
    const sizes: string[] = [];
    if (h.removed > 0) sizes.push(`${h.removed} removed`);
    if (h.added > 0) sizes.push(`${h.added} added`);
    const lines: string[] = [`Hunk ${h.hunk}, ${where}: ${sizes.join(", ")}.`];
    if (h.removedLines.length > 0) {
        lines.push(`Removed: ${h.removedLines.map((l) => l.trim() || "(empty line)").join("; ")}`);
        if (h.removed > h.removedLines.length) lines.push(`… and ${h.removed - h.removedLines.length} more removed lines.`);
    }
    if (h.addedLines.length > 0) {
        lines.push(`Added: ${h.addedLines.map((l) => l.trim() || "(empty line)").join("; ")}`);
        if (h.added > h.addedLines.length) lines.push(`… and ${h.added - h.addedLines.length} more added lines.`);
    }
    return lines.join(" ");
}
