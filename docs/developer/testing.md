# Testing

```{admonition} TL;DR
:class: tip
The testing architecture and its commands: the Vitest unit suite (185 spec files / 3,039 tests, counted from the tree and the runner), the Playwright e2e suite (38 spec files / 128 enumerated tests), ESLint under a ratcheting warning budget, and tsc --noEmit — all bundled into `bun run check`. It states the conventions (logic lives in lib so components stay thin; e2e specs are segmented per fix batch), shows how to run a single spec, and carries the coverage rule: every bug fix or feature arrives with the spec that would have caught it.
```

## The suites

| Command                  | Suite                                                                                                                                                                                                                                                                                                                                                            |
|--------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `bun run test:unit`      | **Vitest** — 185 unit-test files across `src/` (3,039 tests; 182 under `src/lib/__tests__/`, 2 beside the layout engines in `src/layout/__tests__/`, 1 beside the UI primitives in `src/components/ui/__tests__/`) covering the pure logic: parsers, formatters, ORM generators, the update checker, the HTML preview builder, keymaps, undo, CSV/JSON handling… |
| `bun run test:e2e`       | **Playwright** — 38 spec files under `e2e/` driving the real app (smoke, run modes, editor quality, undo, exports, menus, UI regressions), 128 enumerated tests (`bunx playwright test --list`)                                                                                                                                                                  |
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
    C --> U["vitest run<br/>185 files / 3,039 tests"]
    L -->|0 errors, 0 warnings| OK(("gate green"))
    T -->|clean| OK
    U -->|3,039 passed| OK
    W -->|bundle written| OK
```

Every arrow above is a hard gate: an ESLint error, a warning over the zero budget, a type error or a single failing test
fails the whole command with a non-zero exit.

## Suite shape, as counted from the tree

| Layer                                 | Files   | Tests          | Counted by                                           |
|---------------------------------------|---------|----------------|------------------------------------------------------|
| Unit — `src/lib/__tests__/`           | 182     | —              | `find src/lib/__tests__ -name '*.test.ts'`           |
| Unit — `src/layout/__tests__/`        | 2       | —              | `find src/layout/__tests__ -name '*.test.ts'`        |
| Unit — `src/components/ui/__tests__/` | 1       | —              | `find src/components/ui/__tests__ -name '*.test.ts'` |
| Unit — total                          | **185** | **3,039**      | the vitest run report                                |
| E2E — `e2e/*.spec.ts`                 | **38**  | **128**        | `bunx playwright test --list`                        |
| Lint budget                           | —       | **0 warnings** | `.lint-warning-budget` + `bun run lint`              |

The e2e enumeration (`--list`) walks the same serial, single-chromium configuration the real run uses: **one worker, 120
s timeout, zero retries** — flakiness is fixed, not retried.

## Conventions

- Unit tests target the **pure functions** — the codebase deliberately keeps logic in `src/lib/*` so components stay
  thin and testable. New logic (e.g. the ORM generators, `compareVersions`, `buildHtmlPreviewDoc`) arrives with its spec
  file in the same change.
- E2E specs run against a dev server with a `?project=default` preloaded session; the suite is segmented per fix batch,
  content-named (`final-fixes*.spec.ts`, `remaining-issues*.spec.ts`, …) so regressions pin their exact scenario.
- The lint budget ratchets: the file records the current warning count and CI fails if a change *increases* it.

## Running a single spec

```bash
bunx vitest run src/lib/__tests__/sql-orm.test.ts
bunx playwright test e2e/smoke.spec.ts
```

## Adding coverage

When you fix a bug or add a feature: add or extend the spec that would have caught it. Examples in this codebase:
`sql-orm.test.ts` (all six ORM flavors), `update-check.test.ts` (version compare + cadence + skip),
`html-preview-doc.test.ts` (linked-stylesheet capture with a stubbed fetch).
