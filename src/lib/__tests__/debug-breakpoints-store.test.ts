/**
 * debug-breakpoints-store.test.ts — unit tests for the F5-survival
 * breakpoint persistence doc (src/lib/debug-breakpoints-store.ts), the
 * shared store BOTH debugger surfaces (the editor gutter and the
 * Diagnostics panel's Debug tab) read from and write to (#16):
 *
 *   ▸ round-trip — a file's specs (lines + condition / logpoint
 *     extras) survive a write→read cycle exactly, and the per-file
 *     read-modify-write only touches ITS file;
 *   ▸ validation — corrupt JSON, shape violations and junk entries
 *     degrade to "no breakpoints" (never a half-restored list);
 *   ▸ caps — the total-entry cap drops the tail, never the head;
 *   ▸ adapters — the panel/gutter shape converters keep extras attached
 *     only to existing lines.
 *
 * Plain node vitest environment with a stubbed window.localStorage —
 * the same pattern console-scrollback.test.ts uses.
 */
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {stubGlobal, unstubAllGlobals} from "./helpers/runner-compat";
import {
    capDebugBreakpointFiles,
    debugBreakpointSpecs,
    debugBreakpointsFileKey,
    DEBUG_BREAKPOINTS_MAX_ENTRIES,
    loadDebugBreakpoints,
    mergeStoredBreakpointLines,
    readDebugBreakpointsForFile,
    sanitizeDebugBreakpointsDoc,
    storedSpecsToExtras,
    storedSpecsToLines,
    writeDebugBreakpointsForFile,
} from "@/lib/debug-breakpoints-store";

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

const storage = makeLocalStorage();

beforeEach(() => {
    storage.clear();
    stubGlobal("window", {localStorage: storage});
});

afterEach(() => {
    unstubAllGlobals();
});

describe("round-trip", () => {
    it("a file's specs survive a write→read cycle (extras included)", () => {
        writeDebugBreakpointsForFile("Zm9sZGVy/L2ZpbGU=", [
            {line: 12, logMessage: "hit {x} times"},
            {line: 7, condition: "x > 3"},
            {line: 3},
        ]);
        expect(readDebugBreakpointsForFile("Zm9sZGVy/L2ZpbGU=")).toEqual([
            {line: 3},
            {line: 7, condition: "x > 3"},
            {line: 12, logMessage: "hit {x} times"},
        ]);
    });

    it("writes are per-file — other files' entries survive untouched", () => {
        writeDebugBreakpointsForFile("a", [{line: 1}, {line: 2}]);
        writeDebugBreakpointsForFile("b", [{line: 5, condition: "ok"}]);
        // Replace a's list; b's stays.
        writeDebugBreakpointsForFile("a", [{line: 9}]);
        expect(readDebugBreakpointsForFile("a")).toEqual([{line: 9}]);
        expect(readDebugBreakpointsForFile("b")).toEqual([{line: 5, condition: "ok"}]);
    });

    it("writing an empty list REMOVES the file's entry (no zombie keys)", () => {
        writeDebugBreakpointsForFile("a", [{line: 1}]);
        writeDebugBreakpointsForFile("a", []);
        expect(readDebugBreakpointsForFile("a")).toEqual([]);
        expect(Object.keys(loadDebugBreakpoints())).toEqual([]);
    });

    it("the whole document reloads from localStorage (a simulated reload)", () => {
        writeDebugBreakpointsForFile("a", [{line: 1}]);
        writeDebugBreakpointsForFile("b", [{line: 2, logMessage: "x={x}"}]);
        const files = loadDebugBreakpoints();
        expect(files["a"]).toEqual([{line: 1}]);
        expect(files["b"]).toEqual([{line: 2, logMessage: "x={x}"}]);
    });
});

