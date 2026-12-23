# API Routes

```{admonition} TL;DR
:class: tip
The orientation page over the 150-route API contract: the shared conventions (nodejs runtime on every disk-touching route, JSON bodies, base64url slugs resolved through the traversal guard, read-only SQLite by default), the five route groups, the route families added across 0.3.0 (venv locating, the collaboration public-IP and reachability probes, presence kinds, the update-check proxy) and the 0.4.0 additions below — all now carried in the full inventory too. Start here for the shape of the API surface, then read the full API Reference for the exact request/response contracts.
```

The complete contract inventory (150 routes) lives in {doc}`../reference/api-reference` — one section per domain. This
page is the orientation plus the newer routes.


The API layer's place in the architecture:

```mermaid
flowchart TD
    UI["The IDE page<br/>(src/app/ide)"] --> API["The API routes<br/>src/app/api/**/route.ts"]
    UI --> PROXY["The bearer + origin wall<br/>src/proxy.ts"]
    PROXY --> API
    API --> LIB["The lib layer<br/>src/lib/*.ts"]
    API --> FS["Your folders"]
    API --> TERM["Terminal sessions<br/>(in-memory, TTL)"]
    DESK["The desktop shell"] -->|"embedded localhost<br/>server"| API
```

## Conventions (short form)

- Every disk-touching route is `runtime = "nodejs"`, `dynamic = "force-dynamic"`.
- Bodies are JSON; success is `{ok: true, …}`, failure `{error}` with a meaningful status.
- `folder` / `file` params are **base64url slugs** of relative paths (`slugify`/`deslugify` in `src/lib/scripts.ts`);
  every path resolves through the scripts root with a traversal guard.
- `/api/sqlite-query` opens SQLite with `mode=ro` unless the UI-gated `write: true` is sent.

## Route groups

| Group                  | Routes | Covers                                                                                                 |
|------------------------|--------|--------------------------------------------------------------------------------------------------------|
| Files & folders        | 41     | file CRUD, folders, import/zip, projects & settings, per-project outputs                               |
| Execution & tests      | 23     | run, console, debug, profile, tests, terminal, tasks, the run journal                                  |
| Code intelligence      | 34     | lint, typecheck, format, AST, hierarchy, refactor, spell, search, the 12 LSP routes                    |
| Git & environments     | 29     | git suite, interpreters, pip, env-sync, backup, Dev Containers, the trust identity pair                |
| Data, media & platform | 27     | data files/sheets, SQL workbenches, export, preview, media, AI, collab, desktop config, stream tickets |

The counts mirror the routes each group's inventory line names in the {doc}`../reference/api-reference` (a few routes
are cross-listed where their topic lives, so the groups sum slightly above the 150 distinct route files).

## New in 0.4.0 (absorbed into the full inventory)

The v0.4.0 additions are documented in full inside {doc}`../reference/api-reference`; this table is the orientation:

| Route                                                    | What it does                                                                                                         |
|----------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------|
| `GET /api/hierarchy`                                     | The call/type hierarchy data behind the Refactor ▸ hierarchy views (a bounded AST walk, 15 s TTL cache).             |
| `GET /api/git-file-ages`                                 | The explorer's file-age lens (one `git log --name-only` walk; trust-gated).                                          |
| `GET /api/env-drift`                                     | The requirements-vs-interpreter divergence check (pip freeze cached 5 min).                                          |
| `GET /api/devcontainer`                                  | The "Open Dev Container" probe (the three spec locations + a minute-cached CLI check).                               |
| `GET /api/workspace-info` · `POST /api/project-identity` | The workspace-trust identity pair (root + `.praxam/project-id`).                                                     |
| `GET+POST+DELETE /api/project-outputs`                   | The per-project run-output store (`.praxam/outputs.json` + the FIFO archive).                                        |
| `GET /api/run-journal`                                   | The structured run-metadata reader over `.praxam/runs.jsonl`.                                                        |
| `POST /api/stream-ticket`                                | The single-use 60 s ticket that authenticates the two EventSource GETs under token mode.                             |
| `GET+POST /api/desktop-port`                             | The desktop app's port / update-channel / GPU / crash-report config picker.                                          |
| `/api/lsp/*` (+5)                                        | `symbols`, `semantic-tokens`, `code-actions`, `warm` and the `diagnostics/stream` SSE push — 12 LSP routes in total. |

## New in 0.3.0

### `POST /api/envs/locate`

Body `{path: string}` — validate a user-located venv. `path` may be a venv **directory** (its `bin/python` /
`bin/python3` / `Scripts/python.exe` is resolved) or a direct **binary** path. The candidate must pass the same Python
probe the run pipeline uses for manual overrides.

```json
// 200
{"env": {"path": "/home/you/work/.venv/bin/python", "label": "manual: .venv/bin/python",
         "source": "manual", "version": "3.12.1", "hasScientificStack": true}}
// 404
{"error": "No runnable Python found there. Pick the venv folder itself…"}
```

### `GET /api/collab/public-ip`

Resolves the machine's **public IP address server-side** for the collaboration invite builder (Settings →
Collaboration → *Use device public IP*). Queries a fixed list of well-known echo hosts, accepts strictly validated IP
literals only, and never puts user input into any URL. Returns `{ok, ip}` or `{ok: false, error}` — the caller composes
`http://<ip>:<port>` with the port the IDE is actually serving on.

### `GET /api/collab/reachability?base=<url>`

The **reachability probe** behind Settings → Collaboration's *Test* button (and the automatic probe after the public-IP
fill): checks whether the configured external origin actually answers by fetching its `/api/health` server-side, so the
host learns BEFORE sharing that guests cannot reach a public-IP invite (router NAT / firewall — the "link said no
access" class). Constraints: http/https schemes only, the fixed health path (any caller-supplied path or query is
stripped to the origin), redirects treated as unreachable, one 4-second GET, and the response body is never read.
Returns `{ok, reachable, status?}` or `{ok: true, reachable: false, error}` with a plain-language explanation.

### `POST /api/collab` (presence kinds)

The relay validates every presence payload server-side; the client-visible kinds are `cursor` (file/line/col + optional
selection), `selection`, `follow`, `pointer` (normalized [0,1] viewport coordinates) and `uiaction` (a short,
control-character-free label ≤ 120 chars — the "what are they doing" mirroring layer; rendered as TEXT by peers, never
applied to their UI).

### `GET /api/update-check?repo=<owner/name>`

Server-side GitHub releases proxy (the CSP pins `connect-src 'self'`, so the browser cannot call `api.github.com`
directly). Compares the latest tag against the running version and returns
`{ok, currentVersion, latestVersion, updateAvailable, releaseUrl, releaseName, publishedAt, releaseNotes, error}`.

## Extended in 0.3.0

- **`GET /api/envs`** — discovery now also scans conda env directories (`~/.conda/envs`, `~/miniconda3/envs`,
  `~/anaconda3/envs`, `/opt/conda/envs`), the well-known Linux system binaries, project-local `venv/`/`.venv/` (cwd +
  active project root), `~/venvs/*`, pipenv and poetry virtualenv families.
- **`GET /api/envs` under `sudo`** — elevated launches reset `HOME` to `/root`, so discovery additionally scans the
  **invoking user's home** (resolved from `SUDO_USER` via `/etc/passwd`, with `/home/<name>` and `PKEXEC_UID` fallbacks)
  and probes the `conda`/`uv` CLIs at their well-known install paths when the minimal desktop PATH misses them.
