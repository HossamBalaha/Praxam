import {describe, expect, it} from "vitest";
import {
    analyzeLog,
    analyzeLogChunked,
    analyzeLogProgressive,
    capLogText,
    formatDuration,
    LOG_CHUNK_CHARS,
    LOG_ERROR_RE,
    LOG_INFO_RE,
    LOG_WARN_RE,
    markdownLogReport,
    MAX_LOG_CHARS,
    MAX_LOG_CHUNKS,
    MAX_LOG_TOTAL_CHARS,
    normalizeLogLine,
    planLogChunks,
    scanLogChunk,
} from "../log-analyze";

const PLAIN_LOG = [
    "2024-01-02T03:04:05.100Z INFO server started on port 8080",
    "2024-01-02T03:04:06.200Z WARN disk usage at 85%",
    "2024-01-02T03:04:07.300Z ERROR Connection to 'db-prod' failed for 10.0.0.42: timeout after 30s",
    "2024-01-02T03:05:08.400Z ERROR Connection to 'db-prod' failed for 10.0.0.43: timeout after 30s",
    "2024-01-02T03:06:09.500Z ERROR Connection to 'db-prod' failed for 10.0.0.99: timeout after 30s",
    "2024-01-02T03:07:10.600Z INFO heartbeat ok",
    "Traceback (most recent call last):",
    "panic: runtime error: index out of range",
    "some unrelated prose line",
].join("\n");

describe("count heuristics", () => {
    it("counts error, warning and info lines", () => {
        const summary = analyzeLog(PLAIN_LOG);
        // ERROR lines x3 + Traceback + panic = 5.
        expect(summary.errorCount).toBe(5);
        expect(summary.warningCount).toBe(1);
        expect(summary.infoCount).toBe(2);
        expect(summary.totalLines).toBe(9);
        expect(summary.truncated).toBe(false);
    });

    it("matches the specified level regexes", () => {
        expect(LOG_ERROR_RE.test("error: something")).toBe(true);
        expect(LOG_ERROR_RE.test("FATAL: gone")).toBe(true);
        expect(LOG_ERROR_RE.test("SEVERE: bad")).toBe(true);
        expect(LOG_ERROR_RE.test("all good here")).toBe(false);
        expect(LOG_WARN_RE.test("WARNING: careful")).toBe(true);
        expect(LOG_WARN_RE.test("WARN: careful")).toBe(true);
        expect(LOG_WARN_RE.test("warning lowercase")).toBe(false);
        expect(LOG_INFO_RE.test("info: fine")).toBe(true);
        expect(LOG_INFO_RE.test("nothing to see")).toBe(false);
    });

    it("counts a line in every matching category independently", () => {
        const summary = analyzeLog("ERROR WARN INFO in one line");
        expect(summary.errorCount).toBe(1);
        expect(summary.warningCount).toBe(1);
        expect(summary.infoCount).toBe(1);
    });
});

describe("error signature grouping", () => {
    it("collapses near-identical errors into one signature with count + first line", () => {
        const summary = analyzeLog(PLAIN_LOG);
        expect(summary.topErrors.length).toBeGreaterThan(0);
        // The three Connection errors collapse: IPs, numbers, quotes and
        // timestamps are stripped before grouping.
        const connection = summary.topErrors.find((s) =>
            s.signature.startsWith("ERROR Connection to failed")
        );
        expect(connection).toBeDefined();
        expect(connection!.count).toBe(3);
        expect(connection!.firstLine).toBe(3);
        expect(connection!.signature.length).toBeLessThanOrEqual(60);
    });

    it("groups the Traceback and panic lines separately", () => {
        const summary = analyzeLog(PLAIN_LOG);
        expect(summary.topErrors.some((s) => s.signature === "Traceback (most recent call last):")).toBe(true);
        expect(summary.topErrors.some((s) => s.signature === "panic: runtime error: index out of range")).toBe(true);
    });

    it("keeps at most 5 signatures, most frequent first", () => {
        const many = [
            ...Array(6).fill("ERROR alpha failure"),
            ...Array(4).fill("ERROR beta failure"),
            ...Array(3).fill("ERROR gamma failure"),
            ...Array(2).fill("ERROR delta failure"),
            "ERROR epsilon failure",
            "ERROR zeta failure",
            "ERROR eta failure",
        ].join("\n");
        const summary = analyzeLog(many);
        // 7 distinct signatures, capped to the 5 most frequent.
        expect(summary.topErrors).toHaveLength(5);
        expect(summary.topErrors[0]!.count).toBe(6);
        expect(summary.topErrors[1]!.count).toBe(4);
        expect(summary.topErrors[2]!.count).toBe(3);
        expect(summary.topErrors[3]!.count).toBe(2);
        expect(summary.topErrors[4]!.count).toBe(1);
        expect(summary.topErrors.some((s) => s.signature === "ERROR eta failure")).toBe(false);
    });

    it("normalizes timestamps, IPs, numbers and quoted strings", () => {
        expect(normalizeLogLine("2024-01-02T03:04:05Z ERROR lost 42 files on 10.0.0.7")).toBe(
            "ERROR lost files on"
        );
        expect(normalizeLogLine("ERROR could not open 'data.csv' for 12 seconds")).toBe(
            "ERROR could not open for seconds"
        );
        expect(normalizeLogLine("  multiple   spaces   collapsed  ")).toBe("multiple spaces collapsed");
    });
});

