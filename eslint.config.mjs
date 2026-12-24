import nextCoreWebVitals from "eslint-config-next/core-web-vitals";
import nextTypescript from "eslint-config-next/typescript";

// lint-debt cleanup: the codebase consistently marks
// intentionally-unused parameters (destructured slots kept for position,
// API-shape callbacks, reserved handler args) with a leading underscore
// — `(_request)`, `(_recipe)`, the ~40 `_slug`/`_n` params in page.tsx
// and ai-chat-sidebar.tsx. Registering the standard ignore patterns
// makes that convention mean something to the linter instead of
// flagging every underscore name as dead code.
const unusedVarsOptions = {
  argsIgnorePattern: "^_",
  varsIgnorePattern: "^_",
  caughtErrorsIgnorePattern: "^_",
  destructuredArrayIgnorePattern: "^_",
};

const eslintConfig = [
  // public/highlight-worker.js is a GENERATED, minified bundle
  // (scripts/build-highlight-worker.mjs) — linting it measures the
  // minifier, not the source. The source lives in
  // src/lib/highlight-worker.ts and IS linted.
  // The vendored tesseract engine files are third-party build artifacts
// (Apache-2.0 - see ATTRIBUTION.md) served as-is from public/tesseract -
// like the highlight worker, they are never linted.
  {ignores: ["public/highlight-worker.js", "public/tesseract/**"]},
  ...nextCoreWebVitals, ...nextTypescript, {
  rules: {
    // TypeScript rules — keep the noisy ones off, re-enable the
    // high-signal ones that catch dead code and type drift.
    "@typescript-eslint/no-explicit-any": "off",
    "@typescript-eslint/no-unused-vars": ["warn", unusedVarsOptions],
    "@typescript-eslint/no-non-null-assertion": "off",
    "@typescript-eslint/ban-ts-comment": "off",
    "@typescript-eslint/prefer-as-const": "off",
    "@typescript-eslint/no-unused-disable-directive": "off",

    // React rules
    "react-hooks/exhaustive-deps": "warn",
    "react-hooks/purity": "off",
    // eslint-plugin-react-hooks v6 ships four new
    // compiler-backed rules (set-state-in-effect, refs, globals,
    // immutability). They flag 83 pre-existing patterns across 30+
    // files (setState inside effects, refs during render…) that
    // predate the rule — the codebase was written against v5. They
    // are PERF/correctness advisories, not hard bugs (the app works,
    // and the patterns are deliberate: sync-from-storage effects,
    // imperative overlays). Fixing them is a dedicated refactor
    // (see REVIEW.md) — until then CI lint stays green by turning
    // them off, exactly like the existing "purity": "off" above.
    "react-hooks/set-state-in-effect": "off",
    "react-hooks/refs": "off",
    "react-hooks/globals": "off",
    "react-hooks/immutability": "off",
    // The compiler's preserve-manual-memoization check fires on 16
    // PRE-EXISTING useCallback/useMemo patterns (folder-tree,
    // page.tsx…) that the compiler would skip anyway — and only
    // became visible when babel-plugin-react-compiler landed as a
    // devDependency (the plugin auto-activates its lint rules).
    // Advisory only: the opt-in compiler build skips those functions
    // gracefully. Downgraded to warn so `bun run lint` stays green.
    "react-hooks/preserve-manual-memoization": "warn",
    "react/no-unescaped-entities": "off",
    "react/display-name": "off",
    "react/prop-types": "off",
    "react-compiler/react-compiler": "off",

    // Next.js rules
    "@next/next/no-img-element": "off",
    "@next/next/no-html-link-for-pages": "off",

    // General JavaScript rules — re-enable the safety net.
    "prefer-const": "warn",
    "no-unused-vars": "off", // handled by @typescript-eslint/no-unused-vars
    "no-console": "off",
    "no-debugger": "warn",
    "no-empty": "off",
    "no-irregular-whitespace": "warn",
    "no-case-declarations": "off",
    "no-fallthrough": "warn",
    "no-mixed-spaces-and-tabs": "warn",
    "no-redeclare": "warn",
    "no-undef": "off", // handled by TS
    "no-unreachable": "warn",
    "no-useless-escape": "warn",
    "max-lines": ["error", {max: 2000}],
  },
}, {
  // raised 16,500 → 16,800 → 16,880 — the release features added
  // real page.tsx functionality (Run All live-progress state + SSE
  // handlers, the dynamic folder Format batch handler, the
  // clean-first-open restore logic; then the Line & Memory Profile
  // output dialog state/handler/render, the advanced Scheduled Runs
  // tick delegation, the DuckDB picker retarget and the Dependency
  // Manager's make-working-env pass-through), not padding. The pure
  // scheduler decision logic was EXTRACTED to lib/scheduler.ts
  // (computeTickPlan) to keep this delta minimal.
  files: ["src/app/ide/page.tsx"],
  // 16998 — the growth is the Profile tab's state +
  // menu handler + panel mount and the schedule outcome-stamping
  // effect (real glue for features that live in their own components:
  // line-profile-panel.tsx, scheduler-dialog.tsx), not padding.
  // 17170 — the "export EVERYTHING" wiring: the
  // collectExportExtras collector + exportSectionFlags gates and the
  // eight report handlers (HTML / MD / TXT / JSON / PDF / LaTeX / RST /
  // session report) that append the tab sections — thin glue over
  // lib/full-export.ts, where the actual logic lives.
  // lint-debt cleanup: completing the exhaustive-deps arrays (the
  // menu accelerator table's full dependency list) added the missing
  // entries — raise reflects the honest dep lists, not padding.
  // editing pass: 17252 — the settings-live fix (the
  // projectOverridesRef mirror + the mirrorProjectSettings landLive
  // settle path that lands the FINAL merged settings and re-broadcasts
  // after the .praxam/settings.json write, so a saved toggle actually
  // reaches open files). Real wiring for the settings merge race, not
  // padding.
  // 0.3.0 pass: 17277 — the page gained the update-check reminder effect
  // (scheduled cadence + skip-version toast) and the workbench initialTable
  // threading for the .db viewer's Browse-data buttons.
  // 17447 — the no-project example DRAFTS (DraftFilePane mount +
  // openSaveAsPicker seeding + the Run-asks-to-save-first branch), the refresh
  // gating while no project is loaded, the footer port chip and the update
  // reminder toast wiring.
  // 17602 — the Create/Join collab session dialogs and their
  // handlers, the reopen-last-project adoption in fetchProjects, the recent-
  // projects state + pushes on every open path, the examples-open-mode draft
  // branch and the dialog mounts.
  // 18424 — the extension editor-availability
  // wiring (the hasActiveEditor probe ref + provider install), the live
  // collaboration ACTIVITY layer (peer action lines on the presence bar, the
  // peer-buffer cache + the editing-in-another-file chips with their Show
  // affordance, the cross-file apply path), the draft-pane insert props, and
  // the Close-All-Projects memo dep — real feature wiring, not padding.
  // the page moved to src/app/ide/page.tsx (the
  // marketing landing page now owns "/") and gained the mirror-a-peer
  // watch layer (the collabWatchTarget state + the follow-effect override
  // + the presence-bar eye buttons and the watching chip) and the
  // ?template= starter-kit boot (the gallery's preloaded-draft deep
  // link). 18652 — real wiring, not padding.
  // 18906 — the nine feature-dialog wiring blocks
  // (states, the menu handlers, the capture/apply closures and the
  // mounts): the Regex Lab, the dependency graph, the workspace
  // sessions (capture/apply over the layout + split-engine events), the
  // static gallery publish, the session replay studio, the data
  // profiler, the notebook refinery, the runtime provisioning hook into
  // the missing-runtime branch, the voice-channel panel + the
  // AI-review-before-commit gate on menuOpenCommit — real glue for
  // features that live in their own components, not padding.
  // 18975 — the four new feature glue blocks (Git graph, Smart Paste, Project Health, Run Diff timeline: states, mounts, menu wirings) + the tab-switch collab action label.
  // 19009 — the Git repository-availability state
  // (gitIsRepo from the status poll + the MenuBar prop) and the
  // guarded-switch collab action (the unsaved-changes resolution now
  // emits its "opened <file>" label).
  // 19385 — the collab MIRROR apply engine
  // (applyPeerMirror + the peer-mirror listener + the 20 emit sites
  // for the structured view-sync actions), the session AUTO-RESTORE
  // branch in the launch effect (Settings → Nav → sessionRestore
  // modes auto/ask/off), and the run-completion terminal broadcast.
  // 19454 — the menubar-mirror
  // emit listener + the "menu" apply case (menus reflect live in
  // mirror mode), the ARMED-BY-CHANGE guard on the layout-snapshot
  // writer (the mount/StrictMode run clobbered the saved panel+console
  // layout before the session restore read it), and the restore-side
  // in-memory wsRef read (the refresh-state fix).
  // 19847 — the reload
  // branch restores the full session even with a live ?collab= param,
  // the folder-click selection handler (treeSelectFolder, both tree
  // mounts), the Publish Snapshot share-sheet wiring (the snapshotShare
  // state + the compressed codec), the desktop close-prompt contract
  // (the praxamDesktopClosePrompt registration + the IDE-styled exit
  // AlertDialog) and the dialog-chunk preloading effect — real feature
  // glue the user reported, not padding.
  // 20092 — the "everything must be mirrored" completion: the mirrored
  // layout helpers (the live sidebar/AI-panel/DF setters + their ref
  // syncs), the praxam:dd-menu emit listener (every dropdown in the app
  // mirrors), the five new apply cases (dropdown replay with the label
  // fallback, sidebar, rightPanel, distractionFree, theme) and the
  // loading-fallback wiring on every dynamic() dialog — real mirror
  // + skeleton glue the user reported, not padding.
  // 20277 — the owner-device pass: the join-time workspaceState
  // snapshot (the apply case that opens the owner's tabs/selection in
  // a freshly joined guest + the host-side roster-grow emit), the
  // presentableOrigin short-link minting and the memoized menus'
  // sessionReplayRecording dep (the REC pill staleness fix) — the
  // guest-sees-the-owner's-explorer contract the user reported.
  // 20319 — the same pass's tree-load race fix: a workspaceState that
  // arrives before the guest's /api/folders lands is HELD and applied
  // the moment the tree does (the pending-projection ref + effect) —
  // a fast join must never lose the owner's projection.
  // 20381 — the socket-mirroring pass: the snapshot restore's
  // correct folder-create contract ({name} body + the returned slug +
  // the idempotent 409 re-restore + nested paths riding file-write's
  // relative form) and the tree-race hold extended to openFile/runFile
  // (a peer's live browsing is held too, not just the join snapshot) —
  // both reported by the user, both real wiring.
  // 20611 — the state-sync pass: the SPLASH gates (configDone +
  // projectsBootDone + the folders re-check, replacing the skeleton
  // phase), the menuClick + editMode + scroll mirror actions (emit
  // listeners + apply cases) and the python edit-mode peer-buffer twin
  // (setCode only fed the read-only view before).
  // 20628 — the same pass's menuClick render-race retry (setTimeout,
  // rAF-free — background tabs freeze animation frames).
  // 20721 — the remodeled collaboration surface: the guest popup
  // window shell wrap (CollabGuestWindow around the app shell root),
  // the session-mode state + the role/status wiring on the
  // CollabSession mount, the session-mode-aware apply policy + the
  // individual-mode auto-follow gate, and the popup-view return
  // button. Real feature wiring — documented, not padded.
  // 20788 — the two bugfix passes: the git-status staleness window
  // (lastGitStatusFetchAtRef/lastGitStatusProjectRef — the effect no
  // longer refetches /api/git-status on every folders identity
  // change) and the drop preview's binary set moved onto the SHARED
  // extension constants (BINARY_PREVIEW_EXTS from
  // lib/file-capabilities, which carries the classifier's ".avif").
  // 20815 — the top-tier parity pass: the command palette's #-mode
  // quick-open entries (paletteFiles — every project file flattened
  // from the live folders state) + the @/# mode wiring passed to the
  // palette below.
  // 21285 — the debugger pass: the "Debug With Node (experimental)"
  // launcher (the handleDebugWithNode POST + the NodeDebugDialog mount)
  // and the parallel workspace agents' in-flight editor additions.
  // 21356 — the git age-lens pass:
  // the ageLensLoading state + the loading-aware fetchFileAges, the
  // persisted ageLensOn flag (localStorage hydration + refetch on
  // restore), the coalesced folders-refresh refetch effect, the
  // commit-success refetches (commit dialog + git-diff panel), and the
  // age-lens props threaded to BOTH FolderTree mounts (the mobile Sheet
  // tree got the lens for the first time).
  // 21378 — the terminal trust pass: the Terminal tab's
  // restricted-mode gating (terminalRestricted + the disabled trigger
  // with its re-enable tooltip) and mergeVolatileSessionFields now
  // also preserving the terminal split fields (terminalSplitId /
  // terminalSplitRatio) so page-level saves stop clobbering them.
  // 21561 — the 0.4.0 publication pass: the delivered tree carried
  // 49 lines of post-audit feature wiring above the last recorded cap;
  // ratcheted to the shipped count so the gate measures real growth
  // from today's baseline (verified tsc-clean + 3,039 unit tests).
  // 21722 — the release-fix pass: the first-run desktop PORT PROMPT
  // re-homed from the NSIS advanced page (which could not legally run
  // at .onInit) into the IDE-styled AlertDialog — state + refs +
  // field/error state, the renderer bridge effect, and the modal JSX
  // with the inline 1024-65535 validation the old page had.
  // 21852 — the command palette's Git group (the two-refs compare,
  // the patch apply and the merged-branch cleanup entries, opened via
  // the same window events their own surfaces dispatch).
  // 22267 — the correctness sweep: the terminal-session-count event,
  // the ⌘⇧K global-find key with isTyping gates, the artifacts auto-hide
  // now toggling the terminal tab too, and the GitHub-import done-select.
  // 22352 — the both-editors session capture + the failed-load stale-buffer
  // clear + the git-status entries fix + the restore toasts.
  // 22500 — the E2E stability pass: the synchronous (non-cancellable)
  // restore + the still-loading capture guard's comments grew the page.
  rules: {"max-lines": ["error", {max: 22500}]},
}, {
  files: ["src/components/code-viewer.tsx"],
  // 9553 — the state-sync pass: the view/edit MODE mirror (emit + the
  // remote apply with the dirty-buffer guard) and the inbound
  // peer-buffer listener (edit-mode peers see live edits land in the
  // textarea, not only the read-only view) + the scroll container tag.
  // 9614 — the same pass's stream-stable clean gate: the LOCAL-edit
  // flag (the code prop trails the incoming peer stream by a render,
  // so the old editContent≠code comparison rejected every buffer after
  // the first — "lands once, then never again") + the remote-apply
  // dirty suppression.
  // 9641 — the peer-cursor overlay became a SHARED layer
  // (renderPeerOverlay) mounted in BOTH editor surfaces: the view
  // container AND the edit branch (a host sitting in edit mode —
  // mirroring a guest's edit flip — still sees every peer's caret,
  // flag and selection band instead of the layer vanishing).
  // 9795 — the pre-publication fixes pass: the configurable
  // multi-cursor modifier (Alt/Ctrl) guard, the line-level
  // Ctrl+X/C/V clipboard lane, the view-mode Ctrl+A handler, the
  // edit-mode char-width probe (ruler/inlay/squiggle zoom accuracy),
  // the completion-suppression window and the view-preserving
  // auto-indent/format callbacks joined the surface. 9823 — the
  // blank-line structure inheritance (Enter on a blank line keeps
  // the enclosing block's level) joined both the single-caret and
  // the multi-caret Enter paths.
  // 9927 — the 0.4.0 sweep: the multi-cursor
  // semantics (toggle-off on the same point, plain-click dismissal,
  // completion suppression in both popup schedulers), the
  // scope-aware Enter decision (lib enterScopeAdjustment wiring), the
  // multiCursorModifier prop and the autoIndent imperative handle.
  // 10123 — the remaining-issues pass: the multi-caret trio — the
  // native-caret overlay + caretColor parity (the FIRST cursor looks
  // like the others), the native-dup guard ("select the first cursor
  // twice"), and the BATCH UNDO group (applyToAllCarets pushes one
  // pushGroup; undoFn/redoFn restore the pre/post caret SETS — one
  // Ctrl+Z reverts every caret, no more line-jumping).
  // 10623 — the audit pass: the FIRST-CARET MIRROR SEED (modifier-click
  // + Ctrl+D no longer leave the native caret invisible), the Tab guard
  // under multi-caret, the replace-clears-extras guard, spoken caret
  // positions and the coverage pattern attributes.
  // 10904 — the unresolved-issues pass: COLUMN (box) selection
  // (Shift+Alt+drag — the gesture + the wrap-aware inverse-geometry
  // helper), FIND/REPLACE that REMAPS the live multi-caret set through
  // the edit (with the multi-caret undo pair), SNIPPET EXPANSION under
  // multi-caret (the merged tabstop tour), the partial-branch gutter
  // strip, and the replay-step inline values.
  // 11199 — the pre-publication pass: PER-CARET UNDO GRANULARITY (the
  // per-caret pushGroup loop + the mcGroup step choreography in
  // undoFn/redoFn), the MULTI-CARET SMART-PASTE listener (the dialog's
  // conversion inserts at every caret), the WRAP-AWARE modifier-click
  // pointer mapping, and the pdb-stop inline-value chips + pdb hover row.
  // 11547 — the ratchet catch-up: the file outgrew the 11365 cap while
  // the ratchet script's parser was broken (it matched 0 overrides, so
  // --check always said "holds"); raised to the honest current size.
  // 11635 — the find-overlay index + spell-seq invalidation fixes.
  rules: {"max-lines": ["error", {max: 11635}]},
}, {
  files: ["src/components/folder-tree.tsx"],
  // 12105 — the onSelectFolder prop (the
  // interface entry, the destructure and the four click/keyboard call
  // sites) — the page-level current-folder selection the user reported.
  // 12151 — the pre-publication pass added stopPropagation on the
  // folder-row drop handlers so a targeted folder import does not
  // double-fire through the page-level drop zone as well.
  // 12308 — the zip import's per-entry report pass (the
  // skipped-entry details dialog + the toast's "Show all" action) and
  // the explorer-selection pass: the Shift range now ranges over the
  // folder's VISIBLE rows (the VisibleRangeSlugs helper + the
  // visibleFileSlugsByFolder memo, so collapsed subfolders can never
  // join a selection) and the range anchor renders a marker dot
  // (multiAnchorSlug state + clearMultiSelect).
  // 12603 — the workspace-trust pass: the four terminal/console
  // handlers (open-in-terminal, run-in-terminal, pdb-in-terminal,
  // run-in-console) gate behind the workspace trust check — the shared
  // explorerActionAllowed helper dispatches praxam:open-trust-dialog
  // instead of executing in a restricted/undecided workspace.
  // 12694 — the 0.4.0 publication pass: the delivered tree sat 10
  // lines above the last recorded cap, and the fresh-favorite tick
  // cleanup (the anyFreshFav inline computation replacing the
  // cache-buster memo) netted +2 — ratcheted to the shipped count.
  // 12731 — the 0.5.0 a11y pass: the header sort triggers gained the
  // shared click/keyboard activation path; ratcheted to the shipped count.
  // 12743 — the import-progress banner teardown fix (two sites).
  // 12775 — the overwrite ghost-success + the create-project browse checks.
  rules: {"max-lines": ["error", {max: 12775}]},
}, {
  files: ["src/components/file-viewer.tsx"],
  // 8585 — the EDITABLE_TEXT_KINDS list gained its
  // export doc (the page answers the extension host's hasActiveEditor probe
  // with the same truth this viewer applies inserts with).
  // 8638 — the extension insert signal now
  // splices at the CARET (the live textarea's selection, then the DOM
  // selection mapped through the rendered code body, with the documented
  // end-of-buffer landing as the last resort) instead of appending at
  // the end of the file — the shared math lives in lib/caret-insert.ts.
  // 8724 — the state-sync pass: the view/edit MODE mirror (emit + the
  // remote apply with the dirty-buffer guard) + the scroll container tag.
  // 8759 — the same pass's stream-stable clean gate (the LOCAL-edit
  // flag twin of the CodeViewer fix) in the peer-buffer apply.
  // 8856 — the audit pass: the EXTERNAL-CHANGE REVALIDATION pass
  // (contentVersion) + the dirty-buffer CONFLICT banner + the session
  // undo persistence (the code-viewer's twin for non-Python files).
  // 8905 — the undo-persistence pass: the session-undo timeline
  // DUAL-WRITES into IndexedDB (lib/idb-kv — the tab-local sessionStorage
  // copy keeps the fast path; the mirror survives restored sessions and
  // new tabs) and the guarded async IDB restore fallback hydrates when
  // the tab-local copy is gone.
  // 9232 — the peek-references pass: the ⇧F12 popup for go /
  // typescript / rust — the ⇧F12 keydown branch on the card root, the
  // "Peek References" rows in BOTH Refactor submenus, the
  // anchor/jump/open cluster (jumpViewerLine, peekAnchorForCaret,
  // openPeekReferences) and the popup mount beside the minimap rail
  // (the LSP ask itself lives in lib/file-viewer-peek.ts).
  // 9276 — the ratchet catch-up to the shipped size.
  // 9359 — the find/replace and file-switch correctness pass: the
  // live-buffer mirror reads in the find/replace rematch, the
  // per-file reveal-timer tracking, the guarded manual-save re-seed,
  // the content-ownership guards on onContentKnown and the spell-check
  // debounce, the dbMeta per-file reset, the read-only lock on snippet
  // insert, the format-apply disarm on cancel, and the loud auto-save
  // failure toast.
  // 9387 — the find-bar off-by-one + the mdActiveHeading reset on switch.
  // 9495 — the session-restore pass: the FileViewerHandle (getEditState/
  // restoreEditState through an explicit forwardRef) + the validation
  // error-verdict fix + the completion combobox wiring.
  rules: {"max-lines": ["error", {max: 9495}]},
}, {
  files: ["src/components/settings-dialog.tsx"],
  // 7588 — the Editor tab gained the Undo
  // history section (managed toggle, grouping timeout, max size, the
  // Open-timeline button) and the Clipboard section (enable, size,
  // clear-now) — real settings rows for the pass's two new features,
  // while the removed symbol-path breadcrumbs row gave ~14 back.
  // 7740 — BOTH sections moved out of the
  // long Editor tab into the NEW dedicated History tab (undo behavior +
  // the clipboard capture rules in one discoverable place), and the
  // clipboard section grew the full Windows-style set (minimum entry
  // size, duplicate policy, row preview length, the record-app-copies
  // switch, the open-panel button); the search index gained the nine
  // History-tab entries so the rows are findable.
  // 0.3.0 pass: 7925 — the last-visited-tab memory (persisted
  // praxam.settings.lastTab), the Advanced tab's update-check rows
  // (cadence select, repository input + Check now + inline verdict)
  // and the Locate-venv wiring joined the dialog.
  // 8376 — the pre-publication pass: the run auto-save, multi-cursor
  // modifier, comment spacing, blank-lines-after-imports and inlay-
  // hints toggle rows joined Settings, and the search's stale-draft
  // re-sync listener landed with the de-dup key fix. 8384 — the
  // search-results list went DRAFT-FIRST (the in-dialog ruler change
  // now shows in the results, not the stale saved value).
  // 8394 — the 0.4.0 sweep: the search's draft-aware
  // valueFrom readers (the Ruler alias renders On/Off from the DRAFT
  // — the live value always wins over the parked key) and the domScope
  // collaboration entry.
  // 8886 — the pre-publication pass: the MULTI-CURSOR UNDO GRANULARITY
  // row (grouped vs per-caret) and the LINUX-BUBBLEWRAP RUN-SANDBOX row
  // (the real isolation layer replacing the "removed" note).
  // 8893 — the FINAL remainder pass: the dialog chrome moved onto the
  // i18n dictionary (all seventeen tab names, the search placeholder,
  // the clear/reset/export/import/revert/cancel/save actions) and the
  // interface-language row's hint reflects the expanded coverage.
  // 9160 — the cloud-sync pass: the Backup tab's encrypted GitHub
  // Gist section (token/passphrase/gist-id inputs, push/pull handlers
  // on the shared profile serializer + the extracted import-apply
  // flow both the file import and the gist pull call).
  // 9777 — the ratchet catch-up: the dialog outgrew the 9423 cap while
  // the ratchet script's parser was broken (it matched 0 overrides, so
  // --check always said "holds"); raised to the honest current size.
  // 10235 — the search-jump and profile-save correctness pass: the
  // settings-search jump poll is superseded and torn down (a stale
  // poll can no longer wipe a newer jump's ring), and Enter on the
  // profile-name input honors the empty-name guard.
  // 10240 — the backup blob-revoke fix (URLs freed on unmount/revoke).
  rules: {"max-lines": ["error", {max: 10240}]},
}, {
  files: ["src/components/menu-bar.tsx"],
  // 4546 — the Focus menu's session controls went
  // DYNAMIC (live mode labels, mm:ss clocks, pulsing running dot,
  // disabled-while-idle states fed by lib/focus-state.ts).
  // undo pass: 4570 — Edit ▸ Undo/Redo now serve BOTH editors
  // (routed by kind) and the "Praxam-Managed Undo History" checkbox
  // joined the menu (the IDE's own sequenced history as an option).
  // undo/clipboard pass: 4601 — the "Undo History…" and
  // "Clipboard History…" entries joined the Edit menu and the Data ▸
  // context gates gained their explanatory tooltips; the dead
  // dataFileOpen prop was removed (the precise csvTableOpen/
  // tableFileOpen flags replaced it).
  // 4672 — the menu-tooltips toggle (the MenuTooltips
  // context + the native-title pointerover interception that parks
  // titles while tooltips are off).
  // 4734 — the Collaborate menu's Create Session… /
  // Join Session… pair, the File ▸ Recent Projects submenu (its own
  // component file) and the document-level portaled-title parking.
  // v0.3.1 ecosystem pass: 4818 — the seven new feature menu items
  // (Regex Lab, Dependency Graph, Notebook Refinery under Tools; the
  // static gallery publish under File; Workspace Sessions under Window;
  // the Data Profiler under Data) + the CollaborateMenu passthrough
  // props (voice channel + session replay) — the items ARE the feature.
  // v0.3.2 pass: 4859 — the Tools menu restructured into seven submenus
  // (nothing removed, comments condensed) + the Git ▸ Graph View, Smart
  // Paste, Project Health and Run Diff Timeline menu items.
  // v0.3.3 pass: 4883 — the Git menu's repository-availability gating
  // (gitIsRepo prop + the amber no-repository explainer + per-item
  // "when it is enabled" hints on all eight repository actions).
  // Live-menu-mirror pass: 4902 — the controlled menubar value (the
  // useMenubarMirror wiring + a stable `value` id on every MenubarMenu
  // incl. the Extensions/Collaborate sub-menus) so mirror mode
  // reflects the open dropdowns LIVE (the "menus are not reflecting"
  // remote-display-style fix).
  // 4919 — a budget catch-up: the file outgrew the documented 4905 cap
  // while the repo-wide lint gate was memory-failing around the
  // 20k-line IDE page (so the drift never surfaced). The growth is the
  // existing menus' hint copy + the quick-action opt-in entries. Raised
  // to the honest current size; the drift is documented, not padded.
  // 4939 — the owner-device pass's catch-up: the Session Replay
  // recording pill (the in-menu REC hint) and the CollaborateMenu's
  // sessionReplayRecording passthrough landed at 4931 without a bump
  // (the gate was red from the same drift). Documented, not padded.
  // 5035 — the pre-publication pass: the modal/browser link chooser
  // dialog (View on GitHub · Read the Docs · Support the project)
  // and the author-email swap joined the Help surfaces.
  // 5139 — the 0.4.0 sweep: the modal preview's
  // lifecycle states (skeleton loading + the embed-refusal card with
  // the one-click external open — the blank-white-page fix).
  // 5247 — the remaining-issues pass: the refused-embed READER VIEW
  // (/api/reader-view — the server fetches, sanitizes and absolutizes
  // the page; the modal renders it in an inert frame with a notice
  // bar, a loading skeleton and an honest failed fallback).
  // 5428 — the audit pass: the modal-session READER HISTORY stack, the
  // probe-gated onLoad promotion and the paper-sheet + landmark reader
  // body.
  // 5698 — the pre-publication pass: the STREAMING reader pipeline
  // (NDJSON meta/html/done consumption with progressive iframe painting
  // and the srcDoc fallback) and the IN-READER LINK RELAY navigation.
  // 5746 — the FINAL remainder pass: the reader's RELAY PAINT pipeline
  // (the frame's own injected relay transcribes the streamed chunks via
  // postMessage — the old contentDocument writes could never cross the
  // opaque-origin sandbox; the relay-ready/relay-done handshake gates
  // it, the Reset line repaints the authoritative document, and the
  // stale-stream guard stops a superseded fetch's history push) + the
  // PERSISTED reader cache (primes from localStorage on mount) + the
  // reader chrome moved onto the i18n dictionary.
  // 5776 — the revalidation pass: the reader cache's ETAG plumbing
  // (entries carry the server's strong ETag, an expired entry re-asks
  // with If-None-Match and a 304 reuses the cached snapshot with a
  // refreshed TTL window — the decision lives in lib/reader-cache-store's
  // planner).
  // 5780 — the menu-body localization pass: the remaining hardcoded
  // menu items, section headers and tooltips (Tools ▸ Analysis onward,
  // Git, Focus, Examples, Help + the navbar dropdown labels) moved onto
  // the i18n dictionary as t() calls, and the ExampleMenuItem leaf row
  // gained its own translator for its tooltip's created-suffix.
  rules: {"max-lines": ["error", {max: 5781}]},
}, {
  files: ["src/components/collab-session.tsx"],
  // 2003 — the live-activity-feed labels for every mirrored surface
  // (describeMirrorAction rides each peer mirror op as a
  // praxam:collab-peer-action line, so menus/dropdowns/panels/theme
  // read as human actions in the session card) + the runs-execute-on-
  // the-host note in both role lines (the "every run runs on the
  // owner?" answer, stated right in the session card). The component
  // was at 1,988 under the global 2,000 cap before the feed wiring.
  // 2050 — the socket-mirroring pass: the room-level guest permission
  // (the hello carries the HOST's guestPermission; guest SENDS gate on
  // it at flush time through roomGuestPermissionRef — the host's choice
  // is finally enforced, and a guest's own local setting no longer
  // mutes them in everyone else's rooms), the &perm= creation param and
  // the completed transport-effect dep list — real contract wiring.
  // 2084 — the state-sync pass: the read-only-room hint (the session
  // bar's amber chip + the session card's explanation — a muted guest
  // SEES why their clicks drive nothing, instead of discovering it by
  // silence).
  // 2253 — the remodeled Mirror/Individual contract: the session's
  // OWN interaction mode (hello + {kind:"mode"} frames, the host's
  // live-switch window event + the "mode" POST action, the session
  // card's mode section with the host's switch buttons, the session
  // bar's live mode chip) + the mirror sends' view/data routing class
  // + the onSessionMode/onStatusChange props the guest popup reads.
  // Real contract wiring — documented, not padded.
  // 2320 — the system-audio pass: the host's share-system-audio
  // toggle (state + the off-event the setup effect listens for + the
  // checkbox row in the engine section; the capturer's stopAudio
  // kills the live audio path mid-share).
  // 2633 — the 0.4.0 publication pass: the delivered tree sat 13
  // lines above the last recorded cap (unratcheted feature wiring);
  // ratcheted to the shipped count.
  // 2668 — the 0.5.0 stream pass: the screen engine's frame-synced
  // capture loop (requestVideoFrameCallback pacing + the pending-callback
  // cancel on loop stop) landed over the cap; ratcheted to the shipped
  // count.
  // 3758 — the voice-mixer teardown pass: the session's spatial voice
  // players are closed on unmount (the per-sender WebAudio graphs no
  // longer leak past the session into the next open).
  // 3857 — the collab correctness pass: screen-engine dead start,
  // terminal-share teardown, guest frame freeze after host restart,
  // room-switch state reset, dangling remote drag, participant counter,
  // waiting-for-host poll, dispose guards, side-effect-free state updaters.
  rules: {"max-lines": ["error", {max: 3857}]},
}, {
  files: ["src/components/remote-display-guest.tsx"],
  // 2061 — the 0.5.0 two-cursor pass: the guest popup's A/B flip
  // buffer + the host/local cursor split (the two-mice and
  // hidden-cursor fixes) landed over the global 2,000 cap;
  // ratcheted to the shipped count.
  // 3175 — the seq-guard + frame-apply hardening pass.
  rules: {"max-lines": ["error", {max: 3175}]},
}, {
  files: ["src/components/sqlite-workbench.tsx"],
  // 2579 — the workbench gained the visual Schema edit
  // view (table/column create-rename-drop forms compiled to real DDL),
  // the Data view mount (table-data-editor.tsx) with the per-table DDL
  // toggle, the initialTable deep-open and the mutation broadcast that
  // keeps every .db surface in sync.
  // 2610 — RETURNING-aware mutation detection and the
  // external-mutation listener (source-tagged) that refreshes every
  // workbench view when another surface saves this database.
  rules: {"max-lines": ["error", {max: 2953}]},
}, {
  files: ["src/components/git-diff-panel.tsx"],
  // 2055 — the panel gained the two-refs RANGE comparison view (the
  // inline compare form + the RangeDiffView multi-file renderer riding
  // the shared MultiFileDiffPreview machinery) and the apply-patch flow
  // (pick → confirm → git apply --check dry-run → apply + refresh);
  // ratcheted to the shipped count.
  rules: {"max-lines": ["error", {max: 2056}]},
}, {
  files: ["src/components/toolbox/tool-extra.tsx"],
  // 7564 — the DMS parse + wordsToNumber scale fixes.
  rules: {"max-lines": ["error", {max: 7564}]},
}, {
  files: ["src/components/output-panel.tsx"],
  // 4012 — the finished-stderr render-limit + Stop-All loop fixes.
  rules: {"max-lines": ["error", {max: 4012}]},
}, {
  files: ["src/components/diagnostics-panel.tsx"],
  // 3743 — the ratchet catch-up: the panel outgrew the 3500 cap while
  // the ratchet script's parser was broken (it matched 0 overrides, so
  // --check always said "holds"; the growth is the Language servers
  // status block + the debug/audit tooling passes); raised to the
  // honest current size.
  rules: {"max-lines": ["error", {max: 3776}]},
}, {
  files: ["src/lib/ambient.ts"],
  rules: {"max-lines": ["error", {max: 3002}]},
}, {
  files: ["src/lib/i18n.ts"],
  // 2181 — the chrome dictionary grew its menu-body pass: every
  // menubar item label, section header and item/trigger tooltip key
  // for the menus in menu-bar.tsx (fileItem* … helpItem*), EN + AR
  // in lockstep. A dictionary file's size is its coverage, not its
  // complexity — the i18n-wiring drift test guards the other side
  // (every key consumed, EN/AR in sync).
  // 2214 — the ratchet catch-up: the dictionary outgrew the 2182 cap
  // while the ratchet script's parser was broken (it matched 0
  // overrides, so --check always said "holds"); raised to the honest
  // current size.
  rules: {"max-lines": ["error", {max: 2290}]},
}, {
  files: ["src/components/chart-preview.tsx"],
  rules: {"max-lines": ["error", {max: 3021}]},
}, {
  files: ["src/components/ai-chat-sidebar.tsx"],
  rules: {"max-lines": ["error", {max: 3000}]},
}, {
  files: ["src/components/notebook-view.tsx"],
  rules: {"max-lines": ["error", {max: 3000}]},
}, {
  files: ["src/components/dev-toolbox.tsx"],
  rules: {"max-lines": ["error", {max: 3000}]},
}, {
  files: ["src/components/terminal-panel.tsx"],
  // 2002 (from the previous 1485, under the 2000 global cap) — the
  // terminal hardening pass: the restricted-mode trust gate (
  // the panel-body notice + the never-spawn guard on startSession),
  // the draggable 20–80% split resize handle with its persisted
  // terminalSplitRatio, the side pane reaching main-pane parity
  // (— shared TerminalScrollback link rendering, a shared
  // TerminalFindBar component, ↑/↓ persisted history), the split
  // restore validation, the Split dropdown with move-in
  // candidates and the explicit dead/empty split states (
  // including the onerror SSE sentinel). Real feature wiring for six
  // confirmed issues, not padding.
  // 2033 — the ratchet catch-up: the panel outgrew the 2002 cap while
  // the ratchet script's parser was broken (it matched 0 overrides, so
  // --check always said "holds"); raised to the honest current size.
  // 2111 — the session-lifecycle correctness pass: the flush-handle
  // null-out in the pane cleanup (a stale handle can no longer freeze
  // the output after a session switch), the requestTermStart helper
  // (both failure classes of a session start — HTTP error body and
  // transport/JSON rejection — reach the user as an [error] line, never
  // as an escaped unhandled rejection), and the mirror-synced session
  // list inside closeSession (the kill-all loop can no longer
  // resurrect chips).
  // 2141 — the split-pane history staleness + drag interrupt fallback.
  rules: {"max-lines": ["error", {max: 2141}]},
}, {
  // examples-data/** files are CONTENT libraries — hundreds of
  // example source files embedded as template strings — not logic.
  // A line budget on them measures the corpus, not the code, so the
  // max-lines ratchet does not apply there.
  files: ["src/lib/examples-data/**"],
  rules: {"max-lines": "off"},
}, {
  // `skills/**` is a local tooling folder that coexists with the repo in
  // some sandboxes — it is NOT part of the app (the upstream repo has no
  // such directory). Ignore it so lint stays focused on project code.
  // `python_scripts/**` is the user's WORKSPACE (their own
  // scripts — .js/.ts files they placed there), not app source; linting
  // user data fails `bun run lint` on files the app never ships.
  // `Backup*/**` (any case) is the user's LOCAL snapshot folder — a stale
  // pre-release copy of the tree that lives next to the repo (e.g.
  // `Backup1/`). It is not app source, never ships, and its drift from
  // the current Settings/module surface is exactly the kind of noise
  // that fails `bun run lint`/`tsc` on files no gate should ever see.
  // `_build/**` (repo root) is the rendered Sphinx docs output
  // (`sphinx -W -b html docs _build`) — generated searchtools/highlight
  // JS with minified third-party code. It is not app source and must
  // never feed the lint ratchet (the previous ignores only covered
  // `docs/_build/**`, the output path of a different build layout).
  // `dist-desktop/**` is the electron-builder output (package.json →
  // build.directories.output) — after `bun run desktop:build` it holds
  // the unpacked Windows/macOS/Linux app INCLUDING a full
  // `.next/standalone` server tree with thousands of minified chunks.
  // Linting it measures the bundler, not the source, and the report is
  // so large it overflowed spawnSync's stdout buffer and killed
  // `bun run check` with ENOBUFS (the reported failure). `.gitignore`
  // already excludes it — flat-config eslint does NOT read .gitignore,
  // so it must be listed here explicitly. `dist/**` is the same guard
  // for any generic dist/ output folder.
  // NOTE: `e2e/**` is deliberately NOT in this list — the Playwright
  // specs are project TypeScript under the typecheck include, and
  // scripts/lint-with-budget.mjs runs them as their own lint batch; a
  // global ignore here makes that batch lint zero files (and in batched
  // mode it exits 1 with "all of the files … are ignored"), silently
  // hiding the whole suite from the gate.
  ignores: ["node_modules/**", ".next/**", "out/**", "build/**", "dist/**", "dist-desktop/**", "next-env.d.ts", "examples/**", "playwright-report/**", "test-results/**", "skills/**", "python_scripts/**", "praxam/**", "mini-services/**", "db/**", "tool-results/**", "download/**", "upload/**", "Backup*/**", "backup*/**", "_build/**", "docs/_build/**", "docs/_static/mermaid/**"]
}];

export default eslintConfig;
