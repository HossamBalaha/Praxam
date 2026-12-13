import {NextRequest, NextResponse} from "next/server";
import fs from "node:fs";
import path from "node:path";

/**
 * POST /api/desktop-port — the IN-APP desktop config settings ("the
 * port picker", the update channel, the GPU fallback toggles).
 *
 * Only meaningful under the ELECTRON shell (PRAXAM_USER_DATA is exported
 * by electron-main.js before the server boots). The pick is written to
 * the USER-DATA praxam-desktop.json — a location writable without
 * elevation — and electron-main reads it FIRST at the next launch
 * (before the installer's exe-adjacent file).
 *
 * CONFIG-SOURCE RECONCILIATION (#46): the installer's exe-adjacent
 * praxam-desktop.json and the in-app userData one used to be two
 * un-merged sources of truth. When the exe directory is writable
 * (portable installs, user-dir installs), the SAME pick is now mirrored
 * there, so both files agree; the response reports every location that
 * was written. The running server keeps its port until the app
 * restarts; the response says so.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const PORT_MIN = 1024;
const PORT_MAX = 65535;

/** Merge-Write one config file (preserving unknown keys). */
function mergeWriteConfig(target: string, patch: Record<string, unknown>): boolean {
    try {
        const existing: Record<string, unknown> = (() => {
            try {
                const parsed = JSON.parse(fs.readFileSync(target, "utf-8"));
                return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : {};
            } catch {
                return {};
            }
        })();
        const merged = {...existing, ...patch, updatedAt: new Date().toISOString()};
        fs.mkdirSync(path.dirname(target), {recursive: true});
        fs.writeFileSync(target, JSON.stringify(merged, null, 2) + "\n", "utf-8");
        return true;
    } catch {
        return false;
    }
}

export async function POST(request: NextRequest) {
    const userDataDir = process.env.PRAXAM_USER_DATA ?? "";
    if (!userDataDir) {
        // Not running under the desktop shell — the web build's port is
        // the server operator's, not the app's, business.
        return NextResponse.json(
            {ok: false, error: "not-desktop", message: "This setting only exists in the Praxam desktop app."},
            {status: 400}
        );
    }
    let body: {port?: unknown; updateChannel?: unknown; gpuDisabled?: unknown; angleBackend?: unknown; crashReports?: unknown};
    try {
        body = (await request.json()) as typeof body;
    } catch {
        return NextResponse.json({ok: false, error: "invalid-body"}, {status: 400});
    }
    // The port (optional in this round — the channel/GPU fields may ride
    // alone).
    const patch: Record<string, unknown> = {};
    if (body.port !== undefined) {
        const port = Number(body.port);
        if (!Number.isInteger(port) || port < PORT_MIN || port > PORT_MAX) {
            return NextResponse.json(
                {ok: false, error: "invalid-port", message: `Pick a port between ${PORT_MIN} and ${PORT_MAX}.`},
                {status: 400}
            );
        }
        patch.port = port;
    }
    // The update channel (#49): stable (default) or beta (pre-releases).
    if (body.updateChannel !== undefined) {
        if (body.updateChannel !== "stable" && body.updateChannel !== "beta") {
            return NextResponse.json({ok: false, error: "invalid-channel", message: "The channel is either stable or beta."}, {status: 400});
        }
        patch.updateChannel = body.updateChannel;
    }
    // The GPU fallback toggles (#53).
    if (body.gpuDisabled !== undefined) {
        if (typeof body.gpuDisabled !== "boolean") {
            return NextResponse.json({ok: false, error: "invalid-gpu", message: "gpuDisabled must be a boolean."}, {status: 400});
        }
        patch.gpuDisabled = body.gpuDisabled;
    }
    // The crash-report CONSENT switch — true writes local minidumps
    // (uploadToServer:false; nothing ever leaves the machine), applied
    // at the next launch. Opt-in only.
    if (body.crashReports !== undefined) {
        if (typeof body.crashReports !== "boolean") {
            return NextResponse.json(
                {ok: false, error: "invalid-crash-reports", message: "crashReports must be a boolean."},
                {status: 400}
            );
        }
        patch.crashReports = body.crashReports;
    }
    if (body.angleBackend !== undefined) {
        const backend = String(body.angleBackend);
        if (!["", "gl", "d3d11", "vulkan", "swiftshader"].includes(backend)) {
            return NextResponse.json({ok: false, error: "invalid-angle", message: "The ANGLE backend must be gl, d3d11, vulkan or swiftshader."}, {status: 400});
        }
        patch.angleBackend = backend;
    }
    if (Object.keys(patch).length === 0) {
        return NextResponse.json({ok: false, error: "empty-body", message: "Nothing to save."}, {status: 400});
    }
    // Write the USER-DATA config (always writable)…
    const userDataOk = mergeWriteConfig(path.join(userDataDir, "praxam-desktop.json"), patch);
    if (!userDataOk) {
        return NextResponse.json({ok: false, error: "write-failed", message: "The user-data config could not be written."}, {status: 500});
    }
    // …and MIRROR the pick next to the exe when that directory is
    // writable (#46) — the two sources never disagree on portable and
    // user-dir installs; an elevated Program Files install stays
    // userData-only (the response says so).
    const exeDir = process.env.PRAXAM_EXE_DIR ?? "";
    let exeDirOk = false;
    if (exeDir) {
        exeDirOk = mergeWriteConfig(path.join(exeDir, "praxam-desktop.json"), patch);
    }
    const portNote = patch.port !== undefined ? ` Praxam serves on port ${patch.port} after the next restart.` : "";
    return NextResponse.json({
        ok: true,
        ...(patch.port !== undefined ? {port: patch.port as number} : {}),
        written: {userData: true, exeDir: exeDirOk},
        message: `Saved.${portNote}${exeDirOk ? " (mirrored next to the executable)" : ""}`,
    });
}

