import {NextResponse} from "next/server";
import {spawn} from "node:child_process";
import {clampLogTail, parseDockerHostLimits, parseDockerInspect, parseDockerPsOutput, parseDockerStatsOutput, safeDockerRef, type DockerHostLimits} from "@/lib/docker-format";

/**
 * POST /api/docker — the DOCKER CONTAINER MANAGER's server half.
 *
 * Body: { action: "list" | "logs" | "start" | "stop" | "restart" | "inspect" | "stats",
 *         container?: string, tail?: number }
 *
 * The route shells out to the docker CLI with a STRICT ALLOWLIST —
 * exactly these argv shapes, nothing else:
 *
 *   list    → docker ps -a --format json          (read-only)
 *   logs    → docker logs --tail N <container>    (read-only, N ≤ 500)
 *   inspect → docker inspect <container>          (read-only)
 *   stats   → docker stats --no-stream --format json [<container>]
 *                                                   (read-only — every
 *                                                   running container
 *                                                   when no ref is
 *                                                   given)
 *   start   → docker start <container>            (lifecycle)
 *   stop    → docker stop <container>             (lifecycle)
 *   restart → docker restart <container>          (lifecycle)
 *
 * Hard rules: argv-array spawning only (NO shell, a crafted name can
 * never become a second command), container refs validated before
 * they reach argv (safeDockerRef), a 30 s timeout per call, output
 * caps, and an HONEST 503 when the docker CLI is absent (spawn
 * ENOENT) — the panel then says Docker is not available instead of
 * pretending. Read-only-first design: list/inspect/logs/stats need
 * no confirmation client-side; the lifecycle actions always do.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One docker call's ceiling — listing a huge daemon stays bounded. */
const TIMEOUT_MS = 30_000;
/** The log output cap (the panel asks for the last 100 lines). */
const MAX_LOG_CHARS = 200_000;

/** The raw spawn result. */
interface DockerRunResult {
    /** null = the spawn itself failed (docker absent / ENOENT). */
    code: number | null;
    stdout: string;
    stderr: string;
    spawnError: string | null;
}

/** Run one docker command (argv array, NO shell, timeout kill). */
function runDocker(args: string[]): Promise<DockerRunResult> {
    return new Promise((resolve) => {
        const child = spawn("docker", args, {stdio: ["ignore", "pipe", "pipe"]});
        let stdout = "";
        let stderr = "";
        child.stdout.on("data", (c: Buffer) => (stdout += c.toString("utf-8")));
        child.stderr.on("data", (c: Buffer) => (stderr += c.toString("utf-8")));
        const timer = setTimeout(() => {
            try {
                child.kill("SIGKILL");
            } catch {
                /* already dead */
            }
        }, TIMEOUT_MS);
        child.on("error", (err) => {
            clearTimeout(timer);
            // ENOENT ("spawn docker ENOENT") = the CLI is not installed.
            resolve({code: null, stdout: "", stderr: "", spawnError: err.message});
        });
        child.on("close", (code) => {
            clearTimeout(timer);
            resolve({code, stdout, stderr, spawnError: null});
        });
    });
}

