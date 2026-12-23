/**
 * Verification spec — the PUBLIC WEBSITE surface: the
 * marketing landing page at "/" (with its live read-only demo), the
 * deep-link forwarder that keeps OLD links working after the IDE
 * moved to /ide, the templates gallery's preloaded-draft boot, and
 * the RSS-enabled release notes feed.
 */
import {test, expect} from "@playwright/test";

test("the landing page markets the IDE and carries the live demo", async ({page}) => {
    test.setTimeout(60_000);
    await page.goto("/");
    // The marketing hero.
    await expect(page.getByRole("heading", {level: 1}).first()).toBeVisible({timeout: 20_000});
    await expect(page.getByText("Open the IDE", {exact: false}).first()).toBeVisible();
    // The live read-only demo runs its scripted output.
    await expect(page.getByText("darts -> pi", {exact: false}).first()).toBeVisible({timeout: 15_000});
    // The footer links the release feed.
    await expect(page.getByRole("link", {name: "RSS feed"}).first()).toBeVisible();
});

test("old IDE deep links forward from the landing page to /ide", async ({page}) => {
    test.setTimeout(60_000);
    // A collaboration invite link pasted at the domain root must bounce
    // into the IDE with its parameters intact.
    await page.goto("/?collab=swift-falcon-42");
    await page.waitForURL(/\/ide\/?\?collab=swift-falcon-42/, {timeout: 20_000});
    expect(page.url()).toContain("collab=swift-falcon-42");
});

test("the templates gallery opens a starter kit as preloaded drafts", async ({page}) => {
    test.setTimeout(90_000);
    await page.goto("/templates");
    // The catalog renders the six kits.
    await expect(page.getByRole("heading", {name: "Start from a kit, not a blank file"}).first()).toBeVisible({timeout: 20_000});
    await expect(page.getByRole("link", {name: /Open the FastAPI web app starter kit/i}).first()).toBeVisible();
    // The CLI tool kit deep link boots the IDE with its files as drafts.
    await page.goto("/ide/?template=cli-tool");
    await page.locator("footer").first().waitFor({state: "visible", timeout: 60_000});
    await page.waitForTimeout(2_000);
    // The drafts opened: the tab bar carries the kit's Main.py close
    // button, the toast explains the draft landing, and the URL was
    // consumed (a reload would NOT re-open the drafts).
    await expect(page.getByRole("button", {name: /Close Main\.py/i}).first()).toBeVisible({timeout: 15_000});
    await expect(page.getByText("Loaded the CLI tool starter kit").first()).toBeVisible({timeout: 10_000});
    expect(page.url()).not.toContain("template=");
});

test("the release notes page and RSS feed serve the dated changelog", async ({page}) => {
    test.setTimeout(60_000);
    await page.goto("/release-notes");
    await expect(page.getByRole("heading", {name: "Release notes", exact: false}).first()).toBeVisible({timeout: 20_000});
    // The latest release renders expanded with its date — derived
    // from the changelog itself, never a hardcoded version (versioning
    // lives in the changelog and metadata, not in the specs).
    const changelog = await page.request.get("/release-notes.xml");
    const latestMatch = (await changelog.text()).match(/<title>Praxam ([0-9]+\.[0-9]+\.[0-9]+)</);
    expect(latestMatch).toBeTruthy();
    await expect(page.getByText(latestMatch![1]!).first()).toBeVisible();
    // The RSS chip links the feed.
    await expect(page.getByRole("link", {name: /RSS/i}).first()).toBeVisible();
    // The feed itself is valid XML with the release items.
    const response = await page.request.get("/release-notes.xml");
    expect(response.status()).toBe(200);
    const xml = await response.text();
    expect(xml).toContain("<rss");
    expect(xml).toContain(`Praxam ${latestMatch![1]}`);
    expect(xml).toContain("<pubDate>");
});

test("the landing page carries the search-discovery surface", async ({page}) => {
    test.setTimeout(60_000);
    await page.goto("/");
    // The structured-data entity — the SoftwareApplication JSON-LD that
    // search engines read for the rich-result card. It must parse as JSON
    // and name the app.
    const ldJson = await page.locator('script[type="application/ld+json"]').first().textContent();
    expect(ldJson).toBeTruthy();
    const parsed = JSON.parse(ldJson!);
    // The structured data is a @graph of entities (the software, the
    // website with its search action, the author) — the spec locates
    // each entity inside the graph.
    const entities: Array<Record<string, unknown>> = parsed["@graph"] ?? [parsed];
    const app = entities.find((e) => e["@type"] === "SoftwareApplication");
    expect(app).toBeTruthy();
    expect(app!.applicationCategory).toBe("DeveloperApplication");
    const site = entities.find((e) => e["@type"] === "WebSite");
    expect(site).toBeTruthy();
    const action = site!.potentialAction as Record<string, unknown> | undefined;
    expect(action?.["@type"]).toBe("SearchAction");
    const person = entities.find((e) => e["@type"] === "Person");
    expect(person?.name).toBe("Hossam Magdy Balaha");
    // The crawler-directive head basics the site relies on.
    const robots = await page.request.get("/robots.txt");
    expect(robots.status()).toBe(200);
    expect((await robots.text()).toLowerCase()).toContain("sitemap");
    const sitemap = await page.request.get("/sitemap.xml");
    expect(sitemap.status()).toBe(200);
    expect((await sitemap.text())).toContain("<urlset");
});
