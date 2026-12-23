/**
 * collab-frame-cache.test.ts — integration test for the relay's AT-REST
 * FRAME STORAGE (src/app/api/collab/route.ts):
 *
 *   1. a host creates a room and streams one VALIDATED frame op;
 *   2. a guest connecting LATER (the reconnect/refresh case) receives
 *      the stored frame immediately after their hello — no waiting for
 *      the host's next heartbeat;
 *   3. the stored frame is dropped once its TTL expires (a stale
 *      picture must not mislead a late joiner);
 *   4. the storage dies with the room (rooms are ephemeral).
 *
 * The relay is exercised through the REAL GET/POST handlers with
 * duck-typed requests (the debug-route smoke test's pattern), the SSE
 * streams are pumped from the returned Response bodies, and every
 * stream is cancelled at the end so the heartbeats' intervals die with
 * the test.
 */
import {afterEach, describe, expect, it, vi} from "vitest";
import {GET, POST} from "@/app/api/collab/route";

/** A duck-typed Request carrying just what the route reads (.url + headers). */
function fakeGet(url: string): Request {
    return {url, headers: new Headers()} as unknown as Request;
}

/** A duck-typed POST Request — the route only calls .json(). */
function fakePost(body: unknown): Request {
    return {url: "http://localhost/api/collab", headers: new Headers(), json: async () => body} as unknown as Request;
}

interface SseEvent {
    kind: string;
    [k: string]: unknown;
}

/** Pump an SSE Response into an event list until the predicate passes. */
async function pumpUntil(
    res: Response,
    want: (events: SseEvent[]) => boolean,
    timeoutMs = 1500
): Promise<SseEvent[]> {
    const events: SseEvent[] = [];
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const deadline = Date.now() + timeoutMs;
    try {
        while (Date.now() < deadline) {
            const r = await Promise.race([
                reader.read(),
                new Promise<{done: true}>((resolve) => setTimeout(() => resolve({done: true as const}), 200)),
            ]);
            if (r.done) break;
            buffer += decoder.decode(r.value, {stream: true});
            let sep: number;
            while ((sep = buffer.indexOf("\n\n")) >= 0) {
                const chunk = buffer.slice(0, sep);
                buffer = buffer.slice(sep + 2);
                const dataLine = chunk.split("\n").find((l) => l.startsWith("data: "));
                if (dataLine) {
                    try {
                        events.push(JSON.parse(dataLine.slice(6)));
                    } catch {
                        /* non-JSON event line — skip */
                    }
                }
            }
            if (want(events)) break;
        }
    } finally {
        void reader.cancel().catch(() => undefined);
    }
    return events;
}


/** Open a stream for one participant; the caller pumps and cancels it. */
function openStream(room: string, uid: string, guest: boolean): Promise<Response> {
    const url =
        `http://localhost/api/collab?room=${room}&uid=${uid}&name=${encodeURIComponent("N " + uid)}` +
        `&color=%2310b981&pw=${room}&rot=0${guest ? "&guest=1" : ""}`;
    return GET(fakeGet(url)) as unknown as Promise<Response>;
}

/** Open a stream AND capture its SERVER-ISSUED identity token (the
 *  hello frame's `token` field — every POST from this user must present
 *  it while the connection is live; see the route's anti-spoofing
 *  gate). The reader is RELEASED, never cancelled, so the connection
 *  stays live for the rest of the test and the response body remains
 *  cancelable by the existing cleanup lines. Any events that arrived in
 *  the same chunk after the hello are irrelevant — callers only use
 *  this for POSTing users, never for assertion streams. */
async function openStreamWithToken(room: string, uid: string, guest: boolean): Promise<{res: Response; token: string}> {
    const res = (await openStream(room, uid, guest)) as unknown as Response;
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let token = "";
    const deadline = Date.now() + 1500;
    while (Date.now() < deadline && !token) {
        const r = await Promise.race([
            reader.read(),
            new Promise<{done: true}>((resolve) => setTimeout(() => resolve({done: true as const}), 200)),
        ]);
        if (r.done) break;
        buffer += decoder.decode(r.value, {stream: true});
        let sep: number;
        while ((sep = buffer.indexOf("\n\n")) >= 0) {
            const chunk = buffer.slice(0, sep);
            buffer = buffer.slice(sep + 2);
            const dataLine = chunk.split("\n").find((l) => l.startsWith("data: "));
            if (!dataLine) continue;
            try {
                const event = JSON.parse(dataLine.slice(6)) as SseEvent;
                if (event.kind === "hello" && typeof event.token === "string") token = event.token;
            } catch {
                /* non-JSON event line — skip */
            }
        }
    }
    reader.releaseLock();
    return {res, token};
}

