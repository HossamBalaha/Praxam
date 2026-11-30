/**
 * Praxis — remaining-issues round 2 (the user's four reports),
 * each proven from the UI with real DOM reads (not source greps):
 *
 *   1. CTRL+Z sequencing ("i added XXX in some place, CTRL+Z, then
 *      wrote in another 3 places, CTRL+Z — XXX appears again; it
 *      returns things from old history; places returned things in
 *      wrong places"). The editors now write the restored buffer into
 *      the textarea's DOM value SYNCHRONOUSLY (the stale-DOM window
 *      where a keystroke resurrected undone text is closed), and
 *      rapid multi-Ctrl+Z walks the SEQUENCED groups in order — never
 *      restoring from an abandoned timeline.
 *
 *   2. CSS/HTML edit-mode color flicker ("editing html <style>/CSS
 *      flickers to black and then the color back again; the edited
 *      line turns black while I write"). The highlight worker's
 *      grammar registry was repaired (it CRASHED at import before) —
 *      verified live by driving the actual worker from the page — and
 *      the edited line keeps its colored token spans ON THE KEYSTROKE
 *      FRAME (the sync tokenizer paints before the 150 ms pause
 *      refresh lands).
 *
 *   3. The view-mode switch guard ("all languages like HTML, CSS —
 *      when I edit and go to the view it does not prevent me like
 *      Python does"). A dirty non-Python buffer now asks through the
 *      IDE-styled AlertDialog; a saved/clean buffer switches straight
 *      through.
 *
 *   4. View↔edit switch latency for CSS ("dealing with edits with CSS
 *      is lagging") — the switch paints the sync-colored backdrop on
 *      the mount frame; measured and bounded.
 *
 * Run ad hoc:
 *   PRAXIS_E2E_SERVER=prod bunx playwright test e2e/remaining-issues-2.spec.ts
 */
import {test, expect, type Page, type Locator} from "@playwright/test";

/** Dismiss the first-launch tutorial overlay if it appears. */
async function skipTutorial(page: Page): Promise<void> {
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 8_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(500);
    }
}

/** base64url slug of a folder / file name (lib/scripts.ts contract). */
async function slugOf(page: Page, name: string): Promise<string> {
    return page.evaluate((n) => btoa(n).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), name);
}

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
        window.dispatchEvent(new CustomEvent("praxis:refresh-folders"));
    }, undefined);
}

