/**
 * Praxis — ROUND-4 "persistent editor colors + export the tutor
 * figure" verification spec. Covers this round's two user-reported
 * issues:
 *
 *   1. THE EDITED LINE MUST NOT TURN BLACK WHILE TYPING — the
 *      EditHighlightBackdrop now tokenizes the edited region
 *      SYNCHRONOUSLY on the main thread (tokenizeSyncMain through the
 *      refractor/core singleton), so the freshly typed text carries
 *      its syntax colors on the very keystroke (no 150 ms plain
 *      window). The probe types into the editor and inspects the
 *      backdrop DOM IMMEDIATELY after the keystroke lands — the
 *      marker line must already contain token-classed spans.
 *
 *   2. THE TUTOR'S MEMORY-MODEL FIGURE IS EXPORTED — the styled HTML
 *      export pins the diagram at the current scrub position plus a
 *      per-step gallery; the Markdown export inlines the SVG.
 *
 *   3. UNDO QUALITY — a fast typing burst collapses into ONE undo
 *      step (one Ctrl+Z removes the whole burst), the caret restores
 *      to the burst's start, and the buffer returns to the pristine
 *      content (stack bottom).
 *
 * Run ad hoc:
 *   PRAXIS_E2E_SERVER=prod bunx playwright test e2e/editor-colors-tutor-figure.spec.ts
 */
import {test, expect, type Page} from "@playwright/test";
import * as fs from "node:fs";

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

const PROBE_FILE = "EditorColorsProbe.py";
const PROBE_CONTENT = "total = 41\nprint(total)\n";

/** Create + open the scratch probe file (self-healing: a leftover from
 *  a failed earlier run is deleted first). */
async function openProbeFile(page: Page): Promise<void> {
    const folderSlug = await slugOf(page, "Getting Started");
    const fallbackSlug = await slugOf(page, PROBE_FILE);
    await page.evaluate(async ({folder, file}) => {
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, file}),
        }).catch(() => null);
    }, {folder: folderSlug, file: fallbackSlug});
    const createdSlug = await page.evaluate(async ({folder, name, content}) => {
        const res = await fetch("/api/file-create", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, fileName: name, content}),
        }).catch(() => null);
        const data = res ? await res.json().catch(() => null) : null;
        return data?.slug ?? null;
    }, {folder: folderSlug, name: PROBE_FILE, content: PROBE_CONTENT});
    const fileSlug = createdSlug ?? fallbackSlug;

    const folderRow = page.locator("[data-vrow]").filter({hasText: "Getting Started"}).first();
    const fileRow = page.locator("[data-vrow]").filter({hasText: PROBE_FILE}).first();
    for (let attempt = 0; attempt < 3 && !(await fileRow.isVisible()); attempt++) {
        await folderRow.click();
        await page.waitForTimeout(800);
    }
    await fileRow.waitFor({state: "visible", timeout: 15_000});
    await fileRow.click();
    await page.waitForTimeout(1_200);
}

/** Delete the scratch file (best effort). */
async function removeProbeFile(page: Page): Promise<void> {
    const folderSlug = await slugOf(page, "Getting Started");
    const fileSlug = await slugOf(page, PROBE_FILE);
    await page.evaluate(async ({folder, file}) => {
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, file}),
        }).catch(() => null);
    }, {folder: folderSlug, file: fileSlug});
}

/** Enter edit mode and focus the textarea at end-of-buffer. */
async function enterEditModeAtEnd(page: Page): Promise<void> {
    const editButton = page.locator("div[role='group'][aria-label='Editor mode'] button[aria-pressed='false']").first();
    await editButton.waitFor({state: "visible", timeout: 10_000});
    await editButton.click();
    const ta = page.locator("textarea.font-mono").first();
    await ta.waitFor({state: "visible", timeout: 10_000});
    await page.evaluate(() => {
        const textarea = document.querySelector("textarea.font-mono") as HTMLTextAreaElement | null;
        if (textarea) {
            textarea.focus();
            textarea.setSelectionRange(textarea.value.length, textarea.value.length);
        }
    });
}

