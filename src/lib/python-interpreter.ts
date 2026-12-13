import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {spawn} from "node:child_process";
import {getProjectsParentRoot, getScriptsRoot} from "./scripts";

/**
 * Discover all Python interpreters available on the system, regardless
 * of OS. Probes:
 *   1. $VIRTUAL_ENV (if set)
 *   2. ~/.venv, ~/.virtualenvs/*, ~/Envs/*, ~/venvs/*, ~/.venvs/*
 *   3. conda envs (`conda env list --json` + ~/.conda/envs, miniconda3,
 *      anaconda3, /opt/conda/envs, ProgramData on Windows)
 *   4. pyenv versions (~/.pyenv/versions/*)
 *   5. uv-managed envs (`uv python list`)
 *   6. pipenv (~/.local/share/virtualenvs/* on Linux/macOS,
 *      AppData/Local/virtualenvs on Windows) and poetry
 *      (~/.cache/pypoetry/virtualenvs/* + the Windows AppData variants)
 *   7. System python3 / python on PATH (+ /usr/local/bin/python3 and
 *      /usr/bin/python3 — the PATH lookup alone misses them when the
 *      desktop launch carries a minimal PATH)
 *   8. Project-local venvs: ./venv and ./.venv under the server cwd
 *      AND the active project, the app's own per-folder venvs
 *      (.venv/<folder-slug>/ — POST /api/create-venv puts them there),
 *      plus every sibling project's venv under the projects parent root
 *   9. System-level venv parks: /opt/venvs/*, /srv/venvs/*
 *  10. EVERY home directory in play — the process home, $HOME, and the
 *      INVOKING user's home when elevated (SUDO_USER via /etc/passwd on
 *      Linux — the Ubuntu `sudo` report where HOME resets to /root and
 *      the user's venvs vanished from the dropdown) — and the conda /
 *      uv CLIs are probed at their well-known install paths too, not
 *      just through the (often minimal) desktop PATH.
 *
 * For each candidate, we check whether matplotlib/numpy/scipy are
 * importable so the UI can show "✓ has scientific stack" badges.
 *
 * Candidates are probed CONCURRENTLY in small chunks (the old serial
 * awaits made /api/envs take n × probe-time — on Ubuntu with several
 * envs and a cold conda that blew past the client timeout), and the
 * result is cached for 30 s instead of the process lifetime, so a
 * venv created after the first scan appears on the next call.
 */

export interface DiscoveredEnv {
    /** Absolute path to the python binary. */
    path: string;
    /** Display label, e.g. "venv: ~/.venv" or "conda: base". */
    label: string;
    /** Source: "venv", "conda", "pyenv", "uv", "system", "manual". */
    source: "venv" | "conda" | "pyenv" | "uv" | "system" | "manual";
    /** Python version string (e.g. "3.12.1"), if probeable. */
    version?: string;
    /** True if matplotlib + numpy + scipy are importable. */
    hasScientificStack: boolean;
}

/** One interpreter candidate before probing. */
interface InterpreterCandidate {
    path: string;
    label: string;
    source: DiscoveredEnv["source"];
    /** True for bare names ("python3") — resolved by the OS PATH at
     *  spawn time, so no fs.access precheck is possible (resolving a
     *  bare name against cwd, the old behavior, always failed). */
    viaPath: boolean;
}

/** A statically-known directory that holds venvs — pure data so unit
 *  tests can pin the list without touching the host filesystem:
 *   - kind "direct": the directory ITSELF is a venv (like ~/.venv);
 *   - kind "nested": every immediate subdirectory is a venv (like
 *     ~/.virtualenvs or /opt/venvs). */
export interface VenvCandidateDir {
    dir: string;
    /** Full display label for "direct" dirs; label PREFIX for the
     *  envs found inside "nested" dirs ("venv", "conda", "pipenv"…). */
    label: string;
    source: "venv" | "conda" | "pyenv";
    kind: "direct" | "nested";
}

/**
 * The statically-known venv directory families for a platform + home
 * directory. Pure — no filesystem access, no environment reads — so
 * the unit tests pass a fake homedir and assert the exact list.
 */
