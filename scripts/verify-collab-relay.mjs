/**
 * Live probe for the collab relay's surfaces — run against a Praxam
 * server instance (PORT=3999 bun scripts/start.mjs, or point it at any
 * other instance with the shared base-URL override):
 *
 *   PROBE_BASE=http://localhost:3333 bun scripts/verify-collab-relay.mjs
 *
 * (both verify scripts honor PROBE_BASE — the CI "verify-live" job
 * runs them against one production server; see .github/workflows/ci.yml
 * and `bun run verify:live`).
 *
 *   1. The uiaction presence kind round-trips: a guest's POSTed action
 *      label reaches the host's SSE stream, validated and stamped.
 *   2. A hostile uiaction label (over-length + control characters) is
 *      rejected server-side (400), never relayed.
 *   3. The /api/collab/reachability probe answers reachable:true for
 *      the local server and a plain-language error for a dead address.
 *   4. The REMOTE-DISPLAY routing contract (frames in, input back):
 *      the HOST's frame ops broadcast to every guest in BOTH modes; a
 *      GUEST's input ops route to the HOST ONLY (the executor); a
 *      guest posting a frame is a 403; the host posting input is a
 *      403; the viewport presence relays in MIRROR mode only and is
 *      dropped in INDIVIDUAL mode; the stream-quality presence
 *      (the popups' Stream menu — fps/resolution/tier) relays in BOTH
 *      modes with the resolution snapped to the offered caps, and its
 *      hostile shapes (out-of-range fps, unknown tier) are rejected
 *      (400); a read-only room refuses guest input at the door; the
 *      live "mode" POST switches the routing (guests get 403).
 */
const BASE = process.env.PROBE_BASE ?? "http://localhost:3999";

/**
 * parse a JSON body defensively: an error page or an empty body
 * must not crash the verifier. The parsed marker makes the caller's
 * checks FAIL on the missing fields — the correct verdict for an
 * endpoint that did not answer with JSON.
 */
async function readJson(res) {
    try {
        return await res.json();
    } catch {
        return {parseError: true};
    }
}

async function sseReader(res, onFrame, deadlineMs) {
    // Sequential reads only — a raced read would drop the chunk the
    // abandoned promise resolved with. The deadline aborts the whole
    // fetch instead, which ends the read loop cleanly.
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), deadlineMs);
    let buf = "";
    try {
        await res.body.pipeTo(
            new WritableStream({
                write(chunk) {
                    buf += new TextDecoder().decode(chunk, {stream: true});
                    let idx;
                    while ((idx = buf.indexOf("\n\n")) >= 0) {
                        const frame = buf.slice(0, idx);
                        buf = buf.slice(idx + 2);
                        const dataLine = frame.split("\n").find((l) => l.startsWith("data:"));
                        // a keepalive/comment frame or a non-JSON
                        // payload must not kill the whole verifier: skip
                        // the frame and keep reading (throwing here would
                        // abort the rest of the pipeTo loop).
                        if (dataLine) {
                            try {
                                onFrame(JSON.parse(dataLine.slice(5)));
                            } catch {
                                console.warn(`[verify] skipping a non-JSON SSE frame: ${dataLine.slice(0, 80)}`);
                            }
                        }
                    }
                },
            }),
            {signal: controller.signal}
        );
    } catch {
        /* deadline abort or stream end */
    }
    clearTimeout(timer);
}

const results = [];
const check = (name, ok, note) => {
    results.push({name, ok, note});
    console.log(`${ok ? "PASS" : "FAIL"} — ${name}${note ? ` (${note})` : ""}`);
};

/** Poll until a condition turns true (bounded) — the connections' hello
 *  frames (and their identity tokens) arrive asynchronously, so every
 *  posting section waits for the tokens it needs before the first POST. */
async function waitFor(predicate, timeoutMs = 2_000) {
    const deadline = Date.now() + timeoutMs;
    while (!predicate() && Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 50));
    }
}

