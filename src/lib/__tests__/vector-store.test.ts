/**
 * vector-store.test.ts — the pure core of the Vector Store workbench:
 * the local deterministic embedding (FNV-1a hashed bag, determinism +
 * L2 normalization), cosine similarity (orthogonal / identical /
 * negative), exact kNN ordering, the index merge operations
 * (upsert / remove / atomic re-index / provider-mixing refusal), the
 * compact serialization with the 8 MB cap + truncated flag, the corpus
 * extractor (Python symbols via the shared parser, module docstring,
 * 40-line chunk fallback) and the chat-RAG retrieval selection (floor,
 * file+line dedupe, cap 5).
 */
import {describe, expect, it} from "vitest";
import {
    buildCorpusDocs,
    chunkFile,
    cosineSimilarity,
    createEmptyIndex,
    deserializeIndex,
    embedCorpusLocal,
    embedLocal,
    INDEX_MAX_BYTES,
    isIndexableTextPath,
    knnSearch,
    LOCAL_EMBEDDING_DIMENSION,
    LOCAL_PROVIDER_ID,
    providerMismatch,
    RAG_LOCAL_FLOOR,
    RAG_TOP_K,
    reindexFile,
    remoteProviderLabel,
    removeFileDocs,
    roundVector,
    selectRetrieved,
    serializeIndex,
    upsertDocs,
    type VectorDoc,
    type VectorIndex,
} from "../vector-store";

/* ── helpers ─────────────────────────────────────────────────────── */

/** Build one embedded doc the quick way (a local embedding of its text). */
function makeDoc(file: string, line: number, kind: VectorDoc["kind"], name: string, text: string): VectorDoc {
    return {id: `${file}::${line}::${kind}::${name}`, file, line, kind, name, text, vector: roundVector(embedLocal(text))};
}

/** Build a small local index from text snippets (one chunk doc each). */
function makeIndex(texts: string[]): VectorIndex {
    const docs = texts.map((text, i) => makeDoc(`f${i}.py`, i + 1, "chunk", `chunk ${i + 1}`, text));
    return {version: 1, provider: LOCAL_PROVIDER_ID, dimension: LOCAL_EMBEDDING_DIMENSION, docs, indexedAt: "2025-01-01T00:00:00.000Z", truncated: false, filesProcessed: texts.length};
}

/* ── the local embedding ─────────────────────────────────────────── */

describe("the local deterministic embedding", () => {
    it("is deterministic — the same text always yields the same vector", () => {
        const a = embedLocal("shuffle a deck of cards and deal five hands");
        const b = embedLocal("shuffle a deck of cards and deal five hands");
        expect(a).toEqual(b);
    });

    it("produces a 384-dimensional L2-normalized vector", () => {
        const vector = embedLocal("normalize me");
        expect(vector.length).toBe(LOCAL_EMBEDDING_DIMENSION);
        // The L2 norm is exactly 1 (to float tolerance).
        const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0));
        expect(Math.abs(norm - 1)).toBeLessThan(1e-9);
    });

    it("different texts embed differently; an empty text yields a near-zero vector", () => {
        expect(embedLocal("alpha beta")).not.toEqual(embedLocal("gamma delta"));
        // An empty text has no words and only the whitespace trigram —
        // at most ONE unit bucket, so its L1 mass is ≤ 1 (a de-facto
        // zero for retrieval; selectRetrieved trims empty queries away).
        const empty = embedLocal("");
        const mass = empty.reduce((sum, v) => sum + Math.abs(v), 0);
        expect(mass).toBeLessThanOrEqual(1);
        expect(empty.filter((v) => v !== 0).length).toBeLessThanOrEqual(1);
    });

    it("roundVector quantizes without breaking the shape", () => {
        const rounded = roundVector([0.123456789, -0.987654321], 5);
        expect(rounded).toEqual([0.12346, -0.98765]);
    });

    it("the remote provider label encodes the endpoint + model", () => {
        expect(remoteProviderLabel("http://localhost:11434", "nomic-embed")).toBe("remote:http://localhost:11434|nomic-embed");
    });
});

/* ── cosine similarity ───────────────────────────────────────────── */

