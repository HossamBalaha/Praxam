"use client";

/**
 * MinimapColumn — the shared canvas minimap rail.
 *
 * Born inside file-viewer.tsx (the Markdown edit surface); now shared
 * with the Python editor's view mode (code-viewer.tsx), which used to
 * render a 2px-font <pre> showing the first 8,000 characters with no
 * viewport indicator and no click-to-scroll.
 *
 * A ~64px-wide canvas rail pinned to the RIGHT side of a scroll
 * container (pass its ref). Renders:
 *
 *   · one canvas pixel row per buffer line (density-squeezed when the
 *     file is taller than the rail), each line's bar gray-coded by its
 *     leading-whitespace bucket into 3 tones — the file's block
 *     structure reads at a glance (lib/minimap.ts owns the math),
 *   · a translucent viewport-indicator rectangle for the visible
 *     window, scroll-synced live,
 *   · CLICK-to-scroll (click Y → scroll ratio → the container's
 *     scrollTop, viewport centered on the click) and DRAG-to-scroll
 *     (pointer capture — the drag keeps steering while the pointer is
 *     outside the rail),
 *   · TAP-A-DIAGNOSTIC — when the marks are painted and the press is a
 *     TAP (not a drag), a click within a few pixels of a mark jumps the
 *     viewport to that exact line AND opens a popover carrying the
 *     severity + message (the "clicking on minimap diagnostic bands"
 *     surface; the details arrive via the optional diagnosticDetails
 *     prop — without it the marks stay paint-only and taps just
 *     scroll, the historical behavior).
 *
 * Buffers over MINIMAP_MAX_LINES lines render a static "minimap off"
 * note instead, and the whole rail hides whenever the scroll container
 * is not scrollable.
 */

import * as React from "react";
import {
    MINIMAP_DIAGNOSTIC_MARK_INSET,
    MINIMAP_DIAGNOSTIC_MARK_PX,
    MINIMAP_MAX_LINES,
    minimapDiagnosticMarks,
    minimapDiagnosticQuadtree,
    minimapLineStats,
    minimapLineY,
    minimapMatchRows,
    minimapScrollTargetForRatio,
    minimapShouldRender,
    minimapViewportRect,
} from "@/lib/minimap";

export interface MinimapDiagnosticDetail {
    /** The 1-based line the diagnostic marks. */
    line: number;
    /** The squiggle severity — colors the popover's chip. */
    severity: "error" | "warning";
    /** The diagnostic's own message text (first diagnostic on the line). */
    message: string;
}

