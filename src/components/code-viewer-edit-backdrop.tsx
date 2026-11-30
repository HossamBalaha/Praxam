"use client";

/**
 * code-viewer-edit-backdrop — the flicker-FREE syntax backdrop for
 * edit-mode editors .
 *
 * The problem this replaces: while the user typed, the backdrop was
 * UNMOUNTED and swapped for a monochrome <pre> for the whole file
 * ("typing hot-window"), then Prism re-rendered everything after the
 * pause — the visible "flickers to black, then the color comes back"
 * on every keystroke.
 *
 * The fix — an INCREMENTAL, KEEP-COLOR backdrop:
 *  • the Prism tokenization runs in the WEB WORKER (off the main
 *    thread — the old pause-render also froze the tab on big files);
 *  • the token tree is split into PER-LINE colored runs (the same
 *    pixel-identical span pipeline the view mode uses);
 *  • on every keystroke the component diffs the new text against the
 *    tokenized snapshot FROM BOTH ENDS: unchanged prefix/suffix lines
 *    keep their colored spans (memoized — React bails on them).
 *
 * PERSISTENT-COLORS round (the "the edited line still turns
 * black while I type" follow-up): the edited middle NO LONGER renders
 * plain. It is tokenized SYNCHRONOUSLY on the main thread through the
 * refractor/core singleton (tokenizeSyncMain — the same grammars the
 * view mode uses, no worker round-trip, no extra bundle) on the very
 * keystroke:
 *  • buffers ≤ SYNC_FULL_MAX_CHARS: the WHOLE live buffer is
 *    tokenized synchronously — every line, including the one being
 *    typed on, is colored on the same frame as the keystroke (and
 *    Ctrl+Z / large undo jumps color instantly too);
 *  • larger buffers (below the caller's permanent-plain ceiling):
 *    only the edited middle region is tokenized synchronously (a few
 *    lines — microseconds); constructs that span lines are corrected
 *    when the worker's full-context tokens land at the typing pause;
 *  • the worker's debounced refresh then lands with identical,
 *    full-context tokens and becomes the new snapshot (no visible
 *    change — same span pipeline).
 *
 * Fallbacks: when the worker is unavailable the component degrades to
 * the SYNC tokenizer (still fully colored); only when even that is
 * unavailable does it fall back to the OLD behavior (plain while
 * typing, Prism after the pause), and `plain` (huge buffer, or
 * highlighting disabled) renders a plain <pre> permanently — both
 * exactly as before this component existed.
 *
 * remaining-issues round: the worker's grammar registry was
 * repaired (dependency-ordered registration + the missing clike base
 * grammar + markup-before-css so the <style> embed runs — the worker
 * used to CRASH at import, which killed worker highlighting app-wide
 * and left every surface on slow main-thread fallbacks: the
 * "switching view↔edit lags" report), and the main-thread singleton
 * now registers EXACTLY the worker's grammar set (the deep
 * prism-light import — full-refractor extras used to mutate the
 * singleton and diverge its trees from the worker's, flipping colors
 * between the typing frame and the pause refresh). Worker/main tree
 * parity is pinned by highlight-worker-parity.test.ts; the first
 * paint now comes from the SYNC tokenizer (the MOUNT SEED below)
 * instead of a second whole-file SyntaxHighlighter pass.
 */
import * as React from "react";
import {SyntaxHighlighter} from "@/lib/highlighter";
import {createStyleObject} from "react-syntax-highlighter/dist/esm/create-element";
import {type SerializedToken, tokenizeHighlight, tokenizeSyncMain} from "@/lib/highlight-client";
import {type FlatRun, flattenRuns, runsToLines} from "@/components/worker-highlight";

/** How long after the last keystroke the worker re-tokenizes (matches
 *  the old EDIT_HIGHLIGHT_HOT_MS recolor latency). */
const EDIT_BACKDROP_REFRESH_MS = 150;

/**
 * Buffers at or below this size tokenize the WHOLE buffer synchronously
 * per keystroke — perfect, full-context colors while typing at a cost of
 * a few milliseconds (typical edited files are far smaller). Above it,
 * only the edited middle region is tokenized synchronously.
 *
 * remaining-issues round: the ceiling now EQUALS the callers'
 * permanent-plain ceiling (the Python editor's and the FileViewer's
 * 40 KB EDIT_PLAIN_MAX_CHARS), so EVERY buffer that ever shows colors
 * gets its keystroke-frame colors from the SAME full-context
 * tokenization the worker lands at the pause — the middle-region path
 * (a standalone tokenization of the edited slice) could still disagree
 * with the worker's full-context tree for constructs that span lines,
 * which read as colors flipping off/on while writing ("coloring is not
 * persistent during writing the code"). Buffers past the shared ceiling
 * stay permanently plain — no flip possible.
 */
