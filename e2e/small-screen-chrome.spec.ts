/**
 * Praxam — small-screen chrome spec. Pins the narrow-window fixes for the
 * "the editor icons and options are getting messy on smaller screens;
 * some icons/buttons get above the filename" report, in BOTH view and
 * edit modes, for the Python editor AND the non-Python FileViewer:
 *
 *   1. Every MENUBAR menu stays reachable at narrow widths — the menu row
 *      is its own horizontally-scrollable strip now (it used to be
 *      `shrink-0`, so below ~1040px the right-side menus — Git,
 *      Collaborate, Focus, Examples, Help — were cut off, present in the
 *      DOM but unreachable with the pointer).
 *   2. The editor chrome rows (sticky headers + toolbars) have NO
 *      overlapping controls — measured with real DOM geometry
 *      (parent/child containment pairs excluded), for python view/edit
 *      and txt view/edit.
 *
 * Run ad hoc:
 *   PRAXAM_E2E_SERVER=prod bunx playwright test e2e/small-screen-chrome.spec.ts
 */
import {test, expect, type Page} from "@playwright/test";

/** Dismiss the first-launch tutorial overlay if it appears. */
async function skipTutorial(page: Page): Promise<void> {
    // The tutorial overlay only mounts on the FIRST load of a context
    // (praxam.tutorial-done persists) — and it appears within a couple
    // of seconds of the app shell, so a short window is enough. The old
    // 30 s wait burned the whole test budget across this spec's FOUR
    // navigations (only the first can ever show it).
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 5_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(400);
    }
}

/** base64url slug of a folder / file name (lib/scripts.ts contract). */
async function slugOf(page: Page, name: string): Promise<string> {
    return page.evaluate((n) => btoa(n).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), name);
}

test("Every menubar menu stays reachable on narrow screens (the scrollable menu row)", async ({page}) => {
    test.setTimeout(180_000);
    for (const width of [900, 740]) {
        await page.setViewportSize({width, height: 640});
        await page.goto("/ide/?project=default");
        await page.waitForSelector("[data-vrow]", {timeout: 60_000}).catch(() => null);
        await skipTutorial(page);

        // The menu row is a horizontal scroller — every menu renders with
        // a real box (nothing display:none'd away), and the LAST menu
        // (Help) can be scrolled INTO the viewport.
        const verdict = await page.evaluate(() => {
            const bar = document.querySelector("[role='menubar']");
            if (!bar) return {ok: false, why: "no menubar"};
            const items = Array.from(bar.querySelectorAll<HTMLElement>("[role='menuitem']"));
            const hidden = items.filter((el) => el.getBoundingClientRect().width === 0).length;
            const style = window.getComputedStyle(bar);
            const scrollable = style.overflowX === "auto" || style.overflowX === "scroll";
            const labels = items.map((el) => (el.textContent ?? "").replace(/\s+/g, " ").trim());
            const help = items[items.length - 1];
            const before = help ? help.getBoundingClientRect().right : 0;
            if (bar.scrollWidth > bar.clientWidth) {
                bar.scrollLeft = bar.scrollWidth;
            }
            const after = help ? Math.round(help.getBoundingClientRect().right) : 0;
            return {
                ok: hidden === 0 && !!help,
                scrollable,
                count: items.length,
                hidden,
                labels,
                helpBeforeScroll: Math.round(before),
                helpAfterScroll: after,
                vw: window.innerWidth,
            };
        });
        expect(verdict.why, "the menubar exists").toBeUndefined();
        // Every one of the 14+ menus renders (none display:none'd away).
        expect(verdict.hidden, `at ${width}px no menu is zero-width`).toBe(0);
        expect((verdict.count ?? 0)).toBeGreaterThanOrEqual(14);
        // The row is the scrollable strip, and scrolling reaches the end.
        expect(verdict.scrollable, `at ${width}px the menu row scrolls`).toBe(true);
        expect(verdict.helpAfterScroll, `at ${width}px Help scrolls into view (right=${verdict.helpAfterScroll} vs vw=${verdict.vw})`).toBeLessThanOrEqual((verdict.vw ?? 0) + 1);
        // And back to the start: File is still reachable.
        const backLeft = await page.evaluate(() => {
            const bar = document.querySelector("[role='menubar']");
            if (!bar) return -1;
            bar.scrollLeft = 0;
            return Math.round(bar.querySelector<HTMLElement>("[role='menuitem']")?.getBoundingClientRect().left ?? -1);
        });
        expect(backLeft).toBeGreaterThanOrEqual(0);
    }
});

