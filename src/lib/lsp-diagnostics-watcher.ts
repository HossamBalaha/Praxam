import type {GenericSidecarManager} from "@/lib/lsp-sidecar";
import type {PyrightLspManager} from "@/lib/pyright-lsp";

/**
 * lsp-diagnostics-watcher.ts — the server-side PUSH engine for live
 * diagnostics (the SSE half of /api/lsp/diagnostics/stream).
 *
 * Both language-server managers (the Pyright manager and the generic
 * sidecar) cache each uri's latest publishDiagnostics payload and bump
 * a monotonic per-uri VERSION counter on every publish — but neither
 * exposes a subscription: the only way to learn a batch landed was to
 * ask (the 1.5 s client poll — one HTTP request per open file per
 * tick, squiggles up to a poll period stale).
 *
 * This module turns the version counters into EVENTS without touching
 * the manager classes: a single shared 250 ms interval re-reads every
 * watched entry's version counter (an in-memory Map lookup — cheap
 * enough that hundreds of watchers cost nothing) and fires the
 * entry's callback only when the counter MOVED, which happens exactly
 * when the sidecar published a fresh batch for that uri (a server
 * restart moves the composed generation-dominant counter too, so a
 * crashed-and-restarted child re-fires its first publish).
 *
 * The tick timer is armed lazily while at least one watcher exists
 * and disarmed when the last one unsubscribes — an idle IDE with no
 * SSE connections runs ZERO timers. `unref()` keeps the interval from
 * holding the process open on shutdown.
 */

/** The shared tick cadence — the maximum staleness of a pushed batch. */
const WATCH_TICK_MS = 250;

/** One watched document: how to read its current version counter. */
interface DiagnosticsWatchEntry {
    /** The current composed version (generation-dominant, per-uri). */
    readVersion: () => number;
    /** The last version the watcher fired for (or the attach snapshot). */
    lastVersion: number;
    /** Fired (once) whenever the version counter moves. */
    fire: () => void;
}

/** All live watchers, keyed so the SSE route can detach precisely. */
const watchers = new Map<string, DiagnosticsWatchEntry>();
/** The single shared timer (armed only while watchers exist). */
let tickTimer: ReturnType<typeof setInterval> | null = null;
/** Watch key sequence — every subscription gets a unique key even when
 *  two guests stream the same document from different connections. */
let watchSeq = 0;

/** The single tick: re-read every version counter, fire the movers. */
function tick(): void {
    for (const entry of watchers.values()) {
        // The current counter (a Map read + arithmetic — no I/O).
        const current = entry.readVersion();
        // Unmoved since the last fire — nothing to publish.
        if (current === entry.lastVersion) continue;
        // Remember the new anchor BEFORE firing (a synchronous fire
        // that re-reads must not see its own old value).
        entry.lastVersion = current;
        // Notify the SSE route (it reads the fresh rows itself).
        entry.fire();
    }
}

/** Arm the shared timer on first watch; disarm on last unsubscribe. */
function ensureTimer(): void {
    if (tickTimer || watchers.size === 0) return;
    tickTimer = setInterval(tick, WATCH_TICK_MS);
    // Never hold the process open for the push engine alone.
    if (typeof tickTimer.unref === "function") tickTimer.unref();
}

function maybeStopTimer(): void {
    if (!tickTimer || watchers.size > 0) return;
    clearInterval(tickTimer);
    tickTimer = null;
}

/** Watch one document's diagnostics version. `readVersion` is polled
 *  on the shared cadence; `fire` runs whenever it moves. The returned
 *  unsubscribe detaches the watcher (idempotent). */
export function watchDiagnosticsVersion(
    readVersion: () => number,
    fire: () => void
): () => void {
    // The unique key for this subscription.
    const key = `w${++watchSeq}`;
    // Attach with the CURRENT counter as the anchor — the SSE route
    // always sends its own initial snapshot on connect, so the first
    // fire only happens on a genuinely NEW publish after that.
    watchers.set(key, {readVersion, lastVersion: readVersion(), fire});
    ensureTimer();
    return () => {
        watchers.delete(key);
        maybeStopTimer();
    };
}

/** The version reader for the PYRIGHT manager (python files) — the
 *  manager exposes no composed counter (its per-uri map is private),
 *  so the reader composes the SAME generation-dominant shape the
 *  sidecar uses: a restart (generation bump + per-uri reset) moves
 *  it, a republish moves it, identical idles do not. */
export function pyrightVersionReader(manager: PyrightLspManager, uri: string): () => number {
    return () => manager.getStatus().generation * 1_000_000 + (manager.getDiagnostics(uri)?.version ?? 0);
}

/** The version reader for the GENERIC sidecar (gopls / tsserver /
 *  rust-analyzer) — the composed generation-dominant counter. */
export function sidecarVersionReader(manager: GenericSidecarManager, uri: string): () => number {
    return () => manager.diagnosticsVersion(uri);
}
