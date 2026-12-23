/**
 * rag-pins.test.ts — the "chat with codebase" CONTEXT PINNING contract
 * (lib/rag-pins.ts): the localStorage pin store and the PURE pin merge
 * that prepends pinned file contents ahead of the semantic-search
 * chunks inside the 12,000-character budget.
 *
 *  1. THE STORE — sanitize (strings only, trim, dedup, the 10-file
 *     cap), Load/Save round-trips under a stubbed window.localStorage,
 *     corrupted storage degrades to no pins (never a throw), and the
 *     pin-limit helper the friendly note keys off.
 *  2. THE MERGE — pinned entries come FIRST (pin order), the retrieved
 *     chunks follow EXACTLY as today, @-mentioned pinned files ride
 *     once, empty/binary contents never ride, each entry stays within
 *     the per-chunk cap, and the pinned section honors the budget
 *     (partial file → the remainder; exhausted budget → later pins
 *     are skipped THIS request but the chunks still ride).
 */
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {stubGlobal, unstubAllGlobals} from "./helpers/runner-compat";
import {
    type CodebaseContextEntry,
    IsPinLimitReached,
    LoadRagPins,
    MergePinnedContext,
    type PinnedFileContent,
    PINNED_BUDGET_CHARS,
    PINNED_CHUNK_CHARS,
    RAG_PIN_CAP,
    RAG_PINS_STORAGE_KEY,
    SaveRagPins,
    sanitizeRagPins,
} from "@/lib/rag-pins";

// The localStorage stub backing the pin store (the clipboard-history
// test's pattern — a plain Map in Storage clothing).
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

let storage: Storage;

beforeEach(() => {
    storage = makeLocalStorage();
    stubGlobal("window", {localStorage: storage});
});

afterEach(() => {
    unstubAllGlobals();
});

describe("the pin store", () => {
    it("sanitizes: strings only, trimmed, deduped, capped at the pin limit", () => {
        const raw = [
            "  utils.py  ",
            "utils.py",
            42,
            null,
            "",
            "config/settings.py",
            ...Array.from({length: 12}, (_, i) => `extra-${i}.py`),
        ];
        const pins = sanitizeRagPins(raw);
        expect(pins[0]).toBe("utils.py");
        expect(pins.filter((p) => p === "utils.py")).toHaveLength(1);
        expect(pins).toHaveLength(RAG_PIN_CAP);
        expect(pins.every((p) => typeof p === "string" && p.trim() === p && p !== "")).toBe(true);
    });

    it("round-trips through localStorage under its own key", () => {
        SaveRagPins(["My Folder/utils.py", "config.py"]);
        expect(storage.getItem(RAG_PINS_STORAGE_KEY)).toContain("My Folder/utils.py");
        expect(LoadRagPins()).toEqual(["My Folder/utils.py", "config.py"]);
    });

    it("degrades to no pins on corrupted or absent storage (never a throw)", () => {
        expect(LoadRagPins()).toEqual([]);
        storage.setItem(RAG_PINS_STORAGE_KEY, "{not json");
        expect(LoadRagPins()).toEqual([]);
        storage.setItem(RAG_PINS_STORAGE_KEY, JSON.stringify({not: "an array"}));
        expect(LoadRagPins()).toEqual([]);
    });

    it("removes the key when the last pin goes away", () => {
        SaveRagPins(["a.py"]);
        SaveRagPins([]);
        expect(storage.getItem(RAG_PINS_STORAGE_KEY)).toBeNull();
    });

    it("reports the pin limit only for a NEW distinct path", () => {
        const ten = Array.from({length: RAG_PIN_CAP}, (_, i) => `pinned-${i}.py`);
        expect(IsPinLimitReached(ten, "pinned-0.py")).toBe(false);
        expect(IsPinLimitReached(ten, "another.py")).toBe(true);
        expect(IsPinLimitReached(ten.slice(0, RAG_PIN_CAP - 1), "another.py")).toBe(false);
    });
});

