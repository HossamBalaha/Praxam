/**
 * Praxam — editing regression spec: the FileViewer editor's
 * undo pipeline (markdown / text / json / yaml / sql / shell … — every
 * non-Python editable kind). Pins the four user-reported behaviors this
 * rebuilt:
 *
 *   1. ONE Ctrl+Z reverts ONE edit group — NOT a 30-keystroke-old
 *      checkpoint ("ctrl z return very old content"). Typing a word,
 *      pressing Enter and typing a second word takes exactly THREE
 *      undos to unwind, one group per press.
 *   2. The caret returns to the EARLIER location — where the undone
 *      group STARTED (captured by the textarea's beforeinput) — not
 *      "the next line beginning" and not one keystroke ahead.
 *   3. Fast typing right after Enter keeps every letter in order
 *      ("some letters are hidden … when i press enter, it
 *      hallucinate") — the caret placements are stale-guarded, so the
 *      frame-delayed Enter placement can never teleport the caret
 *      backward mid-burst and scramble the following characters.
 *   4. Switching files DROPS the undo history — Ctrl+Z in file B can
 *      never paste file A's buffer back in (the cross-file
 *      contamination behind the "hallucinate" sightings).
 *
 * Run ad hoc:
 *   PRAXAM_E2E_SERVER=prod bunx playwright test e2e/editor-undo-quality.spec.ts
 */
import {test, expect, type Page, type Locator} from "@playwright/test";

/** Dismiss the first-launch tutorial overlay if it appears. */
async function skipTutorial(page: Page): Promise<void> {
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(500);
    }
}

/** base64url slug of a folder / file name (lib/scripts.ts contract). */
async function slugOf(page: Page, name: string): Promise<string> {
    return page.evaluate((n) => btoa(n).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), name);
}

const PROBE_A = "EditorUndoA.txt";
const PROBE_B = "EditorUndoB.txt";
const CONTENT_A = "alpha\nbeta\n";
const CONTENT_B = "bbb\n";

/** (Re)create a scratch probe file in Getting Started (self-healing: a
 *  leftover from a failed earlier run is deleted first), then nudge
 *  the explorer to re-fetch — the create lands through the raw API, so
 *  the tree's listing would otherwise only notice it at the next
 *  watcher poll (the open-click loop raced that poll and flaked). */
async function createProbeFile(page: Page, name: string, content: string): Promise<void> {
    const folderSlug = await slugOf(page, "Getting Started");
    const fileSlug = await slugOf(page, name);
    await page.evaluate(async ({folder, file}) => {
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, file}),
        }).catch(() => null);
    }, {folder: folderSlug, file: fileSlug});
    await page.evaluate(async ({folder, name: n, content: c}) => {
        await fetch("/api/file-create", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, fileName: n, content: c}),
        }).catch(() => null);
    }, {folder: folderSlug, name, content});
    // The /api/folders listing has a 5 s TTL cache invalidated by the fs
    // watcher (which fires ~800 ms after the write, and can miss events) —
    // a fetch that lands inside the stale window returns the pre-create
    // listing. Poll the ROUTE until the response actually carries the
    // file (the cache expires after 5 s, so the poll converges within a
    // couple of iterations), and only then tell the explorer to re-render.
    await page.evaluate(async ({folder, probe}) => {
        const deadline = Date.now() + 20_000;
        for (;;) {
            const res = await fetch("/api/folders", {cache: "no-store"});
            const data = await res.json();
            const found = (data.folders ?? []).some(
                (f) => f.slug === folder && (f.files ?? []).some((x) => x.name === probe)
            );
            if (found || Date.now() > deadline) break;
            await new Promise((r) => setTimeout(r, 1_500));
        }
    }, {folder: folderSlug, probe: name});
    await page.evaluate(() => {
        window.dispatchEvent(new CustomEvent("praxam:refresh-folders"));
    }, undefined);
}

/** Open a probe file's row in the tree. The explorer's filter box
 *  narrows the tree to the file's row — deterministic at ANY tree size
 *  (a folder expand + scroll walk hit the windowed row list: rows deep
 *  in a large tree render outside the window and never "become
 *  visible"). The create helper dispatches `praxam:refresh-folders`,
 *  but a SILENT refresh COALESCES (1500 ms) with one that just
 *  completed — the page-boot refresh or a watcher echo can swallow it
 *  and leave the tree without the new row — so this helper re-dispatches
 *  past the coalescing window until the row materializes. */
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

