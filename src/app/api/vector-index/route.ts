import {NextResponse, type NextRequest} from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import {getScriptsRoot, listFolders, restoreActiveProjectRoot, type FileInfo, type FolderInfo} from "@/lib/scripts";
import {classifyAiError, type SanitizedProvider, sanitizeProvider} from "@/lib/ai";
import {fetchProviderEmbeddings} from "@/lib/embeddings-remote";
import {
    buildCorpusDocs,
    corpusDocToVectorDoc,
    createEmptyIndex,
    deserializeIndex,
    deserializeManifest,
    DiffFileManifest,
    embedLocal,
    hashFileText,
    INDEX_MAX_BYTES,
    isIndexableTextPath,
    LOCAL_PROVIDER_ID,
    type ManifestFileInput,
    MergeManifest,
    removeFilesDocs,
    serializeIndex,
    serializeManifest,
    type VectorDoc,
    type VectorFileManifest,
    type VectorIndex,
    remoteProviderLabel,
    selectRetrieved,
} from "@/lib/vector-store";

/**
 * /api/vector-index — the persistence + search surface of the Vector
 * Store workbench (Tools ▸ Workbenches ▸ Vector Store…).
 *
 * The index lives at `<project-root>/.praxam/vector-index.json` — the
 * SAME project-scoped storage pattern as .praxam/settings.json (the
 * active project root, never the app root; the .praxam folder created
 * on demand; atomic tmp+rename writes with a direct-write fallback).
 *
 *   GET                       → status: { ok, exists, docsCount, files,
 *                                provider, dimension, indexedAt,
 *                                sizeBytes, truncated }
 *   POST { action: "plan" }   → the deterministic walk order: every
 *                                indexable text file's display path, the
 *                                existing index status and
 *                                incremental: true (this route persists
 *                                the per-file manifest, so the client's
 *                                pass can keep unchanged embeddings).
 *   POST { action: "index", skip, batch, provider?, reset? }
 *                              → process the next `batch` files (the
 *                                walk slice at `skip`) INCREMENTALLY:
 *                                the per-file manifest persisted beside
 *                                the index (.praxam/vector-manifest.json
 *                                — {path → {mtime, size, hash}}) lets
 *                                the slice's unchanged files KEEP their
 *                                chunks + embeddings, changed files
 *                                re-embed, and manifest paths that left
 *                                the project prune (their stale docs
 *                                drop + their manifest entries die).
 *                                The response carries this batch's
 *                                {kept, reindexed, pruned} counts —
 *                                the dialog sums them across batches
 *                                into "N kept · M re-embedded · K pruned".
 *                                Everything merges into the index file
 *                                ATOMICALLY per batch and persists;
 *                                stateful across calls ONLY through the
 *                                index + manifest files themselves
 *                                (stateless route — a crash mid-run
 *                                leaves a valid partial index; the
 *                                next pass re-embeds whatever the
 *                                manifest does not vouch for).
 *                                reset:true ("Rebuild everything" / a
 *                                provider switch) starts a FRESH index
 *                                AND manifest, re-embedding every file.
 *                                Provider/dimension mixing is REFUSED
 *                                with 409 { providerMismatch } /
 *                                { dimensionMismatch } — re-index.
 *   POST { action: "search", q, k?, floor?, provider? }
 *                              → kNN over the persisted index. A LOCAL
 *                                index embeds the query offline; a
 *                                REMOTE index requires the provider
 *                                payload (same resolution as ai-chat)
 *                                so the query lands in the SAME vector
 *                                space.
 *   DELETE                    → drop the index + manifest files
 *                                (best-effort).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Per-file read cap (same ceiling as /api/project-symbols). */
const MAX_FILE_BYTES = 1_000_000;
/** Default / max files per indexing batch (the client loops plan →
 *  index until done; small batches keep every request quick and the
 *  progress honest). */
