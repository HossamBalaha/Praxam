"use client";

/**
 * LightbulbFixMenu — the mouse path to the quick fixes of ONE
 * diagnostic line (the keyboard path stays Alt+Enter's
 * `praxam:show-quickfixes` dialog — this menu reuses its data flow, it
 * does not replace it).
 *
 * Opening the menu triggers EXACTLY the fetch the right-click menu's
 * "Quick fixes" group runs (fetchLspCodeActions against the line's
 * first diagnostic — lib/pyright-client.ts), and computes the mypy
 * fixes with the Diagnostics panel's own computers
 * (computeAnnotationFix / computeCastFix — imported, never duplicated).
 * The rows:
 *   · every LSP quick fix the server offered — applied through the
 *     SAME applyRangeEdits splice the context menu uses, plus the
 *     `praxam:apply-text-edits` notification event;
 *   · "Add `: Any` annotation" / "Wrap in cast(...)" when the mypy
 *     computers find a safe insertion point (whole-buffer apply);
 *   · "Ignore with `# type: ignore`" for type-flavored diagnostics;
 *   · "Fix lint issues with ruff --fix" for fixable ruff codes — the
 *     QuickFixesDialog's own `praxam:format-current` event;
 *   · "Explain with AI" / "Fix with AI" — the host's onAiPrompt
 *     (the same route the editor's AI group uses);
 *   · "Open the quick-fixes dialog (Alt+Enter)".
 *
 * The whole-buffer applies ride the host's applyContent callback (the
 * viewer wires it to handleEditChange / replaceBuffer — the AI-apply
 * flow), so a fix lands in the LIVE buffer, undoable, in both modes.
 *
 * This module also owns the feature's HOST-SIDE machinery so the
 * 11.5k-line viewer keeps only a thin wiring: useLightbulbFixes (the
 * fix-availability memo + the whole-buffer apply path + the open-menu
 * state) and the LightbulbViewLayer / LightbulbEditLayer chip layers
 * (the gutter bulbs in both editor modes, which render THIS menu).
 */
