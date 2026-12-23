/**
 * Praxam — LSP sidecar distribution spec.
 *
 * The language-server fleet is distributed as SIDECARS
 * (src/lib/lsp-server-registry.ts): pyright owns Python, the generic
 * sidecar (src/lib/lsp-sidecar.ts) owns gopls (Go),
 * typescript-language-server (TypeScript/JavaScript) and rust-analyzer
 * (Rust). A server that is NOT on the machine must degrade visibly,
 * never crash: /api/lsp/status reports a per-server row
 * ({id, state, reason, serverVersion}) and the Diagnostics panel
 * renders one row per server with a state chip.
 *
 *   1. "Language servers" block — opens a Python file (the Diagnostics
 *      tab is Python-only), opens the bottom panel's Diagnostics tab
 *      and asserts one row per KNOWN server (pyright, gopls,
 *      typescript-language-server, rust-analyzer), each showing a
 *      state. The spec must pass on machines where NONE of the servers
 *      is installed (rows then read stopped/unavailable) — only the
 *      row EXISTENCE and a state are asserted, never "running".
 *   2. Gated semantic check — a REAL language feature through the
 *      generic sidecar for a .ts file: the FileViewer's ⇧F12 peek
 *      references (LSP-first, the full-text search is the fallback —
 *      src/components/file-viewer.tsx + lib/file-viewer-peek.ts).
 *      This test SKIPs cleanly when typescript-language-server is not
 *      on PATH (probed with spawnSync --version, mirroring the
 *      registry's command list); the CI "e2e-lsp" job installs the
 *      server first so it actually runs there.
 *
 *      NOTE: a .ts file opens in the FileViewer (not the Python
 *      CodeViewer), and the viewer's LSP surface for go/ts/rust is the
 *      ⇧F12 semantic-references popup — there is no hover card for
 *      non-Python kinds — so the gated check exercises
 *      references/peek, the sidecar feature the UI actually exposes.
 *
 * Run ad hoc:
 *   APP_E2E_SERVER=prod bunx playwright test e2e/lsp-language-servers.spec.ts
 */
import {spawnSync} from "node:child_process";
import {expect, test, type Page} from "@playwright/test";

/* ────────────────────────────────────────────────────────────────── */
/* The tsserver availability probe (the gate for test 2)              */
/* ────────────────────────────────────────────────────────────────── */

/** Mirrors GENERIC_LSP_SERVERS' typescript commands: the wrapper may
 *  live on PATH directly or behind npx --no-install. */
function commandRuns(cmd: string, args: string[]): boolean {
    try {
        const probe = spawnSync(cmd, args, {encoding: "utf8", timeout: 20_000});
        return probe.status === 0;
    } catch {
        return false;
    }
}

const TYPESCRIPT_SERVER_AVAILABLE =
    commandRuns("typescript-language-server", ["--version"]) ||
    commandRuns("npx", ["--no-install", "typescript-language-server", "--version"]);

/* ────────────────────────────────────────────────────────────────── */
/* Shared helpers                                                     */
/* ────────────────────────────────────────────────────────────────── */

/** base64url slug of a folder / file name (lib/scripts.ts contract). */
async function slugOf(page: Page, name: string): Promise<string> {
    return page.evaluate((n) => btoa(n).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, ""), name);
}

/** Open a file through the Explorer's filter box (the shared spec
 *  pattern — run-elapsed-counter.spec.ts / terminal-sanitization.spec.ts). */
async function openFileByFilter(page: Page, fileName: string): Promise<void> {
    const filterBox = page.locator('input[aria-label="Filter folders and scripts"]');
    await filterBox.fill(fileName);
    const fileRow = page.locator("[data-vrow]").filter({hasText: fileName}).first();
    await fileRow.waitFor({state: "visible", timeout: 30_000});
    await fileRow.click();
    await page.waitForTimeout(1_200);
    await filterBox.fill("");
    await page.waitForTimeout(500);
}

/** Create (idempotently) a file in "Getting Started" and wait until
 *  /api/folders serves it. */
async function createProbeFile(page: Page, fileName: string, body: string): Promise<void> {
    const folderSlug = await slugOf(page, "Getting Started");
    const fileSlug = await slugOf(page, fileName);
    await page.evaluate(async ({folder, file, name, content}) => {
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            // The delete API takes the file SLUG — passing the raw name
            // decodes to garbage in deslugify and the self-heal delete
            // 404s, so a leftover from a failed earlier run survives and
            // the create below hits its 409 no-overwrite refusal.
            body: JSON.stringify({folder, file}),
        }).catch(() => null);
        await fetch("/api/file-create", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, fileName: name, content}),
        }).catch(() => null);
        const deadline = Date.now() + 20_000;
        for (;;) {
            const res = await fetch("/api/folders", {cache: "no-store"});
            const data = await res.json();
            const found = (data.folders ?? []).some(
                (f: {slug?: string; files?: Array<{name?: string}>}) =>
                    f.slug === folder && (f.files ?? []).some((x) => x.name === name)
            );
            if (found || Date.now() > deadline) break;
            await new Promise((r) => setTimeout(r, 1_000));
        }
        window.dispatchEvent(new CustomEvent("praxam:refresh-folders"));
    }, {folder: folderSlug, file: fileSlug, name: fileName, content: body});
}