describe("cosine similarity", () => {
    it("identical vectors → 1, orthogonal → 0, opposite → -1", () => {
        expect(cosineSimilarity([1, 2, 3], [1, 2, 3])).toBeCloseTo(1, 12);
        expect(cosineSimilarity([1, 0], [0, 1])).toBeCloseTo(0, 12);
        expect(cosineSimilarity([1, 0], [-1, 0])).toBeCloseTo(-1, 12);
    });

    it("length-mismatched and zero vectors → 0 (never NaN, never throws)", () => {
        expect(cosineSimilarity([1, 0], [1, 0, 0])).toBe(0);
        expect(cosineSimilarity([], [])).toBe(0);
        expect(cosineSimilarity([0, 0], [1, 1])).toBe(0);
    });

    it("scale-invariant (cosine ignores magnitude)", () => {
        expect(cosineSimilarity([1, 1], [100, 100])).toBeCloseTo(1, 12);
    });
});

/* ── exact kNN ───────────────────────────────────────────────────── */

describe("kNN search (exact scan)", () => {
    it("orders hits strongest-first and respects k", () => {
        const docs = [
            makeDoc("a.py", 1, "function", "alpha", "compute the mean of a list of numbers"),
            makeDoc("b.py", 1, "function", "beta", "compute the mean and variance of samples"),
            makeDoc("c.py", 1, "class", "Gamma", "render an html page with a chart"),
        ];
        const query = embedLocal("compute the mean of a list of numbers");
        const hits = knnSearch(query, docs, 2);
        expect(hits.length).toBe(2);
        // The two "mean" docs outrank the html one, in similarity order.
        expect(hits[0]!.doc.id).not.toContain("Gamma");
        expect(hits[1]!.doc.id).not.toContain("Gamma");
        expect(hits[0]!.score).toBeGreaterThanOrEqual(hits[1]!.score);
        // Scores live in [0, 1] for these non-negative embeddings.
        expect(hits[0]!.score).toBeLessThanOrEqual(1);
    });

    it("k=0, an empty index or an empty query returns nothing", () => {
        const doc = makeDoc("a.py", 1, "chunk", "chunk 1", "hello");
        expect(knnSearch([1, 0], [], 5)).toEqual([]);
        expect(knnSearch([1, 0], [doc], 0)).toEqual([]);
        expect(knnSearch([], [doc], 5)).toEqual([]);
    });

    it("ties break deterministically by id", () => {
        // Two IDENTICAL vectors — the ranking must be stable by id.
        const first = {...makeDoc("z.py", 1, "chunk", "chunk 1", "identical text"), id: "z.py::1::chunk::chunk 1"};
        const second = {...makeDoc("a.py", 1, "chunk", "chunk 1", "identical text"), id: "a.py::1::chunk::chunk 1"};
        const hits = knnSearch(embedLocal("identical text"), [first, second], 2);
        expect(hits.map((hit) => hit.doc.id)).toEqual([second.id, first.id]);
    });
});

/* ── index merge operations ──────────────────────────────────────── */

