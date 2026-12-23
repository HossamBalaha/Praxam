"use client";

import * as React from "react";
import {
    Braces,
    Database,
    FileText,
    FunctionSquare,
    Hammer,
    Loader2,
    LocateFixed,
    MessageSquareQuote,
    RefreshCw,
    Search,
    Trash2,
} from "lucide-react";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Badge} from "@/components/ui/badge";
import {useToast} from "@/hooks/use-toast";
import {cn} from "@/lib/utils";
import {IncrementalCountsLabel, type IncrementalCounts} from "@/lib/vector-store";
import {type AiChatProvider, getActiveChatProvider, loadSettings} from "@/lib/settings";

/**
 * vector-store-dialog.tsx — the Vector Store workbench (Tools ▸
 * Workbenches ▸ Vector Store…): a semantic snippet search over the
 * project's functions, classes, methods and text chunks, backed by the
 * pure lib/vector-store.ts core and the /api/vector-index route (the
 * index persists at .praxam/vector-index.json in the ACTIVE project).
 *
 *   · "Index project" — walks the project in batches (live progress:
 *     files processed, docs embedded, provider used). When the route
 *     reports manifest support the pass is INCREMENTAL: a per-file
 *     manifest ({path → mtime, size, hash}) persisted beside the index
 *     lets unchanged files KEEP their chunks + embeddings while changed
 *     files re-embed and deleted files prune — the status line then
 *     shows "N kept · M re-embedded · K pruned" instead of the old
 *     every-run-rebuilds note. "Rebuild everything" keeps the full
 *     reset path (stale-doc honesty), and switching providers always
 *     rebuilds (two vector spaces cannot be merged, honestly said).
 *     Two embedding providers: the LOCAL deterministic hashed-bag
 *     embedding (offline, 384-dim, always available) and the REMOTE
 *     OpenAI-compatible /embeddings endpoint of the provider
 *     configured in Settings → AI (dimension-probed first).
 *   · Search box (debounced ~150 ms) — kNN over the persisted index,
 *     each hit showing its kind icon, name, file:line, a score bar and
 *     a snippet preview; "open in editor" dispatches the app-wide
 *     praxam:open-file-line event (the same one AI-chat citations and
 *     the hierarchy view use).
 *   · Status line — index size, docs count, provider, last indexed at,
 *     and the honest "index truncated — rebuild needed" notice when the
 *     8 MB serialization cap dropped tail documents.
 */

/** The status shape GET /api/vector-index returns. */
interface VectorIndexStatus {
    ok: boolean;
    exists: boolean;
    docsCount: number;
    files: number;
    provider: string;
    dimension: number;
    indexedAt: string | null;
    sizeBytes: number;
    truncated: boolean;
}

/** One search hit POST {action:"search"} returns. */
interface VectorSearchHit {
    file: string;
    line: number;
    kind: "function" | "class" | "method" | "comment" | "chunk";
    name: string;
    score: number;
    text: string;
    preview: string;
}

/** The indexing run's live progress. */
interface IndexProgress {
    phase: "idle" | "probing" | "indexing" | "done" | "error";
    filesDone: number;
    filesTotal: number;
    docsEmbedded: number;
    providerLabel: string;
    message?: string;
    /** The incremental pass counts — present when the route reports
     *  kept / re-embedded / pruned ("N kept · M re-embedded · K pruned"
     *  replaces the old every-run-rebuilds note). */
    counts?: IncrementalCounts;
}

/** How many files each indexing batch POST processes. */
const INDEX_BATCH = 20;
/** The search box debounce (ms). */
const SEARCH_DEBOUNCE_MS = 150;
/** How many hits a dialog search asks for. */
const SEARCH_K = 12;

/** A friendly label for a provider id ("local" | "remote:…|model"). */
function providerDisplayName(provider: string): string {
    if (provider === "local") return "Local (offline, deterministic)";
    const parsed = /^remote:(.*)\|(.*)$/.exec(provider);
    if (parsed) return `Remote · ${parsed[2] || "model?"} @ ${parsed[1]}`;
    return provider || "—";
}

