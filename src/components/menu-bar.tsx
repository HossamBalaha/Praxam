"use client";

import * as React from "react";
import {useMiddleMousePan} from "@/lib/middle-pan";
import {useMenubarMirror, useSubmenuMirror} from "@/lib/use-menubar-mirror";
import {
    Accessibility,
    Activity,
    AlignLeft,
    Archive,
    ArrowDownAZ,
    ArrowRightLeft,
    ArrowUpDown,
    AudioWaveform,
    Award,
    BarChart3,
    Bell,
    BellOff,
    Binary,
    Boxes,
    Bookmark,
    BookmarkPlus,
    BookOpen,
    Bot,
    Braces,
    Brain,
    Bug,
    CalendarClock,
    Camera,
    Check,
    ChevronDown,
    ChevronLeft,
    ChevronRight,
    ChevronUp,
    ClipboardList,
    ClipboardPaste,
    Clock3,
    Code2,
    CodeXml,
    Coffee,
    Columns2,
    Command,
    Contrast,
    Container,
    Copy,
    CopyMinus,
    CornerDownLeft,
    Cpu,
    Crosshair,
    Database,
    Database as DatabaseIcon,
    Download,
    Eraser,
    Expand,
    ExternalLink,
    Eye,
    EyeOff,
    FileClock,
    FileCode,
    FileCode2,
    FileMinus,
    FileOutput,
    FilePlus,
    FileSearch,
    FileText,
    Fingerprint,
    FlaskConical,
    Focus,
    FolderOpen,
    FolderPlus,
    FolderSearch,
    FoldVertical,
    FunctionSquare,
    Gauge,
    GitBranch,
    GitCompareArrows,
    GitCommitHorizontal,
    Github,
    GitMerge,
    Globe,
    GraduationCap,
    Hash,
    HelpCircle,
    Rocket,
    Highlighter,
    History,
    Image as ImageIcon,
    IndentIncrease,
    Keyboard,
    Layers,
    LayoutGrid,
    Library,
    Link2,
    ListChecks,
    ListOrdered,
    ListTree,
    ListVideo,
    Loader2,
    Linkedin,
    Mail,
    MapPin,
    Maximize2,
    Stethoscope,
    TabletSmartphone,
    Merge,
    Monitor,
    Moon,
    MousePointerSquareDashed,
    MoveHorizontal,
    Package,
    Palette as PaletteIcon,
    Palette,
    PanelBottom,
    Pause as PauseIcon,
    Pin,
    Play,
    Redo2,
    RefreshCw,
    Replace,
    RotateCcw,
    Regex,
    Network,
    ArrowLeftRight,
    Save,
    ScanSearch,
    Scissors,
    Search,
    Settings as SettingsIcon,
    Shield,
    Shuffle,
    Sidebar as SidebarIcon,
    Sigma,
    SkipForward,
    Space,
    Sparkles,
    SpellCheck2,
    Square,
    SquareSigma,
    SquareTerminal,
    SquareX,
    QrCode,
    Sun,
    Table,
    Terminal,
    TerminalSquare,
    TextSelect,
    Timer as TimerIcon,
    Type,
    Undo2,
    UnfoldVertical,
    Upload,
    UserRound,
    Volume2,
    VolumeX,
    Wand2,
    Workflow,
    WrapText,
    XCircle,
    Zap,
    ZoomIn,
    ZoomOut,
} from "lucide-react";
import type {FileExample} from "@/lib/examples";
import {loadSettings} from "@/lib/settings";
// the ~5 MB example library is now a lazy dynamic chunk
// (src/hooks/use-examples.ts) — see the hook's header comment.
import {useExamples} from "@/hooks/use-examples";
import {
    Menubar,
    MenubarCheckboxItem,
    MenubarContent,
    MenubarItem,
    MenubarLabel,
    MenubarMenu,
    MenubarSeparator,
    MenubarSub,
    MenubarSubContent,
    MenubarSubTrigger,
    MenubarTrigger,
} from "@/components/ui/menubar";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,} from "@/components/ui/dialog";
import {cn} from "@/lib/utils";
import {exportCapabilitiesForKind} from "@/lib/export-events";
import {capabilitiesForKind, capabilityHint} from "@/lib/file-capabilities";
import {useTheme} from "next-themes";
import {useToast} from "@/hooks/use-toast";
import {askExternalAi} from "@/components/ask-ai-button";
import {ExtensionsMenu} from "@/components/extensions-menu";
import {CollaborateMenu} from "@/components/collaborate-menu";
import {RecentProjectsMenu} from "@/components/recent-projects-menu";
// The PLATFORM dialogs the Terminal menu and Tools ▸ Code Analysis
// open — mounted HERE (the same in-bar pattern as AboutAuthorDialog)
// so the menu items need no page-level wiring: the CI log visualizer
// (offline paste/drop), the Docker container manager and the SSH
// remote workbench.
import {CiVisualizerDialog} from "@/components/ci-visualizer-dialog";
import {DockerPanel} from "@/components/docker-panel";
import {SshDialog} from "@/components/ssh-dialog";
// The Tools ▸ Workbenches data workbenches this bar owns — the Schema
// Designer ER canvas and the Anonymize Data PII masker (same in-bar
// mount pattern as the three platform dialogs above).
import {SchemaDesignerDialog} from "@/components/schema-designer";
import {AnonymizeDialog} from "@/components/anonymize-dialog";
// The Vector Store workbench — the semantic snippet search over the
// project's embedded corpus (same in-bar mount pattern as above).
import {VectorStoreDialog} from "@/components/vector-store-dialog";
import {Tooltip, TooltipContent, TooltipTrigger,} from "@/components/ui/tooltip";
import {AMBIENT_TRACK_COUNT, toggleAmbient, useAmbientState,} from "@/lib/ambient";
import {formatFocusRemaining, useFocusTimerState,} from "@/lib/focus-state";
import {loadCustomShortcuts, SHORTCUT_GROUPS,} from "@/lib/shortcuts";
import {useChromeLanguage} from "@/lib/i18n-react";
// the Window menu's named layout presets + cycler.
import {LAYOUT_PRESETS} from "@/lib/layout-presets";
import {UI_THEMES, uiThemeById} from "@/lib/ui-themes";
// the ONE shared Developer-Toolbox icon map (toolbox/toolbox-icons.tsx)
// — the Tools / Data menu items, the top-bar wrench button and the
// dialog itself all look icons up there, so a category (and the
// toolbox entity) can never show two different glyphs.
import {TOOLBOX_ICON as ToolboxIcon,} from "@/components/toolbox/toolbox-icons";

// the Converters category glyph — the Data ▸ Convert Formats… entry
// opens the Converters category, so it carries that category's icon.

/** Tooltip wrapper for menu items — a styled, fast-appearing tooltip
 * (250 ms) on hover, so EVERY option explains itself. Used across
 * menus (native title tooltips are kept
 * as the accessible fallback).
 *
 * ── TOOLTIP TOGGLE (Settings → Nav → "Menu tooltips") ──
 * While the setting is off the wrapper renders its child bare — no
 * styled card — and the pointerover interception below also suppresses
 * the native title fallbacks (bar AND portaled popovers), so BOTH hover
 * tooltip layers switch off together. The context itself is shared
 * with ui/menubar.tsx (src/lib/menu-tooltips.ts) so the deep menu
 * items follow the same toggle. */
import {MenuTooltipsContext} from "@/lib/menu-tooltips";

/* ── MIRRORED SUBMENU (the "everything must be mirrored" layer — the
 *  remote-desktop round): a MenubarSub whose open state rides the
 *  shared open-sub CHAIN store (lib/use-menubar-mirror.ts). LOCAL
 *  hover-opens, hover-switches and closes broadcast the full open
 *  chain so every connected window — the website, the desktop app,
 *  whatever is in the room — sees the drill-down live; remote applies
 *  write the store directly (Radix never calls onOpenChange for
 *  programmatic changes, so there is no echo loop). `value` is the
 *  GLOBALLY-unique wire id — one per submenu, nested chains included. */
function MirroredSub({
                         value,
                         ...props
                     }: React.ComponentProps<typeof MenubarSub> & {value: string}) {
    const {open, onOpenChange} = useSubmenuMirror(value);
    return <MenubarSub open={open} onOpenChange={onOpenChange} {...props} />;
}

function Tip({
                 tip,
                 side = "right",
                 children,
             }: {
    tip: string;
    side?: "top" | "right" | "bottom" | "left";
    children: React.ReactElement;
}) {
    const tooltipsEnabled = React.useContext(MenuTooltipsContext);
    if (!tooltipsEnabled) {
        return children;
    }
    return (
        <Tooltip delayDuration={250}>
            <TooltipTrigger asChild>{children}</TooltipTrigger>
            <TooltipContent side={side} sideOffset={4} className="max-w-[280px] text-xs leading-relaxed">
                {tip}
            </TooltipContent>
        </Tooltip>
    );
}

/** A single top-level menu in the bar (File / Edit / View / Run / Help). */
interface MenuBarProps {
    // ─── File menu ─────────────────────────────────────────────────
    onNewFolder?: () => void;
    onNewFile?: () => void;
    /** Create a ready-made example file (Examples menu) into the
     *  selected folder (or the first folder). Receives the example id
     *  from src/lib/examples.ts. */
    onCreateExample?: (exampleId: string) => void;
    onUploadZip?: () => void;
    /** File ▸ Open from GitHub URL… — shallow-imports a repo / gist
     *  into the workspace (the OpenFromUrlDialog). */
    onOpenFromUrl?: () => void;
    /** File ▸ Publish Snapshot Link — encodes the current workspace
     *  into a shareable URL hash that boots Praxam preloaded. */
    onPublishSnapshot?: () => void;
    onSave?: () => void;
    onSaveAll?: () => void;
    /** close every open editor tab — the workspace then
     *  renders as a solid blank area until another file is opened
     *  (the desktop editor's File → Close All Editors). */
    onCloseAllEditors?: () => void;
    /** close every PROJECT (File ▸ Close All Projects): unload the
     *  active project server-side and return the whole workspace to
     *  the clean start screen — the Explorer landing state and the
     *  guided welcome card — until a project is opened again. */
    onCloseAllProjects?: () => void;
    onDownload?: () => void;
    onOpenSettings?: (tab?: string) => void;
    // Project switcher (moved here from the Explorer sidebar)
    projects?: { name: string; path: string; scriptCount: number }[];
    activeProject?: string;
    onSelectProject?: (projectPath: string) => void;
    onCreateProject?: () => void;
    /** Opens the FolderPickerDialog — browse the projects directory
     *  tree and open any folder in it as the active project. */
    onBrowseProjectFolder?: () => void;
    /** File ▸ Recent Projects — the MRU of projects Praxam itself
     *  opened (select / create / upload / deep link / restore), newest
     *  first, at most 10; distinct from the registered list. */
    recentProjects?: { path: string; name: string; at: number }[];
    /** Forget the recent-projects list (Recent Projects ▸ Clear). */
    onClearRecentProjects?: () => void;
    // ─── Edit menu ─────────────────────────────────────────────────
    onUndo?: () => void;
    onRedo?: () => void;
    /** Edit ▸ Undo History… — opens the visual undo TIMELINE modal
     *  (browse every recorded state, jump to any of them;). */
    onOpenUndoHistory?: () => void;
    /** Edit ▸ Clipboard History… — opens the Win+V-style copy-history
     *  palette (paste any past entry at the caret;). */
    onOpenClipboardHistory?: () => void;
    /** True while the sequenced EditorUndoHistory engine owns Ctrl+Z in
     *  both editors (Edit ▸ "Praxam-Managed Undo History", the default);
     *  false = the user switched to the browser's native undo. */
    undoHistoryManaged?: boolean;
    /** Flip the undo-history mode (writes the editorUndoHistory setting
     *  and broadcasts praxam:settings-saved so both editors re-read it
     *  on the spot). */
    onToggleUndoHistory?: () => void;
    onCut?: () => void;
    onCopy?: () => void;
    onPaste?: () => void;
    onFind?: () => void;
    onReplace?: () => void;
    onFindInFiles?: () => void;
    onFormat?: () => void;
    /** The whole-document format / auto-indent busy flag — "format" =
     *  Format Document in flight, "indent" = Auto-Indent in flight,
     *  null = idle. Both Edit ▸ items show a spinner + disable while
     *  ANY op runs ("when i click auto indent or auto format, then add
     *  spinner and disable them until completion"). */
    formatBusy?: "format" | "indent" | null;
    /** Edit ▸ Organize Imports — ruff's import-block pass (`--select I
     *  --fix`) over the live editor buffer (Python files only; the item
     *  mirrors Format Document's kind gating). */
    onOrganizeImports?: () => void;
    /** re-indent the current file to the configured
     *  style (Settings → Editor → Indentation) — the navbar entry of
     *  the Auto-indent action (also on the editor's + a file's right-click). */
    onAutoIndent?: () => void;
    // ─── View menu ─────────────────────────────────────────────────
    onToggleSidebar?: () => void;
    onToggleBottomPanel?: () => void;
    sidebarVisible?: boolean;
    bottomPanelOpen?: boolean;
    onIncreaseFontSize?: () => void;
    onDecreaseFontSize?: () => void;
    // reset (⌘0) — back to the default code font size.
    onResetFontSize?: () => void;
    onRefresh?: () => void;
    refreshing?: boolean;
    onOpenSearch?: () => void;
    // ─── Goto / IDE menu ───────────────────────────────────────────
    onOpenSymbolPalette?: () => void;
    onOpenLocalHistory?: () => void;
    onToggleDistractionFree?: () => void;
    distractionFree?: boolean;
    /** View ▸ Touch mode — enlarges hit targets and scrollbars for coarse pointers (tablets/phones). */
    onToggleTouchMode?: () => void;
    /** True while touch mode is active — drives the View ▸ checkmark. */
    touchMode?: boolean;
    /** Navigate ▸ Toggle Header / Source (C/C++) — the ⌘⌥O pairing command over the project's file list. */
    onToggleHeaderSource?: () => void;
    /** Help ▸ Environment Doctor… — the local tools health check (nothing installs itself). */
    onOpenEnvDoctor?: () => void;
    /** Help ▸ Workspace stats… — the local-only telemetry dashboard (nothing leaves the device). */
    onOpenWorkspaceStats?: () => void;
    // ─── additions ────────────────────────────────────────
    /** View ▸ Fullscreen — toggles the BROWSER's fullscreen API (plain
     *  F11; ⇧F11 stays distraction-free mode). */
    onToggleFullscreen?: () => void;
    /** View ▸ Terminal panel — opens (or closes) the integrated
     *  terminal tab of the bottom panel (⌘`). */
    onToggleTerminalPanel?: () => void;
    /** True when the terminal tab is frontmost AND the bottom panel is
     *  open — drives the menu item's checkmark. */
    terminalPanelOpen?: boolean;
    /** Navigate ▸ Go to Symbol in Project (⌘T) — project-wide symbol
     *  search across every folder (not just the current file). */
    onOpenProjectSymbols?: () => void;
    /** Command palette (Ctrl+Shift+P) — the extra top-right quick-action
     *  button's handler; the button renders only when its switch flips
     *  on (Settings → Nav → "Top-right quick actions"). */
    onOpenCommandPalette?: () => void;
    /** The ACTIVE interface theme id (lib/ui-themes.ts) — drives the
     *  top-right theme dropdown's checkmark + label. */
    uiTheme?: string;
    /** Switch the interface theme (id from lib/ui-themes.ts) — also
     *  writes the uiTheme setting and flips next-themes' light/dark
     *  class by the theme's family. */
    onSetUiTheme?: (id: string) => void;
    codeFolding?: boolean;
    onToggleCodeFolding?: () => void;
    // ─── Run menu ──────────────────────────────────────────────────
    onRun?: () => void;
    onRunAll?: () => void;
    onStop?: () => void;
    onRunWithCoverage?: () => void;
    onDebug?: () => void;
    /** Run ▸ Run with Tutor View — a Python-Tutor-style step-through
     *  (stack + heap + narration) for the current script. */
    onRunTutorView?: () => void;
    /** Run ▸ Record & Replay… — the time-travel debugger: record an
     *  execution once, then scrub it backward/forward. */
    onRunTimeTravel?: () => void;
    /** Run ▸ Run on Multiple Pythons… — the interpreter matrix runner
     *  (side-by-side outputs + compatibility verdict). */
    onRunMultiPython?: () => void;
    /** Run ▸ Line & Memory Profile… — per-line timing heat + optional
     *  tracemalloc deltas painted into the editor gutter. */
    onRunLineProfile?: () => void;
    // run the current file in the persistent console.
    onRunInConsole?: () => void;
    // Run ▸ browser-notification quick control — the
    // current mode ("off" / "hidden" = only when the IDE tab is not
    // visible / "always") and the cycler. Fully configurable in
    // Settings → Python too (notify-on-failure, permission request).
    runNotifyMode?: "off" | "hidden" | "always";
    onCycleRunNotify?: () => void;
    /** Run ▸ Run queue… — the live executing-runs view. */
    onOpenRunQueue?: () => void;
    /** Run ▸ Scheduled runs… — the interval scheduler. */
    onOpenScheduler?: () => void;
    /** Help ▸ Shortcut trainer — browse + practice. */
    onOpenShortcutTrainer?: () => void;
    canRun?: boolean;
    canStop?: boolean;
    canRunAll?: boolean;
    // ─── AI menu ───────────────────────────────────────────────────
    onOpenAiChat?: () => void;
    onAiExplain?: () => void;
    onAiImprove?: () => void;
    /** External AI endpoints (Settings → AI) — when at least one is
     *  enabled, the AI menu's Explain / Improve items grow a submenu
     *  that can send the question to any of them (the integrated chat
     *  stays the first item). */
    aiEndpoints?: Array<{ name: string; url: string; enabled: boolean }>;
    /** The question text used when routing Explain to an external AI
     *  (built by the page from the current file's source). */
    aiExplainQuestion?: string;
    /** The question text used when routing Improve to an external AI. */
    aiImproveQuestion?: string;
    onAiGenerateTests?: () => void;
    generatingTests?: boolean;
    /** AI ▸ Agent Mode… — the multi-file AI edit planner dialog (step
     *  plan + per-file approvals + one multi-file undo group). The page
     *  passes the handler only while a folder is active; the dialog
     *  guards its own empty-folder case. */
    onOpenAgentMode?: () => void;
    // ─── Tools menu (was Header action buttons) ────────────────────
    onOpenSnippets?: () => void;
    onOpenHistory?: () => void;
    /** the Dependency Manager dialog — installed
     *  packages, outdated badges, upgrade/uninstall (dev-tool
     *  allowlist) + pin-to-requirements.txt. */
    onOpenDependencyManager?: () => void;
    /** Opens the project dictionary manager (.praxam/spell-ignore.json
     *  — add / remove / clear the spell-check ignore list). */
    onOpenProjectDictionary?: () => void;
    /** Tools ▸ Workbenches — the new workbench surfaces. */
    onOpenDuckdbWorkbench?: () => void;
    onOpenApiClient?: () => void;
    onOpenHexEditor?: () => void;
    onOpenAstExplorer?: () => void;
    onOpenBytecodeInspector?: () => void;
    onOpenDocstringStudio?: () => void;
    /** Tools ▸ Workbenches ▸ Code Smell Detector… — the heuristic scan
     *  of the active file (any runnable language). */
    onOpenCodeSmells?: () => void;
    /** Extensions ▸ items open the Extensions center dialog deep-linked
     *  to one of its tabs (manage / examples / tutor / verify / test). */
    onOpenExtensions?: (tab?: "manage" | "installed" | "examples" | "tutor" | "verify" | "test") => void;
    /** Live count of INSTALLED plugins (built-ins excluded) for the
     *  Extensions menu's disabled info item. */
    extensionsInstalledCount?: number;
    onOpenTaskRunner?: () => void;
    historyCount?: number;
    // Git section (inside Tools) — opens the Commit dialog so the user
    // can stage + commit modified files without leaving the keyboard.
    onOpenCommit?: () => void;
    // the commit-history browser (Git Log dialog).
    onOpenGitLog?: () => void;
    /** Open the VISUAL Git graph (the DAG of branches, merges, stashes). */
    onOpenGitGraph?: () => void;
    /** Open Smart Paste (clipboard → DataFrame / dict / citation). */
    onOpenSmartPaste?: () => void;
    /** Open the Project Health score card. */
    onOpenProjectHealth?: () => void;
    /** Open the run diff timeline (last N runs compared). */
    onOpenRunDiff?: () => void;
    // the side-by-side file comparison dialog.
    onOpenCompareFiles?: () => void;
    // "Cancel compare" — closes every open comparison dialog
    // (files / clipboard / folder). Disabled (dimmed) when none is open.
    onCancelCompare?: () => void;
    compareOpen?: boolean;
    // Accessibility sub-menu
    onToggleHighContrast?: () => void;
    onToggleLargeText?: () => void;
    onIncreaseFontSizeA11y?: () => void;
    onDecreaseFontSizeA11y?: () => void;
    onToggleDyslexiaFriendly?: () => void;
    onToggleColorBlind?: () => void;
    onToggleScreenReader?: () => void;
    onToggleReduceMotion?: () => void;
    onToggleEnhancedFocus?: () => void;
    onToggleWrapTab?: () => void;
    onToggleAlwaysShowShortcuts?: () => void;
    onToggleStickyCursor?: () => void;
    onToggleShowWhitespace?: () => void;
    onToggleHighlightCurrentLine?: () => void;
    a11yState?: {
        highContrast?: boolean;
        screenReader?: boolean;
        reduceMotion?: boolean;
        largeText?: boolean;
        enhancedFocus?: boolean;
        dyslexiaFriendly?: boolean;
        colorBlind?: boolean;
        alwaysShowShortcuts?: boolean;
        stickyCursor?: boolean;
        wrapTab?: boolean;
        showWhitespace?: boolean;
        highlightCurrentLine?: boolean;
    };
    // ─── Help menu ─────────────────────────────────────────────────
    onShowShortcuts?: () => void;
    onOpenTutorial?: () => void;
    /** Help ▸ Install As App… — shows the browser's PWA install dialog.
     *  Only passed when the install offer is actually pending
     *  (Chromium-family browsers, not yet installed); the desktop
     *  launcher (`bun run desktop`) is the browser-independent path. */
    onInstallApp?: () => void;
    /** Run a GitHub update check right now (Help ▸ Check for Updates…). */
    onCheckUpdates?: () => void;
    // ─── Brand ───────────────────────────────────────
    /** When true, the app logo renders at the LEFT of the menu bar
     * (no separate centered BrandHeader row — saves vertical
     * space). */
    showBrandLogo?: boolean;
    appName?: string;
    tagline?: string;
    // ─── AI chat sidebar toggle (right-edge button) ────────────────
    onToggleAiChat?: () => void;
    aiChatOpen?: boolean;
    // ─── Common ────────────────────────────────────────────────────
    // ─── Navigate / View / Edit / Tools extensions ────────
    /** Navigate ▸ Go to Line… — opens the jump-to-line dialog. */
    onGoToLine?: () => void;
    /** Navigate ▸ Recent Files… — opens the recent-files dialog. */
    onRecentFiles?: () => void;
    /** Navigate ▸ Back — go to the previously viewed file. */
    onNavBack?: () => void;
    /** Navigate ▸ Forward — redo a Back. */
    onNavForward?: () => void;
    /** True when the nav history has an earlier entry. */
    canNavBack?: boolean;
    /** True when the nav history has a later entry. */
    canNavForward?: boolean;
    /** View ▸ Word wrap — the codeWordWrap setting's live value. */
    codeWordWrap?: boolean;
    /** View ▸ Word wrap toggle. */
    onToggleCodeWordWrap?: () => void;
    /** View ▸ Minimap — the showMinimap setting's live value. */
    minimapEnabled?: boolean;
    /** View ▸ Minimap toggle. */
    onToggleMinimap?: () => void;
    /** View ▸ editor chrome toggles — line numbers /
     *  indent guides / sticky scroll / spell check (settings-driven,
     *  same pattern as word wrap + minimap). */
    lineNumbers?: boolean;
    onToggleLineNumbers?: () => void;
    indentGuides?: boolean;
    onToggleIndentGuides?: () => void;
    stickyScroll?: boolean;
    onToggleStickyScroll?: () => void;
    /** View ▸ typewriter scrolling — keep the caret
     *  vertically centered while typing. */
    typewriterScroll?: boolean;
    onToggleTypewriterScroll?: () => void;
    spellCheck?: boolean;
    onToggleSpellCheck?: () => void;
    /** View ▸ bottom panel position — classic IDE
     *  convenience (the setting also lives in Settings → Editor). */
    bottomTabsPosition?: "left" | "top";
    onToggleBottomTabsPosition?: () => void;
    /** Edit ▸ Lines & Case ▸ — one generic dispatcher the parent maps
     *  to the code viewer's imperative methods. */
    onEditorAction?: (action: EditorUtilityAction) => void;
    /** Tools ▸ Run all tests — pytest over the whole scripts root. */
    onRunAllTests?: () => void;
    /** Tools ▸ Export ▸ — reuse the output panel's export handlers. */
    onExportMd?: () => void;
    /** Tools ▸ Export ▸ — export as Jupyter notebook. */
    onExportIpynb?: () => void;
    /** Tools ▸ Export ▸ — export as standalone HTML. */
    onExportHtml?: () => void;
    /** Tools ▸ Export ▸ — plain-text bundle (source + output). */
    onExportTxt?: () => void;
    /** Tools ▸ Export ▸ — JSON bundle (script + output + metadata). */
    onExportJson?: () => void;
    /** Tools ▸ Export ▸ — PDF via the browser print dialog. */
    onExportPdf?: () => void;
    /** Tools ▸ Export ▸ — self-contained HTML session report
     *  (code + output + figures + notes). */
    onExportSessionReport?: () => void;
    /** Tools ▸ Export ▸ — LaTeX report (.tex). */
    onExportLatex?: () => void;
    /** Tools ▸ Export ▸ — reStructuredText report (.rst). */
    onExportRst?: () => void;
    /** Tools ▸ Export ▸ — the Markdown report on the clipboard. */
    onCopyAsMarkdown?: () => void;
    /** Tools ▸ Export ▸ — GitHub-ready repo zip (README +
     *  .gitignore + requirements.txt scaffold). */
    onExportGithubRepo?: () => void;
    /** File kind of the CURRENTLY open file — drives the Tools ▸ Export ▸
     * filtering.
     * Media / binary kinds keep only the binary-safe exports;
     * undefined (nothing open) keeps the full menu. */
    selectedFileKind?: import("@/lib/scripts").FileKind;
    /** Export ▸ "Compress current file to ZIP…" — opens the shared
     *  compress dialog (same-folder or any-destination storage). */
    onCompressFile?: () => void;
    /** Export ▸ "Compress current folder to ZIP…" — same dialog. */
    onCompressFolder?: () => void;
    /** Git ▸ — open the branch picker dialog. */
    onOpenBranchPicker?: () => void;
    /** Git ▸ — open the Git Diff bottom tab. */
    onOpenGitDiff?: () => void;
    /** Git ▸ Review Changes with AI… — scans the working diff
     *  hunk-by-hunk and leaves actionable inline comments. */
    onOpenAiReview?: () => void;
    /** Git ▸ Resolve in Merge Editor… — the three-way merge editor
     *  for the active file (auto-offered on conflicted files). */
    onOpenMergeEditor?: () => void;
    /** Git ▸ — dirty-file count badge on the menu. */
    gitDirtyCount?: number | null;
    /** True when the scripts folder sits inside a git repository — the
     *  repository-dependent Git actions stay disabled (with an honest
     *  "when it is enabled" hint) until this flips true, the same
     *  pattern the Tools menu uses for runnable files. */
    gitIsRepo?: boolean;
    /** Go ▸ — Go to file (⌘T / the project dialog). */
    onGoToFile?: () => void;
    /** Go ▸ — Bookmarks dialog. */
    onOpenBookmarks?: () => void;
    /** Terminal ▸ — clear the active terminal (menu twin of
     *  the panel's Clear button). */
    onTerminalClear?: () => void;
    // ─── Data / Window / Terminal / Bookmarks menus ───────
    /** Data ▸ Profile this file — turns the column-stats band on for
     *  the current data file (settings-driven, live). */
    onProfileCurrentFile?: () => void;
    /** True when the file open NOW is a text CSV / TSV table — the ONLY
     *  kinds the chart preview and the transform pipeline operate on
     *  (context-aware tools: they used to stay enabled for
     *  xlsx/sqlite files and then warn "needs a CSV or TSV file"). */
    csvTableOpen?: boolean;
    /** True when the file open NOW renders as a TABLE (CSV / TSV /
     *  spreadsheet) — the kinds the Profile stats band applies to. */
    tableFileOpen?: boolean;
    onOpenChartPreview?: () => void;
    onOpenTransformPipeline?: () => void;
    onOpenSqlWorkbench?: () => void;
    onOpenDevToolbox?: (tab?: string) => void;
    /** Collaborate menu passthroughs — consumed by CollaborateMenu
     *  (collaborate-menu.tsx); kept on this interface so page.tsx has a
     *  single prop surface for the whole menu bar. */
    collabActive?: boolean;
    collabPeers?: number;
    onCollabShareWorkspace?: () => void;
    onCollabJoinSession?: () => void;
    onCollabCopyInvite?: () => void;
    onCollabEndSession?: () => void;
    onOpenCollabHowItWorks?: () => void;
    onOpenSnippetManager?: () => void;
    onOpenJumpList?: () => void;
    // The v0.4.0 feature surfaces (Tools / File / Window menus).
    /** Open the embedded Regex Lab side panel (live match groups +
     *  the Python re snippet against the current buffer/selection). */
    onOpenRegexLab?: (source?: "selection" | "buffer") => void;
    /** Open the Visual Dependency Graph (the interactive import map). */
    onOpenDependencyGraph?: () => void;
    /** Open the Workspace Sessions manager (named surface snapshots). */
    onOpenWorkspaceSessions?: () => void;
    /** Open the one-click static gallery publish dialog. */
    onOpenGalleryPublish?: () => void;
    /** Open the In-IDE Data Profiler (column profile deck). */
    onOpenDataProfiler?: () => void;
    /** Open the Notebook ⇄ Script refinery (both-way converter). */
    onOpenNotebookRefinery?: () => void;
    /** Open the Session Replay Studio (record + replay sessions). */
    onOpenSessionReplay?: () => void;
    /** True while the Session Replay Studio's recorder is capturing
     *  (the Collaborate menu's REC hint — the recorder runs with the
     *  studio dialog closed). */
    sessionReplayRecording?: boolean;
    // Screenshots (Edit menu submenu + the navbar camera icon)
    /** Open the Screenshot Studio with a capture already firing
     *  ("window" = the picked window / workspace region, "code" = the
     *  whole open file in one image, "selection" = just the selected
     *  lines). */
    onScreenshot?: (mode: "window" | "code" | "selection") => void;
    // Window menu
    /** id of the ACTIVE layout preset (null = custom layout). */
    layoutPresetId?: string | null;
    onApplyLayoutPreset?: (id: string) => void;
    onCycleLayoutPreset?: () => void;
    onResetLayout?: () => void;
    /** True when the editor split pane is open (Window menu check). */
    splitPaneOpen?: boolean;
    onToggleSplitPane?: () => void;
    // Terminal menu
    onTerminalCommand?: (
        cmd: "new-shell" | "new-python" | "clear" | "kill-active" | "kill-all" | "send-selection" | "focus"
    ) => void;
    terminalSessionCount?: number | null;
    // Bookmarks menu
    /** Jump entries (favorites + line bookmarks) with closures. */
    bookmarkEntries?: Array<{
        id: string;
        label: string;
        hint?: string;
        icon?: React.ReactNode;
        onJump?: () => void;
    }>;
    onAddLineBookmark?: () => void;
    // Navbar quick-action cluster
    /** Run the CURRENT file (or the pinned entry point) from the
     *  navbar Run button. */
    onNavbarRun?: () => void;
    /** The active run-config's name for the Run button's badge. */
    runConfigBadge?: string | null;
    /** Which quick-action buttons the menu bar's RIGHT edge shows
     *  (Settings → Nav → "Top-right quick actions"). Missing key =
     *  shown; false = hidden. */
    topRightQuickActions?: Record<string, boolean>;
    className?: string;
}

