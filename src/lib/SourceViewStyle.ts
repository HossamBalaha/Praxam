/**
 * SourceViewStyle — the shared style objects for the FileViewer's
 * grammar-kind SOURCE views (the raw text twin every code kind
 * renders, the Markdown Source view, and the HTML Source / Split
 * panes).
 *
 * Extracted from components/file-viewer.tsx (the mode-switch
 * round pushed that file over the 8,500-line lint ceiling) — and the
 * extraction itself de-duplicates four hand-rolled copies of the same
 * customStyle / lineNumberStyle pair that the worker-backed render
 * (WorkerOrPlainHighlightBlock) and its main-thread
 * SyntaxHighlighter fallback must stay pixel-identical on.
 *
 * Pure — no DOM, no React runtime import — only the CSSProperties
 * TYPE. The returned objects are plain React inline styles:
 *   ▸ customStyle — the outer <pre> style (margin / background /
 *     font size / optional line height + letter spacing / padding /
 *     mono font family). `allAroundPadding` selects the no-gutter
 *     "0.75rem" padding (the HTML Split pane); the default is the
 *     gutter-side "0.75rem 0.75rem 0.75rem 0" every line-numbered
 *     source view uses.
 *   ▸ lineNumberStyle — the fancy line-number gutter chip (digit-aware
 *     minWidth, hairline border, muted background, right-aligned,
 *     unselectable). Omitted digits leave it empty (panes without a
 *     gutter pass no digits and the renderer ignores it).
 */
import type {CSSProperties} from "react";

/** The shape both the worker block and the SyntaxHighlighter accept. */
export interface SourceViewStylePair {
    customStyle: CSSProperties;
    lineNumberStyle: CSSProperties;
}

/** The mono stack every source view renders in. */
const MONO_FONT_FAMILY = "var(--font-jb-mono), monospace";

/**
 * Build the customStyle / lineNumberStyle pair for one source view.
 * Every field mirrors the exact values the four view sites shipped
 * before the extraction, so the worker-backed render and the
 * main-thread fallback stay pixel-identical to the pre-extraction
 * output.
 */
export function BuildSourceViewStyles(opts: {
    /** Digits of the file's last line number — sizes the gutter chip's
     *  em width. Omit for views without a line-number gutter. */
    digits?: number;
    /** The per-kind zoom scale (font size = 13 × zoom px). */
    zoom: number;
    /** The unitless line-height setting — omit to keep the <pre>'s own
     *  default (the Markdown / HTML panes never set it). */
    lineHeight?: number;
    /** Optional letter spacing in px — 0 / undefined omits it. */
    letterSpacing?: number;
    /** Dark-mode flag for the gutter's hairline + muted background. */
    isDark: boolean;
    /** The selected code theme's background color. */
    codeBg: string;
    /** True for the no-gutter all-around "0.75rem" padding (the HTML
     *  Split pane); false (default) for the gutter-side padding. */
    allAroundPadding?: boolean;
}): SourceViewStylePair {
    // Assemble the outer <pre> style — the exact pre-extraction shape.
    const customStyle: CSSProperties = {
        margin: 0,
        background: opts.codeBg,
        fontSize: `${13 * opts.zoom}px`,
        ...(opts.lineHeight !== undefined ? {lineHeight: String(opts.lineHeight)} : null),
        ...(opts.letterSpacing ? {letterSpacing: `${opts.letterSpacing}px`} : null),
        padding: opts.allAroundPadding ? "0.75rem" : "0.75rem 0.75rem 0.75rem 0",
        fontFamily: MONO_FONT_FAMILY,
    };
    // Assemble the gutter chip style — only when a gutter renders.
    const lineNumberStyle: CSSProperties =
        opts.digits === undefined
            ? {}
            : {
                minWidth: `${opts.digits + 1.5}em`,
                paddingLeft: "0.5em",
                paddingRight: "0.75em",
                borderRight: `1px solid ${opts.isDark ? "#3e4451" : "#e5e7eb"}`,
                marginRight: "0.75em",
                background: opts.isDark ? "#21252b" : "#f3f4f6",
                color: opts.isDark ? "#4b5563" : "#9ca3af",
                userSelect: "none",
                textAlign: "right",
            };
    // Return the pair both render paths consume unchanged.
    return {customStyle, lineNumberStyle};
}
