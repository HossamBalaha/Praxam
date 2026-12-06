"use client";

import * as React from "react";
import {Skeleton} from "@/components/ui/skeleton";
import {cn} from "@/lib/utils";

/**
 * PanelLoadingFallback — the skeleton for code-split surfaces that fill
 * an inline container (dock tabs, sidebars, split panes) instead of a
 * modal overlay: full-width rows, no card chrome, so the layout the
 * panel will occupy is already reserved while its chunk loads.
 */
export function PanelLoadingFallback({className}: {className?: string}) {
    return (
        <div
            role="status"
            aria-busy="true"
            aria-label="Loading the panel"
            className={cn("flex w-full min-h-48 flex-1 flex-col gap-3 p-4", className)}
        >
            {/* The header — a title row with a trailing chip. */}
            <div className="flex items-center gap-3">
                <Skeleton className="size-5 shrink-0 rounded-md"/>
                <Skeleton className="h-4 w-44"/>
                <div className="flex-1"/>
                <Skeleton className="h-5 w-16 rounded-full"/>
            </div>
            {/* The body — stacked rows that fill the available width. */}
            <div className="flex flex-col gap-2.5">
                <Skeleton className="h-9 w-full rounded-lg"/>
                <Skeleton className="h-9 w-full rounded-lg"/>
                <Skeleton className="h-9 w-4/5 rounded-lg"/>
                <Skeleton className="h-40 w-full rounded-xl"/>
            </div>
        </div>
    );
}

export function DialogLoadingFallback({className}: {className?: string}) {
    return (
        <div
            role="status"
            aria-busy="true"
            aria-label="Loading the dialog"
            className={cn(
                "pointer-events-none flex max-h-[85vh] w-[min(32rem,94vw)] flex-col gap-0 overflow-hidden rounded-xl border border-border/60 bg-card p-0 shadow-lg",
                className
            )}
        >
            {/* The header — icon + two-line title/description skeletons. */}
            <div className="flex items-start gap-3 border-b border-border/60 px-5 py-4">
                <Skeleton className="size-5 shrink-0 rounded-md"/>
                <div className="flex w-full flex-col gap-2">
                    <Skeleton className="h-4 w-40"/>
                    <Skeleton className="h-3 w-64 max-w-full"/>
                </div>
            </div>
            {/* The body — a stack of content rows. */}
            <div className="flex flex-col gap-3 px-5 py-4">
                <Skeleton className="h-8 w-full rounded-lg"/>
                <Skeleton className="h-8 w-3/4 rounded-lg"/>
                <Skeleton className="h-24 w-full rounded-xl"/>
                <div className="flex gap-2.5">
                    <Skeleton className="h-9 w-28 rounded-lg"/>
                    <Skeleton className="h-9 w-36 rounded-lg"/>
                </div>
            </div>
        </div>
    );
}