const room = `probe-${Math.random().toString(36).slice(2, 10)}`;
const pw = room;
const hostUrl = `${BASE}/api/collab?room=${room}&uid=host-1&name=Host&color=%23059669&pw=${encodeURIComponent(pw)}&rot=0&max=8`;
const guestUrl = `${BASE}/api/collab?room=${room}&uid=guest-1&name=Guest&color=%232563eb&pw=${encodeURIComponent(pw)}&rot=0`;

const hostRes = await fetch(hostUrl);
const guestRes = await fetch(guestUrl);
check("both connections opened (SSE 200)", hostRes.ok && guestRes.ok, `host=${hostRes.status} guest=${guestRes.status}`);

// Consume the host stream in the background; collect uiaction frames.
const seen = {uiaction: [], join: 0, hello: false};
const hostRead = sseReader(hostRes, (frame) => {
    if (frame.kind === "hello") seen.hello = true;
    if (frame.kind === "join") seen.join += 1;
    if (frame.kind === "presence" && frame.payload?.kind === "uiaction") seen.uiaction.push(frame.payload);
}, 6000).catch(() => null);

// The guest's hello frame carries its SERVER-ISSUED identity token — the
// relay's anti-spoofing gate honors a POST's claimed `user` only together
// with that connection's live token, so every guest-1 POST must present it
// (the 401 wall the pre-token script hit on 36 of its 45 checks).
let guestToken = null;
const guestRead = sseReader(guestRes, (frame) => {
    if (frame.kind === "hello" && typeof frame.token === "string") guestToken = frame.token;
}, 6000).catch(() => null);

await new Promise((r) => setTimeout(r, 700));
await waitFor(() => Boolean(guestToken));
const post = (body, token) => fetch(`${BASE}/api/collab`, {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify(token ? {...body, token} : body),
});
// The join POST announces the guest (the client's EventSource onopen
// posts the same action, presenting the connection's identity token).
await post({room, password: pw, action: "join", user: {id: "guest-1", name: "Guest", color: "#2563eb"}}, guestToken);

// 1. A valid uiaction label round-trips.
const okPost = await post({room, password: pw, action: "presence", user: {id: "guest-1", name: "Guest", color: "#2563eb"}, payload: {kind: "uiaction", label: "opened the File menu"}}, guestToken);
check("valid uiaction accepted (200)", okPost.ok, String(okPost.status));

// 2. Hostile labels are rejected server-side.
const bad1 = await post({room, password: pw, action: "presence", user: {id: "guest-1", name: "Guest", color: "#2563eb"}, payload: {kind: "uiaction", label: "x".repeat(200)}}, guestToken);
check("over-length label rejected (400)", bad1.status === 400, String(bad1.status));
const bad2 = await post({room, password: pw, action: "presence", user: {id: "guest-1", name: "Guest", color: "#2563eb"}, payload: {kind: "uiaction", label: "opened\u0007the\u001bmenu"}}, guestToken);
check("control-character label rejected (400)", bad2.status === 400, String(bad2.status));

await Promise.all([hostRead, guestRead]);
check("host saw the guest join", seen.join >= 1, `join frames: ${seen.join}`);
check("uiaction frame reached the host", seen.uiaction.length === 1 && seen.uiaction[0].label === "opened the File menu", JSON.stringify(seen.uiaction[0] ?? null));
check("hostile labels were never relayed", seen.uiaction.length === 1, `relayed: ${seen.uiaction.length}`);

