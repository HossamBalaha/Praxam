/**
 * rebase-conflicts.ts — the pure halves of the INTERACTIVE-REBASE
 * CONFLICT RESOLUTION ASSISTANT (the rebase-planner dialog's
 * "Suggest resolutions" flow).
 *
 * When a planned rebase stops on conflicts, the dialog reads the
 * conflicted worktree files (git-status unmerged entries) and parses
 * them HERE into ours/theirs/(base) hunks — the same standard marker
 * grammar git writes (`<<<<<<< ours`, the optional diff3 `|||||||`
 * base section, the `=======` separator and `>>>>>>> theirs`). The
 * pure prompt + suggestion formatters then talk to the same
 * /api/ai-chat route the integrated chat uses, and the per-file
 * suggestions render as COPYABLE blocks — application is manual BY
 * DESIGN (the user edits the file; nothing writes the worktree).
 *
 * Everything here is string-pure and unit-tested in
 * src/lib/__tests__/rebase-conflicts.test.ts (no DOM, no fs).
 */

/** One parsed conflict hunk. `ours` / `theirs` are the raw side lines
 *  (no markers, no trailing newline); `base` carries the diff3 common
 *  ancestor when the merge kept it, null otherwise. */
export interface ConflictHunk {
    ours: string[];
    theirs: string[];
    base: string[] | null;
}

/** One conflicted file's parsed hunks, in file order. */
export interface ConflictRegion {
    file: string;
    hunks: ConflictHunk[];
}

/** The `=======` separator — exactly seven equals up to end-of-line.
 *  Longer runs stay content, so a markdown setext underline like
 *  `========` is not mistaken for a separator (the same rule the
 *  merge editor's parser uses). */
const SEPARATOR_RE = /^={7}\s*$/;

/**
 * Extract the conflict regions from conflicted worktree texts — PURE.
 *
 * `worktreeTexts` maps a repo-relative path to its worktree content.
 * Each file is scanned for COMPLETE `<<<<<<< … >>>>>>>` blocks; the
 * sides between the markers become the hunk's `ours` (before the
 * separator / base section) and `theirs` (after it) lines. Files with
 * no complete block are omitted (they are clean — the caller's honest
 * empty state); an unterminated block stops the scan of that file
 * (git itself only emits well-formed blocks — the guard just keeps a
 * hand-corrupted file from producing a phantom hunk).
 */
export function ExtractConflictRegions(worktreeTexts: Record<string, string>): ConflictRegion[] {
    const regions: ConflictRegion[] = [];
    for (const [file, content] of Object.entries(worktreeTexts)) {
        if (typeof content !== "string" || !content.includes("<<<<<<<")) continue;
        const lines = content.split("\n");
        const hunks: ConflictHunk[] = [];
        let i = 0;
        while (i < lines.length) {
            if (!lines[i].startsWith("<<<<<<<")) {
                i++;
                continue;
            }
            const ours: string[] = [];
            const theirs: string[] = [];
            let base: string[] | null = null;
            // The side currently being collected — ours until the
            // optional base section, base until the separator, theirs
            // until the terminator.
            let current = ours;
            let j = i + 1;
            let closed = false;
            for (; j < lines.length; j++) {
                const line = lines[j];
                if (line.startsWith(">>>>>>>")) {
                    closed = true;
                    break;
                }
                if (line.startsWith("|||||||") && current === ours && base === null) {
                    base = [];
                    current = base;
                    continue;
                }
                if (SEPARATOR_RE.test(line) && current !== theirs) {
                    current = theirs;
                    continue;
                }
                current.push(line);
            }
            if (!closed) break; // unterminated — stop scanning this file
            hunks.push({ours, theirs, base});
            i = j + 1;
        }
        if (hunks.length > 0) regions.push({file, hunks});
    }
    return regions;
}

/**
 * Build the per-hunk resolution prompt — PURE. The hunk's ours / theirs
 * (and the diff3 base when present) ride fenced, labelled blocks so the
 * model sees exactly what each side changed; the TASK line pins the
 * answer's shape (one fence, no markers, no prose) so the dialog can
 * extract the merged resolution verbatim.
 */
export function buildConflictResolutionPrompt(opts: {
    file: string;
    /** 1-based hunk position within the file (labelling only). */
    hunkIndex: number;
    hunkCount: number;
    ours: string[];
    theirs: string[];
    base?: string[] | null;
}): string {
    const lines: string[] = [
        `An interactive rebase stopped on a git conflict in ${opts.file} (hunk ${opts.hunkIndex} of ${opts.hunkCount}).`,
        "Propose a merged resolution that preserves BOTH sides' intent.",
        "",
        "OURS (the current branch's lines):",
        "```",
        ...(opts.ours.length > 0 ? opts.ours : ["(empty side)"]),
        "```",
        "THEIRS (the incoming commit's lines):",
        "```",
        ...(opts.theirs.length > 0 ? opts.theirs : ["(empty side)"]),
        "```",
    ];
    if (opts.base != null) {
        lines.push("BASE (the common ancestor, when provided):", "```", ...(opts.base.length > 0 ? opts.base : ["(empty)"]), "```");
    }
    lines.push(
        "",
        "TASK: Return ONLY the final merged code for this hunk — conflict markers removed, no line numbers, no commentary — inside a single markdown code fence."
    );
    return lines.join("\n");
}

/**
 * Compose one file's copyable suggestion block — PURE. The text the
 * "Copy resolution" button writes to the clipboard: a header that
 * states the manual-application contract, then per-hunk fenced blocks
 * in hunk order. Empty resolutions are skipped (a hunk whose AI call
 * failed honestly does not appear as an empty fence).
 */
export function FormatConflictSuggestion(file: string, resolutions: readonly (string | null)[]): string {
    const parts: string[] = [
        `Suggested resolutions for ${file} — informational: apply them MANUALLY by editing the file, then run git rebase --continue.`,
    ];
    let shown = 0;
    resolutions.forEach((resolution, i) => {
        const text = (resolution ?? "").trim();
        if (!text) return;
        shown += 1;
        parts.push("", `## Hunk ${i + 1}`, "```", text, "```");
    });
    if (shown === 0) return "";
    return parts.join("\n");
}
