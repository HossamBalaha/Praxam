/**
 * Praxam — mode-switch regression spec: the FileViewer's
 * WORKER-BACKED source view (CSS latency fix) + the highlight CACHE
 * IDENTITY fix (the stale-tree repaint behind the residual "edited
 * line turns black then the color returns" flicker and the visual half
 * of the "XXX appears again after Ctrl+Z" report).
 *
 * Pins three fixes:
 *
 *   1. The view-mode source for every grammar kind (CSS included)
 *      renders through the worker pipeline — colored tokens + the
 *      line-number gutter — and a large CSS file does NOT block the
 *      main thread for the 300–650 ms the main-thread
 *      SyntaxHighlighter element build used to cost on every
 *      view↔edit switch ("switching between view and edit modes lags
 *      for CSS files").
 *   2. The cache-identity fix (ContentHash64): a SAME-LENGTH character
 *      replacement mid-file keeps its text AND colors after the
 *      worker's typing-pause refresh — the pre-fix LRU key
 *      (language + length + first/last 64 chars) handed the pause
 *      refresh the PREVIOUS buffer's token tree, which the backdrop
 *      painted VERBATIM (the replaced character visibly reverted).
 *   3. The literal "XXX appears again" sequence, VISUALLY: insert XXX,
 *      Ctrl+Z, edit in three different locations, Ctrl+Z again — the
 *      undone XXX never reappears in the textarea NOR in the visible
 *      backdrop text (the transparent textarea means what the user
 *      SEES is the backdrop — the engine contract is pinned in
 *      editor-undo.test.ts; this pins the painted pixels).
 *
 * Run ad hoc:
 *   PRAXAM_E2E_SERVER=prod bunx playwright test e2e/css-view-worker-cache-identity.spec.ts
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

/** The stable head + tail every probe buffer keeps identical (the
 *  pre-fix LRU key only looked at length + first/last 64 chars). */
const PROBE_HEAD = "/* praxam probe head region — stays identical across every edit in this file */\n";
const PROBE_TAIL = "\n/* praxam probe tail region — stays identical across every edit in this file */";

/** A small CSS probe with three visually distinct edit locations. */
const CSS_SMALL = PROBE_HEAD + "body { color: red; }\ndiv { margin: 0 auto; }\nspan { padding: 1rem; }\n" + PROBE_TAIL;

/** A LARGE CSS body (~30 KB) — big enough that the pre-fix main-thread
 *  SyntaxHighlighter render of it cost 300–650 ms per mount. */
function buildLargeCss(): string {
    const parts: string[] = [];
    for (let i = 0; i < 110; i++) {
        parts.push(`/* section ${i} */\n@media (min-width: ${300 + i * 4}px) {\n  .component-${i}, .component-${i}__inner#app-${i} > li:not(:last-child) {\n    color: rgb(${i % 255}, ${(i * 7) % 255}, ${(i * 13) % 255});\n    background: linear-gradient(90deg, rgba(0,0,0,.2), transparent);\n    margin: 0 auto;\n    padding: calc(${i % 4}rem + 2px);\n    transition: color .2s ease-in-out, background .3s linear;\n  }\n}\n`);
    }
    return PROBE_HEAD + parts.join("") + PROBE_TAIL;
}

/** (Re)create a scratch probe file in Getting Started (self-healing:
 *  a leftover from a failed earlier run is deleted first), then nudge
 *  the explorer to re-fetch. */
async function createProbeFile(page: Page, name: string, content: string): Promise<void> {
    const folderSlug = await slugOf(page, "Getting Started");
    // The self-heal DELETE must pass the file's base64url SLUG (the API
    // contract every other spec honors) — the raw NAME deslugifies into
    // mojibake, the delete 404s, the create then 409s on the leftover,
    // and a stale probe file (the residue the 0.4.0 tree shipped) is
    // what the test then edits instead of the fresh buffer.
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
    }, {folder: folderSlug, slug: fileSlug, name, content});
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

/** The edit-mode backdrop <pre> — what the user actually SEES (the
 *  textarea's text is transparent). */
function backdropPre(page: Page): Locator {
    return page.locator('div[aria-hidden="true"] pre').first();
}

