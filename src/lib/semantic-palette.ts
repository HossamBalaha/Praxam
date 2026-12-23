/**
 * SemanticPalette — the user-configurable color palette for the
 * semantic-highlighting FALLBACK overlay (the no-LSP classifier of
 * lib/semantic-fallback.ts, painted by semantic-fallback-overlay.tsx).
 *
 * The overlay's per-class tints resolve through CSS variables
 * (--sem-function, --sem-method, --sem-class, --sem-type, --sem-macro,
 * --sem-variable, --sem-namespace) whose DEFAULTS follow the active
 * theme's accent (globals.css :root). This module lets the user
 * override any class with a concrete color: the palette persists in
 * localStorage (the collab-store key pattern — a fixed namespaced key,
 * no settings-schema coupling), applies by setting the variables on
 * the document root, and re-applies across tabs through the storage
 * event. An empty palette (the default) means "follow the theme".
 *
 * Storage shape: {"function": "#hex", ...} — only the OVERRIDDEN
 * classes appear; the rest keep the theme-derived default. Colors are
 * validated as strict 6-digit hex so a hand-edited record can never
 * inject CSS (they are written as inline custom properties, the same
 * trust level as the theme CSS itself, but the gate keeps the record
 * honest anyway).
 */

/** The localStorage root every collab-adjacent store shares. */
const PALETTE_ROOT = "praxam.semantic";

/** The palette record's storage key. */
const PALETTE_KEY = `${PALETTE_ROOT}.palette`;

/** The overlay classes a palette entry may override (the TYPE_TINTS keys). */
export const SEMANTIC_PALETTE_CLASSES = [
    "function",
    "method",
    "class",
    "type",
    "macro",
    "variable",
    "namespace",
] as const;

/** A palette entry: only overridden classes appear. */
export type SemanticPalette = Partial<Record<(typeof SEMANTIC_PALETTE_CLASSES)[number], string>>;

/** Strict 6-digit hex color gate (case-insensitive, with the #). */
function IsValidHexColor(value: string): boolean {
    return /^#[0-9a-fA-F]{6}$/.test(value);
}

/** The CSS variable a class maps to (--sem-function, --sem-method, ...). */
function VarNameForClass(cls: string): string {
    return `--sem-${cls}`;
}

/** Load the stored palette ({} on a missing/corrupt record — every
 *  invalid entry is dropped so a hand-edit can never poison the page). */
export function LoadSemanticPalette(): SemanticPalette {
    try {
        const raw = window.localStorage.getItem(PALETTE_KEY);
        if (!raw) return {};
        const parsed = JSON.parse(raw) as Record<string, unknown>;
        if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return {};
        const out: SemanticPalette = {};
        for (const cls of SEMANTIC_PALETTE_CLASSES) {
            const value = parsed[cls];
            if (typeof value === "string" && IsValidHexColor(value)) {
                out[cls] = value.toLowerCase();
            }
        }
        return out;
    } catch {
        return {};
    }
}

/** Persist + apply the palette (an EMPTY object clears every override
 *  — the theme defaults take over again). */
export function SaveSemanticPalette(palette: SemanticPalette): void {
    try {
        const clean: SemanticPalette = {};
        for (const cls of SEMANTIC_PALETTE_CLASSES) {
            const value = palette[cls];
            if (typeof value === "string" && IsValidHexColor(value)) {
                clean[cls] = value.toLowerCase();
            }
        }
        if (Object.keys(clean).length === 0) {
            window.localStorage.removeItem(PALETTE_KEY);
        } else {
            window.localStorage.setItem(PALETTE_KEY, JSON.stringify(clean));
        }
        ApplySemanticPalette(clean);
    } catch {
        /* storage unavailable (private mode) — the in-memory defaults hold */
    }
}

/** Write the palette onto the document root as custom properties: a
 *  class present in the palette sets its variable; an absent class
 *  REMOVES the inline override so the stylesheet default (the theme
 *  accent) cascades back in. */
export function ApplySemanticPalette(palette: SemanticPalette): void {
    if (typeof document === "undefined") return;
    const root = document.documentElement;
    for (const cls of SEMANTIC_PALETTE_CLASSES) {
        const name = VarNameForClass(cls);
        const value = palette[cls];
        if (typeof value === "string" && IsValidHexColor(value)) {
            root.style.setProperty(name, value.toLowerCase());
        } else {
            root.style.removeProperty(name);
        }
    }
}

/** Boot the palette: load, apply, and keep re-applying across tabs via
 *  the storage event (the settings dialog's save path calls
 *  SaveSemanticPalette; every other tab listening here follows along). */
export function BootSemanticPalette(): () => void {
    if (typeof window === "undefined") return () => undefined;
    ApplySemanticPalette(LoadSemanticPalette());
    const onStorage = (event: StorageEvent) => {
        if (event.key === null || event.key === PALETTE_KEY) {
            ApplySemanticPalette(LoadSemanticPalette());
        }
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
}
