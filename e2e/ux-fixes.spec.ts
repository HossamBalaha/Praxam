/**
 * Praxam — manual verification spec (footer Run-All chip +
 * per-file output auto-fill + comment continuation + modal centering).
 * Run ad hoc:
 *   APP_E2E_SERVER=prod bunx playwright test e2e/ux-fixes.spec.ts
 *
 * Covers four interactive fixes:
 *  1. the status-bar Run All chip (visible while a dismissed batch keeps
 *     running; clicking it reopens the live dialog);
 *  2. the open file's output auto-filling when its batch result lands;
 *  3. Enter inside a line comment continuing the comment at the same
 *     indentation (commentContinuationPrefix);
 *  4. the Developer Toolbox (and every floating dialog) opening centered —
 *     horizontally AND vertically — even after a drag + close + reopen.
 */
import {test, expect, type Page} from "@playwright/test";
import {seedRunAllSleeper} from "./run-all-sleeper";

/** Dismiss the first-launch tutorial overlay when it appears.
 * The overlay can mount LATE in dev mode (the boot splash + first compile
 * delay it past the fixed wait) and React StrictMode's dev double-mount
 * can swallow a click that lands in the remount window — so POLL: click
 * while the dialog is visible, up to five rounds, and only proceed once
 * it is actually gone. */
async function skipTutorial(page: Page) {
    const skip = page.getByRole("button", {name: "Skip tutorial"}).first();
    // The tutorial reliably mounts on a fresh context, but LATE in dev
    // (behind the boot splash + the first compile) — wait the full 15 s
    // for it to surface before polling, or the loop below can finish
    // before the dialog ever appears and the final assertion races it.
    await skip.waitFor({state: "visible", timeout: 15_000}).catch(() => null);
    const tutorialDialog = page.locator('div[role="dialog"][aria-label="Tutorial"]');
    for (let round = 0; round < 5; round++) {
        if (!(await tutorialDialog.isVisible().catch(() => false))) break;
        await skip.click({timeout: 3_000}).catch(() => null);
        await page.waitForTimeout(800);
    }
    await expect(tutorialDialog).toBeHidden({timeout: 15_000});
}

test("Run All chip in the status bar tracks and reopens the dismissed batch", async ({page}) => {
    test.setTimeout(180_000);
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    // ORDER INDEPENDENCE: the chip assertions below need the batch still
    // RUNNING at the dismiss — the seven shipped scripts alone finish
    // inside the polling window on a fast CI runner (the first sharded
    // CI run failed exactly there). Seed a guaranteed-slow probe and
    // reload so the tree lists it; see e2e/run-all-sleeper.ts.
    await seedRunAllSleeper(page);
    await page.reload();
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    // Open the Getting Started folder and one file (the open file's output
    // must auto-fill from the batch below).
    await page.locator("[data-vrow]").filter({hasText: "Getting Started"}).first().click();
    await page.waitForTimeout(700);
    await page.locator("[data-vrow]").filter({hasText: "HelloPraxam.py"}).first().click();
    await page.waitForTimeout(1_500);

    // Start a batch through the Run & Go menu.
    await page.getByRole("menuitem", {name: "Run & Go"}).click();
    await page.getByRole("menuitem", {name: "Run All In Folder"}).click();
    const confirm = page.getByRole("alertdialog").filter({hasText: "runnable file"});
    await expect(confirm).toBeVisible({timeout: 10_000});
    await confirm.getByRole("button", {name: /Run all \d+ files?/}).click();
    const dialog = page.getByRole("dialog").filter({hasText: "Run All In Folder"});
    await expect(dialog).toBeVisible({timeout: 15_000});

    // Dismiss the dialog mid-batch — the batch keeps running and the
    // status-bar chip becomes the always-visible indicator.
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    await expect(dialog).toBeHidden();
    const chip = page.locator("footer button").filter({hasText: /Run All \d+(\/\d+)?/});
    await expect(chip).toBeVisible({timeout: 20_000});
    await expect(chip).toHaveAttribute("aria-label", /Run All in progress: \d+ of/);

    // Clicking the chip reopens the live batch dialog.
    await chip.click();
    await expect(dialog).toBeVisible({timeout: 10_000});

    // Wait for the batch to finish (the chip disappears with the batch).
    await expect(chip).toBeHidden({timeout: 150_000});

    // Close the reopened batch dialog FIRST — its modal overlay covers
    // the collapsed-bottom-panel rail, so the "Show bottom panel" click
    // below could never receive events while it stays open (the click
    // used to retry until the whole test timed out).
    await dialog.getByRole("button", {name: "Close"}).click();
    await page.waitForTimeout(400);
    await expect(dialog).toBeHidden();

    // The OPEN file's output auto-filled from its batch result — the panel
    // header shows the file and OK state without switching files.
    await page.waitForTimeout(1_000);
    const output = page.locator("[data-tutorial=output-panel]");
    if (!(await output.isVisible().catch(() => false))) {
        // The collapsed rail's expand button: the ACCESSIBLE name is the
        // aria-label "Show bottom panel" (the "Show the Output …" text is
        // only the title tooltip — role+name never matched it, so this
        // click used to reject after 30 s and the panel stayed closed).
        await page.getByRole("button", {name: /Show bottom panel/i}).click().catch(() => null);
        await page.waitForTimeout(800);
    }
    await expect(page.locator("[data-tutorial=output-panel]")).toContainText(/HelloPraxam\.py/, {timeout: 20_000});
});

