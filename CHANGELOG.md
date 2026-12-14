# Changelog

All notable changes to **Praxam** will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com), and this project adheres
to [Semantic Versioning](https://semver.org).

## [0.4.0] - 2026-12-13

### Added

#### Added — security and correctness hardening

A double code audit raised 101 provable defects; this release lands the security- and correctness-critical ones, all
verified by the consolidated gates at the end of the release.

- **Trust-gate completeness (security)**: Run Cell, Run All, Run All Tests and Debug with Node were never gated — a
  restricted workspace could execute all of them with no prompt. All four now call the trust gate first (ide/page.tsx).
- **Electron hardening**: the screen-capture auto-share matches the window EXACTLY by title (the substring match shared
  any window containing "Praxam" in its name, and the || sources[0] fallback shared an arbitrary window); the persisted
  window state rejects degenerate bounds (a corrupted state file with width:-5 produced a broken window that
  re-persisted forever).
- **Spoof-resistant rate-limit keys (proxy.ts)**: a rotating fake X-Forwarded-For minted a fresh 60/min budget per
  request and could flood the buckets Map; keys are now bounded and fall back to a constant.
- **Caddyfile / Docker publication safety**: a loopback warning header now fronts the Caddyfile (its :81 listener
  publishes unauthenticated /api/run + /api/term to every interface); the Dockerfile gained a non-root USER and a
  HEALTHCHECK, plus a .dockerignore (node_modules/.git/.env no longer bake into the image).
- **Snippets validation caps** (200 entries, 60k chars, 8 tags) and the **pyproject freeze regex** now balances brackets
  (the lazy [\s\S]*?] cut inside requests[security] and corrupted pyproject.toml).
- **rAF-throttle final-value flush**: pointerup settled resize/split drags one frame behind the release position.
- **Console restart race**: restart() read the busy STATE instead of the synchronous busyRef (the file's own warned
  race) — now the ref.
- **AI chat history cap** honors the user's "max messages" setting above 50 (was a silent hard cap).
- **Run-cell one-shot overrides** are cleared AFTER the body is serialized (the old placement silently dropped every
  "Run with…" capture toggle).
- **gh-pages link gate** extracts single-quoted href/src too (broken hand-edited links used to ship silently).
- **DuckDB runQuery generation guard**: a stale response from the previous target file no longer renders under the new
  file's title.
- **CI hygiene**: every job in all four workflows gained timeout-minutes (hung jobs capped at 45m instead of GitHub's 6h
  default) and release-desktop pins bun 1.3.14 like every other job (was `latest`).
- **Publication structure completed from the helpers kit**: SECURITY.md, ATTRIBUTION.md, root requirements.txt +
  robots.txt, .github/FUNDING.yml, tools/ — closing the last gaps against the repository convention.

#### Added — streaming, collaboration and file-safety hardening

Every item below was traced against the actual code (md files were never trusted) and verified by `tsc --noEmit` + the
185-file/3,039-test suite staying green:

- **Tour-above-trust ordering (the "messy together" verdict)**: the first-launch tour now renders ABOVE the
  workspace-trust modal — the Tutorial announces its liveness (`praxam:tutorial-active`) and the trust dialog's
  AUTO-OPEN defers behind the walkthrough; a manual gate open (a Run attempt) still interrupts immediately. The old 6 s
  offline fallback that un-held the gate with the dialog still open (painting z-200 over z-50 mid-question) is gone; the
  grace window now only avoids the boot splash.
- **DOM mirror fidelity + cadence**: the canvas/video/iframe snapshot passes now STAGE their replacements and apply them
  after the repair walk (an in-place replaceWith broke the live/clone pairing and silently skipped the form+scroll
  walk); the content scope's cadence floor dropped 60→40 ms with a quartered tier baseline (sharp content scope ≈ 25 fps
  instead of ≈ 7); the DOM engine's frame POST pipeline is 3-deep (screen stays 2 — bandwidth discipline).
- **Guest cursor stream made non-droppable**: the relay treated the tiny host-pointer presence ops as droppable frames,
  so a frame burst silently froze the guests' cursor; they are control-class now (audience: main), while the host's 50
  ms throttle keeps volume bounded.
- **Read-only + pan guests see their own hand**: the local prediction arrow renders for read-only watchers and pan-tool
  moves too (it never sends anything); it hides on rest on both engines.
- **Chrome-skew detection threshold**: 180/160 px missed compact DevTools docks; 140 px now catches every real dock
  while still clearing 4K-maximized normal chrome.
- **Image/font inlining budgets fixed**: per-image inline cap 8 MB (one huge image used to push every frame past the
  relay's 4 MB op cap and freeze guests' streams); the webfont budget resets per theme cycle (no more permanent
  fallback-font misses); the double-counted image-cache ledger fixed (concurrent same-src fetches no longer evict other
  images early).
- **Token-bucket refill bug**: `rateLimited` re-armed a FULL 8-token bucket on every ≥24 ms admission (sustained ~320
  ops/s instead of the documented ~42); the refill now accrues by elapsed time. Held text queues of departed senders are
  swept (30 s) instead of wedging the maps forever.
- **Hidden-folder delete guards**: `folder-delete`/`file-delete` slugs decoding to `.git`/`.praxam` passed containment
  and could `fs.rm -r` the project's VCS history; both routes reject hidden top-level folders now.
- **Terminal hardening**: `sseResponse` runs the source teardown on the NORMAL completion path (every finished one-shot
  exec used to leak its 20 s keep-alive interval for the process lifetime); the term action whitelist turns unknown
  actions into a 400 instead of silently starting a session.
- **Screenshot Studio SVG sanitizer**: unquoted `onload=` handlers passed the quoted-only regex (stored XSS); the
  pattern now catches unquoted event handlers.
- **Sort-direction inversion (mtime/size)**: the explorer's Modified/Size comparators inverted their menu labels across
  the tree, flat, kind and details views; descending is newest/largest first everywhere now.
- **Fresh-favorite tick self-stops**: the 1 s re-render interval kept re-rendering the 12.7k-line tree forever after any
  star (stale `useMemo`); the memo re-evaluates per tick and the effect's cleanup kills the interval.
- **Editor-tab selection prune**: closing one of a multi-selection left stale ids in the split menu ("Split 3 selected"
  over two live tabs); the prune effect now cleans both sets.
- **Listings cache poisoning**: a `?hidden=1` request cached the hidden-inclusive tree into the single-slot cache and
  fed `.git`/`.praxam` entries to search/run-all/AI for 5 s; hidden listings are never cached now.
- **Join flow stale-state reset + host-ended phase**: a Rejoin after Leave rendered the frozen OLD popup over the door
  card (stale host identity made `showPopup` true during "joining"); a terminal offline status now lands the ended card
  (the doc comment promised it); the ended card no longer promises a remembered door that Leave actually clears.
- **External-change detection e2e**: new `e2e/external-change-detection.spec.ts` — files/folders created and deleted
  through plain `fs` (the OS channel) must appear/disappear in the explorer with NO manual refresh, through the
  watch-dir SSE; the watcher toast's path naming asserted softly (platform-dependent).

#### Added — diagnostics, runs and integrations

The user's remaining report was traced item-by-item against the code (code only, md files were not trusted) and
everything real was implemented, still inside v0.4.0:

- **SSE-push LSP diagnostics**: the 1.5 s diagnostics poll is replaced by ONE long-lived
  `GET /api/lsp/diagnostics/stream` connection per open file — a 250 ms server-side watcher
  (`src/lib/lsp-diagnostics-watcher.ts`, one shared timer for every stream, zero timers while idle) over both managers'
  version counters pushes a fresh event the moment a batch lands; the stream self-closes every 5 minutes and the client
  reconnects (the initial snapshot heals any missed batch); when the stream cannot be established (offline route, old
  deployment, the JSON "off" answer) the hook falls back to the original poll loop unchanged; a settings save
  re-connects the stream so server toggles apply immediately (unit-tested).
- **Bounded-parallel Run-all**: the batch runs MIN(4, files) files at once instead of strictly sequentially
  (`PRAXAM_RUN_ALL_CONCURRENCY`, clamped 1-8) — every child also registers under a per-batch composite key so the
  batch's stop/disconnect sweep kills the WHOLE pool, not only the last spawn (the single-entry overwrite bug the
  sequential loop could never expose).
- **Structured run metadata (JSONL)**: every finished run (single + batch) appends one JSON line to
  `<project>/.praxam/runs.jsonl` — file, language, interpreter, exit code, duration, timeout/stop flags, output byte
  counts, figure count, app version — FIFO-bounded at 2,000 lines, best-effort (a read-only project never fails a run),
  with `GET /api/run-journal` as the read side for the future run-comparison UI (parse/trim/appends unit-tested).
- **Extension commands in the command palette (the fuzzy action API)**: every command a plugin registered (manifest
  contributions or the runtime `registerCommand` RPC) now surfaces as a palette action under a new Extensions group,
  matched with the same fzy scoring the built-ins use and invoked through the permission-checked RPC bridge.
- **Session replay → WebM export**: the replay studio renders the recorded picture track (inflate → CSS stitch → canvas
  at the recorded time offsets, VP9/VP8) to a plain `.webm` file that plays anywhere — no passphrase, no Praxam; the
  button reports render progress and the honest failure cases (no MediaRecorder, no frames) say so plainly.
- **Screen-reader announcement mode for the diff viewer**: DiffView gained an "Announce" toggle — an aria-live summary (
  "Diff loaded: N hunks, +A added, −R removed") plus a focusable plain-language hunk list (location, sizes,
  removed/added lines, capped per side) built by the new pure `lib/diff-announcements.ts` (unit-tested); the visual
  surface is unchanged with the toggle off.
- **Opt-in local-minidump crash reporting**: the desktop build starts Electron's crashReporter ONLY behind an explicit
  Settings ▸ Advanced consent switch (`crashReports: true` in praxam-desktop.json, default off), always with
  `uploadToServer: false` — dumps stay in the local Crashpad folder, nothing ever leaves the machine, and the settings
  row lists how many dumps exist on disk.
- **One-click Dev Container open**: the explorer's folder context menu gains "Open Dev Container" on folders carrying a
  `devcontainer.json` (the three spec locations) — `/api/devcontainer` probes the config + the CLI (minute-cached,
  honest toasts for both missing cases), and the actual `devcontainer up --workspace-folder .` runs in the cancellable
  integrated terminal through the existing term-cd event.
- **Type-safe settings schema (zod)**: a zod schema DERIVED from DEFAULT_SETTINGS (222 keys — it cannot drift from the
  defaults the way a hand-mirrored copy would) now sanitizes every loaded settings blob: unknown keys are DROPPED (the
  stale-key defect class), wrong-typed values fall back to their defaults, and the structured fields (AI providers,
  export sections, spell language) get explicit per-row/per-key tolerant schemas; the sanitized blob re-persists, so a
  corrupted shape heals itself on first load (unit-tested).
- **Relay load-test harness**: `bun run load:relay` (scripts/load-test-relay.mjs) puts hard numbers on the collab
  relay — N simulated guests over SSE while a host posts synthetic frames at a target cadence; the report covers
  delivery ratio, measured fps (median/p95), POST→SSE latency (median/p95/max) and join handshake times.
