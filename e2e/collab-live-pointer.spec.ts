/**
 * collab-live-pointer.spec.ts — the LIVE-POINTER op contract.
 *
 * The host's pointer presence ({kind:"pointer"} ops, ~50 ms cadence)
 * moves the guests' owner-arrow WITHOUT any frame shipping (the DOM
 * engine's frames only fire on visual change; a quiet screen + a
 * moving host mouse is exactly the case the presence stream carries).
 *
 * This spec pins BOTH halves of that contract against the REAL relay:
 *   1. a pointer presence POST relays to a connected guest stream
 *      (the op arrives as a presence event — no frame op needed);
 *   2. a frame op does NOT need to follow for the arrow to move (the
 *      guest's arrow state is driven by the presence op alone).
 *
 * It runs headless against the app server exactly like the other
 * collab specs (see playwright.config.ts), but talks to the transport
 * directly (fetch + SSE parsing) — the popup's rendering of the arrow
 * is covered by the main collab spec's UI assertions.
 */
import {expect, test} from "@playwright/test";

const BASE = "http://localhost:3333";

/** POST one relay action — the token comes from the sender's hello
 *  frame (the relay's anti-spoofing gate requires it on every POST
 *  once the room has issued tokens; the spec captures it from the
 *  hello events each participant pumps). */
async function post(body: Record<string, unknown>, token?: string): Promise<Response> {
    return fetch(`${BASE}/api/collab`, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify(token ? {...body, token} : body),
    });
}

/** Open the SSE room stream for one participant. */
async function openStream(url: string): Promise<ReadableStream<Uint8Array>> {
    const res = await fetch(url);
    expect(res.ok).toBeTruthy();
    expect(res.body).toBeTruthy();
    return res.body!;
}

/** Pump the stream until the predicate passes (bounded).
 *
 * REUSABLE: this spec pumps the SAME body twice (hello, then the
 * pointer events), so the helper must NOT cancel the stream on exit —
 * a cancel closes it and every later pump reads a dead body. It only
 * RELEASES the reader lock (swallowing the in-flight read's rejection),
 * leaving the SSE connection open for the next pump.
 *
 * The 250 ms race resolves a TIMEOUT marker (not {done}) so an idle
 * quarter-second no longer ends the pump early — the predicate or the
 * overall deadline is what stops it.
 *
 * ONE READ AT A TIME: when the clock tick wins the race, the in-flight
 * read is KEPT for the next iteration (never abandoned, never
 * re-issued). Abandoning it used to cost exactly the events this spec
 * pins — a quiet stream ticks, the read stays pending, the next loop
 * issued a SECOND read(), and the chunk that later resolved into the
 * abandoned first read was consumed and silently discarded; the
 * pointer event reached the guest's socket but never the events list,
 * and the spec failed as "pointerEv undefined". Reusing the pending
 * read (only re-issuing after it resolves) keeps every chunk. */
async function pumpUntil(
    body: ReadableStream<Uint8Array>,
    want: (events: Array<Record<string, unknown>>) => boolean,
    timeoutMs = 8_000
): Promise<Array<Record<string, unknown>>> {
    const events: Array<Record<string, unknown>> = [];
    const reader = body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const deadline = Date.now() + timeoutMs;
    // The in-flight read (when the clock tick wins the race) — kept so
    // its eventual rejection can be swallowed instead of becoming an
    // unhandled promise rejection after releaseLock(), and REUSED by
    // the next loop iteration instead of being abandoned.
    let pending: Promise<ReadableStreamReadResult<Uint8Array>> | null = null;
    try {
        while (Date.now() < deadline) {
            if (!pending) pending = reader.read();
            const r = (await Promise.race([
                pending,
                new Promise<{__tick: true}>((resolve) => setTimeout(() => resolve({__tick: true}), 250)),
            ])) as ReadableStreamReadResult<Uint8Array> & {__tick?: boolean};
            if (r.__tick) {
                // The clock won the race — the read is still pending;
                // loop WITHOUT re-issuing it (the deadline bounds the
                // total wait; the next iteration races the SAME read).
                continue;
            }
            pending = null;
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
                        /* non-JSON line — skip */
                    }
                }
            }
            if (want(events)) break;
        }
    } finally {
        if (pending) pending.catch(() => undefined);
        try {
            reader.releaseLock();
        } catch {
            /* already released */
        }
    }
    return events;
}

test("the host's live-pointer presence op reaches guests with no frame op", async ({page}) => {
    test.setTimeout(60_000);
    await page.goto(`${BASE}/ide/?project=default`);
    // A unique room per run keeps parallel CI lanes from colliding.
    const room = `ptr-e2e-${Date.now().toString(36)}`;
    const hostUser = {id: "ptr-host", name: "Ptr Host", color: "#10b981"};
    const guestUser = {id: "ptr-guest", name: "Ptr Guest", color: "#2563eb"};

    // The HOST creates the room (a non-guest GET); the GUEST connects.
    const hostStream = await openStream(
        `${BASE}/api/collab?room=${room}&uid=${hostUser.id}&name=${encodeURIComponent(hostUser.name)}&color=%2310b981&pw=${room}&rot=0&max=8&perm=edit&mode=mirror`
    );
    const hostHello = await pumpUntil(hostStream, (ev) => ev.some((e) => e.kind === "hello"));
    expect(hostHello.some((e) => e.kind === "hello")).toBe(true);
    // Each participant's identity token rides its hello frame — every
    // POST below must present it (the relay's anti-spoofing gate).
    const hostToken = (hostHello.find((e) => e.kind === "hello") as {token?: string} | undefined)?.token ?? "";

    const guestStream = await openStream(
        `${BASE}/api/collab?room=${room}&uid=${guestUser.id}&name=${encodeURIComponent(guestUser.name)}&color=%232563eb&pw=${room}&rot=0&guest=1`
    );
    const guestHello = await pumpUntil(guestStream, (ev) => ev.some((e) => e.kind === "hello"));
    expect(guestHello.some((e) => e.kind === "hello")).toBe(true);
    const guestToken = (guestHello.find((e) => e.kind === "hello") as {token?: string} | undefined)?.token ?? "";

    // Announce the host (the relay's roster needs the POST join).
    await post({room, action: "join", user: hostUser, password: room}, hostToken);
    await post({room, action: "join", user: guestUser, password: room}, guestToken);

    // THE LIVE POINTER OP — no frame op is POSTed at any point in this
    // spec: the arrow movement contract rides the presence channel.
    const ptrRes = await post({
        room,
        action: "presence",
        user: hostUser,
        password: room,
        payload: {kind: "pointer", x: 123, y: 45, inside: true},
    }, hostToken);
    expect(ptrRes.ok).toBeTruthy();

    // The GUEST receives the pointer presence — and NO frame op arrived
    // before it (the stream's event list is ordered).
    const guestEvents = await pumpUntil(
        guestStream,
        (ev) => ev.some((e) => e.kind === "presence" && (e.payload as Record<string, unknown>)?.kind === "pointer")
    );
    const pointerEv = guestEvents.find(
        (e) => e.kind === "presence" && (e.payload as Record<string, unknown>)?.kind === "pointer"
    );
    expect(pointerEv).toBeDefined();
    const payload = pointerEv!.payload as Record<string, unknown>;
    expect(payload.x).toBe(123);
    expect(payload.y).toBe(45);
    expect(payload.inside).toBe(true);
    // No frame op needed: the pointer op alone carries the arrow move.
    const frameBefore = guestEvents.filter((e) => e.kind === "op" && (e.payload as Record<string, unknown>)?.kind === "frame");
    expect(frameBefore.length).toBe(0);
});
