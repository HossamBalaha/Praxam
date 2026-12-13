/**
 * clipboard-history.test — the Win+V-style copy-history store's
 * contract, pinned with a stubbed window.localStorage (the same pattern
 * workspace-session.test.ts uses).
 *
 *  1. RECORDING — every text lands newest-first with its source badge.
 *  2. DEDUPE — re-copying an entry moves it back to the top with a fresh
 *     stamp, never a duplicate row.
 *  3. SIZE CAP — the configured clipboardHistoryMax evicts the oldest.
 *  4. ENABLE SWITCH — recording stops entirely while disabled.
 *  5. PERSISTENCE — the store round-trips through localStorage and a
 *     fresh load (the reset hook) re-reads it.
 *  6. REMOVE / CLEAR — single-entry and whole-store deletion notify.
 *  7. ENTRY CAP — a giant dump is capped at 64 KB per entry.
 *
 * RUNNER NOTE: this file runs identically under vitest AND `bun test`.
 * Bun executes every test file in ONE shared process (one module
 * instance) and does not implement vi.resetModules() — so per-test
 * freshness comes from the store's own ResetClipboardHistoryForTests()
 * hook (the pyright-lsp reset-for-tests pattern), and the settings cache
 * is pinned deterministically through saveSettings() instead of a module
 * re-import.
 */
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {stubGlobal, unstubAllGlobals} from "./helpers/runner-compat";
import {DEFAULT_SETTINGS, saveSettings} from "@/lib/settings";
import {
    ClearClipboardHistory,
    ClipboardRingEntry,
    ClipboardRingSlots,
    CLIPBOARD_RING_SIZE,
    GetClipboardHistory,
    InitClipboardHistory,
    RecordClipboardText,
    RemoveClipboardHistoryItem,
    ResetClipboardHistoryForTests,
    SubscribeClipboardHistory,
} from "@/lib/ClipboardHistory";

// The localStorage stub backing the store + the settings cache.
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
    stubGlobal("window", {localStorage: storage, dispatchEvent: () => true});
    // Fresh store state per test — the next read re-hydrates from the
    // stubbed localStorage below (runner-agnostic; see RUNNER NOTE).
    ResetClipboardHistoryForTests();
    // Fresh settings: enabled + the default 50-entry cap (writeSettings
    // updates the module cache directly — deterministic under both
    // runners regardless of which suite loaded the settings module
    // first).
    saveSettings({...DEFAULT_SETTINGS});
});

afterEach(() => {
    unstubAllGlobals();
});

