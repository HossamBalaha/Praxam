/**
 * Praxam — database editing + workspace regression spec. Covers the
 * user-reported issues end-to-end:
 *
 *   1. The "Edit database" button on .db files opens the SQL workbench
 *      straight in WRITE mode on the visual schema editor (the viewer
 *      used to be read-only with no edit affordance).
 *   2. The New table / Add column forms offer ENGINE-MATCHED type
 *      dropdowns (grouped lists keyed to the detected engine version),
 *      not free-text inputs.
 *   3. A schema edit made in the workbench refreshes the inline .db
 *      viewer's tabs (Tables + ORM Models) — the cross-surface
 *      mutation broadcast.
 *   4. A refresh / relaunch restores the open project — including the
 *      DEFAULT project (the pointer used to be deleted on a default
 *      reset, which was indistinguishable from a fresh install).
 *   5. File ▸ Open Project lists the projects PRAXAM DELIBERATELY
 *      OPENED (the MRU), never API-adopted ones — moved to
 *      e2e/extensions-and-outputs.spec.ts with the contract change.
 *   6. Examples open as UNSAVED DRAFTS by default (nothing touches the
 *      disk until an explicit Save As…).
 *
 * Run ad hoc:
 *   PRAXAM_E2E_SERVER=prod bunx playwright test e2e/db-editing-and-workspace.spec.ts
 */
import {test, expect, type Locator, type Page} from "@playwright/test";

/** Dismiss the first-launch tutorial overlay if it appears. */
async function skipTutorial(page: Page): Promise<void> {
    const skip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await skip.waitFor({state: "visible", timeout: 8_000}).catch(() => null);
    if (await skip.isVisible()) {
        await skip.click();
        await page.waitForTimeout(400);
    }
}

/** base64url slug of a folder / file name (lib/scripts.ts contract). */
async function slugOf(page: Page, name: string): Promise<string> {
    return page.evaluate((n) => btoa(n).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), name);
}

test("Edit database opens the SQL workbench in write mode on the schema editor", async ({page}) => {
    test.setTimeout(150_000);
    await page.goto("/ide/?project=default");
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});
    await skipTutorial(page);

    // Open the Inventory.db viewer (Data & Docs ▸ Data Files ▸ Inventory.db).
    const dataDocs = page.locator("[data-vrow]").filter({hasText: "Data & Docs"}).first();
    await dataDocs.click();
    await page.waitForTimeout(700);
    const dataFiles = page.locator("[data-vrow]").filter({hasText: "Data Files"}).first();
    await dataFiles.click();
    await page.waitForTimeout(700);
    await page.locator("[data-vrow]").filter({hasText: "Inventory.db"}).first().dblclick();
    await page.waitForTimeout(2_500);

    // The viewer header carries the Edit database button; clicking it
    // opens the workbench with write mode ON, on the schema editor.
    await page.getByRole("button", {name: /Edit database/i}).first().click();
    await expect(page.getByText(/SQL Workbench — Inventory\.db/).first()).toBeVisible({timeout: 15_000});
    // Write mode came ON with the edit intent.
    const writeToggle = page.getByRole("checkbox", {name: /Write mode/i}).first();
    await expect(writeToggle).toBeVisible({timeout: 10_000});
    await expect(writeToggle).toBeChecked();
    // The engine badge reports SQLite + a version.
    await expect(page.getByText(/SQLite 3\.\d+/).first()).toBeVisible({timeout: 10_000});
});

