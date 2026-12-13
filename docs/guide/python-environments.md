# Python Environments

```{admonition} TL;DR
:class: tip
How Praxam finds and pins the Python interpreter behind runs, tests, lint, type checking, the console, the tutor and the workbenches: the auto-detection ladder (the active $VIRTUAL_ENV, home venvs, conda CLI and directories, pyenv, uv, system PATH, project-local venv/.venv, the pipenv/poetry families), with every environment probed for version and scientific stack. It also covers locating a venv anywhere on disk through the same probe the run pipeline uses, per-folder virtualenv creation, and why sudo launches still see your environments.
```

Praxam needs a Python interpreter for runs, tests, lint, type checking, the console, the tutor and the workbenches.
Everything below is configured in **Settings → Python** (the dialog reopens on the last tab you visited).

## Auto-detection

On every `/api/envs` request the server probes, in order:

| #  | Source              | Where it looks                                                                                                 |
|----|---------------------|----------------------------------------------------------------------------------------------------------------|
| 1  | `$VIRTUAL_ENV`      | the active shell's venv                                                                                        |
| 2  | Home venvs          | `~/.venv`, `~/.virtualenvs/*`                                                                                  |
| 3  | Conda (CLI)         | `conda env list --json`                                                                                        |
| 3b | Conda (directories) | `~/.conda/envs/*`, `~/miniconda3/envs/*`, `~/anaconda3/envs/*`, `/opt/conda/envs/*`                            |
| 4  | pyenv               | `~/.pyenv/versions/*`                                                                                          |
| 5  | uv                  | `uv python list`                                                                                               |
| 6  | System              | `python3`/`python` on PATH, plus `/usr/local/bin/python3` and `/usr/bin/python3` on Linux                      |
| 7  | Project-local       | `venv/` and `.venv/` under the server's working directory **and** the active project root                      |
| 8  | Home families       | `~/venvs/*`, `~/.local/share/virtualenvs/*` (pipenv), `~/.cache/pypoetry/virtualenvs/*` (poetry), `~/.venvs/*` |

Every discovered environment is probed once (version + whether matplotlib/numpy/scipy import) and shown in the
interpreter dropdown with a scientific-stack badge.

```mermaid
flowchart TD
    REQ["/api/envs request"] --> LADDER["The detection ladder<br/>VIRTUAL_ENV → home venvs → conda → pyenv → uv → system PATH → project-local venv/.venv → home families"]
    LADDER --> EACH["Every discovered environment"]
    EACH --> PROBE{"The probe<br/>real Python? version? matplotlib/numpy/scipy import?"}
    PROBE -->|passes| DROPDOWN["The interpreter dropdown<br/>with a scientific-stack badge"]
    PROBE -->|fails| SKIP["Skipped — a shell binary can never be spawned"]
    DROPDOWN --> PIN{"Settings → Python"}
    PIN -->|pick one / locate a venv anywhere| USE["Pinned as the interpreter<br/>for runs, tests, lint, typecheck, console, tutor, workbenches"]
    PIN -->|invalid value| FALLBACK["Falls back to auto-detection<br/>(see Pinning & safety below)"]
```

:::{note} Why Ubuntu venvs were missed before (and under sudo)
Desktop launches inherit a minimal `PATH`, so `conda`/`uv` CLI probes failed silently, and project-local or `~/venvs`
environments were never scanned. The directory probes (3b, 6, 7, 8) cover all of those without the CLI.
:::

## Locate a venv anywhere

For venvs outside the well-known spots:

1. **Settings → Python → Python interpreter → Locate…**
2. Browse the filesystem (or paste a path) to the venv folder — the one containing `bin/python` (Linux/macOS) or
   `Scripts/python.exe` (Windows).
3. **Use this folder** — the server resolves the interpreter inside, runs the same probe the run pipeline uses, and only
   a real Python is accepted. On success the env is pinned as the interpreter and appears in the dropdown.

## Per-folder virtualenvs

**Create virtualenv for current folder** runs `<interpreter> -m venv .venv/<folder-name>/` and switches to it — one
isolated environment per project folder.

## Pinning & safety

- The interpreter setting accepts exactly two kinds of values: an entry from the discovered list, or a path that passes
  the Python probe. Anything else falls back to auto-detection (a shell binary can never be spawned).
- The run-input strip and the env pill in the status bar show the active interpreter; the Dependency Manager lists and
  installs packages into it.

## Elevated (`sudo`) launches see your venvs too

Running the desktop app with `sudo` resets `HOME` to `/root`, which used to hide every venv, virtualenvwrapper park and
conda install of the invoking user — the dropdown fell back to auto-detect only. Discovery now scans every home in play:
the process home, `$HOME`, and the invoking user's home resolved from `SUDO_USER` via `/etc/passwd` (with a
`/home/<name>` fallback, plus `PKEXEC_UID` mapping for polkit launches). The `conda` and `uv` CLIs are also probed at
their well-known install locations (`~/miniconda3/bin/conda`, `~/.local/bin/uv`, `/opt/conda/bin/conda`, …) when the
minimal desktop PATH misses them.

A located venv is double-checked before it is used: the locate API probes it server-side, and the picker re-runs the
same interpreter check the run pipeline uses — a wrong or broken venv is never selected silently.