/** The Edit ▸ Lines & Case ▸ submenu actions.
 *: added splitLines + the surround-with family. */
export type EditorUtilityAction =
    | "toggleComment"
    | "duplicateLine"
    | "moveLineUp"
    | "moveLineDown"
    | "deleteLines"
    | "joinLines"
    | "splitLines"
    | "sortLines"
    | "uniqueLines"
    | "reverseLines"
    | "shuffleLines"
    | "selectAll"
    | "copyAsMarkdown"
    | "upper"
    | "lower"
    | "title"
    | "camel"
    | "pascal"
    | "snake"
    | "kebab"
    | "constant"
    | "trimTrailing"
    | "surroundQuotes"
    | "surroundBrackets"
    | "surroundBraces"
    | "surroundParens"
    | "changeAll"
    | "foldAll"
    | "unfoldAll";


/** Open an external destination directly in a new browser tab — the one path
 *  every Help ▸ external link (View On GitHub / Read The Docs / Support The
 *  Project) now takes. The old "Open in modal" iframe chooser was removed:
 *  those three destinations all send X-Frame-Options deny, so the modal only
 *  ever reached its refusal fallback while the user paid an extra click for
 *  it. noopener + noreferrer keep the tab detached from the app. */
function OpenExternalDestination(url: string): void {
  // A missing window (SSR pass) simply does nothing.
  if (typeof window === "undefined") return;
  // Open the destination in a new tab, isolated from this app's context.
  window.open(url, "_blank", "noopener,noreferrer");
}


/**
 * editor-conventional top menu bar with File / Edit / View / Run / Tools / Help
 * menus. The header action buttons (search, snippets, history, refresh,
 * accessibility, settings, theme) used to live in a separate Header
 * component; they're now collected into the Tools menu + the right
 * edge of the bar so there's a single, redundancy-free navigation row.
 *
 * Every menu item has a `title` (tooltip) so hovering shows a short
 * description. Each menu is a DropdownMenu; triggers are real
 * <button>s so Tab/Enter work, and the dropdowns support arrow-key
 * navigation via Radix.
 */
