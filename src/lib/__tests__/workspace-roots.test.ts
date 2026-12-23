/**
 * workspace-roots.test.ts — the MULTI-ROOT workspace model in
 * lib/workspace-sessions.ts: the legacy single-root migration, the
 * immutable add/remove root helpers, snapshot/restore with several
 * roots at once, and the MAX_SESSIONS=12 cap surviving the new field.
 *
 * Plain node environment with a stubbed window.localStorage — the
 * same pattern ecosystem-features.test.ts uses for this store.
 */
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {stubGlobal, unstubAllGlobals} from "./helpers/runner-compat";
import {
    addSessionRoot,
    deleteSession,
    emptySessionLayout,
    loadSessions,
    makeSessionId,
    MAX_ROOTS,
    MAX_SESSIONS,
    normalizeSession,
    removeSessionRoot,
    saveSession,
    subscribeWorkspaceRoots,
    broadcastWorkspaceRoots,
    WORKSPACE_ROOTS_EVENT,
    type SessionRoot,
    type WorkspaceSession,
} from "@/lib/workspace-sessions";

// The in-memory localStorage the store tests run against (the plain
// node environment has no window).
function makeLocalStorage(): Storage {
    const store = new Map<string, string>();
    return {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => void store.set(k, String(v)),
        removeItem: (k: string) => void store.delete(k),
        clear: () => void store.clear(),
        key: (i: number) => Array.from(store.keys())[i] ?? null,
        get length() {
            return store.size;
        },
    };
}

beforeEach(() => {
    // A localStorage-carrying window whose event bus is a REAL
    // EventTarget (the broadcast tests dispatch/subscribe through it).
    const bus = new EventTarget();
    stubGlobal("window", {
        localStorage: makeLocalStorage(),
        addEventListener: bus.addEventListener.bind(bus),
        removeEventListener: bus.removeEventListener.bind(bus),
        dispatchEvent: bus.dispatchEvent.bind(bus),
    });
});

afterEach(() => {
    unstubAllGlobals();
});

/** A valid root for the tests. */
function root(slug: string, name: string, path: string): SessionRoot {
    return {slug, name, path};
}

/** A minimal valid session. */
function baseSession(overrides: Partial<WorkspaceSession> = {}): WorkspaceSession {
    return {
        id: makeSessionId(),
        name: "Multi-root",
        createdAt: Date.now(),
        layout: emptySessionLayout(),
        tabs: [],
        activeFile: "",
        terminalCount: 0,
        ...overrides,
    };
}

describe("the multi-root migration (normalizeSession)", () => {
    it("keeps a validated roots array, capped at MAX_ROOTS", () => {
        const many = Array.from({length: MAX_ROOTS + 4}, (_, i) =>
            root(`slug-${i}`, `P${i}`, `/projects/p${i}`)
        );
        const session = normalizeSession({
            id: "ws-1",
            name: "Many",
            layout: {},
            roots: many,
        });
        expect(session?.roots).toHaveLength(MAX_ROOTS);
        expect(session?.roots?.[0]?.slug).toBe("slug-0");
    });

    it("migrates the LEGACY single `root` object into a one-element array", () => {
        const session = normalizeSession({
            id: "ws-2",
            name: "Legacy",
            layout: {},
            root: {slug: "alpha", name: "Alpha", path: "/projects/alpha"},
        });
        expect(session?.roots).toEqual([{slug: "alpha", name: "Alpha", path: "/projects/alpha"}]);
    });

    it("loads pre-multi-root sessions (no root fields) as root-less", () => {
        const session = normalizeSession({
            id: "ws-3",
            name: "Old shape",
            layout: {},
            tabs: [],
            activeFile: "",
            terminalCount: 0,
        });
        expect(session).not.toBeNull();
        expect(session?.roots).toBeUndefined();
    });

    it("drops garbage roots and degrades an all-garbage array to root-less", () => {
        const mixed = normalizeSession({
            id: "ws-4",
            name: "Mixed",
            layout: {},
            roots: [
                {slug: "ok", name: "OK", path: "/ok"},
                "garbage",
                {slug: "", name: "Bad", path: "/no-slug"},
                {slug: "rel", name: "Relative", path: "not/absolute"},
            ],
        });
        expect(mixed?.roots).toEqual([{slug: "ok", name: "OK", path: "/ok"}]);

        const allBad = normalizeSession({id: "ws-5", name: "AllBad", layout: {}, roots: ["x", 42, null]});
        expect(allBad?.roots).toBeUndefined();
    });
});