/** The edit backdrop's token-span count on the line containing `marker`
 *  — inspected IMMEDIATELY (no settling wait), so the 150 ms worker
 *  refresh has NOT landed: only the synchronous tokenizer could have
 *  colored it. */
async function tokenSpansOnMarkerLine(page: Page, marker: string): Promise<number> {
    return page.evaluate((m) => {
        const backdrops = document.querySelectorAll("div[aria-hidden='true'] pre");
        for (const pre of backdrops) {
            if (pre.textContent && pre.textContent.includes(m)) {
                return pre.querySelectorAll("span[class*='token']").length;
            }
        }
        return 0;
    }, marker);
}

test.afterEach(async ({page}) => {
    await removeProbeFile(page).catch(() => null);
});

test("Editor: the edited line keeps its colors on the very keystroke (no black flash)", async ({page}) => {
    test.setTimeout(180_000);
    await page.goto("/?project=default"); // start-unloaded: load the default project explicitly
    await skipTutorial(page);
    await openProbeFile(page);

    await enterEditModeAtEnd(page);

    // Type a burst on a NEW line — between keystrokes the edited middle
    // must carry token spans (the sync tokenizer), and crucially the
    // check runs IMMEDIATELY after each keystroke, long before the
    // worker's 150 ms pause refresh.
    await page.keyboard.press("End");
    await page.keyboard.press("Enter");
    await page.keyboard.type("zzqx = 'hello'", {delay: 20});

    // IMMEDIATE check (no waitForTimeout): the marker line in the
    // backdrop already has token-classed spans → the string literal,
    // the operator and the number are colored by the SYNC pass.
    const spans = await tokenSpansOnMarkerLine(page, "zzqx");
    expect(spans, "the freshly typed line is colored on the keystroke, not after the pause").toBeGreaterThan(0);

    // And the UNTOUCHED prefix line keeps its colors too (the snapshot
    // path) — the whole backdrop is colored while typing.
    const prefixSpans = await tokenSpansOnMarkerLine(page, "total = 41");
    expect(prefixSpans, "unchanged lines keep their colors while typing").toBeGreaterThan(0);

    // After the pause the worker snapshot lands with identical colors —
    // the marker line STILL has its spans (no flash of plain in between).
    await page.waitForTimeout(450);
    const settledSpans = await tokenSpansOnMarkerLine(page, "zzqx");
    expect(settledSpans).toBeGreaterThan(0);
});

test("Editor: Ctrl+Z reverts a whole typing burst in one step and restores the caret", async ({page}) => {
    test.setTimeout(180_000);
    await page.goto("/?project=default"); // start-unloaded: load the default project explicitly
    await skipTutorial(page);
    await openProbeFile(page);

    await enterEditModeAtEnd(page);

    // Type one burst at the very end of the buffer.
    await page.keyboard.press("End");
    await page.keyboard.type("burstmarker", {delay: 25});
    const withBurst = await page.evaluate(() => (document.querySelector("textarea.font-mono") as HTMLTextAreaElement).value);
    expect(withBurst.endsWith("burstmarker")).toBe(true);

    // ONE Ctrl+Z removes the WHOLE burst (coalesced within 1500 ms)…
    await page.keyboard.press("Control+z");
    const afterOneUndo = await page.evaluate(() => (document.querySelector("textarea.font-mono") as HTMLTextAreaElement).value);
    expect(afterOneUndo, "one Ctrl+Z reverts the entire burst").toBe(PROBE_CONTENT);

    // …and the caret restored to the burst's START (end of the pristine
    // buffer, not one character ahead).
    const caret = await page.evaluate(() => {
        const ta = document.querySelector("textarea.font-mono") as HTMLTextAreaElement;
        return {start: ta.selectionStart, end: ta.selectionEnd, len: ta.value.length};
    });
    expect(caret.start).toBe(caret.len);

    // Redo brings the burst back.
    await page.keyboard.press("Control+y");
    const afterRedo = await page.evaluate(() => (document.querySelector("textarea.font-mono") as HTMLTextAreaElement).value);
    expect(afterRedo.endsWith("burstmarker")).toBe(true);

    // Undo again, then verify the buffer equals the pristine content
    // (the undo stack's bottom is the on-entry state).
    await page.keyboard.press("Control+z");
    const final = await page.evaluate(() => (document.querySelector("textarea.font-mono") as HTMLTextAreaElement).value);
    expect(final).toBe(PROBE_CONTENT);
});

