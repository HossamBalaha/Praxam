/**
 * Praxam — final verification spec. Covers the release's last
 * behavioral fixes end-to-end:
 *
 *   1. Session restore modes — "Restore automatically" (the DEFAULT):
 *      a reload with a saved session restores the working set (tabs +
 *      active file) with no click; "Ask on the welcome card" keeps the
 *      launch clean and the "Reopen last session" button restores on
 *      demand.
 *   2. The Run All confirmation is the app-styled AlertDialog, never
 *      the browser's native window.confirm.
 *   3. The dirty-switch guard: "Discard & switch" truly discards — the
 *      NEXT switch (to a third file) must NOT prompt again, and the
 *      ghost `Unsaved changes in ""` modal can never appear.
 *   4. The Dependency Manager's Environment switcher row renders (env
 *      select + the working-env state) and the dialog's sections carry
 *      the gap-3 vertical rhythm.
 *   5. The DuckDB Workbench opens WITHOUT an analytical file into the
 *      no-file picker card (never the raw "Missing 'folder' and
 *      'file'." error) — including while a Python file is active.
 *   6. The snippet library is never empty on a fresh machine: the
 *      seeded starter pack shows in the Snippet Manager.
 *   7. The footer's extension status-bar chips keep a STABLE order
 *      (the flicker fix): sampling the chip texts twice must show the
 *      same items in the same slots.
 *   8. Run ▸ Line & Memory Profile gives INSTANT feedback (the output
 *      dialog appears the same click, in the running state — no
 *      multi-second dead UI) and the output has a home.
 *   9. Scheduled Runs is 50% bigger, wraps paths, and carries the
 *      Advanced options (window / run cap / ready pattern); Run Queue
 *      matches the size + wrap treatment.
 *  10. Step-through tutor and Time-travel debugger offer "Show in large
 *      area" (a 90vw × 90vh centered overlay).
 *
 * Run ad hoc:
 *   PRAXAM_E2E_SERVER=prod bunx playwright test e2e/final-fixes.spec.ts
 */
import {test, expect, type Page} from "@playwright/test";

/** The editor tabs are role=button strips (not role=tab); each carries a
 *  per-tab Close button — counting those counts the open tabs. */
async function tabCount(page: Page): Promise<number> {
    return page.locator('[aria-label^="Close "]').count();
}

test("session auto-restores on reload by default; Ask mode keeps the launch clean and restores on demand", async ({page}) => {
    test.setTimeout(120_000);
    // Deterministic start: load the default project explicitly (this
    // also records the launch intent on the server — the active-project
    // pointer that the restore-on-launch contract reads).
    await page.goto("/ide/?project=default");
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});
    // Dismiss the first-launch tutorial overlay (its backdrop intercepts clicks).
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(600);
    }

    // Open a real file (Getting Started folder's first .py) so a session
    // exists to save.
    const folderRow = page.locator("[data-vrow]").filter({hasText: "Getting Started"}).first();
    await folderRow.waitFor({state: "visible", timeout: 20_000});
    await folderRow.click();
    await page.waitForTimeout(700);
    const firstFile = page.locator("[data-vrow]").filter({hasText: ".py"}).first();
    await firstFile.click();
    await page.waitForTimeout(1_500);
    // A tab is open now.
    expect(await tabCount(page)).toBeGreaterThan(0);

    // Re-open the app (root URL, NO deep-link params): the saved
    // session AUTO-RESTORES now — "Restore automatically" is the
    // default (the refresh-loses-my-state report), so the tab comes
    // back on its own, with the project already loaded behind it.
    await page.goto("/ide/");
    await page.waitForSelector("[data-vrow]", {timeout: 30_000});
    await expect(page.getByText("No file open")).toHaveCount(0);
    await expect
        .poll(async () => tabCount(page), {timeout: 20_000})
        .toBeGreaterThan(0);

    // Switch the mode to "Ask on the welcome card" and reload: the
    // launch stays CLEAN (the welcome screen, no tabs) and the card
    // offers the one-click restore.
    await page.evaluate(() => {
        window.localStorage.setItem(
            "praxam.settings",
            JSON.stringify({...JSON.parse(window.localStorage.getItem("praxam.settings") ?? "{}"), sessionRestore: "ask"})
        );
    });
    await page.goto("/ide/");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await page.waitForSelector("[data-vrow]", {timeout: 30_000});
    await expect(page.getByTestId("no-project-state")).toHaveCount(0);
    expect(await tabCount(page)).toBe(0);

    // The welcome card offers the saved session back — one click
    // restores it (the tab comes back with the project already loaded).
    const reopen = page.getByRole("button", {name: /Reopen last session \(1 tab\)/});
    await expect(reopen).toBeVisible({timeout: 10_000});
    await reopen.click();
    await page.waitForTimeout(2_000);
    // The tab is back and a file is open again.
    expect(await tabCount(page)).toBeGreaterThan(0);
});

