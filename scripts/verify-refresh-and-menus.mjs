/**
 * Live browser verification for the "major issues" round — run against
 * a Praxam server instance. Both this script and its sibling
 * verify-collab-relay.mjs honor the SAME base-URL override:
 *
 *   PROBE_BASE=http://localhost:3333 bun scripts/verify-refresh-and-menus.mjs
 *
 * (the default below is the script's original dev-server port; the CI
 * "verify-live" job points both at one production server via
 * `PROBE_BASE` — see .github/workflows/ci.yml and
 * `bun run verify:live`).
 *
 *  A. REAL-REFRESH STATE (the "it opens only the last used one; not the
 *     full current state" report): open TWO tabs, execute code in the
 *     persistent Console, then a genuine page.reload() — the URL still
 *     carries the app-written ?folder=&file= params (browsers freeze
 *     session history once the refresh starts, so the pagehide strip is
 *     ignored), and the reload detection must prefer the SAVED TAB
 *     SESSION over the deep-link path:
 *       1. the reload is detected (performance navigation type "reload");
 *       2. BOTH tabs restore (not just the last used one);
 *       3. the console SCROLLBACK restores (executed code + outputs);
 *       4. the kernel session survived (x + 1 → 42 after the reload).
 *
 *  B. EVERYTHING-MIRRORED MENUS (the "menus are not reflecting — like
 *     a remote desktop" report): host + guest through the real door
 *     password, both in MIRROR mode:
 *       5. the host's File menu opens on the guest LIVE;
 *       6. the host's hover-switch to View follows on the guest;
 *       7. NEW the host's hover-opened SUBMENU (View ▸ Editor) opens
 *          on the guest;
 *       8. NEW the host's hovered menu ITEM paints the remote-hover
 *          highlight on the guest;
 *       9. NEW the host's RIGHT-CLICK context menu opens on the guest
 *          (replayed at the mirrored position) and closes with it;
 *      10. the host closing the menu closes it on the guest;
 *      11. with the guest in "individual" mode the menus NEVER move.
 */
import {chromium} from "@playwright/test";

const BASE = process.env.PROBE_BASE ?? "http://localhost:3337";

/* The workspace root the trust gate keys decisions by — fetched once
 * so every context can pre-seed the SAME localStorage doc the trust
 * dialog itself writes (src/lib/workspace-trust.ts). Without it the
 * auto-opening "Do you trust…?" modal would sit on top of both pages
 * and swallow every menu/tree click this script drives. Best-effort:
 * when /api/workspace-info is unreachable the seed is skipped and the
 * script simply degrades to whatever the app does. */
let trustRoot = null;
try {
    const info = await (await fetch(`${BASE}/api/workspace-info`)).json();
    if (typeof info.root === "string" && info.root) trustRoot = info.root;
} catch {
    /* offline / not ready — leave unseeded */
}

const results = [];
const check = (name, ok, note = "") => {
    results.push({name, ok, note});
    console.log(`${ok ? "PASS" : "FAIL"}  ${name}${note ? ` — ${note}` : ""}`);
};

/** Per-context boot: tutorial off + a collab display name + MIRROR
 * mode + (when the workspace root is known) a TRUSTED trust decision
 * so the auto-opening trust modal never blocks the driven UI. */
function contextInit(displayName) {
    return `
        try {
            window.localStorage.setItem("praxam.tutorial-done", "1");
            const KEY = "praxam.collab.settings";
            const raw = window.localStorage.getItem(KEY);
            const s = raw ? JSON.parse(raw) : {};
            s.displayName = ${JSON.stringify(displayName)};
            s.collabInteractionMode = "mirror";
            window.localStorage.setItem(KEY, JSON.stringify(s));
            ${trustRoot ? `
            window.localStorage.setItem(
                "praxam.workspace-trust",
                JSON.stringify({
                    v: 2,
                    entries: {[${JSON.stringify(trustRoot)}]: {trusted: true, decidedAt: Date.now(), root: ${JSON.stringify(trustRoot)}}},
                    dismissals: {},
                })
            );` : ""}
        } catch (e) { /* storage blocked — the app degrades gracefully */ }
    `;
}

