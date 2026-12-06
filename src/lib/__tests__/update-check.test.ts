import {beforeEach, describe, expect, it} from "vitest";
import {
    compareVersions,
    dueUpdateCheck,
    loadUpdateCheckState,
    normalizeVersion,
    skipUpdateVersion,
} from "../update-check";

/* The checker's bookkeeping lives in window.localStorage — the node env
 * gets a minimal window stub for the duration of these tests. */
const store = new Map<string, string>();
const fakeLocalStorage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
};
const fakeWindow = {localStorage: fakeLocalStorage} as unknown as Window & typeof globalThis;

describe("update-check — normalizeVersion", () => {
    it("strips v-prefixes and spaces", () => {
        expect(normalizeVersion("v0.3.0")).toBe("0.3.0");
        expect(normalizeVersion(" V1.2.3 ")).toBe("1.2.3");
        expect(normalizeVersion("0.3.0")).toBe("0.3.0");
    });
});

describe("update-check — compareVersions", () => {
    it("orders cores numerically", () => {
        expect(compareVersions("0.2.0", "0.3.0")).toBeLessThan(0);
        expect(compareVersions("0.10.0", "0.9.9")).toBeGreaterThan(0);
        expect(compareVersions("1.0.0", "1.0.0")).toBe(0);
        // Two-segment forms tolerate the missing patch.
        expect(compareVersions("0.3", "0.3.0")).toBe(0);
    });

    it("sorts pre-releases below the release", () => {
        expect(compareVersions("1.0.0-rc.1", "1.0.0")).toBeLessThan(0);
        expect(compareVersions("1.0.0", "1.0.0-rc.1")).toBeGreaterThan(0);
    });
});

describe("update-check — cadence + skip bookkeeping", () => {
    beforeEach(() => {
        store.clear();
        (globalThis as {window?: unknown}).window = fakeWindow;
    });

    it("never due when off", () => {
        expect(dueUpdateCheck("off")).toBe(false);
    });

    it("always due on startup mode", () => {
        expect(dueUpdateCheck("startup")).toBe(true);
    });

    it("honors the skip-version mute", () => {
        skipUpdateVersion("v0.3.0");
        const state = loadUpdateCheckState();
        expect(state.skippedVersion).toBe("0.3.0");
    });
});
