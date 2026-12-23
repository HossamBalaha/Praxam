/**
 * session-replay-html.test.ts — unit tests for the Session Replay
 * studio's INTERACTIVE HTML EXPORT builder (src/lib/session-replay.ts —
 * BuildInteractiveHtmlPlayer): the self-contained player page with the
 * frame flip-book, the transcript track and the embedded audio.
 *
 *   • ESCAPING — a hostile transcript/frame payload (</script>, quotes,
 *     markup) can neither close the page's <script> early nor smuggle
 *     markup: the embedded JSON parses back to the exact original;
 *   • FRAME SAMPLING — a recording beyond the 2,000-frame cap samples
 *     every Nth frame (tail kept) and SAYS SO in the info line + note;
 *   • BUDGET ENFORCEMENT — a page that would exceed its budget drops
 *     the AUDIO first (with a note), then thickens the frame stride
 *     until it fits;
 *   • the shape basics — the controls, the info line and the embedded
 *     payload are all present, and the audio element rides a data: URL.
 */
import {describe, expect, it} from "vitest";
import {
    BuildInteractiveHtmlPlayer,
    HTML_PLAYER_BUDGET_BYTES,
    MAX_HTML_PLAYER_FRAMES,
    type HtmlPlayerFrame,
    type ReplayRecording,
} from "@/lib/session-replay";

/** One well-formed recording with the given transcript labels. */
function recording(overrides: Partial<ReplayRecording> = {}): ReplayRecording {
    return {
        format: "praxam-session-replay",
        startedAt: 1_700_000_000_000,
        durationMs: 65_000,
        room: "swift-falcon-42",
        events: [],
        ...overrides,
    };
}

/** N tiny frames, evenly spaced. */
function frames(n: number, urlLength = 64): HtmlPlayerFrame[] {
    return Array.from({length: n}, (_, i) => ({
        at: i * 1_000,
        url: `data:image/svg+xml;base64,${"f".repeat(Math.max(0, urlLength - 32))}${i}`,
    }));
}

/** Pull the embedded DATA payload back out of the built page (the
 *  `\/`-escaped JSON is legal JSON — parse it straight). */
function extractData(html: string): {frames: Array<{at: number; url: string}>; transcript: Array<{at: number; actor: string; color: string; label: string}>; durationMs: number} {
    const match = /const DATA = (.*);\n/.exec(html);
    expect(match, "the page must embed its DATA payload").not.toBeNull();
    return JSON.parse(match![1]) as {frames: Array<{at: number; url: string}>; transcript: Array<{at: number; actor: string; color: string; label: string}>; durationMs: number};
}

describe("BuildInteractiveHtmlPlayer (the self-contained page)", () => {
    it("embeds the flip-book player, the frame timeline and the audio data URL.", () => {
        const result = BuildInteractiveHtmlPlayer({
            recording: recording(),
            frames: frames(3),
            audio: {mime: "audio/webm;codecs=opus", base64: "SGVsbG8gYXVkaW8="},
        });
        expect(result.note).toBeUndefined();
        const html = result.html;
        // The player's moving parts.
        expect(html).toContain("<!DOCTYPE html>");
        expect(html).toContain('id="play"');
        expect(html).toContain('id="scrub"');
        expect(html).toContain('id="frame"');
        expect(html).toContain('id="count"');
        // The audio rides a self-contained data: URL.
        expect(html).toContain("<audio");
        expect(html).toContain(`src="data:audio/webm;codecs=opus;base64,SGVsbG8gYXVkaW8="`);
        // The frames are all embedded, in order.
        const data = extractData(html);
        expect(data.frames).toHaveLength(3);
        expect(data.frames.map((f) => f.at)).toEqual([0, 1_000, 2_000]);
        expect(data.durationMs).toBe(65_000);
        // The info line names the honest numbers.
        expect(html).toContain("3 frames");
        expect(html).toContain("audio embedded");
    });

    it("embeds the transcript track when one is present and skips it when not.", () => {
        const withLines = BuildInteractiveHtmlPlayer({
            recording: recording({events: [{at: 5_000, actor: "Dana", color: "#0ea9e9", kind: "transcript", label: "let's refactor this"}]}),
            frames: frames(1),
        });
        expect(withLines.html).toContain('id="transcript"');
        expect(extractData(withLines.html).transcript).toEqual([{at: 5_000, actor: "Dana", color: "#0ea9e9", label: "let's refactor this"}]);
        const bare = BuildInteractiveHtmlPlayer({recording: recording(), frames: frames(1)});
        expect(bare.html).not.toContain('id="transcript"');
        expect(bare.html).toContain("no audio track");
    });

    it("renders gracefully for a recording with no frames at all.", () => {
        const result = BuildInteractiveHtmlPlayer({recording: recording(), frames: []});
        expect(result.note).toBeUndefined();
        expect(result.html).toContain("0 frames");
        expect(extractData(result.html).frames).toEqual([]);
    });

    it("budgets by characters — the default is the exported 25 MB constant.", () => {
        const result = BuildInteractiveHtmlPlayer({recording: recording(), frames: frames(10)});
        expect(result.html.length).toBeLessThanOrEqual(HTML_PLAYER_BUDGET_BYTES);
        expect(result.note).toBeUndefined();
        expect(MAX_HTML_PLAYER_FRAMES).toBe(2_000);
    });
});