export function listVenvCandidateDirs(platform: NodeJS.Platform, homedir: string): VenvCandidateDir[] {
    // Platform-specific joiner so the output is identical whether the
    // helper runs on Linux, macOS or Windows.
    const p = platform === "win32" ? path.win32 : path.posix;
    const families: VenvCandidateDir[] = [
        // The classic single-venv-in-home layout.
        {dir: p.join(homedir, ".venv"), label: "venv: ~/.venv", source: "venv", kind: "direct"},
        // virtualenvwrapper — $WORKON_HOME defaults to ~/.virtualenvs;
        // ~/Envs is the other popular WORKON_HOME choice on Ubuntu.
        {dir: p.join(homedir, ".virtualenvs"), label: "venv", source: "venv", kind: "nested"},
        {dir: p.join(homedir, "Envs"), label: "venv", source: "venv", kind: "nested"},
        // The usual loose-venv families under home.
        {dir: p.join(homedir, "venvs"), label: "venvs", source: "venv", kind: "nested"},
        {dir: p.join(homedir, ".venvs"), label: ".venvs", source: "venv", kind: "nested"},
        // conda without the CLI on PATH — the classic Ubuntu case where
        // conda is installed under the home directory but the server
        // process launched from the desktop carries a minimal PATH.
        {dir: p.join(homedir, ".conda", "envs"), label: "conda", source: "conda", kind: "nested"},
        {dir: p.join(homedir, "miniconda3", "envs"), label: "conda", source: "conda", kind: "nested"},
        {dir: p.join(homedir, "anaconda3", "envs"), label: "conda", source: "conda", kind: "nested"},
        // pyenv versions.
        {dir: p.join(homedir, ".pyenv", "versions"), label: "pyenv", source: "pyenv", kind: "nested"},
    ];
    if (platform === "win32") {
        // pipenv / poetry keep their venvs under AppData on Windows
        // (the Roaming/Cache pair covers both the classic and the
        // modern poetry layout). All-users conda installers park
        // envs under ProgramData — the drive root is derived from
        // the home directory so the helper stays pure.
        const driveRoot = p.parse(homedir).root || "C:\\";
        families.push(
            {dir: p.join(homedir, "AppData", "Local", "virtualenvs"), label: "pipenv", source: "venv", kind: "nested"},
            {dir: p.join(homedir, "AppData", "Local", "pypoetry", "Cache", "virtualenvs"), label: "poetry", source: "venv", kind: "nested"},
            {dir: p.join(homedir, "AppData", "Roaming", "pypoetry", "virtualenvs"), label: "poetry", source: "venv", kind: "nested"},
            {dir: p.join(driveRoot, "ProgramData", "miniconda3", "envs"), label: "conda", source: "conda", kind: "nested"},
            {dir: p.join(driveRoot, "ProgramData", "anaconda3", "envs"), label: "conda", source: "conda", kind: "nested"},
        );
    } else {
        families.push(
            // pipenv's XDG location on Linux/macOS.
            {dir: p.join(homedir, ".local", "share", "virtualenvs"), label: "pipenv", source: "venv", kind: "nested"},
            // poetry's cache location on Linux/macOS.
            {dir: p.join(homedir, ".cache", "pypoetry", "virtualenvs"), label: "poetry", source: "venv", kind: "nested"},
            // micromamba's per-user envs root (MAMBA_ROOT_PREFIX defaults to
            // ~/.local/share/mamba on Linux) — the Ubuntu conda-variant case.
            {dir: p.join(homedir, ".local", "share", "mamba", "envs"), label: "conda", source: "conda", kind: "nested"},
            // System-level venv parks + the all-users conda installs. The
            // /opt variants cover the classic installer layouts the minimal
            // desktop PATH never exposes: miniconda3/anaconda3 parks BOTH
            // envs/ (per-environment dirs) and micromamba's root.
            {dir: "/opt/conda/envs", label: "conda", source: "conda", kind: "nested"},
            {dir: "/opt/miniconda3/envs", label: "conda", source: "conda", kind: "nested"},
            {dir: "/opt/anaconda3/envs", label: "conda", source: "conda", kind: "nested"},
            {dir: "/opt/micromamba/envs", label: "conda", source: "conda", kind: "nested"},
            {dir: "/opt/venvs", label: "venv", source: "venv", kind: "nested"},
            {dir: "/srv/venvs", label: "venv", source: "venv", kind: "nested"},
        );
    }
    return families;
}

/** Cached discovery result + timestamp — served only inside the TTL
 *  window so a venv created later is found on a later call. An EMPTY
 *  result is never cached (a machine may simply not have its first
 *  venv yet, and pinning "no envs" would hide it). */