// 3. The reachability probe.
const reachLocal = await readJson(await fetch(`${BASE}/api/collab/reachability?base=${encodeURIComponent(BASE)}`));
check("reachability: local server reachable", reachLocal.ok === true && reachLocal.reachable === true, JSON.stringify(reachLocal));
const reachDead = await readJson(await fetch(`${BASE}/api/collab/reachability?base=${encodeURIComponent("http://127.0.0.1:59999")}`));
check("reachability: dead port explains the cause", reachDead.ok === true && reachDead.reachable === false && typeof reachDead.error === "string" && reachDead.error.includes("firewall"), (reachDead.error ?? "").slice(0, 60));
const reachBad = await readJson(await fetch(`${BASE}/api/collab/reachability?base=${encodeURIComponent("ftp://example.com")}`));
check("reachability: non-http scheme rejected", reachBad.ok === false, JSON.stringify(reachBad));

/* ── 4. The remote-display routing (frames in, input back) ──────
 * A fresh room with ONE host and TWO guests; a raw collector per
 * connection. The op payloads here are opaque strings (the relay
 * never opens them — the frame metadata is routing-safe plaintext). */
const MODE_ROOM_DELAY = 8_000;

function makeCollector(onHello) {
    const ops = [];
    const modes = [];
    const presences = [];
    // The collector's connection token (captured from its hello frame) —
    // every POST presented as this user must carry it.
    let token = null;
    return {ops, modes, presences, getToken: () => token, onFrame(frame) {
        if (frame.kind === "hello" && typeof frame.token === "string") {
            token = frame.token;
            if (onHello) onHello(frame);
        }
        if (frame.kind === "op") ops.push(frame.payload);
        if (frame.kind === "mode") modes.push(frame.mode);
        if (frame.kind === "presence") presences.push(frame.payload);
    }};
}

const modeRoom = `mode-${Math.random().toString(36).slice(2, 10)}`;
const modePw = modeRoom;
const sseUrl = (uid, name) =>
    `${BASE}/api/collab?room=${modeRoom}&uid=${uid}&name=${name}&color=%2310b981&pw=${encodeURIComponent(modePw)}&rot=0&max=8`;

const hostCol = makeCollector();
const guestACol = makeCollector();
const guestBCol = makeCollector();
// Connect the HOST first and await the stream — the first GET creates
// the room and becomes its host, so the ordering must be deterministic
// (a Promise.all race could crown any joiner).
const modeHostRes = await fetch(sseUrl("m-host", "Host"));
await new Promise((r) => setTimeout(r, 400));
const modeGuestARes = await fetch(sseUrl("m-ga", "GuestA"));
const modeGuestBRes = await fetch(sseUrl("m-gb", "GuestB"));
check("mode room: host + two guests connected", modeHostRes.ok && modeGuestARes.ok && modeGuestBRes.ok,
    `host=${modeHostRes.status} ga=${modeGuestARes.status} gb=${modeGuestBRes.status}`);

const hostRead2 = sseReader(modeHostRes, hostCol.onFrame, MODE_ROOM_DELAY).catch(() => null);
const gaRead = sseReader(modeGuestARes, guestACol.onFrame, MODE_ROOM_DELAY).catch(() => null);
const gbRead = sseReader(modeGuestBRes, guestBCol.onFrame, MODE_ROOM_DELAY).catch(() => null);
await new Promise((r) => setTimeout(r, 600));
// Wait for every participant's hello token — a POST without it hits the
// relay's anti-spoofing 401 before any routing contract can be checked.
await waitFor(() => Boolean(hostCol.getToken() && guestACol.getToken() && guestBCol.getToken()));

const users = {
    host: {id: "m-host", name: "Host", color: "#10b981"},
    ga: {id: "m-ga", name: "GuestA", color: "#10b981"},
    gb: {id: "m-gb", name: "GuestB", color: "#10b981"},
};
// The identity token each user's POST must present (from its hello).
const tokenOf = (user) => (user.id === "m-host" ? hostCol.getToken() : user.id === "m-ga" ? guestACol.getToken() : guestBCol.getToken()) ?? "";
const modePost = (action, user, payload) => post({room: modeRoom, password: modePw, action, user, payload, token: tokenOf(user)});
const frameOp = (data, seq) => ({kind: "frame", data, fmt: "svg", enc: "p", w: 1280, h: 800, seq, engine: "dom", cx: 5, cy: 5});

