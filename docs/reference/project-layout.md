# Praxam — Project Layout

```{admonition} TL;DR
:class: tip
The repository tree with measured counts — what lives where, what each directory owns, and what is deliberately absent — plus the bundled `python_scripts/` sample workspace that doubles as the fixture corpus. It is for contributors orienting themselves in the codebase before their first change.
```

The repository tree with counts (what lives where, and what is allowed to live there — the rules are in
the [architecture contract](../developer/architecture.md) §1). The catalogs of what each file does: {doc}
`components-reference` · {doc}`lib-reference`.

```{image} /_static/repo-layers.png
:alt: A horizontal bar chart of the repository by layer — 236 lib modules, 193 components, 185 unit test files, 150 API route files, 38 e2e specs, 32 UI primitives, 15 app pages.
:width: 100%
:align: center
```

The top level at a glance first — the detailed tree below fills in `src/` and the measured counts:

```text
praxam/
├── src/               # the app — app/ (15 pages + 150 API routes), components/, lib/, layout/, hooks/, data/, fonts/, proxy.ts.
├── docs/              # the ReadTheDocs site (Sphinx + Furo + MyST): guide/, reference/, developer/, changelog/, the project pages.
├── python_scripts/    # the bundled sample workspace — the default project and the fixture corpus (see below).
├── public/            # the PWA manifest, icons, sw.js, dict/ (7 spell dictionaries), robots, sitemap.
├── e2e/               # the Playwright end-to-end specs.
├── scripts/           # the build/dev/verify scripts (dev, build, desktop, copy-standalone, dereference-standalone, …).
├── build/             # installer.nsh (the NSIS assisted-installer logic) + postinst-deb.sh (the .deb's praxam:// URL-handler registration).
├── bin/               # the vendored 7za binary (RAR/7z support).
├── .github/           # ci.yml, release.yml, release-desktop.yml, gh-pages.yml + repo meta (CODEOWNERS, FUNDING, dependabot).
├── electron-main.js   # the Electron main process (port selection, splash, tray, deep links, auto-update, GPU fallback).
├── package.json / bun.lock / bunfig.toml  # the Bun-first toolchain: the scripts, the electron-builder build config, the test ignores.
├── next.config.ts / tailwind.config.ts / postcss.config.mjs / eslint.config.mjs / tsconfig.json / vitest.config.ts / playwright.config.ts  # the toolchain configs.
├── Dockerfile / docker-compose.yml / Caddyfile  # the container deployment (oven/bun:1-debian + python3 + the scientific stack).
├── README.md / CONTRIBUTING.md / CHANGELOG.md / CODE_OF_CONDUCT.md / DISCLAIMER.md / IP_NOTICE.md / SECURITY.md  # the project meta files.
├── CITATION.cff / LICENSE / .readthedocs.yaml  # citation, license, the docs host config.
└── .env.example       # the NEXT_PUBLIC_* overrides (app name, tagline, scripts dir).
```

