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
| Log Analyzer (level counts, error signatures)                   | `src/lib/log-analyze.ts`, `src/components/log-analyzer-dialog.tsx`                  | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/)             |
| C/C++ header ↔ source toggle (⌘⌥O) | `src/lib/header-source-toggle.ts` + the palette command in `src/app/ide/page.tsx` | [Shortcuts](https://praxam.readthedocs.io/en/latest/shortcuts/) |
| Minimap diagnostic marks + tap-to-jump popover | `src/components/minimap-column.tsx` (details from `code-viewer.tsx`) | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/) |
| Touch Mode (coarse-pointer layout aid) | `src/app/ide/page.tsx` + `[data-touch-mode]` rules in `src/app/globals.css` | [Accessibility](https://praxam.readthedocs.io/en/latest/accessibility/) |
| Colorblind-safe + high-contrast themes (50 total) | `src/lib/ui-themes.ts` + the theme blocks in `src/app/globals.css` | [Accessibility](https://praxam.readthedocs.io/en/latest/accessibility/) |
| Local history snapshots                                         | `src/app/api/local-history/*` + `saveLocalHistorySnapshot` in `src/app/api/local-history/list/route-helpers.ts` | [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/) |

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
| Pre-run hooks (shell command before each run)                                        | `src/lib/pre-run.ts`, `src/app/api/run/route.ts`                                                   | [Running guide](https://praxam.readthedocs.io/en/latest/guide/running/)                   |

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
| Code Smell Detector (heuristic scan) | `src/lib/code-smells.ts`, `src/components/code-smells-dialog.tsx`                                                                 | [Menus reference](https://praxam.readthedocs.io/en/latest/reference/menus-reference/)                 |
| Search history (recent ⌘K queries)   | `src/lib/search-history.ts`, `src/components/search-dialog.tsx`                                                                  | [Feature overview](https://praxam.readthedocs.io/en/latest/features-overview/)                        |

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
| SQLite CSV import (typed table from .csv/.tsv) | `src/components/sqlite-csv-import-dialog.tsx`                                                                                                             | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/)   |
| EXIF strip on image processing          | `src/lib/image-ops.ts` (`StripExifSegments`), `src/components/toolbox/image-to-text.tsx`                                                                  | [Feature overview](https://praxam.readthedocs.io/en/latest/features-overview/)    |
| AI commit-message generation      | `src/app/api/ai-commit-message/route.ts`, `src/components/git-commit-dialog.tsx`                                                                                                          | [AI guide](https://praxam.readthedocs.io/en/latest/guide/ai/)                     |
| Natural-language → SQL            | `src/app/api/ai-nl2sql/route.ts`, `src/components/nl2sql-question-row.tsx`                                                                                                                 | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/)   |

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
| Environment Doctor (local tools health check) | `src/lib/env-doctor.ts`, `src/app/api/env-doctor/route.ts`, `src/components/env-doctor-dialog.tsx` | [Getting started](https://praxam.readthedocs.io/en/latest/getting-started/) |
| Workspace Stats (local-only telemetry) | `src/components/workspace-stats-collector.ts`, `src/components/workspace-stats-dialog.tsx` | [Feature overview](https://praxam.readthedocs.io/en/latest/features-overview/) |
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
| Branch compare (two refs)                        | `src/components/git-diff-panel.tsx`                                                                                                                          | [Menus reference](https://praxam.readthedocs.io/en/latest/reference/menus-reference/)     |
| Patch export (git format-patch)                  | `src/app/api/git-command/route.ts`, `src/components/git-log-dialog.tsx`                                                                                      | [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/)         |
| Branch cleanup (merged-branch sweeper)           | `src/components/git-branch-cleanup-dialog.tsx`                                                                                                              | [Menus reference](https://praxam.readthedocs.io/en/latest/reference/menus-reference/)     |
| Notification center (status-bar bell)            | `src/components/notification-center.tsx`, `src/lib/notification-store.ts`                                                                                     | [Feature overview](https://praxam.readthedocs.io/en/latest/features-overview/)            |
| Custom CSS (user stylesheet)                     | `src/lib/user-css.ts`                                                                                                                                       | [Settings reference](https://praxam.readthedocs.io/en/latest/settings/)                   |

## How this matrix stays true

- Every implementation path above was listed from the shipped tree at publication time.
- The exhaustive per-file inventories are
  the [component reference](https://praxam.readthedocs.io/en/latest/reference/components-reference/) (all 188 top-level
  components + toolbox/settings/site/ui),
  the [library reference](https://praxam.readthedocs.io/en/latest/reference/lib-reference/) (the pure modules) and
  the [API reference](https://praxam.readthedocs.io/en/latest/reference/api-reference/) (all 165 routes) — a row
  pointing at a *route* always resolves under `src/app/api/`.
- A feature found in the UI but missing from this matrix is a defect against this file — open an issue or a PR that adds
  the row with its implementation path.

## Collaboration (the remote display)

| Feature | Implementation | Docs |
|---------|----------------|------|
| DOM-frame engine with the themeless content scope + live scope switching | `src/lib/remote-capture.ts`, `src/lib/remote-display.ts`, `src/components/collab-session.tsx` | [Collaboration guide](https://praxam.readthedocs.io/en/latest/guide/collaboration/) |
| Screen engine (frame-synced capture, share-shape-aware mapping) | `src/lib/remote-capture.ts`, `src/lib/remote-display.ts` | [Collaboration guide](https://praxam.readthedocs.io/en/latest/guide/collaboration/) |
| Multi-cursor presence (host + guest pointers) | `src/lib/remote-client.ts`, `src/app/api/collab/route.ts`, `src/components/remote-display-guest.tsx` | [Collaboration guide](https://praxam.readthedocs.io/en/latest/guide/collaboration/) |
| Follow mode | `src/lib/follow-mode.ts`, `src/components/remote-display-guest.tsx` | [Collaboration guide](https://praxam.readthedocs.io/en/latest/guide/collaboration/) |
| Voice chat with spatial audio | `src/lib/voice-frames.ts`, `src/components/remote-display-guest.tsx`, `src/components/collab-session.tsx` | [Collaboration guide](https://praxam.readthedocs.io/en/latest/guide/collaboration/) |
| Shared whiteboard | `src/lib/whiteboard-ops.ts`, `src/components/remote-display-guest.tsx`, `src/components/collab-session.tsx` | [Collaboration guide](https://praxam.readthedocs.io/en/latest/guide/collaboration/) |
| Collaborative terminal | `src/app/api/collab/route.ts` (term/terminput ops), `src/lib/term-sessions.ts`, `src/components/remote-display-guest.tsx` | [Collaboration guide](https://praxam.readthedocs.io/en/latest/guide/collaboration/) |
| Async review comments | `src/lib/review-comments.ts`, `src/components/collab-session.tsx`, `src/components/remote-display-guest.tsx` | [Collaboration guide](https://praxam.readthedocs.io/en/latest/guide/collaboration/) |
| Direct P2P transport (WebRTC data channel + relay fallback) | `src/lib/webrtc-transport.ts`, `src/components/collab-session.tsx`, `src/lib/remote-client.ts` | [Collaboration guide](https://praxam.readthedocs.io/en/latest/guide/collaboration/) |
| Relay identity tokens (anti-spoofing) | `src/app/api/collab/route.ts` | [Security](https://praxam.readthedocs.io/en/latest/security/) |
| TURN relay fallback (symmetric-NAT traversal) | `src/lib/webrtc-transport.ts` (BuildIceServers), `src/lib/collab-store.ts`, `src/components/settings/collaboration-tab.tsx` | [Collaboration guide](https://praxam.readthedocs.io/en/latest/guide/collaboration/) |
| Chunked P2P frames (oversized payloads stay on the data channel) | `src/lib/webrtc-chunking.ts`, `src/lib/webrtc-transport.ts` | [Collaboration guide](https://praxam.readthedocs.io/en/latest/guide/collaboration/) |
| Session-recording interactive HTML export | `src/lib/session-replay.ts` (BuildInteractiveHtmlPlayer), `src/components/session-replay-studio.tsx` | [Collaboration guide](https://praxam.readthedocs.io/en/latest/guide/collaboration/) |
| Review threads → GitHub PR push | `src/lib/review-comments.ts`, `src/app/api/github-pr-review/route.ts`, `src/components/collab-session-dialogs.tsx` (ReviewGithubPushDialog) | [Collaboration guide](https://praxam.readthedocs.io/en/latest/guide/collaboration/) |

## The 0.5.0 workbenches and tools

| Feature | Implementation | Docs |
|---------|----------------|------|
| Lightbulb auto-fix menu (ruff/mypy) | `src/components/lightbulb-fix-menu.tsx`, `src/components/code-viewer.tsx` | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/) |
| Semantic highlighting fallback (no-LSP languages) | `src/lib/semantic-fallback.ts`, `src/components/semantic-fallback-overlay.tsx` | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/) |
| Regex tester in the find bar | `src/components/code-viewer-find-bars.tsx`, `src/lib/regex-lab.ts` | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/) |
| AI refactor suggestions (smell-driven) | `src/components/code-smells-dialog.tsx` | [AI guide](https://praxam.readthedocs.io/en/latest/guide/ai/) |
| AI test-coverage predictor (static) | `src/lib/coverage-predictor.ts`, `src/app/api/ai-coverage-predict/route.ts` | [AI guide](https://praxam.readthedocs.io/en/latest/guide/ai/) |
| AI documentation generator | `src/lib/doc-inventory.ts`, `src/components/docstring-studio.tsx` | [AI guide](https://praxam.readthedocs.io/en/latest/guide/ai/) |
| Vector store workbench + chat-with-codebase RAG | `src/lib/vector-store.ts`, `src/app/api/vector-index/route.ts`, `src/app/api/embeddings/route.ts`, `src/components/vector-store-dialog.tsx`, `src/components/ai-chat-sidebar.tsx` | [AI guide](https://praxam.readthedocs.io/en/latest/guide/ai/) |
| Visual schema designer (DDL round-trip) | `src/lib/schema-designer-model.ts`, `src/components/schema-designer.tsx` | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/) |
| Data anonymizer | `src/lib/data-anonymize.ts`, `src/components/anonymize-dialog.tsx` | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/) |
| Pre-commit secret detector | `src/lib/secret-detector.ts`, `src/app/api/git-commit/route.ts` | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/) |
| Chart export to PDF / hi-res PNG | `src/lib/pdf-single-page.ts`, `src/components/chart-preview.tsx` | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/) |
| SQL workbench keyboard navigation | `src/components/table-data-editor.tsx` | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/) |
| Read-only DuckDB queries | `src/lib/sql-readonly.ts`, `src/app/api/duckdb-query/route.ts` | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/) |
| CI log visualizer | `src/lib/ci-log-parser.ts`, `src/components/ci-visualizer-dialog.tsx` | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/) |
| Docker container manager | `src/lib/docker-format.ts`, `src/components/docker-panel.tsx`, `src/app/api/docker/route.ts` | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/) |
| SSH remote workbench | `src/lib/ssh-remote.ts`, `src/components/ssh-dialog.tsx`, `src/app/api/ssh/route.ts` | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/) |
| Interactive-rebase planner (+ AI conflict suggestions) | `src/lib/rebase-planner.ts`, `src/lib/rebase-conflicts.ts`, `src/components/rebase-planner-dialog.tsx`, `src/components/git-branch-picker.tsx` | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/) |
| Code-smell AI refactor, applied in place | `src/components/code-smells-dialog.tsx`, `src/lib/code-smells.ts` (smellRegionRange/applyRegionRefactor) | [AI guide](https://praxam.readthedocs.io/en/latest/guide/ai/) |
| RAG context pinning | `src/lib/rag-pins.ts`, `src/components/ai-chat-sidebar.tsx` | [AI guide](https://praxam.readthedocs.io/en/latest/guide/ai/) |
| Schema-designer migration scripts | `src/lib/schema-designer-model.ts` (BuildMigrationStatements), `src/components/schema-designer.tsx` | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/) |
| Anonymizer custom Python strategies | `src/lib/data-anonymize.ts` (ValidateCustomAnonymizer/BuildCustomTransformScript), `src/components/anonymize-dialog.tsx` | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/) |
| NL-to-SQL write-statement sandbox | `src/lib/sql-write-sandbox.ts`, `src/app/api/ai-nl2sql/route.ts`, `src/components/duckdb-workbench.tsx` | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/) |
| Vector-store incremental indexing | `src/lib/vector-store.ts` (DiffFileManifest), `src/app/api/vector-index/route.ts`, `src/components/vector-store-dialog.tsx` | [AI guide](https://praxam.readthedocs.io/en/latest/guide/ai/) |
| Project-health license compliance | `src/lib/project-health.ts` (AssessLicenseRisk), `src/app/api/health-licenses/route.ts`, `src/components/project-health-dialog.tsx` | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/) |
| Docker container resource profiling | `src/app/api/docker/route.ts` (stats), `src/components/docker-panel.tsx`, `src/lib/docker-format.ts` | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/) |
| CI log error clustering | `src/lib/ci-log-parser.ts` (ClusterLogErrors), `src/components/ci-visualizer-dialog.tsx` | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/) |
| SSH bidirectional sync (dry-run + typed confirm) | `src/lib/ssh-remote.ts` (PlanSshFileSync), `src/app/api/ssh/route.ts` (download/sync), `src/components/ssh-dialog.tsx` | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/) |
| Regex Lab performance profiler | `src/lib/regex-lab.ts` (ProfileRegex), `src/components/regex-lab-dialog.tsx` | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/) |
| Smart Paste context awareness | `src/lib/smart-paste.ts` (ApplyPasteContext), `src/hooks/use-smart-paste.ts`, `src/components/smart-paste-dialog.tsx` | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/) |
| Hex editor search & replace | `src/components/hex-editor.tsx` | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/) |
| JSON inspector Copy JSON Path | `src/components/json-inspector.tsx` | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/) |
| Minimap quadtree diagnostics (2,000 marks) | `src/lib/minimap.ts` (Quadtree), `src/components/minimap-column.tsx` | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/) |
| Notification center on IndexedDB + retention policy | `src/lib/notification-store.ts`, `src/components/notification-center.tsx` | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/) |
| Focus-session notification suppression | `src/lib/notification-store.ts` (ShouldSuppressNotificationsNow), `src/lib/focus-state.ts` | [Focus guide](https://praxam.readthedocs.io/en/latest/guide/focus-ambient/) |
| Offline OCR language packs | `src/lib/ocr-langs.ts`, `src/app/api/ocr-lang/route.ts`, `src/components/toolbox/image-to-text.tsx` | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/) |
| Lightbulb menu keyboard navigation | `src/components/lightbulb-fix-menu.tsx` | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/) |
| Semantic palette customization | `src/lib/semantic-palette.ts`, `src/components/semantic-fallback-overlay.tsx`, `src/app/globals.css` (the --sem-* tokens) | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/) |
| Theme-aware accent tokens (--icon-info / --icon-ai) | `src/app/globals.css` (the @theme mappings), every IDE surface | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/) |
| LSP sidecar per-server memory budgets | `src/lib/lsp-sidecar.ts` (the limit env), `src/lib/lsp-server-registry.ts` (memoryBudgetMb) | [Code intelligence](https://praxam.readthedocs.io/en/latest/reference/architecture-reference/) |
| Pre-run hook "Warn but continue" | `src/lib/pre-run.ts`, `src/app/api/run/route.ts`, Settings → Python | [Running guide](https://praxam.readthedocs.io/en/latest/guide/running/) |
| Interactive input replay | `src/lib/replay-input.ts`, `src/lib/run-journal.ts`, `src/components/run-history.tsx`, `src/app/ide/page.tsx` | [Running guide](https://praxam.readthedocs.io/en/latest/guide/running/) |
| Run-All dependency-graph execution | `src/lib/run-order.ts`, `src/app/api/run-all/route.ts` | [Running guide](https://praxam.readthedocs.io/en/latest/guide/running/) |
| Run-All progress deep linking | `src/components/run-queue-dialog.tsx`, `src/app/ide/page.tsx` (praxam:focus-batch-output) | [Running guide](https://praxam.readthedocs.io/en/latest/guide/running/) |
| Per-file run-duration warning thresholds | `src/lib/run-configs.ts` (EffectiveRunDurationWarningMs), `src/components/run-history.tsx` | [Running guide](https://praxam.readthedocs.io/en/latest/guide/running/) |
| Log Analyzer 10 MB Web Worker | `src/lib/log-analyze.ts`, `src/lib/log-analyze-worker.ts`, `src/components/log-analyzer-dialog.tsx` | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/) |
| Terminal session persistence across restarts | `src/lib/term-sessions.ts` (persistTermSessions/listPersistedTermSessions), `src/app/api/term/route.ts`, `src/components/terminal-panel.tsx` | [Running guide](https://praxam.readthedocs.io/en/latest/guide/running/) |
| Resilient re-ticketed SSE streams | `src/lib/api-auth.tsx` (OpenTicketedEventSource), `src/lib/stream-tickets.ts`, `src/components/terminal-panel.tsx`, `src/components/live-preview-panel.tsx` | [Security](https://praxam.readthedocs.io/en/latest/security/) |
| Cross-origin custom CSS @import via the relay | `src/lib/user-css.ts`, `src/app/api/http-proxy/route.ts` | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/) |
| Server-side render cache | `src/lib/render-page-cache.ts`, `src/app/api/render-page/route.ts` | [Site guide](https://praxam.readthedocs.io/en/latest/guide/site/) |
| Redis Cluster rate limiting | `src/lib/rate-limit-store.ts` (BuildRedisClient/WantsRedisCluster) | [Security](https://praxam.readthedocs.io/en/latest/security/) |
| Multi-root unified search | `src/app/api/full-text-search/route.ts`, `src/components/search-dialog.tsx`, `src/lib/workspace-sessions.ts` | [Editor guide](https://praxam.readthedocs.io/en/latest/guide/editor/) |
| Auto-update SHA-256 pre-apply verification | `electron-main.js` (VerifyDownloadedUpdate) | [Updates guide](https://praxam.readthedocs.io/en/latest/guide/updates/) |
| Runtime download mirror selection | `src/lib/runtime-download-spec.ts` (ResolveRuntimeDownloadUrl), `src/components/runtime-provision-dialog.tsx` | [Python environments](https://praxam.readthedocs.io/en/latest/guide/python-environments/) |
| Agent-rules pre-commit hook | `scripts/check-agent-rules.mjs`, `scripts/install-git-hooks.mjs`, `package.json` (prepare) | [Contributing](https://praxam.readthedocs.io/en/latest/CONTRIBUTING/) |
| Multi-root workspaces | `src/lib/workspace-sessions.ts`, `src/components/workspace-sessions-dialog.tsx` | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/) |
| PTY terminal tier (optional node-pty) | `src/lib/term-sessions.ts`, `src/app/api/term/route.ts` | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/) |
| Assisted runtime downloads (opt-in) | `src/lib/runtime-download-spec.ts`, `src/lib/runtime-download-gate.ts`, `src/app/api/runtime-download/route.ts`, `src/components/runtime-provision-dialog.tsx` | [Python environments](https://praxam.readthedocs.io/en/latest/guide/python-environments/) |
| External rate-limit store (Redis, optional) | `src/proxy.ts` | [Security](https://praxam.readthedocs.io/en/latest/security/) |
| Project health dependency auditing | `src/lib/project-health.ts`, `src/components/project-health-dialog.tsx` | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/) |
| Server-side page rendering | `src/lib/render-page-core.ts`, `src/app/api/render-page/route.ts` | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/) |
| Offline OCR (vendored engine) | `public/tesseract/`, `src/components/toolbox/image-to-text.tsx` | [Workbenches guide](https://praxam.readthedocs.io/en/latest/guide/workbenches/) |