const DEFAULT_BATCH = 20;
const MAX_BATCH = 100;
/** Max files the walk will ever report (a runaway tree guard). */
const MAX_WALK_FILES = 20_000;
/** Remote embedding batch size (texts per upstream POST). */
const REMOTE_EMBED_BATCH = 32;
/** Remote embedding deadline per upstream POST (mirrors /api/embeddings). */
const REMOTE_EMBED_TIMEOUT_MS = 30_000;
/** Max search hits returned (the dialog asks for 12; the RAG path 5). */
const MAX_SEARCH_K = 24;
/** Max characters of a hit's text sent to the client. */
const HIT_TEXT_CHARS = 4000;
/** Max characters of the one-line preview shown in result rows. */
const HIT_PREVIEW_CHARS = 240;

/** Resolve the on-disk path of the active project's vector index
 *  (mirrors project-settings' settingsFilePath — the ACTIVE project
 *  root, restored per request, never the app root). */
function indexFilePath(): string {
    return path.join(getScriptsRoot(), ".praxam", "vector-index.json");
}

/** The per-file manifest persisted BESIDE the index — the incremental
 *  pass's {path → {mtime, size, hash}} record of what the index already
 *  vouches for (lib/vector-store's pure manifest diff reads it). */
function manifestFilePath(): string {
    return path.join(getScriptsRoot(), ".praxam", "vector-manifest.json");
}

/** Write a .praxam file ATOMICALLY (tmp + rename) with a DIRECT
 *  writeFile fallback — the exact pattern project-settings uses (Windows
 *  AV / EBUSY locks make the rename path fail occasionally; the fallback
 *  keeps the write honest). Returns true when the file verifiably
 *  landed. Shared by the index and the manifest writes. */
async function writeProjectFile(file: string, text: string): Promise<boolean> {
    await fs.mkdir(path.dirname(file), {recursive: true});
    const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
    try {
        await fs.writeFile(tmp, text, "utf-8");
        await fs.rename(tmp, file);
        return true;
    } catch {
        try {
            await fs.writeFile(file, text, "utf-8");
            return true;
        } catch {
            return false;
        } finally {
            try {
                await fs.unlink(tmp);
            } catch {
                /* tmp never landed / already gone */
            }
        }
    }
}

/** Read + validate the persisted index (null when absent / corrupt —
 *  the caller treats that as "no index yet"). */
async function loadIndex(): Promise<VectorIndex | null> {
    try {
        const text = await fs.readFile(indexFilePath(), "utf-8");
        return deserializeIndex(text);
    } catch {
        return null;
    }
}

/** Read + validate the persisted per-file manifest (null when absent /
 *  corrupt — the caller treats that as "no manifest", which re-embeds
 *  everything: the safe direction, too much work, never stale docs). */
async function loadManifest(): Promise<VectorFileManifest | null> {
    try {
        const text = await fs.readFile(manifestFilePath(), "utf-8");
        return deserializeManifest(text);
    } catch {
        return null;
    }
}

/** The status summary every action returns for the UI's status line. */
async function indexStatus(): Promise<{
    ok: boolean;
    exists: boolean;
    docsCount: number;
    files: number;
    provider: string;
    dimension: number;
    indexedAt: string | null;
    sizeBytes: number;
    truncated: boolean;
}> {
    const file = indexFilePath();
    let sizeBytes = 0;
    try {
        const stat = await fs.stat(file);
        sizeBytes = stat.size;
    } catch {
        /* no file — size 0 */
    }
    const index = await loadIndex();
    if (!index) {
        return {ok: true, exists: false, docsCount: 0, files: 0, provider: "", dimension: 0, indexedAt: null, sizeBytes, truncated: false};
    }
    // Distinct files among the docs (files with zero docs — binaries,
    // empty files — are not counted; the honest count is "indexed
    // files", and filesProcessed below is not it).
    const distinct = new Set(index.docs.map((doc) => doc.file));
    return {ok: true, exists: true, docsCount: index.docs.length, files: distinct.size, provider: index.provider, dimension: index.dimension, indexedAt: index.indexedAt, sizeBytes, truncated: index.truncated};
}

/** One walk entry — the display path (the explorer's path convention)
 *  plus its absolute location. */
interface WalkEntry {
    display: string;
    abs: string;
}

