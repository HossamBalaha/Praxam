import {NextResponse} from "next/server";
import {lspManagerFor, lspTogglesFromBody} from "@/app/api/lsp/lsp-dispatch";
import {type LspRequestBody, resolveLspDocument} from "@/lib/lsp-request";
import {mapCodeActions} from "@/lib/lsp-mapping";

/**
 * POST /api/lsp/code-actions (#28) — the quick fixes for a range.
 *
 * Body:
 *   { folder, file, content, line, col, endLine?, endCol?,
 *     diagnostics?: [...], lspOff? }
 *
 * line/col..endLine/endCol are the 1-based range to fix (the context
 * menu passes the caret position; a selection widens it).
 * `diagnostics` (optional) carries the diagnostics the client already
 * rendered at that range — servers return more precise fixes when the
 * context includes them.
 *
 * The managers' textDocument/codeAction answer maps through
 * mapCodeActions to rows the context menu's "Quick fixes" group renders:
 *   actions: [{ title, kind?, edit: [{ startLine, startCharacter,
 *              endLine, endCharacter, newText }], isPreferred? }]
 * — edits target the CURRENT document only (a fix living in other
 *   files cannot be spliced into this buffer; those actions drop).
 *
 * Response: { ok, available, actions: [...] }
 * — available:false when the owning server is off/unavailable;
 *   actions: [] is the honest "no fixes here".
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
    // The range must start at a 1-based (line, col).
    const line = Number(body.line);
    const col = Number(body.col);
    if (!Number.isFinite(line) || line < 1 || !Number.isFinite(col) || col < 1) {
        return NextResponse.json({ok: false, error: "Body must include 1-based 'line' and 'col'."}, {status: 400});
    }
    // The current buffer text.
    if (typeof body.content !== "string") {
        return NextResponse.json({ok: false, error: "Body must include 'content'."}, {status: 400});
    }
    // The optional range end (defaults to the start = the caret).
    const endLine = Number(body.endLine) >= line ? Number(body.endLine) : line;
    const endCol = Number(body.endCol) >= 1 ? Number(body.endCol) : col;
    // The optional context diagnostics (validated: array only).
    const contextDiagnostics = Array.isArray((body as Record<string, unknown>).diagnostics)
        ? ((body as Record<string, unknown>).diagnostics as unknown[])
        : undefined;
    // ── The language gate (#22/#29): exactly ONE manager per document.
    const dispatch = lspManagerFor(resolved.doc.fileName, lspTogglesFromBody(body));
    // A disabled server group (#31/#32) — the documented fallback.
    if (dispatch.kind === "off") {
        return NextResponse.json({ok: true, available: false, actions: []});
    }
    // Not an LSP language (defensive).
    if (dispatch.kind === "none") {
        return NextResponse.json({ok: false, error: "File type has no language server."}, {status: 400});
    }
    // ── The generic sidecar branch (gopls / tsserver / rust-analyzer).
    if (dispatch.kind === "sidecar") {
        const usable = await dispatch.manager.ensure();
        if (!usable) return NextResponse.json({ok: true, available: false, actions: []});
        const raw = await dispatch.manager.codeActions(
            {uri: resolved.doc.uri, text: body.content},
            {startLine: line, startCol: col, endLine, endCol},
            contextDiagnostics
        );
        return NextResponse.json({ok: true, available: true, actions: mapCodeActions(raw, resolved.doc.uri)});
    }
    // ── The pyright branch (python).
    const manager = dispatch.manager;
    const usable = await manager.ensure();
    if (!usable) return NextResponse.json({ok: true, available: false, actions: []});
    const raw = await manager.codeActions(
        {uri: resolved.doc.uri, text: body.content},
        {startLine: line, startCol: col, endLine, endCol},
        contextDiagnostics
    );
    return NextResponse.json({ok: true, available: true, actions: mapCodeActions(raw, resolved.doc.uri)});
}
