/**
 * stream-tickets.test.ts — unit tests for the single-use SSE stream
 * ticket channel (residual): src/lib/stream-tickets.ts (the pure
 * store), POST /api/stream-ticket (the mint route) and the proxy's
 * acceptance of a ticket on the two SSE stream GETs ONLY.
 *
 * The pure-store tests inject a fresh store + explicit now() so no
 * timers or shared state are involved; the proxy tests exercise the
 * real default (globalThis-anchored) store the same way production
 * does — the route mints, the proxy consumes.
 *
 * Rate-limit env is zeroed (the pattern the api-guard tests use) so
 * only auth decides each request's fate.
 */
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {NextRequest} from "next/server";
import {proxy} from "@/proxy";
import {POST as postStreamTicket} from "@/app/api/stream-ticket/route";
import {
    consumeStreamTicket,
    createStreamTicketStore,
    mintStreamTicket,
    pruneStreamTickets,
    recordStreamTicket,
    resetStreamTicketsForTests,
    sharedStreamTicketStore,
    STREAM_TICKET_MAX,
    STREAM_TICKET_TTL_MS,
} from "@/lib/stream-tickets";

/** Build a guard request the way Next.js delivers one to the proxy. */
function makeRequest(
    path: string,
    init?: {method?: string; headers?: Record<string, string>}
): NextRequest {
    return new NextRequest(`http://localhost:3333${path}`, {
        method: init?.method ?? "GET",
        headers: init?.headers,
    });
}

describe("the pure stream-ticket store", () => {
    it("a recorded ticket validates + consumes exactly once (single-use)", () => {
        const store = createStreamTicketStore();
        recordStreamTicket("ticket-1", 1_000, store);
        expect(consumeStreamTicket("ticket-1", 1_500, store)).toBe(true);
        // Replay: consumed on first use — the second attempt is a miss.
        expect(consumeStreamTicket("ticket-1", 1_500, store)).toBe(false);
    });

    it("a ticket expires after STREAM_TICKET_TTL_MS", () => {
        const store = createStreamTicketStore();
        recordStreamTicket("ticket-2", 1_000, store);
        expect(consumeStreamTicket("ticket-2", 1_000 + STREAM_TICKET_TTL_MS, store)).toBe(false);
        expect(store.has("ticket-2")).toBe(false); // consumed (deleted) even though expired
    });

    it("an unknown or empty ticket is a plain miss (never throws)", () => {
        const store = createStreamTicketStore();
        expect(consumeStreamTicket("nope", 1_000, store)).toBe(false);
        expect(consumeStreamTicket("", 1_000, store)).toBe(false);
    });

    it("prune drops exactly the expired entries and reports the count", () => {
        const store = createStreamTicketStore();
        recordStreamTicket("live", 10_000, store);
        recordStreamTicket("dead-a", 1_000, store, 100); // expired at 1_100
        recordStreamTicket("dead-b", 1_000, store, 100);
        expect(pruneStreamTickets(store, 5_000)).toBe(2);
        expect(store.has("live")).toBe(true);
        expect(store.has("dead-a")).toBe(false);
        expect(store.has("dead-b")).toBe(false);
    });

    it("the store is capped: expired entries prune first, then the oldest drop", () => {
        const store = createStreamTicketStore();
        for (let i = 0; i < STREAM_TICKET_MAX + 10; i++) {
            recordStreamTicket(`t-${i}`, i, store, 10_000);
        }
        expect(store.size).toBeLessThanOrEqual(STREAM_TICKET_MAX);
        // Insertion order = age; the first tickets were dropped.
        expect(store.has("t-0")).toBe(false);
        expect(store.has(`t-${STREAM_TICKET_MAX + 9}`)).toBe(true);
    });

    it("mintStreamTicket returns a fresh 48-hex ticket that consumes once", () => {
        const store = createStreamTicketStore();
        const a = mintStreamTicket(1_000, store);
        const b = mintStreamTicket(1_000, store);
        expect(a).toMatch(/^[0-9a-f]{48}$/); // 24 random bytes, hex
        expect(a).not.toBe(b);
        expect(consumeStreamTicket(a, 1_500, store)).toBe(true);
        expect(consumeStreamTicket(a, 1_500, store)).toBe(false);
    });

    it("the default store is the shared globalThis-anchored instance", () => {
        expect(sharedStreamTicketStore()).toBe(sharedStreamTicketStore());
        const ticket = "shared-check";
        recordStreamTicket(ticket, Date.now());
        expect(sharedStreamTicketStore().has(ticket)).toBe(true);
        consumeStreamTicket(ticket, Date.now());
        expect(sharedStreamTicketStore().has(ticket)).toBe(false);
    });
});

