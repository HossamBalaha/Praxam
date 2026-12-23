/**
 * lsp-sidecar.ts — the GENERIC language-server sidecar (parity item:
 * "a generic LSP adapter behind the same pipe").
 *
 * Where pyright-lsp.ts is a PYRIGHT-specialized manager (interpreter
 * binding, node_modules entry probing, $APP_PYRIGHT_PATH), this
 * module speaks the SAME wire protocol (JSON-RPC over stdio via
 * lsp-jsonrpc) for ANY stdio LSP server. The server set lives in
 * lsp-server-registry.ts; v0.4.0 ships:
 *
 *   go         → gopls                    (spawn: gopls)
 *   ts/tsx/js  → tsserver via             (spawn: typescript-language-server
 *                typescript-language-server  --stdio; the npm wrapper
 *                                         around tsserver)
 *   rust       → rust-analyzer            (spawn: rust-analyzer)
 *
 * A server is AUTO-DETECTED: the spawn candidate list is probed with
 * `--version`; a missing server reports status "unavailable" with its
 * install hint (the UI degrades to the built-in regex features, same
 * as an absent pyright).
 *
 * Safety invariants (mirroring pyright-lsp, unit-tested against a
 * mock server):
 *   - No shell anywhere (spawn with argv arrays only).
 *   - stdio detached into the child; the child DIES with the Praxam
 *     server (kill hooks on process exit/SIGINT/SIGTERM).
 *   - Request/response correlation by id with per-request timeout;
 *     initialize has its own longer handshake timeout.
 *   - Full-text didOpen/didChange sync — one in-flight document state
 *     per uri; the coalescing window matches pyright's (120ms).
 *   - Crash auto-restart with backoff (max 3) then "unavailable".
 *
 * One manager per server id, pinned on globalThis (HMR-proof), same
 * pattern as getPyrightLspManager.
 */
import {spawn, type ChildProcess} from "node:child_process";
import crypto from "node:crypto";
import fsp from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {fileURLToPath, pathToFileURL} from "node:url";
import {encodeLspMessage, LspMessageDecoder} from "@/lib/lsp-jsonrpc";

/** One server the registry can run. */
export interface LspServerSpec {
    id: string;
    /** File extensions (lowercase, WITH dot) this server owns. */
    extensions: string[];
    /** Human label for the UI. */
    label: string;
    /** Install hint shown when the server is unavailable. */
    installHint: string;
    /** Spawn candidates, tried in order (argv arrays, NO shell). */
    commands: string[][];
    /** initializeOptions merged into the initialize request (optional). */
    initOptions?: Record<string, unknown>;
    /** The language id sent as textDocument/languageId. */
    languageId: string;
    /** PER-SERVER MEMORY BUDGET (MiB, optional) — the crash-budgeted
     *  sidecar contract: node-based servers enforce it through
     *  NODE_OPTIONS --max-old-space-size; Go servers through
     *  GOMEMLIMIT (a soft limit the runtime trims toward); servers
     *  without a supported mechanism (rust-analyzer) stay
     *  UNENFORCED — the auto-restart backoff owns their recovery. */
    memoryBudgetMb?: number;
    /** True when the server is a NODE program (the memory budget rides
     *  NODE_OPTIONS). Set by the registry per server. */
    nodeBased?: boolean;
}

export type SidecarState =
    | "stopped"
    | "starting"
    | "running"
    | "unavailable"
    | "failed";

export interface SidecarStatus {
    state: SidecarState;
    reason: string | null;
    serverVersion: string | null;
    /** Monotonic per-manager counter — bumped on every child exit and
     *  every successful restart. Clients detect a jump and re-sync their
     *  documents (a restarted server lost every buffer it held). */
    generation: number;
}

interface PendingRequest {
    resolve: (value: unknown) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
}

interface DocState {
    text: string;
    /** Generation bumped on every change; async syncs read it once. */
    open: boolean;
}

