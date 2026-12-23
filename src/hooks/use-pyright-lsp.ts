"use client";

/**
 * use-pyright-lsp.ts — the editor's Pyright LSP session.
 *
 * One hook owns the client half of the sidecar contract for whatever
 * file the editor shows:
 *
 *   - DOCUMENT SYNC: didOpen/didChange POSTs debounced 300 ms with a
 *     1500 ms max-wait (see lsp-debounce) — fast typing produces at
 *     most ~4 posts/second instead of one per keystroke; the server
 *     coalesces those further (~120 ms). didClose fires on switch and
 *     unmount.
 *   - HOVER: requestHover debounces 150 ms (600 ms max-wait); stale
 *     responses are dropped by a sequence number so a slow answer for
 *     line 40 never overwrites the card for line 60.
 *   - DIAGNOSTICS: a 1.5 s poll while the file is open; rows re-render
 *     only when the per-file version changes, and each fresh batch is
 *     also dispatched as a `praxam:lsp-diagnostics` window event for
 *     the Problems panel (the app's cross-component bus). A GENERATION
 *     jump in the poll answer means the server restarted under
 *     us — the hook re-syncs the current buffer and forces the rows
 *     past the version gate (the restarted server lost every buffer).
 *   - FEATURES (F12 / ⇧F12 / F2): immediate, user-initiated calls —
 *     never debounced.
 *   - SYMBOLS: documentSymbols state fetched once per document
 *     (the extension point for the goto-symbol palette — the palette
 *     itself still reads its regex outline).
 *   - SERVER TOGGLES: the per-language-server switches live
 *     in settings (browser-local), so the hook gates CLIENT-side (a
 *     disabled language never posts) AND forwards the disabled ids
 *     (`lspOff`) with every request — the routes enforce the same
 *     gate server-side.
 *   - FALLBACK: when the first sync answers available:false (server
 *     not installed), the hook latches "unavailable", cancels every
 *     pending request and stops POSTing — the editor keeps its
 *     regex/AST-lite behavior untouched. A later interpreter change
 *     retries (the latch resets when the interpreter changes, matching
 *     the server's restart semantics).
 */

import * as React from "react";
import {createLspDebouncer} from "@/lib/lsp-debounce";
import {
    fetchLspDefinition,
    fetchLspDiagnostics,
    fetchLspDocumentSymbols,
    fetchLspHover,
    fetchLspReferences,
    fetchLspRenameApply,
    fetchLspRenamePrepare,
    type LspDefinitionResult,
    type LspDiagnosticRow,
    type LspDocumentSymbolRow,
    type LspHoverCard,
    type LspRenamePrepare,
    type LspRenamePreview,
    lspOffFromSettings,
    postLspDocument,
    togglesFromLspOff,
} from "@/lib/pyright-client";
import {lspLanguageForFile, type LspLanguageId} from "@/lib/lsp-server-registry";
import {loadSettings} from "@/lib/settings";
import type {ReferenceHit} from "@/lib/peek-references";

// ── Tunables (the debouncing contract's client side) ────────────────

/** Quiet period before a document sync post (fast typing coalesces). */
const DOCUMENT_SYNC_DELAY_MS = 300;
/** Hard ceiling: an unsynced buffer never waits longer than this. */
const DOCUMENT_SYNC_MAX_WAIT_MS = 1500;
/** Quiet period before a hover request (mouse wandering coalesces). */
const HOVER_DELAY_MS = 150;
/** Hard ceiling for hover requests under continuous mouse motion. */
const HOVER_MAX_WAIT_MS = 600;
/** Diagnostics poll cadence while a supported file is open. */
const DIAGNOSTICS_POLL_MS = 1500;

/** The client-visible session status. */
export type PyrightLspClientStatus = "off" | "starting" | "ready" | "unavailable";

// ── Helpers ──────────────────────────────────────────────────────────

/** Decode a file slug (base64url — lib/scripts.ts slugify) back to the
 *  file name, so the hook can run the SAME language mapping the routes
 *  do without a new prop. Returns "" on any decode failure. */
function fileNameFromFileSlug(fileSlug: string): string {
    try {
        // base64url → base64 (+ padding).
        const b64 = fileSlug.replace(/-/g, "+").replace(/_/g, "/");
        const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
        // Latin-1 bytes → UTF-8 text.
        const bytes = Uint8Array.from(bin, (c) => c.charCodeAt(0));
        return new TextDecoder().decode(bytes);
    } catch {
        return "";
    }
}

