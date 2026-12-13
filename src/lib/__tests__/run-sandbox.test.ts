/**
 * run-sandbox — unit tests for the Linux bubblewrap profile behind
 * the per-run sandbox (issue #69):
 *   ▸ BuildBwrapArgv — the pure argv builder: read-only system binds
 *     BEFORE the writable project bind, the `--` terminator followed
 *     by the exact command + argv, the env pass-through filter, and
 *     the isolation flags.
 *   ▸ WrapSandboxSpawn — the spawn-plan convenience (bwrap + profile).
 *   ▸ ProbeBwrapAvailability — the uncached platform/exec decision
 *     (injectable runner — no real spawn ever happens in tests).
 *   ▸ DetectBwrapAvailability — the module-level cached probe.
 */
import {describe, expect, it} from "vitest";
import {
    BuildBwrapArgv,
    DetectBwrapAvailability,
    ProbeBwrapAvailability,
    WrapSandboxSpawn,
    type ExecFileRunner,
} from "../run-sandbox";

/** The five benign keys the profile may re-pin inside the sandbox. */
const PASSTHROUGH_KEYS = ["PATH", "LANG", "LC_ALL", "PYTHONUNBUFFERED", "PYTHONIOENCODING"] as const;

describe("BuildBwrapArgv — the bubblewrap profile", () => {
    const env: Record<string, string> = {
        PATH: "/usr/local/bin:/usr/bin:/bin",
        LANG: "en_US.UTF-8",
        LC_ALL: "C.UTF-8",
        PYTHONUNBUFFERED: "1",
        PYTHONIOENCODING: "utf-8",
        // NOT on the pass-through list — must never appear in the argv.
        STATCOMP_RUN_ID: "run-123",
        SECRET_TOKEN: "hunter2",
    };

    it("starts with the read-only system binds and binds the project dir writable", () => {
        const argv = BuildBwrapArgv("python3", ["-c", "print(1)"], "/home/u/proj", env);
        // The hard /usr ro-bind leads the argv.
        expect(argv.slice(0, 3)).toEqual(["--ro-bind", "/usr", "/usr"]);
        // EVERY ro-bind (hard and -try) precedes the writable cwd bind.
        const bindAt = argv.indexOf("--bind");
        expect(bindAt).toBeGreaterThan(-1);
        expect(argv[bindAt + 1]).toBe("/home/u/proj");
        expect(argv[bindAt + 2]).toBe("/home/u/proj");
        for (const flag of ["--ro-bind", "--ro-bind-try"]) {
            let at = argv.indexOf(flag);
            while (at !== -1) {
                expect(at).toBeLessThan(bindAt);
                at = argv.indexOf(flag, at + 1);
            }
        }
    });

    it("mounts a fresh /proc, /dev and a private tmpfs /tmp", () => {
        const argv = BuildBwrapArgv("python3", [], "/p", env);
        expect(argv).toContain("--proc");
        expect(argv).toContain("--dev");
        const tmpfsAt = argv.indexOf("--tmpfs");
        expect(tmpfsAt).toBeGreaterThan(-1);
        expect(argv[tmpfsAt + 1]).toBe("/tmp");
    });

    it("pins HOME to the private tmpfs and passes through only the benign env keys", () => {
        const argv = BuildBwrapArgv("python3", [], "/p", env);
        const pairs: Array<[string, string]> = [];
        for (let i = 0; i + 2 < argv.length; i++) {
            if (argv[i] === "--setenv") {
                pairs.push([argv[i + 1], argv[i + 2]]);
                i += 2;
            }
        }
        // HOME is re-pinned to the private tmpfs.
        expect(pairs).toContainEqual(["HOME", "/tmp"]);
        // Every listed key present in env passes through with its value.
        for (const key of PASSTHROUGH_KEYS) {
            expect(pairs).toContainEqual([key, env[key]]);
        }
        // Keys outside the list NEVER ride the argv — not the run id,
        // not a secret, nothing.
        expect(argv).not.toContain("STATCOMP_RUN_ID");
        expect(argv).not.toContain("SECRET_TOKEN");
        expect(argv).not.toContain("hunter2");
    });

    it("omits pass-through keys that are absent from the env", () => {
        const argv = BuildBwrapArgv("node", [], "/p", {PATH: "/usr/bin"});
        for (const key of PASSTHROUGH_KEYS) {
            if (key === "PATH") continue;
            expect(argv).not.toContain(key);
        }
        // The present one still passes through (the first --setenv is
        // HOME, so find the triple whose key is PATH).
        const pathAt = argv.indexOf("PATH");
        expect(pathAt).toBeGreaterThan(-1);
        expect(argv[pathAt - 1]).toBe("--setenv");
        expect(argv[pathAt + 1]).toBe("/usr/bin");
    });

    it("ends with the -- terminator followed by the EXACT command and argv", () => {
        const wrapped = ["-u", "script.py", "--flag", "with space"];
        const argv = BuildBwrapArgv("python3", wrapped, "/p", env);
        const terminator = argv.indexOf("--");
        expect(terminator).toBeGreaterThan(-1);
        // Nothing but the command + argv may follow the terminator.
        expect(argv.slice(terminator + 1)).toEqual(["python3", ...wrapped]);
    });

    it("carries the isolation flags before the terminator", () => {
        const argv = BuildBwrapArgv("python3", [], "/p", env);
        const terminator = argv.indexOf("--");
        expect(argv).toContain("--unshare-net");
        expect(argv).toContain("--die-with-parent");
        expect(argv).toContain("--new-session");
        expect(argv.indexOf("--unshare-net")).toBeLessThan(terminator);
        expect(argv.indexOf("--die-with-parent")).toBeLessThan(terminator);
        expect(argv.indexOf("--new-session")).toBeLessThan(terminator);
    });
});

