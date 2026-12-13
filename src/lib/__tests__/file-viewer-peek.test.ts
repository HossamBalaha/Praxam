/**
 * file-viewer-peek.test.ts — unit tests for src/lib/file-viewer-peek.ts
 * (the FileViewer's ⇧F12 peek-references machinery).
 *
 * Proves the three contracts the popup leans on:
 *   - lineColAtOffset — the buffer-offset → 1-based (line, col) wire
 *     form (clamped, newline-exact, col-from-1)
 *   - mapLspReferenceRows — the TOLERANT /api/lsp/references parser:
 *     the pyright branch's `{hits}` AND the generic sidecar branch's
 *     `{references}` (MappedReferenceLocation names) both normalize
 *     into the popup's ReferenceHit shape; malformed rows drop; an
 *     unavailable sidecar is an empty answer
 *   - fetchViewerReferences — never throws: non-OK and network
 *     failures collapse to [] so the popup's full-text-search fallback
 *     owns the gesture
 */
import {afterEach, describe, expect, it, vi} from "vitest";
import {stubGlobal, unstubAllGlobals} from "./helpers/runner-compat";
import {fetchViewerReferences, lineColAtOffset, mapLspReferenceRows} from "@/lib/file-viewer-peek";

/** The wire-args fixture every fetch test shares. */
const ARGS = {folder: "proj", file: "main.go", content: "func main() {}\n", line: 1, col: 6};

/** Stub global fetch to answer `body` for the next call (JSON-wrapped). */
function stubFetchBody(body: unknown, ok = true): void {
    stubGlobal("fetch", vi.fn(async () => ({ok, json: async () => body})));
}

/** Stub global fetch to REJECT (the network-failure path). */
function stubFetchFailure(): void {
    stubGlobal("fetch", vi.fn(async () => {
        throw new Error("network down");
    }));
}

// Restore the real globals between tests (isolation).
afterEach(() => {
    unstubAllGlobals();
});

describe("lineColAtOffset (the wire position form)", () => {
    it("maps offsets inside the first line to (1, col-from-1)", () => {
        expect(lineColAtOffset("hello world", 0)).toEqual({line: 1, col: 1});
        expect(lineColAtOffset("hello world", 5)).toEqual({line: 1, col: 6});
        expect(lineColAtOffset("hello world", 11)).toEqual({line: 1, col: 12});
    });

    it("counts newlines exactly (a caret ON the newline stays on its line)", () => {
        const buf = "ab\ncd\nef";
        // offset 2 IS the '\n' — the caret sitting on it belongs to line 1.
        expect(lineColAtOffset(buf, 2)).toEqual({line: 1, col: 3});
        // offset 3 is the 'c' — the first char of line 2.
        expect(lineColAtOffset(buf, 3)).toEqual({line: 2, col: 1});
        expect(lineColAtOffset(buf, 6)).toEqual({line: 3, col: 1});
        expect(lineColAtOffset(buf, 7)).toEqual({line: 3, col: 2});
    });

    it("clamps stale offsets into the buffer (never slices out of bounds)", () => {
        const buf = "one\ntwo";
        expect(lineColAtOffset(buf, -5)).toEqual({line: 1, col: 1});
        expect(lineColAtOffset(buf, 999)).toEqual({line: 2, col: 4});
        expect(lineColAtOffset(buf, Number.NaN)).toEqual({line: 1, col: 1});
    });

    it("treats the empty buffer as (1, 1)", () => {
        expect(lineColAtOffset("", 0)).toEqual({line: 1, col: 1});
    });
});