afterEach(() => {
    vi.useRealTimers();
});

describe("relay at-rest frame storage", () => {
    it("a late-joining guest receives the stored frame right after hello", async () => {
        const room = "atrest-a1b2c3d";
        // 1. The host opens the room (their stream creates it) — the
        //    token the hello carries authorizes the host's POSTs.
        const host = await openStreamWithToken(room, "host-1", false);
        const hostRes = host.res;
        // 2. The host POSTs one VALID frame op (presenting the token).
        const posted = await POST(fakePost({
            room,
            password: room,
            token: host.token,
            action: "op",
            user: {id: "host-1", name: "N host-1", color: "#10b981"},
            payload: {kind: "frame", data: "sealed-frame-payload", fmt: "svg", enc: "p", w: 800, h: 600, seq: 1, engine: "dom"},
        }) as never);
        expect(posted.status).toBe(200);
        // 3. A guest connects LATER — the hello must be followed by the
        //    STORED frame (the at-rest catch-up), before any new frame.
        const guestRes = (await openStream(room, "guest-1", true)) as unknown as Response;
        const events = await pumpUntil(guestRes, (ev) => ev.some((e) => e.kind === "op"));
        const hello = events.find((e) => e.kind === "hello");
        expect(hello).toBeDefined();
        const opIdx = events.findIndex((e) => e.kind === "op");
        const helloIdx = events.findIndex((e) => e.kind === "hello");
        expect(opIdx).toBeGreaterThan(-1);
        expect(opIdx).toBeGreaterThan(helloIdx);
        const op = events[opIdx];
        expect((op.payload as Record<string, unknown>).data).toBe("sealed-frame-payload");
        expect((op.payload as Record<string, unknown>).seq).toBe(1);
        // Cancel every stream so the heartbeat intervals die with the test.
        void (hostRes as unknown as Response).body!.cancel().catch(() => undefined);
        void (guestRes as unknown as Response).body!.cancel().catch(() => undefined);
    });

    it("an expired stored frame is not replayed", async () => {
        vi.useFakeTimers();
        vi.setSystemTime(new Date("2026-12-12T10:00:00Z"));
        const room = "atrest-e4f5g6h";
        const host = await openStreamWithToken(room, "host-2", false);
        await POST(fakePost({
            room,
            password: room,
            token: host.token,
            action: "op",
            user: {id: "host-2", name: "N host-2", color: "#10b981"},
            payload: {kind: "frame", data: "stale-frame", fmt: "svg", enc: "p", w: 800, h: 600, seq: 1, engine: "dom"},
        }) as never);
        // Eleven minutes later the cache has expired (TTL 10 min).
        vi.setSystemTime(new Date("2026-12-12T10:11:00Z"));
        const guestRes = (await openStream(room, "guest-2", true)) as unknown as Response;
        const events = await pumpUntil(guestRes, (ev) => ev.some((e) => e.kind === "hello"));
        expect(events.some((e) => e.kind === "op")).toBe(false);
        void host.res.body!.cancel().catch(() => undefined);
        void (guestRes as unknown as Response).body!.cancel().catch(() => undefined);
    });

    it("a newer frame replaces the stored one (last-state wins)", async () => {
        const room = "atrest-i7j8k9l";
        const host = await openStreamWithToken(room, "host-3", false);
        const hostRes = host.res;
        for (const seq of [1, 2]) {
            await POST(fakePost({
                room,
                password: room,
                token: host.token,
                action: "op",
                user: {id: "host-3", name: "N host-3", color: "#10b981"},
                payload: {kind: "frame", data: `frame-${seq}`, fmt: "svg", enc: "p", w: 800, h: 600, seq, engine: "dom"},
            }) as never);
        }
        const guestRes = (await openStream(room, "guest-3", true)) as unknown as Response;
        const events = await pumpUntil(guestRes, (ev) => ev.some((e) => e.kind === "op"));
        const ops = events.filter((e) => e.kind === "op");
        // Exactly ONE catch-up op arrives — the newest stored frame.
        expect(ops.length).toBe(1);
        expect((ops[0].payload as Record<string, unknown>).data).toBe("frame-2");
        void (hostRes as unknown as Response).body!.cancel().catch(() => undefined);
        void (guestRes as unknown as Response).body!.cancel().catch(() => undefined);
    });
});