// MIRROR (the room's default): the host's FRAME reaches BOTH guests.
await modePost("op", users.host, frameOp("enc:v0:frame-1", 1));
await new Promise((r) => setTimeout(r, 500));
check("MIRROR: the host's frame op broadcasts to BOTH guests",
    guestACol.ops.some((o) => o.kind === "frame" && o.data === "enc:v0:frame-1") &&
    guestBCol.ops.some((o) => o.kind === "frame" && o.data === "enc:v0:frame-1"),
    `ga=${guestACol.ops.length} gb=${guestBCol.ops.length}`);

// The host never hears its own frame back.
check("the host never hears its own frame back",
    !hostCol.ops.some((o) => o.kind === "frame" && o.data === "enc:v0:frame-1"),
    `host ops: ${hostCol.ops.length}`);

// A GUEST's INPUT routes to the HOST ONLY (the executor).
await modePost("op", users.ga, {kind: "input", data: "enc:v0:ga-click"});
await new Promise((r) => setTimeout(r, 500));
check("MIRROR: a guest's input op reaches the HOST only",
    hostCol.ops.some((o) => o.kind === "input" && o.data === "enc:v0:ga-click") &&
    !guestACol.ops.some((o) => o.kind === "input" && o.data === "enc:v0:ga-click") &&
    !guestBCol.ops.some((o) => o.kind === "input" && o.data === "enc:v0:ga-click"),
    "");

// Role walls: a guest CANNOT stream frames; the host CANNOT inject.
const guestFrame = await modePost("op", users.ga, frameOp("enc:v0:ga-frame", 2));
check("a GUEST posting a frame op is refused (403)", guestFrame.status === 403, String(guestFrame.status));
const hostInput = await modePost("op", users.host, {kind: "input", data: "enc:v0:host-input"});
check("the HOST posting an input op is refused (403)", hostInput.status === 403, String(hostInput.status));

// The viewport presence relays to the other popups in MIRROR mode.
await modePost("presence", users.ga, {kind: "viewport", scale: 1.5, fit: false});
await new Promise((r) => setTimeout(r, 500));
check("MIRROR: the viewport announcement reaches the other guests",
    guestBCol.presences.some((p) => p.kind === "viewport" && p.scale === 1.5) &&
    !guestACol.presences.some((p) => p.kind === "viewport"),
    `gb presences: ${guestBCol.presences.filter((p) => p.kind === "viewport").length}`);

// The stream-quality presence (the guest popups' Stream menu): a valid
// request relays to the host + every other guest, with the resolution
// SNAPPED to the offered caps server-side (1000 → 1280).
const okQuality = await modePost("presence", users.ga, {kind: "quality", fps: 15, resolution: 1000, quality: "balanced"});
check("a valid stream-quality request is accepted (200)", okQuality.ok, String(okQuality.status));
await new Promise((r) => setTimeout(r, 500));
check("the quality request reaches the host and the other guests (resolution snapped)",
    hostCol.presences.some((p) => p.kind === "quality" && p.fps === 15 && p.resolution === 1280 && p.quality === "balanced") &&
    guestBCol.presences.some((p) => p.kind === "quality" && p.resolution === 1280),
    `host q-presences: ${hostCol.presences.filter((p) => p.kind === "quality").length}`);
// Hostile quality requests are rejected at the door — out-of-range fps
// and an unknown tier.
const badQuality = await modePost("presence", users.ga, {kind: "quality", fps: 99, resolution: 1280, quality: "sharp"});
check("an out-of-range quality fps is rejected (400)", badQuality.status === 400, String(badQuality.status));
const badQuality2 = await modePost("presence", users.ga, {kind: "quality", fps: 10, resolution: 1280, quality: "ultra"});
check("an unknown quality tier is rejected (400)", badQuality2.status === 400, String(badQuality2.status));