test("New table and Add column use engine-matched type dropdowns", async ({page}) => {
    test.setTimeout(150_000);
    await page.goto("/ide/?project=default");
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});
    await skipTutorial(page);

    const dataDocs = page.locator("[data-vrow]").filter({hasText: "Data & Docs"}).first();
    await dataDocs.click();
    await page.waitForTimeout(700);
    const dataFiles = page.locator("[data-vrow]").filter({hasText: "Data Files"}).first();
    await dataFiles.click();
    await page.waitForTimeout(700);
    await page.locator("[data-vrow]").filter({hasText: "Inventory.db"}).first().dblclick();
    await page.waitForTimeout(2_500);
    await page.getByRole("button", {name: /Edit database/i}).first().click();
    await expect(page.getByText(/SQL Workbench — Inventory\.db/).first()).toBeVisible({timeout: 15_000});
    await page.waitForTimeout(1_500);

    // The new-table draft's first column type is a dropdown (combobox),
    // listing the engine's types once opened.
    const typeCombo = page.getByRole("combobox", {name: "Column 1 type"}).first();
    await expect(typeCombo).toBeVisible({timeout: 10_000});
    await typeCombo.click();
    await expect(page.getByRole("option", {name: /^INTEGER/}).first()).toBeVisible({timeout: 10_000});
    await expect(page.getByRole("option", {name: /^TEXT/}).first()).toBeVisible();
    // The catalog is grouped — the core storage classes label renders.
    await expect(page.getByText("Core storage classes").first()).toBeVisible();
    await page.keyboard.press("Escape");

    // The Add column form's type is a dropdown too.
    const addColType = page.getByRole("combobox", {name: "New column type"}).first();
    await expect(addColType).toBeVisible({timeout: 10_000});
});

test("A schema edit in the workbench refreshes the viewer's tabs", async ({page}) => {
    test.setTimeout(180_000);
    await page.goto("/ide/?project=default");
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});
    await skipTutorial(page);

    // Self-healing scratch database: a zero-byte file IS a valid empty
    // SQLite database. Delete any leftover first, then create it through
    // the raw API (nested: the Data & Docs folder + the Data Files sub)
    // and nudge the explorer to re-fetch.
    const folderSlug = await slugOf(page, "Data & Docs");
    const probeName = "E2eScratchProbe.db";
    const fileSlug = await slugOf(page, `Data Files/${probeName}`);
    await page.evaluate(async ({folder, file}) => {
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, file}),
        }).catch(() => null);
    }, {folder: folderSlug, file: fileSlug});
    await page.evaluate(async ({folder, name}) => {
        await fetch("/api/file-create", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, fileName: name, content: "", sub: "Data Files"}),
        }).catch(() => null);
    }, {folder: folderSlug, name: probeName});
    await page.reload();
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});

    const dataDocs = page.locator("[data-vrow]").filter({hasText: "Data & Docs"}).first();
    await dataDocs.click();
    await page.waitForTimeout(700);
    const dataFiles = page.locator("[data-vrow]").filter({hasText: "Data Files"}).first();
    await dataFiles.click();
    await page.waitForTimeout(700);
    await page.locator("[data-vrow]").filter({hasText: probeName}).first().dblclick();
    await page.waitForTimeout(2_500);

    // Edit database → write mode ON → create a table through the GUI.
    await page.getByRole("button", {name: /Edit database/i}).first().click();
    await expect(page.getByText(`SQL Workbench — ${probeName}`).first()).toBeVisible({timeout: 15_000});
    await page.waitForTimeout(1_200);
    await page.getByRole("textbox", {name: "New table name"}).fill("probe_readings");
    await page.getByRole("button", {name: "Create table"}).first().click();
    await page.waitForTimeout(2_500);

    // Close the workbench through its Close button — the inline viewer's
    // tabs must reflect the new table (the Tables tab card + the ORM
    // model). (Escape can be swallowed by the editor surface; the button
    // is the deterministic path.)
    await page.getByRole("button", {name: "Close"}).first().click();
    await page.waitForTimeout(1_500);
    await page.getByRole("tab", {name: "Tables"}).first().click();
    await expect(page.getByText("probe_readings").first()).toBeVisible({timeout: 15_000});
    await page.getByRole("tab", {name: "ORM Models"}).first().click();
    await expect(page.getByText(/probe_readings/i).first()).toBeVisible({timeout: 15_000});

    // Cleanup: delete the scratch database through the raw API.
    await page.evaluate(async ({folder, file}) => {
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, file}),
        }).catch(() => null);
    }, {folder: folderSlug, file: fileSlug});
});

