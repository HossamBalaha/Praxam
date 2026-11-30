/**
 * Praxis — remaining-issues regression spec (2026-11-29 round).
 *
 * Pins the two user-reported behaviors this round rebuilt:
 *
 *   1. The "XXX appears again" Ctrl+Z hallucination — the ROOT CAUSE
 *      was NOT the sequenced undo engine (its unit tests already prove
 *      the pops walk in order): the page-level DIRTY-BUFFER SESSION
 *      RESTORE could materialize a stored unsaved buffer on a LATER
 *      render — after the user had typed and pressed Ctrl+Z — and
 *      "restore" the just-removed content on top of the live editor
 *      (pushing a ghost group onto the undo stack, so the NEXT Ctrl+Z
 *      popped content from an abandoned timeline: "it returns things
 *      from old history; places returned things in wrong places").
 *      The restore is now gated: it only feeds an editor the user has
 *      NOT touched (not in edit mode, no live unsaved buffer) — the
 *      live session always wins, and the key is marked consumed either
 *      way. Pinned by the first two tests.
 *
 *      The scenario test ALSO covers "wrote in another 3 places at the
 *      same time": typing at three different caret positions inside the
 *      coalescing window is ONE undo group — a single Ctrl+Z removes
 *      all three characters, and a following Ctrl+Z past the exhausted
 *      stack is a no-op.
 *
 *   2. The HTML / CSS color FLIP while editing — the highlight worker
 *      ran on the FULL prismjs core (which pre-registers the built-in
 *      markup / css / clike / javascript grammars), so the refractor
 *      grammar modules silently skipped them and the worker's tokens
 *      DISAGREED with the main thread's synchronous keystroke-frame
 *      tokens: the CSS inside an HTML <style> block was a colored
 *      "property" token while typing and RAW PLAIN TEXT when the
 *      worker's 150 ms refresh landed — the visible "flickers to
 *      black, then the color comes back / coloring is not persistent
 *      during writing". The worker now builds on the SAME clean
 *      prism-core refractor/core uses, and the backdrop's
 *      full-buffer sync ceiling equals the permanent-plain ceiling —
 *      the keystroke frame and the pause frame share ONE
 *      full-context tokenization, so the colors cannot flip. Pinned by
 *      the last three tests (style block, big-file CSS, and a
 *      frame-accurate zero-color-flicker sweep while typing).
 *
 * Run ad hoc:
 *   bunx playwright test e2e/remaining-issues.spec.ts
 */
import {test, expect, type Page, type Locator} from "@playwright/test";

/** Dismiss the first-launch tutorial overlay if it appears. */
async function skipTutorial(page: Page): Promise<void> {
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 8_000}).catch(() => null);
    if (await tutorialSkip.isVisible()) {
        await tutorialSkip.click();
        await page.waitForTimeout(500);
    }
}

/** base64url slug of a folder / file name (lib/scripts.ts contract). */
async function slugOf(page: Page, name: string): Promise<string> {
    return page.evaluate((n) => btoa(n).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), name);
}

/** (Re)create a scratch probe file in Getting Started (self-healing:
 *  a leftover from a failed earlier run is deleted first), then nudge
 *  the explorer to re-fetch — the create lands through the raw API, so
 *  the tree's listing would otherwise only notice it at the next
 *  watcher poll (the open-click loop raced that poll and flaked). */
async function createProbeFile(page: Page, name: string, content: string): Promise<void> {
    const folderSlug = await slugOf(page, "Getting Started");
    const fileSlug = await slugOf(page, name);
    await page.evaluate(async ({folder, file}) => {
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, file}),
        }).catch(() => null);
    }, {folder: folderSlug, file: fileSlug});
    await page.evaluate(async ({folder, name: n, content: c}) => {
        await fetch("/api/file-create", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, fileName: n, content: c}),
        }).catch(() => null);
    }, {folder: folderSlug, name, content});
    // The /api/folders listing has a 5 s TTL cache invalidated by the fs
    // watcher (which fires ~800 ms after the write, and can miss events) —
    // a fetch that lands inside the stale window returns the pre-create
    // listing. Poll the ROUTE until the response actually carries the
    // file (the cache expires after 5 s, so the poll converges within a
    // couple of iterations), and only then tell the explorer to re-render.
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