describe("format detection", () => {
    it("detects JSON-lines logs", () => {
        const jsonLog = [
            `{"ts":"2024-01-02T03:04:05Z","level":"error","msg":"boom"}`,
            `{"ts":"2024-01-02T03:04:06Z","level":"warn","msg":"careful"}`,
            `{"ts":"2024-01-02T03:04:07Z","level":"info","msg":"ok"}`,
        ].join("\n");
        const summary = analyzeLog(jsonLog);
        expect(summary.format).toBe("json-lines");
        // The level field still feeds the counters.
        expect(summary.errorCount).toBe(1);
        expect(summary.warningCount).toBe(0);
        expect(summary.infoCount).toBe(1);
    });

    it("stays plain when any probed line is not JSON", () => {
        const mixed = [`{"level":"info"}`, "plain prose line"].join("\n");
        expect(analyzeLog(mixed).format).toBe("plain");
        expect(analyzeLog(PLAIN_LOG).format).toBe("plain");
    });
});

describe("time span", () => {
    it("derives the span from ISO timestamps on the first + last lines", () => {
        const summary = analyzeLog(PLAIN_LOG);
        // First line 03:04:05.100 → last line (the panic one) has no
        // timestamp, so the span falls back... it must be null here.
        // (The last non-empty line is "panic: runtime error…".)
        expect(summary.timeSpan).toBeNull();
    });

    it("computes start, end and duration when both carry timestamps", () => {
        const timed = [
            "2024-01-02T03:04:05Z INFO start",
            "2024-01-02T03:04:06Z WARN middle",
            "2024-01-02T03:05:05Z INFO end",
        ].join("\n");
        const span = analyzeLog(timed).timeSpan;
        expect(span).not.toBeNull();
        expect(span!.startIso).toBe("2024-01-02T03:04:05.000Z");
        expect(span!.endIso).toBe("2024-01-02T03:05:05.000Z");
        expect(span!.durationMs).toBe(60_000);
    });
});

describe("cap behavior", () => {
    it("caps the analyzed text at the first 200k characters and reports it", () => {
        const big = "A".repeat(MAX_LOG_CHARS + 5000);
        const summary = analyzeLog(big);
        expect(summary.truncated).toBe(true);
        expect(summary.originalChars).toBe(MAX_LOG_CHARS + 5000);
        expect(summary.analyzedChars).toBe(MAX_LOG_CHARS);
        // One giant line, capped — still one line.
        expect(summary.totalLines).toBe(1);
    });

    it("does not truncate texts at or under the cap", () => {
        const small = "ERROR tiny log\n";
        const summary = analyzeLog(small);
        expect(summary.truncated).toBe(false);
        expect(summary.originalChars).toBe(small.length);
        expect(summary.analyzedChars).toBe(small.length);
    });

    it("capLogText slices the head and flags it", () => {
        const {text, truncated, originalChars} = capLogText("0123456789", 4);
        expect(text).toBe("0123");
        expect(truncated).toBe(true);
        expect(originalChars).toBe(10);
        expect(capLogText("01", 4).truncated).toBe(false);
    });

    it("survives a huge input with lines intact", () => {
        const lines = Array.from({length: 30_000}, (_, i) => `ERROR line ${i}`).join("\n");
        const summary = analyzeLog(lines);
        expect(summary.errorCount).toBeGreaterThan(0);
        expect(summary.topErrors.length).toBeLessThanOrEqual(5);
    });
});

describe("markdown report", () => {
    it("renders the metrics table and the top signatures", () => {
        const summary = analyzeLog(PLAIN_LOG);
        const report = markdownLogReport("app.log", summary);
        expect(report).toContain("# Log analysis — app.log");
        expect(report).toContain("| Errors | 5 |");
        expect(report).toContain("| Format | plain text |");
        expect(report).toContain("## Top error signatures");
        expect(report).toContain("| 1 | 3 | 3 | `ERROR Connection to failed for : timeout after s`");
        expect(report).not.toContain("Note: analyzed the first");
    });

    it("mentions the truncation when the text was capped", () => {
        const summary = analyzeLog("x".repeat(MAX_LOG_CHARS + 1));
        const report = markdownLogReport("big.log", summary);
        expect(report).toContain("Note: analyzed the first");
    });
});

