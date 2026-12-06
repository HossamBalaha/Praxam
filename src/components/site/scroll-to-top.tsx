"use client";

import * as React from "react";
import {ArrowUp} from "lucide-react";
import {cn} from "@/lib/utils";

/**
 * ScrollToTop — the marketing site's back-to-top affordance (audit item
 * I3: every long page — the tour, the feature pages, the accessibility
 * statement — must offer a one-click way back to the top).
 *
 * Behavior contract (project UI protocol II.4):
 *   • it appears ONLY after the MAIN page scrolls past 300px — the
 *     single feed is a window-level "scroll" listener (passive), so
 *     scrolls inside child panes and carousels never reach it;
 *   • the listener is trailing-debounced (~150ms) so a scroll storm
 *     costs one state check, not one re-render per frame;
 *   • the click smooth-scrolls to the top, falling back to an instant
 *     jump when the OS prefers-reduced-motion setting asks for stillness.
 */

/** The window scroll depth (px) past which the button shows. */
const SHOW_AFTER_PX = 300;
/** The trailing-debounce delay (ms) applied to the scroll listener. */
const SCROLL_DEBOUNCE_MS = 150;

export function ScrollToTop() {
    // Whether the page is currently deep enough to show the button.
    const [visible, setVisible] = React.useState(false);
    // The pending debounce timer id (null when idle).
    const timerRef = React.useRef<number | null>(null);

    // Watch the WINDOW scroll only — element scrolls (inner panes, the
    // IDE's virtualized lists) never fire here, so the button tracks
    // the main page depth alone.
    React.useEffect(() => {
        const readDepth = () => {
            // scrollY covers every modern browser; documentElement.scrollTop is the legacy fallback.
            const depth = window.scrollY || document.documentElement.scrollTop;
            setVisible(depth > SHOW_AFTER_PX);
        };
        const onScroll = () => {
            // Trailing debounce: reset the clock while the storm continues, read once it settles.
            if (timerRef.current !== null) {
                window.clearTimeout(timerRef.current);
            }
            timerRef.current = window.setTimeout(readDepth, SCROLL_DEBOUNCE_MS);
        };
        window.addEventListener("scroll", onScroll, {passive: true});
        // Read once on mount so a restored scroll position still shows the button.
        readDepth();
        return () => {
            window.removeEventListener("scroll", onScroll);
            if (timerRef.current !== null) {
                window.clearTimeout(timerRef.current);
            }
        };
    }, []);

    // Smooth-scroll home, honoring the OS reduced-motion preference.
    const handleClick = () => {
        const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
        window.scrollTo({top: 0, behavior: reduceMotion ? "auto" : "smooth"});
    };

    return (
        <button
            type="button"
            onClick={handleClick}
            aria-label="Scroll back to top"
            className={cn(
                // Fixed in the corner: 16px clear of the viewport edges, above
                // the content (z-40) but below every dialog/toast layer.
                "fixed bottom-4 right-4 z-40 flex size-10 items-center justify-center rounded-full border border-border/70 bg-card text-foreground shadow-md",
                // A visible focus ring for keyboard users.
                "outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background",
                // Enter/exit transition (opacity + translate), applied only
                // when motion is safe; hidden also pulls the button out of
                // the tab order and the accessibility tree.
                "motion-safe:transition-[opacity,translate,visibility] motion-safe:duration-200",
                visible
                    ? "visible pointer-events-auto opacity-100 motion-safe:translate-y-0"
                    : "invisible pointer-events-none opacity-0 motion-safe:translate-y-2"
            )}
        >
            <ArrowUp className="size-4" aria-hidden="true"/>
        </button>
    );
}
