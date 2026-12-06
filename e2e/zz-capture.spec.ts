/**
 * Screenshot helper (debug-only, not part of the suite): captures the
 * public website pages for a visual review.
 */
import {test} from "@playwright/test";

test("capture site pages", async ({page}) => {
    test.setTimeout(120_000);
    await page.setViewportSize({width: 1280, height: 900});
    await page.goto("/");
    await page.waitForTimeout(2_500);
    await page.screenshot({path: "/tmp/render/site-landing.png", fullPage: false});
    await page.goto("/tour");
    await page.waitForTimeout(1_200);
    await page.screenshot({path: "/tmp/render/site-tour.png"});
    await page.goto("/download");
    await page.waitForTimeout(800);
    await page.screenshot({path: "/tmp/render/site-download.png"});
    await page.goto("/templates");
    await page.waitForTimeout(800);
    await page.screenshot({path: "/tmp/render/site-templates.png"});
    await page.goto("/release-notes");
    await page.waitForTimeout(800);
    await page.screenshot({path: "/tmp/render/site-release-notes.png"});
    await page.goto("/extensions");
    await page.waitForTimeout(800);
    await page.screenshot({path: "/tmp/render/site-extensions.png"});
    await page.goto("/collaboration");
    await page.waitForTimeout(800);
    await page.screenshot({path: "/tmp/render/site-collaboration.png"});
});
