/**
 * Praxam — extensions, run-output and workspace semantics spec. Covers
 * the third batch of user-reported issues end-to-end:
 *
 *   1. The Explorer's collapse/expand keeps working after running the
 *      bundled LongModule.py — BOTH tree layers (top folders + nested
 *      subfolders), under 4x CPU throttle (a typical user box).
 *   2. A HEAVY kernel output in the console (the render cap on
 *      console entries) leaves the tree responsive too.
 *   3. The Extensions flow: the Examples card's button flips
 *      Install ↔ Uninstall; the Extensions menu lists the installed
 *      plugins under a divider and clicking Lorem Ipsum INSERTS its
 *      three paragraphs at the caret; with NO editor open a guidance
 *      toast explains what to do; uninstall removes the menu entry.
 *   4. File ▸ Open Project lists only projects PRAXAM DELIBERATELY
 *      opened (the MRU) — an API-created project that merely became
 *      server-active never appears; a deliberate menu open does.
 *   5. A refresh restores the open project through the REAL UI flow
 *      (menu open + create dialog), not the raw API.
 *   6. Say hello never nags without an editor (the hasActiveEditor
 *      guard) and its insert lands in a TXT file AND a C file — any
 *      text file counts as "the editor" extensions need.
 *   7. Saving the settings never opens a file (the ProjectOverview.md
 *      report): with a project open but no file selected, a settings
 *      save leaves the workspace file-less.
 *
 * Run ad hoc:
 *   PRAXAM_E2E_SERVER=prod bunx playwright test e2e/extensions-and-outputs.spec.ts
 */
import {test, expect, type Page} from "@playwright/test";

/** Dismiss the first-launch tutorial overlay if it appears. */
async function skipTutorial(page: Page): Promise<void> {
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(400);
    }
}

/** base64url slug of a folder / file name (lib/scripts.ts contract). */
async function slugOf(page: Page, name: string): Promise<string> {
    return page.evaluate((n) => btoa(n).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), name);
}

test("Running LongModule.py keeps BOTH tree layers toggling (throttled)", async ({page}) => {
    test.setTimeout(180_000);
    // Emulate a mid-range user machine — the reported environment class.
    const cdp = await page.context().newCDPSession(page);
    await cdp.send("Emulation.setCPUThrottlingRate", {rate: 4});

    await page.goto("/ide/?project=default");
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});
    await skipTutorial(page);

    // Expand Data & Docs, then its nested Long Files child, open LongModule.py.
    const dataDocs = page.locator("[data-vrow]").filter({hasText: "Data & Docs"}).first();
    for (let i = 0; i < 3; i++) {
        if ((await page.locator("[data-vrow]").filter({hasText: "Long Files"}).count()) > 0) break;
        await dataDocs.click({timeout: 20_000});
        await page.waitForTimeout(800);
    }
    const longFiles = page.locator("[data-vrow]").filter({hasText: "Long Files"}).first();
    await expect(longFiles).toBeVisible({timeout: 15_000});
    await longFiles.click({timeout: 20_000});
    await page.waitForTimeout(800);

    const longModule = page.locator("[data-vrow]").filter({hasText: "LongModule.py"}).first();
    await expect(longModule).toBeVisible({timeout: 15_000});
    await longModule.dblclick();
    await page.waitForTimeout(3_000);

    // Run it.
    await page.getByRole("button", {name: /^Run(\s|$)/i}).first().click({timeout: 30_000});
    await page.waitForTimeout(9_000);

    // AFTER the run: the nested subfolder toggles BOTH ways.
    const before = await longFiles.getAttribute("aria-expanded");
    await longFiles.click({timeout: 20_000});
    await page.waitForTimeout(900);
    const mid = await longFiles.getAttribute("aria-expanded");
    expect(mid).not.toBe(before);
    await longFiles.click({timeout: 20_000});
    await page.waitForTimeout(900);
    const after = await longFiles.getAttribute("aria-expanded");
    expect(after).toBe(before);

    // And the top-level folder toggles too.
    const topBefore = await page.locator("[data-vrow]").count();
    await dataDocs.click({timeout: 20_000});
    await page.waitForTimeout(900);
    const topAfter = await page.locator("[data-vrow]").count();
    expect(topAfter).not.toBe(topBefore);
});