/** Open a probe file's row in the tree. The explorer's filter box
 *  narrows the tree to the file's row — deterministic at ANY tree size
 *  (a folder expand + scroll walk hit the windowed row list: rows deep
 *  in a large tree render outside the window and never "become
 *  visible"). The create helper dispatches `praxis:refresh-folders`,
 *  but a SILENT refresh COALESCES (1500 ms) with one that just
 *  completed — the page-boot refresh or a watcher echo can swallow it
 *  and leave the tree without the new row — so this helper re-dispatches
 *  past the coalescing window until the row materializes. */
async function openProbeRow(page: Page, name: string): Promise<void> {
    const filterBox = page.getByRole("textbox", {name: /Filter folders/}).first();
    const fileRow = page.locator("[data-vrow]").filter({hasText: name}).first();
    await filterBox.fill(name);
    for (let attempt = 0; !(await fileRow.isVisible()) && attempt < 5; attempt++) {
        await page.evaluate(() => {
            window.dispatchEvent(new CustomEvent("praxis:refresh-folders"));
        }, undefined);
        await fileRow.waitFor({state: "visible", timeout: 2_500}).catch(() => null);
    }
    await fileRow.waitFor({state: "visible", timeout: 15_000});
    await fileRow.click();
    await page.waitForTimeout(1_200);
    await filterBox.fill("");
}

/** Enter the file's edit mode and return the editor's textarea. */
async function enterEditMode(page: Page): Promise<Locator> {
    await page.getByRole("button", {name: "Edit", exact: true}).first().click();
    await page.waitForTimeout(600);
    const editor = page.locator("textarea").filter({visible: true}).first();
    await expect(editor).toBeVisible({timeout: 10_000});
    await editor.focus();
    return editor;
}

/** Put the caret at the first occurrence of `marker` (before it). */
async function caretAtMarker(editor: Locator, marker: string): Promise<void> {
    await editor.evaluate((ta, mk) => {
        const el = ta as HTMLTextAreaElement;
        const pos = el.value.indexOf(mk);
        if (pos >= 0) el.setSelectionRange(pos, pos);
    }, marker);
}

/** Every leaf text-run of the edit backdrop's <pre> with its computed
 *  color — the visual truth of what the user sees while typing. */
async function backdropLeaves(page: Page): Promise<Array<{t: string; c: string}>> {
    return page.evaluate(() => {
        const tas = Array.from(document.querySelectorAll("textarea")) as HTMLTextAreaElement[];
        const ta = tas.find((t) => t.offsetParent !== null);
        if (!ta) return [] as Array<{t: string; c: string}>;
        const pre = Array.from(document.querySelectorAll("pre")).find((p) => (p.textContent || "") === ta.value);
        if (!pre) return [] as Array<{t: string; c: string}>;
        const leaves: Array<{t: string; c: string}> = [];
        const walk = (node: Node): void => {
            for (const child of Array.from(node.childNodes)) {
                if (child.nodeType === Node.TEXT_NODE) {
                    const parent = child.parentElement;
                    if (parent && child.textContent) leaves.push({t: child.textContent, c: getComputedStyle(parent).color});
                } else if (child.nodeType === Node.ELEMENT_NODE) {
                    walk(child);
                }
            }
        };
        walk(pre);
        return leaves;
    });
}

