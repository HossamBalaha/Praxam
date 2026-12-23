/**
 * vector-store.ts — the pure core of the Vector Store workbench (Tools ▸
 * Workbenches ▸ Vector Store…): an in-memory, persistable vector index
 * over the project's code, powering semantic snippet search beyond
 * trigram/name recall.
 *
 * Scope and honesty:
 *  - kNN is an EXACT scan over every document vector — no ANN
 *    approximation, no claims of sublinear time. For the tens of
 *    thousands of vectors a real project produces this is a few
 *    milliseconds; for a hostile million-vector index it is linear and
 *    that is the honest ceiling.
 *  - The LOCAL embedding provider is a deterministic hashed bag of
 *    word-unigrams + character-trigrams (FNV-1a hashing into 384
 *    dimensions, L2-normalized). It is NOT a neural embedding: it
 *    matches lexical/shape similarity ("find code that talks about
 *    shuffling a deck") — good enough for retrieval, offline, no
 *    dependencies, and the SAME text always produces the SAME vector.
 *  - The REMOTE provider (an OpenAI-compatible /embeddings endpoint
 *    configured in Settings → AI) produces real semantic vectors; its
 *    dimension is recorded in the index and MIXING providers is
 *    detected (dimension mismatch or a different provider label) so
 *    the index is never silently polluted by two vector spaces.
 *  - Serialization is compact JSON persisted by /api/vector-index at
 *    `.praxam/vector-index.json` with an 8 MB cap; an index that
 *    outgrows the cap loses its tail documents and carries an honest
 *    `truncated` flag ("index truncated — rebuild needed").
 *
 * Everything here is pure: no fetch, no fs, no localStorage — the
 * routes (persistence, remote calls) and the components (rendering)
 * live elsewhere. Fully unit-tested under vitest.
 */
import {md5} from "@/lib/md5";
import {parsePythonSymbols, type PythonSymbol} from "@/lib/python-symbols";

/* ================================================================== */
/*  Types                                                              */

/* ================================================================== */

/** The kinds of documents the corpus extractor produces. */
export type VectorDocKind = "function" | "class" | "method" | "comment" | "chunk";

/** One embedded corpus document — the unit the index stores and kNN
 *  ranks. `id` is stable (`file::line::kind::name`) so re-indexing a
 *  changed file replaces its old documents instead of duplicating. */
export interface VectorDoc {
    /** Stable identity — `${file}::${line}::${kind}::${name}`. */
    id: string;
    /** Project-relative display path ("My Folder/utils.py"). */
    file: string;
    /** 1-based start line of the span in the file. */
    line: number;
    kind: VectorDocKind;
    /** Symbol name, or a chunk label like "chunk 3". */
    name: string;
    /** The span's source text (capped by the extractor). */
    text: string;
    /** The embedding — dimension MUST equal the index's dimension. */
    vector: number[];
}

/** The persisted index — the whole state of the workbench. */
export interface VectorIndex {
    /** Shape version — a future layout change bumps this and refuses old files. */
    version: 1;
    /** Which provider embedded the corpus: "local" or "remote:<baseUrl>|<model>". */
    provider: string;
    /** The vector dimension every doc's vector must have. */
    dimension: number;
    docs: VectorDoc[];
    /** ISO timestamp of the last indexing batch. */
    indexedAt: string;
    /** True when serialization dropped tail docs to fit the 8 MB cap. */
    truncated: boolean;
    /** How many files the last full indexing run walked (progress honesty). */
    filesProcessed: number;
}

/** One kNN hit — the document plus its similarity score. */
export interface VectorHit {
    doc: VectorDoc;
    score: number;
}

/** One retrieved chunk for the chat RAG path — the {file, line, text}
 *  payload the /api/ai-chat request carries, plus rank metadata. */
export interface RetrievedChunk {
    file: string;
    line: number;
    kind: VectorDocKind;
    name: string;
    text: string;
    score: number;
}