/** The deterministic project walk: every VISIBLE text file (the same
 *  listFolders() tree the explorer renders — hidden dot-folders like
 *  .praxam and .git are excluded by the walk itself), filtered to
 *  indexable text paths, sorted by display path so plan/index slices
 *  agree across calls. */
async function walkProjectFiles(): Promise<WalkEntry[]> {
    const root = getScriptsRoot();
    const folders: FolderInfo[] = await listFolders();
    const entries: WalkEntry[] = [];
    const seen = new Set<string>();
    for (const folder of folders) {
        // The folder's own path prefix — the synthetic PROJECT-ROOT
        // entry's files sit in the scripts root itself.
        const folderDir = folder.isRoot ? "" : folder.name;
        for (const file of folder.files as FileInfo[]) {
            // The relative path inside the folder (legacy listings without
            // `path` fall back to the display name).
            const rel = file.path ?? file.name;
            if (!rel || !isIndexableTextPath(rel)) continue;
            const display = folderDir ? `${folderDir}/${rel}` : rel;
            if (seen.has(display)) continue;
            seen.add(display);
            entries.push({display, abs: path.join(root, folderDir, ...rel.split("/"))});
            if (entries.length >= MAX_WALK_FILES) return entries;
        }
    }
    entries.sort((a, b) => (a.display < b.display ? -1 : a.display > b.display ? 1 : 0));
    return entries;
}

/** Read one file's text (null when unreadable / over the size cap /
 *  binary — a NUL byte means text after all). */
async function readTextFile(abs: string): Promise<string | null> {
    try {
        const stat = await fs.stat(abs);
        if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return null;
        const buf = await fs.readFile(abs);
        if (buf.includes(0)) return null;
        return buf.toString("utf-8");
    } catch {
        return null;
    }
}

/** Embed a batch of corpus texts with the LOCAL provider — pure,
 *  offline, deterministic; vectors land pre-rounded for the compact
 *  serialization (see roundVector). */
function embedBatchLocal(texts: readonly string[]): number[][] {
    return texts.map((text) => embedLocal(text));
}

/** Embed a batch with the REMOTE provider (32 texts per upstream POST,
 *  preserving order). Throws classified-friendly errors. */
async function embedBatchRemote(provider: SanitizedProvider, texts: readonly string[]): Promise<number[][]> {
    const vectors: number[][] = [];
    for (let i = 0; i < texts.length; i += REMOTE_EMBED_BATCH) {
        const slice = texts.slice(i, i + REMOTE_EMBED_BATCH);
        vectors.push(...(await fetchProviderEmbeddings(provider, slice, REMOTE_EMBED_TIMEOUT_MS)));
    }
    return vectors;
}

/** GET — the status line (docs count, provider, dimension, last
 *  indexed, size, truncated flag). */
export async function GET() {
    // Restore the persisted active-project pointer before resolving the
    // index path (the same mount-time restore project-settings does) so
    // a fresh server reads the project the user has open.
    await restoreActiveProjectRoot();
    return NextResponse.json(await indexStatus());
}

/** POST — the plan / index / search actions (see the route header). */
export async function POST(request: NextRequest) {
    let body: Record<string, unknown>;
    try {
        body = (await request.json()) as Record<string, unknown>;
    } catch {
        return NextResponse.json({ok: false, error: "Invalid JSON body."}, {status: 400});
    }
    await restoreActiveProjectRoot();
    const action = typeof body.action === "string" ? body.action : "";
    if (action === "plan") {
        return handlePlan();
    }
    if (action === "index") {
        return handleIndex(body);
    }
    if (action === "search") {
        return handleSearch(body);
    }
    return NextResponse.json({ok: false, error: "Unknown action — expected plan, index or search."}, {status: 400});
}

/** action: "plan" — the walk list + the existing index status (the
 *  client drives batching and the provider-mismatch notice from
 *  these) + incremental: true — this route persists the per-file
 *  manifest, so the client's pass may keep unchanged embeddings. */
async function handlePlan(): Promise<NextResponse> {
    const entries = await walkProjectFiles();
    return NextResponse.json({ok: true, total: entries.length, files: entries.map((entry) => entry.display), existing: await indexStatus(), incremental: true});
}

