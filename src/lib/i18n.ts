/**
 * — i18n scaffold + Arabic (RTL) support.
 *
 * Praxam ships English as the interface language. This module adds a
 * lightweight dictionary layer with TWO goals:
 *
 * 1. Arabic chrome — the top-level menu bar (every item label,
 * section header and tooltip), the bottom-panel tabs + Run/Stop,
 * the AI chat sidebar + sampling controls, the Ask-AI dropdown,
 * the SETTINGS DIALOG chrome (tab names, search box, footer
 * actions) and the WORKSPACE TRUST dialog (title, mode cards,
 * footer actions, adoption toast, decisions log) translate to
 * Arabic, and the app shell flips to RTL (`dir="rtl"`).
 * 2. A pattern to extend — adding a language = adding one object
 * below; adding a string = adding one key. No framework, no
 * code-splitting of locale files — the dictionary is a few KB.
 *
 * HONEST SCOPE: every key below ships a genuine Modern Standard
 * Arabic value, and the drift guard verifies BOTH directions (no
 * dead keys, no unresolved t() call sites) plus Arabic-script,
 * placeholder and identifier integrity. The long tail remains
 * English — settings ROW labels/hints, toasts outside the trust
 * dialog, the navbar chrome and the dialog/in-panel bodies are
 * hardcoded in components, not yet routed through t().
 * Arabic was chosen first for the author's audience.
 *
 * The selected language persists in localStorage
 * ("praxam.language") and is mirrored into the Settings object
 * (language: "en" | "ar") so the Settings dialog can edit it.
 *
 * ─── KEY WIRING STATUS ──────────────────────────────────────────────
 * Every dictionary key is consumed. The keys are
 * wired as follows:
 *
 * tabOutput / tabDiag / tabNotes / tabTodos / tabTests /
 * tabTerminal / tabPlots / runButton / stopButton / stoppingButton
 * → src/app/ide/page.tsx (bottom-panel tabs + Run/Stop buttons)
 * saveButton → src/components/menu-bar.tsx (File ▸ Save)
 * explore → src/components/folder-tree.tsx (sidebar header)
 * menuCollaborate → src/components/collaborate-menu.tsx
 * menuExtensions → src/components/extensions-menu.tsx
 *
 * The menu-prefixed keys AND the per-menu item bodies (the
 * *Item/*Section/*Tip keys, fileItem* … helpItem*) are wired in
 * menu-bar.tsx; the aiChat- and askAi-prefixed keys in
 * ai-chat-sidebar.tsx / ai-sampling-controls.tsx / ask-ai-button.tsx. The settingsTab-/settings-prefixed keys are
 * wired in settings-dialog.tsx (the tab rail, the search box, the
 * footer actions); the trust-prefixed keys in workspace-trust-dialog.tsx (the trust
 * gate dialog, its adoption toast and its recent-decisions log).
 * The drift test (src/lib/__tests__/i18n-wiring.test.ts) scans
 * the tree BOTH WAYS — it fails on any dictionary key nothing
 * consumes and on any t("key") call site missing from EITHER
 * locale; src/lib/i18n-coverage.ts exposes the same check as a
 * pure heuristic (CountI18nCoverage) for audits outside tests.
 * ────────────────────────────────────────────────────────────────────
 */

export type Language = "en" | "ar";

/** The dictionary keys — the translatable chrome surface. */
export interface ChromeStrings {
    menuFile: string;
    menuEdit: string;
    menuView: string;
    menuWindow: string;
    menuTerminal: string;
    menuBookmarks: string;
    menuRun: string;
    menuAi: string;
    menuData: string;
    menuTools: string;
    menuExtensions: string;
    menuGit: string;
    menuCollaborate: string;
    menuFocus: string;
    menuExamples: string;
    menuHelp: string;
    /** The menu-bar row scroll hint (narrow screens). */
    menuBarScrollTip: string;
    tabOutput: string;
    tabDiag: string;
    tabNotes: string;
    tabTodos: string;
    tabTests: string;
    tabTerminal: string;
    tabPlots: string;
    runButton: string;
    stopButton: string;
    /** The Stop button's busy label while the stop request is in flight. */
    stoppingButton: string;
    saveButton: string;
    explore: string;
    // ─── AI chat chrome (ai-chat-sidebar + ai-sampling-controls) ─────
    /** Sidebar title. */
    aiChatTitle: string;
    /** Composer placeholder. */
    aiChatPlaceholder: string;
    /** Send button. */
    aiChatSend: string;
    /** Stop button (mid-stream). */
    aiChatStop: string;
    /** Clear-chat button. */
    aiChatClear: string;
    /** Search-toggle aria-label / placeholder. */
    aiChatSearch: string;
    /** Result chip — "{n} messages · {m} matches". */
    aiChatSearchCount: string;
    /** Empty result line — "No messages match \"{q}\"…". */
    aiChatSearchNoResults: string;
    /** Export button aria-label. */
    aiChatExport: string;
    /** Export success toast title. */
    aiChatExportDone: string;
    /** Tuning popover title (full). */
    aiChatTuning: string;
    /** Tuning trigger short label. */
    aiChatTuningLabel: string;
    /** "Provider defaults" badge. */
    aiChatTuningDefaults: string;
    aiChatTuningTemp: string;
    aiChatTuningTopP: string;
    aiChatTuningMaxTokens: string;
    /** Hint under the knobs. */
    aiChatTuningHint: string;
    aiChatTuningReset: string;
    // ─── Ask-AI dropdown (ask-ai-button) ─────────────────────────────
    /** Default button label. */
    askAiLabel: string;
    /** Integrated-AI menu item label. */
    askAiIntegrated: string;
    /** External endpoints group label. */
    askAiExternalLabel: string;
    /** "Copy question only" item. */
    askAiCopyOnly: string;
    /** Hint on the integrated item. */
    askAiOpensSidebar: string;
    /** Hint on the first external item. */
    askAiCopiesQuestion: string;
    // ─── Settings dialog chrome (settings-dialog.tsx) ────────────
    /** The tab rail labels. */
    settingsTabEditor: string;
    settingsTabHistory: string;
    settingsTabFormatting: string;
    settingsTabPython: string;
    settingsTabCollaboration: string;
    settingsTabFocus: string;
    settingsTabAI: string;
    settingsTabNav: string;
    settingsTabAccessibility: string;
    settingsTabCapture: string;
    settingsTabMedia: string;
    settingsTabExport: string;
    settingsTabBackup: string;
    settingsTabCache: string;
    settingsTabAdvanced: string;
    settingsTabProject: string;
    settingsTabShortcuts: string;
    /** The settings search box. */
    settingsSearch: string;
    /** The clear-search button aria-label. */
    settingsSearchClear: string;
    /** The footer action buttons. */
    settingsResetDefaults: string;
    settingsResetPage: string;
    settingsExport: string;
    settingsImport: string;
    settingsRevert: string;
    settingsCancel: string;
    settingsSave: string;
    // ─── File menu (menu-bar.tsx File ▸) ─────
    fileItemTriggerTip: string;
    fileSectionNew: string;
    fileItemNewFolder: string;
    fileItemNewFolderTip: string;
    fileItemNewFile: string;
    fileItemNewFileTip: string;
    fileItemUploadZip: string;
    fileItemUploadZipTip: string;
    fileSectionOpen: string;
    fileItemOpenProject: string;
    fileItemOpenProjectTip: string;
    fileItemDefaultProject: string;
    fileItemDefaultProjectTip: string;
    fileItemOpenFolder: string;
    fileItemOpenFolderTip: string;
    fileItemCreateProject: string;
    fileItemCreateProjectTip: string;
    fileItemOpenFromUrl: string;
    fileItemOpenFromUrlTip: string;
    fileSectionSaveDownload: string;
    fileItemSaveTip: string;
    fileItemSaveAll: string;
    fileItemSaveAllTip: string;
    fileItemCloseAllEditors: string;
    fileItemCloseAllEditorsTip: string;
    fileItemCloseAllProjects: string;
    fileItemCloseAllProjectsTip: string;
    fileItemDownload: string;
    fileItemDownloadTip: string;
    fileItemPublishSnapshot: string;
    fileItemPublishSnapshotTip: string;
    fileItemPublishGallery: string;
    fileItemPublishGalleryTip: string;
    fileItemSettings: string;
    fileItemSettingsTip: string;
    // ─── Edit menu (menu-bar.tsx Edit ▸) ─────
    editItemTriggerTip: string;
    editSectionUndoClipboard: string;
    editItemUndo: string;
    editItemUndoTip: string;
    editItemUndoViewerTip: string;
    editItemRedo: string;
    editItemRedoTip: string;
    editItemRedoViewerTip: string;
    editItemManagedUndo: string;
    editItemManagedUndoOnTip: string;
    editItemManagedUndoOffTip: string;
    editItemUndoHistory: string;
    editItemUndoHistoryTip: string;
    editItemUndoHistoryViewerTip: string;
    editItemCut: string;
    editItemCutTip: string;
    editItemCutDisabledTip: string;
    editItemCopy: string;
    editItemCopyTip: string;
    editItemCopyDisabledTip: string;
    editItemPaste: string;
    editItemPasteTip: string;
    editItemPasteDisabledTip: string;
    editItemClipboardHistory: string;
    editItemClipboardHistoryTip: string;
    editSectionFindReplace: string;
    editItemFind: string;
    editItemFindTip: string;
    editItemFindDisabledTip: string;
    editItemReplace: string;
    editItemReplaceTip: string;
    editItemReplaceDisabledTip: string;
    editItemFindInFiles: string;
    editItemFindInFilesTip: string;
    editSectionFormatLines: string;
    editItemFormat: string;
    editItemFormatting: string;
    editItemFormatTipPy: string;
    editItemFormatTipHtml: string;
    editItemFormatTipGeneric: string;
    editItemFormatDisabledTip: string;
    editItemOrganizeImports: string;
    editItemOrganizeImportsTip: string;
    editItemOrganizeImportsDisabledTip: string;
    editItemAutoIndent: string;
    editItemReindenting: string;
    editItemAutoIndentTipPy: string;
    editItemAutoIndentTipGeneric: string;
    editItemAutoIndentDisabledTip: string;
    editItemLinesCase: string;
    editItemLinesCaseTip: string;
    editItemToggleComment: string;
    editItemToggleCommentTip: string;
    editItemDuplicateLine: string;
    editItemDuplicateLineTip: string;
    editItemMoveLineUp: string;
    editItemMoveLineUpTip: string;
    editItemMoveLineDown: string;
    editItemMoveLineDownTip: string;
    editItemDeleteLine: string;
    editItemDeleteLineTip: string;
    editItemJoinLines: string;
    editItemJoinLinesTip: string;
    editItemSplitLines: string;
    editItemSplitLinesTip: string;
    editItemSurroundWith: string;
    editItemSurroundWithTip: string;
    editItemSurroundTip: string;
    editItemSortLines: string;
    editItemSortLinesTip: string;
    editItemUniqueLines: string;
    editItemUniqueLinesTip: string;
    editItemReverseLines: string;
    editItemReverseLinesTip: string;
    editItemShuffleLines: string;
    editItemShuffleLinesTip: string;
    editItemSelectAll: string;
    editItemSelectAllTip: string;
    editItemCopyAsMarkdown: string;
    editItemCopyAsMarkdownTip: string;
    editItemUppercaseTip: string;
    editItemLowercaseTip: string;
    editItemTitleCaseTip: string;
    editItemCamelCaseTip: string;
    editItemPascalCaseTip: string;
    editItemSnakeCaseTip: string;
    editItemKebabCaseTip: string;
    editItemConstantCaseTip: string;
    editItemTrimTrailing: string;
    editItemTrimTrailingTip: string;
    editItemFoldAll: string;
    editItemFoldAllTip: string;
    editItemUnfoldAll: string;
    editItemUnfoldAllTip: string;
    editSectionScreenshots: string;
    editItemScreenshotWindow: string;
    editItemScreenshotWindowTip: string;
    editItemScreenshotCode: string;
    editItemScreenshotCodeTip: string;
    editItemScreenshotRegion: string;
    editItemScreenshotRegionTip: string;
    /** The navbar screenshot split-button's window-kind item tooltip. */
    editItemScreenshotWindowPickerTip: string;
    /** The navbar screenshot split-button's code-kind item tooltip. */
    editItemScreenshotCodePickerTip: string;
    /** The navbar screenshot split-button's region-kind item tooltip. */
    editItemScreenshotRegionPickerTip: string;
    // ─── View menu (menu-bar.tsx View ▸) ─────
    viewItemTriggerTip: string;
    viewSectionLayout: string;
    viewItemSidebar: string;
    viewItemSidebarHideTip: string;
    viewItemSidebarShowTip: string;
    viewItemBottomPanel: string;
    viewItemBottomPanelHideTip: string;
    viewItemBottomPanelShowTip: string;
    viewItemTerminalPanel: string;
    viewItemTerminalPanelHideTip: string;
    viewItemTerminalPanelShowTip: string;
    viewItemClearTerminal: string;
    viewItemClearTerminalTip: string;
    viewItemAiChat: string;
    viewItemAiChatHideTip: string;
    viewItemAiChatShowTip: string;
    viewItemTabsOnTop: string;
    viewItemTabsOnTopLeftTip: string;
    viewItemTabsOnTopTip: string;
    viewItemDistractionFree: string;
    viewItemTouchMode: string;
    viewItemTouchModeTip: string;
    viewItemTouchModeExitTip: string;
    viewItemDistractionFreeExitTip: string;
    viewItemDistractionFreeTip: string;
    viewItemFullscreen: string;
    viewItemFullscreenTip: string;
    viewItemEditor: string;
    viewItemEditorTip: string;
    viewItemWordWrap: string;
    viewItemWordWrapOffTip: string;
    viewItemWordWrapOnTip: string;
    viewItemMinimap: string;
    viewItemMinimapHideTip: string;
    viewItemMinimapShowTip: string;
    viewItemLineNumbers: string;
    viewItemLineNumbersHideTip: string;
    viewItemLineNumbersShowTip: string;
    viewItemIndentGuides: string;
    viewItemIndentGuidesHideTip: string;
    viewItemIndentGuidesShowTip: string;
    viewItemStickyScroll: string;
    viewItemStickyScrollOffTip: string;
    viewItemStickyScrollOnTip: string;
    viewItemTypewriterScrolling: string;
    viewItemTypewriterScrollingOffTip: string;
    viewItemTypewriterScrollingOnTip: string;
    viewItemCodeFolding: string;
    viewItemCodeFoldingOffTip: string;
    viewItemCodeFoldingOnTip: string;
    viewItemWhitespace: string;
    viewItemWhitespaceHideTip: string;
    viewItemWhitespaceShowTip: string;
    viewItemHighlightLine: string;
    viewItemHighlightLineOffTip: string;
    viewItemHighlightLineOnTip: string;
    viewItemSpellCheck: string;
    viewItemSpellCheckOffTip: string;
    viewItemSpellCheckOnTip: string;
    viewSectionZoom: string;
    viewItemIncreaseFont: string;
    viewItemIncreaseFontTip: string;
    viewItemDecreaseFont: string;
    viewItemDecreaseFontTip: string;
    viewItemResetFont: string;
    viewItemResetFontTip: string;
    viewItemRefreshProject: string;
    viewItemRefreshProjectTip: string;
    // ─── Window menu (menu-bar.tsx Window ▸) ─────
    windowItemTriggerTip: string;
    windowSectionPresets: string;
    windowItemWorkspaceSessions: string;
    windowItemWorkspaceSessionsTip: string;
    windowItemNextPreset: string;
    windowItemNextPresetTip: string;
    windowSectionPanels: string;
    windowItemSplitPane: string;
    windowItemSplitPaneTip: string;
    windowItemAiChatTip: string;
    windowItemZen: string;
    windowItemZenTip: string;
    windowItemResetLayout: string;
    windowItemResetLayoutTip: string;
    /** The layout dropdown's cycling item (navbar twin of Next Preset). */
    windowItemStepToNextPreset: string;
    /** The layout dropdown's active-preset badge. */
    windowItemActiveBadge: string;
    // ─── Terminal menu (menu-bar.tsx Terminal ▸) ─────
    terminalItemTriggerTip: string;
    terminalSectionSessions: string;
    terminalItemNewShell: string;
    terminalItemNewShellTip: string;
    terminalItemNewPython: string;
    terminalItemNewPythonTip: string;
    terminalSectionManage: string;
    terminalItemClearActive: string;
    terminalItemClearActiveTip: string;
    terminalItemKillActive: string;
    terminalItemKillActiveTip: string;
    terminalItemKillAll: string;
    terminalItemKillAllTip: string;
    terminalItemSendSelection: string;
    terminalItemSendSelectionTip: string;
    terminalItemFocus: string;
    terminalItemFocusTip: string;
    terminalItemNoSessionTip: string;
    // ─── Bookmarks menu (menu-bar.tsx Bookmarks ▸) ─────
    bookmarksItemTriggerTip: string;
    bookmarksSectionJumpTo: string;
    bookmarksItemEmpty: string;
    bookmarksItemBookmarkLine: string;
    bookmarksItemBookmarkLineTip: string;
    bookmarksItemBookmarkLineDisabledTip: string;
    bookmarksItemAll: string;
    bookmarksItemAllTip: string;
    // ─── Run & Go menu (menu-bar.tsx Run ▸) ─────
    runItemTriggerTip: string;
    runSectionExecution: string;
    runItemRunScript: string;
    runItemRunScriptTip: string;
    runItemRunScriptDisabledTip: string;
    runItemStopScript: string;
    runItemStopScriptTip: string;
    runItemRunAll: string;
    runItemRunAllTip: string;
    runItemRunWithCoverage: string;
    runItemRunWithCoverageTip: string;
    runItemRunWithCoverageDisabledTip: string;
    runItemRunInConsole: string;
    runItemRunInConsoleTip: string;
    runItemRunInConsoleDisabledTip: string;
    runItemDebugPdb: string;
    runItemDebugPdbTip: string;
    runItemDebugPdbDisabledTip: string;
    runItemTutorView: string;
    runItemTutorViewTip: string;
    runItemTimeTravel: string;
    runItemTimeTravelTip: string;
    runItemMultiPython: string;
    runItemMultiPythonTip: string;
    runItemLineProfile: string;
    runItemLineProfileTip: string;
    runItemRunQueue: string;
    runItemRunQueueTip: string;
    runItemScheduledRuns: string;
    runItemScheduledRunsTip: string;
    runItemScheduledRunsDisabledTip: string;
    runItemNotifyLabel: string;
    runItemNotifyOff: string;
    runItemNotifyHidden: string;
    runItemNotifyAlways: string;
    runItemNotifyTipOff: string;
    runItemNotifyTipHidden: string;
    runItemNotifyTipAlways: string;
    runSectionNavigation: string;
    runItemGoToFile: string;
    runItemGoToFileTip: string;
    runItemGoToFileProject: string;
    runItemGoToFileProjectTip: string;
    runItemGoToLine: string;
    runItemGoToLineTip: string;
    runItemGoToLineDisabledTip: string;
    runItemGoToSymbol: string;
    runItemGoToSymbolTip: string;
    runItemGoToSymbolDisabledTip: string;
    runItemGoToSymbolProject: string;
    runItemToggleHeaderSource: string;
    runItemToggleHeaderSourceTip: string;
    runItemGoToSymbolProjectTip: string;
    runItemBack: string;
    runItemBackTip: string;
    runItemForward: string;
    runItemForwardTip: string;
    runItemRecentFiles: string;
    runItemRecentFilesTip: string;
    runItemLocalHistory: string;
    runItemLocalHistoryTip: string;
    // ─── AI menu (menu-bar.tsx AI ▸) ─────
    aiItemTriggerTip: string;
    aiSectionChat: string;
    aiItemOpenChat: string;
    aiItemOpenChatTip: string;
    aiSectionCodeActions: string;
    aiItemExplain: string;
    aiItemExplainTip: string;
    aiItemImprove: string;
    aiItemImproveTip: string;
    aiItemExternalHint: string;
    aiItemPraxamBuiltIn: string;
    aiItemSidebarHint: string;
    aiSectionExternal: string;
    aiItemCopiesHint: string;
    aiItemCopyQuestion: string;
    aiItemCopyQuestionTip: string;
    aiSectionDeveloperTools: string;
    aiItemGenerateTests: string;
    aiItemGeneratingTests: string;
    aiItemGenerateTestsTip: string;
    aiItemGeneratingTestsTip: string;
    aiItemAgentMode: string;
    aiItemAgentModeTip: string;
    aiItemAiSettings: string;
    aiItemAiSettingsTip: string;
    // ─── Data menu (menu-bar.tsx Data ▸) ─────
    dataItemTriggerTip: string;
    dataSectionProfile: string;
    dataItemProfileFile: string;
    dataItemProfileFileTip: string;
    dataItemProfileFileDisabledTip: string;
    dataItemStatsBandHint: string;
    dataItemDataProfiler: string;
    dataItemDataProfilerTip: string;
    dataItemDeckHint: string;
    dataSectionExploreTransform: string;
    dataItemChartPreview: string;
    dataItemChartPreviewTip: string;
    dataItemChartPreviewDisabledTip: string;
    dataItemTransformPipeline: string;
    dataItemTransformPipelineTip: string;
    dataItemTransformPipelineDisabledTip: string;
    dataItemSqlWorkbench: string;
    dataItemSqlWorkbenchTip: string;
    // ─── Tools menu (menu-bar.tsx Tools ▸) ─────
    toolsItemTriggerTip: string;
    toolsSectionCode: string;
    toolsItemCodeQuality: string;
    toolsItemCodeQualityTip: string;
    toolsItemFormatCurrent: string;
    toolsItemLintCurrent: string;
    toolsItemLintCurrentTip: string;
    toolsItemLintCurrentDisabledTip: string;
    toolsItemRunAllTests: string;
    toolsItemRunAllTestsTip: string;
    toolsItemExport: string;
    toolsItemExportTip: string;
    toolsItemExportMd: string;
    toolsItemExportMdTip: string;
    toolsItemExportIpynb: string;
    toolsItemExportIpynbTip: string;
    toolsItemExportHtml: string;
    toolsItemExportHtmlTip: string;
    toolsItemExportTxt: string;
    toolsItemExportTxtTip: string;
    toolsItemExportJson: string;
    toolsItemExportJsonTip: string;
    toolsItemExportPdf: string;
    toolsItemExportPdfTip: string;
    toolsItemExportSessionReport: string;
    toolsItemExportSessionReportTip: string;
    toolsItemExportLatex: string;
    toolsItemExportLatexTip: string;
    toolsItemExportRst: string;
    toolsItemExportRstTip: string;
    toolsItemCopyAsMarkdown: string;
    toolsItemCopyAsMarkdownTip: string;
    toolsItemExportGithubRepo: string;
    toolsItemExportGithubRepoTip: string;
    toolsItemCompressFile: string;
    toolsItemCompressFileTip: string;
    toolsItemCompressFolder: string;
    toolsItemCompressFolderTip: string;
    toolsSectionAnalysisLibrary: string;
    toolsItemCodeAnalysis: string;
    toolsItemCodeAnalysisTip: string;
    toolsItemRunDiff: string;
    toolsItemRunDiffTip: string;
    toolsItemSmartPaste: string;
    toolsItemSmartPasteTip: string;
    toolsItemRegexLab: string;
    toolsItemRegexLabTip: string;
    toolsItemDependencyGraph: string;
    toolsItemDependencyGraphTip: string;
    toolsItemNotebookRefinery: string;
    toolsItemNotebookRefineryTip: string;
    toolsItemCompareFiles: string;
    toolsItemCompareFilesTip: string;
    toolsItemCancelCompare: string;
    toolsItemCancelCompareTip: string;
    toolsItemSnippetsLibrary: string;
    toolsItemSnippetsLibraryTip: string;
    toolsItemSnippets: string;
    toolsItemSnippetsTip: string;
    toolsItemSnippetManager: string;
    toolsItemSnippetManagerTip: string;
    toolsItemProjectDictionary: string;
    toolsItemProjectDictionaryTip: string;
    toolsSectionWorkbenches: string;
    toolsItemWorkbenchesTip: string;
    toolsItemDuckdb: string;
    toolsItemDuckdbTip: string;
    toolsItemApiClient: string;
    toolsItemApiClientTip: string;
    toolsItemHexEditor: string;
    toolsItemHexEditorTip: string;
    toolsItemAstExplorer: string;
    toolsItemAstExplorerTip: string;
    toolsItemBytecodeInspector: string;
    toolsItemBytecodeInspectorTip: string;
    toolsItemDocstringStudio: string;
    toolsItemDocstringStudioTip: string;
    /** Tools ▸ Workbenches ▸ Code Smell Detector… (the heuristic scan). */
    toolsItemCodeSmells: string;
    toolsItemCodeSmellsTip: string;
    toolsItemTaskRunner: string;
    toolsItemTaskRunnerTip: string;
    /** Tools ▸ Workbenches ▸ Schema Designer… (the ER canvas). */
    toolsItemSchemaDesigner: string;
    toolsItemSchemaDesignerTip: string;
    /** Tools ▸ Workbenches ▸ Anonymize Data… (the PII masker). */
    toolsItemAnonymizeData: string;
    toolsItemAnonymizeDataTip: string;
    /** Tools ▸ Workbenches ▸ Vector Store… (the semantic snippet search). */
    toolsItemVectorStore: string;
    toolsItemVectorStoreTip: string;
    toolsSectionUtilities: string;
    toolsItemEnvironment: string;
    toolsItemEnvironmentTip: string;
    toolsItemProjectHealth: string;
    toolsItemProjectHealthTip: string;
    toolsItemDependencyManager: string;
    toolsItemDependencyManagerTip: string;
    toolsItemRunHistory: string;
    toolsItemRunHistoryTip: string;
    toolsItemDevToolbox: string;
    toolsItemDevToolboxTip: string;
    toolsItemJumpTo: string;
    toolsItemJumpToTip: string;
    toolsItemAppearanceAccess: string;
    toolsItemAppearanceAccessTip: string;
    toolsItemAccessibility: string;
    toolsItemAccessibilityTip: string;
    toolsItemHighContrast: string;
    toolsItemHighContrastTip: string;
    toolsItemLargeText: string;
    toolsItemLargeTextTip: string;
    toolsItemIncreaseFontTip: string;
    toolsItemDecreaseFontTip: string;
    toolsItemDyslexiaFriendly: string;
    toolsItemDyslexiaFriendlyTip: string;
    toolsItemColorBlind: string;
    toolsItemColorBlindTip: string;
    toolsItemScreenReader: string;
    toolsItemScreenReaderTip: string;
    toolsItemReduceMotion: string;
    toolsItemReduceMotionTip: string;
    toolsItemEnhancedFocus: string;
    toolsItemEnhancedFocusTip: string;
    toolsItemWrapTab: string;
    toolsItemWrapTabTip: string;
    toolsItemAlwaysShowShortcuts: string;
    toolsItemAlwaysShowShortcutsTip: string;
    toolsItemStickyCursor: string;
    toolsItemStickyCursorTip: string;
    toolsItemShowWhitespace: string;
    toolsItemShowWhitespaceTip: string;
    toolsItemHighlightLineTip: string;
    toolsItemOpenFullSettings: string;
    toolsItemOpenFullSettingsTip: string;
    toolsItemInterfaceTheme: string;
    toolsItemInterfaceThemeTip: string;
    // ─── Git menu (menu-bar.tsx Git ▸) ─────
    gitItemTriggerTip: string;
    gitItemNoRepoNotice: string;
    gitSectionRepository: string;
    gitItemCommit: string;
    gitItemCommitTip: string;
    gitItemCommitDisabledTip: string;
    gitItemCommitHistory: string;
    gitItemCommitHistoryTip: string;
    gitItemCommitHistoryDisabledTip: string;
    gitItemGraphView: string;
    gitItemGraphViewTip: string;
    gitItemGraphViewDisabledTip: string;
    gitItemBranches: string;
    gitItemBranchesTip: string;
    gitItemBranchesDisabledTip: string;
    gitItemStashes: string;
    gitItemStashesTip: string;
    gitItemStashesDisabledTip: string;
    gitItemViewChanges: string;
    gitItemViewChangesTip: string;
    gitItemViewChangesDisabledTip: string;
    gitItemAiReview: string;
    gitItemAiReviewTip: string;
    gitItemAiReviewNoRepoTip: string;
    gitItemAiReviewNoChangesTip: string;
    gitItemMergeEditor: string;
    gitItemMergeEditorTip: string;
    gitItemMergeEditorDisabledTip: string;
    gitSectionCompare: string;
    gitItemNoRepoStatus: string;
    gitItemCleanStatus: string;
    /** The View Changes dirty-count badge suffix — "{n} modified". */
    gitItemModifiedSuffix: string;
    /** The status line under the dirty count (singular). */
    gitItemDirtyStatusOne: string;
    /** The status line under the dirty count (plural). */
    gitItemDirtyStatusMany: string;
    // ─── Focus menu (menu-bar.tsx Focus ▸) ─────
    focusItemTriggerTip: string;
    focusSectionArm: string;
    focusItemPomodoro: string;
    focusItemPomodoroTip: string;
    focusItemRule5217: string;
    focusItemRule5217Tip: string;
    focusItemDeepWork: string;
    focusItemDeepWorkTip: string;
    focusItemCustomSession: string;
    focusItemCustomSessionTip: string;
    focusItemCustomSessionTitleTip: string;
    focusSectionControl: string;
    focusSectionAmbient: string;
    focusItemAmbientOn: string;
    focusItemAmbientOff: string;
    focusItemAmbientToggleTip: string;
    focusItemAmbientToggleTipCard: string;
    focusItemAmbientMixer: string;
    focusItemAmbientMixerTip: string;
    focusItemAmbientMixerTipCard: string;
    focusSectionStats: string;
    focusItemShowFloatingTimer: string;
    focusItemShowFloatingTimerTip: string;
    focusItemShowFloatingTimerTipCard: string;
    focusItemHideFloatingTimer: string;
    focusItemHideFloatingTimerTip: string;
    focusItemHideFloatingTimerTipCard: string;
    focusItemFocusSettings: string;
    focusItemFocusSettingsTip: string;
    focusItemFocusSettingsTipCard: string;
    focusItemStudyStatistics: string;
    focusItemStudyStatisticsTip: string;
    focusItemStudyStatisticsTipCard: string;
    /** The Start Countdown item's idle label. */
    focusItemStartCountdown: string;
    /** The smart control item's idle label. */
    focusItemStartPauseResume: string;
    /** The Skip item's idle label. */
    focusItemSkipPhase: string;
    /** The Stop item's label. */
    focusItemStopSession: string;
    /** The pulsing live-session badge. */
    focusItemLiveBadge: string;
    /** The paused-session badge. */
    focusItemHeldBadge: string;
    /** The ambient on-count suffix — "{n} in mix". */
    focusItemInMixSuffix: string;
    /** The ambient mixer on-count suffix — "{n} on". */
    focusItemOnSuffix: string;
    // ─── Examples menu (menu-bar.tsx Examples ▸) ─────
    examplesItemTriggerTip: string;
    examplesSectionBrowse: string;
    examplesItemFooter: string;
    examplesItemCreatedSuffix: string;
    // ─── Help menu (menu-bar.tsx Help ▸) ─────
    helpItemTriggerTip: string;
    helpSectionGettingStarted: string;
    helpItemShortcuts: string;
    helpItemShortcutsTip: string;
    helpItemShortcutTrainer: string;
    helpItemShortcutTrainerTip: string;
    helpItemTutorial: string;
    helpItemTutorialTip: string;
    helpItemInstallApp: string;
    helpItemInstallAppTip: string;
    helpItemCheckUpdates: string;
    helpItemEnvDoctor: string;
    helpItemEnvDoctorTip: string;
    helpItemWorkspaceStats: string;
    helpItemWorkspaceStatsTip: string;
    helpItemCheckUpdatesTip: string;
    helpSectionAbout: string;
    helpItemAboutAuthor: string;
    helpItemAboutAuthorTip: string;
    helpItemViewOnGithub: string;
    helpItemViewOnGithubTip: string;
    helpItemReadTheDocs: string;
    helpItemReadTheDocsTip: string;
    helpItemSupportProject: string;
    helpItemSupportProjectTip: string;
    helpItemSupportQr: string;
    helpItemSupportQrTip: string;
    // ─── Workspace trust dialog (workspace-trust-dialog.tsx) ─────
    /** The dialog title. */
    trustTitle: string;
    /** Body line — "{root} can run code, install packages and start shells on this machine." */
    trustBody: string;
    /** The root fallback while /api/workspace-info is in flight. */
    trustCurrentProject: string;
    /** The restricted-mode card heading. */
    trustRestrictedMode: string;
    /** The restricted-mode card body. */
    trustRestrictedBody: string;
    /** The trust card heading. */
    trustFullExecution: string;
    /** The trust card body. */
    trustFullBody: string;
    /** Footer — keep restricted. */
    trustKeepRestricted: string;
    /** Footer — trust the workspace. */
    trustWorkspace: string;
    /** Adoption toast — "Workspace trust restored from this project's identity." */
    trustRestoredNotice: string;
    /** The audit-log section heading. */
    trustRecentDecisions: string;
    /** Audit-log row state — trusted. */
    trustLogTrusted: string;
    /** Audit-log row state — restricted. */
    trustLogRestricted: string;
    /** Audit-log row state — dismissed. */
    trustLogDismissed: string;
    /** The dialog's aria-label. */
    trustDialogAria: string;
}