describe("index merge operations", () => {
    it("upsertDocs replaces by id and appends new ids", () => {
        const base = createEmptyIndex(LOCAL_PROVIDER_ID, 2);
        const docA1: VectorDoc = {id: "a::1", file: "a.py", line: 1, kind: "chunk", name: "c1", text: "one", vector: [1, 0]};
        const docB: VectorDoc = {id: "b::1", file: "b.py", line: 1, kind: "chunk", name: "c1", text: "two", vector: [0, 1]};
        let index = upsertDocs(base, [docA1, docB]);
        expect(index.docs.map((doc) => doc.id).sort()).toEqual(["a::1", "b::1"]);
        // The replacement — same id, new text/vector.
        const docA2: VectorDoc = {...docA1, text: "one updated", vector: [0.6, 0.8]};
        index = upsertDocs(index, [docA2]);
        expect(index.docs.length).toBe(2);
        expect(index.docs.find((doc) => doc.id === "a::1")?.text).toBe("one updated");
        // An empty upsert is a no-op (same reference).
        expect(upsertDocs(index, [])).toBe(index);
    });

    it("removeFileDocs drops every doc of the file and no-ops for unknown files", () => {
        let index = createEmptyIndex(LOCAL_PROVIDER_ID, 2);
        index = upsertDocs(index, [
            {id: "a::1", file: "a.py", line: 1, kind: "chunk", name: "c", text: "x", vector: [1, 0]},
            {id: "a::2", file: "a.py", line: 2, kind: "chunk", name: "c", text: "y", vector: [0, 1]},
            {id: "b::1", file: "b.py", line: 1, kind: "chunk", name: "c", text: "z", vector: [1, 1]},
        ]);
        const pruned = removeFileDocs(index, "a.py");
        expect(pruned.docs.map((doc) => doc.file)).toEqual(["b.py"]);
        // Unknown file — unchanged reference.
        expect(removeFileDocs(pruned, "nope.py")).toBe(pruned);
    });

    it("reindexFile swaps a file's docs atomically (old spans never survive)", () => {
        let index = createEmptyIndex(LOCAL_PROVIDER_ID, 2);
        index = upsertDocs(index, [
            {id: "a::1", file: "a.py", line: 1, kind: "chunk", name: "c1", text: "old one", vector: [1, 0]},
            {id: "a::2", file: "a.py", line: 2, kind: "chunk", name: "c2", text: "old two", vector: [0, 1]},
            {id: "b::1", file: "b.py", line: 1, kind: "chunk", name: "c1", text: "keep me", vector: [1, 1]},
        ]);
        const next = reindexFile(index, "a.py", [
            {id: "a::9", file: "a.py", line: 9, kind: "function", name: "fresh", text: "brand new", vector: [0.7, 0.7]},
        ]);
        // The file's old docs are gone, the new one landed, b.py untouched.
        expect(next.docs.map((doc) => doc.id).sort()).toEqual(["a::9", "b::1"]);
    });

    it("reindexFile refuses vectors of the wrong dimension (the provider-mixing guard)", () => {
        const index = createEmptyIndex(LOCAL_PROVIDER_ID, 384);
        expect(() => reindexFile(index, "a.py", [{id: "a::1", file: "a.py", line: 1, kind: "chunk", name: "c", text: "x", vector: [0.1, 0.2]}])).toThrow(/dimension mismatch/i);
    });

    it("providerMismatch flags a different label or dimension once docs exist", () => {
        const index = makeIndex(["hello world"]);
        expect(providerMismatch(index, LOCAL_PROVIDER_ID, LOCAL_EMBEDDING_DIMENSION)).toBe(false);
        expect(providerMismatch(index, "remote:http://x|y", 1536)).toBe(true);
        expect(providerMismatch(index, LOCAL_PROVIDER_ID, 1536)).toBe(true);
        // An empty index can be extended by anything.
        expect(providerMismatch(createEmptyIndex("local", 384), "remote:http://x|y", 1536)).toBe(false);
    });
});

/* ── serialization ───────────────────────────────────────────────── */

describe("serialization (compact JSON + the 8 MB cap)", () => {
    it("round-trips an index exactly (ids, vectors, metadata)", () => {
        const index = makeIndex(["def alpha():", "class Greeter: pass", "print('chunked')"]);
        const {json, truncated} = serializeIndex(index);
        expect(truncated).toBe(false);
        const back = deserializeIndex(json);
        expect(back).not.toBeNull();
        expect(back!.docs).toEqual(index.docs);
        expect(back!.provider).toBe(LOCAL_PROVIDER_ID);
        expect(back!.dimension).toBe(LOCAL_EMBEDDING_DIMENSION);
        expect(back!.indexedAt).toBe(index.indexedAt);
        expect(back!.truncated).toBe(false);
        expect(back!.filesProcessed).toBe(index.filesProcessed);
    });

    it("drops tail docs and sets the honest truncated flag over the cap", () => {
        // ~10 KB per doc (8 000-char text + a 384-dim vector) — 1 000 docs
        // is ~10 MB of JSON, comfortably over the 8 MB cap.
        const bigVector = roundVector(new Array(LOCAL_EMBEDDING_DIMENSION).fill(0.5));
        const docs: VectorDoc[] = Array.from({length: 1000}, (_, i) => ({
            id: `big.py::${i + 1}::chunk::chunk ${i + 1}`,
            file: "big.py",
            line: i + 1,
            kind: "chunk",
            name: `chunk ${i + 1}`,
            text: "k".repeat(8000),
            vector: bigVector,
        }));
        const index: VectorIndex = {version: 1, provider: LOCAL_PROVIDER_ID, dimension: LOCAL_EMBEDDING_DIMENSION, docs, indexedAt: "2025-01-01T00:00:00.000Z", truncated: false, filesProcessed: 1};
        const {json, truncated} = serializeIndex(index);
        expect(truncated).toBe(true);
        expect(json.length).toBeLessThanOrEqual(INDEX_MAX_BYTES);
        // The surviving index keeps its head docs and carries the flag.
        const back = deserializeIndex(json);
        expect(back).not.toBeNull();
        expect(back!.truncated).toBe(true);
        expect(back!.docs.length).toBeGreaterThan(0);
        expect(back!.docs.length).toBeLessThan(docs.length);
    });

    it("deserializeIndex refuses malformed payloads", () => {
        expect(deserializeIndex("not json")).toBeNull();
        expect(deserializeIndex("[]")).toBeNull();
        expect(deserializeIndex("{}")).toBeNull();
        // Wrong version.
        expect(deserializeIndex(JSON.stringify({version: 2, provider: "local", dimension: 4, docs: [], indexedAt: "x"}))).toBeNull();
        // A doc whose vector length ≠ the header dimension is dropped.
        const withBadDoc = JSON.stringify({
            version: 1,
            provider: "local",
            dimension: 2,
            docs: [
                {id: "ok", file: "a.py", line: 1, kind: "chunk", name: "c", text: "x", vector: [1, 0]},
                {id: "bad", file: "a.py", line: 2, kind: "chunk", name: "c", text: "y", vector: [1, 0, 0]},
            ],
            indexedAt: "x",
        });
        const parsed = deserializeIndex(withBadDoc);
        expect(parsed?.docs.map((doc) => doc.id)).toEqual(["ok"]);
    });
});

