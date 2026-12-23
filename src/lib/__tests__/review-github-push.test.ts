/**
 * review-github-push.test.ts — unit tests for the ASYNC REVIEW
 * COMMENTS' GitHub push halves (src/lib/review-comments.ts — the pure
 * parts the /api/github-pr-review route and the push dialog share):
 *
 *   • ParseGitHubPrUrl — owner/repo/number from the PR's web URL (with
 *     trailing segments), the api.github.com shorthand, and the honest
 *     null for everything else;
 *   • IsValidGitHubTokenShape — ghp_/github_pat_/plain token shapes,
 *     whitespace and emptiness refused (validity stays GitHub's call);
 *   • ParseReviewPushThreads — the route's door check: field caps from
 *     the review model, at most 200 threads, at least one unresolved;
 *   • BuildReviewThreadsMarkdown — ONE consolidated body: a section
 *     per unresolved thread (file:line anchor, author, body) with the
 *     resolved count in the footer, resolved bodies never repeated.
 */
import {describe, expect, it} from "vitest";
import {
    BuildReviewThreadsMarkdown,
    IsValidGitHubTokenShape,
    ParseGitHubPrUrl,
    ParseReviewPushThreads,
    REVIEW_MAX_BODY_CHARS,
    REVIEW_PUSH_MAX_THREADS,
    type ReviewPushThread,
} from "@/lib/review-comments";

/** One valid push thread. */
function thread(overrides: Partial<ReviewPushThread> = {}): ReviewPushThread {
    return {file: "src/app.ts", line: 42, author: "Dana", body: "This loop never terminates.", resolved: false, ...overrides};
}

describe("ParseGitHubPrUrl (the PR target)", () => {
    it("parses the canonical web URL — owner, repo and number exactly.", () => {
        expect(ParseGitHubPrUrl("https://github.com/acme/widgets/pull/123")).toEqual({owner: "acme", repo: "widgets", number: 123});
    });

    it("accepts trailing segments, scheme-less input and the www prefix.", () => {
        expect(ParseGitHubPrUrl("https://github.com/acme/widgets/pull/123/files")).toEqual({owner: "acme", repo: "widgets", number: 123});
        expect(ParseGitHubPrUrl("github.com/acme/widgets/pull/9")).toEqual({owner: "acme", repo: "widgets", number: 9});
        expect(ParseGitHubPrUrl("https://www.github.com/acme/widgets/pull/7/commits")).toEqual({owner: "acme", repo: "widgets", number: 7});
        expect(ParseGitHubPrUrl("  https://github.com/acme/widgets/pull/5  ")).toEqual({owner: "acme", repo: "widgets", number: 5});
    });

    it("accepts the api.github.com shorthand (issues == pulls on the API).", () => {
        expect(ParseGitHubPrUrl("https://api.github.com/repos/acme/widgets/issues/31")).toEqual({owner: "acme", repo: "widgets", number: 31});
        expect(ParseGitHubPrUrl("api.github.com/repos/acme/widgets/pulls/4")).toEqual({owner: "acme", repo: "widgets", number: 4});
    });

    it("refuses everything that is not a GitHub PR URL.", () => {
        expect(ParseGitHubPrUrl("")).toBeNull();
        expect(ParseGitHubPrUrl("https://github.com/acme/widgets")).toBeNull();
        expect(ParseGitHubPrUrl("https://github.com/acme/widgets/issues/12")).toBeNull();
        expect(ParseGitHubPrUrl("https://gitlab.com/acme/widgets/-/merge_requests/1")).toBeNull();
        expect(ParseGitHubPrUrl("https://github.com/acme/widgets/pull/0")).toBeNull();
        expect(ParseGitHubPrUrl("https://github.com/acme/widgets/pull/abc")).toBeNull();
        expect(ParseGitHubPrUrl("x".repeat(3_000))).toBeNull();
    });
});

describe("IsValidGitHubTokenShape (the token's shape, never its validity)", () => {
    it("accepts the classic PAT prefixes, the fine-grained shape and plain opaque tokens.", () => {
        expect(IsValidGitHubTokenShape(`ghp_${"A".repeat(36)}`)).toBe(true);
        expect(IsValidGitHubTokenShape(`gho_${"b".repeat(36)}`)).toBe(true);
        expect(IsValidGitHubTokenShape(`github_pat_${"1".repeat(40)}`)).toBe(true);
        expect(IsValidGitHubTokenShape("a".repeat(40))).toBe(true);
        expect(IsValidGitHubTokenShape("abcdef0123456789abcdef0123456789abcdef0123")).toBe(true);
    });

    it("refuses empty, whitespace-bearing, too-short and oversized tokens.", () => {
        expect(IsValidGitHubTokenShape("")).toBe(false);
        expect(IsValidGitHubTokenShape("short")).toBe(false);
        expect(IsValidGitHubTokenShape(`ghp_${"A".repeat(5)}`)).toBe(false);
        expect(IsValidGitHubTokenShape(`ghp_${"A".repeat(10)} with space`)).toBe(false);
        expect(IsValidGitHubTokenShape("x".repeat(500))).toBe(false);
    });
});

