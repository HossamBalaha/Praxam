import {NextResponse} from "next/server";
import {recordServerTrust} from "@/lib/server-trust";

/**
 * POST /api/trust — mirror one workspace-trust decision to the server
 * (#90). Body: {root: string, trusted: boolean}.
 *
 * The client fires this fire-and-forget whenever the user records a
 * decision in the trust dialog (lib/workspace-trust.ts) and once per
 * boot for the standing decision (workspace-trust-dialog.tsx), so the
 * spawn-capable routes can enforce an explicit "Keep restricted"
 * server-side too (lib/server-trust.ts — fail-open by design).
 *
 * The root is validated as a non-empty string of at most 512 chars
 * and is NOT path-checked: the mirror only KEYS decisions (the gated
 * routes compare it against their own resolved scripts root), it
 * never reads or writes the filesystem.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MAX_ROOT_CHARS = 512;

export async function POST(request: Request) {
    let body: {root?: unknown; trusted?: unknown};
    try {
        body = await request.json();
    } catch {
        return NextResponse.json({ok: false, error: "Invalid JSON body."}, {status: 400});
    }
    const root = typeof body.root === "string" ? body.root.trim() : "";
    if (!root || root.length > MAX_ROOT_CHARS) {
        return NextResponse.json(
            {ok: false, error: `Body must include a non-empty 'root' (max ${MAX_ROOT_CHARS} chars).`},
            {status: 400}
        );
    }
    if (typeof body.trusted !== "boolean") {
        return NextResponse.json(
            {ok: false, error: "Body must include a boolean 'trusted'."},
            {status: 400}
        );
    }
    recordServerTrust(root, body.trusted);
    return NextResponse.json({ok: true});
}