describe("mapLspReferenceRows (the tolerant response parser)", () => {
    it("normalizes the pyright branch's `hits` (already ReferenceHit-shaped)", () => {
        const rows = mapLspReferenceRows({
            ok: true,
            available: true,
            hits: [{folder: "proj", folderSlug: "proj", file: "a.py", fileSlug: "a.py", line: 3, snippet: "use(x)"}],
        });
        expect(rows).toEqual([
            {folder: "proj", folderSlug: "proj", file: "a.py", fileSlug: "a.py", line: 3, snippet: "use(x)"},
        ]);
    });

    it("normalizes the generic sidecar branch's `references` (MappedReferenceLocation names)", () => {
        const rows = mapLspReferenceRows({
            ok: true,
            available: true,
            references: [
                {folderName: "proj", fileName: "main.go", folderSlug: "proj", fileSlug: "b64-main", line: 7, col: 2},
                {folderName: "proj", fileName: "util.go", folderSlug: "proj", fileSlug: "b64-util", line: 12, col: 9},
            ],
        });
        // folderName/fileName fold into folder/file; no snippet on the
        // wire → "" (the popup only renders non-empty snippets).
        expect(rows).toEqual([
            {folder: "proj", folderSlug: "proj", file: "main.go", fileSlug: "b64-main", line: 7, snippet: ""},
            {folder: "proj", folderSlug: "proj", file: "util.go", fileSlug: "b64-util", line: 12, snippet: ""},
        ]);
    });

    it("prefers `hits` when both keys are present (the pyright shape wins)", () => {
        const rows = mapLspReferenceRows({
            hits: [{folder: "f", folderSlug: "f", file: "x.py", fileSlug: "x.py", line: 1, snippet: ""}],
            references: [{folderName: "g", fileName: "y.go", folderSlug: "g", fileSlug: "y", line: 2, col: 1}],
        });
        expect(rows).toHaveLength(1);
        expect(rows[0]!.file).toBe("x.py");
    });

    it("treats an unavailable sidecar as an empty answer", () => {
        expect(mapLspReferenceRows({ok: true, available: false, references: []})).toEqual([]);
        expect(mapLspReferenceRows({ok: true, available: false, hits: []})).toEqual([]);
    });

    it("drops malformed rows instead of trusting them", () => {
        const rows = mapLspReferenceRows({
            available: true,
            references: [
                null,
                "nope",
                {folderName: "proj", fileName: "ok.go", folderSlug: "proj", fileSlug: "ok", line: 4, col: 1},
                {folderName: "no-slugs", fileName: "bad.go", line: 4},
                {folderName: "proj", fileName: "zero-line.go", folderSlug: "proj", fileSlug: "z", line: 0, col: 1},
            ],
        });
        expect(rows).toEqual([
            {folder: "proj", folderSlug: "proj", file: "ok.go", fileSlug: "ok", line: 4, snippet: ""},
        ]);
    });

    it("answers [] for non-objects and keyless payloads", () => {
        expect(mapLspReferenceRows(null)).toEqual([]);
        expect(mapLspReferenceRows("nope")).toEqual([]);
        expect(mapLspReferenceRows({ok: true, available: true})).toEqual([]);
        expect(mapLspReferenceRows({ok: true, hits: "not-an-array"})).toEqual([]);
    });
});

describe("fetchViewerReferences (the never-throws POST)", () => {
    it("POSTs the wire body and maps the sidecar rows", async () => {
        const fetchMock = vi.fn(async () => ({
            ok: true,
            json: async () => ({
                ok: true,
                available: true,
                references: [{folderName: "proj", fileName: "main.go", folderSlug: "proj", fileSlug: "s", line: 2, col: 1}],
            }),
        }));
        stubGlobal("fetch", fetchMock);
        const hits = await fetchViewerReferences({...ARGS, lspOff: ["go"]});
        // One POST to the shared references route with the exact body.
        expect(fetchMock).toHaveBeenCalledTimes(1);
        const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect(url).toBe("/api/lsp/references");
        expect(init.method).toBe("POST");
        expect(JSON.parse(String(init.body))).toEqual({
            folder: ARGS.folder,
            file: ARGS.file,
            content: ARGS.content,
            line: ARGS.line,
            col: ARGS.col,
            lspOff: ["go"],
        });
        // The mapped rows.
        expect(hits).toEqual([
            {folder: "proj", folderSlug: "proj", file: "main.go", fileSlug: "s", line: 2, snippet: ""},
        ]);
    });

    it("omits an empty lspOff (the default wire form)", async () => {
        const fetchMock = vi.fn(async () => ({ok: true, json: async () => ({available: true, hits: []})}));
        stubGlobal("fetch", fetchMock);
        await fetchViewerReferences(ARGS);
        // Same tuple-cast pattern as the POST-shape test above (the
        // zero-arg mock's calls tuple has no typed indices).
        const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
        expect(JSON.parse(String(init.body)).lspOff).toBeUndefined();
    });

    it("collapses non-OK responses and network failures to [] (never throws)", async () => {
        // A 400 (e.g. the defensive non-LSP branch).
        stubFetchBody({ok: false, error: "File type has no language server."}, false);
        expect(await fetchViewerReferences(ARGS)).toEqual([]);
        // The network dying mid-request.
        stubFetchFailure();
        expect(await fetchViewerReferences(ARGS)).toEqual([]);
    });
});