describe("corrupt / hostile documents", () => {
    it("corrupt JSON degrades to no breakpoints", () => {
        storage.setItem("praxam.debug-breakpoints", "{not json");
        expect(loadDebugBreakpoints()).toEqual({});
        expect(readDebugBreakpointsForFile("a")).toEqual([]);
    });

    it("shape violations are dropped entry-by-entry, files with nothing left vanish", () => {
        storage.setItem(
            "praxam.debug-breakpoints",
            JSON.stringify({
                version: 1,
                files: {
                    good: [{line: 4, condition: "x > 1"}, {line: 2}],
                    junk: [
                        {line: 0},
                        {line: -1},
                        {line: 2.5},
                        {line: "x"},
                        "nope",
                        null,
                        {condition: "no line"},
                    ],
                    salvage: [{line: 5, condition: 42}],
                    notAnArray: {line: 1},
                    "": [{line: 1}],
                },
                savedAt: 1,
            })
        );
        const files = loadDebugBreakpoints();
        // `junk` has no valid entries left → the whole file vanishes;
        // `salvage` keeps its valid LINE (the bogus non-string condition
        // is dropped, not the entry).
        expect(Object.keys(files)).toEqual(["good", "salvage"]);
        expect(files.good).toEqual([{line: 2}, {line: 4, condition: "x > 1"}]);
        expect(files.salvage).toEqual([{line: 5}]);
    });

    it("a bare per-file map (migration-safe form) parses too", () => {
        storage.setItem("praxam.debug-breakpoints", JSON.stringify({legacy: [{line: 3}]}));
        expect(readDebugBreakpointsForFile("legacy")).toEqual([{line: 3}]);
    });

    it("duplicate lines keep the FIRST spec; conditions are single-lined + capped", () => {
        storage.setItem(
            "praxam.debug-breakpoints",
            JSON.stringify({
                files: {
                    a: [
                        {line: 7, condition: "first"},
                        {line: 7, condition: "second"},
                        {line: 8, logMessage: "a\nb"},
                        {line: 9, condition: "x".repeat(500)},
                    ],
                },
            })
        );
        expect(readDebugBreakpointsForFile("a")).toEqual([
            {line: 7, condition: "first"},
            {line: 8, logMessage: "a b"},
            {line: 9, condition: "x".repeat(200)},
        ]);
    });

    it("non-object documents return {}", () => {
        expect(sanitizeDebugBreakpointsDoc(null)).toEqual({});
        expect(sanitizeDebugBreakpointsDoc("nope")).toEqual({});
        expect(sanitizeDebugBreakpointsDoc([1, 2])).toEqual({});
        expect(sanitizeDebugBreakpointsDoc({files: "nope"})).toEqual({});
    });
});

describe("the entry cap", () => {
    it("keeps the FIRST 500 entries and drops the tail (files in insertion order)", () => {
        const files: Record<string, Array<{line: number}>> = {};
        for (let f = 0; f < 60; f++) {
            files[`file${String(f).padStart(3, "0")}`] = [
                {line: 1},
                {line: 2},
                {line: 3},
                {line: 4},
                {line: 5},
                {line: 6},
                {line: 7},
                {line: 8},
                {line: 9},
                {line: 10},
            ];
        }
        const capped = capDebugBreakpointFiles(files);
        const total = Object.values(capped).reduce((n, specs) => n + specs.length, 0);
        expect(total).toBe(DEBUG_BREAKPOINTS_MAX_ENTRIES);
        // The earliest files survive whole; everything past the cap is
        // dropped (files 000..049 fill the 500-entry budget exactly).
        expect(capped["file000"]).toHaveLength(10);
        expect(capped["file049"]).toHaveLength(10);
        expect(capped["file050"]).toBeUndefined();
        expect(capped["file059"]).toBeUndefined();
    });

    it("the cap also applies on WRITE (a runaway import can never eat the quota)", () => {
        for (let f = 0; f < 60; f++) {
            writeDebugBreakpointsForFile(`f${f}`, [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((line) => ({line})));
        }
        const total = Object.values(loadDebugBreakpoints()).reduce((n, s) => n + s.length, 0);
        expect(total).toBe(DEBUG_BREAKPOINTS_MAX_ENTRIES);
    });
});

describe("shape adapters (panel / gutter)", () => {
    it("specs → lines (ascending) and specs → extras (only non-empty extras)", () => {
        const specs = [
            {line: 9},
            {line: 4, condition: "x > 3"},
            {line: 6, logMessage: "hi"},
            {line: 2, condition: "", logMessage: ""},
        ];
        expect(storedSpecsToLines(specs)).toEqual([2, 4, 6, 9]);
        expect(storedSpecsToExtras(specs)).toEqual({
            4: {condition: "x > 3"},
            6: {logMessage: "hi"},
        });
    });

    it("lines + extras → specs drops extras of lines that no longer exist", () => {
        const specs = debugBreakpointSpecs([3, 7], {7: {condition: "ok"}, 99: {logMessage: "ghost"}});
        expect(specs).toEqual([{line: 3}, {line: 7, condition: "ok"}]);
    });

    it("mergeStoredBreakpointLines keeps surviving lines' extras and adds plain new ones", () => {
        const stored = [
            {line: 5, condition: "keep"},
            {line: 6, logMessage: "keep too"},
            {line: 7},
        ];
        // The gutter toggles: 5 stays, 6 goes, 8 is new.
        expect(mergeStoredBreakpointLines(stored, [5, 8])).toEqual([
            {line: 5, condition: "keep"},
            {line: 8},
        ]);
    });
});

describe("file keys", () => {
    it("the key is the folder/file slug pair (null-safe)", () => {
        expect(debugBreakpointsFileKey("F", "S")).toBe("F/S");
        expect(debugBreakpointsFileKey(null, undefined)).toBe("/");
    });
});