test("Enter inside a comment continues the comment at the same indentation", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    // Open a Python file and switch the viewer to edit mode.
    await page.locator("[data-vrow]").filter({hasText: "Getting Started"}).first().click();
    await page.waitForTimeout(700);
    await page.locator("[data-vrow]").filter({hasText: "HelloPraxam.py"}).first().click();
    await page.waitForTimeout(1_500);
    // The toolbar's View|Edit toggle: the accessible NAME is the visible
    // "Edit" label (the title is only a tooltip) — match by title so the
    // locator survives label wording.
    const edit = page.getByTitle("Switch to edit mode (inline textarea editor with the same theme)");
    await edit.waitFor({state: "visible", timeout: 20_000}).catch(() => null);
    if (await edit.isVisible()) {
        await edit.click();
        await page.waitForTimeout(800);
    }
    const textarea = page.locator("textarea").first();
    await expect(textarea).toBeVisible({timeout: 20_000});

    // Type a fresh comment line at the very top, then press Enter with the
    // caret in the middle of the comment text — the new line must start
    // with the same comment token at the same indentation.
    await textarea.click();
    await page.keyboard.press("Control+Home");
    const comment = "# Define the function to compute descriptive summary statistics.";
    await textarea.type(comment, {delay: 5});
    // Caret to just after "compute" (mid-comment).
    const after = "# Define the function to compute".length;
    await textarea.evaluate((el: HTMLTextAreaElement, pos: number) => {
        el.setSelectionRange(pos, pos);
    }, after);
    await page.keyboard.press("Enter");
    await page.waitForTimeout(400);
    const lines = await textarea.evaluate((el: HTMLTextAreaElement) => el.value.split("\n"));
    expect(lines[0]).toBe("# Define the function to compute");
    expect(lines[1].startsWith("# ")).toBe(true);
    expect(lines[1]).toContain("descriptive summary statistics.");

    // Enter on an EMPTY comment line exits the run (plain line, no
    // token). Build the state DETERMINISTICALLY: set line 1 to exactly
    // "# " with the caret after it (the old execCommand-insert raced
    // focus and landed mid-line, so the run carried the prefix).
    await textarea.focus();
    await textarea.evaluate((el: HTMLTextAreaElement) => {
        const lines = el.value.split("\n");
        lines[1] = "# ";
        el.value = lines.join("\n");
        const pos = lines[0].length + 1 + 2; // after line 0's \n + the "# "
        el.setSelectionRange(pos, pos);
        el.dispatchEvent(new Event("input", {bubbles: true}));
    });
    await page.keyboard.press("Enter");
    await page.waitForTimeout(400);
    const lines2 = await textarea.evaluate((el: HTMLTextAreaElement) => el.value.split("\n"));
    // The new line is plain — no comment prefix was carried over.
    expect(lines2[2].startsWith("#")).toBe(false);
});

test("Developer Toolbox opens centered and re-centers after a drag + reopen", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    const openToolbox = async () => {
        await page.getByRole("menuitem", {name: "Tools"}).click();
        // The Tools menu reorganized into labeled submenus — the toolbox
        // lives under Environment ▸ Developer Toolbox…; hover the trigger
        // so Radix opens the submenu before clicking the item.
        await page.getByRole("menuitem", {name: "Environment"}).first().hover();
        await page.waitForTimeout(600);
        await page.getByRole("menuitem", {name: /Developer Toolbox/}).click();
    };

    // First open: centered horizontally AND vertically (±16px tolerance for
    // the fit-height estimate). The toolbox's fit-content height settles
    // asynchronously (tab content renders in), and the window re-centers
    // on every content resize — so poll until the box STOPS moving before
    // measuring.
    await openToolbox();
    const toolbox = page.locator("[data-toolbox-dialog=true]");
    await expect(toolbox).toBeVisible({timeout: 20_000});
    const boxOf = async () => {
        const box = await toolbox.boundingBox();
        expect(box).not.toBeNull();
        return {x: box!.x, y: box!.y, w: box!.width, h: box!.height};
    };
    const settledBox = async () => {
        let prev = await boxOf();
        for (let i = 0; i < 20; i++) {
            await page.waitForTimeout(250);
            const next = await boxOf();
            if (Math.abs(next.y - prev.y) < 1 && Math.abs(next.h - prev.h) < 1) return next;
            prev = next;
        }
        return prev;
    };
    const viewport = page.viewportSize()!;
    const first = await settledBox();
    expect(Math.abs(viewport.width / 2 - (first.x + first.w / 2))).toBeLessThanOrEqual(16);
    expect(Math.abs(viewport.height / 2 - (first.y + first.h / 2))).toBeLessThanOrEqual(16);

    // Drag it away by the top handle, close, reopen: centered AGAIN.
    const handle = toolbox.locator('[aria-label="Drag to move the window"]');
    const hBox = await handle.boundingBox();
    if (hBox) {
        await page.mouse.move(hBox.x + hBox.width / 2, hBox.y + 8);
        await page.mouse.down();
        await page.mouse.move(hBox.x + hBox.width / 2 - 260, hBox.y + 140, {steps: 6});
        await page.mouse.up();
        await page.waitForTimeout(400);
    }
    await page.keyboard.press("Escape");
    await page.waitForTimeout(1_200);
    await expect(toolbox).toBeHidden();
    await openToolbox();
    await expect(toolbox).toBeVisible({timeout: 20_000});
    await page.waitForTimeout(400);
    const reopened = await boxOf();
    expect(Math.abs(viewport.width / 2 - (reopened.x + reopened.w / 2))).toBeLessThanOrEqual(16);
    expect(Math.abs(viewport.height / 2 - (reopened.y + reopened.h / 2))).toBeLessThanOrEqual(24);
});
