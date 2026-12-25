/**
 * Praxam — UI fixes spec (batch pill + open-file output
 * auto-fill + comment continuation + expanded-by-default viewer + centered
 * Developer Toolbox). Run ad hoc:
 *   APP_E2E_SERVER=prod bunx playwright test e2e/ui-fixes-batch-pill.spec.ts
 */
import {test, expect} from "@playwright/test";
import {seedRunAllSleeper} from "./run-all-sleeper";

test("batch pill tracks a dismissed Run All and reopens its dialog; the open file's output auto-fills", async ({page}) => {
    test.setTimeout(180_000);
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    // Dismiss the first-launch tutorial overlay (its backdrop intercepts clicks).
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(600);
    }

    // ORDER INDEPENDENCE: the batch below must still be RUNNING when the
    // dialog is dismissed to the pill — but the seven shipped scripts
    // finish inside the polling window on a fast CI runner (the first
    // sharded CI run failed exactly there). Seed a guaranteed-slow
    // probe and reload so the tree lists it; see e2e/run-all-sleeper.ts.
    await seedRunAllSleeper(page);
    await page.reload();
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    const tutorialSkip2 = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip2.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
    if (await tutorialSkip2.isVisible()) {
        await tutorialSkip2.click();
        await page.waitForTimeout(600);
    }
    // Expand the Getting Started folder and keep a file open (the open-file
    // auto-fill needs the open file to be one of the batch's files).
    const folderRow = page.locator("[data-vrow]").filter({hasText: "Getting Started"}).first();
    await folderRow.click();
    await page.waitForTimeout(700);
    await page.locator("[data-vrow]").filter({hasText: ".py"}).first().click();
    await page.waitForTimeout(1_500);

    // Trigger Run All from the Run & Go menu.
    await page.getByRole("menuitem", {name: "Run & Go"}).click();
    await page.getByRole("menuitem", {name: "Run All In Folder"}).click();
    // The confirmation is the APP-STYLED AlertDialog (title "Run all N
    // runnable files …" + a "Run all N files" action) — the old
    // window.confirm() stub could never accept it. Click the action.
    const confirmAction = page.getByRole("button", {name: /Run all \d+ files?/}).first();
    await expect(confirmAction).toBeVisible({timeout: 15_000});
    await confirmAction.click();
    const dialog = page.getByRole("dialog").filter({hasText: "Run All In Folder"});
    await expect(dialog).toBeVisible({timeout: 15_000});

    // While the batch dialog is OPEN it is modal (the app behind it is
    // aria-hidden), so the pill is asserted in the REAL user flow: dismiss
    // the dialog first, then the pill must be there ("if Run All In Folder
    // modal is running and I dismissed it, show icon or something that
    // shows that code is running"). CSS locator — bypasses the a11y tree.
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    await expect(dialog).toBeHidden();
    const pill = page.locator('button[title*="Run All batch is running"]');
    await expect(pill).toBeVisible({timeout: 15_000});
    // The pill reads "Run All <done>/<total>" while the batch streams.
    await expect(pill).toContainText(/Run All \d+\/\d+/);

    // Clicking the pill reopens the live batch dialog.
    await pill.click();
    await expect(dialog).toBeVisible({timeout: 5_000});

    // Dismiss again and let the batch finish entirely — the pill unmounts.
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    await expect(dialog).toBeHidden();
    await expect(pill).toHaveCount(0, {timeout: 150_000});

    // open-file auto-fill: the still-open file's run output landed in
    // the Output panel WITHOUT switching files — the panel opened on the
    // Output tab and its header carries the open file's name + run status.
    const panel = page.locator("[data-tutorial=output-panel]");
    await expect(panel).toBeVisible({timeout: 10_000});
    await expect(panel.getByText("Output", {exact: true}).first()).toBeVisible();
    await expect(panel.getByText(/· .*\.py/).first()).toBeVisible({timeout: 10_000});
});

test("Enter inside a full-line comment continues the comment on the new line", async ({page}) => {
    test.setTimeout(60_000);
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(600);
    }
    // Open the Comprehensions.py fixture (line 2 is "# tags: basics, comprehensions").
    const folderRow = page.locator("[data-vrow]").filter({hasText: "Getting Started"}).first();
    await folderRow.click();
    await page.waitForTimeout(700);
    await page.locator("[data-vrow]").filter({hasText: "Comprehensions.py"}).first().click();
    await page.waitForTimeout(1_500);
    // Enter edit mode (exact name — the split buttons also contain "edit").
    await page.getByRole("button", {name: "Edit", exact: true}).click();
    await page.waitForTimeout(800);
    const editor = page.locator("textarea").filter({visible: true}).first();
    await expect(editor).toBeVisible({timeout: 10_000});
    // Caret after "basics" inside the "# tags:" comment line, then Enter.
    await editor.focus();
    const before = await editor.inputValue();
    const lines = before.split("\n");
    const offset = lines[0].length + 1 + lines[1].indexOf("basics") + "basics".length;
    await editor.evaluate((ta, pos) => {
        (ta as HTMLTextAreaElement).setSelectionRange(pos as number, pos as number);
    }, offset);
    await editor.press("Enter");
    await page.waitForTimeout(400);
    // The new line starts with the comment prefix and carries the remainder.
    const after = (await editor.inputValue()).split("\n");
    expect(after[1]).toBe("# tags: basics");
    expect(after[2].startsWith("# ")).toBe(true);
});

test("long files open fully expanded (Show full code ON by default) and the Developer Toolbox opens dead-center", async ({page}) => {
    test.setTimeout(60_000);
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(600);
    }
    // Open a long fixture through the search palette (virtualized tree rows
    // can sit outside the first render window) — the viewer must start
    // EXPANDED (the toggle reads "Show less", not "Show full code").
    await page.getByRole("button", {name: "Search scripts (Ctrl+K)"}).click();
    await page.keyboard.type("ProgressiveStress");
    const option = page.getByRole("option", {name: /ProgressiveStress\.py/}).first();
    await expect(option).toBeVisible({timeout: 10_000});
    await option.click();
    await page.waitForTimeout(2_500);
    await expect(page.getByRole("button", {name: /Show fewer lines|Show less/}).first()).toBeVisible({timeout: 10_000});

    // Developer Toolbox: perfect two-axis centering on first open.
    await page.getByRole("button", {name: "Open the Developer Toolbox"}).click();
    const toolbox = page.locator("[data-toolbox-dialog]");
    await expect(toolbox).toBeVisible({timeout: 10_000});
    // Let the open animation SETTLE before measuring — the zoom-in-95
    // scale runs ~2.5% small mid-flight, which reads as a ~10 px center
    // offset on a ~400 px-tall dialog (the flake this pause removes).
    await page.waitForTimeout(600);
    const box = await toolbox.boundingBox();
    const vp = page.viewportSize();
    expect(box).not.toBeNull();
    expect(vp).not.toBeNull();
    if (box && vp) {
        const offX = Math.round(box.x + box.width / 2 - vp.width / 2);
        const offY = Math.round(box.y + box.height / 2 - vp.height / 2);
        expect(Math.abs(offX)).toBeLessThanOrEqual(2);
        expect(Math.abs(offY)).toBeLessThanOrEqual(2);
    }
});
