"use client";

import * as React from "react";
import {DialogContent} from "@/components/ui/dialog";
import {cn} from "@/lib/utils";
import {loadSettings, saveSettings} from "@/lib/settings";

/**
 * ResizableDialogContent — a DialogContent the user can drag to any
 * size by its right edge, bottom edge, or bottom-right corner grip
 *.
 *
 * ▸ The size is applied as inline width/height (capped by 94vw /
 * 88dvh), so it composes with the content's own scroll containers;
 * callers must NOT pass sm:max-w-* / max-h-[…vh] classes (they
 * would cap below the dragged size) — the wrapper is the size
 * authority.
 * ▸ First open FITS THE SCREEN: defaultW/defaultH are reference sizes
 * for a 1600×900 design viewport, scaled live by fitDialogSize — a
 * dialog designed 1280px wide opens at 80% of the screen's width
 * whatever the screen (shrinks on a 1366×768 laptop, grows on a
 * 2560×1440 monitor); nothing is fixed-px.
 * ▸ Persisted per dialog id at praxam.modalSize.<id> — a stored user
 * drag is the user's explicit choice and wins over the fitted
 * default on reopen (autoHeight dialogs never store a size).
 * ▸ autoHeight dialogs open content-driven EVERY time (capped 88dvh)
 * and never persist a size — the first height drag fixes the size
 * for the rest of that open session only, so the next open is auto
 * again (no dead space below a short table).
 * ▸ The three grips use pointer capture, so the drag survives
 * leaving the handle; keyboard users get the same result via the
 * dialog's natural focus order (the grips are decorative extras on
 * top of a fully usable dialog).
 *
 * RESIZE MODE:
 * ▸ Free (default) — the edges move independently (the classic
 * behavior): "e" changes width only, "s" height only, "se" both.
 * ▸ Ratio — every drag grows width AND height together, keeping the
 * dialog's current aspect ratio: dragging the right edge widens and
 * the height follows proportionally (same for the bottom edge); the
 * corner grip applies one scale factor to both. Select between the
 * two in Settings → Editor → "Modal resizing" (searchable as
 * "resizing"/"resize"), OR flip it live from THIS dialog's corner
 * chip (⤡ Free ⇄ Ratio) — the choice persists and every open
 * resizable dialog follows it (praxam:settings-saved event).
 *
 * PINNED GRIPS: the grips used to sit inside the dialog's
 * own `overflow-y-auto` scroll box — with tall scrolling content
 * (Transform Pipeline, workbenches) the bottom-edge and corner grips
 * scrolled away with the content, so the dialog could only be resized
 * where the content happened to be visible. The dialog is now a flex
 * column with an INNER scroll region; the grips are siblings of that
 * region, pinned to the visible box at all times — every edge grip
 * is grabbable no matter how far the content is scrolled.
 */
export interface ResizableDialogContentProps
    extends React.ComponentProps<typeof DialogContent> {
    /** Persistence id — the size is stored at praxam.modalSize.<id>. */
    id: string;
    /** First-open width in px, expressed against the 1600×900
     *  reference viewport and fitted to the live screen at mount
     *  (fitDialogSize); a stored user drag still wins on reopen. */
    defaultW?: number;
    /** First-open height in px against the 900px-tall reference
     *  viewport. Values ≥ 9000 mean "fit 88% of the viewport height"
     *  (resolved at mount); autoHeight dialogs never open at a fixed
     *  height at all. */
    defaultH?: number;
    /** Smallest draggable width. */
    minW?: number;
    /** Smallest draggable height. */
    minH?: number;
    /** Content-driven height on EVERY open: the dialog grows with its
     *  content (capped at 88dvh) instead of opening at a fixed height —
     *  no dead space below a short table, even when a size was dragged
     *  in an earlier session. The first height drag switches to a fixed
     *  size for the REST of this open session only; nothing is ever
     *  persisted, so the next open is auto again. */
    autoHeight?: boolean;
}

const SIZE_PREFIX = "praxam.modalSize";

/** Clamp a number between two bounds; when the bounds invert (a
 *  viewport narrower than minW) the LOWER bound wins so the drag
 *  minimum is always honored and the CSS min(…px, 94vw) caps the
 *  rendered box instead. */
function clampNumber(value: number, lower: number, upper: number): number {
    return Math.max(lower, Math.min(upper, value));
}

/** Reference design width every defaultW is expressed against. */
const REFERENCE_VIEWPORT_WIDTH = 1600;
/** Reference design height every defaultH is expressed against. */
const REFERENCE_VIEWPORT_HEIGHT = 900;
/** defaultH values at or above this mean "fit 88% of the viewport". */
const FIT_VIEWPORT_HEIGHT_THRESHOLD = 9000;
/** Largest share of the viewport width a fitted dialog may occupy. */
const MAX_WIDTH_SHARE = 0.94;
/** Largest share of the viewport height a fitted dialog may occupy. */
const MAX_HEIGHT_SHARE = 0.88;

