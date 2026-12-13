/**
 * server-trust.test.ts — unit tests for the server-side workspace
 * trust mirror (#90): src/lib/server-trust.ts (the fail-open store +
 * the shared 403 gate), POST /api/trust (the mirror route) and one
 * gated route integration (/api/git-file-ages) proving the gate fires
 * ONLY on an explicit trusted:false decision.
 *
 * The pure-helper tests inject a fresh store; the route tests use the
 * real shared store (the production wiring) and reset it in
 * afterEach so nothing leaks — the runner-compat header notes bun's
 * single-process mode shares globals across files, and a leaked
 * trusted:false on the real scripts root would 403 every other
 * gated-route test.
 */
import {afterEach, describe, expect, it} from "vitest";
import {
    createServerTrustStore,
    recordServerTrust,
    resetServerTrustForTests,
    RESTRICTED_WORKSPACE_ERROR,
    serverTrustAllows,
    sharedServerTrustStore,
    workspaceTrustGate,
} from "@/lib/server-trust";
import {POST as postTrust} from "@/app/api/trust/route";
import {GET as getGitFileAges} from "@/app/api/git-file-ages/route";
import {getScriptsRoot} from "@/lib/scripts";

/** Minimal duck-typed Request — the route only calls .json(). */
function req(body: unknown): Parameters<typeof postTrust>[0] {
    return {
        json: async () => body,
    } as unknown as Parameters<typeof postTrust>[0];
}

/** A Request whose body fails to parse (the 400-invalid-JSON path). */
function badJsonRequest(): Parameters<typeof postTrust>[0] {
    return {
        json: async () => {
            throw new Error("Unexpected token in JSON");
        },
    } as unknown as Parameters<typeof postTrust>[0];
}

afterEach(() => {
    resetServerTrustForTests();
});

describe("serverTrustAllows (the fail-open predicate)", () => {
    it("NO entry → allowed (fresh checkout / server restart / API-only caller)", () => {
        const store = createServerTrustStore();
        expect(serverTrustAllows("/some/root", store)).toBe(true);
    });

    it("an explicit trusted:false entry → denied", () => {
        const store = createServerTrustStore();
        recordServerTrust("/some/root", false, store, 1_000);
        expect(serverTrustAllows("/some/root", store)).toBe(false);
    });

    it("a trusted:true entry → allowed", () => {
        const store = createServerTrustStore();
        recordServerTrust("/some/root", true, store, 1_000);
        expect(serverTrustAllows("/some/root", store)).toBe(true);
    });

    it("decisions are per-root (an unrelated root stays fail-open)", () => {
        const store = createServerTrustStore();
        recordServerTrust("/declined", false, store, 1_000);
        expect(serverTrustAllows("/declined", store)).toBe(false);
        expect(serverTrustAllows("/other/root", store)).toBe(true);
    });

    it("re-deciding overwrites the previous decision", () => {
        const store = createServerTrustStore();
        recordServerTrust("/some/root", false, store, 1_000);
        recordServerTrust("/some/root", true, store, 2_000);
        expect(serverTrustAllows("/some/root", store)).toBe(true);
        recordServerTrust("/some/root", false, store, 3_000);
        expect(serverTrustAllows("/some/root", store)).toBe(false);
    });

    it("recordServerTrust stamps the decision time (audit aid)", () => {
        const store = createServerTrustStore();
        recordServerTrust("/some/root", true, store, 42_000);
        expect(store.get("/some/root")).toEqual({trusted: true, at: 42_000});
    });
});

describe("workspaceTrustGate (the shared ~4-line gate)", () => {
    it("returns null when the root is allowed (fail-open default)", () => {
        expect(workspaceTrustGate("/any/root", createServerTrustStore())).toBeNull();
    });

    it("returns a ready 403 JSON response for a declined root", async () => {
        const store = createServerTrustStore();
        recordServerTrust("/declined", false, store);
        const gate = workspaceTrustGate("/declined", store);
        expect(gate).not.toBeNull();
        expect(gate!.status).toBe(403);
        const body = (await gate!.json()) as {ok?: boolean; error?: string};
        expect(body.ok).toBe(false);
        expect(body.error).toBe(RESTRICTED_WORKSPACE_ERROR);
        expect(body.error).toContain("restricted mode");
    });
});

describe("POST /api/trust (the mirror route)", () => {
    it("a valid decision is recorded into the SHARED store the gates read", async () => {
        const root = "/mirror/test/root";
        expect(serverTrustAllows(root)).toBe(true); // fail-open before
        const res = await postTrust(req({root, trusted: false}));
        expect(res.status).toBe(200);
        expect(((await res.json()) as {ok?: boolean}).ok).toBe(true);
        expect(serverTrustAllows(root)).toBe(false); // enforced now
        expect(workspaceTrustGate(root)!.status).toBe(403);
        // Re-trusting lifts the gate again.
        await postTrust(req({root, trusted: true}));
        expect(serverTrustAllows(root)).toBe(true);
    });

    it("rejects a missing / non-string / oversized root (400, never recorded)", async () => {
        for (const bad of [undefined, "", "  ", 42, "x".repeat(513)]) {
            const res = await postTrust(req({root: bad, trusted: true}));
            expect(res.status).toBe(400);
        }
        // 512 chars is the documented ceiling — accepted.
        const okRes = await postTrust(req({root: "y".repeat(512), trusted: true}));
        expect(okRes.status).toBe(200);
    });

    it("rejects a missing / non-boolean trusted flag (400)", async () => {
        for (const bad of [undefined, "yes", 1, null]) {
            const res = await postTrust(req({root: "/mirror/test/root", trusted: bad}));
            expect(res.status).toBe(400);
        }
    });

    it("rejects an unparseable body (400)", async () => {
        const res = await postTrust(badJsonRequest());
        expect(res.status).toBe(400);
    });

    it("trims the root before keying the mirror", async () => {
        const res = await postTrust(req({root: "  /trimmed/root  ", trusted: true}));
        expect(res.status).toBe(200);
        expect(sharedServerTrustStore().has("/trimmed/root")).toBe(true);
    });
});

describe("a gated route integration (/api/git-file-ages)", () => {
    it("passes while the workspace has no recorded decision (fail-open)", async () => {
        const res = await getGitFileAges();
        expect(res.status).toBe(200); // git may answer ok:false (not a repo) — the gate is what must NOT fire
    });

    it("403s once the scripts root carries an explicit trusted:false decision", async () => {
        recordServerTrust(getScriptsRoot(), false);
        const res = await getGitFileAges();
        expect(res.status).toBe(403);
        const body = (await res.json()) as {ok?: boolean; error?: string};
        expect(body.ok).toBe(false);
        expect(body.error).toBe(RESTRICTED_WORKSPACE_ERROR);
    });

    it("passes again after the workspace is re-trusted", async () => {
        recordServerTrust(getScriptsRoot(), false);
        recordServerTrust(getScriptsRoot(), true);
        const res = await getGitFileAges();
        expect(res.status).toBe(200);
    });
});
