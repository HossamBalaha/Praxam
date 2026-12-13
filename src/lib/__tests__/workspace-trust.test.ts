/**
 * workspace-trust.test.ts — unit tests for the per-workspace trust
 * store (src/lib/workspace-trust.ts).
 *
 * The node vitest environment has no DOM, so window/localStorage are
 * installed per-test via the runner-compat stubGlobal with an in-memory
 * Storage (the same pattern ai-sampling-storage.test.ts uses).
 *
 * Covered contract:
 * - a fresh root is "undecided" (the gate stays closed)
 * - decide(true) → "trusted"; decide(false) → "restricted"
 * - decisions are per-root (two roots decide independently)
 * - re-deciding overwrites (decidedAt refreshes)
 * - clearWorkspaceTrust returns the root to "undecided"
 * - corrupt JSON in storage → treated as empty (never throws)
 * - praxam:trust-changed fires on every mutation, never on reads
 * - dismissal cooldown math (#67): the pure isDismissalInCooldown
 *   helper (absent/fresh/aged/boundary/invalid timestamps)
 * - dismissal persistence (#67): recordTrustDismissal survives a
 *   fresh session, a decision clears it
 * - project identity (#68): isValidProjectId shape, double-keyed
 *   decisions, adoption at a new path (the moved/clone flow), the
 *   lazy-mint backfill link, path decision precedence
 * - audit log (#71): append with the right source, newest-first read,
 *   100-entry cap with the oldest dropped, clearTrustLog
 * - backward-compat: v1 flat docs (older builds) parse; corrupt log
 *   docs are ignored
 */
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {stubGlobal, unstubAllGlobals} from "./helpers/runner-compat";
import {
    adoptProjectTrust,
    clearTrustLog,
    clearWorkspaceTrust,
    getTrustDismissal,
    getWorkspaceTrustStatus,
    isDismissalInCooldown,
    isValidProjectId,
    linkWorkspaceTrustProject,
    listWorkspaceTrust,
    parseStoredDoc,
    projectTrustKey,
    readTrustLog,
    recordTrustDismissal,
    resetWorkspaceTrustForTests,
    setWorkspaceTrust,
    TRUST_DISMISSAL_COOLDOWN_MS,
    TRUST_LOG_CAP,
    workspaceAllowsExecution,
    WORKSPACE_TRUST_KEY,
    WORKSPACE_TRUST_LOG_KEY,
} from "@/lib/workspace-trust";

class MemoryStorage {
    private map = new Map<string, string>();
    getItem(k: string): string | null {
        return this.map.get(k) ?? null;
    }
    setItem(k: string, v: string): void {
        this.map.set(k, v);
    }
    removeItem(k: string): void {
        this.map.delete(k);
    }
    key(i: number): string | null {
        return [...this.map.keys()][i] ?? null;
    }
    get length(): number {
        return this.map.size;
    }
    clear(): void {
        this.map.clear();
    }
}

/** The stubbed window's storage (typed for direct payload crafting). */
function storage(): MemoryStorage {
    return (window as unknown as {localStorage: MemoryStorage}).localStorage;
}

/** Fresh page load: drop ONLY the module cache. The storage docs are
 *  captured and restored verbatim, so the next read re-hydrates from
 *  storage exactly like a new session (resetWorkspaceTrustForTests
 *  wipes both, so the payloads are put back by hand). */
function reloadSession(): void {
    const trust = storage().getItem(WORKSPACE_TRUST_KEY);
    const log = storage().getItem(WORKSPACE_TRUST_LOG_KEY);
    resetWorkspaceTrustForTests();
    if (trust !== null) storage().setItem(WORKSPACE_TRUST_KEY, trust);
    if (log !== null) storage().setItem(WORKSPACE_TRUST_LOG_KEY, log);
}

beforeEach(() => {
    stubGlobal("window", {localStorage: new MemoryStorage(), dispatchEvent: vi.fn(() => true)});
    resetWorkspaceTrustForTests();
});

afterEach(() => {
    unstubAllGlobals();
    resetWorkspaceTrustForTests();
});

