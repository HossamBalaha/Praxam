/**
 * Verification spec — the "Running script…" elapsed readout counts ONCE:
 * sampled twice ~4s apart during ONE run, the value must advance
 * monotonically (the old runId key-switch visibly re-counted a run
 * from zero mid-stream).
 */
import {test, expect, type Page} from "@playwright/test";

async function skipTutorial(page: Page): Promise<void> {
    const skip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await skip.waitFor({state: "visible", timeout: 8_000}).catch(() => null);
    if (await skip.isVisible()) {
        await skip.click();
        await page.waitForTimeout(500);
    }
}

async function slugOf(page: Page, name: string): Promise<string> {
    return page.evaluate((n) => btoa(n).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), name);
}

/** Read every mm:ss-shaped elapsed text next to the running markers. */
async function elapsedSamples(page: Page): Promise<number[]> {
    return page.evaluate(() => {
        const out: number[] = [];
        const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        let node = walk.nextNode();
        while (node) {
            const t = (node.textContent ?? "").trim();
            const m = /^(\d+):(\d{2})$/.exec(t);
            if (m) out.push(Number(m[1]) * 60 + Number(m[2]));
            node = walk.nextNode();
        }
        return out;
    });
}

test("the live elapsed counter never restarts mid-run", async ({page}) => {
    test.setTimeout(180_000);
    await page.goto("/ide/?project=default");
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});
    await skipTutorial(page);

    // Create a probe file that sleeps ~10s (streaming output keeps the
    // run visibly alive while we sample the counter).
    const folderSlug = await slugOf(page, "Getting Started");
    await page.evaluate(async ({folder, fileName}) => {
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, file: btoa("SleepProbe.py").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}),
        }).catch(() => null);
        await fetch("/api/file-create", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({
                folder,
                fileName,
                content: "import time\nfor i in range(25):\n    print('tick', i, flush=True)\n    time.sleep(1)\nprint('done')\n",
            }),
        });
    }, {folder: folderSlug, fileName: "SleepProbe.py"});
    await page.reload();
    await page.waitForTimeout(2_000);
    await skipTutorial(page);

    // Open and run it.
    const filterBox = page.locator('input[aria-label="Filter folders and scripts"]');
    await filterBox.fill("SleepProbe.py");
    await page.waitForTimeout(900);
    await page.locator("[data-vrow]").filter({hasText: "SleepProbe.py"}).first().click();
    await page.waitForTimeout(1_500);
    await filterBox.fill("");
    await page.waitForTimeout(500);
    await page.getByRole("button", {name: /^Run(\s|$)/i}).first().click({timeout: 30_000});

    // Wait until the running view is up (the "Running script…" row).
    await page.getByText("Running script…").first().waitFor({state: "visible", timeout: 30_000});
    await page.waitForTimeout(3_000);
    const mid = await elapsedSamples(page);
    await page.waitForTimeout(4_000);
    const late = await elapsedSamples(page);
    console.log("MID SAMPLES:", JSON.stringify(mid), "LATE SAMPLES:", JSON.stringify(late));

    // The run must STILL be live at the late sample (25 ticks) — and
    // the LARGEST elapsed must have grown (never restarted to ~0).
    await expect(page.getByText("Running script…").first()).toBeVisible({timeout: 5_000});
    const maxMid = Math.max(...mid, 0);
    const maxLate = Math.max(...late, 0);
    expect(maxLate, "the elapsed counter restarted mid-run (the runId key-switch)").toBeGreaterThanOrEqual(maxMid + 3);
});
