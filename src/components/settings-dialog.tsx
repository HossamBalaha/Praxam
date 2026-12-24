"use client";

import * as React from "react";
import {
    applyNamedProfile,
    deleteNamedProfile,
    importNamedProfileText,
    isProfileCurrent,
    listNamedProfiles,
    type NamedProfile,
    profileFileName,
    saveNamedProfile,
    serializeNamedProfile,
} from "@/lib/settings-profiles-store";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger} from "@/components/ui/dropdown-menu";
import {Checkbox} from "@/components/ui/checkbox";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Switch} from "@/components/ui/switch";
import {Textarea} from "@/components/ui/textarea";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue,} from "@/components/ui/select";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
    Layers,
    Accessibility,
    Activity,
    AlignLeft,
    ArrowUpDown,
    ArrowUpFromLine,
    Bell,
    Blocks,
    BookOpen,
    Braces,
    Camera,
    CircleCheck,
    CircleX,
    Clock,
    Cloud,
    Code2,
    Columns2,
    Command,
    Contrast,
    CornerDownLeft,
    Crop,
    Crosshair,
    Database,
    Download,
    Equal,
    Eraser,
    ExternalLink,
    Eye,
    FileCode2,
    FileImage,
    FileText,
    FlaskConical,
    FolderClosed,
    FolderCog,
    Gauge,
    GitBranch,
    GitCommitHorizontal,
    GraduationCap,
    Hash,
    Highlighter,
    Images,
    IndentIncrease,
    Keyboard,
    Languages,
    ListOrdered,
    ListTree,
    Loader2,
    MessageSquareText,
    Moon,
    MoveHorizontal,
    Package,
    Palette,
    Palette as PaletteIcon,
    Paintbrush,
    PanelBottom,
    Percent,
    Play,
    Rainbow,
    RefreshCw,
    Repeat,
    RotateCcw,
    Ruler,
    Save,
    Search,
    Settings as SettingsIcon,
    ShieldAlert,
    ShieldCheck,
    TerminalSquare,
    ShieldQuestion,
    Sigma,
    Sparkles,
    Star,
    StickyNote,
    Table as TableIcon,
    Table,
    Tags,
    Terminal,
    Timer as TimerIcon,
    Trash2,
    TriangleAlert,
    Type,
    Upload,
    Volume2,
    Wand2,
    WrapText,
    Wrench,
    Zap,
    Undo2,
    History,
    ClipboardList,
    MousePointerClick,
    FolderSearch,
    Rocket,
    Github,
    RotateCw,
    Rss,
    MonitorCog,
} from "lucide-react";
import {playRunChime, requestRunNotifyPermission} from "@/lib/run-notify";
import {applyUiTheme, UI_THEMES} from "@/lib/ui-themes";
// the custom CSS snippets feature (Settings → Editor → Custom CSS).
import {
    applyUserCss,
    clearUserCss,
    loadUserCss,
    saveUserCss,
    validateUserCss,
} from "@/lib/user-css";
import {
    LoadSemanticPalette,
    SaveSemanticPalette,
    SEMANTIC_PALETTE_CLASSES,
    type SemanticPalette,
} from "@/lib/semantic-palette";
import {useTheme} from "next-themes";
import {SHOT_PALETTES} from "@/lib/screenshot-render";
import {STORAGE_PREFIX} from "@/lib/config";
import {Tabs, TabsContent, TabsList, TabsTrigger} from "@/components/ui/tabs";
import {Badge} from "@/components/ui/badge";
import {cn} from "@/lib/utils";
import {
    EXPORT_SECTION_IDS,
    EXPORT_SECTION_LABELS,
    type AiChatProvider,
    DEFAULT_SETTINGS,
    loadSettings,
    mergeProjectSettings,
    nextProviderId,
    pushSettingsHistory,
    readSettingsHistory,
    saveSettings,
    type Settings,
} from "@/lib/settings";
// relative "applied …" notes on the named-profile rows.
import {relativeTimeFrom} from "@/lib/toolbox-utils";
// the clipboard history store (the Clear button in the Clipboard section).
import {ClearClipboardHistory} from "@/lib/ClipboardHistory";
// per-language one-line intros — shared with the run picker + context menus.
import {LANGUAGE_INTROS} from "@/lib/context-menu-spec";
import {NAMING_STYLES, type NamingStyle} from "@/lib/naming-styles";
import {
    keyEventToCombo,
    loadCustomShortcuts,
    saveCustomShortcuts,
    SHORTCUT_GROUPS,
    type ShortcutItem,
} from "@/lib/shortcuts";
import {useToast} from "@/hooks/use-toast";
import {setChromeLanguage, useChromeLanguage} from "@/lib/i18n-react";
import {useMiddleMousePan} from "@/lib/middle-pan";
import {FocusTabSection} from "@/components/settings/focus-tab";
import {CollaborationTabSection} from "@/components/settings/collaboration-tab";
import {VenvLocateDialog, type LocatedVenv} from "@/components/venv-locate-dialog";
import {SettingRow, SettingsRowContext} from "@/components/settings/setting-row";
import {loadCollabSettings} from "@/lib/collab-store";
import {APP_VERSION} from "@/lib/config";
import {checkForUpdate, noteUpdateCheckRan} from "@/lib/update-check";
// the encrypted GitHub-Gist settings-profile cloud sync (the Backup tab's "Cloud sync" block).
import {
    DecryptProfilePayload,
    EncryptProfilePayload,
    GIST_PROFILE_FILE_NAME,
    PullProfileEnvelope,
    PushProfileToGist,
} from "@/lib/gist-sync";
import {
    DEFAULT_FOCUS_SETTINGS,
    FOCUS_PRESETS,
    type FocusSettings,
    loadFocusSettings,
    type PresetId,
    saveFocusSettings,
} from "@/lib/focus-settings";
import {ambientTracksByCategory, setAmbientMaster, toggleAmbient, useAmbientState,} from "@/lib/ambient";

/** Quick-add presets for the AI tab's provider manager. Each appends a
 * provider pre-filled with the runtime's default OpenAI-compatible
 * endpoint; the user only fills in the model (and a key, for hosted
 * APIs). Local servers (Ollama, LM Studio, vLLM, llama.cpp) need no
 * key. */
const PROVIDER_PRESETS: {
    label: string;
    hint: string;
    make: () => Omit<AiChatProvider, "id">;
}[] = [
    {
        label: "Ollama",
        hint: "Ollama's OpenAI-compatible endpoint — http://localhost:11434/v1. Set the model to one pulled locally (e.g. llama3.2, qwen2.5-coder). No API key needed.",
        make: () => ({
            name: "Ollama (local)",
            kind: "openai",
            baseUrl: "http://localhost:11434/v1",
            apiKey: "",
            model: "llama3.2",
            enabled: true,
        }),
    },
    {
        label: "LM Studio",
        hint: "LM Studio's local server — http://localhost:1234/v1. Start it from LM Studio's Developer tab; the model id is the loaded model's id. No API key needed.",
        make: () => ({
            name: "LM Studio (local)",
            kind: "openai",
            baseUrl: "http://localhost:1234/v1",
            apiKey: "",
            model: "",
            enabled: true,
        }),
    },
    {
        label: "vLLM",
        hint: "vLLM's OpenAI-compatible server — http://localhost:8000/v1 (adjust if you passed --port). The model id is the served model name. No API key needed.",
        make: () => ({
            name: "vLLM (local)",
            kind: "openai",
            baseUrl: "http://localhost:8000/v1",
            apiKey: "",
            model: "",
            enabled: true,
        }),
    },
    {
        label: "llama.cpp",
        hint: "llama-server's OpenAI-compatible endpoint — http://localhost:8080/v1 (adjust for your --port). The model id is the loaded gguf's name. No API key needed.",
        make: () => ({
            name: "llama.cpp (local)",
            kind: "openai",
            baseUrl: "http://localhost:8080/v1",
            apiKey: "",
            model: "",
            enabled: true,
        }),
    },
    {
        label: "Z.AI API",
        hint: "Z.AI's hosted OpenAI-compatible API — https://api.z.ai/api/paas/v4 with your Z.AI API key. Model e.g. glm-4.6. Useful where the bundled SDK isn't configured.",
        make: () => ({
            name: "Z.AI (GLM)",
            kind: "openai",
            baseUrl: "https://api.z.ai/api/paas/v4",
            apiKey: "",
            model: "glm-4.6",
            enabled: true,
        }),
    },
    {
        label: "OpenRouter",
        hint: "OpenRouter aggregates many hosted models — https://openrouter.ai/api/v1 with your OpenRouter API key. Model e.g. openai/gpt-4o-mini or anthropic/claude-3.5-sonnet.",
        make: () => ({
            name: "OpenRouter",
            kind: "openai",
            baseUrl: "https://openrouter.ai/api/v1",
            apiKey: "",
            model: "",
            enabled: true,
        }),
    },
    {
        label: "Custom",
        hint: "Any other OpenAI-compatible /chat/completions endpoint (OpenAI, Groq, Together, Mistral, a remote vLLM box…).",
        make: () => ({
            name: "Custom endpoint",
            kind: "openai",
            baseUrl: "http://",
            apiKey: "",
            model: "",
            enabled: true,
        }),
    },
];

interface SettingsDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** Which tab to select when the dialog opens (e.g. "ai" — used by
     *  the AI menu's "AI settings…" item so it opens directly on the AI
     *  tab instead of the last-visited one). Undefined = keep the last
     *  tab, which is the behavior of every other entry point (⌘,, the
     *  command palette, Tools → Open full settings…). */
    initialTab?: string;
    /** Slug of the currently-selected folder. Used to enable
     *  the "Create venv for this folder" button (disabled when no
     *  folder is selected) and to scope the POST /api/create-venv call. */
    currentFolderSlug?: string;
    /** Per-project overrides currently active (loaded from
     *  `<project-root>/.praxam/settings.json`). Keys present in this
     *  object are shown with a "project" badge in the relevant tab, and
     *  the draft is initialized as `{ ...globalSettings, ...projectOverrides }`. */
    projectOverrides?: Partial<Settings>;
    /** Persist the given settings object as the active project's
     *  `.praxam/settings.json`. The page owns the fetch so it can update
     *  its own `projectOverrides` state on success. */
    onSaveProjectSettings?: (settings: Partial<Settings>) => void | Promise<void>;
    /** Remove a single key from the project overrides file. */
    onResetProjectKey?: (key: keyof Settings) => void | Promise<void>;
    /** Delete the project settings file entirely. */
    onClearProjectSettings?: () => void | Promise<void>;
    /** the LIVE settings source for the active project —
     *  drives the persistent badge in the dialog header (answers "where
     *  are the current project settings stored?" every time it opens):
     *  "project" = .praxam/settings.json is live, "seeded" = it was just
     *  created from the browser settings, "local" = browser-local only. */
    settingsSource?: "project" | "seeded" | "local";
    /** Absolute path of the active project's `.praxam` folder — shown
     * under the source badge so "the project folder" is a concrete,
     * findable location. */
    settingsSourceDir?: string | null;
    /** the detected language runtimes (node / tsx / MATLAB /
     *  Octave / Rscript / bash / java / gcc / g++ / ruby / php / go /
     *  lua / perl / rustc / julia / kotlin / swift / zig / dart / groovy /
     *  scala / elixir) — shown in the Python tab's "Other language
     *  runtimes" panel with install hints for the missing ones. */
    runtimeStatuses?: Array<{
        id: string;
        label: string;
        languages: string[];
        ok: boolean;
        version: string;
        command: string;
        installHint: string;
    }>;
    /** Re-run the runtime detection (/api/runtime-check).
     * a FRESH re-detection (drops the server-side cache). */
    onRefreshRuntimes?: () => void;
    /** true while the fresh re-detection is in flight — the
     *  "Check again" button shows a spinner and disables. */
    runtimeRefreshBusy?: boolean;
    /** mirror the saved draft into the project's
     *  `.praxam/settings.json` — the "a copy of the settings should be
     *  stored in it" ask. The page owns the fetch (secrets stripped,
     *  projectOverrides state updated). Resolves true on success. */
    mirrorProjectSettings?: (settings: Partial<Settings>) => Promise<boolean>;
}

const OUTPUT_THEMES = [
    {id: "midnight", label: "Midnight"},
    {id: "daylight", label: "Daylight"},
    {id: "dracula", label: "Dracula"},
    {id: "solarized-dark", label: "Solarized Dark"},
    {id: "solarized-light", label: "Solarized Light"},
    {id: "monokai", label: "Monokai"},
    {id: "matrix", label: "Matrix"},
    {id: "github-dark", label: "GitHub Dark"},
];

/* ------------------------------------------------------------------ */
/*  Settings search index                                              */

/* ------------------------------------------------------------------ */
/**
 * A flat index of every searchable setting, used by the search box at
 * the top of the dialog. Each entry maps a Settings key to its
 * display label + optional hint + the tab slug it lives in.
 *
 * The label MUST exactly match the `label` prop passed to the
 * corresponding <SettingRow> — that's how search-result clicks
 * highlight the right row after jumping to the tab (see
 * SettingsHighlightContext below).
 */
interface SettingIndexEntry {
    /** Settings key this row controls. A string, not keyof Settings:
     *  the collaboration + focus tabs keep their rows in their OWN
     *  stores (collab-store / focus-settings), and their keys live
     *  here too so search covers every tab. */
    key: string;
    label: string;
    hint?: string;
    tab: string;
    /** Unique DOM-row id suffix. Needed only when several entries
     * share one key (the three defaultCaptureMode rows) — without it
     * every row gets the same `setting-row-<key>` id (invalid HTML:
     * duplicate ids, search-jump always lands on the first). */
    rowId?: string;
    /** Optional live value reader for rows whose displayed value is
     *  better derived than read raw (the collab / focus stores own their
     *  rows — those keys are not part of the Settings object; the Ruler
     * master-switch alias renders On/Off from the ruler keys). Receives
     * the dialog's DRAFT so in-dialog edits are reflected immediately.
     * Shown in the search-results list; absent → the draft lookup, else "—". */
    valueFrom?: (draft: Settings) => unknown;
}

const SETTINGS_INDEX: SettingIndexEntry[] = [
    // ─── Cache tab ───────────────────────────────────────────────────
    {key: "autoLoadCachedOutput", label: "Auto-load cached output on script selection", tab: "cache"},
    // ─── Desktop updater + interactive-window rows (added v0.4.0) ───
    {key: "updateChannel", label: "Update channel", tab: "desktop"},
    {key: "updateChannelGroup", label: "Update channel and GPU fallback", tab: "desktop"},
    {key: "gpuFallback", label: "GPU fallback", tab: "desktop"},
    {key: "crashReports", label: "Crash reports (local minidumps)", tab: "desktop"},
    {key: "runSelectionTarget", label: "Run selection target", tab: "editor"},
    {
        key: "cacheTtlSeconds",
        label: "Cache TTL (seconds)",
        hint: "0 = never expire. 604800 = 7 days (default).",
        tab: "cache"
    },
    {key: "historyMaxEntries", label: "History max entries", tab: "cache"},
    // ─── History tab (— undo + clipboard configuration) ─────
    {
        key: "editorUndoHistory",
        label: "Praxam-managed undo",
        hint: "The sequenced EditorUndoHistory engine owns Ctrl+Z (on) vs the browser's default textarea undo (off).",
        tab: "history"
    },
    {
        key: "undoGroupingMs",
        label: "Grouping timeout (ms)",
        hint: "Consecutive keystrokes within this window merge into ONE undo group — type xxx then yyy inside the window and a single Ctrl+Z reverts both.",
        tab: "history"
    },
    {
        key: "undoHistoryMax",
        label: "Max history size (states)",
        hint: "How many undo states are kept per open buffer — the oldest groups are evicted beyond the limit.",
        tab: "history"
    },
    {
        key: "mcUndoGranularity",
        label: "Multi-cursor undo granularity",
        hint: "All cursors at once (grouped) vs one cursor's edit per Ctrl+Z (per-cursor).",
        tab: "history"
    },
    {
        key: "clipboardHistoryEnabled",
        label: "Clipboard history",
        hint: "Record every text you copy and paste any past entry from the floating Clipboard History panel (Ctrl+Shift+V).",
        tab: "history"
    },
    {
        key: "clipboardHistoryMax",
        label: "Clipboard history size (entries)",
        hint: "How many copied entries are kept — the oldest fall off beyond the limit.",
        tab: "history"
    },
    {
        key: "clipboardHistoryMinChars",
        label: "Minimum entry size (characters)",
        hint: "Copies shorter than this are not recorded — keeps single-character copies out of the history.",
        tab: "history"
    },
    {
        key: "clipboardHistoryDedupe",
        label: "Duplicate copies",
        hint: "Move to top (Win+V style) vs keep position when re-copying a stored text.",
        tab: "history"
    },
    {
        key: "clipboardHistoryPreview",
        label: "Row preview length (characters)",
        hint: "The one-line preview each Clipboard History row shows before the ellipsis.",
        tab: "history"
    },
    {
        key: "clipboardRecordAppCopies",
        label: "Record tool-button copies",
        hint: "Record programmatic copies (copy path, copy output…) too, or only your own Ctrl+C selections.",
        tab: "history"
    },
    {
        key: "actionNotifications",
        label: "Show action notifications",
        hint: "Toast notifications for refresh, save, import, export, etc.",
        tab: "cache"
    },
    {
        key: "toastDuration",
        label: "Toast duration (ms)",
        hint: "0 = manual dismiss. Default 4000 (4 seconds).",
        tab: "cache"
    },
    // ─── Export tab ("export EVERYTHING") ──────────────────
    {
        key: "exportSections",
        label: "Export sections (choose what every export bundles)",
        hint: "Every report export — HTML, PDF, Markdown, TXT, JSON, LaTeX, RST and the session report — bundles every ticked section.",
        tab: "export"
    },
    // ─── Python tab ──────────────────────────────────────────────────
    {
        key: "pythonInterpreter",
        label: "Python interpreter",
        hint: "Select a discovered environment, browse for a custom one, or leave on auto-detect.",
        tab: "python"
    },
    {
        key: "vimMode",
        label: "Vim mode",
        hint: "Modal editing in the Python editor — normal/insert/visual, counts, operators, registers, marks, macros. The mode shows in the status bar.",
        tab: "editor"
    },
    {
        key: "typeCheckEnabled",
        label: "Type checking power mode",
        hint: "Live mypy layer: type inlay hints in the editor, strictness profiles, quick-fixes, optional dmypy daemon.",
        tab: "python"
    },
    {
        key: "typeCheckProfile",
        label: "Strictness profile",
        hint: "loose / standard / strict — the mypy flag set used by the power mode.",
        tab: "python"
    },
    {
        key: "typeCheckDaemon",
        label: "Mypy daemon (dmypy)",
        hint: "Re-checks take milliseconds instead of a cold run.",
        tab: "python"
    },
    {
        key: "profilerMode",
        label: "Profiler mode",
        hint: "What Run ▸ Line & Memory Profile records: line timing, tracemalloc memory, or both.",
        tab: "python"
    },
    {
        key: "docstringStyle",
        label: "Docstring style",
        hint: "Google / NumPy / Sphinx — the style the Docstring Studio generates.",
        tab: "python"
    },
    {
        key: "coverageBranch",
        label: "Branch coverage",
        hint: "Attempt branch-level coverage in Run with Coverage runs.",
        tab: "python"
    },
    {
        key: "coverageFailUnder",
        label: "Coverage fail-under threshold",
        hint: "Mark the coverage dashboard red below this percent (0 = off).",
        tab: "python"
    },
    {
        key: "hypothesisEnabled",
        label: "Property-based tests (Hypothesis)",
        hint: "The Hypothesis workbench in the Tests panel (scaffold, shrink sequences, promote regression tests).",
        tab: "python"
    },
    {
        key: "extensionsEnabled",
        label: "Extensions system",
        hint: "Master toggle for the sandboxed mini-plugin runtime (commands, status-bar items, snippets).",
        tab: "advanced"
    },
    {
        key: "desktopServerPort",
        label: "Desktop server port",
        hint: "The desktop app's serving port (default 3333, auto-incremented when busy). Saved to the user-writable config and applied at the next restart — the same pick the Windows installer's Advanced setup asks for, editable without elevation. Desktop app only.",
        tab: "advanced",
        valueFrom: () => undefined
    },
    {
        key: "tutorViewSuggestions",
        label: "Tutor view suggestions",
        hint: "Auto-suggest Run with Tutor View for files in Getting Started folders.",
        tab: "python"
    },
    {key: "runTimeoutSeconds", label: "Run timeout (seconds)", tab: "python"},
    {
        key: "preRunEnabled",
        label: "Pre-run hook",
        hint: "A shell command executed automatically BEFORE the main file runs. When the hook fails (non-zero exit), the run is aborted with the hook's output shown in the console.",
        tab: "python"
    },
    {
        key: "preRunCommand",
        label: "Pre-run hook command",
        hint: "The shell command the pre-run hook executes in the file's project root before the interpreter starts (lint, seed fixtures, warm caches…). A non-zero exit aborts the run.",
        tab: "python"
    },
    {
        key: "preRunFailureMode",
        label: "Failing pre-run hook",
        hint: "What a FAILING pre-run hook does: Abort blocks the run with the hook's output labeled in the console (the default); Warn but continue streams the same labeled block and runs the main file anyway — useful when the hook is advisory (formatting, metrics) rather than gating.",
        tab: "python"
    },
    {key: "maxOutputBytes", label: "Max output bytes per run", tab: "python"},
    {key: "confirmRunAll", label: "Confirm before Run All", tab: "python"},
    {
        key: "runDurationWarningThreshold",
        label: "Run-duration warning threshold (seconds)",
        hint: "Before each run, Praxam estimates how long the script will take (from history + static analysis). If the estimate exceeds this many seconds, a confirmation dialog is shown. 0 = never warn.",
        tab: "python"
    },
    {
        key: "autoRunOnFileChange",
        label: "Auto-run on file change",
        hint: "When enabled, the current script re-runs automatically when it changes on disk (requires a watcher connection).",
        tab: "python"
    },
    // ─── Capture tab ─────────────────────────────────────────────────
    {key: "captureDataframes", label: "Capture DataFrames (pandas HTML repr)", tab: "capture"},
    {key: "inspectVariables", label: "Inspect variables at exit", tab: "capture"},
    {key: "traceCoverage", label: "Trace code coverage (slower)", tab: "capture"},
    {
        key: "snapshotProvenance",
        label: "Snapshot provenance note",
        hint: "Published snapshots carry a small praxam-snapshot-info.txt inside the payload naming the source project, the publish date and the app version. Off keeps snapshots anonymous.",
        tab: "capture"
    },
    // ─── Nav tab ─────────────────────────────────────────────
    {
        key: "topRightQuickActions",
        label: "Top-right quick actions (the menu bar's right edge)",
        hint: "Choose which quick-action buttons the top-right cluster shows: Run, Jump, Screenshots, Developer Toolbox, Layout presets, Terminal, Search, AI chat, Run history, Refresh, Settings, Theme, active-project chip — plus eleven opt-in extras (project symbols, snippets, snippet manager, local history, commit history, git diff, chart preview, SQLite workbench, fullscreen, shortcut trainer, shortcuts reference) that stay hidden until switched on. When everything is on, the cluster scrolls horizontally inside its width-capped strip (half the bar) and pans with the wheel / middle-click drag / Shift+wheel.",
        tab: "nav"
    },
    // One entry per quick-action SWITCH below the group entry — those
    // rows are DYNAMIC (an inline row array feeding label={qa.label}),
    // and without an entry each is invisible to search (the drift guard
    // now asserts them). Shared key + DISTINCT rowId: the rowId-based
    // search dedupe keeps the rows apart, every jump lands on the exact
    // switch, and valueFrom renders its On/Off in the results list.
    {key: "topRightQuickActions", rowId: "qa-run", label: "Run", hint: "The Run button (plus the pinned entry-point badge).", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.run !== false ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-jump", label: "Jump to anything", hint: "Ctrl+Shift+J — pinned tabs, favorites, recents, last runs.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.jump !== false ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-screenshot", label: "Screenshots", hint: "The camera dropdown — Screenshot: window / code / region.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.screenshot !== false ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-toolbox", label: "Developer Toolbox", hint: "The toolbox icon next to the camera — one click, Tools ▸ Developer Toolbox.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.toolbox !== false ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-layout", label: "Layout presets", hint: "The preset picker dropdown.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.layout !== false ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-terminal", label: "Terminal toggle", hint: "Shows / hides the bottom terminal panel (Ctrl+`).", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.terminal !== false ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-search", label: "Search", hint: "The script search dialog (Ctrl+K).", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.search !== false ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-ai", label: "AI chat", hint: "Opens / closes the AI chat sidebar.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.ai !== false ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-history", label: "Run history", hint: "The history list (⌘⇧H) with its count badge.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.history !== false ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-refresh", label: "Refresh", hint: "Refreshes the project tree (⌘⇧R).", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.refresh !== false ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-settings", label: "Settings", hint: "Opens this dialog (⌘,).", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.settings !== false ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-theme", label: "Theme picker", hint: "The interface-theme dropdown (Light, Dark, One Dark, Nord, Dracula…).", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.theme !== false ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-project", label: "Active-project chip", hint: "The little chip naming the active project.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.project !== false ? "On" : "Off")},
    // the opt-in extras — visible only while their switch holds true.
    {key: "topRightQuickActions", rowId: "qa-palette", label: "Command palette", hint: "⌘⇧P — off by default; flip on to show the button on the bar.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.palette === true ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-distractionFree", label: "Distraction-free", hint: "⇧F11 — off by default; flip on to show the button on the bar.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.distractionFree === true ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-runQueue", label: "Run queue", hint: "The queued-runs dialog — off by default; flip on to show the button on the bar.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.runQueue === true ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-scheduler", label: "Scheduled runs", hint: "The cron scheduler dialog — off by default; flip on to show the button on the bar.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.scheduler === true ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-goToFile", label: "Go to file", hint: "⌘T file jumper — off by default; flip on to show the button on the bar.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.goToFile === true ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-bookmarks", label: "Bookmarks", hint: "Favorites + line bookmarks — off by default; flip on to show the button on the bar.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.bookmarks === true ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-dependencyManager", label: "Dependency Manager", hint: "pip package browser — off by default; flip on to show the button on the bar.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.dependencyManager === true ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-jumpList", label: "Jump list", hint: "Symbols + outline places in the open file — off by default; flip on to show the button on the bar.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.jumpList === true ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-projectSymbols", label: "Go to symbol in project", hint: "Project-wide symbol search — off by default; flip on to show the button on the bar.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.projectSymbols === true ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-snippets", label: "Snippets palette", hint: "Ctrl+/ snippet inserter — off by default; flip on to show the button on the bar.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.snippets === true ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-snippetManager", label: "Snippet Manager", hint: "The snippet library CRUD + import / export packs — off by default; flip on to show the button on the bar.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.snippetManager === true ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-localHistory", label: "Local file history", hint: "Per-file save snapshots + rollback — off by default; flip on to show the button on the bar.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.localHistory === true ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-gitLog", label: "Commit history", hint: "The Git log dialog — off by default; flip on to show the button on the bar.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.gitLog === true ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-gitDiff", label: "Git changes", hint: "The Git Diff tab with a modified-count badge — off by default; flip on to show the button on the bar.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.gitDiff === true ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-chartPreview", label: "Chart preview", hint: "Instant chart from the current CSV's X/Y columns — off by default; flip on to show the button on the bar.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.chartPreview === true ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-sqlWorkbench", label: "SQLite workbench", hint: "Pick a .db file, browse the schema, run read-only queries — off by default; flip on to show the button on the bar.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.sqlWorkbench === true ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-fullscreen", label: "Fullscreen", hint: "F11 browser fullscreen — off by default; flip on to show the button on the bar.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.fullscreen === true ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-shortcutTrainer", label: "Shortcut trainer", hint: "Practice the keyboard shortcuts with instant feedback — off by default; flip on to show the button on the bar.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.shortcutTrainer === true ? "On" : "Off")},
    {key: "topRightQuickActions", rowId: "qa-shortcuts", label: "Keyboard shortcuts", hint: "The full shortcuts reference dialog — off by default; flip on to show the button on the bar.", tab: "nav", valueFrom: (d) => (d.topRightQuickActions?.shortcuts === true ? "On" : "Off")},
    {key: "fullTextSearchByDefault", label: "Full-text search by default in palette", tab: "nav"},
    {
        key: "menuTooltips",
        label: "Menu tooltips",
        hint: "The hover tooltips over the menu bar's menus and menu items (styled cards + their native title fallbacks). Off by default; turn on for the hover cards.",
        tab: "nav"
    },
    {
        key: "restoreLastProject",
        label: "Reopen the last project on launch",
        hint: "A refresh or an app relaunch lands back in the project that was active when it closed, instead of the 'No project open' state. On by default; off keeps the start-unloaded behavior.",
        tab: "nav"
    },
    {
        key: "exampleOpenMode",
        label: "Examples open mode (with a project open)",
        hint: "How a new example from the Examples menu opens while a project is loaded: saved straight into the project folder, or opened as an unsaved in-memory draft you Save As later. With no project open, examples always open as drafts.",
        // The row lives in the ADVANCED tab's "Panel & run behavior"
        // section — the entry used to say "editor", so the jump landed
        // on a tab without the row ("appearing in the search but not
        // showing exactly in the configs/settings").
        tab: "advanced"
    },
    // ─── Rows that render in the tabs but had NO index entry — every
    // rendered SettingRow must be searchable or the search box can
    // never find it. The venv create / interactive stdin / language /
    // AI chat / spell suggestion / dictionary / undo / clipboard rows
    // were the invisible ones (same rule as the ruler fix above).
    {
        key: "interactiveStdin",
        label: "Interactive stdin",
        hint: "Runs keep their stdin open, so an input() prompt can be answered from the Output panel while the script streams. Off = stdin closes at spawn.",
        tab: "python"
    },
    {
        key: "pythonInterpreter",
        label: "Create virtualenv for current folder",
        hint: "Creates .venv/<folder>/ using the selected interpreter (per-folder isolated dependencies), then switches to it. Select a folder in the sidebar first.",
        tab: "python"
    },
    {
        key: "language",
        label: "Interface language",
        hint: "Translates the menu bar chrome and flips the app shell to right-to-left for Arabic. Scaffold: dialogs and tooltips remain English.",
        tab: "a11y"
    },
    {
        key: "aiChatVerifyModel",
        label: "Verify the model before chatting",
        hint: "On every AI-chat open, ping the active provider; when the model is missing the composer is disabled with a setup helper.",
        tab: "ai"
    },
    {
        key: "aiChatEnterToSend",
        label: "Enter sends the message",
        hint: "ON — Enter sends, Shift+Enter newline. OFF — Enter newline, Ctrl/Cmd+Enter sends.",
        tab: "ai"
    },
    {
        key: "aiChatCodebaseRag",
        label: "Codebase context (RAG)",
        hint: "Every chat message first searches the project's vector index (Tools ▸ Workbenches ▸ Vector Store) and injects the top-5 most similar code chunks as context. Needs a built index — without one the chat sends without it and says so.",
        tab: "ai"
    },
    {
        key: "spellSuggestions",
        label: "Show fixing suggestions",
        hint: "The misspelled-word popover also lists near-matches from the dictionary — click one to copy it.",
        tab: "editor"
    },
    {
        key: "spellSuggestionCount",
        label: "Suggestions shown",
        hint: "How many fixing suggestions the misspelled-word popover lists (1–8).",
        tab: "editor"
    },
    {
        key: "spellLanguage",
        label: "Dictionary",
        hint: "Which dictionary the spell check uses. Auto-detects the file's language from its prose (English · Español · Français · Deutsch · Italian · Português · Русский).",
        tab: "editor"
    },
    {key: "showGitStatus", label: "Show git status badges (requires git repo)", tab: "nav"},
    {
        key: "aiReviewBeforeCommit",
        label: "Run an AI review before committing",
        hint: "Git ▸ Commit… first opens the AI review of the working diff — refactoring suggestions and anti-pattern flags — with the commit dialog underneath. Privacy-first: reviews only run when an AI provider is configured; point it at a LOCAL model (OpenAI-compatible base URL — Ollama, LM Studio) and nothing leaves the machine.",
        tab: "nav"
    },
    {
        key: "runtimeProvisioning",
        label: "Runtime provisioning (guided installs)",
        hint: "When a run hits a missing language runtime, surface the guided provisioning card with the exact per-platform install command (winget / brew / apt) — or stay fully silent. The IDE never installs anything by itself.",
        tab: "nav"
    },
    {key: "showFileSizeInDropdown", label: "Show file size in dropdown", tab: "nav"},
    {key: "showLastRunStatusInDropdown", label: "Show last-run status dot in dropdown", tab: "nav"},
    // ─── AI tab ──────────────────────────────────────────────────────
    {
        key: "aiCompletionEnabled",
        label: "AI code completion (suggestion popup)",
        hint: "Shows a debounced AI suggestion popup at the bottom of the editor as you type. Press Tab to accept, Escape to dismiss, Alt+\\ to force a fetch.",
        tab: "ai"
    },
    {
        key: "aiChatSystemPrompt",
        label: "AI Chat system prompt",
        hint: "Empty = use the built-in default. Customize to bias the assistant toward your coding style.",
        tab: "ai"
    },
    {
        key: "aiChatContextChars",
        label: "AI Chat context chars",
        hint: "Max chars of the current file sent as context with each chat message.",
        tab: "ai"
    },
    {
        key: "aiChatMaxMessages",
        label: "AI Chat max messages",
        hint: "Max messages from the history sent to the model — only the newest N are kept.",
        tab: "ai"
    },
    {
        key: "aiCompletionDebounceMs",
        label: "AI completion debounce (ms)",
        hint: "Time between the last keystroke and the completion fetch. 0 = no debounce.",
        tab: "ai"
    },
    {
        key: "aiChatProviders",
        label: "Chat model providers (Ollama, LM Studio, vLLM, llama.cpp, Z.AI API, custom)",
        hint: "Add any OpenAI-compatible endpoint — local inference servers or hosted APIs — and pick which one the chat, completion and test generation route through.",
        tab: "ai"
    },
    {
        key: "aiChatProviderId",
        label: "Active chat model provider",
        hint: "The provider used by the AI chat sidebar, code completion and test generation.",
        tab: "ai"
    },
    {
        key: "aiEndpoints",
        label: "AI endpoints",
        hint: "External AI endpoints (Gemini, Claude, ChatGPT, custom) — opens the AI's website in a new tab.",
        tab: "ai"
    },
    {
        key: "aiQuestionTemplate",
        label: "AI question template",
        hint: "Template used when sending a question to an external AI endpoint.",
        tab: "ai"
    },
    // ─── Editor tab ──────────────────────────────────────────────────
    {
        key: "showPerRunFlags",
        label: "Show the per-run Capture picker",
        hint: "The per-run Capture picker (Capture: Vars · Frames · Coverage) in the run-input strip below the editor tabs, with Stdin / Args / Env — direct switches and presets for what the NEXT run captures, next-run-only.",
        tab: "editor"
    },
    {key: "defaultSortMode", label: "Default sort mode", tab: "editor"},
    {key: "codeSyntaxTheme", label: "Code syntax theme", tab: "editor"},
    {key: "showLineNumbers", label: "Show line numbers", tab: "editor"},
    {key: "codeFontSize", label: "Code font size (px)", tab: "editor"},
    {key: "defaultOutputTheme", label: "Default output theme", tab: "editor"},
    {key: "codeCollapsedByDefault", label: "Collapse long files by default", tab: "editor"},
    {key: "codeWordWrap", label: "Word wrap", tab: "editor"},
    {key: "formatPostIfParentheses", label: "Formatting: parenthesize if/elif conditions", tab: "editor"},
    {key: "formatPostFinalNewline", label: "Formatting: final newline", tab: "editor"},
    // the formatter family moved to its own Formatting tab.
    {
        key: "formatIndentWidth",
        label: "Formatter indent width",
        hint: "Spaces per indent level for every offline formatter (the per-language overrides below can pin their own).",
        tab: "formatting"
    },
    {
        key: "formatMarkdownTables",
        label: "Align Markdown tables",
        hint: "Pipe-table cells padded so all the | line up.",
        tab: "formatting"
    },
    {
        key: "formatTomlAlignEquals",
        label: "Align TOML key column",
        hint: "Every = in a run of key = value lines lines up.",
        tab: "formatting"
    },
    {
        key: "formatFinalNewline",
        label: "Final newline when formatting",
        hint: "Formatted files end with exactly one trailing newline.",
        tab: "formatting"
    },
    {
        key: "formatWrapProse",
        label: "Wrap prose lines on format",
        hint: "Hard-wrap Markdown / plain-text paragraphs at the configured column on Auto-format — code fences, tables, headings and indented blocks untouched. Config keys: formatWrapProse + formatWrapColumn.",
        tab: "formatting"
    },
    {
        key: "formatLangIndent",
        // Each language block carries its own inline "Indent width"
        // select (no SettingRow) — the rowId lands the jump on the
        // FIRST block's control (Markdown), whose section intro says
        // exactly what the entry describes.
        rowId: "fmtLangIndentFirst",
        label: "Indent width (a language's block, Formatting tab)",
        hint: "Pin the formatter indent width per language — each language's own section in the Formatting tab has an Indent width select (Default follows the global).",
        tab: "formatting"
    },
    {
        key: "formatJsOperatorSpacing",
        label: "JS / TS operator spacing",
        hint: "The beautify pass spaces operators, commas and object colons.",
        tab: "formatting"
    },
    {
        key: "formatSqlUppercaseKeywords",
        // Alias of the "SQL keyword case on format" row (upper = the
        // legacy boolean) — the rowId lands the jump on that row.
        rowId: "formatSqlKeywordCase",
        label: "SQL keywords UPPERCASE on format",
        hint: "SELECT / FROM / WHERE … up-cased by Auto-format.",
        tab: "formatting"
    },
    // ─── the formatter tab gains save-time + per-language
    //     switches + the JSON / MATLAB options.
    {
        key: "formatAutoSaveAll",
        label: "Auto-format on save (all languages)",
        hint: "The offline formatter runs on every non-Python file save — python keeps its own black switch.",
        tab: "formatting"
    },
    {
        key: "formatLangAutoSave",
        // Same as formatLangIndent: the FIRST block's "Format on save"
        // select is the visible anchor for this generic entry.
        rowId: "fmtLangAutoSaveFirst",
        label: "Auto-format on save (a language's block, Formatting tab)",
        hint: "Force save-time formatting ON or OFF for one language — each language's own section in the Formatting tab has a Format on save select (Default follows the global switch).",
        tab: "formatting"
    },
    {
        key: "formatJsonSortKeys",
        label: "Sort JSON object keys on format",
        hint: "Auto-format JSON re-stringifies with sorted keys — deterministic diffs.",
        tab: "formatting"
    },
    {
        key: "formatMatlabOperatorSpacing",
        label: "MATLAB operator spacing",
        hint: "The MATLAB Auto-format spacing pass (commas, keywords). Auto-indent never touches spacing.",
        tab: "formatting"
    },
    {key: "runNotifyMode", label: "Browser notification when a run finishes", tab: "python"},
    {key: "runNotifyOnFailure", label: "Notify on failed / stopped runs too", tab: "python"},
    {
        key: "codeLigatures",
        label: "Font ligatures (≠ ≤ ≥ →)",
        hint: "Render comparison operators as single glyphs in the code font",
        tab: "editor"
    },
    {
        key: "editorIndentWidth",
        label: "Indentation",
        hint: "Style and width used by the editor's Tab key and every generated example / Insert block (Python).",
        tab: "editor"
    },
    {
        key: "showRecentFiles",
        label: "Show the Recent files section",
        hint: "Recently modified files at the top of the explorer, separated from the folders by a divider.",
        tab: "editor"
    },
    {
        key: "recentFilesCount",
        label: "Recent files count",
        hint: "How many entries the Recent section lists (1–20).",
        tab: "editor"
    },
    {
        key: "explorerShowTags",
        label: "Show #tags in the explorer",
        hint: "The #tag chips parsed from `# tags:` comments — folder badges + per-file chip.",
        tab: "editor"
    },
    {
        key: "bottomTabsPosition",
        label: "Bottom panel tabs position",
        hint: "Left (default) = the Output / Diagnostics / Notes tabs stack one above the other in a vertical rail; Top = the classic side-by-side row.",
        tab: "editor"
    },
    {
        key: "bottomTabsIconOnly",
        label: "Bottom panel tab labels",
        hint: "Icon + name (classic) or icons only — saves horizontal space in the Output / Diagnostics / Notes strip.",
        tab: "editor"
    },
    {
        key: "favHighlightSeconds",
        label: "New-favorite highlight (seconds)",
        hint: "How long a freshly added favorite keeps its ring + bold name before reverting to a plain star. 0 = no highlight.",
        tab: "editor"
    },
    {
        key: "warnNoPython",
        label: "Warn when Python is missing",
        hint: "Toast a warning at startup when no working Python interpreter is found.",
        tab: "editor"
    },
    {key: "autoFormatOnSave", label: "Auto-format on save (black)", tab: "editor"},
    {
        key: "organizeImportsOnSave",
        label: "Organize imports on save (ruff)",
        hint: "Runs ruff's import-block pass (sort, merge, dedupe, drop unused) on the edited source before the format pass — requires ruff; there is no fallback.",
        tab: "editor"
    },
    {
        key: "namingStyleVariables",
        label: "Variables",
        hint: "Naming style — how the Insert-block templates and Examples name local variables and parameters.",
        tab: "editor"
    },
    {
        key: "namingStyleFunctions",
        label: "Functions",
        hint: "Naming style — how generated function/method names are written.",
        tab: "editor"
    },
    {
        key: "namingStyleClasses",
        label: "Classes",
        hint: "Naming style — how generated class names are written.",
        tab: "editor"
    },
    {
        key: "namingStyleDictKeys",
        label: "Dict keys / JSON fields",
        hint: "Naming style — how generated dictionary keys and JSON field names are written.",
        tab: "editor"
    },
    {
        key: "namingStyleFiles",
        label: "File names",
        hint: "Naming style — how files created by the Examples menu are named.",
        tab: "editor"
    },
    {key: "enableScriptNotes", label: "Enable per-script notes", tab: "editor"},
    // pytest watch mode (Tests panel, item G24) — the
    //     panel header's eye toggle writes the same setting.
    {
        key: "testWatchOnSave",
        label: "Watch tests on save",
        hint: "The Tests panel re-runs the test files affected by every saved Python file (debounced 800 ms) — the eye toggle in the Tests panel header writes the same setting. Per-test pass/fail feeds the editor gutter marks and the footer test badge.",
        tab: "editor"
    },
    {key: "showSymbolOutline", label: "Show symbol outline (functions/classes)", tab: "editor"},
    {key: "inlineDiagnostics", label: "Inline diagnostics (squiggly underlines from ruff/mypy)", tab: "editor"},
    // ─── Language servers — the per-server LSP switches. ──
    {
        key: "lspPythonServerEnabled",
        label: "Python language server (pyright)",
        hint: "The pyright sidecar serves typed hovers, go-to-definition, references, rename and live type diagnostics for .py files.",
        tab: "editor"
    },
    {
        key: "pyrightDeferUntilSave",
        label: "Defer type-check diagnostics until save (pyright)",
        hint: "Diagnostics update when you save instead of while typing — for slower machines. Only the ACTIVE file is held back; other files keep updating live.",
        tab: "editor"
    },
    {
        key: "lspGoServerEnabled",
        label: "Go language server (gopls)",
        hint: "Needs gopls on PATH — the Diagnostics panel's Language servers rows show the install hint when it is missing.",
        tab: "editor"
    },
    {
        key: "lspTypescriptServerEnabled",
        label: "TypeScript language server (tsserver)",
        hint: "Needs typescript-language-server on PATH (npm install -g typescript typescript-language-server). Serves .ts/.tsx and — see the pairing row below — plain JavaScript too.",
        tab: "editor"
    },
    {
        key: "lspRustServerEnabled",
        label: "Rust language server (rust-analyzer)",
        hint: "Needs rust-analyzer on PATH (rustup component add rust-analyzer).",
        tab: "editor"
    },
    {
        key: "lspJavascriptTypescriptServer",
        label: "Use the TypeScript server for .js / .jsx files",
        hint: "tsserver understands plain JavaScript too, so .js/.jsx/.mjs/.cjs ride it by default. Off = JavaScript files get no language server (TypeScript files keep theirs).",
        tab: "editor"
    },
    {key: "showGitDiffGutter", label: "Show git diff gutter markers", tab: "editor"},
    {key: "showBlameGutter", label: "Show the git blame gutter", tab: "editor"},
    {key: "showPerfHud", label: "Show the performance HUD", tab: "advanced"},
    {
        key: "updateCheckMode",
        label: "Check for updates",
        hint: "How often Praxam asks the GitHub releases API whether a newer version is out. A reminder toast appears when an update is found.",
        tab: "advanced"
    },
    {
        key: "updateRepo",
        label: "Update repository",
        hint: "The GitHub repository (owner/name) the update check reads releases from.",
        tab: "advanced"
    },
    {
        key: "autoSaveDelayMs",
        label: "Auto-save delay (ms)",
        hint: "0 = disabled. When >0, edits are auto-saved after this many ms of inactivity.",
        tab: "editor"
    },
    {
        key: "formatSwitchDelayMs",
        label: "Switch-to-editor delay before applying format",
        hint: "View-mode Auto-format / Auto-indent switches to the editor, waits this long (ms), then applies the formatted text. 0 = same frame.",
        tab: "formatting"
    },
    // ─── Formatting tab rows (previously invisible to search — every
    // per-language format option rendered in the formatting tab). ────
    {key: "formatMarkdownHeadingSpace", label: "Blank line before Markdown headings", tab: "formatting"},
    {key: "formatTrimLeadingBlankLines", label: "Blank lines at file start on format", tab: "formatting"},
    {key: "formatCssOneDeclPerLine", label: "CSS: one declaration per line", tab: "formatting"},
    {key: "formatCollapseBlankRuns", label: "Collapse blank-line runs on format", tab: "formatting"},
    {key: "formatDataExpandMinified", label: "Expand minified data files", tab: "formatting"},
    {key: "formatHtmlAttrQuotes", label: "HTML: attribute quotes on format", tab: "formatting"},
    {key: "formatHtmlLowercaseTags", label: "HTML: lowercase tag names on format", tab: "formatting"},
    {key: "formatHtmlWrapAttrs", label: "HTML: wrap long attribute lists", tab: "formatting"},
    {key: "formatHygieneSkipFences", label: "Hygiene skips fenced code blocks", tab: "formatting"},
    {key: "formatIndentStyle", label: "Indent style on format (all languages)", tab: "formatting"},
    {key: "formatJsBracketSpacing", label: "JS / TS bracket spacing", tab: "formatting"},
    {key: "formatJsQuoteStyle", label: "JS / TS quote style on format", tab: "formatting"},
    {key: "formatNormalizeLineEndings", label: "Line endings on format", tab: "formatting"},
    {key: "formatMarkdownBulletChar", label: "Markdown bullet marker on format", tab: "formatting"},
    {key: "mdPreviewWidth", label: "Markdown preview reading width", tab: "formatting"},
    {key: "formatPyQuoteStyle", label: "Python quote style on format", tab: "formatting"},
    {key: "formatPyNormalizeBooleans", label: "Python: True / False / None casing", tab: "formatting"},
    {key: "formatPySpaceAfterComma", label: "Python: space after commas", tab: "formatting"},
    {key: "formatSqlKeywordCase", label: "SQL keyword case on format", tab: "formatting"},
    {key: "formatTabWidth", label: "Tab width for the indent conversion", tab: "formatting"},
    {key: "formatTrimTrailingWs", label: "Trim trailing whitespace on format", tab: "formatting"},
    {key: "outputSearchEnabled", label: "Show search/filter in output panel", tab: "editor"},
    {key: "collapsibleOutput", label: "Auto-fold runs of identical output lines", tab: "editor"},
    // ─── Editor/Python/Nav rows that were MISSING from the index (user
    // report: "i am trying to find ruler in configs but could not").
    //     Searchability rule: every rendered SettingRow needs an entry
    //     here, or the search box can never find it — the ruler was the
    //     reported case; typography, sticky scroll, guides, spell check,
    //     snippet expansion, save hygiene, run-chime and the session
    //     rows were equally invisible. ────────────────────────────
    {
        key: "rulerColumn",
        label: "Column ruler",
        hint: "Vertical guide line at this column — 0 = off, 80 = the classic line. Config keys rulerColumn + rulerLineWidth live ONLY here (Settings → Editor).",
        tab: "editor"
    },
    {
        key: "rulerLastColumn",
        // valueFrom reads the LIVE on/off state — the parked-column key
        // itself would show a stale-looking number after "Column ruler"
        // was set to 0 ("when i change a value in the settings let us say
        // ruler from 75 to 0, and then search for the ruler, it shows the
        // old or default values"). The reader takes the DRAFT so the
        // value follows unsaved in-dialog edits the same way the
        // rulerColumn row does.
        label: "Ruler",
        hint: "Master switch for the column ruler — Off parks the column in rulerLastColumn, On restores it. Renders for every code file in view AND edit mode.",
        tab: "editor",
        valueFrom: (d) => (d.rulerColumn > 0 ? `On — column ${d.rulerColumn}` : "Off")
    },
    {
        key: "rulerLineWidth",
        label: "Ruler line width",
        hint: "Thickness of the column-ruler guide in pixels (1 = hairline … 6 = bold). Only visible when the ruler column is not 0.",
        tab: "editor"
    },
    {
        key: "multiCursorModifier",
        label: "Multi-cursor modifier",
        hint: "The mouse modifier that places extra carets in the editor (Alt + Click by default; Ctrl swaps it — then go-to-definition rides Alt).",
        tab: "editor"
    },
    {
        key: "runtimeInlayHints",
        label: "Run-value inlay hints",
        hint: "The gray `: type = value` ghosts beside assignments after a run — master switch (mypy TYPE inlays have their own gate in Settings → Python).",
        tab: "editor"
    },
    {
        key: "autoSaveOnRun",
        label: "Auto-save on run",
        hint: "Save a dirty buffer first when a run starts instead of prompting Save & Run / Run saved version. Default OFF.",
        tab: "python"
    },
    {
        key: "formatCommentSpacing",
        label: "Spaces before inline comments",
        hint: "Python Format Document normalizes the gap between a statement and its trailing # comment to this many spaces (default 2).",
        tab: "editor"
    },
    {
        key: "formatBlankLinesAfterImports",
        label: "Blank lines after imports",
        hint: "Python Format Document separates the last top-level import from the following code with exactly this many blank lines (PEP 8 asks for 2).",
        tab: "editor"
    },
    {
        key: "codeLineHeight",
        label: "Line height",
        hint: "Vertical spacing between code lines (1.2 compact → 2.0 airy).",
        tab: "editor"
    },
    {key: "codeLetterSpacing", label: "Letter spacing (px)", tab: "editor"},
    {key: "indentGuides", label: "Indent guides", tab: "editor"},
    {key: "codeLens", label: "Code Lens", hint: "Run/Usages/Rename chips at each def.", tab: "editor"},
    {key: "stickyScroll", label: "Sticky scroll (headers pin while scrolling)", tab: "editor"},
    {key: "rainbowBrackets", label: "Rainbow brackets + pair guides", tab: "editor"},
    {key: "spellCheck", label: "Spell check markdown & text files", tab: "editor"},
    {
        key: "spellLanguage",
        label: "Spell check dictionary",
        hint: "The dictionary /api/spell checks against: Auto-detect picks the file's language from its prose (English · Español · Français · Deutsch · Italiano · Português · Русский); an explicit pick pins one dictionary for every file.",
        tab: "editor"
    },
    {key: "tabSnippetExpansion", label: "Tab expands snippets", tab: "editor"},
    {key: "trimTrailingOnSave", label: "Trim trailing whitespace on save", tab: "editor"},
    {key: "finalNewlineOnSave", label: "Final newline on save", tab: "editor"},
    {key: "runNotifySound", label: "Play a chime when a run finishes", tab: "python"},
    {
        key: "runNotifyVolume",
        // The volume slider lives INSIDE the "Play a chime…" row — the
        // rowId lands the jump on that row (no row of its own exists).
        rowId: "runNotifySound",
        label: "Chime volume",
        tab: "python"
    },
    {key: "sessionRestore", label: "Restore the last session on reload", tab: "nav"},
    {key: "showWordCountInFooter", label: "Word count in the footer", tab: "nav"},
    // ─── History tab rows (previously invisible to search) ─────────
    {
        key: "undoHistoryMax",
        label: "Undo History timeline",
        hint: "Edit ▸ Undo History… opens the visual timeline of every recorded state — jump straight to any of them. The row caps how many states the registry keeps.",
        tab: "history"
    },
    {
        key: "clipboardHistoryMax",
        label: "Clear clipboard history",
        hint: "The Clear button removes every stored entry now (the file itself and the system clipboard are untouched); the cap bounds how many entries are kept.",
        tab: "history"
    },
    // ─── Accessibility tab (see the new tab below) ─────────────────
    {
        key: "highContrastMode",
        label: "High contrast mode",
        hint: "Stronger borders and text contrast across the whole UI.",
        tab: "a11y"
    },
    {
        key: "largeTextMode",
        label: "Large text mode",
        hint: "Bumps base UI font size for comfortable reading.",
        tab: "a11y"
    },
    {
        key: "dyslexiaFriendlyMode",
        label: "Dyslexia-friendly mode",
        hint: "Relaxed letter/word spacing tuned for dyslexic readers.",
        tab: "a11y"
    },
    {
        key: "colorBlindMode",
        label: "Color-blind safe palette",
        hint: "Three modes: Off keeps the stock palette; Red-green safe swaps the red/green status colors for blue/orange (deuteranopia/protanopia-friendly); Blue-yellow safe swaps them for dark green/magenta (tritanopia-friendly).",
        tab: "a11y"
    },
    {key: "reduceMotion", label: "Reduce motion", hint: "Disables animations and transitions.", tab: "a11y"},
    {
        key: "screenReaderMode",
        label: "Screen reader mode",
        hint: "Extra ARIA labeling and simplified landmarks for assistive tech.",
        tab: "a11y"
    },
    {
        key: "enhancedFocusIndicators",
        label: "Enhanced focus indicators",
        hint: "Thicker, high-visibility focus rings on every control.",
        tab: "a11y"
    },
    {
        key: "stickyCursorIndicator",
        label: "Sticky cursor indicator",
        hint: "Keeps a subtle marker on the last caret line while scrolling.",
        tab: "a11y"
    },
    {
        key: "alwaysShowShortcutHints",
        label: "Always show shortcut hints",
        hint: "Displays keyboard hints on buttons/tooltips permanently.",
        tab: "a11y"
    },
    {
        key: "wrapTabNavigation",
        label: "Wrap Tab navigation",
        hint: "Tab / Shift+Tab move focus cyclically instead of getting stuck at the edges.",
        tab: "a11y"
    },
    // ─── output panel options ───────────────────────
    {
        key: "outputWordWrap",
        label: "Output word wrap",
        hint: "Soft-wrap long output lines (the classic soft-wraps behavior). Off = horizontal scrollbar. Also toggleable from the output panel's right-click menu.",
        tab: "editor"
    },
    {
        key: "outputBufferLimit",
        label: "Output render limit (lines)",
        hint: "Max lines of stdout/stderr the output panel renders per run (older lines drop from the DISPLAY with a notice; copy/export still use the full output). 0 = no limit.",
        tab: "editor"
    },
    {key: "dragDropUpload", label: "Enable drag-drop file upload (.py / .ipynb)", tab: "editor"},
    // ─── Data file table presentation (CSV / Excel / parquet viewers) ──
    {
        key: "dataTableZebra",
        label: "Zebra rows",
        hint: "Data tables — alternating row shading in the CSV / Excel / parquet table viewers so long rows are easier to track across columns.",
        tab: "editor"
    },
    // the new settings' search-index entries.
    {
        key: "dataTableStatsBand",
        label: "Column statistics band",
        hint: "Data tables — per-column type / min / max / mean / unique / missing badges above the data tables; the missing badge filters rows.",
        tab: "editor"
    },
    {
        key: "typewriterScroll",
        label: "Typewriter scrolling",
        hint: "Editor — keep the caret vertically centered in the code viewer while typing.",
        tab: "editor"
    },
    {
        key: "markdownStudioDefault",
        label: "Markdown studio for editing",
        hint: "Open .md files in the split editor + live-preview studio by default.",
        tab: "editor"
    },
    // ─── Media tab  ───────────────────────────────────────
    {
        key: "slideshowIntervalSeconds",
        label: "Seconds per image",
        hint: "Slideshow — how long each image stays on screen during a media-gallery slideshow (1–60 s).",
        tab: "media"
    },
    {
        key: "slideshowTransition",
        label: "Transition",
        hint: "Slideshow — none / fade / slide, the animation between two slideshow images (respects Reduce motion).",
        tab: "media"
    },
    {
        key: "slideshowLoop",
        label: "Loop",
        hint: "Slideshow — restart from the first image after the last one; off = the slideshow stops at the end.",
        tab: "media"
    },
    {
        key: "slideshowAutoStart",
        label: "Auto-start",
        hint: "Slideshow — begin playing automatically when the media gallery opens.",
        tab: "media"
    },
    // ─── Media tab (— playback defaults) ──────────────────
    {
        key: "mediaDefaultPlaybackRate",
        label: "Playback rate",
        hint: "Media — playback speed applied when a video / audio file opens (0.25–4×).",
        tab: "media"
    },
    {
        key: "mediaAutoplay",
        label: "Autoplay",
        hint: "Media — start playing automatically when a video / audio file opens (browsers may still block unmuted autoplay).",
        tab: "media"
    },
    {
        key: "mediaDefaultVolume",
        label: "Default volume",
        hint: "Media — initial volume for the media player (0–100%).",
        tab: "media"
    },
    {
        key: "mediaLoopByDefault",
        label: "Loop by default",
        hint: "Media — turn on Repeat (loop the current media) when a video / audio file opens.",
        tab: "media"
    },
    // ─── Screenshot Studio (Capture tab) ─────────────────
    // — the screenshot entries renamed to the word "Screenshot"
    // and now MATCH the rendered SettingRow labels exactly, so search jumps
    // highlight the right rows.)
    // The three defaultCaptureMode rows are DYNAMIC rows (an inline row
    // array feeding label={row.label}); each carries its own entry with a
    // DISTINCT rowId (shared key, unique DOM anchor), so searching
    // "screenshot" lists each capture kind once and a jump highlights the
    // exact row — no duplicate hits (the rowId-based search dedupe) and
    // no invisible rows (the drift guard asserts every dynamic row label
    // has an entry).
    {
        key: "defaultCaptureMode",
        rowId: "defaultCaptureMode-window",
        label: "Screenshot of the IDE window",
        hint: "The camera quick-action's DEFAULT capture kind — IDE window / the whole file / a dragged region (pick per kind in Capture → Screenshot Capture).",
        tab: "capture"
    },
    {
        key: "defaultCaptureMode",
        rowId: "defaultCaptureMode-code",
        label: "Screenshot of the whole file",
        hint: "Camera capture kind — render the ENTIRE open file into a single PNG (filename header, line numbers, syntax-tinted). Make Default sets the camera button's default kind.",
        tab: "capture"
    },
    {
        key: "defaultCaptureMode",
        rowId: "defaultCaptureMode-selection",
        label: "Screenshot of a dragged region",
        hint: "Camera capture kind — freeze the IDE, drag a scissors-style rectangle over the frame, snip exactly that region. Make Default sets the camera button's default kind.",
        tab: "capture"
    },
    {
        key: "screenshotDpi",
        label: "Screenshot storage DPI",
        hint: "Pixel density of SAVED screenshots (72–600, default 300): the stored image is resampled to dpi/96× the on-screen size (300 DPI ≈ 3.1× pixels) and PNG / JPEG exports embed the density metadata.",
        tab: "capture"
    },
    {
        key: "screenshotFormat",
        label: "Screenshot file extension",
        hint: "Storage format for saved / downloaded screenshots: .png (lossless), .jpg (smaller, lossy) or .webp (smallest). The clipboard always pastes PNG.",
        tab: "capture"
    },
    {
        key: "explorerShowHidden",
        label: "Show hidden files",
        hint: "Explorer — surface dot-directories like .praxam and dot-files in the file tree (also the eye toggle in the explorer header).",
        tab: "editor"
    },
    {
        key: "dataTableColoredHeader",
        label: "Colored header",
        hint: "Data tables — emerald-tinted sticky header band in the CSV / Excel / parquet viewers, matching the app's data-file accents.",
        tab: "editor"
    },
    {
        key: "dataTableColoredNumbers",
        label: "Colored numbers",
        hint: "Data tables — numeric cells colored (negatives red, positives green) and right-aligned; booleans blue; NaN / None gray italics.",
        tab: "editor"
    },
    // ─── Advanced tab ────────────────────────────────────────────────
    {
        key: "codeFolding",
        label: "Code folding (view mode)",
        hint: "Click the chevron next to a def/class/for/if/while/try/with line in view mode to collapse just that block.",
        tab: "advanced"
    },
    {
        key: "showMinimap",
        label: "Minimap (view mode)",
        hint: "Shows a scaled-down overview of the entire file on the right edge of the code viewer.",
        tab: "advanced"
    },
    {
        key: "webWorkerHighlighting",
        label: "Syntax highlighting",
        hint: "When on, the code viewer uses Prism syntax highlighting. When off, shows plain monospace text (faster for very large files).",
        tab: "advanced"
    },
    {
        key: "highlightCurrentLine",
        label: "Highlight current line",
        hint: "Draws a subtle background on the line under the mouse / caret so you can track your place.",
        tab: "advanced"
    },
    {
        key: "hoverSymbolTooltips",
        label: "Symbol hover tooltips",
        hint: "Show the floating diagnostic / docstring card when hovering Python lines in view mode. Off by default.",
        tab: "editor"
    },
    {
        key: "showWhitespace",
        label: "Show whitespace",
        hint: "Surface trailing whitespace and tab/space differences in the code viewer.",
        tab: "advanced"
    },
    {
        key: "maxLineLengthHint",
        label: "Max line length hint",
        hint: "Shows a soft warning gutter marker on lines longer than this many characters. 0 = disabled.",
        tab: "advanced"
    },
    {
        key: "defaultBottomTab",
        label: "Default bottom panel tab",
        hint: "Which tab is active when a script is selected: Output, Diagnostics, or Notes.",
        tab: "advanced"
    },
    {
        key: "autoSwitchToOutputOnRun",
        label: "Auto-switch to Output on run",
        hint: "When a run starts, switch the bottom panel to the Output tab automatically.",
        tab: "advanced"
    },
    {
        key: "autoSwitchToDiagnosticsOnError",
        label: "Auto-switch to Diagnostics on error",
        hint: "When a lint/typecheck finishes with errors, switch the bottom panel to the Diagnostics tab.",
        tab: "advanced"
    },
    {
        key: "defaultRunMode",
        label: "Default run mode",
        hint: "Which mode the Run button uses by default: normal or coverage.",
        tab: "advanced"
    },
    {
        key: "runSandboxMode",
        label: "Run in sandbox (Linux bubblewrap)",
        hint: "Runs are wrapped in a bubblewrap (bwrap) profile on Linux: the system mounts read-only, the project folder is the only writable path, /tmp and HOME are a private tmpfs, and the sandbox has no network. Fail-safe: when bwrap is missing the run fails with a clear error instead of silently running unsandboxed.",
        tab: "advanced"
    },
    {
        key: "confirmCloseUnsavedTab",
        label: "Confirm before closing unsaved tab",
        hint: "When you close an editor tab with unsaved changes, ask first.",
        tab: "advanced"
    },
    {
        key: "autoSaveOnBlur",
        label: "Auto-save on tab blur",
        hint: "Save the active script when its tab loses focus.",
        tab: "advanced"
    },
    {
        key: "showCursorPositionInFooter",
        label: "Show cursor position in footer",
        hint: "Display the current line:column in the footer.",
        tab: "advanced"
    },
    // Note: aiCompletionEnabled lives in the AI tab (see above), not here.
    {key: "showFolderSize", label: "Show per-folder file-size stats in sidebar", tab: "advanced"},
    // ─── Discoverability entries
    // or "theme" found nothing — the rows EXIST in the Editor tab but
    // were never indexed, so the search box could not surface them).
    {
        key: "modalResizeMode",
        label: "Modal resizing",
        hint: "How resizable dialogs (Chart Preview, Transform Pipeline, the workbenches…) resize: Free moves width and height independently; Ratio grows both together, keeping the dialog's aspect ratio. Also toggleable live from each resizable dialog's corner.",
        tab: "editor"
    },
    {
        key: "uiTheme",
        label: "Interface theme",
        hint: "The app-wide look (menus, panels, dialogs) — a registry of light and dark themes (Praxam, One, GitHub, Solarized, Gruvbox, Nord, Catppuccin, Tokyo Night, Rosé Pine, Ayu, Everforest, Kanagawa, Material, Quiet Light, Espresso, Moonlight, VS Dark+, Shades of Purple…). Also on the menu bar's right edge.",
        tab: "editor"
    },
    {
        key: "userCss",
        label: "Custom CSS",
        hint: "Your own CSS rules, injected as one style element after the theme — @import and javascript: URLs are refused, everything else is plain inert CSS. Applied live and persisted under its own praxam.userCss.v1 key.",
        tab: "editor",
        valueFrom: () => undefined,
    },
    {
        key: "semanticPalette",
        label: "Semantic palette",
        hint: "The colors of the semantic-highlighting fallback (the tints + underlines under functions, methods, classes, types, macros, variables and namespaces in files without a language server). Every class follows the active theme's accent by default; pick a color to override any class, clear it to follow the theme again.",
        tab: "editor",
        valueFrom: () => LoadSemanticPalette(),
    },
    {
        key: "shotTheme",
        label: "Screenshot theme",
        hint: "Palette of rendered code screenshots — Auto follows the app theme at shot time; every named palette is also selectable live in the Screenshot Composer.",
        tab: "capture"
    },
    {
        key: "shotImageQuality",
        label: "Screenshot image quality",
        hint: "JPEG / WebP encode quality for saved screenshots (PNG is lossless and ignores this).",
        tab: "capture"
    },
    // ─── Collaboration tab rows ────────────────────────────────────────
    // The tab owns its own store (collab-store.ts) — valueFrom reads
    // the live values for the search-results list; the rows themselves
    // render through the shared SettingRow, so jumps scroll + highlight.
    {
        key: "displayName",
        label: "Display name",
        hint: "What other participants see in the presence bar and the session roster.",
        tab: "collaboration",
        valueFrom: () => loadCollabSettings().displayName,
    },
    {
        key: "cursorColor",
        label: "Cursor color",
        hint: "Your presence color — cursors, avatars and selections use it.",
        tab: "collaboration",
        valueFrom: () => loadCollabSettings().cursorColor,
    },
    {
        key: "guestPermission",
        label: "Guest permission",
        hint: "What guests you invite can do: edit the buffers live, or read-only presence.",
        tab: "collaboration",
        valueFrom: () => loadCollabSettings().guestPermission,
    },
    {
        key: "showGuestCursors",
        label: "Show guest input cursors (watch their hands)",
        hint: "While hosting, every acting guest draws a colored ghost pointer + name flag over your own screen — the remote-desktop watch-their-hands layer (injected input is otherwise invisible).",
        tab: "collaboration",
        valueFrom: () => loadCollabSettings().showGuestCursors !== false,
    },
    {
        key: "displayEngine",
        label: "Capture engine",
        hint: "How your screen is streamed to the popups — DOM frames on every visual change (default), or a WebRTC screen capture rasterized to pixel frames.",
        tab: "collaboration",
        valueFrom: () => loadCollabSettings().displayEngine,
    },
    {
        key: "domScope",
        label: "DOM mirror scope",
        hint: "What the DOM-frames engine mirrors: the workspace content (editor + output) as clean themeless HTML — no host theme, no chrome — or the whole themed app (remote desktop).",
        tab: "collaboration",
        valueFrom: () => loadCollabSettings().domScope,
    },
    {
        key: "confirmDestructiveGuestClicks",
        label: "Confirm destructive guest actions",
        hint: "A guest click on a delete/remove/clear-styled control asks the host for confirmation before it is injected.",
        tab: "collaboration",
        valueFrom: () => loadCollabSettings().confirmDestructiveGuestClicks !== false,
    },
    {
        key: "turnUrl",
        label: "TURN relay server URL",
        hint: "A TURN server (turn: or turns: scheme) appended to the P2P transport's ICE list after the STUN server — the fallback that lets one-on-one sessions establish a direct connection even behind strict symmetric NATs. Stored locally only; it rides the P2P handshake to your guest.",
        tab: "collaboration",
        valueFrom: () => loadCollabSettings().turnUrl,
    },
    {
        key: "turnUsername",
        label: "TURN username",
        hint: "The TURN server's username (leave empty for open relays). Stored locally only.",
        tab: "collaboration",
        valueFrom: () => loadCollabSettings().turnUsername,
    },
    {
        key: "turnCredential",
        label: "TURN credential",
        hint: "The TURN server's password/credential. Stored locally only and never sent anywhere except the TURN server itself during the P2P handshake.",
        tab: "collaboration",
        valueFrom: () => loadCollabSettings().turnCredential,
    },
    {
        key: "liveSessionsEnabled",
        label: "Enable live sessions",
        hint: "Master switch for hosting and joining live collaboration sessions. When off, the Collaborate share actions are disabled.",
        tab: "collaboration",
        valueFrom: () => loadCollabSettings().liveSessionsEnabled,
    },
    {
        key: "liveSessionAccess",
        label: "Allow access from",
        hint: "Local limits sessions to this machine and LAN. External also accepts guests from other networks — they reach you through a tunnel or reverse proxy whose public address goes in the external host field below.",
        tab: "collaboration",
        valueFrom: () => loadCollabSettings().liveSessionAccess,
    },
    {
        key: "liveSessionExternalHost",
        label: "External host URL",
        hint: "The public base URL guests open — your website / tunnel / reverse proxy if you have one, or this device's public IP when you don't. Invite links are built from it; empty falls back to the current address.",
        tab: "collaboration",
        valueFrom: () => loadCollabSettings().liveSessionExternalHost,
    },
    {
        key: "liveSessionPasswordMode",
        label: "Room password",
        hint: "Room code doubles as the join password, or set your own. Joining always requires the right password; the session's payloads are encrypted between participants.",
        tab: "collaboration",
        valueFrom: () => loadCollabSettings().liveSessionPasswordMode,
    },
    {
        key: "liveSessionPassword",
        label: "Custom password",
        hint: "Asked of every joiner when the room password is set to custom. Empty falls back to the room code.",
        tab: "collaboration",
        valueFrom: () => loadCollabSettings().liveSessionPassword,
    },
    {
        key: "liveSessionMaxParticipants",
        label: "Max participants per session",
        hint: "The participant cap for sessions you host (2–16). The server refuses joins once the room holds this many distinct users — reconnecting participants are always allowed back in.",
        tab: "collaboration",
        valueFrom: () => loadCollabSettings().liveSessionMaxParticipants,
    },
    {
        key: "liveSessionRotationMinutes",
        label: "Rotate password every (minutes)",
        hint: "0 = never. When >0 the join password changes automatically on this cadence — connected participants keep working, new joiners need the fresh password from the session card.",
        tab: "collaboration",
        valueFrom: () => loadCollabSettings().liveSessionRotationMinutes,
    },
    {
        key: "collabInteractionMode",
        label: "Default interaction mode",
        hint: "The mode sessions you HOST start in — Mirror (one shared view, shared zoom) or Individual (each guest pans/zooms their own view; actions still execute on the host).",
        tab: "collaboration",
        valueFrom: () => loadCollabSettings().collabInteractionMode,
    },
    {
        key: "streamResolution",
        label: "Default stream targets",
        hint: "The screen engine's raster width cap plus the frame-rate ask — each may be Auto (follow the viewport / the live engine).",
        tab: "collaboration",
        valueFrom: () => loadCollabSettings().streamResolution,
    },
    {
        key: "streamQuality",
        label: "Default quality tier",
        hint: "Sharp (webfonts embedded, high-JPEG), Balanced, Fast (latency first) — Auto picks per engine.",
        tab: "collaboration",
        valueFrom: () => loadCollabSettings().streamQuality,
    },
    // ─── Focus tab rows ────────────────────────────────────────────────
    // The tab owns its own store (focus-settings.ts) — same pattern.
    {
        key: "preset",
        label: "Preset",
        hint: "Pomodoro 25/5 · the 52/17 DeskTime rule · one 90-minute deep-work cycle · or Custom (the two fields below).",
        tab: "focus",
        valueFrom: () => loadFocusSettings().preset,
    },
    {
        key: "focus",
        label: "Focus block (minutes)",
        hint: "Length of one deep-work block (1–240).",
        tab: "focus",
        valueFrom: () => loadFocusSettings().focus,
    },
    {
        key: "short",
        label: "Short break (minutes)",
        hint: "The breather between focus blocks (1–60).",
        tab: "focus",
        valueFrom: () => loadFocusSettings().short,
    },
    {
        key: "dailyGoalMin",
        label: "Daily focus goal (minutes)",
        hint: "A gentle chime + toast fire the first time today's focus minutes reach this goal. 0 = off.",
        tab: "focus",
        valueFrom: () => loadFocusSettings().dailyGoalMin,
    },
    {
        key: "autoStart",
        label: "Auto-chain next phase",
        hint: "When a phase ends, the next one starts counting automatically (the FIRST phase of a session is always armed, never auto-started).",
        tab: "focus",
        valueFrom: () => loadFocusSettings().autoStart,
    },
    {
        key: "sound",
        label: "Chime when a phase ends",
        hint: "A soft two-tone chime synthesized in the browser (no assets).",
        tab: "focus",
        valueFrom: () => loadFocusSettings().sound,
    },
    {
        key: "notify",
        label: "Toast when a phase ends",
        hint: "A desktop-style toast announcing each phase transition.",
        tab: "focus",
        valueFrom: () => loadFocusSettings().notify,
    },
    {
        key: "tabTitle",
        label: "Countdown in the browser tab title",
        hint: "Mirrors the live remaining time into the page title while a phase runs.",
        tab: "focus",
        valueFrom: () => loadFocusSettings().tabTitle,
    },
    {
        key: "ringStyle",
        label: "Progress presentation",
        hint: "Ring = animated SVG circle around the clock; Bar = the classic horizontal bar.",
        tab: "focus",
        valueFrom: () => loadFocusSettings().ringStyle,
    },
    {
        key: "compact",
        label: "Compact widget",
        hint: "Tighter padding and a smaller clock for the floating timer.",
        tab: "focus",
        valueFrom: () => loadFocusSettings().compact,
    },
    {
        key: "zenMode",
        label: "Zen mode",
        hint: "While a focus block runs, the sidebar, bottom panel and AI chat hide themselves; stopping, pausing or a break brings everything back.",
        tab: "focus",
        valueFrom: () => loadFocusSettings().zenMode,
    },
    {
        key: "ambientWithFocus",
        label: "Start ambient sounds with focus sessions",
        hint: "Opt-in coupling: beginning a focus block turns the ambient mix on. Ambient itself is fully independent — see the section below.",
        tab: "focus",
        valueFrom: () => loadFocusSettings().ambientWithFocus,
    },
    {
        key: "ambientOn",
        label: "Ambient sounds",
        hint: "The master switch — independent of any timer. With an empty mix, enabling it starts a gentle rain by default.",
        tab: "focus",
    },
    {
        key: "ambientMaster",
        label: "Master volume",
        hint: "Overall loudness of the whole mix (0–100). Applies live.",
        tab: "focus",
    },
];

/** Reverse lookup: label → Settings key, used by SettingRow to check
 *  whether its setting is project-overridden / highlighted. */
const LABEL_TO_KEY = new Map(
    SETTINGS_INDEX.map((e) => [e.label, e.key] as const)
);

/** Reverse lookup: label → UNIQUE row id (rowId when the entry
 *  declares one — shared-key rows — else the key). SettingRow uses it
 *  for its DOM id so duplicate-key entries never collide. */
const LABEL_TO_ROW_ID = new Map(
    SETTINGS_INDEX.map((e) => [e.label, e.rowId ?? (e.key as string)] as const)
);

/** Human-readable rendering of a setting's current value for the
 *  search-results list. Booleans → On/Off, arrays → count, strings
 *  truncated to 40 chars. */
function formatSettingValue(v: unknown): string {
    if (typeof v === "boolean") return v ? "On" : "Off";
    if (typeof v === "number") return String(v);
    if (typeof v === "string") {
        if (v.length === 0) return "(empty)";
        return v.length > 40 ? v.slice(0, 40) + "…" : v;
    }
    if (Array.isArray(v)) return `${v.length} item${v.length === 1 ? "" : "s"}`;
    if (v === null || v === undefined) return "—";
    try {
        return JSON.stringify(v).slice(0, 40);
    } catch {
        return "—";
    }
}

/** Display name for a tab slug, used in search-result badges AND as
 *  the validity check for the persisted last-visited tab. EVERY slug
 *  rendered in the tab strip must appear here, or the last-tab memory
 *  silently falls back to the default tab (the "always opens on Cache"
 *  report: the missing slugs here were History / Collaboration /
 *  Accessibility / Media / Export, so visiting any of them reset the
 *  memory). */
/** DESKTOP SERVER PORT — the in-app twin of the installer's Advanced-mode
 *  ask ("praxam-desktop.json sits next to the exe — editing the port
 *  later under Program Files needs elevation; there is no in-app setting
 *  to change it post-install"). The pick POSTs to /api/desktop-port,
 *  which writes the USER-DATA config (writable without elevation);
 *  electron-main reads it FIRST at the next launch. The row is honest in
 *  the WEB build: no desktop shell, no port setting. */
function DesktopServerPortRow() {
    const {toast} = useToast();
    const isDesktop = React.useMemo(() => {
        if (typeof navigator === "undefined") return false;
        // The Electron shell loads the page with its own UA token.
        return /Praxam|Electron/.test(navigator.userAgent);
    }, []);
    const [portDraft, setPortDraft] = React.useState("3333");
    const [savingPort, setSavingPort] = React.useState(false);
    if (!isDesktop) {
        return (
            <SettingRow
                icon={<Hash className="size-3.5"/>}
                label="Desktop server port"
                hint="The serving port setting exists only in the Praxam desktop app — the web build's port belongs to whoever runs the server."
            >
                <span className="text-xs text-muted-foreground">Desktop app only</span>
            </SettingRow>
        );
    }
    return (
        <SettingRow
            icon={<Hash className="size-3.5"/>}
            label="Desktop server port"
            hint="The port Praxam serves on (default 3333, auto-incremented when busy). Saved to the user-writable config and applied at the next restart — the same pick the installer's Advanced setup asks for."
        >
            <div className="flex items-center gap-1.5">
                <Input
                    value={portDraft}
                    onChange={(e) => setPortDraft(e.target.value)}
                    inputMode="numeric"
                    className="h-7 w-20 font-mono text-xs"
                    aria-label="Desktop server port"
                />
                <Button
                    variant="outline"
                    size="sm"
                    className="h-7 text-xs"
                    disabled={savingPort}
                    onClick={() => {
                        const parsed = Number(portDraft);
                        if (!Number.isInteger(parsed) || parsed < 1024 || parsed > 65535) {
                            toast({title: "Invalid port", description: "Pick a port between 1024 and 65535.", variant: "destructive"});
                            return;
                        }
                        setSavingPort(true);
                        fetch("/api/desktop-port", {
                            method: "POST",
                            headers: {"Content-Type": "application/json"},
                            body: JSON.stringify({port: parsed})
                        })
                            .then((r) => r.json())
                            .then((data: {ok?: boolean; message?: string; error?: string}) => {
                                if (data?.ok) {
                                    toast({title: "Port saved", description: data.message, variant: "success"});
                                } else if (data?.error === "not-desktop") {
                                    toast({title: "Desktop app only", description: "The web build's port is the server operator's setting."});
                                } else {
                                    toast({title: "Could not save the port", description: data?.message ?? data?.error, variant: "destructive"});
                                }
                            })
                            .catch(() => toast({title: "Could not save the port", variant: "destructive"}))
                            .finally(() => setSavingPort(false));
                    }}
                >
                    Apply
                </Button>
            </div>
        </SettingRow>
    );
}

/** UPDATE CHANNEL + GPU FALLBACK — the desktop config rows that share
 *  the /api/desktop-port endpoint with the port picker. The channel
 *  picks stable vs beta feeds; the GPU fallback disables
 *  hardware acceleration or picks an ANGLE backend for broken-driver
 *  machines (both applied at the NEXT app launch — the rows say so);
 *  and the ACTIVE CONFIG SOURCE is displayed so the two
 *  praxam-desktop.json locations (userData + next-to-the-exe) never
 *  read as a mystery. */
function DesktopConfigRows() {
    const {toast} = useToast();
    const isDesktop = React.useMemo(() => {
        if (typeof navigator === "undefined") return false;
        return /Praxam|Electron/.test(navigator.userAgent);
    }, []);
    const [channel, setChannel] = React.useState<"stable" | "beta">("stable");
    const [gpuDisabled, setGpuDisabled] = React.useState(false);
    const [source, setSource] = React.useState<string>("");
    // The crash-report CONSENT + the local minidump listing (opt-in,
    // local-only — nothing is ever uploaded).
    const [crashReports, setCrashReports] = React.useState(false);
    const [crashDumps, setCrashDumps] = React.useState<Array<{name: string; size: number; at: number}>>([]);
    React.useEffect(() => {
        if (!isDesktop) return;
        let cancelled = false;
        void fetch("/api/desktop-port")
            .then((r) => (r.ok ? r.json() : null))
            .then((data: {ok?: boolean; config?: Record<string, unknown>; source?: string; crashReports?: boolean; crashDumps?: Array<{name: string; size: number; at: number}>} | null) => {
                if (cancelled || !data?.ok) return;
                setChannel(data.config?.updateChannel === "beta" ? "beta" : "stable");
                setGpuDisabled(data.config?.gpuDisabled === true);
                setSource(data.source ?? "");
                setCrashReports(data.crashReports === true);
                setCrashDumps(Array.isArray(data.crashDumps) ? data.crashDumps : []);
            })
            .catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, [isDesktop]);
    if (!isDesktop) {
        return (
            <SettingRow
                icon={<MonitorCog className="size-3.5"/>}
                label="Update channel and GPU fallback"
                hint="The desktop-only config rows (update channel, GPU/ANGLE fallback) live in the Praxam desktop app."
            >
                <span className="text-xs text-muted-foreground">Desktop app only</span>
            </SettingRow>
        );
    }
    const save = (patch: Record<string, unknown>, title: string) => {
        void fetch("/api/desktop-port", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify(patch),
        })
            .then((r) => r.json())
            .then((data: {ok?: boolean; message?: string}) => {
                toast({title, description: data?.ok ? (data.message ?? "Saved.") : "The pick was not saved — try again.", variant: data?.ok ? "success" : "destructive"});
            })
            .catch(() => toast({title, variant: "destructive", description: "The pick was not saved — try again."}));
    };
    return (
        <>
            <SettingRow
                icon={<Rss className="size-3.5"/>}
                label="Update channel"
                hint={`Where the desktop updater looks for releases. Beta tracks pre-releases (latest-beta.yml). Applied at the next launch.${source ? ` Config source: ${source === "exe-dir" ? "next to the executable" : source === "userData" ? "the user-writable config" : "defaults (nothing written yet)"}.` : ""}`}
            >
                <div className="flex items-center gap-1">
                    {(["stable", "beta"] as const).map((c) => (
                        <Button
                            key={c}
                            type="button"
                            size="sm"
                            variant="outline"
                            aria-pressed={channel === c}
                            className={cn("h-6 px-2 text-[10.5px]", channel === c && "border-icon-info/50 bg-icon-info/10 text-icon-info dark:text-icon-info")}
                            onClick={() => {
                                setChannel(c);
                                save({updateChannel: c}, "Update channel saved");
                            }}
                        >
                            {c === "stable" ? "Stable" : "Beta"}
                        </Button>
                    ))}
                </div>
            </SettingRow>
            <SettingRow
                icon={<MonitorCog className="size-3.5"/>}
                label="GPU fallback"
                hint="For machines with broken graphics drivers: disable hardware acceleration entirely (software rendering — the most compatible), or pick a specific ANGLE backend. Applied at the next launch; the default uses the driver's own choice."
            >
                <div className="flex items-center gap-1">
                    <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        aria-pressed={gpuDisabled}
                        className={cn("h-6 px-2 text-[10.5px]", gpuDisabled && "border-amber-500/60 bg-amber-500/15 text-amber-700 dark:text-amber-400")}
                        onClick={() => {
                            const next = !gpuDisabled;
                            setGpuDisabled(next);
                            save({gpuDisabled: next}, "GPU fallback saved");
                        }}
                    >
                        {gpuDisabled ? "Software rendering (on)" : "Disable GPU"}
                    </Button>
                    <select
                        aria-label="ANGLE backend"
                        className="h-6 rounded-md border bg-background px-1.5 text-[10.5px]"
                        defaultValue=""
                        onChange={(e) => {
                            const backend = e.target.value;
                            if (!backend) return;
                            save({angleBackend: backend}, "ANGLE backend saved");
                        }}
                    >
                        <option value="">ANGLE backend…</option>
                        <option value="gl">OpenGL</option>
                        <option value="d3d11">Direct3D 11</option>
                        <option value="vulkan">Vulkan</option>
                        <option value="swiftshader">SwiftShader</option>
                    </select>
                </div>
            </SettingRow>

            <SettingRow
                icon={<ShieldAlert className="size-3.5"/>}
                label="Crash reports (local minidumps)"
                hint="Opt-in and strictly local: when ON, native crashes write minidump files into the app's own data folder to attach to a bug report. Nothing is ever uploaded — no URL, no telemetry. The switch applies at the next launch; existing dumps stay listed until you delete them from the folder."
            >
                <div className="flex flex-col items-end gap-1">
                    <div className="flex items-center gap-1">
                        <Switch
                            checked={crashReports}
                            onCheckedChange={(v) => {
                                setCrashReports(v);
                                save({crashReports: v}, v ? "Crash reports enabled" : "Crash reports disabled");
                            }}
                            aria-label="Crash reports consent"
                        />
                        <span className="text-[10.5px] text-muted-foreground">{crashReports ? "On (local only)" : "Off"}</span>
                    </div>
                    {crashDumps.length > 0 && (
                        <span className="max-w-[280px] truncate text-[10.5px] text-muted-foreground" title={crashDumps.map((d) => `${d.name} (${Math.ceil(d.size / 1024)} KB)`).join("\n")}>
                            {crashDumps.length} local dump{crashDumps.length === 1 ? "" : "s"} on disk
                        </span>
                    )}
                </div>
            </SettingRow>
        </>
    );
}

const TAB_LABELS: Record<string, string> = {
    cache: "Cache",
    python: "Python",
    formatting: "Formatting",
    capture: "Capture",
    ai: "AI",
    editor: "Editor",
    history: "History",
    collaboration: "Collaboration",
    focus: "Focus",
    nav: "Nav",
    a11y: "Accessibility",
    media: "Media",
    export: "Export",
    backup: "Backup",
    advanced: "Advanced",
    project: "Project",
    shortcuts: "Shortcuts",
};

/* ------------------------------------------------------------------ */
/*  Context: highlight ring + project-override badge                  */

/* ------------------------------------------------------------------ */
/* The context itself (SettingsRowContext) and the SettingRow component
 * live in the SHARED module components/settings/setting-row.tsx — the
 * collaboration + focus tab components render their rows through the
 * same primitive + context, so a settings-search jump can scroll to and
 * highlight a row in EVERY tab, not just the dialog's own. */

/**
 * Modal dialog with all user-tunable settings, persisted to localStorage.
 * Opened from the menu bar's File → Settings, the right-edge settings
 * button, or ⌘,.
 *
 * PERF: this component is ~5,900 lines with 17 useState / 6 useEffect /
 * 7 useCallback hooks. It used to stay MOUNTED (open=false) forever —
 * every parent re-render re-ran its ENTIRE hook body in the background
 * while invisible (the page re-renders on every run-stream tick). The
 * exported wrapper below now mounts this inner body ONLY while the
 * dialog is open (+220 ms after close for the exit animation).
 */
function SettingsDialogInner({
                                 open,
                                 onOpenChange,
                                 initialTab,
                                 currentFolderSlug,
                                 projectOverrides,
                                 onSaveProjectSettings,
                                 onResetProjectKey,
                                 onClearProjectSettings,
                                 settingsSource,
                                 settingsSourceDir,
                                 runtimeStatuses,
                                 onRefreshRuntimes,
                                 runtimeRefreshBusy,
                                 mirrorProjectSettings,
                             }: SettingsDialogProps) {
    const {toast} = useToast();
    const {setTheme} = useTheme();
    const [draft, setDraft] = React.useState<Settings>(loadSettings);

    /* The Focus tab edits the FocusSessions widget's own persisted
settings (lib/focus-settings — same storage the Focus menu and the
floating widget write to) and drives the SHARED ambient engine
(lib/ambient), so ambient is configurable in the right place at
last. */
    const [focusDraft, setFocusDraft] = React.useState<FocusSettings>(DEFAULT_FOCUS_SETTINGS);
    const ambient = useAmbientState();
    const ambientGroups = React.useMemo(() => ambientTracksByCategory(), []);
    const updateFocus = React.useCallback(
        <K extends keyof FocusSettings>(key: K, value: FocusSettings[K]) => {
            setFocusDraft((prev) => {
                const next = {...prev, [key]: value};
                saveFocusSettings(next); // broadcasts → the live widget re-hydrates
                return next;
            });
        },
        []
    );
    const applyFocusPreset = React.useCallback((preset: PresetId) => {
        setFocusDraft((prev) => {
            const next: FocusSettings =
                preset === "custom"
                    ? {...prev, preset}
                    : {...prev, preset, ...FOCUS_PRESETS[preset]};
            saveFocusSettings(next);
            return next;
        });
    }, []);
    // live Notification.permission readout next to the
    // run-notification controls ("granted" / "denied" / "not asked").
    const [notifyPerm, setNotifyPerm] = React.useState<string>(() =>
        typeof window !== "undefined" && "Notification" in window ? Notification.permission : "unsupported"
    );
    const [discoveredEnvs, setDiscoveredEnvs] = React.useState<
        Array<{
            path: string;
            label: string;
            source: string;
            version?: string;
            hasScientificStack: boolean;
        }>
    >([]);
    // Confirmation dialog state for destructive actions (clear cache /
    // clear history / the backup zip restore / the custom-CSS reset).
    // null = dialog closed; string = which action is pending confirmation.
    const [confirmClear, setConfirmClear] = React.useState<null | "cache" | "history" | "importBackup" | "userCss">(null);
    // The backup zip the user picked — held until the Import-backup
    // confirmation resolves (the restore replaces the live settings,
    // so it must never fire from the file picker alone).
    const [pendingBackupFile, setPendingBackupFile] = React.useState<File | null>(null);
    // The custom CSS snippet (Settings → Editor → Custom CSS) — its OWN
    // persisted store (praxam.userCss.v1), NOT part of the Settings
    // draft, so the dialog's Save/Cancel never touches it (Apply/Reset
    // own the live <style> element + storage directly).
    const [userCssDraft, setUserCssDraft] = React.useState<string>(() => loadUserCss());
    // Stamp of the last successful Apply — drives the "Applied live"
    // confirmation note next to the Apply button.
    const [userCssAppliedAt, setUserCssAppliedAt] = React.useState<number | null>(null);
    // The semantic-fallback palette overrides — their OWN persisted store
    // (praxam.semantic.palette, NOT part of the Settings draft): every
    // change applies live to the document root immediately, exactly like
    // the custom CSS snippet's Apply path.
    const [semanticPalette, setSemanticPalette] = React.useState<SemanticPalette>(() => LoadSemanticPalette());
    /** Compute the THEME-DEFAULT hex a class resolves to right now — the
     *  color input shows it whenever no override is set, so the picker
     *  always previews a real color (the theme accent for function/method,
     *  the fixed class hues otherwise). Resolved through a hidden span's
     *  computed `color`, which expands the whole var() chain for us. */
    const themeDefaultFor = React.useCallback((cls: string): string => {
        try {
            const probe = document.createElement("span");
            probe.style.color = `var(--sem-${cls})`;
            probe.style.display = "none";
            document.body.appendChild(probe);
            const resolved = getComputedStyle(probe).color;
            probe.remove();
            // rgb(r, g, b) → #rrggbb for the <input type="color"> value.
            const match = resolved.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)/);
            if (match) {
                const hex = (v: string) => Math.max(0, Math.min(255, Number(v))).toString(16).padStart(2, "0");
                return `#${hex(match[1])}${hex(match[2])}${hex(match[3])}`;
            }
        } catch {
            /* SSR / a detached body — the neutral grey fallback shows */
        }
        return "#64748b";
    }, []);
    /** Apply one class's picker change live (a per-class immediate save,
    like the collab tab's rows). */
    const updateSemanticClass = React.useCallback((cls: string, hex: string) => {
        setSemanticPalette((prev) => {
            const next = {...prev, [cls]: hex};
            SaveSemanticPalette(next);
            return next;
        });
    }, []);
    /** Clear one class's override — the theme default takes over again. */
    const clearSemanticClass = React.useCallback((cls: string) => {
        setSemanticPalette((prev) => {
            const next = {...prev};
            delete next[cls as keyof SemanticPalette];
            SaveSemanticPalette(next);
            return next;
        });
    }, []);
    /** Clear every override at once (the "follow the theme" reset). */
    const clearSemanticPalette = React.useCallback(() => {
        setSemanticPalette({});
        SaveSemanticPalette({});
    }, []);

    // Controlled tab state so search-result clicks can jump to a tab.
    // FIRST-TIME + LAST-TAB MEMORY: the very first open (no remembered
    // tab yet) starts on the FIRST tab of the strip (Editor); after that
    // the dialog reopens on the tab the user last visited (persisted at
    // praxam.settings.lastTab, validated against TAB_LABELS so a stale
    // slug can never wedge the dialog). An explicit initialTab (e.g. the
    // AI menu jumping straight to the AI tab) still wins for that open;
    // every tab switch while the dialog is open updates the memory.
    const [tab, setTabState] = React.useState<string>(() => {
        if (typeof window === "undefined") return "editor";
        try {
            const remembered = window.localStorage.getItem(`${STORAGE_PREFIX}.settings.lastTab`);
            if (remembered && TAB_LABELS[remembered]) return remembered;
        } catch { /* storage unavailable — default tab */
        }
        return "editor";
    });
    // Wrap setTab so every switch persists the tab for the next open.
    const setTab = React.useCallback((next: React.SetStateAction<string>) => {
        setTabState((prev) => {
            const resolved = typeof next === "function" ? next(prev) : next;
            if (resolved !== prev) {
                try {
                    window.localStorage.setItem(`${STORAGE_PREFIX}.settings.lastTab`, resolved);
                } catch { /* quota — session-only memory */
                }
            }
            return resolved;
        });
    }, []);
    // Search query — when non-empty, the dialog shows a flat list of
    // matching settings instead of the tabbed view.
    const [search, setSearch] = React.useState("");
    // The translated chrome (tab rail, search box, footer actions) —
    // the settings ROW labels themselves remain English (the honest
    // scope documented in lib/i18n.ts).
    const {t} = useChromeLanguage();
    // SCOPED SEARCH — "settings search is flat across all tabs — no scoped
    // search within a section hierarchy": when on, results come from the
    // ACTIVE TAB only.
    const [searchScoped, setSearchScoped] = React.useState(false);
    // SETTINGS HISTORY — the last saved settings blobs ("no undo/history
    // for settings changes — saves are immediate"). Each Save (and each
    // named-profile Apply, through the SAME push) records the PREVIOUS
    // persisted blob; a row can be restored into the draft.
    const [settingsHistory, setSettingsHistory] = React.useState<Array<{at: number; settings: Settings}>>(() => readSettingsHistory());
    // Row ID of the setting to briefly highlight (after a search jump).
    // Cleared after 2s by a setTimeout. Keyed by the row's DOM id
    // (entry.rowId ?? entry.key) — NOT the label — so alias entries
    // ("Chime volume" → the "Play a chime…" row) highlight their real
    // target even though the labels differ.
    const [highlightedRowId, setHighlightedRowId] = React.useState<string | null>(null);
    // The DOM-poll interval the CURRENT search jump owns — cleared when a
    // newer jump supersedes it (a stale poll expiring would clear the NEW
    // jump's ring early) and when the dialog unmounts (the poll used to
    // outlive the dialog by up to 2 s and setState after teardown).
    const jumpPollRef = React.useRef<number | null>(null);

    /* ─── SECTION JUMP BAR ───────────────────────────────────────────
* A jump strip ATTACHED TO THE TAB BAR (rendered directly under the
* TabsList inside the pinned header) with one chip per section
* header of the ACTIVE tab. It replaces the Formatting-only A–Z
* letter strip. The list is DOM-DRIVEN — after every tab switch it reads
* the active TabsContent's direct <section> children and their
* first <h3> — so it automatically covers all 14 tabs with zero
* per-tab hand-written lists. A scroll-spy highlights the section
* currently in view. */
    const settingsScrollRef = React.useRef<HTMLDivElement | null>(null);
    /* Middle-mouse panning on the two horizontal strips — the tab
   * strip and the section jump bar (press the wheel button and drag
   * left/right; the classic pan gesture). */
    const tabsStripPanRef = useMiddleMousePan<HTMLDivElement>();
    const jumpStripPanRef = useMiddleMousePan<HTMLDivElement>();
    const [jumpSections, setJumpSections] = React.useState<
        Array<{ id: string; label: string; el: HTMLElement }>
    >([]);
    const [activeJumpId, setActiveJumpId] = React.useState<string | null>(null);

    const rebuildJumpSections = React.useCallback(() => {
        const host = settingsScrollRef.current;
        if (!host) {
            setJumpSections([]);
            return;
        }
        // The ACTIVE TabsContent (Radix keeps inactive ones hidden in the
        // DOM — data-state distinguishes them).
        const activePane = host.querySelector('[role="tabpanel"][data-state="active"]');
        if (!activePane) {
            setJumpSections([]);
            return;
        }
        const secs = Array.from(activePane.querySelectorAll<HTMLElement>(":scope > section"));
        const next: Array<{ id: string; label: string; el: HTMLElement }> = [];
        secs.forEach((sec) => {
            const heading = sec.querySelector("h3");
            const label = (heading?.textContent ?? "").replace(/\s+/g, " ").trim();
            if (!label) return;
            next.push({id: `jump-sec-${label}`, label, el: sec});
        });
        setJumpSections(next);
        setActiveJumpId(next.length > 0 ? next[0].id : null);
    }, []);

    // Rebuild on tab switch / dialog open / leaving search. Two RAFs
    // wait for React to commit the new active TabsContent before the
    // DOM is scanned (Radix flips data-state during the commit).
    React.useEffect(() => {
        if (!open) return;
        const raf = requestAnimationFrame(() =>
            requestAnimationFrame(() => rebuildJumpSections())
        );
        return () => cancelAnimationFrame(raf);
    }, [open, tab, search, rebuildJumpSections]);

    // Scroll-spy — while the tabbed view scrolls, highlight the chip of
    // the last section whose heading passed above the fold.
    React.useEffect(() => {
        const host = settingsScrollRef.current;
        if (!open || !host) return;
        let raf = 0;
        const onScroll = () => {
            cancelAnimationFrame(raf);
            raf = requestAnimationFrame(() => {
                const top = host.getBoundingClientRect().top;
                let current: string | null = null;
                for (const s of jumpSections) {
                    if (s.el.getBoundingClientRect().top - top <= 8) current = s.id;
                }
                setActiveJumpId((prev) => (prev === current ? prev : current));
            });
        };
        host.addEventListener("scroll", onScroll, {passive: true});
        onScroll();
        return () => {
            host.removeEventListener("scroll", onScroll);
            cancelAnimationFrame(raf);
        };
    }, [open, jumpSections]);

    // A search jump's DOM poll must never outlive the dialog — its 80 ms
    // interval kept ticking (and its expiry kept calling setState) for up
    // to 2 s after the content unmounted.
    React.useEffect(() => () => {
        if (jumpPollRef.current !== null) {
            window.clearInterval(jumpPollRef.current);
            jumpPollRef.current = null;
        }
    }, []);

    const jumpToSection = React.useCallback((el: HTMLElement) => {
        el.scrollIntoView({behavior: "smooth", block: "start"});
    }, []);

    // Custom shortcut bindings (id → display combo) + the id currently
    // being recorded. Null = not recording.
    const [customShortcuts, setCustomShortcuts] = React.useState<Record<string, string>>({});
    const [recordingId, setRecordingId] = React.useState<string | null>(null);

    // Set of project-overridden keys, derived from the projectOverrides
    // prop. Recomputed when the prop changes.
    const overriddenKeys = React.useMemo(
        () => new Set(Object.keys(projectOverrides ?? {})),
        [projectOverrides]
    );

    // Refresh the draft + discover envs + load custom shortcuts when the
    // dialog opens. The draft is the global settings merged with the
    // active project overrides so the UI reflects the effective values.
    React.useEffect(() => {
        if (open) {
            setDraft(mergeProjectSettings(loadSettings(), projectOverrides));
            setCustomShortcuts(loadCustomShortcuts());
            // The Focus tab reads the live focus/ambient state on every open.
            setFocusDraft(loadFocusSettings());
            // AI menu → "AI settings…" opens the dialog directly on the AI
            // tab; without an explicit tab the LAST-VISITED one is restored
            // (persisted at praxam.settings.lastTab — the dialog no longer
            // resets to the Cache tab on every open).
            // A stale search from the previous visit would otherwise hide
            // the tabbed view entirely, so it is cleared on every open.
            if (initialTab) setTab(initialTab);
            setSearch("");
            fetch("/api/envs")
                .then((r) => r.json())
                .then((data) => setDiscoveredEnvs(data.envs ?? []))
                .catch(() => setDiscoveredEnvs([]));
        }
        // `projectOverrides` is intentionally NOT a
        // dependency. While the dialog is open, saving / resetting a
        // project override updates the parent's projectOverrides — the old
        // dep list made this effect re-fire, wiping the in-progress draft
        // (typed values snapped back) and re-fetching /api/envs. The draft
        // is re-synced the next time the dialog opens. `initialTab` is
        // likewise read only at open time — the parent only changes it
        // together with `open`.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    /* ── LIVE RE-SYNC on praxam:settings-saved ─────────────────
     * A settings save from ANYWHERE while the dialog is open (the page's
     * own listeners, another surface's quick toggle…) must refresh the
     * draft, or the SEARCH results keep showing the pre-save values
     * ("when i change a value in the settings ... and then search for
     * the ruler, it shows the old or default values"). */
    React.useEffect(() => {
        const onSaved = () => {
            setDraft(mergeProjectSettings(loadSettings(), projectOverrides));
        };
        window.addEventListener("praxam:settings-saved", onSaved);
        return () => window.removeEventListener("praxam:settings-saved", onSaved);
    }, [projectOverrides]);

    /* ── Interface-theme LIVE PREVIEW ───────────────────────────
* Picking a theme in the select applies it to the document right
* away.
* Cancel / Esc / overlay-click RESTORES the saved theme: the
* preview effect above is keyed on the draft, so closing without
* saving re-applies the store's value and the page's own applier
* stays in sync because settings.uiTheme never changed. */
    React.useEffect(() => {
        if (!open) return;
        const family = applyUiTheme(draft.uiTheme ?? "light");
        setTheme(family);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open, draft.uiTheme]);
    React.useEffect(() => {
        if (open) return;
        // Dialog just closed — re-apply the SAVED effective theme so a
        // cancelled preview never lingers on the document.
        const saved = mergeProjectSettings(loadSettings(), projectOverrides);
        const family = applyUiTheme(saved.uiTheme ?? "light");
        setTheme(family);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [open]);

    // Key-recording listener: while a shortcut is being recorded, every
    // keydown is captured (capture phase, stopPropagation) and turned
    // into a combo string. Escape cancels recording. Bare modifier
    // presses (Shift / Ctrl / Alt / Cmd alone) are ignored so the user
    // can press the modifiers first.
    // ─── shortcut conflict detection ───────────────────────
    /** Which shortcut (if any) already OWNS this combo? Returns the
     *  winning ShortcutItem or null. A shortcut's own existing binding
     * never counts as a conflict (rebinding to the same combo is a
     * no-op). */
    const findShortcutOwner = (
        combo: string,
        exceptId: string,
        customs: Record<string, string>
    ): ShortcutItem | null => {
        for (const g of SHORTCUT_GROUPS) {
            for (const it of g.items) {
                if (it.id === exceptId) continue;
                const effective = customs[it.id] ?? it.keys;
                if (effective === combo) return it;
            }
        }
        return null;
    };
    const [shortcutConflict, setShortcutConflict] = React.useState<{
        combo: string;
        ownerAction: string;
        recordingId: string;
    } | null>(null);

    React.useEffect(() => {
        if (!recordingId) return;
        const handler = (e: KeyboardEvent) => {
            e.preventDefault();
            e.stopPropagation();
            const combo = keyEventToCombo(e);
            if (combo === null) return; // bare modifier — keep listening
            if (combo === "Escape") {
                setRecordingId(null);
                return;
            }
            // conflict detection — refuse a combo another shortcut
            // (custom OR default) already uses, unless it belongs to the one
            // being rebound. Prevents two actions silently firing together.
            const owner = findShortcutOwner(combo, recordingId, customShortcuts);
            if (owner) {
                setShortcutConflict({combo, ownerAction: owner.action, recordingId});
                setRecordingId(null);
                return;
            }
            setCustomShortcuts((prev) => {
                const next = {...prev, [recordingId]: combo};
                saveCustomShortcuts(next);
                return next;
            });
            setRecordingId(null);
        };
        window.addEventListener("keydown", handler, true);
        return () => window.removeEventListener("keydown", handler, true);
    }, [recordingId, customShortcuts]);

    const update = <K extends keyof Settings>(key: K, value: Settings[K]) => {
        setDraft((prev) => ({...prev, [key]: value}));
    };

    const handleSave = () => {
        // HISTORY — snapshot the PREVIOUS persisted settings before the
        // save lands, so a "Revert" restores what Save replaced. The
        // push lives in settings.ts (pushSettingsHistory) and is shared
        // with the named-profile APPLY path, so every settings write is
        // revertable the same way.
        try {
            const previous = loadSettings();
            if (previous && typeof previous === "object") {
                setSettingsHistory(pushSettingsHistory(previous as Settings));
            }
        } catch { /* unreadable store — skip the snapshot */
        }
        saveSettings(draft);
        // Broadcast the save so settings-reactive readers (e.g. the data
        // table presentation) refresh WITHOUT a remount or page reload.
        try {
            window.dispatchEvent(new CustomEvent("praxam:settings-saved"));
        } catch {
            /* non-DOM env — ignore */
        }
        //
        // it"): the plain Save ALSO mirrors a copy of the draft into the
        // active project's .praxam/settings.json — the browser-local
        // store stays the instant cache, the project folder carries the
        // durable copy (.idea-style project settings). Best-effort: a failure keeps
        // the local save + closes the dialog, with a soft notice.
        if (mirrorProjectSettings) {
            void mirrorProjectSettings(draft as Partial<Settings>)
                .then((ok) => {
                    if (ok) {
                        toast({
                            title: "Settings saved — copy stored in the project",
                            description: "localStorage holds this browser's instant copy; .praxam/settings.json in the project folder now holds the same settings (AI provider keys stay browser-local).",
                            variant: "success",
                        });
                    }
                })
                .catch(() => {
                    toast({
                        title: "Saved locally — the project copy failed",
                        description: ".praxam/settings.json could not be written (read-only project folder?). Your settings still saved in this browser.",
                        variant: "warning" as const,
                    });
                });
        }
        onOpenChange(false);
    };

    // ── Backup (the .praxam folder as a zip) ─────────────────────────
    const [backupBusy, setBackupBusy] = React.useState(false);

    /** Download the ACTIVE project's .praxam folder as one zip. */
    const handleExportBackup = React.useCallback(async () => {
        setBackupBusy(true);
        try {
            const res = await fetch("/api/project-backup", {cache: "no-store"});
            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                toast({
                    title: "Export failed",
                    description: data.error ?? `HTTP ${res.status}`,
                    variant: "destructive"
                });
                return;
            }
            const blob = await res.blob();
            const a = document.createElement("a");
            const url = URL.createObjectURL(blob);
            a.href = url;
            a.download = "praxam-settings-backup.zip";
            a.click();
            // Delayed revoke — the sibling exports here use the same
            // pattern: revoking synchronously after click() can abort the
            // download on browsers that pin the blob lazily (an empty or
            // failed praxam-settings-backup.zip).
            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
            toast({
                title: "Backup exported",
                description: "praxam-settings-backup.zip holds this project's .praxam folder (settings, appearance, notes, spell-ignore). Import it on any machine to restore.",
                variant: "success",
            });
        } catch {
            toast({title: "Export failed", description: "The backup could not be downloaded.", variant: "destructive"});
        } finally {
            setBackupBusy(false);
        }
    }, [toast]);

    /** Restore a backup zip into the active project's .praxam folder —
     *  the restored settings become BOTH the live project settings and
     *  this browser's local copy (the dialog draft reloads from them). */
    const handleImportBackup = React.useCallback(
        async (file: File) => {
            setBackupBusy(true);
            try {
                const body = new FormData();
                body.append("file", file);
                const res = await fetch("/api/project-backup", {method: "POST", body});
                const data = await res.json().catch(() => ({}));
                if (!res.ok || !data.ok) {
                    toast({
                        title: "Import failed",
                        description: data.error ?? `HTTP ${res.status}`,
                        variant: "destructive"
                    });
                    return;
                }
                // Reload the now-live project settings so the draft (and the
                // browser-local mirror) reflect exactly what the zip restored.
                const proj = await fetch("/api/project-settings", {cache: "no-store"});
                let merged: Settings = draft;
                if (proj.ok) {
                    const pj = await proj.json();
                    if (pj.ok && pj.settings && typeof pj.settings === "object") {
                        merged = {...DEFAULT_SETTINGS, ...(pj.settings as Partial<Settings>)};
                    }
                }
                saveSettings(merged);
                setDraft(merged);
                try {
                    window.dispatchEvent(new CustomEvent("praxam:settings-saved"));
                } catch {
                    /* non-DOM env — ignore */
                }
                toast({
                    title: "Backup imported",
                    description: `${(data.restored as string[]).length} config file(s) restored into .praxam (${(data.restored as string[]).join(", ")}) — the settings above now match the archive.`,
                    variant: "success",
                });
            } catch {
                toast({
                    title: "Import failed",
                    description: "The archive could not be uploaded.",
                    variant: "destructive"
                });
            } finally {
                setBackupBusy(false);
            }
        },
        [draft, toast]
    );

    // In-flight flag for the "Create venv for this folder"
    // button. While true, the button shows a spinner and is disabled.
    const [creatingVenv, setCreatingVenv] = React.useState(false);

    // The "Locate venv…" browser (Settings → Python → interpreter row):
    // opens the server-side folder picker, validates the chosen folder
    // through POST /api/envs/locate, then pins the found interpreter.
    const [venvLocateOpen, setVenvLocateOpen] = React.useState(false);

    /* ── UPDATE CHECK (Settings → Advanced + the startup reminder) —
     * the busy flag + the inline result message under the rows. */
    const [updateCheckBusy, setUpdateCheckBusy] = React.useState(false);
    const [updateCheckMessage, setUpdateCheckMessage] = React.useState<
        {kind: "ok" | "update" | "error"; text: string} | null
    >(null);

    /** Run one update check NOW and surface the verdict inline (both the
     *  "Check now" button and the scheduled reminder share this path). */
    const runManualUpdateCheck = async () => {
        setUpdateCheckBusy(true);
        setUpdateCheckMessage(null);
        try {
            const outcome = await checkForUpdate(APP_VERSION, draft.updateRepo);
            noteUpdateCheckRan(outcome.latestVersion);
            if (!outcome.ok) {
                setUpdateCheckMessage({kind: "error", text: outcome.error ?? "The check failed."});
            } else if (outcome.updateAvailable) {
                setUpdateCheckMessage({
                    kind: "update",
                    text: `Update available — v${outcome.latestVersion} (you run v${APP_VERSION}). ${outcome.releaseUrl ? "Open the release from Help ▸ View On GitHub." : ""}`,
                });
                toast({
                    title: "Update available",
                    description: `v${outcome.latestVersion} is out (this app runs v${APP_VERSION}).`,
                    variant: "default",
                });
            } else {
                setUpdateCheckMessage({
                    kind: "ok",
                    text: `You are up to date — v${outcome.latestVersion ?? APP_VERSION} is the latest release.`,
                });
            }
        } finally {
            setUpdateCheckBusy(false);
        }
    };

    // Per-provider connection-test results for the AI tab's provider
    // manager (keyed by provider id).
    const [providerTests, setProviderTests] = React.useState<
        Record<
            string,
            | { ok: true; latencyMs: number; model?: string }
            | { ok: false; error: string }
        >
    >({});
    const [testingProviderId, setTestingProviderId] = React.useState<string | null>(null);

    /** POST /api/ai-test with one provider's config — pings the endpoint
     * with a trivial "ping" message and reports the round-trip latency +
     * model name. Results render inline on the provider's card so the
     * user can verify an endpoint (Ollama, LM Studio, vLLM, llama.cpp,
     * a hosted API…) before switching to it. Every provider is an
     * OpenAI-compatible endpoint — the built-in z-ai SDK ping is gone
     * along with the SDK itself. */
    const handleTestProvider = async (p: AiChatProvider) => {
        if ((p as { kind?: string }).kind === "zai") {
            setProviderTests((prev) => ({
                ...prev,
                [p.id]: {
                    ok: false,
                    error:
                        "The built-in Z.AI SDK option was removed — edit this provider into an OpenAI-compatible endpoint (base URL + model), or remove it and add one from the presets.",
                },
            }));
            return;
        }
        if (!p.baseUrl.trim()) {
            setProviderTests((prev) => ({
                ...prev,
                [p.id]: {ok: false, error: "Base URL is empty."},
            }));
            return;
        }
        if (!p.model.trim()) {
            setProviderTests((prev) => ({
                ...prev,
                [p.id]: {ok: false, error: "Model id is empty — set the model your server serves."},
            }));
            return;
        }
        setTestingProviderId(p.id);
        setProviderTests((prev) => {
            const next = {...prev};
            delete next[p.id];
            return next;
        });
        try {
            const res = await fetch("/api/ai-test", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({
                    provider: {
                        kind: p.kind,
                        baseUrl: p.baseUrl,
                        apiKey: p.apiKey,
                        model: p.model,
                    },
                }),
            });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data?.ok) {
                const msg =
                    (data && (data.error || data.message)) || `Failed (HTTP ${res.status})`;
                setProviderTests((prev) => ({
                    ...prev,
                    [p.id]: {ok: false, error: typeof msg === "string" ? msg : "Unknown error"},
                }));
            } else {
                setProviderTests((prev) => ({
                    ...prev,
                    [p.id]: {ok: true, latencyMs: data.latencyMs, model: data.model},
                }));
            }
        } catch (err) {
            setProviderTests((prev) => ({
                ...prev,
                [p.id]: {
                    ok: false,
                    error: err instanceof Error ? err.message : String(err),
                },
            }));
        } finally {
            setTestingProviderId(null);
        }
    };

    // POST /api/create-venv with the current folder slug +
    // (optionally) the selected interpreter. On success, toast the
    // created venv path and auto-switch `draft.pythonInterpreter` to the
    // venv's python binary so the user is immediately ready to run.
    const handleCreateVenv = async () => {
        if (!currentFolderSlug) return;
        setCreatingVenv(true);
        try {
            const res = await fetch("/api/create-venv", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({
                    folder: currentFolderSlug,
                    interpreter: draft.pythonInterpreter || undefined,
                }),
            });
            const data = await res.json().catch(() => null);
            if (!res.ok || !data?.ok) {
                const msg =
                    (data && (data.error || data.message)) ||
                    `Failed to create venv (HTTP ${res.status})`;
                throw new Error(typeof msg === "string" ? msg : "Failed to create venv");
            }
            // Auto-switch the interpreter to the freshly-created venv python.
            if (data.venvPython) {
                update("pythonInterpreter", data.venvPython);
            }
            toast({
                title: "Venv created",
                description: `Venv created at ${data.venvPath ?? currentFolderSlug}`,
                variant: "success",
            });
        } catch (err) {
            toast({
                title: "Failed to create venv",
                description: err instanceof Error ? err.message : String(err),
                variant: "destructive",
            });
        } finally {
            setCreatingVenv(false);
        }
    };

    const handleReset = () => {
        // Only mutate the local draft here — persisting belongs to Save.
        // (Calling resetSettings directly would write to localStorage
        // immediately, so a later Cancel could no longer restore the
        // user's previous settings.) We only mutate the
        // in-memory draft; persistence happens on Save.
        setDraft(DEFAULT_SETTINGS);
    };

    /** Reset ONLY the active tab's rows to defaults ("no per-tab 'reset
     *  this page to defaults'"). The tab's keys come from the search
     *  index; rows owned by other stores (collab/focus) are handled by
     *  their own tabs and are skipped here. */
    const handleResetTab = () => {
        const tabKeys = new Set(
            SETTINGS_INDEX
                .filter((e) => e.tab === tab && !e.valueFrom)
                .map((e) => e.key as keyof Settings)
        );
        if (tabKeys.size === 0) {
            toast({title: "Nothing to reset on this page.", variant: "warning"});
            return;
        }
        setDraft((prev) => {
            const next = {...prev};
            for (const key of tabKeys) {
                (next as Record<string, unknown>)[key as string] = DEFAULT_SETTINGS[key];
            }
            return next;
        });
        toast({
            title: "Page reset",
            description: "This page's settings were reset to their defaults in the draft — Save applies them.",
        });
    };

    /** Serialize the CURRENT draft + the sibling stores (never secrets)
     *  into the portable settings-profile object — the ONE builder the
     *  file EXPORT and the gist PUSH both use, so the two payloads can
     *  never drift apart. Returns null when the draft cannot be
     *  serialized. */
    const buildSettingsProfile = (): Record<string, unknown> | null => {
        try {
            const profile: Record<string, unknown> = {
                kind: "praxam-settings-profile",
                version: 1,
                exportedAt: new Date().toISOString(),
                settings: JSON.parse(JSON.stringify(draft)),
            };
            const extraKeys: Array<[string, string]> = [
                ["customShortcuts", `${STORAGE_PREFIX}-custom-shortcuts`],
                ["collab", `${STORAGE_PREFIX}.collab`],
                ["focus", `${STORAGE_PREFIX}.focus-settings`],
                ["codeTheme", `${STORAGE_PREFIX}.code-theme`],
                ["appearance", `${STORAGE_PREFIX}.appearance`],
            ];
            for (const [name, key] of extraKeys) {
                const raw = window.localStorage.getItem(key);
                if (raw) {
                    try {
                        profile[name] = JSON.parse(raw);
                    } catch {
                        /* skip malformed */
                    }
                }
            }
            return profile;
        } catch {
            return null;
        }
    };

    /** EXPORT the settings profile as a JSON file ("no settings
     *  export/import — no profile portability"). Covers the settings
     *  blob + the sibling stores (appearance, collab, focus, custom
     *  shortcuts, code theme) — never secrets. */
    const handleExportProfile = () => {
        const profile = buildSettingsProfile();
        if (!profile) {
            toast({title: "Export failed", variant: "destructive"});
            return;
        }
        const blob = new Blob([JSON.stringify(profile, null, 2)], {type: "application/json"});
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `praxam-settings-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        toast({title: "Settings profile exported", variant: "success"});
    };

    /** The shared outcome of loading one settings-profile JSON text
     *  into the draft. */
    type ProfileImportOutcome =
        | {Status: "Loaded"; Extras: number}
        | {Status: "NotAProfile"}
        | {Status: "NotJson"};

    /** Validate one settings-profile JSON text and merge it into the
     *  DRAFT (Save applies it) — the ONE validation + merge flow BOTH
     *  the file IMPORT and the gist PULL call (never duplicated): the
     *  settings blob patches the draft, the sibling stores are written
     *  straight to localStorage. */
    const applyImportedProfileText = (text: string): ProfileImportOutcome => {
        let parsed: {kind?: string; settings?: Settings};
        try {
            parsed = JSON.parse(text) as {kind?: string; settings?: Settings};
        } catch {
            return {Status: "NotJson"};
        }
        if (parsed?.kind !== "praxam-settings-profile" || !parsed.settings || typeof parsed.settings !== "object") {
            return {Status: "NotAProfile"};
        }
        setDraft((prev) => ({...prev, ...parsed.settings}));
        const siblings: Array<[string, string]> = [
            ["customShortcuts", `${STORAGE_PREFIX}-custom-shortcuts`],
            ["collab", `${STORAGE_PREFIX}.collab`],
            ["focus", `${STORAGE_PREFIX}.focus-settings`],
            ["codeTheme", `${STORAGE_PREFIX}.code-theme`],
            ["appearance", `${STORAGE_PREFIX}.appearance`],
        ];
        let extras = 0;
        for (const [name, key] of siblings) {
            const value = (parsed as unknown as Record<string, unknown>)[name];
            if (value && typeof value === "object") {
                try {
                    window.localStorage.setItem(key, JSON.stringify(value));
                    extras++;
                } catch { /* quota */
                }
            }
        }
        return {Status: "Loaded", Extras: extras};
    };

    /** IMPORT a settings profile JSON (the twin of handleExportProfile).
     *  Validates the shape, merges into the DRAFT (Save applies it). */
    const handleImportProfile = async (e: React.ChangeEvent<HTMLInputElement>) => {
        e.target.value = "";
        const file = (e.target.files ?? [])[0];
        if (!file) return;
        let text: string;
        try {
            text = await file.text();
        } catch {
            toast({title: "Import failed", description: "The file could not be read.", variant: "destructive"});
            return;
        }
        const outcome = applyImportedProfileText(text);
        if (outcome.Status === "NotJson") {
            toast({title: "Import failed", description: "The file is not valid JSON.", variant: "destructive"});
            return;
        }
        if (outcome.Status === "NotAProfile") {
            toast({title: "Not a Praxam settings profile", variant: "destructive"});
            return;
        }
        toast({
            title: "Settings profile loaded",
            description: "The draft now carries the imported settings — Save applies them." + (outcome.Extras > 0 ? ` ${outcome.Extras} companion store(s) restored.` : ""),
            variant: "success",
        });
    };

    /* CLOUD SYNC (GitHub Gist) — the encrypted settings-profile travel:
     * the draft is sealed with PBKDF2(passphrase) → AES-256-GCM and
     * pushed to a SECRET gist on the user's OWN GitHub account; a pull
     * on any machine decrypts it and merges it back into the draft. The
     * token and the passphrase are SESSION-ONLY (component state, never
     * localStorage, cleared whenever the dialog closes); only the gist
     * id + last revision are remembered, so future pulls on this
     * machine are one click. */
    const [gistToken, setGistToken] = React.useState("");
    const [gistPassphrase, setGistPassphrase] = React.useState("");
    const [gistId, setGistId] = React.useState<string>(() => {
        if (typeof window === "undefined") return "";
        try {
            return window.localStorage.getItem(`${STORAGE_PREFIX}.gist-sync.id`) ?? "";
        } catch {
            return "";
        }
    });
    const [gistSyncBusy, setGistSyncBusy] = React.useState(false);
    const [gistSyncStatus, setGistSyncStatus] = React.useState<{Ok: boolean; Text: string} | null>(null);

    // Clear the sensitive gist credentials on EVERY close path — the
    // `open` prop flips false whether the dialog was dismissed by Esc,
    // the backdrop, Cancel or Save (the footer buttons call the prop
    // directly, so wrapping Dialog's onOpenChange alone would miss
    // them); this effect is the one hook that sees them all. The
    // open-gated wrapper's unmount discards the state anyway.
    React.useEffect(() => {
        if (!open) {
            setGistToken("");
            setGistPassphrase("");
            setGistSyncStatus(null);
        }
    }, [open]);

    /** PUSH the current draft — the exact export payload — to the
     *  gist: serialize → encrypt → create-or-update the secret gist,
     *  remember gist id + revision in localStorage, report in the
     *  inline status line. */
    const handleGistPush = async () => {
        const token = gistToken.trim();
        if (!token) {
            setGistSyncStatus({Ok: false, Text: "Enter your GitHub token (gist scope) first."});
            return;
        }
        if (!gistPassphrase) {
            setGistSyncStatus({Ok: false, Text: "Enter the passphrase to encrypt the profile with."});
            return;
        }
        setGistSyncBusy(true);
        try {
            const profile = buildSettingsProfile();
            if (!profile) throw new Error("Could not serialize the current settings draft.");
            const envelope = await EncryptProfilePayload(JSON.stringify(profile, null, 2), gistPassphrase);
            const pushed = await PushProfileToGist(token, gistId.trim() || null, GIST_PROFILE_FILE_NAME, envelope);
            // Remember the gist id + revision — the next pull on this
            // machine becomes one click.
            setGistId(pushed.GistId);
            try {
                window.localStorage.setItem(`${STORAGE_PREFIX}.gist-sync.id`, pushed.GistId);
                window.localStorage.setItem(`${STORAGE_PREFIX}.gist-sync.revision`, pushed.Revision);
            } catch { /* quota — session-only memory */
            }
            setGistSyncStatus({Ok: true, Text: `Pushed — gist ${pushed.GistId} (revision ${pushed.Revision || "n/a"}).`});
        } catch (err) {
            setGistSyncStatus({Ok: false, Text: err instanceof Error ? err.message : String(err)});
        } finally {
            setGistSyncBusy(false);
        }
    };

    /** PULL the profile back: fetch the envelope from the gist, decrypt
     *  it with the passphrase, then run the SAME validation + merge
     *  flow the file import uses (applyImportedProfileText). */
    const handleGistPull = async () => {
        const token = gistToken.trim();
        const id = gistId.trim();
        if (!token) {
            setGistSyncStatus({Ok: false, Text: "Enter your GitHub token (gist scope) first."});
            return;
        }
        if (!gistPassphrase) {
            setGistSyncStatus({Ok: false, Text: "Enter the passphrase the profile was encrypted with."});
            return;
        }
        if (!id) {
            setGistSyncStatus({Ok: false, Text: "Enter the gist id (auto-filled after a push on this machine)."});
            return;
        }
        setGistSyncBusy(true);
        try {
            const envelope = await PullProfileEnvelope(id, token);
            const text = await DecryptProfilePayload(envelope, gistPassphrase);
            const outcome = applyImportedProfileText(text);
            if (outcome.Status !== "Loaded") {
                throw new Error("The gist does not hold a valid Praxam settings profile.");
            }
            setGistSyncStatus({Ok: true, Text: "Pulled — profile loaded into the draft (Save applies it)."});
        } catch (err) {
            setGistSyncStatus({Ok: false, Text: err instanceof Error ? err.message : String(err)});
        } finally {
            setGistSyncBusy(false);
        }
    };

    // Search filtering: case-insensitive match against the setting's
    // label AND hint. Empty query → empty results (the tabbed view is
    // shown instead).
    // results are additionally DEDUPLICATED per
    // (tab + ROW TARGET): the rowId (when an alias carries one) is the
    // physical row — two alias entries pointing at the SAME row (the
    // "Chime volume" slider lives INSIDE the "Play a chime…" row)
    // collapse to ONE hit, and two rows sharing one Settings key
    // (per-language overrides, the capture kinds…) also collapse —
    // "there are repetitions during the settings search; i searched for
    // example for hints, i found play a chime when a run finishes
    // twice". The row-target key also keeps the React list keys unique.
    const searchResults = React.useMemo(() => {
        const q = search.trim().toLowerCase();
        if (!q) return [];
        const seen = new Set<string>();
        return SETTINGS_INDEX.filter((e) => {
            // SCOPED SEARCH — the active tab only, when toggled.
            if (searchScoped && e.tab !== tab) return false;
            const inLabel = e.label.toLowerCase().includes(q);
            const inHint = e.hint ? e.hint.toLowerCase().includes(q) : false;
            if (!inLabel && !inHint) return false;
            const dedupeKey = `${e.tab}::${e.rowId ?? e.key}`;
            if (seen.has(dedupeKey)) return false;
            seen.add(dedupeKey);
            return true;
        });
    }, [search, searchScoped, tab]);

    /** Jump from a search result to the setting's tab + briefly
     *  highlight the row. The highlight's 2 s countdown starts only
     *  when the ROW IS ACTUALLY MOUNTED — the tab swap can take a beat
     *  (a lazily-mounted tab chunk on a cold load), and the old
     *  click-time timer used to expire while the row was still mounting,
     *  so the ring flashed for a few milliseconds or never painted at
     *  all (the search "jump lands but nothing highlights" flake). The
     *  row is polled for up to 2 s; the first sighting scrolls it into
     *  view and arms the real 2 s clear. */
    const jumpToSetting = (entry: SettingIndexEntry) => {
        // Only ONE poll may be live — drop the previous jump's before
        // arming this one (its not-found expiry would otherwise wipe the
        // highlight this jump just set).
        if (jumpPollRef.current !== null) {
            window.clearInterval(jumpPollRef.current);
            jumpPollRef.current = null;
        }
        setTab(entry.tab);
        setSearch("");
        // Highlight by the row's DOM id (entry.rowId ?? entry.key) so
        // ALIAS entries highlight their real target row even when the
        // entry's label differs from the row's label ("Chime volume"
        // lives inside the "Play a chime…" row).
        setHighlightedRowId(entry.rowId ?? entry.key);
        const rowDomId = `setting-row-${entry.rowId ?? entry.key}`;
        const startedAt = Date.now();
        const poll = window.setInterval(() => {
            const el = document.getElementById(rowDomId);
            if (!el && Date.now() - startedAt < 2000) return; // still mounting
            window.clearInterval(poll);
            if (jumpPollRef.current === poll) jumpPollRef.current = null;
            if (el) {
                el.scrollIntoView({block: "center", behavior: "smooth"});
                // The row is VISIBLE now — its full 2 s ring starts here.
                window.setTimeout(() => setHighlightedRowId(null), 2000);
            } else {
                // Never mounted (renamed/removed row) — drop the flag so a
                // later jump isn't blocked by a stale id.
                setHighlightedRowId(null);
            }
        }, 80);
        jumpPollRef.current = poll;
    };

    // Project settings: "Save as project settings" persists the current
    // draft to <project-root>/.praxam/settings.json via the page's
    // callback. We pass a snapshot of the draft (a plain object).
    const handleSaveProjectSettings = async () => {
        if (!onSaveProjectSettings) return;
        try {
            await onSaveProjectSettings(draft as Partial<Settings>);
            toast({
                title: "Project settings saved",
                description: "Saved to .praxam/settings.json in the active project root.",
                variant: "success",
            });
        } catch (err) {
            toast({
                title: "Failed to save project settings",
                description: err instanceof Error ? err.message : String(err),
                variant: "destructive",
            });
        }
    };

    /**: the profile buttons used to call only
     * `setDraft(next)` + `saveSettings(next)` — which writes the
     * BROWSER-LOCAL store. But since /45 the live settings are
     * `{...localSettings,...projectOverrides }` — the.praxam/
     * settings.json OVERRIDES shadow the local store, so the profile's
     * patch never reached the app until the project file happened to be
     * updated. Applying a profile now runs the EXACT flow the plain Save
     * button uses: patch the draft, save locally, broadcast
     * `praxam:settings-saved` (settings-reactive readers refresh live),
     * and MIRROR the patched settings into.praxam/settings.json so the
     * project source carries the same values. The dialog stays open so
     * the user can see the toggles flip. */
    const applyProfile = React.useCallback(
        (profileName: string, patch: Partial<Settings>) => {
            const next: Settings = {...draft, ...patch};
            setDraft(next);
            saveSettings(next);
            try {
                window.dispatchEvent(new CustomEvent("praxam:settings-saved"));
            } catch {
                /* non-DOM env — ignore */
            }
            if (mirrorProjectSettings) {
                void mirrorProjectSettings(next as Partial<Settings>)
                    .then((ok) => {
                        toast({
                            title: ok
                                ? `${profileName} profile applied — saved locally and to the project`
                                : `${profileName} profile applied (saved locally)`,
                            description: ok
                                ? "The settings it lists are patched and saved; everything else kept its value. .praxam/settings.json now carries the same profile so it is the live source for this project."
                                : ".praxam/settings.json could not be written (read-only project folder?) — the profile still applies in this browser.",
                            variant: "success",
                        });
                    })
                    .catch(() => {
                        toast({
                            title: `${profileName} profile applied (saved locally)`,
                            description: ".praxam/settings.json could not be written — the profile still applies in this browser.",
                            variant: "warning" as const,
                        });
                    });
            } else {
                toast({
                    title: `${profileName} profile applied`,
                    description: "The settings it lists are patched and saved immediately; everything else kept its value.",
                    variant: "success",
                });
            }
        },
        [draft, mirrorProjectSettings, toast]
    );

    const handleClearProjectSettings = async () => {
        if (!onClearProjectSettings) return;
        try {
            await onClearProjectSettings();
            toast({
                title: "Project settings cleared",
                description: "Removed .praxam/settings.json — global settings now in effect.",
                variant: "success",
            });
        } catch (err) {
            toast({
                title: "Failed to clear project settings",
                description: err instanceof Error ? err.message : String(err),
                variant: "destructive",
            });
        }
    };

    const handleResetProjectKey = async (key: keyof Settings) => {
        if (!onResetProjectKey) return;
        try {
            await onResetProjectKey(key);
            // After removing the override, the effective value reverts to the
            // global one — re-seed the draft so the UI reflects that.
            setDraft((prev) => ({...prev, [key]: loadSettings()[key]}));
        } catch (err) {
            toast({
                title: "Failed to reset project override",
                description: err instanceof Error ? err.message : String(err),
                variant: "destructive",
            });
        }
    };


    /* ─── the merged LANGUAGES + FORMATTING structure ──────────────
   * One block per non-Python formattable language, rendered at the
   * bottom of the Formatting tab: the language identity first (title,
   * one-line intro, detected runtime + green/gray dot — exactly the
   * Languages tab row), then every option that applies to it: its
   * indent width, its format-on-save mode, and the language-specific
   * passes. The old flat 20-row wall + the two full-width per-language
   * grids + the conventions card are all absorbed here — same settings
   * keys, new per-language dividers and headers. */
    const pythonEnvOk = discoveredEnvs.length > 0;

    interface LangFormatBlock {
        kind: string;
        title: string;
        /** runtime language id — kinds with an interpreter get the
         *  version chip + green/gray dot; doc kinds pass null. */
        language?: string;
        intro: string;
        conventions: string;
        /** language-specific SettingRows (moved verbatim from the old
         *  flat list into THIS language's block). */
        extra?: React.ReactNode;
    }

    const LANG_FORMAT_BLOCKS: LangFormatBlock[] = [
        {
            kind: "markdown",
            title: "Markdown",
            intro: "Lightweight prose + docs markup — renders GitHub-grade in the preview, formats offline with tables, lists and code fences untouched.",
            conventions: "table alignment (padded pipe cells), blank line before headings, list re-indent + bullet-marker normalization; fenced code blocks stay verbatim.",
            extra: (
                <>
                    <SettingRow
                        icon={<Table className="size-3.5"/>}
                        label="Align Markdown tables"
                        hint="Auto-format Markdown pads every pipe-table cell so all the | line up, and re-dashes the separator row to the padded widths."
                    >
                        <Switch
                            checked={draft.formatMarkdownTables}
                            onCheckedChange={(v) => update("formatMarkdownTables", v)}
                        />
                    </SettingRow>
                    <SettingRow
                        icon={<ArrowUpFromLine className="size-3.5"/>}
                        label="Blank line before Markdown headings"
                        hint="Auto-format keeps exactly one blank line before every ATX heading (# / ## / …) — consistent section breaks. Fenced code blocks are never touched."
                    >
                        <Switch
                            checked={draft.formatMarkdownHeadingSpace !== false}
                            onCheckedChange={(v) => update("formatMarkdownHeadingSpace", v)}
                        />
                    </SettingRow>
                    <SettingRow
                        icon={<ListTree className="size-3.5"/>}
                        label="Markdown bullet marker on format"
                        hint="Auto-format Markdown normalizes the bullet marker of every list item — * item becomes - item (the CommonMark default) or the reverse. Emphasis (*text*) and horizontal rules are never touched, and fenced code blocks stay verbatim."
                    >
                        <Select
                            value={draft.formatMarkdownBulletChar ?? "-"}
                            onValueChange={(v) =>
                                update("formatMarkdownBulletChar", v as "-" | "*")
                            }
                        >
                            <SelectTrigger className="h-8 w-28 text-xs" aria-label="Markdown bullet marker on format">
                                <SelectValue/>
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="-" className="text-xs">- (dash)</SelectItem>
                                <SelectItem value="*" className="text-xs">* (asterisk)</SelectItem>
                            </SelectContent>
                        </Select>
                    </SettingRow>
                    {/* ── the PREVIEW reading width — the answer is now YES: this control
sizes the rendered document's prose column (the classic
md preview capped at one fixed width). */}
                    <SettingRow
                        icon={<WrapText className="size-3.5"/>}
                        label="Markdown preview reading width"
                        hint="The rendered document's prose column: Narrow ≈ 42rem, Medium ≈ 48rem (the classic look), Wide ≈ 56rem, Full uses the whole preview pane. Also applies to the Markdown studio's preview side. The column ruler (Editor tab) draws over the preview at its configured column."
                    >
                        <Select
                            value={draft.mdPreviewWidth ?? "medium"}
                            onValueChange={(v) =>
                                update("mdPreviewWidth", v as "narrow" | "medium" | "wide" | "full")
                            }
                        >
                            <SelectTrigger className="h-8 w-32 text-xs" aria-label="Markdown preview reading width">
                                <SelectValue/>
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="narrow" className="text-xs">Narrow (42rem)</SelectItem>
                                <SelectItem value="medium" className="text-xs">Medium (48rem)</SelectItem>
                                <SelectItem value="wide" className="text-xs">Wide (56rem)</SelectItem>
                                <SelectItem value="full" className="text-xs">Full pane</SelectItem>
                            </SelectContent>
                        </Select>
                    </SettingRow>
                </>
            ),
        },
        {
            kind: "html",
            title: "HTML",
            intro: "The markup language of the web — sandboxed Preview / Source / Split views, live editing, offline beautify with raw regions untouched.",
            conventions: "one line per block element, attribute quoting + optional long-attribute wrapping, tag-name lowercasing; script/pre/style/textarea contents stay frozen.",
            extra: (
                <>
                    <SettingRow
                        icon={<FileCode2 className="size-3.5"/>}
                        label="HTML: lowercase tag names on format"
                        hint="Auto-format HTML / XML lowercases the tag and attribute NAMES — DIV CLASS='x' becomes div class='x' — while quoted values stay verbatim and camel-case SVG attributes (viewBox …) keep their case."
                    >
                        <Switch
                            checked={draft.formatHtmlLowercaseTags !== false}
                            onCheckedChange={(v) => update("formatHtmlLowercaseTags", v)}
                        />
                    </SettingRow>
                    <SettingRow
                        icon={<FileCode2 className="size-3.5"/>}
                        label="HTML: attribute quotes on format"
                        hint='Auto-format HTML / XML normalizes attribute quoting — attr=&apos;v&apos; becomes attr="v" when the value contains no double quote. Script / pre / style / textarea contents are never touched.'
                    >
                        <Select
                            value={draft.formatHtmlAttrQuotes ?? "keep"}
                            onValueChange={(v) =>
                                update("formatHtmlAttrQuotes", v as "keep" | "double")
                            }
                        >
                            <SelectTrigger className="h-8 w-28 text-xs" aria-label="HTML attribute quotes on format">
                                <SelectValue/>
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="keep" className="text-xs">Keep as typed</SelectItem>
                                <SelectItem value="double" className="text-xs">' → " (double)</SelectItem>
                            </SelectContent>
                        </Select>
                    </SettingRow>
                    <SettingRow
                        icon={<Wand2 className="size-3.5"/>}
                        label="HTML: wrap long attribute lists"
                        hint="Auto-format HTML / XML breaks a tag onto indented attribute lines when the whole tag exceeds the column budget below. Off keeps one-line tags on one line."
                    >
                        <div className="flex items-center gap-2">
                            <Switch
                                checked={draft.formatHtmlWrapAttrs === true}
                                onCheckedChange={(v) => update("formatHtmlWrapAttrs", v)}
                            />
                            <Select
                                value={String(draft.formatHtmlWrapAtCols ?? 100)}
                                onValueChange={(v) => update("formatHtmlWrapAtCols", parseInt(v, 10))}
                                disabled={draft.formatHtmlWrapAttrs !== true}
                            >
                                <SelectTrigger className="h-8 w-24 text-xs" aria-label="HTML attribute wrap column">
                                    <SelectValue/>
                                </SelectTrigger>
                                <SelectContent>
                                    <SelectItem value="80" className="text-xs">80 cols</SelectItem>
                                    <SelectItem value="100" className="text-xs">100 cols</SelectItem>
                                    <SelectItem value="120" className="text-xs">120 cols</SelectItem>
                                </SelectContent>
                            </Select>
                        </div>
                    </SettingRow>
                </>
            ),
        },
        {
            kind: "toml",
            title: "TOML",
            intro: "Tom's Obvious, Minimal Language — the pyproject-style config format; formats offline with aligned key columns and normalized arrays.",
            conventions: "aligned key column (`=` lines up), blank line before each [table], normalized multiline-array indentation.",
            extra: (
                <SettingRow
                    icon={<Equal className="size-3.5"/>}
                    label="Align TOML key column"
                    hint="Auto-format TOML pads the key column inside each run of `key = value` lines so every = lines up — the tidy pyproject-style layout."
                >
                    <Switch
                        checked={draft.formatTomlAlignEquals}
                        onCheckedChange={(v) => update("formatTomlAlignEquals", v)}
                    />
                </SettingRow>
            ),
        },
        {
            kind: "json",
            title: "JSON",
            intro: "The config / data interchange format — tree ⇄ text inspector with live validation, JSONPath queries and offline re-stringify.",
            conventions: "re-stringified at the configured indent width (indenting IS formatting — no separate indent twin), optional key sorting, minified single-line files expanded.",
            extra: (
                <SettingRow
                    icon={<Braces className="size-3.5"/>}
                    label="Sort JSON object keys on format"
                    hint="Auto-format JSON re-stringifies with keys in sorted order — deterministic diffs for config files that don't care about key order. Off keeps the authored order."
                >
                    <Switch
                        checked={draft.formatJsonSortKeys === true}
                        onCheckedChange={(v) => update("formatJsonSortKeys", v)}
                    />
                </SettingRow>
            ),
        },
        {
            kind: "yaml",
            title: "YAML",
            intro: "Human-friendly configuration — validation banner, form editor awareness, block scalars (| and >) stay byte-for-byte through formatting.",
            conventions: "indentation snapped to the configured unit (tabs are invalid YAML — the indent-style conversion skips it), block scalars untouched.",
        },
        {
            kind: "css",
            title: "CSS",
            intro: "Stylesheets (also SCSS / LESS shapes) — live split preview with HTML, offline beautifier with one declaration per line.",
            conventions: "one declaration per line, nested blocks at the configured indent.",
            extra: (
                <SettingRow
                    icon={<PaletteIcon className="size-3.5"/>}
                    label="CSS: one declaration per line"
                    hint="Auto-format CSS / SCSS / LESS splits multi-declaration blocks (a{b:c;d:e}) so every declaration sits on its own indented line."
                >
                    <Switch
                        checked={draft.formatCssOneDeclPerLine !== false}
                        onCheckedChange={(v) => update("formatCssOneDeclPerLine", v)}
                    />
                </SettingRow>
            ),
        },
        {
            kind: "sql",
            title: "SQL",
            intro: "Structured Query Language — schema view for DDL, SQLite workbench for databases, clause re-indent + keyword casing offline.",
            conventions: "clauses on their own lines, continuation and subqueries indented, strings untouched; keyword case per the option below.",
            extra: (
                <SettingRow
                    icon={<Wand2 className="size-3.5"/>}
                    label="SQL keyword case on format"
                    hint="Auto-format rewrites the casing of the major SQL keywords (SELECT / FROM / WHERE …) — upper, lower, or keep the author's case. Identifiers and strings are never touched."
                >
                    <Select
                        value={draft.formatSqlKeywordCase ?? (draft.formatSqlUppercaseKeywords ? "upper" : "keep")}
                        onValueChange={(v) =>
                            update("formatSqlKeywordCase", v as "keep" | "upper" | "lower")
                        }
                    >
                        <SelectTrigger className="h-8 w-32 text-xs" aria-label="SQL keyword case on format">
                            <SelectValue/>
                        </SelectTrigger>
                        <SelectContent>
                            <SelectItem value="keep" className="text-xs">Keep As Typed</SelectItem>
                            <SelectItem value="upper" className="text-xs">UPPERCASE</SelectItem>
                            <SelectItem value="lower" className="text-xs">lowercase</SelectItem>
                        </SelectContent>
                    </Select>
                </SettingRow>
            ),
        },
        {
            kind: "javascript",
            title: "JavaScript",
            language: "javascript",
            intro: LANGUAGE_INTROS.javascript,
            conventions: "brace re-indent + operator spacing + optional quote normalization ('x' → \"x\"). Template literals, strings, comments and regex stay frozen.",
            extra: (
                <>
                    <SettingRow
                        icon={<Braces className="size-3.5"/>}
                        label="JS / TS operator spacing"
                        hint="The JavaScript / TypeScript beautify pass normalizes spaces around operators, commas and object-literal colons (calls stay tight: f(x), not f (x)). Turn off for indent-only."
                    >
                        <Switch
                            checked={draft.formatJsOperatorSpacing !== false}
                            onCheckedChange={(v) => update("formatJsOperatorSpacing", v)}
                        />
                    </SettingRow>
                    <SettingRow
                        icon={<Braces className="size-3.5"/>}
                        label="JS / TS bracket spacing"
                        hint="Auto-format pads object-literal braces — { a: 1 } (Prettier's bracketSpacing, ON by default) or the tight {a: 1}. Code blocks and arrays stay tight either way."
                    >
                        <Switch
                            checked={draft.formatJsBracketSpacing !== false}
                            onCheckedChange={(v) => update("formatJsBracketSpacing", v)}
                        />
                    </SettingRow>
                    <SettingRow
                        icon={<Braces className="size-3.5"/>}
                        label="JS / TS quote style on format"
                        hint={`Auto-format normalizes string-literal quotes for .js / .ts / .jsx / .tsx — 'x' → "x" (Prettier's default, ON by default) or the reverse, applied ONLY when the body needs no re-escaping. Template literals, comments and regex always stay untouched.`}
                    >
                        <Select
                            value={draft.formatJsQuoteStyle ?? "double"}
                            onValueChange={(v) =>
                                update("formatJsQuoteStyle", v as "keep" | "double" | "single")
                            }
                        >
                            <SelectTrigger className="h-8 w-28 text-xs" aria-label="JS / TS quote style on format">
                                <SelectValue/>
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="keep" className="text-xs">Keep as typed</SelectItem>
                                <SelectItem value="double" className="text-xs">' → " (double)</SelectItem>
                                <SelectItem value="single" className="text-xs">" → ' (single)</SelectItem>
                            </SelectContent>
                        </Select>
                    </SettingRow>
                </>
            ),
        },
        {
            kind: "typescript",
            title: "TypeScript",
            language: "typescript",
            intro: LANGUAGE_INTROS.typescript,
            conventions: "the same brace re-indent + operator spacing + quote normalization as JavaScript — types and generics ride along frozen.",
            extra: (
                <>
                    <SettingRow
                        icon={<Braces className="size-3.5"/>}
                        label="JS / TS operator spacing"
                        hint="The JavaScript / TypeScript beautify pass normalizes spaces around operators, commas and object-literal colons (calls stay tight: f(x), not f (x)). Turn off for indent-only."
                    >
                        <Switch
                            checked={draft.formatJsOperatorSpacing !== false}
                            onCheckedChange={(v) => update("formatJsOperatorSpacing", v)}
                        />
                    </SettingRow>
                    <SettingRow
                        icon={<Braces className="size-3.5"/>}
                        label="JS / TS bracket spacing"
                        hint="Auto-format pads object-literal braces — { a: 1 } (Prettier's bracketSpacing, ON by default) or the tight {a: 1}. Code blocks and arrays stay tight either way."
                    >
                        <Switch
                            checked={draft.formatJsBracketSpacing !== false}
                            onCheckedChange={(v) => update("formatJsBracketSpacing", v)}
                        />
                    </SettingRow>
                    <SettingRow
                        icon={<Braces className="size-3.5"/>}
                        label="JS / TS quote style on format"
                        hint={`Auto-format normalizes string-literal quotes for .js / .ts / .jsx / .tsx — 'x' → "x" (Prettier's default, ON by default) or the reverse, applied ONLY when the body needs no re-escaping. Template literals, comments and regex always stay untouched.`}
                    >
                        <Select
                            value={draft.formatJsQuoteStyle ?? "double"}
                            onValueChange={(v) =>
                                update("formatJsQuoteStyle", v as "keep" | "double" | "single")
                            }
                        >
                            <SelectTrigger className="h-8 w-28 text-xs" aria-label="JS / TS quote style on format">
                                <SelectValue/>
                            </SelectTrigger>
                            <SelectContent>
                                <SelectItem value="keep" className="text-xs">Keep as typed</SelectItem>
                                <SelectItem value="double" className="text-xs">' → " (double)</SelectItem>
                                <SelectItem value="single" className="text-xs">" → ' (single)</SelectItem>
                            </SelectContent>
                        </Select>
                    </SettingRow>
                </>
            ),
        },
        {
            kind: "matlab",
            title: "MATLAB",
            language: "matlab",
            intro: LANGUAGE_INTROS.matlab,
            conventions: "keyword-block re-indent (else / elseif / case at the opener's level, classdef / properties nesting, … continuations) + transpose-aware spacing.",
            extra: (
                <SettingRow
                    icon={<Braces className="size-3.5"/>}
                    label="MATLAB operator spacing"
                    hint="The MATLAB Auto-format spacing pass (commas, keywords). Auto-indent never touches spacing."
                >
                    <Switch
                        checked={draft.formatMatlabOperatorSpacing !== false}
                        onCheckedChange={(v) => update("formatMatlabOperatorSpacing", v)}
                    />
                </SettingRow>
            ),
        },
        {
            kind: "java",
            title: "Java",
            language: "java",
            intro: LANGUAGE_INTROS.java,
            conventions: "brace re-indent + spacing; generics untouched.",
        },
        {
            kind: "c",
            title: "C",
            language: "c",
            intro: LANGUAGE_INTROS.c,
            conventions: "brace re-indent + spacing; preprocessor lines untouched.",
        },
        {
            kind: "cpp",
            title: "C++",
            language: "cpp",
            intro: LANGUAGE_INTROS.cpp,
            conventions: "brace re-indent + spacing; generics and preprocessor lines untouched.",
        },
        {
            kind: "r",
            title: "R",
            language: "r",
            intro: LANGUAGE_INTROS.r,
            conventions: "re-indent only — braces drive the layout; spacing is left to the author.",
        },
        {
            kind: "shell",
            title: "Shell",
            language: "shell",
            intro: LANGUAGE_INTROS.shell,
            conventions: "if / then / fi, case / esac and heredoc bodies frozen while the block structure re-indents.",
        },
        {
            kind: "ruby",
            title: "Ruby",
            language: "ruby",
            intro: LANGUAGE_INTROS.ruby,
            conventions: "end-block + trailing do re-indent; strings frozen.",
        },
        {
            kind: "php",
            title: "PHP",
            language: "php",
            intro: LANGUAGE_INTROS.php,
            conventions: "brace-driven re-indent; heredocs frozen.",
        },
        {
            kind: "go",
            title: "Go",
            language: "go",
            intro: LANGUAGE_INTROS.go,
            conventions: "brace-driven re-indent; raw strings stay frozen.",
        },
        {
            kind: "lua",
            title: "Lua",
            language: "lua",
            intro: LANGUAGE_INTROS.lua,
            conventions: "function / if…then / for…do / repeat…until re-indent; one-line blocks stay level.",
        },
        {
            kind: "perl",
            title: "Perl",
            language: "perl",
            intro: LANGUAGE_INTROS.perl,
            conventions: "brace re-indent; # comments stay byte-for-byte.",
        },
        {
            kind: "rust",
            title: "Rust",
            language: "rust",
            intro: LANGUAGE_INTROS.rust,
            conventions: "brace-driven re-indent; lifetimes and strings untouched.",
        },
        {
            kind: "julia",
            title: "Julia",
            language: "julia",
            intro: LANGUAGE_INTROS.julia,
            conventions: "function / struct / module / try re-indent; triple-quoted strings frozen.",
        },
        {
            kind: "kotlin",
            title: "Kotlin",
            language: "kotlin",
            intro: LANGUAGE_INTROS.kotlin,
            conventions: "brace re-indent; backtick identifiers stay identifiers.",
        },
        {
            kind: "swift",
            title: "Swift",
            language: "swift",
            intro: LANGUAGE_INTROS.swift,
            conventions: "brace re-indent with strings and comments frozen.",
        },
        {
            kind: "powershell",
            title: "PowerShell",
            language: "powershell",
            intro: LANGUAGE_INTROS.powershell,
            conventions: "brace + parenthesized block re-indent; # comments and here-strings frozen.",
        },
        {
            kind: "batch",
            title: "Batch",
            language: "batch",
            intro: LANGUAGE_INTROS.batch,
            conventions: "( … ) block re-indent, :labels pinned to column 0, REM / :: lines frozen.",
        },
        {
            kind: "zig",
            title: "Zig",
            language: "zig",
            intro: LANGUAGE_INTROS.zig,
            conventions: "brace-driven re-indent; // comments and strings untouched.",
        },
        {
            kind: "dart",
            title: "Dart",
            language: "dart",
            intro: LANGUAGE_INTROS.dart,
            conventions: "brace-driven re-indent; strings and comments untouched.",
        },
        {
            kind: "groovy",
            title: "Groovy",
            language: "groovy",
            intro: LANGUAGE_INTROS.groovy,
            conventions: "brace-driven re-indent; strings and comments untouched.",
        },
        {
            kind: "scala",
            title: "Scala",
            language: "scala",
            intro: LANGUAGE_INTROS.scala,
            conventions: "brace-driven re-indent; strings and comments untouched.",
        },
        {
            kind: "elixir",
            title: "Elixir",
            language: "elixir",
            intro: LANGUAGE_INTROS.elixir,
            conventions: "do…end re-indent (def / if / case open, end closes, peers at the opener's level); heredocs byte-for-byte.",
        },
        {
            kind: "haskell",
            title: "Haskell",
            language: "haskell",
            intro: LANGUAGE_INTROS.haskell,
            conventions: "indent-grid normalization — layout-sensitive, so leading whitespace rounds to whole multiples of the width; the authored structure is preserved.",
        },
        {
            kind: "erlang",
            title: "Erlang",
            language: "erlang",
            intro: LANGUAGE_INTROS.erlang,
            conventions: "arrow-clause re-indent — a trailing -> opens one level, leading end / after / catch / else dedents, a clause-ending period resets to column 0; % comments verbatim.",
        },
        {
            kind: "clojure",
            title: "Clojure",
            language: "clojure",
            intro: LANGUAGE_INTROS.clojure,
            conventions: "bracket-form re-indent — every ( ) [ ] { } form opens one level; ; comments and strings byte-for-byte.",
        },
        {
            kind: "ocaml",
            title: "OCaml",
            language: "ocaml",
            intro: LANGUAGE_INTROS.ocaml,
            conventions: "indent-grid normalization — layout-sensitive, leading whitespace rounds to whole multiples of the width.",
        },
        {
            kind: "fsharp",
            title: "F#",
            language: "fsharp",
            intro: LANGUAGE_INTROS.fsharp,
            conventions: "indent-grid normalization — layout-sensitive, leading whitespace rounds to whole multiples of the width.",
        },
        {
            kind: "graphql",
            title: "GraphQL",
            language: "graphql",
            intro: LANGUAGE_INTROS.graphql,
            conventions: "brace re-indent with # comments — type / query / mutation blocks align by their braces; arguments and enum members indent one level under their parent.",
        },
    ];
    /* ─── SECTION JUMP BAR targets (replaces the A–Z letter
* strip): the bar is DOM-DRIVEN — it reads the ACTIVE tab's
* top-level <section> headings at runtime (rebuildSections below),
* so every tab (Editor, Formatting, Python, …) automatically gets
* a jump chip per section header (“Formatting — all languages”,
* “Language runtimes — installed & detected”, “Python”, “Java”, …)
* with no per-tab hand-written list. The old strip keyed on the
* FIRST LETTER of each language — near-useless chips like B C D E
* F G … — and only existed on the Formatting tab. */
    return (
        <SettingsRowContext.Provider
            value={{
                highlightedRowId,
                overriddenKeys,
                // Label → row id / Settings key — the same reverse
                // lookups the shared SettingRow needs (the collab +
                // focus tab rows resolve through HERE too, since they
                // render inside this provider).
                rowIdFor: (label) => LABEL_TO_ROW_ID.get(label),
                keyFor: (label) => LABEL_TO_KEY.get(label),
            }}
        >
            <Dialog open={open} onOpenChange={onOpenChange}>
                {/* data-redact="block" — the collaboration DOM mirror (app
                    scope) strips this subtree from every frame: a settings
                    page open during a share never streams to guests. */}
                <DialogContent
                    data-redact="block"
                    className="sm:max-w-7xl w-[calc(100vw-2rem)] max-h-[85vh] flex flex-col overflow-hidden overflow-y-hidden overflow-x-hidden gap-0 p-0">
                    {/* ── FIXED TOP — title + source badges + search. The dialog is a flex column:
header/search strip → tab strip → scrollable content →
pinned footer. Only the middle region scrolls. */}
                    <div className="shrink-0 px-6 pt-5 pb-2.5 space-y-2.5">
                        <DialogHeader>
                            <DialogTitle className="flex items-center gap-2">
                                <SettingsIcon className="size-4 text-emerald-500"/>
                                Settings
                                {/* the persistent settings-source badge — ONE badge carries the
                whole story: WHERE the settings load from and the exact
                on-disk file (the old pair of badges — "loaded from
                .praxam/settings.json" + a second path chip — read as
                duplicated information). */}
                                {settingsSource === "project" || settingsSource === "seeded" ? (() => {
                                    const sep = settingsSourceDir?.includes("\\") ? "\\" : "/";
                                    const filePath = settingsSourceDir
                                        ? `${settingsSourceDir}${sep}settings.json`
                                        : ".praxam/settings.json";
                                    return (
                                        <span
                                            className={
                                                "ml-1 inline-flex max-w-[26rem] items-start gap-1 rounded-full border px-2 py-0.5 text-left text-[10px] font-medium " +
                                                (settingsSource === "project"
                                                    ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400"
                                                    : "border-icon-info/40 bg-icon-info/10 text-icon-info dark:text-icon-info")
                                            }
                                            title={
                                                settingsSource === "project"
                                                    ? `This project's settings load from ${filePath} (.idea-style project settings). Keys in that file override the browser-local values.`
                                                    : `No .praxam/settings.json existed in this project — one was just created at ${filePath} with your current settings. Future opens load from it.`
                                            }
                                        >
                <FolderCog className="mt-0.5 size-3 shrink-0"/>
                {/* The path WRAPS (break-all) instead of truncating — a long
                    Windows/absolute project path stays fully readable in the
                    badge instead of being cut off with an ellipsis. */}
                <span className="break-all text-left">
                  {(settingsSource === "project" ? "project — " : "created — ") + filePath}
                </span>
              </span>
                                    );
                                })() : settingsSource ? (
                                    <span
                                        className="ml-1 inline-flex items-center gap-1 rounded-full border border-border bg-muted/40 px-2 py-0.5 text-[10px] font-medium text-muted-foreground"
                                        title="No .praxam/settings.json in this project — settings load from this browser's localStorage."
                                    >
                <FolderCog className="size-3"/>
                browser-local (no .praxam yet)
              </span>
                                ) : null}
                            </DialogTitle>
                            <DialogDescription>
                                Runtime preferences. Stored in your browser&apos;s localStorage — and, when a project
                                has one, overridden by <span className="font-mono">.praxam/settings.json</span> in the
                                project folder.
                            </DialogDescription>
                        </DialogHeader>

                        {/* Search box — when non-empty, a flat list of matching settings
            replaces the tabbed view. Matches against label + hint
            (case-insensitive). */}
                        <div className="relative">
                            <Search
                                className="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted-foreground pointer-events-none"/>
                            <Input
                                value={search}
                                onChange={(e) => setSearch(e.target.value)}
                                placeholder={t("settingsSearch")}
                                className="pl-8 h-9 text-sm"
                                aria-label="Search settings"
                            />
                            {search && (
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    className="absolute right-1 top-1/2 -translate-y-1/2 h-7 px-2 text-xs"
                                    onClick={() => setSearch("")}
                                    aria-label={t("settingsSearchClear")}
                                >
                                    Clear
                                </Button>
                            )}
                        </div>
                        {/* SCOPED SEARCH + result count — "settings search is
                            flat across all tabs — no scoped search within a
                            section hierarchy". */}
                        <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
                            <label className="flex cursor-pointer items-center gap-1.5 select-none">
                                <input
                                    type="checkbox"
                                    className="accent-emerald-600 size-3"
                                    checked={searchScoped}
                                    onChange={(e) => setSearchScoped(e.target.checked)}
                                />
                                Current tab only
                            </label>
                            {search.trim() && (
                                <span className="tabular-nums">
                                    {searchResults.length} match{searchResults.length === 1 ? "" : "es"}
                                    {searchScoped ? ` in ${TAB_LABELS[tab] ?? tab}` : " across all tabs"}
                                </span>
                            )}
                        </div>
                    </div>

                    {search.trim() ? (
                        <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-6 pb-6">
                            <SearchResultsView
                                results={searchResults}
                                draft={draft}
                                onSelect={jumpToSetting}
                            />
                        </div>
                    ) : (
                        /* The VERTICAL tab sidebar (md+): the rail AUTO-FITS the
                           widest tab name (w-fit + a sensible floor — no more
                           fixed 224 px column with slack air beside short
                           names), with breathing room between the tab rows —
                           the required settings-modal architecture (a
                           vertical tab layout, active tabs carrying a clear
                           accent indicator, scrolling ONLY in the content
                           area). Below md the strip keeps its compact
                           horizontal form — a phone viewport cannot donate
                           a rail to the layout. */
                        <Tabs value={tab} onValueChange={setTab} className="w-full flex flex-1 min-h-0 flex-col md:flex-row">
                            {/* The tab strip renders on ONE row below md. Compact
triggers (11px, tight padding, no wrap) fit all tabs in the
dialog's width; ultra-narrow viewports scroll horizontally
instead of ever breaking the row, so no tab is ever cut or
re-flowed to a new line. md+ the SAME list becomes the
vertical rail. The host shares ONE background with the
content (bg-background, no seams). */}
                            <div className="shrink-0 px-6 pt-1 pb-2 border-b bg-background md:min-h-0 md:w-fit md:min-w-[11rem] md:border-b-0 md:border-r md:px-2 md:py-3">
                                <TabsList
                                    ref={tabsStripPanRef}
                                    /* TRUE SAFE CENTERING: the old [justify-content:safe_center]
               * relied on the `safe` keyword, which several engines parse
               * but still LAYOUT as plain `center` — with an overflowing
               * row the flex line centered into BOTH sides, making the
               * leftmost tabs permanently unreachable (scrollLeft bottoms
               * out at 0 with the first tab still clipped off-screen:
               * the "horizontal scrolling truncates the leftmost tabs"
               * report). Auto MARGINS implement safe centering for real:
               * the triggers now sit in a w-max wrapper with mx-auto —
               * when the row fits it centers exactly like before; when
               * it overflows the auto margins collapse to 0 and the row
               * starts at the leading padding, so EVERY tab is
               * reachable by scrolling. scroll-px keeps scroll-into-view
               * (keyboard arrow navigation) from gluing a tab to the
               * strip edge. */
                                    className="flex w-full justify-start items-start gap-0 h-auto overflow-x-auto rounded-md p-1.5 px-3 pb-2.5 [scrollbar-width:thin] scroll-px-3 md:flex-col md:items-stretch md:overflow-x-hidden md:overflow-y-auto md:px-1 md:pb-1 md:max-h-full"
                                    title="Scroll the strip left/right — wheel, middle-click drag, or Shift+wheel"
                                >
                                    {/* The w-max wrapper — the actual safe-centering trick
                (small screens); md+ it becomes the full-width column of
                the vertical sidebar. */}
                                    <div className="flex w-max mx-auto items-center gap-1 md:flex-col md:w-full md:mx-0 md:items-stretch md:gap-1.5">
                                        {/* Tab order: editing + runtime first, then the big feature
                areas, then chrome/accessibility, then data-management
                tabs last. Radix renders TabsContent by value, not DOM
                order — the content blocks below keep their own order. */}
                                        <TabsTrigger value="editor"
                                                     className="text-[11px] h-7 px-2 whitespace-nowrap shrink-0 md:w-full md:justify-start md:h-8 md:px-3 md:text-[12px] md:rounded-md md:border-l-2 md:border-transparent md:data-[state=active]:border-l-emerald-500">{t("settingsTabEditor")}</TabsTrigger>
                                        {/* History tab — the undo + clipboard history
              configuration in ONE discoverable place (moved out of the
              long Editor tab; the user asked for the configs to be
              visible: grouping timeout, stack size, capture rules…). */}
                                        <TabsTrigger value="history"
                                                     className="text-[11px] h-7 px-2 whitespace-nowrap shrink-0 md:w-full md:justify-start md:h-8 md:px-3 md:text-[12px] md:rounded-md md:border-l-2 md:border-transparent md:data-[state=active]:border-l-emerald-500">{t("settingsTabHistory")}</TabsTrigger>
                                        {/* Every formatter setting moved here
from the Editor tab, plus the new language families. */}
                                        <TabsTrigger value="formatting" data-settings-tab="formatting"
                                                     className="text-[11px] h-7 px-2 whitespace-nowrap shrink-0 md:w-full md:justify-start md:h-8 md:px-3 md:text-[12px] md:rounded-md md:border-l-2 md:border-transparent md:data-[state=active]:border-l-emerald-500">{t("settingsTabFormatting")}</TabsTrigger>
                                        <TabsTrigger value="python"
                                                     className="text-[11px] h-7 px-2 whitespace-nowrap shrink-0 md:w-full md:justify-start md:h-8 md:px-3 md:text-[12px] md:rounded-md md:border-l-2 md:border-transparent md:data-[state=active]:border-l-emerald-500">{t("settingsTabPython")}</TabsTrigger>
                                        {/* the runtime panel merged INTO the Formatting tab (the "merge languages and formatting" ask) — the
per-language blocks there carry the identity (title,
description, version, green/gray dot) + every option. */}
                                        <TabsTrigger value="collaboration"
                                                     className="text-[11px] h-7 px-2 whitespace-nowrap shrink-0 md:w-full md:justify-start md:h-8 md:px-3 md:text-[12px] md:rounded-md md:border-l-2 md:border-transparent md:data-[state=active]:border-l-emerald-500">{t("settingsTabCollaboration")}</TabsTrigger>
                                        <TabsTrigger value="focus"
                                                     className="text-[11px] h-7 px-2 whitespace-nowrap shrink-0 md:w-full md:justify-start md:h-8 md:px-3 md:text-[12px] md:rounded-md md:border-l-2 md:border-transparent md:data-[state=active]:border-l-emerald-500">{t("settingsTabFocus")}</TabsTrigger>
                                        <TabsTrigger value="ai"
                                                     className="text-[11px] h-7 px-2 whitespace-nowrap shrink-0 md:w-full md:justify-start md:h-8 md:px-3 md:text-[12px] md:rounded-md md:border-l-2 md:border-transparent md:data-[state=active]:border-l-emerald-500">{t("settingsTabAI")}</TabsTrigger>
                                        <TabsTrigger value="nav"
                                                     className="text-[11px] h-7 px-2 whitespace-nowrap shrink-0 md:w-full md:justify-start md:h-8 md:px-3 md:text-[12px] md:rounded-md md:border-l-2 md:border-transparent md:data-[state=active]:border-l-emerald-500">{t("settingsTabNav")}</TabsTrigger>
                                        <TabsTrigger value="a11y"
                                                     className="text-[11px] h-7 px-2 whitespace-nowrap shrink-0 md:w-full md:justify-start md:h-8 md:px-3 md:text-[12px] md:rounded-md md:border-l-2 md:border-transparent md:data-[state=active]:border-l-emerald-500">{t("settingsTabAccessibility")}</TabsTrigger>
                                        <TabsTrigger value="capture"
                                                     className="text-[11px] h-7 px-2 whitespace-nowrap shrink-0 md:w-full md:justify-start md:h-8 md:px-3 md:text-[12px] md:rounded-md md:border-l-2 md:border-transparent md:data-[state=active]:border-l-emerald-500">{t("settingsTabCapture")}</TabsTrigger>
                                        {/* media gallery / slideshow defaults. */}
                                        <TabsTrigger value="media"
                                                     className="text-[11px] h-7 px-2 whitespace-nowrap shrink-0 md:w-full md:justify-start md:h-8 md:px-3 md:text-[12px] md:rounded-md md:border-l-2 md:border-transparent md:data-[state=active]:border-l-emerald-500">{t("settingsTabMedia")}</TabsTrigger>
                                        {/* "export EVERYTHING": which sections every
              report export bundles (default: ALL of them). */}
                                        <TabsTrigger value="export" data-settings-tab="export"
                                                     className="text-[11px] h-7 px-2 whitespace-nowrap shrink-0 md:w-full md:justify-start md:h-8 md:px-3 md:text-[12px] md:rounded-md md:border-l-2 md:border-transparent md:data-[state=active]:border-l-emerald-500">{t("settingsTabExport")}</TabsTrigger>
                                        <TabsTrigger value="backup"
                                                     className="text-[11px] h-7 px-2 whitespace-nowrap shrink-0 md:w-full md:justify-start md:h-8 md:px-3 md:text-[12px] md:rounded-md md:border-l-2 md:border-transparent md:data-[state=active]:border-l-emerald-500">{t("settingsTabBackup")}</TabsTrigger>
                                        <TabsTrigger value="cache"
                                                     className="text-[11px] h-7 px-2 whitespace-nowrap shrink-0 md:w-full md:justify-start md:h-8 md:px-3 md:text-[12px] md:rounded-md md:border-l-2 md:border-transparent md:data-[state=active]:border-l-emerald-500">{t("settingsTabCache")}</TabsTrigger>
                                        <TabsTrigger value="advanced"
                                                     className="text-[11px] h-7 px-2 whitespace-nowrap shrink-0 md:w-full md:justify-start md:h-8 md:px-3 md:text-[12px] md:rounded-md md:border-l-2 md:border-transparent md:data-[state=active]:border-l-emerald-500">{t("settingsTabAdvanced")}</TabsTrigger>
                                        {/* Project + Shortcuts close the strip on the SAME row —
              they can no longer wrap onto a new line (nowrap above),
              and stay adjacent at any width. */}
                                        <TabsTrigger value="project"
                                                     className="text-[11px] h-7 px-2 whitespace-nowrap shrink-0 md:w-full md:justify-start md:h-8 md:px-3 md:text-[12px] md:rounded-md md:border-l-2 md:border-transparent md:data-[state=active]:border-l-emerald-500">{t("settingsTabProject")}</TabsTrigger>
                                        <TabsTrigger value="shortcuts"
                                                     className="text-[11px] h-7 px-2 whitespace-nowrap shrink-0 md:w-full md:justify-start md:h-8 md:px-3 md:text-[12px] md:rounded-md md:border-l-2 md:border-transparent md:data-[state=active]:border-l-emerald-500">{t("settingsTabShortcuts")}</TabsTrigger>
                                    </div>
                                </TabsList>
                            </div>
                            {/* The CONTENT column — the section jump bar rides its
                TOP (wrapping chips md+, never a horizontal scrollbar)
                and the settings host below is the ONLY scrollable
                region, exactly as the modal architecture requires. */}
                            <div className="flex min-w-0 flex-1 flex-col min-h-0">
                                {!search.trim() && jumpSections.length > 0 && (
                                    <div
                                        className="flex items-stretch gap-1 border-b bg-background px-6 py-1.5 md:px-4"
                                        data-section-jump-bar="true"
                                        role="navigation"
                                        aria-label="Jump to a section of this tab"
                                    >
                <span
                    className="shrink-0 self-center pr-0.5 text-[9px] font-semibold uppercase tracking-wider text-muted-foreground">
                  <ListTree className="size-3" aria-hidden="true"/>
                </span>
                                        <div
                                            ref={jumpStripPanRef}
                                            className="flex min-w-0 flex-1 flex-wrap items-center gap-1 px-1 md:px-0"
                                            title="Jump straight to a section"
                                        >
                                            {jumpSections.map((s) => (
                                                <button
                                                    key={s.id}
                                                    type="button"
                                                    onClick={() => jumpToSection(s.el)}
                                                    className={cn(
                                                        "shrink-0 whitespace-nowrap rounded border px-2.5 py-1.5 text-[10px] font-medium leading-4 transition-colors",
                                                        activeJumpId === s.id
                                                            ? "bg-emerald-500/15 text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300"
                                                            : "text-muted-foreground hover:bg-muted hover:text-foreground"
                                                    )}
                                                    title={`Jump to the “${s.label}” section`}
                                                    aria-label={`Jump to the ${s.label} section`}
                                                >
                                                    {s.label}
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            {/* The ONLY scrollable region — every tab's settings scroll
              here while the strip above and the footer below stay
              pinned. The host class drives the tab-switch fade-in
              (globals.css — praxam-tab-in). */}
                            <div ref={settingsScrollRef}
                                 className="settings-tabs-host flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-6 pb-5 pt-1">
                                {/* Cache section */}
                                <TabsContent value="cache"
                                             className="space-y-2.5 mt-3 [&>section+section]:mt-4 [&>section+section]:border-t [&>section+section]:pt-3">
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <FolderClosed className="size-3"/>
                                            Output cache
                                        </h3>
                                        <p className="text-[11px] text-muted-foreground">
                                            The cache lives in your browser&apos;s localStorage — one
                                            entry per script, keyed by folder/file slug.
                                        </p>
                                        <SettingRow
                                            icon={<Clock className="size-3.5"/>}
                                            label="Auto-load cached output on script selection"
                                        >
                                            <Switch
                                                checked={draft.autoLoadCachedOutput}
                                                onCheckedChange={(v) => update("autoLoadCachedOutput", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Clock className="size-3.5"/>}
                                            label="Cache TTL (seconds)"
                                            hint="0 = never expire. 604800 = 7 days (default)."
                                        >
                                            <Input
                                                type="number"
                                                min={0}
                                                value={draft.cacheTtlSeconds}
                                                onChange={(e) => {
                                                    const n = parseInt(e.target.value || "0", 10);
                                                    update("cacheTtlSeconds", Number.isFinite(n) ? Math.max(0, n) : 0);
                                                }}
                                                className="font-mono text-xs h-8 w-32"
                                            />
                                        </SettingRow>
                                        <SettingRow icon={<Clock className="size-3.5"/>} label="History max entries">
                                            <Input
                                                type="number"
                                                min={10}
                                                max={100}
                                                value={draft.historyMaxEntries}
                                                onChange={(e) => {
                                                    const n = parseInt(e.target.value || "25", 10);
                                                    update("historyMaxEntries", Number.isFinite(n) ? Math.max(10, Math.min(100, n)) : 25);
                                                }}
                                                className="font-mono text-xs h-8 w-32"
                                            />
                                        </SettingRow>
                                    </section>

                                    {/* Notifications section */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Bell className="size-3"/>
                                            Notifications
                                        </h3>
                                        <SettingRow
                                            icon={<Bell className="size-3.5"/>}
                                            label="Show action notifications"
                                            hint="Toast notifications for refresh, save, import, export, etc."
                                        >
                                            <Switch
                                                checked={draft.actionNotifications}
                                                onCheckedChange={(v) => update("actionNotifications", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Clock className="size-3.5"/>}
                                            label="Toast duration (ms)"
                                            hint="0 = sticky / manual dismiss. Default 4000 (4 seconds)."
                                        >
                                            <div className="flex items-center gap-2">
                                                <Input
                                                    type="number"
                                                    min={0}
                                                    value={draft.toastDuration}
                                                    onChange={(e) => {
                                                        // NaN guard — parseInt("abc") returns NaN; fall
                                                        // back to 4000 (default) instead of persisting NaN.
                                                        const n = parseInt(e.target.value || "4000", 10);
                                                        update("toastDuration", Number.isFinite(n) ? Math.max(0, n) : 4000);
                                                    }}
                                                    className="font-mono text-xs h-8 w-32"
                                                />
                                                {draft.toastDuration === 0 ? (
                                                    <span
                                                        className="inline-flex items-center rounded bg-amber-500/15 px-1.5 py-px text-[9px] font-medium text-amber-700 dark:text-amber-400"
                                                        title="Toasts currently stay on screen until you dismiss them — set a duration above 0 for auto-dismiss."
                                                    >
                    sticky — never auto-dismiss
                  </span>
                                                ) : (
                                                    <span className="text-[10px] text-muted-foreground">
                    auto-dismiss after {(draft.toastDuration / 1000).toFixed(draft.toastDuration % 1000 === 0 ? 0 : 1)}s
                  </span>
                                                )}
                                            </div>
                                        </SettingRow>
                                    </section>
                                </TabsContent>

                                {/* Python section */}
                                {/* ─── the FORMATTING tab — every auto-format /
              auto-indent option gathered per language ─────────────── */}
                                <TabsContent value="formatting"
                                             className="space-y-2.5 mt-3 [&>section+section]:mt-4 [&>section+section]:border-t [&>section+section]:pt-3">
                                    {/* ── 0. (REMOVED) the A–Z letter jump strip used to render here —
              replaced by the universal SECTION jump bar attached to
              the tab strip above (see SectionJumpBar), which lists the
              ACTIVE tab's real section headers ("Formatting — all
              languages", "Language runtimes — installed & detected",
              "Python", …) on EVERY tab. The per-language <section>
              ids (`fmt-lang-<kind>`) are kept — the bar's scroll-spy
              and jump use the section elements directly. */}
                                    {/* ── 1. GLOBAL — every language's Auto-format shares these ── */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Braces className="size-3"/>
                                            Formatting — all languages
                                        </h3>
                                        <p className="text-[11px] leading-relaxed text-muted-foreground">
                                            Every file the viewer opens — Markdown, HTML, JSON, TOML, YAML, CSS, SQL,
                                            JavaScript, TypeScript, MATLAB, Java, C, C++, R, shell, Ruby, PHP, Go, Lua,
                                            Perl,
                                            Rust, Julia, Kotlin, Swift, PowerShell, Batch, Zig, Dart, Groovy, Scala,
                                            Elixir,
                                            Haskell, Erlang, Clojure, OCaml, F#, GraphQL — plus Python (through
                                            black/ruff)
                                            — has an offline Auto-format / Auto-indent in its right-click menu, valid in
                                            view
                                            and edit modes and in notebook cells. Every Auto-format / Auto-indent is
                                            undoable with
                                            <kbd
                                                className="font-mono text-[10px] px-1 py-0.5 rounded border bg-muted/50">Ctrl+Z</kbd>.
                                            The passes below apply to EVERY language; each language&apos;s own block
                                            further down
                                            pins its indent width, its save-time behavior and the options that only fit
                                            it.
                                        </p>
                                        <SettingRow
                                            icon={<AlignLeft className="size-3.5"/>}
                                            label="Formatter indent width"
                                            hint="Spaces per indent level for the offline formatters — Markdown lists &amp; tables, HTML beautify, TOML arrays, JSON. Independent of the editor's Tab width; each language block below can pin its own."
                                        >
                                            <div className="flex items-center gap-2">
                                                <Select
                                                    value={String(draft.formatIndentWidth ?? 2)}
                                                    onValueChange={(v) => update("formatIndentWidth", parseInt(v, 10))}
                                                >
                                                    <SelectTrigger className="h-8 w-20 text-xs"
                                                                   aria-label="Formatter indent width">
                                                        <SelectValue/>
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        <SelectItem value="2" className="text-xs">2</SelectItem>
                                                        <SelectItem value="4" className="text-xs">4</SelectItem>
                                                        <SelectItem value="8" className="text-xs">8</SelectItem>
                                                    </SelectContent>
                                                </Select>
                                                <span className="text-[10px] text-muted-foreground font-mono">
                  {"·".repeat(Math.max(2, draft.formatIndentWidth || 2))}
                </span>
                                            </div>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<TimerIcon className="size-3.5"/>}
                                            label="Switch-to-editor delay before applying format"
                                            hint="View-mode Auto-format / Auto-indent first switches to the editor, waits this long, then applies the formatted text — the editor visibly mounts before the change lands. 0 = apply in the same frame."
                                        >
                                            <div className="flex items-center gap-1.5">
                                                {([
                                                    {label: "0", v: 0},
                                                    {label: "10", v: 10},
                                                    {label: "50", v: 50},
                                                    {label: "250", v: 250},
                                                ] as const).map((p) => (
                                                    <button
                                                        key={p.label}
                                                        type="button"
                                                        onClick={() => update("formatSwitchDelayMs", p.v)}
                                                        className={cn(
                                                            "px-1.5 py-1 rounded border text-[10px] font-mono transition-colors",
                                                            draft.formatSwitchDelayMs === p.v
                                                                ? "border-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300"
                                                                : "border-input bg-muted/40 text-muted-foreground hover:bg-muted"
                                                        )}
                                                        title={`${p.v === 0 ? "Apply in the same render batch" : `Wait ${p.v} ms after the switch, then apply`}`}
                                                    >
                                                        {p.label}
                                                    </button>
                                                ))}
                                                <Input
                                                    type="number"
                                                    min={0}
                                                    max={2000}
                                                    value={draft.formatSwitchDelayMs ?? 10}
                                                    onChange={(e) => {
                                                        const n = parseInt(e.target.value || "0", 10);
                                                        update("formatSwitchDelayMs", Number.isFinite(n) ? Math.min(2000, Math.max(0, n)) : 10);
                                                    }}
                                                    className="font-mono text-xs h-8 w-20"
                                                    aria-label="Switch-to-editor delay in milliseconds"
                                                />
                                                <span className="text-[10px] text-muted-foreground font-mono">ms</span>
                                            </div>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<CornerDownLeft className="size-3.5"/>}
                                            label="Final newline when formatting"
                                            hint="Auto-format md / toml / json ends with exactly one trailing newline."
                                        >
                                            <Switch
                                                checked={draft.formatFinalNewline !== false}
                                                onCheckedChange={(v) => update("formatFinalNewline", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Eraser className="size-3.5"/>}
                                            label="Trim trailing whitespace on format"
                                            hint="Auto-format strips the spaces / tabs at the end of every line, for every language — leftover whitespace never survives a format. Auto-indent leaves it alone."
                                        >
                                            <Switch
                                                checked={draft.formatTrimTrailingWs !== false}
                                                onCheckedChange={(v) => update("formatTrimTrailingWs", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<ArrowUpDown className="size-3.5"/>}
                                            label="Collapse blank-line runs on format"
                                            hint="Auto-format collapses long blank-line runs down to the maximum chosen below — huge gaps shrink, intentional spacing stays. Auto-indent leaves them alone."
                                        >
                                            <div className="flex items-center gap-2">
                                                <Switch
                                                    checked={draft.formatCollapseBlankRuns !== false}
                                                    onCheckedChange={(v) => update("formatCollapseBlankRuns", v)}
                                                />
                                                <Select
                                                    value={String(draft.formatMaxBlankLines ?? 1)}
                                                    onValueChange={(v) => update("formatMaxBlankLines", parseInt(v, 10))}
                                                    disabled={draft.formatCollapseBlankRuns === false}
                                                >
                                                    <SelectTrigger className="h-8 w-32 text-xs"
                                                                   aria-label="Max consecutive blank lines">
                                                        <SelectValue/>
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        <SelectItem value="1" className="text-xs">Max 1 blank
                                                            line</SelectItem>
                                                        <SelectItem value="2" className="text-xs">Max 2 blank
                                                            lines</SelectItem>
                                                        <SelectItem value="3" className="text-xs">Max 3 blank
                                                            lines</SelectItem>
                                                    </SelectContent>
                                                </Select>
                                            </div>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<ArrowUpFromLine className="size-3.5"/>}
                                            label="Blank lines at file start on format"
                                            hint="Auto-format strips the blank lines at the very beginning of a file (every language) so a formatted file opens on its first real line. Auto-indent leaves them alone."
                                        >
                                            <Switch
                                                checked={draft.formatTrimLeadingBlankLines !== false}
                                                onCheckedChange={(v) => update("formatTrimLeadingBlankLines", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<IndentIncrease className="size-3.5"/>}
                                            label="Indent style on format (all languages)"
                                            hint="Every Auto-format emits this indentation style — Keep follows the editor's indentation, Spaces expands leading tabs to the configured width, Tabs collapses each full width-run of leading spaces into one tab. Only the leading whitespace converts: aligned tables, TOML = columns and inline alignment survive. YAML always keeps spaces (tabs are invalid there)."
                                        >
                                            <Select
                                                value={draft.formatIndentStyle ?? "keep"}
                                                onValueChange={(v) => update("formatIndentStyle", v as "keep" | "spaces" | "tabs")}
                                            >
                                                <SelectTrigger className="h-8 w-32 text-xs"
                                                               aria-label="Indent style on format">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="keep" className="text-xs">Keep</SelectItem>
                                                    <SelectItem value="spaces" className="text-xs">Spaces</SelectItem>
                                                    <SelectItem value="tabs" className="text-xs">Tabs</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<IndentIncrease className="size-3.5"/>}
                                            label="Tab width for the indent conversion"
                                            hint="How many spaces ONE tab represents when the indent-style conversion above expands tabs or collapses space runs — the classic tab stop, independent of the formatter indent width."
                                        >
                                            <Select
                                                value={String(draft.formatTabWidth ?? 4)}
                                                onValueChange={(v) => update("formatTabWidth", parseInt(v, 10))}
                                            >
                                                <SelectTrigger className="h-8 w-20 text-xs"
                                                               aria-label="Tab width for the indent conversion">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="2" className="text-xs">2</SelectItem>
                                                    <SelectItem value="4" className="text-xs">4</SelectItem>
                                                    <SelectItem value="8" className="text-xs">8</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        {/* ─── the WRAPPING option — the "settings like
wrapping which can be useful for all languages" ask:
hard-wrap PROSE lines (Markdown paragraphs / plain
text) at the configured column on Auto-format. Code
fences, tables, headings, list markers and indented
blocks are never re-flowed. */}
                                        <SettingRow
                                            icon={<WrapText className="size-3.5"/>}
                                            label="Wrap prose lines on format"
                                            hint="Auto-format hard-wraps Markdown paragraphs and plain-text lines at the column chosen beside — words move to word boundaries, nothing is ever split mid-word. Fenced code blocks, tables, headings, list markers and indented blocks pass through untouched, and Auto-indent never wraps."
                                        >
                                            <div className="flex items-center gap-2">
                                                <Switch
                                                    checked={draft.formatWrapProse === true}
                                                    onCheckedChange={(v) => update("formatWrapProse", v)}
                                                />
                                                <Select
                                                    value={String(draft.formatWrapColumn ?? 80)}
                                                    onValueChange={(v) => update("formatWrapColumn", parseInt(v, 10))}
                                                    disabled={draft.formatWrapProse !== true}
                                                >
                                                    <SelectTrigger className="h-8 w-24 text-xs"
                                                                   aria-label="Prose wrap column">
                                                        <SelectValue/>
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        <SelectItem value="60" className="text-xs">60 cols</SelectItem>
                                                        <SelectItem value="72" className="text-xs">72 cols</SelectItem>
                                                        <SelectItem value="80" className="text-xs">80 cols</SelectItem>
                                                        <SelectItem value="100" className="text-xs">100
                                                            cols</SelectItem>
                                                        <SelectItem value="120" className="text-xs">120
                                                            cols</SelectItem>
                                                    </SelectContent>
                                                </Select>
                                            </div>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<MoveHorizontal className="size-3.5"/>}
                                            label="Line endings on format"
                                            hint="Auto-format normalizes every file's line endings — LF (Linux / macOS / modern Windows editors), CRLF (classic Windows), or keep each file exactly as it is. Runs as the LAST pass so every formatter's output honors it."
                                        >
                                            <Select
                                                value={draft.formatNormalizeLineEndings ?? "keep"}
                                                onValueChange={(v) =>
                                                    update("formatNormalizeLineEndings", v as "keep" | "lf" | "crlf")
                                                }
                                            >
                                                <SelectTrigger className="h-8 w-28 text-xs"
                                                               aria-label="Line endings on format">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="keep" className="text-xs">Keep as
                                                        saved</SelectItem>
                                                    <SelectItem value="lf" className="text-xs">LF (\n)</SelectItem>
                                                    <SelectItem value="crlf" className="text-xs">CRLF
                                                        (\r\n)</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Eraser className="size-3.5"/>}
                                            label="Hygiene skips fenced code blocks"
                                            hint="The trailing-whitespace trim and blank-run collapse NEVER touch Markdown fenced code blocks or HTML script/pre/style/textarea bodies — a sample's authored whitespace is content, not noise."
                                        >
                                            <Switch
                                                checked={draft.formatHygieneSkipFences !== false}
                                                onCheckedChange={(v) => update("formatHygieneSkipFences", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Sigma className="size-3.5"/>}
                                            label="Expand minified data files"
                                            hint="Auto-format JSON / YAML / TOML re-indents a single-line (minified) document with the configured indent width — a 4,000-character config.json expands to readable form."
                                        >
                                            <Switch
                                                checked={draft.formatDataExpandMinified !== false}
                                                onCheckedChange={(v) => update("formatDataExpandMinified", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Save className="size-3.5"/>}
                                            label="Auto-format on save (all languages)"
                                            hint="Saving (or auto-saving) a non-Python file runs its offline formatter first — a messy .css / .ts / .md / .m file lands tidy. Python keeps its own black switch (Editor ▸ Auto-format on save); each language block below can force its own on/off."
                                        >
                                            <Switch
                                                checked={draft.formatAutoSaveAll === true}
                                                onCheckedChange={(v) => update("formatAutoSaveAll", v)}
                                            />
                                        </SettingRow>
                                    </section>

                                    {/* ── LANGUAGE RUNTIMES — the detection panel, merged INTO the
                Formatting tab: the languages and their formatting live
                on ONE tab. Every runtime row carries the per-language
                intro subtitle + live version + install hints; the
                per-language blocks further down hold each language's
                options. This section renders FLAT (no nested
                space-y-3 section) so the TabsContent's dividers +
                spacing never stack on each other. ── */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Languages className="size-3"/>
                                            Language runtimes — installed &amp; detected
                                        </h3>
                                        <p className="text-[11px] leading-relaxed text-muted-foreground">
                                            Python is the primary language (full pipeline: figures, variables, coverage,
                                            lint,
                                            tests) — its settings live in the Python tab. Every language below runs
                                            through its
                                            own interpreter: Run works out of the box when one is installed, and shows
                                            an
                                            install hint when it is not. Create a file in any of them (New Example ▸
                                            ships
                                            runnable files for every group) and press Run to test the runtime.
                                        </p>
                                        <div className="space-y-1.5">
                                            {(runtimeStatuses ?? []).map((rt) => (
                                                <div
                                                    key={rt.id}
                                                    className="rounded-md border px-2.5 py-1.5 text-xs"
                                                    title={rt.ok ? `${rt.command} — ${rt.version}` : rt.installHint}
                                                >
                                                    <div className="flex items-center gap-2">
                    <span
                        className={
                            "size-2 shrink-0 rounded-full " +
                            (rt.ok ? "bg-emerald-500" : "bg-muted-foreground/30")
                        }
                    />
                                                        <span
                                                            className="min-w-0 flex-1 truncate font-medium">{rt.label}</span>
                                                        <span
                                                            className={
                                                                "shrink-0 font-mono text-[10px] " +
                                                                (rt.ok ? "text-muted-foreground" : "text-amber-600 dark:text-amber-400")
                                                            }
                                                        >
                      {rt.ok ? rt.version || "found" : "not found"}
                    </span>
                                                    </div>
                                                    {/* the per-language intro subtitles — one very small
                      line under each language the runtime covers. */}
                                                    <div className="mt-1 space-y-0.5 pl-4">
                                                        {rt.languages.map((lang) => (
                                                            <p key={lang}
                                                               className="text-[10px] leading-snug text-muted-foreground">
                                                                <span
                                                                    className="font-semibold text-foreground/80">{lang}</span>
                                                                {" — "}
                                                                {LANGUAGE_INTROS[lang] ?? `runs through ${rt.command}.`}
                                                            </p>
                                                        ))}
                                                    </div>
                                                    {!rt.ok && (
                                                        <p className="mt-1 pl-4 text-[10px] leading-snug text-amber-600 dark:text-amber-400">
                                                            {rt.installHint}
                                                        </p>
                                                    )}
                                                </div>
                                            ))}
                                            {(!runtimeStatuses || runtimeStatuses.length === 0) && (
                                                <p className="text-[11px] italic text-muted-foreground">
                                                    Detecting runtimes… (Run still works — a missing runtime shows its
                                                    install hint
                                                    when you try to run the file.)
                                                </p>
                                            )}
                                        </div>
                                        {onRefreshRuntimes && (
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="h-7 gap-1.5 text-xs"
                                                onClick={onRefreshRuntimes}
                                                disabled={runtimeRefreshBusy === true}
                                                title="Re-detect every installed runtime from scratch (node / MATLAB / Octave / R / java / gcc / lua / rustc / julia / …) — bypasses the cached result"
                                            >
                                                {runtimeRefreshBusy ? (
                                                    <Loader2 className="size-3.5 animate-spin"/>
                                                ) : (
                                                    <RefreshCw className="size-3.5"/>
                                                )}
                                                {runtimeRefreshBusy ? "Detecting…" : "Check again"}
                                            </Button>
                                        )}
                                    </section>

                                    {/* ── 2. PYTHON — its own block (its interpreter & run settings
                live in the Python tab; the other language blocks
                follow, each starting with the language itself). ── */}
                                    <section className="space-y-2.5">
                                        <div className="flex items-center gap-2">
              <span
                  className={"size-2 shrink-0 rounded-full " + (pythonEnvOk ? "bg-emerald-500" : "bg-muted-foreground/30")}
                  title={pythonEnvOk ? "The Python interpreter detected" : "No Python interpreter detected — the built-in fallback formatter covers .py files"}
              />
                                            <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">Python</h3>
                                        </div>
                                        <p className="text-[11px] leading-relaxed text-muted-foreground">
                                            {LANGUAGE_INTROS.python} Auto-format runs black / ruff through the real
                                            pipeline
                                            (Edit ▸ Format document, save-time formatting, notebook cells) with the
                                            built-in
                                            fallback (block re-indent + hygiene) when neither is installed; interpreter
                                            and run
                                            settings live in the Python tab.
                                        </p>
                                        <SettingRow
                                            icon={<FileCode2 className="size-3.5"/>}
                                            label="Python quote style on format"
                                            hint={'Auto-format normalizes string-literal quotes for .py files and notebook code cells — x = \'a\' → x = "a" (black-compatible, ON by default) or the reverse, only when the body needs no re-escaping. Docstrings (triple-quoted) and comments always stay untouched.'}
                                        >
                                            <Select
                                                value={draft.formatPyQuoteStyle ?? "double"}
                                                onValueChange={(v) =>
                                                    update("formatPyQuoteStyle", v as "keep" | "double" | "single")
                                                }
                                            >
                                                <SelectTrigger className="h-8 w-28 text-xs"
                                                               aria-label="Python quote style on format">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="keep" className="text-xs">Keep as
                                                        typed</SelectItem>
                                                    <SelectItem value="double" className="text-xs">' → "
                                                        (double)</SelectItem>
                                                    <SelectItem value="single" className="text-xs">" → '
                                                        (single)</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Braces className="size-3.5"/>}
                                            label="Python: space after commas"
                                            hint="Auto-format ensures exactly one space after every comma in calls / lists / tuples / dicts — f(a,b) → f(a, b). Tuple singletons (x,) and multi-line continuation commas keep their layout. Strings and comments are never touched."
                                        >
                                            <Switch
                                                checked={draft.formatPySpaceAfterComma !== false}
                                                onCheckedChange={(v) => update("formatPySpaceAfterComma", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Braces className="size-3.5"/>}
                                            label="Python: True / False / None casing"
                                            hint="Auto-format corrects true/false/none and TRUE/FALSE/NONE in CODE to Python's True / False / None (black enforces this too — the built-in fallback now matches). Words inside strings and comments are never touched."
                                        >
                                            <Switch
                                                checked={draft.formatPyNormalizeBooleans !== false}
                                                onCheckedChange={(v) => update("formatPyNormalizeBooleans", v)}
                                            />
                                        </SettingRow>
                                    </section>

                                    {/* ── 3. EVERY OTHER LANGUAGE — one section per language:
                the language first (name, one-line intro, detected
                runtime version with the green/gray dot exactly like
                the Languages tab), then EVERY option that applies to
                it — its indent width, its save-time behavior, and the
                language-specific passes ("merge languages and
                formatting so it begins by the language (other than
                python) and is followed by name/title, description,
                version, green/grayish color as in languages, then all
                the allowed and available options that can be applied
                to that language"). ── */}
                                    {LANG_FORMAT_BLOCKS.map((block, blockIdx) => {
                                        const rt = block.language
                                            ? runtimeStatuses?.find((r) => r.languages.includes(block.language as string)) ?? null
                                            : null;
                                        const currentIndent = draft.formatLangIndent?.[block.kind] ?? 0;
                                        const saveMode = draft.formatLangAutoSave?.[block.kind];
                                        const saveValue = saveMode === undefined ? "default" : saveMode ? "on" : "off";
                                        return (
                                            // id-anchored for the A–Z jump strip — the
                                            // scroll margin clears the pinned strip so the target
                                            // heading lands below it, not underneath.
                                            <section key={block.kind} id={`fmt-lang-${block.kind}`}
                                                     className="space-y-2.5 scroll-mt-12">
                                                <div className="flex items-center gap-2">
                  <span
                      className={
                          "size-2 shrink-0 rounded-full " +
                          (rt?.ok ? "bg-emerald-500" : "bg-muted-foreground/30")
                      }
                      title={
                          rt
                              ? rt.ok
                                  ? `${rt.command ?? rt.label} — ${rt.version ?? "found"}`
                                  : rt.installHint ?? "not found"
                              : block.kind === "graphql"
                                  ? "A QUERY language — it highlights, edits and formats offline, but there is no interpreter to run"
                                  : "Formats offline — no runtime needed"
                      }
                  />
                                                    <h3 className="text-xs font-semibold uppercase tracking-wider text-foreground">
                                                        {block.title}
                                                    </h3>
                                                    {rt && (
                                                        <span
                                                            className={
                                                                "font-mono text-[10px] " +
                                                                (rt.ok ? "text-muted-foreground" : "text-amber-600 dark:text-amber-400")
                                                            }
                                                            title={rt.ok ? `${rt.command ?? rt.label} — ${rt.version}` : rt.installHint}
                                                        >
                      {rt.ok ? rt.version || "found" : "not found"}
                    </span>
                                                    )}
                                                </div>
                                                <p className="text-[11px] leading-relaxed text-muted-foreground">
                                                    {block.intro}
                                                </p>
                                                <p className="text-[11px] leading-relaxed text-muted-foreground/75">
                                                    <span
                                                        className="font-medium text-foreground/70">Auto-format:</span>{" "}
                                                    {block.conventions}
                                                </p>
                                                <div
                                                    className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-md border bg-muted/20 px-2.5 py-2">
                                                    {/* The FIRST block's two inline controls carry the
                                                    search-jump anchors for the generic per-language
                                                    entries (Indent width / Format on save) — every
                                                    block renders the same controls, so the first
                                                    (Markdown) stands in for the pattern. */}
                                                    <label
                                                        className="flex items-center gap-1.5 text-xs"
                                                        id={blockIdx === 0 ? "setting-row-fmtLangIndentFirst" : undefined}
                                                        title={`${block.title} formatter indent width — Default follows the global formatter width`}>
                                                        <span className="text-muted-foreground">Indent width</span>
                                                        <select
                                                            className="h-7 rounded-md border bg-background px-1 text-xs"
                                                            aria-label={`${block.title} indent width`}
                                                            value={String(currentIndent)}
                                                            onChange={(e) => {
                                                                const v = parseInt(e.target.value, 10);
                                                                const next = {...(draft.formatLangIndent ?? {})};
                                                                if (v > 0) next[block.kind] = v;
                                                                else delete next[block.kind];
                                                                update("formatLangIndent", next);
                                                            }}
                                                        >
                                                            <option value="0">Default</option>
                                                            <option value="2">2</option>
                                                            <option value="4">4</option>
                                                            <option value="8">8</option>
                                                        </select>
                                                    </label>
                                                    <label
                                                        className="flex items-center gap-1.5 text-xs"
                                                        id={blockIdx === 0 ? "setting-row-fmtLangAutoSaveFirst" : undefined}
                                                        title={`${block.title} format-on-save — Default follows the global switch`}>
                                                        <span className="text-muted-foreground">Format on save</span>
                                                        <select
                                                            className="h-7 rounded-md border bg-background px-1 text-xs"
                                                            aria-label={`${block.title} format on save`}
                                                            value={saveValue}
                                                            onChange={(e) => {
                                                                const v = e.target.value;
                                                                const next = {...(draft.formatLangAutoSave ?? {})};
                                                                if (v === "on") next[block.kind] = true;
                                                                else if (v === "off") next[block.kind] = false;
                                                                else delete next[block.kind];
                                                                update("formatLangAutoSave", next);
                                                            }}
                                                        >
                                                            <option value="default">Default</option>
                                                            <option value="on">On</option>
                                                            <option value="off">Off</option>
                                                        </select>
                                                    </label>
                                                </div>
                                                {block.extra}
                                            </section>
                                        );
                                    })}
                                </TabsContent>
                                <TabsContent value="python"
                                             className="space-y-2.5 mt-3 [&>section+section]:mt-4 [&>section+section]:border-t [&>section+section]:pt-3">
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Terminal className="size-3"/>
                                            Python runtime
                                        </h3>
                                        <SettingRow
                                            icon={<Terminal className="size-3.5"/>}
                                            label="Python interpreter"
                                            hint="Select a discovered environment, browse for a custom one, or leave on auto-detect."
                                        >
                                            <div className="flex items-center gap-1.5">
                                                <Select
                                                    value={draft.pythonInterpreter || "__auto__"}
                                                    onValueChange={(v) =>
                                                        update("pythonInterpreter", v === "__auto__" ? "" : v)
                                                    }
                                                >
                                                    <SelectTrigger className="h-8 w-48 text-xs font-mono">
                                                        <SelectValue placeholder="Auto-detect"/>
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        <SelectItem value="__auto__" className="text-xs">
                                                            Auto-detect (best available)
                                                        </SelectItem>
                                                        {discoveredEnvs.map((env) => (
                                                            <SelectItem
                                                                key={env.path}
                                                                value={env.path}
                                                                className="text-xs font-mono"
                                                            >
                        <span className="flex items-center gap-1.5">
                          {env.hasScientificStack ? (
                              <CircleCheck className="size-3 text-emerald-500"/>
                          ) : (
                              <CircleX className="size-3 text-muted-foreground"/>
                          )}
                            <span className="truncate">{env.label}</span>
                            {env.version && (
                                <span className="text-[10px] text-muted-foreground">
                              v{env.version}
                            </span>
                            )}
                        </span>
                                                            </SelectItem>
                                                        ))}
                                                    </SelectContent>
                                                </Select>
                                                {/* LOCATE VENV — the cross-platform replacement for the old
bogus file input: a server-side folder browser (never
File.path, which is undefined in browsers) plus a
server-side probe (POST /api/envs/locate) that only accepts
a real Python venv. Covers the venvs the auto-discovery
misses (arbitrary locations — the Ubuntu report). */}
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    className="h-8 gap-1.5 text-xs"
                                                    onClick={() => setVenvLocateOpen(true)}
                                                    title="Browse the filesystem for a virtualenv folder (validated before it is used) — for venvs the auto-detection misses"
                                                >
                                                    <FolderSearch className="size-3.5"/> Locate…
                                                </Button>
                                                {draft.pythonInterpreter && (
                                                    <Button
                                                        variant="ghost"
                                                        size="sm"
                                                        className="h-8 px-2 text-xs"
                                                        onClick={() => update("pythonInterpreter", "")}
                                                        title="Reset to auto-detect"
                                                    >
                                                        Clear
                                                    </Button>
                                                )}
                                            </div>
                                        </SettingRow>
                                        {/* Per-folder virtualenv creator. Spins up a
                fresh `.venv/<folder-name>/` via `<interpreter> -m venv`
                (handled by the /api/create-venv route) so each folder
                can have isolated dependencies. On success the
                interpreter dropdown is auto-switched to the new venv's
                python binary. Disabled when no folder is selected. */}
                                        <SettingRow
                                            icon={<Package className="size-3.5"/>}
                                            label="Create virtualenv for current folder"
                                            hint={
                                                currentFolderSlug
                                                    ? `Creates .venv/${currentFolderSlug}/ using the selected interpreter, then switches to it.`
                                                    : "Select a folder in the sidebar first to enable per-folder venv creation."
                                            }
                                        >
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="h-8 gap-1.5 text-xs"
                                                onClick={handleCreateVenv}
                                                disabled={!currentFolderSlug || creatingVenv}
                                                title={
                                                    currentFolderSlug
                                                        ? "Create a fresh virtualenv under .venv/<folder-name>/"
                                                        : "Select a folder first"
                                                }
                                            >
                                                {creatingVenv ? (
                                                    <>
                                                        <Loader2 className="size-3.5 animate-spin"/>
                                                        Creating…
                                                    </>
                                                ) : (
                                                    <>
                                                        <Package className="size-3.5"/>
                                                        Create Venv
                                                    </>
                                                )}
                                            </Button>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Clock className="size-3.5"/>}
                                            label="Run timeout (seconds)"
                                        >
                                            <Input
                                                type="number"
                                                min={5}
                                                max={600}
                                                value={draft.runTimeoutSeconds}
                                                onChange={(e) => {
                                                    const n = parseInt(e.target.value || "60", 10);
                                                    update("runTimeoutSeconds", Number.isFinite(n) ? Math.max(1, n) : 60);
                                                }}
                                                className="font-mono text-xs h-8 w-32"
                                            />
                                        </SettingRow>
                                        {/* ─── PRE-RUN HOOK — a user-authored shell command that
                runs BEFORE the interpreter spawns (lint, seed a fixture,
                warm a cache…). Failure (a non-zero exit) ABORTS the run
                with the hook's captured output shown in the console under
                a "Pre-run hook" label — the main file never starts. */}
                                        <SettingRow
                                            icon={<Terminal className="size-3.5"/>}
                                            label="Pre-run hook"
                                            hint="Runs the command below in the file's project root BEFORE the interpreter starts. When the hook exits non-zero the run is aborted with the hook's output shown in the console — the main file never starts."
                                        >
                                            <Switch
                                                checked={draft.preRunEnabled === true}
                                                onCheckedChange={(v) => update("preRunEnabled", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Terminal className="size-3.5"/>}
                                            label="Pre-run hook command"
                                            hint="The shell command the pre-run hook executes before the main file runs (for example: ruff check --fix .). Blank or disabled = the run proceeds normally."
                                        >
                                            <Input
                                                type="text"
                                                value={draft.preRunCommand}
                                                placeholder="e.g. ruff check --fix ."
                                                onChange={(e) => update("preRunCommand", e.target.value)}
                                                disabled={!draft.preRunEnabled}
                                                aria-label="Pre-run hook command"
                                                className="font-mono text-xs h-8 w-72"
                                            />
                                        </SettingRow>
                                        {/* What a FAILING hook does — the "Warn but
                continue" mode streams the labeled failure block and runs
                the main file anyway (Settings → Python → Run). */}
                                        <SettingRow
                                            icon={<Terminal className="size-3.5"/>}
                                            label="Failing pre-run hook"
                                            hint="Abort blocks the run with the hook's output labeled in the console (the default). Warn but continue streams the same labeled block and runs the main file anyway — for advisory hooks."
                                        >
                                            <Select
                                                value={draft.preRunFailureMode ?? "abort"}
                                                onValueChange={(v) => update("preRunFailureMode", v === "warn" ? "warn" : "abort")}
                                                disabled={!draft.preRunEnabled}
                                            >
                                                <SelectTrigger className="h-8 w-56" aria-label="Failing pre-run hook behavior">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="abort" className="text-xs">Abort the run (default)</SelectItem>
                                                    <SelectItem value="warn" className="text-xs">Warn but continue</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        {/* interactive stdin — keep the script's
                stdin open so input() prompts can be answered LIVE from
                the Output panel while the run streams. */}
                                        <SettingRow
                                            icon={<Clock className="size-3.5"/>}
                                            label="Interactive stdin"
                                            hint={"Runs keep their stdin open, so an input() prompt can be answered from the \"stdin ▸\" row at the bottom of the Output panel while the script streams. The EOF button closes it. Off = stdin closes at spawn (scripts that call input() without pre-supplied stdin fail fast, like python file.py < /dev/null)."}
                                        >
                                            <Switch
                                                checked={draft.interactiveStdin}
                                                onCheckedChange={(v) => update("interactiveStdin", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Code2 className="size-3.5"/>}
                                            label="Max output bytes per run"
                                        >
                                            <Input
                                                type="number"
                                                min={10000}
                                                value={draft.maxOutputBytes}
                                                onChange={(e) => {
                                                    const n = parseInt(e.target.value || "2000000", 10);
                                                    update("maxOutputBytes", Number.isFinite(n) ? Math.max(1024, n) : 2_000_000);
                                                }}
                                                className="font-mono text-xs h-8 w-32"
                                            />
                                        </SettingRow>
                                        <SettingRow icon={<Terminal className="size-3.5"/>}
                                                    label="Confirm before Run All">
                                            <Switch
                                                checked={draft.confirmRunAll}
                                                onCheckedChange={(v) => update("confirmRunAll", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Clock className="size-3.5"/>}
                                            label="Run-duration warning threshold (seconds)"
                                            hint="Before each run, Praxam estimates how long the script will take (from history + static analysis). If the estimate exceeds this many seconds, a confirmation dialog is shown. 0 = never warn."
                                        >
                                            <Input
                                                type="number"
                                                min={0}
                                                value={draft.runDurationWarningThreshold}
                                                onChange={(e) => {
                                                    const n = parseInt(e.target.value || "0", 10);
                                                    update("runDurationWarningThreshold", Number.isFinite(n) ? Math.max(0, n) : 0);
                                                }}
                                                className="font-mono text-xs h-8 w-32"
                                            />
                                        </SettingRow>
                                        {/* ─── browser notifications when a run
                finishes — “alarm me if code is completed while I am
                not in the tab”. */}
                                        <SettingRow
                                            icon={<Bell className="size-3.5"/>}
                                            label="Browser notification when a run finishes"
                                            hint="off = never · only when hidden = notify when the IDE tab is in the background (the typical ask) · always = notify even while looking at the IDE"
                                        >
                                            <div className="flex items-center gap-2">
                                                <Select
                                                    value={draft.runNotifyMode}
                                                    onValueChange={(v) => update("runNotifyMode", v as Settings["runNotifyMode"])}
                                                >
                                                    <SelectTrigger className="h-8 w-44 text-xs">
                                                        <SelectValue/>
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        <SelectItem value="off" className="text-xs">Off</SelectItem>
                                                        <SelectItem value="hidden" className="text-xs">Only when tab is
                                                            hidden</SelectItem>
                                                        <SelectItem value="always"
                                                                    className="text-xs">Always</SelectItem>
                                                    </SelectContent>
                                                </Select>
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    className="h-8 text-xs shrink-0"
                                                    disabled={notifyPerm === "granted" || notifyPerm === "unsupported"}
                                                    onClick={async () => {
                                                        const p = await requestRunNotifyPermission();
                                                        setNotifyPerm(p);
                                                        if (p === "granted") {
                                                            toast({
                                                                title: "Notifications enabled",
                                                                description: "Praxam can now alert you when runs finish."
                                                            });
                                                        } else if (p === "denied") {
                                                            toast({
                                                                title: "Notifications blocked",
                                                                description: "Allow notifications for this site in the browser's site settings.",
                                                                variant: "destructive"
                                                            });
                                                        }
                                                    }}
                                                >
                                                    {notifyPerm === "granted" ? "Permission granted" : notifyPerm === "denied" ? "Permission denied" : "Enable notifications"}
                                                </Button>
                                            </div>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Bell className="size-3.5"/>}
                                            label="Notify on failed / stopped runs too"
                                            hint="When off, only successful runs trigger a notification."
                                        >
                                            <Switch
                                                checked={draft.runNotifyOnFailure}
                                                onCheckedChange={(v) => update("runNotifyOnFailure", v)}
                                            />
                                        </SettingRow>
                                        {/* ─── AUTO-SAVE ON RUN — the run guard's opt-in
                ("in the settings add this features with default value of
                off"). While off, running a dirty buffer prompts Save &
                Run / Run saved version; while on the save is quiet. */}
                                        <SettingRow
                                            icon={<Save className="size-3.5"/>}
                                            label="Auto-save on run"
                                            hint="When a run starts and the editor buffer is dirty, save it first instead of showing the unsaved-code prompt (Save & Run / Run saved version). Default OFF — the prompt itself offers this switch."
                                        >
                                            <Switch
                                                checked={draft.autoSaveOnRun === true}
                                                onCheckedChange={(v) => update("autoSaveOnRun", v)}
                                            />
                                        </SettingRow>
                                        {/* ─── the completion chime — same gating as
                the notification but needs NO browser permission (pure
                Web Audio), so it works even with notifications denied. */}
                                        <SettingRow
                                            icon={<Volume2 className="size-3.5"/>}
                                            label="Play a chime when a run finishes"
                                            hint="A soft two-note sound under the same visibility/failure rules as the notification — success rises (E5→A5), failure falls (E4→C4). Works even when browser notifications are blocked."
                                        >
                                            <div className="flex items-center gap-2">
                                                <Switch
                                                    checked={draft.runNotifySound}
                                                    onCheckedChange={(v) => update("runNotifySound", v)}
                                                />
                                                <input
                                                    type="range"
                                                    min={0}
                                                    max={100}
                                                    step={5}
                                                    aria-label="Chime volume"
                                                    value={draft.runNotifyVolume}
                                                    onChange={(e) => update("runNotifyVolume", parseInt(e.target.value, 10))}
                                                    disabled={!draft.runNotifySound}
                                                    className="w-28 accent-primary"
                                                />
                                                <span
                                                    className="text-[10px] font-mono text-muted-foreground w-8 text-right">{draft.runNotifyVolume}%</span>
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    className="h-7 text-[10px] shrink-0 px-2"
                                                    disabled={!draft.runNotifySound}
                                                    onClick={() => playRunChime({
                                                        fileName: "preview.py",
                                                        ok: true,
                                                        killed: false,
                                                        durationMs: 1200
                                                    }, {force: true})}
                                                    title="Preview the chime at the current volume"
                                                >
                                                    Test
                                                </Button>
                                            </div>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Terminal className="size-3.5"/>}
                                            label="Auto-run on file change"
                                            hint="When enabled, the current script re-runs automatically when it changes on disk (requires a watcher connection)."
                                        >
                                            <Switch
                                                checked={draft.autoRunOnFileChange}
                                                onCheckedChange={(v) => update("autoRunOnFileChange", v)}
                                            />
                                        </SettingRow>
                                    </section>

                                    {/* ─── OTHER LANGUAGE RUNTIMES pointer (the "why there
is Other Language Runtimes in Python tab?" — the panel
itself now lives in the Formatting tab). The Python tab
keeps only this compact pointer — Python settings stay
about Python. ─────────────────────────────────────── */}
                                    <section className="space-y-2">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Languages className="size-3"/>
                                            Other language runtimes
                                        </h3>
                                        <p className="text-[11px] leading-relaxed text-muted-foreground">
                                            Every non-Python language (JavaScript, TypeScript, MATLAB, R, shell, Java,
                                            C, C++,
                                            Ruby, PHP, Go, Lua, Perl, Rust, Julia, Kotlin, Swift, PowerShell, Batch,
                                            Zig, Dart,
                                            Groovy, Scala, Elixir, Haskell, Erlang, Clojure, OCaml, F#, GraphQL) lives
                                            in the
                                            Formatting tab — the runtime detection panel with a one-line intro per
                                            language plus
                                            each language&apos;s own formatting options —{" "}
                                            <button
                                                type="button"
                                                className="font-medium text-emerald-600 underline underline-offset-2 hover:opacity-80 dark:text-emerald-400"
                                                onClick={() => {
                                                    // DIRECT tab switch (the Tabs are controlled — this
                                                    // always lands, even if a stale radix trigger mount
                                                    // missed the click), then scroll the Formatting
                                                    // trigger into view inside the one-row strip (the
                                                    // user's "this link should direct me to the
                                                    // formatting tab").
                                                    setTab("formatting");
                                                    const el = document.querySelector("[data-settings-tab='formatting']") as HTMLElement | null;
                                                    el?.scrollIntoView({
                                                        block: "nearest",
                                                        inline: "center",
                                                        behavior: "smooth"
                                                    });
                                                }}
                                            >
                                                open the Formatting tab
                                            </button>
                                            .
                                        </p>
                                    </section>

                                    {/* ── Type checking power mode ───────────────────────── */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <ShieldCheck className="size-3"/>
                                            Type checking
                                        </h3>
                                        <SettingRow
                                            icon={<ShieldCheck className="size-3.5"/>}
                                            label="Type checking power mode"
                                            hint="Beyond the bare mypy pass: type inlay hints in the editor, quick-fixes in Problems, and strictness profiles."
                                        >
                                            <Switch
                                                checked={draft.typeCheckEnabled !== false}
                                                onCheckedChange={(v) => update("typeCheckEnabled", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Gauge className="size-3.5"/>}
                                            label="Strictness profile"
                                            hint="loose ignores missing imports; standard is the mypy default; strict enables --strict."
                                        >
                                            <Select
                                                value={draft.typeCheckProfile ?? "standard"}
                                                onValueChange={(v) => update("typeCheckProfile", v as "loose" | "standard" | "strict")}
                                            >
                                                <SelectTrigger className="h-7 w-36 text-xs">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="loose">loose</SelectItem>
                                                    <SelectItem value="standard">standard</SelectItem>
                                                    <SelectItem value="strict">strict</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Zap className="size-3.5"/>}
                                            label="Mypy daemon (dmypy)"
                                            hint="Re-checks take milliseconds instead of a cold run; falls back to plain mypy when the daemon is unavailable."
                                        >
                                            <Switch
                                                checked={draft.typeCheckDaemon !== false}
                                                onCheckedChange={(v) => update("typeCheckDaemon", v)}
                                            />
                                        </SettingRow>
                                    </section>

                                    {/* ── Profiling ───────────────────────────────────────── */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Gauge className="size-3"/>
                                            Profiling
                                        </h3>
                                        <SettingRow
                                            icon={<Gauge className="size-3.5"/>}
                                            label="Profiler mode"
                                            hint="What Run ▸ Line & Memory Profile records. The gutter heat strip shows per-line timing; tracemalloc adds per-function memory deltas."
                                        >
                                            <Select
                                                value={draft.profilerMode ?? "both"}
                                                onValueChange={(v) => update("profilerMode", v as "line" | "memory" | "both")}
                                            >
                                                <SelectTrigger className="h-7 w-36 text-xs">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="line">line timing</SelectItem>
                                                    <SelectItem value="memory">memory</SelectItem>
                                                    <SelectItem value="both">both</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                    </section>

                                    {/* ── Docstrings ──────────────────────────────────────── */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <BookOpen className="size-3"/>
                                            Docstrings
                                        </h3>
                                        <SettingRow
                                            icon={<BookOpen className="size-3.5"/>}
                                            label="Docstring style"
                                            hint="The style the Docstring Studio generates and repairs."
                                        >
                                            <Select
                                                value={draft.docstringStyle ?? "google"}
                                                onValueChange={(v) => update("docstringStyle", v as "google" | "numpy" | "sphinx")}
                                            >
                                                <SelectTrigger className="h-7 w-36 text-xs">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="google">Google</SelectItem>
                                                    <SelectItem value="numpy">NumPy</SelectItem>
                                                    <SelectItem value="sphinx">Sphinx</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                    </section>

                                    {/* ── Testing ─────────────────────────────────────────── */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <FlaskConical className="size-3"/>
                                            Testing
                                        </h3>
                                        <SettingRow
                                            icon={<FlaskConical className="size-3.5"/>}
                                            label="Branch coverage"
                                            hint="Run with Coverage also lists the main file's UNEXECUTED branch-decision lines (if / elif / while / for / except / case) in the Coverage tab — clickable jumps."
                                        >
                                            <Switch
                                                checked={draft.coverageBranch === true}
                                                onCheckedChange={(v) => update("coverageBranch", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Percent className="size-3.5"/>}
                                            label="Coverage fail-under threshold"
                                            hint="The Coverage tab computes the run file's statement % and turns it red (with a jump-to-first-uncovered link) below this percent. 0 = off."
                                        >
                                            <Input
                                                type="number"
                                                min={0}
                                                max={100}
                                                value={String(draft.coverageFailUnder ?? 0)}
                                                onChange={(e) => update("coverageFailUnder", Math.max(0, Math.min(100, Number(e.target.value) || 0)))}
                                                className="h-7 w-20 text-xs"
                                                aria-label="Coverage fail-under percent"
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<FlaskConical className="size-3.5"/>}
                                            label="Property-based tests (Hypothesis)"
                                            hint="The Property section in the Tests panel: scaffold strategies from signatures, run with shrink sequences, promote counterexamples to regression tests."
                                        >
                                            <Switch
                                                checked={draft.hypothesisEnabled !== false}
                                                onCheckedChange={(v) => update("hypothesisEnabled", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<GraduationCap className="size-3.5"/>}
                                            label="Tutor view suggestions"
                                            hint="Auto-suggest Run with Tutor View when opening files in Getting Started folders."
                                        >
                                            <Switch
                                                checked={draft.tutorViewSuggestions !== false}
                                                onCheckedChange={(v) => update("tutorViewSuggestions", v)}
                                            />
                                        </SettingRow>
                                    </section>
                                </TabsContent>

                                {/* Capture section */}
                                <TabsContent value="capture"
                                             className="space-y-2.5 mt-3 [&>section+section]:mt-4 [&>section+section]:border-t [&>section+section]:pt-3">
                                    {/* ── CAPTURE TAB SPLIT "Capture" used to mean two
              unrelated things in one tab — Python RUN capture (the
              Vars / DataFrames / Coverage tabs a run grows) and the
              SCREENSHOT camera. The tab now carries TWO clearly-labeled
              sections; every screenshot entry uses the word
              "Screenshot" so the two families never blur again.
              The Python side was also SIMPLIFIED from the dense
              three-level model (preset chips + toggles + a live
              summary) to PLAIN TOGGLES — the one-off presets live in
              the per-run Capture picker where they belong. */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Database className="size-3"/>
                                            Python Run Capture
                                        </h3>
                                        <p className="text-[11px] leading-relaxed text-muted-foreground">
                                            Every Python run can capture extra artifacts and show them as tabs in the
                                            Output panel below the editor. Pick what the <strong>default</strong> run
                                            captures here — the per-run <strong>Capture picker</strong> in the
                                            run-input strip below the editor tabs (with Stdin / Args / Env, for Python
                                            files) can still override any of the three for one run only, with its own
                                            presets and a Make-default button.
                                        </p>
                                        <SettingRow
                                            icon={<Eye className="size-3.5"/>}
                                            label="Inspect variables at exit"
                                            hint="After a run finishes, the Output panel grows a Vars tab — the final value of every variable in the script's __main__ namespace."
                                        >
                                            <Switch
                                                checked={draft.inspectVariables}
                                                onCheckedChange={(v) => update("inspectVariables", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Database className="size-3.5"/>}
                                            label="Capture DataFrames (pandas HTML repr)"
                                            hint="pandas variables render as styled HTML tables in the Output panel's DataFrames tab — the exact to_html() view, no extra code needed in the script."
                                        >
                                            <Switch
                                                checked={draft.captureDataframes}
                                                onCheckedChange={(v) => update("captureDataframes", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Crosshair className="size-3.5"/>}
                                            label="Trace code coverage (slower)"
                                            hint="Every run traces which lines executed and the Output panel grows a Coverage tab with the line-by-line report. Adds overhead to each run — the per-run Capture picker in the run-input strip is the better place for one-off coverage."
                                        >
                                            <Switch
                                                checked={draft.traceCoverage}
                                                onCheckedChange={(v) => update("traceCoverage", v)}
                                            />
                                        </SettingRow>
                                        {/* SNAPSHOT PROVENANCE — the watermark-ish
                                            note that travels inside published
                                            snapshots. */}
                                        <SettingRow
                                            icon={<FileText className="size-3.5"/>}
                                            label="Snapshot provenance note"
                                            hint="Published snapshots carry a small praxam-snapshot-info.txt inside the payload naming the source project, the publish date and the app version. Off keeps snapshots anonymous."
                                        >
                                            <Switch
                                                checked={draft.snapshotProvenance !== false}
                                                onCheckedChange={(v) => update("snapshotProvenance", v)}
                                            />
                                        </SettingRow>
                                    </section>

                                    {/* ── SCREENSHOT CAPTURE — the top-right camera quick-action's
three capture kinds, plain rows + one Make Default button
per kind (writes the defaultCaptureMode setting the
camera button reads), plus the storage defaults (DPI +
file extension) the Screenshot Studio modal seeds from.
Labels all use the word "Screenshot". */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Camera className="size-3"/>
                                            Screenshot Capture
                                        </h3>
                                        <p className="text-[11px] leading-relaxed text-muted-foreground">
                                            The screenshot camera in the header's top-right action cluster (next to
                                            Run) is a split button — the camera itself fires the DEFAULT capture kind
                                            picked here, and the small chevron next to it opens a mode picker for
                                            one-off kinds (a check marks the default). Each capture opens the
                                            Screenshot Studio with the shot already firing (Save To File / Download /
                                            Copy there).
                                        </p>
                                        {([
                                            {
                                                mode: "window" as const,
                                                icon: <Camera className="size-3.5"/>,
                                                label: "Screenshot of the IDE window",
                                                hint: "The IDE's own workspace region, rasterized from the live DOM — the capture stays inside the app (no OS window picker).",
                                            },
                                            {
                                                mode: "code" as const,
                                                icon: <FileCode2 className="size-3.5"/>,
                                                label: "Screenshot of the whole file",
                                                hint: "Render the ENTIRE open file into a single PNG — filename header, line numbers, syntax-tinted.",
                                            },
                                            {
                                                mode: "selection" as const,
                                                icon: <Crosshair className="size-3.5"/>,
                                                label: "Screenshot of a dragged region",
                                                hint: "Freeze the IDE, drag a scissors-style rectangle over the frame, snip exactly that region — fully internal, never the PC screen.",
                                            },
                                        ]).map((row) => {
                                            const active = (draft.defaultCaptureMode ?? "window") === row.mode;
                                            return (
                                                <SettingRow key={row.mode} icon={row.icon} label={row.label}
                                                            hint={row.hint}>
                                                    <Button
                                                        variant={active ? "default" : "outline"}
                                                        size="sm"
                                                        className="h-7 gap-1 px-2 text-[10px]"
                                                        onClick={() => update("defaultCaptureMode", row.mode)}
                                                        disabled={active}
                                                        title={
                                                            active
                                                                ? "This is the camera button's default capture kind"
                                                                : "Make this the camera button's default capture kind (the dropdown still allows one-off picks)"
                                                        }
                                                    >
                                                        {active && <CircleCheck className="size-3 shrink-0"/>}
                                                        {active ? "Default" : "Make Default"}
                                                    </Button>
                                                </SettingRow>
                                            );
                                        })}
                                        {/* screenshot THEME — the palette of rendered code shots: a
                full named-palette registry (One Dark, One Light, Nord,
                Monokai, Dracula, Gruvbox, Solarized, GitHub, Tokyo
                Night, Rosé Pine, High Contrast…) + Auto. The composer's
                Theme picker overrides per shot and remembers it. */}
                                        <SettingRow
                                            icon={<Palette className="size-3.5"/>}
                                            label="Screenshot theme"
                                            hint="Palette of rendered code screenshots — Auto follows the app theme at shot time; every named palette is also selectable live in the Screenshot Composer"
                                        >
                                            <Select
                                                value={(() => {
                                                    const v = draft.shotTheme ?? "auto";
                                                    if (v === "light") return "one-light";
                                                    if (v === "dark") return "one-dark";
                                                    return v;
                                                })()}
                                                onValueChange={(v) => update("shotTheme", v)}
                                            >
                                                <SelectTrigger className="h-8 w-44 text-xs"
                                                               aria-label="Screenshot theme">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent className="max-h-72">
                                                    <SelectItem value="auto" className="text-xs">
                                                        Auto — follow the app theme
                                                    </SelectItem>
                                                    {SHOT_PALETTES.map((p) => (
                                                        <SelectItem key={p.id} value={p.id} className="text-xs">
                      <span className="inline-flex items-center gap-2">
                        <span
                            className="inline-block size-3 rounded-sm border border-foreground/10"
                            style={{backgroundColor: p.palette.bg}}
                            aria-hidden="true"
                        />
                          {p.label}
                      </span>
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        {/* JPEG / WebP quality — the lossy-encode knob (PNG ignores). */}
                                        <SettingRow
                                            icon={<Crop className="size-3.5"/>}
                                            label="Screenshot image quality"
                                            hint="JPEG / WebP encode quality for saved screenshots (PNG is lossless and ignores this). Lower = smaller files, higher = crisper text."
                                        >
                                            <div className="flex items-center gap-2">
                                                <Input
                                                    type="range"
                                                    min={50}
                                                    max={100}
                                                    step={1}
                                                    value={Math.round((draft.shotImageQuality ?? 0.92) * 100)}
                                                    onChange={(e) => update("shotImageQuality", parseInt(e.target.value, 10) / 100)}
                                                    className="w-28 h-7 p-0 acc-[color:var(--primary)]"
                                                    aria-label="Screenshot image quality percent"
                                                />
                                                <span className="text-xs tabular-nums w-10 text-right">
                  {Math.round((draft.shotImageQuality ?? 0.92) * 100)}%
                </span>
                                            </div>
                                        </SettingRow>
                                        {/* storage defaults — the Screenshot Studio modal reads these on
                every open and can override them per capture. */}
                                        <SettingRow
                                            icon={<Crop className="size-3.5"/>}
                                            label="Screenshot storage DPI"
                                            hint="Pixel density of saved screenshots — 300 DPI (default) stores the image at ≈3.1× the on-screen pixels and embeds the density in PNG / JPEG exports"
                                        >
                                            <Select
                                                value={String(draft.screenshotDpi ?? 300)}
                                                onValueChange={(v) => update("screenshotDpi", parseInt(v, 10))}
                                            >
                                                <SelectTrigger className="h-8 w-36 text-xs"
                                                               aria-label="Screenshot storage DPI">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {/* Ten DPI levels — the common print/retina steps
                      between 96 and 300 included (120 · 144 · 220 ·
                      400); 300 stays the default. */}
                                                    {[72, 96, 120, 144, 192, 220, 300, 400, 600].map((d) => (
                                                        <SelectItem key={d} value={String(d)} className="text-xs">
                                                            {d} DPI{d === 300 ? " · default" : ""}
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<FileImage className="size-3.5"/>}
                                            label="Screenshot file extension"
                                            hint="Format of saved / downloaded screenshots (.png lossless · .jpg smaller · .webp smallest); the clipboard always pastes PNG"
                                        >
                                            <Select
                                                value={draft.screenshotFormat ?? "png"}
                                                onValueChange={(v) => update("screenshotFormat", v as "png" | "jpeg" | "webp")}
                                            >
                                                <SelectTrigger className="h-8 w-28 text-xs"
                                                               aria-label="Screenshot file extension">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="png" className="text-xs">.png —
                                                        lossless</SelectItem>
                                                    <SelectItem value="jpeg" className="text-xs">.jpg —
                                                        smaller</SelectItem>
                                                    <SelectItem value="webp" className="text-xs">.webp —
                                                        smallest</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                    </section>
                                </TabsContent>

                                {/* Media tab — slideshow timing + gallery
              behavior. The values feed the data-file-browser gallery
              preview and the image toolbox slideshow (settings.ts
              store keys slideshow*). */}
                                <TabsContent value="media"
                                             className="space-y-2.5 mt-3 [&>section+section]:mt-4 [&>section+section]:border-t [&>section+section]:pt-3">
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Images className="size-3"/>
                                            Slideshow
                                        </h3>
                                        <SettingRow icon={<TimerIcon className="size-3.5"/>} label="Seconds per image"
                                                    hint="How long each image stays on screen (1–60 s)">
                                            <Select
                                                value={String(draft.slideshowIntervalSeconds ?? 3)}
                                                onValueChange={(v) => update("slideshowIntervalSeconds", parseInt(v, 10))}
                                            >
                                                <SelectTrigger className="h-8 w-20 text-xs"
                                                               aria-label="Seconds per image">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {[1, 2, 3, 4, 5, 8, 10, 15, 30, 60].map((n) => (
                                                        <SelectItem key={n} value={String(n)}
                                                                    className="text-xs">{n}s</SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        <SettingRow icon={<Wand2 className="size-3.5"/>} label="Transition"
                                                    hint="Animation between two slideshow images">
                                            <Select
                                                value={draft.slideshowTransition ?? "fade"}
                                                onValueChange={(v) => update("slideshowTransition", v as "none" | "fade" | "slide")}
                                            >
                                                <SelectTrigger className="h-8 w-28 text-xs"
                                                               aria-label="Slideshow transition">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="none" className="text-xs">None</SelectItem>
                                                    <SelectItem value="fade" className="text-xs">Fade</SelectItem>
                                                    <SelectItem value="slide" className="text-xs">Slide</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        <SettingRow icon={<Repeat className="size-3.5"/>} label="Loop"
                                                    hint="Restart from the first image after the last one; off = stop at the end">
                                            <Switch
                                                checked={draft.slideshowLoop !== false}
                                                onCheckedChange={(v) => update("slideshowLoop", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow icon={<Play className="size-3.5"/>} label="Auto-start"
                                                    hint="Begin playing when the media gallery opens">
                                            <Switch
                                                checked={draft.slideshowAutoStart === true}
                                                onCheckedChange={(v) => update("slideshowAutoStart", v)}
                                            />
                                        </SettingRow>
                                    </section>

                                    {/* media PLAYBACK defaults — applied by the media
              tools (video + audio) when a file opens; manual changes
              during playback still win afterwards. The TabsContent
              class chain above draws the section divider automatically
              (`[&>section+section]:mt-5 border-t pt-4`). */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Gauge className="size-3"/>
                                            Playback defaults
                                        </h3>
                                        <SettingRow icon={<Gauge className="size-3.5"/>} label="Playback rate"
                                                    hint="Applied when a video / audio file opens (0.25–4×)">
                                            <Select
                                                value={String(draft.mediaDefaultPlaybackRate ?? 1)}
                                                onValueChange={(v) => update("mediaDefaultPlaybackRate", parseFloat(v))}
                                            >
                                                <SelectTrigger className="h-8 w-20 text-xs"
                                                               aria-label="Default playback rate">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {[0.25, 0.5, 1, 1.5, 2, 3, 4].map((r) => (
                                                        <SelectItem key={r} value={String(r)}
                                                                    className="text-xs">{r}×</SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        <SettingRow icon={<Play className="size-3.5"/>} label="Autoplay"
                                                    hint="Start playing automatically when a media file opens (the browser may refuse unmuted autoplay)">
                                            <Switch
                                                checked={draft.mediaAutoplay === true}
                                                onCheckedChange={(v) => update("mediaAutoplay", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow icon={<Volume2 className="size-3.5"/>} label="Default volume"
                                                    hint="Initial volume for the media player (0–100%)">
                                            <div className="flex items-center gap-2">
                                                <input
                                                    type="range"
                                                    min={0}
                                                    max={100}
                                                    step={5}
                                                    aria-label="Default media volume"
                                                    value={draft.mediaDefaultVolume ?? 100}
                                                    onChange={(e) => update("mediaDefaultVolume", parseInt(e.target.value, 10))}
                                                    className="w-28 accent-primary"
                                                />
                                                <span
                                                    className="text-[10px] font-mono text-muted-foreground w-8 text-right">{draft.mediaDefaultVolume ?? 100}%</span>
                                            </div>
                                        </SettingRow>
                                        <SettingRow icon={<Repeat className="size-3.5"/>} label="Loop by default"
                                                    hint="Turn on Repeat (loop the current media) when a file opens">
                                            <Switch
                                                checked={draft.mediaLoopByDefault === true}
                                                onCheckedChange={(v) => update("mediaLoopByDefault", v)}
                                            />
                                        </SettingRow>
                                    </section>
                                </TabsContent>

                                {/* ── EXPORT ("export EVERYTHING") — which sections
              every report export bundles. The user's ask: "make this
              configurable also in the settings and by default all are
              exported; it is like selecting which to be exported
              (default checked)". A missing key in exportSections means
              INCLUDED, so the map starts EMPTY and every box renders
              ticked; unticking stores false, and the one-click reset
              clears the map back to the all-on default. */}
                                <TabsContent value="export"
                                             className="space-y-2.5 mt-3 [&>section+section]:mt-4 [&>section+section]:border-t [&>section+section]:pt-3">
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Download className="size-3"/>
                                            Export sections
                                        </h3>
                                        <p className="text-[11px] leading-relaxed text-muted-foreground">
                                            Every report export — <strong>HTML, PDF, Markdown, TXT, JSON,
                                            LaTeX, RST</strong> and the <strong>session report</strong> — bundles ALL of the
                                            sections ticked below at once. A surface with nothing recorded this
                                            session (no notes yet, no attached kernel, no tutor trace…) is simply
                                            skipped, so an export never fails because a tab was empty.
                                        </p>
                                        <SettingRow
                                            icon={<Download className="size-3.5"/>}
                                            label="Export sections (choose what every export bundles)"
                                            hint="Untick anything you never want riding along; the toast after each export lists exactly what shipped."
                                        >
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="h-7 text-xs"
                                                title="Clear the map back to the default — every section included"
                                                onClick={() => update("exportSections", {})}
                                            >
                                                Turn everything on (default)
                                            </Button>
                                        </SettingRow>
                                    </section>
                                    {[
                                        {
                                            title: "Document",
                                            icon: <FileCode2 className="size-3"/>,
                                            ids: ["source", "output", "figures"] as const,
                                        },
                                        {
                                            title: "Panel tabs",
                                            icon: <ListOrdered className="size-3"/>,
                                            ids: ["notes", "todos", "tasks", "variables", "async"] as const,
                                        },
                                        {
                                            title: "Run surfaces",
                                            icon: <Play className="size-3"/>,
                                            ids: ["replay", "tutor", "profile"] as const,
                                        },
                                    ].map((group) => (
                                        <section key={group.title} className="space-y-1.5">
                                            <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                                {group.icon}
                                                {group.title}
                                            </h3>
                                            {group.ids.map((id) => {
                                                // Missing key = INCLUDED (default-checked).
                                                const included = draft.exportSections?.[id] !== false;
                                                return (
                                                    <label
                                                        key={id}
                                                        htmlFor={`export-section-${id}`}
                                                        className="flex items-start gap-2.5 rounded py-1.5 px-1 -mx-1 cursor-pointer hover:bg-accent/40 transition-colors"
                                                    >
                                                        <Checkbox
                                                            id={`export-section-${id}`}
                                                            checked={included}
                                                            onCheckedChange={(v) =>
                                                                update("exportSections", {
                                                                    ...(draft.exportSections ?? {}),
                                                                    [id]: v === true,
                                                                })
                                                            }
                                                            className="mt-0.5"
                                                        />
                                                        <span className="text-xs leading-relaxed min-w-0">
                                                            {EXPORT_SECTION_LABELS[id]}
                                                        </span>
                                                    </label>
                                                );
                                            })}
                                        </section>
                                    ))}
                                    {/* A completeness guard rendered from the registry itself —
                  if a new section id ever lands in EXPORT_SECTION_IDS
                  without a group above, it shows here instead of
                  silently never being configurable. */}
                                    {(() => {
                                        const grouped = new Set([
                                            "source", "output", "figures",
                                            "notes", "todos", "tasks", "variables", "async",
                                            "replay", "tutor", "profile",
                                        ]);
                                        const orphans = EXPORT_SECTION_IDS.filter((id) => !grouped.has(id));
                                        if (orphans.length === 0) return null;
                                        return (
                                            <section className="space-y-1.5">
                                                <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                                    <Tags className="size-3"/>
                                                    Other
                                                </h3>
                                                {orphans.map((id) => (
                                                    <label
                                                        key={id}
                                                        htmlFor={`export-section-${id}`}
                                                        className="flex items-start gap-2.5 rounded py-1.5 px-1 -mx-1 cursor-pointer hover:bg-accent/40 transition-colors"
                                                    >
                                                        <Checkbox
                                                            id={`export-section-${id}`}
                                                            checked={draft.exportSections?.[id] !== false}
                                                            onCheckedChange={(v) =>
                                                                update("exportSections", {
                                                                    ...(draft.exportSections ?? {}),
                                                                    [id]: v === true,
                                                                })
                                                            }
                                                            className="mt-0.5"
                                                        />
                                                        <span className="text-xs leading-relaxed min-w-0">
                                                            {EXPORT_SECTION_LABELS[id] ?? id}
                                                        </span>
                                                    </label>
                                                ))}
                                            </section>
                                        );
                                    })()}
                                </TabsContent>

                                {/* Editor section was here in the original, but a SECOND
<TabsContent value="editor"> block lower down caused both
to render simultaneously (duplicate controls). The first
block has been removed and its unique field
(defaultOutputTheme) has been merged into the surviving
block below. */}

                                {/* Navigation section */}
                                <TabsContent value="nav"
                                             className="space-y-2.5 mt-3 [&>section+section]:mt-4 [&>section+section]:border-t [&>section+section]:pt-3">
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Search className="size-3"/>
                                            Navigation
                                        </h3>
                                        <SettingRow icon={<Search className="size-3.5"/>}
                                                    label="Full-text search by default in palette">
                                            <Switch
                                                checked={draft.fullTextSearchByDefault}
                                                onCheckedChange={(v) => update("fullTextSearchByDefault", v)}
                                            />
                                        </SettingRow>
                                        {/* ── MENU TOOLTIPS — the styled hover cards + native
                             title fallbacks over the menu bar's menus and
                             menu items (menu-bar.tsx consumes the setting
                             live via praxam:settings-saved). */}
                                        <SettingRow
                                            icon={<MousePointerClick className="size-3.5"/>}
                                            label="Menu tooltips"
                                            hint="The hover tooltips over the menu bar's menus and menu items. Off by default; on enables the hover cards and their native title fallbacks."
                                        >
                                            <Switch
                                                checked={draft.menuTooltips === true}
                                                onCheckedChange={(v) => update("menuTooltips", v)}
                                            />
                                        </SettingRow>
                                        {/* ── REOPEN LAST PROJECT — the refresh/reopen fix:
                             on by default, a relaunch re-enters the project
                             that was active when the app closed. */}
                                        <SettingRow
                                            icon={<History className="size-3.5"/>}
                                            label="Reopen the last project on launch"
                                            hint="A refresh or an app relaunch lands back in the project that was active when it closed, instead of the 'No project open' state. On by default; off keeps the start-unloaded behavior."
                                        >
                                            <Switch
                                                checked={draft.restoreLastProject !== false}
                                                onCheckedChange={(v) => update("restoreLastProject", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow icon={<GitBranch className="size-3.5"/>}
                                                    label="Show git status badges (requires git repo)">
                                            <Switch
                                                checked={draft.showGitStatus}
                                                onCheckedChange={(v) => update("showGitStatus", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow icon={<ShieldCheck className="size-3.5"/>}
                                                    label="Run an AI review before committing"
                                                    hint="Git ▸ Commit… first opens the AI review of the working diff, with the commit dialog underneath. Reviews only run when an AI provider is configured — point it at a local model (Ollama / LM Studio via the OpenAI-compatible base URL) and nothing leaves the machine.">
                                            <Switch
                                                checked={draft.aiReviewBeforeCommit === true}
                                                onCheckedChange={(v) => update("aiReviewBeforeCommit", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow icon={<TerminalSquare className="size-3.5"/>}
                                                    label="Runtime provisioning (guided installs)"
                                                    hint="When a run hits a missing language runtime, show the guided provisioning card with the exact per-platform install command instead of a dead-end error. The IDE never installs anything by itself.">
                                            <Switch
                                                checked={draft.runtimeProvisioning !== "off"}
                                                onCheckedChange={(v) => update("runtimeProvisioning", v ? "prompt" : "off")}
                                            />
                                        </SettingRow>
                                        <SettingRow icon={<Search className="size-3.5"/>}
                                                    label="Show file size in dropdown">
                                            <Switch
                                                checked={draft.showFileSizeInDropdown}
                                                onCheckedChange={(v) => update("showFileSizeInDropdown", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow icon={<Search className="size-3.5"/>}
                                                    label="Show last-run status dot in dropdown">
                                            <Switch
                                                checked={draft.showLastRunStatusInDropdown}
                                                onCheckedChange={(v) => update("showLastRunStatusInDropdown", v)}
                                            />
                                        </SettingRow>
                                        {/* ── workspace niceties ──
 (the breadcrumb-bar toggle was removed with the
                bar itself — the toolbar already shows folder ▸ file.) */}
                                        <SettingRow
                                            icon={<Search className="size-3.5"/>}
                                            label="Restore the last session on reload"
                                            hint="Auto: every refresh reopens your tabs, unsaved buffers and panel layout. Ask: start clean, and the welcome card offers a one-click reopen. Off: always start clean."
                                        >
                                            <Select
                                                value={draft.sessionRestore}
                                                onValueChange={(v) => update("sessionRestore", v as "auto" | "ask" | "off")}
                                            >
                                                <SelectTrigger className="h-7 w-36 text-xs" aria-label="Session restore mode">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="auto">Restore automatically</SelectItem>
                                                    <SelectItem value="ask">Ask on the welcome card</SelectItem>
                                                    <SelectItem value="off">Never restore</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Search className="size-3.5"/>}
                                            label="Word count in the footer"
                                            hint="Shows words · characters · reading time for the active file next to Ln/Col."
                                        >
                                            <Switch
                                                checked={draft.showWordCountInFooter}
                                                onCheckedChange={(v) => update("showWordCountInFooter", v)}
                                            />
                                        </SettingRow>
                                    </section>
                                    {/* ── TOP-RIGHT QUICK ACTIONS ───────────────────────────. One switch
per quick-action button on the menu bar's right edge —
the Developer Toolbox icon sits NEXT TO the screenshot
camera there. A switch stores false in the
topRightQuickActions map (Settings → Nav); every key
defaults to shown. The section carries the search-jump
anchor for its index entry. */}
                                    <section className="space-y-2.5" id="setting-row-topRightQuickActions">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Wrench className="size-3"/>
                                            Top-right quick actions
                                        </h3>
                                        <p className="text-[11px] leading-relaxed text-muted-foreground">
                                            Choose which quick-action buttons the menu bar&apos;s right edge shows.
                                            Every
                                            switched-off button disappears from the bar instantly — the nineteen
                                            opt-in extras below start hidden and appear only when switched on; their
                                            actions stay available in the menus. With everything on, the cluster pans
                                            horizontally (wheel / middle-click drag / Shift+wheel).
                                        </p>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6">
                                            {(
                                                [
                                                    {
                                                        id: "run",
                                                        label: "Run",
                                                        hint: "The Run button (plus the pinned entry-point badge)."
                                                    },
                                                    {
                                                        id: "jump",
                                                        label: "Jump to anything",
                                                        hint: "Ctrl+Shift+J — pinned tabs, favorites, recents, last runs."
                                                    },
                                                    {
                                                        id: "screenshot",
                                                        label: "Screenshots",
                                                        hint: "The camera dropdown — Screenshot: window / code / region."
                                                    },
                                                    {
                                                        id: "toolbox",
                                                        label: "Developer Toolbox",
                                                        hint: "The toolbox icon next to the camera — one click, Tools ▸ Developer Toolbox."
                                                    },
                                                    {
                                                        id: "layout",
                                                        label: "Layout presets",
                                                        hint: "The preset picker dropdown."
                                                    },
                                                    {
                                                        id: "terminal",
                                                        label: "Terminal toggle",
                                                        hint: "Shows / hides the bottom terminal panel (Ctrl+`)."
                                                    },
                                                    {
                                                        id: "search",
                                                        label: "Search",
                                                        hint: "The script search dialog (Ctrl+K)."
                                                    },
                                                    {
                                                        id: "ai",
                                                        label: "AI chat",
                                                        hint: "Opens / closes the AI chat sidebar."
                                                    },
                                                    {
                                                        id: "history",
                                                        label: "Run history",
                                                        hint: "The history list (⌘⇧H) with its count badge."
                                                    },
                                                    {
                                                        id: "refresh",
                                                        label: "Refresh",
                                                        hint: "Refreshes the project tree (⌘⇧R)."
                                                    },
                                                    {
                                                        id: "settings",
                                                        label: "Settings",
                                                        hint: "Opens this dialog (⌘,)."
                                                    },
                                                    {
                                                        id: "theme",
                                                        label: "Theme picker",
                                                        hint: "The interface-theme dropdown (Light, Dark, One Dark, Nord, Dracula…)."
                                                    },
                                                    {
                                                        id: "project",
                                                        label: "Active-project chip",
                                                        hint: "The little chip naming the active project."
                                                    },
                                                    // ── the eight opt-in extras: unlike the 13 defaults above (shown
                                                    // unless the switch is false), these render NOTHING until the
                                                    // switch holds an explicit true — menu-bar's qaExtra() gate hides
                                                    // the button entirely while off
                                                    // when it is OFF, they should be hidden from the navbar"). The
                                                    // switch list and the navbar buttons stay 1:1 in sync.
                                                    {
                                                        id: "palette",
                                                        label: "Command palette",
                                                        hint: "⌘⇧P — off by default; flip on to show the button on the bar."
                                                    },
                                                    {
                                                        id: "distractionFree",
                                                        label: "Distraction-free",
                                                        hint: "⇧F11 — off by default; flip on to show the button on the bar."
                                                    },
                                                    {
                                                        id: "runQueue",
                                                        label: "Run queue",
                                                        hint: "The queued-runs dialog — off by default; flip on to show the button on the bar."
                                                    },
                                                    {
                                                        id: "scheduler",
                                                        label: "Scheduled runs",
                                                        hint: "The cron scheduler dialog — off by default; flip on to show the button on the bar."
                                                    },
                                                    {
                                                        id: "goToFile",
                                                        label: "Go to file",
                                                        hint: "⌘T file jumper — off by default; flip on to show the button on the bar."
                                                    },
                                                    {
                                                        id: "bookmarks",
                                                        label: "Bookmarks",
                                                        hint: "Favorites + line bookmarks — off by default; flip on to show the button on the bar."
                                                    },
                                                    {
                                                        id: "dependencyManager",
                                                        label: "Dependency Manager",
                                                        hint: "pip package browser — off by default; flip on to show the button on the bar."
                                                    },
                                                    {
                                                        id: "jumpList",
                                                        label: "Jump list",
                                                        hint: "Symbols + outline places in the open file — off by default; flip on to show the button on the bar."
                                                    },
                                                    {
                                                        id: "projectSymbols",
                                                        label: "Go to symbol in project",
                                                        hint: "Project-wide symbol search — off by default; flip on to show the button on the bar."
                                                    },
                                                    {
                                                        id: "snippets",
                                                        label: "Snippets palette",
                                                        hint: "Ctrl+/ snippet inserter — off by default; flip on to show the button on the bar."
                                                    },
                                                    {
                                                        id: "snippetManager",
                                                        label: "Snippet Manager",
                                                        hint: "The snippet library CRUD + import / export packs — off by default; flip on to show the button on the bar."
                                                    },
                                                    {
                                                        id: "localHistory",
                                                        label: "Local file history",
                                                        hint: "Per-file save snapshots + rollback — off by default; flip on to show the button on the bar."
                                                    },
                                                    {
                                                        id: "gitLog",
                                                        label: "Commit history",
                                                        hint: "The Git log dialog — off by default; flip on to show the button on the bar."
                                                    },
                                                    {
                                                        id: "gitDiff",
                                                        label: "Git changes",
                                                        hint: "The Git Diff tab with a modified-count badge — off by default; flip on to show the button on the bar."
                                                    },
                                                    {
                                                        id: "chartPreview",
                                                        label: "Chart preview",
                                                        hint: "Instant chart from the current CSV's X/Y columns — off by default; flip on to show the button on the bar."
                                                    },
                                                    {
                                                        id: "sqlWorkbench",
                                                        label: "SQLite workbench",
                                                        hint: "Pick a .db file, browse the schema, run read-only queries — off by default; flip on to show the button on the bar."
                                                    },
                                                    {
                                                        id: "fullscreen",
                                                        label: "Fullscreen",
                                                        hint: "F11 browser fullscreen — off by default; flip on to show the button on the bar."
                                                    },
                                                    {
                                                        id: "shortcutTrainer",
                                                        label: "Shortcut trainer",
                                                        hint: "Practice the keyboard shortcuts with instant feedback — off by default; flip on to show the button on the bar."
                                                    },
                                                    {
                                                        id: "shortcuts",
                                                        label: "Keyboard shortcuts",
                                                        hint: "The full shortcuts reference dialog — off by default; flip on to show the button on the bar."
                                                    },
                                                ] as const
                                            ).map((qa) => {
                                                const shown = draft.topRightQuickActions?.[qa.id] !== false;
                                                // the nineteen extras need an explicit true (they default
                                                // OFF — while off, the navbar button is HIDDEN, not
                                                // greyed; its action stays in the menus).
                                                const extra = ["palette", "distractionFree", "runQueue", "scheduler", "goToFile", "bookmarks", "dependencyManager", "jumpList", "projectSymbols", "snippets", "snippetManager", "localHistory", "gitLog", "gitDiff", "chartPreview", "sqlWorkbench", "fullscreen", "shortcutTrainer", "shortcuts"].includes(qa.id);
                                                const enabled = extra
                                                    ? draft.topRightQuickActions?.[qa.id] === true
                                                    : shown;
                                                return (
                                                    <SettingRow
                                                        key={qa.id}
                                                        icon={<Wrench className="size-3.5"/>}
                                                        label={qa.label}
                                                        hint={qa.hint}
                                                    >
                                                        <Switch
                                                            checked={enabled}
                                                            onCheckedChange={(v) => {
                                                                const next = {...(draft.topRightQuickActions ?? {})};
                                                                if (extra) {
                                                                    // explicit true / removed — never a bare
                                                                    // false (which the 13 defaults interpret as
                                                                    // "shown").
                                                                    if (v) next[qa.id] = true;
                                                                    else delete next[qa.id];
                                                                } else if (v) delete next[qa.id];
                                                                else next[qa.id] = false;
                                                                update("topRightQuickActions", next);
                                                            }}
                                                        />
                                                    </SettingRow>
                                                );
                                            })}
                                        </div>
                                    </section>
                                </TabsContent>

                                {/* ─── Accessibility tab ──────────────────────────────────
              The ten a11y modes previously lived ONLY as Help ▸
              Accessibility toggles in the navbar — invisible to the
              settings dialog and its search (part of the "every option
              belongs in the config" rule). Same keys, same instant
              data-attribute effects; the navbar menu stays as a quick
              toggle and now points here too. */}
                                <TabsContent value="a11y"
                                             className="space-y-2.5 mt-3 [&>section+section]:mt-4 [&>section+section]:border-t [&>section+section]:pt-3">
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Languages className="size-3"/>
                                            Language
                                        </h3>
                                        {/* interface language — translated chrome
                (menu bar, settings dialog tabs/actions, reader view)
                + RTL shell flip for Arabic. Scaffold coverage: the
                chrome surface above is translated; row labels,
                tooltips and dialog bodies remain English (extend
                lib/i18n.ts to translate more). */}
                                        <SettingRow
                                            icon={<Languages className="size-3.5"/>}
                                            label="Interface language"
                                            hint="Translates the menu bar, the settings dialog chrome and the reader view, and flips the app shell to right-to-left for Arabic. The settings row labels, tooltips and dialog bodies remain English for now."
                                        >
                                            <Select
                                                value={draft.language ?? "en"}
                                                onValueChange={(v) => {
                                                    update("language", v as "en" | "ar");
                                                    setChromeLanguage(v as "en" | "ar");
                                                }}
                                            >
                                                <SelectTrigger className="w-44 h-8 text-xs">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="en">English</SelectItem>
                                                    <SelectItem value="ar">العربية (Arabic)</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                    </section>
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Accessibility className="size-3"/>
                                            Vision &amp; readability
                                        </h3>
                                        <p className="text-[11px] text-muted-foreground">
                                            All modes apply immediately (page-level data attributes — no reload needed).
                                            They can be stacked; the navbar&apos;s Help ▸ Accessibility menu toggles the
                                            same switches.
                                        </p>
                                        <SettingRow
                                            icon={<Contrast className="size-3.5"/>}
                                            label="High contrast mode"
                                            hint="Stronger borders and text contrast across the whole UI."
                                        >
                                            <Switch checked={draft.highContrastMode}
                                                    onCheckedChange={(v) => update("highContrastMode", v)}/>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Type className="size-3.5"/>}
                                            label="Large text mode"
                                            hint="Bumps the base UI font size for comfortable reading."
                                        >
                                            <Switch checked={draft.largeTextMode}
                                                    onCheckedChange={(v) => update("largeTextMode", v)}/>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Accessibility className="size-3.5"/>}
                                            label="Dyslexia-friendly mode"
                                            hint="Relaxed letter and word spacing tuned for dyslexic readers."
                                        >
                                            <Switch checked={draft.dyslexiaFriendlyMode}
                                                    onCheckedChange={(v) => update("dyslexiaFriendlyMode", v)}/>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Palette className="size-3.5"/>}
                                            label="Color-blind safe palette"
                                            hint="Red-green safe swaps the red/green status colors for blue/orange (deuteranopia/protanopia-friendly); Blue-yellow safe swaps them for dark green/magenta with luminance separation (tritanopia-friendly)."
                                        >
                                            <Select
                                                value={draft.colorBlindMode ?? "off"}
                                                onValueChange={(v) => update("colorBlindMode", v as "off" | "red-green" | "blue-yellow")}
                                            >
                                                <SelectTrigger
                                                    className="h-8 w-44 text-xs"
                                                    title="Which color-blind-safe palette the status colors use"
                                                >
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="off" className="text-xs">Off — stock
                                                        palette</SelectItem>
                                                    <SelectItem value="red-green" className="text-xs">Red-green
                                                        safe</SelectItem>
                                                    <SelectItem value="blue-yellow" className="text-xs">Blue-yellow
                                                        safe</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Zap className="size-3.5"/>}
                                            label="Reduce motion"
                                            hint="Disables animations and transitions."
                                        >
                                            <Switch checked={draft.reduceMotion}
                                                    onCheckedChange={(v) => update("reduceMotion", v)}/>
                                        </SettingRow>
                                    </section>
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Keyboard className="size-3"/>
                                            Interaction &amp; assistive tech
                                        </h3>
                                        <SettingRow
                                            icon={<Eye className="size-3.5"/>}
                                            label="Screen reader mode"
                                            hint="Extra ARIA labeling and simplified landmarks for assistive technology."
                                        >
                                            <Switch checked={draft.screenReaderMode}
                                                    onCheckedChange={(v) => update("screenReaderMode", v)}/>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Crosshair className="size-3.5"/>}
                                            label="Enhanced focus indicators"
                                            hint="Thicker, high-visibility focus rings on every control."
                                        >
                                            <Switch checked={draft.enhancedFocusIndicators}
                                                    onCheckedChange={(v) => update("enhancedFocusIndicators", v)}/>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Hash className="size-3.5"/>}
                                            label="Sticky cursor indicator"
                                            hint="Keeps a subtle marker on the last caret line while you scroll away."
                                        >
                                            <Switch checked={draft.stickyCursorIndicator}
                                                    onCheckedChange={(v) => update("stickyCursorIndicator", v)}/>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Keyboard className="size-3.5"/>}
                                            label="Always show shortcut hints"
                                            hint="Displays keyboard hints on buttons and tooltips permanently."
                                        >
                                            <Switch checked={draft.alwaysShowShortcutHints}
                                                    onCheckedChange={(v) => update("alwaysShowShortcutHints", v)}/>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<MoveHorizontal className="size-3.5"/>}
                                            label="Wrap Tab navigation"
                                            hint="Tab / Shift+Tab move focus cyclically instead of getting stuck at the edges."
                                        >
                                            <Switch checked={draft.wrapTabNavigation}
                                                    onCheckedChange={(v) => update("wrapTabNavigation", v)}/>
                                        </SettingRow>
                                    </section>
                                </TabsContent>

                                {/* AI integration section */}
                                <TabsContent value="ai"
                                             className="space-y-2.5 mt-3 [&>section+section]:mt-4 [&>section+section]:border-t [&>section+section]:pt-3">
                                    {/* ─── Chat model providers (OpenAI-compatible) ─────────
              The integrated AI (chat sidebar, code completion, test
              generation) routes through ONE selected provider — ANY
              OpenAI-compatible /chat/completions endpoint — local
              inference servers like Ollama, LM Studio, vLLM and
              llama.cpp, or hosted APIs (Z.AI's HTTP API, OpenRouter,
              OpenAI…). The built-in Z.AI SDK option was REMOVED —
              it only worked inside Z.AI's own infrastructure and
              failed everywhere else; providers live in the settings
              store; the config rides along with each AI request, so
              nothing is persisted server-side. The section carries
              the search-jump anchor for its index entry (no
              SettingRow here for the id to hang on). */}
                                    <section className="space-y-2.5" id="setting-row-aiChatProviders">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Sparkles className="size-3"/>
                                            Chat model providers
                                        </h3>
                                        <p className="text-[11px] text-muted-foreground">
                                            Pick which model answers the chat sidebar, completions and
                                            test generation. Add your own LLM — Ollama, LM Studio, vLLM,
                                            llama.cpp or any OpenAI-compatible endpoint — and switch any
                                            time from the chat sidebar too. No provider yet? Add one below;
                                            every AI feature routes through it immediately.
                                        </p>

                                        {/* Which provider is active. Carries the search-jump
                                        anchor for the "Active chat model provider" entry. */}
                                        <div className="flex items-center gap-2" id="setting-row-aiChatProviderId">
                                            <Label className="text-xs shrink-0">Use for chat &amp; completions:</Label>
                                            <Select
                                                value={(() => {
                                                    const enabled = (draft.aiChatProviders ?? []).filter((p) => p && p.enabled);
                                                    return enabled.some((p) => p.id === draft.aiChatProviderId)
                                                        ? draft.aiChatProviderId
                                                        : enabled[0]?.id ?? "";
                                                })()}
                                                onValueChange={(id) => update("aiChatProviderId", id)}
                                            >
                                                <SelectTrigger
                                                    size="sm"
                                                    className="h-8 flex-1 text-xs"
                                                    aria-label="Active chat provider"
                                                >
                                                    <SelectValue placeholder="No enabled providers"/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {(draft.aiChatProviders ?? []).filter((p) => p && p.enabled).map((p) => (
                                                        <SelectItem key={p.id} value={p.id} className="text-xs">
                                                            {p.name}
                                                            {p.model ? ` · ${p.model}` : ""}
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </div>

                                        {/* Provider cards. */}
                                        {(draft.aiChatProviders ?? []).map((p, i) => {
                                            const isActive = p.id === draft.aiChatProviderId;
                                            const test = providerTests[p.id];
                                            const setField = <K extends keyof AiChatProvider>(key: K, value: AiChatProvider[K]) => {
                                                const next = [...(draft.aiChatProviders ?? [])];
                                                next[i] = {...p, [key]: value};
                                                update("aiChatProviders", next);
                                            };
                                            return (
                                                <div
                                                    key={p.id}
                                                    className={cn(
                                                        "rounded-md border p-2.5 space-y-2",
                                                        isActive && "ring-1 ring-emerald-500/60"
                                                    )}
                                                >
                                                    <div className="flex items-center gap-2">
                                                        <Switch
                                                            checked={p.enabled}
                                                            onCheckedChange={(v) => setField("enabled", v)}
                                                            aria-label={`${p.name} enabled`}
                                                        />
                                                        <Input
                                                            value={p.name}
                                                            onChange={(e) => setField("name", e.target.value)}
                                                            className="font-mono text-xs h-8 w-32"
                                                            placeholder="Name"
                                                            aria-label="Provider name"
                                                        />
                                                        <span
                                                            className="h-8 shrink-0 inline-flex items-center gap-1.5 rounded-md border bg-muted/40 px-2 text-[10px] font-medium text-muted-foreground"
                                                            title="Every provider now talks to an OpenAI-compatible /chat/completions endpoint — the built-in Z.AI SDK option was removed"
                                                        >
                      <Cloud className="size-3" aria-hidden="true"/>
                      OpenAI-compatible
                    </span>
                                                        <div className="flex-1"/>
                                                        <Button
                                                            variant="outline"
                                                            size="sm"
                                                            className="h-8 gap-1 text-xs shrink-0"
                                                            onClick={() => handleTestProvider(p)}
                                                            disabled={testingProviderId === p.id || !p.enabled}
                                                            title="Ping this provider with a trivial message and report latency + model"
                                                        >
                                                            {testingProviderId === p.id ? (
                                                                <Loader2 className="size-3.5 animate-spin"/>
                                                            ) : (
                                                                <Sparkles className="size-3.5"/>
                                                            )}
                                                            Test
                                                        </Button>
                                                        <Button
                                                            variant="ghost"
                                                            size="icon"
                                                            className="size-8 shrink-0"
                                                            onClick={() => {
                                                                update(
                                                                    "aiChatProviders",
                                                                    (draft.aiChatProviders ?? []).filter((q) => q.id !== p.id)
                                                                );
                                                                if (draft.aiChatProviderId === p.id) {
                                                                    const fallback = (draft.aiChatProviders ?? []).find(
                                                                        (q) => q.id !== p.id && q.enabled
                                                                    );
                                                                    update("aiChatProviderId", fallback?.id ?? "");
                                                                }
                                                            }}
                                                            aria-label={`Remove ${p.name}`}
                                                            title={`Remove ${p.name}`}
                                                        >
                                                            <Trash2 className="size-3.5"/>
                                                        </Button>
                                                    </div>
                                                    {(p as { kind?: string }).kind !== "zai" && (
                                                        <div
                                                            className="grid grid-cols-1 sm:grid-cols-[1fr_150px] gap-2">
                                                            <div className="space-y-1">
                                                                <Label className="text-[10px] text-muted-foreground">Base
                                                                    URL</Label>
                                                                <Input
                                                                    value={p.baseUrl}
                                                                    onChange={(e) => setField("baseUrl", e.target.value)}
                                                                    className="font-mono text-xs h-8"
                                                                    placeholder="http://localhost:11434/v1"
                                                                    spellCheck={false}
                                                                />
                                                            </div>
                                                            <div className="space-y-1">
                                                                <Label
                                                                    className="text-[10px] text-muted-foreground">Model</Label>
                                                                <Input
                                                                    value={p.model}
                                                                    onChange={(e) => setField("model", e.target.value)}
                                                                    className="font-mono text-xs h-8"
                                                                    placeholder="llama3.2"
                                                                    spellCheck={false}
                                                                />
                                                            </div>
                                                            <div className="space-y-1 sm:col-span-2">
                                                                <Label className="text-[10px] text-muted-foreground">
                                                                    API key (optional — local servers need none)
                                                                </Label>
                                                                <div className="flex items-center gap-1.5">
                                                                    <Input
                                                                        type="password"
                                                                        value={p.apiKey}
                                                                        onChange={(e) => setField("apiKey", e.target.value)}
                                                                        className="font-mono text-xs h-8 flex-1"
                                                                        placeholder="sk-… (empty = no Authorization header)"
                                                                        autoComplete="off"
                                                                        spellCheck={false}
                                                                    />
                                                                    {/* store the key SERVER-SIDE
                              (~/.praxam/ai-keys.json, 0600) instead of
                              the browser's localStorage. The local field
                              is cleared after a successful store; the
                              server resolves the key at request time
                              when the client sends an empty one. */}
                                                                    <Button
                                                                        variant="outline"
                                                                        size="sm"
                                                                        className="h-8 text-[10px] shrink-0"
                                                                        disabled={!p.apiKey || !p.baseUrl}
                                                                        title="Store this key on the SERVER (~/.praxam/ai-keys.json, 0600) instead of the browser's localStorage, then clear the local copy"
                                                                        onClick={() =>
                                                                            void (async () => {
                                                                                try {
                                                                                    const res = await fetch("/api/ai-keys", {
                                                                                        method: "POST",
                                                                                        headers: {"Content-Type": "application/json"},
                                                                                        body: JSON.stringify({
                                                                                            action: "store",
                                                                                            baseUrl: p.baseUrl,
                                                                                            apiKey: p.apiKey,
                                                                                        }),
                                                                                    });
                                                                                    const data = await res.json();
                                                                                    if (data?.ok) {
                                                                                        setField("apiKey", "");
                                                                                        toast({
                                                                                            title: "Key stored on the server",
                                                                                            description: `${p.baseUrl} → ${data.masked} (localStorage copy cleared).`,
                                                                                        });
                                                                                    } else {
                                                                                        toast({
                                                                                            title: "Could not store the key",
                                                                                            description: data?.error ?? `HTTP ${res.status}`,
                                                                                            variant: "destructive",
                                                                                        });
                                                                                    }
                                                                                } catch (err) {
                                                                                    toast({
                                                                                        title: "Could not store the key",
                                                                                        description: (err as Error).message,
                                                                                        variant: "destructive",
                                                                                    });
                                                                                }
                                                                            })()
                                                                        }
                                                                    >
                                                                        Store on server
                                                                    </Button>
                                                                </div>
                                                                <p className="text-[10px] text-muted-foreground">
                                                                    Keys kept in this field live in the browser's
                                                                    localStorage. “Store on server” moves them to
                                                                    the server's keyring file — the browser then
                                                                    only ever sees a masked value. See Security in
                                                                    the README.
                                                                </p>
                                                            </div>
                                                        </div>
                                                    )}
                                                    {test && (
                                                        <p
                                                            className={cn(
                                                                "text-[11px] font-mono break-words",
                                                                test.ok
                                                                    ? "text-emerald-600 dark:text-emerald-400"
                                                                    : "text-destructive"
                                                            )}
                                                        >
                                                            {test.ok
                                                                ? `OK — ${test.latencyMs}ms${test.model ? ` · ${test.model}` : ""}`
                                                                : `Failed: ${test.error}`}
                                                        </p>
                                                    )}
                                                </div>
                                            );
                                        })}

                                        {/* Quick-add presets. */}
                                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                                            <span className="text-[10px] text-muted-foreground shrink-0">Add:</span>
                                            {PROVIDER_PRESETS.map((preset) => (
                                                <Button
                                                    key={preset.label}
                                                    variant="outline"
                                                    size="sm"
                                                    className="h-7 px-2 text-[11px]"
                                                    onClick={() => {
                                                        update("aiChatProviders", [
                                                            ...(draft.aiChatProviders ?? []),
                                                            {id: nextProviderId(draft.aiChatProviders ?? []), ...preset.make()},
                                                        ]);
                                                    }}
                                                    title={preset.hint}
                                                >
                                                    + {preset.label}
                                                </Button>
                                            ))}
                                        </div>
                                    </section>

                                    {/* ─── Integrated AI assistant ───────────────────────────────
              This section configures the requests the integrated AI
              makes — through the provider selected above (every
              provider is an OpenAI-compatible endpoint; add one above
              if the list is empty). */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Sparkles className="size-3"/>
                                            Integrated AI assistant
                                        </h3>
                                        <p className="text-[11px] text-muted-foreground">
                                            The integrated AI assistant (chat sidebar, code completion,
                                            test generation) runs through the provider selected above —
                                            a local endpoint usually needs nothing more than its URL and
                                            model; a hosted API adds its key. No provider configured?
                                            The AI features say so with a one-click path to this tab.
                                        </p>
                                        <SettingRow
                                            icon={<Sparkles className="size-3.5"/>}
                                            label="AI code completion (suggestion popup)"
                                            hint="Shows a debounced AI suggestion popup at the bottom of the editor as you type. Press Tab to accept, Escape to dismiss, Alt+\\ to force a fetch. Runs through the selected chat provider."
                                        >
                                            <Switch
                                                checked={draft.aiCompletionEnabled}
                                                onCheckedChange={(v) => update("aiCompletionEnabled", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<ShieldQuestion className="size-3.5"/>}
                                            label="Verify the model before chatting"
                                            hint="On every AI-chat open, ping the active provider with a trivial message — when the model is missing or unreachable the composer + Send are disabled and a setup helper explains how to add a model (Ollama, LM Studio, a hosted API). Turn OFF to always allow typing and see errors on send instead."
                                        >
                                            <Switch
                                                checked={draft.aiChatVerifyModel !== false}
                                                onCheckedChange={(v) => update("aiChatVerifyModel", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<CornerDownLeft className="size-3.5"/>}
                                            label="Enter sends the message"
                                            hint="ON — Enter sends, Shift+Enter inserts a newline. OFF — Enter inserts a newline and Ctrl/Cmd+Enter sends (handy when pasting multi-line prompts)."
                                        >
                                            <Switch
                                                checked={draft.aiChatEnterToSend !== false}
                                                onCheckedChange={(v) => update("aiChatEnterToSend", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Database className="size-3.5"/>}
                                            label="Codebase context (RAG)"
                                            hint="Chat with the codebase: every sent message first runs a semantic search over the project's vector index and injects the top-5 most similar code chunks as additional context. Build the index first (Tools ▸ Workbenches ▸ Vector Store) — without one the chat honestly says so and sends without it."
                                        >
                                            <Switch
                                                checked={draft.aiChatCodebaseRag === true}
                                                onCheckedChange={(v) => update("aiChatCodebaseRag", v)}
                                            />
                                        </SettingRow>

                                        {/* AI Chat system prompt — full-width textarea.
                                        Carries the search-jump anchor for its index entry. */}
                                        <div className="space-y-1.5" id="setting-row-aiChatSystemPrompt">
                                            <div className="flex items-center justify-between">
                                                <Label
                                                    className="text-xs font-medium text-foreground flex items-center gap-1.5">
                                                    <Sparkles className="size-3.5"/>
                                                    AI Chat system prompt
                                                </Label>
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    className="h-6 px-2 text-[10px] text-muted-foreground"
                                                    onClick={() => update("aiChatSystemPrompt", "")}
                                                    title="Reset to the built-in default"
                                                >
                                                    Reset
                                                </Button>
                                            </div>
                                            <p className="text-[11px] text-muted-foreground">
                                                Empty = use the built-in default (a helpful Python coding
                                                assistant). Customize to bias the assistant toward your
                                                coding style, library stack, or output format.
                                            </p>
                                            <Textarea
                                                value={draft.aiChatSystemPrompt}
                                                onChange={(e) => update("aiChatSystemPrompt", e.target.value)}
                                                className="font-mono text-xs h-20 w-full"
                                                placeholder="You are a helpful coding assistant for Praxam, a Python IDE…"
                                            />
                                        </div>

                                        <SettingRow
                                            icon={<Code2 className="size-3.5"/>}
                                            label="AI Chat context chars"
                                            hint="Max chars of the current file sent as context with each chat message. The server truncates to the tail (most recently edited region) when this is exceeded."
                                        >
                                            <Input
                                                type="number"
                                                min={500}
                                                max={20000}
                                                value={draft.aiChatContextChars}
                                                onChange={(e) => {
                                                    const n = parseInt(e.target.value || "0", 10);
                                                    update(
                                                        "aiChatContextChars",
                                                        Number.isFinite(n) ? Math.max(500, Math.min(20000, n)) : 6000
                                                    );
                                                }}
                                                className="font-mono text-xs h-8 w-28"
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Code2 className="size-3.5"/>}
                                            label="AI Chat max messages"
                                            hint="Max messages from the history sent to the model. Older messages are dropped server-side. Lower this if the assistant gets slow on long conversations."
                                        >
                                            <Input
                                                type="number"
                                                min={5}
                                                max={100}
                                                value={draft.aiChatMaxMessages}
                                                onChange={(e) => {
                                                    const n = parseInt(e.target.value || "0", 10);
                                                    update(
                                                        "aiChatMaxMessages",
                                                        Number.isFinite(n) ? Math.max(5, Math.min(100, n)) : 50
                                                    );
                                                }}
                                                className="font-mono text-xs h-8 w-28"
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Code2 className="size-3.5"/>}
                                            label="AI completion debounce (ms)"
                                            hint="Time between the last keystroke and the completion fetch. Lower = faster suggestions but more API calls. 0 = no debounce."
                                        >
                                            <Input
                                                type="number"
                                                min={0}
                                                max={5000}
                                                step={100}
                                                value={draft.aiCompletionDebounceMs}
                                                onChange={(e) => {
                                                    const n = parseInt(e.target.value || "0", 10);
                                                    update(
                                                        "aiCompletionDebounceMs",
                                                        Number.isFinite(n) ? Math.max(0, Math.min(5000, n)) : 1000
                                                    );
                                                }}
                                                className="font-mono text-xs h-8 w-28"
                                            />
                                        </SettingRow>

                                        {/* Connection testing now lives per provider in the "Chat
                model providers" section above — each card has its own
                Test button, which pings that provider's endpoint (or
                the built-in SDK) and reports latency + model inline. */}
                                    </section>

                                    {/* ─── External AI endpoints (the "Ask AI" button) ──────────
                                    Carries the search-jump anchor for the "AI endpoints" entry. */}
                                    <section className="space-y-2.5" id="setting-row-aiEndpoints">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <ExternalLink className="size-3"/>
                                            External AI endpoints
                                        </h3>
                                        <p className="text-[11px] text-muted-foreground">
                                            When you click &ldquo;Ask AI&rdquo; in the code viewer, the
                                            question is copied to your clipboard and the AI&apos;s website
                                            opens in a new tab. Paste the question into the AI&apos;s chat
                                            input. This is separate from the integrated assistant above.
                                        </p>
                                        {draft.aiEndpoints.map((ep, i) => (
                                            <div key={i} className="flex items-center gap-2 py-1">
                                                <Switch
                                                    checked={ep.enabled}
                                                    onCheckedChange={(v) => {
                                                        const next = [...draft.aiEndpoints];
                                                        next[i] = {...ep, enabled: v};
                                                        update("aiEndpoints", next);
                                                    }}
                                                />
                                                <Input
                                                    value={ep.name}
                                                    onChange={(e) => {
                                                        const next = [...draft.aiEndpoints];
                                                        next[i] = {...ep, name: e.target.value};
                                                        update("aiEndpoints", next);
                                                    }}
                                                    className="font-mono text-xs h-8 w-28"
                                                    placeholder="Name"
                                                />
                                                <Input
                                                    value={ep.url}
                                                    onChange={(e) => {
                                                        const next = [...draft.aiEndpoints];
                                                        next[i] = {...ep, url: e.target.value};
                                                        update("aiEndpoints", next);
                                                    }}
                                                    className="font-mono text-xs h-8 flex-1"
                                                    placeholder="https://…"
                                                />
                                                <Button
                                                    variant="ghost" size="icon"
                                                    className="size-8"
                                                    aria-label={`Remove ${ep.name}`}
                                                    onClick={() => {
                                                        update("aiEndpoints", draft.aiEndpoints.filter((_, j) => j !== i));
                                                    }}
                                                >
                                                    <Trash2 className="size-3.5"/>
                                                </Button>
                                            </div>
                                        ))}
                                        <Button
                                            variant="outline"
                                            size="sm"
                                            className="h-8 gap-1.5 text-xs"
                                            onClick={() =>
                                                update("aiEndpoints", [
                                                    ...draft.aiEndpoints,
                                                    {name: "Custom", url: "https://", enabled: true},
                                                ])
                                            }
                                        >
                                            <Sparkles className="size-3.5"/>
                                            Add AI endpoint
                                        </Button>

                                        {/* AI question template — full-width textarea (not in a
                SettingRow, which constrains the width). Carries the
                search-jump anchor for its index entry. */}
                                        <div className="space-y-1.5 pt-2 border-t" id="setting-row-aiQuestionTemplate">
                                            <Label
                                                className="text-xs font-medium text-foreground flex items-center gap-1.5">
                                                <Sparkles className="size-3.5"/>
                                                AI question template
                                            </Label>
                                            <p className="text-[11px] text-muted-foreground">
                                                Variables: <code className="font-mono">{"{script_name}"}</code>,{" "}
                                                <code className="font-mono">{"{source_code}"}</code>,{" "}
                                                <code className="font-mono">{"{output}"}</code>,{" "}
                                                <code className="font-mono">{"{error_or_success}"}</code>,{" "}
                                                <code className="font-mono">{"{question}"}</code>
                                            </p>
                                            <Textarea
                                                value={draft.aiQuestionTemplate}
                                                onChange={(e) => update("aiQuestionTemplate", e.target.value)}
                                                className="font-mono text-xs h-24 w-full"
                                                placeholder="I'm running a Python script called {script_name}…"
                                            />
                                        </div>
                                    </section>
                                </TabsContent>

                                {/* Code viewer section */}
                                <TabsContent value="editor"
                                             className="space-y-2.5 mt-3 [&>section+section]:mt-4 [&>section+section]:border-t [&>section+section]:pt-3">
                                    {/* ── Interface section: app-wide chrome look. ── */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Palette className="size-3"/>
                                            Interface
                                        </h3>
                                        <SettingRow
                                            icon={<Palette className="size-3.5"/>}
                                            label="Interface theme"
                                            hint="The app-wide look (menus, panels, dialogs) — applied live as you pick, restored if you cancel. The same picker lives on the menu bar's right edge."
                                        >
                                            <Select
                                                value={draft.uiTheme ?? "light"}
                                                onValueChange={(v) => update("uiTheme", v)}
                                            >
                                                <SelectTrigger className="h-8 w-52 text-xs">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent className="max-h-72">
                                                    {UI_THEMES.map((t) => (
                                                        <SelectItem key={t.id} value={t.id} className="text-xs">
                      <span className="inline-flex items-center gap-2">
                        <span
                            className="inline-block size-3 rounded-sm border border-foreground/10"
                            style={{backgroundColor: t.swatch.bg}}
                            aria-hidden="true"
                        />
                          {t.label}
                          <span className="text-[10px] text-muted-foreground">{t.family}</span>
                      </span>
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Palette className="size-3.5"/>}
                                            label="Modal resizing"
                                            hint="How resizable dialogs (Chart Preview, Transform Pipeline, the workbenches…) resize: Free moves width and height independently; Ratio grows both together, keeping the dialog's aspect ratio."
                                        >
                                            <Select
                                                value={draft.modalResizeMode ?? "free"}
                                                onValueChange={(v) => update("modalResizeMode", v as "free" | "ratio")}
                                            >
                                                <SelectTrigger className="h-8 w-40 text-xs">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="free" className="text-xs">Free — independent
                                                        edges</SelectItem>
                                                    <SelectItem value="ratio" className="text-xs">Ratio —
                                                        proportional</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        {/* Custom CSS — full-width textarea + Apply/Reset (not in a
                                SettingRow, which constrains the width — the AI question
                                template block pattern). Carries the search-jump anchor
                                for its index entry below. */}
                                        <div className="space-y-1.5 pt-2 border-t" id="setting-row-userCss">
                                            <Label className="text-xs font-medium text-foreground flex items-center gap-1.5">
                                                <Paintbrush className="size-3.5"/>
                                                Custom CSS
                                            </Label>
                                            <p className="text-[11px] text-muted-foreground">
                                                Your own rules, injected as one style element after the theme — the
                                                live preview is the whole app. @import is followed server-side inside
                                                a sandbox (max 3 levels, 32 KB per sheet); javascript: URLs are refused.
                                            </p>
                                            <Textarea
                                                value={userCssDraft}
                                                onChange={(e) => setUserCssDraft(e.target.value)}
                                                className="font-mono text-xs h-24 w-full"
                                                placeholder={":root {\n    --radius: 0.5rem;\n}\n"}
                                                aria-label="Custom CSS snippet"
                                                spellCheck={false}
                                            />
                                            <div className="flex items-center gap-2">
                                                <Button
                                                    variant="default"
                                                    size="sm"
                                                    className="h-8 gap-1.5 text-xs"
                                                    onClick={() => {
                                                        const check = validateUserCss(userCssDraft);
                                                        if (!check.ok) {
                                                            toast({
                                                                title: "Custom CSS refused",
                                                                description: check.reason,
                                                                variant: "destructive",
                                                            });
                                                            return;
                                                        }
                                                        saveUserCss(userCssDraft);
                                                        applyUserCss(userCssDraft);
                                                        setUserCssAppliedAt(Date.now());
                                                        toast({
                                                            title: "Custom CSS applied",
                                                            description: userCssDraft.trim()
                                                                ? "Your rules are live across the app now."
                                                                : "The snippet is empty — the injected style element was removed.",
                                                        });
                                                    }}
                                                    title="Validate the snippet, persist it and inject it live"
                                                    aria-label="Apply the custom CSS snippet"
                                                >
                                                    <Paintbrush className="size-3.5"/>
                                                    Apply
                                                </Button>
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    className="h-8 gap-1.5 text-xs"
                                                    onClick={() => setConfirmClear("userCss")}
                                                    title="Remove the injected style element and delete the stored snippet"
                                                    aria-label="Reset the custom CSS snippet"
                                                >
                                                    <RotateCcw className="size-3.5"/>
                                                    Reset
                                                </Button>
                                                {userCssAppliedAt != null && (
                                                    <span
                                                        className="text-[10px] text-emerald-600 dark:text-emerald-400"
                                                        role="status"
                                                    >
                                                        Applied live
                                                    </span>
                                                )}
                                            </div>
                                        </div>
                                        {/* Semantic fallback palette — the per-class color
                                pickers of the no-LSP highlighting overlay; every
                                change applies live (its own store, like the
                                custom CSS block above). Carries the search-jump
                                anchor for its index entry. */}
                                        <div className="space-y-1.5 pt-2 border-t" id="setting-row-semanticPalette">
                                            <Label className="text-xs font-medium text-foreground flex items-center gap-1.5">
                                                <Palette className="size-3.5"/>
                                                Semantic palette
                                            </Label>
                                            <p className="text-[11px] text-muted-foreground">
                                                The colors of the semantic-highlighting fallback — the tints and underlines under
                                                functions, methods, classes, types, macros, variables and namespaces in files without
                                                a language server. Every class follows the active theme's accent by default; pick a
                                                color to override it, clear it to follow the theme again.
                                            </p>
                                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                                                {SEMANTIC_PALETTE_CLASSES.map((cls) => {
                                                    // The override — or the theme-resolved default the picker previews.
                                                    const overridden = typeof semanticPalette[cls] === "string";
                                                    const value = overridden ? semanticPalette[cls]! : themeDefaultFor(cls);
                                                    return (
                                                        <div key={cls} className="flex items-center justify-between gap-2 rounded-md border px-2 py-1.5">
                                                            <span className="text-[11px] font-medium capitalize" title={`The ${cls} token class of the semantic fallback overlay`}>
                                                                {cls}
                                                            </span>
                                                            <span className="flex items-center gap-1.5">
                                                                <input
                                                                    type="color"
                                                                    value={value}
                                                                    onChange={(e) => updateSemanticClass(cls, e.target.value)}
                                                                    className="size-6 cursor-pointer rounded border border-border bg-transparent p-0.5"
                                                                    title={overridden ? `Override: ${value} — click to change, ✕ to clear` : `Theme default: ${value} — pick a color to override`}
                                                                    aria-label={`${cls} semantic class color${overridden ? " (custom override)" : " (theme default)"}`}
                                                                />
                                                                <button
                                                                    type="button"
                                                                    onClick={() => clearSemanticClass(cls)}
                                                                    disabled={!overridden}
                                                                    className={overridden ? "text-[10px] text-muted-foreground hover:text-foreground" : "text-[10px] text-muted-foreground/40"}
                                                                    title={overridden ? "Clear the override — the theme default takes over" : "No override set (following the theme)"}
                                                                    aria-label={`Reset the ${cls} class to the theme default`}
                                                                >
                                                                    ✕
                                                                </button>
                                                            </span>
                                                        </div>
                                                    );
                                                })}
                                            </div>
                                            {Object.keys(semanticPalette).length > 0 && (
                                                <div className="flex items-center gap-2 pt-1">
                                                    <span className="text-[10px] text-muted-foreground" role="status">
                                                        {Object.keys(semanticPalette).length} of 7 classes overridden
                                                    </span>
                                                    <Button
                                                        variant="outline"
                                                        size="sm"
                                                        className="h-7 gap-1.5 text-xs"
                                                        onClick={clearSemanticPalette}
                                                        title="Clear every override — all classes follow the active theme again"
                                                        aria-label="Reset all semantic palette overrides"
                                                    >
                                                        <RotateCcw className="size-3.5"/>
                                                        Follow the theme for all
                                                    </Button>
                                                </div>
                                            )}
                                        </div>
                                    </section>
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Code2 className="size-3"/>
                                            Code viewer
                                        </h3>
                                        <SettingRow
                                            icon={<Crosshair className="size-3.5"/>}
                                            label="Show the per-run Capture picker"
                                            hint="The per-run Capture picker (Capture: Vars · Frames · Coverage) in the run-input strip below the editor tabs, with Stdin / Args / Env — one click opens direct switches and presets for what the NEXT run captures (next-run-only; afterwards Settings → Capture applies again)."
                                        >
                                            <Switch
                                                checked={draft.showPerRunFlags}
                                                onCheckedChange={(v) => update("showPerRunFlags", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow icon={<ArrowUpDown className="size-3.5"/>}
                                                    label="Default sort mode">
                                            <Select
                                                value={draft.defaultSortMode}
                                                onValueChange={(v) => update("defaultSortMode", v as "alpha" | "mtime")}
                                            >
                                                <SelectTrigger className="h-8 w-32 text-xs">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="alpha"
                                                                className="text-xs">Alphabetical</SelectItem>
                                                    <SelectItem value="mtime" className="text-xs">Modification
                                                        time</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        <SettingRow icon={<Code2 className="size-3.5"/>} label="Code syntax theme">
                                            <Select
                                                value={draft.codeSyntaxTheme}
                                                onValueChange={(v) => update("codeSyntaxTheme", v)}
                                            >
                                                <SelectTrigger className="h-8 w-40 text-xs">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent className="max-h-72">
                                                    <SelectItem value="follow" className="text-xs">Follow global
                                                        theme</SelectItem>
                                                    <SelectItem value="one-dark" className="text-xs">One
                                                        Dark</SelectItem>
                                                    <SelectItem value="one-light" className="text-xs">One
                                                        Light</SelectItem>
                                                    <SelectItem value="dracula" className="text-xs">Dracula</SelectItem>
                                                    <SelectItem value="vsc-dark-plus" className="text-xs">Studio
                                                        Dark+</SelectItem>
                                                    <SelectItem value="nord" className="text-xs">Nord</SelectItem>
                                                    <SelectItem value="night-owl" className="text-xs">Night
                                                        Owl</SelectItem>
                                                    <SelectItem value="material-oceanic" className="text-xs">Material
                                                        Oceanic</SelectItem>
                                                    <SelectItem value="material-dark" className="text-xs">Material
                                                        Dark</SelectItem>
                                                    <SelectItem value="material-light" className="text-xs">Material
                                                        Light</SelectItem>
                                                    <SelectItem value="gruvbox-dark" className="text-xs">Gruvbox
                                                        Dark</SelectItem>
                                                    <SelectItem value="gruvbox-light" className="text-xs">Gruvbox
                                                        Light</SelectItem>
                                                    <SelectItem value="tomorrow"
                                                                className="text-xs">Tomorrow</SelectItem>
                                                    <SelectItem value="twilight"
                                                                className="text-xs">Twilight</SelectItem>
                                                    <SelectItem value="atom-dark" className="text-xs">Atom
                                                        Dark</SelectItem>
                                                    <SelectItem value="ghcolors" className="text-xs">GitHub
                                                        Colors</SelectItem>
                                                    <SelectItem value="solarized-light" className="text-xs">Solarized
                                                        Light</SelectItem>
                                                    <SelectItem value="duotone-dark" className="text-xs">Duotone
                                                        Dark</SelectItem>
                                                    <SelectItem value="duotone-light" className="text-xs">Duotone
                                                        Light</SelectItem>
                                                    <SelectItem value="duotone-sea" className="text-xs">Duotone
                                                        Sea</SelectItem>
                                                    <SelectItem value="duotone-space" className="text-xs">Duotone
                                                        Space</SelectItem>
                                                    <SelectItem value="duotone-forest" className="text-xs">Duotone
                                                        Forest</SelectItem>
                                                    <SelectItem value="duotone-earth" className="text-xs">Duotone
                                                        Earth</SelectItem>
                                                    <SelectItem value="a11y-dark" className="text-xs">A11y
                                                        Dark</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        <SettingRow icon={<Code2 className="size-3.5"/>} label="Show line numbers">
                                            <Switch
                                                checked={draft.showLineNumbers}
                                                onCheckedChange={(v) => update("showLineNumbers", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Command className="size-3.5"/>}
                                            label="Vim mode"
                                            hint="Modal editing in the Python editor: normal / insert / visual modes, counts, operators, registers, marks, dot-repeat, q macros and :commands (:w, :%s/a/b/). The mode indicator sits in the status bar; relative line numbers follow :set rnu."
                                        >
                                            <Switch
                                                checked={draft.vimMode === true}
                                                onCheckedChange={(v) => update("vimMode", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow icon={<Terminal className="size-3.5"/>}
                                                    label="Default output theme">
                                            <Select
                                                value={draft.defaultOutputTheme}
                                                onValueChange={(v) => update("defaultOutputTheme", v)}
                                            >
                                                <SelectTrigger className="h-8 w-44 text-xs">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {OUTPUT_THEMES.map((t) => (
                                                        <SelectItem key={t.id} value={t.id}>
                                                            {t.label}
                                                        </SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Code2 className="size-3.5"/>}
                                            label="Collapse long files by default"
                                            hint="Off = files open with the full code shown (default). On = long files open in the 8-row preview with the “Show full code” button."
                                        >
                                            <Switch
                                                checked={draft.codeCollapsedByDefault}
                                                onCheckedChange={(v) => update("codeCollapsedByDefault", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow icon={<Code2 className="size-3.5"/>} label="Word wrap">
                                            <Switch
                                                checked={draft.codeWordWrap}
                                                onCheckedChange={(v) => update("codeWordWrap", v)}
                                            />
                                        </SettingRow>
                                        {/* ─── what Format Document does ───────────
Post-processors applied to the formatter output (black,
or the built-in fallback).
VISIBLE SUB-GROUP HEADER (plan 4c): this cluster used to
be separated ONLY by this code comment — invisible to the
user. It now carries the same small uppercase header the
other sub-groups show. */}
                                        <h4 className="mt-3 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                                            Format document
                                        </h4>
                                        <SettingRow
                                            icon={<Braces className="size-3.5"/>}
                                            label="Formatting: parenthesize if/elif conditions"
                                            hint="After formatting, wrap bare if/elif conditions in parentheses — `if x > 3:` becomes `if (x > 3):`. Applied on Format Document, Format Selection and the editor's auto-format paths."
                                        >
                                            <Switch
                                                checked={draft.formatPostIfParentheses}
                                                onCheckedChange={(v) => update("formatPostIfParentheses", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<FileCode2 className="size-3.5"/>}
                                            label="Formatting: final newline"
                                            hint="After formatting, guarantee exactly one trailing newline at the end of the file (POSIX convention; silences “no newline at end of file” linters)."
                                        >
                                            <Switch
                                                checked={draft.formatPostFinalNewline}
                                                onCheckedChange={(v) => update("formatPostFinalNewline", v)}
                                            />
                                        </SettingRow>
                                        {/* ─── indentation style + width — one row, two
controls. Default: 2 spaces. Tab style
disables the width select.
VISIBLE SUB-GROUP HEADER (plan 4c — see Format
document above). */}
                                        <h4 className="mt-3 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                                            Indentation &amp; save hygiene
                                        </h4>
                                        <SettingRow
                                            icon={<Code2 className="size-3.5"/>}
                                            label="Indentation"
                                            hint="Used by the editor's Tab key, Enter auto-indent, Insert blocks and every generated example (Python files)"
                                        >
                                            <div className="flex items-center gap-2">
                                                <Select
                                                    value={draft.indentStyle ?? "spaces"}
                                                    onValueChange={(v) => update("indentStyle", v as "spaces" | "tab")}
                                                >
                                                    <SelectTrigger className="h-8 w-24 text-xs"
                                                                   aria-label="Indentation style">
                                                        <SelectValue/>
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        <SelectItem value="spaces"
                                                                    className="text-xs">Spaces</SelectItem>
                                                        <SelectItem value="tab" className="text-xs">Tab</SelectItem>
                                                    </SelectContent>
                                                </Select>
                                                <Select
                                                    value={String(draft.editorIndentWidth)}
                                                    onValueChange={(v) => update("editorIndentWidth", parseInt(v, 10))}
                                                    disabled={(draft.indentStyle ?? "spaces") === "tab"}
                                                >
                                                    <SelectTrigger className="h-8 w-20 text-xs"
                                                                   aria-label="Indent width">
                                                        <SelectValue/>
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        <SelectItem value="2" className="text-xs">2</SelectItem>
                                                        <SelectItem value="4" className="text-xs">4</SelectItem>
                                                        <SelectItem value="8" className="text-xs">8</SelectItem>
                                                    </SelectContent>
                                                </Select>
                                                <span className="text-[10px] text-muted-foreground font-mono">
                  {(draft.indentStyle ?? "spaces") === "tab" ? "→\t→\t" : "→" + "·".repeat(Math.max(2, draft.editorIndentWidth || 2)) + "→"}
                </span>
                                            </div>
                                        </SettingRow>
                                        <SettingRow icon={<Code2 className="size-3.5"/>}
                                                    label="Auto-format on save (black)">
                                            <Switch
                                                checked={draft.autoFormatOnSave}
                                                onCheckedChange={(v) => update("autoFormatOnSave", v)}
                                            />
                                        </SettingRow>
                                        {/* ── Inline-comment spacing — "the comment should
                                    be spaced two spaces after the statement auto +
                                    make the number of spaces configurable also in the
                                    settings with default value of 2". */}
                                        <SettingRow
                                            icon={<MessageSquareText className="size-3.5"/>}
                                            label="Spaces before inline comments"
                                            hint={"Python Format Document / Auto-format — AND Auto-Indent (the re-indent path runs the same pass) — normalize the gap between a statement and its trailing # comment to EXACTLY this many spaces (`df = len(x) - 1  # DOF.`). Config key: formatCommentSpacing — 1–4."}
                                        >
                                            <Select
                                                value={String(draft.formatCommentSpacing ?? 2)}
                                                onValueChange={(v) => update("formatCommentSpacing", parseInt(v, 10))}
                                            >
                                                <SelectTrigger className="font-mono text-xs h-8 w-24"
                                                               aria-label="Spaces before inline comments">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {[1, 2, 3, 4].map((n) => (
                                                        <SelectItem key={n} value={String(n)}
                                                                    className="text-xs">{n}</SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        {/* ── Blank lines after imports — "also after
                                    imports there should be 2 lines separators (make this
                                    configurable also in the formatting)". */}
                                        <SettingRow
                                            icon={<ListOrdered className="size-3.5"/>}
                                            label="Blank lines after imports"
                                            hint={"Python Format Document / Auto-format separates the last top-level import of the leading import block from the code that follows with EXACTLY this many blank lines (PEP 8 asks for 2). Config key: formatBlankLinesAfterImports — 0–4."}
                                        >
                                            <Select
                                                value={String(draft.formatBlankLinesAfterImports ?? 2)}
                                                onValueChange={(v) => update("formatBlankLinesAfterImports", parseInt(v, 10))}
                                            >
                                                <SelectTrigger className="font-mono text-xs h-8 w-24"
                                                               aria-label="Blank lines after imports">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {[0, 1, 2, 3, 4].map((n) => (
                                                        <SelectItem key={n} value={String(n)}
                                                                    className="text-xs">{n}</SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        {/* organize imports on save — ruff's import-block pass
                (sort / merge / dedupe) that runs BEFORE black when both
                save-time toggles are on. Requires ruff (no fallback).
                Registered exactly like the black toggle above it. */}
                                        <SettingRow
                                            icon={<ListOrdered className="size-3.5"/>}
                                            label="Organize imports on save (ruff)"
                                            hint="Runs ruff's import-block pass (sort, merge, dedupe, drop unused) on the edited source before the format pass — requires ruff; there is no fallback."
                                        >
                                            <Switch
                                                checked={draft.organizeImportsOnSave === true}
                                                onCheckedChange={(v) => update("organizeImportsOnSave", v)}
                                            />
                                        </SettingRow>
                                        {/* save-time hygiene — trim + final newline.
                Cheap pure-string passes that run BEFORE black (if the
                format-on-save toggle is on too), so the formatter and
                the file on disk never see dirty line endings. */}
                                        <SettingRow icon={<Eraser className="size-3.5"/>}
                                                    label="Trim trailing whitespace on save"
                                                    hint="Strips spaces/tabs at the end of every line when the file is written — the editor buffer resyncs to the cleaned text.">
                                            <Switch
                                                checked={draft.trimTrailingOnSave}
                                                onCheckedChange={(v) => update("trimTrailingOnSave", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow icon={<CornerDownLeft className="size-3.5"/>}
                                                    label="Final newline on save"
                                                    hint="Makes the file end with exactly one \n — the POSIX convention linters and git diffs expect.">
                                            <Switch
                                                checked={draft.finalNewlineOnSave}
                                                onCheckedChange={(v) => update("finalNewlineOnSave", v)}
                                            />
                                        </SettingRow>
                                        {/* rainbow brackets + pair guides. */}
                                        <SettingRow icon={<Rainbow className="size-3.5"/>}
                                                    label="Rainbow brackets + pair guides"
                                                    hint="Colors each bracket by nesting depth and draws a faint vertical guide connecting multi-line pairs — in both view and edit mode.">
                                            <Switch
                                                checked={draft.rainbowBrackets}
                                                onCheckedChange={(v) => update("rainbowBrackets", v)}
                                            />
                                        </SettingRow>
                                        {/* ─── Explorer & panel layout ──────────────────
VISIBLE SUB-GROUP HEADER (plan 4c): the explorer /
bottom-panel rows below used to sit in the Code viewer
section with no divider but a code comment. */}
                                        <h4 className="mt-3 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                                            Explorer &amp; panel layout
                                        </h4>
                                        <SettingRow
                                            icon={<Clock className="size-3.5"/>}
                                            label="Show the Recent files section"
                                            hint="Recently modified files at the top of the explorer — separated from the folder list by a divider"
                                        >
                                            <Switch
                                                checked={draft.showRecentFiles}
                                                onCheckedChange={(v) => update("showRecentFiles", v)}
                                            />
                                        </SettingRow>
                                        {/* #hashtags visibility — the chips come from `# tags:`
                comment lines in the .py files (folder badges + the
                per-file chip). */}
                                        <SettingRow
                                            icon={<Tags className="size-3.5"/>}
                                            label="Show #tags in the explorer"
                                            hint="The #tag chips parsed from `# tags:` comments in Python files — shown on folder headers and beside file names. Turn off for a cleaner tree; the Properties dialogs still list every tag."
                                        >
                                            <Switch
                                                checked={draft.explorerShowTags !== false}
                                                onCheckedChange={(v) => update("explorerShowTags", v)}
                                            />
                                        </SettingRow>
                                        {/* hidden dot-files —.praxam (the project
                settings) and dot-files surface in the tree. */}
                                        <SettingRow
                                            icon={<Eye className="size-3.5"/>}
                                            label="Show hidden files"
                                            hint="Surface dot-directories like .praxam (the project settings / appearance files) and dot-files in the explorer — same as the eye toggle in the tree header."
                                        >
                                            <Switch
                                                checked={draft.explorerShowHidden}
                                                onCheckedChange={(v) => update("explorerShowHidden", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Clock className="size-3.5"/>}
                                            label="Recent files count"
                                            hint="How many entries the Recent section lists"
                                        >
                                            <Select
                                                value={String(draft.recentFilesCount ?? 5)}
                                                onValueChange={(v) => update("recentFilesCount", parseInt(v, 10))}
                                                disabled={!draft.showRecentFiles}
                                            >
                                                <SelectTrigger className="h-8 w-20 text-xs"
                                                               aria-label="Recent files count">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {[3, 5, 8, 10, 15, 20].map((n) => (
                                                        <SelectItem key={n} value={String(n)}
                                                                    className="text-xs">{n}</SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<PanelBottom className="size-3.5"/>}
                                            label="Bottom panel tabs position"
                                            hint="Left (default) = the tabs stack one above the other in a vertical rail beside the output; Top = the classic side-by-side row"
                                        >
                                            <Select
                                                value={draft.bottomTabsPosition ?? "left"}
                                                onValueChange={(v) => update("bottomTabsPosition", v as "top" | "left")}
                                            >
                                                <SelectTrigger className="h-8 w-24 text-xs"
                                                               aria-label="Bottom panel tabs position">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="top" className="text-xs">Top</SelectItem>
                                                    <SelectItem value="left" className="text-xs">Left</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        {/* icon-only tab labels — the strip's own toggle
                button also flips this; the setting makes it persistent
                and discoverable via search. */}
                                        <SettingRow
                                            icon={<PanelBottom className="size-3.5"/>}
                                            label="Bottom panel tab labels"
                                            hint="Icon + name (classic) or icons only — saves horizontal space in the Output / Diagnostics / Notes strip"
                                        >
                                            <Select
                                                value={draft.bottomTabsIconOnly ? "icon" : "icon+name"}
                                                onValueChange={(v) => update("bottomTabsIconOnly", v === "icon")}
                                            >
                                                <SelectTrigger className="h-8 w-28 text-xs"
                                                               aria-label="Bottom panel tab labels">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="icon+name" className="text-xs">Icon +
                                                        name</SelectItem>
                                                    <SelectItem value="icon" className="text-xs">Icons only</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        {/* how long a freshly added favorite keeps its
                highlight before reverting to a plain star. */}
                                        <SettingRow
                                            icon={<Star className="size-3.5"/>}
                                            label="New-favorite highlight (seconds)"
                                            hint="How long a freshly added favorite keeps its ring + bold name before reverting to a plain star. 0 = no highlight"
                                        >
                                            <div className="flex items-center gap-2">
                                                <Input
                                                    type="number"
                                                    min={0}
                                                    max={300}
                                                    value={draft.favHighlightSeconds ?? 10}
                                                    onChange={(e) => {
                                                        const n = parseInt(e.target.value || "10", 10);
                                                        update("favHighlightSeconds", Number.isFinite(n) ? Math.max(0, Math.min(300, n)) : 10);
                                                    }}
                                                    className="font-mono text-xs h-8 w-24"
                                                    aria-label="New-favorite highlight seconds"
                                                />
                                                <span
                                                    className="text-[10px] text-muted-foreground shrink-0">seconds</span>
                                            </div>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Code2 className="size-3.5"/>}
                                            label="Warn when Python is missing"
                                            hint="Show a toast at startup when no working Python interpreter is found on this machine"
                                        >
                                            <Switch
                                                checked={draft.warnNoPython}
                                                onCheckedChange={(v) => update("warnNoPython", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow icon={<Code2 className="size-3.5"/>}
                                                    label="Enable per-script notes">
                                            <Switch
                                                checked={draft.enableScriptNotes}
                                                onCheckedChange={(v) => update("enableScriptNotes", v)}
                                            />
                                        </SettingRow>
                                    </section>

                                    {/* ─── Typography ────────────────────────────────────────
              How the code viewer's text renders — font size, line
              height, letter spacing and programming ligatures. Split
              out of "Code viewer" so the most-used rows stay on top. */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Type className="size-3"/>
                                            Typography
                                        </h3>
                                        <SettingRow icon={<Code2 className="size-3.5"/>} label="Code font size (px)">
                                            <Input
                                                type="number"
                                                min={10}
                                                max={20}
                                                value={draft.codeFontSize}
                                                onChange={(e) => {
                                                    // NaN guard — parseInt("abc") returns NaN, which
                                                    // would be saved to localStorage and survive across
                                                    // reloads. Fall back to 13 instead.
                                                    const n = parseInt(e.target.value || "13", 10);
                                                    update("codeFontSize", Number.isFinite(n) ? Math.max(10, Math.min(20, n)) : 13);
                                                }}
                                                className="font-mono text-xs h-8 w-32"
                                            />
                                        </SettingRow>
                                        {/* typography — line height + letter spacing.
                The slider+number pairs keep quick presets and precise
                values both one interaction away. */}
                                        <SettingRow icon={<Type className="size-3.5"/>} label="Line height"
                                                    hint="Vertical spacing between code lines (1.2 compact → 2.0 airy). The editor's measured line positions (cursor, highlight, ruler) follow automatically.">
                                            <div className="flex items-center gap-2">
                                                <input
                                                    type="range"
                                                    min={1.2}
                                                    max={2}
                                                    step={0.05}
                                                    value={draft.codeLineHeight}
                                                    onChange={(e) => update("codeLineHeight", Number(e.target.value))}
                                                    className="w-24 h-1.5 rounded-full appearance-none bg-muted-foreground/25 accent-emerald-500 cursor-pointer"
                                                    aria-label="Code line height"
                                                />
                                                <Input
                                                    type="number"
                                                    min={1.2}
                                                    max={2}
                                                    step={0.05}
                                                    value={draft.codeLineHeight}
                                                    onChange={(e) => {
                                                        const n = parseFloat(e.target.value || "1.6");
                                                        update("codeLineHeight", Number.isFinite(n) ? Math.max(1.2, Math.min(2, n)) : 1.6);
                                                    }}
                                                    className="font-mono text-xs h-8 w-20"
                                                />
                                            </div>
                                        </SettingRow>
                                        <SettingRow icon={<Type className="size-3.5"/>} label="Letter spacing (px)"
                                                    hint="Horizontal spacing between glyphs. 0 = the font's default; positive values spread the code out (easier scanning), negative tightens it.">
                                            <div className="flex items-center gap-2">
                                                <input
                                                    type="range"
                                                    min={-0.5}
                                                    max={2}
                                                    step={0.1}
                                                    value={draft.codeLetterSpacing}
                                                    onChange={(e) => update("codeLetterSpacing", Number(e.target.value))}
                                                    className="w-24 h-1.5 rounded-full appearance-none bg-muted-foreground/25 accent-emerald-500 cursor-pointer"
                                                    aria-label="Code letter spacing"
                                                />
                                                <Input
                                                    type="number"
                                                    min={-0.5}
                                                    max={2}
                                                    step={0.1}
                                                    value={draft.codeLetterSpacing}
                                                    onChange={(e) => {
                                                        const n = parseFloat(e.target.value || "0");
                                                        update("codeLetterSpacing", Number.isFinite(n) ? Math.max(-0.5, Math.min(2, n)) : 0);
                                                    }}
                                                    className="font-mono text-xs h-8 w-20"
                                                />
                                            </div>
                                        </SettingRow>
                                        {/* JetBrains Mono programming ligatures —
                != → ≠, <= → ≤, >= → ≥, -> → →. The ligature glyphs
                occupy exactly the component sequence's width, so code
                alignment and column math are unaffected. OFF by default
                (editing round — plain ASCII operators; returning
                installs are migrated once via settingsSchemaVersion 3). */}
                                        <SettingRow
                                            icon={<Code2 className="size-3.5"/>}
                                            label="Font ligatures (≠ ≤ ≥ →)"
                                            hint="Render comparison operators as single glyphs in the code font"
                                        >
                                            <Switch
                                                checked={draft.codeLigatures}
                                                onCheckedChange={(v) => update("codeLigatures", v)}
                                            />
                                        </SettingRow>
                                    </section>

                                    {/* ─── Naming style ─────────────────────────────────────
              Controls how identifiers and file names are written by
              the editor's Insert-block templates and the Examples
              library: one style per identifier kind. The select items
              show a live example of each style so the effect is
              obvious. */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Type className="size-3"/>
                                            Naming style
                                        </h3>
                                        <p className="text-[11px] text-muted-foreground">
                                            Applied to every identifier the editor generates — the
                                            Insert-block templates (function, class, for, figure, …)
                                            and the Examples menu, including the generated file names.
                                        </p>
                                        {([
                                            {
                                                key: "namingStyleVariables",
                                                label: "Variables",
                                                hint: "Local variables and parameters in inserted blocks.",
                                            },
                                            {
                                                key: "namingStyleFunctions",
                                                label: "Functions",
                                                hint: "Function and method names (def blocks, example scripts).",
                                            },
                                            {
                                                key: "namingStyleClasses",
                                                label: "Classes",
                                                hint: "Class names in class/dataclass blocks and examples.",
                                            },
                                            {
                                                key: "namingStyleDictKeys",
                                                label: "Dict keys / JSON fields",
                                                hint: "Dictionary keys in comprehension/read-JSON blocks and JSON templates.",
                                            },
                                            {
                                                key: "namingStyleFiles",
                                                label: "File names",
                                                hint: "Names of files created by the Examples menu.",
                                            },
                                        ] as {
                                            key: "namingStyleVariables" | "namingStyleFunctions" | "namingStyleClasses" | "namingStyleDictKeys" | "namingStyleFiles";
                                            label: string;
                                            hint: string;
                                        }[]).map((row) => (
                                            <SettingRow key={row.key} icon={<Type className="size-3.5"/>}
                                                        label={row.label} hint={row.hint}>
                                                <Select
                                                    value={draft[row.key]}
                                                    onValueChange={(v) => update(row.key, v as NamingStyle)}
                                                >
                                                    <SelectTrigger className="h-8 w-40 text-xs" aria-label={row.label}>
                                                        <SelectValue/>
                                                    </SelectTrigger>
                                                    <SelectContent>
                                                        {NAMING_STYLES.map((s) => (
                                                            <SelectItem key={s.value} value={s.value}
                                                                        className="text-xs">
                                                                {s.label}
                                                                <span
                                                                    className="ml-2 text-[10px] text-muted-foreground font-mono">
                          {s.example}
                        </span>
                                                            </SelectItem>
                                                        ))}
                                                    </SelectContent>
                                                </Select>
                                            </SettingRow>
                                        ))}
                                    </section>

                                    {/* ─── Editor assistance & files ────────────────────────
These rows used to sit directly under "Naming style"
with no header of their own. They are grouped under this section instead. */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Wand2 className="size-3"/>
                                            Editor assistance &amp; files
                                        </h3>
                                        <p className="text-[11px] text-muted-foreground">
                                            Smart-editor features that read your code as you work, plus
                                            editor ↔ file-system behaviors.
                                        </p>
                                        <SettingRow icon={<ListTree className="size-3.5"/>}
                                                    label="Show symbol outline (functions/classes)">
                                            <Switch
                                                checked={draft.showSymbolOutline}
                                                onCheckedChange={(v) => update("showSymbolOutline", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow icon={<Crosshair className="size-3.5"/>}
                                                    label="Inline diagnostics (squiggly underlines from ruff/mypy)">
                                            <Switch
                                                checked={draft.inlineDiagnostics}
                                                onCheckedChange={(v) => update("inlineDiagnostics", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow icon={<GitBranch className="size-3.5"/>}
                                                    label="Show git diff gutter markers">
                                            <Switch
                                                checked={draft.showGitDiffGutter}
                                                onCheckedChange={(v) => update("showGitDiffGutter", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<GitCommitHorizontal className="size-3.5"/>}
                                            label="Show the git blame gutter"
                                            hint="Author + age per line group right in the editor (hover for the commit) — the editor twin of the Git Diff panel's blame mode."
                                        >
                                            <Switch
                                                checked={draft.showBlameGutter}
                                                onCheckedChange={(v) => update("showBlameGutter", v)}
                                            />
                                        </SettingRow>
                                        {/* ── UPDATE CHECKS + PERF HUD moved to the Advanced
                                            tab (their search-index entries always pointed
                                            there — "check for updates" now jumps to a tab
                                            that actually shows the green highlight). */}
                                        <SettingRow
                                            icon={<Clock className="size-3.5"/>}
                                            label="Auto-save delay (ms)"
                                            hint="0 = disabled. When >0, edits are auto-saved after this many ms of inactivity."
                                        >
                                            <div className="flex items-center gap-1.5">
                                                {/* one-click presets next to the raw input. */}
                                                {([
                                                    {label: "Off", v: 0},
                                                    {label: "1s", v: 1000},
                                                    {label: "5s", v: 5000},
                                                    {label: "30s", v: 30000},
                                                ] as const).map((p) => (
                                                    <button
                                                        key={p.label}
                                                        type="button"
                                                        onClick={() => update("autoSaveDelayMs", p.v)}
                                                        className={cn(
                                                            "px-1.5 py-1 rounded border text-[10px] font-mono transition-colors",
                                                            draft.autoSaveDelayMs === p.v
                                                                ? "border-emerald-400 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300"
                                                                : "border-input bg-muted/40 text-muted-foreground hover:bg-muted"
                                                        )}
                                                        title={`Auto-save after ${p.v === 0 ? "is disabled" : `${p.v / 1000}s of inactivity`}`}
                                                    >
                                                        {p.label}
                                                    </button>
                                                ))}
                                                <Input
                                                    type="number"
                                                    min={0}
                                                    value={draft.autoSaveDelayMs}
                                                    onChange={(e) => {
                                                        // NaN guard — parseInt("abc") returns NaN; fall
                                                        // back to 0 (disabled) instead of persisting NaN.
                                                        const n = parseInt(e.target.value || "0", 10);
                                                        update("autoSaveDelayMs", Number.isFinite(n) ? Math.max(0, n) : 0);
                                                    }}
                                                    className="font-mono text-xs h-8 w-24"
                                                />
                                            </div>
                                        </SettingRow>
                                        {/* High-contrast mode now lives in the dedicated A11y tab. */}
                                        <SettingRow icon={<Search className="size-3.5"/>}
                                                    label="Show search/filter in output panel">
                                            <Switch
                                                checked={draft.outputSearchEnabled}
                                                onCheckedChange={(v) => update("outputSearchEnabled", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow icon={<Database className="size-3.5"/>}
                                                    label="Auto-fold runs of identical output lines">
                                            <Switch
                                                checked={draft.collapsibleOutput}
                                                onCheckedChange={(v) => update("collapsibleOutput", v)}
                                            />
                                        </SettingRow>
                                        {/* ─── output word wrap + render limit ───────
VISIBLE SUB-GROUP HEADER (plan 4c): these output-panel
rows used to run on with no divider but a code
comment. */}
                                        <h4 className="mt-3 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                                            Output panel
                                        </h4>
                                        <SettingRow
                                            icon={<WrapText className="size-3.5"/>}
                                            label="Output word wrap"
                                            hint="Soft-wrap long output lines (the classic soft-wraps behavior). Off = horizontal scrollbar. Also toggleable from the output panel's right-click menu."
                                        >
                                            <Switch
                                                checked={draft.outputWordWrap}
                                                onCheckedChange={(v) => update("outputWordWrap", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<AlignLeft className="size-3.5"/>}
                                            label="Output render limit (lines)"
                                            hint="Max lines of stdout/stderr the output panel renders per run — older lines drop from the display with a notice (copy/export still use the full output). 0 = no limit."
                                        >
                                            <Input
                                                type="number"
                                                min={0}
                                                value={draft.outputBufferLimit}
                                                onChange={(e) => {
                                                    const n = parseInt(e.target.value || "0", 10);
                                                    update("outputBufferLimit", Number.isFinite(n) ? Math.max(0, n) : 0);
                                                }}
                                                className="font-mono text-xs h-8 w-24"
                                            />
                                        </SettingRow>
                                        <SettingRow icon={<Upload className="size-3.5"/>}
                                                    label="Enable drag-drop file upload (.py / .ipynb)">
                                            <Switch
                                                checked={draft.dragDropUpload}
                                                onCheckedChange={(v) => update("dragDropUpload", v)}
                                            />
                                        </SettingRow>
                                    </section>

                                    {/* ── Language servers — the per-server
                     * LSP switches + the js→typescript pairing opt-out.
                     * A disabled group stops every LSP call for its
                     * language (client-side skip + the routes refuse to
                     * spawn); the built-in regex features stay. */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Languages className="size-3"/>
                                            Language servers
                                        </h3>
                                        <p className="text-[11px] text-muted-foreground">
                                            Which language-server sidecars run behind the editor's LSP features
                                            (typed hovers, F12/F2, live diagnostics). Off = the built-in regex
                                            features only.
                                        </p>
                                        <SettingRow
                                            icon={<Languages className="size-3.5"/>}
                                            label="Python language server (pyright)"
                                            hint="The pyright sidecar serves typed hovers, go-to-definition, references, rename and live type diagnostics for .py files."
                                        >
                                            <Switch
                                                checked={draft.lspPythonServerEnabled}
                                                onCheckedChange={(v) => update("lspPythonServerEnabled", v)}
                                            />
                                        </SettingRow>
                                        {/* ── defer-until-save — hold the ACTIVE file's
                pyright diagnostics back until save (slower machines). The
                pending batch flushes on the editor's save event; other
                files keep updating live. */}
                                        <SettingRow
                                            icon={<Languages className="size-3.5"/>}
                                            label="Defer type-check diagnostics until save (pyright)"
                                            hint="Diagnostics update when you save instead of while typing — for slower machines. Only the ACTIVE file is held back; other files keep updating live."
                                        >
                                            <Switch
                                                checked={draft.pyrightDeferUntilSave === true}
                                                onCheckedChange={(v) => update("pyrightDeferUntilSave", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Languages className="size-3.5"/>}
                                            label="Go language server (gopls)"
                                            hint="Needs gopls on PATH — the Diagnostics panel's Language servers rows show the install hint when it is missing."
                                        >
                                            <Switch
                                                checked={draft.lspGoServerEnabled}
                                                onCheckedChange={(v) => update("lspGoServerEnabled", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Languages className="size-3.5"/>}
                                            label="TypeScript language server (tsserver)"
                                            hint="Needs typescript-language-server on PATH (npm install -g typescript typescript-language-server). Serves .ts/.tsx and — see the pairing row below — plain JavaScript too."
                                        >
                                            <Switch
                                                checked={draft.lspTypescriptServerEnabled}
                                                onCheckedChange={(v) => update("lspTypescriptServerEnabled", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Languages className="size-3.5"/>}
                                            label="Rust language server (rust-analyzer)"
                                            hint="Needs rust-analyzer on PATH (rustup component add rust-analyzer)."
                                        >
                                            <Switch
                                                checked={draft.lspRustServerEnabled}
                                                onCheckedChange={(v) => update("lspRustServerEnabled", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Languages className="size-3.5"/>}
                                            label="Use the TypeScript server for .js / .jsx files"
                                            hint="tsserver understands plain JavaScript too, so .js/.jsx/.mjs/.cjs ride it by default. Off = JavaScript files get no language server (TypeScript files keep theirs)."
                                        >
                                            <Switch
                                                checked={draft.lspJavascriptTypescriptServer}
                                                onCheckedChange={(v) => update("lspJavascriptTypescriptServer", v)}
                                            />
                                        </SettingRow>
                                    </section>

                                    {/* ── editor enhancements ── */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Eye className="size-3"/>
                                            Editor &amp; prose
                                        </h3>
                                        <SettingRow
                                            icon={<Eye className="size-3.5"/>}
                                            label="Sticky scroll (headers pin while scrolling)"
                                            hint="The def/class header of the block you scroll through sticks to the top of the code viewer."
                                        >
                                            <Switch
                                                checked={draft.stickyScroll}
                                                onCheckedChange={(v) => update("stickyScroll", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<MessageSquareText className="size-3.5"/>}
                                            label="Symbol hover tooltips"
                                            hint="Show the floating card (diagnostic first, else the innermost def/class signature + docstring) when hovering Python lines in view mode. Off by default — enable it here."
                                        >
                                            <Switch
                                                checked={draft.hoverSymbolTooltips}
                                                onCheckedChange={(v) => update("hoverSymbolTooltips", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Eye className="size-3.5"/>}
                                            label="Indent guides"
                                            hint="Faint vertical lines at every indentation multiple in the code viewer."
                                        >
                                            <Switch
                                                checked={draft.indentGuides}
                                                onCheckedChange={(v) => update("indentGuides", v)}
                                            />
                                        </SettingRow>
                                        {/* typewriter scrolling. */}
                                        <SettingRow
                                            icon={<Type className="size-3.5"/>}
                                            label="Typewriter scrolling"
                                            hint="Keep the caret vertically centered in the code viewer while typing (writers' mode). Also in View → editor chrome."
                                        >
                                            <Switch
                                                checked={draft.typewriterScroll}
                                                onCheckedChange={(v) => update("typewriterScroll", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Columns2 className="size-3.5"/>}
                                            label="Markdown studio for editing"
                                            hint="The Edit side of every .md file is the studio — a split editor with live preview, outline and stats. View keeps the rendered preview (with the read-only Source toggle)."
                                        >
                                            <span className="text-[10px] text-muted-foreground italic">Built-in — no toggle needed</span>
                                        </SettingRow>
                                        {/* Code Lens chips above each top-level
                def/class in edit mode (▶ Run · Usages · Rename · Tests). */}
                                        <SettingRow
                                            icon={<Eye className="size-3.5"/>}
                                            label="Code Lens"
                                            hint="Chips pinned to the right edge at every top-level def/class while editing: ▶ Run · Usages · Rename · Tests. Reuses the existing run / find-usages / rename / AI-test wiring."
                                        >
                                            <Switch
                                                checked={draft.codeLens}
                                                onCheckedChange={(v) => update("codeLens", v)}
                                            />
                                        </SettingRow>
                                        {/* ── RULER ON/OFF — the master switch ABOVE the position
+ width rows. Toggling OFF parks the current column in
rulerLastColumn and zeroes it; toggling ON restores it,
so a customized position survives the round trip.
VISIBLE SUB-GROUP HEADER (plan 4c): the three ruler
rows used to hang under the prose rows with no divider
but this code comment. */}
                                        <h4 className="mt-3 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground/70">
                                            Column ruler
                                        </h4>
                                        <SettingRow
                                            icon={<Ruler className="size-3.5"/>}
                                            label="Ruler"
                                            hint={"Master switch for the vertical column ruler — the same guide the Python editor draws, now rendered for EVERY code file in both view and edit mode. Off parks the column below in rulerLastColumn; On restores it. Config keys: rulerColumn (0 = off) + rulerLastColumn."}
                                        >
                                            <Switch
                                                checked={draft.rulerColumn > 0}
                                                onCheckedChange={(v) => {
                                                    if (v) {
                                                        const restore = draft.rulerLastColumn && draft.rulerLastColumn > 0 ? draft.rulerLastColumn : 80;
                                                        update("rulerColumn", restore);
                                                        if (draft.rulerLastColumn !== restore) update("rulerLastColumn", restore);
                                                    } else {
                                                        if (draft.rulerColumn > 0) update("rulerLastColumn", draft.rulerColumn);
                                                        update("rulerColumn", 0);
                                                    }
                                                }}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Eye className="size-3.5"/>}
                                            label="Column ruler"
                                            hint={"A vertical line at this column (0 = off, 80 = classic). Solid line — distinct from the dashed max-line-length hint. Config keys: rulerColumn (and rulerLineWidth) — editable ONLY here in Settings → Editor (the navbar cyclers were removed), or in <project-root>/.praxam/settings.json (project override)."}
                                        >
                                            <Input
                                                type="number"
                                                min={0}
                                                max={120}
                                                value={draft.rulerColumn}
                                                onChange={(e) => {
                                                    const n = parseInt(e.target.value || "0", 10);
                                                    const clamped = Number.isFinite(n) ? Math.max(0, Math.min(120, n)) : 0;
                                                    update("rulerColumn", clamped);
                                                    if (clamped > 0) update("rulerLastColumn", clamped);
                                                }}
                                                className="font-mono text-xs h-8 w-32"
                                            />
                                        </SettingRow>
                                        {/* ruler line WIDTH — the position above was
configurable but the hairline's thickness was hardcoded
1px. Now 1–6 px. */}
                                        <SettingRow
                                            icon={<Eye className="size-3.5"/>}
                                            label="Ruler line width"
                                            hint={"Thickness of the column-ruler guide in pixels (1 = classic hairline, 6 = bold). Only visible when the ruler column is not 0. Config key: rulerLineWidth — this dialog (Settings → Editor) or .praxam/settings.json."}
                                        >
                                            <Input
                                                type="number"
                                                min={1}
                                                max={6}
                                                value={draft.rulerLineWidth}
                                                onChange={(e) => {
                                                    const n = parseInt(e.target.value || "1", 10);
                                                    update("rulerLineWidth", Number.isFinite(n) ? Math.max(1, Math.min(6, n)) : 1);
                                                }}
                                                className="font-mono text-xs h-8 w-32"
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Code2 className="size-3.5"/>}
                                            label="Tab expands snippets"
                                            hint="Typing a snippet trigger (def, class, try, dataclass… or your own snippet names) then Tab inserts the snippet body."
                                        >
                                            <Switch
                                                checked={draft.tabSnippetExpansion}
                                                onCheckedChange={(v) => update("tabSnippetExpansion", v)}
                                            />
                                        </SettingRow>
                                        {/* ── Multi-cursor modifier — the click key that adds
                                    extra carets. Alt is the classic gesture; Ctrl is the
                                    alternative for layouts where the OS takes Alt+Click
                                    ("make it configurable to use CTRL or ALT in the
                                    settings/configs"). */}
                                        <SettingRow
                                            icon={<MousePointerClick className="size-3.5"/>}
                                            label="Multi-cursor modifier"
                                            hint={"The mouse modifier that places extra carets in the editor. Alt is the classic editor gesture; Ctrl swaps it (then go-to-definition rides Alt) — useful on layouts where the window manager takes Alt+Click. Config key: multiCursorModifier."}
                                        >
                                            <Select
                                                value={draft.multiCursorModifier ?? "alt"}
                                                onValueChange={(v) => update("multiCursorModifier", v === "ctrl" ? "ctrl" : "alt")}
                                            >
                                                <SelectTrigger className="font-mono text-xs h-8 w-32">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="alt">Alt + Click</SelectItem>
                                                    <SelectItem value="ctrl">Ctrl + Click</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        {/* ── Run-value inlay hints master switch — the gray
                                    `: type = value` ghosts after a run ("i don't see it in
                                    the configs/settings to turn it on and off"). */}
                                        <SettingRow
                                            icon={<Sparkles className="size-3.5"/>}
                                            label="Run-value inlay hints"
                                            hint={"After a run, assignment lines for the captured variables show a gray `: type = value` inlay beside the code. This is the master switch (the mypy TYPE inlays have their own gate in Settings → Python → Type checking). Config key: runtimeInlayHints."}
                                        >
                                            <Switch
                                                checked={draft.runtimeInlayHints !== false}
                                                onCheckedChange={(v) => update("runtimeInlayHints", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Sparkles className="size-3.5"/>}
                                            label="Spell check markdown & text files"
                                            hint="Read-mode files are checked against a dictionary that auto-detects the file's language from its prose (English by default); misspelled words get a wavy red underline, click one to add it to the project dictionary."
                                        >
                                            <Switch
                                                checked={draft.spellCheck}
                                                onCheckedChange={(v) => update("spellCheck", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Sparkles className="size-3.5"/>}
                                            label="Show fixing suggestions"
                                            hint="The misspelled-word popover also lists near-matches from the dictionary (“coment” → comment) — click one to copy it, ready to paste over the word."
                                        >
                                            <Switch
                                                checked={draft.spellSuggestions}
                                                onCheckedChange={(v) => update("spellSuggestions", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Sparkles className="size-3.5"/>}
                                            label="Suggestions shown"
                                            hint="How many fixing suggestions the misspelled-word popover lists (1–8)."
                                        >
                                            <Input
                                                type="number"
                                                min={1}
                                                max={8}
                                                value={draft.spellSuggestionCount}
                                                onChange={(e) => {
                                                    const n = parseInt(e.target.value || "3", 10);
                                                    update("spellSuggestionCount", Number.isFinite(n) ? Math.max(1, Math.min(8, n)) : 3);
                                                }}
                                                className="font-mono text-xs h-8 w-20"
                                                disabled={!draft.spellSuggestions}
                                            />
                                        </SettingRow>
                                        {/* ─── the dictionary LANGUAGE — E20 multi-language
                spell dictionaries. "auto" (default) detects per file
                from the prose, server-side, so it works with zero
                client wiring; the explicit picks ride along as the
                POST body's `dict` field on the viewers' next check. */}
                                        <SettingRow
                                            icon={<Sparkles className="size-3.5"/>}
                                            label="Dictionary"
                                            hint="Which dictionary the spell check uses. Auto-detects the file's language from its prose (English · Español · Français · Deutsch · Italiano · Português · Русский) — the viewer sends this on the next check."
                                        >
                                            <Select
                                                value={draft.spellLanguage}
                                                onValueChange={(v) => update("spellLanguage", v as Settings["spellLanguage"])}
                                            >
                                                <SelectTrigger className="h-8 w-44 text-xs"
                                                               aria-label="Spell check dictionary">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="auto"
                                                                className="text-xs">Auto-detect</SelectItem>
                                                    <SelectItem value="english" className="text-xs">English</SelectItem>
                                                    <SelectItem value="spanish" className="text-xs">Español —
                                                        Spanish</SelectItem>
                                                    <SelectItem value="french" className="text-xs">Français —
                                                        French</SelectItem>
                                                    <SelectItem value="german" className="text-xs">Deutsch —
                                                        German</SelectItem>
                                                    <SelectItem value="italian" className="text-xs">Italiano —
                                                        Italian</SelectItem>
                                                    <SelectItem value="portuguese" className="text-xs">Português —
                                                        Portuguese</SelectItem>
                                                    <SelectItem value="russian" className="text-xs">Русский —
                                                        Russian</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                    </section>

                                    {/* ── Data file tables (CSV / TSV / Excel / parquet / feather) ──
              Presentation of the data-file viewers: zebra rows, a colored
              header band and colored numeric cells. Applied everywhere the
              data tables render — the file-tree CSV viewer, the Excel /
              parquet sheet viewer and the Data files browser preview. */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <TableIcon className="size-3"/>
                                            Data file tables
                                        </h3>
                                        <p className="text-[11px] text-muted-foreground">
                                            Presentation of the CSV / TSV / Excel / parquet / feather
                                            table viewers — in the file tree, the Data files browser and
                                            the sheet viewer.
                                        </p>
                                        <SettingRow
                                            icon={<TableIcon className="size-3.5"/>}
                                            label="Zebra rows"
                                            hint="Alternating row shading so long rows are easier to track across wide tables."
                                        >
                                            <Switch
                                                checked={draft.dataTableZebra}
                                                onCheckedChange={(v) => update("dataTableZebra", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<PaletteIcon className="size-3.5"/>}
                                            label="Colored header"
                                            hint="Emerald-tinted sticky header band, matching the app's data-file accents."
                                        >
                                            <Switch
                                                checked={draft.dataTableColoredHeader}
                                                onCheckedChange={(v) => update("dataTableColoredHeader", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Sigma className="size-3.5"/>}
                                            label="Colored numbers"
                                            hint="Numeric cells are right-aligned and colored — negatives red, positives green; booleans blue; NaN / None gray italics."
                                        >
                                            <Switch
                                                checked={draft.dataTableColoredNumbers}
                                                onCheckedChange={(v) => update("dataTableColoredNumbers", v)}
                                            />
                                        </SettingRow>
                                        {/* the column-stats band. */}
                                        <SettingRow
                                            icon={<Sigma className="size-3.5"/>}
                                            label="Column statistics band"
                                            hint="Per-column type / min / max / mean / unique / missing badges above every data table; the missing badge filters the rows."
                                        >
                                            <Switch
                                                checked={draft.dataTableStatsBand}
                                                onCheckedChange={(v) => update("dataTableStatsBand", v)}
                                            />
                                        </SettingRow>
                                    </section>
                                    {/* ── TESTING — the pytest watch mode (panel item G24).
              The Tests panel's header eye-toggle writes the SAME
              setting (persisted + broadcast via praxam:settings-saved),
              so this row and that switch always agree. */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <FlaskConical className="size-3"/>
                                            Testing
                                        </h3>
                                        <SettingRow
                                            icon={<FlaskConical className="size-3.5"/>}
                                            label="Watch tests on save"
                                            hint="When on, the Tests panel re-runs the test files affected by every saved Python file — the saved test file itself, or the test files that import the changed module (debounced 800 ms). Per-test pass/fail feeds the editor gutter marks and the footer's test badge."
                                        >
                                            <Switch
                                                checked={draft.testWatchOnSave}
                                                onCheckedChange={(v) => update("testWatchOnSave", v)}
                                            />
                                        </SettingRow>
                                    </section>
                                </TabsContent>
                                {/* ──────────────────────────────────────────────────────────────
HISTORY TAB (— "the configs I don't see" round) — the undo
engine's behavior AND the clipboard capture rules in ONE visible
place. Both sections moved here from the long Editor tab (their
rows are unchanged; the search index gained entries so they are
findable) and the clipboard section grew the full Windows-style
capture set: minimum entry size, duplicate policy, row preview
length and the app-copy switch.
────────────────────────────────────────────────────────────── */}
                                <TabsContent value="history"
                                             className="space-y-2.5 mt-3 [&>section+section]:mt-4 [&>section+section]:border-t [&>section+section]:pt-3">
                                    {/* ── undo history (the Ctrl+Z engine's configuration) ── */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Undo2 className="size-3"/>
                                            Undo history
                                        </h3>
                                        <SettingRow
                                            icon={<Undo2 className="size-3.5"/>}
                                            label="Praxam-managed undo"
                                            hint="ON (default): the IDE's own sequenced history owns Ctrl+Z — every edit group walks back in exact order. OFF: the browser's default textarea undo runs (structured edits may clear it). Also in Edit ▸."
                                        >
                                            <Switch
                                                checked={(draft.editorUndoHistory ?? "managed") === "managed"}
                                                onCheckedChange={(v) => update("editorUndoHistory", v ? "managed" : "native")}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Clock className="size-3.5"/>}
                                            label="Grouping timeout (ms)"
                                            hint="Consecutive keystrokes within this window merge into ONE undo group — type &quot;xxx&quot; then &quot;yyy&quot; inside the window and a single Ctrl+Z reverts both; past it they become separate groups. 100–5000, default 1500."
                                        >
                                            <Input
                                                type="number"
                                                min={100}
                                                max={5000}
                                                step={100}
                                                value={draft.undoGroupingMs}
                                                onChange={(e) => {
                                                    const n = parseInt(e.target.value || "1500", 10);
                                                    update("undoGroupingMs", Number.isFinite(n) ? Math.max(100, Math.min(5000, n)) : 1500);
                                                }}
                                                className="font-mono text-xs h-8 w-32"
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<History className="size-3.5"/>}
                                            label="Max history size (states)"
                                            hint="How many undo states are kept in memory per open buffer — the oldest groups are evicted beyond the limit. 10–5000, default 300."
                                        >
                                            <Input
                                                type="number"
                                                min={10}
                                                max={5000}
                                                step={10}
                                                value={draft.undoHistoryMax}
                                                onChange={(e) => {
                                                    const n = parseInt(e.target.value || "300", 10);
                                                    update("undoHistoryMax", Number.isFinite(n) ? Math.max(10, Math.min(5000, n)) : 300);
                                                }}
                                                className="font-mono text-xs h-8 w-32"
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<History className="size-3.5"/>}
                                            label="Multi-cursor undo granularity"
                                            hint="While several cursors are active: Grouped records ONE undo group for the whole batch (a single Ctrl+Z reverts every cursor at once); Per-cursor records one group PER cursor, so each Ctrl+Z steps back through the batch one cursor's edit at a time (the caret lands on the reverted cursor's row)."
                                        >
                                            <div className="flex gap-1.5">
                                                <Button
                                                    variant={(draft.mcUndoGranularity ?? "grouped") === "grouped" ? "default" : "outline"}
                                                    size="sm"
                                                    className="h-8 px-3 text-xs"
                                                    onClick={() => update("mcUndoGranularity", "grouped")}
                                                    title="One Ctrl+Z reverts every cursor's edit at once"
                                                >
                                                    Grouped
                                                </Button>
                                                <Button
                                                    variant={(draft.mcUndoGranularity ?? "grouped") === "per-caret" ? "default" : "outline"}
                                                    size="sm"
                                                    className="h-8 px-3 text-xs"
                                                    onClick={() => update("mcUndoGranularity", "per-caret")}
                                                    title="Each Ctrl+Z reverts one cursor's edit, stepping back through the batch"
                                                >
                                                    Per cursor
                                                </Button>
                                            </div>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<History className="size-3.5"/>}
                                            label="Undo History timeline"
                                            hint="Edit ▸ Undo History… opens the visual timeline of every recorded state — jump straight to any of them, backward or forward, instead of walking Ctrl+Z one group at a time."
                                        >
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="h-8 gap-1.5 text-xs"
                                                onClick={() => {
                                                    // Open the modal through the shared event the page listens to.
                                                    window.dispatchEvent(new Event("praxam:open-undo-history"));
                                                }}
                                                title="Open the Undo History modal"
                                            >
                                                <History className="size-3.5"/>
                                                Open timeline…
                                            </Button>
                                        </SettingRow>
                                    </section>

                                    {/* ── clipboard history (the Win+V-style copy history) ── */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <ClipboardList className="size-3"/>
                                            Clipboard
                                        </h3>
                                        <SettingRow
                                            icon={<ClipboardList className="size-3.5"/>}
                                            label="Clipboard history"
                                            hint="Record every text you copy (Ctrl+C, copy buttons, copy-as-Markdown…) and paste any past entry from the floating Clipboard History panel (Edit ▸ or Ctrl+Shift+V — the editor stays usable while it is open). Stored in LOCAL STORAGE, text only."
                                        >
                                            <Switch
                                                checked={draft.clipboardHistoryEnabled}
                                                onCheckedChange={(v) => update("clipboardHistoryEnabled", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<History className="size-3.5"/>}
                                            label="Clipboard history size (entries)"
                                            hint="How many copied entries are kept — the oldest fall off beyond the limit. 1–500, default 50."
                                        >
                                            <Input
                                                type="number"
                                                min={1}
                                                max={500}
                                                step={5}
                                                value={draft.clipboardHistoryMax}
                                                onChange={(e) => {
                                                    const n = parseInt(e.target.value || "50", 10);
                                                    update("clipboardHistoryMax", Number.isFinite(n) ? Math.max(1, Math.min(500, n)) : 50);
                                                }}
                                                className="font-mono text-xs h-8 w-32"
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Ruler className="size-3.5"/>}
                                            label="Minimum entry size (characters)"
                                            hint="Copies shorter than this are not recorded — raise it to keep single-character copies (a stray Ctrl+C on one letter) out of the history. 1–100, default 1 (record everything)."
                                        >
                                            <Input
                                                type="number"
                                                min={1}
                                                max={100}
                                                step={1}
                                                value={draft.clipboardHistoryMinChars}
                                                onChange={(e) => {
                                                    const n = parseInt(e.target.value || "1", 10);
                                                    update("clipboardHistoryMinChars", Number.isFinite(n) ? Math.max(1, Math.min(100, n)) : 1);
                                                }}
                                                className="font-mono text-xs h-8 w-32"
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<ArrowUpDown className="size-3.5"/>}
                                            label="Duplicate copies"
                                            hint="Move to top (the Windows Win+V behavior): re-copying a stored text moves its entry back to the top. Keep position: the entry stays where it is (only its timestamp refreshes), so the order stays stable while you re-paste snippets."
                                        >
                                            <Select
                                                value={draft.clipboardHistoryDedupe ?? "top"}
                                                onValueChange={(v) => update("clipboardHistoryDedupe", v as "top" | "keep")}
                                            >
                                                <SelectTrigger className="h-8 w-52 text-xs">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="top" className="text-xs">Move to top (Win+V style)</SelectItem>
                                                    <SelectItem value="keep" className="text-xs">Keep position (stable order)</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<AlignLeft className="size-3.5"/>}
                                            label="Row preview length (characters)"
                                            hint="The one-line preview each Clipboard History row shows before the &quot;…&quot; ellipsis. 40–400, default 160."
                                        >
                                            <Input
                                                type="number"
                                                min={40}
                                                max={400}
                                                step={20}
                                                value={draft.clipboardHistoryPreview}
                                                onChange={(e) => {
                                                    const n = parseInt(e.target.value || "160", 10);
                                                    update("clipboardHistoryPreview", Number.isFinite(n) ? Math.max(40, Math.min(400, n)) : 160);
                                                }}
                                                className="font-mono text-xs h-8 w-32"
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<MousePointerClick className="size-3.5"/>}
                                            label="Record tool-button copies"
                                            hint="While ON (default) every copy is recorded — user selections (Ctrl+C) AND the programmatic copy buttons (copy path, copy output, copy-as-Markdown…). OFF records only YOUR selections, so tool buttons never clutter the list."
                                        >
                                            <Switch
                                                checked={draft.clipboardRecordAppCopies}
                                                onCheckedChange={(v) => update("clipboardRecordAppCopies", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Trash2 className="size-3.5"/>}
                                            label="Clear clipboard history"
                                            hint="Remove every stored entry now (the file itself, and everything on your SYSTEM clipboard, is untouched)."
                                        >
                                            <div className="flex items-center gap-2">
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    className="h-8 gap-1.5 text-xs hover:text-red-500"
                                                    onClick={() => {
                                                        // Wipe the store through the shared module.
                                                        ClearClipboardHistory();
                                                    }}
                                                    title="Remove every stored clipboard entry"
                                                >
                                                    <Trash2 className="size-3.5"/>
                                                    Clear now
                                                </Button>
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    className="h-8 gap-1.5 text-xs"
                                                    onClick={() => {
                                                        // Open the floating panel through the shared event.
                                                        window.dispatchEvent(new CustomEvent("praxam:open-clipboard-history"));
                                                    }}
                                                    title="Open the floating Clipboard History panel"
                                                >
                                                    <ClipboardList className="size-3.5"/>
                                                    Open panel…
                                                </Button>
                                            </div>
                                        </SettingRow>
                                    </section>
                                </TabsContent>
                                {/* ──────────────────────────────────────────────────────────────
FOCUS TAB — the floating timer's full configuration plus
the ambient-sound engine, in their proper home (the user
asked for every earlier addition to live in the config).
Writes go straight to lib/focus-settings + lib/ambient,
which the running widget reacts to live.
────────────────────────────────────────────────────────────── */}
                                <TabsContent value="collaboration"
                                             className="space-y-2.5 mt-3 [&>section+section]:mt-4 [&>section+section]:border-t [&>section+section]:pt-3">
                                    {/* the Collaboration tab's two sections (presence prefs +
                live-session hosting policy) moved to
                components/settings/collaboration-tab.tsx — the tab owns
                its collab-store draft directly, zero props. */}
                                    <CollaborationTabSection/>
                                </TabsContent>

                                <TabsContent value="focus"
                                             className="space-y-2.5 mt-3 [&>section+section]:mt-4 [&>section+section]:border-t [&>section+section]:pt-3">
                                    {/* the Focus tab's 230 lines moved to
                components/settings/focus-tab.tsx. */}
                                    <FocusTabSection
                                        focusDraft={focusDraft}
                                        updateFocus={updateFocus}
                                        applyFocusPreset={applyFocusPreset}
                                        ambient={ambient}
                                        ambientGroups={ambientGroups}
                                        toggleAmbient={toggleAmbient}
                                        setAmbientMaster={setAmbientMaster}
                                        toast={toast}
                                    />
                                </TabsContent>

                                <TabsContent value="backup"
                                             className="space-y-2.5 mt-3 [&>section+section]:mt-4 [&>section+section]:border-t [&>section+section]:pt-3">
                                    {/* ── NAMED PROFILES (parity): one-click local
                                        quick-switch of FULL settings snapshots.
                                        Distinct from the Gist cloud sync below —
                                        that one travels snapshots between machines. */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Layers className="size-3"/>
                                            Named profiles
                                        </h3>
                                        <NamedProfilesBlock
                                            draft={draft}
                                            onApplied={(applied) => {
                                                setDraft(applied);
                                                // The store's apply pushed the previous live
                                                // settings onto the revert-history in
                                                // localStorage — refresh the dialog's copy so
                                                // the Revert menu shows it immediately.
                                                setSettingsHistory(readSettingsHistory());
                                            }}
                                        />
                                    </section>
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Database className="size-3"/>
                                            Cache management
                                        </h3>
                                        <p className="text-[11px] text-muted-foreground">
                                            These actions are destructive and cannot be undone. A
                                            confirmation dialog will appear before anything is deleted.
                                        </p>
                                        <div className="flex flex-wrap gap-2">
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="h-8 gap-1.5 text-xs"
                                                onClick={() => setConfirmClear("cache")}
                                            >
                                                <Trash2 className="size-3.5"/>
                                                Clear Output Cache
                                            </Button>
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="h-8 gap-1.5 text-xs"
                                                onClick={() => setConfirmClear("history")}
                                            >
                                                <Trash2 className="size-3.5"/>
                                                Clear Run History
                                            </Button>
                                        </div>
                                    </section>

                                    {/* Backup — export / import the project's .praxam folder as a zip */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Download className="size-3"/>
                                            Backup
                                        </h3>
                                        <p className="text-[11px] leading-relaxed text-muted-foreground">
                                            The buttons download / restore the ACTIVE project's <span
                                            className="font-mono">.praxam</span> folder
                                            (settings.json, appearance.json, notes.json, spell-ignore.json) as ONE zip —
                                            project-portable
                                            settings, not a browser-local dump.
                                        </p>
                                        <div className="flex flex-wrap gap-2">
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="h-8 gap-1.5 text-xs"
                                                onClick={() => void handleExportBackup()}
                                                disabled={backupBusy}
                                                title="Download the active project's .praxam folder as praxam-settings-backup.zip"
                                            >
                                                {backupBusy ? <Loader2 className="size-3.5 animate-spin"/> :
                                                    <Download className="size-3.5"/>}
                                                Export settings
                                            </Button>
                                            <input
                                                type="file"
                                                accept=".zip"
                                                className="hidden"
                                                id="settings-import-zip"
                                                onChange={(e) => {
                                                    const f = e.target.files?.[0];
                                                    e.target.value = "";
                                                    if (!f) return;
                                                    // The restore REPLACES the live settings — hold the
                                                    // file and confirm first (same pattern as Clear
                                                    // cache / Clear run history).
                                                    setPendingBackupFile(f);
                                                    setConfirmClear("importBackup");
                                                }}
                                            />
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="h-8 gap-1.5 text-xs"
                                                onClick={() => document.getElementById("settings-import-zip")?.click()}
                                                disabled={backupBusy}
                                                title="Restore a previously exported praxam-settings-backup.zip into this project's .praxam folder"
                                            >
                                                {backupBusy ? <Loader2 className="size-3.5 animate-spin"/> :
                                                    <Upload className="size-3.5"/>}
                                                Import settings
                                            </Button>
                                        </div>
                                    </section>

                                    {/* ── Cloud sync (GitHub Gist) ──
The settings profile travels between machines as an
ENCRYPTED secret gist on the user's OWN GitHub account:
PBKDF2 (passphrase, 250 000 iterations, random salt) →
AES-256-GCM, so only the ciphertext ever leaves this
device. The token and the passphrase live in memory for
this session only — never persisted, never sent anywhere
except github.com for the API call itself — and are
cleared when the dialog closes; the gist id (+ last
revision) is remembered in localStorage so future pulls on
this machine are one click. */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Github className="size-3"/>
                                            Cloud sync (GitHub Gist)
                                        </h3>
                                        <p className="text-[11px] leading-relaxed text-muted-foreground">
                                            Push the settings profile as an encrypted <span
                                            className="font-mono">secret</span> gist on your own GitHub account and
                                            pull it back on any machine with the same token and passphrase. Only the
                                            ciphertext is stored in the gist; the token and the passphrase never
                                            leave this device except for the github.com API call, and the gist id is
                                            remembered in this browser so future pulls are one click.
                                        </p>
                                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                                            <div className="space-y-1">
                                                <Label className="text-[10px] text-muted-foreground">GitHub token
                                                    (gist scope)</Label>
                                                <Input
                                                    type="password"
                                                    value={gistToken}
                                                    onChange={(e) => setGistToken(e.target.value)}
                                                    className="font-mono text-xs h-8"
                                                    placeholder="ghp_… (a personal access token with the gist scope)"
                                                    autoComplete="off"
                                                    spellCheck={false}
                                                />
                                            </div>
                                            <div className="space-y-1">
                                                <Label className="text-[10px] text-muted-foreground">Encryption
                                                    passphrase</Label>
                                                <Input
                                                    type="password"
                                                    value={gistPassphrase}
                                                    onChange={(e) => setGistPassphrase(e.target.value)}
                                                    className="font-mono text-xs h-8"
                                                    placeholder="Encrypts the profile — the same one pulls it back"
                                                    autoComplete="off"
                                                    spellCheck={false}
                                                />
                                            </div>
                                            <div className="space-y-1 sm:col-span-2">
                                                <Label className="text-[10px] text-muted-foreground">Gist id</Label>
                                                <Input
                                                    value={gistId}
                                                    onChange={(e) => setGistId(e.target.value)}
                                                    className="font-mono text-xs h-8"
                                                    placeholder="Auto-filled after a push — paste one to pull on a new machine"
                                                    spellCheck={false}
                                                />
                                            </div>
                                        </div>
                                        <div className="flex flex-wrap gap-2">
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="h-8 gap-1.5 text-xs"
                                                onClick={() => void handleGistPush()}
                                                disabled={gistSyncBusy}
                                                title="Encrypt the current draft (the exact export payload) and push it to the secret gist"
                                            >
                                                {gistSyncBusy ? <Loader2 className="size-3.5 animate-spin"/> :
                                                    <Upload className="size-3.5"/>}
                                                Push profile to Gist
                                            </Button>
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="h-8 gap-1.5 text-xs"
                                                onClick={() => void handleGistPull()}
                                                disabled={gistSyncBusy}
                                                title="Pull the encrypted profile from the gist, decrypt it and merge it into the draft"
                                            >
                                                {gistSyncBusy ? <Loader2 className="size-3.5 animate-spin"/> :
                                                    <Download className="size-3.5"/>}
                                                Pull profile from Gist
                                            </Button>
                                        </div>
                                        <p
                                            className={cn(
                                                "text-[11px] font-mono break-words",
                                                gistSyncStatus?.Ok
                                                    ? "text-emerald-600 dark:text-emerald-400"
                                                    : gistSyncStatus
                                                        ? "text-destructive"
                                                        : "text-muted-foreground"
                                            )}
                                        >
                                            {gistSyncBusy
                                                ? "Working…"
                                                : gistSyncStatus
                                                    ? gistSyncStatus.Text
                                                    : "Idle — push the draft to create or update the gist, pull to restore it."}
                                        </p>
                                    </section>

                                    {/* ── Settings profiles ──
One-click curated bundles for the three archetypes the
user approved (Student / Pro / Minimal). Each applies a
Partial<Settings> patch over the CURRENT draft (non-
destructive: keys the preset never mentions keep their
value) — then it saves immediately so the profile
survives even if the dialog is dismissed with Escape. */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Sparkles className="size-3"/>
                                            Profiles
                                        </h3>
                                        <p className="text-[11px] text-muted-foreground">
                                            One-click starting points. Applying a profile patches the
                                            settings it lists and saves immediately; everything it
                                            doesn't mention keeps its current value. Export above to
                                            share your tuned profile.
                                        </p>
                                        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="h-auto min-h-14 min-w-0 flex-col items-start gap-0.5 p-3 text-left whitespace-normal"
                                                onClick={() => {
                                                    // profiles flow through applyProfile — the
                                                    // same patch + save + broadcast + project-mirror the
                                                    // plain Save uses (see the comment there).
                                                    applyProfile("Student", {
                                                        // Inline AI help while learning.
                                                        aiCompletionEnabled: true,
                                                        // Guard rails: never lose work, always see errors.
                                                        autoSaveDelayMs: 1500,
                                                        autoSaveOnBlur: true,
                                                        autoFormatOnSave: true,
                                                        confirmCloseUnsavedTab: true,
                                                        autoSwitchToDiagnosticsOnError: true,
                                                        autoSwitchToOutputOnRun: true,
                                                        // Gentle run posture.
                                                        runTimeoutSeconds: 60,
                                                        runDurationWarningThreshold: 10,
                                                        confirmRunAll: true,
                                                        warnNoPython: true,
                                                        // Learning aids.
                                                        enableScriptNotes: true,
                                                        showSymbolOutline: true,
                                                        inlineDiagnostics: true,
                                                        codeFolding: true,
                                                        codeFontSize: 14,
                                                    });
                                                }}
                                                title="Learning-friendly: inline AI help, autosave + auto-format, jump to errors, notes + symbol outline, bigger code"
                                            >
                <span className="flex items-center gap-1.5 font-semibold text-xs">
                  <GraduationCap className="size-3.5 text-icon-info"/>
                  Student
                </span>
                                                <span
                                                    className="w-full text-[10px] text-muted-foreground font-normal leading-snug">
                  Inline AI help, autosave + auto-format, jump to errors, notes & outline, larger code
                </span>
                                            </Button>
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="h-auto min-h-14 min-w-0 flex-col items-start gap-0.5 p-3 text-left whitespace-normal"
                                                onClick={() => {
                                                    // profiles flow through applyProfile (see
                                                    // the Student button / the helper comment).
                                                    applyProfile("Pro", {
                                                        // Full power posture.
                                                        aiCompletionEnabled: true,
                                                        inspectVariables: true,
                                                        captureDataframes: true,
                                                        runTimeoutSeconds: 300,
                                                        runDurationWarningThreshold: 0,
                                                        runNotifyMode: "hidden",
                                                        historyMaxEntries: 40,
                                                        // Move fast without losing anything.
                                                        autoSaveDelayMs: 800,
                                                        autoFormatOnSave: true,
                                                        // Editor power features.
                                                        stickyScroll: true,
                                                        showMinimap: true,
                                                        showGitDiffGutter: true,
                                                        highlightCurrentLine: true,
                                                    });
                                                }}
                                                title="Power-user: 5-minute runs, no duration warnings, variable inspection + dataframe capture, sticky scroll, minimap, git gutters, longer history"
                                            >
                <span className="flex items-center gap-1.5 font-semibold text-xs">
                  <Zap className="size-3.5 text-amber-500"/>
                  Pro
                </span>
                                                <span
                                                    className="w-full text-[10px] text-muted-foreground font-normal leading-snug">
                  5-min runs, variable & dataframe capture, sticky scroll, minimap, git gutters
                </span>
                                            </Button>
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="h-auto min-h-14 min-w-0 flex-col items-start gap-0.5 p-3 text-left whitespace-normal"
                                                onClick={() => {
                                                    // profiles flow through applyProfile (see
                                                    // the Student button / the helper comment).
                                                    applyProfile("Minimal", {
                                                        // Distraction-free editing.
                                                        aiCompletionEnabled: false,
                                                        inlineDiagnostics: false,
                                                        showMinimap: false,
                                                        showSymbolOutline: false,
                                                        showRecentFiles: false,
                                                        showGitStatus: false,
                                                        showFolderSize: false,
                                                        showFileSizeInDropdown: false,
                                                        showWhitespace: false,
                                                        // Quiet panels and chrome.
                                                        bottomTabsIconOnly: true,
                                                        autoSwitchToOutputOnRun: false,
                                                        autoSwitchToDiagnosticsOnError: false,
                                                        toastDuration: 2500,
                                                        actionNotifications: false,
                                                        runNotifyMode: "off",
                                                    });
                                                }}
                                                title="Distraction-free: no completion popups, no inline diagnostics, no minimap/outline/recents/git chips, icon-only tabs, quiet toasts"
                                            >
                <span className="flex items-center gap-1.5 font-semibold text-xs">
                  <Moon className="size-3.5 text-icon-ai"/>
                  Minimal
                </span>
                                                <span
                                                    className="w-full text-[10px] text-muted-foreground font-normal leading-snug">
                  No popups or inline hints, no minimap/outline, icon-only tabs, quiet toasts
                </span>
                                            </Button>
                                        </div>
                                    </section>


                                    {/* Keyboard shortcuts reference */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Keyboard className="size-3"/>
                                            Keyboard Shortcuts
                                        </h3>
                                        <div className="grid grid-cols-2 gap-2 text-xs">
                                            {[
                                                ["Ctrl+K", "Search scripts"],
                                                ["⌘⇧H", "Run history"],
                                                ["Ctrl+/", "Snippet palette"],
                                                ["Ctrl+Enter", "Run script"],
                                                ["Ctrl+,", "Toggle theme"],
                                            ].map(([key, desc]) => (
                                                <div key={key} className="flex items-center gap-2">
                                                    <kbd
                                                        className="px-1.5 py-0.5 rounded bg-muted text-foreground/80 font-mono text-[10px]">
                                                        {key}
                                                    </kbd>
                                                    <span className="text-muted-foreground">{desc}</span>
                                                </div>
                                            ))}
                                        </div>
                                    </section>
                                </TabsContent>

                                {/* Accessibility options live in the Tools → Accessibility
              sub-menu on the top menu bar — no separate settings tab
              to avoid redundancy. The sub-menu has all 14 toggles
              with checkmarks + tooltips. */}

                                {/* Advanced section — editor enhancements, panel/run behavior,
              AI, sidebar */}
                                <TabsContent value="advanced"
                                             className="space-y-2.5 mt-3 [&>section+section]:mt-4 [&>section+section]:border-t [&>section+section]:pt-3">
                                    {/* Updates & diagnostics — the update-check cadence /
              repository (their search-index entries point at THIS tab) plus
              the performance HUD. They used to live in the Editor tab, so
              search jumps landed on Advanced with no matching row to
              highlight — the "no green border" report. */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Rocket className="size-3"/>
                                            Updates &amp; diagnostics
                                        </h3>
                                        <SettingRow
                                            icon={<Rocket className="size-3.5"/>}
                                            label="Check for updates"
                                            hint="Praxam asks the GitHub releases API whether a newer version is out and reminds you with a toast when it finds one (Help ▸ Check for Updates… runs a check any time)."
                                        >
                                            <Select
                                                value={draft.updateCheckMode ?? "startup"}
                                                onValueChange={(v) => update("updateCheckMode", v as "startup" | "daily" | "weekly" | "off")}
                                            >
                                                <SelectTrigger className="h-8 w-44 text-xs">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="startup" className="text-xs">Every startup</SelectItem>
                                                    <SelectItem value="daily" className="text-xs">Once a day</SelectItem>
                                                    <SelectItem value="weekly" className="text-xs">Once a week</SelectItem>
                                                    <SelectItem value="off" className="text-xs">Never</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Github className="size-3.5"/>}
                                            label="Update repository"
                                            hint="The GitHub repository (owner/name) the update check reads releases from."
                                        >
                                            <div className="flex items-center gap-1.5">
                                                <Input
                                                    value={draft.updateRepo}
                                                    onChange={(e) => update("updateRepo", e.target.value)}
                                                    placeholder="HossamBalaha/Praxam"
                                                    className="h-8 w-52 font-mono text-xs"
                                                    aria-label="GitHub repository to check for updates"
                                                />
                                                <Button
                                                    variant="outline"
                                                    size="sm"
                                                    className="h-8 gap-1.5 text-xs"
                                                    onClick={() => void runManualUpdateCheck()}
                                                    disabled={updateCheckBusy}
                                                    title="Check GitHub for a newer release right now"
                                                >
                                                    {updateCheckBusy ? (
                                                        <Loader2 className="size-3.5 animate-spin"/>
                                                    ) : (
                                                        <RotateCw className="size-3.5"/>
                                                    )}
                                                    Check now
                                                </Button>
                                            </div>
                                        </SettingRow>
                                        {updateCheckMessage && (
                                            <p
                                                className={cn(
                                                    "rounded-md border px-2.5 py-1.5 text-xs",
                                                    updateCheckMessage.kind === "error"
                                                        ? "border-red-500/40 bg-red-500/10 text-red-600 dark:text-red-400"
                                                        : updateCheckMessage.kind === "update"
                                                            ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                                                            : "border-border bg-muted/30 text-muted-foreground"
                                                )}
                                                role="status"
                                            >
                                                {updateCheckMessage.text}
                                            </p>
                                        )}
                                        <SettingRow
                                            icon={<Activity className="size-3.5"/>}
                                            label="Show the performance HUD"
                                            hint="FPS, keystroke-to-paint latency, long tasks, SSE throughput, queue depths and per-panel render counts — regressions as numbers, before they're flicker."
                                        >
                                            <Switch
                                                checked={draft.showPerfHud}
                                                onCheckedChange={(v) => update("showPerfHud", v)}
                                            />
                                        </SettingRow>
                                    </section>

                                    {/* Panel / run behavior section — new cog options that make
              the app more dynamic and configurable. */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Terminal className="size-3"/>
                                            Panel & run behavior
                                        </h3>
                                        <SettingRow
                                            icon={<Terminal className="size-3.5"/>}
                                            label="Default bottom panel tab"
                                            hint="Which tab is active when a script is selected: Output, Diagnostics, or Notes."
                                        >
                                            <Select
                                                value={draft.defaultBottomTab}
                                                onValueChange={(v) => update("defaultBottomTab", v as "output" | "diag" | "notes")}
                                            >
                                                <SelectTrigger className="h-8 w-32 text-xs">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="output">Output</SelectItem>
                                                    <SelectItem value="diag">Diagnostics</SelectItem>
                                                    <SelectItem value="notes">Notes</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Terminal className="size-3.5"/>}
                                            label="Auto-switch to Output on run"
                                            hint="When a run starts, switch the bottom panel to the Output tab automatically."
                                        >
                                            <Switch
                                                checked={draft.autoSwitchToOutputOnRun}
                                                onCheckedChange={(v) => update("autoSwitchToOutputOnRun", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Terminal className="size-3.5"/>}
                                            label="Run selection target"
                                            hint="Interactive window: send the editor selection to the persistent console kernel (REPL — variables survive across runs) or to a fresh script process (classic Run)."
                                        >
                                            <Select
                                                value={draft.runSelectionTarget ?? "script"}
                                                onValueChange={(v) => update("runSelectionTarget", v === "console" ? "console" : "script")}
                                            >
                                                <SelectTrigger className="h-8 w-44 text-xs">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="script" className="text-xs">Fresh script (classic)</SelectItem>
                                                    <SelectItem value="console" className="text-xs">Console kernel (REPL)</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Wrench className="size-3.5"/>}
                                            label="Auto-switch to Diagnostics on error"
                                            hint="When a lint/typecheck finishes with errors, switch the bottom panel to the Diagnostics tab."
                                        >
                                            <Switch
                                                checked={draft.autoSwitchToDiagnosticsOnError}
                                                onCheckedChange={(v) => update("autoSwitchToDiagnosticsOnError", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Terminal className="size-3.5"/>}
                                            label="Default run mode"
                                            hint="Which mode the Run button uses by default: normal or coverage."
                                        >
                                            <Select
                                                value={draft.defaultRunMode === "sandbox" ? "normal" : draft.defaultRunMode}
                                                onValueChange={(v) => update("defaultRunMode", v as "normal" | "coverage")}
                                            >
                                                <SelectTrigger className="h-8 w-32 text-xs">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="normal">Normal</SelectItem>
                                                    <SelectItem value="coverage">Coverage</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        {/* RUN IN SANDBOX — the real isolation layer
                                        (src/lib/run-sandbox.ts): read-only system,
                                        writable project only, tmpfs /tmp + HOME, no
                                        network, dies with the server; fail-safe when
                                        bwrap is missing (the run is rejected). */}
                                        <SettingRow
                                            icon={<ShieldCheck className="size-3.5"/>}
                                            label="Run in sandbox (Linux bubblewrap)"
                                            hint="Every run is wrapped in a bubblewrap (bwrap) profile on Linux: the system mounts read-only, the project folder is the only writable path, /tmp and HOME are a private tmpfs, and the sandbox has no network. Fail-safe: when bwrap is missing the run fails with an install hint instead of silently running unsandboxed."
                                        >
                                            <div className="flex gap-1.5">
                                                <Button
                                                    variant={(draft.runSandboxMode ?? "off") === "off" ? "default" : "outline"}
                                                    size="sm"
                                                    className="h-8 px-3 text-xs"
                                                    onClick={() => update("runSandboxMode", "off")}
                                                    title="Run unsandboxed (the classic behavior)"
                                                >
                                                    Off
                                                </Button>
                                                <Button
                                                    variant={draft.runSandboxMode === "linux-bwrap" ? "default" : "outline"}
                                                    size="sm"
                                                    className="h-8 px-3 text-xs"
                                                    onClick={() => update("runSandboxMode", "linux-bwrap")}
                                                    title="Wrap every run in the Linux bubblewrap isolation profile"
                                                >
                                                    Linux sandbox
                                                </Button>
                                            </div>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<StickyNote className="size-3.5"/>}
                                            label="Confirm before closing unsaved tab"
                                            hint="When you close an editor tab with unsaved changes, ask first."
                                        >
                                            <Switch
                                                checked={draft.confirmCloseUnsavedTab}
                                                onCheckedChange={(v) => update("confirmCloseUnsavedTab", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Clock className="size-3.5"/>}
                                            label="Auto-save on tab blur"
                                            hint="Save the active script when its tab loses focus, in addition to the auto-save debounce."
                                        >
                                            <Switch
                                                checked={draft.autoSaveOnBlur}
                                                onCheckedChange={(v) => update("autoSaveOnBlur", v)}
                                            />
                                        </SettingRow>
                                        {/* ── EXAMPLES OPEN MODE — with a project loaded,
                             examples can save straight into the project
                             (classic) or open as unsaved drafts. */}
                                        <SettingRow
                                            icon={<History className="size-3.5"/>}
                                            label="Examples open mode (with a project open)"
                                            hint="How a new example from the Examples menu opens while a project is loaded: saved straight into the project folder, or opened as an unsaved in-memory draft you Save As later. With no project open, examples always open as drafts."
                                        >
                                            <Select
                                                value={draft.exampleOpenMode ?? "draft"}
                                                onValueChange={(v) => update("exampleOpenMode", v as "save" | "draft")}
                                            >
                                                <SelectTrigger className="h-7 w-56 text-xs">
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    <SelectItem value="save">Save into the project folder</SelectItem>
                                                    <SelectItem value="draft">Open as an unsaved draft</SelectItem>
                                                </SelectContent>
                                            </Select>
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Eye className="size-3.5"/>}
                                            label="Show cursor position in footer"
                                            hint="Display the current line:column in the footer (useful for tracking location)."
                                        >
                                            <Switch
                                                checked={draft.showCursorPositionInFooter}
                                                onCheckedChange={(v) => update("showCursorPositionInFooter", v)}
                                            />
                                        </SettingRow>
                                    </section>

                                    {/* Editor enhancements — the code viewer's view-mode features
              (folding, minimap, Prism highlighting, whitespace, hints). */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Code2 className="size-3"/>
                                            Editor enhancements
                                        </h3>
                                        <p className="text-[11px] text-muted-foreground">
                                            These features enhance the code viewer in view mode (read-only).
                                            The edit mode uses a lightweight textarea for reliability.
                                        </p>
                                        <SettingRow
                                            icon={<Code2 className="size-3.5"/>}
                                            label="Code folding (view mode)"
                                            hint="Click the chevron next to a def/class/for/if/while/try/with line in view mode to collapse just that block. Reduces visual noise on long files. Each chevron sits in its own dedicated gutter to the left of the line numbers."
                                        >
                                            <Switch
                                                checked={draft.codeFolding}
                                                onCheckedChange={(v) => update("codeFolding", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Code2 className="size-3.5"/>}
                                            label="Minimap (view mode)"
                                            hint="Shows a scaled-down overview of the entire file on the right edge of the code viewer."
                                        >
                                            <Switch
                                                checked={draft.showMinimap}
                                                onCheckedChange={(v) => update("showMinimap", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Code2 className="size-3.5"/>}
                                            label="Syntax highlighting"
                                            hint="When on, syntax highlighting runs in a REAL tokenization Worker (src/lib/highlight-worker.ts) — the whole file is tokenized off the main thread, every code view (the Python editor AND the multi-language viewer's CSS/HTML/JS/… source views, edit mode AND view mode) paints worker tokens, and the painted output is pixel-identical to the classic path; long files never freeze the tab and view↔edit switches stay instant. When off (or if the worker is unavailable), Prism runs on the main thread as the fallback."
                                        >
                                            <Switch
                                                checked={draft.webWorkerHighlighting}
                                                onCheckedChange={(v) => update("webWorkerHighlighting", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Highlighter className="size-3.5"/>}
                                            label="Highlight current line"
                                            hint="Draws a subtle background on the line under the mouse / caret so you can track your place."
                                        >
                                            <Switch
                                                checked={draft.highlightCurrentLine}
                                                onCheckedChange={(v) => update("highlightCurrentLine", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Blocks className="size-3.5"/>}
                                            label="Extensions system"
                                            hint="Master toggle for the sandboxed mini-plugin runtime (Tools ▸ Extensions manages the individual first-party examples)."
                                        >
                                            <Switch
                                                checked={draft.extensionsEnabled !== false}
                                                onCheckedChange={(v) => update("extensionsEnabled", v)}
                                            />
                                        </SettingRow>
                                        {/* DESKTOP SERVER PORT — the in-app twin of the
                                            installer's Advanced ask ("no in-app setting to
                                            change it post-install"). Desktop app only; the
                                            web build's row explains it does not apply. */}
                                        <DesktopServerPortRow/>
                                        <DesktopConfigRows/>
                                        <SettingRow
                                            icon={<Hash className="size-3.5"/>}
                                            label="Show whitespace"
                                            hint="Surface trailing whitespace and tab/space differences in the code viewer."
                                        >
                                            <Switch
                                                checked={draft.showWhitespace}
                                                onCheckedChange={(v) => update("showWhitespace", v)}
                                            />
                                        </SettingRow>
                                        <SettingRow
                                            icon={<Clock className="size-3.5"/>}
                                            label="Max line length hint"
                                            hint="Shows a soft warning gutter marker on lines longer than this many characters. 0 = disabled. PEP 8 defaults: 79 (strict) / 99 (modern)."
                                        >
                                            <Input
                                                type="number"
                                                min={0}
                                                max={1000}
                                                value={draft.maxLineLengthHint}
                                                onChange={(e) => {
                                                    const n = parseInt(e.target.value || "0", 10);
                                                    update("maxLineLengthHint", Number.isFinite(n) ? Math.max(0, Math.min(1000, n)) : 0);
                                                }}
                                                className="font-mono text-xs h-8 w-32"
                                            />
                                        </SettingRow>
                                    </section>

                                    {/* The AI section (aiCompletionEnabled + the new integrated
              assistant settings) lives in the AI tab now, not here.
              See the "Integrated AI assistant" section in the AI tab. */}

                                    {/* Sidebar section */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <FolderClosed className="size-3"/>
                                            Sidebar
                                        </h3>
                                        <SettingRow icon={<FolderClosed className="size-3.5"/>}
                                                    label="Show per-folder file-size stats in sidebar">
                                            <Switch
                                                checked={draft.showFolderSize}
                                                onCheckedChange={(v) => update("showFolderSize", v)}
                                            />
                                        </SettingRow>
                                    </section>
                                </TabsContent>

                                {/* Project settings tab — save / reset / clear the per-project
              override file at <project-root>/.praxam/settings.json. */}
                                <TabsContent value="project"
                                             className="space-y-2.5 mt-3 [&>section+section]:mt-4 [&>section+section]:border-t [&>section+section]:pt-3">
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <FolderCog className="size-3"/>
                                            Project settings
                                        </h3>
                                        <p className="text-[11px] text-muted-foreground">
                                            Project settings live in <code
                                            className="font-mono">.praxam/settings.json</code>{" "}
                                            at the active project&apos;s root and override your global
                                            (browser-localStorage)
                                            settings when that project is active. Useful for per-project interpreter
                                            paths,
                                            run timeouts, capture flags, etc.
                                            <span className="block mt-1.5">
 <strong>:</strong> the dialog&apos;s main <strong>Save</strong> button now also writes a copy
                  of your settings to <code className="font-mono">.praxam/settings.json</code> (AI provider keys stay
                  browser-local) — the folder always holds the current settings, never sits empty. The
                  file is created with your settings the first time a project opens, and loaded from
                  there on every later open (.idea-style project settings).
                </span>
                                        </p>
                                        <div className="flex flex-wrap gap-2">
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="h-8 gap-1.5 text-xs"
                                                onClick={handleSaveProjectSettings}
                                                disabled={!onSaveProjectSettings}
                                            >
                                                <Save className="size-3.5"/>
                                                Save As Project Settings
                                            </Button>
                                            <Button
                                                variant="outline"
                                                size="sm"
                                                className="h-8 gap-1.5 text-xs text-destructive hover:text-destructive"
                                                onClick={handleClearProjectSettings}
                                                disabled={!onClearProjectSettings || overriddenKeys.size === 0}
                                            >
                                                <Trash2 className="size-3.5"/>
                                                Clear All Project Settings
                                            </Button>
                                        </div>
                                    </section>

                                    {/* Active overrides list — each row shows the key, its
                project value, and a "Reset To Global" button. */}
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <FolderCog className="size-3"/>
                                            Active overrides ({overriddenKeys.size})
                                        </h3>
                                        {overriddenKeys.size === 0 ? (
                                            <p className="text-[11px] text-muted-foreground">
                                                No project overrides active for this project. Click
                                                &ldquo;Save as project settings&rdquo; to capture the current
                                                settings into the project file.
                                            </p>
                                        ) : (
                                            <div className="space-y-1 max-h-72 overflow-y-auto pr-1">
                                                {Object.entries(projectOverrides ?? {}).map(([key, value]) => (
                                                    <div
                                                        key={key}
                                                        className="flex items-center justify-between gap-3 py-1 border-b last:border-b-0"
                                                    >
                                                        <div className="min-w-0 flex-1">
                                                            <div className="flex items-center gap-1.5">
                                                                <span
                                                                    className="text-sm font-mono text-foreground">{key}</span>
                                                                <Badge variant="outline"
                                                                       className="text-[9px] uppercase tracking-wider">
                                                                    project
                                                                </Badge>
                                                            </div>
                                                            <p className="text-[11px] text-muted-foreground font-mono truncate">
                                                                {formatSettingValue(value)}
                                                            </p>
                                                        </div>
                                                        <Button
                                                            variant="ghost"
                                                            size="sm"
                                                            className="h-7 px-2 text-xs shrink-0"
                                                            onClick={() => handleResetProjectKey(key as keyof Settings)}
                                                            disabled={!onResetProjectKey}
                                                            title="Remove this override — the global value will take effect"
                                                        >
                                                            <RotateCcw className="size-3"/>
                                                            Reset To Global
                                                        </Button>
                                                    </div>
                                                ))}
                                            </div>
                                        )}
                                    </section>
                                </TabsContent>

                                {/* Keyboard shortcuts tab — rebind any shortcut. The live
              handlers (use-keyboard-shortcuts.ts + the editor) route
              through matchesShortcut(), which reads the EFFECTIVE
              binding (custom first, default fallback) — a rebind takes
              effect immediately; the recording flow refuses a combo
              another action already owns (findShortcutOwner), and the
              AUDIT list below surfaces any pre-existing double-binds. */}
                                <TabsContent value="shortcuts"
                                             className="space-y-2.5 mt-3 [&>section+section]:mt-4 [&>section+section]:border-t [&>section+section]:pt-3">
                                    <section className="space-y-2.5">
                                        <h3 className="text-xs font-semibold uppercase tracking-wider text-muted-foreground flex items-center gap-1.5">
                                            <Keyboard className="size-3"/>
                                            Keyboard Shortcuts
                                        </h3>
                                        <p className="text-[11px] text-muted-foreground">
                                            Click a key binding to record a new one. Press the desired
                                            key combination (with ⌘/Ctrl, ⇧, ⌥ modifiers as needed),
                                            then release. Press <kbd
                                            className="font-mono text-[10px] px-1 py-0.5 rounded border bg-muted/50">Esc</kbd>{" "}
                                            to cancel recording. Custom bindings are stored in
                                            localStorage and shown in the Help → Keyboard shortcuts dialog.
                                            Rebinding is live — custom shortcuts override the defaults
                                            immediately.
                                        </p>
                                        {/* conflict banner — the just-recorded combo is
                  already owned by another action; nothing was saved. */}
                                        {shortcutConflict && (
                                            <div
                                                className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
                                                <TriangleAlert className="size-3.5 shrink-0 mt-0.5"/>
                                                <div className="min-w-0">
                                                    <span
                                                        className="font-mono font-semibold">{shortcutConflict.combo}</span>{" "}
                                                    is already bound to{" "}
                                                    <span className="font-medium">{shortcutConflict.ownerAction}</span>.
                                                    Nothing was
                                                    saved — pick a different combination, or rebind the other action
                                                    first.
                                                    <button
                                                        type="button"
                                                        className="ml-2 underline underline-offset-2 hover:text-amber-900 dark:hover:text-amber-100"
                                                        onClick={() => setShortcutConflict(null)}
                                                    >
                                                        Dismiss
                                                    </button>
                                                </div>
                                            </div>
                                        )}
                                        {/* CROSS-GROUP DOUBLE-BIND AUDIT — LIVE and unconditional:
                   the recording flow refuses new conflicts, but bindings
                   that pre-date an index fix (or defaults that collide) can
                   still double-bind; the audit lists every combo owned by
                   more than one action so the user sees it at a glance. It
                   used to be nested INSIDE the conflict banner block, so a
                   pre-existing double-bind rendered NOTHING until a live
                   conflict happened to open the banner. */}
                                        {(() => {
                                            const byCombo = new Map<string, string[]>();
                                            for (const g of SHORTCUT_GROUPS) {
                                                for (const it of g.items) {
                                                    const combo = customShortcuts[it.id] ?? it.keys;
                                                    const owners = byCombo.get(combo) ?? [];
                                                    owners.push(it.action);
                                                    byCombo.set(combo, owners);
                                                }
                                            }
                                            const clashes = [...byCombo.entries()]
                                                .filter(([, owners]) => owners.length > 1)
                                                .sort((a, b) => a[0].localeCompare(b[0]));
                                            if (clashes.length === 0) return null;
                                            return (
                                                <div className="flex items-start gap-2 rounded-md border border-amber-300 bg-amber-50 dark:bg-amber-950/40 px-3 py-2 text-[11px] text-amber-800 dark:text-amber-200">
                                                    <TriangleAlert className="size-3.5 shrink-0 mt-0.5"/>
                                                    <div className="min-w-0">
                                                        <span className="font-semibold">Double bindings detected:</span>{" "}
                                                        {clashes.map(([combo, owners], i) => (
                                                            <span key={combo}>
                                                                {i > 0 && "; "}
                                                                <span className="font-mono font-semibold">{combo}</span>{" "}
                                                                ({owners.join(" / ")})
                                                            </span>
                                                        ))}
                                                    </div>
                                                </div>
                                            );
                                        })()}
                                        <div className="space-y-4 max-h-[50vh] overflow-y-auto pr-1">
                                            {SHORTCUT_GROUPS.map((g) => (
                                                <div key={g.group} className="space-y-1.5">
                                                    <h4 className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                                                        {g.group}
                                                    </h4>
                                                    {g.items.map((it) => {
                                                        const custom = customShortcuts[it.id];
                                                        const isRecording = recordingId === it.id;
                                                        return (
                                                            <div
                                                                key={it.id}
                                                                className="flex items-center justify-between gap-3 py-1"
                                                            >
                          <span className="text-sm text-foreground/80 min-w-0 flex-1 truncate">
                            {it.action}
                              {custom && (
                                  <Badge variant="outline"
                                         className="ml-1.5 text-[9px] uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                                      custom
                                  </Badge>
                              )}
                          </span>
                                                                <div className="flex items-center gap-1.5 shrink-0">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setRecordingId(isRecording ? null : it.id)}
                                                                        className={cn(
                                                                            "font-mono text-[10px] px-2 py-1 rounded border transition-colors min-w-[80px] text-center",
                                                                            isRecording
                                                                                ? "border-emerald-400 ring-2 ring-emerald-400/40 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-700 dark:text-emerald-300"
                                                                                : "bg-muted/50 text-foreground hover:bg-muted"
                                                                        )}
                                                                        title={isRecording ? "Press keys… (Esc to cancel)" : "Click to rebind"}
                                                                    >
                                                                        {isRecording ? "Press keys…" : (custom ?? it.keys)}
                                                                    </button>
                                                                    {custom && (
                                                                        <Button
                                                                            variant="ghost"
                                                                            size="sm"
                                                                            className="h-7 px-2 text-xs"
                                                                            onClick={() => {
                                                                                setCustomShortcuts((prev) => {
                                                                                    const next = {...prev};
                                                                                    delete next[it.id];
                                                                                    saveCustomShortcuts(next);
                                                                                    return next;
                                                                                });
                                                                            }}
                                                                            title="Reset to default binding"
                                                                        >
                                                                            <RotateCcw className="size-3"/>
                                                                        </Button>
                                                                    )}
                                                                </div>
                                                            </div>
                                                        );
                                                    })}
                                                </div>
                                            ))}
                                        </div>
                                    </section>
                                </TabsContent>
                            </div>
                            </div>
                        </Tabs>
                    )}

                    <DialogFooter className="shrink-0 gap-2 border-t px-6 py-3 bg-background">
                        <Button variant="ghost" size="sm" onClick={handleReset} className="gap-1.5">
                            <RotateCcw className="size-3.5"/>
                            {t("settingsResetDefaults")}
                        </Button>
                        {/* PER-TAB RESET — only the active page's rows. */}
                        <Button variant="ghost" size="sm" onClick={handleResetTab} className="gap-1.5">
                            <RotateCcw className="size-3.5"/>
                            {t("settingsResetPage")}
                        </Button>
                        {/* PROFILE PORTABILITY — export/import the settings
                            profile as JSON. */}
                        <div className="flex items-center gap-1">
                            <Button variant="ghost" size="sm" onClick={handleExportProfile} className="gap-1.5">
                                <Download className="size-3.5"/>
                                {t("settingsExport")}
                            </Button>
                            <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md px-3 text-sm text-muted-foreground hover:bg-accent hover:text-foreground">
                                <Upload className="size-3.5"/>
                                {t("settingsImport")}
                                <input
                                    type="file"
                                    accept="application/json,.json"
                                    className="sr-only"
                                    onChange={(e) => void handleImportProfile(e)}
                                />
                            </label>
                        </div>
                        <span className="flex-1"/>
                        {/* SETTINGS HISTORY — revert to any of the last 10
                            saved blobs ("no undo/history for settings
                            changes — saves are immediate"). */}
                        {settingsHistory.length > 0 && (
                            <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                    <Button variant="ghost" size="sm" className="gap-1.5">
                                        <History className="size-3.5"/>
                                        {t("settingsRevert")}
                                    </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="start" className="w-64">
                                    <DropdownMenuLabel className="text-[10px]">Recent saves</DropdownMenuLabel>
                                    {settingsHistory.map((h) => (
                                        <DropdownMenuItem
                                            key={h.at}
                                            onClick={() => {
                                                setDraft(h.settings);
                                                toast({
                                                    title: "Draft restored to an earlier save",
                                                    description: `${new Date(h.at).toLocaleString()} — Save applies it.`,
                                                });
                                            }}
                                            className="gap-2"
                                        >
                                            <History className="size-3.5 shrink-0"/>
                                            <span className="flex-1 truncate text-xs">{new Date(h.at).toLocaleString()}</span>
                                        </DropdownMenuItem>
                                    ))}
                                </DropdownMenuContent>
                            </DropdownMenu>
                        )}
                        <Button variant="outline" size="sm" onClick={() => onOpenChange(false)}>
                            {t("settingsCancel")}
                        </Button>
                        <Button size="sm" onClick={handleSave}>
                            {t("settingsSave")}
                        </Button>
                    </DialogFooter>
                </DialogContent>

                {/* The "Locate venv…" browser — validates the chosen folder
                    server-side, pins the interpreter, and injects the env into
                    the discovered list so the Select shows it as an option. */}
                <VenvLocateDialog
                    open={venvLocateOpen}
                    onOpenChange={setVenvLocateOpen}
                    onLocated={(env: LocatedVenv) => {
                        update("pythonInterpreter", env.path);
                        setDiscoveredEnvs((prev) =>
                            prev.some((e) => e.path === env.path) ? prev : [...prev, env]
                        );
                        toast({
                            title: "Virtualenv located",
                            description: `${env.label}${env.version ? ` — Python ${env.version}` : ""}${env.hasScientificStack ? " · scientific stack ✓" : ""}`,
                            variant: "success",
                        });
                    }}
                />

                {/* Confirmation dialog for destructive cache / history /
                    backup-restore actions. */}
                <AlertDialog
                    open={confirmClear !== null}
                    onOpenChange={(v) => {
                        if (!v) {
                            setConfirmClear(null);
                            setPendingBackupFile(null);
                        }
                    }}
                >
                    <AlertDialogContent className="sm:max-w-md">
                        <AlertDialogHeader>
                            <AlertDialogTitle className="flex items-center gap-2">
                                {confirmClear === "importBackup" ? (
                                    <Upload className="size-5 text-destructive"/>
                                ) : (
                                    <Trash2 className="size-5 text-destructive"/>
                                )}
                                {confirmClear === "cache"
                                    ? "Clear output cache?"
                                    : confirmClear === "history"
                                        ? "Clear run history?"
                                        : confirmClear === "userCss"
                                            ? "Reset custom CSS?"
                                            : "Import backup?"}
                            </AlertDialogTitle>
                            <AlertDialogDescription>
                                {confirmClear === "cache"
                                    ? "This will permanently delete all cached run outputs stored in your browser's localStorage. The scripts themselves are not affected. This action cannot be undone."
                                    : confirmClear === "history"
                                        ? "This will permanently delete all entries in the run history drawer. The scripts themselves are not affected. This action cannot be undone."
                                        : confirmClear === "userCss"
                                            ? "This removes the injected style element and deletes the stored snippet — the app returns to the theme's own styling. This action cannot be undone."
                                            : "This replaces your current settings (and saved profiles) with the backup's contents."}
                            </AlertDialogDescription>
                        </AlertDialogHeader>
                        <AlertDialogFooter>
                            <AlertDialogCancel>Cancel</AlertDialogCancel>
                            <AlertDialogAction
                                className="bg-destructive hover:bg-destructive/90 text-destructive-foreground"
                                onClick={async () => {
                                    if (confirmClear === "cache") {
                                        const {clearCache} = await import("@/lib/output-cache");
                                        clearCache();
                                    } else if (confirmClear === "history") {
                                        const {saveHistory} = await import("@/components/run-history");
                                        saveHistory([]);
                                    } else if (confirmClear === "userCss") {
                                        clearUserCss();
                                        setUserCssDraft("");
                                        setUserCssAppliedAt(null);
                                        toast({
                                            title: "Custom CSS reset",
                                            description: "The injected style element was removed and the stored snippet deleted.",
                                        });
                                    } else if (confirmClear === "importBackup") {
                                        // Runs the EXISTING restore unchanged once the
                                        // user confirmed the replacement.
                                        const f = pendingBackupFile;
                                        setPendingBackupFile(null);
                                        if (f) void handleImportBackup(f);
                                    }
                                    setConfirmClear(null);
                                }}
                            >
                                {confirmClear === "cache"
                                    ? "Clear cache"
                                    : confirmClear === "history"
                                        ? "Clear history"
                                        : confirmClear === "userCss"
                                            ? "Reset CSS"
                                            : "Import backup"}
                            </AlertDialogAction>
                        </AlertDialogFooter>
                    </AlertDialogContent>
                </AlertDialog>
            </Dialog>
        </SettingsRowContext.Provider>
    );
}

/* ------------------------------------------------------------------ */
/*  SearchResultsView — flat list of matching settings                 */

/* ------------------------------------------------------------------ */
/**
 * Renders the flat search-results list shown when the search box has
 * a non-empty query. Each row shows the setting label, its current
 * value, and a badge for the tab it belongs to. Clicking a row jumps
 * to that tab + highlights the row.
 */
function SearchResultsView({
                               results,
                               draft,
                               onSelect,
                           }: {
    results: SettingIndexEntry[];
    draft: Settings;
    onSelect: (entry: SettingIndexEntry) => void;
}) {
    if (results.length === 0) {
        return (
            <div className="py-8 text-center text-sm text-muted-foreground">
                No settings match your search.
            </div>
        );
    }
    return (
        <div className="space-y-1 max-h-[55vh] overflow-y-auto pr-1">
            {results.map((entry) => {
                // Current value for the results list. PRECEDENCE: an entry
                // that ships a valueFrom reader OWNS its display (the
                // collab / focus stores read their own stores; the Ruler
                // master-switch alias renders On/Off) — the reader gets the
                // dialog DRAFT so unsaved in-dialog edits are reflected
                // immediately. Otherwise the Settings DRAFT key when it is
                // one (most rows — "when i change a value in the settings
                // let us say ruler from 75 to 0, and then search for the
                // ruler, it shows the old or default values; it should be
                // the same defined values"), else "—".
                const draftValue = (draft as unknown as Record<string, unknown>)[entry.key];
                const value = entry.valueFrom ? entry.valueFrom(draft) : draftValue;
                return (
                <button
                    key={`${entry.tab}-${entry.rowId ?? entry.key}`}
                    type="button"
                    onClick={() => onSelect(entry)}
                    className="w-full flex items-center justify-between gap-3 px-2 py-1.5 rounded text-left hover:bg-accent transition-colors group"
                >
                    <div className="min-w-0 flex-1 flex items-center gap-2">
                        <CornerDownLeft
                            className="size-3 text-muted-foreground opacity-0 group-hover:opacity-100 shrink-0"/>
                        <div className="min-w-0">
                            <div className="text-sm text-foreground truncate">{entry.label}</div>
                            {entry.hint && (
                                <div className="text-[11px] text-muted-foreground truncate">{entry.hint}</div>
                            )}
                        </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
            <span className="text-[11px] text-muted-foreground font-mono max-w-[160px] truncate">
              {formatSettingValue(value)}
            </span>
                        <Badge variant="outline" className="text-[9px] uppercase tracking-wider shrink-0">
                            {TAB_LABELS[entry.tab] ?? entry.tab}
                        </Badge>
                    </div>
                </button>
                );
            })}
        </div>
    );
}

/* ------------------------------------------------------------------ */
/*  Thin open-gated wrapper                                            */

/* ------------------------------------------------------------------ */
/**
 * PERF wrapper — see SettingsDialogInner's header. Mounts the heavy
 * body only while open (plus a 220 ms hold after close so the Radix
 * exit animation plays), so a closed settings dialog costs ZERO
 * hook work no matter how often the parent re-renders.
 */

/* ── Named profiles block (Backup tab) ──────────────────────────────
 * Lists every local profile — most-recently-APPLIED first, with an
 * "applied …" note and a "current" badge on the profile matching the
 * LIVE saved settings — plus a ONE-CLICK Apply (snapshots the
 * previous settings onto the revert-history, normalizes + writes
 * through saveSettings + the settings-saved broadcast, then refreshes
 * the dialog's draft), confirmed Overwrite and Delete, a per-profile
 * Export and an Import profile… file picker; "Save as…" captures the
 * dialog's CURRENT DRAFT (unsaved edits included — that is the point
 * of capturing here rather than after Save). */
function NamedProfilesBlock({draft, onApplied}: {draft: Settings; onApplied: (applied: Settings) => void}) {
    const {toast} = useToast();
    const [profiles, setProfiles] = React.useState<NamedProfile[]>([]);
    const [nameInput, setNameInput] = React.useState("");
    // PENDING DESTRUCTIVE ACTION — profile Delete / Overwrite only run
    // after the AlertDialog confirms (the same pattern as Clear cache /
    // Clear run history below).
    const [confirmAction, setConfirmAction] = React.useState<null | {kind: "delete" | "overwrite"; name: string}>(null);
    // The hidden file input behind "Import profile…" (single-profile
    // portability — distinct from the whole-config export above).
    const importInputRef = React.useRef<HTMLInputElement | null>(null);
    // Bumps on every praxam:settings-saved broadcast so the "current"
    // badge recomputes when the LIVE saved settings change (Save,
    // Apply, backup import…), not just when this list refreshes.
    const [savedTick, setSavedTick] = React.useState(0);
    const refresh = React.useCallback(() => {
        setProfiles(listNamedProfiles());
    }, []);
    React.useEffect(() => {
        refresh();
    }, [refresh]);
    React.useEffect(() => {
        const onSaved = () => setSavedTick((t) => t + 1);
        window.addEventListener("praxam:settings-saved", onSaved);
        return () => window.removeEventListener("praxam:settings-saved", onSaved);
    }, []);
    // CURRENT BADGE — memoized: the profile(s) whose settings deep-equal
    // the LIVE saved settings (loadSettings, never the draft), keyed on
    // the list + every settings-save broadcast.
    const currentNames = React.useMemo(() => {
        void savedTick;
        const live = loadSettings();
        const out = new Set<string>();
        for (const p of profiles) {
            if (isProfileCurrent(p, live)) out.add(p.name);
        }
        return out;
    }, [profiles, savedTick]);

    const save = () => {
        const res = saveNamedProfile(nameInput, draft);
        if (!res.ok) {
            toast({title: "Could not save the profile", description: res.error, variant: "destructive"});
            return;
        }
        toast({title: `Profile “${nameInput.trim()}” saved`, description: "The current settings dialog state was captured (unsaved edits included)."});
        setNameInput("");
        refresh();
    };

    const apply = (name: string) => {
        const res = applyNamedProfile(name);
        if (!res.ok) {
            toast({title: "Could not apply the profile", description: res.error, variant: "destructive"});
            return;
        }
        onApplied(res.settings);
        toast({title: `Switched to “${name}”`, description: "The full settings snapshot was applied and broadcast — every settings-reactive surface refreshed. The previous settings are on the Revert menu."});
        refresh();
    };

    const exportOne = (name: string) => {
        const payload = serializeNamedProfile(name);
        if (!payload) {
            toast({title: "Could not export the profile", variant: "destructive"});
            return;
        }
        // The codebase's download-file helper (same as the whole-config
        // export): blob → object URL → synthetic anchor click.
        const blob = new Blob([JSON.stringify(payload, null, 2)], {type: "application/json"});
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = `${profileFileName(name)}.praxam-profile.json`;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 1000);
        toast({title: `Profile “${name}” exported`, description: `${profileFileName(name)}.praxam-profile.json holds this one profile — import it on any machine.`});
    };

    const importOne = async (file: File) => {
        let text: string;
        try {
            text = await file.text();
        } catch {
            toast({title: "Could not import the profile", description: "The file could not be read.", variant: "destructive"});
            return;
        }
        const res = importNamedProfileText(text);
        if (!res.ok) {
            toast({title: "Could not import the profile", description: res.error, variant: "destructive"});
            return;
        }
        refresh();
        toast({
            title: `Profile “${res.name}” imported`,
            description: res.renamed
                ? `A profile with that name already existed — imported as “${res.name}”.`
                : "The profile is saved and ready to apply.",
            variant: "success",
        });
    };

    return (
        <div className="space-y-2">
            <p className="text-[11px] leading-relaxed text-muted-foreground">
                Full settings snapshots under a name — one click switches the whole environment
                (editor, keymaps, theme, run options). Local to this browser; the cloud sync below
                travels the same shape between machines.
            </p>
            {profiles.length === 0 ? (
                <p className="text-[11px] text-muted-foreground italic">No profiles yet — save one below.</p>
            ) : (
                <div className="space-y-1">
                    {profiles.map((p) => (
                        <div key={p.name} className="flex items-center gap-2 text-xs">
                            <span className="font-medium flex-1 min-w-0 truncate">
                                {p.name}
                                {currentNames.has(p.name) && (
                                    <Badge variant="outline" className="ml-1.5 text-[9px] uppercase tracking-wider">
                                        current
                                    </Badge>
                                )}
                            </span>
                            {typeof p.appliedAt === "number" && (
                                <span
                                    className="text-[10px] text-muted-foreground shrink-0"
                                    title={new Date(p.appliedAt).toLocaleString()}
                                >
                                    applied {relativeTimeFrom(p.appliedAt)}
                                </span>
                            )}
                            <span className="text-[10px] text-muted-foreground shrink-0">
                                {new Date(p.savedAt).toLocaleDateString()}
                            </span>
                            <Button variant="outline" size="sm" className="h-6 px-2 text-[11px]" onClick={() => apply(p.name)}>
                                Apply
                            </Button>
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 px-2 text-[11px]"
                                title="Download this one profile as a .praxam-profile.json file"
                                onClick={() => exportOne(p.name)}
                            >
                                Export
                            </Button>
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 px-2 text-[11px]"
                                onClick={() => setConfirmAction({kind: "overwrite", name: p.name})}
                            >
                                Overwrite
                            </Button>
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 px-2 text-[11px] text-rose-500 hover:text-rose-400"
                                onClick={() => setConfirmAction({kind: "delete", name: p.name})}
                            >
                                Delete
                            </Button>
                        </div>
                    ))}
                </div>
            )}
            <div className="flex items-center gap-2">
                <Input
                    value={nameInput}
                    onChange={(e) => setNameInput(e.target.value)}
                    onKeyDown={(e) => {
                        // Mirror the Save button's empty-name guard — Enter
                        // used to bypass it and fire the failing save toast
                        // on an empty field.
                        if (e.key === "Enter" && nameInput.trim()) {
                            e.preventDefault();
                            save();
                        }
                    }}
                    placeholder="Profile name (e.g. Teaching, Dark-focus, Screencast)"
                    className="h-8 text-xs flex-1"
                    maxLength={40}
                />
                <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={save} disabled={!nameInput.trim()}>
                    <Save className="size-3.5"/>
                    Save as profile
                </Button>
            </div>
            <div className="flex items-center gap-2">
                <input
                    ref={importInputRef}
                    type="file"
                    accept="application/json,.json"
                    className="hidden"
                    onChange={(e) => {
                        const file = (e.target.files ?? [])[0];
                        e.target.value = "";
                        if (file) void importOne(file);
                    }}
                />
                <Button
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1.5 text-xs"
                    onClick={() => importInputRef.current?.click()}
                    title="Import a single .praxam-profile.json file as a new profile"
                >
                    <Upload className="size-3.5"/>
                    Import profile…
                </Button>
            </div>

            {/* Confirmation for the destructive profile actions (the
                confirmClear pattern — Delete / Overwrite never fire
                straight from the row buttons). */}
            <AlertDialog
                open={confirmAction !== null}
                onOpenChange={(v) => {
                    if (!v) setConfirmAction(null);
                }}
            >
                <AlertDialogContent className="sm:max-w-md">
                    <AlertDialogHeader>
                        <AlertDialogTitle className="flex items-center gap-2">
                            {confirmAction?.kind === "delete" ? (
                                <Trash2 className="size-5 text-destructive"/>
                            ) : (
                                <Save className="size-5 text-destructive"/>
                            )}
                            {confirmAction?.kind === "delete"
                                ? `Delete profile “${confirmAction.name}”?`
                                : `Overwrite profile “${confirmAction?.name ?? ""}” with current settings?`}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            {confirmAction?.kind === "delete"
                                ? "The saved profile will be removed. This cannot be undone."
                                : "The profile's stored snapshot is replaced by the current dialog settings (unsaved edits included). This cannot be undone."}
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction
                            className="bg-destructive hover:bg-destructive/90 text-destructive-foreground"
                            onClick={() => {
                                if (confirmAction?.kind === "delete") {
                                    deleteNamedProfile(confirmAction.name);
                                    toast({title: `Profile “${confirmAction.name}” deleted`});
                                    refresh();
                                } else if (confirmAction?.kind === "overwrite") {
                                    const res = saveNamedProfile(confirmAction.name, draft);
                                    if (res.ok) {
                                        toast({title: `Profile “${confirmAction.name}” overwritten`});
                                        refresh();
                                    }
                                }
                                setConfirmAction(null);
                            }}
                        >
                            {confirmAction?.kind === "delete" ? "Delete profile" : "Overwrite profile"}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
}

export function SettingsDialog(props: SettingsDialogProps) {
    const {open} = props;
    const [rendered, setRendered] = React.useState(open);
    React.useEffect(() => {
        if (open) {
            setRendered(true);
            return;
        }
        const t = setTimeout(() => setRendered(false), 220);
        return () => clearTimeout(t);
    }, [open]);
    if (!rendered) return null;
    return <SettingsDialogInner {...props} />;
}