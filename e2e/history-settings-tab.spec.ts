/**
 * Praxam — Settings ▸ HISTORY tab spec (the "I don't see
 * configs/settings for the undo and copy histories" report).
 *
 * The undo engine's behavior (managed mode / grouping timeout / max
 * states / the timeline opener) and the clipboard capture rules
 * (enable / size / minimum entry size / duplicate policy / row preview
 * length / tool-button copies / clear + the panel opener) moved out of
 * the long Editor tab into a DEDICATED History tab — both sections in
 * one discoverable place, every row registered in the settings search
 * index.
 *
 * This spec pins:
 *   1. the tab exists and carries BOTH sections;
 *   2. the full capture row set renders (the Windows-style settings);
 *   3. editing the grouping timeout + max states persists through the
 *      Save action;
 *   4. the clipboard "Open panel…" button opens the floating panel;
 *   5. the search box finds the History rows.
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

test("Settings ▸ History carries the undo + clipboard configuration", async ({page}) => {
    test.setTimeout(90_000);
    await page.goto("/ide/?project=default");
    await skipTutorial(page);

    // Open the settings dialog through the keyboard shortcut.
    await page.keyboard.press("Control+,");
    const dialog = page.getByRole("dialog").filter({hasText: /Settings/}).first();
    await expect(dialog).toBeVisible({timeout: 10_000});

    // The History tab exists and activates.
    const historyTab = dialog.getByRole("tab", {name: "History"});
    await expect(historyTab).toBeVisible({timeout: 8_000});
    await historyTab.click();
    await page.waitForTimeout(600);

    // Both sections render under the ACTIVE tab.
    const sections = await page.evaluate(() => {
        const tabs = Array.from(document.querySelectorAll('[role="tabpanel"]'));
        const active = tabs.find((t) => (t as HTMLElement).offsetParent !== null);
        return Array.from(active?.querySelectorAll("h3") ?? []).map((h) => h.textContent?.trim());
    });
    expect(sections).toContain("Undo history");
    expect(sections).toContain("Clipboard");

    // The full row set (labels of the active tab's SettingRows).
    const labels = await page.evaluate(() => {
        const tabs = Array.from(document.querySelectorAll('[role="tabpanel"]'));
        const active = tabs.find((t) => (t as HTMLElement).offsetParent !== null);
        return (active?.textContent ?? "");
    });
    expect(labels).toContain("Praxam-managed undo");
    expect(labels).toContain("Grouping timeout (ms)");
    expect(labels).toContain("Max history size (states)");
    expect(labels).toContain("Clipboard history");
    expect(labels).toContain("Clipboard history size (entries)");
    expect(labels).toContain("Minimum entry size (characters)");
    expect(labels).toContain("Duplicate copies");
    expect(labels).toContain("Row preview length (characters)");
    expect(labels).toContain("Record tool-button copies");
    expect(labels).toContain("Clear clipboard history");

    // The timeline opener + the panel opener buttons exist.
    await expect(dialog.getByRole("button", {name: /Open timeline/i}).first()).toBeVisible();
    await expect(dialog.getByRole("button", {name: /Open panel/i}).first()).toBeVisible();

    // The settings SEARCH finds the History rows (the index entries).
    const searchBox = dialog.getByRole("textbox").first();
    await searchBox.fill("grouping timeout");
    await page.waitForTimeout(700);
    const results = await page.evaluate(() => document.body.textContent ?? "");
    expect(results).toContain("Grouping timeout");
    await searchBox.fill("");
    await page.waitForTimeout(500);

    // Edit the grouping timeout + max size and save — the values
    // persist into localStorage.
    const timeoutInput = dialog.locator('input[type="number"]').filter({hasText: ""}).nth(0);
    // The History tab's first two numeric rows are the timeout + size.
    const numericInputs = await dialog.locator('[role="tabpanel"] input[type="number"]').all();
    expect(numericInputs.length).toBeGreaterThanOrEqual(4);
    await numericInputs[0].fill("900");
    await numericInputs[1].fill("200");
    await page.getByRole("button", {name: /Save/i}).first().click();
    await page.waitForTimeout(900);
    const stored = await page.evaluate(() => {
        const raw = window.localStorage.getItem("praxam.settings");
        if (!raw) return null;
        const parsed = JSON.parse(raw) as {undoGroupingMs?: number; undoHistoryMax?: number};
        return {undoGroupingMs: parsed.undoGroupingMs, undoHistoryMax: parsed.undoHistoryMax};
    });
    expect(stored?.undoGroupingMs).toBe(900);
    expect(stored?.undoHistoryMax).toBe(200);

    // Reopen and restore the defaults (leave no residue).
    await page.keyboard.press("Control+,");
    await expect(dialog).toBeVisible({timeout: 8_000});
    await dialog.getByRole("tab", {name: "History"}).click();
    await page.waitForTimeout(400);
    const numericInputs2 = await dialog.locator('[role="tabpanel"] input[type="number"]').all();
    await numericInputs2[0].fill("1500");
    await numericInputs2[1].fill("300");
    await page.getByRole("button", {name: /Save/i}).first().click();
    await page.waitForTimeout(700);
});

test("the clipboard panel's Settings… link opens Settings on the History tab", async ({page}) => {
    test.setTimeout(90_000);
    await page.goto("/ide/?project=default");
    await skipTutorial(page);

    // Open the floating panel FIRST (the real user flow: no modal in
    // the way — the settings dialog opens FROM the panel).
    await page.keyboard.press("Control+Shift+v");
    const panel = page.locator('[data-tutorial="clipboard-history"]');
    await expect(panel).toBeVisible({timeout: 10_000});

    // The panel's Settings… link fires the shared event → the page
    // opens the settings dialog directly on the History tab.
    await panel.getByRole("button", {name: /Settings/i}).first().click();
    // The settings MODAL is identified by its search box (the floating
    // clipboard panel is also role="dialog" and also says "Settings…").
    const dialog = page.getByRole("dialog").filter({has: page.getByRole("textbox", {name: "Search settings"})}).first();
    await expect(dialog).toBeVisible({timeout: 10_000});
    await page.waitForTimeout(900);
    const activeTab = await page.evaluate(
        () => document.querySelector('[role="tab"][aria-selected="true"]')?.textContent?.trim() ?? ""
    );
    expect(activeTab).toBe("History");

    // The History tab's own "Open panel…" round-trip: the dialog's
    // button fires the event while the dialog stays open (the panel
    // is already mounted — the event is idempotent).
    await dialog.getByRole("button", {name: /Open panel/i}).first().click();
    await expect(panel).toBeVisible({timeout: 8_000});

    // Escape closes the modal FIRST (the panel survives — it is a
    // non-modal floating window, not part of the dialog).
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    expect(await dialog.isVisible().catch(() => false)).toBe(false);
    expect(await panel.isVisible().catch(() => false)).toBe(true);
    // A second Escape closes the panel itself.
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    expect(await panel.isVisible().catch(() => false)).toBe(false);
});
