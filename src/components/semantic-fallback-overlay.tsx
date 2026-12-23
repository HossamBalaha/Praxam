"use client";

/**
 * SemanticFallbackOverlay — SEMANTIC HIGHLIGHTING for the languages the
 * LSP registry does NOT cover (Python/Go/TS/Rust have servers; the
 * other ~30 kinds only had the regex Prism grammars until now).
 *
 * The consumer of LSP semantic tokens is /api/lsp/semantic-tokens
 * (POST → {tokens: {data}, legend}) — this overlay emits the SAME
 * token shape through the PURE fallback classifier
 * (lib/semantic-fallback.ts: identifiers of the comment/string-masked
 * source classified as function / method / class / type / macro /
 * variable by their context) and paints each token as a soft rounded
 * tint + underline at its exact glyphs — the same absolutely-positioned
 * overlay geometry the diagnostics squiggles and find-match rects use
 * (viewRowTopOf + codeLeftOffsetPx + charWidth), pointer-events-none
 * so the code stays selectable.
 *
 * Gating: the overlay mounts ONLY when lspLanguageForFile says the
 * file has NO language server (the LSP answer, when a server exists,
 * stays the source of truth and this layer never runs) and word wrap
 * is off (wrapped lines would misalign the column mapping). There is
 * no pre-existing settings key for semantic highlighting (the route
 * was an unwired extension point — see its header), so the honest gate
 * is the no-LSP-language check itself; the overlay is capped and
 * inert on huge files.
 */
import * as React from "react";
import {BuildFallbackTokens, MAX_FALLBACK_TOKENS, type FallbackToken} from "@/lib/semantic-fallback";
import {lspLanguageForFile, type LspServerToggles} from "@/lib/lsp-server-registry";
import {loadSettings} from "@/lib/settings";
import {lspOffFromSettings, togglesFromLspOff} from "@/lib/pyright-client";

/** How many tint rects render at once (the windowed overlay cap). */
const MAX_RENDERED_TOKENS = 2500;
/** Skip the whole layer above this line count (perf honesty). */
const MAX_LINES = 3000;

/** The per-type tint — THEME-AWARE: every class resolves through a CSS
 *  variable (--sem-<class>) whose default follows the active theme's
 *  accent (globals.css :root); the fixed rgba hexes below painted the
 *  SAME sky-blue underlines in all 47 themes (the "blueish things in
 *  the IDE" report — the 0.5.0 semantic fallback was the biggest
 *  theme-blind blue in the editor). The alpha is mixed at paint time
 *  from the resolved color, and a user palette (Settings → Editor →
 *  semantic palette rows) overrides any class by setting the same
 *  variables on the document root (see lib/semantic-palette.ts). */
const TYPE_TINTS: Record<string, {bg: string; underline: string}> = {
    function: {bg: "color-mix(in srgb, var(--sem-function) 12%, transparent)", underline: "color-mix(in srgb, var(--sem-function) 55%, transparent)"},
    method: {bg: "color-mix(in srgb, var(--sem-method) 12%, transparent)", underline: "color-mix(in srgb, var(--sem-method) 50%, transparent)"},
    class: {bg: "color-mix(in srgb, var(--sem-class) 12%, transparent)", underline: "color-mix(in srgb, var(--sem-class) 55%, transparent)"},
    type: {bg: "color-mix(in srgb, var(--sem-type) 12%, transparent)", underline: "color-mix(in srgb, var(--sem-type) 50%, transparent)"},
    macro: {bg: "color-mix(in srgb, var(--sem-macro) 14%, transparent)", underline: "color-mix(in srgb, var(--sem-macro) 55%, transparent)"},
    variable: {bg: "color-mix(in srgb, var(--sem-variable) 10%, transparent)", underline: "color-mix(in srgb, var(--sem-variable) 35%, transparent)"},
    namespace: {bg: "color-mix(in srgb, var(--sem-namespace) 10%, transparent)", underline: "color-mix(in srgb, var(--sem-namespace) 35%, transparent)"},
};