/** Scale a first-open default (expressed against the 1600×900
 *  reference viewport) to the live screen — "auto fit the width and
 *  height according to the screen; don't make them fixed": a dialog
 *  designed 1280px wide opens at 80% of the screen's width whatever
 *  the screen, a 520px-tall one at ~58% of its height, never below
 *  the drag minimums and never above 94vw / 88dvh. Pure so the test
 *  suite can prove the math; the component calls it once at mount. */
export function fitDialogSize(
    viewportW: number,
    viewportH: number,
    defaultW: number,
    defaultH: number,
    minW: number,
    minH: number
): { w: number; h: number } {
    // Width — the design ratio (defaultW ÷ 1600) is clamped to a sane
    // 40%–94% band, applied to the live width, then floored/capped.
    const widthRatio = clampNumber(defaultW / REFERENCE_VIEWPORT_WIDTH, 0.40, MAX_WIDTH_SHARE);
    const w = Math.round(clampNumber(viewportW * widthRatio, minW, viewportW * MAX_WIDTH_SHARE));
    // Height — ≥ 9000 means "fit 88% of the viewport"; anything else is
    // scaled like the width, against the 900px-tall reference in a
    // 40%–88% band.
    const h = defaultH >= FIT_VIEWPORT_HEIGHT_THRESHOLD
        ? Math.round(viewportH * MAX_HEIGHT_SHARE)
        : Math.round(clampNumber(
            viewportH * clampNumber(defaultH / REFERENCE_VIEWPORT_HEIGHT, 0.40, MAX_HEIGHT_SHARE),
            minH,
            viewportH * MAX_HEIGHT_SHARE
        ));
    return {w, h};
}

/** Read the user's stored drag size for a dialog id, or null when
 *  absent/corrupt — never falls back to defaults; the caller decides
 *  whether a stored size (or the fitted default) applies. */
function loadStoredSize(id: string): { w: number; h: number } | null {
    if (typeof window === "undefined") return null;
    try {
        const raw = window.localStorage.getItem(`${SIZE_PREFIX}.${id}`);
        if (!raw) return null;
        const p = JSON.parse(raw) as { w?: number; h?: number };
        if (Number.isFinite(p.w) && Number.isFinite(p.h) && (p.w ?? 0) >= 320 && (p.h ?? 0) >= 240) {
            return {w: p.w as number, h: p.h as number};
        }
    } catch {
        /* corrupted — fall through */
    }
    return null;
}

type DragMode = "e" | "s" | "se";