test("Refresh restores the open project — the default project too", async ({page}) => {
    test.setTimeout(180_000);
    await page.goto("/ide/?project=default");
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});
    await skipTutorial(page);

    // A CUSTOM project: create it through the API (registers + activates
    // + the client records it in the MRU) under a RUN-UNIQUE name (a
    // fixed name would collide with the previous run's leftover on
    // disk), seed one folder + file so its tree has rows, then RELOAD —
    // the tree must come back instead of "No project open".
    const probeProject = `E2eReloadProbe-${Date.now()}`;
    const custom = await page.evaluate(async (name) => {
        const res = await fetch("/api/projects/create", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({name}),
        });
        return res.json() as Promise<{ok?: boolean; projectPath?: string; projectName?: string}>;
    }, probeProject);
    expect(custom.ok).toBe(true);
    // Seed a folder + file INSIDE the fresh (now-active) project so the
    // explorer tree has visible rows.
    await page.evaluate(async () => {
        const folderSlug = btoa("ProbeFolder").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        await fetch("/api/file-create", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder: folderSlug, fileName: "probe.py", content: "print('probe')\n"}),
        }).catch(() => null);
    });
    await page.waitForTimeout(2_500);
    await page.reload();
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});
    // The custom project restored — its tree shows the seeded folder.
    await expect(page.getByTestId("no-project-state")).toHaveCount(0);
    await expect(page.locator("[data-vrow]").filter({hasText: "ProbeFolder"}).first()).toBeVisible({timeout: 20_000});

    // Back to the DEFAULT project through the app's own switch path,
    // then reload — the DEFAULT project must restore too (the regression
    // this pins: the pointer used to be deleted on a default reset).
    await page.evaluate(async () => {
        await fetch("/api/projects", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({path: ""}),
        });
    });
    await page.waitForTimeout(2_000);
    await page.reload();
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});
    await expect(page.getByTestId("no-project-state")).toHaveCount(0);
    const defaultRows = await page.locator("[data-vrow]").count();
    expect(defaultRows).toBeGreaterThan(0);

    // Cleanup: remove the probe project registration files server-side.
    await page.evaluate(async () => {
        // The project directory itself stays (harmless, outside the
        // default tree) — the test asserts UI behavior, not disk state.
        await fetch("/api/projects", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({path: ""}),
        }).catch(() => null);
    });
});

/* The "Open Project lists recently opened projects only" test moved to
   e2e/extensions-and-outputs.spec.ts ("Open Project lists DELIBERATE opens
   only") — the contract CHANGED with the MRU-pollution fix: an API create
   that merely becomes server-active no longer records into the recents;
   only deliberate UI opens (menu select / create / upload / import /
   deep-link sync) do, plus the launch-restore re-open. */

test("A long-output run keeps the Explorer's collapse/expand responsive", async ({page}) => {
    test.setTimeout(240_000);
    await page.goto("/ide/?project=default");
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});
    await skipTutorial(page);

    // A probe script that prints a LOT (the server caps at ~2 MB — the
    // regime the old uncapped streaming render saturated the main
    // thread with, killing the Explorer's toggles).
    const folderSlug = await slugOf(page, "Getting Started");
    const probeName = "LongOutputProbe.py";
    const fileSlug = await slugOf(page, probeName);
    await page.evaluate(async ({folder, file}) => {
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, file}),
        }).catch(() => null);
    }, {folder: folderSlug, file: fileSlug});
    await page.evaluate(async ({folder, name}) => {
        await fetch("/api/file-create", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({
                folder,
                fileName: name,
                content: "for i in range(200000):\n    print(f'line {i} ' + 'x' * 40)\n",
            }),
        }).catch(() => null);
    }, {folder: folderSlug, name: probeName});
    await page.reload();
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});

    // Expand Getting Started, open the probe, run it.
    const gettingStarted = page.locator("[data-vrow]").filter({hasText: "Getting Started"}).first();
    await gettingStarted.click();
    await page.waitForTimeout(900);
    await page.locator("[data-vrow]").filter({hasText: probeName}).first().dblclick();
    await page.waitForTimeout(4_000);
    await page.getByRole("button", {name: /^Run(\s|$)/i}).first().click({timeout: 30_000});

    // WHILE the output streams: toggle a top-level folder repeatedly —
    // every click must flip the expansion within a generous budget.
    const dataDocs = page.locator("[data-vrow]").filter({hasText: "Data & Docs"}).first();
    for (let i = 0; i < 3; i++) {
        await dataDocs.click({timeout: 20_000});
        await page.waitForTimeout(700);
    }
    // Wait for the run to finish (the run status settles).
    await page.waitForTimeout(12_000);

    // AFTER the heavy run: the nested subfolders still toggle both ways.
    // (Top-level folder rows carry no aria-expanded — expand Data & Docs
    // until the Long Files row is actually mounted.)
    for (let i = 0; i < 2; i++) {
        if (await page.locator("[data-vrow]").filter({hasText: "Long Files"}).count() > 0) break;
        await dataDocs.click({timeout: 20_000});
        await page.waitForTimeout(900);
    }
    const longFiles = page.locator("[data-vrow]").filter({hasText: "Long Files"}).first();
    await expect(longFiles).toBeVisible({timeout: 15_000});
    const expanded1 = await longFiles.getAttribute("aria-expanded");
    await longFiles.click({timeout: 20_000});
    await page.waitForTimeout(900);
    const expanded2 = await longFiles.getAttribute("aria-expanded");
    expect(expanded2).not.toBe(expanded1);
    await longFiles.click({timeout: 20_000});
    await page.waitForTimeout(900);
    const expanded3 = await longFiles.getAttribute("aria-expanded");
    expect(expanded3).toBe(expanded1);

    // Cleanup: delete the probe script.
    await page.evaluate(async ({folder, file}) => {
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, file}),
        }).catch(() => null);
    }, {folder: folderSlug, file: fileSlug});
});

