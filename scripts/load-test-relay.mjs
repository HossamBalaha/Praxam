#!/usr/bin/env node
/**
 * load-test-relay.mjs — the COLLAB RELAY LOAD-TEST HARNESS ("N
 * simulated guests" with hard fps/latency numbers).
 *
 * Unlike scripts/verify-collab-relay.mjs (the functional correctness
 * probe), this harness puts NUMBERS on the relay: one simulated HOST
 * posts synthetic sealed-frame ops at a target cadence while N
 * simulated GUESTS hold SSE connections, and every arrival is timed
 * and counted. The report answers the claims a changelog paragraph
 * cannot:
 *
 *   • DELIVERY — frames-per-guest delivered vs. posted (seq holes =
 *     the relay's droppable-op policy shedding load);
 *   • LATENCY — POST→SSE-arrival median/p95 per guest;
 *   • FPS — the true moving average (frames / elapsed) per guest;
 *   • CONNECT — join handshake times under load.
 *
 * Usage (against any running Praxam server):
 *   PROBE_BASE=http://localhost:3333 node scripts/load-test-relay.mjs
 *   GUESTS=12 DURATION_MS=20000 FPS=5 node scripts/load-test-relay.mjs
 *
 * Environment:
 *   PROBE_BASE   the server base URL (default http://localhost:3999)
 *   GUESTS       simulated guests (default 8, max 64)
 *   DURATION_MS  the measurement window (default 15000, max 120000)
 *   FPS          the host's synthetic frame cadence (default 5, 1-30)
 *   FRAME_BYTES  the synthetic frame payload size (default 4096)
 *
 * Exit 0 always — the harness REPORTS, it does not judge (thresholds
 * belong to whoever reads the table).
 */

const BASE = process.env.PROBE_BASE ?? "http://localhost:3999";
const GUESTS = Math.min(64, Math.max(1, Number(process.env.GUESTS ?? 8)));
const DURATION_MS = Math.min(120_000, Math.max(2_000, Number(process.env.DURATION_MS ?? 15_000)));
const FPS = Math.min(30, Math.max(1, Number(process.env.FPS ?? 5)));
const FRAME_BYTES = Math.min(512 * 1024, Math.max(512, Number(process.env.FRAME_BYTES ?? 4096)));

/** One SSE reader — resolves per data: line through a callback. */
async function openSse(url, onData, signal) {
  const res = await fetch(url, {signal});
  if (!res.ok || !res.body) throw new Error(`SSE open failed: HTTP ${res.status} for ${url}`);
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  (async () => {
    try {
      while (true) {
        const {done, value} = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, {stream: true});
        const parts = buffer.split("\n\n");
        buffer = parts.pop() ?? "";
        for (const part of parts) {
          for (const line of part.split("\n")) {
            if (line.startsWith("data: ")) {
              try {
                onData(JSON.parse(line.slice(6)));
              } catch {
                /* a non-JSON frame — ignored */
              }
            }
          }
        }
      }
    } catch {
      /* aborted — the caller owns the lifecycle */
    }
  })();
  return res;
}