test("The editor chrome has no overlapping controls at narrow widths (view + edit, py + txt)", async ({page}) => {
    test.setTimeout(240_000);
    // Boot the app ONCE first: the fixture page starts on about:blank,
    // where a relative-URL fetch has no origin — the probe creation
    // below must run on the app's origin.
    await page.goto("/ide/?project=default", {timeout: 60_000});
    await page.getByRole("menuitem", {name: "File"}).waitFor({state: "visible", timeout: 60_000});
    const gettingStarted = await slugOf(page, "Getting Started");
    const helloPraxam = await slugOf(page, "HelloPraxam.py");
    // The old txt target (Documents/Notes.txt) was consolidated into the
    // NESTED "Data & Docs/Documents" folder, and the deep-link boot only
    // resolves TOP-LEVEL folder slugs — so the spec carries its own txt
    // probe in "Getting Started" (created idempotently below).
    const notesTxt = await slugOf(page, "NarrowChromeProbe.txt");
    const py = `/ide/?project=default&folder=${gettingStarted}&file=${helloPraxam}`;
    const txt = `/ide/?project=default&folder=${gettingStarted}&file=${notesTxt}`;
    await page.evaluate(async ({folder, name}) => {
        await fetch("/api/file-create", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, fileName: name, content: "Narrow-width chrome probe.\n"}),
        }).catch(() => null);
    }, {folder: gettingStarted, name: "NarrowChromeProbe.txt"});
    for (const width of [900, 740]) {
        await page.setViewportSize({width, height: 640});
        for (const [label, url] of [["python", py], ["txt", txt]] as const) {
            await page.goto(url);
            await skipTutorial(page);
            await page.waitForTimeout(2_500);
            for (const mode of ["view", "edit"] as const) {
                if (mode === "edit") {
                    await page.getByRole("button", {name: /Edit/i}).first().click().catch(() => null);
                    await page.waitForTimeout(900);
                }
                const overlaps = await page.evaluate(() => {
                    // Every visible button in the sticky headers + toolbars;
                    // parent/child containment pairs are excluded — a real
                    // overlap is two DISTINCT controls sharing pixels.
                    const controls: Array<{r: DOMRect; el: HTMLElement; label: string}> = [];
                    const hosts = Array.from(document.querySelectorAll<HTMLElement>(".sticky.top-0, [role='toolbar']"));
                    for (const host of hosts) {
                        if (host.getBoundingClientRect().width === 0) continue;
                        for (const el of Array.from(host.querySelectorAll<HTMLElement>("button"))) {
                            const r = el.getBoundingClientRect();
                            if (r.width === 0 || r.height === 0) continue;
                            const label = (el.getAttribute("aria-label") ?? el.textContent ?? "")
                                .replace(/\s+/g, " ").trim().slice(0, 30);
                            controls.push({r, el, label});
                        }
                    }
                    const found: string[] = [];
                    for (let i = 0; i < controls.length; i++) {
                        for (let j = i + 1; j < controls.length; j++) {
                            const a = controls[i];
                            const b = controls[j];
                            if (a.el.contains(b.el) || b.el.contains(a.el)) continue;
                            const ox = Math.min(a.r.right, b.r.right) - Math.max(a.r.x, b.r.x);
                            const oy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.y, b.r.y);
                            if (ox > 2 && oy > 2) found.push(`"${a.label}" ∩ "${b.label}"`);
                        }
                    }
                    return found;
                });
                expect(overlaps, `${label} ${mode} @${width}px — no overlapping controls`).toEqual([]);
            }
        }
    }
});