describe("presence validation at the POST door (plus telemetry kinds)", () => {
    // The POSTing user's identity token rides every body (the relay's
    // anti-spoofing gate demands it once the room holds a live stream).
    const presence = (token: string, kind: string, payload: Record<string, unknown>) =>
        POST(fakePost({
            room: "presence-vld",
            password: "presence-vld",
            token,
            action: "presence",
            user: {id: "host-p", name: "N host-p", color: "#10b981"},
            payload: {kind, ...payload},
        }) as never);

    it("validates the live-POINTER branch (coordinates clamped + inside flag normalized).", async () => {
        // The room must exist for the POST to relay (create via a stream)
        // — and the hello's token authorizes host-p's POSTs.
        const host = await openStreamWithToken("presence-vld", "host-p", false);
        const hostRes = host.res;
        // A VALID pointer op relays fine.
        const ok = await presence(host.token, "pointer", {x: 100, y: 200, inside: true});
        expect(ok.status).toBe(200);
        // Out-of-range coordinates are refused at the door.
        const badX = await presence(host.token, "pointer", {x: 99_999, y: 10});
        expect(badX.status).toBe(400);
        const badY = await presence(host.token, "pointer", {x: 10, y: -5});
        expect(badY.status).toBe(400);
        const nonFinite = await presence(host.token, "pointer", {x: Number.NaN, y: 10});
        expect(nonFinite.status).toBe(400);
        void hostRes.body!.cancel().catch(() => undefined);
    });

    it("validates the ping/pong telemetry kinds (bounded timestamps only).", async () => {
        const host = await openStreamWithToken("presence-vld", "host-p", false);
        const hostRes = host.res;
        const ok = await presence(host.token, "ping", {t: Date.now()});
        expect(ok.status).toBe(200);
        const bad = await presence(host.token, "ping", {t: Number.NaN});
        expect(bad.status).toBe(400);
        const badPong = await presence(host.token, "pong", {t: -1});
        expect(badPong.status).toBe(400);
        void hostRes.body!.cancel().catch(() => undefined);
    });

    it("validates the scopereq kind (content|app only).", async () => {
        const host = await openStreamWithToken("presence-vld", "host-p", false);
        const hostRes = host.res;
        const ok = await presence(host.token, "scopereq", {scope: "app"});
        expect(ok.status).toBe(200);
        const bad = await presence(host.token, "scopereq", {scope: "everything"});
        expect(bad.status).toBe(400);
        void hostRes.body!.cancel().catch(() => undefined);
    });
});

/** Open an AUDIO SIDECAR stream (the guest popup's ?audio=1 connection —
 *  audio chunks + meta-only frame ops, never the frame payloads). */
function openSidecarStream(room: string, uid: string): Promise<Response> {
    const url =
        `http://localhost/api/collab?room=${room}&uid=${uid}&name=${encodeURIComponent("N " + uid)}` +
        `&color=%2310b981&pw=${room}&rot=0&guest=1&audio=1`;
    return GET(fakeGet(url)) as unknown as Promise<Response>;
}