let cachedEnvs: DiscoveredEnv[] | null = null;
let cachedEnvsAt = 0;
/** Join token for concurrent callers while a scan runs. */
let discoveryInFlight: Promise<DiscoveredEnv[]> | null = null;
/** Bumped by resetInterpreterCache — a scan that started before a
 *  reset must not write its (pre-reset) results into the cache. */
let cacheGeneration = 0;

/** The home directories worth scanning on THIS machine, deduped:
 *   - os.homedir() — the process's own home (root's /root under sudo);
 *   - $HOME — kept when the launcher chain preserved the user's home;
 *   - the INVOKING user's home when running elevated on Linux —
 *     `sudo` launches (the reported Ubuntu case: "only auto-detect")
 *     reset HOME to /root, so the user's ~/.venv / virtualenvs / conda
 *     parks were invisible to the scan. SUDO_USER names that user; the
 *     home is read from /etc/passwd (with the /home/<name> fallback).
 */
async function homeDirsToScan(): Promise<string[]> {
    // Deduped absolute home list.
    const homes: string[] = [];
    const addHome = (dir: string | undefined) => {
        if (!dir || !path.isAbsolute(dir)) return;
        const resolved = path.resolve(dir);
        if (!homes.includes(resolved)) homes.push(resolved);
    };
    try {
        addHome(os.homedir());
    } catch { /* homedir unavailable */
    }
    addHome(process.env.HOME);
    // The sudo case — the ORIGINAL user's venvs must stay discoverable.
    if (process.platform !== "win32") {
        const sudoUser = process.env.SUDO_USER;
        if (typeof sudoUser === "string" && sudoUser.length > 0 && sudoUser !== "root") {
            const fromPasswd = await readPosixUserHome(sudoUser);
            addHome(fromPasswd ?? path.posix.join("/home", sudoUser));
        }
        // pkexec / polkit carry the invoking user in PKEXEC_UID — map
        // the uid back through /etc/passwd when SUDO_USER is absent.
        const pkexecUid = process.env.PKEXEC_UID;
        if (!sudoUser && typeof pkexecUid === "string" && /^\d+$/.test(pkexecUid)) {
            const passwdHome = await readPosixUserHome(null, pkexecUid);
            if (passwdHome) addHome(passwdHome);
        }
    }
    return homes;
}

/** Read one user's home directory from /etc/passwd (by name, or by uid
 *  when name is null). Best-effort — null when the file is unreadable
 *  or the user is absent (callers fall back to /home/<name>). */
async function readPosixUserHome(name: string | null, uid?: string): Promise<string | null> {
    try {
        const passwd = await fs.readFile("/etc/passwd", "utf-8");
        for (const line of passwd.split("\n")) {
            const fields = line.split(":");
            if (fields.length < 6) continue;
            if (name !== null ? fields[0] === name : fields[2] === uid) {
                const home = fields[5].trim();
                if (home) return home;
            }
        }
    } catch { /* unreadable / absent */
    }
    return null;
}

/** Run a discovery CLI, trying the bare name first and then the
 *  well-known absolute install locations — the desktop launch often
 *  carries a minimal PATH that misses ~/miniconda3/bin/conda and
 *  ~/.local/bin/uv entirely (the Ubuntu "conda/uv envs missing"
 *  report), so the scan no longer depends on PATH alone. */
async function runCommandWithFallbacks(
    cmdName: string,
    args: string[],
    fallbackPaths: string[]
): Promise<string | null> {
    const byName = await runCommand(cmdName, args);
    if (byName) return byName;
    for (const candidate of fallbackPaths) {
        const out = await runCommand(candidate, args);
        if (out) return out;
    }
    return null;
}

/** Cache lifetime for discovery results. */
const ENVS_CACHE_TTL_MS = 30_000;
/** Probe/spawn timeout — 10 s because cold conda starts on Linux can
 *  outgrow the old 5 s SIGKILL. */
const SPAWN_TIMEOUT_MS = 10_000;
/** How many interpreters are probed concurrently — keeps fork load
 *  sane on machines with dozens of envs while still cutting the old
 *  serial await chain to ~1/8 of the wall time. */
const PROBE_CHUNK_SIZE = 8;

/** Bare interpreter name for this platform. */
export function pickInterpreterName(): string {
    if (process.platform === "win32") return "python";
    return "python3";
}

