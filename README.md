<div align="center">

<img src="./public/android-chrome-512x512.png" alt="Praxam logo" width="128" height="128" />

# Praxam

> **Why the name?** *Praxam* takes the **Prax-** from *Praxis* (practice) and the **-am** ending from *Hossam* — a
> serious engineering platform with the meaning of "practice" front and center (Praxis itself was already in use, hence
> the rename).

### The browser & desktop polyglot IDE — Python first, plus JavaScript, TypeScript, MATLAB, R, Bash, Java, C, C++, Ruby, PHP, Go, Lua, Perl, Rust, Julia, Kotlin, Swift, PowerShell, Batch, Zig, Dart, Groovy, Scala, Elixir, Haskell, Erlang, Clojure, OCaml and F#.

[![Next.js](https://img.shields.io/badge/Next.js-16-black?logo=next.js)](https://nextjs.org/) [![React 19](https://img.shields.io/badge/React-19-61dafb?logo=react)](https://react.dev/) [![React Compiler](https://img.shields.io/badge/React_Compiler-opt_in-61dafb?logo=react)](https://react.dev/learn/react-compiler) [![TypeScript](https://img.shields.io/badge/TypeScript-5-3178c6?logo=typescript)](https://www.typescriptlang.org/) [![TypeScript typed core](https://img.shields.io/badge/TypeScript-typed%20core-3178c6?logo=typescript)](./tsconfig.json) [![Electron](https://img.shields.io/badge/Electron-45-9FEAF9?logo=electron&logoColor=white)](#%EF%B8%8F-desktop--installable-app) [![Languages](https://img.shields.io/badge/Languages-30-8b5cf6)](#-features) [![Bun](https://img.shields.io/badge/Bun-1.3-f9f1e5?logo=bun)](https://bun.sh/) [![Vitest](https://img.shields.io/badge/Vitest-3-6e9f18?logo=vitest)](https://vitest.dev/) [![Playwright](https://img.shields.io/badge/Playwright-E2E-2eab33?logo=playwright)](https://playwright.dev/) [![Tests](https://img.shields.io/badge/tests-2%2C318%2B-brightgreen)](#-testing) [![Pyright](https://img.shields.io/badge/LSP-Pyright_sidecar-3776ab?logo=python)](https://praxam.readthedocs.io/en/latest/reference/architecture-reference/) [![Ruff](https://img.shields.io/badge/lint-Ruff%20%2B%20mypy-261230)](#%EF%B8%8F-editor--diagnostics) [![ESLint](https://img.shields.io/badge/ESLint-10-4b32c3?logo=eslint)](./eslint.config.mjs) [![Prism + SyntaxHighlighter](https://img.shields.io/badge/Prism-SyntaxHighlighter-orange?logo=prism)](https://github.com/react-syntax-highlighter/react-syntax-highlighter) [![Web Worker highlighting](https://img.shields.io/badge/Highlighting-Web_Worker-8b5cf6)](./src/lib/highlight-worker.ts) [![Tailwind CSS](https://img.shields.io/badge/Tailwind_CSS-4-38bdf8?logo=tailwind-css)](https://tailwindcss.com/) [![Python](https://img.shields.io/badge/Python-3-3776ab?logo=python)](https://www.python.org/) [![Git](https://img.shields.io/badge/Git-integrated-f05032?logo=git)](#-collaboration--git) [![Service Worker](https://img.shields.io/badge/Service_Worker-runtime_cache-4671ea)](./public/sw.js) [![Offline write queue](https://img.shields.io/badge/Offline-write_queue-f59e0b)](./src/lib/offline-store.ts) [![Session restore](https://img.shields.io/badge/F5--proof-session_restore-22c55e)](#-performance--resilience) [![Dictionaries](https://img.shields.io/badge/Spellcheck-7_dictionaries-ef4444)](#%EF%B8%8F-editor--diagnostics) [![A11y](https://img.shields.io/badge/A11y-WCAG--minded-4b5563)](#-polish--accessibility) [![i18n](https://img.shields.io/badge/UI-EN%20%2B%20AR%20%F0%9F%94%97-14b8a6)](#-polish--accessibility) [![Docker](https://img.shields.io/badge/Docker-ready-2496ed?logo=docker)](./Dockerfile) [![Version](https://img.shields.io/badge/version-0.3.0-green.svg)](./CHANGELOG.md) [![Docs](https://img.shields.io/badge/docs-ReadTheDocs-8ca1af?logo=readthedocs)](https://praxam.readthedocs.io/en/latest/) [![License: CC BY-NC 4.0](https://img.shields.io/badge/License-CC_BY--NC_4.0-blue?logo=creative-commons)](./LICENSE) [![PRs Welcome](https://img.shields.io/badge/PRs-welcome-brightgreen?logo=github)](./CONTRIBUTING.md) [![Buy Me A Coffee](https://img.shields.io/badge/Buy_Me_A_Coffee-say_thanks-FFDD00?logo=buy-me-a-coffee&logoColor=black)](https://www.buymeacoffee.com/hossammbalaha) [![PWA](https://img.shields.io/badge/PWA-installable-purple?logo=pwa)](./public/manifest.json)

</div>

---

## 📖 Table of contents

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
([the architecture contract](https://praxam.readthedocs.io/en/latest/developer/architecture/), [SECURITY.md](docs/SECURITY.md));
every detailed reference lives in ONE home — [`docs/reference/`](https://praxam.readthedocs.io/en/latest/reference/)
(the former root `READMEs/` folder, consolidated; no duplicated mirrors):

| Document                                                                                                                                                                                                                                                                                                                                                                        | Scope                                                                                                                       |
|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------------------------------|
| [ARCHITECTURE](https://praxam.readthedocs.io/en/latest/developer/architecture/)                                                                                                                                                                                                                                                                                                 | The load-bearing rules — layer map, layout invariants, state management, quality gates, deployment topologies               |
| [GETTING-STARTED](https://praxam.readthedocs.io/en/latest/getting-started/) · [FEATURES-OVERVIEW](https://praxam.readthedocs.io/en/latest/features-overview/)                                                                                                                                                                                                                   | The five-minute quickstart, and every feature the app ships, grouped by workflow                                            |
| [USER GUIDE](https://praxam.readthedocs.io/en/latest/guide/desktop/) (desktop · running · workbenches · collaboration · …)                                                                                                                                                                                                                                                      | A focused page per workflow — 15 guides, from editing to updates                                                            |
| [MENUS-REFERENCE](https://praxam.readthedocs.io/en/latest/reference/menus-reference/)                                                                                                                                                                                                                                                                                           | Every menu, submenu and item — the 16 menus, the quick-actions strip, every context menu and the command palette, in tables |
| [SHORTCUTS](https://praxam.readthedocs.io/en/latest/shortcuts/)                                                                                                                                                                                                                                                                                                                 | Every keyboard shortcut and mouse gesture (52 rebindable + all fixed keys)                                                  |
| [Settings reference](https://praxam.readthedocs.io/en/latest/settings/)                                                                                                                                                                                                                                                                                                         | Every setting, default, option and effect — the one-page catalog (232 indexed settings, 17 tabs)                            |
| [FILE-TYPES-AND-LANGUAGES](https://praxam.readthedocs.io/en/latest/reference/file-types-and-languages/) · [API-REFERENCE](https://praxam.readthedocs.io/en/latest/reference/api-reference/)                                                                                                                                                                                     | Every supported extension/kind, and the API routes with methods, params, bodies and responses                               |
| [PROJECT-LAYOUT](https://praxam.readthedocs.io/en/latest/reference/project-layout/) · [COMPONENTS-REFERENCE](https://praxam.readthedocs.io/en/latest/reference/components-reference/) · [LIB-REFERENCE](https://praxam.readthedocs.io/en/latest/reference/lib-reference/) · [ARCHITECTURE-REFERENCE](https://praxam.readthedocs.io/en/latest/reference/architecture-reference/) | The directory tree, the component/module catalogs, and the deep architecture sub-contracts                                  |
| [CONTRIBUTING.md](./CONTRIBUTING.md) · [docs/SECURITY.md](docs/SECURITY.md) · [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)                                                                                                                                                                                                                                                        | Contribution, security and conduct policies                                                                                 |

---

## 🤔 What & why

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
  `noImplicitAny: false`), 2,310 unit tests across 139 files (green under both vitest and `bun test`), serial Playwright
  e2e, a lint warning-budget ratchet, a file-size ratchet, and a written architecture contract
  ([docs/developer/architecture.md](https://praxam.readthedocs.io/en/latest/developer/architecture/)).
- **Local-first but complete.** Offline app-shell + file caching, an offline write queue, F5-proof session restore (a
  reload brings back the tabs, unsaved buffers and panel layout automatically), installable as a PWA, optional Docker
  deployment.

## 🚀 Quick start (5 minutes)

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

Open **Settings** (`Ctrl+,`) — 17 tabs, 232 indexed settings, every default listed
in [docs/settings.md](https://praxam.readthedocs.io/en/latest/settings/). The first ones most people touch: the
interface theme (47 themes), the interpreter, the output theme, the naming style for generated files, and the top-right
quick actions (32 toggles).

### 5. (Optional) Run with Docker

```bash
docker compose up --build
# → http://localhost:3333/ide — port 3333, ./python_scripts bind-mounted,
#  a named volume for run artifacts, python3 + the scientific stack baked in.
```

## 📦 Build for production (no dev server)

```bash
bun run build # next build + copy-standalone (assets, public/, bin/, python_scripts/).
bun run start # scripts/start.mjs — NODE_ENV=production bun .next/standalone/server.js,
#               on the port launcher: default 3333, +1 while busy (PORT=… or --port pins it).
# → http://localhost:3333/ide
```

Optional: `PRAXAM_REACT_COMPILER=1 bun run build:compiler` for the opt-in React Compiler pass (needs >4 GB RAM on the
two 500 KB+ components). `scripts/copy-standalone.mjs` mirrors the runtime assets into `.next/standalone/`;
`node-unrar-js` is marked `serverExternalPackages` so its WASM loads from disk.

## 🖥️ Desktop & installable app

Praxam can be installed directly from pre-built desktop binaries or launched locally through multiple paths. For a
comprehensive, step-by-step guide on packaging Praxam into portable executables and system installers, refer to
the [Desktop App & Install guide](https://praxam.readthedocs.io/en/latest/guide/desktop/).

1. **Pre-built Desktop Releases (Recommended)** — Download single-file portable executables or native system installers
   from the **GitHub Releases** page (see [CHANGELOG.md](./CHANGELOG.md) for release notes):

- **Windows**: `Praxam Setup <version>.exe` (installer) or `Praxam <version>.exe` (portable)
- **macOS**: `Praxam-<version>.dmg` (installer) or `Praxam-<version>-mac.zip` (portable `.app`)
- **Linux**: `praxam_<version>_amd64.deb` (Debian/Ubuntu installer) or `Praxam-<version>.AppImage` (portable)
- The website's download hub page (`/download`) lists every artifact with its SHA-256 verification commands and the
  system requirements.

> **⚠️ "Unknown source" / "unidentified developer" warning on first launch?** The release binaries are built by GitHub
> Actions but are **not code-signed** (no purchased signing certificate), so Windows SmartScreen and macOS Gatekeeper show
> their standard caution prompt — this is expected for unsigned builds and does *not* mean the download is corrupted.
> (macOS builds are ad-hoc signed, so Apple-Silicon Macs get the normal "unidentified developer" prompt instead of a
> misleading "app is damaged" error.) Every release ships a `checksums-<platform>.txt` with the SHA-256 hashes of each
> artifact exactly as CI produced them — attached to both the portable and the setup workflow artifacts and to the release
> itself: verify with `Get-FileHash` (PowerShell), `shasum -a 256` (macOS) or `sha256sum` (Linux), then open past the
> prompt — Windows: *More info → Run anyway*; macOS: right-click the app → *Open*.
> See [SECURITY.md](docs/SECURITY.md#downloading-and-verifying-releases) for the full walkthrough.

> **⬆️ Upgrading — what happens to older versions?** Installing a newer build **replaces** the old one: the **Windows
> Setup** (assisted NSIS installer) detects an existing installation, tells you it will be replaced (your projects,
> settings and run history live under your user profile and are preserved), uninstalls the previous build automatically,
> and offers the modern options — choose the install directory, desktop + start-menu shortcuts and a run-after-install
> checkbox. The Windows **portable** `.exe` and the Linux **AppImage** are standalone files (just replace the old file);
> the macOS **DMG** drag-to-`/Applications` asks Finder to **Replace**; the Linux **`.deb`** upgrades the package in place
> with `sudo apt install ./Praxam-…-Setup.deb`.

2. **`bun run desktop:build`** — Builds the Next.js standalone server, dereferences Windows symlinks, and packages
   native portable and installable desktop builds via **Electron & `electron-builder`** into `dist-desktop/`.
3. **PWA** — Install as an application from any Chromium browser (manifest and service worker ship in `public/`); the
   offline shell and recently opened files continue to function without a network connection.
4. **`bun run desktop` & `bun run desktop:native`** — Local developer wrappers that boot the standalone server in a
   Chrome/Edge `--app` window or a lightweight OS webview (`webview-bun`).

## 🧭 First-time user guide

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

## ✨ Features

Every feature below maps to a real component or route. **Full detail, per category, lives
in [docs/features-overview.md](https://praxam.readthedocs.io/en/latest/features-overview/).**

### 🛠️ Analysis & workflow tools

**Semantic Snippet Search** (Tools → Snippets & Library → Snippets…, type `shape:` + a fragment) — find the snippet that
LOOKS like this: shape tokens (keywords, punctuation, nesting — identifiers/literals/comments collapsed) matched by
trigram similarity + a skeleton-containment bonus · **Git Graph View** (Git → Graph View…) — the repository as a visual
DAG: branch lanes, merge forks ringed, refs badged, the stash strip, click-through commit diffs; pan/zoom/focus ·
**Smart Paste** (automatic on paste into the Python editor; Tools → Code Analysis → Smart Paste…) — CSV → `pd.DataFrame`
literal, JSON → dict/list literal, URL → dated citation comment, insertion at the caret with undo intact · **Project
Health** (Tools → Environment → Project Health…) — test coverage, TODO density and dependency staleness scored locally
into one grade card with hotspots and outdated chips · **Voice Transcripts** (the voice channel's opt-in Transcribe
toggle) — on-device speech-to-text streaming a live transcript strip, every segment captured time-aligned on the Session
Replay timeline (a replayed session can be read, not just watched) · **Run Diff Timeline** (Tools → Code Analysis → Run
Diff Timeline…) — the last ten runs of the open file compared: timing-bar timeline, LCS stdout diff, timing verdict,
figures pair, stderr tails.

Plus: **the collaboration mirroring bug fixed at the root** — ops sealed with a SHA-256 stream envelope (`enc:v0:`)
where browsers hide WebCrypto (plain-HTTP rooms), with a `cryptocap` handshake so mixed localhost/HTTP rooms pick the
envelope every peer can open; non-Python guest edits and tab switches mirror too; the whole `/api/collab` subtree is
exempt from the optional access-token wall so public-link guests keep their diagnostics · **the download hub is
dynamic** — the version it serves is asked from the GitHub Releases API (revalidated hourly); a newer release updates
every artifact name, checksum row and verify command automatically · **the Tools menu reorganized into seven submenus**
(Code Quality / Export / Code Analysis / Snippets & Library / Workbenches / Environment / Appearance & Access) and **the
dependency graph redesigned** (pan/zoom, centered layered layout, import-cycle flagging, real relative-import
resolution, the node-click file-mapping bug fixed).

### 🧩 The ecosystem surfaces

**Regex Lab** (Tools → Regex Lab…) — live-highlight match groups against the current buffer or selection, per-group
chips, flag toggles and one-click copy of the equivalent Python `re` snippet · **Visual Dependency Graph** (Tools →
Dependency Graph…) — the interactive, node-based map of the project's imports (Python/JS/TS/CSS): draggable nodes,
hover-traced neighbors, click-to-open, an external-package strip · **Workspace Sessions** (Window → Workspace
Sessions…) — named snapshots of the open tabs, split pane, bottom panel and terminal count, restorable per activity ·
**In-IDE Data Profiler** (Data → Data Profiler…) — the full column-profile card deck: kinds, missing/unique counts,
five-number summaries, IQR outliers, 8-bucket distributions, top values (the open CSV profiles automatically; drops and
pastes work too) · **API Playground GraphQL + auto-mocks** — the .http workbench's REST/GraphQL toggle plus a Mock
button that fabricates a deterministic response locally (the body's shape echoed; nothing leaves the machine) ·
**Notebook ⇄ Script Refinery** (Tools → Notebook ⇄ Script Refinery…) — one click both ways, markdown cells into
docstrings, round-trips stable · **Snippet Marketplace & encrypted sync** — the Snippet Manager's Marketplace tab (12
curated community snippets, one-click install) + cross-device sync as AES-GCM-sealed packs (PBKDF2-derived key; the
exported file is ciphertext + salt + IV) · **Snippet-to-Extension Promoter** — any saved snippet becomes a mini plugin
with its own manifest and permission prompt (exactly one permission: `editor.insertText`) through the regular extensions
pipeline · **One-Click Static Publish** (File → Publish Static Gallery…) — the project becomes ONE self-contained,
syntax-highlighted, read-only gallery page (figures embedded as base64) rendering offline forever · **Session Replay
Studio** (Collaborate → Session Replay Studio…) — record the live session as an encrypted event log and replay it with
timeline scrubbing, per-participant tracks and 1x/2x/4x playback · **Collaborative Voice Channels** (Collaborate → Voice
channel) — built-in WebRTC audio with **spatial audio**: each voice is placed at its speaker's pointer and the volume
follows cursor proximity; the signaling rides the room's encrypted relay · **AI Code Reviewer setting** (Settings →
AI) — "Run an AI review before committing": Git → Commit… opens the review of the working diff first; OFF by default,
and a local provider (Ollama / LM Studio via the OpenAI-compatible base URL) keeps it fully private · **Automated
Environment Provisioning** (Settings → Python) — a missing runtime surfaces the guided provisioning card with the exact
per-platform install command + a re-check, instead of a dead-end error · plus the built-in **Focus Mode & Pomodoro**,
the **Git Blame Lens** and the **Keyboard Shortcut Visualizer** (searchable cheat sheet + practice mode) that complete
the seventeen. On the website, the landing page carries the **Community Plugin Spotlight** (one example plugin
deterministically highlighted per ISO week).

### 📚 Core browsing

Virtualized multi-project file tree (fuzzy filter, favorites, git badges, `#tags`, Recent section) · **explorer
search** — an extension query (`.csv` / `*.csv`) switches to strict extension-only matching, an X button + Esc clear the
filter, and a draggable **Advanced Search** popup stacks name-contains, an extension list, description/tags and
case-sensitivity on top of the query — and while a search auto-expands the tree so matches stay visible, folder headers
and subfolder chevrons still collapse and re-open on click (the pre-search layout returns when the search clears) · with
**no project open** the landing card lists the projects Praxam opened RECENTLY (falling back to the registered list only
before the first open; File → Open project lists the same recents — never the raw registered scan), a refresh or
relaunch RESTORES the open project (default and custom alike — the pointer records the explicit choice, and a
`?project=default` launch syncs it once per tab session), and **opening an example lands in an editable, unsaved draft
tab by default** (Run asks you to save first; Settings → Editor → "Examples open mode" can restore the classic
write-into-the-project behavior) · per-kind renderers for every file type (Markdown, JSON/YAML/TOML, HTML sandbox, CSV,
images, video, audio, PDF, notebooks, SQLite) · **every grammar-bearing source view (
CSS/JS/TS/JSON/YAML/TOML/SQL/R/shell/HTML/Ruby/PHP/Go/…, the Markdown Source view and the HTML Source + Split panes)
renders through the WORKER-backed pipeline too** — the same `WorkerOrPlainHighlightBlock` the Python editor's view uses,
with a metrically-identical `<pre>` skeleton (gutter chips included, so the ruler/zigzag overlays measure correctly at
skeleton time) while the tokens land: the main-thread `react-syntax-highlighter` element build for a large CSS/HTML file
cost **300–650 ms per mount**, and every view↔edit switch unmounted and remounted it — that was the whole "switching
between view and edit modes lags for CSS files" report; the worker path tokenizes off the main thread and its per-line
span commit is ~10× cheaper (~40 ms for a 1,000-line file), so the switch paints instantly and the colors land
milliseconds later through the SAME customStyle/gutter/theme merge (pixel-identical, gated by Settings → Editor → "Web
worker highlighting", with the old main-thread render as the instant fallback — and the LRU cache makes the round-trip
revisits free) · **the shared CodeViewSurface (the view-mode overlay host for every grammar kind) locates the
line-number gutter chip by its CLASS, so the spell zigzags and the column ruler land pixel-perfect on the glyphs in view
mode for CSS, TOML, YAML, JSON, SQL, R, shell and the HTML source panes** — the old `firstElementChild` + pure-number
probe matched the LINE-ROW span both render pipelines wrap around each line, never detected the chip, and painted every
wavy underline a full gutter width (~55 px) LEFT of its word; pinned by `zigzag-alignment.spec.ts` at **dx = 0.00 px**
against Range-API glyph rects · **the zigzags now match WORD-FOR-WORD between view and edit mode** — the edit overlay
matched misspelled words with `\b(word)\b` while the spell API tokenizes maximal letter runs, so marks adjacent to
digits (`px` in `1px`), underscores or `#` existed only in view mode; both modes now mark the identical set (pinned by
`edit-zigzag-parity.spec.ts`) · **the worker-backed view and the edit backdrop render at the SAME base color** — the
theme's plain text color now paints the worker `<pre>`, so unthemed runs (CSS values, plain prose) no longer flip color
between modes · archive viewer for ZIP/tar/gz/xz/bz2/ RAR (built-in WASM)/7z (vendored `bin/7za`) · open **any** folder
on the machine as the project · GitHub + ZIP import · per-project `.praxam/` overrides that travel with the folder ·
**`CITATION.cff` and any `*.cff` open as YAML-family text** (edit, spell-check, validate, re-indent, full right-click
menus) · **extensionless text files work like real files** — `LICENSE`, `AUTHORS`, `NOTICE`, `CONTRIBUTING`, `Makefile`,
`Dockerfile`, `Jenkinsfile`, `Caddyfile` and 30+ more known names open as editable text, and unknown extensionless files
are content-sniffed (text opens as text, binaries stay in the hex viewer) · a **dynamic per-folder Format menu**
(right-click any folder/subfolder → Format ▸ — Auto-Format/Auto-Indent every suitable file, hidden entirely when nothing
in scope is formattable) · rAF-coalesced scrolling, a 900px virtualization overscan band and per-frame row-measurement
batching with precomputed row stats for a jank-free tree. · **File ▸ Recent Projects**: the last 10 projects Praxam
deliberately opened (a menu selection, a create, an upload, an import or a deep link), recency-sorted with a Clear
item — and File ▸ Open Project lists the same recents (never the raw registered scan and never a server-side adoption;
**Open Folder…** browses anywhere).

### ▶️ Code execution

SSE-streamed runs (60 s default timeout, 2 MB cap, interactive stdin) · the Python prelude: live figures, DataFrame
tables, variables, coverage, test discovery · 29 more runtimes with install hints · Run All / Run Queue / Run Configs /
Scheduled Runs (intervals, daily windows, run caps, ready patterns, weekday sets, a recent-runs history popover, JSON
import/export and bulk pause/resume) / Multi-Python matrix / duration estimator · finish notifications + chime · **Run
All In Folder shows live progress** (a progress bar, the file currently executing, and a per-file log that fills in one
by one with wrapped paths — not just a spinner until the end), **re-opens the dismissed batch dialog** when triggered
again while the batch is still running, asks for confirmation through the same app-styled dialog as every other modal
(not the browser's default OK/Cancel box), and **streams each finished file's output straight into the panel when that
file is open in the editor**. While a batch runs in the background the **status bar carries a clickable `Run All 3/12`
chip** (Layers glyph, pulsing dot, live counter) that reopens the dialog at any time — and each file's output is cached
**the moment it finishes** (so opening any finished file mid-batch auto-loads its fresh result; the open file's panel is
also refreshed once more at batch completion — no switching away and back to see it).

### 🛠️ Editor & diagnostics

Line numbers, word wrap, indent guides, column ruler, rainbow brackets, sticky scroll, minimap, Code Lens, Vim mode,
multi-caret editing, snippets with tabstops · **unified diff (`.diff` / `.patch`) files open, edit and visualize like
every other language — and their VIEW mode is a git-style PATCH surface**: per-file section cards (path, `+N/−M/hunks`
stats, the muted meta lines), colored +/− rows with the OLD and NEW line-number gutters and a sign column, hunk-header
bands, and word-level intra-line highlights on paired lines (`lib/word-diff` — the same engine the Git panel uses), with
a persisted Patch ⇄ Source toggle (Source = the diff-grammar syntax coloring with spell zigzags; a file without `@@`
hunks falls back to Source automatically), and `python_scripts/Languages/Language Lab/PatchDemo.diff` + `DiffParser.py`
shipping as the workspace fixtures · **the visual Undo History timeline** (Edit ▸ Undo History…): every recorded edit
group listed newest-first around the live "Current" buffer, with per-state time, line/char counts and a preview —
**Restore jumps straight to ANY state, backward or forward**, timeline-preserving (Ctrl+Z / Ctrl+Shift+Z keep walking
after the jump) · **the Win+V-style clipboard history is a DRAGGABLE FLOATING PANEL** (Ctrl+Shift+V toggles it, Edit ▸
Clipboard History… opens it): every text copied in the app — user selections AND the ~40 programmatic copy buttons —
recorded, deduped and filterable; click an entry to paste it at the caret of the active editor. The panel is a non-modal
window in the ambient-mixer model: drag it anywhere by the header (position persisted), keep editing underneath, copy
more (entries appear live), ↑/↓/Enter/Delete drive the list, Esc closes — the editor and the history work TOGETHER ·
**Enter inside a line comment continues the comment at the same indentation** (`# Define the function to compute ⏎` →
`# descriptive summary statistics.` — in Python and all 29+ languages, preserving your `#comment`/`# comment` style; an
empty comment line exits the run) · worker-thread highlighting + progressive rendering for huge files · **flicker-free,
persistent-color typing in EVERY editor and EVERY language** — the Python editor, the Markdown studio AND the
multi-language file viewer (JS / TS / JSON / YAML / TOML / SQL / R / shell / HTML / Ruby / PHP / Go / Rust / Lua / …)
all render the same incremental keep-color backdrop: it tokenizes in the worker and keeps every unchanged line's colors
while you type, and the actively edited lines are tokenized SYNCHRONOUSLY on the main thread through the same grammar
registry the view mode uses — so the line you are typing on keeps its syntax colors on the very keystroke (every buffer
below the 40 KB plain ceiling tokenizes the whole buffer per keystroke — the keystroke frame and the worker's pause
refresh share ONE full-context tokenization, so the colors cannot flip between them; measured cost at the largest 39 KB
buffers: ~15-35 ms per edit, off the typing path's critical frame), undo/redo restores colors instantly too, and with
the worker unavailable the backdrop still runs fully colored on the sync tokenizer — the highlight worker also ships as
a pre-built static asset so it genuinely runs in the packaged app (the inlined Turbopack worker bootstrap never did),
and **the worker can never run STALE** (the failure mode behind the "CSS inside `<style>` is uncolored in view/edit
mode, colors appear while typing, then vanish again" report): the service worker's static-asset branch is cache-FIRST
and that strategy is only correct for content-hashed `/_next/static` URLs — applied to the stable-named
`/highlight-worker.js` it froze the first copy a browser ever fetched and replayed it on every later build, so an older
profile tokenized with the old grammar set while the app shell ran the new code. `/highlight-worker.js` is now served
NETWORK-FIRST (fresh while online, last-good copy replayed only offline) with a full purge of cached copies on
service-worker activation, and the highlight client itself deletes any cached worker entries from Cache Storage before
the FIRST construction — so even a browser still running the old service worker fetches the current worker from the
server (`html-style-css.spec.ts` pins the user-visible coloring contract in both modes), and the worker builds on the
SAME clean `prismjs/components/prism-core` base the main thread's `refractor/core` singleton uses (the full `prismjs`
entry pre-registers built-in markup/css grammars the worker's own modules then silently skipped — which is exactly how
the CSS inside an HTML `<style>` block used to flip colors on every typing pause) — and the highlight LRU cache is keyed
by a **full-content 64-bit digest** (`ContentHash64` in `lib/highlight-client.ts`, two independent FNV lanes over every
character): the old key (language + length + first/last 64 chars) was NOT content-unique, so any same-length edit in the
middle of a buffer (a replaced character — the most everyday edit there is) hit the PREVIOUS buffer's cache entry and
the worker's pause refresh handed back its token tree, which the backdrop painted VERBATIM — the just-edited line
visibly reverted / the undone "XXX" was back on screen until the next length-changing keystroke re-tokenized (the
second, deeper root cause of both the residual "edited line turns black, then the color comes back" flicker and the "XXX
appears again after Ctrl+Z" sighting; the digest makes distinct buffers map to distinct entries — collision odds for a
realistic editing session are ~K²/2⁶⁴, and the end-to-end no-stale-tree contract is pinned by
`highlight-cache-identity.test.ts`, which drives the REAL worker module in-process through a fake `Worker` and proves
the pre-fix key would have served buffer A's tokens to a different same-length buffer B); the source views' line-number
chips, paddings and theme merge assemble through ONE shared builder (`lib/SourceViewStyle.ts`) so the worker block and
its main-thread fallback stay pixel-identical · the worker's grammar registry is registered in STRICT DEPENDENCY ORDER
(markup → clike → css → the javascript family → yaml → markdown → graphql → the c family → markup-templating → php → the
standalone set) and the main thread's `react-syntax-highlighter` import is the DEEP `prism-light` entry — the root index
pulls the full ~270-grammar `refractor` set onto the shared singleton, and its extras (js-extras, …) mutated our
grammars until the main thread's trees silently diverged from the worker's; both sides now register the SAME grammar
set, and byte-identical worker/main token trees for all 45 language ids are pinned by a 49-test parity suite
(`highlight-worker-parity.test.ts`) — the pre-registry-fix worker actually CRASHED at import (markdown ran before its
markup/yaml dependencies, clike was never registered at all), which silently killed worker highlighting app-wide and
made every view↔edit switch re-tokenize on the main thread; the edit backdrop also MOUNT-SEEDS from the sync tokenizer
now, so entering edit mode paints the colored backdrop on the first frame without a second whole-file
`SyntaxHighlighter` pass · **undo you can trust in BOTH editors** — one shared, unit-tested, provably SEQUENCED history
engine (`lib/editor-undo.ts`) now backs the Python editor and the file viewer alike: every entry is numbered, every
content change records the previous buffer, typing bursts coalesce within a configurable window (one Ctrl+Z reverts a
word, not a letter — the **Grouping timeout** and the **Max history size** are Settings → Editor → Undo history entries
that apply live through the settings event, no reload), structural edits (Enter / paste / format / replace) always start
a fresh group AND close the coalescing window so the typing after an Enter is its own step, programmatic rewrites (AI
edit / completion / spell replace / format) are their own group that invalidates the redo timeline (Ctrl+Shift+Z can
never "restore" content from an abandoned timeline), snapshots record the PRE-edit caret (restored exactly where the
undone group started — captured by the textarea's `beforeinput`, never one keystroke ahead or at the next line's
beginning), caret placements are stale-guarded (your caret wins the moment you type), the history resets on every file
switch so Ctrl+Z can never pull another file's buffer back in, the browser's native undo is fully SEALED (keydown, the
context menu's execCommand fallback and the `beforeinput` historyUndo/historyRedo OS path all route to the engine — an
exhausted stack is a no-op, so hammering Ctrl+Z can never "restore" ancient content or poison the sequenced history),
and the page-level crash-recovery session restore is GATED to editors the user has not touched — the workspace
snapshot's stored unsaved buffer (a 4 s capture) used to materialize on a later render and stomp the LIVE buffer right
after a Ctrl+Z, resurrecting just-removed content and pushing ghost groups onto the history (the "XXX appears again"
report); it now only feeds an untouched editor, and the live session always wins — and every restore (undo/redo pops AND
programmatic rewrites) now writes the textarea's DOM value SYNCHRONOUSLY: the controlled-value commit used to land a
frame or more behind the restore, and a keystroke inside that window inserted into the OLD DOM text, whose onChange then
resurrected the just-undone content over the live buffer (the second half of the "XXX appears again" mechanism — the
editors' DOM was not refreshed even though the view was). Prefer the browser's default undo after all? **Edit ▸ "
Praxam-Managed Undo History"** turns the whole managed stack off (and back on) live — and Edit ▸ Undo / Redo now work
for the file viewer's editor too, not just Python — and the LAST native-undo leak is plugged: the Python editor's
dictionary-add undo branch returned without consuming the keystroke, so the browser's own Ctrl+Z ALSO ran on the
textarea and its native queue (which holds pre-reset states from before a file switch or an edit-mode entry) could still
"restore" ancient content over the live buffer (the file viewer's handler always consumed it; the Python one now does
too) — pinned end-to-end by `editor-undo-quality.spec.ts`'s no-native-undo test and unit-pinned by the literal
reproduction sequence (insert XXX, Ctrl+Z, three fresh edits in three different locations, Ctrl+Z again — the restored
buffer is the pre-last-edit state and XXX never resurfaces, same-length variants included) in `editor-undo.test.ts` ·
ruff lint (disk + live buffer), mypy type-checking with inlays, squiggly diagnostics, quick fixes, fix-all, organize
imports · spell check with 7 dictionaries and a project dictionary · F5-proof session persistence (saved always,
reopened on demand from the welcome card) · a dirty-switch guard that never ghost-prompts ("Unsaved changes in ''" is
gone, and Discard & switch truly discards — buffer, dirty dot and all) — and the same protection now guards LEAVING EDIT
MODE in EVERY language: the multi-language viewer's View button / toolbar Cancel / "Switch To View Mode" context-menu
row all ask through the IDE-styled "Unsaved Changes" dialog first (Keep editing / Switch to view mode), exactly like the
Python editor, and the guard is accurate because the viewer's autosave mirrors the saved text into the view buffer — an
autosaved-and-clean buffer never prompts, and the view after "autosave then switch" shows the saved file instead of the
pre-edit text · 37-language offline formatter engine (prettier/gofmt/rubocop preferred, built-in fallback) — per file
**and** per folder (right-click → Format ▸) · **One Light** as the fresh-default editor code theme.

- **Responsive toolbars** — on small screens the edit-mode cluster (Insert / Save / Cancel) collapses into a single
  "Editing" dropdown in both editors, so the tools never overlap; the bottom-panel Output/Tutor/Profile surfaces are
  auto-width (no horizontal scrollbar — long text wraps, wide grids scroll inside their own containers) and the Tutor's
  memory-model diagram scales to the panel.

### Debugging

Gutter breakpoints + pdb over SSE (locals, stack frames, watches) · time-travel debugger (record once, scrub
stdout/locals/line events backward) · Tutor view (the memory-model diagram with a plain-language narrator) — **both with
a 75–150% zoom ladder and a six-format export family (Markdown / CSV / JSON / styled standalone HTML / PNG image / real
PDF — all reachable from the expanded large-area view too) — and the tutor's DIAGRAM itself is exported: the HTML pins
the memory-model figure at the current step plus a collapsible per-step gallery, the PNG rasterizes it, the PDF embeds
it as a captioned image, the Markdown inlines it, and the page-level export-everything carries the final-state
figure** · line & memory profiling in a persistent **Profile tab** (accumulating run history, previous-run comparison
with faster/slower deltas, share bars, gutter heat, Excel-grade slowest-lines columns — auto-fit + drag-to-resize grips
with persisted manual widths — and the same HTML/PNG/PDF/MD/CSV/JSON export family, plus the expand-to-large-area
control like the Tutor tab; opened automatically by Run ▸ Line & Memory Profile) · pytest with watch mode, Hypothesis
property-based tests, pip-audit scans.

### 🔍 Navigation & discoverability

⌘K script search + full-text mode · ⌘T project symbols · ⌘R file symbols · ⌘P quick-open · F12 definition · ⇧F12 peek
references · ⌥F7 usages · ⇧F6 rename · Back/Forward history · jump list overlay · bookmarks · TODO scanner · command
palette · in-editor find/replace with regex.

### 📜 Run management

Tabbed output panel (Output / Figures / DataFrames / Vars / Coverage / Tests) with baseline-pin +
diff-against-previous · persistent figure gallery · run history with exact rerun context · cached output on re-select ·
background runs with their own sinks · Run Queue with per-run Stop · offline write queue for saves.

### 📤 Sharing & export

11 export formats (MD / ipynb / HTML / TXT / JSON / PDF-print / session report / LaTeX / reST / copy-as-MD /
GitHub-ready zip) — and every report format bundles **EVERY bottom-panel tab at once** (Notes, TODOs, Tasks, Variables,
Async, Replay, Tutor, Profile runs — default all on, per-section checkboxes in Settings ▸ Export) · snapshot links that
pack the workspace into the URL hash — published through the IDE-styled share sheet with a bitly-style SHORT link
(`/s/<code>`, server-stored), a where-it-runs line, a QR code built from the short link (scannable on any phone), and
the full self-contained link kept as the offline fallback · the Screenshot Studio (window/code/region… shots, DPI-aware,
PNG/JPEG/WebP) · compress-to-ZIP · snapshot / diff / compare tools.

### 🧱 Editor building blocks & examples

61-file templates manifest (8 file kinds) · Insert blocks · snippet library (palette + manager + packs) · **3,700
ready-to-run examples** across 27 language groups — Python 2,150, every other language exactly 50 — validated by a
contract test that compiles and executes every body · six project-scaffold blueprints.

### 🤖 AI integration

OpenAI-compatible chat (Ollama/LM Studio/vLLM/llama.cpp/Z.AI/OpenRouter presets, server-side keyring so keys never touch
localStorage) · ghost-text completion · inline ⌘I chat with diff-apply · Explain/Improve · AI test generation · **Agent
Mode** (multi-file edit plans with per-file approval and drift checks) · AI code review of git diffs · external Ask-AI
endpoints · full sampling controls.

### 🧘 Focus & ambience

Floating focus timer with presets + session stats · the **ambient mixer**: 121 locally-synthesized sounds in 8
categories, 38 one-click blends, 10 wave styles, master volume — a container-query grid that re-flows instead of
scrolling horizontally at the minimum width, a taller blends region — and **full manual control**: every volume slider
is always adjustable (moving one above zero enables the sound on the spot) and the active blend stays highlighted only
while the mix still matches it exactly, so any manual adjustment deselects it · both panels float non-modally, remember
their position and never trap focus.

### 🧰 Non-.py studio & workspace power tools

Markdown studio (split editor + GFM preview + outline) — GitHub-grade rendering whose README **badge rows** (shields.io
et al.) load eagerly over a preconnected host, shimmer while they stream and fall back to a text pill when offline, so a
badge never renders as a blank gap · notebook view with a persistent kernel · editable CSV grids with a safe formula
engine · pandas sheet save-back · DuckDB + SQLite workbenches (ER diagrams, ORM export, one-click `pip install` cards
for missing packages) · API client (`.http`) · JSON inspector with JSONPath and record-stream parsing (`.jsonl` /
`.ndjson` — both one-record-per-line AND pretty-printed multi-line records) · hex editor · log viewer · PDF toolbar ·
media studios (image/audio/video/PDF — 609 offline Developer Toolbox tools in all) · dependency manager + env sync ·
task runner · AST explorer · bytecode inspector · docstring studio · transform pipeline · chart preview (39 SVG chart
types) · scaffold dialog.

### 🌗 Polish & accessibility

47 interface themes · EN + AR (RTL) interface language · high contrast, large text, dyslexia-friendly, color-blind
palettes, reduce motion, screen reader mode, focus rings, sticky cursor, shortcut hints, wrap Tab navigation — applied
pre-paint with no flash · **every modal opens centered** (shadcn dialogs via CSS; floating tool windows like the
Developer Toolbox re-land in the true horizontal + vertical center on every open — size persisted, drag within the
session) · the bottom dock's vertical tab rail keeps a thin styled scrollbar whenever its tab column overflows ·
drag/float/resize dialogs with persisted geometry · legacy-browser gate.

### ⚡ Performance & resilience

Web-worker tokenization (96-entry LRU + fallback) · progressive 200-line chunk rendering · click-time prefetching ·
`praxam:*` event bus + ref-backed fast state · per-panel error boundaries (a crashing panel never takes the IDE down) ·
offline app shell + write queue · performance HUD (FPS, keystroke→paint, SSE throughput) · warning-budget and file-size
ratchets.

### 🧠 Language intelligence (Python)

Pyright sidecar (F12 / hovers / ⇧F12 / F2-rename / live diagnostics, crash-budgeted with a full fallback ladder) ·
ruff + mypy + docstring coverage · AST explorer · bytecode disasm · refactor palette (8 AST transforms) · rename with
symbol-aware previews · the persistent console with magics and a live variable explorer · completions with auto-import ·
signature help.

### 🤝 Collaboration & Git

Live collaboration as a **true remote-desktop-style remote display** — the owner's actually running application is
captured as a live stream of frames and rendered inside every guest's own draggable popup, and the guests' clicks and
keys are mapped back and injected into the owner's live DOM (the next frames carry the change to everyone). **The guest
never runs a local instance of the project** — their whole world is the thin `/join` page (invite links point there; the
invite QR opens it on a phone) and the popup it mounts. **Two capture engines**, switchable live from the session card:
**DOM frames** (the default — the app shell serialized to a self-contained SVG on every visual change: vector-sharp at
any zoom, works everywhere, zero traffic while idle) and **screen video** (a WebRTC screen capture of the app window
rasterized to pixel frames at a capped fps — the desktop build auto-picks its own window through its display-media
handler). **Interaction modes** (Settings → Collaboration + the Create dialog; switchable live by the host):
**Mirror** — one broadcast stream, every guest sees the exact same frames and the popups share one zoom level;
**Individual** — the same stream, but each guest's popup keeps fully independent viewport controls (zoom / pan / fit,
local-only) while actions still execute on the owner. **Multi-collaborator popups** — every guest gets their own
draggable, resizable, minimizable, maximizable window with per-room geometry; the host sees each acting guest as a
colored **ghost cursor** over their own screen, and every frame carries the owner's cursor position so popups paint it
live. **Input mapping & injection** — popup coordinates map through the viewport transform into the frame's space, the
host resolves the element under the point and injects a full event sequence (focus management, manual scrolling of the
nearest scrollable ancestor, the value-setter path for text); a read-only room refuses guest input at the relay (the
popup shows the view-only badge). **The session card** carries the roster, the room code, the door password
(rotation-aware, with copy buttons), the invite link + **QR**, the live mode + engine switches, the action feed ("opened
the File menu", "clicked", "pressed Enter") and the read-only story — and the door diagnostics (waiting-for-host / wrong
password / session full / unreachable) each get their honest card on the join page. **AES-GCM sealed** frames + input
ops (a per-room session secret from the hello frame; a v0 keystream fallback for plain-HTTP LAN origins), a door
**password** verified on every connect and action (with optional automatic rotation), and **Use device public IP**
hosting with a **Test** reachability probe that says up front whether guests can actually reach that address (NAT /
firewall / port-forwarding verdict + the tunnel recommendation); copying an invite whose origin is still loopback or a
private LAN address warns with the same tunnel/external-host guidance · the full git suite: status badges, stage +
commit, history + patches, branches, stashes, per-file diffs with gutter markers, blame gutter,
push/pull/merge/rebase/clone escape hatch, the editable diff view, AI review, and a merge editor.

### 🕸 Data & web workbenches

Data file gallery + text/binary previews · sheet previews (xlsx/parquet/feather) · editable grids with column-stat
bands · SQLite + DuckDB SQL · chart preview · transform pipeline (**auto-height** — the dialog grows with its content,
no dead space below a short table) · live HTML preview with a console pipe + device presets · the server fetch relay ·
run-figure serving · **the file viewer's HTML preview captures linked stylesheets** —
`<link href="styles.css" rel="stylesheet">` is resolved against the file's folder, fetched and inlined into the
sandboxed preview, with relative media/script URLs rewritten to the file API · **SQLite GUI CRUD** — the workbench's
Data view edits cells inline, adds/deletes rows and saves the diff as real SQL through the write-mode connection; the
DDL toggle and the `.db` viewer's Schema SQL tab surface every `CREATE` statement; per-table Browse buttons jump
straight into the data grid · **the visual Schema edit view** — create / rename / drop tables and add / rename / drop
columns with PK toggles, ENGINE-MATCHED type dropdowns and `table.column` foreign keys, compiled to real
`CREATE TABLE` / `ALTER TABLE` DDL through the same write-mode connection; the type lists are keyed to the DETECTED
engine and version (the schema API reports `sqlite3.sqlite_version`; STRICT types appear on 3.37+, a DuckDB catalog is
wired for the analytical engine, and a Custom… escape hatch accepts any affinity spelling), the workbench header and
schema editor carry a live "SQLite x.y.z" engine badge, and every save broadcasts the mutation so the schema tree,
diagram, Data grid and inline viewer tabs all refresh (mutations with `RETURNING` refresh every surface too, and the
workbench listens for external mutations of its file — all tabs refresh on a save from any surface) · **an Edit database
button on every `.db` header** — opens the workbench straight in WRITE mode on the visual schema editor (the databases
are editable in both worlds: the GUI editors and free SQL), with styled tooltips on the workbench's controls and
shape-matched skeletons while any schema loads · **one header per `.db` file** — the stacked duplicate name/subtitle
rows are merged into a single header (Database glyph, file name, the "N tables, M views, K relations, ~R rows" summary,
with Refresh schema + SQL Workbench beside the zoom) · **ORM model generation in six flavors** — SQLAlchemy, Django,
Prisma, **Eloquent (Laravel)**, TypeORM and GORM, generated client-side from any `.sql` DDL or live `.db` schema · **the
JSON inspector gained Collapse all / Expand all** alongside JSONPath queries, leaf editing and format/minify · **the
Data ▸ tools are context-aware** — Chart Preview, Transform Pipeline and Profile This File enable only when the file
they operate on is actually active (a text CSV / TSV table for the chart + pipeline, a table viewer for the stats band),
the navbar chart button follows the same gate, and a stale invocation exits silently instead of firing the irrelevant
"needs a CSV or TSV file open" warning while you are working on a spreadsheet or a database.

### 🧩 Extensions & platform

Permission-scoped, Worker-sandboxed mini-plugins under a top-level **Extensions** menu with six destinations ordered by
the plugin lifecycle (Manage Extensions — the built-ins; the Examples Gallery with 12 installable example plugins whose
card buttons flip **Install ↔ Uninstall** with the state; **Installed Plugins** — your own manifests on their own tab,
with the install box, uninstall and a live count badge; the 7-step Plugin Tutor; Verify Plugin — per-check manifest
validation without installing; Test Plugin I/O — a live sandbox console with a test document + selection override where
you run commands and watch notifications, status bar, logs and storage). Below a divider the menu lists your **installed
plugins live** — one item per contributed command, and clicking one RUNS it right there (Lorem Ipsum inserts its three
paragraphs at the caret; **the insert contract**: `editor.insertText` lands at the caret (a selection is replaced), with
the end-of-buffer landing only when no editor is open; **any text file counts as the editor** — txt, c, md, even an
unsaved draft — and insert-happy plugins ask `praxam.hasActiveEditor()` first, so Say hello greets without nagging; with
NOTHING open an insert lands in a fresh untitled draft seeded with the text — insert plugins no longer need a pre-opened
editor) and a manager UI — **installable plugins** (install from a picked `.json` file, pasted JSON or the template
prefill; manifests are validated before anything is stored or executed, then started in their sandboxed worker the
moment the install lands; uninstall purges; re-installing an id replaces it) · PWA install · Docker/compose/Caddy
deployment · optional bearer-token auth + 3-class rate limiting · security headers on every route · the standalone
build · **default port 3333** with automatic +1 incrementing until a port is free (the footer shows the port actually in
use) · **update checks** — the app polls the GitHub releases through a server-side proxy and reminds on startup /
daily / weekly with per-version skip (Settings → Advanced, Help ▸ Check for Updates…) · the **desktop app runs under
`sudo` on Ubuntu** without Chromium's no-sandbox abort (the switch is applied automatically for elevated launches; a
normal user remains the supported setup) and **asks "Are you sure you want to exit Praxam?"** before closing · the
splash crossfades into the app (the splash logo animates in, the main window shows before the splash fades out, and the
boot loader rises in without the zoom — one continuous motion, no logo-swap flash) · **run output is sanitized** — every
non-SGR escape sequence (OSC hyperlinks, CSI modes, stray control bytes) is stripped before rendering, so hostile or
colorized output can never corrupt the IDE's DOM, the run-output cache trims each cached run to 100 KB with a parsed
in-memory cache, and the shared render ceiling (`output-caps`) bounds every OTHER output surface — console entries (500
KB), batch-runner panes (100 KB) and notebook cell outputs (500 KB), each with a visible “… N earlier characters hidden”
marker — so huge outputs never stall the explorer anywhere (collapse/expand keeps responding, pinned under CPU
throttle) · the **settings dialog reopens on your last visited tab** · **menu tooltips can be switched off** (Settings →
Nav) for clean, tooltip-free menus · the **performance HUD is draggable** (viewport-clamped, position persisted).

### 🌐 Public website

- **Public website** — the landing page with the live read-only demo at `/`, the tour, download hub, templates gallery,
  extensions gallery, collaboration explainer, release notes feed (RSS), architecture & safety, privacy, accessibility
  and security pages, and the per-feature SEO pages.
- **GitHub Pages site** — the repository's Pages site is the SAME SITE the local server serves, automatically
  deployed: [`gh-pages.yml`](./.github/workflows/gh-pages.yml) runs [
  `build-site-export.mjs`](./scripts/build-site-export.mjs) — a static export of the real Next.js marketing pages with
  the repo name as the basePath — validates the bundle ([`check-gh-pages.mjs`](./scripts/check-gh-pages.mjs)) and
  publishes it on every push to `main` (enable once: Settings → Pages → Source: GitHub Actions). The IDE itself cannot
  run on static hosting (every run is a localhost API call), so `/ide/` on the Pages host is a static signpost pointing
  at the [released IDE](https://github.com/HossamBalaha/Praxam/releases) and the docs; the repository and the Pages site
  coexist, neither replacing the other.

---

## ⌨️ Keyboard shortcuts

**52 rebindable** shortcuts (Settings → Shortcuts: click a binding, press keys, conflict detection included) plus the
full fixed keymap per surface — Python editor edit mode, Vim mode, notebooks, terminal, FileViewer, find bars, the
Ctrl+Tab switcher, mouse+modifier gestures, media keys. **The complete
tables: [docs/shortcuts.md](https://praxam.readthedocs.io/en/latest/shortcuts/).** The essentials: `⌘↵` run · `⌘.`
stop · `⇧↵` run cell · `⌘⇧↵` run selection · `⌘K` search · `⌘⇧P` palette · `⌘T` symbols · `F12` definition · `⇧F12`
references · `⌘D` multi-caret · `⌘/` comment · `⌘⇧F` format · `⌘G` go-to-line · `Ctrl+Tab` tab switcher · `⌥1…9` tab
jumps · `⌘B/⌘J/⌘⇧L` sidebar/panel/AI-chat · `⌃⇧V` clipboard history (the Win+V palette).

## 🎨 Output themes

The run-output panel ships **8 themes** — **Daylight (default)**, Midnight, Dracula, Solarized Dark/Light, Monokai,
Matrix, GitHub Dark — each styling the panel, stdout, stderr, error, warning, info, and diff swatches. Pick per-panel
(the output panel's theme dropdown, persisted in `praxam.output-theme`) or as the default in Settings → Editor. Code
highlighting has its own 24-theme catalogue (`praxam.code-theme`, **One Light** by default) and the interface chrome 47
themes — the full catalogues are in [docs/settings.md](./docs/settings.md#theme-catalogues).

## ⚙️ Settings reference

**17 tabs, 232 indexed settings** — Editor (incl. **examples open mode** — open as an unsaved draft (the default) vs
save into the project folder; with no project open, examples always open as unsaved drafts), **History (the undo
engine's grouping timeout, stack size and managed mode + the clipboard capture rules: enable, max entries, minimum entry
size, duplicate policy, row preview length, tool-button copies, clear + the panel opener)**, Formatting (13 global + 3
Python + 37 language blocks), Python (20), Collaboration (incl. **max participants per session** — 2–16, default 8),
Focus (12 + the ambient mixer), AI, Nav (8 + 32 quick actions, incl. **reopen the last project on launch** — default on,
the app restores the last active project after refresh/reopen), Accessibility (11), Capture (10), Media (8), Backup (3
profiles), Cache (5), Advanced (15), Project, Shortcuts. Searchable from the dialog's search box; every row, default,
and option is cataloged in [docs/settings.md](https://praxam.readthedocs.io/en/latest/settings/). Project overrides
(`.praxam/settings.json`) travel with the folder.

## 🔌 API contracts

**132 routes** with exact methods, params, bodies, responses, status codes, caps and side effects — including the key
routes `POST /api/run` (the SSE execution contract with the Python prelude), `GET /api/file` (raw bytes for any file),
and `POST /api/archive` (list/extract/capabilities over zip/tar/gz/xz/bz2/rar/7z). The conventions (slug addressing,
root resolution, traversal guards, auth, rate classes) plus the complete
inventory: [docs/reference/api-reference.md](https://praxam.readthedocs.io/en/latest/reference/api-reference/).

## 🎨 Logo

The logo is `public/logo.svg` — the "Prism Play" mark (an emerald rounded square with the split play triangle) — plus
the generated favicon family: `favicon.ico`, 16/32/96 px PNGs, apple-touch 180, android-chrome 192/512, and an SVG mask
icon. Regenerate them from the source SVG with `python3 scripts/gen-favicons.py` (cairosvg + Pillow). The browser theme
color is `#059669`; mask-icon tint matches. The website's header and footer wordmark tile renders the mark itself
(inline SVG via `src/components/site/site-logo.tsx`, matching `logo.svg`'s exact geometry) instead of the earlier
generic "Px" text tile — the wordmark, the favicons and the desktop icon now read as one identity.

## 📁 Project layout

14 pages (the marketing site plus the IDE at `/ide`), 132 API route files, 164 app components (+ 15 toolbox / 3
settings / 6 site / 33 UI primitives), 199 pure lib modules (+91 example-content modules), 2 pure layout engines, 8
hooks, 2 workers, 35 e2e specs, 3 verify/reference scripts — and the layered rules that govern them. **The full tree
with counts:** [docs/reference/project-layout.md](https://praxam.readthedocs.io/en/latest/reference/project-layout/).
**The rules:** [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## 🔒 Security

A layered, localhost-first posture: the filesystem sandbox (base64url slugs + containment guards + reserved-name
vetting), argv-only spawning, per-run temp dirs with a 24 h sweep, opt-in bearer token, always-on 3-class rate limiting,
hardening headers on every route, a server keyring for AI keys, and eleven documented trust boundaries (including the
http-proxy SSRF surface). **The complete policy: [docs/SECURITY.md](docs/SECURITY.md)** — and the liability / privacy /
AI-content disclaimers live in [DISCLAIMER.md](./DISCLAIMER.md).**

## 🧪 Testing

```bash
bun run typecheck  # tsc --noEmit against strict TypeScript.
bun run lint    # ESLint behind the warning-budget ratchet (.lint-warning-budget = 0 — warning-free).
bun run test:unit # Vitest — 139 files, 2,310 tests (lib + layout engines).
bun test    # The SAME suite under Bun's own runner — runner-agnostic by design.
bun run test:e2e  # Playwright — 35 serial specs, zero retries.
bun run check:examples # Compiles + executes all 3,700 embedded examples.
bun run check   # The full pipeline, in CI order — lint, types and units all green.
```

The suite is deliberately runner-agnostic: `src/lib/__tests__/helpers/runner-compat.ts` shims the three vitest-only
primitives (`stubGlobal` / `unstubAllGlobals` / `advanceTimersByTimeAsync`) on the surface both runners share,
env-pinning suites restore their `process.env` overrides in `afterAll` (Bun runs every file in one process), and the
root `bunfig.toml` keeps `bun test` off the Playwright e2e specs — so `bun run test:unit` (vitest) and `bun test`
execute the same 139 files / 2,310 tests with identical results.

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

## 🤝 Contributing

Read [CONTRIBUTING.md](./CONTRIBUTING.md) first — the quick start, the layer rules, the coding standards (strict
TypeScript, the 2,000-line cap, the warning-budget ratchet, purity discipline), how to add a feature / API route /
prelude signal, and the PR checklist. Community standards: [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md).

## 📄 License & citation

**License:** [CC-BY-NC 4.0](./LICENSE) — Creative Commons Attribution-NonCommercial 4.0 International, © 2026 Hossam
Magdy Balaha. Commercial use requires separate permission.

**Intellectual property:** the code is open, the **ideas are not** — the concepts, architectures, interaction designs,
workflows and trade dress behind Praxam remain the author's exclusive intellectual property, and **no patent license is
granted** (all patent, utility-model and design rights are expressly reserved). Read [IP_NOTICE.md](./IP_NOTICE.md) —
the Intellectual Property & Ideas Protection Notice — for the full plain-language statement of what is open, what is
reserved, what you may do without asking, and what needs written permission (commercial use, competing products, and
training commercial models on this repository all need permission first).

**Citation:** the machine-readable metadata lives in [CITATION.cff](./CITATION.cff) — cite via your tooling's "Citation"
dialog or:

```bibtex
@software{Balaha_Praxam,
  author = {Balaha, Hossam Magdy},
  title = {Praxam — Browser and desktop polyglot IDE for Python and 29+ languages},
  year = {2026},
  url = {https://github.com/HossamBalaha/Praxam}
}
```

## 👤 Author

<div align="center">

### Hossam Magdy Balaha

AI researcher & senior full-stack / cross-platform engineer · Ph.D. candidate & Graduate Teaching Assistant
(Bioengineering, University of Louisville) · Assistant Lecturer (Mansoura University) · medical image analysis, deep
learning & explainable-AI researcher, engineer, and educator — h-index 30 with 2,965+ citations (Google Scholar, Nov
2026), Top 2% Scientists Globally (2025 & 2026), Top-1000 Scholar 2026, UofL Student Champion 2025–2026, ICPR 2024 Best
Student Paper, author of "The AI Starter Kit: From Data to Models with Python, Vol. 1" (KDP, 2025).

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
thanks: [☕ buy me a coffee](https://www.buymeacoffee.com/hossammbalaha) — entirely optional, never required. You can
also scan the coffee QR right from the app: **Help ▸ Support The Project ☕** opens the dialog with the QR
(`public/support/qr-code.png`), and the site footer carries it too — click the footer's small QR to open an enlarged,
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
