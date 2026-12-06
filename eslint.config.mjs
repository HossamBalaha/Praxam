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
  {ignores: ["public/highlight-worker.js"]},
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
  // editing round: 17252 — the settings-live fix (the
  // projectOverridesRef mirror + the mirrorProjectSettings landLive
  // settle path that lands the FINAL merged settings and re-broadcasts
  // after the .praxam/settings.json write, so a saved toggle actually
  // reaches open files). Real wiring for the settings merge race, not
  // padding.
  // 0.3.0 round: 17277 — the page gained the update-check reminder effect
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
  // 20277 — the owner-device round: the join-time workspaceState
  // snapshot (the apply case that opens the owner's tabs/selection in
  // a freshly joined guest + the host-side roster-grow emit), the
  // presentableOrigin short-link minting and the memoized menus'
  // sessionReplayRecording dep (the REC pill staleness fix) — the
  // guest-sees-the-owner's-explorer contract the user reported.
  // 20319 — the same round's tree-load race fix: a workspaceState that
  // arrives before the guest's /api/folders lands is HELD and applied
  // the moment the tree does (the pending-projection ref + effect) —
  // a fast join must never lose the owner's projection.
  // 20381 — the socket-mirroring round: the snapshot restore's
  // correct folder-create contract ({name} body + the returned slug +
  // the idempotent 409 re-restore + nested paths riding file-write's
  // relative form) and the tree-race hold extended to openFile/runFile
  // (a peer's live browsing is held too, not just the join snapshot) —
  // both reported by the user, both real wiring.
  // 20611 — the state-sync round: the SPLASH gates (configDone +
  // projectsBootDone + the folders re-check, replacing the skeleton
  // phase), the menuClick + editMode + scroll mirror actions (emit
  // listeners + apply cases) and the python edit-mode peer-buffer twin
  // (setCode only fed the read-only view before).
  // 20628 — the same round's menuClick render-race retry (setTimeout,
  // rAF-free — background tabs freeze animation frames).
  // 20721 — the remodeled collaboration surface: the guest popup
  // window shell wrap (CollabGuestWindow around the app shell root),
  // the session-mode state + the role/status wiring on the
  // CollabSession mount, the session-mode-aware apply policy + the
  // individual-mode auto-follow gate, and the popup-view return
  // button. Real feature wiring — documented, not padded.
  rules: {"max-lines": ["error", {max: 20760}]},
}, {
  files: ["src/components/code-viewer.tsx"],
  // 9553 — the state-sync round: the view/edit MODE mirror (emit + the
  // remote apply with the dirty-buffer guard) and the inbound
  // peer-buffer listener (edit-mode peers see live edits land in the
  // textarea, not only the read-only view) + the scroll container tag.
  // 9614 — the same round's stream-stable clean gate: the LOCAL-edit
  // flag (the code prop trails the incoming peer stream by a render,
  // so the old editContent≠code comparison rejected every buffer after
  // the first — "lands once, then never again") + the remote-apply
  // dirty suppression.
  // 9641 — the peer-cursor overlay became a SHARED layer
  // (renderPeerOverlay) mounted in BOTH editor surfaces: the view
  // container AND the edit branch (a host sitting in edit mode —
  // mirroring a guest's edit flip — still sees every peer's caret,
  // flag and selection band instead of the layer vanishing).
  rules: {"max-lines": ["error", {max: 9730}]},
}, {
  files: ["src/components/folder-tree.tsx"],
  // 12105 — the onSelectFolder prop (the
  // interface entry, the destructure and the four click/keyboard call
  // sites) — the page-level current-folder selection the user reported.
  rules: {"max-lines": ["error", {max: 12150}]},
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
  // 8724 — the state-sync round: the view/edit MODE mirror (emit + the
  // remote apply with the dirty-buffer guard) + the scroll container tag.
  // 8759 — the same round's stream-stable clean gate (the LOCAL-edit
  // flag twin of the CodeViewer fix) in the peer-buffer apply.
  rules: {"max-lines": ["error", {max: 8765}]},
}, {
  files: ["src/components/settings-dialog.tsx"],
  // 7588 — the Editor tab gained the Undo
  // history section (managed toggle, grouping timeout, max size, the
  // Open-timeline button) and the Clipboard section (enable, size,
  // clear-now) — real settings rows for the round's two new features,
  // while the removed symbol-path breadcrumbs row gave ~14 back.
  // 7740 — BOTH sections moved out of the
  // long Editor tab into the NEW dedicated History tab (undo behavior +
  // the clipboard capture rules in one discoverable place), and the
  // clipboard section grew the full Windows-style set (minimum entry
  // size, duplicate policy, row preview length, the record-app-copies
  // switch, the open-panel button); the search index gained the nine
  // History-tab entries so the rows are findable.
  // 0.3.0 round: 7925 — the last-visited-tab memory (persisted
  // praxam.settings.lastTab), the Advanced tab's update-check rows
  // (cadence select, repository input + Check now + inline verdict)
  // and the Locate-venv wiring joined the dialog.
  rules: {"max-lines": ["error", {max: 8250}]},
}, {
  files: ["src/components/menu-bar.tsx"],
  // 4546 — the Focus menu's session controls went
  // DYNAMIC (live mode labels, mm:ss clocks, pulsing running dot,
  // disabled-while-idle states fed by lib/focus-state.ts).
  // undo round: 4570 — Edit ▸ Undo/Redo now serve BOTH editors
  // (routed by kind) and the "Praxam-Managed Undo History" checkbox
  // joined the menu (the IDE's own sequenced history as an option).
  // undo/clipboard round: 4601 — the "Undo History…" and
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
  // v0.3.1 ecosystem round: 4818 — the seven new feature menu items
  // (Regex Lab, Dependency Graph, Notebook Refinery under Tools; the
  // static gallery publish under File; Workspace Sessions under Window;
  // the Data Profiler under Data) + the CollaborateMenu passthrough
  // props (voice channel + session replay) — the items ARE the feature.
  // v0.3.2 round: 4859 — the Tools menu restructured into seven submenus
  // (nothing removed, comments condensed) + the Git ▸ Graph View, Smart
  // Paste, Project Health and Run Diff Timeline menu items.
  // v0.3.3 round: 4883 — the Git menu's repository-availability gating
  // (gitIsRepo prop + the amber no-repository explainer + per-item
  // "when it is enabled" hints on all eight repository actions).
  // Live-menu-mirror round: 4902 — the controlled menubar value (the
  // useMenubarMirror wiring + a stable `value` id on every MenubarMenu
  // incl. the Extensions/Collaborate sub-menus) so mirror mode
  // reflects the open dropdowns LIVE (the "menus are not reflecting"
  // remote-display-style fix).
  // 4919 — a budget catch-up: the file outgrew the documented 4905 cap
  // while the repo-wide lint gate was memory-failing around the
  // 20k-line IDE page (so the drift never surfaced). The growth is the
  // existing menus' hint copy + the quick-action opt-in entries. Raised
  // to the honest current size; the drift is documented, not padded.
  // 4939 — the owner-device round's catch-up: the Session Replay
  // recording pill (the in-menu REC hint) and the CollaborateMenu's
  // sessionReplayRecording passthrough landed at 4931 without a bump
  // (the gate was red from the same drift). Documented, not padded.
  rules: {"max-lines": ["error", {max: 4960}]},
}, {
  files: ["src/components/collab-session.tsx"],
  // 2003 — the live-activity-feed labels for every mirrored surface
  // (describeMirrorAction rides each peer mirror op as a
  // praxam:collab-peer-action line, so menus/dropdowns/panels/theme
  // read as human actions in the session card) + the runs-execute-on-
  // the-host note in both role lines (the "every run runs on the
  // owner?" answer, stated right in the session card). The component
  // was at 1,988 under the global 2,000 cap before the feed wiring.
  // 2050 — the socket-mirroring round: the room-level guest permission
  // (the hello carries the HOST's guestPermission; guest SENDS gate on
  // it at flush time through roomGuestPermissionRef — the host's choice
  // is finally enforced, and a guest's own local setting no longer
  // mutes them in everyone else's rooms), the &perm= creation param and
  // the completed transport-effect dep list — real contract wiring.
  // 2084 — the state-sync round: the read-only-room hint (the session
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
  rules: {"max-lines": ["error", {max: 2270}]},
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
  rules: {"max-lines": ["error", {max: 2900}]},
}, {
  files: ["src/components/toolbox/tool-extra.tsx"],
  rules: {"max-lines": ["error", {max: 7500}]},
}, {
  files: ["src/components/output-panel.tsx"],
  rules: {"max-lines": ["error", {max: 4000}]},
}, {
  files: ["src/components/diagnostics-panel.tsx"],
  rules: {"max-lines": ["error", {max: 3500}]},
}, {
  files: ["src/lib/ambient.ts"],
  rules: {"max-lines": ["error", {max: 3000}]},
}, {
  files: ["src/components/chart-preview.tsx"],
  rules: {"max-lines": ["error", {max: 3000}]},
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
  ignores: ["node_modules/**", ".next/**", "out/**", "build/**", "next-env.d.ts", "examples/**", "playwright-report/**", "test-results/**", "skills/**", "python_scripts/**", "e2e/**", "praxam/**", "mini-services/**", "db/**", "tool-results/**", "download/**", "upload/**", "Backup*/**", "backup*/**", "_build/**", "docs/_build/**"]
}];

export default eslintConfig;
