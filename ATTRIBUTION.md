# Attribution

Praxam stands on a set of open-source components; this file credits each one and states where it lives in the tree. The
project's own code, documentation and assets are © 2026-2027 Hossam Magdy Balaha under [CC BY-NC 4.0](./LICENSE) with the
idea-protection terms of [IP_NOTICE.md](./IP_NOTICE.md); every component listed below keeps its original license and is
credited here by name, version family and role.

## Application stack (bundled with the shipped app)

Every row was read from the installed `package.json` metadata of each dependency (`<package>.license`), not from
third-party summaries.

| Component                                                                                                                                                                                                                               | Role in Praxam                                                                                       | License                   |
|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|------------------------------------------------------------------------------------------------------|---------------------------|
| [Next.js](https://nextjs.org) + [React](https://react.dev)                                                                                                                                                                              | The app framework (App Router, API routes, Turbopack build) and the UI runtime                       | MIT                       |
| [Radix UI](https://www.radix-ui.com) (`@radix-ui/react-*`)                                                                                                                                                                              | The accessible primitives behind dialogs, dropdowns, tabs, tooltips, menubars and the settings modal | MIT                       |
| [TanStack Table](https://tanstack.com/table)                                                                                                                                                                                            | The data grids (DuckDB workbench, data-file previews, test explorer)                                 | MIT                       |
| [Tailwind CSS](https://tailwindcss.com) + [tailwind-merge](https://github.com/dcastil/tailwind-merge) + [clsx](https://github.com/lukeed/clsx) + [tw-animate-css](https://github.com/Wombosvideo/tw-animate-css)                                                                 | Styling and class composition (the v4 engine inlines tw-animate-css at build time)                  | MIT                       |
| [lucide-react](https://lucide.dev)                                                                                                                                                                                                      | The icon set used across menus, buttons and panels                                                   | ISC                       |
| [class-variance-authority](https://cva.style)                                                                                                                                                                                           | The variant model behind the UI component library                                                    | Apache-2.0                |
| [cmdk](https://cmdk.paco.me)                                                                                                                                                                                                            | The command palette engine                                                                           | MIT                       |
| [framer-motion](https://motion.dev)                                                                                                                                                                                                     | Transitions and the guided tour motion                                                               | MIT                       |
| [react-markdown](https://github.com/remarkjs/react-markdown) + [remark-gfm](https://github.com/remarkjs/remark-gfm) + [remark-math](https://github.com/remarkjs/remark-math) + [rehype-katex](https://github.com/remarkjs/rehype-katex) | Markdown rendering in the viewer, docs panes and AI chat (GFM tables, math)                          | MIT                       |
| [KaTeX](https://katex.org)                                                                                                                                                                                                              | Math typesetting for the rendered Markdown viewer                                                    | MIT                       |
| [mermaid](https://mermaid.js.org) | Diagram rendering for Markdown files that carry mermaid fences | MIT |
| [react-syntax-highlighter](https://github.com/react-syntax-highlighter/react-syntax-highlighter) + the Prism grammars                                                                                                                   | The Source side of the file viewer                                                                   | MIT                       |
| [ansi-to-react](https://github.com/RyanCavanaugh/ansi-to-react)                                                                                                                                                                         | ANSI escape rendering in the console and output panel                                                | BSD-3-Clause              |
| [pdf-lib](https://pdf-lib.js.org)                                                                                                                                                                                                       | PDF export of runs and figures                                                                       | MIT                       |
| [tesseract.js](https://tesseract.projectnaptha.com) + `tesseract.js-core` 5.1.0 + `@tesseract.js-data/eng` (worker, WASM core and English model vendored under `public/tesseract/` — OCR runs fully offline) | Apache-2.0 |
| [node-unrar-js](https://github.com/ZitRos/node-unrar-js)                                                                                                                                                                                | The built-in WASM RAR reader of the archive viewer                                                   | MIT                       |
| [parse5](https://github.com/inikulin/parse5)                                                                                                                                                                                            | HTML parsing for the DOM-mirror collaboration engine                                                 | MIT                       |
| [js-sha256](https://github.com/emn178/js-sha256)                                                                                                                                                                                        | Checksums for the file-integrity surfaces                                                            | MIT                       |
| [next-themes](https://github.com/pacocoursey/next-themes)                                                                                                                                                                               | Light/dark theme switching                                                                           | MIT                       |
| [geist](https://vercel.com/font) + [JetBrains Mono](https://www.jetbrains.com/lp/mono/)                                                                                                                                                 | The UI typeface and the editor's mono font (`src/fonts/`)                                            | SIL Open Font License 1.1 |
| [electron-updater](https://www.electron.build/auto-update)                                                                                                                                                                              | The desktop build's update engine (GitHub Releases feed)                                             | MIT                       |
| [zod](https://zod.dev)                                                                                                                                                                                                                  | Schema validation on internal API boundaries                                                         | MIT                       |

## Development and release toolchain (devDependencies — never shipped)

| Tool                                                                                                         | Role                                                           | License    |
|--------------------------------------------------------------------------------------------------------------|----------------------------------------------------------------|------------|
| [Electron](https://www.electronjs.org) + [electron-builder](https://www.electron.build)                      | The desktop shell and the Windows/Linux/macOS packaging        | MIT        |
| [TypeScript](https://www.typescriptlang.org)                                                                 | The type system behind `tsc --noEmit`                          | Apache-2.0 |
| [ESLint](https://eslint.org) + [eslint-config-next](https://nextjs.org/docs/app/api-reference/config/eslint) | The lint gate (warning-budget ratchet)                         | MIT        |
| [Vitest](https://vitest.dev)                                                                                 | The unit-test runner (259 files / 4,043 tests)                 | MIT        |
| [Playwright](https://playwright.dev)                                                                         | The end-to-end browser suite (`e2e/`)                          | Apache-2.0 |
| [Bun](https://bun.sh)                                                                                        | The runtime, package manager and script runner (pinned 1.3.14) | MIT        |
| [Babel React Compiler](https://react.dev/learn/react-compiler)                                               | The opt-in compiler build (`build:compiler`)                   | MIT        |

## Vendored binaries

| Binary                      | Where     | Why                                                                                                                                | License                                                                                       |
|-----------------------------|-----------|------------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------|
| 7-Zip 16.02 console (`7za`) | `bin/7za` | `.7z` archive listing and extraction in the archive viewer (probed first, before any system 7-Zip; `src/app/api/archive/route.ts`) | LGPL-2.1 with unRAR restriction — © 1999-2016 Igor Pavlov, [7-zip.org](https://www.7-zip.org); license text and source pointer vendored beside the binary at `bin/7za-LICENSE.txt` |

## The docs toolchain (ReadTheDocs build)

| Component                                                                 | Role                              | License      |
|---------------------------------------------------------------------------|-----------------------------------|--------------|
| [Sphinx](https://www.sphinx-doc.org)                                      | The documentation engine          | BSD-2-Clause |
| [Furo](https://pradyunsg.me/furo)                                         | The docs theme                    | MIT          |
| [MyST-Parser](https://myst-parser.readthedocs.io)                         | Markdown-to-Sphinx source parsing | MIT          |
| [sphinxcontrib-mermaid](https://github.com/mgaitan/sphinxcontrib-mermaid) | Mermaid fence rendering           | BSD-2-Clause |
| [mermaid](https://mermaid.js.org) 11.17.2 — the pinned ESM build vendored once under `docs/_static/mermaid/` (entry module + relative chunk imports) | Client-side diagram rendering for the docs site, wired through sphinxcontrib-mermaid's `mermaid_use_local` so ReadTheDocs renders every diagram with no CDN and no network egress | MIT |

The exact pins live in `docs/requirements.txt`; the build configuration is `docs/conf.py` and the ReadTheDocs wiring is
`.readthedocs.yaml`.

## Tools Praxam integrates at runtime (never bundled — the user's machine installs them)

| Tool                                                             | Integration                                                                                                                                                                                          | License            |
|------------------------------------------------------------------|------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|--------------------|
| [Pyright](https://github.com/microsoft/pyright)                  | The Python LSP (diagnostics, hover, symbols, rename) — spawned from the workspace's own install (`bun add -d pyright`, `pip install pyright` or `APP_PYRIGHT_PATH`; see `src/lib/pyright-lsp.ts`) | MIT                |
| Other language servers (gopls, typescript-language-server, …)    | Per-language hover/definition support behind the same LSP dispatch; each install hint names its source (`src/lib/lsp-server-registry.ts`)                                                            | Their own licenses |
| [tessdata](https://github.com/tesseract-ocr/tessdata_best) language models (the 4.0.0 `best` line, served from the tesseract.js project's [tessdata.projectnaptha.com](https://tessdata.projectnaptha.com) mirror) | The optional OCR language packs of the offline engine — a size-capped, user-confirmed one-time download per language (nine allowlisted codes; once a pack lands, OCR runs fully offline; `src/app/api/ocr-lang/route.ts`) | Apache-2.0 |
| [DuckDB](https://duckdb.org)                                     | The SQL workbench runs against the DuckDB Python package, installed into the selected environment on demand                                                                                          | MIT                |
| Python, its scientific stack, and the 29+ runtimes               | Executed in place from the user's own interpreters (`python`, `matlab -batch`, `node`, `go run`, …)                                                                                                  | Their own licenses |
| System `7z`/`7za`/`7zr`, `tar`, `xz`, `bzip2`, `bsdtar`, `unrar` | Capability-probed fallbacks for archive formats the built-in readers cannot handle                                                                                                                   | Their own licenses |

## Assets and content

| Asset                                                                                                | Origin                                                                                  | License                                            |
|------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------|----------------------------------------------------|
| The "Prism Play" logo and the full favicon suite (`public/logo.svg`, `public/*.png`, `public/*.ico`) | Drawn for this project                                                                  | CC BY-NC 4.0 (project license)                     |
| The example workspace (`python_scripts/`)                                                            | Written for this project — runnable teaching scripts, data files and edge-case fixtures | CC BY-NC 4.0 (project license)                     |
| The spellcheck word lists (`public/dict/*.txt`, see `public/dict/README.md`) | Plain-text word-per-line lists bundled for the offline spellchecker (one per UI language) | Shipped as functional data; the lists predate this repository and their exact upstream is unverified — replace them with lists of known provenance if your redistribution requires verified licensing |

If you believe a credit is missing or wrong, open an issue — [SECURITY.md](./SECURITY.md) lists the supported channels.
