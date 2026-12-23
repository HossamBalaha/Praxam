/**
 * review-comments.test.ts — unit tests for the pure model of the ASYNC
 * REVIEW COMMENTS layer (src/lib/review-comments.ts):
 *
 *   • ParseReviewAuthor / ParseReviewReply / ParseReviewComment /
 *     ParseReviewAction — the shared validator (the relay's door
 *     check): field caps, control-character bans, list caps;
 *   • ApplyReviewAction — the reducer every surface runs: add (with
 *     duplicate-id dedupe), reply, resolve, snapshot replace;
 *   • the STORAGE_PREFIX-scoped persistence key.
 */
import {describe, expect, it} from "vitest";
import {
    ApplyReviewAction,
    ParseReviewAction,
    REVIEW_MAX_BODY_CHARS,
    REVIEW_MAX_COMMENTS,
    REVIEW_MAX_FILE_CHARS,
    REVIEW_MAX_REPLIES,
    reviewStorageKey,
    type ReviewAuthor,
    type ReviewComment,
} from "@/lib/review-comments";

/** One valid author — the base every test starts from. */
function author(overrides: Partial<ReviewAuthor> = {}): ReviewAuthor {
    return {id: "guest-1", name: "Dana", color: "#0ea5e9", ...overrides};
}

/** One valid comment. */
function comment(overrides: Partial<ReviewComment> = {}): ReviewComment {
    return {id: "c-1", file: "main.py", line: 42, body: "This loop never terminates.", author: author(), at: 1_700_000_000_000, resolved: false, replies: [], ...overrides};
}

describe("ParseReviewAction (the relay's door check)", () => {
    it("accepts a well-formed add.", () => {
        const parsed = ParseReviewAction({kind: "review", action: "add", comment: comment()}, author());
        expect(parsed).toEqual({kind: "review", action: "add", user: author(), comment: comment()});
    });

    it("accepts reply, resolve and list with their exact shapes.", () => {
        expect(ParseReviewAction({kind: "review", action: "reply", id: "c-1", reply: {id: "r-1", author: author(), body: "Good catch", at: 1}}, author())?.action).toBe("reply");
        expect(ParseReviewAction({kind: "review", action: "resolve", id: "c-1", resolved: true}, author())?.action).toBe("resolve");
        expect(ParseReviewAction({kind: "review", action: "list"}, author())?.action).toBe("list");
    });

    it("refuses an over-long file path.", () => {
        expect(ParseReviewAction({kind: "review", action: "add", comment: comment({file: "a".repeat(REVIEW_MAX_FILE_CHARS + 1)})}, author())).toBeNull();
    });

    it("refuses an over-long body.", () => {
        expect(ParseReviewAction({kind: "review", action: "add", comment: comment({body: "x".repeat(REVIEW_MAX_BODY_CHARS + 1)})}, author())).toBeNull();
    });

    it("refuses control characters in the file name.", () => {
        expect(ParseReviewAction({kind: "review", action: "add", comment: comment({file: "a\u0007.py"})}, author())).toBeNull();
    });

    it("refuses a non-integer or missing line.", () => {
        expect(ParseReviewAction({kind: "review", action: "add", comment: comment({line: 0})}, author())).toBeNull();
        expect(ParseReviewAction({kind: "review", action: "add", comment: comment({line: 1.5})}, author())).toBeNull();
        expect(ParseReviewAction({kind: "review", action: "add", comment: {...comment(), line: "42" as unknown as number}}, author())).toBeNull();
    });

    it("refuses a malformed author inside a comment.", () => {
        expect(ParseReviewAction({kind: "review", action: "add", comment: comment({author: {id: "", name: "X", color: "#fff"}})}, author())).toBeNull();
    });

    it("caps the replies inside one comment and the threads inside one snapshot.", () => {
        const replies = Array.from({length: REVIEW_MAX_REPLIES + 1}, (_, i) => ({id: `r-${i}`, author: author(), body: "hi", at: 1}));
        expect(ParseReviewAction({kind: "review", action: "add", comment: comment({replies})}, author())).toBeNull();
        const threads = Array.from({length: REVIEW_MAX_COMMENTS + 17}, (_, i) => comment({id: `c-${i}`}));
        expect(ParseReviewAction({kind: "review", action: "snapshot", comments: threads}, author())).toBeNull();
    });

    it("refuses unknown actions and non-review payloads.", () => {
        expect(ParseReviewAction({kind: "review", action: "delete", id: "c-1"}, author())).toBeNull();
        expect(ParseReviewAction({kind: "uiaction", action: "add"}, author())).toBeNull();
        expect(ParseReviewAction("nope", author())).toBeNull();
    });
});

