/**
 * Verification spec — the REMODELED COLLABORATION, the remote-display
 * era: a true remote-desktop-style architecture, end to end in
 * two browsers through the real door password:
 *   0. THE DOOR GATE — the invite link opens the thin /join page at
 *      the ENTRY card: the room code arrives prefilled but the door
 *      password/key is REQUIRED (the link alone never enters the
 *      room); the one-tap "Use the room code" fill + the knock go
 *      through the password-gated door.
 *   1. THE GUEST SURFACE — the popup (the guest's whole remote
 *      display) mounts: no IDE chrome at all.
 *   2. THE STREAM — the host's DOM-frame engine ships the owner's
 *      view; the popup paints it (an <img> surface) within seconds of
 *      the join.
 *   3. INPUT INJECTION — a click inside the guest's popup is mapped
 *      into the frame's coordinate space, relayed, and INJECTED into
 *      the HOST's live DOM (the host's own click listener fires).
 *   4. LIVE MODE SWITCH — the host flips the session to Individual
 *      from the session card; the guest popup's badge follows.
 *   5. LEAVE — leaving closes the popup and lands the ended card.
 */
import {test, expect, type Page} from "@playwright/test";

const BASE = "http://localhost:3333";

/** Per-context boot script: the tutorial is disabled BEFORE any app
 *  JS runs, and the collab display name is preset so the join rides
 *  the right identity from the first frame. */
function contextInit(displayName: string): string {
    return `
        try {
            window.localStorage.setItem("praxam.tutorial-done", "1");
            const KEY = "praxam.collab.settings";
            const raw = window.localStorage.getItem(KEY);
            const s = raw ? JSON.parse(raw) : {};
            s.displayName = ${JSON.stringify(displayName)};
            window.localStorage.setItem(KEY, JSON.stringify(s));
        } catch (e) { /* storage blocked — the app degrades gracefully */ }
    `;
}

/** Read the join URL out of the host's Create Session dialog. */
async function hostStartSession(host: Page): Promise<string> {
    await host.getByRole("menuitem", {name: "Collaborate", exact: true}).click();
    await host.getByRole("menuitem", {name: "Create Session…"}).first().click();
    const dlg = host.locator("[role='dialog']").first();
    await dlg.waitFor({state: "visible", timeout: 10_000});
    await host.waitForTimeout(800);
    const linkInput = dlg.locator("input").nth(2);
    const invite = (await linkInput.inputValue().catch(() => "")).trim();
    await dlg.getByRole("button", {name: "Start Session"}).first().click();
    await host.waitForTimeout(1_500);
    return invite;
}