import * as React from "react";
import {
    ArrowRightLeft,
    Ban,
    Lightbulb,
    Loader2,
    Sparkles,
    Wand2,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {fetchLspCodeActions, type LspCodeActionRow, lspOffFromSettings} from "@/lib/pyright-client";
import {applyRangeEdits} from "@/lib/lsp-mapping";
import {loadSettings} from "@/lib/settings";
import {computeAnnotationFix, computeCastFix} from "@/components/diagnostics-panel";
import type {Diagnostic} from "@/components/code-viewer-types";

/** The host wiring the menu needs (everything the viewer already owns). */
export interface LightbulbFixMenuProps {
    /** The 1-based line the bulb was clicked on. */
    line: number;
    /** The chip's absolute top px (the menu renders just below it). */
    top: number;
    /** The chip's absolute left px (the menu's left edge). */
    left: number;
    /** The diagnostics on that line (the squiggle list, already merged). */
    diagnostics: Diagnostic[];
    /** The LIVE buffer the fixes splice into. */
    buffer: string;
    /** The file identity for the LSP fetch. */
    folderSlug: string;
    fileSlug: string;
    fileName: string;
    /** Closes the menu (Escape / backdrop click / after an apply). */
    onClose: () => void;
    /** Applies a whole new buffer (the viewer's replaceBuffer path). */
    applyContent: (next: string) => void;
    /** The host's AI prompt route (the editor's Explain/Improve channel). */
    onAiPrompt?: (text: string) => void;
}

/** True for the ruff code families ruff --fix auto-fixes (the same
 *  /^[EFWI]/ test the Diagnostics panel's Fix button uses — the live
 *  lint embeds the code as a "F401 · message" prefix). */
export function isFixableRuffDiagnostic(message: string): boolean {
    return /^[EFWI]\d/.test(message);
}

/** True for mypy/pyright messages whose fixes the computers know. */
function isTypeFlavoredDiagnostic(message: string): boolean {
    return /\b(type|Type|annotation|Incompatible|Returning|arg-|return-value|assignment)\b/.test(message);
}

/** One spliceable row of the menu. */
interface MenuRow {
    key: string;
    title: string;
    icon: "wand" | "type" | "cast" | "ignore" | "ruff";
    apply: () => void;
    hint?: string;
}

/** The line's snippet for the AI prompts (the row ± 3 lines). */
function lineSnippet(buffer: string, line: number): string {
    const lines = buffer.split("\n");
    const first = Math.max(1, line - 3);
    const last = Math.min(lines.length, line + 3);
    const rows: string[] = [];
    for (let i = first; i <= last; i++) {
        rows.push(`${String(i).padStart(5, " ")} | ${lines[i - 1] ?? ""}`);
    }
    return rows.join("\n");
}

export function LightbulbFixMenu(props: LightbulbFixMenuProps) {
    const {line, top, left, diagnostics, buffer, folderSlug, fileSlug, fileName, onClose, applyContent, onAiPrompt} = props;
    // The LSP quick fixes (null = still loading; [] = none offered).
    const [actions, setActions] = React.useState<LspCodeActionRow[] | null>(null);
    // The busy flag while an apply is in flight.
    const [applying, setApplying] = React.useState(false);

    // ── The quickfix fetch — the QuickFixesGroup data flow verbatim:
    //    one POST /api/lsp/code-actions at the first diagnostic's
    //    position, aborted on close, gated by the settings' server
    //    toggles. ──
    React.useEffect(() => {
        const controller = new AbortController();
        const first = diagnostics[0];
        if (!first || !folderSlug || !fileSlug) {
            setActions([]);
            return;
        }
        // The settings' per-server toggles ride the request (the same
        // resolution the context menu's QuickFixesGroup performs).
        const {lspOff} = lspOffFromSettings(loadSettings());
        setActions(null);
        void fetchLspCodeActions({
            folder: folderSlug,
            file: fileSlug,
            content: buffer,
            line: first.line,
            col: first.col ?? 1,
            signal: controller.signal,
            ...(lspOff ? {lspOff} : {}),
        }).then((rows) => {
            if (!controller.signal.aborted) setActions(rows ?? []);
        }).catch(() => {
            if (!controller.signal.aborted) setActions([]);
        });
        return () => controller.abort();
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [folderSlug, fileSlug, line]);

    // ── The whole-buffer applies — every one rides applyContent (the
    //    viewer's replaceBuffer path: undoable, mode-switching). ──
    const runApply = (next: string | null) => {
        if (next === null || next === buffer) return;
        setApplying(true);
        applyContent(next);
        setApplying(false);
        onClose();
    };

    // The mypy computers run against the LIVE buffer (imported from the
    // Diagnostics panel — the same code its Annotate / Cast buttons run).
    const first = diagnostics[0];
    const annotateFix = first !== undefined
        ? computeAnnotationFix({line: first.line, col: first.col ?? 1, message: first.message}, buffer)
        : null;
    const castFix = first !== undefined
        ? computeCastFix({line: first.line, col: first.col ?? 1, message: first.message}, buffer)
        : null;
    const hasFixableRuff = diagnostics.some((d) => isFixableRuffDiagnostic(d.message));
    const hasTypeFlavor = diagnostics.some((d) => isTypeFlavoredDiagnostic(d.message));

    // The "# type: ignore" splice (guarded against double-adding).
    const ignoreFix = React.useMemo(() => {
        const lines = buffer.split("\n");
        const idx = line - 1;
        if (idx < 0 || idx >= lines.length) return null;
        if (/#\s*type:\s*ignore\b/.test(lines[idx])) return null;
        const next = lines.slice();
        next[idx] = `${next[idx].replace(/\s+$/, "")}  # type: ignore`;
        return next.join("\n");
    }, [buffer, line]);

    // The menu rows (LSP quick fixes first — they are the server's own).
    const rows: MenuRow[] = [];
    for (const action of actions ?? []) {
        rows.push({
            key: `lsp-${action.title}`,
            title: action.title,
            icon: "wand",
            hint: action.kind,
            apply: () => {
                // The applyQuickFix path verbatim: notify + splice the
                // exact 1-based range edits bottom-up (a rejected splice
                // is a no-op, never a partial fix).
                try {
                    window.dispatchEvent(new CustomEvent("praxam:apply-text-edits", {detail: {edits: action.edit}}));
                } catch {
                    /* no window — the direct path below is the guarantee */
                }
                const next = applyRangeEdits(buffer, action.edit);
                runApply(next);
            },
        });
    }
    if (annotateFix !== null) {
        rows.push({
            key: "mypy-annotate",
            title: "Add `: Any` type annotation",
            icon: "type",
            hint: "mypy quick fix",
            apply: () => runApply(annotateFix),
        });
    }
    if (castFix !== null) {
        rows.push({
            key: "mypy-cast",
            title: "Wrap the value in `cast(...)`",
            icon: "cast",
            hint: "mypy quick fix",
            apply: () => runApply(castFix),
        });
    }
    if (ignoreFix !== null && hasTypeFlavor) {
        rows.push({
            key: "mypy-ignore",
            title: "Ignore with `# type: ignore`",
            icon: "ignore",
            hint: "mypy quick fix",
            apply: () => runApply(ignoreFix),
        });
    }

    // Escape closes (the keyboard path's dialog stays Alt+Enter).
    // LAYERED-MODAL GUARD — this window-capture listener fires BEFORE
    // a Radix modal's own document-capture Escape handler, so
    // defaultPrevented cannot help here; the DOM query is the truth: an
    // open dialog ABOVE the menu takes the first Esc (the old
    // unconditional close+stopPropagation swallowed the key — the
    // topmost dialog the user aimed at stayed open behind it).
    React.useEffect(() => {
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "Escape") return;
            if (e.defaultPrevented) return;
            if (document.querySelector('[role="dialog"][data-state="open"]')) return;
            e.stopPropagation();
            onClose();
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, [onClose]);

    /* FULL KEYBOARD NAVIGATION (the "Lightbulb Fix Menu Keyboard
     * Navigation" accessibility item): the menu owns a roving active
     * row — ArrowDown/ArrowUp cycle (wrapping), Home/End jump, Enter
     * or Space runs the active action, and the container carries
     * aria-activedescendant so screen readers announce the highlighted
     * row. The container takes focus on open, so the keyboard never
     * leaves the editor's surface for long. */
    const menuRef = React.useRef<HTMLDivElement | null>(null);
    const [activeIndex, setActiveIndex] = React.useState(0);
    // The selectable actions in the SAME order the DOM renders them.
    const ruffRun = () => {
        // The QuickFixesDialog's "Format file" path — the page's
        // praxam:format-current handler runs the ruff/black fix.
        window.dispatchEvent(new CustomEvent("praxam:format-current"));
        onClose();
    };
    const explainRun = () => {
        onAiPrompt?.(`Explain this diagnostic on line ${line} of ${fileName}:\n\n${diagnostics.map((d) => `- ${d.message}`).join("\n")}\n\nThe code around it:\n\n\`\`\`\n${lineSnippet(buffer, line)}\n\`\`\`\n\nWhat does it mean and what is the underlying cause?`);
        onClose();
    };
    const aiFixRun = () => {
        onAiPrompt?.(`Fix this diagnostic on line ${line} of ${fileName}:\n\n${diagnostics.map((d) => `- ${d.message}`).join("\n")}\n\nThe code around it:\n\n\`\`\`\n${lineSnippet(buffer, line)}\n\`\`\`\n\nShow the corrected code for the offending region only, plus a one-line explanation.`);
        onClose();
    };
    const dialogRun = () => {
        window.dispatchEvent(new CustomEvent("praxam:show-quickfixes"));
        onClose();
    };
    const flatRuns: Array<() => void> = rows.map((row) => row.apply);
    if (hasFixableRuff) flatRuns.push(ruffRun);
    if (onAiPrompt) {
        flatRuns.push(explainRun);
        flatRuns.push(aiFixRun);
    }
    flatRuns.push(dialogRun);
    // The DOM index of each section button (assigned in render order).
    const ruffIndex = rows.length;
    const explainIndex = rows.length + (hasFixableRuff ? 1 : 0);
    const aiFixIndex = explainIndex + (onAiPrompt ? 1 : 0);
    const dialogIndex = flatRuns.length - 1;
    const activeItemRef = React.useRef<HTMLButtonElement | null>(null);
    React.useEffect(() => {
        // The active row scrolls into view (the roving row must never
        // sit below the max-h scroll boundary).
        activeItemRef.current?.scrollIntoView({block: "nearest"});
    }, [activeIndex]);
    React.useEffect(() => {
        // Focus the menu container on open — the arrow keys land here
        // without stealing the caret.
        menuRef.current?.focus();
    }, []);
    const onMenuKeyDown = (e: React.KeyboardEvent) => {
        const count = flatRuns.length;
        if (count === 0) return;
        if (e.key === "ArrowDown" || e.key === "ArrowUp" || e.key === "Home" || e.key === "End") {
            e.preventDefault();
            e.stopPropagation();
            setActiveIndex((prev) =>
                e.key === "ArrowDown" ? (prev + 1) % count :
                e.key === "ArrowUp" ? (prev - 1 + count) % count :
                e.key === "Home" ? 0 : count - 1
            );
        } else if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            e.stopPropagation();
            const run = flatRuns[activeIndex];
            if (run && !applying) run();
        }
    };

    /** The row icon by kind. */
    const RowIcon = ({kind}: {kind: MenuRow["icon"]}) => {
        if (kind === "type") return <Sparkles className="size-3.5 text-icon-info shrink-0"/>;
        if (kind === "cast") return <ArrowRightLeft className="size-3.5 text-icon-info shrink-0"/>;
        if (kind === "ignore") return <Ban className="size-3.5 text-muted-foreground shrink-0"/>;
        if (kind === "ruff") return <Wand2 className="size-3.5 text-violet-500 shrink-0"/>;
        return <Wand2 className="size-3.5 text-violet-500 shrink-0"/>;
    };

    return (
        <>
            {/* The click-away backdrop — ABSOLUTE (not fixed): the menu
                renders inside overlay containers that translate/clip, and
                a transformed ancestor would re-parent a fixed child.
                pointer-events-auto re-enables hits inside this
                pointer-events-none wrapper. */}
            <div
                className="pointer-events-auto absolute inset-0 z-40"
                onClick={onClose}
                onContextMenu={(e) => {
                    e.preventDefault();
                    onClose();
                }}
                aria-hidden="true"
            />
            {/* The menu itself — positioned just under the bulb chip. */}
            <div
                ref={menuRef}
                tabIndex={-1}
                onKeyDown={onMenuKeyDown}
                aria-activedescendant={flatRuns.length > 0 ? `lb-item-${activeIndex}` : undefined}
                className="pointer-events-auto absolute z-50 w-72 rounded-md border bg-popover/95 text-popover-foreground shadow-lg backdrop-blur focus:outline-none"
                style={{top: `${top}px`, left: `${Math.max(4, left)}px`}}
                role="menu"
                aria-label={`Quick fixes for line ${line}`}
                onClick={(e) => e.stopPropagation()}
            >
                <div className="flex items-center gap-1.5 border-b px-2 py-1.5">
                    <Lightbulb className="size-3.5 shrink-0 text-amber-500"/>
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                        Line {line} — {diagnostics.length} diagnostic{diagnostics.length === 1 ? "" : "s"}
                    </span>
                    {applying && <Loader2 className="size-3 animate-spin text-amber-500"/>}
                    {actions === null && <Loader2 className="size-3 animate-spin text-muted-foreground"/>}
                </div>
                {/* The quick-fix rows (LSP + mypy). */}
                {rows.length > 0 ? (
                    <div className="max-h-56 overflow-y-auto py-1">
                        {rows.map((row, i) => (
                            <button
                                key={row.key}
                                type="button"
                                role="menuitem"
                                id={`lb-item-${i}`}
                                ref={activeIndex === i ? activeItemRef : undefined}
                                disabled={applying}
                                onClick={row.apply}
                                onMouseEnter={() => setActiveIndex(i)}
                                className={cn(
                                    "flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs hover:bg-accent/60 disabled:opacity-50",
                                    activeIndex === i && "bg-accent/60 ring-1 ring-ring/40"
                                )}
                                title={row.hint ? `${row.title} (${row.hint}) — applied to the live buffer` : `${row.title} — applied to the live buffer`}
                            >
                                <RowIcon kind={row.icon}/>
                                <span className="min-w-0 flex-1 truncate">{row.title}</span>
                                {row.hint && <span className="shrink-0 text-[9px] text-muted-foreground">{row.hint}</span>}
                            </button>
                        ))}
                    </div>
                ) : (
                    <p className="px-2 py-2 text-[10px] text-muted-foreground">
                        {actions === null
                            ? "Fetching the language server's quick fixes…"
                            : "No quick fixes found for this line — the AI actions below still apply."}
                    </p>
                )}
                {/* The ruff --fix row (the QuickFixesDialog's own event). */}
                {hasFixableRuff && (
                    <button
                        type="button"
                        role="menuitem"
                        id={`lb-item-${ruffIndex}`}
                        ref={activeIndex === ruffIndex ? activeItemRef : undefined}
                        onClick={ruffRun}
                        onMouseEnter={() => setActiveIndex(ruffIndex)}
                        className={cn(
                            "flex w-full items-center gap-2 border-t px-2 py-1.5 text-left text-xs hover:bg-accent/60",
                            activeIndex === ruffIndex && "bg-accent/60 ring-1 ring-ring/40"
                        )}
                        title="Run ruff --fix through the same praxam:format-current event the Alt+Enter dialog's Format file button dispatches"
                    >
                        <Wand2 className="size-3.5 text-violet-500 shrink-0"/>
                        <span className="flex-1">Fix lint issues with ruff --fix</span>
                        <span className="text-[9px] text-muted-foreground">E/F/W/I</span>
                    </button>
                )}
                {/* The AI rows — the host's onAiPrompt (Explain / Improve channel). */}
                {onAiPrompt && (
                    <div className="border-t py-1">
                        <button
                            type="button"
                            role="menuitem"
                            id={`lb-item-${explainIndex}`}
                            ref={activeIndex === explainIndex ? activeItemRef : undefined}
                            onClick={explainRun}
                            onMouseEnter={() => setActiveIndex(explainIndex)}
                            className={cn(
                                "flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs hover:bg-accent/60",
                                activeIndex === explainIndex && "bg-accent/60 ring-1 ring-ring/40"
                            )}
                            title="Send the diagnostic plus its surrounding code to the integrated AI chat for an explanation"
                        >
                            <Sparkles className="size-3.5 text-purple-500 shrink-0"/>
                            <span className="flex-1">Explain with AI</span>
                        </button>
                        <button
                            type="button"
                            role="menuitem"
                            id={`lb-item-${aiFixIndex}`}
                            ref={activeIndex === aiFixIndex ? activeItemRef : undefined}
                            onClick={aiFixRun}
                            onMouseEnter={() => setActiveIndex(aiFixIndex)}
                            className={cn(
                                "flex w-full items-center gap-2 px-2 py-1.5 text-left text-xs hover:bg-accent/60",
                                activeIndex === aiFixIndex && "bg-accent/60 ring-1 ring-ring/40"
                            )}
                            title="Send the diagnostic plus its surrounding code to the integrated AI chat for a fix"
                        >
                            <Wand2 className="size-3.5 text-amber-500 shrink-0"/>
                            <span className="flex-1">Fix with AI</span>
                        </button>
                    </div>
                )}
                {/* The keyboard path's dialog — same data flow, kept. */}
                <button
                    type="button"
                    role="menuitem"
                    id={`lb-item-${dialogIndex}`}
                    ref={activeIndex === dialogIndex ? activeItemRef : undefined}
                    onClick={dialogRun}
                    onMouseEnter={() => setActiveIndex(dialogIndex)}
                    className={cn(
                        "flex w-full items-center gap-2 border-t px-2 py-1.5 text-left text-xs hover:bg-accent/60",
                        activeIndex === dialogIndex && "bg-accent/60 ring-1 ring-ring/40"
                    )}
                    title="Open the full quick-fixes dialog (the Alt+Enter keyboard path)"
                >
                    <ArrowRightLeft className="size-3.5 text-muted-foreground shrink-0"/>
                    <span className="flex-1">Open the quick-fixes dialog</span>
                    <kbd className="text-[9px] text-muted-foreground">Alt+Enter</kbd>
                </button>
            </div>
        </>
    );
}

/* ================================================================== */
/* useLightbulbFixes — the host-side machinery the viewer wires.      */

/* ================================================================== */

/** The host wiring the hook needs (everything the viewer already owns). */
export interface UseLightbulbFixesArgs {
    /** The merged diagnostics the viewer shows (LSP + live lint + disk). */
    diagnostics?: Diagnostic[];
    /** True while the editor surface (the textarea) is active. */
    editMode: boolean;
    /** The edit-mode buffer (only fresh while editMode). */
    editContent: string;
    /** The on-disk source (the view-mode buffer). */
    code: string;
    /** The file's name (gates the mypy fix families to Python files). */
    fileName: string;
    /** The viewer's handleEditChange ref (the whole-buffer apply entry). */
    handleEditChangeRef: React.RefObject<(content: string) => void>;
    /** The viewer's live edit-mode mirror. */
    editModeRef: React.RefObject<boolean>;
    /** The edit-mode textarea (caret parking after an apply). */
    textareaRef: React.RefObject<HTMLTextAreaElement | null>;
    /** Enters edit mode (the apply flow's mode switch from view mode). */
    setEditMode: (on: boolean) => void;
}

/** What the chip layers receive as their `fixes` prop (the hook's return). */
export interface LightbulbFixesApi {
    /** The 1-based lines carrying at least one fixable diagnostic. */
    fixableLines: ReadonlySet<number>;
    /** The LIVE buffer the fixes splice into. */
    buffer: string;
    /** Whole-buffer apply — the viewer's replaceBuffer flow (mode switch + undo + caret at the top). */
    applyContent: (next: string) => void;
    /** The line whose menu is open (null = closed). */
    openLine: number | null;
    /** Opens the menu on a line (any previously open one closes). */
    openMenu: (line: number) => void;
    /** Closes the menu (Escape / backdrop click / after an apply). */
    closeMenu: () => void;
}

/** The fix-availability memo + the whole-buffer apply path + the
 * open-menu state — the ONLY host-side machinery the feature needs,
 * so the viewer keeps a single wiring call. */
export function useLightbulbFixes(args: UseLightbulbFixesArgs): LightbulbFixesApi {
    const {diagnostics, editMode, editContent, code, fileName, handleEditChangeRef, editModeRef, textareaRef, setEditMode} = args;
    // The Python gate for the type-flavored families (the mypy computers
    // only ever produce Python splices).
    const isPython = /\.pyw?$/i.test(fileName);
    // The fix-availability memo — a line earns a bulb when the ruff
    // family (E/F/W/I, the live lint's "F401 · message" prefix) or the
    // mypy-flavored family (annotation / cast / ignore targets) has a
    // fix for it.
    const fixableLines = React.useMemo(() => {
        const lines = new Set<number>();
        for (const d of diagnostics ?? []) {
            if (isFixableRuffDiagnostic(d.message)) {
                lines.add(d.line);
                continue;
            }
            if (isPython && isTypeFlavoredDiagnostic(d.message)) lines.add(d.line);
        }
        return lines;
    }, [diagnostics, isPython]);
    // The LIVE buffer — the textarea's content while editing, the disk source otherwise.
    const buffer = editMode ? editContent : code;
    // The whole-buffer apply — the viewer's replaceBuffer flow verbatim:
    // switch to edit mode when needed, then route the new buffer through
    // handleEditChange on the next frame (dirty tracking + autosave + the
    // undo engine all engage) with the caret parked at the top.
    const applyContent = React.useCallback((next: string) => {
        if (!editModeRef.current) setEditMode(true);
        requestAnimationFrame(() => {
            handleEditChangeRef.current(next);
            const ta = textareaRef.current;
            if (ta) {
                ta.focus();
                ta.setSelectionRange(0, 0);
                ta.scrollTop = 0;
            }
        });
    }, [editModeRef, handleEditChangeRef, textareaRef, setEditMode]);
    // The open-menu state (one menu at a time, shared by both chip layers).
    const [openLine, setOpenLine] = React.useState<number | null>(null);
    // A mode flip or a file switch closes the menu — its geometry and its
    // fetch context died with the old surface.
    React.useEffect(() => {
        setOpenLine(null);
    }, [editMode, fileName]);
    const openMenu = React.useCallback((line: number) => setOpenLine(line), []);
    const closeMenu = React.useCallback(() => setOpenLine(null), []);
    return {fixableLines, buffer, applyContent, openLine, openMenu, closeMenu};
}

/* ================================================================== */
/* LightbulbViewLayer — the view-mode chips + menu.                   */

/* ================================================================== */

export interface LightbulbViewLayerProps {
    /** The hook's API (fixable lines + the live buffer + the apply path + the menu state). */
    fixes: LightbulbFixesApi;
    /** The diagnostics on the file (the squiggle list, already merged). */
    diagnostics: Diagnostic[];
    /** The file identity for the LSP fetch. */
    folderSlug: string;
    fileSlug: string;
    fileName: string;
    /** The host's AI prompt route (the editor's Explain/Improve channel). */
    onAiPrompt?: (text: string) => void;
    /** View-mode row geometry: 1-based line → absolute top px (null = hidden). */
    viewRowTopOf: (line: number) => number | null;
    /** The overlay window (only rows in [first, last] render). */
    overlayFirst: number;
    overlayLast: number;
    /** The code column's left offset px. */
    codeLeftOffsetPx: number;
    /** The rendered row height px. */
    lineHeightPx: number;
    /** The editor font size px. */
    fontSize: number;
}

/** The view-mode chip layer — one floating bulb just left of the code
 * column on every fixable line (the classic gutter affordance),
 * opening THIS file's menu on click. */
export function LightbulbViewLayer(props: LightbulbViewLayerProps) {
    const {fixes, diagnostics, folderSlug, fileSlug, fileName, onAiPrompt, viewRowTopOf, overlayFirst, overlayLast, codeLeftOffsetPx, lineHeightPx, fontSize} = props;
    // The windowed fixable lines (the same window every gutter layer uses).
    const bulbLines = Array.from(fixes.fixableLines).filter((ln) => ln >= overlayFirst && ln <= overlayLast).sort((a, b) => a - b);
    // The open line's row top (null when its row is not rendered).
    const openTop = fixes.openLine !== null ? viewRowTopOf(fixes.openLine) : null;
    if (bulbLines.length === 0 && fixes.openLine === null) return null;
    return (
        <>
            {/* The gutter bulbs — one per fixable line, floating just
                left of the code column, vertically centered in the row. */}
            {bulbLines.map((ln) => {
                // The row's top (a folded / clipped row renders nothing).
                const top = viewRowTopOf(ln);
                if (top === null) return null;
                return (
                    <button
                        key={`lbv-${ln}`}
                        type="button"
                        aria-label={`Quick fixes for line ${ln}`}
                        title={`Line ${ln} has a fixable diagnostic — click for the quick-fix menu`}
                        onClick={(e) => {
                            e.stopPropagation();
                            fixes.openMenu(ln);
                        }}
                        className="pointer-events-auto absolute z-10 flex size-4 items-center justify-center rounded-full text-amber-500 opacity-70 transition-opacity hover:opacity-100 hover:bg-foreground/10"
                        style={{
                            top: `${top + Math.max(0, (lineHeightPx - 16) / 2)}px`,
                            left: `${Math.max(2, codeLeftOffsetPx - 18)}px`,
                            fontSize: `${Math.min(12, fontSize)}px`,
                            lineHeight: 1,
                        }}
                    >
                        <Lightbulb className="size-3"/>
                    </button>
                );
            })}
            {/* The menu for the open line — positioned just under its row. */}
            {fixes.openLine !== null && openTop !== null && (
                <LightbulbFixMenu
                    line={fixes.openLine}
                    top={openTop + lineHeightPx}
                    left={Math.max(4, codeLeftOffsetPx)}
                    diagnostics={diagnostics.filter((d) => d.line === fixes.openLine)}
                    buffer={fixes.buffer}
                    folderSlug={folderSlug}
                    fileSlug={fileSlug}
                    fileName={fileName}
                    onClose={fixes.closeMenu}
                    applyContent={fixes.applyContent}
                    onAiPrompt={onAiPrompt}
                />
            )}
        </>
    );
}

/* ================================================================== */
/* LightbulbEditLayer — the edit-mode chips + menu.                   */

/* ================================================================== */

export interface LightbulbEditLayerProps {
    /** The hook's API (fixable lines + the live buffer + the apply path + the menu state). */
    fixes: LightbulbFixesApi;
    /** The diagnostics on the file (the squiggle list, already merged). */
    diagnostics: Diagnostic[];
    /** The file identity for the LSP fetch. */
    folderSlug: string;
    fileSlug: string;
    fileName: string;
    /** The host's AI prompt route (the editor's Explain/Improve channel). */
    onAiPrompt?: (text: string) => void;
    /** The overlay window (only rows in [first, last] render). */
    overlayFirst: number;
    overlayLast: number;
    /** The edit buffer's line count (chips past it render nothing). */
    editLineCount: number;
    /** The editor font size px. */
    fontSize: number;
}

/** The edit-mode chip layer — one floating bulb at the right edge of
 * every fixable row (edit mode has no left gutter: the textarea's
 * text column starts at x=0, so the code's right margin is the only
 * dead strip), opening THIS file's menu on click. Same metrics as
 * the edit-mode squiggles (16px top padding, 1.6×fontSize rows). */
export function LightbulbEditLayer(props: LightbulbEditLayerProps) {
    const {fixes, diagnostics, folderSlug, fileSlug, fileName, onAiPrompt, overlayFirst, overlayLast, editLineCount, fontSize} = props;
    // The edit-surface metrics (the same constants the squiggle overlay uses).
    const EDIT_PADDING_TOP = 16;
    const EDIT_LINE_HEIGHT = fontSize * 1.6;
    // The windowed fixable lines (clipped to the live buffer's length).
    const bulbLines = Array.from(fixes.fixableLines).filter((ln) => ln >= overlayFirst && ln <= overlayLast && ln >= 1 && ln <= editLineCount).sort((a, b) => a - b);
    // The open line's row top (null when it fell outside the buffer).
    const openTop = fixes.openLine !== null && fixes.openLine >= 1 && fixes.openLine <= editLineCount ? EDIT_PADDING_TOP + (fixes.openLine - 1) * EDIT_LINE_HEIGHT : null;
    if (bulbLines.length === 0 && fixes.openLine === null) return null;
    return (
        <>
            {/* The row bulbs — one per fixable line at the code's right
                margin, vertically centered in the row (pointer-events-auto:
                the squiggle wrapper this renders in is pointer-events-none). */}
            {bulbLines.map((ln) => {
                // The row's top in the wrapper's coordinates.
                const top = EDIT_PADDING_TOP + (ln - 1) * EDIT_LINE_HEIGHT;
                return (
                    <button
                        key={`lbe-${ln}`}
                        type="button"
                        aria-label={`Quick fixes for line ${ln}`}
                        title={`Line ${ln} has a fixable diagnostic — click for the quick-fix menu`}
                        onClick={(e) => {
                            e.stopPropagation();
                            fixes.openMenu(ln);
                        }}
                        className="pointer-events-auto absolute z-10 flex size-4 items-center justify-center rounded-full text-amber-500 opacity-70 transition-opacity hover:opacity-100 hover:bg-foreground/10"
                        style={{
                            top: `${top + Math.max(0, (EDIT_LINE_HEIGHT - 16) / 2)}px`,
                            right: "6px",
                            fontSize: `${Math.min(12, fontSize)}px`,
                            lineHeight: 1,
                        }}
                    >
                        <Lightbulb className="size-3"/>
                    </button>
                );
            })}
            {/* The menu for the open line — positioned just under its row. */}
            {fixes.openLine !== null && openTop !== null && (
                <LightbulbFixMenu
                    line={fixes.openLine}
                    top={openTop + EDIT_LINE_HEIGHT}
                    left={8}
                    diagnostics={diagnostics.filter((d) => d.line === fixes.openLine)}
                    buffer={fixes.buffer}
                    folderSlug={folderSlug}
                    fileSlug={fileSlug}
                    fileName={fileName}
                    onClose={fixes.closeMenu}
                    applyContent={fixes.applyContent}
                    onAiPrompt={onAiPrompt}
                />
            )}
        </>
    );
}
