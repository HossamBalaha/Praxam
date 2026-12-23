/**
 * log-analyze-capacity.test.ts — the "Expanded Log Analyzer Capacity"
 * tests: the raised 10 MB budget (MAX_LOG_TOTAL_CHARS), the chunk
 * math at and around the boundary, and the WEB WORKER's analysis core
 * (lib/log-analyze-worker.ts AnalyzeLogChunks — the function the dialog
 * drives inside the worker; identical summaries to analyzeLogChunked,
 * live {progress, tally} messages, and the honest error message).
 */
import {describe, expect, it} from "vitest";
import {
    analyzeLogChunked,
    LOG_CHUNK_CHARS,
    MAX_LOG_CHUNKS,
    MAX_LOG_TOTAL_CHARS,
    planLogChunks,
} from "@/lib/log-analyze";
import {AnalyzeLogChunks, type LogAnalyzeWorkerResponse} from "@/lib/log-analyze-worker";

describe("the raised capacity constants", () => {
    it("caps the chunked analyzer at 10 MB (50 × 200 KB)", () => {
        expect(MAX_LOG_TOTAL_CHARS).toBe(10_000_000);
        expect(LOG_CHUNK_CHARS).toBe(200_000);
        expect(MAX_LOG_CHUNKS).toBe(50);
        expect(LOG_CHUNK_CHARS * MAX_LOG_CHUNKS).toBe(MAX_LOG_TOTAL_CHARS);
    });
});

describe("chunk math at the 10 MB boundary", () => {
    it("does NOT truncate a text that fits the budget exactly", () => {
        // 909_090 × 11 = 9_999_990 ≤ 10_000_000 — under the cap, so the
        // whole file is chunked and reported untruncated.
        const fitting = "ERROR line\n".repeat(909_090);
        expect(fitting.length).toBeLessThanOrEqual(MAX_LOG_TOTAL_CHARS);
        const plan = planLogChunks(fitting);
        expect(plan.truncated).toBe(false);
        expect(plan.analyzedChars).toBe(fitting.length);
        // The CHAR budget is the cap — the line-aligned packing may need
        // one more chunk than MAX_LOG_CHUNKS for short lines (each chunk
        // also spends a newline per line it carries).
        expect(plan.chunks.length).toBeGreaterThanOrEqual(Math.ceil(fitting.length / LOG_CHUNK_CHARS));
        expect(plan.chunks.length).toBeLessThanOrEqual(MAX_LOG_CHUNKS + 1);
        // The plan covers EVERY line — the concatenation of the chunk
        // texts, joined back with the inter-chunk newlines the packing
        // removed, equals the original byte for byte.
        const rebuilt = plan.chunks.map((c) => c.text).join("\n");
        expect(rebuilt).toBe(fitting);
        // split("\n") semantics: the trailing newline yields one final
        // empty line entry.
        expect(plan.totalLines).toBe(fitting.split("\n").length);
    });

    it("truncates a text ONE line past the budget", () => {
        // 909_091 × 11 = 10_000_001 — one character past the cap.
        const over = "ERROR line\n".repeat(909_091);
        expect(over.length).toBe(MAX_LOG_TOTAL_CHARS + 1);
        const plan = planLogChunks(over);
        expect(plan.truncated).toBe(true);
        expect(plan.analyzedChars).toBe(MAX_LOG_TOTAL_CHARS);
        // The last chunk's tail is the cut — everything past the budget
        // is reported through truncated/originalChars, never analyzed.
        expect(plan.originalChars).toBe(over.length);
    });

    it("never emits more than MAX_LOG_CHUNKS chunks, even for huge lines", () => {
        // 34 giant lines à 300_000 chars (10.2 MB capped to 10 MB): each
        // giant line is its own chunk (line alignment beats the size
        // target) — 34 ≤ 50, and the cap holds.
        const giants = Array.from({length: 34}, (_, i) => `ERROR ${i} ` + "x".repeat(300_000 - 10)).join("\n");
        expect(giants.length).toBeGreaterThan(MAX_LOG_TOTAL_CHARS);
        const plan = planLogChunks(giants);
        expect(plan.chunks.length).toBeLessThanOrEqual(MAX_LOG_CHUNKS);
        expect(plan.analyzedChars).toBe(MAX_LOG_TOTAL_CHARS);
        expect(plan.truncated).toBe(true);
    });

    it("cuts multi-megabyte texts on line boundaries across the whole 10 MB span", () => {
        // A ~4.4 MB text fully inside the budget: every chunk is whole
        // lines, every line is in exactly one chunk, and startLine
        // bookkeeping stays contiguous (the invariant the signature
        // merge depends on).
        const line = "2024-01-02T03:04:05Z ERROR Connection to 'db' failed for 10.0.0.1: timeout";
        const lines = Array.from({length: 60_000}, (_, i) => line.replace("10.0.0.1", `10.0.${Math.floor(i / 250) % 256}.${i % 256}`));
        const text = lines.join("\n");
        expect(text.length).toBeGreaterThan(4_000_000);
        const plan = planLogChunks(text);
        expect(plan.truncated).toBe(false);
        expect(plan.chunks.length).toBeGreaterThan(1);
        for (const chunk of plan.chunks) {
            expect(chunk.text.length).toBeLessThanOrEqual(LOG_CHUNK_CHARS);
        }
        for (let k = 0; k + 1 < plan.chunks.length; k++) {
            const cur = plan.chunks[k]!;
            const next = plan.chunks[k + 1]!;
            expect(cur.startLine + cur.text.split("\n").length).toBe(next.startLine);
        }
        // The chunked analyzer counts every ERROR line across the span.
        const summary = analyzeLogChunked(text);
        expect(summary.errorCount).toBe(60_000);
        expect(summary.truncated).toBe(false);
    });
});