/** Probe a single interpreter: returns {version, hasScientificStack}. */
async function probeInterpreter(
    interpreterPath: string
): Promise<{ version?: string; hasScientificStack: boolean }> {
    return new Promise((resolve) => {
        // Use newlines (not semicolons) for compound statements — Python
        // doesn't allow `for` / `try` after a semicolon on the same line.
        const script = [
            "import sys",
            "print(sys.version.split()[0])",
            "import importlib",
            "ok = True",
            "for m in ['matplotlib', 'numpy', 'scipy']:",
            "    try:",
            "        importlib.import_module(m)",
            "    except Exception:",
            "        ok = False",
            "print('STACK_OK' if ok else 'STACK_MISSING')",
        ].join("\n");
        const child = spawn(interpreterPath, ["-c", script], {
            stdio: ["ignore", "pipe", "pipe"],
            env: process.env,
        });
        let stdout = "";
        let stderr = "";
        child.stdout.on("data", (c: Buffer) => (stdout += c.toString("utf-8")));
        child.stderr.on("data", (c: Buffer) => (stderr += c.toString("utf-8")));
        const timeout = setTimeout(() => {
            try {
                child.kill("SIGKILL");
            } catch { /* */
            }
        }, SPAWN_TIMEOUT_MS);
        child.on("close", (code) => {
            clearTimeout(timeout);
            if (code !== 0) {
                resolve({hasScientificStack: false});
                return;
            }
            const lines = stdout.trim().split("\n");
            const version = lines[0] || undefined;
            const hasScientificStack = stdout.includes("STACK_OK");
            resolve({version, hasScientificStack});
        });
        child.on("error", () => {
            clearTimeout(timeout);
            resolve({hasScientificStack: false});
        });
    });
}

/** Run a command and return its stdout (trimmed). 10s timeout — cold
 *  `conda env list` on a slow home directory can outgrow 5 s too. */
async function runCommand(
    cmd: string,
    args: string[]
): Promise<string | null> {
    return new Promise((resolve) => {
        const child = spawn(cmd, args, {
            stdio: ["ignore", "pipe", "pipe"],
            env: process.env,
        });
        let stdout = "";
        let stderr = "";
        const timeout = setTimeout(() => {
            try {
                child.kill("SIGKILL");
            } catch { /* */
            }
        }, SPAWN_TIMEOUT_MS);
        child.stdout.on("data", (c: Buffer) => (stdout += c.toString("utf-8")));
        // Drain stderr or the child deadlocks: stderr is piped but was
        // never read, so a chatty command (conda warnings, uv notes)
        // fills the OS pipe buffer, blocks the child, and the timeout
        // keeps burning with nothing progressing (issue #83). Mirrors
        // probeInterpreter; the buffer is kept for diagnostics — only
        // stdout is parsed.
        child.stderr.on("data", (c: Buffer) => (stderr += c.toString("utf-8")));
        child.on("close", () => {
            clearTimeout(timeout);
            resolve(stdout.trim() || null);
        });
        child.on("error", () => {
            clearTimeout(timeout);
            resolve(null);
        });
    });
}

/** Path of the python binary inside a venv/conda/pyenv directory on
 *  the CURRENT platform — venvs use Scripts\python.exe on Windows
 *  while conda envs and pyenv-win keep python.exe at the root. */
function pythonInsideEnvDir(envDir: string, source: "venv" | "conda" | "pyenv"): string {
    // The path segments are literals, but envDir arrives at runtime —
    // the turbopackIgnore comments keep the bundler's static tracer
    // from walking the whole project for these joins (build-warning
    // fix; the values only ever resolve at RUNTIME).
    if (process.platform === "win32") {
        return source === "venv"
            ? path.join(/*turbopackIgnore: true*/ envDir, "Scripts", "python.exe")
            : path.join(/*turbopackIgnore: true*/ envDir, "python.exe");
    }
    return path.join(/*turbopackIgnore: true*/ envDir, "bin", "python");
}

/**
 * One full discovery pass — no cache interaction (discoverEnvs owns
 * the cache). Collects every candidate first, then probes them in
 * parallel chunks.
 */