describe("addSessionRoot / removeSessionRoot — immutable model edits", () => {
    it("adds roots immutably, deduped by path, capped at MAX_ROOTS", () => {
        const base = baseSession();
        const one = addSessionRoot(base, root("a", "Alpha", "/projects/alpha"));
        expect(one.roots).toHaveLength(1);
        // The original is untouched.
        expect(base.roots).toBeUndefined();

        const duplicate = addSessionRoot(one, root("a2", "Alpha again", "/projects/alpha"));
        expect(duplicate.roots).toHaveLength(1);
        expect(duplicate).toBe(one);

        let grown = one;
        for (let i = 0; i < MAX_ROOTS + 5; i++) {
            grown = addSessionRoot(grown, root(`s${i}`, `P${i}`, `/projects/p${i}`));
        }
        expect(grown.roots).toHaveLength(MAX_ROOTS);
    });

    it("removes a root by path; removing the last root returns a root-less session", () => {
        const withTwo = addSessionRoot(
            addSessionRoot(baseSession(), root("a", "Alpha", "/projects/alpha")),
            root("b", "Beta", "/projects/beta")
        );
        const afterRemove = removeSessionRoot(withTwo, "/projects/alpha");
        expect(afterRemove.roots?.map((r) => r.slug)).toEqual(["b"]);
        // Removing an unknown path changes nothing.
        expect(removeSessionRoot(afterRemove, "/nope")).toBe(afterRemove);

        const emptied = removeSessionRoot(afterRemove, "/projects/beta");
        expect(emptied.roots).toBeUndefined();
    });
});

describe("snapshot/restore with multiple roots", () => {
    it("round-trips a multi-root session through save → load", () => {
        const session = addSessionRoot(
            addSessionRoot(baseSession({name: "Frontend + Backend"}), root("fe", "Frontend", "/projects/fe")),
            root("be", "Backend", "/projects/be")
        );
        saveSession(session);
        const loaded = loadSessions().find((s) => s.id === session.id);
        expect(loaded?.roots).toEqual([
            {slug: "fe", name: "Frontend", path: "/projects/fe"},
            {slug: "be", name: "Backend", path: "/projects/be"},
        ]);
    });

    it("a re-saved edited session (root removed) persists the edit", () => {
        const session = addSessionRoot(
            addSessionRoot(baseSession(), root("fe", "Frontend", "/projects/fe")),
            root("be", "Backend", "/projects/be")
        );
        saveSession(session);
        const trimmed = removeSessionRoot(loadSessions()[0]!, "/projects/be");
        saveSession(trimmed);
        const reloaded = loadSessions().find((s) => s.id === session.id);
        expect(reloaded?.roots).toEqual([{slug: "fe", name: "Frontend", path: "/projects/fe"}]);
    });
});

describe("the 12-session cap with the new field", () => {
    it("still evicts the oldest beyond MAX_SESSIONS", () => {
        for (let i = 0; i < MAX_SESSIONS + 3; i++) {
            const roots = i % 2 === 0 ? [root(`r${i}`, `P${i}`, `/projects/p${i}`)] : undefined;
            saveSession(baseSession({
                name: `S${i}`,
                createdAt: Date.now() - (MAX_SESSIONS + 3 - i) * 1000,
                ...(roots ? {roots} : {}),
            }));
        }
        const stored = loadSessions();
        expect(stored).toHaveLength(MAX_SESSIONS);
        // The OLDEST sessions (S0, S1, S2) were evicted.
        expect(stored.map((s) => s.name)).not.toContain("S0");
        expect(stored.map((s) => s.name)).toContain(`S${MAX_SESSIONS + 2}`);
        // The surviving multi-root sessions kept their roots.
        expect(stored.some((s) => (s.roots?.length ?? 0) === 1)).toBe(true);
    });

    it("deleteSession keeps working alongside roots", () => {
        const session = addSessionRoot(baseSession(), root("x", "X", "/projects/x"));
        saveSession(session);
        expect(deleteSession(session.id)).toHaveLength(0);
    });
});

describe("the active-roots broadcast (the explorer channel)", () => {
    it("delivers the roots payload to subscribers and unsubscribes cleanly", () => {
        const seen: SessionRoot[][] = [];
        const unsubscribe = subscribeWorkspaceRoots((roots) => seen.push(roots));
        broadcastWorkspaceRoots([
            root("fe", "Frontend", "/projects/fe"),
            root("be", "Backend", "/projects/be"),
        ]);
        expect(seen).toEqual([[root("fe", "Frontend", "/projects/fe"), root("be", "Backend", "/projects/be")]]);
        unsubscribe();
        broadcastWorkspaceRoots([root("late", "Late", "/projects/late")]);
        expect(seen).toHaveLength(1);
    });

    it("uses the documented event name", () => {
        expect(WORKSPACE_ROOTS_EVENT).toBe("praxam:workspace-roots");
    });
});