/** The live caret offset of the editor's textarea. */
async function caretOf(editor: Locator): Promise<number> {
    return editor.evaluate((ta) => (ta as HTMLTextAreaElement).selectionStart);
}

/** Put the caret at the end of the buffer. */
async function caretToEnd(editor: Locator): Promise<void> {
    await editor.evaluate((ta) => {
        const el = ta as HTMLTextAreaElement;
        el.setSelectionRange(el.value.length, el.value.length);
    });
}

test("one Ctrl+Z reverts one edit group and the caret returns to the earlier location", async ({page}) => {
    test.setTimeout(90_000);
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    await createProbeFile(page, PROBE_A, CONTENT_A);
    await openProbeRow(page, PROBE_A);
    const editor = await enterEditMode(page);

    // Caret at end-of-buffer, then: type "gamma" · Enter · type "delta".
    await caretToEnd(editor);
    await editor.pressSequentially("gamma", {delay: 25});
    await page.waitForTimeout(400); // the completion debounce settles (no candidates for this buffer)
    await editor.press("Enter");
    await page.waitForTimeout(250);
    await editor.pressSequentially("delta", {delay: 25});
    await page.waitForTimeout(400);
    await expect(editor).toHaveValue("alpha\nbeta\ngamma\ndelta");

    // Ctrl+Z #1 — removes ONLY the typed "delta" (its own undo group; the
    // old 30-keystroke pacing jumped straight back past the Enter).
    await editor.press("Control+z");
    await page.waitForTimeout(400);
    await expect(editor).toHaveValue("alpha\nbeta\ngamma\n");
    // The caret sits where the "delta" group STARTED — the beginning of
    // line 4 (offset 17), not scrambled elsewhere.
    expect(await caretOf(editor)).toBe(17);

    // Ctrl+Z #2 — removes the Enter itself. The caret returns to where
    // Enter was PRESSED (right after "gamma", offset 16) — the "earlier
    // location", NOT the next line's beginning (17).
    await editor.press("Control+z");
    await page.waitForTimeout(400);
    await expect(editor).toHaveValue("alpha\nbeta\ngamma");
    expect(await caretOf(editor)).toBe(16);

    // Ctrl+Z #3 — removes the "gamma" burst; caret back at the burst's
    // start (end of the pristine buffer, offset 11).
    await editor.press("Control+z");
    await page.waitForTimeout(400);
    await expect(editor).toHaveValue(CONTENT_A);
    expect(await caretOf(editor)).toBe(11);

    // Ctrl+Shift+Z walks the groups BACK forward (redo is gated on the
    // redo stack, not the undo stack).
    await editor.press("Control+Shift+z");
    await page.waitForTimeout(400);
    await expect(editor).toHaveValue("alpha\nbeta\ngamma");
});

test("fast typing right after Enter keeps every letter in order", async ({page}) => {
    test.setTimeout(90_000);
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    await createProbeFile(page, PROBE_A, CONTENT_A);
    await openProbeRow(page, PROBE_A);
    const editor = await enterEditMode(page);

    // Enter immediately followed by a ZERO-delay burst — the exact race
    // that scrambled letters when the Enter caret placement fired one
    // frame late and yanked the caret backward mid-burst.
    await caretToEnd(editor);
    await editor.press("Enter");
    await editor.pressSequentially("abcdef", {delay: 0});
    await page.waitForTimeout(500);
    // Every letter present, in order, on the new line.
    await expect(editor).toHaveValue("alpha\nbeta\n\nabcdef");
    // The caret sits after the burst (offset 18) — the user's own typing
    // won the race; no teleport backward.
    expect(await caretOf(editor)).toBe(18);
});