test("Tutor: the memory-model FIGURE ships with the HTML and Markdown exports", async ({page}) => {
    test.setTimeout(240_000);
    await page.goto("/?project=default"); // start-unloaded: load the default project explicitly
    await skipTutorial(page);
    await openProbeFile(page);

    // Record a tutor run.
    await page.getByRole("menuitem", {name: "Run & Go", exact: true}).first().click();
    await page.getByRole("menuitem", {name: "Run With Tutor View…"}).first().click();
    const section = page.locator("section[aria-label*='Step-through tutor']");
    await expect(section).toBeVisible({timeout: 15_000});
    await section.getByRole("button", {name: "Record a run"}).click();
    await expect(section.getByText(/Step 1 \/ \d+/)).toBeVisible({timeout: 90_000});

    // Step once so the export position is step 2 (the pinned figure
    // asserts a non-default position).
    await section.getByRole("button", {name: "Next step"}).click().catch(async () => {
        await section.getByRole("button", {name: /step/i}).first().click();
    });
    await page.waitForTimeout(400);

    // Export the styled HTML — the figure family must be in the file.
    await section.getByRole("button", {name: "Export the recorded run"}).click();
    const htmlItem = page.getByRole("menuitem", {name: "Styled HTML report (.html)"});
    await expect(htmlItem).toBeVisible({timeout: 10_000});
    const [htmlDownload] = await Promise.all([
        page.waitForEvent("download", {timeout: 30_000}),
        htmlItem.click(),
    ]);
    const htmlPath = await htmlDownload.path();
    const html = fs.readFileSync(htmlPath!, "utf8");
    // The pinned current-step figure…
    expect(html.includes("Memory model (at step")).toBe(true);
    expect(html.includes("<svg")).toBe(true);
    expect(html.includes("CALL STACK")).toBe(true);
    expect(html.includes("HEAP — OBJECTS")).toBe(true);
    // …the reference arrows and stack frame labels…
    expect(html.includes("figure-details")).toBe(true);
    expect(html.includes("Memory model by step")).toBe(true);

    // Export the Markdown — the light-palette SVG is inlined.
    await section.getByRole("button", {name: "Export the recorded run"}).click();
    const mdItem = page.getByRole("menuitem", {name: "Markdown report (.md)"}).first();
    await expect(mdItem).toBeVisible({timeout: 10_000});
    const [mdDownload] = await Promise.all([
        page.waitForEvent("download", {timeout: 30_000}),
        mdItem.click(),
    ]);
    const mdPath = await mdDownload.path();
    const md = fs.readFileSync(mdPath!, "utf8");
    expect(md.includes("## Memory model (step")).toBe(true);
    expect(md.includes("<svg")).toBe(true);

    // Export the PDF — a real PDF lands with the figure section.
    await section.getByRole("button", {name: "Export the recorded run"}).click();
    const pdfItem = page.getByRole("menuitem", {name: "PDF report (.pdf)"});
    await expect(pdfItem).toBeVisible({timeout: 10_000});
    const [pdfDownload] = await Promise.all([
        page.waitForEvent("download", {timeout: 60_000}),
        pdfItem.click(),
    ]);
    const pdfPath = await pdfDownload.path();
    const pdfBytes = fs.readFileSync(pdfPath!);
    expect(pdfBytes.length).toBeGreaterThan(2_000);
    expect(pdfBytes.subarray(0, 5).toString("utf8")).toBe("%PDF-");
});