test("A heavy console output leaves the Explorer responsive (entry render cap)", async ({page}) => {
    test.setTimeout(180_000);
    await page.goto("/ide/?project=default");
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});
    await skipTutorial(page);

    // Open a scratch file so an editor exists, then drive the console
    // kernel with a runaway print (multi-MB single entry — the class
    // that used to re-tokenize the whole entry per render).
    const folderSlug = await slugOf(page, "Getting Started");
    const probeName = "ConsoleCapProbe.py";
    await page.evaluate(async ({folder, file}) => {
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, file}),
        }).catch(() => null);
    }, {folder: folderSlug, file: await slugOf(page, probeName)});
    await page.evaluate(async ({folder, name}) => {
        await fetch("/api/file-create", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, fileName: name, content: "print('ready')\n"}),
        }).catch(() => null);
    }, {folder: folderSlug, name: probeName});
    await page.reload();
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});
    await skipTutorial(page);

    // Open the console (bottom panel) and submit a huge print through it.
    const gettingStarted0 = page.locator("[data-vrow]").filter({hasText: "Getting Started"}).first();
    await gettingStarted0.click({timeout: 20_000});
    await page.waitForTimeout(700);
    await page.locator("[data-vrow]").filter({hasText: probeName}).first().dblclick();
    await page.waitForTimeout(2_000);
    await page.getByRole("button", {name: "Console", exact: true}).first().click({timeout: 15_000}).catch(() => null);
    const consoleInput = page.getByLabel("Console input").first();
    await consoleInput.waitFor({state: "visible", timeout: 10_000}).catch(() => null);
    if (await consoleInput.count() > 0) {
        await consoleInput.fill("print('x' * 3_000_000)");
        await consoleInput.press("Enter");
        // While the entry streams in: toggle a top-level folder — the
        // click must flip the row count within a generous budget.
        const dataDocs = page.locator("[data-vrow]").filter({hasText: "Data & Docs"}).first();
        const before = await page.locator("[data-vrow]").count();
        await dataDocs.click({timeout: 25_000});
        await page.waitForTimeout(900);
        const afterToggle = await page.locator("[data-vrow]").count();
        expect(afterToggle).not.toBe(before);
    }
    // Cleanup.
    await page.evaluate(async ({folder, file}) => {
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, file}),
        }).catch(() => null);
    }, {folder: folderSlug, file: await slugOf(page, probeName)});
});