/** action: "index" — process one batch of the walk INCREMENTALLY,
 *  merge + persist. The per-file manifest beside the index keeps the
 *  slice's unchanged files' chunks + embeddings, re-embeds the changed
 *  ones and prunes the deleted paths; the response carries this
 *  batch's {kept, reindexed, pruned} counts. reset:true starts a fresh
 *  index AND manifest (the "Rebuild everything" / provider-switch
 *  path — every file re-embeds). */
async function handleIndex(body: Record<string, unknown>): Promise<NextResponse> {
    // The batch window into the deterministic walk.
    const skip = Math.max(0, Math.floor(Number(body.skip) || 0));
    const batch = Math.min(MAX_BATCH, Math.max(1, Math.floor(Number(body.batch) || DEFAULT_BATCH)));
    // reset:true → start a FRESH index + manifest (the provider-mismatch
    // / rebuild path); anything else merges into the persisted ones.
    const reset = body.reset === true;
    // The provider: absent → the LOCAL deterministic provider; a
    // sanitized payload → the remote /embeddings endpoint.
    const remoteProvider = sanitizeProvider(body.provider);
    const providerLabel = remoteProvider ? remoteProviderLabel(remoteProvider.baseUrl, remoteProvider.model) : LOCAL_PROVIDER_ID;

    // Load / seed the index.
    let index: VectorIndex;
    if (reset) {
        // The dimension seeds from the first embedded vector below; the
        // placeholder 0 is replaced before any merge.
        index = createEmptyIndex(providerLabel, 0);
    } else {
        const existing = await loadIndex();
        index = existing ?? createEmptyIndex(providerLabel, 0);
        // The provider-mixing guard: an index embedded by a different
        // provider (label or dimension) cannot be extended — refuse
        // with the honest re-index notice (the client then restarts
        // with reset:true).
        if (existing && existing.docs.length > 0) {
            if (existing.provider !== providerLabel) {
                return NextResponse.json(
                    {ok: false, providerMismatch: true, error: `The index was built by a different provider (${existing.provider}) — mixing providers invalidates it. Re-index the project to rebuild it with ${providerLabel}.`},
                    {status: 409}
                );
            }
        }
    }

    // Walk + slice the batch.
    const entries = await walkProjectFiles();
    const slice = entries.slice(skip, skip + batch);

    // ── the incremental half: the persisted manifest + this batch's
    //    fresh fingerprints. A reset drops the manifest along with the
    //    index (every file re-embeds); otherwise the pure diff decides
    //    which slice files KEEP their chunks + embeddings.
    const previousManifest: VectorFileManifest = reset ? {} : (await loadManifest()) ?? {};
    // Manifest paths that left the project — their stale docs prune and
    // their manifest entries die. Computed against the FULL walk (the
    // slice-only diff below cannot see the files outside the slice).
    const walkPaths = new Set(entries.map((entry) => entry.display));
    const prunedPaths = Object.keys(previousManifest).filter((manifestPath) => !walkPaths.has(manifestPath));
    if (prunedPaths.length > 0) {
        index = removeFilesDocs(index, prunedPaths);
    }
    // The files the loaded index actually has docs for — an unchanged
    // file whose docs were lost (the 8 MB cap drops tail docs)
    // re-embeds instead of staying missing.
    const indexedFiles = new Set(index.docs.map((doc) => doc.file));

    // Fresh fingerprints for the slice: stat + read + hash (the read
    // doubles as the embed input below). A file whose stat or body read
    // fails has no hash and therefore always counts as new work.
    const sliceData: Array<{entry: WalkEntry; text: string | null; fingerprint: ManifestFileInput | null}> = [];
    for (const entry of slice) {
        let fingerprint: ManifestFileInput | null = null;
        const text = await readTextFile(entry.abs);
        if (text !== null) {
            try {
                const stat = await fs.stat(entry.abs);
                if (stat.isFile()) {
                    fingerprint = {path: entry.display, mtime: stat.mtimeMs, size: stat.size, hash: hashFileText(text)};
                }
            } catch {
                /* the stat failed — the file is treated as new work */
            }
        }
        sliceData.push({entry, text, fingerprint});
    }
    // The pure diff's keep set (its prune field is slice-relative and
    // therefore ignored — the walk-wide prune above is the authority).
    const manifestPlan = DiffFileManifest(
        sliceData.map((data) => data.fingerprint).filter((fp): fp is ManifestFileInput => fp !== null),
        previousManifest,
        indexedFiles
    );
    const keepSet = new Set(manifestPlan.keep);

    let docsEmbedded = 0;
    let dimension = index.dimension;
    let kept = 0;
    let reindexed = 0;
    // The fresh fingerprints this batch records into the manifest (only
    // files that actually embedded — an unreadable body has nothing to
    // vouch for and re-checks next pass).
    const manifestFresh: ManifestFileInput[] = [];
    for (const data of sliceData) {
        const display = data.entry.display;
        // A KEPT file — its chunks + embeddings stay exactly as they are
        // (no re-read beyond the fingerprint, no re-embed, no docs churn).
        if (keepSet.has(display)) {
            kept++;
            continue;
        }
        reindexed++;
        const corpus = data.text == null ? [] : buildCorpusDocs(display, data.text);
        // Unreadable / binary / oversized — the file contributes nothing
        // (its old docs, if any, are dropped so the index never carries
        // stale content for a file that no longer reads).
        if (corpus.length === 0) {
            index = {...index, docs: index.docs.filter((doc) => doc.file !== display)};
            continue;
        }
        // Embed the batch of texts for this file.
        const texts = corpus.map((doc) => doc.text);
        let vectors: number[][];
        try {
            vectors = remoteProvider ? await embedBatchRemote(remoteProvider, texts) : embedBatchLocal(texts);
        } catch (err) {
            const ce = classifyAiError(err);
            return NextResponse.json({ok: false, error: `Embedding failed for ${display}: ${ce.message}`, errorType: ce.type, retryable: ce.retryable}, {status: 502});
        }
        // The dimension seeds from the first vector of the run.
        const fileDimension = vectors[0]?.length ?? 0;
        if (fileDimension === 0) {
            return NextResponse.json({ok: false, error: `The embedding provider returned empty vectors for ${display}.`}, {status: 502});
        }
        if (dimension === 0) {
            dimension = fileDimension;
        }
        if (fileDimension !== dimension) {
            return NextResponse.json(
                {ok: false, dimensionMismatch: true, error: `Vector dimension mismatch: the index uses ${dimension} dimensions but the provider produced ${fileDimension} — re-index the project with one provider.`},
                {status: 409}
            );
        }
        // Build the embedded docs and swap the file's docs atomically
        // (the inlined reindexFile merge — no half-updated file state).
        const docs: VectorDoc[] = corpus.map((doc, i) => corpusDocToVectorDoc(doc, vectors[i]!));
        index = {...index, docs: [...index.docs.filter((doc) => doc.file !== display), ...docs], dimension, provider: providerLabel};
        docsEmbedded += docs.length;
        // The file's fresh fingerprint rides the manifest write below.
        if (data.fingerprint) manifestFresh.push(data.fingerprint);
    }
    // Stamp the run metadata and persist under the 8 MB cap.
    index = {...index, dimension: dimension || index.dimension, provider: providerLabel, indexedAt: new Date().toISOString(), filesProcessed: (reset ? 0 : index.filesProcessed) + slice.length};
    const {json, truncated} = serializeIndex(index);
    const wrote = await writeProjectFile(indexFilePath(), json);
    if (!wrote) {
        return NextResponse.json(
            {ok: false, error: "Failed to write the vector index: the .praxam folder is not writable (read-only project? AV lock?) — retry or check the folder permissions."},
            {status: 500}
        );
    }
    // The manifest AFTER the batch: fresh fingerprints for the files
    // this batch embedded, pruned paths gone, kept entries intact.
    // Best-effort write — a lost manifest only costs the NEXT pass
    // extra embedding (the safe direction: too much work, never stale
    // docs).
    const manifestNext = MergeManifest(previousManifest, manifestFresh, prunedPaths);
    await writeProjectFile(manifestFilePath(), serializeManifest(manifestNext));
    const status = await indexStatus();
    return NextResponse.json({
        ok: true,
        filesProcessed: slice.length,
        skip,
        total: entries.length,
        done: skip + slice.length >= entries.length,
        docsEmbedded,
        docsCount: status.docsCount,
        provider: providerLabel,
        dimension: index.dimension,
        sizeBytes: status.sizeBytes,
        truncated: truncated || status.truncated,
        sizeCapBytes: INDEX_MAX_BYTES,
        // This batch's slice of the incremental pass — the dialog sums
        // them across batches into "N kept · M re-embedded · K pruned".
        kept,
        reindexed,
        pruned: prunedPaths.length,
    });
}

