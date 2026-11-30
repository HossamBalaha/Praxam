"use client";

/**
 * CodeViewSurface — the shared VIEW-mode overlay host (extracted from
 * components/file-viewer.tsx in the mode-switch round, which
 * pushed that file over the 500 KB Babel deoptimization threshold and
 * the 8,500-line lint ceiling). The component and its contract are
 * UNCHANGED — only its home moved; see the original doc block below.
 */

import * as React from "react";
import {SpellWordSpan} from "@/lib/spell-marks";
import {pixelXOfColumn, visualPositionOf, wrapColumnCount, wrappedRowCount} from "@/lib/editor-geometry";

/* ──────────────────────────────────────────────────────────────────
 * CodeViewSurface — the shared VIEW-mode overlay host.
 *
 * Wraps one syntax-highlighted <pre> (the rawText twin every code
 * kind renders, the Markdown Source view, the HTML source pane) and
 * draws TWO absolutely-positioned layers OVER the colors — never
 * replacing them (the old marked-twin swap made grammar kinds look
 * uncolored, so their zigzags only ever lived in edit mode):
 *
 *   1. the COLUMN RULER — the same guide the Python editor draws
 *      (Settings → Editor → Column ruler), now visible for every
 *      code file ("if codes are using the vertical ruler like
 *      python, why not displayed?");
 *   2. the SPELL ZIGZAGS — every misspelled word from /api/spell
 *      re-rendered as a transparent-text chip with the .spell-miss
 *      wavy underline at its exact (line, col), clickable for the
 *      add-to-dictionary / copy / dismiss popover — view-mode parity
 *      with the edit-mode textarea overlay.
 *
 * Both layers position from MEASURED DOM metrics (the highlighted
 * <pre>'s computed font/line-height/padding + the gutter width from
 * the first line-number span), so they follow zoom + letter spacing
 * without formulas drifting. Line/col math is only valid while lines
 * don't wrap — wrap=true suspends both layers (the marks would land
 * on the wrong row).
 * ────────────────────────────────────────────────────────────────── */

interface ViewMetrics {
    /** px from the pre's left edge to where the CODE TEXT starts (gutter). */
    codeLeft: number;
    /** px from the pre's top edge to the first line box. */
    codeTop: number;
    /** one line box height in px. */
    lineH: number;
    /** one monospace glyph advance in px. */
    charW: number;
    /** the pre's computed font-size — the overlay chips must render
     *  their words at the SAME size + family or the wavy underline
     *  covers only part of the misspelled word (default-font glyphs are
     *  narrower than the code mono font). */
    fontSize: string;
}