describe("workspace trust store", () => {
    it("a fresh root is undecided — the execution gate stays closed", () => {
        expect(getWorkspaceTrustStatus("/repo/a")).toBe("undecided");
        expect(workspaceAllowsExecution("/repo/a")).toBe(false);
    });

    it("decide(true) → trusted, decide(false) → restricted", () => {
        setWorkspaceTrust("/repo/a", true);
        expect(getWorkspaceTrustStatus("/repo/a")).toBe("trusted");
        expect(workspaceAllowsExecution("/repo/a")).toBe(true);
        setWorkspaceTrust("/repo/a", false);
        expect(getWorkspaceTrustStatus("/repo/a")).toBe("restricted");
        expect(workspaceAllowsExecution("/repo/a")).toBe(false);
    });

    it("decisions are per-root — two checkouts decide independently", () => {
        setWorkspaceTrust("/repo/a", true);
        expect(getWorkspaceTrustStatus("/repo/b")).toBe("undecided");
        expect(workspaceAllowsExecution("/repo/b")).toBe(false);
        setWorkspaceTrust("/repo/b", false);
        expect(workspaceAllowsExecution("/repo/a")).toBe(true);
    });

    it("re-deciding overwrites the earlier decision", () => {
        setWorkspaceTrust("/repo/a", true);
        setWorkspaceTrust("/repo/a", true); // idempotent
        setWorkspaceTrust("/repo/a", false);
        expect(workspaceAllowsExecution("/repo/a")).toBe(false);
    });

    it("clearWorkspaceTrust returns the root to undecided", () => {
        setWorkspaceTrust("/repo/a", true);
        clearWorkspaceTrust("/repo/a");
        expect(getWorkspaceTrustStatus("/repo/a")).toBe("undecided");
    });

    it("listWorkspaceTrust lists every recorded decision with its root", () => {
        setWorkspaceTrust("/repo/a", true);
        setWorkspaceTrust("/repo/b", false);
        const rows = listWorkspaceTrust();
        expect(rows.map((r) => r.root).sort()).toEqual(["/repo/a", "/repo/b"]);
        expect(rows.find((r) => r.root === "/repo/a")?.trusted).toBe(true);
        expect(rows.find((r) => r.root === "/repo/b")?.trusted).toBe(false);
    });

    it("hydrates from storage on a fresh page load (cache miss → read)", () => {
        // Craft the persisted payload directly (what a previous session
        // wrote); the module cache is empty (beforeEach reset), so this
        // read MUST hydrate from storage.
        storage().setItem(
            WORKSPACE_TRUST_KEY,
            JSON.stringify({"/repo/a": {trusted: true, decidedAt: 12345, root: "/repo/a"}})
        );
        expect(getWorkspaceTrustStatus("/repo/a")).toBe("trusted");
        expect(workspaceAllowsExecution("/repo/a")).toBe(true);
    });

    it("corrupt storage JSON is treated as empty — never throws", () => {
        storage().setItem(WORKSPACE_TRUST_KEY, "{not json");
        resetWorkspaceTrustForTests();
        expect(getWorkspaceTrustStatus("/repo/a")).toBe("undecided");
        expect(() => listWorkspaceTrust()).not.toThrow();
    });

    it("fires praxam:trust-changed on mutations, never on reads", () => {
        const dispatch = window.dispatchEvent as unknown as ReturnType<typeof vi.fn>;
        getWorkspaceTrustStatus("/repo/a"); // read
        expect(dispatch).not.toHaveBeenCalled();
        setWorkspaceTrust("/repo/a", true);
        expect(dispatch).toHaveBeenCalled();
        dispatch.mockClear();
        clearWorkspaceTrust("/repo/a");
        expect(dispatch).toHaveBeenCalled();
    });
});

describe("dismissal cooldown math (#67) — isDismissalInCooldown", () => {
    const NOW = 1_700_000_000_000;

    it("no dismissal recorded → no cooldown (the auto-open may fire)", () => {
        expect(isDismissalInCooldown(undefined, NOW)).toBe(false);
    });

    it("a fresh dismissal is cooling down", () => {
        expect(isDismissalInCooldown(NOW - 1000, NOW)).toBe(true);
        expect(isDismissalInCooldown(NOW, NOW)).toBe(true);
    });

    it("a dismissal older than 24h is out of the cooldown", () => {
        expect(isDismissalInCooldown(NOW - TRUST_DISMISSAL_COOLDOWN_MS - 1, NOW)).toBe(false);
    });

    it("the 24h boundary: exactly 24h old is NOT cooling (>= drops out)", () => {
        expect(isDismissalInCooldown(NOW - TRUST_DISMISSAL_COOLDOWN_MS, NOW)).toBe(false);
        expect(isDismissalInCooldown(NOW - TRUST_DISMISSAL_COOLDOWN_MS + 1, NOW)).toBe(true);
    });

    it("invalid timestamps never suppress (null / 0 / NaN / negative)", () => {
        expect(isDismissalInCooldown(null, NOW)).toBe(false);
        expect(isDismissalInCooldown(0, NOW)).toBe(false);
        expect(isDismissalInCooldown(Number.NaN, NOW)).toBe(false);
        expect(isDismissalInCooldown(-123, NOW)).toBe(false);
    });

    it("a future timestamp (clock skew) counts as cooling — conservative", () => {
        expect(isDismissalInCooldown(NOW + 60_000, NOW)).toBe(true);
    });
});

