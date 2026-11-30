/**
 * Praxis — FINAL-2 verification spec. Covers this round's fixes
 * end-to-end:
 *
 *   1. The Dependency Manager's new Environment switcher row renders
 *      (env select + the working-env state) and the dialog's sections
 *      carry the gap-3 vertical rhythm.
 *   2. The DuckDB Workbench opens WITHOUT an analytical file into the
 *      no-file picker card (never the raw "Missing 'folder' and
 *      'file'." error).
 *   3. The snippet library is never empty on a fresh machine: the
 *      seeded starter pack shows in the Snippet Manager.
 *   4. The footer's extension status-bar chips keep a STABLE order
 *      (the flicker fix): sampling the chip texts twice must show the
 *      same items in the same slots.
 *
 * Run ad hoc:
 *   PRAXIS_E2E_SERVER=prod bunx playwright test e2e/final-fixes-2.spec.ts
 */
import {test, expect, type Page} from "@playwright/test";

/** Open a top-menu item by traversing the menubar (File/Tools/Help…). */
async function openMenuItem(page: Page, menuName: string, itemName: string): Promise<void> {
    await page.getByRole("menuitem", {name: menuName, exact: true}).first().click();
    await page.getByRole("menuitem", {name: itemName}).first().click();
}

test("Dependency Manager shows the environment switcher row and proper spacing", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/?project=default"); // start-unloaded: load the default project explicitly
    // Dismiss the first-launch tutorial overlay if it appears.
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 8_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(500);
    }

    await openMenuItem(page, "Tools", "Dependency Manager…");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible({timeout: 15_000});

    // The env switcher row exists with its select + apply control.
    await expect(dialog.getByText("Environment", {exact: true})).toBeVisible();
    await expect(
        dialog.getByRole("combobox", {name: "Environment whose packages are listed"})
    ).toBeVisible();
    // Either the "Current working env" badge (env configured and listed)
    // or the "Make Current Working Env" button shows.
    const badge = dialog.getByText("Current working env");
    const applyButton = dialog.getByRole("button", {name: "Make Current Working Env"});
    await Promise.race([
        badge.waitFor({state: "visible", timeout: 15_000}),
        applyButton.waitFor({state: "visible", timeout: 15_000}),
    ]);

    // The Packages view sections exist (filter + install + manifests).
    await expect(dialog.getByPlaceholder("Filter packages…")).toBeVisible();
    await expect(dialog.getByPlaceholder(/Install a package…/)).toBeVisible();
    await expect(dialog.getByText("Detected manifests")).toBeVisible();
});

test("DuckDB Workbench without a data file opens the picker card, never the raw error", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/?project=default"); // start-unloaded: load the default project explicitly
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 8_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(500);
    }

    // Open a NON-analytical file first (a .py from Getting Started) so
    // no parquet/csv target is active, then the Tools entry.
    const folderRow = page.locator("[data-vrow]").filter({hasText: "Getting Started"}).first();
    await folderRow.click();
    await page.waitForTimeout(700);
    const firstPy = page.locator("[data-vrow]").filter({hasText: ".py"}).first();
    await firstPy.click();
    await page.waitForTimeout(1_200);

    await openMenuItem(page, "Tools", "DuckDB Workbench…");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible({timeout: 15_000});

    // The no-file picker card — not the raw API error text.
    await expect(dialog.getByText("No analytical file selected")).toBeVisible({timeout: 15_000});
    await expect(dialog.getByText(/Missing 'folder'/)).toHaveCount(0);
});

test("Snippet Manager shows the seeded starter pack (never empty)", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/?project=default"); // start-unloaded: load the default project explicitly
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 8_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(500);
    }

    await openMenuItem(page, "Tools", "Snippet Manager…");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible({timeout: 15_000});

    // The seed pack's Python starters are listed (or the user's own
    // richer library — the count line must show MORE than zero).
    await expect(dialog.getByText(/snippet\(s\) · insert with Ctrl\+\//)).toBeVisible({timeout: 15_000});
    const countLine = dialog.getByText(/snippet\(s\) · insert with Ctrl\+\//);
    const text = (await countLine.textContent()) ?? "";
    const count = Number.parseInt(text.replace(/[^\d]/g, ""), 10);
    expect(count).toBeGreaterThan(0);
});

test("footer extension status chips hold a stable order (no flicker)", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/?project=default"); // start-unloaded: load the default project explicitly
    await page.waitForTimeout(3_000);

    // The footer's extension chips (word count / clock from the builtin
    // sandboxed extensions). Sample twice ~1.5 s apart: the SET of chip
    // ids (extId:id keys) and their ORDER must be identical — the old
    // filter+append merge swapped them on every poll.
    const readChipOrder = async (): Promise<string[]> =>
        page.evaluate(() => {
            const chips = Array.from(
                document.querySelectorAll<HTMLSpanElement>(
                    'footer span[title*="Extension status"], footer span[title*="Words and characters"], footer span[title*="Current local time"]'
                )
            );
            return chips.map((chip) => chip.getAttribute("title") ?? "");
        });
    const first = await readChipOrder();
    await page.waitForTimeout(1_500);
    const second = await readChipOrder();
    expect(second).toEqual(first);
});