const DEFAULT_INIT_TIMEOUT_MS = 15_000;
const DEFAULT_REQUEST_TIMEOUT_MS = 5_000;
const DEFAULT_COALESCE_MS = 120;
const DEFAULT_BACKOFF_MS = 2_000;
const MAX_AUTO_RESTARTS = 3;

/** Probe result cache. In-memory L1 below; successes ALSO persist to a
 *  JSON file (L2) so a cold process start does not re-spawn every
 *  `--version` probe. Failures stay memory-only with a short TTL
 *  so a just-installed server is picked up quickly. */
const PROBE_TTL_MS = 30_000;
/** A successful probe is trusted for 24h (and persisted across starts). */
const PROBE_OK_TTL_MS = 24 * 60 * 60 * 1000;
/** Persisted entries cap — the file stays bounded (oldest dropped). */
const PROBE_CACHE_MAX_ENTRIES = 128;

/** The default persisted probe-cache location. The app keeps no other
 *  machine-level server cache dir, so the OS temp dir is the documented
 *  home (see local-history's praxam-local-history for the convention). */
function defaultProbeCacheFile(): string {
    return path.join(os.tmpdir(), "praxam-lsp-probe-cache.json");
}

/** One persisted probe entry (same shape in memory and on disk). */
interface ProbeCacheEntry {
    ok: boolean;
    /** Epoch ms of the probe that produced this entry. */
    at: number;
}

/** The persisted cache's key: server id + full command + PATH hash —
 *  a probe result is only valid for the exact spawn candidate it tested
 *  under the PATH it was found on. Exported for unit tests. */
export function probeCacheKey(id: string, cmd: string[], envPath: string): string {
    const pathHash = crypto.createHash("sha256").update(envPath).digest("hex").slice(0, 16);
    return `${id}|${cmd.join(" ")}|${pathHash}`;
}

/** Read the persisted probe cache ({} on any failure — a missing,
 *  corrupt or oversized file is simply a cold cache). Exported for
 *  unit tests; production callers go through probeCommandForTests/probeCommand. */
export async function readPersistedProbeCache(file: string): Promise<Record<string, ProbeCacheEntry>> {
    try {
        const raw = await fsp.readFile(file, "utf-8");
        // Bound the file we are willing to parse (the cap below keeps
        // legit files far under this).
        if (raw.length > 512 * 1024) return {};
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
        // Keep only well-shaped entries.
        const out: Record<string, ProbeCacheEntry> = {};
        for (const [key, value] of Object.entries(parsed)) {
            const v = value as { ok?: unknown; at?: unknown } | null;
            if (v && typeof v === "object" && typeof v.ok === "boolean" && typeof v.at === "number") {
                out[key] = {ok: v.ok, at: v.at};
            }
        }
        return out;
    } catch {
        return {};
    }
}

/** Atomically persist the probe cache (temp file + rename, guarded,
 *  size-capped: beyond PROBE_CACHE_MAX_ENTRIES the OLDEST entries drop).
 *  Exported for unit tests. */
export async function writePersistedProbeCache(file: string, entries: Record<string, ProbeCacheEntry>): Promise<void> {
    try {
        // Cap: keep the newest entries by probe time.
        let capped = entries;
        const keys = Object.keys(entries);
        if (keys.length > PROBE_CACHE_MAX_ENTRIES) {
            capped = {};
            const ordered = keys.sort((a, b) => entries[b]!.at - entries[a]!.at).slice(0, PROBE_CACHE_MAX_ENTRIES);
            for (const key of ordered) capped[key] = entries[key]!;
        }
        const tmp = `${file}.${process.pid}.${Date.now()}.tmp`;
        await fsp.writeFile(tmp, JSON.stringify(capped), "utf-8");
        await fsp.rename(tmp, file);
    } catch {
        /* best-effort — a read-only temp dir must never break probing */
    }
}