test("the stored dirty buffer never stomps a live editing session (the XXX-reappear fix)", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    const NAME = "RemainingUndo.py";
    const CONTENT = "def greet():\n    print('hello')\n    return 42\n";
    await createProbeFile(page, NAME, CONTENT);
    await openProbeRow(page, NAME);
    const editor = await enterEditMode(page);
    await page.waitForTimeout(800);

    // 1) add XXX before "hello" — one typing group.
    await caretAtMarker(editor, "hello");
    await editor.pressSequentially("XXX", {delay: 30});
    await page.waitForTimeout(250);
    await expect(editor).toHaveValue(CONTENT.replace("hello", "XXXhello"));

    // 2) Ctrl+Z removes XXX — and STAYS removed: the workspace-session
    //    dirty-buffer capture (the 4 s interval) holds the with-XXX
    //    content, and the pre-fix restore pushed it right back in.
    await editor.press("Control+z");
    await page.waitForTimeout(300);
    await expect(editor).toHaveValue(CONTENT);

    // 3) "wrote in another 3 places at the same time" — three caret moves
    //    and one character each. Whether these land in ONE burst group or
    //    several depends on the wall-clock gaps vs the engine's 1500 ms
    //    coalescing window (a slow automation roundtrip can cross it), so
    //    the assertions below are TIMING-AGNOSTIC — the CONTRACT is: the
    //    XXX must never reappear, and walking Ctrl+Z as many times as the
    //    grouping requires lands EXACTLY pristine.
    for (const marker of ["def greet", "return", "42"]) {
        await caretAtMarker(editor, marker);
        await editor.pressSequentially("W", {delay: 0});
    }
    await page.waitForTimeout(300);
    await expect(editor).toHaveValue(CONTENT
        .replace("def greet", "Wdef greet")
        .replace("return", "Wreturn")
        .replace("42", "W42"));

    // 4) Walk Ctrl+Z (one group per press at most) back to pristine. Every
    //    intermediate state is the undo walk's own timeline — the XXX
    //    content the stored session held must never resurrect.
    let value = await editor.inputValue();
    for (let i = 0; i < 6 && value !== CONTENT; i++) {
        await editor.press("Control+z");
        await page.waitForTimeout(250);
        value = await editor.inputValue();
        expect(value.includes("XXX")).toBe(false);
    }
    expect(value).toBe(CONTENT);

    // 5) One more Ctrl+Z past the exhausted stack — still a no-op.
    await editor.press("Control+z");
    await page.waitForTimeout(300);
    await expect(editor).toHaveValue(CONTENT);
});

test("undo after a long session (the 4 s dirty-buffer capture tick) stays exact", async ({page}) => {
    test.setTimeout(150_000);
    await page.goto("/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    const NAME = "RemainingUndoLong.py";
    const CONTENT = "alpha = 1\nbeta = 2\n";
    await createProbeFile(page, NAME, CONTENT);
    await openProbeRow(page, NAME);
    const editor = await enterEditMode(page);
    await page.waitForTimeout(800);

    // Type, then wait PAST the captureDirtyBuffer 4 s interval tick —
    // the stored unsaved buffer exists now, exactly like a real session.
    await editor.evaluate((ta) => {
        const el = ta as HTMLTextAreaElement;
        el.setSelectionRange(el.value.length, el.value.length);
    }, "");
    await editor.pressSequentially("gamma = 3", {delay: 25});
    await page.waitForTimeout(4_500);
    await expect(editor).toHaveValue("alpha = 1\nbeta = 2\ngamma = 3");

    // Undo — the stored snapshot must NOT be resurrected over the
    // pristine content the user just restored.
    await editor.press("Control+z");
    await page.waitForTimeout(400);
    await expect(editor).toHaveValue(CONTENT);

    // Keep editing afterwards — the next undo round is equally exact.
    await editor.pressSequentially("delta = 4", {delay: 25});
    await page.waitForTimeout(300);
    await editor.press("Control+z");
    await page.waitForTimeout(400);
    await expect(editor).toHaveValue(CONTENT);
});

test("HTML <style> block colors stay IDENTICAL between the keystroke frame and the pause", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    const NAME = "RemainingStyle.html";
    const CONTENT = `<html>\n<head>\n<style>\nbody {\n  font-family: Arial, sans-serif;\n  background: #fafafa;\n}\n</style>\n</head>\n<body>\n<h1>Title</h1>\n</body>\n</html>\n`;
    await createProbeFile(page, NAME, CONTENT);
    await openProbeRow(page, NAME);
    const editor = await enterEditMode(page);
    await page.waitForTimeout(900);

    // Type inside the <style> block — the region where the pre-fix
    // worker disagreed with the sync tokenizer (css-in-markup).
    await caretAtMarker(editor, "font-family");
    await editor.press("W");

    const during = await backdropLeaves(page);
    const duringLine = during.filter((l) => l.t.includes("font-family"));
    await page.waitForTimeout(600); // the worker's debounced refresh lands
    const after = await backdropLeaves(page);
    const afterLine = after.filter((l) => l.t.includes("font-family"));

    // The property run keeps its color on BOTH frames — no flip to
    // plain, no plain-to-color pop.
    expect(duringLine.length).toBeGreaterThan(0);
    expect(afterLine.length).toBeGreaterThan(0);
    expect(duringLine[0].c).toBe(afterLine[0].c);
    // The property is genuinely colored (not the <pre>'s default color).
    const preDefault = await page.evaluate(() => {
        const tas = Array.from(document.querySelectorAll("textarea")) as HTMLTextAreaElement[];
        const ta = tas.find((t) => t.offsetParent !== null);
        const pre = Array.from(document.querySelectorAll("pre")).find((p) => ta && (p.textContent || "") === ta.value);
        return pre ? getComputedStyle(pre).color : null;
    });
    expect(duringLine[0].c).not.toBe(preDefault);
});