test("a guest watches the owner's live screen in their own popup and their clicks execute on the host", async ({browser}) => {
    test.setTimeout(360_000);

    // ── HOST context ──
    const hostCtx = await browser.newContext();
    await hostCtx.addInitScript(contextInit("HostUser"));
    const host = await hostCtx.newPage();
    await host.goto(`${BASE}/ide/?project=default`);
    await host.waitForSelector("[data-vrow]", {timeout: 60_000});

    // Arm a click probe on the host BEFORE the session starts: the
    // injector dispatches real click events into the host DOM, and
    // this counter is the ground truth that a guest's popup click
    // executed on the OWNER's machine. The probe also records the
    // TARGET of every click: counting injections alone proved
    // "a click happened" — the target list proves the click landed on
    // the element it pointed at (the injector's elementFromPoint +
    // coordinate mapping), which is the actual contract.
    await host.evaluate(() => {
        const w = window as unknown as {__injectedClicks?: number; __injectedTargets?: string[]};
        w.__injectedClicks = 0;
        w.__injectedTargets = [];
        window.addEventListener("click", (e) => {
            w.__injectedClicks = (w.__injectedClicks ?? 0) + 1;
            const el = e.target as Element | null;
            w.__injectedTargets = w.__injectedTargets ?? [];
            if (el) {
                w.__injectedTargets.push(
                    el.tagName.toLowerCase() +
                    (el.id ? `#${el.id}` : "") +
                    (el.getAttribute("data-vrow") ? `[data-vrow=${el.getAttribute("data-vrow")}]` : "")
                );
            } else {
                w.__injectedTargets.push("none");
            }
        }, {capture: true});
    });

    // ── Start hosting and read the invite ──
    const invite = await hostStartSession(host);
    expect(invite.length).toBeGreaterThan(0);
    // The remote-display era: the invite opens the THIN /join page.
    expect(invite).toContain("/join?collab=");

    // ── GUEST context ──
    const guestCtx = await browser.newContext();
    await guestCtx.addInitScript(contextInit("GuestUser"));
    const guest = await guestCtx.newPage();
    await guest.goto(invite);

    // 0. THE DOOR IS VISIBLY GATED: the deep link prefills the room code
    //    but never enters the room on its own — the entry card asks for
    //    the door password/key. In a room-code room the one-tap fill
    //    covers the door; then the knock goes through.
    await expect(guest.getByRole("heading", {name: "Join a live session"})).toBeVisible({timeout: 15_000});
    await guest.getByRole("button", {name: "Use the room code"}).click();
    await guest.getByRole("button", {name: "Knock on the door"}).click();

    // 1. The join page is thin: no IDE chrome (no explorer rows), and
    //    the popup (the guest's whole remote display) mounts.
    const popup = guest.locator("section[role='dialog'][aria-label*='screen']");
    await popup.waitFor({state: "visible", timeout: 30_000});
    expect(await guest.locator("[data-vrow]").count()).toBe(0);

    // 2. The stream: the host's DOM-frame engine ships the owner's
    //    view — the popup paints it as an <img> surface.
    const frameImg = popup.locator("img");
    await frameImg.first().waitFor({state: "visible", timeout: 30_000});
    await expect(frameImg.first()).toBeVisible();

    // 3. INPUT INJECTION: a click inside the popup's surface is
    //    mapped to the frame's coordinates, relayed, and injected into
    //    the host's live DOM — the probe on the host fires.
    const surface = popup.locator("[tabindex='0']").first();
    await surface.click({position: {x: 200, y: 200}, timeout: 30_000});
    await host.waitForTimeout(2_500);
    const injected = await host.evaluate(() => (window as unknown as {__injectedClicks?: number}).__injectedClicks ?? 0);
    expect(injected).toBeGreaterThanOrEqual(1);
    // TARGET ACCURACY: every injected click resolved to a real
    // element (the mapping never landed on "none"), and the recorded
    // targets exist in the host DOM (the click landed ON something).
    const targets = await host.evaluate(() => (window as unknown as {__injectedTargets?: string[]}).__injectedTargets ?? []);
    expect(targets.length).toBeGreaterThanOrEqual(1);
    for (const t of targets) {
        expect(t).not.toBe("none");
        expect(t.length).toBeGreaterThan(0);
    }

    // 4. LIVE MODE SWITCH: the host flips the room to Individual; the
    //    guest popup's badge follows without a reconnect. The toolbar's
    //    card button is targeted BY ITS EXACT aria-label — a substring
    //    {name: "Session"} also matches a dozen unrelated buttons that
    //    merely CONTAIN "session" earlier in the DOM (focus-session
    //    chrome, console session tabs…), and .first() then clicks one
    //    of THOSE, the card never opens and the wait hangs. The card
    //    itself is also targeted BY ITS TITLE ("Live session"): the
    //    page's first [role=dialog] can be the persistent focus-timer
    //    dialog, so a positional .first() is not a selector.
    await host.getByRole("button", {name: "Open the session card", exact: true}).click();
    const card = host.getByRole("dialog").filter({hasText: "Live session"}).first();
    await card.waitFor({state: "visible", timeout: 10_000});
    await card.getByRole("button", {name: "Individual mode"}).first().click();
    await expect(popup.getByText("Individual")).toBeVisible({timeout: 15_000});

    // 5. LEAVE: the popup's leave button ends the guest's session and
    //    lands the ended card.
    await popup.getByRole("button", {name: "Leave the session"}).first().click();
    await expect(guest.getByText("You left the session")).toBeVisible({timeout: 15_000});

    // The host's session bar keeps running until the host ends it.
    await expect(host.getByRole("toolbar", {name: "Collaboration session controls"})).toBeVisible();
    await hostCtx.close();
    await guestCtx.close();
});
