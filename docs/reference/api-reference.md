# API Reference

```{admonition} TL;DR
:class: tip
The complete contract inventory of the 164 HTTP routes under `src/app/api/` — methods, params, bodies, responses, status codes, caps and side effects, all read from the route implementations — organized as one shared-conventions section plus five domain sections (files & folders, git & environments, execution & tests, code intelligence, data/media/platform). It is written for contributors working on the API layer and for anyone driving Praxam's local HTTP surface from their own tooling.
```

The complete inventory of the **164 API routes** under `src/app/api/` (133 top-level route folders), with methods, params,
bodies, responses, status codes, caps, and side effects — all read from the route implementations. The page opens with
the shared conventions and the route-group tables; the domain sections that follow hold each group's exhaustive
per-route contracts.

## Conventions (read this first)

- **Runtime.** Every route that touches disk or spawns processes exports `export const runtime = "nodejs"` and
  `export const dynamic = "force-dynamic"` — never statically evaluated, never edge. (Plain listing routes
  `/api/folders` and `/api/projects` declare neither.)
- **Bodies.** POST + JSON; an unparsable body is a 400 `{ "error": "Invalid JSON body." }` (multipart routes say so
  explicitly). Success is `{ ok: true, … }`; failure is `{ error: string }` or `{ ok: false, error }` with a meaningful
  status (400/404/409/410/413/415/422/501/502/503/504/500).
- **Slug addressing.** `folder` and `file` params are **base64url slugs** (`slugify`/`deslugify` in
  `src/lib/scripts.ts`) of relative paths — a file slug encodes its path *inside* the folder, so nested files ride the
  same machinery. Every per-file route resolves through `resolveScriptPath(folderSlug, fileSlug, {anyKind?})` (deslug →
  join under the scripts root → `path.relative` traversal guard → must be a real file; `.py`-only unless `anyKind`). The
  **data-file family** additionally accepts the legacy `name=<plain filename>` form (folder-root only) — always send
  `file=<slug>` when the listing provides one.
- **Root resolution.** `getScriptsRoot()` = the active project root (module state, persisted atomically to
  `<defaultRoot>/.praxam/active-project.json`) → the `SCRIPTS_ROOT` env var (Docker/standalone) → the default
  `python_scripts/` directory.
- **Auth (opt-in) + rate limiting.** `src/proxy.ts` matches `/api/:path*`: `APP_ACCESS_TOKEN` set → every route needs
  `Authorization: Bearer <token>` (401 `{error, tokenRequired: true}` + `WWW-Authenticate: Bearer`); `/api/health` is
  the only exempt path. Rate classes (in-memory sliding 60 s window, per client IP): **exec 60/min** (`/api/run*`,
  `/api/console*`, `/api/term*`, `/api/debug`, `/api/profile*`, `/api/test*`, `/api/stop`, `/api/watch*`), **ai 40/min**
  (`/api/ai-*`), **other 600/min** (everything else). Env overrides `APP_RATE_LIMIT_EXEC/_AI/_OTHER` (0 disables).
  Breach → 429 `{error, rateLimited: true}` + `Retry-After`.
- **Spawns.** Every child process is argv-array only (no shell strings), `stdio` pipes, SIGKILL on timeout; Windows
  `.cmd` shims retried via `%ComSpec%`. Fixed Python snippets run through `runPyOnce` (`src/lib/py-exec.ts`, default 30
  s, `PYTHONIOENCODING=utf-8`).
- **SSE.** Streaming routes return `Content-Type: text/event-stream; charset=utf-8`,
  `Cache-Control: no-cache, no-transform`, `Connection: keep-alive`, `X-Accel-Buffering: no`, and emit
  `data: {json}\n\n` frames.
- **Caches** live on `globalThis` (HMR-safe): folders 5 s TTL; `/api/code` 50 files (mtime+size keyed); lint 50 files;
  git diff 50; runtime statuses 60 s; interpreter process-lifetime.

### The route surface, counted from the code

| Exported handlers         | Routes  |
|---------------------------|---------|
| `POST` only               | 94      |
| `GET` only                | 48      |
| `GET` + `POST`            | 16      |
| `GET` + `POST` + `DELETE` | 5       |
| `GET` + `PATCH`           | 1       |
| **Total**                 | **164** |

Every number in this block is counted from the shipped code — `src/app/api/**/route.ts` — never from this page's own
lists: **164 route files across 133 top-level route folders** (the top-level segments that hold a route file directly), plus two non-route helpers
(`local-history/list/route-helpers.ts`, `lsp/lsp-dispatch.ts`).

```mermaid
pie showData
    title The 164 API routes by exported method
    "POST only" : 94
    "GET only" : 48
    "GET + POST" : 16
    "GET + POST + DELETE" : 5
    "GET + PATCH" : 1
```

The same distribution as a measured bar chart:

```{image} /_static/api-methods.png
:alt: A horizontal bar chart of the 164 API route files by exported method set — POST only 94, GET only 48, GET + POST 16, GET + POST + DELETE 5, GET + PATCH 1.
:width: 100%
:align: center
```

### Key routes at a glance

