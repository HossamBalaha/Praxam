"use client";

/**
 * hierarchy-view-dialog.tsx — the Call/Type hierarchy views (parity).
 * Self-contained: listens for praxam:hierarchy-open {kind, symbol,
 * folderSlug, fileSlug}, fetches /api/hierarchy, renders the two
 * panes; a row click dispatches praxam:open-file-line (the page owns
 * the tab-select + jump).
 *
 * v0.4.0 hardening round:
 * - ResizableDialogContent + a pin toggle in the header. Pinned:
 *   clicking a row navigates but keeps this dialog open; unpinned:
 *   navigate + close.
 * - a Refresh button re-fetches with ?refresh=1 (bypasses the
 *   route's 15s walk cache).
 * - rows render recursively (depth-indented) with chevron
 *   expand/collapse — depth 1 expanded by default, deeper collapsed —
 *   and a "+N more not shown" footer when the builder hit its cap.
 * - ambiguous name rows carry a "?" badge; the file column is
 *   always shown.
 * - every row has a context menu (Go to definition / Find
 *   references — the praxam:find-usages event, the same references
 *   machinery as the editor's Shift+F12 peek popup).
 * - while open, the dialog listens for the debug frame broadcasts
 *   (praxam:debug-stopped-line — the diagnostics panel re-broadcasts
 *   every stopped/frame SSE event from /api/debug) and highlights the
 *   matching row with a "current frame" badge.
 */
