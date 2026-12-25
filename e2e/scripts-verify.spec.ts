/**
 * Praxam — manual verification spec (Run All live progress +
 * reopen-dismissed-dialog + clean first open). Run ad hoc:
 *   APP_E2E_SERVER=prod bunx playwright test e2e/scripts-verify.spec.ts
 *
 * final: the Run All confirmation is now the APP-STYLED
 * AlertDialog (role=alertdialog, "Run all N files" action) — the old
 * window.confirm() auto-accept stub is gone; the spec clicks the real
 * dialog instead.
 */
import {test, expect, type Page} from "@playwright/test";
import {seedRunAllSleeper} from "./run-all-sleeper";

/** Accept the app-styled Run All confirmation when it is showing (the
 *  re-entry path reopens the batch dialog directly instead). */
async function acceptRunAllConfirm(page: Page) {
    const confirm = page.getByRole("alertdialog").filter({hasText: "runnable file"});
    if (await confirm.isVisible({timeout: 3_000}).catch(() => false)) {
        await confirm.getByRole("button", {name: /Run all \d+ files?/}).click();
    }
}

test("Run All In Folder shows live progress and reopens when re-triggered", async ({page}) => {
    test.setTimeout(180_000);
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
    // Clean first open: welcome screen, nothing auto-opened.
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    // No editor tabs auto-opened, no file pre-selected.
    expect(await page.locator("[role=tab]").count()).toBe(0);
    // Dismiss the first-launch tutorial overlay (its backdrop intercepts clicks).
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(600);
    }

    // ORDER INDEPENDENCE: seed a guaranteed-slow probe into Getting
    // Started so the batch provably outlives the mid-batch assertions
    // below (progressbar, dismiss-mid-batch, re-open while running).
    // Without it the batch is only the seven quick shipped scripts —
    // it finished INSIDE the assertion polling window on the first
    // sharded CI run and the progressbar was never seen. The reload
    // makes the tree (and the runnable count read from it) list the
    // probe. See e2e/run-all-sleeper.ts for the full rationale.
    await seedRunAllSleeper(page);
    await page.reload();
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    const tutorialSkip2 = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip2.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
    if (await tutorialSkip2.isVisible()) {
        await tutorialSkip2.click();
        await page.waitForTimeout(600);
    }

    // Expand the Getting Started folder and open a file. The .py count
    // is READ from the tree — the folder grew past the hard-coded 7 the
    // spec was written against (14 today), so the batch summary read
    // "14 done · 14 passed" and the exact-text "7 passed" assertion
    // could never appear (a 120 s timeout on the runner).
    const folderRow = page.locator("[data-vrow]").filter({hasText: "Getting Started"}).first();
    await folderRow.click();
    await page.waitForTimeout(700);
    const pyRows = page.locator("[data-vrow]").filter({hasText: ".py"});
    await expect(pyRows.first()).toBeVisible({timeout: 10_000});
    const runnableCount = await pyRows.count();
    expect(runnableCount).toBeGreaterThan(0);
    await pyRows.first().click();
    await page.waitForTimeout(1_500);

    // Open Run & Go menu via the menubar and click Run All In Folder.
    await page.getByRole("menuitem", {name: "Run & Go"}).click();
    const runAll = page.getByRole("menuitem", {name: "Run All In Folder"});
    await expect(runAll).toBeEnabled();
    await runAll.click();

    // final: the confirmation is the APP-STYLED alertdialog (NOT
    // the browser's native confirm) — accept it.
    const confirm = page.getByRole("alertdialog").filter({hasText: "runnable file"});
    await expect(confirm).toBeVisible({timeout: 10_000});
    await confirm.getByRole("button", {name: /Run all \d+ files?/}).click();

    // The batch dialog opens with the live progress bar (SSE-driven).
    const dialog = page.getByRole("dialog").filter({hasText: "Run All In Folder"});
    await expect(dialog).toBeVisible({timeout: 15_000});
    const progressbar = dialog.getByRole("progressbar");
    await expect(progressbar).toBeVisible({timeout: 15_000});
    // And the per-file log fills in one by one (rows land while running).
    await expect(dialog.locator("ul li").first()).toBeVisible({timeout: 30_000});

    // Dismiss the dialog mid-batch, then re-trigger Run All: the modal must
    // come back (reopened for the still-running batch, or a fresh batch when
    // the previous one already finished — either way never a dead end).
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    await expect(dialog).toBeHidden();
    await page.getByRole("menuitem", {name: "Run & Go"}).click();
    const runAll2 = page.getByRole("menuitem", {name: "Run All In Folder"});
    // While the previous batch is still streaming the item is disabled —
    // wait for it to re-enable, then click: the dialog must come back.
    await expect(runAll2).toBeEnabled({timeout: 90_000});
    await runAll2.click();
    // A still-running batch reopens directly; a finished one asks again
    // through the app-styled confirm — accept whichever appears.
    await acceptRunAllConfirm(page);
    await expect(dialog).toBeVisible({timeout: 15_000});

    // Wait for the batch to finish: the progress area makes way for the
    // results summary (the bar only renders while running), so the
    // completion state is the "N passed" badge + one row per file.
    // exact: true — the summary line reads "7 done · 7 passed", so the
    // loose getByText("7 passed") matched BOTH spans (a strict-mode
    // violation even though the batch itself succeeded).
    await expect(dialog.getByText(`${runnableCount} passed`, {exact: true})).toBeVisible({timeout: 120_000});
    expect(await dialog.locator("ul li").count()).toBe(runnableCount);
});
