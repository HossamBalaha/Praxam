/**
 * extension-receipt-log.test.ts — unit tests for the per-plugin
 * RECEIPT HISTORY (#55) in src/lib/extension-receipt-log.ts: append
 * semantics (auto-`at`, cap dropping the oldest), corruption
 * tolerance (corrupt JSON / non-array docs / malformed entries),
 * per-plugin filtering + limits, the verification-outcome dedupe, and
 * the SSR + quota guards — plus the registry hooks that write it
 * (installPlugin / uninstallPlugin; the sandboxed worker start is a
 * silent no-op in node, which has no Worker).
 *
 * The node vitest environment has no DOM, so window/localStorage are
 * installed per-test via the runner-compat stubGlobal with an
 * in-memory Storage (the same pattern ai-sampling-storage.test.ts
 * uses).
 */
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {stubGlobal, unstubAllGlobals} from "./helpers/runner-compat";
import {
    appendReceiptEntry,
    type ExtensionReceiptInput,
    formatReceiptTimestamp,
    groupReceiptsById,
    lastReceiptDigest,
    lastReceiptForExtension,
    readReceiptLog,
    readReceiptsForExtension,
    RECEIPT_LOG_CAP,
    RECEIPT_LOG_KEY,
    recordVerificationOutcome,
} from "@/lib/extension-receipt-log";
import {installPlugin, uninstallPlugin} from "@/lib/extensions-registry";
import {STORAGE_PREFIX} from "@/lib/config";

/* ─── Test doubles ─────────────────────────────────────────────────── */

/** Minimal in-memory localStorage (optionally with a failing setItem). */
function makeLocalStorage(failSetItem = false): Storage {
    const store = new Map<string, string>();
    return {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => {
            if (failSetItem) throw new Error("quota exceeded");
            store.set(k, String(v));
        },
        removeItem: (k: string) => void store.delete(k),
        clear: () => store.clear(),
        key: (i: number) => Array.from(store.keys())[i] ?? null,
        get length() {
            return store.size;
        },
    };
}

/** Store a raw string under the receipt-log key (bypasses sanitizing). */
function seedRaw(raw: string): void {
    window.localStorage.setItem(RECEIPT_LOG_KEY, raw);
}

let storage: Storage;

beforeEach(() => {
    storage = makeLocalStorage();
    stubGlobal("window", {localStorage: storage});
});

afterEach(() => {
    unstubAllGlobals();
});

/* ─── The storage key ──────────────────────────────────────────────── */

describe("RECEIPT_LOG_KEY", () => {
    it("is `${STORAGE_PREFIX}.extension-receipt-log` (the history doc)", () => {
        // The issue text names this exact doc — installs, uninstalls and
        // verification outcomes all land here.
        expect(RECEIPT_LOG_KEY).toBe(`${STORAGE_PREFIX}.extension-receipt-log`);
    });
});

/* ─── appendReceiptEntry + readReceiptLog ──────────────────────────── */