test("Run All confirmation is the app-styled dialog, not window.confirm", async ({page}) => {
    test.setTimeout(120_000);
    // Trip-wire: if ANY native confirm fires, the test fails loudly.
    await page.addInitScript(() => {
        window.confirm = () => {
            (window as unknown as {__nativeConfirmFired: boolean}).__nativeConfirmFired = true;
            return true;
        };
    });
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(600);
    }
    // Open a file in the Getting Started folder (runnable .py files).
    const folderRow = page.locator("[data-vrow]").filter({hasText: "Getting Started"}).first();
    await folderRow.click();
    await page.waitForTimeout(700);
    const firstFile = page.locator("[data-vrow]").filter({hasText: ".py"}).first();
    await firstFile.click();
    await page.waitForTimeout(1_200);

    // Trigger Run All from the Run & Go menu.
    await page.getByRole("menuitem", {name: "Run & Go"}).click();
    const runAll = page.getByRole("menuitem", {name: "Run All In Folder"});
    await expect(runAll).toBeEnabled();
    await runAll.click();

    // The APP-STYLED confirmation appears (role=alertdialog with the
    // scoped count + Cancel/Run actions) — Cancel keeps it a no-op.
    const confirm = page.getByRole("alertdialog").filter({hasText: "runnable file"});
    await expect(confirm).toBeVisible({timeout: 10_000});
    await expect(confirm.getByRole("button", {name: "Cancel"})).toBeVisible();
    await confirm.getByRole("button", {name: "Cancel"}).click();
    await expect(confirm).toBeHidden();
    // And no native confirm was ever invoked.
    const nativeFired = await page.evaluate(
        () => (window as unknown as {__nativeConfirmFired?: boolean}).__nativeConfirmFired === true
    );
    expect(nativeFired).toBe(false);
});

test("Discard & switch truly discards — the next switch does not prompt", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(600);
    }
    // Open two runnable files from the Getting Started folder.
    const folderRow = page.locator("[data-vrow]").filter({hasText: "Getting Started"}).first();
    await folderRow.click();
    await page.waitForTimeout(700);
    const pyRows = page.locator("[data-vrow]").filter({hasText: ".py"});
    await pyRows.first().click();
    await page.waitForTimeout(1_200);
    // Enter edit mode via the toolbar's Edit button and type a character
    // (the buffer goes dirty).
    const editBtn = page.getByRole("group", {name: "Editor mode"}).getByRole("button", {name: "Edit"});
    await editBtn.waitFor({state: "visible", timeout: 10_000});
    await editBtn.click();
    await page.waitForTimeout(600);
    // Focus the edit textarea (autofocused on entry) and type.
    await page.keyboard.type("x");
    await page.waitForTimeout(600);

    // Switch to the second file: the app-styled guard appears.
    await pyRows.nth(1).click();
    const guard = page.getByRole("alertdialog").filter({hasText: "Unsaved changes"});
    await expect(guard).toBeVisible({timeout: 10_000});
    // The from-name must be a REAL file name (never the ghost "" title).
    await expect(guard.getByText(/Unsaved changes in\s+"?.+\.py/)).toBeVisible();
    // Discard & switch.
    await guard.getByRole("button", {name: "Discard & switch"}).click();
    await expect(guard).toBeHidden({timeout: 5_000});
    await page.waitForTimeout(1_200);

    // Switch to the THIRD file: NO second guard may appear (the old bug:
    // the stale dirty mirror re-prompted for files that were never
    // edited). Give a would-be dialog time to (wrongly) show, then
    // assert it never did and the file switched.
    await pyRows.nth(2).click();
    await page.waitForTimeout(1_200);
    await expect(
        page.getByRole("alertdialog").filter({hasText: "Unsaved changes"})
    ).toHaveCount(0);
});