```text
praxam/
├── README.md  # Orientation, quick start, the documentation index.
├── CONTRIBUTING.md   # Contribution guide (the architecture contract lives in docs/developer).
├── docs/  # The ReadTheDocs site (Sphinx + Furo): guide/, reference/ (the 17-page in-repo set's single home), developer/, the project pages (privacy, safety, accessibility, the IP notice).
├── CHANGELOG.md / CONTRIBUTING.md / CODE_OF_CONDUCT.md / DISCLAIMER.md / IP_NOTICE.md  # project meta (the security policy lives at docs/security.md) (IP_NOTICE.md = the Intellectual Property & Ideas Protection Notice, summarized as the docs' "Intellectual Property & Ideas Protection Notice" page).
├── package.json  # Bun-first scripts: dev/build/start/desktop/lint/typecheck/test/check.
├── bun.lock  # The single lockfile (Bun is the canonical package manager).
├── bunfig.toml  # [test] pathIgnorePatterns — keeps `bun test` off the Playwright e2e specs.
├── tsconfig.json  # strict: true, noImplicitAny: false, @/* → src/*.
├── eslint.config.mjs  # The max-lines budget ledger (2,000 default; 16 grandfathered monoliths).
├── .lint-warning-budget  # 0 — the warning ratchet (down only; zero-warning policy).
├── next.config.ts  # standalone output, security headers, serverExternalPackages.
├── playwright.config.ts  # serial, single-chromium, 120 s, 0 retries, dev|prod webServer.
├── tailwind.config.ts / postcss.config.mjs / components.json
├── Dockerfile  # oven/bun:1-debian + python3 + the scientific stack.
├── docker-compose.yml  # port 3333, bind-mounted python_scripts/, named run volume.
├── Caddyfile  # reverse proxy on :81 with XTransformPort routing.
├── CITATION.cff / LICENSE
├── .github/workflows/  # ci.yml (bun run check on every push/PR) + release-desktop.yml (desktop artifacts on v* tags).
│
├── src/
│   ├── app/  # the IDE page, the public website pages and the API.
│   │   ├── layout.tsx  # metadata, fonts, theme provider, the pre-paint bootstrap scripts.
│   │   ├── page.tsx  # 324 lines — the marketing landing page (the live read-only demo).
│   │   ├── ide/page.tsx  # 21,560 lines — the orchestrator monolith (71 dynamic imports).
│   │   ├── globals.css  # the data-theme blocks + design tokens (the 47-theme registry lives in src/lib/ui-themes.ts).
│   │   ├── tour/ download/ templates/ extensions/ collaboration/ architecture/ security/ privacy/ accessibility/ features/ release-notes/ (+release-notes.xml RSS)  # the public website pages.
│   │   └── api/  # 150 route.ts files across 124 top-level folders — the ONLY fs/child_process/network layer.
│   │       ├── run/ (+queue), run-all, run-journal, run-input, stop  # execution + the structured run journal.
│   │       ├── console/ (+variable), debug, time-travel  # kernels, pdb, traces.
│   │       ├── profile, line-profile, hypothesis-run, test/ (+collect)  # tests & profiling.
│   │       ├── term/ (+stream), tasks, watch, watch-dir  # terminal & watching.
│   │       ├── file, code, file-{create,write,delete,rename,duplicate,copy,move,stats}, files-import  # file ops.
│   │       ├── folders, folder-{create,delete,rename,move,stats,zip,lint,compare,list}, open-folder  # folder ops.
│   │       ├── archive, batch-zip, compress, upload-zip, download  # zip family.
│   │       ├── github-import, import-ipynb, import-py, resolve-path
│   │       ├── projects/ (+create), project-{settings,appearance,backup}  # projects.
│   │       ├── local-history/ (list+save+restore+diff)  # snapshots.
│   │       ├── lint, typecheck, format, fix-all, ast, disasm  # code intelligence.
│   │       ├── rename-preview, refactor, spell, docstring-coverage
│   │       ├── full-text-search, project-symbols, snippets, templates, notes, todos
│   │       ├── lsp/ (12 routes + the lsp-dispatch.ts dispatcher)  # the LSP HTTP surface (Pyright + the generic sidecars).
│   │       ├── git-{status,log,commit,branch,diff,diff-content,blame,command,file-ages}  # git suite + the file-age lens.
│   │       ├── envs, create-venv, env-sync, install-deps, pip-{install,list}, python-check, runtime-check, env-drift, devcontainer
│   │       ├── hierarchy, workspace-info, project-identity, project-outputs, stream-ticket, desktop-port  # the workspace-trust, hierarchy and desktop-config routes.
│   │       ├── data-file, data-sheet, data-sheet-write, duckdb-query, sqlite-query  # data workbenches.
│   │       ├── export/ (md, html, ipynb, folder-ipynb), figure/[runId]/[figureName]
│   │       ├── preview, preview-stream, http-proxy  # live web preview + relay.
│   │       ├── ai-chat, ai-completion, ai-generate-tests, ai-keys, ai-test, agent-plan  # AI.
│   │       ├── media-trim, screenshot-save, pdf-info, bytes, convert, validate-config, audit
│   │       ├── collab, stats, health  # platform.
│   │       └── local-history/list/route-helpers.ts  # non-route helper #1 of 2 (the other is lsp/lsp-dispatch.ts above).
│   ├── components/  # 169 app components at the top level + toolbox/ (15) + settings/ (3) + site/ (6) + the shared 32 ui/ primitives.
│   │   ├── code-viewer*.tsx  # the Python editor family (monolith + 9 extracted siblings).
│   │   ├── file-viewer.tsx  # the every-other-language viewer (9,246 lines — every grammar-kind source view renders through the worker pipeline; CodeViewSurface.tsx extracted).
│   │   ├── CodeViewSurface.tsx  # the shared VIEW-mode overlay host (ruler + spell zigzags; extracted from file-viewer.tsx).
│   │   ├── folder-tree.tsx  # the explorer monolith (12,690 lines — search + Advanced Search popup + the recents-first landing list).
│   │   ├── menu-bar.tsx  # the 15 menus + right-side quick actions (4,966 lines; the menu-tooltips toggle lives here).
│   │   ├── settings-dialog.tsx  # the 17-tab settings dialog (9,814 lines — Collaboration, Accessibility and Media tabs included).
│   │   ├── output-panel.tsx, diagnostics-panel.tsx, tests-panel.tsx, ...  # the bottom dock.
│   │   ├── toolbox/  # 15 files — the Developer Toolbox tabs + studios.
│   │   ├── settings/  # extracted tab modules (focus-tab.tsx, collaboration-tab.tsx — the live-session-hosting panel).
│   │   ├── site/  # 6 files — the public website shell + landing demo + wordmark.
│   │   └── ui/  # 33 shadcn/Radix primitives (incl. the custom floating/resizable dialogs).
│   ├── lib/  # 235 pure modules + the content corpora.
│   │   ├── examples-data/  # 91 content modules — the 3,700-example library.
│   │   ├── __tests__/  # 182 test files + helpers/runner-compat.ts (the vitest↔bun shim) + fixtures/mock-langserver.mjs (the 2 layout-engine tests live in src/layout/__tests__; the full suite spans 185 files / 3,039 tests across src/).
│   │   └── *.ts  # the pure logic (see the lib references).
│   ├── layout/  # split-pane-engine.ts + code-overlay-engine.ts (+ 2 test files).
│   ├── hooks/  # 8 React hooks.
│   ├── data/  # templates-manifest.json (61 entries).
│   ├── fonts/  # self-hosted font files.
│   └── proxy.ts  # the API guard: opt-in bearer auth + 3-class rate limiting.
│
├── public/  # manifest + icons + sw.js + dict/ (7 dictionaries) + robots + sitemap.
├── python_scripts/  # the default sample workspace (see below).
├── e2e/  # 38 Playwright specs / 128 tests (content-named; file versioning stays in the changelog).
├── scripts/  # 21 build/dev/verify scripts (dev/build/start/desktop, the highlight-worker + copy/dereference-standalone chain, lint-with-budget + ratchet-max-lines, the check-* gates, sync-citation, the verify-* suites, gen-favicons, load-test-relay).
└── bin/  # the vendored 7za binary (RAR/7z support).
```

