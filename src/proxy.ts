import {NextRequest, NextResponse} from "next/server";
import {consumeStreamTicket} from "@/lib/stream-tickets";
import {
    defaultRateLimitSelection,
    isSyncRateLimitStore,
    MemoryRateLimitStore,
    rateLimitStoreForProcess,
    type RateLimitCount,
    type RateLimitSelection,
} from "@/lib/rate-limit-store";

/**
 * API guard — bearer-token auth + rate limiting for every /api/* route.
 *
 * ── Auth (opt-in) ──────────────────────────────────────────────────
 * Praxam is a localhost-first single-user tool, but /api/run,
 * /api/term and friends are powerful. If you ever expose the port
 * (docker -p, Caddy, SSH tunnel, …), set:
 *
 * APP_ACCESS_TOKEN=<long-random-string>
 *
 * in the server environment. Every /api request must then carry
 *
 * Authorization: Bearer <token>
 *
 * The one structural exception: the /api/collab subtree is EXEMPT from
 * the token wall — the live-collaboration relay carries its OWN
 * per-room door password (a sha256 verifier the route re-checks on
 * every request), and its reachability / public-ip probes are the
 * diagnostics that keep public collaboration links debuggable — which
 * is what lets guests of PUBLIC collaboration links connect without
 * the host's server-wide token (the reported "no access" wall).
 *
 * The browser UI detects the 401 and asks for the token once (it is
 * kept in localStorage on the CLIENT only for the session; the server
 * never stores it). Unset / empty → auth is off (localhost default).
 *
 * SSE EXCEPTION — the one-shot stream ticket (residual):
 * EventSource cannot send headers, so the two SSE stream GETs
 * (/api/term/stream, /api/preview-stream) would always 401 under
 * token mode. For those GETs ONLY, a `?ticket=…` param minted by
 * POST /api/stream-ticket (a normal fetch that DID carry the Bearer
 * header) is accepted as a single-use alternative — see the auth
 * block below and lib/stream-tickets.ts. Everything else keeps the
 * header wall, including POSTs carrying a ticket param.
 *
 * ── Cross-site (CSRF) guard — active only when no token is set ────
 * With auth off, any webpage open in ANY local browser can silently
 * POST to the API (a no-cors fetch with a text/plain body is exactly
 * that drive-by). Requests whose browser-set Origin / Sec-Fetch-Site
 * headers name a foreign site get a 403; header-less non-browser
 * clients (curl, the server itself, Electron's main process) always
 * pass. See crossSiteBlocked() below for the full reasoning.
 *
 * ── Rate limiting (always on, per client IP) ───────────────────────
 * Sliding-window counters behind a PLUGGABLE store
 * (lib/rate-limit-store.ts). Classes:
 * exec — /api/run, /api/run-all, /api/console, /api/term*, … 60/min
 * ai — /api/ai-* 40/min
 * other — everything else (reads, file ops, git) 600/min
 * Override via APP_RATE_LIMIT_EXEC / _AI / _OTHER; set any to 0
 * to disable that class.
 *
 * Store selection: APP_RATELIMIT_STORE=memory (default, the
 * per-process counters) | redis (the OPTIONAL multi-instance tier —
 * a guarded dynamic import of ioredis, NOT a package.json
 * dependency; APP_REDIS_URL names the server). When redis is
 * asked for but the module is missing or the URL is unset, the proxy
 * logs ONE degraded-mode warning, falls back to memory, and stamps
 * the response with X-Praxam-Rate-Limit-Store: memory-fallback so
 * the operator can see the honest state. A shared store (e.g.
 * Redis) is still required BEFORE scaling; until then
 * docker-compose.yml and the Caddyfile both pin this warning next to
 * their proxy blocks, and the scale guard below warns once at
 * startup when APP_REPLICAS > 1 or APP_WARN_SCALE is set.
 */

/* ── startup scale guard ─────────────────────────────────────
 * Warn ONCE per process when the operator signals a multi-replica
 * deployment: the in-process rate limiter (and every other
 * module-level registry — terminal sessions, stream tickets, the
 * server trust mirror) is per-replica, never shared. */
