# Feature matrix — every feature mapped to its implementation

The code-first inventory: each row names the feature, the file(s) that implement it, and the documentation page that
explains it. The exhaustive per-file inventories live in
the [component](https://praxam.readthedocs.io/en/latest/reference/components-reference/)
and [library](https://praxam.readthedocs.io/en/latest/reference/lib-reference/) references; this matrix maps the
user-visible features onto them. Every file name below was verified against the shipped tree.

## The editing surface

| Feature                                                         | Implementation                                                                     | Docs                                                                              |
|-----------------------------------------------------------------|------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------|
| Python editor (edit + view modes)                               | `src/components/code-viewer.tsx` + the extracted `code-viewer-*.tsx` siblings      | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/)             |
| Every-other-language viewer                                     | `src/components/file-viewer.tsx` + `src/components/CodeViewSurface.tsx`            | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/)             |
| Multi-caret engine (placement, undo, Tab/Snippets, Smart Paste) | `src/lib/caret-insert.ts`, `src/lib/editor-geometry.ts`                            | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/)             |
| Vim mode                                                        | `src/lib/vim-mode.ts`                                                              | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/)             |
| Spell checking                                                  | `src/lib/spell-marks.tsx`, `src/lib/spell-spans.ts`, `src/lib/spell-skip.ts`       | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/)             |
| Find & replace                                                  | `src/components/code-viewer-find-bars.tsx`                                         | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/)             |
| Syntax highlighting (off the main thread)                       | `src/lib/highlight-worker.ts`, `src/components/worker-highlight.tsx`               | [Architecture](https://praxam.readthedocs.io/en/latest/developer/architecture/)   |
| Undo history (per-file, IDB-persisted)                          | `src/lib/UndoHistoryRegistry.ts`, `src/components/UndoHistoryDialog.tsx`           | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/)             |
| Local history snapshots                                         | `src/app/api/local-history/*` + `saveLocalHistorySnapshot` in `src/lib/scripts.ts` | [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/) |

## Running code

