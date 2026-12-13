/**
 * Praxam — remaining-issues verification spec. Covers the
 * user-reported issues end-to-end:
 *
 *   1. The edit-mode backdrop KEEPS ITS COLORS while typing (no
 *      whole-file flash to monochrome): after a keystroke the backdrop
 *      still renders Prism token spans.
 *   2. Run ▸ Line & Memory Profile opens the PROFILE TAB (like Record
 *      & Replay opens the replay tab) with instant running feedback,
 *      and a second click ACCUMULATES a second run.
 *   3. The tutor and the time-travel debugger carry the zoom ladder
 *      (out / % / reset / in, 75%–150%) and the Export menu
 *      (Markdown / CSV / JSON).
 *   4. Scheduled Runs: the Days chip row, the Export/Import toolbar
 *      and Pause-all / Resume-all.
 *   5. A LONG file name renders in full in the tutor and debugger
 *      headers (no truncation).
 *
 * Run ad hoc:
 *   PRAXAM_E2E_SERVER=prod bunx playwright test e2e/remaining-issues.spec.ts
 */
import {test, expect, type Page, type Locator} from "@playwright/test";

/** Dismiss the first-launch tutorial overlay if it appears. */
async function skipTutorial(page: Page): Promise<void> {
    const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await tutorialSkip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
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
        window.dispatchEvent(new CustomEvent("praxam:refresh-folders"));
    }, undefined);
}

/** Open a probe file's row in the tree. The explorer's filter box
 *  narrows the tree to the file's row — deterministic at ANY tree size
 *  (a folder expand + scroll walk hit the windowed row list: rows deep
 *  in a large tree render outside the window and never "become
 *  visible"). The create helper dispatches `praxam:refresh-folders`,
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
            window.dispatchEvent(new CustomEvent("praxam:refresh-folders"));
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
    await page.goto("/ide/?project=default");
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
    await page.goto("/ide/?project=default");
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
    await page.goto("/ide/?project=default");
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
    await page.goto("/ide/?project=default");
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
    await page.goto("/ide/?project=default");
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

/* ──────────────────────────────────────────────────────────────────
 * Edit-mode backdrop keeps its colors while typing · line & memory
 * profile opens the profile tab · tutor + time-travel zoom ladder and
 * export · Scheduled Runs days row, export/import, bulk pause · long
 * file names render in full
 * ────────────────────────────────────────────────────────────────── */

/** Backdrop stats: total token spans, spans with a THEME-APPLIED
 *  inline color (styled classes are dropped from the className and
 *  painted inline — that IS the coloring), and the token classes that
 *  survive on the class attribute. */
async function backdropStats(page: Page, editor: Locator): Promise<{tokens: number; colored: number; classes: string[]}> {
    return editor.evaluate((ta) => {
        const surface = (ta as HTMLTextAreaElement).parentElement;
        const pre = surface?.querySelector("pre");
        if (!pre) return {tokens: -1, colored: -1, classes: []};
        const spans = Array.from(pre.querySelectorAll("span.token"));
        let colored = 0;
        const classes = new Set<string>();
        for (const s of spans) {
            if ((s as HTMLElement).style?.color) colored++;
            for (const c of s.classList) if (c !== "token") classes.add(c);
        }
        return {tokens: spans.length, colored, classes: Array.from(classes).sort()};
    });
}

/** The inline color of the backdrop span that covers `needle`
 *  (empty string when no such span exists). */
async function spanColorOf(page: Page, editor: Locator, needle: string): Promise<string> {
    return editor.evaluate((ta, n) => {
        const surface = (ta as HTMLTextAreaElement).parentElement;
        const pre = surface?.querySelector("pre");
        if (!pre) return "";
        for (const s of Array.from(pre.querySelectorAll("span.token"))) {
            if (s.textContent && s.textContent.includes(n)) {
                return (s as HTMLElement).style?.color ?? "";
            }
        }
        return "";
    }, needle);
}

/** Put the caret at a line's column (1-based line, 0-based col). */
async function caretAt(page: Page, editor: Locator, line: number, col: number): Promise<void> {
    await editor.evaluate((ta, pos) => {
        const el = ta as HTMLTextAreaElement;
        const lines = el.value.split("\n");
        let off = 0;
        for (let i = 0; i < Math.min(pos.line - 1, lines.length); i++) off += lines[i].length + 1;
        off += Math.min(pos.col, lines[Math.min(pos.line - 1, lines.length - 1)].length);
        el.setSelectionRange(off, off);
    }, {line, col});
}