export function MenuBar({
                            onNewFolder,
                            onNewFile,
                            onCreateExample,
                            onUploadZip,
                            onOpenFromUrl,
                            onPublishSnapshot,
                            onSave,
                            onSaveAll,
                            onCloseAllEditors,
                            onCloseAllProjects,
                            onDownload,
                            onOpenSettings,
                            projects,
                            activeProject,
                            onSelectProject,
                            onCreateProject,
                            onBrowseProjectFolder,
                            recentProjects,
                            onClearRecentProjects,
                            onUndo,
                            onRedo,
                            onOpenUndoHistory,
                            onOpenClipboardHistory,
                            undoHistoryManaged = true,
                            onToggleUndoHistory,
                            onCut,
                            onCopy,
                            onPaste,
                            onFind,
                            onReplace,
                            onFindInFiles,
                            onFormat,
                            formatBusy,
                            onOrganizeImports,
                            onAutoIndent,
                            onToggleSidebar,
                            onToggleBottomPanel,
                            sidebarVisible,
                            bottomPanelOpen,
                            onIncreaseFontSize,
                            onDecreaseFontSize,
                            onResetFontSize,
                            onRefresh,
                            refreshing,
                            onOpenSearch,
                            onOpenSymbolPalette,
                            onOpenLocalHistory,
                            onToggleDistractionFree,
                            distractionFree,
                            onToggleTouchMode,
                            touchMode,
                            onToggleHeaderSource,
                            onOpenEnvDoctor,
                            onOpenWorkspaceStats,
                            onToggleFullscreen,
                            onToggleTerminalPanel,
                            terminalPanelOpen,
                            onOpenProjectSymbols,
                            onOpenCommandPalette,
                            onRun,
                            onRunAll,
                            onStop,
                            onRunWithCoverage,
                            onDebug,
                            onRunTutorView,
                            onRunTimeTravel,
                            onRunMultiPython,
                            onRunLineProfile,
                            onRunInConsole,
                            canRun,
                            canStop,
                            canRunAll,
                            onOpenAiChat,
                            onAiExplain,
                            onAiImprove,
                            aiEndpoints,
                            aiExplainQuestion,
                            aiImproveQuestion,
                            onAiGenerateTests,
                            generatingTests,
                            onOpenAgentMode,
                            onOpenSnippets,
                            onOpenHistory,
                            onOpenDependencyManager,
                            onOpenProjectDictionary,
                            onOpenDuckdbWorkbench,
                            onOpenApiClient,
                            onOpenHexEditor,
                            onOpenAstExplorer,
                            onOpenBytecodeInspector,
                            onOpenDocstringStudio,
                            onOpenCodeSmells,
                            onOpenExtensions,
                            extensionsInstalledCount,
                            onOpenTaskRunner,
                            historyCount,
                            onOpenCommit,
                            onOpenGitLog,
                            onOpenGitGraph,
                            onOpenSmartPaste,
                            onOpenProjectHealth,
                            onOpenRunDiff,
                            onOpenCompareFiles,
                            onCancelCompare,
                            compareOpen,
                            selectedFileKind,
                            onToggleHighContrast,
                            onToggleLargeText,
                            onIncreaseFontSizeA11y,
                            onDecreaseFontSizeA11y,
                            onToggleDyslexiaFriendly,
                            onToggleColorBlind,
                            onToggleScreenReader,
                            onToggleReduceMotion,
                            onToggleEnhancedFocus,
                            onToggleWrapTab,
                            onToggleAlwaysShowShortcuts,
                            onToggleStickyCursor,
                            onToggleShowWhitespace,
                            onToggleHighlightCurrentLine,
                            a11yState,
                            onShowShortcuts,
                            onOpenTutorial,
                            onInstallApp,
                            onCheckUpdates,
                            showBrandLogo = false,
                            appName = "Praxam",
                            tagline = "",
                            onToggleAiChat,
                            aiChatOpen,
                            // ─── additions ─────────────────────────────
                            onGoToLine,
                            onRecentFiles,
                            onNavBack,
                            onNavForward,
                            canNavBack = false,
                            canNavForward = false,
                            codeWordWrap = false,
                            onToggleCodeWordWrap,
                            minimapEnabled = false,
                            onToggleMinimap,
                            // editor chrome toggles.
                            lineNumbers = true,
                            onToggleLineNumbers,
                            indentGuides = false,
                            onToggleIndentGuides,
                            stickyScroll = false,
                            onToggleStickyScroll,
                            spellCheck = false,
                            onToggleSpellCheck,
                            // Code-folding joins the View menu (ruler config lives ONLY in
                            // Settings → Editor now ruler settings belong in
                            // the config, not the navbar).
                            codeFolding = false,
                            onToggleCodeFolding,
                            bottomTabsPosition = "left",
                            onToggleBottomTabsPosition,
                            onEditorAction,
                            onRunAllTests,
                            onExportMd,
                            onExportIpynb,
                            onExportHtml,
                            onExportTxt,
                            onExportJson,
                            onExportPdf,
                            // five more export shapes + the Git / Go / Terminal menus.
                            onExportSessionReport,
                            onExportLatex,
                            onExportRst,
                            onCopyAsMarkdown,
                            onExportGithubRepo,
                            onCompressFile,
                            onCompressFolder,
                            onOpenBranchPicker,
                            onOpenGitDiff,
                            onOpenAiReview,
                            onOpenMergeEditor,
                            gitDirtyCount,
                            gitIsRepo,
                            onGoToFile,
                            onOpenBookmarks,
                            onTerminalClear,
                            // ─── ────────────────────────────────────────────────────
                            onProfileCurrentFile,
                            csvTableOpen,
                            tableFileOpen,
                            onOpenChartPreview,
                            onOpenTransformPipeline,
                            onOpenSqlWorkbench,
                            onOpenDevToolbox,
                            collabActive,
                            collabPeers,
                            onCollabShareWorkspace,
                            onCollabJoinSession,
                            onCollabCopyInvite,
                            onCollabEndSession,
                            onOpenCollabHowItWorks,
                            onOpenSnippetManager,
                            onOpenRegexLab,
                            onOpenDependencyGraph,
                            onOpenWorkspaceSessions,
                            onOpenGalleryPublish,
                            onOpenDataProfiler,
                            onOpenNotebookRefinery,
                            onOpenSessionReplay,
                            sessionReplayRecording,
                            onOpenJumpList,
                            onScreenshot,
                            layoutPresetId,
                            onApplyLayoutPreset,
                            onCycleLayoutPreset,
                            onResetLayout,
                            splitPaneOpen,
                            onToggleSplitPane,
                            onTerminalCommand,
                            terminalSessionCount,
                            bookmarkEntries,
                            onAddLineBookmark,
                            onNavbarRun,
                            runConfigBadge,
                            topRightQuickActions,
                            uiTheme,
                            onSetUiTheme,
                            typewriterScroll,
                            onToggleTypewriterScroll,
                            // Run ▸ Notify-on-finish quick toggle.
                            runNotifyMode = "off",
                            onCycleRunNotify,
                            // run queue + scheduled runs dialogs.
                            onOpenRunQueue,
                            onOpenScheduler,
                            // shortcut trainer.
                            onOpenShortcutTrainer,
                            className,
                        }: MenuBarProps) {

    const {resolvedTheme} = useTheme();
    const {toast} = useToast();
    /* Quick-action visibility (Settings → Nav → "Top-right quick
     *  actions"): missing key = shown, false = hidden — so an
     *  empty/default map keeps every button on the bar. */
    const qa = React.useMemo(
        () => (id: string) => topRightQuickActions?.[id] !== false,
        [topRightQuickActions]
    );
    /* The camera quick-action's PRIMARY click fires the DEFAULT screenshot
     *  kind (Settings → Capture → "Make Default" writes
     *  defaultCaptureMode); the small chevron next to it opens the mode
     * picker for one-off kinds. The listener re-reads on
     * praxam:settings-saved so a mid-session default change is honored
     * immediately — before this, the Make Default buttons wrote a value
     * nothing ever read (dead setting). */
    const [defaultShotMode, setDefaultShotMode] = React.useState<
        "window" | "code" | "selection"
    >("window");
    React.useEffect(() => {
        const readDefaultShotMode = () => {
            const m = loadSettings().defaultCaptureMode;
            setDefaultShotMode(m === "code" || m === "selection" ? m : "window");
        };
        readDefaultShotMode();
        window.addEventListener("praxam:settings-saved", readDefaultShotMode);
        return () => window.removeEventListener("praxam:settings-saved", readDefaultShotMode);
    }, []);
    /* The EXTRA quick actions (command palette / distraction-free /
* run queue / scheduler / go-to-file / bookmarks / dependency
* manager / jump list) are OPT-IN: they ride the SAME persisted
* map but their switches default to OFF, so a button RENDERS ONLY
* when the map holds an explicit true at its id. While OFF the
* button is completely HIDDEN from the navbar — its action stays reachable from the menus, and its
* switch lives in Settings → Nav → "Top-right quick actions"
* alongside the 13 established ones. */
    const qaExtra = React.useMemo(
        () => (id: string) => topRightQuickActions?.[id] === true,
        [topRightQuickActions]
    );
    /* The quick-action cluster's horizontal pan strip — the SAME
 * wheel / middle-click-drag / Shift+wheel panning the settings tab
 * strip and the section jump bar use (lib/middle-pan). With every
 * quick action toggled on, the cluster outgrows the bar's right
 * side; the strip then scrolls horizontally instead of pushing the
 * menus out or wrapping. */
    const quickActionsPanRef = useMiddleMousePan<HTMLDivElement>();
    // translated chrome (menu bar) — English fallback.
    const {t} = useChromeLanguage();
    /* ── MENU TOOLTIPS toggle (Settings → Nav → "Menu tooltips", default
     * OFF): while off, the styled Tip cards render bare (the context in
     * Tip above) AND the native title fallbacks inside this bar are
     * suppressed on hover (the pointerover interception below). The
     * choice follows the settings store live via praxam:settings-saved. */
    const [menuTooltipsOn, setMenuTooltipsOn] = React.useState(
        () => loadSettings().menuTooltips === true
    );
    React.useEffect(() => {
        const read = () => setMenuTooltipsOn(loadSettings().menuTooltips === true);
        read();
        window.addEventListener("praxam:settings-saved", read);
        // Document-level capture parking — covers the PORTALED menu
        // popovers too (Radix renders submenus outside the bar div, so
        // the bar-level handler below cannot see their native titles).
        const parkPortaledTitles = (e: PointerEvent) => {
            if (menuTooltipsOn) return;
            const hovered = (e.target as HTMLElement | null)?.closest?.("[title]") ?? null;
            if (hovered instanceof HTMLElement) {
                const title = hovered.getAttribute("title") ?? "";
                if (title) {
                    hovered.setAttribute("data-praxam-title", title);
                    hovered.removeAttribute("title");
                }
            }
        };
        document.addEventListener("pointerover", parkPortaledTitles, true);
        // While ON, restore every parked title (bar + portaled popovers).
        if (menuTooltipsOn) {
            document.querySelectorAll<HTMLElement>("[data-praxam-title]").forEach((el) => {
                const parked = el.getAttribute("data-praxam-title") ?? "";
                if (parked) el.setAttribute("title", parked);
                el.removeAttribute("data-praxam-title");
            });
        }
        return () => {
            window.removeEventListener("praxam:settings-saved", read);
            document.removeEventListener("pointerover", parkPortaledTitles, true);
        };
    }, [menuTooltipsOn]);
    /* ── LIVE MENU MIRRORING (the "when mirroring, menus are not
     *    reflecting" fix — the remote-desktop-style layer under
     *    Settings → Collaboration → Interaction mode = Mirror): the
     *    menubar's open dropdown is CONTROLLED state driven by the
     *    useMenubarMirror hook (local changes emit
     *    "praxam:menubar-menu", remote peers drive it back through
     *    "praxam:menubar-apply" — see lib/use-menubar-mirror.ts). */
    const {menuBarValue, onMenuBarValueChange} = useMenubarMirror();
    /** Pointerover interception: while tooltips are OFF, park the hovered
     *  element's native title in data-praxam-title (no browser tooltip);
     *  while ON, restore everything parked earlier. Runs on the CAPTURE
     *  phase so the title is gone before the browser samples it. */
    const handleMenuTooltipPointerOver = (e: React.PointerEvent<HTMLDivElement>) => {
        const bar = e.currentTarget;
        if (menuTooltipsOn) {
            // Restore any previously suppressed titles.
            bar.querySelectorAll<HTMLElement>("[data-praxam-title]").forEach((el) => {
                const parked = el.getAttribute("data-praxam-title") ?? "";
                if (parked) el.setAttribute("title", parked);
                el.removeAttribute("data-praxam-title");
            });
            return;
        }
        const hovered = (e.target as HTMLElement | null)?.closest?.("[title]") ?? null;
        if (hovered instanceof HTMLElement && bar.contains(hovered)) {
            const title = hovered.getAttribute("title") ?? "";
            if (title) {
                hovered.setAttribute("data-praxam-title", title);
                hovered.removeAttribute("title");
            }
        }
    };
    // background-load the example library. `examples` is
    // null until the chunk lands; the Examples cascade below renders
    // then (optional chaining keeps the JSX null-safe).
    const examples = useExamples();
    const [mounted, setMounted] = React.useState(false);
    const [aboutOpen, setAboutOpen] = React.useState(false);
    // The platform dialogs this bar owns: the CI log visualizer (Tools ▸
    // Code Analysis), the Docker container manager and the SSH remote
    // workbench (Terminal menu) — all mounted at the bar's root so the
    // menu items stay self-contained.
    const [ciVisualizerOpen, setCiVisualizerOpen] = React.useState(false);
    const [dockerOpen, setDockerOpen] = React.useState(false);
    const [sshOpen, setSshOpen] = React.useState(false);
    // The Workbenches data dialogs (Tools ▸ Workbenches ▸ Schema
    // Designer… / Anonymize Data… / Vector Store…) — same owned-state pattern.
    const [schemaDesignerOpen, setSchemaDesignerOpen] = React.useState(false);
    const [anonymizeOpen, setAnonymizeOpen] = React.useState(false);
    const [vectorStoreOpen, setVectorStoreOpen] = React.useState(false);
    React.useEffect(() => setMounted(true), []);
    const isDark = mounted && resolvedTheme === "dark";
    // The ACTIVE interface theme entry (label + swatches for the
    // dropdown trigger). The stored id arrives with the uiTheme prop
    // (page.tsx reads settings after mount — SSR and the first client
    // render agree on the Light default, so no hydration mismatch).
    const activeUiTheme = React.useMemo(() => uiThemeById(uiTheme), [uiTheme]);
    const enabledAiEndpoints = (aiEndpoints ?? []).filter((e) => e.enabled);

    /* Export ▸ filtering — the open file's kind decides which formats the Tools ▸
Export submenu offers. Nothing open → the full menu (each item's
own "Nothing to export" guard still speaks). */
    const exportCaps = exportCapabilitiesForKind(selectedFileKind);

    /* per-kind capability gating — Run / Format / AI / Data /
     navigation items are disabled (dimmed) when the OPEN file's kind
     can't use them, instead of failing at click-time. */
    const caps = capabilitiesForKind(selectedFileKind);
    const kindHint = capabilityHint(selectedFileKind);

    /* Ambient sounds — the SHARED engine (lib/ambient). The Focus menu
     drives it directly; it plays with or without a focus timer. The
     full-track selection UI lives in the Ambient MIXER panel
     (Focus ▸ Ambient mixer…) — the menu keeps only the quick master
     switch. */
    const ambient = useAmbientState();

    /* The Focus timer's LIVE state (lib/focus-state),
     * so the Focus menu's session controls are DYNAMIC ("everything
     * here is dynamic"): Start shows the armed clock, the smart button
     * reads Start/Pause/Resume by mode, Stop shows the remaining time
     * and disables itself while idle, and a pulsing dot marks the
     * running countdown. */
    const focusTimer = useFocusTimerState();
    const focusClock = formatFocusRemaining(focusTimer.remainingMs);
    const focusRunning = focusTimer.mode === "running";
    const focusPaused = focusTimer.mode === "paused";
    const focusArmed = focusTimer.mode === "armed";
    const focusActive = focusRunning || focusPaused || focusArmed;
    const focusPhaseLabel =
        focusTimer.phase === "focus" ? "focus" : focusTimer.phase === "short" ? "break" : "long break";
    const handleAmbientToggle = () => {
        const ok = toggleAmbient();
        if (!ok) {
            toast({
                title: "Ambient sounds unavailable",
                description: "This browser blocked WebAudio.",
            });
        }
    };

    /** One AI-menu action (Explain / Improve): the integrated assistant
     *  plus the external endpoint choices. Rendered as a submenu
     *  whenever an external endpoint is enabled (restores the
     *  pre-sidebar ability to send these questions to Gemini / Claude /
     *  ChatGPT / custom); with none enabled it collapses back to the
     *  plain integrated item. */
    const renderAiAction = (
        kind: "explain" | "improve",
        icon: React.ReactNode,
        label: string,
        integratedTitle: string
    ) => {
        const onIntegrated = kind === "explain" ? onAiExplain : onAiImprove;
        const question =
            kind === "explain" ? aiExplainQuestion : aiImproveQuestion;
        if (enabledAiEndpoints.length === 0 || !question) {
            return (
                <MenubarItem
                    onClick={onIntegrated}
                    disabled={!onIntegrated}
                    className="gap-2 cursor-pointer"
                    title={integratedTitle}
                >
                    {icon}
                    <span className="flex-1">{label}</span>
                </MenubarItem>
            );
        }
        return (
            <MirroredSub value={`ai-${kind}-endpoints`}>
                <MenubarSubTrigger
                    disabled={!onIntegrated}
                    className="gap-2 cursor-pointer"
                    title={`${integratedTitle} — ${t("aiItemExternalHint")}`}
                >
                    {icon}
                    <span className="flex-1">{label}</span>
                </MenubarSubTrigger>
                <MenubarSubContent className="w-64">
                    <MenubarItem
                        onClick={onIntegrated}
                        disabled={!onIntegrated}
                        className="gap-2 cursor-pointer"
                        title={integratedTitle}
                    >
                        <Sparkles className="size-3.5 text-purple-500"/>
                        <span className="flex-1">{t("aiItemPraxamBuiltIn")}</span>
                        <span className="text-[9px] text-muted-foreground">{t("aiItemSidebarHint")}</span>
                    </MenubarItem>
                    <MenubarSeparator/>
                    <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                        {t("aiSectionExternal")}
                    </MenubarLabel>
                    {enabledAiEndpoints.map((ep) => (
                        <MenubarItem
                            key={ep.name}
                            onClick={() => void askExternalAi(question, ep, toast)}
                            className="gap-2 cursor-pointer"
                            title={`Copy the question to the clipboard and open ${ep.name} in a new tab`}
                        >
                            <ExternalLink className="size-3.5"/>
                            <span className="flex-1">Ask {ep.name}</span>
                            <span className="text-[9px] text-muted-foreground">{t("aiItemCopiesHint")}</span>
                        </MenubarItem>
                    ))}
                    <MenubarSeparator/>
                    <MenubarItem
                        onClick={async () => {
                            try {
                                await navigator.clipboard.writeText(question);
                                toast({title: "Question copied to clipboard", variant: "success"});
                            } catch {
                                toast({title: "Copy failed", variant: "destructive"});
                            }
                        }}
                        className="gap-2 cursor-pointer"
                        title={t("aiItemCopyQuestionTip")}
                    >
                        <Copy className="size-3.5"/>
                        <span className="flex-1">{t("aiItemCopyQuestion")}</span>
                    </MenubarItem>
                </MenubarSubContent>
            </MirroredSub>
        );
    };

    return (
        <MenuTooltipsContext.Provider value={menuTooltipsOn}>
        <div
            className={cn(
                "flex items-center gap-0.5 px-2 h-9 border-b bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60 text-xs shrink-0",
                className
            )}
            aria-label="Application menu bar"
            /* ── NATIVE-TITLE suppression while Menu tooltips (Settings →
               Nav) is off: on hover the target's title is parked in
               data-praxam-title and removed so the browser's own tooltip
               stays silent; the next hover after the setting returns ON
               restores every parked title. The styled Tip cards are
               separately gated by the context above. */
            onPointerOverCapture={handleMenuTooltipPointerOver}
        >
            {/*
        ─── Menu bar ──────────────────────────────────────────────
        Wrapped in <Menubar> (Radix) so hovering a different trigger
        while one menu is open AUTOMATICALLY switches to that menu —
        the classic desktop menu-bar behavior (desktop editors, macOS, native
        Windows apps). Previously each menu was a standalone
        DropdownMenu with manual hover-switch state; the Radix
        Menubar primitive handles this natively + correctly, so we
        removed the openMenu / openMenuRef / menuTriggerProps
        bookkeeping.
      */}
            <Menubar
                /* Controlled menubar value — the live menu mirroring
                 *   (see lib/use-menubar-mirror.ts): local changes emit
                 *   "praxam:menubar-menu", remote peers drive the value
                 *   back. Radix still owns the hover-switch + keyboard
                 *   navigation. */
                value={menuBarValue}
                onValueChange={onMenuBarValueChange}
                /* ── NARROW-SCREEN behavior (the "small screen — the
                   options get messy / unreachable" report): the menu row
                   used to be `shrink-0`, so below ~1040px the right-side
                   menus (Git, Collaborate, Focus, Examples, Help) were
                   simply CUT OFF — present in the DOM, unreachable with
                   the pointer. The row now yields and becomes its own
                   horizontally-scrollable strip — the SAME pattern the
                   quick-actions cluster on the right already uses — so
                   EVERY menu stays reachable on any width (wheel, drag,
                   Shift+wheel; the scrollbar is a thin 1.5px bar, and a
                   menu opened through the keyboard scrolls its trigger
                   into view automatically). The sticky headers, editor
                   toolbars and tab rows below already wrap (flex-wrap +
                   min-w-0) — this was the last non-yielding row. */
                className="flex h-full min-w-0 shrink items-center gap-0.5 overflow-x-auto bg-transparent border-0 shadow-none rounded-none p-0 pb-0.5 [scrollbar-width:thin] [&::-webkit-scrollbar]:h-1.5"
                title={t("menuBarScrollTip")}>
                {/* ─── brand logo merged INTO the navbar ─────────
The centered BrandHeader row above the menu bar is gone (it
reserved ~36px of vertical chrome on every screen for a logo
the user reads once). The logo now leads the navigation row
itself; hovering it reveals the app name + tagline, and the
document outline keeps its <h1> via the sr-only heading. */}
                {showBrandLogo && (
                    <>
                        <h1 className="sr-only">{appName}</h1>
                        <Tooltip delayDuration={250}>
                            <TooltipTrigger asChild>
                                <button
                                    type="button"
                                    aria-label={`${appName}${tagline ? ` — ${tagline}` : ""}`}
                                    title={`${appName}${tagline ? ` — ${tagline}` : ""}`}
                                    className="mr-1.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 shrink-0"
                                >
                                    <img src="/logo.svg" alt="" className="size-6 rounded-md shadow-sm"
                                         aria-hidden="true"/>
                                </button>
                            </TooltipTrigger>
                            <TooltipContent side="bottom" align="start" className="px-3 py-2 text-left">
                                <p className="text-xs font-semibold leading-tight">{appName}</p>
                                {tagline && <p className="text-[10px] opacity-80 leading-tight">{tagline}</p>}
                            </TooltipContent>
                        </Tooltip>
                        <span aria-hidden="true" className="w-px h-5 bg-border shrink-0 mr-1"/>
                    </>
                )}
                {/* ─── File menu ─────────────────────────────────────────── */}
                {/* Stable `value` per menu — the controlled-menubar contract the
   live menu mirroring (praxam:menubar-menu / praxam:menubar-apply)
   addresses menus by; Radix's own hover-switch + keyboard nav key
   on the same values. */}
                <MenubarMenu value="file">
                    <MenubarTrigger asChild title={t("fileItemTriggerTip")}>
                        <Button variant="ghost" size="sm" className="h-7 px-2.5 text-xs font-medium" role="menuitem">
                            {t("menuFile")}
                        </Button>
                    </MenubarTrigger>
                    <MenubarContent align="start" className="w-64">
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {t("fileSectionNew")}
                        </MenubarLabel>
                        <MenubarItem onClick={onNewFolder} disabled={!onNewFolder} className="gap-2 cursor-pointer"
                                     title={t("fileItemNewFolderTip")}>
                            <FolderPlus className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">{t("fileItemNewFolder")}</span>
                        </MenubarItem>
                        <MenubarItem onClick={onNewFile} disabled={!onNewFile} className="gap-2 cursor-pointer"
                                     title={t("fileItemNewFileTip")}>
                            <FilePlus className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">{t("fileItemNewFile")}</span>
                        </MenubarItem>
                        <MenubarItem onClick={onUploadZip} disabled={!onUploadZip} className="gap-2 cursor-pointer"
                                     title={t("fileItemUploadZipTip")}>
                            <Upload className="size-3.5 text-cyan-500"/>
                            <span className="flex-1">{t("fileItemUploadZip")}</span>
                        </MenubarItem>
                        <MenubarSeparator/>
                        {/* headers + dividers organize every section — "Open"
for project switching / import, "Save & download" for the
write side. */}
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {t("fileSectionOpen")}
                        </MenubarLabel>
                        {/* Project switcher — moved here from the Explorer sidebar.
Shows the active project name + a sub-menu of the projects
the projects Praxam itself opened recently (the same MRU as File → Recent
Projects) — the old list showed every REGISTERED project,
which mixed in folders the app never actually opened.
Use "Open Folder…" below to browse anywhere. */}
                        <MirroredSub value="file-open-project">
                            <MenubarSubTrigger className="gap-2 cursor-pointer" title={t("fileItemOpenProjectTip")}>
                                <Library className="size-3.5 text-muted-foreground"/>
                                <span className="flex-1">{t("fileItemOpenProject")}</span>
                                <span className="text-[9px] text-muted-foreground truncate max-w-[100px]">
                {activeProject
                    ? recentProjects?.find((p) => p.path === activeProject)?.name ?? projects?.find((p) => p.path === activeProject)?.name ?? "Custom"
                    : "Default"}
              </span>
                            </MenubarSubTrigger>
                            <MenubarSubContent className="w-64">
                                <MenubarItem
                                    onClick={() => onSelectProject?.("")}
                                    className="gap-2 cursor-pointer"
                                    title={t("fileItemDefaultProjectTip")}
                                >
                                    <FolderOpen className="size-3.5 text-emerald-500"/>
                                    <span className="flex-1 truncate">{t("fileItemDefaultProject")}</span>
                                    {!activeProject && <Check className="size-3.5 text-emerald-500"/>}
                                </MenubarItem>
                                {/* The MRU — only projects this app actually
                                    opened, newest first (the registered-scan
                                    list is reachable through Open Folder…). */}
                                {recentProjects?.filter((p) => p.path).map((p) => (
                                    <MenubarItem
                                        key={p.path}
                                        onClick={() => onSelectProject?.(p.path)}
                                        className="gap-2 cursor-pointer"
                                        title={`Switch back to "${p.name}" — ${p.path}`}
                                    >
                                        <Library className="size-3.5 text-muted-foreground"/>
                                        <span className="flex-1 truncate">{p.name}</span>
                                        {activeProject === p.path && <Check className="size-3.5 text-emerald-500"/>}
                                    </MenubarItem>
                                ))}
                                <MenubarSeparator/>
                                <MenubarItem
                                    onClick={onBrowseProjectFolder}
                                    disabled={!onBrowseProjectFolder}
                                    className="gap-2 cursor-pointer"
                                    title={t("fileItemOpenFolderTip")}
                                >
                                    <FolderSearch className="size-3.5 text-emerald-500"/>
                                    <span className="flex-1">{t("fileItemOpenFolder")}</span>
                                </MenubarItem>
                            </MenubarSubContent>
                        </MirroredSub>
                        {/* Recent Projects — the full MRU with relative times
              and the Clear action (the Open Project submenu above shows
              the same MRU; this one keeps its own file to stay under the
              lint line budget). */}
                        <RecentProjectsMenu
                            recentProjects={recentProjects}
                            onSelectProject={onSelectProject}
                            onClearRecentProjects={onClearRecentProjects}
                        />
                        {/* "Create new project…" is a TOP-LEVEL File
menu item directly BELOW "Open project" — not nested
inside it. */}
                        <MenubarItem
                            onClick={onCreateProject}
                            className="gap-2 cursor-pointer"
                            title={t("fileItemCreateProjectTip")}
                        >
                            <FolderPlus className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">{t("fileItemCreateProject")}</span>
                        </MenubarItem>
                        {/* Shallow GitHub import — repo / tree-ref / subpath / gist;
              "reload from source" is offered later for imported
              folders (the .praxam/source.json sidecar). */}
                        <MenubarItem
                            onClick={onOpenFromUrl}
                            disabled={!onOpenFromUrl}
                            className="gap-2 cursor-pointer"
                            title={t("fileItemOpenFromUrlTip")}
                        >
                            <Github className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("fileItemOpenFromUrl")}</span>
                        </MenubarItem>
                        <MenubarSeparator/>
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {t("fileSectionSaveDownload")}
                        </MenubarLabel>
                        <MenubarItem onClick={onSave} disabled={!onSave} className="gap-2 cursor-pointer"
                                     title={t("fileItemSaveTip")}>
                            <Save className="size-3.5 text-emerald-500"/>
                            {/* translated label (i18n: saveButton) — English fallback. */}
                            <span className="flex-1">{t("saveButton")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘S</kbd>
                        </MenubarItem>
                        <MenubarItem onClick={onSaveAll} disabled={!onSaveAll} className="gap-2 cursor-pointer"
                                     title={t("fileItemSaveAllTip")}>
                            <Save className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("fileItemSaveAll")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘⌥S</kbd>
                        </MenubarItem>
                        {/* the desktop editor's File → Close All Editors. Closes every
              tab; the workspace turns into a solid blank area until the
              next file is opened (⌘⇧T can still reopen the last one). */}
                        <MenubarItem
                            onClick={onCloseAllEditors}
                            disabled={!onCloseAllEditors}
                            className="gap-2 cursor-pointer"
                            title={t("fileItemCloseAllEditorsTip")}
                        >
                            <SquareX className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("fileItemCloseAllEditors")}</span>
                        </MenubarItem>
                        {/* Close All Projects — the full reset: unloads the
              active project server-side (the choice persists across
              reloads) and returns the workspace to the clean start
              screen — the Explorer landing state and the guided
              welcome card — exactly like a fresh launch. */}
                        <MenubarItem
                            onClick={onCloseAllProjects}
                            disabled={!onCloseAllProjects}
                            className="gap-2 cursor-pointer"
                            title={t("fileItemCloseAllProjectsTip")}
                        >
                            <SquareX className="size-3.5 text-rose-500"/>
                            <span className="flex-1">{t("fileItemCloseAllProjects")}</span>
                        </MenubarItem>
                        <MenubarItem onClick={onDownload} disabled={!onDownload} className="gap-2 cursor-pointer"
                                     title={t("fileItemDownloadTip")}>
                            <Download className="size-3.5 text-purple-500"/>
                            <span className="flex-1">{t("fileItemDownload")}</span>
                        </MenubarItem>
                        {/* Publish Snapshot — the whole workspace compressed into a
              URL hash; opening the link boots Praxam with these files
              preloaded (a shareable, offline "playground link"). */}
                        <MenubarItem
                            onClick={onPublishSnapshot}
                            disabled={!onPublishSnapshot}
                            className="gap-2 cursor-pointer"
                            title={t("fileItemPublishSnapshotTip")}
                        >
                            <Link2 className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">{t("fileItemPublishSnapshot")}</span>
                        </MenubarItem>
                        {/* Publish Static Gallery — the one-click read-only HTML
              publication: code, figures, zero server (no git needed). */}
                        <MenubarItem
                            onClick={onOpenGalleryPublish}
                            disabled={!onOpenGalleryPublish}
                            className="gap-2 cursor-pointer"
                            title={t("fileItemPublishGalleryTip")}
                        >
                            <Globe className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">{t("fileItemPublishGallery")}</span>
                        </MenubarItem>
                        <MenubarSeparator/>
                        <MenubarItem onClick={() => onOpenSettings?.()} disabled={!onOpenSettings}
                                     className="gap-2 cursor-pointer" title={t("fileItemSettingsTip")}>
                            <SettingsIcon className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("fileItemSettings")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘,</kbd>
                        </MenubarItem>
                    </MenubarContent>
                </MenubarMenu>

                {/* ─── Edit menu ─────────────────────────────────────────── */}
                <MenubarMenu value="edit">
                    <MenubarTrigger asChild title={t("editItemTriggerTip")}>
                        <Button variant="ghost" size="sm" className="h-7 px-2.5 text-xs font-medium" role="menuitem">
                            {t("menuEdit")}
                        </Button>
                    </MenubarTrigger>
                    <MenubarContent align="start" className="w-56">
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {t("editSectionUndoClipboard")}
                        </MenubarLabel>
                        {/* Undo/Redo serve BOTH editors — the page routes
             by kind (Python imperative handle vs the FileViewer engine). */}
                        <MenubarItem onClick={onUndo} disabled={!onUndo || !selectedFileKind}
                                     className="gap-2 cursor-pointer"
                                     title={selectedFileKind === "python" ? t("editItemUndoTip") : t("editItemUndoViewerTip")}>
                            <Undo2 className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("editItemUndo")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘Z</kbd>
                        </MenubarItem>
                        <MenubarItem onClick={onRedo} disabled={!onRedo || !selectedFileKind}
                                     className="gap-2 cursor-pointer"
                                     title={selectedFileKind === "python" ? t("editItemRedoTip") : t("editItemRedoViewerTip")}>
                            <Redo2 className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("editItemRedo")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘⇧Z</kbd>
                        </MenubarItem>
                        {/* The IDE's OWN sequenced history as an explicit option
             : ON = the EditorUndoHistory engine owns Ctrl+Z in
             both editors; OFF = the browser's default undo runs. */}
                        <MenubarCheckboxItem
                            checked={!!undoHistoryManaged}
                            onCheckedChange={() => onToggleUndoHistory?.()}
                            disabled={!onToggleUndoHistory}
                            className="gap-2 cursor-pointer"
                            title={undoHistoryManaged ? t("editItemManagedUndoOnTip") : t("editItemManagedUndoOffTip")}
                        >
                            <History className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("editItemManagedUndo")}</span>
                        </MenubarCheckboxItem>
                        {/* The visual undo TIMELINE : browse every
              recorded edit group and jump to any state directly —
              bypassing Ctrl+Z's strictly-sequential walk. */}
                        <MenubarItem
                            onClick={onOpenUndoHistory}
                            disabled={!onOpenUndoHistory || !selectedFileKind}
                            className="gap-2 cursor-pointer"
                            title={selectedFileKind === "python" ? t("editItemUndoHistoryTip") : t("editItemUndoHistoryViewerTip")}
                        >
                            <History className="size-3.5 text-icon-info"/>
                            <span className="flex-1">{t("editItemUndoHistory")}</span>
                        </MenubarItem>
                        <MenubarSeparator/>
                        <MenubarItem onClick={onCut} disabled={!onCut || selectedFileKind !== "python"}
                                     className="gap-2 cursor-pointer"
                                     title={selectedFileKind === "python" ? t("editItemCutTip") : t("editItemCutDisabledTip").replace("{kind}", selectedFileKind ?? "non-Python")}>
                            <Scissors className="size-3.5 text-icon-info"/>
                            <span className="flex-1">{t("editItemCut")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘X</kbd>
                        </MenubarItem>
                        <MenubarItem onClick={onCopy} disabled={!onCopy || selectedFileKind !== "python"}
                                     className="gap-2 cursor-pointer"
                                     title={selectedFileKind === "python" ? t("editItemCopyTip") : t("editItemCopyDisabledTip")}>
                            <Copy className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("editItemCopy")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘C</kbd>
                        </MenubarItem>
                        <MenubarItem onClick={onPaste} disabled={!onPaste || selectedFileKind !== "python"}
                                     className="gap-2 cursor-pointer"
                                     title={selectedFileKind === "python" ? t("editItemPasteTip") : t("editItemPasteDisabledTip")}>
                            <ClipboardPaste className="size-3.5 text-icon-info"/>
                            <span className="flex-1">{t("editItemPaste")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘V</kbd>
                        </MenubarItem>
                        {/* the Win+V-style clipboard HISTORY — every text
              copied in the app, paste any past entry at the caret. */}
                        <MenubarItem onClick={onOpenClipboardHistory} disabled={!onOpenClipboardHistory}
                                     className="gap-2 cursor-pointer"
                                     title={t("editItemClipboardHistoryTip")}>
                            <ClipboardList className="size-3.5 text-violet-500"/>
                            <span className="flex-1">{t("editItemClipboardHistory")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌃⇧V</kbd>
                        </MenubarItem>
                        <MenubarSeparator/>
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {t("editSectionFindReplace")}
                        </MenubarLabel>
                        <MenubarItem onClick={onFind} disabled={!onFind || selectedFileKind !== "python"}
                                     className="gap-2 cursor-pointer"
                                     title={selectedFileKind === "python" ? t("editItemFindTip") : t("editItemFindDisabledTip")}>
                            <Search className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("editItemFind")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘F</kbd>
                        </MenubarItem>
                        <MenubarItem onClick={onReplace} disabled={!onReplace || selectedFileKind !== "python"}
                                     className="gap-2 cursor-pointer"
                                     title={selectedFileKind === "python" ? t("editItemReplaceTip") : t("editItemReplaceDisabledTip")}>
                            <Replace className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("editItemReplace")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘⌥F</kbd>
                        </MenubarItem>
                        <MenubarSeparator/>
                        <MenubarItem onClick={onFindInFiles} disabled={!onFindInFiles} className="gap-2 cursor-pointer"
                                     title={t("editItemFindInFilesTip")}>
                            <FileSearch className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">{t("editItemFindInFiles")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⇧⌥F</kbd>
                        </MenubarItem>
                        <MenubarSeparator/>
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {t("editSectionFormatLines")}
                        </MenubarLabel>
                        <MenubarItem onClick={onFormat} disabled={!onFormat || !caps.canFormat || !!formatBusy}
                                     className="gap-2 cursor-pointer"
                                     title={caps.canFormat ? (selectedFileKind === "python" ? t("editItemFormatTipPy") : selectedFileKind === "html" ? t("editItemFormatTipHtml") : t("editItemFormatTipGeneric")) : t("editItemFormatDisabledTip")}>
                            {formatBusy === "format" ? <Loader2 className="size-3.5 animate-spin text-emerald-500"/> : <AlignLeft className="size-3.5 text-emerald-500"/>}
                            <span className="flex-1">{formatBusy === "format" ? t("editItemFormatting") : t("editItemFormat")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘⇧F</kbd>
                        </MenubarItem>
                        {/* organize imports — ruff's import-block pass, gated to Python
              files exactly like Format Document's kind gating (ruff
              only; no black fallback for import organization). */}
                        <MenubarItem
                            onClick={onOrganizeImports}
                            disabled={!onOrganizeImports || selectedFileKind !== "python"}
                            className="gap-2 cursor-pointer"
                            title={selectedFileKind === "python" ? t("editItemOrganizeImportsTip") : t("editItemOrganizeImportsDisabledTip")}
                        >
                            <ListOrdered className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">{t("editItemOrganizeImports")}</span>
                        </MenubarItem>
                        {/* auto-indent = re-indent to the CONFIGURED
              style (tabs/spaces + width) — unlike Format (black/ruff,
              needs an installed tool) this always works and only
              touches leading whitespace. */}
                        <MenubarItem onClick={onAutoIndent} disabled={!onAutoIndent || !caps.canFormat || !!formatBusy}
                                     className="gap-2 cursor-pointer"
                                     title={caps.canFormat ? (selectedFileKind === "python" ? t("editItemAutoIndentTipPy") : t("editItemAutoIndentTipGeneric")) : t("editItemAutoIndentDisabledTip")}>
                            {formatBusy === "indent" ? <Loader2 className="size-3.5 animate-spin text-icon-info"/> : <IndentIncrease className="size-3.5 text-icon-info"/>}
                            <span className="flex-1">{formatBusy === "indent" ? t("editItemReindenting") : t("editItemAutoIndent")}</span>
                        </MenubarItem>
                        {/* Lines & Case ▸ — the editor's line utilities
              (same actions as the editor right-click's Edit ▸). */}
                        <MirroredSub value="edit-lines-case">
                            <MenubarSubTrigger className="gap-2 cursor-pointer"
                                               title={t("editItemLinesCaseTip")}>
                                <AlignLeft className="size-3.5 text-icon-info"/>
                                <span className="flex-1">{t("editItemLinesCase")}</span>
                            </MenubarSubTrigger>
                            <MenubarSubContent className="w-56">
                                <MenubarItem onClick={() => onEditorAction?.("toggleComment")}
                                             disabled={!onEditorAction} className="gap-2 cursor-pointer"
                                             title={t("editItemToggleCommentTip")}>
                                    <Hash className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">{t("editItemToggleComment")}</span>
                                    <kbd className="text-[9px] text-muted-foreground">⌘/</kbd>
                                </MenubarItem>
                                <MenubarItem onClick={() => onEditorAction?.("duplicateLine")}
                                             disabled={!onEditorAction} className="gap-2 cursor-pointer"
                                             title={t("editItemDuplicateLineTip")}>
                                    <Copy className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">{t("editItemDuplicateLine")}</span>
                                    <kbd className="text-[9px] text-muted-foreground">⇧⌥↓</kbd>
                                </MenubarItem>
                                <MenubarSeparator/>
                                <MenubarItem onClick={() => onEditorAction?.("moveLineUp")} disabled={!onEditorAction}
                                             className="gap-2 cursor-pointer"
                                             title={t("editItemMoveLineUpTip")}>
                                    <ChevronUp className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">{t("editItemMoveLineUp")}</span>
                                    <kbd className="text-[9px] text-muted-foreground">⌘⇧↑</kbd>
                                </MenubarItem>
                                <MenubarItem onClick={() => onEditorAction?.("moveLineDown")} disabled={!onEditorAction}
                                             className="gap-2 cursor-pointer"
                                             title={t("editItemMoveLineDownTip")}>
                                    <ChevronDown className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">{t("editItemMoveLineDown")}</span>
                                    <kbd className="text-[9px] text-muted-foreground">⌘⇧↓</kbd>
                                </MenubarItem>
                                {/* ── The line tools the editor's right-click Edit ▸ always
had — now in the navbar too. Same imperative methods,
same undoable buffer writes. ── */}
                                <MenubarSeparator/>
                                <MenubarItem onClick={() => onEditorAction?.("deleteLines")} disabled={!onEditorAction}
                                             className="gap-2 cursor-pointer"
                                             title={t("editItemDeleteLineTip")}>
                                    <SquareX className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">{t("editItemDeleteLine")}</span>
                                    <kbd className="text-[9px] text-muted-foreground">⌘⌫</kbd>
                                </MenubarItem>
                                <MenubarItem onClick={() => onEditorAction?.("joinLines")} disabled={!onEditorAction}
                                             className="gap-2 cursor-pointer"
                                             title={t("editItemJoinLinesTip")}>
                                    <Merge className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">{t("editItemJoinLines")}</span>
                                </MenubarItem>
                                {/* the join twin + the surround-with family. */}
                                <MenubarItem onClick={() => onEditorAction?.("splitLines")} disabled={!onEditorAction}
                                             className="gap-2 cursor-pointer"
                                             title={t("editItemSplitLinesTip")}>
                                    <FoldVertical className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">{t("editItemSplitLines")}</span>
                                </MenubarItem>
                                <MirroredSub value="edit-surround-with">
                                    <MenubarSubTrigger className="gap-2 cursor-pointer"
                                                       title={t("editItemSurroundWithTip")}>
                                        <Braces className="size-3.5 text-icon-info"/>
                                        <span className="flex-1">{t("editItemSurroundWith")}</span>
                                    </MenubarSubTrigger>
                                    <MenubarSubContent className="w-52">
                                        {([
                                            ["surroundQuotes", "\"quotes\""],
                                            ["surroundParens", "(parentheses)"],
                                            ["surroundBrackets", "[brackets]"],
                                            ["surroundBraces", "{braces}"],
                                        ] as const).map(([action, label]) => (
                                            <MenubarItem
                                                key={action}
                                                onClick={() => onEditorAction?.(action)}
                                                disabled={!onEditorAction}
                                                className="gap-2 cursor-pointer"
                                                title={t("editItemSurroundTip").replace("{what}", label)}
                                            >
                                                <Braces className="size-3.5 text-muted-foreground"/>
                                                <span className="flex-1 font-mono">{label}</span>
                                            </MenubarItem>
                                        ))}
                                    </MenubarSubContent>
                                </MirroredSub>
                                <MenubarItem onClick={() => onEditorAction?.("sortLines")} disabled={!onEditorAction}
                                             className="gap-2 cursor-pointer"
                                             title={t("editItemSortLinesTip")}>
                                    <ArrowDownAZ className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">{t("editItemSortLines")}</span>
                                </MenubarItem>
                                <MenubarItem onClick={() => onEditorAction?.("uniqueLines")} disabled={!onEditorAction}
                                             className="gap-2 cursor-pointer"
                                             title={t("editItemUniqueLinesTip")}>
                                    <CopyMinus className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">{t("editItemUniqueLines")}</span>
                                </MenubarItem>
                                <MenubarItem onClick={() => onEditorAction?.("reverseLines")} disabled={!onEditorAction}
                                             className="gap-2 cursor-pointer"
                                             title={t("editItemReverseLinesTip")}>
                                    <ArrowUpDown className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">{t("editItemReverseLines")}</span>
                                </MenubarItem>
                                <MenubarItem onClick={() => onEditorAction?.("shuffleLines")} disabled={!onEditorAction}
                                             className="gap-2 cursor-pointer"
                                             title={t("editItemShuffleLinesTip")}>
                                    <Shuffle className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">{t("editItemShuffleLines")}</span>
                                </MenubarItem>
                                <MenubarSeparator/>
                                <MenubarItem onClick={() => onEditorAction?.("selectAll")} disabled={!onEditorAction}
                                             className="gap-2 cursor-pointer" title={t("editItemSelectAllTip")}>
                                    <TextSelect className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">{t("editItemSelectAll")}</span>
                                    <kbd className="text-[9px] text-muted-foreground">⌘A</kbd>
                                </MenubarItem>
                                <MenubarItem onClick={() => onEditorAction?.("copyAsMarkdown")}
                                             disabled={!onEditorAction} className="gap-2 cursor-pointer"
                                             title={t("editItemCopyAsMarkdownTip")}>
                                    <Braces className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">{t("editItemCopyAsMarkdown")}</span>
                                </MenubarItem>
                                <MenubarSeparator/>
                                <MenubarItem onClick={() => onEditorAction?.("upper")} disabled={!onEditorAction}
                                             className="gap-2 cursor-pointer"
                                             title={t("editItemUppercaseTip")}>
                                    <Type className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">UPPERCASE</span>
                                </MenubarItem>
                                <MenubarItem onClick={() => onEditorAction?.("lower")} disabled={!onEditorAction}
                                             className="gap-2 cursor-pointer"
                                             title={t("editItemLowercaseTip")}>
                                    <Type className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">lowercase</span>
                                </MenubarItem>
                                <MenubarItem onClick={() => onEditorAction?.("title")} disabled={!onEditorAction}
                                             className="gap-2 cursor-pointer"
                                             title={t("editItemTitleCaseTip")}>
                                    <Type className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">Title Case</span>
                                </MenubarItem>
                                {/* identifier-style case conversions (the
                  classic case-converters
                  family) — match the app's own naming-style engine. */}
                                <MenubarItem onClick={() => onEditorAction?.("camel")} disabled={!onEditorAction}
                                             className="gap-2 cursor-pointer"
                                             title={t("editItemCamelCaseTip")}>
                                    <Type className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">camelCase</span>
                                </MenubarItem>
                                <MenubarItem onClick={() => onEditorAction?.("pascal")} disabled={!onEditorAction}
                                             className="gap-2 cursor-pointer"
                                             title={t("editItemPascalCaseTip")}>
                                    <Type className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">PascalCase</span>
                                </MenubarItem>
                                <MenubarItem onClick={() => onEditorAction?.("snake")} disabled={!onEditorAction}
                                             className="gap-2 cursor-pointer"
                                             title={t("editItemSnakeCaseTip")}>
                                    <Type className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">snake_case</span>
                                </MenubarItem>
                                <MenubarItem onClick={() => onEditorAction?.("kebab")} disabled={!onEditorAction}
                                             className="gap-2 cursor-pointer"
                                             title={t("editItemKebabCaseTip")}>
                                    <Type className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">kebab-case</span>
                                </MenubarItem>
                                <MenubarItem onClick={() => onEditorAction?.("constant")} disabled={!onEditorAction}
                                             className="gap-2 cursor-pointer"
                                             title={t("editItemConstantCaseTip")}>
                                    <Type className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">CONSTANT_CASE</span>
                                </MenubarItem>
                                <MenubarSeparator/>
                                <MenubarItem onClick={() => onEditorAction?.("trimTrailing")} disabled={!onEditorAction}
                                             className="gap-2 cursor-pointer"
                                             title={t("editItemTrimTrailingTip")}>
                                    <Eraser className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">{t("editItemTrimTrailing")}</span>
                                </MenubarItem>
                                <MenubarItem onClick={() => onEditorAction?.("foldAll")} disabled={!onEditorAction}
                                             className="gap-2 cursor-pointer"
                                             title={t("editItemFoldAllTip")}>
                                    <FoldVertical className="size-3.5 text-icon-info"/>
                                    <span className="flex-1">{t("editItemFoldAll")}</span>
                                </MenubarItem>
                                <MenubarItem onClick={() => onEditorAction?.("unfoldAll")} disabled={!onEditorAction}
                                             className="gap-2 cursor-pointer"
                                             title={t("editItemUnfoldAllTip")}>
                                    <UnfoldVertical className="size-3.5 text-icon-info"/>
                                    <span className="flex-1">{t("editItemUnfoldAll")}</span>
                                </MenubarItem>
                            </MenubarSubContent>
                        </MirroredSub>
                        {/* Screenshots ▸ — the screenshot trio (window / whole-file code /
              screen region) plus the studio. Each opens the Screenshot
              Studio with the screenshot already firing; the studio offers
              Save To File (project path), Download and Copy, at the
              configured storage DPI + file extension (Settings →
              Capture). Naming: the camera family says "Screenshot" —
              plain "Capture" stays with the per-run capture picker. */}
                        <MenubarSeparator/>
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {t("editSectionScreenshots")}
                        </MenubarLabel>
                        <MenubarItem onClick={() => onScreenshot?.("window")} disabled={!onScreenshot}
                                     className="gap-2 cursor-pointer"
                                     title={t("editItemScreenshotWindowTip")}>
                            <Camera className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">{t("editItemScreenshotWindow")}</span>
                        </MenubarItem>
                        <MenubarItem onClick={() => onScreenshot?.("code")} disabled={!onScreenshot}
                                     className="gap-2 cursor-pointer"
                                     title={t("editItemScreenshotCodeTip")}>
                            <ImageIcon className="size-3.5 text-icon-info"/>
                            <span className="flex-1">{t("editItemScreenshotCode")}</span>
                        </MenubarItem>
                        <MenubarItem onClick={() => onScreenshot?.("selection")} disabled={!onScreenshot}
                                     className="gap-2 cursor-pointer"
                                     title={t("editItemScreenshotRegionTip")}>
                            <MousePointerSquareDashed className="size-3.5 text-amber-500"/>
                            <span className="flex-1">{t("editItemScreenshotRegion")}</span>
                        </MenubarItem>
                    </MenubarContent>
                </MenubarMenu>

                {/* ─── View menu ─────────────────────────────────────────── */}
                {/* REORGANIZED. The menu had grown into a flat ~20-item
          list; it now reads in labeled groups — Layout (panels + zen /
          fullscreen), Navigate, an Editor ▸ submenu (every code-chrome
          toggle in one place), Zoom, and Refresh. Same items, same
          handlers, same shortcuts — only the grouping is new. */}
                <MenubarMenu value="view">
                    <MenubarTrigger asChild title={t("viewItemTriggerTip")}>
                        <Button variant="ghost" size="sm" className="h-7 px-2.5 text-xs font-medium" role="menuitem">
                            {t("menuView")}
                        </Button>
                    </MenubarTrigger>
                    <MenubarContent align="start" className="w-60">
                        {/* ── Layout ─────────────────────────────────────────────── */}
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground px-2">
                            {t("viewSectionLayout")}
                        </MenubarLabel>
                        <MenubarCheckboxItem
                            checked={!!sidebarVisible}
                            onCheckedChange={() => onToggleSidebar?.()}
                            disabled={!onToggleSidebar}
                            className="gap-2 cursor-pointer"
                            title={sidebarVisible ? t("viewItemSidebarHideTip") : t("viewItemSidebarShowTip")}
                        >
                            <SidebarIcon className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("viewItemSidebar")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘B</kbd>
                        </MenubarCheckboxItem>
                        <MenubarCheckboxItem
                            checked={!!bottomPanelOpen}
                            onCheckedChange={() => onToggleBottomPanel?.()}
                            disabled={!onToggleBottomPanel}
                            className="gap-2 cursor-pointer"
                            title={bottomPanelOpen ? t("viewItemBottomPanelHideTip") : t("viewItemBottomPanelShowTip")}
                        >
                            <PanelBottom className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("viewItemBottomPanel")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘J</kbd>
                        </MenubarCheckboxItem>
                        {/* integrated terminal panel toggle (⌘`). */}
                        <MenubarCheckboxItem
                            checked={!!terminalPanelOpen}
                            onCheckedChange={() => onToggleTerminalPanel?.()}
                            disabled={!onToggleTerminalPanel}
                            className="gap-2 cursor-pointer"
                            title={terminalPanelOpen ? t("viewItemTerminalPanelHideTip") : t("viewItemTerminalPanelShowTip")}
                        >
                            <TerminalSquare className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("viewItemTerminalPanel")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘`</kbd>
                        </MenubarCheckboxItem>
                        {/* Clear the terminal — moved here from the old Terminal
              menu (its other items duplicated the Run / Tools menus,
              which is eliminated). */}
                        <MenubarItem onClick={onTerminalClear} disabled={!onTerminalClear}
                                     className="gap-2 cursor-pointer"
                                     title={t("viewItemClearTerminalTip")}>
                            <Eraser className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("viewItemClearTerminal")}</span>
                        </MenubarItem>
                        {/* AI chat toggle (was only the right-edge button). */}
                        <MenubarCheckboxItem
                            checked={!!aiChatOpen}
                            onCheckedChange={() => onToggleAiChat?.()}
                            disabled={!onToggleAiChat}
                            className="gap-2 cursor-pointer"
                            title={aiChatOpen ? t("viewItemAiChatHideTip") : t("viewItemAiChatShowTip")}
                        >
                            <Sparkles className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("viewItemAiChat")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘⇧L</kbd>
                        </MenubarCheckboxItem>
                        <MenubarCheckboxItem
                            checked={bottomTabsPosition === "top"}
                            onCheckedChange={() => onToggleBottomTabsPosition?.()}
                            disabled={!onToggleBottomTabsPosition}
                            className="gap-2 cursor-pointer"
                            title={bottomTabsPosition === "top" ? t("viewItemTabsOnTopLeftTip") : t("viewItemTabsOnTopTip")}
                        >
                            <PanelBottom className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("viewItemTabsOnTop")}</span>
                        </MenubarCheckboxItem>
                        <MenubarSeparator/>
                        <MenubarCheckboxItem
                            checked={!!distractionFree}
                            onCheckedChange={() => onToggleDistractionFree?.()}
                            disabled={!onToggleDistractionFree}
                            className="gap-2 cursor-pointer pl-2"
                            title={distractionFree ? t("viewItemDistractionFreeExitTip") : t("viewItemDistractionFreeTip")}
                        >
                            <Maximize2 className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("viewItemDistractionFree")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⇧F11</kbd>
                        </MenubarCheckboxItem>
                        {/* Touch mode — the coarse-pointer layout aid (bigger hit targets + wider scrollbars); a tablet/phone toggle that composes with distraction-free. */}
                        <MenubarCheckboxItem
                            checked={!!touchMode}
                            onCheckedChange={() => onToggleTouchMode?.()}
                            disabled={!onToggleTouchMode}
                            className="gap-2 cursor-pointer pl-2"
                            title={touchMode ? t("viewItemTouchModeExitTip") : t("viewItemTouchModeTip")}
                        >
                            <TabletSmartphone className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("viewItemTouchMode")}</span>
                        </MenubarCheckboxItem>
                        {/* browser fullscreen (plain F11 — distinct from
              distraction-free ⇧F11, which is the app-level zen mode). */}
                        <MenubarItem
                            onClick={() => onToggleFullscreen?.()}
                            disabled={!onToggleFullscreen}
                            className="gap-2 cursor-pointer"
                            title={t("viewItemFullscreenTip")}
                        >
                            <Expand className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("viewItemFullscreen")}</span>
                            <kbd className="text-[9px] text-muted-foreground">F11</kbd>
                        </MenubarItem>
                        {/* The old "Navigate" section was removed — its items
              duplicated the merged Run ▸ Navigation menu (Go to File
              ⌘K, Go to Symbol ⌘R); Local file history moved there
              too. One navigation surface, no repeats. */}
                        {/* ── Editor ▸ (all code-chrome toggles in one submenu) ──── */}
                        <MenubarSeparator/>
                        <MirroredSub value="view-editor">
                            <MenubarSubTrigger className="gap-2 cursor-pointer"
                                               title={t("viewItemEditorTip")}>
                                <Code2 className="size-3.5 text-muted-foreground"/>
                                <span className="flex-1">{t("viewItemEditor")}</span>
                            </MenubarSubTrigger>
                            <MenubarSubContent className="w-60">
                                {/* editor chrome toggles (settings-driven). */}
                                <MenubarCheckboxItem
                                    checked={!!codeWordWrap}
                                    onCheckedChange={() => onToggleCodeWordWrap?.()}
                                    disabled={!onToggleCodeWordWrap}
                                    className="gap-2 cursor-pointer"
                                    title={codeWordWrap ? t("viewItemWordWrapOffTip") : t("viewItemWordWrapOnTip")}
                                >
                                    <WrapText className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">{t("viewItemWordWrap")}</span>
                                </MenubarCheckboxItem>
                                <MenubarCheckboxItem
                                    checked={!!minimapEnabled}
                                    onCheckedChange={() => onToggleMinimap?.()}
                                    disabled={!onToggleMinimap}
                                    className="gap-2 cursor-pointer"
                                    title={minimapEnabled ? t("viewItemMinimapHideTip") : t("viewItemMinimapShowTip")}
                                >
                                    <MapPin className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">{t("viewItemMinimap")}</span>
                                </MenubarCheckboxItem>
                                {/* the remaining editor chrome toggles —
                  previously only reachable via Settings → Editor. */}
                                <MenubarCheckboxItem
                                    checked={!!lineNumbers}
                                    onCheckedChange={() => onToggleLineNumbers?.()}
                                    disabled={!onToggleLineNumbers}
                                    className="gap-2 cursor-pointer"
                                    title={lineNumbers ? t("viewItemLineNumbersHideTip") : t("viewItemLineNumbersShowTip")}
                                >
                                    <ListOrdered className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">{t("viewItemLineNumbers")}</span>
                                </MenubarCheckboxItem>
                                <MenubarCheckboxItem
                                    checked={!!indentGuides}
                                    onCheckedChange={() => onToggleIndentGuides?.()}
                                    disabled={!onToggleIndentGuides}
                                    className="gap-2 cursor-pointer"
                                    title={indentGuides ? t("viewItemIndentGuidesHideTip") : t("viewItemIndentGuidesShowTip")}
                                >
                                    <MoveHorizontal className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">{t("viewItemIndentGuides")}</span>
                                </MenubarCheckboxItem>
                                <MenubarCheckboxItem
                                    checked={!!stickyScroll}
                                    onCheckedChange={() => onToggleStickyScroll?.()}
                                    disabled={!onToggleStickyScroll}
                                    className="gap-2 cursor-pointer"
                                    title={stickyScroll ? t("viewItemStickyScrollOffTip") : t("viewItemStickyScrollOnTip")}
                                >
                                    <Pin className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">{t("viewItemStickyScroll")}</span>
                                </MenubarCheckboxItem>
                                {/* typewriter scrolling — the caret stays
                  vertically centered while typing (writers' mode). */}
                                <MenubarCheckboxItem
                                    checked={!!typewriterScroll}
                                    onCheckedChange={() => onToggleTypewriterScroll?.()}
                                    disabled={!onToggleTypewriterScroll}
                                    className="gap-2 cursor-pointer"
                                    title={typewriterScroll ? t("viewItemTypewriterScrollingOffTip") : t("viewItemTypewriterScrollingOnTip")}
                                >
                                    <Type className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">{t("viewItemTypewriterScrolling")}</span>
                                </MenubarCheckboxItem>
                                {/* code folding joins the View menu. */}
                                <MenubarCheckboxItem
                                    checked={!!codeFolding}
                                    onCheckedChange={() => onToggleCodeFolding?.()}
                                    disabled={!onToggleCodeFolding}
                                    className="gap-2 cursor-pointer"
                                    title={codeFolding ? t("viewItemCodeFoldingOffTip") : t("viewItemCodeFoldingOnTip")}
                                >
                                    <FoldVertical className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">{t("viewItemCodeFolding")}</span>
                                </MenubarCheckboxItem>
                                {/* The ruler is not cyclable from here — its column AND
                  width live ONLY in Settings → Editor (ruler config
                  belongs in the config dialog, not the navbar). */}
                                {/* whitespace + current-line (formerly only
                  in the Accessibility submenu / Settings). */}
                                <MenubarCheckboxItem
                                    checked={!!a11yState?.showWhitespace}
                                    onCheckedChange={() => onToggleShowWhitespace?.()}
                                    disabled={!onToggleShowWhitespace}
                                    className="gap-2 cursor-pointer"
                                    title={a11yState?.showWhitespace ? t("viewItemWhitespaceHideTip") : t("viewItemWhitespaceShowTip")}
                                >
                                    <Space className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">{t("viewItemWhitespace")}</span>
                                </MenubarCheckboxItem>
                                <MenubarCheckboxItem
                                    checked={!!a11yState?.highlightCurrentLine}
                                    onCheckedChange={() => onToggleHighlightCurrentLine?.()}
                                    disabled={!onToggleHighlightCurrentLine}
                                    className="gap-2 cursor-pointer"
                                    title={a11yState?.highlightCurrentLine ? t("viewItemHighlightLineOffTip") : t("viewItemHighlightLineOnTip")}
                                >
                                    <Highlighter className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">{t("viewItemHighlightLine")}</span>
                                </MenubarCheckboxItem>
                                <MenubarCheckboxItem
                                    checked={!!spellCheck}
                                    onCheckedChange={() => onToggleSpellCheck?.()}
                                    disabled={!onToggleSpellCheck}
                                    className="gap-2 cursor-pointer"
                                    title={spellCheck ? t("viewItemSpellCheckOffTip") : t("viewItemSpellCheckOnTip")}
                                >
                                    <SpellCheck2 className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">{t("viewItemSpellCheck")}</span>
                                </MenubarCheckboxItem>
                            </MenubarSubContent>
                        </MirroredSub>
                        {/* ── Zoom ────────────────────────────────────────────────── */}
                        <MenubarSeparator/>
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground px-2">
                            {t("viewSectionZoom")}
                        </MenubarLabel>
                        <MenubarItem onClick={onIncreaseFontSize} disabled={!onIncreaseFontSize}
                                     className="gap-2 cursor-pointer" title={t("viewItemIncreaseFontTip")}>
                            <ZoomIn className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("viewItemIncreaseFont")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘=</kbd>
                        </MenubarItem>
                        <MenubarItem onClick={onDecreaseFontSize} disabled={!onDecreaseFontSize}
                                     className="gap-2 cursor-pointer" title={t("viewItemDecreaseFontTip")}>
                            <ZoomOut className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("viewItemDecreaseFont")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘-</kbd>
                        </MenubarItem>
                        {/* reset — ⌘0 / the same default Settings → Editor starts from. */}
                        <MenubarItem onClick={onResetFontSize} disabled={!onResetFontSize}
                                     className="gap-2 cursor-pointer"
                                     title={t("viewItemResetFontTip")}>
                            <RotateCcw className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("viewItemResetFont")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘0</kbd>
                        </MenubarItem>
                        {/* ── Project ─────────────────────────────────────────────── */}
                        <MenubarSeparator/>
                        <MenubarItem onClick={onRefresh} disabled={!onRefresh || refreshing}
                                     className="gap-2 cursor-pointer" title={t("viewItemRefreshProjectTip")}>
                            <RefreshCw className={cn("size-3.5 text-muted-foreground", refreshing && "animate-spin")}/>
                            <span className="flex-1">{t("viewItemRefreshProject")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘⇧R</kbd>
                        </MenubarItem>
                    </MenubarContent>
                </MenubarMenu>

                {/* ─── Window menu ─────────────────────────────
          Named layout presets (Editor+Output / Editor+Terminal /
          Triple / Zen), per-panel visibility checks, split-pane toggle
          and reset — plus the navbar cycler's twin. */}
                <MenubarMenu value="window">
                    <MenubarTrigger asChild title={t("windowItemTriggerTip")}>
                        <Button variant="ghost" size="sm" className="h-7 px-2.5 text-xs font-medium" role="menuitem">
                            {t("menuWindow")}
                        </Button>
                    </MenubarTrigger>
                    <MenubarContent align="start" className="w-64">
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground px-2">
                            {t("windowSectionPresets")}
                        </MenubarLabel>
                        {LAYOUT_PRESETS.map((preset) => (
                            <MenubarItem
                                key={preset.id}
                                onClick={() => onApplyLayoutPreset?.(preset.id)}
                                disabled={!onApplyLayoutPreset}
                                className="gap-2 cursor-pointer"
                                title={preset.description}
                            >
                                {layoutPresetId === preset.id ? (
                                    <Check className="size-3.5 text-emerald-500"/>
                                ) : (
                                    <LayoutGrid className="size-3.5 text-muted-foreground"/>
                                )}
                                <span className="flex-1">{preset.label}</span>
                            </MenubarItem>
                        ))}
                        {/* Workspace Sessions — named surface snapshots (open
              tabs + panes + panels) restorable per activity. */}
                        <MenubarSeparator/>
                        <MenubarItem
                            onClick={onOpenWorkspaceSessions}
                            disabled={!onOpenWorkspaceSessions}
                            className="gap-2 cursor-pointer"
                            title={t("windowItemWorkspaceSessionsTip")}
                        >
                            <FolderOpen className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">{t("windowItemWorkspaceSessions")}</span>
                        </MenubarItem>
                        <MenubarSeparator/>
                        <MenubarItem onClick={onCycleLayoutPreset} disabled={!onCycleLayoutPreset}
                                     className="gap-2 cursor-pointer"
                                     title={t("windowItemNextPresetTip")}>
                            <Shuffle className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("windowItemNextPreset")}</span>
                        </MenubarItem>
                        <MenubarSeparator/>
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground px-2">
                            {t("windowSectionPanels")}
                        </MenubarLabel>
                        <MenubarCheckboxItem
                            checked={!!splitPaneOpen}
                            onCheckedChange={() => onToggleSplitPane?.()}
                            disabled={!onToggleSplitPane}
                            className="gap-2 cursor-pointer"
                            title={t("windowItemSplitPaneTip")}
                        >
                            <Columns2 className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("windowItemSplitPane")}</span>
                        </MenubarCheckboxItem>
                        <MenubarCheckboxItem
                            checked={!!aiChatOpen}
                            onCheckedChange={() => onToggleAiChat?.()}
                            disabled={!onToggleAiChat}
                            className="gap-2 cursor-pointer"
                            title={t("windowItemAiChatTip")}
                        >
                            <Sparkles className="size-3.5 text-purple-500"/>
                            <span className="flex-1">{t("viewItemAiChat")}</span>
                        </MenubarCheckboxItem>
                        <MenubarSeparator/>
                        <MenubarItem onClick={onToggleDistractionFree} disabled={!onToggleDistractionFree}
                                     className="gap-2 cursor-pointer"
                                     title={t("windowItemZenTip")}>
                            <Eye className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("windowItemZen")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⇧F11</kbd>
                        </MenubarItem>
                        <MenubarSeparator/>
                        <MenubarItem onClick={onResetLayout} disabled={!onResetLayout} className="gap-2 cursor-pointer"
                                     title={t("windowItemResetLayoutTip")}>
                            <RotateCcw className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("windowItemResetLayout")}</span>
                        </MenubarItem>
                    </MenubarContent>
                </MenubarMenu>

                {/* ─── Terminal menu ────────────────────────────
          Session management for the integrated terminal — new shell /
          Python sessions, clear / kill, send-selection, focus. The
          commands reach the panel via the praxam:terminal-command
          event. */}
                <MenubarMenu value="terminal">
                    <MenubarTrigger asChild title={t("terminalItemTriggerTip")}>
                        <Button variant="ghost" size="sm" className="h-7 px-2.5 text-xs font-medium" role="menuitem">
                            {t("menuTerminal")}
                            {terminalSessionCount != null && terminalSessionCount > 0 && (
                                <span
                                    className="ml-1 rounded-full bg-muted px-1.5 text-[9px] tabular-nums">{terminalSessionCount}</span>
                            )}
                        </Button>
                    </MenubarTrigger>
                    <MenubarContent align="start" className="w-64">
                        {/* Session gating — the management items below need a
              LIVE session (the terminal twin of Run & Go's "nothing
              runnable selected" disable); new-session + focus stay on
              because they are how a session comes to exist. */}
                        {(() => {
                            const noSessions = terminalSessionCount == null || terminalSessionCount < 1;
                            return (
                                <>
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground px-2">
                            {t("terminalSectionSessions")}
                        </MenubarLabel>
                        <MenubarItem onClick={() => onTerminalCommand?.("new-shell")} disabled={!onTerminalCommand}
                                     className="gap-2 cursor-pointer"
                                     title={t("terminalItemNewShellTip")}>
                            <SquareTerminal className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("terminalItemNewShell")}</span>
                        </MenubarItem>
                        <MenubarItem onClick={() => onTerminalCommand?.("new-python")} disabled={!onTerminalCommand}
                                     className="gap-2 cursor-pointer" title={t("terminalItemNewPythonTip")}>
                            <TerminalSquare className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">{t("terminalItemNewPython")}</span>
                        </MenubarItem>
                        <MenubarSeparator/>
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground px-2">
                            {t("terminalSectionManage")}
                        </MenubarLabel>
                        <MenubarItem onClick={() => onTerminalCommand?.("clear")}
                                     disabled={!onTerminalCommand || noSessions}
                                     className="gap-2 cursor-pointer"
                                     title={noSessions ? t("terminalItemNoSessionTip") : t("terminalItemClearActiveTip")}>
                            <Eraser className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("terminalItemClearActive")}</span>
                        </MenubarItem>
                        <MenubarItem onClick={() => onTerminalCommand?.("kill-active")}
                                     disabled={!onTerminalCommand || noSessions}
                                     className="gap-2 cursor-pointer"
                                     title={noSessions ? t("terminalItemNoSessionTip") : t("terminalItemKillActiveTip")}>
                            <SquareX className="size-3.5 text-red-500"/>
                            <span className="flex-1">{t("terminalItemKillActive")}</span>
                        </MenubarItem>
                        <MenubarItem onClick={() => onTerminalCommand?.("kill-all")}
                                     disabled={!onTerminalCommand || noSessions}
                                     className="gap-2 cursor-pointer text-red-600 dark:text-red-400 cursor-pointer"
                                     title={noSessions ? t("terminalItemNoSessionTip") : t("terminalItemKillAllTip")}>
                            <SquareX className="size-3.5 text-red-500"/>
                            <span className="flex-1">{t("terminalItemKillAll")}</span>
                        </MenubarItem>
                        <MenubarSeparator/>
                        <MenubarItem onClick={() => onTerminalCommand?.("send-selection")}
                                     disabled={!onTerminalCommand || noSessions}
                                     className="gap-2 cursor-pointer"
                                     title={noSessions ? t("terminalItemNoSessionTip") : t("terminalItemSendSelectionTip")}>
                            <ArrowRightLeft className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("terminalItemSendSelection")}</span>
                        </MenubarItem>
                        <MenubarItem onClick={() => onTerminalCommand?.("focus")} disabled={!onTerminalCommand}
                                     className="gap-2 cursor-pointer" title={t("terminalItemFocusTip")}>
                            <TerminalSquare className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("terminalItemFocus")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘`</kbd>
                        </MenubarItem>
                        <MenubarSeparator/>
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground px-2">
                            Remote &amp; containers
                        </MenubarLabel>
                        <MenubarItem onClick={() => setDockerOpen(true)} className="gap-2 cursor-pointer"
                                     title="The local daemon's containers through a strict-allowlist docker CLI bridge — list, tail-100 logs, and start / stop / restart with confirmation (read-only first)">
                            <Container className="size-3.5 text-icon-info"/>
                            <span className="flex-1">Docker Containers…</span>
                        </MenubarItem>
                        <MenubarItem onClick={() => setSshOpen(true)} className="gap-2 cursor-pointer"
                                     title="Run commands on a remote host over SSH (key or agent auth — no passwords stored), stream the output, and scp the current file. The IDE itself stays local.">
                            <TerminalSquare className="size-3.5 text-teal-600"/>
                            <span className="flex-1">SSH Remote…</span>
                        </MenubarItem>
                                </>
                            );
                        })()}
                    </MenubarContent>
                </MenubarMenu>

                {/* ─── Bookmarks menu ───────────────────────────
          One jump surface for the favorites (starred files) AND the
          editor line bookmarks, plus add/remove on the current line.
          The full management dialog stays in Go ▸ Bookmarks… */}
                <MenubarMenu value="bookmarks">
                    <MenubarTrigger asChild title={t("bookmarksItemTriggerTip")}>
                        <Button variant="ghost" size="sm" className="h-7 px-2.5 text-xs font-medium" role="menuitem">
                            {t("menuBookmarks")}
                        </Button>
                    </MenubarTrigger>
                    <MenubarContent align="start" className="w-64 max-h-[70vh] overflow-y-auto">
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground px-2">
                            {t("bookmarksSectionJumpTo")}
                        </MenubarLabel>
                        {(bookmarkEntries ?? []).slice(0, 12).map((entry) => (
                            <MenubarItem
                                key={entry.id}
                                onClick={() => entry.onJump?.()}
                                className="gap-2 cursor-pointer"
                                title={entry.hint}
                            >
                                {entry.icon ?? <Bookmark className="size-3.5 text-amber-500"/>}
                                <span className="flex-1 truncate">{entry.label}</span>
                                {entry.hint &&
                                  <span className="text-[9px] text-muted-foreground shrink-0">{entry.hint}</span>}
                            </MenubarItem>
                        ))}
                        {(bookmarkEntries ?? []).length === 0 && (
                            <p className="px-3 py-2 text-[11px] text-muted-foreground">
                                {t("bookmarksItemEmpty")}
                            </p>
                        )}
                        <MenubarSeparator/>
                        {/* "Bookmark this line" is gated by the file
              kind — line bookmarks only target the Python editor. */}
                        <MenubarItem
                            onClick={onAddLineBookmark}
                            disabled={!onAddLineBookmark || !caps.canBookmark}
                            className="gap-2 cursor-pointer"
                            title={caps.canBookmark ? t("bookmarksItemBookmarkLineTip") : t("bookmarksItemBookmarkLineDisabledTip").replace("{kind}", kindHint)}
                        >
                            <BookmarkPlus className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">{t("bookmarksItemBookmarkLine")}</span>
                        </MenubarItem>
                        <MenubarItem onClick={onOpenBookmarks} disabled={!onOpenBookmarks}
                                     className="gap-2 cursor-pointer" title={t("bookmarksItemAllTip")}>
                            <Bookmark className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("bookmarksItemAll")}</span>
                        </MenubarItem>
                    </MenubarContent>
                </MenubarMenu>

                {/* ─── Run & Go menu (merged) ──────────────────────────────
The former separate Run and Go menus duplicated each other's
neighborhood (and View ▸ Navigate repeated both); they are ONE
menu now: Execution on top, Navigation below — every option
appears exactly once. */}
                <MenubarMenu value="run">
                    <MenubarTrigger asChild title={t("runItemTriggerTip")}>
                        <Button variant="ghost" size="sm" className="h-7 px-2.5 text-xs font-medium" role="menuitem">
                            {t("menuRun")}
                        </Button>
                    </MenubarTrigger>
                    <MenubarContent align="start" className="w-64">
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {t("runSectionExecution")}
                        </MenubarLabel>
                        <MenubarItem onClick={onRun} disabled={!canRun || !caps.canRun || !onRun}
                                     className="gap-2 cursor-pointer"
                                     title={caps.canRun ? t("runItemRunScriptTip") : t("runItemRunScriptDisabledTip").replace("{kind}", kindHint)}>
                            <Play className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">{t("runItemRunScript")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘↵</kbd>
                        </MenubarItem>
                        <MenubarItem onClick={onStop} disabled={!canStop || !onStop} className="gap-2 cursor-pointer"
                                     title={t("runItemStopScriptTip")}>
                            <Square className="size-3.5 text-red-500"/>
                            <span className="flex-1">{t("runItemStopScript")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘.</kbd>
                        </MenubarItem>
                        <MenubarItem onClick={onRunAll} disabled={!canRunAll || !onRunAll}
                                     className="gap-2 cursor-pointer"
                                     title={t("runItemRunAllTip")}>
                            <Layers className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">{t("runItemRunAll")}</span>
                        </MenubarItem>
                        <MenubarItem onClick={onRunWithCoverage}
                                     disabled={!canRun || !caps.canRun || !onRunWithCoverage}
                                     className="gap-2 cursor-pointer"
                                     title={caps.canRun ? t("runItemRunWithCoverageTip") : t("runItemRunWithCoverageDisabledTip").replace("{kind}", kindHint)}>
                            <Crosshair className="size-3.5 text-amber-500"/>
                            <span className="flex-1">{t("runItemRunWithCoverage")}</span>
                        </MenubarItem>
                        {/* Console mode: the file runs in the persistent kernel, so
              imports/variables/figures survive every run. */}
                        <MenubarItem onClick={onRunInConsole}
                                     disabled={!canRun || !caps.canRunInConsole || !onRunInConsole}
                                     className="gap-2 cursor-pointer"
                                     title={caps.canRunInConsole ? t("runItemRunInConsoleTip") : t("runItemRunInConsoleDisabledTip").replace("{kind}", kindHint)}>
                            <SquareTerminal className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">{t("runItemRunInConsole")}</span>
                        </MenubarItem>
                        <MenubarItem onClick={onDebug} disabled={!onDebug || !caps.canRun}
                                     className="gap-2 cursor-pointer"
                                     title={caps.canRun ? t("runItemDebugPdbTip") : t("runItemDebugPdbDisabledTip").replace("{kind}", kindHint)}>
                            <Bug className="size-3.5 text-purple-500"/>
                            <span className="flex-1">{t("runItemDebugPdb")}</span>
                        </MenubarItem>
                        {/* Tutor View — a recorded run scrubbed step by step, drawing
              the stack, the heap and the references (the learner twin of
              the debug tools). */}
                        <MenubarItem
                            onClick={onRunTutorView}
                            disabled={!onRunTutorView || !caps.canRun}
                            className="gap-2 cursor-pointer"
                            title={t("runItemTutorViewTip")}
                        >
                            <GraduationCap className="size-3.5 text-violet-500"/>
                            <span className="flex-1">{t("runItemTutorView")}</span>
                        </MenubarItem>
                        {/* Time-travel debugging — record once, then scrub the
              timeline backward/forward and inspect any variable at any
              point (watchpoint history + time breakpoints). */}
                        <MenubarItem
                            onClick={onRunTimeTravel}
                            disabled={!onRunTimeTravel || !caps.canRun}
                            className="gap-2 cursor-pointer"
                            title={t("runItemTimeTravelTip")}
                        >
                            <History className="size-3.5 text-amber-500"/>
                            <span className="flex-1">{t("runItemTimeTravel")}</span>
                        </MenubarItem>
                        {/* The interpreter matrix — one script, several Pythons,
              side-by-side outputs + an automatic compatibility verdict. */}
                        <MenubarItem
                            onClick={onRunMultiPython}
                            disabled={!onRunMultiPython || !caps.canRun}
                            className="gap-2 cursor-pointer"
                            title={t("runItemMultiPythonTip")}
                        >
                            <Columns2 className="size-3.5 text-cyan-500"/>
                            <span className="flex-1">{t("runItemMultiPython")}</span>
                        </MenubarItem>
                        {/* Line & memory profiler — per-line timing heat overlays in
              the gutter + tracemalloc deltas per function. */}
                        <MenubarItem
                            onClick={onRunLineProfile}
                            disabled={!onRunLineProfile || !caps.canRun}
                            className="gap-2 cursor-pointer"
                            title={t("runItemLineProfileTip")}
                        >
                            <Gauge className="size-3.5 text-amber-500"/>
                            <span className="flex-1">{t("runItemLineProfile")}</span>
                        </MenubarItem>
                        {/* live view of everything executing on the server. */}
                        <MenubarItem onClick={onOpenRunQueue} disabled={!onOpenRunQueue}
                                     className="gap-2 cursor-pointer"
                                     title={t("runItemRunQueueTip")}>
                            <ListVideo className="size-3.5 text-icon-info"/>
                            <span className="flex-1">{t("runItemRunQueue")}</span>
                        </MenubarItem>
                        {/* interval scheduler for the current script. */}
                        <MenubarItem onClick={onOpenScheduler} disabled={!onOpenScheduler || !caps.canRun}
                                     className="gap-2 cursor-pointer"
                                     title={caps.canRun ? t("runItemScheduledRunsTip") : t("runItemScheduledRunsDisabledTip")}>
                            <CalendarClock className="size-3.5 text-icon-ai"/>
                            <span className="flex-1">{t("runItemScheduledRuns")}</span>
                        </MenubarItem>
                        {/* Notification quick-toggle — cycles Off → When tab hidden →
              Always. The full config stays in Settings → Python. */}
                        <MenubarItem
                            onClick={onCycleRunNotify}
                            disabled={!onCycleRunNotify}
                            className="gap-2 cursor-pointer"
                            title={runNotifyMode === "off" || !runNotifyMode ? t("runItemNotifyTipOff") : runNotifyMode === "hidden" ? t("runItemNotifyTipHidden") : t("runItemNotifyTipAlways")}
                        >
                            {runNotifyMode === "off" || !runNotifyMode ? (
                                <BellOff className="size-3.5 text-muted-foreground"/>
                            ) : (
                                <Bell className="size-3.5 text-icon-info"/>
                            )}
                            <span
                                className="flex-1">{t("runItemNotifyLabel")} {runNotifyMode === "off" || !runNotifyMode ? t("runItemNotifyOff") : runNotifyMode === "hidden" ? t("runItemNotifyHidden") : t("runItemNotifyAlways")}</span>
                        </MenubarItem>

                        <MenubarSeparator/>
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {t("runSectionNavigation")}
                        </MenubarLabel>
                        <MenubarItem onClick={onOpenSearch} disabled={!onOpenSearch} className="gap-2 cursor-pointer"
                                     title={t("runItemGoToFileTip")}>
                            <FileSearch className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">{t("runItemGoToFile")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘K</kbd>
                        </MenubarItem>
                        {/* The ⌘T "go to file" dialog (project-wide). */}
                        <MenubarItem onClick={onGoToFile} disabled={!onGoToFile} className="gap-2 cursor-pointer"
                                     title={t("runItemGoToFileProjectTip")}>
                            <FileCode2 className="size-3.5 text-icon-info"/>
                            <span className="flex-1">{t("runItemGoToFileProject")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘T</kbd>
                        </MenubarItem>
                        <MenubarItem onClick={onGoToLine} disabled={!onGoToLine || !caps.canGotoLine}
                                     className="gap-2 cursor-pointer"
                                     title={caps.canGotoLine ? t("runItemGoToLineTip") : t("runItemGoToLineDisabledTip")}>
                            <MapPin className="size-3.5 text-amber-500"/>
                            <span className="flex-1">{t("runItemGoToLine")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘G</kbd>
                        </MenubarItem>
                        <MenubarItem onClick={onOpenSymbolPalette} disabled={!onOpenSymbolPalette || !caps.canGotoLine}
                                     className="gap-2 cursor-pointer"
                                     title={caps.canGotoLine ? t("runItemGoToSymbolTip") : t("runItemGoToSymbolDisabledTip")}>
                            <FunctionSquare className="size-3.5 text-violet-500"/>
                            <span className="flex-1">{t("runItemGoToSymbol")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘R</kbd>
                        </MenubarItem>
                        <MenubarItem onClick={onOpenProjectSymbols} disabled={!onOpenProjectSymbols}
                                     className="gap-2 cursor-pointer"
                                     title={t("runItemGoToSymbolProjectTip")}>
                            <Layers className="size-3.5 text-icon-info"/>
                            <span className="flex-1">{t("runItemGoToSymbolProject")}</span>
                        </MenubarItem>
                        {/* Header ↔ Source (C/C++) — the ⌘⌥O pairing command: opens the same-stem header (from .c/.cpp/…) or source (from .h/.hpp). */}
                        <MenubarItem onClick={onToggleHeaderSource} disabled={!onToggleHeaderSource}
                                     className="gap-2 cursor-pointer"
                                     title={t("runItemToggleHeaderSourceTip")}>
                            <ArrowRightLeft className="size-3.5 text-icon-info"/>
                            <span className="flex-1">{t("runItemToggleHeaderSource")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘⌥O</kbd>
                        </MenubarItem>
                        {/* Back/forward + recent files — the navigation history. */}
                        <MenubarItem onClick={onNavBack} disabled={!onNavBack || !canNavBack}
                                     className="gap-2 cursor-pointer" title={t("runItemBackTip")}>
                            <ChevronLeft className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("runItemBack")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌃-</kbd>
                        </MenubarItem>
                        <MenubarItem onClick={onNavForward} disabled={!onNavForward || !canNavForward}
                                     className="gap-2 cursor-pointer" title={t("runItemForwardTip")}>
                            <ChevronRight className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("runItemForward")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌃⇧-</kbd>
                        </MenubarItem>
                        <MenubarItem onClick={onRecentFiles} disabled={!onRecentFiles} className="gap-2 cursor-pointer"
                                     title={t("runItemRecentFilesTip")}>
                            <Clock3 className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("runItemRecentFiles")}</span>
                        </MenubarItem>
                        {/* Local file history — moved here from the old View ▸
              Navigate section (one navigation surface). */}
                        <MenubarItem onClick={onOpenLocalHistory} disabled={!onOpenLocalHistory}
                                     className="gap-2 cursor-pointer"
                                     title={t("runItemLocalHistoryTip")}>
                            <History className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("runItemLocalHistory")}</span>
                        </MenubarItem>
                        {/* Bookmarks intentionally NOT repeated here — the Bookmarks
              menu (its own top-level tab) already owns that surface;
              duplicating it at the end of Run & Go read as a leftover. */}
                    </MenubarContent>
                </MenubarMenu>

                {/* ─── AI menu ──────────────────────────────────────────── */}
                <MenubarMenu value="ai">
                    <MenubarTrigger asChild title={t("aiItemTriggerTip")}>
                        <Button variant="ghost" size="sm" className="h-7 px-2.5 text-xs font-medium" role="menuitem">
                            {t("menuAi")}
                        </Button>
                    </MenubarTrigger>
                    <MenubarContent align="start" className="w-64">
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {t("aiSectionChat")}
                        </MenubarLabel>
                        <MenubarItem
                            onClick={onOpenAiChat}
                            disabled={!onOpenAiChat}
                            className="gap-2 cursor-pointer"
                            title={t("aiItemOpenChatTip")}
                        >
                            <Sparkles className="size-3.5 text-purple-500"/>
                            <span className="flex-1">{t("aiItemOpenChat")}</span>
                            <kbd className="text-[9px] text-muted-foreground">⌘⇧L</kbd>
                        </MenubarItem>
                        <MenubarSeparator/>
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {t("aiSectionCodeActions")}
                        </MenubarLabel>
                        {renderAiAction(
                            "explain",
                            <Code2 className="size-3.5 text-emerald-500"/>,
                            t("aiItemExplain"),
                            t("aiItemExplainTip")
                        )}
                        {renderAiAction(
                            "improve",
                            <Wand2 className="size-3.5 text-amber-500"/>,
                            t("aiItemImprove"),
                            t("aiItemImproveTip")
                        )}
                        <MenubarSeparator/>
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {t("aiSectionDeveloperTools")}
                        </MenubarLabel>
                        <MenubarItem
                            onClick={onAiGenerateTests}
                            disabled={!onAiGenerateTests || generatingTests}
                            className="gap-2 cursor-pointer"
                            title={generatingTests ? t("aiItemGeneratingTestsTip") : t("aiItemGenerateTestsTip")}
                        >
                            {generatingTests ? (
                                <Loader2 className="size-3.5 text-cyan-500 animate-spin"/>
                            ) : (
                                <FlaskConical className="size-3.5 text-cyan-500"/>
                            )}
                            <span
                                className="flex-1">{generatingTests ? t("aiItemGeneratingTests") : t("aiItemGenerateTests")}</span>
                        </MenubarItem>
                        {/* Agent Mode — the multi-file AI edit planner (a step plan +
              per-file approvals; every apply lands as ONE multi-file
              undo group). Placed after Generate AI Tests, before AI
              Settings; disabled while no folder is active (the handler
              prop is dropped) and the dialog guards its own case. */}
                        <MenubarItem
                            onClick={onOpenAgentMode}
                            disabled={!onOpenAgentMode}
                            className="gap-2 cursor-pointer"
                            title={t("aiItemAgentModeTip")}
                        >
                            <Bot className="size-3.5 text-purple-500"/>
                            <span className="flex-1">{t("aiItemAgentMode")}</span>
                        </MenubarItem>
                        <MenubarSeparator/>
                        <MenubarItem
                            onClick={() => onOpenSettings?.("ai")}
                            disabled={!onOpenSettings}
                            className="gap-2 cursor-pointer text-emerald-600"
                            title={t("aiItemAiSettingsTip")}
                        >
                            <SettingsIcon className="size-3.5"/>
                            <span className="flex-1">{t("aiItemAiSettings")}</span>
                        </MenubarItem>
                    </MenubarContent>
                </MenubarMenu>

                {/* ─── Data menu ────────────────────────────────
          The data tools finally get a discoverable home: profile the
          current file (column-stats band), chart preview, transform
          pipeline, the SQLite workbench and the format converters. */}
                <MenubarMenu value="data">
                    <MenubarTrigger asChild title={t("dataItemTriggerTip")}>
                        <Button variant="ghost" size="sm" className="h-7 px-2.5 text-xs font-medium" role="menuitem">
                            {t("menuData")}
                        </Button>
                    </MenubarTrigger>
                    <MenubarContent align="start" className="w-64">
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground px-2">
                            {t("dataSectionProfile")}
                        </MenubarLabel>
                        <MenubarItem
                            onClick={onProfileCurrentFile}
                            disabled={!onProfileCurrentFile || !tableFileOpen}
                            className="gap-2 cursor-pointer"
                            title={tableFileOpen ? t("dataItemProfileFileTip") : t("dataItemProfileFileDisabledTip")}
                        >
                            <Sigma className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">{t("dataItemProfileFile")}</span>
                            <span className="text-[9px] text-muted-foreground">{t("dataItemStatsBandHint")}</span>
                        </MenubarItem>
                        {/* the IN-IDE DATA PROFILER — the full column-profile
              card deck (types, nulls, distributions, outliers). */}
                        <MenubarItem
                            onClick={onOpenDataProfiler}
                            disabled={!onOpenDataProfiler}
                            className="gap-2 cursor-pointer"
                            title={t("dataItemDataProfilerTip")}
                        >
                            <BarChart3 className="size-3.5 text-icon-info"/>
                            <span className="flex-1">{t("dataItemDataProfiler")}</span>
                            <span className="text-[9px] text-muted-foreground">{t("dataItemDeckHint")}</span>
                        </MenubarItem>
                        <MenubarSeparator/>
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground px-2">
                            {t("dataSectionExploreTransform")}
                        </MenubarLabel>
                        <MenubarItem
                            onClick={onOpenChartPreview}
                            disabled={!onOpenChartPreview || !csvTableOpen}
                            className="gap-2 cursor-pointer"
                            title={csvTableOpen ? t("dataItemChartPreviewTip") : t("dataItemChartPreviewDisabledTip")}
                        >
                            <BarChart3 className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">{t("dataItemChartPreview")}</span>
                        </MenubarItem>
                        <MenubarItem
                            onClick={onOpenTransformPipeline}
                            disabled={!onOpenTransformPipeline || !csvTableOpen}
                            className="gap-2 cursor-pointer"
                            title={csvTableOpen ? t("dataItemTransformPipelineTip") : t("dataItemTransformPipelineDisabledTip")}
                        >
                            <Workflow className="size-3.5 text-icon-info"/>
                            <span className="flex-1">{t("dataItemTransformPipeline")}</span>
                        </MenubarItem>
                        <MenubarItem
                            onClick={onOpenSqlWorkbench}
                            disabled={!onOpenSqlWorkbench}
                            className="gap-2 cursor-pointer"
                            title={t("dataItemSqlWorkbenchTip")}
                        >
                            <DatabaseIcon className="size-3.5 text-icon-ai"/>
                            <span className="flex-1">{t("dataItemSqlWorkbench")}</span>
                        </MenubarItem>
                        {/* The Convert / Developer Toolbox entries that used to close
              this menu were REMOVED — the toolbox lives in Tools ▸
              Developer toolbox… (one entry, one place); Data ▸ Convert
              Formats… just opened that same toolbox, so it duplicated it. */}
                    </MenubarContent>
                </MenubarMenu>

                {/* ─── Tools menu (was Header action buttons) ───────────── */}
                <MenubarMenu value="tools">
                    <MenubarTrigger asChild title={t("toolsItemTriggerTip")}>
                        <Button variant="ghost" size="sm" className="h-7 px-2.5 text-xs font-medium" role="menuitem">
                            {t("menuTools")}
                        </Button>
                    </MenubarTrigger>
                    <MenubarContent align="start" className="w-64">
                        {/* The Tools menu reorganized as SUBMENUS (the flat list had
                            grown past forty rows) — nothing removed, nothing duplicated. */}
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {t("toolsSectionCode")}
                        </MenubarLabel>
                        <MirroredSub value="tools-code-quality">
                            <MenubarSubTrigger className="gap-2 cursor-pointer"
                                               title={t("toolsItemCodeQualityTip")}>
                                <Wand2 className="size-3.5 text-violet-500"/>
                                <span className="flex-1">{t("toolsItemCodeQuality")}</span>
                            </MenubarSubTrigger>
                            <MenubarSubContent className="w-64">
                                {/* lint/format the CURRENT file (⌘⇧F flow). */}
                                                <MenubarItem
                                                    onClick={() => window.dispatchEvent(new CustomEvent("praxam:format-current"))}
                                                    disabled={!caps.canFormat}
                                                    className="gap-2 cursor-pointer"
                                                    title={caps.canFormat ? (selectedFileKind === "python" ? t("editItemFormatTipPy") : t("editItemFormatTipGeneric")) : t("editItemFormatDisabledTip")}
                                                >
                                                    <Wand2 className="size-3.5 text-violet-500"/>
                                                    <span className="flex-1">{t("toolsItemFormatCurrent")}</span>
                                                    <kbd className="text-[9px] text-muted-foreground">⌘⇧F</kbd>
                                                </MenubarItem>
                                                <MenubarItem
                                                    onClick={() => window.dispatchEvent(new CustomEvent("praxam:lint-current"))}
                                                    disabled={!caps.canLint}
                                                    className="gap-2 cursor-pointer"
                                                    title={caps.canLint ? t("toolsItemLintCurrentTip") : t("toolsItemLintCurrentDisabledTip")}
                                                >
                                                    <FileSearch className="size-3.5 text-amber-500"/>
                                                    <span className="flex-1">{t("toolsItemLintCurrent")}</span>
                                                </MenubarItem>
                                                <MenubarItem onClick={onRunAllTests} disabled={!onRunAllTests} className="gap-2 cursor-pointer"
                                                             title={t("toolsItemRunAllTestsTip")}>
                                                    <FlaskConical className="size-3.5 text-emerald-500"/>
                                                    <span className="flex-1">{t("toolsItemRunAllTests")}</span>
                                                </MenubarItem>
                            </MenubarSubContent>
                        </MirroredSub>
                                                    <MirroredSub value="tools-export">
                                <MenubarSubTrigger className="gap-2 cursor-pointer"
                                                   title={t("toolsItemExportTip")}>
                                    <FileOutput className="size-3.5 text-purple-500"/>
                                    <span className="flex-1">{t("toolsItemExport")}</span>
                                </MenubarSubTrigger>
                                <MenubarSubContent className="w-56">
                                    {onExportMd && exportCaps.has("md") && (
                                        <MenubarItem onClick={onExportMd} className="gap-2 cursor-pointer"
                                                     title={t("toolsItemExportMdTip")}>
                                            <FileText className="size-3.5 text-muted-foreground"/>
                                            <span className="flex-1">{t("toolsItemExportMd")}</span>
                                        </MenubarItem>
                                    )}
                                    {onExportIpynb && exportCaps.has("ipynb") && (
                                        <MenubarItem onClick={onExportIpynb} className="gap-2 cursor-pointer"
                                                     title={t("toolsItemExportIpynbTip")}>
                                            <Braces className="size-3.5 text-amber-500"/>
                                            <span className="flex-1">{t("toolsItemExportIpynb")}</span>
                                        </MenubarItem>
                                    )}
                                    {onExportHtml && exportCaps.has("html") && (
                                        <MenubarItem onClick={onExportHtml} className="gap-2 cursor-pointer"
                                                     title={t("toolsItemExportHtmlTip")}>
                                            <Code2 className="size-3.5 text-icon-info"/>
                                            <span className="flex-1">{t("toolsItemExportHtml")}</span>
                                        </MenubarItem>
                                    )}
                                    {/* three more export shapes. Plain text = source +
output in one.txt; JSON = a machine-readable bundle;
PDF = formatted print sheet via the browser's print
dialog (works offline, no server round-trip). */}
                                    {onExportTxt && exportCaps.has("txt") && (
                                        <MenubarItem onClick={onExportTxt} className="gap-2 cursor-pointer"
                                                     title={t("toolsItemExportTxtTip")}>
                                            <FileText className="size-3.5 text-muted-foreground"/>
                                            <span className="flex-1">{t("toolsItemExportTxt")}</span>
                                        </MenubarItem>
                                    )}
                                    {onExportJson && exportCaps.has("json") && (
                                        <MenubarItem onClick={onExportJson} className="gap-2 cursor-pointer"
                                                     title={t("toolsItemExportJsonTip")}>
                                            <Braces className="size-3.5 text-emerald-500"/>
                                            <span className="flex-1">{t("toolsItemExportJson")}</span>
                                        </MenubarItem>
                                    )}
                                    {onExportPdf && exportCaps.has("pdf") && (
                                        <MenubarItem onClick={onExportPdf} className="gap-2 cursor-pointer"
                                                     title={t("toolsItemExportPdfTip")}>
                                            <FileOutput className="size-3.5 text-rose-500"/>
                                            <span className="flex-1">{t("toolsItemExportPdf")}</span>
                                        </MenubarItem>
                                    )}
                                    {/* More export shapes: a self-contained session report,
                    LaTeX + RST for docs pipelines, clipboard Markdown,
                    and a GitHub-ready zip of the whole folder. */}
                                    <MenubarSeparator/>
                                    {onExportSessionReport && exportCaps.has("session") && (
                                        <MenubarItem onClick={onExportSessionReport} className="gap-2 cursor-pointer"
                                                     title={t("toolsItemExportSessionReportTip")}>
                                            <FileOutput className="size-3.5 text-emerald-500"/>
                                            <span className="flex-1">{t("toolsItemExportSessionReport")}</span>
                                        </MenubarItem>
                                    )}
                                    {onExportLatex && exportCaps.has("latex") && (
                                        <MenubarItem onClick={onExportLatex} className="gap-2 cursor-pointer"
                                                     title={t("toolsItemExportLatexTip")}>
                                            <FileCode className="size-3.5 text-icon-info"/>
                                            <span className="flex-1">{t("toolsItemExportLatex")}</span>
                                        </MenubarItem>
                                    )}
                                    {onExportRst && exportCaps.has("rst") && (
                                        <MenubarItem onClick={onExportRst} className="gap-2 cursor-pointer"
                                                     title={t("toolsItemExportRstTip")}>
                                            <FileText className="size-3.5 text-amber-500"/>
                                            <span className="flex-1">{t("toolsItemExportRst")}</span>
                                        </MenubarItem>
                                    )}
                                    {onCopyAsMarkdown && exportCaps.has("copy-md") && (
                                        <MenubarItem onClick={onCopyAsMarkdown} className="gap-2 cursor-pointer"
                                                     title={t("toolsItemCopyAsMarkdownTip")}>
                                            <Copy className="size-3.5 text-violet-500"/>
                                            <span className="flex-1">{t("toolsItemCopyAsMarkdown")}</span>
                                        </MenubarItem>
                                    )}
                                    {onExportGithubRepo && exportCaps.has("github") && (
                                        <MenubarItem onClick={onExportGithubRepo} className="gap-2 cursor-pointer"
                                                     title={t("toolsItemExportGithubRepoTip")}>
                                            <Github className="size-3.5 text-muted-foreground"/>
                                            <span className="flex-1">{t("toolsItemExportGithubRepo")}</span>
                                        </MenubarItem>
                                    )}
                                    <MenubarSeparator/>
                                    {onCompressFile && (
                                        <MenubarItem onClick={onCompressFile} className="gap-2 cursor-pointer"
                                                     title={t("toolsItemCompressFileTip")}>
                                            <Archive className="size-3.5 text-emerald-500"/>
                                            <span className="flex-1">{t("toolsItemCompressFile")}</span>
                                        </MenubarItem>
                                    )}
                                    {onCompressFolder && (
                                        <MenubarItem onClick={onCompressFolder} className="gap-2 cursor-pointer"
                                                     title={t("toolsItemCompressFolderTip")}>
                                            <Archive className="size-3.5 text-emerald-500"/>
                                            <span className="flex-1">{t("toolsItemCompressFolder")}</span>
                                        </MenubarItem>
                                    )}
                                </MenubarSubContent>
                            </MirroredSub>
                        <MenubarSeparator/>
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {t("toolsSectionAnalysisLibrary")}
                        </MenubarLabel>
                        <MirroredSub value="tools-code-analysis">
                            <MenubarSubTrigger className="gap-2 cursor-pointer"
                                               title={t("toolsItemCodeAnalysisTip")}>
                                <Network className="size-3.5 text-violet-500"/>
                                <span className="flex-1">{t("toolsItemCodeAnalysis")}</span>
                            </MenubarSubTrigger>
                            <MenubarSubContent className="w-64">
                                <MenubarItem onClick={onOpenRunDiff} disabled={!onOpenRunDiff}
                                             className="gap-2 cursor-pointer"
                                             title={t("toolsItemRunDiffTip")}>
                                    <GitCompareArrows className="size-3.5 text-icon-info"/>
                                    <span className="flex-1">{t("toolsItemRunDiff")}</span>
                                </MenubarItem>
                                <MenubarItem onClick={onOpenSmartPaste} disabled={!onOpenSmartPaste}
                                             className="gap-2 cursor-pointer"
                                             title={t("toolsItemSmartPasteTip")}>
                                    <ClipboardPaste className="size-3.5 text-amber-500"/>
                                    <span className="flex-1">{t("toolsItemSmartPaste")}</span>
                                </MenubarItem>
                                                <MenubarItem onClick={() => onOpenRegexLab?.("buffer")} disabled={!onOpenRegexLab}
                                                             className="gap-2 cursor-pointer"
                                                             title={t("toolsItemRegexLabTip")}>
                                                    <Regex className="size-3.5 text-icon-info"/>
                                                    <span className="flex-1">{t("toolsItemRegexLab")}</span>
                                                </MenubarItem>
                                                <MenubarItem onClick={onOpenDependencyGraph} disabled={!onOpenDependencyGraph}
                                                             className="gap-2 cursor-pointer"
                                                             title={t("toolsItemDependencyGraphTip")}>
                                                    <Network className="size-3.5 text-violet-500"/>
                                                    <span className="flex-1">{t("toolsItemDependencyGraph")}</span>
                                                </MenubarItem>
                                                <MenubarItem onClick={onOpenNotebookRefinery} disabled={!onOpenNotebookRefinery}
                                                             className="gap-2 cursor-pointer"
                                                             title={t("toolsItemNotebookRefineryTip")}>
                                                    <ArrowLeftRight className="size-3.5 text-amber-500"/>
                                                    <span className="flex-1">{t("toolsItemNotebookRefinery")}</span>
                                                </MenubarItem>
                                                <MenubarItem onClick={onOpenCompareFiles} disabled={!onOpenCompareFiles}
                                                             className="gap-2 cursor-pointer"
                                                             title={t("toolsItemCompareFilesTip")}>
                                                    <Columns2 className="size-3.5 text-muted-foreground"/>
                                                    <span className="flex-1">{t("toolsItemCompareFiles")}</span>
                                                </MenubarItem>
                                                <MenubarItem
                                                    onClick={() => setCiVisualizerOpen(true)}
                                                    className="gap-2 cursor-pointer"
                                                    title="Paste a GitHub Actions run's plain-text log (or drop the .txt export) — jobs, steps, statuses, durations and failure excerpts rendered as a vertical pipeline, parsed locally with no network calls"
                                                >
                                                    <Workflow className="size-3.5 text-icon-info"/>
                                                    <span className="flex-1">CI Log Visualizer…</span>
                                                </MenubarItem>
                                                <MenubarItem
                                                    onClick={onCancelCompare}
                                                    disabled={!onCancelCompare || !compareOpen}
                                                    className="gap-2 cursor-pointer"
                                                    title={t("toolsItemCancelCompareTip")}
                                                >
                                                    <XCircle className="size-3.5 text-muted-foreground"/>
                                                    <span className="flex-1">{t("toolsItemCancelCompare")}</span>
                                                </MenubarItem>
                            </MenubarSubContent>
                        </MirroredSub>
                        <MirroredSub value="tools-snippets-library">
                            <MenubarSubTrigger className="gap-2 cursor-pointer"
                                               title={t("toolsItemSnippetsLibraryTip")}>
                                <Scissors className="size-3.5 text-emerald-500"/>
                                <span className="flex-1">{t("toolsItemSnippetsLibrary")}</span>
                            </MenubarSubTrigger>
                            <MenubarSubContent className="w-60">
                                                <MenubarItem onClick={onOpenSnippets} disabled={!onOpenSnippets}
                                                             className="gap-2 cursor-pointer"
                                                             title={t("toolsItemSnippetsTip")}>
                                                    <Terminal className="size-3.5 text-muted-foreground"/>
                                                    <span className="flex-1">{t("toolsItemSnippets")}</span>
                                                    <kbd className="text-[9px] text-muted-foreground">Ctrl+/</kbd>
                                                </MenubarItem>
                                                <MenubarItem onClick={onOpenSnippetManager} disabled={!onOpenSnippetManager}
                                                             className="gap-2 cursor-pointer"
                                                             title={t("toolsItemSnippetManagerTip")}>
                                                    <Scissors className="size-3.5 text-emerald-500"/>
                                                    <span className="flex-1">{t("toolsItemSnippetManager")}</span>
                                                </MenubarItem>
                                                <MenubarItem
                                                    onClick={onOpenProjectDictionary}
                                                    disabled={!onOpenProjectDictionary}
                                                    className="gap-2 cursor-pointer"
                                                    title={t("toolsItemProjectDictionaryTip")}
                                                >
                                                    <BookOpen className="size-3.5 text-emerald-500"/>
                                                    <span className="flex-1">{t("toolsItemProjectDictionary")}</span>
                                                </MenubarItem>
                            </MenubarSubContent>
                        </MirroredSub>
                        <MenubarSeparator/>
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {t("toolsSectionWorkbenches")}
                        </MenubarLabel>
                        <MirroredSub value="tools-workbenches">
                            <MenubarSubTrigger className="gap-2 cursor-pointer"
                                               title={t("toolsItemWorkbenchesTip")}>
                                <DatabaseIcon className="size-3.5 text-emerald-500"/>
                                <span className="flex-1">{t("toolsSectionWorkbenches")}</span>
                            </MenubarSubTrigger>
                            <MenubarSubContent className="w-64">
                                                <MenubarItem
                                                    onClick={onOpenDuckdbWorkbench}
                                                    disabled={!onOpenDuckdbWorkbench}
                                                    className="gap-2 cursor-pointer"
                                                    title={t("toolsItemDuckdbTip")}
                                                >
                                                    <Database className="size-3.5 text-emerald-500"/>
                                                    <span className="flex-1">{t("toolsItemDuckdb")}</span>
                                                </MenubarItem>
                                                <MenubarItem
                                                    onClick={onOpenApiClient}
                                                    disabled={!onOpenApiClient}
                                                    className="gap-2 cursor-pointer"
                                                    /* the command opens an UNTITLED in-memory draft
                                       (no folder needed, nothing written to disk until an
                                       explicit Save As); with a .http/.rest file already
                                       active it simply reports the open client. */
                                                    title={t("toolsItemApiClientTip")}
                                                >
                                                    <Globe className="size-3.5 text-icon-info"/>
                                                    <span className="flex-1">{t("toolsItemApiClient")}</span>
                                                </MenubarItem>
                                                <MenubarItem
                                                    onClick={onOpenHexEditor}
                                                    disabled={!onOpenHexEditor}
                                                    className="gap-2 cursor-pointer"
                                                    title={t("toolsItemHexEditorTip")}
                                                >
                                                    <Binary className="size-3.5 text-violet-500"/>
                                                    <span className="flex-1">{t("toolsItemHexEditor")}</span>
                                                </MenubarItem>
                                                <MenubarItem
                                                    onClick={onOpenAstExplorer}
                                                    disabled={!onOpenAstExplorer || selectedFileKind !== "python"}
                                                    className="gap-2 cursor-pointer"
                                                    title={t("toolsItemAstExplorerTip")}
                                                >
                                                    <ListTree className="size-3.5 text-cyan-500"/>
                                                    <span className="flex-1">{t("toolsItemAstExplorer")}</span>
                                                </MenubarItem>
                                                <MenubarItem
                                                    onClick={onOpenBytecodeInspector}
                                                    disabled={!onOpenBytecodeInspector || selectedFileKind !== "python"}
                                                    className="gap-2 cursor-pointer"
                                                    title={t("toolsItemBytecodeInspectorTip")}
                                                >
                                                    <Cpu className="size-3.5 text-amber-500"/>
                                                    <span className="flex-1">{t("toolsItemBytecodeInspector")}</span>
                                                </MenubarItem>
                                                <MenubarItem
                                                    onClick={onOpenDocstringStudio}
                                                    disabled={!onOpenDocstringStudio || selectedFileKind !== "python"}
                                                    className="gap-2 cursor-pointer"
                                                    title={t("toolsItemDocstringStudioTip")}
                                                >
                                                    <BookOpen className="size-3.5 text-icon-ai"/>
                                                    <span className="flex-1">{t("toolsItemDocstringStudio")}</span>
                                                </MenubarItem>
                                                {/* Code Smell Detector — the heuristic scan (any
                                        runnable language, unlike the python-only trio above). */}
                                                <MenubarItem
                                                    onClick={onOpenCodeSmells}
                                                    disabled={!onOpenCodeSmells}
                                                    className="gap-2 cursor-pointer"
                                                    title={t("toolsItemCodeSmellsTip")}
                                                >
                                                    <ScanSearch className="size-3.5 text-rose-500"/>
                                                    <span className="flex-1">{t("toolsItemCodeSmells")}</span>
                                                </MenubarItem>
                                                <MenubarItem
                                                    onClick={onOpenTaskRunner}
                                                    disabled={!onOpenTaskRunner}
                                                    className="gap-2 cursor-pointer"
                                                    title={t("toolsItemTaskRunnerTip")}
                                                >
                                                    <ListChecks className="size-3.5 text-emerald-500"/>
                                                    <span className="flex-1">{t("toolsItemTaskRunner")}</span>
                                                </MenubarItem>
                                                {/* The Schema Designer ER canvas — drag-and-drop tables,
                                        FK bezier edges, SQLite/DuckDB DDL import + export. */}
                                                <MenubarItem
                                                    onClick={() => setSchemaDesignerOpen(true)}
                                                    className="gap-2 cursor-pointer"
                                                    title={t("toolsItemSchemaDesignerTip")}
                                                >
                                                    <Network className="size-3.5 text-cyan-500"/>
                                                    <span className="flex-1">{t("toolsItemSchemaDesigner")}</span>
                                                </MenubarItem>
                                                {/* The Anonymize Data workbench — PII detection + per-column
                                        masking strategies over a pasted CSV / SQL dump. */}
                                                <MenubarItem
                                                    onClick={() => setAnonymizeOpen(true)}
                                                    className="gap-2 cursor-pointer"
                                                    title={t("toolsItemAnonymizeDataTip")}
                                                >
                                                    <Shield className="size-3.5 text-emerald-500"/>
                                                    <span className="flex-1">{t("toolsItemAnonymizeData")}</span>
                                                </MenubarItem>
                                                {/* The Vector Store workbench — semantic snippet search
                                        over the project's embedded corpus. */}
                                                <MenubarItem
                                                    onClick={() => setVectorStoreOpen(true)}
                                                    className="gap-2 cursor-pointer"
                                                    title={t("toolsItemVectorStoreTip")}
                                                >
                                                    <Boxes className="size-3.5 text-cyan-500"/>
                                                    <span className="flex-1">{t("toolsItemVectorStore")}</span>
                                                </MenubarItem>
                            </MenubarSubContent>
                        </MirroredSub>
                        <MenubarSeparator/>
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {t("toolsSectionUtilities")}
                        </MenubarLabel>
                        <MirroredSub value="tools-environment">
                            <MenubarSubTrigger className="gap-2 cursor-pointer"
                                               title={t("toolsItemEnvironmentTip")}>
                                <Package className="size-3.5 text-icon-info"/>
                                <span className="flex-1">{t("toolsItemEnvironment")}</span>
                            </MenubarSubTrigger>
                            <MenubarSubContent className="w-60">
                                <MenubarItem onClick={onOpenProjectHealth} disabled={!onOpenProjectHealth}
                                             className="gap-2 cursor-pointer"
                                             title={t("toolsItemProjectHealthTip")}>
                                    <Activity className="size-3.5 text-emerald-500"/>
                                    <span className="flex-1">{t("toolsItemProjectHealth")}</span>
                                </MenubarItem>
                                                <MenubarItem
                                                    onClick={onOpenDependencyManager}
                                                    disabled={!onOpenDependencyManager}
                                                    className="gap-2 cursor-pointer"
                                                    title={t("toolsItemDependencyManagerTip")}
                                                >
                                                    <Package className="size-3.5 text-icon-info"/>
                                                    <span className="flex-1">{t("toolsItemDependencyManager")}</span>
                                                </MenubarItem>
                                                <MenubarItem onClick={onOpenHistory} disabled={!onOpenHistory} className="gap-2 cursor-pointer"
                                                             title={t("toolsItemRunHistoryTip")}>
                                                    <History className="size-3.5 text-muted-foreground"/>
                                                    <span className="flex-1">{t("toolsItemRunHistory")}</span>
                                                    {historyCount != null && historyCount > 0 && (
                                                        <span
                                                            className="text-[9px] text-muted-foreground">{historyCount > 99 ? "99+" : historyCount}</span>
                                                    )}
                                                    <kbd className="text-[9px] text-muted-foreground">⌘⇧H</kbd>
                                                </MenubarItem>
                                                <MenubarItem onClick={() => onOpenDevToolbox?.()} disabled={!onOpenDevToolbox}
                                                             className="gap-2 cursor-pointer"
                                                             title={t("toolsItemDevToolboxTip")}>
                                                    {/* the canonical toolbox glyph — same wrench as the top-bar
                                      button and the dialog title (toolbox-icons.tsx). */}
                                                    <ToolboxIcon className="size-3.5 text-emerald-500"/>
                                                    <span className="flex-1">{t("toolsItemDevToolbox")}</span>
                                                </MenubarItem>
                                                <MenubarItem onClick={onOpenJumpList} disabled={!onOpenJumpList}                                                                     className="gap-2 cursor-pointer"                                                                title={t("toolsItemJumpToTip")}>                                                       <CornerDownLeft className="size-3.5 text-icon-info"/>                                                     <span className="flex-1">{t("toolsItemJumpTo")}</span>                                                        <kbd className="text-[9px] text-muted-foreground">⌘⇧J</kbd>                                                 </MenubarItem>
                            </MenubarSubContent>
                        </MirroredSub>
                        <MirroredSub value="tools-appearance-access">
                            <MenubarSubTrigger className="gap-2 cursor-pointer"
                                               title={t("toolsItemAppearanceAccessTip")}>
                                <Accessibility className="size-3.5 text-muted-foreground"/>
                                <span className="flex-1">{t("toolsItemAppearanceAccess")}</span>
                            </MenubarSubTrigger>
                            <MenubarSubContent className="w-64">
                                                <MirroredSub value="tools-accessibility">
                            <MenubarSubTrigger className="gap-2 cursor-pointer"
                                               title={t("toolsItemAccessibilityTip")}>
                                <Accessibility className="size-3.5 text-muted-foreground"/>
                                <span className="flex-1">{t("toolsItemAccessibility")}</span>
                            </MenubarSubTrigger>
                            <MenubarSubContent className="w-72">
                                <MenubarLabel className="text-xs text-muted-foreground">{t("toolsItemAccessibility")}</MenubarLabel>
                                <MenubarCheckboxItem checked={!!a11yState?.highContrast}
                                                     onCheckedChange={() => onToggleHighContrast?.()}
                                                     className="gap-2 cursor-pointer"
                                                     title={t("toolsItemHighContrastTip")}>
                                    <Contrast className="size-3.5"/>
                                    <span className="flex-1">{t("toolsItemHighContrast")}</span>
                                </MenubarCheckboxItem>
                                <MenubarCheckboxItem checked={!!a11yState?.largeText}
                                                     onCheckedChange={() => onToggleLargeText?.()}
                                                     className="gap-2 cursor-pointer"
                                                     title={t("toolsItemLargeTextTip")}>
                                    <ZoomIn className="size-3.5"/>
                                    <span className="flex-1">{t("toolsItemLargeText")}</span>
                                </MenubarCheckboxItem>
                                <MenubarItem onClick={onIncreaseFontSizeA11y} className="gap-2 cursor-pointer"
                                             title={t("toolsItemIncreaseFontTip")}>
                                    <ZoomIn className="size-3.5"/>
                                    <span className="flex-1">{t("viewItemIncreaseFont")}</span>
                                </MenubarItem>
                                <MenubarItem onClick={onDecreaseFontSizeA11y} className="gap-2 cursor-pointer"
                                             title={t("toolsItemDecreaseFontTip")}>
                                    <ZoomOut className="size-3.5"/>
                                    <span className="flex-1">{t("viewItemDecreaseFont")}</span>
                                </MenubarItem>
                                <MenubarCheckboxItem checked={!!a11yState?.dyslexiaFriendly}
                                                     onCheckedChange={() => onToggleDyslexiaFriendly?.()}
                                                     className="gap-2 cursor-pointer"
                                                     title={t("toolsItemDyslexiaFriendlyTip")}>
                                    <Type className="size-3.5"/>
                                    <span className="flex-1">{t("toolsItemDyslexiaFriendly")}</span>
                                </MenubarCheckboxItem>
                                <MenubarCheckboxItem checked={!!a11yState?.colorBlind}
                                                     onCheckedChange={() => onToggleColorBlind?.()}
                                                     className="gap-2 cursor-pointer"
                                                     title={t("toolsItemColorBlindTip")}>
                                    <PaletteIcon className="size-3.5"/>
                                    <span className="flex-1">{t("toolsItemColorBlind")}</span>
                                </MenubarCheckboxItem>
                                <MenubarSeparator/>
                                <MenubarCheckboxItem checked={!!a11yState?.screenReader}
                                                     onCheckedChange={() => onToggleScreenReader?.()}
                                                     className="gap-2 cursor-pointer"
                                                     title={t("toolsItemScreenReaderTip")}>
                                    <Volume2 className="size-3.5"/>
                                    <span className="flex-1">{t("toolsItemScreenReader")}</span>
                                </MenubarCheckboxItem>
                                <MenubarCheckboxItem checked={!!a11yState?.reduceMotion}
                                                     onCheckedChange={() => onToggleReduceMotion?.()}
                                                     className="gap-2 cursor-pointer"
                                                     title={t("toolsItemReduceMotionTip")}>
                                    <Zap className="size-3.5"/>
                                    <span className="flex-1">{t("toolsItemReduceMotion")}</span>
                                </MenubarCheckboxItem>
                                <MenubarCheckboxItem checked={!!a11yState?.enhancedFocus}
                                                     onCheckedChange={() => onToggleEnhancedFocus?.()}
                                                     className="gap-2 cursor-pointer"
                                                     title={t("toolsItemEnhancedFocusTip")}>
                                    <Focus className="size-3.5"/>
                                    <span className="flex-1">{t("toolsItemEnhancedFocus")}</span>
                                </MenubarCheckboxItem>
                                <MenubarCheckboxItem checked={!!a11yState?.wrapTab}
                                                     onCheckedChange={() => onToggleWrapTab?.()}
                                                     className="gap-2 cursor-pointer"
                                                     title={t("toolsItemWrapTabTip")}>
                                    <MoveHorizontal className="size-3.5"/>
                                    <span className="flex-1">{t("toolsItemWrapTab")}</span>
                                </MenubarCheckboxItem>
                                <MenubarSeparator/>
                                <MenubarCheckboxItem checked={!!a11yState?.alwaysShowShortcuts}
                                                     onCheckedChange={() => onToggleAlwaysShowShortcuts?.()}
                                                     className="gap-2 cursor-pointer"
                                                     title={t("toolsItemAlwaysShowShortcutsTip")}>
                                    <Keyboard className="size-3.5"/>
                                    <span className="flex-1">{t("toolsItemAlwaysShowShortcuts")}</span>
                                </MenubarCheckboxItem>
                                <MenubarCheckboxItem checked={!!a11yState?.stickyCursor}
                                                     onCheckedChange={() => onToggleStickyCursor?.()}
                                                     className="gap-2 cursor-pointer"
                                                     title={t("toolsItemStickyCursorTip")}>
                                    <Crosshair className="size-3.5"/>
                                    <span className="flex-1">{t("toolsItemStickyCursor")}</span>
                                </MenubarCheckboxItem>
                                <MenubarCheckboxItem checked={!!a11yState?.highlightCurrentLine}
                                                     onCheckedChange={() => onToggleHighlightCurrentLine?.()}
                                                     className="gap-2 cursor-pointer"
                                                     title={t("toolsItemHighlightLineTip")}>
                                    <Highlighter className="size-3.5"/>
                                    <span className="flex-1">{t("viewItemHighlightLine")}</span>
                                </MenubarCheckboxItem>
                                <MenubarCheckboxItem checked={!!a11yState?.showWhitespace}
                                                     onCheckedChange={() => onToggleShowWhitespace?.()}
                                                     className="gap-2 cursor-pointer"
                                                     title={t("toolsItemShowWhitespaceTip")}>
                                    <Hash className="size-3.5"/>
                                    <span className="flex-1">{t("toolsItemShowWhitespace")}</span>
                                </MenubarCheckboxItem>
                                <MenubarSeparator/>
                                <MenubarItem onClick={() => onOpenSettings?.()}
                                             className="gap-2 cursor-pointer text-emerald-600"
                                             title={t("toolsItemOpenFullSettingsTip")}>
                                    <SettingsIcon className="size-3.5"/>
                                    <span className="flex-1">{t("toolsItemOpenFullSettings")}</span>
                                </MenubarItem>
                            </MenubarSubContent>
                        </MirroredSub>
                                <MenubarSeparator/>
                                                <MirroredSub value="tools-interface-theme">
                            <MenubarSubTrigger className="gap-2 cursor-pointer"
                                               title={t("toolsItemInterfaceThemeTip")}>
                                {isDark ? <Moon className="size-3.5 text-icon-ai"/> :
                                    <Sun className="size-3.5 text-amber-500"/>}
                                <span className="flex-1">{t("toolsItemInterfaceTheme")}</span>
                                <span
                                    className="text-[10px] text-muted-foreground truncate max-w-[100px]">{activeUiTheme.label}</span>
                            </MenubarSubTrigger>
                            <MenubarSubContent className="w-60">
                                {UI_THEMES.map((t) => (
                                    <MenubarItem
                                        key={t.id}
                                        onClick={() => onSetUiTheme?.(t.id)}
                                        className="gap-2 cursor-pointer"
                                        title={t.hint}
                                    >
                  <span
                      className="flex items-center justify-center size-4 rounded-sm border border-foreground/10 shrink-0"
                      style={{backgroundColor: t.swatch.bg}}
                      aria-hidden="true"
                  >
                    <span className="size-1.5 rounded-full" style={{backgroundColor: t.swatch.accent}}/>
                  </span>
                                        <span className="flex-1 truncate">{t.label}</span>
                                        {activeUiTheme.id === t.id && <Check className="size-3.5 text-emerald-500"/>}
                                    </MenubarItem>
                                ))}
                            </MenubarSubContent>
                        </MirroredSub>
                            </MenubarSubContent>
                        </MirroredSub>
                    </MenubarContent>
                    
                </MenubarMenu>

                {/* ─── Extensions menu — the dedicated plugin center (own
          file: menu-bar.tsx stays under the lint line budget). */}
                <ExtensionsMenu
                    onOpenExtensions={onOpenExtensions}
                    extensionsInstalledCount={extensionsInstalledCount}
                />

                {/* ─── Git menu — the dedicated version control tab ──
          Previously two items buried at the bottom of Tools; now a
          proper menu (the desktop-editor menu parity) with the dirty-file
          count as a badge on the trigger itself. */}
                <MenubarMenu value="git">
                    <MenubarTrigger asChild title={t("gitItemTriggerTip")}>
                        <Button variant="ghost" size="sm" className="h-7 px-2.5 text-xs font-medium" role="menuitem">
                            {t("menuGit")}
                            {gitDirtyCount != null && gitDirtyCount > 0 && (
                                <span
                                    className="ml-1.5 inline-flex items-center justify-center min-w-4 h-4 px-1 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[9px] font-medium">
                {gitDirtyCount > 99 ? "99+" : gitDirtyCount}
              </span>
                            )}
                        </Button>
                    </MenubarTrigger>
                    <MenubarContent align="start" className="w-64">
                        {/* The repository-availability line — the honest state when
                            the project is not inside a git repository (the same
                            "when it is enabled" contract the Tools menu carries). */}
                        {!gitIsRepo && (
                            <MenubarLabel className="text-[10px] leading-relaxed tracking-wide text-amber-600 dark:text-amber-400">
                                {t("gitItemNoRepoNotice")}
                            </MenubarLabel>
                        )}
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {t("gitSectionRepository")}
                        </MenubarLabel>
                        <MenubarItem onClick={onOpenCommit} disabled={!onOpenCommit || !gitIsRepo} className="gap-2 cursor-pointer"
                                     title={gitIsRepo ? t("gitItemCommitTip") : t("gitItemCommitDisabledTip")}>
                            <GitCommitHorizontal className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">{t("gitItemCommit")}</span>
                        </MenubarItem>
                        {/* the commit-history browser — list of commits,
              per-commit changed files + full patch. */}
                        <MenubarItem onClick={onOpenGitLog} disabled={!onOpenGitLog || !gitIsRepo} className="gap-2 cursor-pointer"
                                     title={gitIsRepo ? t("gitItemCommitHistoryTip") : t("gitItemCommitHistoryDisabledTip")}>
                            <History className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("gitItemCommitHistory")}</span>
                        </MenubarItem>
                        {/* the VISUAL DAG — branch lanes, merge forks and
                            the stash stack as a graph (the navigable
                            companion of the textual log). */}
                        <MenubarItem onClick={onOpenGitGraph} disabled={!onOpenGitGraph || !gitIsRepo} className="gap-2 cursor-pointer"
                                     title={gitIsRepo ? t("gitItemGraphViewTip") : t("gitItemGraphViewDisabledTip")}>
                            <Network className="size-3.5 text-violet-500"/>
                            <span className="flex-1">{t("gitItemGraphView")}</span>
                        </MenubarItem>
                        {/* branch picker (was only reachable from the
              footer chip). */}
                        <MenubarItem onClick={onOpenBranchPicker} disabled={!onOpenBranchPicker || !gitIsRepo}
                                     className="gap-2 cursor-pointer"
                                     title={gitIsRepo ? t("gitItemBranchesTip") : t("gitItemBranchesDisabledTip")}>
                            <GitBranch className="size-3.5 text-icon-info"/>
                            <span className="flex-1">{t("gitItemBranches")}</span>
                        </MenubarItem>
                        {/* The stash stack — push / list / pop / apply / drop with a
              diff preview (the dialog the branch picker and the diff
              panel's overflow menu also open). */}
                        <MenubarItem
                            onClick={() => window.dispatchEvent(new Event("praxam:git-stash-open"))}
                            disabled={!gitIsRepo}
                            className="gap-2 cursor-pointer"
                            title={gitIsRepo ? t("gitItemStashesTip") : t("gitItemStashesDisabledTip")}
                        >
                            <Archive className="size-3.5 text-amber-500"/>
                            <span className="flex-1">{t("gitItemStashes")}</span>
                        </MenubarItem>
                        {/* open the Git Diff bottom tab (was only
              reachable by clicking the tab itself). */}
                        <MenubarItem onClick={onOpenGitDiff} disabled={!onOpenGitDiff || !gitIsRepo} className="gap-2 cursor-pointer"
                                     title={gitIsRepo ? t("gitItemViewChangesTip") : t("gitItemViewChangesDisabledTip")}>
                            <Columns2 className="size-3.5 text-violet-500"/>
                            <span className="flex-1">{t("gitItemViewChanges")}</span>
                            {gitIsRepo && gitDirtyCount != null && gitDirtyCount > 0 && (
                                <span
                                    className="text-[9px] text-muted-foreground">{gitDirtyCount > 99 ? "99+" : gitDirtyCount} {t("gitItemModifiedSuffix")}</span>
                            )}
                        </MenubarItem>
                        {/* AI review of the working changes — the diff piped
              hunk-by-hunk through the AI chat with one-click fixes. */}
                        <MenubarItem
                            onClick={onOpenAiReview}
                            disabled={!onOpenAiReview || !gitIsRepo || (gitDirtyCount ?? 0) === 0}
                            className="gap-2 cursor-pointer"
                            title={!gitIsRepo
                                ? t("gitItemAiReviewNoRepoTip")
                                : (gitDirtyCount ?? 0) === 0
                                    ? t("gitItemAiReviewNoChangesTip")
                                    : t("gitItemAiReviewTip")}
                        >
                            <Sparkles className="size-3.5 text-violet-500"/>
                            <span className="flex-1">{t("gitItemAiReview")}</span>
                        </MenubarItem>
                        {/* The three-way merge editor — auto-offered on conflicted
              files; here for the current file on demand. */}
                        <MenubarItem
                            onClick={onOpenMergeEditor}
                            disabled={!onOpenMergeEditor || !gitIsRepo}
                            className="gap-2 cursor-pointer"
                            title={gitIsRepo ? t("gitItemMergeEditorTip") : t("gitItemMergeEditorDisabledTip")}
                        >
                            <GitMerge className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">{t("gitItemMergeEditor")}</span>
                        </MenubarItem>
                        <MenubarSeparator/>
                        {/* a header for the compare utility (it is a file
              diff action, not repository state — a divider alone did
              not signal the topic change). */}
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {t("gitSectionCompare")}
                        </MenubarLabel>
                        {/* side-by-side comparison of any two files
              (kept in Tools too — it is a file utility, but belongs
              naturally here as well). */}
                        <MenubarItem onClick={onOpenCompareFiles} disabled={!onOpenCompareFiles}
                                     className="gap-2 cursor-pointer"
                                     title={t("toolsItemCompareFilesTip")}>
                            <Columns2 className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("toolsItemCompareFiles")}</span>
                        </MenubarItem>
                        {/* explicit cancel - dims while no comparison is open. */}
                        <MenubarItem
                            onClick={onCancelCompare}
                            disabled={!onCancelCompare || !compareOpen}
                            className="gap-2 cursor-pointer"
                            title={t("toolsItemCancelCompareTip")}
                        >
                            <XCircle className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("toolsItemCancelCompare")}</span>
                        </MenubarItem>
                        <MenubarSeparator/>
                        <MenubarItem disabled className="text-[10px] text-muted-foreground">
                            {!gitIsRepo
                                ? t("gitItemNoRepoStatus")
                                : gitDirtyCount != null && gitDirtyCount > 0
                                    ? gitDirtyCount === 1
                                        ? t("gitItemDirtyStatusOne")
                                        : t("gitItemDirtyStatusMany").replace("{n}", String(gitDirtyCount))
                                    : t("gitItemCleanStatus")}
                        </MenubarItem>
                    </MenubarContent>
                </MenubarMenu>

                {/* ─── Collaborate menu — Live Share-style session
controls. Extracted to collaborate-menu.tsx (the same pattern as
ExtensionsMenu) so this file stays under the lint line budget. */}
                <CollaborateMenu
                    collabActive={collabActive}
                    collabPeers={collabPeers}
                    onCollabShareWorkspace={onCollabShareWorkspace}
                    onCollabJoinSession={onCollabJoinSession}
                    onCollabCopyInvite={onCollabCopyInvite}
                    onCollabEndSession={onCollabEndSession}
                    onOpenCollabHowItWorks={onOpenCollabHowItWorks}
                    onOpenSettingsTab={(tab) => onOpenSettings?.(tab)}
                    onOpenSessionReplay={onOpenSessionReplay}
                    sessionReplayRecording={sessionReplayRecording}
                />

                {/* ─── Focus menu — concentration, ambient sounds & statistics ──
Timer commands are dispatched as `praxam:focus-command` window
events handled by the <FocusSessions /> widget; ambient sounds
drive the SHARED engine (lib/ambient) directly — they play with
or without a timer. EVERY option carries a
styled tooltip (the Tip wrapper) plus a native title fallback. */}
                <MenubarMenu value="focus">
                    <MenubarTrigger asChild title={t("focusItemTriggerTip")}>
                        <Button variant="ghost" size="sm" className="h-7 px-2.5 text-xs font-medium" role="menuitem">
                            {t("menuFocus")}
                        </Button>
                    </MenubarTrigger>
                    <MenubarContent align="start" className="w-64">
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {t("focusSectionArm")}
                        </MenubarLabel>
                        <Tip
                            tip={t("focusItemPomodoroTip")}>
                            <MenubarItem
                                onClick={() => window.dispatchEvent(new CustomEvent("praxam:focus-command", {
                                    detail: {
                                        command: "start",
                                        preset: "pomodoro"
                                    }
                                }))}
                                className="gap-2 cursor-pointer"
                                title={t("focusItemPomodoroTip")}
                            >
                                <Brain className="size-3.5 text-emerald-500"/>
                                <span className="flex-1">{t("focusItemPomodoro")}</span>
                                <kbd className="text-[9px] text-muted-foreground">25m</kbd>
                            </MenubarItem>
                        </Tip>
                        <Tip
                            tip={t("focusItemRule5217Tip")}>
                            <MenubarItem
                                onClick={() => window.dispatchEvent(new CustomEvent("praxam:focus-command", {
                                    detail: {
                                        command: "start",
                                        preset: "classic5217"
                                    }
                                }))}
                                className="gap-2 cursor-pointer"
                                title={t("focusItemRule5217Tip")}
                            >
                                <TimerIcon className="size-3.5 text-icon-info"/>
                                <span className="flex-1">{t("focusItemRule5217")}</span>
                                <kbd className="text-[9px] text-muted-foreground">52m</kbd>
                            </MenubarItem>
                        </Tip>
                        <Tip
                            tip={t("focusItemDeepWorkTip")}>
                            <MenubarItem
                                onClick={() => window.dispatchEvent(new CustomEvent("praxam:focus-command", {
                                    detail: {
                                        command: "start",
                                        preset: "deepwork"
                                    }
                                }))}
                                className="gap-2 cursor-pointer"
                                title={t("focusItemDeepWorkTip")}
                            >
                                <Coffee className="size-3.5 text-violet-500"/>
                                <span className="flex-1">{t("focusItemDeepWork")}</span>
                                <kbd className="text-[9px] text-muted-foreground">90m</kbd>
                            </MenubarItem>
                        </Tip>
                        <Tip
                            tip={t("focusItemCustomSessionTip")}>
                            <MenubarItem
                                onClick={() => window.dispatchEvent(new CustomEvent("praxam:focus-command", {
                                    detail: {
                                        command: "start",
                                        preset: "custom"
                                    }
                                }))}
                                className="gap-2 cursor-pointer"
                                title={t("focusItemCustomSessionTitleTip")}
                            >
                                <SettingsIcon className="size-3.5 text-muted-foreground"/>
                                <span className="flex-1">{t("focusItemCustomSession")}</span>
                            </MenubarItem>
                        </Tip>
                        {/* The explicit START — nothing counts down until this (or the
              widget's Start button) is clicked: the
              item is now DYNAMIC — it shows the armed clock while
              waiting, becomes a live "Countdown running" row with a
              pulsing dot while counting (clicking would restart the
              clock, so it is disabled), and says so when nothing is
              armed. */}
                        <Tip tip={focusRunning
                            ? `The countdown is RUNNING (${focusClock} of ${focusPhaseLabel} left) — pause or stop it from the controls below.`
                            : focusArmed
                                ? `START the armed ${focusPhaseLabel} countdown (${focusClock}) — the timer never starts by itself.`
                                : "Nothing is armed yet — pick a preset above first (the timer never starts by itself)."}>
                            <MenubarItem
                                onClick={() => window.dispatchEvent(new CustomEvent("praxam:focus-command", {detail: {command: "begin"}}))}
                                className="gap-2 cursor-pointer"
                                disabled={focusRunning || !focusArmed}
                                title={focusRunning
                                    ? `Countdown running — ${focusClock} of ${focusPhaseLabel} left`
                                    : focusArmed
                                        ? `START the armed countdown (${focusClock} of ${focusPhaseLabel})`
                                        : "Arm a preset above first — the timer never starts by itself"}
                            >
                                {focusRunning ? (
                                    <span className="relative flex size-3.5 items-center justify-center" aria-hidden>
                                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60"/>
                                        <span className="relative inline-flex size-2 rounded-full bg-emerald-500"/>
                                    </span>
                                ) : (
                                    <Play className="size-3.5 text-emerald-500"/>
                                )}
                                <span className="flex-1">
                                    {focusRunning
                                        ? `Countdown running · ${focusClock}`
                                        : focusArmed
                                            ? `Start Countdown · ${focusClock} armed`
                                            : t("focusItemStartCountdown")}
                                </span>
                                {focusRunning && (
                                    <span className="text-[9px] font-semibold uppercase tracking-wider text-emerald-500">{t("focusItemLiveBadge")}</span>
                                )}
                            </MenubarItem>
                        </Tip>
                        <MenubarSeparator/>
                        {/* header for the live session control group (start /
            pause / skip / stop) — the armed presets above got a header,
            these runtime controls did not. */}
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {t("focusSectionControl")}
                        </MenubarLabel>
                        {/* The smart button — the label
              follows the mode (Start when armed · Pause while running ·
              Resume while held; disabled when idle), so its state is
              visible without clicking. */}
                        <Tip
                            tip={focusRunning
                                ? `PAUSE the running countdown (${focusClock} left).`
                                : focusPaused
                                    ? `RESUME the held countdown (${focusClock} left).`
                                    : focusArmed
                                        ? `START the armed ${focusPhaseLabel} countdown (${focusClock}).`
                                        : "Nothing to start, pause or resume — arm a preset above first."}>
                            <MenubarItem
                                onClick={() => window.dispatchEvent(new CustomEvent("praxam:focus-command", {detail: {command: "pause-resume"}}))}
                                className="gap-2 cursor-pointer"
                                disabled={!focusActive}
                                title={focusRunning
                                    ? `Pause (${focusClock} left)`
                                    : focusPaused
                                        ? `Resume (${focusClock} left)`
                                    : focusArmed
                                            ? `Start the armed countdown (${focusClock})`
                                            : "Arm a preset above first"}
                            >
                                {focusRunning ? (
                                    <PauseIcon className="size-3.5 text-amber-500"/>
                                ) : (
                                    <Play className="size-3.5 text-emerald-500"/>
                                )}
                                <span className="flex-1">
                                    {focusRunning
                                        ? `Pause · ${focusClock}`
                                        : focusPaused
                                            ? `Resume · ${focusClock}`
                                            : focusArmed
                                                ? `Start · ${focusClock}`
                                                : t("focusItemStartPauseResume")}
                                </span>
                                {focusPaused && (
                                    <span className="text-[9px] font-semibold uppercase tracking-wider text-amber-500">{t("focusItemHeldBadge")}</span>
                                )}
                            </MenubarItem>
                        </Tip>
                        {/* Skip is only meaningful
                            mid-session; it now disables itself while
                            idle and names the phase it would end. */}
                        <Tip
                            tip={focusActive
                                ? `Skip the remaining ${focusClock} of this ${focusPhaseLabel} — the next phase starts immediately. A skipped focus block does not count toward the statistics.`
                                : "Skip to the next phase — arm or start a session first."}>
                            <MenubarItem
                                onClick={() => window.dispatchEvent(new CustomEvent("praxam:focus-command", {detail: {command: "skip"}}))}
                                className="gap-2 cursor-pointer"
                                disabled={!focusActive}
                                title={focusActive ? `Skip this ${focusPhaseLabel} phase` : "Arm or start a session first"}
                            >
                                <SkipForward className="size-3.5 text-muted-foreground"/>
                                <span className="flex-1">{focusActive ? `Skip ${focusPhaseLabel === "focus" ? "Focus" : "Break"}` : t("focusItemSkipPhase")}</span>
                            </MenubarItem>
                        </Tip>
                        {/* Stop is DYNAMIC too: it shows
                            the remaining time while a session is live and
                            disables itself when there is nothing to stop. */}
                        <Tip tip={focusActive
                            ? `Stop and reset the ${focusPhaseLabel} session (${focusClock} left) — zen mode lifts, the tab title restores.`
                            : "No session is running — arm a preset above to start one."}>
                            <MenubarItem
                                onClick={() => window.dispatchEvent(new CustomEvent("praxam:focus-command", {detail: {command: "stop"}}))}
                                className="gap-2 cursor-pointer"
                                disabled={!focusActive}
                                title={focusActive ? `Stop the session (${focusClock} left)` : "No session running"}
                            >
                                <Square className="size-3.5 text-red-500"/>
                                <span className="flex-1">
                                    {focusActive ? `${t("focusItemStopSession")} · ${focusClock}` : t("focusItemStopSession")}
                                </span>
                            </MenubarItem>
                        </Tip>
                        <MenubarSeparator/>

                        {/* ── Ambient sounds — one quick master switch plus the mixer
              panel. The per-category track sublists were REMOVED: the
              mixer (below) contains all the sounds on one surface, so
              the navbar no longer duplicates it. */}
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {t("focusSectionAmbient")}
                        </MenubarLabel>
                        <Tip
                            tip={t("focusItemAmbientToggleTipCard")}>
                            <MenubarCheckboxItem
                                checked={ambient.on}
                                onCheckedChange={handleAmbientToggle}
                                className="gap-2 cursor-pointer"
                                title={t("focusItemAmbientToggleTip")}
                            >
                                {ambient.on ? <Volume2 className="size-3.5 text-emerald-500"/> :
                                    <VolumeX className="size-3.5 text-muted-foreground"/>}
                                <span
                                    className="flex-1">{ambient.on ? t("focusItemAmbientOn") : t("focusItemAmbientOff")}</span>
                                {ambient.activeCount > 0 && (
                                    <span
                                        className="text-[9px] text-muted-foreground">{ambient.activeCount} {t("focusItemInMixSuffix")}</span>
                                )}
                            </MenubarCheckboxItem>
                        </Tip>
                        <Tip
                            tip={t("focusItemAmbientMixerTipCard").replace("{count}", String(AMBIENT_TRACK_COUNT))}>
                            <MenubarItem
                                onClick={() =>
                                    window.dispatchEvent(new CustomEvent("praxam:ambient-mixer"))
                                }
                                className="gap-2 cursor-pointer"
                                title={t("focusItemAmbientMixerTip").replace("{count}", String(AMBIENT_TRACK_COUNT))}
                            >
                                <AudioWaveform className="size-3.5 text-emerald-500"/>
                                <span className="flex-1">{t("focusItemAmbientMixer")}</span>
                                {ambient.activeCount > 0 && (
                                    <span className="text-[9px] text-muted-foreground">{ambient.activeCount} {t("focusItemOnSuffix")}</span>
                                )}
                            </MenubarItem>
                        </Tip>
                        <MenubarSeparator/>
                        {/* header for the widget / statistics group — was a
              bare divider after the ambient section. */}
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {t("focusSectionStats")}
                        </MenubarLabel>
                        <Tip tip={t("focusItemShowFloatingTimerTipCard")}>
                            <MenubarItem
                                onClick={() => window.dispatchEvent(new CustomEvent("praxam:focus-command", {detail: {command: "show"}}))}
                                className="gap-2 cursor-pointer"
                                title={t("focusItemShowFloatingTimerTip")}
                            >
                                <Eye className="size-3.5 text-emerald-500"/>
                                <span className="flex-1">{t("focusItemShowFloatingTimer")}</span>
                            </MenubarItem>
                        </Tip>
                        <Tip tip={t("focusItemHideFloatingTimerTipCard")}>
                            <MenubarItem
                                onClick={() => window.dispatchEvent(new CustomEvent("praxam:focus-command", {detail: {command: "hide"}}))}
                                className="gap-2 cursor-pointer"
                                title={t("focusItemHideFloatingTimerTip")}
                            >
                                <EyeOff className="size-3.5 text-muted-foreground"/>
                                <span className="flex-1">{t("focusItemHideFloatingTimer")}</span>
                            </MenubarItem>
                        </Tip>
                        <Tip
                            tip={t("focusItemFocusSettingsTipCard")}>
                            <MenubarItem
                                onClick={() => window.dispatchEvent(new CustomEvent("praxam:focus-command", {detail: {command: "settings"}}))}
                                className="gap-2 cursor-pointer"
                                title={t("focusItemFocusSettingsTip")}
                            >
                                <SettingsIcon className="size-3.5 text-muted-foreground"/>
                                <span className="flex-1">{t("focusItemFocusSettings")}</span>
                            </MenubarItem>
                        </Tip>
                        <Tip tip={t("focusItemStudyStatisticsTipCard")}>
                            <MenubarItem
                                onClick={() => window.dispatchEvent(new CustomEvent("praxam:focus-command", {detail: {command: "stats"}}))}
                                className="gap-2 cursor-pointer"
                                title={t("focusItemStudyStatisticsTip")}
                            >
                                <BarChart3 className="size-3.5 text-icon-info"/>
                                <span className="flex-1">{t("focusItemStudyStatistics")}</span>
                            </MenubarItem>
                        </Tip>
                    </MenubarContent>
                </MenubarMenu>

                {/* ─── Examples menu — ready-made files ( request) ──
          Creates complete, runnable example files into the selected
          folder (or the first folder). File names + identifiers honor
          Settings → Editor → Naming style; the same library powers the
          Explorer's right-click "New example…" submenu. */}
                <MenubarMenu value="examples">
                    <MenubarTrigger asChild title={t("examplesItemTriggerTip")}>
                        <Button variant="ghost" size="sm" className="h-7 px-2.5 text-xs font-medium" role="menuitem">
                            {t("menuExamples")}
                        </Button>
                    </MenubarTrigger>
                    <MenubarContent align="start" className="w-72">
                        {/* The example library — one submenu per language, cascading
              into category → subcategory → example. */}
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {t("examplesSectionBrowse")}
                        </MenubarLabel>
                        {/* Nested language → (category) → subcategory → example
 (F2 + ). Subcategories are REAL SUBMENUS — divided
              from the beginning instead of one long flat list with tiny
              inline labels ("why not from the beginng div them; like
              yaml, u can grap the last examples into sub cats"). And
              single-category language groups (R, SQL, JSON, YAML, Shell)
              SKIP the redundant category level via exampleMenuNodes, so
              e.g. YAML lists CI / CD · Containers & services · …
              directly. Every leaf list is 3–28 items. */}
                        {examples?.exampleGroups().map((group) => (
                            <MirroredSub key={group.label} value={`examples-${group.label}`}>
                                <MenubarSubTrigger
                                    className="gap-2 cursor-pointer"
                                    title={`Ready-made ${group.label} examples, grouped by category and subcategory`}
                                >
                                    <span className="flex-1 font-medium">{group.label}</span>
                                    <span className="text-[9px] text-muted-foreground">
                  {group.categories.reduce((n, c) => n + c.examples.length, 0)}
                </span>
                                </MenubarSubTrigger>
                                <MenubarSubContent className="w-60 max-h-[440px] overflow-y-auto">
                                    {examples?.exampleMenuNodes(group).map((node) => (
                                        <MirroredSub key={node.label} value={`examples-${group.label}-${node.label}`}>
                                            <MenubarSubTrigger
                                                className="gap-2 cursor-pointer"
                                                title={
                                                    node.subcategories
                                                        ? `${node.count} ${node.label} examples, grouped by subcategory`
                                                        : `${node.count} ${node.label} examples`
                                                }
                                            >
                                                <span className="flex-1 truncate">{node.label}</span>
                                                <span className="text-[9px] text-muted-foreground">{node.count}</span>
                                            </MenubarSubTrigger>
                                            <MenubarSubContent className="w-56 max-h-[420px] overflow-y-auto">
                                                {node.subcategories
                                                    ? node.subcategories.map((sub) => (
                                                        <MirroredSub key={sub.label} value={`examples-${group.label}-${node.label}-${sub.label}`}>
                                                            <MenubarSubTrigger
                                                                className="gap-2 cursor-pointer"
                                                                title={`${sub.examples.length} ${sub.label} examples`}
                                                            >
                                                                <span className="flex-1 truncate">{sub.label}</span>
                                                                <span
                                                                    className="text-[9px] text-muted-foreground">{sub.examples.length}</span>
                                                            </MenubarSubTrigger>
                                                            <MenubarSubContent
                                                                className="w-56 max-h-[380px] overflow-y-auto">
                                                                {sub.examples.map((ex) => (
                                                                    <ExampleMenuItem key={ex.id} ex={ex}
                                                                                     onCreateExample={onCreateExample}/>
                                                                ))}
                                                            </MenubarSubContent>
                                                        </MirroredSub>
                                                    ))
                                                    : node.examples?.map((ex) => (
                                                        <ExampleMenuItem key={ex.id} ex={ex}
                                                                         onCreateExample={onCreateExample}/>
                                                    ))}
                                            </MenubarSubContent>
                                        </MirroredSub>
                                    ))}
                                </MenubarSubContent>
                            </MirroredSub>
                        ))}
                        <MenubarSeparator/>
                        <MenubarItem disabled className="text-[10px] text-muted-foreground">
                            {t("examplesItemFooter")}
                        </MenubarItem>
                    </MenubarContent>
                </MenubarMenu>

                {/* ─── Help menu ─────────────────────────────────────────── */}
                <MenubarMenu value="help">
                    <MenubarTrigger asChild title={t("helpItemTriggerTip")}>
                        <Button variant="ghost" size="sm" className="h-7 px-2.5 text-xs font-medium" role="menuitem">
                            {t("menuHelp")}
                        </Button>
                    </MenubarTrigger>
                    <MenubarContent align="start" className="w-56">
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {t("helpSectionGettingStarted")}
                        </MenubarLabel>
                        <MenubarItem onClick={onShowShortcuts} disabled={!onShowShortcuts}
                                     className="gap-2 cursor-pointer"
                                     title={t("helpItemShortcutsTip")}>
                            <Keyboard className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("helpItemShortcuts")}</span>
                        </MenubarItem>
                        {/* practice mode over the same registry. */}
                        <MenubarItem onClick={onOpenShortcutTrainer} disabled={!onOpenShortcutTrainer}
                                     className="gap-2 cursor-pointer"
                                     title={t("helpItemShortcutTrainerTip")}>
                            <GraduationCap className="size-3.5 text-icon-info"/>
                            <span className="flex-1">{t("helpItemShortcutTrainer")}</span>
                        </MenubarItem>
                        <MenubarItem onClick={onOpenTutorial} disabled={!onOpenTutorial}
                                     className="gap-2 cursor-pointer"
                                     title={t("helpItemTutorialTip")}>
                            <HelpCircle className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">{t("helpItemTutorial")}</span>
                        </MenubarItem>
                        <MenubarItem
                            onClick={onInstallApp}
                            disabled={!onInstallApp}
                            className="gap-2 cursor-pointer"
                            title={t("helpItemInstallAppTip")}
                        >
                            <Download className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">{t("helpItemInstallApp")}</span>
                        </MenubarItem>
                        {/* "About me" — the author's profile, fetched
              from https://hossambalaha.github.io/ at build time of this
              dialog (content distilled into the AboutAuthorDialog
              component below). */}
                        <MenubarItem
                            onClick={onCheckUpdates}
                            disabled={!onCheckUpdates}
                            className="gap-2 cursor-pointer"
                            title={t("helpItemCheckUpdatesTip")}
                        >
                            <Rocket className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">{t("helpItemCheckUpdates")}</span>
                        </MenubarItem>
                        {/* Environment Doctor — the local tools health check: probes python3/git/node/docker/bun/curl/make and suggests per-OS fix commands; never installs anything itself. */}
                        <MenubarItem onClick={onOpenEnvDoctor} disabled={!onOpenEnvDoctor}
                                     className="gap-2 cursor-pointer"
                                     title={t("helpItemEnvDoctorTip")}>
                            <Stethoscope className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">{t("helpItemEnvDoctor")}</span>
                        </MenubarItem>
                        {/* Workspace stats — the local-only dashboard (languages, lines, runs, AI interactions); nothing leaves the device. */}
                        <MenubarItem onClick={onOpenWorkspaceStats} disabled={!onOpenWorkspaceStats}
                                     className="gap-2 cursor-pointer"
                                     title={t("helpItemWorkspaceStatsTip")}>
                            <BarChart3 className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">{t("helpItemWorkspaceStats")}</span>
                        </MenubarItem>
                        <MenubarLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                            {t("helpSectionAbout")}
                        </MenubarLabel>
                        <MenubarItem
                            onClick={() => setAboutOpen(true)}
                            className="gap-2 cursor-pointer"
                            title={t("helpItemAboutAuthorTip")}
                        >
                            <UserRound className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">{t("helpItemAboutAuthor")}</span>
                        </MenubarItem>
                        <MenubarSeparator/>
                        {/* External destinations — Help ▸ View On GitHub / Read
              The Docs / Support The Project navigates straight to the external
              page (a new browser tab, noopener + noreferrer). The in-app
              "Open in modal" iframe chooser was removed: GitHub, ReadTheDocs
              and BuyMeACoffee all send X-Frame-Options deny, so the modal only
              ever showed a refusal fallback — the direct tab is the honest path. */}
                        <MenubarItem
                            onClick={() => OpenExternalDestination("https://github.com/HossamBalaha/Praxam")}
                            className="gap-2 cursor-pointer"
                            title={t("helpItemViewOnGithubTip")}
                        >
                            <Github className="size-3.5 text-muted-foreground"/>
                            <span className="flex-1">{t("helpItemViewOnGithub")}</span>
                            <ExternalLink className="size-3 text-muted-foreground"/>
                        </MenubarItem>
                        {/* The ReadTheDocs site — the full user + developer
              documentation built from docs/ (Sphinx + Furo, MyST
              Markdown): getting started, feature tours, per-subsystem
              guides, settings, shortcuts and the reference set. */}
                        <MenubarItem
                            onClick={() => OpenExternalDestination("https://praxam.readthedocs.io/en/latest/")}
                            className="gap-2 cursor-pointer"
                            title={t("helpItemReadTheDocsTip")}
                        >
                            <BookOpen className="size-3.5 text-icon-info"/>
                            <span className="flex-1">{t("helpItemReadTheDocs")}</span>
                            <ExternalLink className="size-3 text-muted-foreground"/>
                        </MenubarItem>
                        {/* Support the project — the optional coffee QR
                            dialog. Praxam is free (CC BY-NC 4.0) and fully
                            offline; this is the one, clearly-optional
                            way to say thanks — the dialog carries the
                            phone-scannable QR (public/support/
                            qr-code.png) beside the link. */}
                        <MenubarItem
                            onClick={() => OpenExternalDestination("https://www.buymeacoffee.com/hossammbalaha")}
                            className="gap-2 cursor-pointer"
                            title={t("helpItemSupportProjectTip")}
                        >
                            <Coffee className="size-3.5 text-amber-500"/>
                            <span className="flex-1">{t("helpItemSupportProject")}</span>
                            <ExternalLink className="size-3 text-muted-foreground"/>
                        </MenubarItem>
                        {/* The phone-scannable coffee QR — a LOCAL dialog
                            (public/support/qr-code.png) raised by the
                            praxam:open-support window event; the dialog's
                            own button then opens the external page. No
                            third-party content is ever embedded here. */}
                        <MenubarItem
                            onClick={() => window.dispatchEvent(new Event("praxam:open-support"))}
                            className="gap-2 cursor-pointer"
                            title={t("helpItemSupportQrTip")}
                        >
                            <QrCode className="size-3.5 text-amber-500"/>
                            <span className="flex-1">{t("helpItemSupportQr")}</span>
                        </MenubarItem>
                    </MenubarContent>
                </MenubarMenu>

            </Menubar>

            {/* Spacer — pushes the right-side actions to the right edge. */}
            <div className="flex-1"/>

            {/* Right-side quick actions — the few things that earn a
          permanent slot in the bar (vs. being buried in a menu).
          These mirror the desktop editor's right-aligned toolbar: search, run
          history, refresh, settings, theme.

          The WHOLE cluster rides ONE horizontally-scrollable strip,
          and the strip is WIDTH-CAPPED at HALF the menu bar: with many
          quick actions toggled on, the buttons stay inside their own
          bounded pan strip (scrolling horizontally, panning with the
          wheel / middle-click drag / Shift+wheel) instead of claiming
          every leftover pixel up to the menus — the Menubar keeps its
          full width (shrink-0 below), the spacer absorbs the rest, and
          the cluster can never crowd or overflow onto the menu side
          of the bar. shrink + min-w-0 keep the strip the FIRST thing
          to yield when the window narrows. */}
            <div
                ref={quickActionsPanRef}
                className="flex h-full max-w-[50%] min-w-0 shrink flex-nowrap items-center gap-0.5 overflow-x-auto pb-0.5 [scrollbar-width:thin] [&::-webkit-scrollbar]:h-1.5"
                title="Scroll the quick actions left/right — wheel, middle-click drag, or Shift+wheel"
            >

                {/* the quick-action cluster — Run (with the
          active run-config badge + pinned entry point), Jump, the
          layout preset cycler and the terminal toggle. */}
                {onNavbarRun && qa("run") && (
                    <Tip
                        side="bottom"
                        tip={caps.canRun ? "Run the current file — or the pinned entry point when one is set (right-click a file ▸ Pin as run entry point)" : `Runs need a runnable file (.py, or an installed runtime's own extension — see the tooltip when enabled) — ${kindHint}`}
                    >
                        {/* aria-disabled (NOT the native disabled attribute): a native
              disabled button swallows every pointer event, so no tooltip could
              ever appear on it — the exact gap this bridge exists to close. The
              click guard below keeps it inert. */}
                        <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                                if (caps.canRun) onNavbarRun();
                            }}
                            aria-disabled={!caps.canRun}
                            className={cn(
                                "h-7 gap-1.5 px-2 text-xs font-medium",
                                caps.canRun
                                    ? "text-emerald-600 dark:text-emerald-400"
                                    : "text-muted-foreground opacity-60 cursor-not-allowed"
                            )}
                            aria-label="Run pinned entry point or the current file"
                        >
                            <Play className="size-3.5"/>
                            <span className="hidden md:inline">{t("runButton")}</span>
                            {runConfigBadge && (
                                <span
                                    className="hidden lg:inline rounded bg-muted px-1.5 py-0.5 text-[9px] font-mono text-muted-foreground max-w-24 truncate">
              {runConfigBadge}
            </span>
                            )}
                        </Button>
                    </Tip>
                )}
                {onOpenJumpList && qa("jump") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={onOpenJumpList}
                        className="size-8 sm:size-7"
                        aria-label="Jump to anything (Ctrl+Shift+J)"
                        title="Jump to anything — pinned tabs, favorites, recents, last runs (Ctrl+Shift+J)"
                    >
                        <CornerDownLeft className="size-3.5"/>
                    </Button>
                )}
                {/* the Screenshot quick-action — a SPLIT button: the camera fires
          the DEFAULT kind (Settings → Capture → Make Default), the small
          chevron next to it opens the mode picker (window / whole-file
          code / region), with a check on the current default. The chosen
          capture opens the Screenshot Studio already firing; the studio
          handles Save To File / Download / Copy. */}
                {onScreenshot && qa("screenshot") && (
                    <div className="flex items-center" role="group"
                         aria-label="Screenshots — default kind plus mode picker">
                        <Button
                            variant="ghost"
                            size="icon"
                            className="size-8 sm:size-7"
                            onClick={() => onScreenshot(defaultShotMode)}
                            aria-label={`Take the default screenshot (${defaultShotMode === "code" ? "whole open file" : defaultShotMode === "selection" ? "dragged region" : "window"})`}
                            title={`Screenshots — fires the default kind (${defaultShotMode}). Change it under Settings → Capture → Screenshot Capture; the chevron picks another kind once (Edit ▸ Screenshots too)`}
                        >
                            <Camera className="size-3.5 text-emerald-500"/>
                        </Button>
                        <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                                <Button
                                    variant="ghost"
                                    size="icon"
                                    className="size-8 sm:size-7 w-6 sm:w-5 px-0"
                                    aria-label="Choose a screenshot kind"
                                    title="Pick the screenshot kind for this click — the check marks the camera button's default"
                                >
                                    <ChevronDown className="size-3 text-muted-foreground"/>
                                </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-60">
                                <DropdownMenuLabel
                                    className="text-xs text-muted-foreground">{t("editSectionScreenshots")}</DropdownMenuLabel>
                                <DropdownMenuItem onClick={() => onScreenshot("window")}
                                                  className="gap-2 cursor-pointer"
                                                  title={t("editItemScreenshotWindowPickerTip")}>
                                    <Monitor className="size-3.5 text-icon-info"/>
                                    <span className="flex-1">{t("editItemScreenshotWindow")}</span>
                                    {defaultShotMode === "window" &&
                                      <Check className="size-3.5 text-emerald-500" role="img" aria-label="default kind"/>}
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => onScreenshot("code")} className="gap-2 cursor-pointer"
                                                  title={t("editItemScreenshotCodePickerTip")}>
                                    <ImageIcon className="size-3.5 text-emerald-500"/>
                                    <span className="flex-1">{t("editItemScreenshotCode")}</span>
                                    {defaultShotMode === "code" &&
                                      <Check className="size-3.5 text-emerald-500" role="img" aria-label="default kind"/>}
                                </DropdownMenuItem>
                                <DropdownMenuItem onClick={() => onScreenshot("selection")}
                                                  className="gap-2 cursor-pointer"
                                                  title={t("editItemScreenshotRegionPickerTip")}>
                                    <MousePointerSquareDashed className="size-3.5 text-amber-500"/>
                                    <span className="flex-1">{t("editItemScreenshotRegion")}</span>
                                    {defaultShotMode === "selection" &&
                                      <Check className="size-3.5 text-emerald-500" role="img" aria-label="default kind"/>}
                                </DropdownMenuItem>
                            </DropdownMenuContent>
                        </DropdownMenu>
                    </div>
                )}
                {/* the Developer-Toolbox quick-action — sits NEXT TO the
screenshot camera; same click as Tools ▸ Developer
Toolbox. Gated by the top-right quick-actions config. The
glyph comes from the shared map (toolbox-icons.tsx) so the
menu items and the dialog title show the SAME wrench. */}
                {onOpenDevToolbox && qa("toolbox") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => onOpenDevToolbox?.()}
                        className="size-8 sm:size-7"
                        aria-label="Open the Developer Toolbox"
                        title="Developer Toolbox — offline converters, encoders, hashes, generators, colors, network, time, reference, media studios (Tools ▸ Developer Toolbox too)"
                    >
                        <ToolboxIcon className="size-3.5 text-violet-500"/>
                    </Button>
                )}
                {onApplyLayoutPreset && qa("layout") && (
                    /* the layout button is a DROPDOWN — pick the
preset directly instead of cycling one-by-one. The old cycler stays
available in Window ▸ as "Step to next preset". */
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                variant="ghost"
                                size="icon"
                                className={cn("size-8 sm:size-7", layoutPresetId && "bg-muted")}
                                aria-label="Switch layout preset"
                                title={
                                    layoutPresetId
                                        ? `Layout: ${LAYOUT_PRESETS.find((p) => p.id === layoutPresetId)?.label ?? "custom"} — click to pick another`
                                        : "Pick a layout preset"
                                }
                            >
                                <LayoutGrid className="size-3.5"/>
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-56">
                            <DropdownMenuLabel className="text-xs text-muted-foreground">{t("windowSectionPresets")}</DropdownMenuLabel>
                            {LAYOUT_PRESETS.map((preset) => (
                                <DropdownMenuItem
                                    key={preset.id}
                                    onClick={() => onApplyLayoutPreset?.(preset.id)}
                                    className="gap-2 cursor-pointer"
                                >
                                    <LayoutGrid
                                        className={cn("size-3.5", layoutPresetId === preset.id ? "text-emerald-500" : "text-muted-foreground")}/>
                                    <span className="flex-1">{preset.label}</span>
                                    {layoutPresetId === preset.id && (
                                        <span
                                            className="text-[9px] text-emerald-600 dark:text-emerald-400">{t("windowItemActiveBadge")}</span>
                                    )}
                                </DropdownMenuItem>
                            ))}
                            {onCycleLayoutPreset && (
                                <>
                                    <DropdownMenuSeparator/>
                                    <DropdownMenuItem onClick={onCycleLayoutPreset} className="gap-2 cursor-pointer">
                                        <RefreshCw className="size-3.5 text-muted-foreground"/>
                                        <span className="flex-1">{t("windowItemStepToNextPreset")}</span>
                                    </DropdownMenuItem>
                                </>
                            )}
                            {onResetLayout && (
                                <DropdownMenuItem onClick={onResetLayout} className="gap-2 cursor-pointer">
                                    <Undo2 className="size-3.5 text-muted-foreground"/>
                                    <span className="flex-1">{t("windowItemResetLayout")}</span>
                                </DropdownMenuItem>
                            )}
                        </DropdownMenuContent>
                    </DropdownMenu>
                )}
                {onToggleTerminalPanel && qa("terminal") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={onToggleTerminalPanel}
                        aria-pressed={terminalPanelOpen}
                        className={cn("size-8 sm:size-7", terminalPanelOpen && "bg-muted")}
                        aria-label="Toggle the terminal panel (Ctrl+`)"
                        title="Toggle the terminal panel (Ctrl+`)"
                    >
                        <TerminalSquare className="size-3.5"/>
                    </Button>
                )}
                {/* ─── the EXTRA quick actions ─────────────────────────────────
More slots in the SAME cluster pattern (ghost icon
buttons, tooltip + aria-label). Unlike the 13 established
switches, these are OPT-IN: each rides the persisted
topRightQuickActions map (Settings → Nav → "Top-right quick
actions" — same storage, same mechanism) but its switch
defaults to OFF, so the button is completely HIDDEN from the
bar until its switch holds an explicit true (qaExtra). The
live button renders ONLY when enabled — no grey disabled
placeholders. Every action
stays reachable from the menus.
Terminal / run history / AI chat were suggested too but
already have established buttons above — these are the
genuinely new slots. */}
                {onOpenCommandPalette && qaExtra("palette") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={onOpenCommandPalette}
                        className="size-8 sm:size-7"
                        aria-label="Command palette"
                        title="Command palette — every action in one searchable list (Ctrl+Shift+P)"
                    >
                        <Command className="size-3.5"/>
                    </Button>
                )}
                {onToggleDistractionFree && qaExtra("distractionFree") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={onToggleDistractionFree}
                        aria-pressed={distractionFree}
                        className={cn("size-8 sm:size-7", distractionFree && "bg-muted")}
                        aria-label="Distraction-free mode"
                        title="Distraction-free mode — just the editor (Shift+F11)"
                    >
                        <Eye className="size-3.5"/>
                    </Button>
                )}
                {onOpenRunQueue && qaExtra("runQueue") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={onOpenRunQueue}
                        className="size-8 sm:size-7"
                        aria-label="Run queue"
                        title="Run queue — every run executing right now, with per-run Stop"
                    >
                        <ListVideo className="size-3.5"/>
                    </Button>
                )}
                {onOpenScheduler && qaExtra("scheduler") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={onOpenScheduler}
                        className="size-8 sm:size-7"
                        aria-label="Scheduled runs"
                        title="Scheduled runs — re-run scripts on a fixed interval"
                    >
                        <CalendarClock className="size-3.5"/>
                    </Button>
                )}
                {/* ── MORE opt-in quick actions — same
mechanism, same default-OFF, same Settings → Nav switches:
Go-to-file, Bookmarks, Dependency Manager, Jump list. Their
handlers already existed as menu actions; the bar just never
offered them. OFF = fully hidden (no disabled placeholder).
───────────────────────────── */}
                {onGoToFile && qaExtra("goToFile") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={onGoToFile}
                        className="size-8 sm:size-7"
                        aria-label="Go to file"
                        title="Go to file (⌘T) — jump straight to any file in the project"
                    >
                        <FileSearch className="size-3.5"/>
                    </Button>
                )}
                {onOpenBookmarks && qaExtra("bookmarks") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={onOpenBookmarks}
                        className="size-8 sm:size-7"
                        aria-label="Bookmarks"
                        title="Bookmarks — favorites + line bookmarks, one click to jump"
                    >
                        <Bookmark className="size-3.5"/>
                    </Button>
                )}
                {onOpenDependencyManager && qaExtra("dependencyManager") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={onOpenDependencyManager}
                        className="size-8 sm:size-7"
                        aria-label="Dependency Manager"
                        title="Dependency Manager — browse / install / remove the environment's pip packages"
                    >
                        <Package className="size-3.5"/>
                    </Button>
                )}
                {onOpenJumpList && qaExtra("jumpList") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={onOpenJumpList}
                        className="size-8 sm:size-7"
                        aria-label="Jump list"
                        title="Jump list — symbols and outline places in the open file"
                    >
                        <MapPin className="size-3.5"/>
                    </Button>
                )}
                {/* ── MORE opt-in quick actions (all default-OFF, Settings → Nav
          → "Top-right quick actions" — same mechanism as the eight
          extras above: the button renders ONLY on an explicit true,
          OFF = fully hidden, and every action stays reachable from
          its menu). With all of these on, the pan strip above keeps
          the cluster one row that scrolls horizontally. */}
                {onOpenProjectSymbols && qaExtra("projectSymbols") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={onOpenProjectSymbols}
                        className="size-8 sm:size-7"
                        aria-label="Go to symbol in project"
                        title="Go to symbol in project — functions, classes, methods across every folder"
                    >
                        <Layers className="size-3.5 text-icon-info"/>
                    </Button>
                )}
                {onOpenSnippets && qaExtra("snippets") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={onOpenSnippets}
                        className="size-8 sm:size-7"
                        aria-label="Snippets"
                        title="Snippets palette (Ctrl+/) — insert reusable code snippets"
                    >
                        <Terminal className="size-3.5 text-muted-foreground"/>
                    </Button>
                )}
                {onOpenSnippetManager && qaExtra("snippetManager") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={onOpenSnippetManager}
                        className="size-8 sm:size-7"
                        aria-label="Snippet Manager"
                        title="Snippet Manager — rename, edit, delete, import / export snippet packs"
                    >
                        <Scissors className="size-3.5 text-emerald-500"/>
                    </Button>
                )}
                {onOpenLocalHistory && qaExtra("localHistory") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={onOpenLocalHistory}
                        className="size-8 sm:size-7"
                        aria-label="Local file history"
                        title="Local file history — every save creates a snapshot you can roll back to"
                    >
                        <FileClock className="size-3.5 text-amber-500"/>
                    </Button>
                )}
                {onOpenGitLog && qaExtra("gitLog") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={onOpenGitLog}
                        className="size-8 sm:size-7"
                        aria-label="Commit history"
                        title="Git commit history — messages, changed files and full diffs"
                    >
                        <History className="size-3.5 text-icon-info"/>
                    </Button>
                )}
                {onOpenGitDiff && qaExtra("gitDiff") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={onOpenGitDiff}
                        className="size-8 sm:size-7 relative"
                        aria-label="Git changes"
                        title="Git diff — side-by-side diff of every modified file"
                    >
                        <Columns2 className="size-3.5 text-violet-500"/>
                        {gitDirtyCount != null && gitDirtyCount > 0 && (
                            <span
                                className="absolute -top-0.5 -right-0.5 min-w-3.5 h-3.5 px-1 rounded-full bg-violet-500 text-white text-[9px] font-medium flex items-center justify-center">
              {gitDirtyCount > 99 ? "99+" : gitDirtyCount}
            </span>
                        )}
                    </Button>
                )}
                {onOpenChartPreview && qaExtra("chartPreview") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={onOpenChartPreview}
                        disabled={!csvTableOpen}
                        className="size-8 sm:size-7"
                        aria-label="Chart preview"
                        title={csvTableOpen ? "Chart preview — pick X/Y columns of the current CSV and get an instant chart" : "Chart preview opens when a CSV or TSV file is active"}
                    >
                        <BarChart3 className="size-3.5 text-emerald-500"/>
                    </Button>
                )}
                {onOpenSqlWorkbench && qaExtra("sqlWorkbench") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={onOpenSqlWorkbench}
                        className="size-8 sm:size-7"
                        aria-label="SQLite workbench"
                        title="SQLite workbench — pick a .db file, browse the schema, run read-only queries"
                    >
                        <Database className="size-3.5 text-icon-ai"/>
                    </Button>
                )}
                {onToggleFullscreen && qaExtra("fullscreen") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={onToggleFullscreen}
                        className="size-8 sm:size-7"
                        aria-label="Toggle fullscreen"
                        title="Fullscreen (F11) — the browser's whole window"
                    >
                        <Maximize2 className="size-3.5 text-muted-foreground"/>
                    </Button>
                )}
                {onOpenShortcutTrainer && qaExtra("shortcutTrainer") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={onOpenShortcutTrainer}
                        className="size-8 sm:size-7"
                        aria-label="Shortcut trainer"
                        title="Shortcut trainer — browse + practice the keyboard shortcuts with instant feedback"
                    >
                        <GraduationCap className="size-3.5 text-icon-info"/>
                    </Button>
                )}
                {onShowShortcuts && qaExtra("shortcuts") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={onShowShortcuts}
                        className="size-8 sm:size-7"
                        aria-label="Keyboard shortcuts"
                        title="Keyboard shortcuts — the full reference dialog"
                    >
                        <Keyboard className="size-3.5 text-muted-foreground"/>
                    </Button>
                )}
                <div className="w-px h-5 bg-border mx-0.5 shrink-0"/>

                {qa("search") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={onOpenSearch}
                        className="size-8 sm:size-7"
                        aria-label="Search scripts (Ctrl+K)"
                        title="Search scripts (Ctrl+K)"
                    >
                        <Search className="size-3.5"/>
                    </Button>
                )}
                {qa("ai") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => onToggleAiChat?.()}
                        aria-pressed={aiChatOpen}
                        aria-label="Toggle AI chat assistant"
                        title="Toggle AI chat assistant"
                        className={cn(
                            "size-8 sm:size-7 relative",
                            aiChatOpen && "bg-purple-500/10 text-purple-600 dark:text-purple-400"
                        )}
                    >
                        <Sparkles className="size-3.5 text-purple-500"/>
                    </Button>
                )}
                {qa("history") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={onOpenHistory}
                        className="size-8 sm:size-7 relative"
                        aria-label="Run history (⌘⇧H)"
                        title="Run history (⌘⇧H)"
                    >
                        <History className="size-3.5"/>
                        {historyCount != null && historyCount > 0 && (
                            <span
                                className="absolute -top-0.5 -right-0.5 min-w-3.5 h-3.5 px-1 rounded-full bg-emerald-500 text-white text-[9px] font-medium flex items-center justify-center">
              {historyCount > 99 ? "99+" : historyCount}
            </span>
                        )}
                    </Button>
                )}
                {qa("refresh") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={onRefresh}
                        disabled={refreshing}
                        className="size-8 sm:size-7"
                        aria-label="Refresh project (⌘⇧R)"
                        title="Refresh project (⌘⇧R)"
                    >
                        <RefreshCw className={cn("size-3.5", refreshing && "animate-spin")}/>
                    </Button>
                )}
                {qa("settings") && (
                    <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => onOpenSettings?.()}
                        className="size-8 sm:size-7"
                        aria-label="Settings (⌘,)"
                        title="Settings (⌘,)"
                    >
                        <SettingsIcon className="size-3.5"/>
                    </Button>
                )}
                {qa("theme") && (
                    /* Interface-theme picker — a DROPDOWN now. One Light / Dark
ride next-themes; the rest set data-theme from
lib/ui-themes.ts. Rows show a 3-dot swatch + label; the
active theme carries the check. */
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-8 sm:h-7 gap-1.5 px-2 text-xs"
                                aria-label="Interface theme"
                                title={`Interface theme: ${activeUiTheme.label} — click to pick a theme`}
                            >
                                {isDark ? <Moon className="size-3.5 text-icon-ai"/> :
                                    <Sun className="size-3.5 text-amber-500"/>}
                                <span className="hidden md:inline truncate max-w-[92px]">{activeUiTheme.label}</span>
                                <ChevronDown className="size-3 text-muted-foreground"/>
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="w-60 max-h-[420px] overflow-y-auto">
                            <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                                {t("toolsItemInterfaceTheme")}
                            </DropdownMenuLabel>
                            {UI_THEMES.map((t) => (
                                <DropdownMenuItem
                                    key={t.id}
                                    onClick={() => onSetUiTheme?.(t.id)}
                                    className="gap-2 cursor-pointer"
                                    title={t.hint}
                                >
                                    {/* swatch — bg / panel / accent / fg dots, like the
                    code-theme picker's chips */}
                                    <span
                                        className="flex items-center justify-center size-4 rounded-sm border border-foreground/10 shrink-0"
                                        style={{backgroundColor: t.swatch.bg}}
                                        aria-hidden="true"
                                    >
                  <span className="size-1.5 rounded-full" style={{backgroundColor: t.swatch.accent}}/>
                </span>
                                    <span className="flex-1 truncate">{t.label}</span>
                                    {t.family === "dark" &&
                                      <Moon className="size-3 text-muted-foreground/70" aria-hidden="true"/>}
                                    {activeUiTheme.id === t.id && <Check className="size-3.5 text-emerald-500"/>}
                                </DropdownMenuItem>
                            ))}
                        </DropdownMenuContent>
                    </DropdownMenu>
                )}

                {/* Active-project indicator — a small chip on the right edge of
the menu bar so the user always sees which project is active. */}
                {qa("project") && (
                    <div
                        className="hidden md:flex items-center gap-1.5 px-2 h-7 rounded-md bg-muted/50 text-[10px] text-muted-foreground ml-1 shrink-0"
                        title={`Active project: ${activeProject ? projects?.find((p) => p.path === activeProject)?.name ?? "Custom" : "Default (python_scripts/)"}`}
                    >
                        <Library className="size-3 text-emerald-500"/>
                        <span className="truncate max-w-[160px] font-medium">
            {activeProject
                ? projects?.find((p) => p.path === activeProject)?.name ?? "Custom"
                : "Default"}
          </span>
                    </div>
                )}
            </div>
            {/* /quick-actions pan strip */}

            {/* the About-the-author dialog (Help → About the
          author…). Rendered here so it shares the MenuBar's state. */}
            <AboutAuthorDialog open={aboutOpen} onOpenChange={setAboutOpen}/>
            {/* The platform dialogs this bar owns — the CI log visualizer
         * (Tools ▸ Code Analysis), the Docker container manager and the
         * SSH remote workbench (Terminal menu). Same mount pattern as
         * the about dialog above: the bar owns their open state so the
         * menu items need no page-level wiring. */}
            <CiVisualizerDialog open={ciVisualizerOpen} onOpenChange={setCiVisualizerOpen}/>
            <DockerPanel open={dockerOpen} onOpenChange={setDockerOpen}/>
            <SshDialog open={sshOpen} onOpenChange={setSshOpen}/>
            {/* The Workbenches data dialogs — same owned-state mount as the
         * platform dialogs above (Tools ▸ Workbenches opens them). */}
            <SchemaDesignerDialog open={schemaDesignerOpen} onOpenChange={setSchemaDesignerOpen}/>
            <AnonymizeDialog open={anonymizeOpen} onOpenChange={setAnonymizeOpen}/>
            <VectorStoreDialog open={vectorStoreOpen} onOpenChange={setVectorStoreOpen}/>
        </div>
        </MenuTooltipsContext.Provider>
    );
}

