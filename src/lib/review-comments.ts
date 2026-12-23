/**
 * review-comments.ts — the pure model of the ASYNC REVIEW COMMENTS
 * layer (PR-style threads over the mirrored workspace).
 *
 * A review action rides the relay's PRESENCE channel (kind "review")
 * and is broadcast non-droppable to everyone. The HOST persists the
 * thread list in their localStorage (a collab-scoped STORAGE_PREFIX
 * key) and answers a guest's "list" request with a "snapshot" — the
 * same catch-up pattern the whiteboard's snapshot uses, but bounded to
 * 200 threads.
 *
 * Shapes (the wire payload, sender user stamped by the relay):
 *   add      — a new thread {comment}.
 *   reply    — one reply appended to a thread {id, reply}.
 *   resolve  — flips a thread's resolved flag {id, resolved}.
 *   list     — a guest asks for the current state (the HOST answers).
 *   snapshot — the host's full-state answer {comments}.
 *
 * Pure + framework-free (unit-tested in __tests__/review-comments.test.ts);
 * the relay validates with ParseReviewAction and every surface (guest
 * popup panel, host card panel) reduces with ApplyReviewAction.
 */

import {STORAGE_PREFIX} from "@/lib/config";

/** The author identity carried on every comment/reply (the relay
 *  stamps the authenticated sender — the UI never trusts a claimed
 *  author). */
export interface ReviewAuthor {
    id: string;
    name: string;
    color: string;
}

/** One reply inside a thread. */
export interface ReviewReply {
    id: string;
    author: ReviewAuthor;
    body: string;
    at: number;
}

/** One review thread — anchored to a file:line position. */
export interface ReviewComment {
    id: string;
    file: string;
    line: number;
    body: string;
    author: ReviewAuthor;
    at: number;
    resolved: boolean;
    replies: ReviewReply[];
}

/* ── Caps (mirrored by the relay's own validation) ───────────────── */

export const REVIEW_MAX_FILE_CHARS = 200;
export const REVIEW_MAX_BODY_CHARS = 2_000;
export const REVIEW_MAX_ID_CHARS = 96;
export const REVIEW_MAX_NAME_CHARS = 40;
export const REVIEW_MAX_COLOR_CHARS = 32;
export const REVIEW_MAX_LINE = 10_000_000;
export const REVIEW_MAX_COMMENTS = 200;
export const REVIEW_MAX_REPLIES = 64;

/** The wire actions (the discriminated payload the relay carries). */
export type ReviewAction =
    | { kind: "review"; action: "add"; user: ReviewAuthor; comment: ReviewComment }
    | { kind: "review"; action: "reply"; user: ReviewAuthor; id: string; reply: ReviewReply }
    | { kind: "review"; action: "resolve"; user: ReviewAuthor; id: string; resolved: boolean }
    | { kind: "review"; action: "list"; user: ReviewAuthor }
    | { kind: "review"; action: "snapshot"; user: ReviewAuthor; comments: ReviewComment[] };

/** The SENDER-side shape of one action — the relay-stamped fields (the
 *  kind tag + the authenticated user) stripped, per variant. Senders
 *  build this; sendReviewOp re-attaches the envelope. */
export type ReviewWireAction =
    | Omit<Extract<ReviewAction, {action: "add"}>, "kind" | "user">
    | Omit<Extract<ReviewAction, {action: "reply"}>, "kind" | "user">
    | Omit<Extract<ReviewAction, {action: "resolve"}>, "kind" | "user">
    | { action: "list" }
    | Omit<Extract<ReviewAction, {action: "snapshot"}>, "kind" | "user">;

/** Parse + validate one author shape — null on any violation. */
export function ParseReviewAuthor(raw: unknown): ReviewAuthor | null {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    if (typeof r.id !== "string" || r.id.length === 0 || r.id.length > REVIEW_MAX_ID_CHARS) return null;
    if (typeof r.name !== "string" || r.name.length === 0 || r.name.length > REVIEW_MAX_NAME_CHARS) return null;
    if (typeof r.color !== "string" || r.color.length === 0 || r.color.length > REVIEW_MAX_COLOR_CHARS) return null;
    if (/[\u0000-\u001f\u007f]/.test(r.name) || /[\u0000-\u001f\u007f]/.test(r.color)) return null;
    return {id: r.id, name: r.name, color: r.color};
}

