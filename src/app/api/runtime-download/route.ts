import {NextResponse} from "next/server";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import {getProjectsParentRoot} from "@/lib/scripts";
import {downloadSpecForRuntime, downloadVerificationError, normalizeDownloadPlatform} from "@/lib/runtime-download-spec";

/**
 * POST /api/runtime-download — the OPT-IN assisted runtime download.
 *
 * Body: { runtime: string, platform: "windows"|"macos"|"linux",
 *         assisted: boolean }
 *
 * Downloads the OFFICIAL installer/archive for a missing runtime from
 * the runtime's canonical URL (the table in lib/language-runtimes.ts —
 * python.org, nodejs.org, go.dev) into the app's downloads directory
 * (the projects-parent-adjacent convention: every user artifact the
 * app writes lives next to the projects, never inside the app), with:
 *
 *   - a PROGRESS SSE stream (start → progress → done/error — the same
 *     stream pattern /api/install-deps uses);
 *   - a HARD 500 MB cap plus the per-runtime size bounds and the
 *     content-type check from the spec table (see that table's header
 *     for why hash pinning is a per-release concern);
 *   - an assisted flag the client only sends when the user enabled
 *     "Assisted runtime downloads" (default OFF) AND confirmed the
 *     dialog naming the exact URL and destination.
 *
 * The route NEVER executes the downloaded file and NEVER installs
 * anything silently: the final event tells the user where the artifact
 * landed and what to do with it. The copyable manual install command
 * remains the primary provisioning path.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The hard ceiling no assisted download may ever cross. */
const MAX_TOTAL_BYTES = 500 * 1024 * 1024;
/** The whole transfer (headers + body) must finish inside this budget. */
const DOWNLOAD_TIMEOUT_MS = 10 * 60_000;
/** The downloads folder name under the projects parent root. */
const DOWNLOADS_DIR = "downloads";
/** Canonical hosts the table's URLs are allowed to resolve through. */
const CANONICAL_HOSTS = new Set([
    "www.python.org",
    "python.org",
    "nodejs.org",
    "go.dev",
    "dl.google.com",
]);

/** One SSE event — the shape the dialog's EventSource parses. */
interface DownloadEvent {
    type: "start" | "progress" | "done" | "error";
    [key: string]: unknown;
}

