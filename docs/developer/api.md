# API Routes

```{admonition} TL;DR
:class: tip
The orientation page over the 132-route API contract: the shared conventions (nodejs runtime on every disk-touching route, JSON bodies, base64url slugs resolved through the traversal guard, read-only SQLite by default), the five route groups, and the newer routes the full inventory has not absorbed yet — venv locating, the collaboration public-IP and reachability probes, presence kinds, and the update-check proxy. Start here for the shape of the API surface, then read the full API Reference for the exact request/response contracts.
```

The complete contract inventory (132 routes) lives in {doc}`../reference/api-reference` — one section per domain. This page is the orientation plus the newer routes.

## Conventions (short form)

- Every disk-touching route is `runtime = "nodejs"`, `dynamic = "force-dynamic"`.
- Bodies are JSON; success is `{ok: true, …}`, failure `{error}` with a meaningful status.
- `folder` / `file` params are **base64url slugs** of relative paths (`slugify`/`deslugify` in `src/lib/scripts.ts`); every path resolves through the scripts root with a traversal guard.
- `/api/sqlite-query` opens SQLite with `mode=ro` unless the UI-gated `write: true` is sent.

## Route groups

| Group | Routes | Covers |
|-------|--------|--------|
| Files & folders | 46 | file CRUD, folders, import/zip, projects & settings |
| Execution & tests | 22 | run, console, debug, profile, tests, terminal, tasks |
| Code intelligence | 24 | lint, typecheck, format, AST, refactor, spell, symbols, search |
| Git & environments | 24 | git suite, interpreters, pip, env-sync, backup, history |
| Data, media & platform | 11+ | data files/sheets, SQL workbenches, export, preview, media, AI, collab |

## New in 0.3.0

### `POST /api/envs/locate`

Body `{path: string}` — validate a user-located venv. `path` may be a venv **directory** (its `bin/python` / `bin/python3` / `Scripts/python.exe` is resolved) or a direct **binary** path. The candidate must pass the same Python probe the run pipeline uses for manual overrides.

```json
// 200
{"env": {"path": "/home/you/work/.venv/bin/python", "label": "manual: .venv/bin/python",
         "source": "manual", "version": "3.12.1", "hasScientificStack": true}}
// 404
{"error": "No runnable Python found there. Pick the venv folder itself…"}
```

### `GET /api/collab/public-ip`

Resolves the machine's **public IP address server-side** for the collaboration invite builder (Settings → Collaboration → *Use device public IP*). Queries a fixed list of well-known echo hosts, accepts strictly validated IP literals only, and never puts user input into any URL. Returns `{ok, ip}` or `{ok: false, error}` — the caller composes `http://<ip>:<port>` with the port the IDE is actually serving on.

### `GET /api/collab/reachability?base=<url>`

The **reachability probe** behind Settings → Collaboration's *Test* button (and the automatic probe after the public-IP fill): checks whether the configured external origin actually answers by fetching its `/api/health` server-side, so the host learns BEFORE sharing that guests cannot reach a public-IP invite (router NAT / firewall — the "link said no access" class). Constraints: http/https schemes only, the fixed health path (any caller-supplied path or query is stripped to the origin), redirects treated as unreachable, one 4-second GET, and the response body is never read. Returns `{ok, reachable, status?}` or `{ok: true, reachable: false, error}` with a plain-language explanation.

### `POST /api/collab` (presence kinds)

The relay validates every presence payload server-side; the client-visible kinds are `cursor` (file/line/col + optional selection), `selection`, `follow`, `pointer` (normalized [0,1] viewport coordinates) and `uiaction` (a short, control-character-free label ≤ 120 chars — the "what are they doing" mirroring layer; rendered as TEXT by peers, never applied to their UI).

### `GET /api/update-check?repo=<owner/name>`

Server-side GitHub releases proxy (the CSP pins `connect-src 'self'`, so the browser cannot call `api.github.com` directly). Compares the latest tag against the running version and returns `{ok, currentVersion, latestVersion, updateAvailable, releaseUrl, releaseName, publishedAt, releaseNotes, error}`.

## Extended in 0.3.0

- **`GET /api/envs`** — discovery now also scans conda env directories (`~/.conda/envs`, `~/miniconda3/envs`, `~/anaconda3/envs`, `/opt/conda/envs`), the well-known Linux system binaries, project-local `venv/`/`.venv/` (cwd + active project root), `~/venvs/*`, pipenv and poetry virtualenv families.
- **`GET /api/envs` under `sudo`** — elevated launches reset `HOME` to `/root`, so discovery additionally scans the **invoking user's home** (resolved from `SUDO_USER` via `/etc/passwd`, with `/home/<name>` and `PKEXEC_UID` fallbacks) and probes the `conda`/`uv` CLIs at their well-known install paths when the minimal desktop PATH misses them.