## `python_scripts/` — the default sample workspace

The bundled sample project that ships with the repo (and the default scripts root until you open another project):
`Data & Docs` (data files, documents, long files), `Getting Started`, `Languages` (MATLAB/R/web/language labs), `Media`
(a media gallery + playback), `Python Projects`, `Structure & Edge Cases` (nested folders, archives, unsupported types —
the binary fixtures are `SystemLibrary.dll` and friends; the `Installer.exe` sample was removed), plus `README.md` and
`ProjectOverview.md`. It doubles as the fixture corpus for the folder-tree edge cases (nested paths, names with spaces,
deep structures).

`Data & Docs/Long Files/` is the long-file rendering stress corpus — `LongModule.py`, `LongReport.md`,
`MarathonNotebook.ipynb`, `BigSchema.sql`, `WideSensor.csv` and `LongReadme.md`, a 4 500-line Markdown document (deep
heading nests, wide tables, fenced code in many languages, Mermaid diagrams, KaTeX math, task lists, collapsible
details, footnotes and GitHub alerts). To verify the Markdown viewer against it: open the file (the first paint should
be quick and the tab must never freeze), jump between sections from the outline, scroll to the very bottom and back to
the top, switch Edit ↔ View, and run the in-file Find (`Ctrl+F`) over the whole document.

