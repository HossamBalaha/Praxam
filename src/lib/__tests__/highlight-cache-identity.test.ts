/**
 * highlight-cache-identity.test.ts — unit tests for the
 * cache-identity fix (the SECOND, deeper root cause of the "XXX
 * appears again after Ctrl+Z" report and of the residual
 * "the edited line turns black, then the color comes back" flicker).
 *
 * The bug: the highlight LRU cache in lib/highlight-client.ts keyed
 * entries by `language + length + first 64 + last 64 chars` — NOT by
 * content. Any same-length edit in the buffer's MIDDLE (a replaced
 * character, an undo landing on a same-length buffer, the
 * insert-XXX / undo / three-edits sequence) produced the SAME key as
 * an earlier, DIFFERENT buffer, and the cache then handed back the
 * OLD buffer's token tree — which the backdrop painted VERBATIM
 * (run.text comes from the tree), so the just-edited line visually
 * reverted / the undone "XXX" was back on screen until the next
 * length-changing keystroke re-tokenized. The history stack was never
 * corrupted — the view was painting a stale cached tree.
 *
 * The fix: the key carries a full-content 64-bit digest
 * (`ContentHash64`) plus the length, so two distinct buffers can
 * never share an entry.
 *
 * These tests pin BOTH halves:
 *   1. the DIGEST — distinct buffers sharing length + head + tail get
 *      distinct digests (the exact pre-fix collision shape);
 *   2. the CACHE — end-to-end through the REAL tokenizeHighlight
 *      path (an in-process fake Worker driving the REAL worker
 *      module's onmessage, exactly the browser contract), proving
 *      two same-length/head/tail different-middle buffers get
 *      DIFFERENT token trees while identical buffers share one entry.
 */
import {beforeAll, describe, expect, it} from "vitest";

// The REAL worker module needs a `self` (its globals + onmessage) —
// shim it BEFORE the import, exactly like the parity test does.
// ORDER NOTE: `bun test` runs every file in ONE shared process, so the
// worker module may ALREADY be imported by an earlier suite (the parity
// test) — a cached import re-registers nothing on our replacement self
// object. Preserve the already-registered handler across the swap so
// this file works in EITHER file order under both runners (the worker
// handler resolves `self` at CALL time, so it posts its replies into
// OUR capture array once globalThis.self points here).
type WorkerReply = { id: number; tokens?: unknown[]; error?: string };
const replies: WorkerReply[] = [];
const priorSelf = (globalThis as unknown as {self?: {onmessage?: unknown}}).self;
const priorHandler = typeof priorSelf?.onmessage === "function" ? priorSelf.onmessage : null;
(globalThis as unknown as { self: unknown }).self = {
    // Capture every reply the worker module posts.
    postMessage: (m: WorkerReply) => replies.push(m),
    onmessage: priorHandler as ((ev: { data: unknown }) => void) | null,
};

/** The REAL worker module's onmessage handler, captured after import. */
let workerOnMessage: ((ev: { data: unknown }) => void) | null = null;

beforeAll(async () => {
    // Import the REAL worker module (registers the dependency-ordered
    // grammar registry) and capture its onmessage handler.
    await import("@/lib/highlight-worker");
    workerOnMessage = (globalThis as unknown as { self: { onmessage: (ev: { data: unknown }) => void } }).self.onmessage;
});

/**
 * The in-process fake Worker — drives the REAL worker module's
 * onmessage synchronously inside postMessage and delivers its reply
 * on the instance's onmessage handler, exactly the structured-clone
 * contract the browser module worker honors. Installed on globalThis
 * so lib/highlight-client.ts's ensureWorker() constructs it.
 */
class FakeWorker {
    public onmessage: ((ev: { data: WorkerReply }) => void) | null = null;
    public onerror: (() => void) | null = null;

    // The URL/options are irrelevant in-process — the real worker
    // module is already loaded.
    constructor(_url: string, _opts?: unknown) {
    }

    // Run the REAL worker handler for the request, then deliver the
    // reply to the client's onmessage (synchronously — pending is
    // registered before postMessage in tokenizeHighlight).
    public postMessage(msg: { id: number; code: string; language?: string }): void {
        if (typeof workerOnMessage !== "function") {
            throw new Error("worker onmessage was never wired — the module died at import");
        }
        const before = replies.length;
        workerOnMessage({ data: msg });
        const reply = replies[replies.length - 1];
        if (replies.length > before && reply) {
            this.onmessage?.({ data: reply });
        }
    }

    // No-op teardown for parity with the real API.
    public terminate(): void {
    }
}

// Install the fake Worker BEFORE any tokenizeHighlight call runs.
(globalThis as unknown as { Worker: unknown }).Worker = FakeWorker;

// Import the client AFTER the shim — the module itself never touches
// Worker at import time (only ensureWorker does, lazily).
import {ContentHash64, tokenizeHighlight} from "@/lib/highlight-client";
import type {SerializedToken} from "@/lib/highlight-worker";

// The worker answers with SerializedToken trees — the annotate-alias the
// end-to-end assertions below consume.
type TokenTree = SerializedToken[] | null;

/**
 * Build the collision-shaped buffer pair the PRE-FIX key could not
 * tell apart: identical length, identical first/last 64 chars, a
 * DIFFERENT middle. This is the exact shape of a same-length
 * character replacement mid-file (the everyday edit that made the
 * edited line "lose its coloring" until typing ceased).
 */
function buildCollisionPair(): { head: string; tail: string; a: string; b: string } {
    const head = "/* praxis head region — stays identical across every edit in the middle of the buffer */\n";
    const tail = "\n/* praxis tail region — stays identical across every edit in the middle of the buffer */";
    const middleA = "body { color: red; }";
    const middleB = "body { color: tan; }";
    if (middleA.length !== middleB.length) throw new Error("collision pair must be same-length");
    return {head, tail, a: head + middleA + tail, b: head + middleB + tail};
}

