import {defineConfig, devices} from "@playwright/test";

/* TRUST SEEDED BY DEFAULT (#95c) — the workspace-trust gate auto-opens
 * a modal dialog in every fresh context and gates Run/Debug/Terminal
 * behind the decision. The globalSetup fetches the workspace root and
 * writes a storageState that pre-trusts it for every FIXTURE-created
 * context, so the pre-trust suite keeps running against a trusted
 * workspace (the trust spec creates its own fresh contexts instead).
 * The file is regenerated per run inside the (cleaned-first) output
 * dir; see e2e/trusted-workspace-setup.ts for the full rationale. */
// The trust-seed globalSetup MODULE PATH (Playwright's Config typing
// accepts a path string; it imports the file and calls its default
// export — same behavior as the function reference this used to pass,
// which the 1.65 typings no longer allow).
const trustedWorkspaceSetup = "./e2e/trusted-workspace-setup";

const trustedWorkspaceState = "test-results/.trusted-workspace-state.json";

/**
 * Praxam — Playwright smoke-test config.
 *
 * The suite is a SERIAL smoke pass: one server, shared server-side
 * state (run registry, term sessions), tests that build on each other.
 * Hence fullyParallel: false and a single chromium project — Playwright
 * then runs everything in one worker, in file order.
 *
 * The `webServer` boots dev or prod — see the APP_E2E_SERVER switch
 * documented just above the config object.
 */
/**
 * The `webServer` boots either the dev server or the production
 * standalone build, selected by APP_E2E_SERVER:
 *   - unset / "dev"  → `bun run dev` (compile-on-demand; fine on roomy
 *     machines, but a cold dev server can transiently use ~2 GB RSS
 *     while compiling the 16k-line page, which OOMs constrained
 *     sandboxes next to a Chromium instance).
 *   - "prod"         → `bun run start` (requires `bun run build`
 *     first). Boots in ~1 s, serves with a fraction of the memory,
 *     exercises the exact artifact users run, and the build itself
 *     becomes part of the gate. CI uses prod for these reasons.
 */
// read the shard lane's port ONCE with a single default (3333)
// and thread it through EVERY port mention below (baseURL, the webServer
// url probe, the webServer port hint, the server pin) so
// APP_E2E_PORT actually moves the whole suite, not just the hint.
// The standalone prod server defaults to port 3000 and the dev path
// probes 3333 itself (scripts/dev.mjs) — both are PINNED to e2ePort.
const e2ePort = Number(process.env.APP_E2E_PORT) || 3333;

// the old `PORT=3333 bun run start` prefix assignment only
// works in POSIX shells (cmd.exe on Windows cannot parse it). cross-env
// is not a dependency here, so the pin rides webServer.env instead — an
// env object Playwright applies with no shell parsing at all. That env
// REPLACES the child environment, so process.env is spread first (PATH
// must survive); the cast sheds the `| undefined` process.env values
// the option's typing rejects.
const prodServer = process.env.APP_E2E_SERVER === "prod";
const serverCommand = prodServer ? "bun run start" : "bun run dev";
const serverEnv = {...process.env} as Record<string, string>;
if (prodServer) serverEnv.PORT = String(e2ePort);
else serverEnv.APP_DEV_PORT = String(e2ePort);

/* PARALLEL-SAFE SHARDING — the suite is SERIAL by default (one
 * worker: specs share server-side state — run registry, term sessions,
 * the collab relay). CI still splits WALL TIME by sharding the
 * STATELESS specs across RUNNERS (.github/workflows/ci.yml runs a
 * lane matrix): the "serial" lane keeps the stateful specs (smoke,
 * collab-remote-display, db-editing-and-workspace,
 * terminal-sanitization) together on one machine, and the remainder
 * lanes set APP_E2E_SHARD="i/N" (this filter DROPS the stateful
 * specs from the lane) plus Playwright's --shard flag to split what
 * remains. The env lane label is 0-indexed, Playwright's --shard is
 * 1-indexed — CI computes flag = label + 1. The wired grid is
 *   lane serial + lane 0/3 + lane 1/3 + lane 2/3
 * with each lane on its OWN checkout+server (ports only matter when
 * two lanes share a machine, e.g. a local grid via APP_E2E_PORT).
 * BROWSER PINNING: the Playwright browsers are installed by
 * `bunx playwright install` from the PINNED @playwright/test version
 * (no ^ range — see package.json), and PLAYWRIGHT_BROWSERS_PATH is
 * honored for the CI cache; device emulation cannot drift mid-run. */