/** A corpus document BEFORE embedding — what buildCorpusDocs extracts. */
export interface CorpusDoc {
    id: string;
    file: string;
    line: number;
    kind: VectorDocKind;
    name: string;
    text: string;
}

/* ================================================================== */
/*  Constants                                                          */

/* ================================================================== */

/** The local (offline, deterministic) provider's id / label. */
export const LOCAL_PROVIDER_ID = "local";
/** The local provider's fixed vector dimension. */
export const LOCAL_EMBEDDING_DIMENSION = 384;
/** Hard cap on the serialized index JSON (8 MB) — beyond it tail docs
 *  are dropped and the honest `truncated` flag is set. */
export const INDEX_MAX_BYTES = 8 * 1024 * 1024;
/** Chunk size for files without extractable symbols (non-code / script
 *  files) — fixed 40-line windows. */
export const CHUNK_LINES = 40;
/** Longest span (lines) any single document may carry — longer symbol
 *  bodies are cut at the cap (the preview still identifies them). */
export const MAX_DOC_LINES = 120;
/** Longest span (characters) any single document may carry. */
export const MAX_DOC_CHARS = 8000;
/** The chat RAG defaults: top-k and the similarity floor for the LOCAL
 *  provider (a hashed-bag score of 0.15 is a weak-but-real lexical
 *  overlap; below it the chunk is noise for the prompt). */
export const RAG_TOP_K = 5;
export const RAG_LOCAL_FLOOR = 0.15;

/* ================================================================== */
/*  Local embedding — hashed bag of words + char trigrams              */

/* ================================================================== */

/** FNV-1a 32-bit hash of a string (the classic constants; unsigned
 *  result) — deterministic across runs, platforms and Node versions. */
export function fnv1a(text: string): number {
    // The offset basis and prime of the 32-bit FNV-1a variant.
    let hash = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) {
        hash ^= text.charCodeAt(i);
        hash = Math.imul(hash, 0x01000193);
    }
    // >>> 0 keeps the result an unsigned 32-bit integer.
    return hash >>> 0;
}

/** Embed text with the LOCAL provider: lowercased word-unigrams
 *  (weight 2 — words carry the meaning) + character-trigrams over the
 *  whole text (weight 1 — shape / spelling tolerance), each hashed
 *  with FNV-1a into one of 384 buckets, then L2-normalized. Pure and
 *  deterministic: the same text always yields the same vector. */
export function embedLocal(text: string): number[] {
    // The accumulator — 384 zeroed buckets.
    const vector = new Array<number>(LOCAL_EMBEDDING_DIMENSION).fill(0);
    const normalized = text.toLowerCase();
    // Word unigrams — identifiers split on non-alphanumerics.
    const words = normalized.match(/[a-z0-9_]+/g) ?? [];
    for (const word of words) {
        const bucket = fnv1a(`w:${word}`) % LOCAL_EMBEDDING_DIMENSION;
        vector[bucket] += 2;
    }
    // Character trigrams over a space-padded copy so edge grams exist.
    const padded = `  ${normalized} `;
    for (let i = 0; i + 3 <= padded.length; i++) {
        const gram = padded.slice(i, i + 3);
        const bucket = fnv1a(`g:${gram}`) % LOCAL_EMBEDDING_DIMENSION;
        vector[bucket] += 1;
    }
    // L2-normalize so cosine similarity is a plain dot product.
    const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0));
    if (norm === 0) return vector;
    return vector.map((v) => v / norm);
}

/** Round every component to `places` decimals — applied at doc-build
 *  time so the serialized index stays compact (a full float64 repr is
 *  ~20 chars per number; 5 decimals cost ~8 and barely move cosine). */
export function roundVector(vector: readonly number[], places = 5): number[] {
    // 10^places as the quantizer (e.g. 100000 for 5 places).
    const scale = Math.pow(10, places);
    return vector.map((v) => Math.round(v * scale) / scale);
}

