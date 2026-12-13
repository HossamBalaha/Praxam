/**
 * Real per-run sandbox profile — Linux bubblewrap (issue #69).
 *
 * The old "Run in sandbox" UI option was removed because the server
 * never implemented isolation behind it; this module IS that isolation
 * layer. When a run opts in, /api/run launches the interpreter through
 * the system `bwrap` binary (bubblewrap is invoked as a SYSTEM program
 * — no npm dependency) with this profile:
 *
 *   - READ-ONLY SYSTEM: /usr is hard-bound read-only; /lib, /lib64,
 *     /bin, /sbin and /etc are bound read-only when they exist
 *     (--ro-bind-try — merged-usr layouts differ per distribution).
 *     The child can read every tool it needs and tamper with none.
 *   - WRITABLE PROJECT ONLY: the run's cwd (the project folder) is the
 *     single writable bind. A script may create files next to itself —
 *     exactly what a local `python file.py` allows — and nothing else
 *     on disk is writable.
 *   - PRIVATE TMPFS /tmp (AND HOME): /tmp is a fresh tmpfs and HOME is
 *     pointed at it, so scratch writes (pip caches, temp files) land
 *     in memory and vanish with the sandbox. NOTE the trade-off: the
 *     server-side run tmp dir lives under the HOST /tmp, so figure and
 *     metadata capture does not cross the sandbox boundary in
 *     sandboxed runs.
 *   - NO NETWORK: --unshare-net gives the child an empty network
 *     namespace — no sockets, no DNS, no phoning home. This is the
 *     profile's POLICY, not an accident.
 *   - DIES WITH THE SERVER: --die-with-parent kills the sandbox when
 *     the API process exits, and --new-session detaches it from any
 *     controlling terminal, so a run can never outlive its stream.
 *
 * Fail-safe contract: /api/run probes availability ONCE per server
 * process (DetectBwrapAvailability) BEFORE spawning. When the profile
 * is requested but the host cannot provide it, the run is REJECTED
 * with a friendly error — it is NEVER silently run unsandboxed.
 */

import {execFile} from "node:child_process";

/** The availability answer for the bubblewrap profile on this host. */
export type SandboxAvailability = {
    /** True when the Linux + bwrap profile can wrap runs here. */
    supported: boolean;
    /** Human explanation — populated only when `supported` is false
     *  (it feeds the run's fail-safe error event verbatim). */
    reason: string;
};

/** Shape of the availability probe's exec — injectable so the unit
 *  tests can simulate bwrap present / missing without spawning. */
export type ExecFileRunner = (
    command: string,
    argv: readonly string[],
    callback: (error: Error | null) => void
) => void;

/** The real runner — child_process.execFile against the host PATH. */
const runExecFile: ExecFileRunner = (command, argv, callback) => {
    execFile(command, argv, (error) => callback(error));
};

/** The one-off probe (uncached — DetectBwrapAvailability adds the
 *  module-level cache). Pure decision logic: platform gate first,
 *  then a `bwrap --version` exec probe; NEVER throws — every failure
 *  mode degrades to a {supported: false} answer. */
export async function ProbeBwrapAvailability(
    exec: ExecFileRunner = runExecFile,
    platform: NodeJS.Platform = process.platform
): Promise<SandboxAvailability> {
    if (platform !== "linux") {
        return {supported: false, reason: "sandboxing is available on Linux only"};
    }
    try {
        await new Promise<void>((resolve, reject) => {
            exec("bwrap", ["--version"], (error) => (error ? reject(error) : resolve()));
        });
        return {supported: true, reason: ""};
    } catch {
        // ENOENT (bwrap not installed), permission failures, a crashing
        // runner — every miss reads the same to the run handler.
        return {supported: false, reason: "bubblewrap (bwrap) is not installed"};
    }
}

/** The cached module-level probe — the availability answer never
 *  changes inside one server process, so `bwrap --version` runs at
 *  most once no matter how many runs ask. */
let availabilityProbe: Promise<SandboxAvailability> | null = null;