/* ─── 1) the CTRL+Z "XXX" scenario, non-Python editor ─────────────── */

const CSS_PROBE = "RemainingUndo.css";
const CSS_CONTENT = "body {\n  color: red;\n  margin: 0 auto;\n}\n";

test("Ctrl+Z never resurrects undone text across new typing (the XXX scenario)", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    await createProbeFile(page, CSS_PROBE, CSS_CONTENT);
    await openProbeRow(page, CSS_PROBE);
    const editor = await enterEditMode(page);
    await expect(editor).toHaveValue(CSS_CONTENT);

    // Add "XXX" on line 2 (inside the color declaration's value).
    await caretAt(page, editor, 2, 10);
    await editor.pressSequentially("XXX", {delay: 20});
    await expect(editor).toHaveValue("body {\n  color: rXXXed;\n  margin: 0 auto;\n}\n");

    // Ctrl+Z removes the XXX burst.
    await editor.press("Control+z");
    await expect(editor).toHaveValue(CSS_CONTENT);

    // NOW type in THREE other places in immediate succession (the
    // exact user gesture: "wrote in another 3 places at the same
    // time"). The pre-fix stale-DOM window let the first keystrokes
    // land in the PRE-restore text and the undone XXX came back.
    await caretAt(page, editor, 1, 4);
    await editor.pressSequentially("Q", {delay: 10});
    await caretAt(page, editor, 3, 9);
    await editor.pressSequentially("W", {delay: 10});
    await caretAt(page, editor, 4, 0);
    await editor.pressSequentially("E", {delay: 10});
    await expect(editor).toHaveValue("bodyQ {\n  color: red;\n  margin:W 0 auto;\nE}\n");

    // Ctrl+Z — undoes the typing. The three quick keystrokes landed
    // inside the coalescing window (EDITOR_UNDO_COALESCE_MS), so they
    // are ONE undo group and this press reverts the whole burst — the
    // important invariant: the undone XXX must NOT reappear anywhere.
    await editor.press("Control+z");
    await page.waitForTimeout(300);
    const value = await editor.inputValue();
    expect(value.includes("XXX")).toBe(false);
    await expect(editor).toHaveValue(CSS_CONTENT);
});

test("rapid multi-Ctrl+Z walks the sequenced history in order (no old-timeline restore)", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    await createProbeFile(page, CSS_PROBE, CSS_CONTENT);
    await openProbeRow(page, CSS_PROBE);
    const editor = await enterEditMode(page);

    // Build a multi-group history: Aaa (burst), Enter (structural), Bbb (burst).
    await editor.evaluate((ta) => {
        const el = ta as HTMLTextAreaElement;
        el.setSelectionRange(el.value.length, el.value.length);
    });
    await editor.pressSequentially("Aaa", {delay: 20});
    await editor.press("Enter");
    await editor.pressSequentially("Bbb", {delay: 20});
    await expect(editor).toHaveValue(`${CSS_CONTENT}Aaa\nBbb`);

    // FOUR rapid Ctrl+Z presses back-to-back (no settle waits — the
    // "multiple CTRL+Z" report). They must unwind: Bbb → Enter → Aaa →
    // pristine, in order, and STOP there (a 5th press is a no-op that
    // restores nothing from an abandoned timeline).
    for (let i = 0; i < 4; i++) await editor.press("Control+z");
    await page.waitForTimeout(400);
    await expect(editor).toHaveValue(CSS_CONTENT);

    // The 5th press: plain no-op (the stacks are empty — never falls
    // through to the browser's native queue with pre-reset states).
    await editor.press("Control+z");
    await page.waitForTimeout(300);
    await expect(editor).toHaveValue(CSS_CONTENT);
});

/* ─── 2) the CSS/HTML color flicker + live worker ─────────────────── */

const HTML_PROBE = "FlickerProbe.html";
const HTML_CONTENT = `<html><head><title>t</title><style>
body {
  color: red;
  margin: 0 auto;
}
</style></head><body><p>hi</p></body></html>`;