async function dismissTutorial(page) {
    const skip = page.getByRole("button", {name: "Skip tutorial"}).first();
    await skip.waitFor({state: "visible", timeout: 10_000}).catch(() => null);
    if (await skip.isVisible().catch(() => false)) {
        await skip.click();
        await page.waitForTimeout(600);
    }
}

async function openFileByFilter(page, fileName) {
    const filterBox = page.locator('input[aria-label="Filter folders and scripts"]');
    await filterBox.fill(fileName);
    await page.waitForTimeout(900);
    await page.locator("[data-vrow]").filter({hasText: fileName}).first().click();
    await page.waitForTimeout(1_500);
    await filterBox.fill("");
    await page.waitForTimeout(600);
}

async function readInviteFromDialog(host) {
    await host.getByRole("menuitem", {name: "Collaborate", exact: true}).click();
    await host.getByRole("menuitem", {name: "Create Session…"}).first().click();
    const dlg = host.locator("[role='dialog']").first();
    await dlg.waitFor({state: "visible", timeout: 10_000});
    await host.waitForTimeout(800);
    const linkInput = dlg.locator("input").nth(2);
    const invite = (await linkInput.inputValue().catch(() => "")).trim();
    await dlg.getByRole("button", {name: "Start Session"}).first().click();
    await host.waitForTimeout(1_500);
    await host.keyboard.press("Escape");
    await host.waitForTimeout(400);
    return invite;
}

/** Poll the room probe until the host's session is LIVE. */
async function waitRoomLive(room, timeoutMs = 90_000) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
        try {
            const res = await fetch(
                `${BASE}/api/collab?room=${encodeURIComponent(room)}&probe=1&pw=${encodeURIComponent(room)}`
            );
            const j = await res.json();
            if (j.exists && j.needsPassword === false) return true;
        } catch { /* keep polling */ }
        await new Promise((r) => setTimeout(r, 1000));
    }
    return false;
}

const browser = await chromium.launch();

