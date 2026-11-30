/**
 * Praxis — ROUND-2 run-modes verification spec. Covers this
 * round's user-reported issues end-to-end:
 *
 *   1. Issue 9 — the edit-mode backdrop KEEPS ITS COLORS while typing
 *      (no whole-file flash to monochrome): after a keystroke the
 *      backdrop still renders Prism token spans.
 *   2. Issue 10 — Run ▸ Line & Memory Profile opens the PROFILE TAB
 *      (like Record & Replay opens the replay tab) with instant
 *      running feedback, and a second click ACCUMULATES a second run.
 *   3. Issue 12 — the tutor and the time-travel debugger carry the
 *      zoom ladder (out / % / reset / in, 75%–150%) and the Export
 *      menu (Markdown / CSV / JSON).
 *   4. Issue 11 — Scheduled Runs round 2: the Days chip row, the
 *      Export/Import toolbar and Pause-all / Resume-all.
 *   5. Issue 13 — a LONG file name renders in full in the tutor and
 *      debugger headers (no truncation).
 *
 * Run ad hoc:
 *   PRAXIS_E2E_SERVER=prod bunx playwright test e2e/run-modes-2.spec.ts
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

/** Open the first .py file of the Getting Started folder. */
async function openFirstPythonFile(page: Page): Promise<void> {
    const folderRow = page.locator("[data-vrow]").filter({hasText: "Getting Started"}).first();
    await folderRow.click();
    await page.waitForTimeout(700);
    const firstPy = page.locator("[data-vrow]").filter({hasText: ".py"}).first();
    await firstPy.click();
    await page.waitForTimeout(1_500);
}

test("Edit backdrop keeps its colors while typing (no black flash)", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/?project=default"); // start-unloaded: load the default project explicitly
    await skipTutorial(page);
    await openFirstPythonFile(page);

    // Enter edit mode (the Edit button on the code viewer toolbar).
    const editButton = page.getByRole("button", {name: /^Edit$/}).first();
    await expect(editButton).toBeVisible({timeout: 15_000});
    await editButton.click();
    const textarea = page.locator("textarea").first();
    await expect(textarea).toBeVisible({timeout: 15_000});
    await page.waitForTimeout(1_000);

    // Seed: after the initial (settled) render the backdrop carries
    // Prism token spans — colored lines exist.
    const backdropSelector = "div[aria-hidden=true] pre";
    const tokenCount = await page.locator(`${backdropSelector} span.token`).count();
    expect(tokenCount).toBeGreaterThan(0);

    // Type a character in the MIDDLE of the file (line 2), then check
    // IMMEDIATELY (within the old hot window) that colored token spans
    // still render — the old build swapped the whole backdrop for a
    // plain monochrome <pre> here.
    await textarea.focus();
    await page.keyboard.press("Control+Home");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("End");
    await page.keyboard.type("x");
    // No settle wait: this is exactly the hot window the flash lived in.
    const tokensWhileTyping = await page.locator(`${backdropSelector} span.token`).count();
    expect(tokensWhileTyping).toBeGreaterThan(0);

    // And the plain full-file swap never happens: the backdrop pre is
    // never reduced to a bare text node — the code <code> child stays.
    await expect(page.locator(`${backdropSelector} code`)).toHaveCount(1);
});

test("Line & Memory Profile opens the Profile tab and accumulates runs", async ({page}) => {
    test.setTimeout(150_000);
    await page.goto("/?project=default"); // start-unloaded: load the default project explicitly
    await skipTutorial(page);
    await openFirstPythonFile(page);

    // Run ▸ Line & Memory Profile — opens the PROFILE TAB (round 2),
    // exactly like Record & Replay opens the replay tab.
    await openMenuItem(page, "Run & Go", "Line & Memory Profile…");
    const panel = page.locator("section[aria-label='Line and memory profile']");
    await expect(panel).toBeVisible({timeout: 5_000});

    // Instant feedback: the running state (or, on a fast machine, the
    // already-landed result) — never a dead UI.
    await expect(
        panel.getByText(/Profiling |Slowest lines|failed/)
    ).toBeVisible({timeout: 30_000});

    // The result lands: the summary chips + the slowest-lines table
    // (or a clean failure card — both are real outcomes).
    await expect(
        panel.getByText(/Slowest lines|No per-line timings|The profile failed/)
    ).toBeVisible({timeout: 30_000});

    // A second click ACCUMULATES: two runs in the history sidebar.
    await openMenuItem(page, "Run & Go", "Line & Memory Profile…");
    await expect(panel.locator("[role=listitem]")).toHaveCount(2, {timeout: 30_000});

    // The mode selector + export surface exist on the tab.
    await expect(panel.getByRole("button", {name: "Run profile"})).toBeVisible();
    await expect(panel.getByRole("button", {name: "Export the selected profile run"})).toBeVisible();
});

test("Tutor carries the zoom ladder + export menu", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/?project=default"); // start-unloaded: load the default project explicitly
    await skipTutorial(page);
    await openFirstPythonFile(page);

    await openMenuItem(page, "Run & Go", "Run With Tutor View…");
    const section = page.locator("section[aria-label*='Step-through tutor']");
    await expect(section).toBeVisible({timeout: 15_000});

    // The zoom ladder: out / percentage / reset / in.
    await expect(section.getByRole("button", {name: "Zoom the tutor out"})).toBeVisible();
    await expect(section.getByRole("button", {name: "Zoom the tutor in"})).toBeVisible();
    await expect(section.getByRole("button", {name: "Reset the tutor zoom to 100%"})).toBeVisible();

    // Zoom in steps up the ladder (100% -> 110% -> 125%), reset returns.
    await section.getByRole("button", {name: "Zoom the tutor in"}).click();
    await expect.poll(async () => {
        const label = await section.getByTitle("Current zoom level").textContent();
        return label?.trim();
    }).toBe("110%");
    await section.getByRole("button", {name: "Zoom the tutor in"}).click();
    await expect.poll(async () => {
        const label = await section.getByTitle("Current zoom level").textContent();
        return label?.trim();
    }).toBe("125%");
    await section.getByRole("button", {name: "Reset the tutor zoom to 100%"}).click();
    await expect.poll(async () => {
        const label = await section.getByTitle("Current zoom level").textContent();
        return label?.trim();
    }).toBe("100%");

    // The export trigger exists (enabled once a recording exists —
    // with no recording yet it is disabled but present).
    await expect(section.getByRole("button", {name: "Export the recorded run"})).toBeVisible();
});