describe("the screen-share audio op channel", () => {
    it("reaches the audio sidecars only, never the main connections, and never the at-rest cache", async () => {
        const room = "atrest-audio01";
        // The host's stream — its hello token authorizes the two POSTs below.
        const host = await openStreamWithToken(room, "host-a", false);
        const hostRes = host.res;
        const guestRes = (await openStream(room, "guest-a1", true)) as unknown as Response;
        const sidecarRes = (await openSidecarStream(room, "guest-a1")) as unknown as Response;

        // Start DRAINING the two live streams BEFORE the POSTs — the
        // relay's droppable-op policy skips payloads for a backed-up
        // pipe, and a stream nobody reads yet is maximally backed up
        // (audio ops are droppable BY DESIGN — the op contract).
        const sidecarPump = pumpUntil(sidecarRes, (ev) =>
            ev.some((e) => e.kind === "op" && (e.payload as Record<string, unknown>).Kind === "audio"));
        const guestPump = pumpUntil(guestRes, (ev) =>
            ev.some((e) => e.kind === "op" && (e.payload as Record<string, unknown>).kind === "frame"));

        // 1. The host streams one frame (stored in the at-rest cache)…
        const framePost = await POST(fakePost({
            room,
            password: room,
            token: host.token,
            action: "op",
            user: {id: "host-a", name: "N host-a", color: "#10b981"},
            payload: {kind: "frame", data: "sealed-frame", fmt: "jpeg", enc: "p", w: 800, h: 600, seq: 1, engine: "screen"},
        }) as never);
        expect(framePost.status).toBe(200);
        // 2. …then one audio chunk (the RemoteAudioChunk wire shape —
        //    the capitalized fields, exactly as the host posts them).
        const audioPost = await POST(fakePost({
            room,
            password: room,
            token: host.token,
            action: "op",
            user: {id: "host-a", name: "N host-a", color: "#10b981"},
            payload: {Kind: "audio", Mime: "audio/webm;codecs=opus", Seq: 1, Data: "sealed-chunk"},
        }) as never);
        expect(audioPost.status).toBe(200);

        // 3. The SIDECAR receives the audio chunk op; the frame op it
        //    saw carries META ONLY (no sealed payloads).
        const sidecarEvents = await sidecarPump;
        const sidecarOps = sidecarEvents.filter((e) => e.kind === "op").map((e) => e.payload as Record<string, unknown>);
        const audioOps = sidecarOps.filter((p) => p.Kind === "audio");
        expect(audioOps.length).toBe(1);
        expect(audioOps[0].Mime).toBe("audio/webm;codecs=opus");
        expect(audioOps[0].Seq).toBe(1);
        expect(audioOps[0].Data).toBe("sealed-chunk");
        // Every frame op on the sidecar is the meta-only mirror — the
        // sealed payload fields never ride it.
        const frameOps = sidecarOps.filter((p) => p.kind === "frame");
        expect(frameOps.length).toBe(1);
        expect(frameOps[0].data).toBeUndefined();
        expect(frameOps[0].cssData).toBeUndefined();
        expect(frameOps[0].engine).toBe("screen");

        // 4. The MAIN guest connection received the frame but NEVER the
        //    audio chunk (the main transports ignore unknown op kinds).
        const guestEvents = await guestPump;
        const guestOps = guestEvents.filter((e) => e.kind === "op").map((e) => e.payload as Record<string, unknown>);
        expect(guestOps.some((p) => p.kind === "frame")).toBe(true);
        expect(guestOps.some((p) => p.Kind === "audio")).toBe(false);

        // 5. NON-CACHED — a late joiner's catch-up op is the stored
        //    FRAME, never the audio chunk.
        const lateRes = (await openStream(room, "guest-a2", true)) as unknown as Response;
        const lateEvents = await pumpUntil(lateRes, (ev) => ev.some((e) => e.kind === "op"));
        const lateOps = lateEvents.filter((e) => e.kind === "op").map((e) => e.payload as Record<string, unknown>);
        expect(lateOps.length).toBe(1);
        expect(lateOps[0].kind).toBe("frame");
        expect(lateOps[0].data).toBe("sealed-frame");

        void hostRes.body!.cancel().catch(() => undefined);
        void guestRes.body!.cancel().catch(() => undefined);
        void sidecarRes.body!.cancel().catch(() => undefined);
        void lateRes.body!.cancel().catch(() => undefined);
    });

    it("refuses a non-host audio op at the door (403).", async () => {
        const room = "atrest-audio02";
        const hostRes = (await openStream(room, "host-b", false)) as unknown as Response;
        // The SPOOFING-RESISTANT variant: guest-b1 holds a LIVE stream
        // and presents THEIR OWN valid token — the identity gate passes
        // (so the assertion below pins the HOST-ONLY audio rule, not the
        // token wall) and the audio op is still refused as non-host.
        const guest = await openStreamWithToken(room, "guest-b1", true);
        const res = await POST(fakePost({
            room,
            password: room,
            token: guest.token,
            action: "op",
            user: {id: "guest-b1", name: "N guest-b1", color: "#10b981"},
            payload: {Kind: "audio", Mime: "audio/webm", Seq: 1, Data: "sealed-chunk"},
        }) as never);
        expect(res.status).toBe(403);
        void hostRes.body!.cancel().catch(() => undefined);
        void guest.res.body!.cancel().catch(() => undefined);
    });
});