/** Test/ops tunables (defaults mirror the constants above). */
export interface SidecarTunables {
    initTimeoutMs?: number;
    backoffMs?: number;
}

export class GenericSidecarManager {
    private readonly spec: LspServerSpec;
    private readonly initTimeoutMs: number = DEFAULT_INIT_TIMEOUT_MS;
    private readonly backoffMs: number = DEFAULT_BACKOFF_MS;
    private state: SidecarState = "stopped";
    private stateReason: string | null = null;
    private serverVersion: string | null = null;
    private child: ChildProcess | null = null;
    private nextId = 1;
    private readonly pending = new Map<number, PendingRequest>();
    private readonly docs = new Map<string, DocState>();
    /** uri → latest publishDiagnostics array. */
    private readonly diagnostics = new Map<string, unknown[]>();
    private restarts = 0;
    // AUTO-RESTART HANDLE — the crash-restart setTimeout used to be
    // fire-and-forget, so shutdown() had nothing to cancel: a pending
    // restart fired AFTER an explicit stop and respawned the server.
    // The handle lives here so the stop path can clearTimeout it.
    private restartTimer: ReturnType<typeof setTimeout> | null = null;
    private starting: Promise<boolean> | null = null;
    private exitHooked = false;
    /** Monotonic: bumped on every child exit and successful restart. */
    private generation = 0;
    /** Per-uri publish counter (monotonic for the whole manager life —
     *  NOT reset on child exit; the generation component of
     *  diagnosticsVersion() carries the restart signal). */
    private readonly diagnosticsVersions = new Map<string, number>();
    /** Coalesced didChange flush timer per uri. */
    private readonly changeTimers = new Map<string, ReturnType<typeof setTimeout>>();
    /** L1 probe cache: cacheKey → {ok, at}. */
    private static probeCache = new Map<string, ProbeCacheEntry>();
    /** L2 mirror (the persisted file's content), loaded lazily once. */
    private static persistedProbeCache: Record<string, ProbeCacheEntry> | null = null;
    /** The persisted cache file (test-overridable). */
    private static probeCacheFile: string | null = null;

    constructor(spec: LspServerSpec, tunables?: SidecarTunables) {
        this.spec = spec;
        if (typeof tunables?.initTimeoutMs === "number" && tunables.initTimeoutMs > 0) {
            this.initTimeoutMs = tunables.initTimeoutMs;
        }
        if (typeof tunables?.backoffMs === "number" && tunables.backoffMs >= 0) {
            this.backoffMs = tunables.backoffMs;
        }
    }

    // ── availability probe (spawn `--version`; negative results cached) ──
    /** The probe command, public for tests + diagnostics: runs the
     *  `--version` probe through the L1/L2 cache. */
    public static async probeCommandForTests(cmd: string[], id: string): Promise<boolean> {
        return GenericSidecarManager.probeCommand(cmd, id);
    }