| Route          | Method     | One-line contract                                                                                                                                                                                                                            | Full                               |
|----------------|------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|------------------------------------|
| `/api/run`     | POST (SSE) | Run a script with the Python prelude (figures, DataFrames, variables, coverage, tests) or any of the 30 non-Python runtimes; `start`/`stdout`/`stderr`/`figure`/`dataframe`/`end` events; 60 s default timeout (≤600), 2 MB/stream (≤16 MB). | [→](#post-api-run-sse)             |
| `/api/file`    | GET        | Raw bytes of any file in the project (per-ext MIME, inline disposition, media cache headers).                                                                                                                                                | [→](#get-api-file)                 |
| `/api/archive` | POST       | `action: list \| extract \| capabilities` over zip/tar/gz/xz/bz2/rar/7z archives; ≤512 MB inline; 500-entry listings; capability-gated.                                                                                                      | [→](#apiarchive)                   |
| `/api/health`  | GET        | `{ok, scriptsRootReadable, uptimeSec}` — token-exempt.                                                                                                                                                                                       | [→](#get-api-health-get-api-stats) |
| `/api/folders` | GET        | The whole project tree (folders, files, dirs, tags, dataFiles).                                                                                                                                                                              | [→](#get-api-folders)              |
| `/api/lsp/*`   | POST/GET   | The Pyright sidecar surface (document/hover/definition/references/rename/diagnostics/status).                                                                                                                                                | {doc}`architecture-reference`      |

### Complete route inventory by group

Counts as implemented (166 `route.ts` files in `src` — 164 API route files under `src/app/api` across 133 top-level
route folders, plus the two page-route handlers `src/app/release-notes.xml/route.ts` and `src/app/s/[code]/route.ts` for
the release-notes feed and the short links):

**Files & folders (41)** — `GET /api/file` · `GET /api/code` · `POST /api/file-create` · `POST /api/file-write` ·
`POST /api/file-delete` · `POST /api/file-rename` · `POST /api/file-duplicate` · `POST /api/file-copy` ·
`POST /api/file-move` · `POST /api/file-stats` · `POST /api/files-import` · `GET /api/folders` ·
`POST /api/folder-create` · `POST /api/folder-delete` · `POST /api/folder-rename` · `POST /api/folder-move` ·
`POST /api/folder-stats` · `POST /api/folder-compare` · `POST /api/folder-lint` · `GET /api/folder-list` ·
`GET /api/folder-zip` · `POST /api/batch-zip` · `POST /api/compress` · `POST /api/archive` · `POST /api/upload-zip` ·
`GET /api/download` · `POST /api/github-import` · `POST /api/import-ipynb` · `POST /api/import-py` ·
`GET /api/resolve-path` · `POST /api/open-folder` · `GET /api/local-history/list` · `POST /api/local-history/save` ·
`GET /api/local-history/restore` · `GET /api/local-history/diff` · projects: `GET/POST /api/projects` · `POST /api/projects/create` ·
`GET/POST/DELETE /api/project-settings` · `GET/POST/DELETE /api/project-appearance` · `GET/POST /api/project-backup` ·
`GET+POST+DELETE /api/project-outputs` (the per-project run-output store).

**Execution & tests (24)** — `POST /api/run` (SSE) · `GET /api/run/queue` · `POST /api/run-all` (SSE) ·
`GET /api/run-journal` (the run-metadata reader) · `POST /api/run-input` · `POST /api/stop` · `POST /api/console` (+
`exec` SSE) · `POST /api/console/variable` · `POST /api/debug` (SSE + JSON) · `POST /api/time-travel` ·
`POST /api/profile` · `POST /api/line-profile` · `POST /api/hypothesis-run` · `POST /api/test` ·
`POST /api/test/collect` · `POST /api/watch` (SSE) · `POST /api/watch-dir` (SSE) · `POST /api/term` (+`exec` SSE) ·
`GET /api/term/stream` (SSE) · `GET+POST /api/tasks` (run via SSE) · `POST /api/agent-plan` · `GET /api/health` ·
`GET /api/stats`. *(There is no `/api/estimate-runtime` route — run-duration estimation is the client-side
`src/lib/estimate-runtime.ts` library.)* · `POST /api/debug/node` (node --inspect-brk launcher)

**Code intelligence (35)** — `POST /api/lint` · `POST /api/folder-lint` (grouped with files above for placement, listed
here for topic) · `POST /api/typecheck` · `POST /api/format` · `POST /api/fix-all` · `GET /api/ast` ·
`GET /api/disasm` · `GET /api/rename-preview` · `POST /api/refactor` · `GET+POST /api/spell` ·
`GET /api/docstring-coverage` · `GET /api/full-text-search` · `GET /api/project-symbols` ·
`GET/POST/DELETE /api/snippets` · `GET /api/templates` · `GET/POST /api/notes` · `GET /api/todos` ·
`POST /api/validate-config` · `GET+PATCH /api/bytes` · `POST /api/convert` · `POST /api/audit` · `GET /api/hierarchy`
(the call/type hierarchy data) · `GET /api/doc-inventory` (the Docstring Studio README feed) ·
`POST /api/lsp/document` · `GET /api/lsp/diagnostics` · `GET /api/lsp/diagnostics/stream` (SSE) · `GET /api/lsp/status` —
the legacy quartet's contracts stay in the Pyright sidecar section of {doc}`architecture-reference`; the other eight lsp routes
(`POST /api/lsp/warm` · `POST /api/lsp/hover` · `POST /api/lsp/definition` · `POST /api/lsp/references` ·
`POST /api/lsp/code-actions` · `POST /api/lsp/rename` · `GET+POST /api/lsp/semantic-tokens` · `GET+POST /api/lsp/symbols`)
have their own sections below.

**Git, environments & project services (38)** — `GET /api/git-status` · `GET /api/git-log` · `POST /api/git-commit` ·
`POST /api/git-branch` · `GET /api/git-diff` · `GET /api/git-diff-content` · `POST /api/git-blame` ·
`POST /api/git-command` · `GET /api/git-file-ages` (the file-age lens) · `GET /api/envs` · `POST /api/envs/locate`
(validate a user-located venv — directory or binary) · `POST /api/env-doctor` (the Environment Doctor probe) · `POST /api/create-venv` · `GET+POST /api/env-sync` ·
`POST /api/install-deps` (SSE) · `POST /api/pip-install` · `GET+POST /api/pip-list` · `GET /api/env-drift` (the
requirements-divergence check) · `GET /api/python-check` · `GET /api/runtime-check` · `GET /api/devcontainer` (the Dev
Container probe) · `POST /api/screenshot-save` · `GET /api/pdf-info` · `POST /api/media-trim` ·
`GET /api/figure/[runId]/[figureName]` · `POST /api/preview` + `GET /api/preview-stream` (SSE) ·
`POST /api/http-proxy` · `POST /api/collab` (SSE relay) · `GET /api/workspace-info` · `POST /api/project-identity` (the
workspace-trust identity pair) — plus the project routes already listed under Files & folders, and the services block:
`POST /api/docker` · `POST /api/github-pr-review` · `POST /api/health-deps` · `GET /api/health-licenses` ·
`POST /api/runtime-download` (SSE) · `POST /api/ssh` (run streams SSE) · `POST /api/trust` (the workspace-trust mirror).

**Data & AI (34)** — `GET /api/data-file` · `GET /api/data-sheet` · `POST /api/data-sheet-write` ·
`GET+POST /api/duckdb-query` · `GET+POST /api/sqlite-query` · `POST /api/export/md` · `POST /api/export/html` ·
`POST /api/export/ipynb` · `POST /api/export/folder-ipynb` · `POST /api/ai-chat` (SSE) · `POST /api/ai-completion` ·
`POST /api/ai-generate-tests` (SSE) · `POST /api/ai-keys` · `POST /api/ai-test` · `GET /api/stats` ·
`POST /api/collab` · `GET /api/collab/public-ip` (server-side public-IP probe for invite building) ·
`GET /api/update-check` (server-side GitHub releases proxy) · `POST /api/stream-ticket` (the single-use SSE auth
ticket) · `GET+POST /api/desktop-port` (the desktop port/config picker) · `GET /api/collab/reachability` (the
collaboration origin reachability probe) · `POST /api/publish/gallery` (the one-click static gallery) ·
`POST /api/snapshots` (the short-link maker of Publish Snapshot — see its section below) · `POST /api/compress` ·
`POST /api/media-trim` · `POST /api/screenshot-save` · `GET /api/pdf-info`, plus the AI/platform block:
`POST /api/ai-commit-message` · `POST /api/ai-coverage-predict` · `POST /api/ai-nl2sql` · `POST /api/embeddings` ·
`GET+POST /api/ocr-lang` · `POST /api/render-page` · `GET+POST+DELETE /api/vector-index` (the Vector Store surface).

Group counts mirror the routes each line names — a few routes are cross-listed where their topic lives (their full
contracts stay in their home section), so the group counts sum slightly above the 164 distinct route files.

## Files, folders, archives & projects

### Shared machinery (`src/lib/scripts.ts`, 1,442 lines)

Every route here imports from `@/lib/scripts`. The essentials:

- `getScriptsRoot()` / `getDefaultScriptsRoot()` — active project root → `SCRIPTS_ROOT` env → `<cwd>/python_scripts`
  (with a standalone-`chdir` climb-out).
- `slugify`/`deslugify` — the base64url codec. `resolveScriptPath(folderSlug, fileSlug, {anyKind?})` — the sandbox
  guard: deslug → `.py`-only unless `anyKind` → join under the root → `path.relative` containment → `fs.stat` isFile →
  `{absPath, folderName, fileName}` or `null`.
- `sanitizeSubPath(sub)` — rejects `..`, `\`, leading/trailing `/`, dot-prefixed and empty segments. `NAME_RE` for files
  `/^[A-Za-z0-9][A-Za-z0-9 _\-.()]{0,200}\.[A-Za-z0-9]+$/`; folders `/^[A-Za-z0-9][A-Za-z0-9 _\-]{0,63}$/`; dotfile
  allowlist `.gitignore`, `.gitattributes`, `.dockerignore` only.
- `FORBIDDEN_ROOT_NAMES` (19) + `projectRootRejectionReason()` — project vetting.
- `listFolders()` — the tree walker: depth ≤ 8, skips `node_modules`, `__pycache__`, `.venv`, `venv`, `env`,
  `.pytest_cache`, `.mypy_cache`, `.ruff_cache`, `.git`, `.idea`, `.vscode`, `dist`, `build`, `.next`, `.turbo`; `.py`
  metadata from the first 2,048 bytes; a 5-second TTL cache invalidated by `invalidateFoldersCache()`.
- `saveLocalHistorySnapshot` — the shared pre-write snapshot writer (see [Local history](#local-history)).

(get-api-file)=

### `GET /api/file`

Raw bytes of any file in the project. Query `folder`*, `file`* (slugs; the file slug may encode a nested relative path).
Success: raw bytes with `Content-Type` from the per-ext MIME map (fallback `application/octet-stream`; `.cff` serves
`text/yaml` and well-known extensionless text names — `LICENSE`, `Makefile`, `Dockerfile`, … — serve
`text/plain; charset=utf-8`), `Content-Disposition: inline; filename="<urlencoded>"`, and
`Cache-Control: public, max-age=3600` for media extensions
(png/jpg/jpeg/gif/webp/svg/bmp/ico/avif/mp4/webm/ogg/ogv/mov/mkv/mp3/wav/flac/m4a/aac/opus/ pdf/woff/woff2/ttf/otf/eot)
else `no-store`. This is the endpoint behind the viewer's `<img>/<video>/<iframe>` tags — no `ok` envelope. Errors: 400
missing params / invalid slug / `"Path traversal blocked."` / `"Not a file."`; 404 `"File not found."`.

### `GET /api/code`

One Python file's source, JSON. Query `folder`*, `file`* (`.py`-only via `resolveScriptPath`). Success:
`{ folder, file, size, content, language: "python" }` (size = utf-8 byte length). Served from a
`globalThis.__codeRouteCache` LRU (max 50 files, hit requires identical `mtimeMs` + `size`). Errors: 400 missing params;
404 `"File not found inside python_scripts/."`; 500 read failure.

### `POST /api/file-create`

Body `folder`*, `fileName`*, `content?`, `sub?` (depth-capped at 4 segments). Creates the target dir recursively, writes
`content` (or the per-ext `DEFAULT_CONTENT` — `.py` gets `# -*- coding: utf-8 -*-\n\n`, `.md` gets `# \n`, etc.).
Success: `{ ok, name, slug, folder, dir, path }` (slug encodes `sub/name`). Errors: 400 traversal/invalid
sub/hidden-file/NAME_RE; 409 exists; 500 write.

### `POST /api/file-write`

Body `folder`*, `fileName`* (relative path ok), `content`*. mkdir parent; **pre-write local-history snapshot** via the
shared helper; write. Success: `{ ok, file, size }`. Errors: 400 (traversal/hidden basename); 500.

### `POST /api/file-delete` · `POST /api/file-rename` · `POST /api/file-duplicate`

- **delete**: body `folder`*, `file`* → `fs.unlink` → `{ ok, deleted, slug, folder }` (empty folders are left behind).
  400/404/500.
- **rename**: body `folder`*, `file`*, `newName`* (NAME_RE) — stays within the source directory; 409
  `"A file named ... already exists in this folder."`; `fs.rename` → `{ ok, oldName, newName, oldSlug, newSlug }` (slug
  keeps the directory part).
- **duplicate**: body `folder`*, `file`* → `<stem> (N).<ext>` counter up to 999 (500 → error), `fs.copyFile` into the
  source's own directory → `{ ok, originalName, newName, originalSlug, newSlug }`.

### `POST /api/file-copy` · `POST /api/file-move`

Body `fromFolder`*, `file`*, `toFolder`*, `toSub?`, `newName?`, `overwrite?` (default false). Copy uses `fs.copyFile`;
move uses `fs.rename` (atomic same-volume; overwrite → `fs.rm(force)` first). Both mkdir the destination, validate
`toSub` via `sanitizeSubPath` and the target via NAME_RE, and return
`{ ok, oldName, newName, oldFolder, newFolder, newSub?, oldSlug, newSlug, oldFolderSlug, newFolderSlug, overwritten }`.
Errors: 400/404/409 (unless overwrite)/500.

### `POST /api/file-stats` · `POST /api/folder-stats`

- **file-stats**: body `folder`*, `file`* (any kind) → full read; `isBinary` = NUL byte in the first 8,192 bytes
  (`HEAD_LIMIT`); `sha256` = first 16 hex chars; `lineCount` = `text.split("\n").length`; `wordCount` = `\S+` matches;
  `charCount` = length → `{ ok, size, mtime, birthtime, extension, lineCount, wordCount, charCount, sha256, isBinary }`.
- **folder-stats**: body `folder`*, `sub?` — root scope = non-recursive; `sub` scope = recursive walk depth ≤ 6.
  `README_CANDIDATES = ["README.md", "folder.md", "chapter.md", "README.MD", "CHAPTER.md"]`;
  `dataFileCount = fileCount − pythonFileCount − (hasReadme ? 1 : 0)` →
  `{ ok, folderName, sub?, fileCount, pythonFileCount, dataFileCount, totalSize, mtime, birthtime, hasReadme, readmeFile, largestFile: {name,size}|null, newestFile: {name,mtime}|null }`.

### `POST /api/files-import`

Drag-drop import. Body `folder`*, `sub?`, `files`: `[{ name*, content*, encoding?: "utf-8"|"base64" }]`*, `overwrite?`
(default false) → `{ ok, imported: [{name, slug, path, overwritten}], skipped: [{name, reason}] }` (reason ∈ "invalid
filename", "exists", "path traversal blocked.", "write failed: …"). The name regex adds Latin-1 accented letters; base64
encoding carries binaries.

(get-api-folders)=

### `GET /api/folders`

The whole tree (no `ok` envelope, never 4xx/5xx). Query `hidden=1` shows dot-dirs and dot-files. Awaits
`restoreActiveProjectRoot()`, then serves from the 5 s cache. Shape:

```json
{
  "folders": [
    {
      "name": "Data & Docs",
      "slug": "<base64url>",
      "isRoot": true,
      "files": [{ "name", "slug", "size", "description?", "tags?", "mtime?", "kind?", "ext?", "dir?", "path?" }],
      "dirs": ["Nested Folders/LevelOne"],
      "isEmpty": false,
      "tags": ["demo"],
      "dataFiles": [{ "name", "size", "ext", "mtime?", "dir?", "path?", "slug?" }]
    }
  ]
}
```

The first entry is the synthetic project-root entry (`slug = slugify(".")`, `isRoot: true`). `DATA_FILE_EXTS` gates
`dataFiles` (csv, tsv, json, jsonl, parquet, feather, xlsx, xls, db, sqlite, h5, hdf5, png, jpg, jpeg, gif, webp, svg,
txt, md, yaml, yml, toml, pkl, npz, npy). Kind classification: `.cff` → the `yaml` kind (CITATION.cff opens/edits/
formats like YAML), well-known extensionless names (`LICENSE`, `AUTHORS`, `NOTICE`, `CONTRIBUTING`, `CHANGELOG`,
`Makefile`, `Dockerfile`, `Jenkinsfile`, `Caddyfile`, 30+ more) → the `text` kind, and unknown extensionless files are
content-sniffed (first 8 KB, NUL-byte / control-char heuristics) — openable text gets the `text` kind, binaries stay
`other` (hex viewer). The same derivation (`pseudoExtForFileName`) backs the local-history scheduler, the TODO scan and
the AI-planning manifest.

### Folder CRUD

- **`POST /api/folder-create`** — body `name`* (folder regex, 1–64 chars), `folder?`, `sub?` (≤3 segments) →
  `{ ok, name, slug, folder?, dir }`. 400/409 exists/500.
- **`POST /api/folder-delete`** — body `folder`*, `sub?` → `fs.rm recursive force` → `{ ok, deleted }` (`deleted` =
  `folder` or `folder/sub`; the scripts root itself is refused: `"Cannot delete the scripts root itself."`).
  400/404/500.
- **`POST /api/folder-rename`** — body `folder`*, `newName`*, `sub?` → in-place nested rename →
  `{ ok, oldName, newName, oldSlug, newSlug, dir }` (the folder slug is unchanged — `newSlug === slugify(oldName)`).
- **`POST /api/folder-move`** — body `fromFolder`*, `dir`* (relative subfolder path), `toFolder`*, `toSub?` — basename
  kept at the destination; rejects moving a folder into itself/descendants (400), same-place (400), and name collisions
  (409, no silent merge) → `{ ok, name, fromFolder, toFolder, toSub }`.
- **`POST /api/folder-compare`** — compare two folder trees (diff lists per side; feeds the folder-compare dialog).
- **`POST /api/folder-lint`** — body `folder`*, `interpreter?`, `sub?` → ONE ruff/pyflakes spawn for the whole folder
  (60 s) →
  `{ ok, linter, files: [{file, issues: [{line, col, code, message}]}], totals: {files, filesWithIssues, issues, byRule}, generatedAt }`.

### `GET /api/folder-list` · `POST /api/open-folder` · `GET /api/resolve-path`

- **folder-list** — the in-app project *picker*: query `path` (absolute anywhere, or relative to the projects parent;
  default = the start path) →
  `{ root, rootName, path, relPath, parent, isDefault, isAppDir, rejection, startPath, hasPy, scriptCount, created, crumbs: [{name, path, isStart}], dirs: [{name, path, hasPy, scriptCount, created}] }`.
  Hides dot-dirs and `FORBIDDEN_ROOT_NAMES`. 404 unreadable dir.
- **open-folder** — the OS *reveal*: body `folder`*, `file?`, `sub?` (≤4 segments) → `explorer [path]` /
  `explorer /select,<file>` (win32), `open -R` (darwin), `xdg-open` (Linux) →
  `{ ok, command, path, folder, file?, platform }` (or 500 with the failed command).
- **resolve-path** — read-only "Copy absolute path": query `folder`*, `file?`, `sub?` →
  `{ absPath, root, exists, isFile }`.

### The zip family

All builders use `buildZip`/`ZipInput` (`src/lib/zip.ts`) with
`ZIP_LIMITS = { maxEntryBytes: 512 MB, maxTotalBytes: 2 GB, maxEntries: 20,000 }`.

| Route             | Verb             | Input                                                                                                    | Output                                                                                                                                                                                | Notes                                                                                                                                                                               |
|-------------------|------------------|----------------------------------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `/api/folder-zip` | GET              | `folder`*, `sub?`, `scaffold=github`                                                                     | zip stream, `attachment; filename="<safeName>.zip"`, `no-store`                                                                                                                       | recursive sorted walk; `scaffold=github` injects README.md/.gitignore/requirements.txt only inside the archive; 413 over limits.                                                    |
| `/api/batch-zip`  | POST             | `entries: [{folder*, file*}]`                                                                            | zip stream, `praxam-selection-<N>-files.zip`, `X-Praxam-Entries: <N>`                                                                                                                 | dedupes by relative path; skips missing.                                                                                                                                            |
| `/api/compress`   | POST             | `kind: file\|folder`, `folder`*, `sub?`, `file?`, `zipName?` (≤120), `destMode: same\|path`, `destPath?` | **writes the zip ON DISK** → `{ ok, path, name, sizeBytes, entryCount }`                                                                                                              | "same" = the file's folder / the folder's parent; "path" = any absolute dir except app-code dirs (the scripts root is allowed); never overwrites (`name (2).zip` … `(Date.now())`). |
| `/api/upload-zip` | POST (multipart) | field `file`* ≤ 200 MB, `projectName?` (project mode), `folder`+`sub` (folder mode)                      | project mode: `{ ok, projectName, path, scriptCount, active, extractor, extractorNote? }`; folder mode: `{ ok, folder, folderName, importedFiles (≤200), extractor, extractorNote? }` | system `unzip -o` then the pure-JS extractor; a single wrapper folder is promoted; project mode registers + switches the active project. 409 when the destination exists.           |
| `/api/download`   | GET              | `folder`*, `file`* (anyKind)                                                                             | attachment stream (per-ext DOWNLOAD_MIME map, ascii-folded + `filename*=UTF-8''` names)                                                                                               | no size cap.                                                                                                                                                                        |

### `/api/archive`

Body `action: "list" | "extract" | "capabilities"`, `folder`*, `file`* (slug with relative path),
`dest?: "here" | "subfolder"`, `subfolderName?` (≤80 chars, sanitized).

- **Formats, capability-gated** (`src/lib/archive-caps.ts`, probed once per process): `.zip` always (pure-JS
  central-directory parser + extraction); `.tar/.tar.gz/.tgz/ .tar.bz2/.tbz2/.tar.xz/.txz` via system `tar` (`-tvf`/
  `-xf -C`, explicit argv); single-file `.gz` always (node:zlib `gunzipSync`); single-file `.xz`/`.bz2` via `xz -dc`/
  `bzip2 -dc` (when probed); `.rar` via the built-in WASM `node-unrar-js`, else `unrar` (flavor-aware: free `-t`/
  `-x -f`, rarlab `lb -y`/`x -o+ -y`), else 7-Zip with the RAR codec; `.7z` via the vendored `bin/7za` (probed first),
  then `7z`/`7za`/`7zr`, else `bsdtar`.
- **Caps**: inline archive ≤ **512 MB** (413); listings capped at **500** entries (`truncated`); extraction bounded by
  `ZIP_LIMITS` (413).
- **`capabilities`** → `{ ok, capabilities }` (no file needed).
- **`list`** → `{ ok, kind: zip|rar|tar|7z, entries: [{name, size, isDir}] (≤500, `__MACOSX/` and `.DS_Store
  ` filtered), totalEntries, truncated }`.
- **`extract`** → zip: `{ ok, kind: "zip", path, count }`; rar/7z/tar: `{ ok, kind, path }`; single-file gz/xz/bz2 (any
  action): `{ ok, kind: gz|xz|bz2, path, size }`. Destination containment is re-checked after extraction.
- Unsupported format → **415** `{ ok: false, unsupported: true, error, }` with the supported-formats sentence; not an
  archive → 400 `"Not a compressed archive."`
  (`ARCHIVE_RE = /\.(zip|tar|tgz|gz|bz2|xz|7z|rar|tar\.gz|tar\.bz2|tar\.xz|tbz2|txz)$/i`). No streaming — the archive is
  buffered whole (≤512 MB).

### `POST /api/github-import` (POST + GET)

POST body `{ url`*, `mode?` (advisory), `ref?`, `subpath?`, `into? }` → imports a GitHub repo (via the codeload zip;
refs resolved heads → tags → HEAD) or a gist (API + raw_url refetch for truncated content) →
`{ ok, folder (slug), name, files, url, ref? }`. Caps: `MAX_ZIP_BYTES` 100 MB, `MAX_FILES` 5,000, `API_TIMEOUT_MS` 15 s,
`ARCHIVE_TIMEOUT_MS` 60 s; offline → 502 `{ok: false, offline: true, error}`; failure cleans up partial imports. Writes
`<folder>/.praxam/source.json`. GET `?folder=` → `{ ok, hasSource, source? }`.

### `POST /api/import-ipynb` · `POST /api/import-py`

- **import-ipynb**: body `folder`*, `notebook`* (`{cells: [{cell_type, source}]}`), `fileName`* → converts cells to
  `# %%` / `# %% [markdown]` / `# %% [raw]` `.py` (markdown and raw commented out) → `{ ok, file, slug, path }`.
- **import-py**: body `folder`*, `fileName`* (`.py` forced), `content`* → **pre-write local-history snapshot** when
  overwriting → `{ ok, file, slug, path }`.

### Local history

Layout (`local-history/list/route-helpers.ts`):
`os.tmpdir()/praxam-local-history/ sha1(scriptsRoot).slice(0,12)/<folderSlug>/<fileSlug>/<epoch-ms>.txt` (+ optional
`<id>.label` sidecar ≤80 chars; a legacy 16-char-hash sibling dir is also read). `saveLocalHistorySnapshot` is
best-effort, prunes to the newest **50** per file, and is called by `/api/file-write`, `/api/import-py`, the manual save
route, and the periodic scheduler (`src/lib/local-history-scheduler.ts` — 5-minute fallback interval, ≤200 files/pass,
≤2 MB/file). Every local-history route arms the scheduler lazily.

| Route                        | Method | Params                                    | Response                                                                                |
|------------------------------|--------|-------------------------------------------|-----------------------------------------------------------------------------------------|
| `/api/local-history/list`    | GET    | `folder`*, `file`*                        | `{ ok, snapshots: [{id, ts, size, label?}] }` sorted desc, pruned to 50                 |
| `/api/local-history/save`    | POST   | `{folder, file, content, label?}`         | `{ ok, id, scheduler: {armed, running, lastPassAt, lastWritten, lastError, schedule} }` |
| `/api/local-history/restore` | GET    | `folder`*, `file`*, `id`* (`/^\d{13,}$/`) | `{ ok, content }` — read-only; the client applies it                                    |
| `/api/local-history/diff`    | GET    | `folder`*, `file`*, `id`*                 | `{ ok, diff }` — naive line diff (snapshot vs current; missing current → diff vs `""`)  |

### Projects & project settings

- **`GET /api/projects`** — restores the pointer, scans the projects parent (subdirs with ≥1 `.py`, skipping
  dot-dirs/forbidden names/the default root), merges the registry → `{ projects: [{name, path, scriptCount}], active }`
  (`active` `""` when the default).
- **`POST /api/projects`** — body `{ path }`: `""`/`"default"`/the default root → reset
  `{ok, projectPath: "", projectName: "python_scripts"}`; otherwise validated (`projectRootRejectionReason` → 400; not
  exists → 404; not a dir → 400), registered, and activated → `{ ok, projectPath, projectName }`.
- **`POST /api/projects/create`** — body `{ name`* (1–64 chars, reserved names rejected)`, `parentDir?
  ` (absolute, must be the direct parent) } → `fs.mkdir` (empty project, no seeded files), registry + auto-switch → `{
  ok, projectPath, projectName }`. 409 when the target exists.
- **`GET/POST/DELETE /api/project-settings`** — the `.praxam/settings.json` surface. GET `?seed=0` opts out of
  auto-seeding; a missing/unparseable file is server-seeded with `DEFAULT_SETTINGS` (atomic write) and returns
  `{ok: true, settings, seeded: true, praxamDir}`; sibling
  `.praxam/{notes.json "{}", appearance.json, spell-ignore.json "[]"}` are ensured, never overwritten. POST
  `{ settings }` (a POST carrying `pythonInterpreter` resets the interpreter cache); DELETE unlinks (and prunes an empty
  `.praxam/`).
- **`GET/POST/DELETE /api/project-appearance`** — `<scriptsRoot>/.praxam/appearance.json` (the explorer's
  per-folder/file visual customizations). GET → `{ok: true, appearance}` or `{ok: false}`; POST `{ appearance }`
  atomic-writes; DELETE unlinks.
- **`GET/POST /api/project-backup`** — GET streams `praxam-settings-backup.zip` (`.praxam/` minus `active-project.json`/
  `projects.json`/`*.tmp`, files ≤8 MB; 404 when nothing to export); POST imports a multipart `.zip` (≤2 GB): entries
  filtered (dirs/`__MACOSX/`/`.DS_Store`/ `Thumbs.db`/app-level configs/non-`.json`/unsafe names/ duplicates), each
  JSON-parsed **before** any write (one bad entry → 400, nothing imported) → `{ ok, restored: [...] }`.

### `GET+POST+DELETE /api/project-outputs` — the per-project run-output store

The two-layer `<project>/.praxam/` run archive (a project keeps its outputs when it moves machines or the browser
storage resets): `.praxam/outputs.json` holds the LAST finished run of every file (the instant restore-on-reopen source)
and `.praxam/outputs/` the per-run ARCHIVE — one JSON per finished run, FIFO-capped at 200 files, oldest first. GET (no
params) → the whole last-output map; GET `?file=<key>` → that file's last output + its archived run summaries; GET
`?load=<fn>` → one archived run's full body (the file name is path-traversal scrubbed); POST
`{ file, result, archive? }` upserts — stdout/stderr capped at 40,000 chars per field, the map at 60 entries — and files
the run into the archive when `archive` is true; DELETE clears both layers. Every handler awaits
`restoreActiveProjectRoot()` first (a cold server's first call must resolve the ACTIVE project, not the default root).

## Git, environments & dependency management

Every git/pip spawn is argv-array (no shell), `stdio` pipes, SIGKILL on timeout. All routes here are rate class
**other (600/min)**. Git failures on the mutation routes return **HTTP 200 with `{ok: false, error}`** (only
input-validation paths use 4xx).

### `GET /api/git-status`

No params; timeout 10 s; cwd = the scripts root. Two parallel spawns: `git status --porcelain=v1 -z` +
`git rev-parse --abbrev-ref HEAD` (repo detection = the status exit code; detached HEAD → `branch: null`; porcelain `-z`
parsing handles `R`/`C` rename fields). → repo:
`{ ok: true, isRepo: true, entries: [{path, indexStatus, wtStatus}], branch }`; non-repo:
`{ ok: false, isRepo: false, entries: [], branch: null, hint }`. Read-only.

### `GET /api/git-log`

- **List mode** (no params): `git log -n 300 --no-color --pretty=format:` with `\x1f`-separated fields, `\x1e`-separated
  records → `{ ok, isRepo, commits: [{sha, shortSha, author, authorEmail, timestamp, subject, parents, refs}] }` (newest
  first, fixed cap 300).
- **Detail mode** (`?sha=` 4–64 hex): parallel `git show --name-status` (the record) + `git show --format= --unified=3`
  (the patch) →
  `{ ok, detail: {sha, shortSha, author, authorEmail, committer, timestamp, message, parents, files: [{path, status}], patch}, patchTruncated }`
  (patch sliced at 256 KB). Word-diff is client-side (`src/lib/word-diff.ts`); the server serves unified diffs only. 404
  when show fails.

### `POST /api/git-commit`

Body `{ message`* (non-empty after trim)`, files`*: string[] (repo-root-relative paths exactly as porcelain printed
them — no containment to the scripts root; the repo may be larger)`. Flow: paths → `:/<path>` pathspecs → `git add -- :
/p1 :/p2 …` → `git commit -m <message> -- :/p1 :/p2 …` (message as ONE argv element). → `{ ok, message: "Committed N
file(s)", commit: <sha>|null }` (sha parsed from the stdout bracket form). 400 for empty message/files or invalid paths;
500 for git failures; "nothing to commit" → 400 soft.

### `POST /api/git-branch`

Body `{ action: list|switch|create|delete, name?, base? }` (branch names validated: ≤200 chars, not HEAD/`.lock`/leading
`.`/`..`/trailing `/` or `.`/`@{`/`//`, `/^[A-Za-z0-9][A-Za-z0-9._/-]*$/`). Timeout 30 s.

- **list** → `{ ok, isRepo, branches: [{name, shortSha}], current }` (detached → null).
- **switch** → `git switch <name>` — git itself refuses when local modifications would be overwritten (the verbatim
  stderr is returned; 400).
- **create** → `git switch -c <name> [<base>]` — creates AND switches.
- **delete** → refuses the current branch (400), then `git branch -d` (never `-D`); unmerged → 400 with a force-delete
  hint.

### `GET /api/git-diff` · `GET /api/git-diff-content`

- **git-diff** (one project file): query `folder`* + `file`* (`.py`-only via `resolveScriptPath`).
  `git --no-optional-locks diff --no-color HEAD -- <absPath>` (10 s; cached on `globalThis.__diffCache`, 50 files,
  mtime+size keyed) → `{ ok, isRepo, diff (raw unified), addedLines: number[], removedLines, modifiedLines, relPath }` —
  the parser classifies `+`/`-` runs into added/removed/modified line numbers for the gutter markers. Exit 128 → the
  not-a-repo shape with a hint.
- **git-diff-content** (any repo file, raw): query `path`* (repo-relative), `untracked=1`, `scope: all|unstaged|staged`
  (all → `diff HEAD --`, unstaged → index↔worktree, staged → `--cached`); untracked →
  `git diff --no-index -- /dev/null <absPath>` after `git rev-parse --show-toplevel` →
  `{ ok, isRepo, diff, binary, relPath }` (the client parses it for the side-by-side/merge views).

### `POST /api/git-blame`

Body `{ folder`*, `file`* (anyKind) }
`. Repo root resolved with cwd = the file's directory (so a folder that is its own repo nested inside the scripts root works); `
git blame --line-porcelain -w -M -C [-L 1,5000] -- <rel>` (15 s; `MAX_BLAME_LINES` 5,000, `truncated` beyond) → `{ ok,
lines: [{commit, author, authorTime, summary, line}], truncated? }`; not-tracked → `{ ok: false, error: "File is not
tracked by git yet." }`. Run grouping, the 24-entry client cache, and relative ages live in `src/lib/blame-data.ts`.

### `POST /api/git-command` — the escape hatch

Body `action` + per-action fields. A **strict allow-list** (unknown → 400 listing them):
`push | pull | fetch | stashPush | stashPop | stashList | stashShow | stashApply | stashDrop | merge | rebase | abort | clone | revert | stage | unstage | discard | stageHunk | unstageHunk | blame | resolveActive`.
Timeout 120 s; output cap 60,000 chars; patch cap 256 KB. Read-only actions (`stashList`, `stashShow`, `resolveActive`,
`blame`) run unserialized; **every other action is serialized through a global promise chain** (index-write protection).
Exact argv highlights: `push` → `git push`; `pull` → `git pull [--rebase]`; `fetch` → `git fetch --all --prune`;
stashes → `git stash push [-m <msg>] / pop|apply|drop [stash@{N}] / list [format] / show -p stash@{N}`; `merge` →
`git merge --no-edit <branch>` (failure carries a `conflict` flag); `rebase` → `git rebase <branch>` (failure always
`conflict: true`); `abort` → `git merge --abort` or `git rebase --abort`; `clone` → `git clone <url> <dir>` in the
scripts root (URL scheme + charset validated, no shell metacharacters; dir must not exist); `revert` →
`git revert --no-edit <sha>`; `stage`/`discard` → `git add -- :/p…` / `git checkout -- :/p…` (**discard is
destructive** — the UI confirms); `stageHunk`/`unstageHunk` → `git apply [--reverse] --cached -` with the patch on
stdin; `unstage` → a fallback chain `git restore --staged` → `git reset HEAD` → `git rm --cached --ignore-unmatch`.

### `GET /api/git-file-ages` — the explorer's file-age lens

One bounded `git log --name-only --relative --no-color --pretty=format:%x1e%at%x1f%an%x1f%s` walk (cwd = the scripts
root, 16 MB maxBuffer, 15 s timeout). Log order is newest-first, so the FIRST record a file appears in is its last
commit → `{ ok: true, ages: { <path>: { ts, author, subject } } }`; never-committed files never appear (the lens's
"never committed" bucket). `--relative` keeps the paths scripts-root-relative even when the repository root is an
ancestor, so the tree's `${folderName}/${file.path}` keys match directly. Not-a-repo / missing git is NOT an HTTP
error — HTTP 200 `{ ok: false, ages: {}, error }` (the lens shows "no git history" instead of tinting). Trust-gated: an
explicitly restricted workspace gets a 403 before git spawns.

### `GET /api/envs` · `POST /api/create-venv` · `GET /api/python-check` · `GET /api/runtime-check`

- **envs** (no params): `discoverEnvs()` probes `$VIRTUAL_ENV`, `~/.venv`, `~/.virtualenvs/*`, `conda env list --json`,
  `~/.pyenv/versions/*`, `uv python list`, PATH python3/python — each candidate X_OK-checked and version-probed (5 s),
  with the matplotlib+numpy+scipy import probe →
  `{ envs: [{path, label, source: venv|conda| pyenv|uv|system|manual, version?, hasScientificStack}] }` (stack-first
  sort). Process-lifetime cache; `resetInterpreterCache()` on settings changes.
- **create-venv**: body `{ folder`* (slug)`, interpreter? }` (120 s) → creates `<process.cwd()>/.venv/<folderName>/` via
  `<interpreter> -m venv` → `{ ok, venvPath, venvPython, existed }` (a "no module named venv" stderr returns a
  python3-venv install hint). The interpreter *pin* is a separate mechanism: `/api/env-sync` action `pin`.
- **python-check**: query `?interpreter=` (hint) → `<interpreter> --version` (4 s) → `{ ok, interpreter, version? }` or
  `{ ok: false, error }` — proves the binary runs.
- **runtime-check**: query `?fresh=1` (clears the 60 s cache) → 33 runtime probes (node, typescript, matlab, r, bash,
  java, c, cpp, ruby, php, go, lua, perl, rust, julia, kotlin, swift, powershell, batch, zig, dart, groovy, scala,
  elixir, haskell, erlang, clojure, ocaml, fsharp — flavored: typescript tries tsx → node-strip-types → node → deno;
  matlab falls back to octave; powershell prefers pwsh) →
  `{ ok, runtimes: [{id, label, languages, ok, version, command, installHint}], fresh }`.

### `POST /api/envs/locate` — validate a user-located venv

Body `{path}` — the value from the **Locate venv…** browser (`Settings → Python → Python interpreter` and the Dependency
Manager's Environment band; the browser itself walks the disk through `GET /api/folder-list`). `path` may be a venv
**directory** (its `bin/python` / `bin/python3` / `Scripts/python.exe` is resolved) or a direct **binary** path. The
candidate must pass the same Python probe the run pipeline uses for manual overrides →
`200 {ok, env: {path, label: "manual: …", source: "manual", version, hasScientificStack}}` or `404 {ok: false, error}`
with a human hint ("Pick the venv folder itself…") — a wrong venv never silently falls through: the Dependency Manager
re-probes the pick through `/api/python-check` before pinning it as the interpreter.

### `POST /api/env-doctor` — the Environment Doctor probe

No body. Runs the seven cataloged version probes (python3, git, node required; docker, bun, curl, make optional) —
argv arrays with `shell: false`, a 6 s kill timer per probe, 4 KB output caps, `python` substituted for `python3` on
Windows → `200 {ok, results: [{id, ok, version, error}]}` in catalog order. Nothing is installed, executed beyond a
`--version` read, or written; the dialog renders the findings plus the per-OS fix commands the user chooses to run.
The grading (score, missingRequired/missingOptional split) is the pure `GradeEnvDoctorResults` in `src/lib/env-doctor.ts`.

### `GET+POST /api/env-sync`

- **GET** `?folder=&interpreter=`: `pip list --format json` (importlib.metadata fallback) + declared deps from
  `requirements.txt` AND `pyproject.toml` (PEP 621 `dependencies` + poetry `[tool.poetry.dependencies]`), PEP
  503-normalized comparison →
  `{ ok, interpreter, pinned?, declared: [{name, spec?, source}], installed: [{name, version}], missing, extra, lockfilePresent }`.
- **POST** `{ folder`*, `action: freeze|sync|lock|pin`, `pin?, target?, package?, interpreter? }`:
    - **freeze** → `pip freeze` into `<folder>/requirements.txt` (header `# Frozen by Praxam env-sync on <date>`;
      `target: "pyproject"` splices `[project] dependencies` instead).
    - **lock** → the same lines into `<folder>/requirements.lock`.
    - **pin** → writes `<folder>/.praxam/interpreter.json` `{"path": <absolute>}` (validated).
    - **sync** → installs only the MISSING declared deps (per-target `--dry-run` probe at 60 s, then install at 240 s;
      300 s overall deadline); extras are report-only, never removed. →
      `{ ok, results: [{name, action, ok, note?}], wrote? }`.

### `POST /api/install-deps` (SSE) · `POST /api/pip-install` · `GET+POST /api/pip-list`

- **install-deps**: body `{ folder`* }` — resolves the folder's `requirements.txt
  ` (Pipfile/environment.yml/pyproject are rejected with "Only requirements.txt is supported."), then `<interpreter> -m
  pip install -r <reqPath>` streamed as SSE (`start`/`stdout`/`stderr`/`end`; 5-minute timeout; 2 MB output cap).
- **pip-install**: body `{ package`* (name or name==version spec; never a leading dash)`, interpreter? }` (3 min) →
  `{ ok, exitCode (synthesized 0/1), durationMs, output (≤8,000 chars), interpreter, package }`.
- **pip-list**: GET `?interpreter=` →
  `{ ok, interpreter, packages: [{name, version}], pipAvailable, method: pip|importlib.metadata, requirements?, pyproject?, declared, manifests }`;
  POST actions: `outdated` (network probe), `upgrade`/`uninstall` (per-package), `install` (600 s), `upgrade-all`, `pin`
  (pip freeze → the scripts root's requirements.txt), `pin-package` (plan-merged pin with backup-restore verification on
  failure).

### `GET /api/env-drift?interpreter=<path>` — the requirements-divergence check

Compares the project's `requirements.txt` against the given interpreter's `pip freeze` (name-normalized, extras ignored)
and reports the missing, version-mismatched and unlisted packages — the warning beside the run bar once per project. The
freeze runs `-m pip freeze` (15 s timeout) and is cached per interpreter for 5 minutes. No requirements.txt →
`{ ok: true, present: false, drift: [] }`; otherwise `{ ok: true, present: true, drift }` with the list capped at 25
rows. Errors: 400 `invalid-interpreter`; a failing freeze → `{ ok: false, error: "freeze-unavailable", present: true }`.

### `GET /api/devcontainer?folder=<slug>&sub=<relative path>` — the Dev Container probe

The data behind the explorer's "Open Dev Container" folder action: searches the three locations the Dev Containers spec
allows (the folder root, `.devcontainer/`, one named subfolder of `.devcontainer/`) →
`{ ok, found, relPath | null, cliInstalled, command }`. The CLI probe (`devcontainer --version`) is cached for a minute
with a 2.5 s timeout, so context menus never hang. Read-only by design — the actual
`devcontainer up --workspace-folder .` runs in the user's cancellable terminal (the tree dispatches `praxam:term-cd`),
keeping the long-lived container build out of a request handler. Errors: 400 missing/invalid folder or sub-path.

### `GET /api/workspace-info` · `POST /api/project-identity` — the workspace-trust identity pair

- **workspace-info** → `{ root, label, projectId | null }` — the trust dialog's identity source; `projectId` is read
  best-effort from `<root>/.praxam/project-id`. Read-only.
- **project-identity** (POST) mints the identity file idempotently — an existing valid `.praxam/project-id` (1–64 chars
  of `[A-Za-z0-9_-]`) is returned as-is, a missing/invalid one is replaced by a fresh `crypto.randomUUID()` →
  `{ ok, projectId }`. Writes stay inside the scripts root (constant path segments + the same `path.relative` guard the
  file routes use). The client double-keys trust decisions by the root AND the identity, so a moved/cloned folder keeps
  its decision while brand-new folders still prompt.

### `POST /api/screenshot-save` · `GET /api/pdf-info` · `POST /api/media-trim`

- **screenshot-save**: body `{ path`* (project-relative), `dataUrl`* }
  ` — extension must be png/jpg/jpeg/webp/svg; the dataURL prefix must match the extension; base64 decoded with magic-byte verification (PNG `
  89 50 4E 47`, JPEG `FF D8 FF`, WebP `RIFF…WEBP`; SVG must start `<?xml|<svg` and is rejected when it contains `<script
  `, `javascript:`, or `on<attr>=
  ` — SVG executes scripts when opened); written atomically (tmp+rename) into the active project → `{ ok, path,
  relPath }`.
- **pdf-info**: query `folder`*, `file`* (`.pdf`) — poppler `pdftoppm -png -r 48 -f 1 -l 60` thumbnails +
  `pdftotext -layout` text, each run capped 30 s → `{ ok, tools: {pdftoppm, pdftotext}, pages: [data URLs], textPages }`
  (missing tools report `false` so the client hides that portion).
- **media-trim**: body `{ folder`*, `file`*, `startSec`*, `endSec`* (finite, `0 ≤ start < end`, window ≤12 h) }
  ` — ffmpeg `-c copy
  ` first, re-encode retry (libx264/veryfast/crf 23 + per-ext audio codec) on failure; 120 s per attempt; output `<base>
  .trimmed.<ext>` next to the source → `{ ok, file, bytes, seconds }`; ffmpeg missing → **501** with install hints.

### `POST /api/docker`

Body `{ action*, container?, tail? }` — the Docker container manager's server half, shelling to the docker CLI through a STRICT argv allowlist (no shell; refs pre-validated by `safeDockerRef` — ≤128 chars, no leading dash, `[a-zA-Z0-9][a-zA-Z0-9_.-]*`, 400 otherwise). Read-only actions: `list` → `docker ps -a --format json` → `{ ok, dockerAvailable, containers }`; `stats` → `docker stats --no-stream --format json` — every running container, or one named ref plus its inspect-derived host limits (`Memory`/`NanoCpus`) → `{ ok, stats, limits? }`; `logs` → `docker logs --tail N` (tail clamped 1–500, default 100; stdout+stderr combined, capped 200,000 chars + `truncated`); `inspect` → `{ ok, info }` (500 on unparseable output). Lifecycle (UI-confirmed): `start`/`stop`/`restart` → `{ ok, output }` (≤4,000 chars). 30 s SIGKILL timeout per call; a missing CLI → honest 503 `{ok: false, dockerAvailable: false}`. 400 invalid JSON / unknown action; docker's non-zero exits return HTTP 200 `{ok: false, error}` with the stderr.

### `POST /api/github-pr-review`

Body `{ prUrl* (a GitHub pull-request URL, ≤2,000 chars), token* (shape-checked only — `ghp_`/`github_pat_`/plain opaque, no spaces, ≤400 chars; only GitHub's API can judge validity), threads*: `[{file (≤200 chars), line (int 1–10,000,000), author (≤40), body (≤2,000), resolved}]` — 1–200 entries, ≥1 unresolved (400 otherwise) }`. Builds ONE consolidated markdown body (one section per unresolved thread — the exact text the dialog previewed) and posts it as a single issue comment to `api.github.com/repos/{owner}/{repo}/issues/{number}/comments`; the token rides only the Authorization header — never persisted, logged, or echoed (the client keeps it in localStorage). 15 s timeout. → `{ ok, commentUrl }` on GitHub's 201; otherwise GitHub's verdict passes through honestly — `{ok: false, error: "GitHub answered <status>…"}` carrying the API's own status code (502 for network failures / odd codes). 400 invalid JSON.

### `POST /api/health-deps`

Body `{}` (the active project root is server-side state) — the JS half of the Project Health dialog's Dependencies factor. A `package.json` in the project root makes it a JS project; otherwise the honest skip `{ ok, npmSkipped: true, reason: "not a JS project…" }`. Runs `npm audit --json` in the root (argv spawn, 30 s SIGKILL; stdout capped 2,000,000 chars). npm audit's NON-ZERO exit on found vulnerabilities is a SUCCESS here — the JSON body still parses; only a missing/broken body skips: npm absent (spawn ENOENT) → `npmSkipped` with the reason; no JSON → `npmSkipped` with the stderr tail (≤300 chars). → `{ ok, npmSkipped: false, json (the raw audit JSON), exitCode }` — the counting happens client-side in the pure, unit-tested `countNpmAuditVulnerabilities` (`lib/project-health.ts`), so the dialog and the tests share one implementation.

### `GET /api/health-licenses`

No params — the informational license-compliance half of the Project Health dialog (which renders the "informational only, not legal advice" disclaimer). Two ecosystems of the ACTIVE project root: **npm** — the root `package.json`'s `dependencies` + `devDependencies` (names safety-checked: no separators/escape segments, ≤300 chars), each license read from the installed `node_modules/<pkg>/package.json` (`extractNpmLicenseField`); an absent manifest, zero declared deps, or an absent node_modules are honest `notes`, never invented values. **Python** — `requirements.txt` entries parsed and looked up in the built-in PyPI table (~30 common packages); a table miss reports `"UNKNOWN"` so the risk assessment flags it "notice — verify manually". Caps: 200 entries per ecosystem, the tail noted. → `{ ok, npm: [{name, license}], python: [{name, license}], notes: string[] }`. Read-only.

### `POST /api/runtime-download` (SSE)

Body `{ runtime*, platform? ("windows"|"macos"|"linux" — win32/darwin aliases accepted), assisted* }` — the OPT-IN assisted runtime download. `assisted !== true` → 403; the runtime must carry a canonical spec (Python 3.12.10, Node 22.14.0 — typescript/tsx/javascript alias to node — Go 1.23.6; 400 otherwise); the URL's scheme+host is re-checked against the canonical-host set (www.python.org, python.org, nodejs.org, go.dev, dl.google.com — 400). Destination: `<projects-parent>/downloads/<fileName>`; an existing file → 409. The SSE stream (`start {runtime, label, version, url, fileName, destPath}` → `progress {received, total}` at most every 250 ms → `done`/`error`) runs the transfer: a 10-min whole-transfer deadline, a HARD 500 MB ceiling (abort + partial deleted), and per-spec content-type + size-band checks pre-flight on the declared length AND post-flight on the real byte count. The route NEVER executes the file or installs anything — `done` carries the `manualStep` and says so.

### `POST /api/ssh`

Body `{ action* (test|run|upload|download|sync), config* `{host, port 1–65535, user, keyPath?}` (400 before anything spawns) }` — the remote-execution workbench's server half. Every ssh/scp spawn is argv-array with BatchMode (fail, never prompt; no passwords anywhere), a 5 s connect timeout, 60 s per command, 1 MB output cap. **test** — one `exit 0` round-trip (15 s ceiling) → `{ok, message}` / `{ok: false, error}`. **run** (`command`* ≤8,000 chars, 400) — SSE: `{start}`, `{out}` chunks, `{exit: code, durationMs, capped}`, 20 s keep-alive comments; disconnect → SIGKILL. **upload** — the CURRENT project file (slug-resolved, anyKind — no arbitrary local reads) scp'd to a validated `remotePath` (absolute, no spaces/shell chars) → `{ok, message}`. **download** — a remote size+sha256 probe first: identical files are left alone (`identical: true`), `dryRun: true` reports the difference without writing, otherwise scp overwrites the current file; a remote that cannot report size + checksum is refused (502), a missing remote file 404. **sync** (`mode: dry-run|apply`, `remoteDir`, `mirrorFolder` — ONE project subfolder) — the dry-run returns the exact plan table (`summary`, `entries` ≤300 + `truncated`); apply demands `confirm === "sync"` (400), refuses deletions planned against an empty listing (409), caps at 200 transfers per apply (413), moves files with mtime-preserving scp, and rewrites the mirror's `.ssh-sync-manifest.json` baseline only when no conflict remains → `{ok: failed === 0, applied, failed, skipped, summary, results, message}`. Failures of the ssh/scp calls themselves return HTTP 200 `{ok: false, error}`; 400 invalid JSON / unknown action.

### `POST /api/trust`

Body `{ root* (a non-empty string ≤512 chars), trusted* (boolean) }` — mirrors one workspace-trust decision to the server. The client fires it fire-and-forget whenever the user records a decision in the trust dialog and once per boot for the standing decision, so the spawn-capable routes (`/api/run`, `/api/term`, `/api/debug`, `/api/debug/node`, `/api/git-file-ages`, `/api/hierarchy`, …) can enforce an explicit "Keep restricted" server-side too. `recordServerTrust` writes `{root → {trusted, at}}` into the `globalThis`-anchored in-memory map every gated route shares; the gate is FAIL-OPEN by design — no entry or `trusted: true` allows, only an explicit `trusted: false` draws the shared 403. The root is a KEY only — never path-checked, never read or written on disk (the gated routes compare it against their own resolved scripts root). → `{ ok: true }`; 400 invalid JSON / missing-or-oversized root / non-boolean `trusted`.

## Execution & tests

All routes in this section are rate class **exec (60/min per IP)** except `/api/tasks`, `/api/agent-plan`, and
`/api/stats` (**other**, 600/min).

### Cross-cutting run machinery

- **Run registry** (`src/lib/run-registry.ts`, on `globalThis.__statcomp_run_registry__` so it survives dev reloads):
  `runningChildren: Map<runId, ChildProcess>`, `stopRequested: Set<runId>`,
  `runMeta: Map<runId, {label, kind: run|run-all|debug|test|profile, startedAt, pid?, interpreter?}>`,
  `openStdins: Map<runId, Writable>`, `stdinTimeoutResets: Map<runId, () => void>`.
- **Per-run temp dir**: `createRunTmpDir(runId)` → `RUN_TMP_ROOT/<uuid>` where `RUN_TMP_ROOT` = env `RUN_TMP_ROOT` ??
  `os.tmpdir()/statcomp-runs`; swept with a 24 h TTL (sweep throttled to 1 per 10 min plus once at process start; only
  UUID-shaped names).
- **Interpreter resolution** (`src/lib/python-interpreter.ts`): `findInterpreter()` probes `$VIRTUAL_ENV`, `~/.venv`,
  `~/.virtualenvs/*`, conda, pyenv, uv, system python3/python; cached per process; prefers the first env where
  matplotlib + numpy + scipy import. A manual override is accepted only if absolute AND (in the discovered list OR
  passes a Python version probe) — it never pollutes the default cache.
- **argv inline limit** (`src/lib/spawn-limits.ts`): `MAX_INLINE_SCRIPT_BYTES` = 28,000 (win32, CreateProcess 32,767
  cap) / 100,000 (Linux `MAX_ARG_STRLEN`); above it the wrapped script is written to `<runTmpDir>/__wrapped_script__.py`
  and passed as a file argument.
- **The Python prelude** (`src/lib/python-prelude.ts`):
  `wrapScript(source, runTmpDir, {traceCoverage, inspectVariables, captureDataframes, scriptPath})` wraps the user
  source so `__file__`/`sys.argv[0]`/tracebacks behave like `python file.py`, execs in a `__main__` namespace, and —
  **via files in the run temp dir, not stdout markers** — produces: matplotlib capture (Agg backend, patched `savefig`/
  `show`/`Animation.save` → `figure_NNN.png` + best-effort mpld3 `.html`), DataFrame capture (patched `print` →
  `dataframe_NNN.html` + `dataframes.json`), variable inspection (`variables.json` at exit), coverage (`coverage.json`
  via `sys.settrace`), and discovered `test_*` callables (`tests.json`). Env contract: `STATCOMP_RUN_TMP_DIR`,
  `STATCOMP_RUN_ID`, `MPLBACKEND=Agg`, `PYTHONUNBUFFERED=1`, `PYTHONIOENCODING=utf-8`.

(post-api-run-sse)=

### `POST /api/run` (SSE)

Body (all optional unless marked): `folder`*, `file`* (slugs) · `stdin` (appended `\n`) · `args: string[]` (→
`sys.argv[1:]`) · `env: Record<string,string>` (merged; keys matching `LD_/DYLD_` loader vars or `PYTHONHOME`/
`PYTHONSTARTUP` **blocked**; non-strings dropped) · `traceCoverage` · `inspectVariables` · `captureDataframes` ·
`runCell: {start, end}` (1-indexed inclusive slice) · `code` (raw source override — Run Selection/notebook cells; takes
precedence over `runCell`; enables anyKind resolution) · `interpreter` · `runTimeoutSeconds` (default 60, clamped
5–600) · `maxOutputBytes` (default 2,000,000, clamped 10,240–16,000,000, **per stream**) · `interactive` (keeps stdin
open; registers in `openStdins`) · `language` (default `"python"`; non-Python routes through `resolveLanguageRun` — the
30-kind `RUN_LANGUAGE_BY_KIND` table in `src/lib/run-languages.ts`).

Spawn: `spawn(interpreter, ["-c", wrapped] | [wrappedFile], {cwd: dirname(file), env, stdio: pipes})`; runId =
`randomUUID()`. Timeout: hard `setTimeout` → stderr marker
`\n[praxam] run timed out after N s — the process was killed (hard timeout).\n` → SIGKILL (`timedOut` distinguishes
timeouts from user stops). Interactive runs re-arm the timeout on every `/api/run-input` write. Output batching: pending
stdout/stderr flushed every **250 ms**; over cap → `truncated: true` + one stderr line, then dropped. Artifact
streaming: the run temp dir is polled every **750 ms**; `figure_NNN.(png|jpg|jpeg|svg|gif|webp)` and
`dataframe_NNN.html` are emitted only once their size is stable across two polls.

**SSE events** (headers: the standard 4):

| Event payload                                                                                                                                                                                     | Meaning                                                                                         |
|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------------|
| `{"type":"start","runId","interpreter","folder","file","startedAt"}`                                                                                                                              | run opened                                                                                      |
| `{"type":"stdout","text"}` / `{"type":"stderr","text"}`                                                                                                                                           | output chunks                                                                                   |
| `{"type":"figure","name","url":"/api/figure/<runId>/<name>","interactiveUrl?"}`                                                                                                                   | a matplotlib artifact (interactiveUrl when an mpld3 `.html` companion exists)                   |
| `{"type":"dataframe","name","url","dfName","dtype"}`                                                                                                                                              | a DataFrame capture (exit-time events add `shape`)                                              |
| `{"type":"end","ok","exitCode","durationMs","truncated","killed","timedOut","interpreter","figures":[names],"variables?","coverage?","dataframes?","tests?","stdoutBytes","stderrBytes","runId"}` | the finale — `ok = !finalKilled && exitCode === 0`; `killed = timeoutKilled \|\| stopRequested` |
| `{"type":"error","message"}`                                                                                                                                                                      | spawn failure (with install hints)                                                              |

Stream ends with `controller.close()` after `end`; client disconnect → SIGKILL + registry cleanup. Non-Python languages
use the same SSE/stop/timeout/cap machinery via `genericRunStream` (no prelude — no
figures/variables/coverage/DataFrames; C/C++ compile first with diagnostics streamed as stderr; a missing runtime → a
friendly SSE error + end).

### `GET /api/run/queue`

No params →
`{ ok, runs: [{runId, label, kind, startedAt, durationMs, pid?, interpreter?, interactive, alive}], count }`, oldest
first. **Not a waiting list** — a live view of the registry; runs whose SSE is attached but whose process exited show
`alive: false` ("finishing") until finalized.

### `POST /api/run-all` (SSE)

Body `folder`*, `sub?` (sanitized). Discovery: every runnable kind in the folder (or the `sub` scope — `dir === sub` or
`dir` startsWith `sub + "/"`). Caps: **50 files** (413), per-file timeout **60 s** (SIGKILL + the same timeout marker),
per-file output **200,000 bytes**. Bounded-parallel worker pool — MIN(4, files) run at once
(`APP_RUN_ALL_CONCURRENCY`, clamped 1–8) — each file gets its own runId + temp dir (children registered under both
the batch key and their own id, so one `/api/stop` with the batchId kills the whole pool; `runMeta` kind `run-all`).
Python children always run with `inspectVariables` + `captureDataframes`. Events:
`{"type":"start","batchId","folder", "folderSlug","sub?","total"}` → per file
`{"type":"file-start","file","index","total"}` and `{"type":"file-end","result": BatchResult}`
(`{file, fileSlug, runId, ok, exitCode, durationMs, stdout, stderr, truncated, killed, timedOut, figures, figureUrls, stdoutBytes, stderrBytes, interpreter?, language?}`) →
`{"type":"end","totalMs", "passCount","failCount","stopped","results"}`. Stop via `/api/stop` with the batchId. The
client consumes `start`/`file-start` to drive the batch dialog's progress bar, "Running file N of M" counter and wrapped
per-file log; the dialog can be dismissed mid-batch (the stream keeps flowing) and re-opened by triggering Run All
again.

### `GET /api/run-journal?limit=N` — the structured run-metadata reader

Every finished run (single + batch) appends one JSON line to `<project>/.praxam/runs.jsonl` — file, language,
interpreter, exit code, duration, timeout/stop flags, output byte counts, figure count, app version — and this route
serves the newest-last lines for the active project: `?limit` clamped 1–2000 (default 200) → `{ ok, entries, count }`
(torn/hand-edited rows already dropped by the reader). Awaits `restoreActiveProjectRoot()` first, the same contract as
the per-project outputs.

### `POST /api/run-input` · `POST /api/stop`

- **run-input**: body `{runId, text}` → writes (with `\n`) + re-arms the timeout → `{ok, wrote}`; or
  `{runId, eof: true}` → closes stdin → `{ok, eof: true}`. Errors: 400; **404** `"No running process with that runId."`;
  **409** `"This run was not started in interactive mode — its stdin is already closed."`.
- **stop**: body `{runId}` → SIGTERM now, **SIGKILL after 1,500 ms** if still alive; marks `stopRequested` so
  `end.killed` is true even when Python exits 0 through atexit → `{ok, runId, signal: "SIGTERM"}` (404 unknown; 500
  failure).

### `POST /api/console` — the persistent Python kernel

Session = long-lived `python -u kernel.py` (the kernel source is embedded in `src/lib/console-kernel.ts`, written once
per process). JSON-lines over stdio; all submissions exec in ONE shared `__console__` namespace, so state persists
across submissions. Sessions live on `globalThis.__praxam_console_registry__`: **max 3 sessions**, idle TTL **20 min**.
Kernel magics: `%time %timeit %timeit-lite %who %whos %reset %history %help %magic %tasks` and cell
`%%time %%timeit %%capture`; eval falls back to exec on SyntaxError; `input()` raises a friendly error. Figures land in
`RUN_TMP_ROOT/<sessionId>` (served by `/api/figure`). The CLIENT persists the visible scrollback
(`lib/console-scrollback.ts`, localStorage `<prefix>.console.scrollback`: the capped In[N]/Out[N] entries + the kernel
session id + the mirrored submission counter) and restores it after a reload — when the status ping re-adopts the
still-alive kernel, the In[N] numbering continues instead of restarting; the panel's Clear button drops the persisted
copy.

| Action      | Body                                                                          | Response                                                                                                                                                                                                                                                                                                                                                                                                                                     |
|-------------|-------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `start`     | `{action, cwd?\|folder?, interpreter?}`                                       | `{ok, id, interpreter}`                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `restart`   | `{action, id?, cwd?\|folder?, interpreter?}`                                  | kills the old, `{ok, id, interpreter, restarted: true}`                                                                                                                                                                                                                                                                                                                                                                                      |
| `status`    | `{action, id}`                                                                | `{ok, alive}`                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `stop`      | `{action, id}`                                                                | `{ok}`                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `interrupt` | `{action, id}`                                                                | SIGINT → `{ok, interrupted: busy}` (410 when ended)                                                                                                                                                                                                                                                                                                                                                                                          |
| `inspect`   | `{action, id\|session, expr?, deep?}`                                         | `{ok, vars: [...]}` or `{ok, var: {..., children?}}` (`deep` clamped to 0–5, ≤20 children; 409 busy; 410 dead)                                                                                                                                                                                                                                                                                                                               |
| `tasks`     | `{action, id\|session}`                                                       | `{ok, tasks: [{id, name, state, awaiting?, stack?}]}`                                                                                                                                                                                                                                                                                                                                                                                        |
| `exec`      | `{action, id, code, mode?: eval\|exec, timeoutSeconds?}` (default 60 s, ≤600) | **SSE**: `start`/`stdout`/`stderr`/`figure`/`end {ok, error, died, figures, variables, runId, submission}` + a minimal terminator `{"type":"end","ok"}`. The watchdog kills the whole session at timeout (`[console] submission exceeded N s — the session was killed`). Client disconnect **detaches only** — the kernel keeps running (persistence is the point).                                                                          |
| unknown     |                                                                               | 400 `"Unknown action. Use start                                                                                                                                                                                                                                                                                                                                     \| exec \| inspect \| tasks \| interrupt \| restart \| status \| stop."` |

### `POST /api/console/variable` — the variable grid bridge

Body `{id | session, expr`* (a guarded dotted/index path — never executed code), `rowCap?` (clamp 1–2,000, default
2,000), `colCap?` (clamp 1–100, default 100)`}`. One kernel round-trip (`mode: griddata`) →
`{ ok, kind, columns, rows, totalRows, totalCols, expr, rowCap, colCap }` where kind ∈ dataframe / series / matrix /
array / dict-of-lists / dict / list-of-dicts / list-of-lists / list. Errors: 400; 409 busy; 410 dead; **422** kernel
error / not table-like; **413** payload > 4,000,000 chars; 500 watchdog kill.

### `POST /api/debug` — pdb over SSE

Two POST shapes: **start**
`{folder, file, breakpoints?: number[] (positive ints), stdin?, interpreter?, watch?: string[]}` opens the SSE session
(`sessionId` = randomUUID; spawns `<interpreter> -u -m pdb <absPath>`); **control**
`{sessionId, command: "continue"|"next"|"step"|"return"|"quit"}` or `{sessionId, frame}` (bottom-up stack index) or
`{sessionId, watch: [...]}` (JSON, 200/400/404 `"Unknown or finished debug session."`/409 not stopped or mid-capture).

SSE events: `start {sessionId, interpreter, folder, file, breakpoints}` · `stdout`/ `stderr` (raw pdb + script output) ·
`stopped {sessionId, line, frame, file, locals, stack?: [{index, function, file, line, current}], currentFrame?, watches?: [{expression, value?|error?}]}` —
the drive loop parks at every stop (does NOT auto-continue); `p locals()`, `w`, and the watches are captured per stop;
Windows pdb path-lowercasing is undone via `realpathSync.native` (cache ≤1,024) · `frame` (after a frame-selection
POST) · `resumed {sessionId, command}` · `timeout` · `error` · `end {exitCode, killed}`. Caps: idle **5 min**
(auto-quit), total **10 min**, **MAX_STOPS 1000**, pending-output tail ≤ 1,000,000 chars, watches ≤ 32 entries × 200
chars (strings only, newlines flattened, deduped). Client editor breakpoints travel as the start POST's `breakpoints`
array (the editor dispatches `praxam:breakpoints-changed`; the Diagnostics panel forwards).

### `POST /api/debug/node`

The EXPERIMENTAL "Debug With Node" launcher — a launcher, not a debugger: spawns `node --inspect-brk=0 <absPath>` (port 0 = auto-pick; argv-array; POSIX children detached in their own process group), captures node's `Debugger listening on ws://…` banner from a 4 KB accumulated stderr/stdout tail and hands the client the WebSocket URL for Chrome DevTools (`chrome://inspect`); no CDP is spoken here. Trust-gated on every action (403 for an explicitly restricted workspace). Actions: `start {folder*, file*}` — slug-resolved `anyKind` (404 outside the scripts root), `.js/.mjs/.cjs` only (400), ONE session at a time (a new start kills the old), ≤5 s banner wait → `{ ok, wsUrl, pid, file }` or 504 with the banner tail; `stop` → kills the process group → `{ ok }`; `status` → `{ ok, running, wsUrl?, pid?, file? }`. Client abort mid-start kills the child. 400 invalid JSON / missing slugs / unknown action.

### `POST /api/time-travel` · `POST /api/profile` · `POST /api/line-profile`

- **time-travel**: body `{folder, file, code?, interpreter?, maxEvents?}` (default 3,000, hard cap 50,000). One
  `python -u -c <recorder>` child (60 s → 408): a stdout `_Capture` object + a `sys.settrace` tracer filtered to the
  target file; events `{line, event: line|call|return|exception, locals: {name: repr ≤80 chars}}` (first 64 names,
  underscore-prefixed skipped); each stdout write becomes a delta `{afterEvent, text}` →
  `{ ok, error?, fileName, totalEvents, capped, stdout: [{afterEvent, text}], events }`. An infra failure returns
  `ok: false` bare; a script exception returns `ok: false` **with the full trace** (that is the interesting part).
- **profile**: body `{folder, file, stdin?, interpreter?}` — cProfile around the exec, `pstats` dumped into the run tmp
  dir + top-40 `print_stats` parsed by regex →
  `{ ok, lines: [{ncalls, tottime, percall_tot, cumtime, percall_cum, location}], stdout, stderr, pstatsUrl?, durationMs }`.
  Timeout 120 s.
- **line-profile**: body `{folder, file, code?, mode?: line|memory|both (default line), interpreter?}` (60 s → 408).
  Line mode credits `perf_counter` deltas to the last executed line →
  `{ ok, lines: Record<lineNo, µs>, slowest: [{line, us, text}] (top 15), totalUs }`; memory mode uses tracemalloc
  snapshots grouped by the deepest user-file frame (enclosing function derived from the script's own AST) →
  `memory: [{func, bytes, count}] (top 20)`.

### `POST /api/test` · `POST /api/test/collect` · `POST /api/hypothesis-run`

- **test**: body `{interpreter?, folder?, file?, nodeid?, nodeids?}` — discovery via `src/lib/test-scope.ts`
  (`test_*.py`/`*_test.py`). Runs `python -m pytest <targets> -v --tb=line -p no:cacheprovider`; per-file timeout **60
  s** (timed-out entries flip to failed), overall cap **8 min**, max **400** entries, ≤40 nodeids (each validated
  against the discovered scope — a foreign id → 400). No pytest → the file executes directly as one whole-file test →
  `{ ok, total, passed, failed, errors, skipped, durationMs, usedPytest, files: [...], tests: [{name: "file.py::test_id", status, message? ≤300 chars, folder?, file?, line?}], raw? }`.
- **test/collect**: body `{interpreter?, folder?, file?}` — one `pytest --collect-only -q` run (45 s, ≤600 entries) →
  `{ ok, available, collectedAt, durationMs, count, files, tests: [{name, nodeid, folder, folderName, file, fileSlug}], error? }`
  (`available: false` when pytest is missing — the client skips silently).
- **hypothesis-run**: body `{folder, file, code?, testName?, interpreter?}` — probes `import hypothesis` (15 s;
  missing → `{ok: false, missing: "hypothesis", hint: "pip install hypothesis"}`), runs
  `-m pytest <target> --hypothesis-show-statistics -q -p no:cacheprovider [-k testName]` (120 s → 408) →
  `{ ok, passed, failed, errors, shrinks: [{step, repr, explanation?}] (every "Falsifying example"/"Failing test case" block), statistics?: string, stdout (≤200,000 chars) }`.

### `POST /api/watch` · `POST /api/watch-dir` (SSE)

- **watch** (one file): body `{folder, file}`. Events: `{"type":"watching"}` immediately;
  `{"type":"changed","folder","file"}` **debounced 500 ms** (`change` and `rename`; renames re-arm the watcher for inode
  replacement); `{"type":"error","message"}`; `{"type":"timeout"}` after **5 minutes**, then the stream closes.
- **watch-dir** (the project tree): no body. `fs.watch(getScriptsRoot(), {recursive: true})` (fallback: per-subdirectory
  watchers when the platform lacks recursive). Events: `watching` → `changed` **debounced 800 ms** → `timeout` after
  **10 minutes** (the client reconnects). Every watcher callback also calls `invalidateFoldersCache()` so the next
  `/api/folders` is fresh.

### `POST /api/term` · `GET /api/term/stream?id=` — the terminal

**No PTY by design** — the client renders its own prompt line, keeping the feature dependency-free and working under
both the Node and Bun standalone servers (same local trust level as `/api/run`). Registry: max **4 sessions**, TTL **30
min**, backlog capped **200,000 chars** (FIFO trim).

| Action | Body                                                  | Response                                                                                                                                                                                                                                                                                    |
|--------|-------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| start  | `{action?: "start", kind: "shell"\|"python", cwd?}`   | `{ok, id, kind, cwd, shell}` — shell: `cmd.exe /Q` (win, label "cmd") or `$SHELL`/`/bin/sh`; python: `<interpreter> -i`. POSIX children spawn **detached** (own process group); shell sessions get `trap 'true' INT` on stdin so group Ctrl+C kills the foreground child but not the shell. |
| write  | `{action: "write", id, input}`                        | `{ok}` — client-side echo (no pty echo). 404/409/400/500.                                                                                                                                                                                                                                   |
| clear  | `{action: "clear", id}`                               | `{ok}` — wipes the server backlog so the SSE replay matches the cleared scrollback (Ctrl+L).                                                                                                                                                                                                |
| signal | `{action: "signal", id, signal: "SIGINT"\|"SIGTERM"}` | `{ok, signal}` — **group-wide** `process.kill(-pid, sig)` (real Ctrl+C semantics: shell + foreground child both signaled, the session survives).                                                                                                                                            |
| kill   | `{action: "kill", id}`                                | `{ok}` (SIGTERM to the group).                                                                                                                                                                                                                                                              |
| exec   | `{action: "exec", cmd, cwd?}`                         | one-shot SSE: `{"out"}` chunks (stdout+stderr merged), `{"error"}`, `{"exit": code, durationMs}` — `cmd /c` / `sh -c`, detached POSIX, hard cap **12 min**.                                                                                                                                 |
| list   | `{action: "list"}`                                    | `{sessions: [{id, kind, cwd, shell, closed, exitCode, createdAt}]}` — session-restore validation.                                                                                                                                                                                           |

**`GET /api/term/stream?id=`** attaches an SSE reader: replays the backlog as `{"out"}` events, then live chunks;
`{"exit": code}` final; **comment heartbeat every 20 s** so proxies don't idle; disconnect/re-attach any time (the
kernel keeps running). 404 unknown id.

### `GET+POST /api/tasks` — the task runner panel

- **GET `?folder=`** — scans the folder root + 2 nested levels (max 120 dirs, skipping
  `node_modules .git .venv venv __pycache__ dist build .next .tox .mypy_cache .pytest_cache target out coverage .praxam`)
  for: `package.json` scripts (source "npm"), Makefile column-0 targets (source "make"), justfile recipes (source
  "just"), pyproject `[project.scripts]` (source "package") + `[tool.praxam.tasks]` flat entries (source "pyproject") →
  `{ ok, tasks: [{id: "<source>:<name>[@<rel>]", name, source, command, cwd?}], roots: {hasPackage, hasMake, hasJust, hasPyproject} }`
  (max 300 tasks).
- **POST `{folder, command` (≤8,000 chars)`, cwd?}`** → SSE `{"kind":"out","text"}` chunks
    + final `{"kind":"exit","code"}`; caps: **300 s** timeout (killed with a marker line), **2 MB** streamed output (at
      cap: a marker line + SIGKILL of the group).

### `POST /api/agent-plan`

Body `{task`* (trimmed ≤2,000 chars)`, folder`* (slug), `maxFiles?` (clamp 5–200, default 60), `provider?}`; body-size
guard 5 MB (413). Resolves the folder, builds the plannable manifest (text files, depth ≤8, capped), grounds the model
with the first **8** files (`.py .js .mjs .cjs .ts .md .markdown`, ≤20 KB each, containment-guarded), calls the shared
chat-completion layer with a strict-JSON system prompt, and normalizes the plan (≤12 steps, ≤20 edits; per-field caps) →
`{ folder, steps: [{title, detail}], edits: [{path, action: modify|create, description, original, proposed}], notes, manifestCount, groundedCount, droppedEdits }`.
The AI never writes files — the client applies approved edits via `/api/file-write` after drift-checking `original`.

(get-api-health-get-api-stats)=

### `GET /api/health` · `GET /api/stats`

- **health** (token-exempt, never rate-limited): `{ ok: true, scriptsRootReadable: boolean, uptimeSec: number }`.
- **stats** `?runId=`: Linux-only `/proc/<pid>/stat` telemetry for a running child →
  `{ ok, cpuPercent (0.1 precision, 100 Hz ticks vs the last sample), rssMb (pages × 4,096), pid, running, hint? }`;
  non-Linux → zeros with a hint.

## Code intelligence

Rate class **other (600/min)** for everything here. The 7 `/api/lsp/*` routes are documented in the Pyright sidecar
section of {doc}`architecture-reference`.

### `POST /api/lint`

Body `{ folder`* (slug)`, file`* (slug)`, interpreter?, content? }`. Lint one Python file (ruff preferred, pyflakes
fallback) — or, with `content`, the **unsaved buffer** (piped to `ruff check --stdin-filename <absPath> ... -`; pyflakes
has no stdin mode → empty result).

Invocation chain (first success wins): standalone `ruff check --output-format=concise --no-cache <absPath>` (binary
probed once per process) → `<interpreter> -m ruff check ...` → `<interpreter> -m pyflakes <absPath>` (only when stderr
says "No module named ruff"). Timeout 30 s. Concise lines parse to `{line, col, code, message}` (fixable `[*]` prefixes
stripped; pyflakes rows get `code: "PYF"`; **no severity field** — clients apply the `/^(E9|F7|F8)/` heuristic). Cache:
`globalThis.__lintCache`, 50 files, mtime+size validated, disk mode only. Response:
`{ ok, linter: ruff|pyflakes|none, diagnostics, raw }`; `linter: "none"` adds
`hint: "Install ruff (pip install ruff) for linting."`. 400/404 as usual.

### `POST /api/typecheck`

Body `{ folder`*, `file`*,
`interpreter?, profile?: loose|standard|strict (default standard), columns?: boolean (default true), inlays?: boolean (default false), daemon?: boolean (default false) }`.
Runs mypy: base flags `--no-error-summary --no-color-output` (+ `--show-column-numbers` when `columns`); loose adds
`--ignore-missing-imports`, strict adds `--strict`; `daemon` tries `mypy.dmypy run` first and silently falls back to
plain `mypy`. Timeout 120 s. Response
`{ ok, diagnostics: [{line, col, severity: error|warning|note, message}], raw, profile, daemon, inlays?: [{line, col, endCol?, label, kind: type|return}], symbolTypes?: [{name, line, type}] }` —
inlays parse `Revealed type is "..."` notes. mypy missing → 200 with empty diagnostics +
`hint: "Install mypy (pip install mypy) for type checking."`.

### `POST /api/format`

Body
`{ folder, file, content?, interpreter?, settings? (the FormatPostSettings block, merged over defaults), mode?: "organize", organizeImports? }`.
Three Python modes: notebook-cell (`content`, no slugs — ruff/black on stdin), in-memory (`content` + slugs —
`ruff format --stdin-filename <absPath> -` so pyproject resolves, else black stdin, else the built-in), disk (in-place
`ruff format`, read-back, post-processors, write-back). **Organize-imports mode** (Python only):
`ruff check --select I --fix [--stdin-filename <f>]` — ruff absent → **503**; output verbatim, no post-passes.

Non-Python kinds dispatch to the real binaries first (`formatterToolForKind`): **go → gofmt; ruby → rubocop;
javascript/typescript/json/css/html/markdown/yaml → prettier** (probed 60 s TTL, 4 s probe timeout, 30 s format timeout;
Windows `.cmd` retried via `%ComSpec%`; source over stdin), falling back to the built-in offline engine
`formatAnySource` (the same 37 kinds). Unknown kind → 400. Response:
`{ ok, formatted, content (mirror), changed, formatter: ruff|black|builtin|gofmt| rubocop|prettier|<bin>, fallback? }`;
every successful path runs `applyFormatPostProcessors` with the traveling settings (quote style, trim, collapse, line
endings, per-language options). Disk mode rewrites the file in place.

### `POST /api/fix-all`

Body `{ folder`*, `file`*, `interpreter? }`. Two `<interpreter> -m ruff check` passes — before-count, then
`check --fix --unsafe-fixes` (rewrites the file on disk) — →
`{ ok, fixed: <before − remaining>, remaining: Diagnostic[] }`. ruff absent → 200
`{ ok: false, error: "ruff not installed" }`. Timeout 30 s.

### `GET /api/ast` · `GET /api/disasm`

- **ast**: query `folder`*, `file`*, `code?` (buffer ≤1 MB, staged to a temp file — never inline argv), `interpreter?`.
  Runs a fixed Python snippet (`ast.parse` + end positions, Python 3.8+) →
  `{ ok, fileName, nodes: AstNode[], truncated }` where
  `AstNode = {kind, label, line, col, endLine, endCol, depth, attrs, children}`. Caps: 20,000 nodes, 1 MB code, 10 MB
  output, 60 s. Parse errors return HTTP 200 `{ ok: false, error }` (rendered inline); 400/404/500/504 otherwise.
- **disasm**: query `folder`*, `file`*, `symbol?` (disassemble only that function's code object), `code?`,
  `compareCode?` (a second source → a bytecode diff), `interpreter?`. `compile` + `dis.get_instructions` →
  `{ ok, fileName, source: [{line, text}], bytecode: [{offset, line, opname, arg}], diff?: [{offset, opname, arg, changed, before?}], truncated? }`.
  Caps: 1 MB per source, 10 MB output, 5,000 bytecode rows, 20,000 source rows, 60 s.

### `GET /api/hierarchy?name=<symbol>&kind=call|type[&refresh=1]` — the call & type hierarchy data

One FIXED Python snippet (the `/api/ast` trust model — never user-supplied code) walks the project's `.py` files —
bounded: 200 files, 1 MB each, dot-dirs skipped — collecting def/class rows (+bases) and call rows; the pure tree
building (callers/callees, base chains, ambiguity handling) lives in `src/lib/hierarchy-views.ts`. The walk is cached
per scripts root for 15 s; `?refresh=1` forces a re-walk, and stale caches for other roots drop once past the TTL. →
`{ ok, found: false, kind }` when the symbol has no view, else `{ ok, found: true, kind, view }`. Errors: 400
missing/invalid `name`. Trust-gated: an explicitly restricted workspace gets a 403 before Python spawns.

### `GET /api/rename-preview` · `POST /api/refactor`

- **rename-preview**: query `name`* (`/^[A-Za-z_][A-Za-z0-9_]*$/`). A server-side whole-project scan using the SAME pure
  matcher as the client apply (`findSymbolOccurrences`, whole-word, comment/string/def-site classification) — so the
  preview equals the apply set. Caps: 400 files, 400 occurrences/file (`truncated`), 2 MB/file. →
  `{ ok, name, files: [{folder, folderSlug, file, fileSlug, path, isPython, occurrences: [{line, col, start, end, snippet, context, defSite}]}], totalOccurrences, truncated }`.
- **refactor**: body `{ folder`*, `file`*, `code?` (≤1 MB), `transform`*, `params? (JSON ≤64 KB)`, interpreter? }
  `. The palette (from `src/lib/refactor-ops.ts`): `organize_imports` · `inline_variable` (needsSymbol) · `
  inline_function` (needsSymbol) · `move_symbol` (needsSymbol+needsTarget) · `change_signature` (needsArgs) · `
  loop_to_comprehension` · `comprehension_to_loop` · `convert_loop` (alias). Params: `{ name?, line? (1-based, nearest
  match), target?, newArgs?: [{name, default?}], importsStyle? }`. A fixed Python engine (stdlib `ast` + `ast.unparse
  `, Python 3.9+) rewrites the source; output is compile-guarded. → success `{ ok, code, edits: [{description}],
  newFiles?: [{path, content}] }` (move_symbol's new module + rewritten siblings); failure `{ ok: false, error }` (HTTP
  200 for unknown transform / safety refusals). No disk writes — the client applies the returned code. 400/404/500/504.

### `GET+POST /api/spell`

- **GET** → `{ ok, ignored: [{word, addedAt}], dicts: [...] }` (the `public/dict/*.txt` basenames: english, spanish,
  french, german, italian, portuguese, russian).
- **POST actions**:
    - `check` — body `{ text`* (≤300,000 chars, else 413)
      `, kind?: "markdown" (strips fenced/inline code, URLs, link targets, `$…$
      ` math), dict?: "auto"|explicit, hint?: file-language hint }` →
      `{ ok, dict, misspelled: [{word, line, col}], ignoredCount }`. Auto-detection is a stopword fingerprint (~30
      words/language with fractional weights); Cyrillic-majority → Russian; ambiguous → English.
    - `suggest` — `{ word, limit? (1–8, default 3), dict? }` → `{ ok, dict, suggestions }` (bounded Levenshtein ≤2,
      distance-1 tier first).
    - `ignore` / `remove` / `clear` — the project dictionary CRUD at `<scriptsRoot>/.praxam/spell-ignore.json` (legacy
      bare arrays read with `addedAt: null`; every POST restores the active-project pointer first).
- Tokenizer: letter runs + internal apostrophes; skips digit-bearing tokens, MixedCase/camelCase, ALL-CAPS ≤5 chars;
  handles possessives and elisions (`l'homme`).

### `GET /api/docstring-coverage`

Query `folder`* (slug), `interpreter?`. One Python invocation (60 s) walking every `.py` recursively
(dot-dirs/node_modules/`__pycache__` pruned): "documented" = a public function/method/class (no leading `_`; dunders and
lambdas skipped) with a non-empty docstring. Caps: 500 files, 500 missing. →
`{ ok, files: [{file, total, documented, pct, missing: [{name, kind, line}], error?}], overall: {total, documented, pct} }`.

### `GET /api/full-text-search` · `GET /api/project-symbols`

- **full-text-search**: query `q`* (lowercased), `limit?` (default 50, clamp 1–100), `folder?` (slug scope), `sub?`
  (sanitized). Case-insensitive substring match over every text file; nested files resolve through the path-encoded
  slug. Hit shape (the `ReferenceHit` shared with the LSP): `{ folder, folderSlug, file, fileSlug, line, snippet }` (2–3
  lines of context) → `{ query, hits, folderScope?, subScope? }`.
- **project-symbols**: query `query?` (default ""), `limit?` (default 120, clamp 1–300). Walks every folder, reads each
  file fresh (≤1 MB), parses with the regex `parsePythonSymbols`, returns function/class/method symbols matching the
  (insensitive) query →
  `{ ok, total, symbols: [{folder, folderName, file, fileSlug, name, type, line, args?, docstring?}] }`.

### `GET/POST/DELETE /api/snippets` · `GET /api/templates`

- **snippets** — storage `~/.praxam-snippets.json` (machine-scoped; atomic tmp+rename writes): GET
  `{ snippets: [{name, content, tags?, createdAt, updatedAt}] }`; POST `{ name`*, `content`*, `tags? }` upserts by exact
  name → `{ ok, snippet }`; DELETE `?name=` → `{ ok, deleted }`.
- **templates** — the static in-route array: `{ templates: [{id, name, description, content}] }` — 15 starter scripts
  (empty, plotting, data-analysis, unit-test, cells, cli, dataclass, async, sqlite, logging, decorators, generators,
  retry, typing, files). The richer template-picker manifest (61 entries across 8 file kinds, from
  `src/data/templates-manifest.json`) feeds the dialog client-side.

### `GET/POST /api/notes` · `GET /api/todos`

- **notes** — per-script notes at `<scriptsRoot>/.praxam/notes.json` (`Record<"folder/file", string>`, atomic writes;
  the client mirrors to localStorage for instant loads): GET `?folder=&file=` → `{ notes, folder, file }`; POST
  `{ folder, file, notes`* (≤100,000 chars, else 413)`, }` — an empty string deletes the key.
- **todos** — no params. Scans every folder's TEXT files (kinds image/video/audio/pdf/
  csv/spreadsheet/sqlite/ipynb/other skipped) for `/\b(TODO|FIXME|XXX|HACK)\b[:\s]*(.*)/` →
  `{ ok, total, todos: [{folder, folderName, file, fileSlug, line, tag, text (≤200 chars), kind}] }` (≤1 MB/file, ≤500
  results). Read-only.

### `POST /api/validate-config` · `GET+PATCH /api/bytes` · `POST /api/convert` · `POST /api/audit`

- **validate-config**: body `{ content`* (≤1,000,000 chars)`, format: yaml|toml|ini|json }` — runs the real parser in a
  fixed Python snippet (PyYAML / tomllib / configparser strict / json) → `{ ok, issues: [{message, line?}] }`. Timeout
  10 s.
- **bytes** (the hex editor): GET `?folder=&file=&offset?&length?` (chunk ≤64 KB, whole file ≤50 MB) →
  `{ ok, bytes (base64), offset, totalSize, fileName }`; PATCH `{ folder, file, offset`*`, bytes`* (base64 ≤64 KB,
  round-trip-validated) }` — a read-modify-write splice → `{ ok, written }`. All responses `Cache-Control: no-store`.
- **convert**: body `{ content`* (≤2,000,000 chars)`, from: json|yaml|csv|toml, to: same set }` — fixed Python
  conversion (csv→list-of-dicts; `csv→csv` refused) → `{ ok, output }`. Timeout 15 s.
- **audit**: body `{ folder`*, `interpreter? }` — dependency vulnerability audit via `pip-audit --format json`
  (per-folder venv python preferred, then the configured interpreter; 60 s) →
  `{ ok, vulnerabilities: [{name, version, fixVersion, id, description}], count, interpreter, fromVenv, tried, raw? }`;
  pip-audit missing → 200 `{ ok: false, ..., hint: "pip-audit is not installed..." }`.

### `GET /api/doc-inventory`

Query `folder`* (slug). The pure inventory behind Docstring Studio's "Generate README section": walks the folder for `.py` files (dot-dirs, node_modules, `__pycache__`, venv pruned; ≤300 modules; each ≤256 KB, NUL-byte binaries skipped), runs the SHARED pure parser (`lib/doc-inventory.ts`, the same module the unit tests exercise) and returns every module's public surface — docstring, functions with params + line refs, classes + methods, `__all__` exports. No AI, no Python process — pure text extraction. The folder's existing `README.md` content rides along (`readme: string | null`) so the client can offer append-vs-replace through the ordinary `/api/file-write`. → `{ ok, inventory, modulesSeen, readme }` with `inventory = { modules: […], totals: {modules, functions, classes, exports} }`. Errors: 400 missing/invalid folder slug; 404 not a directory.

### `POST /api/lsp/code-actions`

Body `{ folder*, file* (slugs — `.py` strict for python, anyKind for go/ts/rust, same traversal-guarded resolver), content* (the CURRENT buffer — the doc is synced to it first), line*, col* (1-based; a selection widens via `endLine?`/`endCol?`, which default to the start = the caret), diagnostics? (the client's already-rendered rows — servers return more precise fixes when the context carries them), lspOff? }`. The language gate picks EXACTLY ONE manager (python → Pyright, interpreter-bound; go/ts/rust → the generic sidecar; `lspOff` ids: python, go, typescript, rust, javascriptTypescript). → `{ ok, available, actions: [{ title, kind?, edit: [{ startLine, startCharacter, endLine, endCharacter, newText }], isPreferred? }] }` — edits target the CURRENT document only; a fix living in other files drops rather than half-applies. `available: false` (server off/unusable) answers `actions: []`. Errors: 400 invalid JSON / bad slugs / non-1-based line/col / missing content / "File type has no language server."

### `POST /api/lsp/definition`

Body `{ folder*, file* (slugs), content* (the live buffer), line*, col* (1-based), interpreter? (the pyright hint), lspOff? }` — true go-to-definition (F12). The owning manager's `textDocument/definition` maps through `mapDefinition` → `{ ok, available, targets, externalCount }` where `targets: [{ folderName, fileName, folderSlug, fileSlug, line, col }]` are in-project, 1-based definition sites ready for the guarded-select-file + jump-to-line flow, and `externalCount` counts locations that resolved OUTSIDE the project (stdlib, site-packages — the UI says "definition is in numpy" instead of jumping nowhere). `available: false` (off/unusable server) → `targets: [], externalCount: 0`. Errors: 400 invalid JSON / bad slugs ("File not found inside python_scripts/.") / non-1-based position / missing content / no language server.

### `POST /api/lsp/hover`

Body `{ folder*, file* (slugs), content* (the CURRENT buffer — unsaved edits included; the route force-syncs the document to that text BEFORE the hover, so the answer always reflects what the user sees), line*, col* (1-based — the app's convention; the manager converts to LSP's 0-based), interpreter?, lspOff? }`. → `{ ok, available, hover: { title, body? } | null }` — `hover: null` means "nothing known here"; the caller keeps the regex-symbol hover card it already rendered. The language gate: python → the interpreter-bound Pyright manager; go/ts/rust → the generic sidecar; a disabled group answers `available: false` and spawns nothing. Errors: 400 invalid JSON / bad slugs / non-1-based line/col / missing content / "File type has no language server."

### `POST /api/lsp/references`

Body `{ folder*, file* (slugs), content*, line*, col* (1-based), interpreter?, lspOff? }` — semantic find-references (⇧F12). Rows are the SAME `ReferenceHit` shape `/api/full-text-search` feeds the peek-references popup and the Find Usages dialog, so LSP and text-search results render identically. The pyright branch answers `{ ok, available, hits: [{ folder, folderSlug, file, fileSlug, line, snippet }] }` — each row enriched with its line's text through the bounded snippet reader (files >2 MB skipped, snippets trimmed to 200 chars); the sidecar branch — and the off fallback — answer the same rows under the key `references` (both spellings are live in the code). `available: false` → an empty list. Errors: 400 invalid JSON / bad slugs / non-1-based position / missing content / no language server.

### `POST /api/lsp/rename`

Two-phase semantic project-wide rename (F2). Body `{ folder*, file* (slugs), content*, line*, col* (1-based), interpreter?, lspOff? }`; phase 2 adds `mode: "apply"` + `newName`*. **Phase 1 (prepare):** `prepareRename` → `{ ok, available, supported, placeholder?, line?, col?, endCol? }` — `supported: false` (not renameable / nothing in-project changed) sends the client to the word-boundary rename fallback. **Phase 2 (apply):** `newName` must match `/^[A-Za-z_][A-Za-z0-9_]*$/` (400); the WorkspaceEdit maps to the rename-preview dialog's exact rows → `{ ok, available, supported, source: "pyright" (the fixed literal the route stamps), name, files: [{ folder, folderSlug, file, fileSlug, path (the `/api/file-write` fileName — nested files work), isPython, occurrences: [{ line, col, endCol, snippet, context: "code", defSite }] }], totalOccurrences }` — EXACT (line, col, endCol) edits, no word matching; the client applies them with `applyExactRenames`. Errors: 400 as the sibling LSP routes.

### `GET+POST /api/lsp/semantic-tokens`

POST body `{ folder*, file* (slugs), content? (the live buffer), lspOff? }`; GET params `folder`, `file`, `lspOff` (comma-separated ids) — GET carries no buffer, so the synced buffer / disk text stands. Proxies `textDocument/semanticTokens/full` through the owning manager and returns the RAW arrays untouched by design: `{ ok, available, tokens: { data: number[] } | null, legend: string[] }` — `data` is the server's five-int-per-token encoding, `legend` the frozen 22-entry token-type list this client pairs with every answer; `tokens: null` = the server supports or answered none. Editor highlighting is deliberately NOT wired — the route is the extension point for a future semantic highlighter. Buffer freshness: pyright falls back to the disk text; an untracked sidecar document without `content` also reads disk. Errors: 400 invalid JSON / bad slugs / no language server.

### `GET+POST /api/lsp/symbols`

POST body `{ folder*, file* (slugs), content?, lspOff? }`; GET params `folder`, `file`, `lspOff` (CSV). The manager's `textDocument/documentSymbol` answer (nested DocumentSymbol[] OR the legacy SymbolInformation[]) maps to ONE flat 1-based list — `{ name, kind (the raw LSP SymbolKind number: 5=Class, 12=Function, …), line, character (the full-range start), selectionLine, selectionCharacter (the jump target), detail? }` → `{ ok, available, symbols }`. Extension point: the goto-symbol palette still reads its regex outline; LSP-grade consumers call this route (`use-pyright-lsp` exposes the fetched rows as `documentSymbols` state so the palette can adopt them without a new surface). Buffer freshness follows the diagnostics rules (synced buffer, else disk). Errors: 400 invalid JSON / bad slugs / "File type has no language server."; `available: false` answers `symbols: []`.

### `POST /api/lsp/warm`

Body OPTIONAL — `{ lspOff?: string[] }`; an absent body / non-JSON warms everything (the historical default); disabled groups are skipped. Warm background start: ensures (or verifies) the Pyright sidecar AND every generic sidecar (gopls / tsserver / rust-analyzer) WITHOUT opening any document, so the first real file syncs against an already-warm server instead of paying the spawn + index cost — the editor fires it once at app load. Every ensure is best-effort: a refused warm (no interpreter found, crash backoff) is a normal `{ ok: true, state: "unavailable" | "failed" }` answer, never an error — the on-demand path retries anyway. → `{ ok, …<pyright status: state, ready, available, reason, serverVersion, pythonPath, generation, restarts, startedAt, processAlive>, servers: [{ id, …sidecar status }] }`. Side effects: language-server child processes spawn early.

## Data, media, AI & platform

AI routes are rate class **ai (40/min)**; everything else here is **other (600/min)**.

### `GET /api/data-file`

Query `folder`* (slug) + **exactly one of** `name` (legacy plain filename, folder-root only, no `/`) or `file`
(base64url slug of the relative path — the preferred nested form); optional `download=1`.

- **download=1** → raw bytes as an attachment (per-ext content types: `.csv` → `text/csv; charset=utf-8`, `.tsv` →
  tab-separated, `.jsonl` → `application/x-ndjson`, parquet/feather/db/sqlite/pkl/npz/npy/xlsx/h5 → their MIME or
  octet-stream).
- **Text preview** (ext ∈ csv/tsv/json/jsonl/txt/md/yaml/yml/toml/py) →
  `{ ok, name, ext, size, text, truncated, contentType: "text" }` — text capped at **200,000 chars**.
- **Binary** → `{ ok, name, ext, size, contentType: "binary", mimeType, dataUrl? }` — a base64 `dataUrl` is included
  only for png/jpg/jpeg/gif/webp/svg.

Errors: 400 (missing/invalid params, a `/` inside `name`, traversal); 404.

### `GET /api/data-sheet` · `POST /api/data-sheet-write`

- **data-sheet** (tabular preview): query `folder`* + `name|file` (the two addressing forms), `sheet` (≤200 chars),
  `interpreter?`. Formats: `.xlsx`/`.xls` (pandas + openpyxl), `.parquet`/`.feather` (pyarrow) — a fixed Python reader
  (30 s) → `{ ok, name, ext, sheets: [...], sheet, columns, dtypes, rows, totalRows, totalCols, engine }` with caps
  **MAX_ROWS 1,000 / MAX_COLS 200** (`totalCols` is the pre-slice count so the grid editor can detect truncation).
  Errors: 400/404/500; **422** `{error, hint?, missing?}` where `missing` ∈ openpyxl|pyarrow|pandas feeds the one-click
  install card.
- **data-sheet-write** (grid save-back): body `{ folder`*, `file`* (slug ONLY), columns (1–500), rows (≤100,000, each
  row the same length as columns), interpreter? }`. Writable: `.csv`/`.tsv
  ` via a direct Node text writer (RFC-4180 quoting) → `engine: "text"`; `.xlsx`/`.parquet`/`.feather
  ` via a fixed Python writer (60 s). Undo is client-side — the grid calls `/api/local-history/save` before saving.
  Errors: 400/404/500/422.

### `GET+POST /api/duckdb-query` · `GET+POST /api/sqlite-query`

- **duckdb-query** (SQL over parquet/csv/feather): GET `?folder=&file=` → schema inference
  `{ ok, table, columns: [{name, type, sample}], rowCountApprox, engine }`; POST `{ folder, file, sql`*,
  `interpreter? }` → SQL executed **verbatim** through a Python `duckdb` module (pip-installed binary; the table name is
  the sanitized file stem, loaders `read_parquet/read_feather/read_ipc/read_csv_auto`). The user SQL travels on
  **stdin** — never argv or a shell. Caps: 1,000 rows (`truncated`), cell strings ≤200 chars, 60 s timeout (504).
  Errors: 400/404/500/504/**422** — notably `{ ok: false, missing: "duckdb", hint: "pip install duckdb" }`. Read-only
  enforcement: **none** (an in-memory connection; see {doc}`/security`).
- **sqlite-query** (the SQLite workbench): GET `?folder=&file=` (ext db/sqlite/sqlite3/ db3) →
  `{ ok, tables: [{name, type, columns: [{name, type, pk}], rows, fks}], indexes }` (PRAGMA-driven); POST
  `{ folder, file, sql`*, `write?: boolean, interpreter? }` → SELECT → `{ ok, columns, rows, truncated, maxRows: 500 }`;
  writes (only when `write: true` — the UI-gated toggle) → `{ ok, columns: [], rows: [], changes }`. **Read-only by
  default** — the connection opens `file:<path>?mode=ro` so SQLite refuses writes at the C level. Timeout 15 s (504).
  Errors: 400/404/422/500.

### `GET /api/figure/[runId]/[figureName]`

Serves artifacts written into a run temp dir `RUN_TMP_ROOT/<runId>/` — matplotlib figures (png/jpg/jpeg/svg/gif/webp),
animations (mp4/webm), DataFrame HTML captures, csv/json exports. Guards: `runId` matches `/^[A-Za-z0-9_-]+$/`;
`figureName` has no `/`, no `\`, no `..`; `path.relative` containment; must be a real file → 404 `"Figure not found."`
otherwise. Headers: `Cache-Control: public, max-age=3600, immutable`.

### The export family

All POST + JSON; every route resolves the source via `resolveScriptPath(anyKind)` and blocks binary sources with **415**
(`readSourceText` — binary extension or a NUL byte in the first 8 KB). An inline `source` (the live editor buffer) wins
when ≤2 MB.

| Route                      | Body                                                                           | Response                                                                                                                                                                                                                                                                  |
|----------------------------|--------------------------------------------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `/api/export/md`           | `{ folder`*, `file`*, `runId?, stdout?, stderr?, figures?: [names], source? }` | `{ ok, markdown, filename: "<stem>.md" }` — headings + `## Source` (fence language per ext, fence dynamically grown so embedded ``` cannot close it) + Output/stderr sections + `## Figures` with absolute `![name](<origin>/api/figure/…)` URLs                          |
| `/api/export/html`         | same                                                                           | `{ ok, html, filename }` — figures base64-embedded as data URLs (SVG is deliberately base64-inlined so attacker-controlled matplotlib SVG cannot execute `<script>` on open); a mini Python syntax highlighter (only for `.py/.pyw`); inline dark CSS; escaped everywhere |
| `/api/export/ipynb`        | `{ folder, file, runId?, stdout?, stderr?, figures?: [{url, name}], source? }` | `{ ok, notebook, filename }` — `.py` split on `# %%` / `# %% [markdown]` markers into cells; non-Python → one markdown cell; outputs attach to the last code cell (stream stdout/stderr + `display_data` image/png figures); `nbformat: 4.5`                              |
| `/api/export/folder-ipynb` | `{ folder`*, `sub? }`                                                          | `{ ok, notebook, filename }` — every `.py`/`.md` in the folder (or sub scope) as cells, with a title markdown cell                                                                                                                                                        |

The client-side capability gate is `exportCapabilitiesForKind` (`src/lib/export-events.ts`): Python → the full set;
texty kinds → md/html/txt/json/pdf/copy-md/github; binary kinds → github only.

### `POST /api/publish/gallery` — the one-click static gallery

Body `{ folder`* (slug)`, files? (array of file slugs — the subset to publish; default: every text/code file) }`. Walks
the folder tree (dot-entries skipped, subfolders included — a project is a tree, and the file slugs encode the relative
path), renders every text/code file (`.py .js .ts .md .csv .html .css` and friends, capped at 60 files / 512 KB each) as
a line-numbered, syntax-highlighted section, embeds every in-folder image (png/jpg/jpeg/gif/webp/svg — the project's
captured figures, capped at 40 figures / 2 MB each) as base64 data URLs, and composes a single self-contained, read-only
HTML page that needs no server at all → `{ ok, html, filename: "<safeName>-gallery.html" }`. Errors: 400 missing/invalid
folder or `"Nothing publishable in that folder — pick a folder with code, docs or figures."` when nothing qualifies; 500
otherwise. The same `path.relative` containment as every folder route.

### `POST /api/snapshots` — the SHORT-LINK maker of Publish Snapshot

Body `{ name?, payload`* (the encoded `#praxam=` hash payload — plain base64 or the `C`-marked compressed form)` }`. The
server re-validates the payload with the SAME parse the boot side runs (the plain form decodes to the snapshot document;
the compressed form inflates then parses — `lib/snapshot-store.ts`), so a stored snapshot can never redirect into a
boot-time parse error, then stores it once under `~/.praxam/snapshots/<code>.json` (atomic write, 0600, a 500-file LRU)
and answers `{ ok: true, code }`. The share link becomes `<origin>/s/<code>` — the bitly-style short link the share
sheet leads with. Errors: 400 missing/invalid payload; 500 when the disk refuses. Paired with the page-route
`GET /s/<code>` (not under `/api`): loads the stored payload and redirects (302) to `/ide#praxam=<payload>` — the exact
URL shape every full share link uses, so the boot restore runs unchanged; payloads too large for a Location header (~1.8
M chars) answer with a tiny self-replacing interstitial instead, and an unknown code gets a styled 404 that points back
to the app root. Short links live on the machine that published them — the self-contained offline link always remains in
the share sheet as the server-less fallback.

### `GET /api/preview` · `GET /api/preview-stream` (SSE) — the live HTML preview

- **preview**: query `folder`* + `file` (relative path) or `entry` (an alias); subpaths like `web/styles.css` allowed;
  double containment (scripts root AND folder dir). **HTML documents** get: a relative-asset URL rewrite pass (quoted
  `src` on script/img/video/audio/source/track + `href` on link — external/`data:`/`#` untouched; leading `/` =
  folder-root relative; resolved against the document's dir); an injected bootstrap script that opens
  `EventSource("/api/preview-stream?folder=…")`, reloads on `reload` events, and pipes console output + errors to the
  host via `window.parent.postMessage({source: "praxam-preview", …})`; served `text/html; charset=utf-8`, `no-store`.
  **Other extensions** → raw bytes with the MIME map, inline disposition. Intentional rewrite gaps (documented):
  unquoted attributes, `url(…)` in inline styles, `srcset`, `<a href>` navigation.
- **preview-stream**: query `folder`* → SSE. A poll loop every **700 ms** computes a recursive folder digest
  (`relPath:mtimeMs:size`, depth ≤8, dot-entries and node_modules skipped); the first tick is the baseline; a change
  emits one `{"kind":"reload"}` frame. A `: ping` comment heartbeat every **15 s**; a hard lifetime cap of **30 min**
  (the client reconnects).

### `POST /api/http-proxy` — the server-side fetch relay (security-relevant)

Body `{ url`*, `method? (default GET)`, `headers?: [...] | Record`, `body?, timeoutMs?, allowPrivateHosts? }`. The CORS
escape for the API-client workbench. **Host policy — SSRF-guarded by default:** private, loopback, link-local and
CGNAT targets are REFUSED (literal IPs, the loopback names, cloud metadata names, and any hostname that RESOLVES into
the blocked ranges), and the guard re-runs at EVERY redirect hop (a public host that 302s into 169.254.169.254 dies at
the hop; the refusal is a named 403, never a generic 502). The one deliberate escape hatch is the workbench's visible
"local hosts" toggle — `allowPrivateHosts: true` opts the request chain into testing local APIs; it never defaults on.
Non-http(s) schemes → 400, and redirects into them are never followed. Method whitelist GET/POST/PUT/PATCH/DELETE/HEAD/OPTIONS.
Header hygiene: CR/LF stripped (anti-smuggling), empty keys dropped, the hop-by-hop set
(`host, connection, keep-alive, proxy-authenticate, proxy-authorization, te, trailer, transfer-encoding, upgrade, content-length`)
deleted case-insensitively — otherwise outgoing headers are caller-supplied. Limits: timeout clamped 500 ms–60 s
(default 15 s; 504 on abort), response body capped **2 MB** (`truncated`), **max 3 redirects** followed manually (303
always; 301/302 after body-carrying methods → GET with the body dropped), `credentials: "omit"` always. →
`{ ok, status, statusText, headers, bodyText, truncated, sizeBytes, timeMs, redirects, finalUrl }`. Errors 400/502/504.

### The AI family (rate class ai, 40/min; 5 MB body guard → 413)

**Shared machinery** (`src/lib/ai.ts` + `src/lib/ai-shared.ts`): the provider comes from the request body (the client's
Settings → AI selection), sanitized (`kind === "openai"`; baseUrl ≤500 chars; apiKey ≤500; model ≤200; sampling clamped
temperature 0–2/.1, topP 0–1/.05, maxTokens 64–8192/64). **API key resolution order: the inline `provider.apiKey` first;
if empty, the server keyring** `~/.praxam/ai-keys.json` (mode 0600; the client sends an empty key when the user chose
server-side storage — the key never travels to the browser). Endpoint URLs normalize pasted bases to
`/v1/chat/completions`. `AI_REQUEST_LIMITS`: max 50 messages, 8,000 chars/message, 6,000 chars code context, 5 MB body.
Errors classify as `auth | rate_limit | network | timeout | server | bad_request` with a `retryable` flag.

| Route                    | Method     | Contract                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
|--------------------------|------------|-----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
| `/api/ai-chat`           | POST (SSE) | Body `{ messages`*, `context?: {fileName?, code?, folder?, systemPromptOverride?}, contextFiles?: [{path, symbol?, kind?}], provider? }`. Server-side hardening: last 50 messages, each content tail-truncated to 8,000 chars, `context.code` to 6,000; client-sent `system` roles are **dropped** (the server owns the system prompt: grounding block from `contextFiles` — ≤5 distinct files, line-numbered sources ≤60,000 chars — plus the current file/folder/code and the built-in base prompt). Streaming: byte-for-byte forwarding of upstream SSE deltas with a guaranteed trailing `data: [DONE]`; upstream idle timeout 60 s; error frames `{"error", "errorType", "retryable"}`. @-mention files resolve through a 3-pass containment-guarded path match with a binary blocklist. |
| `/api/ai-completion`     | POST       | Body `{ code`*, `cursorOffset?, provider?, suffix?, language? }`. FIM-style framing (code-before-cursor tail-capped 4,000 chars, suffix 2,000); per-language system prompts (python/js/ts/r/shell/julia/matlab); **timeout 15 s**; code fences stripped from the reply → `{ ok, suggestion: string \| null }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `/api/ai-generate-tests` | POST (SSE) | Body `{ folder`*, `file`*, `provider? }`. System prompt = an expert test engineer; the user prompt carries the source capped at the first 8,000 chars; the first SSE frame carries the suggested filename (`test_<stem>.py`), then upstream deltas verbatim; the route **never writes to disk** — the client saves the final code via `/api/import-py`.                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `/api/ai-keys`           | POST       | The server keyring CRUD: actions `list` → `{ ok, keys: [{endpoint, masked}] }`; `store {baseUrl, apiKey}` → writes `~/.praxam/ai-keys.json` (0600); `delete {baseUrl}`; `probe {baseUrl}`. The raw key is **never returned**; endpoints slug to trimmed-lowercase-no-trailing-slash (≤300 chars).                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| `/api/ai-test`           | POST       | Connectivity test: a trivial ping/pong round trip (thinking disabled), 15 s race → `{ ok, latencyMs, model? }`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |

### `GET /api/collab/public-ip` · `GET /api/collab/reachability` · `GET /api/update-check` — the platform probes

- **collab/public-ip** — resolves the machine's **public IP server-side** for the collaboration invite builder
  (Settings → Collaboration → *Use device public IP*; the CSP pins `connect-src 'self'`, so the browser cannot reach
  echo hosts itself). Queries a fixed list of well-known echo hosts, accepts strictly validated IP literals only, and
  never puts user input into any URL → `{ok, ip}` or `{ok: false, error}`; the caller composes `http://<ip>:<port>` with
  the port the IDE is actually serving on.
- **collab/reachability** `?base=<url>` — the reachability probe behind Settings → Collaboration's *Test* button (and
  the automatic probe after the public-IP fill): checks whether the configured external origin actually answers by
  fetching its `/api/health` server-side, so the host learns before sharing that guests cannot reach a public-IP invite
  (router NAT / firewall). Constraints: http/https schemes only, the fixed health path (any caller-supplied path or
  query is stripped to the origin), redirects treated as unreachable, one 4-second GET, and the response body is never
  read → `{ok, reachable, status?}` or `{ok: true, reachable: false, error}` with a plain-language explanation.
- **update-check** `?repo=<owner/name>` — the server-side GitHub releases proxy behind the update reminder (Help → Check
  for Updates…, Settings → Advanced cadence). Compares the latest tag against the running version (`APP_VERSION` baked
  from package.json at build time) →
  `{ok, currentVersion, latestVersion, updateAvailable, releaseUrl, releaseName, publishedAt, releaseNotes, error}`.

### `POST /api/stream-ticket` — the single-use SSE auth ticket

EventSource cannot send an `Authorization` header, so the two stream GETs (`/api/term/stream`, `/api/preview-stream`)
always 401 under token mode. The client calls this route with a normal fetch — which DOES carry the Bearer header; the
proxy authenticates it exactly like every other `/api` POST — and appends the returned ticket to the stream URL →
`{ ok, ticket }`. The proxy accepts that ticket once, for 60 seconds, on the two stream GETs only; the
intentionally-empty body is never re-verified because `src/proxy.ts` has already enforced the token before any handler
runs.

### `GET+POST /api/desktop-port` — the desktop app's port & runtime config

Desktop shell only — no `APP_USER_DATA` (exported by `electron-main.js` before the server boots) → 400
`{ ok: false, error: "not-desktop" }`. POST body
`{ port?, updateChannel?, gpuDisabled?, angleBackend?, crashReports? }`: port clamped 1024–65535, channel `stable`|
`beta`, the booleans validated (400 `invalid-port` / `invalid-channel` / `invalid-gpu` / `invalid-crash-reports`). The
pick is merge-written (unknown keys preserved) to the user-data `praxam-desktop.json` — a location writable without
elevation — and mirrored next to the executable when that directory is writable (portable installs), so both config
sources agree → `{ ok: true, port?, written: { userData, exeDir }, message }`; the running server keeps its port until
the app restarts (the message says so). GET reads the effective config back →
`{ ok: true, config, source: "userData" | "exe-dir" | "default", sources: { userData, exeDir } }`.

### `POST /api/ai-commit-message`

Body `{ diff* (string), projectRoot? (≤500 chars — a display label for the prompt, never used as a path), provider? }`; body-size guard `AI_REQUEST_LIMITS.maxBodyBytes` 5 MB → 413. `diff` is head-truncated at 30,000 chars with a `... (diff truncated)` marker. One NON-streaming completion (45 s race) whose system prompt demands a conventional-commit first line (`type(scope): subject`, ≤72 chars) plus ≤3 body lines; the reply is fence/quote-stripped → `{ ok, message }` (sliced to 1,000 chars). Errors: 400 invalid JSON / empty `diff`; 502 empty model reply; classified `{ok: false, error, errorType, retryable}` — 400 for `bad_request`, else 500. No side effects: the git-commit dialog only PREFILLS its textarea.

### `POST /api/ai-coverage-predict`

Body `{ folder?, file?, content?, tests?: [{name?, content}], provider?, enrich? }` (5 MB guard, 413). The file under analysis: `content` (the live buffer) or `folder`+`file` slugs (`.py`-only resolver — 404 "File not found inside python_scripts/."; missing/binary/>5 MB source 404); neither → 400. Test sources: the client's `tests` array or a server-side folder walk for `test_*.py`/`*_test.py`/`conftest.py` (≤200 files, ≤256 KB each, dot-dirs/node_modules/`__pycache__`/venv pruned). The prediction is the pure `PredictUntestedCoverage` engine — nothing runs. Optional enrichment (when `enrich !== false` + a provider): ONE completion rewrites per-branch reasons (≤60 rows, reason ≤200 chars); any failure degrades to the static reasons with `enrichmentError`. → `{ ok, prediction, testFiles, enriched, enrichmentError? }` — prediction = `{file, functions: [{function, line, untestedBranches: [{line, kind, reason}], confidence}], testedFunctions, parametrizeMentions, testFilesSeen, confidence}`.

### `POST /api/ai-nl2sql`

Body `{ dialect* ("sqlite"|"duckdb"), question* (≤500 chars), tables? (a schema summary, ≤4,000 chars — also the write sandbox's catalog), provider? }`; 5 MB guard → 413. One completion (45 s) asked for strict JSON `{sql, explanation}`. Read answers pass the SELECT-only gate (single statement — trailing semicolon tolerated; starts SELECT/WITH; no write verb word-bounded on comment/literal-stripped text) → `{ ok, sql (≤2,000), explanation (≤2,000) }`. A single INSERT/UPDATE/DELETE answer takes the write sandbox instead: `{ ok, kind: "write", sql, explanation, writeVerdict: {validated, reasons} }` — a dry-run shape+catalog validation, advisory only; nothing is ever executed. Errors: 400 invalid JSON / bad dialect / empty question / gate violation; 502 unparseable model reply; classified 400/500. The statement only fills the workbench editor — the user presses Run.

### `POST /api/embeddings`

Body `{ input* (one string or a string array — non-strings/empties dropped, each clamped to 8,000 chars, ≤64 items), provider? }`; unusable input → 400. Same provider resolution + key handling as `/api/ai-chat` (sanitizeProvider; the inline key wins, an empty key falls back to the server keyring, the key is never logged or echoed); no provider → 400 with the shared setup-guidance error, `errorType: "auth"`. One upstream `/embeddings` POST per call (30 s deadline; texts re-sliced to 8,000 upstream) → `{ ok, embeddings: number[][], dimension, model }`; empty vectors → 502. Failures classify like the chat routes → `{ok: false, error, errorType, retryable}` — 400 `bad_request`, else 502. The Vector Store workbench uses it to probe a provider's dimension before indexing (mixing providers invalidates an index); the LOCAL deterministic provider never comes through here.

### `GET+POST /api/ocr-lang`

The OCR tool's optional language-pack surface (the "Image → text" toolbox; the engine itself is fully offline — worker, WASM core and the English model are vendored under `public/tesseract`). **GET** → `{ ok, packs: [{lang, label, bytes}], maxBytes }` — the allowlisted packs present on disk. **POST `{ lang }`**: the code must be EXACTLY one of the nine tessdata 4.0.0_best codes (eng, ar, fra, deu, spa, ita, por, rus, chi_sim — case-sensitive, no path fragments; 400 otherwise); an existing pack is never re-downloaded (`{ ok, lang, bytes, alreadyPresent: true }`). The download from `tessdata.projectnaptha.com/4.0.0_best/<lang>.traineddata.gz` enforces a hard 30 MB cap — declared Content-Length checked up front (413) AND the streamed byte count as it arrives (413), a 120 s whole-transfer deadline (504), gzip magic-byte (0x1f 0x8b) verification so an HTML error page can never masquerade as a pack (502), and an atomic tmp+rename write → `{ ok, lang, bytes }`. The file lands at `public/tesseract/<lang>.traineddata.gz` — the exact URL the OCR worker loads its models from, so the next `createWorker(<lang>)` picks it up unwired.

### `POST /api/render-page`

Body `{ url }`. The SERVER-SIDE page renderer, mirroring the http-proxy route's fetch hardening: the URL guard refuses non-http(s) and localhost/private/link-local/CGNAT hosts BEFORE any fetch (400), and every redirect hop is re-guarded (≤3 redirects followed by hand — a public URL redirecting into 127.0.0.1 is the classic bypass). Fetch: 15 s deadline (504 on abort / 502 otherwise), credentials omitted, the body stream CANCELLED at the 2 MB cap (413), DOM budget 50,000 elements (413). Render: jsdom — an OPTIONAL dependency; when present the document parses with `runScripts: "outside-only"`, external scripts are REMOVED (never fetched), and only inline scripts `window.eval` inside a 3 s budget (with a ≤750 ms settle window); when absent the route degrades honestly — the sanitized static HTML ships with `rendered: false` + a note. Serialization strips every script, inline handler and external resource load. Finished renders (even degraded) seed a process-local cache (5-min TTL, 16-entry LRU; `?fresh=1` skips read AND write) → `{ ok, rendered, url, html, scriptsEvaluated?, scriptErrors, redirects }` / `{ ok, cached: true, url, html }` on a hit. 400 invalid JSON.

### `GET+POST+DELETE /api/vector-index`

The Vector Store workbench's persistence + search surface. The index lives at `<scriptsRoot>/.praxam/vector-index.json` with the per-file manifest `.praxam/vector-manifest.json` beside it (atomic tmp+rename writes with a direct-write fallback); every handler awaits `restoreActiveProjectRoot()` first. **GET** → `{ ok, exists, docsCount, files, provider, dimension, indexedAt, sizeBytes, truncated }`. **POST `plan`** → `{ ok, total, files: [display paths], existing: <status>, incremental: true }` — the deterministic walk of every visible indexable text file (≤20,000). **POST `index`** `{ skip, batch? (1–100, default 20), provider?, reset? }` — one walk slice per call: manifest-unchanged files KEEP their embeddings, changed files re-embed (≤1 MB/file; remote batches of 32 texts, 30 s per POST), departed paths prune; the index persists under the 8 MB `INDEX_MAX_BYTES` (tail docs dropped → `truncated`). Provider/dimension mixing → 409 `{providerMismatch}` / `{dimensionMismatch}`; write failure 500; embedding failure 502. → `{ ok, filesProcessed, skip, total, done, docsEmbedded, docsCount, provider, dimension, sizeBytes, truncated, sizeCapBytes, kept, reindexed, pruned }`. **POST `search`** `{ q*, k? (1–24, default 12), floor? (0–1), provider? }` → kNN hits `{file, line, kind, name, score, text (≤4,000), preview (≤240)}`; a REMOTE index demands its own provider (400 / 409 mismatch); no index → `{ok: true, hits: [], exists: false, docsCount: 0}`. **DELETE** → unlinks index + manifest → `{ ok: true }`.

### `GET /api/stats` · `POST /api/collab` (SSE relay)

- **stats** `?runId=` — see [`GET /api/health` · `GET /api/stats`](#get-api-health-get-api-stats) in the Execution &
  tests section.
- **collab** — the Collaborate menu backing. **GET** `?room=&uid=&name=&color=` opens the SSE stream (identity rides the
  query string because EventSource cannot POST; room ids match `^[a-z0-9-]{3,40}$`; uid ≤64, name ≤40 required, color
  ≤32 default `#10b981`). Wire frames: `{"kind":"hello","user":{...},"peers":[...]}` (the first frame — a roster
  snapshot), `join`, `leave` (announced only when the user's LAST connection drops — multi-tab safe),
  `{"kind":"presence","payload":{...}}` (cursor/selection/follow), `{"kind":"op","payload":{...}}` (buffer/terminal),
  and a `: ping` comment heartbeat every **15 s**. **POST** `{room, action: join|leave|presence|op, user, payload?}`
  (presence payloads: cursor `{kind, file ≤256, line, col, selection?}` / selection / follow; op payloads: buffer
  `{file ≤256, content ≤512 KB}` / terminal `{text 1–64 KB}`). Registry caps (on
  `globalThis.__praxam_collab_registry__`): **20 rooms** (LRU evicted), **12 clients per room** (the oldest evicted),
  client TTL **45 s** (3 missed heartbeats), empty-room TTL **10 min**. **Guest permission enforcement is NOT here** —
  it is a pure relay; the host session (which knows the permission model) decides whether to apply incoming peer ops
  (`praxam:collab-peer-buffer` / `praxam:collab-peer-terminal` events).