describe("ClipboardHistory — the Win+V store contract", () => {
    it("records every copy newest-first with its source badge", () => {
        RecordClipboardText("first", "selection");
        RecordClipboardText("second", "app");
        const items = GetClipboardHistory();
        // Newest first, sources carried.
        expect(items.map((i) => i.text)).toEqual(["second", "first"]);
        expect(items[0].source).toBe("app");
        expect(items[1].source).toBe("selection");
    });

    it("dedupes re-copies by moving the entry back to the top", () => {
        RecordClipboardText("a", "selection");
        RecordClipboardText("b", "selection");
        RecordClipboardText("a", "app");
        const items = GetClipboardHistory();
        // One "a" only — moved to the top with the fresh source.
        expect(items.map((i) => i.text)).toEqual(["a", "b"]);
        expect(items[0].source).toBe("app");
    });

    it("skips copies shorter than the configured minimum size", () => {
        saveSettings({...DEFAULT_SETTINGS, clipboardHistoryMinChars: 4});
        // Single-character copies never land in the history.
        RecordClipboardText("x", "selection");
        expect(GetClipboardHistory()).toHaveLength(0);
        // A copy at exactly the threshold records.
        RecordClipboardText("abcd", "selection");
        expect(GetClipboardHistory().map((i) => i.text)).toEqual(["abcd"]);
        // Longer copies record normally.
        RecordClipboardText("longer text", "selection");
        expect(GetClipboardHistory()).toHaveLength(2);
    });

    it("keeps the duplicate's original position under the keep policy", () => {
        saveSettings({...DEFAULT_SETTINGS, clipboardHistoryDedupe: "keep"});
        RecordClipboardText("a", "selection");
        RecordClipboardText("b", "selection");
        RecordClipboardText("c", "selection");
        // Re-copying "a" refreshes its stamp but does NOT reorder.
        const before = GetClipboardHistory().map((i) => i.text);
        RecordClipboardText("a", "app");
        const after = GetClipboardHistory();
        expect(before).toEqual(["c", "b", "a"]);
        expect(after.map((i) => i.text)).toEqual(["c", "b", "a"]);
        expect(after[2].source).toBe("app");
        // The default policy (top) still reorders.
        saveSettings({...DEFAULT_SETTINGS, clipboardHistoryDedupe: "top"});
        RecordClipboardText("a", "app");
        expect(GetClipboardHistory().map((i) => i.text)).toEqual(["a", "c", "b"]);
    });

    it("excludes programmatic app copies when record-app-copies is off", () => {
        saveSettings({...DEFAULT_SETTINGS, clipboardRecordAppCopies: false});
        // User selections keep recording.
        RecordClipboardText("user-copy", "selection");
        expect(GetClipboardHistory().map((i) => i.text)).toEqual(["user-copy"]);
        // Tool-button copies are skipped entirely.
        RecordClipboardText("tool-button-copy", "app");
        expect(GetClipboardHistory().map((i) => i.text)).toEqual(["user-copy"]);
    });

    it("evicts the oldest entries beyond the configured max", () => {
        saveSettings({...DEFAULT_SETTINGS, clipboardHistoryMax: 3});
        for (let i = 0; i < 6; i++) {
            RecordClipboardText(`entry-${i}`, "selection");
        }
        const items = GetClipboardHistory();
        // Only the THREE newest survive.
        expect(items.map((i) => i.text)).toEqual(["entry-5", "entry-4", "entry-3"]);
    });

    it("stops recording entirely while the feature is disabled", () => {
        saveSettings({...DEFAULT_SETTINGS, clipboardHistoryEnabled: false});
        RecordClipboardText("while-disabled", "selection");
        expect(GetClipboardHistory()).toHaveLength(0);
        // Re-enabling resumes recording.
        saveSettings({...DEFAULT_SETTINGS, clipboardHistoryEnabled: true});
        RecordClipboardText("after-enable", "selection");
        expect(GetClipboardHistory().map((i) => i.text)).toEqual(["after-enable"]);
    });

    it("round-trips the store through localStorage for a fresh load", () => {
        RecordClipboardText("persisted", "app");
        // A fresh load (the reset hook drops the in-memory store) re-reads
        // the same entries from localStorage.
        ResetClipboardHistoryForTests();
        expect(GetClipboardHistory().map((i) => i.text)).toEqual(["persisted"]);
    });

    it("removes one entry and clears the whole store, notifying subscribers", () => {
        RecordClipboardText("keep", "selection");
        RecordClipboardText("drop", "selection");
        // Subscribe to the change notifications.
        const changes: number[] = [];
        const unsubscribe = SubscribeClipboardHistory(() => changes.push(1));
        const items = GetClipboardHistory();
        RemoveClipboardHistoryItem(items.find((i) => i.text === "drop")!.id);
        expect(GetClipboardHistory().map((i) => i.text)).toEqual(["keep"]);
        ClearClipboardHistory();
        expect(GetClipboardHistory()).toHaveLength(0);
        // Both mutations notified.
        expect(changes.length).toBe(2);
        unsubscribe();
    });

    it("caps a giant dump at 64 KB per entry", () => {
        const giant = "x".repeat(100_000);
        RecordClipboardText(giant, "app");
        const items = GetClipboardHistory();
        expect(items).toHaveLength(1);
        expect(items[0].text.length).toBe(64 * 1024);
    });

    it("InitClipboardHistory installs the writeText capture without altering the copy", () => {
        // A fake navigator.clipboard with a recording writeText (navigator
        // is a getter-only global in Node, so it is re-defined through a
        // property descriptor and restored afterwards).
        const writes: string[] = [];
        const originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, "navigator");
        Object.defineProperty(globalThis, "navigator", {
            value: {
                clipboard: {
                    writeText: (text: string) => {
                        writes.push(text);
                        return Promise.resolve();
                    },
                },
            },
            configurable: true,
            writable: true,
        });
        try {
            InitClipboardHistory();
            // A programmatic copy through the patched API records AND delegates.
            void navigator.clipboard.writeText("patched-copy");
            expect(writes).toEqual(["patched-copy"]);
            expect(GetClipboardHistory().map((i) => i.text)).toEqual(["patched-copy"]);
            expect(GetClipboardHistory()[0].source).toBe("app");
        } finally {
            // Restore the original navigator global.
            if (originalDescriptor) {
                Object.defineProperty(globalThis, "navigator", originalDescriptor);
            }
        }
    });
});

