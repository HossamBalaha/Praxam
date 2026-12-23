/**
 * api-guard-collab-exempt.test.ts — unit tests for the PUBLIC-LINK
 * fix (src/proxy.ts): when APP_ACCESS_TOKEN is set, every /api
 * route demands the Bearer token EXCEPT the live-collaboration relay
 * `/api/collab`, which carries its own per-room door password (the
 * sha256 verifier the route re-checks on every request). That
 * exemption is what lets a guest holding a public collaboration link
 * connect through a token-protected server instead of hitting the
 * 401 "no access" wall.
 *
 * The rate limiter still applies to the relay (and its counters are
 * per client IP + class, so the test disables the exec/other limits
 * via env to keep runs deterministic).
 */
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {NextRequest} from "next/server";
import {proxy} from "@/proxy";

/** Build a guard request the way Next.js delivers one to the proxy. */
function makeRequest(path: string, init?: { method?: string; headers?: Record<string, string> }): NextRequest {
    return new NextRequest(`http://localhost:3333${path}`, {
        method: init?.method ?? "GET",
        headers: init?.headers,
    });
}

describe("the API token guard", () => {
    const ORIGINAL_TOKEN = process.env.APP_ACCESS_TOKEN;
    const ORIGINAL_OTHER = process.env.APP_RATE_LIMIT_OTHER;

    beforeEach(() => {
        // The token wall ON, the "other" rate class OFF (determinism).
        process.env.APP_ACCESS_TOKEN = "unit-test-secret";
        process.env.APP_RATE_LIMIT_OTHER = "0";
    });

    afterEach(() => {
        // Restore the caller's environment (never leak between files).
        if (ORIGINAL_TOKEN === undefined) delete process.env.APP_ACCESS_TOKEN;
        else process.env.APP_ACCESS_TOKEN = ORIGINAL_TOKEN;
        if (ORIGINAL_OTHER === undefined) delete process.env.APP_RATE_LIMIT_OTHER;
        else process.env.APP_RATE_LIMIT_OTHER = ORIGINAL_OTHER;
    });

    it("an ordinary /api route without the token is rejected (401 tokenRequired)", async () => {
        const res = await proxy(makeRequest("/api/folders"));
        expect(res.status).toBe(401);
        const body = await res.json();
        expect(body.tokenRequired).toBe(true);
    });

    it("an ordinary /api route WITH the correct token passes", async () => {
        const res = await proxy(
            makeRequest("/api/folders", {headers: {authorization: "Bearer unit-test-secret"}})
        );
        expect(res.status).toBe(200);
    });

    it("the collab relay is EXEMPT: the SSE GET passes without any token", async () => {
        // The public-link guest holds the room password, never the
        // server token — the relay must let the stream through.
        const res = await proxy(
            makeRequest("/api/collab?room=swift-falcon-42&uid=u1&name=Guest&color=%2310b981&pw=door")
        );
        expect(res.status).toBe(200);
    });

    it("the collab relay POST is exempt too (the relay control channel)", async () => {
        const res = await proxy(makeRequest("/api/collab", {method: "POST"}));
        expect(res.status).toBe(200);
    });

    it("the health probe stays exempt regardless of the token", async () => {
        const res = await proxy(makeRequest("/api/health"));
        expect(res.status).toBe(200);
    });

    it("with the token UNSET (localhost default) everything passes", async () => {
        delete process.env.APP_ACCESS_TOKEN;
        const res = await proxy(makeRequest("/api/folders"));
        expect(res.status).toBe(200);
    });
});
