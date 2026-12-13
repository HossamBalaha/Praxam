/**
 * Praxam — "export EVERYTHING + dynamic controls"
 * verification spec. Covers the user-reported issues:
 *
 *   1. Settings ▸ EXPORT — the new tab: every section checkbox is
 *      ON by default (source / output / figures / notes / TODOs /
 *      tasks / variables / async / replay / tutor / profile), the
 *      "Turn everything on (default)" reset works.
 *   2. Tools ▸ Export ▸ Standalone HTML bundles the TAB sections —
 *      Notes and the TODO scan ride along with the source (the
 *      user's "Everything!"), and the download really contains them.
 *   3. The Settings ▸ Export gate is honored — untick Notes and the
 *      next HTML export ships WITHOUT the notes section (but keeps
 *      the TODOs).
 *   4. The Focus menu's session controls are DYNAMIC — "Start
 *      Countdown · 25:00 armed" while armed, a live pulsing
 *      "Countdown running" row while counting, "Stop Session · mm:ss"
 *      while active and disabled when idle.
 *   5. The Profile tab's slowest-lines table carries Excel-grade
 *      columns (auto-fit button + per-column drag grips) and the
 *      expand-to-large-area control like the Tutor tab.
 *   6. The Tutor's EXPANDED large-area view can still export — the
 *      menu layers above the z-[81] panel and the styled HTML
 *      download lands (the reported expanded-view export breakage).
 *
 * Run ad hoc:
 *   PRAXAM_E2E_SERVER=prod bunx playwright test e2e/export-everything.spec.ts
 */
import {test, expect, type Page} from "@playwright/test";
import * as fs from "node:fs";

/** Open a top-menu item by traversing the menubar (File/Run/Tools…). */
async function openMenuItem(page: Page, menuName: string, itemName: string): Promise<void> {
    await page.getByRole("menuitem", {name: menuName, exact: true}).first().click();
    await page.getByRole("menuitem", {name: itemName}).first().click();
}

/** Dismiss the first-launch tutorial overlay if it appears. */
async function skipTutorial(page: Page): Promise<void> {
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(500);
    }
}

/** Dismiss the "Settings loaded from .praxam/settings.json" notice. */
async function dismissSettingsLoaded(page: Page): Promise<void> {
    const loadedDialog = page.getByRole("dialog").filter({hasText: "Settings loaded from"});
    if (await loadedDialog.count()) {
        await loadedDialog.getByRole("button", {name: /close|ok|got it|dismiss/i}).first().click().catch(() => null);
        await page.keyboard.press("Escape").catch(() => null);
        await page.waitForTimeout(400);
    }
}

/** base64url slug of a folder / file name (lib/scripts.ts contract). */
async function slugOf(page: Page, name: string): Promise<string> {
    return page.evaluate((n) => btoa(n).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), name);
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

/** Create + open a scratch file with a TODO marker, and seed its Notes
 *  pocket — the surfaces the "export EVERYTHING" bundle asserts on.
 *  SELF-HEALING: any leftover probe file from a failed earlier run is
 *  deleted first, so a 409 from file-create can never poison the
 *  test. */
async function openScratchFileWithTodoAndNote(page: Page): Promise<void> {
    const fileName = "ExportEverythingProbe.py";
    const folderSlug = await slugOf(page, "Getting Started");
    const fallbackSlug = await slugOf(page, fileName);
    await page.evaluate(async ({folder, file}) => {
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, file}),
        }).catch(() => null);
    }, {folder: folderSlug, file: fallbackSlug});
    const createdSlug = await page.evaluate(async ({folder, name}) => {
        const res = await fetch("/api/file-create", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({
                folder,
                fileName: name,
                content: "# TODO: ship the everything-export probe\nprint('probe')\n",
            }),
        }).catch(() => null);
        const data = res ? await res.json().catch(() => null) : null;
        return data?.slug ?? null;
    }, {folder: folderSlug, name: fileName});
    const fileSlug = createdSlug ?? fallbackSlug;

    // Open the file's row — TOGGLE-TOLERANT: after a session-restore
    // reload the folder may already be expanded, so a folder click
    // would COLLAPSE it. Flip until the file row is actually visible.
    const folderRow = page.locator("[data-vrow]").filter({hasText: "Getting Started"}).first();
    const fileRow = page.locator("[data-vrow]").filter({hasText: fileName}).first();
    for (let attempt = 0; attempt < 3 && !(await fileRow.isVisible()); attempt++) {
        await folderRow.click();
        await page.waitForTimeout(800);
    }
    await fileRow.waitFor({state: "visible", timeout: 15_000});
    await fileRow.click();
    await page.waitForTimeout(1_200);

    // Seed the ScriptNotes pocket — the Notes tab's storage.
    await page.evaluate(({folder, file}) => {
        window.localStorage.setItem(`praxam.notes.${folder}.${file}`, "export-everything probe note");
    }, {folder: folderSlug, file: fileSlug});
}