test("the CSS source view renders worker-backed colored tokens with its gutter", async ({page}) => {
    test.setTimeout(90_000);
    await page.goto("/ide/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    await createProbeFile(page, "CssWorkerViewProbe.css", CSS_SMALL);
    await openProbeRow(page, "CssWorkerViewProbe.css");

    // The view renders COLOR: token spans from the worker pipeline.
    const tokenSpans = page.locator('span[class*="token"]');
    await expect(tokenSpans.first()).toBeVisible({timeout: 15_000});
    // The line-number gutter renders (the shared gutter chip classes).
    await expect(page.locator("span.react-syntax-highlighter-line-number").first()).toBeVisible({timeout: 15_000});
    // The worker paints real CSS tokens: the selector, property, value
    // and hex colors appear in the visible span text.
    const tokens = await tokenSpans.allTextContents();
    const visible = tokens.join("");
    expect(visible).toContain("color");
    expect(visible).toContain("red");
    // SYNTAX-AWARE coloring (not a mono <pre>): the theme paints DIFFERENT
    // computed colors across the token spans (the theme-styled classes
    // apply their colors inline — the class attribute only carries the
    // classes the theme does not know).
    const distinctColors = await page.evaluate(() => {
        const colors = new Set<string>();
        for (const el of document.querySelectorAll<HTMLSpanElement>('span[class*="token"]')) {
            const color = window.getComputedStyle(el).color;
            if (color) colors.add(color);
        }
        return colors.size;
    }, undefined);
    expect(distinctColors).toBeGreaterThanOrEqual(2);
});

test("a large CSS file never blocks the main thread on the view↔edit switches", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    await createProbeFile(page, "CssLargeProbe.css", buildLargeCss());
    await openProbeRow(page, "CssLargeProbe.css");

    // Wait for the worker-painted tokens (the view is up and colored).
    await expect(page.locator('span[class*="token"]').first()).toBeVisible({timeout: 20_000});

    // Observe every long task from here on (the pre-fix main-thread
    // SyntaxHighlighter render of this file cost 300–650 ms per mount;
    // the worker pipeline's commits stay far below).
    await page.evaluate(() => {
        (window as unknown as {__longTasks: number[]}).__longTasks = [];
        new PerformanceObserver((list) => {
            for (const e of list.getEntries()) {
                (window as unknown as {__longTasks: number[]}).__longTasks.push(e.duration);
            }
        }).observe({entryTypes: ["longtask"]} as PerformanceObserverInit);
    }, undefined);

    // view → edit → view → edit (two full round trips).
    for (let round = 0; round < 2; round++) {
        await page.getByRole("button", {name: "Edit", exact: true}).first().click();
        const editor = page.locator("textarea").filter({visible: true}).first();
        await expect(editor).toBeVisible({timeout: 10_000});
        // The edit backdrop paints the worker's colors quickly too.
        await expect(page.locator('div[aria-hidden="true"] pre span[class*="token"]').first()).toBeVisible({timeout: 10_000});
        await page.getByRole("button", {name: "View", exact: true}).first().click();
        await expect(page.locator('span[class*="token"]').first()).toBeVisible({timeout: 10_000});
    }

    // No single main-thread task may reach the 300 ms band the pre-fix
    // render lived in (330–650 ms measured for this file size) — the
    // mode-switch lag fix. The worker path's heaviest commit for this
    // file is the ~40 ms per-line span render.
    const longTasks = await page.evaluate(() => (window as unknown as {__longTasks: number[]}).__longTasks ?? []);
    const worst = longTasks.length > 0 ? Math.max(...longTasks) : 0;
    expect(worst).toBeLessThan(300);
});

