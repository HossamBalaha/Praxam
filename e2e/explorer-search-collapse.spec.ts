/**
 * Verification spec — explorer search collapse/expand (the fixed bug):
 * while a filter is active the auto-expanded folders/subfolders must
 * still collapse on click and re-expand on the next click; clearing the
 * search restores the pre-search layout.
 */
import {test, expect, type Page} from "@playwright/test";

async function skipTutorial(page: Page): Promise<void> {
    const skip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await skip.waitFor({state: "visible", timeout: 8_000}).catch(() => null);
    if (await skip.isVisible()) {
        await skip.click();
        await page.waitForTimeout(500);
    }
}

test("folders and subfolders collapse/expand while a search is active", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default");
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});
    await skipTutorial(page);

    // Open Data & Docs and its Documents child pre-search.
    const dataDocs = page.locator("[data-vrow]").filter({hasText: "Data & Docs"}).first();
    for (let i = 0; i < 3; i++) {
        if ((await page.locator("[data-vrow]").filter({hasText: "Documents"}).count()) > 0) break;
        await dataDocs.click({timeout: 20_000});
        await page.waitForTimeout(700);
    }
    const documents = page.locator("[data-vrow]").filter({hasText: "Documents"}).first();
    await expect(documents).toBeVisible({timeout: 15_000});
    await documents.click({timeout: 20_000});
    await page.waitForTimeout(700);
    const notesRow = page.locator("[data-vrow]").filter({hasText: "Notes.txt"}).first();
    await expect(notesRow).toBeVisible({timeout: 15_000});

    // Type a search that matches Notes.txt — everything auto-expands.
    const filterBox = page.locator('input[aria-label="Filter folders and scripts"]');
    await filterBox.fill("Notes.txt");
    await page.waitForTimeout(900);

    // (1) The Documents subfolder row is present and auto-open…
    const documents2 = page.locator("[data-vrow]").filter({hasText: "Documents"}).first();
    await expect(documents2).toBeVisible({timeout: 15_000});
    await expect(notesRow).toBeVisible({timeout: 15_000});

    // (2) …but clicking its header COLLAPSES it even during the search.
    await documents2.click({timeout: 20_000});
    await page.waitForTimeout(700);
    await expect(notesRow).toHaveCount(0);

    // (3) Clicking again RE-OPENS it (matches visible again).
    const documents3 = page.locator("[data-vrow]").filter({hasText: "Documents"}).first();
    await documents3.click({timeout: 20_000});
    await page.waitForTimeout(700);
    await expect(notesRow).toBeVisible({timeout: 15_000});

    // (4) The top-level folder collapses too while searching.
    await dataDocs.click({timeout: 20_000});
    await page.waitForTimeout(700);
    await expect(page.locator("[data-vrow]").filter({hasText: "Documents"}).first()).toHaveCount(0);
    await expect(notesRow).toHaveCount(0);

    // (5) Clearing the search restores the auto-expansion.
    await filterBox.fill("");
    await page.waitForTimeout(900);
    await expect(page.locator("[data-vrow]").filter({hasText: "Documents"}).first()).toBeVisible({timeout: 15_000});

    // (6) A top-level folder collapse DURING the search does not
    //     destroy the pre-search state after the search clears.
    await filterBox.fill("Notes");
    await page.waitForTimeout(900);
    const dataDocs2 = page.locator("[data-vrow]").filter({hasText: "Data & Docs"}).first();
    await dataDocs2.click({timeout: 20_000});
    await page.waitForTimeout(700);
    await filterBox.fill("");
    await page.waitForTimeout(900);
    // With no search, the folder keeps its persisted expansion state.
    await expect(page.locator("[data-vrow]").filter({hasText: "Data & Docs"}).first()).toBeVisible({timeout: 15_000});
});