    private static async probeCommand(cmd: string[], id: string): Promise<boolean> {
        const key = probeCacheKey(id, cmd, process.env.PATH ?? "");
        const now = Date.now();
        const cached = GenericSidecarManager.probeCache.get(key);
        if (cached && now - cached.at < (cached.ok ? PROBE_OK_TTL_MS : PROBE_TTL_MS)) return cached.ok;
        // L1 miss → the persisted L2 file (cold-start recovery).
        if (GenericSidecarManager.persistedProbeCache === null) {
            GenericSidecarManager.persistedProbeCache = await readPersistedProbeCache(
                GenericSidecarManager.probeCacheFile ?? defaultProbeCacheFile()
            );
        }
        const persisted = GenericSidecarManager.persistedProbeCache[key];
        if (persisted && now - persisted.at < PROBE_OK_TTL_MS && persisted.ok) {
            // Promote to L1 with a refreshed timestamp.
            GenericSidecarManager.probeCache.set(key, {ok: true, at: now});
            return true;
        }
        const ok = await new Promise<boolean>((resolve) => {
            try {
                const c = spawn(cmd[0], [...cmd.slice(1), "--version"], {stdio: ["ignore", "ignore", "ignore"]});
                const done = (v: boolean) => {
                    try { c.kill("SIGKILL"); } catch { /* already gone */ }
                    resolve(v);
                };
                c.on("error", () => done(false));
                c.on("exit", () => done(true)); // --version semantics vary; a clean spawn is enough
                setTimeout(() => done(true), 1_500); // spawned fine — don't wait for output
            } catch {
                resolve(false);
            }
        });
        GenericSidecarManager.probeCache.set(key, {ok, at: Date.now()});
        // Persist successes only (a failure is transient by nature — the
        // user may install the server any moment; keep those memory-only).
        if (ok && GenericSidecarManager.persistedProbeCache !== null) {
            const entries = {...GenericSidecarManager.persistedProbeCache, [key]: {ok, at: Date.now()}};
            GenericSidecarManager.persistedProbeCache = entries;
            await writePersistedProbeCache(
                GenericSidecarManager.probeCacheFile ?? defaultProbeCacheFile(),
                entries
            );
        }
        return ok;
    }

    /** Probe every candidate; null = none spawnable. */
    private async resolveCommand(): Promise<string[] | null> {
        for (const cmd of this.spec.commands) {
            if (await GenericSidecarManager.probeCommand(cmd, this.spec.id)) return cmd;
        }
        return null;
    }

    public status(): SidecarStatus {
        return {
            state: this.state,
            reason: this.stateReason,
            serverVersion: this.serverVersion,
            generation: this.generation,
        };
    }

    /** A monotonic per-uri diagnostics version that ALSO jumps whenever
     *  the server restarts: `generation * 1e6 + perUriPublishCount`.
     *  A client that only compares versions re-renders both on fresh
     *  publishes AND on restarts (whose fresh publish may be identical
     *  rows — or the post-crash empty batch). */
    public diagnosticsVersion(uri: string): number {
        return this.generation * 1_000_000 + (this.diagnosticsVersions.get(uri) ?? 0);
    }

    /** Start (or reuse) the server. Resolves false when unavailable. */
    public async ensure(): Promise<boolean> {
        if (this.state === "running") return true;
        if (this.state === "unavailable") return false;
        if (this.starting) return this.starting;
        this.starting = this.start().finally(() => {
            this.starting = null;
        });
        return this.starting;
    }