/** Parse + validate one reply shape — null on any violation. */
export function ParseReviewReply(raw: unknown): ReviewReply | null {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    if (typeof r.id !== "string" || r.id.length === 0 || r.id.length > REVIEW_MAX_ID_CHARS) return null;
    const author = ParseReviewAuthor(r.author);
    if (!author) return null;
    if (typeof r.body !== "string" || r.body.length === 0 || r.body.length > REVIEW_MAX_BODY_CHARS) return null;
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(r.body)) return null;
    if (typeof r.at !== "number" || !Number.isFinite(r.at) || r.at < 0 || r.at > Number.MAX_SAFE_INTEGER) return null;
    return {id: r.id, author, body: r.body, at: Math.round(r.at)};
}

/** Parse + validate one comment shape — null on any violation. */
export function ParseReviewComment(raw: unknown): ReviewComment | null {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    if (typeof r.id !== "string" || r.id.length === 0 || r.id.length > REVIEW_MAX_ID_CHARS) return null;
    if (typeof r.file !== "string" || r.file.length === 0 || r.file.length > REVIEW_MAX_FILE_CHARS) return null;
    if (/[\u0000-\u001f\u007f]/.test(r.file)) return null;
    if (typeof r.line !== "number" || !Number.isInteger(r.line) || r.line < 1 || r.line > REVIEW_MAX_LINE) return null;
    if (typeof r.body !== "string" || r.body.length === 0 || r.body.length > REVIEW_MAX_BODY_CHARS) return null;
    if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(r.body)) return null;
    const author = ParseReviewAuthor(r.author);
    if (!author) return null;
    if (typeof r.at !== "number" || !Number.isFinite(r.at) || r.at < 0 || r.at > Number.MAX_SAFE_INTEGER) return null;
    if (typeof r.resolved !== "boolean") return null;
    if (!Array.isArray(r.replies) || r.replies.length > REVIEW_MAX_REPLIES) return null;
    const replies: ReviewReply[] = [];
    for (const replyRaw of r.replies) {
        const reply = ParseReviewReply(replyRaw);
        if (!reply) return null;
        replies.push(reply);
    }
    return {id: r.id, file: r.file, line: r.line, body: r.body, author, at: Math.round(r.at), resolved: r.resolved, replies};
}

/** Parse + validate one review wire action (the sender's user stamped
 *  in by the caller) — the relay's door check and the receivers' trust
 *  boundary. Returns null on any violation. */
export function ParseReviewAction(raw: unknown, user: ReviewAuthor): ReviewAction | null {
    if (!raw || typeof raw !== "object") return null;
    const r = raw as Record<string, unknown>;
    if (r.kind !== "review") return null;
    if (r.action === "add") {
        const comment = ParseReviewComment(r.comment);
        if (!comment) return null;
        return {kind: "review", action: "add", user, comment};
    }
    if (r.action === "reply") {
        if (typeof r.id !== "string" || r.id.length === 0 || r.id.length > REVIEW_MAX_ID_CHARS) return null;
        const reply = ParseReviewReply(r.reply);
        if (!reply) return null;
        return {kind: "review", action: "reply", user, id: r.id, reply};
    }
    if (r.action === "resolve") {
        if (typeof r.id !== "string" || r.id.length === 0 || r.id.length > REVIEW_MAX_ID_CHARS) return null;
        if (typeof r.resolved !== "boolean") return null;
        return {kind: "review", action: "resolve", user, id: r.id, resolved: r.resolved};
    }
    if (r.action === "list") {
        return {kind: "review", action: "list", user};
    }
    if (r.action === "snapshot") {
        if (!Array.isArray(r.comments) || r.comments.length > REVIEW_MAX_COMMENTS + 16) return null;
        const comments: ReviewComment[] = [];
        for (const c of r.comments) {
            const parsed = ParseReviewComment(c);
            if (!parsed) return null;
            comments.push(parsed);
        }
        return {kind: "review", action: "snapshot", user, comments: comments.slice(0, REVIEW_MAX_COMMENTS)};
    }
    return null;
}

/** Apply one validated action to a thread list — the shared reducer
 *  every surface runs. The thread cap keeps the list bounded (oldest
 *  drop). Pure: returns a new list (or the same reference on a no-op). */