/** Delete a probe file and refresh the tree (spec cleanup). */
async function deleteProbeFile(page: Page, fileName: string): Promise<void> {
    const folderSlug = await slugOf(page, "Getting Started");
    const fileSlug = await slugOf(page, fileName);
    await page.evaluate(async ({folder, file}) => {
        await fetch("/api/file-delete", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({folder, file}),
        }).catch(() => null);
        window.dispatchEvent(new CustomEvent("praxam:refresh-folders"));
    }, {folder: folderSlug, file: fileSlug});
}

/** Open the bottom panel's Diagnostics tab (View ▸ Bottom Panel first —
 *  the panel starts closed; the verify-refresh-and-menus.mjs pattern). */
async function openDiagnosticsTab(page: Page): Promise<void> {
    await page.getByRole("menuitem", {name: "View", exact: true}).click();
    const toggle = page.getByRole("menuitemcheckbox", {name: "Bottom Panel"}).first();
    await toggle.waitFor({state: "visible", timeout: 15_000});
    // Only click when the panel is actually closed (aria-checked="false")
    // — clicking an open panel's checkbox would CLOSE it.
    if ((await toggle.getAttribute("aria-checked")) !== "true") {
        await toggle.click();
    }
    await page.keyboard.press("Escape");
    const tab = page.getByRole("tab", {name: "Diagnostics"});
    await tab.waitFor({state: "visible", timeout: 20_000});
    await tab.click();
}

/** The known server rows (LSP_SERVER_LABELS — one row per registry
 *  entry; pyright is always the first). */
const KNOWN_SERVER_ROWS = [
    "pyright (Python)",
    "gopls (Go)",
    "typescript-language-server (TypeScript / JavaScript)",
    "rust-analyzer (Rust)",
];

/** Every state a row's chip can show (LspServerStatusRow["state"] plus
 *  the panel's "running" label merge for ready/running). */
const SERVER_STATE_RE = /(running|ready|stopped|starting|unavailable|failed|off)/;

/* ────────────────────────────────────────────────────────────────── */
/* 1. The Diagnostics panel's Language servers block                  */
/* ────────────────────────────────────────────────────────────────── */

