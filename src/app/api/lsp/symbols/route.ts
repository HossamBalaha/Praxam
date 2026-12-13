import {NextResponse} from "next/server";
import {lspManagerFor, lspTogglesFromBody, lspTogglesFromParams} from "@/app/api/lsp/lsp-dispatch";
import {type LspRequestBody, resolveLspDocument} from "@/lib/lsp-request";
import {mapDocumentSymbols} from "@/lib/lsp-mapping";

/**
 * /api/lsp/symbols (#27) — the document's flat symbol outline.
 *
 * POST body: { folder, file, content?, lspOff? }
 * GET params: folder, file, lspOff (comma-separated ids)
 *
 * The managers' textDocument/documentSymbol answer (nested
 * DocumentSymbol[] OR the legacy SymbolInformation[]) maps through
 * mapDocumentSymbols to ONE flat 1-based list:
 *   { name, kind, line, character, selectionLine, selectionCharacter,
 *     detail? }
 * — `kind` is the raw LSP SymbolKind number (5=Class, 12=Function, …).
 *
 * `content` (the client's live buffer) is optional: without it the
 * generic branch keeps the sidecar's SYNCED buffer (or falls back to
 * the disk text for a never-synced uri — the same freshness rules as
 * /api/lsp/diagnostics), and pyright falls back to the disk text.
 *
 * EXTENSION POINT: the goto-symbol palette (the viewer's
 * "praxam:goto-symbol" surface) still reads its regex outline. LSP-grade
 * consumers call this route; use-pyright-lsp exposes the fetched rows
 * as `documentSymbols` state so the palette can adopt them without a
 * new surface (wiring the palette itself is deliberately out of scope).
 *
 * Response: { ok, available, symbols: [...] }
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
        return NextResponse.json({ok: true, available: false, symbols: []});
    }
    // Not an LSP language (defensive).
    if (dispatch.kind === "none") {
        return NextResponse.json({ok: false, error: "File type has no language server."}, {status: 400});
    }
    // ── The generic sidecar branch (gopls / tsserver / rust-analyzer):
    //    a tracked doc keeps its synced buffer (#23); an untracked one
    //    without content falls back to the DISK text.
    if (dispatch.kind === "sidecar") {
        let text = content;
        if (text === undefined && !dispatch.manager.hasDocument(doc.uri)) {
            text = await import("node:fs/promises").then((fs) => fs.readFile(doc.absPath, "utf8")).catch(() => "");
        }
        const usable = await dispatch.manager.ensure();
        if (!usable) return NextResponse.json({ok: true, available: false, symbols: []});
        const raw = await dispatch.manager.documentSymbols({uri: doc.uri, ...(text !== undefined ? {text} : {})});
        return NextResponse.json({ok: true, available: true, symbols: mapDocumentSymbols(raw)});
    }
    // ── The pyright branch (python): the buffer, else the disk text.
    const manager = dispatch.manager;
    const text = content ?? await import("node:fs/promises").then((fs) => fs.readFile(doc.absPath, "utf8")).catch(() => "");
    const usable = await manager.ensure();
    if (!usable) return NextResponse.json({ok: true, available: false, symbols: []});
    const raw = await manager.documentSymbols({uri: doc.uri, text});
    return NextResponse.json({ok: true, available: true, symbols: mapDocumentSymbols(raw)});
}