/** The server-toggle gate: which language owns the current file under the
 *  user's server toggles, plus the wire form of the disabled ids. */
function computeServerGate(fileSlug: string): {
    language: LspLanguageId;
    /** True when the file's language has NO server (non-LSP file, or
     *  its group / the js→typescript pairing is switched off). */
    dark: boolean;
    lspOff: string[] | undefined;
} {
    // The cached settings read (cheap).
    const settings = loadSettings();
    // The disabled ids on the wire.
    const lspOff = lspOffFromSettings(settings).lspOff;
    // The toggles the shared mapping consumes.
    const toggles = togglesFromLspOff(lspOff);
    // The language WITH the toggles applied.
    const language = lspLanguageForFile(fileNameFromFileSlug(fileSlug), toggles);
    return {language, dark: language === null, lspOff};
}

// ── The hook ─────────────────────────────────────────────────────────

/** The hook's inputs. */
export interface UsePyrightLspOptions {
    /** True only for LSP-supported files with a real (folder, file) identity. */
    enabled: boolean;
    folderSlug: string;
    fileSlug: string;
    /** The CURRENT buffer (pass the deferred value in edit mode). */
    content: string;
    /** The configured interpreter (keys / restarts the server instance). */
    interpreter?: string | null;
}

/** The session surface the editor consumes. */
export interface PyrightLspSession {
    /** "off" (no server for this file), "starting", "ready", "unavailable". */
    status: PyrightLspClientStatus;
    /** The latest typed hover (anchored to its request line). */
    hover: { line: number; title: string; body: string | undefined } | null;
    /** The latest server diagnostics for this file (already merged by the caller). */
    diagnostics: LspDiagnosticRow[];
    /** The document's flat LSP symbol outline — fetched once per
     *  document; the goto-symbol palette's extension point. */
    documentSymbols: LspDocumentSymbolRow[];
    /** Debounced hover request at a 1-based (line, col). */
    requestHover: (line: number, col: number) => void;
    /** Immediate F12 definition lookup. */
    definitionAt: (line: number, col: number) => Promise<LspDefinitionResult | null>;
    /** Immediate ⇧F12 references lookup. */
    referencesAt: (line: number, col: number) => Promise<ReferenceHit[]>;
    /** Immediate F2 prepare probe. */
    renamePrepareAt: (line: number, col: number) => Promise<LspRenamePrepare | null>;
    /** Immediate F2 apply (exact-edit preview). */
    renameApplyAt: (line: number, col: number, newName: string) => Promise<LspRenamePreview | null>;
}