export function ApplyReviewAction(comments: ReviewComment[], action: ReviewAction): ReviewComment[] {
    if (action.action === "add") {
        // A duplicate id (a re-delivered op) never double-threads.
        if (comments.some((c) => c.id === action.comment.id)) return comments;
        const next = [action.comment, ...comments];
        return next.length > REVIEW_MAX_COMMENTS ? next.slice(0, REVIEW_MAX_COMMENTS) : next;
    }
    if (action.action === "reply") {
        return comments.map((c) => {
            if (c.id !== action.id) return c;
            // A duplicate reply id never double-appends.
            if (c.replies.some((r) => r.id === action.reply.id)) return c;
            const replies = [...c.replies, action.reply];
            return {...c, replies: replies.length > REVIEW_MAX_REPLIES ? replies.slice(replies.length - REVIEW_MAX_REPLIES) : replies};
        });
    }
    if (action.action === "resolve") {
        return comments.map((c) => (c.id === action.id ? {...c, resolved: action.resolved} : c));
    }
    if (action.action === "snapshot") {
        return action.comments.slice(0, REVIEW_MAX_COMMENTS);
    }
    // "list" changes no state — it is a request the HOST answers.
    return comments;
}

/* ── HOST persistence (localStorage, STORAGE_PREFIX-scoped) ─────── */

/** The host's per-room storage key for the review threads. */
export function reviewStorageKey(room: string): string {
    return `${STORAGE_PREFIX}.collab.reviews.${room}`;
}

/** Load the host's persisted threads for a room (empty on absence or
 *  corruption — never throws). */
export function LoadReviewComments(room: string): ReviewComment[] {
    if (typeof window === "undefined") return [];
    try {
        const raw = window.localStorage.getItem(reviewStorageKey(room));
        if (!raw) return [];
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) return [];
        const out: ReviewComment[] = [];
        for (const c of parsed.slice(0, REVIEW_MAX_COMMENTS)) {
            const comment = ParseReviewComment(c);
            if (comment) out.push(comment);
        }
        return out;
    } catch {
        return [];
    }
}

/** Persist the host's threads for a room (best-effort — a full or
 *  blocked store simply loses persistence, never the session). */
export function SaveReviewComments(room: string, comments: ReviewComment[]): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(reviewStorageKey(room), JSON.stringify(comments.slice(0, REVIEW_MAX_COMMENTS)));
    } catch {
        /* storage full/blocked — the live list is the source of truth */
    }
}

/* ── The GITHUB PR push (the async reviews' export half) ─────────── */

/** The caps the push route enforces on the PR-URL/token/thread body —
 *  mirrors of the review model's own limits so nothing can smuggle an
 *  oversized payload through the GitHub hop. */
export const REVIEW_PUSH_MAX_THREADS = 200;
export const REVIEW_PUSH_MAX_PR_URL_CHARS = 2_000;
export const REVIEW_PUSH_MAX_TOKEN_CHARS = 400;

/** One PR the push route targets — parsed from the PR's web URL. */
export interface GitHubPrTarget {
    owner: string;
    repo: string;
    number: number;
}

/** Parse a GitHub pull-request URL into its owner/repo/number target —
 *  accepts the canonical web shape with optional trailing segments
 *  (/files, /commits, …) and an api.github.com shorthand. Returns null
 *  for anything that is not a GitHub PR URL. Pure. */
export function ParseGitHubPrUrl(prUrl: string): GitHubPrTarget | null {
    if (typeof prUrl !== "string" || prUrl.length === 0 || prUrl.length > REVIEW_PUSH_MAX_PR_URL_CHARS) return null;
    const trimmed = prUrl.trim();
    // https://github.com/owner/repo/pull/123[…]  —  http(s) or scheme-less.
    const web = /^(?:https?:\/\/)?(?:www\.)?github\.com\/([^/\s]+)\/([^/\s]+)\/pull\/(\d+)/i.exec(trimmed);
    if (web && Number(web[3]) >= 1) {
        return {owner: web[1], repo: web[2], number: Number(web[3])};
    }
    // https://api.github.com/repos/owner/repo/issues/123 — the API shape.
    const api = /^(?:https?:\/\/)?api\.github\.com\/repos\/([^/\s]+)\/([^/\s]+)\/(?:issues|pulls)\/(\d+)/i.exec(trimmed);
    if (api && Number(api[3]) >= 1) {
        return {owner: api[1], repo: api[2], number: Number(api[3])};
    }
    return null;
}

