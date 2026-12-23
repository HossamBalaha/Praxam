/**
 * term-pty-capability.test.ts — the PTY TIER's capability-detection
 * logic (src/lib/term-sessions.ts): node-pty is an OPTIONAL native
 * module, so the probe is a PURE injected-loader function and these
 * tests fake every loader outcome — a healthy module, a rejected
 * import (module not installed), a garbage module, and a loader that
 * throws synchronously.
 */
import {describe, expect, it} from "vitest";
import {isPtyModule, probePtyModule, type PtyModule} from "@/lib/term-sessions";

/** A minimal fake node-pty module (spawn is all the probe requires). */
function fakePtyModule(): PtyModule {
    return {
        spawn: () => {
            throw new Error("not spawned in tests");
        },
    };
}

describe("isPtyModule — the structural guard", () => {
    it("accepts an object exposing a spawn function", () => {
        expect(isPtyModule(fakePtyModule())).toBe(true);
        expect(isPtyModule({spawn: () => null})).toBe(true);
    });

    it("rejects null, primitives and objects without spawn", () => {
        expect(isPtyModule(null)).toBe(false);
        expect(isPtyModule(undefined)).toBe(false);
        expect(isPtyModule("node-pty")).toBe(false);
        expect(isPtyModule(42)).toBe(false);
        expect(isPtyModule({})).toBe(false);
        expect(isPtyModule({spawn: "not-a-function"})).toBe(false);
    });
});

describe("probePtyModule — the injected loader probe", () => {
    it("resolves the module when the loader finds node-pty", async () => {
        const mod = fakePtyModule();
        const probed = await probePtyModule(async () => mod);
        expect(probed).toBe(mod);
    });

    it("resolves null when the import rejects (module not installed)", async () => {
        const probed = await probePtyModule(async () => {
            throw new Error("Cannot find module 'node-pty'");
        });
        expect(probed).toBeNull();
    });

    it("resolves null when the loaded value is garbage (no spawn export)", async () => {
        expect(await probePtyModule(async () => ({default: {}}))).toBeNull();
        expect(await probePtyModule(async () => "string")).toBeNull();
        expect(await probePtyModule(async () => null)).toBeNull();
    });

    it("survives a loader that throws synchronously", async () => {
        const probed = await probePtyModule(((): Promise<unknown> => {
            throw new Error("sync boom");
        }) as unknown as (id: string) => Promise<unknown>);
        expect(probed).toBeNull();
    });
});
