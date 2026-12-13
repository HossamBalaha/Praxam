/**
 * POST /api/lsp/warm
 *
 * WARM BACKGROUND START (#42): the server used to spawn pyright-langserver
 * only when the first document synced (didOpen), so the FIRST
 * diagnostics/hover of a session paid the full spawn + index cost. The
 * editor fires this once at app load (Settings → Editor → language
 * tooling enabled); it starts (or verifies) the sidecar WITHOUT opening
 * any document — the first real file then syncs against an already-warm
 * server.
 *
 * Body (optional, #31/#32): { lspOff?: string[] } — the disabled server
 * groups are NOT warmed.
 *
 * Response: { ok, state, generation, servers } — the managers'
 * post-ensure statuses; a refused warm (no interpreter found, crash
 * backoff) is a normal { ok: true, state: "unavailable" | "failed" }
 * answer, never an error (the on-demand path retries anyway).
 */
import {NextResponse} from "next/server";
import {lspTogglesFromBody} from "@/app/api/lsp/lsp-dispatch";
import {GENERIC_LSP_SERVERS} from "@/lib/lsp-server-registry";
import {getSidecarManager} from "@/lib/lsp-sidecar";
import {getPyrightLspManager} from "@/lib/pyright-lsp";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    // The optional disabled-group ids (#31/#32) — skip those servers.
    let toggles: ReturnType<typeof lspTogglesFromBody> = {};
    try {
        toggles = lspTogglesFromBody(await request.json());
    } catch {
        /* no body / not JSON — warm everything (the historical default) */
    }
    const manager = getPyrightLspManager();
    if (toggles.python !== false) {
        try {
            await manager.ensure();
        } catch {
            /* warm start is best-effort — the on-demand path retries */
        }
    }
    // Warm the generic sidecars too (gopls / tsserver / rust-analyzer)
    // — best-effort, same as pyright, skipping disabled groups.
    const servers: Array<Record<string, unknown>> = [];
    for (const spec of GENERIC_LSP_SERVERS) {
        const sidecar = getSidecarManager(spec);
        const disabled = spec.languageId === "go" ? toggles.go === false
            : spec.languageId === "typescript" ? toggles.typescript === false
                : spec.languageId === "rust" ? toggles.rust === false
                    : false;
        if (!disabled) {
            try {
                await sidecar.ensure();
            } catch {
                /* best-effort */
            }
        }
        servers.push({id: spec.id, ...sidecar.status()});
    }
    return NextResponse.json({ok: true, ...manager.getStatus(), servers});
}