/** Percentile over a sorted number array (nearest-rank). */
function pct(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

/** The synthetic frame payload — a fake but honest-size base64 blob. */
const framePayload = Buffer.alloc(FRAME_BYTES, 0x41).toString("base64").slice(0, Math.floor(FRAME_BYTES * 4 / 3));

async function main() {
  const room = `load-${Math.random().toString(36).slice(2, 10)}`;
  const password = `pw-${Math.random().toString(36).slice(2, 10)}`;
  console.log(`[load] base=${BASE} room=${room} guests=${GUESTS} duration=${DURATION_MS}ms fps=${FPS} frameBytes=${FRAME_BYTES}`);
  const controller = new AbortController();
  const arrivals = Array.from({length: GUESTS}, () => ({frames: [], joinedAt: 0, joinMs: null}));
  const guests = [];

  // ── Phase 1: the host opens the room (the first join mints the
  // door password), the guests join behind it.
  const hostUid = `host-${Math.random().toString(36).slice(2, 8)}`;
  const hostJoinStart = performance.now();
  const hostJoin = await fetch(`${BASE}/api/collab`, {
    method: "POST",
    headers: {"Content-Type": "application/json"},
    body: JSON.stringify({room, uid: hostUid, name: "Load Host", color: "#0ea5e9", password, action: "join"}),
    signal: controller.signal,
  });
  if (!hostJoin.ok) {
    console.error(`[load] host join failed: HTTP ${hostJoin.status}`);
    process.exit(1);
  }
  console.log(`[load] host joined in ${(performance.now() - hostJoinStart).toFixed(1)}ms`);

  // The guests: one SSE connection each + a join POST.
  for (let i = 0; i < GUESTS; i++) {
    const uid = `guest-${i}-${Math.random().toString(36).slice(2, 8)}`;
    try {
      const joinStart = performance.now();
      const join = await fetch(`${BASE}/api/collab`, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({room, uid, name: `Guest ${i}`, color: "#22c55e", password, action: "join", guest: 1}),
        signal: controller.signal,
      });
      if (!join.ok) throw new Error(`HTTP ${join.status}`);
      arrivals[i].joinMs = performance.now() - joinStart;
      arrivals[i].joinedAt = performance.now();
      await openSse(
        `${BASE}/api/collab?room=${encodeURIComponent(room)}&uid=${encodeURIComponent(uid)}&name=Guest+${i}&color=%2322c55e&pw=${encodeURIComponent(password)}&guest=1`,
        (evt) => {
          // Only frame ops carry the measurement payload.
          if (evt?.kind === "op" && evt?.payload?.kind === "frame" && typeof evt?.payload?.seq === "number") {
            arrivals[i].frames.push({seq: evt.payload.seq, at: performance.now()});
          }
        },
        controller.signal
      );
      guests.push(uid);
    } catch (err) {
      console.warn(`[load] guest ${i} could not connect: ${err.message}`);
      guests.push(null);
    }
  }
  const connected = guests.filter(Boolean).length;
  console.log(`[load] ${connected}/${GUESTS} guests connected`);

  // ── Phase 2: the host posts synthetic frames at the target cadence.
  const intervalMs = 1000 / FPS;
  const postedSeqs = [];
  const postTimes = [];
  let seq = 0;
  const hostLoop = setInterval(() => {
    seq += 1;
    postedSeqs.push(seq);
    const postedAt = performance.now();
    fetch(`${BASE}/api/collab`, {
      method: "POST",
      headers: {"Content-Type": "application/json"},
      body: JSON.stringify({
        room,
        uid: hostUid,
        password,
        action: "op",
        op: {kind: "frame", fmt: "svg", enc: "p", w: 1280, h: 720, seq, cx: 100, cy: 100, data: framePayload},
      }),
      signal: controller.signal,
    }).then((res) => {
      if (res.ok) postTimes.push({seq, at: postedAt});
    }).catch(() => {
      /* a dropped POST under load is itself a finding */
    });
  }, intervalMs);

  // ── Phase 3: run the window, then measure + report.
  await new Promise((r) => setTimeout(r, DURATION_MS));
  clearInterval(hostLoop);
  controller.abort();

  const latencies = [];
  const fpsValues = [];
  const delivered = [];
  for (const guest of arrivals) {
    if (guest.frames.length === 0) continue;
    delivered.push(guest.frames.length);
    // The fps EMA — frames / elapsed over the guest's arrival window.
    const first = guest.frames[0];
    const last = guest.frames[guest.frames.length - 1];
    const elapsed = (last.at - first.at) / 1000;
    if (elapsed > 0.25) fpsValues.push(guest.frames.length / elapsed);
    // Latency: match each arrival to the nearest POST time by seq.
    const bySeq = new Map(postTimes.map((p) => [p.seq, p.at]));
    for (const frame of guest.frames) {
      const postedAt = bySeq.get(frame.seq);
      if (postedAt !== undefined) latencies.push(frame.at - postedAt);
    }
  }
  latencies.sort((a, b) => a - b);
  fpsValues.sort((a, b) => a - b);
  delivered.sort((a, b) => a - b);
  const joins = arrivals.map((a) => a.joinMs).filter((v) => typeof v === "number").sort((a, b) => a - b);

  console.log("");
  console.log("── Relay load-test report ────────────────────────────────");
  console.log(`Target cadence        : ${FPS} fps (${intervalMs.toFixed(1)} ms spacing) for ${DURATION_MS} ms`);
  console.log(`Frames posted         : ${postedSeqs.length}`);
  console.log(`Guests connected      : ${connected}/${GUESTS}`);
  console.log(`Delivered per guest   : min ${delivered[0] ?? 0} · median ${pct(delivered, 50).toFixed(0)} · max ${delivered[delivered.length - 1] ?? 0} (of ${postedSeqs.length} posted)`);
  console.log(`Delivery ratio (med)  : ${postedSeqs.length > 0 ? ((pct(delivered, 50) / postedSeqs.length) * 100).toFixed(1) : "0"}%`);
  console.log(`Measured fps (med/p95): ${fpsValues.length > 0 ? `${pct(fpsValues, 50).toFixed(2)} / ${pct(fpsValues, 95).toFixed(2)}` : "n/a"}`);
  console.log(`Latency POST→SSE (ms) : median ${pct(latencies, 50).toFixed(1)} · p95 ${pct(latencies, 95).toFixed(1)} · max ${latencies[latencies.length - 1]?.toFixed(1) ?? "n/a"}`);
  console.log(`Join handshake (ms)   : median ${pct(joins, 50).toFixed(1)} · p95 ${pct(joins, 95).toFixed(1)}`);
  console.log("──────────────────────────────────────────────────────────");
  process.exit(0);
}

main().catch((err) => {
  console.error(`[load] harness failed: ${err?.message ?? err}`);
  process.exit(1);
});