export async function POST(request: Request) {
    let body: { action?: string; container?: string; tail?: number };
    try {
        body = await request.json();
    } catch {
        return NextResponse.json({ok: false, error: "Invalid JSON body."}, {status: 400});
    }
    const action = typeof body.action === "string" ? body.action : "";

    /* ── list: every container, read-only ─────────────────────────── */
    if (action === "list") {
        const res = await runDocker(["ps", "-a", "--format", "json"]);
        if (res.spawnError) {
            return NextResponse.json(
                {ok: false, dockerAvailable: false, error: `Docker is not available on this machine (${res.spawnError}).`},
                {status: 503}
            );
        }
        if (res.code !== 0) {
            return NextResponse.json({
                ok: false,
                dockerAvailable: true,
                error: res.stderr.trim() || `docker ps exited ${res.code}.`,
            });
        }
        return NextResponse.json({
            ok: true,
            dockerAvailable: true,
            containers: parseDockerPsOutput(res.stdout),
        });
    }

    /* ── stats: the live resource profile, read-only ──────────────────
     * docker stats --no-stream --format json — ONE snapshot (no
     * streaming), every running container when no ref is given or
     * just the named one; a named container also gets its HOST-CONFIG
     * limits (Memory / NanoCpus from docker inspect) alongside, so
     * the panel can judge usage against the CONFIGURED cap. This
     * block runs BEFORE the container-ref gate below — the action
     * accepts NO ref (a whole-daemon snapshot) as well as one. */
    if (action === "stats") {
        const ref = body.container === undefined ? null : safeDockerRef(body.container);
        if (body.container !== undefined && !ref) {
            return NextResponse.json(
                {ok: false, error: "A valid container name or id is required."},
                {status: 400}
            );
        }
        const args = ref ? ["stats", "--no-stream", "--format", "json", ref] : ["stats", "--no-stream", "--format", "json"];
        const res = await runDocker(args);
        if (res.spawnError) {
            return NextResponse.json(
                {ok: false, dockerAvailable: false, error: `Docker is not available on this machine (${res.spawnError}).`},
                {status: 503}
            );
        }
        if (res.code !== 0) {
            return NextResponse.json({
                ok: false,
                error: res.stderr.trim() || `docker stats exited ${res.code}.`,
            });
        }
        const rows = parseDockerStatsOutput(res.stdout);
        // A NAMED container's configured limits ride along when the
        // inspect answers (best-effort — a vanishing container still
        // returns its live row, if any).
        let limits: DockerHostLimits | null = null;
        if (ref) {
            const inspectRes = await runDocker(["inspect", ref]);
            if (inspectRes.code === 0) {
                limits = parseDockerHostLimits(inspectRes.stdout);
            }
        }
        return NextResponse.json({ok: true, stats: rows, ...(limits ? {limits} : {})});
    }

    /* ── the container-scoped actions (validated ref required) ────── */
    const container = safeDockerRef(body.container);
    if (!container) {
        return NextResponse.json(
            {ok: false, error: "A valid container name or id is required."},
            {status: 400}
        );
    }

    if (action === "logs") {
        // The tail-100 log viewer (the client may ask 1..500).
        const tail = clampLogTail(body.tail);
        const res = await runDocker(["logs", "--tail", String(tail), container]);
        if (res.spawnError) {
            return NextResponse.json(
                {ok: false, dockerAvailable: false, error: `Docker is not available on this machine (${res.spawnError}).`},
                {status: 503}
            );
        }
        if (res.code !== 0) {
            return NextResponse.json({
                ok: false,
                error: res.stderr.trim() || `docker logs exited ${res.code}.`,
            });
        }
        // docker logs interleaves stdout+stderr; both are evidence.
        const combinedLog = (res.stdout + (res.stderr ? `\n${res.stderr}` : "")).slice(0, MAX_LOG_CHARS);
        return NextResponse.json({ok: true, log: combinedLog, truncated: combinedLog.length >= MAX_LOG_CHARS});
    }

    if (action === "inspect") {
        const res = await runDocker(["inspect", container]);
        if (res.spawnError) {
            return NextResponse.json(
                {ok: false, dockerAvailable: false, error: `Docker is not available on this machine (${res.spawnError}).`},
                {status: 503}
            );
        }
        if (res.code !== 0) {
            return NextResponse.json({
                ok: false,
                error: res.stderr.trim() || `docker inspect exited ${res.code}.`,
            });
        }
        const info = parseDockerInspect(res.stdout);
        if (!info) {
            return NextResponse.json({ok: false, error: "Could not parse docker inspect output."}, {status: 500});
        }
        return NextResponse.json({ok: true, info});
    }

    if (action === "start" || action === "stop" || action === "restart") {
        // The lifecycle verbs — the UI confirmed before calling.
        const res = await runDocker([action, container]);
        if (res.spawnError) {
            return NextResponse.json(
                {ok: false, dockerAvailable: false, error: `Docker is not available on this machine (${res.spawnError}).`},
                {status: 503}
            );
        }
        if (res.code !== 0) {
            return NextResponse.json({
                ok: false,
                error: res.stderr.trim() || `docker ${action} exited ${res.code}.`,
            });
        }
        return NextResponse.json({
            ok: true,
            output: (res.stdout + res.stderr).trim().slice(0, 4_000) || `docker ${action} ${container} done.`,
        });
    }

    return NextResponse.json(
        {ok: false, error: "Unknown action. Use list | logs | inspect | stats | start | stop | restart."},
        {status: 400}
    );
}