// The CSS channel (DOM frames ship as stubs + a stylesheet hash; the
// stylesheet text rides cssData only when it changed): a frame carrying
// styleHash + cssData relays verbatim to every guest, the cssmiss
// re-ship ask relays to the host, and the hostile shapes (a malformed
// hash, an over-sized cssData) are rejected at the door.
const cssFrame = await modePost("op", users.host, {
    kind: "frame", data: "enc:v0:stub-frame-1", cssData: "enc:v0:css-1", styleHash: "1a2b3c4d:58210",
    fmt: "svg", enc: "p", w: 1280, h: 800, seq: 4, engine: "dom",
});
check("a CSS-channel frame (styleHash + cssData) is accepted (200)", cssFrame.ok, String(cssFrame.status));
await new Promise((r) => setTimeout(r, 500));
check("the CSS-channel frame reaches both guests with its fields intact",
    guestACol.ops.some((o) => o.kind === "frame" && o.styleHash === "1a2b3c4d:58210" && o.cssData === "enc:v0:css-1") &&
    guestBCol.ops.some((o) => o.kind === "frame" && o.styleHash === "1a2b3c4d:58210" && o.cssData === "enc:v0:css-1"),
    "");
const cssMiss = await modePost("presence", users.ga, {kind: "cssmiss", hash: "1a2b3c4d:58210"});
check("a cssmiss re-ship ask is accepted (200)", cssMiss.ok, String(cssMiss.status));
await new Promise((r) => setTimeout(r, 500));
check("the cssmiss ask reaches the HOST and the other guests",
    hostCol.presences.some((p) => p.kind === "cssmiss" && p.hash === "1a2b3c4d:58210") &&
    guestBCol.presences.some((p) => p.kind === "cssmiss" && p.hash === "1a2b3c4d:58210"),
    "");
const badHashFrame = await modePost("op", users.host, {
    kind: "frame", data: "enc:v0:stub-frame-2", styleHash: "not a hash",
    fmt: "svg", enc: "p", w: 1280, h: 800, seq: 5, engine: "dom",
});
check("a frame with a malformed styleHash is rejected (400)", badHashFrame.status === 400, String(badHashFrame.status));
const bigCssFrame = await modePost("op", users.host, {
    kind: "frame", data: "enc:v0:stub-frame-3", cssData: "x".repeat(2 * 1024 * 1024 + 1), styleHash: "1a2b3c4d:58210",
    fmt: "svg", enc: "p", w: 1280, h: 800, seq: 6, engine: "dom",
});
check("a frame with an over-sized cssData is rejected (400)", bigCssFrame.status === 400, String(bigCssFrame.status));
const badMiss = await modePost("presence", users.ga, {kind: "cssmiss", hash: "nope"});
check("a cssmiss with a malformed hash is rejected (400)", badMiss.status === 400, String(badMiss.status));

// A guest cannot switch the mode — 403, and the mode never changes.
const guestSwitch = await modePost("mode", users.ga, {mode: "individual"});
check("mode switch by a GUEST is refused (403)", guestSwitch.status === 403, String(guestSwitch.status));

// The HOST switches to INDIVIDUAL — everyone hears the mode frame.
const hostSwitch = await modePost("mode", users.host, {mode: "individual"});
check("mode switch by the HOST is accepted", hostSwitch.ok, String(hostSwitch.status));
await new Promise((r) => setTimeout(r, 500));
check("the {kind:mode} frame reached every participant",
    hostCol.modes.includes("individual") && guestACol.modes.includes("individual") && guestBCol.modes.includes("individual"),
    `host=${hostCol.modes.join(",")} ga=${guestACol.modes.join(",")} gb=${guestBCol.modes.join(",")}`);

