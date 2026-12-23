import {NextResponse} from "next/server";
import {
    BuildReviewThreadsMarkdown,
    IsValidGitHubTokenShape,
    ParseGitHubPrUrl,
    ParseReviewPushThreads,
} from "@/lib/review-comments";

/**
 * POST /api/github-pr-review — the ASYNC REVIEW COMMENTS' GitHub push
 * (the "Async Review Comments GitHub Integration" feature).
 *
 * Body: { prUrl: string, token: string,
 *         threads: Array<{file, line, author, body, resolved}> }
 *
 * Parses owner/repo/number from the PR's URL, validates the token's
 * SHAPE (ghp_/github_pat_/a plain opaque token — only GitHub's API can
 * judge validity), builds ONE consolidated markdown review body (one
 * section per unresolved thread: file:line, author, body — built by
 * the pure BuildReviewThreadsMarkdown, the exact text the dialog
 * previews) and posts it as a single issue comment:
 *
 *   POST https://api.github.com/repos/{owner}/{repo}/issues/{number}/comments
 *
 * Token handling, honestly: the token rides ONLY the Authorization
 * header of the outbound request — it is never persisted server-side,
 * never logged, and never echoed in a response; the client keeps it in
 * localStorage under "praxam.githubToken" (the dialog says so).
 *
 * Errors are surfaced exactly as GitHub reports them — a 401 is a 401,
 * a 404 names the missing PR — with ok:false and the API's message.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One GitHub API call's ceiling. */
const GITHUB_TIMEOUT_MS = 15_000;

export async function POST(request: Request) {
    let body: {prUrl?: unknown; token?: unknown; threads?: unknown};
    try {
        body = await request.json();
    } catch {
        return NextResponse.json({ok: false, error: "Invalid JSON body."}, {status: 400});
    }
    // The PR target — a GitHub pull-request URL, nothing else.
    const prUrl = typeof body.prUrl === "string" ? body.prUrl : "";
    const target = ParseGitHubPrUrl(prUrl);
    if (!target) {
        return NextResponse.json(
            {ok: false, error: "A GitHub pull-request URL is required (e.g. https://github.com/owner/repo/pull/123)."},
            {status: 400}
        );
    }
    // The token's SHAPE — validity is GitHub's to judge on the call.
    const token = typeof body.token === "string" ? body.token : "";
    if (!IsValidGitHubTokenShape(token)) {
        return NextResponse.json(
            {ok: false, error: "A GitHub token is required (ghp_…, github_pat_… or a plain opaque token, no spaces)."},
            {status: 400}
        );
    }
    // The threads — the route's door check runs the review model's own
    // caps and demands at least one unresolved thread.
    const threads = ParseReviewPushThreads(body.threads);
    if (!threads) {
        return NextResponse.json(
            {ok: false, error: "At least one unresolved review thread is required (files, lines, authors and bodies within the session's caps)."},
            {status: 400}
        );
    }
    // The consolidated comment — one body, every unresolved thread a
    // section (the exact markdown the dialog previewed).
    const markdown = BuildReviewThreadsMarkdown(threads);
    const endpoint = `https://api.github.com/repos/${target.owner}/${target.repo}/issues/${target.number}/comments`;
    let response: Response;
    try {
        response = await fetch(endpoint, {
            method: "POST",
            headers: {
                Accept: "application/vnd.github+json",
                "X-GitHub-Api-Version": "2022-11-28",
                // The token lives in this header and nowhere else — no
                // server-side storage, no logging, no echo.
                Authorization: `Bearer ${token}`,
                "Content-Type": "application/json",
            },
            body: JSON.stringify({body: markdown}),
            signal: AbortSignal.timeout(GITHUB_TIMEOUT_MS),
        });
    } catch (err) {
        return NextResponse.json(
            {ok: false, error: `Could not reach api.github.com: ${(err as Error).message || "network error"}.`},
            {status: 502}
        );
    }
    // GitHub's own verdict, passed through honestly — the created
    // comment's html_url on 201, the API's message + status otherwise.
    let payload: {html_url?: unknown; message?: unknown; documentation_url?: unknown} = {};
    try {
        payload = (await response.json()) as typeof payload;
    } catch {
        /* an empty body still carries the status honestly below */
    }
    if (response.ok && typeof payload.html_url === "string" && payload.html_url.length > 0) {
        return NextResponse.json({ok: true, commentUrl: payload.html_url});
    }
    const apiMessage = typeof payload.message === "string" && payload.message.length > 0 ? payload.message : "";
    const detail = apiMessage || (typeof payload.documentation_url === "string" ? `See ${payload.documentation_url}.` : "");
    return NextResponse.json(
        {
            ok: false,
            error: `GitHub answered ${response.status}${response.statusText ? ` ${response.statusText}` : ""}${detail ? `: ${detail}` : " — the PR comment was not created."}`,
        },
        {status: response.status >= 400 && response.status <= 599 ? response.status : 502}
    );
}
