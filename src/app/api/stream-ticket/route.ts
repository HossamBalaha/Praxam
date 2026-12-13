import {NextResponse} from "next/server";
import {mintStreamTicket} from "@/lib/stream-tickets";

/**
 * POST /api/stream-ticket — mint one short-lived, single-use stream
 * ticket (#87 residual).
 *
 * EventSource cannot send an Authorization header, so the SSE stream
 * GETs (/api/term/stream, /api/preview-stream) always 401 under token
 * mode. The client first calls THIS route with a normal fetch (which
 * DOES carry the Bearer header): the proxy below authenticates it
 * exactly like every other /api POST, and the response hands back one
 * random ticket the client appends to the stream URL. The proxy
 * accepts that ticket — once, for 60 s, on the two stream GETs only.
 *
 * The route body is intentionally empty; no re-verification happens
 * here because src/proxy.ts has ALREADY enforced the Bearer token
 * before the request reaches any handler (that is the one auth path
 * every /api route relies on today).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST() {
    const ticket = mintStreamTicket();
    return NextResponse.json({ok: true, ticket});
}
