/**
 * node-inspector.test.ts — unit tests for the pure helpers behind the
 * experimental "Debug With Node" launcher (src/lib/node-inspector.ts)
 * plus the /api/debug/node route's file-resolution guard (the route is
 * imported directly and POSTed with duck-typed requests for the
 * NON-SPAWNING paths: unknown action, missing slugs, files outside the
 * scripts root, non-.js files — a successful start needs a real node
 * process and is exercised manually / by e2e).
 */
import {afterAll, beforeAll, describe, expect, it} from "vitest";
import * as fs from "node:fs/promises";
import * as path from "node:path";
import {isNodeDebuggableFileName, parseInspectorWsUrl} from "@/lib/node-inspector";
import {POST} from "@/app/api/debug/node/route";

/* ── parseInspectorWsUrl ─────────────────────────────────────────── */
describe("parseInspectorWsUrl", () => {
    it("extracts the URL from node's stderr banner", () => {
        const banner =
            "Debugger listening on ws://127.0.0.1:9229/46dab7c8-a5c4-4bd0-ae9e-8a2f04e5a1c9\n" +
            "For help, see: https://nodejs.org/en/docs/inspector\n";
        expect(parseInspectorWsUrl(banner)).toBe(
            "ws://127.0.0.1:9229/46dab7c8-a5c4-4bd0-ae9e-8a2f04e5a1c9"
        );
    });

    it("accepts localhost, 0.0.0.0, hostnames and bracketed IPv6 hosts", () => {
        expect(parseInspectorWsUrl("Debugger listening on ws://localhost:9229/uuid-1")).toBe(
            "ws://localhost:9229/uuid-1"
        );
        expect(parseInspectorWsUrl("Debugger listening on ws://0.0.0.0:9230/uuid-2")).toBe(
            "ws://0.0.0.0:9230/uuid-2"
        );
        expect(parseInspectorWsUrl("Debugger listening on ws://[::1]:9231/uuid-3")).toBe(
            "ws://[::1]:9231/uuid-3"
        );
        expect(parseInspectorWsUrl("Debugger listening on ws://debugger.local:9232/uuid-4")).toBe(
            "ws://debugger.local:9232/uuid-4"
        );
    });

    it("finds the URL when the banner arrives in pieces (chunked stderr)", () => {
        expect(parseInspectorWsUrl("Debugger listening on ws://127.0.0.1:9")).toBeNull();
        expect(parseInspectorWsUrl("229/46dab7c8-a5c4")).toBeNull();
        // The parser is stateless by design — the ROUTE accumulates; a
        // single chunk that contains the full URL parses:
        expect(parseInspectorWsUrl("ws://127.0.0.1:9229/46dab7c8")).toBe("ws://127.0.0.1:9229/46dab7c8");
    });

    it("ignores non-ws URLs and plain text", () => {
        expect(parseInspectorWsUrl("For help, see: https://nodejs.org/en/docs/inspector")).toBeNull();
        expect(parseInspectorWsUrl("Debugger attached.")).toBeNull();
        expect(parseInspectorWsUrl("")).toBeNull();
        expect(parseInspectorWsUrl("ws://127.0.0.1:notaport/uuid")).toBeNull();
        // Port out of range.
        expect(parseInspectorWsUrl("ws://127.0.0.1:99999/uuid")).toBeNull();
        // Missing the inspector id path.
        expect(parseInspectorWsUrl("ws://127.0.0.1:9229")).toBeNull();
    });
});

/* ── isNodeDebuggableFileName ────────────────────────────────────── */
describe("isNodeDebuggableFileName", () => {
    it("accepts .js / .mjs / .cjs (case-insensitive)", () => {
        expect(isNodeDebuggableFileName("script.js")).toBe(true);
        expect(isNodeDebuggableFileName("module.mjs")).toBe(true);
        expect(isNodeDebuggableFileName("common.CJS")).toBe(true);
    });

    it("refuses everything else (jsx needs a transpiler)", () => {
        expect(isNodeDebuggableFileName("component.jsx")).toBe(false);
        expect(isNodeDebuggableFileName("script.ts")).toBe(false);
        expect(isNodeDebuggableFileName("script.py")).toBe(false);
        expect(isNodeDebuggableFileName("")).toBe(false);
    });
});

