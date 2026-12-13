/**
 * Praxam — view↔edit spell-zigzag PARITY spec (the "some
 * zigzags disappear when using the edits mode" report on .diff files).
 *
 * The spell API tokenizes words as MAXIMAL Latin/Cyrillic letter runs
 * — digits, underscores and "#" are separators — so VIEW mode (which
 * paints the server's line/col positions) flags "px" inside "1px" and
 * "eb" inside "#e5e7eb". The edit-mode overlay (markSpellWords) used
 * to match with \b(word)\b, and \b counts digits as word characters —
 * those runs never matched, so exactly those zigzags vanished the
 * moment the file entered edit mode. The matcher now uses the same
 * letter-run boundaries, and this spec pins the parity: the SET of
 * marked words (and their order) is IDENTICAL in both modes.
 */
import {expect, test, type Page} from "@playwright/test";

// Dismiss the first-launch tutorial overlay if it appears.
async function skipTutorial(page: Page): Promise<void> {
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(500);
    }
}

// The marked words of every .spell-miss chip on the page (the wavy
// underlines), in DOM order.
async function ZigzagWords(page: Page): Promise<string[]> {
    return page.evaluate(() =>
        Array.from(document.querySelectorAll(".spell-miss")).map((chip) => chip.textContent ?? "")
    );
}

test("PatchDemo.diff: identical zigzags in view mode AND edit mode (px / eb included)", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    // The patch file defaults to the PATCH view — switch to Source so
    // the spell zigzags (which live on the grammar view's surface)
    // render, exactly as the user does before comparing modes.
    await page.evaluate(() => {
        window.localStorage.setItem("praxam.diffFileLayout", "source");
        window.dispatchEvent(new CustomEvent("praxam:refresh-folders"));
    }, undefined);
    await page.waitForTimeout(1_200);

    const filterBox = page.getByRole("textbox", {name: /Filter folders/}).first();
    const fileRow = page.locator("[data-vrow]").filter({hasText: "PatchDemo.diff"}).first();
    await filterBox.fill("PatchDemo");
    await fileRow.waitFor({state: "visible", timeout: 15_000});
    await fileRow.click();
    await page.waitForTimeout(2_500);
    await filterBox.fill("");

    // VIEW MODE: the server's line/col zigzags (this is the baseline
    // the user reported: "only viewed with the view mode").
    const viewWords = await ZigzagWords(page);
    expect(viewWords.length).toBeGreaterThan(4);
    // The letter-run tokens adjacent to digits are among them — the
    // words that used to vanish in edit mode.
    expect(viewWords).toContain("px");
    expect(viewWords).toContain("eb");
    console.log("VIEW zigzags:", JSON.stringify(viewWords));

    // EDIT MODE: the overlay's marks are the SAME set, same order.
    await page.getByRole("button", {name: "Edit", exact: true}).first().click();
    const editor = page.locator("textarea").filter({visible: true}).first();
    await expect(editor).toBeVisible({timeout: 10_000});
    await page.waitForTimeout(2_000);
    const editWords = await ZigzagWords(page);
    console.log("EDIT zigzags:", JSON.stringify(editWords));
    expect(editWords).toEqual(viewWords);
});

test("a CSS probe: 24px / e5e7eb zigzags also match across modes", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    // A tiny CSS probe whose values carry digit-adjacent letter runs.
    await page.evaluate(async () => {
        const slug = (name: string) => btoa(name).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        const folder = slug("Languages").length ? slug("Getting Started") : "zz";
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, file: slug("ZigzagParityProbe.css")}),
        }).catch(() => null);
        await fetch("/api/file-create", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({
                folder,
                fileName: "ZigzagParityProbe.css",
                content: ".card {\n  border: 1px solid #e5e7eb;\n  font-size: 24px;\n}\n",
            }),
        }).catch(() => null);
    });
    await page.evaluate(() => {
        window.dispatchEvent(new CustomEvent("praxam:refresh-folders"));
    }, undefined);
    await page.waitForTimeout(1_500);

    const filterBox = page.getByRole("textbox", {name: /Filter folders/}).first();
    const fileRow = page.locator("[data-vrow]").filter({hasText: "ZigzagParityProbe.css"}).first();
    await filterBox.fill("ZigzagParityProbe");
    await fileRow.waitFor({state: "visible", timeout: 15_000});
    await fileRow.click();
    await page.waitForTimeout(2_500);
    await filterBox.fill("");

    const viewWords = await ZigzagWords(page);
    console.log("VIEW css zigzags:", JSON.stringify(viewWords));
    expect(viewWords).toContain("px");
    expect(viewWords).toContain("eb");

    await page.getByRole("button", {name: "Edit", exact: true}).first().click();
    const editor = page.locator("textarea").filter({visible: true}).first();
    await expect(editor).toBeVisible({timeout: 10_000});
    await page.waitForTimeout(2_000);
    const editWords = await ZigzagWords(page);
    console.log("EDIT css zigzags:", JSON.stringify(editWords));
    expect(editWords).toEqual(viewWords);

    // Clean the probe file out of the project.
    await page.evaluate(async () => {
        const slug = (name: string) => btoa(name).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder: slug("Getting Started"), file: slug("ZigzagParityProbe.css")}),
        }).catch(() => null);
    });
});
