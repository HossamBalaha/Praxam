/**
 * THE INTERACTIVE-REBASE PLANNER — the pure halves of the "Plan
 * interactive rebase…" flow (the rebase-planner dialog + the
 * /api/git-command "rebase-plan" action).
 *
 * `git rebase -i` normally pops an editor with a todo file (pick /
 * reword / edit / squash / fixup / drop lines). The planner REPLACES
 * that editor: the route sets GIT_SEQUENCE_EDITOR to a tiny script it
 * writes into the temp dir, and that script overwrites git's todo with
 * the plan built HERE, then exits 0 — so the rebase runs the exact
 * plan the user arranged in the dialog, headless.
 *
 * PURE functions only (unit-tested): the todo builder and the
 * sequence-editor script builder. No spawning, no fs.
 */

/** The todo actions a plan row may carry (git's own verbs). */
export type RebaseAction = "pick" | "reword" | "edit" | "squash" | "fixup" | "drop";

/** One planned commit row (the dialog's shape). */
export interface RebasePlanEntry {
    /** The commit hash (short or full — git accepts prefixes). */
    hash: string;
    /** The planned action. */
    action: RebaseAction;
    /** The new subject — REQUIRED for reword (the amend target),
     *  optional (a label) everywhere else. */
    subject: string;
}

/** The todo verbs git understands on a rebase -i todo line (drop is
 *  handled by OMITTING the line, so it has no verb here). */
const TODO_VERBS: Readonly<Record<"pick" | "edit" | "squash" | "fixup", string>> = {
    pick: "pick",
    edit: "edit",
    squash: "squash",
    fixup: "fixup",
};

/** A conservative subject: single line, no shell metacharacters (the
 *  reword amend rides an `exec git commit --amend -m '<subject>'` line
 *  git runs through sh), capped at git's own 100-column soft summary
 *  guidance. Returns null when the subject cannot ride the todo. */
export function safeRebaseSubject(raw: unknown): string | null {
    if (typeof raw !== "string") return null;
    // Collapse to one line (a newline would forge a second todo line).
    const oneLine = raw.replace(/[\r\n]+/g, " ").trim();
    if (oneLine.length === 0 || oneLine.length > 100) return null;
    // The exec line is shell-interpreted: refuse quotes and operators.
    if (/['"\\$`;&|<>(){}*?~]/.test(oneLine)) return null;
    return oneLine;
}

/** Build the todo file text from a plan — PURE. The ORDER is the
 *  plan's order (top row applies first, exactly like the editor git
 *  would show); `drop` rows are OMITTED (deleting the line is how a
 *  todo drops a commit); `reword` becomes pick + an exec amend with
 *  the new subject (the honest headless form — git's native reword
 *  stops for a commit-message editor, which a planned run must not). */
export function buildRebaseTodo(plan: RebasePlanEntry[]): string {
    const lines: string[] = [];
    for (const entry of plan) {
        if (entry.action === "drop") continue;
        if (entry.action === "reword") {
            // The label keeps the todo readable; the amend applies the
            // new subject immediately after the pick lands.
            lines.push(`pick ${entry.hash} ${entry.subject}`);
            lines.push(`exec git commit --amend --no-edit -m '${entry.subject}'`);
            continue;
        }
        const verb = TODO_VERBS[entry.action];
        // A label line: git ignores everything after the hash; keeping
        // the subject makes the executed todo self-documenting.
        lines.push(`${verb} ${entry.hash} ${entry.subject}`.trimEnd());
    }
    // A trailing newline keeps the file a well-formed text file.
    return lines.length === 0 ? "" : `${lines.join("\n")}\n`;
}

/** Build the GIT_SEQUENCE_EDITOR script body for a planned todo —
 *  PURE. The script overwrites git's todo path ("$1") with the
 *  base64-encoded plan and exits 0; base64 sidesteps every quoting
 *  and heredoc hazard a crafted subject could otherwise exploit (the
 *  decoder is present in every shell git runs rebase from — Linux,
 *  macOS and Git-for-Windows all ship coreutils' base64). */
export function buildSequenceEditorScript(todoText: string): string {
    // Buffer.from in base64 mode is available in every runtime the
    // route server uses (Node and Bun both).
    const encoded = Buffer.from(todoText, "utf-8").toString("base64");
    return [
        "#!/bin/sh",
        "# praxam planned-rebase GIT_SEQUENCE_EDITOR: replace git's todo with the plan.",
        `printf '%s' '${encoded}' | base64 -d > "$1"`,
        "exit 0",
        "",
    ].join("\n");
}