test("switching files drops the undo history — no cross-file Ctrl+Z", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    // Create BOTH probes, edit A (leave it dirty), then switch to B
    // through the dirty guard's Discard & switch.
    await createProbeFile(page, PROBE_A, CONTENT_A);
    await createProbeFile(page, PROBE_B, CONTENT_B);
    await openProbeRow(page, PROBE_A);
    const editorA = await enterEditMode(page);
    await caretToEnd(editorA);
    await editorA.pressSequentially("zzz", {delay: 25});
    await page.waitForTimeout(400);
    await expect(editorA).toHaveValue("alpha\nbeta\nzzz");

    // Filter the tree down to B's row (deterministic at any tree size —
    // see openProbeRow) and re-dispatch the explorer refresh past the
    // coalescing window until the row materializes.
    const filterBox = page.getByRole("textbox", {name: /Filter folders/}).first();
    await filterBox.fill(PROBE_B);
    const rowB = page.locator("[data-vrow]").filter({hasText: PROBE_B}).first();
    for (let attempt = 0; !(await rowB.isVisible()) && attempt < 5; attempt++) {
        await page.evaluate(() => {
            window.dispatchEvent(new CustomEvent("praxam:refresh-folders"));
        }, undefined);
        await rowB.waitFor({state: "visible", timeout: 2_500}).catch(() => null);
    }
    await rowB.waitFor({state: "visible", timeout: 15_000});
    await rowB.click();
    // The dirty guard: Discard & switch.
    const discard = page.getByRole("button", {name: "Discard & switch"}).first();
    await discard.waitFor({state: "visible", timeout: 10_000});
    await discard.click();
    await page.waitForTimeout(1_200);

    // B is open in VIEW mode — enter its editor.
    const editorB = await enterEditMode(page);
    await expect(editorB).toHaveValue(CONTENT_B);

    // Ctrl+Z in B must do NOTHING to the buffer — the old stacks
    // survived the switch and could paste A's text into B.
    await editorB.press("Control+z");
    await page.waitForTimeout(400);
    await expect(editorB).toHaveValue(CONTENT_B);
    // A couple more presses — still stable.
    await editorB.press("Control+z");
    await editorB.press("Control+z");
    await page.waitForTimeout(300);
    await expect(editorB).toHaveValue(CONTENT_B);
});

test("Ctrl+Z past an exhausted stack is a no-op — the native undo never fires", async ({page}) => {
    test.setTimeout(90_000);
    await page.goto("/ide/?project=default"); // start-unloaded: load the default project explicitly
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    await createProbeFile(page, PROBE_A, CONTENT_A);
    await openProbeRow(page, PROBE_A);
    const editor = await enterEditMode(page);

    // One typing burst → ONE undo group. Undo it: the buffer is back to
    // the pristine content and the snapshot stack is EMPTY.
    await caretToEnd(editor);
    await editor.pressSequentially("gamma", {delay: 25});
    await page.waitForTimeout(400);
    await expect(editor).toHaveValue("alpha\nbeta\ngamma");
    await editor.press("Control+z");
    await page.waitForTimeout(400);
    await expect(editor).toHaveValue(CONTENT_A);

    // Hammer Ctrl+Z well past the exhausted stack (the
    // "multiple Ctrl+Z hallucinate" fix): the keystroke is ALWAYS
    // consumed — the browser's native undo (whose queue can remember
    // states from before the snapshot stack was reset) must NEVER fire,
    // and no ghost snapshot may be pushed for a "restoration" that
    // never happened.
    for (let i = 0; i < 5; i++) {
        await editor.press("Control+z");
        await page.waitForTimeout(120);
    }
    await expect(editor).toHaveValue(CONTENT_A);

    // A redo afterwards restores the ONE legitimately-undone group — the
    // redo stack holds the REAL timeline (the pre-fix native-undo leak
    // let PHANTOM states in instead, which is what this spec pins
    // against). Redoing past ITS exhaustion is equally inert: exactly
    // the one undone group returns, nothing older.
    await editor.press("Control+y");
    await page.waitForTimeout(300);
    await expect(editor).toHaveValue("alpha\nbeta\ngamma");
    for (let i = 0; i < 3; i++) {
        await editor.press("Control+y");
        await page.waitForTimeout(120);
    }
    await expect(editor).toHaveValue("alpha\nbeta\ngamma");

    // And the editor still works afterwards: typing a fresh burst and
    // undoing it once behaves exactly like the first group did.
    await editor.press("Control+z");
    await page.waitForTimeout(400);
    await expect(editor).toHaveValue(CONTENT_A);
    await caretToEnd(editor);
    await editor.pressSequentially("zeta", {delay: 25});
    await page.waitForTimeout(400);
    await expect(editor).toHaveValue("alpha\nbeta\nzeta");
    await editor.press("Control+z");
    await page.waitForTimeout(400);
    await expect(editor).toHaveValue(CONTENT_A);
});
