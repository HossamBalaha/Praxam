/**
 * .diff support probe: PatchDemo.diff opens as an EDITABLE text
 * kind whose VIEW mode now defaults to the git-style PATCH surface
 * (DiffFileView) — per-file section cards, colored +/− rows with
 * old/new line-number gutters, hunk bands, word-level highlights —
 * with a persisted Patch ⇄ Source toggle whose Source side keeps the
 * diff GRAMMAR coloring. EDIT mode keeps the grammar-colored backdrop
 * exactly as before.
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

test("PatchDemo.diff: patch view by default, grammar in Source, edit colors kept", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    // Start from a clean layout preference so the DEFAULT (patch) opens.
    await page.evaluate(() => {
        window.localStorage.removeItem("praxam.diffFileLayout");
        window.dispatchEvent(new CustomEvent("praxam:refresh-folders"));
    }, undefined);
    await page.waitForTimeout(1_500);

    // Open the diff sample through the filter box.
    const filterBox = page.getByRole("textbox", {name: /Filter folders/}).first();
    const fileRow = page.locator("[data-vrow]").filter({hasText: "PatchDemo.diff"}).first();
    await filterBox.fill("PatchDemo");
    await fileRow.waitFor({state: "visible", timeout: 15_000});
    await fileRow.click();
    await page.waitForTimeout(2_000);
    await filterBox.fill("");

    // VIEW MODE (default = PATCH): the git-style surface renders one
    // card per diff --git section, with colored +/− rows, hunk bands,
    // line-number gutters and word-level highlights.
    const patchStats = await page.evaluate(() => {
        const sections = document.querySelectorAll('[role="table"]');
        const rows = document.querySelectorAll('[role="row"]');
        let added = 0;
        let removed = 0;
        let hunks = 0;
        let modified = 0;
        let wordHighlights = 0;
        for (const r of rows) {
            const cls = r.className.toString();
            if (cls.includes("bg-emerald-500/10")) added++;
            else if (cls.includes("bg-red-500/10")) removed++;
            else if (cls.includes("bg-amber-500/5")) modified++;
            // Hunk bands are counted by their stable aria-label, not a
            // color token — the band's tint moved to the semantic
            // icon-info tokens, which broke the old bg-sky-500/10 probe.
            else if ((r.getAttribute("aria-label") ?? "").startsWith("hunk header")) hunks++;
        }
        wordHighlights = document.querySelectorAll('[class*="bg-emerald-500/25"], [class*="bg-red-500/25"]').length;
        // The line-number gutters: rows carry two 10-wide numeric columns.
        const gutterSample = rows[rows.length - 1]?.querySelector("span.w-10")?.textContent ?? "";
        const toolbarPressed = Array.from(document.querySelectorAll('button[aria-pressed]'))
            .filter((b) => /patch|source/i.test(b.textContent ?? ""))
            .map((b) => ({label: (b.textContent ?? "").trim(), pressed: b.getAttribute("aria-pressed")}));
        return {sections: sections.length, rows: rows.length, added, removed, hunks, modified, wordHighlights, gutterSample, toolbarPressed};
    });
    console.log("PATCH view stats:", JSON.stringify(patchStats));
    // Two files in the patch (Greet.py + styles.css) → two section cards.
    expect(patchStats.sections).toBe(2);
    // Colored rows exist on both sides plus hunk bands.
    expect(patchStats.added).toBeGreaterThan(2);
    expect(patchStats.removed + patchStats.modified).toBeGreaterThan(2);
    expect(patchStats.hunks).toBeGreaterThan(0);
    // Word-level intra-line highlights render on the modified pairs.
    expect(patchStats.wordHighlights).toBeGreaterThan(0);
    // The Patch toggle is the active layout.
    expect(patchStats.toolbarPressed.find((t) => t.label === "Patch")?.pressed).toBe("true");

    // SOURCE MODE: the diff grammar colors +/- lines (token spans with
    // the inserted / deleted classes carry their colors inline).
    await page.getByRole("button", {name: "Source", exact: true}).first().click();
    await page.waitForTimeout(1_500);
    const viewStats = await page.evaluate(() => {
        const pre = document.querySelector("pre");
        if (!pre) return {tokens: -1, inserted: 0, deleted: 0, colored: 0};
        const base = window.getComputedStyle(pre).color;
        let tokens = 0;
        let inserted = 0;
        let deleted = 0;
        let colored = 0;
        for (const el of pre.querySelectorAll<HTMLSpanElement>("span")) {
            const cls = typeof el.className === "string" ? el.className : "";
            tokens++;
            if (window.getComputedStyle(el).color !== base) colored++;
            if (/\binserted\b/.test(cls)) inserted++;
            if (/\bdeleted\b/.test(cls)) deleted++;
        }
        return {tokens, inserted, deleted, colored};
    });
    console.log("SOURCE view stats:", JSON.stringify(viewStats));
    expect(viewStats.tokens).toBeGreaterThan(10);
    expect(viewStats.colored).toBeGreaterThan(5);
    expect(viewStats.inserted + viewStats.deleted).toBeGreaterThan(4);

    // The layout preference persists (the reopen lands on Source).
    const persisted = await page.evaluate(() => window.localStorage.getItem("praxam.diffFileLayout"));
    expect(persisted).toBe("source");

    // EDIT MODE: the backdrop keeps the diff grammar colors.
    await page.getByRole("button", {name: "Edit", exact: true}).first().click();
    const editor = page.locator("textarea").filter({visible: true}).first();
    await expect(editor).toBeVisible({timeout: 10_000});
    // The backdrop <pre> is POLLED for (a single-shot query after a
    // fixed wait was the 0.4.0 CI flake: on a slow runner the edit-mode
    // mount trails the visible textarea by more than the 1.2 s pause,
    // the one-shot probe found no pre at all and reported tokens: -1).
    await page.waitForFunction(
        () => document.querySelector('div[aria-hidden="true"] pre') !== null,
        undefined,
        {timeout: 15_000, polling: 250}
    );
    const editStats = await page.evaluate(() => {
        const pre = document.querySelector('div[aria-hidden="true"] pre');
        if (!pre) return {tokens: -1, colored: 0};
        const base = window.getComputedStyle(pre).color;
        let tokens = 0;
        let colored = 0;
        for (const el of pre.querySelectorAll<HTMLSpanElement>("span")) {
            tokens++;
            if (window.getComputedStyle(el).color !== base) colored++;
        }
        return {tokens, colored};
    });
    console.log("EDIT diff stats:", JSON.stringify(editStats));
    expect(editStats.tokens).toBeGreaterThan(10);
    expect(editStats.colored).toBeGreaterThan(5);
});

test("a .patch file with no hunks falls back to the Source view", async ({page}) => {
    test.setTimeout(90_000);
    await page.goto("/ide/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    // Create a probe file whose content is NOT a unified diff (no @@
    // hunks) — the DiffFileView must fall back to the Source grammar.
    await page.evaluate(async () => {
        const slug = (name: string) => btoa(name).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        const folder = slug("Getting Started");
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, file: slug("NotAPatch.diff")}),
        }).catch(() => null);
        await fetch("/api/file-create", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({
                folder,
                fileName: "NotAPatch.diff",
                content: "just some prose\nwith no hunks at all\n",
            }),
        }).catch(() => null);
    });
    await page.evaluate(() => {
        window.dispatchEvent(new CustomEvent("praxam:refresh-folders"));
    }, undefined);
    await page.waitForTimeout(1_500);

    const filterBox = page.getByRole("textbox", {name: /Filter folders/}).first();
    const fileRow = page.locator("[data-vrow]").filter({hasText: "NotAPatch.diff"}).first();
    await filterBox.fill("NotAPatch");
    await fileRow.waitFor({state: "visible", timeout: 15_000});
    await fileRow.click();
    await page.waitForTimeout(1_800);
    await filterBox.fill("");

    // No patch table renders — the grammar source view (a real <pre>)
    // shows instead.
    const fallback = await page.evaluate(() => ({
        patchTable: document.querySelectorAll('[role="table"]').length,
        sourcePre: !!document.querySelector("pre"),
    }));
    expect(fallback.patchTable).toBe(0);
    expect(fallback.sourcePre).toBe(true);

    // Clean the probe file out of the project.
    await page.evaluate(async () => {
        const slug = (name: string) => btoa(name).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder: slug("Getting Started"), file: slug("NotAPatch.diff")}),
        }).catch(() => null);
    });
});