    private async start(): Promise<boolean> {
        this.state = "starting";
        this.stateReason = null;
        const cmd = await this.resolveCommand();
        if (!cmd) {
            this.state = "unavailable";
            this.stateReason = `${this.spec.label} is not installed. ${this.spec.installHint}`;
            return false;
        }
        this.hookExitOnce();
        return new Promise<boolean>((resolve) => {
            let child: ChildProcess;
            // PER-SERVER MEMORY LIMITS — the budget from the spec rides the
            // mechanism the server's runtime supports (NODE_OPTIONS for the
            // node-based servers, GOMEMLIMIT for Go); an unsupported server
            // spawns unenforced (the auto-restart backoff owns recovery).
            const limitEnv: Record<string, string> = {};
            if (this.spec.memoryBudgetMb && this.spec.memoryBudgetMb > 0) {
                if (this.spec.nodeBased === true) {
                    const existingNodeOptions = process.env.NODE_OPTIONS ?? "";
                    limitEnv.NODE_OPTIONS = `${existingNodeOptions}${existingNodeOptions ? " " : ""}--max-old-space-size=${this.spec.memoryBudgetMb}`.trim();
                } else if (this.spec.id === "gopls") {
                    limitEnv.GOMEMLIMIT = `${this.spec.memoryBudgetMb}MiB`;
                }
            }
            try {
                child = spawn(cmd[0], cmd.slice(1), {stdio: ["pipe", "pipe", "pipe"], env: {...process.env, ...limitEnv}});
            } catch (err) {
                this.state = "unavailable";
                this.stateReason = `spawn failed: ${(err as Error).message}`;
                resolve(false);
                return;
            }
            this.child = child;
            // A stdin write racing the child's death (a KILL_SERVER
            // crash, shutdown()'s SIGKILL right after the exit
            // notification) fails ASYNCHRONOUSLY — the try/catch in
            // send() only sees synchronous throws, and the socket's
            // 'error' event with no listener rethrows as an uncaught
            // EPIPE. A dead pipe is expected during teardown; the exit
            // handler owns the recovery.
            child.stdin?.on("error", () => {
                /* the pipe died mid-write — nothing to do; onChildExit owns the state */
            });
            const decoder = new LspMessageDecoder();
            let settled = false;
            const failStart = (reason: string) => {
                if (settled) return;
                settled = true;
                this.state = "failed";
                this.stateReason = reason;
                this.failAllPending(reason);
                resolve(false);
            };

            child.on("error", (err) => failStart(`spawn error: ${err.message}`));
            child.on("exit", (code, signal) => {
                this.onChildExit(code, signal);
                if (!settled) failStart(`server exited during startup (code=${code} signal=${signal})`);
            });

            child.stdout?.on("data", (chunk: Buffer) => {
                // Push-based decoding (lsp-jsonrpc): one decoder per
                // child; every complete frame is handled in order.
                for (const msg of decoder.push(chunk)) {
                    this.onMessage(JSON.stringify(msg));
                }
            });
            child.stderr?.on("data", (chunk: Buffer) => {
                // Server chatter is fine; keep the last line for the status reason.
                this.stateReason = chunk.toString("utf8").split("\n").filter(Boolean).pop() ?? this.stateReason;
            });

            // The initialize handshake.
            const initId = this.nextId++;
            const timer = setTimeout(() => failStart(`initialize timed out after ${this.initTimeoutMs}ms`), this.initTimeoutMs);
            this.pending.set(initId, {
                resolve: (value) => {
                    clearTimeout(timer);
                    if (settled) return;
                    settled = true;
                    const info = value as { serverInfo?: { version?: string } } | null;
                    this.serverVersion = info?.serverInfo?.version ?? null;
                    this.state = "running";
                    this.stateReason = null;
                    this.restarts = 0;
                    // A fresh child is a new server generation —
                    // clients re-sync their documents when they see it.
                    this.generation += 1;
                    resolve(true);
                },
                reject: (err) => { clearTimeout(timer); failStart(err.message); },
                timer,
            });
            this.send({
                jsonrpc: "2.0",
                id: initId,
                method: "initialize",
                params: {
                    processId: process.pid,
                    // TURBOPACK — the bare path.resolve(".") made the
                    // static tracer walk the WHOLE project into the server
                    // output; the ignore marker scopes the resolution to
                    // runtime (the CWD the server actually serves from —
                    // the same opt-out scripts.ts uses for SCRIPTS_ROOT).
                    rootUri: pathToFileURL(path.resolve(/*turbopackIgnore: true*/ ".")).href,
                    capabilities: {},
                    ...(this.spec.initOptions ?? {}),
                },
            });
            this.send({jsonrpc: "2.0", method: "initialized", params: {}});
        });
    }

    private hookExitOnce(): void {
        if (this.exitHooked) return;
        this.exitHooked = true;
        const kill = () => { try { this.child?.kill("SIGKILL"); } catch { /* gone */ } };
        process.once("exit", kill);
        process.once("SIGINT", () => { kill(); process.exit(0); });
        process.once("SIGTERM", () => { kill(); process.exit(0); });
    }