const configuredReplicas = Number(process.env.APP_REPLICAS ?? "");
if (process.env.APP_WARN_SCALE || (configuredReplicas > 1)) {
    console.warn(
        "[praxam] Multi-replica deployment detected (APP_REPLICAS=" +
            `${process.env.APP_REPLICAS ?? "unset"}). ` +
            "The in-memory session/ticket registries live IN-PROCESS (src/proxy.ts) — " +
            "every replica carries its own budget. Run exactly 1 replica, or set APP_RATELIMIT_STORE=redis + APP_REDIS_URL to share the rate-limit counters first."
    );
}

const EXEMPT_PATHS = new Set<string>([
    // The health probe lets uptime monitors / curl checks verify the
    // server without knowing the token.
    "/api/health",
]);

/** The ONLY paths where a one-shot `?ticket=` may substitute for the
 *  Authorization header (residual): the two SSE stream GETs an
 *  EventSource cannot attach headers to. Keep this list minimal — a
 *  ticket on any other path (or method) is ignored. */
const STREAM_TICKET_PATHS = new Set<string>(["/api/term/stream", "/api/preview-stream"]);

/** Request classes with their routes and default limits (per minute). */
const RATE_CLASSES: Array<{
    name: "exec" | "ai" | "other";
    test: (p: string) => boolean;
    env: string;
    default: number;
}> = [
    {
        name: "exec",
        test: (p) =>
            p.startsWith("/api/run") ||
            p.startsWith("/api/console") ||
            p.startsWith("/api/term") ||
            p.startsWith("/api/debug") ||
            p.startsWith("/api/profile") ||
            p.startsWith("/api/test") ||
            p.startsWith("/api/stop") ||
            p.startsWith("/api/watch"),
        env: "APP_RATE_LIMIT_EXEC",
        default: 60,
    },
    {
        name: "ai",
        test: (p) => p.startsWith("/api/ai-"),
        env: "APP_RATE_LIMIT_AI",
        default: 40,
    },
    {name: "other", test: () => true, env: "APP_RATE_LIMIT_OTHER", default: 600},
];

/** The ACTIVE limiter selection — starts as the synchronous memory
 *  default and swaps to the redis tier (or the documented
 *  memory-fallback) once the optional-module probe settles. Only the
 *  redis configuration ever kicks the async resolution. */
let activeSelection: RateLimitSelection = defaultRateLimitSelection();
if ((process.env.APP_RATELIMIT_STORE ?? "").trim().toLowerCase() === "redis") {
    // The async upgrade — swap the active store when the probe lands
    // and log the ONE-TIME degraded-mode warning when it cannot.
    void rateLimitStoreForProcess().then((selection) => {
        activeSelection = selection;
        if (selection.warning) {
            console.warn(`[praxam] ${selection.warning}`);
        }
    });
}

/** The emergency in-process counter for the async tier's failure mode:
 *  a shared store that answers with an ERROR (a redis outage rejects
 *  every command) must degrade the limiter, not the request — without
 *  this fallback the middleware itself rejects and every /api request
 *  turns into a 500 for as long as the shared tier is down. */
const emergencyMemoryStore = new MemoryRateLimitStore();
let warnedSharedStoreFailure = false;

/** Stamp the effective store onto a response so operators can see
 *  the honest limiter state (memory | redis | memory-fallback). */
function withRateLimitStoreHeader(response: NextResponse): NextResponse {
    try {
        response.headers.set("X-Praxam-Rate-Limit-Store", activeSelection.effectiveKind);
    } catch {
        /* immutable response — the header is best-effort disclosure */
    }
    return response;
}

function clientKey(request: NextRequest): string {
    // SPOOF-RESISTANT KEY — a rotating fake X-Forwarded-For minted a fresh
    // rate-limit bucket per request (60/min became unbounded, and the
    // buckets Map itself could be flooded). The socket's address is the
    // only trusted value; forwarded values are accepted (they carry the
    // real client behind a fixed reverse proxy) but the fallback is a
    // constant, not an attacker-chosen string.
    const forwarded = request.headers.get("x-forwarded-for") ?? request.headers.get("x-real-ip") ?? "";
    const first = forwarded.split(",")[0].trim();
    if (first) return first.slice(0, 64);
    return "local";
}

