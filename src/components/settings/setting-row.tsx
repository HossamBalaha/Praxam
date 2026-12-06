"use client";

import React from "react";
import {Label} from "@/components/ui/label";
import {Badge} from "@/components/ui/badge";
import {cn} from "@/lib/utils";

/**
 * Shared SettingRow — the one row primitive every Settings tab renders
 * (the dialog's own tabs AND the self-contained tab components:
 * settings/collaboration-tab.tsx, settings/focus-tab.tsx).
 *
 * WHY A SHARED MODULE: the collaboration + focus tabs used to carry a
 * private copy of this row with NO id and NO highlight support, so a
 * settings-search jump that landed on those tabs could neither scroll
 * to the row nor ring it — and their rows had no index entries at all
 * (invisible to search). One shared component + one shared context
 * makes every row, in every tab, jumpable and highlightable the same
 * way (the "configs/settings appearing in the search but not showing/
 * opening" report).
 *
 * The dialog provides the lookups through SettingsRowContext:
 *   - rowIdFor(label) — the stable DOM id suffix for the row (derived
 *     from the settings search index; undefined rows get no anchor);
 *   - keyFor(label) — the Settings key, for the "project" badge;
 *   - highlightedRowId — the row a search jump landed on (2s ring).
 * The default context is a no-op so the component still renders
 * outside the dialog (e.g. in tests) — just without the extras.
 */
export interface SettingsRowContextValue {
    /** The row id (label → `setting-row-<id>` suffix) a search jump just
     *  landed on — that row shows the 2 s highlight ring. Keyed by ROW ID,
     *  not label, so alias entries ("Chime volume" → the "Play a chime…"
     *  row) highlight their real target. */
    highlightedRowId: string | null;
    /** Settings keys the active project overrides (badge on the row). */
    overriddenKeys: Set<string>;
    /** Label → stable DOM id suffix (undefined = no anchor). */
    rowIdFor: (label: string) => string | undefined;
    /** Label → Settings key (undefined = not a Settings-draft key). */
    keyFor: (label: string) => string | undefined;
}

export const SettingsRowContext = React.createContext<SettingsRowContextValue>({
    highlightedRowId: null,
    overriddenKeys: new Set<string>(),
    rowIdFor: () => undefined,
    keyFor: () => undefined,
});

export function SettingRow({
                               icon,
                               label,
                               hint,
                               children,
                           }: {
    icon: React.ReactNode;
    label: string;
    hint?: string;
    children: React.ReactNode;
}) {
    const ctx = React.useContext(SettingsRowContext);
    // Reverse-lookup the Settings key for this row's label so we can
    // (a) tag the row with a stable id for scroll-into-view, and
    // (b) check whether the setting is project-overridden.
    const key = ctx.keyFor(label);
    // Row id: the entry's rowId when present (shared-key rows like the
    // three defaultCaptureMode kinds) — otherwise the key. Unique per
    // row, so search-jump highlights and scrolls to the EXACT row.
    const rowId = ctx.rowIdFor(label);
    const isHighlighted = rowId !== undefined && rowId === ctx.highlightedRowId;
    const isOverridden = key ? ctx.overriddenKeys.has(key) : false;
    return (
        <div
            id={rowId ? `setting-row-${rowId}` : undefined}
            className={cn(
                "flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5 py-1 px-1 -mx-1 rounded transition-colors",
                isHighlighted && "ring-2 ring-emerald-400 bg-emerald-50 dark:bg-emerald-950/30"
            )}
        >
            <div className="flex items-start gap-2 min-w-0 flex-1">
                {/* 3px top offset — centers a 14px (size-3.5) icon
against the FIRST line of the text-sm label (20px line box:
(20−14)/2 = 3px). The old mt-0.5 (2px) left icons ~1–2px
too HIGH next to the text. */}
                <span className="text-muted-foreground mt-[3px] shrink-0">{icon}</span>
                <div className="min-w-0">
                    <Label className="text-sm font-normal cursor-default flex items-center gap-1.5">
                        {label}
                        {isOverridden && (
                            <Badge variant="outline"
                                   className="text-[9px] uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                                project
                            </Badge>
                        )}
                    </Label>
                    {hint && (
                        <p className="text-[11px] text-muted-foreground mt-0.5">{hint}</p>
                    )}
                </div>
            </div>
            <div className="shrink-0">{children}</div>
        </div>
    );
}