/** Delete the scratch file (best effort). */
async function removeScratchFile(page: Page): Promise<void> {
    const fileName = "ExportEverythingProbe.py";
    const folderSlug = await slugOf(page, "Getting Started");
    const fileSlug = await slugOf(page, fileName);
    await page.evaluate(async ({folder, file}) => {
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, file}),
        }).catch(() => null);
    }, {folder: folderSlug, file: fileSlug});
}

/** Tools ▸ Export & Share ▸ Export ▸ <format> — returns the downloaded
 *  file's text content. */
async function exportViaMenu(page: Page, formatItem: string): Promise<string> {
    await page.getByRole("menuitem", {name: "Tools", exact: true}).first().click();
    await page.getByRole("menuitem", {name: "Export", exact: true}).first().click();
    const item = page.getByRole("menuitem", {name: formatItem}).first();
    const [download] = await Promise.all([
        page.waitForEvent("download", {timeout: 30_000}),
        item.click(),
    ]);
    const path = await download.path();
    expect(path, "the export produced a real file").toBeTruthy();
    return fs.readFileSync(path!, "utf8");
}

const ALL_SECTION_IDS = [
    "source", "output", "figures",
    "notes", "todos", "tasks", "variables", "async",
    "replay", "tutor", "profile",
];

test("Settings > Export: every section checkbox defaults ON and the reset works", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
    await skipTutorial(page);
    await dismissSettingsLoaded(page);

    await page.getByRole("button", {name: "Settings"}).first().click();
    const dialog = page.getByRole("dialog");
    await expect(dialog).toBeVisible({timeout: 20_000});
    await dialog.getByRole("tab", {name: "Export"}).click();

    // The intro copy + the one-click default reset.
    await expect(dialog.getByText(/bundles ALL of the sections ticked below/i)).toBeVisible();
    await expect(dialog.getByRole("button", {name: "Turn everything on (default)"})).toBeVisible();

    // Every section checkbox is CHECKED by default (missing key = included).
    for (const id of ALL_SECTION_IDS) {
        await expect(dialog.locator(`#export-section-${id}`)).toBeChecked();
    }

    // Unticking one stores the exclusion…
    await dialog.locator("#export-section-notes").click();
    await expect(dialog.locator("#export-section-notes")).not.toBeChecked();
    // …and the one-click reset returns everything to included.
    await dialog.getByRole("button", {name: "Turn everything on (default)"}).click();
    await expect(dialog.locator("#export-section-notes")).toBeChecked();
    for (const id of ALL_SECTION_IDS) {
        await expect(dialog.locator(`#export-section-${id}`)).toBeChecked();
    }
    await dialog.getByRole("button", {name: "Cancel"}).click();
});