const EN: ChromeStrings = {
    menuFile: "File",
    menuEdit: "Edit",
    menuView: "View",
    menuWindow: "Window",
    menuTerminal: "Terminal",
    menuBookmarks: "Bookmarks",
    menuRun: "Run & Go",
    menuAi: "AI",
    menuData: "Data",
    menuTools: "Tools",
    menuExtensions: "Extensions",
    menuGit: "Git",
    menuCollaborate: "Collaborate",
    menuFocus: "Focus",
    menuExamples: "Examples",
    menuHelp: "Help",
    menuBarScrollTip: "All the menus — scroll the row left/right (wheel or drag) on narrow screens",
    tabOutput: "Output",
    tabDiag: "Diag",
    tabNotes: "Notes",
    tabTodos: "TODOs",
    tabTests: "Tests",
    tabTerminal: "Terminal",
    tabPlots: "Plots",
    runButton: "Run",
    stopButton: "Stop",
    stoppingButton: "Stopping…",
    saveButton: "Save",
    explore: "Explorer",
    aiChatTitle: "AI Assistant",
    aiChatPlaceholder: "Ask about your code…  (Enter to send, Shift+Enter for newline)",
    aiChatSend: "Send",
    aiChatStop: "Stop",
    aiChatClear: "Clear chat",
    aiChatSearch: "Search messages",
    aiChatSearchCount: "{n} messages · {m} matches",
    aiChatSearchNoResults: "No messages match \u201C{q}\u201D — try a shorter query.",
    aiChatExport: "Export conversation as Markdown",
    aiChatExportDone: "Conversation exported",
    aiChatTuning: "Sampling controls (temperature, top_p, max tokens)",
    aiChatTuningLabel: "Tuning",
    aiChatTuningDefaults: "Provider defaults",
    aiChatTuningTemp: "Temperature",
    aiChatTuningTopP: "Top P",
    aiChatTuningMaxTokens: "Max tokens",
    aiChatTuningHint: "Custom knobs ride every request to the model.",
    aiChatTuningReset: "Reset",
    askAiLabel: "Ask AI",
    askAiIntegrated: "Praxam AI (built-in)",
    askAiExternalLabel: "External AI endpoints",
    askAiCopyOnly: "Copy question only",
    askAiOpensSidebar: "opens in sidebar",
    askAiCopiesQuestion: "copies question",
    settingsTabEditor: "Editor",
    settingsTabHistory: "History",
    settingsTabFormatting: "Formatting",
    settingsTabPython: "Python",
    settingsTabCollaboration: "Collaboration",
    settingsTabFocus: "Focus",
    settingsTabAI: "AI",
    settingsTabNav: "Nav",
    settingsTabAccessibility: "Accessibility",
    settingsTabCapture: "Capture",
    settingsTabMedia: "Media",
    settingsTabExport: "Export",
    settingsTabBackup: "Backup",
    settingsTabCache: "Cache",
    settingsTabAdvanced: "Advanced",
    settingsTabProject: "Project",
    settingsTabShortcuts: "Shortcuts",
    settingsSearch: "Search settings by name or description…",
    settingsSearchClear: "Clear search",
    settingsResetDefaults: "Reset To Defaults",
    settingsResetPage: "Reset This Page",
    settingsExport: "Export",
    settingsImport: "Import",
    settingsRevert: "Revert",
    settingsCancel: "Cancel",
    settingsSave: "Save",
    // File menu (menu-bar.tsx File ▸)
    fileItemTriggerTip: "File menu — new, save, download, settings",
    fileSectionNew: "New",
    fileItemNewFolder: "New Folder…",
    fileItemNewFolderTip: "Create a new empty folder (File → New folder)",
    fileItemNewFile: "New File…",
    fileItemNewFileTip: "Create a new empty file in a folder (with default content per extension)",
    fileItemUploadZip: "Upload ZIP As New Project…",
    fileItemUploadZipTip: "Upload a .zip archive — extracts into a new project directory and switches to it",
    fileSectionOpen: "Open",
    fileItemOpenProject: "Open Project",
    fileItemOpenProjectTip: "Switch the active project",
    fileItemDefaultProject: "Default (python_scripts/)",
    fileItemDefaultProjectTip: "Switch to the default python_scripts/ project",
    fileItemOpenFolder: "Open Folder…",
    fileItemOpenFolderTip: "Browse the filesystem (starting at the projects directory) and open any folder as the active project",
    fileItemCreateProject: "Create New Project…",
    fileItemCreateProjectTip: "Create a new empty project directory under the app root and switch to it",
    fileItemOpenFromUrl: "Open from GitHub URL…",
    fileItemOpenFromUrlTip: "Import a GitHub repository, a subfolder or a gist into the workspace (shallow import — reload from source anytime)",
    fileSectionSaveDownload: "Save & Download",
    fileItemSaveTip: "Save the current file (⌘S)",
    fileItemSaveAll: "Save All",
    fileItemSaveAllTip: "Save all open editor tabs (⌘⌥S)",
    fileItemCloseAllEditors: "Close All Editors",
    fileItemCloseAllEditorsTip: "Close every open editor tab — the workspace goes blank until you open another file",
    fileItemCloseAllProjects: "Close All Projects",
    fileItemCloseAllProjectsTip: "Unload every project and return to the initial empty start screen (persists across reloads until you open a project)",
    fileItemDownload: "Download Current File…",
    fileItemDownloadTip: "Download the current file to your computer",
    fileItemPublishSnapshot: "Publish Snapshot Link…",
    fileItemPublishSnapshotTip: "Encode the current workspace into a shareable URL hash — opening the link restores these files into the workspace",
    fileItemPublishGallery: "Publish Static Gallery…",
    fileItemPublishGalleryTip: "Publish this project as ONE self-contained, syntax-highlighted, read-only gallery page — code and figures embedded, renders offline forever",
    fileItemSettings: "Settings…",
    fileItemSettingsTip: "Open the Settings dialog (⌘,)",
    // Edit menu (menu-bar.tsx Edit ▸)
    editItemTriggerTip: "Edit menu — undo, redo, cut, copy, paste, find, format",
    editSectionUndoClipboard: "Undo & Clipboard",
    editItemUndo: "Undo",
    editItemUndoTip: "Undo the last edit group (⌘Z)",
    editItemUndoViewerTip: "Undo the last edit group in the file viewer's editor (⌘Z)",
    editItemRedo: "Redo",
    editItemRedoTip: "Redo the last undone edit (⌘⇧Z)",
    editItemRedoViewerTip: "Redo the last undone edit in the file viewer's editor (⌘⇧Z)",
    editItemManagedUndo: "Praxam-Managed Undo History",
    editItemManagedUndoOnTip: "The IDE's own sequenced history owns Ctrl+Z — every edit group is walked back in exact order. Uncheck to use the browser's default undo.",
    editItemManagedUndoOffTip: "The browser's default textarea undo is active — structured edits can clear it. Check to restore the IDE's sequenced history.",
    editItemUndoHistory: "Undo History…",
    editItemUndoHistoryTip: "Browse the full undo timeline and jump to any recorded state — the timeline keeps walking with Ctrl+Z after the jump",
    editItemUndoHistoryViewerTip: "Browse the file editor's undo timeline and jump to any recorded state",
    editItemCut: "Cut",
    editItemCutTip: "Cut the selection (⌘X)",
    editItemCutDisabledTip: "Enabled only for .py files (the Python editor) — the current file is a {kind} file",
    editItemCopy: "Copy",
    editItemCopyTip: "Copy the selection (⌘C)",
    editItemCopyDisabledTip: "Enabled only for .py files (the Python editor) — every other kind copies through its own viewer's Copy actions",
    editItemPaste: "Paste",
    editItemPasteTip: "Paste the clipboard contents (⌘V)",
    editItemPasteDisabledTip: "Enabled only for .py files (the Python editor) — every other kind pastes directly in its Edit-mode textarea (Ctrl+V)",
    editItemClipboardHistory: "Clipboard History…",
    editItemClipboardHistoryTip: "Browse every text you copied in this workspace and paste any past entry at the caret (Ctrl+Shift+V)",
    editSectionFindReplace: "Find & Replace",
    editItemFind: "Find…",
    editItemFindTip: "Open the in-editor find bar (⌘F)",
    editItemFindDisabledTip: "Enabled only for .py files (the Python editor's find bar) — every other kind has its own Find in the view mode or right-click menu",
    editItemReplace: "Replace…",
    editItemReplaceTip: "Find and replace in the current file (⌘⌥F)",
    editItemReplaceDisabledTip: "Enabled only for .py files (the Python editor's find & replace) — every other kind replaces in Edit mode or through the spell popover",
    editItemFindInFiles: "Find In Files…",
    editItemFindInFilesTip: "Search across every .py file in the project and replace across files (⌘⇧H)",
    editSectionFormatLines: "Format & Lines",
    editItemFormat: "Format Document",
    editItemFormatting: "Formatting…",
    editItemFormatTipPy: "Format the current .py file with black/ruff (⌘⇧F)",
    editItemFormatTipHtml: "Beautify the HTML file — valid in view and edit mode",
    editItemFormatTipGeneric: "Format the current file — valid in view and edit mode",
    editItemFormatDisabledTip: "Formatting targets the FORMATTABLE text kinds: .py (black/ruff), .md / .html / .json / .toml / .yaml / .css / .sql and the code family (.js, .ts, .m, .java, .c, .cpp, .r, .sh, .rb, .php, .go, .lua, .pl, .rs, .jl, .kt, .swift, .ps1, .bat…)",
    editItemOrganizeImports: "Organize Imports",
    editItemOrganizeImportsTip: "Sort, merge and dedupe the import block with ruff (--select I --fix)",
    editItemOrganizeImportsDisabledTip: "Enabled only for .py files — ruff's import organization is a Python-only pass (no black fallback)",
    editItemAutoIndent: "Auto-Indent File",
    editItemReindenting: "Re-indenting…",
    editItemAutoIndentTipPy: "Re-indent the current file to the configured indentation (Settings → Editor → Indentation) and normalize the gap before inline # comments (default 2 spaces)",
    editItemAutoIndentTipGeneric: "Re-indent the current file to the configured indentation — valid in view and edit mode",
    editItemAutoIndentDisabledTip: "Re-indenting targets the FORMATTABLE text kinds: .py, .md, .html, .json, .toml, .yaml, .css, .sql and the code family (.js, .ts, .java, .c, .cpp, …)",
    editItemLinesCase: "Lines & Case",
    editItemLinesCaseTip: "Comment, duplicate, move lines, convert case, trim whitespace, fold",
    editItemToggleComment: "Toggle Comment",
    editItemToggleCommentTip: "Toggle # comments on the selected lines (or the caret's line)",
    editItemDuplicateLine: "Duplicate Line",
    editItemDuplicateLineTip: "Duplicate the current line (or every selected line)",
    editItemMoveLineUp: "Move Line Up",
    editItemMoveLineUpTip: "Move the current line (or selection) up",
    editItemMoveLineDown: "Move Line Down",
    editItemMoveLineDownTip: "Move the current line (or selection) down",
    editItemDeleteLine: "Delete Line",
    editItemDeleteLineTip: "Delete the caret's line — or every selected line",
    editItemJoinLines: "Join Lines",
    editItemJoinLinesTip: "Join the caret's line with the next (or join every selected line into one)",
    editItemSplitLines: "Split Lines",
    editItemSplitLinesTip: "Split the selection (or the caret's line) at commas into one item per line",
    editItemSurroundWith: "Surround With",
    editItemSurroundWithTip: "Wrap the selection (or the word at the caret) with delimiters",
    editItemSurroundTip: "Wrap the selection in {what}",
    editItemSortLines: "Sort Selected Lines",
    editItemSortLinesTip: "Sort the selected lines alphabetically",
    editItemUniqueLines: "Unique Lines",
    editItemUniqueLinesTip: "Remove duplicate lines from the selection (first occurrence wins)",
    editItemReverseLines: "Reverse Lines",
    editItemReverseLinesTip: "Reverse the order of the selected lines",
    editItemShuffleLines: "Shuffle Lines",
    editItemShuffleLinesTip: "Shuffle the selected lines into a random order (great for quiz/flashcard data)",
    editItemSelectAll: "Select All",
    editItemSelectAllTip: "Select the entire buffer (Ctrl+A)",
    editItemCopyAsMarkdown: "Copy As Markdown Block",
    editItemCopyAsMarkdownTip: "Copy the selected lines wrapped in a fenced Markdown code block — paste straight into a README or issue",
    editItemUppercaseTip: "Convert the selection (or word at the caret) to UPPERCASE",
    editItemLowercaseTip: "Convert the selection (or word at the caret) to lowercase",
    editItemTitleCaseTip: "Convert the selection (or word at the caret) to Title Case",
    editItemCamelCaseTip: "Convert the selection (or word at the caret) to camelCase",
    editItemPascalCaseTip: "Convert the selection (or word at the caret) to PascalCase",
    editItemSnakeCaseTip: "Convert the selection (or word at the caret) to snake_case",
    editItemKebabCaseTip: "Convert the selection (or word at the caret) to kebab-case",
    editItemConstantCaseTip: "Convert the selection (or word at the caret) to CONSTANT_CASE",
    editItemTrimTrailing: "Trim Trailing Whitespace",
    editItemTrimTrailingTip: "Remove trailing whitespace from every line in the current file",
    editItemFoldAll: "Fold All Blocks",
    editItemFoldAllTip: "Fold every def/class block in the current file (edit mode)",
    editItemUnfoldAll: "Unfold All Blocks",
    editItemUnfoldAllTip: "Unfold every block in the current file (edit mode)",
    editSectionScreenshots: "Screenshots",
    editItemScreenshotWindow: "Screenshot: window…",
    editItemScreenshotWindowTip: "Screenshot one frame of the picked window (falls back to the app's workspace region) — then Save To File / Download / Copy",
    editItemScreenshotCode: "Screenshot: code…",
    editItemScreenshotCodeTip: "Render the WHOLE open file into a single PNG — filename header, line numbers, syntax-tinted",
    editItemScreenshotRegion: "Screenshot: region…",
    editItemScreenshotRegionTip: "Pick the screen, then drag a scissors-style rectangle over the frozen frame to snip exactly that region (falls back to the selected text lines)",
    editItemScreenshotWindowPickerTip: "Screenshot the IDE's own workspace region (rasterized from the live DOM — no OS picker)",
    editItemScreenshotCodePickerTip: "Render the whole open file into a single PNG",
    editItemScreenshotRegionPickerTip: "Freeze the IDE, then snip just the dragged region — the capture stays inside the app",
    // View menu (menu-bar.tsx View ▸)
    viewItemTriggerTip: "View menu — panels, navigation, editor chrome, zoom, refresh",
    viewSectionLayout: "Layout",
    viewItemSidebar: "Sidebar",
    viewItemSidebarHideTip: "Hide the file-tree sidebar (⌘B)",
    viewItemSidebarShowTip: "Show the file-tree sidebar (⌘B)",
    viewItemBottomPanel: "Bottom Panel",
    viewItemBottomPanelHideTip: "Hide the bottom Output/Diagnostics/Notes panel (⌘J)",
    viewItemBottomPanelShowTip: "Show the bottom Output/Diagnostics/Notes panel (⌘J)",
    viewItemTerminalPanel: "Terminal Panel",
    viewItemTerminalPanelHideTip: "Hide the integrated terminal panel (⌘`)",
    viewItemTerminalPanelShowTip: "Show the integrated terminal panel (⌘`) — a real shell / Python REPL in the bottom panel",
    viewItemClearTerminal: "Clear Terminal",
    viewItemClearTerminalTip: "Clear the active terminal session's scrollback (the menu twin of the panel's trash button)",
    viewItemAiChat: "AI Chat Sidebar",
    viewItemAiChatHideTip: "Hide the AI chat sidebar (⌘⇧L)",
    viewItemAiChatShowTip: "Show the AI chat sidebar (⌘⇧L)",
    viewItemTabsOnTop: "Tabs On Top Of Bottom Panel",
    viewItemTabsOnTopLeftTip: "Move the bottom panel tabs back to the left rail",
    viewItemTabsOnTopTip: "Move the bottom panel tabs to a horizontal row on top of the panel",
    viewItemDistractionFree: "Distraction-Free Mode",
    viewItemTouchMode: "Touch Mode",
    viewItemTouchModeTip: "Bigger touch targets and wider scrollbars for tablet and phone screens (composes with distraction-free mode)",
    viewItemTouchModeExitTip: "Return to the pointer-optimized layout sizing",
    viewItemDistractionFreeExitTip: "Exit distraction-free mode (Shift+F11)",
    viewItemDistractionFreeTip: "Enter distraction-free mode (Shift+F11) — hides header, menu, sidebar, and bottom panel",
    viewItemFullscreen: "Fullscreen",
    viewItemFullscreenTip: "Toggle the browser's fullscreen mode (F11) — the whole page fills the screen",
    viewItemEditor: "Editor",
    viewItemEditorTip: "Every editor-appearance toggle in one place — word wrap, minimap, line numbers, indent guides, sticky scroll, folding, ruler, whitespace, current-line highlight, spell check",
    viewItemWordWrap: "Word Wrap",
    viewItemWordWrapOffTip: "Turn code word wrap OFF — long lines get a horizontal scrollbar",
    viewItemWordWrapOnTip: "Turn code word wrap ON — long lines wrap onto the next row",
    viewItemMinimap: "Minimap",
    viewItemMinimapHideTip: "Hide the minimap overview on the right of the code viewer",
    viewItemMinimapShowTip: "Show a scaled-down minimap overview beside the code",
    viewItemLineNumbers: "Line Numbers",
    viewItemLineNumbersHideTip: "Hide line numbers in the code viewer",
    viewItemLineNumbersShowTip: "Show line numbers in the code viewer",
    viewItemIndentGuides: "Indent Guides",
    viewItemIndentGuidesHideTip: "Hide the thin vertical indent guide lines",
    viewItemIndentGuidesShowTip: "Show thin vertical indent guide lines at each indent level",
    viewItemStickyScroll: "Sticky Scroll",
    viewItemStickyScrollOffTip: "Stop pinning the innermost def/class header at the top of the code pane while scrolling",
    viewItemStickyScrollOnTip: "Pin the innermost def/class header at the top of the code pane while scrolling (the sticky-scroll behavior)",
    viewItemTypewriterScrolling: "Typewriter Scrolling",
    viewItemTypewriterScrollingOffTip: "Stop centering the caret vertically while typing",
    viewItemTypewriterScrollingOnTip: "Typewriter scrolling — keep the caret vertically centered while typing",
    viewItemCodeFolding: "Code Folding",
    viewItemCodeFoldingOffTip: "Disable code folding (def / class blocks can no longer be collapsed)",
    viewItemCodeFoldingOnTip: "Enable code folding — collapse def / class blocks with the fold chevrons",
    viewItemWhitespace: "Whitespace Characters",
    viewItemWhitespaceHideTip: "Hide whitespace markers (trailing spaces, tabs)",
    viewItemWhitespaceShowTip: "Render whitespace markers — trailing spaces and tabs become visible",
    viewItemHighlightLine: "Highlight Current Line",
    viewItemHighlightLineOffTip: "Stop highlighting the caret's line",
    viewItemHighlightLineOnTip: "Highlight the caret's line with a subtle background band",
    viewItemSpellCheck: "Spell Check",
    viewItemSpellCheckOffTip: "Disable spell check for markdown/text buffers",
    viewItemSpellCheckOnTip: "Show misspelled words in markdown/text buffers as info diagnostics with an Add-to-dictionary action",
    viewSectionZoom: "Zoom",
    viewItemIncreaseFont: "Increase Code Font Size",
    viewItemIncreaseFontTip: "Increase the code viewer font size (⌘=)",
    viewItemDecreaseFont: "Decrease Code Font Size",
    viewItemDecreaseFontTip: "Decrease the code viewer font size (⌘-)",
    viewItemResetFont: "Reset Code Font Size",
    viewItemResetFontTip: "Reset the code font size to the default (⌘0)",
    viewItemRefreshProject: "Refresh Project",
    viewItemRefreshProjectTip: "Refresh the project from disk (⌘⇧R)",
    // Window menu (menu-bar.tsx Window ▸)
    windowItemTriggerTip: "Window menu — layout presets, panel visibility, reset",
    windowSectionPresets: "Layout Presets",
    windowItemWorkspaceSessions: "Workspace Sessions…",
    windowItemWorkspaceSessionsTip: "Save and restore named workspace sessions — open tabs, split panes, bottom panel and terminals, restorable per activity (e.g. Debugging, Paper writing)",
    windowItemNextPreset: "Next Preset",
    windowItemNextPresetTip: "Step through the presets (same as the navbar layout button)",
    windowSectionPanels: "Panels",
    windowItemSplitPane: "Editor Split Pane",
    windowItemSplitPaneTip: "Toggle the editor split pane (side-by-side / stacked)",
    windowItemAiChatTip: "Toggle the AI chat sidebar",
    windowItemZen: "Zen / Distraction-Free",
    windowItemZenTip: "Distraction-free mode — just the editor (⇧F11)",
    windowItemResetLayout: "Reset Layout",
    windowItemResetLayoutTip: "Back to the default layout: sidebar + editor + bottom output panel",
    windowItemStepToNextPreset: "Step To Next Preset",
    windowItemActiveBadge: "active",
    // Terminal menu (menu-bar.tsx Terminal ▸)
    terminalItemTriggerTip: "Terminal menu — sessions, clear / kill, send selection",
    terminalSectionSessions: "Sessions",
    terminalItemNewShell: "New Shell Session",
    terminalItemNewShellTip: "Start a new shell session in the project root",
    terminalItemNewPython: "New Python REPL Session",
    terminalItemNewPythonTip: "Start a new Python REPL session",
    terminalSectionManage: "Manage",
    terminalItemClearActive: "Clear Active Session",
    terminalItemClearActiveTip: "Clear the active session's scrollback",
    terminalItemKillActive: "Kill Active Session",
    terminalItemKillActiveTip: "Kill the active session",
    terminalItemKillAll: "Kill All Sessions",
    terminalItemKillAllTip: "Kill every terminal session",
    terminalItemSendSelection: "Send Selection To Terminal",
    terminalItemSendSelectionTip: "Send the editor's current selection (or line) to the active terminal",
    terminalItemFocus: "Focus Terminal",
    terminalItemFocusTip: "Focus the terminal input (⌘`)",
    terminalItemNoSessionTip: "Needs a terminal session — start one with New Shell / New Python Session first",
    // Bookmarks menu (menu-bar.tsx Bookmarks ▸)
    bookmarksItemTriggerTip: "Bookmarks — jump to favorites and editor line bookmarks",
    bookmarksSectionJumpTo: "Jump To",
    bookmarksItemEmpty: "No bookmarks yet — star files in the explorer or add line bookmarks from the editor.",
    bookmarksItemBookmarkLine: "Bookmark This Line",
    bookmarksItemBookmarkLineTip: "Toggle a bookmark on the editor's current line",
    bookmarksItemBookmarkLineDisabledTip: "Line bookmarks target Python (.py) files — {kind}",
    bookmarksItemAll: "All Bookmarks…",
    bookmarksItemAllTip: "Open the full bookmarks management dialog",
    // Run & Go menu (menu-bar.tsx Run ▸)
    runItemTriggerTip: "Run & Go menu — execute scripts, stop, debug, and navigate the project",
    runSectionExecution: "Execution",
    runItemRunScript: "Run Script",
    runItemRunScriptTip: "Runs the current file (⌘↵) — Python (.py) or a registry language's own file (.js / .mjs / .jsx JavaScript, .ts / .tsx TypeScript, .m MATLAB, .r R, .sh shell, .java, .c, .cpp, .rb Ruby, .php, .go, .lua, .pl, .rs, .jl, .kt, .swift, .ps1, .bat…). Output streams live via Server-Sent Events.",
    runItemRunScriptDisabledTip: "Runs need a runnable file (.py, or an installed runtime's own extension — see the tooltip when enabled) — {kind}",
    runItemStopScript: "Stop Running Script",
    runItemStopScriptTip: "Stop the running script (⌘.) — SIGTERM, then SIGKILL after 1.5s",
    runItemRunAll: "Run All In Folder",
    runItemRunAllTip: "Run every runnable file in the current folder sequentially — Python runs its full pipeline; js/ts/m/r/shell/java/c/cpp/ruby/php/go run through their own runtimes",
    runItemRunWithCoverage: "Run With Coverage",
    runItemRunWithCoverageTip: "Run the current script with line-coverage tracing enabled — Python (.py) files only",
    runItemRunWithCoverageDisabledTip: "Coverage runs need a Python (.py) file — {kind}",
    runItemRunInConsole: "Run In Console…",
    runItemRunInConsoleTip: "Run the current script in the persistent Python console — state (imports, variables, figures) survives every run. Python (.py) files only",
    runItemRunInConsoleDisabledTip: "The console runs Python (.py) files — {kind}",
    runItemDebugPdb: "Debug With Pdb…",
    runItemDebugPdbTip: "Switch to the Diagnostics tab and start pdb debugging — Python (.py) files only",
    runItemDebugPdbDisabledTip: "Debugging needs a Python (.py) file — {kind}",
    runItemTutorView: "Run With Tutor View…",
    runItemTutorViewTip: "Record the run once, then step through it with the stack, the heap and a plain-language narration (recommended for Getting Started files) — Python (.py) runs only",
    runItemTimeTravel: "Record & Replay…",
    runItemTimeTravelTip: "Record an execution once, then scrub a timeline — step backward, inspect any variable at any point, watch what changed — Python (.py) runs only",
    runItemMultiPython: "Run On Multiple Pythons…",
    runItemMultiPythonTip: "Run the current script on several registered interpreters at once and compare outputs, exit codes and compatibility — Python (.py) files only",
    runItemLineProfile: "Line & Memory Profile…",
    runItemLineProfileTip: "Run the current script with per-line timing (gutter heat) and optional tracemalloc memory deltas — Python (.py) runs only",
    runItemRunQueue: "Run Queue…",
    runItemRunQueueTip: "Live view of every run executing on the server — foreground and background, with per-run Stop",
    runItemScheduledRuns: "Scheduled Runs…",
    runItemScheduledRunsTip: "Re-run the current Python (.py) script on a fixed interval while a Praxam tab is open",
    runItemScheduledRunsDisabledTip: "Schedules run Python (.py) files",
    runItemNotifyLabel: "Notify On Finish:",
    runItemNotifyOff: "Off",
    runItemNotifyHidden: "When Tab Hidden",
    runItemNotifyAlways: "Always",
    runItemNotifyTipOff: "Browser notification when a run finishes — currently: off. Click to cycle (Settings → Python has the full options).",
    runItemNotifyTipHidden: "Browser notification when a run finishes — currently: only when the IDE tab is not visible. Click to cycle (Settings → Python has the full options).",
    runItemNotifyTipAlways: "Browser notification when a run finishes — currently: always. Click to cycle (Settings → Python has the full options).",
    runSectionNavigation: "Navigation",
    runItemGoToFile: "Go To File…",
    runItemGoToFileTip: "Go to file — fuzzy-find any script by name (⌘K)",
    runItemGoToFileProject: "Go To File (Project)…",
    runItemGoToFileProjectTip: "Go to file — the project-wide file picker (⌘T)",
    runItemGoToLine: "Go To Line…",
    runItemGoToLineTip: "Jump to a line number in the current file (⌘G) — works in the code editor (.py and the runnable code kinds)",
    runItemGoToLineDisabledTip: "Line jumps work in the code editor — Python (.py) and the runnable code kinds",
    runItemGoToSymbol: "Go To Symbol…",
    runItemGoToSymbolTip: "Jump to any function / class definition in the current file (⌘R) — the Python (.py) symbol index",
    runItemGoToSymbolDisabledTip: "Symbols come from Python (.py) files",
    runItemGoToSymbolProject: "Go To Symbol In Project…",
    runItemToggleHeaderSource: "Toggle Header / Source (C/C++)",
    runItemToggleHeaderSourceTip: "Jump between the .h/.hh/.hpp header and the .c/.cc/.cpp/.cxx source of the same stem (Ctrl/Cmd+Alt+O)",
    runItemGoToSymbolProjectTip: "Search symbols across the WHOLE project (functions, classes, methods)",
    runItemBack: "Back",
    runItemBackTip: "Go back to the previously viewed file",
    runItemForward: "Forward",
    runItemForwardTip: "Redo a Back — return to the file you left",
    runItemRecentFiles: "Recent Files…",
    runItemRecentFilesTip: "Reopen a recently viewed file",
    runItemLocalHistory: "Local File History…",
    runItemLocalHistoryTip: "Open the local file history panel — every save creates a snapshot you can roll back to",
    // AI menu (menu-bar.tsx AI ▸)
    aiItemTriggerTip: "AI menu — chat, explain, improve, generate tests",
    aiSectionChat: "Chat",
    aiItemOpenChat: "Open AI Chat…",
    aiItemOpenChatTip: "Open the AI chat assistant sidebar (⌘⇧L) — streams responses from the chat provider configured in Settings → AI",
    aiSectionCodeActions: "Code Actions",
    aiItemExplain: "Explain Current File With AI",
    aiItemExplainTip: "Ask the integrated AI to explain what the current script does, step by step",
    aiItemImprove: "Improve Current File With AI",
    aiItemImproveTip: "Ask the integrated AI to suggest readability, performance, and correctness improvements for the current script",
    aiItemExternalHint: "or pick an external AI endpoint from the submenu",
    aiItemPraxamBuiltIn: "Praxam AI (Built-In)",
    aiItemSidebarHint: "sidebar",
    aiSectionExternal: "External AI Endpoints",
    aiItemCopiesHint: "copies",
    aiItemCopyQuestion: "Copy Question Only",
    aiItemCopyQuestionTip: "Copy the question to the clipboard without opening anything",
    aiSectionDeveloperTools: "Developer Tools",
    aiItemGenerateTests: "Generate AI Tests…",
    aiItemGeneratingTests: "Generating Tests…",
    aiItemGenerateTestsTip: "Generate pytest tests for the current file with AI",
    aiItemGeneratingTestsTip: "Generating tests… (disabled until completion)",
    aiItemAgentMode: "Agent Mode…",
    aiItemAgentModeTip: "Plan and apply multi-file AI edits with per-file approvals",
    aiItemAiSettings: "AI Settings…",
    aiItemAiSettingsTip: "Open the Settings dialog directly on the AI tab",
    // Data menu (menu-bar.tsx Data ▸)
    dataItemTriggerTip: "Data menu — profile, chart preview, transform pipeline, SQL workbench, converters",
    dataSectionProfile: "Profile",
    dataItemProfileFile: "Profile This File",
    dataItemProfileFileTip: "Turn on the column-stats band for the open table — type, min/max/mean, unique and missing counts per column; the missing badge filters the rows",
    dataItemProfileFileDisabledTip: "Enabled when a CSV, TSV or spreadsheet table is active — the stats band lives on the table viewer",
    dataItemStatsBandHint: "stats band",
    dataItemDataProfiler: "Data Profiler…",
    dataItemDataProfilerTip: "The data profiler — the full column-profile card deck for any table: types, nulls, five-number summaries, distributions and outliers (drop a CSV, paste, or profile the open table)",
    dataItemDeckHint: "deck",
    dataSectionExploreTransform: "Explore & Transform",
    dataItemChartPreview: "Chart Preview…",
    dataItemChartPreviewTip: "Pick X/Y columns of the current CSV and get an instant chart + a matplotlib snippet",
    dataItemChartPreviewDisabledTip: "Enabled when a CSV or TSV file is active — charting reads a text table's columns",
    dataItemTransformPipeline: "Transform Pipeline…",
    dataItemTransformPipelineTip: "Chain filter / sort / select / rename / group-by / pivot / join steps over the current CSV with a live preview",
    dataItemTransformPipelineDisabledTip: "Enabled when a CSV or TSV file is active — the pipeline transforms a text table",
    dataItemSqlWorkbench: "SQL Workbench…",
    dataItemSqlWorkbenchTip: "Open the SQLite SQL workbench — pick a .db file, browse the schema, run read-only queries",
    // Tools menu (menu-bar.tsx Tools ▸)
    toolsItemTriggerTip: "Tools menu — snippets, run history, accessibility, theme",
    toolsSectionCode: "Code",
    toolsItemCodeQuality: "Code Quality",
    toolsItemCodeQualityTip: "Formatting, linting and the project test run",
    toolsItemFormatCurrent: "Format Current File",
    toolsItemLintCurrent: "Lint Current File",
    toolsItemLintCurrentTip: "Lint the current file with ruff and show the issues in the Diagnostics tab",
    toolsItemLintCurrentDisabledTip: "Linting targets Python (.py) files — ruff runs on Python source only",
    toolsItemRunAllTests: "Run All Tests…",
    toolsItemRunAllTestsTip: "Run pytest over every test in the project and show a structured report",
    toolsItemExport: "Export",
    toolsItemExportTip: "Export the current script / its output",
    toolsItemExportMd: "Markdown Report…",
    toolsItemExportMdTip: "Export the current script + its latest output as Markdown",
    toolsItemExportIpynb: "Jupyter Notebook…",
    toolsItemExportIpynbTip: "Export the current script as a Jupyter notebook",
    toolsItemExportHtml: "Standalone HTML…",
    toolsItemExportHtmlTip: "Export the current script + its output as a standalone HTML page",
    toolsItemExportTxt: "Plain Text…",
    toolsItemExportTxtTip: "Export the current script + its output as a plain-text file",
    toolsItemExportJson: "JSON Bundle…",
    toolsItemExportJsonTip: "Export the script, its output and metadata as a JSON bundle",
    toolsItemExportPdf: "PDF (Print)…",
    toolsItemExportPdfTip: "Open a print-ready sheet (source + output) and bring up the browser's Save-as-PDF dialog",
    toolsItemExportSessionReport: "Session Report (HTML)…",
    toolsItemExportSessionReportTip: "One styled HTML page with the code, its output, captured figures and your notes — the homework-submission format",
    toolsItemExportLatex: "LaTeX Report (.tex)…",
    toolsItemExportLatexTip: "A pdflatex/Overleaf-ready .tex with the source and output as listings (round-trips into Praxam itself)",
    toolsItemExportRst: "reStructuredText (.rst)…",
    toolsItemExportRstTip: "reStructuredText (.rst) — Sphinx / docs-tooling ready",
    toolsItemCopyAsMarkdown: "Copy As Markdown",
    toolsItemCopyAsMarkdownTip: "The whole report (source + output + notes) as Markdown ON THE CLIPBOARD — paste into a PR, issue or chat",
    toolsItemExportGithubRepo: "GitHub-Ready Repo (.zip)…",
    toolsItemExportGithubRepoTip: "The current folder as a repository-ready .zip — README.md, .gitignore and requirements.txt scaffolded in (existing files are never overwritten)",
    toolsItemCompressFile: "Compress File To ZIP…",
    toolsItemCompressFileTip: "Compress the current file into a .zip stored in the same folder or any location you pick",
    toolsItemCompressFolder: "Compress Folder To ZIP…",
    toolsItemCompressFolderTip: "Compress the current folder into a .zip stored next to it or in any location you pick",
    toolsSectionAnalysisLibrary: "Analysis & Library",
    toolsItemCodeAnalysis: "Code Analysis",
    toolsItemCodeAnalysisTip: "The dependency graph, the regex lab, the notebook refinery and file comparison",
    toolsItemRunDiff: "Run Diff Timeline…",
    toolsItemRunDiffTip: "The last N runs of the open file side by side — stdout diffs, figures and timing, regressions visible the moment they appear",
    toolsItemSmartPaste: "Smart Paste…",
    toolsItemSmartPasteTip: "Convert the clipboard into what the script wants — CSV to a DataFrame literal, JSON to a dict, a URL to a citation comment (also offered automatically on paste)",
    toolsItemRegexLab: "Regex Lab…",
    toolsItemRegexLabTip: "The Regex Lab — live-highlight match groups against the current buffer or selection and copy the equivalent Python re snippet",
    toolsItemDependencyGraph: "Dependency Graph…",
    toolsItemDependencyGraphTip: "The dependency graph — an interactive, node-based map of this project's file imports and module dependencies",
    toolsItemNotebookRefinery: "Notebook ⇄ Script Refinery…",
    toolsItemNotebookRefineryTip: "The Notebook ⇄ Script refinery — convert notebooks into sectioned scripts (markdown cells as docstrings) and scripts back into notebooks",
    toolsItemCompareFiles: "Compare Two Files…",
    toolsItemCompareFilesTip: "Compare any two files side by side (line diff with +/- markers)",
    toolsItemCancelCompare: "Cancel Compare",
    toolsItemCancelCompareTip: "Close every open comparison dialog (files / clipboard / folders)",
    toolsItemSnippetsLibrary: "Snippets & Library",
    toolsItemSnippetsLibraryTip: "The snippet palette, the snippet manager and the project dictionary",
    toolsItemSnippets: "Snippets…",
    toolsItemSnippetsTip: "Open the snippets palette (Ctrl+/) — insert reusable code snippets",
    toolsItemSnippetManager: "Snippet Manager…",
    toolsItemSnippetManagerTip: "Manage the snippet library — rename, edit, delete, import / export packs, the community marketplace, encrypted sync and the snippet-to-extension promoter",
    toolsItemProjectDictionary: "Project Dictionary…",
    toolsItemProjectDictionaryTip: "Manage the project dictionary (.praxam/spell-ignore.json) — add, remove or clear the words spell-check skips",
    toolsSectionWorkbenches: "Workbenches",
    toolsItemWorkbenchesTip: "The SQL workbench, the API client, the hex editor and the Python workbenches",
    toolsItemDuckdb: "DuckDB Workbench…",
    toolsItemDuckdbTip: "SQL workbench over analytical files — query .parquet / .csv / .feather with full SQL (window functions, joins) and export the result grid. With one of those files active it targets it; otherwise it opens a picker listing every analytical file of the project",
    toolsItemApiClient: "API Client (.http)…",
    toolsItemApiClientTip: "A full REST client — opens an untitled in-memory .http draft (never writes to disk); Save As (Ctrl/Cmd+S) picks the destination. Fully active whenever a .http/.rest file is open",
    toolsItemHexEditor: "Hex Editor…",
    toolsItemHexEditorTip: "Binary inspector — hex + ASCII columns, offset navigation, search, guarded in-place byte editing",
    toolsItemAstExplorer: "AST Explorer…",
    toolsItemAstExplorerTip: "Side panel with the file's abstract syntax tree — collapsible nodes with line spans; click a node to highlight its exact source range (Python files)",
    toolsItemBytecodeInspector: "Bytecode Inspector…",
    toolsItemBytecodeInspectorTip: "See what CPython actually executes — dis output aligned with the source, plus a diff mode after edits (Python files)",
    toolsItemDocstringStudio: "Docstring Studio…",
    toolsItemDocstringStudioTip: "Generate or repair docstrings (Google / NumPy / Sphinx) with AI enrichment — plus a project-wide docstring coverage report (Python files)",
    toolsItemCodeSmells: "Code Smell Detector…",
    toolsItemCodeSmellsTip: "Heuristic scan of the active file — god files, long functions, deep nesting, long parameter lists and magic numbers; click a row to jump to its line",
    toolsItemTaskRunner: "Task Runner Panel…",
    toolsItemTaskRunnerTip: "Auto-detected npm scripts, Makefile / justfile targets and pyproject tasks — one-click run, pinned favorites, per-task output channels",
    toolsItemSchemaDesigner: "Schema Designer…",
    toolsItemSchemaDesignerTip: "Drag-and-drop ER canvas — table cards with typed columns, PK/FK/UNIQUE badges, drag a column onto another to draw a foreign key, SQLite / DuckDB dialects with DDL import and export",
    toolsItemAnonymizeData: "Anonymize Data…",
    toolsItemAnonymizeDataTip: "Paste or upload a CSV / SQL dump — detected PII columns get per-column masking strategies (redact / hash / shuffle / faker) with a live preview and an anonymized export",
    toolsItemVectorStore: "Vector Store…",
    toolsItemVectorStoreTip: "Semantic snippet search beyond name recall — index the project's functions, classes and text chunks into a local vector store (offline, or the configured provider's embeddings endpoint), then search by meaning with similarity scores and jump to the hits",
    toolsSectionUtilities: "Utilities",
    toolsItemEnvironment: "Environment",
    toolsItemEnvironmentTip: "The dependency manager, run history, developer toolbox and the jump list",
    toolsItemProjectHealth: "Project Health…",
    toolsItemProjectHealthTip: "One glance at the project's condition — test coverage, TODO density and dependency staleness, scored locally on demand",
    toolsItemDependencyManager: "Dependency Manager…",
    toolsItemDependencyManagerTip: "Installed packages of the selected environment — check outdated, update or remove any package, install new ones, pin requirements.txt",
    toolsItemRunHistory: "Run History…",
    toolsItemRunHistoryTip: "Open the run history drawer (⌘⇧H) — see past runs and re-open them",
    toolsItemDevToolbox: "Developer Toolbox…",
    toolsItemDevToolboxTip: "Offline developer toolbox — converters, encoders, hashes, UUID, time, color, cron, regex, diff, escape, faker",
    toolsItemJumpTo: "Jump To…",
    toolsItemJumpToTip: "Jump — pinned tabs, favorites, recent files, folders and last runs in one overlay (⌘⇧J)",
    toolsItemAppearanceAccess: "Appearance & Access",
    toolsItemAppearanceAccessTip: "Accessibility options and the interface theme picker",
    toolsItemAccessibility: "Accessibility",
    toolsItemAccessibilityTip: "Accessibility options — high contrast, font size, screen reader, motion, etc.",
    toolsItemHighContrast: "High-Contrast Mode",
    toolsItemHighContrastTip: "Toggle the high-contrast color theme",
    toolsItemLargeText: "Large Text Mode (125%)",
    toolsItemLargeTextTip: "Toggle 125% UI text size for readability",
    toolsItemIncreaseFontTip: "Bump the code viewer font size up by 1px",
    toolsItemDecreaseFontTip: "Bump the code viewer font size down by 1px",
    toolsItemDyslexiaFriendly: "Dyslexia-Friendly Mode",
    toolsItemDyslexiaFriendlyTip: "Use a wider letter-spacing + line-height + Atkinson Hyperlegible font stack",
    toolsItemColorBlind: "Color-Blind Safe Palette",
    toolsItemColorBlindTip: "Cycle the color-blind-safe palette: off, red-green safe (blue/orange), then blue-yellow safe (dark green/magenta)",
    toolsItemScreenReader: "Screen Reader Mode",
    toolsItemScreenReaderTip: "Add extra ARIA labels + keyboard hints for screen-reader users",
    toolsItemReduceMotion: "Reduce Motion",
    toolsItemReduceMotionTip: "Disable animations and transitions",
    toolsItemEnhancedFocus: "Enhanced Focus Rings",
    toolsItemEnhancedFocusTip: "Thicker focus rings for keyboard navigation",
    toolsItemWrapTab: "Wrap Tab Navigation",
    toolsItemWrapTabTip: "Tab wraps from the last focusable element back to the first",
    toolsItemAlwaysShowShortcuts: "Always Show Shortcut Hints",
    toolsItemAlwaysShowShortcutsTip: "Show keyboard shortcut hints next to every menu item / button that has one",
    toolsItemStickyCursor: "Sticky Cursor Indicator",
    toolsItemStickyCursorTip: "Keep a visible caret indicator on the active line even when not focused",
    toolsItemShowWhitespace: "Show Whitespace Characters",
    toolsItemShowWhitespaceTip: "Surface trailing whitespace and tab/space differences in the code viewer",
    toolsItemHighlightLineTip: "Draw a subtle background on the line under the mouse / caret",
    toolsItemOpenFullSettings: "Open Full Settings…",
    toolsItemOpenFullSettingsTip: "Open the full Settings dialog (⌘,)",
    toolsItemInterfaceTheme: "Interface Theme",
    toolsItemInterfaceThemeTip: "Pick the interface theme — Light, Dark, One Dark, Monokai, Dracula, Nord, Gruvbox, Solarized, Tokyo Night, Rosé Pine, Catppuccin, GitHub, Ayu, Kanagawa, Sepia, High Contrast…",
    // Git menu (menu-bar.tsx Git ▸)
    gitItemTriggerTip: "Git menu — commit, history, branches, diffs",
    gitItemNoRepoNotice: "No git repository detected — the actions below need one. Open a project inside a repository (or run git init in the scripts folder); they enable the moment a repository is found.",
    gitSectionRepository: "Repository",
    gitItemCommit: "Commit…",
    gitItemCommitTip: "Stage and commit modified files — opens the Commit dialog with a message + file checklist",
    gitItemCommitDisabledTip: "Needs a git repository — opens once the project sits inside one (run git init or open a repository project)",
    gitItemCommitHistory: "Commit History…",
    gitItemCommitHistoryTip: "Browse the commit history — every commit's message, changed files and full diff",
    gitItemCommitHistoryDisabledTip: "Needs a git repository — the history browser opens once one is detected",
    gitItemGraphView: "Graph View…",
    gitItemGraphViewTip: "The repository as a visual DAG — branch lanes, merge forks, refs badges and the stash stack; click a commit for its message, files and patch",
    gitItemGraphViewDisabledTip: "Needs a git repository — the graph renders the repository's history",
    gitItemBranches: "Branches…",
    gitItemBranchesTip: "List / create / checkout / delete branches",
    gitItemBranchesDisabledTip: "Needs a git repository — branches exist only inside one",
    gitItemStashes: "Stashes…",
    gitItemStashesTip: "Stash stack — push, pop, apply or drop stashes with a diff preview",
    gitItemStashesDisabledTip: "Needs a git repository — stashes live in the repository",
    gitItemViewChanges: "View Changes…",
    gitItemViewChangesTip: "Open the Git Diff tab — side-by-side diff of every modified file",
    gitItemViewChangesDisabledTip: "Needs a git repository — the diff tab lists the repository's modified files",
    gitItemAiReview: "Review Changes With AI…",
    gitItemAiReviewTip: "Scan the working diff hunk-by-hunk and leave inline AI comments (bug risk, style, missing test) with one-click apply-fix",
    gitItemAiReviewNoRepoTip: "Needs a git repository — the review scans the repository's working diff",
    gitItemAiReviewNoChangesTip: "Enabled when there are modified files to review — edit a file first",
    gitItemMergeEditor: "Resolve In Merge Editor…",
    gitItemMergeEditorTip: "Resolve this file's conflict markers in the three-way merge editor (Ours / Base / Theirs columns, per-chunk accept)",
    gitItemMergeEditorDisabledTip: "Needs a git repository — conflict markers come from a merge inside one",
    gitSectionCompare: "Compare",
    gitItemNoRepoStatus: "No repository — version control actions are disabled",
    gitItemCleanStatus: "Working tree clean",
    gitItemModifiedSuffix: "modified",
    gitItemDirtyStatusOne: "1 file with uncommitted changes",
    gitItemDirtyStatusMany: "{n} files with uncommitted changes",
    // Focus menu (menu-bar.tsx Focus ▸)
    focusItemTriggerTip: "Focus menu — concentration timers, ambient sounds, breaks and study statistics",
    focusSectionArm: "Arm A Session (Starts On Your Click)",
    focusItemPomodoro: "Pomodoro 25/5",
    focusItemPomodoroTip: "The classic Pomodoro technique — 25 min focus, 5 min short breaks. ARMS the session: the clock waits for your Start click.",
    focusItemRule5217: "52 / 17 Rule",
    focusItemRule5217Tip: "The 52/17 rule (DeskTime productivity study) — 52 min focus, 17 min breaks. ARMS the session — press Start in the widget to count.",
    focusItemDeepWork: "Deep Work 90",
    focusItemDeepWorkTip: "One 90-minute ultradian deep-work cycle followed by a 20-minute recovery break. ARMS the session — press Start to count.",
    focusItemCustomSession: "Custom Session",
    focusItemCustomSessionTip: "Arm a session with your custom durations (Settings → Focus, or Focus settings… below) — the countdown waits for Start.",
    focusItemCustomSessionTitleTip: "Arm a session with your custom durations (set them in Focus settings… below) — the countdown waits for Start",
    focusSectionControl: "Session Control",
    focusSectionAmbient: "Ambient Sounds (No Timer Needed)",
    focusItemAmbientOn: "Ambient Sounds On",
    focusItemAmbientOff: "Ambient Sounds Off",
    focusItemAmbientToggleTip: "Turn the ambient mix on/off — plays with or without a timer",
    focusItemAmbientToggleTipCard: "Turn the whole ambient mix on or off — fully independent of the focus timer. With nothing in the mix yet, a gentle rain starts by default.",
    focusItemAmbientMixer: "Ambient Mixer…",
    focusItemAmbientMixerTip: "Open the Ambient Mixer — mix any combination of the {count} sounds with per-track volume sliders (no timer needed)",
    focusItemAmbientMixerTipCard: "Open the Ambient Mixer — all {count} sounds on one draggable panel: toggle any combination, drag per-track volume sliders, set the master volume, or pick a one-click blend (Rainy café, Deep forest, …). No timer needed, and nothing else is blocked while it is open.",
    focusSectionStats: "Timer & Statistics",
    focusItemShowFloatingTimer: "Show Floating Timer",
    focusItemShowFloatingTimerTip: "Show the floating draggable timer (it stays on top of the IDE while you work)",
    focusItemShowFloatingTimerTipCard: "Show the floating draggable timer — it stays on top of the IDE while you work.",
    focusItemHideFloatingTimer: "Hide Floating Timer",
    focusItemHideFloatingTimerTip: "Hide the floating timer (sessions keep running)",
    focusItemHideFloatingTimerTipCard: "Hide the floating timer — sessions keep running in the background.",
    focusItemFocusSettings: "Focus Settings…",
    focusItemFocusSettingsTip: "Focus / break durations, auto-start, chime and the working-on label (the ambient mixer has its own modal above)",
    focusItemFocusSettingsTipCard: "Open the floating Focus widget on its settings page — focus/break durations, auto-chain, chime, zen mode and the daily goal.",
    focusItemStudyStatistics: "Study Statistics…",
    focusItemStudyStatisticsTip: "Today's focus blocks and minutes, day streak and all-time totals",
    focusItemStudyStatisticsTipCard: "Today's focus blocks and minutes, day streak and all-time totals.",
    focusItemStartCountdown: "Start Countdown",
    focusItemStartPauseResume: "Start · Pause · Resume",
    focusItemSkipPhase: "Skip Phase",
    focusItemStopSession: "Stop Session",
    focusItemLiveBadge: "live",
    focusItemHeldBadge: "held",
    focusItemInMixSuffix: "in mix",
    focusItemOnSuffix: "on",
    // Examples menu (menu-bar.tsx Examples ▸)
    examplesItemTriggerTip: "Examples menu — create ready-to-run example files (Python, Markdown, text, …)",
    examplesSectionBrowse: "Browse By Language",
    examplesItemFooter: "Created in the selected folder · names follow your naming style",
    examplesItemCreatedSuffix: "created in the selected folder, styled per Settings → Editor → Naming style.",
    // Help menu (menu-bar.tsx Help ▸)
    helpItemTriggerTip: "Help menu — shortcuts, trainer, tutorial, install, about, GitHub",
    helpSectionGettingStarted: "Getting Started",
    helpItemShortcuts: "Keyboard Shortcuts…",
    helpItemShortcutsTip: "Open the keyboard shortcuts reference dialog",
    helpItemShortcutTrainer: "Shortcut Trainer…",
    helpItemShortcutTrainerTip: "Browse + practice the keyboard shortcuts (press the combo, get instant feedback)",
    helpItemTutorial: "Show Tutorial…",
    helpItemTutorialTip: "Re-show the first-launch tutorial walkthrough (5 steps)",
    helpItemInstallApp: "Install As App…",
    helpItemInstallAppTip: "Install Praxam as a standalone app (own window, own taskbar entry, offline-capable). Needs a Chromium-family browser — for a desktop window on any browser use: bun run desktop",
    helpItemCheckUpdates: "Check for Updates…",
    helpItemEnvDoctor: "Environment Doctor…",
    helpItemEnvDoctorTip: "A local health check of python3, git, node, docker, bun, curl and make — detects, reports, and suggests per-OS fix commands; never installs anything itself",
    helpItemWorkspaceStats: "Workspace Stats…",
    helpItemWorkspaceStatsTip: "The local-only dashboard of your coding activity (languages, lines, runs, AI interactions) — stored on this device, never uploaded",
    helpItemCheckUpdatesTip: "Check the GitHub releases for a newer version of Praxam (cadence configurable in Settings → Advanced)",
    helpSectionAbout: "About",
    helpItemAboutAuthor: "About The Author…",
    helpItemAboutAuthorTip: "About the author of Praxam — Hossam Magdy Balaha",
    helpItemViewOnGithub: "View On GitHub",
    helpItemViewOnGithubTip: "Open the project's GitHub repository in an external browser tab (noopener + noreferrer — nothing is embedded in the app)",
    helpItemReadTheDocs: "Read The Docs",
    helpItemReadTheDocsTip: "Open the full documentation site in an external browser tab (noopener + noreferrer — nothing is embedded in the app)",
    helpItemSupportProject: "Support The Project ☕",
    helpItemSupportProjectTip: "Open the optional coffee page in an external browser tab — never required, always appreciated",
    helpItemSupportQr: "Support QR (Scan On Phone)",
    helpItemSupportQrTip: "Open the coffee QR dialog — scan it with a phone camera to reach the support page; the dialog is local, nothing is embedded",
    // Workspace trust dialog (workspace-trust-dialog.tsx)
    trustTitle: "Do you trust the files in this workspace?",
    trustBody: "{root} can run code, install packages and start shells on this machine.",
    trustCurrentProject: "The current project",
    trustRestrictedMode: "Restricted mode (default)",
    trustRestrictedBody: "Running, debugging, the Python console kernel and pip installs stay blocked. Editing, browsing and Git remain fully available.",
    trustFullExecution: "Trust — full execution",
    trustFullBody: "Unlocks every execution surface for this workspace only. You can review or reset the decision later (Settings ▸ Workspace trust).",
    trustKeepRestricted: "Keep restricted",
    trustWorkspace: "Trust workspace",
    trustRestoredNotice: "Workspace trust restored from this project's identity.",
    trustRecentDecisions: "Recent decisions",
    trustLogTrusted: "trusted",
    trustLogRestricted: "restricted",
    trustLogDismissed: "dismissed",
    trustDialogAria: "Workspace trust",
};

