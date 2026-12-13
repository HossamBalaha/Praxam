/**
 * Praxam — HTML <style> CSS coloring regression spec: the CSS inside
 * an HTML <style> block must be COLORED in view mode AND in edit mode, and
 * the coloring must SURVIVE the worker's 150 ms typing-pause refresh (the
 * reported "coloring briefly appears but then disappears" flicker).
 *
 * The assertions are COLOR-aware (not class-aware): react-syntax-highlighter
 * strips theme-known classes from the DOM className (the style comes from the
 * createStyleObject inline lookup), so the ground truth is the computed
 * color of the run's span — a colored token diverges from the pre's base
 * plain color.
 *
 * Pins the fix chain: the worker's dependency-ordered grammar registry
 * (markup BEFORE css so markup.tag.addInlined("style", "css") runs) + the
 * deep prism-light import (no full-refractor mutations) + the
 * worker↔main token parity — highlight-worker-parity.test.ts pins the
 * trees; THIS spec pins the painted pixels.
 *
 * Run ad hoc:
 *   bunx playwright test e2e/html-style-css.spec.ts
 */
import {test, expect, type Page} from "@playwright/test";

// Dismiss the first-launch tutorial overlay if it appears.
async function skipTutorial(page: Page): Promise<void> {
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(500);
    }
}

// base64url slug of a folder / file name (lib/scripts.ts contract).
async function slugOf(page: Page, name: string): Promise<string> {
    return page.evaluate((n) => btoa(n).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), name);
}

// An HTML probe with a <style> block (the exact reported construct).
const HTML_STYLE_PROBE = `<!DOCTYPE html>
<html>
<head>
<meta charset="utf-8">
<title>StyleProbe</title>
<style>
body { color: red; }
.title { font-size: 24px; }
</style>
</head>
<body>
<h1 class="title">Hello</h1>
</body>
</html>
`;

// Create the probe file, wait for it to appear in the folders API, then refresh.
async function createProbeFile(page: Page, name: string, content: string): Promise<void> {
    const folderSlug = await slugOf(page, "Getting Started");
    await page.evaluate(async ({folder, name: n, content: c}) => {
        // The delete API takes the file SLUG (btoa of the name, url-safe) —
        // passing the NAME 404s, and a stale probe file then survives the
        // create's 409 conflict with its OLD content.
        const probeSlug = btoa(n).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, file: probeSlug}),
        }).catch(() => null);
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
        window.dispatchEvent(new CustomEvent("praxam:refresh-folders"));
    }, undefined);
}

// Delete the probe file so the suite leaves no residue in the app's tree.
async function deleteProbeFile(page: Page, name: string): Promise<void> {
    const folderSlug = await slugOf(page, "Getting Started");
    await page.evaluate(async ({folder, n}) => {
        // The delete API takes the file SLUG (btoa of the name, url-safe).
        const probeSlug = btoa(n).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, file: probeSlug}),
        }).catch(() => null);
    }, {folder: folderSlug, n: name});
}

// Open a probe file's row in the tree via the filter box.
async function openProbeRow(page: Page, name: string): Promise<void> {
    const filterBox = page.getByRole("textbox", {name: /Filter folders/}).first();
    const fileRow = page.locator("[data-vrow]").filter({hasText: name}).first();
    await filterBox.fill(name);
    await fileRow.waitFor({state: "visible", timeout: 15_000});
    await fileRow.click();
    await page.waitForTimeout(1_500);
    await filterBox.fill("");
}

// Count spans whose computed color diverges from the surface's base color
// (colored tokens), plus the sample of CSS-inside-<style> run texts.
async function cssColorStats(page: Page, scope: "view" | "edit"): Promise<{colored: number; sample: string[]}> {
    return page.evaluate((mode) => {
        const pre =
            mode === "edit"
                ? document.querySelector('div[aria-hidden="true"] pre')
                : document.querySelector("pre");
        if (!pre) return {colored: -1, sample: []};
        const base = window.getComputedStyle(pre).color;
        let colored = 0;
        const sample: string[] = [];
        for (const el of pre.querySelectorAll<HTMLSpanElement>("span")) {
            const color = window.getComputedStyle(el).color;
            const cls = typeof el.className === "string" ? el.className : "";
            if (color && color !== base) {
                colored++;
                // The flattened CSS runs carry the language-css class chain.
                if (/language-css/.test(cls) && sample.length < 6) {
                    sample.push(`${(el.textContent || "").slice(0, 16)} → ${color}`);
                }
            }
        }
        return {colored, sample};
    }, scope);
}

test("view mode (Source pane) colors the CSS inside <style>", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);
    await createProbeFile(page, "StyleColorProbe.html", HTML_STYLE_PROBE);
    await openProbeRow(page, "StyleColorProbe.html");

    // Wait for the worker-painted tokens.
    await expect(page.locator('span[class*="token"]').first()).toBeVisible({timeout: 20_000});
    // The HTML read mode defaults to the Preview pane — switch to Source.
    const sourceBtn = page.getByRole("button", {name: /Source/i}).first();
    if (await sourceBtn.isVisible().catch(() => false)) {
        await sourceBtn.click();
        await page.waitForTimeout(1_500);
    }
    const stats = await cssColorStats(page, "view");
    // The theme colors a real share of the tokens (One Light: the style
    // block's selector green / property red + the markup tokens).
    expect(stats.colored).toBeGreaterThan(4);
    // The CSS runs inside <style> themselves carry colors (the reported
    // construct — e.g. "body" → rgb(80, 161, 79), "color" → rgb(228, 86, 73)).
    expect(stats.sample.length).toBeGreaterThan(0);

    // Clean the probe file out of the project.
    await deleteProbeFile(page, "StyleColorProbe.html");
});

test("edit mode colors the CSS inside <style> and KEEPS it through the pause refresh", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);
    await createProbeFile(page, "StyleColorProbeEdit.html", HTML_STYLE_PROBE);
    await openProbeRow(page, "StyleColorProbeEdit.html");

    await page.getByRole("button", {name: "Edit", exact: true}).first().click();
    const editor = page.locator("textarea").filter({visible: true}).first();
    await expect(editor).toBeVisible({timeout: 10_000});
    await editor.focus();
    await page.waitForTimeout(1_200);

    // Baseline: the settled backdrop colors the style block's CSS.
    const baseline = await cssColorStats(page, "edit");
    expect(baseline.colored).toBeGreaterThan(4);
    expect(baseline.sample.length).toBeGreaterThan(0);

    // Type one character inside the style block, then wait WELL past the
    // worker's 150 ms debounce refresh — the reported flicker window.
    await editor.evaluate((ta) => {
        const el = ta as HTMLTextAreaElement;
        const idx = el.value.indexOf("font-size");
        el.setSelectionRange(idx, idx);
        el.focus();
    }, undefined);
    await editor.press("a");
    await page.waitForTimeout(900);
    const after = await cssColorStats(page, "edit");
    // The coloring SURVIVED the refresh (no disappearing act).
    expect(after.colored).toBeGreaterThan(4);
    expect(after.sample.length).toBeGreaterThan(0);
    // The typed edit landed in the buffer.
    await expect(editor).toHaveValue(HTML_STYLE_PROBE.replace("font-size", "afont-size"));

    // Clean the probe file out of the project.
    await deleteProbeFile(page, "StyleColorProbeEdit.html");
});