test("Extensions: the card flips Install ↔ Uninstall and the menu RUNS installed plugins", async ({page}) => {
    test.setTimeout(240_000);
    await page.goto("/ide/?project=default");
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});
    await skipTutorial(page);
    // Clean slate for the extensions store.
    await page.evaluate(() => {
        window.localStorage.removeItem("praxam.extensions.installed");
        window.localStorage.removeItem("praxam.extensions.enabled");
    });

    // 1. Open the Examples tab and install Lorem Ipsum.
    await page.getByRole("menuitem", {name: "Extensions", exact: true}).first().click();
    await page.getByRole("menuitem", {name: /Examples Gallery/}).first().click();
    await page.waitForTimeout(600);
    const loremCard = page.locator("section", {hasText: "Lorem Ipsum"}).filter({hasText: "Inserts three paragraphs"}).first();
    await expect(loremCard).toBeVisible({timeout: 15_000});
    await loremCard.getByRole("button", {name: /Install example/i}).first().click();
    // The button flips to Uninstall on the SAME card.
    await expect(loremCard.getByRole("button", {name: /^Uninstall$/})).toBeVisible({timeout: 10_000});
    // Close the dialog through its X — an Escape may only dismiss the
    // still-open menu layer first, and the leftover dialog overlay
    // would swallow the tree clicks below.
    await page.getByRole("dialog").getByRole("button", {name: "Close"}).first().click();
    await page.waitForTimeout(500);

    // 2. Open a file (the insert needs an editor), then run the plugin
    //    from the Extensions menu's installed section.
    const gettingStarted = page.locator("[data-vrow]").filter({hasText: "Getting Started"}).first();
    await gettingStarted.click({timeout: 20_000});
    await page.waitForTimeout(700);
    await page.locator("[data-vrow]").filter({hasText: "HelloPraxam.py"}).first().dblclick();
    await page.waitForTimeout(2_500);

    await page.getByRole("menuitem", {name: "Extensions", exact: true}).first().click();
    await page.waitForTimeout(500);
    const runItem = page.getByRole("menuitem", {name: /Insert 3 lorem paragraphs/}).first();
    await expect(runItem).toBeVisible({timeout: 10_000});
    await runItem.click();
    await page.waitForTimeout(1_200);

    // The three paragraphs landed in the editor buffer (edit mode on).
    const editorText = await page.evaluate(() => {
        const areas = Array.from(document.querySelectorAll("textarea"));
        return areas.map((a) => a.value).join("\n");
    });
    expect(editorText).toContain("Lorem ipsum dolor sit amet");
    expect(editorText).toContain("Ut enim ad minim veniam");
    expect(editorText).toContain("Duis aute irure dolor in reprehenderit");

    // 3. Uninstall from the card — the button flips back and the menu
    //    entry disappears.
    await page.getByRole("menuitem", {name: "Extensions", exact: true}).first().click();
    await page.getByRole("menuitem", {name: /Examples Gallery/}).first().click();
    await page.waitForTimeout(600);
    const loremCard2 = page.locator("section", {hasText: "Lorem Ipsum"}).filter({hasText: "Inserts three paragraphs"}).first();
    await loremCard2.getByRole("button", {name: /^Uninstall$/}).first().click();
    await expect(loremCard2.getByRole("button", {name: /Install example/i})).toBeVisible({timeout: 10_000});
    await page.getByRole("dialog").getByRole("button", {name: "Close"}).first().click();
    await page.waitForTimeout(400);
    await page.getByRole("menuitem", {name: "Extensions", exact: true}).first().click();
    await page.waitForTimeout(500);
    await expect(page.getByRole("menuitem", {name: /Insert 3 lorem paragraphs/})).toHaveCount(0);
    await page.keyboard.press("Escape");
});

