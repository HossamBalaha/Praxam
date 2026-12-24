"use client";

import * as React from "react";
import dynamic from "next/dynamic";
// edit-menu line utilities + file group icons (parity with the Python editor).
// toolbar icons for the new viewers.
// spell check — SpellCheck icon for the marked-view banner.
import {
    ArrowDown,
    ArrowDownAZ,
    ArrowDownUp,
    ArrowUp,
    BarChart3,
    BookOpen,
    Braces,
    Check,
    ChevronDown,
    ChevronUp,
    CircleAlert,
    ClipboardPaste,
    Code2,
    Columns2,
    Copy,
    CopyPlus,
    Database,
    Download,
    Eraser,
    Eye,
    RotateCw,
    FilePlus2,
    FileText,
    FileType2,
    FileWarning,
    Filter,
    FlaskConical,
    FolderOpen,
    Hash,
    History,
    ListTree,
    Loader2,
    Lock,
    Merge,
    MessageSquare,
    Palette,
    Pencil,
    PencilLine,
    Play,
    Redo2,
    Regex,
    Save,
    Scissors,
    Search,
    ShieldCheck,
    ScrollText,
    Shuffle,
    Sparkles,
    SpellCheck,
    SquarePlus,
    Table2,
    TriangleAlert,
    TextSelect,
    Trash2,
    Type,
    Undo2,
    Wand2,
    Workflow,
    WrapText,
    X,
    ZoomIn,
    ZoomOut
} from "lucide-react";
// light Prism build — only json/yaml/toml are
// highlighted here; "text" passes language={undefined} so no grammar
// is needed.
import {SyntaxHighlighter} from "@/lib/highlighter";
// the persistent-colors fix: the edit-mode backdrop is now the
// KEEP-COLOR EditHighlightBackdrop (the Python editor's + the Markdown
// studio's component) — the old 160 ms typing hot-window swapped the
// whole backdrop to a plain <pre> on every keystroke (the "edited
// line turns black while typing" flicker).
import {EditHighlightBackdrop} from "@/components/code-viewer-edit-backdrop";
// the "diff files visualized like git files" feature: .diff / .patch
// files render through the git-style PATCH surface (per-file section
// cards, colored +/− rows with line-number gutters, word highlights)
// with a persisted Patch ⇄ Source toggle.
import {DiffFileView} from "@/components/DiffFileView";
// mode-switch fix: the VIEW-mode source renders through the
// worker-backed per-line pipeline too (WorkerOrPlainHighlightBlock —
// the same block the Python editor's view uses), because the
// main-thread SyntaxHighlighter element build for a large CSS / HTML
// file costs 300–650 ms per mount — and EVERY view↔edit switch
// unmounted and remounted it, which was the reported "switching
// between view and edit modes lags" for CSS files. The worker block
// paints a metrically-identical <pre> SKELETON instantly (same
// customStyle + gutter chips), tokenizes OFF the main thread, and
// keeps the SyntaxHighlighter as the instant fallback (worker off /
// dead) — pixel-identical output either way (parity is unit-tested in
// highlight-worker-parity.test.ts).
import {WorkerOrPlainHighlightBlock} from "@/components/worker-highlight";
// the shared VIEW-mode overlay host (ruler + spell zigzags)
// now lives in components/CodeViewSurface.tsx (this file crossed the
// 500 KB Babel deoptimization threshold — see the pointer comment below).
import {CodeViewSurface} from "@/components/CodeViewSurface";
// mode-switch fix: the shared customStyle / lineNumberStyle pair
// every source view (raw twin / markdown / html source / split) feeds
// BOTH the worker block and its SyntaxHighlighter fallback — extracted
// into a pure lib module (the 8,500-line lint ceiling).
import {BuildSourceViewStyles} from "@/lib/SourceViewStyle";
// the SHARED sequenced undo/redo engine ("multiple CTRL+Z
// hallucinates" fix) — replaces the hand-rolled fmt-undo arrays.
import {EditorUndoHistory, NotifyUndoEvicted, type EditorUndoSnapshot} from "@/lib/editor-undo";
// the TOTAL (never-throws) IndexedDB key-value store — the session-undo
// persistence below DUAL-WRITES its per-file timeline into it, because
// sessionStorage is scoped to ONE tab and ~5 MB total: a restored session,
// a reload in a new tab or a quota hit finds nothing there, while
// IndexedDB survives all three with room to spare.
import {IdbDelete, IdbGet, IdbSet} from "@/lib/idb-kv";
// the EMMET ABBREVIATION EXPANDER — the html/css buffers open HERE
// (page routes them to this viewer), so their Tab key expands
// abbreviations through the same lib the Python editor uses.
import {EmmetAppliesToKind, ExpandEmmetAtCaret, TryExpandEmmet} from "@/lib/emmet";
import {clampOffset, lineStartOffset, spliceAtOffset, viewSelectionOffset} from "@/lib/caret-insert";
import {RegisterUndoHistoryApi} from "@/lib/UndoHistoryRegistry";
// The SHARED 24-theme registry + praxam.code-theme key — the same
// list the Python editor's bar drives (lib/code-themes). The source
// view resolves through it too, so a pick in either bar restyles
// both viewers.
import {CODE_THEMES, codeBgFor, loadCodeTheme, resolveCodeThemeEntry, saveCodeTheme} from "@/lib/code-themes";
// math rendering for markdown files (README.md etc.) —
// $…$ inline and $$…$$ display blocks render via KaTeX, like
// Obsidian/GitHub. remark-math tokenizes, rehype-katex renders.
import {NotebookView} from "@/components/notebook-view";
import {DbFileViewer, SchemaDiagram, type TableInfo} from "@/components/sqlite-workbench";
// PERF: BUNDLE SPLIT — the per-kind studios/tools (archive, markdown
// studio, JSON inspector, CSV grid, image toolbox, media/audio/PDF)
// total ~7,200 lines that used to ship in the FIRST JS chunk even
// though a visitor typically opens none of them on load. Each is now
// a next/dynamic import loaded on FIRST RENDER of its file kind (the
// loading fallbacks are the kind-aware skeletons). isArchiveFileName
// is a tiny pure helper — importing it statically from the module
// would drag the whole component in, so it re-exports via a
// side-effect-free path below.
import {isArchiveFileName} from "@/lib/archive-match";
import {MinimapColumn} from "@/components/minimap-column";
//.xlsx /.xls /.parquet /
// .feather files open from the file tree into the same pandas-backed
// table the DataFileBrowser uses (/api/data-sheet).
import {CsvTableView, SheetDataView} from "@/components/data-file-browser";
// GitHub-grade markdown renderer — shared with notebook cells + chat.
import {MarkdownGithub} from "@/components/markdown-github";
// the ONE shared formatter engine + registry (edit / view / save /
// explorer right-click all route through it).
import {formatAnySource} from "@/lib/format-any";
// generic line utilities — Edit ▸ Lines parity with the Python editor.
import {
    commentTokenFor,
    deleteLines,
    duplicateLines,
    joinLines,
    moveLines,
    reorderLines,
    toggleComment,
    trimTrailingWhitespaceAll,
} from "@/lib/line-ops";
// comment-continuation prefix for the Enter key (shared with the Python
// editor — pure, unit-tested).
import {commentContinuationPrefix} from "@/lib/editor-block-ops";
import {formattableKindFor} from "@/lib/formattable-kinds";
// the ONE data-driven right-click group renderer — both menus below
// route through it (lib/context-menu-spec.ts gates by file kind).
import {MenuGroups, MenuHeader} from "@/components/context-menu-groups";
import {ANALYZE_LOG_EVENT, type AnalyzeLogEventDetail} from "@/components/log-analyzer-dialog";
import {capabilitiesForKind} from "@/lib/file-capabilities";
// one-click "pip install <module>" button — renders next to any
// ModuleNotFoundError surfaced by the config-validation banner.
import {missingModuleFrom, PipInstallButton} from "@/components/pip-install-button";
import {EnvEditor} from "@/components/env-editor";
import {LogViewer} from "@/components/log-viewer";
import {isFileLocked} from "@/lib/workspace-files";
import {getNamingStyles, interpreterQuery, loadSettings} from "@/lib/settings";
import {useTheme} from "next-themes";
import {useToast} from "@/hooks/use-toast";
import {Button} from "@/components/ui/button";
// The IDE-styled unsaved-changes confirm for the view-mode switch guard
// (the same AlertDialog the Python editor's confirmEditGuard renders).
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
import {cn} from "@/lib/utils";
// FILE-OPEN SPEED: reuse the click-time prefetched promise (same URL)
// instead of issuing a duplicate /api/file request.
import {fileUrlFor, takePrefetched} from "@/lib/prefetch";
import type {FileKind} from "@/lib/scripts";
// prismLanguageFor moved to lib/prism-language.ts (the 8,500-line lint ceiling).
import {prismLanguageFor} from "@/lib/prism-language";
// the HTML toolbar's Format button.
// reindentHtml + the Markdown formatter feed
// the right-click Auto-format / Auto-indent items in BOTH view and
// edit modes; parseSqlSchema gives .sql files the graphical schema
// view; spell marks are shared with the studio + textarea overlay.
// the markdown PREVIEW outline rail (parseMarkdownOutline +
// the github-slugger anchor the heading components emit).
import {headingAnchor, parseMarkdownOutline} from "@/lib/markdown-outline";
// the shared whole-file hygiene passes (trim / blank-run
// collapse / line-ending normalization) — the SAME implementations the
// Python black path and the notebook cells run.
// the curly-family + shell formatters and the MATLAB one.
import {splitFrontMatter} from "@/lib/frontmatter";
import {parseSqlSchema} from "@/lib/sql-schema-parser";
// the HTML preview srcDoc builder — linked <link rel="stylesheet"> CSS
// of sibling files gets fetched and inlined (see lib/html-preview-doc).
import {useHtmlPreviewDoc} from "@/lib/html-preview-doc";
// the shared formatter-kind registry (right-click Formatting menus).
// the ORM design + relations report generators for.sql files.
import {
    ORM_FLAVORS,
    ORM_FLAVOR_DESCRIPTIONS,
    ORM_FLAVOR_LABELS,
    ORM_FLAVOR_TITLES,
    type OrmFlavor,
    generateOrmModels,
    relationsReportFromSchema,
} from "@/lib/sql-orm";
import {markSpellWords, replaceWordEverywhere} from "@/lib/spell-marks";
import {SpellTextOverlay} from "@/components/spell-text-overlay";
// spell hardening the request sequence guard, the
// markup keyword skip-list, the tab-stop / soft-wrap geometry and the
// bracket-pair scanner live in pure (unit-tested) lib modules.
import {filterMarkupSpellIssues} from "@/lib/spell-skip";
import {findBracketPair, findOccurrences} from "@/lib/bracket-match";
import {pixelXOfColumn} from "@/lib/editor-geometry";
// the OFFLINE completion popup (the completion-provider mount): the
// pure keyword tables + document-word collector + matcher + caret
// prefix scanner from completion-provider.ts (unit-tested); the popup
// UI — keys, rendering, positioning — lives in the edit-mode
// textarea below. shouldOfferCompletion / completionSuffix are the
// popup's pure trigger + insertion helpers.
import {
    collectDocumentWords,
    type CompletionCandidate,
    completionSuffix,
    identifierPrefixBefore,
    keywordsForKind,
    matchCompletions,
    shouldOfferCompletion,
} from "@/lib/completion-provider";
// Ctrl/Cmd+D multi-caret selection — routed through the SAME
// rebindable binding the Python editor uses (Settings → Shortcuts).
import {matchesShortcut} from "@/lib/shortcuts";
// the edit-surface MINIMAP (plan) — the pure height / scroll / density
// math for the slim right-rail canvas next to the edit textarea.
// deep-undo.ts — the 30-keystroke pacing experiment is RETIRED from
// this editor (the editing upgrade): per-change coalesced snapshots
// (see the fmt-undo stacks above) make every edit group individually
// undoable — strictly finer than 30-key checkpoints. The pure helper
// + its unit tests remain in lib/deep-undo.ts for the record.
// the language-kinds table — drives the viewer's own Run
// affordance + the runtime status chip for runnable non-Python files.
import {runLanguageForKind, RUNTIME_LABEL_BY_LANGUAGE} from "@/lib/run-languages";
// PEEK REFERENCES (⇧F12) — the same popup the Python editor
// mounts, plus the generic-LSP client half (the /api/lsp/references
// POST for go / typescript / rust) and the shared jump/event helpers
// from lib/peek-references (ReferenceHit, hitIsCurrentFile,
// dispatchOpenReference). The server-toggle helpers mirror the gate
// use-pyright-lsp applies client-side.
import {PeekReferencesPopup} from "@/components/peek-references-popup";
import {fetchViewerReferences, lineColAtOffset} from "@/lib/file-viewer-peek";
import {
    dispatchOpenReference,
    hitIsCurrentFile,
    type ReferenceHit,
} from "@/lib/peek-references";
import {lspLanguageForFile} from "@/lib/lsp-server-registry";
import {lspOffFromSettings, togglesFromLspOff} from "@/lib/pyright-client";
// the Tools ▸ menu on media files lists the toolbox
// registry without pulling the components (catalog only).
import {toolboxToolsForCategory} from "@/components/dev-toolbox";
import {getIndentSettings} from "@/lib/indent";
import {blockCategories, blocksForFile, renderTemplate, spliceTemplate,} from "@/lib/code-templates";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuLabel,
    DropdownMenuSeparator,
    DropdownMenuSub,
    DropdownMenuSubContent,
    DropdownMenuSubTrigger,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuLabel,
    ContextMenuSeparator,
    ContextMenuSub,
    ContextMenuSubContent,
    ContextMenuSubTrigger,
    ContextMenuTrigger,
} from "@/components/ui/context-menu";
// ArchiveTools (the zip/rar/7z/tar viewer, ~1,000 lines) loads on
// first render of an archive file — not in the initial chunk.
const ArchiveTools = dynamic(() => import("@/components/archive-tools").then((m) => m.ArchiveTools), {
    ssr: false,
    // kind-aware loading fallback: while the archive-tools chunk streams
    // in, the archive LISTING shape (toolbar stubs + entry rows) paints —
    // never a blank frame between the FileSkeleton hand-off and the
    // listing fetch.
    loading: () => <FileSkeleton fileKind="other" shape="archive"/>,
});
const ApiClientWorkbench = dynamic(() => import("@/components/api-client-workbench").then((m) => m.ApiClientWorkbench), {
    ssr: false,
    // kind-aware loading fallback: while the workbench chunk streams
    // in, the .http file paints the code-shaped request-list skeleton —
    // never a blank frame.
    loading: () => (
        <div className="p-4 space-y-2" aria-busy="true">
            <div className="rounded-md border p-3 space-y-2">
                {Array.from({length: 6}).map((_, i) => (
                    <div key={i} style={{paddingLeft: `${((i * 13) % 3) * 14}px`}}>
                        <div className="h-3 w-full rounded bg-muted animate-pulse"
                             style={{animationDelay: `${i * 70}ms`}}/>
                    </div>
                ))}
            </div>
        </div>
    ),
});
const HexEditor = dynamic(() => import("@/components/hex-editor").then((m) => m.HexEditor), {
    ssr: false,
    // hex-grid fallback (offset + byte columns) while the chunk streams.
    loading: () => <FileSkeleton fileKind="other" shape="hex"/>,
});
// the new kind-aware viewers — markdown studio
// (split editor + live preview), JSON inspector (tree + JSONPath), the
// .env form editor, the editable CSV/XLSX grid, the level-colored log
// viewer, the image toolbox (zoom/probe/compare/crop), media tooling
// (waveform / A-B loop / frame grab / trim) and the PDF toolkit
// (thumbnails / text search / extract / rotate).
const MarkdownStudio = dynamic(() => import("@/components/markdown-studio").then((m) => m.MarkdownStudio), {
    ssr: false,
    // document-shaped fallback while the studio chunk streams in on the
    // FIRST markdown Edit — the viewer's own fetch gate has already
    // cleared by then, so without this the pane went blank mid-handoff.
    loading: () => <FileSkeleton fileKind="markdown"/>,
});
// ```mermaid fenced blocks moved into MarkdownGithub (the GitHub-grade
// renderer owns fenced-code handling now — see markdown-github.tsx).
const JsonInspector = dynamic(() => import("@/components/json-inspector").then((m) => m.JsonInspector), {
    ssr: false,
    // code-shaped fallback while the JSON inspector chunk streams in.
    loading: () => <FileSkeleton fileKind="json"/>,
});

const CsvGridEditor = dynamic(() => import("@/components/csv-grid-editor").then((m) => m.CsvGridEditor), {
    ssr: false,
    // table-shaped fallback while the grid-editor chunk streams in.
    loading: () => <FileSkeleton fileKind="csv"/>,
});

const ImageToolbox = dynamic(() => import("@/components/image-toolbox").then((m) => m.ImageToolbox), {
    ssr: false,
    // image-block fallback (defense in depth — the viewer's own
    // full-cover overlay normally hides the chunk window).
    loading: () => <FileSkeleton fileKind="image"/>,
});
// the media-tools split — video files keep MediaTools
// (video-only now); audio files get the dedicated AudioTools player
// + the Audio studio toolbox category.
const MediaTools = dynamic(() => import("@/components/media-tools").then((m) => m.MediaTools), {
    ssr: false,
    // player-shaped fallback while the video-tools chunk streams in.
    loading: () => <FileSkeleton fileKind="video"/>,
});
const AudioTools = dynamic(() => import("@/components/audio-tools").then((m) => m.AudioTools), {
    ssr: false,
    // equalizer-bar fallback while the audio-tools chunk streams in.
    loading: () => <FileSkeleton fileKind="audio"/>,
});
const PdfTools = dynamic(() => import("@/components/pdf-tools").then((m) => m.PdfTools), {
    ssr: false,
    // page-card fallback while the pdf-tools chunk streams in.
    loading: () => <FileSkeleton fileKind="pdf"/>,
});

/**
 * FileViewer — a renderer for non-Python files selected from the
 * folder tree. Picks the right renderer based on the file's `kind`:
 *
 *   markdown → render as Markdown (toggleable to raw editor)
 *   text     → plain textarea viewer (read-only by default, Edit to write)
 *   json     → syntax-highlighted JSON viewer (Edit to write)
 *   yaml     → syntax-highlighted YAML viewer (Edit to write)
 *   toml     → syntax-highlighted TOML viewer (Edit to write)
 *   html     → render in a sandboxed iframe
 *   csv      → simple table viewer (the rich CSV table lives in DataFileBrowser)
 *   spreadsheet → pandas table viewer for xlsx/xls/parquet/feather
 *             (SheetDataView via /api/data-sheet — same as the
 *             DataFileBrowser preview, incl. workbook sheet tabs)
 *   image    → <img> with the file URL
 *   video    → <video controls>
 *   audio    → <audio controls>
 *   pdf      → <iframe> with the browser's PDF viewer
 *   ipynb    → notebook-rendered output (existing components handle this)
 *   other    → friendly "Unsupported file type" message
 *
 * The file's raw bytes are served by `/api/file?folder=X&file=Y`,
 * which sets the right Content-Type so the browser can render
 * images / videos / PDFs inline.
 *
 * For editable kinds (markdown, text, json, yaml, toml), the Edit
 * button switches to a textarea. The Save button PUTs the new
 * content to `/api/import-py` (which already handles arbitrary
 * text files — it just writes them to disk under the folder
 * folder). The save is debounced when `autoSaveDelayMs > 0`.
 */
/* The editable text/source kinds — ONE list (previously duplicated
   in the body switcher AND the main component; both now read this).
   It also gates the union bar (File ▾ / AI ▾ / theme / Find). Exported
   so the page can answer the extension host's editor-availability
   probe (praxam.hasActiveEditor) with the same truth this viewer
   applies inserts with. */
export const EDITABLE_TEXT_KINDS: readonly string[] = [
    "markdown", "text", "json", "yaml", "toml", "sql", "r", "shell", "log", "html",
    "css", "javascript", "typescript", "matlab", "java", "c", "cpp",
    "ruby", "php", "go",
    "lua", "perl", "rust", "julia", "kotlin", "swift",
    "powershell", "batch",
    "zig", "dart", "groovy", "scala", "elixir",
    "haskell", "erlang", "clojure", "ocaml", "fsharp", "graphql",
];

/* SESSION CONTENT CACHE (stale-while-revalidate) — re-opening a file
 * this viewer already loaded paints INSTANTLY from this map: no
 * skeleton, no SKELETON_MIN_MS hold (that gate exists so the FIRST
 * load's skeleton is readable — re-playing it on every tab switch
 * back was the reported "flicker"). A background no-store re-fetch
 * follows; if the disk copy changed (external edit, notebook save,
 * …), the fresh text replaces the cached paint in place. The mirror
 * effect below keeps entries coherent with every setContent path
 * (fetch, save, grid edit, .http serialization…). */
const fileContentCache = new Map<string, { content: string; truncated: boolean }>();
const FILE_CONTENT_CACHE_MAX = 32;

function rememberFileContent(url: string, content: string, truncated: boolean) {
    if (!url || !content) return;
    // re-insert at the end so eviction below drops the OLDEST entry.
    if (fileContentCache.has(url)) fileContentCache.delete(url);
    fileContentCache.set(url, {content, truncated});
    if (fileContentCache.size > FILE_CONTENT_CACHE_MAX) {
        const oldest = fileContentCache.keys().next().value;
        if (oldest !== undefined) fileContentCache.delete(oldest);
    }
}

interface FileViewerProps {
    fileName: string;
    fileKind: FileKind;
    folderSlug: string;
    fileSlug: string;
    /** Initial text content (fetched server-side for text files). */
    initialContent?: string;
    /** Called when the user edits and saves a text file. The identity
     * argument lets the parent reject a stale autosave that fired
     * after the user switched files. */
    onSaveEdit?: (
        content: string,
        identity?: { folderSlug?: string; fileSlug?: string }
    ) => Promise<void>;
    /** Auto-save debounce in ms (0 = manual save only). */
    autoSaveDelayMs?: number;
    /** View-mode Auto-format / Auto-indent: after switching to the
     *  editor, wait this many ms before applying the formatted text
     *  (Settings → Formatting; 0 = apply in the same render batch). */
    formatSwitchDelayMs?: number;
    /** Whether the file is being fetched. */
    loading?: boolean;
    /** line-height multiplier, matching the Python
     *  editor (1.2–2.0, default 1.6). */
    lineHeight?: number;
    /** extra letter spacing in px (0 = font default). */
    letterSpacing?: number;
    // ─── additions ────────────────────────────────────────
    /** Other images in the SAME folder — feeds the image toolbox's
     *  side-by-side / blink compare (page passes the folder's image
     *  files with ready URLs). */
    siblingImages?: Array<{ fileSlug: string; fileName: string; src: string }>;
    /** Open the Chart preview dialog for this CSV (Data ▸ Chart preview). */
    onOpenChart?: () => void;
    /** Open the Transform pipeline dialog for this CSV. */
    onOpenTransform?: () => void;
    /** Opens the SQLite SQL workbench for this file — optionally
     *  straight onto one table (Data view), straight on the visual
     *  schema editor (view "schema"), or straight into WRITE mode
     *  (write=true — the header's "Edit database" button: the
     *  workbench opens with its write toggle ON, on the schema
     *  editor, so editing is one click). */
    onOpenWorkbench?: (table?: string, view?: "data" | "schema", write?: boolean) => void;
    /** report the unsaved-buffer state (edit mode
     *  or Markdown studio) so the page can ask Save / Discard before a
     *  tab or tree switch drops the buffer. */
    onDirtyChange?: (dirty: boolean) => void;
    /** report the open file's TEXT up to the page (the Screenshot
     *  Studio's Screenshot: code / Screenshot: selection render from
     *  it; also any future page-level feature that needs the content
     *  without re-fetching). Fires whenever the loaded content or file
     *  identity changes — not on every keystroke. */
    onContentKnown?: (info: { content: string; fileName: string }) => void;
    /** EXTERNAL-CHANGE REVALIDATION COUNTER — the page bumps it on every
     *  folders refresh (watcher events included); a bump with the same
     *  open file triggers one silent background re-fetch of the disk copy
     *  (clean buffer adopts, dirty buffer raises the conflict banner
     *  instead of a silent last-write-wins). "Only the tree is watched:
     *  external edits to an open file's content don't refresh the
     *  buffer." */
    contentVersion?: number;
    /** Run this file from the viewer header — wired for every
     *  runnable kind (java / r / .m / js / ts / ruby / php / go …), so
     *  the Run control lives WITH the file, not only in the top toolbar. */
    onRun?: () => void;
    /** Run the SELECTED text (or the caret's line) through the
     *  file's language runtime — the exact "Run selection" the Python
     *  editor's context menu offers, now mirrored for every runnable
     *  non-Python kind (the run API takes a code override, so the
     *  selection runs under node / Rscript / bash / ruby … the same
     *  way Python's does). */
    onRunSelection?: (code: string) => void;
    /** Send a prompt to the integrated AI chat — mirrors the Python
     *  editor's onAiPrompt wiring so the AI ▸ context-menu group shows
     * for every kind whose capabilities allow it. */
    onAiPrompt?: (text: string) => void;
    /** The app-level code-theme default (Settings ▸ Editor ▸ Code theme)
     *  — resolved through the SAME shared registry + praxam.code-theme
     *  key the Python editor uses (lib/code-themes). */
    codeSyntaxTheme?: string;
    /** the runtime status for the open file's language (from
     *  GET /api/runtime-check): ok=false renders the “not installed”
     *  chip whose tooltip carries the install hint. Null = unknown yet. */
    runStatus?: {
        label: string;
        ok: boolean;
        version: string;
        installHint: string;
    } | null;
    /** Column ruler — the same guide the Python editor draws
     *  (Settings → Editor → Column ruler): a faint vertical line at
     *  this column in BOTH the read and the edit view of every code
     *  file, 0 = off. */
    rulerColumn?: number;
    /** Ruler line WIDTH in px (1–6) — styles the guide above. */
    rulerLineWidth?: number;
    /** Markdown PREVIEW reading width (Settings ▸ Formatting ▸
     *  Markdown): sizes the rendered document's prose column; the ruler
     *  above draws over that column at its configured column. */
    mdPreviewWidth?: "narrow" | "medium" | "wide" | "full";
    /** Open the containing folder in the OS file explorer — the
     *  File ▸ group mirrors the Python editor's same row (page
     *  passes the same handleOpenFolder). */
    onOpenFolder?: () => void;
    /** Extension/snippet INSERT signal — the same {content, nonce}
     *  contract the Python CodeViewer consumes: a plugin text insert
     *  (editor.insertText) lands in the open NON-Python file by
     *  switching it to edit mode and appending at the caret. The
     *  nonce dedupes; null = nothing pending. */
    insertSnippet?: { content: string; nonce: number } | null;
    /** The parent's acknowledgement that the insert landed — consumed
     *  by the page's watchdog so an unconsumed signal can explain
     *  itself ("no editor open") instead of vanishing silently. */
    onSnippetConsumed?: () => void;
}

/** The imperative surface the page holds via the `ref` prop — mirrors
 *  the CodeViewerHandle session hooks (content null = clean buffer). */
export interface FileViewerHandle {
    /** The unsaved edit buffer (null when clean or in view mode) +
     *  caret + scroll — the capture snapshot the workspace session
     * persists. */
    getEditState: () => {content: string | null; caret: number; scrollTop: number};
    /** Feed a stored buffer back in (one shot per open) — enters edit
     *  mode with the content and re-places caret + scroll. */
    restoreEditState: (state: {content: string; caret?: number; scrollTop?: number}) => void;
    /** True while the viewer is in edit mode. */
    isEditMode: () => boolean;
}

/* ================================================================== */
/* spell-check helpers (module level) */

/* ================================================================== */

/** can this file be validated by the real parser
 *  route? yaml / toml kinds + .ini / .cfg / .conf text files. */
function canValidateKind(kind: FileKind, fileName: string): boolean {
    if (kind === "yaml" || kind === "toml") return true;
    if (kind === "text") return /\.(ini|cfg|conf)$/i.test(fileName);
    return false;
}

/* ──────────────────────────────────────────────────────────────────
 * AUTO-PAIR maps — the opener→closer pairs the edit
 * textarea's keydown inserts (caret placed between), plus the set of
 * closers that TYPE OVER an identical next char (typing ")" when the
 * char right after the caret is already ")" just advances the caret).
 * Plain module-level tables so the keydown handler stays a cheap
 * lookup. ` is included — the JSON/YAML/shell kinds all quote with it.
 * ────────────────────────────────────────────────────────────────── */
const AUTO_PAIR_OPENERS: Record<string, string> = {
    "(": ")",
    "[": "]",
    "{": "}",
    "\"": "\"",
    "'": "'",
    "`": "`",
};
const AUTO_PAIR_CLOSERS = new Set([")", "]", "}", "\"", "'", "`"]);


/* ──────────────────────────────────────────────────────────────────
 * CodeViewSurface moved to components/CodeViewSurface.tsx (the
 * mode-switch round — this file crossed the 500 KB Babel
 * deoptimization threshold, which deopts the React compiler and trips
 * the preserve-manual-memoization lint gate). The component, its
 * metrics measurement, and the ruler / spell-zigzag overlays are
 * UNCHANGED; import {CodeViewSurface} above.
 * ────────────────────────────────────────────────────────────────── */


/** JSX / TSX sources highlight with the DEDICATED jsx/tsx
 *  grammars (tags + expressions both colored), not the base js/ts
 *  one — `kind` maps .jsx→javascript / .tsx→typescript, so the
 *  extension decides here. */
function jsxLanguageFor(kind: FileKind, fileName: string): string | undefined {
    if (/\.jsx$/i.test(fileName)) return "jsx";
    if (/\.tsx$/i.test(fileName)) return "tsx";
    return prismLanguageFor(kind, fileName);
}

/* fence-language helpers + collectMarkdownText moved to
 * components/markdown-github.tsx (shared renderer). */

/* escapeRegExp + markSpellWords moved to
 * lib/spell-marks.ts — shared with the Markdown studio and the
 * textarea spell overlay (spell-text-overlay.tsx). */

interface SpellIssue {
    word: string;
    line: number;
    col: number
}


/* ------------------------------------------------------------------ */
/* YAML front-matter metadata card */

/* ------------------------------------------------------------------ */

/** Compact key/value card for the `---\ntitle: …\n---` block — the
 *  replacement for the raw `---` lines that used to render as
 *  thematic breaks / a setext H2 OVERLAPPING the body. `not-prose`
 *  keeps the typography plugin from re-styling it; values render in
 *  a mono chip (they're raw YAML scalars like `html_document`). */
function FrontMatterCard({
                             entries,
                             text,
                         }: {
    entries?: import("@/lib/frontmatter").FrontMatterEntry[] | null;
    text?: string;
}) {
    const list =
        entries !== undefined
            ? entries
            : text !== undefined
                ? splitFrontMatter(text).entries
                : null;
    if (!list || list.length === 0) return null;
    return (
        <div
            className="not-prose mb-5 rounded-lg border bg-muted/30 px-3 py-2 text-xs"
            aria-label="Front matter"
        >
            <div
                className="mb-1.5 flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-muted-foreground">
                <FileText className="size-3"/> Front matter
            </div>
            <dl className="grid gap-x-4 gap-y-1" style={{gridTemplateColumns: "max-content 1fr"}}>
                {list.map((e) => (
                    <React.Fragment key={`${e.key}-${e.value}`}>
                        <dt className="text-muted-foreground whitespace-nowrap after:content-[':']">{e.key}</dt>
                        <dd className="truncate font-mono" title={e.value}>
                            {e.value === "" ? <span className="italic text-muted-foreground">empty</span> : e.value}
                        </dd>
                    </React.Fragment>
                ))}
            </dl>
        </div>
    );
}

/* ------------------------------------------------------------------ */
/*  Kind-aware loading skeleton                                        */

/* ------------------------------------------------------------------ */

/** A single pulsing bar — plus the shimmer sweep: the
 * gradient travels left→right on top of the opacity pulse so the
 * loading state is visibly moving. */
function Skel({className, style}: { className?: string; style?: React.CSSProperties }) {
    return <div aria-hidden="true" className={cn("rounded bg-muted animate-pulse praxam-shimmer", className)}
                style={style}/>;
}

/** The archive-listing skeleton body — toolbar stubs, a header row
 *  and entry rows shaped like the ArchiveTools card that is about to
 *  fill it. Shared by FileSkeleton's archive branch, the
 *  ArchiveTools dynamic-import fallback and the archive reveal-stage
 *  overlay, so every archive loading surface has the SAME shape. */
function ArchiveListingSkeleton() {
    return (
        <div className="rounded-md border overflow-hidden w-full max-w-2xl">
            {/* toolbar stubs */}
            <div className="flex items-center gap-2 px-3 py-2 border-b bg-emerald-500/10">
                <Skel className="h-5 w-20 rounded-sm"/>
                <Skel className="h-5 w-24 rounded-sm" style={{animationDelay: "60ms"}}/>
                <Skel className="h-5 w-16 rounded-sm" style={{animationDelay: "120ms"}}/>
                <div className="flex-1"/>
                <Skel className="h-5 w-28 rounded-sm" style={{animationDelay: "180ms"}}/>
            </div>
            {/* header row */}
            <div className="flex gap-3 px-3 py-2 border-b text-[11px]">
                <Skel className="h-3 flex-[3]"/>
                <Skel className="h-3 flex-1" style={{animationDelay: "40ms"}}/>
                <Skel className="h-3 flex-1" style={{animationDelay: "80ms"}}/>
                <Skel className="h-3 w-10" style={{animationDelay: "120ms"}}/>
            </div>
            {/* entry rows */}
            {Array.from({length: 9}).map((_, r) => (
                <div key={r} className="flex gap-3 px-3 py-1.5 border-b last:border-b-0 items-center">
                    <Skel className="h-3.5 flex-[3] bg-muted/70" style={{animationDelay: `${r * 55}ms`}}/>
                    <Skel className="h-3 flex-1 bg-muted/70" style={{animationDelay: `${r * 55 + 30}ms`}}/>
                    <Skel className="h-3 flex-1 bg-muted/70" style={{animationDelay: `${r * 55 + 60}ms`}}/>
                    <Skel className="h-3 w-10 bg-muted/70" style={{animationDelay: `${r * 55 + 90}ms`}}/>
                </div>
            ))}
        </div>
    );
}

/** Kind-aware skeleton — mimics the SHAPE of the content that is
 * about to land (table / document / code / media / page), so the
 * layout doesn't jump when the real content replaces it.
 * `fileName` is optional (the dynamic-import fallbacks below pass only
 * a kind/shape); the caption then falls back to a kind word.
 * `shape` lets a caller request the ARCHIVE or HEX skeleton explicitly
 * (the archive branch otherwise keys off the file NAME — the fallbacks
 * don't know it).
 * Widths and delays are deterministic per index — no re-randomizing
 * flicker between renders.
 * SKELETON-ONLY: the
 * caption is a pulsing text line, NOT a spinner — every surface
 * below renders pure skeleton shapes. */
function FileSkeleton({fileKind, fileName, shape}: {
    fileKind: FileKind;
    fileName?: string;
    shape?: "archive" | "hex"
}) {
    const skeletonLabel = fileName || (shape === "archive" ? "archive" : shape === "hex" ? "binary file" : fileKind);
    const caption = (
        <div className="flex items-center gap-2 text-xs text-muted-foreground animate-pulse">
            <span>Loading {skeletonLabel}…</span>
            <span className="uppercase tracking-wider text-[10px]">{shape === "archive" ? "archive" : fileKind}</span>
        </div>
    );

    // ── Table-shaped kinds: CSV / TSV / spreadsheet ──────────────────
    if (fileKind === "csv" || fileKind === "spreadsheet") {
        return (
            <div className="p-4 space-y-2" aria-busy="true" aria-label={`Loading ${skeletonLabel}…`}>
                {caption}
                <div className="border rounded-md overflow-hidden">
                    <div className="flex gap-2 px-3 py-2 border-b bg-emerald-500/10">
                        {Array.from({length: 6}).map((_, c) => (
                            <Skel key={c} className="h-3 flex-1" style={{animationDelay: `${c * 70}ms`}}/>
                        ))}
                    </div>
                    {Array.from({length: 8}).map((_, r) => (
                        <div key={r} className="flex gap-2 px-3 py-2 border-b last:border-b-0">
                            {Array.from({length: 6}).map((_, c) => (
                                <Skel
                                    key={c}
                                    className="h-3 flex-1 bg-muted/70"
                                    style={{animationDelay: `${(r * 6 + c) * 60}ms`}}
                                />
                            ))}
                        </div>
                    ))}
                </div>
            </div>
        );
    }

    // ── Document-shaped kinds: markdown ───────────────────────────────
    if (fileKind === "markdown") {
        return (
            <div className="px-6 py-4 max-w-none space-y-4" aria-busy="true" aria-label={`Loading ${skeletonLabel}…`}>
                {caption}
                <Skel className="h-7 w-2/5"/> {/* title */}
                <Skel className="h-3 w-3/5"/> {/* subtitle */}
                <div className="space-y-2 pt-2">
                    {["w-full", "w-full", "w-11/12", "w-full", "w-4/5"].map((w, i) => (
                        <Skel key={i} className={cn("h-3", w)}/>
                    ))}
                </div>
                <Skel className="h-5 w-1/3"/> {/* section heading */}
                <div className="space-y-2">
                    {["w-full", "w-11/12", "w-full"].map((w, i) => (
                        <Skel key={i} className={cn("h-3", w)}/>
                    ))}
                </div>
                <Skel className="h-24 w-full rounded-md"/> {/* code/image block */}
            </div>
        );
    }

    // ── Code-shaped kinds — every code language gets the code-shaped
    // skeleton (header bar + indented line rows), .http included so the
    // API workbench paints over a request-list-shaped placeholder.
    if (["json", "yaml", "toml", "sql", "r", "shell", "html", "css", "log", "http", "python", "javascript", "typescript", "text",
        "matlab", "java", "c", "cpp", "ruby", "php", "go", "lua", "perl", "rust", "julia", "kotlin", "swift",
        "powershell", "batch", "zig", "dart", "groovy", "scala", "elixir", "haskell", "erlang", "clojure", "ocaml", "fsharp", "graphql"].includes(fileKind)) {
        return (
            <div className="p-4 space-y-2" aria-busy="true" aria-label={`Loading ${skeletonLabel}…`}>
                {caption}
                <div className="rounded-md border p-3 space-y-2">
                    {Array.from({length: 10}).map((_, i) => {
                        const indent = ((i * 13) % 4) * 14; // 0/14/28/42 px — stable
                        return (
                            <div key={i} style={{paddingLeft: `${indent}px`}}>
                                <Skel className="h-3"
                                      style={{width: `${38 + ((i * 37) % 50)}%`, animationDelay: `${i * 55}ms`}}/>
                            </div>
                        );
                    })}
                </div>
            </div>
        );
    }

    // ── Media kinds ───────────────────────────────────────────────────
    if (fileKind === "image") {
        return (
            <div className="p-4 space-y-2" aria-busy="true" aria-label={`Loading ${skeletonLabel}…`}>
                {caption}
                <Skel className="h-64 w-full max-w-lg mx-auto rounded-lg"/>
            </div>
        );
    }
    if (fileKind === "video") {
        return (
            <div className="p-4 space-y-2" aria-busy="true" aria-label={`Loading ${skeletonLabel}…`}>
                {caption}
                {/* Player-shaped skeleton — frame + a pulsing progress strip,
            no spinner: the bars carry the "loading" signal. */}
                <div className="relative h-56 w-full max-w-2xl mx-auto overflow-hidden rounded-lg bg-muted">
                    <Skel className="absolute inset-0"/>
                    <div className="absolute inset-x-3 bottom-3 space-y-1.5">
                        <Skel className="h-1.5 w-full rounded-full"/>
                        <div className="flex items-center gap-2">
                            <Skel className="size-2.5 rounded-full"/>
                            <Skel className="h-2 w-16"/>
                            <Skel className="ml-auto h-2 w-10"/>
                        </div>
                    </div>
                </div>
            </div>
        );
    }
    if (fileKind === "audio") {
        return (
            <div className="p-4 space-y-2" aria-busy="true" aria-label={`Loading ${skeletonLabel}…`}>
                {caption}
                <div className="flex items-end gap-1 h-16 max-w-md mx-auto py-4">
                    {Array.from({length: 24}).map((_, i) => (
                        <Skel
                            key={i}
                            className="flex-1"
                            style={{height: `${20 + ((i * 29) % 60)}%`, animationDelay: `${i * 45}ms`}}
                        />
                    ))}
                </div>
            </div>
        );
    }
    if (fileKind === "pdf") {
        return (
            <div className="p-4 space-y-2" aria-busy="true" aria-label={`Loading ${skeletonLabel}…`}>
                {caption}
                <div className="max-w-2xl mx-auto rounded-md border bg-background p-6 space-y-2 shadow-sm">
                    <Skel className="h-5 w-1/2 mb-4"/>
                    {Array.from({length: 9}).map((_, i) => (
                        <Skel key={i} className="h-3"
                              style={{width: `${58 + ((i * 41) % 36)}%`, animationDelay: `${i * 55}ms`}}/>
                    ))}
                </div>
            </div>
        );
    }

    // ── Notebook-shaped: ipynb  ───────────────────────────
    if (fileKind === "ipynb") {
        return (
            <div className="p-4 space-y-3" aria-busy="true" aria-label={`Loading ${skeletonLabel}…`}>
                {caption}
                {/* Two cell cards — prompt band (In [n] + type chip) + source
            lines + a collapsed output strip, like the real notebook. */}
                {Array.from({length: 2}).map((_, c) => (
                    <div key={c} className="rounded-md border overflow-hidden">
                        <div className="flex items-center gap-2 px-2 py-1 border-b bg-muted/30">
                            <Skel className="h-2.5 w-8 rounded-sm bg-orange-500/20"/>
                            <Skel className="h-2.5 w-12 rounded-sm"/>
                            <Skel className="ml-auto size-2.5 rounded-sm"/>
                        </div>
                        <div className="p-3 space-y-2">
                            {Array.from({length: 3}).map((_, i) => (
                                <Skel key={i} className="h-3" style={{
                                    width: `${52 + ((i * 31 + c * 17) % 40)}%`,
                                    animationDelay: `${(c * 3 + i) * 65}ms`
                                }}/>
                            ))}
                        </div>
                        <div className="px-3 py-2 border-t bg-muted/20 flex items-center gap-2">
                            <Skel className="size-2.5 rounded-full bg-emerald-500/20"/>
                            <Skel className="h-2 w-14"/>
                            <Skel className="ml-auto h-2 w-10"/>
                        </div>
                    </div>
                ))}
            </div>
        );
    }

    // ── Database-shaped: sqlite  ─────────────────────────
    if (fileKind === "sqlite") {
        return (
            <div className="p-4 space-y-2" aria-busy="true" aria-label={`Loading ${skeletonLabel}…`}>
                {caption}
                <div className="grid md:grid-cols-[180px_1fr] gap-2">
                    {/* Schema rail: table nodes with column stubs */}
                    <div className="rounded-md border p-3 space-y-3">
                        {Array.from({length: 3}).map((_, t) => (
                            <div key={t} className="space-y-1.5">
                                <Skel className="h-4 w-24 rounded-sm" style={{animationDelay: `${t * 90}ms`}}/>
                                {Array.from({length: 4}).map((_, c) => (
                                    <Skel key={c} className="h-2.5"
                                          style={{width: `${70 + ((t * 5 + c * 23) % 28)}%`}}/>
                                ))}
                            </div>
                        ))}
                    </div>
                    {/* Rows card */}
                    <div className="rounded-md border overflow-hidden">
                        <div className="flex gap-2 px-3 py-2 border-b bg-emerald-500/10">
                            {Array.from({length: 4}).map((_, c) => (
                                <Skel key={c} className="h-3 flex-1" style={{animationDelay: `${c * 70}ms`}}/>
                            ))}
                        </div>
                        {Array.from({length: 7}).map((_, r) => (
                            <div key={r} className="flex gap-2 px-3 py-2 border-b last:border-b-0">
                                {Array.from({length: 4}).map((_, c) => (
                                    <Skel key={c} className="h-3 flex-1 bg-muted/70"
                                          style={{animationDelay: `${(r * 4 + c) * 55}ms`}}/>
                                ))}
                            </div>
                        ))}
                    </div>
                </div>
            </div>
        );
    }

    // ── Archive-shaped: zip / rar / 7z / tar / gz … ────────
    // A file-listing table (name / size / packed bars) with a toolbar
    // stub — the shape ArchiveTools is about to fill in. The kind-aware
    // skeleton for archives used to fall through to the generic text
    // bars, and the ungated loading state meant even those never
    // visibly painted. The body lives in ArchiveListingSkeleton so the
    // dynamic-import fallback and the reveal-stage overlay reuse the
    // exact same shape.
    if (shape === "archive" || isArchiveFileName(fileName || "")) {
        return (
            <div className="p-4 space-y-2 w-full" aria-busy="true" aria-label={`Loading ${skeletonLabel}…`}>
                {caption}
                <ArchiveListingSkeleton/>
            </div>
        );
    }

    // ── Hex-shaped: unknown binaries (.bin / .dat / .exe …) ──
    // offset column + byte cells + an ASCII strip — the shape the
    // HexEditor is about to fill in (every "other" kind lands there).
    if (shape === "hex" || fileKind === "other") {
        return (
            <div className="p-4 space-y-2" aria-busy="true" aria-label={`Loading ${skeletonLabel}…`}>
                {caption}
                <div className="rounded-md border p-3 space-y-1.5">
                    {Array.from({length: 10}).map((_, r) => (
                        <div key={r} className="flex gap-2 items-center overflow-hidden">
                            <Skel className="h-3 w-14 shrink-0" style={{animationDelay: `${r * 55}ms`}}/>
                            {Array.from({length: 8}).map((_, b) => (
                                <Skel key={b} className="h-3 w-8 shrink-0"
                                      style={{animationDelay: `${(r * 8 + b) * 30}ms`}}/>
                            ))}
                            <Skel className="h-3 flex-1 min-w-10" style={{animationDelay: `${r * 55 + 40}ms`}}/>
                        </div>
                    ))}
                </div>
            </div>
        );
    }

    // ── Default / other (unknown): text lines ──────────────────────────
    return (
        <div className="p-4 space-y-2" aria-busy="true" aria-label={`Loading ${skeletonLabel}…`}>
            {caption}
            {Array.from({length: 8}).map((_, i) => (
                <Skel key={i} className="h-3" style={{width: `${60 + ((i * 37) % 35)}%`}}/>
            ))}
        </div>
    );
}

/* ------------------------------------------------------------------ */
/*  Media / archive reveal stage                                       */

/* ------------------------------------------------------------------ */

/** Full-cover loading overlay + fade-in reveal for the media kinds
 *  (image / video / audio / pdf) AND the archive viewer. The overlay
 *  (a kind-shaped skeleton, centered on both axes on an opaque
 *  backdrop) stays until the tool CONFIRMS its first meaningful
 *  render — an <img> load/decode event, the <video>'s first frame,
 *  the archive listing array — so the skeleton only disappears when
 *  content is actually on screen.
 *
 *  ERROR GUARANTEE: a failed load shows an error card, never an
 *  eternal skeleton. Image/video report through their own onError
 *  props (their galleries contain OTHER <img>/<video> elements whose
 *  failure must not error the whole viewer); the <audio> player is
 *  covered by a CAPTURE-phase error listener here — media `error`
 *  events do not bubble, but they DO traverse ancestors in the
 *  capture phase. (The PDF iframe fires onLoad even for an error
 *  response, so its reveal is inherently safe.) */
function MediaStage({
                        kind,
                        fileName,
                        ready,
                        error,
                        onMediaError,
                        skeleton,
                        children,
                    }: {
    kind: "image" | "video" | "audio" | "pdf" | "archive";
    fileName: string;
    ready: boolean;
    error?: string | null;
    onMediaError?: (message: string) => void;
    skeleton: React.ReactNode;
    children: React.ReactNode;
}) {
    const hostRef = React.useRef<HTMLDivElement | null>(null);
    React.useEffect(() => {
        const host = hostRef.current;
        if (!host || !onMediaError) return;
        const onErr = (e: Event) => {
            const t = e.target as HTMLElement | null;
            if (!t || t.tagName !== "AUDIO") return;
            onMediaError(`Could not load ${fileName} — the browser reported a media error (missing file or unsupported format).`);
        };
        host.addEventListener("error", onErr, true);
        return () => host.removeEventListener("error", onErr, true);
    }, [onMediaError, fileName]);
    return (
        <div ref={hostRef} className="relative flex flex-col h-full" aria-busy={!ready && !error}>
            {!ready && !error && (
                /* the skeleton fully COVERS the viewer (both axes centered)
           on an opaque backdrop; the tool stays visually hidden until
           its content is confirmed on screen. */
                <div className="absolute inset-0 z-10 bg-background flex flex-col items-center justify-center gap-3">
                    {skeleton}
                    <div className="flex items-center gap-2 text-xs text-muted-foreground animate-pulse">
                        <span>Loading {fileName}…</span>
                        <span className="uppercase tracking-wider text-[10px]">{kind}</span>
                    </div>
                </div>
            )}
            {error ? (
                <div className="flex flex-1 items-center justify-center p-6">
                    <div
                        className="rounded-lg border border-destructive/40 bg-destructive/5 px-4 py-3 max-w-md space-y-1 text-xs text-destructive"
                        role="alert">
                        <p className="font-medium flex items-center gap-1.5"><FileWarning
                            className="size-3.5 shrink-0"/> {error}</p>
                        <p className="text-muted-foreground">Check that the file exists and its format is supported,
                            then reopen it from the explorer.</p>
                    </div>
                </div>
            ) : (
                <div
                    // Pre-reveal, this wrapper used to be merely aria-hidden:
                    // its dozens of toolbox buttons stayed TABBABLE while
                    // invisible (the WCAG "aria-hidden-focus" violation — Tab
                    // landed on unseen controls behind the skeleton). React 18
                    // has no `inert` prop, so the DOM attribute is toggled
                    // imperatively via a callback ref (re-applied on every
                    // mount/re-render, including the error-card → retry
                    // remount path): inert makes the whole pre-reveal subtree
                    // non-focusable and non-interactive. The media itself keeps
                    // loading — load / loadeddata / canplay events still fire on
                    // inert subtrees (verified in Chromium) — so the reveal
                    // still triggers normally.
                    ref={(el) => {
                        if (el) el.toggleAttribute("inert", !ready);
                    }}
                    className={cn(
                        "flex flex-col flex-1 min-h-0 transition-opacity duration-300",
                        ready ? "opacity-100" : "opacity-0"
                    )}
                    aria-hidden={!ready}
                >
                    {children}
                </div>
            )}
        </div>
    );
}

/* ------------------------------------------------------------------ */
/* the.sql graphical schema view */

/* ------------------------------------------------------------------ */

/** ER diagram for.sql DDL — reuses the SQLite workbench's
 * SchemaDiagram (zoom +.svg export) with the raw SQL one tab away.
 * CREATE TABLE / FOREIGN KEY statements are parsed client-side by
 * lib/sql-schema-parser (no server round-trip).
 * two new tabs — RELATIONS (the textual twin of the
 * diagram's connections) and ORM MODELS (generated SQLAlchemy 2.0
 * declarative classes with ForeignKey columns + relationship
 * pairs — the ORM design view). */
function SqlSchemaView({
                           schema,
                           rawView,
                           fileName,
                           fontScale = 1,
                       }: {
    schema: ReturnType<typeof parseSqlSchema>;
    rawView: React.ReactNode;
    fileName: string;
    /** The viewer toolbar's zoom multiplier — scales the diagram /
     *  relations / ORM surfaces the same way the SQL Source tab scales
     *  its code (13 × zoom px), so every tab reads at one size. */
    fontScale?: number;
}) {
    const [tab, setTab] = React.useState<"diagram" | "relations" | "orm" | "keys" | "source">("diagram");
    const [focused, setFocused] = React.useState<string | null>(null);
    // the ORM tab grew a
    // FLAVOR selector — SQLAlchemy 2.0 (as before), Django models,
    // Prisma, Eloquent (Laravel), TypeORM and GORM, all generated from
    // the same parsed DDL.
    const [ormFlavor, setOrmFlavor] = React.useState<OrmFlavor>("sqlalchemy");
    const {toast} = useToast();
    const tables = schema.tables as TableInfo[];
    const relations = tables.reduce((n, t) => n + (t.fks?.length ?? 0), 0);
    const ormCode = React.useMemo(
        () => generateOrmModels(ormFlavor, schema.tables),
        [schema, ormFlavor]
    );
    const relationsText = React.useMemo(() => relationsReportFromSchema(schema.tables), [schema]);
    return (
        <div className="flex h-full min-h-0 flex-col">
            <div className="flex flex-wrap items-center gap-2 border-b bg-muted/30 px-3 py-2">
                <div className="flex overflow-hidden rounded-md border text-xs" role="tablist"
                     aria-label="SQL view mode">
                    {(["diagram", "relations", "orm", "keys", "source"] as const).map((t) => (
                        <button
                            key={t}
                            type="button"
                            role="tab"
                            aria-selected={tab === t}
                            onClick={() => setTab(t)}
                            className={cn(
                                "px-3 py-1.5 transition-colors",
                                tab === t ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-medium" : "text-muted-foreground hover:bg-muted/60"
                            )}
                        >
                            {t === "diagram"
                                ? "Schema Diagram"
                                : t === "relations"
                                    ? "Relations"
                                    : t === "orm"
                                        ? "ORM Models"
                                        : t === "keys"
                                            ? "Keys & Columns"
                                            : "SQL Source"}
                        </button>
                    ))}
                </div>
                {/* copy the generated ORM models / relations report.
 the ORM tab also carries the FLAVOR selector
            (SQLAlchemy / Django / Prisma) — each generates from the same
            parsed DDL. */}
                {(tab === "orm" || tab === "relations") && (
                    <>
                        {tab === "orm" && (
                            <div className="flex flex-wrap items-center gap-0.5 rounded-md border bg-background p-0.5"
                                 role="group" aria-label="ORM flavor">
                                {ORM_FLAVORS.map((f) => (
                                    <button
                                        key={f}
                                        type="button"
                                        onClick={() => setOrmFlavor(f)}
                                        aria-pressed={ormFlavor === f}
                                        title={ORM_FLAVOR_TITLES[f]}
                                        className={cn(
                                            "h-6 rounded px-2 text-[11px] font-medium transition-colors",
                                            ormFlavor === f
                                                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                                                : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
                                        )}
                                    >
                                        {ORM_FLAVOR_LABELS[f]}
                                    </button>
                                ))}
                            </div>
                        )}
                        <Button
                            variant="ghost"
                            size="sm"
                            className="h-7 gap-1 text-xs"
                            onClick={() => {
                                void navigator.clipboard?.writeText(tab === "orm" ? ormCode : relationsText).then(() =>
                                    toast({
                                        title: tab === "orm" ? "ORM models copied" : "Relations copied",
                                        variant: "success"
                                    })
                                ).catch(() => toast({title: "Copy failed", variant: "destructive"}));
                            }}
                            title={tab === "orm" ? `Copy the generated ${ORM_FLAVOR_LABELS[ormFlavor]} output` : "Copy the relations report"}
                        >
                            <Copy className="size-3"/> Copy
                        </Button>
                    </>
                )}
                <span className="text-[11px] text-muted-foreground" title={fileName}>
          {tables.length} table{tables.length === 1 ? "" : "s"} · {relations} relation{relations === 1 ? "" : "s"}
                    {schema.skipped.length > 0 && ` · ${schema.skipped.length} non-table statement${schema.skipped.length === 1 ? "" : "s"} not shown`}
        </span>
                {focused && (
                    <span
                        className="rounded-full border bg-background px-2 py-0.5 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
            {focused}
          </span>
                )}
            </div>
            {tab === "source" ? (
                <div className="min-h-0 flex-1 overflow-auto">{rawView}</div>
            ) : (
                <div
                    className="min-h-0 flex-1 overflow-auto"
                    style={{zoom: fontScale === 1 ? undefined : fontScale}}
                >
                    {tab === "diagram" ? (
                        <SchemaDiagram tables={tables} onPickTable={setFocused}/>
                    ) : tab === "relations" ? (
                        <pre className="p-4 font-mono text-xs whitespace-pre-wrap" aria-label="Foreign key relations">
            {relationsText}
          </pre>
                    ) : tab === "orm" ? (
                        <div className="space-y-2 p-3">
                            <p className="text-[11px] text-muted-foreground">
                                {ORM_FLAVOR_DESCRIPTIONS[ormFlavor]}
                            </p>
                            <pre className="rounded-md border bg-muted/20 p-3 font-mono text-xs whitespace-pre-wrap"
                                 aria-label={`Generated ${ormFlavor} output`}>
              {ormCode}
            </pre>
                        </div>
                    ) : tab === "keys" ? (
                        /* Keys & columns — the per-table inventory the
             diagram renders graphically, as scannable cards. */
                        <div className="space-y-3 p-3">
                            {tables.map((t) => {
                                const fks = t.fks ?? [];
                                return (
                                    <div key={t.name} className="rounded-md border overflow-hidden">
                                        <div className="flex items-center gap-2 border-b bg-muted/40 px-3 py-1.5">
                                            <span className="font-mono text-[13px] font-semibold">{t.name}</span>
                                            <span className="text-[10px] text-muted-foreground">
                      {t.columns.length} column{t.columns.length === 1 ? "" : "s"}
                                                {fks.length > 0 ? ` · ${fks.length} FK${fks.length === 1 ? "" : "s"}` : ""}
                    </span>
                                            <span className="ml-auto text-[10px] text-muted-foreground">
                      PK: {t.columns.filter((c) => c.pk).map((c) => c.name).join(", ") || "—"}
                    </span>
                                        </div>
                                        <table className="w-full text-left text-[13px]">
                                            <tbody>
                                            {t.columns.map((c) => {
                                                const fk = fks.find((f) => f.from === c.name);
                                                return (
                                                    <tr key={c.name}
                                                        className="border-b last:border-b-0 hover:bg-muted/30">
                                                        <td className="px-3 py-1 font-mono">
                                                            {c.name}
                                                            {c.pk && <span
                                                              className="ml-1.5 rounded bg-amber-500/15 px-1 text-[9px] text-amber-600 dark:text-amber-400">PK</span>}
                                                            {fk && <span
                                                              className="ml-1.5 rounded bg-icon-info/15 px-1 text-[9px] text-icon-info dark:text-icon-info">FK</span>}
                                                        </td>
                                                        <td className="px-3 py-1 font-mono text-muted-foreground">{c.type}</td>
                                                        <td className="px-3 py-1 text-muted-foreground">
                                                            {fk ? `→ ${fk.table}.${fk.to}` : ""}
                                                        </td>
                                                    </tr>
                                                );
                                            })}
                                            </tbody>
                                        </table>
                                    </div>
                                );
                            })}
                        </div>
                    ) : null}
                </div>
            )}
        </div>
    );
}

/* PERF: React.memo — the parent page re-renders on every app-level
 * state change; keep the viewer out of unrelated re-renders. All props
 * are stable on the page side (useCallback / state values). */

/** The "Analyze log" context-menu item for .log/.txt files — the same
 *  registration slot every other menu action here uses (a
 *  ContextMenuItem after the header, gated per file). Dispatches the
 *  window event the page-mounted LogAnalyzerDialog listens for. */
function AnalyzeLogMenuItem({fileName, content}: {fileName: string; content: string}) {
    if (!/\.(log|txt)$/i.test(fileName)) return null;
    const detail: AnalyzeLogEventDetail = {
        fileName,
        ...(content ? {content} : {}),
    };
    return (
        <ContextMenuItem
            onClick={() =>
                window.dispatchEvent(new CustomEvent<AnalyzeLogEventDetail>(ANALYZE_LOG_EVENT, {detail}))
            }
            className="gap-2 cursor-pointer"
            title="Open the Log Analyzer — pure heuristics (level counts, top error signatures, format + time span); the AI explanation is optional"
        >
            <ScrollText className="size-3.5 text-icon-info shrink-0"/>
            <span className="flex-1">Analyze log…</span>
        </ContextMenuItem>
    );
}

const FileViewerInner = (
    {
        fileName,
        fileKind,
        folderSlug,
        fileSlug,
        initialContent = "",
        onSaveEdit,
        autoSaveDelayMs = 0,
        formatSwitchDelayMs = 10,
        loading = false,
        lineHeight = 1.6,
        letterSpacing = 0,
        siblingImages,
        onOpenChart,
        onOpenTransform,
        onOpenWorkbench,
        onDirtyChange,
        onContentKnown,
        contentVersion = 0,
        onRun,
        onRunSelection,
        onAiPrompt,
        runStatus,
        codeSyntaxTheme,
        rulerColumn = 0,
        rulerLineWidth = 1,
        mdPreviewWidth = "medium",
        onOpenFolder,
        insertSnippet,
        onSnippetConsumed,
    }: FileViewerProps,
    // The session-restore handle — the SAME getEditState/restoreEditState
    // contract the Python CodeViewer exposes, threaded through an
    // EXPLICIT forwardRef (memo + ref-as-prop proved unreliable in the
    // e2e diagnostic: the ref never attached, so the page's dirty-buffer
    // capture silently saw null and unsaved non-Python edits were lost
    // on a hard close). forwardRef guarantees the wiring under both
    // React 18 and 19 semantics.
    ref: React.Ref<FileViewerHandle>
): React.ReactElement => {
    // KaTeX loads lazily after mount (own async chunk).
    const {resolvedTheme} = useTheme();
    const isDark = resolvedTheme === "dark";
    /* Shared code theme (lib/code-themes) — the SAME 24-theme registry
  * and the SAME praxam.code-theme key the Python editor's bar uses,
  * so a pick in either viewer restyles both (the unification
  * request). The settings-saved listener keeps it LIVE: python's
  * picker dispatches the event after saveCodeTheme — and so does
  * ours (symmetry). */
    const [srcThemeId, setSrcThemeId] = React.useState("follow");
    const [srcThemeMounted, setSrcThemeMounted] = React.useState(false);
    React.useEffect(() => {
        setSrcThemeId(loadCodeTheme());
        setSrcThemeMounted(true);
        const reread = () => setSrcThemeId(loadCodeTheme());
        window.addEventListener("praxam:settings-saved", reread);
        return () => window.removeEventListener("praxam:settings-saved", reread);
    }, []);
    const srcThemeEntry = resolveCodeThemeEntry({
        mounted: srcThemeMounted,
        localId: srcThemeId,
        settingsTheme: codeSyntaxTheme,
        isDark
    });
    // the paintable code background — the "follow" entry's bg is the
    // picker's grey PLACEHOLDER; follow resolves by family (One Dark /
    // One Light) through codeBgFor (same rule the Python editor uses).
    const srcCodeBg = codeBgFor(srcThemeEntry, isDark);
    const srcRsStyle = srcThemeEntry.rsStyle;
    // the read-mode context menu's "Copy all" confirmation.
    const {toast} = useToast();

    // Build the file URL once. The URL is stable per (folder, file) pair.
    // Built via the shared helper so it byte-matches the URL the click
    // handler's prefetch starts.
    const fileUrl = React.useMemo(() => {
        if (!folderSlug || !fileSlug) return "";
        return fileUrlFor(folderSlug, fileSlug);
    }, [folderSlug, fileSlug]);

    // For text-based kinds, fetch the content via the same /api/file
    // endpoint (which returns text/* with charset=utf-8).
    const [content, setContent] = React.useState(initialContent);
    /* the `content` state can be
   *  STALE for a frame or two after a file switch — the new fetch is
   *  still in flight while the OLD file's text sits in state. The
   *  Markdown-studio seed used to grab that stale text (a .sql file's
   *  content showed up inside the studio of the NEXT markdown file —
   *  the "overlapping / wrong content" reports). This ref records the
   *  fileUrl the CURRENT content belongs to; seeding only happens
   *  when they match. */
    const contentForUrlRef = React.useRef("");
    const [contentTruncated, setContentTruncated] = React.useState(false);
    const [editMode, setEditMode] = React.useState(false);
    /* SESSION-CAPTURE mirrors (render-time sync, the same pattern as
     * editContentRef below) — the imperative getEditState/restoreEditState
     * handle reads these so it never sees a stale commit. */
    const editModeRef = React.useRef(false);
    editModeRef.current = editMode;
    const viewContentRef = React.useRef(initialContent);
    viewContentRef.current = content;
    // ─── the view-mode-switch UNSAVED-CHANGES GUARD (
    // remaining-issues round) ───────────────────────────────
    // The Python editor has asked since the edit-guard round ("leaving
    // edit mode used to DISCARD unsaved edits with no warning"); the
    // FileViewer — every OTHER language (HTML, CSS, …) — still threw
    // the buffer away on View / Cancel / "Switch To View Mode" ("when
    // I edit in it and then go to the view, it does not prevent me
    // like what happens in Python"). Same IDE-styled AlertDialog, same
    // promise flow: cancelEdit asks first and only discards on
    // confirm. A save — auto or manual — refreshes `content`, so the
    // guard only prompts when there is really something to lose.
    const [editGuard, setEditGuard] = React.useState<{
        title: string;
        description: string;
        confirmLabel: string;
        resolve: (ok: boolean) => void;
    } | null>(null);
    const confirmEditGuard = React.useCallback(
        (opts: { fromFile: string; toWhat: string; action: string }) =>
            new Promise<boolean>((resolve) => {
                setEditGuard({
                    title: "Unsaved Changes",
                    description: `You have unsaved changes in "${opts.fromFile}". ${opts.action} will discard them. Continue?`,
                    confirmLabel: opts.toWhat === "view mode" ? "Switch to view mode" : `Open "${opts.toWhat}"`,
                    resolve
                });
            }),
        // React-Compiler alignment: the setter is referentially
        // stable (React guarantees it), so listing it changes nothing at
        // runtime — but the compiler's inferred dependency list includes
        // it, and the mismatch made the compiler SKIP the whole viewer
        // (preserve-manual-memoization), tripping the zero-warning lint
        // gate that was added for the persistent-colors fix.
        [setEditGuard]
    );
    /* the consolidated HTML toolbar — ONE place for
   * every HTML option instead of controls scattered around the view.
   * `htmlLayout` is the mode (Preview | Split | Source) used by BOTH
   * read and edit mode; `htmlWrap` toggles source wrapping; Format
   * runs lib/html-format.ts (beautify with verbatim raw regions).
   * The old footer "Show/Hide preview" button is gone. */
    const [htmlLayout, setHtmlLayout] = React.useState<"preview" | "split" | "source">(() => {
        // Plan 2b — the HTML layout + wrap now persist with the SAME key
        // pattern the other editor prefs use (`praxam.<pref>`, the
        // mdViewMode / mdSourceWrap family). Previously both reset on
        // every file switch / reload — flipping wrap on one HTML file
        // then opening another silently lost the choice.
        try {
            const saved = window.localStorage.getItem("praxam.htmlLayout");
            if (saved === "preview" || saved === "split" || saved === "source") return saved;
        } catch { /* ignore */
        }
        return "split";
    });
    React.useEffect(() => {
        try {
            window.localStorage.setItem("praxam.htmlLayout", htmlLayout);
        } catch { /* ignore */
        }
    }, [htmlLayout]);
    const [htmlWrap, setHtmlWrap] = React.useState(() => {
        try {
            return window.localStorage.getItem("praxam.htmlWrap") === "on";
        } catch {
            return false;
        }
    });
    React.useEffect(() => {
        try {
            window.localStorage.setItem("praxam.htmlWrap", htmlWrap ? "on" : "off");
        } catch { /* ignore */
        }
    }, [htmlWrap]);
    const [editContent, setEditContent] = React.useState("");
    /* ── EXTERNAL-CHANGE CONFLICT STATE (the code-viewer's twin) ─────
     * The disk copy of an open file changed while the buffer carries
     * unsaved local edits — raised by the contentVersion revalidation
     * pass in the content effect below; the banner offers [Load disk
     * version] (discard local edits) or [Keep mine] (dismiss — the next
     * save still wins, but the user CHOSE it; "no conflict detection
     * when an external tool rewrites a file that has unsaved in-app
     * edits" was the old silent last-write-wins). */
    const [externalConflict, setExternalConflict] = React.useState(false);
    const externalNewCodeRef = React.useRef<string | null>(null);
    /* The (fileUrl, contentVersion) pair the content effect last ran for —
     * distinguishes a FILE SWITCH (full load path) from a pure version
     * bump on the SAME file (silent background revalidation). */
    const lastFetchKeyRef = React.useRef<{url: string | null; version: number}>({url: null, version: 0});

    /* ── HTML preview documents ─────────────────────────────────────
     * The srcDoc iframes (read mode + edit-mode live preview) can't
     * resolve RELATIVE URLs, so a `<link href="styles.css"
     * rel="stylesheet">` loaded nothing. The hook fetches every linked
     * stylesheet from the file's own folder through /api/file, INLINES
     * it as a <style> block, and rewrites relative media URLs — the
     * preview shows the page as a browser serving the folder would. */
    const htmlPreviewDoc = useHtmlPreviewDoc(content, folderSlug, fileSlug, fileKind === "html");
    const htmlPreviewEditDoc = useHtmlPreviewDoc(editContent, folderSlug, fileSlug, fileKind === "html");

    // ─── EDIT-MODE SYNTAX COLORING for non-Python files ────
    // The Python editor always had a Prism backdrop behind its
    // transparent-text textarea; the FileViewer edit mode was a bare
    // textarea — “no coloring for non-py files in view AND edit modes”.
    // A Prism backdrop now renders behind the textarea for every kind
    // with a registered grammar.
    //
    // PERSISTENT-COLORS PASS (the "STILL some languages flicker
    // to black while editing" report): the typing hot-window — which
    // swapped the WHOLE backdrop to a plain <pre> on every keystroke
    // and only painted the colors back ~160 ms after the pause — is
    // REPLACED by the same keep-color EditHighlightBackdrop the Python
    // editor and the Markdown studio already use: unchanged lines keep
    // their colored spans on the keystroke frame, the edited region is
    // tokenized SYNCHRONOUSLY on the main thread, and the worker's
    // debounced refresh lands with identical tokens (no visible swap).
    // Only buffers past the 40 K ceiling stay permanently plain.
    const editPrismLanguage = jsxLanguageFor(fileKind, fileName);
    const editBackdropActive = editMode && editPrismLanguage !== undefined;
    const editBackdropPlain = editContent.length > 40_000;

    // AUTO-GROW the edit textarea so the BACKDROP (and the
    // spell overlay) extend to the full content height and the outer
    // scroll container scrolls — the textarea must never scroll
    // internally or the layers drift apart. `field-sizing: content`
    // handles it natively (Chrome/Edge 123+); older engines get the JS
    // fallback that fits the height to scrollHeight on every change.
    const fieldSizingSupported = React.useMemo(() => {
        if (typeof CSS === "undefined" || typeof CSS.supports !== "function") return false;
        try {
            return CSS.supports("field-sizing", "content");
        } catch {
            return false;
        }
    }, []);
    React.useEffect(() => {
        if (!editMode || fieldSizingSupported) return;
        const ta = editTextareaRef.current;
        if (!ta) return;
        const fit = () => {
            ta.style.height = "auto";
            ta.style.height = `${ta.scrollHeight}px`;
        };
        fit();
    }, [editMode, editContent, htmlWrap, fieldSizingSupported]);
    const [saving, setSaving] = React.useState(false);
    const [saveStatus, setSaveStatus] = React.useState<"idle" | "saving" | "saved">("idle");
    const [fetchError, setFetchError] = React.useState<string | null>(null);
    const [contentLoading, setContentLoading] = React.useState(true);
    // Media kinds keep their skeleton until the element fires onLoad /
    // onCanPlay / onLoadedData — the fetch effect clears contentLoading
    // immediately for them (nothing to fetch as text).
    const [mediaLoaded, setMediaLoaded] = React.useState(false);
    /** A confirmed media load FAILURE (missing file / unsupported
     *  format) — replaces the skeleton overlay with an error card so a
     *  broken media file never shows an eternal skeleton. Cleared on
     *  every file switch. */
    const [mediaError, setMediaError] = React.useState<string | null>(null);
    /** ARCHIVES: the reveal state for the zip/rar/7z/tar/gz branch —
     *  a SET of already-revealed file URLs, not a boolean. The reveal
     *  flag is DERIVED from it (archiveReady = set.has(fileUrl)), so a
     *  file switch can never WIPE a reveal that already committed.
     *
     *  WHY NOT A BOOLEAN: ArchiveTools fires onReady from a CHILD
     *  effect, and React runs child effects BEFORE the parent's
     *  file-switch reset effect. With a boolean, the reset
     *  (setArchiveReady(false)) ran AFTER the child's immediate reveal
     *  (setArchiveReady(true)) and wiped it — and since neither the
     *  singleStream flag nor the onReady identity changed again, no
     *  further reveal ever fired: the eternal "Loading Notes.md.xz…"
     *  overlay (any archive re-open, and any first open after another
     *  file had been open longer than the skeleton min-window — the
     *  stale-clock immediate-reveal path). A derived set needs no reset
     *  at all, which removes the race entirely. */
    const [archiveRevealedUrls, setArchiveRevealedUrls] = React.useState<Set<string>>(() => new Set());
    // The archive overlay is up until the CURRENT file's URL is in the revealed set.
    const archiveReady = archiveRevealedUrls.has(fileUrl);
    // the notebook view reports its own dirty
    // state upward (its per-cell edits never touched editContent, so
    // the tab/tree switch guard never fired for .ipynb).
    const [nbDirty, setNbDirty] = React.useState(false);
    // .env form-editor dirtiness (EnvEditor's onDirtyChange) — feeds
    // the dirty-report effect so the guard covers .env edits too.
    const [envDirty, setEnvDirty] = React.useState(false);
    // the .env form's ACTIVITY gate (single source for the dirty gate
    // + the save-request flush below). `locked` is declared later in the
    // component, so it is checked where the form renders; when the form
    // is gone the effect below resets the flag.
    const envFormActive =
        fileKind === "text" && fileName.toLowerCase().endsWith(".env") && !!onSaveEdit;
    const nbDirtyRef = React.useRef(false);
    React.useEffect(() => {
        nbDirtyRef.current = nbDirty;
    }, [nbDirty]);
    /* — MINIMUM SKELETON DISPLAY: the click-time prefetch
* (FILE-OPEN SPEED) usually resolves before the viewer even mounts,
* so the kind-aware skeleton flashed for a single frame and the
* user "never saw it" (their report). Every reveal — the text fetch
* completing, or the media element firing onLoad / onCanPlay /
* onLoadedData — is held for the remainder of SKELETON_MIN_MS, so
* the per-type skeleton (with the shimmer sweep) is always VISIBLE
* and MOVING for at least this long. 420ms: short enough to never
* feel slow, long enough to read the shape. */
    const SKELETON_MIN_MS = 420;
    const skeletonStartRef = React.useRef(0);
    /** The URL the skeleton clock was last stamped for. */
    const skeletonStampedUrlRef = React.useRef<string | null>(null);
    // STAMP THE CLOCK DURING RENDER on every file switch. Child effects
    // (ArchiveTools' onReady) run BEFORE the parent's effects, so an
    // effect-phase stamp was always too late for the first child
    // measurement: the clock still held the PREVIOUS file's stamp, the
    // elapsed time already exceeded SKELETON_MIN_MS, and the reveal
    // fired synchronously inside the child-effect phase — the exact
    // window the parent's reset then wiped (the archive stuck-loading
    // race). Stamping during render guarantees every child measures a
    // FRESH clock, so the reveal always lands on the deferred timer,
    // safely after all effects of the commit.
    if (fileUrl !== skeletonStampedUrlRef.current) {
        skeletonStampedUrlRef.current = fileUrl;
        skeletonStartRef.current = Date.now();
    }
    /** Pending minimum-window reveal timers. A file switch must drop the
     *  PREVIOUS file's still-pending reveal — otherwise it fires into the
     *  new file's load and drops that skeleton (and its gate) early, while
     *  the new fetch is still in flight. Several surfaces can hold a
     *  timer at once (text + media), so a SET of handles is kept. */
    const pendingRevealTimersRef = React.useRef<Set<number>>(new Set());
    /** The URL the pending-reveal set was last drained for — makes the
     *  drain a once-per-file operation (a same-file version bump keeps its
     *  own pending reveal alive). */
    const lastRevealDrainUrlRef = React.useRef<string | null>(null);
    const revealWhenReady = React.useCallback((reveal: () => void) => {
        // Measure the elapsed skeleton time against the stamped clock.
        const elapsed = Date.now() - (skeletonStartRef.current || Date.now());
        // Hold the skeleton for the remainder of the minimum window.
        const wait = SKELETON_MIN_MS - elapsed;
        // Reveal immediately when the window has already elapsed.
        if (wait <= 0) {
            reveal();
            return;
        }
        // Otherwise defer the reveal to the end of the window.
        const handle = window.setTimeout(() => {
            pendingRevealTimersRef.current.delete(handle);
            reveal();
        }, wait);
        pendingRevealTimersRef.current.add(handle);
    }, []);
    /** Reveal a media/archive surface. The FIRST load of a given URL
     *  holds its kind-aware skeleton for the SKELETON_MIN_MS window;
     *  a RE-open of an already-revealed URL reveals the instant its
     *  content confirms — no min-window re-play, so switching tabs
     *  back into a loaded file never flickers a skeleton at the user
     *  (the media bytes come from the browser HTTP cache; the archive
     *  listing re-reads but paints the moment it lands). */
    const revealedUrlsRef = React.useRef<Set<string>>(new Set());
    const revealSurface = React.useCallback(
        (reveal: () => void) => {
            if (revealedUrlsRef.current.has(fileUrl)) {
                reveal();
                return;
            }
            revealedUrlsRef.current.add(fileUrl);
            revealWhenReady(reveal);
        },
        [fileUrl, revealWhenReady]
    );
    /** Stable archive reveal — ArchiveTools' onReady effects key on this
     *  identity, so it must not churn on every render. Adds the CURRENT
     *  file's URL to the revealed set (a no-op when already revealed). */
    const revealArchive = React.useCallback(() => {
        revealSurface(() => {
            setArchiveRevealedUrls((prev) => {
                // Keep the previous Set object when the URL is already revealed.
                if (prev.has(fileUrl)) {
                    return prev;
                }
                // Copy the set and add the current URL otherwise.
                const next = new Set(prev);
                next.add(fileUrl);
                return next;
            });
        });
    }, [revealSurface, fileUrl]);
    /** ARCHIVE SAFETY REVEAL: if the reveal has not landed within 10 s
     *  (a hung lazy chunk, a dead fetch, a swallowed exception in
     *  ArchiveTools), reveal anyway — an eternal skeleton is never an
     *  acceptable surface, and whatever rendered underneath (an error
     *  boundary card, a partial listing) is strictly more useful than a
     *  motionless "Loading…" overlay. The timer re-arms per file and
     *  cancels the moment the real reveal commits. */
    React.useEffect(() => {
        // Skip entirely once the current archive is already revealed.
        if (archiveReady) {
            return;
        }
        // Arm the 10 s fallback reveal for this file.
        const safetyTimer = window.setTimeout(() => {
            // Mark the URL revealed regardless of what ArchiveTools reported.
            setArchiveRevealedUrls((prev) => {
                // Keep the set object when the URL is already present.
                if (prev.has(fileUrl)) {
                    return prev;
                }
                // Copy the set and add the current URL otherwise.
                const next = new Set(prev);
                next.add(fileUrl);
                return next;
            });
        }, 10_000);
        // Cancel the fallback when the real reveal lands or the file switches.
        return () => {
            window.clearTimeout(safetyTimer);
        };
    }, [archiveReady, fileUrl]);
    /** MEDIA SAFETY REVEAL — the same net for the media kinds (image /
     *  video / audio / pdf): their reveal rides on browser media events
     *  (onLoad / onCanPlay / iframe onLoad). A race between a cached
     *  fast-firing event and the file-switch state reset (observed once
     *  with a small cached .wav during a mid-navigation reload) could
     *  leave mediaLoaded false with no further event ever coming — an
     *  eternal "Loading…" bar. After 10 s the overlay drops whatever
     *  happened; the element underneath is loaded media or its own
     *  error state by then. Errors (mediaError) cancel the net — the
     *  error card replaces the overlay through its own path. */
    const mediaKindsForSafety =
        fileKind === "image" || fileKind === "video" || fileKind === "audio" || fileKind === "pdf";
    React.useEffect(() => {
        // Only the media kinds need the net.
        if (!mediaKindsForSafety) {
            return;
        }
        // Nothing to do once the media is revealed.
        if (mediaLoaded) {
            return;
        }
        // Nothing to do when the error card already owns the surface.
        if (mediaError) {
            return;
        }
        // Arm the 10 s fallback reveal.
        const mediaSafetyTimer = window.setTimeout(() => {
            // Drop the overlay unconditionally.
            setMediaLoaded(true);
        }, 10_000);
        // Cancel the fallback when the real reveal, an error, or a file switch lands.
        return () => {
            window.clearTimeout(mediaSafetyTimer);
        };
    }, [mediaKindsForSafety, mediaLoaded, mediaError, fileUrl]);
    const autoSaveTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    /** Pending view-mode format/indent apply — the switch-then-apply
     *  pause (Settings → Formatting, default 10 ms). Cleared on file
     *  switch + unmount so a slow configured delay can never land the
     *  formatted text in the WRONG file. */
    const pendingFormatTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const editTextareaRef = React.useRef<HTMLTextAreaElement | null>(null);

    // ─── in-file Find & Replace bar (Navigate > Find... / Ctrl+F) ──
    //    The non-Python twin of the Python editor's find bar: matches
    //    over the EDIT buffer when editing, over the rendered view via
    // the browser's find when reading. Plan 3b upgrades it to the
    //    full Find & Replace: case-sensitive (Aa), whole-word (|w|),
    //    regex (.*), replace-next, replace-ALL with a confirm-count
    //    step — the Python editor's bar keeps its own twin.
    const [findOpen, setFindOpen] = React.useState(false);
    /* ── DATABASE VIEWER HEADER META — the .db card reports its schema
     * summary up here so the ONE shared header row can carry the
     * Database icon, the file name and the "SQLite database — N tables,
     * M views, K relations, ~R rows" subtitle (the old SECOND
     * name/subtitle band inside the card is gone — one header, no
     * duplication). dbRefreshNonce is the header's "Refresh schema"
     * button: bumping it makes the card re-read the schema. */
    const [dbMeta, setDbMeta] = React.useState<{
        tableCount: number;
        viewCount: number;
        fkCount: number;
        totalRows: number;
        ready: boolean;
    } | null>(null);
    const [dbRefreshNonce, setDbRefreshNonce] = React.useState(0);
    const [findQuery, setFindQuery] = React.useState("");
    const [findIndex, setFindIndex] = React.useState(0);
    // Whether an Enter ever LANDED on a match for the current query —
    // the first Enter selects match #0 instead of skipping to #1 (the
    // off-by-one: nothing highlighted match 0 while typing, so the first
    // Enter's findIndex+1 jumped to the SECOND occurrence).
    const findTouchedRef = React.useRef(false);
    const findInputRef = React.useRef<HTMLInputElement | null>(null);
    // The modifier toggles. Defaults keep the ORIGINAL
    // behavior: case-insensitive, substring, literal.
    const [findCaseSensitive, setFindCaseSensitive] = React.useState(false);
    const [findWholeWord, setFindWholeWord] = React.useState(false);
    const [findRegex, setFindRegex] = React.useState(false);
    const [replaceOpen, setReplaceOpen] = React.useState(false);
    const [replaceQuery, setReplaceQuery] = React.useState("");
    /** Pending replace-ALL confirmation — the count to confirm
     *  destructive bulk edits ask first). Null = no dialog. */
    const [confirmReplaceAllCount, setConfirmReplaceAllCount] = React.useState<number | null>(null);
    const replaceInputRef = React.useRef<HTMLInputElement | null>(null);

    const openFindBar = React.useCallback(() => {
        setFindOpen(true);
        // prefill from the live selection (the Python editor does the same)
        const sel = editMode ? null : window.getSelection();
        const ta = editTextareaRef.current;
        let prefill = "";
        if (editMode && ta && ta.selectionStart !== ta.selectionEnd) {
            prefill = editContent.slice(ta.selectionStart, ta.selectionEnd);
        } else if (sel && sel.toString().trim()) {
            prefill = sel.toString();
        }
        if (prefill.trim()) setFindQuery(prefill.slice(0, 120));
        requestAnimationFrame(() => findInputRef.current?.focus());
    }, [editMode, editContent]);

    const findMatchesRef = React.useRef<number[]>([]);
    /** The compiled matcher — literal / case / whole-word / regex aware.
     *  Returns the match OFFSETS against the active text (edit buffer
     *  while editing, disk text otherwise; the replace actions only
     *  operate in edit mode like the Python editor's). */
    const computeFindMatches = React.useCallback((): number[] => {
        const q = findQuery;
        if (!q) return [];
        // Read the LIVE edit buffer (the mirror ref), not the render-time
        // state: the replace actions rewrite the buffer and re-match in the
        // SAME tick, before the next render commits — a state read there
        // matched the PRE-replace text and the follow-up selection drifted
        // by the replacement's length delta.
        const hay = editMode ? editContentRef.current : content;
        if (typeof hay !== "string") return [];
        const out: number[] = [];
        if (findRegex) {
            // Regex mode: the pattern must compile; a broken one yields no
            // matches (the bar shows 0 — no throw mid-typing).
            try {
                const flags = findCaseSensitive ? "g" : "gi";
                const re = new RegExp(q, flags);
                let m: RegExpExecArray | null;
                while ((m = re.exec(hay)) !== null && out.length < 9999) {
                    out.push(m.index);
                    if (m[0].length === 0) re.lastIndex++; // zero-width — advance
                }
            } catch {
                return [];
            }
            return out;
        }
        const wordish = /^[A-Za-z0-9_]+$/.test(q);
        const needle = findCaseSensitive ? q : q.toLowerCase();
        const lower = findCaseSensitive ? hay : hay.toLowerCase();
        let i = lower.indexOf(needle);
        while (i !== -1 && out.length < 9999) {
            if (findWholeWord && wordish) {
                const beforeOk = i === 0 || !/[A-Za-z0-9_]/.test(hay[i - 1]);
                const afterOk = i + needle.length >= hay.length || !/[A-Za-z0-9_]/.test(hay[i + needle.length]);
                if (beforeOk && afterOk) out.push(i);
            } else {
                out.push(i);
            }
            i = lower.indexOf(needle, i + Math.max(1, needle.length));
        }
        return out;
    }, [editMode, content, findQuery, findCaseSensitive, findWholeWord, findRegex]);

    /** PERF NIT: the bar used to call computeFindMatches()
     *  TWICE per render — once for the "N matches" count and once per
     *  disabled check — a full buffer scan duplicated on every keystroke
     *  while the bar was open. The list is now memoized ONCE (keyed on
     *  exactly the matcher's own inputs: the active buffer, the query
     *  and the three modifiers) and reused for the count label, the
     *  Replace buttons' enablement and the navigation clicks. */
    const findMatchList = React.useMemo(() => computeFindMatches(), [computeFindMatches]);

    /** The length of the match at `start` — regex matches vary, the
     *  literal modes all use the query length. */
    const matchLengthAt = React.useCallback(
        (start: number): number => {
            if (!findRegex) return findQuery.length;
            try {
                const m = new RegExp(findQuery, findCaseSensitive ? "" : "i").exec(
                    // Live mirror ref — same-tick callers (replace-next) must
                    // measure the POST-replace buffer, not the pre-render state.
                    (editMode ? editContentRef.current : content).slice(start)
                );
                return m ? m[0].length : findQuery.length;
            } catch {
                return findQuery.length;
            }
        },
        [findRegex, findQuery, findCaseSensitive, editMode, content]
    );

    const gotoFindMatch = React.useCallback((idx: number) => {
        const matches = findMatchesRef.current;
        if (matches.length === 0) return;
        const wrapped = ((idx % matches.length) + matches.length) % matches.length;
        setFindIndex(wrapped);
        const start = matches[wrapped];
        const end = start + matchLengthAt(start);
        if (editMode) {
            const ta = editTextareaRef.current;
            if (ta) {
                ta.focus();
                ta.setSelectionRange(start, end);
                // scroll the match into view: approximate by scrolling the
                // container to the match's line.
                const line = (editContent.slice(0, start).match(/\n/g) ?? []).length;
                ta.scrollTop = Math.max(0, line * 21 - 80);
            }
        } else {
            // view mode — let the browser find + highlight it
            const w = window as unknown as { find?: (q: string) => boolean };
            if (typeof w.find === "function") w.find(findQuery);
        }
    }, [editMode, editContent, findQuery, matchLengthAt]);

    const onFindKeyDown = React.useCallback((e: React.KeyboardEvent<HTMLInputElement>) => {
        if (e.key === "Escape") {
            e.preventDefault();
            setFindOpen(false);
        } else if (e.key === "Enter") {
            e.preventDefault();
            findMatchesRef.current = computeFindMatches();
            if (findMatchesRef.current.length === 0) return;
            // FIRST Enter on a fresh query lands on match #0 — every
            // desktop editor's behavior; the old +1 skipped the first
            // occurrence entirely (reachable again only by wrap-around).
            if (!findTouchedRef.current) {
                findTouchedRef.current = true;
                gotoFindMatch(findIndex);
            } else {
                gotoFindMatch(e.shiftKey ? findIndex - 1 : findIndex + 1);
            }
        }
    }, [computeFindMatches, gotoFindMatch, findIndex]);

    // ─── Replace actions, edit mode only — view mode keeps
    // Mirror layers over the edit textarea: the Prism/plain backdrop and
    // the spell overlay. Both are absolute inset-0 with overflow-hidden —
    // they must follow the textarea's scrollTop/scrollLeft or the colors
    // AND the wavy underlines drift to the wrong lines (edit / format /
    // indent passes move the scroll position without a user scroll).
    const editBackdropRef = React.useRef<HTMLDivElement | null>(null);
    const editSpellOverlayRef = React.useRef<HTMLDivElement | null>(null);
    /** the passive highlight layer (selection occurrences + bracket
     *  pair + extra carets) — same positioning pattern as the spell
     *  overlay, scroll-synced with the other mirrors below. */
    const editOccLayerRef = React.useRef<HTMLDivElement | null>(null);
    /** the column-ruler layer — the Python editor's guide, drawn over
     *  the edit textarea's Prism backdrop and scroll-synced with it. */
    const editRulerLayerRef = React.useRef<HTMLDivElement | null>(null);
    /** measured per-glyph advance of the edit textarea's fixed 13px
     * mono font — the ruler's left offset derives from it. */
    const editProbeRef = React.useRef<HTMLSpanElement | null>(null);
    const [editCharWidth, setEditCharWidth] = React.useState(7.8);
    React.useLayoutEffect(() => {
        if (!editMode) return;
        if (editProbeRef.current) {
            const w = editProbeRef.current.getBoundingClientRect().width;
            if (w > 0) setEditCharWidth(w / 100);
        }
    }, [editMode, fileKind]);
    const syncEditMirrorScroll = React.useCallback(() => {
        const ta = editTextareaRef.current;
        if (!ta) return;
        // The ruler layer joins the mirrors — a horizontally scrolled
        // buffer must drag the column guide left with the text, or the
        // ruler points at the wrong column. (The occurrence/bracket/
        // multi-caret layer joins for the same reason.)
        for (const layer of [editBackdropRef.current, editSpellOverlayRef.current, editRulerLayerRef.current, editOccLayerRef.current]) {
            if (layer) {
                layer.scrollTop = ta.scrollTop;
                layer.scrollLeft = ta.scrollLeft;
            }
        }
    }, []);
    // Re-align the mirror layers right after every buffer rewrite —
    // typing, Auto-format, Auto-indent, undo/redo and the view-mode
    // switch-then-apply flow can all move the caret / scroll position
    // without firing a user scroll event first.
    React.useEffect(() => {
        const raf = requestAnimationFrame(() => syncEditMirrorScroll());
        return () => cancelAnimationFrame(raf);
    }, [editContent, editMode, syncEditMirrorScroll]);
    // seeds the Markdown studio buffer per file —
    // the studio textarea is driven by editContent, so it must be
    // populated from disk the first time studio opens.
    const studioSeedRef = React.useRef<string | null>(null);
    // ─── undo/redo snapshot stacks (the editing upgrade) ─────────
    // The viewer's editor is a plain CONTROLLED textarea — every
    // structured edit (Enter auto-indent, comment continuation, Tab,
    // auto-pair, replace, Auto-format, paste-via-menu, spell replace…)
    // rewrites textarea.value programmatically, and a programmatic
    // value write CLEARS the browser's native undo queue.
    // "multiple CTRL+Z hallucinates" round: the hand-rolled fmt-undo
    // arrays moved into the SHARED EditorUndoHistory engine
    // (lib/editor-undo.ts) used by BOTH editors — one unit-tested,
    // provably SEQUENCED policy (numbered entries, burst coalescing,
    // structural boundaries, redo-timeline invalidation; see the
    // module header for the holes this closed). The caret placement is
    // STALE-GUARDED (see restoreEditCaret), and the whole history
    // resets on file switch — it belongs to exactly ONE buffer.
    const undoHistoryRef = React.useRef<EditorUndoHistory>(new EditorUndoHistory());
    /** Suppresses engine recording while an undo/redo itself rewrites
     *  the buffer (otherwise undoing would record the undone state). */
    const fmtUndoSuspendRef = React.useRef(false);
    /** UNDO-HISTORY MODE (Edit ▸ "Praxam-Managed Undo History"):
     *  true (default) = the engine owns Ctrl+Z; false = the user asked
     *  for the browser's default undo — the keydown interception and
     *  the beforeinput seal stand down entirely. */
    const undoManagedRef = React.useRef(true);
    /** mode-switch fix: mirrors Settings → Editor → "Web worker
     *  highlighting" for the WORKER-BACKED source view (the same gate the
     *  Python editor's view uses; off = the main-thread
     *  SyntaxHighlighter fallback renders exactly as before). State (not
     *  a ref) so a settings save re-renders the viewer and the toggle
     *  lands immediately. */
    const [viewWorker, setViewWorker] = React.useState(true);
    React.useEffect(() => {
        const readUndoMode = () => {
            try {
                undoManagedRef.current = (loadSettings().editorUndoHistory ?? "managed") === "managed";
                setViewWorker(loadSettings().webWorkerHighlighting !== false);
            } catch {
                undoManagedRef.current = true;
                setViewWorker(true);
            }
        };
        readUndoMode();
        window.addEventListener("praxam:settings-saved", readUndoMode);
        return () => window.removeEventListener("praxam:settings-saved", readUndoMode);
    }, []);
    /* undo CONFIGURATION (Settings → History → Undo): the engine's
     * GROUPING TIMEOUT (how long consecutive keystrokes merge into one
     * Ctrl+Z group) and its MAX HISTORY SIZE are user-configurable and
     * apply LIVE — praxam:settings-saved re-reads both, a shrinking stack
     * limit evicts the oldest groups on the spot. Mirrors the Python
     * editor's own configure effect. */
    React.useEffect(() => {
        const applyUndoConfig = () => {
            try {
                const undoConfig = loadSettings();
                undoHistoryRef.current.configure({
                    maxDepth: undoConfig.undoHistoryMax,
                    coalesceMs: undoConfig.undoGroupingMs,
                });
            } catch {
                /* unreadable settings — the engine defaults stay active. */
            }
        };
        applyUndoConfig();
        window.addEventListener("praxam:settings-saved", applyUndoConfig);
        return () => window.removeEventListener("praxam:settings-saved", applyUndoConfig);
    }, []);
    /** The selection as it was BEFORE the pending input landed —
     *  captured on the textarea's beforeinput (fires while the value
     *  is still the OLD one). Undo snapshots use THIS, so Ctrl+Z puts
     *  the caret back exactly where the undone edit group STARTED
     *  (recording the post-edit position left it one keystroke ahead
     *  for every burst, which read as "undo jumps my caret around"). */
    const fmtPreEditSelRef = React.useRef<{ start: number; end: number } | null>(null);
    /** Ref-stash for the plan-1d immediate spell re-check — handleSave
     * (declared above the spell block) calls it without a forward
     * reference; the spell section assigns the live callback below. */
    const spellRecheckRef = React.useRef<(text: string) => void>(() => {
    });
    /** Mirror of editContent (the ref survives into callbacks without
     *  re-creating them — the pop helpers below run long after render).
     *  handleEditChange keeps it in sync SYNCHRONOUSLY: the render-time
     *  assignment alone lagged a commit behind fast typing, and every
     *  programmatic edit path reads this ref — a stale value here is
     *  how "press Enter and part of the text lands in the wrong place"
     *  happened (the same lesson the Python editor learned). */
    const editContentRef = React.useRef("");
    editContentRef.current = editContent;
    /** caret-race fix (mirrors the Python editor's
     *  restoreCaretAfterEdit): programmatic edits compute a caret offset
     *  and apply it on the NEXT frame (React must commit the new value
     *  first). If the user types BEFORE that frame lands, the scheduled
     *  offset is one keystroke STALE and yanked the caret BACKWARD —
     *  every following character then inserted BEFORE the previous one
     *  (letters "hidden" / scrambled, "Enter hallucinates"). The guard:
     *  only apply the placement while the buffer is STILL the exact
     *  content it was computed for; the user's own caret is
     *  authoritative once they typed. */
    const restoreEditCaret = React.useCallback((pos: number, forContent: string) => {
        requestAnimationFrame(() => {
            const t = editTextareaRef.current;
            if (!t || editContentRef.current !== forContent) return;
            const clamped = Math.min(Math.max(0, pos), t.value.length);
            t.focus();
            t.setSelectionRange(clamped, clamped);
        });
    }, []);
    /** View-preserving whole-buffer rewrite — the file-viewer twin of the
     *  Python editor's preserveViewAfterRewrite. handleEditChange seals the
     *  textarea's DOM value directly (a programmatic value write parks the
     *  caret at the END and scrolls it into view — the "auto indent/format
     *  goes to the last line, why!" report), so after a format/indent we
     *  re-pin the caret's LINE (recomputed in the NEW buffer, clamped) and
     *  the textarea's own scrollTop. Stale-content guarded like every other
     *  placement here. */
    const preserveViewAfterEdit = React.useCallback((prevLine: number, prevScrollTop: number, forContent: string) => {
        requestAnimationFrame(() => {
            const t = editTextareaRef.current;
            if (!t || editContentRef.current !== forContent) return;
            const lineCount = forContent.split("\n").length;
            const line = Math.max(1, Math.min(prevLine, lineCount));
            // Re-locate the line's start offset in the NEW buffer.
            let pos = 0;
            let scanned = 1;
            while (scanned < line && pos < forContent.length) {
                const nl = forContent.indexOf("\n", pos);
                if (nl < 0) {
                    pos = forContent.length;
                    break;
                }
                pos = nl + 1;
                scanned++;
            }
            const clamped = Math.min(pos, t.value.length);
            t.focus();
            t.setSelectionRange(clamped, clamped);
            t.scrollTop = prevScrollTop;
        });
    }, []);
    /** Same stale guard for a SELECTION range restore (auto-pair wrap,
     *  replace-next keep a range selected, not a bare caret). */
    const restoreEditSelection = React.useCallback((start: number, end: number, forContent: string) => {
        requestAnimationFrame(() => {
            const t = editTextareaRef.current;
            if (!t || editContentRef.current !== forContent) return;
            t.focus();
            t.setSelectionRange(
                Math.min(Math.max(0, start), t.value.length),
                Math.min(Math.max(0, end), t.value.length)
            );
        });
    }, []);

    // ─── State: studio / grid / zoom / lock / validation ────
    /** MARKDOWN REDESIGN — a coherent two-level mode model:
     *    ▸ the FILE-level View | Edit control drives everything (like
     *      every other kind): View = the rendered Preview (or the
     *      read-only Source toggle), Edit = the Markdown STUDIO (the
     *      split editor + live preview + outline).
     *  mdViewMode is the VIEW-side sub-mode — "preview" (rendered
     *  prose) or "source" (highlighted raw markdown, read-only). A
     *  legacy stored "studio" value maps to "preview" (that surface
     *  is now the Edit side). Sticks across files in localStorage
     *  ("praxam.mdViewMode") like the HTML layout modes. */
    const [mdViewMode, setMdViewMode] = React.useState<"preview" | "source">(() => {
        try {
            const saved = window.localStorage.getItem("praxam.mdViewMode");
            if (saved === "preview" || saved === "source") return saved;
        } catch { /* ignore */
        }
        return "preview";
    });
    React.useEffect(() => {
        try {
            window.localStorage.setItem("praxam.mdViewMode", mdViewMode);
        } catch { /* ignore */
        }
    }, [mdViewMode]);
    /** The SOURCE mode's OWN word-wrap toggle (persisted like the mode
     *  itself). It used to borrow the HTML layout's `htmlWrap` state —
     *  toggling wrap on an HTML file silently flipped the Markdown
     *  source view too; the two kinds have nothing to do with each
     *  other, so the mode gets an independent, remembered choice. */
    const [mdSourceWrap, setMdSourceWrap] = React.useState(() => {
        try {
            return window.localStorage.getItem("praxam.mdSourceWrap") === "on";
        } catch {
            return false;
        }
    });
    React.useEffect(() => {
        try {
            window.localStorage.setItem("praxam.mdSourceWrap", mdSourceWrap ? "on" : "off");
        } catch { /* ignore */
        }
    }, [mdSourceWrap]);
    /** The STUDIO mode flag — for Markdown the EDIT mode IS the studio
     *  (the split editor + live preview). Every legacy guard (dirty
     *  checks, spell buffer, studio seeding) keeps reading it. */
    const mdStudio = fileKind === "markdown" && editMode;
    /** Editable grid mode for CSV / TSV / xlsx / parquet / feather. */
    const [gridEdit, setGridEdit] = React.useState(false);
    /** the classic PREVIEW outline rail —
     *  the scroll container ref + the active-heading tracker (hoisted
     *  here because hooks may not live inside the render branches). */
    const mdPreviewScrollRef = React.useRef<HTMLDivElement | null>(null);
    const [mdActiveHeading, setMdActiveHeading] = React.useState(-1);
    /* PERF: cached heading offsetTops for the preview's outline
   * scroll-spy — measured once per content/layout change (the effect
   * near the spell-recheck hook), so scrolling NEVER re-queries the
   * DOM per heading (a huge markdown document janked for hundreds of
   * ms per scroll frame doing exactly that). */
    const mdHeadingTopsRef = React.useRef<number[]>([]);
    const mdScrollRafRef = React.useRef<number | null>(null);
    /** Sheet data for the grid when the file is a binary spreadsheet
     *  (lazily fetched from /api/data-sheet on first grid toggle). */
    const [sheetForGrid, setSheetForGrid] = React.useState<{
        columns: string[];
        rows: unknown[][];
        totalRows?: number;
        totalCols?: number;
        sheets?: string[];
        sheet?: string;
    } | null>(null);
    const [sheetForGridError, setSheetForGridError] = React.useState<string | null>(null);
    // the missing reader package behind sheetForGridError (pandas /
    // openpyxl / pyarrow) — drives the card's Install-and-retry button.
    const [sheetMissingPkg, setSheetMissingPkg] = React.useState<string | null>(null);
    /** Per-kind zoom (persisted per FileKind in localStorage). */
    const [zoom, setZoom] = React.useState(1);
    /** Read-only lock (folder-tree "Lock read-only" per file). */
    const [locked, setLocked] = React.useState(false);
    /** Config validation results (yaml / toml / ini). */
    const [validation, setValidation] = React.useState<
        | { busy: boolean; issues: Array<{ message: string; line: number | null }> | null }
        | null
    >(null);

    // Fetch text content when the file changes.
    React.useEffect(() => {
        if (!fileUrl) return;
        // STAMP THE SKELETON CLOCK HERE — at the moment this file's
        // loading state begins. The old stamp lived only in the
        // reset-edit-state effect BELOW (which runs AFTER this one on a
        // file switch), so revealWhenReady measured against the PREVIOUS
        // file's stamp: elapsed was already past SKELETON_MIN_MS and the
        // reveal fired instantly — the kind-aware skeleton never painted
        // on any switch after the first (the "sometimes the skeleton is
        // not loading" report; archives compressed files were the most
        // visible because their listing is prefetched and instant).
        skeletonStartRef.current = Date.now();
        // Drop the PREVIOUS file's still-pending minimum-window reveals —
        // one firing into THIS file's load would drop the new skeleton (and
        // its gate) while the new fetch is still in flight. Keyed on the
        // URL so a same-file version bump keeps its own pending reveal.
        if (lastRevealDrainUrlRef.current !== fileUrl) {
            lastRevealDrainUrlRef.current = fileUrl;
            for (const handle of pendingRevealTimersRef.current) clearTimeout(handle);
            pendingRevealTimersRef.current.clear();
        }
        // Only fetch for text-renderable kinds (kept in sync with the
        // render-path and Edit-button lists below).
        const textKinds: FileKind[] = ["markdown", "text", "json", "yaml", "toml", "sql", "r", "shell", "html", "css", "csv", "ipynb", "log", "http",
            "javascript", "typescript", "matlab", "java", "c", "cpp",
            "ruby", "php", "go",
            "lua", "perl", "rust", "julia", "kotlin", "swift",
            "powershell", "batch",
            "zig", "dart", "groovy", "scala", "elixir",
            "haskell", "erlang", "clojure", "ocaml", "fsharp", "graphql"];
        // EXTERNAL-CHANGE REVALIDATION ("only the tree is watched: external
        // edits to an open file's content don't refresh the buffer") — the
        // page bumps contentVersion on every folders refresh (watcher
        // events included). A bump with the SAME file means: no skeleton,
        // no state reset — one silent background no-store re-fetch. A
        // changed disk copy either adopts silently (clean buffer) or
        // raises the conflict banner (dirty buffer — no silent
        // last-write-wins). The captured content/editContent/editMode
        // values are read at effect-run time (after the version-triggered
        // render), so they are fresh WITHOUT being effect deps.
        const sameFile = lastFetchKeyRef.current.url === fileUrl;
        const versionOnly = sameFile && (contentVersion ?? 0) !== lastFetchKeyRef.current.version;
        lastFetchKeyRef.current = {url: fileUrl, version: contentVersion ?? 0};
        if (versionOnly) {
            // Non-text kinds have no text buffer to revalidate here
            // (their surfaces reload through their own paths).
            if (!textKinds.includes(fileKind)) return;
            let vCancelled = false;
            (async () => {
                try {
                    const res = await fetch(fileUrl, {cache: "no-store"});
                    if (!res.ok || vCancelled) return;
                    const text = await res.text();
                    if (vCancelled || text === content) return;
                    const dirtyBuffer =
                        editContent !== "" &&
                        editContent !== content &&
                        (editMode || (fileKind === "markdown" && mdStudio));
                    if (dirtyBuffer) {
                        // The disk moved under a DIRTY buffer — surface the
                        // conflict instead of clobbering or ignoring it.
                        externalNewCodeRef.current = text;
                        setExternalConflict(true);
                        return;
                    }
                    if (text.length > 1_000_000) {
                        setContent(text.slice(0, 1_000_000) + "\n…(truncated)");
                        setContentTruncated(true);
                    } else {
                        setContent(text);
                        setContentTruncated(false);
                    }
                    contentForUrlRef.current = fileUrl;
                } catch {
                    /* offline / fetch failure — the current paint stands */
                }
            })();
            return () => {
                vCancelled = true;
            };
        }
        if (!textKinds.includes(fileKind)) {
            // Non-text kinds (images / audio / video / PDF / ARCHIVES /
            // sqlite / spreadsheets / binaries…) used to clear the skeleton
            // state synchronously for everything except archives, so those
            // kinds never showed the kind-aware FileSkeleton. Media kinds
            // hold their own skeleton until their <img>/<video>/<pdf> onLoad
            // fires; ARCHIVES hold it while the ArchiveTools listing spins
            // up. SPREADSHEETS, SQLITE databases and unknown binary files
            // now hold it for the same minimum window too, and their child
            // components continue with their own loading state (the sheet's
            // table-shaped skeleton / the database schema skeleton) — every
            // file kind paints a skeleton, and it is only removed once the
            // content is actually loaded.
            const isMedia =
                fileKind === "image" || fileKind === "video" || fileKind === "audio" || fileKind === "pdf";
            const holdsOwnSkeleton =
                isArchiveFileName(fileName || "") || isMedia;
            if (holdsOwnSkeleton) {
                setContentLoading(true);
                revealWhenReady(() => setContentLoading(false));
            } else if (fileKind === "spreadsheet" || fileKind === "sqlite" || fileKind === "other") {
                // Sheets / databases / unknown binaries: hold the kind-aware
                // skeleton for the minimum window, then hand over to the
                // component's own loading state (which clears only on a
                // successful read — or its error card).
                setContentLoading(true);
                revealWhenReady(() => setContentLoading(false));
            } else {
                setContentLoading(false);
            }
            return;
        }
        let cancelled = false;
        setContentLoading(true);
        setFetchError(null);
        setContentTruncated(false);
        // invalidate the content→file mapping while the new
        // text is in flight (see contentForUrlRef above).
        contentForUrlRef.current = "";
        (async () => {
            // CACHE HIT (stale-while-revalidate): a file this viewer
            // already loaded this session paints INSTANTLY — no skeleton,
            // no min-window hold (that gate exists so the FIRST load's
            // skeleton is readable, not to re-play it on every tab switch
            // back — the reported "skeleton flicker on already-loaded
            // files"). A background no-store re-fetch follows; if the disk
            // copy changed (external edit, notebook save…), the fresh text
            // replaces the cached paint in place.
            const cached = fileContentCache.get(fileUrl);
            if (cached) {
                setContent(cached.content);
                setContentTruncated(cached.truncated);
                contentForUrlRef.current = fileUrl;
                setContentLoading(false);
                try {
                    const res = await (takePrefetched(fileUrl) ?? fetch(fileUrl, {cache: "no-store"}));
                    if (!res.ok || cancelled) return;
                    const text = await res.text();
                    if (cancelled || text === cached.content) return;
                    if (text.length > 1_000_000) {
                        setContent(text.slice(0, 1_000_000) + "\n…(truncated)");
                        setContentTruncated(true);
                    } else {
                        setContent(text);
                        setContentTruncated(false);
                    }
                    contentForUrlRef.current = fileUrl;
                } catch {
                    /* offline / fetch failure — the cached paint stands */
                }
                return;
            }
            try {
                // FILE-OPEN SPEED: if the click handler prefetched this URL,
                // await that in-flight promise — no duplicate request. The
                // fallback passes cache:"no-store" so the browser HTTP cache
                // can never hand back a PRE-SAVE copy of an edited text file
                // (the server also sends no-store for text kinds now — this
                // is the belt to that braces).
                const res = await (takePrefetched(fileUrl) ?? fetch(fileUrl, {cache: "no-store"}));
                if (!res.ok) throw new Error(`HTTP ${res.status}`);
                const text = await res.text();
                if (cancelled) return;
                // Cap at 1 MB to avoid blowing up the DOM.
                if (text.length > 1_000_000) {
                    setContent(text.slice(0, 1_000_000) + "\n…(truncated)");
                    setContentTruncated(true);
                } else {
                    setContent(text);
                }
                contentForUrlRef.current = fileUrl;
                // hold the skeleton for its minimum display window
                // (the prefetch makes the fetch resolve almost instantly —
                // without this gate the user never sees the skeleton).
                revealWhenReady(() => setContentLoading(false));
            } catch (err) {
                if (!cancelled) {
                    setFetchError((err as Error).message);
                    revealWhenReady(() => setContentLoading(false));
                }
            }
        })();
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- content/editContent/editMode/mdStudio are read at run time on purpose (see the versionOnly pass above); listing them would re-run the loader on every keystroke.
    }, [fileUrl, fileKind, revealWhenReady, fileName, contentVersion]);
    // CACHE COHERENCE MIRROR — every settled `content` that belongs to
    // the CURRENT file (the fetch above, a save, the CSV grid editor,
    // the .http serializer…) refreshes the session cache entry for this
    // URL, so the instant re-open path can never serve a pre-save copy.
    // The contentForUrlRef guard blocks the STALE frame during a file
    // switch (the old file's text while the new fetch is in flight).
    React.useEffect(() => {
        if (!fileUrl || !content) return;
        if (contentForUrlRef.current !== fileUrl) return;
        rememberFileContent(fileUrl, content, contentTruncated);
    }, [fileUrl, content, contentTruncated]);

    // report the loaded content up to the page — the Screenshot
    // Studio's Screenshot: code / Screenshot: selection render from it.
    // Only fires on settled loads (not on every keystroke — the edit-mode
    // buffer stays local until saved; a capture of an UNSAVED edit
    // falls back to the last saved content, which is what the disk
    // holds anyway). Keeps a stable identity: the page stores it in a
    // ref, so no re-render churn.
    React.useEffect(() => {
        // Ownership guard — during a file switch `content` still holds the
        // PREVIOUS file's text for a frame while the new fetch is in flight
        // (contentForUrlRef is invalidated on the switch). Emitting then
        // would hand the page the OLD text under the NEW file's name.
        if (contentForUrlRef.current !== fileUrl) return;
        if (!contentLoading && !fetchError && content) {
            onContentKnown?.({content, fileName});
        } else if (!contentLoading && !content) {
            onContentKnown?.({content: "", fileName});
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [content, fileName, contentLoading, fetchError, fileUrl]);

    // Reset edit state when the file changes.
    React.useEffect(() => {
        // stamp the skeleton clock — the minimum-display gate
        // below measures from THIS moment.
        skeletonStartRef.current = Date.now();
        // disarm any pending autosave timer before the
        // switch — the timer captured the previous file's buffer and
        // would write it into the newly selected file after it fired.
        if (autoSaveTimer.current) {
            clearTimeout(autoSaveTimer.current);
            autoSaveTimer.current = null;
        }
        // same disarm for the pending view-mode format apply —
        // the formatted text belongs to the file it was computed from.
        if (pendingFormatTimer.current) {
            clearTimeout(pendingFormatTimer.current);
            pendingFormatTimer.current = null;
        }
        // (the previous file's still-pending reveal timers are drained by
        // the content effect — it runs BEFORE this one on the switch, and a
        // drain HERE would also kill the reveals that effect just armed for
        // the incoming file.)
        setEditMode(false);
        editContentRef.current = "";
        setEditContent("");
        // An external-change conflict belongs to the PREVIOUS file's disk
        // copy — never leak the banner (or its pending disk text) across a
        // file switch.
        setExternalConflict(false);
        externalNewCodeRef.current = null;
        // The undo/redo history belongs to the PREVIOUS file's buffer —
        // reset it with the rest of the edit state (the engine's history
        // never leaks across files).
        undoHistoryRef.current.reset();
        fmtPreEditSelRef.current = null;
        // the studio buffer re-seeds for the next file.
        studioSeedRef.current = null;
        setSaveStatus("idle");
        setMediaLoaded(false);
        setMediaError(null);
        // NOTE: the archive reveal is NOT reset here — it is DERIVED from
        // archiveRevealedUrls (a per-URL set), so wiping it on file switch
        // is both unnecessary and racy (the old boolean reset ran AFTER
        // the child's onReady reveal and permanently re-hid the archive
        // viewer — the "Loading Notes.md.xz… forever" bug).
        // reset the new per-file modes + zoom (per KIND) + lock.
        setGridEdit(false);
        setSheetForGrid(null);
        setSheetForGridError(null);
        setValidation(null);
        // the database header meta belongs to the PREVIOUS .db's schema —
        // drop it with the rest of the per-file state so the next database
        // never renders the old one's "N tables · M rows" summary.
        setDbMeta(null);
        // the markdown view mode is a PERSISTED preference — no
        // per-file reset (the old effect forced studio on every markdown
        // open, discarding a saved Preview/Source choice).
        try {
            const raw = window.localStorage.getItem("praxam.zoomByKind");
            const map = raw ? (JSON.parse(raw) as Record<string, number>) : {};
            setZoom(typeof map[fileKind] === "number" ? map[fileKind] : 1);
        } catch {
            setZoom(1);
        }
        setLocked(isFileLocked(folderSlug, fileSlug));
    }, [fileSlug, fileName, fileKind, folderSlug]);

    // ── SESSION UNDO PERSISTENCE (the code-viewer's twin) ──────────────
    // "Undo history is in-memory only — a reload loses every undo stack"
    // held for the NON-Python editors too: the FileViewer's timeline is
    // serialized to sessionStorage (debounced 900 ms) keyed per file,
    // capped at 40 entries / 1.5 MB, and MIRRORED into IndexedDB
    // (lib/idb-kv — same payload, same key, fire-and-forget) so the history
    // survives beyond sessionStorage's per-tab ~5 MB scope; re-entering
    // edit mode after a reload re-hydrates it while the disk copy still
    // matches the stamp.
    React.useEffect(() => {
        if (!editMode) return;
        const t = window.setTimeout(() => {
            try {
                const undoKey = `praxam.undo-file.${folderSlug}.${fileSlug}`;
                const timeline = undoHistoryRef.current.serialize();
                if (timeline.undo.length === 0 && timeline.redo.length === 0) return;
                const bounded = {
                    undo: timeline.undo.slice(-40),
                    redo: timeline.redo.slice(-40),
                };
                // The mirror's 40-entry cap dropped the oldest entries
                // (they remain in memory only) — notice it.
                if (timeline.undo.length > 40 || timeline.redo.length > 40) {
                    NotifyUndoEvicted("persist-drop", 40);
                }
                // Stamp = the DISK copy (content) — a re-enter only restores
                // when the disk still matches what the history was built on.
                const payload = JSON.stringify({code: content, timeline: bounded});
                if (payload.length > 1_500_000) {
                    // Too big to be worth persisting — the whole payload
                    // drops; notice it instead of silently returning.
                    NotifyUndoEvicted("bytes", 1_500_000);
                    return;
                }
                window.sessionStorage.setItem(undoKey, payload);
                // DUAL-WRITE — the same payload mirrors into IndexedDB
                // (fire-and-forget): the store is total, so a blocked or
                // missing indexedDB is a silent no-op and the write above
                // already carries the same-tab fast path.
                void IdbSet(undoKey, payload).catch(() => {});
            } catch {
                /* quota exceeded — persistence is best-effort */
            }
        }, 900);
        return () => window.clearTimeout(t);
    }, [editMode, editContent, folderSlug, fileSlug, content]);
    // Leaving the file drops the persisted timeline with the buffer
    // (the history belongs to THIS file's buffer only) — from BOTH stores,
    // so a stale IndexedDB copy never resurrects it after a switch.
    React.useEffect(() => {
        return () => {
            const undoKey = `praxam.undo-file.${folderSlug}.${fileSlug}`;
            try {
                window.sessionStorage.removeItem(undoKey);
            } catch {
                /* nothing stored — fine */
            }
            // The IndexedDB mirror goes with it — a fire-and-forget no-op
            // when nothing was ever stored.
            void IdbDelete(undoKey).catch(() => {});
        };
    }, [folderSlug, fileSlug]);

    // seed the Markdown studio (edit-mode) buffer from disk
    // the first time the studio opens for this file — the studio textarea
    // is driven by editContent, so it must be populated from disk when
    // the Edit side opens (startEdit also seeds synchronously; this
    // effect is the backstop for programmatic entries such as
    // view-mode Auto-format).
    React.useEffect(() => {
        // only seed from content that BELONGS to this file —
        // during a file switch the state still holds the PREVIOUS file's
        // text for a moment (see contentForUrlRef). The editContent === ""
        // guard keeps the backstop from CLOBBERING a buffer that a
        // programmatic entry (view-mode Auto-format) already seeded.
        if (
            fileKind === "markdown" &&
            mdStudio &&
            studioSeedRef.current !== fileUrl &&
            contentForUrlRef.current === fileUrl &&
            content &&
            editContent === ""
        ) {
            studioSeedRef.current = fileUrl;
            // sync the ref so the studio's first edit snapshots the DISK
            // text (the render-time mirror alone can lag the commit).
            editContentRef.current = content;
            setEditContent(content);
        }
    }, [fileKind, mdStudio, fileUrl, content, editContent]);

    // report the unsaved-buffer state (edit mode
    // or the Markdown studio) upward — the page asks Save / Discard
    // before a tab or tree switch drops the buffer.
    // notebooks join the guard — their edits live
    // in the NotebookView's own state, reported through nbDirty.
    // REMOTE-APPLY GUARD (the python editor's CodeViewer twin): a peer
    // buffer applied to the edit buffer races the content prop's
    // re-render — the transient editContent≠content window must never
    // trip the dirty flag (it would block the NEXT peer buffer and
    // echo this window's buffer back — the apply feedback loop).
    const remoteBufferPendingRef = React.useRef<string | null>(null);
    /* The LOCAL-edit flag — TRUE only while the LOCAL user's edits
     * rule the buffer (handleEditChange sets it; a remote apply, a
     * save, a mode flip or a buffer entry clears it). The peer-buffer
     * listener gates on THIS instead of the editContent≠content
     * comparison, which only reads clean between frames mid-stream. */
    const localEditDirtyRef = React.useRef(false);
    React.useEffect(() => {
        if (!envFormActive) setEnvDirty(false);
        const pendingRemote = remoteBufferPendingRef.current;
        const remoteApplying =
            pendingRemote !== null && editContent === pendingRemote && editContent !== content;
        const dirty = remoteApplying
            ? false
            : ((editContent !== "" &&
                    editContent !== content &&
                    (editMode || (fileKind === "markdown" && mdStudio))) ||
                    (fileKind === "ipynb" && nbDirty) ||
                    // .env form edits (EnvEditor) — the pairs live in the editor's
                    // own state, invisible to the editContent comparison above; the
                    // user's "editing.env and going to another place … ignores the
                    // edits" report. envDirty mirrors EnvEditor's flag upward.
                    envFormActive &&
                    envDirty);
        if (pendingRemote !== null && content === pendingRemote) {
            remoteBufferPendingRef.current = null; // the prop caught up — normal rules resume
        }
        onDirtyChange?.(dirty);
    }, [editContent, content, editMode, fileKind, mdStudio, nbDirty, envFormActive, envDirty, onDirtyChange]);

    // Locks can change from the explorer while this file is open.
    React.useEffect(() => {
        const recheck = () => setLocked(isFileLocked(folderSlug, fileSlug));
        window.addEventListener("praxam:locked-files-changed", recheck);
        return () => window.removeEventListener("praxam:locked-files-changed", recheck);
    }, [folderSlug, fileSlug]);

    /** Persist the zoom multiplier for THIS file kind (per-kind zoom
     *  memory: CSV at 13px, markdown at 16px — remembered). */
    const applyZoom = React.useCallback(
        (next: number) => {
            setZoom(next);
            try {
                const raw = window.localStorage.getItem("praxam.zoomByKind");
                const map = raw ? (JSON.parse(raw) as Record<string, number>) : {};
                map[fileKind] = next;
                window.localStorage.setItem("praxam.zoomByKind", JSON.stringify(map));
            } catch {
                /* quota — ignore */
            }
        },
        [fileKind]
    );

    /** Config validation (yaml / toml / ini) — POST /api/validate-config
     *  and list the issues with jump-to-line (enters edit mode). */
    const runValidation = React.useCallback(async () => {
        const ext = fileName.split(".").pop()?.toLowerCase() ?? "";
        const format = ext === "yaml" || ext === "yml" ? "yaml" : ext === "toml" ? "toml" : "ini";
        const source = editMode ? editContent : content;
        setValidation({busy: true, issues: null});
        try {
            const res = await fetch("/api/validate-config", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({content: source, format}),
            });
            const json = await res.json() as {issues?: Array<{message: string; line: number | null}>; error?: string};
            // A non-OK body carries {error} (Python missing, >1 MB
            // content, validator crash) — NO `issues` field. Treating
            // it as `issues ?? []` rendered the emerald "Valid — no
            // issues found" banner for a FAILED validation; surface
            // the failure as its own issue row instead.
            if (!res.ok) {
                setValidation({
                    busy: false,
                    issues: [{message: json.error ?? `Validation failed (HTTP ${res.status}).`, line: null}],
                });
                return;
            }
            setValidation({busy: false, issues: json.issues ?? []});
        } catch (err) {
            setValidation({busy: false, issues: [{message: (err as Error).message, line: null}]});
        }
    }, [content, editContent, editMode, fileName]);

    // ─── the formatter CORE (pure, synchronous) ────────────
    // Extracted from runFormatter so THREE flows share one implementation:
    //   ▸ the right-click / menubar Auto-format + Auto-indent actions;
    //   ▸ the new AUTO-FORMAT-ON-SAVE pass for non-Python files (the
    //     python path black-formats in page.tsx; css/ts/js/md/… now get
    //     the same treatment here — Settings → Formatting → per-language
    //     "format on save");
    //   ▸ the notebook cells (same settings keys, separate light wiring).
    // Reads the live settings (formatLangIndent / formatIndentWidth /
    // per-kind toggles) exactly like the old inline version.
    const formatSource = React.useCallback(
        (mode: "format" | "indent", source: string): string => {
            // Gate on the shared FORMATTABLE_KINDS registry, then run the ONE
            // engine (lib/format-any) — the explorer's right-click Format ▸
            // and the viewer's edit + view + save paths all share it, so a
            // language formats identically everywhere.
            if (!formattableKindFor(fileKind)) return source;
            return formatAnySource(fileKind, mode, source, loadSettings());
        },
        [fileKind]
    );

    /** AUTO-FORMAT-ON-SAVE for non-Python files — the offline
     *  formatter + the save-time hygiene passes, applied to the buffer
     *  before it is written (Settings → Formatting: global switch +
     *  per-language overrides; trim-trailing / final-newline apply for
     *  every kind, mirroring the Python save path). Failures fall back to
     *  the raw buffer — a formatter bug must never eat an edit. */
    const autoFormatForSave = React.useCallback(
        (src: string): string => {
            const s = loadSettings();
            const langAuto = s.formatLangAutoSave?.[fileKind] === true || s.formatAutoSaveAll === true;
            let out = src;
            if (s.trimTrailingOnSave) {
                out = out.replace(/[ \t]+(?=\r?\n)/g, "").replace(/[ \t]+$/, "");
            }
            if (langAuto) {
                try {
                    const formatted = formatSource("format", out);
                    if (typeof formatted === "string" && formatted.length > 0) out = formatted;
                } catch {
                    /* keep the unformatted buffer */
                }
            }
            if (s.finalNewlineOnSave) {
                out = out.replace(/\s*$/, "\n");
            }
            return out;
        },
        [fileKind, formatSource]
    );

    // Auto-save debounce.
    const handleEditChange = React.useCallback((newContent: string) => {
        // ─── record the PREVIOUS buffer on the engine ──────
        // The EditorUndoHistory engine owns the whole policy: typing
        // bursts coalesce into one group, structural edits start AND
        // close a group, any fresh group clears the redo stack. The
        // beforeinput-captured PRE-edit selection is passed in so undo
        // restores the caret to where the group STARTED.
        if (!fmtUndoSuspendRef.current) {
            const prev = editContentRef.current;
            const ta = editTextareaRef.current;
            const pre = fmtPreEditSelRef.current;
            undoHistoryRef.current.noteChange(
                prev,
                newContent,
                pre ? pre.start : ta ? ta.selectionStart : 0,
                pre ? pre.end : ta ? ta.selectionEnd : 0
            );
            fmtPreEditSelRef.current = null; // consumed by this change
        }
        // Sync the buffer ref SYNCHRONOUSLY (the render-time mirror
        // lags a commit behind fast typing): every programmatic edit
        // path reads this ref — a stale value here is how letters went
        // missing around an Enter press.
        editContentRef.current = newContent;
        setEditContent(newContent);
        // The LOCAL user (or a local programmatic path) changed the
        // buffer — from here the local buffer WINS over programmatic
        // reloads (the stale-DOM seal below reads this flag).
        localEditDirtyRef.current = true;
        // remaining-issues round — the STALE-DOM SEAL (the same
        // fix the Python editor carries): a CONTROLLED textarea only
        // re-syncs its DOM value when React COMMITS, and this page's
        // commits are heavy; a keystroke that lands inside that window
        // inserts into the PRE-rewrite DOM text and the browser's own
        // onChange then reports the OLD buffer + the new character —
        // silently resurrecting programmatic rewrites (undo restores,
        // spell replaces, formats, replace-all, multi-caret batches)
        // the user just made or just reverted ("i added XXX, hit
        // Ctrl+Z, typed elsewhere, hit Ctrl+Z again — XXX was back").
        // Gluing the DOM value to the buffer IN THE SAME TASK closes
        // the window everywhere at once: onChange-driven calls are
        // already equal (a no-op), programmatic ones become visible
        // immediately, and React's later commit re-writes the same
        // value (no flicker).
        const sealTa = editTextareaRef.current;
        if (sealTa && sealTa.value !== newContent) {
            sealTa.value = newContent;
        }
        if (autoSaveDelayMs > 0 && onSaveEdit) {
            if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
            autoSaveTimer.current = setTimeout(() => {
                autoSaveTimer.current = null;
                if (newContent !== content) {
                    setSaving(true);
                    setSaveStatus("saving");
                    // pass the file identity captured at typing
                    // time so the parent can reject the write if the selection
                    // has already moved on. the write passes through the
                    // auto-format-on-save hook (per-language, Settings →
                    // Formatting) so autosaves land formatted too.
                    const toWrite = autoFormatForSave(newContent);
                    onSaveEdit(toWrite, {folderSlug, fileSlug}).then(() => {
                        setSaveStatus("saved");
                        // remaining-issues round: mirror the SAVED
                        // text into the view-mode buffer, exactly like the
                        // manual handleSave does. Until now the autosave
                        // left `content` at the PRE-edit text, so (a) the
                        // view after "autosave then switch to view" showed
                        // the pre-edit file and (b) every unsaved-changes
                        // guard (the tab switch — and the new view-mode
                        // switch guard) prompted about changes that were
                        // already on disk.
                        setContent(toWrite);
                        // Same mirror into the EDIT buffer: the format
                        // pass may have changed the text, so the buffer
                        // re-seeds with what's on disk (the user has been
                        // idle for the autosave delay — no mid-typing
                        // rewrite) and the dirty guard stays truthful.
                        if (editContentRef.current !== toWrite) {
                            editContentRef.current = toWrite;
                            setEditContent(toWrite);
                        }
                        setTimeout(() => setSaveStatus((s) => (s === "saved" ? "idle" : s)), 1500);
                    }).catch(() => {
                        // A failed autosave must be LOUD like the manual save —
                        // flipping the chip back to "Unsaved edits" alone told the
                        // user nothing while their text never reached the disk.
                        setSaveStatus("idle");
                        toast({
                            title: "Auto-save failed",
                            description: `“${fileName}” was NOT written — the buffer still holds your edits. Save manually or retry.`,
                            variant: "destructive",
                        });
                    }).finally(() => setSaving(false));
                }
            }, autoSaveDelayMs);
        }
    }, [autoSaveDelayMs, onSaveEdit, content, folderSlug, fileSlug, autoFormatForSave, fileName, toast]);
    /* Ref-stash so the imperative session handle (whose deps are [])
     * always calls the LATEST handleEditChange (its deps include
     * `content`, so a stale capture would write an old buffer). The
     * same pattern the Python editor uses for its handle. */
    const handleEditChangeRef = React.useRef(handleEditChange);
    handleEditChangeRef.current = handleEditChange;
    /* clipboard history: the ClipboardHistoryDialog pastes a past
     * entry through this event (detail.text) — the insert splices the text
     * at the caret through handleEditChange (recorded as ONE undo group,
     * like a normal paste) and restores the caret after it. Lives BELOW
     * handleEditChange's declaration so the dependency reads an initialized
     * binding. */
    React.useEffect(() => {
        const onClipboardInsert = (e: Event) => {
            const detail = (e as CustomEvent<{ text?: string }>).detail;
            const text = detail?.text;
            if (!text || !editMode) return;
            const ta = editTextareaRef.current;
            const start = ta ? ta.selectionStart : editContentRef.current.length;
            const end = ta ? ta.selectionEnd : start;
            const newContent = editContentRef.current.slice(0, start) + text + editContentRef.current.slice(end);
            handleEditChange(newContent);
            restoreEditCaret(start + text.length, newContent);
        };
        window.addEventListener("praxam:clipboard-insert", onClipboardInsert);
        return () => window.removeEventListener("praxam:clipboard-insert", onClipboardInsert);
    }, [editMode, handleEditChange, restoreEditCaret]);

    /* EMMET PALETTE EXPANSION — the command palette's "Emmet: Expand
     * Abbreviation" dispatches praxam:emmet-expand; the html/css
     * buffers (the ones routed HERE) run the same expansion path as
     * the Tab branch above: a bare caret expands the word before it, a
     * SELECTION that parses as an abbreviation is replaced by it. A
     * no-op for other kinds and non-abbreviations. */
    React.useEffect(() => {
        const onEmmetExpand = () => {
            if (!editMode) return;
            if (fileKind !== "html" && fileKind !== "css") return;
            if (!EmmetAppliesToKind(fileKind, fileName)) return;
            const ta = editTextareaRef.current;
            if (!ta) return;
            const src = editContentRef.current;
            const start = ta.selectionStart;
            const end = ta.selectionEnd;
            if (start !== end) {
                // A selection: replace it when it parses as one.
                const abbr = src.slice(start, end).trim();
                const expanded = TryExpandEmmet(abbr, {kind: fileKind, fileName});
                if (!expanded) return;
                const next = src.slice(0, start) + expanded + src.slice(end);
                handleEditChange(next);
                restoreEditCaret(start + expanded.length, next);
                return;
            }
            const expansion = ExpandEmmetAtCaret(src, start, {kind: fileKind, fileName});
            if (!expansion) return;
            const next = src.slice(0, expansion.start) + expansion.text + src.slice(expansion.end);
            handleEditChange(next);
            restoreEditCaret(expansion.start + expansion.text.length, next);
        };
        window.addEventListener("praxam:emmet-expand", onEmmetExpand);
        return () => window.removeEventListener("praxam:emmet-expand", onEmmetExpand);
    }, [editMode, fileKind, fileName, handleEditChange, restoreEditCaret]);

    /* UNDO-EVICTION NOTICE — the shared engine + the persistence
     * mirror above dispatch praxam:undo-evicted (throttled,
     * detail.reason) when undo states fall off a cap; surface it ONCE
     * per session per reason so the trim is never silent (the Undo
     * History modal — this viewer registers its undo API too — shows
     * what remains). */
    const undoEvictShownRef = React.useRef<Set<string>>(new Set());
    React.useEffect(() => {
        const onUndoEvicted = (e: Event) => {
            const detail = (e as CustomEvent<{reason?: string}>).detail;
            const reason = typeof detail?.reason === "string" ? detail.reason : "unknown";
            if (undoEvictShownRef.current.has(reason)) return;
            undoEvictShownRef.current.add(reason);
            toast({
                title: "Undo history trimmed",
                description: "Oldest undo states were evicted (history cap reached). Open Undo History to see what remains.",
            });
        };
        window.addEventListener("praxam:undo-evicted", onUndoEvicted);
        return () => window.removeEventListener("praxam:undo-evicted", onUndoEvicted);
    }, [toast]);

    // ── the undo/redo POPS (declared after handleEditChange —
    //    they rewrite the buffer through it and restore the selection).
    //     the read-only story; the Python editor gates the same way).
    //     Every replacement is a programmatic buffer rewrite, so each
    //     one snapshots the pre-edit buffer onto the fmt-undo stack
    //     (Ctrl+Z pops straight back).
    /** Replace the CURRENT match (the one the bar selected last). The
     *  rewrite flows through handleEditChange, which snapshots the
     *  pre-edit buffer onto the undo stack (a large delta — its own
     *  undo group) and re-arms autosave. */
    const handleReplaceNext = React.useCallback(() => {
        if (!editMode) return;
        const matches = findMatchesRef.current.length > 0 ? findMatchesRef.current : computeFindMatches();
        if (matches.length === 0) return;
        const wrapped = ((findIndex % matches.length) + matches.length) % matches.length;
        const start = matches[wrapped];
        const len = matchLengthAt(start);
        const next =
            editContent.slice(0, start) +
            replaceQuery +
            editContent.slice(start + len);
        // A replace is ALWAYS its own undo group, even a same-length
        // one-char swap that would otherwise coalesce into a typing burst.
        undoHistoryRef.current.breakCoalescing();
        handleEditChange(next);
        // Re-match against the NEW buffer and keep the caret on the
        // FOLLOWING occurrence (the desktop editor behavior).
        const ta = editTextareaRef.current;
        const seek = start + replaceQuery.length;
        findMatchesRef.current = computeFindMatches();
        const upcoming = findMatchesRef.current.filter((o) => o >= seek);
        const nextIdx = upcoming.length > 0 ? findMatchesRef.current.indexOf(upcoming[0]) : 0;
        setFindIndex(nextIdx);
        if (ta && findMatchesRef.current.length > 0) {
            const ns = findMatchesRef.current[nextIdx];
            const nel = ns + (findRegex ? matchLengthAt(ns) : findQuery.length);
            restoreEditSelection(ns, Math.min(nel, next.length), next);
        }
    }, [editMode, findIndex, computeFindMatches, matchLengthAt, replaceQuery, editContent, handleEditChange, findRegex, findQuery, restoreEditSelection]);

    /** Replace ALL — guarded by the confirm-count dialog (the plan's
     * "confirm count dialog"); the confirmed count is what runs. */
    const handleReplaceAll = React.useCallback(() => {
        if (!editMode || confirmReplaceAllCount == null) return;
        const matches = findMatchesRef.current.length > 0 ? findMatchesRef.current : computeFindMatches();
        if (matches.length === 0) {
            setConfirmReplaceAllCount(null);
            return;
        }
        // Descending order keeps every earlier offset valid. The
        // whole replace-all is ONE undo group (always fresh — the
        // window is zeroed so even a small multi-match replace never
        // merges into a typing burst).
        let next = editContent;
        for (let k = matches.length - 1; k >= 0; k--) {
            const start = matches[k];
            const len = matchLengthAt(start);
            next = next.slice(0, start) + replaceQuery + next.slice(start + len);
        }
        undoHistoryRef.current.breakCoalescing();
        handleEditChange(next);
        setConfirmReplaceAllCount(null);
        setFindIndex(0);
        findMatchesRef.current = [];
    }, [editMode, confirmReplaceAllCount, computeFindMatches, matchLengthAt, replaceQuery, editContent, handleEditChange]);


    /* The SHARED snapshot restore (Undo History round): the exact
     * mechanics popFmtUndo / popFmtRedo always used — engine recording
     * suspended for exactly this rewrite, the SYNCHRONOUS textarea DOM
     * write (so a fast keystroke can never merge the pre-restore buffer
     * back over the restore), and the stale-guarded caret placement on
     * the next frame. Extracted so the Undo History modal's timeline
     * JUMPS restore through the very same path. */
    const restoreUndoSnapshot = React.useCallback((snap: EditorUndoSnapshot) => {
        const ta = editTextareaRef.current;
        // Suppress the engine recording for exactly THIS rewrite (the
        // restore itself must not land on the undo stack) and re-arm
        // SYNCHRONOUSLY so a keystroke that lands before the caret
        // frame is still recorded normally.
        fmtUndoSuspendRef.current = true;
        handleEditChange(snap.content);
        fmtUndoSuspendRef.current = false;
        fmtPreEditSelRef.current = null;
        // The DOM write happens in the SAME task — handleEditChange now
        // seals the DOM itself (the STALE-DOM SEAL comment there), and
        // this belt-and-braces write keeps that guarantee even if a
        // future path bypasses it.
        if (ta) {
            if (ta.value !== snap.content) {
                ta.value = snap.content;
            }
            try {
                ta.setSelectionRange(snap.selStart, snap.selEnd);
            } catch {
                /* detached between the pop and the placement */
            }
        }
        // STALE-GUARDED caret restore: only place the caret while the
        // buffer is still the restored content — once the user typed,
        // THEIR caret is authoritative.
        requestAnimationFrame(() => {
            const t = editTextareaRef.current;
            if (!t || editContentRef.current !== snap.content) return;
            t.focus();
            t.setSelectionRange(snap.selStart, snap.selEnd);
        });
    }, [handleEditChange]);

    const popFmtUndo = React.useCallback(() => {
        const ta = editTextareaRef.current;
        const snap = undoHistoryRef.current.popUndo(
            editContentRef.current,
            ta ? ta.selectionStart : 0,
            ta ? ta.selectionEnd : 0
        );
        if (!snap) return false;
        // The shared restore (suspension + DOM seal + caret guard).
        restoreUndoSnapshot(snap);
        return true;
    }, [restoreUndoSnapshot]);
    const popFmtRedo = React.useCallback(() => {
        const ta = editTextareaRef.current;
        const snap = undoHistoryRef.current.popRedo(
            editContentRef.current,
            ta ? ta.selectionStart : 0,
            ta ? ta.selectionEnd : 0
        );
        if (!snap) return false;
        // The shared restore (suspension + DOM seal + caret guard).
        restoreUndoSnapshot(snap);
        return true;
    }, [restoreUndoSnapshot]);

    /* Undo History modal: this editor registers its live undo API
     * with the shared registry while it is the ACTIVE editor (the
     * page-level modal reads it; the Python CodeViewer registers its own
     * when a .py file is active). The API functions read live refs, so
     * one registration per file stays fresh across every edit. */
    React.useEffect(() => {
        const unregister = RegisterUndoHistoryApi({
            getHistory: () => {
                // No history outside edit mode (view mode has no buffer).
                if (!editMode) return null;
                return undoHistoryRef.current.getHistoryView(editContentRef.current);
            },
            jumpTo: (seq, stack) => {
                // A jump only works on the live edit buffer.
                if (!editMode) return false;
                const ta = editTextareaRef.current;
                const snap =
                    stack === "undo"
                        ? undoHistoryRef.current.jumpUndoTo(
                            seq,
                            editContentRef.current,
                            ta ? ta.selectionStart : 0,
                            ta ? ta.selectionEnd : 0
                        )
                        : undoHistoryRef.current.jumpRedoTo(
                            seq,
                            editContentRef.current,
                            ta ? ta.selectionStart : 0,
                            ta ? ta.selectionEnd : 0
                        );
                if (!snap) return false;
                // The SAME restore mechanics as Ctrl+Z / Ctrl+Shift+Z.
                restoreUndoSnapshot(snap);
                return true;
            },
            fileName: () => fileName,
        });
        return unregister;
    }, [fileName, editMode, restoreUndoSnapshot]);

    /* ────────────────────────────────────────────────────────────────
* for the edit-mode textarea (all in one block so
* the single-caret pipeline above stays untouched):
*
* · the OFFLINE COMPLETION POPUP — completion-provider.ts (the
* keyword tables + collectDocumentWords + matchCompletions +
* identifierPrefixBefore) was imported by NO component. After a
* ~180 ms typing pause the identifier prefix at the caret is
* matched against keywords + document words; the popup renders
* BELOW the caret line. ↑/↓ move the active item, Tab / Enter
* insert the suffix after the typed prefix, Esc / blur / a
* collapsed prefix / a kind change close it.
*
* · the BRACKET-PAIR + SELECTION-OCCURRENCE highlights —
* findBracketPair / findOccurrences were imported but never
* called. Both now feed a passive pointer-events-none layer
* over the Prism backdrop (same positioning pattern as the
* spell overlay / the find rects, tab-aware pixelXOfColumn).
*
* · a PRAGMATIC MULTI-CURSOR port — the Python editor's
* extraCarets subset: Ctrl/Cmd+D stacks the next occurrence of
* the selection (up to 24 carets); typing / Enter / Backspace /
* Delete / auto-pair / auto-indent / Tab apply at EVERY caret
* via applyToAllCarets (last-caret-first, offsets re-shifted
* by each edit's delta); Esc collapses.
*
* Everything here no-ops unless its own state is non-default (no
* popup open, no extra carets stacked) — zero behavior change for
* the existing single-caret input pipeline.
* ──────────────────────────────────────────────────────────────── */

    // ── live-selection tracking — feeds the occurrence / bracket /
    //    extra-caret overlays + the completion trigger (recomputed via
    //    onSelect / onKeyUp / onClick; the setter bails when unchanged
    //    so plain typing never re-renders for this).
    const [editSel, setEditSel] = React.useState({start: 0, end: 0});
    const noteEditSelection = React.useCallback(() => {
        const ta = editTextareaRef.current;
        if (!ta) return;
        setEditSel((prev) =>
            prev.start === ta.selectionStart && prev.end === ta.selectionEnd
                ? prev
                : {start: ta.selectionStart, end: ta.selectionEnd}
        );
    }, []);

    // ── IME composition guard — e.nativeEvent.isComposing alone misses
    //    the window between compositionstart and the first keydown (and
    //    Safari fires the committing Enter with isComposing=false), so
    //    the popup + overlays read THIS ref, set from the composition
    //    events themselves. While true: no popup, no bracket scans.
    const composingRef = React.useRef(false);

    // ── the completion popup state (null = closed). ──
    interface CompletionPopupState {
        /** The identifier prefix the caret produced (already in the buffer). */
        prefix: string;
        /** Caret offset the popup was computed for. */
        caret: number;
        /** Ranked candidates (capped at COMPLETION_MAX_ITEMS). */
        items: CompletionCandidate[];
        /** Active item index for ↑/↓ + aria-activedescendant. */
        active: number;
    }

    const [completion, setCompletion] = React.useState<CompletionPopupState | null>(null);
    const completionListRef = React.useRef<HTMLDivElement | null>(null);
    /** The just-ACCEPTED candidate — the popup stays closed while the
     * caret's prefix equals it (accept → no instant re-open; typing
     * past it offers again normally). */
    const completionAcceptedRef = React.useRef<string | null>(null);
    /** Stable id prefix for the listbox ↔ option linkage (useId survives
     * the split view mounting two FileViewers). */
    const completionDomId = React.useId();
    /** Blur closes the popup on a short delay so item CLICKS (which
     *  preventDefault on mousedown, keeping focus) land first. */
    const completionBlurTimer = React.useRef<ReturnType<typeof setTimeout> | null>(null);
    const COMPLETION_DEBOUNCE_MS = 180;
    const COMPLETION_MAX_ITEMS = 12;
    /** Document-word collection is skipped past this size (keywords only)
     *  — collectDocumentWords caps its OUTPUT, but the regex still walks
     *  the whole buffer. */
    const COMPLETION_DOC_SCAN_MAX_CHARS = 200_000;

    /** The popup trigger: recompute ~180 ms after the last input / caret
     * move. Only fires in EDIT mode, never mid-composition, never for
     * a selection, and only for a 1+ char identifier prefix (the
     * matcher's own 3-char gate then filters the candidates). Soft-wrap
     * mode suspends it — the caret→pixel math is logical-line based. */
    React.useEffect(() => {
        if (!editMode || htmlWrap) {
            setCompletion(null);
            return;
        }
        if (composingRef.current) return; // mid-IME — no popup churn
        const timer = setTimeout(() => {
            const ta = editTextareaRef.current;
            if (!ta || composingRef.current || document.activeElement !== ta) {
                setCompletion(null);
                return;
            }
            const caret = ta.selectionStart;
            if (caret !== ta.selectionEnd) {
                setCompletion(null); // a selection, not typing
                return;
            }
            const prefix = identifierPrefixBefore(editContent, caret);
            if (!shouldOfferCompletion(prefix, {composing: false, editMode: true})) {
                setCompletion(null);
                return;
            }
            // Accepting a candidate keeps the popup closed until the prefix
            // moves past the accepted word (typing continues → offers again).
            if (completionAcceptedRef.current !== null) {
                if (completionAcceptedRef.current === prefix) {
                    completionAcceptedRef.current = null;
                    setCompletion(null);
                    return;
                }
                completionAcceptedRef.current = null;
            }
            const docWords =
                editContent.length <= COMPLETION_DOC_SCAN_MAX_CHARS
                    ? collectDocumentWords(editContent)
                    : [];
            const items = matchCompletions(
                prefix,
                docWords,
                keywordsForKind(fileKind),
                COMPLETION_MAX_ITEMS
            );
            setCompletion((prev) => {
                if (items.length === 0) return null;
                if (
                    prev &&
                    prev.caret === caret &&
                    prev.prefix === prefix &&
                    prev.items.length === items.length &&
                    prev.items.every((it, i) => it.label === items[i].label && it.source === items[i].source)
                ) {
                    return prev; // unchanged — skip the re-render
                }
                return {prefix, caret, items, active: 0};
            });
        }, COMPLETION_DEBOUNCE_MS);
        return () => clearTimeout(timer);
        // editSel: caret moves re-run the trigger; fileKind: closes on kind change.
    }, [editMode, htmlWrap, editContent, editSel, fileKind]);

    /** Insert the picked candidate: the SUFFIX after the typed prefix
     * goes in at the caret. document.execCommand("insertText") keeps the
     * browser's native undo stack alive (like the cut/copy/paste menu
     * actions); the programmatic-write fallback snapshots like every
     * other edit here. */
    const insertCompletion = React.useCallback(
        (item: CompletionCandidate) => {
            const ta = editTextareaRef.current;
            const c = completion;
            setCompletion(null);
            if (!ta || !c) return;
            const suffix = completionSuffix(item.label, c.prefix);
            if (!suffix) return;
            completionAcceptedRef.current = item.label;
            ta.focus();
            let ok = false;
            try {
                ok = document.execCommand("insertText", false, suffix);
            } catch {
                ok = false;
            }
            if (!ok) {
                const start = ta.selectionStart;
                const end = ta.selectionEnd;
                const next = editContent.slice(0, start) + suffix + editContent.slice(end);
                handleEditChange(next);
                restoreEditCaret(start + suffix.length, next);
            }
        },
        [completion, editContent, handleEditChange, restoreEditCaret]
    );

    // Keep the popup's ACTIVE item scrolled into view when ↑/↓ wraps.
    React.useEffect(() => {
        if (!completion) return;
        const el = completionListRef.current?.querySelector('[aria-selected="true"]');
        (el as HTMLElement | null)?.scrollIntoView?.({block: "nearest"});
    }, [completion]);

    // ── pragmatic multi-cursor state (empty = single normal caret). ──
    const MAX_MULTI_CARETS = 24; // native + extras combined
    const [extraCarets, setExtraCarets] = React.useState<Array<{ start: number; end: number }>>([]);
    const extraCaretsRef = React.useRef(extraCarets);
    React.useEffect(() => {
        extraCaretsRef.current = extraCarets;
    }, [extraCarets]);
    // Carets never survive a mode / file switch.
    React.useEffect(() => {
        if (!editMode) setExtraCarets([]);
    }, [editMode]);
    React.useEffect(() => {
        setExtraCarets([]);
        setCompletion(null);
    }, [folderSlug, fileSlug]);
    // MARKDOWN OUTLINE state never survives a file switch either — the
    // active-heading index is POSITIONAL: carrying file A's "#4" into
    // file B's outline rail highlighted the wrong heading until the first
    // scroll re-ran the scroll-spy. The pending scroll-spy rAF (scheduled
    // against the OLD file's measured offsets) is cancelled with it.
    React.useEffect(() => {
        setMdActiveHeading(-1);
        mdHeadingTopsRef.current = [];
        if (mdScrollRafRef.current != null) {
            window.cancelAnimationFrame(mdScrollRafRef.current);
            mdScrollRafRef.current = null;
        }
    }, [folderSlug, fileSlug]);
    /** Set during an applyToAllCarets mutation so the effect below can
     *  tell ITS buffer change from every other one (format, find-replace,
     *  undo, insert-block … — those invalidate the stacked offsets). */
    const multiCaretEditRef = React.useRef(false);
    React.useEffect(() => {
        if (multiCaretEditRef.current) {
            multiCaretEditRef.current = false;
            return;
        }
        // A buffer change NOT from the multi-caret pipeline moves the
        // text under the stacked carets — collapse to the native caret.
        setExtraCarets((prev) => (prev.length > 0 ? [] : prev));
    }, [editContent]);

    /** Auto-indent string for a caret's line — the SAME rules the
     *  single-caret Enter branch below applies (copy the line's leading
     *  whitespace; a YAML "key:" line opens one more level).
     *  COMMENT CONTINUATION : a line-comment line carries its
     *  token onto the new line at the same indent (commentContinuationPrefix
     *  — the helper the Python editor shares). */
    const enterIndentFor = React.useCallback(
        (buf: string, caret: number): string => {
            const lineStart = buf.lastIndexOf("\n", Math.max(0, caret - 1)) + 1;
            const currentLine = buf.slice(lineStart, caret);
            let indent = /^[ \t]*/.exec(currentLine)?.[0] ?? "";
            const s = getIndentSettings(loadSettings());
            const unit = s.style === "tab" ? "\t" : " ".repeat(Math.max(1, Math.min(8, s.width)));
            // A line comment continues at the same indent with its token.
            const token = commentTokenFor(fileKind);
            if (token) {
                const commentPrefix = commentContinuationPrefix(currentLine, token);
                if (commentPrefix !== null) return indent + commentPrefix;
            }
            if (fileKind === "yaml" && currentLine.trimEnd().endsWith(":")) indent += unit;
            return indent;
        },
        [fileKind]
    );

    /** Apply an edit at EVERY caret (native + extras). Ported from the
     *  Python editor's applyToAllCarets pattern, adapted to this
     *  editor's programmatic-write pipeline: edits apply LAST-caret-
     *  first (string surgery on a working buffer) so earlier offsets
     *  stay valid, and after each applied edit the remaining carets'
     *  final positions are re-shifted by that edit's delta. ONE fmt-undo
     *  snapshot covers the whole mutation — Ctrl+Z pops the batch.
     *  Returns false when fewer than two carets are active, so the
     *  single-caret paths keep handling everything else. */
    const applyToAllCarets = React.useCallback(
        (
            compute: (
                buf: string,
                start: number,
                end: number
            ) => { selStart: number; selEnd: number; text: string; finalCaret: number } | null
        ): boolean => {
            const ta = editTextareaRef.current;
            if (!ta || !editMode) return false;
            const carets = [
                {start: ta.selectionStart, end: ta.selectionEnd},
                ...extraCaretsRef.current,
            ]
                .filter((c) => c.end >= c.start)
                .sort((a, b) => a.start - b.start);
            if (carets.length < 2) return false;
            const pristine = editContentRef.current;
            const finals: number[] = new Array(carets.length).fill(0);
            let any = false;
            let buf = pristine;
            for (let i = carets.length - 1; i >= 0; i--) {
                const res = compute(buf, carets[i].start, carets[i].end);
                if (!res) {
                    finals[i] = carets[i].end;
                    continue;
                }
                any = true;
                buf = buf.slice(0, res.selStart) + res.text + buf.slice(res.selEnd);
                const delta = res.text.length - (res.selEnd - res.selStart);
                // Later (lower-offset) edits shift every already-computed
                // final position above them.
                for (let k = i + 1; k < carets.length; k++) finals[k] += delta;
                finals[i] = res.finalCaret;
            }
            if (!any) return false;
            // ONE undo group covers the whole mutation — handleEditChange
            // snapshots the PRE-mutation buffer (the ref still holds it —
            // only the local `buf` was mutated) and Ctrl+Z pops the batch.
            multiCaretEditRef.current = true; // own the editContent effect
            handleEditChange(buf);
            // The native selection ends at the LAST edit (the lowest caret);
            // the rest become the new extra carets. STALE-GUARDED: if the
            // user typed before the placement frame, their caret wins.
            setExtraCarets(finals.slice(1).map((p) => ({start: p, end: p})));
            requestAnimationFrame(() => {
                const t = editTextareaRef.current;
                if (!t || editContentRef.current !== buf) return;
                t.setSelectionRange(finals[0], finals[0]);
                noteEditSelection();
            });
            return true;
        },
        [editMode, handleEditChange, noteEditSelection]
    );

    /** Ctrl/Cmd+D — stack the NEXT exact-match occurrence of the
     * selection onto the caret set (first press on a bare caret selects
     * the word under it, editor-classic). Caps at MAX_MULTI_CARETS total;
     * the cap toast tells the user Esc collapses. */
    const selectNextOccurrenceMulti = React.useCallback(() => {
        const ta = editTextareaRef.current;
        if (!ta || !editMode) return;
        const src = editContentRef.current;
        const start = ta.selectionStart;
        const end = ta.selectionEnd;
        if (start === end) {
            // First Ctrl+D — select the word under the caret.
            const wordChars = /[\w$]/;
            let s = start;
            while (s > 0 && wordChars.test(src[s - 1])) s--;
            let e2 = end;
            while (e2 < src.length && wordChars.test(src[e2])) e2++;
            if (s === e2) return;
            ta.setSelectionRange(s, e2);
            noteEditSelection();
            return;
        }
        const text = src.slice(start, end);
        if (!text || text.includes("\n")) return;
        if (extraCaretsRef.current.length + 1 >= MAX_MULTI_CARETS) {
            toast({
                title: `Multi-caret cap reached (${MAX_MULTI_CARETS})`,
                description: "Press Escape to collapse back to a single caret.",
                variant: "destructive",
            });
            return;
        }
        // Occurrences already claimed by a caret (native or extra).
        const ranges = [{start, end}, ...extraCaretsRef.current];
        const occupied = (s: number): boolean =>
            ranges.some((r) => s < r.end && s + text.length > r.start);
        let idx = src.indexOf(text, end);
        while (idx !== -1 && occupied(idx)) idx = src.indexOf(text, idx + text.length);
        if (idx === -1) {
            // Wrap around, skipping occupied ones.
            idx = src.indexOf(text, 0);
            while (idx !== -1 && occupied(idx)) idx = src.indexOf(text, idx + text.length);
        }
        if (idx === -1) return; // every occurrence already has a caret
        setExtraCarets((prev) => [...prev, {start, end}]);
        ta.setSelectionRange(idx, idx + text.length);
        noteEditSelection();
    }, [editMode, noteEditSelection, toast]);

    // ── the passive edit-mode overlay rects: selection-occurrence
    //    highlights + the bracket-pair match + the extra carets. ONE
    //    memo keyed on the buffer, the live selection, the caret stack
    //    and the measured char width — findOccurrences caps at 500 hits
    //    internally; BOTH scanners are skipped past 200 K chars (huge
    //    files never pay for the sweep) and soft wrap suspends the
    //    layer (logical-line rect math only).
    const EDIT_TAB_SIZE = 8; // the textarea sets no tab-size → browser default
    const EDIT_LINE_H = 21.125; // 13px font × 1.625 line-height (backdrop metrics)
    const EDIT_SCAN_MAX_CHARS = 200_000;

    interface EditOverlayRect {
        top: number;
        left: number;
        width: number;
        kind: "occurrence" | "bracket" | "mc-sel" | "mc-caret";
    }

    const editOverlayRects = React.useMemo(() => {
        if (!editMode || htmlWrap) return null;
        const selStart = editSel.start;
        const selEnd = editSel.end;
        const selLen = selEnd - selStart;
        const scanOk = editContent.length <= EDIT_SCAN_MAX_CHARS;
        // Selection-occurrence highlight: a word-ish, single-line, ≤64-char
        // token (findOccurrences itself decides whole-word vs substring).
        let occ: number[] = [];
        if (scanOk && selLen > 0 && selLen <= 64) {
            const needle = editContent.slice(selStart, selEnd);
            if (!needle.includes("\n") && /^[A-Za-z0-9_$-]+$/.test(needle)) {
                occ = findOccurrences(editContent, needle);
            }
        }
        // Bracket-pair match: caret adjacent to — or a selection covering
        // an edge of — one of () [] {}.
        let pair: { openOffset: number; closeOffset: number } | null = null;
        if (scanOk) {
            pair = findBracketPair(editContent, selStart);
            if (!pair && selLen > 0) pair = findBracketPair(editContent, selEnd);
        }
        const hasExtraCarets = extraCarets.length > 0;
        if (occ.length === 0 && !pair && !hasExtraCarets) return null;
        // Geometry: one pass for the line starts, binary search for the
        // line, tab-aware pixel math for the column.
        const lineStarts: number[] = [0];
        for (let i = 0; i < editContent.length; i++) {
            if (editContent[i] === "\n") lineStarts.push(i + 1);
        }
        const lines = editContent.split("\n");
        const lineOf = (pos: number): number => {
            let lo = 0;
            let hi = lineStarts.length - 1;
            while (lo < hi) {
                const mid = (lo + hi + 1) >> 1;
                if (lineStarts[mid] <= pos) lo = mid;
                else hi = mid - 1;
            }
            return lo;
        };
        const rectAt = (start: number, len: number): { top: number; left: number; width: number } => {
            const li = lineOf(start);
            const col = start - lineStarts[li];
            return {
                top: 16 + li * EDIT_LINE_H, // p-4 padding + line × line-height
                left: 16 + pixelXOfColumn(lines[li] ?? "", col, EDIT_TAB_SIZE, editCharWidth),
                width: Math.max(2, len * editCharWidth),
            };
        };
        const rects: EditOverlayRect[] = [];
        for (const off of occ) rects.push({...rectAt(off, selLen), kind: "occurrence"});
        if (pair) {
            // BOTH ends of the pair get the distinct bracket tint.
            rects.push({...rectAt(pair.openOffset, 1), kind: "bracket"});
            rects.push({...rectAt(pair.closeOffset, 1), kind: "bracket"});
        }
        for (const c of extraCarets) {
            if (c.end > c.start) rects.push({...rectAt(c.start, c.end - c.start), kind: "mc-sel"});
            rects.push({...rectAt(c.start, 1), kind: "mc-caret", width: 2});
        }
        return rects;
    }, [editMode, htmlWrap, editContent, editSel, extraCarets, editCharWidth]);

    const handleSave = React.useCallback(async (): Promise<boolean> => {
        if (!onSaveEdit) return false;
        // manual save cancels the pending autosave
        // timer first so the same content is never written twice.
        if (autoSaveTimer.current) {
            clearTimeout(autoSaveTimer.current);
            autoSaveTimer.current = null;
        }
        setSaving(true);
        setSaveStatus("saving");
        try {
            // the write passes through the auto-format-on-save
            // hook (per-language or global — Settings → Formatting); the
            // formatted text becomes both the disk file and the view.
            const toWrite = autoFormatForSave(editContent);
            await onSaveEdit(toWrite, {folderSlug, fileSlug});
            // SAVING STAYS IN EDIT MODE — "when it saves, why it goes to
            // the view mode? i am in the edits mode; so it should be in
            // the edit mode" (Save & Run and ⌘S both funnel here). Only an
            // explicit mode change (View button / Cancel with its guard)
            // leaves the editor; the buffer is re-seeded with the saved
            // text so the dirty report flips clean without a mode flip.
            setEditMode(true);
            setSaveStatus("saved");
            setContent(toWrite);
            // Mirror the saved text into the EDIT buffer ONLY when nothing
            // newer was typed while the write was awaited — that window is
            // real time, and re-seeding over fresher keystrokes would
            // silently revert them (the autosave path already guards this
            // way; the manual save must too). The local-dirty flag follows
            // the same rule: a newer buffer still diverges from disk.
            if (editContentRef.current !== toWrite) {
                editContentRef.current = toWrite;
                setEditContent(toWrite);
                // The save synced the buffer to disk — remote applies may
                // resume (the local buffer no longer diverges).
                localEditDirtyRef.current = false;
            }
            // the write may have run the auto-format-on-save pass;
            // re-check the text that is now the view immediately. (Ref, not
            // the callback: handleSave is declared ABOVE the spell block.)
            spellRecheckRef.current?.(toWrite);
            setTimeout(() => setSaveStatus((s) => (s === "saved" ? "idle" : s)), 1500);
            return true;
        } catch {
            // LOUD failure — a silent catch here made a failed write look
            // like a completed save (the buffer reset, nothing landed on
            // disk). The toast tells the user the edit is still unsaved.
            toast({
                title: "Save failed",
                description: `“${fileName}” was NOT written — check the folder permissions and try again.`,
                variant: "destructive",
            });
            setSaveStatus("idle");
            return false;
        } finally {
            setSaving(false);
        }
    }, [onSaveEdit, editContent, folderSlug, fileSlug, autoFormatForSave, fileName, toast]);

    // the dirty-tab guard's save round-trip: the page asks
    // the open viewer to flush its edit buffer
    // (praxam:file-viewer-save) and waits for the confirmation event
    // (praxam:file-viewer-saved) before switching tabs. When no edit is
    // open the confirmation fires immediately (nothing to flush).
    // the flush now covers the Markdown STUDIO
    // buffer too (previously only editMode), and .ipynb files — the
    // notebook view is asked to save via praxam:notebook-save and
    // confirms with praxam:notebook-saved.
    React.useEffect(() => {
        const onSaveRequest = () => {
            void (async () => {
                try {
                    const studioDirty =
                        fileKind === "markdown" && mdStudio && editContent !== "" && editContent !== content;
                    // Flush whenever the buffer would be reported DIRTY (the
                    // exact condition onDirtyChange uses below) — keying on
                    // `editMode` alone left a race where a dirty buffer with
                    // editMode already false was dropped without a save.
                    const dirtyBuffer = editContent !== "" && editContent !== content && (editMode || studioDirty);
                    if (dirtyBuffer) {
                        await handleSave();
                    } else if (envFormActive && envDirty) {
                        // .env form edits live in the EnvEditor's own state — ask
                        // IT to flush (praxam:env-save → praxam:env-saved) instead
                        // of writing the stale textarea buffer.
                        await new Promise<void>((resolve) => {
                            const onEnvSaved = () => {
                                window.removeEventListener("praxam:env-saved", onEnvSaved);
                                resolve();
                            };
                            window.addEventListener("praxam:env-saved", onEnvSaved);
                            // Belt-and-braces: never hang longer than 2.5 s.
                            window.setTimeout(() => {
                                window.removeEventListener("praxam:env-saved", onEnvSaved);
                                resolve();
                            }, 2500);
                            window.dispatchEvent(new Event("praxam:env-save"));
                        });
                    } else if (fileKind === "ipynb" && nbDirtyRef.current) {
                        await new Promise<void>((resolve) => {
                            const onNotebookSaved = () => {
                                window.removeEventListener("praxam:notebook-saved", onNotebookSaved);
                                resolve();
                            };
                            window.addEventListener("praxam:notebook-saved", onNotebookSaved);
                            // Belt-and-braces: never hang longer than 2.5 s.
                            window.setTimeout(() => {
                                window.removeEventListener("praxam:notebook-saved", onNotebookSaved);
                                resolve();
                            }, 2500);
                            window.dispatchEvent(new Event("praxam:notebook-save"));
                        });
                    }
                } finally {
                    window.dispatchEvent(new Event("praxam:file-viewer-saved"));
                }
            })();
        };
        window.addEventListener("praxam:file-viewer-save", onSaveRequest);
        return () => window.removeEventListener("praxam:file-viewer-save", onSaveRequest);
    }, [editMode, handleSave, fileKind, mdStudio, editContent, content, envFormActive, envDirty]);

    // the dirty-tab guard's DISCARD round-trip : the page's
    // "Unsaved changes → Discard & switch" dispatches
    // praxam:file-viewer-discard BEFORE the selection moves, so the
    // buffer (edit textarea / Markdown studio / .env form / notebook)
    // is dropped immediately — the report flips clean and no stale
    // dirty mirror survives the switch (the old flow left the
    // viewer-dirty mirror stuck TRUE, so the NEXT switch re-prompted
    // "Unsaved changes" for files that were never edited).
    React.useEffect(() => {
        const onDiscardRequest = () => {
            if (autoSaveTimer.current) {
                clearTimeout(autoSaveTimer.current);
                autoSaveTimer.current = null;
            }
            if (pendingFormatTimer.current) {
                clearTimeout(pendingFormatTimer.current);
                pendingFormatTimer.current = null;
            }
            setEditMode(false);
            editContentRef.current = "";
            setEditContent("");
            // the discard drops the edit history with the buffer.
            undoHistoryRef.current.reset();
            fmtPreEditSelRef.current = null;
            studioSeedRef.current = null;
            setEnvDirty(false);
            setNbDirty(false);
        };
        window.addEventListener("praxam:file-viewer-discard", onDiscardRequest);
        return () => window.removeEventListener("praxam:file-viewer-discard", onDiscardRequest);
    }, []);

    // ─── spell check (read mode, markdown + text) ─────────
    // Server-side checking against the 240k-word English dictionary
    // (POST /api/spell). Misspelled words render with a wavy red
    // underline in the markdown view; clicking one adds it to the
    // project dictionary (.praxam/spell-ignore.json) and clears every
    // occurrence immediately.
    const [spellIssues, setSpellIssues] = React.useState<SpellIssue[]>([]);
    const [spellChecking, setSpellChecking] = React.useState(false);
    // Toggle lag fix `praxam:settings-saved` (fired by the
    // settings dialog AND the page's settings writes) re-reads the
    // spell toggle on the next render — flipping it used to wait for a
    // file switch because the memo only keyed on folder/file.
    const [spellSettingsNonce, setSpellSettingsNonce] = React.useState(0);
    React.useEffect(() => {
        const onSaved = () => setSpellSettingsNonce((n) => n + 1);
        window.addEventListener("praxam:settings-saved", onSaved);
        return () => window.removeEventListener("praxam:settings-saved", onSaved);
    }, []);
    const spellEnabled = React.useMemo(() => {
        void spellSettingsNonce; // re-read trigger only
        try {
            return !!loadSettings().spellCheck;
        } catch {
            return false;
        }
        // Re-read the setting every time the file switches — the settings
        // dialog write is picked up on the next file open without a
        // component remount.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [spellSettingsNonce, folderSlug, fileSlug]);
    // the count is now backed by VISIBLE wavy
    // underlines everywhere — read view (markdown/text renderers + the
    // studio preview), edit view (textarea overlay — see
    // spell-text-overlay.tsx) and the studio source editor.
    //
    // every TEXT-ish kind is spell-checkable now — json /
    // yaml / toml / sql / r / shell / log join markdown / text, and the
    // full language registry (js / ts / matlab / java / c / cpp / ruby /
    // php / go / lua / perl / rust / julia / kotlin / swift / powershell /
    // batch / zig / dart / groovy / scala / elixir / haskell / erlang /
    // clojure / ocaml / fsharp / graphql) gets the SAME view-mode wavy
    // underlines ("some languages have no zigzags spell checking in the
    // view mode") — the tokenizer already skips identifiers (digits /
    // camelCase / acronyms), so comments and prose carry the marks.
    // HTML is checkable in BOTH read (source/split) and edit modes.
    const spellCheckable =
        fileKind === "markdown" ||
        fileKind === "text" ||
        fileKind === "log" ||
        fileKind === "json" ||
        fileKind === "yaml" ||
        fileKind === "toml" ||
        fileKind === "sql" ||
        fileKind === "r" ||
        fileKind === "shell" ||
        fileKind === "css" ||
        fileKind === "html" ||
        fileKind === "javascript" ||
        fileKind === "typescript" ||
        fileKind === "matlab" ||
        fileKind === "java" ||
        fileKind === "c" ||
        fileKind === "cpp" ||
        fileKind === "ruby" ||
        fileKind === "php" ||
        fileKind === "go" ||
        fileKind === "lua" ||
        fileKind === "perl" ||
        fileKind === "rust" ||
        fileKind === "julia" ||
        fileKind === "kotlin" ||
        fileKind === "swift" ||
        fileKind === "powershell" ||
        fileKind === "batch" ||
        fileKind === "zig" ||
        fileKind === "dart" ||
        fileKind === "groovy" ||
        fileKind === "scala" ||
        fileKind === "elixir" ||
        fileKind === "haskell" ||
        fileKind === "erlang" ||
        fileKind === "clojure" ||
        fileKind === "ocaml" ||
        fileKind === "fsharp" ||
        fileKind === "graphql";

    // Plan 1c — the monotonic spell-request sequence (see runSpellCheck).
    const spellSeqRef = React.useRef(0);
    const runSpellCheck = React.useCallback((text: string, kind: string) => {
        if (!text.trim()) {
            setSpellIssues([]);
            setSpellChecking(false);
            return;
        }
        // Sequence guard monotonic request id — a response that
        // is not the LATEST request's answer is stale (the user kept
        // typing / switched files after it left) and must never overwrite
        // newer results or clog the "Checking…" spinner.
        const seq = ++spellSeqRef.current;
        setSpellChecking(true);
        fetch("/api/spell", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({action: "check", text, kind, dict: loadSettings().spellLanguage}),
        })
            .then((r) => r.json())
            .then((d: { misspelled?: SpellIssue[] }) => {
                if (spellSeqRef.current !== seq) return; // stale — drop it
                const raw = Array.isArray(d.misspelled) ? d.misspelled : [];
                // Markup skip-list HTML tag/attribute names and CSS
                // property/value keywords are vocabulary, not English — they
                // never count as misspellings.
                setSpellIssues(filterMarkupSpellIssues(raw));
            })
            .catch(() => {
                if (spellSeqRef.current === seq) setSpellIssues([]);
            })
            .finally(() => {
                if (spellSeqRef.current === seq) setSpellChecking(false);
            });
    }, []);

    /** Plan 1d — IMMEDIATE re-check after a one-shot buffer rewrite
     * (Auto-format / Auto-indent / save-with-autoformat): the 500 ms
     * debounce would keep the stale marks visible over the new text. */
    const spellRecheckAfter = React.useCallback(
        (text: string) => {
            if (!spellEnabled || !spellCheckable || !text) return;
            runSpellCheck(text, fileKind);
        },
        [spellEnabled, spellCheckable, runSpellCheck, fileKind]
    );
    // The ref handleSave reads (see its comment).
    React.useEffect(() => {
        spellRecheckRef.current = spellRecheckAfter;
    }, [spellRecheckAfter]);

    /* PERF: measure the markdown preview's heading positions ONCE per
   * content/layout change (deferred one frame so the preview has
   * painted) into mdHeadingTopsRef — the scroll-spy then runs over
   * plain numbers instead of re-querying every heading per scroll. */
    React.useEffect(() => {
        if (fileKind !== "markdown") return;
        const measure = () => {
            const el = mdPreviewScrollRef.current;
            if (!el) return;
            const {body: mdBody} = splitFrontMatter(content);
            const heads = parseMarkdownOutline(mdBody);
            mdHeadingTopsRef.current = heads.map((h) => {
                const t = el.querySelector(`#${CSS.escape(headingAnchor(h.text))}`);
                return t instanceof HTMLElement ? t.offsetTop : Number.POSITIVE_INFINITY;
            });
        };
        const raf = requestAnimationFrame(measure);
        return () => cancelAnimationFrame(raf);
    }, [content, fileKind, zoom, mdPreviewWidth, rulerColumn, lineHeight, letterSpacing]);
    // Never leak a pending scroll-spy frame.
    React.useEffect(() => () => {
        if (mdScrollRafRef.current !== null) cancelAnimationFrame(mdScrollRafRef.current);
    }, []);
    /* FILE SWITCH: drop the zigzags IMMEDIATELY. The 500 ms debounce + in-flight request would otherwise
* let the PREVIOUS file's wavy underlines ride the new file's text
* for half a second — the "bad transition". Mirrors the Python
* editor's own file-switch clear (code-viewer.tsx); the sequence
* guard in runSpellCheck also drops any in-flight stale answer. */
    React.useEffect(() => {
        setSpellIssues([]);
        setSpellChecking(false);
        spellSeqRef.current += 1; // invalidate any in-flight response
    }, [folderSlug, fileSlug]);

    /** Probe + measured per-glyph advance for the MARKED plain-text
     *  view's column ruler — the ruler joins the view that
     *  replaces the highlighted twin when spell issues exist). */
    const markedProbeRef = React.useRef<HTMLSpanElement | null>(null);
    const [markedCharWidth, setMarkedCharWidth] = React.useState(0);
    React.useLayoutEffect(() => {
        if (!markedProbeRef.current) return;
        const w = markedProbeRef.current.getBoundingClientRect().width;
        if (w > 0) setMarkedCharWidth(w / 100);
    }, [zoom, spellIssues.length]);

    React.useEffect(() => {
        if (!spellEnabled || !spellCheckable) {
            setSpellIssues([]);
            return;
        }
        // in edit mode (or the Markdown studio, whose
        // buffer lives in editContent) the checker runs on the BUFFER —
        // the wavy underlines follow typing (500 ms debounce) instead of
        // the stale disk text.
        const liveBufferForSpell = (editMode || (fileKind === "markdown" && mdStudio)) && editContent !== "";
        // Ownership guard — during a file switch `content` is still the
        // PREVIOUS file's text (the new fetch is in flight); arming the
        // debounce on that pair would spell-check the OLD text under the
        // NEW file once it fired on a slow load.
        if (!liveBufferForSpell && contentForUrlRef.current !== fileUrl) return;
        const source = liveBufferForSpell ? editContent : content;
        const t = setTimeout(() => runSpellCheck(source, fileKind), 500);
        return () => clearTimeout(t);
        // fileUrl re-runs the debounce on the switch itself — that clears
        // the previous file's still-armed timer.
    }, [spellEnabled, spellCheckable, content, editContent, fileKind, editMode, mdStudio, runSpellCheck, fileUrl]);

    /** Unique misspelled word forms — drives the inline marking. */
    const spellWordSet = React.useMemo(
        () => new Set(spellIssues.map((i) => i.word)),
        [spellIssues]
    );

    /** The undo entry behind ignoreSpellWord / undoDictionaryAdd. */
    const dictUndoRef = React.useRef<{
        word: string;
        issues: Array<{ word: string; line: number; col: number }>;
        buffer: string
    } | null>(null);

    const ignoreSpellWord = React.useCallback((word: string) => {
        // One-shot Ctrl+Z undo entry — see undoDictionaryAdd below (the
        // same flow the Python editor uses: Ctrl+Z right after the add
        // removes the word and returns the zigzag, while the buffer is
        // still unchanged).
        dictUndoRef.current = {
            word,
            issues: spellIssues,
            buffer: editMode ? editContent : content,
        };
        fetch("/api/spell", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({action: "ignore", word}),
        })
            .then(() => {
                // Instant feedback: drop every occurrence of the word now; the
                // next full check re-syncs against the server's list anyway.
                setSpellIssues((prev) =>
                    prev.filter((i) => i.word.toLowerCase() !== word.toLowerCase())
                );
            })
            .catch(() => {
                dictUndoRef.current = null;
            });
    }, [spellIssues, editMode, editContent, content]);

    /** One-shot Ctrl+Z for a dictionary add (view + edit mode). True →
     *  the key was consumed (word removed, zigzag restored). */
    const undoDictionaryAdd = React.useCallback(() => {
        const entry = dictUndoRef.current;
        if (!entry) return false;
        const current = editMode ? editContent : content;
        if (current !== entry.buffer) {
            dictUndoRef.current = null; // stale — text was edited since
            return false;
        }
        dictUndoRef.current = null;
        fetch("/api/spell", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({action: "remove", word: entry.word}),
        })
            .then(() => {
                setSpellIssues(entry.issues);
            })
            .catch(() => undefined);
        return true;
    }, [editMode, editContent, content]);

    /** Shared spell-replacement applier. EDIT mode: the change flows
     *  through handleEditChange (which snapshots the pre-edit buffer —
     *  a bare setEditContent used to skip the undo stack, so Ctrl+Z
     *  after a spell replace did nothing — and re-arms autosave).
     *  VIEW mode: ENTER the editor with the corrected buffer (the same
     *  switch-then-apply flow view-mode Auto-format uses) — the
     *  original disk text is the undo snapshot, Ctrl+Z reverts and ⌘S
     *  saves. */
    const applySpellReplacement = React.useCallback(
        (next: string, selStart: number) => {
            if (editMode) {
                handleEditChange(next);
                restoreEditCaret(selStart, next);
                return;
            }
            // Seed the editor with the ORIGINAL disk text and SYNC the
            // buffer ref — handleEditChange's undo entry must hold the
            // original text, not the PREVIOUS file's buffer the ref
            // still carried (the classic seed race).
            editContentRef.current = content;
            setEditContent(content);
            setEditMode(true);
            handleEditChange(next);
            restoreEditCaret(selStart, next);
            spellRecheckRef.current?.(next);
        },
        [editMode, content, handleEditChange, restoreEditCaret]
    );

    /** Replace-in-place (the suggestion popover's Replace button): swap
     *  every word-boundary occurrence of the misspelling for the picked
     *  suggestion — capitalization preserved. From view mode this now
     *  SWITCHES TO EDIT MODE with the corrected buffer (Ctrl+Z undoes;
     *  ⌘S saves) instead of writing straight to disk. */
    const replaceSpellWord = React.useCallback(
        (word: string, suggestion: string) => {
            const source = editMode ? editContent : content;
            const next = replaceWordEverywhere(source, word, suggestion);
            if (next === source) return;
            const at = source.indexOf(word);
            applySpellReplacement(next, at >= 0 ? at + suggestion.length : 0);
            toast({
                title: editMode ? "Replaced" : "Replaced — edit mode",
                description: `Every “${word}” → “${suggestion}”${editMode ? "." : ". Ctrl+Z undoes; ⌘S saves."}`,
                variant: "success",
            });
        },
        [editMode, editContent, content, applySpellReplacement, toast]
    );

    /** Absolute character offset of a 1-based (line, col) in `buf`. */
    const offsetOfLineCol = React.useCallback((buf: string, line: number, col: number): number => {
        if (line < 1) return Math.max(0, col - 1);
        const ls = buf.split("\n");
        if (line > ls.length) return buf.length;
        let off = 0;
        for (let i = 0; i < line - 1; i++) off += (ls[i] ?? "").length + 1;
        return Math.min(buf.length, off + Math.max(0, col - 1));
    }, []);

    /** Replace-in-PLACE (the popover's third button): swap ONLY the
     *  clicked occurrence — every other misspelling stays as typed. */
    const replaceSpellWordAt = React.useCallback(
        (word: string, suggestion: string, line: number, col: number) => {
            const source = editMode ? editContent : content;
            const start = offsetOfLineCol(source, line, col);
            if (source.slice(start, start + word.length) !== word) {
                replaceSpellWord(word, suggestion);
                return;
            }
            const cap = word[0] === word[0].toUpperCase() && word[0] !== word[0].toLowerCase();
            const replacement = cap && suggestion ? suggestion[0].toUpperCase() + suggestion.slice(1) : suggestion;
            const next = source.slice(0, start) + replacement + source.slice(start + word.length);
            applySpellReplacement(next, start + replacement.length);
            toast({
                title: editMode ? "Replaced in place" : "Replaced in place — edit mode",
                description: `This “${word}” → “${replacement}”${editMode ? "." : ". Ctrl+Z undoes; ⌘S saves."}`,
                variant: "success",
            });
        },
        [editMode, editContent, content, offsetOfLineCol, replaceSpellWord, applySpellReplacement, toast]
    );

    /** The STUDIO twin of replaceSpellWord: the markdown studio's buffer
     *  lives in editContent (empty string until the first edit), so the
     *  replacement reads THAT and flows back through the studio's own
     *  onChange — a normal, undoable edit that rides the usual autosave
     *  / dirty-guard plumbing instead of a raw disk write. */
    const replaceStudioSpellWord = React.useCallback(
        (word: string, suggestion: string) => {
            const current = editContent !== "" ? editContent : content;
            const next = replaceWordEverywhere(current, word, suggestion);
            if (next === current) return;
            // One undo group — handleEditChange snapshots the studio's
            // PRE-replacement buffer.
            handleEditChange(next);
            toast({title: "Replaced", description: `Every “${word}” → “${suggestion}”.`, variant: "success"});
        },
        [editContent, content, handleEditChange, toast]
    );

    /* VIEW-mode spell issues — the input every CodeViewSurface
   * (rawText / markdown source / html source) renders as wavy
   * underlines over the highlighted view. Defined at component scope
   * so ALL the renderBody branches share it. */
    const viewSpellIssues =
        spellEnabled && spellCheckable && !editMode ? spellIssues : [];

    /* ── Right-click parity gating (mirrors the Python editor's menu
   * groups for the kinds THIS viewer renders — see
   * lib/context-menu-spec.ts). canAiCode covers every code language
   * (JS / TS / MATLAB / R / shell / Ruby / Go / GraphQL …); the
   * text-ish kinds keep the Python-gated story (no AI code tools).
   * The AI ▸ group + the Explain-Selection row use it. */
    const aiCodeKind = capabilitiesForKind(fileKind).canAiCode;
    /** The text the AI prompt should carry — the edit-mode selection
     * when there is one (else the whole buffer), the view-mode browser
     * selection when there is one (else the whole file). Same shape the
     * Python editor's getSelectedTextForAi uses. */
    const getSelectionForAi = React.useCallback((): string => {
        if (editMode) {
            const ta = editTextareaRef.current;
            if (ta && ta.selectionStart !== ta.selectionEnd) {
                return editContent.slice(ta.selectionStart, ta.selectionEnd);
            }
            return editContent;
        }
        const sel = window.getSelection();
        const text = sel ? sel.toString().trim() : "";
        return text || content;
    }, [editMode, editContent, content]);
    /** The code the Run-selection context item should carry — the
     * textarea selection in edit mode, the caret's line when nothing is
     * selected (the Python editor's exact fallback), the browser
     * selection in view mode. */
    const getSelectionForRun = React.useCallback((): string => {
        if (editMode) {
            const ta = editTextareaRef.current;
            if (ta) {
                if (ta.selectionStart !== ta.selectionEnd) {
                    return editContent.slice(ta.selectionStart, ta.selectionEnd);
                }
                const lineIdx = editContent.slice(0, ta.selectionStart).split("\n").length - 1;
                return editContent.split("\n")[lineIdx] ?? "";
            }
            return editContent;
        }
        const sel = window.getSelection();
        return sel ? sel.toString() : "";
    }, [editMode, editContent]);

    /* ── text-like gating for the view-mode Clipboard ▸ copy rows
* (Copy All / Copy Selection / Copy As Markdown Block). These used
* to be hardcoded to nine kinds — every other text file (HTML /
* CSS / JS / TS / MATLAB / Java / C / C++ / Ruby / PHP / Go / Lua /
* Perl / Rust / Julia / Kotlin / Swift / PowerShell / Batch / Zig /
* Dart / Groovy / Scala / Elixir / Haskell / Erlang / Clojure /
* OCaml / F# / GraphQL) showed NO copy rows at all — the * "I traced some options in right click of python and I see they
* can be valid for other languages however I did not find them".
* canEdit covers every kind with a text representation. */
    const textLikeKind = capabilitiesForKind(fileKind).canEdit;

    /** The identifier under the caret / selection — feeds the Refactor ▸
     *  entries (Rename Symbol… / Find Usages…). The dialogs themselves
     * are language-blind (project-wide word-boundary search + replace),
     * so every code kind mirrors the Python editor's rows. */
    const getSelectedSymbol = React.useCallback((): string => {
        if (editMode) {
            const ta = editTextareaRef.current;
            if (ta) {
                if (ta.selectionStart !== ta.selectionEnd) {
                    const word = editContent.slice(ta.selectionStart, ta.selectionEnd).trim();
                    return word ? word.split(/\s+/)[0] : "";
                }
                const before = editContent.slice(0, ta.selectionStart);
                const after = editContent.slice(ta.selectionStart);
                const m = /([A-Za-z_$][\w$]*)$/.exec(before);
                const n = /^([A-Za-z_$][\w$]*)/.exec(after);
                if (m && n) return m[1] + n[1];
                if (m) return m[1];
                if (n) return n[1];
            }
            return "";
        }
        const sel = window.getSelection();
        const text = sel ? sel.toString().trim() : "";
        return text ? text.split(/\s+/)[0] : "";
    }, [editMode, editContent]);

    /* ── PEEK REFERENCES (⇧F12) — the Go / TypeScript / Rust twin
     * of the Python editor's popup. The Python ⇧F12 lives in
     * code-viewer.tsx (pyright session); files opened HERE ask the
     * generic sidecars through POST /api/lsp/references
     * (lib/file-viewer-peek — the SAME route, the SAME ReferenceHit
     * rows) and fall back to the popup's own full-text-search fetch
     * when the sidecar is off / empty. The popup itself is the shared
     * components/peek-references-popup.tsx (read-only; Esc /
     * click-outside close). */
    const [peekRefs, setPeekRefs] = React.useState<{
        open: boolean;
        symbol: string;
        anchor: { top: number; left: number };
        /** Semantic (LSP) hits — when set, the popup shows these
         *  verbatim and skips its full-text-search fetch. */
        hitsOverride?: ReferenceHit[];
        /** "References (go)"-style header per the file's language. */
        titleOverride?: string;
    }>({open: false, symbol: "", anchor: {top: 0, left: 0}});

    /** Jump the viewer to a 1-based line — the popup's same-file rows
     *  (edit mode selects the line; view mode scrolls the rendered code
     *  body to it). Cross-file rows go through praxam:open-reference
     *  (the page's guarded file switch — see jumpPeekReference). */
    const jumpViewerLine = React.useCallback((line: number) => {
        const scrollEl = mdBodyScrollRef.current;
        if (!scrollEl) return;
        if (editMode) {
            const ta = editTextareaRef.current;
            if (!ta) return;
            // Select the target line's text (lineStartOffset is the
            // shared caret-insert helper) and scroll it into view —
            // the find bar's gotoFindMatch edit-mode behavior.
            const start = lineStartOffset(editContent, line);
            const lineEnd = editContent.indexOf("\n", start);
            ta.focus();
            ta.setSelectionRange(start, lineEnd === -1 ? editContent.length : lineEnd);
            ta.scrollTop = Math.max(0, (line - 1) * EDIT_LINE_H - 80);
            return;
        }
        // View mode — scroll the rendered code body (its first <pre>)
        // so the line lands a third of the pane from the top.
        const pre = scrollEl.querySelector("pre");
        if (!pre) return;
        const preRect = pre.getBoundingClientRect();
        const hostRect = scrollEl.getBoundingClientRect();
        const lh = parseFloat(getComputedStyle(pre).lineHeight) || 21;
        const y = preRect.top - hostRect.top + scrollEl.scrollTop + (line - 1) * lh;
        scrollEl.scrollTo({top: Math.max(0, y - scrollEl.clientHeight / 3), behavior: "smooth"});
    }, [editMode, editContent]);

    /** A popup row was clicked — same-file rows jump in place, others
     *  hand off to the page via praxam:open-reference (the same event
     *  the Python editor's popup dispatches). */
    const jumpPeekReference = React.useCallback(
        (hit: ReferenceHit) => {
            if (hitIsCurrentFile(hit, {folderSlug, fileSlug})) {
                jumpViewerLine(hit.line);
            } else {
                dispatchOpenReference(hit);
            }
        },
        [folderSlug, fileSlug, jumpViewerLine]
    );

    /** The popup anchor for a caret position — the DOM selection's
     *  rect in view mode, the completion popup's line/col geometry in
     *  edit mode; both converted into the body wrapper's coordinate
     *  space (the popup mounts absolutely inside it below). */
    const peekAnchorForCaret = React.useCallback(
        (position: { line: number; col: number } | null): { top: number; left: number } => {
            const host = mdBodyScrollRef.current;
            const hostRect = host?.getBoundingClientRect();
            if (!host || !hostRect) return {top: 16, left: 16};
            if (!editMode) {
                // View mode — anchor just below the DOM selection.
                const sel = window.getSelection();
                if (sel && sel.rangeCount > 0) {
                    const r = sel.getRangeAt(0).getBoundingClientRect();
                    if (r.width > 0 || r.height > 0) {
                        return {top: r.bottom - hostRect.top + 4, left: Math.max(8, r.left - hostRect.left)};
                    }
                }
                return {top: 16, left: 16};
            }
            // Edit mode — the textarea caret's line/col math (16px
            // padding + line boxes; the same geometry the completion
            // popup anchors with, minus the textarea's own scroll).
            const ta = editTextareaRef.current;
            if (!ta || !position) return {top: 16, left: 16};
            const taRect = ta.getBoundingClientRect();
            const lineText = editContent.split("\n")[position.line - 1] ?? "";
            let top = taRect.top - hostRect.top + 16 + position.line * EDIT_LINE_H + 4 - ta.scrollTop;
            let left = Math.max(
                8,
                taRect.left - hostRect.left + 16 + pixelXOfColumn(lineText, position.col - 1, EDIT_TAB_SIZE, editCharWidth) - ta.scrollLeft
            );
            // Keep the popup inside the visible body area (the card clips).
            const visibleH = host.clientHeight || 600;
            top = Math.max(8, Math.min(top, Math.max(8, visibleH - 300)));
            left = Math.min(left, 480);
            return {top, left};
        },
        [editMode, editContent, editCharWidth]
    );

    /** Open the peek-references popup for the symbol at the caret /
     *  selection, LSP-FIRST: the generic sidecar's semantic references
     *  (gopls / tsserver / rust-analyzer via /api/lsp/references) fill
     *  the popup directly (hitsOverride); the popup's own
     *  full-text-search fetch remains the fallback. Silent no-op with
     *  no symbol (⌥F7's guard). */
    const openPeekReferences = React.useCallback(async () => {
        const symbol = getSelectedSymbol();
        if (!symbol) return;
        // The buffer the LSP should analyze (the edit buffer while editing).
        const buffer = editMode ? editContent : content;
        // The caret / selection position in the 1-based wire form.
        let position: { line: number; col: number } | null = null;
        if (editMode) {
            const ta = editTextareaRef.current;
            if (ta) position = lineColAtOffset(editContent, ta.selectionStart);
        } else {
            const domOffset = viewSelectionOffset(content);
            if (domOffset !== null) position = lineColAtOffset(content, domOffset);
        }
        // The popup anchor at the caret's DOM position.
        const anchor = peekAnchorForCaret(position);
        // The per-server toggles gate the LSP ask client-side
        // (the same gate use-pyright-lsp applies) and name the title.
        const lspOff = lspOffFromSettings(loadSettings()).lspOff;
        const language = lspLanguageForFile(fileName, togglesFromLspOff(lspOff));
        // Semantic references when the sidecar answers; [] otherwise.
        const hits = language && position
            ? await fetchViewerReferences({
                folder: folderSlug,
                file: fileSlug,
                content: buffer,
                line: position.line,
                col: position.col,
                lspOff,
            })
            : [];
        setPeekRefs({
            open: true,
            symbol,
            anchor,
            hitsOverride: hits.length > 0 ? hits : undefined,
            titleOverride: language ? `References (${language})` : undefined,
        });
    }, [editMode, editContent, content, fileName, folderSlug, fileSlug, getSelectedSymbol, peekAnchorForCaret, setPeekRefs]);

    /* Markdown component overrides moved to MarkdownGithub
   *  (components/markdown-github.tsx) — GitHub-grade tables, inline
   *  code chips, alerts + the wavy spell marks are all rendered there
   *  for the classic preview AND the studio preview. */

    /* The old standalone header spellChip was FOLDED into the union
   *  bar's stats chip (unionStatsChip — "N Ln · M misspelled words",
   *  the Python editor's exact chip design) during the single-bar
   *  unification. */

    // ─── Insert-block (edit mode) ──────────────────────────────────
    // Same feature as the CodeViewer's, for non-Python files: the
    // available blocks depend on the file name (markdown / gitignore /
    // txt / json / yaml / toml / csv — see code-templates).
    const insertBlocks = React.useMemo(() => blocksForFile(fileName), [fileName]);

    /**.sql DDL → tables/relations for the
     *  graphical schema view (same ER diagram as the SQLite workbench). */
    const sqlSchema = React.useMemo(
        () => (fileKind === "sql" ? parseSqlSchema(content) : null),
        [fileKind, content]
    );
    const insertBlockAtCaret = React.useCallback((template: string) => {
        const ta = editTextareaRef.current;
        if (!ta || !editMode) return;
        const styles = getNamingStyles(loadSettings());
        const rendered = renderTemplate(template, styles);
        const {newContent, caretPos} = spliceTemplate(
            ta.value,
            ta.selectionStart,
            ta.selectionEnd,
            rendered
        );
        handleEditChange(newContent);
        restoreEditCaret(caretPos, newContent);
    }, [editMode, handleEditChange, restoreEditCaret]);

    /** Edit-mode context-menu undo/redo. Both pop the SNAPSHOT stacks;
     *    when a stack is empty the action is a NO-OP — the deprecated
     *    execCommand fallback is GONE (the native queue remembers states
     *    from before the snapshot stack was reset, so it "restored"
     *    ancient content — the same class of bug as the dead Ctrl+Z
     *    fallthrough fixed in the keydown handler). */
    const editContextUndo = React.useCallback(() => {
        const ta = editTextareaRef.current;
        if (!ta) return;
        ta.focus();
        if (undoHistoryRef.current.canUndo()) {
            popFmtUndo();
        }
    }, [popFmtUndo]);
    const editContextRedo = React.useCallback(() => {
        const ta = editTextareaRef.current;
        if (!ta) return;
        ta.focus();
        if (undoHistoryRef.current.canRedo()) {
            popFmtRedo();
        }
    }, [popFmtRedo]);
    const editContextCut = React.useCallback(() => {
        const ta = editTextareaRef.current;
        if (!ta) return;
        ta.focus();
        document.execCommand("cut");
    }, []);
    const editContextCopy = React.useCallback(() => {
        const ta = editTextareaRef.current;
        if (!ta) return;
        ta.focus();
        document.execCommand("copy");
    }, []);
    const editContextPaste = React.useCallback(async () => {
        const ta = editTextareaRef.current;
        if (!ta) return;
        ta.focus();
        try {
            const text = await navigator.clipboard.readText();
            if (text) {
                const start = ta.selectionStart;
                const end = ta.selectionEnd;
                const newContent = ta.value.slice(0, start) + text + ta.value.slice(end);
                handleEditChange(newContent);
                restoreEditCaret(start + text.length, newContent);
            }
        } catch {
            /* clipboard permission denied */
        }
    }, [handleEditChange, restoreEditCaret]);

    // ─── more edit-menu options (other-IDE parity) ──────────
    /** Select the whole buffer (Ctrl+A without leaving the menu open). */
    const editContextSelectAll = React.useCallback(() => {
        const ta = editTextareaRef.current;
        if (!ta) return;
        ta.focus();
        ta.select();
    }, []);

    /** Run a generic LINE operation (lib/line-ops) on the textarea's
     *  selection — the same utilities the Python editor's Edit ▸
     *  Lines submenu has (toggle comment / duplicate / move / delete /
     *  join / sort / unique / reverse / shuffle / trim), so every
     *  language's editor menu is option-for-option identical. */
    const runLineOp = React.useCallback(
        (op: "comment" | "duplicate" | "up" | "down" | "delete" | "join" | "sort" | "unique" | "reverse" | "shuffle" | "trim") => {
            const ta = editTextareaRef.current;
            if (!ta) return;
            const sel = {start: ta.selectionStart, end: ta.selectionEnd};
            const src = ta.value;
            let result: { text: string; start: number; end: number } | null = null;
            if (op === "trim") {
                const t = trimTrailingWhitespaceAll(src);
                if (t !== src) {
                    handleEditChange(t);
                    restoreEditSelection(Math.min(sel.start, t.length), Math.min(sel.end, t.length), t);
                }
                return;
            }
            if (op === "comment") {
                const token = commentTokenFor(fileKind);
                if (!token) {
                    toast({
                        title: "No line comments",
                        description: `${fileKind} files have no line-comment syntax to toggle.`,
                        variant: "destructive"
                    });
                    return;
                }
                result = toggleComment(src, sel, token);
            } else if (op === "duplicate") result = duplicateLines(src, sel);
            else if (op === "up") result = moveLines(src, sel, -1);
            else if (op === "down") result = moveLines(src, sel, 1);
            else if (op === "delete") result = deleteLines(src, sel);
            else if (op === "join") result = joinLines(src, sel);
            else result = reorderLines(src, sel, op);
            if (!result || result.text === src) return;
            handleEditChange(result.text);
            restoreEditSelection(result.start, result.end, result.text);
        },
        [fileKind, handleEditChange, toast, restoreEditSelection]
    );

    /** Convert the selection (or the word at the caret) to a chosen case
     *  style — UPPER / lower / Title / camelCase / PascalCase /
     *  snake_case / kebab-case / CONSTANT_CASE. Mirrors the CodeViewer's
     *  convertCaseFn so both editors feel identical. */
    const editContextCase = React.useCallback(
        (
            kind:
                | "upper"
                | "lower"
                | "title"
                | "camel"
                | "pascal"
                | "snake"
                | "kebab"
                | "constant"
        ) => {
            const ta = editTextareaRef.current;
            if (!ta) return;
            const src = ta.value;
            // Selection, or the word around the caret.
            let start = ta.selectionStart;
            let end = ta.selectionEnd;
            if (start === end) {
                const wordChars = /[\w$]/;
                while (start > 0 && wordChars.test(src[start - 1])) start--;
                while (end < src.length && wordChars.test(src[end])) end++;
                if (start === end) return;
            }
            const text = src.slice(start, end);
            let converted: string;
            if (kind === "upper") converted = text.toUpperCase();
            else if (kind === "lower") converted = text.toLowerCase();
            else if (
                kind === "camel" ||
                kind === "pascal" ||
                kind === "snake" ||
                kind === "kebab" ||
                kind === "constant"
            ) {
                const words = text
                    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
                    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1 $2")
                    .split(/[\s_\-.]+/)
                    .filter(Boolean);
                if (words.length === 0) return;
                if (kind === "snake") converted = words.join("_").toLowerCase();
                else if (kind === "kebab") converted = words.join("-").toLowerCase();
                else if (kind === "constant") converted = words.join("_").toUpperCase();
                else if (kind === "pascal")
                    converted = words.map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()).join("");
                else
                    converted = words
                        .map((w, i) =>
                            i === 0 ? w.toLowerCase() : w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
                        )
                        .join("");
            } else {
                converted = text.replace(/\p{L}[\p{L}\p{Nd}_]*/gu, (w) =>
                    w.charAt(0).toUpperCase() + w.slice(1).toLowerCase()
                );
            }
            if (converted === text) return;
            const next = src.slice(0, start) + converted + src.slice(end);
            handleEditChange(next);
            restoreEditSelection(start, start + converted.length, next);
        },
        [handleEditChange, restoreEditSelection]
    );

    // ─── LIVE COLLAB — outbound edits + inbound peer buffers ──────
    // The Python editor always broadcast through the page; NON-Python
    // files never did, so a host watching a guest edit a .txt / .c / .md
    // file saw nothing but the mouse pointer. Two halves:
    // Cleanup the auto-save timer.
    React.useEffect(() => {
        // Copy the SET reference the cleanup drains — the ref object is
        // stable, so this reads exactly the timers armed at unmount time.
        const revealTimers = pendingRevealTimersRef.current;
        return () => {
            if (autoSaveTimer.current) clearTimeout(autoSaveTimer.current);
            if (pendingFormatTimer.current) clearTimeout(pendingFormatTimer.current);
            if (completionBlurTimer.current) clearTimeout(completionBlurTimer.current);
            for (const handle of revealTimers) clearTimeout(handle);
            revealTimers.clear();
        };
    }, []);

    // ─── Extension/snippet INSERT — the editor.insertText signal ──
    // The Python CodeViewer always consumed the page's insertSnippet
    // signal; NON-Python files (txt / c / md / html / …) never saw it,
    // so every plugin text insert (Say hello, Lorem Ipsum, the snippet
    // palette) died on the page's watchdog with "No editor open" even
    // while a text file was front and center. Same consume contract as
    // the Python editor — with the v0.3.0 insert contract enforced:
    // the text lands AT THE CARET, never a blind end-of-file append.
    // The caret is resolved in tiers: the LIVE textarea (edit mode —
    // replaces any selection like a paste), then the DOM selection
    // mapped through the rendered code body (view mode — validated
    // against the buffer), and only when NO caret is knowable does the
    // documented end-of-buffer landing apply (the text must always
    // land somewhere findable). The nonce is recorded so a later
    // content change never re-fires the insert.
    const lastAppliedSnippetNonceRef = React.useRef(0);
    const onSnippetConsumedRef = React.useRef<(() => void) | undefined>(undefined);
    React.useEffect(() => {
        onSnippetConsumedRef.current = onSnippetConsumed;
    }, [onSnippetConsumed]);
    React.useEffect(() => {
        if (!insertSnippet || insertSnippet.nonce === 0) return;
        if (insertSnippet.nonce === lastAppliedSnippetNonceRef.current) return;
        // Only an EDITABLE text kind can receive text: binary and media
        // kinds do NOT consume the signal, so the page's watchdog keeps
        // its chance to explain what to open instead. A read-only LOCKED
        // file never consumes it either — the insert switches the file to
        // edit mode and would write a locked buffer to disk.
        if (!EDITABLE_TEXT_KINDS.includes(fileKind) || locked) return;
        lastAppliedSnippetNonceRef.current = insertSnippet.nonce;
        // Resolve the caret against the buffer that will receive the
        // text — the live edit buffer in edit mode, the disk content in
        // view mode.
        const ta = editTextareaRef.current;
        const buffer = editMode ? editContentRef.current : content;
        let caretStart: number;
        let caretEnd: number;
        let landedAtCaret = false;
        if (editMode && ta) {
            // Edit mode — the textarea's own caret (a selection is
            // replaced, paste semantics — the clipboard-insert pattern).
            caretStart = clampOffset(buffer, ta.selectionStart);
            caretEnd = clampOffset(buffer, ta.selectionEnd);
            landedAtCaret = true;
        } else {
            // View mode — map the DOM selection through the rendered
            // code body when it mirrors the buffer; otherwise the
            // end-of-buffer landing keeps the insert findable.
            const domOffset = viewSelectionOffset(buffer);
            if (domOffset !== null) {
                caretStart = domOffset;
                caretEnd = domOffset;
                landedAtCaret = true;
            } else {
                const sep = buffer && !buffer.endsWith("\n") ? "\n\n" : "\n";
                caretStart = buffer.length + sep.length;
                caretEnd = caretStart;
            }
        }
        // Build the next buffer: a caret splice when the caret was
        // knowable, the legacy separator append otherwise.
        const next = landedAtCaret
            ? spliceAtOffset(buffer, caretStart, caretEnd, insertSnippet.content)
            : buffer + (buffer && !buffer.endsWith("\n") ? "\n\n" : "\n") + insertSnippet.content + "\n";
        if (editMode) {
            // handleEditChange records the ONE undo group (Ctrl+Z
            // reverts the insert) and routes autosave + collab through
            // the normal edit path.
            handleEditChange(next);
        } else {
            // Enter the editor WITH the inserted buffer (startEdit's
            // seeding + the edit flow — the original text sits under
            // the undo group the change records).
            editContentRef.current = buffer;
            setEditContent(buffer);
            setEditMode(true);
            handleEditChange(next);
        }
        // The caret lands AFTER the inserted text so typing continues
        // from there (the stale-guarded restore the clipboard paste
        // uses).
        restoreEditCaret(caretStart + insertSnippet.content.length, next);
        // Consume the signal so it can never fire again.
        onSnippetConsumedRef.current?.();
    }, [insertSnippet, content, fileKind, editMode, handleEditChange, restoreEditCaret, locked]);

    // ─── Renderers ──────────────────────────────────────────────────
    const startEdit = () => {
        // Sync the buffer ref so the FIRST edit's undo snapshot holds the
        // disk text even if React has not committed the seed yet (a
        // render-lagged ref made the first Ctrl+Z pop back to "").
        localEditDirtyRef.current = false; // fresh buffer entry — remote applies may resume
        editContentRef.current = content;
        setEditContent(content);
        setEditMode(true);
        // SESSION UNDO RESTORE — a reload used to lose every undo stack
        // ("undo history is in-memory only"); re-hydrate the persisted
        // per-file timeline when the disk copy still matches its stamp.
        // The sessionStorage copy is the fast path (same tab, read
        // synchronously); when it is GONE (restored session, new tab,
        // quota hit) the IndexedDB mirror hydrates instead — the guarded
        // async fallback below.
        try {
            const undoKey = `praxam.undo-file.${folderSlug}.${fileSlug}`;
            const storedRaw = window.sessionStorage.getItem(undoKey);
            if (storedRaw) {
                const stored = JSON.parse(storedRaw) as {code?: string; timeline?: {undo?: unknown; redo?: unknown}};
                if (stored && typeof stored.code === "string" && stored.timeline) {
                    undoHistoryRef.current.restore(stored.timeline, stored.code, content);
                }
            } else {
                // INDEXEDDB FALLBACK — the tab-local copy is gone but the
                // mirror survived; hydrate from it. The read is async, so
                // the apply is GUARDED against the races a late payload
                // could otherwise cause: only the SAME file, a buffer
                // still pristine (nothing typed, edit mode not left) and
                // a still-empty history (no edit landed meanwhile) accept
                // the restore — anything else keeps the live state and
                // drops the payload.
                void IdbGet(undoKey)
                    .then((idbRaw) => {
                        if (!idbRaw) return;
                        try {
                            const stored = JSON.parse(idbRaw) as {code?: string; timeline?: {undo?: unknown; redo?: unknown}};
                            if (!stored || typeof stored.code !== "string" || !stored.timeline) return;
                            if (contentForUrlRef.current !== fileUrl) return;
                            if (editContentRef.current !== content || editContentRef.current === "") return;
                            if (undoHistoryRef.current.canUndo() || undoHistoryRef.current.canRedo()) return;
                            undoHistoryRef.current.restore(stored.timeline, stored.code, content);
                        } catch {
                            /* parse errors — a fresh history is fine */
                        }
                    })
                    .catch(() => {
                        /* IndexedDB unavailable — a fresh history is fine */
                    });
            }
        } catch {
            /* quota / parse errors — a fresh history is fine */
        }
    };
    const cancelEdit = () => {
        // remaining-issues round — the GUARD: leaving edit mode
        // with a DIRTY buffer asks first (the IDE-styled AlertDialog,
        // the same flow the Python editor uses) instead of silently
        // discarding. Every exit path funnels through here: the View
        // segment button, the toolbar Cancel button, and the
        // "Switch To View Mode" context-menu row. A save — auto or
        // manual — refreshed `content` (the autosave now mirrors the
        // saved text into it), so this only prompts when edits would
        // REALLY be lost; entering and leaving without edits never
        // prompts (the seeded buffer equals disk).
        if (editMode && editContent !== "" && editContent !== content) {
            void confirmEditGuard({
                fromFile: fileName,
                toWhat: "view mode",
                action: "Switching to view mode"
            }).then((ok) => {
                if (ok) performCancelEdit();
            });
            return;
        }
        performCancelEdit();
    };
    /** The confirmed (or nothing-to-lose) discard — the old cancelEdit
     *  body, unchanged. */
    const performCancelEdit = () => {
        localEditDirtyRef.current = false; // the buffer is gone — remote applies resume on the next entry
        setEditMode(false);
        editContentRef.current = "";
        setEditContent("");
        // Leaving the editor drops the whole edit history with the buffer
        // (Cancel discards the changes; re-entering starts a fresh stack).
        undoHistoryRef.current.reset();
        fmtPreEditSelRef.current = null;
        if (autoSaveTimer.current) {
            clearTimeout(autoSaveTimer.current);
            autoSaveTimer.current = null;
        }
        // A view-mode format whose switch-then-apply pause is still running
        // must NOT land after the discard — the formatted text would
        // resurrect the buffer the user just threw away (and re-arm the
        // autosave that writes it).
        if (pendingFormatTimer.current) {
            clearTimeout(pendingFormatTimer.current);
            pendingFormatTimer.current = null;
        }
    };

    /** Download the open file as-is from its served URL. */
    const downloadFile = () => {
        if (!fileUrl) return;
        const a = document.createElement("a");
        a.href = fileUrl;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
    };

    // ─── Auto-format / Auto-indent for every
    // formattable kind — valid in BOTH modes. Edit mode: applies to the
    // current buffer (undoable, saved like any edit). View mode: formats
    // the disk text and writes it back through onSaveEdit, then refreshes
    // the view. Reachable from the right-click menus (view AND edit) and
    // the menubar's Edit ▸ items (via the praxam:file-viewer-format
    // window event). the per-language routing lives in the
    // shared formatSource core (see above) — this is just the I/O shell.
    //
    // indent also when applied during the view mode; or simply onces
    // clicked, switch to the edit mode and apply that"): VIEW mode no
    // longer writes to disk directly — the click SEEDS THE EDITOR with
    // the formatted text (a snapshot of the pre-format buffer goes on
    // the undo stack first), so Ctrl+Z pops straight back and Save
    // (⌘S / autosave) is the single write path. The studio buffer stays
    // in sync (markdown seed-on-switch already reads the new content).
    const runFormatter = React.useCallback(
        async (mode: "format" | "indent") => {
            if (locked) return;
            if (editMode) {
                const out = formatSource(mode, editContent);
                if (out === editContent) {
                    toast({title: mode === "format" ? "Already formatted" : "Already indented", description: fileName});
                    return;
                }
                // Pre-rewrite view state — the caret's LINE and the
                // textarea's own scrollTop are re-pinned after the write
                // (the sealed value write parks the caret at the END and
                // scrolls it into view — "it goes to the last line").
                const ta = editTextareaRef.current;
                const caretLineNow = ta
                    ? editContent.slice(0, ta.selectionStart).split("\n").length
                    : 1;
                const scrollTopNow = ta ? ta.scrollTop : 0;
                // A format is ALWAYS its own undo group — zero the
                // coalescing window so handleEditChange snapshots the
                // pre-format buffer even right after a typing burst
                // (Ctrl+Z pops straight back; programmatic value writes
                // kill the browser's native undo stack, which is why
                // format undo was dead).
                undoHistoryRef.current.breakCoalescing();
                handleEditChange(out);
                preserveViewAfterEdit(caretLineNow, scrollTopNow, out);
                // Plan 1d — the buffer changed shape in one shot; the wavy
                // underlines re-check NOW, not after the debounce.
                spellRecheckAfter(out);
                toast({
                    title: mode === "format" ? "Formatted (unsaved edit) — Ctrl+Z undoes" : "Re-indented (unsaved edit) — Ctrl+Z undoes",
                    description: "Save (⌘S) or keep editing — the buffer holds the formatted text.",
                    variant: "success"
                });
                return;
            }
            const out = formatSource(mode, content);
            if (out === content) {
                toast({
                    title: mode === "format" ? "Already formatted" : "Already indented",
                    description: `${fileName} needs no changes.`
                });
                return;
            }
            // VIEW mode → switch to the EDITOR with the formatted
            // text loaded (see the comment above). Files the viewer cannot
            // save keep the old disk-write escape hatch so the action never
            // no-ops silently. For MARKDOWN the editor is the STUDIO — the
            // formatted text lands in its buffer.
            if (onSaveEdit) {
                // Seed the buffer with the ORIGINAL disk text and SYNC the
                // buffer ref — the undo entry the apply-time
                // handleEditChange pushes must hold the ORIGINAL text, not
                // the previous file's buffer the ref still carried (often
                // ""), so Ctrl+Z pops back to the pre-format file.
                editContentRef.current = content;
                setEditContent(content);
                setEditMode(true);
                // the switch-then-wait-then-apply ordering (user
                // request): the editor MOUNTS first, the formatted text lands
                // after the configured pause (Settings → Formatting, default
                // 10 ms — long enough to render the mounted editor as a
                // distinct frame, short enough to feel instant). A pending
                // timer is dropped if the user switches files mid-wait (the
                // file-change effect clears pendingFormatTimerRef) so a slow
                // configured delay can never write the formatted text into
                // the NEXT file's buffer.
                if (formatSwitchDelayMs > 0) {
                    if (pendingFormatTimer.current) clearTimeout(pendingFormatTimer.current);
                    pendingFormatTimer.current = setTimeout(() => {
                        pendingFormatTimer.current = null;
                        handleEditChange(out);
                        preserveViewAfterEdit(1, 0, out);
                        spellRecheckAfter(out);
                    }, formatSwitchDelayMs);
                } else {
                    handleEditChange(out);
                    preserveViewAfterEdit(1, 0, out);
                    spellRecheckAfter(out);
                }
                toast({
                    title: mode === "format" ? "Formatted in the editor — Ctrl+Z undoes" : "Re-indented in the editor — Ctrl+Z undoes",
                    description:
                        fileKind === "markdown"
                            ? "Switched to the studio with the formatted text — Save (⌘S) writes it to disk."
                            : "Switched to edit mode with the formatted text — Save (⌘S) writes it to disk.",
                    variant: "success",
                });
                return;
            }
            toast({
                title: "Cannot format",
                description: "This file cannot be edited or saved from the viewer.",
                variant: "destructive"
            });
        },
        [locked, fileKind, editMode, editContent, content, fileName, onSaveEdit, handleEditChange, toast, formatSource, formatSwitchDelayMs, spellRecheckAfter, preserveViewAfterEdit]
    );

    // Menubar Edit ▸ “Format document” / “Auto-indent file” routes here
    // for the open Markdown / HTML file (Python keeps its own editor
    // path; other kinds are disabled in the menubar).
    React.useEffect(() => {
        const onFormatRequest = (e: Event) => {
            const mode = (e as CustomEvent<{ mode?: "format" | "indent" }>).detail?.mode ?? "format";
            void runFormatter(mode);
        };
        window.addEventListener("praxam:file-viewer-format", onFormatRequest);
        return () => window.removeEventListener("praxam:file-viewer-format", onFormatRequest);
    }, [runFormatter]);

    // Menubar Edit ▸ “Undo” / “Redo” route here for every NON-Python
    // kind (the items used to be hard-gated to the Python
    // editor, so the FileViewer's edit mode had NO menu undo at all —
    // Ctrl+Z worked but the menu was disabled). The page dispatches
    // these when the selected file is not Python; the pops no-op
    // quietly when the history is empty or the editor is closed.
    React.useEffect(() => {
        const onUndoRequest = () => {
            if (editMode && undoHistoryRef.current.canUndo()) popFmtUndo();
        };
        const onRedoRequest = () => {
            if (editMode && undoHistoryRef.current.canRedo()) popFmtRedo();
        };
        window.addEventListener("praxam:file-viewer-undo", onUndoRequest);
        window.addEventListener("praxam:file-viewer-redo", onRedoRequest);
        return () => {
            window.removeEventListener("praxam:file-viewer-undo", onUndoRequest);
            window.removeEventListener("praxam:file-viewer-redo", onRedoRequest);
        };
    }, [editMode, popFmtUndo, popFmtRedo]);

    // Header — common to every kind. Sticky so it stays visible when
    // the body scrolls (matches the CodeViewer's sticky header).
    // RESPONSIVE (the small-screen report): the header is now a
    // WRAPPING flex — the filename block keeps min-w-0 (it truncates
    // first), and the ACTIONS cluster wraps onto the rows below it
    // (filename first, actions after — never above, never clipped
    // beyond the viewport). The old single no-wrap row overflowed the
    // pane by up to ~180px at 800px-wide windows, pushing the zoom and
    // View/Edit controls off-screen.
    const renderHeader = (extraActions?: React.ReactNode) => (
        <div
            className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 px-4 py-3 border-b bg-muted/30 sticky top-0 z-20 backdrop-blur supports-[backdrop-filter]:bg-muted/60">
            <div className="flex items-center gap-2 min-w-0">
                {/* ── SQLITE HEADER — the name, icon and subtitle from the
             *  database card's old (second) header row now live HERE,
             *  in the one shared header: the Database glyph, the file
             *  name and the "SQLite database — N tables, M views, K
             *  relations, ~R rows" summary the card reports up
             *  (dbMeta). No more two stacked name/subtitle bands. */}
                {fileKind === "sqlite" ? (
                    <>
                        <Database className="size-4 shrink-0 text-emerald-500" aria-hidden="true"/>
                        <div className="min-w-0">
                            <p className="text-sm font-medium truncate text-foreground" title={fileName}>{fileName}</p>
                            <p className="text-[10px] text-muted-foreground">
                                {dbMeta && dbMeta.ready
                                    ? `SQLite database — ${dbMeta.tableCount} table${dbMeta.tableCount === 1 ? "" : "s"}${
                                        dbMeta.viewCount ? `, ${dbMeta.viewCount} view${dbMeta.viewCount === 1 ? "" : "s"}` : ""
                                    }, ${dbMeta.fkCount} relation${dbMeta.fkCount === 1 ? "" : "s"}, ~${dbMeta.totalRows.toLocaleString()} rows`
                                    : "SQLite database"}
                            </p>
                        </div>
                    </>
                ) : (
                    <>
                        <FileWarning className="size-4 shrink-0 text-cyan-500"/>
                        <div className="min-w-0">
                            <p className="text-sm font-medium truncate text-foreground" title={fileName}>{fileName}</p>
                            <p className="text-[10px] uppercase tracking-wider text-muted-foreground">{fileKind} file</p>
                        </div>
                    </>
                )}
            </div>
            <div className="flex flex-wrap items-center gap-1.5 justify-end min-w-0">
                {extraActions}
                <Button variant="ghost" size="sm" onClick={downloadFile} className="h-8 gap-1.5 text-xs"
                        aria-label="Download File" title="Download File">
                    <Download className="size-3.5"/><span className="hidden sm:inline">Download</span>
                </Button>
            </div>
        </div>
    );

    // Body — kind-specific.
    const renderBody = () => {
        // Skeleton loading — KIND-AWARE: the placeholder mimics the shape
        // of the content that's about to land (table / document / code /
        // media / page) so the transition feels natural and the layout
        // doesn't jump when the real content arrives.
        // ARCHIVES are exempt from this gate: their branch mounts
        // ArchiveTools IMMEDIATELY (chunk download + listing fetch start
        // behind the branch's OWN full-cover skeleton overlay — the
        // MediaStage below), and the overlay clears only when the listing
        // is parsed. Gating here would keep ArchiveTools unmounted behind
        // a timer — the old "skeleton vanishes, chunk still streaming,
        // blank pane" bug.
        if (loading || (contentLoading && !isArchiveFileName(fileName))) {
            // every skeleton is VERTICALLY centered
            // in the viewer pane — previously the placeholder sat at the top
            // of a tall scroll container, which read as "nothing is
            // happening". Media kinds (image/video/audio/pdf below) center
            // on BOTH axes inside their own overlays.
            return (
                <div className="h-full min-h-[320px] flex flex-col items-center justify-center py-6">
                    <FileSkeleton fileKind={fileKind} fileName={fileName}/>
                </div>
            );
        }
        if (fetchError) {
            return (
                <div className="px-4 py-8 text-xs text-destructive">
                    Could not load file: {fetchError}
                </div>
            );
        }

        // Editable text kinds. HTML joined the editable set —
        // view mode keeps the sandboxed iframe preview; edit mode gives
        // the textarea + a live-preview split (below).
        const editableKind = EDITABLE_TEXT_KINDS.includes(fileKind);
        if (editableKind) {
            // Edit mode.
            if (editMode) {
                // MARKDOWN — the EDIT side is the STUDIO (split editor +
                // live preview + outline). It renders here, BEFORE the
                // generic textarea path, so markdown never falls through to
                // the plain editor.
                if (fileKind === "markdown" && onSaveEdit && !locked) {
                    return (
                        <MarkdownStudio
                            content={editContent !== "" ? editContent : content}
                            onChange={handleEditChange}
                            fontScale={zoom}
                            spellWords={spellWordSet}
                            onIgnoreSpell={ignoreSpellWord}
                            onReplaceSpell={replaceStudioSpellWord}
                            onUndo={() => {
                                if (!undoHistoryRef.current.canUndo()) return false;
                                popFmtUndo();
                                return true;
                            }}
                            onRedo={() => {
                                if (!undoHistoryRef.current.canRedo()) return false;
                                popFmtRedo();
                                return true;
                            }}
                            onFormat={() => void runFormatter("format")}
                            renderPreview={(text) => (
                                <div
                                    className={cn(
                                        // the configurable reading column (Settings ▸
                                        // Formatting ▸ Markdown) — same rule as the classic
                                        // preview so the studio side reads identically.
                                        mdPreviewWidth === "full"
                                            ? "max-w-full"
                                            : mdPreviewWidth === "wide"
                                                ? "max-w-[56rem] mx-auto"
                                                : mdPreviewWidth === "narrow"
                                                    ? "max-w-[42rem] mx-auto"
                                                    : "max-w-[48rem] mx-auto"
                                    )}
                                >
                                    {/* front matter renders as a metadata card in
                      the studio preview too (not a wall of --- that
                      overlaps the body). */}
                                    <FrontMatterCard text={text}/>
                                    {/* GitHub-grade rendering (tables, inline-code chips,
alerts, task lists) with the live spell marks. */}
                                    <MarkdownGithub
                                        spellWords={spellWordSet.size > 0 ? spellWordSet : undefined}
                                        onIgnoreSpell={spellWordSet.size > 0 ? ignoreSpellWord : undefined}
                                        onReplaceSpell={replaceStudioSpellWord}
                                    >
                                        {splitFrontMatter(text).body}
                                    </MarkdownGithub>
                                </div>
                            )}
                        />
                    );
                }
                // the ContextMenu wrappers moved OUT to the body
                // wrapper in the final return — the trigger now covers the
                // whole body (incl. the white area below a short file), and
                // the menu body is chosen by mode there. This div just fills
                // the scroll area so the textarea grows to the viewport
                // height (min 400px) with the save footer pinned below.
                return (
                    <div
                        className={cn(
                            "relative flex flex-col min-h-full",
                            fileKind === "html" && htmlLayout === "split" && "lg:grid lg:grid-cols-2",
                            fileKind === "html" && htmlLayout === "preview" && "grid place-items-center bg-muted/20"
                        )}
                        style={{minHeight: "100%"}}
                    >
                        {/* the spell overlay mirrors the
                textarea's metrics — misspelled words get the wavy
                underline INSIDE the editor (read view already had
                them), clickable to add to the dictionary. */}
                        <div
                            className={cn(
                                "relative flex flex-col flex-1 min-h-[400px]",
                                fileKind === "html" && htmlLayout === "split" && "lg:border-r border-border"
                            )}
                        >
                            <div className="flex min-h-0 flex-1">
                                {/* ── the LINE-NUMBER GUTTER (edit mode) — the
                    "spacing and line numbering" design for TOML /
                    JSON / YAML / SQL / every code kind: one number per
                    buffer line, the same font + line-height + top
                    padding as the textarea, its own muted background +
                    hairline border, dedicated paddings on BOTH sides
                    (the number never hugs the code column). Hidden on
                    <sm screens and for wrapping modes (numbers count
                    LOGICAL lines). */}
                                {!htmlWrap && (
                                    <div
                                        aria-hidden="true"
                                        className="hidden md:block shrink-0 select-none border-r bg-muted/20 text-right overflow-hidden"
                                        style={{
                                            fontFamily: "var(--font-jb-mono), monospace",
                                            fontSize: "13px",
                                            lineHeight: "1.625",
                                            padding: "1rem 0.5rem 1rem 0.75rem",
                                            minWidth: `${Math.max(2, String(editContent ? editContent.split("\n").length : 1).length) + 1}em`,
                                            color: isDark ? "#4b5563" : "#9ca3af",
                                        }}
                                    >
                                        {Array.from({length: editContent ? editContent.split("\n").length : 1}, (_, i) => (
                                            <div key={i}>{i + 1}</div>
                                        ))}
                                    </div>
                                )}
                                <div className="relative min-w-0 flex-1">
                                    {/* ── the COLUMN RULER (edit mode) — the same guide the
                  Python editor draws, positioned at 16 px (the p-4
                  left padding) + column × measured char width, in a
                  scroll-synced layer so a horizontally scrolled
                  buffer drags it with the text. */}
                                    {rulerColumn > 0 && (
                                        <div
                                            ref={editRulerLayerRef}
                                            aria-hidden="true"
                                            className="absolute inset-0 overflow-hidden pointer-events-none z-[1]"
                                        >
                  <span
                      ref={editProbeRef}
                      aria-hidden="true"
                      style={{
                          position: "absolute", left: -9999, top: -9999, visibility: "hidden",
                          whiteSpace: "pre", pointerEvents: "none",
                          fontFamily: "var(--font-jb-mono), monospace", fontSize: "13px",
                      }}
                  >
                    {"M".repeat(100)}
                  </span>
                                            <div
                                                style={{
                                                    position: "absolute", top: 0, bottom: 0,
                                                    left: `${16 + rulerColumn * editCharWidth}px`,
                                                    width: `${Math.max(1, Math.min(6, rulerLineWidth))}px`,
                                                    background: isDark ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.09)",
                                                }}
                                            />
                                        </div>
                                    )}
                                    {/* ── the syntax-highlighted BACKDROP (edit mode) ──
                  The textarea above it turns its text transparent, so the
                  Prism colors shine through with pixel-identical metrics
                  (same font / 13px / 1.625 line-height / 1rem padding).
                  PERSISTENT-COLORS PASS: this is now the
                  KEEP-COLOR EditHighlightBackdrop (the Python editor's +
                  the Markdown studio's component) — the old typing
                  hot-window swapped the whole backdrop to a plain <pre>
                  on every keystroke ("the edited line turns black while
                  typing"), which was the flicker report for every
                  NON-Python language. Unchanged lines keep their colored
                  spans on the keystroke frame; the edited region is
                  tokenized synchronously; the worker's debounced refresh
                  lands with identical tokens. Buffers past 40 K chars
                  stay permanently plain (the perf ceiling). Kinds with
                  no grammar (plain text / log) keep the normal opaque
                  textarea. */}
                                    {editBackdropActive && (
                                        <div
                                            ref={editBackdropRef}
                                            aria-hidden="true"
                                            className="absolute inset-0 overflow-hidden pointer-events-none"
                                        >
                                            {editBackdropPlain ? (
                                                <pre
                                                    style={{
                                                        margin: 0,
                                                        background: "transparent",
                                                        color: isDark ? "#abb2bf" : "#383a42",
                                                        fontSize: "13px",
                                                        lineHeight: "1.625",
                                                        padding: "1rem",
                                                        fontFamily: "var(--font-jb-mono), monospace",
                                                        minHeight: "100%",
                                                        height: "auto",
                                                        whiteSpace: htmlWrap ? "pre-wrap" : "pre",
                                                        overflowWrap: htmlWrap ? "anywhere" : "normal",
                                                    } as React.CSSProperties}
                                                >{editContent}</pre>
                                            ) : (
                                                <EditHighlightBackdrop
                                                    code={editContent}
                                                    language={editPrismLanguage}
                                                    rsStyle={srcRsStyle}
                                                    isDark={isDark}
                                                    wordWrap={htmlWrap}
                                                    overflowWrap="anywhere"
                                                    preStyle={{
                                                        margin: 0,
                                                        background: "transparent",
                                                        fontSize: "13px",
                                                        lineHeight: "1.625",
                                                        padding: "1rem",
                                                        fontFamily: "var(--font-jb-mono), monospace",
                                                        minHeight: "100%",
                                                        height: "auto",
                                                    }}
                                                />
                                            )}
                                        </div>
                                    )}
                                    <textarea
                                        ref={editTextareaRef}
                                        // The Smart Paste interceptor scopes on this marker
                                        // (page.tsx) — only code editor textareas are held.
                                        data-smart-paste-scope="code"
                                        value={editContent}
                                        // BEFOREINPUT captures the PRE-edit selection (the
                                        // value is still the OLD one at this moment) — the undo
                                        // snapshot uses it so Ctrl+Z puts the caret back where
                                        // the undone edit group STARTED (the post-edit position
                                        // was one keystroke ahead for every burst, which read as
                                        // "undo jumps my caret to the next line's beginning").
                                        onBeforeInput={(e) => {
                                            // NATIVE-UNDO SEAL: the browser can reach its own
                                            // undo queue through paths the keydown handler never
                                            // sees (OS undo services, touch bar, voice control —
                                            // they surface here as beforeinput inputType
                                            // historyUndo / historyRedo). Those are intercepted
                                            // and routed to the SEQUENCED ENGINE; the native queue
                                            // remembers states from before the engine was reset
                                            // (file switch, edit-mode entry), which is exactly
                                            // the "restores very old content" hallucination.
                                            // DISABLED in browser-native history mode (Edit ▸
                                            // "Praxam-Managed Undo History" off).
                                            const it = (e.nativeEvent as InputEvent).inputType;
                                            if (undoManagedRef.current && (it === "historyUndo" || it === "historyRedo")) {
                                                e.preventDefault();
                                                if (it === "historyUndo") {
                                                    if (undoHistoryRef.current.canUndo()) popFmtUndo();
                                                } else if (undoHistoryRef.current.canRedo()) {
                                                    popFmtRedo();
                                                }
                                                return;
                                            }
                                            const ta = e.currentTarget;
                                            fmtPreEditSelRef.current = {start: ta.selectionStart, end: ta.selectionEnd};
                                        }}
                                        onChange={(e) => {
                                            handleEditChange(e.target.value);
                                        }}
                                        onScroll={syncEditMirrorScroll}
                                        // selection tracking for the occurrence / bracket / extra-caret
                                        // overlays + the completion trigger (bails when unchanged).
                                        onSelect={noteEditSelection}
                                        onKeyUp={noteEditSelection}
                                        onClick={noteEditSelection}
                                        // the IME composition guard — composingRef spans the whole
                                        // composition session (the keydown isComposing flag alone
                                        // misses its start); the completion popup closes the
                                        // instant one begins so it never floats over the
                                        // pre-edit string.
                                        onCompositionStart={() => {
                                            composingRef.current = true;
                                            setCompletion(null);
                                        }}
                                        onCompositionEnd={() => {
                                            composingRef.current = false;
                                        }}
                                        onFocus={() => {
                                            if (completionBlurTimer.current) {
                                                clearTimeout(completionBlurTimer.current);
                                                completionBlurTimer.current = null;
                                            }
                                        }}
                                        onBlur={() => {
                                            // Leaving the editor closes the completion popup on
                                            // a SHORT delay so item clicks
                                            // (mousedown-preventDefault keeps focus) land. (The
                                            // old blur-time undo checkpoint is gone — every edit
                                            // group already snapshots in handleEditChange.)
                                            if (completionBlurTimer.current) clearTimeout(completionBlurTimer.current);
                                            completionBlurTimer.current = setTimeout(() => setCompletion(null), 120);
                                        }}
                                        onKeyDown={(e) => {
                                            // ─── undo/redo over the snapshot stacks ────
                                            //    EVERY content change pushes the previous
                                            //    {content, selection} (see handleEditChange), so
                                            //    the stacks serve Ctrl+Z / Ctrl+Shift+Z / Ctrl+Y.
                                            //    "multiple Ctrl+Z hallucinates" fix:
                                            //    the keystroke is ALWAYS consumed — when a
                                            //    stack runs empty it is a NO-OP. It used to
                                            //    fall through to the browser's NATIVE undo,
                                            //    whose queue remembers states from before the
                                            //    snapshot stack was reset (file switch, edit-
                                            //    mode entry, a format pass) — native undo
                                            //    "restored" ancient content and its input
                                            //    event then pushed GHOST snapshots onto our
                                            //    stack, poisoning every later Ctrl+Z.
                                            if (
                                                (e.ctrlKey || e.metaKey) &&
                                                !e.altKey &&
                                                (e.key === "z" || e.key === "Z")
                                            ) {
                                                // Browser-native history mode (Edit ▸ "Praxam-Managed
                                                // Undo History" off): stand down ENTIRELY — no
                                                // preventDefault, no engine pop; the textarea's
                                                // default Ctrl+Z runs exactly as the browser
                                                // ships it.
                                                if (!undoManagedRef.current) return;
                                                // Dictionary-add undo FIRST — if the last action was
                                                // "Add to project dictionary" and no text was edited
                                                // since, Ctrl+Z removes the word + returns the zigzag.
                                                if (!e.shiftKey && undoDictionaryAdd()) {
                                                    e.preventDefault();
                                                    return;
                                                }
                                                e.preventDefault();
                                                if (e.shiftKey) {
                                                    // Redo is gated on the REDO stack (it used to
                                                    // check the UNDO stack — redo died whenever the
                                                    // undo stack ran empty first).
                                                    if (undoHistoryRef.current.canRedo()) {
                                                        popFmtRedo();
                                                    }
                                                } else if (undoHistoryRef.current.canUndo()) {
                                                    popFmtUndo();
                                                }
                                                return;
                                            }
                                            if ((e.ctrlKey || e.metaKey) && !e.altKey && (e.key === "y" || e.key === "Y")) {
                                                if (!undoManagedRef.current) return;
                                                e.preventDefault();
                                                if (undoHistoryRef.current.canRedo()) {
                                                    popFmtRedo();
                                                }
                                                return;
                                            }
                                            // ─── the offline COMPLETION POPUP keys ──────
                                            //     While the popup is open ↑/↓ move the active
                                            // item, Tab / Enter insert the suffix after the
                                            // typed prefix (Enter must NOT newline while an
                                            //     item is active), Esc closes. Every branch is
                                            //     IME-guarded — the committing Enter of a
                                            //     composition must fall through to the IME.
                                            if (completion && e.nativeEvent.isComposing === false) {
                                                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                                                    if (completion.items.length > 1) {
                                                        e.preventDefault();
                                                        const delta = e.key === "ArrowDown" ? 1 : -1;
                                                        setCompletion((p) =>
                                                            p
                                                                ? {
                                                                    ...p,
                                                                    active:
                                                                        ((p.active + delta) % p.items.length + p.items.length) %
                                                                        p.items.length,
                                                                }
                                                                : p
                                                        );
                                                        return;
                                                    }
                                                } else if (e.key === "Tab" || e.key === "Enter") {
                                                    e.preventDefault();
                                                    insertCompletion(completion.items[completion.active]);
                                                    return;
                                                } else if (e.key === "Escape") {
                                                    e.preventDefault();
                                                    setCompletion(null);
                                                    return;
                                                }
                                            }
                                            // ─── MULTI-CURSOR interception (Ctrl/Cmd+D stacked carets) ──
                                            //     While extra carets are active, plain typing /
                                            //     Enter / Backspace / Delete / Tab apply at EVERY
                                            //     caret via applyToAllCarets; Escape and plain
                                            //     arrows collapse back to the native caret. Runs
                                            //     BEFORE the single-caret paths so they never fire
                                            //     alongside — and IME-guarded like the rest.
                                            if (extraCarets.length > 0 && e.nativeEvent.isComposing === false) {
                                                if (e.key === "Escape") {
                                                    e.preventDefault();
                                                    setExtraCarets([]);
                                                    return;
                                                }
                                                if (
                                                    ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"].includes(e.key) &&
                                                    !e.ctrlKey && !e.metaKey && !e.altKey
                                                ) {
                                                    // navigation is single-caret — drop the extras and
                                                    // let the native move proceed.
                                                    setExtraCarets([]);
                                                    return;
                                                }
                                                const noMods = !e.ctrlKey && !e.metaKey && !e.altKey;
                                                if (noMods && e.key.length === 1) {
                                                    // Typing (shift allowed — uppercase / symbols);
                                                    // openers auto-pair at every caret (same table the
                                                    // single-caret branch uses).
                                                    const opener = !e.shiftKey ? AUTO_PAIR_OPENERS[e.key] : undefined;
                                                    const handled = applyToAllCarets((buf, s, en) => {
                                                        if (s !== en) {
                                                            // replace the selection (auto-pair wraps it)
                                                            return opener !== undefined
                                                                ? {
                                                                    selStart: s,
                                                                    selEnd: en,
                                                                    text: e.key + buf.slice(s, en) + opener,
                                                                    finalCaret: s + 1
                                                                }
                                                                : {
                                                                    selStart: s,
                                                                    selEnd: en,
                                                                    text: e.key,
                                                                    finalCaret: s + 1
                                                                };
                                                        }
                                                        if (opener !== undefined) {
                                                            return {
                                                                selStart: s,
                                                                selEnd: s,
                                                                text: e.key + opener,
                                                                finalCaret: s + 1
                                                            };
                                                        }
                                                        return {
                                                            selStart: s,
                                                            selEnd: en,
                                                            text: e.key,
                                                            finalCaret: s + 1
                                                        };
                                                    });
                                                    if (handled) {
                                                        e.preventDefault();
                                                        return;
                                                    }
                                                }
                                                if (noMods && !e.shiftKey && e.key === "Enter") {
                                                    const handled = applyToAllCarets((buf, s, en) => {
                                                        const indent = enterIndentFor(buf, s);
                                                        return {
                                                            selStart: s,
                                                            selEnd: en,
                                                            text: "\n" + indent,
                                                            finalCaret: s + 1 + indent.length
                                                        };
                                                    });
                                                    if (handled) {
                                                        e.preventDefault();
                                                        return;
                                                    }
                                                }
                                                if (noMods && (e.key === "Backspace" || e.key === "Delete")) {
                                                    const forward = e.key === "Delete";
                                                    const handled = applyToAllCarets((buf, s, en) => {
                                                        if (s !== en) return {
                                                            selStart: s,
                                                            selEnd: en,
                                                            text: "",
                                                            finalCaret: s
                                                        };
                                                        if (forward) {
                                                            if (s >= buf.length) return null;
                                                            return {
                                                                selStart: s,
                                                                selEnd: s + 1,
                                                                text: "",
                                                                finalCaret: s
                                                            };
                                                        }
                                                        if (s === 0) return null;
                                                        return {
                                                            selStart: s - 1,
                                                            selEnd: s,
                                                            text: "",
                                                            finalCaret: s - 1
                                                        };
                                                    });
                                                    if (handled) {
                                                        e.preventDefault();
                                                        return;
                                                    }
                                                }
                                                if (noMods && !e.shiftKey && e.key === "Tab") {
                                                    // one indent unit at every caret (Shift+Tab stays
                                                    // single-caret: the stack collapses below and the
                                                    // normal dedent branch runs).
                                                    const s = getIndentSettings(loadSettings());
                                                    const unit = s.style === "tab" ? "\t" : " ".repeat(Math.max(1, Math.min(8, s.width)));
                                                    const handled = applyToAllCarets((_buf, s2, en) => ({
                                                        selStart: s2,
                                                        selEnd: en,
                                                        text: unit,
                                                        finalCaret: s2 + unit.length,
                                                    }));
                                                    if (handled) {
                                                        e.preventDefault();
                                                        return;
                                                    }
                                                }
                                                if (noMods && e.shiftKey && e.key === "Tab") {
                                                    // Shift+Tab dedent stays single-caret — collapse
                                                    // first, then fall through to the branch below.
                                                    setExtraCarets([]);
                                                }
                                            }
                                            // ─── Ctrl/Cmd+D — stack the next occurrence onto the caret set
                                            //     (multi-cursor; first press selects the word at
                                            //     the caret, editor-classic). Routed through the
                                            //     rebindable editor.selectNextOccurrence binding —
                                            //     the same one the Python editor uses.
                                            if (
                                                (e.ctrlKey || e.metaKey) &&
                                                matchesShortcut(e.nativeEvent, "editor.selectNextOccurrence") &&
                                                e.nativeEvent.isComposing === false
                                            ) {
                                                e.preventDefault();
                                                setCompletion(null);
                                                selectNextOccurrenceMulti();
                                                return;
                                            }
                                            // ─── AUTO-PAIR + type-over-closer ──
                                            //     Typing an opener (( [ { " ' `) with NO modifiers
                                            //     inserts the pair and parks the caret between them;
                                            //     with a SELECTION it wraps the selection instead.
                                            //     Typing a closer that is ALREADY the next char just
                                            //     moves the caret over it (never doubling it).
                                            //     The type-over check runs BEFORE the opener branch —
                                            //     the quote chars ( " ' `) are BOTH opener and closer,
                                            //     so after an auto-paired "…"| the closing quote must
                                            //     step OVER its partner, not spawn a fresh pair.
                                            //     isComposing guards the IME path — a composition
                                            //     update must not insert stray pairs (the same guard
                                            //     the Python editor uses).
                                            if (
                                                !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey &&
                                                e.key.length === 1 &&
                                                !e.nativeEvent.isComposing
                                            ) {
                                                const ta = e.currentTarget;
                                                const start = ta.selectionStart;
                                                const end = ta.selectionEnd;
                                                // LIVE DOM buffer (ta.value), NOT the React-closure
                                                // editContent: keydown fires BEFORE onChange, and a
                                                // render can lag a fast keystroke — computing the
                                                // insert from a stale buffer is how freshly-typed
                                                // letters went missing ("some letters are hidden").
                                                const buf = ta.value;
                                                if (
                                                    AUTO_PAIR_CLOSERS.has(e.key) &&
                                                    start === end &&
                                                    buf.slice(start, start + 1) === e.key
                                                ) {
                                                    // type-over: the closer is already right after the
                                                    // caret — advance instead of inserting a second one.
                                                    e.preventDefault();
                                                    ta.setSelectionRange(start + 1, start + 1);
                                                    return;
                                                }
                                                const closer = AUTO_PAIR_OPENERS[e.key];
                                                if (closer !== undefined) {
                                                    e.preventDefault();
                                                    if (start !== end) {
                                                        // selection → wrap [sel] in the pair, keep it selected.
                                                        const selected = buf.slice(start, end);
                                                        const next = buf.slice(0, start) + e.key + selected + closer + buf.slice(end);
                                                        handleEditChange(next);
                                                        restoreEditSelection(start + 1, end + 1, next);
                                                    } else {
                                                        // bare caret → insert the pair, caret between them.
                                                        const next = buf.slice(0, start) + e.key + closer + buf.slice(end);
                                                        handleEditChange(next);
                                                        restoreEditCaret(start + 1, next);
                                                    }
                                                    return;
                                                }
                                            }
                                            // ─── auto-indent + Tab for non-Python files ──
                                            //     The Python editor (CodeViewer) has had Enter
                                            //     auto-indent and Tab/Shift+Tab indent-dedent all
                                            //     along, but THIS editor (markdown / text / json /
                                            //     yaml / toml / sql / r / shell) was a bare textarea
                                            //     — "auto indent for files is not working". Enter
                                            //     now copies the current line's leading whitespace
                                            //     (YAML mapping lines "key:" additionally open one
                                            //     level, the YAML convention); Tab inserts the
                                            //     configured indent unit (Settings → Editor →
                                            //     Indentation) and Shift+Tab dedents a selection.
                                            if (
                                                e.key === "Enter" &&
                                                !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey
                                            ) {
                                                // IME guard: the Enter that COMMITS a CJK
                                                //     IME candidate fires keydown BEFORE the
                                                //     composition ends — splice "\n"+indent into the
                                                //     pre-edit string otherwise. Bail out and let the
                                                //     IME own the keystroke (the composed text lands
                                                //     via onChange).
                                                if (e.nativeEvent.isComposing) return;
                                                e.preventDefault();
                                                const ta = e.currentTarget;
                                                const start = ta.selectionStart;
                                                const end = ta.selectionEnd;
                                                // LIVE DOM buffer — same stale-buffer guard as the
                                                // auto-pair branch (Enter computed from a one-render-
                                                // behind editContent spliced text at the WRONG
                                                // offsets: "press Enter and it hallucinates").
                                                const buf = ta.value;
                                                const before = buf.slice(0, start);
                                                const lineStart = before.lastIndexOf("\n") + 1;
                                                const currentLine = buf.slice(lineStart, start);
                                                const indentMatch = currentLine.match(/^[ \t]*/);
                                                let indent = indentMatch ? indentMatch[0] : "";
                                                const s = getIndentSettings(loadSettings());
                                                const unit = s.style === "tab" ? "\t" : " ".repeat(Math.max(1, Math.min(8, s.width)));
                                                /* COMMENT CONTINUATION : pressing Enter
                                                 * inside a line comment starts the next line with
                                                 * the SAME comment token at the SAME indentation —
                                                 * the Python editor's behavior, now shared here
                                                 * through commentContinuationPrefix. An empty
                                                 * comment line exits the run. */
                                                const commentToken = commentTokenFor(fileKind);
                                                if (commentToken) {
                                                    const commentPrefix = commentContinuationPrefix(currentLine, commentToken);
                                                    if (commentPrefix !== null) {
                                                        const commentInsert = "\n" + indent + commentPrefix;
                                                        const next = buf.slice(0, start) + commentInsert + buf.slice(end);
                                                        handleEditChange(next);
                                                        restoreEditCaret(start + commentInsert.length, next);
                                                        return;
                                                    }
                                                }
                                                // YAML: "key:" opens a nested block — indent one level.
                                                if (fileKind === "yaml" && currentLine.trimEnd().endsWith(":")) {
                                                    indent += unit;
                                                }
                                                const insert = "\n" + indent;
                                                const newContent = buf.slice(0, start) + insert + buf.slice(end);
                                                handleEditChange(newContent);
                                                restoreEditCaret(start + insert.length, newContent);
                                                return;
                                            }
                                            if (e.key === "Tab") {
                                                // IME guard: the same pre-edit corruption risk the
                                                //     Enter branch has — Tab during composition must
                                                //     reach the IME (candidates navigation), never
                                                //     indent the buffer under it.
                                                if (e.nativeEvent.isComposing) return;
                                                // ── EMMET ABBREVIATION EXPANSION ─────────────
                                                //    The Python editor's Tab path, wired into the
                                                //    buffers that actually need it (page routes
                                                //    html/htm here as kind "html", css/scss/less
                                                //    as kind "css"). A plain Tab with NO selection
                                                //    whose word-before-caret parses as an
                                                //    abbreviation expands it; everything else
                                                //    (Shift+Tab, selections, multi-line blocks,
                                                //    plain words) keeps the indent/dedent
                                                //    semantics below untouched.
                                                if (
                                                    !e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey &&
                                                    (fileKind === "html" || fileKind === "css") &&
                                                    EmmetAppliesToKind(fileKind, fileName)
                                                ) {
                                                    const ta = e.currentTarget;
                                                    if (ta.selectionStart === ta.selectionEnd) {
                                                        const expansion = ExpandEmmetAtCaret(ta.value, ta.selectionStart, {kind: fileKind, fileName});
                                                        if (expansion) {
                                                            e.preventDefault();
                                                            const buf = ta.value;
                                                            const next = buf.slice(0, expansion.start) + expansion.text + buf.slice(expansion.end);
                                                            handleEditChange(next);
                                                            restoreEditCaret(expansion.start + expansion.text.length, next);
                                                            return;
                                                        }
                                                    }
                                                }
                                                e.preventDefault();
                                                const ta = e.currentTarget;
                                                const start = ta.selectionStart;
                                                const end = ta.selectionEnd;
                                                const s = getIndentSettings(loadSettings());
                                                const unit = s.style === "tab" ? "\t" : " ".repeat(Math.max(1, Math.min(8, s.width)));
                                                // LIVE DOM buffer (see the Enter branch).
                                                const buf = ta.value;
                                                // Multi-line selection (or Shift+Tab): indent /
                                                // dedent every line in the block, like the Python
                                                // editor's Smart Tab.
                                                const selected = buf.slice(start, end);
                                                const hasNewline =
                                                    selected.includes("\n") ||
                                                    buf.slice(0, start).lastIndexOf("\n") !==
                                                    buf.slice(0, end).lastIndexOf("\n");
                                                if (hasNewline || e.shiftKey) {
                                                    const firstLineStart = buf.slice(0, start).lastIndexOf("\n") + 1;
                                                    const block = buf.slice(firstLineStart, end);
                                                    const blockLines = block.split("\n");
                                                    const changed = e.shiftKey
                                                        ? blockLines.map((ln) => {
                                                            if (ln.startsWith("\t")) return ln.slice(1);
                                                            let removed = 0;
                                                            let i = 0;
                                                            while (i < ln.length && ln[i] === " " && removed < unit.length) {
                                                                removed++;
                                                                i++;
                                                            }
                                                            return ln.slice(removed);
                                                        })
                                                        : blockLines.map((ln) => unit + ln);
                                                    const newBlock = changed.join("\n");
                                                    const next = buf.slice(0, firstLineStart) + newBlock + buf.slice(end);
                                                    const lengthDiff = newBlock.length - block.length;
                                                    handleEditChange(next);
                                                    restoreEditSelection(firstLineStart, end + lengthDiff, next);
                                                    return;
                                                }
                                                // Caret (or single-line selection): insert one unit.
                                                const newContent = buf.slice(0, start) + unit + buf.slice(end);
                                                handleEditChange(newContent);
                                                restoreEditCaret(start + unit.length, newContent);
                                                return;
                                            }
                                        }}
                                        className={cn(
                                            "relative w-full flex-1 min-h-[400px] p-4 font-mono text-[0.8125rem] leading-relaxed border-0 outline-none resize-none",
                                            // over the Prism backdrop the textarea's own
                                            // text is TRANSPARENT (the backdrop supplies the colors);
                                            // kinds with no grammar keep the normal opaque text.
                                            editBackdropActive ? "bg-transparent text-transparent" : "bg-background text-foreground"
                                        )}
                                        style={{
                                            fontFamily: "var(--font-jb-mono), monospace",
                                            fontSize: "13px",
                                            lineHeight: "1.625",
                                            whiteSpace: htmlWrap ? "pre-wrap" : "pre",
                                            overflowWrap: htmlWrap ? "anywhere" : "normal",
                                            // the caret stays visible over the transparent
                                            // text; field-sizing auto-grows the textarea (see the
                                            // state block) so the backdrop never drifts.
                                            caretColor: isDark ? "#abb2bf" : "#383a42",
                                            ...(fieldSizingSupported ? {fieldSizing: "content" as const} : {}),
                                        } as React.CSSProperties}
                                        spellCheck={false}
                                        autoFocus
                                        // COMBOBOX WIRING for the completion listbox (the
                                        // ARIA combobox pattern, like the console panel's
                                        // input): DOM focus STAYS in this textarea (the
                                        // click handler below deliberately keeps it), so
                                        // aria-activedescendant must sit HERE — on the
                                        // focused element — for screen readers to announce
                                        // the active completion. It used to sit on the
                                        // unfocused listbox, where it is ignored.
                                        role="combobox"
                                        aria-controls={`${completionDomId}-listbox`}
                                        aria-autocomplete="list"
                                        aria-expanded={completion !== null}
                                        aria-activedescendant={
                                            completion !== null
                                                ? `${completionDomId}-opt-${completion.active}`
                                                : undefined
                                        }
                                    />
                                    {spellCheckable && (
                                        <SpellTextOverlay
                                            text={editContent}
                                            words={spellWordSet}
                                            onIgnore={ignoreSpellWord}
                                            onReplace={replaceSpellWord}
                                            onReplaceOnce={(w, s) => {
                                                // The overlay marks words positionally — find the
                                                // first occurrence in the LIVE buffer (the mark the
                                                // user clicked is the visible one; word-boundary
                                                // replace-once keeps every other misspelling).
                                                const re = new RegExp(`\\b${w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`);
                                                const hit = re.exec(editContent);
                                                if (!hit) {
                                                    replaceSpellWord(w, s);
                                                    return;
                                                }
                                                const before = editContent.slice(0, hit.index);
                                                const line = before.split("\n").length;
                                                const col = hit.index - (before.lastIndexOf("\n") + 1) + 1;
                                                replaceSpellWordAt(w, s, line, col);
                                            }}
                                            overlayRef={editSpellOverlayRef}
                                            className="p-4 font-mono text-[0.8125rem] leading-relaxed text-transparent"
                                            style={{
                                                fontFamily: "var(--font-jb-mono), monospace",
                                                fontSize: "13px",
                                                whiteSpace: htmlWrap ? "pre-wrap" : "pre",
                                                overflowWrap: htmlWrap ? "anywhere" : "normal",
                                            }}
                                        />
                                    )}
                                    {/* ── the passive highlight layer mount) — the
                bracket-match + selection-occurrence wiring the audit
                found dead. One absolutely-positioned, pointer-events-
                none, scroll-synced layer (the spell overlay's exact
                positioning pattern): tab-aware pixelXOfColumn for the
                left offset, (line × 21.125px) + the p-4 padding for
                the top. Occurrences paint as subtle primary rects;
                BOTH ends of the matched bracket pair get the distinct
                orange tint; extra carets (Ctrl/Cmd+D) render as 2px
                primary bars with their selection rects. Never
                intercepts pointer events; soft-wrap suspends it. */}
                                    {editOverlayRects && editOverlayRects.length > 0 && (
                                        <div
                                            ref={editOccLayerRef}
                                            aria-hidden="true"
                                            className="absolute inset-0 overflow-hidden pointer-events-none z-[2]"
                                        >
                                            {editOverlayRects.map((r, i) => (
                                                <div
                                                    key={`ovl${i}`}
                                                    data-overlay-kind={r.kind}
                                                    className={cn(
                                                        "absolute rounded-[2px]",
                                                        r.kind === "occurrence" && "bg-primary/15 border border-primary/30",
                                                        r.kind === "bracket" && "bg-orange-500/20",
                                                        r.kind === "mc-sel" && "bg-primary/20",
                                                        r.kind === "mc-caret" && "bg-primary"
                                                    )}
                                                    style={{
                                                        top: `${r.top}px`,
                                                        left: `${r.left}px`,
                                                        width: `${r.width}px`,
                                                        height: `${EDIT_LINE_H}px`,
                                                    }}
                                                />
                                            ))}
                                        </div>
                                    )}
                                    {/* ── the offline COMPLETION POPUP mount) — rendered
                BELOW the caret's line (16px padding + one line box +
                2px gap; left from the same tab-aware column math),
                above the textarea (z-20) and pointer-events-auto so
                item clicks land. role=listbox / role=option /
                aria-selected + the aria-activedescendant linkage make
                the active item readable while focus stays in the
                textarea. */}
                                    {completion && completion.items.length > 0 && (() => {
                                        const before = editContent.slice(0, completion.caret);
                                        const lastNl = before.lastIndexOf("\n");
                                        const lineStart = lastNl + 1;
                                        const nextNl = editContent.indexOf("\n", lineStart);
                                        const lineText = editContent.slice(
                                            lineStart,
                                            nextNl === -1 ? editContent.length : nextNl
                                        );
                                        const caretLine = before.split("\n").length - 1;
                                        const col = completion.caret - lineStart;
                                        const top = 16 + (caretLine + 1) * EDIT_LINE_H + 2;
                                        const left = Math.max(
                                            0,
                                            16 + pixelXOfColumn(lineText, col, EDIT_TAB_SIZE, editCharWidth)
                                        );
                                        return (
                                            <div
                                                ref={completionListRef}
                                                role="listbox"
                                                aria-label="Completions"
                                                id={`${completionDomId}-listbox`}
                                                className="absolute z-20 pointer-events-auto max-h-[40vh] overflow-y-auto w-64 rounded-md border bg-popover text-popover-foreground shadow-lg text-xs py-1"
                                                style={{top: `${top}px`, left: `${left}px`}}
                                            >
                                                {completion.items.map((item, i) => (
                                                    <div
                                                        key={item.label}
                                                        id={`${completionDomId}-opt-${i}`}
                                                        role="option"
                                                        aria-selected={i === completion.active}
                                                        className={cn(
                                                            "flex items-center justify-between gap-2 px-2 py-1 cursor-pointer font-mono",
                                                            i === completion.active && "bg-accent text-accent-foreground"
                                                        )}
                                                        onMouseDown={(e) => {
                                                            // preventDefault keeps the textarea's focus
                                                            // (no blur-close race) before the insert.
                                                            e.preventDefault();
                                                            insertCompletion(item);
                                                        }}
                                                    >
                                                        <span className="truncate">{item.label}</span>
                                                        <span
                                                            className={cn(
                                                                "shrink-0 text-[9px] uppercase tracking-wide",
                                                                item.source === "keyword"
                                                                    ? "text-muted-foreground"
                                                                    : "text-emerald-600 dark:text-emerald-400"
                                                            )}
                                                        >
                        {item.source}
                      </span>
                                                    </div>
                                                ))}
                                            </div>
                                        );
                                    })()}
                                </div>
                            </div>
                        </div>
                        {/* the live preview honors the consolidated
                toolbar mode — Split (right half, mirrors every
                keystroke) or Preview (the whole pane). */}
                        {fileKind === "html" && (htmlLayout === "split" || htmlLayout === "preview") && (
                            <iframe
                                srcDoc={htmlPreviewEditDoc}
                                title={`${fileName} — live preview`}
                                sandbox="allow-same-origin"
                                className={cn(
                                    "bg-white",
                                    htmlLayout === "split" ? "w-full h-full min-h-[400px] flex-1" : "w-full h-full max-w-4xl min-h-[480px] rounded-md border shadow-sm"
                                )}
                                style={{border: htmlLayout === "split" ? 0 : undefined}}
                            />
                        )}
                    </div>
                );
            }
            // Read mode — kind-specific renderer.
            // markdown STUDIO mode — split editor + live
            // preview with synced scrolling + outline (replaces the
            // render-or-textarea toggle when enabled; the header's View /
            // Studio / Edit buttons switch modes).
            // config validation banner — sits ABOVE the
            // highlighted source for yaml/toml/ini files once the Validate
            // toolbar button ran; issue lines are clickable (jump = open
            // edit mode with the caret on that line).
            const validateBanner = validation ? (
                <div className="px-3 py-2 border-b text-xs space-y-1">
                    {validation.busy && <p className="text-muted-foreground">Validating…</p>}
                    {validation.issues && validation.issues.length === 0 && (
                        <p className="flex items-center gap-1.5 text-emerald-600 dark:text-emerald-400">
                            <ShieldCheck
                                className="size-3.5"/> Valid {fileKind === "yaml" ? "YAML" : fileKind === "toml" ? "TOML" : "INI"} —
                            no issues found.
                        </p>
                    )}
                    {validation.issues && validation.issues.length > 0 && (
                        <>
                            <p className="font-medium text-amber-600 dark:text-amber-400">
                                {validation.issues.length} issue(s):
                            </p>
                            <ul className="space-y-0.5">
                                {validation.issues.map((iss, i) => {
                                    // A missing Python module (e.g. the TOML validator
                                    // needing `toml` on Python < 3.11) gets a one-click
                                    // pip install button right next to the error — after
                                    // the install, validation re-runs automatically.
                                    const missing = missingModuleFrom(iss.message);
                                    return (
                                        <li key={i} className="flex flex-wrap items-center gap-2">
                                            <button
                                                type="button"
                                                className="text-left text-red-600 dark:text-red-400 hover:underline"
                                                title={iss.line ? `Jump to line ${iss.line}` : undefined}
                                                onClick={() => {
                                                    if (iss.line) {
                                                        // sync the buffer ref so the first edit's undo
                                                        // snapshot holds the disk text (see startEdit).
                                                        editContentRef.current = content;
                                                        setEditContent(content);
                                                        setEditMode(true);
                                                        requestAnimationFrame(() => {
                                                            const ta = editTextareaRef.current;
                                                            if (!ta) return;
                                                            const lines = content.split("\n");
                                                            const pos = lines.slice(0, iss.line! - 1).join("\n").length + (iss.line! > 1 ? 1 : 0);
                                                            ta.focus();
                                                            ta.setSelectionRange(pos, Math.min(ta.value.length, pos + (lines[iss.line! - 1]?.length ?? 0)));
                                                        });
                                                    }
                                                }}
                                            >
                                                {iss.line ? `Line ${iss.line}: ` : ""}{iss.message}
                                            </button>
                                            {missing && (
                                                <PipInstallButton
                                                    module={missing}
                                                    onInstalled={() => {
                                                        // The parser the validator shells out to is
                                                        // now available — check the file again.
                                                        void runValidation();
                                                    }}
                                                />
                                            )}
                                        </li>
                                    );
                                })}
                            </ul>
                        </>
                    )}
                </div>
            ) : null;
            /* The spell-marked twin of rawText — rendered INSTEAD of the
         highlighted view for kinds that have NO syntax grammar (plain
         text / log), so the wavy underlines stay visible there.
         Grammar-bearing kinds (html / json / yaml / toml / sql / r /
         shell …) ALWAYS keep their syntax colors in view mode —
         replacing the highlighted source with a flat marked div made
         HTML and friends look uncolored; their spell marks live in
         edit mode (the textarea overlay) and the header chip's count.
         The banner explains where the marks are; clicking a marked
         word adds it to the project dictionary. */
            const spellMarkedKind =
                jsxLanguageFor(fileKind, fileName) === undefined &&
                ["text", "log"].includes(fileKind) &&
                spellWordSet.size > 0;
            const spellMarkedView = spellMarkedKind ? (
                <React.Fragment>
                    {validateBanner}
                    <div
                        className="px-3 py-1.5 border-b bg-amber-500/10 text-[10px] text-muted-foreground flex items-center gap-1.5">
                        <SpellCheck className="size-3 text-red-500 shrink-0"/>
                        <span className="flex-1">Spell marks visible — click a wavy-underlined word to add it to the project dictionary.</span>
                        <span
                            className="shrink-0 font-medium text-red-600 dark:text-red-400">{spellIssues.length} misspelled</span>
                    </div>
                    <div className="relative">
                        {/* ─── column ruler — the SAME guide the code
              surfaces draw, now on the plain-text marked view too
              (Markdown's Source view and every code kind already had
              it; this surface used to DROP the ruler whenever spell
              issues replaced the highlighted twin). The width probe
              mirrors the marked view's own mono font/size. */}
                        <span
                            ref={markedProbeRef}
                            aria-hidden="true"
                            style={{
                                position: "absolute", left: -9999, top: -9999, visibility: "hidden",
                                whiteSpace: "pre", pointerEvents: "none",
                                fontFamily: "var(--font-jb-mono), monospace",
                                fontSize: `${13 * zoom}px`,
                            }}
                        >
            {"M".repeat(100)}
          </span>
                        {rulerColumn > 0 && (
                            <div
                                aria-hidden="true"
                                className="absolute top-0 bottom-0 pointer-events-none z-[1]"
                                style={{
                                    left: `${16 + rulerColumn * (markedCharWidth > 0 ? markedCharWidth : 7.8 * zoom)}px`,
                                    width: `${Math.max(1, Math.min(6, rulerLineWidth))}px`,
                                    background: isDark ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.09)",
                                }}
                            />
                        )}
                        <div
                            className="px-4 py-3 whitespace-pre-wrap break-words font-mono"
                            style={{
                                fontSize: `${13 * zoom}px`,
                                lineHeight: "1.6",
                                fontFamily: "var(--font-jb-mono), monospace",
                            }}
                        >
                            {markSpellWords(content, spellWordSet, ignoreSpellWord, replaceSpellWord)}
                        </div>
                    </div>
                </React.Fragment>
            ) : null;
            if (fileKind === "markdown") {
                // SOURCE mode — the syntax-highlighted raw Markdown
                // (read-only) as a DESIGNED surface, not a bare dumped <pre>:
                //   ▸ its own header strip (file stats + line count) so the
                //     three file-level modes read as one family;
                //   ▸ a proper line-number GUTTER — the digit count sizes the
                //     column (a 4-digit file no longer squeezes into 2.5em),
                //     the gutter gets its own background + hairline border
                //     and the code column its own left padding (the old
                //     "1# Heading" number-hugging-the-code design is gone);
                //   ▸ its OWN word-wrap toggle (the mode used to borrow the
                //     HTML layout's wrap state — toggling wrap on an HTML file
                //     flipped the Markdown source too);
                //   ▸ an "Edit Source" affordance IN the panel (opens the
                //     studio — the file's editing surface).
                // The rendered Preview stays the default.
                if (mdViewMode === "source") {
                    const srcLines = content ? content.split("\n").length : 1;
                    const srcDigits = Math.max(1, String(srcLines).length);
                    /* mode-switch fix: the shared style pair — the code-theme
                     * picker's selected palette feeds BOTH the worker block and
                     * the SyntaxHighlighter fallback (pixel-identical). */
                    const mdSourceStyles = BuildSourceViewStyles({digits: srcDigits, zoom, isDark, codeBg: srcCodeBg});
                    return (
                        <div className="flex h-full min-h-0 flex-col">
                            <div className="flex flex-wrap items-center gap-2 border-b bg-muted/20 px-3 py-1.5">
                <span
                    className="inline-flex h-6 items-center gap-1 rounded-md bg-muted px-2 text-[11px] font-medium text-muted-foreground">
                  <Code2 className="size-3"/> Source
                </span>
                                <span className="hidden md:inline text-[10px] text-muted-foreground"
                                      title="Source document statistics">
                  {srcLines.toLocaleString()} lines · {content.length.toLocaleString()} chars
                </span>
                                <Button
                                    variant="ghost"
                                    size="sm"
                                    className="ml-auto h-6 px-2 text-[11px]"
                                    onClick={() => setMdSourceWrap((v) => !v)}
                                    title="Wrap long source lines (no horizontal scrolling)"
                                    aria-pressed={mdSourceWrap}
                                >
                                    <WrapText className={cn("size-3.5", mdSourceWrap && "text-emerald-500")}/>
                                    <span className="hidden sm:inline">{mdSourceWrap ? "Wrap On" : "Wrap Off"}</span>
                                </Button>
                                {onSaveEdit && !locked && (
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        className="h-6 gap-1 px-2 text-[11px]"
                                        onClick={startEdit}
                                        title="Open the Markdown studio — split editor + live preview (Esc / View returns here)"
                                        aria-label="Open the Markdown studio"
                                    >
                                        <Pencil className="size-3.5 text-emerald-500"/>
                                        Edit Source
                                    </Button>
                                )}
                            </div>
                            <div className="min-h-0 flex-1 overflow-auto">
                                {spellMarkedView ?? (
                                    <CodeViewSurface
                                        rulerColumn={rulerColumn}
                                        rulerLineWidth={rulerLineWidth}
                                        isDark={isDark}
                                        spellIssues={viewSpellIssues}
                                        onIgnoreSpell={ignoreSpellWord}
                                        onReplaceSpell={replaceSpellWord}
                                        onReplaceSpellOnce={(w, s, l, c) => replaceSpellWordAt(w, s, l, c)}
                                        wrap={mdSourceWrap}
                                        text={content}
                                        metricsKey={`md-src-${zoom}-${content.length}-${spellIssues.length}-${mdSourceWrap}`}
                                        fillBg={srcCodeBg}
                                    >
                                        {/* mode-switch fix: worker-backed render (see the rawText twin's comment). */}
                                        <WorkerOrPlainHighlightBlock
                                            useWorker={viewWorker}
                                            code={content}
                                            language="markdown"
                                            rsStyle={srcRsStyle}
                                            showLineNumbers
                                            startingLineNumber={1}
                                            wordWrap={mdSourceWrap}
                                            codeBg={srcCodeBg}
                                            fontSize={13 * zoom}
                                            lineHeight={lineHeight}
                                            letterSpacing={letterSpacing ? letterSpacing : 0}
                                            isDark={isDark}
                                            gutterDigits={srcDigits}
                                            customStyle={mdSourceStyles.customStyle}
                                            lineNumberStyle={mdSourceStyles.lineNumberStyle}
                                            fallback={
                                                <SyntaxHighlighter
                                                    language="markdown"
                                                    style={srcRsStyle}
                                                    showLineNumbers
                                                    wrapLongLines={mdSourceWrap}
                                                    customStyle={mdSourceStyles.customStyle}
                                                    lineNumberStyle={mdSourceStyles.lineNumberStyle}
                                                    codeTagProps={{style: {fontFamily: "var(--font-jb-mono), monospace"}}}
                                                >{content}</SyntaxHighlighter>
                                            }
                                        />
                                    </CodeViewSurface>
                                )}
                            </div>
                        </div>
                    );
                }
                // the leading YAML front-matter block (--- title:...
                // ---) used to be fed RAW into ReactMarkdown — it rendered as
                // thematic breaks + a setext H2 that OVERLAPPED the body (the
                // user's classic-view report). It now splits off into a
                // metadata card and the BODY renders alone.
                //
                // (the markdown redesign, "redesign how to
                // handle the md files, class view, studio, etc."): the classic
                // PREVIEW mode is no longer the "plain" mode — it now carries
                // the studio's two marquee affordances so all three modes read
                // as ONE designed surface:
                //   ▸ a right-side OUTLINE rail (click → scroll to the heading,
                //     active-heading tracking as the document scrolls);
                //   ▸ the live document STAT line (words · chars · headings ·
                //     reading time) at the top of the rail.
                // Narrow viewports hide the rail (the studio does the same);
                // the prose column and front-matter card are unchanged.
                const {entries, body} = splitFrontMatter(content);
                const outline = parseMarkdownOutline(body);
                const stats = {
                    words: body.trim() ? body.trim().split(/\s+/).length : 0,
                    chars: body.length,
                    readingTime: Math.max(1, Math.ceil((body.trim() ? body.trim().split(/\s+/).length : 0) / 220)),
                };
                /* PERF: rAF-throttled scroll-spy over the CACHED heading tops
          (measured in the layout effect near mdHeadingTopsRef) — one
          pass over a plain number array per frame, a setState only
          when the active heading actually changes, and zero DOM
          queries while scrolling. */
                const onMdPreviewScroll = () => {
                    if (mdScrollRafRef.current !== null) return;
                    mdScrollRafRef.current = requestAnimationFrame(() => {
                        mdScrollRafRef.current = null;
                        const el = mdPreviewScrollRef.current;
                        if (!el) return;
                        const tops = mdHeadingTopsRef.current;
                        if (tops.length === 0) return;
                        let active = -1;
                        for (let i = 0; i < tops.length; i++) {
                            if (tops[i] <= el.scrollTop + 12) active = i;
                        }
                        setMdActiveHeading((prev) => (prev === active ? prev : active));
                    });
                };
                // The preview reading column WIDTH
                // preview the content is wrapping at specific width/chars — is
                // that in the settings?") — driven by Settings ▸ Formatting ▸
                // Markdown ▸ Preview reading width. The RULER also draws over
                // the preview now (the same guide + master switch the code
                // views use — "Formatting Tab and Ruler does not appear in the
                // md preview"), pinned at the configured column via the prose
                // font's ch unit so it tracks font-size/zoom.
                //
                // WRAP RULE
                // wrapping of the content according to the rules … it wraps
                // AFTER the ruler — does it follow another thing?"): when the
                // column ruler is ON, the prose column is clamped to exactly
                // the RULER column (rulerColumn ch) so the text wraps AT the
                // guide — the same rule the code editor follows — instead of
                // at the rem-based reading width. The reading-width presets
                // apply only when the ruler is off (0).
                const mdPreviewWidthClass =
                    rulerColumn > 0
                        ? "max-w-[unset]"
                        : mdPreviewWidth === "narrow" ? "max-w-[42rem]"
                            : mdPreviewWidth === "wide" ? "max-w-[56rem]"
                                : mdPreviewWidth === "full" ? "max-w-full"
                                    : "max-w-[48rem]";
                const mdProseStyle: React.CSSProperties =
                    rulerColumn > 0 ? {maxWidth: `${rulerColumn}ch`} : {};
                return (
                    <div className="flex h-full min-h-0">
                        <div
                            ref={mdPreviewScrollRef}
                            onScroll={onMdPreviewScroll}
                            className="min-w-0 flex-1 overflow-y-auto px-6 py-4"
                            data-testid="markdown-preview-scroll"
                        >
                            <div className={cn("relative", mdPreviewWidthClass)} style={mdProseStyle}>
                                {rulerColumn > 0 && (
                                    <div
                                        aria-hidden="true"
                                        className="pointer-events-none absolute top-0 bottom-0"
                                        style={{
                                            left: `${rulerColumn}ch`,
                                            width: `${Math.max(1, Math.min(6, rulerLineWidth))}px`,
                                            background: isDark ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.09)",
                                        }}
                                    />
                                )}
                                <FrontMatterCard entries={entries}/>
                                <MarkdownGithub
                                    spellWords={spellWordSet.size > 0 ? spellWordSet : undefined}
                                    onIgnoreSpell={spellWordSet.size > 0 ? ignoreSpellWord : undefined}
                                    onReplaceSpell={replaceSpellWord}
                                >
                                    {body}
                                </MarkdownGithub>
                            </div>
                        </div>
                        {outline.length > 0 && (
                            <aside
                                aria-label="Document outline"
                                className="hidden lg:flex w-60 shrink-0 flex-col border-l bg-muted/10"
                            >
                                <p className="flex items-center gap-1.5 px-3 py-2 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground border-b bg-muted/20">
                                    <ListTree className="size-3"/> Outline
                                    <span
                                        className="ml-auto rounded-full bg-muted px-1.5 text-[9px] tabular-nums">{outline.length}</span>
                                </p>
                                <ul className="flex-1 overflow-y-auto px-2 py-2 space-y-0.5">
                                    {outline.map((h, i) => (
                                        <li key={`${h.line}-${h.text}`}>
                                            <button
                                                type="button"
                                                className={cn(
                                                    "relative w-full text-left text-[11px] rounded px-1.5 py-1 truncate hover:bg-muted/60 transition",
                                                    mdActiveHeading === i && "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300",
                                                    h.level > 1 && "opacity-90"
                                                )}
                                                style={{paddingLeft: `${(h.level - 1) * 10 + 6}px`}}
                                                title={h.text}
                                                onClick={() => {
                                                    const scroller = mdPreviewScrollRef.current;
                                                    if (!scroller) return;
                                                    const target = scroller.querySelector(`#${CSS.escape(headingAnchor(h.text))}`);
                                                    if (target instanceof HTMLElement) {
                                                        scroller.scrollTo({
                                                            top: target.offsetTop - 12,
                                                            behavior: "smooth"
                                                        });
                                                    }
                                                }}
                                            >
                                                {mdActiveHeading === i && (
                                                    <span aria-hidden
                                                          className="absolute left-0 top-1/2 h-3.5 w-0.5 -translate-y-1/2 rounded-full bg-emerald-500"/>
                                                )}
                                                {h.text}
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                                <p className="px-3 py-1.5 border-t text-[10px] text-muted-foreground tabular-nums"
                                   title="Live document statistics">
                                    {stats.words.toLocaleString()} words · {stats.chars.toLocaleString()} chars ·
                                    ~{stats.readingTime} min read
                                </p>
                            </aside>
                        )}
                    </div>
                );
            }
            // json/yaml/toml/sql/r/shell/text/log → syntax-highlighted view.
            //.log gets the dedicated level-colored log
            // viewer (filter + virtualization + optional follow).
            if (fileKind === "log") {
                return (
                    <LogViewer
                        content={content}
                        contentTruncated={contentTruncated}
                        fontScale={zoom}
                        spellWords={spellWordSet.size > 0 ? spellWordSet : undefined}
                        onIgnoreSpell={spellWordSet.size > 0 ? ignoreSpellWord : undefined}
                        refetch={async () => {
                            try {
                                const bust = fileUrl.includes("?") ? "&_=" : "?_=";
                                const res = await fetch(`${fileUrl}${bust}${Date.now()}`);
                                if (!res.ok) return null;
                                return await res.text();
                            } catch {
                                return null;
                            }
                        }}
                    />
                );
            }
            //.env files get the two-column form editor with
            // masked secrets (other text kinds keep the classic flow).
            if (fileKind === "text" && fileName.toLowerCase().endsWith(".env") && onSaveEdit && !locked) {
                return (
                    <EnvEditor
                        content={content}
                        onDirtyChange={setEnvDirty}
                        onSave={(next) => {
                            setSaving(true);
                            onSaveEdit(next, {folderSlug, fileSlug})
                                .then(() => setContent(next))
                                .catch(() => undefined)
                                .finally(() => setSaving(false));
                        }}
                    />
                );
            }
            // FIX + EXTENSION: text-ish files showed the
            // red COUNT chip but never the wavy underlines — the marks only
            // ran inside the MARKDOWN renderer (markdownComponents).
            // spellMarkedView (defined just before rawText) is the marked
            // plain twin of the highlighted view: when the checker has
            // issues for a text / yaml / toml / sql / r / shell / json / html
            // file, the MARKED view renders in its place (no issues / spell
            // off → the normal highlighted view, unchanged).
            // the view-mode language map is the SHARED
            // prismLanguageFor (also used by the edit backdrop + fences) —
            // ruby / php / go joined, and .ini/.cfg/.conf text files finally
            // map to the registered ini grammar instead of no color at all.
            // jsxLanguageFor also routes.jsx/.tsx sources to the
            // dedicated grammars and .diff/.patch to the diff grammar.
            const language = jsxLanguageFor(fileKind, fileName);

            const canValidate = canValidateKind(fileKind, fileName);
            void canValidate;
            // Line-number GUTTER redesign (the "spacing and line numbering
            // in toml files is not correct" fix): the column is sized by
            // the file's DIGIT COUNT (2.5em squeezed 4-digit files into a
            // cramped overlap), the gutter gets its own muted background +
            // hairline border and dedicated paddings on BOTH sides — the
            // number never hugs the code column, long files stay aligned,
            // and every text kind (TOML / YAML / JSON / SQL / shell…) gets
            // the same clean design.
            const viewLineCount = content ? content.split("\n").length : 1;
            const viewDigits = Math.max(2, String(viewLineCount).length);
            /* VIEW-MODE ZIGZAGS + RULER for every grammar kind: the marked
       * plain twin (spellMarkedView) only ever covered text/log — the
       * grammar-bearing kinds kept the highlighted view and lost the
       * underlines ("some languages have no zigzags spell checking in
       * the view mode"). CodeViewSurface keeps the colors AND draws
       * the wavy marks + the column ruler over them, positioned from
       * measured DOM metrics. The positions re-derive from
       * spellIssues on every re-check (500 ms debounce after edits /
       * auto-indent / auto-format swaps the buffer), so the zigzags
       * track the formatted text automatically. */
            /* mode-switch fix: the shared style pair for this
             * source view — the background follows the SELECTED code
             * theme (srcThemeEntry — the union-bar picker), and both
             * the worker block and the SyntaxHighlighter fallback
             * consume the SAME objects (pixel-identical either way). */
            const rawViewStyles = BuildSourceViewStyles({digits: viewDigits, zoom, lineHeight, letterSpacing, isDark, codeBg: srcCodeBg});
            const rawText = (
                <React.Fragment>
                    {validateBanner}
                    <CodeViewSurface
                        rulerColumn={rulerColumn}
                        rulerLineWidth={rulerLineWidth}
                        isDark={isDark}
                        spellIssues={viewSpellIssues}
                        onIgnoreSpell={ignoreSpellWord}
                        onReplaceSpell={replaceSpellWord}
                        onReplaceSpellOnce={(w, s, l, c) => replaceSpellWordAt(w, s, l, c)}
                        wrap={false}
                        text={content}
                        metricsKey={`${fileKind}-${zoom}-${lineHeight}-${letterSpacing}-${content.length}-${spellIssues.length}`}
                        fillBg={srcCodeBg}
                    >
                        {/* mode-switch fix: the source view renders
                through the WORKER pipeline (tokenization off the main
                thread + the per-line span render — ~10× cheaper than
                the main-thread SyntaxHighlighter element build, which
                cost 300–650 ms per mount on large CSS/HTML files and
                lagged every view↔edit switch). Pixel-identical output
                (BuildSourceViewStyles feeds BOTH the worker block and
                the SyntaxHighlighter fallback); the worker path is
                skipped for kinds with NO grammar (language undefined —
                plain text must never catch the worker's python
                default). */}
                        <WorkerOrPlainHighlightBlock
                            useWorker={viewWorker && language !== undefined}
                            code={content}
                            language={language}
                            rsStyle={srcRsStyle}
                            showLineNumbers
                            startingLineNumber={1}
                            wordWrap={false}
                            codeBg={srcCodeBg}
                            fontSize={13 * zoom}
                            lineHeight={lineHeight}
                            letterSpacing={letterSpacing ? letterSpacing : 0}
                            isDark={isDark}
                            gutterDigits={viewDigits}
                            customStyle={rawViewStyles.customStyle}
                            lineNumberStyle={rawViewStyles.lineNumberStyle}
                            fallback={
                                <SyntaxHighlighter
                                    language={language}
                                    style={srcRsStyle}
                                    showLineNumbers
                                    wrapLongLines={false}
                                    customStyle={rawViewStyles.customStyle}
                                    lineNumberStyle={rawViewStyles.lineNumberStyle}
                                    codeTagProps={{style: {fontFamily: "var(--font-jb-mono), monospace"}}}
                                >{content}</SyntaxHighlighter>
                            }
                        />
                    </CodeViewSurface>
                </React.Fragment>
            );
            // JSON inspector — tree ⇄ text, live validation
            // with jump-to-line, format / minify, JSONPath query box.
            if (fileKind === "json") {
                return (
                    <JsonInspector
                        content={content}
                        contentTruncated={contentTruncated}
                        rawView={spellMarkedView ?? rawText}
                        fontScale={zoom}
                        onRewrite={(text) => {
                            if (!onSaveEdit) return;
                            setSaving(true);
                            onSaveEdit(text, {folderSlug, fileSlug})
                                .then(() => setContent(text))
                                .catch(() => undefined)
                                .finally(() => setSaving(false));
                        }}
                    />
                );
            }
            /* HTML read mode — the consolidated toolbar drives
READ mode too. Preview = the sandboxed iframe in NON-edit
mode (the read view previously fell
through to rawText and the old iframe branch was UNREACHABLE
dead code). Source = syntax-highlighted markup; Split = source
beside the live preview. Must sit BEFORE the `return rawText`
fall-through of the editable kinds. */
            if (fileKind === "html") {
                // spell marks render in the Source / Split source
                // pane too (the marked twin replaces the highlighter while
                // issues exist). The Preview iframe keeps rendering normally —
                // styles inside a sandboxed iframe can't carry the marks.
                if (htmlLayout === "source") {
                    const htmlDigits = Math.max(2, String(content ? content.split("\n").length : 1).length);
                    /* mode-switch fix: the shared style pair (worker block +
                     * SyntaxHighlighter fallback consume the same objects). */
                    const htmlSourceStyles = BuildSourceViewStyles({digits: htmlDigits, zoom, isDark, codeBg: srcCodeBg});
                    return spellMarkedView ?? (
                        <CodeViewSurface
                            rulerColumn={rulerColumn}
                            rulerLineWidth={rulerLineWidth}
                            isDark={isDark}
                            spellIssues={viewSpellIssues}
                            onIgnoreSpell={ignoreSpellWord}
                            onReplaceSpell={replaceSpellWord}
                            onReplaceSpellOnce={(w, s, l, c) => replaceSpellWordAt(w, s, l, c)}
                            wrap={htmlWrap}
                            text={content}
                            metricsKey={`html-src-${zoom}-${content.length}-${spellIssues.length}-${htmlWrap}`}
                            fillBg={srcCodeBg}
                        >
                            {/* mode-switch fix: worker-backed render (see the rawText twin's comment). */}
                            <WorkerOrPlainHighlightBlock
                                useWorker={viewWorker}
                                code={content}
                                language="markup"
                                rsStyle={srcRsStyle}
                                showLineNumbers
                                startingLineNumber={1}
                                wordWrap={htmlWrap}
                                codeBg={srcCodeBg}
                                fontSize={13 * zoom}
                                lineHeight={lineHeight}
                                letterSpacing={letterSpacing ? letterSpacing : 0}
                                isDark={isDark}
                                gutterDigits={htmlDigits}
                                customStyle={htmlSourceStyles.customStyle}
                                lineNumberStyle={htmlSourceStyles.lineNumberStyle}
                                fallback={
                                    <SyntaxHighlighter
                                        language="markup"
                                        style={srcRsStyle}
                                        showLineNumbers
                                        wrapLongLines={htmlWrap}
                                        customStyle={htmlSourceStyles.customStyle}
                                        lineNumberStyle={htmlSourceStyles.lineNumberStyle}
                                        codeTagProps={{style: {fontFamily: "var(--font-jb-mono), monospace"}}}
                                    >{content}</SyntaxHighlighter>
                                }
                            />
                        </CodeViewSurface>
                    );
                }
                if (htmlLayout === "split") {
                    /* mode-switch fix: the shared style pair — the split pane's
                     * all-around padding, no gutter. */
                    const htmlSplitStyles = BuildSourceViewStyles({zoom, isDark, codeBg: srcCodeBg, allAroundPadding: true});
                    return (
                        <div className="lg:grid lg:grid-cols-2 h-full min-h-[400px]">
                            <div className="lg:border-r border-border overflow-auto">
                                {spellMarkedView ?? (
                                    <CodeViewSurface
                                        rulerColumn={rulerColumn}
                                        rulerLineWidth={rulerLineWidth}
                                        isDark={isDark}
                                        spellIssues={htmlWrap ? [] : viewSpellIssues}
                                        onIgnoreSpell={ignoreSpellWord}
                                        onReplaceSpell={replaceSpellWord}
                                        onReplaceSpellOnce={(w, s, l, c) => replaceSpellWordAt(w, s, l, c)}
                                        wrap={htmlWrap}
                                        text={content}
                                        metricsKey={`html-split-${zoom}-${content.length}-${htmlWrap}`}
                                        fillBg={srcCodeBg}
                                    >
                                        {/* mode-switch fix: worker-backed render (see the rawText twin's comment); this pane keeps NO line numbers. */}
                                        <WorkerOrPlainHighlightBlock
                                            useWorker={viewWorker}
                                            code={content}
                                            language="markup"
                                            rsStyle={srcRsStyle}
                                            showLineNumbers={false}
                                            startingLineNumber={1}
                                            wordWrap={htmlWrap}
                                            codeBg={srcCodeBg}
                                            fontSize={13 * zoom}
                                            lineHeight={lineHeight}
                                            letterSpacing={letterSpacing ? letterSpacing : 0}
                                            isDark={isDark}
                                            customStyle={htmlSplitStyles.customStyle}
                                            fallback={
                                                <SyntaxHighlighter
                                                    language="markup"
                                                    style={srcRsStyle}
                                                    wrapLongLines={htmlWrap}
                                                    customStyle={htmlSplitStyles.customStyle}
                                                    codeTagProps={{style: {fontFamily: "var(--font-jb-mono), monospace"}}}
                                                >{content}</SyntaxHighlighter>
                                            }
                                        />
                                        </CodeViewSurface>
                                )}
                            </div>
                            <iframe
                                srcDoc={htmlPreviewDoc}
                                title={fileName}
                                sandbox="allow-same-origin"
                                className="w-full h-full min-h-[400px] bg-white"
                                style={{border: 0}}
                            />
                        </div>
                    );
                }
                return (
                    <iframe
                        srcDoc={htmlPreviewDoc}
                        title={fileName}
                        sandbox="allow-same-origin"
                        className="w-full h-full min-h-[400px] bg-white"
                        style={{border: 0}}
                    />
                );
            }
            /*.sql files get the graphical schema view —
CREATE TABLE / FOREIGN KEY statements
parsed client-side into the same ER diagram the SQLite
workbench renders (zoom +.svg export), with the highlighted
DDL one tab away. Files without any CREATE TABLE keep the
plain highlighted view. */
            if (fileKind === "sql" && sqlSchema && sqlSchema.tables.length > 0) {
                return <SqlSchemaView schema={sqlSchema} rawView={spellMarkedView ?? rawText} fileName={fileName}
                                      fontScale={zoom}/>;
            }
            /* .diff / .patch files ("visualized like git files"
               round): the PATCH view parses the unified diff and renders
               it git-style — per-file section cards, colored +/− rows
               with old/new line-number gutters, hunk bands and word-level
               intra-line highlights — with a persisted Patch ⇄ Source
               toggle (Source keeps the diff-grammar coloring and this
               surface's spell zigzags). Files that do not parse as a
               patch fall back to Source inside the component itself. */
            if (/\.(diff|patch)$/i.test(fileName)) {
                return (
                    <DiffFileView
                        content={content}
                        fileName={fileName}
                        sourceView={spellMarkedView ?? rawText}
                        fontScale={zoom}
                    />
                );
            }
            return spellMarkedView ?? rawText;
        }


        // CSV / TSV — (rich preview). The old viewer split rows
        // on a bare comma (no quoted-field handling, no sorting, no
        // pagination, everything crammed into one endless <table>). Now
        // the SAME sortable + paginated table the DataFileBrowser uses
        // renders it: proper quoted-CSV parsing, sticky header, "View
        // raw" fallback, page-size 50. The content is already fetched
        // client-side, so the preview appears with zero extra latency —
        // no Python spawn, unlike .xlsx/.parquet.
        if (fileKind === "csv") {
            // the editable GRID — full spreadsheet editing
            // (type in cells, add/remove rows & columns, undo) with text
            // saves through the normal file-write path.
            if (gridEdit && onSaveEdit && !locked) {
                return (
                    <CsvGridEditor
                        text={content}
                        fileName={fileName}
                        folderSlug={folderSlug}
                        fileSlug={fileSlug}
                        onSaveText={(next) => {
                            setSaving(true);
                            onSaveEdit(next, {folderSlug, fileSlug})
                                .then(() => setContent(next))
                                .catch(() => undefined)
                                .finally(() => setSaving(false));
                        }}
                        fontScale={zoom}
                    />
                );
            }
            return (
                <div className="p-4">
                    <CsvTableView text={content} truncated={contentTruncated} fontScale={zoom}/>
                </div>
            );
        }

        // Spreadsheet (.xlsx /.xls /.parquet /.feather) —
        // (unsupported-file-type fix). The browser cannot parse these
        // natively, so the table is read server-side by /api/data-sheet
        // (fixed pandas reader) through the SAME SheetDataView the
        // DataFileBrowser uses — sortable columns, pagination and, for
        // workbooks, a sheet-tab selector. `fileSlug` addresses NESTED
        // spreadsheets too (the slug encodes the relative path).
        if (fileKind === "spreadsheet") {
            // grid edit for binary spreadsheets too — the
            // sheet is read once via /api/data-sheet when the mode opens,
            // edited in the browser, and saved through /api/data-sheet-write
            // (pandas; a pre-save local-history snapshot is taken there).
            if (gridEdit && !locked) {
                if (sheetForGridError) {
                    return (
                        <div className="p-6 text-xs text-destructive space-y-2">
                            <p>Could not load the sheet for editing: {sheetForGridError}</p>
                            {sheetMissingPkg && (
                                <div className="flex flex-wrap items-center gap-2">
                                    {/* installs into the CONFIGURED env, then re-runs the
                      grid-edit fetch above (the error state is cleared so
                      the effect re-fires — the view refreshes itself). */}
                                    <PipInstallButton
                                        module={sheetMissingPkg}
                                        label={`Install ${sheetMissingPkg} & retry`}
                                        onInstalled={() => {
                                            setSheetForGridError(null);
                                            setSheetMissingPkg(null);
                                            setSheetRetryNonce((n) => n + 1);
                                        }}
                                    />
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        className="h-7 text-xs"
                                        onClick={() => {
                                            setSheetForGridError(null);
                                            setSheetMissingPkg(null);
                                            setSheetRetryNonce((n) => n + 1);
                                        }}
                                        title="Re-read the sheet right now — the grid shows its loading line while it re-reads"
                                    >
                                        Retry
                                    </Button>
                                </div>
                            )}
                            <Button variant="outline" size="sm" className="h-7 text-xs"
                                    onClick={() => setGridEdit(false)}>
                                Back To The Table View
                            </Button>
                        </div>
                    );
                }
                if (sheetForGrid) {
                    // The sheet is KEPT after save (the grid keeps showing the
                    // data — onSaved used to null it, which recomputed the
                    // editor's `initial` from an undefined sheet and WIPED the
                    // grid to empty right after a successful save). The sheet
                    // resets on file change as always.
                    return (
                        <CsvGridEditor
                            sheet={sheetForGrid}
                            fileName={fileName}
                            folderSlug={folderSlug}
                            fileSlug={fileSlug}
                            fontScale={zoom}
                        />
                    );
                }
                return (
                    <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
                        <Loader2 className="size-3.5 animate-spin"/> Reading {fileName} for editing…
                    </div>
                );
            }
            return (
                <div className="p-4 space-y-3">
                    {/* DuckDB auto-offer — analytical files (parquet / feather)
              get a one-click jump into the SQL workbench, where full
              SQL (window functions, joins) runs straight over the
              file. */}
                    {/\.(parquet|feather)$/i.test(fileName) && (
                        <div
                            className="flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs">
                            <Database className="size-3.5 shrink-0 text-emerald-500"/>
                            <span className="flex-1 text-muted-foreground">
                Analytical file — query it with full SQL (joins, window functions) in the DuckDB workbench.
              </span>
                            <Button
                                size="sm"
                                className="h-7 gap-1.5 text-xs shrink-0"
                                onClick={() => {
                                    window.dispatchEvent(
                                        new CustomEvent("praxam:open-duckdb", {
                                            detail: {fileSlug, fileName},
                                        })
                                    );
                                }}
                                title="Open this file in the DuckDB workbench — SQL over parquet/csv/feather with a result grid and export"
                            >
                                <Database className="size-3.5"/> DuckDB Workbench
                            </Button>
                        </div>
                    )}
                    <SheetDataView
                        folderSlug={folderSlug}
                        name={fileName}
                        fileSlug={fileSlug || undefined}
                        title={fileName}
                        fontScale={zoom}
                    />
                </div>
            );
        }

        // Image — skeleton until the <img> bitmap is DECODED (the
        // toolbox gates onLoaded on the img.decode() promise, not just
        // onLoad — the click-time prefetch warms the HTTP cache, so this
        // is usually instant on re-opens). the ImageToolbox adds
        // cursor-anchored wheel zoom / pan / rotate, the pixel probe,
        // compare (side-by-side + blink) and crop-to-PNG around the same
        // image. A load failure surfaces as an error card (onError),
        // never an eternal skeleton.
        if (fileKind === "image") {
            return (
                <MediaStage
                    kind="image"
                    fileName={fileName}
                    ready={mediaLoaded}
                    error={mediaError}
                    onMediaError={setMediaError}
                    skeleton={<Skel className="h-64 w-full max-w-lg rounded-lg"/>}
                >
                    <ImageToolbox
                        src={fileUrl}
                        fileName={fileName}
                        siblings={siblingImages ?? []}
                        onLoaded={() => revealSurface(() => setMediaLoaded(true))}
                        onError={() =>
                            setMediaError(`Could not load ${fileName} — the browser could not fetch or decode the image (missing file or unsupported format).`)
                        }
                        controlledZoom={zoom}
                        onZoomChange={(z) => applyZoom(z)}
                    />
                </MediaStage>
            );
        }

        // Video — skeleton until the first frame decodes.
        // MediaTools adds playback speed, frame stepping, grab-frame → PNG
        // and the trim/export dialog (ffmpeg, best-effort).
        if (fileKind === "video") {
            return (
                <MediaStage
                    kind="video"
                    fileName={fileName}
                    ready={mediaLoaded}
                    error={mediaError}
                    onMediaError={setMediaError}
                    skeleton={
                        <div className="relative w-full max-w-2xl aspect-video overflow-hidden rounded-lg bg-muted/90">
                            <Skel className="absolute inset-0"/>
                            <div className="absolute inset-x-3 bottom-3 space-y-1.5">
                                <Skel className="h-1.5 w-full rounded-full"/>
                                <div className="flex items-center gap-2">
                                    <Skel className="size-2.5 rounded-full"/>
                                    <Skel className="h-2 w-16"/>
                                    <Skel className="ml-auto h-2 w-10"/>
                                </div>
                            </div>
                        </div>
                    }
                >
                    <MediaTools
                        src={fileUrl}
                        fileName={fileName}
                        folderSlug={folderSlug}
                        fileSlug={fileSlug}
                        onLoaded={() => revealSurface(() => setMediaLoaded(true))}
                        onError={() =>
                            setMediaError(`Could not load ${fileName} — the browser could not fetch or decode the video (missing file or unsupported codec).`)
                        }
                    />
                </MediaStage>
            );
        }

        // Audio — skeleton bars until playback is possible.
        // the audio player is its own component (audio-tools.tsx) — the
        // waveform-centric transport with the A–B loop, level meter and
        // decoded channel/sample-rate footer, split from the video tools.
        // Load failures reach the MediaStage error card through the
        // CAPTURE-phase error listener (audio-tools is shared and reports
        // no onError prop; media error events traverse ancestors on the
        // capture path even though they never bubble).
        if (fileKind === "audio") {
            return (
                <MediaStage
                    kind="audio"
                    fileName={fileName}
                    ready={mediaLoaded}
                    error={mediaError}
                    onMediaError={setMediaError}
                    skeleton={
                        <div className="w-full max-w-md px-4">
                            <div className="flex items-end justify-center gap-1 h-20">
                                {Array.from({length: 24}).map((_, i) => (
                                    <Skel
                                        key={i}
                                        className="flex-1"
                                        style={{height: `${20 + ((i * 29) % 60)}%`, animationDelay: `${i * 45}ms`}}
                                    />
                                ))}
                            </div>
                        </div>
                    }
                >
                    <AudioTools
                        src={fileUrl}
                        fileName={fileName}
                        folderSlug={folderSlug}
                        fileSlug={fileSlug}
                        onLoaded={() => revealSurface(() => setMediaLoaded(true))}
                    />
                </MediaStage>
            );
        }

        // PDF — document-page skeleton until the iframe loads.
        //: the PdfTools wrapper adds the thumbnail sidebar + jump,
        // in-document text search, extract-to-clipboard and rotate-view
        // (capabilities probed per machine — poppler, best-effort).
        // (An iframe fires onLoad even for an error response, so the
        // reveal can never hang on a broken PDF.)
        if (fileKind === "pdf") {
            return (
                <MediaStage
                    kind="pdf"
                    fileName={fileName}
                    ready={mediaLoaded}
                    error={mediaError}
                    onMediaError={setMediaError}
                    skeleton={
                        <div className="w-full max-w-2xl rounded-md border bg-background p-6 space-y-2 shadow-sm">
                            <Skel className="h-5 w-1/2 mb-4"/>
                            {Array.from({length: 9}).map((_, i) => (
                                <Skel key={i} className="h-3"
                                      style={{width: `${58 + ((i * 41) % 36)}%`, animationDelay: `${i * 55}ms`}}/>
                            ))}
                        </div>
                    }
                >
                    <PdfTools
                        src={fileUrl}
                        fileName={fileName}
                        folderSlug={folderSlug}
                        fileSlug={fileSlug}
                        onLoaded={() => revealSurface(() => setMediaLoaded(true))}
                    />
                </MediaStage>
            );
        }

        // ipynb — the EDITABLE notebook view. Per-cell
        // edit (inline textarea), per-cell Run (isolated /api/run with the
        // cell's source — the file on disk is untouched), whole-notebook
        // Save through the normal file-save flow. Falls back to raw JSON
        // when the document doesn't parse.
        if (fileKind === "ipynb") {
            try {
                JSON.parse(content);
                return (
                    <NotebookView
                        content={content}
                        folderSlug={folderSlug}
                        fileSlug={fileSlug}
                        onSaveEdit={onSaveEdit}
                        // the notebook reports its own dirty
                        // state upward — per-cell edits used to never reach the
                        // tab/tree switch guard (the “Unsaved changes” popup never
                        // fired for .ipynb).
                        onDirtyChange={setNbDirty}
                    />
                );
            } catch {
                return (
                    <pre className="p-4 text-xs font-mono whitespace-pre-wrap">{content}</pre>
                );
            }
        }

        // ── .http / .rest — the REST API client workbench ──────────────
        // A request builder over the file's requests:
        // method/URL/headers/body editor, {{variable}} environments, a
        // response pane with status/time/size + JSON inspector, history
        // and collections. Edits serialize back to the .http source.
        if (fileKind === "http" || /\.(http|rest)$/i.test(fileName)) {
            return (
                <div className="flex flex-col h-full min-h-0">
                    <ApiClientWorkbench
                        folderSlug={folderSlug}
                        fileSlug={fileSlug}
                        fileName={fileName}
                        content={content}
                        onSaved={(next) => {
                            void (async () => {
                                try {
                                    if (onSaveEdit) {
                                        await onSaveEdit(next, {folderSlug, fileSlug});
                                    } else {
                                        await fetch("/api/file-write", {
                                            method: "POST",
                                            headers: {"Content-Type": "application/json"},
                                            body: JSON.stringify({folder: folderSlug, fileName, content: next}),
                                        });
                                    }
                                    setContent(next);
                                    toast({title: "Saved", description: `${fileName} updated.`, variant: "success"});
                                } catch (err) {
                                    toast({
                                        title: "Save failed",
                                        description: (err as Error).message,
                                        variant: "destructive"
                                    });
                                }
                            })();
                        }}
                    />
                </div>
            );
        }

        // sqlite —.db/.sqlite files open a schema overview card
        // (table cards, row counts, PK/FK markers) with a one-click jump
        // into the SQL workbench (schema diagram + read-only queries).
        // Replaces the old "Unsupported file type" card for databases.
        if (fileKind === "sqlite") {
            return (
                <DbFileViewer
                    folderSlug={folderSlug}
                    fileSlug={fileSlug}
                    fileName={fileName}
                    onOpenWorkbench={onOpenWorkbench ?? undefined}
                    fontScale={zoom}
                    onSchemaMeta={setDbMeta}
                    refreshSignal={dbRefreshNonce}
                />
            );
        }

        // Compressed archives — .zip / .tar / .tar.gz / .tgz / .gz / .rar /
        // .7z get a real viewer card (entry listing + extract options /
        // decompress). The branch mounts ArchiveTools IMMEDIATELY behind a
        // full-cover archive-shaped skeleton overlay (MediaStage) — the
        // lazy chunk download AND the /api/archive listing fetch run
        // behind it — and the overlay clears only when the component
        // reports ready (the listing array parsed, an error, or its
        // unsupported / decompress card). Before this, the generic gate
        // cleared contentLoading on a fixed timer: the skeleton vanished
        // while the chunk was still streaming and the pane went blank
        // (the "no skeleton for archives" report), and nothing verified
        // the listing before revealing.
        if (isArchiveFileName(fileName)) {
            return (
                <MediaStage
                    kind="archive"
                    fileName={fileName}
                    ready={archiveReady}
                    skeleton={<ArchiveListingSkeleton/>}
                >
                    <ArchiveTools
                        fileName={fileName}
                        folderSlug={folderSlug}
                        fileSlug={fileSlug}
                        onReady={revealArchive}
                    />
                </MediaStage>
            );
        }

        // ── Binary / unknown — the HEX EDITOR ─────────────────────────
        // .bin / .dat / .dll / .exe and every other unknown kind open in
        // the binary inspector (hex + ASCII columns, offset navigation,
        // search, guarded in-place byte editing) instead of the old raw
        // "Unsupported file type" card. The download affordance moves
        // into the toolbar (it was always there too).
        return (
            <div className="flex flex-col h-full min-h-0">
                <HexEditor
                    folderSlug={folderSlug}
                    fileSlug={fileSlug}
                    fileName={fileName}
                />
            </div>
        );
    };

    // Fetch the sheet data when grid edit opens on a binary spreadsheet.
    // `sheetRetryNonce` — bumped by the card's Install-&-retry / Retry
    // buttons (clearing the error state re-runs this effect, and the
    // nonce rides the URL as a cache-buster so the re-read never gets
    // the STALE "missing package" response from the browser HTTP cache;
    // the NEXT missing package is reported in place, no page refresh).
    const [sheetRetryNonce, setSheetRetryNonce] = React.useState(0);
    React.useEffect(() => {
        if (!gridEdit || fileKind !== "spreadsheet" || sheetForGrid || sheetForGridError) return;
        let cancelled = false;
        void (async () => {
            try {
                const url = `/api/data-sheet?folder=${encodeURIComponent(folderSlug)}&file=${encodeURIComponent(fileSlug)}${interpreterQuery()}&_r=${sheetRetryNonce}`;
                const res = await fetch(url, {cache: "no-store"});
                const json = await res.json();
                if (cancelled) return;
                if (!res.ok || !json.ok) {
                    setSheetForGridError(json.error ?? `HTTP ${res.status}`);
                    setSheetMissingPkg(
                        typeof json.missing === "string"
                            ? json.missing
                            : /missing the "([A-Za-z0-9_.-]+)" package/.exec(String(json.error ?? ""))?.[1] ?? null
                    );
                } else {
                    // Keep the FULL workbook shape (totalRows/totalCols/sheets) —
                    // the grid editor needs it to refuse a save that would
                    // replace a bigger workbook / multi-sheet file with the
                    // truncated preview grid.
                    setSheetForGrid({
                        columns: json.columns ?? [],
                        rows: json.rows ?? [],
                        totalRows: typeof json.totalRows === "number" ? json.totalRows : undefined,
                        totalCols: typeof json.totalCols === "number" ? json.totalCols : undefined,
                        sheets: Array.isArray(json.sheets) ? json.sheets : undefined,
                        sheet: typeof json.sheet === "string" ? json.sheet : undefined,
                    });
                    setSheetMissingPkg(null);
                }
            } catch (err) {
                if (!cancelled) setSheetForGridError((err as Error).message);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [gridEdit, fileKind, folderSlug, fileSlug, sheetForGrid, sheetForGridError, sheetRetryNonce]);

    // Edit button only shown for editable kinds (html too —
    // its view mode is the sandboxed iframe preview).
    // this second list had drifted from the render-path
    // list above — ruby / php / go and ALL SIX
    // registry languages were missing, so those files VIEWED fine but
    // never offered the Edit button. Both lists now match exactly.
    const editableKind = EDITABLE_TEXT_KINDS.includes(fileKind);

    // ─── toolbar actions ────────────────────────────────────
    /** Per-kind zoom cluster (persisted per FileKind — “CSV at 13px,
     * markdown at 16px — remembered”). RESTYLED into the SAME bordered
     * segmented control the Python editor's zoom uses —
     * − / level / + in one rounded-md border group.
     *
     * MEDIA KINDS (image / video / audio / pdf / unknown binaries) hide
     * the cluster entirely — their surfaces carry their own zoom / fit
     * controls (the image toolbox, the pdf viewer), so a dead font-zoom
     * control that never changed anything is gone. */
    const zoomableKind =
        fileKind !== "image" &&
        fileKind !== "video" &&
        fileKind !== "audio" &&
        fileKind !== "pdf" &&
        fileKind !== "other";
    const zoomActions = zoomableKind ? (
        <div className="flex items-center rounded-md border overflow-hidden h-8 shrink-0" role="group"
             aria-label="Viewer zoom">
            <button
                type="button"
                onClick={() => applyZoom(Math.max(0.6, Math.round((zoom / 1.15) * 100) / 100))}
                className="flex items-center justify-center w-8 h-full text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
                title="Zoom out (min 60%) — scales this file kind's view and edit modes alike"
                aria-label="Zoom out"
            >
                <ZoomOut className="size-3.5"/>
            </button>
            <span className="text-[10px] font-mono w-10 text-center text-muted-foreground tabular-nums select-none"
                  title="Zoom level for this file kind (persisted per kind)">
        {Math.round(zoom * 100)}%
      </span>
            <button
                type="button"
                onClick={() => applyZoom(Math.min(2.5, Math.round((zoom * 1.15) * 100) / 100))}
                className="flex items-center justify-center w-8 h-full border-l text-muted-foreground hover:bg-accent hover:text-foreground transition-colors"
                title="Zoom in (max 250%) — scales this file kind's view and edit modes alike"
                aria-label="Zoom in"
            >
                <ZoomIn className="size-3.5"/>
            </button>
        </div>
    ) : null;

    /** The lock chip replaces every editing affordance when the file is
     *  locked read-only (explorer “Lock read-only”). */
    /** The open file's FORMATTABLE-KIND entry — drives the view-mode
     *  right-click "Formatting ▸" submenu (auto-hides when the kind has
     *  no formatter — no empty submenus) and the edit-mode gate. */
    const fmtKindEntry = formattableKindFor(fileKind);
    const lockChip = locked ? (
        <span
            className="inline-flex items-center gap-1 h-8 px-2 rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-400 text-xs"
            title="This file is locked read-only — unlock it from the explorer's right-click menu"
        >
      <Lock className="size-3.5"/> Locked
    </span>
    ) : null;

    /** Database files get a direct SQL workbench button + Refresh
     *  schema + EDIT DATABASE (opens the workbench straight in write
     *  mode on the visual schema editor), sitting NEXT TO THE ZOOM in
     *  the one shared header (the affordances the old second header
     *  row carried — combined into this row, no duplication). */
    const dbActions =
        (fileKind === "sqlite" || (fileKind === "other" && /\.(db|sqlite3?|db3)$/i.test(fileName))) && onOpenWorkbench ? (
            <React.Fragment>
                <Button variant="outline" size="sm" onClick={() => setDbRefreshNonce((n) => n + 1)} className="h-8 gap-1.5 text-xs"
                        title="Re-read the schema of this database — every tab (diagram / tables / relations / ORM / DDL) refreshes">
                    <RotateCw className="size-3.5"/><span className="hidden sm:inline">Refresh schema</span>
                </Button>
                <Button variant="default" size="sm" onClick={() => onOpenWorkbench(undefined, "schema", true)} className="h-8 gap-1.5 text-xs"
                        title="Edit this database — opens the SQL workbench straight in write mode on the visual schema editor (create / rename / drop tables and columns, GUI CRUD on the data grid). Saving refreshes every tab of this viewer.">
                    <Pencil className="size-3.5"/><span className="hidden sm:inline">Edit database</span>
                </Button>
                <Button variant="ghost" size="sm" onClick={() => onOpenWorkbench()} className="h-8 gap-1.5 text-xs"
                        title="Open the SQLite SQL workbench — SQL editor, schema diagram, Data grid (GUI CRUD) and the visual schema editor (write mode is a toggle, off by default)">
                    <Braces className="size-3.5"/><span className="hidden sm:inline">SQL Workbench</span>
                </Button>
            </React.Fragment>
        ) : null;

    /* the CONSOLIDATED HTML toolbar — every HTML option
   * in ONE cluster (mode: Preview | Split | Source; word-wrap; and
   * in edit mode a beautify). Works in BOTH read and edit mode; the
   * mode drives the render branches above. Download stays in the
   * shared header (every kind has it). */
    const htmlActions = fileKind === "html" ? (
        <React.Fragment>
      <span className="hidden md:inline-flex items-center rounded-md border bg-muted/40 text-[10px] leading-none"
            role="group" aria-label="HTML view mode">
        {([
            ["preview", "Preview", Eye, "The rendered page in a sandboxed iframe"],
            ["split", "Split", Columns2, "Source beside the live preview"],
            ["source", "Source", Code2, "Syntax-highlighted markup (view-source)"],
        ] as const).map(([mode, label, Icon, title]) => (
            <button
                key={mode}
                type="button"
                onClick={() => setHtmlLayout(mode)}
                title={title}
                aria-pressed={htmlLayout === mode}
                className={cn(
                    "inline-flex items-center gap-1 px-2 h-8 text-xs first:rounded-l-md last:rounded-r-md",
                    htmlLayout === mode
                        ? "bg-primary/15 text-primary font-medium"
                        : "text-muted-foreground hover:bg-muted"
                )}
            >
                <Icon className="size-3.5"/>
                <span className="hidden lg:inline">{label}</span>
            </button>
        ))}
      </span>
            <Button
                variant={htmlWrap ? "default" : "ghost"}
                size="sm"
                className="h-8 px-2 text-xs"
                onClick={() => setHtmlWrap((v) => !v)}
                title="Wrap long source lines (no horizontal scrolling)"
                aria-label="Toggle word wrap"
            >
                <WrapText className="size-3.5"/>
            </Button>
            {editMode && !locked && (
                <Button
                    variant="ghost"
                    size="sm"
                    className="h-8 gap-1.5 text-xs"
                    onClick={() => {
                        // A format is ALWAYS its own undo group — zero the
                        // coalescing window so handleEditChange snapshots the
                        // pre-format buffer (Ctrl+Z pops back to it).
                        const out = formatAnySource("html", "format", editContent, loadSettings());
                        if (out !== editContent) {
                            undoHistoryRef.current.breakCoalescing();
                            handleEditChange(out);
                        }
                    }}
                    title="Beautify the markup — one line per block element, inline content merged, script/pre contents untouched (Ctrl+Z undoes)"
                >
                    <Wand2 className="size-3.5 text-emerald-500"/>
                    <span className="hidden sm:inline">Format</span>
                </Button>
            )}
        </React.Fragment>
    ) : null;

    /** Data-file actions: chart preview + transform pipeline (CSV/TSV
     *  text tables) and the editable-grid toggle (csv + spreadsheets). */
    const dataActions = (
        <React.Fragment>
            {fileKind === "csv" && onOpenChart && (
                <Button variant="ghost" size="sm" onClick={onOpenChart} className="h-8 gap-1.5 text-xs"
                        title="Chart preview — pick X/Y columns, get an instant chart + a matplotlib snippet">
                    <BarChart3 className="size-3.5"/><span className="hidden sm:inline">Chart</span>
                </Button>
            )}
            {fileKind === "csv" && onOpenTransform && (
                <Button variant="ghost" size="sm" onClick={onOpenTransform} className="h-8 gap-1.5 text-xs"
                        title="Transform pipeline — chain filter / sort / group / pivot / join steps with a live preview">
                    <Workflow className="size-3.5"/><span className="hidden sm:inline">Transform</span>
                </Button>
            )}
            {(fileKind === "csv" || fileKind === "spreadsheet") && onSaveEdit && !locked && (
                <Button
                    variant={gridEdit ? "default" : "ghost"}
                    size="sm"
                    className="h-8 gap-1.5 text-xs"
                    onClick={() => {
                        if (!gridEdit && fileKind === "spreadsheet") {
                            setSheetForGrid(null);
                            setSheetForGridError(null);
                        }
                        setGridEdit((g) => !g);
                    }}
                    title="Edit as a grid — type in cells, add/remove rows & columns, undo, save back"
                >
                    <Table2 className="size-3.5"/><span
                    className="hidden sm:inline">{gridEdit ? "Table view" : "Edit grid"}</span>
                </Button>
            )}
        </React.Fragment>
    );

    /** Config validation (yaml / toml / ini). */
    const validateAction = canValidateKind(fileKind, fileName) ? (
        <Button variant="ghost" size="sm" onClick={() => void runValidation()} disabled={validation?.busy}
                className="h-8 gap-1.5 text-xs"
                title="Validate this file with the real parser (PyYAML / tomllib / configparser) — issues jump to their line">
            {validation?.busy ? <Loader2 className="size-3.5 animate-spin"/> : <ShieldCheck className="size-3.5"/>}
            <span className="hidden sm:inline">Validate</span>
        </Button>
    ) : null;

    /** MARKDOWN VIEW-SIDE sub-mode toggle — Preview (rendered) |
     *  Source (highlighted raw, read-only). The Edit side (the studio)
     *  is reached through the file-level View | Edit control like every
     *  other kind. The body remounts per mode (the keyed fragment in
     *  the final return) so no layout transition artifacts survive a
     *  switch. */
    const mdBodyScrollRef = React.useRef<HTMLDivElement | null>(null);
    /* ─── SESSION-CAPTURE imperative handle (the CodeViewer's twin) ───
     * The page's dirty-buffer capture (the 4 s interval + beforeunload)
     * and the F5 restore used to cover ONLY the Python CodeViewer —
     * a non-Python file with unsaved edits (markdown studio, .sql,
     * .json, plain text) lost them on a hard close while identical
     * Python edits survived. Same contract as the CodeViewerHandle:
     * getEditState returns the buffer only when it is DIRTY (edit mode
     * and different from the loaded content), restoreEditState feeds a
     * stored buffer back in (guarded like the Python editor: only into
     * a viewer the user has not started editing). */
    React.useImperativeHandle(ref, () => ({
        getEditState: () => {
            const ta = editTextareaRef.current;
            const dirty = editModeRef.current && editContentRef.current !== viewContentRef.current;
            return {
                content: dirty ? editContentRef.current : null,
                caret: ta && editModeRef.current ? ta.selectionStart : 0,
                scrollTop: mdBodyScrollRef.current?.scrollTop ?? 0,
            };
        },
        restoreEditState: (state) => {
            const viewContent = viewContentRef.current ?? "";
            if (!state.content || state.content === viewContent) return;
            // Enter edit mode + apply the buffer through the SAME path
            // a programmatic edit uses (the snippet insert's proven
            // sequence): handleEditChange records the undo boundary —
            // the disk text is the snapshot, so the first Ctrl+Z steps
            // back to it, exactly like a restored Python buffer.
            setEditMode(true);
            handleEditChangeRef.current?.(state.content);
            requestAnimationFrame(() => {
                const ta = editTextareaRef.current;
                if (ta && state.caret !== undefined) {
                    const at = Math.min(state.caret, ta.value.length);
                    ta.setSelectionRange(at, at);
                }
                if (state.scrollTop && mdBodyScrollRef.current) {
                    mdBodyScrollRef.current.scrollTop = state.scrollTop;
                }
            });
        },
        isEditMode: () => editModeRef.current,
    }), []);
    const mdModeButton = (mode: "preview" | "source", icon: React.ReactNode, label: string, title: string) => (
        <button
            type="button"
            onClick={() => {
                setMdViewMode(mode);
                requestAnimationFrame(() => {
                    mdBodyScrollRef.current?.scrollTo({top: 0});
                });
            }}
            title={title}
            aria-pressed={mdViewMode === mode}
            className={cn(
                "inline-flex h-7 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors",
                mdViewMode === mode
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                    : "text-muted-foreground hover:bg-muted/60 hover:text-foreground"
            )}
        >
            {icon} {label}
        </button>
    );
    const mdModeActions =
        fileKind === "markdown" && !editMode ? (
            <div className="flex items-center gap-0.5 rounded-md border bg-background p-0.5" role="group"
                 aria-label="Markdown view mode">
                {mdModeButton("preview", <Eye
                    className="size-3.5"/>, "Preview", "Rendered view — prose, front-matter card, highlighted code fences, mermaid diagrams")}
                {mdModeButton("source", <Code2
                    className="size-3.5"/>, "Source", "Syntax-highlighted Markdown source (read-only) — Edit opens the studio")}
            </div>
        ) : null;

    /* ── the Tools ▸ menu for MEDIA files ──────────────────
The Developer-toolbox suites (20-30 image
tools, the video suite, the PDF suite) are LINKED when the
file is open in the view/edit UIs. Every applicable tool is one
click away and OPENS WITH THIS FILE PRELOADED (the
praxam:open-toolbox event + the toolbox preload context). */
    const openToolboxTool = React.useCallback(
        (toolId: string) => {
            if (!fileUrl) return;
            window.dispatchEvent(
                new CustomEvent("praxam:open-toolbox", {
                    detail: {toolId, url: fileUrl, fileName, fileSlug, folderSlug},
                })
            );
        },
        [fileUrl, fileName, fileSlug, folderSlug]
    );
    const toolMenuFor = (category: string, subtitle?: string) => (
        <DropdownMenuSub>
            <DropdownMenuSubTrigger className="gap-2 cursor-pointer"
                                    title={subtitle ?? `Every ${category} tool — the file you have open is preloaded automatically`}>
                <Wand2 className="size-3.5 text-emerald-500 shrink-0"/>
                <span className="flex-1">{category}</span>
                <span className="ml-auto text-[10px] text-muted-foreground">
          {toolboxToolsForCategory(category).length}
        </span>
            </DropdownMenuSubTrigger>
            <DropdownMenuSubContent className="max-h-[60vh] overflow-y-auto w-56">
                {toolboxToolsForCategory(category).map((t) => (
                    <DropdownMenuItem key={t.id} onClick={() => openToolboxTool(t.id)} className="gap-2 cursor-pointer"
                                      title={`Open "${t.label}" with ${fileName} preloaded`}>
                        <Wand2 className="size-3 shrink-0 text-muted-foreground"/>
                        <span className="flex-1">{t.label}</span>
                    </DropdownMenuItem>
                ))}
            </DropdownMenuSubContent>
        </DropdownMenuSub>
    );
    const mediaToolCategories: string[] =
        fileKind === "image"
            ? ["Image Studio", "Image → Text"]
            : fileKind === "video"
                ? ["Video Studio"]
                : fileKind === "audio"
                    ? ["Audio Studio"]
                    : fileKind === "pdf"
                        ? ["PDF Studio"]
                        : [];
    /* audio files link to the dedicated Audio studio
     (its own toolbox category — trim / fade / gain / normalize /
     speed / WAV convert / waveform PNG / metadata / data URL), no
     longer to a whitelisted subset of the Video studio. */
    const mediaToolActions =
        mediaToolCategories.length > 0 && fileUrl ? (
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 gap-1.5 text-xs"
                        title="Open the Developer-toolbox tools for this file — the current file is preloaded automatically"
                    >
                        <Wand2 className="size-3.5 text-emerald-500"/>
                        <span className="hidden sm:inline">Tools</span>
                        <ChevronDown className="size-3"/>
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64">
                    <DropdownMenuLabel className="text-xs text-muted-foreground">
                        {fileKind === "image" ? "Image Tools" : fileKind === "video" ? "Video Tools" : fileKind === "audio" ? "Audio Tools" : "PDF Tools"} — {fileName}
                    </DropdownMenuLabel>
                    {mediaToolCategories.map((cat) => toolMenuFor(cat))}
                    <DropdownMenuSeparator/>
                    <DropdownMenuItem
                        onClick={() => {
                            const firstCat = mediaToolCategories[0];
                            const first = toolboxToolsForCategory(firstCat)[0];
                            if (first) openToolboxTool(first.id);
                        }}
                        className="gap-2 cursor-pointer"
                        title="Open the Developer Toolbox dialog (all 80+ offline tools)"
                    >
                        <Wand2 className="size-3.5 text-emerald-500"/>
                        <span className="flex-1">Open Full Developer Toolbox…</span>
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
        ) : null;

    /** The save-status badge — a SOLID, fully opaque chip (no /alpha
     *  tints, no backdrop reliance) so it reads clearly on every theme.
     *  Shared by the edit-mode header cluster and the Markdown studio
     *  header cluster (it used to live in a translucent bottom bar that
     *  read as washed-out). */
    const editStatusChip = (
        <span
            role="status"
            className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold",
                saveStatus === "saving"
                    ? "border-icon-info bg-icon-info text-white dark:border-icon-info dark:bg-icon-info dark:text-icon-info"
                    : saveStatus === "saved"
                        ? "border-emerald-600 bg-emerald-600 text-white dark:border-emerald-500 dark:bg-emerald-500 dark:text-emerald-950"
                        : "border-amber-600 bg-amber-500 text-amber-950 dark:border-amber-400 dark:bg-amber-400 dark:text-amber-950 shadow-sm"
            )}
            title={
                saveStatus === "idle" || saveStatus === undefined
                    ? "The buffer has changes that are NOT on disk yet — Save (⌘S / Ctrl+S) or the Save button writes it"
                    : undefined
            }
        >
      <span
          aria-hidden
          className={cn(
              "size-1.5 rounded-full",
              saveStatus === "saving"
                  ? "bg-white/90 animate-pulse"
                  : saveStatus === "saved"
                      ? "bg-white/90"
                      : "bg-amber-950 dark:bg-amber-950"
          )}
      />
            {saveStatus === "saving"
                ? "Saving to disk…"
                : saveStatus === "saved"
                    ? "Saved to disk"
                    : "Unsaved edits"}
    </span>
    );

    /** Edit-mode header cluster: Insert ▾ + the status badge + Cancel +
     *  Save — the SAME controls that used to sit in the sticky bottom
     *  bar, now in the top toolbar next to the View/Edit toggle like
     *  the Python editor's Save/Cancel. */
    const editSaveActions = editableKind && editMode && onSaveEdit && !locked ? (
        <React.Fragment>
            {/* ── SMALL-SCREEN GROUPING — the editing cluster (Insert
                blocks, Cancel, Save) collapses into ONE dropdown below
                sm so the toolbar never overlaps on narrow screens. */}
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button
                        variant="ghost"
                        size="sm"
                        className="h-8 gap-1.5 text-xs sm:hidden"
                        title="Editing actions — insert blocks, cancel, save (grouped on small screens)"
                        aria-label="Editing actions"
                    >
                        <Pencil className="size-3.5 text-emerald-500"/>
                        <ChevronDown className="size-3"/>
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60 max-h-[420px] overflow-y-auto sm:hidden">
                    <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                        Editing
                    </DropdownMenuLabel>
                    {insertBlocks.length > 0 && (
                        <>
                            <DropdownMenuLabel className="text-[10px] uppercase tracking-wider text-muted-foreground">
                                Insert a block
                            </DropdownMenuLabel>
                            {insertBlocks.map((b) => (
                                <DropdownMenuItem
                                    key={b.id}
                                    onClick={() => insertBlockAtCaret(b.template)}
                                    className="gap-2 cursor-pointer"
                                    title={b.description}
                                >
                                    <SquarePlus className="size-3 text-emerald-500"/>
                                    <span className="flex-1 truncate">{b.label}</span>
                                </DropdownMenuItem>
                            ))}
                        </>
                    )}
                    <DropdownMenuSeparator/>
                    <DropdownMenuItem onClick={cancelEdit} disabled={saving} className="gap-2 cursor-pointer">
                        <X className="size-3.5"/>
                        Cancel
                    </DropdownMenuItem>
                    <DropdownMenuItem
                        onClick={handleSave}
                        disabled={saving}
                        className="gap-2 cursor-pointer text-emerald-600"
                    >
                        {saving ? <Loader2 className="size-3.5 animate-spin"/> : <Save className="size-3.5"/>}
                        {saving ? "Saving…" : "Save"}
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            {insertBlocks.length > 0 && (
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button
                            variant="ghost"
                            size="sm"
                            className="hidden sm:inline-flex h-8 gap-1.5 text-xs"
                            title="Insert a block at the cursor — heading, table, code fence, ignore preset… (also on right-click)"
                        >
                            <SquarePlus className="size-3.5 text-emerald-500"/>
                            <span className="hidden sm:inline">Insert</span>
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-60 max-h-[420px] overflow-y-auto">
                        {blockCategories(insertBlocks).map((cat) => (
                            <React.Fragment key={cat}>
                                <DropdownMenuLabel
                                    className="text-[10px] uppercase tracking-wider text-muted-foreground">
                                    {cat}
                                </DropdownMenuLabel>
                                {insertBlocks
                                    .filter((b) => b.category === cat)
                                    .map((b) => (
                                        <DropdownMenuItem
                                            key={b.id}
                                            onClick={() => insertBlockAtCaret(b.template)}
                                            className="gap-2 cursor-pointer"
                                            title={b.description}
                                        >
                                            <span className="flex-1 truncate">{b.label}</span>
                                        </DropdownMenuItem>
                                    ))}
                            </React.Fragment>
                        ))}
                    </DropdownMenuContent>
                </DropdownMenu>
            )}
            <span className="hidden sm:inline-flex">{editStatusChip}</span>
            <Button variant="ghost" size="sm" onClick={cancelEdit} disabled={saving}
                    className="hidden sm:inline-flex h-8 gap-1.5 text-xs"
                    title="Discard edits and return to read-only view">
                <X className="size-3.5"/><span>Cancel</span>
            </Button>
            <Button variant="ghost" size="sm" onClick={handleSave} disabled={saving}
                    className="hidden sm:inline-flex h-8 gap-1.5 text-xs text-emerald-600"
                    title="Save the edited file to disk (⌘S / Ctrl+S)">
                {saving ? <Loader2 className="size-3.5 animate-spin"/> :
                    <Save className="size-3.5"/>}<span>{saving ? "Saving…" : "Save"}</span>
            </Button>
        </React.Fragment>
    ) : null;

    /* ── the RUN affordance inside the viewer header ──────
The Run control used to exist only in the TOP toolbar; a.java /.R /.m /.js file opened in the FileViewer with no visible run
button anywhere near it (the “why is the run button hidden
from java, r, m, etc. files?”). The header now carries its own
Run button for every runnable kind, plus a RUNTIME STATUS chip:
green = the interpreter was detected (tooltip: its version),
amber = NOT installed (tooltip: the install hint — “ensure
MATLAB / R is installed in the OS first and tell the user”). */
    const headerRunLanguage = runLanguageForKind(fileKind);
    const headerRunChip =
        headerRunLanguage && headerRunLanguage !== "python" && runStatus ? (
            <span
                className={cn(
                    "h-8 inline-flex items-center gap-1.5 rounded-md border px-2 text-[10px] font-medium",
                    runStatus.ok
                        ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                        : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-400"
                )}
                title={
                    runStatus.ok
                        ? `${runStatus.label} detected${runStatus.version ? ` — ${runStatus.version}` : ""}`
                        : runStatus.installHint || `${runStatus.label} is not installed`
                }
            >
        {runStatus.ok ? (
            <span className="size-1.5 rounded-full bg-emerald-500 shrink-0" aria-hidden="true"/>
        ) : (
            <CircleAlert className="size-3 shrink-0" aria-hidden="true"/>
        )}
                <span className="hidden sm:inline max-w-[130px] truncate">
          {runStatus.ok ? runStatus.label : "not installed"}
        </span>
      </span>
        ) : null;
    const headerRunActions =
        headerRunLanguage && onRun ? (
            <React.Fragment>
                <Button
                    variant="default"
                    size="sm"
                    onClick={onRun}
                    className="h-8 gap-1.5 text-xs font-medium"
                    title={`Run this ${RUNTIME_LABEL_BY_LANGUAGE[headerRunLanguage] ?? headerRunLanguage} file — the output streams into the Output panel below`}
                >
                    <Play className="size-3.5"/>
                    <span className="hidden sm:inline">Run</span>
                </Button>
                {headerRunChip}
            </React.Fragment>
        ) : null;

    /* ─── UNION BAR (the Python bar's design, mirrored here) ─────
  * "unify the following bar for other languages": [stats chip —
  * N Ln + the misspelled count] / File ▾ / AI ▾ / the code-theme
  * picker / Find — then the segmented View|Edit control and the
  * per-kind zoom close the row in the SAME order the Python bar
  * ends: [stats · File AI theme Find View|Edit zoom]. The union is
  * identical across every runnable thing (c / .m / java / js / r …)
  * — one bar design everywhere. Symbols stays Python-only for now —
  * no per-language outline parser exists here yet ("remove only the
  * options that are not allowed/fitting"). */
    const [unionCopied, setUnionCopied] = React.useState(false);
    const unionSource = React.useMemo(() => (editMode ? editContent : content) || "", [editMode, editContent, content]);
    /* ── the unified STATS chip — the Python bar's "N Ln · M
* misspelled words" counts mirrored 1:1 for every runnable /
* editable kind. It REPLACES the old
* standalone spellChip; the tooltip keeps the full spell-check
* listing (hover positions / ignore hints). */
    const unionLineCount = React.useMemo(
        () => (unionSource ? unionSource.split("\n").length : 0),
        [unionSource]
    );
    const unionSpellActive = spellEnabled && spellCheckable && (spellChecking || spellIssues.length > 0);
    const unionStatsChip = editableKind ? (
        <span
            className="flex items-center gap-1.5 h-7 px-2 rounded-md border bg-background/60 text-[10px] text-muted-foreground shrink-0 tabular-nums"
            title={
                `${unionLineCount.toLocaleString()} lines` +
                (spellEnabled && spellCheckable
                    ? spellChecking
                        ? " · spell check running…"
                        : ` · ${spellIssues.length} misspelled word${spellIssues.length === 1 ? "" : "s"}`
                    : "")
            }
        >
      <span>{unionLineCount.toLocaleString()} Ln</span>
            {unionSpellActive && (
                <span
                    className="flex items-center gap-0.5 rounded px-1 tabular-nums"
                    title={
                        spellChecking
                            ? "Spell check running…"
                            : `Spell check: ${spellIssues.length} misspelled word${spellIssues.length === 1 ? "" : "s"}.\nClick a wavy-underlined word in the text to add it to the project dictionary.\n\n${spellIssues
                                .slice(0, 12)
                                .map((i) => `L${i.line}:C${i.col}  ${i.word}`)
                                .join("\n")}${spellIssues.length > 12 ? `\n… +${spellIssues.length - 12} more` : ""}`
                    }
                >
          <span className="size-1.5 rounded-full bg-red-500"/>
                    {spellChecking ? "…" : spellIssues.length}
                    <span className="sr-only">misspelled words</span>
        </span>
            )}
    </span>
    ) : null;
    const handleUnionDownload = React.useCallback(() => {
        try {
            // IN VIEW MODE download the REAL file from the server — the
            // client `content` state is capped at 1 MB + "…(truncated)", so
            // building the blob from it shipped a truncated file for any
            // large text file. EDIT mode still exports the live (possibly
            // unsaved) textarea buffer, which is the whole point there.
            if (!editMode && folderSlug && fileSlug) {
                const a = document.createElement("a");
                a.href = fileUrlFor(folderSlug, fileSlug);
                a.download = fileName || "file.txt";
                document.body.appendChild(a);
                a.click();
                a.remove();
            } else {
                const blob = new Blob([unionSource], {type: "text/plain;charset=utf-8"});
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = fileName || "file.txt";
                document.body.appendChild(a);
                a.click();
                a.remove();
                setTimeout(() => URL.revokeObjectURL(url), 4000);
            }
            toast?.({title: "Download started", description: `${fileName} → your computer`});
        } catch {
            toast?.({title: "Download failed", variant: "destructive"});
        }
    }, [editMode, folderSlug, fileSlug, unionSource, fileName, toast]);
    const handleUnionCopyAll = React.useCallback(async () => {
        try {
            await navigator.clipboard.writeText(unionSource);
            setUnionCopied(true);
            setTimeout(() => setUnionCopied(false), 1600);
        } catch {
            toast?.({title: "Copy failed", variant: "destructive"});
        }
    }, [unionSource, toast]);
    const srcUnionBar = editableKind ? (
        <>
            {/* the stats chip leads the union bar exactly like the Python
          bar's "N Ln · M misspelled" chip (same border/h-7/[10px]
          look, same order). */}
            {unionStatsChip}
            {/* File ▾ — Open Folder (if wired) / Download / Copy All — the
          same trio as the Python bar's File dropdown. */}
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs"
                            title="File actions — open containing folder, download, copy">
                        <FolderOpen className="size-3.5"/>
                        <span className="hidden sm:inline">File</span>
                        <ChevronDown className="size-3"/>
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                    {onOpenFolder && (
                        <DropdownMenuItem onClick={onOpenFolder} className="gap-2 cursor-pointer"
                                          title="Open the containing folder in your OS file explorer">
                            <FolderOpen className="size-3.5 text-cyan-500"/>
                            <span className="flex-1">Open Folder</span>
                        </DropdownMenuItem>
                    )}
                    <DropdownMenuItem onClick={handleUnionDownload} className="gap-2 cursor-pointer"
                                      title="Download this file to your computer">
                        <Download className="size-3.5 text-purple-500"/>
                        <span className="flex-1">Download</span>
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={handleUnionCopyAll} className="gap-2 cursor-pointer"
                                      title="Copy the entire file contents to the clipboard">
                        {unionCopied ? <Check className="size-3.5 text-emerald-500"/> : <Copy className="size-3.5"/>}
                        <span className="flex-1">{unionCopied ? "Copied!" : "Copy All"}</span>
                    </DropdownMenuItem>
                </DropdownMenuContent>
            </DropdownMenu>
            {/* AI ▾ — Explain / Improve, through the same onAiPrompt wiring
          the right-click AI group uses (gated to kinds that can). */}
            {onAiPrompt && aiCodeKind && (
                <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                        <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs"
                                title="AI actions — explain or improve this file">
                            <Sparkles className="size-3.5 text-emerald-500"/>
                            <span className="hidden sm:inline">AI</span>
                            <ChevronDown className="size-3"/>
                        </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-64">
                        <DropdownMenuItem
                            onClick={() => onAiPrompt(`Explain what this ${fileKind} file does, step by step:\n\n\`\`\`\n${unionSource.slice(0, 6000)}\n\`\`\``)}
                            className="gap-2 cursor-pointer"
                            title="Ask the integrated AI assistant to explain this file"
                        >
                            <Sparkles className="size-3.5 text-emerald-500"/>
                            <span className="flex-1">Explain</span>
                        </DropdownMenuItem>
                        <DropdownMenuItem
                            onClick={() => onAiPrompt(`Improve this ${fileKind} file — readability, performance, correctness. Return the full improved file plus a short list of the changes:\n\n\`\`\`\n${unionSource.slice(0, 6000)}\n\`\`\``)}
                            className="gap-2 cursor-pointer"
                            title="Ask the integrated AI assistant for an improved version"
                        >
                            <Wand2 className="size-3.5 text-purple-500"/>
                            <span className="flex-1">Improve</span>
                        </DropdownMenuItem>
                    </DropdownMenuContent>
                </DropdownMenu>
            )}
            {/* theme — the SHARED 24-theme picker (same praxam.code-theme
          key as the Python bar; a pick restyles both viewers). */}
            <DropdownMenu>
                <DropdownMenuTrigger asChild>
                    <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs"
                            title={`Code theme: ${srcThemeEntry.label} — the same picker the Python bar has (shared praxam.code-theme)`}
                            aria-label="Code theme">
                        <Palette className="size-3.5"/>
                        <span className="hidden sm:inline truncate max-w-[80px]">{srcThemeEntry.label}</span>
                        <ChevronDown className="size-3"/>
                    </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64 max-h-96 overflow-y-auto">
                    <div className="px-3 py-2 border-b text-[10px] uppercase tracking-wide text-muted-foreground">Code
                        theme — shared with the Python editor
                    </div>
                    {CODE_THEMES.map((t) => (
                        <DropdownMenuItem
                            key={t.id}
                            onClick={() => {
                                setSrcThemeId(t.id);
                                saveCodeTheme(t.id);
                                window.dispatchEvent(new CustomEvent("praxam:settings-saved"));
                            }}
                            className="gap-2 cursor-pointer"
                            aria-pressed={srcThemeEntry.id === t.id}
                            title={t.label}
                        >
                            <span className="size-4 rounded-sm border border-foreground/10 shrink-0"
                                  style={{backgroundColor: t.bg}}><span
                                className="block size-1.5 rounded-full mt-0.5 ml-0.5"
                                style={{backgroundColor: t.keyword}}/><span
                                className="block size-1.5 rounded-full ml-0.5" style={{backgroundColor: t.str}}/></span>
                            <span className="flex-1 truncate">{t.label}</span>
                            {srcThemeEntry.id === t.id && <Check className="size-3.5 text-emerald-500"/>}
                        </DropdownMenuItem>
                    ))}
                </DropdownMenuContent>
            </DropdownMenu>
            {/* Find — opens the in-file Find & Replace bar (the Ctrl+F
          twin; python's bar has the same direct button). */}
            <Button variant="ghost" size="sm" onClick={() => openFindBar()} className="h-8 gap-1.5 text-xs"
                    title="Find in this file (Ctrl+F) — the in-file find bar">
                <Search className="size-3.5"/>
                <span className="hidden sm:inline">Find</span>
            </Button>
        </>
    ) : null;

    const editActions = (
        <React.Fragment>
            {lockChip}
            {htmlActions}
            {dataActions}
            {validateAction}
            {mdModeActions}
            {/* the in-viewer Run control + runtime status chip. */}
            {headerRunActions}
            {/* the Tools ▸ menu for image / video / audio / pdf
          files — the toolbox suites linked INTO the view/edit UIs. */}
            {mediaToolActions}
            {/* ── THE UNIFIED BAR: [stats · File AI theme Find] — identical
cluster, identical order to the Python editor's toolbar. The
spellChip folded INTO the stats chip (N Ln · M misspelled),
so it still shows in BOTH modes and for locked files. */}
            {srcUnionBar}
            {/* ── View / Edit segmented control — the SAME design the Python
editor's toolbar uses: both modes
visible, the ACTIVE one highlighted; clicking View while
editing = discard edits → read-only view. */}
            {editableKind && onSaveEdit && !locked ? (
                <div
                    role="group"
                    aria-label="Viewer mode"
                    className="flex items-center rounded-md border overflow-hidden h-8 shrink-0"
                >
                    <button
                        type="button"
                        onClick={() => {
                            if (editMode) cancelEdit();
                        }}
                        disabled={!editMode || saving}
                        aria-pressed={!editMode}
                        title={editMode ? "Discard edits and return to the read-only view" : "Read-only view (renders markdown / syntax-highlighted)"}
                        className={cn(
                            "flex items-center gap-1.5 px-2.5 h-full text-xs transition-colors",
                            !editMode
                                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-medium"
                                : "text-muted-foreground hover:bg-accent hover:text-foreground"
                        )}
                    >
                        <BookOpen className="size-3.5"/>
                        <span className="hidden sm:inline">View</span>
                    </button>
                    <button
                        type="button"
                        onClick={startEdit}
                        disabled={editMode || saving}
                        aria-pressed={editMode}
                        title={fileKind === "markdown" ? "Open the Markdown studio — split editor + live preview" : "Switch to edit mode (inline editor for this file type)"}
                        className={cn(
                            "flex items-center gap-1.5 px-2.5 h-full text-xs transition-colors border-l",
                            editMode
                                ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-medium"
                                : "text-muted-foreground hover:bg-accent hover:text-foreground"
                        )}
                    >
                        <Pencil className="size-3.5"/>
                        <span className="hidden sm:inline">Edit</span>
                    </button>
                </div>
            ) : null}
            {/* zoom — the union bar's closer in the Python editor's exact
          bordered-segment style. The DATABASE actions sit immediately
          BEFORE it ("next to the zoom"): Open SQL workbench + Refresh
          schema, the two things the old second header row carried. */}
            {dbActions}
            {zoomActions}
            {/* Edit-mode header cluster: Insert + status badge + Cancel +
          Save — AFTER the union bar + zoom exactly where the Python
          editor keeps its Save/Cancel cluster. */}
            {editSaveActions}
        </React.Fragment>
    );

    return (
        <div
            className={cn(
                // the card now FILLS the code pane (flex column +
                // flex-1) and the body wrapper below is the scroll container —
                // previously the card sized to its content inside an
                // overflow-hidden pane, so long non-Python files were CLIPPED
                // with no way to scroll.
                "rounded-xl border overflow-hidden bg-card/60 backdrop-blur-sm shadow-sm flex flex-col flex-1 min-h-0"
            )}
            onKeyDown={(e) => {
                // VIEW-MODE dictionary-add undo — no textarea is focused while
                // reading, so the card root owns Ctrl+Z: one-shot remove of the
                // just-added dictionary word + zigzag restore (mirrors the
                // Python editor's view-mode handler).
                if (
                    !editMode &&
                    (e.ctrlKey || e.metaKey) &&
                    !e.altKey &&
                    !e.shiftKey &&
                    (e.key === "z" || e.key === "Z") &&
                    !(e.target instanceof HTMLTextAreaElement) &&
                    !(e.target instanceof HTMLInputElement)
                ) {
                    if (undoDictionaryAdd()) {
                        e.preventDefault();
                        return;
                    }
                }
                // ─── ⇧F12 — PEEK REFERENCES ────────────────────
                //     The Go / TypeScript / Rust twin of the Python
                //     editor's binding: the popup at the caret, LSP-first
                //     (the generic sidecars), the full-text-search fetch
                //     as fallback. Handled at the card root so it fires
                //     in BOTH modes; skipped for focused INPUT fields
                //     (the find bar) so F12 keys keep their own meaning.
                if (
                    !(e.target instanceof HTMLInputElement) &&
                    matchesShortcut(e.nativeEvent, "editor.findReferences")
                ) {
                    e.preventDefault();
                    void openPeekReferences();
                    return;
                }
            }}
        >
            {renderHeader(editActions)}
            {/* the in-file Find & Replace bar (Navigate > Find... / Ctrl+F).
Plan 3b: Replace field + Aa (case) / |w| (whole word) /.*
(regex) toggles + Replace-next / Replace-ALL with the
confirm-count step. The ORIGINAL keyboard behavior stays:
Enter/Shift+Enter step matches, Escape closes. */}
            {findOpen && (
                <div className="border-b bg-muted/40">
                    <div className="flex items-center gap-1.5 px-3 py-1.5">
                        <Search className="size-3.5 text-muted-foreground shrink-0"/>
                        <input
                            ref={findInputRef}
                            type="text"
                            value={findQuery}
                            onChange={(e) => {
                                setFindQuery(e.target.value);
                                setFindIndex(0);
                                findTouchedRef.current = false;
                                findMatchesRef.current = [];
                                setConfirmReplaceAllCount(null);
                            }}
                            onKeyDown={onFindKeyDown}
                            placeholder={findRegex ? `Find (regex) in ${fileName}…` : `Find in ${fileName}...`}
                            className="flex-1 h-7 rounded-md border bg-transparent px-2 text-xs outline-none focus:ring-1 focus:ring-ring"
                            aria-label="Find in file"
                        />
                        {/* Aa — case-sensitive toggle */}
                        <Button
                            variant="ghost"
                            size="sm"
                            className={cn("size-7 p-0 text-[10px] font-bold", findCaseSensitive && "bg-emerald-500/15 text-emerald-600")}
                            onClick={() => {
                                setFindCaseSensitive((v) => !v);
                                findMatchesRef.current = [];
                            }}
                            title={findCaseSensitive ? "Case-sensitive ON — click for case-insensitive" : "Match case (Aa) — click to make searches case-sensitive"}
                            aria-pressed={findCaseSensitive}
                            aria-label="Toggle case sensitivity"
                        >
                            Aa
                        </Button>
                        {/* |w| — whole-word toggle */}
                        <Button
                            variant="ghost"
                            size="sm"
                            className={cn("size-7 p-0 text-[10px] font-mono font-bold", findWholeWord && "bg-emerald-500/15 text-emerald-600")}
                            onClick={() => {
                                setFindWholeWord((v) => !v);
                                findMatchesRef.current = [];
                            }}
                            title={findWholeWord ? "Whole-word ON — click for substring matches" : "Whole word (|w|) — click to match whole words only"}
                            aria-pressed={findWholeWord}
                            aria-label="Toggle whole-word matching"
                        >
                            |w|
                        </Button>
                        {/* .* — regex toggle */}
                        <Button
                            variant="ghost"
                            size="sm"
                            className={cn("size-7 p-0 text-[10px] font-mono font-bold", findRegex && "bg-emerald-500/15 text-emerald-600")}
                            onClick={() => {
                                setFindRegex((v) => !v);
                                findMatchesRef.current = [];
                            }}
                            title={findRegex ? "Regex mode ON — click for literal matching" : "Regex (.*?) — click to switch to regex matching"}
                            aria-pressed={findRegex}
                            aria-label="Toggle regex matching"
                        >
                            .*
                        </Button>
                        <span className="text-[10px] text-muted-foreground tabular-nums whitespace-nowrap">
              {findQuery ? `${findMatchList.length} match${findMatchList.length === 1 ? "" : "es"}` : ""}
            </span>
                        <Button variant="ghost" size="sm" className="size-7 p-0" title="Previous match (Shift+Enter)"
                                onClick={() => {
                                    findMatchesRef.current = findMatchList;
                                    gotoFindMatch(findIndex - 1);
                                }}>
                            <ChevronUp className="size-3.5"/>
                        </Button>
                        <Button variant="ghost" size="sm" className="size-7 p-0" title="Next match (Enter)"
                                onClick={() => {
                                    findMatchesRef.current = findMatchList;
                                    gotoFindMatch(findIndex + 1);
                                }}>
                            <ChevronDown className="size-3.5"/>
                        </Button>
                        {/* Replace row expander (edit mode only — the Python editor's bar gates the same way). */}
                        {editMode && (
                            <Button
                                variant="ghost"
                                size="sm"
                                className="size-7 p-0"
                                onClick={() => {
                                    setReplaceOpen((v) => !v);
                                    requestAnimationFrame(() => (replaceOpen ? findInputRef.current?.focus() : replaceInputRef.current?.focus()));
                                }}
                                title={replaceOpen ? "Hide replace" : "Show replace"}
                                aria-label={replaceOpen ? "Hide replace" : "Show replace"}
                            >
                                <ChevronDown
                                    className={cn("size-3.5 transition-transform", replaceOpen && "rotate-180")}/>
                            </Button>
                        )}
                        <Button variant="ghost" size="sm" className="size-7 p-0" title="Close (Escape)"
                                onClick={() => setFindOpen(false)}>
                            <X className="size-3.5"/>
                        </Button>
                    </div>
                    {editMode && replaceOpen && (
                        <div className="flex items-center gap-1.5 px-3 pb-1.5 border-t">
                            <input
                                ref={replaceInputRef}
                                type="text"
                                value={replaceQuery}
                                onChange={(e) => setReplaceQuery(e.target.value)}
                                onKeyDown={(e) => {
                                    if (e.key === "Escape") {
                                        e.preventDefault();
                                        setFindOpen(false);
                                    } else if (e.key === "Enter") {
                                        e.preventDefault();
                                        if (e.shiftKey) {
                                            // Shift+Enter — arm the replace-ALL confirm.
                                            findMatchesRef.current = findMatchList;
                                            setConfirmReplaceAllCount(findMatchList.length);
                                        } else {
                                            handleReplaceNext();
                                        }
                                    }
                                }}
                                placeholder={findRegex ? "Replace (regex — $1 groups work)" : "Replace with"}
                                aria-label="Replace with"
                                className="flex-1 h-7 rounded-md border bg-transparent px-2 text-xs outline-none focus:ring-1 focus:ring-ring"
                            />
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-[10px]"
                                onClick={handleReplaceNext}
                                disabled={!findQuery || findMatchList.length === 0}
                                title="Replace the current match (Enter) — Ctrl+Z undoes"
                            >
                                Replace
                            </Button>
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-[10px]"
                                onClick={() => {
                                    findMatchesRef.current = findMatchList;
                                    setConfirmReplaceAllCount(findMatchList.length);
                                }}
                                disabled={!findQuery || findMatchList.length === 0}
                                title="Replace ALL matches (Shift+Enter) — asks for the count first, Ctrl+Z undoes"
                            >
                                All
                            </Button>
                        </div>
                    )}
                    {/* the replace-ALL confirm step — the count is
              shown before the destructive bulk edit runs. */}
                    {confirmReplaceAllCount != null && (
                        <div className="flex items-center gap-2 px-3 py-1.5 border-t bg-amber-500/10 text-[11px]">
              <span className="flex-1 text-amber-700 dark:text-amber-400">
                Replace all {confirmReplaceAllCount} occurrence{confirmReplaceAllCount === 1 ? "" : "s"}
                  {findRegex ? " (regex)" : ""} of {findQuery ? `"${findQuery}"` : "—"} with
                  {replaceQuery ? ` "${replaceQuery}"` : " (nothing)"}?
              </span>
                            <Button
                                variant="default"
                                size="sm"
                                className="h-7 px-2 text-[10px]"
                                onClick={handleReplaceAll}
                                disabled={confirmReplaceAllCount === 0}
                                title="Run the replacement"
                            >
                                Replace all
                            </Button>
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-7 px-2 text-[10px]"
                                onClick={() => setConfirmReplaceAllCount(null)}
                                title="Cancel"
                            >
                                Cancel
                            </Button>
                        </div>
                    )}
                </div>
            )}
            {/* the context menu wraps the WHOLE body (the scroll
container), not just the rendered content — right-clicking
the white area below a short file opens the file viewer's
custom menu in BOTH view and edit modes instead of the
browser's native one. The menu body is chosen by mode after
the trigger closes.

MINIMAP (plan): the ContextMenu root renders no DOM wrapper,
so the row div below is the new body flex-row — the scroll
container keeps its flex-1 sizing and the MINIMAP rail (a
sibling OUTSIDE the trigger, so right-clicks on a navigation
affordance keep the browser's native menu) renders for the
plain textarea edit surface (markdown's Edit side is the
studio, which owns its own scrolling — no rail there). */}
            <div className="relative flex min-h-0 flex-1">
                <ContextMenu>
                    <ContextMenuTrigger asChild>
                        <div ref={mdBodyScrollRef} data-file-viewer-body
                             className="relative flex-1 min-h-0 overflow-auto">
                            {/* EXTERNAL-CHANGE CONFLICT BANNER — the disk copy changed
                    under a DIRTY buffer ("no conflict detection when an
                    external tool rewrites a file that has unsaved in-app
                    edits"): [Load disk version] discards the local edits,
                    [Keep mine] dismisses (the next save still wins — but the
                    user CHOSE it, no silent last-write-wins). The Python
                    editor's twin lives in code-viewer.tsx. */}
                            {externalConflict && (
                                <div
                                    data-external-conflict="banner"
                                    role="alert"
                                    className="sticky top-0 z-30 flex flex-wrap items-center gap-2 border-b bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200"
                                >
                                    <TriangleAlert className="size-3.5 shrink-0" aria-hidden="true"/>
                                    <span className="min-w-0 flex-1">The file changed on disk while you were editing.</span>
                                    <button
                                        type="button"
                                        className="rounded-md border border-amber-400/50 px-2 py-1 text-[11px] font-medium hover:bg-amber-500/10"
                                        onClick={() => {
                                            const newText = externalNewCodeRef.current;
                                            setExternalConflict(false);
                                            if (!newText) return;
                                            const capped = newText.length > 1_000_000;
                                            const loaded = capped ? newText.slice(0, 1_000_000) : newText;
                                            setContent(capped ? loaded + "\n…(truncated)" : loaded);
                                            setContentTruncated(capped);
                                            // The buffer takes the disk copy too — loading the
                                            // disk version DISCARDS the local edits by definition.
                                            setEditContent(loaded);
                                            contentForUrlRef.current = fileUrl;
                                        }}
                                    >
                                        Load disk version
                                    </button>
                                    <button
                                        type="button"
                                        className="rounded-md border border-amber-400/50 px-2 py-1 text-[11px] font-medium hover:bg-amber-500/10"
                                        onClick={() => setExternalConflict(false)}
                                    >
                                        Keep mine
                                    </button>
                                </div>
                            )}
                            {/* keyed remount per markdown mode — the classic
                view and the studio never share a layout transition (the
                source of the "initially overlapping in the middle area
                between view and code" switch report). Non-markdown
                kinds keep the plain body. */}
                            {fileKind === "markdown" ? (
                                <React.Fragment key={mdViewMode}>
                                    {renderBody()}
                                </React.Fragment>
                            ) : (
                                renderBody()
                            )}
                        </div>
                    </ContextMenuTrigger>
                    {editMode ? (
                        /* Edit-mode right-click menu: native clipboard/undo actions
(so replacing the browser's menu loses nothing) + the
file-type-aware "Insert block" submenu. rendered
unconditionally now — previously it appeared only when
insertBlocks existed, leaving a native menu otherwise.: the
Auto-format / Auto-indent twins and the case TRANSFORM
submenu collapsed into ONE "Format & transform ▸"
submenu — top level keeps only the standard editing
actions + Insert block. */
                        <ContextMenuContent className="w-64">
                            {/* The EDIT menu is data-driven: MenuGroups renders the
                canonical editor-edit order for this file's kind with
                the standardized fileName header (the Python VIEW mode
                layout is the master). */}
                            <MenuHeader name={fileName} title={fileName}/>
                            <AnalyzeLogMenuItem fileName={fileName} content={unionSource}/>
                            <MenuGroups
                                kind={fileKind}
                                surface="editor-edit"
                                groups={{
                                    // Navigate ▸ — Find (in-file), split view, reveal.
                                    navigate: () => (
                                        <ContextMenuSub>
                                            <ContextMenuSubTrigger className="gap-2 cursor-pointer"
                                                                   title="Open this file side-by-side, or reveal it in the Explorer">
                                                <Columns2 className="size-3.5 text-icon-info shrink-0"/>
                                                <span className="flex-1">Navigate</span>
                                            </ContextMenuSubTrigger>
                                            <ContextMenuSubContent className="w-56">
                                                <ContextMenuItem onClick={() => openFindBar()}
                                                                 className="gap-2 cursor-pointer"
                                                                 title="Find in this file (Ctrl+F) — the in-file find bar, prefilled with the current selection">
                                                    <Search className="size-3.5 text-icon-info shrink-0"/>
                                                    <span className="flex-1">Find…</span>
                                                    <span className="text-[10px] text-muted-foreground">Ctrl+F</span>
                                                </ContextMenuItem>
                                                <ContextMenuItem
                                                    onClick={() => window.dispatchEvent(new Event("praxam:split-editor"))}
                                                    className="gap-2 cursor-pointer"
                                                    title="Show this file side-by-side in the read-only split pane (Ctrl+\\ toggles it back)"
                                                >
                                                    <Columns2 className="size-3.5 text-icon-info shrink-0"/>
                                                    <span className="flex-1">Open In Split View</span>
                                                </ContextMenuItem>
                                                <ContextMenuItem
                                                    onClick={() => window.dispatchEvent(new CustomEvent("praxam:reveal-current"))}
                                                    className="gap-2 cursor-pointer"
                                                    title="Reveal this file in the Explorer's file tree (expands its folder and highlights the row)"
                                                >
                                                    <ListTree className="size-3.5 text-emerald-500 shrink-0"/>
                                                    <span className="flex-1">Reveal In Explorer</span>
                                                </ContextMenuItem>
                                            </ContextMenuSubContent>
                                        </ContextMenuSub>),
                                    // File ▸ — save / mode switch / download / history /
                                    // containing folder.
                                    file: () => (
                                        <ContextMenuSub>
                                            <ContextMenuSubTrigger className="gap-2 cursor-pointer"
                                                                   title="Save, switch modes, download, or open the containing folder">
                                                <Save className="size-3.5 text-emerald-500 shrink-0"/>
                                                <span className="flex-1">File</span>
                                            </ContextMenuSubTrigger>
                                            <ContextMenuSubContent className="w-60">
                                                <ContextMenuItem onClick={() => void handleSave()} disabled={saving}
                                                                 className="gap-2 cursor-pointer"
                                                                 title="Save the edited file to disk">
                                                    <Save className="size-3.5 text-emerald-500 shrink-0"/>
                                                    <span className="flex-1">{saving ? "Saving…" : "Save"}</span>
                                                    <span className="text-[10px] text-muted-foreground">Ctrl+S</span>
                                                </ContextMenuItem>
                                                <ContextMenuItem onClick={cancelEdit} disabled={saving}
                                                                 className="gap-2 cursor-pointer"
                                                                 title="Discard edits and return to the read-only view">
                                                    <BookOpen className="size-3.5 text-amber-500 shrink-0"/>
                                                    <span className="flex-1">Switch To View Mode</span>
                                                </ContextMenuItem>
                                                {/* New File From Selection — the Python editor's File ▸ row, mirrored: the selection becomes a NEW file's content (the parent's praxam:new-file-from-selection dialog works for every kind). */}
                                                <ContextMenuItem
                                                    onClick={() => {
                                                        const code = getSelectionForRun();
                                                        if (code.trim()) {
                                                            window.dispatchEvent(
                                                                new CustomEvent("praxam:new-file-from-selection", {
                                                                    detail: {code},
                                                                })
                                                            );
                                                        }
                                                    }}
                                                    disabled={!(() => {
                                                        const ta = editTextareaRef.current;
                                                        return !!ta && ta.selectionStart !== ta.selectionEnd;
                                                    })()}
                                                    className="gap-2 cursor-pointer"
                                                    title={
                                                        editTextareaRef.current && editTextareaRef.current.selectionStart !== editTextareaRef.current.selectionEnd
                                                            ? "Create a NEW file whose content is the selected code — asks for folder + name"
                                                            : "Select some text first"
                                                    }
                                                >
                                                    <FilePlus2 className="size-3.5 text-emerald-500 shrink-0"/>
                                                    <span className="flex-1">New File From Selection…</span>
                                                </ContextMenuItem>
                                                <ContextMenuSeparator/>
                                                <ContextMenuItem onClick={downloadFile} className="gap-2 cursor-pointer"
                                                                 title="Download this file to your computer">
                                                    <Download className="size-3.5 text-purple-500 shrink-0"/>
                                                    <span className="flex-1">Download</span>
                                                </ContextMenuItem>
                                                <ContextMenuItem
                                                    onClick={() => window.dispatchEvent(new CustomEvent("praxam:open-local-history"))}
                                                    className="gap-2 cursor-pointer"
                                                    title="Open the local file history panel — every save created a snapshot you can diff and roll back to"
                                                >
                                                    <History className="size-3.5 text-amber-500 shrink-0"/>
                                                    <span className="flex-1">Local File History…</span>
                                                </ContextMenuItem>
                                                {onOpenFolder && (
                                                    <ContextMenuItem onClick={onOpenFolder}
                                                                     className="gap-2 cursor-pointer"
                                                                     title="Open the containing folder in your OS file explorer">
                                                        <FolderOpen className="size-3.5 text-cyan-500 shrink-0"/>
                                                        <span className="flex-1">Open Containing Folder</span>
                                                    </ContextMenuItem>
                                                )}
                                            </ContextMenuSubContent>
                                        </ContextMenuSub>),
                                    // Format ▸ — the Auto-format / Auto-indent twins (the
                                    // kind gate lives in menuGroupsForKind).
                                    format: () => fmtKindEntry && !locked ? (
                                        <ContextMenuSub>
                                            <ContextMenuSubTrigger className="gap-2 cursor-pointer"
                                                                   title="Auto-format / Auto-indent this buffer — all undoable with Ctrl+Z">
                                                <Wand2 className="size-3.5 text-violet-500 shrink-0"/>
                                                <span className="flex-1">Format</span>
                                            </ContextMenuSubTrigger>
                                            <ContextMenuSubContent className="w-56">
                                                <ContextMenuItem onClick={() => void runFormatter("format")}
                                                                 className="gap-2 cursor-pointer"
                                                                 title={`Auto-format this ${fmtKindEntry.label} buffer — code fences, raw regions, comments and strings stay untouched`}>
                                                    <Wand2 className="size-3.5 text-violet-500 shrink-0"/>
                                                    <span className="flex-1">Auto-Format {fmtKindEntry.label}</span>
                                                </ContextMenuItem>
                                                {fmtKindEntry.hasIndentTwin !== false && (
                                                    <ContextMenuItem onClick={() => void runFormatter("indent")}
                                                                     className="gap-2 cursor-pointer"
                                                                     title="Re-indent to the configured indentation (Settings → Formatting → per-language indent width) — line content untouched. Auto-format and Auto-indent are undoable with Ctrl+Z">
                                                        <ListTree className="size-3.5 text-icon-info shrink-0"/>
                                                        <span className="flex-1">Auto-Indent {fmtKindEntry.label}</span>
                                                    </ContextMenuItem>
                                                )}
                                            </ContextMenuSubContent>
                                        </ContextMenuSub>
                                    ) : null,
                                    // Run ▸ — the EDIT-mode runner group in the canonical slot
                                    // (right after Format ▸): the selection (or the caret's
                                    // line) through the file's own runtime, plus the
                                    // save-and-run whole-file entry.
                                    run: () => headerRunLanguage && headerRunLanguage !== "python" && (onRun || onRunSelection) ? (
                                        <ContextMenuSub>
                                            <ContextMenuSubTrigger
                                                className="gap-2 cursor-pointer"
                                                title={`Run the selection (or the caret's line) in ${RUNTIME_LABEL_BY_LANGUAGE[headerRunLanguage] ?? headerRunLanguage}, or run the whole file`}
                                            >
                                                <Play className="size-3.5 text-emerald-500 shrink-0"/>
                                                <span className="flex-1">Run</span>
                                            </ContextMenuSubTrigger>
                                            <ContextMenuSubContent className="w-60">
                                                {onRunSelection && (
                                                    <ContextMenuItem
                                                        onClick={() => {
                                                            const code = getSelectionForRun();
                                                            if (code.trim()) onRunSelection(code);
                                                        }}
                                                        className="gap-2 cursor-pointer"
                                                        title={`Run the SELECTED lines (or the caret's line) in ${RUNTIME_LABEL_BY_LANGUAGE[headerRunLanguage] ?? headerRunLanguage} — output streams to the panel below`}
                                                    >
                                                        <Play className="size-3.5 text-emerald-500 shrink-0"/>
                                                        <span
                                                            className="flex-1">Run Selection In {RUNTIME_LABEL_BY_LANGUAGE[headerRunLanguage] ?? headerRunLanguage}</span>
                                                    </ContextMenuItem>
                                                )}
                                                {onRun && (
                                                    <ContextMenuItem
                                                        onClick={() => {
                                                            void (async () => {
                                                                const saved = await handleSave();
                                                                // Only run when the buffer actually reached the
                                                                // disk — a failed save must not execute stale code.
                                                                if (saved) onRun();
                                                            })();
                                                        }}
                                                        disabled={saving}
                                                        className="gap-2 cursor-pointer"
                                                        title={`Save the buffer and run this ${RUNTIME_LABEL_BY_LANGUAGE[headerRunLanguage] ?? headerRunLanguage} file — the output streams into the Output panel below`}
                                                    >
                                                        <Play className="size-3.5 text-emerald-500 shrink-0"/>
                                                        <span className="flex-1">Run This File</span>
                                                    </ContextMenuItem>
                                                )}
                                            </ContextMenuSubContent>
                                        </ContextMenuSub>
                                    ) : null,
                                    // Refactor ▸ — the language-blind project refactors.
                                    refactor: () => aiCodeKind ? (
                                        <ContextMenuSub>
                                            <ContextMenuSubTrigger className="gap-2 cursor-pointer"
                                                                   title="Rename the selected symbol or find its usages across the project">
                                                <Wand2 className="size-3.5 text-violet-500 shrink-0"/>
                                                <span className="flex-1">Refactor</span>
                                            </ContextMenuSubTrigger>
                                            <ContextMenuSubContent className="w-60">
                                                <ContextMenuItem
                                                    onClick={() => {
                                                        const symbol = getSelectedSymbol();
                                                        if (symbol) window.dispatchEvent(new CustomEvent("praxam:rename-symbol", {detail: {symbol}}));
                                                    }}
                                                    className="gap-2 cursor-pointer"
                                                    title="Rename the symbol under the caret / selection (word-boundary replace across the whole project)"
                                                >
                                                    <PencilLine className="size-3.5 text-icon-info shrink-0"/>
                                                    <span className="flex-1">Rename Symbol…</span>
                                                    <span className="text-[10px] text-muted-foreground">⇧F6</span>
                                                </ContextMenuItem>
                                                <ContextMenuItem
                                                    onClick={() => {
                                                        const symbol = getSelectedSymbol();
                                                        if (symbol) window.dispatchEvent(new CustomEvent("praxam:find-usages", {detail: {symbol}}));
                                                    }}
                                                    className="gap-2 cursor-pointer"
                                                    title="Find every occurrence of the selected symbol across the project"
                                                >
                                                    <Regex className="size-3.5 text-amber-500 shrink-0"/>
                                                    <span className="flex-1">Find Usages…</span>
                                                    <span className="text-[10px] text-muted-foreground">⌥F7</span>
                                                </ContextMenuItem>
                                                {/* Peek References — the ⇧F12 popup at the caret:
                                        language-server references first (gopls / tsserver / rust-analyzer),
                                        the project text search as fallback. */}
                                                <ContextMenuItem
                                                    onClick={() => void openPeekReferences()}
                                                    className="gap-2 cursor-pointer"
                                                    title="Peek the references of the selected symbol in a popup at the caret — language-server results, project text search as fallback"
                                                >
                                                    <Search className="size-3.5 text-icon-info shrink-0"/>
                                                    <span className="flex-1">Peek References</span>
                                                    <span className="text-[10px] text-muted-foreground">⇧F12</span>
                                                </ContextMenuItem>
                                            </ContextMenuSubContent>
                                        </ContextMenuSub>
                                    ) : null,
                                    // Edit ▸ — undo/redo, clipboard, line utilities,
                                    // case conversion, trim.
                                    edit: () => (
                                        <ContextMenuSub>
                                            <ContextMenuSubTrigger className="gap-2 cursor-pointer"
                                                                   title="Undo / redo, clipboard, comment, duplicate, move lines, convert case, trim whitespace">
                                                <Type className="size-3.5 text-icon-info shrink-0"/>
                                                <span className="flex-1">Edit</span>
                                            </ContextMenuSubTrigger>
                                            <ContextMenuSubContent className="w-60">
                                                <ContextMenuItem onClick={editContextUndo}
                                                                 className="gap-2 cursor-pointer"
                                                                 title="Undo the last edit (format passes included)">
                                                    <Undo2 className="size-3.5 text-muted-foreground shrink-0"/>
                                                    <span className="flex-1">Undo</span>
                                                    <span className="text-[10px] text-muted-foreground">Ctrl+Z</span>
                                                </ContextMenuItem>
                                                <ContextMenuItem onClick={editContextRedo}
                                                                 className="gap-2 cursor-pointer"
                                                                 title="Redo the last undone edit">
                                                    <Redo2 className="size-3.5 text-muted-foreground shrink-0"/>
                                                    <span className="flex-1">Redo</span>
                                                    <span className="text-[10px] text-muted-foreground">Ctrl+Y</span>
                                                </ContextMenuItem>
                                                <ContextMenuSeparator/>
                                                <ContextMenuItem onClick={editContextCut}
                                                                 className="gap-2 cursor-pointer"
                                                                 title="Cut the selection">
                                                    <Scissors className="size-3.5 text-muted-foreground shrink-0"/>
                                                    <span className="flex-1">Cut</span>
                                                </ContextMenuItem>
                                                <ContextMenuItem onClick={editContextCopy}
                                                                 className="gap-2 cursor-pointer"
                                                                 title="Copy the selection">
                                                    <Copy className="size-3.5 text-muted-foreground shrink-0"/>
                                                    <span className="flex-1">Copy</span>
                                                </ContextMenuItem>
                                                {/* Copy As Markdown Block — the Python editor's Edit ▸ row, mirrored for every kind (the selection wraps in a fenced block with this file's language). */}
                                                <ContextMenuItem
                                                    onClick={() => {
                                                        const code = getSelectionForRun();
                                                        if (!code.trim()) return;
                                                        const ext = (fileName.split(".").pop() || "").toLowerCase();
                                                        const fenceLanguage =
                                                            ext === "md" ? "markdown" : ext === "sh" ? "bash" : ext === "py" ? "python" : ext === "m" ? "matlab" : ext;
                                                        void navigator.clipboard?.writeText("```" + fenceLanguage + "\n" + code.replace(/\s+$/, "") + "\n```").catch(() => toast({title: "Copy failed", variant: "destructive"}));
                                                    }}
                                                    className="gap-2 cursor-pointer"
                                                    title="Copy the selection wrapped in a fenced Markdown code block — paste straight into a README or issue"
                                                >
                                                    <Braces className="size-3.5 text-muted-foreground shrink-0"/>
                                                    <span className="flex-1">Copy As Markdown Block</span>
                                                </ContextMenuItem>
                                                <ContextMenuItem onClick={() => void editContextPaste()}
                                                                 className="gap-2 cursor-pointer"
                                                                 title="Paste from the clipboard at the caret">
                                                    <ClipboardPaste
                                                        className="size-3.5 text-muted-foreground shrink-0"/>
                                                    <span className="flex-1">Paste</span>
                                                </ContextMenuItem>
                                                <ContextMenuItem onClick={editContextSelectAll}
                                                                 className="gap-2 cursor-pointer"
                                                                 title="Select the entire file contents">
                                                    <TextSelect className="size-3.5 text-muted-foreground shrink-0"/>
                                                    <span className="flex-1">Select All</span>
                                                    <span className="text-[10px] text-muted-foreground">Ctrl+A</span>
                                                </ContextMenuItem>
                                                <ContextMenuSeparator/>
                                                <ContextMenuSub>
                                                    <ContextMenuSubTrigger className="gap-2 cursor-pointer"
                                                                           title="Comment, duplicate, move, delete, join or reorder the selected lines">
                                                        <ListTree className="size-3.5 text-icon-info shrink-0"/>
                                                        <span className="flex-1">Lines</span>
                                                    </ContextMenuSubTrigger>
                                                    <ContextMenuSubContent className="w-56">
                                                        <ContextMenuItem onClick={() => runLineOp("comment")}
                                                                         className="gap-2 cursor-pointer"
                                                                         title="Toggle the line comment on the selected lines (…the Python editor's Toggle comment)">
                                                            <MessageSquare
                                                                className="size-3.5 text-muted-foreground shrink-0"/>
                                                            <span className="flex-1">Toggle Comment</span>
                                                        </ContextMenuItem>
                                                        <ContextMenuItem onClick={() => runLineOp("duplicate")}
                                                                         className="gap-2 cursor-pointer"
                                                                         title="Duplicate the selected lines">
                                                            <CopyPlus
                                                                className="size-3.5 text-muted-foreground shrink-0"/>
                                                            <span className="flex-1">Duplicate Line</span>
                                                        </ContextMenuItem>
                                                        <ContextMenuSeparator/>
                                                        <ContextMenuItem onClick={() => runLineOp("up")}
                                                                         className="gap-2 cursor-pointer"
                                                                         title="Move the selected lines up">
                                                            <ArrowUp
                                                                className="size-3.5 text-muted-foreground shrink-0"/>
                                                            <span className="flex-1">Move Line Up</span>
                                                        </ContextMenuItem>
                                                        <ContextMenuItem onClick={() => runLineOp("down")}
                                                                         className="gap-2 cursor-pointer"
                                                                         title="Move the selected lines down">
                                                            <ArrowDown
                                                                className="size-3.5 text-muted-foreground shrink-0"/>
                                                            <span className="flex-1">Move Line Down</span>
                                                        </ContextMenuItem>
                                                        <ContextMenuSeparator/>
                                                        <ContextMenuItem onClick={() => runLineOp("delete")}
                                                                         className="gap-2 cursor-pointer"
                                                                         title="Delete the selected lines">
                                                            <Trash2
                                                                className="size-3.5 text-muted-foreground shrink-0"/>
                                                            <span className="flex-1">Delete Line</span>
                                                        </ContextMenuItem>
                                                        <ContextMenuItem onClick={() => runLineOp("join")}
                                                                         className="gap-2 cursor-pointer"
                                                                         title="Join the selected lines into one">
                                                            <Merge className="size-3.5 text-muted-foreground shrink-0"/>
                                                            <span className="flex-1">Join Lines</span>
                                                        </ContextMenuItem>
                                                        <ContextMenuItem onClick={() => runLineOp("sort")}
                                                                         className="gap-2 cursor-pointer"
                                                                         title="Sort the selected lines alphabetically">
                                                            <ArrowDownAZ
                                                                className="size-3.5 text-muted-foreground shrink-0"/>
                                                            <span className="flex-1">Sort Selected Lines</span>
                                                        </ContextMenuItem>
                                                        <ContextMenuItem onClick={() => runLineOp("unique")}
                                                                         className="gap-2 cursor-pointer"
                                                                         title="Remove duplicate lines from the selection (first occurrence wins, blank lines kept)">
                                                            <Filter
                                                                className="size-3.5 text-muted-foreground shrink-0"/>
                                                            <span className="flex-1">Unique Lines</span>
                                                        </ContextMenuItem>
                                                        <ContextMenuItem onClick={() => runLineOp("reverse")}
                                                                         className="gap-2 cursor-pointer"
                                                                         title="Reverse the order of the selected lines">
                                                            <ArrowDownUp
                                                                className="size-3.5 text-muted-foreground shrink-0"/>
                                                            <span className="flex-1">Reverse Lines</span>
                                                        </ContextMenuItem>
                                                        <ContextMenuItem onClick={() => runLineOp("shuffle")}
                                                                         className="gap-2 cursor-pointer"
                                                                         title="Shuffle the selected lines into a random order">
                                                            <Shuffle
                                                                className="size-3.5 text-muted-foreground shrink-0"/>
                                                            <span className="flex-1">Shuffle Lines</span>
                                                        </ContextMenuItem>
                                                    </ContextMenuSubContent>
                                                </ContextMenuSub>
                                                <ContextMenuSub>
                                                    <ContextMenuSubTrigger className="gap-2 cursor-pointer"
                                                                           title="Convert the selection (or word at the caret) to another case style">
                                                        <Type className="size-3.5 text-muted-foreground shrink-0"/>
                                                        <span className="flex-1">Convert Case</span>
                                                    </ContextMenuSubTrigger>
                                                    <ContextMenuSubContent className="w-56">
                                                        {(
                                                            [
                                                                ["upper", "UPPERCASE"],
                                                                ["lower", "lowercase"],
                                                                ["title", "Title Case"],
                                                                ["camel", "camelCase"],
                                                                ["pascal", "PascalCase"],
                                                                ["snake", "snake_case"],
                                                                ["kebab", "kebab-case"],
                                                                ["constant", "CONSTANT_CASE"],
                                                            ] as const
                                                        ).map(([kind, label]) => (
                                                            <ContextMenuItem
                                                                key={kind}
                                                                onClick={() => editContextCase(kind)}
                                                                className="gap-2 cursor-pointer"
                                                                title={`Convert the selection (or word at the caret) to ${label}`}
                                                            >
                                                                <Type
                                                                    className="size-3.5 text-muted-foreground shrink-0"/>
                                                                <span className="flex-1">{label}</span>
                                                            </ContextMenuItem>
                                                        ))}
                                                    </ContextMenuSubContent>
                                                </ContextMenuSub>
                                                <ContextMenuSeparator/>
                                                <ContextMenuItem onClick={() => runLineOp("trim")}
                                                                 className="gap-2 cursor-pointer"
                                                                 title="Remove trailing whitespace from every line in the file">
                                                    <Eraser className="size-3.5 text-muted-foreground shrink-0"/>
                                                    <span className="flex-1">Trim Trailing Whitespace</span>
                                                </ContextMenuItem>
                                            </ContextMenuSubContent>
                                        </ContextMenuSub>),
                                    // AI ▸ — Explain / Improve / Docstring (the kind gate is
                                    // the spec's canAiCode — R and Shell now qualify too).
                                    ai: () => aiCodeKind && onAiPrompt ? (
                                        <ContextMenuSub>
                                            <ContextMenuSubTrigger
                                                className="gap-2 cursor-pointer"
                                                title="Explain, improve, or document the selected code with the integrated AI"
                                            >
                                                <Sparkles className="size-3.5 text-amber-500 shrink-0"/>
                                                <span className="flex-1">AI</span>
                                            </ContextMenuSubTrigger>
                                            <ContextMenuSubContent className="w-60">
                                                <ContextMenuItem
                                                    onClick={() =>
                                                        onAiPrompt(
                                                            `Explain this ${RUNTIME_LABEL_BY_LANGUAGE[headerRunLanguage ?? ""] ?? fileKind} code step by step:\n\n\`\`\`\n${getSelectionForAi().slice(0, 6000)}\n\`\`\`\n\nWhat does it do, and are there any bugs or edge cases I should know about?`
                                                        )
                                                    }
                                                    className="gap-2 cursor-pointer"
                                                    title="Send the selection (or the whole buffer) to the AI chat with an explain prompt"
                                                >
                                                    <Sparkles className="size-3.5 text-amber-500 shrink-0"/>
                                                    <span className="flex-1">Explain Selection</span>
                                                </ContextMenuItem>
                                                <ContextMenuItem
                                                    onClick={() =>
                                                        onAiPrompt(
                                                            `Improve this ${RUNTIME_LABEL_BY_LANGUAGE[headerRunLanguage ?? ""] ?? fileKind} code:\n\n\`\`\`\n${getSelectionForAi().slice(0, 6000)}\n\`\`\`\n\nRewrite it cleaner and more idiomatic. Keep the behavior identical; show only the improved code plus a short list of what changed.`
                                                        )
                                                    }
                                                    className="gap-2 cursor-pointer"
                                                    title="Ask the AI to rewrite the selection (or buffer) cleaner — same behavior"
                                                >
                                                    <Wand2 className="size-3.5 text-violet-500 shrink-0"/>
                                                    <span className="flex-1">Improve Code</span>
                                                </ContextMenuItem>
                                                <ContextMenuItem
                                                    onClick={() =>
                                                        onAiPrompt(
                                                            `Write a documentation comment block for this code:\n\n\`\`\`\n${getSelectionForAi().slice(0, 6000)}\n\`\`\`\n\nReturn ONLY the completed code with the documentation added, in the language's own comment style.`
                                                        )
                                                    }
                                                    className="gap-2 cursor-pointer"
                                                    title="Ask the AI to add a documentation block to the selection"
                                                >
                                                    <FileText className="size-3.5 text-icon-info shrink-0"/>
                                                    <span className="flex-1">Generate Documentation</span>
                                                </ContextMenuItem>
                                                {/* Generate Tests — the Python editor's 4th AI ▸ row, mirrored: the chat writes a test suite in THIS language. */}
                                                <ContextMenuItem
                                                    onClick={() =>
                                                        onAiPrompt(
                                                            `Write a focused test suite for this ${RUNTIME_LABEL_BY_LANGUAGE[headerRunLanguage ?? ""] ?? fileKind} code:\n\n\`\`\`\n${getSelectionForAi().slice(0, 6000)}\n\`\`\`\n\nGive a runnable test file (the language's standard test runner) covering the happy path, edge cases and error handling — no explanations, just the file plus a one-line run command.`
                                                        )
                                                    }
                                                    className="gap-2 cursor-pointer"
                                                    title="Ask the AI to write a test suite for the selection (or the whole buffer)"
                                                >
                                                    <FlaskConical className="size-3.5 text-emerald-500 shrink-0"/>
                                                    <span className="flex-1">Generate Tests</span>
                                                </ContextMenuItem>
                                            </ContextMenuSubContent>
                                        </ContextMenuSub>
                                    ) : null,
                                    // Clipboard ▸ — the file-level copy flavors (the
                                    // separator before it is canonical).
                                    clipboard: () => (
                                        <ContextMenuSub>
                                            <ContextMenuSubTrigger className="gap-2 cursor-pointer"
                                                                   title="Copy the file name or its absolute path">
                                                <Copy className="size-3.5 text-muted-foreground shrink-0"/>
                                                <span className="flex-1">Clipboard</span>
                                            </ContextMenuSubTrigger>
                                            <ContextMenuSubContent className="w-56">
                                                <ContextMenuItem
                                                    onClick={() => void navigator.clipboard.writeText(fileName.replace(/\.[^.]+$/, ""))}
                                                    className="gap-2 cursor-pointer"
                                                    title="Copy the file name without its path or extension — data.csv → data"
                                                >
                                                    <FileType2 className="size-3.5 text-muted-foreground shrink-0"/>
                                                    <span className="flex-1">Copy File Name</span>
                                                </ContextMenuItem>
                                                <ContextMenuItem
                                                    onClick={() => {
                                                        void (async () => {
                                                            try {
                                                                const res = await fetch(
                                                                    `/api/resolve-path?folder=${encodeURIComponent(folderSlug)}&file=${encodeURIComponent(fileSlug)}`
                                                                );
                                                                const data = await res.json();
                                                                if (res.ok && data.absPath) await navigator.clipboard.writeText(String(data.absPath));
                                                            } catch {
                                                                /* ignore */
                                                            }
                                                        })();
                                                    }}
                                                    className="gap-2 cursor-pointer"
                                                    title="Copy this file's absolute filesystem path (server-side) to the clipboard"
                                                >
                                                    <Hash className="size-3.5 text-muted-foreground shrink-0"/>
                                                    <span className="flex-1">Copy File Path</span>
                                                </ContextMenuItem>
                                                {/* Copy Path With Line — the Python editor's Clipboard ▸ row (path + :caretLine), mirrored from the textarea's caret. */}
                                                <ContextMenuItem
                                                    onClick={() => {
                                                        void (async () => {
                                                            try {
                                                                const res = await fetch(
                                                                    `/api/resolve-path?folder=${encodeURIComponent(folderSlug)}&file=${encodeURIComponent(fileSlug)}`
                                                                );
                                                                const data = await res.json();
                                                                if (!res.ok || !data.absPath) return;
                                                                const ta = editTextareaRef.current;
                                                                const line = ta
                                                                    ? editContent.slice(0, ta.selectionStart).split("\n").length
                                                                    : 1;
                                                                await navigator.clipboard.writeText(`${String(data.absPath)}:${line}`);
                                                            } catch {
                                                                /* ignore */
                                                            }
                                                        })();
                                                    }}
                                                    className="gap-2 cursor-pointer"
                                                    title="Copy the absolute path plus the caret's line number — path:line, the jump-to-source format"
                                                >
                                                    <FileType2 className="size-3.5 text-muted-foreground shrink-0"/>
                                                    <span className="flex-1">Copy Path With Line</span>
                                                </ContextMenuItem>
                                            </ContextMenuSubContent>
                                        </ContextMenuSub>),
                                    // Insert Block ▸ — the styled block inserts.
                                    insertblock: () => insertBlocks.length > 0 ? (
                                        <ContextMenuSub>
                                            <ContextMenuSubTrigger className="gap-2 cursor-pointer"
                                                                   title="Insert a styled block at the cursor">
                                                <SquarePlus className="size-3.5 text-emerald-500 shrink-0"/>
                                                <span className="flex-1">Insert Block</span>
                                            </ContextMenuSubTrigger>
                                            <ContextMenuSubContent className="w-60 max-h-[420px] overflow-y-auto">
                                                {blockCategories(insertBlocks).map((cat) => (
                                                    <React.Fragment key={cat}>
                                                        <ContextMenuLabel
                                                            className="text-[10px] uppercase tracking-wider text-muted-foreground">
                                                            {cat}
                                                        </ContextMenuLabel>
                                                        {insertBlocks
                                                            .filter((b) => b.category === cat)
                                                            .map((b) => (
                                                                <ContextMenuItem
                                                                    key={b.id}
                                                                    onClick={() => insertBlockAtCaret(b.template)}
                                                                    className="gap-2 cursor-pointer"
                                                                    title={b.description}
                                                                >
                                                                    <span className="flex-1 truncate">{b.label}</span>
                                                                </ContextMenuItem>
                                                            ))}
                                                    </React.Fragment>
                                                ))}
                                            </ContextMenuSubContent>
                                        </ContextMenuSub>
                                    ) : null,
                                }}
                            />
                        </ContextMenuContent>
                    ) : (
                        /* Read-mode right-click menu — view mode previously
had NO custom menu at all (every right-click was the
browser's native one). Mirrors the CodeViewer's view menu.: the
twelve top-level rows collapsed into SIX — Edit file, Open
in split view, then every formatter twin under ONE
Formatting ▸ submenu and every copy flavor under ONE
Clipboard ▸ submenu (the five Copy rows used to sprawl at
the top level), plus Reveal + Download. */
                        <ContextMenuContent className="w-60">
                            {/* The VIEW menu is data-driven off the SAME spec — the
                Python view layout is the master template. */}
                            <MenuHeader name={fileName} title={fileName}/>
                            <AnalyzeLogMenuItem fileName={fileName} content={unionSource}/>
                            <MenuGroups
                                kind={fileKind}
                                surface="editor-view"
                                groups={{
                                    // Run ▸ — ONE runner submenu (the double-Run fix: the old
                                    // direct Run item + the separate Run ▸ selection submenu
                                    // both showed "Run"). Whole-file + the view-mode selection.
                                    run: () => headerRunLanguage && headerRunLanguage !== "python" && (onRun || onRunSelection) ? (
                                        <ContextMenuSub>
                                            <ContextMenuSubTrigger
                                                className="gap-2 cursor-pointer"
                                                title={`Run the whole file or the selected lines in ${RUNTIME_LABEL_BY_LANGUAGE[headerRunLanguage] ?? headerRunLanguage}`}
                                            >
                                                <Play className="size-3.5 text-emerald-500 shrink-0"/>
                                                <span className="flex-1">Run</span>
                                            </ContextMenuSubTrigger>
                                            <ContextMenuSubContent className="w-60">
                                                {onRun && (
                                                    <ContextMenuItem
                                                        onClick={onRun}
                                                        className="gap-2 cursor-pointer"
                                                        title={`Run this ${RUNTIME_LABEL_BY_LANGUAGE[headerRunLanguage] ?? headerRunLanguage} file — the output streams into the Output panel below (same as the header Run button)`}
                                                    >
                                                        <Play className="size-3.5 text-emerald-500 shrink-0"/>
                                                        <span className="flex-1">Run File</span>
                                                    </ContextMenuItem>
                                                )}
                                                {onRunSelection && (
                                                    <ContextMenuItem
                                                        onClick={() => {
                                                            const sel = window.getSelection();
                                                            const text = sel ? sel.toString() : "";
                                                            if (text.trim()) onRunSelection(text);
                                                        }}
                                                        className="gap-2 cursor-pointer"
                                                        title={`Run the SELECTED lines (the highlighted text) in ${RUNTIME_LABEL_BY_LANGUAGE[headerRunLanguage] ?? headerRunLanguage} — output streams to the panel below`}
                                                    >
                                                        <Play className="size-3.5 text-emerald-500 shrink-0"/>
                                                        <span
                                                            className="flex-1">Run Selection In {RUNTIME_LABEL_BY_LANGUAGE[headerRunLanguage] ?? headerRunLanguage}</span>
                                                    </ContextMenuItem>
                                                )}
                                            </ContextMenuSubContent>
                                        </ContextMenuSub>
                                    ) : null,
                                    // Edit File — the mode switch.
                                    editfile: () => editableKind && onSaveEdit ? (
                                        <ContextMenuItem onClick={startEdit} className="gap-2 cursor-pointer"
                                                         title="Switch to edit mode (inline textarea editor for this file type)">
                                            <Pencil className="size-3.5 text-emerald-500 shrink-0"/>
                                            <span className="flex-1">Edit File</span>
                                        </ContextMenuItem>
                                    ) : null,
                                    // AI — the master template's "Explain Selection With AI…".
                                    ai: () => aiCodeKind && onAiPrompt ? (
                                        <ContextMenuItem
                                            onClick={() => {
                                                const sel = window.getSelection();
                                                const text = sel ? sel.toString().trim() : "";
                                                if (text) onAiPrompt(`Explain this selected code step by step:\n\n\`\`\`\n${text.slice(0, 6000)}\n\`\`\`\n\nWhat does it do, and are there any bugs or edge cases I should know about?`);
                                            }}
                                            className="gap-2 cursor-pointer"
                                            title="Send the selected lines to the AI chat sidebar with a request to explain them"
                                        >
                                            <Sparkles className="size-3.5 text-violet-500 shrink-0"/>
                                            <span className="flex-1">Explain Selection With AI…</span>
                                        </ContextMenuItem>
                                    ) : null,
                                    // Navigate ▸ — Find (drift fix: non-Python parity) +
                                    // split view + select all.
                                    navigate: () => (
                                        <ContextMenuSub>
                                            <ContextMenuSubTrigger className="gap-2 cursor-pointer"
                                                                   title="Open this file side-by-side, or select the whole rendered body">
                                                <Columns2 className="size-3.5 text-icon-info shrink-0"/>
                                                <span className="flex-1">Navigate</span>
                                            </ContextMenuSubTrigger>
                                            <ContextMenuSubContent className="w-56">
                                                <ContextMenuItem
                                                    onClick={() => window.dispatchEvent(new Event("praxam:split-editor"))}
                                                    className="gap-2 cursor-pointer"
                                                    title="Show this file side-by-side in the read-only split pane (Ctrl+\\ toggles it back)"
                                                >
                                                    <Columns2 className="size-3.5 text-icon-info shrink-0"/>
                                                    <span className="flex-1">Open In Split View</span>
                                                </ContextMenuItem>
                                                <ContextMenuItem onClick={() => openFindBar()}
                                                                 className="gap-2 cursor-pointer"
                                                                 title="Find in this file (Ctrl+F) — the in-file find bar / the browser find, prefilled with the current selection">
                                                    <Search className="size-3.5 text-icon-info shrink-0"/>
                                                    <span className="flex-1">Find…</span>
                                                    <span className="text-[10px] text-muted-foreground">Ctrl+F</span>
                                                </ContextMenuItem>
                                                <ContextMenuItem
                                                    onClick={() => {
                                                        // Select the rendered body: the closest scrollable
                                                        // container above this menu's portal host is the
                                                        // viewer body (works for every kind's renderer).
                                                        const menu = document.querySelector("[data-radix-popper-content-wrapper] [role=menu]") ?? document.activeElement;
                                                        const root = (menu as HTMLElement | null)?.closest("[data-file-viewer-body]") ?? mdBodyScrollRef.current;
                                                        const body = (root as HTMLElement | null) ?? mdBodyScrollRef.current;
                                                        if (!body) return;
                                                        const range = document.createRange();
                                                        range.selectNodeContents(body);
                                                        const sel = window.getSelection();
                                                        if (sel) {
                                                            sel.removeAllRanges();
                                                            sel.addRange(range);
                                                        }
                                                    }}
                                                    className="gap-2 cursor-pointer"
                                                    title="Select the whole rendered body (then Copy, or let the browser find prefill from it)"
                                                >
                                                    <TextSelect className="size-3.5 text-muted-foreground shrink-0"/>
                                                    <span className="flex-1">Select All</span>
                                                </ContextMenuItem>
                                            </ContextMenuSubContent>
                                        </ContextMenuSub>),
                                    // Format ▸ — the SAME twins edit mode offers.
                                    format: () => fmtKindEntry && onSaveEdit && !locked && !fetchError ? (
                                        <ContextMenuSub>
                                            <ContextMenuSubTrigger className="gap-2 cursor-pointer"
                                                                   title="Auto-format / Auto-indent this file — the exact engines edit mode uses (undoable, and in view mode it switches to the editor with the formatted buffer)">
                                                <Wand2 className="size-3.5 text-emerald-500 shrink-0"/>
                                                <span className="flex-1">Format</span>
                                            </ContextMenuSubTrigger>
                                            <ContextMenuSubContent className="w-60">
                                                <ContextMenuItem onClick={() => void runFormatter("format")}
                                                                 className="gap-2 cursor-pointer"
                                                                 title={fmtKindEntry.formatTitle}>
                                                    <Wand2 className="size-3.5 text-emerald-500 shrink-0"/>
                                                    <span className="flex-1">Auto-Format {fmtKindEntry.label}</span>
                                                </ContextMenuItem>
                                                {fmtKindEntry.hasIndentTwin !== false && (
                                                    <ContextMenuItem onClick={() => void runFormatter("indent")}
                                                                     className="gap-2 cursor-pointer"
                                                                     title={fmtKindEntry.indentTitle ?? "Re-indent to the configured indentation — line content untouched"}>
                                                        <ListTree className="size-3.5 text-icon-info shrink-0"/>
                                                        <span className="flex-1">Auto-Indent {fmtKindEntry.label}</span>
                                                    </ContextMenuItem>
                                                )}
                                            </ContextMenuSubContent>
                                        </ContextMenuSub>
                                    ) : null,
                                    // runselection — FOLDED into the Run ▸ submenu above (the
                                    // double-Run fix); this group intentionally renders nothing.
                                    runselection: () => null,
                                    // Refactor ▸ — the language-blind project refactors.
                                    refactor: () => aiCodeKind ? (
                                        <ContextMenuSub>
                                            <ContextMenuSubTrigger className="gap-2 cursor-pointer"
                                                                   title="Rename the selected symbol or find its usages across the project">
                                                <Wand2 className="size-3.5 text-violet-500 shrink-0"/>
                                                <span className="flex-1">Refactor</span>
                                            </ContextMenuSubTrigger>
                                            <ContextMenuSubContent className="w-60">
                                                <ContextMenuItem
                                                    onClick={() => {
                                                        const symbol = getSelectedSymbol();
                                                        if (symbol) window.dispatchEvent(new CustomEvent("praxam:rename-symbol", {detail: {symbol}}));
                                                    }}
                                                    className="gap-2 cursor-pointer"
                                                    title="Rename the selected symbol (word-boundary replace across the whole project)"
                                                >
                                                    <PencilLine className="size-3.5 text-icon-info shrink-0"/>
                                                    <span className="flex-1">Rename Symbol…</span>
                                                    <span className="text-[10px] text-muted-foreground">⇧F6</span>
                                                </ContextMenuItem>
                                                <ContextMenuItem
                                                    onClick={() => {
                                                        const symbol = getSelectedSymbol();
                                                        if (symbol) window.dispatchEvent(new CustomEvent("praxam:find-usages", {detail: {symbol}}));
                                                    }}
                                                    className="gap-2 cursor-pointer"
                                                    title="Find every occurrence of the selected symbol across the project"
                                                >
                                                    <Regex className="size-3.5 text-amber-500 shrink-0"/>
                                                    <span className="flex-1">Find Usages…</span>
                                                    <span className="text-[10px] text-muted-foreground">⌥F7</span>
                                                </ContextMenuItem>
                                                {/* Peek References — the ⇧F12 popup at the caret:
                                        language-server references first (gopls / tsserver / rust-analyzer),
                                        the project text search as fallback. */}
                                                <ContextMenuItem
                                                    onClick={() => void openPeekReferences()}
                                                    className="gap-2 cursor-pointer"
                                                    title="Peek the references of the selected symbol in a popup at the caret — language-server results, project text search as fallback"
                                                >
                                                    <Search className="size-3.5 text-icon-info shrink-0"/>
                                                    <span className="flex-1">Peek References</span>
                                                    <span className="text-[10px] text-muted-foreground">⇧F12</span>
                                                </ContextMenuItem>
                                            </ContextMenuSubContent>
                                        </ContextMenuSub>
                                    ) : null,
                                    // Clipboard ▸ — the copy flavors (the separator before
                                    // it is the canonical one).
                                    clipboard: () => (
                                        <ContextMenuSub>
                                            <ContextMenuSubTrigger className="gap-2 cursor-pointer"
                                                                   title="Copy the contents, the selection, a fenced Markdown block, the file name, or the absolute path">
                                                <Copy className="size-3.5 text-muted-foreground shrink-0"/>
                                                <span className="flex-1">Clipboard</span>
                                            </ContextMenuSubTrigger>
                                            <ContextMenuSubContent className="w-60">
                                                {textLikeKind && !fetchError && (
                                                    <ContextMenuItem
                                                        onClick={() => {
                                                            void navigator.clipboard?.writeText(content).then(() => {
                                                                toast({
                                                                    title: "Copied",
                                                                    description: `${fileName} — ${content.length.toLocaleString()} characters`
                                                                });
                                                            }).catch(() => toast({title: "Copy failed", variant: "destructive"}));
                                                        }}
                                                        className="gap-2 cursor-pointer"
                                                        title="Copy the entire file contents to the clipboard"
                                                    >
                                                        <Copy className="size-3.5 text-muted-foreground shrink-0"/>
                                                        <span className="flex-1">Copy All</span>
                                                    </ContextMenuItem>
                                                )}
                                                {textLikeKind && !fetchError && (
                                                    <ContextMenuItem
                                                        onClick={() => {
                                                            const sel = window.getSelection();
                                                            const text = sel ? sel.toString() : "";
                                                            if (text) {
                                                                void navigator.clipboard?.writeText(text).catch(() => toast({title: "Copy failed", variant: "destructive"}));
                                                            }
                                                        }}
                                                        className="gap-2 cursor-pointer"
                                                        title="Copy the text currently selected in the view"
                                                    >
                                                        <Copy className="size-3.5 text-muted-foreground shrink-0"/>
                                                        <span className="flex-1">Copy Selection</span>
                                                    </ContextMenuItem>
                                                )}
                                                {textLikeKind && !fetchError && (
                                                    <ContextMenuItem
                                                        onClick={() => {
                                                            const sel = window.getSelection();
                                                            const text = sel ? sel.toString().replace(/\s+$/, "") : "";
                                                            if (!text.trim()) return;
                                                            const ext = (fileName.split(".").pop() || "").toLowerCase();
                                                            const fenceLanguage =
                                                                ext === "json" || ext === "yaml" || ext === "toml" || ext === "sql" || ext === "r" || ext === "csv" || ext === "sh" || ext === "md"
                                                                    ? ext === "md" ? "markdown" : ext === "sh" ? "bash" : ext
                                                                    : "";
                                                            const fenced = "```" + fenceLanguage + "\n" + text + "\n```";
                                                            void navigator.clipboard?.writeText(fenced).then(() => {
                                                                toast({
                                                                    title: "Copied as a Markdown code block",
                                                                    description: `${text.split("\n").length} lines fenced as ${fenceLanguage || "plain text"}.`
                                                                });
                                                            }).catch(() => toast({title: "Copy failed", variant: "destructive"}));
                                                        }}
                                                        className="gap-2 cursor-pointer"
                                                        title="Copy the selected lines wrapped in a fenced Markdown code block — paste straight into a README or issue"
                                                    >
                                                        <Braces className="size-3.5 text-muted-foreground shrink-0"/>
                                                        <span className="flex-1">Copy As Markdown Block</span>
                                                    </ContextMenuItem>
                                                )}
                                                <ContextMenuItem
                                                    onClick={() => {
                                                        void navigator.clipboard.writeText(fileName.replace(/\.[^.]+$/, "")).then(() => {
                                                            toast({
                                                                title: "Copied file name",
                                                                description: fileName.replace(/\.[^.]+$/, "")
                                                            });
                                                        }).catch(() => toast({title: "Copy failed", variant: "destructive"}));
                                                    }}
                                                    className="gap-2 cursor-pointer"
                                                    title="Copy the file name without its path or extension — data.csv → data"
                                                >
                                                    <FileType2 className="size-3.5 text-muted-foreground shrink-0"/>
                                                    <span className="flex-1">Copy File Name</span>
                                                </ContextMenuItem>
                                                <ContextMenuItem
                                                    onClick={() => {
                                                        void (async () => {
                                                            try {
                                                                const res = await fetch(
                                                                    `/api/resolve-path?folder=${encodeURIComponent(folderSlug)}&file=${encodeURIComponent(fileSlug)}`
                                                                );
                                                                const data = await res.json();
                                                                if (!res.ok || !data.absPath) {
                                                                    toast({
                                                                        variant: "destructive",
                                                                        title: data.error ?? "Could not resolve path."
                                                                    });
                                                                    return;
                                                                }
                                                                await navigator.clipboard.writeText(String(data.absPath));
                                                                toast({
                                                                    title: "Copied absolute path",
                                                                    description: String(data.absPath)
                                                                });
                                                            } catch {
                                                                toast({
                                                                    variant: "destructive",
                                                                    title: "Could not copy the path."
                                                                });
                                                            }
                                                        })();
                                                    }}
                                                    className="gap-2 cursor-pointer"
                                                    title="Copy this file's absolute filesystem path (server-side) to the clipboard"
                                                >
                                                    <Hash className="size-3.5 text-muted-foreground shrink-0"/>
                                                    <span className="flex-1">Copy File Path</span>
                                                </ContextMenuItem>
                                            </ContextMenuSubContent>
                                        </ContextMenuSub>),
                                    // File ▸ — download / reveal / history.
                                    file: () => (
                                        <ContextMenuSub>
                                            <ContextMenuSubTrigger className="gap-2 cursor-pointer"
                                                                   title="Download, reveal in Explorer, local history">
                                                <Download className="size-3.5 text-purple-500 shrink-0"/>
                                                <span className="flex-1">File</span>
                                            </ContextMenuSubTrigger>
                                            <ContextMenuSubContent className="w-60">
                                                <ContextMenuItem onClick={downloadFile} className="gap-2 cursor-pointer"
                                                                 title="Download this file to your computer">
                                                    <Download className="size-3.5 text-purple-500 shrink-0"/>
                                                    <span className="flex-1">Download</span>
                                                </ContextMenuItem>
                                                <ContextMenuItem
                                                    onClick={() => window.dispatchEvent(new CustomEvent("praxam:reveal-current"))}
                                                    className="gap-2 cursor-pointer"
                                                    title="Reveal this file in the Explorer's file tree (expands its folder and highlights the row)"
                                                >
                                                    <ListTree className="size-3.5 text-emerald-500 shrink-0"/>
                                                    <span className="flex-1">Reveal In Explorer</span>
                                                </ContextMenuItem>
                                                <ContextMenuItem
                                                    onClick={() => window.dispatchEvent(new CustomEvent("praxam:open-local-history"))}
                                                    className="gap-2 cursor-pointer"
                                                    title="Open the local file history panel — every save created a snapshot you can diff and roll back to"
                                                >
                                                    <History className="size-3.5 text-amber-500 shrink-0"/>
                                                    <span className="flex-1">Local File History…</span>
                                                </ContextMenuItem>
                                                {/* New File From Selection — view-mode twin of the Python editor's File ▸ row: the browser selection becomes a new file's content. */}
                                                <ContextMenuItem
                                                    onClick={() => {
                                                        const sel = window.getSelection();
                                                        const text = sel ? sel.toString().trim() : "";
                                                        if (text) {
                                                            window.dispatchEvent(
                                                                new CustomEvent("praxam:new-file-from-selection", {
                                                                    detail: {code: text},
                                                                })
                                                            );
                                                        }
                                                    }}
                                                    className="gap-2 cursor-pointer"
                                                    title="Create a NEW file whose content is the selected lines — asks for folder + name"
                                                >
                                                    <FilePlus2 className="size-3.5 text-emerald-500 shrink-0"/>
                                                    <span className="flex-1">New File From Selection…</span>
                                                </ContextMenuItem>
                                                {onOpenFolder && (
                                                    <ContextMenuItem onClick={onOpenFolder}
                                                                     className="gap-2 cursor-pointer"
                                                                     title="Open the containing folder in your OS file explorer">
                                                        <FolderOpen className="size-3.5 text-cyan-500 shrink-0"/>
                                                        <span className="flex-1">Open Containing Folder</span>
                                                    </ContextMenuItem>
                                                )}
                                            </ContextMenuSubContent>
                                        </ContextMenuSub>),
                                    // View ▸ — the closing group: zoom and wrap controls.
                                    view: () => (
                                        <ContextMenuSub>
                                            <ContextMenuSubTrigger className="gap-2 cursor-pointer"
                                                                   title="Zoom and wrap controls for this view">
                                                <Eye className="size-3.5 text-muted-foreground shrink-0"/>
                                                <span className="flex-1">View</span>
                                            </ContextMenuSubTrigger>
                                            <ContextMenuSubContent className="w-56">
                                                <ContextMenuItem
                                                    onClick={() => applyZoom(Math.min(fileKind === "image" ? 8 : 3, zoom * (fileKind === "image" ? 1.25 : 1.15)))}
                                                    className="gap-2 cursor-pointer"
                                                    title={fileKind === "image" ? "Zoom the image in (25% per step, remembered)" : "Zoom the view in (15% per step, remembered per file kind)"}
                                                >
                                                    <ZoomIn className="size-3.5 text-muted-foreground shrink-0"/>
                                                    <span className="flex-1">Zoom In</span>
                                                </ContextMenuItem>
                                                <ContextMenuItem
                                                    onClick={() => applyZoom(Math.max(fileKind === "image" ? 0.1 : 0.5, zoom / (fileKind === "image" ? 1.25 : 1.15)))}
                                                    className="gap-2 cursor-pointer"
                                                    title={fileKind === "image" ? "Zoom the image out (25% per step, remembered)" : "Zoom the view out (15% per step, remembered per file kind)"}
                                                >
                                                    <ZoomOut className="size-3.5 text-muted-foreground shrink-0"/>
                                                    <span className="flex-1">Zoom Out</span>
                                                </ContextMenuItem>
                                                <ContextMenuItem
                                                    onClick={() => applyZoom(1)}
                                                    className="gap-2 cursor-pointer"
                                                    title={fileKind === "image" ? "Reset the image zoom to fit (100%)" : "Reset the view zoom to 100%"}
                                                >
                                                    <Eye className="size-3.5 text-muted-foreground shrink-0"/>
                                                    <span className="flex-1">Reset Zoom</span>
                                                </ContextMenuItem>
                                                {(fileKind === "html" || fileKind === "markdown") && (
                                                    <ContextMenuItem
                                                        onClick={() =>
                                                            fileKind === "html" ? setHtmlWrap((v) => !v) : setMdSourceWrap((v) => !v)
                                                        }
                                                        className="gap-2 cursor-pointer"
                                                        title="Wrap long source lines (no horizontal scrolling) — the same toggle the source toolbar has"
                                                    >
                                                        <WrapText className="size-3.5 text-muted-foreground shrink-0"/>
                                                        <span className="flex-1">Toggle Wrap</span>
                                                    </ContextMenuItem>
                                                )}
                                            </ContextMenuSubContent>
                                        </ContextMenuSub>),
                                }}
                            />
                        </ContextMenuContent>
                    )}
                </ContextMenu>
                {/* the MINIMAP rail (plan) — only the plain-textarea edit
surface; MarkdownStudio owns its own scrolling. Renders
nothing while the body's scroll container is not
scrollable (the component itself decides + hides). */}
                {editMode && fileKind !== "markdown" && (
                    <MinimapColumn scrollRef={mdBodyScrollRef} text={editContent} dark={isDark} searchQuery={findQuery}/>
                )}
                {/* ─── PEEK REFERENCES (⇧F12) — anchored at the caret ──
            The shared popup (the Python editor's component), positioned
            by the anchor computed at open time (peekAnchorForCaret —
            coordinates in this body wrapper's space, hence the
            absolutely-positioned wrapper). Same-file rows jump inside
            the viewer; cross-file rows dispatch praxam:open-reference
            (page.tsx's listener performs the guarded file switch). */}
                {peekRefs.open && (
                    <div className="absolute z-40" style={{top: peekRefs.anchor.top, left: peekRefs.anchor.left}}>
                        <PeekReferencesPopup
                            symbol={peekRefs.symbol}
                            anchor={{top: 0, left: 0}}
                            currentFile={{folderSlug, fileSlug}}
                            hitsOverride={peekRefs.hitsOverride}
                            titleOverride={peekRefs.titleOverride}
                            onClose={() => setPeekRefs((v) => ({...v, open: false, hitsOverride: undefined, titleOverride: undefined}))}
                            onJump={jumpPeekReference}
                        />
                    </div>
                )}
            </div>

            {/* the IDE-styled unsaved-changes confirm (
                remaining-issues round) — the same single AlertDialog the
                Python editor renders for its confirmEditGuard promises.
                Backs the view-mode-switch guard on every non-Python
                language (View button / toolbar Cancel / the context
                menu's "Switch To View Mode"). */}
            <AlertDialog
                open={!!editGuard}
                onOpenChange={(open) => {
                    if (!open) {
                        editGuard?.resolve(false);
                        setEditGuard(null);
                    }
                }}
            >
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{editGuard?.title}</AlertDialogTitle>
                        <AlertDialogDescription>{editGuard?.description}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel onClick={() => {
                            editGuard?.resolve(false);
                            setEditGuard(null);
                        }}>
                            Keep editing
                        </AlertDialogCancel>
                        <AlertDialogAction
                            onClick={() => {
                                editGuard?.resolve(true);
                                setEditGuard(null);
                            }}
                        >
                            {editGuard?.confirmLabel}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </div>
    );
};

/* The edit-surface minimap now lives in components/minimap-column.tsx
 * (shared with the Python editor's view mode — code-viewer.tsx). */
export const FileViewer = React.memo(React.forwardRef(FileViewerInner));