test.describe("LSP sidecar status surface", () => {
    test("the Diagnostics panel renders a Language servers row per known server", async ({page, request}) => {
        test.setTimeout(150_000);

        // The API contract first: /api/lsp/status answers one row per
        // registry server with a state (pure snapshot — never spawns).
        const res = await request.get("/api/lsp/status");
        expect(res.ok(), "GET /api/lsp/status should respond 2xx").toBeTruthy();
        const status = (await res.json()) as {ok?: boolean; servers?: Array<{id?: string; state?: string}>};
        expect(status.ok).toBe(true);
        const ids = (status.servers ?? []).map((s) => s.id);
        for (const id of ["pyright", "gopls", "typescript-language-server", "rust-analyzer"]) {
            expect(ids, `the status rows should include ${id}`).toContain(id);
        }
        for (const row of status.servers ?? []) {
            expect(
                row.state,
                `the ${row.id} row should carry a lifecycle state`
            ).toMatch(SERVER_STATE_RE);
        }

        // Boot the IDE, open a .py file (the Diagnostics tab is
        // Python-only) and reveal the bottom panel's Diagnostics tab.
        await page.goto("/ide/?project=default");
        await page.getByRole("menuitem", {name: "File"}).waitFor({state: "visible", timeout: 60_000});
        const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
        await tutorialSkip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
        if (await tutorialSkip.isVisible()) {
            await tutorialSkip.click();
            await page.waitForTimeout(500);
        }
        await openFileByFilter(page, "HelloPraxam.py");
        await openDiagnosticsTab(page);

        // The "Language servers" block renders inside the Diagnostics
        // panel's collapsible (open by default).
        const blockHeader = page.getByText("Language servers", {exact: true}).first();
        await expect(blockHeader).toBeVisible({timeout: 30_000});

        // One row per known server, each showing SOME state — never
        // asserting a server runs (missing servers must show
        // stopped/unavailable, which is the contract this spec pins).
        for (const label of KNOWN_SERVER_ROWS) {
            const labelEl = page.getByText(label, {exact: true}).first();
            await expect(labelEl, `a row for ${label} should render`).toBeVisible({timeout: 20_000});
            const row = labelEl.locator("xpath=..");
            await expect(row, `${label}'s state chip should render`).toContainText(SERVER_STATE_RE);
        }
    });

    /* ────────────────────────────────────────────────────────────── */
    /* 2. The gated semantic check (needs typescript-language-server)  */
    /* ────────────────────────────────────────────────────────────── */

    /** The .ts probe: the identifier appears as code on L1 (definition)
     *  and L3 (usage); L5 mentions it ONLY inside a string — the
     *  full-text-search FALLBACK would list L5, the semantic sidecar
     *  never does (that contrast is what proves the LSP answered). */
    const TS_PROBE_NAME = "LspPeekProbe.ts";
    const TS_PROBE_BODY = [
        "export const praxamLspProbeValue: string = \"praxam-lsp-probe\";",
        "export function praxamLspProbeRead(): string {",
        "    return praxamLspProbeValue;",
        "}",
        "export const praxamLspProbeNoise: string = \"praxamLspProbeValue-mention-in-a-string\";",
        "",
    ].join("\n");

    test("gated: tsserver answers semantic references for a .ts file (⇧F12 peek)", async ({page}) => {
        // The gate — skips cleanly (and is reported as skipped) on
        // machines without the wrapper; the CI e2e-lsp job installs it.
        test.skip(!TYPESCRIPT_SERVER_AVAILABLE, "typescript-language-server is not on PATH");

        test.setTimeout(240_000);
        await page.goto("/ide/?project=default");
        await page.getByRole("menuitem", {name: "File"}).waitFor({state: "visible", timeout: 60_000});
        const tutorialSkip = page.getByRole("button", {name: "Skip tutorial"}).first();
        await tutorialSkip.waitFor({state: "visible", timeout: 30_000}).catch(() => null);
        if (await tutorialSkip.isVisible()) {
            await tutorialSkip.click();
            await page.waitForTimeout(500);
        }

        // Create + open the probe .ts file.
        await createProbeFile(page, TS_PROBE_NAME, TS_PROBE_BODY);
        await openFileByFilter(page, TS_PROBE_NAME);
        await page.getByText("praxamLspProbeValue").first().waitFor({state: "visible", timeout: 30_000});

        // Warm the sidecar through the app's own route (the first call
        // pays the spawn + initialize; poll until it answers semantic
        // rows). L3 is `    return praxamLspProbeValue;` — the
        // identifier starts at column 12.
        const folderSlug = await slugOf(page, "Getting Started");
        const fileSlug = await slugOf(page, TS_PROBE_NAME);
        const warm = await (async (): Promise<boolean> => {
            const deadline = Date.now() + 90_000;
            while (Date.now() < deadline) {
                try {
                    const res = await page.request.post("/api/lsp/references", {
                        data: {folder: folderSlug, file: fileSlug, content: TS_PROBE_BODY, line: 3, col: 12},
                        timeout: 30_000,
                    });
                    if (res.ok()) {
                        const data = (await res.json()) as {available?: boolean; references?: unknown[]};
                        if (data.available === true && (data.references ?? []).length > 0) return true;
                    }
                } catch {
                    /* retry */
                }
                await page.waitForTimeout(2_000);
            }
            return false;
        })();
        expect(warm, "the typescript sidecar should warm up and answer references").toBe(true);

        // Switch to EDIT mode so the caret position is exact (the
        // textarea's selection maps 1:1 to the buffer offsets).
        await page.getByRole("button", {name: "Edit", exact: true}).first().click();
        const editor = page.locator('textarea[data-smart-paste-scope="code"]').first();
        await editor.waitFor({state: "visible", timeout: 20_000});

        // Select the identifier on L3 (the usage) precisely.
        await page.evaluate(() => {
            const ta = document.querySelector<HTMLTextAreaElement>('textarea[data-smart-paste-scope="code"]');
            if (!ta) return;
            const marker = "return praxamLspProbeValue;";
            const lineStart = ta.value.indexOf(marker);
            const start = ta.value.indexOf("praxamLspProbeValue", lineStart);
            ta.focus();
            ta.setSelectionRange(start, start + "praxamLspProbeValue".length);
        });

        // ⇧F12 — the peek-references popup opens LSP-first.
        await page.keyboard.press("Shift+F12");
        const popup = page.getByRole("dialog", {name: "References (typescript) — praxamLspProbeValue"});
        await expect(popup).toBeVisible({timeout: 30_000});

        // SEMANTIC, not the text fallback: at least one hit row for the
        // real code occurrences (L1 definition / L3 usage)…
        await expect(
            popup.getByTitle(/Open .*LspPeekProbe\.ts at line (1|3)/).first()
        ).toBeVisible({timeout: 10_000});
        // …and NEVER the L5 string-mention row only the full-text
        // fallback can produce.
        await expect(popup).not.toContainText("mention-in-a-string");

        // Clean up.
        await deleteProbeFile(page, TS_PROBE_NAME);
    });
});
