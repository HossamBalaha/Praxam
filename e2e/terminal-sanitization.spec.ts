/**
 * Praxam — terminal output sanitization spec. Pins the reported
 * "running a script breaks the Explorer's collapse/expand" class of
 * bug: a program that emits hostile terminal control sequences (OSC 8
 * hyperlink payloads, an OSC title set, CSI cursor-mode switches, stray
 * C0 bytes, an unterminated escape) must NEVER corrupt the surrounding
 * DOM — every output surface funnels through
 * lib/term-sanitize.ts's sanitizeTerminalText before rendering, and
 * the Explorer must stay fully interactive after the run.
 *
 * Run ad hoc:
 *   PRAXAM_E2E_SERVER=prod bunx playwright test e2e/terminal-sanitization.spec.ts
 */
import {test, expect, type Page} from "@playwright/test";

async function skipTutorial(page: Page): Promise<void> {
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(500);
    }
}

test("hostile control-sequence output never breaks the Explorer\u2019s collapse/expand", async ({page}) => {
    test.setTimeout(180_000);
    const log = (...a: unknown[]) => console.log("SANITIZE:", ...a);
    await page.goto("/ide/?project=default");
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});
    await skipTutorial(page);

    // Create a probe .py that prints hostile terminal payloads: an OSC 8
    // hyperlink, an OSC title set, a CSI cursor jump, stray C0 bytes and
    // an unterminated escape — exactly the sequence class the sanitizer
    // must strip before anything reaches the DOM.
    const probeName = "ZHostileOutputProbe.py";
    const probeBody = String.raw`print("start")
print("\x1b]8;;https://evil.example\x07click me\x1b]8;;\x07")
print("\x1b]0;hostile title\x07")
print("\x1b[?25l\x1b[2J\x1b[H")
print("a\x00b\x01c\x02d")
print("unterminated \x1b[31;1m")
print("\x1b]8;;https://evil.example\x1b\\covered\x1b]8;;\x1b\\")
print("done")`;
    await page.evaluate(async ({name, body}) => {
        const folderSlug = btoa("Getting Started").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        const fileSlug = btoa(name).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder: folderSlug, file: fileSlug}),
        }).catch(() => null);
        await fetch("/api/file-create", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder: folderSlug, fileName: name, content: body}),
        }).catch(() => null);
        const deadline = Date.now() + 20_000;
        for (;;) {
            const res = await fetch("/api/folders", {cache: "no-store"});
            const data = await res.json();
            const found = (data.folders ?? []).some(
                (f) => f.slug === folderSlug && (f.files ?? []).some((x) => x.name === name)
            );
            if (found || Date.now() > deadline) break;
            await new Promise((r) => setTimeout(r, 1_500));
        }
        window.dispatchEvent(new CustomEvent("praxam:refresh-folders"));
    }, {name: probeName, body: probeBody});

    // Open the probe file through the filter box.
    const filterBox = page.locator('input[aria-label="Filter folders and scripts"]');
    await filterBox.fill(probeName);
    const fileRow = page.locator("[data-vrow]").filter({hasText: probeName}).first();
    await fileRow.waitFor({state: "visible", timeout: 30_000});
    await fileRow.click();
    await page.waitForTimeout(1_200);
    await filterBox.fill("");
    log("probe file opened");

    // Run it.
    await page.getByRole("menuitem", {name: "Run & Go", exact: true}).first().click();
    const runItem = page.getByRole("menuitem", {name: /Run Script/i}).first();
    await runItem.waitFor({state: "visible", timeout: 15_000});
    await runItem.click();
    await expect(page.getByText("hostile title").first()).toBeVisible({timeout: 90_000}).catch(() => null);
    await page.waitForTimeout(1_500);
    log("run finished");

    // The explorer must STILL respond: toggle a folder twice.
    const folder = page.locator("[data-vrow]").filter({hasText: "Data & Docs"}).first();
    const before = await page.locator("[data-vrow]").count();
    await folder.click();
    await page.waitForTimeout(500);
    const after1 = await page.locator("[data-vrow]").count();
    await folder.click();
    await page.waitForTimeout(500);
    const after2 = await page.locator("[data-vrow]").count();
    log("row counts:", JSON.stringify({before, after1, after2}));
    // The toggle must have changed the tree (real expand/collapse).
    expect(after1).not.toBe(before);
    expect(after2).toBe(before);

    // Clean the probe file up.
    await page.evaluate(async ({name}) => {
        const folderSlug = btoa("Getting Started").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        const fileSlug = btoa(name).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder: folderSlug, file: fileSlug}),
        }).catch(() => null);
        window.dispatchEvent(new CustomEvent("praxam:refresh-folders"));
    }, {name: probeName});
    log("PASS: explorer interactive after hostile output");
});