/* ── corpus extraction ───────────────────────────────────────────── */

/* ── corpus fixture (shared by the extraction + embedding tests) ── */
const pythonSource = [
    `"""Deck utilities for the card lab."""`,
    ``,
    `def shuffle_deck(deck):`,
    `    """Shuffle and return the deck."""`,
    `    return reversed(deck)`,
    ``,
    ``,
    `class Greeter:`,
    `    def hello(self, name):`,
    `        return f"hi {name}"`,
    ``,
    `print("top-level script code")`,
].join("\n");

describe("corpus extraction (buildCorpusDocs)", () => {
    it("extracts the module docstring, functions, classes and methods with their lines", () => {
        const docs = buildCorpusDocs("cards.py", pythonSource);
        const kinds = docs.map((doc) => `${doc.kind}:${doc.name}:${doc.line}`);
        expect(kinds).toContain("comment:(module docstring):1");
        expect(kinds).toContain("function:shuffle_deck:3");
        expect(kinds).toContain("class:Greeter:8");
        expect(kinds).toContain("method:hello:9");
        // The function's span carries its body text.
        const fn = docs.find((doc) => doc.name === "shuffle_deck")!;
        expect(fn.text).toContain("reversed(deck)");
        // Stable ids — re-indexing replaces instead of duplicating.
        const again = buildCorpusDocs("cards.py", pythonSource);
        expect(again.map((doc) => doc.id)).toEqual(docs.map((doc) => doc.id));
    });

    it("falls back to fixed 40-line chunks when a file has no symbols", () => {
        const script = Array.from({length: 95}, (_, i) => `print("line ${i + 1}")`).join("\n");
        const docs = buildCorpusDocs("script.py", script);
        expect(docs.length).toBe(3);
        expect(docs.every((doc) => doc.kind === "chunk")).toBe(true);
        expect(docs[0]!.line).toBe(1);
        expect(docs[1]!.line).toBe(41);
        expect(docs[2]!.line).toBe(81);
        // chunkFile skips wholly-blank windows.
        expect(chunkFile("x.txt", ["", "  ", ""])).toEqual([]);
    });

    it("indexes markdown/text files as chunks too", () => {
        const docs = buildCorpusDocs("README.md", "# Title\n\nSome prose here.\n".repeat(10));
        expect(docs.length).toBeGreaterThan(0);
        expect(docs[0]!.kind).toBe("chunk");
    });

    it("caps long symbol spans at the line/char ceilings", () => {
        const long = ["def huge():", ...Array.from({length: 400}, () => "    pass")].join("\n");
        const docs = buildCorpusDocs("huge.py", long);
        const fn = docs.find((doc) => doc.name === "huge")!;
        expect(fn.text.split("\n").length).toBeLessThanOrEqual(120);
    });

    it("isIndexableTextPath filters the walk (code + text in, binaries out)", () => {
        expect(isIndexableTextPath("a/b.py")).toBe(true);
        expect(isIndexableTextPath("notes/README.md")).toBe(true);
        expect(isIndexableTextPath("Makefile")).toBe(true);
        expect(isIndexableTextPath("img/logo.png")).toBe(false);
        expect(isIndexableTextPath("data/export.xlsx")).toBe(false);
    });
});