export function MinimapColumn({
                                  scrollRef,
                                  text,
                                  dark,
                                  searchQuery,
                                  diagnosticLines,
                                  diagnosticDetails,
                              }: {
    /** The scroll container to mirror + steer. */
    scrollRef: React.RefObject<HTMLDivElement | null>;
    /** The live buffer (drives the density rows). */
    text: string;
    dark: boolean;
    /** The ACTIVE find-bar query - matching lines paint as amber
     *  ticks so search hits are visible in the overview, the desktop editor style.
     *  Empty/undefined = no highlight pass. */
    searchQuery?: string;
    /** DIAGNOSTIC MARKS — 1-based error/warning line numbers from the
     *  same squiggle source the editor renders (shownDiagnostics): thin
     *  red / amber marks at those lines on the rail's RIGHT EDGE, the
     *  same line mapping the density rows use, capped at 2,000 and
     *  drawn through a memoized quadtree range query. */
    diagnosticLines?: { errors: readonly number[]; warnings: readonly number[] };
    /** DIAGNOSTIC DETAILS — the first message per marked line, feeding
     *  the tap-a-mark popover (no details → taps just scroll). */
    diagnosticDetails?: ReadonlyArray<MinimapDiagnosticDetail>;
}) {
    const canvasRef = React.useRef<HTMLCanvasElement | null>(null);
    const draggingRef = React.useRef(false);
    // scroll-container geometry — read from the DOM (scroll events,
    // container resizes and the content div's growth via ResizeObserver).
    const [geo, setGeo] = React.useState({scrollTop: 0, scrollHeight: 1, clientHeight: 1});
    // the rail's own painted size (a resize of the column re-draws
    // and rebuilds the diagnostic quadtree).
    const [railSize, setRailSize] = React.useState({w: 0, h: 0});

    // per-line density inputs — memoized so a render-per-keystroke
    // (the parent passes fresh `text`) only recomputes on real change.
    const stats = React.useMemo(() => minimapLineStats(text), [text]);
    // SEARCH-HIT ROWS - recomputed only when the query or the
    // buffer changes; the paint pass colors these rows' bars amber.
    const matchRowSet = React.useMemo(() => {
        if (!searchQuery || searchQuery.length === 0) return new Set<number>();
        return new Set(minimapMatchRows(text.split("\n"), searchQuery));
    }, [text, searchQuery]);
    // DIAGNOSTIC MARKS - the (capped) error/warning set derived from the
    // squiggle line numbers; the paint pass draws the thin right-edge
    // ticks. CONTENT-KEYED on purpose: the parent's {errors, warnings}
    // identity churns on every render (the squiggle list is recomputed
    // per render upstream), so the joined key keeps the mark set — and
    // with it the paint effect below — referentially stable unless the
    // diagnostics actually changed.
    const diagKey = diagnosticLines
        ? `${diagnosticLines.errors.join(",")};${diagnosticLines.warnings.join(",")}`
        : "";
    const diagMarks = React.useMemo(
        () => minimapDiagnosticMarks(diagnosticLines?.errors, diagnosticLines?.warnings),
        // eslint-disable-next-line react-hooks/exhaustive-deps
        [diagKey]
    );
    const lineCount = stats.length;
    // DIAGNOSTIC DETAILS — line → the first message on that line; feeds
    // the tap-a-mark popover. Keyed on diagKey (the marks' own content
    // key) plus the details' length so a details-only change re-derives.
    const diagDetailMap = React.useMemo(() => {
        const map = new Map<number, MinimapDiagnosticDetail>();
        for (const d of diagnosticDetails ?? []) {
            if (!map.has(d.line)) map.set(d.line, d);
        }
        return map;
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [diagKey, diagnosticDetails]);
    // The tap-a-diagnostic popover — {point in rail-local pixels, the
    // hit detail}. Null = closed; every plain click closes it.
    const [diagPopover, setDiagPopover] = React.useState<{ x: number; y: number; detail: MinimapDiagnosticDetail } | null>(null);
    // DIAGNOSTIC QUADTREE — the marks' spatial index, rebuilt only when
    // the diagnostics, the buffer's line count or the rail's size
    // change; every paint below range-queries it instead of scanning
    // all (up to 2,000) marks per frame.
    const diagTree = React.useMemo(
        () => minimapDiagnosticQuadtree(diagMarks.marks, lineCount, railSize.w, railSize.h),
        [diagMarks, lineCount, railSize.w, railSize.h]
    );
    const withinCap = minimapShouldRender(lineCount);
    const scrollableNow = geo.scrollHeight > geo.clientHeight + 1;
    const visible = withinCap && scrollableNow;

    // ── geometry tracking (scroll + container + inner-content growth).
    React.useEffect(() => {
        const el = scrollRef.current;
        if (!el) return;
        // PERF: rAF-coalesced reads — scroll events can fire several times
        // per frame (wheel + compositor + smooth-scroll ticks); one
        // requestAnimationFrame per frame applies the latest geometry
        // exactly once.
        let raf = 0;
        const apply = () => {
            raf = 0;
            const next = {
                scrollTop: el.scrollTop,
                scrollHeight: el.scrollHeight,
                clientHeight: el.clientHeight,
            };
            setGeo((prev) =>
                prev.scrollTop === next.scrollTop &&
                prev.scrollHeight === next.scrollHeight &&
                prev.clientHeight === next.clientHeight
                    ? prev
                    : next
            );
        };
        const read = () => {
            if (raf) return;
            raf = requestAnimationFrame(apply);
        };
        apply();
        el.addEventListener("scroll", read, {passive: true});
        const ro = new ResizeObserver(read);
        ro.observe(el);
        // the content auto-grows INSIDE the container — the container's
        // own box never resizes, so the content div needs observing too.
        if (el.firstElementChild instanceof HTMLElement) ro.observe(el.firstElementChild);
        return () => {
            el.removeEventListener("scroll", read);
            if (raf) cancelAnimationFrame(raf);
            ro.disconnect();
        };
    }, [scrollRef, lineCount]);

    // ── the rail's own size (window resizes / pane drag).
    React.useEffect(() => {
        if (!visible) return;
        const c = canvasRef.current;
        if (!c) return;
        const read = () => setRailSize({w: c.clientWidth, h: c.clientHeight});
        const ro = new ResizeObserver(read);
        ro.observe(c);
        read();
        return () => ro.disconnect();
    }, [visible]);

    // ── the paint: density rows + the translucent viewport rectangle.
    React.useEffect(() => {
        const canvas = canvasRef.current;
        if (!canvas) return;
        const w = canvas.clientWidth;
        const h = canvas.clientHeight;
        if (w <= 0 || h <= 0) return;
        // DPR-sharp raster (capped at 2 — 3x+ gains nothing at 1px rows).
        const dpr = Math.min(2, window.devicePixelRatio || 1);
        const wantW = Math.round(w * dpr);
        const wantH = Math.round(h * dpr);
        if (canvas.width !== wantW || canvas.height !== wantH) {
            canvas.width = wantW;
            canvas.height = wantH;
        }
        const ctx = canvas.getContext("2d");
        if (!ctx) return;
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, w, h);
        const tones = dark
            ? ["#3f4757", "#5b6675", "#8b95a3"]
            : ["#c3c9d2", "#9aa3af", "#6b7280"];
        const xInset = 3;
        const x0 = 3;
        const maxBar = Math.max(1, w - x0 - 2 * xInset - 2);
        for (let i = 0; i < stats.length; i++) {
            const s = stats[i];
            if (s.length === 0) continue;
            const y = minimapLineY(i, lineCount, h);
            const barW = Math.max(1, Math.min(maxBar, Math.round(s.length * 0.5)));
            // SEARCH HITS - a matching line's bar paints amber
            // (the desktop editor's minimap find-marker look) instead of its
            // indent tone, so hits are glanceable in the overview.
            ctx.fillStyle = matchRowSet.has(i) ? (dark ? "#f59e0b" : "#d97706") : tones[s.bucket];
            ctx.fillRect(x0 + s.bucket * xInset, y, barW, 1);
        }
        // DIAGNOSTIC MARKS — thin 2px ticks on the RIGHT EDGE at each
        // error/warning line, the SAME minimapLineY mapping the density
        // rows use (so a mark always lands beside its line's bar). Error
        // uses the editor squiggles' red (#ef4444 — code-viewer.tsx),
        // warning the amber (#f59e0b); drawn after the density rows so
        // the marks read on top of the bar ends but under the
        // translucent viewport rectangle. The quadtree answers "which
        // ticks intersect this frame's right-edge band" in
        // O(log n + visible) — the per-paint mark cost no longer grows
        // with the 2,000-mark cap.
        const tickX = w - MINIMAP_DIAGNOSTIC_MARK_INSET;
        const visibleDiag = diagTree.queryRange({x: tickX, y: 0, w: MINIMAP_DIAGNOSTIC_MARK_PX, h});
        // Tree order is leaf order — sort by line so squeezed rows that
        // share a pixel keep the flat loop's exact overdraw (the deeper
        // line's tick paints last and wins).
        visibleDiag.sort((a, b) => a.mark.line - b.mark.line);
        for (const {rect, mark} of visibleDiag) {
            ctx.fillStyle = mark.severity === "error" ? "#ef4444" : "#f59e0b";
            ctx.fillRect(rect.x, rect.y, MINIMAP_DIAGNOSTIC_MARK_PX, MINIMAP_DIAGNOSTIC_MARK_PX);
        }
        const rect = minimapViewportRect(geo, h);
        ctx.fillStyle = dark ? "rgba(16,185,129,0.20)" : "rgba(16,185,129,0.15)";
        ctx.fillRect(0, rect.top, w, rect.height);
        ctx.strokeStyle = dark ? "rgba(52,211,153,0.55)" : "rgba(5,150,105,0.50)";
        ctx.lineWidth = 1;
        ctx.strokeRect(0.5, rect.top + 0.5, Math.max(1, w - 1), Math.max(1, rect.height - 1));
    }, [stats, lineCount, geo, dark, matchRowSet, diagTree]);

    // ── CLICK + DRAG → scroll (pointer capture keeps the drag steering
    //    even outside the rail's box). A TAP near a diagnostic mark (a
    //    press-release under the 5px move threshold) ALSO opens the
    //    mark's popover with the message + jumps the viewport to the
    //    exact line — clicking a band navigates, it does not guess.
    const downPosRef = React.useRef<{ x: number; y: number } | null>(null);
    const scrollToClientY = (clientY: number) => {
        const canvas = canvasRef.current;
        const el = scrollRef.current;
        if (!canvas || !el) return;
        const rect = canvas.getBoundingClientRect();
        if (rect.height <= 0) return;
        const ratio = Math.min(1, Math.max(0, (clientY - rect.top) / rect.height));
        const target = minimapScrollTargetForRatio(ratio, el);
        if (target !== el.scrollTop) el.scrollTop = target;
    };
    const onPointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
        e.preventDefault();
        try {
            e.currentTarget.setPointerCapture(e.pointerId);
        } catch { /* detached — ignore */
        }
        draggingRef.current = true;
        // The tap origin — pointer UP compares against it to separate a
        // diagnostic TAP from a scroll DRAG.
        const rect = e.currentTarget.getBoundingClientRect();
        downPosRef.current = {x: e.clientX - rect.left, y: e.clientY - rect.top};
        scrollToClientY(e.clientY);
    };
    const onPointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
        if (!draggingRef.current) return;
        scrollToClientY(e.clientY);
    };
    const endDrag = (e: React.PointerEvent<HTMLCanvasElement>) => {
        draggingRef.current = false;
        try {
            e.currentTarget.releasePointerCapture(e.pointerId);
        } catch { /* not captured — ignore */
        }
        // TAP DETECTION — a press-release under the move threshold near
        // a painted mark opens the popover; any other release closes it.
        const down = downPosRef.current;
        downPosRef.current = null;
        const canvas = canvasRef.current;
        if (!down || !canvas) {
            setDiagPopover(null);
            return;
        }
        const rect = canvas.getBoundingClientRect();
        const movedPx = Math.hypot(e.clientX - rect.left - down.x, e.clientY - rect.top - down.y);
        if (movedPx > 5) {
            setDiagPopover(null);
            return;
        }
        // The nearest painted mark within the 6px tap radius — the same
        // minimapLineY mapping the paint pass used.
        const railH = rect.height;
        let hit: MinimapDiagnosticDetail | null = null;
        let hitY = 0;
        for (const mark of diagMarks.marks) {
            // mark.line is the 0-BASED index (minimapDiagnosticMarks
            // subtracts 1 from the squiggles' 1-based lines) — map back to
            // the 1-based line for the details lookup.
            const markY = minimapLineY(mark.line, lineCount, railH);
            if (Math.abs(markY - down.y) <= 6 && diagDetailMap.has(mark.line + 1)) {
                hit = diagDetailMap.get(mark.line + 1) ?? null;
                hitY = markY;
                break;
            }
        }
        if (hit) {
            setDiagPopover({x: down.x, y: hitY, detail: hit});
            // Jump the viewport to the EXACT line (centered) — the tap
            // navigates to the diagnostic, not merely near it.
            const el = scrollRef.current;
            if (el && lineCount > 0) {
                const ratio = Math.min(1, Math.max(0, hit.line / lineCount));
                const target = minimapScrollTargetForRatio(ratio, el);
                if (target !== el.scrollTop) el.scrollTop = target;
            }
        } else {
            setDiagPopover(null);
        }
    };
    // Escape closes the popover — the keyboard user's exit path.
    React.useEffect(() => {
        if (!diagPopover) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") setDiagPopover(null);
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [diagPopover]);

    if (!withinCap) {
        return (
            <div
                aria-hidden="true"
                title={`Minimap is off for this file — ${lineCount.toLocaleString()} lines is past the ${MINIMAP_MAX_LINES.toLocaleString()}-line cap`}
                className="hidden md:flex w-16 shrink-0 select-none flex-col items-center gap-1 border-l bg-muted/20 px-1 pt-2"
            >
                <p className="text-[9px] leading-tight text-muted-foreground/70">minimap off</p>
                <p className="text-[8px] leading-tight text-muted-foreground/50">
                    {lineCount.toLocaleString()} lines
                </p>
            </div>
        );
    }
    if (!scrollableNow) return null;
    // A11y: the rail duplicates the scroll container's OWN scrolling
    // affordance, so it is aria-hidden; keyboard + screen-reader users
    // keep the native scrollbar. EXCEPTION: when diagnostic marks are
    // painted, the rail carries real information (which lines carry
    // errors / warnings) — it becomes a labeled image instead.
    const markCount = diagMarks.marks.length;
    const cappedMore = diagMarks.capped;
    return (
        <div
            aria-hidden={markCount > 0 ? undefined : "true"}
            role={markCount > 0 ? "img" : undefined}
            aria-label={markCount > 0 ? "minimap with error and warning marks" : undefined}
            title={`Editor minimap — click or drag to scroll the file${cappedMore > 0 ? ` · +${cappedMore.toLocaleString()} more diagnostic marks` : ""}${diagDetailMap.size > 0 ? " · tap a red or amber mark to jump to its line and read its message" : ""}`}
            className="relative hidden md:flex w-16 shrink-0 border-l bg-muted/10"
        >
            <canvas
                ref={canvasRef}
                className="block h-full w-full cursor-pointer touch-none"
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
            />
            {/* The tap-a-diagnostic popover — anchored at the tapped mark, inside the rail (left-anchored so the 64px rail never clips it). */}
            {diagPopover && (
                <div
                    role="status"
                    aria-label={`Diagnostic on line ${diagPopover.detail.line}: ${diagPopover.detail.message}`}
                    className="absolute right-2 z-50 w-64 max-w-[70vw] rounded-md border bg-popover p-2 text-popover-foreground shadow-lg"
                    style={{top: Math.max(2, diagPopover.y)}}
                    onPointerDown={(e) => e.stopPropagation()}
                >
                    <div className="flex items-center gap-1.5">
                        <span className={"shrink-0 rounded px-1 py-px font-mono text-[9px] font-semibold " + (diagPopover.detail.severity === "error" ? "bg-red-500/15 text-red-600 dark:text-red-400" : "bg-amber-500/15 text-amber-600 dark:text-amber-400")}>
                            {diagPopover.detail.severity === "error" ? "error" : "warning"}
                        </span>
                        <span className="min-w-0 flex-1 truncate font-mono text-[10px] text-muted-foreground">line {diagPopover.detail.line}</span>
                        <button
                            type="button"
                            aria-label="Close the minimap diagnostic popover"
                            onClick={() => setDiagPopover(null)}
                            className="shrink-0 rounded text-muted-foreground hover:bg-muted hover:text-foreground"
                        >
                            <span aria-hidden="true" className="block px-0.5 text-xs leading-none">×</span>
                        </button>
                    </div>
                    <p className="mt-1 text-[11px] leading-snug">{diagPopover.detail.message}</p>
                </div>
            )}
        </div>
    );
}
