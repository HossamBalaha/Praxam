# Praxam — Project Layout

```{admonition} TL;DR
:class: tip
The repository tree with measured counts — what lives where, what each directory owns, and what is deliberately absent — plus the bundled `python_scripts/` sample workspace that doubles as the fixture corpus. It is for contributors orienting themselves in the codebase before their first change.
```

The repository tree with counts (what lives where, and what is allowed to live there — the rules are in the [architecture contract](../developer/architecture.md) §1). The catalogs of what each file does: {doc}`components-reference` · {doc}`lib-reference`.

```text
praxam/
├── README.md  # Orientation, quick start, the documentation index.
├── CONTRIBUTING.md   # Contribution guide (the architecture contract lives in docs/developer).
├── docs/  # The ReadTheDocs site (Sphinx + Furo): guide/, reference/ (the 17-page in-repo set's single home), developer/, the project pages (privacy, safety, accessibility, the IP notice).
├── CHANGELOG.md / VERIFICATION_REPORT.md / SECURITY.md / CONTRIBUTING.md / CODE_OF_CONDUCT.md / DISCLAIMER.md / IP_NOTICE.md  # project meta (IP_NOTICE.md = the Intellectual Property & Ideas Protection Notice, summarized as the docs' "Intellectual Property & Ideas Protection Notice" page).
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
│   │   ├── page.tsx  # 323 lines — the marketing landing page (the live read-only demo).
│   │   ├── ide/page.tsx  # 19,897 lines — the orchestrator monolith (66 dynamic imports).
│   │   ├── globals.css  # the 47 data-theme blocks + design tokens.
│   │   ├── tour/ download/ templates/ extensions/ collaboration/ architecture/ security/ privacy/ accessibility/ features/ release-notes/ (+release-notes.xml RSS)  # the public website pages.
│   │   └── api/  # 132 route.ts files — the ONLY fs/child_process/network layer.
│   │       ├── run/ (+queue), run-all, run-input, stop  # execution.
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
│   │       ├── lsp/ (7 routes)  # the Pyright sidecar HTTP.
│   │       ├── git-{status,log,commit,branch,diff,diff-content,blame,command}  # git suite.
│   │       ├── envs, create-venv, env-sync, install-deps, pip-{install,list}, python-check, runtime-check
│   │       ├── data-file, data-sheet, data-sheet-write, duckdb-query, sqlite-query  # data workbenches.
│   │       ├── export/ (md, html, ipynb, folder-ipynb), figure/[runId]/[figureName]
│   │       ├── preview, preview-stream, http-proxy  # live web preview + relay.
│   │       ├── ai-chat, ai-completion, ai-generate-tests, ai-keys, ai-test, agent-plan  # AI.
│   │       ├── media-trim, screenshot-save, pdf-info, bytes, convert, validate-config, audit
│   │       ├── collab, stats, health  # platform.
│   │       └── local-history/list/route-helpers.ts  # the one non-route helper.
│   ├── components/  # 164 app components at the top level + toolbox/ (15) + settings/ (3) + site/ (6) + the shared 33 ui/ primitives.
│   │   ├── code-viewer*.tsx  # the Python editor family (monolith + 9 extracted siblings).
│   │   ├── file-viewer.tsx  # the every-other-language viewer (8,659 lines — every grammar-kind source view renders through the worker pipeline; CodeViewSurface.tsx extracted).
│   │   ├── CodeViewSurface.tsx  # the shared VIEW-mode overlay host (ruler + spell zigzags; extracted from file-viewer.tsx).
│   │   ├── folder-tree.tsx  # the explorer monolith (12,105 lines — search + Advanced Search popup + the recents-first landing list).
│   │   ├── menu-bar.tsx  # the 15 menus + right-side quick actions (4,919 lines; the menu-tooltips toggle lives here).
│   │   ├── settings-dialog.tsx  # the 17-tab settings dialog (8,216 lines — Collaboration, Accessibility and Media tabs included).
│   │   ├── output-panel.tsx, diagnostics-panel.tsx, tests-panel.tsx, ...  # the bottom dock.
│   │   ├── toolbox/  # 15 files — the Developer Toolbox tabs + studios.
│   │   ├── settings/  # extracted tab modules (focus-tab.tsx, collaboration-tab.tsx — the live-session-hosting panel).
│   │   ├── site/  # 6 files — the public website shell + landing demo + wordmark.
│   │   └── ui/  # 33 shadcn/Radix primitives (incl. the custom floating/resizable dialogs).
│   ├── lib/  # 199 pure modules + the content corpora.
│   │   ├── examples-data/  # 91 content modules — the 3,700-example library.
│   │   ├── __tests__/  # 134 test files + helpers/runner-compat.ts (the vitest↔bun shim) + fixtures/mock-langserver.mjs (the 2 layout-engine tests live in src/layout/__tests__; the full suite spans 137 files / 2,284 tests across src/).
│   │   └── *.ts  # the pure logic (see the lib references).
│   ├── layout/  # split-pane-engine.ts + code-overlay-engine.ts (+ 2 test files).
│   ├── hooks/  # 8 React hooks.
│   ├── data/  # templates-manifest.json (61 entries).
│   ├── fonts/  # self-hosted font files.
│   └── proxy.ts  # the API guard: opt-in bearer auth + 3-class rate limiting.
│
├── public/  # manifest + icons + sw.js + dict/ (7 dictionaries) + robots + sitemap.
├── python_scripts/  # the default sample workspace (see below).
├── e2e/  # 35 Playwright specs / 121 tests (content-named; file versioning stays in the changelog).
├── scripts/  # 11 build/dev/verify scripts (dev, build-highlight-worker, copy-standalone, dereference-standalone, desktop, lint-with-budget, check-examples, gen-favicons, test-sql-orm, verify-collab-relay, verify-refresh-and-menus).
└── bin/  # the vendored 7za binary (RAR/7z support).
```