/** The provider label for a remote embeddings endpoint — the index's
 *  `provider` value. Mixing providers (a different base URL OR model)
 *  yields a different label and forces a re-index. */
export function remoteProviderLabel(baseUrl: string, model: string): string {
    return `remote:${baseUrl.trim()}|${model.trim()}`;
}

/* ================================================================== */
/*  Similarity + kNN                                                   */

/* ================================================================== */

/** Cosine similarity of two vectors ∈ [-1, 1] — 0 for length-mismatched
 *  or zero vectors (never NaN, never throws). */
export function cosineSimilarity(a: readonly number[], b: readonly number[]): number {
    if (a.length === 0 || a.length !== b.length) return 0;
    let dot = 0;
    let normA = 0;
    let normB = 0;
    for (let i = 0; i < a.length; i++) {
        dot += a[i]! * b[i]!;
        normA += a[i]! * a[i]!;
        normB += b[i]! * b[i]!;
    }
    if (normA === 0 || normB === 0) return 0;
    return dot / Math.sqrt(normA * normB);
}

/** Exact kNN: score every document against the query vector, return the
 *  top-k strongest first. Ties break by id so ordering is deterministic
 *  (a stable ranking keeps the UI and the tests reproducible). */
export function knnSearch(query: readonly number[], docs: readonly VectorDoc[], k: number): VectorHit[] {
    if (k <= 0 || docs.length === 0 || query.length === 0) return [];
    const hits = docs.map((doc) => ({doc, score: cosineSimilarity(query, doc.vector)}));
    hits.sort((x, y) => (y.score - x.score) || (x.doc.id < y.doc.id ? -1 : x.doc.id > y.doc.id ? 1 : 0));
    return hits.slice(0, k);
}

/* ================================================================== */
/*  Index merge operations (all pure — replace, never mutate)          */

/* ================================================================== */

/** Build an empty index for a provider + dimension (the reset starting
 *  point of an indexing run). */
export function createEmptyIndex(provider: string, dimension: number): VectorIndex {
    return {version: 1, provider, dimension, docs: [], indexedAt: new Date(0).toISOString(), truncated: false, filesProcessed: 0};
}

/** Add / update documents by id — a doc whose id already exists is
 *  REPLACED (same position), a new id is appended. */
export function upsertDocs(index: VectorIndex, docs: readonly VectorDoc[]): VectorIndex {
    if (docs.length === 0) return index;
    const byId = new Map(index.docs.map((doc) => [doc.id, doc]));
    for (const doc of docs) {
        byId.set(doc.id, doc);
    }
    return {...index, docs: [...byId.values()]};
}

/** Remove every document of one file (a deleted file's stale docs must
 *  not survive in the index). */
export function removeFileDocs(index: VectorIndex, file: string): VectorIndex {
    const kept = index.docs.filter((doc) => doc.file !== file);
    if (kept.length === index.docs.length) return index;
    return {...index, docs: kept};
}

/** Re-index one changed file ATOMICALLY: all of the file's old documents
 *  are dropped and the new set inserted in a single pass — a reader
 *  never observes a half-updated file (no duplicate spans, no stale
 *  lines). Documents whose vector dimension mismatches the index's are
 *  refused (the provider-mixing guard — the caller surfaces the error). */
export function reindexFile(index: VectorIndex, file: string, docs: readonly VectorDoc[]): VectorIndex {
    for (const doc of docs) {
        if (doc.vector.length !== index.dimension) {
            throw new Error(`Vector dimension mismatch: the index uses ${index.dimension} dimensions but a new document for ${file} carries ${doc.vector.length} — re-index the project with one provider.`);
        }
    }
    const others = index.docs.filter((doc) => doc.file !== file);
    return {...index, docs: [...others, ...docs]};
}

/** True when the index's provider/dimension cannot be extended with
 *  vectors from the labeled provider at the given dimension — the
 *  "mixing providers invalidates the index" check. */
export function providerMismatch(index: VectorIndex, provider: string, dimension: number): boolean {
    if (index.docs.length === 0) return false;
    return index.provider !== provider || index.dimension !== dimension;
}