/** Arabic chrome (الفصحى — Modern Standard Arabic). */
const AR: ChromeStrings = {
    menuFile: "ملف",
    menuEdit: "تحرير",
    menuView: "عرض",
    menuWindow: "نافذة",
    menuTerminal: "طرفية",
    menuBookmarks: "علامات",
    menuRun: "تشغيل",
    menuAi: "الذكاء",
    menuData: "بيانات",
    menuTools: "أدوات",
    menuExtensions: "الإضافات",
    menuGit: "جِت",
    menuCollaborate: "تعاون",
    menuFocus: "تركيز",
    menuExamples: "أمثلة",
    menuHelp: "مساعدة",
    menuBarScrollTip: "كل القوائم — مرِّر الصف يمينًا/يسارًا (بالعجلة أو بالسحب) على الشاشات الضيقة",
    tabOutput: "الخرج",
    tabDiag: "تشخيص",
    tabNotes: "ملاحظات",
    tabTodos: "مهام",
    tabTests: "اختبارات",
    tabTerminal: "طرفية",
    tabPlots: "رسوم",
    runButton: "تشغيل",
    stopButton: "إيقاف",
    stoppingButton: "جارٍ الإيقاف…",
    saveButton: "حفظ",
    explore: "المستكشف",
    aiChatTitle: "المساعد الذكي",
    aiChatPlaceholder: "اسأل عن الكود… (Enter للإرسال، Shift+Enter لسطر جديد)",
    aiChatSend: "إرسال",
    aiChatStop: "إيقاف",
    aiChatClear: "مسح المحادثة",
    aiChatSearch: "البحث في الرسائل",
    aiChatSearchCount: "{n} رسالة · {m} مطابقة",
    aiChatSearchNoResults: "لا رسائل تطابق «{q}» — جرّب استعلامًا أقصر.",
    aiChatExport: "تصدير المحادثة كملف Markdown",
    aiChatExportDone: "تم تصدير المحادثة",
    aiChatTuning: "إعدادات التوليد (الحرارية، top_p، الحد الأقصى للرموز)",
    aiChatTuningLabel: "التوليد",
    aiChatTuningDefaults: "افتراضيات المزوّد",
    aiChatTuningTemp: "الحرارية (temperature)",
    aiChatTuningTopP: "نطاق الاحتمالات (top_p)",
    aiChatTuningMaxTokens: "الحد الأقصى للرموز",
    aiChatTuningHint: "تُرسل القيم المخصّصة مع كل طلب إلى النموذج.",
    aiChatTuningReset: "إعادة الضبط",
    askAiLabel: "اسأل الذكاء",
    askAiIntegrated: "ذكاء براكسام (مدمج)",
    askAiExternalLabel: "نقاط نهاية ذكاء خارجية",
    askAiCopyOnly: "نسخ السؤال فقط",
    askAiOpensSidebar: "يفتح في الشريط الجانبي",
    askAiCopiesQuestion: "ينسخ السؤال",
    settingsTabEditor: "المحرر",
    settingsTabHistory: "السجل",
    settingsTabFormatting: "التنسيق",
    settingsTabPython: "بايثون",
    settingsTabCollaboration: "التعاون",
    settingsTabFocus: "التركيز",
    settingsTabAI: "الذكاء",
    settingsTabNav: "التنقل",
    settingsTabAccessibility: "الإتاحة",
    settingsTabCapture: "الالتقاط",
    settingsTabMedia: "الوسائط",
    settingsTabExport: "التصدير",
    settingsTabBackup: "النسخ الاحتياطي",
    settingsTabCache: "الذاكرة المؤقتة",
    settingsTabAdvanced: "المتقدم",
    settingsTabProject: "المشروع",
    settingsTabShortcuts: "الاختصارات",
    settingsSearch: "ابحث في الإعدادات بالاسم أو الوصف…",
    settingsSearchClear: "مسح البحث",
    settingsResetDefaults: "إعادة الضبط الافتراضية",
    settingsResetPage: "إعادة ضبط هذه الصفحة",
    settingsExport: "تصدير",
    settingsImport: "استيراد",
    settingsRevert: "رجوع",
    settingsCancel: "إلغاء",
    settingsSave: "حفظ",
    // File menu (menu-bar.tsx File ▸)
    fileItemTriggerTip: "قائمة ملف — جديد، حفظ، تنزيل، إعدادات",
    fileSectionNew: "جديد",
    fileItemNewFolder: "مجلد جديد…",
    fileItemNewFolderTip: "إنشاء مجلد فارغ جديد (ملف ← مجلد جديد)",
    fileItemNewFile: "ملف جديد…",
    fileItemNewFileTip: "إنشاء ملف فارغ جديد في مجلد (بمحتوى افتراضي لكل امتداد)",
    fileItemUploadZip: "رفع ملف ZIP كمشروع جديد…",
    fileItemUploadZipTip: "رفع أرشيف .zip — يُفكّ في مجلد مشروع جديد ويتحول إليه",
    fileSectionOpen: "فتح",
    fileItemOpenProject: "فتح مشروع",
    fileItemOpenProjectTip: "تبديل المشروع النشط",
    fileItemDefaultProject: "الافتراضي (python_scripts/)",
    fileItemDefaultProjectTip: "التبديل إلى مشروع python_scripts/ الافتراضي",
    fileItemOpenFolder: "فتح مجلد…",
    fileItemOpenFolderTip: "تصفّح نظام الملفات (بدءًا من مجلد المشاريع) وفتح أي مجلد كمشروع نشط",
    fileItemCreateProject: "إنشاء مشروع جديد…",
    fileItemCreateProjectTip: "إنشاء مجلد مشروع فارغ جديد تحت جذر التطبيق والتبديل إليه",
    fileItemOpenFromUrl: "فتح من رابط GitHub…",
    fileItemOpenFromUrlTip: "استيراد مستودع GitHub أو مجلد فرعي أو gist إلى مساحة العمل (استيراد سطحي — أعد التحميل من المصدر متى شئت)",
    fileSectionSaveDownload: "الحفظ والتنزيل",
    fileItemSaveTip: "حفظ الملف الحالي (⌘S)",
    fileItemSaveAll: "حفظ الكل",
    fileItemSaveAllTip: "حفظ كل تبويبات المحرر المفتوحة (⌘⌥S)",
    fileItemCloseAllEditors: "إغلاق كل المحررات",
    fileItemCloseAllEditorsTip: "إغلاق كل تبويبات المحرر المفتوحة — تبقى مساحة العمل فارغة حتى تفتح ملفًا آخر",
    fileItemCloseAllProjects: "إغلاق كل المشاريع",
    fileItemCloseAllProjectsTip: "إلغاء تحميل كل المشاريع والعودة إلى شاشة البدء الفارغة (يبقى عبر إعادة التحميل حتى تفتح مشروعًا)",
    fileItemDownload: "تنزيل الملف الحالي…",
    fileItemDownloadTip: "تنزيل الملف الحالي إلى حاسوبك",
    fileItemPublishSnapshot: "نشر رابط لقطة…",
    fileItemPublishSnapshotTip: "ترميز مساحة العمل الحالية في تجزئة رابط قابلة للمشاركة — فتح الرابط يستعيد هذه الملفات في مساحة العمل",
    fileItemPublishGallery: "نشر معرض ثابت…",
    fileItemPublishGalleryTip: "نشر هذا المشروع كصفحة معرض واحدة مكتملة بذاتها، للقراءة فقط، مع إبراز الصياغة — الكود والأشكال مضمّنة ويُعرض دون اتصال للأبد",
    fileItemSettings: "الإعدادات…",
    fileItemSettingsTip: "فتح حوار الإعدادات (⌘,)",
    // Edit menu (menu-bar.tsx Edit ▸)
    editItemTriggerTip: "قائمة تحرير — تراجع، إعادة، قص، نسخ، لصق، بحث، تنسيق",
    editSectionUndoClipboard: "التراجع والحافظة",
    editItemUndo: "تراجع",
    editItemUndoTip: "التراجع عن آخر مجموعة تحرير (⌘Z)",
    editItemUndoViewerTip: "التراجع عن آخر مجموعة تحرير في محرر عارض الملفات (⌘Z)",
    editItemRedo: "إعادة",
    editItemRedoTip: "إعادة آخر تحرير تُراجع عنه (⌘⇧Z)",
    editItemRedoViewerTip: "إعادة آخر تحرير تُراجع عنه في محرر عارض الملفات (⌘⇧Z)",
    editItemManagedUndo: "سجل تراجع مُدار من براكسام",
    editItemManagedUndoOnTip: "سجل التراجع المتسلسل الخاص بالبيئة يملك Ctrl+Z — تُستعاد كل مجموعة تحرير بترتيبها الدقيق. أزل التحديد لاستخدام تراجع المتصفح الافتراضي.",
    editItemManagedUndoOffTip: "تراجع المتصفح الافتراضي لمربعات النص نشط — التحريرات المنظمة قد تمسحه. حدّد الخيار لاستعادة سجل التراجع المتسلسل للبيئة.",
    editItemUndoHistory: "سجل التراجع…",
    editItemUndoHistoryTip: "تصفّح الخط الزمني الكامل للتراجع والقفز إلى أي حالة مسجلة — يواصل الخط الزمني السير مع Ctrl+Z بعد القفزة",
    editItemUndoHistoryViewerTip: "تصفّح الخط الزمني للتراجع في محرر الملفات والقفز إلى أي حالة مسجلة",
    editItemCut: "قص",
    editItemCutTip: "قص التحديد (⌘X)",
    editItemCutDisabledTip: "متاح لملفات .py فقط (محرر بايثون) — الملف الحالي ملف {kind}",
    editItemCopy: "نسخ",
    editItemCopyTip: "نسخ التحديد (⌘C)",
    editItemCopyDisabledTip: "متاح لملفات .py فقط (محرر بايثون) — كل نوع آخر يُنسخ عبر إجراءات النسخ في عارضه الخاص",
    editItemPaste: "لصق",
    editItemPasteTip: "لصق محتويات الحافظة (⌘V)",
    editItemPasteDisabledTip: "متاح لملفات .py فقط (محرر بايثون) — كل نوع آخر يُلصق مباشرة في مربع نص وضع التحرير الخاص به (Ctrl+V)",
    editItemClipboardHistory: "سجل الحافظة…",
    editItemClipboardHistoryTip: "تصفّح كل نص نسخته في مساحة العمل هذه والصق أي إدخال سابق عند المؤشر (Ctrl+Shift+V)",
    editSectionFindReplace: "البحث والاستبدال",
    editItemFind: "بحث…",
    editItemFindTip: "فتح شريط البحث داخل المحرر (⌘F)",
    editItemFindDisabledTip: "متاح لملفات .py فقط (شريط بحث محرر بايثون) — كل نوع آخر له بحثه الخاص في وضع العرض أو قائمة النقر الأيمن",
    editItemReplace: "استبدال…",
    editItemReplaceTip: "البحث والاستبدال في الملف الحالي (⌘⌥F)",
    editItemReplaceDisabledTip: "متاح لملفات .py فقط (بحث واستبدال محرر بايثون) — كل نوع آخر يستبدل في وضع التحرير أو عبر نافذة التدقيق المنبثقة",
    editItemFindInFiles: "البحث في الملفات…",
    editItemFindInFilesTip: "البحث في كل ملف .py في المشروع والاستبدال عبر الملفات (⌘⇧H)",
    editSectionFormatLines: "التنسيق والأسطر",
    editItemFormat: "تنسيق المستند",
    editItemFormatting: "جارٍ التنسيق…",
    editItemFormatTipPy: "تنسيق ملف .py الحالي بـ black/ruff (⌘⇧F)",
    editItemFormatTipHtml: "تجميل ملف HTML — يعمل في وضعي العرض والتحرير",
    editItemFormatTipGeneric: "تنسيق الملف الحالي — يعمل في وضعي العرض والتحرير",
    editItemFormatDisabledTip: "التنسيق يستهدف الأنواع النصية القابلة للتنسيق: .py (black/ruff) و.md / .html / .json / .toml / .yaml / .css / .sql وعائلة الأكواد (.js، .ts، .m، .java، .c، .cpp، .r، .sh، .rb، .php، .go، .lua، .pl، .rs، .jl، .kt، .swift، .ps1، .bat…)",
    editItemOrganizeImports: "ترتيب الاستيرادات",
    editItemOrganizeImportsTip: "فرز كتلة الاستيراد ودمجها وإزالة تكرارها بـ ruff (--select I --fix)",
    editItemOrganizeImportsDisabledTip: "متاح لملفات .py فقط — تنظيم الاستيرادات في ruff تمريرة خاصة ببايثون (بلا بديل black)",
    editItemAutoIndent: "إزاحة تلقائية للملف",
    editItemReindenting: "جارٍ إعادة الإزاحة…",
    editItemAutoIndentTipPy: "إعادة إزاحة الملف الحالي وفق الإزاحة المضبوطة (الإعدادات ← المحرر ← الإزاحة) وتوحيد الفراغ قبل تعليقات # السطرية (الافتراضي مسافتان)",
    editItemAutoIndentTipGeneric: "إعادة إزاحة الملف الحالي وفق الإزاحة المضبوطة — يعمل في وضعي العرض والتحرير",
    editItemAutoIndentDisabledTip: "إعادة الإزاحة تستهدف الأنواع النصية القابلة للتنسيق: .py و.md و.html و.json و.toml و.yaml و.css و.sql وعائلة الأكواد (.js، .ts، .java، .c، .cpp، …)",
    editItemLinesCase: "الأسطر والحالة",
    editItemLinesCaseTip: "تعليق، تكرار، نقل الأسطر، تحويل الحالة، إزالة الفراغ، طي",
    editItemToggleComment: "تبديل التعليق",
    editItemToggleCommentTip: "تبديل تعليقات # على الأسطر المحددة (أو سطر المؤشر)",
    editItemDuplicateLine: "تكرار السطر",
    editItemDuplicateLineTip: "تكرار السطر الحالي (أو كل الأسطر المحددة)",
    editItemMoveLineUp: "نقل السطر لأعلى",
    editItemMoveLineUpTip: "نقل السطر الحالي (أو التحديد) لأعلى",
    editItemMoveLineDown: "نقل السطر لأسفل",
    editItemMoveLineDownTip: "نقل السطر الحالي (أو التحديد) لأسفل",
    editItemDeleteLine: "حذف السطر",
    editItemDeleteLineTip: "حذف سطر المؤشر — أو كل الأسطر المحددة",
    editItemJoinLines: "دمج الأسطر",
    editItemJoinLinesTip: "دمج سطر المؤشر مع التالي (أو دمج كل الأسطر المحددة في سطر واحد)",
    editItemSplitLines: "تقسيم الأسطر",
    editItemSplitLinesTip: "تقسيم التحديد (أو سطر المؤشر) عند الفواصل إلى عنصر واحد لكل سطر",
    editItemSurroundWith: "تطويق بـ",
    editItemSurroundWithTip: "تطويق التحديد (أو الكلمة عند المؤشر) بمحدّدات",
    editItemSurroundTip: "تطويق التحديد بـ{what}",
    editItemSortLines: "فرز الأسطر المحددة",
    editItemSortLinesTip: "فرز الأسطر المحددة أبجديًا",
    editItemUniqueLines: "أسطر فريدة",
    editItemUniqueLinesTip: "إزالة الأسطر المكررة من التحديد (أول ظهور يفوز)",
    editItemReverseLines: "عكس الأسطر",
    editItemReverseLinesTip: "عكس ترتيب الأسطر المحددة",
    editItemShuffleLines: "خلط الأسطر",
    editItemShuffleLinesTip: "خلط الأسطر المحددة بترتيب عشوائي (مفيد لبيانات الاختبارات والبطاقات التعليمية)",
    editItemSelectAll: "تحديد الكل",
    editItemSelectAllTip: "تحديد المحتوى بأكمله (Ctrl+A)",
    editItemCopyAsMarkdown: "نسخ ككتلة Markdown",
    editItemCopyAsMarkdownTip: "نسخ الأسطر المحددة داخل كتلة كود Markdown مسوّرة — ألصقها مباشرة في README أو مشكلة",
    editItemUppercaseTip: "تحويل التحديد (أو الكلمة عند المؤشر) إلى أحرف كبيرة",
    editItemLowercaseTip: "تحويل التحديد (أو الكلمة عند المؤشر) إلى أحرف صغيرة",
    editItemTitleCaseTip: "تحويل التحديد (أو الكلمة عند المؤشر) إلى حالة العنوان",
    editItemCamelCaseTip: "تحويل التحديد (أو الكلمة عند المؤشر) إلى camelCase",
    editItemPascalCaseTip: "تحويل التحديد (أو الكلمة عند المؤشر) إلى PascalCase",
    editItemSnakeCaseTip: "تحويل التحديد (أو الكلمة عند المؤشر) إلى snake_case",
    editItemKebabCaseTip: "تحويل التحديد (أو الكلمة عند المؤشر) إلى kebab-case",
    editItemConstantCaseTip: "تحويل التحديد (أو الكلمة عند المؤشر) إلى CONSTANT_CASE",
    editItemTrimTrailing: "إزالة الفراغ الزائد في نهايات الأسطر",
    editItemTrimTrailingTip: "إزالة الفراغ من نهاية كل سطر في الملف الحالي",
    editItemFoldAll: "طي كل الكتل",
    editItemFoldAllTip: "طي كل كتلة def/class في الملف الحالي (وضع التحرير)",
    editItemUnfoldAll: "فرد كل الكتل",
    editItemUnfoldAllTip: "فرد كل كتلة في الملف الحالي (وضع التحرير)",
    editSectionScreenshots: "لقطات الشاشة",
    editItemScreenshotWindow: "لقطة شاشة: نافذة…",
    editItemScreenshotWindowTip: "التقاط إطار واحد من النافذة المختارة (مع الرجوع إلى منطقة مساحة عمل التطبيق) — ثم الحفظ في ملف / التنزيل / النسخ",
    editItemScreenshotCode: "لقطة شاشة: كود…",
    editItemScreenshotCodeTip: "تصيير الملف المفتوح بأكمله في صورة PNG واحدة — ترويسة باسم الملف وأرقام أسطر وتلوين نحوي",
    editItemScreenshotRegion: "لقطة شاشة: منطقة…",
    editItemScreenshotRegionTip: "اختر الشاشة ثم اسحب مستطيلًا بأسلوب المقص فوق الإطار المجمّد لاقتطاع تلك المنطقة تحديدًا (مع الرجوع إلى أسطر النص المحددة)",
    editItemScreenshotWindowPickerTip: "لقطة لمنطقة مساحة عمل البيئة نفسها (مُصيَّرة من DOM الحي — بلا منتقي نظام)",
    editItemScreenshotCodePickerTip: "تصيير الملف المفتوح بأكمله في صورة PNG واحدة",
    editItemScreenshotRegionPickerTip: "تجميد البيئة ثم اقتطاع المنطقة المسحوبة فقط — تبقى اللقطة داخل التطبيق",
    // View menu (menu-bar.tsx View ▸)
    viewItemTriggerTip: "قائمة عرض — اللوحات، التنقل، هيئة المحرر، التكبير، التحديث",
    viewSectionLayout: "التخطيط",
    viewItemSidebar: "الشريط الجانبي",
    viewItemSidebarHideTip: "إخفاء الشريط الجانبي لشجرة الملفات (⌘B)",
    viewItemSidebarShowTip: "إظهار الشريط الجانبي لشجرة الملفات (⌘B)",
    viewItemBottomPanel: "اللوحة السفلية",
    viewItemBottomPanelHideTip: "إخفاء لوحة الخرج/التشخيص/الملاحظات السفلية (⌘J)",
    viewItemBottomPanelShowTip: "إظهار لوحة الخرج/التشخيص/الملاحظات السفلية (⌘J)",
    viewItemTerminalPanel: "لوحة الطرفية",
    viewItemTerminalPanelHideTip: "إخفاء لوحة الطرفية المدمجة (⌘`)",
    viewItemTerminalPanelShowTip: "إظهار لوحة الطرفية المدمجة (⌘`) — صدفة حقيقية / REPL بايثون في اللوحة السفلية",
    viewItemClearTerminal: "مسح الطرفية",
    viewItemClearTerminalTip: "مسح محفوظات التمرير لجلسة الطرفية النشطة (توأم زر المهملات في اللوحة)",
    viewItemAiChat: "الشريط الجانبي لمحادثة الذكاء",
    viewItemAiChatHideTip: "إخفاء الشريط الجانبي لمحادثة الذكاء (⌘⇧L)",
    viewItemAiChatShowTip: "إظهار الشريط الجانبي لمحادثة الذكاء (⌘⇧L)",
    viewItemTabsOnTop: "التبويبات أعلى اللوحة السفلية",
    viewItemTabsOnTopLeftTip: "إعادة تبويبات اللوحة السفلية إلى الشريط الأيسر",
    viewItemTabsOnTopTip: "نقل تبويبات اللوحة السفلية إلى صف أفقي أعلى اللوحة",
    viewItemDistractionFree: "الوضع الخالي من المشتتات",
    viewItemTouchMode: "وضع اللمس",
    viewItemTouchModeTip: "أهداف لمس أكبر وأشرطة تمرير أعرض لشاشات الأجهزة اللوحية والهواتف (يتكامل مع الوضع الخالي من المشتتات)",
    viewItemTouchModeExitTip: "العودة إلى مقاسات التصميم المخصصة للمؤشر",
    viewItemDistractionFreeExitTip: "الخروج من الوضع الخالي من المشتتات (Shift+F11)",
    viewItemDistractionFreeTip: "الدخول إلى الوضع الخالي من المشتتات (Shift+F11) — يخفي الترويسة والقائمة والشريط الجانبي واللوحة السفلية",
    viewItemFullscreen: "ملء الشاشة",
    viewItemFullscreenTip: "تبديل وضع ملء الشاشة في المتصفح (F11) — تملأ الصفحة الشاشة بأكملها",
    viewItemEditor: "المحرر",
    viewItemEditorTip: "كل مفاتيح هيئة المحرر في مكان واحد — التفاف الأسطر، الخريطة المصغرة، أرقام الأسطر، أدلة الإزاحة، التمرير اللاصق، الطي، المسطرة، الفراغات، إبراز السطر الحالي، التدقيق الإملائي",
    viewItemWordWrap: "التفاف الأسطر",
    viewItemWordWrapOffTip: "إيقاف التفاف أسطر الكود — تحصل الأسطر الطويلة على شريط تمرير أفقي",
    viewItemWordWrapOnTip: "تشغيل التفاف أسطر الكود — تلتف الأسطر الطويلة إلى الصف التالي",
    viewItemMinimap: "الخريطة المصغرة",
    viewItemMinimapHideTip: "إخفاء نظرة الخريطة المصغرة على يمين عارض الكود",
    viewItemMinimapShowTip: "إظهار خريطة مصغّرة بجانب الكود",
    viewItemLineNumbers: "أرقام الأسطر",
    viewItemLineNumbersHideTip: "إخفاء أرقام الأسطر في عارض الكود",
    viewItemLineNumbersShowTip: "إظهار أرقام الأسطر في عارض الكود",
    viewItemIndentGuides: "أدلة الإزاحة",
    viewItemIndentGuidesHideTip: "إخفاء خطوط أدلة الإزاحة الرأسية الرفيعة",
    viewItemIndentGuidesShowTip: "إظهار خطوط أدلة إزاحة رأسية رفيعة عند كل مستوى إزاحة",
    viewItemStickyScroll: "التمرير اللاصق",
    viewItemStickyScrollOffTip: "إيقاف تثبيت ترويسة def/class الأعمق أعلى جزء الكود أثناء التمرير",
    viewItemStickyScrollOnTip: "تثبيت ترويسة def/class الأعمق أعلى جزء الكود أثناء التمرير (سلوك التثبيت العلوي)",
    viewItemTypewriterScrolling: "تمرير الآلة الكاتبة",
    viewItemTypewriterScrollingOffTip: "إيقاف توسيط المؤشر رأسيًا أثناء الكتابة",
    viewItemTypewriterScrollingOnTip: "تمرير الآلة الكاتبة — إبقاء المؤشر موسّطًا رأسيًا أثناء الكتابة",
    viewItemCodeFolding: "طي الكود",
    viewItemCodeFoldingOffTip: "تعطيل طي الكود (لا يمكن طي كتل def / class بعد الآن)",
    viewItemCodeFoldingOnTip: "تمكين طي الكود — اطوِ كتل def / class بمثلثات الطي",
    viewItemWhitespace: "محارف الفراغ",
    viewItemWhitespaceHideTip: "إخفاء علامات الفراغ (المسافات الزائدة، الجدولات)",
    viewItemWhitespaceShowTip: "إظهار علامات الفراغ — تصبح المسافات الزائدة والجدولات مرئية",
    viewItemHighlightLine: "إبراز السطر الحالي",
    viewItemHighlightLineOffTip: "إيقاف إبراز سطر المؤشر",
    viewItemHighlightLineOnTip: "إبراز سطر المؤشر بشريط خلفية خفيف",
    viewItemSpellCheck: "التدقيق الإملائي",
    viewItemSpellCheckOffTip: "تعطيل التدقيق الإملائي لصفحات markdown/text",
    viewItemSpellCheckOnTip: "إظهار الكلمات الخاطئة في صفحات markdown/text كتشخيصات معلومات مع إجراء إضافة إلى القاموس",
    viewSectionZoom: "التكبير",
    viewItemIncreaseFont: "تكبير خط الكود",
    viewItemIncreaseFontTip: "تكبير خط عارض الكود (⌘=)",
    viewItemDecreaseFont: "تصغير خط الكود",
    viewItemDecreaseFontTip: "تصغير خط عارض الكود (⌘-)",
    viewItemResetFont: "إعادة ضبط خط الكود",
    viewItemResetFontTip: "إعادة ضبط حجم خط الكود إلى الافتراضي (⌘0)",
    viewItemRefreshProject: "تحديث المشروع",
    viewItemRefreshProjectTip: "تحديث المشروع من القرص (⌘⇧R)",
    // Window menu (menu-bar.tsx Window ▸)
    windowItemTriggerTip: "قائمة نافذة — أنماط التخطيط، ظهور اللوحات، إعادة الضبط",
    windowSectionPresets: "أنماط التخطيط",
    windowItemWorkspaceSessions: "جلسات مساحة العمل…",
    windowItemWorkspaceSessionsTip: "حفظ واستعادة جلسات مساحة عمل مسماة — التبويبات المفتوحة والأجزاء المقسومة واللوحة السفلية والطرفيات، قابلة للاستعادة لكل نشاط (مثل التنقيح أو كتابة الورقة)",
    windowItemNextPreset: "النمط التالي",
    windowItemNextPresetTip: "التنقل بين الأنماط (مثل زر التخطيط في شريط التنقل)",
    windowSectionPanels: "اللوحات",
    windowItemSplitPane: "جزء المحرر المقسوم",
    windowItemSplitPaneTip: "تبديل جزء المحرر المقسوم (جانبًا إلى جانب / مكدسًا)",
    windowItemAiChatTip: "تبديل الشريط الجانبي لمحادثة الذكاء",
    windowItemZen: "زن / خالٍ من المشتتات",
    windowItemZenTip: "الوضع الخالي من المشتتات — المحرر فقط (⇧F11)",
    windowItemResetLayout: "إعادة ضبط التخطيط",
    windowItemResetLayoutTip: "العودة إلى التخطيط الافتراضي: الشريط الجانبي + المحرر + لوحة الخرج السفلية",
    windowItemStepToNextPreset: "الانتقال إلى النمط التالي",
    windowItemActiveBadge: "نشط",
    // Terminal menu (menu-bar.tsx Terminal ▸)
    terminalItemTriggerTip: "قائمة الطرفية — الجلسات، المسح / الإنهاء، إرسال التحديد",
    terminalSectionSessions: "الجلسات",
    terminalItemNewShell: "جلسة صدفة جديدة",
    terminalItemNewShellTip: "بدء جلسة صدفة جديدة في جذر المشروع",
    terminalItemNewPython: "جلسة REPL بايثون جديدة",
    terminalItemNewPythonTip: "بدء جلسة REPL بايثون جديدة",
    terminalSectionManage: "إدارة",
    terminalItemClearActive: "مسح الجلسة النشطة",
    terminalItemClearActiveTip: "مسح محفوظات التمرير للجلسة النشطة",
    terminalItemKillActive: "إنهاء الجلسة النشطة",
    terminalItemKillActiveTip: "إنهاء الجلسة النشطة",
    terminalItemKillAll: "إنهاء كل الجلسات",
    terminalItemKillAllTip: "إنهاء كل جلسات الطرفية",
    terminalItemSendSelection: "إرسال التحديد إلى الطرفية",
    terminalItemSendSelectionTip: "إرسال تحديد المحرر الحالي (أو السطر) إلى الطرفية النشطة",
    terminalItemFocus: "التركيز على الطرفية",
    terminalItemFocusTip: "التركيز على مدخل الطرفية (⌘`)",
    terminalItemNoSessionTip: "يتطلب جلسة طرفية — ابدأ واحدة من «جلسة قشرة جديدة» أو «جلسة REPL جديدة» أولاً",
    // Bookmarks menu (menu-bar.tsx Bookmarks ▸)
    bookmarksItemTriggerTip: "العلامات — انتقل إلى المفضلة وعلامات أسطر المحرر",
    bookmarksSectionJumpTo: "انتقل إلى",
    bookmarksItemEmpty: "لا علامات بعد — نجم الملفات في المستكشف أو أضف علامات أسطر من المحرر.",
    bookmarksItemBookmarkLine: "وضع علامة على هذا السطر",
    bookmarksItemBookmarkLineTip: "تبديل علامة على السطر الحالي في المحرر",
    bookmarksItemBookmarkLineDisabledTip: "علامات الأسطر تستهدف ملفات بايثون (.py) — {kind}",
    bookmarksItemAll: "كل العلامات…",
    bookmarksItemAllTip: "فتح حوار إدارة العلامات الكامل",
    // Run & Go menu (menu-bar.tsx Run ▸)
    runItemTriggerTip: "قائمة التشغيل والانتقال — تنفيذ السكربتات، الإيقاف، التنقيح، والتنقل في المشروع",
    runSectionExecution: "التنفيذ",
    runItemRunScript: "تشغيل السكربت",
    runItemRunScriptTip: "يشغّل الملف الحالي (⌘↵) — بايثون (.py) أو ملف لغة مسجلة (.js / .mjs / .jsx جافاسكربت، .ts / .tsx تايبسكربت، .m ماتلاب، .r لغة R، .sh صدفة، .java، .c، .cpp، .rb روبي، .php، .go، .lua، .pl، .rs، .jl، .kt، .swift، .ps1، .bat…). يبث الخرج مباشرة عبر Server-Sent Events.",
    runItemRunScriptDisabledTip: "التشغيل يحتاج ملفًا قابلًا للتشغيل (.py أو امتداد بيئة تشغيل مثبتة — انظر التلميح عند التمكين) — {kind}",
    runItemStopScript: "إيقاف السكربت الجاري",
    runItemStopScriptTip: "إيقاف السكربت الجاري (⌘.) — إشارة SIGTERM ثم SIGKILL بعد 1.5 ثانية",
    runItemRunAll: "تشغيل الكل في المجلد",
    runItemRunAllTip: "تشغيل كل ملف قابل للتشغيل في المجلد الحالي بالتتابع — بايثون يشغّل خط الأنابيب كاملًا؛ وjs/ts/m/r/shell/java/c/cpp/ruby/php/go تعمل عبر بيئات تشغيلها الخاصة",
    runItemRunWithCoverage: "تشغيل مع التغطية",
    runItemRunWithCoverageTip: "تشغيل السكربت الحالي مع تتبع تغطية الأسطر — ملفات بايثون (.py) فقط",
    runItemRunWithCoverageDisabledTip: "تشغيل التغطية يحتاج ملف بايثون (.py) — {kind}",
    runItemRunInConsole: "تشغيل في الكونسول…",
    runItemRunInConsoleTip: "تشغيل السكربت الحالي في كونسول بايثون الدائم — الحالة (الاستيرادات، المتغيرات، الأشكال) تبقى بعد كل تشغيل. ملفات بايثون (.py) فقط",
    runItemRunInConsoleDisabledTip: "الكونسول يشغّل ملفات بايثون (.py) — {kind}",
    runItemDebugPdb: "تنقيح بـ Pdb…",
    runItemDebugPdbTip: "التبديل إلى تبويب التشخيص وبدء التنقيح بـ pdb — ملفات بايثون (.py) فقط",
    runItemDebugPdbDisabledTip: "التنقيح يحتاج ملف بايثون (.py) — {kind}",
    runItemTutorView: "تشغيل مع العرض التعليمي…",
    runItemTutorViewTip: "تسجيل التشغيل مرة واحدة ثم التنقل فيه مع المكدس والكومة وشرح بلغة مبسطة (موصى به لملفات البدء) — تشغيلات بايثون (.py) فقط",
    runItemTimeTravel: "تسجيل وإعادة تشغيل…",
    runItemTimeTravelTip: "تسجيل التنفيذ مرة واحدة ثم تمرير خط زمني — تراجع خطوة، افحص أي متغير في أي نقطة، وشاهد ما تغيّر — تشغيلات بايثون (.py) فقط",
    runItemMultiPython: "تشغيل على عدة بايثونات…",
    runItemMultiPythonTip: "تشغيل السكربت الحالي على عدة مفسرات مسجلة دفعة واحدة ومقارنة الخرجات ورموز الخروج والتوافق — ملفات بايثون (.py) فقط",
    runItemLineProfile: "توصيف الأسطر والذاكرة…",
    runItemLineProfileTip: "تشغيل السكربت الحالي مع توقيت لكل سطر (حرارة الحاشية) وفروق ذاكرة tracemalloc اختيارية — تشغيلات بايثون (.py) فقط",
    runItemRunQueue: "طابور التشغيل…",
    runItemRunQueueTip: "عرض حي لكل تشغيل يُنفَّذ على الخادم — أماميًّا وخلفيًّا، مع إيقاف لكل تشغيل",
    runItemScheduledRuns: "تشغيلات مجدولة…",
    runItemScheduledRunsTip: "إعادة تشغيل سكربت بايثون (.py) الحالي بفاصل زمني ثابت أثناء بقاء تبويب براكسام مفتوحًا",
    runItemScheduledRunsDisabledTip: "الجدولة تشغّل ملفات بايثون (.py)",
    runItemNotifyLabel: "إشعار عند الانتهاء:",
    runItemNotifyOff: "معطّل",
    runItemNotifyHidden: "عند إخفاء التبويب",
    runItemNotifyAlways: "دائمًا",
    runItemNotifyTipOff: "إشعار متصفح عند انتهاء التشغيل — الحالي: معطّل. انقر للتدوير (الإعدادات ← بايثون فيها الخيارات الكاملة).",
    runItemNotifyTipHidden: "إشعار متصفح عند انتهاء التشغيل — الحالي: فقط عندما لا يكون تبويب البيئة مرئيًا. انقر للتدوير (الإعدادات ← بايثون فيها الخيارات الكاملة).",
    runItemNotifyTipAlways: "إشعار متصفح عند انتهاء التشغيل — الحالي: دائمًا. انقر للتدوير (الإعدادات ← بايثون فيها الخيارات الكاملة).",
    runSectionNavigation: "التنقل",
    runItemGoToFile: "الانتقال إلى ملف…",
    runItemGoToFileTip: "الانتقال إلى ملف — بحث تقريبي عن أي سكربت بالاسم (⌘K)",
    runItemGoToFileProject: "الانتقال إلى ملف (المشروع)…",
    runItemGoToFileProjectTip: "الانتقال إلى ملف — منتقي الملفات على مستوى المشروع (⌘T)",
    runItemGoToLine: "الانتقال إلى سطر…",
    runItemGoToLineTip: "القفز إلى رقم سطر في الملف الحالي (⌘G) — يعمل في محرر الكود (.py وأنواع الأكواد القابلة للتشغيل)",
    runItemGoToLineDisabledTip: "القفز إلى الأسطر يعمل في محرر الكود — بايثون (.py) وأنواع الأكواد القابلة للتشغيل",
    runItemGoToSymbol: "الانتقال إلى رمز…",
    runItemGoToSymbolTip: "القفز إلى أي تعريف دالة / صنف في الملف الحالي (⌘R) — فهرس رموز بايثون (.py)",
    runItemGoToSymbolDisabledTip: "الرموز تأتي من ملفات بايثون (.py)",
    runItemGoToSymbolProject: "الانتقال إلى رمز في المشروع…",
    runItemToggleHeaderSource: "التبديل بين الترويسة والمصدر (C/C++)",
    runItemToggleHeaderSourceTip: "الانتقال بين ملف الترويسة ‎.h/.hh/.hpp‎ وملف المصدر ‎.c/.cc/.cpp/.cxx‎ ذي الاسم نفسه (Ctrl/Cmd+Alt+O)",
    runItemGoToSymbolProjectTip: "البحث في الرموز عبر المشروع بأكمله (الدوال، الأصناف، التوابع)",
    runItemBack: "رجوع",
    runItemBackTip: "الرجوع إلى الملف المعروض سابقًا",
    runItemForward: "تقدّم",
    runItemForwardTip: "إعادة الرجوع — عُد إلى الملف الذي تركته",
    runItemRecentFiles: "الملفات الحديثة…",
    runItemRecentFilesTip: "إعادة فتح ملف عُرض حديثًا",
    runItemLocalHistory: "سجل الملف المحلي…",
    runItemLocalHistoryTip: "فتح لوحة سجل الملف المحلي — كل حفظ ينشئ لقطة يمكنك الرجوع إليها",
    // AI menu (menu-bar.tsx AI ▸)
    aiItemTriggerTip: "قائمة الذكاء — المحادثة، الشرح، التحسين، توليد الاختبارات",
    aiSectionChat: "المحادثة",
    aiItemOpenChat: "فتح محادثة الذكاء…",
    aiItemOpenChatTip: "فتح الشريط الجانبي لمساعد المحادثة الذكي (⌘⇧L) — يبث الردود من مزوّد المحادثة المضبوط في الإعدادات ← الذكاء",
    aiSectionCodeActions: "إجراءات الكود",
    aiItemExplain: "شرح الملف الحالي بالذكاء",
    aiItemExplainTip: "اطلب من الذكاء المدمج شرح ما يفعله السكربت الحالي خطوة بخطوة",
    aiItemImprove: "تحسين الملف الحالي بالذكاء",
    aiItemImproveTip: "اطلب من الذكاء المدمج اقتراح تحسينات القراءة والأداء والصحة للسكربت الحالي",
    aiItemExternalHint: "أو اختر نقطة نهاية ذكاء خارجية من القائمة الفرعية",
    aiItemPraxamBuiltIn: "ذكاء براكسام (مدمج)",
    aiItemSidebarHint: "الشريط الجانبي",
    aiSectionExternal: "نقاط نهاية ذكاء خارجية",
    aiItemCopiesHint: "ينسخ",
    aiItemCopyQuestion: "نسخ السؤال فقط",
    aiItemCopyQuestionTip: "نسخ السؤال إلى الحافظة دون فتح أي شيء",
    aiSectionDeveloperTools: "أدوات المطوّر",
    aiItemGenerateTests: "توليد اختبارات بالذكاء…",
    aiItemGeneratingTests: "جارٍ توليد الاختبارات…",
    aiItemGenerateTestsTip: "توليد اختبارات pytest للملف الحالي بالذكاء",
    aiItemGeneratingTestsTip: "جارٍ توليد الاختبارات… (معطّل حتى الاكتمال)",
    aiItemAgentMode: "وضع الوكيل…",
    aiItemAgentModeTip: "تخطيط وتطبيق تحريرات ذكاء متعددة الملفات مع موافقة لكل ملف",
    aiItemAiSettings: "إعدادات الذكاء…",
    aiItemAiSettingsTip: "فتح حوار الإعدادات مباشرة على تبويب الذكاء",
    // Data menu (menu-bar.tsx Data ▸)
    dataItemTriggerTip: "قائمة البيانات — التوصيف، معاينة الرسوم، خط التحويل، منضدة SQL، المحولات",
    dataSectionProfile: "التوصيف",
    dataItemProfileFile: "توصيف هذا الملف",
    dataItemProfileFileTip: "تشغيل شريط إحصاءات الأعمدة للجدول المفتوح — النوع والحد الأدنى/الأقصى/المتوسط وعدد الفريد والمفقود لكل عمود؛ شارة المفقود تفلتر الصفوف",
    dataItemProfileFileDisabledTip: "يعمل عندما يكون جدول CSV أو TSV أو جدول بيانات نشطًا — شريط الإحصاءات يقيم في عارض الجداول",
    dataItemStatsBandHint: "شريط الإحصاءات",
    dataItemDataProfiler: "موصّف البيانات…",
    dataItemDataProfilerTip: "موصّف البيانات — مجموعة بطاقات توصيف الأعمدة الكاملة لأي جدول: الأنواع والقيم الفارغة والملخصات الخماسية والتوزيعات والقيم الشاذة (أفلت ملف CSV أو الصق أو وصّف الجدول المفتوح)",
    dataItemDeckHint: "بطاقات",
    dataSectionExploreTransform: "الاستكشاف والتحويل",
    dataItemChartPreview: "معاينة الرسم…",
    dataItemChartPreviewTip: "اختر عمودَي X/Y لملف CSV الحالي واحصل على رسم فوري + مقطع matplotlib",
    dataItemChartPreviewDisabledTip: "يعمل عندما يكون ملف CSV أو TSV نشطًا — الرسم يقرأ أعمدة جدول نصي",
    dataItemTransformPipeline: "خط التحويل…",
    dataItemTransformPipelineTip: "سِلسلة خطوات تصفية / فرز / اختيار / إعادة تسمية / تجميع / محورية / وصل فوق ملف CSV الحالي مع معاينة حية",
    dataItemTransformPipelineDisabledTip: "يعمل عندما يكون ملف CSV أو TSV نشطًا — الخط يحوّل جدولًا نصيًا",
    dataItemSqlWorkbench: "منضدة SQL…",
    dataItemSqlWorkbenchTip: "فتح منضدة SQLite SQL — اختر ملف .db وتصفّح المخطط ونفّذ استعلامات للقراءة فقط",
    // Tools menu (menu-bar.tsx Tools ▸)
    toolsItemTriggerTip: "قائمة الأدوات — المقاطع، سجل التشغيل، الإتاحة، السمة",
    toolsSectionCode: "الكود",
    toolsItemCodeQuality: "جودة الكود",
    toolsItemCodeQualityTip: "التنسيق والتدقيق وتشغيل اختبارات المشروع",
    toolsItemFormatCurrent: "تنسيق الملف الحالي",
    toolsItemLintCurrent: "تدقيق الملف الحالي",
    toolsItemLintCurrentTip: "تدقيق الملف الحالي بـ ruff وإظهار المشكلات في تبويب التشخيص",
    toolsItemLintCurrentDisabledTip: "التدقيق يستهدف ملفات بايثون (.py) — يعمل ruff على مصدر بايثون فقط",
    toolsItemRunAllTests: "تشغيل كل الاختبارات…",
    toolsItemRunAllTestsTip: "تشغيل pytest على كل اختبار في المشروع وإظهار تقرير منظم",
    toolsItemExport: "تصدير",
    toolsItemExportTip: "تصدير السكربت الحالي / خرجه",
    toolsItemExportMd: "تقرير Markdown…",
    toolsItemExportMdTip: "تصدير السكربت الحالي + آخر خرج له كملف Markdown",
    toolsItemExportIpynb: "دفتر Jupyter…",
    toolsItemExportIpynbTip: "تصدير السكربت الحالي كدفتر Jupyter",
    toolsItemExportHtml: "صفحة HTML مستقلة…",
    toolsItemExportHtmlTip: "تصدير السكربت الحالي + خرجه كصفحة HTML مستقلة",
    toolsItemExportTxt: "نص عادي…",
    toolsItemExportTxtTip: "تصدير السكربت الحالي + خرجه كملف نصي عادي",
    toolsItemExportJson: "حزمة JSON…",
    toolsItemExportJsonTip: "تصدير السكربت وخرجه والبيانات الوصفية كحزمة JSON",
    toolsItemExportPdf: "PDF (طباعة)…",
    toolsItemExportPdfTip: "فتح ورقة جاهزة للطباعة (المصدر + الخرج) وإظهار حوار الحفظ كـ PDF في المتصفح",
    toolsItemExportSessionReport: "تقرير الجلسة (HTML)…",
    toolsItemExportSessionReportTip: "صفحة HTML منسقة واحدة بالكود وخرجه والأشكال الملتقطة وملاحظاتك — صيغة تسليم الواجبات",
    toolsItemExportLatex: "تقرير LaTeX (.tex)…",
    toolsItemExportLatexTip: "ملف .tex جاهز لـ pdflatex/Overleaf بالمصدر والخرج كقوائم كود (يعود إلى براكسام نفسه)",
    toolsItemExportRst: "تقرير reStructuredText (.rst)…",
    toolsItemExportRstTip: "reStructuredText (.rst) — جاهز لـ Sphinx / أدوات التوثيق",
    toolsItemCopyAsMarkdown: "نسخ كـ Markdown",
    toolsItemCopyAsMarkdownTip: "التقرير كاملًا (المصدر + الخرج + الملاحظات) كـ Markdown في الحافظة — ألصقه في PR أو مشكلة أو محادثة",
    toolsItemExportGithubRepo: "مستودع جاهز لـ GitHub (.zip)…",
    toolsItemExportGithubRepoTip: "المجلد الحالي كملف .zip جاهز كمستودع — تُنشأ داخله README.md و.gitignore وrequirements.txt (لا تُستبدل الملفات الموجودة أبدًا)",
    toolsItemCompressFile: "ضغط الملف إلى ZIP…",
    toolsItemCompressFileTip: "ضغط الملف الحالي إلى .zip يُخزن في نفس المجلد أو أي مكان تختاره",
    toolsItemCompressFolder: "ضغط المجلد إلى ZIP…",
    toolsItemCompressFolderTip: "ضغط المجلد الحالي إلى .zip يُخزن بجواره أو في أي مكان تختاره",
    toolsSectionAnalysisLibrary: "التحليل والمكتبة",
    toolsItemCodeAnalysis: "تحليل الكود",
    toolsItemCodeAnalysisTip: "رسم التبعيات ومختبر التعابير النمطية ومصفاة الدفاتر ومقارنة الملفات",
    toolsItemRunDiff: "الخط الزمني لفروق التشغيل…",
    toolsItemRunDiffTip: "آخر N تشغيلات للملف المفتوح جنبًا إلى جنب — فروق stdout والأشكال والتوقيت، والانحدارات تظهر لحظة حدوثها",
    toolsItemSmartPaste: "لصق ذكي…",
    toolsItemSmartPasteTip: "تحويل الحافظة إلى ما يريده السكربت — CSV إلى قيمة DataFrame حرفية، وJSON إلى dict، ورابط إلى تعليق استشهاد (يُقترح تلقائيًا عند اللصق أيضًا)",
    toolsItemRegexLab: "مختبر التعابير النمطية…",
    toolsItemRegexLabTip: "مختبر التعابير النمطية — إبراز مجموعات المطابقة حيًّا مقابل المحتوى أو التحديد الحالي ونسخ مقطع re المكافئ في بايثون",
    toolsItemDependencyGraph: "رسم التبعيات…",
    toolsItemDependencyGraphTip: "رسم التبعيات — خريطة تفاعلية قائمة على العقد لواردات ملفات هذا المشروع وتبعيات وحداته",
    toolsItemNotebookRefinery: "مصفاة الدفتر ⇄ السكربت…",
    toolsItemNotebookRefineryTip: "مصفاة الدفتر ⇄ السكربت — حوّل الدفاتر إلى سكربتات مقسّمة (خلايا markdown كنصوص توثيق) والسكربتات إلى دفاتر",
    toolsItemCompareFiles: "مقارنة ملفين…",
    toolsItemCompareFilesTip: "مقارنة أي ملفين جنبًا إلى جنب (فرق أسطر بعلامات +/-)",
    toolsItemCancelCompare: "إلغاء المقارنة",
    toolsItemCancelCompareTip: "إغلاق كل حوارات المقارنة المفتوحة (ملفات / حافظة / مجلدات)",
    toolsItemSnippetsLibrary: "المقاطع والمكتبة",
    toolsItemSnippetsLibraryTip: "لوحة المقاطع ومدير المقاطع وقاموس المشروع",
    toolsItemSnippets: "المقاطع…",
    toolsItemSnippetsTip: "فتح لوحة المقاطع (Ctrl+/) — إدراج مقاطع كود قابلة لإعادة الاستخدام",
    toolsItemSnippetManager: "مدير المقاطع…",
    toolsItemSnippetManagerTip: "إدارة مكتبة المقاطع — إعادة تسمية وتحرير وحذف واستيراد / تصدير حزم وسوق المجتمع والمزامنة المشفّرة ومحوّل المقاطع إلى إضافات",
    toolsItemProjectDictionary: "قاموس المشروع…",
    toolsItemProjectDictionaryTip: "إدارة قاموس المشروع (.praxam/spell-ignore.json) — إضافة أو إزالة أو مسح الكلمات التي يتجاهلها التدقيق الإملائي",
    toolsSectionWorkbenches: "مناضد العمل",
    toolsItemWorkbenchesTip: "منضدة SQL وعميل API والمحرر السداسي ومناضد بايثون",
    toolsItemDuckdb: "منضدة DuckDB…",
    toolsItemDuckdbTip: "منضدة SQL فوق الملفات التحليلية — استعلم عن .parquet / .csv / .feather بـ SQL كامل (دوال نوافذ ووصلات) وصدّر شبكة النتائج. عند نشاط أحد تلك الملفات تستهدفه؛ وإلا تفتح منتقيًا يعرض كل ملف تحليلي في المشروع",
    toolsItemApiClient: "عميل API (.http)…",
    toolsItemApiClientTip: "عميل REST كامل — يفتح مسودة .http في الذاكرة بلا عنوان (لا يكتب على القرص أبدًا)؛ حفظ باسم (Ctrl/Cmd+S) يختار الوجهة. يعمل بالكامل كلما كان ملف .http/.rest مفتوحًا",
    toolsItemHexEditor: "المحرر السداسي…",
    toolsItemHexEditorTip: "فاحص ثنائيات — أعمدة سداسية عشرية + ASCII وتنقل بالإزاحات وبحث وتحرير بايتات في المكان بحراسة",
    toolsItemAstExplorer: "مستكشف AST…",
    toolsItemAstExplorerTip: "لوحة جانبية بشجرة الصياغة المجردة للملف — عقد قابلة للطي بأمداد أسطر؛ انقر عقدة لإبراز نطاق مصدرها بدقة (ملفات بايثون)",
    toolsItemBytecodeInspector: "فاحص الشفرة البايتية…",
    toolsItemBytecodeInspectorTip: "شاهد ما ينفّذه CPython فعلًا — خرج dis موازٍ للمصدر، مع وضع فروق بعد التحرير (ملفات بايثون)",
    toolsItemDocstringStudio: "استوديو نصوص التوثيق…",
    toolsItemDocstringStudioTip: "توليد أو إصلاح نصوص التوثيق (Google / NumPy / Sphinx) مع إثراء بالذكاء — مع تقرير تغطية نصوص توثيق على مستوى المشروع (ملفات بايثون)",
    toolsItemCodeSmells: "كاشف روائح الكود…",
    toolsItemCodeSmellsTip: "فحص استكشافي للملف النشط — ملفات ضخمة ودوال طويلة وتداخل عميق وقوائم معاملات طويلة وأرقام سحرية؛ انقر صفًا للانتقال إلى سطره",
    toolsItemTaskRunner: "لوحة مشغّل المهام…",
    toolsItemTaskRunnerTip: "سكربتات npm وأهداف Makefile / justfile ومهام pyproject المكتشفة تلقائيًا — تشغيل بنقرة واحدة ومفضلات مثبتة وقنوات خرج لكل مهمة",
    toolsItemSchemaDesigner: "مصمّم المخططات…",
    toolsItemSchemaDesignerTip: "لوحة ER بالسحب والإفلات — بطاقات جداول بأعمدة معمّتها وشارات PK/FK/UNIQUE، اسحب عمودًا فوق آخر لرسم مفتاح أجنبي، لهجتا SQLite / DuckDB مع استيراد وتصدير DDL",
    toolsItemAnonymizeData: "إخفاء بيانات الهوية…",
    toolsItemAnonymizeDataTip: "الصق أو ارفع ملف CSV / تفريغ SQL — أعمدة PII المكتشفة تحصل على استراتيجيات إخفاء لكل عمود (حجب / تجزئة / خلط / تزييف) مع معاينة حية وتصدير مجهّل",
    toolsItemVectorStore: "مستودع المتجهات…",
    toolsItemVectorStoreTip: "بحث دلالي في المقتطفات يتجاوز تذكّر الأسماء — فهرسة دوال المشروع وأصنافه ومقاطعه النصية في مستودع متجهات محلي (دون اتصال، أو عبر نقطة نهاية التضمينات للمزوّد المُعد)، ثم البحث بالمعنى مع درجات تشابه والانتقال إلى النتائج",
    toolsSectionUtilities: "أدوات مساعدة",
    toolsItemEnvironment: "البيئة",
    toolsItemEnvironmentTip: "مدير التبعيات وسجل التشغيل وصندوق أدوات المطوّر وقائمة الانتقال",
    toolsItemProjectHealth: "صحة المشروع…",
    toolsItemProjectHealthTip: "نظرة واحدة على حالة المشروع — تغطية الاختبارات وكثافة TODO وقِدم التبعيات، بتقييم محلي عند الطلب",
    toolsItemDependencyManager: "مدير التبعيات…",
    toolsItemDependencyManagerTip: "الحزم المثبتة للبيئة المختارة — افحص المتقادم وحدّث أو أزل أي حزمة وثبّت جديدة وثبّت requirements.txt",
    toolsItemRunHistory: "سجل التشغيل…",
    toolsItemRunHistoryTip: "فتح درج سجل التشغيل (⌘⇧H) — اعرض التشغيلات السابقة وأعد فتحها",
    toolsItemDevToolbox: "صندوق أدوات المطوّر…",
    toolsItemDevToolboxTip: "صندوق أدوات مطوّر دون اتصال — محولات ومرمّزات وتجزئات وUUID ووقت ولون وcron وتعابير نمطية وفروق وescape وfaker",
    toolsItemJumpTo: "الانتقال إلى…",
    toolsItemJumpToTip: "الانتقال — التبويبات المثبتة والمفضلات والملفات والمجلدات الحديثة وآخر التشغيلات في طبقة واحدة (⌘⇧J)",
    toolsItemAppearanceAccess: "الهيئة والإتاحة",
    toolsItemAppearanceAccessTip: "خيارات الإتاحة ومنتقي سمة الواجهة",
    toolsItemAccessibility: "الإتاحة",
    toolsItemAccessibilityTip: "خيارات الإتاحة — تباين عالٍ وحجم خط وقارئ شاشة وحركة وغيرها",
    toolsItemHighContrast: "وضع التباين العالي",
    toolsItemHighContrastTip: "تبديل سمة الألوان عالية التباين",
    toolsItemLargeText: "وضع النص الكبير (125%)",
    toolsItemLargeTextTip: "تبديل حجم نص الواجهة إلى 125% لسهولة القراءة",
    toolsItemIncreaseFontTip: "رفع خط عارض الكود بمقدار 1px",
    toolsItemDecreaseFontTip: "خفض خط عارض الكود بمقدار 1px",
    toolsItemDyslexiaFriendly: "وضع ملاءم عُسر القراءة",
    toolsItemDyslexiaFriendlyTip: "استخدام تباعد أحرف وارتفاع أسطر أوسع + مجموعة خطوط Atkinson Hyperlegible",
    toolsItemColorBlind: "لوحة عمى الألوان الآمنة",
    toolsItemColorBlindTip: "تدوير لوحة عمى الألوان: إيقاف، آمنة للأخضر/الأحمر (أزرق/برتقالي)، ثم آمنة للأزرق/الأصفر (أخضر داكن/أرجواني)",
    toolsItemScreenReader: "وضع قارئ الشاشة",
    toolsItemScreenReaderTip: "إضافة تسميات ARIA إضافية + تلميحات لوحة المفاتيح لمستخدمي قارئ الشاشة",
    toolsItemReduceMotion: "تقليل الحركة",
    toolsItemReduceMotionTip: "تعطيل الحركات والانتقالات",
    toolsItemEnhancedFocus: "حلقات تركيز معززة",
    toolsItemEnhancedFocusTip: "حلقات تركيز أسمك للتنقل بلوحة المفاتيح",
    toolsItemWrapTab: "التفاف التنقل بالجدولة",
    toolsItemWrapTabTip: "يلتف Tab من آخر عنصر قابل للتركيز إلى أوله",
    toolsItemAlwaysShowShortcuts: "إظهار تلميحات الاختصارات دائمًا",
    toolsItemAlwaysShowShortcutsTip: "إظهار تلميحات اختصارات لوحة المفاتيح بجانب كل عنصر قائمة / زر له اختصار",
    toolsItemStickyCursor: "مؤشر إدراج لاصق",
    toolsItemStickyCursorTip: "إبقاء مؤشر إدراج مرئي على السطر النشط حتى دون تركيز",
    toolsItemShowWhitespace: "إظهار محارف الفراغ",
    toolsItemShowWhitespaceTip: "إظهار الفراغ الزائد وفروق الجدولة/المسافات في عارض الكود",
    toolsItemHighlightLineTip: "رسم خلفية خفيفة على السطر تحت الفأرة / المؤشر",
    toolsItemOpenFullSettings: "فتح الإعدادات الكاملة…",
    toolsItemOpenFullSettingsTip: "فتح حوار الإعدادات الكامل (⌘,)",
    toolsItemInterfaceTheme: "سمة الواجهة",
    toolsItemInterfaceThemeTip: "اختر سمة الواجهة — Light، Dark، One Dark، Monokai، Dracula، Nord، Gruvbox، Solarized، Tokyo Night، Rosé Pine، Catppuccin، GitHub، Ayu، Kanagawa، Sepia، High Contrast…",
    // Git menu (menu-bar.tsx Git ▸)
    gitItemTriggerTip: "قائمة جِت — التسليم، السجل، الفروع، الفروق",
    gitItemNoRepoNotice: "لم يُكتشف مستودع git — الإجراءات أدناه تحتاج واحدًا. افتح مشروعًا داخل مستودع (أو نفّذ git init في مجلد السكربتات)؛ تُفعَّل لحظة العثور على مستودع.",
    gitSectionRepository: "المستودع",
    gitItemCommit: "تسليم…",
    gitItemCommitTip: "تهيئة الملفات المعدلة وتسليمها — يفتح حوار التسليم برسالة + قائمة ملفات",
    gitItemCommitDisabledTip: "يحتاج مستودع git — يفتح متى كان المشروع داخل مستودع (نفّذ git init أو افتح مشروع مستودع)",
    gitItemCommitHistory: "سجل التسليمات…",
    gitItemCommitHistoryTip: "تصفّح سجل التسليمات — رسالة كل تسليم وملفاته المتغيرة وفرقه الكامل",
    gitItemCommitHistoryDisabledTip: "يحتاج مستودع git — يفتح متصفح السجل متى اكتُشف واحد",
    gitItemGraphView: "عرض الرسم البياني…",
    gitItemGraphViewTip: "المستودع كرسم DAG مرئي — مسارات الفروع وتشعبات الدمج وشارات المراجع وكومة المخبآت؛ انقر تسليمًا لرسالته وملفاته ورقعته",
    gitItemGraphViewDisabledTip: "يحتاج مستودع git — الرسم يعرض سجل المستودع",
    gitItemBranches: "الفروع…",
    gitItemBranchesTip: "عرض / إنشاء / سحب / حذف الفروع",
    gitItemBranchesDisabledTip: "يحتاج مستودع git — الفروع توجد داخله فقط",
    gitItemStashes: "المخبآت…",
    gitItemStashesTip: "كومة المخبآت — دفع أو إخراج أو تطبيق أو إسقاط المخبآت مع معاينة الفرق",
    gitItemStashesDisabledTip: "يحتاج مستودع git — المخبآت تقيم في المستودع",
    gitItemViewChanges: "عرض التغييرات…",
    gitItemViewChangesTip: "فتح تبويب فرق جِت — فرق جانبي لكل ملف معدل",
    gitItemViewChangesDisabledTip: "يحتاج مستودع git — تبويب الفروق يعرض الملفات المعدلة في المستودع",
    gitItemAiReview: "مراجعة التغييرات بالذكاء…",
    gitItemAiReviewTip: "فحص فرق العمل جزءًا بجزء وترك تعليقات ذكاء داخلية (خطر خلل، أسلوب، اختبار مفقود) مع إصلاح بنقرة واحدة",
    gitItemAiReviewNoRepoTip: "يحتاج مستودع git — المراجعة تفحص فرق العمل في المستودع",
    gitItemAiReviewNoChangesTip: "يعمل عندما تكون هناك ملفات معدلة لمراجعتها — حرّر ملفًا أولًا",
    gitItemMergeEditor: "الحل في محرر الدمج…",
    gitItemMergeEditorTip: "حل علامات التعارض في هذا الملف في محرر الدمج الثلاثي (أعمدة لنا / الأساس / لهم، وقبول لكل جزء)",
    gitItemMergeEditorDisabledTip: "يحتاج مستودع git — علامات التعارض تأتي من دمج داخله",
    gitSectionCompare: "المقارنة",
    gitItemNoRepoStatus: "لا مستودع — إجراءات إدارة الإصدارات معطلة",
    gitItemCleanStatus: "شجرة العمل نظيفة",
    gitItemModifiedSuffix: "معدَّل",
    gitItemDirtyStatusOne: "ملف واحد بتغييرات غير مُسلَّمة",
    gitItemDirtyStatusMany: "{n} ملفات بتغييرات غير مُسلَّمة",
    // Focus menu (menu-bar.tsx Focus ▸)
    focusItemTriggerTip: "قائمة التركيز — مؤقتات التركيز، الأصوات المحيطة، الاستراحات وإحصاءات الدراسة",
    focusSectionArm: "جهّز جلسة (تبدأ بنقرتك)",
    focusItemPomodoro: "بومودورو 25/5",
    focusItemPomodoroTip: "تقنية بومودورو الكلاسيكية — 25 دقيقة تركيز و5 دقائق استراحات قصيرة. تُهيّئ الجلسة: الساعة تنتظر نقرتك على ابدأ.",
    focusItemRule5217: "قاعدة 52 / 17",
    focusItemRule5217Tip: "قاعدة 52/17 (دراسة إنتاجية DeskTime) — 52 دقيقة تركيز و17 دقيقة استراحات. تُهيّئ الجلسة — اضغط ابدأ في الأداة ليبدأ العد.",
    focusItemDeepWork: "عمل عميق 90",
    focusItemDeepWorkTip: "دورة عمل عميق واحدة مدتها 90 دقيقة تليها استراحة استشفاء مدتها 20 دقيقة. تُهيّئ الجلسة — اضغط ابدأ ليبدأ العد.",
    focusItemCustomSession: "جلسة مخصصة",
    focusItemCustomSessionTip: "جهّز جلسة بمددك المخصصة (الإعدادات ← التركيز، أو إعدادات التركيز… أدناه) — العد التنازلي ينتظر ابدأ.",
    focusItemCustomSessionTitleTip: "جهّز جلسة بمددك المخصصة (اضبطها في إعدادات التركيز… أدناه) — العد التنازلي ينتظر ابدأ",
    focusSectionControl: "التحكم بالجلسة",
    focusSectionAmbient: "أصوات محيطة (لا حاجة لمؤيت)",
    focusItemAmbientOn: "الأصوات المحيطة مفعّلة",
    focusItemAmbientOff: "الأصوات المحيطة متوقفة",
    focusItemAmbientToggleTip: "تبديل مزج الأصوات المحيطة — يعمل مع مؤقت أو بدونه",
    focusItemAmbientToggleTipCard: "تشغيل مزج الأصوات المحيطة كاملًا أو إيقافه — مستقل تمامًا عن مؤقت التركيز. عند فراغ المزج يبدأ مطر خفيف افتراضيًا.",
    focusItemAmbientMixer: "خالط الأصوات المحيطة…",
    focusItemAmbientMixerTip: "فتح خالط الأصوات المحيطة — امزج أي تركيبة من أصوات {count} مع منزلقات صوت لكل مقطع (لا حاجة لمؤقت)",
    focusItemAmbientMixerTipCard: "فتح خالط الأصوات المحيطة — كل أصوات {count} في لوحة واحدة قابلة للسحب: بدّل أي تركيبة واسحب منزلقات الصوت لكل مقطع واضبط الصوت الرئيسي أو اختر مزجة بنقرة واحدة (مقهى ممطر، غابة عميقة، …). لا حاجة لمؤقت، ولا شيء آخر يُحجب أثناء فتحه.",
    focusSectionStats: "المؤقت والإحصاءات",
    focusItemShowFloatingTimer: "إظهار المؤقت العائم",
    focusItemShowFloatingTimerTip: "إظهار المؤقت العائم القابل للسحب (يبقى فوق البيئة أثناء عملك)",
    focusItemShowFloatingTimerTipCard: "إظهار المؤقت العائم القابل للسحب — يبقى فوق البيئة أثناء عملك.",
    focusItemHideFloatingTimer: "إخفاء المؤقت العائم",
    focusItemHideFloatingTimerTip: "إخفاء المؤقت العائم (تستمر الجلسات في العمل)",
    focusItemHideFloatingTimerTipCard: "إخفاء المؤقت العائم — تستمر الجلسات في الخلفية.",
    focusItemFocusSettings: "إعدادات التركيز…",
    focusItemFocusSettingsTip: "مدد التركيز / الاستراحة والبدء التلقائي والنغمة وعنوان العمل (لخالط الأصوات المحيطة نافذته الخاصة أعلاه)",
    focusItemFocusSettingsTipCard: "فتح أداة التركيز العائمة على صفحة إعداداتها — مدد التركيز/الاستراحة والسلسلة التلقائية والنغمة ووضع الزن والهدف اليومي.",
    focusItemStudyStatistics: "إحصاءات الدراسة…",
    focusItemStudyStatisticsTip: "كتل تركيز اليوم ودقائقها وسلسلة الأيام والإجماليات الكلية",
    focusItemStudyStatisticsTipCard: "كتل تركيز اليوم ودقائقها وسلسلة الأيام والإجماليات الكلية.",
    focusItemStartCountdown: "بدء العد التنازلي",
    focusItemStartPauseResume: "ابدأ · أوقف مؤقتًا · استأنف",
    focusItemSkipPhase: "تخطي المرحلة",
    focusItemStopSession: "إيقاف الجلسة",
    focusItemLiveBadge: "جارٍ",
    focusItemHeldBadge: "معلَّق",
    focusItemInMixSuffix: "في المزج",
    focusItemOnSuffix: "يعمل",
    // Examples menu (menu-bar.tsx Examples ▸)
    examplesItemTriggerTip: "قائمة الأمثلة — إنشاء ملفات أمثلة جاهزة للتشغيل (بايثون، Markdown، نص، …)",
    examplesSectionBrowse: "تصفّح حسب اللغة",
    examplesItemFooter: "تُنشأ في المجلد المحدد · الأسماء تتبع أسلوب التسمية لديك",
    examplesItemCreatedSuffix: "تُنشأ في المجلد المحدد وتنسَّق وفق الإعدادات ← المحرر ← أسلوب التسمية.",
    // Help menu (menu-bar.tsx Help ▸)
    helpItemTriggerTip: "قائمة المساعدة — الاختصارات والمدرّب والدليل التعليمي والتثبيت وحول وGitHub",
    helpSectionGettingStarted: "البدء",
    helpItemShortcuts: "اختصارات لوحة المفاتيح…",
    helpItemShortcutsTip: "فتح حوار مرجع اختصارات لوحة المفاتيح",
    helpItemShortcutTrainer: "مدرّب الاختصارات…",
    helpItemShortcutTrainerTip: "تصفّح اختصارات لوحة المفاتيح وتدرّب عليها (اضغط المجموعة واحصل على تغذية راجعة فورية)",
    helpItemTutorial: "إظهار الدليل التعليمي…",
    helpItemTutorialTip: "إعادة عرض جولة الدليل التعليمي عند أول تشغيل (5 خطوات)",
    helpItemInstallApp: "التثبيت كتطبيق…",
    helpItemInstallAppTip: "تثبيت براكسام كتطبيق مستقل (نافذة خاصة وإدخال شريط مهام خاص ويعمل دون اتصال). يحتاج متصفحًا من عائلة Chromium — لنافذة سطح مكتب على أي متصفح استخدم: bun run desktop",
    helpItemCheckUpdates: "التحقق من التحديثات…",
    helpItemEnvDoctor: "طبيب البيئة…",
    helpItemEnvDoctorTip: "فحص محلي لعدة python3 وgit وnode وdocker وbun وcurl وmake — يكتشف ويقترح أوامر الإصلاح لكل نظام تشغيل ولا يثبّت شيئًا بنفسه",
    helpItemWorkspaceStats: "إحصاءات مساحة العمل…",
    helpItemWorkspaceStatsTip: "لوحة محلية فقط لنشاطك البرمجي (اللغات، الأسطر، مرات التشغيل، تفاعلات الذكاء الاصطناعي) — تُخزّن على هذا الجهاز ولا تُرفع أبدًا",
    helpItemCheckUpdatesTip: "التحقق من إصدارات GitHub عن إصدار أحدث من براكسام (الوتيرة قابلة للضبط في الإعدادات ← المتقدم)",
    helpSectionAbout: "حول",
    helpItemAboutAuthor: "حول المؤلف…",
    helpItemAboutAuthorTip: "حول مؤلف براكسام — حسام مجدي بلحة",
    helpItemViewOnGithub: "العرض على GitHub",
    helpItemViewOnGithubTip: "فتح مستودع GitHub للمشروع في تبويب متصفح خارجي (noopener + noreferrer — لا يُدمج أي محتوى داخل التطبيق)",
    helpItemReadTheDocs: "اقرأ التوثيق",
    helpItemReadTheDocsTip: "فتح موقع التوثيق الكامل في تبويب متصفح خارجي (noopener + noreferrer — لا يُدمج أي محتوى داخل التطبيق)",
    helpItemSupportProject: "ادعم المشروع ☕",
    helpItemSupportProjectTip: "فتح صفحة القهوة الاختيارية في تبويب متصفح خارجي — غير مطلوبة أبدًا ومقدّرة دائمًا",
    helpItemSupportQr: "رمز QR للدعم (امسحه بالهاتف)",
    helpItemSupportQrTip: "فتح نافذة رمز QR للقهوة — امسحه بكاميرا الهاتف للوصول إلى صفحة الدعم؛ النافذة محلية ولا يُدمج أي محتوى",
    // Workspace trust dialog (workspace-trust-dialog.tsx)
    trustTitle: "هل تثق بالملفات في مساحة العمل هذه؟",
    trustBody: "يمكن لـ {root} تشغيل الأكواد وتثبيت الحزم وبدء الطرفيات على هذا الجهاز.",
    trustCurrentProject: "المشروع الحالي",
    trustRestrictedMode: "الوضع المقيّد (افتراضي)",
    trustRestrictedBody: "يظل التشغيل والتنقيح ونواة طرفية بايثون وتثبيت الحزم محجوبة، بينما يبقى التحرير والتصفح و«جِت» متاحة بالكامل.",
    trustFullExecution: "ثقة — تنفيذ كامل",
    trustFullBody: "يفتح كل أسطح التنفيذ لمساحة العمل هذه فقط. يمكنك مراجعة القرار أو إعادة تعيينه لاحقًا (الإعدادات ← ثقة مساحة العمل).",
    trustKeepRestricted: "ابقِ التقييد",
    trustWorkspace: "ثِق بمساحة العمل",
    trustRestoredNotice: "استُعيدت ثقة مساحة العمل من هوية هذا المشروع.",
    trustRecentDecisions: "قرارات حديثة",
    trustLogTrusted: "موثوق",
    trustLogRestricted: "مقيَّد",
    trustLogDismissed: "مؤجَّل",
    trustDialogAria: "ثقة مساحة العمل",
};