describe("dismissal persistence (#67)", () => {
    it("recordTrustDismissal persists a timestamp the next session sees", () => {
        recordTrustDismissal("/repo/a");
        const at = getTrustDismissal("/repo/a");
        expect(typeof at).toBe("number");
        expect(at).toBeGreaterThan(0);
        // Fresh session: cache dropped, storage intact → still there.
        const persisted = storage().getItem(WORKSPACE_TRUST_KEY);
        reloadSession();
        expect(getTrustDismissal("/repo/a")).toBe(at);
        expect(persisted).toContain("dismissals");
    });

    it("a root without a dismissal reads undefined", () => {
        expect(getTrustDismissal("/repo/a")).toBeUndefined();
    });

    it("an explicit decision clears the dismissal — keep restricted too", () => {
        recordTrustDismissal("/repo/a");
        expect(getTrustDismissal("/repo/a")).toBeDefined();
        setWorkspaceTrust("/repo/a", false);
        expect(getTrustDismissal("/repo/a")).toBeUndefined();
        recordTrustDismissal("/repo/b");
        setWorkspaceTrust("/repo/b", true);
        expect(getTrustDismissal("/repo/b")).toBeUndefined();
    });

    it("the dismissal survives a decision on a DIFFERENT root", () => {
        recordTrustDismissal("/repo/a");
        setWorkspaceTrust("/repo/b", true);
        expect(getTrustDismissal("/repo/a")).toBeDefined();
    });

    it("clearWorkspaceTrust also forgets the dismissal", () => {
        recordTrustDismissal("/repo/a");
        clearWorkspaceTrust("/repo/a");
        expect(getTrustDismissal("/repo/a")).toBeUndefined();
    });
});

