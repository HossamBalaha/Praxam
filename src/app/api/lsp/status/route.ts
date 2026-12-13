import {NextResponse} from "next/server";
import {lspTogglesFromParams} from "@/app/api/lsp/lsp-dispatch";
import {
    GENERIC_LSP_SERVERS,
    LSP_SERVER_LABELS,
    PYRIGHT_SERVER_ID,
    type LspServerStatusRow,
} from "@/lib/lsp-server-registry";
import {getSidecarManager} from "@/lib/lsp-sidecar";
import {getPyrightLspManager} from "@/lib/pyright-lsp";

/**
 * GET /api/lsp/status?off=<ids>
 *
 * A PURE snapshot of every language server's lifecycle — this route
 * never spawns anything, so polling it is free. The client uses it to
 * decide whether LSP features (hover, F12, F2, live diagnostics) are
 * offered or the regex/AST-lite fallbacks stay in charge; the
 * diagnostics panel renders the per-server rows (#24).
 *
 * `off` (comma-separated disabled server-group ids, #31/#32) marks the
 * disabled groups as state "off" — the settings live browser-side, so
 * the CLIENT forwards them (a plain GET without the param shows every
 * server's real state).
 *
 * Response shape:
 *   {
 *     ok: true,
 *     state: "stopped" | "starting" | "ready" | "failed" | "unavailable",
 *     ready: boolean, available: boolean,
 *     reason: string | null,
 *     serverVersion: string | null,   // pyright's own version
 *     pythonPath: string | null,
 *     generation: number,             // bumped per (re)start
 *     restarts: number, startedAt: number | null,
 *     processAlive: boolean,
 *     servers: [                      // #24: one row per server
 *       {id, label, state, reason, serverVersion}
 *     ]
 *   }
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    // The optional disabled-group ids from the client's settings (#32).
    const toggles = lspTogglesFromParams(new URL(request.url).searchParams);
    // The process-wide sidecar manager.
    const manager = getPyrightLspManager();
    // The pyright status (pure snapshot).
    const pyright = manager.getStatus();
    // The per-server rows (#24): pyright first, then the generic sidecars.
    const servers: LspServerStatusRow[] = [
        {
            id: PYRIGHT_SERVER_ID,
            label: LSP_SERVER_LABELS[PYRIGHT_SERVER_ID] ?? PYRIGHT_SERVER_ID,
            // A disabled group reports "off" — never spawned (#32).
            state: toggles.python === false ? "off" : pyright.state,
            reason: toggles.python === false ? "Disabled in Settings → Editor → Language servers" : pyright.reason,
            serverVersion: toggles.python === false ? null : pyright.serverVersion,
        },
    ];
    for (const spec of GENERIC_LSP_SERVERS) {
        // The pure status snapshot (never spawns).
        const sidecar = getSidecarManager(spec);
        const status = sidecar.status();
        // The group's toggle (typescript also covers the js pairing,
        // but the row reflects the SERVER group itself).
        const disabled = spec.languageId === "go" ? toggles.go === false
            : spec.languageId === "typescript" ? toggles.typescript === false
                : spec.languageId === "rust" ? toggles.rust === false
                    : false;
        servers.push({
            id: spec.id,
            label: LSP_SERVER_LABELS[spec.id] ?? spec.label,
            state: disabled ? "off" : status.state,
            reason: disabled ? "Disabled in Settings → Editor → Language servers" : status.reason,
            serverVersion: disabled ? null : status.serverVersion,
        });
    }
    // The pure snapshot + the rows.
    return NextResponse.json({ok: true, ...pyright, servers});
}
