# Contributing to Praxam

Thank you for considering a contribution. This guide is written from the code — the rules below are the ones the lint
gates, the tests, and the review process actually enforce.

## Table of contents

- [Quick start](#quick-start)
- [Project layout](#project-layout)
- [Coding standards](#coding-standards)
- [Adding a new feature](#adding-a-new-feature)
- [Adding a new API route](#adding-a-new-api-route)
- [Adding a new Python prelude signal](#adding-a-new-python-prelude-signal)
- [Running the tests](#running-the-tests)
- [Submitting a pull request](#submitting-a-pull-request)
- [Reporting bugs](#reporting-bugs)
- [License](#license)

## The flow at a glance

```mermaid
flowchart LR
    A[Fork & clone] --> B[bun install]
    B --> C[bun run dev\nlocalhost:3333]
    C --> D[Make the change]
    D --> E{bun run check\nlint + typecheck + tests}
    E -- fails --> D
    E -- passes --> F[Commit\nconventional message]
    F --> G[Push to your fork]
    G --> H[Open a Pull Request]
    H --> I[CI green?\nverify + build jobs]
    I -- no --> D
    I -- yes --> J[Review & merge]
```

The same loop the CI badge runs: `bun run check` locally is exactly the
`verify` job — a green local run is a green PR.

## Quick start

```bash
# 1. Fork & clone.
git clone https://github.com/HossamBalaha/Praxam.git && cd Praxam

# 2. Install dependencies (Bun is the canonical package manager).
#    Note that bun.lock is the single lockfile, and npm install works too.
bun install

# 3. Drop your chapter folders under python_scripts/ (or File → Open Project).
#    Make sure python3 is on your PATH for any folder you open on your machine.
```

```bash
# 4. Start the dev server.
bun run dev

# 5. Lint, type-check and run the unit tests before committing.
bun run check
```

## Project layout

The complete tree with counts lives in [PROJECT-LAYOUT.md](docs/reference/project-layout.md); the load-bearing rules
(layer map, invariants, state management, quality gates) in the [architecture contract](docs/developer/architecture.md).
The one-line version:

| Path                   | Rule                                                                                                                                     |
|------------------------|------------------------------------------------------------------------------------------------------------------------------------------|
| `src/app/ide/page.tsx` | The IDE page; the only place allowed to wire top-level components together (the marketing site's pages live beside it under `src/app/`). |
| `src/app/api/**`       | 150 routes; the only layer allowed to touch `fs`, `child_process`, or the network. No React.                                             |
| `src/components/**`    | Browser-only. May call `/api/*`, never `fs`.                                                                                             |
| `src/lib/**`           | Pure logic imported by both routes and components; must not import React components back.                                                |
| `src/layout/**`        | The two pure geometry engines, unit-tested.                                                                                              |
| `src/hooks/**`         | React glue over lib modules.                                                                                                             |
| `electron-main.js`     | Electron desktop main process; boots `.next/standalone/server.js` on the first free port from `127.0.0.1:3333`.                          |
| `scripts/**`           | Build, lint-budget, standalone asset copy, and symlink dereferencing helpers.                                                            |

## Coding standards

Enforced by `eslint.config.mjs` + `tsc --noEmit` and checked by `bun run lint` / `bun run typecheck`:

- **TypeScript strict** (`strict: true`; `noImplicitAny: false` is the one deliberate relaxation). Types over `any`;
  `@/*` imports only.
- **File sizes**: `max-lines` errors at **2,000 lines** for every new or refactored file. The 16 grandfathered monoliths
  are pinned at their current sizes in the budget ledger ([the architecture contract](docs/developer/architecture.md)
  §8) — a budget may only move DOWN: extract a module, then lower the number in the same change.
- **Warning budget**: `.lint-warning-budget` = 0 and stays there — zero warnings standing, none may be added. Fix
  warnings via `bun run lint:raw`. Never raise it.
- **Local snapshot folders are outside every gate**: a personal pre-release copy of the tree (`Backup1/`, any
  `Backup*/`) is NOT project content — `tsconfig.json` excludes it from typecheck, `eslint.config.mjs` ignores it in
  lint, and `.gitignore` keeps it out of git entirely, so a stale snapshot can never fail the gates and can never be
  pushed. Keep snapshots wherever you like; the gates will not see them.
- **Purity discipline**: browser-facing logic goes in `src/lib` as pure functions with a paired
  `src/lib/__tests__/<name>.test.ts` (jsdom is deliberately avoided — mock `window` with `vi.stubGlobal`). Components
  render; lib modules compute.
- **Client-safe twins**: never import `src/lib/scripts.ts` from a component (it pulls `node:fs`); use the browser twins
  (`slug-codec.ts`, `data-file-types.ts`).
- **State rules**: per-browser state in localStorage under `praxam.*` keys; cross-component signalling via `praxam:*`
  window events (serializable `detail`, paired cleanup, **no event handler writes files directly**); heavy/fast-changing
  page state through refs; untitled drafts are memory-only.
  See [the architecture contract](docs/developer/architecture.md) §3.
- **No new stores**: cross-component signalling uses the existing `praxam:*` bus, never a new shared store.
- **Naming**: React components in `PascalCase` files; lib modules in kebab-case files with the module's exports matching
  its name.
- **Snippet style** (also the style used in every documentation example in this folder):

```ts
// Split the camelCase variables from the CamelCase functions and classes.
const maxAttempts = 3;

// A guard function that decides whether a retry is still allowed.
function RetryAllowed(attemptCount: number): boolean {
    // Parentheses are always written on the if statement.
    if (attemptCount < maxAttempts) {
        return true;
    }
    return false;
}
```

Comments sit above the statement they describe and end with a period; double quotes everywhere except docstrings.
`camelCase` for variables; `CamelCase` for functions, classes, files and dictionary keys you introduce.
(Request/response field names are fixed by the API contract and stay exactly
as [API-CONTRACTS.md](docs/reference/api-contracts.md) documents them.)

## Adding a new feature

1. Read the [architecture contract](docs/developer/architecture.md) — the layer map decides where your code lives
   (component vs lib vs route) before anything else.
2. Put the logic in a pure `src/lib` module with unit tests; wire the UI in a component; surface it through the existing
   surfaces (menu item, quick action, context-menu group) rather than a new chrome surface.
3. Menus and context menus are data-driven — add items through `src/components/menu-bar.tsx` and the `menuGroupsForKind`
   spec (`src/lib/context-menu-spec.ts`), never a bespoke menu.
4. Wire any new setting into `DEFAULT_SETTINGS` (`src/lib/settings.ts`) and give it a row + search-index entry in the
   settings dialog.
5. Add or extend the e2e spec that covers the user-visible behavior; update the affected reference
   ([features-overview.md](docs/reference/features-overview.md) for menus and features).
6. Run `bun run check` — all three gates must pass before you commit.

## Adding a new API route

The shared contract (see [API-CONTRACTS.md](docs/reference/api-contracts.md) for the conventions and every existing
route):

```ts
// Export the Node.js runtime so this route can touch the filesystem.
export const runtime = "nodejs";

// Never let the route be statically evaluated.
export const dynamic = "force-dynamic";

// Handle one POST request against the shared JSON contract.
export async function POST(request: NextRequest): Promise<NextResponse> {
    // Parse the JSON body before touching anything.
    let body: { folder?: string; file?: string } = {};
    try {
        // Read the request body as JSON.
        body = await request.json();
    } catch {
        // Reject an unparsable body with the shared error shape.
        return NextResponse.json({error: "Invalid JSON body."}, {status: 400});
    }

    // Resolve the slugs through the shared sandbox guard.
    const resolved = resolveScriptPath(body.folder ?? "", body.file ?? "");
    if (!resolved) {
        // Refuse anything that escaped the scripts root.
        return NextResponse.json({error: "Invalid folder or file slug."}, {status: 400});
    }

    // Return the shared success shape.
    return NextResponse.json({ok: true, path: resolved.absPath});
}
```

Rules: import the shared helpers from `@/lib/scripts` (never re-implement slug decoding or the traversal guard); success
is `{ ok: true, … }` and failure is `{ error }` with a meaningful status; every spawn is an argv array (`shell: false`),
SIGKILL on timeout; file writes go through the shared `saveLocalHistorySnapshot`; long-running responses use the SSE
helper conventions (the standard four headers); anything per-file is `.py`-only unless it deliberately passes
`{ anyKind: true }`. Rate classes are prefix based — name your route so it lands in the right class (`/api/ai-*` for AI,
run/console/ term/debug/profile/test/stop/watch prefixes for exec).

## Adding a new Python prelude signal

Signals are **files in the per-run temp dir**, never stdout markers (stdout belongs to the user). In
`src/lib/python-prelude.ts`:

1. Pick a filename for the signal (for example `mymetrics.json`).
2. Emit it at exit (an `atexit` hook like the existing `variables.json`/`coverage.json` writers, or lazily like the
   figure/DataFrame captures).
3. Read it in the route's `finalize()` (`src/app/api/run/route.ts`) and attach it to the `end` event payload.
4. Render it in the Output panel family and document it
   in [API-EXECUTION-TESTS.md](docs/reference/api-execution-tests.md).

Keep the prelude defensive: a signal failure must never break the user's script — every capture is wrapped in a
best-effort guard, and the figures poller only emits artifacts whose size is stable across two polls.

## Running the tests

```bash
# The unit suite (Vitest, node environment, 185 files / 3,039 tests).
bun run test:unit

# The same files under Bun's own runner — vitest is the canonical gate
# (src/lib/__tests__/helpers/runner-compat.ts shims the vitest-only
# primitives; bunfig.toml keeps `bun test` off the Playwright specs).
bun test

# Watch mode for the module you are editing.
bun run test:unit:watch

# The e2e suite (Playwright, serial, single chromium, zero retries).
bun run test:e2e

# The examples corpus contract (compiles and executes all 3,700 examples).
bun run check:examples

# The full CI order.
bun run check
```

The e2e suite boots `bun run dev` locally or `bun run start` when `PRAXAM_E2E_SERVER=prod`. Flakiness is fixed, not
retried — the config has zero retries by design.

Writing tests? Keep them runner-compatible so `bun run test:unit` (vitest, the canonical gate) and `bun test` stay
interchangeable wherever possible: use
`vi.fn` / `vi.spyOn` / fake timers freely (both runners implement them), but stub globals through
`src/lib/__tests__/helpers/runner-compat.ts` (`stubGlobal` / `unstubAllGlobals` / `advanceTimersByTimeAsync`) instead of
the vitest-only `vi.*` variants, and if a suite pins `process.env.*` to a temp root, save the previous value and restore
it in `afterAll` — `bun test` runs every file in one shared process, so a leaked override poisons the files after you
(vitest would never show it).

## Submitting a pull request

1. One concern per PR; describe the user-visible change first.
2. `bun run check` green (lint budget not raised, typecheck clean, unit tests pass) — vitest is the canonical
   unit gate.
3. New logic in a pure lib module → ship its test file in the same PR.
4. User-visible feature → update the matching reference; route change →
   update [API-CONTRACTS.md](docs/reference/api-contracts.md) (and the group file it links to); setting change → update
   the settings catalog.
5. If you shrank a monolith, lower the `max-lines` budget in the same change; if you paid down warnings, lower
   `.lint-warning-budget` to the new measured count.
6. Do not reformat unrelated files; the warning budget exists precisely so risky mechanical sweeps stay out of feature
   PRs.

## Reporting bugs

Open an issue with: the browser + OS, the interpreter/runtime involved (if any), the exact steps, the observed versus
expected behavior, and the console output. For run issues include the timeout/truncation state shown on the run pill.
For API issues, the route and the request body shape (redact tokens — never paste the access token or an AI key).

## License

The project is licensed CC BY-NC 4.0 ([LICENSE](LICENSE)) — contributions are accepted under the same terms, and the
machine-readable metadata lives in [CITATION.cff](CITATION.cff).

**Ideas & IP:** by submitting a pull request you grant the author a perpetual, worldwide, non-exclusive, royalty-free
right to use, modify and redistribute your contribution as part of Praxam under its license terms — but you retain your
own copyright in it, and it must be yours to give. The author's reserved rights — the concepts and architectures behind
Praxam, trademarks, and all patent rights (none of which are licensed by the code license) — are unaffected by accepting
contributions; see [IP_NOTICE.md](IP_NOTICE.md), §8.
