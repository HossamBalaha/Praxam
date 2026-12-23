import {z} from "zod";
import {DEFAULT_SETTINGS, type Settings} from "@/lib/settings";

/**
 * settings-schema.ts — the TYPE-SAFE SETTINGS LAYER (zod).
 *
 * The defect class this kills: a settings blob persisted by an older
 * build (or hand-edited, or corrupted) carrying STALE KEYS and
 * WRONG-TYPED values. The old load path spread the parsed blob over
 * the defaults verbatim (`{...DEFAULT_SETTINGS, ...parsed}`), so an
 * unknown key rode along forever (surviving export/import cycles) and
 * a `"42"` where a number belongs flowed silently into every consumer
 * until one of them crashed far from the cause.
 *
 * THE SCHEMA IS DERIVED from DEFAULT_SETTINGS (the single source of
 * truth — 222 keys today), never hand-mirrored: a hand-typed copy of
 * 222 zod entries would drift from the interface the first week. For
 * every key the default's OWN runtime type picks the zod primitive:
 * boolean → z.boolean(), number → z.number().finite(), string →
 * z.string(), array → z.array(z.unknown()), object → a permissive
 * record. Every field carries `.catch(default)` — a wrong-typed
 * persisted value falls back to the default (and is then re-persisted
 * cleaned) instead of failing the whole load. The object is
 * `.strict()`: keys the current build does not know are DROPPED (the
 * stale-key fix — an unknown key can never re-enter the store).
 *
 * A handful of STRUCTURED fields get explicit, tighter schemas (the
 * ones a corrupted value would break UI logic with): the export
 * sections record, the AI provider list, the spell language enum, the
 * naming styles.
 *
 * sanitizeSettingsBlob is the single entry point loadSettings calls
 * (after the historical migrateSettingsBlob chain — this layer is
 * about SHAPE hygiene, not value migrations).
 */

/* ── The explicit structured schemas (the risky few) ─────────────── */

/** The exportable section ids (mirrors EXPORT_SECTION_IDS). */
const SECTION_IDS = ["source", "output", "figures", "notes", "todos", "tasks", "variables", "async", "replay", "tutor", "profile"] as const;

/** The export-sections gate: a boolean per known section id — PER-KEY
 *  tolerant (an unknown section id or a wrong-typed value drops only
 *  its own entry, never the whole record). */
const exportSectionsSchema = z.record(z.unknown()).transform((obj) => {
    const out: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(obj)) {
        if ((SECTION_IDS as readonly string[]).includes(key) && typeof value === "boolean") out[key] = value;
    }
    return out;
});

/** One AI chat provider row (OpenAI-compatible endpoints). */
const aiProviderSchema = z.object({
    id: z.string(),
    name: z.string(),
    kind: z.string().optional(),
    baseUrl: z.string(),
    model: z.string(),
    apiKey: z.string().optional(),
}).passthrough();

/** The provider list — PER-ROW tolerant: a malformed row drops out
 *  alone; the valid rows survive (an array-level .catch would wipe
 *  every saved provider because one row went bad). */
const aiChatProvidersSchema = z.array(z.unknown()).transform((rows) => {
    const out: unknown[] = [];
    for (const row of rows) {
        const parsed = aiProviderSchema.safeParse(row);
        if (parsed.success) out.push(parsed.data);
    }
    return out;
});

/** The spell dictionary language. */
const spellLanguageSchema = z.enum(["auto", "english", "spanish", "french", "german", "italian", "portuguese", "russian"]).catch("auto");

/** The failing pre-run hook's behavior — "abort" blocks the run, "warn"
 *  streams the labeled failure block and continues. Anything unreadable
 *  falls back to the safe default (abort). */
const preRunFailureModeSchema = z.enum(["abort", "warn"]).catch("abort");

/** The color-blind-safe palette mode — a three-way enum ("off" /
 *  "red-green" / "blue-yellow"); a legacy boolean (the pre-
 *  tritanopia-safe builds' on/off toggle) folds into the enum by the
 *  transform so the sanitize path alone also heals a raw boolean,
 *  and anything unreadable falls back to "off". */
const colorBlindModeSchema = z
    .union([z.boolean(), z.enum(["off", "red-green", "blue-yellow"])])
    .transform((v) => (typeof v === "boolean" ? (v ? "red-green" : "off") : v))
    .catch("off");

/* ── The derived per-key schema ───────────────────────────────────── */

/** One zod primitive for a default value, by its runtime type. */
function schemaForDefault(def: unknown): z.ZodTypeAny {
    if (typeof def === "boolean") return z.boolean();
    if (typeof def === "number") return Number.isFinite(def) ? z.number().finite() : z.number();
    if (typeof def === "string") return z.string();
    if (Array.isArray(def)) return z.array(z.unknown());
    if (def !== null && typeof def === "object") return z.record(z.unknown());
    // Unknown shape — accept anything (never worse than today).
    return z.unknown();
}

/** The full strict schema, derived from the defaults. */
function buildSchema(): z.ZodType<Record<string, unknown>> {
    const shape: Record<string, z.ZodTypeAny> = {};
    for (const [key, def] of Object.entries(DEFAULT_SETTINGS)) {
        // The explicit schemas override the derived primitive for the
        // structured fields; every field carries .catch(default).
        shape[key] = schemaForDefault(def).catch(def);
    }
    // The structured overrides (their .catch payloads are the defaults).
    // The catch payloads use the optional-aware defaults (the interface
    // marks the structured fields optional — the defaults exist).
    shape.exportSections = exportSectionsSchema.catch(DEFAULT_SETTINGS.exportSections ?? {});
    shape.aiChatProviders = aiChatProvidersSchema.catch(DEFAULT_SETTINGS.aiChatProviders ?? []);
    shape.spellLanguage = spellLanguageSchema.catch(DEFAULT_SETTINGS.spellLanguage ?? "auto");
    shape.colorBlindMode = colorBlindModeSchema;
    shape.preRunFailureMode = preRunFailureModeSchema.catch(DEFAULT_SETTINGS.preRunFailureMode ?? "abort");
    // STRIP semantics (z.object's default): unknown keys are silently
    // REMOVED from the parse output — the stale-key fix. (.strict()
    // would REJECT the whole blob over one unknown key, the opposite
    // of the self-healing contract.)
    return z.object(shape) as unknown as z.ZodType<Record<string, unknown>>;
}

/** The schema singleton (built once per process). */
let schemaSingleton: z.ZodType<Record<string, unknown>> | null = null;
function settingsSchema(): z.ZodType<Record<string, unknown>> {
    if (!schemaSingleton) schemaSingleton = buildSchema();
    return schemaSingleton;
}

/**
 * Sanitize a parsed settings blob:
 *   • unknown keys are dropped (the stale-key defect class);
 *   • wrong-typed values fall back to their defaults (re-persisted
 *     cleaned on the next save);
 *   • valid values pass through untouched.
 * Pure: never throws, never reads storage (unit-tested under vitest).
 */
export function sanitizeSettingsBlob(parsed: unknown): Partial<Settings> {
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return {};
    // The partial view: every known key OPTIONAL (a persisted blob may
    // carry any subset). The strip semantics still drop the unknown keys.
    const result = (settingsSchema() as unknown as z.ZodObject<z.ZodRawShape>).partial().safeParse(parsed);
    if (!result.success) {
        // A total parse failure (should be impossible — every field has
        // .catch) — the honest empty: defaults fill everything.
        return {};
    }
    return result.data as Partial<Settings>;
}