// INDIVIDUAL: the host's frame still broadcasts (same stream).
hostCol.ops.length = 0;
guestACol.ops.length = 0;
guestBCol.ops.length = 0;
await modePost("op", users.host, frameOp("enc:v0:frame-2", 3));
await new Promise((r) => setTimeout(r, 500));
check("INDIVIDUAL: the host's frame op still broadcasts to BOTH guests (the same stream)",
    guestACol.ops.some((o) => o.kind === "frame" && o.data === "enc:v0:frame-2") &&
    guestBCol.ops.some((o) => o.kind === "frame" && o.data === "enc:v0:frame-2"),
    "");

// INDIVIDUAL: a guest's input still routes to the host only.
await modePost("op", users.gb, {kind: "input", data: "enc:v0:gb-key"});
await new Promise((r) => setTimeout(r, 500));
check("INDIVIDUAL: a guest's input still reaches the HOST only",
    hostCol.ops.some((o) => o.kind === "input" && o.data === "enc:v0:gb-key") &&
    !guestACol.ops.some((o) => o.kind === "input" && o.data === "enc:v0:gb-key"),
    "");

// INDIVIDUAL: the viewport announcement is DROPPED (local-only by
// contract) — the sender still gets {ok:true} (nothing wrong with
// sending; the mode just says nobody follows).
guestBCol.presences.length = 0;
const droppedViewport = await modePost("presence", users.ga, {kind: "viewport", scale: 2, fit: false});
await new Promise((r) => setTimeout(r, 500));
check("INDIVIDUAL: the viewport announcement is dropped ({ok:true}, nobody follows)",
    droppedViewport.ok && !guestBCol.presences.some((p) => p.kind === "viewport" && p.scale === 2),
    `gb viewport frames: ${guestBCol.presences.filter((p) => p.kind === "viewport").length}`);

// INDIVIDUAL: the quality presence still relays (unlike the viewport
// announcement, the stream-quality request is mode-independent — the
// host retunes its engines in both modes).
guestBCol.presences.length = 0;
const indQuality = await modePost("presence", users.ga, {kind: "quality", fps: 30, resolution: 1920, quality: "fast"});
await new Promise((r) => setTimeout(r, 500));
check("INDIVIDUAL: the quality request still relays (the host retunes in both modes)",
    indQuality.ok && guestBCol.presences.some((p) => p.kind === "quality" && p.fps === 30),
    `gb q-presences: ${guestBCol.presences.filter((p) => p.kind === "quality").length}`);

// Hostile frame metadata is rejected at the door.
const badFrame = await modePost("op", users.host, {kind: "frame", data: "enc:v0:bad", fmt: "bmp", enc: "p", w: 1280, h: 800, seq: 4, engine: "dom"});
check("a frame with a bad format enum is rejected (400)", badFrame.status === 400, String(badFrame.status));
const hugeFrame = await modePost("op", users.host, {kind: "frame", data: "x".repeat(5 * 1024 * 1024), fmt: "svg", enc: "p", w: 1280, h: 800, seq: 5, engine: "dom"});
check("an over-sized frame is rejected (400)", hugeFrame.status === 400, String(hugeFrame.status));
const hostileCursor = await modePost("op", users.host, {kind: "frame", data: "enc:v0:f3", fmt: "svg", enc: "p", w: 1280, h: 800, seq: 6, engine: "dom", cx: -5});
check("a negative host-cursor position is rejected (400)", hostileCursor.status === 400, String(hostileCursor.status));
const hostileCursor2 = await modePost("op", users.host, {kind: "frame", data: "enc:v0:f4", fmt: "svg", enc: "p", w: 1280, h: 800, seq: 7, engine: "dom", cx: "5"});
check("a string host-cursor position is rejected (400)", hostileCursor2.status === 400, String(hostileCursor2.status));
const hostileViewport = await modePost("presence", users.ga, {kind: "viewport", scale: 99});
check("an out-of-range viewport scale is rejected (400)", hostileViewport.status === 400, String(hostileViewport.status));