describe("the proxy's ticket channel (token mode ON)", () => {
    const ORIGINAL_TOKEN = process.env.APP_ACCESS_TOKEN;
    const ORIGINAL_EXEC = process.env.APP_RATE_LIMIT_EXEC;
    const ORIGINAL_OTHER = process.env.APP_RATE_LIMIT_OTHER;

    beforeEach(() => {
        process.env.APP_ACCESS_TOKEN = "unit-test-secret";
        process.env.APP_RATE_LIMIT_EXEC = "0";
        process.env.APP_RATE_LIMIT_OTHER = "0";
        resetStreamTicketsForTests();
    });

    afterEach(() => {
        if (ORIGINAL_TOKEN === undefined) delete process.env.APP_ACCESS_TOKEN;
        else process.env.APP_ACCESS_TOKEN = ORIGINAL_TOKEN;
        if (ORIGINAL_EXEC === undefined) delete process.env.APP_RATE_LIMIT_EXEC;
        else process.env.APP_RATE_LIMIT_EXEC = ORIGINAL_EXEC;
        if (ORIGINAL_OTHER === undefined) delete process.env.APP_RATE_LIMIT_OTHER;
        else process.env.APP_RATE_LIMIT_OTHER = ORIGINAL_OTHER;
        resetStreamTicketsForTests();
    });

    it("the mint route returns a ticket the proxy accepts on the term stream GET", async () => {
        const res = await postStreamTicket();
        expect(res.status).toBe(200);
        const data = (await res.json()) as {ok?: boolean; ticket?: string};
        expect(data.ok).toBe(true);
        expect(data.ticket).toMatch(/^[0-9a-f]{48}$/);
        // The EventSource reality: GET, no Authorization header, ticket in
        // the query string.
        const stream = await proxy(makeRequest(`/api/term/stream?id=s1&ticket=${data.ticket}`));
        expect(stream.status).toBe(200);
    });

    it("a minted ticket is single-use at the proxy: the replay 401s", async () => {
        const data = (await (await postStreamTicket()).json()) as {ticket: string};
        const first = await proxy(makeRequest(`/api/preview-stream?folder=f&ticket=${data.ticket}`));
        expect(first.status).toBe(200);
        const replay = await proxy(makeRequest(`/api/preview-stream?folder=f&ticket=${data.ticket}`));
        expect(replay.status).toBe(401);
        const body = await replay.json();
        expect(body.tokenRequired).toBe(true);
    });

    it("an unknown or empty ticket on a stream GET is a plain 401", async () => {
        expect((await proxy(makeRequest("/api/term/stream?id=s1&ticket=deadbeef"))).status).toBe(401);
        expect((await proxy(makeRequest("/api/term/stream?id=s1"))).status).toBe(401);
        expect((await proxy(makeRequest("/api/preview-stream?folder=f&ticket="))).status).toBe(401);
    });

    it("an expired ticket is rejected (60 s window)", async () => {
        // Mint into the shared store with a stale clock: recorded "now"
        // is already STREAM_TICKET_TTL_MS in the past.
        const ticket = mintStreamTicket(Date.now() - STREAM_TICKET_TTL_MS - 1);
        expect((await proxy(makeRequest(`/api/term/stream?id=s1&ticket=${ticket}`))).status).toBe(401);
    });

    it("a ticket is NOT an alternative auth on any other path", async () => {
        const ticket = mintStreamTicket();
        expect((await proxy(makeRequest(`/api/folders?ticket=${ticket}`))).status).toBe(401);
        expect((await proxy(makeRequest(`/api/run?ticket=${ticket}`))).status).toBe(401);
    });

    it("a ticket is NOT an alternative auth on a non-GET stream request", async () => {
        const ticket = mintStreamTicket();
        // POST /api/term/stream with the ticket must still 401 — the
        // channel is GET-only (EventSource shape).
        const res = await proxy(makeRequest(`/api/term/stream?id=s1&ticket=${ticket}`, {method: "POST"}));
        expect(res.status).toBe(401);
        // The POST did NOT consume the ticket (a GET right after works).
        expect((await proxy(makeRequest(`/api/term/stream?id=s1&ticket=${ticket}`))).status).toBe(200);
    });

    it("the correct Bearer header still passes the stream GETs (no ticket needed)", async () => {
        const res = await proxy(
            makeRequest("/api/term/stream?id=s1", {headers: {authorization: "Bearer unit-test-secret"}})
        );
        expect(res.status).toBe(200);
    });

    it("with the token UNSET (localhost default) the stream GET passes as before", async () => {
        delete process.env.APP_ACCESS_TOKEN;
        expect((await proxy(makeRequest("/api/term/stream?id=s1"))).status).toBe(200);
        expect((await proxy(makeRequest("/api/preview-stream?folder=f"))).status).toBe(200);
    });
});