/** Resolve (and memoize) the bubblewrap profile's availability on this
 *  host. The injectable exec is used by the tests; the first call
 *  fixes the cached answer for the whole process. */
export function DetectBwrapAvailability(exec?: ExecFileRunner): Promise<SandboxAvailability> {
    if (!availabilityProbe) {
        availabilityProbe = ProbeBwrapAvailability(exec);
    }
    return availabilityProbe;
}

/** The benign env keys the profile re-pins inside the sandbox — kept
 *  minimal on purpose: the child needs a PATH to find its tools and
 *  the locale/Python IO hints to behave like the unsandboxed run.
 *  Everything else rides the inherited environment bwrap passes
 *  through; these --setenv entries pin the values explicitly. */
const PASSTHROUGH_ENV_KEYS = [
    "PATH",
    "LANG",
    "LC_ALL",
    "PYTHONUNBUFFERED",
    "PYTHONIOENCODING",
] as const;

/** Build the bubblewrap argv for one run — PURE (no side effects, no
 *  platform calls), so the ordering and filtering are unit-testable:
 *  the read-only system binds come first, then the writable project
 *  bind, then the env pins, the isolation flags, the `--`
 *  terminator and finally the exact command + argv to launch. */
export function BuildBwrapArgv(
    command: string,
    argv: readonly string[],
    cwd: string,
    env: Record<string, string>
): string[] {
    // Read-only system: the interpreter, the libs and the config are
    // visible but untouchable (--ro-bind-try for the layout-dependent
    // symlinks that may not exist on merged-usr systems).
    const out: string[] = [
        "--ro-bind", "/usr", "/usr",
        "--ro-bind-try", "/lib", "/lib",
        "--ro-bind-try", "/lib64", "/lib64",
        "--ro-bind-try", "/bin", "/bin",
        "--ro-bind-try", "/sbin", "/sbin",
        "--ro-bind-try", "/etc", "/etc",
        // Fresh /proc and /dev inside the namespace.
        "--proc", "/proc",
        "--dev", "/dev",
        // Private in-memory /tmp — see the module header's trade-off.
        "--tmpfs", "/tmp",
        // The project dir is the ONLY writable path (source + scratch
        // files land next to the script, like a local run).
        "--bind", cwd, cwd,
        // HOME follows the private tmpfs so caches stay in-memory.
        "--setenv", "HOME", "/tmp",
    ];
    // A few benign pass-throughs of the child env (present keys only).
    for (const key of PASSTHROUGH_ENV_KEYS) {
        const value = env[key];
        if (value !== undefined) {
            out.push("--setenv", key, value);
        }
    }
    out.push(
        // No network inside the sandbox — the profile's policy.
        "--unshare-net",
        // Die with the API server, detached from any terminal.
        "--die-with-parent",
        "--new-session",
        // The terminator: everything after `--` is the real command.
        "--",
        command,
        ...argv,
    );
    return out;
}

/** A spawn plan the caller can pass straight to child_process.spawn. */
export interface SandboxSpawnPlan {
    /** The launcher to spawn — always "bwrap". */
    command: string;
    /** The full bwrap argv: profile flags + `--` + the wrapped command. */
    argv: string[];
}

/** Wrap one interpreter spawn in the bubblewrap profile — the
 *  convenience the run route uses for both the Python and the generic
 *  language spawns. `env` may carry undefined values (process.env
 *  spreads); the pure argv builder only sees the string entries. */
export function WrapSandboxSpawn(
    command: string,
    argv: readonly string[],
    cwd: string,
    env: Record<string, string | undefined>
): SandboxSpawnPlan {
    return {
        command: "bwrap",
        argv: BuildBwrapArgv(command, argv, cwd, sanitizeEnv(env)),
    };
}

/** Drop undefined entries (process.env's index signature) so the
 *  pure builder receives a clean Record<string, string>. */
function sanitizeEnv(env: Record<string, string | undefined>): Record<string, string> {
    return Object.fromEntries(
        Object.entries(env).filter((entry): entry is [string, string] => typeof entry[1] === "string")
    );
}