/** The Pyright session for the currently open document. */
export function usePyrightLsp(options: UsePyrightLspOptions): PyrightLspSession {
    // Destructure the inputs.
    const {enabled, folderSlug, fileSlug, content, interpreter} = options;

    // ── State (only what must paint) ─────────────────────────────────
    // The session status.
    const [status, setStatus] = React.useState<PyrightLspClientStatus>("off");
    // The latest hover card (with its anchor line).
    const [hover, setHover] = React.useState<{ line: number; title: string; body: string | undefined } | null>(null);
    // The latest diagnostics rows.
    const [diagnostics, setDiagnostics] = React.useState<LspDiagnosticRow[]>([]);
    // The document's flat symbol outline.
    const [documentSymbols, setDocumentSymbols] = React.useState<LspDocumentSymbolRow[]>([]);

    // ── The server-toggle gate ─────────────────────────────
    // Recomputed every render (loadSettings is a cached read) so a
    // settings flip applies on the next render; the async paths read
    // the ref, so they never see a stale gate.
    const gate = computeServerGate(fileSlug);
    const gateRef = React.useRef(gate);
    gateRef.current = gate;

    // ── Refs (everything the async paths must read fresh) ────────────
    // The availability latch: true once a sync succeeded; false after an
    // unavailable answer (never re-probed until the interpreter changes).
    const availableRef = React.useRef(false);
    // The buffer mirror (hover requests must send the CURRENT text).
    const contentRef = React.useRef(content);
    // The interpreter mirror (fallback-latch reset detection).
    const interpreterRef = React.useRef(interpreter);
    // The hover sequence number (stale response dropping).
    const hoverSeqRef = React.useRef(0);
    // The last diagnostics version seen (re-render only on change).
    const diagVersionRef = React.useRef(-1);
    // The last server generation seen (— restart detection).
    const generationRef = React.useRef(-1);
    // Consecutive sync failures — see the debouncer's streak latch.
    const unavailableStreakRef = React.useRef(0);
    // The previous (folder, file) — the close-on-switch source.
    const prevDocRef = React.useRef<{ folder: string; file: string } | null>(null);

    // Keep the mirrors fresh on every render (no effect needed).
    contentRef.current = content;
    interpreterRef.current = interpreter;

    // ── The document-sync debouncer ──────────────────────────────────
    // Created once; its closure reads the refs, so it never goes stale.
    const docSyncDebouncer = React.useMemo(
        () =>
            createLspDebouncer<{ folder: string; file: string; content: string; interpreter: string | null }>({
                delayMs: DOCUMENT_SYNC_DELAY_MS,
                maxWaitMs: DOCUMENT_SYNC_MAX_WAIT_MS,
                onFlush: (payload) => {
                    // The post (fire-and-forget; the response updates the latch).
                    // TRANSIENT-FAILURE STREAK: postLspDocument answers
                    // false BOTH for "server not installed" AND for a transport
                    // failure — one network blip (dev-server restart, offline
                    // moment) used to latch the fallback "unavailable" FOREVER
                    // (until the interpreter changed). The latch now needs two
                    // consecutive failures; any success resets the streak, so a
                    // blip costs at most one dropped sync.
                    void postLspDocument({...payload, lspOff: gateRef.current.lspOff})
                        .then((ok) => {
                            // An unavailable answer latches the fallback (unless the
                            // interpreter changed since the request — retry then).
                            if (!ok && interpreterRef.current === payload.interpreter) {
                                unavailableStreakRef.current += 1;
                                if (unavailableStreakRef.current >= 2) {
                                    availableRef.current = false;
                                    setStatus("unavailable");
                                }
                                return;
                            }
                            // Usable (or the interpreter changed → a new attempt is
                            // legitimate) — latch ready and reset the streak.
                            unavailableStreakRef.current = 0;
                            availableRef.current = ok;
                            setStatus(ok ? "ready" : "unavailable");
                        })
                        .catch(() => {
                            /* transport-level failure — one blip must not latch the
                             * permanent fallback; the next content change retries. */
                        });
                },
            }),
        []
    );

    // ── The hover debouncer ──────────────────────────────────────────
    // Created once; reads the slugs + mirrors at flush time.
    const hoverDebouncer = React.useMemo(
        () =>
            createLspDebouncer<{ line: number; col: number }>({
                delayMs: HOVER_DELAY_MS,
                maxWaitMs: HOVER_MAX_WAIT_MS,
                onFlush: (payload) => {
                    // The fallback path never sends requests.
                    if (!availableRef.current) return;
                    // Claim a sequence number for this request.
                    const seq = ++hoverSeqRef.current;
                    // The request (the current buffer, not a stale one).
                    void fetchLspHover({
                        folder: folderSlug,
                        file: fileSlug,
                        content: contentRef.current,
                        line: payload.line,
                        col: payload.col,
                        interpreter: interpreterRef.current,
                        lspOff: gateRef.current.lspOff,
                    }).then((card: LspHoverCard | null) => {
                        // A newer hover superseded this one — drop the answer.
                        if (seq !== hoverSeqRef.current) return;
                        // An unavailable answer latches the fallback.
                        if (!card && !availableRef.current) return;
                        // The card (null clears a stale one).
                        setHover(card ? {line: payload.line, title: card.title, body: card.body} : null);
                    });
                },
            }),
        [folderSlug, fileSlug]
    );

    // ── WARM BACKGROUND START - the server used to spawn the
    // sidecar only when the first document synced (didOpen), so the
    // FIRST diagnostics/hover of a session paid the full spawn + index
    // cost. One fire-and-forget POST at hook mount warms the server;
    // the on-demand path is unchanged (a cold/failed warm is just a
    // no-op for it). The disabled server groups ride along —
    // the warm skips them.
    React.useEffect(() => {
        if (!enabled) return;
        void (async () => {
            try {
                await fetch("/api/lsp/warm", {
                    method: "POST",
                    headers: {"Content-Type": "application/json"},
                    body: JSON.stringify({lspOff: gateRef.current.lspOff ?? []}),
                });
            } catch {
                /* best-effort - the on-demand path retries */
            }
        })();
    }, [enabled]);

    // ── Document lifecycle: open / change / close ────────────────────
    React.useEffect(() => {
        // Not an LSP file — or its server group is OFF —
        // everything off (no posts: the server never spawns).
        if (!enabled || !folderSlug || !fileSlug || gate.dark) {
            // Normalize the status.
            setStatus("off");
            // Drop pending syncs + hovers.
            docSyncDebouncer.cancel();
            hoverDebouncer.cancel();
            // Clear the visible state.
            setHover(null);
            setDiagnostics([]);
            setDocumentSymbols([]);
            diagVersionRef.current = -1;
            generationRef.current = -1;
            // Forget the previous document.
            prevDocRef.current = null;
            return;
        }

        // A FILE SWITCH: close the previous document on the server.
        const prev = prevDocRef.current;
        if (prev && (prev.folder !== folderSlug || prev.file !== fileSlug)) {
            // Fire-and-forget close (the old uri's diagnostics die with it).
            void postLspDocument({folder: prev.folder, file: prev.file, close: true, lspOff: gateRef.current.lspOff});
            // Clear the per-file state immediately.
            setHover(null);
            setDiagnostics([]);
            setDocumentSymbols([]);
            diagVersionRef.current = -1;
        }
        // Remember the current document for the next switch.
        prevDocRef.current = {folder: folderSlug, file: fileSlug};

        // An interpreter CHANGE is handled by the dependency array: the
        // debouncer receives a payload carrying the NEW interpreter, the
        // server restarts against it, and the sync response re-latches the
        // availability below.

        // Entering "starting" until the first sync answers.
        setStatus((s) => (s === "ready" || s === "unavailable" ? s : "starting"));

        // The cleanup: cancel pending work — this effect only re-runs on an
        // identity change (file / interpreter / gate) or unmount, so the
        // cancel never lands mid-typing (see the content effect below).
        return () => {
            docSyncDebouncer.cancel();
            hoverDebouncer.cancel();
        };
    }, [enabled, folderSlug, fileSlug, gate.dark, interpreter, docSyncDebouncer, hoverDebouncer]);

    // ── CONTENT SYNC — the keystroke half, deliberately its own
    // effect. `content` used to ride the identity effect's dependency
    // array: every keystroke re-ran that effect, whose CLEANUP cancelled
    // the pending sync before the body re-pushed — the cancel-then-push
    // cycle re-anchored the debounce window on every key, defeating the
    // 1500 ms max-wait ceiling: continuous typing starved the server
    // sync indefinitely (the buffer never reached the server until the
    // user paused). With the split, a keystroke only PUSHES; the
    // debouncer's own max-wait now guarantees a flush mid-roll.
    React.useEffect(() => {
        // Same gate as the identity effect.
        if (!enabled || !folderSlug || !fileSlug || gate.dark) return;
        // didOpen on first sight / didChange on every edit — debounced,
        // latest-wins, max-wait capped.
        docSyncDebouncer.push({folder: folderSlug, file: fileSlug, content, interpreter: interpreter ?? null});
    }, [enabled, folderSlug, fileSlug, gate.dark, content, interpreter, docSyncDebouncer]);

    // ── Unmount: close the document on the server ────────────────────
    React.useEffect(() => {
        // Capture the identity for the cleanup.
        const doc = {folder: folderSlug, file: fileSlug};
        return () => {
            // Only close what we opened.
            if (doc.folder && doc.file && !gateRef.current.dark) {
                // Fire-and-forget close.
                void postLspDocument({folder: doc.folder, file: doc.file, close: true, lspOff: gateRef.current.lspOff});
            }
        };
    }, [folderSlug, fileSlug]);

    // ── Diagnostics: SSE PUSH first, poll as the fallback ────────────
    // The push contract: ONE long-lived connection to
    // /api/lsp/diagnostics/stream per open file; the server watches the
    // diagnostics cache and pushes an event the moment it moves
    // (≤250 ms later) — fresher squiggles at strictly fewer requests
    // than the old 1.5 s poll. The stream self-closes every 5 minutes
    // and the client reconnects (the initial snapshot heals any
    // missed batch); when the stream cannot be established at all
    // (offline route, an old deployment, the JSON "off" answer), the
    // effect degrades to the ORIGINAL poll loop unchanged.
    React.useEffect(() => {
        // Only stream/poll while usable (and the server group is on).
        if (!enabled || !folderSlug || !fileSlug || gate.dark || status !== "ready") return;
        /* ── DEFER UNTIL SAVE (Settings → Editor → Language servers →
         * "Defer type-check diagnostics until save") — while on, the
         * ACTIVE file's diagnostics batches park in `pendingResult` and
         * only publish on the editor's save event (praxam:file-saved).
         * Files other than this one behave as before: each mounted hook
         * instance only ever holds back its OWN document's batches, and a
         * save flushes only the document it belongs to (detail match). */
        let pendingResult: {diagnostics: LspDiagnosticRow[]; version: number; generation: number} | null = null;
        // The immediate applicator — the original poll handler semantics
        // (generation re-sync, version gate, state, event-bus relay).
        const applyNow = (result: {diagnostics: LspDiagnosticRow[]; version: number; generation: number}) => {
            // A GENERATION jump: the server restarted under us.
            // Re-sync the current buffer (the new child lost it) and
            // force the rows past the version gate below — the old
            // server's cached rows must not linger.
            if (result.generation !== generationRef.current) {
                generationRef.current = result.generation;
                void postLspDocument({
                    folder: folderSlug,
                    file: fileSlug,
                    content: contentRef.current,
                    interpreter: interpreterRef.current,
                    lspOff: gateRef.current.lspOff,
                }).catch(() => {
                    /* re-sync failed — the next event's generation check retries */
                });
                diagVersionRef.current = -1;
            }
            // An empty batch with version 0 = nothing published yet.
            if (result.version === 0 && result.diagnostics.length === 0) return;
            // Re-render only when the version moved.
            if (result.version === diagVersionRef.current) return;
            // Remember the version.
            diagVersionRef.current = result.version;
            // Store the rows.
            setDiagnostics(result.diagnostics);
            // Relay to the Problems panel through the app's event bus.
            try {
                window.dispatchEvent(
                    new CustomEvent("praxam:lsp-diagnostics", {
                        detail: {folderSlug, fileSlug, diagnostics: result.diagnostics},
                    })
                );
            } catch {
                /* no window — nothing to relay to */
            }
        };
        // The batch applicator — shared by the stream events and the
        // fallback poll: while defer-until-save is on the batch parks
        // (latest wins); turning it off flushes any parked batch first.
        const applyResult = (result: {diagnostics: LspDiagnosticRow[]; version: number; generation: number} | null) => {
            // No answer — keep the previous rows.
            if (!result) return;
            // Read the setting FRESH per batch — loadSettings is a cached
            // localStorage read, so a mid-session toggle applies to the
            // very next pushed event without a reload or a resubscribe.
            if (loadSettings().pyrightDeferUntilSave === true) {
                pendingResult = result;
                return;
            }
            if (pendingResult) {
                // The setting just flipped off — publish the parked batch
                // (the version gate inside applyNow drops it if the fresh
                // batch is already newer).
                const parked = pendingResult;
                pendingResult = null;
                applyNow(parked);
            }
            applyNow(result);
        };
        // The save-event flush — the editor broadcasts praxam:file-saved
        // (detail: {folder, fileSlug}) after every successful write; when
        // it is THIS document's save, the parked batch publishes.
        const onFileSaved = (e: Event) => {
            if (!pendingResult) return;
            const detail = (e as CustomEvent).detail as {folder?: string; fileSlug?: string} | undefined;
            if (detail && (detail.folder !== folderSlug || detail.fileSlug !== fileSlug)) {
                // A different file's save — this document's parked batch
                // stays held (files other than the active one behave as
                // before).
                return;
            }
            const parked = pendingResult;
            pendingResult = null;
            applyNow(parked);
        };
        try {
            window.addEventListener("praxam:file-saved", onFileSaved);
        } catch {
            /* no window — nothing to flush on */
        }
        // Validate one parsed stream payload into the rows the
        // applicator takes (the fetchLspDiagnostics validation,
        // applied to the push frames).
        const validatePayload = (data: Record<string, unknown> | null): {diagnostics: LspDiagnosticRow[]; version: number; generation: number} | null => {
            if (!data || typeof data !== "object") return null;
            const raw = Array.isArray(data.diagnostics) ? data.diagnostics : [];
            const diagnostics: LspDiagnosticRow[] = [];
            for (const d of raw) {
                // Row validation.
                if (!d || typeof d !== "object") continue;
                const r = d as Record<string, unknown>;
                const line = Number(r.line);
                if (!Number.isFinite(line) || line < 1) continue;
                if (typeof r.message !== "string" || !r.message) continue;
                // The severity bucket.
                const severity = r.severity === "error" || r.severity === "warning" ? r.severity : "info";
                // The col when present.
                const colNum = Number(r.col);
                diagnostics.push({
                    line,
                    col: Number.isFinite(colNum) && colNum >= 1 ? colNum : undefined,
                    severity,
                    message: r.message,
                });
            }
            // The answer (generation: the server's restart counter).
            return {diagnostics, version: Number(data.version) || 0, generation: Number(data.generation) || 0};
        };
        // The fallback poll timer (null until the stream gives up).
        let pollTimer: ReturnType<typeof setInterval> | null = null;
        // The original pull loop, verbatim — armed only when the
        // stream cannot serve this document.
        const startPolling = () => {
            if (pollTimer !== null) return;
            pollTimer = setInterval(() => {
                // The pull.
                void fetchLspDiagnostics(folderSlug, fileSlug, undefined, gateRef.current.lspOff)
                    .then(applyResult)
                    .catch(() => {
                        /* transport failure mid-poll — keep the previous rows and
                         * let the next tick retry (an unhandled rejection per poll
                         * used to spam the console while the LSP route was down). */
                    });
            }, DIAGNOSTICS_POLL_MS);
        };
        // The stream lifecycle.
        let cancelled = false;
        let controller = new AbortController();
        // A settings save may flip a server toggle (lspOff) — the
        // stream's dispatch was chosen at connect time, so force a
        // reconnect to pick the new gate up (the poll read it live).
        // The listener aborts the CURRENT attempt AND spins a fresh
        // controller: an aborted-only signal would make the loop's catch
        // read `signal.aborted` as a teardown and return, leaving the
        // stream dead until the next file switch (a mid-session toggle
        // then never reached the server). With the fresh controller the
        // loop's next attempt reconnects under the new gate.
        const onSettingsSaved = () => {
            if (cancelled) return;
            controller.abort();
            controller = new AbortController();
        };
        try {
            window.addEventListener("praxam:settings-saved", onSettingsSaved);
        } catch {
            /* no window — the stream simply runs to its deadline */
        }
        void (async () => {
            // Immediate-failure budget: two consecutive refusals in a
            // row stop the stream attempts (the poll takes over for
            // the rest of this effect's lifetime).
            let quickFailures = 0;
            while (!cancelled) {
                try {
                    // The disabled server ids ride along.
                    const off = gateRef.current.lspOff?.length ? `&lspOff=${encodeURIComponent(gateRef.current.lspOff.join(","))}` : "";
                    // One stream attempt.
                    const res = await fetch(`/api/lsp/diagnostics/stream?folder=${encodeURIComponent(folderSlug)}&file=${encodeURIComponent(fileSlug)}${off}`, {signal: controller.signal});
                    // The JSON "off/none" answers (or a dead route) — the
                    // poll loop owns those honestly.
                    const ct = res.headers.get("content-type") ?? "";
                    if (!res.ok || !res.body || !ct.includes("text/event-stream")) {
                        startPolling();
                        return;
                    }
                    quickFailures = 0;
                    // The SSE reader loop (the same framing every other
                    // consumer in the app uses — data: frames split on \n\n).
                    const reader = res.body.getReader();
                    const decoder = new TextDecoder();
                    let buffer = "";
                    while (true) {
                        const {done, value} = await reader.read();
                        if (done) break;
                        buffer += decoder.decode(value, {stream: true});
                        const parts = buffer.split("\n\n");
                        buffer = parts.pop() ?? "";
                        for (const part of parts) {
                            for (const line of part.split("\n")) {
                                if (!line.startsWith("data: ")) continue;
                                try {
                                    applyResult(validatePayload(JSON.parse(line.slice(6))));
                                } catch {
                                    /* malformed frame — the next event re-syncs */
                                }
                            }
                        }
                    }
                    // The stream ended (the 5-minute deadline or a server
                    // close) — reconnect after a breath unless shutting down.
                    if (cancelled) return;
                    await new Promise((r) => setTimeout(r, 750));
                } catch {
                    // Teardown (unmount / file switch) — stop for good
                    // (cancelled was set first; a settings-save abort
                    // already replaced the controller with a fresh one).
                    if (cancelled) return;
                    // A refused/broken stream: retry once, then poll.
                    quickFailures += 1;
                    if (quickFailures >= 2) {
                        startPolling();
                        return;
                    }
                    await new Promise((r) => setTimeout(r, 1200));
                }
            }
        })();
        // Stop everything when the file changes / unmounts.
        return () => {
            cancelled = true;
            controller.abort();
            try {
                window.removeEventListener("praxam:settings-saved", onSettingsSaved);
            } catch {
                /* no window — nothing to remove */
            }
            try {
                window.removeEventListener("praxam:file-saved", onFileSaved);
            } catch {
                /* no window — nothing to remove */
            }
            if (pollTimer !== null) clearInterval(pollTimer);
        };
    }, [enabled, folderSlug, fileSlug, gate.dark, status]);
    // ── Document symbols — fetched once per document ───────────
    // The goto-symbol palette still reads its regex outline; this state
    // is the ready-made LSP-grade replacement (wiring the palette is a
    // deliberate extension point — see /api/lsp/symbols). One fetch per
    // document identity: symbols are computed from the BUFFER, which a
    // server restart does not change — no per-keystroke refetch.
    React.useEffect(() => {
        // Only fetch once a session is usable for this document.
        if (!enabled || !folderSlug || !fileSlug || gate.dark || status !== "ready") return;
        // One fetch per (folder, file) — cancelled on switch.
        let cancelled = false;
        void fetchLspDocumentSymbols({
            folder: folderSlug,
            file: fileSlug,
            content: contentRef.current,
            lspOff: gateRef.current.lspOff,
        }).then((rows) => {
            if (!cancelled) setDocumentSymbols(rows ?? []);
        });
        return () => {
            cancelled = true;
        };
    }, [enabled, folderSlug, fileSlug, gate.dark, status]);

    // ── The imperative surface ───────────────────────────────────────
    // Debounced hover request.
    const requestHover = React.useCallback(
        (line: number, col: number) => {
            // The fallback path never fires requests.
            if (!availableRef.current) return;
            // Queue the debounced request.
            hoverDebouncer.push({line, col});
        },
        [hoverDebouncer]
    );

    // Immediate F12 definition.
    const definitionAt = React.useCallback(
        async (line: number, col: number): Promise<LspDefinitionResult | null> => {
            // The fallback answer.
            if (!availableRef.current) return null;
            // The direct call.
            return fetchLspDefinition({
                folder: folderSlug,
                file: fileSlug,
                content: contentRef.current,
                line,
                col,
                interpreter: interpreterRef.current,
                lspOff: gateRef.current.lspOff,
            });
        },
        [folderSlug, fileSlug]
    );

    // Immediate ⇧F12 references.
    const referencesAt = React.useCallback(
        async (line: number, col: number): Promise<ReferenceHit[]> => {
            // The fallback answer.
            if (!availableRef.current) return [];
            // The direct call.
            return fetchLspReferences({
                folder: folderSlug,
                file: fileSlug,
                content: contentRef.current,
                line,
                col,
                interpreter: interpreterRef.current,
                lspOff: gateRef.current.lspOff,
            });
        },
        [folderSlug, fileSlug]
    );

    // Immediate F2 prepare probe.
    const renamePrepareAt = React.useCallback(
        async (line: number, col: number): Promise<LspRenamePrepare | null> => {
            // The fallback answer.
            if (!availableRef.current) return null;
            // The direct call.
            return fetchLspRenamePrepare({
                folder: folderSlug,
                file: fileSlug,
                content: contentRef.current,
                line,
                col,
                interpreter: interpreterRef.current,
                lspOff: gateRef.current.lspOff,
            });
        },
        [folderSlug, fileSlug]
    );

    // Immediate F2 apply.
    const renameApplyAt = React.useCallback(
        async (line: number, col: number, newName: string): Promise<LspRenamePreview | null> => {
            // The fallback answer.
            if (!availableRef.current) return null;
            // The direct call.
            return fetchLspRenameApply(
                {
                    folder: folderSlug,
                    file: fileSlug,
                    content: contentRef.current,
                    line,
                    col,
                    interpreter: interpreterRef.current,
                    lspOff: gateRef.current.lspOff,
                },
                newName
            );
        },
        [folderSlug, fileSlug]
    );

    // The session surface.
    return {status, hover, diagnostics, documentSymbols, requestHover, definitionAt, referencesAt, renamePrepareAt, renameApplyAt};
}
