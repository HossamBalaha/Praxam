/**
 * The v0.3.1 ecosystem-round unit tests: the shared E2E crypto
 * envelope, the encrypted snippet sync, the session-replay engine
 * (recording + timeline math), the notebook refinery and the data
 * profiler.
 */
import {describe, expect, it} from "vitest";
import {decryptJson, encryptJson} from "@/lib/e2e-crypto";
import {decryptSyncPack, encryptSyncPack, MARKETPLACE_CATALOG, promoteSnippetToManifest} from "@/lib/snippet-marketplace";
import {validatePluginManifest} from "@/lib/extensions-registry";
import {
    decryptRecording,
    encryptRecording,
    eventsAt,
    formatTimecode,
    latestPerActor,
    tracksOf,
    type ReplayRecording,
} from "@/lib/session-replay";
import {notebookToScript, scriptToNotebook} from "@/lib/notebook-refinery";
import {formatProfileNumber, parseCsvRows, profileColumns} from "@/lib/data-profiler";
import {buildGalleryHtml} from "@/lib/gallery-html";

describe("the shared E2E crypto envelope", () => {
    it("round-trips a payload under a passphrase", async () => {
        const envelope = await encryptJson({secret: "old-name"}, "correct horse battery", "test-envelope");
        expect(envelope.format).toBe("test-envelope");
        expect(envelope.kdf.iterations).toBe(600_000);
        expect(envelope.data).not.toContain("old-name");
        const opened = await decryptJson<{secret: string}>(envelope, "correct horse battery", "test-envelope");
        expect(opened.secret).toBe("old-name");
    });

    it("rejects short passphrases, wrong ones and wrong formats", async () => {
        await expect(encryptJson({}, "short", "test-envelope")).rejects.toThrow(/at least 8/);
        const envelope = await encryptJson({a: 1}, "correct horse battery", "test-envelope");
        await expect(decryptJson(envelope, "wrong passphrase!", "test-envelope")).rejects.toThrow(/Wrong passphrase/);
        await expect(decryptJson(envelope, "correct horse battery", "other-format")).rejects.toThrow(/other-format/);
    });

    it("uses a fresh salt + IV per envelope (no reuse)", async () => {
        const a = await encryptJson({x: 1}, "correct horse battery", "t");
        const b = await encryptJson({x: 1}, "correct horse battery", "t");
        expect(a.salt).not.toBe(b.salt);
        expect(a.iv).not.toBe(b.iv);
    });
});

describe("the encrypted snippet sync + marketplace + promoter", () => {
    it("round-trips a snippet pack through the encrypted envelope", async () => {
        const snippets = [{name: "main guard", content: 'if __name__ == "__main__":\n', tags: ["python"]}];
        const pack = await encryptSyncPack(snippets, "correct horse battery");
        expect(JSON.stringify(pack)).not.toContain("main guard");
        const restored = await decryptSyncPack(pack, "correct horse battery");
        expect(restored[0]!.name).toBe("main guard");
    });

    it("ships a non-empty, well-shaped catalog", () => {
        expect(MARKETPLACE_CATALOG.length).toBeGreaterThanOrEqual(10);
        for (const entry of MARKETPLACE_CATALOG) {
            expect(entry.name.length).toBeGreaterThan(0);
            expect(entry.content.length).toBeGreaterThan(0);
            expect(entry.tags.length).toBeGreaterThan(0);
        }
    });

    it("promotes a snippet to a VALID plugin manifest with a permission prompt", async () => {
        const manifest = promoteSnippetToManifest({name: "main guard", content: "if __name__ == \"__main__\":\n", tags: ["python"]});
        expect(manifest.id).toBe("snippet-main-guard");
        expect(manifest.permissions).toEqual(["editor.insertText"]);
        expect(manifest.contributions.snippets[0]!.label).toBe("main guard");
        // The generated manifest must survive the real validator.
        const verdict = validatePluginManifest(manifest);
        expect(verdict.ok).toBe(true);
    });
});

describe("the session-replay engine", () => {
    const recording: ReplayRecording = {
        format: "praxam-session-replay",
        startedAt: Date.now(),
        durationMs: 90_000,
        room: "swift-falcon-42",
        events: [
            {at: 1000, actor: "HostUser", kind: "action", label: "opened the Run menu"},
            {at: 5000, actor: "Guest-4821", color: "#f43f5e", kind: "edit", label: "edited utils.py"},
            {at: 60_000, actor: "HostUser", kind: "action", label: "ran main.py"},
        ],
    };

    it("splits the events into per-participant tracks in join order", () => {
        const tracks = tracksOf(recording);
        expect(tracks.map((t) => t.actor)).toEqual(["HostUser", "Guest-4821"]);
        expect(tracks[0]!.events).toHaveLength(2);
        expect(tracks[1]!.color).toBe("#f43f5e");
    });

    it("scrubs: the events + latest-per-actor at a time point", () => {
        expect(eventsAt(recording, 0)).toHaveLength(0);
        expect(eventsAt(recording, 6000)).toHaveLength(2);
        const latest = latestPerActor(recording, 6000);
        expect(latest.find((e) => e.actor === "Guest-4821")?.label).toBe("edited utils.py");
        expect(eventsAt(recording, 999_999)).toHaveLength(3);
    });

    it("formats timecodes and round-trips the encrypted export", async () => {
        expect(formatTimecode(0)).toBe("0:00");
        expect(formatTimecode(64_000)).toBe("1:04");
        const envelope = await encryptRecording(recording, "correct horse battery");
        const restored = await decryptRecording(envelope, "correct horse battery");
        expect(restored.room).toBe("swift-falcon-42");
        expect(restored.events).toHaveLength(3);
    });
});