const SYNC_FULL_MAX_CHARS = 40_000;

export interface EditHighlightBackdropProps {
    /** The live buffer (changes on every keystroke). */
    code: string;
    /** Prism language id (worker-registered grammars only). */
    language?: string;
    /** The Prism theme object (rsStyle) — same object the
     *  SyntaxHighlighter path passes as `style`. */
    rsStyle: Record<string, unknown>;
    isDark: boolean;
    /** Base style for the outer <pre> in EVERY render mode (margin,
     *  background, padding, font, minHeight, …) — copied from the
     *  editor's previous backdrop styles so metrics never shift. */
    preStyle: React.CSSProperties;
    /** Permanent plain rendering (huge buffer / highlighting off). */
    plain?: boolean;
    /** Soft-wrap the text (matches the editor's wordWrap). */
    wordWrap?: boolean;
    /** The soft-wrap BREAK rule — "break-word" (the Python editor /
     *  Markdown studio textareas) or "anywhere" (the FileViewer's
     *  textarea). The backdrop must wrap EXACTLY like the textarea it
     * sits behind or the colors drift off their glyphs on long
     * unbreakable tokens. */
    overflowWrap?: "break-word" | "anywhere";
    /** Tab width for the plain render (matches the editor's indent). */
    tabSize?: number;
}

/** One colored line — memoized so a keystroke re-render only
 *  reconciles the CHANGED lines (the runs array reference is stable
 *  for every untouched line, so React bails on them). */
const ColoredLine = React.memo(function ColoredLine({
                                                        runs,
                                                        rsStyle,
                                                        themeClasses,
                                                        wordWrap,
                                                    }: {
    runs: FlatRun[];
    rsStyle: Record<string, unknown>;
    themeClasses: Set<string>;
    wordWrap: boolean;
}) {
    return (
        <span style={wordWrap ? {display: "flex"} : undefined}>
            {runs.map((run, j) => {
                // The classes present in the theme carry their style from
                // the theme stylesheet lookup; classes NOT in the theme
                // stay on the span (identical to the view-mode worker
                // pipeline, which is pixel-identical to Prism output).
                const allClasses = ["token", ...run.classes];
                const carry = run.classes.filter((c) => !themeClasses.has(c));
                return (
                    <span
                        key={j}
                        className={["token", ...carry].join(" ")}
                        style={createStyleObject(allClasses, {}, rsStyle as Record<string, React.CSSProperties>)}
                    >
                        {run.text}
                    </span>
                );
            })}
            {runs.length === 0 ? "\n" : null}
        </span>
    );
});