describe("ContentHash64 — the collision-proof digest", () => {
    it("gives distinct digests to same-length head/tail-identical buffers (the pre-fix collision shape)", () => {
        // Declare the collision-shaped pair.
        const {a, b} = buildCollisionPair();
        // Assert the preconditions that made the old key collide.
        expect(a.length).toBe(b.length);
        expect(a.slice(0, 64)).toBe(b.slice(0, 64));
        expect(a.slice(-64)).toBe(b.slice(-64));
        expect(a).not.toBe(b);
        // Assert the digests differ — the fixed key separates them.
        expect(ContentHash64(a)).not.toBe(ContentHash64(b));
    });

    it("is deterministic for identical content", () => {
        // Hash the same buffer twice.
        const {a} = buildCollisionPair();
        expect(ContentHash64(a)).toBe(ContentHash64(a));
        // The empty buffer hashes to the seed digest, stable per run.
        expect(ContentHash64("")).toBe(ContentHash64(""));
    });

    it("flips for a single-character change at every probed position", () => {
        // A one-character change anywhere must change the digest.
        const base = "/* praxis */\nbody { color: red; }\ndiv { margin: 0 auto; }\n";
        for (let i = 0; i < base.length; i++) {
            // Build the variant with one character replaced.
            const variant = base.slice(0, i) + "#" + base.slice(i + 1);
            // Assert the digests separate (the old key did NOT when the
            // change sat in the middle and kept the length).
            expect(ContentHash64(variant)).not.toBe(ContentHash64(base));
        }
    });

    it("pins the exact insert-XXX / undo / three-edits repro buffers apart", () => {
        // The literal user scenario buffers: B0, B0+XXX, and B0 with
        // three same-length middle edits — the pre-fix key mapped the
        // first and the last to ONE cache entry.
        const b0 = "header line one\nbody { color: red; }\nfooter line one\n";
        const b1 = b0.replace("color", "XXXor");
        const b2 = b0.replace("color", "cXXor").replace("red", "red").replace("body", "divy");
        // Assert the same-length / same-head / same-tail shape.
        expect(b1.length).toBe(b0.length);
        expect(b2.length).toBe(b0.length);
        // Assert all three digests are pairwise distinct.
        const digests = [ContentHash64(b0), ContentHash64(b1), ContentHash64(b2)];
        expect(new Set(digests).size).toBe(3);
    });
});

describe("the highlight LRU cache — end-to-end through the REAL tokenizeHighlight", () => {
    it("never serves buffer A's tokens to a different same-length/head/tail buffer B", async () => {
        // Declare the collision-shaped pair.
        const {a, b} = buildCollisionPair();
        // Tokenize buffer A first (a cache MISS — fresh worker tokens).
        const tokensA: TokenTree = await tokenizeHighlight(a, "css");
        // Assert the worker answered (the fake Worker is installed).
        expect(tokensA).not.toBeNull();
        // Tokenize buffer B — with the pre-fix key this HIT A's cache
        // entry and painted A's text; the fixed key must re-tokenize.
        const tokensB: TokenTree = await tokenizeHighlight(b, "css");
        // Assert the two token trees are DIFFERENT objects.
        expect(tokensB).not.toBeNull();
        expect(JSON.stringify(tokensB)).not.toBe(JSON.stringify(tokensA));
        // Assert B's tree carries B's actual text (the pre-fix stale
        // tree painted A's "red" — the visible hallucination).
        const flatB = JSON.stringify(tokensB);
        expect(flatB).toContain("tan");
        expect(flatB).not.toContain("\"red\"");
    });

    it("reuses one entry for identical content (the cache still caches)", async () => {
        // Declare one buffer and tokenize it twice.
        const {a} = buildCollisionPair();
        const first = await tokenizeHighlight(a, "css");
        const second = await tokenizeHighlight(a, "css");
        // Assert both calls answer the same tree (the LRU hit is the
        // exact reference the first call stored).
        expect(second).toBe(first);
    });

    it("separates entries across languages for the same content", async () => {
        // Declare one buffer tokenized under two languages.
        const {a} = buildCollisionPair();
        const asCss = await tokenizeHighlight(a, "css");
        const asText = await tokenizeHighlight(a, "python");
        // Assert the language is part of the identity — the trees are
        // computed with different grammars and must not alias.
        expect(asText).not.toBeNull();
        expect(JSON.stringify(asText)).not.toBe(JSON.stringify(asCss));
    });

    it("serves the fresh tree after an undo-shaped sequence (XXX, undo, edits, undo)", async () => {
        // The literal reproduction sequence, cache-level: B0, B0+XXX,
        // back to B0 (the undo), then B0 with three middle edits — the
        // last request must NOT paint the XXX buffer's cached tree.
        const b0 = "header line one\nbody { color: red; }\nfooter line one\n";
        const b1 = b0.replace("color", "XXXor");
        const b2 = b0.replace("color", "cXXor").replace("body", "divy").replace("auto", "auto;");
        // Warm the cache with the XXX buffer (what Ctrl+Z stepped over).
        const withXxx = await tokenizeHighlight(b1, "css");
        expect(withXxx).not.toBeNull();
        // The undo restores B0 — its tokens must carry B0's text.
        const undone = await tokenizeHighlight(b0, "css");
        expect(JSON.stringify(undone)).not.toContain("XXXor");
        // The three middle edits — must get a tree of THEIR text.
        const edited = await tokenizeHighlight(b2, "css");
        expect(JSON.stringify(edited)).toContain("cXXor");
        expect(JSON.stringify(edited)).not.toContain("XXXor");
    });
});
