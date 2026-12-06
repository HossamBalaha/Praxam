/**
 * Verification spec — the INSERT-AT-CARET contract: a
 * text-generating extension (Say hello is the canonical built-in)
 * must land its text AT THE CURRENT CURSOR POSITION of the active
 * editor, never a blind append at the end of the file (the reported
 * bug). Two cases on the Python editor's edit surface:
 *   1. the caret parked at offset 0 → the text lands at the very
 *      TOP of the buffer;
 *   2. the caret parked mid-buffer → the text lands at that exact
 *      offset, well before the end of the file.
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

/** Open a file through the Explorer's filter box. */
async function openFile(page: Page, fileName: string): Promise<void> {
    const filterBox = page.locator('input[aria-label="Filter folders and scripts"]');
    await filterBox.fill(fileName);
    await page.waitForTimeout(900);
    await page.locator("[data-vrow]").filter({hasText: fileName}).first().click();
    await page.waitForTimeout(1_200);
    await filterBox.fill("");
    await page.waitForTimeout(600);
}

/** Switch the Python editor to EDIT mode (the mode segmented control). */
async function enterEditMode(page: Page): Promise<void> {
    const editButton = page
        .locator("div[role='group'][aria-label='Editor mode'] button[aria-pressed='false']")
        .first();
    if (await editButton.isVisible().catch(() => false)) {
        await editButton.click();
        await page.waitForTimeout(700);
    }
}

/** The editor's MAIN textarea — the longest one on the page (the
 *  active buffer; find bars and dialogs stay tiny). */
async function editorTextareaValue(page: Page): Promise<string> {
    return page.evaluate(() => {
        const areas = Array.from(document.querySelectorAll("textarea"));
        let best = "";
        for (const a of areas) {
            if (a.value.length > best.length) best = a.value;
        }
        return best;
    });
}

/** Park the caret (collapsed) at a byte offset in the main textarea. */
async function parkCaret(page: Page, offset: number): Promise<void> {
    await page.evaluate((at) => {
        const areas = Array.from(document.querySelectorAll("textarea"));
        let best: HTMLTextAreaElement | null = null;
        for (const a of areas) {
            if (!best || a.value.length > best.value.length) best = a;
        }
        if (!best) return;
        best.focus();
        best.setSelectionRange(at, at);
    }, offset);
}

/** Run the built-in "Say hello" command through the Manage tab's card. */
async function runSayHello(page: Page): Promise<void> {
    await page.getByRole("menuitem", {name: "Extensions", exact: true}).first().click();
    await page.getByRole("menuitem", {name: /Manage Extensions/}).first().click();
    await page.waitForTimeout(900);
    const helloCard = page
        .locator("section", {hasText: "Hello Praxam"})
        .filter({hasText: "Say hello"})
        .first();
    await expect(helloCard).toBeVisible({timeout: 15_000});
    await helloCard.getByRole("button", {name: "Run command: Say hello"}).first().click();
    await page.waitForTimeout(1_200);
    // Close the Extensions center so the editor is unobstructed.
    await page.getByRole("dialog").getByRole("button", {name: "Close"}).first().click();
    await page.waitForTimeout(500);
}

test("extension text inserts AT THE CARET, not at the end of the file", async ({page}) => {
    test.setTimeout(240_000);
    await page.goto("/ide/?project=default");
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});
    await skipTutorial(page);

    // Open the canonical file and switch the editor to edit mode.
    await openFile(page, "HelloPraxam.py");
    await enterEditMode(page);
    const original = await editorTextareaValue(page);
    expect(original.length).toBeGreaterThan(50);
    const tail = original.slice(-30);

    // ── CASE 1: the caret at offset 0 → the text lands at the TOP. ──
    await parkCaret(page, 0);
    await runSayHello(page);
    let buffer = await editorTextareaValue(page);
    expect(
        buffer.startsWith("# Hello from hello-praxam"),
        "the insert must land at offset 0 (the parked caret), before the original first line"
    ).toBe(true);
    expect(buffer.endsWith(tail), "the original file tail must still end the buffer").toBe(true);

    // ── CASE 2: the caret mid-buffer → the text lands at that offset,
    // not at the end (the reported end-of-file append bug). ──
    const mid = Math.floor(original.length / 2);
    await parkCaret(page, mid);
    await runSayHello(page);
    buffer = await editorTextareaValue(page);
    const idx = buffer.indexOf("# Hello from hello-praxam", 25);
    expect(idx, "the second insert must exist").toBeGreaterThan(0);
    expect(
        idx < original.length - 10,
        `the second insert must land mid-buffer (index ${idx} < ${original.length - 10}), not at the end`
    ).toBe(true);
});