export const LANGUAGES: Record<Language, { label: string; strings: ChromeStrings }> = {
    en: {label: "English", strings: EN},
    ar: {label: "العربية (Arabic)", strings: AR},
};

export function isSupportedLanguage(v: unknown): v is Language {
    return v === "en" || v === "ar";
}

/** Right-to-left languages need the app shell mirrored. */
export function isRTL(lang: Language): boolean {
    return lang === "ar";
}

const STORAGE_KEY = "praxam.language";

/** Read the persisted language (client only; "en" default + fallback). */
export function loadLanguage(): Language {
    if (typeof window === "undefined") return "en";
    try {
        const v = window.localStorage.getItem(STORAGE_KEY);
        return isSupportedLanguage(v) ? v : "en";
    } catch {
        return "en";
    }
}

export function saveLanguage(lang: Language): void {
    try {
        window.localStorage.setItem(STORAGE_KEY, lang);
    } catch {
        /* storage — non-fatal */
    }
}

/** The translator — call with the language you already have in state:
 *    const { t } = useChromeLanguage;
 *    <span>{t("menuFile")}</span>
 * English is the fallback for missing keys in future dictionaries.
 */
export function translator(lang: Language): (key: keyof ChromeStrings) => string {
    const dict = LANGUAGES[lang]?.strings ?? EN;
    return (key) => dict[key] ?? EN[key];
}