## The `.praxam` folder — a project's own memory

Every project folder carries a hidden `.praxam/` where the project's own state lives (the bundled `python_scripts/`
grows one on first use containing `settings.json`, `appearance.json`, `notes.json`, `spell-ignore.json`, `project-id` and
`active-project.json`). The rule is "anything related to the project stays in the project" — move the folder to another
machine, or re-open it after a browser wipe, and its settings, notes, outputs and identity travel with it:

```text
<project-root>/.praxam/
├── project-id          # the stable identity — a crypto UUID minted on first need, the workspace-trust key.
├── settings.json       # the per-project settings overrides (seeded from the browser's copy on first save).
├── appearance.json     # the explorer's folder/file icon and color customizations.
├── notes.json          # the per-script notes map (folder + file pairs).
├── spell-ignore.json   # the project dictionary — the words spell-check skips.
├── interpreter.json    # the pinned Python interpreter (the env-sync "pin" action).
├── source.json         # github-import provenance: url, mode, ref, subpath, importedAt.
├── outputs.json        # the last finished run of every file (60-entry FIFO, 40,000-char field caps).
└── outputs/            # the per-run archive — one JSON per finished run (200-run FIFO cap), bodies load on demand.
```

| Artifact            | Written by                                                                   | Read by                                                |
|---------------------|------------------------------------------------------------------------------|--------------------------------------------------------|
| `project-id`        | `POST /api/project-identity` (a `crypto.randomUUID()`)                       | `GET /api/workspace-info`; the workspace-trust dialog  |
| `settings.json`     | the settings dialog's project profile; `POST /api/project-settings` seeds it | the settings load merge; `GET /api/project-settings`   |
| `appearance.json`   | the explorer's customization picker (debounced)                              | the folder tree's appearance overrides; project backup |
| `notes.json`        | `POST /api/notes` (atomic temp-rename writes)                                | `GET /api/notes`; the notes mirror in localStorage     |
| `spell-ignore.json` | the project dictionary dialog                                                | the spell-checker; the dictionary dialog               |
| `interpreter.json`  | the env-sync pin action                                                      | interpreter selection (the pinned-interpreter pill)    |
| `source.json`       | `/api/github-import` at import time                                          | github-import refresh; the source sidecar menu         |
| `outputs.json`      | `POST /api/project-outputs` at run completion (fire-and-forget)              | the restore-on-reopen path; run history                |
| `outputs/`          | `POST /api/project-outputs` with `archive: true`                             | run history's archive view (a body loads via `?load=`) |

Two registry files live only in the DEFAULT scripts root's `.praxam/` (that is why the sample `python_scripts/.praxam/`
also carries `active-project.json`): `active-project.json` — the active-project pointer the server restores at startup —
and `projects.json` — the created-projects registry that keeps freshly created (still empty) projects listed and
switchable. The USER-level stores sit outside every project: `~/.praxam/ai-keys.json` (the server-side AI keyring, 0600)
and `~/.praxam/snapshots/` (the short-link snapshot store, LRU-capped at 500), while local-history snapshots go to the
OS temp dir — `praxam-local-history/<12-char project hash>/<folder slug>/<file slug>/<ms>.txt`, newest 50 per file, with
`.label` sidecars on labeled ones. The Settings → Backup tab exports the active project's `.praxam/` as one zip and
imports it back on any machine.

## Where things are NOT

There is no `middleware.ts` (Next 16 uses `src/proxy.ts`), no `READMEs/` folder (the reference set's single home is
`docs/reference/`), no `prisma/` or database (the echo scripts in package.json confirm), and no `tests/` folder (unit
tests live beside their modules in `src/lib/__tests__/` and `src/layout/__tests__/`; e2e lives in `e2e/`). The CI
workflows live in `.github/workflows/` (`ci.yml` runs `bun run check` on every push and pull request;
`release-desktop.yml` builds and publishes the desktop artifacts on `v*` tags). The unit suite runs green under BOTH
runners — `bun run test:unit` (vitest, the check gate) and `bun test` — thanks to the runner-compat shim in
`__tests__/helpers/`.