/** Constant-time-ish string compare (no short-circuit on mismatch). */
function tokensMatch(a: string, b: string): boolean {
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return diff === 0;
}

/**
 * Whether a raw Host header value carries an explicit ":port" suffix.
 *
 * IPv6 literals arrive bracketed ("[::1]:3333") — their colons belong
 * to the address itself, so the port, when present, only ever follows
 * the closing bracket.
 */
function hostCarriesPort(host: string): boolean {
    // Bracketed (IPv6) hosts keep their port strictly after "]".
    if (host.startsWith("[")) {
        const close = host.indexOf("]");
        return close !== -1 && host.charAt(close + 1) === ":";
    }
    // Every other host is "hostname" or "hostname:port" — one colon max.
    return host.includes(":");
}

/**
 * Whether an Origin header's host:port is the request's own host.
 *
 * The WHATWG URL parser lowercases the host and drops default ports
 * ("http://example.com:80" serializes host as "example.com"), so:
 *   1. a direct case-insensitive host comparison covers every
 *      explicit-port case (Origin "http://127.0.0.1:3333" vs Host
 *      "127.0.0.1:3333") and every both-sides-default case (Origin
 *      "https://example.com" vs Host "example.com");
 *   2. when the Origin port is the scheme default and the Host header
 *      carries no port at all, the bare hostnames must match.
 */
function originMatchesHost(originHeader: string, hostHeader: string): boolean {
    // Parse the Origin through the WHATWG URL parser; an unparseable
    // value can never be proven same-origin, so treat it as foreign.
    let originUrl: URL;
    try {
        originUrl = new URL(originHeader);
    } catch {
        return false;
    }

    // Normalize both sides case-insensitively (hostnames are
    // case-insensitive; ports are digits and unaffected).
    const originHost = originUrl.host.toLowerCase();
    const host = hostHeader.trim().toLowerCase();

    // Fast path: identical host(:port) strings.
    if (originHost === host) {
        return true;
    }

    // Default-port Origin against a portless Host header: fall back to
    // comparing the bare hostnames ("https://example.com" +
    // "example.com") only when the Host header carries no port.
    if (originUrl.port === "" && !hostCarriesPort(host)) {
        return originUrl.hostname.toLowerCase() === host;
    }

    // Any other combination — an explicit non-matching port, or a
    // ported Host against a default-port Origin — is a different origin.
    return false;
}

/**
 * The cross-site (CSRF / drive-by) browser-initiation guard.
 *
 * THE THREAT: with no APP_ACCESS_TOKEN configured (the localhost
 * default), any webpage open in any browser on this machine can
 * silently drive the powerful /api routes — e.g.
 *   fetch("http://localhost:3333/api/term", {method: "POST",
 *         mode: "no-cors", body: '{"action":"exec","cmd":"rm -rf ~"}'})
 * — because a no-cors request with a text/plain body sails past CORS
 * and request.json() still parses it. Binding to loopback does not
 * help: the hostile page runs on the SAME machine, which is precisely
 * the scenario CSRF defenses exist for. Origin and Sec-Fetch-Site are
 * set by the browser (never script-settable), which makes them the
 * one reliable tell between "the Praxam UI asked for this" and "some
 * other website asked for this".
 *
 * WHY "NO HEADERS = PASS": curl, the server itself, cron jobs and
 * Electron's main-process fetches send NEITHER Origin NOR
 * Sec-Fetch-Site. Denying those would break every non-browser client
 * while adding zero security — only browsers can be drive-by victims,
 * and browsers always send Sec-Fetch-Site.
 *
 * Returns the 403 response to send, or null when the request may pass.
 */
