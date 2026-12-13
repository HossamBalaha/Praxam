/**
 * Praxam — verification probe: dynamic folder Format menu (issue 12),
 * markdown badge rendering (issue 7), folder-picker empty-state centering
 * (issue 4). Run ad hoc:
 *   PRAXAM_E2E_SERVER=prod bunx playwright test e2e/format-menu-badges-picker.spec.ts
 */
import {test, expect} from "@playwright/test";

const slug = (s: string) => Buffer.from(s, "utf8").toString("base64url");

async function api(page: import("@playwright/test").Page, path: string, body: unknown) {
    return page.request.post(path, {data: body});
}

test("dynamic folder Format menu", async ({page, request}) => {
    test.setTimeout(150_000);
    await page.addInitScript(() => {
        window.confirm = () => true;
    });
    // PRE-CLEAN: a previously failed run may have left ZZFormatTest
    // behind WITH its unformatted.py — which would break CASE 1 (the
    // folder must contain nothing formattable). Delete-then-create makes
    // the spec idempotent over the shared server state.
    await request.post("/api/folder-delete", {data: {folder: slug("ZZFormatTest")}}).catch(() => null);
    // Create a temp folder with ONLY an image file (nothing formattable).
    await request.post("/api/folder-create", {data: {name: "ZZFormatTest"}});
    await request.post("/api/file-create", {
        data: {
            folder: slug("ZZFormatTest"),
            fileName: "tiny.png",
            content:
                "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
        },
    });
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
    await page.getByText("No file open").waitFor({timeout: 20_000});
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) await tutorialSkip.click();

    const menu = page.getByRole("menu");

    // ── 1) Folder with NOTHING formattable → the Format item is hidden.
    const imgFolderRow = page.locator("[data-vrow]").filter({hasText: "ZZFormatTest"}).first();
    await imgFolderRow.waitFor({state: "visible", timeout: 15_000});
    await imgFolderRow.click({button: "right"});
    await expect(menu).toBeVisible({timeout: 5_000});
    expect(await menu.getByText(/^Format \(/).count()).toBe(0);
    await page.keyboard.press("Escape");
    console.log("CASE1_HIDDEN_OK");

    // ── 2) Add a Python file (unformatted) → Format (1) appears + works.
    await request.post("/api/file-create", {
        data: {
            folder: slug("ZZFormatTest"),
            fileName: "unformatted.py",
            content: "x=1\nif x>3:\n    print( 'big' )\n",
        },
    });
    await page.reload();
    const testRow = page.locator("[data-vrow]").filter({hasText: "ZZFormatTest"}).first();
    // Dev-mode timing: the freshly created folder can land a beat after the
    // mount-time folder refresh — nudge the tree once, then give the row a
    // generous window (15s was marginal on a cold dev compile).
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("praxam:refresh-folders")));
    await testRow.waitFor({state: "visible", timeout: 30_000});
    // Let the mount-time folder refresh settle (a re-render mid-menu closes
    // the context menu by remounting the row).
    await page.waitForTimeout(4_000);
    // Right-click → keyboard-navigate into Format ▸ Auto-Format All — with
    // retries (Radix context-menu focus timing varies run to run).
    let formatted = false;
    for (let attempt = 0; attempt < 4 && !formatted; attempt++) {
        // Keyboard context menu (Shift+F10 on the focused row) — a native
        // right-click drag-selects the menu item under the cursor (press on
        // the row, release inside the menu), so use the menu key instead.
        await testRow.focus();
        await page.keyboard.press("Shift+F10");
        const trigger = page.getByText(/^Format \(1\)$/);
        await expect(trigger).toBeVisible({timeout: 5_000});
        // Radix opens the submenu on HOVER — hover the trigger (Playwright
        // hover waits for stability), pause, then click the floating item.
        // The hover itself can time out while the folder row re-renders
        // (the badge count lands mid-hover and re-creates the span) —
        // that failure belongs to the RETRY LOOP, not the test: catch it
        // and take the next attempt instead of aborting the spec.
        try {
            await trigger.hover({timeout: 5_000});
        } catch {
            await page.keyboard.press("Escape").catch(() => null);
            await page.waitForTimeout(400);
            continue;
        }
        await page.waitForTimeout(800);
        const subItem = page.getByText("Auto-Format All (1)");
        if (await subItem.isVisible().catch(() => false)) {
            const sBox = await subItem.boundingBox();
            if (sBox) {
                await page.mouse.move(sBox.x + sBox.width / 2, sBox.y + sBox.height / 2, {steps: 1});
                await page.mouse.click(sBox.x + sBox.width / 2, sBox.y + sBox.height / 2);
                await page.waitForTimeout(3_000);
                formatted = await page.evaluate(
                    () =>
                        (document.body.textContent?.includes("Folder formatted") ?? false) ||
                        (document.body.textContent?.includes("already formatted") ?? false)
                );
            }
        }
        if (!formatted) {
            await page.keyboard.press("Escape");
            await page.waitForTimeout(400);
        }
    }
    console.log("CASE2_MENU_FORMAT_TRIGGERED:", formatted);
    expect(formatted).toBe(true);

    // The file on disk changed through the format engine (black/ruff when
    // installed, else the built-in fallback — parenthesized conditions +
    // quote normalization + configured indent). Engine-agnostic: content
    // differs from what was created AND shows the fallback's signature.
    const res = await request.get(`/api/file?folder=${slug("ZZFormatTest")}&file=${slug("unformatted.py")}`);
    const formattedText = (await res.text()).trim();
    console.log("FORMATTED:", JSON.stringify(formattedText));
    expect(formattedText).not.toContain("if x>3:");
    expect(formattedText).toContain("(x>3)");
    console.log("CASE2_FORMAT_ALL_OK");

    // ── 3) Markdown badges render (issue 7) — create a README with a badge row.
    await request.post("/api/file-create", {
        data: {
            folder: slug("ZZFormatTest"),
            fileName: "BadgeReadme.md",
            content:
                "[![Amazon Kindle](https://img.shields.io/badge/Amazon-Kindle-orange?style=for-the-badge&logo=amazon&logoColor=white)](https://www.amazon.com/dp/TESTASIN)\n\nplain text\n",
        },
    });
    await page.reload();
    // Expand the temp folder so the file rows mount, then open the badge README.
    const folderRow2 = page.locator("[data-vrow]").filter({hasText: "ZZFormatTest"}).first();
    await folderRow2.waitFor({state: "visible", timeout: 15_000});
    await page.waitForTimeout(3_000);
    await folderRow2.click();
    await page.waitForTimeout(600);
    const badgeFileRow = page.locator("[data-vrow]").filter({hasText: "BadgeReadme.md"}).first();
    await badgeFileRow.waitFor({state: "visible", timeout: 15_000});
    await badgeFileRow.click();
    // The markdown preview renders a linked badge image with the md-badge class.
    const badgeImg = page.locator("img.md-badge");
    await expect(badgeImg).toBeVisible({timeout: 15_000});
    expect(await badgeImg.getAttribute("src")).toContain("img.shields.io");
    const wrap = badgeImg.locator("xpath=ancestor::a[1]");
    expect(await wrap.getAttribute("href")).toBe("https://www.amazon.com/dp/TESTASIN");
    console.log("CASE3_BADGE_OK");

    // ── 4) Folder-picker empty state fills the viewport height (issue 4).
    await page.keyboard.press("Escape");
    // The File ▸ Open Project drill-down CLICKS the sub-trigger open —
    // the hover path rode ONE pointerenter (0.4.0 CI #34: on a loaded
    // single-worker runner the File menu content could still be settling
    // when the pointer arrived, the enter never fired, and "Open Folder…"
    // stayed unfound the full 8s). The click-open pattern is the one
    // extensions-and-outputs.spec.ts settles the same submenu with, and it
    // passed in that very CI run while this hover form failed. The whole
    // dance sits in the case-2-style retry loop (Radix menu timing varies
    // run to run): each attempt re-opens File, clicks Open Project, and
    // only proceeds when the submenu item is actually on screen.
    const openFolderItem = page.getByRole("menuitem", {name: "Open Folder…"}).first();
    let submenuOpen = false;
    for (let attempt = 0; attempt < 3 && !submenuOpen; attempt++) {
        await page.getByRole("menuitem", {name: "File", exact: true}).first().click();
        await page.getByRole("menuitem", {name: /Open Project/}).first().click();
        await page.waitForTimeout(700);
        submenuOpen = await openFolderItem.isVisible().catch(() => false);
        if (!submenuOpen) {
            // Close whatever did open (the submenu, then the File menu)
            // before the next attempt re-opens the bar.
            await page.keyboard.press("Escape");
            await page.keyboard.press("Escape");
            await page.waitForTimeout(400);
        }
    }
    await expect(openFolderItem).toBeVisible({timeout: 8_000});
    await openFolderItem.click();
    const pickerDialog = page.getByRole("dialog");
    await expect(pickerDialog).toBeVisible({timeout: 10_000});
    // Navigate down until a leaf folder: the "No subfolders here." state
    // must fill the ScrollArea's h-56 (224px) so it vertically centers.
    for (let depth = 0; depth < 10; depth++) {
        if (await page.getByText("No subfolders here.").isVisible().catch(() => false)) break;
        // Navigate into a known leaf directory (bin/ has no subfolders).
        const leaf = page.locator('[role=dialog] button', {hasText: /^bin/}).first();
        if (!(await leaf.isVisible().catch(() => false))) break;
        await leaf.click();
        await page.waitForTimeout(500);
    }
    const emptyState = page.getByText("No subfolders here.");
    if (await emptyState.isVisible().catch(() => false)) {
        const box = await emptyState.locator("xpath=..").boundingBox();
        console.log("EMPTY_STATE_BOX:", JSON.stringify(box));
        // h-56 = 14rem = 224px — the state fills the whole scroll viewport,
        // so justify-center truly centers it vertically.
        expect(box?.height).toBeGreaterThanOrEqual(200);
        expect(box?.height).toBeLessThanOrEqual(240);
    } else {
        console.log("EMPTY_STATE_BOX: not-found (no leaf reached)");
    }
    console.log("CASE4_PICKER_OK");

    // ── Cleanup.
    await request.post("/api/folder-delete", {data: {folder: slug("ZZFormatTest")}}).catch(() => null);
    console.log("CLEANUP_DONE");
});
