import {NextResponse} from "next/server";
import {
    AI_REQUEST_LIMITS,
    type ClassifiedError,
    classifyAiError,
    createChatCompletion,
    sanitizeProvider,
} from "@/lib/ai";

/**
 * POST /api/ai-commit-message
 *
 * Body: { projectRoot?: string, diff: string, provider?: {...} }
 *
 * A minimal one-shot (non-streaming) AI route: sends the staged/checked
 * diff to the active chat provider (the user-configured OpenAI-compatible
 * endpoint from Settings → AI; none configured — no provider surfaces
 * the shared "add a provider" guidance error) with a system
 * prompt that demands ONE conventional-commit line
 * (`type(scope): subject`, whole line <= 72 chars) plus an optional
 * short body, and returns the proposal as plain JSON:
 *
 *   { ok: true, message: string }
 *   { ok: false, error: string, errorType: string, retryable: boolean }
 *
 * The caller (git-commit-dialog) only PREFILLS its textarea with the
 * proposal — nothing is committed automatically; the user can edit the
 * message before pressing Commit.
 *
 * Server-side hardening (the same guards the other AI routes use):
 * - Request body capped at AI_REQUEST_LIMITS.maxBodyBytes (413 above).
 * - `diff` is a required string capped at MAX_DIFF_CHARS (the head is
 *   kept — a commit summary needs the shape of the change, not every
 *   hunk).
 * - `projectRoot` is an optional informational string capped at 500
 *   chars (a display label for the prompt; never used as a path).
 * - Errors are classified (auth / rate_limit / network / timeout /
 *   server / bad_request) so the client can render the shared
 *   setup guidance as an actionable toast.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Server-side cap on the diff text embedded in the prompt. */
const MAX_DIFF_CHARS = 30_000;
/** Cap on the informational `projectRoot` label. */
const MAX_PROJECT_ROOT_CHARS = 500;
/** Overall deadline for the one-shot completion. */
const TIMEOUT_MS = 45_000;
/** Cap on the generated message the route may return. */
const MAX_MESSAGE_CHARS = 1_000;

const SYSTEM_PROMPT =
    "You write git commit messages in the conventional-commit style. " +
    "The first line MUST have the form `type(scope): subject` or `type: subject` " +
    "where type is one of feat|fix|docs|style|refactor|perf|test|build|ci|chore, " +
    "the optional scope is a short lowercase token, and the whole line is at most " +
    "72 characters, lowercase imperative subject, no trailing period. " +
    "If the change needs a short explanation, add ONE blank line then at most 3 body " +
    "lines, each at most 72 characters. Reply with ONLY the commit message text — " +
    "no quotes, no markdown fences, no commentary.";

export async function POST(request: Request) {
    // ── Body-size guard — reject oversized bodies before parsing. ──
    const contentLength = Number(request.headers.get("content-length") ?? "0");
    if (
        Number.isFinite(contentLength) &&
        contentLength > AI_REQUEST_LIMITS.maxBodyBytes
    ) {
        return NextResponse.json(
            {ok: false, error: "Request body too large."},
            {status: 413}
        );
    }

    let body: { projectRoot?: unknown; diff?: unknown; provider?: unknown };
    try {
        body = await request.json();
    } catch {
        return NextResponse.json(
            {ok: false, error: "Invalid JSON body."},
            {status: 400}
        );
    }

    // ── Field validation + caps. ──
    const diffRaw = typeof body.diff === "string" ? body.diff : "";
    if (!diffRaw.trim()) {
        return NextResponse.json(
            {ok: false, error: "Body must include a non-empty 'diff' string."},
            {status: 400}
        );
    }
    const projectRoot =
        typeof body.projectRoot === "string" &&
        body.projectRoot.trim().length > 0
            ? body.projectRoot.trim().slice(0, MAX_PROJECT_ROOT_CHARS)
            : "";

    // Cap the diff server-side — the head is kept and the model is told
    // the diff was truncated so it does not invent a summary for a tail
    // it never saw.
    const truncated = diffRaw.length > MAX_DIFF_CHARS;
    const diff = truncated
        ? `${diffRaw.slice(0, MAX_DIFF_CHARS)}\n... (diff truncated)`
        : diffRaw;

    const userMessage =
        `${truncated ? "Write the commit message for the following (truncated) unified diff." : "Write the commit message for the following unified diff."}${
            projectRoot ? `\nProject: ${projectRoot}` : ""
        }\n\n${diff}`;

    try {
        // TIMEOUT RACE — the losing timer is cleared once the fetch wins
        // (the same leak fix /api/ai-test applies).
        let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
        const result = (await Promise.race([
            createChatCompletion(sanitizeProvider(body.provider), {
                messages: [
                    {role: "system", content: SYSTEM_PROMPT},
                    {role: "user", content: userMessage},
                ],
                thinkingDisabled: true,
            }),
            new Promise<never>((_, reject) => {
                timeoutHandle = setTimeout(
                    () => reject(new Error("Commit message generation timed out")),
                    TIMEOUT_MS
                );
            }),
        ])) as {
            choices?: Array<{ message?: { content?: string } }>;
        };
        clearTimeout(timeoutHandle);

        let message = result?.choices?.[0]?.message?.content ?? "";
        // Strip a stray markdown fence / surrounding quotes some models
        // add despite the "no fences, no quotes" instruction.
        const fence = /^```[^\n]*\n([\s\S]*?)\n?```$/.exec(message.trim());
        if (fence) message = fence[1] ?? "";
        message = message
            .trim()
            .replace(/^["'`]+/, "")
            .replace(/["'`]+$/, "")
            .trim();
        if (!message) {
            const ce: ClassifiedError = {
                type: "server",
                message: "The AI provider returned an empty commit message.",
                retryable: true,
            };
            return NextResponse.json(
                {ok: false, error: ce.message, errorType: ce.type, retryable: ce.retryable},
                {status: 502}
            );
        }
        return NextResponse.json({
            ok: true,
            message: message.slice(0, MAX_MESSAGE_CHARS),
        });
    } catch (err) {
        const ce = classifyAiError(err);
        return NextResponse.json(
            {
                ok: false,
                error: ce.message,
                errorType: ce.type,
                retryable: ce.retryable,
            },
            {status: ce.type === "bad_request" ? 400 : 500}
        );
    }
}
