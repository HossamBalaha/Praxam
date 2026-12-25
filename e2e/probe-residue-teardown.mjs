/**
 * Praxam — the e2e residue teardown (.mjs: the runner loads the
 * globalTeardown through plain Node ESM, unlike the transpiled .ts
 * globalSetup).
 *
 * WHY THIS EXISTS: several specs create throwaway PROBE files through
 * the real workspace APIs (file-create) and never delete them — the
 * files persist in the SHIPPED workspace (`python_scripts/…`) after a
 * suite run. That is doubly bad:
 *   1. the next spec in the same run sees a workspace that no longer
 *      matches the shipped tree — the Run-All spec reads the folder's
 *      runnable count from the tree, inherits a 25-second SleepProbe.py
 *      from an earlier spec, and its batch then blows the test's time
 *      budget;
 *   2. a zip cut from the tree after a run ships the residue to users.
 *
 * The teardown walks `python_scripts/` and deletes every file whose
 * name is in the probe list below — the names are unique, never
 * shipped, and only ever created by specs. Shipped files are never
 * touched.
 *
 * ONE runtime-state exception: the TERMINAL SESSION RECORD is part of
 * the residue contract. Each suite run leaves its shell/split sessions
 * in `.praxam/terminal-sessions.json`, and the next run RESTORES them
 * (the restart-persistence contract) — after a few local runs the
 * panel opens with five tabs and the terminal-split spec's exact
 * count assertion reads the accumulated state instead of its own two
 * sessions (CI's fresh runner never sees this, but the suite must be
 * deterministic everywhere). The file is deleted; the app recreates it
 * on demand — the same "recreated when needed" rule the rest of
 * `.praxam/` already follows. Everything else in `.praxam/` is NOT
 * the teardown's business: gitignored, recreated on demand, and
 * excluded by the packaging scripts.
 */
import {readdir, rm} from "node:fs/promises";
import {join} from "node:path";
import {fileURLToPath} from "node:url";

/** Probe filenames the specs create (sorted; unique — never shipped). */
const PROBE_FILES = new Set([
    "ConsoleCapProbe.py",
    "CssCacheProbe.css",
    "CssLargeProbe.css",
    "CssUndoProbe.css",
    "CssWorkerViewProbe.css",
    "EditorColorsProbe.py",
    "EditorUndoA.txt",
    "EditorUndoB.txt",
    "ExportEverythingProbe.py",
    "FlickerProbe.html",
    "LongOutputProbe.py",
    "NarrowChromeProbe.txt",
    "RemainingBig.css",
    "RemainingStyle.html",
    "RemainingSweep.html",
    "RemainingUndo.css",
    "RemainingUndo.py",
    "RemainingUndoLong.py",
    "RunAllSleeper.py",
    "SleepProbe.py",
    "StyleColorProbe.html",
    "StyleColorProbeEdit.html",
    "TrustGateProbeA.py",
    "TrustGateProbeB.py",
    "ZHostileOutputProbe.py",
    "ZigzagCssAlignProbe.css",
    "ZigzagParityProbe.css",
    "ZigzagTomlAlignProbe.toml",
    "unformatted.py",
]);

/** Walk the workspace (bounded depth — every spec's probe lives within
 *  four levels) and collect probe-file matches. */
async function collectProbes(dir, depth) {
    const found = [];
    let entries;
    try {
        entries = await readdir(dir, {withFileTypes: true});
    } catch {
        return found; // missing folder — nothing to sweep
    }
    for (const entry of entries) {
        const full = join(dir, entry.name);
        if (entry.isFile() && PROBE_FILES.has(entry.name)) {
            found.push(full);
        } else if (entry.isDirectory() && !entry.name.startsWith(".") && depth < 4) {
            found.push(...(await collectProbes(full, depth + 1)));
        }
    }
    return found;
}

export default async function probeResidueTeardown() {
    const root = fileURLToPath(new URL("..", import.meta.url));
    // Reset the terminal-session record — see the header note: the
    // next suite run must not inherit THIS run's live sessions.
    try {
        await rm(join(root, "python_scripts", ".praxam", "terminal-sessions.json"), {force: true});
    } catch { /* already gone */ }
    const probes = await collectProbes(join(root, "python_scripts"), 0);
    for (const file of probes) {
        await rm(file, {force: true}).catch(() => null);
    }
    if (probes.length > 0) {
        console.log(
            `[teardown] removed ${probes.length} e2e probe file(s) from the workspace — the shipped tree stays clean.`
        );
    }
}