/** action: "search" — kNN over the persisted index. */
async function handleSearch(body: Record<string, unknown>): Promise<NextResponse> {
    const query = typeof body.q === "string" ? body.q : "";
    if (!query.trim()) {
        return NextResponse.json({ok: false, error: "Body must include a non-empty `q`."}, {status: 400});
    }
    const k = Math.min(MAX_SEARCH_K, Math.max(1, Math.floor(Number(body.k) || 12)));
    const floorRaw = Number(body.floor);
    const floor = Number.isFinite(floorRaw) && floorRaw >= 0 && floorRaw <= 1 ? floorRaw : undefined;
    const index = await loadIndex();
    if (!index || index.docs.length === 0) {
        return NextResponse.json({ok: true, hits: [], exists: false, docsCount: 0});
    }
    // A LOCAL index embeds the query offline (always available); a
    // REMOTE index requires the provider payload so the query lands in
    // the same vector space — without it the honest guidance error.
    let embed: ((text: string) => number[]) | undefined;
    if (index.provider !== LOCAL_PROVIDER_ID) {
        const remoteProvider = sanitizeProvider(body.provider);
        if (!remoteProvider) {
            return NextResponse.json(
                {ok: false, error: `This index was embedded by ${index.provider} — searching it needs the same provider. Select the provider (Settings → AI) and retry, or re-index with the local provider.`},
                {status: 400}
            );
        }
        if (remoteProviderLabel(remoteProvider.baseUrl, remoteProvider.model) !== index.provider) {
            return NextResponse.json(
                {ok: false, providerMismatch: true, error: `This index was embedded by ${index.provider}, not ${remoteProviderLabel(remoteProvider.baseUrl, remoteProvider.model)} — searching a different vector space is meaningless. Re-index the project with one provider.`},
                {status: 409}
            );
        }
        try {
            const [vector] = await embedBatchRemote(remoteProvider, [query]);
            embed = () => vector!;
        } catch (err) {
            const ce = classifyAiError(err);
            return NextResponse.json({ok: false, error: ce.message, errorType: ce.type, retryable: ce.retryable}, {status: 502});
        }
    }
    // The pure selection (floor / dedupe / cap) — the same lib function
    // the RAG unit tests pin.
    const retrieved = selectRetrieved(query, index, {k, ...(floor !== undefined ? {floor} : {}), ...(embed ? {embed} : {})});
    return NextResponse.json({
        ok: true,
        exists: true,
        docsCount: index.docs.length,
        provider: index.provider,
        hits: retrieved.map((hit) => ({
            file: hit.file,
            line: hit.line,
            kind: hit.kind,
            name: hit.name,
            score: Math.round(hit.score * 1000) / 1000,
            text: hit.text.slice(0, HIT_TEXT_CHARS),
            preview: hit.text.replace(/\s+/g, " ").trim().slice(0, HIT_PREVIEW_CHARS),
        })),
    });
}

/** DELETE — drop the index + manifest files (the workbench's "Clear
 *  index" — the honest start-over removes both halves). */
export async function DELETE() {
    await restoreActiveProjectRoot();
    for (const file of [indexFilePath(), manifestFilePath()]) {
        try {
            await fs.unlink(file);
        } catch {
            /* absent already — the end state is "gone" either way */
        }
    }
    return NextResponse.json({ok: true});
}
