/**
 * vector-incremental.test.ts — the incremental-indexing manifest
 * contract (src/lib/vector-store.ts): the per-file manifest diff
 * (DiffFileManifest — keep / reindex / prune over {mtime, size, hash}),
 * the lost-docs re-embed rule (an unchanged file whose docs were
 * dropped re-embeds instead of staying missing), the post-pass manifest
 * merge, the manifest serialization round-trip + validation, the
 * multi-file doc pruning and the "N kept · M re-embedded · K pruned"
 * status label.
 */
import {describe, expect, it} from "vitest";
import {
    createEmptyIndex,
    deserializeManifest,
    DiffFileManifest,
    hashFileText,
    IncrementalCountsLabel,
    LOCAL_EMBEDDING_DIMENSION,
    LOCAL_PROVIDER_ID,
    MergeManifest,
    removeFileDocs,
    removeFilesDocs,
    serializeManifest,
    upsertDocs,
    type ManifestFileInput,
    type VectorDoc,
    type VectorFileManifest,
    type VectorIndex,
} from "../vector-store";

/** One file fingerprint row. */
function file(path: string, mtime: number, size: number, hash: string): ManifestFileInput {
    return {path, mtime, size, hash};
}

/** A manifest from rows (the persisted shape). */
function manifestOf(rows: readonly ManifestFileInput[]): VectorFileManifest {
    return MergeManifest({}, rows, []);
}

/** One embedded doc of a file (fingerprint-free — only the file matters). */
function docOf(file: string, n: number): VectorDoc {
    return {id: `${file}::${n}::chunk::c`, file, line: n, kind: "chunk", name: `c${n}`, text: "x", vector: new Array<number>(LOCAL_EMBEDDING_DIMENSION).fill(0)};
}

describe("DiffFileManifest — the keep / reindex / prune sets", () => {
    const previous = manifestOf([
        file("a.py", 1, 100, "h1"),
        file("b.py", 2, 200, "h2"),
        file("gone.py", 3, 300, "h3"),
    ]);

    it("keeps unchanged files and re-embeds new or changed ones", () => {
        const current = [
            file("a.py", 1, 100, "h1"),      // identical → keep
            file("b.py", 2, 900, "h2"),      // size changed → reindex
            file("new.py", 4, 50, "h4"),     // new → reindex
        ];
        const plan = DiffFileManifest(current, previous);
        expect(plan.keep).toEqual(["a.py"]);
        expect(plan.reindex).toEqual(["b.py", "new.py"]);
        expect(plan.prune).toEqual(["gone.py"]);
    });

    it("re-embeds when mtime, size or hash drifted", () => {
        expect(DiffFileManifest([file("a.py", 9, 100, "h1")], previous).reindex).toEqual(["a.py"]);
        expect(DiffFileManifest([file("a.py", 1, 100, "hX")], previous).reindex).toEqual(["a.py"]);
        expect(DiffFileManifest([file("a.py", 1, 100, "h1")], previous).keep).toEqual(["a.py"]);
    });

    it("prunes exactly the manifest paths that left the walk", () => {
        const plan = DiffFileManifest([file("a.py", 1, 100, "h1")], previous);
        expect(plan.prune).toEqual(["b.py", "gone.py"]);
    });

    it("treats a missing manifest as a full re-index and no prunes", () => {
        const current = [file("a.py", 1, 100, "h1"), file("b.py", 2, 200, "h2")];
        const plan = DiffFileManifest(current, null);
        expect(plan.keep).toEqual([]);
        expect(plan.reindex).toEqual(current.map((f) => f.path));
        expect(plan.prune).toEqual([]);
    });

    it("re-embeds an unchanged file whose docs were lost from the index", () => {
        // a.py is byte-identical, but its docs were dropped (the 8 MB cap
        // truncates tail docs) — keeping it would leave it missing forever.
        const indexed = new Set(["b.py"]);
        const plan = DiffFileManifest(
            [file("a.py", 1, 100, "h1"), file("b.py", 2, 200, "h2")],
            previous,
            indexed
        );
        expect(plan.keep).toEqual(["b.py"]);
        expect(plan.reindex).toEqual(["a.py"]);
        // without the index check the same walk keeps a.py — the caller
        // decides how much it trusts the manifest alone.
        expect(DiffFileManifest([file("a.py", 1, 100, "h1")], previous).keep).toEqual(["a.py"]);
    });

    it("accepts indexedFiles as a plain array too", () => {
        const plan = DiffFileManifest([file("a.py", 1, 100, "h1")], previous, ["a.py"]);
        expect(plan.keep).toEqual(["a.py"]);
    });
});