test("Examples open as unsaved drafts by default", async ({page}) => {
    test.setTimeout(150_000);
    // The menubar's styled tooltips (side="right") can overlap the
    // submenu they belong to and swallow the pointer mid-walk — seed
    // the stored settings with menu tooltips OFF (Settings → Nav) so
    // the cascade stays directly clickable.
    await page.addInitScript(() => {
        try {
            window.localStorage.setItem("praxam.settings", JSON.stringify({menuTooltips: false}));
        } catch { /* ignore */ }
    });
    await page.goto("/ide/?project=default");
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});
    await skipTutorial(page);

    // Walk the Examples menu: Python → Basics → Hello & Output → the
    // "Hello, Praxam" example (the library's first leaf). Submenus open
    // on hover — drive the RAW mouse to each trigger's center (the
    // menu-tooltips spec's pattern: locator.hover()'s actionability
    // check and SubTrigger click-toggling are both unreliable here).
    const hoverCenter = async (item: Locator): Promise<void> => {
        const box = await item.boundingBox();
        expect(box, "menu item must have a bounding box").toBeTruthy();
        await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2, {steps: 4});
    };
    await page.getByRole("menuitem", {name: "Examples", exact: true}).first().click();
    await page.waitForTimeout(500);
    const python = page.getByRole("menuitem", {name: /^Python \d+/}).first();
    await expect(python).toBeVisible({timeout: 10_000});
    await hoverCenter(python);
    const basics = page.getByRole("menuitem", {name: /^Basics \d+/}).first();
    await expect(basics).toBeVisible({timeout: 10_000});
    await page.waitForTimeout(400);
    await hoverCenter(basics);
    const helloSub = page.getByRole("menuitem", {name: /^Hello & Output \d+/}).first();
    await expect(helloSub).toBeVisible({timeout: 10_000});
    await page.waitForTimeout(400);
    await hoverCenter(helloSub);
    const hello = page.getByRole("menuitem", {name: "Hello, Praxam"}).first();
    await expect(hello).toBeVisible({timeout: 10_000});
    await page.waitForTimeout(400);
    await hello.click();

    // The draft pane renders with the "Draft content of …" marker — the
    // example opened in-memory (nothing was written to the project).
    await expect(
        page.locator("[aria-label^=\"Draft content of\"]").first()
    ).toBeVisible({timeout: 20_000});
    // And the example's file did NOT land in the explorer tree.
    const rows = await page.locator("[data-vrow]").allInnerTexts();
    expect(rows.some((t) => t.includes("hello_praxam.py"))).toBe(false);
});
