/**
 * non-python-buffer-restore.spec.ts — the CRASH-RECOVERY contract for
 * every editor that is NOT the Python CodeViewer.
 *
 * The 0.5.0 pre-publication sweep gave the FileViewer the same
 * imperative session hooks the CodeViewer always had (getEditState /
 * restoreEditState): unsaved edits in a .txt/.css/.json/.sql file now
 * survive a hard reload the SAME way Python edits always did. This spec
 * pins the whole loop against the real UI:
 *   1. a scratch text file is created through the file API;
 *   2. it is opened, switched to edit mode, and given a distinctive
 *      unsaved edit;
 *   3. the page RELOADS (the workspace session auto-restores by
 *      default — the same contract final-fixes.spec.ts pins);
 *   4. the file re-opens WITH the recovered buffer (edit mode, the
 *      typed text present) and the restore notice names the file.
 *
 * The LIVE-session-wins guard (a file the user starts re-typing in
 * before the restore lands keeps THEIR buffer) is a code-path guard
 * pinned by the restore ordering, not by this spec — the restore here
 * always lands on an untouched editor.
 */
import {expect, test, type Locator, type Page} from "@playwright/test";

/** Dismiss the first-launch tutorial overlay if it appears. */
async function skipTutorial(page: Page): Promise<void> {
    const skip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await skip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
    if (await skip.isVisible()) {
        await skip.click();
        await page.waitForTimeout(500);
    }
}

/** base64url slug of a folder / file name (lib/scripts.ts contract). */
async function slugOf(page: Page, name: string): Promise<string> {
    return page.evaluate((n) => btoa(n).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), name);
}

/** (Re)create a scratch probe file in Getting Started (self-healing:
 * a leftover from a failed earlier run is deleted first). */
async function createProbeFile(page: Page, name: string, content: string): Promise<void> {
    const folderSlug = await slugOf(page, "Getting Started");
    const fileSlug = await slugOf(page, name);
    await page.evaluate(async ({folder, slug, name: n, content: c}) => {
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, file: slug}),
        }).catch(() => null);
        await fetch("/api/file-create", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, fileName: n, content: c}),
        }).catch(() => null);
        // The tree refresh: wait until the listing actually carries the
        // new file (the watcher coalesces), then nudge the explorer.
        const deadline = Date.now() + 15_000;
        for (;;) {
            const res = await fetch("/api/folders");
            const data = await res.json();
            const found = (data.folders ?? []).some(
                (f) => f.slug === folder && (f.files ?? []).some((x) => x.name === n)
            );
            if (found || Date.now() > deadline) break;
            await new Promise((r) => setTimeout(r, 1_500));
        }
    }, {folder: folderSlug, slug: fileSlug, name, content});
    await page.evaluate(() => {
        window.dispatchEvent(new CustomEvent("praxam:refresh-folders"));
    }, undefined);
}

/** Open a probe file's row in the tree via the filter box. */
async function openProbeRow(page: Page, name: string): Promise<void> {
    const filterBox = page.getByRole("textbox", {name: /Filter folders/}).first();
    const fileRow = page.locator("[data-vrow]").filter({hasText: name}).first();
    await filterBox.fill(name);
    for (let attempt = 0; !(await fileRow.isVisible()) && attempt < 5; attempt++) {
        await page.evaluate(() => {
            window.dispatchEvent(new CustomEvent("praxam:refresh-folders"));
        }, undefined);
        await fileRow.waitFor({state: "visible", timeout: 2_500}).catch(() => null);
    }
    await fileRow.waitFor({state: "visible", timeout: 15_000});
    await fileRow.click();
    await page.waitForTimeout(1_200);
    await filterBox.fill("");
}

/** Enter the file's edit mode and return the editor's textarea. */
async function enterEditMode(page: Page): Promise<Locator> {
    await page.getByRole("button", {name: "Edit", exact: true}).first().click();
    await page.waitForTimeout(600);
    const editor = page.locator("textarea").filter({visible: true}).first();
    await expect(editor).toBeVisible({timeout: 10_000});
    await editor.focus();
    return editor;
}

const PROBE_NAME = "SessionRestoreProbe.txt";
const PROBE_BASE = "line one — the disk copy\nline two\n";
const PROBE_EDIT = "EDITED-UNSAVED-MARKER";

test("an unsaved NON-Python buffer survives a reload and restores with a notice", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    // 1. A scratch text file with known content.
    await createProbeFile(page, PROBE_NAME, PROBE_BASE);
    await openProbeRow(page, PROBE_NAME);

    // 2. Edit mode + an unsaved edit.
    const editor = await enterEditMode(page);
    await editor.fill(PROBE_BASE + PROBE_EDIT + "\n");
    // Let the 4 s capture tick persist the dirty buffer (the same
    // snapshot the beforeunload flush writes synchronously).
    await page.waitForTimeout(5_000);

    // 3. RELOAD through the app's DETERMINISTIC restore path: switch the
    //    session-restore mode to "ask" (Settings → Nav — the same
    //    mode final-fixes.spec.ts drives) so the reload lands on the
    //    welcome card, then click the card's own "Reopen last session"
    //    button. The AUTO path ("Restore automatically", the default)
    //    rides a launch-time project fetch whose timing is pinned by
    //    final-fixes.spec.ts's session test — here the deterministic
    //    affordance exercises the same restore listener without the
    //    race.
    await page.evaluate(() => {
        window.localStorage.setItem(
            "praxam.settings",
            JSON.stringify({...JSON.parse(window.localStorage.getItem("praxam.settings") ?? "{}"), sessionRestore: "ask"})
        );
    });
    await page.goto("/ide/");
    // The WELCOME heading (the sidebar's "No file open" span carries the
    // same words — the heading is the unambiguous one).
    await expect(page.getByRole("heading", {name: "No file open"})).toBeVisible({timeout: 30_000});
    const reopen = page.getByRole("button", {name: /Reopen last session/});
    await reopen.waitFor({state: "visible", timeout: 20_000});
    await reopen.click();

    // 4. The file re-opens with the RECOVERED buffer: the restore notice
    //    names the file and the typed marker is present in the live
    //    textarea (the restore enters edit mode). The toast TITLE is
    //    matched (the notification center's aria-live echo carries the
    //    same words — a bare getByText resolves to both).
    const restoredMarker = page.locator("textarea").filter({visible: true}).first();
    await expect(restoredMarker).toBeVisible({timeout: 20_000});
    await expect(page.getByText("Unsaved edits restored", {exact: true})).toBeVisible({timeout: 20_000});
    await expect(page.getByText(PROBE_NAME, {exact: false}).first()).toBeVisible({timeout: 20_000});
    await expect
        .poll(async () => restoredMarker.inputValue(), {timeout: 20_000})
        .toContain(PROBE_EDIT);

    // Cleanup: the probe file leaves the shipped tree (the same
    // teardown contract the other probe specs honor).
    const folderSlug = await slugOf(page, "Getting Started");
    const fileSlug = await slugOf(page, PROBE_NAME);
    await page.evaluate(async ({folder, slug}) => {
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, file: slug}),
        }).catch(() => null);
    }, {folder: folderSlug, slug: fileSlug});
});