/** GET — the effective desktop config + WHICH source supplied it, so
 *  Settings can show the truth (#46). */
export async function GET() {
    const userDataDir = process.env.PRAXAM_USER_DATA ?? "";
    if (!userDataDir) {
        return NextResponse.json({ok: false, error: "not-desktop"}, {status: 400});
    }
    const readConfig = (dir: string): Record<string, unknown> | null => {
        try {
            const parsed = JSON.parse(fs.readFileSync(path.join(dir, "praxam-desktop.json"), "utf-8"));
            return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
        } catch {
            return null;
        }
    };
    const user = readConfig(userDataDir);
    // The LOCAL minidump listing (Crashpad's completed dir) — the
    // crash-report consent row in Settings shows what would be shared
    // with a bug report: newest first, capped at 20, never content.
    const listCrashDumps = (): {name: string; size: number; at: number}[] => {
        try {
            const crashDir = path.join(userDataDir, "Crashpad", "completed");
            const entries = fs.readdirSync(crashDir, {withFileTypes: true}) as fs.Dirent[];
            const dumps = entries
                .filter((e) => e.isFile() && (e.name.endsWith(".dmp") || e.name.endsWith(".dmp.gz")))
                .map((e) => {
                    const full = path.join(crashDir, e.name);
                    const st = fs.statSync(full);
                    return {name: e.name, size: st.size, at: st.mtimeMs};
                });
            // Newest first.
            dumps.sort((a, b) => b.at - a.at);
            return dumps.slice(0, 20);
        } catch {
            return [];
        }
    };
    const exe = process.env.PRAXAM_EXE_DIR ? readConfig(process.env.PRAXAM_EXE_DIR) : null;
    // The resolution order mirrors electron-main's ReadPreferredPortFromConfig.
    const effective = user ?? exe;
    return NextResponse.json({
        ok: true,
        config: effective ?? {},
        source: user ? "userData" : exe ? "exe-dir" : "default",
        sources: {userData: user !== null, exeDir: exe !== null},
        // The crash-report surface (#19): the consent state + the LOCAL
        // minidump listing (empty until consent is ON and a native
        // crash happened).
        crashReports: effective?.crashReports === true,
        crashDumps: listCrashDumps(),
    });
}