describe("appendReceiptEntry / readReceiptLog", () => {
    it("appends under the key and fills `at` with a valid ISO timestamp", () => {
        appendReceiptEntry({id: "my-plugin", digest: "a".repeat(64), verdict: "install"});
        const log = readReceiptLog();
        expect(log).toHaveLength(1);
        expect(log[0]).toMatchObject({id: "my-plugin", digest: "a".repeat(64), verdict: "install"});
        expect(Number.isNaN(new Date(log[0]!.at).getTime())).toBe(false);
    });

    it("honors an explicit `at` and keeps entries oldest → newest", () => {
        appendReceiptEntry({id: "p", digest: "d1", verdict: "install", at: "2024-01-01T00:00:00.000Z"});
        appendReceiptEntry({id: "p", digest: "d2", verdict: "uninstall", at: "2024-01-02T00:00:00.000Z"});
        expect(readReceiptLog().map((e) => e.verdict)).toEqual(["install", "uninstall"]);
        expect(readReceiptLog()[1]!.at).toBe("2024-01-02T00:00:00.000Z");
    });

    it("records reinstalls even when identical to the last entry (#55)", () => {
        const entry: ExtensionReceiptInput = {id: "p", digest: "d1", verdict: "install"};
        appendReceiptEntry(entry);
        appendReceiptEntry(entry);
        // A reinstall silently overwrites the manifest receipt — the
        // HISTORY must still show both installs.
        expect(readReceiptLog()).toHaveLength(2);
    });

    it("caps the log at RECEIPT_LOG_CAP entries, dropping the oldest", () => {
        for (let i = 0; i < RECEIPT_LOG_CAP + 5; i++) {
            appendReceiptEntry({id: `p${i}`, digest: `d${i}`, verdict: "install"});
        }
        const log = readReceiptLog();
        expect(log).toHaveLength(RECEIPT_LOG_CAP);
        expect(log[0]!.id).toBe("p5"); // the first five were dropped
        expect(log[log.length - 1]!.id).toBe(`p${RECEIPT_LOG_CAP + 4}`);
    });

    it("ignores a malformed input without writing anything", () => {
        appendReceiptEntry({id: "", digest: "d", verdict: "install"});
        appendReceiptEntry({id: "p", digest: "d", verdict: "nonsense" as "install"});
        expect(readReceiptLog()).toEqual([]);
    });

    it("survives corrupt JSON (reads empty, then overwrites on append)", () => {
        seedRaw("{not json");
        expect(readReceiptLog()).toEqual([]);
        appendReceiptEntry({id: "p", digest: "d", verdict: "install"});
        expect(readReceiptLog()).toHaveLength(1);
    });

    it("reads a non-array doc as an empty log", () => {
        seedRaw(JSON.stringify({entries: []}));
        expect(readReceiptLog()).toEqual([]);
        seedRaw("\"nope\"");
        expect(readReceiptLog()).toEqual([]);
    });

    it("drops malformed entries but keeps the valid ones, in order", () => {
        storage.setItem(
            RECEIPT_LOG_KEY,
            JSON.stringify([
                {id: "good-1", at: "2024-01-01T00:00:00.000Z", digest: "d1", verdict: "install"},
                "not-an-object",
                {id: "", at: "2024-01-01T00:00:00.000Z", digest: "d", verdict: "install"},
                {id: "bad-verdict", at: "2024-01-01T00:00:00.000Z", digest: "d", verdict: "deleted"},
                {id: "good-2", at: "2024-01-02T00:00:00.000Z", digest: "d2", verdict: "uninstall", note: "x".repeat(500)},
            ])
        );
        const log = readReceiptLog();
        expect(log.map((e) => e.id)).toEqual(["good-1", "good-2"]);
        expect(log[1]!.note).toHaveLength(200); // notes are clamped
    });

    it("is a silent no-op when localStorage writes fail (quota)", () => {
        unstubAllGlobals();
        stubGlobal("window", {localStorage: makeLocalStorage(true)});
        expect(() => appendReceiptEntry({id: "p", digest: "d", verdict: "install"})).not.toThrow();
    });

    it("reads empty and never throws without a window (SSR)", () => {
        unstubAllGlobals();
        expect(typeof window).toBe("undefined");
        expect(readReceiptLog()).toEqual([]);
        expect(() => appendReceiptEntry({id: "p", digest: "d", verdict: "install"})).not.toThrow();
    });
});

/* ─── Per-plugin filtering ─────────────────────────────────────────── */

describe("readReceiptsForExtension", () => {
    it("returns only that extension's entries, oldest → newest", () => {
        appendReceiptEntry({id: "a", digest: "d", verdict: "install", at: "2024-01-01T00:00:00.000Z"});
        appendReceiptEntry({id: "b", digest: "d", verdict: "install", at: "2024-01-02T00:00:00.000Z"});
        appendReceiptEntry({id: "a", digest: "d", verdict: "uninstall", at: "2024-01-03T00:00:00.000Z"});
        const mine = readReceiptsForExtension("a");
        expect(mine.map((e) => e.verdict)).toEqual(["install", "uninstall"]);
        expect(readReceiptsForExtension("b")).toHaveLength(1);
        expect(readReceiptsForExtension("missing")).toEqual([]);
    });

    it("limits to the LAST `limit` entries (the card shows the newest few)", () => {
        for (let i = 0; i < 8; i++) {
            appendReceiptEntry({id: "a", digest: `d${i}`, verdict: "verified", at: `2024-01-0${i + 1}T00:00:00.000Z`});
        }
        expect(readReceiptsForExtension("a", 5).map((e) => e.digest)).toEqual(["d3", "d4", "d5", "d6", "d7"]);
        expect(readReceiptsForExtension("a", 0)).toEqual([]);
    });
});

/* ─── Last-known digest ────────────────────────────────────────────── */

describe("lastReceiptForExtension / lastReceiptDigest", () => {
    it("returns the newest entry and its digest", () => {
        appendReceiptEntry({id: "a", digest: "old", verdict: "install"});
        appendReceiptEntry({id: "a", digest: "new", verdict: "verified"});
        expect(lastReceiptForExtension("a")?.digest).toBe("new");
        expect(lastReceiptDigest("a")).toBe("new");
    });

    it("returns null / \"\" when nothing is recorded", () => {
        expect(lastReceiptForExtension("nobody")).toBeNull();
        expect(lastReceiptDigest("nobody")).toBe("");
    });
});

/* ─── groupReceiptsById ────────────────────────────────────────────── */

describe("groupReceiptsById", () => {
    it("groups the whole log per id in one pass", () => {
        appendReceiptEntry({id: "a", digest: "d", verdict: "install"});
        appendReceiptEntry({id: "b", digest: "d", verdict: "install"});
        appendReceiptEntry({id: "a", digest: "d", verdict: "uninstall"});
        const grouped = groupReceiptsById();
        expect([...grouped.keys()].sort()).toEqual(["a", "b"]);
        expect(grouped.get("a")!.map((e) => e.verdict)).toEqual(["install", "uninstall"]);
    });
});