/** Format a byte count for the status line. */
function formatBytes(bytes: number): string {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/** The kind icon + tint for a hit row (mirrors the mention popup's colors). */
function KindIcon({kind}: { kind: VectorSearchHit["kind"] }) {
    if (kind === "class") return <Braces className="size-3.5 shrink-0 text-amber-500"/>;
    if (kind === "function" || kind === "method") return <FunctionSquare className="size-3.5 shrink-0 text-icon-info"/>;
    if (kind === "comment") return <MessageSquareQuote className="size-3.5 shrink-0 text-violet-500"/>;
    return <FileText className="size-3.5 shrink-0 text-emerald-500"/>;
}

export function VectorStoreDialog({open, onOpenChange}: { open: boolean; onOpenChange: (v: boolean) => void }) {
    const {toast} = useToast();
    // The persisted index status (refreshed on open + after every run).
    const [status, setStatus] = React.useState<VectorIndexStatus | null>(null);
    const [statusLoading, setStatusLoading] = React.useState(false);
    // The embedding provider for the next run: "local" or "remote".
    const [embedChoice, setEmbedChoice] = React.useState<"local" | "remote">("local");
    // The indexing run's live progress.
    const [progress, setProgress] = React.useState<IndexProgress>({phase: "idle", filesDone: 0, filesTotal: 0, docsEmbedded: 0, providerLabel: "local"});
    // The search box + results (debounced fetch below).
    const [query, setQuery] = React.useState("");
    const [hits, setHits] = React.useState<VectorSearchHit[] | null>(null);
    const [searching, setSearching] = React.useState(false);
    // Guard so a run in flight can't be double-started.
    const indexingRef = React.useRef(false);

    // The configured chat provider (the REMOTE embedding endpoint) —
    // read at render like the sidebar does so a Settings change applies
    // on the next open.
    const chatProvider: AiChatProvider | null = typeof window === "undefined" ? null : getActiveChatProvider(loadSettings());

    /** Fetch the index status line. */
    const refreshStatus = React.useCallback(async () => {
        setStatusLoading(true);
        try {
            const res = await fetch("/api/vector-index", {cache: "no-store"});
            const data = (await res.json().catch(() => null)) as VectorIndexStatus | null;
            if (data && data.ok) setStatus(data);
        } catch {
            /* offline — the status line keeps the last known shape */
        } finally {
            setStatusLoading(false);
        }
    }, []);

    // Refresh the status every time the dialog opens.
    React.useEffect(() => {
        if (!open) return;
        void refreshStatus();
    }, [open, refreshStatus]);

    /** The provider payload POST bodies carry for a REMOTE run (the
     *  same shape the AI chat sidebar sends). */
    const remotePayload = React.useCallback(() => {
        if (!chatProvider) return null;
        return {kind: chatProvider.kind, baseUrl: chatProvider.baseUrl, apiKey: chatProvider.apiKey, model: chatProvider.model};
    }, [chatProvider]);

    /** Run the indexing loop: plan → (remote: dimension probe) →
     *  batches of INDEX_BATCH files.
     *
     *  `rebuild` forces the FULL path: the first batch resets the index
     *  ("Rebuild everything" — the honest escape hatch, because a plain
     *  merge would keep the stale docs of files deleted since the last
     *  run). Without it, the pass is INCREMENTAL when the route reports
     *  manifest support (plan.incremental): unchanged files keep their
     *  chunks + embeddings, changed files re-embed, deleted files prune —
     *  the batch responses carry {kept, reindexed, pruned} counts and
     *  the status line shows "N kept · M re-embedded · K pruned".
     *  Switching providers (label or dimension) always forces a rebuild
     *  — two vector spaces cannot be merged, honestly said. */
    const runIndexing = React.useCallback(async (rebuild: boolean) => {
        if (indexingRef.current) return;
        indexingRef.current = true;
        // The provider label this run will stamp on the index.
        const providerLabel = embedChoice === "remote" && chatProvider ? `remote:${chatProvider.baseUrl}|${chatProvider.model}` : "local";
        setProgress({phase: "probing", filesDone: 0, filesTotal: 0, docsEmbedded: 0, providerLabel, message: embedChoice === "remote" ? "Probing the embedding endpoint…" : "Planning the project walk…"});
        try {
            // 1) Plan — the deterministic walk + the existing status.
            const planRes = await fetch("/api/vector-index", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({action: "plan"}),
            });
            const plan = (await planRes.json().catch(() => null)) as { ok?: boolean; total?: number; existing?: VectorIndexStatus; incremental?: boolean } | null;
            if (!planRes.ok || !plan?.ok) {
                throw new Error("Could not plan the project walk — is a project open?");
            }
            const total = plan.total ?? 0;
            // 2) Remote probe — fail fast (and leave the existing index
            //    untouched) when the provider has no /embeddings endpoint.
            let probedDimension = 384;
            if (embedChoice === "remote") {
                const probeRes = await fetch("/api/embeddings", {
                    method: "POST",
                    headers: {"Content-Type": "application/json"},
                    body: JSON.stringify({input: "praxam dimension probe", provider: remotePayload()}),
                });
                const probe = (await probeRes.json().catch(() => null)) as { ok?: boolean; dimension?: number; error?: string } | null;
                if (!probeRes.ok || !probe?.ok || !probe.dimension) {
                    throw new Error(probe?.error ?? "The provider's embedding endpoint did not answer — check Settings → AI.");
                }
                probedDimension = probe.dimension;
            }
            // 3) The pass decision: providers can never be mixed — a
            //    different label or dimension forces the full rebuild
            //    (reset on the first batch). Otherwise an INCREMENTAL
            //    pass runs when the route reports manifest support:
            //    kept / re-embedded / pruned instead of a full rebuild.
            const existing = plan.existing;
            const providerChanged = existing?.exists && (existing.docsCount ?? 0) > 0 && (existing.provider !== providerLabel || existing.dimension !== probedDimension);
            const fullRebuild = rebuild || providerChanged || plan.incremental !== true;
            const resetNote = providerChanged
                ? ` Replacing the existing index (built with ${providerDisplayName(existing.provider)}, ${existing.dimension}-dim) — providers cannot be mixed.`
                : "";
            const passNote = !fullRebuild
                ? " Incremental pass — unchanged files keep their embeddings."
                : "";
            setProgress({phase: "indexing", filesDone: 0, filesTotal: total, docsEmbedded: 0, providerLabel, message: `Indexing ${total} file${total === 1 ? "" : "s"}…${resetNote}${passNote}`});
            // 4) The batch loop — each POST merges + persists its slice;
            //    the FIRST batch resets only on a full rebuild.
            let skip = 0;
            let docsEmbedded = 0;
            let first = true;
            let kept = 0;
            let reembedded = 0;
            let pruned = 0;
            while (true) {
                const batchRes = await fetch("/api/vector-index", {
                    method: "POST",
                    headers: {"Content-Type": "application/json"},
                    body: JSON.stringify({action: "index", skip, batch: INDEX_BATCH, ...(embedChoice === "remote" ? {provider: remotePayload()} : {}), ...(first && fullRebuild ? {reset: true} : {})}),
                });
                const batch = (await batchRes.json().catch(() => null)) as { ok?: boolean; filesProcessed?: number; docsEmbedded?: number; total?: number; done?: boolean; truncated?: boolean; error?: string; kept?: number; reindexed?: number; pruned?: number } | null;
                if (!batchRes.ok || !batch?.ok) {
                    throw new Error(batch?.error ?? `Indexing batch failed (HTTP ${batchRes.status}).`);
                }
                skip += batch.filesProcessed ?? 0;
                docsEmbedded += batch.docsEmbedded ?? 0;
                kept += batch.kept ?? 0;
                reembedded += batch.reindexed ?? 0;
                pruned += batch.pruned ?? 0;
                first = false;
                const counts: IncrementalCounts | undefined = fullRebuild ? undefined : {kept, reindexed: reembedded, pruned};
                setProgress({phase: "indexing", filesDone: skip, filesTotal: batch.total ?? total, docsEmbedded, providerLabel, ...(counts ? {counts} : {})});
                if (batch.done) break;
                if ((batch.filesProcessed ?? 0) === 0) break;
            }
            const counts: IncrementalCounts | undefined = fullRebuild ? undefined : {kept, reindexed: reembedded, pruned};
            setProgress({phase: "done", filesDone: skip, filesTotal: skip, docsEmbedded, providerLabel, ...(counts ? {counts} : {})});
            await refreshStatus();
            if (counts) {
                toast({title: "Index updated", description: `${IncrementalCountsLabel(counts)} · ${docsEmbedded} document${docsEmbedded === 1 ? "" : "s"} re-embedded · ${providerDisplayName(providerLabel)}`, variant: "success"});
            } else {
                toast({title: "Index built", description: `${docsEmbedded} documents embedded from ${skip} file${skip === 1 ? "" : "s"} · ${providerDisplayName(providerLabel)}`, variant: "success"});
            }
        } catch (err) {
            setProgress({phase: "error", filesDone: 0, filesTotal: 0, docsEmbedded: 0, providerLabel, message: (err as Error).message});
            toast({title: "Indexing failed", description: (err as Error).message, variant: "destructive"});
        } finally {
            indexingRef.current = false;
        }
    }, [embedChoice, chatProvider, remotePayload, refreshStatus, toast]);

    /** Drop the persisted index (the honest "start over" affordance). */
    const clearIndex = React.useCallback(async () => {
        try {
            await fetch("/api/vector-index", {method: "DELETE"});
            setProgress({phase: "idle", filesDone: 0, filesTotal: 0, docsEmbedded: 0, providerLabel: "local"});
            setHits(null);
            await refreshStatus();
            toast({title: "Index cleared", description: "The vector index file was removed from the project's .praxam folder.", variant: "default"});
        } catch {
            toast({title: "Could not clear the index", variant: "destructive"});
        }
    }, [refreshStatus, toast]);

    // The debounced search — 150 ms after the last keystroke, POST the
    // query (aborted when a newer one supersedes it). A REMOTE index
    // needs the provider payload so the query embeds in the same space.
    React.useEffect(() => {
        const q = query.trim();
        if (!open || q.length === 0) {
            setHits(null);
            setSearching(false);
            return;
        }
        const controller = new AbortController();
        setSearching(true);
        const timer = setTimeout(() => {
            void (async () => {
                try {
                    const res = await fetch("/api/vector-index", {
                        method: "POST",
                        headers: {"Content-Type": "application/json"},
                        body: JSON.stringify({action: "search", q, k: SEARCH_K, ...(status?.provider && status.provider !== "local" ? {provider: remotePayload()} : {})}),
                        signal: controller.signal,
                    });
                    const data = (await res.json().catch(() => null)) as { ok?: boolean; hits?: VectorSearchHit[]; exists?: boolean; error?: string } | null;
                    if (controller.signal.aborted) return;
                    if (!res.ok || !data?.ok) {
                        toast({title: "Search failed", description: data?.error ?? `HTTP ${res.status}`, variant: "destructive"});
                        setHits([]);
                        return;
                    }
                    setHits(data.hits ?? []);
                } catch (err) {
                    if ((err as Error).name !== "AbortError") setHits([]);
                } finally {
                    if (!controller.signal.aborted) setSearching(false);
                }
            })();
        }, SEARCH_DEBOUNCE_MS);
        return () => {
            controller.abort();
            clearTimeout(timer);
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [query, open]);

    /** Open a hit in the editor — the app-wide event the AI-chat
     *  citation chips and the hierarchy view already dispatch. */
    const openHit = (hit: VectorSearchHit) => {
        window.dispatchEvent(new CustomEvent("praxam:open-file-line", {detail: {path: hit.file, line: hit.line}}));
    };

    // The busy flag for the buttons.
    const indexing = progress.phase === "probing" || progress.phase === "indexing";
    const hasIndex = !!status?.exists && (status?.docsCount ?? 0) > 0;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[88vh] flex-col sm:max-w-4xl">
                <DialogHeader>
                    <DialogTitle className="flex flex-wrap items-center gap-2 pr-8">
                        <Database className="size-4 shrink-0 text-emerald-500"/>
                        Vector Store
                        {hasIndex && <Badge variant="outline" className="text-[10px]">{status?.docsCount.toLocaleString()} docs</Badge>}
                        {hasIndex && <Badge variant="outline" className="text-[10px]">{status?.dimension}-dim</Badge>}
                        {status?.truncated && (
                            <Badge className="text-[10px] bg-amber-500/15 text-amber-700 dark:text-amber-400 hover:bg-amber-500/25" title={`The serialized index exceeded the 8 MB cap and tail documents were dropped — index fewer or smaller files, then re-index.`}>
                                truncated — rebuild needed
                            </Badge>
                        )}
                    </DialogTitle>
                    <DialogDescription>
                        Semantic snippet search beyond name recall — index the project&apos;s functions, classes and
                        text chunks into a local vector store, then search by meaning with similarity scores.
                        The index persists in the project&apos;s .praxam folder and never leaves the machine.
                    </DialogDescription>
                </DialogHeader>

                {/* ── the indexing toolbar: provider choice + run/clear ── */}
                <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex overflow-hidden rounded-md border" role="group" aria-label="The embedding provider">
                        <button
                            type="button"
                            onClick={() => setEmbedChoice("local")}
                            className={cn("px-3 py-1 text-xs font-medium transition-colors", embedChoice === "local" ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : "text-muted-foreground hover:bg-foreground/5")}
                            title="Deterministic hashed bag-of-words + character-trigram embedding (384-dim) — offline, no dependencies, always available"
                        >
                            Local
                        </button>
                        <button
                            type="button"
                            onClick={() => setEmbedChoice("remote")}
                            disabled={!chatProvider}
                            className={cn("px-3 py-1 text-xs font-medium transition-colors disabled:opacity-50", embedChoice === "remote" ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : "text-muted-foreground hover:bg-foreground/5")}
                            title={chatProvider ? `The configured provider's OpenAI-compatible /embeddings endpoint (${chatProvider.model}) — real semantic vectors; the endpoint must support embeddings` : "No AI provider configured — add an OpenAI-compatible provider in Settings → AI to use remote embeddings"}
                        >
                            Remote
                        </button>
                    </div>
                    <Button size="sm" variant="outline" className="h-7 gap-1.5 text-xs" onClick={() => void runIndexing(false)} disabled={indexing}
                            title="Index the project — unchanged files keep their embeddings (kept / re-embedded / pruned); a full rebuild runs when the provider changed">
                        {indexing ? <Loader2 className="size-3 animate-spin"/> : <RefreshCw className="size-3"/>}
                        {hasIndex ? "Re-index project" : "Index project"}
                    </Button>
                    <Button size="sm" variant="ghost" className="h-7 gap-1.5 text-xs" onClick={() => void runIndexing(true)} disabled={indexing}
                            title="Discard the kept embeddings and re-embed every file from scratch — the escape hatch when the index or its manifest drifted">
                        <Hammer className="size-3"/>
                        Rebuild everything
                    </Button>
                    <Button size="sm" variant="ghost" className="h-7 gap-1.5 text-xs" onClick={() => void clearIndex()} disabled={indexing || !status?.exists} title="Remove the persisted index file (.praxam/vector-index.json)">
                        <Trash2 className="size-3"/>
                        Clear index
                    </Button>
                    {/* The live progress line (files processed, docs embedded, provider —
                        and the incremental counts when the pass ran with them). */}
                    {(indexing || progress.phase === "done" || progress.phase === "error") && (
                        <p className={cn("ml-auto min-w-0 flex-1 truncate text-[11px]", progress.phase === "error" ? "text-destructive" : "text-muted-foreground")} title={progress.message}>
                            {progress.phase === "error"
                                ? progress.message
                                : `${progress.filesDone}/${progress.filesTotal} files · ${progress.docsEmbedded} docs embedded · ${providerDisplayName(progress.providerLabel)}${progress.counts ? ` — ${IncrementalCountsLabel(progress.counts)}` : ""}${progress.message && progress.phase !== "done" ? ` — ${progress.message}` : ""}`}
                        </p>
                    )}
                </div>

                {/* ── the search box ── */}
                <div className="flex items-center gap-1.5">
                    <Search className="size-3.5 shrink-0 text-muted-foreground" aria-hidden/>
                    <Input
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        placeholder={hasIndex ? "Search by meaning — e.g. shuffles a deck of cards, retries with backoff…" : "Index the project first — then search by meaning…"}
                        disabled={!hasIndex}
                        className="h-8 text-xs px-2"
                        aria-label="Semantic search over the vector index"
                    />
                    {searching && <Loader2 className="size-3.5 shrink-0 animate-spin text-muted-foreground"/>}
                </div>

                {/* ── the results list (score bars + previews + jump) ── */}
                <div className="min-h-0 flex-1 overflow-y-auto rounded-md border bg-muted/20" aria-label="Search results">
                    {!hasIndex ? (
                        <p className="p-4 text-xs text-muted-foreground">
                            No index yet — click <span className="font-medium text-foreground">Index project</span> to embed the
                            project&apos;s code (Local works fully offline; Remote uses the provider&apos;s /embeddings endpoint).
                        </p>
                    ) : query.trim().length === 0 ? (
                        <p className="p-4 text-xs text-muted-foreground">Type a query — results rank by cosine similarity over the embedded corpus.</p>
                    ) : hits === null || hits.length === 0 ? (
                        <p className="p-4 text-xs text-muted-foreground">{searching ? "Searching…" : "No chunks above the similarity floor — try different words."}</p>
                    ) : (
                        <ul className="divide-y">
                            {hits.map((hit) => (
                                <li key={`${hit.file}::${hit.line}::${hit.kind}::${hit.name}`} className="px-3 py-2">
                                    <div className="flex items-center gap-2">
                                        <KindIcon kind={hit.kind}/>
                                        <span className="min-w-0 truncate font-mono text-xs font-medium" title={hit.name}>
                                            {hit.name}
                                        </span>
                                        <button
                                            type="button"
                                            onClick={() => openHit(hit)}
                                            className="ms-auto inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-1.5 py-px font-mono text-[10px] text-emerald-700 hover:bg-emerald-500/20 dark:text-emerald-400"
                                            title={`Open ${hit.file} at line ${hit.line}`}
                                        >
                                            <LocateFixed className="size-3"/>
                                            {hit.file}:{hit.line}
                                        </button>
                                    </div>
                                    {/* The score bar — cosine similarity as a filled track. */}
                                    <div className="mt-1 flex items-center gap-2">
                                        <div className="h-1.5 w-24 overflow-hidden rounded-full bg-muted" aria-hidden>
                                            <div className="h-full rounded-full bg-emerald-500/70" style={{width: `${Math.max(2, Math.min(100, hit.score * 100))}%`}}/>
                                        </div>
                                        <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground" title="Cosine similarity between the query and this chunk">
                                            {hit.score.toFixed(3)}
                                        </span>
                                        <span className="min-w-0 flex-1 truncate text-[10px] text-muted-foreground" title={hit.preview}>
                                            {hit.preview}
                                        </span>
                                    </div>
                                </li>
                            ))}
                        </ul>
                    )}
                </div>

                {/* ── the status line ── */}
                <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[10px] text-muted-foreground" aria-live="polite">
                    {statusLoading && <Loader2 className="size-3 animate-spin"/>}
                    <span>{hasIndex ? `${status?.docsCount.toLocaleString()} docs · ${status?.files} file${status?.files === 1 ? "" : "s"} · ${formatBytes(status?.sizeBytes ?? 0)} / 8 MB cap` : "No index"}</span>
                    {hasIndex && <span>Provider: {providerDisplayName(status?.provider ?? "")}</span>}
                    {hasIndex && status?.indexedAt && <span>Last indexed: {new Date(status.indexedAt).toLocaleString()}</span>}
                </p>
            </DialogContent>
        </Dialog>
    );
}
