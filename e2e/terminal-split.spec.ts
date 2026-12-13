/**
 * Praxam — terminal split spec (#96).
 *
 * The terminal panel's split support (src/components/terminal-panel.tsx):
 * a Split DROPDOWN ("New shell in split" — a fresh shell lands in a
 * side pane, existing sessions can move in), a ratio-driven vertical
 * RESIZE handle (role="separator", keyboard arrows ±5%, clamped
 * 20–80%) and a close action that keeps the session alive as a tab.
 *
 * This spec walks the whole lifecycle:
 *   open ▸ one pane → Split ▸ two panes + separator → distinct
 *   commands in BOTH panes with output in each → keyboard-resize the
 *   separator (aria-valuenow moves) → close the split ▸ back to one
 *   pane, the sessions stay as tabs.
 *
 * The Terminal tab is an EXECUTION surface gated behind workspace
 * trust (#69) — the suite-wide trust seed (e2e/
 * trusted-workspace-setup.ts + playwright.config.ts use.storageState)
 * keeps it enabled for this spec.
 *
 * Run ad hoc:
 *   PRAXAM_E2E_SERVER=prod bunx playwright test e2e/terminal-split.spec.ts
 */
import {expect, test, type Page} from "@playwright/test";

/** The terminal panel's stable tutorial hook. */
const TERMINAL_PANEL = "[data-tutorial=\"terminal-panel\"]";
/** The split side pane's stable tutorial hook (#64/#65). */
const SPLIT_PANE = "[data-tutorial=\"terminal-split\"]";

async function skipTutorial(page: Page): Promise<void> {
    const skip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await skip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
    if (await skip.isVisible()) {
        await skip.click();
        await page.waitForTimeout(500);
    }
}

/** Open the bottom panel (View ▸ Bottom Panel) and switch to the
 *  Terminal tab (the verify-refresh-and-menus.mjs pattern). */
async function openTerminalTab(page: Page): Promise<void> {
    await page.getByRole("menuitem", {name: "View", exact: true}).click();
    const toggle = page.getByRole("menuitemcheckbox", {name: "Bottom Panel"}).first();
    await toggle.waitFor({state: "visible", timeout: 15_000});
    // Only click when the panel is actually closed — clicking an open
    // panel's checkbox would CLOSE it.
    if ((await toggle.getAttribute("aria-checked")) !== "true") {
        await toggle.click();
    }
    await page.keyboard.press("Escape");
    const terminalTab = page.getByRole("tab", {name: "Terminal"});
    await terminalTab.waitFor({state: "visible", timeout: 20_000});
    await terminalTab.click();
}

test("terminal split: two panes, per-pane shells, keyboard resize, close back to one pane", async ({page}) => {
    test.setTimeout(240_000);
    // Pin the viewport (smoke.spec.ts #75): mid-width layout breakpoints
    // change which chrome mounts first.
    await page.setViewportSize({width: 1366, height: 800});
    await page.goto("/ide/?project=default", {timeout: 60_000});
    await page.waitForSelector("[data-vrow]", {timeout: 60_000});
    await skipTutorial(page);

    // The bottom-panel tab strip only renders with a FILE open (the
    // panel lives in the editor column) — open one first (the shared
    // filter-box pattern).
    const filterBox = page.locator('input[aria-label="Filter folders and scripts"]');
    await filterBox.fill("HelloPraxam");
    const fileRow = page.locator("[data-vrow]").filter({hasText: "HelloPraxam.py"}).first();
    await fileRow.waitFor({state: "visible", timeout: 30_000});
    await fileRow.click();
    await page.waitForTimeout(1_200);
    await filterBox.fill("");
    await page.waitForTimeout(500);

    // Open the Terminal — a shell session AUTO-STARTS on first reveal
    // (terminal-panel.tsx's mount effect), so the input line becomes
    // usable without touching the toolbar.
    await openTerminalTab(page);
    const panel = page.locator(TERMINAL_PANEL);
    await expect(panel).toBeVisible({timeout: 30_000});
    const mainInput = page.locator('input[aria-label="Terminal input"]');
    await expect(mainInput).toBeEnabled({timeout: 30_000});

    // Exactly ONE pane before the split: no side pane, no separator.
    await expect(page.locator(SPLIT_PANE)).toHaveCount(0);
    await expect(panel.getByRole("separator")).toHaveCount(0);

    // ── Split (a DROPDOWN now, #64): "New shell in split" ──────────
    await panel.getByRole("button", {name: /^Split/}).click();
    const newShellInSplit = page.getByRole("menuitem", {name: "New shell in split"});
    await newShellInSplit.waitFor({state: "visible", timeout: 15_000});
    await newShellInSplit.click();

    // The second pane + the vertical resize handle appear.
    const splitPane = page.locator(SPLIT_PANE);
    await expect(splitPane).toBeVisible({timeout: 30_000});
    const separator = page.getByRole("separator", {name: "Resize terminal split panes"});
    await expect(separator).toBeVisible({timeout: 10_000});
    await expect(separator).toHaveAttribute("aria-orientation", "vertical");

    // ── Distinct commands in each pane; both outputs render ────────
    const sideInput = page.locator('input[aria-label="Terminal split pane input"]');
    await expect(sideInput).toBeEnabled({timeout: 30_000});

    await mainInput.fill("echo praxam-term-main-A1");
    await mainInput.press("Enter");
    await sideInput.fill("echo praxam-term-side-B2");
    await sideInput.press("Enter");

    // The main pane's mark renders in the panel but NEVER in the side
    // pane; the side pane's mark renders in the side pane (the two
    // scrollbacks are independent buffers).
    await expect(panel).toContainText("praxam-term-main-A1", {timeout: 30_000});
    await expect(splitPane).not.toContainText("praxam-term-main-A1");
    await expect(splitPane).toContainText("praxam-term-side-B2", {timeout: 30_000});

    // ── Keyboard-resize the separator (#60) ────────────────────────
    // The ratio is aria-valuenow (the main pane's share, default 50,
    // clamped 20–80); ArrowLeft shrinks it by 5. Focus first — the
    // handle is tabIndex={0} and listens on its own keydown.
    await expect(separator).toHaveAttribute("aria-valuenow", "50");
    await separator.focus();
    await page.keyboard.press("ArrowLeft");
    await expect(separator).toHaveAttribute("aria-valuenow", "45");
    // ArrowRight restores it.
    await page.keyboard.press("ArrowRight");
    await expect(separator).toHaveAttribute("aria-valuenow", "50");

    // ── Close the split pane ──────────────────────────────────────
    // The Split dropdown's close action (also on the pane's own header
    // X) — the session STAYS open as a tab.
    await panel.getByRole("button", {name: /^Split/}).click();
    const closeSplit = page.getByRole("menuitem", {name: "Close split pane"});
    await closeSplit.waitFor({state: "visible", timeout: 15_000});
    await closeSplit.click();

    // Back to ONE pane: the side pane and the separator are gone…
    await expect(page.locator(SPLIT_PANE)).toHaveCount(0);
    await expect(panel.getByRole("separator")).toHaveCount(0);
    // …the main session is still alive (its output + a usable input)…
    await expect(panel).toContainText("praxam-term-main-A1");
    await expect(mainInput).toBeEnabled();
    // …and both sessions remain as tabs in the session toolbar
    // (the shell that lived in the split pane survived the close).
    await expect(panel.getByRole("tab")).toHaveCount(2);
});
