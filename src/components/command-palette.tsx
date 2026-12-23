"use client";

import * as React from "react";
import {
    CommandDialog,
    CommandEmpty,
    CommandGroup,
    CommandInput,
    CommandItem,
    CommandList,
    CommandSeparator,
} from "@/components/ui/command";
import {Clock, FileText, Pin, Search, X, Zap} from "lucide-react";
import {STORAGE_PREFIX} from "@/lib/config";
import {cn} from "@/lib/utils";
import {fzyScore, fzyScoreAny} from "@/lib/fzy-score";

export interface CommandAction {
    id: string;
    label: string;
    hint?: string;
    icon: React.ReactNode;
    action: () => void;
    /** Section grouping. */
    group: "Run" | "File" | "View" | "Tools" | "Git" | "AI" | "Extensions";
    /** Optional keyboard shortcut shown on the right. */
    shortcut?: string;
}

/** One @-mode symbol entry — the active file's parsed code symbols. */
export interface PaletteSymbolEntry {
    name: string;
    kind: string;
    line: number;
    action: () => void;
}

/** One #-mode file entry — a project file, type-as-you-search. */
export interface PaletteFileEntry {
    name: string;
    folderName: string;
    action: () => void;
}

/** The palette's MODE, derived from the first character typed. */
export type PaletteMode = "commands" | "symbols" | "files";

/** Map a raw query to its mode — ">" (or empty) is commands, "@"
 *  narrows to the active file's symbols, "#" to the project's files.
 *  Pure. */
export function PaletteModeOf(query: string): PaletteMode {
    if (query.startsWith("@")) return "symbols";
    if (query.startsWith("#")) return "files";
    return "commands";
}

/** Case-insensitive, prefix-aware scoring for the custom modes: an
 *  exact start scores best, a word-boundary hit next, a substring last;
 *  non-matches score -1. Pure — mirrors the quick-open feel without
 *  pulling cmdk's scorer into uncontrolled input. */
export function ScoreEntryMatch(query: string, text: string): number {
    if (!query) return 0;
    const q = query.toLowerCase();
    const t = text.toLowerCase();
    if (t.startsWith(q)) return 3;
    if (new RegExp(`\\b${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`).test(t)) return 2;
    if (t.includes(q)) return 1;
    return -1;
}

interface CommandPaletteProps {
    open: boolean;
    onOpenChange: (v: boolean) => void;
    actions: CommandAction[];
    /** @-mode — the ACTIVE FILE's parsed symbols (type "@" in the
     *  palette to jump to one). Omitted = the mode is hidden. */
    symbols?: readonly PaletteSymbolEntry[];
    /** #-mode — the project's files (type "#" to quick-open one).
     *  Omitted = the mode is hidden. */
    files?: readonly PaletteFileEntry[];
}

const RECENT_COMMANDS_KEY = `${STORAGE_PREFIX}.recent-commands`;
const MAX_RECENT = 5;
/* MANUAL PINS — pinned commands ride ABOVE "Recently used"
 * (their own group, always present while pinned); the pin state is
 * per-browser like the recents. */
const PINNED_COMMANDS_KEY = `${STORAGE_PREFIX}.pinned-commands`;
const MAX_PINNED = 6;

/* The BUILT-IN Emmet action — the palette's "Emmet: Expand Abbreviation"
 * entry. The page-supplied action list stays untouched; this one rides
 * along in every palette so the expansion is reachable from the palette
 * (and not only via Tab). It dispatches the window event BOTH editors
 * listen for, so the command reaches whichever editor holds the caret:
 * the Python editor and the FileViewer's html/css buffers. */
const EMMET_EXPAND_ACTION: CommandAction = {
    id: "emmet-expand",
    label: "Emmet: Expand Abbreviation",
    hint: "expand the abbreviation at the caret (html/css buffers)",
    icon: <Zap className="size-3.5"/>,
    action: () => {
        if (typeof window !== "undefined") {
            window.dispatchEvent(new Event("praxam:emmet-expand"));
        }
    },
    group: "Tools",
    shortcut: "Tab",
};

/** Load the pinned command IDs (in pin order). */
function loadPinnedCommands(): string[] {
    if (typeof window === "undefined") return [];
    try {
        const raw = window.localStorage.getItem(PINNED_COMMANDS_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.every((x) => typeof x === "string")) {
            return parsed.slice(0, MAX_PINNED);
        }
    } catch {
        /* ignore */
    }
    return [];
}

/** Toggle one command's pin (persisted, deduped, bounded). */
function togglePinnedCommand(id: string): string[] {
    const prev = loadPinnedCommands();
    const next = prev.includes(id) ? prev.filter((x) => x !== id) : [id, ...prev].slice(0, MAX_PINNED);
    try {
        window.localStorage.setItem(PINNED_COMMANDS_KEY, JSON.stringify(next));
    } catch {
        /* ignore */
    }
    return next;
}