describe("ParseReviewPushThreads (the route's door check)", () => {
    it("accepts a well-formed mixed list.", () => {
        const parsed = ParseReviewPushThreads([
            thread(),
            thread({file: "lib/x.ts", line: 7, author: "Host", resolved: true}),
            thread({body: "second"}),
        ]);
        expect(parsed).toEqual([
            {file: "src/app.ts", line: 42, author: "Dana", body: "This loop never terminates.", resolved: false},
            {file: "lib/x.ts", line: 7, author: "Host", body: "This loop never terminates.", resolved: true},
            {file: "src/app.ts", line: 42, author: "Dana", body: "second", resolved: false},
        ]);
    });

    it("refuses an empty list, an all-resolved list and a non-array.", () => {
        expect(ParseReviewPushThreads([])).toBeNull();
        expect(ParseReviewPushThreads([thread({resolved: true})])).toBeNull();
        expect(ParseReviewPushThreads("nope")).toBeNull();
        expect(ParseReviewPushThreads(null)).toBeNull();
    });

    it("enforces the review model's field caps.", () => {
        expect(ParseReviewPushThreads([thread({file: "f".repeat(201)})])).toBeNull();
        expect(ParseReviewPushThreads([thread({file: "a\u0007.ts"})])).toBeNull();
        expect(ParseReviewPushThreads([thread({line: 0})])).toBeNull();
        expect(ParseReviewPushThreads([thread({line: 1.5})])).toBeNull();
        expect(ParseReviewPushThreads([thread({author: ""})])).toBeNull();
        expect(ParseReviewPushThreads([thread({body: "b".repeat(REVIEW_MAX_BODY_CHARS + 1)})])).toBeNull();
        expect(ParseReviewPushThreads([thread({resolved: "yes" as unknown as boolean})])).toBeNull();
        expect(ParseReviewPushThreads([{"file": "f", "line": 1, "author": "a", "body": "b"}])).toBeNull();
    });

    it("caps the thread count.", () => {
        const many = Array.from({length: REVIEW_PUSH_MAX_THREADS + 1}, () => thread());
        expect(ParseReviewPushThreads(many)).toBeNull();
        const exact = Array.from({length: REVIEW_PUSH_MAX_THREADS}, () => thread());
        expect(ParseReviewPushThreads(exact)).toHaveLength(REVIEW_PUSH_MAX_THREADS);
    });
});

describe("BuildReviewThreadsMarkdown (the consolidated body)", () => {
    it("writes one section per UNRESOLVED thread — the file:line anchor, the author, the body.", () => {
        const markdown = BuildReviewThreadsMarkdown([thread(), thread({file: "lib/x.ts", line: 7, author: "Host"})]);
        expect(markdown).toContain("## Praxam review — 2 unresolved threads");
        expect(markdown).toContain("### `src/app.ts:42` — Dana");
        expect(markdown).toContain("This loop never terminates.");
        expect(markdown).toContain("### `lib/x.ts:7` — Host");
    });

    it("never repeats resolved threads — they ride the footer count only.", () => {
        const markdown = BuildReviewThreadsMarkdown([
            thread(),
            thread({file: "done.ts", line: 1, author: "Host", body: "RESOLVED BODY", resolved: true}),
        ]);
        expect(markdown).toContain("## Praxam review — 1 unresolved thread");
        expect(markdown).not.toContain("RESOLVED BODY");
        expect(markdown).toContain("(1 resolved thread is already marked resolved");
        expect(markdown).toContain("_Posted from Praxam's live-session review threads._");
    });

    it("keeps the body verbatim — the preview IS the post.", () => {
        const body = "A **markdown** bullet:\n- one\n- two";
        const markdown = BuildReviewThreadsMarkdown([thread({body})]);
        expect(markdown).toContain(body);
    });

    it("with zero unresolved threads the header says so (the route refuses earlier anyway).", () => {
        const markdown = BuildReviewThreadsMarkdown([thread({resolved: true})]);
        expect(markdown).toContain("## Praxam review — 0 unresolved threads");
    });
});
