/**
 * Praxis — zigzag-alignment regression spec (this round's view-mode
 * fix): the CodeViewSurface spell chips (the wavy "zigzags") and the gutter
 * metric they position from must land ON the glyphs, not a gutter-width to
 * the left.
 *
 * Pins the fix for the report: "in view mode for CSS, .toml and other
 * languages, the zigzags are misaligned with the actual text/words". The
 * pre-fix CodeViewSurface gutter test matched the LINE-ROW span (its text
 * is "1" + the code — never a pure number), so the gutter was never
 * detected, codeLeft fell back to the pre's paddingLeft (0 in the source
 * views) and every chip rendered ~55 px left of its word. The fix locates
 * the gutter chip by CLASS (.linenumber / .react-syntax-highlighter-line-
 * number), which both render pipelines paint.
 *
 * The measurement is exact: each misspelled word's TRUE glyph rect is read
 * with the Range API from the highlighted pre's text nodes and compared
 * with the absolutely-positioned chip's rect.
 *
 * Run ad hoc:
 *   bunx playwright test e2e/zigzag-alignment.spec.ts
 */
import {test, expect, type Page} from "@playwright/test";

// How long to wait for the spell check to land its chips (the 500 ms
// debounce + the /api/spell round-trip + the re-render can stretch on a
// cold dev server — poll instead of a fixed sleep).
const SPELL_TIMEOUT_MS = 20_000;

// Dismiss the first-launch tutorial overlay if it appears.
async function skipTutorial(page: Page): Promise<void> {
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 8_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(500);
    }
}

// base64url slug of a folder / file name (lib/scripts.ts contract).
async function slugOf(page: Page, name: string): Promise<string> {
    return page.evaluate((n) => btoa(n).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), name);
}

// CSS probe: "comennt" (line 1) and "valeu" (line 3) misspell — both inside
// comments, the text the CSS spell tokenizer checks (identifier values are
// skipped by design, so the probe keeps both words in comment positions).
const CSS_PROBE = `/* comennt above */
body { color: red; }
/* valeu below */
`;

// TOML probe: "ownr" (line 1) and "valeu" (line 2) misspell.
const TOML_PROBE = `[ownr]
name = "valeu"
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
        window.dispatchEvent(new CustomEvent("praxis:refresh-folders"));
    }, undefined);
}

// Open a probe file's row in the tree via the filter box.
async function openProbeRow(page: Page, name: string): Promise<void> {
    const filterBox = page.getByRole("textbox", {name: /Filter folders/}).first();
    const fileRow = page.locator("[data-vrow]").filter({hasText: name}).first();
    await filterBox.fill(name);
    await fileRow.waitFor({state: "visible", timeout: 15_000});
    await fileRow.click();
    await page.waitForTimeout(2_000);
    await filterBox.fill("");
}

// Measure every spell chip against the TRUE glyph rect of its word (the
// Range API walks the pre's text nodes). Returns one row per chip.
async function measureZigzagAlignment(page: Page): Promise<Array<{ word: string; dx: number; dy: number; widthErr: number }>> {
    return page.evaluate(() => {
        const out: Array<{ word: string; dx: number; dy: number; widthErr: number }> = [];
        // The spell chips: absolutely-positioned spans with a .spell-miss child.
        const chips = Array.from(document.querySelectorAll<HTMLElement>(".spell-miss"))
            .map((el) => el.parentElement)
            .filter((p): p is HTMLElement => p instanceof HTMLElement && p.style.position === "absolute");
        const host = chips[0]?.closest("div.relative");
        const pre = host ? host.querySelector("pre") : document.querySelector("pre");
        if (!pre) return out;
        // Walk all TEXT NODES of the pre; find each word's true client rect.
        const walker = document.createTreeWalker(pre, NodeFilter.SHOW_TEXT);
        const textNodes: Text[] = [];
        while (walker.nextNode()) textNodes.push(walker.currentNode as Text);
        for (const chip of chips) {
            const chipRect = chip.getBoundingClientRect();
            const word = (chip.textContent || "").trim();
            let best: DOMRect | null = null;
            for (const node of textNodes) {
                const idx = node.data.indexOf(word);
                if (idx >= 0) {
                    const range = document.createRange();
                    range.setStart(node, idx);
                    range.setEnd(node, idx + word.length);
                    const rect = range.getBoundingClientRect();
                    if (!best || rect.left < best.left) best = rect;
                }
            }
            if (best) {
                out.push({
                    word,
                    dx: chipRect.left - best.left,
                    dy: chipRect.top - best.top,
                    widthErr: chipRect.width - best.width,
                });
            }
        }
        return out;
    });
}

for (const [name, content] of [
    ["ZigzagCssAlignProbe.css", CSS_PROBE],
    ["ZigzagTomlAlignProbe.toml", TOML_PROBE],
] as Array<[string, string]>) {
    test(`the view-mode spell zigzags align pixel-perfect with the glyphs (${name})`, async ({page}) => {
        test.setTimeout(120_000);
        await page.goto("/?project=default");
        await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
        await skipTutorial(page);
        await createProbeFile(page, name, content);
        await openProbeRow(page, name);
        // Poll for the spell chips (the wavy zigzags) to render — the
        // spell check lands after a 500 ms debounce + a round-trip.
        const deadline = Date.now() + SPELL_TIMEOUT_MS;
        let rows: Array<{ word: string; dx: number; dy: number; widthErr: number }> = [];
        while (Date.now() < deadline) {
            await page.waitForTimeout(800);
            rows = await measureZigzagAlignment(page);
            if (rows.length >= 2) break;
        }
        // Both misspelled words carry chips.
        expect(rows.length).toBeGreaterThanOrEqual(2);
        for (const row of rows) {
            // The horizontal offset must be sub-pixel (the pre-fix bug was
            // the full gutter width to the LEFT: dx = -55.25).
            expect(Math.abs(row.dx)).toBeLessThan(1.5);
            // The word width must match exactly (the glyph advance probe).
            expect(Math.abs(row.widthErr)).toBeLessThan(1.5);
            // The vertical offset is the box-top vs text-top half-leading
            // (~1 px) — the wavy underline itself sits on the row baseline.
            expect(Math.abs(row.dy)).toBeLessThan(3);
        }

        // Clean the probe file out of the project so the suite leaves no
        // residue in the app's working tree.
        await page.evaluate(async ({folder, probe}) => {
            const probeSlug = btoa(probe).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
            await fetch("/api/file-delete", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({folder, file: probeSlug}),
            }).catch(() => null);
        }, {folder: await slugOf(page, "Getting Started"), probe: name});
    });
}