/** Load the list of recently-invoked command IDs (newest first). */
function loadRecentCommands(): string[] {
    if (typeof window === "undefined") return [];
    try {
        const raw = window.localStorage.getItem(RECENT_COMMANDS_KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.every((x) => typeof x === "string")) {
            return parsed.slice(0, MAX_RECENT);
        }
    } catch {
        /* ignore */
    }
    return [];
}

/** Persist a command ID at the top of the recent list (deduped). */
function pushRecentCommand(id: string): void {
    if (typeof window === "undefined") return;
    try {
        const prev = loadRecentCommands().filter((x) => x !== id);
        const next = [id, ...prev].slice(0, MAX_RECENT);
        window.localStorage.setItem(RECENT_COMMANDS_KEY, JSON.stringify(next));
    } catch {
        /* ignore */
    }
}

/**
 * editor-conventional command palette (Ctrl+Shift+P). Lists ALL actions
 * available in the IDE, filterable by name. Reuses the cmdk-based
 * CommandDialog primitive.
 *
 * Includes a "Recently used" section at the top that tracks the last
 * 5 invoked commands (persisted to localStorage).
 *
 * MODE PREFIXES (top-tier quick-open parity): the first character
 * typed picks the surface — "@" narrows to the ACTIVE FILE's symbols
 * (jump to line), "#" to the PROJECT's files (quick open). Both modes
 * keep the same MRU-free, prefix-aware scoring (ScoreEntryMatch) and
 * the same keyboard navigation (cmdk owns the arrows/Enter), with
 * cmdk's own filtering disabled for the custom modes so the entries
 * are scored against the STRIPPED query (after the prefix), not the
 * raw text with the "@"/"#" glued on.
 */
