/**
 * Praxam — workspace trust gating spec.
 *
 * The workspace starts RESTRICTED (workspace-trust parity with the desktop editors,
 * src/lib/workspace-trust.ts): a fresh browser context auto-opens the
 * "Do you trust the files in this workspace?" dialog and every
 * execution entry point (Run, Debug, the Terminal) is gated behind the
 * decision. This spec pins both halves of the contract:
 *
 *   A. FRESH context — the dialog auto-opens; a Run attempt while
 *      undecided re-opens the gate (a manual open is never blocked by
 *      the dismissal cooldown) and NO run starts; "Trust workspace"
 *      closes the dialog and the retried Run executes.
 *   B. SEEDED context — the exact localStorage doc the app itself
 *      writes (StoredTrustDoc v2, keyed by the /api/workspace-info
 *      root) is preloaded, the dialog must NOT auto-open and Run works
 *      immediately.
 *
 * Both tests create their OWN contexts via browser.newContext() so the
 * suite-wide trust seed (e2e/trusted-workspace-setup.ts, applied
 * through playwright.config.ts's use.storageState) never leaks in: the
 * fresh context passes an EXPLICIT empty storage state, the seeded one
 * writes the doc in its init script.
 *
 * Run ad hoc:
 *   APP_E2E_SERVER=prod bunx playwright test e2e/trust-gating.spec.ts
 */
import {test, expect, type Page} from "@playwright/test";

/** Hardcoded like the collab specs' BASE — manual contexts do not
 *  inherit the config's use.baseURL. */
const BASE = "http://localhost:3333";

/** The trust doc's storage key (src/lib/workspace-trust.ts). */
const WORKSPACE_TRUST_KEY = "praxam.workspace-trust";

/** Stable tutorial-spotlight hook for the output panel. */
const OUTPUT_PANEL = "[data-tutorial=\"output-panel\"]";

/** The probe script this spec runs (created via /api/file-create like
 *  run-elapsed-counter.spec.ts / terminal-sanitization.spec.ts do). */
