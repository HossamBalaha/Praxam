# Templates & Starter Kits

```{admonition} TL;DR
:class: tip
The six starter kits — data-analysis, package-skeleton, ml-experiment, report-bundle, cli-tool and fastapi-app — and the two ways to use them: from the website gallery, where the kit's files open as unsaved in-memory drafts (nothing touches disk until you Save As), or inside the IDE through File ▸ Scaffold From Blueprint…, which writes the real folder tree and starter files. One catalog module feeds the website gallery, the ?template= deep-link and the scaffold dialog, so the three surfaces can never drift apart.
```

Praxam ships six ready-made mini-project skeletons — **blueprints** — that turn an empty workspace into a structured project in one step. One catalog module (`src/lib/project-blueprints.ts`) feeds all three surfaces that expose them: the website's `/templates` gallery, the IDE's `?template=` deep-link boot, and the Scaffold dialog — so the gallery, the IDE and the docs can never drift apart.

## The six starter kits

| Kit | Id | What it contains |
|-----|----|------------------|
| Data analysis project | `data-analysis` | `Data/`, `Notebooks/`, `Plots/`, `Scripts/` folders plus a starter loader (`Scripts/LoadData.py` loads every CSV/TSV in `Data/` and prints a rows × cols summary) and a `README.md` describing the layout. |
| Package skeleton | `package-skeleton` | `Src/MyPackage/` + `Tests/` layout with an importable module (`Core.py` exposing a `Greet` function and the package `__init__.py`) and a pytest suite (`Tests/TestCore.py`). |
| ML experiment | `ml-experiment` | `Data/`, `Models/`, `Runs/` folders plus a seeded, reproducible experiment stub (`RunExperiment.py` — fixed random and NumPy seeds, a small synthetic feature/label set) to replace with your real pipeline. |
| Report bundle | `report-bundle` | `Figures/`, `Sections/`, `Data/` folders for a written report — exported plots, one Markdown file per section, and the tables behind the figures — plus a `README.md` map. |
| CLI tool | `cli-tool` | An argparse command-line app (`Main.py` with `greet` and `stats` subcommands), a pytest suite (`Tests/TestCli.py`) and a `README.md` telling you where to add subcommands. |
| FastAPI web app | `fastapi-app` | `App/`, `Routers/`, `Src/`, `Tests/` layout with a ready-to-run API: `Server.py` (the app factory — run `uvicorn Server:app --reload`), an items router with CRUD over an in-memory store, the store module, package `__init__.py` files, a TestClient-based pytest suite and a `README.md`. |

## Two ways to use them

**From the website gallery — the zero-commit path.** Every card on the website's templates page carries an **Open in the IDE** button that links to `/ide/?template=<id>`. The IDE boots with the kit's files preloaded as **unsaved in-memory drafts**: look around, edit freely, run them — nothing is written to your disk until you **Save As…** the files you want to keep. The drafts open in catalog order with the last file active (the README, when present, so the tour of the kit closes on its map), and the toast that greets you says exactly that.

**Inside the IDE — the real folder tree.** **File ▸ Scaffold From Blueprint…** (the same command sits on a folder's right-click menu in the explorer, under Workspace) opens the scaffold dialog: pick a blueprint, name the project and choose a parent folder, and the dialog creates the real folder tree and starter files on disk through the same folder-create and file-create routes the Explorer uses. A success toast reports how many folders and starter files were created.

```{tip} Drafts are the zero-commit way to try a kit
Open a kit from the website gallery and you get in-memory drafts — read them, edit them, run them, close them. Nothing lands on disk unless you Save As, so trying all six kits costs you nothing but a browser tab.
```