/* ─── recordVerificationOutcome ────────────────────────────────────── */

describe("recordVerificationOutcome", () => {
    it("appends a new outcome and reports true", () => {
        const wrote = recordVerificationOutcome("a", {verdict: "verified", digest: "d1", note: "n"});
        expect(wrote).toBe(true);
        expect(readReceiptLog()).toHaveLength(1);
    });

    it("dedupes consecutive identical outcomes (same verdict AND digest)", () => {
        recordVerificationOutcome("a", {verdict: "verified", digest: "d1", note: "n"});
        expect(recordVerificationOutcome("a", {verdict: "verified", digest: "d1", note: "n"})).toBe(false);
        expect(recordVerificationOutcome("a", {verdict: "verified", digest: "d1", note: "other note"})).toBe(false);
        expect(readReceiptLog()).toHaveLength(1);
    });

    it("records a change (verified → modified) and a digest change", () => {
        recordVerificationOutcome("a", {verdict: "verified", digest: "d1", note: "n"});
        expect(recordVerificationOutcome("a", {verdict: "modified", digest: "d1", note: "n"})).toBe(true);
        expect(recordVerificationOutcome("a", {verdict: "modified", digest: "d2", note: "n"})).toBe(true);
        expect(readReceiptLog().map((e) => e.verdict)).toEqual(["verified", "modified", "modified"]);
    });

    it("still records a verification after an install of the same digest", () => {
        appendReceiptEntry({id: "a", digest: "d1", verdict: "install"});
        expect(recordVerificationOutcome("a", {verdict: "verified", digest: "d1", note: "n"})).toBe(true);
        expect(readReceiptLog().map((e) => e.verdict)).toEqual(["install", "verified"]);
    });

    it("is a no-op without a window (SSR)", () => {
        unstubAllGlobals();
        expect(recordVerificationOutcome("a", {verdict: "verified", digest: "d1", note: "n"})).toBe(false);
    });
});

/* ─── Registry hooks (#55): install / uninstall write the log ─────── */

describe("registry hooks (#55): installPlugin / uninstallPlugin", () => {
    const INSTALLED_KEY = `${STORAGE_PREFIX}.extensions.installed`;

    /** A minimal manifest that passes validatePluginManifest. */
    function validPlugin(id: string): Record<string, unknown> {
        return {
            id,
            name: "My Plugin",
            description: "Does something small.",
            permissions: ["statusbar"],
            contributions: {statusBar: [{id: "x", text: "hi", tooltip: "says hi"}]},
            code: 'praxam.registerStatusBar("x", "hi");',
        };
    }

    it("installPlugin records an install entry with the fresh receipt digest", async () => {
        const result = await installPlugin(validPlugin("my-plugin"));
        expect(result.ok).toBe(true);
        const log = readReceiptsForExtension("my-plugin");
        expect(log.map((e) => e.verdict)).toEqual(["install"]);
        expect(log[0]!.digest).toBe(result.manifest?.integrity);
        expect(log[0]!.note).toBeUndefined();
    });

    it("a reinstall records a second install, noted as a replacement", async () => {
        await installPlugin(validPlugin("my-plugin"));
        const second = await installPlugin(validPlugin("my-plugin"));
        expect(second.ok).toBe(true);
        const installs = readReceiptsForExtension("my-plugin").filter((e) => e.verdict === "install");
        expect(installs).toHaveLength(2);
        expect(installs[1]!.note).toBe("Replaced a previous install");
    });

    it("uninstallPlugin records an uninstall with the last-known digest", async () => {
        const result = await installPlugin(validPlugin("my-plugin"));
        const digest = result.manifest?.integrity ?? "";
        uninstallPlugin("my-plugin");
        const log = readReceiptsForExtension("my-plugin");
        expect(log.map((e) => e.verdict)).toEqual(["install", "uninstall"]);
        expect(log[1]!.digest).toBe(digest);
        expect(JSON.parse(window.localStorage.getItem(INSTALLED_KEY) ?? "[]")).toEqual([]);
    });

    it("uninstallPlugin logs nothing for an id that was never installed", () => {
        uninstallPlugin("ghost-plugin");
        expect(readReceiptsForExtension("ghost-plugin")).toEqual([]);
    });
});

/* ─── formatReceiptTimestamp ───────────────────────────────────────── */

describe("formatReceiptTimestamp", () => {
    it("formats a parseable ISO timestamp via toLocaleString", () => {
        const iso = "2024-01-02T03:04:05.000Z";
        expect(formatReceiptTimestamp(iso)).toBe(new Date(iso).toLocaleString());
    });

    it("passes an unparseable timestamp through unchanged (never \"Invalid Date\")", () => {
        expect(formatReceiptTimestamp("garbage")).toBe("garbage");
    });
});