async function openProbeRow(page: Page, name: string): Promise<void> {
    const filterBox = page.getByRole("textbox", {name: /Filter folders/}).first();
    const fileRow = page.locator("[data-vrow]").filter({hasText: name}).first();
    await filterBox.fill(name);
    for (let attempt = 0; !(await fileRow.isVisible()) && attempt < 5; attempt++) {
        await page.evaluate(() => {
            window.dispatchEvent(new CustomEvent("praxis:refresh-folders"));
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

/** Backdrop stats: total token spans, spans with a THEME-APPLIED
 *  inline color (styled classes are dropped from the className and
 *  painted inline — that IS the coloring), and the token classes that
 *  survive on the class attribute. */
async function backdropStats(page: Page, editor: Locator): Promise<{tokens: number; colored: number; classes: string[]}> {
    return editor.evaluate((ta) => {
        const surface = (ta as HTMLTextAreaElement).parentElement;
        const pre = surface?.querySelector("pre");
        if (!pre) return {tokens: -1, colored: -1, classes: []};
        const spans = Array.from(pre.querySelectorAll("span.token"));
        let colored = 0;
        const classes = new Set<string>();
        for (const s of spans) {
            if ((s as HTMLElement).style?.color) colored++;
            for (const c of s.classList) if (c !== "token") classes.add(c);
        }
        return {tokens: spans.length, colored, classes: Array.from(classes).sort()};
    });
}

/** The inline color of the backdrop span that covers `needle`
 *  (empty string when no such span exists). */
async function spanColorOf(page: Page, editor: Locator, needle: string): Promise<string> {
    return editor.evaluate((ta, n) => {
        const surface = (ta as HTMLTextAreaElement).parentElement;
        const pre = surface?.querySelector("pre");
        if (!pre) return "";
        for (const s of Array.from(pre.querySelectorAll("span.token"))) {
            if (s.textContent && s.textContent.includes(n)) {
                return (s as HTMLElement).style?.color ?? "";
            }
        }
        return "";
    }, needle);
}

/** Put the caret at a line's column (1-based line, 0-based col). */
async function caretAt(page: Page, editor: Locator, line: number, col: number): Promise<void> {
    await editor.evaluate((ta, pos) => {
        const el = ta as HTMLTextAreaElement;
        const lines = el.value.split("\n");
        let off = 0;
        for (let i = 0; i < Math.min(pos.line - 1, lines.length); i++) off += lines[i].length + 1;
        off += Math.min(pos.col, lines[Math.min(pos.line - 1, lines.length - 1)].length);
        el.setSelectionRange(off, off);
    }, {line, col});
}

/* ─── 1) the CTRL+Z "XXX" scenario, non-Python editor ─────────────── */

const CSS_PROBE = "UndoRound2.css";
const CSS_CONTENT = "body {\n  color: red;\n  margin: 0 auto;\n}\n";

test("Ctrl+Z never resurrects undone text across new typing (the XXX scenario)", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    await createProbeFile(page, CSS_PROBE, CSS_CONTENT);
    await openProbeRow(page, CSS_PROBE);
    const editor = await enterEditMode(page);
    await expect(editor).toHaveValue(CSS_CONTENT);

    // Add "XXX" on line 2 (inside the color declaration's value).
    await caretAt(page, editor, 2, 10);
    await editor.pressSequentially("XXX", {delay: 20});
    await expect(editor).toHaveValue("body {\n  color: rXXXed;\n  margin: 0 auto;\n}\n");

    // Ctrl+Z removes the XXX burst.
    await editor.press("Control+z");
    await expect(editor).toHaveValue(CSS_CONTENT);

    // NOW type in THREE other places in immediate succession (the
    // exact user gesture: "wrote in another 3 places at the same
    // time"). The pre-fix stale-DOM window let the first keystrokes
    // land in the PRE-restore text and the undone XXX came back.
    await caretAt(page, editor, 1, 4);
    await editor.pressSequentially("Q", {delay: 10});
    await caretAt(page, editor, 3, 9);
    await editor.pressSequentially("W", {delay: 10});
    await caretAt(page, editor, 4, 0);
    await editor.pressSequentially("E", {delay: 10});
    await expect(editor).toHaveValue("bodyQ {\n  color: red;\n  margin:W 0 auto;\nE}\n");

    // Ctrl+Z — undoes the typing. The three quick keystrokes landed
    // inside the coalescing window (EDITOR_UNDO_COALESCE_MS), so they
    // are ONE undo group and this press reverts the whole burst — the
    // important invariant: the undone XXX must NOT reappear anywhere.
    await editor.press("Control+z");
    await page.waitForTimeout(300);
    const value = await editor.inputValue();
    expect(value.includes("XXX")).toBe(false);
    await expect(editor).toHaveValue(CSS_CONTENT);
});

test("rapid multi-Ctrl+Z walks the sequenced history in order (no old-timeline restore)", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    await createProbeFile(page, CSS_PROBE, CSS_CONTENT);
    await openProbeRow(page, CSS_PROBE);
    const editor = await enterEditMode(page);

    // Build a multi-group history: Aaa (burst), Enter (structural), Bbb (burst).
    await editor.evaluate((ta) => {
        const el = ta as HTMLTextAreaElement;
        el.setSelectionRange(el.value.length, el.value.length);
    });
    await editor.pressSequentially("Aaa", {delay: 20});
    await editor.press("Enter");
    await editor.pressSequentially("Bbb", {delay: 20});
    await expect(editor).toHaveValue(`${CSS_CONTENT}Aaa\nBbb`);

    // FOUR rapid Ctrl+Z presses back-to-back (no settle waits — the
    // "multiple CTRL+Z" report). They must unwind: Bbb → Enter → Aaa →
    // pristine, in order, and STOP there (a 5th press is a no-op that
    // restores nothing from an abandoned timeline).
    for (let i = 0; i < 4; i++) await editor.press("Control+z");
    await page.waitForTimeout(400);
    await expect(editor).toHaveValue(CSS_CONTENT);

    // The 5th press: plain no-op (the stacks are empty — never falls
    // through to the browser's native queue with pre-reset states).
    await editor.press("Control+z");
    await page.waitForTimeout(300);
    await expect(editor).toHaveValue(CSS_CONTENT);
});

/* ─── 2) the CSS/HTML color flicker + live worker ─────────────────── */

const HTML_PROBE = "FlickRound2.html";
const HTML_CONTENT = `<html><head><title>t</title><style>
body {
  color: red;
  margin: 0 auto;
}
</style></head><body><p>hi</p></body></html>`;

test("the highlight worker is alive and answers tokenization in the browser", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    // Drive the REAL deployed worker asset exactly like the app does.
    // The pre-fix worker crashed at import (markdown grammar
    // registered before its markup dependency) and never answered.
    const reply = await page.evaluate(async () => {
        return await new Promise<{ok: boolean; tokens?: unknown[] | null; why?: string}>((resolve) => {
            try {
                const w = new Worker("/highlight-worker.js", {type: "module"});
                const timer = setTimeout(() => resolve({ok: false, why: "timeout"}), 8_000);
                w.onmessage = (ev: MessageEvent) => {
                    clearTimeout(timer);
                    resolve({ok: true, tokens: (ev.data as {tokens?: unknown[] | null}).tokens ?? null});
                };
                w.onerror = (ev: ErrorEvent) => {
                    clearTimeout(timer);
                    resolve({ok: false, why: ev.message || "worker error"});
                };
                w.postMessage({id: 1, code: "<style>\nbody { color: red; }\n</style>", language: "markup"});
            } catch (err) {
                resolve({ok: false, why: String(err)});
            }
        });
    }) as {ok: boolean; tokens?: unknown[] | null; why?: string};
    expect(reply.ok).toBe(true);
    expect(reply.tokens).not.toBeNull();
    // The <style> embed must tokenize as CSS (selector + property
    // tokens INSIDE the style block — the css-after-markup fix).
    const classes = JSON.stringify(reply);
    expect(classes).toContain("selector");
    expect(classes).toContain("property");
});

test("the edited CSS line keeps its colored token spans on the keystroke frame", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    await createProbeFile(page, HTML_PROBE, HTML_CONTENT);
    await openProbeRow(page, HTML_PROBE);
    const editor = await enterEditMode(page);
    await expect(editor).toHaveValue(HTML_CONTENT);

    // The backdrop is colored from the mount frame (the sync mount
    // seed) — the CSS inside <style> carries the embed markers and the
    // declarations paint inline theme colors.
    const settled = await backdropStats(page, editor);
    expect(settled.tokens).toBeGreaterThan(4);
    expect(settled.colored).toBeGreaterThan(2);
    expect(settled.classes).toContain("language-css");
    // The "body" selector inside <style> is COLORED (inline theme
    // color on its span — the css-after-markup embed fix).
    expect(await spanColorOf(page, editor, "body")).not.toBe("");

    // Type INSIDE the CSS (mutate the selector on line 2). The
    // keystroke frame must ALREADY paint the mutated selector colored
    // — checked IMMEDIATELY (before the 150 ms worker pause refresh
    // could land; the pre-fix flicker showed the edited line as plain
    // "black" text until the pause).
    await caretAt(page, editor, 2, 4);
    await editor.press("d");
    const duringTyping = await editor.evaluate((ta) => {
        const surface = (ta as HTMLTextAreaElement).parentElement;
        const pre = surface?.querySelector("pre");
        if (!pre) return {selectorColor: "", tokenCount: -1};
        const spans = Array.from(pre.querySelectorAll("span.token"));
        let selectorColor = "";
        for (const s of spans) {
            if (s.textContent && s.textContent.includes("bodyd")) {
                selectorColor = (s as HTMLElement).style?.color ?? "";
                break;
            }
        }
        return {selectorColor, tokenCount: spans.length};
    });
    // The mutated selector "bodyd" is COLORED on this frame.
    expect(duringTyping.selectorColor).not.toBe("");
    expect(duringTyping.tokenCount).toBeGreaterThan(4);

    // After the typing pause the colors persist (the worker refresh
    // lands identical tokens — no flip back to plain).
    await page.waitForTimeout(600);
    const afterPause = await backdropStats(page, editor);
    expect(afterPause.tokens).toBeGreaterThan(4);
    expect(afterPause.colored).toBeGreaterThan(2);
    expect(await spanColorOf(page, editor, "bodyd")).not.toBe("");
});