/* ================================================================== */
/*  Serialization — compact JSON with the 8 MB cap                     */

/* ================================================================== */

/** Serialize an index to compact JSON. When the JSON exceeds
 *  INDEX_MAX_BYTES, tail documents are dropped in 10% cuts until it
 *  fits and `truncated: true` is set in the emitted JSON — the honest
 *  "index truncated — rebuild needed" flag the UI surfaces. */
export function serializeIndex(index: VectorIndex): { json: string; truncated: boolean } {
    let working: VectorIndex = {...index, truncated: false};
    let json = JSON.stringify(working);
    if (json.length <= INDEX_MAX_BYTES) return {json, truncated: false};
    // Over the cap — drop tail docs (10% cuts) until the JSON fits.
    while (working.docs.length > 0 && json.length > INDEX_MAX_BYTES) {
        const drop = Math.max(1, Math.floor(working.docs.length / 10));
        working = {...working, docs: working.docs.slice(0, Math.max(0, working.docs.length - drop)), truncated: true};
        json = JSON.stringify(working);
    }
    return {json, truncated: true};
}

/** Parse + VALIDATE a serialized index. Returns null for anything that
 *  is not a well-formed version-1 index (wrong shape, wrong version,
 *  non-numeric vectors, docs whose vector length ≠ dimension — those
 *  docs are dropped individually, a fully malformed file is refused). */
