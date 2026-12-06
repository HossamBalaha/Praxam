/**
 * The v0.3.1 ecosystem-round unit tests: the workspace SESSIONS store
 * (named presets — distinct from lib/workspace-session's F5 snapshot),
 * the runtime-provision planner and the API
 * mock generator.
 */
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {stubGlobal, unstubAllGlobals} from "./helpers/runner-compat";
import {
    deleteSession,
    describeSession,
    loadSessions,
    makeSessionId,
    normalizeSession,
    saveSession,
    emptySessionLayout,
} from "@/lib/workspace-sessions";
import {detectPlatform, orderedPlatforms, planForRuntime, PROVISION_PLANS} from "@/lib/runtime-provision";
import {generateMockResponse} from "@/lib/api-mock";

// The in-memory localStorage the store tests run against (the plain
// node environment has no window — the suite's established pattern).
function makeLocalStorage(): Storage {
    const store = new Map<string, string>();
    return {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => void store.set(k, String(v)),
        removeItem: (k: string) => void store.delete(k),
        clear: () => store.clear(),
        key: (i: number) => Array.from(store.keys())[i] ?? null,
        get length() {
            return store.size;
        },
    };
}

describe("the workspace-sessions store", () => {
    beforeEach(() => {
        stubGlobal("window", {localStorage: makeLocalStorage()});
    });

    afterEach(() => {
        unstubAllGlobals();
    });

    it("normalizes valid records and drops corrupted ones", () => {
        const good = normalizeSession({
            id: "ws-1",
            name: "Debugging",
            createdAt: Date.now(),
            layout: {sidebarVisible: false, bottomPanelOpen: true, bottomTab: "terminal", splitPaneOpen: true, splitOrientation: "down", aiChatOpen: false, distractionFree: false},
            tabs: [{folder: "f", file: "x", name: "x.py"}],
            activeFile: "x.py",
            terminalCount: 2,
        });
        expect(good?.name).toBe("Debugging");
        expect(good?.layout.splitOrientation).toBe("down");
        expect(normalizeSession({id: "", name: "x"})).toBeNull();
        expect(normalizeSession("junk")).toBeNull();
        // Unknown layout fields fall back to the safe defaults.
        const sparse = normalizeSession({id: "ws-2", name: "Sparse", layout: {}});
        expect(sparse?.layout).toEqual(emptyLayoutDefaults());
        function emptyLayoutDefaults() {
            return emptySessionLayout();
        }
    });

    it("saves, lists newest-first, deletes — capped and corruption-proof", () => {
        const first = saveSession({id: makeSessionId(), name: "One", createdAt: Date.now(), layout: emptySessionLayout(), tabs: [], activeFile: "", terminalCount: 0});
        expect(first).toHaveLength(1);
        const second = saveSession({id: makeSessionId(), name: "Two", createdAt: Date.now(), layout: emptySessionLayout(), tabs: [], activeFile: "", terminalCount: 1});
        expect(second[0]!.name).toBe("Two");
        expect(loadSessions().map((s) => s.name)).toContain("One");
        const after = deleteSession(second[0]!.id);
        expect(after.some((s) => s.name === "Two")).toBe(false);
        expect(after.some((s) => s.name === "One")).toBe(true);
    });

    it("describes a session in one honest line", () => {
        const line = describeSession({
            id: "ws", name: "Paper writing", createdAt: Date.now(),
            layout: emptySessionLayout(), tabs: [{folder: "f", file: "a", name: "a.py"}, {folder: "f", file: "b", name: "b.py"}],
            activeFile: "a.py", terminalCount: 1,
        });
        expect(line).toContain("2 tabs");
        expect(line).toContain("1 terminal");
        expect(line).toContain("just now");
    });
});

describe("the runtime-provision planner", () => {
    it("maps runtimes and language aliases to plans with per-platform commands", () => {
        const python = planForRuntime("python");
        expect(python?.commands.windows).toContain("winget");
        expect(python?.commands.linux).toContain("apt");
        expect(planForRuntime("r")?.id).toBe("rscript");
        expect(planForRuntime("c")?.id).toBe("gcc");
        expect(planForRuntime("typescript")?.id).toBe("tsx");
        expect(planForRuntime("definitely-not-a-runtime")).toBeNull();
    });

    it("covers every runtime the IDE knows and detects platforms", () => {
        for (const id of ["python", "node", "tsx", "octave", "rscript", "julia"]) {
            expect(PROVISION_PLANS[id]).toBeTruthy();
        }
        expect(detectPlatform("Mozilla/5.0 (Windows NT 10.0)")).toBe("windows");
        expect(detectPlatform("Mozilla/5.0 (Macintosh)")).toBe("macos");
        expect(detectPlatform("Mozilla/5.0 (X11; Linux)")).toBe("linux");
        expect(orderedPlatforms("macos")).toEqual(["macos", "windows", "linux"]);
    });
});

describe("the API mock generator", () => {
    it("is deterministic per request (no Math.random drift)", () => {
        const a = generateMockResponse("https://api.example.com/users", "GET");
        const b = generateMockResponse("https://api.example.com/users", "GET");
        expect(a.bodyText).toBe(b.bodyText);
        expect(a.headers["x-praxam-mock"]).toBe("1");
    });

    it("shapes the payload per method and echoes the body", () => {
        const list = generateMockResponse("https://api.example.com/users", "GET");
        const listJson = JSON.parse(list.bodyText) as {users?: unknown[]; __mock?: boolean};
        expect(listJson.users).toHaveLength(3);
        expect(listJson.__mock).toBe(true);
        const created = generateMockResponse("https://api.example.com/users", "POST", JSON.stringify({name: "Ada", age: 36}));
        const createdJson = JSON.parse(created.bodyText) as {name?: string; age?: number};
        expect(created.status).toBe(201);
        expect(createdJson.name).toBe("Ada");
        expect(createdJson.age).toBe(36);
        const deleted = generateMockResponse("https://api.example.com/users/42", "DELETE");
        const deletedJson = JSON.parse(deleted.bodyText) as {ok?: boolean};
        expect(deletedJson.ok).toBe(true);
    });

    it("answers GraphQL bodies with a data envelope for the first field", () => {
        const mock = generateMockResponse(
            "https://api.example.com/graphql",
            "POST",
            JSON.stringify({query: "query Users { users { id } }", variables: {}})
        );
        const parsed = JSON.parse(mock.bodyText) as {data?: {users?: unknown}};
        expect(parsed.data?.users).toBeTruthy();
    });
});
