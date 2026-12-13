# Templates & Starter Kits

```{admonition} TL;DR
:class: tip
The six starter kits — data-analysis, package-skeleton, ml-experiment, report-bundle, cli-tool and fastapi-app — and the two ways to use them: from the website gallery, where the kit's files open as unsaved in-memory drafts (nothing touches disk until you Save As), or inside the IDE through File ▸ Scaffold From Blueprint…, which writes the real folder tree and starter files. One catalog module feeds the website gallery, the ?template= deep-link and the scaffold dialog, so the three surfaces can never drift apart.
```

Praxam ships six ready-made mini-project skeletons — **blueprints** — that turn an empty workspace into a structured
project in one step. One catalog module (`src/lib/project-blueprints.ts`) feeds all three surfaces that expose them: the
website's `/templates` gallery, the IDE's `?template=` deep-link boot, and the Scaffold dialog — so the gallery, the IDE
and the docs can never drift apart.

## The six starter kits

| Kit                   | Id                 | What it contains                                                                                                                                                                                                                                                                             |
|-----------------------|--------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| Data analysis project | `data-analysis`    | `Data/`, `Notebooks/`, `Plots/`, `Scripts/` folders plus a starter loader (`Scripts/LoadData.py` loads every CSV/TSV in `Data/` and prints a rows × cols summary) and a `README.md` describing the layout.                                                                                   |
| Package skeleton      | `package-skeleton` | `Src/MyPackage/` + `Tests/` layout with an importable module (`Core.py` exposing a `Greet` function and the package `__init__.py`) and a pytest suite (`Tests/TestCore.py`).                                                                                                                 |
| ML experiment         | `ml-experiment`    | `Data/`, `Models/`, `Runs/` folders plus a seeded, reproducible experiment stub (`RunExperiment.py` — fixed random and NumPy seeds, a small synthetic feature/label set) to replace with your real pipeline.                                                                                 |
| Report bundle         | `report-bundle`    | `Figures/`, `Sections/`, `Data/` folders for a written report — exported plots, one Markdown file per section, and the tables behind the figures — plus a `README.md` map.                                                                                                                   |
| CLI tool              | `cli-tool`         | An argparse command-line app (`Main.py` with `greet` and `stats` subcommands), a pytest suite (`Tests/TestCli.py`) and a `README.md` telling you where to add subcommands.                                                                                                                   |
| FastAPI web app       | `fastapi-app`      | `App/`, `Routers/`, `Src/`, `Tests/` layout with a ready-to-run API: `Server.py` (the app factory — run `uvicorn Server:app --reload`), an items router with CRUD over an in-memory store, the store module, package `__init__.py` files, a TestClient-based pytest suite and a `README.md`. |

## Two ways to use them

**From the website gallery — the zero-commit path.** Every card on the website's templates page carries an **Open in the
IDE** button that links to `/ide/?template=<id>`. The IDE boots with the kit's files preloaded as **unsaved in-memory
drafts**: look around, edit freely, run them — nothing is written to your disk until you **Save As…** the files you want
to keep. The drafts open in catalog order with the last file active (the README, when present, so the tour of the kit
closes on its map), and the toast that greets you says exactly that.

**Inside the IDE — the real folder tree.** **File ▸ Scaffold From Blueprint…** (the same command sits on a folder's
right-click menu in the explorer, under Workspace) opens the scaffold dialog: pick a blueprint, name the project and
choose a parent folder, and the dialog creates the real folder tree and starter files on disk through the same
folder-create and file-create routes the Explorer uses. A success toast reports how many folders and starter files were
created.

```{tip} Drafts are the zero-commit way to try a kit
Open a kit from the website gallery and you get in-memory drafts — read them, edit them, run them, close them. Nothing lands on disk unless you Save As, so trying all six kits costs you nothing but a browser tab.
```

## The single-file templates (New From Template)

The six blueprints start a whole project; two more surfaces start a single file. The explorer's folder context menu
(**Create ▸ New From Template…**) lists the shipped script templates — served by `GET /api/templates` and fetched lazily
the first time the submenu opens — and picking one pre-fills the standard New-file dialog with the template's content
and a suggested PascalCase file name derived from its display name, so a new script lands in the house naming style
(PascalCase file, camelCase identifiers). The template-picker dialog (a Python folder's More-actions menu ▸ **New From
Template**) is the wider gallery: 61 file templates across 8 file kinds (Python, Markdown, ignore files, text, JSON,
YAML, TOML, CSV) from `src/data/templates-manifest.json`, generated from the same Insert-block libraries the editor uses
(`src/lib/code-templates.ts`) so the picker and the Insert menu can never drift apart — with a preview of the first
lines, live file-name validation (illegal characters, Windows reserved device names, hidden-file rules, uniqueness in
the target folder) and a Create that renders the template's naming tokens through your naming-style settings before the
file is written.

The 15 script templates the route serves:

| Template                 | What it creates                                              |
|--------------------------|--------------------------------------------------------------|
| Empty script             | A bare-minimum Python script with a main block.              |
| Plotting script          | A matplotlib plotting template with figure capture.          |
| Data analysis script     | A pandas DataFrame template with output capture.             |
| Unit test script         | A pytest-compatible test template.                           |
| Cell-based script        | `# %%` cell markers for cell-by-cell execution.              |
| Command-line tool        | An argparse CLI with typed flags, defaults and a main guard. |
| Dataclass record         | A frozen, slotted dataclass with computed helpers.           |
| Async script             | An asyncio `main()` with gathered concurrent jobs.           |
| SQLite script            | An in-memory SQLite table with parameterized CRUD.           |
| Logging script           | A logger configured for console output at five levels.       |
| Decorator script         | A reusable decorator built with `functools.wraps`.           |
| Generator script         | A lazy pipeline of chained generator stages.                 |
| Retry and error handling | A custom exception plus a bounded retry loop.                |
| Typed script             | A `TypedDict` record plus annotated helpers.                 |
| File I/O script          | A pathlib read/write round trip in the temp folder.          |

Every way a template becomes files — the three blueprint surfaces and the two single-file surfaces:

```mermaid
flowchart TD
    G["Website gallery card"] -->|"Open in the IDE"| DL["Deep-link boot with the kit id"]
    DL --> DR["Starter files open as in-memory drafts"]
    DR -->|"Save As"| D1["Kept files written to disk"]
    SD["Scaffold From Blueprint dialog"] -->|"per folder"| FO["POST /api/folder-create"]
    SD -->|"per starter file"| FI["POST /api/file-create"]
    SM["Create submenu, New From Template"] -->|"lazy, first open"| FT["GET /api/templates"]
    FT --> PD["New-file dialog pre-filled"]
    PK["Template picker dialog"] -->|"Create"| RT["renderTemplate with naming styles"]
    RT --> WC["POST /api/file-create or /api/import-py"]
    PD --> WC
```
