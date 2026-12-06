# Testing

```{admonition} TL;DR
:class: tip
The testing architecture and its commands: the Vitest unit suite (139 spec files, mostly over the pure logic in src/lib), the Playwright e2e suite (35 spec files driving the real app), ESLint under a ratcheting warning budget, and tsc --noEmit — all bundled into bun run check. It states the conventions (logic lives in lib so components stay thin; e2e specs are segmented per fix batch), shows how to run a single spec, and carries the coverage rule: every bug fix or feature arrives with the spec that would have caught it.
```

## The suites

| Command | Suite |
|---------|-------|
| `bun run test:unit` | **Vitest** — 137 unit-test files across `src/` (2,284 tests; 134 under `src/lib/__tests__/`, the rest beside the layout engines and the UI primitives) covering the pure logic: parsers, formatters, ORM generators, the update checker, the HTML preview builder, keymaps, undo, CSV/JSON handling… |
| `bun run test:e2e` | **Playwright** — 35 spec files under `e2e/` driving the real app (smoke, run modes, editor quality, undo, exports, menus, UI regressions) |
| `bun run lint` | ESLint with a **warning budget** (`scripts/lint-with-budget.mjs`, budget in `.lint-warning-budget`) |
| `bun run typecheck` | `tsc --noEmit` |
| `bun run check` | highlight worker + lint + typecheck + units in one shot |
| `bun run check:examples` | validates the example registry counts and renders every example for py_compile |

## Conventions

- Unit tests target the **pure functions** — the codebase deliberately keeps logic in `src/lib/*` so components stay thin and testable. New logic (e.g. the ORM generators, `compareVersions`, `buildHtmlPreviewDoc`) arrives with its spec file in the same change.
- E2E specs run against a dev server with a `?project=default` preloaded session; the suite is segmented per fix batch, content-named (`final-fixes*.spec.ts`, `remaining-issues*.spec.ts`, …) so regressions pin their exact scenario.
- The lint budget ratchets: the file records the current warning count and CI fails if a change *increases* it.

## Running a single spec

```bash
bunx vitest run src/lib/__tests__/sql-orm.test.ts
bunx playwright test e2e/smoke.spec.ts
```

## Adding coverage

When you fix a bug or add a feature: add or extend the spec that would have caught it. Examples in this codebase: `sql-orm.test.ts` (all six ORM flavors), `update-check.test.ts` (version compare + cadence + skip), `html-preview-doc.test.ts` (linked-stylesheet capture with a stubbed fetch).
