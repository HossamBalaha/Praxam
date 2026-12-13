"use client";

/**
 * ClipboardHistoryDialog — the Win+V-style clipboard history, rebuilt as
 * a DRAGGABLE FLOATING PANEL ("use the editor and the history
 * together" feature).
 *
 * The panel follows the Ambient mixer's window model exactly:
 *   ▸ a plain fixed-position <div role="dialog"> — NOT a modal Radix
 *     Dialog — so the editor underneath stays FULLY usable while the
 *     history is open: click into the code, keep typing, Ctrl+V from
 *     the panel at the caret, copy more text (it appears in the list
 *     live), all without closing anything;
 *   ▸ drag by the header grip (pointer events, viewport-clamped, the
 *     position persists at praxam.clipboardHistoryPos);
 *   ▸ Escape or the ✕ button closes; Ctrl+Shift+V re-opens (toggles);
 *   ▸ auto-repositions into the viewport when the window shrinks.
 *
 * Row actions:
 *   ▸ click / Enter — PASTE the entry into the ACTIVE editor at the
 *     caret (the praxam:clipboard-insert event both editors listen
 *     for; the entry also re-copies to the system clipboard so a paste
 *     works anywhere outside the editor too);
 *   ▸ Copy — put the entry back on the system clipboard;
 *   ▸ ✕ — remove the single entry.
 * The header carries the Clear-all action and the count; the capture
 * settings (enable / max items / min size / duplicates / preview /
 * app copies / clear) live in Settings → History → Clipboard (plus the
 * quick "Settings…" link in this panel's footer).
 */
