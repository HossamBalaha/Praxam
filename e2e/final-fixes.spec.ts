/**
 * Praxis — FINAL verification spec. Covers the release's last
 * behavioral fixes end-to-end:
 *
 *   1. Clean launch, EVERY time — a reload with a saved session still
 *      lands on the welcome screen (nothing auto-opens), and the
 *      "Reopen last session" button restores the working set on demand.
 *   2. The Run All confirmation is the app-styled AlertDialog, never
 *      the browser's native window.confirm.
 *   3. The dirty-switch guard: "Discard & switch" truly discards — the
 *      NEXT switch (to a third file) must NOT prompt again, and the
 *      ghost `Unsaved changes in ""` modal can never appear.
 *
 * Run ad hoc:
 *   PRAXIS_E2E_SERVER=prod bunx playwright test e2e/final-fixes.spec.ts
 */
import {test, expect, type Page} from "@playwright/test";

/** The editor tabs are role=button strips (not role=tab); each carries a
 *  per-tab Close button — counting those counts the open tabs. */
async function tabCount(page: Page): Promise<number> {
    return page.locator('[aria-label^="Close "]').count();
}

test("launch is clean every time and Reopen last session restores on demand", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/");
    // First launch: welcome screen, nothing auto-opened — and (
    // "start unloaded") NO project listed: the Explorer waits on its
    // no-project landing state.
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await expect(page.getByTestId("no-project-state")).toBeVisible({timeout: 10_000});
    // Dismiss the first-launch tutorial overlay (its backdrop intercepts clicks).
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 10_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(600);
    }

    // Load the default project from the Explorer's no-project landing
    // state (the manual-load contract: nothing opens by itself).
    await page.getByRole("button", {name: "Open the default project"}).click();

    // Open a real file (Getting Started folder's first .py) so a session
    // exists to save.
    const folderRow = page.locator("[data-vrow]").filter({hasText: "Getting Started"}).first();
    await folderRow.waitFor({state: "visible", timeout: 20_000});
    await folderRow.click();
    await page.waitForTimeout(700);
    const firstFile = page.locator("[data-vrow]").filter({hasText: ".py"}).first();
    await firstFile.click();
    await page.waitForTimeout(1_500);
    // A tab is open now.
    expect(await tabCount(page)).toBeGreaterThan(0);

    // Re-open the app (root URL, NO deep-link params): the launch must
    // be clean (welcome screen, no tabs auto-restored, no project
    // listed) —'s "start with no project loaded" contract. (A
    // plain reload also lands clean: the pagehide handler strips the
    // self-written ?folder=&file= bookmark params; an EXPLICIT deep
    // link — pasted / ?project=default — still loads.)
    await page.goto("/");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    expect(await tabCount(page)).toBe(0);
    await expect(page.getByTestId("no-project-state")).toBeVisible({timeout: 10_000});

    // The welcome card offers the saved session back — one click
    // restores it (loading the project + the tab together).
    const reopen = page.getByRole("button", {name: /Reopen last session \(1 tab\)/});
    await expect(reopen).toBeVisible({timeout: 10_000});
    await reopen.click();
    await page.waitForTimeout(2_000);
    // The tab is back and a file is open again.
    expect(await tabCount(page)).toBeGreaterThan(0);
});

test("Run All confirmation is the app-styled dialog, not window.confirm", async ({page}) => {
    test.setTimeout(120_000);
    // Trip-wire: if ANY native confirm fires, the test fails loudly.
    await page.addInitScript(() => {
        window.confirm = () => {
            (window as unknown as {__nativeConfirmFired: boolean}).__nativeConfirmFired = true;
            return true;
        };
    });
    await page.goto("/?project=default"); // start-unloaded: load the default project explicitly
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 10_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(600);
    }
    // Open a file in the Getting Started folder (runnable .py files).
    const folderRow = page.locator("[data-vrow]").filter({hasText: "Getting Started"}).first();
    await folderRow.click();
    await page.waitForTimeout(700);
    const firstFile = page.locator("[data-vrow]").filter({hasText: ".py"}).first();
    await firstFile.click();
    await page.waitForTimeout(1_200);

    // Trigger Run All from the Run & Go menu.
    await page.getByRole("menuitem", {name: "Run & Go"}).click();
    const runAll = page.getByRole("menuitem", {name: "Run All In Folder"});
    await expect(runAll).toBeEnabled();
    await runAll.click();

    // The APP-STYLED confirmation appears (role=alertdialog with the
    // scoped count + Cancel/Run actions) — Cancel keeps it a no-op.
    const confirm = page.getByRole("alertdialog").filter({hasText: "runnable file"});
    await expect(confirm).toBeVisible({timeout: 10_000});
    await expect(confirm.getByRole("button", {name: "Cancel"})).toBeVisible();
    await confirm.getByRole("button", {name: "Cancel"}).click();
    await expect(confirm).toBeHidden();
    // And no native confirm was ever invoked.
    const nativeFired = await page.evaluate(
        () => (window as unknown as {__nativeConfirmFired?: boolean}).__nativeConfirmFired === true
    );
    expect(nativeFired).toBe(false);
});

test("Discard & switch truly discards — the next switch does not prompt", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/?project=default"); // start-unloaded: load the default project explicitly
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 10_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(600);
    }
    // Open two runnable files from the Getting Started folder.
    const folderRow = page.locator("[data-vrow]").filter({hasText: "Getting Started"}).first();
    await folderRow.click();
    await page.waitForTimeout(700);
    const pyRows = page.locator("[data-vrow]").filter({hasText: ".py"});
    await pyRows.first().click();
    await page.waitForTimeout(1_200);
    // Enter edit mode via the toolbar's Edit button and type a character
    // (the buffer goes dirty).
    const editBtn = page.getByRole("group", {name: "Editor mode"}).getByRole("button", {name: "Edit"});
    await editBtn.waitFor({state: "visible", timeout: 10_000});
    await editBtn.click();
    await page.waitForTimeout(600);
    // Focus the edit textarea (autofocused on entry) and type.
    await page.keyboard.type("x");
    await page.waitForTimeout(600);

    // Switch to the second file: the app-styled guard appears.
    await pyRows.nth(1).click();
    const guard = page.getByRole("alertdialog").filter({hasText: "Unsaved changes"});
    await expect(guard).toBeVisible({timeout: 10_000});
    // The from-name must be a REAL file name (never the ghost "" title).
    await expect(guard.getByText(/Unsaved changes in\s+"?.+\.py/)).toBeVisible();
    // Discard & switch.
    await guard.getByRole("button", {name: "Discard & switch"}).click();
    await expect(guard).toBeHidden({timeout: 5_000});
    await page.waitForTimeout(1_200);

    // Switch to the THIRD file: NO second guard may appear (the old bug:
    // the stale dirty mirror re-prompted for files that were never
    // edited). Give a would-be dialog time to (wrongly) show, then
    // assert it never did and the file switched.
    await pyRows.nth(2).click();
    await page.waitForTimeout(1_200);
    await expect(
        page.getByRole("alertdialog").filter({hasText: "Unsaved changes"})
    ).toHaveCount(0);
});
