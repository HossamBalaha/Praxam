/**
 * Praxam — settings search JUMP spec (the "configs/settings appearing
 * in the search but not showing exactly" report).
 *
 * A search result only helps when CLICKING it lands somewhere: the
 * dialog must switch to the right tab, scroll to the exact row and
 * ring it for ~2 s. This spec pins that contract for the three classes
 * of rows:
 *   1. a Settings-draft row that lives in a DIFFERENT tab than an
 *      out-of-date index entry claimed (Examples open mode — the row
 *      renders under Advanced, the entry used to say Editor);
 *   2. rows owned by the self-contained tab components (Collaboration,
 *      Focus) whose local row primitives historically carried no id
 *      and no highlight — search never covered them at all;
 *   3. an alias entry whose row lives inside another row's controls
 *      (Chime volume → the "Play a chime…" row).
 */
import {expect, test, type Page} from "@playwright/test";

// Dismiss the first-launch tutorial overlay if it appears.
async function skipTutorial(page: Page): Promise<void> {
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(500);
    }
}

/** Open Settings, search `query`, click the first matching result, and
 *  return what the jump produced: the ACTIVE tab + the target row's
 *  presence/visibility/highlight state. */
async function jumpFromSearch(page: Page, query: string, rowId: string): Promise<{
    activeTab: string | undefined;
    rowExists: boolean;
    rowVisible: boolean;
    rowHighlighted: boolean;
}> {
    await page.keyboard.press("Control+,");
    const dialog = page.getByRole("dialog").filter({hasText: /Settings/}).first();
    await expect(dialog).toBeVisible({timeout: 10_000});

    // Type the query into the dialog's search box.
    const searchBox = dialog.getByLabel("Search settings");
    await searchBox.fill(query);
    await page.waitForTimeout(700);

    // The results list shows the entry; click the first matching row
    // (matched on the full query so the right entry wins).
    const firstResult = dialog.getByRole("button").filter({hasText: query}).first();
    await firstResult.click();
    await page.waitForTimeout(1_100);

    // Inspect the DOM: the selected tab + the target row's anchor.
    return await page.evaluate((target: string) => {
        const selectedTrigger = document.querySelector('[role="tab"][aria-selected="true"]');
        const row = document.getElementById(target);
        const style = row ? getComputedStyle(row) : null;
        return {
            activeTab: selectedTrigger?.textContent?.trim(),
            rowExists: !!row,
            rowVisible: !!row && row.getBoundingClientRect().height > 0,
            // The 2 s highlight = an emerald ring (box-shadow) + tint.
            rowHighlighted: !!style && style.boxShadow !== "none",
        };
    }, rowId);
}

test("Settings search jump opens the exact row (advanced-tab row)", async ({page}) => {
    test.setTimeout(90_000);
    await page.goto("/ide/?project=default");
    await skipTutorial(page);

    // The "Examples open mode" entry pointed at the EDITOR tab while the
    // row renders under ADVANCED — the jump used to land on a tab that
    // never shows the row. Now the entry + row agree on Advanced.
    const jump = await jumpFromSearch(page, "Examples open mode", "setting-row-exampleOpenMode");
    expect(jump.activeTab).toBe("Advanced");
    expect(jump.rowExists).toBe(true);
    expect(jump.rowVisible).toBe(true);
    expect(jump.rowHighlighted).toBe(true);

    // Close the dialog between jumps.
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
});

test("Settings search covers the Collaboration tab and highlights the row", async ({page}) => {
    test.setTimeout(90_000);
    await page.goto("/ide/?project=default");
    await skipTutorial(page);

    // The Collaboration tab's rows were never in the search index and
    // its local row primitive carried no anchor — search + jump both
    // failed. Now searching for the remote-cursors switch lands on it
    // (the row's label reads "Show guest input cursors (watch their
    // hands)" since the ghost-cursor rename; the spec follows it).
    const jump = await jumpFromSearch(page, "Show guest input cursors", "setting-row-showGuestCursors");
    expect(jump.activeTab).toBe("Collaboration");
    expect(jump.rowExists).toBe(true);
    expect(jump.rowVisible).toBe(true);
    expect(jump.rowHighlighted).toBe(true);

    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
});

test("Settings search covers the Focus tab and highlights the row", async ({page}) => {
    test.setTimeout(90_000);
    await page.goto("/ide/?project=default");
    await skipTutorial(page);

    const jump = await jumpFromSearch(page, "Zen mode", "setting-row-zenMode");
    expect(jump.activeTab).toBe("Focus");
    expect(jump.rowExists).toBe(true);
    expect(jump.rowVisible).toBe(true);
    expect(jump.rowHighlighted).toBe(true);

    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
});

test("Settings search jump opens an alias entry on its real row", async ({page}) => {
    test.setTimeout(90_000);
    await page.goto("/ide/?project=default");
    await skipTutorial(page);

    // "Chime volume" is a slider INSIDE the "Play a chime…" row — the
    // entry's rowId lands the jump on that row.
    const jump = await jumpFromSearch(page, "Chime volume", "setting-row-runNotifySound");
    expect(jump.activeTab).toBe("Python");
    expect(jump.rowExists).toBe(true);
    expect(jump.rowVisible).toBe(true);
    expect(jump.rowHighlighted).toBe(true);

    await page.keyboard.press("Escape");
});