test("Standalone HTML export bundles the tab sections (notes + TODOs)", async ({page}) => {
    test.setTimeout(150_000);
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
    await skipTutorial(page);
    await openScratchFileWithTodoAndNote(page);

    const html = await exportViaMenu(page, "Standalone HTML…");

    // The base document still carries the source — the comment line
    // rides inside ONE highlight span, so it survives tokenization
    // (the print line's quotes get entity-escaped and span-split).
    expect(html.includes("<h2>Source</h2>")).toBe(true);
    expect(html.includes("ship the everything-export probe")).toBe(true);
    // …and the TAB sections ride along: the styled fragment…
    expect(html.includes("<section class=\"fx-section\">")).toBe(true);
    // …the Notes pocket…
    expect(html.includes("Notes")).toBe(true);
    expect(html.includes("export-everything probe note")).toBe(true);
    // …and the TODO scan with this file's marker.
    expect(html.includes("TODOs / FIXMEs")).toBe(true);
    expect(html.includes("ship the everything-export probe")).toBe(true);

    await removeScratchFile(page);
});

test("Settings > Export gate is honored: unticked Notes ship nothing", async ({page}) => {
    test.setTimeout(150_000);
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
    await skipTutorial(page);
    await openScratchFileWithTodoAndNote(page);

    // Untick Notes through the persisted settings store, then reload so
    // the page picks the map up (the dialog path is covered above).
    await page.evaluate(() => {
        const raw = window.localStorage.getItem("praxam.settings");
        const settings = raw ? JSON.parse(raw) : {};
        settings.exportSections = {...(settings.exportSections ?? {}), notes: false};
        window.localStorage.setItem("praxam.settings", JSON.stringify(settings));
    });
    await page.reload();
    await skipTutorial(page);
    await dismissSettingsLoaded(page);
    await openScratchFileWithTodoAndNote(page);

    const html = await exportViaMenu(page, "Standalone HTML…");

    // Notes is GONE…
    expect(html.includes("export-everything probe note")).toBe(false);
    // …but the other sections (the TODO scan) still ship.
    expect(html.includes("TODOs / FIXMEs")).toBe(true);
    expect(html.includes("ship the everything-export probe")).toBe(true);

    // Restore the all-on default for the rest of the suite.
    await page.evaluate(() => {
        const raw = window.localStorage.getItem("praxam.settings");
        const settings = raw ? JSON.parse(raw) : {};
        delete settings.exportSections;
        window.localStorage.setItem("praxam.settings", JSON.stringify(settings));
    });
    await removeScratchFile(page);
});

test("Focus menu session controls are dynamic (armed clock, live countdown, stop state)", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
    await skipTutorial(page);

    // Arm the Pomodoro preset — the countdown itself waits for Start.
    await openMenuItem(page, "Focus", "Pomodoro");
    await page.waitForTimeout(600);

    // The Start item now carries the armed clock.
    await page.getByRole("menuitem", {name: "Focus", exact: true}).first().click();
    const startItem = page.getByRole("menuitem", {name: /Start Countdown/}).first();
    await expect(startItem).toBeVisible();
    await expect(startItem).toHaveText(/25:00 armed/);
    await startItem.click();
    await page.waitForTimeout(800);

    // While counting: the live row + the pulsing dot chip.
    await page.getByRole("menuitem", {name: "Focus", exact: true}).first().click();
    await expect(page.getByRole("menuitem", {name: /Countdown running/}).first()).toBeVisible();
    await expect(page.getByText("live", {exact: true}).first()).toBeVisible();
    // The smart button relabels to Pause with the remaining clock.
    await expect(page.getByRole("menuitem", {name: /Pause · 2[45]:/}).first()).toBeVisible();
    // Stop shows the live remaining time (24:xx within the first minute).
    await expect(page.getByRole("menuitem", {name: /Stop Session · 2[45]:/}).first()).toBeVisible();

    // Stop the session.
    await page.getByRole("menuitem", {name: /Stop Session/}).first().click();
    await page.waitForTimeout(600);

    // Idle again: plain Start label, Stop disabled.
    await page.getByRole("menuitem", {name: "Focus", exact: true}).first().click();
    const idleStart = page.getByRole("menuitem", {name: /Start Countdown/}).first();
    await expect(idleStart).toHaveText(/^Start Countdown$/);
    const stopItem = page.getByRole("menuitem", {name: /Stop Session/}).first();
    await expect(stopItem).toBeVisible();
    await expect(stopItem).toBeDisabled();
    await page.keyboard.press("Escape");
});

