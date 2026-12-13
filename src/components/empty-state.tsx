/**
 * empty-state — the generic "nothing here" card.
 *
 * Extracted from page.tsx in the Phase 2 monolith work so both the
 * main editor surface (src/app/page.tsx) and the split-pane view
 * (src/components/split-file-pane.tsx) share ONE implementation.
 */
import * as React from "react";

/** A centered icon + title + description card for empty surfaces.
 *  An optional ACTION slot (#64) turns the "both explorer and editor
 *  hidden" dead end into guidance — the card can offer the one click
 *  that restores a working surface (e.g. "Show the explorer"). */
export function EmptyState({
                               icon,
                               title,
                               description,
                               action,
                           }: {
    icon: React.ReactNode;
    title: string;
    description: string;
    /** An optional button/row rendered under the description. */
    action?: React.ReactNode;
}) {
    return (
        <div className="rounded-xl border bg-card/40 px-6 py-12 flex flex-col items-center text-center">
            <div
                className="size-12 rounded-full bg-muted/60 flex items-center justify-center text-muted-foreground mb-3">
                {icon}
            </div>
            <h3 className="text-sm font-medium">{title}</h3>
            <p className="text-xs text-muted-foreground mt-1 max-w-sm">
                {description}
            </p>
            {action ? <div className="mt-4">{action}</div> : null}
        </div>
    );
}