/* ── The route's file-resolution guard (non-spawning paths) ──────── */
const FOLDER_NAME = "Node Debug Guard Test";
const FOLDER_SLUG = Buffer.from(FOLDER_NAME, "utf-8").toString("base64url");
const JS_FILE = "guarded.js";
const JS_SLUG = Buffer.from(JS_FILE, "utf-8").toString("base64url");
const PY_FILE = "notjs.py";
const PY_SLUG = Buffer.from(PY_FILE, "utf-8").toString("base64url");
const MISSING_SLUG = Buffer.from("missing.js", "utf-8").toString("base64url");

const scriptsRoot = path.join(process.cwd(), "python_scripts");

/** Minimal duck-typed NextRequest — the route only calls .json() (and
 *  reads .signal, provided by the real Request). */
function req(body: unknown): Parameters<typeof POST>[0] {
    return {
        json: async () => body,
        signal: new AbortController().signal,
    } as unknown as Parameters<typeof POST>[0];
}

beforeAll(async () => {
    await fs.mkdir(path.join(scriptsRoot, FOLDER_NAME), {recursive: true});
    await fs.writeFile(path.join(scriptsRoot, FOLDER_NAME, JS_FILE), "console.log('hi');\n", "utf-8");
    await fs.writeFile(path.join(scriptsRoot, FOLDER_NAME, PY_FILE), "print('hi')\n", "utf-8");
});

afterAll(async () => {
    await fs.rm(path.join(scriptsRoot, FOLDER_NAME), {recursive: true, force: true});
});

describe("/api/debug/node guards", () => {
    it("rejects an invalid JSON body", async () => {
        const bad = {
            json: async () => {
                throw new Error("nope");
            },
            signal: new AbortController().signal,
        } as unknown as Parameters<typeof POST>[0];
        const res = await POST(bad);
        expect(res.status).toBe(400);
        const body = (await res.json()) as {ok: boolean; error: string};
        expect(body.ok).toBe(false);
        expect(body.error).toContain("Invalid JSON");
    });

    it("rejects unknown actions and missing slugs before touching the fs", async () => {
        const unknown = await POST(req({action: "explode", folder: FOLDER_SLUG, file: JS_SLUG}));
        expect(unknown.status).toBe(400);
        expect(((await unknown.json()) as {error: string}).error).toContain("Unknown action");

        const noSlugs = await POST(req({action: "start"}));
        expect(noSlugs.status).toBe(400);
        expect(((await noSlugs.json()) as {error: string}).error).toContain("folder");
    });

    it("404s for files that do not exist inside the scripts root", async () => {
        const res = await POST(req({action: "start", folder: FOLDER_SLUG, file: MISSING_SLUG}));
        expect(res.status).toBe(404);
        expect(((await res.json()) as {error: string}).error).toContain("scripts root");
    });

    it("404s for path-traversal attempts (the resolveScriptPath contract)", async () => {
        // A slug that decodes to "../" segments resolves outside the
        // root — the guard must refuse before any spawn.
        const evil = Buffer.from("../../package.json", "utf-8").toString("base64url");
        const res = await POST(req({action: "start", folder: FOLDER_SLUG, file: evil}));
        expect(res.status).toBe(404);
    });

    it("refuses non-.js/.mjs/.cjs files with an explicit error", async () => {
        const res = await POST(req({action: "start", folder: FOLDER_SLUG, file: PY_SLUG}));
        expect(res.status).toBe(400);
        const body = (await res.json()) as {ok: boolean; error: string};
        expect(body.ok).toBe(false);
        expect(body.error).toContain(".js / .mjs / .cjs");
    });

    it("status reports not-running without a session", async () => {
        const res = await POST(req({action: "status"}));
        expect(res.status).toBe(200);
        const body = (await res.json()) as {ok: boolean; running: boolean};
        expect(body.ok).toBe(true);
        expect(body.running).toBe(false);
    });

    it("stop is idempotent with no session", async () => {
        const res = await POST(req({action: "stop"}));
        expect(res.status).toBe(200);
        expect(((await res.json()) as {ok: boolean}).ok).toBe(true);
    });
});
