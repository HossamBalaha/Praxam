import {NextResponse} from "next/server";

/**
 * GET /api/collab/public-ip
 *
 * Resolves this device's public IP address server-side so the
 * Collaboration settings can offer "use the device's public IP" as the
 * external-host default when the user has no website / tunnel domain
 * (Settings → Collaboration → External host URL).
 *
 * Why server-side: the app's CSP pins `connect-src 'self'`, so the
 * browser can never call an IP-echo service directly; this route does
 * the lookup with Node's fetch against FIXED, well-known echo hosts
 * (no user input ever reaches the URL — there is no SSRF surface), with
 * a short timeout, and answers once one of them succeeds.
 *
 * Response: { ok, ip, source } or { ok: false, error }
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Fixed echo endpoints (url, how the IP is extracted). None of them
 *  takes user input — the request list is compile-time constant. */
const ECHO_ENDPOINTS: Array<{
    name: string;
    url: string;
    kind: "text" | "json";
    jsonField?: string;
}> = [
    {name: "ipify", url: "https://api.ipify.org?format=json", kind: "json", jsonField: "ip"},
    {name: "ifconfig.me", url: "https://ifconfig.me/ip", kind: "text"},
    {name: "icanhazip", url: "https://icanhazip.com", kind: "text"},
];

/** How long to wait for one echo host before moving to the next. */
const ECHO_TIMEOUT_MS = 4_000;

/** An IPv4 or IPv6 literal — anything else a host answered with is
 *  rejected (never echoed back into a URL the app builds). */
function isIpLiteral(value: string): boolean {
    const v = value.trim();
    // IPv4: four 0-255 dot-separated octets.
    const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(v);
    if (v4) return v4.slice(1).every((octet) => Number(octet) <= 255);
    // IPv6: hex groups and colons (plus one optional embedded IPv4 tail).
    return /^[0-9A-Fa-f:]+(\.\d{1,3}){3}?$/.test(v) && v.includes(":");
}

export async function GET() {
    for (const endpoint of ECHO_ENDPOINTS) {
        // The timer stays armed through the BODY read too — clearing it at
        // header-arrival let an echo host that trickles (or stalls) its
        // body hold this request open with no deadline left. Both settle
        // paths disarm it (the catch covers fetch AND text failures).
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
            const controller = new AbortController();
            timer = setTimeout(() => controller.abort(), ECHO_TIMEOUT_MS);
            const res = await fetch(endpoint.url, {
                cache: "no-store",
                signal: controller.signal,
                headers: {"User-Agent": "Praxam-Collab-External-Host"},
            });
            if (!res.ok) {
                clearTimeout(timer);
                timer = undefined;
                continue;
            }
            const body = await res.text();
            clearTimeout(timer);
            timer = undefined;
            const candidate =
                endpoint.kind === "json"
                    ? (() => {
                        try {
                            const parsed = JSON.parse(body) as Record<string, unknown>;
                            return typeof parsed[endpoint.jsonField ?? "ip"] === "string"
                                ? (parsed[endpoint.jsonField ?? "ip"] as string)
                                : "";
                        } catch {
                            return "";
                        }
                    })()
                    : body;
            if (isIpLiteral(candidate)) {
                return NextResponse.json({
                    ok: true,
                    ip: candidate.trim(),
                    source: endpoint.name,
                });
            }
        } catch {
            if (timer) clearTimeout(timer);
            // This echo host failed (offline, blocked, timeout) — try the next.
        }
    }
    return NextResponse.json(
        {
            ok: false,
            error:
                "Could not resolve this device's public IP (offline, or every echo service is unreachable). Enter the external host URL manually.",
        },
        {status: 503}
    );
}