function crossSiteBlocked(request: NextRequest): NextResponse | null {
    // Sec-Fetch-Site: "same-origin" (the Praxam UI itself), "same-site"
    // (a trusted sibling tool on another port of this host, e.g. the
    // Caddy companion on :81) and "none" (the user typed or bookmarked
    // the URL) are all legitimate; any other value names the website
    // that initiated the request, and it is not this one.
    const secFetchSite = request.headers.get("sec-fetch-site");
    const site = secFetchSite?.trim().toLowerCase();
    if (site !== undefined && site !== "same-origin" && site !== "same-site" && site !== "none") {
        return NextResponse.json(
            {
                error:
                    "Blocked a cross-site browser request (Sec-Fetch-Site). Open Praxam directly instead of driving it from another website.",
                crossSite: true,
            },
            {status: 403}
        );
    }

    // Origin: browsers attach it to cross-site and CORS-mode requests.
    // The literal "null" (sandboxed iframes, privacy-preserving
    // contexts) names no foreign site to compare, so it passes; every
    // real drive-by needs the attacker's own host here, which then
    // fails the host comparison below.
    const origin = request.headers.get("origin")?.trim();
    if (origin !== undefined && origin !== "null" && !originMatchesHost(origin, request.headers.get("host") ?? "")) {
        return NextResponse.json(
            {
                error:
                    "Blocked a cross-site browser request (Origin). Open Praxam directly instead of driving it from another website.",
                crossSite: true,
            },
            {status: 403}
        );
    }

    // No browser-initiation signals at all, or all of them local.
    return null;
}

/** The class + client key a request maps to (shared by both paths). */
function rateLimitKey(request: NextRequest, pathname: string): {key: string; limit: number} | null {
    const cls = RATE_CLASSES.find((c) => c.test(pathname))!;
    const limit = Number(process.env[cls.env] ?? cls.default);
    if (!Number.isFinite(limit) || limit <= 0) return null; // disabled
    // The class key (e.g. "exec:203.0.113.9") namespaces the shared
    // store — the same client gets independent budgets per class.
    return {key: `${cls.name}:${clientKey(request)}`, limit};
}

/** The 429 response for a refused hit (shared by both paths). */
function rateLimitResponse(result: {retryAfterMs: number}, limit: number, clsName: string): NextResponse {
    const retryAfterSec = Math.max(1, Math.ceil(result.retryAfterMs / 1000));
    return NextResponse.json(
        {
            error: `Rate limit exceeded (${clsName}: ${limit}/min). Retry in ${retryAfterSec}s.`,
            rateLimited: true,
        },
        {
            status: 429,
            headers: {
                "Retry-After": String(retryAfterSec),
                // The store that refused the hit — "memory-fallback"
                // tells the operator the shared tier is NOT live.
                "X-Praxam-Rate-Limit-Store": activeSelection.effectiveKind,
            },
        }
    );
}

/** The SYNCHRONOUS sliding-window decision — the memory tier's fast
 *  path (the default configuration; the guard's callers and unit
 *  tests invoke it without awaiting). Returns the 429 to send, null
 *  when the request may pass, or "defer" when the active store is
 *  the async-only redis tier. */
function rateLimitSync(request: NextRequest, pathname: string): NextResponse | null | "defer" {
    const mapped = rateLimitKey(request, pathname);
    if (!mapped) return null;
    const selection = activeSelection;
    if (!isSyncRateLimitStore(selection.store)) return "defer";
    const cls = RATE_CLASSES.find((c) => c.test(pathname))!;
    const result = selection.store.hitNow(mapped.key, 60_000, mapped.limit);
    if (!result.allowed) {
        return rateLimitResponse(result, mapped.limit, cls.name);
    }
    return null;
}

/** The ASYNC sliding-window decision — the redis tier (the shared
 *  store). The middleware awaits this branch only when the active
 *  store cannot decide synchronously. A store that ERRORS (an
 *  outage) is counted by the in-process emergency counter instead of
 *  failing the request — the one-time warning keeps the degradation
 *  visible to the operator. */
async function rateLimitAsync(request: NextRequest, pathname: string): Promise<NextResponse | null> {
    const mapped = rateLimitKey(request, pathname);
    if (!mapped) return null;
    const cls = RATE_CLASSES.find((c) => c.test(pathname))!;
    let result: RateLimitCount;
    try {
        result = await activeSelection.store.hit(mapped.key, 60_000, mapped.limit);
    } catch {
        result = emergencyMemoryStore.hitNow(mapped.key, 60_000, mapped.limit);
        if (!warnedSharedStoreFailure) {
            warnedSharedStoreFailure = true;
            console.warn("[rate-limit] the shared store errored — counting this and subsequent requests in-process until it recovers.");
        }
    }
    if (!result.allowed) {
        return rateLimitResponse(result, mapped.limit, cls.name);
    }
    return null;
}