test("Time-travel debugger carries the zoom ladder + export menu", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/?project=default"); // start-unloaded: load the default project explicitly
    await skipTutorial(page);
    await openFirstPythonFile(page);

    await openMenuItem(page, "Run & Go", "Record & Replay…");
    const section = page.locator("section[aria-label*='Time-travel debugger']");
    await expect(section).toBeVisible({timeout: 15_000});

    await expect(section.getByRole("button", {name: "Zoom the debugger out"})).toBeVisible();
    await expect(section.getByRole("button", {name: "Zoom the debugger in"})).toBeVisible();
    await expect(section.getByRole("button", {name: "Reset the debugger zoom to 100%"})).toBeVisible();
    await expect(section.getByRole("button", {name: "Export the recorded run"})).toBeVisible();

    // The zoom percentage label reads 100% and steps to 90% on zoom out.
    await section.getByRole("button", {name: "Zoom the debugger out"}).click();
    await expect.poll(async () => {
        const label = await section.getByTitle("Current zoom level").textContent();
        return label?.trim();
    }).toBe("90%");
});

test("Long file names render in full in the tutor header (no truncation)", async ({page}) => {
    test.setTimeout(150_000);
    await page.goto("/?project=default"); // start-unloaded: load the default project explicitly
    await skipTutorial(page);

    // Create the long-named file the user reported with.
    const longName = "Cap 1 Phase 1 Descriptive Statistics for Classification Models.py";
    const createdSlug = await page.evaluate(async (name) => {
        // Folder/file slugs are base64url encodings (lib/scripts.ts).
        const folderSlug = btoa("Getting Started")
            .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        const res = await fetch("/api/file-create", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder: folderSlug, fileName: name, content: "print('hi')\n"}),
        }).catch(() => null);
        const data = res ? await res.json().catch(() => null) : null;
        return data?.slug ?? null;
    }, longName);
    const folderRow = page.locator("[data-vrow]").filter({hasText: "Getting Started"}).first();
    await folderRow.click();
    await page.waitForTimeout(700);
    const longFile = page.locator("[data-vrow]").filter({hasText: longName}).first();
    await longFile.waitFor({state: "visible", timeout: 10_000});
    await longFile.click();
    await page.waitForTimeout(1_200);

    // Open the tutor: the header badge shows the WHOLE name.
    await openMenuItem(page, "Run & Go", "Run With Tutor View…");
    const section = page.locator("section[aria-label*='Step-through tutor']");
    await expect(section).toBeVisible({timeout: 15_000});
    const badge = section.locator("span[data-slot=badge], [data-slot=badge]").first();
    const badgeText = (await badge.textContent()) ?? "";
    expect(badgeText.trim()).toBe(longName);
    // The badge is not a truncating element (no ellipsis overflow).
    const truncated = await badge.evaluate((el) => getComputedStyle(el).textOverflow === "ellipsis");
    expect(truncated).toBe(false);

    // Clean up the scratch file.
    await page.evaluate(async (slug) => {
        if (!slug) return;
        const folderSlug = btoa("Getting Started")
            .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder: folderSlug, file: slug}),
        }).catch(() => null);
    }, createdSlug);
});

test("Scheduled Runs round 2: days row, export/import, bulk pause", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/?project=default"); // start-unloaded: load the default project explicitly
    await skipTutorial(page);
    await openFirstPythonFile(page);

    await openMenuItem(page, "Run & Go", "Scheduled Runs…");
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible({timeout: 15_000});

    // The Export / Import toolbar exists.
    await expect(dialog.getByRole("button", {name: /^Export$/})).toBeVisible();
    await expect(dialog.getByRole("button", {name: /^Import$/})).toBeVisible();

    // Advanced options now include the weekday chip row.
    await dialog.getByRole("button", {name: /Advanced/}).click();
    await expect(dialog.getByRole("button", {name: /toggle firing on this weekday/}).first()).toBeVisible();

    // Pick Mon + Wed and add the schedule.
    await dialog.getByRole("button", {name: "Mon — toggle firing on this weekday"}).click();
    await dialog.getByRole("button", {name: "Wed — toggle firing on this weekday"}).click();
    await dialog.getByRole("button", {name: /^Add$/}).click();

    // The row shows the weekday badge.
    await expect(dialog.getByText("Mon/Wed").first()).toBeVisible();

    // Bulk pause / resume exist and act on the whole set.
    await dialog.getByRole("button", {name: "Pause all"}).click();
    await expect(dialog.getByText("paused").first()).toBeVisible();
    await dialog.getByRole("button", {name: "Resume all"}).click();

    // The next-run line carries the absolute clock time (HH:MM).
    await expect(dialog.getByText(/\d{2}:\d{2}/).first()).toBeVisible();

    // Clean up.
    await dialog.getByRole("button", {name: "Delete this schedule"}).first().click();
    await page.keyboard.press("Escape");
});
