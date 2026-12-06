/**
 * snapshot-link — the compressed (v2) share codec tests.
 *
 * The v2 codec raw-DEFLATES the JSON payload through the Web Compression
 * streams and marks it with the `C` scheme prefix; the boot side decodes
 * BOTH forms. These tests pin:
 *   • the v1 base64 round trip (unchanged legacy behavior);
 *   • the v2 deflate round trip (encode → decode returns the same files);
 *   • the "shorter of the two wins" choice in snapshotUrlCompressed;
 *   • the legacy decoder's v2 awareness (decodeSnapshotHash returns null
 *     for a compressed hash — only the async path may consume it).
 *
 * The window is the suite's standard stubGlobal mock (no DOM in this
 * environment — see helpers/runner-compat.ts); the Web Compression
 * streams are real (node ships them since 18).
 */

import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {stubGlobal, unstubAllGlobals} from "./helpers/runner-compat";
import {
    decodeSnapshotHash,
    decodeSnapshotHashAsync,
    encodeSnapshot,
    parseSnapshotPayload,
    snapshotUrl,
    snapshotUrlCompressed,
    type SnapshotFile,
} from "@/lib/snapshot-link";

/** A repeatable workspace payload with real source-code-ish content. */
function sampleFiles(): SnapshotFile[] {
    const lines: string[] = [];
    for (let i = 0; i < 40; i++) {
        lines.push(`def handler_${i}(value):`);
        lines.push(`    # Compute the ${i}-th stage of the pipeline.`);
        lines.push(`    return (value * ${i + 2}) % 97`);
        lines.push("");
    }
    const body = lines.join("\n");
    return [
        {path: "pipeline/main.py", content: body},
        {path: "pipeline/util.py", content: body}, // identical body → dictionary dedupe
        {path: "README.md", content: "# The shared workspace\n\nAny reader gets the files preloaded.\n"},
    ];
}

/** The minimal window the snapshot codec needs: location + history. */
function makeFakeWindow() {
    const location = {origin: "http://127.0.0.1:3333", pathname: "/ide", hash: ""};
    const history = {
        replaceState(_state: unknown, _title: unknown, url: unknown) {
            const text = String(url ?? "");
            const at = text.indexOf("#");
            location.hash = at === -1 ? "" : text.slice(at);
        },
    };
    return {location, history};
}

describe("snapshot-link v1 codec (legacy)", () => {
    it("round-trips files through the plain base64 hash", () => {
        const encoded = encodeSnapshot(sampleFiles(), "The Workspace");
        expect(typeof encoded).toBe("string");
        const parsed = parseSnapshotPayload((encoded as string).split("#praxam=")[1] ?? "");
        expect(parsed).not.toBeNull();
        expect(parsed?.name).toBe("The Workspace");
        expect(parsed?.files.map((f) => f.path)).toEqual([
            "pipeline/main.py",
            "pipeline/util.py",
            "README.md",
        ]);
        expect(parsed?.files[0]?.content).toBe(parsed?.files[1]?.content);
    });
});

describe("snapshot-link v2 compressed codec", () => {
    beforeEachStubs();

    it("produces a link whose payload decodes to the same files", async () => {
        const url = await snapshotUrlCompressed(sampleFiles(), "The Workspace");
        expect(typeof url).toBe("string");
        const hashIndex = (url as string).indexOf("#");
        // Point the fake window's hash at the produced link, then read it
        // back through the ASYNC decoder (it handles BOTH codec forms).
        (globalThis.window as unknown as {location: {hash: string}}).location.hash =
            (url as string).slice(hashIndex);
        const decoded = await decodeSnapshotHashAsync();
        expect(decoded).not.toBeNull();
        expect(decoded?.name).toBe("The Workspace");
        expect(decoded?.files.map((f) => f.path)).toEqual([
            "pipeline/main.py",
            "pipeline/util.py",
            "README.md",
        ]);
        expect(decoded?.files[0]?.content).toBe(decoded?.files[1]?.content);
    });

    it("picks the SHORTER of the two encodings (never longer)", async () => {
        const files = sampleFiles();
        const plain = snapshotUrl(files, "The Workspace");
        expect(typeof plain).toBe("string");
        const compressed = await snapshotUrlCompressed(files, "The Workspace");
        expect(typeof compressed).toBe("string");
        expect((compressed as string).length).toBeLessThanOrEqual((plain as string).length);
    });

    it("deflates a real source-like payload below the plain form", async () => {
        const files = sampleFiles();
        const plain = snapshotUrl(files, "The Workspace") as string;
        const compressed = (await snapshotUrlCompressed(files, "The Workspace")) as string;
        expect(compressed.startsWith("http")).toBe(true);
        expect(compressed.length).toBeLessThan(plain.length);
    });

    it("keeps the limits: a per-file oversize payload still reports the error", async () => {
        const big = [{path: "huge.txt", content: "x".repeat(300 * 1024)}];
        const out = await snapshotUrlCompressed(big, "Too Big");
        expect(typeof out).toBe("object");
        expect((out as {error: string}).error).toContain("256 KB");
    });

    it("legacy decodeSnapshotHash ignores the compressed form (async-only)", () => {
        const legacy = encodeSnapshot([{path: "a.py", content: "print(1)"}], "Tiny");
        expect(typeof legacy).toBe("string");
        const payload = (legacy as string).split("#praxam=")[1] ?? "";
        // A compressed-shaped hash must yield null from the SYNC decoder
        // (it delegates to the async path instead of failing loudly).
        (globalThis.window as unknown as {location: {hash: string}}).location.hash =
            `#praxam=C${payload}`;
        expect(decodeSnapshotHash()).toBeNull();
    });
});

/** Install the fake window before each test in this suite (and clean up). */
function beforeEachStubs(): void {
    // The suite's runner-agnostic setup: a fresh fake window per test and
    // the standard unstub in afterEach (see helpers/runner-compat.ts).
    beforeEach(() => {
        stubGlobal("window", makeFakeWindow());
    });
    afterEach(() => {
        unstubAllGlobals();
    });
}