/* ------------------------------------------------------------------ */
/*  BrandHeader — slim logo-only brand row rendered above the MenuBar */

/* ------------------------------------------------------------------ */

interface BrandHeaderProps {
    appName: string;
    tagline: string;
    className?: string;
}

/**
 * A slim, centered brand row rendered ABOVE the MenuBar: just the
 * logo. The app name + tagline used to be stacked beneath the logo,
 * which cost ~50px of vertical space on every screen for information
 * the user reads once — they now appear in a floating tooltip when
 * the logo is hovered (or focused — which also covers touch: tapping
 * the logo focuses it and shows the tooltip).
 *
 * The app name stays in the accessibility tree via the sr-only <h1>
 * and the button's aria-label, so screen readers and the document
 * outline are unchanged.
 */
export function BrandHeader({appName, tagline, className}: BrandHeaderProps) {
    return (
        <div
            role="banner"
            aria-label={`${appName} — ${tagline}`}
            className={cn(
                "flex items-center justify-center py-1.5 border-b bg-background/80 backdrop-blur supports-[backdrop-filter]:bg-background/60 shrink-0",
                className
            )}
        >
            {/* Keep the document outline (h1 = app name) without spending
          any visual space. */}
            <h1 className="sr-only">{appName}</h1>
            <Tooltip delayDuration={250}>
                <TooltipTrigger asChild>
                    <button
                        type="button"
                        aria-label={`${appName} — ${tagline}`}
                        title={`${appName} — ${tagline}`}
                        className="rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1"
                    >
                        <div className="size-7 rounded-lg overflow-hidden shadow-sm shrink-0">
                            <img src="/logo.svg" alt="" className="size-full" aria-hidden="true"/>
                        </div>
                    </button>
                </TooltipTrigger>
                <TooltipContent side="bottom" align="center" className="px-3 py-2 text-left">
                    <p className="text-xs font-semibold leading-tight">{appName}</p>
                    <p className="text-[10px] opacity-80 leading-tight">{tagline}</p>
                </TooltipContent>
            </Tooltip>
        </div>
    );
}