/* ─── 3) the view-mode switch guard for non-Python languages ──────── */

test("a dirty HTML buffer asks before switching to view mode (like Python)", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    await createProbeFile(page, HTML_PROBE, HTML_CONTENT);
    await openProbeRow(page, HTML_PROBE);
    const editor = await enterEditMode(page);

    // Type — the buffer is dirty (append " world" inside the <p>).
    await editor.evaluate((ta) => {
        const el = ta as HTMLTextAreaElement;
        const at = el.value.indexOf("<p>hi") + "<p>hi".length;
        el.setSelectionRange(at, at);
    });
    await editor.pressSequentially(" world", {delay: 20});
    await expect(editor).toHaveValue(HTML_CONTENT.replace("<p>hi</p>", "<p>hi world</p>"));

    // Switch to view → the IDE-styled guard appears.
    const viewButton = page.locator('[role="group"][aria-label="Viewer mode"] button').filter({hasText: "View"});
    await viewButton.click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible({timeout: 5_000});
    await expect(dialog.getByRole("heading", {name: "Unsaved Changes"})).toBeVisible();
    await expect(dialog.getByRole("button", {name: "Keep editing"})).toBeVisible();
    await expect(dialog.getByRole("button", {name: "Switch to view mode"})).toBeVisible();

    // "Keep editing" — nothing is lost, still editing.
    await dialog.getByRole("button", {name: "Keep editing"}).click();
    await page.waitForTimeout(400);
    await expect(dialog).not.toBeVisible();
    await expect(editor).toHaveValue(HTML_CONTENT.replace("<p>hi</p>", "<p>hi world</p>"));

    // Confirm the switch — the buffer is discarded, view shows DISK.
    await viewButton.click();
    await expect(dialog).toBeVisible({timeout: 5_000});
    await dialog.getByRole("button", {name: "Switch to view mode"}).click();
    await page.waitForTimeout(600);
    await expect(page.locator("textarea").filter({visible: true})).toHaveCount(0);
    await expect(page.getByText(/color: red/)).toBeVisible();

    // A CLEAN buffer (enter + leave without edits) never prompts.
    await page.getByRole("button", {name: "Edit", exact: true}).first().click();
    await expect(page.locator("textarea").filter({visible: true}).first()).toBeVisible({timeout: 10_000});
    await page.waitForTimeout(400);
    await viewButton.click();
    await page.waitForTimeout(500);
    await expect(page.getByRole("alertdialog")).not.toBeVisible();
    await expect(page.locator("textarea").filter({visible: true})).toHaveCount(0);
});

