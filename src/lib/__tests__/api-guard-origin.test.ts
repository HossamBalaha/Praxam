/**
 * api-guard-origin.test.ts — unit tests for the cross-site (CSRF)
 * browser-initiation guard in src/proxy.ts (audit H2).
 *
 * THE HOLE THIS PINS SHUT: with APP_ACCESS_TOKEN unset (the
 * localhost default), any webpage open in any local browser could
 * drive-by the powerful /api routes — a no-cors fetch with a
 * text/plain body sails past CORS and request.json() still parses it.
 * The guard 403s requests whose browser-set Origin / Sec-Fetch-Site
 * headers name a foreign site, while NEVER blocking header-less
 * non-browser clients (curl, the server itself, Electron's main
 * process), and staying exempt for /api/collab (cross-site probes by
 * design) and /api/health (EXEMPT_PATHS).
 *
 * Rate-limit env is zeroed for determinism; the rate-limit test gives
 * its requests a private x-forwarded-for so its bucket stays isolated.
 */
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {NextRequest} from "next/server";
import {proxy} from "@/proxy";

/** Build a guard request the way Next.js delivers one to the proxy. */
function makeRequest(
    path: string,
    init?: {method?: string; headers?: Record<string, string>; body?: string}
): NextRequest {
    return new NextRequest(`http://localhost:3333${path}`, {
        method: init?.method ?? "GET",
        headers: init?.headers,
        body: init?.body,
    });
}