## `python_scripts/` — the default sample workspace

The bundled sample project that ships with the repo (and the default scripts root until you open another project): `Data & Docs` (data files, documents, long files), `Getting Started`, `Languages` (MATLAB/R/web/language labs), `Media` (a media gallery + playback), `Python Projects`, `Structure & Edge Cases` (nested folders, archives, unsupported types — the binary fixtures are `SystemLibrary.dll` and friends; the `Installer.exe` sample was removed), plus `README.md` and `ProjectOverview.md`. It doubles as the fixture corpus for the folder-tree edge cases (nested paths, names with spaces, deep structures).

`Data & Docs/Long Files/` is the long-file rendering stress corpus — `LongModule.py`, `LongReport.md`, `MarathonNotebook.ipynb`, `BigSchema.sql`, `WideSensor.csv` and `LongReadme.md`, a 4 500-line Markdown document (deep heading nests, wide tables, fenced code in many languages, Mermaid diagrams, KaTeX math, task lists, collapsible details, footnotes and GitHub alerts). To verify the Markdown viewer against it: open the file (the first paint should be quick and the tab must never freeze), jump between sections from the outline, scroll to the very bottom and back to the top, switch Edit ↔ View, and run the in-file Find (`Ctrl+F`) over the whole document.

## Where things are NOT

There is no `middleware.ts` (Next 16 uses `src/proxy.ts`), no `READMEs/` folder (the reference set's single home is `docs/reference/`), no `prisma/` or database (the echo scripts in package.json confirm), and no `tests/` folder (unit tests live beside their modules in `src/lib/__tests__/` and `src/layout/__tests__/`; e2e lives in `e2e/`). The CI workflows live in `.github/workflows/` (`ci.yml` runs `bun run check` on every push and pull request; `release-desktop.yml` builds and publishes the desktop artifacts on `v*` tags). The unit suite runs green under BOTH runners — `bun run test:unit` (vitest, the check gate) and `bun test` — thanks to the runner-compat shim in `__tests__/helpers/`.