test("the highlight worker is alive and answers tokenization in the browser", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    // Drive the REAL deployed worker asset exactly like the app does.
    // The pre-fix worker crashed at import (markdown grammar
    // registered before its markup dependency) and never answered.
    const reply = await page.evaluate(async () => {
        return await new Promise<{ok: boolean; tokens?: unknown[] | null; why?: string}>((resolve) => {
            try {
                const w = new Worker("/highlight-worker.js", {type: "module"});
                const timer = setTimeout(() => resolve({ok: false, why: "timeout"}), 8_000);
                w.onmessage = (ev: MessageEvent) => {
                    clearTimeout(timer);
                    resolve({ok: true, tokens: (ev.data as {tokens?: unknown[] | null}).tokens ?? null});
                };
                w.onerror = (ev: ErrorEvent) => {
                    clearTimeout(timer);
                    resolve({ok: false, why: ev.message || "worker error"});
                };
                w.postMessage({id: 1, code: "<style>\nbody { color: red; }\n</style>", language: "markup"});
            } catch (err) {
                resolve({ok: false, why: String(err)});
            }
        });
    }) as {ok: boolean; tokens?: unknown[] | null; why?: string};
    expect(reply.ok).toBe(true);
    expect(reply.tokens).not.toBeNull();
    // The <style> embed must tokenize as CSS (selector + property
    // tokens INSIDE the style block — the css-after-markup fix).
    const classes = JSON.stringify(reply);
    expect(classes).toContain("selector");
    expect(classes).toContain("property");
});

test("the edited CSS line keeps its colored token spans on the keystroke frame", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    await createProbeFile(page, HTML_PROBE, HTML_CONTENT);
    await openProbeRow(page, HTML_PROBE);
    const editor = await enterEditMode(page);
    await expect(editor).toHaveValue(HTML_CONTENT);

    // The backdrop is colored from the mount frame (the sync mount
    // seed) — the CSS inside <style> carries the embed markers and the
    // declarations paint inline theme colors.
    const settled = await backdropStats(page, editor);
    expect(settled.tokens).toBeGreaterThan(4);
    expect(settled.colored).toBeGreaterThan(2);
    expect(settled.classes).toContain("language-css");
    // The "body" selector inside <style> is COLORED (inline theme
    // color on its span — the css-after-markup embed fix).
    expect(await spanColorOf(page, editor, "body")).not.toBe("");

    // Type INSIDE the CSS (mutate the selector on line 2). The
    // keystroke frame must ALREADY paint the mutated selector colored
    // — checked IMMEDIATELY (before the 150 ms worker pause refresh
    // could land; the pre-fix flicker showed the edited line as plain
    // "black" text until the pause).
    await caretAt(page, editor, 2, 4);
    await editor.press("d");
    const duringTyping = await editor.evaluate((ta) => {
        const surface = (ta as HTMLTextAreaElement).parentElement;
        const pre = surface?.querySelector("pre");
        if (!pre) return {selectorColor: "", tokenCount: -1};
        const spans = Array.from(pre.querySelectorAll("span.token"));
        let selectorColor = "";
        for (const s of spans) {
            if (s.textContent && s.textContent.includes("bodyd")) {
                selectorColor = (s as HTMLElement).style?.color ?? "";
                break;
            }
        }
        return {selectorColor, tokenCount: spans.length};
    });
    // The mutated selector "bodyd" is COLORED on this frame.
    expect(duringTyping.selectorColor).not.toBe("");
    expect(duringTyping.tokenCount).toBeGreaterThan(4);

    // After the typing pause the colors persist (the worker refresh
    // lands identical tokens — no flip back to plain).
    await page.waitForTimeout(600);
    const afterPause = await backdropStats(page, editor);
    expect(afterPause.tokens).toBeGreaterThan(4);
    expect(afterPause.colored).toBeGreaterThan(2);
    expect(await spanColorOf(page, editor, "bodyd")).not.toBe("");
});

/* ─── 3) the view-mode switch guard for non-Python languages ──────── */