    private onChildExit(code: number | null, signal: NodeJS.Signals | null): void {
        this.child = null;
        this.diagnostics.clear();
        this.docs.clear();
        // Every child death is a new generation: the old server's
        // cached diagnostics died with it, and clients must re-render +
        // re-sync even when the restarted server republishes identical rows.
        this.generation += 1;
        if (this.state === "running" && this.restarts < MAX_AUTO_RESTARTS) {
            this.restarts += 1;
            this.state = "stopped";
            // CANCEL any still-pending handle first (a second crash
            // during a pending backoff must not stack two timers), then
            // STORE this one — see the restartTimer field comment.
            if (this.restartTimer !== null) clearTimeout(this.restartTimer);
            this.restartTimer = setTimeout(() => { void this.ensure(); }, this.backoffMs * this.restarts);
            this.stateReason = `server exited (code=${code} signal=${signal}); auto-restart ${this.restarts}/${MAX_AUTO_RESTARTS}`;
            return;
        }
        this.state = this.restarts >= MAX_AUTO_RESTARTS ? "unavailable" : "stopped";
        this.stateReason = `server exited (code=${code} signal=${signal})`;
        this.failAllPending(this.stateReason ?? "server exited");
    }

    private failAllPending(reason: string): void {
        for (const [, p] of this.pending) {
            clearTimeout(p.timer);
            p.reject(new Error(reason));
        }
        this.pending.clear();
    }

    private send(payload: unknown): void {
        if (!this.child?.stdin?.writable) return;
        try {
            this.child.stdin.write(encodeLspMessage(payload));
        } catch {
            /* pipe closed — exit handler takes over */
        }
    }

    private onMessage(text: string): void {
        let msg: { id?: number | string; method?: string; params?: unknown; result?: unknown; error?: { message: string } };
        try {
            msg = JSON.parse(text);
        } catch {
            return; // malformed frame — ignore
        }
        if (typeof msg.id === "number" && (msg.method === undefined)) {
            // A response to one of ours.
            const p = this.pending.get(msg.id);
            if (!p) return;
            this.pending.delete(msg.id);
            clearTimeout(p.timer);
            if (msg.error) p.reject(new Error(msg.error.message));
            else p.resolve(msg.result ?? null);
            return;
        }
        if (msg.method === "textDocument/publishDiagnostics") {
            const params = msg.params as { uri?: string; diagnostics?: unknown[] } | null;
            if (params?.uri) {
                this.diagnostics.set(params.uri, params.diagnostics ?? []);
                // Bump the per-uri publish counter (mirrors pyright-lsp).
                this.diagnosticsVersions.set(params.uri, (this.diagnosticsVersions.get(params.uri) ?? 0) + 1);
            }
            return;
        }
        // Other notifications (window/..., $/...) are ignored.
    }

    /** Correlated request with timeout. */
    private request<T = unknown>(method: string, params: unknown): Promise<T | null> {
        if (this.state !== "running") return Promise.resolve(null);
        const id = this.nextId++;
        return new Promise<T | null>((resolve) => {
            const timer = setTimeout(() => {
                this.pending.delete(id);
                resolve(null); // timeouts degrade to "nothing known" — the UI keeps its fallback
            }, DEFAULT_REQUEST_TIMEOUT_MS);
            this.pending.set(id, {
                resolve: (v) => { clearTimeout(timer); resolve((v ?? null) as T | null); },
                reject: () => { clearTimeout(timer); resolve(null); },
                timer,
            });
            this.send({jsonrpc: "2.0", id, method, params});
        });
    }

    /** Force-sync a document to `text` (didOpen + coalesced didChange).
     *  PUBLIC since /api/lsp/document routes every open/change
     *  for this server's languages straight here (the route-level
     *  language gate guarantees only THIS server's files arrive). */
    public async syncDocument(uri: string, text: string): Promise<void> {
        const existing = this.docs.get(uri);
        if (!existing || !existing.open) {
            this.docs.set(uri, {text, open: true});
            this.send({
                jsonrpc: "2.0",
                method: "textDocument/didOpen",
                params: {
                    textDocument: {uri, languageId: this.spec.languageId, version: 1, text},
                },
            });
            return;
        }
        if (existing.text === text) return;
        existing.text = text;
        const version = Date.now();
        clearTimeout(this.changeTimers.get(uri) ?? undefined);
        this.changeTimers.set(uri, setTimeout(() => {
            this.changeTimers.delete(uri);
            const cur = this.docs.get(uri);
            if (!cur) return;
            this.send({
                jsonrpc: "2.0",
                method: "textDocument/didChange",
                params: {
                    textDocument: {uri, version},
                    contentChanges: [{text: cur.text}],
                },
            });
        }, DEFAULT_COALESCE_MS));
    }