test("Profile tab: Excel-grade columns (auto-fit + drag grips) and the large-area expand", async ({page}) => {
    test.setTimeout(180_000);
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
    await skipTutorial(page);
    await openFirstPythonFile(page);

    await openMenuItem(page, "Run & Go", "Line & Memory Profile…");
    const panel = page.locator("section[aria-label='Line and memory profile']");
    await expect(panel).toBeVisible({timeout: 5_000});

    // The run lands (or fails cleanly — both are real outcomes).
    await expect(
        panel.getByText(/Slowest lines|No per-line timings|The profile failed/)
    ).toBeVisible({timeout: 60_000});

    // Excel-grade columns: the auto-fit button + the per-column drag
    // grips (each rendered as a separator handle — the LAST column
    // [Source] intentionally carries none: it absorbs the remainder).
    await expect(panel.getByRole("button", {name: "Auto-fit the slowest-lines columns"})).toBeVisible();
    const grips = panel.locator("[title='Drag to resize — double-click to auto-fit this column']");
    await expect(grips.first()).toBeVisible();
    expect(await grips.count()).toBeGreaterThanOrEqual(5);
    await expect(panel.getByRole("separator", {name: "Resize the Line column"})).toBeVisible();
    await expect(panel.getByRole("separator", {name: "Resize the Δ prev column"})).toBeVisible();

    // The expand control (same as the Tutor tab) exists and works.
    const expandButton = panel.getByRole("button", {name: "Show in large area"});
    await expect(expandButton).toBeVisible();
    await expandButton.click();
    await expect(panel.getByRole("button", {name: "Exit the large area"})).toBeVisible();
    const expandedFixed = await panel.evaluate((el) => getComputedStyle(el.closest("div")!).position === "fixed"
        || getComputedStyle(el).position === "fixed");
    expect(expandedFixed).toBe(true);
    await panel.getByRole("button", {name: "Exit the large area"}).click();
    await expect(panel.getByRole("button", {name: "Show in large area"})).toBeVisible();

    // The export family trigger is on the tab (HTML / PNG / PDF like
    // the Profile and Tutor surfaces).
    await expect(panel.getByRole("button", {name: "Export the selected profile run"})).toBeVisible();
});

test("Tutor: the EXPANDED large-area view can still export (styled HTML lands)", async ({page}) => {
    test.setTimeout(180_000);
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
    await skipTutorial(page);
    await openFirstPythonFile(page);

    await openMenuItem(page, "Run & Go", "Run With Tutor View…");
    const section = page.locator("section[aria-label*='Step-through tutor']");
    await expect(section).toBeVisible({timeout: 15_000});

    // Record a run (the export family is disabled until a trace exists).
    await section.getByRole("button", {name: "Record a run"}).click();
    await expect(section.getByText(/Step 1 \/ \d+/)).toBeVisible({timeout: 90_000});

    // Expand to the large-area view — the reported broken surface.
    await section.getByRole("button", {name: "Show in large area"}).click();
    await expect(section.getByRole("button", {name: "Exit the large area"})).toBeVisible();

    // The Export menu OPENS above the z-[81] large-area overlay
    // and offers the full family.
    await section.getByRole("button", {name: "Export the recorded run"}).click();
    const htmlItem = page.getByRole("menuitem", {name: "Styled HTML report (.html)"});
    await expect(htmlItem).toBeVisible({timeout: 10_000});
    await expect(page.getByRole("menuitem", {name: "PNG image (.png)"})).toBeVisible();
    await expect(page.getByRole("menuitem", {name: "PDF report (.pdf)"})).toBeVisible();

    // The styled HTML download really lands with the walkthrough.
    const [download] = await Promise.all([
        page.waitForEvent("download", {timeout: 30_000}),
        htmlItem.click(),
    ]);
    expect(await download.suggestedFilename()).toMatch(/-tutor-steps\.html$/);
    const path = await download.path();
    const html = fs.readFileSync(path!, "utf8");
    expect(html.includes("Step-by-step walkthrough")).toBe(true);
});
