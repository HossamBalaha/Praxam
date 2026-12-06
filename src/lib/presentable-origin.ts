/**
 * presentable-origin — the WILDCARD-BIND sanitizer every minted link
 * passes through (share links, short links, collab invites).
 *
 * THE BUG IT CLOSES (reproduced on the standalone production server):
 * `next dev`/`next start`/`server.js` bind to ALL interfaces unless
 * told otherwise, and Next then prints
 *
 *   - Local:   http://localhost:3000
 *   - Network: http://0.0.0.0:3000
 *
 * A user who opens the "Network" line browses the IDE at
 * http://0.0.0.0:3000 — and every link minted from
 * `window.location.origin` then embeds `0.0.0.0` as the DESTINATION.
 * `0.0.0.0` is a listener wildcard ("every interface"), never a
 * place a client can connect to: Windows browsers refuse it outright
 * (ERR_ADDRESS_INVALID — "does not open anything"), so the minted
 * short link redirect lands on an address that cannot load.
 *
 * The mapping is deliberately narrow — ONLY the wildcard bind hosts
 * (`0.0.0.0`, `::`, `[::]`) become `localhost`; every real hostname
 * (192.168.x.x, tunnel domains, …) passes through untouched so
 * LAN/public invite links keep pointing at the machine that serves
 * them. Port (and scheme) survive: `http://0.0.0.0:3333` →
 * `http://localhost:3333`.
 *
 * Pure + isomorphic (no window access by default) — used from the
 * client link builders AND from the /s/<code> redirect route.
 */

/** The wildcard bind hostnames — a listener address, never a client
 * destination (see the header note). Compared case-insensitively. */
const WILDCARD_HOSTS = new Set(["0.0.0.0", "::", "[::]"]);

/**
 * Rewrite a wildcard bind hostname inside an origin (or full URL) to
 * the loopback name a browser can actually open. A BARE origin in →
 * a bare origin out; a FULL URL in → the same URL with only the
 * hostname rewritten. Unparseable input returns the input unchanged —
 * a broken string must never break the link builder that called
 * this.
 */
export function presentableOrigin(origin: string): string {
    if (typeof origin !== "string" || origin.length === 0) return origin;
    try {
        const url = new URL(origin);
        if (!WILDCARD_HOSTS.has(url.hostname.toLowerCase())) return origin;
        // Whether the caller passed a BARE origin (what every link
        // builder passes — window.location.origin) or a FULL URL —
        // decided BEFORE the hostname is rewritten.
        const wasBareOrigin = origin.trim().replace(/\/+$/, "") === url.origin;
        url.hostname = "localhost";
        return wasBareOrigin ? url.origin : url.href;
    } catch {
        return origin;
    }
}
