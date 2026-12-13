/**
 * stream-tickets.ts — short-lived, SINGLE-USE tickets that let an SSE
 * EventSource authenticate one stream GET under token mode (#87
 * residual).
 *
 * THE PROBLEM: EventSource cannot send an Authorization header (the
 * browser API has no headers option), so /api/term/stream and
 * /api/preview-stream always 401 when PRAXAM_ACCESS_TOKEN is set —
 * the terminal and the live-preview watcher go dark exactly in the
 * hardened deployment that needs them.
 *
 * THE CHANNEL: the client first POSTs /api/stream-ticket (a NORMAL
 * fetch — it CAN carry the Bearer header, and the proxy already
 * enforces it). The route mints one random 24-byte hex ticket, valid
 * for STREAM_TICKET_TTL_MS, and hands it back. The client appends
 * `?ticket=…` to the stream URL; src/proxy.ts accepts that param as a
 * one-shot alternative to the header on the two stream GETs ONLY,
 * consuming (deleting) the ticket on use.
 *
 * WHY SINGLE-USE + 60 s: a leaked ticket (browser history, server
 * logs, a Referer header) is worthless the moment the stream opens or
 * the minute ticks over. A replayed or stale ticket is just a 401.
 *
 * THE STORE: an in-memory Map ticket → expiry. It is anchored on
 * globalThis (the pattern this codebase uses for cross-bundle server
 * state — see api/collab, lint, git-diff) because the minting ROUTE
 * and the consuming PROXY are separate bundles in the Next.js
 * standalone build: a plain module-level Map would be instantiated
 * twice and the proxy would never see a minted ticket. One process =
 * one shared store; a hypothetical multi-process deployment fails
 * SOFT (an unconsumable ticket is a plain 401 — today's behavior).
 *
 * All helpers are pure over an injectable store + injectable now() so
 * the unit tests (src/lib/__tests__/stream-tickets.test.ts) need no
 * timers and no shared state.
 */
import {randomBytes} from "node:crypto";

/** How long a minted ticket stays valid (ms). */
export const STREAM_TICKET_TTL_MS = 60_000;

/** Hard cap on live tickets — a runaway minter must not grow the map
 *  without bound; pruning drops expired entries first, then the
 *  oldest live ones. */
export const STREAM_TICKET_MAX = 500;

/** ticket → expiry (epoch ms). */
export type StreamTicketStore = Map<string, number>;

/** A fresh isolated store (tests pass this in; production uses the
 *  globalThis-anchored shared store below). */
export function createStreamTicketStore(): StreamTicketStore {
    return new Map();
}

const SHARED_STORE_KEY = "__praxamStreamTickets";

/** The process-wide store shared by the minting route and the proxy
 *  (globalThis so both bundles see ONE map — see the header comment). */
export function sharedStreamTicketStore(): StreamTicketStore {
    const g = globalThis as typeof globalThis & {[k: string]: unknown};
    if (!(g[SHARED_STORE_KEY] instanceof Map)) {
        g[SHARED_STORE_KEY] = createStreamTicketStore();
    }
    return g[SHARED_STORE_KEY] as StreamTicketStore;
}

/** Drop every expired ticket from the store; returns how many went. */
export function pruneStreamTickets(store: StreamTicketStore, now: number): number {
    let dropped = 0;
    for (const [ticket, exp] of store) {
        if (exp <= now) {
            store.delete(ticket);
            dropped += 1;
        }
    }
    return dropped;
}

/** Record one ticket at `now` with the standard TTL. Prunes expired
 *  entries first; if the store is still over STREAM_TICKET_MAX, the
 *  OLDEST live tickets drop (Map iteration order = insertion order). */
export function recordStreamTicket(
    ticket: string,
    now: number,
    store: StreamTicketStore = sharedStreamTicketStore(),
    ttlMs: number = STREAM_TICKET_TTL_MS
): void {
    pruneStreamTickets(store, now);
    store.set(ticket, now + ttlMs);
    while (store.size > STREAM_TICKET_MAX) {
        const oldest = store.keys().next();
        if (oldest.done) break;
        store.delete(oldest.value);
    }
}

/**
 * Validate AND CONSUME one ticket (single-use): true when a live
 * ticket existed — and it is deleted either way, so a replay is
 * always a miss. Unknown, expired and already-consumed tickets all
 * return false.
 */
export function consumeStreamTicket(
    ticket: string,
    now: number,
    store: StreamTicketStore = sharedStreamTicketStore()
): boolean {
    if (!ticket) return false;
    const exp = store.get(ticket);
    if (exp === undefined) return false;
    store.delete(ticket); // single-use: consumed on sight
    return exp > now;
}

/** Mint a fresh 24-byte random hex ticket into the store and return
 *  it (the /api/stream-ticket route is a thin wrapper around this). */
export function mintStreamTicket(
    now: number = Date.now(),
    store: StreamTicketStore = sharedStreamTicketStore()
): string {
    const ticket = randomBytes(24).toString("hex");
    recordStreamTicket(ticket, now, store);
    return ticket;
}

/** Test hook — empty the shared store (isolated per test file by the
 *  runner; this keeps repeat runs inside one file deterministic). */
export function resetStreamTicketsForTests(): void {
    sharedStreamTicketStore().clear();
}