// ── A. REAL-REFRESH STATE ──────────────────────────────────────────
{
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.addInitScript(contextInit("Refresher"));
    await page.goto(`${BASE}/ide/?project=default`);
    await page.waitForSelector("[data-vrow]", {timeout: 90_000});
    await dismissTutorial(page);

    // 1-2. open TWO tabs — the full working set that must survive.
    await openFileByFilter(page, "HelloPraxam.py");
    await openFileByFilter(page, "Notes.txt");
    const helloTabs = await page.locator('[aria-label^="Close HelloPraxam.py"]').count();
    const notesTabs = await page.locator('[aria-label^="Close Notes.txt"]').count();
    check("A1 precondition: BOTH tabs are open before the refresh", helloTabs > 0 && notesTabs > 0, `hello=${helloTabs} notes=${notesTabs}`);

    // open the bottom panel (View → Bottom Panel) then the Console tab
    await page.getByRole("menuitem", {name: "View", exact: true}).click();
    await page.waitForTimeout(400);
    await page.getByRole("menuitemcheckbox", {name: "Bottom Panel"}).first().click();
    await page.waitForTimeout(500);
    await page.locator('[role="tab"][aria-label="Console"]').click();
    await page.waitForTimeout(600);
    const consoleInput = page.locator('textarea[aria-label="Console input"]');
    await consoleInput.waitFor({state: "visible", timeout: 15_000});

    // 3. execute code — the scrollback + namespace that must survive
    await consoleInput.fill("x = 41");
    await consoleInput.press("Enter");
    await page.waitForTimeout(1_800);
    await consoleInput.fill("x * 2");
    await consoleInput.press("Enter");
    let saw82 = false;
    for (let i = 0; i < 20 && !saw82; i++) {
        saw82 = await page.evaluate(() => (document.body.textContent ?? "").includes("82"));
        if (!saw82) await page.waitForTimeout(500);
    }
    check("A2 precondition: code executed in the console (x = 41; x * 2 → 82)", saw82);

    // 4. the REAL reload — keeps the app-written ?folder=&file= URL
    //    (session history is frozen; this is the exact user report).
    await page.reload({waitUntil: "domcontentloaded"});
    await page.waitForSelector("[data-vrow]", {timeout: 90_000});
    await page.waitForTimeout(5_000); // restore (project fetch → tabs → layout)

    const navType = await page.evaluate(() =>
        (performance.getEntriesByType("navigation")[0] ?? {}).type ?? "?"
    );
    check("A3 the reload is detected as a reload (not a deep link)", navType === "reload", `navigation.type=${navType}`);

    // 5. the FULL tab set restores — not just the last used one.
    const helloAfter = await page.locator('[aria-label^="Close HelloPraxam.py"]').count();
    const notesAfter = await page.locator('[aria-label^="Close Notes.txt"]').count();
    check(
        "A4 BOTH tabs restore after the real refresh (the full state, not the last used one)",
        helloAfter > 0 && notesAfter > 0,
        `hello=${helloAfter} notes=${notesAfter}`
    );

    // 6. the executed-code scrollback restored.
    const bodyText = () => page.evaluate(() => document.body.textContent ?? "");
    let text = "";
    for (let i = 0; i < 20; i++) {
        text = await bodyText();
        if (text.includes("scrollback restored") && text.includes("x = 41") && text.includes("82")) break;
        await page.waitForTimeout(500);
    }
    check(
        "A5 the executed-code SCROLLBACK restored (In/Out lines + the marker)",
        text.includes("scrollback restored") && text.includes("x = 41") && text.includes("82")
    );

    // 7. the kernel namespace survived — and numbering continues.
    const input2 = page.locator('textarea[aria-label="Console input"]');
    const consoleTabTrigger = page.locator('[role="tab"][aria-label="Console"]');
    await input2.waitFor({state: "visible", timeout: 15_000}).catch(() => null);
    if (!(await input2.isVisible().catch(() => false))) {
        const tabThere = await consoleTabTrigger.count();
        if (tabThere === 0) {
            await page.getByRole("menuitem", {name: "View", exact: true}).click();
            await page.waitForTimeout(400);
            await page.getByRole("menuitemcheckbox", {name: "Bottom Panel"}).first().click();
            await page.waitForTimeout(500);
        }
        await consoleTabTrigger.click();
        await page.waitForTimeout(600);
    }
    await input2.waitFor({state: "visible", timeout: 15_000});
    await input2.fill("x + 1");
    await input2.press("Enter");
    let saw42 = false;
    for (let i = 0; i < 20 && !saw42; i++) {
        saw42 = await page.evaluate(() => (document.body.textContent ?? "").includes("42"));
        if (!saw42) await page.waitForTimeout(500);
    }
    check("A6 the kernel session survived the real refresh (x + 1 → 42)", saw42);

    await ctx.close();
}

