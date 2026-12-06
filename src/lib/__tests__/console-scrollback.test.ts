/**
 * console-scrollback.test.ts — unit tests for the F5-survival scrollback
 * snapshot of the persistent Python console (src/lib/console-scrollback.ts),
 * the "executed code survives a refresh" half:
 *
 *   ▸ round-trip — the entries (+ the kernel session id + the mirrored
 *     In[N] counter) survive a write→read cycle exactly;
 *   ▸ validation — unknown kinds, missing texts, bogus shapes and a
 *     corrupted document never reach the restore path (null / dropped
 *     entries, never a half-restored console);
 *   ▸ caps — a runaway print (oversized text) is truncated, and the
 *     snapshot keeps only the LAST MAX_ENTRIES entries (the tail);
 *   ▸ clear — the Clear button's contract: after it, a read finds
 *     nothing (a reload must not resurrect what the user erased).
 *
 * Plain node vitest environment with a stubbed window.localStorage —
 * the same pattern workspace-session.test.ts uses.
 */
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {stubGlobal, unstubAllGlobals} from "./helpers/runner-compat";
import {
    clearConsoleScrollback,
    readConsoleScrollback,
    writeConsoleScrollback,
    type ConsoleScrollbackDoc,
    type ConsoleScrollbackEntry,
} from "@/lib/console-scrollback";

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

beforeEach(() => {
    stubGlobal("window", {localStorage: makeLocalStorage()});
});

afterEach(() => {
    unstubAllGlobals();
});

const doc = (over: Partial<ConsoleScrollbackDoc> = {}): ConsoleScrollbackDoc => ({
    entries: [
        {kind: "in", text: "x = 41", exec: 1},
        {kind: "out", text: "41"},
        {kind: "in", text: "x + 1", exec: 2},
        {kind: "out", text: "42"},
        {kind: "sys", text: "— note —"},
    ],
    sessionId: "kernel-abc",
    execCount: 2,
    savedAt: 1_700_000_000_000,
    ...over,
});

describe("console-scrollback — round-trip", () => {
    it("returns null when nothing was saved yet.", () => {
        expect(readConsoleScrollback()).toBeNull();
    });

    it("round-trips entries + session id + the In[N] counter exactly.", () => {
        writeConsoleScrollback(doc());
        const back = readConsoleScrollback();
        // savedAt is re-stamped at WRITE time by design (the restore
        // marker wants the write moment) — everything else round-trips.
        expect(back).toEqual({...doc(), savedAt: back?.savedAt});
        expect(typeof back?.savedAt).toBe("number");
        expect(back!.savedAt).toBeGreaterThan(0);
    });

    it("round-trips figure entries (url + name).", () => {
        const withFigure = doc({
            entries: [{kind: "figure", url: "/api/figure/run1/fig.png", name: "fig.png"}],
        });
        writeConsoleScrollback(withFigure);
        const back = readConsoleScrollback();
        expect(back?.entries).toEqual(withFigure.entries);
    });
});

describe("console-scrollback — validation", () => {
    it("drops entries with unknown kinds instead of restoring them.", () => {
        writeConsoleScrollback(
            doc({
                entries: [
                    {kind: "in", text: "ok", exec: 1} as ConsoleScrollbackEntry,
                    {kind: "hacker" as unknown as ConsoleScrollbackEntry["kind"], text: "no"},
                ],
            })
        );
        const back = readConsoleScrollback();
        expect(back?.entries).toEqual([{kind: "in", text: "ok", exec: 1}]);
    });

    it("drops entries whose kind-required fields are missing.", () => {
        writeConsoleScrollback({
            entries: [
                {kind: "in"},
                {kind: "out"},
                {kind: "figure", name: "no-url"},
                {kind: "in", text: "fine", exec: 3},
            ],
            sessionId: null,
            execCount: 3,
            savedAt: 5,
        });
        const back = readConsoleScrollback();
        expect(back?.entries).toEqual([{kind: "in", text: "fine", exec: 3}]);
    });

    it("returns null for a corrupted document (a fresh console is always usable).", () => {
        window.localStorage.setItem("praxam.console.scrollback", "{not json");
        expect(readConsoleScrollback()).toBeNull();
    });
});

describe("console-scrollback — caps", () => {
    it("truncates an oversized text to its tail instead of failing the write.", () => {
        const huge = "a".repeat(10_000);
        writeConsoleScrollback(doc({entries: [{kind: "out", text: huge}]}));
        const back = readConsoleScrollback();
        expect(back?.entries[0]?.text?.length).toBe(4000);
        expect(back?.entries[0]?.text?.endsWith("a")).toBe(true);
    });

    it("keeps only the LAST 300 entries (the recent tail survives).", () => {
        const entries: ConsoleScrollbackEntry[] = Array.from({length: 400}, (_, i) => ({
            kind: "out",
            text: `line-${i}`,
        }));
        writeConsoleScrollback(doc({entries}));
        const back = readConsoleScrollback();
        expect(back?.entries.length).toBe(300);
        expect(back?.entries[0]?.text).toBe("line-100");
        expect(back?.entries[299]?.text).toBe("line-399");
    });
});

describe("console-scrollback — clear", () => {
    it("after Clear a read finds nothing (a reload must not resurrect erased output).", () => {
        writeConsoleScrollback(doc());
        clearConsoleScrollback();
        expect(readConsoleScrollback()).toBeNull();
    });
});
