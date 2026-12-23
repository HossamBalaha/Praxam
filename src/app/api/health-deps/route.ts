import {NextResponse} from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import {spawn} from "node:child_process";
import {getScriptsRoot} from "@/lib/scripts";

/**
 * POST /api/health-deps — the JS half of the Project Health dialog's
 * Dependencies factor: `npm audit --json` for the ACTIVE project's
 * root package.json.
 *
 * Body: {} (the active project root is server-side state).
 *
 * Honest skips (npmSkipped: true, never a fake zero):
 *   - no package.json in the project root → "not a JS project";
 *   - npm not installed (spawn ENOENT) → "npm is absent".
 *
 * npm audit exits NON-ZERO when it finds vulnerabilities — that is a
 * SUCCESS from this route's perspective (the JSON body still parses);
 * only a missing/broken JSON body is an error. The output is capped
 * and the spawn carries a hard 30 s timeout (npm audit can phone the
 * registry slowly).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The npm audit ceiling. */
const NPM_AUDIT_TIMEOUT_MS = 30_000;
/** The JSON output cap. */
const MAX_OUTPUT_CHARS = 2_000_000;

export async function POST() {
    // The active project root — a package.json THERE makes it a JS
    // project (the documented rule).
    const root = getScriptsRoot();
    const pkgPath = path.join(/* turbopackIgnore: true */ root, "package.json");
    try {
        const stat = await fs.stat(/* turbopackIgnore: true */ pkgPath);
        if (!stat.isFile()) throw new Error("not a file");
    } catch {
        return NextResponse.json({
            ok: true,
            npmSkipped: true,
            reason: "not a JS project (no package.json in the project root)",
        });
    }

    // Run npm audit --json in the project root.
    const result = await new Promise<{code: number | null; stdout: string; stderr: string; spawnError: string | null}>((resolve) => {
        const child = spawn("npm", ["audit", "--json"], {
            cwd: root,
            env: process.env,
            stdio: ["ignore", "pipe", "pipe"],
        });
        let stdout = "";
        let stderr = "";
        child.stdout?.on("data", (c: Buffer) => (stdout += c.toString("utf-8")));
        child.stderr?.on("data", (c: Buffer) => (stderr += c.toString("utf-8")));
        const timer = setTimeout(() => {
            try {
                child.kill("SIGKILL");
            } catch {
                /* already dead */
            }
        }, NPM_AUDIT_TIMEOUT_MS);
        child.on("error", (err) => {
            clearTimeout(timer);
            resolve({code: null, stdout: "", stderr: "", spawnError: err.message});
        });
        child.on("close", (code) => {
            clearTimeout(timer);
            resolve({code, stdout, stderr, spawnError: null});
        });
    });

    // npm absent — the honest skip.
    if (result.spawnError) {
        return NextResponse.json({
            ok: true,
            npmSkipped: true,
            reason: `npm is not available (${result.spawnError})`,
        });
    }

    // npm audit's own hard failures (no lockfile, registry down).
    const trimmed = result.stdout.trim().slice(0, MAX_OUTPUT_CHARS);
    if (!trimmed.startsWith("{")) {
        return NextResponse.json({
            ok: true,
            npmSkipped: true,
            reason: result.stderr.trim().slice(0, 300) || "npm audit produced no JSON (run npm install first).",
        });
    }

    // Hand the RAW JSON back — the pure parser in lib/project-health.ts
    // (countNpmAuditVulnerabilities, unit-tested) does the counting so
    // the dialog and the tests share one implementation.
    return NextResponse.json({
        ok: true,
        npmSkipped: false,
        json: trimmed,
        exitCode: result.code,
    });
}