    /** True when the sidecar currently tracks `uri` (an open buffer).
     *  The diagnostics route consults this to avoid overwriting a live
     *  client buffer with the DISK text. */
    public hasDocument(uri: string): boolean {
        return this.docs.has(uri);
    }

    /** Close a document: textDocument/didClose + forget local state
     *  — the mirror of pyright-lsp's closeDocument. Unknown uris
     *  are a no-op (nothing was ever opened here). */
    public closeDocument(uri: string): void {
        // Drop any coalesced change pending for it.
        clearTimeout(this.changeTimers.get(uri) ?? undefined);
        this.changeTimers.delete(uri);
        // Unknown document — nothing to close.
        if (!this.docs.has(uri)) return;
        this.docs.delete(uri);
        this.diagnostics.delete(uri);
        this.diagnosticsVersions.delete(uri);
        // Tell the server (safe on a dead pipe — send() guards).
        this.send({
            jsonrpc: "2.0",
            method: "textDocument/didClose",
            params: {textDocument: {uri}},
        });
    }

    /** textDocument/hover at a 1-based (line, col). */
    public async hover(doc: {uri: string; text: string}, line: number, col: number): Promise<unknown | null> {
        await this.syncDocument(doc.uri, doc.text);
        return this.request("textDocument/hover", {
            textDocument: {uri: doc.uri},
            position: {line: line - 1, character: col - 1},
        });
    }

    /** textDocument/definition. */
    public async definition(doc: {uri: string; text: string}, line: number, col: number): Promise<unknown | null> {
        await this.syncDocument(doc.uri, doc.text);
        return this.request("textDocument/definition", {
            textDocument: {uri: doc.uri},
            position: {line: line - 1, character: col - 1},
        });
    }

    /** textDocument/references (includeDeclaration=false). */
    public async references(doc: {uri: string; text: string}, line: number, col: number): Promise<unknown | null> {
        await this.syncDocument(doc.uri, doc.text);
        return this.request("textDocument/references", {
            textDocument: {uri: doc.uri},
            position: {line: line - 1, character: col - 1},
            context: {includeDeclaration: false},
        });
    }

    /** Latest publishDiagnostics for a uri. `text` is OPTIONAL:
     *  when omitted (or when the sidecar already tracks the uri), the
     *  cached buffer stands — the diagnostics poll must never overwrite
     *  a client-synced buffer with DISK content. A never-synced uri
     *  with text falls back to the didOpen sync. */
    public async getDiagnostics(doc: {uri: string; text?: string}): Promise<unknown[]> {
        if (doc.text !== undefined) await this.syncDocument(doc.uri, doc.text);
        return this.diagnostics.get(doc.uri) ?? [];
    }

    /** textDocument/prepareRename. */
    public async prepareRename(doc: {uri: string; text: string}, line: number, col: number): Promise<unknown | null> {
        await this.syncDocument(doc.uri, doc.text);
        return this.request("textDocument/prepareRename", {
            textDocument: {uri: doc.uri},
            position: {line: line - 1, character: col - 1},
        });
    }

    /** textDocument/rename → WorkspaceEdit. */
    public async rename(doc: {uri: string; text: string}, line: number, col: number, newName: string): Promise<unknown | null> {
        await this.syncDocument(doc.uri, doc.text);
        return this.request("textDocument/rename", {
            textDocument: {uri: doc.uri},
            position: {line: line - 1, character: col - 1},
            newName,
        });
    }