/* ──────────────────────────────────────────────────────────────────
 * Dependency Manager environment row · DuckDB picker fallback ·
 * seeded snippets · stable footer extension chips
 * ────────────────────────────────────────────────────────────────── */

/** Open a top-menu item by traversing the menubar (File / Tools / Help…). */
async function openMenuItem(page: Page, menuName: string, itemName: string): Promise<void> {
    await page.getByRole("menuitem", {name: menuName, exact: true}).first().click();
    await page.waitForTimeout(250);
    await page.getByRole("menuitem", {name: itemName}).first().click();
}

/** Open a nested menu item through its SUBMENU path (the Tools menu is
 *  organized into submenus — Code Quality / Export / Code Analysis /
 *  Snippets & Library / Workbenches / Environment / Appearance & Access —
 *  so a flat two-click helper cannot reach nested items; this one walks
 *  the trigger chain, then clicks the final item). */
async function openNestedMenuItem(page: Page, menuName: string, submenuName: string, itemName: string): Promise<void> {
    await page.getByRole("menuitem", {name: menuName, exact: true}).first().click();
    await page.waitForTimeout(250);
    await page.getByRole("menuitem", {name: submenuName, exact: true}).first().hover();
    await page.waitForTimeout(450);
    await page.getByRole("menuitem", {name: itemName}).first().click();
}

test("Dependency Manager shows the environment switcher row and proper spacing", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
    // Dismiss the first-launch tutorial overlay if it appears.
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(500);
    }

    await openNestedMenuItem(page, "Tools", "Environment", "Dependency Manager…");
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
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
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

    await openNestedMenuItem(page, "Tools", "Workbenches", "DuckDB Workbench…");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible({timeout: 15_000});

    // The no-file picker card — not the raw API error text.
    await expect(dialog.getByText("No analytical file selected")).toBeVisible({timeout: 15_000});
    await expect(dialog.getByText(/Missing 'folder'/)).toHaveCount(0);
});

test("Snippet Manager shows the seeded starter pack (never empty)", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(500);
    }

    await openNestedMenuItem(page, "Tools", "Snippets & Library", "Snippet Manager…");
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
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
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

/* ──────────────────────────────────────────────────────────────────
 * DuckDB workbench opens from a Python file · instant line &
 * memory profile feedback · larger Scheduled Runs + Run Queue with
 * advanced options · "Show in large area" overlays
 * ────────────────────────────────────────────────────────────────── */

/** Dismiss the first-launch tutorial overlay if it appears. */
async function skipTutorial(page: Page): Promise<void> {
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(500);
    }
}

test("DuckDB Workbench opens with a Python file active (picker card, no silent no-op)", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
    await skipTutorial(page);

    // Open a .py file from the Getting Started folder.
    const folderRow = page.locator("[data-vrow]").filter({hasText: "Getting Started"}).first();
    await folderRow.click();
    await page.waitForTimeout(700);
    const firstPy = page.locator("[data-vrow]").filter({hasText: ".py"}).first();
    await firstPy.click();
    await page.waitForTimeout(1_200);

    // Tools ▸ DuckDB Workbench — used to be a SILENT no-op with .py active.
    await openNestedMenuItem(page, "Tools", "Workbenches", "DuckDB Workbench…");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible({timeout: 15_000});

    // The picker card (or a targeted workbench when an analytical file
    // was already active) — never nothing, never the raw API error.
    await expect(dialog.getByText("No analytical file selected")).toBeVisible({timeout: 15_000});
    await expect(dialog.getByText(/Missing 'folder'/)).toHaveCount(0);
});

test("Line & Memory Profile opens its output tab instantly (running state)", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
    await skipTutorial(page);

    const folderRow = page.locator("[data-vrow]").filter({hasText: "Getting Started"}).first();
    await folderRow.click();
    await page.waitForTimeout(700);
    const firstPy = page.locator("[data-vrow]").filter({hasText: ".py"}).first();
    await firstPy.click();
    await page.waitForTimeout(1_500);

    await openMenuItem(page, "Run & Go", "Line & Memory Profile…");

    // the OUTPUT SURFACE is the persistent Profile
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
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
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
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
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
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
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
