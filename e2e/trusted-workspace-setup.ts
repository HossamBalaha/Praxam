/**
 * trusted-workspace-setup.ts — the suite-wide TRUST SEED (#95c).
 *
 * The workspace-trust feature (src/lib/workspace-trust.ts) auto-opens a
 * modal "Do you trust the files in this workspace?" dialog in every
 * browser context whose localStorage holds no decision for the
 * workspace root, and gates Run / Debug / the Terminal tab behind that
 * decision. That gating is the FEATURE — but the pre-trust e2e suite
 * (30+ specs, each with its own loadApp()/goto) was written against an
 * implicitly-trusting app: without a seed the modal would swallow every
 * spec's clicks and every Run click would open the dialog instead of
 * executing.
 *
 * Rather than editing every spec, this globalSetup writes the SAME
 * localStorage doc the dialog itself persists (the v2 wrapper from
 * src/lib/workspace-trust.ts, keyed by the /api/workspace-info root)
 * into a Playwright storageState; playwright.config.ts points its
 * `use.storageState` at the file, so every FIXTURE-created context
 * boots with the workspace already trusted. The dedicated trust spec
 * (trust-gating.spec.ts) opts out: it creates its own contexts via
 * browser.newContext() and clears the key, so the fresh/seeded paths
 * keep their own coverage.
 *
 * Ordering guarantees (read from Playwright's runner): the webServer
 * plugin starts and is awaited BEFORE the global-setup tasks run, and
 * the per-run outputDir cleanup ("clear output") is ordered FIRST — so
 * by the time this runs the app answers /api/workspace-info and
 * writing inside test-results/ survives the run.
 */
import {mkdirSync, writeFileSync} from "node:fs";
import {dirname, resolve} from "node:path";
import type {FullConfig} from "@playwright/test";

/** Where the generated storage state lands (inside the gitignored,
 *  per-run-cleaned output dir — see the ordering note above). */
export const TRUSTED_STATE_PATH = "test-results/.trusted-workspace-state.json";

/** The storage key the trust doc lives under (src/lib/workspace-trust.ts). */
const WORKSPACE_TRUST_KEY = "praxam.workspace-trust";

export default async function globalSetup(config: FullConfig): Promise<void> {
    // The suite's base URL — the same one the fixture contexts navigate
    // with (the config pins localhost:3333; the storage state's origin
    // must match it or Playwright would not apply the localStorage).
    const baseURL: string =
        (config.projects[0]?.use?.baseURL as string | undefined) ?? "http://localhost:3333";

    // The root the app keys trust decisions by — /api/workspace-info.
    let root: string | null = null;
    const deadline = Date.now() + 30_000;
    while (root === null && Date.now() < deadline) {
        try {
            const res = await fetch(`${baseURL}/api/workspace-info`);
            if (res.ok) {
                const data = (await res.json()) as {root?: string};
                if (typeof data.root === "string" && data.root) root = data.root;
            }
        } catch {
            /* the webServer may still be settling — retry */
        }
        if (root === null) await new Promise((r) => setTimeout(r, 500));
    }

    // The storage state: a trusted decision for the real workspace root,
    // exactly the shape loadWorkspaceTrust parses (StoredTrustDoc v2).
    const state = root
        ? {
              cookies: [],
              origins: [
                  {
                      origin: new URL(baseURL).origin,
                      localStorage: [
                          {
                              name: WORKSPACE_TRUST_KEY,
                              value: JSON.stringify({
                                  v: 2,
                                  entries: {
                                      [root]: {trusted: true, decidedAt: Date.now(), root},
                                  },
                                  dismissals: {},
                              }),
                          },
                      ],
                  },
              ],
          }
        : {cookies: [], origins: []};

    const configDir = config.configFile ? dirname(config.configFile) : process.cwd();
    const file = resolve(configDir, TRUSTED_STATE_PATH);
    mkdirSync(dirname(file), {recursive: true});
    writeFileSync(file, JSON.stringify(state), "utf-8");

    if (root === null) {
        // Loud and early: every trust-gated spec will fail downstream.
        console.error(
            `[trust-setup] could not read /api/workspace-info from ${baseURL} — the trust seed is EMPTY (Run/Terminal specs will fail)`
        );
    } else {
        console.log(`[trust-setup] seeded a trusted decision for ${root} (${TRUSTED_STATE_PATH})`);
    }
}