export interface SemanticFallbackOverlayProps {
    /** The code the fallback classifies (the view-mode source). */
    code: string;
    /** The file's name (drives the no-LSP gate + the masker family). */
    fileName: string;
    /** The toggles from Settings → Language servers (already resolved). */
    lspToggles: LspServerToggles;
    /** View-mode row geometry: 1-based line → absolute top px (null = hidden). */
    viewRowTopOf: (line: number) => number | null;
    /** The code column's left offset px. */
    codeLeftOffsetPx: number;
    /** The measured monospace char width px. */
    charWidth: number;
    /** The rendered row height px. */
    lineHeightPx: number;
    /** The overlay window (only rows in [first, last] render). */
    overlayFirst: number;
    overlayLast: number;
}

export function SemanticFallbackOverlay(props: SemanticFallbackOverlayProps) {
    const {code, fileName, lspToggles, viewRowTopOf, codeLeftOffsetPx, charWidth, lineHeightPx, overlayFirst, overlayLast} = props;
    // The no-LSP gate — files WITH a server never run the fallback.
    const hasLsp = lspLanguageForFile(fileName, lspToggles) !== null;
    // The classified tokens (pure; memoized on the source + gate).
    const tokens = React.useMemo<FallbackToken[]>(() => {
        if (hasLsp) return [];
        if (code.split("\n").length > MAX_LINES) return [];
        return BuildFallbackTokens(code, fileName);
    }, [hasLsp, code, fileName]);
    // Nothing to paint — the plain regex highlighting stands.
    if (hasLsp || tokens.length === 0) return null;
    // The windowed render (the same cap pattern the coverage marks use).
    const visible = tokens.filter((t) => t.line >= overlayFirst && t.line <= overlayLast).slice(0, MAX_RENDERED_TOKENS);
    if (visible.length === 0) return null;
    return (
        <div
            className="pointer-events-none absolute left-0 top-0"
            aria-label="Semantic highlighting (fallback classifier — no language server for this file type)"
            data-semantic-fallback-count={Math.min(tokens.length, MAX_FALLBACK_TOKENS)}
        >
            {visible.map((t, i) => {
                // The row's top (a folded / clipped row renders nothing).
                const top = viewRowTopOf(t.line);
                if (top === null) return null;
                const tint = TYPE_TINTS[t.tokenType];
                if (!tint) return null;
                return (
                    <span
                        key={`sf-${t.line}-${t.startChar}-${i}`}
                        aria-hidden="true"
                        className="absolute rounded-[3px]"
                        style={{
                            top: `${top}px`,
                            left: `${codeLeftOffsetPx + t.startChar * charWidth}px`,
                            width: `${Math.max(2, t.length * charWidth)}px`,
                            height: `${lineHeightPx}px`,
                            background: tint.bg,
                            // A hairline underline at the glyph baseline —
                            // readable in BOTH color families.
                            borderBottom: `1.5px solid ${tint.underline}`,
                            zIndex: 1,
                        }}
                    />
                );
            })}
        </div>
    );
}

/** Resolve the LSP toggles from the persisted settings (the shared
 *  lspOffFromSettings → togglesFromLspOff pair every client gate
 *  uses). Client-side only — reads localStorage through loadSettings. */
export function resolveLspToggles(): LspServerToggles {
    return togglesFromLspOff(lspOffFromSettings(loadSettings()).lspOff);
}

/** The settings gate the overlay checks, as a hook — resolves the
 * per-server toggles on mount (and whenever the file or the storage
 * changes), so the no-LSP answer stays live without a settings
 * subscription. The empty default means "every server on" (the
 * registry's own default), matching a first paint before the effect
 * resolves the persisted value. */
export function useSemanticFallbackToggles(fileName: string): LspServerToggles {
    // The resolved toggles (empty = all servers on, the registry's default).
    const [toggles, setToggles] = React.useState<LspServerToggles>({});
    React.useEffect(() => {
        // Re-resolve on mount + every file switch (loadSettings reads
        // localStorage — client-side only, so this lives in the effect).
        setToggles(resolveLspToggles());
    }, [fileName]);
    React.useEffect(() => {
        // Cross-tab settings edits surface through the storage event —
        // the settings key carries a configurable prefix, so any storage
        // write re-resolves (the read is cheap and client-side only).
        const onStorage = () => setToggles(resolveLspToggles());
        window.addEventListener("storage", onStorage);
        return () => window.removeEventListener("storage", onStorage);
    }, []);
    return toggles;
}