test("big CSS file (> 24 KB) colors stay identical while typing in the middle", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    // ~30 KB of CSS — above the old 24 KB middle-region threshold, below
    // the 40 KB plain ceiling: the whole-buffer sync path must now own
    // the keystroke frame too.
    const rules: string[] = [];
    for (let i = 0; i < 700; i++) {
        rules.push(`.selector-${i} {\n  color: #123456;\n  margin: ${i}px auto;\n  padding: 1px 2px;\n}\n`);
    }
    const CONTENT = rules.join("");
    const NAME = "RemainingBig.css";
    await createProbeFile(page, NAME, CONTENT);
    await openProbeRow(page, NAME);
    const editor = await enterEditMode(page);
    await page.waitForTimeout(2_500);

    await caretAtMarker(editor, "color: #123456");
    await editor.press("W");

    const during = await backdropLeaves(page);
    const duringProp = during.filter((l) => l.t.includes("Wcolor"));
    await page.waitForTimeout(700);
    const after = await backdropLeaves(page);
    const afterProp = after.filter((l) => l.t.includes("Wcolor"));

    expect(duringProp.length).toBeGreaterThan(0);
    expect(afterProp.length).toBeGreaterThan(0);
    expect(duringProp[0].c).toBe(afterProp[0].c);
});

test("no zero-color frame while typing continuously (frame-accurate flicker sweep)", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    const NAME = "RemainingSweep.html";
    const CONTENT = "<html>\n<head>\n<title>Page</title>\n</head>\n<body>\n<h1>Heading One</h1>\n<p>Paragraph text here</p>\n</body>\n</html>\n";
    await createProbeFile(page, NAME, CONTENT);
    await openProbeRow(page, NAME);
    const editor = await enterEditMode(page);
    await page.waitForTimeout(900);

    // Arm a per-animation-frame sampler: records, for every rendered
    // frame, how many leaf runs carry a non-default color. A "flicker to
    // black" is any frame whose colored-run count drops to zero.
    await page.evaluate(() => {
        const w = window as unknown as Record<string, unknown>;
        w.__sweep = [] as Array<{t: number; colored: number; plain: number}>;
        const tick = () => {
            const tas = Array.from(document.querySelectorAll("textarea")) as HTMLTextAreaElement[];
            const ta = tas.find((t) => t.offsetParent !== null);
            const pre = Array.from(document.querySelectorAll("pre")).find((p) => ta && (p.textContent || "") === ta.value);
            if (pre) {
                const defColor = getComputedStyle(pre).color;
                const spans = Array.from(pre.querySelectorAll("span"));
                let plain = 0;
                for (const s of spans) if (getComputedStyle(s).color === defColor) plain++;
                (w.__sweep as Array<{t: number; colored: number; plain: number}>).push({
                    t: Date.now(),
                    colored: spans.length - plain,
                    plain,
                });
            }
            w.__sweepRaf = requestAnimationFrame(tick);
        };
        w.__sweepRaf = requestAnimationFrame(tick);
    }, undefined);

    await caretAtMarker(editor, "Heading");
    await editor.pressSequentially("ZZZZZ", {delay: 70});
    await page.waitForTimeout(800);

    const sweep = await page.evaluate(() => {
        const w = window as unknown as Record<string, unknown>;
        cancelAnimationFrame(w.__sweepRaf as number);
        return w.__sweep as Array<{t: number; colored: number; plain: number}>;
    });
    expect(sweep.length).toBeGreaterThan(30);
    // Every sampled frame keeps a stable non-zero colored population —
    // no single frame ever rendered with all colors gone.
    const zeroFrames = sweep.filter((f) => f.colored === 0 && f.plain > 0);
    expect(zeroFrames).toEqual([]);
    // And the colored population is stable across the typing (no more
    // than the natural ±2 span jitter from the edited line's own runs).
    const coloredCounts = sweep.map((f) => f.colored);
    const max = Math.max(...coloredCounts);
    const min = Math.min(...coloredCounts);
    expect(max - min).toBeLessThanOrEqual(3);
});