await Promise.all([hostRead2, gaRead, gbRead]);

/* ── 5. The read-only room refuses guest input at the door ─────── */
const roRoom = `ro-${Math.random().toString(36).slice(2, 10)}`;
const roPw = roRoom;
const roHostUrl = `${BASE}/api/collab?room=${roRoom}&uid=ro-host&name=Host&color=%2310b981&pw=${encodeURIComponent(roPw)}&rot=0&max=8&perm=read`;
const roGuestUrl = `${BASE}/api/collab?room=${roRoom}&uid=ro-ga&name=GuestA&color=%232563eb&pw=${encodeURIComponent(roPw)}`;
// Host first (room creation = hostship), then the guest.
const roHostRes = await fetch(roHostUrl);
await new Promise((r) => setTimeout(r, 400));
const roGuestRes = await fetch(roGuestUrl);
check("read-only room: host + guest connected", roHostRes.ok && roGuestRes.ok, `host=${roHostRes.status} guest=${roGuestRes.status}`);
const roSeen = {inputs: 0, frames: 0};
// Both connections' identity tokens (from their hello frames) — the
// read-only door contract is checked BEHIND the anti-spoofing gate, so
// both the host's frame post and the guest's refused input need them.
const roTokens = {host: null, ga: null};
const roRead = sseReader(roGuestRes, (frame) => {
    if (frame.kind === "hello" && typeof frame.token === "string") roTokens.ga = frame.token;
    if (frame.kind === "op" && frame.payload?.kind === "input") roSeen.inputs += 1;
    if (frame.kind === "op" && frame.payload?.kind === "frame") roSeen.frames += 1;
}, 6000).catch(() => null);
const roHostRead = sseReader(roHostRes, (frame) => {
    if (frame.kind === "hello" && typeof frame.token === "string") roTokens.host = frame.token;
    if (frame.kind === "op" && frame.payload?.kind === "input") roSeen.inputs += 1;
}, 6000).catch(() => null);
await new Promise((r) => setTimeout(r, 600));
await waitFor(() => Boolean(roTokens.host && roTokens.ga));

// The read-only guest still RECEIVES the host's frames…
await post({room: roRoom, password: roPw, action: "op", user: {id: "ro-host", name: "Host", color: "#10b981"}, payload: frameOp("enc:v0:ro-frame", 1)}, roTokens.host);
// …but their input op is refused outright.
const roInput = await post({room: roRoom, password: roPw, action: "op", user: {id: "ro-ga", name: "GuestA", color: "#2563eb"}, payload: {kind: "input", data: "enc:v0:ro-click"}}, roTokens.ga);
check("read-only room: the guest's input op is refused (400)", roInput.status === 400, String(roInput.status));
await new Promise((r) => setTimeout(r, 500));
await Promise.all([roRead, roHostRead]);
check("read-only room: the guest still RECEIVES the host's frames (watch-only)",
    roSeen.frames === 1 && roSeen.inputs === 0,
    `frames=${roSeen.frames} inputs=${roSeen.inputs}`);

/* ── 6. A /join guest never creates the room ────────────────────── */
const ghostRoom = `ghost-${Math.random().toString(36).slice(2, 10)}`;
const ghostGuestRes = await fetch(`${BASE}/api/collab?room=${ghostRoom}&uid=gg-1&name=Guest&color=%232563eb&pw=${encodeURIComponent(ghostRoom)}&guest=1`);
check("a guest GET on a nonexistent room is refused (404 not-open)", ghostGuestRes.status === 404, String(ghostGuestRes.status));
const ghostProbe = await readJson(await fetch(`${BASE}/api/collab?room=${ghostRoom}&probe=1&pw=${encodeURIComponent(ghostRoom)}`));
check("the knock left the room nonexistent (no hostship stolen)", ghostProbe.exists === false, JSON.stringify(ghostProbe));

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length === 0 ? 0 : 1);
