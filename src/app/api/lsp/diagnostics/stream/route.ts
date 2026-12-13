import {lspManagerFor, lspTogglesFromParams} from "@/app/api/lsp/lsp-dispatch";
import {type LspRequestBody, resolveLspDocument} from "@/lib/lsp-request";
import {mapDiagnostics} from "@/lib/lsp-mapping";
import {
    pyrightVersionReader,
    sidecarVersionReader,
    watchDiagnosticsVersion,
} from "@/lib/lsp-diagnostics-watcher";

/**
 * GET /api/lsp/diagnostics/stream?folder=<slug>&file=<slug>&lspOff=<ids>
 *
 * The PUSH side of live diagnostics — the SSE companion of the pull
 * route (/api/lsp/diagnostics). The old contract was a 1.5 s client
 * poll: one HTTP request per open file per tick, with squiggles up to
 * a poll period stale. This route keeps ONE long-lived connection per
 * open file and pushes a fresh event the moment the manager's
 * diagnostics cache MOVES (a 250 ms server-side watcher over the
 * per-uri version counters — see lib/lsp-diagnostics-watcher.ts):
 * fresher squiggles, strictly fewer requests.
 *
 * Events (one per SSE message):
 *   data: {"diagnostics":[…],"version":N,"generation":N}\n\n
 *   — sent immediately on connect (the initial snapshot) and again on
 *     every publish/restart the watcher observes. The payload shape is
 *     the pull route's { ok, available, diagnostics, version,
 *     generation } minus the fields a stream can decide once.
 *   : ping\n\n
 *   — a heartbeat comment every 15 s (proxies love to idle-close).
 *
 * The stream SELF-CLOSES after 5 minutes (MAX_STREAM_MS) so a dead
 * connection can never pin a watcher forever; the client reconnects —
 * the initial snapshot makes every reconnect self-healing (a missed
 * batch arrives as the first event of the new stream). The watcher
 * detaches on client abort (request.signal) through the unsubscribe.
 *
 * The OFF / NONE dispatch kinds answer plain JSON — the client falls
 * back to its poll loop, which handles both honestly (off →
 * available:false rows, none → 400).
 */
export const runtime = "nodejs";
// SSE: do not buffer the response.
export const dynamic = "force-dynamic";

/** The self-close ceiling — one stream lives at most this long. */
const MAX_STREAM_MS = 5 * 60 * 1000;
/** Heartbeat cadence (a comment frame — never surfaces as an event). */
const HEARTBEAT_MS = 15 * 1000;