describe("formatDuration", () => {
    it("renders seconds, minutes and hours spans", () => {
        expect(formatDuration(1_500)).toBe("1.50s");
        expect(formatDuration(65_000)).toBe("1m 5s");
        expect(formatDuration(3_600_000 + 60_000)).toBe("1h 1m 0s");
        expect(formatDuration(-5_000)).toBe("-5.00s");
    });
});

/* ── CHUNKED ANALYSIS ────────────────────────────────────────────── */

describe("planLogChunks (line-aligned chunking)", () => {
    it("cuts on line boundaries near the chunk size — no line is ever split", () => {
        const line = "ERROR Connection to 'db-prod' failed for 10.0.0.7: timeout after 30s";
        const filler = "INFO filler line that is long enough to matter for chunk sizes";
        const lines: string[] = [];
        let built = 0;
        // ~3.5 chunks of filler with an ERROR line riding each boundary
        // (built as a running char count — a join-per-iteration is O(n²)).
        while (built < LOG_CHUNK_CHARS * 3.2) {
            lines.push(filler);
            built += filler.length + 1;
            if (lines.length % 100 === 0) {
                lines.push(line);
                built += line.length + 1;
            }
        }
        const plan = planLogChunks(lines.join("\n"), LOG_CHUNK_CHARS, MAX_LOG_CHUNKS);
        expect(plan.chunks.length).toBeGreaterThan(1);
        for (const chunk of plan.chunks) {
            // a chunk's text is whole lines: every original ERROR line appears
            // intact exactly once across the plan.
            for (const l of chunk.text.split("\n")) {
                if (l === filler) continue;
                expect(l).toBe(line);
            }
        }
        // startLine bookkeeping: chunk k's startLine + its line count is
        // chunk k+1's startLine (contiguous, no overlap, no gap).
        for (let k = 0; k + 1 < plan.chunks.length; k++) {
            const cur = plan.chunks[k]!;
            const next = plan.chunks[k + 1]!;
            expect(cur.startLine + cur.text.split("\n").length).toBe(next.startLine);
        }
        expect(plan.totalLines).toBe(lines.length);
    });

    it("never exceeds the 10 MB total budget and reports it honestly", () => {
        // 1_200_000 × 11 chars = 13.2 MB — past the 10 MB budget whatever
        // the line size, so the truncation assertion can never flip on a
        // geometry tweak (the old 400k input sat UNDER the raised cap).
        const big = "ERROR line\n".repeat(1_200_000);
        const plan = planLogChunks(big);
        expect(plan.originalChars).toBe(big.length);
        expect(plan.truncated).toBe(true);
        expect(plan.analyzedChars).toBe(MAX_LOG_TOTAL_CHARS);
        expect(plan.analyzedChars).toBe(LOG_CHUNK_CHARS * MAX_LOG_CHUNKS);
        expect(plan.analyzedChars).toBe(10_000_000);
    });

    it("a single line longer than a chunk becomes its own chunk", () => {
        const giant = "ERROR " + "x".repeat(LOG_CHUNK_CHARS + 500);
        const plan = planLogChunks(giant + "\nINFO tail", LOG_CHUNK_CHARS, MAX_LOG_CHUNKS);
        expect(plan.chunks).toHaveLength(2);
        expect(plan.chunks[0]!.text.startsWith("ERROR ")).toBe(true);
        expect(plan.chunks[1]!.text).toBe("INFO tail");
    });
});