describe("project identity (#68)", () => {
    it("isValidProjectId: 1–64 chars of [A-Za-z0-9_-] pass, the rest fail", () => {
        expect(isValidProjectId("a")).toBe(true);
        expect(isValidProjectId("A-b_9")).toBe(true);
        expect(isValidProjectId("a".repeat(64))).toBe(true);
        expect(isValidProjectId("0d3f8a6e-1b2c-4d5e-9f8a-7b6c5d4e3f21")).toBe(true); // UUID
        expect(isValidProjectId("")).toBe(false);
        expect(isValidProjectId("a".repeat(65))).toBe(false);
        expect(isValidProjectId("has space")).toBe(false);
        expect(isValidProjectId("has/slash")).toBe(false);
        expect(isValidProjectId("has.dot")).toBe(false);
        expect(isValidProjectId("../evil")).toBe(false);
        expect(isValidProjectId(undefined)).toBe(false);
        expect(isValidProjectId(42)).toBe(false);
        expect(isValidProjectId(null)).toBe(false);
    });

    it("projectTrustKey namespaces the identity key", () => {
        expect(projectTrustKey("abc-123")).toBe("project:abc-123");
    });

    it("setWorkspaceTrust double-keys the decision under path + identity", () => {
        setWorkspaceTrust("/repo/a", true, "pid-1");
        expect(getWorkspaceTrustStatus("/repo/a")).toBe("trusted");
        expect(getWorkspaceTrustStatus(projectTrustKey("pid-1"))).toBe("trusted");
        // The stored doc carries both entries.
        const doc = parseStoredDoc(storage().getItem(WORKSPACE_TRUST_KEY));
        expect(doc.entries["/repo/a"]?.trusted).toBe(true);
        expect(doc.entries["project:pid-1"]?.trusted).toBe(true);
    });

    it("an invalid projectId is ignored — path key only, no crash", () => {
        setWorkspaceTrust("/repo/a", true, "../evil id");
        expect(getWorkspaceTrustStatus("/repo/a")).toBe("trusted");
        expect(getWorkspaceTrustStatus(projectTrustKey("../evil id"))).toBe("undecided");
    });

    it("the moved/clone flow: a fresh session at a NEW path adopts the identity's decision", () => {
        setWorkspaceTrust("/old/checkout", true, "pid-1");
        // Fresh session (cache dropped, storage intact) at the new path.
        reloadSession();
        expect(getWorkspaceTrustStatus("/new/checkout")).toBe("undecided");
        expect(adoptProjectTrust("/new/checkout", "pid-1")).toBe(true);
        expect(getWorkspaceTrustStatus("/new/checkout")).toBe("trusted");
        expect(workspaceAllowsExecution("/new/checkout")).toBe(true);
    });

    it("adoption keeps the identity's original decision time and clears a pending dismissal", () => {
        const doc0 = parseStoredDoc(storage().getItem(WORKSPACE_TRUST_KEY));
        expect(doc0.entries).toEqual({});
        setWorkspaceTrust("/old", false, "pid-2");
        reloadSession();
        recordTrustDismissal("/new");
        expect(adoptProjectTrust("/new", "pid-2")).toBe(true);
        expect(getWorkspaceTrustStatus("/new")).toBe("restricted");
        expect(getTrustDismissal("/new")).toBeUndefined();
        // The identity entry itself is untouched (still adoptable again).
        expect(getWorkspaceTrustStatus(projectTrustKey("pid-2"))).toBe("restricted");
    });

    it("the path's own decision wins — no re-adoption over a decided root", () => {
        setWorkspaceTrust("/repo/a", true, "pid-1");
        reloadSession();
        // The user then RESTRICTED this particular checkout.
        setWorkspaceTrust("/repo/a", false);
        expect(adoptProjectTrust("/repo/a", "pid-1")).toBe(false);
        expect(getWorkspaceTrustStatus("/repo/a")).toBe("restricted");
    });

    it("adoption without an identity decision adopts nothing", () => {
        setWorkspaceTrust("/repo/a", true); // no projectId
        expect(adoptProjectTrust("/repo/b", "pid-none")).toBe(false);
        expect(getWorkspaceTrustStatus("/repo/b")).toBe("undecided");
    });

    it("adoption with an invalid projectId is a no-op", () => {
        setWorkspaceTrust("/old", true, "pid-1");
        expect(adoptProjectTrust("/new", "../../etc")).toBe(false);
        expect(getWorkspaceTrustStatus("/new")).toBe("undecided");
    });

    it("linkWorkspaceTrustProject backfills the identity key for an already-decided root", () => {
        setWorkspaceTrust("/repo/a", true); // decided before the identity existed
        expect(linkWorkspaceTrustProject("/repo/a", "pid-9")).toBe(true);
        expect(getWorkspaceTrustStatus(projectTrustKey("pid-9"))).toBe("trusted");
        // Idempotent: a second link changes nothing.
        expect(linkWorkspaceTrustProject("/repo/a", "pid-9")).toBe(false);
        // An undecided root has nothing to link.
        expect(linkWorkspaceTrustProject("/repo/b", "pid-9")).toBe(false);
    });

    it("clearWorkspaceTrust forgets the identity key too (when known) — a reset stays reset", () => {
        setWorkspaceTrust("/repo/a", true, "pid-1");
        clearWorkspaceTrust("/repo/a", "pid-1");
        expect(getWorkspaceTrustStatus("/repo/a")).toBe("undecided");
        expect(adoptProjectTrust("/repo/a", "pid-1")).toBe(false);
    });

    it("listWorkspaceTrust hides the project: bookkeeping keys", () => {
        setWorkspaceTrust("/repo/a", true, "pid-1");
        const roots = listWorkspaceTrust().map((r) => r.root);
        expect(roots).toEqual(["/repo/a"]);
        expect(roots.some((r) => r.startsWith("project:"))).toBe(false);
    });
});