async function scanEnvs(): Promise<DiscoveredEnv[]> {
    const candidates: InterpreterCandidate[] = [];
    const seen = new Set<string>();
    const addCandidate = (
        interpreterPath: string,
        label: string,
        source: DiscoveredEnv["source"],
        viaPath = false
    ) => {
        // Normalize and dedupe absolute paths; bare PATH names are kept
        // verbatim (they only resolve at spawn time).
        const normalized = viaPath ? interpreterPath : path.resolve(interpreterPath);
        if (!normalized || seen.has(normalized)) return;
        seen.add(normalized);
        candidates.push({path: normalized, label, source, viaPath});
    };

    // Kick the discovery CLIs off FIRST so their latency overlaps with
    // the directory gathering below instead of adding to it. The CLI
    // probes carry the well-known install locations as fallbacks — a
    // minimal desktop PATH must not hide conda/uv envs (Ubuntu report).
    const homesToScan = await homeDirsToScan();
    const condaCliCandidates = homesToScan
        .flatMap((home) => [
            path.join(home, "miniconda3", "bin", "conda"),
            path.join(home, "anaconda3", "bin", "conda"),
            path.join(home, ".conda", "bin", "conda"),
            path.join(home, ".local", "bin", "conda"),
        ])
        .concat(["/opt/conda/bin/conda", "/opt/miniconda3/bin/conda", "/opt/anaconda3/bin/conda", "/usr/local/bin/conda", "/usr/bin/conda"]);
    const uvCliCandidates = homesToScan
        .map((home) => path.join(home, ".local", "bin", "uv"))
        .concat(["/usr/local/bin/uv", "/opt/homebrew/bin/uv"]);
    const condaPromise = runCommandWithFallbacks("conda", ["env", "list", "--json"], condaCliCandidates);
    const uvPromise = runCommandWithFallbacks("uv", ["python", "list", "--format", "json"], uvCliCandidates);

    // 1. $VIRTUAL_ENV — the activated venv is the most likely intent.
    if (process.env.VIRTUAL_ENV) {
        const venvPython = pythonInsideEnvDir(process.env.VIRTUAL_ENV, "venv");
        addCandidate(venvPython, `venv: ${process.env.VIRTUAL_ENV}`, "venv");
    }

    // 2. Statically-known venv directory families (the pure helper —
    //    direct ones ARE a venv; nested ones hold one venv per
    //    subdirectory, listed concurrently so one slow NFS directory
    //    never delays the rest). EVERY home in play is scanned — the
    //    process home AND the invoking user's home under sudo (the
    //    Ubuntu "venvs not detected" report) — deduped by directory so
    //    an overlapping home never double-probes.
    const families: VenvCandidateDir[] = [];
    const seenDirs = new Set<string>();
    for (const home of homesToScan) {
        for (const family of listVenvCandidateDirs(process.platform, home)) {
            if (seenDirs.has(family.dir)) continue;
            seenDirs.add(family.dir);
            families.push(family);
        }
    }
    const nestedFamilies = families.filter((f) => f.kind === "nested");
    const nestedEntries = await Promise.all(
        nestedFamilies.map(async (family) => {
            try {
                const entries = await fs.readdir(family.dir, {withFileTypes: true});
                return entries.filter((e) => e.isDirectory());
            } catch {
                return []; // dir doesn't exist — the usual case.
            }
        })
    );
    for (const family of families) {
        if (family.kind !== "direct") continue;
        addCandidate(pythonInsideEnvDir(family.dir, family.source), family.label, family.source);
    }
    nestedFamilies.forEach((family, i) => {
        for (const entry of nestedEntries[i]) {
            addCandidate(
                pythonInsideEnvDir(path.join(family.dir, entry.name), family.source),
                `${family.label}: ${entry.name}`,
                family.source
            );
        }
    });

    // 3. conda WITH the CLI on PATH — the authoritative env list.
    const condaOutput = await condaPromise;
    if (condaOutput) {
        try {
            const parsed = JSON.parse(condaOutput) as { envs?: string[] };
            for (const envPath of parsed.envs ?? []) {
                addCandidate(
                    pythonInsideEnvDir(envPath, "conda"),
                    `conda: ${path.basename(envPath)}`,
                    "conda"
                );
            }
        } catch { /* parse error */
        }
    }

    // 4. uv-managed interpreters.
    const uvOutput = await uvPromise;
    if (uvOutput) {
        try {
            const parsed = JSON.parse(uvOutput) as Array<{
                path?: string;
                version?: string;
            }>;
            for (const item of parsed) {
                if (item.path) {
                    addCandidate(item.path, `uv: ${item.version ?? "unknown"}`, "uv");
                }
            }
        } catch { /* parse error */
        }
    }

    // 5. System python on PATH + the well-known Linux binaries.
    addCandidate(pickInterpreterName(), "system (PATH)", "system", true);
    if (process.platform !== "win32") {
        addCandidate("/usr/local/bin/python3", "system: /usr/local/bin/python3", "system");
        addCandidate("/usr/bin/python3", "system: /usr/bin/python3", "system");
    }

    // 6. Project-local venvs — ./venv and ./.venv relative to BOTH the
    //    server's working directory and the active project (the opened
    //    folder — getScriptsRoot), the app's own NESTED per-folder
    //    venvs (.venv/<folder-slug>/ — POST /api/create-venv puts
    //    them there and the old flat probe never saw them), plus the
    //    venvs of every sibling project under the projects parent
    //    root (where app-created projects live).
    for (const base of [process.cwd(), getScriptsRoot()]) {
        if (!base) continue;
        for (const venvName of ["venv", ".venv"]) {
            const venvDir = path.resolve(base, venvName);
            addCandidate(
                pythonInsideEnvDir(venvDir, "venv"),
                `venv: ${venvName} (project-local)`,
                "venv"
            );
            // The app's per-folder venvs nest ONE level under .venv/.
            // (turbopackIgnore on the readdir: the .venv path is built
            // from a runtime root, so without the opt-out the bundler's
            // static tracer would try to walk the WHOLE project — the
            // "matches 12136 files" build warning — while this code
            // only ever reads it at RUNTIME.)
            if (venvName === ".venv") {
                try {
                    // {withFileTypes: true} — the old {withTypes} spelling
                    // returned bare strings, so entry.isDirectory() threw and the
                    // catch silently disabled ALL nested per-folder venv discovery.
                    const nested = await (fs as any).readdir(/*turbopackIgnore: true*/ venvDir, {withFileTypes: true});
                    for (const entry of nested as Array<{name: string; isDirectory: () => boolean}>) {
                        if (!entry.isDirectory()) continue;
                        addCandidate(
                            pythonInsideEnvDir(path.join(/*turbopackIgnore: true*/ venvDir, entry.name), "venv"),
                            `venv: .venv/${entry.name} (project-local)`,
                            "venv"
                        );
                    }
                } catch { /* no nested per-folder venvs yet */
                }
            }
        }
    }
    // Sibling projects under the projects parent root — each may carry
    // its own venv that no other scan covers. (Same turbopackIgnore
    // opt-outs as the .venv scan above: runtime-only directory reads.)
    try {
        const projectsRoot = getProjectsParentRoot();
        // {withFileTypes: true} — same typo fix as the nested .venv scan
        // above: {withTypes} returned strings and killed sibling-project
        // venv discovery inside the silent catch.
        const projectEntries = (await (fs as any).readdir(/*turbopackIgnore: true*/ projectsRoot, {withFileTypes: true})) as Array<{name: string; isDirectory: () => boolean}>;
        for (const entry of projectEntries) {
            if (!entry.isDirectory()) continue;
            for (const venvName of ["venv", ".venv"]) {
                addCandidate(
                    pythonInsideEnvDir(path.join(/*turbopackIgnore: true*/ projectsRoot, entry.name, venvName), "venv"),
                    `venv: ${entry.name}/${venvName} (project-local)`,
                    "venv"
                );
            }
        }
    } catch { /* projects parent root unreadable */
    }

    // Probe all candidates CONCURRENTLY in bounded chunks — the old
    // one-by-one awaits made /api/envs take n × probe-time, which on
    // Ubuntu (many envs, cold conda) outgrew the client timeout and
    // left the Dependency Manager showing only the auto-detected env.
    const envs: DiscoveredEnv[] = [];
    for (let i = 0; i < candidates.length; i += PROBE_CHUNK_SIZE) {
        const chunk = candidates.slice(i, i + PROBE_CHUNK_SIZE);
        const settled = await Promise.allSettled(
            chunk.map(async (candidate) => {
                // Absolute candidates must exist and be executable
                // before a spawn is spent on them; bare PATH names skip
                // the precheck (they resolve only at spawn time).
                if (!candidate.viaPath) {
                    try {
                        await fs.access(candidate.path, fs.constants.X_OK);
                    } catch {
                        return null;
                    }
                }
                const probe = await probeInterpreter(candidate.path);
                // A bare name that did not answer a version is not a
                // real Python — never advertise a phantom "system
                // (PATH)" entry.
                if (candidate.viaPath && !probe.version) return null;
                return {candidate, probe};
            })
        );
        for (const result of settled) {
            if (result.status !== "fulfilled" || !result.value) continue;
            const {candidate, probe} = result.value;
            envs.push({
                path: candidate.path,
                label: candidate.label,
                source: candidate.source,
                version: probe.version,
                hasScientificStack: probe.hasScientificStack,
            });
        }
    }

    // Sort: has-scientific-stack first, then by label.
    envs.sort((a, b) => {
        if (a.hasScientificStack !== b.hasScientificStack) {
            return a.hasScientificStack ? -1 : 1;
        }
        return a.label.localeCompare(b.label);
    });

    return envs;
}

