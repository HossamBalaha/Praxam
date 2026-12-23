/**
 * proxy-host-guard.ts — the SSRF posture of the /api/http-proxy relay.
 *
 * The relay exists so the API Client Workbench can test http(s) APIs
 * past browser CORS. That power is also the classic SSRF surface: a
 * malicious page (or a pasted URL) could aim the SERVER at loopback
 * services, private networks, or cloud metadata endpoints. The guard
 * closes the standard gaps while keeping the workbench's own use case
 * reachable:
 *
 *   ▸ PRIVATE/LOOPBACK HOSTS ARE BLOCKED BY DEFAULT — an IP literal
 *     (or a hostname that RESOLVES to one) in the loopback, private,
 *     link-local, unique-local or IPv4-mapped ranges is refused with
 *     a named error, at EVERY redirect hop (a public host that
 *     302-redirects to 127.0.0.1 is the textbook rebinding move and
 *     dies at the hop).
 *   ▸ THE EXPLICIT ESCAPE HATCH — the request body may carry
 *     allowPrivateHosts: true. The API Client Workbench sets it from
 *     its visible "Allow local & private hosts" toggle (Settings ▸
 *     Workbench row), so testing a localhost API stays one deliberate
 *     opt-in away, never a silent default. The flag is honored for the
 *     FIRST hop only if it was set, and re-checked per hop — the flag
 *     applies to the whole request, exactly like the timeout does.
 *   ▸ DNS-REBINDING — the hostname is re-resolved and re-checked at
 *     EVERY hop of the redirect chain, so a domain whose first answer
 *     is public and whose second answer is 169.254.169.254 is caught
 *     at the redirect that switches targets. (The residual window —
 *     one hostname resolving differently WITHIN a single fetch — is
 *     documented as a known limit in KNOWN-ISSUES.md; closing it fully
 *     needs connection pinning by resolved IP, which breaks TLS SNI.)
 *
 * The IP classification here is PURE (unit-tested); the resolver half
 * lives in the route (it needs node:dns) and only calls these pure
 * classifiers on each answer.
 */

/** The named refusal the route returns — every blocked case carries it. */
export const PRIVATE_HOST_REFUSAL = "host resolves to a private, loopback, or link-local address — the relay blocks these by default; enable the workbench's \"Allow local & private hosts\" toggle (or pass allowPrivateHosts: true) to test local APIs deliberately";

/** Classify one IPv4 literal (dotted quad) — PURE. */
export function IsPrivateIpv4(ip: string): boolean {
    const parts = ip.split(".");
    if (parts.length !== 4) return false;
    const octets: number[] = [];
    for (const p of parts) {
        if (!/^\d{1,3}$/.test(p)) return false;
        const n = Number(p);
        if (n > 255) return false;
        octets.push(n);
    }
    const [a, b] = octets;
    if (a === 10) return true; // 10.0.0.0/8 — private
    if (a === 127) return true; // 127.0.0.0/8 — loopback
    if (a === 0) return true; // 0.0.0.0/8 — "this host"
    if (a === 169 && b === 254) return true; // 169.254.0.0/16 — link-local (cloud metadata)
    if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12 — private
    if (a === 192 && b === 168) return true; // 192.168.0.0/16 — private
    if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 — CGNAT shared range
    if (a === 192 && b === 0) return true; // 192.0.0.0/24 + 192.0.2.0/24 — special-purpose
    if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 — benchmarking
    return false;
}

/** Expand an IPv6 literal (no zone id) into its 8 groups — PURE. */
function ExpandIpv6(ip: string): number[] | null {
    let text = ip;
    // Strip brackets; split off any zone (%eth0) and any embedded IPv4 tail.
    if (text.startsWith("[") && text.endsWith("]")) text = text.slice(1, -1);
    const zone = text.indexOf("%");
    if (zone >= 0) text = text.slice(0, zone);
    const v4 = text.match(/(\d+\.\d+\.\d+\.\d+)$/);
    if (v4) {
        const oct = v4[1].split(".").map(Number);
        text = text.slice(0, v4.index) + ((oct[0] << 8) | oct[1]).toString(16) + ":" + ((oct[2] << 8) | oct[3]).toString(16);
    }
    const halves = text.split("::");
    if (halves.length > 2) return null;
    const head = halves[0] ? halves[0].split(":") : [];
    const tail = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
    const missing = 8 - head.length - tail.length;
    if (halves.length === 2 && missing < 0) return null;
    if (halves.length === 1 && head.length !== 8) return null;
    const groups: number[] = [];
    for (const g of head) {
        const n = Number("0x" + g);
        if (!Number.isFinite(n)) return null;
        groups.push(n);
    }
    if (halves.length === 2) for (let i = 0; i < missing; i++) groups.push(0);
    for (const g of tail) {
        const n = Number("0x" + g);
        if (!Number.isFinite(n)) return null;
        groups.push(n);
    }
    return groups.length === 8 ? groups : null;
}

/** Classify one IPv6 literal — PURE. */
export function IsPrivateIpv6(ip: string): boolean {
    const g = ExpandIpv6(ip);
    if (!g) return false;
    if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0 && g[6] === 0 && g[7] === 1) return true; // ::1 — loopback
    if ((g[0] & 0xfe00) === 0xfc00) return true; // fc00::/7 — unique local
    if ((g[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 — link-local
    if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff) return true; // ::ffff:0:0/96 — IPv4-mapped (classify the embedded v4)
    if (g[0] === 0x100) return true; // 100::/64 — discard-only
    return false;
}

/** Classify a HOST (IPv4/IPv6 literal or a hostname) — hostnames are NOT
 * private until resolved (the route resolves and re-classifies). PURE. */
export function IsPrivateHostLiteral(hostname: string): boolean {
    const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, "");
    if (host.includes(":")) return IsPrivateIpv6(host);
    if (/^\d{1,3}(\.\d{1,3}){3}$/.test(host)) return IsPrivateIpv4(host);
    // The loopback and metadata NAMES — resolve differently per machine,
    // but their intent is unambiguous; the route blocks them by name too.
    if (host === "localhost" || host === "ip6-localhost" || host === "ip6-loopback" || host.endsWith(".localhost") || host.endsWith(".internal") || host.endsWith(".local")) return true;
    if (host === "metadata.google.internal" || host === "instance-data") return true;
    return false;
}
