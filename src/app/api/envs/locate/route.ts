import {NextResponse} from "next/server";
import {locateVenvAtPath} from "@/lib/python-interpreter";

/**
 * POST /api/envs/locate  { path: string }
 *
 * Validates a user-located virtualenv for the Settings → Python
 * "Locate venv…" browser. `path` may be a venv DIRECTORY (what the
 * folder browser returns — bin/python / Scripts/python.exe inside it
 * is resolved) or a direct python BINARY path.
 *
 * The candidate is probed with the same interpreter check the run
 * pipeline uses for manual overrides, so only a real Python that
 * answers a version probe is accepted.
 *
 * Response: { env: { path, label, source, version, hasScientificStack } }
 *           or { error } with 400/404.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
    // Malformed JSON is a client error — answer 400 like the sibling routes.
    let body: { path?: string };
    try {
        body = (await request.json()) as { path?: string };
    } catch {
        return NextResponse.json({error: "Invalid JSON body."}, {status: 400});
    }
    try {
        const candidatePath = (body.path ?? "").trim();
        if (!candidatePath) {
            return NextResponse.json(
                {error: "Missing 'path' in request body."},
                {status: 400}
            );
        }
        const env = await locateVenvAtPath(candidatePath);
        if (!env) {
            return NextResponse.json(
                {
                    error:
                        "No runnable Python found there. Pick the venv folder itself (the one containing bin/python or Scripts/python.exe).",
                },
                {status: 404}
            );
        }
        return NextResponse.json({env});
    } catch (err) {
        return NextResponse.json(
            {error: `Locate failed: ${(err as Error).message}`},
            {status: 500}
        );
    }
}