export function CodeViewSurface({
                             children,
                             rulerColumn = 0,
                             rulerLineWidth = 1,
                             isDark,
                             spellIssues,
                             onIgnoreSpell,
                             onReplaceSpell,
                             onReplaceSpellOnce,
                             wrap = false,
                             /** The exact source text the <pre> renders — the chip row math
                              *  splits IT into wrap segments. Empty string is
                              *  tolerated (segment math falls back to one row per line). */
                             text = "",
                             /** re-measure whenever the rendered code changes shape. */
                             metricsKey,
                             /** Fill-below-last-line: when a
                              * background color is provided, the surface stretches to the
                              * scrollport's full height (minHeight 100%) and paints it — the
                              * code color continues past the last line instead of cutting off
                              * to the card color. Omitted (undefined) keeps the old
                              * content-height behavior. */
                             fillBg,
                         }: {
    children: React.ReactNode;
    rulerColumn?: number;
    rulerLineWidth?: number;
    isDark: boolean;
    spellIssues: Array<{ word: string; line: number; col: number }>;
    onIgnoreSpell: (word: string) => void;
    wrap?: boolean;
    text?: string;
    metricsKey: string;
    fillBg?: string;
    /** Replace-in-place for the spell popover's suggestion rows — swaps
     *  every occurrence of the misspelled word in the viewed buffer and
     *  saves. Omitted → the Replace button stays hidden in the popover. */
    onReplaceSpell?: (word: string, suggestion: string) => void;
    /** Replace-once — swaps ONLY the clicked occurrence (at its
     *  1-based line/col). Omitted → the popover's third button stays
     *  hidden. */
    onReplaceSpellOnce?: (word: string, suggestion: string, line: number, col: number) => void;
}): React.ReactElement {
    const hostRef = React.useRef<HTMLDivElement | null>(null);
    const probeRef = React.useRef<HTMLSpanElement | null>(null);
    const [m, setM] = React.useState<ViewMetrics | null>(null);
    // Effective tab size + wrap column of the rendered <pre> (plans
    // 1e/1f) — measured in the same layout effect as the base metrics.
    const [viewTabSize, setViewTabSize] = React.useState(8);
    const [viewWrapCols, setViewWrapCols] = React.useState<number>(Infinity);

    // The shared measurement body — runs now and (via the mutation
    // observer below) again the moment a late-mounting <pre> or gutter
    // chip appears, so the overlays never keep a stale metric set.
    const measure = (): boolean => {
        const host = hostRef.current;
        if (!host) return false;
        const pre = host.querySelector("pre");
        if (!pre) return false;
        const cs = window.getComputedStyle(pre);
        const fs = parseFloat(cs.fontSize) || 13;
        const lineH = parseFloat(cs.lineHeight) || fs * 1.5;
        const codeTop = parseFloat(cs.paddingTop) || 0;
        // Where the code TEXT starts: the right edge of the line-number
        // gutter chip plus its margin-right. zigzag-alignment
        // fix: BOTH render pipelines (the worker rows and the
        // main-thread SyntaxHighlighter rows) wrap every line in a
        // <span> whose FIRST CHILD is the gutter chip, so the previous
        // codeEl.firstElementChild + pure-number test actually matched
        // the ROW span (its text is "1" + the line's code — never a
        // pure number) — the gutter was NEVER detected, codeLeft fell
        // back to the pre's paddingLeft (0 in every source view), and
        // each spell zigzag / ruler column rendered the full gutter
        // width (~55 px) LEFT of the real glyphs (the "zigzags
        // misaligned with the words in view mode for css / toml / …"
        // report). The chip is now located by its CLASS — .linenumber /
        // .react-syntax-highlighter-line-number, the exact classes BOTH
        // pipelines paint — with the pure-number firstElementChild kept
        // as a secondary path, and the pre's own left padding when
        // neither applies (gutterless panes like the HTML split view).
        let codeLeft = parseFloat(cs.paddingLeft) || 0;
        const gutterChip = pre.querySelector(
            ".linenumber, .react-syntax-highlighter-line-number"
        ) as HTMLElement | null;
        let gutterMeasured = false;
        if (gutterChip) {
            const preRect = pre.getBoundingClientRect();
            const chipRect = gutterChip.getBoundingClientRect();
            if (chipRect.width > 0 && chipRect.right > preRect.left) {
                const mr = parseFloat(window.getComputedStyle(gutterChip).marginRight) || 0;
                codeLeft = chipRect.right - preRect.left + mr;
                gutterMeasured = true;
            }
        }
        if (!gutterMeasured) {
            const codeEl = pre.querySelector("code");
            const firstSpan = codeEl?.firstElementChild as HTMLElement | null;
            if (
                firstSpan &&
                firstSpan.tagName === "SPAN" &&
                /^\d+$/.test((firstSpan.textContent ?? "").trim())
            ) {
                const preRect = pre.getBoundingClientRect();
                const spanRect = firstSpan.getBoundingClientRect();
                if (spanRect.width > 0 && spanRect.right > preRect.left) {
                    const mr = parseFloat(window.getComputedStyle(firstSpan).marginRight) || 0;
                    codeLeft = spanRect.right - preRect.left + mr;
                    gutterMeasured = true;
                }
            }
        }
        // The glyph probe adopts the pre's EXACT computed font (family /
        // size / letter spacing — zoom included), then its measured
        // 100-glyph width / 100 is the per-char advance the code uses.
        let charW = fs * 0.6;
        if (probeRef.current) {
            const probe = probeRef.current;
            probe.style.fontFamily = cs.fontFamily;
            probe.style.fontSize = cs.fontSize;
            probe.style.letterSpacing = cs.letterSpacing;
            const w = probe.getBoundingClientRect().width;
            if (w > 0) charW = w / 100;
        }
        setM({codeLeft, codeTop, lineH, charW, fontSize: cs.fontSize});
        // Tab stops + the wrap column the tab size comes
        // from the pre's computed style; the wrap width is the pre's
        // content box minus the code-text left offset (the gutter lives
        // inside that width) — the same width the browser wraps at.
        const ts = parseFloat(cs.tabSize);
        if (Number.isFinite(ts) && ts > 0) setViewTabSize(ts);
        if (wrap) {
            const padR = parseFloat(cs.paddingRight) || 0;
            setViewWrapCols(wrapColumnCount(Math.max(0, pre.clientWidth - padR - codeLeft), charW));
        } else {
            setViewWrapCols(Infinity);
        }
        return true;
    };

    React.useLayoutEffect(() => {
        const measuredNow = measure();
        // LATE-MOUNT RE-MEASURE (mirrors the Python editor's own
        // worker-highlight fix): when the worker block mounts its
        // skeleton the <pre> may not exist yet on this frame — or a
        // renderer may swap its subtree after the worker tokens land.
        // A one-shot MutationObserver re-runs the measurement as soon as
        // the subtree changes and a real <pre> is present, then
        // disconnects (the metricsKey re-runs above cover every later
        // content/theme change).
        let observerCleanup: (() => void) | undefined;
        if (!measuredNow && typeof MutationObserver !== "undefined") {
            const host = hostRef.current;
            let raf = 0;
            const mo = new MutationObserver(() => {
                if (raf) return;
                raf = requestAnimationFrame(() => {
                    raf = 0;
                    if (measure()) {
                        mo.disconnect();
                    }
                });
            });
            if (host) {
                mo.observe(host, {childList: true, subtree: true});
                observerCleanup = () => {
                    if (raf) cancelAnimationFrame(raf);
                    mo.disconnect();
                };
            }
        }
        return () => {
            if (observerCleanup) observerCleanup();
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- measure reads live DOM metrics keyed by metricsKey/wrap; its identity is stable per render.
    }, [metricsKey, wrap]);

    const rulerOn = rulerColumn > 0 && !wrap && !!m;
    return (
        <div
            className="relative"
            ref={hostRef}
            style={fillBg ? {minHeight: "100%", background: fillBg} : undefined}
        >
            {/* glyph probe — 100 'M's; the effect above adopts the pre's
          exact computed font so the measured advance matches. */}
            <span
                ref={probeRef}
                aria-hidden="true"
                style={{
                    position: "absolute", left: -9999, top: -9999, visibility: "hidden",
                    whiteSpace: "pre", pointerEvents: "none",
                    fontFamily: "var(--font-jb-mono), monospace",
                }}
            >
        {"M".repeat(100)}
      </span>
            {/* column ruler — the Python editor's guide, over the colors */}
            {rulerOn && (
                <div
                    aria-hidden="true"
                    className="absolute pointer-events-none top-0 bottom-0 z-[1]"
                    style={{
                        left: `${m.codeLeft + rulerColumn * m.charW}px`,
                        width: `${Math.max(1, Math.min(6, rulerLineWidth))}px`,
                        background: isDark ? "rgba(255,255,255,0.07)" : "rgba(0,0,0,0.09)",
                    }}
                />
            )}
            {/* spell zigzags — transparent-text chips at (line, col).
SEGMENT-AWARE: while the surface soft-wraps, the
chip math splits every logical line at the wrap column and
offsets onto the correct VISUAL row (the row-prefix table
below also shifts every later line for the rows its
predecessors consumed). TAB-AWARE: the x math
expands tabs to the pre's tab stops instead of assuming one
cell per char. */}
            {m && spellIssues.length > 0 && (() => {
                const lines = text ? text.split("\n") : [];
                // prefix[i] = extra visual rows contributed by lines[0..i).
                const prefix: number[] = new Array(lines.length).fill(0);
                if (wrap && Number.isFinite(viewWrapCols)) {
                    let extra = 0;
                    for (let i = 0; i < lines.length; i++) {
                        prefix[i] = extra;
                        extra += wrappedRowCount(lines[i] ?? "", viewTabSize, viewWrapCols) - 1;
                    }
                }
                return (
                    <div
                        aria-hidden={false}
                        className="absolute inset-0 z-[2] pointer-events-none select-none overflow-hidden"
                    >
                        {spellIssues.filter((iss) => iss.line >= 1 && iss.line <= lines.length).map((issue, i) => {
                            const lineText = lines[issue.line - 1] ?? "";
                            const pos = visualPositionOf(
                                lineText,
                                Math.max(0, issue.col - 1),
                                viewTabSize,
                                viewWrapCols
                            );
                            const extraRowsBefore = wrap ? prefix[issue.line - 1] ?? 0 : 0;
                            const rowOffset = wrap ? pos.row : 0;
                            return (
                                <span
                                    key={`${issue.word}-${issue.line}-${issue.col}-${i}`}
                                    style={{
                                        position: "absolute",
                                        top: `${m.codeTop + ((issue.line - 1) + extraRowsBefore + rowOffset) * m.lineH}px`,
                                        left: `${m.codeLeft + pixelXOfColumn(lineText, issue.col - 1, viewTabSize, m.charW)}px`,
                                        width: `${issue.word.length * m.charW}px`,
                                        height: `${m.lineH}px`,
                                        lineHeight: `${m.lineH}px`,
                                        fontFamily: "var(--font-jb-mono), monospace",
                                        fontSize: m.fontSize,
                                        color: "transparent",
                                        overflow: "hidden",
                                        whiteSpace: "pre",
                                        pointerEvents: "auto",
                                    }}
                                >
                  <SpellWordSpan
                      word={issue.word}
                      onIgnore={onIgnoreSpell}
                      onReplace={onReplaceSpell}
                      onReplaceOnce={
                          onReplaceSpellOnce
                              ? (w, s) => onReplaceSpellOnce!(w, s, issue.line, issue.col)
                              : undefined
                      }
                  />
                </span>
                            );
                        })}
                    </div>
                );
            })()}
            {children}
        </div>
    );
}