describe("MergeManifest — the post-pass manifest", () => {
    it("keeps kept fingerprints, records fresh ones and drops pruned paths", () => {
        const previous = manifestOf([
            file("a.py", 1, 100, "h1"),
            file("gone.py", 3, 300, "h3"),
        ]);
        const next = MergeManifest(
            previous,
            [file("a.py", 1, 100, "h1"), file("changed.py", 5, 500, "h5")],
            ["gone.py"]
        );
        expect(next["a.py"]).toEqual({mtime: 1, size: 100, hash: "h1"});
        expect(next["changed.py"]).toEqual({mtime: 5, size: 500, hash: "h5"});
        expect(next["gone.py"]).toBeUndefined();
        // and the NEXT diff against it is exactly the pass's outcome.
        const plan = DiffFileManifest([file("a.py", 1, 100, "h1"), file("changed.py", 5, 500, "h5")], next);
        expect(plan.keep.sort()).toEqual(["a.py", "changed.py"]);
        expect(plan.reindex).toEqual([]);
        expect(plan.prune).toEqual([]);
    });
});

describe("serializeManifest / deserializeManifest", () => {
    it("round-trips a manifest with a stable, sorted key order", () => {
        const manifest = manifestOf([
            file("z.py", 9, 90, "hz"),
            file("a.py", 1, 10, "ha"),
        ]);
        const json = serializeManifest(manifest);
        expect(json.indexOf('"a.py"')).toBeLessThan(json.indexOf('"z.py"'));
        expect(deserializeManifest(json)).toEqual(manifest);
    });

    it("refuses corrupt or foreign manifests (null → the safe re-index)", () => {
        expect(deserializeManifest("not json")).toBeNull();
        expect(deserializeManifest("[1,2]")).toBeNull();
        expect(deserializeManifest('{"a.py": "hash"}')).toBeNull();
        expect(deserializeManifest('{"a.py": {"mtime": "x", "size": 1, "hash": "h"}}')).toBeNull();
        expect(deserializeManifest('{"a.py": {"mtime": 1, "size": -3, "hash": "h"}}')).toBeNull();
        expect(deserializeManifest('{"a.py": {"mtime": 1, "size": 1}}')).toBeNull();
        expect(deserializeManifest("{}")).toEqual({});
    });
});

describe("removeFilesDocs — pruning deleted files' chunks", () => {
    it("drops every doc of the pruned files in one pass", () => {
        let index: VectorIndex = createEmptyIndex(LOCAL_PROVIDER_ID, LOCAL_EMBEDDING_DIMENSION);
        index = upsertDocs(index, [
            docOf("a.py", 1),
            docOf("a.py", 2),
            docOf("b.py", 1),
            docOf("c.py", 1),
        ]);
        const pruned = removeFilesDocs(index, ["a.py", "c.py"]);
        expect(pruned.docs.map((d) => d.file)).toEqual(["b.py"]);
        // an empty prune list is a no-op (same object identity).
        expect(removeFilesDocs(index, [])).toBe(index);
        // and the single-file sibling stays consistent with it.
        const chained = removeFileDocs(removeFileDocs(index, "a.py"), "c.py");
        expect(chained.docs).toHaveLength(1);
        expect(chained.docs[0]!.file).toBe("b.py");
    });
});

describe("IncrementalCountsLabel — the status line", () => {
    it("renders the N kept · M re-embedded · K pruned line", () => {
        expect(IncrementalCountsLabel({kept: 12, reindexed: 3, pruned: 1})).toBe("12 kept · 3 re-embedded · 1 pruned");
        expect(IncrementalCountsLabel({kept: 0, reindexed: 0, pruned: 0})).toBe("0 kept · 0 re-embedded · 0 pruned");
    });
});

describe("hashFileText — the manifest's content hash", () => {
    it("is deterministic and content-sensitive (md5)", () => {
        expect(hashFileText("print('hello')\n")).toBe(hashFileText("print('hello')\n"));
        expect(hashFileText("print('hello')\n")).not.toBe(hashFileText("print('goodbye')\n"));
        // the classic md5 empty-string digest pins the algorithm.
        expect(hashFileText("")).toBe("d41d8cd98f00b204e9800998ecf8427e");
    });
});