describe("the notebook refinery", () => {
    const cells = [
        {cell_type: "markdown" as const, source: ["# Title\n", "The intro."]},
        {cell_type: "code" as const, source: ["x = 1\n", "print(x)"]},
    ];

    it("carries markdown cells into Python docstrings in docstring mode", () => {
        const script = notebookToScript(cells, {markdownMode: "docstring"});
        expect(script).toContain("# %% [markdown] Title");
        expect(script).toContain('"""');
        expect(script).toContain("The intro.");
        expect(script).toContain("# %%\nx = 1");
    });

    it("keeps the classic commented blocks in comments mode", () => {
        const script = notebookToScript(cells, {markdownMode: "comments"});
        expect(script).toContain("# %% [markdown]");
        expect(script).toContain("# The intro.");
        expect(script).not.toContain('"""');
    });

    it("round-trips: notebook → script (docstring) → notebook preserves the content", () => {
        const script = notebookToScript(cells, {markdownMode: "docstring"});
        const back = scriptToNotebook(script);
        const markdown = back.find((c) => c.cell_type === "markdown");
        const code = back.find((c) => c.cell_type === "code");
        expect(markdown?.source.join("\n")).toContain("The intro.");
        expect(code?.source.join("\n")).toContain("x = 1");
    });

    it("never trips the marker parser on a docstring body", () => {
        const script = notebookToScript(
            [{cell_type: "markdown" as const, source: ["Explanation:\n\n# %% not a cell marker"]}],
            {markdownMode: "docstring"}
        );
        const back = scriptToNotebook(script);
        expect(back).toHaveLength(1);
        expect(back[0]!.source.join("\n")).toContain("# %% not a cell marker");
    });
});

describe("the data profiler", () => {
    it("parses CSV text (quoted commas, CRLF, ragged tails)", () => {
        const rows = parseCsvRows('name,note\r\n"Ada, L.",first\r\nGrace,"says ""hi"""\r\n');
        expect(rows).toHaveLength(3);
        expect(rows[1]![0]).toBe("Ada, L.");
        expect(rows[2]![1]).toBe('says "hi"');
    });

    it("profiles columns: kinds, missing, uniques, quartiles, outliers, histograms", () => {
        const rows = [
            ["name", "score", "active"],
            ["a", "1", "true"],
            ["b", "1", "false"],
            ["c", "1", "true"],
            ["d", "", "false"],
            ["e", "100", "true"],
        ];
        const profiles = profileColumns(rows);
        const name = profiles.find((p) => p.header === "name")!;
        expect(name.kind).toBe("text");
        expect(name.unique).toBe(5);
        expect(name.missing).toBe(0);
        const score = profiles.find((p) => p.header === "score")!;
        expect(score.kind).toBe("numeric");
        expect(score.missing).toBe(1);
        expect(score.numeric?.min).toBe(1);
        expect(score.numeric?.max).toBe(100);
        // 100 is beyond the IQR fences of the [1,1,1,1] core — one outlier.
        expect(score.numeric?.outliers).toBe(1);
        expect(score.numeric?.histogram).toHaveLength(8);
        const active = profiles.find((p) => p.header === "active")!;
        expect(active.kind).toBe("boolean");
        expect(active.topValues.length).toBeGreaterThan(0);
    });

    it("formats profile numbers compactly", () => {
        expect(formatProfileNumber(1500)).toBe("1,500");
        expect(formatProfileNumber(3.14159265)).toBe("3.1416");
        expect(formatProfileNumber(1e-7)).toBe("1.00e-7");
    });
});

describe("the static gallery builder", () => {
    it("escapes the project name and file content (no raw HTML injection)", () => {
        const html = buildGalleryHtml(
            "Evil <script>alert(1)</script>",
            [{name: "x.py", path: "dir/x.py", text: "print(\"<b>&\")\n"}],
            []
        );
        expect(html).not.toContain("Evil <script>");
        expect(html).not.toContain("<b>&");
        expect(html).toContain("&lt;script&gt;");
    });

    it("builds a TOC, highlighted sections and embedded figures", () => {
        const html = buildGalleryHtml(
            "Proj",
            [{name: "a.py", path: "a.py", text: "def f():\n    return 1\n"}],
            [{name: "fig.png", dataUrl: "data:image/png;base64,AAAA"}],
            {generatedAt: new Date("2026-12-04T00:00:00Z")}
        );
        expect(html).toContain('href="#fa-py"');
        expect(html).toContain("Figures");
        expect(html).toContain("data:image/png;base64,AAAA");
        expect(html).toContain('class="tok-kw"');
        expect(html).toContain("generated 2026-12-04T00:00:00.000Z");
    });
});
