import {NextResponse} from "next/server";

/**
 * GET /api/collab/reachability?base=<urlencoded base>
 *
 * Reachability probe for the Collaboration settings' external-host
 * field ("Use device public IP" and manual entries): the server checks
 * whether the configured origin is actually REACHABLE by fetching its
 * /api/health, so the app can warn the host BEFORE guests hit the
 * "no access / firewall" wall (the reported public-link failure).
 *
 * Constraints (the SSRF posture the app already documents in
 * proxy.ts — this is a localhost-first tool and the caller is the
 * host user probing their OWN configured address, the same trust
 * level as opening it in a browser):
 *   • Only http/https schemes.
 *   • Only the fixed /api/health path — no user-controlled path/query.
 *   • No redirects (a redirect is treated as unreachable).
 *   • One 4-second timeout, GET only, response body never read.
 *
 * Response: { ok, reachable, status?, error? }
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PROBE_TIMEOUT_MS = 4_000;

/** Where the probe target comes from: only the base's origin is used —
 *  any path/query the caller supplied is stripped, so the probe can
 *  only ever hit /api/health on the given host. */
function originOf(rawBase: string): string | null {
    try {
        const parsed = new URL(rawBase);
        if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
        if (parsed.username || parsed.password) return null;
        return parsed.origin;
    } catch {
        return null;
    }
}

export async function GET(request: Request) {
    const {searchParams} = new URL(request.url);
    const rawBase = (searchParams.get("base") ?? "").trim();
    if (!rawBase) {
        return NextResponse.json(
            {ok: false, reachable: false, error: "Missing the base URL to probe."},
            {status: 400}
        );
    }
    // Scheme handling: a scheme-less host defaults to http (the same
    // plain-HTTP assumption the invite builder makes for IP literals);
    // an EXPLICIT scheme must be http/https — anything else (ftp://,
    // file://, javascript:…) is rejected outright so it can never be
    // mangled into a fetchable http URL.
    const explicitScheme = /^[a-z][a-z0-9+.-]*:/i.exec(rawBase);
    if (explicitScheme && !/^https?:\/\//i.test(rawBase)) {
        return NextResponse.json(
            {ok: false, reachable: false, error: "Invalid base URL — only http and https origins can be probed."},
            {status: 400}
        );
    }
    const normalizedBase = /^https?:\/\//i.test(rawBase) ? rawBase : `http://${rawBase}`;
    const origin = originOf(normalizedBase);
    if (!origin) {
        return NextResponse.json(
            {ok: false, reachable: false, error: "Invalid base URL — expected http(s)://host[:port]."},
            {status: 400}
        );
    }
    try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
        const res = await fetch(`${origin}/api/health`, {
            cache: "no-store",
            redirect: "error",
            signal: controller.signal,
            headers: {"User-Agent": "Praxam-Collab-Reachability"},
        });
        clearTimeout(timer);
        return NextResponse.json({ok: true, reachable: res.ok, status: res.status});
    } catch {
        return NextResponse.json({
            ok: true,
            reachable: false,
            error:
                "Unreachable — the address did not answer within 4s. Guests outside this machine/network will likely fail to open the invite (router NAT / firewall / wrong port). A tunnel (cloudflared, ngrok, Caddy…) with its public address in the external host field bypasses both.",
        });
    }
}
