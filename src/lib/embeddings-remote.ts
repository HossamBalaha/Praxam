/**
 * embeddings-remote.ts — the SERVER-side helper for OpenAI-compatible
 * /embeddings endpoints. Shared by /api/embeddings (the thin proxy the
 * Vector Store workbench probes dimensions through) and
 * /api/vector-index (the remote indexing batches), so the URL
 * building, key handling and response parsing live in exactly one
 * place.
 *
 * Key handling mirrors lib/ai.ts's createChatCompletion: the inline key
 * the client sent (localStorage-stored) wins; an EMPTY key falls back
 * to the server-side keyring (~/.praxam/ai-keys.json — see
 * lib/server-keyring.ts) so keys stored "on the server" never travel
 * back to the browser. The key is never logged, never echoed in an
 * error, never persisted.
 */
import type {SanitizedProvider} from "@/lib/ai";

/** Build the /embeddings URL from a user-supplied base, forgiving the
 *  same pastes chatCompletionsUrl handles:
 *  http://localhost:11434 → …/v1/embeddings (Ollama)
 *  http://localhost:1234/v1 → …/embeddings (LM Studio)
 *  https://api.z.ai/api/paas/v4 → …/embeddings
 *  …/v1/embeddings → as-is (full endpoint pasted). */
export function embeddingsUrl(baseUrl: string): string {
    const base = baseUrl.trim().replace(/\/+$/, "");
    if (/\/embeddings$/i.test(base)) return base;
    if (/\/v\d+[^/]*$/i.test(base) || /\/api\/paas\/v\d+$/i.test(base)) {
        return `${base}/embeddings`;
    }
    return `${base}/v1/embeddings`;
}

/** The parsed shape of an OpenAI-compatible embeddings response. */
interface EmbeddingsResponse {
    data?: Array<{ index?: number; embedding?: unknown }>;
}

/** Fetch embeddings for a batch of input texts through the provider.
 *  Returns the vectors in INPUT order (the endpoint's `data` array is
 *  re-sorted by its `index` field when present — OpenAI-compatible
 *  servers are free to reorder). Throws an Error with `.status`
 *  attached on HTTP errors so lib/ai's classifyAiError maps them the
 *  same way chat errors map. The API key is never included in any
 *  thrown message. */
export async function fetchProviderEmbeddings(provider: SanitizedProvider, input: readonly string[], timeoutMs: number): Promise<number[][]> {
    // Resolve the API key: inline first, then the server-side keyring
    // (the client sends an EMPTY apiKey when the key lives server-side).
    let apiKey = provider.apiKey;
    if (!apiKey && provider.baseUrl) {
        try {
            const {resolveKey} = await import("@/lib/server-keyring");
            apiKey = resolveKey(provider.baseUrl);
        } catch {
            /* keyring unavailable — proceed without a key */
        }
    }
    const headers: Record<string, string> = {"Content-Type": "application/json"};
    if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
    const url = embeddingsUrl(provider.baseUrl);
    let res: Response;
    try {
        res = await fetch(url, {
            method: "POST",
            headers,
            body: JSON.stringify({model: provider.model, input: input.map((text) => text.slice(0, 8000))}),
            signal: AbortSignal.timeout(timeoutMs),
        });
    } catch (err) {
        // Network failure / timeout — a plain Error with the endpoint
        // named (never the key) so classifyAiError's heuristics match.
        throw new Error(`Could not reach ${url} — ${(err as Error).message}`);
    }
    if (!res.ok) {
        const text = await res.text().catch(() => "");
        const err = new Error(`Provider responded ${res.status}${text ? `: ${text.slice(0, 300)}` : ""}`) as Error & { status?: number };
        err.status = res.status;
        throw err;
    }
    const parsed = (await res.json().catch(() => null)) as EmbeddingsResponse | null;
    if (!parsed || !Array.isArray(parsed.data)) {
        throw new Error("The embeddings endpoint returned no data array.");
    }
    // Re-order by the index field when present, then extract vectors.
    const rows = [...parsed.data].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    const vectors: number[][] = [];
    for (const row of rows) {
        if (!Array.isArray(row.embedding) || !row.embedding.every((v) => typeof v === "number" && Number.isFinite(v))) {
            throw new Error("The embeddings endpoint returned a malformed vector.");
        }
        vectors.push(row.embedding as number[]);
    }
    if (vectors.length !== input.length) {
        throw new Error(`The embeddings endpoint returned ${vectors.length} vectors for ${input.length} inputs.`);
    }
    return vectors;
}
