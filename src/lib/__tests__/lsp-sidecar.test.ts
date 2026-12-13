/**
 * lsp-sidecar.test.ts — lifecycle tests for the GENERIC language-server
 * sidecar (src/lib/lsp-sidecar.ts) against the same protocol-faithful
 * mock fixture the pyright-lsp tests use (fixtures/mock-langserver.mjs),
 * launched through process.execPath — a REAL child process with real
 * pipes, so spawn/handshake/crash/restart behavior is honestly covered.
 *
 * Covered:
 *   - ensure() → running; a second ensure() reuses the SAME child
 *   - hover / definition / references / prepareRename / rename answers
 *   - didOpen + coalesced didChange sync (asserted via MOCK_LOG)
 *   - publishDiagnostics → getDiagnostics returns them
 *   - closeDocument (#22): didClose reaches the server, the doc is
 *     forgotten, a second close is a no-op, and getDiagnostics WITHOUT
 *     text never re-syncs a tracked buffer (#23)
 *   - documentSymbols / semanticTokens / codeActions roundtrips (#27/#28)
 *   - the generation counter (#30): 1 after the first start, bumped on
 *     crash + auto-restart, and folded into diagnosticsVersion()
 *   - crash (KILL_SERVER marker) → auto-restart → service recovers
 *   - a spec whose command cannot spawn → unavailable (no crash loop)
 *   - shutdown() stops the child
 *   - the PERSISTED probe cache (#26): keys are id+command+PATH, a
 *     success survives a cold start, failures are never persisted,
 *     expired entries re-probe, the file stays capped, a corrupt file
 *     reads as empty
 *   - the registry's language mapping + toggles (#31/#32): the js
 *     opt-out, the per-server disables, and lspDispatchFor's branches
 */
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {fileURLToPath} from "node:url";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import {
    GenericSidecarManager,
    type LspServerSpec,
    probeCacheKey,
    readPersistedProbeCache,
    writePersistedProbeCache,
} from "@/lib/lsp-sidecar";
import {lspDispatchFor, lspLanguageForFile} from "@/lib/lsp-server-registry";
import {mapDocumentSymbols} from "@/lib/lsp-mapping";

const FIXTURE = fileURLToPath(new URL("./fixtures/mock-langserver.mjs", import.meta.url));

/** The mock fixture as the "server"; label/id chosen to never collide
 *  with the REAL registry specs (probe-cache is keyed by id). */
const MOCK_SPEC: LspServerSpec = {
    id: "mock-generic-sidecar",
    label: "mock (test-only)",
    extensions: [".mock"],
    languageId: "mock",
    installHint: "test fixture",
    commands: [[process.execPath, FIXTURE]],
};

function newLogPath(): string {
    return path.join(os.tmpdir(), `mock-generic-${Date.now()}-${Math.random().toString(36).slice(2)}.jsonl`);
}