describe("analyzeLogChunked (aggregation across chunk boundaries)", () => {
    it("matches analyzeLog exactly for texts under one chunk", () => {
        expect(analyzeLogChunked(PLAIN_LOG)).toEqual(analyzeLog(PLAIN_LOG));
        const timed = "2024-01-02T03:04:05Z INFO start\n2024-01-02T03:05:05Z INFO end\n";
        expect(analyzeLogChunked(timed)).toEqual(analyzeLog(timed));
    });

    it("covers beyond 200k: a 500k log counts errors past the old cap", () => {
        const head = "INFO start\n";
        const tail = "ERROR late failure in the fifth chunk\n".repeat(10);
        const mid = "INFO filler\n".repeat(Math.ceil((500_000 - head.length - tail.length) / 13));
        const text = head + mid + tail;
        // sanity: the OLD analyzer truncated at 200k and missed the tail.
        expect(analyzeLog(text).truncated).toBe(true);
        expect(analyzeLog(text).errorCount).toBe(0);
        // the chunked analyzer covers the whole (sub-2MB) file.
        const chunked = analyzeLogChunked(text);
        expect(chunked.truncated).toBe(false);
        expect(chunked.errorCount).toBe(10);
        expect(chunked.topErrors[0]!.count).toBe(10);
    });

    it("a signature occurring on both sides of a chunk edge counts its true total, once per line", () => {
        const sigLine = "ERROR disk on /dev/sda1 is almost full";
        const filler = "INFO padding";
        // Deterministic geometry at a 1000-char chunk: [sig, 70×filler,
        // sig] is 989 chars (chunk 1, ending ON the edge signature), and
        // the third signature tips the buffer over → chunk 2 starts with
        // it. The SAME signature thus appears on both sides of the edge.
        const lines = [sigLine, ...Array.from({length: 70}, () => filler), sigLine, sigLine];
        const text = lines.join("\n");
        const plan = planLogChunks(text, 1000, 100);
        expect(plan.chunks.length).toBe(2);
        // the edge line is whole in chunk 1, never split into two counts.
        expect(plan.chunks[0]!.text.split("\n").at(-1)).toBe(sigLine);
        expect(plan.chunks[1]!.text.split("\n")[0]).toBe(sigLine);
        const summary = analyzeLogChunked(text);
        // (the signature is the NORMALIZED line — IPs and digits are
        // stripped — so match on its stable prefix.)
        const group = summary.topErrors.find((s) => s.signature.startsWith("ERROR disk on /dev/sda"));
        expect(group).toBeDefined();
        expect(group!.count).toBe(3); // once per LINE — never double-counted
        expect(group!.firstLine).toBe(1); // the earliest occurrence wins
    });

    it("firstLine stays absolute across chunks", () => {
        const line = "ERROR absolute line numbering";
        // 6,000 lines at a 1000-char chunk ≈ 42 chunks; the lone error sits
        // deep inside chunk ~38, so its firstLine can only be right if the
        // per-chunk scan numbers lines absolutely.
        const lines = Array.from({length: 6_000}, (_, i) => (i === 5_500 ? line : "INFO x"));
        const summary = analyzeLogChunked(lines.join("\n"), 1000, 100);
        const group = summary.topErrors.find((s) => s.signature === line);
        expect(group).toBeDefined();
        expect(group!.firstLine).toBe(5_501);
    });

    it("reports the honest capped coverage past 10 MB", () => {
        const big = "ERROR line\n".repeat(1_200_000); // 13.2 MB
        const summary = analyzeLogChunked(big);
        expect(summary.truncated).toBe(true);
        expect(summary.analyzedChars).toBe(MAX_LOG_TOTAL_CHARS);
        expect(summary.originalChars).toBe(big.length);
        // The capped slice ends mid-line — the expected count comes from
        // the SAME capped text the analyzer sees (10_000_000 chars end
        // exactly after a whole "ERROR line", so the partial tail line
        // counts too).
        const capped = big.slice(0, MAX_LOG_TOTAL_CHARS);
        const expectedErrors = capped.split("\n").filter((l) => LOG_ERROR_RE.test(l)).length;
        expect(summary.errorCount).toBe(expectedErrors);
        expect(summary.errorCount).toBe(Math.floor(MAX_LOG_TOTAL_CHARS / "ERROR line\n".length) + 1);
        const report = markdownLogReport("big.log", summary);
        expect(report).toContain(`Note: analyzed the first ${MAX_LOG_TOTAL_CHARS.toLocaleString("en")}`);
        expect(report).toMatch(/characters \(\d+% of the file\)/);
    });
});

describe("scanLogChunk (per-chunk purity)", () => {
    it("counts levels with absolute firstLines", () => {
        const tally = scanLogChunk("INFO a\nERROR boom\nERROR boom\nWARN w", 101);
        expect(tally.errorCount).toBe(2);
        expect(tally.warningCount).toBe(1);
        expect(tally.infoCount).toBe(1);
        expect(tally.signatures.get("ERROR boom")).toEqual({count: 2, firstLine: 102});
    });
});

describe("analyzeLogProgressive (async wrapper)", () => {
    it("yields the same summary as the sync chunked pass and reports progress", async () => {
        const head = "INFO start\n";
        const tail = "ERROR late failure\n".repeat(4);
        const mid = "INFO filler\n".repeat(Math.ceil((300_000 - head.length) / 13));
        const text = head + mid + tail;
        const fractions: number[] = [];
        const summary = await analyzeLogProgressive(text, ({fraction}) => fractions.push(fraction));
        expect(summary).toEqual(analyzeLogChunked(text));
        expect(fractions.length).toBeGreaterThan(1);
        expect(fractions.at(-1)).toBe(1);
        for (let i = 1; i < fractions.length; i++) {
            expect(fractions[i]).toBeGreaterThan(fractions[i - 1]!);
        }
    });

    it("resolves immediately for an empty input", async () => {
        const summary = await analyzeLogProgressive("");
        expect(summary.totalLines).toBe(1); // "".split("\n") is [""]
        expect(summary.errorCount).toBe(0);
    });
});