describe("the cross-site (CSRF) origin guard", () => {
    const ORIGINAL_TOKEN = process.env.APP_ACCESS_TOKEN;
    const ORIGINAL_EXEC = process.env.APP_RATE_LIMIT_EXEC;
    const ORIGINAL_OTHER = process.env.APP_RATE_LIMIT_OTHER;

    beforeEach(() => {
        // The guard's ACTIVE state: no token configured, and the rate
        // classes off so only the guard decides each request's fate.
        delete process.env.APP_ACCESS_TOKEN;
        process.env.APP_RATE_LIMIT_EXEC = "0";
        process.env.APP_RATE_LIMIT_OTHER = "0";
    });

    afterEach(() => {
        // Restore the caller's environment (never leak between files).
        if (ORIGINAL_TOKEN === undefined) delete process.env.APP_ACCESS_TOKEN;
        else process.env.APP_ACCESS_TOKEN = ORIGINAL_TOKEN;
        if (ORIGINAL_EXEC === undefined) delete process.env.APP_RATE_LIMIT_EXEC;
        else process.env.APP_RATE_LIMIT_EXEC = ORIGINAL_EXEC;
        if (ORIGINAL_OTHER === undefined) delete process.env.APP_RATE_LIMIT_OTHER;
        else process.env.APP_RATE_LIMIT_OTHER = ORIGINAL_OTHER;
    });

    it("the drive-by from the audit: a no-cors POST /api/term from an evil page is 403 crossSite", async () => {
        // Exactly the verified hole: a text/plain body sails past CORS
        // yet still parses as JSON in the route. The browser-set
        // Origin/Sec-Fetch-Site headers are what let the guard tell
        // the hostile page apart from the real UI.
        const res = await proxy(
            makeRequest("/api/term", {
                method: "POST",
                headers: {
                    origin: "https://evil.example",
                    "sec-fetch-site": "cross-site",
                    "content-type": "text/plain",
                },
                body: '{"action":"exec","cmd":"rm -rf ~"}',
            })
        );
        expect(res.status).toBe(403);
        const body = await res.json();
        expect(body.crossSite).toBe(true);
        expect(typeof body.error).toBe("string");
    });

    it("POST /api/term with a foreign Origin alone is denied (403 crossSite)", async () => {
        // Some browsers/extensions omit Sec-Fetch-Site; the Origin
        // mismatch alone must still block the drive-by.
        const res = await proxy(
            makeRequest("/api/term", {
                method: "POST",
                headers: {origin: "https://evil.example"},
            })
        );
        expect(res.status).toBe(403);
        const body = await res.json();
        expect(body.crossSite).toBe(true);
        expect(typeof body.error).toBe("string");
    });

    it("POST /api/term with Sec-Fetch-Site cross-site alone is denied (403 crossSite)", async () => {
        // Subresource / no-cors loads carry Sec-Fetch-Site but no
        // Origin; a foreign site value alone must still block.
        const res = await proxy(
            makeRequest("/api/term", {
                method: "POST",
                headers: {"sec-fetch-site": "cross-site"},
            })
        );
        expect(res.status).toBe(403);
        const body = await res.json();
        expect(body.crossSite).toBe(true);
        expect(typeof body.error).toBe("string");
    });

    it("POST /api/term with NO origin/sec-fetch headers passes (non-browser clients)", async () => {
        // curl, the server itself and Electron's main-process fetches
        // send NEITHER header — the guard must never deny them.
        const res = await proxy(makeRequest("/api/term", {method: "POST"}));
        expect(res.status).toBe(200);
    });

    it("GET /api/collab with an evil Origin still passes (exempt subtree)", async () => {
        // The collab reachability / public-ip probes are cross-site by
        // design — the subtree stays exempt exactly like the token
        // exemption.
        const res = await proxy(
            makeRequest("/api/collab?x=1", {headers: {origin: "https://evil.example"}})
        );
        expect(res.status).toBe(200);
    });

    it("GET /api/health with cross-site browser headers still passes (EXEMPT_PATHS)", async () => {
        // The liveness probe stays reachable for uptime monitors.
        const res = await proxy(
            makeRequest("/api/health", {
                headers: {origin: "https://evil.example", "sec-fetch-site": "cross-site"},
            })
        );
        expect(res.status).toBe(200);
    });

    it("Sec-Fetch-Site none passes (the user typed or bookmarked the URL)", async () => {
        const res = await proxy(
            makeRequest("/api/term", {method: "POST", headers: {"sec-fetch-site": "none"}})
        );
        expect(res.status).toBe(200);
    });

    it("Sec-Fetch-Site same-site passes (a sibling local tool, e.g. the Caddy companion on :81)", async () => {
        const res = await proxy(
            makeRequest("/api/term", {method: "POST", headers: {"sec-fetch-site": "same-site"}})
        );
        expect(res.status).toBe(200);
    });

    it("Sec-Fetch-Site same-origin passes (the Praxam UI itself)", async () => {
        const res = await proxy(
            makeRequest("/api/term", {method: "POST", headers: {"sec-fetch-site": "same-origin"}})
        );
        expect(res.status).toBe(200);
    });

    it("an Origin matching the Host header passes (http://127.0.0.1:3333)", async () => {
        // The UI served on 127.0.0.1 sends exactly this pair.
        const res = await proxy(
            makeRequest("/api/term", {
                method: "POST",
                headers: {origin: "http://127.0.0.1:3333", host: "127.0.0.1:3333"},
            })
        );
        expect(res.status).toBe(200);
    });

    it("an Origin matching localhost:3333 with the default host passes (the UI's own fetches)", async () => {
        const res = await proxy(
            makeRequest("/api/term", {
                method: "POST",
                headers: {origin: "http://localhost:3333", host: "localhost:3333"},
            })
        );
        expect(res.status).toBe(200);
    });

    it("the Origin/Host comparison is case-insensitive", async () => {
        // Hostnames are case-insensitive; browsers/URLs normalize
        // differently on each side of the comparison.
        const res = await proxy(
            makeRequest("/api/term", {
                method: "POST",
                headers: {origin: "http://LOCALHOST:3333", host: "localhost:3333"},
            })
        );
        expect(res.status).toBe(200);
    });

    it("a default-port Origin against a portless Host passes", async () => {
        // The WHATWG URL parser drops default ports, so Origin
        // "https://praxam.example" must match Host "praxam.example".
        const res = await proxy(
            makeRequest("/api/term", {
                method: "POST",
                headers: {origin: "https://praxam.example", host: "praxam.example"},
            })
        );
        expect(res.status).toBe(200);
    });

    it("Origin \"null\" passes (a sandboxed iframe names no foreign site)", async () => {
        const res = await proxy(makeRequest("/api/term", {method: "POST", headers: {origin: "null"}}));
        expect(res.status).toBe(200);
    });

    it("an Origin naming a different port of the same host is denied (localhost:81 ≠ localhost:3333)", async () => {
        // A CORS-mode cross-port fetch is a different origin — the
        // guard only clears header-less sibling traffic (same-site).
        const res = await proxy(
            makeRequest("/api/term", {
                method: "POST",
                headers: {origin: "http://localhost:81", host: "localhost:3333"},
            })
        );
        expect(res.status).toBe(403);
        const body = await res.json();
        expect(body.crossSite).toBe(true);
    });

    it("a malformed Origin is denied (it cannot be proven same-origin)", async () => {
        const res = await proxy(
            makeRequest("/api/term", {
                method: "POST",
                headers: {origin: "not a url", host: "localhost:3333"},
            })
        );
        expect(res.status).toBe(403);
        const body = await res.json();
        expect(body.crossSite).toBe(true);
    });

    it("with a token configured, a valid bearer + evil Origin passes (the token proves intent)", async () => {
        // A drive-by page cannot know the secret, so a presented valid
        // token already proves deliberate intent and skips the guard.
        process.env.APP_ACCESS_TOKEN = "unit-test-secret";
        const res = await proxy(
            makeRequest("/api/term", {
                method: "POST",
                headers: {
                    authorization: "Bearer unit-test-secret",
                    origin: "https://evil.example",
                    "sec-fetch-site": "cross-site",
                },
            })
        );
        expect(res.status).toBe(200);
    });

    it("with a token configured, a missing bearer still gets 401 (the token wall runs first)", async () => {
        // Order pin: the auth block precedes the CSRF guard.
        process.env.APP_ACCESS_TOKEN = "unit-test-secret";
        const res = await proxy(
            makeRequest("/api/term", {
                method: "POST",
                headers: {origin: "https://evil.example"},
            })
        );
        expect(res.status).toBe(401);
        const body = await res.json();
        expect(body.tokenRequired).toBe(true);
    });

    it("a blocked request never counts against the rate limiter", async () => {
        // Give this test a private client IP so its bucket is
        // isolated from every other request in this file.
        process.env.APP_RATE_LIMIT_EXEC = "2";
        const headers = {"x-forwarded-for": "203.0.113.7"};
        // Five hostile drive-bys — all 403, and none of them may
        // consume the legitimate client's 2/min budget.
        for (let i = 0; i < 5; i++) {
            const res = await proxy(
                makeRequest("/api/term", {
                    method: "POST",
                    headers: {...headers, origin: "https://evil.example"},
                })
            );
            expect(res.status).toBe(403);
        }
        // A header-less client still fits inside the cap (had the
        // 403s counted, this would already be 429).
        const first = await proxy(makeRequest("/api/term", {method: "POST", headers}));
        expect(first.status).toBe(200);
        const second = await proxy(makeRequest("/api/term", {method: "POST", headers}));
        expect(second.status).toBe(200);
        // The limiter itself still works: the third hit crosses 2/min.
        const third = await proxy(makeRequest("/api/term", {method: "POST", headers}));
        expect(third.status).toBe(429);
    });
});