import * as React from "react";
import {
    Dialog,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {ResizableDialogContent} from "@/components/ui/resizable-dialog";
import {
    ContextMenu,
    ContextMenuContent,
    ContextMenuItem,
    ContextMenuTrigger,
} from "@/components/ui/context-menu";
import {
    ArrowDownRight,
    ArrowUpRight,
    ChevronDown,
    ChevronRight,
    GitBranch,
    Loader2,
    Network,
    Pin,
    PinOff,
    RotateCw,
    Search,
} from "lucide-react";
import type {CallHierarchyView, HierarchyNode, TypeHierarchyView} from "@/lib/hierarchy-views";

type HierarchyKind = "call" | "type";

interface OpenDetail {
    kind: HierarchyKind;
    symbol: string;
    folderSlug?: string;
    fileSlug?: string;
}

/** A view is a call view when it carries callers/callees. */
const isCallView = (v: CallHierarchyView | TypeHierarchyView | null): v is CallHierarchyView =>
    !!v && "callers" in v;

export function HierarchyViewDialog() {
    const [open, setOpen] = React.useState(false);
    const [detail, setDetail] = React.useState<OpenDetail | null>(null);
    const [busy, setBusy] = React.useState(false);
    const [view, setView] = React.useState<CallHierarchyView | TypeHierarchyView | null>(null);
    const [notFound, setNotFound] = React.useState(false);
    /* A SERVER failure (Python runtime missing, trust gate, 500) —
     * distinct from "symbol not found": the old code mapped both to
     * notFound, telling the user their symbol does not exist when the
     * walk itself never ran. */
    const [serverError, setServerError] = React.useState<string | null>(null);
    /* pin state lives in the component (page.tsx mounts this
     * dialog unconditionally, so it survives close/reopen). */
    const [pinned, setPinned] = React.useState(false);
    /* keys of the rows whose children are shown. Seeded with the
     * depth-1 rows (expanded by default); deeper rows start collapsed. */
    const [expandedKeys, setExpandedKeys] = React.useState<Set<string>>(() => new Set());
    /* the debug stream's current frame (function name), or null. */
    const [debugFrame, setDebugFrame] = React.useState<string | null>(null);

    /** Fetch the view for a symbol; `refresh` adds ?refresh=1 so the
     * route bypasses its walk cache. */
    const load = React.useCallback((d: OpenDetail, refresh = false) => {
        setBusy(true);
        setNotFound(false);
        setServerError(null);
        (async () => {
            try {
                const qs = new URLSearchParams({name: d.symbol, kind: d.kind});
                if (refresh) qs.set("refresh", "1");
                const res = await fetch(`/api/hierarchy?${qs}`);
                const data = (await res.json()) as {found?: boolean; view?: CallHierarchyView | TypeHierarchyView; error?: string};
                if (!res.ok) {
                    // The walk failed server-side — report the failure,
                    // not a misleading "symbol not found".
                    setServerError(data.error ?? `HTTP ${res.status}`);
                    setView(null);
                    return;
                }
                setNotFound(data.found !== true);
                setView(data.view ?? null);
            } catch (err) {
                setServerError((err as Error).message || "The hierarchy request failed.");
                setView(null);
            } finally {
                setBusy(false);
            }
        })();
    }, []);

    React.useEffect(() => {
        const onOpen = (e: Event) => {
            const d = (e as CustomEvent).detail as OpenDetail | null;
            if (!d || !d.symbol) return;
            setDetail(d);
            setOpen(true);
            setView(null);
            setNotFound(false);
            load(d);
        };
        window.addEventListener("praxam:hierarchy-open", onOpen);
        return () => window.removeEventListener("praxam:hierarchy-open", onOpen);
    }, [load]);

    /* re-seed the expansion state whenever a new view lands:
     * depth-1 rows WITH children start expanded, everything deeper
     * starts collapsed. */
    React.useEffect(() => {
        const seed = new Set<string>();
        const tops: Array<{rows: HierarchyNode[] | undefined; prefix: string}> = [
            {rows: isCallView(view) ? view.callers : view?.ancestors, prefix: "L"},
            {rows: isCallView(view) ? view.callees : view?.descendants, prefix: "R"},
        ];
        for (const t of tops) {
            t.rows?.forEach((r, i) => {
                if (r.depth === 1 && r.children && r.children.length > 0) seed.add(`${t.prefix}/${i}`);
            });
        }
        setExpandedKeys(seed);
    }, [view]);

    /* debug frame highlight. The /api/debug stream is POST-only
     * (an EventSource cannot start a session — it would re-run the
     * script), and the diagnostics panel already re-broadcasts every
     * stopped/frame SSE event as praxam:debug-stopped-line
     * {line, frame, ...}. Ride that while this dialog is open; the
     * resumed/end broadcasts carry no frame field, which clears the
     * highlight. Lazy + self-cleaning: nothing is subscribed while the
     * dialog is closed. */
    React.useEffect(() => {
        if (!open) return;
        const onDebugStopped = (e: Event) => {
            const d = (e as CustomEvent).detail as {frame?: string | null; line?: number | null} | null;
            setDebugFrame(typeof d?.frame === "string" && d.frame.trim() !== "" ? d.frame : null);
        };
        window.addEventListener("praxam:debug-stopped-line", onDebugStopped);
        return () => {
            window.removeEventListener("praxam:debug-stopped-line", onDebugStopped);
            setDebugFrame(null);
        };
    }, [open]);

    const activate = (row: HierarchyNode) => {
        // Re-dispatch through the EXISTING praxam:open-file-line event
        // (page.tsx resolves the project-relative path + guarded select
        // + jump) — zero extra page wiring. Pinned: navigate
        // only; unpinned: navigate + close, the pre-fix behavior plus
        // the close the spec asks for.
        window.dispatchEvent(
            new CustomEvent("praxam:open-file-line", {
                detail: {path: row.file, line: row.line},
            })
        );
        if (!pinned) setOpen(false);
    };

    const findReferences = (row: HierarchyNode) => {
        // the editor's Shift+F12 peek popup is caret-anchored (no
        // window-event entry point); the app's cross-surface references
        // event is praxam:find-usages {symbol} — page.tsx opens the
        // Find Usages dialog on it, backed by the SAME full-text-search
        // machinery the peek popup uses. Search the bare name.
        window.dispatchEvent(new CustomEvent("praxam:find-usages", {detail: {symbol: row.name}}));
        if (!pinned) setOpen(false);
    };

    const toggleExpanded = (key: string) => {
        setExpandedKeys((prev) => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });
    };

    /** One pane row + (when expanded) its children. A div[role=button]
     * (not a <button>) because the chevron toggle inside is itself a
     * button — nested buttons are invalid HTML (see folder-tree for
     * the same pattern); keyboard access stays via Enter/Space. */
    const renderRows = (rows: HierarchyNode[], prefix: string): React.ReactNode[] =>
        rows.map((r, i) => {
            const key = `${prefix}/${i}`;
            const kids = r.children ?? [];
            const hasKids = kids.length > 0;
            const isExpanded = expandedKeys.has(key);
            const isCurrent = debugFrame != null && (r.name === debugFrame || r.label === debugFrame);
            return (
                <React.Fragment key={key}>
                    <ContextMenu>
                        <ContextMenuTrigger asChild>
                            <div
                                role="button"
                                tabIndex={0}
                                onClick={() => activate(r)}
                                onKeyDown={(e) => {
                                    if (e.key === "Enter" || e.key === " ") {
                                        e.preventDefault();
                                        activate(r);
                                    }
                                }}
                                className={`w-full text-left py-1 pr-2 rounded text-xs font-mono hover:bg-muted flex items-center gap-1.5 cursor-pointer${
                                    isCurrent ? " ring-1 ring-icon-info/70 bg-icon-info/10" : ""
                                }`}
                                style={{paddingLeft: `${8 + Math.max(0, r.depth - 1) * 16}px`}}
                                title={`${r.file}:${r.line} — click to jump${r.ambiguous ? " (ambiguous name)" : ""}`}
                            >
                                {hasKids ? (
                                    <button
                                        type="button"
                                        onClick={(e) => {
                                            e.stopPropagation();
                                            toggleExpanded(key);
                                        }}
                                        onKeyDown={(e) => e.stopPropagation()}
                                        aria-label={isExpanded ? "Collapse" : "Expand"}
                                        className="shrink-0 rounded p-0.5 text-muted-foreground hover:bg-accent hover:text-foreground"
                                    >
                                        {isExpanded ? <ChevronDown className="size-3"/> : <ChevronRight className="size-3"/>}
                                    </button>
                                ) : (
                                    <span className="w-3.5 shrink-0" aria-hidden="true"/>
                                )}
                                <span className="truncate flex-1">{r.label}</span>
                                {r.ambiguous && (
                                    <span
                                        title={`${r.defCount ?? "?"} definitions share this name — showing the first; check the file column`}
                                        className="shrink-0 rounded-sm border border-amber-500/70 text-amber-600 dark:text-amber-400 px-1 text-[9px] leading-tight font-semibold font-sans"
                                    >
                                        ?
                                    </span>
                                )}
                                {isCurrent && (
                                    <span className="shrink-0 text-[9px] font-sans font-semibold text-icon-info dark:text-icon-info">
                                        current frame
                                    </span>
                                )}
                                <span className="text-[10px] text-muted-foreground shrink-0 truncate max-w-[40%]">
                                    {r.file}:{r.line}
                                </span>
                            </div>
                        </ContextMenuTrigger>
                        <ContextMenuContent>
                            <ContextMenuItem
                                onClick={() => activate(r)}
                                className="gap-2 cursor-pointer"
                                title="Open the file at this row's definition"
                            >
                                <ArrowUpRight className="size-3.5 text-icon-info shrink-0"/>
                                <span className="flex-1">Go to definition</span>
                            </ContextMenuItem>
                            <ContextMenuItem
                                onClick={() => findReferences(r)}
                                className="gap-2 cursor-pointer"
                                title="Find every occurrence of this symbol across the project"
                            >
                                <Search className="size-3.5 text-amber-500 shrink-0"/>
                                <span className="flex-1">Find references</span>
                            </ContextMenuItem>
                        </ContextMenuContent>
                    </ContextMenu>
                    {hasKids && isExpanded ? renderRows(kids, key) : null}
                </React.Fragment>
            );
        });

    const isCall = detail?.kind === "call";
    const left = view ? (isCallView(view) ? view.callers : view.ancestors) : undefined;
    const right = view ? (isCallView(view) ? view.callees : view.descendants) : undefined;
    const leftMore = isCallView(view) ? view.truncated.callers : 0;
    const rightMore = isCallView(view) ? view.truncated.callees : 0;
    const leftTitle = isCall ? "Callers" : "Ancestors (bases)";
    const rightTitle = isCall ? "Callees" : "Descendants (subclasses)";

    return (
        <Dialog open={open} onOpenChange={setOpen}>
            <ResizableDialogContent
                id="hierarchy-view"
                defaultW={960}
                defaultH={620}
                minW={560}
                minH={380}
                className="flex flex-col gap-0 overflow-hidden p-0"
                aria-label="Hierarchy view"
            >
                <DialogHeader className="border-b border-border/60 px-5 py-4 shrink-0">
                    <DialogTitle className="flex items-center gap-2 text-base">
                        {isCall ? <Network className="size-4 text-icon-info"/> : <GitBranch className="size-4 text-fuchsia-500"/>}
                        {isCall ? "Call Hierarchy" : "Type Hierarchy"}
                        {detail?.symbol && (
                            <span className="font-mono text-sm text-muted-foreground">{detail.symbol}</span>
                        )}
                        <span className="ml-auto flex items-center gap-1">
                            {/* — pin: keep the dialog open while rows navigate. */}
                            <button
                                type="button"
                                onClick={() => setPinned((p) => !p)}
                                aria-pressed={pinned}
                                title={
                                    pinned
                                        ? "Unpin — clicking a row will close this dialog after it navigates"
                                        : "Pin — keep this dialog open while clicking rows"
                                }
                                className={`rounded p-1.5 ${
                                    pinned
                                        ? "text-emerald-600 dark:text-emerald-400 bg-emerald-500/10"
                                        : "text-muted-foreground hover:bg-muted hover:text-foreground"
                                }`}
                            >
                                {pinned ? <Pin className="size-3.5"/> : <PinOff className="size-3.5"/>}
                            </button>
                            {/* — refresh: bypass the route's 15s walk cache. */}
                            <button
                                type="button"
                                onClick={() => detail && load(detail, true)}
                                disabled={busy || !detail}
                                title="Re-walk the project now (bypasses the 15s server cache)"
                                className="rounded p-1.5 text-muted-foreground hover:bg-muted hover:text-foreground disabled:opacity-50"
                            >
                                <RotateCw className={`size-3.5${busy ? " animate-spin" : ""}`}/>
                            </button>
                        </span>
                    </DialogTitle>
                    <DialogDescription>
                        Project-wide, AST-based, name-resolved (no cross-module import resolution in
                        v0.4.0). Click a row to jump to its definition; right-click a row for more.
                    </DialogDescription>
                </DialogHeader>
                {busy ? (
                    <div className="flex items-center gap-2 text-sm text-muted-foreground py-8 justify-center">
                        <Loader2 className="size-4 animate-spin"/> Walking the project…
                    </div>
                ) : serverError ? (
                    <div className="py-6 text-center space-y-1">
                        <p className="text-sm text-amber-600 dark:text-amber-400">The hierarchy could not be built.</p>
                        <p className="text-xs text-muted-foreground">{serverError}</p>
                    </div>
                ) : notFound ? (
                    <p className="text-sm text-muted-foreground py-6 text-center">
                        No {isCall ? "function/method" : "class"} named “{detail?.symbol}” was found in this
                        project.
                    </p>
                ) : view ? (
                    <div className="flex-1 min-h-0 grid grid-cols-2 gap-3 p-4">
                        {[
                            {title: leftTitle, rows: left ?? [], more: leftMore, prefix: "L", icon: <ArrowUpRight className="size-3.5 text-icon-info"/>},
                            {title: rightTitle, rows: right ?? [], more: rightMore, prefix: "R", icon: <ArrowDownRight className="size-3.5 text-fuchsia-500"/>},
                        ].map((pane) => (
                            <div key={pane.title} className="rounded-md border flex flex-col min-h-0">
                                <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground border-b flex items-center gap-1.5 shrink-0">
                                    {pane.icon}
                                    {pane.title}
                                    <span className="ml-auto font-normal normal-case">{pane.rows.length}</span>
                                </p>
                                <div className="flex-1 min-h-0 overflow-y-auto p-1">
                                    {pane.rows.length === 0 ? (
                                        <p className="text-xs text-muted-foreground px-2 py-3">None found.</p>
                                    ) : (
                                        renderRows(pane.rows, pane.prefix)
                                    )}
                                    {/* — the builder's node cap. */}
                                    {pane.more > 0 && (
                                        <p className="px-2 py-1 text-[10px] text-muted-foreground">
                                            +{pane.more} more not shown
                                        </p>
                                    )}
                                </div>
                            </div>
                        ))}
                    </div>
                ) : null}
            </ResizableDialogContent>
        </Dialog>
    );
}