import * as React from "react";
import {Button} from "@/components/ui/button";
import {Badge} from "@/components/ui/badge";
import {Input} from "@/components/ui/input";
import {
    ClipboardList,
    ClipboardPaste,
    Copy,
    GripHorizontal,
    Search,
    Settings2,
    ShieldAlert,
    Trash2,
    X,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {loadSettings} from "@/lib/settings";
import {
    ClearClipboardHistory,
    ClipboardRingSlots,
    GetClipboardHistory,
    RemoveClipboardHistoryItem,
    SubscribeClipboardHistory,
    type ClipboardHistoryItem,
} from "@/lib/ClipboardHistory";

/** The localStorage key the panel's dragged position persists under. */
const PANEL_POS_KEY = "praxam.clipboardHistoryPos";

/** The event Settings → History (and the panel's own footer link) uses
 *  to open the settings dialog on the History tab. */
export const OPEN_SETTINGS_HISTORY_EVENT = "praxam:open-settings-history";

/** Clamp helper (the ambient mixer's own clampNum). */
function ClampNum(value: number, min: number, max: number): number {
    return Math.min(Math.max(value, min), max);
}

/** Format a wall-clock stamp for the rows. */
function formatStamp(at: number): string {
    const date = new Date(at);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

/** The one-line preview of an entry (newlines become ⏎), trimmed to the
 *  configurable clipboardHistoryPreview length (Settings → History). */
function previewOf(text: string, previewChars: number): string {
    const flat = text.replace(/\s+/g, " ").trim();
    return flat.length > previewChars ? flat.slice(0, previewChars) + "…" : flat || "(whitespace only)";
}

export function ClipboardHistoryDialog({
                                           open,
                                           onOpenChange,
                                       }: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    // The live history rows (newest first).
    const [items, setItems] = React.useState<ClipboardHistoryItem[]>([]);
    // The search filter box value.
    const [query, setQuery] = React.useState("");
    // The row preview length (Settings → History → Clipboard).
    const [previewChars, setPreviewChars] = React.useState(160);

    // Re-read the store on open + on every store change; while open the
    // panel also tracks the settings-saved event so a preview-length
    // change applies live.
    React.useEffect(() => {
        setItems(GetClipboardHistory());
        setPreviewChars(ClampNum(loadSettings().clipboardHistoryPreview || 160, 40, 400));
        if (!open) return;
        const refresh = () => setItems(GetClipboardHistory());
        const unsubscribe = SubscribeClipboardHistory(refresh);
        const onWindowChanged = () => refresh();
        const onSettingsSaved = () =>
            setPreviewChars(ClampNum(loadSettings().clipboardHistoryPreview || 160, 40, 400));
        window.addEventListener("praxam:clipboard-changed", onWindowChanged);
        window.addEventListener("praxam:settings-saved", onSettingsSaved);
        return () => {
            unsubscribe();
            window.removeEventListener("praxam:clipboard-changed", onWindowChanged);
            window.removeEventListener("praxam:settings-saved", onSettingsSaved);
        };
    }, [open]);

    // ── Escape closes (no focus trap — the editor keeps the caret) ──
    // KEY ORDER NOTE: a Radix modal (the settings dialog, the
    // workbenches…) consumes its own Escape on the DOCUMENT CAPTURE
    // phase — before this window-level listener ever fires — and marks
    // the event defaultPrevented. When that happened the panel must NOT
    // also dismiss itself: the first Escape closes only the modal and
    // the panel survives as the non-modal window underneath (the
    // ambient-mixer model). The DOM query is the belt-and-braces
    // fallback for consumers that close without preventDefault.
    React.useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key !== "Escape") return;
            // A modal open ABOVE the panel already took this Escape.
            if (e.defaultPrevented) return;
            if (document.querySelector('[role="dialog"][data-state="open"]')) return;
            e.stopPropagation();
            onOpenChange(false);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [open, onOpenChange]);

    /* ── Dragging (pointer events — mouse + touch + pen) ───────────
     * The exact ambient-mixer pattern: the state drives rendering, the
     * ref drives the move handler, capture lives on the header. */
    const panelRef = React.useRef<HTMLDivElement | null>(null);
    const listRef = React.useRef<HTMLDivElement | null>(null);
    const dragStateRef = React.useRef<{
        pointerId: number;
        offsetX: number;
        offsetY: number;
    } | null>(null);
    const [pos, setPos] = React.useState<{ x: number; y: number } | null>(null);

    // Restore the last position on mount, clamped to today's viewport.
    React.useEffect(() => {
        try {
            const raw = window.localStorage.getItem(PANEL_POS_KEY);
            if (raw) {
                const p = JSON.parse(raw) as { x?: number; y?: number };
                if (typeof p.x === "number" && typeof p.y === "number") {
                    setPos({
                        x: ClampNum(p.x, 8, Math.max(8, window.innerWidth - 120)),
                        y: ClampNum(p.y, 8, Math.max(8, window.innerHeight - 80)),
                    });
                }
            }
        } catch { /* corrupted — default position */
        }
    }, []);

    const persistPos = React.useCallback((x: number, y: number) => {
        try {
            window.localStorage.setItem(PANEL_POS_KEY, JSON.stringify({x, y}));
        } catch { /* storage */
        }
    }, []);

    // Keep the panel inside the viewport when the window shrinks.
    React.useEffect(() => {
        if (!open) return;
        const onResize = () => {
            setPos((prev) => {
                if (!prev) return prev;
                const el = panelRef.current;
                const width = el?.offsetWidth ?? 520;
                const height = el?.offsetHeight ?? 400;
                const next = {
                    x: ClampNum(prev.x, 8, Math.max(8, window.innerWidth - width - 8)),
                    y: ClampNum(prev.y, 8, Math.max(8, window.innerHeight - height - 8)),
                };
                if (next.x !== prev.x || next.y !== prev.y) persistPos(next.x, next.y);
                return next;
            });
        };
        window.addEventListener("resize", onResize);
        return () => window.removeEventListener("resize", onResize);
    }, [open, persistPos]);

    const onGripPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
        // Only the header bar drags — the search box, buttons and the
        // close button stay clickable.
        if ((e.target as HTMLElement).closest("button, input, a, [role=\"switch\"]")) return;
        const el = panelRef.current;
        if (!el) return;
        const rect = el.getBoundingClientRect();
        const base = pos ?? {x: rect.left, y: rect.top};
        dragStateRef.current = {
            pointerId: e.pointerId,
            offsetX: e.clientX - rect.left,
            offsetY: e.clientY - rect.top,
        };
        setPos(base);
        // Capture on the HEADER so the move/up handlers keep firing.
        try {
            e.currentTarget.setPointerCapture(e.pointerId);
        } catch { /* capture unsupported */
        }
    };

    const onGripPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
        const drag = dragStateRef.current;
        if (!drag || drag.pointerId !== e.pointerId) return;
        const el = panelRef.current;
        if (!el) return;
        const width = el.offsetWidth;
        const height = el.offsetHeight;
        setPos({
            x: ClampNum(e.clientX - drag.offsetX, 8, Math.max(8, window.innerWidth - width - 8)),
            y: ClampNum(e.clientY - drag.offsetY, 8, Math.max(8, window.innerHeight - height - 8)),
        });
    };

    const onGripPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
        const drag = dragStateRef.current;
        if (!drag || drag.pointerId !== e.pointerId) return;
        dragStateRef.current = null;
        try {
            e.currentTarget.releasePointerCapture(e.pointerId);
        } catch { /* already released */
        }
        setPos((prev) => {
            if (prev) persistPos(prev.x, prev.y);
            return prev;
        });
    };

    // The filtered rows for the active query.
    const filtered = React.useMemo(() => {
        const needle = query.trim().toLowerCase();
        if (!needle) return items;
        return items.filter((entry) => entry.text.toLowerCase().includes(needle));
    }, [items, query]);

    // The RING-SLOT lookup for the row badges: ClipboardRingSlots maps
    // the newest-first store order onto slots 9…0 (the newest copy is
    // slot 9, the 10th-newest is slot 0), so a badge shows exactly
    // which Ctrl/Cmd+Shift+V <digit> chord pastes that row. Entries
    // beyond the 10-slot ring carry no badge. Recomputed with the rows
    // so a new copy shifts every slot live.
    const ringSlotById = React.useMemo(() => {
        const slots = ClipboardRingSlots(items);
        const byId = new Map<string, number>();
        slots.forEach((entry, slot) => {
            if (entry) byId.set(entry.id, slot);
        });
        return byId;
    }, [items]);

    // Paste an entry into the active editor at the caret + re-copy it so
    // a paste elsewhere also works.
    const pasteEntry = React.useCallback((entry: ClipboardHistoryItem) => {
        // Re-copy to the system clipboard first (recorded + available
        // outside the editor).
        void navigator.clipboard.writeText(entry.text).catch(() => undefined);
        // Then insert straight into the active editor's caret.
        window.dispatchEvent(new CustomEvent("praxam:clipboard-insert", {detail: {text: entry.text}}));
    }, []);

    // SENSITIVE-ENTRY REVEAL — secret-shaped entries render MASKED until
    // the user explicitly reveals them for this dialog session (the paste
    // path still works; only the PREVIEW is hidden).
    const [revealedIds, setRevealedIds] = React.useState<Set<string>>(new Set());
    const toggleRevealed = React.useCallback((id: string) => {
        setRevealedIds((prev) => {
            const next = new Set(prev);
            if (next.has(id)) next.delete(id);
            else next.add(id);
            return next;
        });
    }, []);
    const isRevealed = React.useCallback((id: string) => revealedIds.has(id), [revealedIds]);

    // Copy an entry back to the system clipboard (no editor insert).
    const copyEntry = React.useCallback((entry: ClipboardHistoryItem) => {
        void navigator.clipboard.writeText(entry.text).catch(() => undefined);
    }, []);

    // Keyboard flow inside the list: ↑/↓ move, Enter pastes, Delete
    // removes. The listbox itself owns the handler so the editor keeps
    // every other keystroke.
    const [activeIndex, setActiveIndex] = React.useState(0);
    React.useEffect(() => {
        if (!open) {
            setActiveIndex(0);
            setQuery("");
            // Reset the reveal set too: it used to survive close/reopen
            // (this panel never unmounts within its 30-min TTL), so an
            // unmasked secret stayed unmasked the next time the dialog
            // reopened — the reveal is documented as per-dialog-session.
            setRevealedIds(new Set());
        }
    }, [open]);
    React.useEffect(() => {
        // Keep the highlight inside the filtered window.
        setActiveIndex((i) => ClampNum(i, 0, Math.max(0, filtered.length - 1)));
    }, [filtered.length]);

    const onListKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
        if (filtered.length === 0) return;
        if (e.key === "ArrowDown") {
            e.preventDefault();
            setActiveIndex((i) => (i + 1) % filtered.length);
        } else if (e.key === "ArrowUp") {
            e.preventDefault();
            setActiveIndex((i) => (i - 1 + filtered.length) % filtered.length);
        } else if (e.key === "Enter") {
            e.preventDefault();
            const entry = filtered[activeIndex];
            if (entry) pasteEntry(entry);
        } else if (e.key === "Delete" || e.key === "Backspace") {
            const entry = filtered[activeIndex];
            if (entry) {
                e.preventDefault();
                RemoveClipboardHistoryItem(entry.id);
            }
        }
    };

    // Nothing is rendered while closed (the ambient mixer's own pattern).
    if (!open) return null;

    return (
        <div
            ref={panelRef}
            role="dialog"
            aria-label="Clipboard history"
            data-tutorial="clipboard-history"
            /* Radix modal mode freezes body (pointer-events:none) and
               would swallow every click on this panel even though it
               floats above the overlay — the floating-utility marker +
               pointer-events-auto keep it alive and ui/dialog's guard
               routes clicks to US, not to the modal. */
            data-floating-utility
            style={pos ? {left: pos.x, top: pos.y, right: "auto", bottom: "auto"} : undefined}
            className={cn(
                "pointer-events-auto fixed z-[68] top-24 right-4 select-none rounded-xl border shadow-xl overflow-hidden",
                "bg-card/95 backdrop-blur supports-[backdrop-filter]:bg-card/80",
                "w-[min(560px,calc(100vw-2rem))] max-h-[76vh] flex flex-col"
            )}
        >
            {/* Header — the grip. The whole bar drags (controls excluded). */}
            <div
                className="flex items-center gap-1.5 px-2.5 py-1.5 border-b cursor-grab active:cursor-grabbing touch-none"
                onPointerDown={onGripPointerDown}
                onPointerMove={onGripPointerMove}
                onPointerUp={onGripPointerUp}
                onPointerCancel={onGripPointerUp}
                title="Drag to move — the editor stays fully usable while the history is open"
            >
                <GripHorizontal className="size-3.5 text-muted-foreground shrink-0"/>
                <ClipboardList className="size-4 text-violet-500 shrink-0"/>
                <span className="text-xs font-semibold shrink-0">Clipboard history</span>
                <Badge variant="secondary" className="h-4 px-1.5 text-[9px] font-normal shrink-0">
                    {items.length} entr{items.length === 1 ? "y" : "ies"}
                </Badge>
                <span className="text-[10px] font-normal text-muted-foreground truncate hidden sm:inline">
          Ctrl+Shift+V toggles · then 0-9 pastes ring slot N · Esc closes
        </span>
                <Button
                    variant="ghost"
                    size="icon"
                    className="size-6 shrink-0 ml-auto"
                    onClick={() => onOpenChange(false)}
                    aria-label="Close the clipboard history"
                    title="Close the panel (re-open any time with Ctrl+Shift+V)"
                >
                    <X className="size-3.5"/>
                </Button>
            </div>

            {/* The search filter — its own breathing room (the margin the
                list and the box were missing: mb-2 below + pt-1.5 on the
                list keeps the two clusters visually separate). */}
            <div className="relative shrink-0 px-2.5 pt-2.5 mb-2">
                <Search className="absolute left-4.5 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground"/>
                <Input
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Filter entries…"
                    className="h-8 pl-8 text-xs"
                    aria-label="Filter clipboard history entries"
                />
            </div>

            {/* The entries list. */}
            <div
                ref={listRef}
                tabIndex={0}
                onKeyDown={onListKeyDown}
                className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2.5 pt-1 pb-2.5 space-y-1.5"
                role="listbox"
                aria-label="Clipboard history entries"
            >
                {items.length === 0 ? (
                    // Nothing recorded yet (or the feature is off).
                    <div className="flex h-full flex-col items-center justify-center gap-2 py-10 text-center">
                        <ClipboardPaste className="size-8 text-muted-foreground/50"/>
                        <p className="text-sm text-muted-foreground">Nothing copied yet.</p>
                        <p className="text-xs text-muted-foreground/80">
                            Copy text anywhere in the IDE (Ctrl+C, copy buttons, copy-as-Markdown…) —
                            every copy lands here.
                        </p>
                    </div>
                ) : filtered.length === 0 ? (
                    // A query that matches nothing.
                    <div className="flex h-full flex-col items-center justify-center gap-2 py-10 text-center">
                        <Search className="size-8 text-muted-foreground/50"/>
                        <p className="text-sm text-muted-foreground">No entries match “{query.trim()}”.</p>
                    </div>
                ) : (
                    filtered.map((entry, i) => (
                        <div
                            key={entry.id}
                            role="option"
                            aria-selected={i === activeIndex}
                            className={
                                "group flex items-center gap-2 rounded-md border px-2.5 py-1.5 text-xs " +
                                (i === activeIndex
                                    ? "border-violet-500/50 bg-violet-500/10"
                                    : "border-border/60 bg-muted/30 hover:bg-muted/60")
                            }
                            onMouseEnter={() => setActiveIndex(i)}
                            onClick={() => pasteEntry(entry)}
                            title="Click to paste this entry at the caret"
                        >
                            {/* The recorded time + source. */}
                            <span className="w-16 shrink-0 font-mono text-[10px] text-muted-foreground">
                                {formatStamp(entry.recordedAt)}
                            </span>
                            <Badge
                                variant="outline"
                                className="h-4 shrink-0 px-1 text-[8px] font-normal uppercase"
                            >
                                {entry.source}
                            </Badge>
                            {/* The ring-slot badge — which Ctrl/Cmd+Shift+V
                                <digit> chord pastes this row (9 = newest
                                copy … 0 = the ring's tail). Only the ten
                                most-recent entries are on the ring. */}
                            {ringSlotById.has(entry.id) && (
                                <Badge
                                    variant="outline"
                                    aria-label={`Ring slot ${ringSlotById.get(entry.id)}`}
                                    title={`Clipboard ring slot ${ringSlotById.get(entry.id)} — Ctrl+Shift+V then ${ringSlotById.get(entry.id)} pastes it`}
                                    className="h-4 shrink-0 px-1 text-[8px] font-normal font-mono"
                                >
                                    <span aria-hidden="true">ring {ringSlotById.get(entry.id)}</span>
                                </Badge>
                            )}
                            {/* The single-line preview (length configurable).
                                SENSITIVE entries render masked until revealed. */}
                            {entry.sensitive === true && !isRevealed(entry.id) ? (
                                <span
                                    className="flex min-w-0 flex-1 items-center gap-1.5 font-mono text-muted-foreground"
                                    role="button"
                                    tabIndex={0}
                                    onClick={(e) => {
                                        e.stopPropagation();
                                        toggleRevealed(entry.id);
                                    }}
                                    onKeyDown={(e) => {
                                        if (e.key === "Enter" || e.key === " ") {
                                            e.preventDefault();
                                            e.stopPropagation();
                                            toggleRevealed(entry.id);
                                        }
                                    }}
                                    title="This looks like a secret — it is masked. Click to reveal (it expires from the history in 30 minutes)."
                                >
                                    <ShieldAlert className="size-3 shrink-0 text-amber-500"/>
                                    <span className="truncate">{"•".repeat(Math.min(24, entry.text.length))}</span>
                                    <span className="shrink-0 text-[9px] underline decoration-dotted underline-offset-2">reveal</span>
                                </span>
                            ) : (
                                <span className="min-w-0 flex-1 truncate font-mono" title={entry.text}>
                                    {previewOf(entry.text, previewChars)}
                                </span>
                            )}
                            {/* The size chip. */}
                            <Badge variant="secondary" className="h-4 shrink-0 px-1.5 text-[9px] font-normal">
                                {entry.text.length.toLocaleString()} ch
                            </Badge>
                            {/* Row actions (copy / remove). */}
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 shrink-0 px-2 text-[10px]"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    copyEntry(entry);
                                }}
                                title="Copy this entry back to the clipboard"
                                aria-label="Copy this entry back to the clipboard"
                            >
                                <Copy className="size-3"/>
                            </Button>
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 shrink-0 px-2 text-[10px] hover:text-red-500"
                                onClick={(e) => {
                                    e.stopPropagation();
                                    RemoveClipboardHistoryItem(entry.id);
                                }}
                                title="Remove this entry"
                                aria-label="Remove this entry"
                            >
                                <Trash2 className="size-3"/>
                            </Button>
                        </div>
                    ))
                )}
            </div>

            {/* The footer — clear all + the settings shortcut. */}
            <div className="flex shrink-0 items-center justify-between gap-2 border-t px-2.5 py-1.5 text-[10px] text-muted-foreground">
        <span>
          {items.length > 0
              ? `${filtered.length} of ${items.length} entries shown`
              : "Empty"}
        </span>
                <span className="flex items-center gap-1.5">
                    <Button
                        variant="ghost"
                        size="sm"
                        className="h-6 gap-1 px-2 text-[10px]"
                        onClick={() => {
                            window.dispatchEvent(new CustomEvent(OPEN_SETTINGS_HISTORY_EVENT));
                        }}
                        title="Open Settings on the History tab (capture rules, size, duplicates, preview…)"
                    >
                        <Settings2 className="size-3"/>
                        Settings…
                    </Button>
                    <Button
                        variant="outline"
                        size="sm"
                        className="h-6 gap-1 px-2 text-[10px] hover:text-red-500"
                        onClick={() => ClearClipboardHistory()}
                        disabled={items.length === 0}
                        title="Remove every stored entry"
                    >
                        <Trash2 className="size-3"/>
                        Clear all
                    </Button>
                </span>
            </div>
        </div>
    );
}