/* ------------------------------------------------------------------ */
/*  ShortcutsDialog — keyboard shortcuts reference                     */

/* ------------------------------------------------------------------ */

interface ShortcutsDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

const SHORTCUT_GROUPS_LOCAL = SHORTCUT_GROUPS;

/**
 * A modal dialog showing every keyboard shortcut in the app. Opened
 * by Help → Keyboard Shortcuts… (replaces the old behavior of opening
 * the command palette, which was misleading).
 *
 * Custom bindings (saved from the Settings → Shortcuts tab) are read
 * from localStorage on open and displayed in place of the defaults;
 * a small "custom" badge marks rebound shortcuts.
 */
export function ShortcutsDialog({open, onOpenChange}: ShortcutsDialogProps) {
    const [customs, setCustoms] = React.useState<Record<string, string>>({});
    React.useEffect(() => {
        if (open) setCustoms(loadCustomShortcuts());
    }, [open]);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-2xl max-h-[80vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Keyboard className="size-4 text-emerald-500"/>
                        Keyboard Shortcuts
                    </DialogTitle>
                    <DialogDescription>
                        Every shortcut in Praxam. Modifier keys: ⌘ = Cmd (macOS) / Ctrl (Windows/Linux). ⇧ = Shift. ⌥ =
                        Alt/Option. ↵ = Enter. Rebind shortcuts in Settings → Shortcuts.
                    </DialogDescription>
                </DialogHeader>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-4 py-2">
                    {SHORTCUT_GROUPS_LOCAL.map((g) => (
                        <div key={g.group} className="space-y-1.5">
                            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{g.group}</h3>
                            <div className="space-y-1">
                                {g.items.map((it) => {
                                    const custom = customs[it.id];
                                    const keys = custom ?? it.keys;
                                    return (
                                        <div key={it.id} className="flex items-center justify-between gap-3 text-xs">
                      <span className="text-foreground/80 flex items-center gap-1.5">
                        {it.action}
                          {custom && (
                              <span
                                  className="text-[9px] uppercase tracking-wider text-emerald-600 dark:text-emerald-400 font-semibold">
                            custom
                          </span>
                          )}
                      </span>
                                            <kbd
                                                className="font-mono text-[10px] px-1.5 py-0.5 rounded border bg-muted/50 text-foreground shrink-0">{keys}</kbd>
                                        </div>
                                    );
                                })}
                            </div>
                        </div>
                    ))}
                </div>
            </DialogContent>
        </Dialog>
    );
}