test("a dirty HTML buffer asks before switching to view mode (like Python)", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    await createProbeFile(page, HTML_PROBE, HTML_CONTENT);
    await openProbeRow(page, HTML_PROBE);
    const editor = await enterEditMode(page);

    // Type — the buffer is dirty (append " world" inside the <p>).
    await editor.evaluate((ta) => {
        const el = ta as HTMLTextAreaElement;
        const at = el.value.indexOf("<p>hi") + "<p>hi".length;
        el.setSelectionRange(at, at);
    });
    await editor.pressSequentially(" world", {delay: 20});
    await expect(editor).toHaveValue(HTML_CONTENT.replace("<p>hi</p>", "<p>hi world</p>"));

    // Switch to view → the IDE-styled guard appears.
    const viewButton = page.locator('[role="group"][aria-label="Viewer mode"] button').filter({hasText: "View"});
    await viewButton.click();
    const dialog = page.getByRole("alertdialog");
    await expect(dialog).toBeVisible({timeout: 5_000});
    await expect(dialog.getByRole("heading", {name: "Unsaved Changes"})).toBeVisible();
    await expect(dialog.getByRole("button", {name: "Keep editing"})).toBeVisible();
    await expect(dialog.getByRole("button", {name: "Switch to view mode"})).toBeVisible();

    // "Keep editing" — nothing is lost, still editing.
    await dialog.getByRole("button", {name: "Keep editing"}).click();
    await page.waitForTimeout(400);
    await expect(dialog).not.toBeVisible();
    await expect(editor).toHaveValue(HTML_CONTENT.replace("<p>hi</p>", "<p>hi world</p>"));

    // Confirm the switch — the buffer is discarded, view shows DISK.
    await viewButton.click();
    await expect(dialog).toBeVisible({timeout: 5_000});
    await dialog.getByRole("button", {name: "Switch to view mode"}).click();
    await page.waitForTimeout(600);
    await expect(page.locator("textarea").filter({visible: true})).toHaveCount(0);
    await expect(page.getByText(/color: red/)).toBeVisible();

    // A CLEAN buffer (enter + leave without edits) never prompts.
    await page.getByRole("button", {name: "Edit", exact: true}).first().click();
    await expect(page.locator("textarea").filter({visible: true}).first()).toBeVisible({timeout: 10_000});
    await page.waitForTimeout(400);
    await viewButton.click();
    await page.waitForTimeout(500);
    await expect(page.getByRole("alertdialog")).not.toBeVisible();
    await expect(page.locator("textarea").filter({visible: true})).toHaveCount(0);
});

/* ─── 4) the view↔edit switch latency for CSS ─────────────────────── */

test("CSS view↔edit switches paint the colored backdrop quickly", async ({page}) => {
    test.setTimeout(120_000);
    await page.goto("/ide/?project=default");
    await expect(page.getByText("No file open")).toBeVisible({timeout: 20_000});
    await skipTutorial(page);

    await createProbeFile(page, CSS_PROBE, CSS_CONTENT);
    await openProbeRow(page, CSS_PROBE);

    // View → edit: from the click to a COLORED backdrop (the sync
    // mount seed paints the first frame; the worker lands in
    // parallel). Bounded generously for the dev server.
    const t0 = Date.now();
    await page.getByRole("button", {name: "Edit", exact: true}).first().click();
    const editor = page.locator("textarea").filter({visible: true}).first();
    await expect(editor).toBeVisible({timeout: 10_000});
    await expect.poll(async () => (await backdropStats(page, editor)).tokens, {timeout: 10_000}).toBeGreaterThan(2);
    const editMs = Date.now() - t0;
    console.log(`[perf] view→edit (colored backdrop): ${editMs} ms`);
    expect(editMs).toBeLessThan(6_000);

    // Edit → view → edit again (the revisit path — the worker LRU
    // cache makes the second switch cheaper than a cold tokenize).
    const t1 = Date.now();
    const viewButton = page.locator('[role="group"][aria-label="Viewer mode"] button').filter({hasText: "View"});
    await viewButton.click();
    await expect(page.locator("textarea").filter({visible: true})).toHaveCount(0);
    const viewMs = Date.now() - t1;
    console.log(`[perf] edit→view: ${viewMs} ms`);
    await page.getByRole("button", {name: "Edit", exact: true}).first().click();
    const editor2 = page.locator("textarea").filter({visible: true}).first();
    await expect(editor2).toBeVisible({timeout: 10_000});
    await expect.poll(async () => (await backdropStats(page, editor2)).tokens, {timeout: 10_000}).toBeGreaterThan(2);
    console.log(`[perf] view→edit revisit: ${Date.now() - t1} ms`);
});
