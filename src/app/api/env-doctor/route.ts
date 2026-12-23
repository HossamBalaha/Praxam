import {NextResponse} from "next/server";
import {spawn} from "node:child_process";
import {ENV_DOCTOR_CHECKS, EnvDoctorResult} from "@/lib/env-doctor";

/**
 * POST /api/env-doctor
 *
 * The Environment Doctor's probing half — the first-run (and on-demand)
 * health check that reports which of the seven cataloged tools the IDE
 * can actually drive: python3, git and node (required) plus docker, bun,
 * curl and make (optional). Every probe is a version/which read: an
 * argv array with shell: false (no injection surface through paths or
 * arguments), a 6 s kill timer so a hung binary can never hang the
 * doctor, and stdout/stderr caps so a chatty tool cannot balloon the
 * response. NOTHING is installed, executed beyond a --version lookup, or
 * written — the dialog renders the findings and the per-platform fix
 * commands the user chooses to run themselves.
 *
 * Response: { ok: true, results: [{ id, ok, version, error }] } — one
 * row per catalog check, in catalog order, joined by id.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The command each tool is probed with — argv arrays, never a shell string. */
const PROBE_COMMANDS: Record<string, {argv: string[]; parse: (out: string) => string}> = {
  python3: {argv: ["--version"], parse: (out) => out.trim()},
  git: {argv: ["--version"], parse: (out) => out.trim()},
  node: {argv: ["--version"], parse: (out) => out.trim()},
  docker: {argv: ["--version"], parse: (out) => out.trim()},
  bun: {argv: ["--version"], parse: (out) => out.trim()},
  curl: {argv: ["--version"], parse: (out) => out.split("\n")[0]?.trim() ?? ""},
  make: {argv: ["--version"], parse: (out) => out.split("\n")[0]?.trim() ?? ""},
};

/** How long one probe may run before it is killed (ms). */
const PROBE_TIMEOUT_MS = 6000;
/** The most probe output kept (bytes) — a version banner never needs more. */
const PROBE_OUTPUT_CAP = 4096;

/** Resolve a probe binary to the platform command — python3 vs python on Windows. */
function probeBinaryName(id: string): string {
  // Windows ships "python" (the py launcher's default) far more often than python3.
  if (id === "python3" && process.platform === "win32") return "python";
  return id;
}

/** Run one probe: argv array, shell: false, a kill timer, capped output. */
function ProbeOneTool(id: string): Promise<EnvDoctorResult> {
  return new Promise((resolve) => {
    const probe = PROBE_COMMANDS[id];
    // Unknown ids resolve as failures rather than crashing the route.
    if (!probe) {
      resolve({id, ok: false, version: null, error: "unknown check id"});
      return;
    }
    let settled = false;
    let out = "";
    try {
      // turbopackIgnore: the probe binary name is a runtime value (a PATH
      // lookup, not a static project file) — without this comment Turbopack's
      // static analysis traces the whole project into the standalone output.
      const child = spawn(/*turbopackIgnore: true*/ probeBinaryName(id), probe.argv, {shell: false});
      const timer = setTimeout(() => {
        // The kill timer fires once; the close handler resolves the promise.
        try {
          child.kill("SIGKILL");
        } catch {
          /* the child may already be gone */
        }
      }, PROBE_TIMEOUT_MS);
      child.stdout?.on("data", (chunk: Buffer) => {
        // Accumulate capped so a chatty banner cannot balloon memory.
        if (out.length < PROBE_OUTPUT_CAP) out += chunk.toString("utf8");
      });
      child.stderr?.on("data", (chunk: Buffer) => {
        // Some tools print --version to stderr (older python on Windows) — keep it.
        if (out.length < PROBE_OUTPUT_CAP) out += chunk.toString("utf8");
      });
      child.on("error", (err) => {
        // ENOENT = not installed; anything else is reported verbatim.
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve({id, ok: false, version: null, error: (err as NodeJS.ErrnoException).code === "ENOENT" ? "not found on PATH" : (err as Error).message});
      });
      child.on("close", (code) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        const version = probe.parse(out).slice(0, 200);
        if (code === 0 && version.length > 0) {
          resolve({id, ok: true, version, error: null});
        } else {
          resolve({id, ok: false, version: null, error: code === 0 ? "no version output" : `exit code ${code}`});
        }
      });
    } catch (err) {
      // A spawn throw (bad args, EPERM) still resolves as a failed probe.
      resolve({id, ok: false, version: null, error: (err as Error).message});
    }
  });
}

export async function POST() {
  try {
    // Probe every cataloged check in parallel — one row per check, catalog order.
    const results = await Promise.all(ENV_DOCTOR_CHECKS.map((check) => ProbeOneTool(check.id)));
    return NextResponse.json({ok: true, results});
  } catch (err) {
    return NextResponse.json({error: `Environment probe failed: ${(err as Error).message}`}, {status: 500});
  }
}