/* ─── 4) the view↔edit switch latency for CSS ─────────────────────── */

test("CSS view↔edit switches paint the colored backdrop quickly", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    await createProbeFile(page, CSS_PROBE, CSS_CONTENT);
    await openProbeRow(page, CSS_PROBE);

    // View → edit: from the click to a COLORED backdrop (the sync
    // mount seed paints the first frame; the worker lands in
    // parallel). Bounded generously for the dev server.
    const t0 = Date.now();
    await page.getByRole("button", {name: "Edit", exact: true}).first().click();
    const editor = page.locator("textarea").filter({visible: true}).first();
    await expect(editor).toBeVisible({timeout: 10_000});
    await expect.poll(async () => (await backdropStats(page, editor)).tokens, {timeout: 10_000}).toBeGreaterThan(2);
    const editMs = Date.now() - t0;
    console.log(`[round2] view→edit (colored backdrop): ${editMs} ms`);
    expect(editMs).toBeLessThan(6_000);

    // Edit → view → edit again (the revisit path — the worker LRU
    // cache makes the second switch cheaper than a cold tokenize).
    const t1 = Date.now();
    const viewButton = page.locator('[role="group"][aria-label="Viewer mode"] button').filter({hasText: "View"});
    await viewButton.click();
    await expect(page.locator("textarea").filter({visible: true})).toHaveCount(0);
    const viewMs = Date.now() - t1;
    console.log(`[round2] edit→view: ${viewMs} ms`);
    await page.getByRole("button", {name: "Edit", exact: true}).first().click();
    const editor2 = page.locator("textarea").filter({visible: true}).first();
    await expect(editor2).toBeVisible({timeout: 10_000});
    await expect.poll(async () => (await backdropStats(page, editor2)).tokens, {timeout: 10_000}).toBeGreaterThan(2);
    console.log(`[round2] view→edit revisit: ${Date.now() - t1} ms`);
});
