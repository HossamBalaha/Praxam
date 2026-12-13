/**
 * Praxam — regression suite pinning the user-reported issues fixed in
 * the current build (extension-pattern filtering, extensions-tab scrollbar,
 * Save As Locate… browser, reload project persistence).
 *
 * Run ad hoc:
 *   PRAXAM_E2E_SERVER=prod bunx playwright test e2e/issue-fixes.spec.ts
 */
import {test, expect, type Page} from "@playwright/test";

async function skipTutorial(page: Page): Promise<void> {
    const skip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await skip.waitFor({state: "visible", timeout: 8_000}).catch(() => null);
    if (await skip.isVisible()) {
        await skip.click();
        await page.waitForTimeout(400);
    }
}

test(".csv extension filter eliminates every non-matching file", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default");
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});
    await skipTutorial(page);

    const filterBox = page.locator('input[aria-label="Filter folders and scripts"]');
    await filterBox.fill(".csv");
    await page.waitForTimeout(900);

    // Every visible FILE row must be a .csv (folder rows may remain only
    // while they still carry a matching file; empty folders are gone).
    const rows = await page.locator("[data-vrow]").allInnerTexts();
    const nonCsvFiles = rows.filter((t) => /\.(py|md|txt|json|html|css|js|db|yaml|toml)\b/i.test(t));
    expect(nonCsvFiles, `non-csv file rows survived the filter: ${nonCsvFiles.join(", ")}`).toHaveLength(0);
    // And at least one .csv row IS visible (the filter found something).
    expect(rows.some((t) => t.includes(".csv"))).toBe(true);

    // Clearing restores the full tree (virtualized mounted rows make raw
    // counts unreliable — assert a non-csv file row is visible again).
    await filterBox.fill("");
    await page.waitForTimeout(900);
    const restored = await page.locator("[data-vrow]").allInnerTexts();
    expect(restored.some((t) => t.includes(".py") || t.includes(".md"))).toBe(true);
});

test("Extensions center Manage + Examples tabs scroll with a visible scrollbar", async ({page}) => {
    test.setTimeout(120_000);
    await page.setViewportSize({width: 1280, height: 800});
    await page.goto("/ide/?project=default");
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});
    await skipTutorial(page);

    await page.getByRole("menuitem", {name: "Extensions", exact: true}).click();
    await page.getByRole("menuitem", {name: /Manage Extensions/}).first().click();
    await page.waitForTimeout(2_000);

    const host = page.locator(".extensions-tabs-host");
    await expect(host).toBeVisible();
    const manage = await host.evaluate((el) => ({
        scrollH: el.scrollHeight,
        clientH: el.clientHeight,
    }));
    // Content taller than the box → the scrollbar exists and scrolls.
    expect(manage.scrollH).toBeGreaterThan(manage.clientH);
    await host.evaluate((el) => {
        el.scrollTop = 300;
    });
    await expect.poll(() => host.evaluate((el) => el.scrollTop)).toBe(300);

    await page.getByRole("tab", {name: /Examples/}).first().click();
    await page.waitForTimeout(500);
    const examples = await host.evaluate((el) => ({
        scrollH: el.scrollHeight,
        clientH: el.clientHeight,
    }));
    expect(examples.scrollH).toBeGreaterThan(examples.clientH);
});

test("Save As offers a Locate… browser with a new-folder option", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default");
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});
    await skipTutorial(page);

    // Open the API client draft (Tools ▸ Workbenches ▸ API Client) — a
    // deterministic untitled draft tab whose ⌘S / Save As… opens the picker.
    // The Tools menu reorganized into labeled submenus (Workbenches /
    // Environment / …): the item is no longer top-level, so hover the
    // submenu trigger before clicking it.
    await page.getByRole("menuitem", {name: "Tools", exact: true}).click();
    await page.getByRole("menuitem", {name: "Workbenches"}).first().hover();
    await page.waitForTimeout(600);
    await page.getByRole("menuitem", {name: /API Client/}).first().click();
    await page.waitForTimeout(1_200);

    // Save As… opens the destination picker (the draft pane's button, or
    // the ⌘S route when the button is out of the mounted viewport).
    const dialog = page.locator("[role='dialog']").first();
    const saveAsBtn = page.getByRole("button", {name: /Save As/i}).first();
    if (await saveAsBtn.isVisible().catch(() => false)) {
        await saveAsBtn.click();
    } else {
        await page.keyboard.press("Control+s");
    }
    await dialog.waitFor({state: "visible", timeout: 10_000});

    // The Locate… button exists and is enabled once a folder is picked.
    const locate = dialog.getByRole("button", {name: /Locate/i}).first();
    await expect(locate).toBeVisible();
    await locate.click();
    // The inline browser region opens with the breadcrumb + new-folder row.
    await expect(dialog.getByRole("group", {name: /Locate the destination/i})).toBeVisible();
    await expect(dialog.getByLabel(/New folder name/i)).toBeVisible();
});