export function deserializeIndex(json: string): VectorIndex | null {
    let parsed: unknown;
    try {
        parsed = JSON.parse(json);
    } catch {
        return null;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const raw = parsed as Record<string, unknown>;
    if (raw.version !== 1) return null;
    if (typeof raw.provider !== "string" || raw.provider.length === 0) return null;
    if (typeof raw.dimension !== "number" || !Number.isFinite(raw.dimension) || raw.dimension <= 0) return null;
    if (typeof raw.indexedAt !== "string") return null;
    if (!Array.isArray(raw.docs)) return null;
    const dimension = raw.dimension;
    const docs: VectorDoc[] = [];
    for (const item of raw.docs) {
        if (!item || typeof item !== "object") continue;
        const doc = item as Record<string, unknown>;
        if (typeof doc.id !== "string" || typeof doc.file !== "string" || typeof doc.name !== "string" || typeof doc.text !== "string") continue;
        if (typeof doc.line !== "number" || !Number.isInteger(doc.line) || doc.line < 1) continue;
        const kind = doc.kind;
        if (kind !== "function" && kind !== "class" && kind !== "method" && kind !== "comment" && kind !== "chunk") continue;
        if (!Array.isArray(doc.vector) || doc.vector.length !== dimension) continue;
        if (!doc.vector.every((v) => typeof v === "number" && Number.isFinite(v))) continue;
        docs.push({id: doc.id.slice(0, 500), file: doc.file.slice(0, 300), line: doc.line, kind, name: doc.name.slice(0, 200), text: doc.text.slice(0, MAX_DOC_CHARS), vector: doc.vector as number[]});
    }
    return {
        version: 1,
        provider: raw.provider,
        dimension,
        docs,
        indexedAt: raw.indexedAt,
        truncated: raw.truncated === true,
        filesProcessed: typeof raw.filesProcessed === "number" && Number.isFinite(raw.filesProcessed) ? raw.filesProcessed : 0,
    };
}

/* ================================================================== */
/*  Corpus extraction — buildCorpusDocs (the chunker)                  */

/* ================================================================== */

/** The text extensions the indexer reads (anything else is skipped as
 *  binary — the same honesty as /api/ai-chat's blocklist, inverted). */
const TEXT_EXTENSIONS: ReadonlySet<string> = new Set([
    "py", "pyi", "js", "mjs", "cjs", "ts", "tsx", "jsx", "json", "jsonl", "md", "markdown", "txt", "csv", "tsv",
    "yml", "yaml", "toml", "ini", "cfg", "env", "sql", "html", "htm", "css", "scss", "less", "r", "rst", "tex",
    "sh", "bash", "zsh", "bat", "ps1", "graphql", "gql", "proto", "xml", "svg", "http", "rest", "jl", "lua", "php", "rb", "go", "rs", "java", "kt", "c", "h", "cpp", "hpp", "cs", "swift", "dart", "ex", "exs", "clj", "fsx", "m", "pl", "sas", "stata", "do",
]);

/** Extensionless file names that are still text (build scripts). */
const TEXT_BASENAMES: ReadonlySet<string> = new Set(["makefile", "dockerfile", "procfile", "rakefile", "gemfile", "license", "readme"]);

/** True when a project-relative path is indexable text (by extension or
 *  known basename) — the walk's filter. */
export function isIndexableTextPath(file: string): boolean {
    const base = file.split("/").pop() ?? "";
    const ext = base.includes(".") ? (base.split(".").pop() ?? "").toLowerCase() : "";
    if (ext) return TEXT_EXTENSIONS.has(ext);
    return TEXT_BASENAMES.has(base.toLowerCase());
}

/** Build the stable doc id for a corpus entry. */
function docId(file: string, line: number, kind: VectorDocKind, name: string): string {
    return `${file}::${line}::${kind}::${name}`.slice(0, 500);
}

/** Measure a line's indentation in space units (tabs expanded to 4 —
 *  mirrors the shared python-symbols convention). */
function indentOf(line: string): number {
    let count = 0;
    for (const ch of line) {
        if (ch === " ") count++;
        else if (ch === "\t") count += 4;
        else break;
    }
    return count;
}

/** True for a blank line or a comment-only line (never ends a block by
 *  itself — a comment inside a function keeps the span open). */
function isBlankOrComment(line: string): boolean {
    const trimmed = line.trim();
    return trimmed.length === 0 || trimmed.startsWith("#");
}

/** Cap a span's text: at most MAX_DOC_LINES lines AND MAX_DOC_CHARS
 *  characters (the head is kept — signature + body start is what both
 *  the embedding and the preview need). */
function capSpan(lines: readonly string[]): string {
    const byLines = lines.slice(0, MAX_DOC_LINES);
    let text = byLines.join("\n");
    if (text.length > MAX_DOC_CHARS) {
        text = text.slice(0, MAX_DOC_CHARS);
    }
    return text;
}

/** Type guard — only def/class/method symbols become corpus documents
 *  (the block keywords are fold hints, not corpus units). */
function isCorpusSymbol(sym: PythonSymbol): sym is PythonSymbol & { type: "function" | "class" | "method" } {
    return sym.type === "function" || sym.type === "class" || sym.type === "method";
}

/** Extract one Python file's corpus: every function / class / method
 *  span (via the shared parsePythonSymbols extractor the symbol palette
 *  uses — the SAME definition of "a symbol" everywhere in the app), the
 *  module docstring as one "comment" doc, and — when the file has no
 *  symbols at all (script-style files) — fixed 40-line chunks. Pure. */
export function buildCorpusDocs(file: string, source: string): CorpusDoc[] {
    const lines = source.split("\n");
    const docs: CorpusDoc[] = [];
    // The module docstring (a leading string statement) — one comment doc.
    const docstring = extractModuleDocstring(lines);
    if (docstring) {
        docs.push({id: docId(file, docstring.line, "comment", "(module docstring)"), file, line: docstring.line, kind: "comment", name: "(module docstring)", text: docstring.text});
    }
    // Symbol spans — def/class/method only.
    const symbols = parsePythonSymbols(source).filter(isCorpusSymbol);
    for (const sym of symbols) {
        const start = sym.line - 1;
        if (start < 0 || start >= lines.length) continue;
        // The span ends at the next non-blank, non-comment line whose
        // indentation is shallower-or-equal (the block boundary), or EOF.
        let end = lines.length;
        for (let j = start + 1; j < lines.length; j++) {
            if (isBlankOrComment(lines[j]!)) continue;
            if (indentOf(lines[j]!) <= sym.indent) {
                end = j;
                break;
            }
        }
        const text = capSpan(lines.slice(start, end));
        if (!text.trim()) continue;
        docs.push({id: docId(file, sym.line, sym.type, sym.name), file, line: sym.line, kind: sym.type, name: sym.name, text});
    }
    // No symbols (and no docstring) — a script-style or non-Python file:
    // fall back to fixed 40-line chunks of the whole source.
    if (docs.length === 0) {
        return chunkFile(file, lines);
    }
    return docs;
}

/** Fixed-window chunking (40 lines) for files without extractable
 *  symbols — non-code files and symbol-free scripts. Wholly-blank
 *  chunks are skipped (they carry nothing to embed). */
export function chunkFile(file: string, lines: readonly string[]): CorpusDoc[] {
    const docs: CorpusDoc[] = [];
    for (let start = 0; start < lines.length; start += CHUNK_LINES) {
        const slice = lines.slice(start, start + CHUNK_LINES);
        if (!slice.some((line) => line.trim().length > 0)) continue;
        const text = capSpan(slice);
        docs.push({id: docId(file, start + 1, "chunk", `chunk ${Math.floor(start / CHUNK_LINES) + 1}`), file, line: start + 1, kind: "chunk", name: `chunk ${Math.floor(start / CHUNK_LINES) + 1}`, text});
    }
    return docs;
}

/** Pull a leading module docstring out of a file's lines (the first
 *  non-comment statement when it is a triple-quoted string). Returns
 *  null when the file has none. */
function extractModuleDocstring(lines: readonly string[]): { line: number; text: string } | null {
    // Find the first non-blank, non-comment line — the docstring must
    // be the first statement.
    let first = -1;
    for (let i = 0; i < lines.length; i++) {
        if (isBlankOrComment(lines[i]!)) continue;
        first = i;
        break;
    }
    if (first < 0) return null;
    const opener = /^\s*(?:[rRbBuU]{0,2})("""|''')/.exec(lines[first]!);
    if (!opener) return null;
    const quote = opener[1];
    const rest = lines[first]!.slice(lines[first]!.indexOf(quote) + 3);
    // Single-line docstring (""""…""" on one line).
    if (rest.includes(quote)) {
        const body = rest.slice(0, rest.indexOf(quote));
        if (!body.trim()) return null;
        return {line: first + 1, text: body.trim().slice(0, MAX_DOC_CHARS)};
    }
    // Multi-line docstring — collect until the closing quotes.
    const body: string[] = [rest];
    for (let j = first + 1; j < lines.length; j++) {
        if (lines[j]!.includes(quote)) {
            body.push(lines[j]!.slice(0, lines[j]!.indexOf(quote)));
            const text = body.join("\n").trim();
            if (!text) return null;
            return {line: first + 1, text: text.slice(0, MAX_DOC_CHARS)};
        }
        body.push(lines[j]!);
    }
    return null;
}

/* ================================================================== */
/*  Corpus → embedded documents                                        */

/* ================================================================== */

/** Attach a vector to a corpus doc (the vector rounded for compact
 *  serialization — see roundVector). */
export function corpusDocToVectorDoc(doc: CorpusDoc, vector: readonly number[]): VectorDoc {
    return {...doc, vector: roundVector(vector)};
}

/** Embed a whole corpus with the LOCAL provider (batch convenience —
 *  deterministic, offline, always available). */
export function embedCorpusLocal(docs: readonly CorpusDoc[]): VectorDoc[] {
    return docs.map((doc) => corpusDocToVectorDoc(doc, embedLocal(doc.text)));
}

/* ================================================================== */
/*  Chat RAG retrieval — the pure selection logic                      */

/* ================================================================== */

/** Select the retrieved chunks for a chat message: embed the query
 *  (LOCAL provider by default — always available; a remote index
 *  passes an `embed` override), rank by cosine, SKIP everything below
 *  the similarity floor, DEDUPE by file+line, cap at k (5). Pure. */
export function selectRetrieved(query: string, index: VectorIndex, opts: { k?: number; floor?: number; embed?: (text: string) => number[] } = {}): RetrievedChunk[] {
    const k = opts.k ?? RAG_TOP_K;
    const floor = opts.floor ?? RAG_LOCAL_FLOOR;
    const embed = opts.embed ?? embedLocal;
    const trimmed = query.trim();
    if (!trimmed || index.docs.length === 0) return [];
    const queryVector = embed(trimmed);
    if (queryVector.length === 0) return [];
    // Rank everything once, then walk strongest-first applying floor,
    // dedupe and the cap (knnSearch is exact — see the header honesty).
    const ranked = knnSearch(queryVector, index.docs, index.docs.length);
    const seen = new Set<string>();
    const out: RetrievedChunk[] = [];
    for (const hit of ranked) {
        if (hit.score < floor) break;
        const key = `${hit.doc.file}::${hit.doc.line}`;
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({file: hit.doc.file, line: hit.doc.line, kind: hit.doc.kind, name: hit.doc.name, text: hit.doc.text, score: hit.score});
        if (out.length >= k) break;
    }
    return out;
}

/* ================================================================== */
/*  Incremental indexing — the per-file manifest + the diff logic      */
/*                                                                     */
/*  A project-wide pass does not have to re-embed everything: a       */
/*  per-file manifest {path → {mtime, size, hash}} persisted BESIDE    */
/*  the index (`.praxam/vector-manifest.json`) lets the pass keep      */
/*  the chunks / embeddings of unchanged files, re-embed only the     */
/*  changed ones, and prune the deleted files' docs. Everything in     */
/*  this section is pure — the /api/vector-index route feeds it the    */
/*  walk's fresh stats + content hashes and persists what it returns. */
/* ================================================================== */

/** One file's recorded fingerprint (the change detector's inputs). */
export interface VectorManifestEntry {
    /** The file's modification time, ms since the epoch. */
    mtime: number;
    /** The file's size in bytes. */
    size: number;
    /** An md5 of the file's text — the tie-breaker for a same-second
     *  rewrite or a copy that preserved the timestamp. */
    hash: string;
}

/** The persisted manifest: display path → the file's fingerprint. */
export type VectorFileManifest = Record<string, VectorManifestEntry>;

/** One walk file with its freshly measured fingerprint (the diff's
 *  "current" side — the route stats each file and hashes its text). */
export interface ManifestFileInput {
    path: string;
    mtime: number;
    size: number;
    hash: string;
}

/** One incremental pass plan: the keep / reindex / prune file sets. */
export interface IncrementalPlan {
    /** Unchanged files whose chunks + embeddings stay as they are. */
    keep: string[];
    /** New or changed files to re-embed (their old docs swap out). */
    reindex: string[];
    /** Manifest paths that left the project — their docs are pruned. */
    prune: string[];
}

/** The pass counts the route reports and the dialog shows. */
export interface IncrementalCounts {
    kept: number;
    reindexed: number;
    pruned: number;
}

/** The honest status line for an incremental pass ("N kept · M
 *  re-embedded · K pruned") — the dialog's replacement for the old
 *  every-run-rebuilds note. Pure. */
export function IncrementalCountsLabel(counts: IncrementalCounts): string {
    return `${counts.kept} kept · ${counts.reindexed} re-embedded · ${counts.pruned} pruned`;
}

/** The md5 content hash the manifest's `hash` field carries (lib/md5's
 *  pure RFC-1321 — deterministic across engines, no node built-ins, so
 *  the route and the tests can compute it identically). */
export function hashFileText(text: string): string {
    return md5(text);
}

/** Plan one incremental pass: diff the walk's fresh fingerprints
 *  against the previous manifest. A file is KEPT only when its
 *  fingerprint is byte-identical on all three axes AND its docs are
 *  actually in the index (an unchanged file whose docs were lost — the
 *  8 MB cap drops tail docs — re-embeds rather than staying missing);
 *  everything else current re-embeds; previous paths that left the
 *  walk prune. `indexedFiles` is the set of files the loaded index has
 *  docs for (omit it to trust the manifest alone). Pure. */
export function DiffFileManifest(
    current: readonly ManifestFileInput[],
    previous: VectorFileManifest | null,
    indexedFiles?: ReadonlySet<string> | readonly string[]
): IncrementalPlan {
    const indexed = indexedFiles
        ? indexedFiles instanceof Set ? indexedFiles : new Set(indexedFiles)
        : null;
    const keep: string[] = [];
    const reindex: string[] = [];
    const currentPaths = new Set(current.map((file) => file.path));
    for (const file of current) {
        const entry = previous?.[file.path];
        const unchanged = entry !== undefined && entry.mtime === file.mtime && entry.size === file.size && entry.hash === file.hash;
        const docsPresent = indexed === null || indexed.has(file.path);
        if (unchanged && docsPresent) keep.push(file.path);
        else reindex.push(file.path);
    }
    const prune: string[] = [];
    for (const path of Object.keys(previous ?? {})) {
        if (!currentPaths.has(path)) prune.push(path);
    }
    return {keep, reindex, prune};
}

/** The manifest AFTER a pass: the fresh fingerprints of every re-indexed
 *  (and kept) file, minus the pruned paths — what the route persists
 *  beside the index for the NEXT diff. Pure. */
export function MergeManifest(
    previous: VectorFileManifest,
    fresh: readonly ManifestFileInput[],
    pruned: readonly string[]
): VectorFileManifest {
    const next: VectorFileManifest = {...previous};
    for (const path of pruned) delete next[path];
    for (const file of fresh) {
        next[file.path] = {mtime: file.mtime, size: file.size, hash: file.hash};
    }
    return next;
}

/** Serialize a manifest to compact JSON (stable key order via
 *  Object.keys sort — the file diff stays deterministic). Pure. */
export function serializeManifest(manifest: VectorFileManifest): string {
    const ordered: VectorFileManifest = {};
    for (const path of Object.keys(manifest).sort()) {
        ordered[path] = manifest[path]!;
    }
    return JSON.stringify(ordered);
}

/** Parse + validate a persisted manifest. Returns null for anything that
 *  is not a well-formed {path → {mtime, size, hash}} object (a corrupt or
 *  foreign file is treated as "no manifest" → the next pass re-embeds,
 *  which is the safe direction: too much work, never stale docs).
 *  Pure. */
export function deserializeManifest(json: string): VectorFileManifest | null {
    let parsed: unknown;
    try {
        parsed = JSON.parse(json);
    } catch {
        return null;
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return null;
    const raw = parsed as Record<string, unknown>;
    const out: VectorFileManifest = {};
    for (const [path, entry] of Object.entries(raw)) {
        if (typeof path !== "string" || path.length === 0 || path.length > 300) continue;
        if (!entry || typeof entry !== "object" || Array.isArray(entry)) return null;
        const record = entry as Record<string, unknown>;
        if (typeof record.mtime !== "number" || !Number.isFinite(record.mtime)) return null;
        if (typeof record.size !== "number" || !Number.isFinite(record.size) || record.size < 0) return null;
        if (typeof record.hash !== "string" || record.hash.length === 0 || record.hash.length > 64) return null;
        out[path] = {mtime: record.mtime, size: record.size, hash: record.hash};
    }
    return out;
}

/** Remove every document of the given files in one pass (a deleted
 *  file's stale docs must not survive an incremental update). Pure. */
export function removeFilesDocs(index: VectorIndex, files: readonly string[]): VectorIndex {
    const drop = new Set(files);
    const kept = index.docs.filter((doc) => !drop.has(doc.file));
    if (kept.length === index.docs.length) return index;
    return {...index, docs: kept};
}
