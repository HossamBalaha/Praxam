/**
 * Praxis — FINAL-3 verification spec. Covers this round's
 * user-reported issues end-to-end:
 *
 *   1. Issue 9 — DuckDB Workbench OPENS while a Python file is active
 *      (into the picker card; the old build silently did nothing).
 *   2. Issue 10 — Run ▸ Line & Memory Profile gives INSTANT feedback
 *      (the output dialog appears the same click, in the running
 *      state — no multi-second dead UI) and the output has a home.
 *   3. Issue 11/12 — Scheduled Runs is 50% bigger, wraps paths, and
 *      carries the Advanced options (window / run cap / ready
 *      pattern); Run Queue matches the size + wrap treatment.
 *   4. Issue 13 — Step-through tutor and Time-travel debugger offer
 *      "Show in large area" (a 90vw × 90vh centered overlay).
 *
 * Run ad hoc:
 *   PRAXIS_E2E_SERVER=prod bunx playwright test e2e/final-fixes-3.spec.ts
 */
import {test, expect, type Page} from "@playwright/test";

/** Open a top-menu item by traversing the menubar (File/Run/Tools…). */
async function openMenuItem(page: Page, menuName: string, itemName: string): Promise<void> {
    await page.getByRole("menuitem", {name: menuName, exact: true}).first().click();
    await page.getByRole("menuitem", {name: itemName}).first().click();
}

/** Dismiss the first-launch tutorial overlay if it appears. */
async function skipTutorial(page: Page): Promise<void> {
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 8_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(500);
    }
}

test("DuckDB Workbench opens with a Python file active (picker card, no silent no-op)", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/?project=default"); // start-unloaded: load the default project explicitly
    await skipTutorial(page);

    // Open a .py file from the Getting Started folder.
    const folderRow = page.locator("[data-vrow]").filter({hasText: "Getting Started"}).first();
    await folderRow.click();
    await page.waitForTimeout(700);
    const firstPy = page.locator("[data-vrow]").filter({hasText: ".py"}).first();
    await firstPy.click();
    await page.waitForTimeout(1_200);

    // Tools ▸ DuckDB Workbench — used to be a SILENT no-op with .py active.
    await openMenuItem(page, "Tools", "DuckDB Workbench…");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible({timeout: 15_000});

    // The picker card (or a targeted workbench when an analytical file
    // was already active) — never nothing, never the raw API error.
    await expect(dialog.getByText("No analytical file selected")).toBeVisible({timeout: 15_000});
    await expect(dialog.getByText(/Missing 'folder'/)).toHaveCount(0);
});

test("Line & Memory Profile opens its output tab instantly (running state)", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/?project=default"); // start-unloaded: load the default project explicitly
    await skipTutorial(page);

    const folderRow = page.locator("[data-vrow]").filter({hasText: "Getting Started"}).first();
    await folderRow.click();
    await page.waitForTimeout(700);
    const firstPy = page.locator("[data-vrow]").filter({hasText: ".py"}).first();
    await firstPy.click();
    await page.waitForTimeout(1_500);

    await openMenuItem(page, "Run & Go", "Line & Memory Profile…");

    // round 2: the OUTPUT SURFACE is the persistent Profile
    // bottom-panel tab (opened on the same click, exactly like Record
    // & Replay) — the one-shot dialog is gone.
    const panel = page.locator("section[aria-label='Line and memory profile']");
    await expect(panel).toBeVisible({timeout: 3_000});
    // Either still running (skeleton path) or already done — both are
    // valid depending on script speed; assert the running OR the
    // results state rendered.
    await expect(
        panel.getByText(/Profiling |Slowest lines|failed/)
    ).toBeVisible({timeout: 30_000});
});