| Feature                                                                              | Implementation                                                                                     | Docs                                                                                      |
|--------------------------------------------------------------------------------------|----------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------|
| Python execution + capture prelude (figures, DataFrames, variables, coverage, tests) | `src/app/api/run/route.ts`, `src/lib/python-prelude.ts`, `src/app/api/run/queue/route.ts`          | [Running guide](https://praxam.readthedocs.io/en/latest/guide/running/)                   |
| 30-language runtime dispatch                                                         | `src/lib/run-languages.ts`                                                                         | [File types](https://praxam.readthedocs.io/en/latest/reference/file-types-and-languages/) |
| Run All (bounded-parallel worker pool)                                               | `src/app/api/run-all/route.ts`                                                                     | [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/)         |
| Interactive input (`input()` over SSE)                                               | `src/app/api/run-input/route.ts`                                                                   | [Running guide](https://praxam.readthedocs.io/en/latest/guide/running/)                   |
| Persistent console kernel (REPL)                                                     | `src/app/api/console/route.ts`, `src/app/api/console/variable/route.ts`                            | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/)           |
| pdb debugger over SSE                                                                | `src/app/api/debug/route.ts`, `src/components/node-debug-dialog.tsx`                               | [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/)         |
| Time-travel debugger                                                                 | `src/app/api/time-travel/route.ts`                                                                 | [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/)         |
| Profiling (cProfile + line profile)                                                  | `src/app/api/profile/route.ts`, `src/app/api/line-profile/route.ts`                                | [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/)         |
| Test runner + pytest badges                                                          | `src/app/api/test/route.ts`, `src/app/api/test/collect/route.ts`, `src/components/tests-panel.tsx` | [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/)         |
| Run journal (structured run metadata)                                                | `src/lib/run-journal.ts`, `src/app/api/run-journal/route.ts`                                       | [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/)         |
| Per-project run outputs                                                              | `src/app/api/project-outputs/route.ts`                                                             | [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/)         |
| Run-duration estimation (client-side)                                                | `src/lib/estimate-runtime.ts`                                                                      | [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/)         |

## Code intelligence

| Feature                               | Implementation                                                                                                                    | Docs                                                                                                |
|---------------------------------------|-----------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------------------------|
| Live lint (ruff)                      | `src/app/api/lint/route.ts`, `src/hooks/use-live-lint-diagnostics.ts`                                                             | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/)                               |
| Pyright LSP sidecar                   | `src/lib/pyright-lsp.ts`, `src/lib/pyright-client.ts`, `src/app/api/lsp/*`                                                        | [Architecture reference](https://praxam.readthedocs.io/en/latest/reference/architecture-reference/) |
| Generic LSP adapter (Go, TS/JS, Rust) | `src/app/api/lsp/lsp-dispatch.ts`                                                                                                 | [Architecture reference](https://praxam.readthedocs.io/en/latest/reference/architecture-reference/) |
| SSE diagnostics push                  | `src/lib/lsp-diagnostics-watcher.ts`, `src/app/api/lsp/diagnostics/stream/route.ts`                                               | [Architecture reference](https://praxam.readthedocs.io/en/latest/reference/architecture-reference/) |
| Call & type hierarchy                 | `src/app/api/hierarchy/route.ts`, `src/lib/hierarchy-views.ts`                                                                    | [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/)                   |
| AST / disassembly / refactor / rename | `src/app/api/ast/route.ts`, `src/app/api/disasm/route.ts`, `src/app/api/refactor/route.ts`, `src/app/api/rename-preview/route.ts` | [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/)                   |
| Format / fix-all / typecheck          | `src/app/api/format/route.ts`, `src/app/api/fix-all/route.ts`, `src/app/api/typecheck/route.ts`                                   | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/)                               |
| Full-text search + project symbols    | `src/app/api/full-text-search/route.ts`, `src/app/api/project-symbols/route.ts`                                                   | [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/)                   |

## Workbenches, data and AI

| Feature                                      | Implementation                                                                                                                                          | Docs                                                                              |
|----------------------------------------------|---------------------------------------------------------------------------------------------------------------------------------------------------------|-----------------------------------------------------------------------------------|
| Data-file previews + grid editing            | `src/app/api/data-file/route.ts`, `src/app/api/data-sheet/route.ts`, `src/app/api/data-sheet-write/route.ts`                                            | [Data files guide](https://praxam.readthedocs.io/en/latest/guide/data-files/)     |
| SQL workbenches (DuckDB + SQLite)            | `src/app/api/duckdb-query/route.ts`, `src/app/api/sqlite-query/route.ts`                                                                                | [Data files guide](https://praxam.readthedocs.io/en/latest/guide/data-files/)     |
| AI chat / completion / test generation       | `src/app/api/ai-chat/route.ts`, `src/app/api/ai-completion/route.ts`, `src/app/api/ai-generate-tests/route.ts`, `src/lib/ai.ts`, `src/lib/ai-shared.ts` | [AI guide](https://praxam.readthedocs.io/en/latest/guide/ai/)                     |
| Server-side AI keyring                       | `src/app/api/ai-keys/route.ts`                                                                                                                          | [AI guide](https://praxam.readthedocs.io/en/latest/guide/ai/)                     |
| Agent plan (AI task planning)                | `src/app/api/agent-plan/route.ts`, `src/lib/agent-mode.ts`, `src/components/agent-mode-dialog.tsx`                                                      | [AI guide](https://praxam.readthedocs.io/en/latest/guide/ai/)                     |
| Reports & exports (md/html/ipynb/folder)     | `src/app/api/export/*`, `src/lib/export-events.ts`, `src/lib/full-export.ts`                                                                            | [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/) |
| One-click static gallery                     | `src/app/api/publish/gallery/route.ts`                                                                                                                  | [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/) |
| Publish Snapshot (share links + short links) | `src/lib/snapshot-store.ts`, `src/lib/snapshot-link.ts`, `src/app/api/snapshots/route.ts`                                                               | [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/) |

## Collaboration, capture and the desktop

| Feature                                          | Implementation                                                                                                                 | Docs                                                                                |
|--------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------|
| Collaboration relay (rooms, presence, ops)       | `src/app/api/collab/route.ts`, `src/components/collab-session.tsx`, `src/components/collab-session-dialogs.tsx`                | [Collaboration guide](https://praxam.readthedocs.io/en/latest/guide/collaboration/) |
| Remote display (DOM mirror + screen engine)      | `src/lib/remote-capture.ts`                                                                                                    | [Collaboration guide](https://praxam.readthedocs.io/en/latest/guide/collaboration/) |
| Screen-share audio sidecar                       | `src/components/collab-session.tsx` (MediaSource playback path)                                                                | [Collaboration guide](https://praxam.readthedocs.io/en/latest/guide/collaboration/) |
| Terminal                                         | `src/app/api/term/route.ts`, `src/app/api/term/stream/route.ts`, `src/components/terminal-panel.tsx`                           | [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/)   |
| Workspace trust (restricted vs full-execute)     | `src/lib/server-trust.ts`, `src/app/api/workspace-info/route.ts`, `src/app/api/project-identity/route.ts`                      | [Security](https://praxam.readthedocs.io/en/latest/security/)                       |
| Desktop shell (ports, tray, deep links, updater) | `electron-main.js`, `src/app/api/desktop-port/route.ts`                                                                        | [Desktop guide](https://praxam.readthedocs.io/en/latest/guide/desktop/)             |
| Live HTML preview                                | `src/app/api/preview/route.ts`, `src/app/api/preview-stream/route.ts`                                                          | [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/)   |
| Reader view (sanitized snapshot machinery)       | `src/lib/reader-view-core.ts`, `src/lib/reader-relay.ts`, `src/lib/reader-cache-store.ts` (the open-URL HTTP route is removed) | [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/)   |
| Archive tools (zip/tar/gz/xz/bz2/rar/7z)         | `src/app/api/archive/route.ts`, `bin/7za`                                                                                      | [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/)   |

## The app shell

| Feature                                         | Implementation                                                                                                                                               | Docs                                                                                      |
|-------------------------------------------------|--------------------------------------------------------------------------------------------------------------------------------------------------------------|-------------------------------------------------------------------------------------------|
| Explorer / project tree                         | `src/components/folder-tree.tsx`                                                                                                                             | [Project layout](https://praxam.readthedocs.io/en/latest/reference/project-layout/)       |
| Menus + command palette                         | `src/components/menu-bar.tsx`                                                                                                                                | [Menus reference](https://praxam.readthedocs.io/en/latest/reference/menus-reference/)     |
| Settings dialog (17 tabs, searchable)           | `src/components/settings-dialog.tsx`, `src/components/settings/*`, `src/lib/settings.ts`, `src/lib/settings-schema.ts`, `src/lib/settings-profiles-store.ts` | [Settings reference](https://praxam.readthedocs.io/en/latest/settings/)                   |
| Keyboard shortcuts + rebinding                  | `src/hooks/use-keyboard-shortcuts.ts`                                                                                                                        | [Shortcuts](https://praxam.readthedocs.io/en/latest/shortcuts/)                           |
| Output / diagnostics / plots / todos dock       | `src/components/output-panel.tsx`, `src/components/diagnostics-panel.tsx`, `src/components/plots-panel.tsx`                                                  | [Feature overview](https://praxam.readthedocs.io/en/latest/features-overview/)            |
| Focus sessions + ambient mixer                  | `src/lib/focus-state.ts`                                                                                                                                     | [Focus & ambient](https://praxam.readthedocs.io/en/latest/guide/focus-ambient/)           |
| Templates library                               | `src/data/templates-manifest.json` (61 entries), `src/app/api/templates/route.ts`                                                                            | [Templates guide](https://praxam.readthedocs.io/en/latest/guide/templates/)               |
| Extensions (sandboxed plugins)                  | `src/lib/extensions-worker.ts`, `src/app/api/snippets/route.ts`                                                                                              | [Plugins guide](https://praxam.readthedocs.io/en/latest/guide/plugins/)                   |
| Git suite                                       | `src/app/api/git-{status,log,commit,branch,diff,diff-content,blame,command,file-ages}/route.ts`                                                              | [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/)         |
| Python environment discovery                    | `src/lib/python-interpreter.ts`, `src/app/api/envs/route.ts`, `src/app/api/create-venv/route.ts`, `src/app/api/env-drift/route.ts`                           | [Python environments](https://praxam.readthedocs.io/en/latest/guide/python-environments/) |
| Word-level diff                                 | `src/lib/word-diff.ts`                                                                                                                                       | [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/)         |
| Screen-reader announcements for the diff viewer | `src/lib/diff-announcements.ts`                                                                                                                              | [Accessibility](https://praxam.readthedocs.io/en/latest/accessibility/)                   |
| localStorage key migrations                     | `src/lib/storage-migrations.ts`                                                                                                                              | [Architecture](https://praxam.readthedocs.io/en/latest/developer/architecture/)           |
| API auth + rate limiting                        | `src/proxy.ts`                                                                                                                                               | [Security](https://praxam.readthedocs.io/en/latest/security/)                             |
| i18n (EN/AR chrome)                             | `src/lib/i18n.ts`                                                                                                                                            | [Accessibility](https://praxam.readthedocs.io/en/latest/accessibility/)                   |

## How this matrix stays true

- Every implementation path above was listed from the shipped tree at publication time.
- The exhaustive per-file inventories are
  the [component reference](https://praxam.readthedocs.io/en/latest/reference/components-reference/) (all 170 top-level
  components + toolbox/settings/site/ui),
  the [library reference](https://praxam.readthedocs.io/en/latest/reference/lib-reference/) (the pure modules) and
  the [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/) (all 150 routes) — a row
  pointing at a *route* always resolves under `src/app/api/`.
- A feature found in the UI but missing from this matrix is a defect against this file — open an issue or a PR that adds
  the row with its implementation path.
