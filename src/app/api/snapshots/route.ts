import {NextResponse} from "next/server";
import {saveSnapshot, validateSnapshotPayload} from "@/lib/snapshot-store";

/**
 * POST /api/snapshots
 *
 * Body: { name: <the snapshot's display name>, payload: <the encoded
 *         #praxam= hash payload — plain base64 or C + base64> }
 *
 * The SHORT-LINK maker of the Publish Snapshot flow (the "make it
 * like bitly" behavior): the client validates + encodes the workspace
 * through the shared codec (lib/snapshot-link), POSTs the payload
 * once, and gets back { ok, code } — the share link becomes
 * `<origin>/s/<code>` (the /s route restores it). The payload is
 * RE-VALIDATED here (the same parse the boot side runs) so a stored
 * snapshot can never redirect into a boot-time parse error, and the
 * disk store refuses anything oversized.
 *
 * Response: { ok: true, code } | { ok: false, error } (400).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    // Malformed JSON is a client error — answer 400 like the sibling routes.
    let body: {name?: unknown; payload?: unknown};
    try {
        body = (await request.json()) as {name?: unknown; payload?: unknown};
    } catch {
        return NextResponse.json({ok: false, error: "Invalid JSON body."}, {status: 400});
    }
    try {
        if (typeof body.payload !== "string" || body.payload.length === 0) {
            return NextResponse.json(
                {ok: false, error: "The snapshot payload is missing."},
                {status: 400}
            );
        }
        const payload = validateSnapshotPayload(body.payload);
        if (payload === null) {
            return NextResponse.json(
                {
                    ok: false,
                    error:
                        "The snapshot payload did not validate — re-publish the snapshot from the IDE.",
                },
                {status: 400}
            );
        }
        const name = typeof body.name === "string" ? body.name : "";
        const code = saveSnapshot(name, payload);
        if (code === null) {
            return NextResponse.json(
                {ok: false, error: "The snapshot could not be stored on this machine."},
                {status: 500}
            );
        }
        return NextResponse.json({ok: true, code});
    } catch (err) {
        return NextResponse.json(
            {ok: false, error: (err as Error).message || "The snapshot could not be stored."},
            {status: 500}
        );
    }
}