const MARKER = `trust-gate-probe-ok-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
const PROBE_BODY = `import time\ntime.sleep(4)\nprint("${MARKER}")\n`;

/** Per-test probe name — separate files keep the fresh test's gated
 * attempt from racing the seeded test's run (both run in one worker). */
function probeName(which: "fresh" | "seeded"): string {
    return which === "fresh" ? "TrustGateProbeA.py" : "TrustGateProbeB.py";
}

/** The dialog's accessible name (Radix AlertDialog) — see dialogLocator. */

function dialogLocator(page: Page) {
    // The accessible name comes from the AlertDialogTitle (Radix's
    // aria-labelledby wins over the content's own aria-label), so the
    // role query targets the title text (i18n trustTitle, en locale).
    return page.getByRole("alertdialog", {name: "Do you trust the files in this workspace?"});
}

/** Per-context boot: the tutorial overlay is disabled BEFORE any app
 *  JS runs (same seeding every other spec's loadApp does). */
function tutorialDoneInit(): string {
    return `
        try {
            window.localStorage.setItem("praxam.tutorial-done", "1");
            window.localStorage.removeItem("praxam.workspace-trust");
            window.localStorage.removeItem("praxam.workspace-trust-log");
        } catch (e) { /* storage blocked — the app degrades gracefully */ }
    `;
}

/** base64url slug of a folder / file name (lib/scripts.ts contract). */
async function slugOf(page: Page, name: string): Promise<string> {
    return page.evaluate((n) => btoa(n).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), name);
}

/** Create the probe .py (idempotent — a leftover from an earlier run
 *  is deleted first), wait until /api/folders serves it, then refresh
 *  the Explorer tree. */
async function createProbeFile(page: Page, which: "fresh" | "seeded"): Promise<void> {
    const name = probeName(which);
    const folderSlug = await slugOf(page, "Getting Started");
    const fileSlug = await slugOf(page, name);
    await page.evaluate(async ({folder, file, name, body}) => {
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            // The delete API takes the file SLUG — passing the raw name
            // decodes to garbage in deslugify and the self-heal delete
            // 404s, so a leftover from a failed earlier run survives and
            // the create below hits its 409 no-overwrite refusal.
            body: JSON.stringify({folder, file}),
        }).catch(() => null);
        await fetch("/api/file-create", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, fileName: name, content: body}),
        }).catch(() => null);
        const deadline = Date.now() + 20_000;
        for (;;) {
            const res = await fetch("/api/folders", {cache: "no-store"});
            const data = await res.json();
            const found = (data.folders ?? []).some(
                (f: {slug?: string; files?: Array<{name?: string}>}) =>
                    f.slug === folder && (f.files ?? []).some((x) => x.name === name)
            );
            if (found || Date.now() > deadline) break;
            await new Promise((r) => setTimeout(r, 1_000));
        }
        window.dispatchEvent(new CustomEvent("praxam:refresh-folders"));
    }, {folder: folderSlug, file: fileSlug, name, body: PROBE_BODY});
}

/** Delete the probe .py and refresh the tree (spec cleanup). */
async function deleteProbeFile(page: Page, which: "fresh" | "seeded"): Promise<void> {
    const name = probeName(which);
    const folderSlug = await slugOf(page, "Getting Started");
    const fileSlug = await slugOf(page, name);
    await page.evaluate(async ({folder, file}) => {
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, file}),
        }).catch(() => null);
        window.dispatchEvent(new CustomEvent("praxam:refresh-folders"));
    }, {folder: folderSlug, file: fileSlug});
}

/** Open the probe file through the Explorer's filter box (the
 *  run-elapsed-counter.spec.ts pattern). */
async function openProbeFile(page: Page, which: "fresh" | "seeded"): Promise<void> {
    const name = probeName(which);
    const filterBox = page.locator('input[aria-label="Filter folders and scripts"]');
    await filterBox.fill(name);
    const fileRow = page.locator("[data-vrow]").filter({hasText: name}).first();
    await fileRow.waitFor({state: "visible", timeout: 30_000});
    await fileRow.click();
    await page.waitForTimeout(1_200);
    await filterBox.fill("");
    await page.waitForTimeout(500);
}

/**
 * Click the viewer toolbar's Run button (exact accessible name "Run"
 * so the Run & Go menu / Run cell buttons never match — smoke.spec.ts
 * pattern) and dismiss the slow-run estimate if it pops.
 */
async function runFromToolbar(page: Page): Promise<void> {
    const runButton = page.getByRole("button", {name: /^Run$/});
    await runButton.click({timeout: 30_000});
    const warning = page.getByRole("alertdialog", {name: "This run may take a while"});
    try {
        await warning.waitFor({state: "visible", timeout: 2_000});
        await page.getByRole("button", {name: "Proceed With Run"}).click();
    } catch {
        /* not shown — the run started immediately */
    }
}

test.describe("workspace trust gating", () => {
    test("fresh context: auto-open, gated Run, then Trust workspace unlocks execution", async ({browser}) => {
        test.setTimeout(180_000);

        // A genuinely FRESH context: the explicit empty storageState
        // overrides any inherited seed, and the init script strips the
        // trust docs so the app boots undecided.
        const ctx = await browser.newContext({storageState: {cookies: [], origins: []}});
        const page = await ctx.newPage();
        await page.addInitScript(tutorialDoneInit());
        await page.goto(`${BASE}/ide/?project=default`, {timeout: 60_000});
        await page.getByRole("menuitem", {name: "File"}).waitFor({state: "visible", timeout: 30_000});

        // A — the trust dialog AUTO-OPENS for an undecided workspace.
        const dialog = dialogLocator(page);
        await expect(dialog).toBeVisible({timeout: 20_000});
        await expect(dialog).toContainText("Do you trust the files in this workspace?");
        await expect(dialog.getByRole("button", {name: "Trust workspace"})).toBeVisible();
        await expect(dialog.getByRole("button", {name: "Keep restricted"})).toBeVisible();

        // Decide "Keep restricted" for now — the modal closes and the
        // workspace stays gated (restricted mode keeps every execution
        // surface blocked; editing/browsing stay open). NOTE: Escape
        // does NOT close this dialog in practice — one of the app's
        // force-mounted dialog layers owns the Radix escape handler —
        // so the explicit decision button is the reliable path.
        await dialog.getByRole("button", {name: "Keep restricted"}).click();
        await expect(dialog).toBeHidden({timeout: 10_000});
        await page.waitForTimeout(800);
        await expect(dialog).toBeHidden();

        // B — the Run path is GATED while undecided: clicking Run (the
        // toolbar button, now reachable with the modal gone) opens the
        // trust dialog back up (a MANUAL open is never blocked by the
        // cooldown) and NO run starts.
        await createProbeFile(page, "fresh");
        await openProbeFile(page, "fresh");
        await runFromToolbar(page);
        await expect(dialog).toBeVisible({timeout: 15_000});
        // No execution happened: the running-state marker never appears
        // and the probe's stdout never lands in the output panel. (The
        // panel may still show a PREVIOUS run's server-side summary —
        // the run registry is server state shared across contexts — but
        // not its stdout, so the probe's marker is a safe no-run proof.
        // Scoped to the panel: the marker also appears in the open
        // file's SOURCE.)
        await page.waitForTimeout(1_500);
        await expect(page.getByText("Running script…")).toHaveCount(0);
        await expect(page.locator(OUTPUT_PANEL).getByText(MARKER)).toHaveCount(0);

        // C — "Trust workspace" decides + closes the dialog…
        await dialog.getByRole("button", {name: "Trust workspace"}).click();
        await expect(dialog).toBeHidden({timeout: 10_000});

        // …and the RETRIED Run executes end-to-end (the same run-flow
        // as run-elapsed-counter.spec.ts): the running state appears
        // and the probe's stdout lands in the output panel.
        await runFromToolbar(page);
        await expect(page.getByText("Running script…").first()).toBeVisible({timeout: 30_000});
        await expect(page.locator(OUTPUT_PANEL)).toBeVisible({timeout: 20_000});
        await expect(page.locator(OUTPUT_PANEL)).toContainText(MARKER, {timeout: 90_000});

        await deleteProbeFile(page, "fresh");
        await ctx.close();
    });

    test("seeded context: no dialog, Run executes immediately", async ({browser, request}) => {
        test.setTimeout(180_000);

        // The workspace root the app keys decisions by.
        const infoRes = await request.get("/api/workspace-info");
        expect(infoRes.ok(), "GET /api/workspace-info should respond 2xx").toBeTruthy();
        const info = (await infoRes.json()) as {root?: string};
        expect(info.root, "the workspace root should be reported").toBeTruthy();
        const root = info.root!;

        // Seed the EXACT doc the app reads (StoredTrustDoc v2 — see
        // parseStoredDoc in src/lib/workspace-trust.ts) plus the usual
        // tutorial-done flag.
        const ctx = await browser.newContext({storageState: {cookies: [], origins: []}});
        const page = await ctx.newPage();
        await page.addInitScript(({root, key}) => {
            try {
                window.localStorage.setItem("praxam.tutorial-done", "1");
                window.localStorage.setItem(
                    key,
                    JSON.stringify({
                        v: 2,
                        entries: {[root]: {trusted: true, decidedAt: Date.now(), root}},
                        dismissals: {},
                    })
                );
            } catch {
                /* storage blocked — the app degrades gracefully */
            }
        }, {root, key: WORKSPACE_TRUST_KEY});

        await page.goto(`${BASE}/ide/?project=default`, {timeout: 60_000});
        await page.getByRole("menuitem", {name: "File"}).waitFor({state: "visible", timeout: 30_000});

        // A — the dialog does NOT auto-open for a trusted workspace.
        // Give the workspace-info fetch + the auto-open effect a wide
        // berth before asserting the absence.
        await page.waitForTimeout(3_000);
        await expect(dialogLocator(page)).toHaveCount(0);

        // B — Run works IMMEDIATELY (no gate round-trip).
        await createProbeFile(page, "seeded");
        await openProbeFile(page, "seeded");
        await runFromToolbar(page);
        await expect(page.getByText("Running script…").first()).toBeVisible({timeout: 30_000});
        await expect(page.locator(OUTPUT_PANEL)).toContainText(MARKER, {timeout: 90_000});

        await deleteProbeFile(page, "seeded");
        await ctx.close();
    });
});