const shardMode = process.env.APP_E2E_SHARD ?? "";
const statefulSpecs = [
    "smoke.spec.ts",
    "collab-remote-display.spec.ts",
    "db-editing-and-workspace.spec.ts",
    "terminal-sanitization.spec.ts",
];

export default defineConfig({
    testDir: "./e2e",
    globalSetup: trustedWorkspaceSetup,
    // The residue sweep: specs that create probe files through the real
    // workspace APIs never delete them, so the shipped tree (and the
    // NEXT spec's view of it — see the Run-All budget note in the
    // teardown module) would carry them after a run. One teardown pass
    // deletes every known probe filename under python_scripts/.
    globalTeardown: "./e2e/probe-residue-teardown.mjs",
    ...(shardMode === "serial"
        ? {testMatch: statefulSpecs}
        : shardMode.includes("/")
            ? {
                // The sharded lanes run every spec EXCEPT the stateful ones;
                // Playwright's --shard flag then splits the remainder.
                testIgnore: statefulSpecs,
            }
            : {}),
    // 120s per test: dev-mode e2e pays first-compile costs inside the test
    // budget (a cold `next dev` compiling the 16k-line page plus the
    // file/run routes can eat 30-60s before assertions even start). The
    // suite is SERIAL with one worker, so a generous per-test cap costs
    // nothing on fast machines and only ever helps slow/cold ones.
    timeout: 120_000,
    fullyParallel: false,
    // WORKERS PINNED TO ONE. The suite is serial BY DESIGN (one
    // server, shared server-side state — project pointer, run registry,
    // term sessions), but "fullyParallel: false" alone does NOT promise
    // a single worker: it only serializes the TESTS WITHIN each file,
    // and Playwright still spreads FILES across as many workers as the
    // machine reports. GitHub's ubuntu-latest reports 2 — the 0.4.0
    // release CI ran "128 tests using 2 workers", so files ran
    // CONCURRENTLY against the one server and every spec's tree fetch
    // raced every other spec's project switches ("Running 128 tests
    // using 2 workers" in the job log; two release runs flaked different
    // tests with the same signature — a [data-vrow] locator losing its
    // row after a foreign spec's POST /api/projects switch — and each
    // flaked test passed on a single worker). Pinning workers: 1 makes
    // the runner match the serial contract the config documents above;
    // the CLI --workers flag can still override when a lane is needed.
    workers: 1,
    retries: 0,
    use: {
        baseURL: `http://localhost:${e2ePort}`,
        // Trace retention has to survive the retries pin below: with
        // retries: 0, "on-first-retry" records a trace for exactly zero
        // tests (there is never a retry to attach it to), so a red run
        // ships with no trace.zip to open. "retain-on-failure" records
        // every test and deletes the trace only when it passes — the
        // failure diagnostics actually exist when a spec goes red.
        trace: "retain-on-failure",
        // #95c — every fixture context boots with the workspace trusted
        // (written by the globalSetup above; manual browser.newContext()
        // contexts — the trust spec's — stay untouched).
        storageState: trustedWorkspaceState,
    },
    webServer: {
        command: serverCommand,
        // the port pin reaches the spawned server through this env
        // object (no `PORT=…` shell prefix, which cmd.exe cannot parse);
        // both server modes then listen on the same e2ePort every
        // other mention above uses (start.mjs reads PORT, dev.mjs reads
        // APP_DEV_PORT).
        env: serverEnv,
        // the readiness probe (and shard-lane isolation) rides
        // this url. Playwright forbids setting BOTH url and port ("Either
        // 'port' or 'url'"), so url alone carries the port — the old
        // conditional port field crashed the config whenever
        // APP_E2E_PORT was set.
        url: `http://localhost:${e2ePort}`,
        reuseExistingServer: !process.env.CI,
        timeout: 120_000,
    },
    projects: [
        {
            name: "chromium",
            use: {...devices["Desktop Chrome"]},
        },
    ],
});
