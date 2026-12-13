# Getting Started

```{admonition} TL;DR
Five minutes from clone to your first run: clone, `bun install`, run the dev server on port 3333, open the IDE, pick a Python file and press Run. This page carries the exact commands, where your files live, and the first five things worth trying once you are in.
```

Five minutes from clone to your first run.

:::{tip} Not ready to clone yet?
Browse the hosted introduction first — the same landing page, guided tour, feature pages and download hub this repo
serves, published at [**hossambalaha.github.io/Praxam**](https://hossambalaha.github.io/Praxam/). Everything is there
except the IDE itself: every run, format and language-service feature is a localhost API call, so the hosted site points
you to the installers instead (see the {doc}`Download <guide/download>` page).
:::

## 1. Clone & install

```bash
git clone https://github.com/HossamBalaha/Praxam.git
cd Praxam
bun install
```

Praxam uses [Bun](https://bun.sh) 1.3+ as its package manager (`packageManager: bun@1.3.14`). Node 20+ also works for
the toolchain.

## 2. Drop your folders under `python_scripts/`

The default workspace root is `python_scripts/` (configurable per project — see below). The bundled tree already
demonstrates every file kind:

```text
python_scripts/
├── Data & Docs/         # CSV/TSV/XLSX/Parquet, JSON/NDJSON, YAML/TOML/INI,
│                        # .db SQLite databases, notebooks, long files…
├── Getting Started/     # hello-world style scripts
├── Languages/           # one runnable sample per language
├── Media/               # images, audio, video, PDFs
├── Python Projects/     # bigger multi-file Python demos
└── Structure & Edge Cases/ # nested folders, archives, unsupported types
```

Add your own folder (or any directory on disk via **File → Open project → Browse for folder…**) and the explorer
re-scans automatically.

## 3. Start the dev server

```bash
bun run dev
```

Open <http://localhost:3333>. Pick a script in the sidebar and press the **Run** button (or `Ctrl+Enter`). The default
port is **3333** — when it is already taken, the dev server automatically picks the next free one (3334, 3335, …); the
port the IDE is actually serving on shows in the status footer as a small `:3333` chip.

:::{tip} Python environments
Praxam auto-detects virtualenvs (project-local `venv/` and `.venv/`, `~/.venv`, `~/.virtualenvs`, `~/venvs`, pipenv,
poetry, conda, pyenv, uv and the system Pythons). Venvs in custom locations can be attached with **Settings → Python →
Locate…** — see {doc}`Python Environments <guide/python-environments>`.
:::

## 4. (Optional) Customize

- **Settings** (gear icon or `Ctrl+,`) — 17 tabs of options; the dialog reopens on the last tab you visited.
- **View menu** — toggle the bottom panel (`Ctrl+J`), the AI sidebar, the focus timer, split panes.
- **Themes** — light/dark, 24 code themes, output themes, full accessibility suite (text scaling, high contrast, reduce
  motion, and more).

## 5. (Optional) Run with Docker

```bash
docker compose up
```

The container serves the production build; mount your scripts folder as a volume to work on your own projects.

## Build for production

```bash
bun run build
bun run start
```

The build produces the standalone server under `.next/standalone` — the same artifact the desktop app ships.
`bun run start` runs it through its own port launcher (the production twin of the dev one): the default port is **3333**
with the same automatic +1 incrementing when it is busy, and an explicit `PORT=3333 bun run start` (or `-- --port 4321`)
pins it — the footer's port chip always shows the port actually in use.

## Desktop & installable app

- **Desktop (Electron):** `bun run desktop` in dev, or `bun run desktop:build` for distributables (Windows portable +
  NSIS setup, Linux AppImage/deb, macOS zip).
- **Browser install:** Help → **Install As App…** gives the PWA its own window and taskbar entry on Chromium-family
  browsers.

Details, including running under `sudo` on Linux, are in {doc}`Desktop App & Install <guide/desktop>` — and the
ready-made installers (per-OS artifacts, checksums and install steps) are on the {doc}`Download <guide/download>` page.

## Where to go next

- {doc}`Feature Overview <features-overview>` for the full inventory.
- {doc}`Running Code & Output <guide/running>` for the run pipeline, capture modes and exports.
- {doc}`SQLite Workbench & CRUD <guide/workbenches>` for databases.

## First-launch sequence

| Step | What you see                                 | Notes                                       |
|------|----------------------------------------------|---------------------------------------------|
| 1    | Splash while the workspace hydrates          | No skeleton flash                           |
| 2    | The 5-step tour (renders ABOVE any prompt)   | Skip anytime                                |
| 3    | Workspace-trust dialog (only after the tour) | Decides Run/Debug gating                    |
| 4    | The IDE shell                                | Explorer left, editor center, output bottom |

```mermaid
sequenceDiagram
  participant U as User
  participant P as Page
  participant T as Tour
  participant W as Trust dialog
  U->>P: Open the IDE
  P->>T: Boot done, show tour
  T->>W: tour-active=true (defer auto-open)
  T-->>U: 5 steps / skip
  T->>W: tour-active=false
  W-->>U: Trust dialog opens
  U-->>W: Trust / keep restricted
```