/**
 * Discover all available Python environments on the system. Results
 * are cached for ENVS_CACHE_TTL_MS (30 s) — long enough that repeated
 * /api/envs calls stay instant, short enough that a venv created
 * after a scan is picked up on the next call. An EMPTY result is
 * never cached. Concurrent callers join the one in-flight scan.
 */
export async function discoverEnvs(): Promise<DiscoveredEnv[]> {
    if (cachedEnvs && Date.now() - cachedEnvsAt < ENVS_CACHE_TTL_MS) {
        return cachedEnvs;
    }
    if (discoveryInFlight) return discoveryInFlight;
    const generation = cacheGeneration;
    discoveryInFlight = scanEnvs().then((envs) => {
        // Cache ONLY a non-empty result, stamped with now — and only
        // when no reset happened mid-scan (the generation guard).
        if (envs.length > 0 && generation === cacheGeneration) {
            cachedEnvs = envs;
            cachedEnvsAt = Date.now();
            // The cached default selection was derived from the
            // PREVIOUS scan — drop it so findInterpreter recomputes
            // from THIS scan while the TTL window holds.
            cachedInterpreter = null;
        }
        return envs;
    });
    try {
        return await discoveryInFlight;
    } finally {
        discoveryInFlight = null;
    }
}

/**
 * Find the best interpreter: prefer the first one with the scientific
 * stack, or the first one overall. Respects a manual override path
 * if provided.
 *
 * SECURITY: the override used to be returned verbatim
 * AND written to the module-global cache, so one request with
 * `interpreter: "/bin/sh"` executed a shell for that request and then
 * poisoned every later request — across all routes — until restart.
 * Now an override is only accepted when it is provably a Python
 * interpreter, and overrides never touch the cached default selection.
 */
