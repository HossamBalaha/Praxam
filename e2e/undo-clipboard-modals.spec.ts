/**
 * Praxam — Undo History + Clipboard History modal regression spec.
 *
 * Covers the two new surfaces end to end in a REAL browser:
 *
 *   1. Edit ▸ "Undo History…" opens the undo TIMELINE modal — it must list
 *      the recorded edit groups with a "Restore" action per past state and
 *      mark the live state as CURRENT (the jump-to-any-state feature that
 *      bypasses Ctrl+Z's sequential walk).
 *   2. Ctrl+Shift+V opens the Clipboard History dialog (the Win+V-style
 *      panel) — it must list the just-copied snippet with per-entry copy
 *      and delete actions plus a footer "Clear all".
 *
 * Best-effort screenshots land in /tmp/render for manual inspection; they
 * never gate the spec (the assertions do).
 *
 * Run ad hoc:
 *   bunx playwright test e2e/undo-clipboard-modals.spec.ts
 */
import {expect, test, type Page} from "@playwright/test";

// Best-effort screenshot writer — CI boxes without /tmp/render simply skip.
async function shot(page: Page, name: string): Promise<void> {
    // The screenshot path is optional evidence, never a gate.
    await page.screenshot({path: `/tmp/render/${name}`}).catch(() => null);
}

// Dismiss the first-launch tutorial overlay if it appears.
async function skipTutorial(page: Page): Promise<void> {
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(500);
    }
}

test("Undo History modal lists recorded states with Restore actions", async ({page}) => {
    test.setTimeout(90_000);
    await page.goto("/ide/?project=default");
    await skipTutorial(page);

    // Open the Python sample to build a real edit history.
    const filterBox = page.getByRole("textbox", {name: /Filter folders/}).first();
    await filterBox.fill("HelloPraxam");
    const fileRow = page.locator("[data-vrow]").filter({hasText: "HelloPraxam.py"}).first();
    await fileRow.waitFor({state: "visible", timeout: 15_000});
    await fileRow.click();
    await page.waitForTimeout(1_500);
    await filterBox.fill("");

    // Enter edit mode and type in separated bursts so the undo engine
    // records at least two distinct edit groups (the grouping timeout
    // splits them).
    await page.getByRole("button", {name: "Edit", exact: true}).first().click();
    const editor = page.locator("textarea").filter({visible: true}).first();
    await expect(editor).toBeVisible({timeout: 10_000});
    await editor.focus();
    await editor.pressSequentially("zz1 ", {delay: 60});
    await page.waitForTimeout(400);
    await editor.pressSequentially("zz2 ", {delay: 60});
    await page.waitForTimeout(400);
    await editor.pressSequentially("zz3 ", {delay: 60});
    await page.waitForTimeout(900);

    // Open the modal through the Edit menu (menubar triggers carry
    // role="menuitem", not "button" — unlike the mode tabs).
    await page.getByRole("menuitem", {name: "Edit", exact: true}).first().click();
    await page.getByRole("menuitem", {name: "Undo History…"}).first().click();

    // The modal itself.
    const dialog = page.getByRole("dialog").filter({hasText: "Undo History"}).first();
    await expect(dialog).toBeVisible({timeout: 10_000});

    // The timeline lists at least one PAST state with a Restore action.
    await expect(dialog.getByRole("button", {name: /Restore/i}).first()).toBeVisible({timeout: 10_000});

    // The live buffer is marked as the "now" row (the emerald marker).
    await expect(dialog.getByText("now", {exact: true}).first()).toBeVisible({timeout: 10_000});

    // The footer counts the stacks and points at the engine settings.
    await expect(dialog.getByText(/past state/).first()).toBeVisible();
    await expect(dialog.getByText(/configurable in Settings/i).first()).toBeVisible();
    await shot(page, "undo-history-modal.png");
});