    /** textDocument/documentSymbol → DocumentSymbol[] | SymbolInformation[]
     *  (raw — lsp-mapping flattens either shape). `text` optional for a
     *  uri the sidecar already tracks (the synced buffer stands). */
    public async documentSymbols(doc: {uri: string; text?: string}): Promise<unknown | null> {
        if (doc.text !== undefined) await this.syncDocument(doc.uri, doc.text);
        return this.request("textDocument/documentSymbol", {textDocument: {uri: doc.uri}});
    }

    /** textDocument/semanticTokens/full → {data: number[]} | null (raw).
     *  `text` optional for a uri the sidecar already tracks. */
    public async semanticTokens(doc: {uri: string; text?: string}): Promise<unknown | null> {
        if (doc.text !== undefined) await this.syncDocument(doc.uri, doc.text);
        return this.request("textDocument/semanticTokens/full", {textDocument: {uri: doc.uri}});
    }

    /** textDocument/codeAction at a 1-based range (context diagnostics
     *  optional — servers return more precise fixes when given them). */
    public async codeActions(
        doc: {uri: string; text: string},
        range: {startLine: number; startCol: number; endLine: number; endCol: number},
        contextDiagnostics?: unknown[]
    ): Promise<unknown | null> {
        await this.syncDocument(doc.uri, doc.text);
        return this.request("textDocument/codeAction", {
            textDocument: {uri: doc.uri},
            range: {
                start: {line: range.startLine - 1, character: range.startCol - 1},
                end: {line: range.endLine - 1, character: range.endCol - 1},
            },
            context: {diagnostics: contextDiagnostics ?? []},
        });
    }

    /** Stop the server (user shutdown). */
    public shutdown(): void {
        // A pending auto-restart must die with the explicit stop — the
        // old un-cancellable timer respawned the server AFTER it.
        if (this.restartTimer !== null) {
            clearTimeout(this.restartTimer);
            this.restartTimer = null;
        }
        try { this.send({jsonrpc: "2.0", method: "shutdown"}); this.send({jsonrpc: "2.0", method: "exit"}); } catch { /* gone */ }
        try { this.child?.kill("SIGKILL"); } catch { /* gone */ }
        this.child = null;
        this.state = "stopped";
        this.diagnostics.clear();
        this.docs.clear();
    }

    /** Test-only: reset probe caches (both layers + the file override). */
    public static resetProbesForTests(): void {
        GenericSidecarManager.probeCache.clear();
        GenericSidecarManager.persistedProbeCache = null;
        GenericSidecarManager.probeCacheFile = null;
    }

    /** Test-only: point the persisted probe cache at `file` (null = the
     *  default tmpdir location). */
    public static setProbeCacheFileForTests(file: string | null): void {
        GenericSidecarManager.probeCacheFile = file;
        GenericSidecarManager.persistedProbeCache = null;
    }
}

/** uri → absPath (the routes' slugs need it). */
export function uriToAbs(uri: string): string {
    try {
        return fileURLToPath(uri);
    } catch {
        return uri;
    }
}

// ── The registry: one manager per spec id, pinned on globalThis ─────
const MANAGERS_KEY = Symbol.for("praxam.lsp-sidecars");

interface SidecarGlobal {
    [MANAGERS_KEY]?: Map<string, GenericSidecarManager>;
}

export function getSidecarManager(spec: LspServerSpec): GenericSidecarManager {
    const g = globalThis as typeof globalThis & SidecarGlobal;
    if (!g[MANAGERS_KEY]) g[MANAGERS_KEY] = new Map<string, GenericSidecarManager>();
    const existing = g[MANAGERS_KEY]!.get(spec.id);
    if (existing) return existing;
    const fresh = new GenericSidecarManager(spec);
    g[MANAGERS_KEY]!.set(spec.id, fresh);
    return fresh;
}