export function ResizableDialogContent({
                                           id,
                                           defaultW = 720,
                                           defaultH = 520,
                                           minW = 480,
                                           minH = 360,
                                           autoHeight = false,
                                           className,
                                           style,
                                           children,
                                           ...rest
                                       }: ResizableDialogContentProps) {
    /* AUTO-HEIGHT mode — active on EVERY open of an autoHeight dialog,
     * regardless of any stored size (the component mounts fresh per
     * open because Radix unmounts the content); while active the
     * dialog's height follows its content, capped at 88dvh. */
    const [autoSizeMode, setAutoSizeMode] = React.useState(() => autoHeight);
    /* First-open size — a STORED drag wins for free dialogs (the user's
     * explicit choice, per the header note); with no stored size the
     * defaults are fitted to the live viewport by fitDialogSize. SSR
     * has no viewport to fit against, so the raw defaults carry (the
     * CSS min() caps them at 94vw / 88dvh). */
    const [size, setSize] = React.useState<{ w: number; h: number }>(() => {
        if (typeof window === "undefined") return {w: defaultW, h: defaultH};
        const stored = autoHeight ? null : loadStoredSize(id);
        if (stored) return stored;
        return fitDialogSize(window.innerWidth, window.innerHeight, defaultW, defaultH, minW, minH);
    });
    /** Free vs ratio resizing — Settings → Editor → Modal resizing, or
     *  the corner chip on this dialog. */
    const [ratioMode, setRatioMode] = React.useState(false);
    /** True once the user actually dragged a grip THIS session — only
     *  a user-chosen size is ever persisted; the fitted opening size is
     *  recomputed per screen and never frozen into storage. */
    const [hasUserResized, setHasUserResized] = React.useState(false);
    React.useEffect(() => {
        const read = () => setRatioMode(loadSettings().modalResizeMode === "ratio");
        read();
        window.addEventListener("praxam:settings-saved", read);
        return () => window.removeEventListener("praxam:settings-saved", read);
    }, []);

    React.useEffect(() => {
        // Only a size the user CHOSE by dragging is persisted — the
        // fitted/screen-derived opening size never is, so changing
        // screens re-fits instead of replaying a stale fixed size;
        // autoHeight dialogs never persist at all, and free dialogs
        // skip persisting while in auto mode (implicit size).
        if (autoHeight || autoSizeMode || !hasUserResized) return;
        try {
            window.localStorage.setItem(`${SIZE_PREFIX}.${id}`, JSON.stringify(size));
        } catch {
            /* private mode */
        }
    }, [id, size, autoHeight, autoSizeMode, hasUserResized]);

    React.useEffect(() => {
        // Purge any legacy stored size for autoHeight dialogs — nothing
        // stored may ever beat the fresh content-driven open.
        if (!autoHeight) return;
        try {
            window.localStorage.removeItem(`${SIZE_PREFIX}.${id}`);
        } catch {
            /* private mode */
        }
    }, [autoHeight, id]);

    /** Flip Free ⇄ Ratio from the dialog itself — persists into the
     *  settings store and broadcasts so every other resizable dialog
     *  switches too. */
    const toggleResizeMode = React.useCallback(() => {
        const next = ratioMode ? "free" : "ratio";
        const settings = loadSettings();
        settings.modalResizeMode = next;
        saveSettings(settings);
        setRatioMode(next === "ratio");
        try {
            window.dispatchEvent(new CustomEvent("praxam:settings-saved"));
        } catch {
            /* older browsers */
        }
    }, [ratioMode]);

    const dragMode = React.useRef<DragMode | null>(null);
    const dragStart = React.useRef<{ x: number; y: number; w: number; h: number } | null>(null);

    const onPointerDown = (mode: DragMode) => (e: React.PointerEvent) => {
        e.preventDefault();
        e.stopPropagation();
        dragMode.current = mode;
        // Leaving auto-height: seed the drag from the dialog's CURRENT
        // rendered box so the first drag starts where the user grabs it
        // (the state size still holds the unused opening size until now).
        let startW = size.w;
        let startH = size.h;
        if (autoSizeMode) {
            const dialogEl = (e.currentTarget as HTMLElement).parentElement;
            if (dialogEl instanceof HTMLElement) {
                const rect = dialogEl.getBoundingClientRect();
                startW = Math.round(rect.width);
                startH = Math.round(rect.height);
                setSize({w: startW, h: startH});
            }
            setAutoSizeMode(false);
        }
        dragStart.current = {x: e.clientX, y: e.clientY, w: startW, h: startH};
        try {
            (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
        } catch {
            /* capture unsupported */
        }
    };

    const onPointerMove = (e: React.PointerEvent) => {
        const mode = dragMode.current;
        const start = dragStart.current;
        if (!mode || !start) return;
        // A live grip drag (pointer captured in onPointerDown) is a user
        // resize choice — mark the session persistable from here on.
        setHasUserResized(true);
        const maxW = Math.max(minW, Math.round(window.innerWidth * 0.94));
        const maxH = Math.max(minH, Math.round(window.innerHeight * 0.88));
        const dx = e.clientX - start.x;
        const dy = e.clientY - start.y;
        if (!ratioMode) {
            // FREE — edges independent (the classic behavior).
            const w = Math.max(minW, Math.min(maxW, start.w + dx));
            const h = Math.max(minH, Math.min(maxH, start.h + dy));
            setSize((prev) =>
                mode === "e" ? {...prev, w} : mode === "s" ? {...prev, h} : {w, h}
            );
            return;
        }
        // RATIO — width AND height grow together, preserving the dialog's
        // aspect ratio. The drag axis with the larger projection drives the
        // scale factor; the min/max clamps use the box's own ratio so the
        // clamped result still keeps its shape.
        const ratio = start.w / start.h || 1;
        let scale: number;
        if (mode === "se") {
            // Corner: the diagonal's dominant axis decides.
            scale = Math.abs(dx) > Math.abs(dy) ? (start.w + dx) / start.w : (start.h + dy) / start.h;
        } else if (mode === "e") {
            scale = (start.w + dx) / start.w;
        } else {
            scale = (start.h + dy) / start.h;
        }
        if (!Number.isFinite(scale) || scale <= 0) return;
        let w = start.w * scale;
        let h = start.h * scale;
        // Clamp to the viewport box while keeping the ratio (shrink toward
        // the binding edge's cap, then re-derive the other side).
        if (w > maxW) {
            w = maxW;
            h = w / ratio;
        }
        if (h > maxH) {
            h = maxH;
            w = h * ratio;
        }
        // Floor at the minimums — keep the shape by lifting BOTH sides.
        if (w < minW || h < minH) {
            const lift = Math.max(minW / w, minH / h);
            w = Math.min(maxW, w * lift);
            h = Math.min(maxH, h * lift);
        }
        w = Math.round(w);
        h = Math.round(h);
        setSize((prev) => (w !== prev.w || h !== prev.h ? {w, h} : prev));
    };

    const onPointerUp = (e: React.PointerEvent) => {
        dragMode.current = null;
        dragStart.current = null;
        try {
            (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId);
        } catch {
            /* not captured */
        }
    };

    return (
        <DialogContent
            /* the base DialogContent carries
      `sm:max-w-lg max-h-[calc(100dvh-2rem)] w-full max-w-[calc(100%-2rem)]`,
      and CSS max-width/max-height CLAMP the inline width/height this
      wrapper sets — so every resizable dialog was hard-capped at
      512px wide no matter what the user dragged or the default
      asked for (the height still moved). Cancelling the caps here
      (plain classes — no !important needed once twMerge drops the
      base's conflicting utilities) hands sizing authority to the
      inline style below. */
            className={cn(
                "sm:max-w-none max-h-none max-w-none flex flex-col overflow-hidden",
                className
            )}
            style={{
                width: `min(${Math.round(size.w)}px, 94vw)`,
                // AUTO-HEIGHT: content-driven height capped at 88dvh — no
                // fixed height and no dead space below short content.
                ...(autoSizeMode
                    ? {height: "auto", maxHeight: "88dvh"}
                    : {height: `min(${Math.round(size.h)}px, 88dvh)`}),
                ...style,
            }}
            {...rest}
        >
            {/* Inner scroll region — the children keep flex-column layout
          (header / body / footer stack) while anything taller than the
          dialog scrolls HERE, so the grips below stay pinned to the
          visible box (see the PINNED GRIPS note above). */}
            <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
                {children}
            </div>
            {/* right edge — width only (free) or width-driven ratio scale */}
            <div
                role="separator"
                aria-label={ratioMode ? "Resize width and height in ratio" : "Resize width"}
                onPointerDown={onPointerDown("e")}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                className={cn(
                    "absolute top-3 bottom-5 right-0 w-1.5 cursor-ew-resize touch-none z-[60]",
                    "bg-transparent hover:bg-emerald-500/50 focus-visible:bg-emerald-500/60 transition-colors"
                )}
            />
            {/* bottom edge — height only (free) or height-driven ratio scale */}
            <div
                role="separator"
                aria-label={ratioMode ? "Resize height and width in ratio" : "Resize height"}
                onPointerDown={onPointerDown("s")}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                className={cn(
                    "absolute left-3 right-5 bottom-0 h-1.5 cursor-ns-resize touch-none z-[60]",
                    "bg-transparent hover:bg-emerald-500/50 focus-visible:bg-emerald-500/60 transition-colors"
                )}
            />
            {/* bottom-right corner — both (free) or one scale factor (ratio) */}
            <div
                role="separator"
                aria-label={ratioMode ? "Resize width and height in ratio" : "Resize width and height"}
                title={ratioMode ? "Drag to resize — keeps the dialog's aspect ratio (Settings → Editor → Modal resizing)" : "Drag to resize (free) — switch to Ratio mode in Settings → Editor → Modal resizing"}
                onPointerDown={onPointerDown("se")}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={onPointerUp}
                className={cn(
                    "absolute bottom-0 right-0 size-4 touch-none z-[61]",
                    ratioMode ? "cursor-alias" : "cursor-nwse-resize"
                )}
            >
                <svg viewBox="0 0 16 16" className="size-4 text-muted-foreground/70" aria-hidden="true">
                    <path d="M14 6 6 14M14 10l-4 4M14 12l-2 2" stroke="currentColor" strokeWidth="1.5"
                          strokeLinecap="round" fill="none"/>
                </svg>
            </div>
            {/* Free ⇄ Ratio quick toggle — pinned at the dialog's bottom-right,
          just left of the corner grip, lifted a touch above the bottom
          edge (top margin) so it never hugs the frame. Clicking flips the
          app-wide modal resize mode (persisted; every resizable dialog
          follows). */}
            <button
                type="button"
                onClick={toggleResizeMode}
                aria-pressed={ratioMode}
                title={
                    ratioMode
                        ? "Ratio resizing is ON — drags grow width AND height together. Click for Free (independent edges). Also in Settings → Editor → Modal resizing."
                        : "Free resizing is ON — edges move independently. Click for Ratio (proportional growth). Also in Settings → Editor → Modal resizing."
                }
                className="absolute bottom-1.5 right-5 z-[62] rounded border border-border/70 bg-muted/60 px-1 py-px text-[9px] font-semibold leading-tight text-muted-foreground opacity-80 transition-opacity hover:opacity-100 hover:bg-muted focus-visible:opacity-100"
            >
                {ratioMode ? "1:1 ratio" : "free"}
            </button>
        </DialogContent>
    );
}