test("Clipboard History floating panel shows the copied snippet, drags, and stays non-modal", async ({page}) => {
    test.setTimeout(90_000);
    await page.goto("/ide/?project=default");
    await skipTutorial(page);

    // Open the Python sample and enter edit mode.
    const filterBox = page.getByRole("textbox", {name: /Filter folders/}).first();
    await filterBox.fill("HelloPraxam");
    const fileRow = page.locator("[data-vrow]").filter({hasText: "HelloPraxam.py"}).first();
    await fileRow.waitFor({state: "visible", timeout: 15_000});
    await fileRow.click();
    await page.waitForTimeout(1_500);
    await filterBox.fill("");
    await page.getByRole("button", {name: "Edit", exact: true}).first().click();
    const editor = page.locator("textarea").filter({visible: true}).first();
    await expect(editor).toBeVisible({timeout: 10_000});
    await editor.focus();

    // Copy a selection so the clipboard history has an entry (the app's
    // copy listener records it into the history store).
    await editor.evaluate((ta) => {
        const el = ta as HTMLTextAreaElement;
        el.setSelectionRange(0, 12);
        document.execCommand("copy");
    });

    // Open the panel with the Win+V-style shortcut (now a TOGGLE).
    await page.keyboard.press("Control+Shift+v");
    // The floating panel is NOT a Radix modal — it is a plain
    // fixed-position role="dialog" div (the ambient-mixer window model)
    // so the editor stays usable underneath.
    const panel = page.locator('[data-tutorial="clipboard-history"]');
    await expect(panel).toBeVisible({timeout: 10_000});
    const panelKind = await panel.evaluate((el) => {
        const cs = getComputedStyle(el);
        return {position: cs.position, zIndex: cs.zIndex};
    });
    expect(panelKind.position).toBe("fixed");
    expect(Number(panelKind.zIndex)).toBeGreaterThan(50);

    // The just-copied text is listed (the selection copy — the first
    // 12 chars of the docstring) with its per-entry actions.
    const rows = panel.locator('[role="option"]');
    await expect(rows.first()).toBeVisible({timeout: 5_000});
    expect(await rows.count()).toBeGreaterThan(0);
    await expect(panel.getByText(/Say hello/i).first()).toBeVisible({timeout: 5_000});
    await expect(panel.getByRole("button", {name: "Copy this entry back to the clipboard"}).first()).toBeVisible({timeout: 5_000});
    await expect(panel.getByRole("button", {name: "Remove this entry"}).first()).toBeVisible({timeout: 5_000});

    // The search filter + the list are visually separated (the margin
    // fix): the search wrapper carries a real bottom margin and the
    // list its own top padding.
    const spacing = await panel.evaluate((el) => {
        const search = el.querySelector('[aria-label="Filter clipboard history entries"]')?.parentElement;
        const list = el.querySelector('[role="listbox"]');
        return {
            searchMarginBottom: search ? getComputedStyle(search).marginBottom : "",
            listPaddingTop: list ? getComputedStyle(list).paddingTop : "",
        };
    });
    expect(parseFloat(spacing.searchMarginBottom)).toBeGreaterThan(0);
    expect(parseFloat(spacing.listPaddingTop)).toBeGreaterThan(0);

    // NON-MODAL: the editor underneath never got aria-hidden — typing
    // still works while the panel is open.
    const modalHidden = await page.evaluate(() => {
        const main = document.querySelector("main") ?? document.body;
        return main.getAttribute("aria-hidden") === "true";
    });
    expect(modalHidden).toBe(false);

    // DRAG the panel by its header grip — the box moves.
    const before = await panel.boundingBox();
    expect(before).not.toBeNull();
    const grip = panel.locator("div.cursor-grab");
    await grip.hover();
    await page.mouse.down();
    await page.mouse.move((before!.x) + 120, (before!.y) + 90, {steps: 6});
    await page.mouse.up();
    await page.waitForTimeout(300);
    const after = await panel.boundingBox();
    expect(after).not.toBeNull();
    expect(Math.abs(after!.x - before!.x)).toBeGreaterThan(40);
    expect(Math.abs(after!.y - before!.y)).toBeGreaterThan(30);

    // ESCAPE closes; the toggle shortcut re-opens at the PERSISTED spot.
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden({timeout: 5_000});
    await page.keyboard.press("Control+Shift+v");
    await expect(panel).toBeVisible({timeout: 5_000});
    const reopened = await panel.boundingBox();
    expect(Math.abs((reopened?.x ?? 0) - (after?.x ?? 0))).toBeLessThan(4);

    // The footer exposes the clear-history action + the settings link.
    await expect(panel.getByRole("button", {name: "Clear all"}).first()).toBeVisible();
    await expect(panel.getByRole("button", {name: /Settings/i}).first()).toBeVisible();
    await shot(page, "clipboard-history-panel.png");
});