/* ------------------------------------------------------------------ */
/*  ExampleMenuItem — one example row in the Examples menu cascade     */
/* (extracted so the leaf item markup is written once */
/*  instead of duplicated per nesting level).                          */

/* ------------------------------------------------------------------ */

function ExampleMenuItem({
                             ex,
                             onCreateExample,
                         }: {
    ex: FileExample;
    onCreateExample?: (exampleId: string) => void;
}) {
    /* the translator for the tooltip's created-suffix — the menu-bar's
       own instance lives in the parent component; this leaf row needs
       its own so it re-renders on the language-changed event too. */
    const {t} = useChromeLanguage();
    return (
        <MenubarItem
            onClick={() => onCreateExample?.(ex.id)}
            disabled={!onCreateExample}
            className="gap-2 cursor-pointer"
            title={`${ex.description} — ${t("examplesItemCreatedSuffix")}`}
        >
            {ex.language === "python" ? (
                <FileCode2 className="size-3.5 text-emerald-500 shrink-0"/>
            ) : ex.language === "markdown" ? (
                <FileText className="size-3.5 text-icon-info shrink-0"/>
            ) : ex.language === "text" ? (
                <FileText className="size-3.5 text-muted-foreground shrink-0"/>
            ) : ex.language === "r" ? (
                <FileCode2 className="size-3.5 text-icon-info shrink-0"/>
            ) : ex.language === "sql" ? (
                <Database className="size-3.5 text-icon-ai shrink-0"/>
            ) : ex.language === "shell" ? (
                <Terminal className="size-3.5 text-teal-600 shrink-0"/>
            ) : ex.language === "yaml" ? (
                <Braces className="size-3.5 text-amber-500 shrink-0"/>
            ) : ex.language === "matlab" ? (
                /* the MATLAB example family. */
                <SquareSigma className="size-3.5 text-orange-500 shrink-0"/>
            ) : ex.language === "web" ? (
                /* the web family — design vs development tint. */
                ex.category === "Web Design" ? (
                    <Palette className="size-3.5 text-fuchsia-500 shrink-0"/>
                ) : (
                    <CodeXml className="size-3.5 text-cyan-600 shrink-0"/>
                )
            ) : ex.extension === ".gitignore" ? (
                <FileMinus className="size-3.5 text-red-400 shrink-0"/>
            ) : ex.extension === ".csv" ? (
                <Table className="size-3.5 text-amber-500 shrink-0"/>
            ) : (
                <Braces className="size-3.5 text-muted-foreground shrink-0"/>
            )}
            <span className="flex-1 truncate">{ex.label}</span>
        </MenubarItem>
    );
}