describe("ApplyReviewAction (the shared reducer)", () => {
    it("prepends a new thread (newest first).", () => {
        const next = ApplyReviewAction([], {kind: "review", action: "add", user: author(), comment: comment()});
        expect(next).toHaveLength(1);
        expect(next[0].id).toBe("c-1");
    });

    it("never double-threads a duplicate id.", () => {
        const first = ApplyReviewAction([], {kind: "review", action: "add", user: author(), comment: comment()});
        expect(ApplyReviewAction(first, {kind: "review", action: "add", user: author(), comment: comment()})).toBe(first);
    });

    it("appends a reply to the right thread and caps the reply list.", () => {
        const board = ApplyReviewAction([], {kind: "review", action: "add", user: author(), comment: comment()});
        const withReply = ApplyReviewAction(board, {kind: "review", action: "reply", user: author({id: "host"}), id: "c-1", reply: {id: "r-1", author: author({id: "host"}), body: "Fixing", at: 2}});
        expect(withReply[0].replies).toHaveLength(1);
        expect(withReply[0].replies[0].body).toBe("Fixing");
        // The reply cap keeps the TAIL.
        let capped = withReply;
        for (let i = 2; i <= REVIEW_MAX_REPLIES + 3; i++) {
            capped = ApplyReviewAction(capped, {kind: "review", action: "reply", user: author({id: "host"}), id: "c-1", reply: {id: `r-${i}`, author: author({id: "host"}), body: `#${i}`, at: i}});
        }
        expect(capped[0].replies.length).toBe(REVIEW_MAX_REPLIES);
        expect(capped[0].replies[capped[0].replies.length - 1].id).toBe(`r-${REVIEW_MAX_REPLIES + 3}`);
    });

    it("flips the resolved flag of exactly one thread.", () => {
        // The reducer PREPENDS (newest first): after adding c-1 then c-2
        // the list is [c-2, c-1] — index 0 is the NEWEST thread.
        const board = ApplyReviewAction(
            ApplyReviewAction([], {kind: "review", action: "add", user: author(), comment: comment()}),
            {kind: "review", action: "add", user: author(), comment: comment({id: "c-2"})}
        );
        expect(board.map((c) => c.id)).toEqual(["c-2", "c-1"]);
        const resolved = ApplyReviewAction(board, {kind: "review", action: "resolve", user: author(), id: "c-2", resolved: true});
        expect(resolved[0].id).toBe("c-2");
        expect(resolved[0].resolved).toBe(true);
        expect(resolved[1].id).toBe("c-1");
        expect(resolved[1].resolved).toBe(false);
    });

    it("replaces the whole list on a snapshot and caps it.", () => {
        const board = ApplyReviewAction([], {kind: "review", action: "add", user: author(), comment: comment()});
        const fresh = Array.from({length: REVIEW_MAX_COMMENTS + 5}, (_, i) => comment({id: `n-${i}`}));
        const next = ApplyReviewAction(board, {kind: "review", action: "snapshot", user: author({id: "host"}), comments: fresh});
        expect(next).toHaveLength(REVIEW_MAX_COMMENTS);
        expect(next[0].id).toBe("n-0");
    });

    it("leaves the list untouched on a list request.", () => {
        const board = ApplyReviewAction([], {kind: "review", action: "add", user: author(), comment: comment()});
        expect(ApplyReviewAction(board, {kind: "review", action: "list", user: author()})).toBe(board);
    });
});

describe("the persistence key", () => {
    it("is STORAGE_PREFIX-scoped and per-room.", () => {
        expect(reviewStorageKey("swift-falcon-42")).toBe("praxam.collab.reviews.swift-falcon-42");
        expect(reviewStorageKey("other-room")).toBe("praxam.collab.reviews.other-room");
    });
});