/**
 * The proxy itself — CONSISTENTLY ASYNC (Next.js proxy/middleware
 * supports a Promise-returning entry): the memory fast path resolves
 * on the microtask queue and the redis tier's await costs nothing on
 * the sync path, while every caller (Next's runtime, the unit tests)
 * can treat the result as one uniform Promise<NextResponse>.
 */
export async function proxy(request: NextRequest): Promise<NextResponse> {
    const {pathname} = request.nextUrl;

    if (!pathname.startsWith("/api/")) return NextResponse.next();
    if (EXEMPT_PATHS.has(pathname)) return NextResponse.next();

    // ── Auth ──────────────────────────────────────────────────────────
    const required = process.env.APP_ACCESS_TOKEN?.trim();
    // PUBLIC-LINK EXEMPTION: the whole /api/collab subtree — the relay
    // itself (which authenticates with the room's own door password, a
    // per-room sha256 verifier the route re-checks on every GET and
    // POST) plus its helper probes (/api/collab/reachability,
    // /api/collab/public-ip, used to diagnose a guest's "no access"
    // report BEFORE it happens) — must never sit behind the token wall,
    // or every guest of a public collaboration link hits a 401 they
    // cannot pass without the host's server-wide token. Everything else
    // keeps the wall.
    if (required && !pathname.startsWith("/api/collab")) {
        const header = request.headers.get("authorization") ?? "";
        const presented = header.startsWith("Bearer ") ? header.slice(7).trim() : "";
        let authenticated = presented !== "" && tokensMatch(presented, required);
        // SSE STREAM TICKET (residual): EventSource cannot send
        // headers, so the two stream GETs accept a single-use ticket
        // minted by POST /api/stream-ticket (which DID carry the
        // header). consumeStreamTicket deletes it on sight — a replay
        // or an expired ticket falls through to the 401 below. GET
        // only, these two paths only: a ticket anywhere else is just
        // an ignored query param.
        if (
            !authenticated &&
            request.method === "GET" &&
            STREAM_TICKET_PATHS.has(pathname)
        ) {
            authenticated = consumeStreamTicket(
                request.nextUrl.searchParams.get("ticket") ?? "",
                Date.now()
            );
        }
        if (!authenticated) {
            return NextResponse.json(
                {
                    error:
                        "Praxam API requires an access token. Set the Authorization: Bearer header (the UI will prompt you once).",
                    tokenRequired: true,
                },
                {status: 401, headers: {"WWW-Authenticate": "Bearer"}}
            );
        }
    }

    // ── Cross-site (CSRF) guard ───────────────────────────────────────
    // Active ONLY when no token is configured: a request that presented
    // the correct Bearer token already proved deliberate intent (a
    // drive-by page cannot know the secret), so re-checking its origin
    // would add nothing. The /api/collab subtree is exempt exactly like
    // the token exemption above — its reachability / public-ip probes
    // are cross-site by design — and /api/health already returned via
    // EXEMPT_PATHS at the top.
    if (!required && !pathname.startsWith("/api/collab")) {
        const blocked = crossSiteBlocked(request);
        // Return BEFORE the rate limiter: hostile requests must not eat
        // into a legitimate client's quota.
        if (blocked) return blocked;
    }

    // ── Rate limit ────────────────────────────────────────────────────
    const limited = rateLimitSync(request, pathname);
    if (limited === "defer") {
        // The async-only redis tier — the awaited branch.
        const asyncDecision = await rateLimitAsync(request, pathname);
        return asyncDecision ?? withRateLimitStoreHeader(NextResponse.next());
    }
    if (limited) return limited;

    // The passing response carries the honest limiter-state header
    // (memory | redis | memory-fallback) — the degraded-mode disclosure.
    return withRateLimitStoreHeader(NextResponse.next());
}

export const config = {
    matcher: ["/api/:path*"],
};