/** Whether a token LOOKS like a usable GitHub credential — never a
 *  validity check (only GitHub's API can judge that): the classic
 *  ghp_/gho_/ghu_/ghs_/ghr_ PAT prefixes, the fine-grained github_pat_
 *  shape, or a plain opaque token, each without whitespace. Pure. */
export function IsValidGitHubTokenShape(token: string): boolean {
    if (typeof token !== "string" || token.length === 0 || token.length > REVIEW_PUSH_MAX_TOKEN_CHARS) return false;
    if (/\s/.test(token)) return false;
    if (/^gh[pousr]_[A-Za-z0-9_]{20,}$/.test(token)) return true;
    if (/^github_pat_[A-Za-z0-9_]{30,}$/.test(token)) return true;
    // A plain token: GitHub's own PATs are 40 hex; fine-grained runners
    // and enterprise proxies mint longer opaque strings — anything
    // printable, whitespace-free and at least 20 chars is plausible.
    return /^[A-Za-z0-9_.:@+=-]{20,}$/.test(token);
}

/** One thread as the push route accepts it — the distilled, wire-safe
 *  shape of a ReviewComment (author is the display NAME here). */
export interface ReviewPushThread {
    file: string;
    line: number;
    author: string;
    body: string;
    resolved: boolean;
}

/** Parse + validate the route's threads array — the route's door check:
 *  every field within the review model's caps, at most
 *  REVIEW_PUSH_MAX_THREADS threads, and at least one UNRESOLVED thread
 *  (there is nothing to post otherwise). Returns the validated list or
 *  null on any violation. Pure. */
export function ParseReviewPushThreads(raw: unknown): ReviewPushThread[] | null {
    if (!Array.isArray(raw) || raw.length === 0 || raw.length > REVIEW_PUSH_MAX_THREADS) return null;
    const out: ReviewPushThread[] = [];
    let unresolved = 0;
    for (const entryRaw of raw) {
        if (!entryRaw || typeof entryRaw !== "object") return null;
        const r = entryRaw as Record<string, unknown>;
        if (typeof r.file !== "string" || r.file.length === 0 || r.file.length > REVIEW_MAX_FILE_CHARS) return null;
        if (/[\u0000-\u001f\u007f]/.test(r.file)) return null;
        if (typeof r.line !== "number" || !Number.isInteger(r.line) || r.line < 1 || r.line > REVIEW_MAX_LINE) return null;
        if (typeof r.author !== "string" || r.author.length === 0 || r.author.length > REVIEW_MAX_NAME_CHARS) return null;
        if (typeof r.body !== "string" || r.body.length === 0 || r.body.length > REVIEW_MAX_BODY_CHARS) return null;
        if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(r.body)) return null;
        if (typeof r.resolved !== "boolean") return null;
        if (!r.resolved) unresolved += 1;
        out.push({file: r.file, line: r.line, author: r.author, body: r.body, resolved: r.resolved});
    }
    if (unresolved === 0) return null;
    return out;
}

/** Build the consolidated review comment's MARKDOWN BODY — one section
 *  per UNRESOLVED thread, each naming its file:line anchor, its author
 *  and its body; resolved threads are summarized in the footer count.
 *  The body is exactly what the route posts and what the dialog
 *  previews verbatim. Pure. */
export function BuildReviewThreadsMarkdown(threads: ReviewPushThread[]): string {
    const unresolved = threads.filter((t) => !t.resolved);
    const resolvedCount = threads.length - unresolved.length;
    const lines: string[] = [
        `## Praxam review — ${unresolved.length} unresolved thread${unresolved.length === 1 ? "" : "s"}`,
        "",
    ];
    for (const thread of unresolved) {
        lines.push(`### \`${thread.file}:${thread.line}\` — ${thread.author}`);
        lines.push("");
        lines.push(thread.body);
        lines.push("");
    }
    if (resolvedCount > 0) {
        lines.push(`_(${resolvedCount} resolved thread${resolvedCount === 1 ? " is" : "s are"} already marked resolved in the session and not repeated here.)_`);
        lines.push("");
    }
    lines.push("_Posted from Praxam's live-session review threads._");
    return lines.join("\n");
}