export function EditHighlightBackdrop({
                                          code,
                                          language = "python",
                                          rsStyle,
                                          isDark,
                                          preStyle,
                                          plain = false,
                                          wordWrap = false,
                                          overflowWrap = "break-word",
                                          tabSize,
                                      }: EditHighlightBackdropProps) {
    // The latest COMPLETED tokenization (src = the exact code it
    // tokenized; lines = its per-line colored runs) — from the worker,
    // or from tokenizeSyncMain when the worker is unavailable.
    const [tokenState, setTokenState] = React.useState<{ src: string; lines: FlatRun[][] } | null>(null);
    // Set when the worker reports unavailable — the component then runs
    // on the SYNC tokenizer (still fully colored); only when even that
    // is unavailable does it fall back to the pre-hot-plain
    // behavior.
    const [workerDead, setWorkerDead] = React.useState(false);
    // The typing hot-window — ONLY used on the last-resort fallback
    // path (worker dead AND sync tokenization unavailable).
    const [hot, setHot] = React.useState(false);
    const hotTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

    /** Tokenize synchronously into a snapshot (the sync-mode seed and
     *  the workerDead pause refresh). Returns null when the grammar is
     *  unavailable — callers keep their fallback. */
    const syncSnapshot = React.useCallback((src: string): { src: string; lines: FlatRun[][] } | null => {
        const tokens = tokenizeSyncMain(src, language);
        if (!tokens) return null;
        const runs: FlatRun[] = [];
        flattenRuns(tokens, [], runs);
        return {src, lines: runsToLines(runs)};
    }, [language]);

    // True while no token snapshot exists yet — the FIRST tokenization
    // fires immediately (no debounce) so the seed render is replaced
    // fast; every later refresh waits for the typing pause (the same
    // latency the old recolor had). Responses are always accepted (the
    // single worker answers in request order, and tokenState.src
    // records the exact content each token tree belongs to, so the
    // both-ends diff handles any staleness by itself). When the worker
    // reports unavailable, the snapshot is SEEDED (and later refreshed
    // at pauses) from the SYNC tokenizer, so the backdrop keeps full
    // colors even with no worker at all.
    const needsSeed = tokenState === null;
    React.useEffect(() => {
        if (plain || workerDead) return;
        const delay = needsSeed ? 0 : EDIT_BACKDROP_REFRESH_MS;
        const timer = setTimeout(() => {
            void tokenizeHighlight(code, language)
                .then((tokens: SerializedToken[] | null) => {
                    if (tokens === null) {
                        // Worker unavailable → switch to SYNC tokenization
                        // (keeps persistent colors; only when the grammar is
                        // missing too does the hot-plain fallback engage).
                        setWorkerDead(true);
                        const seeded = syncSnapshot(code);
                        if (seeded) setTokenState(seeded);
                        return;
                    }
                    const runs: FlatRun[] = [];
                    flattenRuns(tokens, [], runs);
                    setTokenState({src: code, lines: runsToLines(runs)});
                })
                .catch(() => {
                    setWorkerDead(true);
                    const seeded = syncSnapshot(code);
                    if (seeded) setTokenState(seeded);
                });
        }, delay);
        return () => {
            clearTimeout(timer);
        };
    }, [code, language, plain, workerDead, needsSeed, syncSnapshot]);

    // SYNC-mode pause refresh (workerDead only): re-tokenize the
    // settled buffer synchronously into the snapshot so the edited
    // middle folds back into the (identical) snapshot render. During
    // typing, the syncFullLines / syncMiddleLines memos already color
    // the middle — this just keeps the snapshot current.
    React.useEffect(() => {
        if (!workerDead || plain) return;
        const timer = setTimeout(() => {
            const seeded = syncSnapshot(code);
            if (seeded) setTokenState(seeded);
        }, needsSeed ? 0 : EDIT_BACKDROP_REFRESH_MS);
        return () => {
            clearTimeout(timer);
        };
    }, [code, language, plain, workerDead, needsSeed, syncSnapshot]);

    // Last-resort hot-window (worker dead AND sync unavailable): plain
    // while typing, Prism after the pause — the exact pre-
    // behavior, unreachable while tokenizeSyncMain answers.
    React.useEffect(() => {
        if (!workerDead || plain) return;
        setHot(true);
        if (hotTimerRef.current) clearTimeout(hotTimerRef.current);
        hotTimerRef.current = setTimeout(() => {
            hotTimerRef.current = null;
            setHot(false);
        }, EDIT_BACKDROP_REFRESH_MS);
        return () => {
            if (hotTimerRef.current) {
                clearTimeout(hotTimerRef.current);
                hotTimerRef.current = null;
            }
        };
    }, [code, workerDead, plain]);

    React.useEffect(() => {
        return () => {
            if (hotTimerRef.current) clearTimeout(hotTimerRef.current);
        };
    }, []);

    // The classes present in the theme (identical computation to the
    // view-mode worker pipeline).
    const themeClasses = React.useMemo(() => {
        const set = new Set<string>();
        for (const selector of Object.keys(rsStyle)) {
            for (const cls of selector.split(".")) set.add(cls);
        }
        return set;
    }, [rsStyle]);

    // The default text color for plain runs — taken from the theme's
    // code selector when it defines one, else the editor's historical
    // plain colors (so the fallback path looks exactly like before).
    const plainColor = React.useMemo(() => {
        const codeStyle = (rsStyle as Record<string, { color?: string }>)['code[class*="language-"]'];
        return codeStyle?.color ?? (isDark ? "#abb2bf" : "#383a42");
    }, [rsStyle, isDark]);

    // The both-ends diff: the longest identical line prefix and suffix
    // between the tokenized snapshot and the live buffer. Everything in
    // the middle is the "edited region" that gets SYNC colors below.
    const diff = React.useMemo(() => {
        if (!tokenState) return null;
        const oldLines = tokenState.src.split("\n");
        const newLines = code.split("\n");
        const maxPrefix = Math.min(oldLines.length, newLines.length);
        let prefix = 0;
        while (prefix < maxPrefix && oldLines[prefix] === newLines[prefix]) prefix++;
        const maxSuffix = Math.min(oldLines.length, newLines.length) - prefix;
        let suffix = 0;
        while (suffix < maxSuffix && oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]) suffix++;
        return {oldLines, newLines, prefix, suffix};
    }, [tokenState, code]);

    // The edited middle exists while the worker's debounced refresh is
    // still in flight (typing, paste, Ctrl+Z jumps…).
    const hasMiddle = diff !== null && diff.prefix + diff.suffix < diff.newLines.length;

    // SYNC FULL-BUFFER TOKENIZATION (small buffers): tokenize the whole
    // live buffer on the main thread RIGHT NOW — every line (including
    // the one being typed on) is colored on the same frame as the
    // keystroke. Memoized on the exact code, so it runs once per edit.
    const syncFullLines = React.useMemo(() => {
        if (plain || !hasMiddle) return null;
        if (code.length > SYNC_FULL_MAX_CHARS) return null;
        const tokens = tokenizeSyncMain(code, language);
        if (!tokens) return null;
        const runs: FlatRun[] = [];
        flattenRuns(tokens, [], runs);
        return runsToLines(runs);
    }, [plain, hasMiddle, code, language]);

    // SYNC MIDDLE-REGION TOKENIZATION (larger buffers): tokenize just
    // the edited lines plus a small leading context window synchronously
    // and keep only the middle lines' colored runs — the context window
    // lets most multi-line constructs (docstrings, blocks) resolve.
    // Bounded by the edit size, so it never stalls the keystroke.
    const syncMiddleLines = React.useMemo(() => {
        if (plain || !hasMiddle || syncFullLines) return null;
        const d = diff;
        if (!d) return null;
        const middleStart = Math.max(0, d.prefix - 8);
        const middleEnd = d.newLines.length - d.suffix;
        const text = d.newLines.slice(middleStart, middleEnd).join("\n");
        const tokens = tokenizeSyncMain(text, language);
        if (!tokens) return null;
        const runs: FlatRun[] = [];
        flattenRuns(tokens, [], runs);
        const lines = runsToLines(runs);
        // Runs cover lines [middleStart, middleEnd); re-index to
        // absolute line numbers so the renderer addresses them directly.
        return {offset: middleStart, lines};
    }, [plain, hasMiddle, syncFullLines, diff, language]);

    // The outer <pre> style — identical metrics in every render mode.
    const resolvedPreStyle = React.useMemo(
        () => ({
            ...preStyle,
            color: plainColor,
            whiteSpace: wordWrap ? ("pre-wrap" as const) : ("pre" as const),
            overflowWrap: wordWrap ? overflowWrap : ("normal" as const),
            ...(tabSize ? {tabSize} : {}),
        }),
        [preStyle, plainColor, wordWrap, overflowWrap, tabSize]
    );

    // MOUNT SEED (remaining-issues round — the view↔edit switch
    // lag fix): the first paint used the full SyntaxHighlighter — a
    // SECOND whole-file main-thread tokenize plus its element build,
    // on EVERY entry into edit mode — while the first worker
    // round-trip was still in flight. The sync tokenizer paints the
    // SAME trees (worker parity is unit-tested in
    // highlight-worker-parity.test.ts) through the SAME span
    // pipeline the settled snapshot render uses, so the mount frame is
    // colored, cheap, and pixel-identical to whatever the worker lands
    // a few milliseconds later (no swap flash). Only when the sync
    // tokenizer cannot answer (no grammar) does the old
    // SyntaxHighlighter first paint remain.
    const mountSeedLines = React.useMemo(() => {
        if (plain || tokenState) return null;
        const tokens = tokenizeSyncMain(code, language);
        if (!tokens) return null;
        const runs: FlatRun[] = [];
        flattenRuns(tokens, [], runs);
        return runsToLines(runs);
    }, [plain, tokenState, code, language]);

    // Permanent plain (huge buffer / highlighting off) — exactly the old
    // plain backdrop.
    if (plain) {
        return <pre style={resolvedPreStyle}>{code}</pre>;
    }

    // Worker unavailable AND the sync tokenizer produced nothing (no
    // grammar) — the old hot-plain behavior, unchanged (unreachable
    // while tokenizeSyncMain answers, which it does for every grammar
    // the view mode registers).
    if (workerDead && !tokenState) {
        if (hot) {
            return <pre style={resolvedPreStyle}>{code}</pre>;
        }
        return (
            <SyntaxHighlighter
                language={language}
                style={rsStyle as never}
                showLineNumbers={false}
                wrapLongLines={wordWrap}
                customStyle={{margin: 0, ...preStyle} as React.CSSProperties}
                codeTagProps={{style: {fontFamily: (preStyle.fontFamily as string) ?? "var(--font-jb-mono), monospace"}}}
            >{code}</SyntaxHighlighter>
        );
    }

    // No tokens yet (the first worker round-trip is in flight) — the
    // MOUNT SEED paints the sync tokenizer's colored lines on this
    // very frame (see the memo above); the SyntaxHighlighter first
    // paint remains only as the no-grammar fallback. The `p-${i}` key
    // prefix matches the settled snapshot render so the seed→snapshot
    // swap patches the memoized lines in place instead of remounting
    // the whole tree.
    if (!tokenState || !diff) {
        if (mountSeedLines) {
            return (
                <pre style={resolvedPreStyle}>
                    <code style={{fontFamily: (preStyle.fontFamily as string) ?? "var(--font-jb-mono), monospace"}}>
                        {mountSeedLines.map((runs, i) => (
                            <ColoredLine key={`p-${i}`} runs={runs} rsStyle={rsStyle} themeClasses={themeClasses}
                                         wordWrap={wordWrap}/>
                        ))}
                    </code>
                </pre>
            );
        }
        return (
            <SyntaxHighlighter
                language={language}
                style={rsStyle as never}
                showLineNumbers={false}
                wrapLongLines={wordWrap}
                customStyle={{margin: 0, ...preStyle} as React.CSSProperties}
                codeTagProps={{style: {fontFamily: (preStyle.fontFamily as string) ?? "var(--font-jb-mono), monospace"}}}
            >{code}</SyntaxHighlighter>
        );
    }

    // PERSISTENT-COLORS FAST PATH (small buffers): the whole live
    // buffer was tokenized synchronously — render EVERY line colored
    // (the freshly typed one included). Identical span pipeline to the
    // snapshot render, so the worker's landing refresh changes nothing
    // visually.
    if (syncFullLines) {
        return (
            <pre style={resolvedPreStyle}>
                <code style={{fontFamily: (preStyle.fontFamily as string) ?? "var(--font-jb-mono), monospace"}}>
                    {syncFullLines.map((runs, i) => (
                        <ColoredLine key={`s-${i}`} runs={runs} rsStyle={rsStyle} themeClasses={themeClasses}
                                     wordWrap={wordWrap}/>
                    ))}
                </code>
            </pre>
        );
    }

    // The incremental hybrid render: colored prefix + colored suffix
    // (from the tokenized snapshot — memoized lines bail on re-render)
    // and a SYNC-COLORED middle for the edited region (whole-region
    // tokenization; constructs spanning lines are corrected when the
    // worker's full-context tokens land at the typing pause). Only when
    // synchronous tokenization is unavailable does the middle fall back
    // to plain text (the pre--round-2 behavior).
    const {oldLines, newLines, prefix, suffix} = diff;
    const shift = newLines.length - oldLines.length;
    const newLen = newLines.length;
    return (
        <pre style={resolvedPreStyle}>
      <code style={{fontFamily: (preStyle.fontFamily as string) ?? "var(--font-jb-mono), monospace"}}>
          {newLines.map((lineText, i) => {
              // Lines in the identical prefix keep their colored runs.
              if (i < prefix) {
                  const runs = tokenState.lines[i];
                  if (runs) {
                      return <ColoredLine key={`p-${i}`} runs={runs} rsStyle={rsStyle} themeClasses={themeClasses}
                                           wordWrap={wordWrap}/>;
                  }
              }
              // Lines in the identical suffix keep their colored runs,
              // shifted by the line-count delta of the edit.
              if (i >= newLen - suffix) {
                  const j = i - shift;
                  const runs = j >= 0 && j < tokenState.lines.length ? tokenState.lines[j] : undefined;
                  if (runs) {
                      return <ColoredLine key={`p-${i}`} runs={runs} rsStyle={rsStyle} themeClasses={themeClasses}
                                           wordWrap={wordWrap}/>;
                  }
              }
              // The edited middle renders SYNC-COLORED when the region
              // tokenization is available…
              if (syncMiddleLines) {
                  const j = i - syncMiddleLines.offset;
                  const runs = j >= 0 && j < syncMiddleLines.lines.length ? syncMiddleLines.lines[j] : undefined;
                  if (runs) {
                      return <ColoredLine key={`m-${i}`} runs={runs} rsStyle={rsStyle} themeClasses={themeClasses}
                                           wordWrap={wordWrap}/>;
                  }
              }
              // …and plain (new text, default color) only as the last
              // resort (grammar unavailable / tokenize threw).
              return (
                  <span key={`m-${i}`}>
                      {lineText}
                      {i < newLen - 1 ? "\n" : null}
                  </span>
              );
          })}
      </code>
    </pre>
    );
}