describe("WrapSandboxSpawn — the spawn-plan convenience", () => {
    it("launches bwrap with exactly the profile argv", () => {
        const env = {PATH: "/usr/bin", PYTHONUNBUFFERED: "1"};
        const plan = WrapSandboxSpawn("node", ["app.js"], "/w", env);
        expect(plan.command).toBe("bwrap");
        expect(plan.argv).toEqual(BuildBwrapArgv("node", ["app.js"], "/w", env));
        expect(plan.argv[plan.argv.length - 2]).toBe("node");
        expect(plan.argv[plan.argv.length - 1]).toBe("app.js");
    });

    it("drops undefined env entries (process.env spreads) before building the argv", () => {
        const plan = WrapSandboxSpawn("python3", [], "/w", {
            PATH: "/usr/bin",
            MAYBE_UNSET: undefined,
        });
        expect(plan.argv).not.toContain("MAYBE_UNSET");
        const clean = BuildBwrapArgv("python3", [], "/w", {PATH: "/usr/bin"});
        expect(plan.argv).toEqual(clean);
    });
});

describe("ProbeBwrapAvailability — the uncached decision", () => {
    it("reports Linux-only on other platforms without probing", async () => {
        const neverRuns: ExecFileRunner = () => {
            throw new Error("exec must not run on non-Linux platforms");
        };
        expect(await ProbeBwrapAvailability(neverRuns, "win32")).toEqual({
            supported: false,
            reason: "sandboxing is available on Linux only",
        });
        expect(await ProbeBwrapAvailability(neverRuns, "darwin")).toEqual({
            supported: false,
            reason: "sandboxing is available on Linux only",
        });
    });

    it("probes `bwrap --version` on Linux and reports available on success", async () => {
        const ok: ExecFileRunner = (command, argv, callback) => {
            expect(command).toBe("bwrap");
            expect(argv).toEqual(["--version"]);
            callback(null);
        };
        expect(await ProbeBwrapAvailability(ok, "linux")).toEqual({supported: true, reason: ""});
    });

    it("reports bwrap missing when the probe fails (ENOENT-style)", async () => {
        const missing: ExecFileRunner = (command, _argv, callback) => {
            expect(command).toBe("bwrap");
            const err = Object.assign(new Error("spawn bwrap ENOENT"), {code: "ENOENT"});
            callback(err);
        };
        expect(await ProbeBwrapAvailability(missing, "linux")).toEqual({
            supported: false,
            reason: "bubblewrap (bwrap) is not installed",
        });
    });

    it("never throws — a crashing runner degrades to not-available", async () => {
        const crashing: ExecFileRunner = () => {
            throw new Error("boom");
        };
        expect(await ProbeBwrapAvailability(crashing, "linux")).toEqual({
            supported: false,
            reason: "bubblewrap (bwrap) is not installed",
        });
    });
});

describe("DetectBwrapAvailability — the cached module-level probe", () => {
    it("runs the probe once per process and returns the cached answer afterwards", async () => {
        let execCalls = 0;
        const counting: ExecFileRunner = (command, _argv, callback) => {
            execCalls += 1;
            expect(command).toBe("bwrap");
            callback(null);
        };
        // The platform decides whether the probe even reaches exec.
        const onLinux = process.platform === "linux";
        const first = DetectBwrapAvailability(counting);
        // A second caller gets the SAME in-flight promise — no new probe.
        const second = DetectBwrapAvailability(counting);
        expect(second).toBe(first);
        const answer = await first;
        expect(answer.supported).toBe(onLinux);
        expect(execCalls).toBe(onLinux ? 1 : 0);
        // A later caller with a DIFFERENT runner still gets the cached
        // answer — the probe never runs a second time.
        const again = await DetectBwrapAvailability(() => {
            throw new Error("the cached probe must never re-run");
        });
        expect(again).toBe(answer);
        expect(execCalls).toBe(onLinux ? 1 : 0);
    });
});