describe("ClipboardHistory — the numbered ring (slots 9…0)", () => {
    it("maps the newest-first store order onto slots 9…0", () => {
        for (let i = 0; i < 12; i++) {
            RecordClipboardText(`copy-${i}`, "selection");
        }
        const items = GetClipboardHistory();
        const slots = ClipboardRingSlots(items);
        expect(slots).toHaveLength(CLIPBOARD_RING_SIZE);
        // The NEWEST copy occupies the HIGHEST slot (9)…
        expect(slots[9]?.text).toBe("copy-11");
        expect(slots[8]?.text).toBe("copy-10");
        // …the 10th-newest is the ring's tail (slot 0)…
        expect(slots[0]?.text).toBe("copy-2");
        // …and only ten entries are on the ring at all.
        expect(slots.filter(Boolean)).toHaveLength(10);
    });

    it("resolves ring pastes through ClipboardRingEntry (the chord's lookup)", () => {
        RecordClipboardText("first", "selection");
        RecordClipboardText("second", "selection");
        const items = GetClipboardHistory();
        expect(ClipboardRingEntry(items, 9)?.text).toBe("second"); // newest = slot 9
        expect(ClipboardRingEntry(items, 8)?.text).toBe("first");
        // Unfilled slots and invalid slot numbers resolve to null.
        expect(ClipboardRingEntry(items, 7)).toBeNull();
        expect(ClipboardRingEntry(items, -1)).toBeNull();
        expect(ClipboardRingEntry(items, 10)).toBeNull();
        expect(ClipboardRingEntry(items, 2.5)).toBeNull();
    });

    it("shifts every slot when a new copy lands (the ring semantics)", () => {
        RecordClipboardText("a", "selection");
        RecordClipboardText("b", "selection");
        let items = GetClipboardHistory();
        expect(ClipboardRingEntry(items, 9)?.text).toBe("b");
        expect(ClipboardRingEntry(items, 8)?.text).toBe("a");
        RecordClipboardText("c", "selection");
        items = GetClipboardHistory();
        expect(ClipboardRingEntry(items, 9)?.text).toBe("c");
        expect(ClipboardRingEntry(items, 8)?.text).toBe("b");
        expect(ClipboardRingEntry(items, 7)?.text).toBe("a");
    });

    it("re-copies keep the ring stable (dedupe moves, slots follow)", () => {
        RecordClipboardText("a", "selection");
        RecordClipboardText("b", "selection");
        RecordClipboardText("c", "selection");
        RecordClipboardText("a", "app"); // re-copy moves "a" back to the top
        const items = GetClipboardHistory();
        expect(items.map((i) => i.text)).toEqual(["a", "c", "b"]);
        expect(ClipboardRingEntry(items, 9)?.text).toBe("a");
        expect(ClipboardRingEntry(items, 8)?.text).toBe("c");
        expect(ClipboardRingEntry(items, 7)?.text).toBe("b");
    });
});
