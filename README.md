<div align="center">

<img src="./public/android-chrome-512x512.png" alt="Praxam logo" width="128" height="128" />

# Praxam

> **Why the name?** *Praxam* takes the **Prax-** from *Praxis* (practice) and the **-am** ending from *Hossam* — a
> serious engineering platform with the meaning of "practice" front and center.

### The browser & desktop polyglot IDE — Python first, plus JavaScript, TypeScript, MATLAB, R, Bash, Java, C, C++, Ruby, PHP, Go, Lua, Perl, Rust, Julia, Kotlin, Swift, PowerShell, Batch, Zig, Dart, Groovy, Scala, Elixir, Haskell, Erlang, Clojure, OCaml and F#.

[![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js)](https://nextjs.org/) [![React 19](https://img.shields.io/badge/React-19-61dafb?logo=react)](https://react.dev/) [![React Compiler](https://img.shields.io/badge/React_Compiler-opt_in-61dafb?logo=react)](https://react.dev/learn/react-compiler) [![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript)](https://www.typescriptlang.org/) [![TypeScript typed core](https://img.shields.io/badge/TypeScript-typed%20core-3178c6?logo=typescript)](./tsconfig.json) [![Electron](https://img.shields.io/badge/Electron-45-9FEAF9?logo=electron&logoColor=white)](#%EF%B8%8F-desktop--installable-app) [![Languages](https://img.shields.io/badge/Languages-30-8b5cf6)](#-features) [![Bun](https://img.shields.io/badge/Bun-1.3-f9f1e5?logo=bun)](https://bun.sh/) [![Vitest](https://img.shields.io/badge/Vitest-3-6e9f18?logo=vitest)](https://vitest.dev/) [![Playwright](https://img.shields.io/badge/Playwright-E2E-2eab33?logo=playwright)](https://playwright.dev/) [![Tests](https://img.shields.io/badge/tests-4%2C048-brightgreen)](#-testing) [![Pyright](https://img.shields.io/badge/LSP-Pyright_sidecar-3776ab?logo=python)](https://praxam.readthedocs.io/en/latest/reference/architecture-reference/) [![Ruff](https://img.shields.io/badge/lint-Ruff%20%2B%20mypy-261230)](#%EF%B8%8F-editor--diagnostics) [![ESLint](https://img.shields.io/badge/ESLint-10-4b32c3?logo=eslint)](./eslint.config.mjs) [![Prism + SyntaxHighlighter](https://img.shields.io/badge/Prism-SyntaxHighlighter-orange?logo=prism)](https://github.com/react-syntax-highlighter/react-syntax-highlighter) [![Web Worker highlighting](https://img.shields.io/badge/Highlighting-Web_Worker-8b5cf6)](./src/lib/highlight-worker.ts) [![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-38bdf8?logo=tailwind-css)](https://tailwindcss.com/) [![Python](https://img.shields.io/badge/Python-3-3776ab?logo=python)](https://www.python.org/) [![Git](https://img.shields.io/badge/Git-integrated-f05032?logo=git)](#-collaboration--git) [![Service Worker](https://img.shields.io/badge/Service_Worker-runtime_cache-4671ea)](./public/sw.js) [![Offline write queue](https://img.shields.io/badge/Offline-write_queue-f59e0b)](./src/lib/offline-store.ts) [![Session restore](https://img.shields.io/badge/F5--proof-session_restore-22c55e)](#-performance--resilience) [![Dictionaries](https://img.shields.io/badge/Spellcheck-7_dictionaries-ef4444)](#%EF%B8%8F-editor--diagnostics) [![A11y](https://img.shields.io/badge/A11y-WCAG--minded-4b5563)](#-polish--accessibility) [![i18n](https://img.shields.io/badge/UI-EN%20%2B%20AR%20%F0%9F%94%97-14b8a6)](#-polish--accessibility) [![Docker](https://img.shields.io/badge/Docker-ready-2496ed?logo=docker)](./Dockerfile) [![Version](https://img.shields.io/badge/version-0.5.0-green.svg)](./CHANGELOG.md) [![Docs](https://img.shields.io/badge/docs-ReadTheDocs-8ca1af?logo=readthedocs)](https://praxam.readthedocs.io/en/latest/) [![License: CC BY-NC 4.0](https://img.shields.io/badge/License-CC_BY--NC_4.0-blue?logo=creative-commons)](./LICENSE) [![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen?logo=github)](./CONTRIBUTING.md) [![Buy Me A Coffee](https://img.shields.io/badge/Buy_Me_A_Coffee-say_thanks-FFDD00?logo=buy-me-a-coffee&logoColor=black)](https://www.buymeacoffee.com/hossammbalaha) [![PWA](https://img.shields.io/badge/PWA-installable-purple?logo=pwa)](./public/manifest.json)

</div>

---

## Table of contents

- [What & why](#-what--why) · [Quick start](#-quick-start-5-minutes) · [Build](#-build-for-production-no-dev-server) · [Desktop & installable app](#%EF%B8%8F-desktop--installable-app) · [First-time user guide](#-first-time-user-guide)
- [Features](#-features) — [Core browsing](#-core-browsing) · [Code execution](#%EF%B8%8F-code-execution) · [Editor & diagnostics](#%EF%B8%8F-editor--diagnostics) · [Debugging](#debugging) · [Navigation](#-navigation--discoverability) · [Run management](#-run-management) · [Sharing & export](#-sharing--export) · [Building blocks & examples](#-editor-building-blocks--examples) · [AI](#-ai-integration) · [Focus & ambience](#-focus--ambience) · [Non-.py power tools](#-non-py-studio--workspace-power-tools) · [Polish & accessibility](#-polish--accessibility) · [Performance](#-performance--resilience) · [Language intelligence](#-language-intelligence-python) · [Collaboration & Git](#-collaboration--git) · [Data & web workbenches](#-data--web-workbenches) · [Extensions & platform](#-extensions--platform) · [Public website](#-public-website)
- [Keyboard shortcuts](#%EF%B8%8F-keyboard-shortcuts) · [Output themes](#-output-themes) · [Settings reference](#%EF%B8%8F-settings-reference) · [API contracts](#-api-contracts) · [Logo](#-logo) · [Project layout](#-project-layout) · [Security](#-security) · [Testing](#-testing) · [Contributing](#-contributing) · [Changelog](./CHANGELOG.md) · [License & citation](#-license--citation) · [Author](#-author)

### The documentation set

The full user + developer documentation is published from [`docs/`](./docs/) as a ReadTheDocs site built with **Sphinx**
and the **Furo** theme ([`.readthedocs.yaml`](./.readthedocs.yaml) + [`docs/conf.py`](./docs/conf.py), plain-Markdown
pages parsed by MyST — build locally with `pip install -r docs/requirements.txt && sphinx-build docs docs/_build/html`):
getting started, feature tour, per-subsystem guides, settings, shortcuts, the developer guide and this whole reference
set, hosted once under `docs/reference/` (no duplicated mirrors).

The root holds `README.md` (orientation) and `CHANGELOG.md` (the release log); the architecture contract and the
security policy live in the docs
([the architecture contract](https://praxam.readthedocs.io/en/latest/developer/architecture/), [security.md](docs/security.md));
every detailed reference lives in ONE home — [`docs/reference/`](https://praxam.readthedocs.io/en/latest/reference/)
(the former root `READMEs/` folder, consolidated; no duplicated mirrors):

| Document                                                                                                                                                                                                                                                                                                                                                                        | Scope                                                                                                                                                 |
|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------|
| [ARCHITECTURE](https://praxam.readthedocs.io/en/latest/developer/architecture/)                                                                                                                                                                                                                                                                                                 | The load-bearing rules — layer map, layout invariants, state management, quality gates, deployment topologies                                         |
| [GETTING-STARTED](https://praxam.readthedocs.io/en/latest/getting-started/) · [FEATURES-OVERVIEW](https://praxam.readthedocs.io/en/latest/features-overview/)                                                                                                                                                                                                                   | The five-minute quickstart, and every feature the app ships, grouped by workflow                                                                      |
| [USER GUIDE](https://praxam.readthedocs.io/en/latest/guide/desktop/) (desktop · running · workbenches · collaboration · …)                                                                                                                                                                                                                                                      | A focused page per workflow — 15 guides, from editing to updates                                                                                      |
| [MENUS-REFERENCE](https://praxam.readthedocs.io/en/latest/reference/menus-reference/)                                                                                                                                                                                                                                                                                           | Every menu, submenu and item — the 16 menus, the quick-actions strip, every context menu and the command palette, in tables                           |
| [SHORTCUTS](https://praxam.readthedocs.io/en/latest/shortcuts/)                                                                                                                                                                                                                                                                                                                 | Every keyboard shortcut and mouse gesture (56 rebindable + all fixed keys)                                                                            |
| [Settings reference](https://praxam.readthedocs.io/en/latest/settings/)                                                                                                                                                                                                                                                                                                         | Every setting, default, option and effect — the one-page catalog (300 indexed settings, 17 tabs)                                                      |
| [FILE-TYPES-AND-LANGUAGES](https://praxam.readthedocs.io/en/latest/reference/file-types-and-languages/) · [API-REFERENCE](https://praxam.readthedocs.io/en/latest/reference/api-reference/)                                                                                                                                                                                     | Every supported extension/kind, and the API routes with methods, params, bodies and responses                                                         |
| [PROJECT-LAYOUT](https://praxam.readthedocs.io/en/latest/reference/project-layout/) · [COMPONENTS-REFERENCE](https://praxam.readthedocs.io/en/latest/reference/components-reference/) · [LIB-REFERENCE](https://praxam.readthedocs.io/en/latest/reference/lib-reference/) · [ARCHITECTURE-REFERENCE](https://praxam.readthedocs.io/en/latest/reference/architecture-reference/) | The directory tree, the component/module catalogs, and the deep architecture sub-contracts                                                            |
| [CONTRIBUTING.md](./CONTRIBUTING.md) · [SECURITY.md](./SECURITY.md) · [docs/security.md](docs/security.md) · [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)                                                                                                                                                                                                                         | Contribution, security and conduct policies                                                                                                           |
| [FEATURE-MATRIX.md](./FEATURE-MATRIX.md) · [KNOWN-ISSUES.md](./KNOWN-ISSUES.md)                                                                                                                                                                                                                                                                                                 | The code-first feature inventory (feature → implementation file) and the honest-limits list (deliberate decisions, platform constraints, workarounds) |

---

## What & why

Praxam is a **local-first IDE that lives in the browser**. The Next.js server sits next to your code; the browser tab is
the whole IDE. There is no database, no account, no cloud — the workspace is a plain folder on your disk
(`python_scripts/` by default, or *any* folder you open), and every run, lint, format, and rename is a localhost API
call.

### What makes it different

- **One binary, thirty languages.** Python gets the full pipeline (SSE-streamed runs, figure capture, variable
  inspection, coverage, pdb + time-travel debugging, Pyright intelligence); 29 more runtimes are detected and run
  through their system binaries — each with install hints when missing.
- **The deep Python pipeline is real, not simulated.** A per-run prelude captures matplotlib figures, DataFrame HTML
  tables, a variables snapshot, line coverage, and discovered tests — streamed live into a tabbed output panel while the
  script is still running.
- **A language server, properly managed.** Pyright runs as a crash-budgeted, debounce-contract sidecar for F12
  jump-to-definition, typed hovers, ⇧F12 peek references, project-wide rename with preview, and live squiggles — and
  every feature degrades gracefully to the built-in text heuristics when Pyright isn't installed.
  ([docs/reference/architecture-reference.md](https://praxam.readthedocs.io/en/latest/reference/architecture-reference/))
- **Engineered like infrastructure.** Strict-mode TypeScript (`strict: true` with the one deliberate relaxation,
  `noImplicitAny: false`), 4,057 unit tests across 261 files (vitest is the canonical gate; see `docs/CountDocsStats.py` for the live count), serial Playwright
  e2e, a lint warning-budget ratchet, a file-size ratchet, and a written architecture contract
  ([docs/developer/architecture.md](https://praxam.readthedocs.io/en/latest/developer/architecture/)).
- **Local-first but complete.** Offline app-shell + file caching, an offline write queue, F5-proof session restore (a
  reload brings back the tabs, unsaved buffers and panel layout automatically), installable as a PWA, optional Docker
  deployment.

## Quick start (5 minutes)

### 1. Clone & install

```bash
git clone https://github.com/HossamBalaha/Praxam.git
cd Praxam
bun install # Bun 1.3.14 is the canonical manager (bun.lock is the lockfile).
```

`npm install` works too, but Bun is what the scripts assume. Make sure `python3` is on your `PATH` (or pick a specific
interpreter in Settings → Python — conda, pyenv, uv and venv environments are discovered automatically).

### 2. Drop your folders under `python_scripts/`

Anything you put there becomes a workspace chapter with its own run history, notes, tags and environment:

```text
python_scripts/
├── Data & Docs/ # data files, documents, long files (fixtures for edge cases).
├── Getting Started/ # tutorials + the GettingStarted corpus.
├── Languages/ # MATLAB, R, web and language labs.
├── Media/ # a media gallery + playback fixtures.
├── Python Projects/ # real mini-projects.
├── Structure & Edge Cases/ # nested folders, archives, unsupported types.
├── ProjectOverview.md
└── README.md
```

…or **File → Open Project → Open Folder…** to point Praxam at *any* folder on your machine (the server folder browser
navigates the whole filesystem, with reserved-directory guardrails). Projects can also be created from a GitHub URL or
an uploaded ZIP.

#### Every language runs (Python first, the rest through their runtimes)

Python runs through the full prelude pipeline. Every other runnable kind routes through its detected system runtime —
node/tsx (JavaScript, TypeScript), MATLAB `–batch`/Octave, Rscript, bash, java, gcc/g++ (C, C++), ruby, php, `go run`,
lua, perl, rustc, julia, kotlin, swift, powershell, batch, zig, dart, groovy, scala, elixir, runghc (Haskell), erlang,
bb (Clojure), ocaml, fsharp — with a live runtime panel in Settings → Formatting and "install X" hints whenever a
runtime is missing.

### 3. Start the dev server

```bash
bun run dev
# → http://localhost:3333/ide — the default port; a busy port auto-increments (+1)
#  until a free one is found, and the footer shows the port actually in use.
```

### 4. (Optional) Customize

Open **Settings** (`Ctrl+,`) — 17 tabs, 300 indexed settings, every default listed
in [docs/settings.md](https://praxam.readthedocs.io/en/latest/settings/). The first ones most people touch: the
interface theme (50 themes), the interpreter, the output theme, the naming style for generated files, and the top-right
quick actions (32 toggles).

### 5. (Optional) Run with Docker

```bash
docker compose up --build
# → http://localhost:3333/ide — port 3333, ./python_scripts bind-mounted,
#  a named volume for run artifacts, python3 + the scientific stack baked in.
```

## Build for production (no dev server)

```bash
bun run build # next build + copy-standalone (assets, public/, bin/, python_scripts/).
bun run start # scripts/start.mjs — NODE_ENV=production bun .next/standalone/server.js,
#               on the port launcher: default 3333, +1 while busy (PORT=… or --port pins it).
# → http://localhost:3333/ide
```

Optional: `APP_REACT_COMPILER=1 bun run build:compiler` for the opt-in React Compiler pass (needs >4 GB RAM on the
two 500 KB+ components). `scripts/copy-standalone.mjs` mirrors the runtime assets into `.next/standalone/`;
`node-unrar-js` is marked `serverExternalPackages` so its WASM loads from disk.

## Desktop & installable app

Praxam can be installed directly from pre-built desktop binaries or launched locally through multiple paths. For a
full, step-by-step guide on packaging Praxam into portable executables and system installers, refer to
the [Desktop App & Install guide](https://praxam.readthedocs.io/en/latest/guide/desktop/).

1. **Pre-built Desktop Releases (Recommended)** — Download single-file portable executables or native system installers
   from the **GitHub Releases** page (see [CHANGELOG.md](./CHANGELOG.md) for release notes):

- **Windows**: `Praxam Setup <version>.exe` (installer) or `Praxam <version>.exe` (portable)
- **macOS**: `Praxam-<version>.dmg` (installer) or `Praxam-<version>-mac.zip` (portable `.app`)
- **Linux**: `praxam_<version>_amd64.deb` (Debian/Ubuntu installer) or `Praxam-<version>.AppImage` (portable)
- The website's download hub page (`/download`) lists every artifact with its SHA-256 verification commands and the
  system requirements.

> **⚠️ "Unknown source" / "unidentified developer" warning on first launch?** The release binaries are built by GitHub
> Actions but are **not code-signed** (no purchased signing certificate), so Windows SmartScreen and macOS Gatekeeper
> show
> their standard caution prompt — this is expected for unsigned builds and does *not* mean the download is corrupted.
> (macOS builds are ad-hoc signed, so Apple-Silicon Macs get the normal "unidentified developer" prompt instead of a
> misleading "app is damaged" error.) Every release ships a `checksums-<platform>.txt` with the SHA-256 hashes of each
> artifact exactly as CI produced them — attached to both the portable and the setup workflow artifacts and to the
> release
> itself: verify with `Get-FileHash` (PowerShell), `shasum -a 256` (macOS) or `sha256sum` (Linux), then open past the
> prompt — Windows: *More info → Run anyway*; macOS: right-click the app → *Open*.
> See [security.md](docs/security.md#downloading-and-verifying-releases) for the full walkthrough.

> **⬆️ Upgrading — what happens to older versions?** Installing a newer build **replaces** the old one: the **Windows
> Setup** (assisted NSIS installer) detects an existing installation, tells you it will be replaced (your projects,
> settings and run history live under your user profile and are preserved), uninstalls the previous build automatically,
> and offers the modern options — choose the install directory, desktop + start-menu shortcuts and a run-after-install
> checkbox. The Windows **portable** `.exe` and the Linux **AppImage** are standalone files (just replace the old file);
> the macOS **DMG** drag-to-`/Applications` asks Finder to **Replace**; the Linux **`.deb`** upgrades the package in
> place
> with `sudo apt install ./Praxam-…-Setup.deb`.

2. **`bun run desktop:build`** — Builds the Next.js standalone server, dereferences Windows symlinks, and packages
   native portable and installable desktop builds via **Electron & `electron-builder`** into `dist-desktop/`.
3. **PWA** — Install as an application from any Chromium browser (manifest and service worker ship in `public/`); the
   offline shell and recently opened files continue to function without a network connection.
4. **`bun run desktop` & `bun run desktop:native`** — Local developer wrappers that boot the standalone server in a
   Chrome/Edge `--app` window or a lightweight OS webview (`webview-bun`).

## First-time user guide

> **New to Praxam?** A 5-step interactive tutorial appears on first launch.

1. **Open a project** — a launch starts **clean**: the welcome screen with no files pre-opened, while the last-opened
   project RESTORES itself (Settings → Nav → "Reopen the last project on launch", on by default — a refresh or an app
   relaunch lands back IN your project instead of "No project open"; the editor still opens nothing by itself). On a
   fresh install (nothing ever opened) the Explorer shows a **No project open** landing state with **Open the default
   project** / **Browse for a project…** / **Upload ZIP as project** buttons, and the welcome card leads with an **Open
   a project** call to action. Pick a project (File → Open Project lists the projects Praxam DELIBERATELY opened — the
   same recents as File → Recent Projects; a project that merely became server-active (an API create, another tab) is
   adopted as the active project but never enters the list; the DEFAULT project has its permanent pinned entry and is
   not duplicated into the recents; **Open Folder…** browses anywhere), then **pick a script** from the sidebar file
   tree (click a folder to expand it). Your previous working set comes back ON ITS OWN: **a reload restores the last
   session automatically** (Settings → Nav → "Restore the last session on reload", default "Restore automatically" — the
   tabs, the active file, unsaved buffers, the split-pane and bottom-panel layout all return; switch it to "Ask on the
   welcome card" or "Never restore" for a clean launch instead). A `?folder=&file=` URL deep link opens its file
   directly, and `?project=default` starts with the tree pre-loaded — deep links and collab invites always win over the
   saved session.
2. **Read the code** — syntax-highlighted (in a Web Worker, so the tab never freezes), collapsible; files open with the
   **full code shown** (by default — long files used to open as a hard-clipped 8-row preview; Settings → Editor →
   "Collapse long files by default" opts back in), and very long files still expand progressively in 200-line chunks
   with a live *Rendering N of M lines…* loader.
3. **Run** with the green **Run** button or `Ctrl+Enter` — output streams live over SSE, and Figures / Tables / Vars /
   Coverage / Tests tabs fill as the prelude captures them.
4. **Press `Ctrl+K`** to search scripts, `Ctrl+Shift+P` for the command palette, `Ctrl+T` for project-wide symbols.
5. **Hover a symbol** for its Pyright type; **F12** jumps to a cross-file definition, **Shift+F12** peeks references,
   **Shift+F6** renames project-wide with a preview.

<details> <summary><b>💡 Tips for beginners</b></summary>

- **Don't see your script?** Click **Refresh** (⟳) in the menu bar, or `Ctrl+Shift+R`.
- **"Could not start Python"?** Install Python 3 on your PATH, or pick a specific interpreter in Settings → Python.
- **No figures?** Install `matplotlib`, and check the interpreter in Settings → Python.
- **Output cut off?** The default cap is 2 MB per stream (Settings → Python → Max output).
- **Script takes too long?** Set a run-duration warning threshold in Settings → Python.
- **Need text search inside a file?** `Ctrl+F` opens the find bar (read and edit mode); in edit mode the expand arrow
  reveals Replace.
- **Want auto-save?** Settings → Editor → Auto-save delay (e.g. 2000 ms).
- **Prefer `≠` over `!=`?** Font ligatures (JetBrains Mono's merged operator glyphs) are **off by default** (plain ASCII
  operators); turn them on in Settings → Editor → "Font ligatures". Saved settings changes (fonts, themes, ligatures,
  editor behavior) reach the **currently open file immediately** — no need to switch files or reload.

</details>

---

## Features

The full inventory — every tool, workbench, editor capability and platform trait, with where each menu item lives —
lives in the documentation: **[Feature Overview](https://praxam.readthedocs.io/en/latest/features-overview/)**.

At a glance:

- **Editing & languages** — Python-first editor (Pyright language intelligence with SSE-PUSH diagnostics — one stream
  per open file, 250 ms server-side watcher, poll fallback; Go/TS/JS/Rust through the generic sidecar), ruff/mypy
  diagnostics, completions with auto-import, managed undo history, vim mode with ex commands, 34 formattable languages,
  46 file kinds in purpose-built viewers, multi-caret + block inserts, split panes; plugin commands surface in the
  command palette (fuzzy); a heuristic code-smell detector, find-in-files history, and minimap diagnostic marks.
- **Running & debugging** — 30 language runtimes with live streaming output, figures/DataFrames/variables/coverage/tests
  tabs, gutter breakpoints + pdb over SSE, time-travel debugger, tutor view, line & memory profiling; bounded-parallel
  Run-all (four files at once, `APP_RUN_ALL_CONCURRENCY`) and a structured per-run journal (`.praxam/runs.jsonl`)
  behind `/api/run-journal` for future run-comparison views; configurable pre-run hooks; a visible Stopping state with
  retained partial output; deferred type-check diagnostics for slower machines.
- **Data & workbenches** — SQLite + DuckDB SQL workbenches (ER diagrams, visual schema editor, ORM generation in six
  flavors), CSV grid with formulas, DuckDB pipeline, 39 SVG chart types, JSON inspector, hex editor, data profiler;
  one-click CSV-to-SQLite import, an EXIF metadata stripper, and natural-language-to-SQL through your own AI provider.
- **AI** — bring-your-own OpenAI-compatible providers (Ollama / LM Studio / vLLM / llama.cpp / Z.AI / OpenRouter),
  ghost-text completion, inline chat, agent mode, AI code review, test generation, commit-message generation and a
  log analyzer.
- **Collaboration & Git** — live sessions with a remote-desktop-style remote display (DOM-frame or screen-video engines,
  mirror/individual modes), encrypted rooms with voice + spatial audio, session replay (sealed exports + one-click WebM
  rendering of the picture track); the full git suite (graph view, blame, stashes, merge editor, branch comparison,
  merged-branch cleanup, patch export/import).
- **The ecosystem** — 3,700 ready-to-run examples, 61 file templates, snippet marketplace with encrypted sync, smart
  paste, regex lab, dependency graph, project health, run diff timeline, focus timer + ambient mixer (121 sounds),
  615-tool Developer Toolbox; the notification center and a status-bar focus chip.
- **Platform** — desktop builds (Windows portable + NSIS with basic/advanced install modes, Linux AppImage + deb, macOS;
  delta updates, opt-in LOCAL-minidump crash reports behind an explicit consent switch — nothing ever uploaded),
  Docker/compose/Caddy deployment, session restore, 50 themes, EN/AR (RTL), full accessibility suite (including the diff
  viewer's announcement mode), PWA.

Per-category deep dives: [features-overview](https://praxam.readthedocs.io/en/latest/features-overview/) ·
[settings reference](https://praxam.readthedocs.io/en/latest/settings/) ·
[shortcuts](https://praxam.readthedocs.io/en/latest/shortcuts/) ·
[getting started](https://praxam.readthedocs.io/en/latest/getting-started/).
---

## Keyboard shortcuts

**55 rebindable** shortcuts (Settings → Shortcuts: click a binding, press keys, conflict detection included) plus the
full fixed keymap per surface — Python editor edit mode, Vim mode, notebooks, terminal, FileViewer, find bars, the
Ctrl+Tab switcher, mouse+modifier gestures, media keys. **The complete
tables: [docs/shortcuts.md](https://praxam.readthedocs.io/en/latest/shortcuts/).** The essentials: `⌘↵` run · `⌘.`
stop · `⇧↵` run cell · `⌘⇧↵` run selection · `⌘K` search · `⌘⇧P` palette · `⌘T` symbols · `F12` definition · `⇧F12`
references · `⌘D` multi-caret · `⌘/` comment · `⌘⇧F` format · `⌘G` go-to-line · `Ctrl+Tab` tab switcher · `⌥1…9` tab
jumps · `⌘B/⌘J/⌘⇧L` sidebar/panel/AI-chat · `⌃⇧V` clipboard history (the Win+V palette).

## Output themes

The run-output panel ships **8 themes** — **Daylight (default)**, Midnight, Dracula, Solarized Dark/Light, Monokai,
Matrix, GitHub Dark — each styling the panel, stdout, stderr, error, warning, info, and diff swatches. Pick per-panel
(the output panel's theme dropdown, persisted in `praxam.output-theme`) or as the default in Settings → Editor. Code
highlighting has its own 24-theme catalogue (`praxam.code-theme`, **One Light** by default) and the interface chrome 50
themes — the full catalogues are in [docs/settings.md](./docs/settings.md).

## Settings reference

**17 tabs, 300 indexed settings** — Editor (incl. **examples open mode** — open as an unsaved draft (the default) vs
save into the project folder; with no project open, examples always open as unsaved drafts), **History (the undo
engine's grouping timeout, stack size and managed mode + the clipboard capture rules: enable, max entries, minimum entry
size, duplicate policy, row preview length, tool-button copies, clear + the panel opener)**, Formatting (13 global + 3
Python + 37 language blocks), Python (20), Collaboration (incl. **max participants per session** — 2–16, default 8),
Focus (12 + the ambient mixer), AI, Nav (8 + 32 quick actions, incl. **reopen the last project on launch** — default on,
the app restores the last active project after refresh/reopen), Accessibility (11), Capture (10), Media (8), Backup (3
profiles), Cache (5), Advanced (15), Project, Shortcuts. Searchable from the dialog's search box; every row, default,
and option is cataloged in [docs/settings.md](https://praxam.readthedocs.io/en/latest/settings/). Project overrides
(`.praxam/settings.json`) travel with the folder.

## API contracts

**165 routes** with exact methods, params, bodies, responses, status codes, caps and side effects — including the key
routes `POST /api/run` (the SSE execution contract with the Python prelude), `GET /api/file` (raw bytes for any file),
and `POST /api/archive` (list/extract/capabilities over zip/tar/gz/xz/bz2/rar/7z). The conventions (slug addressing,
root resolution, traversal guards, auth, rate classes) plus the complete
inventory: [docs/reference/api-reference.md](https://praxam.readthedocs.io/en/latest/reference/api-reference/).

## Logo

The logo is `public/logo.svg` — the "Prism Play" mark (an emerald rounded square with the split play triangle) — plus
the generated favicon family: `favicon.ico`, 16/32/96 px PNGs, apple-touch 180, android-chrome 192/512, and an SVG mask
icon. Regenerate them from the source SVG with `python3 scripts/gen-favicons.py` (cairosvg + Pillow). The browser theme
color is `#059669`; mask-icon tint matches. The website's header and footer wordmark tile renders the mark itself
(inline SVG via `src/components/site/site-logo.tsx`, matching `logo.svg`'s exact geometry) instead of the earlier
generic "Px" text tile — the wordmark, the favicons and the desktop icon now read as one identity.

## Project layout

15 pages (the marketing site plus the IDE at `/ide`), 165 API route files, 188 app components (+ 21 toolbox / 3
settings / 6 site / 32 UI primitives), 285 pure lib modules (+91 example-content modules), 2 pure layout engines, 8
hooks, 3 workers, 39 e2e specs, 25 build/dev/verify scripts — and the layered rules that govern them:

| Measured              | Count                                |
|-----------------------|--------------------------------------|
| App pages             | 15 (marketing site + the IDE at `/ide`) |
| API route files       | 165 (`src/app/api/**/route.ts`)      |
| App components        | 188 top-level + 21 toolbox + 3 settings + 6 site + 32 UI primitives |
| Pure lib modules      | 285 (+91 example-content modules)    |
| Layout engines        | 2 pure (`src/layout/`)               |
| Hooks                 | 8 (`src/hooks/`)                     |
| Web Worker scripts    | 3 (highlight, extensions host, log analysis) |
| E2E specs             | 38 (Playwright, `e2e/`)              |
| Build/dev/verify scripts | 25 (`scripts/`)                    |

**The full tree
with counts:** [docs/reference/project-layout.md](https://praxam.readthedocs.io/en/latest/reference/project-layout/).
**The rules:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## Security

A layered, localhost-first posture: the filesystem sandbox (base64url slugs + containment guards + reserved-name
vetting), argv-only spawning, per-run temp dirs with a 24 h sweep, opt-in bearer token, always-on 3-class rate limiting,
hardening headers on every route, a server keyring for AI keys, and eleven documented trust boundaries (including the
http-proxy SSRF surface). **The complete policy: [docs/security.md](docs/security.md)** — and the liability / privacy /
AI-content disclaimers live in [DISCLAIMER.md](./DISCLAIMER.md).**

## Testing

```bash
bun run typecheck  # tsc --noEmit against strict TypeScript.
bun run lint    # ESLint behind the warning-budget ratchet (.lint-warning-budget = 0 — warning-free).
bun run test:unit # Vitest — 261 files, 4,057 tests (lib + layout engines).
bun test    # The same files under Bun's own runner — vitest is the canonical gate.
bun run test:e2e  # Playwright — 38 serial specs, zero retries.
bun run check:examples # Compiles + executes all 3,700 embedded examples.
bun run check   # The full pipeline, in CI order — lint, types and units all green.
```

The unit suite is written runner-compatibly: `src/lib/__tests__/helpers/runner-compat.ts` shims the three vitest-only
primitives (`stubGlobal` / `unstubAllGlobals` / `advanceTimersByTimeAsync`) on the surface both runners share,
env-pinning suites restore their `process.env` overrides in `afterAll` (Bun runs every file in one process), and the
root `bunfig.toml` keeps `bun test` off the Playwright e2e specs. **Vitest is the canonical gate** (`bun run check`);
`bun test` loads the same 260 files, with a small set of suites that still hit `bun:test` runtime gaps (path resolution,
fs and crypto-subtle timing) — the gate result is the vitest one.

The UI-behavior specs cover the app end-to-end: the Run All In Folder live-progress dialog (progress bar, per-file log,
reopening the dismissed dialog mid-batch) and the dynamic folder Format menu (hidden when nothing is formattable, batch
execution) plus markdown badge rendering and the folder-picker empty-state centering. The new `menu-disabled-tooltips`
spec pins the styled-tooltip bridge: a DISABLED Run item's tooltip appears on hover AND names the file types (`.py`), an
enabled item shows its tooltip too, and the menubar trigger shows its summary. The `editor-undo-quality` spec pins the
sequenced undo contract (one group per Ctrl+Z, pre-edit caret restore, cross-file isolation, the exhausted-stack no-op
plus the legitimate single-group redo round-trip), and the `remaining-issues` spec pins two hardening fixes: the gated
session-restore (the XXX-reappear scenario, including a 4 s+ capture-tick variant) and the color-persistence guarantees
(an HTML `<style>` block identical between keystroke and pause, a >24 KB CSS file typed mid-file, and a frame-accurate
sweep proving no rendered frame ever drops the colored population while typing). The `css-view-worker-cache-identity`
spec pins the view↔edit switch contract: the worker-backed CSS source view (colored tokens + gutter, syntax-aware
distinct colors), a ~30 KB CSS file switching view↔edit twice with NO main-thread long task above 300 ms (the pre-fix
main-thread render of that file measured 330–650 ms per mount), a same-length character replacement keeping its text AND
colors after the worker's typing pause (the stale-cache repaint — the pre-fix LRU key served the previous buffer's token
tree), and the literal insert-XXX / Ctrl+Z / three-edits / Ctrl+Z sequence verified down to the PAINTED backdrop pixels
(the transparent textarea means the visible text IS the backdrop — XXX never resurfaces there either, and the redo walks
the live timeline).

Run the same pipeline locally in CI order — `bun run typecheck` → `bun run lint` → `bun run test:unit`. The GitHub
Actions CI workflow (`.github/workflows/ci.yml`) runs exactly this `bun run check` pipeline on every push and pull
request; the desktop release workflow (`.github/workflows/release-desktop.yml`) builds and publishes the desktop
artifacts on `v*` tags. Flakiness is fixed, not retried — the Playwright config is serial, single-chromium, 120 s
timeouts, zero retries by design.

## Contributing

Read [CONTRIBUTING.md](./CONTRIBUTING.md) first — the quick start, the layer rules, the coding standards (strict
TypeScript, the 2,000-line cap, the warning-budget ratchet, purity discipline), how to add a feature / API route /
prelude signal, and the PR checklist. Community standards: [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).

## License & citation

**License:** [CC-BY-NC 4.0](./LICENSE) — Creative Commons Attribution-NonCommercial 4.0 International, © 2026-2027 Hossam
Magdy Balaha. Commercial use requires separate permission.

**Intellectual property:** [IP_NOTICE.md](./IP_NOTICE.md) states the boundaries in plain language — what the
license covers (the code and documentation), what it does not (the "Praxam" name, logo, favicon set and release
identity are the author's marks; no patent license is granted), and that commercial use needs written permission.
**Terms of use and the donation statement** live in [docs/terms.md](./docs/terms.md).

**Credits:** every open-source component Praxam builds on — the framework and UI stack, the vendored 7-Zip binary, the
fonts, the docs toolchain and the runtime tools the app integrates on your machine — is credited by name, role and
license in [ATTRIBUTION.md](./ATTRIBUTION.md).

**Citation:** the machine-readable metadata lives in [CITATION.cff](./CITATION.cff) — cite via your tooling's "Citation"
dialog or:

```bibtex
@software{Balaha_Praxam,
  author = {Balaha, Hossam Magdy},
  title = {Praxam — Browser and desktop polyglot IDE for Python and 29 more languages},
  year = {2026},
  url = {https://github.com/HossamBalaha/Praxam}
}
```

## Author

<div align="center">

### Hossam Magdy Balaha

AI researcher & senior full-stack / cross-platform engineer · Ph.D. candidate & Graduate Teaching Assistant
(Bioengineering, University of Louisville) · Assistant Lecturer (Mansoura University) · medical image analysis, deep
learning & explainable-AI researcher, engineer, and educator — h-index 30 with 3,000+ citations (Google Scholar, Dec
2026), Top 2% Scientists Globally (2025 & 2026), Top-1000 Scholar 2026, UofL Student Champion 2025–2026, ICPR 2024 Best
Student Paper, author of "The AI Starter Kit: From Data to Models with Python, Vol. 1" (KDP, 2025) and "Statistical
Inference for Artificial Intelligence Experiments, Vol. 1" (KDP, 2026).

**Degrees, appointments, publications, and citation metrics change over time — the up-to-date CV is always
at [hossambalaha.github.io](https://hossambalaha.github.io/).**

|                       |                                                                                                   |
|-----------------------|---------------------------------------------------------------------------------------------------|
| 🌐 **Website / CV**   | [hossambalaha.github.io](https://hossambalaha.github.io/)                                         |
| 📧 **Email**          | [h3ossam@gmail.com](mailto:h3ossam@gmail.com)                                                     |
| 🐙 **GitHub**         | [github.com/HossamBalaha](https://github.com/HossamBalaha)                                        |
| 🎓 **Google Scholar** | [scholar.google.com/…/S_EDE0QAAAAJ](https://scholar.google.com/citations?user=S_EDE0QAAAAJ&hl=en) |
| 🆔 **ORCiD**          | [orcid.org/0000-0002-0686-4411](https://orcid.org/0000-0002-0686-4411)                            |
| 💼 **LinkedIn**       | [linkedin.com/in/hossam-magdy-balaha](https://www.linkedin.com/in/hossam-magdy-balaha)            |

</div>

---

<div align="center">

**⭐ If Praxam helps you, please star the repo — it helps others find it.**

Praxam is free and stays free (CC BY-NC 4.0). If it saves you time and you want to say
thanks: [☕ buy me a coffee](https://www.buymeacoffee.com/hossammbalaha) — entirely optional, never required. The Help
menu's **Support The Project ☕** item navigates straight to that page in a new browser tab (no in-app chooser — the
destination blocks embedding, so a modal preview could only ever show its refusal screen), and the site footer carries
the coffee QR — click the footer's small QR to open an enlarged,
phone-scannable viewer (a modal matching the IDE's dialog styling). The footer's Project column also links the License
directly (the docs carry the full License & attribution section with the BibTeX citation entry), and the footer's
version line always matches the release (docs/conf.py and the app's APP_VERSION now derive from package.json).

<div align="center">
  <a href="https://www.buymeacoffee.com/hossammbalaha" title="Support the project — an optional coffee on Buy Me A Coffee">
    <img src="./public/support/qr-code.png" alt="The Praxam support QR — scan it with a phone camera to open the Buy Me A Coffee page" width="140" height="140"/>
  </a>
</div>

Made with ❤️ by [Hossam Magdy Balaha](https://hossambalaha.github.io/)

</div>
