import {NextResponse} from "next/server";
import {classifyAiError, type SanitizedProvider, sanitizeProvider} from "@/lib/ai";
import {fetchProviderEmbeddings} from "@/lib/embeddings-remote";

/**
 * POST /api/embeddings
 *
 * Body: { input: string | string[], provider?: {...} }
 *
 * Embeds text through the OpenAI-compatible provider configured in
 * Settings → AI (the SAME provider resolution + key handling as
 * /api/ai-chat: sanitizeProvider validates the payload, the inline key
 * wins, an empty key falls back to the server-side keyring and the key
 * is never logged or echoed). No provider → the shared "add a
 * OpenAI-compatible provider" guidance error.
 *
 * Used by the Vector Store workbench to probe a provider's embedding
 * dimension before indexing (mixing providers invalidates the index —
 * the dimension must match) and available for any surface that needs
 * remote embeddings. The LOCAL deterministic provider never comes
 * through here — it is pure JS in lib/vector-store.ts and runs
 * everywhere offline.
 *
 * Response: { ok: true, embeddings: number[][], dimension: number,
 * model: string } |
 * { ok: false, error, errorType, retryable } (classified like the
 * other AI routes so clients can offer Retry).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Upstream deadline — an embeddings call is one POST; 30 s covers slow
 *  local models and cold hosted endpoints without hanging forever. */
const EMBEDDINGS_TIMEOUT_MS = 30_000;
/** Max texts per request (the workbench batches at 32 — a bigger list
 *  is refused before the upstream call, not after a 413). */
const MAX_INPUT_ITEMS = 64;
/** Max characters per input text (mirrors the upstream slice in
 *  fetchProviderEmbeddings — a bigger value is truncated, not failed). */
const MAX_INPUT_CHARS = 8000;

/** Sanitize the `input` payload: one string or an array of strings,
 *  empty items dropped, each clamped, the list capped. Returns null
 *  for anything unusable. */
function sanitizeInput(raw: unknown): string[] | null {
    if (typeof raw === "string") {
        const trimmed = raw.slice(0, MAX_INPUT_CHARS);
        return trimmed.length > 0 ? [trimmed] : null;
    }
    if (!Array.isArray(raw)) return null;
    const out: string[] = [];
    for (const item of raw) {
        if (typeof item !== "string") continue;
        const trimmed = item.slice(0, MAX_INPUT_CHARS);
        if (trimmed.length > 0) out.push(trimmed);
        if (out.length >= MAX_INPUT_ITEMS) break;
    }
    return out.length > 0 ? out : null;
}

export async function POST(request: Request) {
    let body: { input?: unknown; provider?: unknown };
    try {
        body = (await request.json()) as { input?: unknown; provider?: unknown };
    } catch {
        return NextResponse.json({ok: false, error: "Invalid JSON body."}, {status: 400});
    }
    const input = sanitizeInput(body.input);
    if (!input) {
        return NextResponse.json(
            {ok: false, error: "Body must include a non-empty `input` string or string array."},
            {status: 400}
        );
    }
    // Same provider resolution as /api/ai-chat — no provider means the
    // shared actionable guidance (there is no built-in provider).
    const provider: SanitizedProvider | null = sanitizeProvider(body.provider);
    if (!provider) {
        return NextResponse.json(
            {ok: false, error: "No AI provider is configured — open Settings → AI, add an OpenAI-compatible provider (Ollama, LM Studio, vLLM, llama.cpp, Z.AI's HTTP API, OpenRouter, OpenAI…), and select it as the active provider.", errorType: "auth", retryable: false},
            {status: 400}
        );
    }
    try {
        const embeddings = await fetchProviderEmbeddings(provider, input, EMBEDDINGS_TIMEOUT_MS);
        const dimension = embeddings[0]?.length ?? 0;
        if (dimension === 0) {
            return NextResponse.json({ok: false, error: "The provider returned empty embeddings."}, {status: 502});
        }
        return NextResponse.json({ok: true, embeddings, dimension, model: provider.model});
    } catch (err) {
        // Classified exactly like the chat routes (auth / rate_limit /
        // network / timeout / server) — never includes the API key.
        const ce = classifyAiError(err);
        return NextResponse.json(
            {ok: false, error: ce.message, errorType: ce.type, retryable: ce.retryable},
            {status: ce.type === "bad_request" ? 400 : 502}
        );
    }
}