/* ------------------------------------------------------------------ */
/* AboutAuthorDialog — "About me" */

/* ------------------------------------------------------------------ */

/**
 * The author's profile, opened from Help → "About The Author…".
 * Content distilled from https://hossambalaha.github.io/ (re-fetched
 * 2026-11-28 for the new CV): roles, education, citation metrics,
 * selected highlights and links. Kept as a static, self-contained
 * dialog — no runtime fetch — so it works offline and renders
 * instantly.
 */
function AboutAuthorDialog({open, onOpenChange}: { open: boolean; onOpenChange: (o: boolean) => void }) {
    const {toast} = useToast();
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            {/* Width bumped xl → 2xl ("increase the width of About The Author
                a bit") — the education / highlights / link rows were cramped
                at 576px; 672px breathes without going near full-screen. */}
            <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <UserRound className="size-4 text-emerald-500"/>
                        About The Author
                    </DialogTitle>
                    <DialogDescription>
                        The developer behind Praxam.
                    </DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-1 text-sm">
                    <div className="flex items-start gap-3">
                        <div className="size-12 rounded-xl overflow-hidden border shadow-sm shrink-0">
                            <img src="/logo.svg" alt="" aria-hidden="true" className="size-full"/>
                        </div>
                        <div className="min-w-0">
                            <p className="font-semibold text-base leading-tight">Hossam Magdy Balaha</p>
                            <p className="text-xs text-muted-foreground mt-0.5">
                                AI Researcher &amp; Senior Full-Stack / Cross-Platform Engineer
                            </p>
                            <p className="text-xs text-muted-foreground">
                                Ph.D. Candidate &amp; Graduate Teaching Assistant, Bioengineering — University of Louisville
                            </p>
                            <p className="text-xs text-muted-foreground">
                                Assistant Lecturer, Computer Engineering &amp; Control Systems — Mansoura University
                            </p>
                        </div>
                    </div>

                    <div className="space-y-1.5">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                            <GraduationCap className="size-3.5"/>
                            Education
                        </h3>
                        <ul className="text-xs space-y-1 list-disc pl-4">
                            <li>Ph.D., Interdisciplinary Studies — Translational Bioengineering, University of
                                Louisville (2022–present)
                            </li>
                            <li>Graduate Certificate, AI in Medicine — University of Louisville (2024)</li>
                            <li>M.Sc., Computer Engineering &amp; Control Systems — Mansoura University (2020), GPA
                                4.00/4.00
                            </li>
                            <li>B.Sc., Computers &amp; Systems Engineering — Mansoura University (2016), 94.23% with
                                Honors
                            </li>
                        </ul>
                    </div>

                    <div className="space-y-1.5">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                            <Award className="size-3.5"/>
                            Selected highlights
                        </h3>
                        <ul className="text-xs space-y-1 list-disc pl-4">
                            <li>H-index 30 · 2,965+ citations (Google Scholar, Nov 2026)</li>
                            <li>Top 2% Scientists Globally — Stanford/Elsevier (2025 &amp; 2026)</li>
                            <li>Top-1000 Scholar (2026 edition) — Top 0.47% in AI in Cancer Detection</li>
                            <li>UofL Student Champion (2025–2026 academic year)</li>
                            <li>Best Student Paper Award (Track 6) — ICPR 2024</li>
                            <li>US patent: AI-based cervical vertebral maturation assessment</li>
                            <li>Author of &ldquo;The AI Starter Kit: From Data to Models with Python, Vol. 1&rdquo;
                                (KDP, Dec 2025)
                            </li>
                            <li>Associate Editor — Mansoura Engineering Journal</li>
                            <li>Teaches BE 544 (AI in Digital Histopathology) and BE 645 (AI &amp; Radiomics)</li>
                        </ul>
                    </div>

                    <div className="space-y-1.5">
                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                            <BookOpen className="size-3.5"/>
                            Research interests
                        </h3>
                        <p className="text-xs leading-relaxed">
                            Medical image analysis · Deep learning · Machine learning · Computer vision ·
                            Radiomics · Explainable AI · Digital image processing · Meta-heuristic optimization ·
                            Full-stack web development · IoT · Cloud computing · Embedded systems
                        </p>
                    </div>

                    <div className="flex flex-wrap gap-2 pt-1">
                        <Button
                            variant="outline"
                            size="sm"
                            className="h-8 gap-1.5 text-xs"
                            onClick={() => window.open("https://hossambalaha.github.io/", "_blank", "noopener,noreferrer")}
                            title="Open the author's personal website in a new tab"
                        >
                            <Link2 className="size-3.5 text-emerald-500"/>
                            Website
                        </Button>
                        <Button
                            variant="outline"
                            size="sm"
                            className="h-8 gap-1.5 text-xs"
                            onClick={() => window.open("https://github.com/HossamBalaha", "_blank", "noopener,noreferrer")}
                            title="Open the author's GitHub profile in a new tab"
                        >
                            <Github className="size-3.5"/>
                            GitHub
                        </Button>
                        <Button
                            variant="outline"
                            size="sm"
                            className="h-8 gap-1.5 text-xs"
                            onClick={() => window.open("https://scholar.google.com/citations?user=S_EDE0QAAAAJ&hl=en", "_blank", "noopener,noreferrer")}
                            title="Open the author's Google Scholar profile in a new tab"
                        >
                            <GraduationCap className="size-3.5 text-icon-info"/>
                            Scholar
                        </Button>
                        <Button
                            variant="outline"
                            size="sm"
                            className="h-8 gap-1.5 text-xs"
                            onClick={() => window.open("https://orcid.org/0000-0002-0686-4411", "_blank", "noopener,noreferrer")}
                            title="Open the author's ORCiD profile in a new tab"
                        >
                            <Fingerprint className="size-3.5 text-emerald-500"/>
                            ORCiD
                        </Button>
                        <Button
                            variant="outline"
                            size="sm"
                            className="h-8 gap-1.5 text-xs"
                            onClick={() => window.open("https://www.linkedin.com/in/hossam-magdy-balaha", "_blank", "noopener,noreferrer")}
                            title="Open the author's LinkedIn profile in a new tab"
                        >
                            <Linkedin className="size-3.5 text-icon-info"/>
                            LinkedIn
                        </Button>
                        <Button
                            variant="outline"
                            size="sm"
                            className="h-8 gap-1.5 text-xs"
                            title="Copy the author's primary email to the clipboard"
                            onClick={() => {
                                void navigator.clipboard
                                    .writeText("h3ossam@gmail.com")
                                    .then(() => toast({title: "Email copied", variant: "success"}));
                            }}
                        >
                            <Mail className="size-3.5 text-amber-500"/>
                            Email
                        </Button>
                    </div>
                </div>
            </DialogContent>
        </Dialog>
    );
}