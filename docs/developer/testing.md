# Testing

```{admonition} TL;DR
:class: tip
The testing architecture and its commands: the Vitest unit suite (261 spec files / 4,057 tests, counted from the tree and the runner), the Playwright e2e suite (39 spec files / 130 enumerated tests), ESLint under a ratcheting warning budget, and tsc --noEmit — all bundled into `bun run check`. It states the conventions (logic lives in lib so components stay thin; e2e specs are segmented per fix batch), shows how to run a single spec, and carries the coverage rule: every bug fix or feature arrives with the spec that would have caught it.
```

## The suites

| Command                  | Suite                                                                                                                                                                                                                                                                                                                                                            |
|--------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `bun run test:unit`      | **Vitest** — 261 unit-test files across `src/` (4,057 tests; 258 under `src/lib/__tests__/`, 2 beside the layout engines in `src/layout/__tests__/`, 1 beside the UI primitives in `src/components/ui/__tests__/`) covering the pure logic: parsers, formatters, ORM generators, the update checker, the HTML preview builder, keymaps, undo, CSV/JSON handling… |
| `bun run test:e2e`       | **Playwright** — 39 spec files under `e2e/` driving the real app (smoke, run modes, editor quality, undo, exports, menus, UI regressions), 130 enumerated tests (`bunx playwright test --list`)                                                                                                                                                                  |
| `bun run lint`           | ESLint with a **warning budget** (`scripts/lint-with-budget.mjs`, budget in `.lint-warning-budget` — currently **zero**)                                                                                                                                                                                                                                         |
| `bun run typecheck`      | `tsc --noEmit`                                                                                                                                                                                                                                                                                                                                                   |
| `bun run check`          | highlight worker + lint + typecheck + units in one shot                                                                                                                                                                                                                                                                                                          |
| `bun run check:examples` | validates the example registry counts and renders every example for py_compile                                                                                                                                                                                                                                                                                   |
| `bun run load:relay`     | **Load harness** — N simulated guests over SSE while a host posts synthetic frames (`scripts/load-test-relay.mjs`); reports delivery ratio, measured fps (median/p95), POST→SSE latency and join times against a running server (`PROBE_BASE`, `GUESTS`, `DURATION_MS`, `FPS`, `FRAME_BYTES`)                                                                    |
| `bun run verify:live`    | the collab relay + refresh/menus functional probes (the load harness's correctness-focused sibling)                                                                                                                                                                                                                                                              |

## What one `bun run check` verifies

```mermaid
flowchart TD
    C["bun run check"] --> W["build-highlight-worker.mjs<br/>rebuilds the generated public/highlight-worker.js"]
    C --> L["lint-with-budget.mjs<br/>eslint . --max-warnings 0<br/>build output (dist-desktop) is ignored"]
    C --> T["tsc --noEmit<br/>typecheck over the whole tree"]
    C --> U["vitest run<br/>261 files / 4,057 tests"]
    L -->|0 errors, 0 warnings| OK(("gate green"))
    T -->|clean| OK
    U -->|4,057 passed| OK
    W -->|bundle written| OK
```

Every arrow above is a hard gate: an ESLint error, a warning over the zero budget, a type error or a single failing test
fails the whole command with a non-zero exit.

## Suite shape, as counted from the tree

| Layer                                 | Files   | Tests          | Counted by                                           |
|---------------------------------------|---------|----------------|------------------------------------------------------|
| Unit — `src/lib/__tests__/`           | 258    | —              | `find src/lib/__tests__ -name '*.test.ts'`           |
| Unit — `src/layout/__tests__/`        | 2       | —              | `find src/layout/__tests__ -name '*.test.ts'`        |
| Unit — `src/components/ui/__tests__/` | 1       | —              | `find src/components/ui/__tests__ -name '*.test.ts'` |
| Unit — total                          | **261** | **4,057**      | the vitest run report                                |
| E2E — `e2e/*.spec.ts`                 | **39**  | **130**        | `bunx playwright test --list`                        |
| Lint budget                           | —       | **0 warnings** | `.lint-warning-budget` + `bun run lint`              |

The e2e enumeration (`--list`) walks the same serial, single-chromium configuration the real run uses: **one worker, 120
s timeout, zero retries** — flakiness is fixed, not retried.

That serial shape is a CONTRACT, not a leftover: the specs share server-side state (the run registry, terminal sessions,
the collab relay, the trusted workspace tree), so parallelizing by raising `workers` re-creates the two-worker flake class
this suite once shipped. CI parallelizes across RUNNERS instead — the e2e job runs a four-lane matrix (`serial` keeps the
four stateful specs together on one machine; `0/3`, `1/3` and `2/3` split the stateless remainder via `APP_E2E_SHARD` +
Playwright's `--shard`), each lane on its own checkout with its own server and `workers: 1`. Tuning the grid is the
`lane:` list in `.github/workflows/ci.yml`; the lane semantics live in `playwright.config.ts`.

```mermaid
flowchart LR
    A["130-test serial suite<br/>(one worker, shared server state)"] --> S["lane serial<br/>the four stateful specs"]
    A --> L0["lane 0/3 → --shard=1/3"]
    A --> L1["lane 1/3 → --shard=2/3"]
    A --> L2["lane 2/3 → --shard=3/3<br/>(the Run-All specs live here)"]
    S --> T["per-lane failure traces<br/>e2e-traces-lane-&lt;N&gt;-of-3"]
    L0 --> T
    L1 --> T
    L2 --> T
```

Two lane-born rules learned from the first sharded run:

- **A lane must not depend on specs it does not carry.** The Run-All batch specs (`scripts-verify`, `ui-fixes-batch-pill`,
  `ux-fixes`) passed serially only because `run-elapsed-counter.spec.ts` — which sorts earlier — left its 25-second
  `SleepProbe.py` in "Getting Started", keeping every later batch alive through their mid-run assertions. The lane that
  carries them carries no such predecessor, and the seven quick shipped scripts finished inside the assertion polling
  window. Every spec that needs a slow batch now seeds its own probe (`e2e/run-all-sleeper.ts`, swept by the residue
  teardown) — order-independent in every lane.
- **Lane artifacts get slash-free names.** `upload-artifact` rejects `/` in names, and the lane label `2/3` carries one —
  the red lane's trace bundles died at upload and were lost with the ephemeral runner. Each lane derives a safe twin
  (`2-of-3`) into `GITHUB_ENV` before the upload step.

## Conventions

- Unit tests target the **pure functions** — the codebase deliberately keeps logic in `src/lib/*` so components stay
  thin and testable. New logic (e.g. the ORM generators, `compareVersions`, `buildHtmlPreviewDoc`) arrives with its spec
  file in the same change.
- E2E specs run against a dev server with a `?project=default` preloaded session; the suite is segmented per fix batch,
  content-named (`final-fixes*.spec.ts`, `remaining-issues*.spec.ts`, …) so regressions pin their exact scenario.
- The lint budget ratchets: the file records the current warning count and CI fails if a change *increases* it.
- The e2e suite is serial by design (shared server-side state); CI cuts wall time by sharding across runners, never by
  raising `workers` — see the grid note above and the sharding block in `playwright.config.ts`.
- A stateless spec must be self-sufficient: the shard grid may run it WITHOUT the earlier-sorting specs whose residue it
  silently relied on. Need a slow batch or a fixture file? Seed it through the real workspace APIs and register the name
  with the residue teardown (`e2e/run-all-sleeper.ts` is the worked example).

## Running a single spec

```bash
bunx vitest run src/lib/__tests__/sql-orm.test.ts
bunx playwright test e2e/smoke.spec.ts
```

## Adding coverage

When you fix a bug or add a feature: add or extend the spec that would have caught it. Examples in this codebase:
`sql-orm.test.ts` (all six ORM flavors), `update-check.test.ts` (version compare + cadence + skip),
`html-preview-doc.test.ts` (linked-stylesheet capture with a stubbed fetch).