describe("trust audit log (#71)", () => {
    it("decisions, dismissals and adoptions append with the right source", () => {
        setWorkspaceTrust("/repo/a", true, "pid-1");
        recordTrustDismissal("/repo/b");
        reloadSession();
        adoptProjectTrust("/repo/c", "pid-1");
        const log = readTrustLog();
        expect(log).toHaveLength(3);
        // Newest first.
        expect(log[0]).toMatchObject({root: "/repo/c", projectId: "pid-1", trusted: true, source: "adopted"});
        expect(log[1]).toMatchObject({root: "/repo/b", trusted: false, source: "dismissal"});
        expect(log[2]).toMatchObject({root: "/repo/a", projectId: "pid-1", trusted: true, source: "decision"});
        // ISO timestamps.
        for (const row of log) expect(new Date(row.at).toISOString()).toBe(row.at);
    });

    it("readTrustLog is newest-first", () => {
        setWorkspaceTrust("/repo/a", true);
        setWorkspaceTrust("/repo/b", false);
        const log = readTrustLog();
        expect(log[0].root).toBe("/repo/b");
        expect(log[1].root).toBe("/repo/a");
    });

    it("caps at 100 entries — the OLDEST drop", () => {
        for (let i = 1; i <= TRUST_LOG_CAP + 5; i++) {
            setWorkspaceTrust(`/repo/${i}`, i % 2 === 0);
        }
        const log = readTrustLog();
        expect(log).toHaveLength(TRUST_LOG_CAP);
        // Newest = /repo/105; the oldest KEPT = /repo/6 (1–5 dropped).
        expect(log[0].root).toBe(`/repo/${TRUST_LOG_CAP + 5}`);
        expect(log[log.length - 1].root).toBe("/repo/6");
        expect(log.some((r) => r.root === "/repo/5")).toBe(false);
    });

    it("clearTrustLog wipes the log", () => {
        setWorkspaceTrust("/repo/a", true);
        expect(readTrustLog()).toHaveLength(1);
        clearTrustLog();
        expect(readTrustLog()).toEqual([]);
        expect(storage().getItem(WORKSPACE_TRUST_LOG_KEY)).toBeNull();
    });

    it("a corrupt log doc is ignored — reads return empty, appends recover", () => {
        storage().setItem(WORKSPACE_TRUST_LOG_KEY, "{not json");
        expect(readTrustLog()).toEqual([]);
        setWorkspaceTrust("/repo/a", true);
        expect(readTrustLog()).toHaveLength(1);
    });
});

describe("backward-compatible stored docs (#67/#68)", () => {
    it("a v1 flat doc (older build) parses: entries load, no dismissals", () => {
        const v1 = {
            "/repo/a": {trusted: true, decidedAt: 12345, root: "/repo/a"},
            "/repo/b": {trusted: false, decidedAt: 12346, root: "/repo/b"},
        };
        const doc = parseStoredDoc(JSON.stringify(v1));
        expect(doc.entries).toEqual(v1);
        expect(doc.dismissals).toEqual({});
    });

    it("a v1 doc in storage hydrates and survives a new write (migration keeps other roots)", () => {
        storage().setItem(
            WORKSPACE_TRUST_KEY,
            JSON.stringify({"/repo/old": {trusted: true, decidedAt: 1, root: "/repo/old"}})
        );
        reloadSession(); // fresh session reads the v1 doc
        expect(getWorkspaceTrustStatus("/repo/old")).toBe("trusted");
        setWorkspaceTrust("/repo/new", false, "pid-1");
        // The doc is now v2 — the old root's decision is intact.
        const doc = parseStoredDoc(storage().getItem(WORKSPACE_TRUST_KEY));
        expect(doc.v).toBe(2);
        expect(doc.entries["/repo/old"]?.trusted).toBe(true);
        expect(doc.entries["/repo/new"]?.trusted).toBe(false);
        expect(doc.dismissals).toEqual({});
        // And a later fresh session still sees both.
        reloadSession();
        expect(getWorkspaceTrustStatus("/repo/old")).toBe("trusted");
        expect(getWorkspaceTrustStatus("/repo/new")).toBe("restricted");
    });

    it("empty / non-object docs parse empty, never throw", () => {
        expect(parseStoredDoc(null).entries).toEqual({});
        expect(parseStoredDoc("").entries).toEqual({});
        expect(parseStoredDoc("[]").entries).toEqual({});
        expect(parseStoredDoc('"a string"').entries).toEqual({});
        expect(parseStoredDoc("{bad").entries).toEqual({});
        // A v2 doc with a corrupt dismissals map degrades gracefully.
        const doc = parseStoredDoc(JSON.stringify({v: 2, entries: {"/r": {trusted: true, decidedAt: 1, root: "/r"}}, dismissals: "nope"}));
        expect(doc.entries["/r"]?.trusted).toBe(true);
        expect(doc.dismissals).toEqual({});
    });
});