export function CommandPalette({open, onOpenChange, actions, symbols, files}: CommandPaletteProps) {
    const [recentIds, setRecentIds] = React.useState<string[]>([]);
    const [pinnedIds, setPinnedIds] = React.useState<string[]>([]);
    const [query, setQuery] = React.useState("");
    const mode = PaletteModeOf(query);

    // Reset the query between opens so a palette that closed in "@"
    // mode reopens fresh on commands (cmdk clears its own search when
    // the dialog unmounts; this mirror keeps the mode in step).
    React.useEffect(() => {
        if (!open) setQuery("");
    }, [open]);

    // Load recent commands when the palette opens. Deferred via a
    // microtask so the setState doesn't fire synchronously in the effect
    // body (which trips the react-hooks/set-state-in-effect rule).
    React.useEffect(() => {
        if (!open) return;
        void Promise.resolve().then(() => setRecentIds(loadRecentCommands()));
    }, [open]);
    // Load the pinned commands alongside the recents.
    React.useEffect(() => {
        if (!open) return;
        const t = window.setTimeout(() => setPinnedIds(loadPinnedCommands()), 0);
        return () => window.clearTimeout(t);
    }, [open]);

    // Group actions by their `group` field. The built-in Emmet action
    // joins the page-supplied list unless the caller already
    // shipped one with the same id.
    const allActions = React.useMemo(
        () => (actions.some((a) => a.id === EMMET_EXPAND_ACTION.id) ? actions : [...actions, EMMET_EXPAND_ACTION]),
        [actions]
    );
    const grouped = React.useMemo(() => {
        const groups: Record<string, CommandAction[]> = {};
        for (const a of allActions) {
            if (!groups[a.group]) groups[a.group] = [];
            groups[a.group].push(a);
        }
        return groups;
    }, [allActions]);

    // Build the "Recently used" list by filtering actions by the stored
    // recent IDs (in order). Actions that no longer exist (e.g. were
    // conditional and the condition changed) are skipped.
    const recentActions = React.useMemo(() => {
        if (recentIds.length === 0) return [];
        const byId = new Map(allActions.map((a) => [a.id, a]));
        return recentIds
            .map((id) => byId.get(id))
            .filter((a): a is CommandAction => Boolean(a));
    }, [recentIds, allActions]);

    /* The pinned actions — resolved against the live action list
     * exactly like the recents (vanished actions simply skip). */
    const pinnedActions = React.useMemo(() => {
        if (pinnedIds.length === 0) return [];
        const byId = new Map(allActions.map((a) => [a.id, a]));
        return pinnedIds
            .map((id) => byId.get(id))
            .filter((a): a is CommandAction => Boolean(a));
    }, [pinnedIds, allActions]);
    /* The fzy + MRU weighting for the command list: pinned and recent
     * entries earn a rank bonus inside cmdk's filter so they surface
     * above equal-text matches (parity with the desktop editor's MRU weighting). */
    const rankBonus = React.useCallback((id: string) => {
        if (pinnedIds.includes(id)) return 24;
        const recentIdx = recentIds.indexOf(id);
        if (recentIdx >= 0) return 12 - recentIdx;
        return 0;
    }, [pinnedIds, recentIds]);
    // The EXTENSIONS group rides LAST — the extension-registered
    // commands (the fuzzy action API: a plugin's manifest-declared
    // commands surface here, matched with the same fzy scoring every
    // built-in action uses, so "word count" finds the Word Count
    // plugin's refresh without any extra wiring on the plugin side).
    // The GIT group sits before AI — the two-refs compare, the patch
    // apply and the merged-branch cleanup entries live there.
    const groupOrder: CommandAction["group"][] = ["Run", "File", "View", "Tools", "Git", "AI", "Extensions"];
    /** Track an invocation + close the palette. */
    const handleSelect = (a: CommandAction) => {
        pushRecentCommand(a.id);
        a.action();
        onOpenChange(false);
    };

    // The custom modes' stripped query — everything after the prefix.
    const strippedQuery = mode === "commands" ? query.replace(/^>\s*/, "") : query.slice(1).trimStart();

    // The @-mode symbol entries — scored against name + kind, prefix
    // hits first, capped to keep the list scannable.
    const symbolEntries = React.useMemo(() => {
        if (mode !== "symbols" || !symbols) return [];
        const scored = symbols
            .map((s) => ({entry: s, score: fzyScoreAny(strippedQuery, [s.name, s.kind])}))
            .filter((x) => x.score >= 0)
            .sort((a, b) => b.score - a.score || a.entry.name.localeCompare(b.entry.name));
        return scored.slice(0, 60).map((x) => x.entry);
    }, [mode, symbols, strippedQuery]);

    // The #-mode file entries — scored against name + folder.
    const fileEntries = React.useMemo(() => {
        if (mode !== "files" || !files) return [];
        const scored = files
            .map((f) => ({entry: f, score: fzyScoreAny(strippedQuery, [f.name, f.folderName])}))
            .filter((x) => x.score >= 0)
            .sort((a, b) => b.score - a.score || a.entry.name.localeCompare(b.entry.name));
        return scored.slice(0, 60).map((x) => x.entry);
    }, [mode, files, strippedQuery]);

    return (
        <CommandDialog
            open={open}
            onOpenChange={onOpenChange}
            title="Command Palette"
            description="Type to search for commands. Run any action by selecting it."
            className="sm:max-w-xl"
            shouldFilter={mode === "commands" ? undefined : false}
            filter={mode === "commands" ? (value: string, search: string) => {
                // FZY + MRU WEIGHTING (palette parity) — the command list
                // scores with the same fzy algorithm the @/# modes use,
                // plus the pinned/recent rank bonus baked into the value
                // string ("[+bonus]" suffix, parsed off before scoring).
                const m = /^\[(\d+)\]\s*(.*)$/.exec(value);
                const bonus = m ? Number(m[1]) : 0;
                const text = m ? m[2] : value;
                const score = fzyScore(search.replace(/^>\s*/, ""), text);
                return score < 0 ? 0 : score + bonus + 1;
            } : undefined}
        >
            <CommandInput
                placeholder={
                    mode === "symbols"
                        ? "Search symbols in the active file (@) — Esc clears the prefix…"
                        : mode === "files"
                            ? "Search project files (#) — Esc clears the prefix…"
                            : "Type a command name — @ symbols, # files…"
                }
                onValueChange={setQuery}
            />
            {mode === "symbols" ? (
                <CommandList className="max-h-[60vh]">
                    {symbolEntries.length === 0 && (
                        <CommandEmpty>No matching symbols{symbols ? "" : " — the active file has none"}.</CommandEmpty>
                    )}
                    <CommandGroup heading={symbols ? "Symbols — the active file" : "Symbols"}>
                        {symbolEntries.map((s, i) => (
                            <CommandItem
                                key={`${s.name}-${s.line}-${i}`}
                                value={`${s.name} ${s.kind} line ${s.line}`}
                                onSelect={() => {
                                    s.action();
                                    onOpenChange(false);
                                }}
                            >
                                <span className="shrink-0"><Search className="size-3.5"/></span>
                                <span className="flex-1 truncate font-mono text-xs">{s.name}</span>
                                <span className="shrink-0 text-[10px] text-muted-foreground">{s.kind}</span>
                                <kbd className="shrink-0 text-[10px] text-muted-foreground font-mono">:{s.line}</kbd>
                            </CommandItem>
                        ))}
                    </CommandGroup>
                </CommandList>
            ) : mode === "files" ? (
                <CommandList className="max-h-[60vh]">
                    {fileEntries.length === 0 && (
                        <CommandEmpty>No matching files.</CommandEmpty>
                    )}
                    <CommandGroup heading="Files — the project">
                        {fileEntries.map((f, i) => (
                            <CommandItem
                                key={`${f.folderName}/${f.name}-${i}`}
                                value={`${f.name} ${f.folderName}`}
                                onSelect={() => {
                                    f.action();
                                    onOpenChange(false);
                                }}
                            >
                                <span className="shrink-0"><FileText className="size-3.5"/></span>
                                <span className="flex-1 truncate">{f.name}</span>
                                <span className="shrink-0 text-[10px] text-muted-foreground">{f.folderName}</span>
                            </CommandItem>
                        ))}
                    </CommandGroup>
                </CommandList>
            ) : (
                <CommandList className="max-h-[60vh]">
                    <CommandEmpty>No matching commands.</CommandEmpty>
                    {/* Pinned — manual pins sit above everything. */}
                    {pinnedActions.length > 0 && (
                    <>
                        <CommandGroup heading="Pinned">
                            {pinnedActions.map((a) => (
                                <CommandItem
                                    key={`pinned-${a.id}`}
                                    value={`[24] ${a.label} ${a.hint ?? ""} pinned`}
                                    onSelect={() => handleSelect(a)}
                                >
                                    <span className="shrink-0"><Pin className="size-3.5 text-amber-500"/></span>
                                    <span className="flex-1 truncate">{a.label}</span>
                                    {a.shortcut && (
                                        <kbd className="text-[10px] text-muted-foreground font-mono">
                                            {a.shortcut}
                                        </kbd>
                                    )}
                                    <button
                                        type="button"
                                        aria-label={`Unpin ${a.label}`}
                                        title="Unpin — remove from the Pinned group"
                                        className="shrink-0 rounded p-0.5 text-muted-foreground/70 transition-colors hover:bg-foreground/10 hover:text-foreground"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            setPinnedIds(togglePinnedCommand(a.id));
                                        }}
                                    >
                                        <X className="size-3"/>
                                    </button>
                                </CommandItem>
                            ))}
                        </CommandGroup>
                        <CommandSeparator/>
                    </>
                )}
                    {/* Recently used — top of the list for quick re-invocation. */}
                    {recentActions.length > 0 && (
                    <>
                        <CommandGroup heading="Recently used">
                            {recentActions.map((a) => (
                                <CommandItem
                                    key={`recent-${a.id}`}
                                    value={`${a.label} ${a.hint ?? ""} recently used`}
                                    onSelect={() => handleSelect(a)}
                                >
                                    <span className="shrink-0"><Clock className="size-3.5"/></span>
                                    <span className="flex-1 truncate">{a.label}</span>
                                    {a.shortcut && (
                                        <kbd className="text-[10px] text-muted-foreground font-mono">
                                            {a.shortcut}
                                        </kbd>
                                    )}
                                </CommandItem>
                            ))}
                        </CommandGroup>
                        <CommandSeparator/>
                    </>
                )}
                {groupOrder.map((groupName) => {
                    const items = grouped[groupName];
                    if (!items || items.length === 0) return null;
                    return (
                        <React.Fragment key={groupName}>
                            <CommandGroup heading={groupName}>
    {items.map((a) => (
                                    <CommandItem
                                        key={a.id}
                                        value={`[${rankBonus(a.id)}] ${a.label} ${a.hint ?? ""} ${groupName}`}
                                        onSelect={() => handleSelect(a)}
                                    >
                                        <span className="shrink-0">{a.icon}</span>
                                        <span className="flex-1 truncate">{a.label}</span>
                                        {a.shortcut && (
                                            <kbd className="text-[10px] text-muted-foreground font-mono">
                                                {a.shortcut}
                                            </kbd>
                                        )}
                                        <button
                                            type="button"
                                            aria-label={pinnedIds.includes(a.id) ? `Unpin ${a.label}` : `Pin ${a.label}`}
                                            title={pinnedIds.includes(a.id) ? "Unpin — remove from the Pinned group" : "Pin — keep this command at the top of the palette"}
                                            className={cn(
                                                "shrink-0 rounded p-0.5 text-muted-foreground/70 transition-colors hover:bg-foreground/10 hover:text-foreground",
                                                pinnedIds.includes(a.id) && "text-amber-500"
                                            )}
                                            onClick={(e) => {
                                                e.stopPropagation();
                                                setPinnedIds(togglePinnedCommand(a.id));
                                            }}
                                        >
                                            <Pin className={cn("size-3", !pinnedIds.includes(a.id) && "opacity-60")}/>
                                        </button>
                                    </CommandItem>
                                ))}
                            </CommandGroup>
                            <CommandSeparator/>
                        </React.Fragment>
                    );
                })}
                </CommandList>
            )}
        </CommandDialog>
    );
}