let cachedInterpreter: string | null = null;

/**
 * Client-supplied interpreter paths that already passed the Python
 * probe. Only validated paths enter this set, so unvalidated values
 * can never leak into any cache.
 */
const validatedManualPaths = new Set<string>();

export async function findInterpreter(
    manualOverride?: string
): Promise<string> {
    // Fast path: no override, default already selected from a scan
    // that is still inside the TTL window. An expired scan re-runs so
    // a newly created venv can win the default selection too.
    if (
        !manualOverride &&
        cachedInterpreter &&
        cachedEnvs &&
        Date.now() - cachedEnvsAt < ENVS_CACHE_TTL_MS
    ) {
        return cachedInterpreter;
    }

    const envs = await discoverEnvs();
    const defaultSelection = (): string => {
        const withStack = envs.find((e) => e.hasScientificStack);
        cachedInterpreter =
            withStack?.path ?? envs[0]?.path ?? pickInterpreterName();
        return cachedInterpreter;
    };

    if (!manualOverride) return defaultSelection();

    // A manual override is accepted in exactly two ways, and is NEVER
    // written to `cachedInterpreter`:
    //   1. an exact path match against the discoverEnvs allow-list, or
    //   2. an absolute path to a binary that answers a Python probe.
    // Anything else (e.g. "/bin/sh", a relative name, a non-Python
    // binary, a missing file) falls back to the default selection.
    if (!path.isAbsolute(manualOverride)) {
        // Bare/relative names like "python3" never identify a specific
        // binary; only allow-listed absolute paths may be spawned.
        return defaultSelection();
    }
    const requested = path.resolve(manualOverride);
    if (envs.some((e) => e.path === requested)) return requested;
    if (validatedManualPaths.has(requested)) return requested;

    // Probe once per unknown path: probeInterpreter spawns
    // `<path> -c "import sys; print(sys.version)..."`. Non-Python
    // binaries either exit non-zero (sh: "import: not found") or print
    // something that is not a version string (/bin/echo) — both are
    // rejected by the strict version check below.
    const probe = await probeInterpreter(requested);
    if (!probe.version || !/^\d+\.\d+(\.\d+)?/.test(probe.version)) {
        return defaultSelection();
    }
    validatedManualPaths.add(requested);
    return requested;
}