describe("MergePinnedContext — the request assembly merge", () => {
    /** A typical retrieved chunk from the semantic search. */
    const chunks: CodebaseContextEntry[] = [
        {file: "src/app.py", line: 10, text: "def run():\n    pass"},
        {file: "src/lib.py", line: 3, text: "x = 1"},
    ];

    it("prepends the pinned entries ahead of the retrieved chunks, exactly as today", () => {
        const pinned: PinnedFileContent[] = [
            {path: "config.py", content: "DEBUG = True"},
            {path: "My Folder/utils.py", content: "def helper():\n    return 1"},
        ];
        const merged = MergePinnedContext(pinned, chunks, PINNED_BUDGET_CHARS);
        expect(merged).toHaveLength(4);
        // Pinned first, in pin order.
        expect(merged[0]).toEqual({file: "config.py", line: 1, text: "DEBUG = True"});
        expect(merged[1]).toEqual({file: "My Folder/utils.py", line: 1, text: "def helper():\n    return 1"});
        // Then the retrieved chunks, untouched.
        expect(merged[2]).toEqual(chunks[0]);
        expect(merged[3]).toEqual(chunks[1]);
    });

    it("skips a pinned file that is ALSO @-mentioned (it rides once, via the mention)", () => {
        const pinned: PinnedFileContent[] = [
            {path: "config.py", content: "DEBUG = True"},
            {path: "src/app.py", content: "def run():\n    pass"},
        ];
        const merged = MergePinnedContext(pinned, chunks, PINNED_BUDGET_CHARS, ["src/app.py"]);
        expect(merged).toHaveLength(3);
        expect(merged.map((e) => e.file)).toEqual(["config.py", "src/app.py", "src/lib.py"]);
        // The src/app.py entry at index 1 is the retrieved CHUNK (line 10),
        // not the pin's line-1 copy.
        expect(merged[1].line).toBe(10);
    });

    it("never ships empty, whitespace-only or binary (NUL-bearing) contents", () => {
        const pinned: PinnedFileContent[] = [
            {path: "empty.py", content: ""},
            {path: "blank.py", content: "   \n\t "},
            {path: "binary.bin", content: "PK\u00003\u0004rest"},
            {path: "good.py", content: "ok = 1"},
        ];
        const merged = MergePinnedContext(pinned, chunks, PINNED_BUDGET_CHARS);
        expect(merged.map((e) => e.file)).toEqual(["good.py", "src/app.py", "src/lib.py"]);
    });

    it("chunks an oversized pin into line-aligned entries within the per-chunk cap", () => {
        // A 5,000-char file: 100 lines × 49 chars + newline = 50 chars/line.
        const line = "x".repeat(49);
        const content = Array(100).fill(line).join("\n");
        expect(content.length).toBe(4_999);
        const merged = MergePinnedContext([{path: "big.py", content}], [], PINNED_BUDGET_CHARS);
        // Every entry stays within the per-chunk cap…
        expect(merged.every((e) => e.text.length <= PINNED_CHUNK_CHARS)).toBe(true);
        // …the chunks reassemble the whole content, and each entry's line
        // number is a real file line (line-aligned cuts).
        expect(merged.map((e) => e.text).join("")).toBe(content);
        let expectedLine = 1;
        for (const entry of merged) {
            expect(entry.line).toBe(expectedLine);
            expectedLine += entry.text.split("\n").length - 1;
        }
    });

    it("honors the budget: a partially-fitting pin gets the remainder, later pins wait", () => {
        const first = "a".repeat(8_000);
        const second = "b".repeat(8_000);
        const merged = MergePinnedContext(
            [
                {path: "first.py", content: first},
                {path: "second.py", content: second},
            ],
            chunks,
            PINNED_BUDGET_CHARS
        );
        const pinnedText = merged
            .filter((e) => e.file.startsWith("first.py") || e.file.startsWith("second.py"))
            .map((e) => e.text)
            .join("");
        // The pinned section never exceeds the 12,000-char budget.
        expect(pinnedText.length).toBeLessThanOrEqual(PINNED_BUDGET_CHARS);
        // The first pin fits whole (8,000), the second gets the remaining 4,000.
        expect(pinnedText).toBe("a".repeat(8_000) + "b".repeat(4_000));
        // The retrieved chunks still ride after the pins.
        expect(merged[merged.length - 2]).toEqual(chunks[0]);
        expect(merged[merged.length - 1]).toEqual(chunks[1]);
    });

    it("keeps the chunks riding even when no pin has content (or none is pinned)", () => {
        expect(MergePinnedContext([], chunks, PINNED_BUDGET_CHARS)).toEqual(chunks);
        // Zero budget: pins are skipped, chunks unchanged.
        expect(MergePinnedContext([{path: "p.py", content: "x = 1"}], chunks, 0)).toEqual(chunks);
    });
});