test("Scheduled Runs: 50% bigger, wrapped paths, advanced options", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/?project=default"); // start-unloaded: load the default project explicitly
    await skipTutorial(page);

    const folderRow = page.locator("[data-vrow]").filter({hasText: "Getting Started"}).first();
    await folderRow.click();
    await page.waitForTimeout(700);
    const firstPy = page.locator("[data-vrow]").filter({hasText: ".py"}).first();
    await firstPy.click();
    await page.waitForTimeout(1_200);

    await openMenuItem(page, "Run & Go", "Scheduled Runs…");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible({timeout: 15_000});

    // Advanced options toggle + fields.
    await dialog.getByRole("button", {name: /Advanced/}).click();
    await expect(dialog.getByLabel("Daily window start")).toBeVisible();
    await expect(dialog.getByLabel("Maximum number of runs")).toBeVisible();
    await expect(dialog.getByLabel("Ready pattern (regex)")).toBeVisible();
    await expect(dialog.getByLabel("Custom interval in minutes")).toBeVisible();

    // Fill the advanced fields and add the schedule.
    await dialog.getByLabel("Daily window start").fill("09:00");
    await dialog.getByLabel("Daily window end").fill("17:00");
    await dialog.getByLabel("Maximum number of runs").fill("5");
    await dialog.getByLabel("Ready pattern (regex)").fill("READY");
    await dialog.getByRole("button", {name: /^Add$/}).click();

    // The row shows the advanced badges + the wrapped path.
    await expect(dialog.getByText(/09:00–17:00/).first()).toBeVisible();
    await expect(dialog.getByText("0/5 runs")).toBeVisible();
    await expect(dialog.getByText(/ready: \/READY\//).first()).toBeVisible();

    // 50% bigger: the dialog's width class is max-w-[48rem] (768px),
    // not the old max-w-lg (512px).
    const width = await dialog.evaluate((el) => el.getBoundingClientRect().width);
    expect(width).toBeGreaterThan(700);

    // The path WRAPS: no horizontal scrollbar inside the list.
    const hasHorizontalScroll = await dialog.evaluate((el) => {
        const scroller = el.querySelector("ul.overflow-auto");
        return scroller ? scroller.scrollWidth > scroller.clientWidth : false;
    });
    expect(hasHorizontalScroll).toBe(false);

    // Clean up the schedule so later sessions stay clean.
    await dialog.getByRole("button", {name: "Delete this schedule"}).first().click();
    await page.keyboard.press("Escape");
});

test("Run Queue matches the size + wrap treatment", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/?project=default"); // start-unloaded: load the default project explicitly
    await skipTutorial(page);

    await openMenuItem(page, "Run & Go", "Run Queue…");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible({timeout: 15_000});
    // The suite is SERIAL over one server — an earlier test's run may
    // still be finishing in the shared registry, so accept the empty
    // state OR live rows (the size + wrap assertions are the point).
    await expect(
        dialog.getByText("Nothing is running right now.").or(dialog.locator("ul li").first())
    ).toBeVisible({timeout: 15_000});
    const width = await dialog.evaluate((el) => el.getBoundingClientRect().width);
    expect(width).toBeGreaterThan(700);
    await page.keyboard.press("Escape");
});

test("Tutor and Time-travel offer 'Show in large area' (90% overlay)", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/?project=default"); // start-unloaded: load the default project explicitly
    await skipTutorial(page);

    const folderRow = page.locator("[data-vrow]").filter({hasText: "Getting Started"}).first();
    await folderRow.click();
    await page.waitForTimeout(700);
    const firstPy = page.locator("[data-vrow]").filter({hasText: ".py"}).first();
    await firstPy.click();
    await page.waitForTimeout(1_200);

    // Run ▸ Run With Tutor View — the bottom panel opens on the tutor tab.
    await openMenuItem(page, "Run & Go", "Run With Tutor View…");
    const expandButton = page.getByRole("button", {name: "Show in large area"}).first();
    await expect(expandButton).toBeVisible({timeout: 15_000});
    await expandButton.click();

    // The promoted overlay: 90vw × 90vh, centered.
    const vp = page.viewportSize() ?? {width: 1280, height: 720};
    const overlay = page.locator("section[aria-label*='Step-through tutor']");
    const box = await overlay.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return {w: r.width, h: r.height, left: r.left, top: r.top};
    });
    expect(box.w).toBeGreaterThan(vp.width * 0.85);
    expect(box.h).toBeGreaterThan(vp.height * 0.85);
    expect(Math.abs(box.left - vp.width * 0.05)).toBeLessThan(12);
    expect(Math.abs(box.top - vp.height * 0.05)).toBeLessThan(12);

    // Escape exits — the section demotes back to the inline bottom
    // panel (it never unmounts; the promotion is positional).
    await page.keyboard.press("Escape");
    await expect
        .poll(async () => await overlay.evaluate((el) => getComputedStyle(el).position))
        .toBe("static");

    // Run ▸ Record & Replay — same affordance on the time-travel debugger.
    await openMenuItem(page, "Run & Go", "Record & Replay…");
    const expandButton2 = page.getByRole("button", {name: "Show in large area"}).first();
    await expect(expandButton2).toBeVisible({timeout: 15_000});
    await expandButton2.click();
    const overlay2 = page.locator("section[aria-label*='Time-travel debugger']");
    await expect(overlay2).toBeVisible();
    const box2 = await overlay2.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return {w: r.width, h: r.height};
    });
    expect(box2.w).toBeGreaterThan(vp.width * 0.85);
    expect(box2.h).toBeGreaterThan(vp.height * 0.85);
    await page.keyboard.press("Escape");
});