/* ── chat RAG retrieval selection ────────────────────────────────── */

describe("selectRetrieved (the RAG selection logic)", () => {
    it("returns the top-k chunks above the floor, strongest first", () => {
        const index = makeIndex([
            "def shuffle_deck(deck): return random.shuffle(deck)",
            "def deal_hands(deck, n): return deck[:n]",
            "<html><body>a landing page</body></html>",
        ]);
        const picked = selectRetrieved("how do I shuffle a deck of cards", index, {k: 2, floor: 0.05});
        expect(picked.length).toBe(2);
        expect(picked[0]!.score).toBeGreaterThanOrEqual(picked[1]!.score);
        // The html doc never outranks the deck docs.
        expect(picked.every((chunk) => chunk.text.includes("deck"))).toBe(true);
    });

    it("skips chunks below the similarity floor", () => {
        const index = makeIndex(["def shuffle_deck(deck): return random.shuffle(deck)"]);
        const query = "shuffle a deck of cards";
        // A floor ABOVE the chunk's real similarity rejects it — the
        // mechanism the 0.15 default uses to cut noise.
        expect(selectRetrieved(query, index, {floor: 0.99})).toEqual([]);
        // An explicit 0 floor admits anything non-negative.
        expect(selectRetrieved(query, index, {floor: 0}).length).toBe(1);
        // The default floor (0.15 for the local provider) is the spec'd cut.
        expect(RAG_LOCAL_FLOOR).toBe(0.15);
    });

    it("dedupes by file+line (the strongest hit per location wins)", () => {
        // Two docs that share file+line but differ in id — only the
        // stronger one may ride the prompt.
        const docA = makeDoc("same.py", 5, "function", "alpha", "shuffle a deck of cards");
        const docB = makeDoc("same.py", 5, "chunk", "chunk 1", "shuffle a deck of cards now");
        const index: VectorIndex = {...makeIndex([]), docs: [docA, docB]};
        const picked = selectRetrieved("shuffle a deck of cards", index, {k: 5, floor: 0});
        expect(picked.length).toBe(1);
        expect(picked[0]!.file).toBe("same.py");
        expect(picked[0]!.line).toBe(5);
    });

    it("caps at the default top-5 (RAG_TOP_K)", () => {
        // Ten near-identical docs across distinct lines — only 5 ride.
        const docs = Array.from({length: 10}, (_, i) => makeDoc("many.py", i + 1, "chunk", `chunk ${i + 1}`, "shuffle a deck of cards and deal hands"));
        const index: VectorIndex = {...makeIndex([]), docs};
        const picked = selectRetrieved("shuffle a deck of cards", index);
        expect(picked.length).toBe(RAG_TOP_K);
        expect(RAG_TOP_K).toBe(5);
        // The defaults are the spec'd floor.
        expect(RAG_LOCAL_FLOOR).toBe(0.15);
    });

    it("an empty query or empty index retrieves nothing", () => {
        expect(selectRetrieved("   ", makeIndex(["x"]))).toEqual([]);
        expect(selectRetrieved("anything", createEmptyIndex("local", LOCAL_EMBEDDING_DIMENSION))).toEqual([]);
    });

    it("embedCorpusLocal attaches rounded local vectors to every corpus doc", () => {
        const corpus = buildCorpusDocs("cards.py", pythonSource);
        const embedded = embedCorpusLocal(corpus);
        expect(embedded.length).toBe(corpus.length);
        for (const doc of embedded) {
            expect(doc.vector.length).toBe(LOCAL_EMBEDDING_DIMENSION);
            // Rounded to 5 places — the serialized form stays compact.
            expect(doc.vector.every((v) => Math.abs(v * 100000 - Math.round(v * 100000)) < 1e-6)).toBe(true);
        }
    });
});
