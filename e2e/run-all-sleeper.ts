/**
 * e2e/run-all-sleeper.ts — the order-independence helper for the Run-All
 * batch specs. NOT a spec (no .spec.ts suffix — Playwright never collects
 * it); imported by scripts-verify.spec.ts, ui-fixes-batch-pill.spec.ts
 * and ux-fixes.spec.ts.
 *
 * WHY THIS EXISTS: those three specs assert the batch's LIVE mid-run
 * state — the progressbar, the dismiss-to-pill, the status-bar chip —
 * and each presses Escape right after the dialog opens, assuming the
 * batch is still RUNNING. Nothing in the shipped tree guaranteed that:
 * "Getting Started" carries only seven quick scripts, and the suite's
 * serial runs passed only because run-elapsed-counter.spec.ts — which
 * sorts EARLIER — happened to leave its 25-second SleepProbe.py in the
 * folder for the rest of the run, so every later Run All batch provably
 * outlived the assertions. The CI shard grid split the suite into
 * lanes, and the lane that carries the Run-All specs does NOT carry
 * run-elapsed-counter: the batch finished inside the assertions'
 * polling window and all three specs failed on the first sharded CI
 * run (the progressbar was never seen; Escape landed after the batch).
 *
 * Each spec now seeds its own guaranteed-slow probe, restoring the
 * invariant in EVERY lane, every order, every runner speed — the
 * assertions resolve seconds inside a ~10 s window instead of racing
 * the tail of a 7-file quick batch.
 *
 * The file goes through the real workspace APIs (delete-then-create,
 * exactly how run-elapsed-counter plants SleepProbe.py — delete first
 * because the three specs share one probe name and a spec that ran
 * earlier in the same lane may have left it behind), and the residue
 * teardown sweeps it afterwards (probe-residue-teardown.mjs's list) so
 * the shipped tree never carries it.
 */
import {type Page} from "@playwright/test";

/** The probe filename — unique, never shipped, listed in the residue
 * teardown's PROBE_FILES. */
export const RUN_ALL_SLEEPER_FILE = "RunAllSleeper.py";

/** The folder slug the way the app derives it (lib/scripts slugify:
 * base64url of the display name) — same derivation run-elapsed-counter
 * uses, computed in the browser so no Node/Browser btoa mismatch. */
async function folderSlugOf(page: Page, folderName: string): Promise<string> {
    return page.evaluate(
        (name) => btoa(name).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""),
        folderName
    );
}

/** Seed the guaranteed-slow probe into the folder (default: "Getting
 * Started"). Call BEFORE the spec reads the tree (the callers reload
 * right after, so the folder row and the runnable count include it).
 * The sleeper streams one line per second for ~10 s and exits 0 — long
 * enough that every mid-batch assertion resolves well inside the batch,
 * short enough that the specs' 120–150 s completion budgets stay safe. */
export async function seedRunAllSleeper(page: Page, folderName = "Getting Started"): Promise<void> {
    const folder = await folderSlugOf(page, folderName);
    await page.evaluate(async ({folder, fileName}) => {
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, file: btoa(fileName).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}),
        }).catch(() => null);
        await fetch("/api/file-create", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({
                folder,
                fileName,
                content: "import time\nfor i in range(10):\n    print('run-all sleeper tick', i, flush=True)\n    time.sleep(1)\nprint('sleeper done')\n",
            }),
        });
    }, {folder, fileName: RUN_ALL_SLEEPER_FILE});
}
