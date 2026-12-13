import {NextResponse} from "next/server";
import {lspManagerFor, lspTogglesFromBody, lspTogglesFromParams} from "@/app/api/lsp/lsp-dispatch";
import {type LspRequestBody, resolveLspDocument} from "@/lib/lsp-request";
import {mapSemanticTokens, SEMANTIC_TOKENS_LEGEND} from "@/lib/lsp-mapping";

/**
 * /api/lsp/semantic-tokens (#27) — the raw semantic-tokens array.
 *
 * POST body: { folder, file, content?, lspOff? }
 * GET params: folder, file, lspOff (comma-separated ids)
 *
 * Proxies textDocument/semanticTokens/full through whichever manager
 * owns the file and returns the RAW arrays — `data` (the server's
 * five-int-per-token encoding) plus the LEGEND this client pairs with
 * every answer. Editor highlighting is deliberately NOT wired (out of
 * scope): this route is the extension point for a future semantic
 * highlighter — the data passes through untouched by design.
 *
 * Response: { ok, available, tokens: { data: number[] } | null,
 *             legend: string[] }
 * — tokens: null = the server supports none / answered none.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    // Parse the body defensively.
    let body: LspRequestBody;
    try {
        body = (await request.json()) as LspRequestBody;
    } catch {
        return NextResponse.json({ok: false, error: "Invalid JSON body."}, {status: 400});
    }
    // Resolve the document.
    const resolved = await resolveLspDocument(body);
    // Malformed input.
    if ("error" in resolved) {
        return NextResponse.json({ok: false, error: resolved.error}, {status: 400});
    }
    // The client's live buffer (optional).
    const content = typeof body.content === "string" ? body.content : undefined;
    // Serve.
    return serve(resolved.doc, content, lspTogglesFromBody(body));
}

export async function GET(request: Request) {
    // The query parameters.
    const {searchParams} = new URL(request.url);
    // Build the resolver input from the slugs.
    const body: LspRequestBody = {folder: searchParams.get("folder") ?? "", file: searchParams.get("file") ?? ""};
    // Resolve the document.
    const resolved = await resolveLspDocument(body);
    // Malformed input.
    if ("error" in resolved) {
        return NextResponse.json({ok: false, error: resolved.error}, {status: 400});
    }
    // GET carries no buffer — the synced buffer / disk stands.
    return serve(resolved.doc, undefined, lspTogglesFromParams(searchParams));
}

/** The shared POST/GET tail: dispatch, fetch, map, answer. */
async function serve(
    doc: {uri: string; absPath: string; fileName: string},
    content: string | undefined,
    toggles: Parameters<typeof lspManagerFor>[1]
): Promise<NextResponse> {
    // ── The language gate (#22/#29): exactly ONE manager per document.
    const dispatch = lspManagerFor(doc.fileName, toggles);
    // A disabled server group (#31/#32) — the documented fallback.
    if (dispatch.kind === "off") {
        return NextResponse.json({ok: true, available: false, tokens: null, legend: SEMANTIC_TOKENS_LEGEND});
    }
    // Not an LSP language (defensive).
    if (dispatch.kind === "none") {
        return NextResponse.json({ok: false, error: "File type has no language server."}, {status: 400});
    }
    // ── The generic sidecar branch (gopls / tsserver / rust-analyzer).
    if (dispatch.kind === "sidecar") {
        // Buffer freshness (#23): a tracked doc keeps its synced buffer;
        // an untracked one without content falls back to the DISK text.
        let text = content;
        if (text === undefined && !dispatch.manager.hasDocument(doc.uri)) {
            text = await import("node:fs/promises").then((fs) => fs.readFile(doc.absPath, "utf8")).catch(() => "");
        }
        const usable = await dispatch.manager.ensure();
        if (!usable) return NextResponse.json({ok: true, available: false, tokens: null, legend: SEMANTIC_TOKENS_LEGEND});
        const raw = await dispatch.manager.semanticTokens({uri: doc.uri, ...(text !== undefined ? {text} : {})});
        return NextResponse.json({ok: true, available: true, tokens: mapSemanticTokens(raw), legend: SEMANTIC_TOKENS_LEGEND});
    }
    // ── The pyright branch (python): the buffer, else the disk text.
    const manager = dispatch.manager;
    const text = content ?? await import("node:fs/promises").then((fs) => fs.readFile(doc.absPath, "utf8")).catch(() => "");
    const usable = await manager.ensure();
    if (!usable) return NextResponse.json({ok: true, available: false, tokens: null, legend: SEMANTIC_TOKENS_LEGEND});
    const raw = await manager.semanticTokens({uri: doc.uri, text});
    return NextResponse.json({ok: true, available: true, tokens: mapSemanticTokens(raw), legend: SEMANTIC_TOKENS_LEGEND});
}