export async function GET(request: Request) {
    // The query parameters.
    const {searchParams} = new URL(request.url);
    // Build the resolver input from the slugs.
    const body: LspRequestBody = {folder: searchParams.get("folder") ?? "", file: searchParams.get("file") ?? ""};
    // Resolve the document.
    const resolved = await resolveLspDocument(body);
    // Malformed input — plain JSON 400 (the client falls back to poll).
    if ("error" in resolved) {
        return Response.json({ok: false, error: resolved.error}, {status: 400});
    }
    // The language gate — exactly ONE manager per document.
    const dispatch = lspManagerFor(resolved.doc.fileName, lspTogglesFromParams(searchParams));
    // The off/none kinds are the poll's honest territory — decline as
    // JSON so the client's fallback loop owns them.
    if (dispatch.kind === "off" || dispatch.kind === "none") {
        return Response.json({ok: false, error: "No language server for this document."}, {status: dispatch.kind === "off" ? 200 : 400});
    }

    // The per-manager snapshot + version plumbing. The union narrows
    // through dispatch.kind on EVERY snapshot (a restart can swap the
    // running child under the same manager instance — the readers must
    // stay dispatch-anchored, never hoisted).
    const uri = resolved.doc.uri;
    /** The CURRENT rows + counters (what every event carries). */
    const snapshot = async (): Promise<{diagnostics: ReturnType<typeof mapDiagnostics>; version: number; generation: number}> => {
        // The PYRIGHT branch — the cached publish (null = nothing yet).
        if (dispatch.kind === "pyright") {
            const cached = dispatch.manager.getDiagnostics(uri);
            return {
                diagnostics: cached ? mapDiagnostics(cached.diagnostics) : [],
                version: cached?.version ?? 0,
                generation: dispatch.manager.getStatus().generation,
            };
        }
        // The SIDECAR branch — the synced buffer stands; never read the
        // disk over it (the pull route's #23 contract).
        if (dispatch.kind === "sidecar") {
            const diagsGen = await dispatch.manager.getDiagnostics({uri});
            return {
                diagnostics: mapDiagnostics(diagsGen as Parameters<typeof mapDiagnostics>[0]),
                version: dispatch.manager.diagnosticsVersion(uri),
                generation: dispatch.manager.status().generation,
            };
        }
        // Unreachable (off/none answered above) — the honest empty.
        return {diagnostics: [], version: 0, generation: 0};
    };
    /** The version reader for THIS dispatch's manager. */
    const versionReader = () =>
        dispatch.kind === "pyright"
            ? pyrightVersionReader(dispatch.manager, uri)
            : sidecarVersionReader((dispatch as {kind: "sidecar"; manager: import("@/lib/lsp-sidecar").GenericSidecarManager}).manager, uri);

    // The encoder every frame shares.
    const encoder = new TextEncoder();
    // The stream's liveness flags.
    let closed = false;
    // Serializes sends — a watcher fire during an in-flight snapshot
    // coalesces into the NEXT send instead of interleaving frames.
    let sending = false;
    let sendQueued = false;

    const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
            /** One SSE data frame (guarded by the closed flag). */
            const send = async (obj: Record<string, unknown>) => {
                if (closed) return;
                try {
                    controller.enqueue(encoder.encode(`data: ${JSON.stringify(obj)}\n\n`));
                } catch {
                    // The controller died mid-send — the cancel path cleans up.
                }
            };
            /** Send the snapshot, coalescing overlapping fires into one. */
            const pushSnapshot = async () => {
                // A send is already running — queue exactly one more.
                if (sending) {
                    sendQueued = true;
                    return;
                }
                sending = true;
                try {
                    await send({ok: true, available: true, ...(await snapshot())});
                } finally {
                    sending = false;
                    // A fire landed while we were sending — one more pass.
                    if (sendQueued && !closed) {
                        sendQueued = false;
                        void pushSnapshot();
                    }
                }
            };
            // The heartbeat — comment frames keep middleboxes open.
            const heartbeat = setInterval(() => {
                if (closed) return;
                try {
                    controller.enqueue(encoder.encode(`: ping\n\n`));
                } catch {
                    // Dead controller — the cancel path cleans up.
                }
            }, HEARTBEAT_MS);
            if (typeof heartbeat.unref === "function") heartbeat.unref();
            // The self-close ceiling — the client reconnects.
            const deadline = setTimeout(() => {
                cleanup();
            }, MAX_STREAM_MS);
            if (typeof deadline.unref === "function") deadline.unref();
            // The watcher detach — subscribed exactly once, detached on
            // close/abort/deadline (idempotent via the closed flag).
            let detach: (() => void) | null = null;
            const cleanup = () => {
                if (closed) return;
                closed = true;
                clearInterval(heartbeat);
                clearTimeout(deadline);
                detach?.();
                try {
                    controller.close();
                } catch {
                    // Already closed — nothing to do.
                }
            };
            // Client aborts (navigation, file switch, unmount) — detach.
            request.signal.addEventListener("abort", cleanup);
            // Subscribe to the version watcher (the composed counters
            // move on every publish AND every restart).
            detach = watchDiagnosticsVersion(versionReader(), () => {
                void pushSnapshot();
            });
            // The initial snapshot — the stream's first event.
            await pushSnapshot();
        },
        cancel() {
            // The reader went away (client abort/close).
            closed = true;
        },
    });

    return new Response(stream, {
        headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
        },
    });
}
