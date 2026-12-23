/**
 * run-configs-thresholds.test.ts — the "Configurable Run-Duration
 * Warning Thresholds" tests (the store half in lib/run-configs.ts):
 *
 *   - the per-file record's load/save round-trip through a mocked
 *     window.localStorage, with junk-entry sanitization on load;
 *   - setRunDurationThresholdOverride / getRunDurationThresholdOverride
 *     (the mutation helpers the run-history popover calls — set, clear);
 *   - EffectiveRunDurationWarningMs — the one-liner the confirm dialog
 *     swaps in: the per-file override WINS (clamped to the 1 s..1 h
 *     effective range), otherwise the GLOBAL seconds threshold converts
 *     to ms (clamped 1..3600), and a disabled global passes through as
 *     0 so the caller's `threshold <= 0` short-circuit still works.
 */
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {stubGlobal, unstubAllGlobals} from "./helpers/runner-compat";
import {
    EffectiveRunDurationWarningMs,
    getRunDurationThresholdOverride,
    loadRunDurationThresholds,
    RUN_DURATION_THRESHOLD_MAX_MS,
    RUN_DURATION_THRESHOLD_MIN_MS,
    saveRunDurationThresholds,
    setRunDurationThresholdOverride,
} from "@/lib/run-configs";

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

let storage: Storage;

beforeEach(() => {
    storage = makeLocalStorage();
    stubGlobal("window", {localStorage: storage});
});

afterEach(() => {
    unstubAllGlobals();
});

describe("the per-file threshold record", () => {
    it("round-trips fileName → ms overrides", () => {
        saveRunDurationThresholds({"Slow.py": 120_000, "Fast.py": 2_000});
        const record = loadRunDurationThresholds();
        expect(record).toEqual({"Slow.py": 120_000, "Fast.py": 2_000});
        expect(getRunDurationThresholdOverride("Slow.py")).toBe(120_000);
        expect(getRunDurationThresholdOverride("Missing.py")).toBeUndefined();
    });

    it("starts empty and degrades to empty on storage failures", () => {
        expect(loadRunDurationThresholds()).toEqual({});
        // A throwing localStorage (quota / privacy mode) must never
        // surface to the caller.
        stubGlobal("window", {
            localStorage: {
                getItem: () => {
                    throw new Error("blocked");
                },
                setItem: () => {
                    throw new Error("blocked");
                },
            },
        });
        expect(loadRunDurationThresholds()).toEqual({});
        expect(() => setRunDurationThresholdOverride("X.py", 5_000)).not.toThrow();
        expect(loadRunDurationThresholds()).toEqual({});
    });

    it("drops junk entries on load instead of failing the whole record", () => {
        storage.setItem("praxam.runDurationThresholds", JSON.stringify({
            "Good.py": 30_000,
            "Zero.py": 0,
            "Negative.py": -5,
            "NaN.py": Number.NaN,
            "Infinity.py": Number.POSITIVE_INFINITY,
            "": 10_000,
            "String.py": "30000",
        }));
        expect(loadRunDurationThresholds()).toEqual({"Good.py": 30_000});
    });

    it("sanitizes junk on save too", () => {
        saveRunDurationThresholds({
            "Good.py": 30_000,
            "Bad.py": Number.NaN,
            "AlsoBad.py": 0,
            "": 1,
        } as Record<string, number>);
        expect(loadRunDurationThresholds()).toEqual({"Good.py": 30_000});
    });
});

describe("setRunDurationThresholdOverride (the popover's mutation helper)", () => {
    it("sets, overwrites and clears one file's override", () => {
        expect(setRunDurationThresholdOverride("Slow.py", 120_000)["Slow.py"]).toBe(120_000);
        expect(getRunDurationThresholdOverride("Slow.py")).toBe(120_000);
        expect(setRunDurationThresholdOverride("Slow.py", 45_000)["Slow.py"]).toBe(45_000);
        // A null/invalid ms CLEARS the entry (back to the global).
        const after = setRunDurationThresholdOverride("Slow.py", null);
        expect(after).toEqual({});
        expect(getRunDurationThresholdOverride("Slow.py")).toBeUndefined();
        // 0 / negative / NaN also clear.
        setRunDurationThresholdOverride("Slow.py", 10_000);
        setRunDurationThresholdOverride("Slow.py", 0);
        expect(getRunDurationThresholdOverride("Slow.py")).toBeUndefined();
        setRunDurationThresholdOverride("Slow.py", -1);
        expect(getRunDurationThresholdOverride("Slow.py")).toBeUndefined();
        setRunDurationThresholdOverride("Slow.py", Number.NaN);
        expect(getRunDurationThresholdOverride("Slow.py")).toBeUndefined();
    });

    it("leaves other files' overrides untouched", () => {
        setRunDurationThresholdOverride("A.py", 5_000);
        setRunDurationThresholdOverride("B.py", 60_000);
        setRunDurationThresholdOverride("A.py", null);
        expect(loadRunDurationThresholds()).toEqual({"B.py": 60_000});
    });
});

describe("EffectiveRunDurationWarningMs (the confirm-dialog one-line swap)", () => {
    it("converts the global SECONDS threshold to ms with the 1..3600 clamp", () => {
        expect(EffectiveRunDurationWarningMs("Any.py", 30)).toBe(30_000);
        expect(EffectiveRunDurationWarningMs("Any.py", 1)).toBe(1_000);
        expect(EffectiveRunDurationWarningMs("Any.py", 0.5)).toBe(1_000); // clamped UP to 1 s
        expect(EffectiveRunDurationWarningMs("Any.py", 3_600)).toBe(3_600_000);
        expect(EffectiveRunDurationWarningMs("Any.py", 9_999)).toBe(3_600_000); // clamped DOWN to 1 h
    });

    it("passes a disabled global through as 0 (the caller's early-return keeps working)", () => {
        expect(EffectiveRunDurationWarningMs("Any.py", 0)).toBe(0);
        expect(EffectiveRunDurationWarningMs("Any.py", -5)).toBe(0);
        expect(EffectiveRunDurationWarningMs("Any.py", Number.NaN)).toBe(0);
    });

    it("lets the per-file override WIN over the global", () => {
        setRunDurationThresholdOverride("Slow.py", 5_000);
        expect(EffectiveRunDurationWarningMs("Slow.py", 30)).toBe(5_000);
        expect(EffectiveRunDurationWarningMs("Other.py", 30)).toBe(30_000);
    });

    it("clamps an override into the 1 s..1 h effective range", () => {
        setRunDurationThresholdOverride("Typo.py", 100);
        expect(EffectiveRunDurationWarningMs("Typo.py", 30)).toBe(RUN_DURATION_THRESHOLD_MIN_MS);
        expect(EffectiveRunDurationWarningMs("Typo.py", 30)).toBe(1_000);
        setRunDurationThresholdOverride("Marathon.py", 86_400_000);
        expect(EffectiveRunDurationWarningMs("Marathon.py", 30)).toBe(RUN_DURATION_THRESHOLD_MAX_MS);
        expect(EffectiveRunDurationWarningMs("Marathon.py", 30)).toBe(3_600_000);
    });

    it("rounds fractional overrides to whole milliseconds", () => {
        setRunDurationThresholdOverride("Half.py", 1_500.7);
        expect(EffectiveRunDurationWarningMs("Half.py", 30)).toBe(1_501);
    });

    it("ignores junk an older/hand-edited record might carry", () => {
        storage.setItem("praxam.runDurationThresholds", JSON.stringify({"Junk.py": "fast"}));
        expect(EffectiveRunDurationWarningMs("Junk.py", 30)).toBe(30_000);
    });
});