test("a same-length replacement keeps its text AND colors after the typing pause (the stale-cache repaint is gone)", async ({page}) => {
    test.setTimeout(90_000);
    await page.goto("/ide/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    await createProbeFile(page, "CssCacheProbe.css", CSS_SMALL);
    await openProbeRow(page, "CssCacheProbe.css");
    const editor = await enterEditMode(page);

    // Replace one character inside "red" → "rod" (a SAME-LENGTH,
    // middle-of-buffer edit — the exact pre-fix cache-collision shape).
    await editor.evaluate((ta) => {
        const el = ta as HTMLTextAreaElement;
        const idx = el.value.indexOf("red");
        el.setSelectionRange(idx + 1, idx + 2);
        el.focus();
    }, undefined);
    await editor.press("o");
    await expect(editor).toHaveValue(CSS_SMALL.replace("red", "rod"));

    // Wait well past the worker's 150 ms debounce refresh — the pre-fix
    // stale tree painted "red" back here.
    await page.waitForTimeout(700);
    await expect(editor).toHaveValue(CSS_SMALL.replace("red", "rod"));

    // What the user SEES (the backdrop pre, not the transparent
    // textarea) must carry the NEW text — the stale-tree repaint bug.
    await expect(backdropPre(page)).toContainText("rod");
    await expect(backdropPre(page)).not.toContainText("red");

    // And the backdrop keeps its COLORS (the worker's fresh tree).
    await expect(page.locator('div[aria-hidden="true"] pre span[class*="token"]').first()).toBeVisible();
});

test("the literal XXX / Ctrl+Z / three-edits / Ctrl+Z sequence never repaints XXX", async ({page}) => {
    test.setTimeout(90_000);
    await page.goto("/ide/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    await createProbeFile(page, "CssUndoProbe.css", CSS_SMALL);
    await openProbeRow(page, "CssUndoProbe.css");
    const editor = await enterEditMode(page);

    // Insert "XXX" at a specific location (inside "color").
    await editor.evaluate((ta) => {
        const el = ta as HTMLTextAreaElement;
        const idx = el.value.indexOf("color");
        el.setSelectionRange(idx + 1, idx + 1);
        el.focus();
    }, undefined);
    await editor.pressSequentially("XXX", {delay: 30});
    // Let the worker's pause refresh land with the XXX buffer.
    await page.waitForTimeout(600);
    await expect(editor).toHaveValue(CSS_SMALL.replace("color", "cXXXolor"));

    // Ctrl+Z — the XXX burst pops off in one group.
    await editor.press("Control+z");
    await page.waitForTimeout(400);
    await expect(editor).toHaveValue(CSS_SMALL);
    // The visible backdrop text no longer paints XXX either.
    await page.waitForTimeout(300);
    await expect(backdropPre(page)).not.toContainText("XXX");

    // Three same-length replacements in three DIFFERENT locations, paced
    // past the engine's 1500 ms coalescing window so each is its own
    // undo group (exactly what a user pausing between locations does).
    // `expectedValue` compounds the replacements — each iteration asserts
    // the FULL live buffer.
    let expectedValue = CSS_SMALL;
    for (const [from, to] of [["red", "tan"], ["div", "del"], ["span", "scan"]] as Array<[string, string]>) {
        await editor.evaluate((ta, [f, t]) => {
            const el = ta as HTMLTextAreaElement;
            const idx = el.value.indexOf(f);
            el.setSelectionRange(idx, idx + t.length);
            el.focus();
        }, [from, to]);
        await editor.pressSequentially(to, {delay: 25});
        expectedValue = expectedValue.replace(from, to);
        await expect(editor).toHaveValue(expectedValue);
        // Let the pause refresh land — the pre-fix stale tree repainted
        // the with-XXX buffer right here (the cache collision).
        await page.waitForTimeout(1_700);
        await expect(backdropPre(page)).not.toContainText("XXX");
    }

    // Ctrl+Z again — walks the replacement groups back (a type-over-
    // selection lands as its structural first char + the typing burst,
    // so up to two pops revert "scan"), and the undone XXX must NEVER
    // resurface — not in the textarea, not in the painted backdrop.
    const targetAfterUndo = expectedValue.replace("span", "scan").replace("scan", "span");
    for (let undoRound = 0; undoRound < 3; undoRound++) {
        await editor.press("Control+z");
        await page.waitForTimeout(450);
        // XXX must NEVER be back — this is the literal report's assertion.
        const liveValue = await editor.inputValue();
        expect(liveValue).not.toContain("XXX");
        await expect(backdropPre(page)).not.toContainText("XXX");
        // Stop once the third edit's group(s) fully reverted.
        if (liveValue === targetAfterUndo) break;
    }
    await expect(editor).toHaveValue(targetAfterUndo);
    // The undone edit is "span" — plain span is back on screen.
    await expect(backdropPre(page)).toContainText("span {");

    // And redo walks the timeline forward again — never to XXX.
    await editor.press("Control+Shift+z");
    await page.waitForTimeout(450);
    await expect(editor).not.toContainText("XXX");
    await expect(backdropPre(page)).not.toContainText("XXX");
});