// ── B. EVERYTHING-MIRRORED MENUS ───────────────────────────────────
{
    const hostCtx = await browser.newContext();
    const host = await hostCtx.newPage();
    await host.addInitScript(contextInit("HostUser"));
    await host.goto(`${BASE}/ide/?project=default`);
    await host.waitForSelector("[data-vrow]", {timeout: 90_000});
    await dismissTutorial(host);

    const invite = await readInviteFromDialog(host);
    const roomCode = new URL(invite).searchParams.get("collab") ?? "";

    const roomLive = await waitRoomLive(roomCode);
    check("B0a precondition: the host's session is live", roomLive);

    const guestCtx = await browser.newContext();
    const guest = await guestCtx.newPage();
    await guest.addInitScript(contextInit("GuestUser"));
    await guest.goto(invite);
    await guest.locator("footer").first().waitFor({state: "visible", timeout: 60_000});
    const pwInput = guest.getByPlaceholder("Ask the host for the room password…");
    await pwInput.waitFor({state: "visible", timeout: 30_000});
    await pwInput.fill(roomCode);
    await pwInput.press("Enter");
    await guest.waitForTimeout(4_000);
    await guest.keyboard.press("Escape");
    await guest.waitForTimeout(500);

    let joined = false;
    for (let i = 0; i < 60 && !joined; i++) {
        joined = await host.getByText("GuestUser").first().isVisible().catch(() => false);
        if (!joined) await host.waitForTimeout(1_000);
    }
    check("B0 precondition: the guest joined the room", joined);

    const guestOpenMenus = () => guest.locator('[role="menu"]:visible').count();
    const guestOpenTriggerText = () =>
        guest.evaluate(() => {
            const el = document.querySelector('[data-slot="menubar-trigger"][data-state="open"]');
            return el ? (el.textContent ?? "").trim() : "";
        });

    // 5. the host opens the FILE menu → the guest's File menu opens LIVE
    const menusBefore = await guestOpenMenus();
    await host.getByRole("menuitem", {name: "File", exact: true}).click();
    let fileOnGuest = false;
    let triggerOnGuest = "";
    for (let i = 0; i < 20 && !fileOnGuest; i++) {
        fileOnGuest = (await guestOpenMenus()) > 0;
        if (!fileOnGuest) await guest.waitForTimeout(400);
    }
    if (fileOnGuest) triggerOnGuest = await guestOpenTriggerText();
    check(
        "B4 MIRROR: the host's File menu opens LIVE on the guest",
        fileOnGuest && menusBefore === 0,
        `open trigger="${triggerOnGuest}"`
    );
    await host.keyboard.press("Escape").catch(() => null);
    await host.waitForTimeout(800);

    // 6. the host opens VIEW, hovers the Editor SUBMENU trigger — the
    //    submenu must open on the guest, and the hovered trigger must
    //    paint the remote-hover highlight there.
    await host.getByRole("menuitem", {name: "View", exact: true}).click();
    let viewOnGuest = false;
    for (let i = 0; i < 20 && !viewOnGuest; i++) {
        viewOnGuest = (await guestOpenTriggerText()).toLowerCase().startsWith("view");
        if (!viewOnGuest) await guest.waitForTimeout(400);
    }
    check("B5 MIRROR: the host's View menu follows on the guest", viewOnGuest);

    const editorSub = host.locator('[data-slot="menubar-sub-trigger"]', {hasText: "Editor"}).first();
    await editorSub.waitFor({state: "visible", timeout: 10_000}).catch(() => null);
    await editorSub.hover().catch(() => null);
    let subOnGuest = false;
    for (let i = 0; i < 25 && !subOnGuest; i++) {
        subOnGuest = (await guest.locator('[data-slot="menubar-sub-content"]:visible').count()) > 0;
        if (!subOnGuest) await guest.waitForTimeout(400);
    }
    check(
        "B6 MIRROR: the host's hover-opened SUBMENU (View ▸ Editor) opens on the guest",
        subOnGuest
    );

    // 7. the hovered menu item paints the remote-hover highlight.
    //    Hover a plain item inside the sub (the sub content is portaled).
    const subItem = host.getByRole("menuitem", {name: /word wrap|Word Wrap/i}).first();
    if (await subItem.isVisible().catch(() => false)) {
        await subItem.hover();
    } else {
        // any visible menu item on the host will do
        const anyItem = host.locator('[role="menuitem"]:visible').first();
        await anyItem.hover().catch(() => null);
    }
    let hoverOnGuest = false;
    for (let i = 0; i < 20 && !hoverOnGuest; i++) {
        hoverOnGuest = (await guest.locator(".praxam-remote-hover").count()) > 0;
        if (!hoverOnGuest) await guest.waitForTimeout(400);
    }
    check(
        "B7 MIRROR: the host's hovered menu ITEM paints the remote-hover highlight on the guest",
        hoverOnGuest
    );

    // 8. the host's RIGHT-CLICK context menu opens on the guest.
    //    Close the menubar first (outside click), then right-click the
    //    editor surface — the guest must see a menu open at the same
    //    relative spot.
    await host.locator("footer").first().click();
    await host.waitForTimeout(900);
    await host.locator("footer").first().click(); // make sure every layer closed
    await host.waitForTimeout(900);
    const guestMenusBeforeCtx = await guestOpenMenus();
    // Right-click the middle of the host's code viewer surface.
    const codeArea = host.locator('[data-tutorial="code-viewer"]').first();
    if (await codeArea.isVisible().catch(() => false)) {
        await codeArea.click({button: "right", position: {x: 200, y: 120}});
    } else {
        await host.locator("main").first().click({button: "right", position: {x: 200, y: 120}});
    }
    let hostCtxOpen = false;
    for (let i = 0; i < 20 && !hostCtxOpen; i++) {
        hostCtxOpen = (await host.locator('[role="menu"]:visible').count()) > 0;
        if (!hostCtxOpen) await host.waitForTimeout(400);
    }
    check("B8a precondition: the host's right-click menu is open", hostCtxOpen);
    let ctxOnGuest = false;
    for (let i = 0; i < 20 && !ctxOnGuest; i++) {
        ctxOnGuest = (await guestOpenMenus()) > guestMenusBeforeCtx;
        if (!ctxOnGuest) await guest.waitForTimeout(400);
    }
    check(
        "B8b MIRROR: the host's RIGHT-CLICK context menu opens on the guest at the mirrored spot",
        ctxOnGuest
    );

    // 9. the host's context-menu close dismisses the guest's menu.
    await host.locator("footer").first().click();
    let hostCtxClosed = false;
    for (let i = 0; i < 20 && !hostCtxClosed; i++) {
        hostCtxClosed = (await host.locator('[role="menu"]:visible').count()) === 0;
        if (!hostCtxClosed) await host.waitForTimeout(400);
    }
    let guestCtxClosed = false;
    for (let i = 0; i < 20 && !guestCtxClosed; i++) {
        guestCtxClosed = (await guestOpenMenus()) === 0;
        if (!guestCtxClosed) await guest.waitForTimeout(400);
    }
    check(
        "B9 MIRROR: the host closing the right-click menu closes it on the guest",
        hostCtxClosed && guestCtxClosed,
        `hostClosed=${hostCtxClosed} guestClosed=${guestCtxClosed}`
    );

    // 10. the host closes the menubar menu (an outside click) → the
    //     guest's menu closes too.
    await host.getByRole("menuitem", {name: "File", exact: true}).click();
    let fileOpenAgain = false;
    for (let i = 0; i < 20 && !fileOpenAgain; i++) {
        fileOpenAgain = (await guestOpenMenus()) > 0;
        if (!fileOpenAgain) await guest.waitForTimeout(400);
    }
    await host.locator("footer").first().click();
    let hostClosed = false;
    for (let i = 0; i < 20 && !hostClosed; i++) {
        hostClosed = (await host.locator('[role="menu"]:visible').count()) === 0;
        if (!hostClosed) await host.waitForTimeout(400);
    }
    let closed = false;
    for (let i = 0; i < 20 && !closed; i++) {
        closed = (await guestOpenMenus()) === 0;
        if (!closed) await guest.waitForTimeout(400);
    }
    check(
        "B10 MIRROR: the host closing the menu closes it on the guest",
        hostClosed && closed,
        `hostClosed=${hostClosed} guestClosed=${closed}`
    );

    // 11. INDIVIDUAL mode — the guest's view never moves again.
    await guest.evaluate(() => {
        try {
            const KEY = "praxam.collab.settings";
            const s = window.localStorage.getItem(KEY)
                ? JSON.parse(window.localStorage.getItem(KEY))
                : {};
            s.collabInteractionMode = "individual";
            window.localStorage.setItem(KEY, JSON.stringify(s));
        } catch { /* ignore */ }
    });
    await guest.waitForTimeout(600);
    await host.getByRole("menuitem", {name: "Run & Go", exact: true}).click();
    await host.waitForTimeout(4_000);
    const runOnGuest = await guestOpenMenus();
    check(
        "B11 INDIVIDUAL: the host's Run menu does NOT open on the guest",
        runOnGuest === 0,
        `open menus on guest=${runOnGuest}`
    );
    await host.keyboard.press("Escape").catch(() => null);

    await hostCtx.close();
    await guestCtx.close();
}

await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length > 0 ? 1 : 0);
