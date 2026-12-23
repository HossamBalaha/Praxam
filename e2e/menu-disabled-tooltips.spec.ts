/**
 * Praxam — menu tooltip regression spec: the styled tooltip must
 * actually APPEAR on hover — on DISABLED menu items exactly as on
 * enabled ones — and the disabled items' tooltip must name the FILE
 * TYPES / EXTENSIONS the action is gated to.
 *
 * The gap this pins: Radix ships `data-[disabled]:pointer-events-none`
 * on menu items, so hovering a disabled item fired no events at all —
 * the native `title` attribute (and any plain hover handler) never
 * rendered, i.e. the tooltip explaining WHY an item is disabled was
 * invisible exactly where it matters. The ui/menubar bridge now wraps
 * every titled item in a Radix Tooltip whose trigger re-enables
 * pointer events for itself, so the tooltip shows in both states.
 *
 * The hovers drive the raw mouse (mouse.move to the item's center):
 * Playwright's locator.hover() actionability check REQUIRES the target
 * element itself to receive the pointer events, but a disabled item
 * deliberately never does — the wrapper span "intercepts" them, which
 * is the exact mechanism that makes the tooltip work for real users.
 *
 * Run ad hoc:
 *   bunx playwright test e2e/menu-disabled-tooltips.spec.ts
 */
import {test, expect, type Page, type Locator} from "@playwright/test";

// Dismiss the first-launch tutorial overlay if it appears.
async function skipTutorial(page: Page): Promise<void> {
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(500);
    }
}

// The styled tooltip content element rendered by the bridge.
const TOOLTIP = '[data-slot="tooltip-content"]';

/** Hover an item like a real user: move the mouse to its center (the
 * wrapper span receives the hover — see the header for why locator
 * .hover() is not usable on disabled items). */
async function hoverCenter(page: Page, item: Locator): Promise<void> {
    const box = await item.boundingBox();
    expect(box, "menu item must have a bounding box").toBeTruthy();
    await page.mouse.move(box!.x + box!.width / 2, box!.y + box!.height / 2);
}

test("a DISABLED Run item shows its styled tooltip naming the file types", async ({page}) => {
    test.setTimeout(120_000);
    // The styled menu tooltips are OFF by default (Settings ▸ Nav) —
    // seed the setting ON before the app boots so the Tip bridge
    // actually renders (these specs pin the tooltip surface itself).
    await page.addInitScript(() => {
        window.localStorage.setItem("praxam.settings", JSON.stringify({menuTooltips: true}));
    });
    await page.goto("/ide/?project=default");
    // The boot sentinel — the welcome card's HEADING, not the bare text
    // (a plain getByText also matches the viewer-mode placeholder span
    // once the mode switch renders it, and strict mode fails on two).
    await expect(page.getByRole("heading", {name: "No file open"})).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    // Open the Run & Go menu with NO runnable file open — every run
    // item renders disabled, carrying the extension hints.
    await page.getByRole("menuitem", {name: /Run & Go/}).first().click();
    const runItem = page.getByRole("menuitem", {name: /Run Script/}).first();
    await expect(runItem).toBeVisible();
    await expect(runItem).toBeDisabled();
    // No tooltip before the hover.
    await expect(page.locator(TOOLTIP)).toHaveCount(0);

    // Hover the DISABLED item — the wrapper re-enables pointer events,
    // so the styled tooltip must appear (250 ms Radix delay + margin).
    await hoverCenter(page, runItem);
    const tip = page.locator(TOOLTIP).first();
    await expect(tip).toBeVisible({timeout: 5_000});
    // The tooltip names the concrete file types that enable the action.
    await expect(tip).toContainText(/\.py/);
    await expect(tip).toContainText(/runnable file/i);

    // Moving away closes it again (no stuck tooltip over the menu). The
    // move needs intermediate steps — Radix's grace-area tracker only
    // attaches after React processes the leave (a real mouse's continuous
    // motion always generates the follow-up moves a single jump skips).
    await page.mouse.move(10, 300, {steps: 6});
    await expect(tip).toBeHidden({timeout: 5_000});
});

test("an ENABLED menu item shows its styled tooltip too", async ({page}) => {
    test.setTimeout(120_000);
    await page.addInitScript(() => {
        window.localStorage.setItem("praxam.settings", JSON.stringify({menuTooltips: true}));
    });
    await page.goto("/ide/?project=default");
    // The boot sentinel — the welcome card's HEADING, not the bare text
    // (a plain getByText also matches the viewer-mode placeholder span
    // once the mode switch renders it, and strict mode fails on two).
    await expect(page.getByRole("heading", {name: "No file open"})).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    await page.getByRole("menuitem", {name: /Run & Go/}).first().click();
    // Go To File is always enabled (handler-backed, not kind-gated).
    const goToFile = page.getByRole("menuitem", {name: /Go To File…/}).first();
    await expect(goToFile).toBeVisible();
    await expect(goToFile).toBeEnabled();
    await hoverCenter(page, goToFile);
    const tip = page.locator(TOOLTIP).first();
    await expect(tip).toBeVisible({timeout: 5_000});
    await expect(tip).toContainText(/fuzzy-find/i);
});

test("the menubar's own top-level triggers show styled tooltips", async ({page}) => {
    test.setTimeout(120_000);
    await page.addInitScript(() => {
        window.localStorage.setItem("praxam.settings", JSON.stringify({menuTooltips: true}));
    });
    await page.goto("/ide/?project=default");
    // The boot sentinel — the welcome card's HEADING, not the bare text
    // (a plain getByText also matches the viewer-mode placeholder span
    // once the mode switch renders it, and strict mode fails on two).
    await expect(page.getByRole("heading", {name: "No file open"})).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    // Hovering the Run & Go bar trigger itself shows its summary
    // tooltip (side=bottom under the bar).
    await hoverCenter(page, page.getByRole("menuitem", {name: /Run & Go/}).first());
    const tip = page.locator(TOOLTIP).first();
    await expect(tip).toBeVisible({timeout: 5_000});
    await expect(tip).toContainText(/execute scripts/i);
});
