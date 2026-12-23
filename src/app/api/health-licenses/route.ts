import {NextResponse} from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import {getScriptsRoot} from "@/lib/scripts";
import {
    extractNpmLicenseField,
    lookupPyPiLicense,
    parseRequirementsEntries,
    type LicenseEntry,
} from "@/lib/project-health";

/**
 * GET /api/health-licenses — the LICENSE COMPLIANCE half of the Project
 * Health dialog's informational fourth pillar. Server-side on purpose:
 * node_modules and requirements.txt live on the app's filesystem, so
 * the reads happen HERE and the PURE halves (the table lookup, the
 * requirements parser, the license-field extractor and the risk
 * assessment in lib/project-health.ts) stay unit-tested.
 *
 * The scan covers both ecosystems of the ACTIVE project root:
 *
 *   · npm — the root package.json's dependencies (+ devDependencies),
 *     each package's license read from node_modules/<pkg>/package.json
 *     when node_modules exists (the installed package's own metadata —
 *     the manifest alone does not carry licenses). Absent node_modules
 *     is an HONEST skip (a note, never invented values).
 *
 *   · Python — requirements.txt entries looked up in the built-in PyPI
 *     table (~30 most common packages, lib/project-health.ts); entries
 *     the table does not carry report as "UNKNOWN" so the risk
 *     assessment can flag them "notice — verify manually".
 *
 * Response: { ok, npm: [{name, license}], python: [{name, license}],
 *             notes: string[] }.
 *
 * The whole pillar is INFORMATIONAL — the dialog renders the
 * "informational only, not legal advice" disclaimer next to it.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** How many entries per ecosystem one scan returns (the honest cap —
 *  a giant dependency tree still renders, the tail is noted). */
const MAX_ENTRIES = 200;

/** A valid npm dependency name for a node_modules read: no separators
 *  that could escape the join, no absolute/dotdot segments (scoped
 *  names like @scope/name stay legal). */
function isSafeNpmName(name: string): boolean {
    if (!name || name.length > 300) return false;
    if (name.startsWith("/") || name.includes("\\") || name.includes("\0")) return false;
    return name.split("/").every((seg) => seg.length > 0 && seg !== "." && seg !== "..");
}

export async function GET() {
    // The active project root — the same resolution the health-deps
    // route (npm audit) and every project scan use.
    const root = getScriptsRoot();
    const notes: string[] = [];
    const npm: LicenseEntry[] = [];
    const python: LicenseEntry[] = [];

    /* ── npm: the manifest's dependencies → node_modules licenses. ── */
    try {
        const pkgPath = path.join(/* turbopackIgnore: true */ root, "package.json");
        const manifestRaw = await fs.readFile(pkgPath, "utf-8").catch(() => null);
        if (manifestRaw === null) {
            notes.push("npm licenses were skipped — no package.json in the project root.");
        } else {
            const manifest = JSON.parse(manifestRaw) as {
                dependencies?: Record<string, string>;
                devDependencies?: Record<string, string>;
            };
            // dependencies first, then devDependencies (optional — they
            // ride the same informational scan).
            const names = [
                ...Object.keys(manifest.dependencies ?? {}),
                ...Object.keys(manifest.devDependencies ?? {}),
            ].filter(isSafeNpmName);
            const seen = new Set<string>();
            const distinct = names.filter((n) => (seen.has(n) ? false : (seen.add(n), true)));
            if (distinct.length === 0) {
                notes.push("npm licenses were skipped — the package.json declares no dependencies.");
            } else {
                // The installed tree is the license source: without
                // node_modules there is nothing honest to report yet.
                const modulesDir = path.join(/* turbopackIgnore: true */ root, "node_modules");
                const modulesStat = await fs.stat(modulesDir).catch(() => null);
                if (modulesStat === null || !modulesStat.isDirectory()) {
                    notes.push("npm licenses were skipped — node_modules is absent (run npm install to scan the installed licenses).");
                } else {
                    for (const name of distinct.slice(0, MAX_ENTRIES)) {
                        // Containment: the joined metadata path must stay
                        // inside the project's node_modules.
                        const metaPath = path.join(modulesDir, name, "package.json");
                        const rel = path.relative(modulesDir, metaPath);
                        if (rel.startsWith("..") || path.isAbsolute(rel)) continue;
                        const raw = await fs.readFile(metaPath, "utf-8").catch(() => null);
                        let license = "UNKNOWN";
                        if (raw !== null) {
                            try {
                                const parsed = extractNpmLicenseField(JSON.parse(raw));
                                if (parsed) license = parsed;
                            } catch {
                                /* unparseable metadata — stays UNKNOWN */
                            }
                        }
                        npm.push({name, license});
                    }
                    if (distinct.length > MAX_ENTRIES) {
                        notes.push(`npm licenses were capped at the first ${MAX_ENTRIES} of ${distinct.length} dependencies.`);
                    }
                }
            }
        }
    } catch {
        notes.push("npm licenses were skipped — the package.json could not be read.");
    }

    /* ── Python: requirements.txt → the built-in PyPI table. ──────── */
    try {
        const reqPath = path.join(/* turbopackIgnore: true */ root, "requirements.txt");
        const reqRaw = await fs.readFile(reqPath, "utf-8").catch(() => null);
        if (reqRaw === null) {
            notes.push("Python licenses were skipped — no requirements.txt in the project root.");
        } else {
            const names = parseRequirementsEntries(reqRaw);
            const seen = new Set<string>();
            for (const name of names) {
                if (seen.size >= MAX_ENTRIES) {
                    notes.push(`Python licenses were capped at the first ${MAX_ENTRIES} of ${names.length} requirements entries.`);
                    break;
                }
                if (seen.has(name)) continue;
                seen.add(name);
                // A table miss reports UNKNOWN — the assessment flags
                // those "notice" with the verify-manually hint.
                python.push({name, license: lookupPyPiLicense(name) ?? "UNKNOWN"});
            }
        }
    } catch {
        notes.push("Python licenses were skipped — requirements.txt could not be read.");
    }

    return NextResponse.json({ok: true, npm, python, notes});
}
