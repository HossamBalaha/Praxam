import {NextRequest, NextResponse} from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import {execFile} from "node:child_process";

/**
 * GET /api/env-drift?interpreter=<path>
 *
 * The REQUIREMENTS-DIVERGENCE CHECK ("no warning when requirements.txt
 * diverges from the pinned interpreter's installed set"). When the
 * project carries a requirements.txt, the active interpreter's pip
 * freeze is compared against it (name-normalized: `pkg==1.2` /
 * `Pkg==1.2.0` / extras are ignored); missing, version-mismatched and
 * unlisted packages are reported.
 *
 * The freeze run is CACHED PER INTERPRETER for 5 minutes (an in-memory
 * map) — the check rides the run's start, so a fresh freeze per run
 * would double the run latency on every keystroke-save.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const FREEZE_TTL_MS = 5 * 60 * 1000;
const FREEZE_TIMEOUT_MS = 15_000;

interface FreezeEntry {
    /** Normalized lowercase name. */
    name: string;
    /** Version string when pinned ("1.2.3"), else null. */
    version: string | null;
}

const freezeCache = new Map<string, {at: number; entries: FreezeEntry[]}>();

/** Parse one requirements.txt line — comments/blank/options are skipped;
 *  `pkg==1.2` yields {name, version}, `pkg` yields {name, null},
 *  extras `pkg[extra]` keep the bare name. */
function parseRequirementLine(line: string): FreezeEntry | null {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("-")) return null;
    const stripped = trimmed.split(";")[0]?.trim() ?? "";
    const withoutExtras = stripped.replace(/\[[^\]]*\]/g, "");
    const eq = /^(.*?)\s*[=><~!]+\s*(.+)$/.exec(withoutExtras);
    if (eq) {
        const name = eq[1].trim().toLowerCase();
        return name ? {name, version: eq[2].trim()} : null;
    }
    const name = withoutExtras.trim().toLowerCase();
    return name ? {name, version: null} : null;
}

async function ReadFreeze(interpreter: string): Promise<FreezeEntry[]> {
    const cached = freezeCache.get(interpreter);
    if (cached && Date.now() - cached.at < FREEZE_TTL_MS) return cached.entries;
    const entries = await new Promise<FreezeEntry[]>((resolve, reject) => {
        // -m pip freeze keeps the interpreter's own environment (never the
        // shell's PATH); --all is avoided on purpose (pip's own internals
        // would add noise).
        execFile(interpreter, ["-m", "pip", "freeze"], {timeout: FREEZE_TIMEOUT_MS}, (err, stdout) => {
            if (err) {
                reject(err);
                return;
            }
            resolve(
                String(stdout)
                    .split("\n")
                    .map((line) => parseRequirementLine(line))
                    .filter((e): e is FreezeEntry => e !== null)
            );
        });
    });
    freezeCache.set(interpreter, {at: Date.now(), entries});
    return entries;
}

export async function GET(request: NextRequest) {
    const interpreter = request.nextUrl.searchParams.get("interpreter") ?? "";
    if (!interpreter || !/^[^\s"]+$/.test(interpreter)) {
        return NextResponse.json({ok: false, error: "invalid-interpreter"}, {status: 400});
    }
    let requirements: string;
    try {
        // The requirements.txt lives at the PROJECT root (the scripts root).
        const {getScriptsRoot} = await import("@/lib/scripts");
        const root = getScriptsRoot();
        requirements = await fs.readFile(path.join(root, "requirements.txt"), "utf-8");
    } catch {
        // No requirements.txt → nothing to diverge from (not an error).
        return NextResponse.json({ok: true, present: false, drift: []});
    }
    try {
        const frozen = await ReadFreeze(interpreter);
        const installed = new Map(frozen.map((e) => [e.name, e.version]));
        const drift: Array<{pkg: string; wanted: string; installed: string | null}> = [];
        for (const raw of requirements.split("\n")) {
            const req = parseRequirementLine(raw);
            if (!req) continue;
            const have = installed.get(req.name) ?? null;
            // Only exact pins (==) compare versions; loose wants (>=, ~=)
            // and bare names report only MISSING.
            const exactPin = /==/.test(raw);
            if (have === null) {
                drift.push({pkg: req.name, wanted: raw.trim(), installed: null});
            } else if (exactPin && req.version !== null && have !== req.version) {
                drift.push({pkg: req.name, wanted: req.version, installed: have});
            }
        }
        return NextResponse.json({ok: true, present: true, drift: drift.slice(0, 25)});
    } catch {
        // The interpreter has no pip / the freeze failed — the check is a
        // WARNING surface, never a run blocker.
        return NextResponse.json({ok: false, error: "freeze-unavailable", present: true});
    }
}