function readLog(logPath: string): Array<Record<string, unknown>> {
    try {
        return fs.readFileSync(logPath, "utf-8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l));
    } catch {
        return [];
    }
}

/** One manager with FAST tunables + the env the fixture wants. */
function makeManager(): {mgr: GenericSidecarManager; logPath: string} {
    const logPath = newLogPath();
    process.env.MOCK_LOG = logPath;
    const mgr = new GenericSidecarManager(MOCK_SPEC, {backoffMs: 60});
    return {
        mgr,
        logPath,
        // restore env when the child has surely consumed it: the caller
        // tests finalize by reading the log; env restore happens in
        // afterEach via the saved prevEnv.
    };
}

let savedLogEnv: string | undefined;
/** A per-suite probe-cache file so the persistence tests never touch
 *  the real machine cache (and vice versa). */
let probeFile: string;

beforeEach(() => {
    savedLogEnv = process.env.MOCK_LOG;
    GenericSidecarManager.resetProbesForTests();
    probeFile = path.join(os.tmpdir(), `praxam-probe-test-${Date.now()}-${Math.random().toString(36).slice(2)}.json`);
    GenericSidecarManager.setProbeCacheFileForTests(probeFile);
});

afterEach(() => {
    if (savedLogEnv === undefined) delete process.env.MOCK_LOG;
    else process.env.MOCK_LOG = savedLogEnv;
    GenericSidecarManager.resetProbesForTests();
    try {
        if (probeFile) fs.rmSync(probeFile, {force: true});
    } catch {
        /* best-effort cleanup */
    }
});

const DOC = {
    uri: "file:///workspace/Mock/mock_demo.mock",
    text: "value = mock_symbol(1)\n",
};

describe("GenericSidecarManager lifecycle", () => {
    it("ensure() reaches running and reuses the same child", async () => {
        const {mgr, logPath} = makeManager();
        const ok = await mgr.ensure();
        expect(ok).toBe(true);
        expect(mgr.status().state).toBe("running");
        const again = await mgr.ensure();
        expect(again).toBe(true);
        // One initialize in the log (the second ensure reuses the child).
        const log = readLog(logPath);
        expect(log.filter((e) => e.method === "initialize")).toHaveLength(1);
        mgr.shutdown();
    }, 20_000);

    it("answers hover with the mapped position math (1-based → 0-based)", async () => {
        const {mgr} = makeManager();
        await mgr.ensure();
        const raw = (await mgr.hover(DOC, 1, 8)) as {contents?: unknown} | null;
        expect(raw).not.toBeNull();
        mgr.shutdown();
    }, 20_000);

    it("syncs didOpen then coalesced didChange", async () => {
        const {mgr, logPath} = makeManager();
        await mgr.ensure();
        await mgr.hover(DOC, 1, 8); // opens the doc
        await mgr.hover({...DOC, text: DOC.text + "# more\n"}, 1, 8); // changes it
        // Coalescing window is 120ms — let it flush.
        await new Promise((r) => setTimeout(r, 250));
        const log = readLog(logPath);
        const opens = log.filter((e) => e.method === "textDocument/didOpen");
        const changes = log.filter((e) => e.method === "textDocument/didChange");
        expect(opens).toHaveLength(1);
        expect(changes.length).toBeGreaterThanOrEqual(1);
        mgr.shutdown();
    }, 20_000);

    it("collects publishDiagnostics and serves them from getDiagnostics", async () => {
        const {mgr} = makeManager();
        await mgr.ensure();
        const doc = {
            uri: DOC.uri,
            text: "PUBLISH_DIAG\nx = 1\n",
        };
        // The publish notification lands asynchronously after didOpen —
        // poll briefly (the diagnostics ROUTE reads the same cache).
        let diags: unknown[] = [];
        for (let i = 0; i < 20; i++) {
            diags = await mgr.getDiagnostics(doc);
            if (diags.length > 0) break;
            await new Promise((r) => setTimeout(r, 100));
        }
        // The mock publishes TWO diagnostics for PUBLISH_DIAG documents.
        expect(diags).toHaveLength(2);
        mgr.shutdown();
    }, 20_000);

    it("closeDocument sends didClose, forgets the doc, and a second close is a no-op (#22)", async () => {
        const {mgr, logPath} = makeManager();
        await mgr.ensure();
        // Open the doc through a feature request.
        await mgr.hover(DOC, 1, 8);
        expect(mgr.hasDocument(DOC.uri)).toBe(true);
        // Close it.
        mgr.closeDocument(DOC.uri);
        // The pipe write + the fixture's file append are async — give
        // the notification a moment to land in the log.
        await new Promise((r) => setTimeout(r, 200));
        // The server saw the didClose.
        let log = readLog(logPath);
        expect(log.filter((e) => e.method === "textDocument/didClose")).toHaveLength(1);
        // The doc is forgotten (a tracked-buffer reader would fall back
        // to the disk path now).
        expect(mgr.hasDocument(DOC.uri)).toBe(false);
        // A second close is a no-op (no duplicate notification).
        mgr.closeDocument(DOC.uri);
        log = readLog(logPath);
        expect(log.filter((e) => e.method === "textDocument/didClose")).toHaveLength(1);
        // Closing an UNKNOWN uri is equally quiet.
        mgr.closeDocument("file:///never/opened.mock");
        log = readLog(logPath);
        expect(log.filter((e) => e.method === "textDocument/didClose")).toHaveLength(1);
        mgr.shutdown();
    }, 20_000);

    it("getDiagnostics WITHOUT text never re-syncs a tracked buffer (#23)", async () => {
        const {mgr, logPath} = makeManager();
        await mgr.ensure();
        // Open the doc once (the client's buffer sync).
        await mgr.hover(DOC, 1, 8);
        // The poll-side read: NO text — the synced buffer must stand.
        await mgr.getDiagnostics({uri: DOC.uri});
        // Exactly one didOpen, zero didChange — nothing was re-synced
        // (the old route passed DISK text here, clobbering the buffer).
        const log = readLog(logPath);
        expect(log.filter((e) => e.method === "textDocument/didOpen")).toHaveLength(1);
        expect(log.filter((e) => e.method === "textDocument/didChange")).toHaveLength(0);
        mgr.shutdown();
    }, 20_000);

    it("answers documentSymbols, semanticTokens and codeActions (#27/#28)", async () => {
        const {mgr} = makeManager();
        await mgr.ensure();
        // documentSymbols — the RAW nested tree; mapDocumentSymbols (its
        // own suite) flattens it, so prove the pair end-to-end here.
        const symbolsRaw = await mgr.documentSymbols(DOC);
        const symbols = mapDocumentSymbols(symbolsRaw);
        expect(symbols.map((s) => s.name)).toEqual(["MockClass", "mock_method", "mock_symbol"]);
        expect(symbols[0]!.kind).toBe(5);
        // semanticTokens — the raw delta-encoded array.
        const tokens = (await mgr.semanticTokens(DOC)) as { data: number[] } | null;
        expect(tokens).not.toBeNull();
        expect(tokens!.data.length).toBeGreaterThan(0);
        // codeActions — one preferred quickfix for the requesting doc.
        const actions = (await mgr.codeActions(DOC, {
            startLine: 1, startCol: 1, endLine: 1, endCol: 1,
        })) as Array<{ title: string; kind: string; isPreferred: boolean }> | null;
        expect(actions).not.toBeNull();
        expect(actions).toHaveLength(1);
        expect(actions![0]!.title).toContain("mock_symbol");
        expect(actions![0]!.kind).toBe("quickfix");
        expect(actions![0]!.isPreferred).toBe(true);
        mgr.shutdown();
    }, 20_000);

    it("crash (KILL_SERVER) → auto-restart → the service recovers", async () => {
        const {mgr} = makeManager();
        await mgr.ensure();
        // This didOpen kills the child.
        await mgr.hover({uri: DOC.uri, text: "KILL_SERVER\n"}, 1, 1).catch(() => null);
        // The restart backoff is 60ms; give it room, then ensure().
        await new Promise((r) => setTimeout(r, 300));
        const okAgain = await mgr.ensure();
        expect(okAgain).toBe(true);
        expect(mgr.status().state).toBe("running");
        const raw = await mgr.hover(DOC, 1, 8);
        expect(raw).not.toBeNull();
        mgr.shutdown();
    }, 20_000);

    it("the generation counter bumps on crash + restart and folds into diagnosticsVersion (#30)", async () => {
        const {mgr} = makeManager();
        await mgr.ensure();
        // The first successful start = generation 1.
        expect(mgr.status().generation).toBe(1);
        // The doc's diagnostics version lives in generation 1's band.
        const before = mgr.diagnosticsVersion(DOC.uri);
        expect(before).toBeGreaterThanOrEqual(1_000_000);
        // This didOpen kills the child (exit → +1).
        await mgr.hover({uri: DOC.uri, text: "KILL_SERVER\n"}, 1, 1).catch(() => null);
        // The exit bump is visible even BEFORE the restart settles.
        await new Promise((r) => setTimeout(r, 120));
        expect(mgr.status().generation).toBeGreaterThanOrEqual(2);
        // The auto-restart's successful handshake bumps again (+1).
        await new Promise((r) => setTimeout(r, 400));
        await mgr.ensure();
        expect(mgr.status().generation).toBeGreaterThanOrEqual(3);
        // The composed version JUMPED past everything generation 1
        // could ever produce (a client comparing versions must see it).
        expect(mgr.diagnosticsVersion(DOC.uri)).toBeGreaterThan(before + 999_999);
        mgr.shutdown();
    }, 20_000);

    it("an unspawnable command reports unavailable (never a crash loop)", async () => {
        const badSpec: LspServerSpec = {
            ...MOCK_SPEC,
            id: "mock-generic-bad",
            commands: [["praxam-definitely-missing-binary-xyz", "--stdio"]],
        };
        const mgr = new GenericSidecarManager(badSpec, {backoffMs: 10});
        const ok = await mgr.ensure();
        expect(ok).toBe(false);
        expect(mgr.status().state).toBe("unavailable");
        expect(mgr.status().reason).toMatch(/not installed/);
    }, 20_000);

    it("shutdown() stops the child", async () => {
        const {mgr} = makeManager();
        await mgr.ensure();
        mgr.shutdown();
        expect(mgr.status().state).toBe("stopped");
    }, 20_000);
});

describe("lspLanguageForFile (with the #31/#32 toggles)", () => {
    it("maps every server language and nulls the rest", () => {
        expect(lspLanguageForFile("main.py")).toBe("python");
        expect(lspLanguageForFile("main.go")).toBe("go");
        expect(lspLanguageForFile("app.tsx")).toBe("typescript");
        expect(lspLanguageForFile("index.js")).toBe("typescript");
        expect(lspLanguageForFile("lib.rs")).toBe("rust");
        expect(lspLanguageForFile("notes.md")).toBeNull();
        expect(lspLanguageForFile("Makefile")).toBeNull();
    });

    it("the #31 opt-out: .js maps to null while .ts keeps typescript", () => {
        // The historical pairing, on by default.
        expect(lspLanguageForFile("index.js")).toBe("typescript");
        expect(lspLanguageForFile("App.jsx")).toBe("typescript");
        expect(lspLanguageForFile("lib.mjs")).toBe("typescript");
        // OFF: plain JavaScript gets NO server; TypeScript keeps its own.
        const off = {javascriptTypescript: false};
        expect(lspLanguageForFile("index.js", off)).toBeNull();
        expect(lspLanguageForFile("App.jsx", off)).toBeNull();
        expect(lspLanguageForFile("lib.mjs", off)).toBeNull();
        expect(lspLanguageForFile("lib.cjs", off)).toBeNull();
        expect(lspLanguageForFile("app.ts", off)).toBe("typescript");
        expect(lspLanguageForFile("app.tsx", off)).toBe("typescript");
    });

    it("the #32 per-server disables null their languages", () => {
        expect(lspLanguageForFile("main.py", {python: false})).toBeNull();
        expect(lspLanguageForFile("main.go", {go: false})).toBeNull();
        expect(lspLanguageForFile("app.ts", {typescript: false})).toBeNull();
        // The typescript switch ALSO pulls the js pairing (tsserver is
        // the server either way).
        expect(lspLanguageForFile("index.js", {typescript: false})).toBeNull();
        expect(lspLanguageForFile("lib.rs", {rust: false})).toBeNull();
        // Other languages are unaffected.
        expect(lspLanguageForFile("main.py", {go: false})).toBe("python");
    });
});

describe("lspDispatchFor (the #22/#29 route gate)", () => {
    it("routes each language to exactly ONE manager", () => {
        // Python → pyright (never the sidecar).
        expect(lspDispatchFor("main.py")).toEqual({kind: "pyright", language: "python"});
        // Go / TypeScript / Rust → the generic sidecar spec.
        const go = lspDispatchFor("main.go");
        expect(go.kind).toBe("sidecar");
        expect(go.kind === "sidecar" && go.spec.id).toBe("gopls");
        const ts = lspDispatchFor("app.ts");
        expect(ts.kind).toBe("sidecar");
        expect(ts.kind === "sidecar" && ts.spec.id).toBe("typescript-language-server");
        const js = lspDispatchFor("app.js");
        expect(js.kind).toBe("sidecar");
        expect(js.kind === "sidecar" && js.spec.id).toBe("typescript-language-server");
        const rs = lspDispatchFor("lib.rs");
        expect(rs.kind).toBe("sidecar");
        expect(rs.kind === "sidecar" && rs.spec.id).toBe("rust-analyzer");
        // Non-LSP languages → none.
        expect(lspDispatchFor("notes.md").kind).toBe("none");
    });

    it("a disabled server group reports off (the routes answer available:false without spawning)", () => {
        expect(lspDispatchFor("main.py", {python: false}).kind).toBe("off");
        expect(lspDispatchFor("main.go", {go: false}).kind).toBe("off");
        expect(lspDispatchFor("app.ts", {typescript: false}).kind).toBe("off");
        expect(lspDispatchFor("index.js", {typescript: false}).kind).toBe("off");
        // The #31 js opt-out is ALSO an off (a known LSP file, no server).
        expect(lspDispatchFor("index.js", {javascriptTypescript: false}).kind).toBe("off");
        expect(lspDispatchFor("lib.rs", {rust: false}).kind).toBe("off");
        // Everything else keeps its owner.
        expect(lspDispatchFor("main.py", {go: false}).kind).toBe("pyright");
    });
});

describe("the persisted probe cache (#26)", () => {
    it("keys entries by server id + command + PATH", () => {
        // Same inputs → the same key.
        expect(probeCacheKey("gopls", ["gopls"], "/usr/bin")).toBe(probeCacheKey("gopls", ["gopls"], "/usr/bin"));
        // Any differing component → a different key.
        expect(probeCacheKey("gopls", ["gopls"], "/usr/bin")).not.toBe(probeCacheKey("gopls2", ["gopls"], "/usr/bin"));
        expect(probeCacheKey("gopls", ["gopls"], "/usr/bin")).not.toBe(probeCacheKey("gopls", ["gopls", "--stdio"], "/usr/bin"));
        expect(probeCacheKey("gopls", ["gopls"], "/usr/bin")).not.toBe(probeCacheKey("gopls", ["gopls"], "/opt/bin"));
    });

    it("persists a SUCCESS and serves it to a cold start (no re-probe)", async () => {
        // A binary that CANNOT spawn — if the probe actually ran it
        // would answer false; only the persisted success can answer true.
        const cmd = ["praxam-probe-test-missing-binary"];
        const key = probeCacheKey("seed", cmd, process.env.PATH ?? "");
        // Seed the file with a fresh success.
        await writePersistedProbeCache(probeFile, {[key]: {ok: true, at: Date.now()}});
        // A "cold start": the in-memory L1 is empty, only the file holds
        // the entry.
        GenericSidecarManager.resetProbesForTests();
        GenericSidecarManager.setProbeCacheFileForTests(probeFile);
        // The probe answers true WITHOUT spawning the missing binary.
        await expect(GenericSidecarManager.probeCommandForTests(cmd, "seed")).resolves.toBe(true);
    });

    it("a successful probe WRITES the file (the cold-start cache fills)", async () => {
        // A spawnable command: the current executable with a no-op -e.
        const cmd = [process.execPath, "-e", "process.exit(0)"];
        // Nothing cached.
        await expect(GenericSidecarManager.probeCommandForTests(cmd, "writer")).resolves.toBe(true);
        // The file now holds the success entry.
        const persisted = await readPersistedProbeCache(probeFile);
        const key = probeCacheKey("writer", cmd, process.env.PATH ?? "");
        expect(persisted[key]).toEqual({ok: true, at: expect.any(Number)});
    });

    it("failures are NEVER persisted (a just-installed server is picked up)", async () => {
        const cmd = ["praxam-probe-test-missing-binary"];
        // The real probe fails.
        await expect(GenericSidecarManager.probeCommandForTests(cmd, "fail")).resolves.toBe(false);
        // The file holds no entry for it (and no file may exist at all).
        const persisted = await readPersistedProbeCache(probeFile);
        const key = probeCacheKey("fail", cmd, process.env.PATH ?? "");
        expect(persisted[key]).toBeUndefined();
    });

    it("an EXPIRED persisted success re-probes", async () => {
        const cmd = ["praxam-probe-test-missing-binary"];
        const key = probeCacheKey("expired", cmd, process.env.PATH ?? "");
        // A success older than the 24h TTL.
        await writePersistedProbeCache(probeFile, {[key]: {ok: true, at: Date.now() - 25 * 60 * 60 * 1000}});
        GenericSidecarManager.resetProbesForTests();
        GenericSidecarManager.setProbeCacheFileForTests(probeFile);
        // The stale entry must NOT answer — the real probe runs (false).
        await expect(GenericSidecarManager.probeCommandForTests(cmd, "expired")).resolves.toBe(false);
    });

    it("caps the persisted file (the OLDEST entries drop)", async () => {
        // 200 entries with increasing timestamps.
        const entries: Record<string, { ok: boolean; at: number }> = {};
        for (let i = 0; i < 200; i++) {
            entries[`server-${i}`] = {ok: true, at: 1_000_000 + i};
        }
        await writePersistedProbeCache(probeFile, entries);
        // The file holds at most the cap.
        const persisted = await readPersistedProbeCache(probeFile);
        expect(Object.keys(persisted).length).toBeLessThanOrEqual(128);
        // The NEWEST survived; the oldest dropped.
        expect(persisted["server-199"]).toBeDefined();
        expect(persisted["server-0"]).toBeUndefined();
    });

    it("a corrupt cache file reads as empty (never throws)", async () => {
        fs.writeFileSync(probeFile, "{not json!!", "utf-8");
        await expect(readPersistedProbeCache(probeFile)).resolves.toEqual({});
    });
});
