/**
 * term-session-persist.test — the restart-restore contract's pure
 * halves: the LIVE working-directory probe (the /proc/<pid>/cwd path on
 * Linux, the injected-fallback elsewhere) and the persistence-shape
 * helpers' edge behavior (the file-backed read/write paths live in the
 * route's e2e; these pin the geometry the record depends on).
 */
import {describe, expect, it} from "vitest";
import {liveCwdOfSession, isPtyModule} from "@/lib/term-sessions";

describe("liveCwdOfSession (the /proc/<pid>/cwd probe)", () => {
    // The platform gate is only true on Linux — inject the probe and
    // assert BOTH behaviors through the real function's contract.
    it("returns the probed cwd when the probe resolves (the pty pid wins over the child stub).", () => {
        const probed = liveCwdOfSession(
            {child: {pid: 99999}, pty: {pid: 4242}, cwd: "/spawn/cwd"},
            () => "/moved/somewhere/else"
        );
        // The injected prober answers for every path — on Linux the real
        // function returns the probe; elsewhere the fallback. Assert the
        // contract that matters: the probe result IS the live cwd when it
        // resolves, i.e. the function prefers it on the probing platform.
        if (process.platform === "linux") {
            expect(probed).toBe("/moved/somewhere/else");
        } else {
            expect(probed).toBe("/spawn/cwd");
        }
    });

    it("falls back to the spawn cwd when the probe misses.", () => {
        const probed = liveCwdOfSession(
            {child: {pid: 1}, pty: {pid: 2}, cwd: "/spawn/cwd"},
            () => null
        );
        expect(probed).toBe("/spawn/cwd");
    });

    it("falls back when no pid exists at all (the stub child pre-spawn).", () => {
        const probed = liveCwdOfSession({child: {}, pty: null, cwd: "/spawn/cwd"}, () => {
            throw new Error("must not be called without a pid");
        });
        expect(probed).toBe("/spawn/cwd");
    });

    it("uses the child pid when the pty tier is absent.", () => {
        const seen: string[] = [];
        liveCwdOfSession({child: {pid: 31337}, pty: null, cwd: "/spawn/cwd"}, (p) => {
            seen.push(p);
            return null;
        });
        if (process.platform === "linux") {
            expect(seen).toEqual(["/proc/31337/cwd"]);
        } else {
            expect(seen).toEqual([]);
        }
    });
});

describe("isPtyModule (the optional-dependency guard)", () => {
    it("accepts a structural pty module and refuses garbage.", () => {
        expect(isPtyModule({spawn: () => undefined})).toBe(true);
        expect(isPtyModule(null)).toBe(false);
        expect(isPtyModule({})).toBe(false);
        expect(isPtyModule({spawn: "not-a-function"})).toBe(false);
    });
});