/** Reset the cache (used when settings change). */
export function resetInterpreterCache(): void {
    // The generation bump makes an in-flight scan's results stale —
    // it must not write pre-reset environments back into the cache.
    cacheGeneration++;
    cachedInterpreter = null;
    cachedEnvs = null;
    cachedEnvsAt = 0;
    discoveryInFlight = null;
    validatedManualPaths.clear();
}

/**
 * Locate a venv/interpreter at an arbitrary user-supplied path — the
 * server side of the "Locate venv…" browser in Settings → Python and
 * the Dependency Manager.
 *
 * `candidatePath` may be:
 *   - a VENV DIRECTORY (bin/python | bin/python3[.x[.y]] |
 *     Scripts/python.exe inside it — what a folder picker returns), or
 *   - a direct path to a python binary.
 *
 * Returns a fully probed DiscoveredEnv on success, or null when no
 * runnable Python was found there. The probe is the SAME one
 * findInterpreter uses for manual overrides, so a located venv is
 * immediately usable as the pinned interpreter. A directory carrying
 * pyvenv.cfg is labeled as the real venv it is ("venv: <name>",
 * source "venv"); everything else keeps the "manual:" label.
 */
export async function locateVenvAtPath(candidatePath: string): Promise<DiscoveredEnv | null> {
    const trimmed = (candidatePath ?? "").trim();
    if (!trimmed || !path.isAbsolute(trimmed)) return null;
    const resolved = path.resolve(trimmed);

    // Candidate interpreters: the path itself when it is a file, or the
    // venv-layout binaries inside it when it is a directory.
    let isVenvDir = false;
    let candidates: string[];
    try {
        const stat = await fs.stat(resolved);
        if (stat.isFile()) {
            candidates = [resolved];
        } else if (stat.isDirectory()) {
            if (process.platform === "win32") {
                candidates = [
                    path.join(resolved, "Scripts", "python.exe"),
                    path.join(resolved, "python.exe"),
                ];
            } else {
                candidates = [
                    path.join(resolved, "bin", "python"),
                    path.join(resolved, "bin", "python3"),
                    path.join(resolved, "python3"),
                ];
                // Debian/Ubuntu venvs sometimes carry ONLY a versioned
                // binary (bin/python3.12) — list bin/ and append every
                // python / python3[.x[.y]] name that is actually there.
                try {
                    const binEntries = await fs.readdir(path.join(resolved, "bin"));
                    for (const name of binEntries) {
                        if (name === "python" || /^python3(\.\d+)*$/.test(name)) {
                            candidates.push(path.join(resolved, "bin", name));
                        }
                    }
                } catch { /* no bin/ directory */
                }
            }
            // pyvenv.cfg marks the directory as a real venv root — label
            // it as one so the UI shows a venv was found, not a guess.
            try {
                await fs.access(path.join(resolved, "pyvenv.cfg"));
                isVenvDir = true;
            } catch { /* not a venv-style directory */
            }
        } else {
            return null;
        }
    } catch {
        return null;
    }

    // Dedupe while preserving the priority order above.
    const uniqueCandidates = [...new Set(candidates)];

    for (const candidate of uniqueCandidates) {
        try {
            await fs.access(candidate, fs.constants.X_OK);
        } catch {
            continue;
        }
        const probe = await probeInterpreter(candidate);
        if (probe.version && /^\d+\.\d+(\.\d+)?/.test(probe.version)) {
            if (isVenvDir) {
                return {
                    path: path.resolve(candidate),
                    label: `venv: ${path.basename(resolved)}`,
                    source: "venv",
                    version: probe.version,
                    hasScientificStack: probe.hasScientificStack,
                };
            }
            const envName = path.basename(path.dirname(candidate)) !== ""
                ? `${path.basename(path.dirname(candidate))}/${path.basename(candidate)}`
                : path.basename(candidate);
            return {
                path: path.resolve(candidate),
                label: `manual: ${envName}`,
                source: "manual",
                version: probe.version,
                hasScientificStack: probe.hasScientificStack,
            };
        }
    }
    return null;
}