describe("the builder's ESCAPING (hostile payloads stay data)", () => {
    it("a transcript label cannot close the script tag or smuggle markup.", () => {
        const hostile = "</script><img src=x onerror=alert(1)><!--";
        const result = BuildInteractiveHtmlPlayer({
            recording: recording({events: [{at: 1_000, actor: "Dana", color: "#f43f5e", kind: "transcript", label: hostile}]}),
            frames: [{at: 0, url: "data:image/svg+xml;base64,PHN2Zy8+"}],
        });
        const html = result.html;
        // The ONLY </script> sequence in the page is the one the page
        // itself writes (its player's closing tag) — the DATA line
        // carries every `</` JSON-escaped instead.
        expect(html.split("</script>")).toHaveLength(2);
        const dataLine = /const DATA = (.*)\n/.exec(html)![1];
        expect(dataLine).toContain("<\\/script>");
        // The payload round-trips EXACTLY — the escape is JSON-legal.
        expect(extractData(html).transcript[0].label).toBe(hostile);
    });

    it("a hostile room name is entity-escaped in the page's static title.", () => {
        const result = BuildInteractiveHtmlPlayer({
            recording: recording({room: "<b>&\"room\"</b>"}),
            frames: frames(1),
        });
        expect(result.html).toContain("&lt;b&gt;&amp;&quot;room&quot;&lt;/b&gt;");
    });
});

describe("the builder's FRAME SAMPLING (the 2,000-frame cap)", () => {
    it("samples every Nth frame beyond the cap, keeps the tail, and says so.", () => {
        const all = frames(2_501);
        const result = BuildInteractiveHtmlPlayer({recording: recording(), frames: all});
        expect(result.note).toBeDefined();
        expect(result.note).toContain("2,501 frames");
        expect(result.note).toContain("every 2nd frame");
        const data = extractData(result.html);
        expect(data.frames.length).toBeLessThanOrEqual(MAX_HTML_PLAYER_FRAMES);
        // The sampled timeline is the EVEN indexes plus the very last
        // frame — the story's tail is never cut off.
        expect(data.frames[0].url).toBe(all[0].url);
        expect(data.frames[data.frames.length - 1].url).toBe(all[2_500].url);
        // The info line says so too.
        expect(result.html).toContain("of 2,501 frames (sampled)");
    });

    it("a frame count under the cap passes through untouched.", () => {
        const all = frames(1_999);
        const result = BuildInteractiveHtmlPlayer({recording: recording(), frames: all});
        expect(result.note).toBeUndefined();
        expect(extractData(result.html).frames).toHaveLength(1_999);
    });
});

describe("the builder's BUDGET ENFORCEMENT (audio drops first)", () => {
    it("drops the audio when the page would exceed the budget, and says so.", () => {
        const result = BuildInteractiveHtmlPlayer({
            recording: recording(),
            frames: frames(3, 80),
            audio: {mime: "audio/webm", base64: "Q".repeat(6_000)},
            budgetBytes: 8_192,
        });
        expect(result.note).toContain("audio track was dropped");
        expect(result.html.length).toBeLessThanOrEqual(8_192);
        expect(result.html).not.toContain("<audio");
        expect(result.html).toContain("audio dropped (page budget)");
    });

    it("keeps a small audio under the same budget when it fits.", () => {
        const result = BuildInteractiveHtmlPlayer({
            recording: recording(),
            frames: frames(2, 40),
            audio: {mime: "audio/webm", base64: "Q".repeat(200)},
            budgetBytes: 8_192,
        });
        expect(result.note).toBeUndefined();
        expect(result.html).toContain("<audio");
    });

    it("thickens the frame stride when the frames alone still blow the budget.", () => {
        // 40 frames × ~400 chars — past an 8 KB budget even without
        // audio; the stride doubles until the page fits.
        const result = BuildInteractiveHtmlPlayer({
            recording: recording(),
            frames: frames(40, 400),
            audio: null,
            budgetBytes: 8_192,
        });
        expect(result.note).toContain("further sampled");
        expect(result.html.length).toBeLessThanOrEqual(8_192);
        expect(extractData(result.html).frames.length).toBeLessThan(40);
        // The tail survives every thickening.
        const data = extractData(result.html);
        expect(data.frames[data.frames.length - 1].url).toContain("39");
    });

    it("holds at the two-frame floor when no sampling can satisfy the budget — it never hangs.", () => {
        // A budget below the page's fixed shell (~6 KB of player + CSS
        // + script) cannot be met by ANY frame count: the ladder stops
        // at first + last, says so in the note, and still returns a
        // playable page (the regression for the infinite loop that
        // used to OOM the worker here).
        const result = BuildInteractiveHtmlPlayer({
            recording: recording(),
            frames: frames(40, 400),
            audio: null,
            budgetBytes: 6_000,
        });
        expect(result.note).toContain("held at 2 frames");
        expect(extractData(result.html).frames).toHaveLength(2);
        expect(extractData(result.html).frames[0].url).toContain("0");
        expect(extractData(result.html).frames[1].url).toContain("39");
    });
});
