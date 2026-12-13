import {NextResponse} from "next/server";
import {lspManagerFor, lspTogglesFromParams} from "@/app/api/lsp/lsp-dispatch";
import {type LspRequestBody, resolveLspDocument} from "@/lib/lsp-request";
import {mapDiagnostics} from "@/lib/lsp-mapping";

/**
 * GET /api/lsp/diagnostics?folder=<slug>&file=<slug>&lspOff=<ids>
 *
 * The PULL side of live diagnostics: the sidecar pushes
 * textDocument/publishDiagnostics to the manager (which caches the
 * latest per file); this route maps the cache into the app's
 * Diagnostic shape — the SAME { line, col, severity, message } rows
 * the ruff live-lint path renders as squiggles, so the viewer merges
 * both sources without knowing where they came from.
 *
 * `version` is a per-file monotonic counter; the client re-renders
 * only when it changes (poll responses are cheap by construction).
 * The generic branch composes the sidecar's RESTART generation into
 * the version (#30) — a crashed-and-restarted server always produces
 * a new version even when it republishes identical (or empty) rows,
 * so the client's gate can never sit on stale rows from the dead
 * child. `generation` also travels as its own field (the hook detects
 * a jump and re-syncs the buffer).
 *
 * Buffer freshness (#23): since the client's document syncs reach the
 * generic sidecar (#22/#29), a uri the sidecar already tracks is read
 * from its synced BUFFER — never overwritten with the DISK text. Only
 * a never-synced uri (a fresh server process / a cold route hit)
 * falls back to the disk read + didOpen sync.
 *
 * Response: { ok, available, diagnostics, version, generation }
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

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
    // ── The language gate (#22/#29): exactly ONE manager per document.
    const dispatch = lspManagerFor(resolved.doc.fileName, lspTogglesFromParams(searchParams));
    // A disabled server group (#31/#32) — the documented fallback.
    if (dispatch.kind === "off") {
        return NextResponse.json({ok: true, available: false, diagnostics: [], version: 0, generation: 0});
    }
    // Not an LSP language (defensive).
    if (dispatch.kind === "none") {
        return NextResponse.json({ok: false, error: "File type has no language server."}, {status: 400});
    }
    // ── The GENERIC sidecar branch (gopls / tsserver / rust-analyzer).
    if (dispatch.kind === "sidecar") {
        // A doc the sidecar already tracks: the client's buffer syncs
        // are the truth (#23) — do NOT read the disk over them.
        let text: string | undefined;
        if (!dispatch.manager.hasDocument(resolved.doc.uri)) {
            // Never synced (a fresh server / cold route hit): fall back
            // to the DISK text — the pre-#22 behavior.
            text = await import("node:fs/promises").then((fs) => fs.readFile(resolved.doc.absPath, "utf8")).catch(() => "");
        }
        // Start (or reuse) the sidecar.
        const usable = await dispatch.manager.ensure();
        // The not-installed / given-up case — the documented fallback.
        if (!usable) {
            const status = dispatch.manager.status();
            return NextResponse.json({ok: true, available: false, diagnostics: [], version: 0, generation: status.generation});
        }
        // Read what published (no text → the synced buffer stands).
        const diagsGen = await dispatch.manager.getDiagnostics({uri: resolved.doc.uri, ...(text !== undefined ? {text} : {})});
        // The composed version: generation dominates the per-uri
        // publish counter (#30).
        return NextResponse.json({
            ok: true,
            available: true,
            diagnostics: mapDiagnostics(diagsGen as Parameters<typeof mapDiagnostics>[0]),
            version: dispatch.manager.diagnosticsVersion(resolved.doc.uri),
            generation: dispatch.manager.status().generation,
        });
    }
    // ── The PYRIGHT branch (python — unchanged). ─────────────────────
    const manager = dispatch.manager;
    // The cached diagnostics for this uri (null = nothing published yet).
    const cached = manager.getDiagnostics(resolved.doc.uri);
    // The mapped rows (empty when nothing arrived).
    const diagnostics = cached ? mapDiagnostics(cached.diagnostics) : [];
    // The answer.
    return NextResponse.json({
        ok: true,
        available: true,
        diagnostics,
        version: cached?.version ?? 0,
        generation: manager.getStatus().generation,
    });
}