test("Open Project lists DELIBERATE opens only — never API-adopted projects", async ({page}) => {
    test.setTimeout(240_000);
    // Clean slate: fresh recents, server back on the default project.
    await page.goto("/ide/?project=default");
    await page.evaluate(() => {
        window.localStorage.removeItem("praxam.recent-projects");
    });
    await page.evaluate(async () => {
        await fetch("/api/projects", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({path: ""})}).catch(() => null);
    });
    await page.goto("/ide/?project=default");
    await page.reload();
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});
    await skipTutorial(page);

    // Register a project the app NEVER opened through the UI — the API
    // create ACTIVATES it server-side, so a reload adopts it as the
    // active project. The old code recorded that adoption into the MRU
    // ("Open Project lists every registered project too"); the fix:
    // the MRU records deliberate opens only. (The DEFAULT project is
    // deliberately NOT part of the MRU — it has its permanent own entry
    // in the Open Project submenu; that slot is not duplicated.)
    const decoy = `E2eAdoptDecoy-${Date.now()}`;
    await page.evaluate(async (name) => {
        await fetch("/api/projects/create", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({name})}).catch(() => null);
    }, decoy);
    await page.reload();
    await page.waitForSelector("[data-vrow], [data-testid='no-project-state']", {timeout: 60_000}).catch(() => null);
    await page.waitForTimeout(1_500);

    // The decoy switch changed the workspace ROOT, so the workspace-trust
    // dialog auto-opens for the new (undecided) root — by design, every
    // project starts restricted until decided. This spec only inspects
    // menus (nothing executes), so decline: "Keep restricted" keeps the
    // menus fully usable. (The dialog itself is covered by
    // trust-gating.spec.ts.)
    const trustDialog = page.getByRole("alertdialog", {name: "Do you trust the files in this workspace?"});
    if (await trustDialog.isVisible().catch(() => false)) {
        await trustDialog.getByRole("button", {name: "Keep restricted"}).click();
        await page.waitForTimeout(600);
    }

    // The decoy must NOT appear in File ▸ Open Project.
    await page.getByRole("menuitem", {name: "File", exact: true}).first().click();
    await page.getByRole("menuitem", {name: /Open Project/}).first().click();
    await page.waitForTimeout(700);
    await expect(page.getByRole("menuitem", {name: decoy, exact: true})).toHaveCount(0);
    // The registered list is still reachable through Open Folder….
    await expect(page.getByRole("menuitem", {name: "Open Folder…"}).first()).toBeVisible();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");

    // A DELIBERATE open — creating a project through the dialog (create
    // switches INTO the new project) — DOES land in the MRU.
    const probeName = `E2eDeliberate-${Date.now()}`;
    await page.getByRole("menuitem", {name: "File", exact: true}).first().click();
    await page.getByRole("menuitem", {name: /Create New Project/}).first().click();
    await page.getByLabel(/Name/i).first().fill(probeName);
    await page.getByRole("button", {name: /^Create/i}).first().click();
    await page.waitForTimeout(3_000);
    await page.getByRole("menuitem", {name: "File", exact: true}).first().click();
    await page.getByRole("menuitem", {name: /Open Project/}).first().click();
    await page.waitForTimeout(700);
    await expect(page.getByRole("menuitem", {name: probeName, exact: true}).first()).toBeVisible();
    // The permanent Default entry remains regardless of the MRU.
    await expect(page.getByRole("menuitem", {name: /Default \(python_scripts\//}).first()).toBeVisible();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");

    // Clearing the recents empties the MRU part while Default + Open
    // Folder… remain.
    await page.getByRole("menuitem", {name: "File", exact: true}).first().click();
    await page.getByRole("menuitem", {name: /Recent Projects/}).first().click();
    await page.getByRole("menuitem", {name: /Clear Recent List/}).first().click();
    await page.waitForTimeout(600);
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");
    await page.getByRole("menuitem", {name: "File", exact: true}).first().click();
    await page.getByRole("menuitem", {name: /Open Project/}).first().click();
    await page.waitForTimeout(700);
    await expect(page.getByRole("menuitem", {name: probeName, exact: true})).toHaveCount(0);
    await expect(page.getByRole("menuitem", {name: "Default (python_scripts/)", exact: true})).toBeVisible();
    await expect(page.getByRole("menuitem", {name: "Open Folder…"}).first()).toBeVisible();
    await page.keyboard.press("Escape");
    await page.keyboard.press("Escape");

    // Cleanup: back to the default project.
    await page.evaluate(async () => {
        await fetch("/api/projects", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({path: ""})}).catch(() => null);
    });
});

test("A refresh restores the project through the real UI flow (menu open + create dialog)", async ({page}) => {
    test.setTimeout(240_000);
    await page.goto("/ide/?project=default");
    await page.waitForSelector("[data-vrow], [data-testid='no-project-state']", {timeout: 60_000}).catch(() => null);
    await skipTutorial(page);
    await page.evaluate(() => {
        window.localStorage.removeItem("praxam.recent-projects");
    });

    // (1) Open the DEFAULT project through the real menu, then RELOAD —
    // the tree must come back, not the "No project open" state.
    await page.getByRole("menuitem", {name: "File", exact: true}).first().click();
    await page.getByRole("menuitem", {name: /Open Project/}).first().click();
    await page.getByRole("menuitem", {name: /Default \(python_scripts\//}).first().click();
    await page.waitForSelector("[data-vrow]", {timeout: 30_000});
    const rows1 = await page.locator("[data-vrow]").count();
    expect(rows1).toBeGreaterThan(0);
    await page.reload();
    await page.waitForTimeout(2_500);
    expect(await page.getByTestId("no-project-state").count()).toBe(0);
    const rows2 = await page.locator("[data-vrow]").count();
    expect(rows2).toBeGreaterThan(0);

    // (2) Create a project through the UI dialog, then RELOAD.
    const probeName = `E2eUiFlow-${Date.now()}`;
    await page.getByRole("menuitem", {name: "File", exact: true}).first().click();
    await page.getByRole("menuitem", {name: /Create New Project/}).first().click();
    await page.getByLabel(/Name/i).first().fill(probeName);
    await page.getByRole("button", {name: /^Create/i}).first().click();
    await page.waitForTimeout(3_000);
    await page.reload();
    await page.waitForTimeout(2_500);
    // A fresh project tree is legitimately empty — the assertion is the
    // NO-PROJECT state staying gone (a project IS open) plus the footer
    // reporting the project name.
    expect(await page.getByTestId("no-project-state").count()).toBe(0);
    await expect(page.getByText(probeName).first()).toBeVisible({timeout: 10_000});

    // Cleanup: back to the default project; the probe directory itself
    // stays (harmless, outside the default tree).
    await page.evaluate(async () => {
        await fetch("/api/projects", {method: "POST", headers: {"Content-Type": "application/json"}, body: JSON.stringify({path: ""})}).catch(() => null);
    });
});

/** Run the builtin "Say hello" command through the Manage tab's card. */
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
    await page.getByRole("dialog").getByRole("button", {name: "Close"}).first().click();
    await page.waitForTimeout(600);
}

test("Say hello greets without an editor; inserts land in TXT and C files", async ({page}) => {
    test.setTimeout(240_000);
    await page.goto("/ide/?project=default");
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});
    await skipTutorial(page);
    await page.evaluate(() => {
        window.localStorage.removeItem("praxam.extensions.installed");
        window.localStorage.removeItem("praxam.extensions.enabled");
    });

    // (1) NO editor at all — File ▸ Close All Projects returns to the
    //     start screen. Say hello greets and never nags about an editor.
    await page.getByRole("menuitem", {name: "File", exact: true}).first().click();
    await page.getByRole("menuitem", {name: /Close All Projects/}).first().click();
    await page.waitForTimeout(1_500);
    await expect(page.getByTestId("no-project-state").first()).toBeVisible({timeout: 10_000});

    await page.getByRole("menuitem", {name: "Extensions", exact: true}).first().click();
    await page.getByRole("menuitem", {name: /Manage Extensions/}).first().click();
    await page.waitForTimeout(900);
    const helloCard0 = page
        .locator("section", {hasText: "Hello Praxam"})
        .filter({hasText: "Say hello"})
        .first();
    await expect(helloCard0).toBeVisible({timeout: 15_000});
    await helloCard0.getByRole("button", {name: "Run command: Say hello"}).first().click();
    await page.waitForTimeout(1_200);
    // The greeting landed in the panel's notifications list…
    await expect(page.getByText("Hello from the hello-praxam extension.").first()).toBeVisible({timeout: 10_000});
    // …and the hasActiveEditor guard means NO watchdog nag follows.
    await page.waitForTimeout(1_000);
    expect(await page.getByText("Nothing to insert into").count()).toBe(0);
    expect(await page.getByText("No editor open").count()).toBe(0);
    await page.getByRole("dialog").getByRole("button", {name: "Close"}).first().click();
    await page.waitForTimeout(500);

    // (2) Re-open the default project; a TXT file counts as the editor.
    await page.getByRole("menuitem", {name: "File", exact: true}).first().click();
    await page.getByRole("menuitem", {name: /Open Project/}).first().click();
    await page.getByRole("menuitem", {name: /Default \(python_scripts\//}).first().click();
    await page.waitForSelector("[data-vrow]", {timeout: 30_000});
    await page.waitForTimeout(1_000);

    const dataDocs = page.locator("[data-vrow]").filter({hasText: "Data & Docs"}).first();
    for (let i = 0; i < 3; i++) {
        if ((await page.locator("[data-vrow]").filter({hasText: "Documents"}).count()) > 0) break;
        await dataDocs.click({timeout: 20_000});
        await page.waitForTimeout(700);
    }
    await page.locator("[data-vrow]").filter({hasText: "Documents"}).first().click({timeout: 20_000});
    await page.waitForTimeout(700);
    await page.locator("[data-vrow]").filter({hasText: "Notes.txt"}).first().dblclick();
    await page.waitForTimeout(2_500);

    await runSayHello(page);
    await page.waitForTimeout(1_000);
    let buffer = await page.evaluate(() =>
        Array.from(document.querySelectorAll("textarea")).map((a) => a.value).join("\n")
    );
    expect(buffer).toContain("# Hello from hello-praxam");

    // (3) A C file counts too — same insert, same editor contract. The
    //     insert left Notes.txt's buffer dirty, so the switch raises the
    //     unsaved-changes guard — discard and switch through it.
    const languages = page.locator("[data-vrow]").filter({hasText: "Languages"}).first();
    for (let i = 0; i < 3; i++) {
        if ((await page.locator("[data-vrow]").filter({hasText: "Language Lab"}).count()) > 0) break;
        await languages.click({timeout: 20_000});
        await page.waitForTimeout(700);
    }
    await page.locator("[data-vrow]").filter({hasText: "Language Lab"}).first().click({timeout: 20_000});
    await page.waitForTimeout(700);
    await page.locator("[data-vrow]").filter({hasText: "quicksort.c"}).first().dblclick();
    const discardButton = page.getByRole("button", {name: "Discard & switch"}).first();
    if (await discardButton.isVisible().catch(() => false)) {
        await discardButton.click();
    }
    await page.waitForTimeout(2_500);

    await runSayHello(page);
    await page.waitForTimeout(1_000);
    buffer = await page.evaluate(() =>
        Array.from(document.querySelectorAll("textarea")).map((a) => a.value).join("\n")
    );
    expect(buffer).toContain("# Hello from hello-praxam");
});

test("Saving the settings never opens a file (the ProjectOverview.md report)", async ({page}) => {
    test.setTimeout(240_000);
    await page.goto("/ide/?project=default");
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});
    await skipTutorial(page);

    // A project IS open but NO file is selected (close every editor),
    // so any file that "opens" after a settings save is the bug.
    await page.getByRole("menuitem", {name: "File", exact: true}).first().click();
    await page.getByRole("menuitem", {name: /Close All Editors/}).first().click();
    await page.waitForTimeout(1_000);
    // The project's file SET is snapshotted from the SERVER listing —
    // the stable invariant. (Counting the mounted [data-vrow] DOM rows
    // was the 0.4.0 CI flake: the count measures the tree's VIRTUAL
    // window, which legitimately re-mounts ±1 row across the
    // settings-save folder refresh on a different screen metrics — a
    // mounted-row delta is not a created file.)
    const listingBefore = await page.evaluate(async () => {
        const res = await fetch("/api/folders", {cache: "no-store"});
        const data = await res.json();
        return (data.folders ?? []).map((f) => `${f.slug}:${(f.files ?? []).map((x) => x.slug).join(",")}`).sort();
    }, undefined);

    // Open Settings, flip a harmless toggle, and SAVE.
    await page.getByRole("menuitem", {name: "File", exact: true}).first().click();
    await page.getByRole("menuitem", {name: /Settings/, exact: true}).first().click();
    await page.waitForTimeout(1_000);
    const saveButton = page.getByRole("button", {name: /^Save/}).first();
    await expect(saveButton).toBeVisible({timeout: 15_000});
    await saveButton.click();
    await page.waitForTimeout(2_500);

    // The workspace stays file-less: NO file opened in the editor (the
    // bug opened ProjectOverview.md), so the "No file open" welcome
    // surface is still what the main pane shows, and no editor tab
    // appeared.
    await expect(page.getByLabel("No file open").first()).toBeVisible({timeout: 10_000});
    expect(await page.getByRole("tab").count()).toBe(0);
    // And the project's file set is unchanged (no file was created).
    const listingAfter = await page.evaluate(async () => {
        const res = await fetch("/api/folders", {cache: "no-store"});
        const data = await res.json();
        return (data.folders ?? []).map((f) => `${f.slug}:${(f.files ?? []).map((x) => x.slug).join(",")}`).sort();
    }, undefined);
    expect(listingAfter).toEqual(listingBefore);
    await page.keyboard.press("Escape").catch(() => null);
});