- **Mermaid diagrams in the docs**: the ReadTheDocs build now renders ```mermaid fenced blocks (sphinxcontrib-mermaid +
  MyST fence mapping, version pinned) — the previously static code blocks in components-reference render, and the guide
  gained 9 new diagrams plus new tables across collaboration, AI, data files, editor, running, workbenches, desktop,
  updates, templates and the project layout (all facts traced from code, banned vocabulary clean).

#### Added — IDE parity features

The 30-item top-tier IDE parity list landed inside v0.4.0 (28 implemented + 2 deferred with notes; every item was traced
in code and unit-tested, never taken from md files):

- **Interactive window (REPL)**: "Run selection" can now target the persistent console kernel (Settings ▸ Editor ▸ "Run
  selection target") — selections execute as REPL cells whose variables survive across runs; the classic fresh-script
  target stays the default.
- **DAP-style debugger parity**: conditional breakpoints (`b file:line, cond`) and logpoints (auto-continue + `{expr}`
  interpolation printed to the output pane) join the existing watch expressions; the pdb cockpit gained per-breakpoint
  condition/log editors.
- **Terminal split panes**: a second live session side-by-side (its own EventSource + input line); the split state
  survives reload through the workspace snapshot; every tab carries a hover "open in split" button.
- **Workspace trust (restricted vs full-execute)**: a workspace starts RESTRICTED — Run, Debug, the console kernel and
  pip installs open the trust dialog instead of executing; editing/browsing/Git stay open; the decision is per-root and
  reviewable later.
- **File-age lens (Git timeline)**: the explorer tints each file by time-since-last-commit (one bounded
  `git log --name-only` walk; hover shows the commit); never-committed files get their own bucket.
- **Signed extension metadata**: every registry entry carries a SHA-256 digest over a canonical manifest projection; the
  shipped table pins the builtins (drift renders a "modified" badge), user plugins get an install-time receipt, and the
  panel shows per-card verdicts (honest scope: tamper-evidence, not third-party code signing).
- **Generic LSP adapter**: gopls / typescript-language-server (tsserver) / rust-analyzer now run behind the SAME
  /api/lsp pipe pyright uses — a generic stdio sidecar (availability-probed, crash-auto-restarting, mock-server-tested)
  serves hover/definition/references/rename/diagnostics for Go/TS/JS/Rust; Python keeps its interpreter-bound pyright
  manager; the editor's LSP gate widened to all five languages.
- **Call + Type hierarchy views**: project-wide AST walks (one fixed Python snippet, bounded) build callers/callees and
  base-chain/subclass trees from the editor's Refactor ▸ menu; rows jump through the existing open-file-line event.
- **Named settings profiles**: full settings snapshots under a name with one-click Apply (writes through saveSettings +
  the settings-saved broadcast) in Settings ▸ Backup; capped at 12, LRU-evicted.
- Also in this set: inline peek definitions (Alt+F12), sticky scroll, Zen/distraction-free, split panes, 3-pane merge,
  local-history restore points, notebook-cells-over-kernel, multi-file staged replace + review, rename-symbol with
  multi-file diff preview, keybinding recorder with conflict detection, palette fzy + MRU + pins, background tasks
  panel, terminal sessions surviving reload, test explorer with pytest badges + coverage overlay, Emmet expansion,
  clipboard ring 0-9, encrypted Gist sync now covering custom keybindings, and the numbered clipboard ring hotkeys.

Also fixed alongside them (traced, unit-tested): the keybinding-recorder import corruption, the Emmet gutter wiring
(`language` scope), the `lint-with-budget` script's broken batched mode (finally actually runnable),
`verify-format-idempotency` (bun alias import), four settings rows missing from the search index, and the max-lines
ratchets re-based to the real counts.

#### Added — command palette, cloud sync and adaptive streaming

The pre-publication request asked for IDE-parity improvements plus a double-check of an external "final review" list.
The list was audited item-by-item against THIS codebase by tracing code only: 10 items were genuinely present here and
are fixed below; 15 were already handled or impossible by design (evidence in VERIFICATION_REPORT.md); the remaining 75
reference LaTeX-studio machinery (CodeMirror, pdf.js client rendering, SyncTeX, ink annotations, presentation mode, a
fancyhdr/theorem/bib toolbox) that has no counterpart in Praxam's textarea-editor + poppler-PDF architecture and are
recorded as not-applicable with the nearest-equivalent evidence. The version stays 0.4.0. The parity improvements that
were missing are now applied:

- **Command palette mode prefixes**: Ctrl+Shift+P now routes by its first character — "@" narrows to the ACTIVE FILE's
  parsed symbols (jump-to-line on pick), "#" quick-opens every PROJECT file (type-as-you-search, flattened from the live
  folders state so watcher refreshes follow), and everything else stays the command list with its "Recently used" MRU.
  The custom modes use a prefix-aware scorer (exact start > word boundary > substring, pinned by unit tests) and keep
  cmdk's keyboard navigation.
- **Encrypted settings-profile sync (GitHub Gist)**: Settings → Backup gained a "Cloud sync (GitHub Gist)" section — the
  current profile is sealed client-side with AES-256-GCM (PBKDF2-SHA256, 250k iterations, random salt/IV per push) and
  stored as a SECRET gist on the user's own GitHub account; Pull decrypts on any machine with the same token +
  passphrase. The PAT and passphrase live in component state only (cleared on every close path), never in storage; the
  gist id is remembered for one-click pulls. Push/Pull share the exact serializer and validation/merge flow the file
  export/import use.
- **Undo persistence upgraded to IndexedDB**: the per-file undo history (already surviving reloads via sessionStorage)
  now dual-writes into a total, never-throwing IndexedDB key-value store — a reload, a restored tab, or a sessionStorage
  quota miss all hydrate from the IDB mirror under the same 40-entry/1.5 MB bounds; blocked storage degrades to the old
  behavior silently.
- **Reader-view revalidation (ETag)**: `/api/reader-view` computes a strong ETag over the raw upstream body + final URL;
  a cached snapshot revalidates with `If-None-Match` and a 304 skips the upstream fetch AND the whole parse5 sanitize
  pass while refreshing the cache's TTL window. The 200-after-revalidation path re-renders from the pre-buffered raw
  (never a second download).
- **Delta auto-updates**: the NSIS `differentialPackage` flag is enabled — electron-updater (already wired for the
  GitHub Releases feed, sha512-verified via latest.yml and the /download page's pinned sha256 digests) now downloads
  only the CHANGED blocks of an installer instead of the whole artifact.
- **System-audio toggle in screen sharing**: the host's session card carries a "Share system audio" checkbox — it
  controls whether the share grant REQUESTS an audio track at picker time, and turning it OFF mid-share kills the live
  audio path immediately (recorder + track) while the video frames continue; the hint is honest about re-enabling
  needing the next share grant.
- **Congestion-adaptive streaming**: the guest popup now MEASURES its stream health (wire-seq holes = relay-dropped
  frames, plus the median inter-arrival gap against the wanted cadence, over a rolling 12 s window) and, while its
  quality knob is "auto", steps the effective tier one rung down the fidelity ladder (sharp → balanced → fast) under
  sustained congestion and climbs back after a healthy stretch — cooldowns prevent oscillation, a static screen reads
  "idle" (never a false downgrade), a manually picked tier is never touched, and the Stream menu discloses the
  adaptation in amber while it is active.

#### Added — documentation clarity pass (tables, diagrams and the two questions users actually ask)

The user-facing guides gained the tables and diagrams that make the two recurring questions answerable at a glance —
every addition is factual content traced against the shipped code, not prose polish:

- **The download guide answers "where is the Praxam icon while it downloads?" with a phase table**: what the browser
  shows while the file is in flight (its own generic placeholder — the in-progress download is an incomplete temp
  file with no embedded icon to read), the moment it completes (the real icon electron-builder embedded in the app
  exe, the NSIS installer, the macOS app bundle and the AppImage), and what it means when a machine paints the
  finished file generically (an association quirk — the checksum, never the icon, is the proof). The section sits
  beside the existing install mermaid and carries a tip admonition naming the expectation explicitly.
- **The site guide documents the Pages pipeline it describes**: a mermaid of the deploy flow (push → the static
  export with the IDE carved out → the .nojekyll/robots/sitemap finish → the deploy gate → the Pages deploy with its
  single stall retry → the public URL), the footer bottom-line anatomy table (the version chip, the license/author/
  tagline line, the support chip, the coffee QR), and the deployment-root rule in plain language — why a root-absolute
  URL on a project-page host resolves one level ABOVE the deployed root and what the gate does about it.
- **The desktop guide cross-links the icon expectation** at its artifact paragraph, so the question is answered from
  both guides that could receive it.

### Fixed

#### Fixed — user-report and full-audit fixes

The remaining reported issues were re-traced in code and fixed where real, and a fresh audit swept the app for 100+
genuine defects (every fix traced before editing, all gates re-run):

- **Trust gate vs first-launch tutorial overlap**: the workspace-trust dialog and the "Tutorial · Step 1 of 5"
  walkthrough used to open ON TOP of each other on a first launch. The trust gate now owns the screen first — the
  tutorial holds (a 1.2 s first-show grace covers the trust fetch) and starts the moment the gate closes (decision or
  "later"), with a 6 s offline fallback so a dead workspace-info API can never mute the tour forever.
- **Malformed site links**: the three `**ossambalaha.github.io/Praxam](…)**` shapes (missing bracket + wrong domain
  text) in docs/index.md, docs/getting-started.md and docs/guide/site.md rendered as literal broken markdown — now
  proper links to hossambalaha.github.io/Praxam.
- **The [statcomp] product-name leftovers**: the run route's truncation marker still said `[statcomp]` where every
  sibling route says `[praxam]`.
- **A11y audit (38 fixes)**: 27 icon-only buttons gained aria-labels (find bars, clipboard rows, image/pdf galleries,
  zoomers, ER-diagram, snippets, scheduler, transform pipeline); three click-only elements (the clipboard-history
  reveal, the DataFrame sortable header, the slowest-lines row) gained keyboard activation + focus-visible states; three
  find inputs regained focus-visible rings; two loading states became announced role="status" regions; three inert
  aria-labels moved onto role="img" icons.
- **Reliability audit (12 fixes)**: three `$&`-style replacement bugs (spell-suggest, editor Replace-All, the HTML
  preview's stylesheet splice) now use function replacers; a corrupted output-cache blob could crash every subsequent
  run-cache write (shape validation added); the nested/sibling venv discovery passed `{withTypes: true}` instead of
  `{withFileTypes: true}` (two dead scans revived); jsonToTypes threw on legal JSON with an empty key; jwtSignHs256
  threw on non-Latin-1 claims; the spell popover had a stale-response race (sequence guard); a double-copy timer race
  and an unbounded suggestion cache are capped/guarded; the settings-profiles store accepted arrays as maps (all saves
  silently no-op'd).
- **API-route audit (20 fixes)**: /api/validate-config validated an EMPTY document on every call (stdin was never
  wired — now staged like /api/convert); Properties on a multi-GB file buffered the whole file (50 MB cap, 400 beyond);
  four routes returned 500 on malformed JSON (now 400); four routes missed the nested-path traversal guards their
  siblings carry; two local-history routes returned 500 + raw ENOENT for a missing snapshot (404); pip
  install/upgrade/uninstall reported success on a NON-ZERO exit (now ok:false); two AI SSE streams leaked their idle
  timer + upstream reader after client abort; the stats route's per-pid CPU map grew forever (50-entry cap); one SSE
  route missed the charset header.
- **Site-pages audit (25 fixes)**: the hero badge and three JSON-LD softwareVersion fields said 0.3.0 (now the app
  version constant); the tour page documented seven keyboard shortcuts that do not exist (Ctrl+Shift+F, Ctrl+F2, Ctrl+R,
  F2, Ctrl+., Ctrl+E, Ctrl+Space) plus a fabricated debug-chip row — all replaced with the real bindings from the
  keymap; "30 more kinds behind it" LSP claims corrected to the five real servers (Pyright, Go, TS/JS, Rust); "22
  themes" corrected to 47; "six steps" corrected to eight; the miniature code pane had invalid Python
  (`x, y = random.random()`); docs/SECURITY.md and docs/features.md links pointed at nonexistent files; the extensions
  spotlight deep-links targeted anchors that did not exist; /tour gained the metadata/canonical every sibling page
  carries.

#### Fixed — console, debugger, LSP, trust and terminal

The full 100-item pre-publication issue list was re-traced against the RUNNING code (code only — md files were not
trusted): 72 items were confirmed real and are fixed below, 2 additional real bugs were discovered during the tracing
and fixed with them, 22 were traced to code that already behaves correctly, and 6 had already been fixed elsewhere in
this release — no code was changed for those 28. The version stays 0.4.0:

- **Console kernel (per-tab sessions, honest submissions)**: each browser TAB now owns its console kernel
  (sessionStorage identity — two tabs can no longer interleave submissions into one queue); a 45 s status poll surfaces
  the idle-TTL recycle the moment it happens ("session recycled after idle — previous variables were cleared") instead
  of failing on the next submission; the console input gained a `%`/`%%` magic-autocomplete popup (alias tables +
  descriptions, full keyboard support); "Run selection ▸ console" now WARNS when the selection leads with a magic,
  syntax-checks the selection first (`/api/lint` E999 — malformed selections never reach the kernel), and every
  submission carries `{filename, startLine}` so tracebacks point at the EDITOR's file and line instead of `<console>`
  (blank-line prefixing preserves exact line numbers; cell-magic bodies offset correctly).
- **Debugger (pdb)**: breakpoint-set failures are now per-line structured `bp-error` events (toast + error state in the
  breakpoint list — pdb's `***` echoes are parsed, no more anonymous stdout); the debug output pane renders through the
  ANSI renderer; logpoint hits highlight their editor line transiently; breakpoints AND their conditions/logpoints
  persist across reloads (per-file store); the breakpoint area gained Copy / Export / Import (JSON round-trip,
  validated + merged); the watch input offers completions from the current frame's locals; "Debug With Node
  (experimental)" launches `node --inspect-brk` for .js/.mjs/.cjs files and surfaces the DevTools WebSocket URL with
  copy + stop; the hierarchy dialog listens to debug frame events and highlights the in-flight frame.
- **Generic LSP adapter (one dispatcher, five languages)**: a single language-gated dispatcher now backs every
  `/api/lsp/*` route — the pyright/sidecar split brain (one document synced into BOTH servers, generic documents never
  closed) is gone; diagnostics reflect the live BUFFER instead of disk; a restart generation counter drives client
  re-sync; server availability probes persist to disk (24 h TTL); `textDocument/documentSymbol` +
  `textDocument/semanticTokens/full` + `textDocument/codeAction` are implemented on BOTH the pyright and generic
  managers (symbols/semantic-tokens routes; quick-fixes render in the editor context menu and apply as text edits);
  per-server enable/disable toggles and a JS→tsserver opt-out ship in Settings; the Diagnostics panel renders a
  per-server status block with install hints.
- **Hierarchy views**: same-file definitions win symbol resolution (duplicate names across modules no longer merge onto
  the first definition — ambiguous rows carry a "?" badge); the project walk is TTL-cached server-side (15 s) with an
  explicit Refresh bypass; callers/callees recurse to depth 5 (cycle-guarded, 400-node cap, collapsible tree UI); the
  dialog is resizable AND pinnable (pinned rows navigate without closing); rows carry a context menu (Go to definition /
  Find references); the walker's dotted-base resolution was fixed (`class A(a.B)` now records `B`, not the module
  segment — verified against the real Python).
- **Explorer / Git file-age lens**: the age lookup key now matches NESTED files (the old `${folder}/${file.name}` key
  never matched subfolder paths — nested files always read "never committed"); ages refetch after every commit and
  project refresh while the lens is on; the lens state persists across reloads; a "Scanning git history…" indicator
  replaces the misleading hollow dots during the walk; a bucket legend renders beside the toggle; folders show a
  median-age badge (collapsed ancestors carry the summary); the mobile explorer gets the lens too; "Last commit" joins
  the sort modes.
- **Extensions**: a per-plugin receipt HISTORY log (install/uninstall/verify entries, capped, shown as a collapsible
  per-card list); the integrity badge is screen-reader labeled (glyphs aria-hidden, aria-label = the explanation);
  modified builtins surface the exact regeneration command with a Copy button.
- **Terminal (a real split)**: the split panes are draggable AND keyboard-resizable (20–80 %, ratio persisted in the
  workspace snapshot); the side pane renders through the main pane's scrollback (link detection), keeps its own ↑/↓
  history, and gains a find bar; the split session restores across reloads (the loader bug that dropped
  `terminalSplitId` is fixed); the Split button became a dropdown (new shell / move an existing session / close); dead
  and empty split panes explain themselves with restart/close actions; a restricted workspace disables the Terminal tab
  (with the same notice in the panel body) — and the side pane's Enter no longer spawns a stray shell (its input wrote
  to an action the route never had).
- **Workspace trust (identity + audit + server mirror)**: the "later" dismissal persists (24 h cooldown — the dialog no
  longer re-opens every session); trust decisions are double-keyed by a `.praxam/project-id` identity so a moved/cloned
  project KEEPS its decision (with a restore notice); every decision/dismissal/adoption is audit-logged (capped, shown
  as "Recent decisions" in the dialog); the explorer's Open-in-Terminal / Run-in-Terminal / pdb-in-terminal /
  Run-in-Console paths respect the gate (they used to bypass it entirely); a server-side mirror enforces the
  spawn-capable routes (`/api/run`, `/api/term` start, `/api/debug`, `/api/debug/node`, `/api/hierarchy`,
  `/api/git-file-ages`) once a workspace is explicitly restricted (fail-open for fresh checkouts — documented); the
  trust dialog is translated (EN/AR).
- **Settings profiles (safe to apply)**: Apply now snapshots the CURRENT settings into the history first (undoable) and
  migrates stale keys through the same pipeline a cold load uses; single-profile Export/Import (JSON, name-collision
  suffixing, validated); profiles sort by last-applied with an "applied <time>" note and a "current" badge; profile
  Delete/Overwrite and the backup-zip import confirm before replacing anything; the search-index drift guard now catches
  dynamically-built row labels (the extractor extension surfaced 32 unindexed quick-action rows — all indexed).
- **Editor core**: undo evictions announce themselves (throttled toast per reason — depth cap, persistence cap, 1.5 MB
  drop); Emmet is reachable from the command palette AND works in the FileViewer where HTML/CSS files actually open; CSS
  abbreviations landed (40+ property aliases, multi-value, unit letters, hex expansion, `!important`); `!`/`html:5`
  expand the HTML5 boilerplate; the clipboard ring shows per-entry slot badges and its 0-9 chords are documented in the
  shortcuts help.
- **Security**: SSE streams authenticate through single-use 60 s tickets under token mode (the two EventSource routes
  could never send the Authorization header — they 401'd); the single-instance rate-limiter contract is documented at
  every deployment surface (docker-compose, Caddyfile, proxy) with a replica warning; the builtin integrity table can be
  Ed25519-SIGNED at generation time (`PRAXAM_INTEGRITY_SIGNING_KEY`) and verified at runtime (fail-closed on tamper,
  no-op when unconfigured).
- **Tests / CI**: new e2e specs for the LSP status surface (with a CI job that installs typescript-language-server so
  the gated semantic check actually runs), workspace-trust gating (fresh auto-open + gated Run + trust-unlocks-run, and
  a seeded no-dialog path), and the terminal split lifecycle; the collab/menu verify scripts run in CI against a booted
  server; `ratchet-max-lines` actually parses the eslint config now (its regex never matched — it always reported
  "holds"); the changelog is canonically structured (one Added/Changed/Fixed/Deferred per release) with a release-time
  cross-check script.
- **Traced, already correct (no code changed)**: run-selection console targeting + queue filenames, kernel interrupt
  (SIGINT survives), cell history, inline figures, grid-bridge error surfacing, the breakpoint list itself, logpoint
  `{expr}` escaping, `npx --no-install` (no network), the LSP status route's purity, integrity-table CI drift checks,
  receipt verification memoization, uninstall receipt cleanup, the Split tooltip, PTY-less Ctrl+C (SIGINT channel
  ships), column selection (Shift+Alt+drag), the Insert/overtype toggle, the CSP header + report-only twin,
  workspace-info proxy rate limiting, the sidecar crash-test backoff (tunable, fast), and the hierarchy route's
  path-safety (no root param exists).

The full-suite e2e pass ALSO caught two pre-existing publication bugs outside the 100-item list, both fixed: the
Settings ▸ Advanced tab crashed the WHOLE PAGE (a Radix `SelectItem` rendered outside its `SelectContent` on the "Run
selection target" row — every Advanced-tab visit died to the error boundary), and four pre-existing specs had drifted
from the live UI (the API Client item moved into Tools ▸ Workbenches, "Documents/Notes.txt" was consolidated under
"Data & Docs", the collab pointer spec's stream helper double-locked its reader, and the narrow-width spec burned its
whole budget re-waiting for a once-per-context tutorial).

#### Fixed — live collaboration blockers

The four remaining user-reported blockers, re-traced against the RUNNING app (code only — md files were not trusted;
every fix was reproduced live in a two-browser session through the real relay) and closed. The version stays 0.4.0:

- **Help ▸ external links navigate directly ("remove open in modal")**: the three external destinations (View On
  GitHub / Read The Docs / Support The Project) no longer open the in-app "how to open" chooser with its "Open in modal"
  iframe preview — one click navigates straight to the external page in a new browser tab (`noopener,noreferrer`). All
  three sites send `X-Frame-Options: deny`, so the modal stage could only ever reach its refusal fallback while charging
  an extra click; the chooser dialog, its reader-view fallback machinery and its state/effects were removed from the
  menu bar (the reader-view libs and their tests stay server-side and drop out of the client bundle — the open-URL HTTP
  route itself is gone, the pure sanitization pipeline lives on in `src/lib/reader-view-core.ts`), and the dead
  reader-view i18n keys left the dictionary (the drift-guard test holds EN/AR parity).
- **Live host cursor on the guest (DOM engine — "i don't see the cursors and when to move the mouse")**: DOM frames ship
  only on VISUAL CHANGE, so the cursor position riding frame metadata (`cx`/`cy`) went stale the moment the host's
  screen was quiet — a moving host mouse over an idle workspace rendered NOTHING on the guests. A new tiny
  `{kind:"pointer"}` presence op now streams the host's physical pointer (frame coordinates + an in-region flag) at a 50
  ms cadence, droppable under congestion exactly like a frame; the relay validates it like every presence op, only the
  host's id is trusted, the host's pointerout/blur hides the guest's arrow, and the popup paints it whenever the local
  hand is still (the single-cursor prediction keeps priority while the guest moves). The arrow's label now tells the
  truth about WHO it is — "You" (the guest's own color) while predicted locally, the host's name+color when echoing the
  owner's hand — so the mirrored owner cursor can never masquerade as a second personal mouse again.
- **The guest's own pointer visible over the screen-share video**: with the screen engine streaming, the guest's OS
  cursor is `cursor-none` over the popup surface and no synthetic arrow rendered for that engine — the guest's moving
  mouse was INVISIBLE ("in the mirror when screen sharing i can see but when i move the mouse, i don't see it"). The
  local prediction arrow now renders for BOTH engines; on the screen engine it is purely the guest's own hand and
  auto-hides 700 ms after the hand rests (the video pixels already carry the owner's real cursor, so nothing lingers as
  a frozen second mouse).
- **Content-scope DOM cadence doubled ("slower than the other option … flickering in the DOM like refreshing the DOM not
  smooth")**: the content scope serializes a few dozen elements into a ~2 KB deflated frame, yet it ran at the APP
  scope's tier baseline (sharp ≈ one frame per 150 ms ≈ 6.7 fps — big visual steps that read as slow flickering
  refreshes). The content scope now halves the tier baseline and runs at a 60 ms floor
  (`DOM_CONTENT_INTERVAL_FLOOR_MS`), so continuous typing/scrolling streams at up to ~16 fps of small steps; APP scope
  keeps the full baseline + the 80 ms floor (whole-shell captures are the expensive ones).

Verified live (two Playwright browser contexts through the real door): the guest's arrow follows the host's mouse across
an idle screen with ZERO new frames shipped (pointer ops alone); moving the host's pointer outside the mirrored region
hides the arrow; 20 content mutations stream 20 frames; the screen-engine guest sees a "You" arrow while moving and none
after resting; the explorer picks up externally created AND deleted files (0.3 s / 0.4 s measured); Help ▸ external
items `window.open` the destinations directly with no dialog, and
`bunx playwright test e2e/collab-remote-display.spec.ts` passes end-to-end (door gate → popup → stream → injected
click → mode switch → leave).

#### Fixed — external-review items

- **Menu bodies localized (EN/AR)**: the menubar's ITEM labels, section headers and title tooltips — the entire long
  tail the translated trigger labels used to front — now ride the i18n dictionary (659 keys, EN/AR parity enforced by
  the drift-guard test), from File ▸ New Folder… through Help's last entry. Dynamic values (theme names, engine names,
  counts, chords) stay as-is by design; the HONEST SCOPE note now names the actual remaining tail (settings row
  labels/hints, toasts, dialog bodies).
- **Explorer shift-range selects only VISIBLE rows**: a Shift-click range used to slice the folder's ENTIRE file list —
  silently selecting files hidden inside COLLAPSED subfolders. The range now walks the flattened VISIBLE row list
  (`VisibleRangeSlugs`, pure + pinned by tests); a hidden anchor (its folder collapsed after being set) degrades to a
  plain select.
- **Shift-select anchor is visible**: the range-start row now carries a small emerald dot with a "Range start" tooltip,
  and the anchor clears wherever the selection is consumed (cut/copy/move/delete/favorite/split/Clear-Selection) — the
  anchor state moved out of its handler-only ref.
- **Git-status refetch storm**: the `/api/git-status` effect refires on every folders identity change (each watcher
  event) with no staleness window; it now honors a 10 s completed-fetch window, still always fetching on initial load,
  project switch, and every user-driven path (commit dialog, Git menu).
- **Binary-preview extension drift**: the drop-preview's inline extension regex (which had already drifted — `.avif`
  missing) was replaced by SHARED constants in `lib/file-capabilities` (the classifier's image set + the historical
  extras); the classifier table and the drop preview now read one source (parity pinned by tests).
- **Zip conflict report shows the full list**: the extraction warning toast keeps its short body but gained a "Show all
  N" action opening a scrollable dialog with every collected entry error — the "+N more" dead end is gone.
- **Streaming file downloads**: `/api/file` and `/api/download` no longer buffer the whole file in RSS (`fs.readFile`) —
  both serve from `createReadStream` with the stat's size as the exact Content-Length, so a 1 GB log streams through and
  the browser gets a real progress bar.
- **Per-room join-gate budget**: the collab door-password failure window is now keyed per IP AND per room — a valid
  credential for one room can no longer interleave successes to reset the brute-force budget against every other room's
  password (the GET join and every POST action both honor it).
- **Amortized rate-limit eviction**: the API proxy's stale-bucket sweep no longer runs a full inline registry scan on
  every request past 10,000 buckets — it is time-gated (one pass per 30 s) and batch-capped (≤ 1,024 deletions per
  pass).
- **Word/char chip on narrow bars**: the footer counts now condense to "1,234w · 5,678c" below the lg breakpoint instead
  of vanishing — the full form and tooltip stay on wide bars.

#### Fixed — platform-limit closures

The last documented remainder — the platform-limit items earlier sections had left open with their reasons — was
re-traced in code and everything a patch CAN close is now closed; the version stays 0.4.0. Each item carries its
verification in the consolidated gates listed at the end of the release:

- **Streamed SANITIZATION (the whole-document limit)**: `/api/reader-view` no longer waits for the upstream download to
  finish before the first sanitized byte leaves — the new `StreamedSanitizer` re-runs the exact audited pipeline (parse5
  parse → tree-walk sanitize → serialize → absolutize → srcset → base/CSP/relay/landmark injections) after each
  downloaded increment and releases the provably stable new suffix as Html lines while the body is still arriving. The
  stability discipline is explicit: a suffix is released only while everything previously emitted remains a byte prefix
  of the newest rendering, the cut never ends inside the MOVABLE trailing end-tag run (a truncated table's implied
  `</tbody></table></body></html>` jumps after the rows that arrive later), and the 2 MB cap now aborts the upstream
  download mid-stream instead of paying full bandwidth for a page that will be rejected. In the rare case late tree
  construction reshapes an already-emitted prefix, the stream sends one authoritative `Reset` line carrying the full
  document. The final document is ALWAYS the one the audited pipeline produced over the complete input — streaming only
  moves the already-stable part of it onto the wire earlier.
- **Progressive in-frame painting (the opaque-origin sandbox limit)**: the old "contentDocument write path" could never
  work — the reader frame is sandboxed WITHOUT `allow-same-origin`, so the parent's writes are blocked in every real
  engine and every stream fell back to the full-srcDoc-on-Done render. The relay script that the sanitizer already
  injects (the only executable the reader frame ever runs) gained a second job: PAINT RECEIVER. The parent boots the
  frame from a shared bootstrap document (`lib/reader-relay` — the identical CSP + relay constants the server injects)
  and streams the sanitized chunks INTO the frame through `{PraxamReader: "paint", Op: begin/chunk/done}` postMessages —
  which cross the sandbox boundary the parent could never write through — and the frame's own relay transcribes them
  with `document.write`, rendering the page progressively while it is still downloading, inside the same sandbox with
  the same CSP (no remote loads, no form submits, default-src 'none'). A relay-ready/relay-done handshake gates it: no
  ack → the buffered full-srcDoc fallback renders on Done exactly as before, and the painted document and the fallback
  are byte-identical by construction. A `Reset` repaints the authoritative document in one step.
- **Persistent reader cache (the per-session memory limit)**: reader snapshots now survive reloads — the newest bounded
  set (≤ 6 entries, 10-minute TTL, ≤ 1.2 MB total HTML budget so a 2 MB snapshot simply re-fetches instead of evicting
  the settings/history pool) mirrors into `praxam.readerCache.v1` and primes the in-memory cache on mount, so repeat
  opens after a reload serve from cache with zero network. Corrupt, foreign and expired payloads load as empty; a
  blocked or quota-exceeded storage degrades to the old per-session behavior without a throw.
- **Localization coverage doubled on the established pattern (the EN/AR scaffold limit)**: the i18n dictionary grew from
  the menu/AI/chrome surface to the full SETTINGS DIALOG chrome (all seventeen tab names, the search placeholder, the
  clear/reset/export/import/revert/cancel/save actions) and the full READER VIEW chrome (the notice bar, the history
  back/forward labels, the open-live-site button, the JS-shell notice, the streaming line) — EN and AR, same RTL shell
  flip, and a new drift-guard test (`i18n-wiring.test.ts`) scans the tree so a dictionary key nothing consumes fails CI
  instead of looking like translated chrome. The long tail (every settings row label/hint, tooltips, toasts, dialog
  bodies) remains honestly English — the pattern and the drift guard make extending it mechanical.
- **Reader stale-stream race (found by this release's self-review)**: a superseded reader fetch kept reading its NDJSON
  stream to the end and then pushed ITS document onto the reader history — clobbering the newer in-reader navigation the
  user had just followed. A superseded stream now cancels its fetch as soon as the next navigation begins; only the
  newest navigation ever commits.

Still platform-locked (documented, not code-closable): server-side SPA rendering for the reader (needs executing the
page's own JS — the script-free reader shows the initial HTML and the JS-shell notice stays); cross-origin iframe DOM
serialization (labeled placeholders are the honest rendering); exact screen-engine cursor geometry under a docked
DevTools (unknowable from the web platform — disclosed live); full localization of the settings row labels, tooltips and
dialog bodies beyond the translated chrome (content-scale work on the guarded pattern).

#### Fixed — editor, reader, desktop and debugger completions

The last remainder of the 100-issue list, re-verified by TRACING CODE ONLY (md files were not trusted), then closed —
the version stays 0.4.0. Every item below carries its verification in the consolidated gates listed at the end of the
release:

- **Multi-cursor undo granularity (the all-or-one gap)**: Settings → History → "Multi-cursor undo granularity" now
  offers **Grouped** (default — one Ctrl+Z reverts the whole multi-cursor batch, VS Code semantics) vs **Per cursor**
  (one undo group PER edited caret, so each Ctrl+Z steps back through the batch one cursor's edit at a time and the
  native caret lands on the reverted cursor's own row; redo re-lands the post-edit caret set).
- **Smart Paste under multi-cursor**: a convertible clipboard (CSV / JSON / URL → Python) pasted with extra carets
  active now opens the SAME conversion dialog, and the chosen conversion inserts at EVERY caret through the
  `applyToAllCarets` batch (one undo group); non-Python files and non-convertible text keep the raw multi-caret paste.
- **Wrap-aware modifier-click placement**: Alt/Ctrl+click on a WRAPPED long line maps the pointer through the
  inverse-geometry twins (`logicalLineOfVisualRow` / `logicalColOfVisual`) — the clicked VISUAL row resolves to its
  owning logical line and column instead of the old row==line guess that could land the caret on the wrong line.
- **Terminal keyboard-zoom parity**: after clicking into the terminal, Ctrl+= / Ctrl+- / Ctrl+0 now adjust the CODE font
  exactly like the Ctrl+wheel rule always did (the keyboard region tracker no longer labels the terminal as output).
- **Streaming reader delivery**: `/api/reader-view` now answers with a streamed NDJSON pipeline — the notice bar and
  skeleton paint from the META line the moment upstream headers land, the sanitized document arrives in 64 KB Html
  chunks consumed with `res.body.getReader()` (no whole-payload `JSON.parse` main-thread stall), and the Done line
  completes the cache/history entry exactly as before. (The two limits this section left open — sanitization waiting for
  the whole download, and the contentDocument paint path — were closed in the platform-limit closures above: the
  streamed `StreamedSanitizer` and the relay's in-frame paint receiver.)
- **In-reader link navigation**: links clicked INSIDE the reader frame no longer escape to the browser — a relay script
  (the only script the sanitizer-then-inject pipeline ever allows) forwards the href to the modal, which navigates the
  reader through the same pipeline and pushes a real history entry (Back/Forward now walk in-content navigation). Form
  submits are held, not posted.
- **Screen-share AUDIO channel**: `getDisplayMedia` now requests audio; when the user grants it, an opus MediaRecorder
  sidecar (24 kbps, 500 ms slices) ships base64 chunks through the relay as a droppable, never-cached, never-replayed
  `audio` op — and the guest popup plays them through MediaSource with a mute/volume control, seq-gap resilience (brief
  gap, then re-sync) and an honest "playback unsupported" note where MediaSource is missing.
- **Docked-DevTools cursor disclosure (screen engine)**: a non-standard window chrome shape (side/bottom-docked DevTools
  or split panels) is detected host-side; the host gets a one-time toast advising to undock for exact tracking, every
  guest sees an amber "Cursor approximate (non-standard window chrome)" badge, and the badge clears live when the panel
  is undocked. (Exact geometry is unknowable from the web platform — the offset is disclosed instead of silently wrong;
  the DOM engine's existing compensation is untouched.)
- **PDB locals on the stopped line**: every live pdb stop now ships the frame's local variables (bounded: dunder-free,
  ≤40 vars, 2 KB per repr, 16 KB total, state-machine-parsed from `locals()` — nested strings and brackets survive); the
  editor renders them as inline-value chips at the end of the stopped line (the same inlay family as the run-value
  hints) and hovering a variable name shows `name = value` with a "pdb" source badge — cleared on resume, stop, or a
  frame in another file.
- **Two-run STATE diff**: the debugger persists the LAST TWO traces per file (pair-capped at the same 500 KB budget),
  and the run-diff timeline gains a "Variables (final state)" section — the two runs' final locals side by side with
  changed markers (and an inline note to record traces when either run has none). The stdout/figures diff is unchanged.
- **Degraded-watcher refresh cadence**: while a volume's watcher is flaky (SMB-style error loops), the client now runs
  the silent tree refresh every 30 s until it heals — the degraded toast's claim is now true, and there is zero added
  polling on healthy volumes.
- **Installer inline port validation (NSIS)**: an invalid Advanced-mode port now shows the exact reason INLINE in red
  under the field, preserves the entered text, keeps the field enabled, and re-focuses it (5 attempts, then the
  announced Basic fallback) — the modal retry-rebuild that discarded the entry is gone.
- **First-run port prompt for macOS / Linux / portable**: targets with no installer options page (dmg / AppImage / deb /
  portable) get a one-time native prompt at first launch — "Use default port (3333)" writes the config, "Pick later in
  Settings" defers to the in-app setting; a marker makes it one-time per install.
- **Deep-link registration at build time**: electron-builder's `protocols` entry now registers `praxam://` in the macOS
  Info.plist and Linux desktop files at build time (the runtime registration stays as the belt to that suspenders).
- **Real per-run sandbox (Linux bubblewrap)**: Settings → Advanced → "Run in sandbox (Linux bubblewrap)" is a REAL
  isolation profile — read-only system mounts, writable project directory only, tmpfs /tmp and HOME, no network, dies
  with the server. Requests are fail-safe: unavailable (non-Linux or bwrap missing) aborts the run with an explicit
  error instead of silently running unsandboxed.
- **Download-page digest VERIFICATION**: each artifact's "Verify" button now streams the release from GitHub, computes
  SHA-256 in-browser (crypto.subtle, live progress) and reports Verified ✓ / Digest mismatch ✗ inline — the digest table
  is now checkable, not just displayed (the /download route's CSP admits exactly github.com and
  objects.githubusercontent.com for this; every other route keeps `connect-src 'self'`).

#### Fixed — editor engine, coverage and collaboration deep-fixes

The platform-level remainder the audit documented is now APPLIED in code (the project version stays 0.4.0 — this hardens
the release). Each item below was verified by tracing the implementation, and every new engine carries a unit suite:

- **Box/column selection (Shift+Alt+drag)**: the editor gesture the multi-caret engine was missing — dragging a
  rectangle places one selection per visual row through the same extra-caret machinery the modifier-click uses (the head
  row rides the native selection). Wrap-aware end to end: the pointer maps back into the buffer through the NEW
  inverse-geometry pair (`logicalLineOfVisualRow` / `logicalColOfVisual`, `lib/editor-geometry`) so a band over a
  wrapped long line lands on the right VISUAL rows, tabbed columns snap to the tab grid, and rows past the file's end
  dedupe onto one caret (typing never inserts N duplicates). Esc cancels mid-drag; a plain click dismisses the committed
  set.
- **Find/replace across a live multi-caret set**: the caret set now RIDES the edit instead of being collapsed — offsets
  before the replacement stay, ones after shift by the length delta, ones inside land just after it (`remapExtraCarets`,
  `lib/caret-insert`). Replace-all applies every match at once, and both paths record the pre/post caret SET in the
  shared multi-caret undo pair, so Ctrl+Z restores the set as it stood before the replace and redo re-lands the remapped
  one.
- **Tabstop snippets under multi-caret**: a trigger word before the native caret expands the body at EVERY caret in one
  batch (trigger-bearing carets get the rendered snippet; the rest keep the plain indent unit). The extras then
  collapse — the merged TABSTOP TOUR owns the caret: one session whose ranges are every expansion's placeholders,
  grouped by tabstop number ($1 of every site first, then $2…, $0 last), cycled with Tab, ended by Esc or any edit.
- **Vim visual-mode paste**: `p` / `P` over a selection replaces it with the register's content (previously the key fell
  through to the editor). The full shape matrix — charwise register over a span (cursor on the last pasted char),
  linewise register over a span (vim's `viwp` line split), linewise selection replaced whole — plus the classic register
  swap (the replaced text becomes the unnamed register, so `v`p` twice swaps two blocks), the count repeat, and
  dot-repeat.
- **At-rest relay storage (the collaboration relay)**: the relay now KEEPS the last validated frame per room (sealed
  ciphertext, freshness-TTL'd) and serves it to every connecting client straight after their hello — a guest whose popup
  REFRESHES gets the current picture immediately instead of a blank stream until the host's next heartbeat; a newer
  frame replaces the stored one, an expired one is never replayed. The documented boundary stays honest: rooms are
  ephemeral and the per-room session secret is random per room, so a cross-PROCESS replay is cryptographically
  impossible by design.
- **DevTools-docked offset compensation**: docking/undocking DevTools (any window resize) now CANCELS the pending
  tier-spaced capture and re-origined frame ships ~one frame out (16 ms) — a guest click in the old 120 ms debounce
  window used to map through the STALE capture-root origin and land offset; worse, a capture timer already pending
  swallowed the resize's request outright.
- **Per-guest focus isolation**: each guest's last-clicked focusable is remembered host-side, and their key/text ops
  dispatch at THEIR element — two guests can type into two fields simultaneously without fighting over the single host
  `activeElement` (a textarea's keydown handler is on the element, so the editor reacts even while another guest holds
  the host focus). Dead/disabled records drop; the map is bounded like the flood buckets.
- **Session Replay frame recording**: the host engine announces every shipped frame on a window event, and the recorder
  samples it (≥700 ms spacing, 120-frame cap, drop-oldest) as a `frame` track inside the encrypted recording — the
  studio's replay surface now shows THE PICTURE at the playhead, decoded exactly the way a guest popup decodes a live
  one (inflate → CSS-channel cache → stitch → blob/data URL). Frames stay out of the narrative tracks/log; the whole
  recording is still passphrase-sealed on export.
- **True branch coverage**: the run tracer records the ARC set (from-line → to-line per file) alongside the executed
  lines — an if/elif/while/for header that executed with only ONE distinct out-arc is a PARTIAL branch (the decision
  never went both ways). The gutter gains a THIRD mark — the amber dash-pattern strip (data-coverage="partial", the
  color-blind pattern layer) beside the emerald hit stripes and the red miss dots — and the Coverage tab's branch list
  becomes the arc-derived union of unexecuted decisions and partial branches (the line-only heuristic remains the
  fallback for arc-less legacy data).
- **PDB-style variable values while stepping (run-state in the editor)**: the time-travel debugger's CURRENT step now
  flows to the page (`onStepChanged`), and the editor's run-value inlay layer prefers the step's locals over the run's
  final variables — the inline values follow the scrubber, per line, updating as you step (the recorded locals are
  reprs, so a step's inlay reads `x = 42`; a typed run variable keeps `: int = 42`).
- **Run-history intermediate-state stepping**: the last recorded trace of a file is persisted (sessionStorage,
  size-capped, per folder+file) and the debugger offers to RESUME it when reopened — the finished run's intermediate
  states stay browsable after the panel (or the page) closed, with the full stepping UI and nothing re-run.
- **A general migration story for praxam.* localStorage keys**: one versioned, ordered registry
  (`lib/storage-migrations`) now owns key renames — applied once per boot at the root provider (forward-only: a move
  runs only when the old key holds a value AND the new one is empty; unreadable payloads drop). The previously ad-hoc
  `praxam.outputZoom` → per-tab map migration moved into the registry; the versioned `.v1` renames (bookmarks, plots,
  schedules, session, profile column widths) are registered for any install that still holds pre-v1 values. Future
  renames append a row and bump the stamp.

Deliberately NOT applied at the time (platform limits — kept documented with their reasons; four were closed by the
editor, reader, desktop and debugger completions section above: screen-share audio, the macOS/Linux/portable first-run
port prompt, per-run filesystem sandboxing via Linux bubblewrap, and the multi-cursor Smart Paste conversions): SPA
rendering in the script-free reader (needs executing page JS server-side); cross-origin iframe serialization in DOM
frames (the browser forbids reading cross-origin frame DOM); full localization beyond the EN/AR scaffold (content-scale
work).

#### Fixed — editor, external edits, output panel and settings hardening

One pass over the shipped tree that closes the remaining code-level gaps — each item traced in code, not docs:

- **Editor & multi-caret**: the extra/native caret overlay now uses the same SOFT-WRAP row math as the spell layer
  (`editRowPrefix` + `visualPositionOf`), so carets and multi-caret selections land on the correct visual rows of
  wrapped long lines and a selection spanning wrapped rows renders one rect PER visual row; the overlay carets
  BLINK at the native caret's cadence (reduced-motion honored); modifier-click column snapping accounts for
  letter-spacing (the glyph advance, not the raw char width); `applyToAllCarets` places the native caret
  synchronously (the old `requestAnimationFrame` placement raced a keystroke landing in the same window); extra
  carets whose lines become folded are dropped (they used to sit beneath fold covers); **Ctrl+Alt+Up/Down** walks
  the caret set (VS Code's next/previous-caret traversal); vim mode and multi-caret are composable (while extras
  are active the multi-caret handler owns the keys); the AI-completion pause under multi-caret gained a visible
  chip + an `aria-live` announcement; the completion popup's geometry falls back to the LAST measured glyph width
  instead of the raw monospace guess; and **PASTE under multi-caret** inserts the clipboard text at EVERY caret
  through the same `applyToAllCarets` batch as typing (one undo group — the native paste used to land at the
  native caret only, leaving the extras at stale offsets; the Python Smart Paste conversions were later extended
  to multi-caret in the editor, reader, desktop and debugger completions section above).
- **External edits & the Explorer**: an external rewrite of a file with UNSAVED in-app edits now surfaces a
  conflict banner (`Load disk version` / `Keep mine`) instead of a silent last-write-wins, and a CLEAN buffer
  silently resyncs; externally deleted files close their ghost tabs (with a toast naming them); an external change
  to the OPEN file re-runs its lint pass; the fallback watcher reconciles in a bounded cascade when it adopts new
  directories (a brand-new nested tree appears in ~2 s, not the next 30 s tick) and TELLS the client when the
  volume is flaky (SMB-style death loops → one "watcher unstable" toast); the refresh toast shows the hidden-count
  whenever one exists; drag-import reads show a per-file progress banner; renames/moves rewrite the recent-files
  history; ZIP imports report per-entry failures (skipped, oversized, traversal) instead of one generic error.
- **Output panel**: the whole readback body scales via CSS zoom (text, figures, tables AND inline-action hit
  targets — the mpld3 companion rides the same scaling), not just the three `<pre>` elements; the zoom level is
  remembered PER bottom tab (Output and Console each keep theirs — `praxam.outputZoomTabs`, migrated from the old
  scalar); Ctrl+wheel over the TERMINAL zooms the code font again (the router's own contract, restored); the
  global Ctrl+A never falls back to selecting panel chrome; Ctrl+C on an empty panel says why instead of silently
  doing nothing; `displayCleared` is announced to screen readers; the render-limit notice gained **Show more**
  (each click triples the shown window) and the byte-cap notice links straight into Settings → Advanced; both
  resize handles reset on double-click.
- **Reader view**: an EMBED PREFLIGHT (`/api/reader-view?probe=1`) reads the destination's headers BEFORE the
  iframe mounts — a confirmed refusal skips the watchdog guessing game and goes straight to the reader; the
  snapshot cache (10 min, newest 6) serves repeat opens with zero refetch; srcset is SANITIZED (candidates
  absolutized, dangerous schemes dropped) so high-DPI images keep their resolution; JS-built SPA shells are
  detected and explained in-reader; the reader keeps an in-modal BACK/FORWARD history; a restrictive CSP is
  injected into the snapshot; and the sanitizer is now a REAL HTML PARSER pass (parse5) — the regex layer remains
  only as the pre-shrink and the fallback, and malformed-markup evasions (comment-split tags, attribute-name
  tricks) are neutralized by the tree walk.
- **Collaboration**: flood control is PER GUEST (one guest's pointer stream can no longer starve another's);
  the host's mirrored arrow HIDES when the pointer leaves the mirrored region (it used to clamp to the frame
  edge and sit there); DOM-frame placeholders for cross-origin iframes carry the hidden frame's URL; the guest
  popup badges the MIRROR SCOPE (Workspace content vs Whole app) and a SIMPLIFIED MIRROR warning when the
  serialization walk hit its cap; the stream auto-adapts its quality tier to the measured relay RTT (congestion
  steps sharp → balanced → fast, recovery steps back toward the user's pick — the setting itself is untouched);
  destructive guest clicks (delete/remove/clear-shaped controls) ask the HOST first (Settings → Collaboration →
  Confirm destructive guest actions, default on); guest typing during a run's `input()` lands in the stdin box
  regardless of the host's focus; guest key forwarding composes with IME (the composed string rides one text op);
  a live mirror→individual switch shows a "Syncing view mode" transition; the activity feed keeps 120 entries
  with a Show-all expander; the relay caps pending frames per client so a frame burst cannot starve presence;
  the DOM mirror redacts password/secret inputs and strips `data-redact="block"` subtrees (the Settings dialog
  marks itself — an open settings page is never streamed in app scope); and door-password attempts are rate
  limited per IP at the route (10 failures/60 s → 60 s block).
- **Desktop**: the installer's port field reports invalid entries and re-asks (up to three tries with the exact
  reason — the third falls back to Basic with an explanation), never silently substituting 3333; the serving port
  is editable IN-APP (Settings → Advanced → Desktop server port — written to the user-data config, no elevation
  needed; macOS/Linux gain the same capability the installer's Advanced mode gave Windows); `electron-updater`
  is wired (download/restart prompts against the GitHub Releases feed, fully guarded so dev/offline degrade
  silently); a TRAY icon (show + quit) ships; and `praxam://open?folder=&file=&line=` DEEP LINKS are registered
  with the OS — a second launch forwards its link to the running instance and jumps to the file AND line (the IDE
  handles the `line` param).
- **Run/Python**: auto-run-on-change stands down while a time-travel replay is active; a
  requirements-vs-interpreter divergence check runs once per project (`/api/env-drift`, pip freeze cached 5 min)
  and warns with the missing/mismatched counts.
- **Web/PWA**: the offline experience restores the folder tree (`/api/folders` joins the runtime cache), so the
  PWA's offline start page actually reopens the last project; the service worker's registration URL is stamped
  with a build id (`build-id.json`), forcing immediate worker freshness checks instead of the 24 h throttle;
  find-in-files discloses its match cap (both the quick palette and the find-and-replace dialog); per-file undo
  timelines survive a reload (sessionStorage, 40 entries / 1.5 MB per file, restored only when the disk still
  matches the stamp); and the clipboard history gains time-based expiry (sensitive-looking entries 30 min,
  ordinary 24 h) with secret-shape masking (provider key prefixes, PEM blocks, Luhn-valid card numbers,
  high-entropy tokens render masked with an explicit reveal).
- **Settings**: a drift-guard unit test now scans every static `SettingRow` label against the search index (a
  future row without an entry fails CI instead of going invisible); the settings profile exports/imports as JSON
  (settings + collab/focus/shortcut/appearance companion stores); each page gained **Reset This Page**; every
  Save pushes the previous blob into a 10-entry REVERT history; search can be scoped to the current tab; and the
  shortcuts tab lists any pre-existing double-bind in a live audit (the recording flow already refuses new ones
  — the stale "not wired" note is gone).
- **Accessibility & security**: a guaranteed-contrast focus ring (light/dark pairs) floors every theme family;
  coverage chips carry a PATTERN overlay (stripes for hits, dots for misses) so the executed/unexecuted
  distinction survives color blindness; the reader/preview frames gained landmark structure; the update feed
  surfaces every release asset's sha256 digest (pin-able before download); published snapshots can carry a
  provenance note (Settings → Capture → Snapshot provenance, default on) naming the source project, date and
  version.

#### Fixed — follow-up code-audit fixes

A second pass over the SAME 100-issue list, this one tracing the SHIPPED 0.4.0 tree file-by-file and closing
what the earlier hardening sweep left half-landed or over-claimed (all verified by `tsc --noEmit`, the full unit suite,
the lint budget and a production `next build`):

- **Editor & multi-caret**: the FIRST (native) caret is now VISIBLE from the instant extras engage — the
  modifier-click placement and Ctrl+D seed the native-caret overlay directly (preventDefault meant no select
  event ever fired; the ref is also synced synchronously so the mirror guard reads the fresh caret set) — and
  the overlay clears on toggle-off/file switch; modifier-click snapping no longer DOUBLE-COUNTS letter-spacing (the
  probe-measured char width already includes it, so the added spacing snapped one cell off); **Tab under
  multi-caret** inserts the indent at every caret (or collapses to the single-caret Smart Tab when any caret
  holds a selection) instead of falling through to the single-caret snippet path and stranding the extras at
  stale offsets; Shift+Tab collapses the extras before the dedent; find/replace COLLAPSES an active
  multi-caret set before shifting the buffer (replace-all/replace-current used to leave stale extras editing
  wrong cells); the signature popup is suppressed under multi-caret like the completion popup; `mcGroupRef`
  and the native mirror reset on file switch; the inline-AI/peek anchors reuse the LAST measured glyph width
  instead of the raw monospace guess; Ctrl+Alt+Up/Down announces the caret's ordinal and line/column through
  the live region; the editor coverage gutters carry the same hit/miss PATTERN attributes as the Output panel
  chips; and Smart Paste stands down while extras are active (the viewer's onPaste then applies the clipboard
  at every caret — the interceptor used to hold the paste into the single-caret dialog).
- **Output panel**: the ⌘= / ⌘- / ⌘0 KEYBOARD path is now region-aware (focus in the bottom panel adjusts the
  OUTPUT zoom through the same `adjustOutputZoom` the buttons/wheel use — it always adjusted the code font);
  the byte-cap notice's "Raise the cap" deep-link opens the PYTHON tab where `maxOutputBytes` actually lives (it landed
  on Advanced and the user had to hunt); the dead `data-zoomed-pre` attributes were removed.
- **Reader view**: the back/forward HISTORY actually grows — destinations switched inside one open modal push
  onto the stack (the reset-on-every-destination left the buttons permanently disabled with one entry); the
  iframe's onLoad no longer promotes a frame to "loaded" while the server EMBED PROBE is still pending (a
  header-refusing site used to flash as loaded for a beat before the probe flipped it); the reader body renders
  as a framed light "page" on the app's themed surface (the raw white-on-dark seam is gone) and the snapshot's
  `<body>` carries `role="main"` plus a navigation landmark on the notice bar.
- **Collaboration**: the mirrored host arrow now HIDES when frames stop carrying cx/cy (it used to freeze at
  its last in-region position and read as a stuck ghost cursor); the destructive-click gate covers ALL THREE
  click-family ops (dblclick and contextmenu used to bypass it) and a `confirm` throw now DENIES instead of
  injecting the destructive click; key/keyup forwarding honors the IME composition guard; the flood limiter
  gained per-key buckets (auto-repeat throttled, distinct keys never dropped) and a bounded map; click-family
  and key ops are rate-limited per guest like pointer/wheel/text.
- **Explorer/files**: the flat-mode watcher adopts BFS shallow-first to depth 8 (the same cap the listing
  walks — it stopped at 4 while claiming parity, so changes below depth 5 waited for the 30 s reconcile); the
  hidden-count toast is computed from the FULL listing (the fetch always asks `?hidden=1` and the visible tree
  is filtered client-side, so the "(+N hidden)" suffix is accurate with the toggle OFF too); the open
  NON-Python file revalidates its disk copy on every tree refresh (a `contentVersion` counter feeds the
  FileViewer — clean buffers adopt silently, DIRTY buffers get the same `Load disk version` / `Keep mine`
  conflict banner the Python editor has); the FileViewer's undo timeline persists across reloads like the
  Python editor's; folder-row drops and the Properties-dialog upload drive the SAME per-file import-progress
  banner the root-area drop has; the NEW-PROJECT zip path returns per-entry extraction failures (and the
  archive-tools extract toast surfaces the entryErrors it used to drop on the floor).
- **Settings**: the search-index drift guard actually MATCHES rows now — its old regex could not cross the
  `>` inside `icon={<Icon/>}` and matched ZERO rows (the guard passed vacuously); the extractor is a small
  JSX-aware scanner and four genuinely unindexed rows (session restore, the three collaboration defaults) were
  added to the index; the double-bind AUDIT renders unconditionally (it was nested inside the conflict banner
  block and invisible until a live conflict happened).
- **Run/Python**: auto-run-on-change stands down while a PDB session is live too (the diagnostics panel now
  sets the same `data-praxam-debug` beacon the time-travel debugger sets — only the debugger ever did).
- **Desktop**: the tray gained **Run current file** (dispatched into the page over the no-preload bridge; the
  IDE runs the open file through the same handler the Run button uses); the phantom `praxam:deep-link`
  CustomEvent comment and the dead if/else in DeliverDeepLink were corrected to the navigation reality.
- **Web/PWA/perf**: the three heaviest core surfaces — the folder tree, the Python editor and the split pane —
  are now CODE-SPLIT chunks with panel skeletons (they shipped in the IDE's initial bundle; the dialogs were
  already split); clipboard-history reads now PRUNE expired entries (sensitive values' 30-minute TTL used to
  hold until the next copy event); the update-check client parses and carries the feed's ASSET DIGESTS (they
  were dropped on the floor — the reminder points at the /download page and the page renders GitHub's live
  sha256 per artifact in its checksum table); and the live-preview document embeds an explicit CSP meta (object-src
  'none' + the sandbox-mirrored scheme allow-list — the sandbox alone left plugin content and odd
  schemes unconstrained).
- **Platform cleanup**: ten `praxam:announce` dispatch sites that had NO listener now route through the
  action-announcement pipeline (visible toast + the screen-reader live region — format failures and the
  undo-mode switch were dead events); docs/guide/editor.md no longer claims box selection exists.

#### Fixed — editor, formatting and explorer polish

- **Editor auto-indent engine** rebuilt structure-aware: nested blocks (an `if` inside a function) keep their outer
  indentation instead of collapsing to column 0; multiline container literals, function definitions, call arguments
  and cascaded brackets receive hanging indents at the CONFIGURED width (2 spaces by default); the statement-after
  comment spacing (default 2 spaces) is applied by auto-format. The **Enter key** on a blank line now inherits the
  enclosing block's level (the root cause of statements landing at column 0 mid-function), and the re-indenter lifts
  the syntactically impossible first body line back into its block (a `):` header can never legally close onto a
  column-0 statement).
- **Format Document** now respects the configured indent width instead of forcing 4 spaces, and separates imports
  from the code body by the configured number of blank lines (default 2); auto-format no longer requires multiple
  passes to converge, auto-indent/auto-format keep the current viewport instead of jumping to the last line, and
  auto-indent no longer triggers the auto-import popup on completion.
- **Multi-cursor placement** fixed: the first Alt+Click no longer counts twice, the browser's default Alt behavior
  is suppressed, and the modifier (Alt or Ctrl) is configurable in Settings → Editor.
- **Ctrl+S in edit mode** stays in edit mode. Line-level clipboard operations added: with the caret on a line and no
  selection, Ctrl+X cuts the whole line, Ctrl+C copies it, and Ctrl+V pastes it on a new line below, pushing the rest
  of the code down. Ctrl+A is context-aware in view mode (editor code or output text, depending on cursor position).
- **Zoom fidelity**: indent guides, ruler and inlay hints now track the zoom level in BOTH view and edit modes (an
  edit-mode measurement probe was added); the navbar zoom readout updates live; the output area zooms with the mouse
  wheel over it; inlay hints gained a Settings toggle and no longer overlap code at zoom.
- **Explorer**: external filesystem changes (files added/deleted outside the IDE) are detected by a self-healing
  watcher; the hidden-files toggle hides again on the second click; the refresh count excludes the synthetic
  project-root row (no more "3 folders" for 2 folders).
- **Drag & drop split into two zones**: dropping onto the explorer imports into a targeted folder/subfolder (with
  root-shadow fallback outside folders); dropping onto the editor area previews the file without importing.
- **Settings search** shows the current effective values — including the UNSAVED in-dialog draft (change the ruler
  to 0, search "ruler", see 0, not the old 75) — no duplicate rows, and one ruler setting renders one ruler.
- **Run guard**: running with unsaved edits prompts Save & Run / Discard & Run (plus a one-click auto-save-on-run
  toggle, default off, persisted in Settings).
- **Per-project persistence**: run outputs are stored in `<project>/.praxam/outputs.json` and travel with the
  project; the pinned interpreter is remembered per project (`.praxam/interpreter.json`) with a fallback-plus-warning
  when the env is missing on another machine.
- **Usages lens** recomputes from the live buffer, so line numbers stay accurate after unsaved edits.
- **UI polish**: the Dependency Manager "free" chip no longer touches the content above it (both scroll views
  reserve the chip's corner); modal X closes on a single click; the output/diagnostics rail auto-fits its width; the
  collapse and tab-label toggles share one row; the Support dialog auto-fits narrow viewports; Help links (View on
  GitHub, Read the Docs, Support) offer in-app modal or external browser opening; the contact email is updated
  app-wide.
- **Collaboration**: guest cursor rendering is engine-aware (no double cursor, no offset), the DOM-frame mirroring
  path is complete and smoother, and the shared-input path no longer drags.
- **Desktop installer**: a Basic/Advanced mode choice (Advanced pins the serving port, default 3333).
- **Docs**: `SECURITY.md` renamed to lowercase `security.md`, all docs pages follow one format, the README was
  slimmed (the Features inventory moved to and expanded in the documentation), and the first launch no longer
  auto-loads a default project.

#### Fixed — multi-cursor rendering, Ctrl+A honesty and reader fallback

- **Multi-cursor, the full trio**: the FIRST (native) caret now renders exactly like the extra carets (same color,
  width and metrics — the browser caret is hidden via `caret-color: transparent` while a multi-caret session is
  active, and an overlay draws the native caret in the same style); a modifier-click that lands exactly on the
  native caret's spot no longer stacks a second caret there ("select the first cursor twice"), and Ctrl+D never
  pushes a duplicate range. **Multi-cursor undo** is now one transaction: the whole per-caret edit lands as ONE
  undo group (`applyToAllCarets` pushes a single `pushGroup` instead of one engine entry per caret), so a single
  Ctrl+Z reverts every caret's change at once and restores the pre-edit caret SET (undo re-lands the pre-extras,
  redo re-lands the post-extras) — no more partial undos that "go to other lines".
- **Context-aware Ctrl+A tells the truth when there is nothing to select**: pressing Ctrl/Cmd+A with no file open,
  in an empty output area, or outside both text panes now toasts "Nothing to select" (with a tailored line for
  each case) instead of silently no-op'ing; the empty output panel's focused handler does the same. When there IS
  output, the output body (or its readback) is selected — never the whole IDE document.
- **Output zoom mirrors the editor toolbar exactly**: the same − / level / + group (h-8 bar, w-8 buttons, w-10
  mono level cell, matching tooltips), the same multiplicative ×1.15 step (÷1.15 down), the same 60%–250% clamp —
  one consistent step for the buttons, the Ctrl+wheel path and the +/- keys; clicking the level cell resets to
  100%.
- **"This site refuses to be embedded" got an intelligent fallback**: when an external destination blocks framing
  (X-Frame-Options / CSP — nothing can bypass that), the modal now automatically fetches a sanitized READER VIEW
  through the new `/api/reader-view` route: the server fetches the page (no CORS, no frame policy applies),
  strips every executable surface (scripts, inline handlers, `javascript:` URLs, iframes/objects/embeds, srcset),
  absolutizes every URL against the post-redirect address and injects a `<base>`; the modal renders the snapshot
  in a fully inert sandboxed frame (no `allow-scripts` by construction) with a notice bar, a loading skeleton and
  an honest "open the live site" fallback when the fetch itself fails. SSRF-guarded (loopback/private/link-local
  targets refused), 2 MB / 10 s bounds.
- **Housekeeping**: the session-debug probe scripts were removed from the tree; two unused imports left by the
  earlier sweep were pruned; the per-file max-lines ratchets for `code-viewer.tsx` and `menu-bar.tsx` were
  re-based with documentation. The DOM-mirror content scope (themeless, HTML-only), the guest-side single-cursor
  presentation (`cursor-none` + client-side prediction), the frame↔host coordinate mapping (screen-engine
  monitor/window shapes), the double-buffered frame presentation, the self-healing external-change watcher and
  the Basic/Advanced installer (port 3333 default, `praxam-desktop.json`) were all re-verified in place.

#### Fixed — tour, save-run and zoom verification fixes

- **First-launch tour waits for the app**: the tutorial overlay used to mount while the boot splash was still up —
  it now starts only after the loader has faded and the workspace is painted.
- **Save & Run / Ctrl+S keep the edit mode**: saving a non-Python file (FileViewer) no longer flips to view mode —
  the buffer re-seeds with the saved text so the dirty state stays truthful; the autosave mirrors the formatted
  text into both buffers.
- **Ctrl+A is fully context-aware**: the editor textarea keeps its native select-all (both modes), the view-mode
  code and the output readback select via a last-clicked-region tracker, and a Ctrl+A outside those areas does
  NOTHING — the browser can no longer sweep the whole IDE document.
- **Multi-cursor (Sublime semantics)**: modifier-clicking the SAME point removes that caret (toggle-off), a plain
  click dismisses the whole set, the modifier's browser default is always swallowed, no completion/ghost popups
  while several carets are active, and the Settings → Editor modifier row is actually WIRED now (it was never
  passed to the editor).
- **View-mode squiggle geometry survives edit-mode zooms**: the measurement effect re-runs on every view/edit
  flip, so zooming in edit mode and switching back no longer renders zigzags, spell chips, ruler and find rects at
  the pre-zoom geometry.
- **Settings search draft precedence**: an entry with a value reader owns its display (the Ruler alias renders
  On/Off from the DRAFT), so searching "ruler" after setting it to 0 shows the live value, never the parked 75/80.
- **Auto-indent/format never touch the viewport**: the FileViewer formatter and every Python path re-pin the
  caret line and scrollTop after the rewrite (the textarea seal used to park the caret at the end and scroll to
  the last line); the menubar Auto-Indent routes Python through the editor's engine instead of a dead
  FileViewer-only event.
- **Inline-comment spacing joins Auto-Indent**: `reindentPython` output runs the same `formatCommentSpacing` pass
  Format Document honors (`df = len(observed) - 1# Calculate the DOF.` → two spaces), in the editor, the menubar,
  the Explorer right-click and the notebook cells.
- **Enter-key scope detection**: block-EXITING statements (return / pass / break / continue / raise) dedent the
  new line; open brackets nest (+1) and a closing continuation line returns one level; the `:` block-open check
  is comment- and string-aware (`x = 1  # note:` no longer opens a block). Blank-line inheritance applies the same
  rules (a blank line after `return` inherits the PARENT level).
- **Per-project run archive**: every finished run is also filed into `<project>/.praxam/outputs/` (one JSON per
  run, FIFO-capped, 40k-char fields) and listed in the Run history drawer's "From this project" section —
  restoring one reloads its stdout/stderr into the output panel. The store route restores the active project
  root before any read/write.
- **Output zoom buttons**: the output panel header gains the − / level / + / 100% cluster (the twin of the
  editor toolbar's), driving the same persisted `praxam.outputZoom` as Ctrl+wheel.
- **Open-in-modal gets a skeleton and an honest refusal state**: the embedded preview shows shimmering skeleton
  rows while loading, and sites that send X-Frame-Options / frame-ancestors (GitHub, Read the Docs, Buy Me a
  Coffee) show a "refuses to be embedded" card with a one-click external open instead of a blank white page. The
  release sweep found the deeper blank-page cause — the app's OWN CSP `frame-src` blocked every external https
  frame, so even embeddable destinations painted white; the directive now allows https: (http stays blocked, and
  the modal's iframe remains sandboxed).
- **About The Author** dialog widened (widened from `sm:max-w-lg` to `sm:max-w-2xl`).
- **DOM-frame mirroring scope**: the DOM engine now mirrors the WORKSPACE content (editor + output) as clean
  themeless HTML by default — no host theme classes, no theme variables, no whole-page CSS, no IDE chrome — with
  a Settings → Collaboration → "DOM mirror scope" switch back to the full-app remote-desktop mirror. The far
  smaller subtree also makes the capture measurably cheaper.
- **Guest frame flicker**: the remote display renders through a 2-deep double buffer — a new frame lands on a
  fresh <img> above the still-painted previous one, so a src swap can never blank the surface; read-only rooms
  hide the guest's OS pointer too (the mirrored host cursor is the single mouse on screen).
- **Screen-engine click offset**: whole-MONITOR shares are detected and mapped through the window's screen
  position (screenX/screenY) instead of assuming the frame is the app window — the fixed mouse-offset report
  on the "other approach".

#### Fixed — content-scope mapping and collaboration polish

- **Content-scope mouse offset**: DOM frames now carry the capture root's viewport origin (`ox`/`oy`) end to end —
  capture, relay validation, guest input mapping, ghost cursor and the host's mirrored pointer all translate by
  it. The content scope's root sits inside the app shell, so without the origin every guest click landed up-left
  of its target and the host's cursor painted down-right of the real one (the "mouse if offseted i think?"
  report); the host pointer now rides frame-relative and clamps to the frame edge instead of floating in the
  margin.
- **Collaboration actually streams in development builds**: the guest popup's unmounted guard was never reset
  after React StrictMode's mount → cleanup → remount pass, so every frame commit no-op'd and dev sessions sat on
  "Waiting for the host's first frame…" forever (production never double-mounts, which is why CI passed). The
  guard resets on every effect setup.
- **Plain (content) mirror is truly themeless**: the captured clone strips inline `style` attributes and class
  lists in plain scope — syntax colors, theme fonts and absolute overlay geometry used to bleed straight through
  a frame that had no stylesheet to counter them; the guest now reads a clean plain-HTML document.
- **Content scope never falls back to the whole app**: with every tab closed the capture root used to silently
  become document.body (with plain styling still on), mirroring the entire unstyled IDE shell; the welcome
  screen now carries the capture root itself, and a missing root skips the frame instead.
- **DOM-engine cadence and cost**: the auto fps cap rises 8 → 10 (matching the screen engine — the DOM mirror read
  noticeably laggier, "slower than the other option"), and live canvases re-snapshot at most twice a second
  instead of re-encoding their pixels into every single capture.
- **One mouse in the guest, always**: the synthetic cursor hides while the pan tool is active (the pan hand
  un-hides the OS pointer, and the frozen arrow next to it read as a second mouse), and the ghost-cursor TTL
  sweeper reads the shared constant instead of a drifted hardcoded copy.
- **Format Document / Auto-Indent get a busy state**: both menubar items and the editor right-click Format ▸
  submenu show a spinner, swap to "Formatting…/Re-indenting…" and disable until the op completes (a second
  trigger is refused mid-flight). A direct-DOM busy beacon paints the state during the blocking re-render of
  long buffers — the menubar re-render alone could never land mid-freeze — and the busy flip bypasses the
  menubar's 120 ms update debounce so the item state is on screen before the heavy pass starts.
- **Right-click Auto-Indent parity**: the edit-mode context menu's Auto-Indent File now runs the same engine as
  the menubar (block-level re-indent PLUS the inline-comment spacing pass) instead of a bare `reindentPython`
  that left `…- 1# note` untouched.
- **Docs and defaults agree**: the collaboration settings tab and store comments claimed the screen engine's
  auto tier was 15 fps — both engines resolve to 10, and the text now says so.
- **CI / actions / deps**: GitHub Actions upgraded to their current majors (checkout v7, upload-pages-artifact
  v5, deploy-pages v5, upload-artifact v7, softprops/action-gh-release v3 — v2 is EOL on the deprecated Node 20
  runtime), Next.js pinned forward to ^16.5.1 (the December security line) and @playwright/test to ^1.65.2.
  New unit coverage pins the frame-origin mapping math.

#### Fixed — the publication-gate blockers (`bun run check` on a machine with a desktop build)

The reported `bun run check` failure was traced to its exact mechanism (the report itself was pasted and read
file-by-file), and every item below was verified by re-running the full gate suite on this tree with a planted
`dist-desktop/` build output present:

- **The lint gate no longer walks the packaged desktop build**: after `bun run desktop:build`,
  `dist-desktop/win-unpacked/…/.next/standalone` holds thousands of minified server chunks. The flat-config ESLint
  ignores covered `node_modules`/`.next`/`out`/`build` but NOT `dist-desktop` (flat config does not read `.gitignore`),
  so `eslint .` linted the bundler's output — the report grew past `spawnSync`'s 1 MiB stdout cap and the runner died
  with `spawnSync node ENOBUFS`, failing the whole `check` script. `eslint.config.mjs` now ignores `dist/**` and
  `dist-desktop/**`, and `tsconfig.json` excludes the same two trees so `tsc --noEmit` can never walk the packaged
  `.d.ts` chunks either. The lint runner additionally runs eslint with a 64 MiB stdout buffer, so even a future
  large-but-legitimate report prints instead of crashing the gate.
- **The real lint debt behind the buffer crash was fixed, not budgeted away** (the budget is zero, so each of these
  blocked `check`): the env-sync pyproject freeze regex's useless `\[` escapes inside character classes (six warnings —
  the regex keeps its exact balanced-bracket semantics); the DuckDB workbench's run-query generation guard, which
  incremented a counter but never compared it (the stale-response guard the release notes claimed — every state write
  now gates on the generation, and a target switch retires in-flight queries); the snippets validation caps, which
  existed as dead code never called by POST (the 200-entry / 120-char-name / 60k-char / 8-tag caps now actually run, and
  a full library returns a readable 400 instead of growing past the cap); the console restart callback's leftover `busy`
  state dep (the gate reads the synchronous ref); a dead `nextSelected` Set in the tab-close selection prune; and the
  favorite-highlight tick, whose cache-buster memo dependency was replaced by computing the cheap fresh-favorite test
  inline (removing both the lint warning and the stale-memo hazard, with the render-driver counter's unused value
  dropped).
- **The three max-lines caps were re-based to the shipped counts** through the repo's own `ratchet-max-lines` tool
  (ide/page.tsx, folder-tree.tsx, collab-session.tsx — the delivered tree sat 49/10/13 lines above the last recorded
  caps from untracked feature wiring), each with a dated reason comment in `eslint.config.mjs`.
- **Root cleanup, every deletion verified unreferenced by tracing**: the stale root `requirements.txt` (a duplicate of
  `docs/requirements.txt` still pinning the `sphinxcontrib-mermaid==0.9.2` line that breaks under Sphinx 9 — the exact
  break this release's docs pin fixed; nothing references the root copy: ReadTheDocs, the README and CONTRIBUTING all
  point at `docs/requirements.txt`); the empty `python_scripts/zzz-watch-probe.txt` watcher-test artifact; and the two
  one-off `scripts/verify-format-idempotency.mjs` / `verify-indent-user-cases.mjs` debug runners whose cases are
  permanently covered by `format-additions.test.ts`, `format-post-quotes.test.ts` and `indent.test.ts` in the wired unit
  suite (no package.json script, workflow or doc ever ran them).
- **`ATTRIBUTION.md` describes THIS project**: the file shipped with another project's content (a dual MIT/CC-BY-SA
  anatomy-app attribution: quiz banks, Wikimedia diagrams — a helpers-kit leftover that named the wrong project
  entirely). It is rewritten from the installed dependency metadata: the bundled application stack, the dev toolchain,
  the vendored 7-Zip 16.02 console binary (LGPL-2.1 with the unRAR restriction), the OFL fonts, the docs toolchain, the
  runtime-integrated tools (Pyright and the other language servers are user-installed, never bundled) and the project's
  own assets — and it is now linked from the README's license section, where no link existed at all.
- **Release-date consistency**: `CITATION.cff` reads `date-released: "2026-12-13"` (the release date this section
  carries), so the citation, the changelog heading and the archived `docs/changelog/0.4.0.md` page agree on one date for
  v0.4.0.

[0.4.0]: https://github.com/HossamBalaha/Praxam/compare/v0.3.0...v0.4.0

#### Fixed — run-journal trim cost and sidecar pipe teardown

Two suite-stability defects surfaced by the delivered tree's own gates on Windows, both traced to mechanism and both
re-verified by the full suite:

- **Run-journal append cost (the bounded-window test timeout)**: the trim gate compared the file against a static 2
  200 × 160 = 352 KB byte estimate while a real journal line weighs ~215 bytes — after the first trim rewrote the file
  to 2 000 lines (~430 KB), the file sat ABOVE the gate forever, so every subsequent append paid the full O(file)
  read+parse+rewrite (463 consecutive rewrites in the unit test — 2.4 s on Linux, past the 5 s timeout on Windows, where
  the timed-out test's still-draining writes then raced the cleanup rmdir for the reported ENOTEMPTY). The gate is now
  calibrated from the file's own measured average line size (the 160 default stays as the early-fire floor, so a
  crossing is never missed): a probe that fires while the file is still inside the window recalibrates and appends
  without the rewrite, and a real trim re-arms the gate past the 10 % hysteresis margin — the O(file) pass runs once
  per ~200-line crossing, never per append (the bounded-window test dropped 2.4 s → 0.37 s and now asserts the honest
  contract: the file trims into the [2 000, 2 200] hysteresis band, FIFO-contiguous, newest surviving).
- **Sidecar stdin EPIPE (the unhandled-error noise)**: `send()` wrapped `stdin.write()` in try/catch, but a pipe write
  racing the child's death (the KILL_SERVER crash tests, `shutdown()`'s SIGKILL right after the exit notification) fails
  asynchronously — the socket's `error` event fired with no listener and rethrew as an uncaught EPIPE. The child's stdin
  now carries an error listener at spawn (a dead pipe during teardown is expected; the exit handler owns the recovery).

#### Fixed — the 0.4.0 release blockers (the workflows, the .deb script, the changelog gate)

The release push and its re-run surfaced four distinct CI failures; all release-blocking, all traced to this release's
own edits and re-verified:

- **The invalid ci.yml + release.yml (duplicate `timeout-minutes`)**: the CI-hygiene edit that gave every job a
  `timeout-minutes` cap added a SECOND copy in the two workflows' first jobs — GitHub rejects the whole file before any
  step runs ("Invalid workflow file … 'timeout-minutes' is already defined"), failing every CI and release run at parse
  time. The duplicates are removed; a duplicate-key scan across all four workflow files now passes clean.
- **The .deb build's missing `postinst-deb.sh` (ENOENT on the linux runner)**: `.gitignore`'s `build/*` un-ignored only
  `build/installer.nsh`, so the deb target's `afterInstall` script (`build/postinst-deb.sh`) was never committed —
  electron-builder's FpmTarget reads that file before any compile step and the linux job died in ~1 s with ENOENT. The
  script is un-ignored, and a scratch-repo staging proof confirms BOTH `build/` packaging scripts now track.
- **The delivery zip equals the tracked tree**: the zip had been shipping git-ignored machine state
  (`python_scripts/.praxam/` runtime state, `tsconfig.tsbuildinfo`) — harmless to git but a drift hazard (a zip-only
  file looks shipped when the runner can never see it). The packaging exclusions now mirror the `.gitignore`, and a
  two-way proof (zip ⊆ tracked AND tracked ⊆ zip) holds. Every repo-file reference in all four workflows was also
  cross-checked against the tree (the missing-script class) — all resolve.
- **The changelog gate's wrap-blindness (the `check:changelog` failure at lines 1069/1071)**: the release gate tested
  each Deferred bullet's tracking/standing-replacement note against the bullet's FIRST physical line only — but
  commit-time formatters hard-wrap prose, and on the wrapped changelog exactly two bullets carried their note past the
  wrap width on a continuation line (a false failure that blocked the suite AFTER all 3,039 tests had passed). The
  note regex now runs on the bullet's logical text (wrapped continuation lines are joined first): both the wrapped and
  the one-line-per-bullet shape pass, and a note that is genuinely absent still fails. The checker also accepts an
  optional path argument so the rules can be exercised against fixtures directly.

#### Fixed — the real-runner CI debut (four failing jobs, twelve e2e specs)

The workflow-parse fixes let the CI jobs actually EXECUTE for the first time — and that first real run surfaced a new
batch: the Windows installer build (NSIS warning 6010 treated as fatal), the e2e suite (12 specs), the LSP sidecar job
and the verify-live job. Every one was reproduced locally, root-caused and fixed; the NSIS fix is proven with the
runner's own vendored NSIS 3.0.4.1 binary:

- **The Windows installer build died on `warning 6010` ("install function PraxamAdvancedToggle not referenced")**:
  electron-builder compiles `build/installer.nsh` TWICE — the installer pass and the uninstaller pass
  (`-DBUILD_UNINSTALLER`, where the template's `.onInit` takes the WriteUninstaller branch and never expands
  `customInit`). In that second pass the advanced-mode dialog callback and its state vars had zero references, so
  makensis zeroed them out and `-WX` (warnings-as-errors, electron-builder's default) aborted the build. The include now
  gates the installer-only vars and function bodies with `!ifndef BUILD_UNINSTALLER` (the command-line define is
  visible inside the include); a two-pass proof compiled with the vendored NSIS 3.0.4.1 the runner downloads shows
  BOTH passes clean under `-WX` — the 6010 (functions) and the follow-on 6001 (vars) the gate would have hit next.
- **The LSP sidecar never answered (and never could)**: `resolveLspDocument` tested the request's file slug for a
  generic-sidecar language through `deslugifyish` — a local dash-based mirror of the OLD slug scheme — but slugs have
  been base64url for a long time, so every `.ts`/`.go`/`.rs` slug decoded to garbage, the language gate returned null,
  the route lost its `anyKind` opt-in and the strict `.py` guard rejected the file ("File not found inside
  python_scripts/" for a file that exists). Every generic-sidecar route (references, definition, rename, semantic
  tokens, document, diagnostics, code actions, symbols, warm) was dead on arrival; the CI job's tsserver warm-up loop
  polled a route that always 400s. The test now uses the real `deslugify`; a cold `POST /api/lsp/references` on the
  rebuilt standalone server answers 200 in 1.4 s with exactly the two semantic references (definition + usage, not the
  same-name string the text-search fallback would list).
- **The verify-live job's Console-tab timeout (30 s on `scripts/verify-refresh-and-menus.mjs:163`)**: the bottom
  panel's Console tab only renders for an ACTIVE PYTHON file, and the script opened Notes.txt LAST — the active file
  was a .txt, the tab never appeared and the click starved. The script re-activates the HelloPraxam.py tab before
  opening the bottom panel (its section-B also waited on a join-password placeholder that no longer exists; it now
  matches the door-password prompt's current text).
- **The Save As regression spec's cleanup delete 400'd — a real API asymmetry**: `/api/file-create` accepts the ROOT
  pseudo-folder (the `.` slug the Save As picker and `/api/folders` use for project-root files), but
  `/api/file-delete`'s hidden-folder guard rejected ANY name starting with a dot, `.` included — a file saved at the
  project root could never be deleted through the route (the spec's self-heal delete 400'd, then the next run's save
  of the same name 409'd on the leftover). The guard exempts exactly `.`.
- **Six spec-drift failures in the e2e suite** (the specs, not the app): the menu-tooltip specs pin the
  styled-tooltip surface but never enabled the menu-tooltips setting (OFF by default — they now seed it); the
  external-change specs still `goto("/")`, which is the marketing landing page since the public site shipped (they now
  load `/ide/?project=default`); the Run All spec asserted a hard-coded "7 passed" against a Getting Started folder
  that ships 14 runnable files today (the count is now read from the tree); and the clipboard-history spec's copy
  button carried an aria-label ("Copy this entry to the clipboard") that drifted from its title and the spec's
  contract ("Copy this entry BACK to the clipboard") — the accessible name now matches.
- **The external-change-detection fixes surfaced a real watcher-refresh bug**: the explorer refresh coalesce (a silent
  watcher-driven refresh arriving within 1.5 s of a completed one was DROPPED — the mutation-echo dedup)
  also swallowed genuine external changes that landed inside the window, and nothing retried them until the 30 s
  degraded backstop: a file deleted in another editor within 1.5 s of any other change kept showing in the tree for
  up to half a minute. A coalesced silent refresh is now DEFERRED, not dropped — one trailing refresh runs at the
  window's end, so a burst still costs one fetch while its LAST event is never lost. (The same specs also needed
  their probe folder EXPANDED first — a fresh context boots with every folder collapsed, so the probe file's row
  could never render; the specs now expand it like every other tree-driving spec.)

#### Fixed — the 0.4.0 release run

The release tag's own CI run failed three lanes: the e2e suite (4 specs), the Windows desktop build (NSIS) and the
Pages deploy (a platform timeout). Every failure was reproduced locally, root-caused and fixed:

- **The Windows installer build aborted at `FileWrite expects 2 parameters, got 6`** (makensis, `customInstall`
  macroline 7): the `praxam-desktop.json` payload escaped its JSON quotes asymmetrically — the OPENING quotes were the
  `$\"` escape, the CLOSING ones a bare `\"`, and NSIS treats a bare quote as the string TERMINATOR (backslash is not an
  escape there), tearing one argument into four tokens; the stray backslash would also have corrupted the JSON itself.
  Every literal quote in the payload is now `$\"` on BOTH sides. (The interim fix then swapped the write onto a
  `FileWriteANSI` instruction — a misread of the manual: no such instruction exists in ANY NSIS release, and the
  next build died at `Invalid command: "FileWriteANSI"`; see the release re-run section below for the real rule.)
- **Two failing e2e specs were a spec-contract bug plus shipped test residue**: the css-view spec's self-heal delete
  passed the probe file's raw NAME to `/api/file-delete` — the API takes base64url SLUGs (every sibling spec does this
  correctly), so `deslugify("CssCacheProbe.css")` decoded to mojibake, the delete 404'd, the create then 409'd on the
  leftover, and the spec edited the STALE disk file instead of the fresh buffer. The delete now passes the slug. The
  repo also shipped the residue itself: 29 test-run artifacts under `Getting Started` (formatted probe CSS files,
  stress outputs, verify scripts), `.praxam/runs.jsonl` (1,408 run lines), `outputs.json`, 90 archived run outputs and a
  `projects.json` pointing at the author's local machine — all removed or reset, so the tree now ships the seven
  teaching samples per folder and the seven documented `.praxam` state files only.
- **The diff-support edit-colors check was a single-shot CI flake**: the spec queried the edit backdrop once after a
  fixed 1.2 s pause; on a slow runner the backdrop's mount trails the visible textarea past that window and the
  one-shot probe read `tokens: -1` with no retry. The backdrop is now polled (`waitForFunction`, 15 s) before the
  stats snapshot.
- **The settings-save row-count check asserted the wrong thing**: it counted the tree's MOUNTED virtual rows
  before/after the save — the tree re-renders across the save's folder refresh, and a ±1 mounted-row delta under
  different screen metrics is not a created file (the test's own comment conceded the tree may legitimately list
  files). The invariant now compares the SERVER listing (`/api/folders`) before/after — the actual "no file was
  created" contract — beside the unchanged no-tab/no-editor asserts.
- **The Pages deploy stalled in `syncing_files` and timed out** ("Timeout reached, aborting!" after ~10 minutes): a
  transient Pages-service condition — the action cancels its own deployment on that exit, so `gh-pages.yml` now runs
  ONE immediate retry (the first attempt is `continue-on-error`, the retry's verdict counts, the environment URL picks
  whichever attempt succeeded); both Pages jobs also gained their missing `timeout-minutes` ceilings.
- **A lint-gate failure the release shipped with**: `scripts/verify-refresh-and-menus.mjs` carried a dead `feedLine`
  helper after the feed assertions were retired for frames-only checks — removed; `bun run lint` is 0/0 against the
  zero budget again.
- **Five malformed site links the release's own link fix missed**: the `ossambalaha.github.io/Praxam](…)` shape
  survived in `README.md` (the author CV sentence and the Website/CV table cell), `docs/index.md` (the hosted-site
  table row — plus a stale `github.com/hossambalaha/praxam/release-notes` URL now pointing at the real releases page)
  and `docs/guide/site.md` (the intro sentence). All are proper `[hossambalaha.github.io/…]` links now.
- **Stale counts in the docs**: `docs/reference/project-layout.md` and `docs/developer/architecture.md` claimed
  "38 Playwright specs / 134 tests" and "23 build/dev/verify scripts" while the same pages say 128 tests elsewhere —
  recounted from the tree (38 specs / 128 tests / 21 scripts) and corrected everywhere, the README's structural line
  included; the README test badge's 3,167 (= 3,039 unit + 128 e2e) recomputes correct.
- **The portfolio's current facts landed**: the README author block refreshes the portfolio's December 2026 record
  (3,000+ citations; the second book, "Statistical Inference for Artificial Intelligence Experiments, Vol. 1"), and
  the docs index gained a "More from the author" featured-works table (both books with their links, the US patent,
  the portfolio) as the documentation's promotional section.
- **The last `[statcomp]` markers**: the debug panel's two user-facing log lines ("stopped at line" / "switched to
  frame") still carried the product's pre-rename name where every sibling route marker says `[praxam]` — both (and
  the comment quoting the style) now say `[praxam]`. The `statcomp-runs` temp-root directory name and the internal
  `__statcomp_run_registry__` global stay BY DESIGN: they are on-disk/runtime contracts (the docker-compose volume
  mounts `/tmp/statcomp-runs`; the registry key survives dev reloads), documented accurately in `.env.example`,
  `docs/security.md` and the API reference — renaming them is a migration with no user-facing gain.

#### Fixed — the release re-run failures

The re-run failed two lanes again, each with a distinct root cause — reproduced locally, root-caused and fixed:

- **The Windows installer build aborted at `Invalid command: "FileWriteANSI"`** (makensis, `customInstall`
  macroline 19): the earlier quoting fix had swapped the payload onto a `FileWriteANSI` instruction off a
  misread of the manual — no such instruction exists in ANY NSIS release. The real rule (NSIS manual, 4.9.5.8
  FileWrite): on a Unicode build, plain `FileWrite` CONVERTS the string to ANSI/MBCS through the system default
  codepage — UTF-16LE is the separate `FileWriteUTF16LE` instruction, deliberately not used next to
  electron-main.js's `readFileSync(..., "utf-8")` reader. The write is plain `FileWrite` again — the payload is pure
  ASCII so the codepage conversion is a byte-identical no-op — and the macro's comment block now states the real
  encoding rule so the UTF-16LE myth does not come back a third time.
- **Two new e2e failures were the CI runner running the SERIAL suite on TWO workers**: the suite is documented as
  a serial smoke pass over ONE server's shared state (project pointer, run registry, term sessions), but
  `fullyParallel: false` only serializes the tests WITHIN a file — Playwright still spreads FILES across as many
  workers as the machine reports, and the GitHub runner reported two ("Running 128 tests using 2 workers" in the
  job log). Two spec files then raced the same server: "Refresh restores the open project" reloaded and adopted
  whichever project the OTHER file's `POST /api/projects` switch had made server-active — the probe folder was
  never in that tree; "Say hello" raced the same event stream around its Close All Projects. Reproduced locally:
  both pass on one worker, and forcing the pair onto two workers fails a spec with the same signature (a
  `[data-vrow]` locator losing its row mid-test). `workers: 1` is now pinned in playwright.config.ts — the serial
  contract the config always documented (the CLI `--workers` flag still overrides for a one-off lane).
- **The watcher's silent refresh could resurrect the closed workspace** (hardening found while root-causing the
  above): after File ▸ Close All Projects, `/api/folders` lists the server pointer's root — the DEFAULT project
  while the workspace is unloaded — and `refreshFolders`' completion path unconditionally repopulated the tree
  and flipped `projectLoaded` back on. The `praxam:refresh-folders` window event and the watch-dir SSE
  subscription already gate on the loaded state; the refresh itself now carries the same guard at entry AND as a
  post-await re-check (covering a fetch already in flight when the close lands), so no watched-path event — a CI
  shard's concurrent writes, a second Praxam window on the same machine — can repaint the start screen.

#### Fixed — the shipped-installer reports (the installer that never started, the unthemed port popup, the unwrapped trust path)

Four user-reported items from the shipped 0.4.0 installer, each reproduced and root-caused in the code:

- **The Windows installer downloaded but never started** (the Portable target kept working): `build/installer.nsh`'s
  `customInit` macro — which electron-builder expands INSIDE `Function .onInit`, BEFORE the wizard window exists —
  called `nsDialogs::Create 1018`. nsDialogs panes are CHILDREN of the wizard window's inner 1018 control, which does
  not exist yet at `.onInit`, so the plugin returns "error", and the macro's own error branch called `Abort` — killing
  the installer BEFORE any UI appeared (double-click, UAC, then nothing; a compile-clean script that can never run its
  dialog). The BASIC/ADVANCED nsDialogs ask is removed outright: the port choice re-homed into the app's first-run
  prompt (next item), `customInit` keeps only the upgrade-replacement notice (MessageBox is legal at `.onInit` — it
  owns its own window), and the include no longer defines installer-only state (the `!ifndef BUILD_UNINSTALLER` guard
  and its warn-about-unused scaffolding went with it).
- **The first-run "Choose the server port" popup is now the IDE-styled modal** (the "same theme as Praxam's modal"
  report): `MaybeShowFirstRunPortPrompt` (electron-main.js) asked through a NATIVE `dialog.showMessageBox` on the
  targets with no installer page. It now asks the renderer first through
  `window.praxamDesktopPortPrompt()` — the same AlertDialog family as the desktop exit prompt — with a short bounded
  wait for the bridge registration; the native box remains only as the fallback for a renderer that never answers.
  The modal carries the port field with the inline empty/not-a-number/below-1024/above-65535 validation the removed
  NSIS advanced page had (an invalid entry stays in the dialog with the reason under the field), and the validated
  pick persists to the USER-DATA `praxam-desktop.json` read first at every launch. Verified live on the production
  build: the bridge registers, the modal opens with the 3333 default, an invalid entry shows its reason without
  closing, a custom pick (9000) resolves through the promise, and Esc resolves "defer".
- **The workspace-trust dialog's project path escaped the window** (the "path is getting outside the window" report):
  the body injected the root path as ONE unbreakable token — backslashes give CSS no line-break opportunity, so a
  long `C:\Users\…\deep-project` pushed the paragraph past the dialog edge. The `{root}` placeholder is now split
  out of the i18n template into its own `break-all` mono chip that wraps at ANY character (title keeps the full path
  for hover/copy); verified with a 300+ character synthetic path staying inside the dialog box.
- **CI went red on a contaminated `src/app/page.tsx`** (bundle-guard FAIL + lint max-lines): the
  earlier fix archive accidentally carried a 21,584-line `src/app/page.tsx` (a stale IDE-page copy) in its
  `files/` payload — copying the payload over the tree replaced the 324-line marketing landing page with a monster
  that crossed the 9,000-line NEW-monster threshold and the 2,000-line default lint cap. The landing page is restored
  (324 lines): bundle-guard reports only the five KNOWN monsters again, and lint is clean. The Firefox "no icon while
  downloading" report needs no code: a browser shows the generic file-type icon for an in-progress download (the
  `.part` file carries no embedded icon) — the Praxam icon appears the moment the download completes, exactly as
  observed, because electron-builder embeds the converted icon in both the app exe and the NSIS installer.

#### Fixed — the e2e picker-spec flake

The re-run went red on a single e2e test — 126 of 128 green — at `format-menu-badges-picker.spec.ts`'s last
case (the folder-picker empty state): the spec HOVERED the File ▸ "Open Project" sub-trigger and then never
found "Open Folder…" in the submenu (8s timeout, element not found). Root cause: a Radix submenu opens on ONE
`pointerenter` — a pointer that arrives while the parent menu's content is still settling (a loaded
single-worker runner, this spec running LAST after 23 minutes of suite traffic) can have that single event
swallowed, and nothing re-fires it later; the app itself is sound — `extensions-and-outputs.spec.ts` settles
the very same submenu by CLICKING the sub-trigger open and passed in that same CI run, and the failing spec
passes six consecutive times on the local prod build. The case now CLICKS the sub-trigger open (the proven
pattern) inside a bounded three-attempt retry loop (the case-2 pattern this spec already models — each
attempt re-opens File, clicks Open Project, and closes whatever opened before retrying), so the suite's one
hover-opened drill-down without a retry is gone. Verified: five consecutive prod-mode runs of the fixed spec
locally, `tsc --noEmit` clean, lint 0/0 against the zero budget, bundle-guard on the five known monsters,
`check:changelog` holding.

#### Fixed — the session-restore reopen-offer flake

The release re-run went red on a single e2e test — 126 passed / 1 skipped — at `final-fixes.spec.ts`'s "session
auto-restores on reload by default; Ask mode keeps the launch clean and restores on demand": every assertion up
to the ask-mode launch passed (a file was opened, the auto-restore brought the tab back, the ask-mode launch
stayed clean with zero tabs), but the welcome card's "Reopen last session (1 tab)" button never appeared (element not
found, 10s). Root cause, traced in the code: the tab-session saver's debounced effect read the
armed flag AT FIRE TIME while writing the `openTabs` snapshot captured at SCHEDULE time — and a session
RESTORE flips `sessionArmedRef.current = true` synchronously inside its own handler, BEFORE the `openTabs`
commit re-runs the effect and cancels the pending timer. When a restore completes just inside the 500 ms
debounce (a loaded single-worker runner resolving the `/api/folders` listing in that window), the
mount-scheduled timer — whose closure still holds the mount-time `openTabs: []` — fires after the synchronous
arming but before the cancelling re-run, reads the freshly armed ref, and persists `{tabs: []}` over the LIVE
saved session; the genuinely re-armed write never landed when the page navigated within the next 500 ms, and
the following ask-mode launch's welcome card counted zero saved tabs to offer back. The arm state is now
captured at SCHEDULE time (`wasArmedAtSchedule`), so every mount-run timer is a structural no-op and the only
writes come from effect re-runs AFTER the arming change — a real tab opening, a manual/auto restore, or the
deliberate Close-all whose empty-list persistence is unchanged by design. Reproduction disclosure: the race
needs the restore to land within the 500 ms debounce AND the runner to process the due timer before the due
scheduler flush, so it did not re-fire on this machine's sweep (an injected `/api/folders` latency sweep of
430–530 ms with main-thread pressure stayed green pre-fix — the code path is the objectively inconsistent
one; the CI signature is the one path that produces it, with every alternative writer traced and ruled out:
the settings migration preserves `sessionRestore: "ask"`, the prune guard requires a real listing that still
contains the open file, and no unload handler touches the tab session). Verified live: the spec passes five consecutive
prod-mode runs post-fix,
`tsc --noEmit` clean, lint 0/0 against the zero budget with the ide/page.tsx cap ratcheted 21723 → 21739 for
the fix's comment block, the 3,039-test unit suite green, `check:changelog` holding, `check:citation` in sync (v0.4.0 —
the version does not change). The full serial e2e suite re-ran on the same build: the session case green at
its natural position, 126 passed / 1 skipped / 1 failed — the sole failure being the css-view perf-budget case (worst
main-thread long task 311 ms against the < 300 ms assertion) under this VM's full-suite load, an 11 ms
wall-clock overshoot that also fails the PRE-fix local run and passes green in the CI run this fix closes.

#### Fixed — the Pages-deploy asset-URL fixes (the footer coffee QR, the head icon links, the join footer link)

The "Support the project ☕ image is not loading in the footer" report, root-caused in the code and closed against
the REAL export build — and the same-class audit it triggered (all verified against the shipped bundle, not inferred):

- **The footer coffee QR 404'd on the GitHub Pages site**: SiteShell rendered both footer QR `<img>` tags with the
  ROOT-ABSOLUTE `src="/support/qr-code.png"` — the export ships the asset at `/Praxam/support/qr-code.png` (the
  project-page base path), and a browser resolves a root-absolute URL against the HOST origin
  (hossambalaha.github.io/support/…), one level above the deployed root — the file sat in the bundle while the page
  could not reach it. Every raw root-absolute asset/site URL on the public pages now goes through the new
  `SiteAssetUrl()` (src/lib/site-nav.ts): it prefixes the deployment base path on the Pages build only, so the
  localhost IDE surfaces stay byte-identical — the compiled client chunk inlines `/Praxam` at build time and renders
  the same URL the server rendered (no hydration flip, verified in the export's chunks).
- **The whole head icon family was 404ing on the Pages host the same way** — surfaced by the hardened deploy gate
  below, all 18 exported pages: the hand-written favicon/apple-touch/mask-icon links AND the Next metadata
  `icons`/`manifest` URLs (the metadata resolver passes root-absolute paths through verbatim — it never applies
  the base path), so the hosted site had no tab icon and a dead PWA manifest. layout.tsx routes all of them through
  `SiteAssetUrl()` — the exported head now carries `/Praxam/favicon.ico`, `/Praxam/site.webmanifest`, etc.
- **The /join footer's home link** had the same raw `href="/"` (a guest page that ships in the export as a
  client-only route): deployment-relative now — `/` on the live server (unchanged behavior), `/Praxam/` on Pages.
- **The deploy gate's blind spot is closed**: `check-gh-pages.mjs` ran WITHOUT the deployment base path (the builder
  never passed it), so bundle EXISTENCE was all it could check — the QR file existed, the gate passed, the site
  shipped broken. The builder now passes `--basePath`, and with a base path known the gate fails any root-absolute
  reference that escapes the deployed root (the footer-QR class) while confining its strip-the-first-segment
  fallback to base-path-less manual runs so it can no longer mask the class. Proven on a fixture shaped exactly like
  the shipped bug: the OLD invocation passes the broken bundle (the blind spot, reproduced), the new invocation
  fails it with the escape diagnosis, and the fixed bundle passes clean.
- **The release metadata re-verified for the publication pass**: `CITATION.cff` reads `date-released: "2026-12-13"`
  (`check:citation` in sync, v0.4.0 — the version does not change), and the release tree carries neither AGENTS.md
  nor UPDATES.md in the root — Next 16's auto-generated AGENTS.md stays off (`agentRules: false` in next.config.ts)
  and the updates guide is a docs page, not a root file.
- **The full export re-proven end to end**: `build-site-export.mjs` (base path `/Praxam`) → 17 pages, and the
  hardened gate validates 18 HTML files / 889 local references / 264 external links — zero root-absolute escapes,
  every local reference resolving under the deployed root; the changelog's numbered-batch headings were
  retitled to describe the batch in the same pass (the 0.4.0 section stays ONE section under the single
  `## [0.4.0] - 2026-12-13` heading).

#### Fixed — the release-draft transport fix (the first v0.4.0 tag run's "Argument list too long")

The tag workflow's "Draft the release" job died at process start — `An error occurred trying to start process
'…/node24/bin/node' … Argument list too long` — root-caused against the workflow's own mechanics, not the log's
surface, and closed in both directions the consolidated section pushed against:

- **The transport was the crash**: the job piped the version's whole changelog section through a step output into
  the release action's `body:` input — but the runner injects action inputs as `INPUT_*` environment strings
  when it SPAWNS the action's node process, and Linux caps a single env string at 131,072 bytes (MAX_ARG_STRLEN). The
  consolidated `## [0.4.0]` section measures 132,456 bytes — over the cap, so node never
  started and no draft was created. The notes are now built as files and handed over via `body_path` (the input
  is a short path; the action reads the file inside the process) — the transport the desktop workflow already
  used for its own body.
- **The API ceiling is real too**: even past the spawn, GitHub rejects release bodies over 125,000 characters ("body is
  too long (maximum is 125000 characters)" — the documented API cap; the section is 131,597
  characters), so the full section can never be one release body anyway. The body now carries the per-release
  file's "release at a glance" digest plus a pointer, while the byte-complete section is ATTACHED to the draft
  as the `changelog-<version>.md` asset — the digest shipped with the split-file pass is exactly the shape this
  needs. A section over 120,000 bytes switches to the digest automatically; a per-release file with no digest
  fails the job with a pointed message instead of shipping a truncated body.
- **The desktop attach hazard closed**: release-desktop.yml attaches its binaries into the draft this job
  creates — but when the draft step fails (the first v0.4.0 tag run's exact situation), the attach action would
  CREATE a published release itself, silently breaking the "publishing is a human action" contract. The attach
  now waits for the tag's release to exist (10 × 30 s polls) and fails with a pointed message instead of
  auto-publishing.
- **The sequencing race closed at the source**: the guard then proved itself the hard way on the second v0.4.0
  tag run — both workflows fired on the tag push together, the desktop matrix reached its attach poll ~15
  minutes in while release.yml only drafts the release after verify + build (~25 minutes), so the poll expired
  before the draft could exist and the run failed all-green ("No release exists for v0.4.0 after ~5 minutes").
  The desktop workflow's tag-push trigger is gone; release.yml now dispatches it on the tag ref as the draft
  job's last step (`workflow_dispatch` is one of the two events GITHUB_TOKEN is allowed to trigger —
  `actions: write` was added to the workflow's permissions for exactly that call, with a 3-attempt retry
  that fails loudly). The order is now a fact, not a race — draft first, then the builds that attach into
  it; the wait step stays as the manual-dispatch safety net and the attach pins `tag_name` explicitly.
- **The action major unified**: the draft step moved from softprops/action-gh-release@v2 (2.6.2 — the final,
  unmaintained v2) to @v3, the major the desktop workflow already pins.

#### Verification

Every change above was traced in the actual code (md files were never trusted) and gated on the shipped tree:
`tsc --noEmit` clean · `bun run test:unit` → 185 files / 3,039 tests, all passing · `bun run lint` → 0 errors / 0
warnings against the zero lint budget · `ratchet-max-lines` holds · `bun run build` → the production build succeeds ·
the full Playwright e2e suite passes (125 passed / 1 skipped — the tsserver-gated LSP check runs in its dedicated CI
job, and trust-gated surfaces are seeded trusted suite-wide by a global setup) · `check:changelog` holds ·
`check:citation` in sync (v0.4.0). This release's final pass re-ran the whole suite live on the delivered tree WITH a
planted `dist-desktop/` build output present: `bun run check` exits 0 end-to-end (highlight worker → lint 0/0 → tsc
clean → 3,039 tests), `ratchet-max-lines --check` holds, and the Sphinx docs build stays warning-free on the pinned
toolchain. The release-run pass re-ran the same gates on the amended tree — plus the three previously failing specs
(css-view-worker-cache-identity, diff-support, extensions-and-outputs) against the production standalone server, all
green — and the NSIS quoting fix is re-proven by tokenizer trace (no makensis on this machine; the 6-parameter count
the runner reported is reproduced exactly by the pre-fix quoting and eliminated by the post-fix quoting).
The installer-fix pass re-ran the same gates on the fixed tree — lint 0/0 with the restored
324-line `src/app/page.tsx` and the ide/page.tsx cap ratcheted 21561→21723 for the port modal, `tsc --noEmit` clean,
the 185-file/3,039-test suite green, bundle-guard back to the five known monsters, `check:changelog` holding, and the
production build (`bun run build` + the standalone server) live-verified: the port modal opens themed, validates
inline, and resolves the bridge promise; the trust dialog keeps a 300+ character path inside its box.
The picker-flake pass re-ran the gates on the amended tree — `tsc --noEmit` clean, lint 0/0 against the
zero budget, bundle-guard on the five known monsters, `check:changelog` holding — and the fixed spec passed
five consecutive prod-mode runs locally (the app's own interaction was never broken: the same submenu
click-opens in the extensions-and-outputs spec, green in the same CI run).
The session-restore pass re-ran the gates on the fixed tree — `tsc --noEmit` clean, lint 0/0 against the zero
budget with the ide/page.tsx cap ratcheted 21723 → 21739, `ratchet-max-lines --check` holding, the
185-file/3,039-test unit suite green, `check:changelog` holding, `check:citation` in sync — and the session
spec verified live against the production standalone server: five consecutive prod-mode runs of
final-fixes.spec.ts's session case green, and the full serial e2e suite re-ran on the same build with the
session case green at its natural position (the suite's sole local failure is the disclosed VM perf-budget
case above; the dedicated LSP skip unchanged).
The publication pass re-ran the gates on the amended tree — `bun run check` exits 0 end-to-end (lint 0/0 against the
zero budget, `tsc --noEmit` clean, 185 files / 3,039 tests green), `ratchet-max-lines --check` holding,
`check:changelog` holding with the retitled batch headings, `check:citation` in sync (v0.4.0), the Sphinx docs
build warning-free with `-W` on the pinned toolchain (the new icon table, the deploy-pipeline mermaid and the footer
anatomy table all render), the production `bun run build` succeeds, and the amended surfaces re-verified live
against the production standalone server: final-fixes.spec.ts 12/12 (the session case green) and
website-surface.spec.ts 4/4 — plus the site export built and gated end to end (17 pages, 889 local references,
zero escapes) with the gate's before/after fixture proof of the closed blind spot.

The release-transport pass re-ran the gates the amendment can touch — `check:changelog` holds on the amended
section, both amended workflows parse as valid YAML, and the rewritten draft step was executed verbatim in a
sandbox against the real `docs/changelog/0.4.0.md`: the digest body lands at ≈11.4 K characters (under both the
131,072-byte env cap and the 125,000-character API cap), the asset is the byte-complete ≈135.6 KB section, and
every branch behaves — the small-section copy (v0.3.0/v0.1.0), the digest (v0.4.0), the missing-file fallback,
and the digest-less over-size fixture failing with the pointed message instead of a truncated body.
The sequencing-fix pass re-ran the gates the amendment can touch — both amended workflows parse as valid YAML
with the intended permissions (release.yml: contents + actions write; release-desktop.yml: workflow_dispatch
only, no tag trigger), the dispatch step and the removed trigger traced in the workflow text itself,
`check:changelog` holding, `check:citation` in sync (v0.4.0), bundle-guard on the five known monsters, and the
developer release guide's cheat sheet (the end-to-end mermaid, the workflow table and the tag section)
updated to document the dispatch as the desktop builds' only automatic start.

### Deferred

Every item intentionally NOT shipped in 0.4.0, one bullet per deferral with its standing replacement (the list below is
what `scripts/check-changelog.mjs` cross-checks at release time):

- Deferred: true concurrent multi-root workspaces — named workspace sessions + switchable custom projects cover the
  switching case today (tracked for the parity backlog).
- Deferred: a per-commit interactive-rebase todo editor — rebase runs through the branch picker today (tracked for the
  parity backlog).
- Deferred: full localization of the settings row labels, tooltips and dialog bodies beyond the translated chrome
  surface (EN/AR chrome is translated; the long tail is content-scale work on the guarded pattern).
- Deferred: server-side SPA rendering for the reader view and exact screen-engine cursor geometry under non-standard
  window chrome — platform-locked, disclosed live in-product instead.

## Previous releases

The per-release changelogs live in `docs/changelog/` (split from this file — one file per release):

- [`0.1.0`](docs/changelog/0.1.0.md)
- [`0.2.0`](docs/changelog/0.2.0.md)
- [`0.3.0`](docs/changelog/0.3.0.md)