export async function POST(request: Request) {
    let body: { runtime?: string; platform?: string; assisted?: boolean };
    try {
        body = await request.json();
    } catch {
        return NextResponse.json({ok: false, error: "Invalid JSON body."}, {status: 400});
    }

    // The OPT-IN gate — the client only sends assisted:true after the
    // settings toggle (default OFF) and the explicit confirmation.
    if (body.assisted !== true) {
        return NextResponse.json(
            {
                ok: false,
                error: "Assisted runtime downloads are off. Enable the setting and confirm the dialog, or use the copyable manual command.",
            },
            {status: 403}
        );
    }

    // The runtime must carry a canonical spec — no arbitrary URLs ever
    // reach the fetch below.
    const spec = downloadSpecForRuntime(String(body.runtime ?? ""));
    if (!spec) {
        return NextResponse.json(
            {ok: false, error: "No canonical download is registered for that runtime — use the manual command."},
            {status: 400}
        );
    }
    const platform = normalizeDownloadPlatform(body.platform);
    const urlText = spec.urls[platform];
    const fileName = spec.fileName[platform];

    // Belt-and-braces URL validation: the spec table is compiled here,
    // but the scheme + host check documents (and enforces) the policy.
    let target: URL;
    try {
        target = new URL(urlText);
    } catch {
        return NextResponse.json({ok: false, error: "The registered download URL is invalid."}, {status: 500});
    }
    if (target.protocol !== "https:" || !CANONICAL_HOSTS.has(target.hostname)) {
        return NextResponse.json(
            {ok: false, error: `Refusing to download from a non-canonical host (${target.hostname}).`},
            {status: 400}
        );
    }

    // The destination — the downloads folder next to the projects
    // (SCRIPTS_ROOT-adjacent convention), never inside the app tree.
    const downloadsDir = path.join(/* turbopackIgnore: true */ getProjectsParentRoot(), DOWNLOADS_DIR);
    const destPath = path.join(/* turbopackIgnore: true */ downloadsDir, fileName);
    const relCheck = path.relative(downloadsDir, destPath);
    if (relCheck.startsWith("..") || path.isAbsolute(relCheck)) {
        return NextResponse.json({ok: false, error: "Invalid destination path."}, {status: 400});
    }
    try {
        await fsp.mkdir(downloadsDir, {recursive: true});
    } catch (err) {
        return NextResponse.json(
            {ok: false, error: `Could not create the downloads folder: ${(err as Error).message}`},
            {status: 500}
        );
    }
    try {
        await fsp.stat(/* turbopackIgnore: true */ destPath);
        return NextResponse.json(
            {ok: false, error: `"${fileName}" already exists in the downloads folder — delete it first if you want a fresh copy.`},
            {status: 409}
        );
    } catch {
        /* does not exist — good, the download may proceed */
    }

    // The SSE response — the download itself runs inside the stream so
    // the dialog sees live progress (the install-deps pattern).
    const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
            const encoder = new TextEncoder();
            let streamClosed = false;
            const send = (event: DownloadEvent) => {
                if (streamClosed) return;
                try {
                    controller.enqueue(encoder.encode(`data: ${JSON.stringify(event)}\n\n`));
                } catch {
                    streamClosed = true;
                }
            };
            const finish = () => {
                if (streamClosed) return;
                streamClosed = true;
                try {
                    controller.close();
                } catch {
                    /* already closed */
                }
            };

            send({
                type: "start",
                runtime: spec.id,
                label: spec.label,
                version: spec.version,
                url: urlText,
                fileName,
                destPath,
            });

            // The transfer deadline covers headers AND body — an
            // upstream that trickles bytes forever cannot outlive it.
            const abortController = new AbortController();
            const deadline = setTimeout(() => abortController.abort(), DOWNLOAD_TIMEOUT_MS);
            try {
                const res = await fetch(target, {
                    redirect: "follow",
                    credentials: "omit",
                    signal: abortController.signal,
                });
                if (!res.ok || !res.body) {
                    send({
                        type: "error",
                        error: `The canonical server answered HTTP ${res.status} — nothing was saved.`,
                    });
                    finish();
                    return;
                }

                // PRE-FLIGHT verification from the declared headers: the
                // content type must match the spec's expectation and the
                // declared length must sit inside the size bounds.
                const contentType = res.headers.get("content-type") ?? "";
                const declaredLength = Number(res.headers.get("content-length") ?? "");
                const declaredBytes = Number.isFinite(declaredLength) && declaredLength > 0 ? declaredLength : null;
                if (declaredBytes !== null) {
                    const declaredProblem = downloadVerificationError(spec, contentType, declaredBytes);
                    if (declaredProblem) {
                        send({type: "error", error: declaredProblem});
                        finish();
                        return;
                    }
                }

                // Stream the body to disk with progress events, a
                // per-spec bound, and the hard 500 MB ceiling.
                const reader = res.body.getReader();
                const out = fs.createWriteStream(destPath);
                let received = 0;
                let lastProgressAt = 0;
                for (;;) {
                    const {done, value} = await reader.read();
                    if (done) break;
                    if (value && value.byteLength > 0) {
                        received += value.byteLength;
                        if (received > MAX_TOTAL_BYTES) {
                            send({
                                type: "error",
                                error: "The download passed the hard 500 MB ceiling — aborted, the partial file was deleted.",
                            });
                            out.destroy();
                            try {
                                await fsp.unlink(destPath);
                            } catch {
                                /* the partial file may already be gone */
                            }
                            abortController.abort();
                            finish();
                            return;
                        }
                        if (received > spec.maxBytes) {
                            send({
                                type: "error",
                                error: `The download exceeded the ${Math.round(spec.maxBytes / (1024 * 1024))} MB bound for ${spec.label} — aborted, the partial file was deleted.`,
                            });
                            out.destroy();
                            try {
                                await fsp.unlink(destPath);
                            } catch {
                                /* the partial file may already be gone */
                            }
                            abortController.abort();
                            finish();
                            return;
                        }
                        // Write the chunk, honoring the write stream's
                        // backpressure so a fast network cannot balloon
                        // the queue into memory.
                        if (!out.write(value)) {
                            await new Promise<void>((resolveDrain) => out.once("drain", () => resolveDrain()));
                        }
                        // Progress at most every 250 ms — megabyte-chatty
                        // events help nobody.
                        const now = Date.now();
                        if (now - lastProgressAt > 250) {
                            lastProgressAt = now;
                            send({
                                type: "progress",
                                received,
                                total: declaredBytes,
                            });
                        }
                    }
                }
                await new Promise<void>((resolveEnd) => out.end(resolveEnd));

                // POST-FLIGHT verification on the REAL byte count.
                const actualProblem = downloadVerificationError(spec, contentType, received);
                if (actualProblem) {
                    send({type: "error", error: actualProblem});
                    try {
                        await fsp.unlink(destPath);
                    } catch {
                        /* best effort cleanup */
                    }
                    finish();
                    return;
                }

                send({
                    type: "done",
                    path: destPath,
                    bytes: received,
                    manualStep: spec.manualStep,
                    note: "The IDE downloaded the file only — it did NOT run it. Install it yourself when ready.",
                });
            } catch (err) {
                const aborted = abortController.signal.aborted;
                send({
                    type: "error",
                    error: aborted
                        ? `The download timed out after ${Math.round(DOWNLOAD_TIMEOUT_MS / 60_000)} minutes.`
                        : (err as Error).message || "The download failed.",
                });
                // Best-effort cleanup of any partial file.
                try {
                    await fsp.unlink(destPath);
                } catch {
                    /* nothing to clean */
                }
            } finally {
                clearTimeout(deadline);
                finish();
            }
        },
    });

    return new Response(stream, {
        headers: {
            "Content-Type": "text/event-stream; charset=utf-8",
            "Cache-Control": "no-cache, no-transform",
            Connection: "keep-alive",
            "X-Accel-Buffering": "no",
        },
    });
}