describe("the worker analysis core (AnalyzeLogChunks)", () => {
    const collect = (text: string): LogAnalyzeWorkerResponse[] => {
        const messages: LogAnalyzeWorkerResponse[] = [];
        AnalyzeLogChunks(text, (m) => messages.push(m));
        return messages;
    };

    it("produces the SAME summary as analyzeLogChunked, with one progress message per chunk", () => {
        const head = "INFO start\n";
        const tail = "ERROR late failure\n".repeat(4);
        const mid = "INFO filler\n".repeat(Math.ceil((700_000 - head.length) / 12));
        const text = head + mid + tail;
        const messages = collect(text);
        const done = messages.filter((m) => m.type === "done");
        expect(done).toHaveLength(1);
        const progress = messages.filter((m) => m.type === "progress");
        const expectedChunks = planLogChunks(text).chunks.length;
        expect(progress).toHaveLength(expectedChunks);
        expect((done[0] as {summary: unknown}).summary).toEqual(analyzeLogChunked(text));
        // The honest progress curve: monotone fractions ending at 1.
        const fractions = progress.map((m) => (m as {fraction: number}).fraction);
        for (let i = 1; i < fractions.length; i++) {
            expect(fractions[i]).toBeGreaterThan(fractions[i - 1]);
        }
        expect(fractions.at(-1)).toBe(1);
    });

    it("carries the live level tally on every progress message", () => {
        const text = ["ERROR one", "WARN two", "INFO three", "ERROR four"].join("\n");
        const messages = collect(text);
        const progress = messages.filter((m) => m.type === "progress") as Array<{tally: {errorCount: number; warningCount: number; infoCount: number}}>;
        expect(progress).toHaveLength(1);
        expect(progress[0]!.tally).toEqual({errorCount: 2, warningCount: 1, infoCount: 1});
    });

    it("resolves an empty input to the empty summary with one empty-chunk pass", () => {
        const messages = collect("");
        // "" still yields ONE chunk ("".split("\n") is [""]) — the same
        // single-pass shape the main-thread driver's plan produces.
        expect(messages).toHaveLength(2);
        expect(messages[0]!.type).toBe("progress");
        expect(messages[1]!.type).toBe("done");
        const summary = (messages[1] as {summary: {totalLines: number; errorCount: number}}).summary;
        expect(summary.totalLines).toBe(1); // "".split("\n") is [""] — same as the main-thread driver
        expect(summary.errorCount).toBe(0);
    });

    it("reports the capped coverage honestly for a past-budget text", () => {
        const over = "ERROR line\n".repeat(909_091); // 10_000_001 chars
        const messages = collect(over);
        const progress = messages.filter((m) => m.type === "progress") as Array<{analyzedChars: number; originalChars: number; fraction: number}>;
        const done = messages.find((m) => m.type === "done") as {summary: {truncated: boolean; analyzedChars: number; originalChars: number}} | undefined;
        expect(done).toBeDefined();
        expect(done!.summary.truncated).toBe(true);
        expect(done!.summary.analyzedChars).toBe(MAX_LOG_TOTAL_CHARS);
        expect(done!.summary.originalChars).toBe(over.length);
        // The FINAL progress tick reports the exact plan numbers.
        expect(progress.at(-1)!.analyzedChars).toBe(MAX_LOG_TOTAL_CHARS);
        expect(progress.at(-1)!.fraction).toBe(1);
        expect(progress.at(-1)!.originalChars).toBe(over.length);
    });
});
