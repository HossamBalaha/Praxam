/**
 * data-anonymize.ts — the PURE core of the Anonymize Data tool
 * (src/components/anonymize-dialog.tsx, Tools ▸ Workbenches ▸ Anonymize
 * Data…). Input: a CSV text or a SQL dump; output: the same structure
 * with chosen columns masked.
 *
 * Two halves, both pure (no DOM, no network, no state — fully
 * unit-testable):
 *
 *  ▸ PII DETECTION — column-shape heuristics: header forms (email /
 *    phone / card / ip / date / name spellings) verified against the
 *    values' shapes (the Luhn test for credit cards reuses the exact
 *    algorithm of lib/ClipboardHistory.ts's secret-shape detector).
 *
 *  ▸ MASKING STRATEGIES per column — redact, hash (an INJECTABLE hash
 *    function: the default is a tiny sync FNV-1a pseudonym so tests and
 *    the browser-free path stay synchronous; the component injects a
 *    SubtleCrypto SHA-256 lookup), shuffle (a seeded permutation within
 *    the column) and faker-lite (format-preserving dummies: emails →
 *    user###@example.com, cards → a Luhn-valid 4111-1111-1111-#### …)
 *    — plus CUSTOM: a per-column Python EXPRESSION the user writes
 *    ("value.lower()", "value[:3] + \"…\""), gated by
 *    ValidateCustomAnonymizer and applied per row through a tiny
 *    sandboxed Python-expression evaluator (see the custom section
 *    below — no Python runtime, no eval, no imports, offline).
 *
 * CSV mode preserves structure through the RFC-4180 parse/stringify of
 * lib/csv-io.ts; SQL mode rewrites ONLY single-quoted string literals
 * inside INSERT … VALUES tuples — every other byte of the dump is
 * copied verbatim.
 */
import {parseCsv, stringifyCsv} from "@/lib/csv-io";

/** The PII shapes the detector knows. */
export type PiiKind = "email" | "phone" | "creditCard" | "ipv4" | "isoDate" | "name";

/** The per-column masking strategies. */
export type MaskStrategy = "keep" | "redact" | "hash" | "shuffle" | "fake" | "custom";

/** The injectable hash function (sync — the component precomputes a
 *  SubtleCrypto SHA-256 map and passes a lookup). */
export type HashFn = (value: string) => string;

/* ── VALUE-SHAPE DETECTORS ─────────────────────────────────────────── */

/** The Luhn checksum (mirrors lib/ClipboardHistory.ts's card check). */
export function luhnValid(digits: string): boolean {
    if (!/^\d+$/.test(digits)) return false;
    let sum = 0;
    let alt = false;
    for (let i = digits.length - 1; i >= 0; i--) {
        let d = digits.charCodeAt(i) - 48;
        if (alt) {
            d *= 2;
            if (d > 9) d -= 9;
        }
        sum += d;
        alt = !alt;
    }
    return sum % 10 === 0;
}

/** An email address shape (local@domain.tld, no spaces). */
export function isEmailShape(value: string): boolean {
    return /^[^\s@]+@[^\s@]+\.[A-Za-z]{2,}$/.test(value.trim());
}

/** A phone number shape: 7-20 digits with +, spaces, parens, dots or dashes. */
export function isPhoneShape(value: string): boolean {
    const v = value.trim();
    if (!/^\+?[\d\s().-]{7,20}$/.test(v)) return false;
    return (v.match(/\d/g) ?? []).length >= 7;
}

/** A credit-card shape: 13-19 digits (spaces/dashes ok) passing Luhn. */
export function isCreditCardShape(value: string): boolean {
    const digits = value.replace(/[\s-]/g, "");
    if (!/^\d{13,19}$/.test(digits)) return false;
    return luhnValid(digits);
}

/** A dotted-quad IPv4 with each octet 0-255. */
export function isIpv4Shape(value: string): boolean {
    const parts = value.trim().split(".");
    if (parts.length !== 4) return false;
    for (const part of parts) {
        if (!/^\d{1,3}$/.test(part)) return false;
        if (Number(part) > 255) return false;
    }
    return true;
}

/** An ISO-8601 date (with or without a time part). */
export function isIsoDateShape(value: string): boolean {
    return /^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(value.trim());
}

/** The value-shape verifier per kind (names have NO shape — the header
 *  form is their only signal, so they always "pass"). */
const VALUE_SHAPE_TEST: Record<PiiKind, (value: string) => boolean> = {
    email: isEmailShape,
    phone: isPhoneShape,
    creditCard: isCreditCardShape,
    ipv4: isIpv4Shape,
    isoDate: isIsoDateShape,
    name: () => true,
};

/* ── COLUMN DETECTION ──────────────────────────────────────────────── */

/** How sure the detector is about one column. */
export type PiiConfidence = "header+values" | "header" | "values";

/** One detected PII column. */
export interface PiiColumn {
    index: number;
    header: string;
    kind: PiiKind;
    confidence: PiiConfidence;
}

/** The header-form hints per kind (matched case-insensitively on the
 *  normalized header: word separators are _ / - / space). */
const HEADER_HINTS: Array<{ kind: PiiKind; re: RegExp }> = [
    {kind: "email", re: /(^|[^a-z])(e[-_ ]?mail|mail[-_ ]?address)([^a-z]|$)/i},
    {kind: "phone", re: /(^|[^a-z])(phone|mobile|tel(ephone)?(?!l))([^a-z]|$)/i},
    {kind: "creditCard", re: /(^|[^a-z])(credit|debit)[-_ ]?card|(^|[^a-z])card([-_ ]?number)?([^a-z]|$)|(^|[^a-z])pan([^a-z]|$)/i},
    {kind: "ipv4", re: /(^|[^a-z])ip([-_ ]?addr(ess)?)?([^a-z]|$)/i},
    {kind: "isoDate", re: /(^|[^a-z])(birth[-_ ]?date|dob|date([-_ ]?of)?([-_ ]?birth)?|date|_at$|created|updated)([^a-z]|$)/i},
    {kind: "name", re: /(^|[^a-z])(first|last|full|sur|user|customer|contact)?[-_ ]?name([^a-z]|$)/i},
];

/** The kinds a bare value shape can flag WITHOUT any header hint (the
 *  strong, low-false-positive shapes only — dates and names stay
 *  header-driven). */
const STRONG_VALUE_KINDS: readonly PiiKind[] = ["email", "creditCard", "ipv4", "phone"];

/** The share of non-empty values that must match a shape for the
 *  header-verified / value-only verdicts. */
const HEADER_VERIFY_RATIO = 0.6;
const VALUES_ONLY_RATIO = 0.8;

/**
 * Detect the PII-shaped columns of a table (headers + sample rows).
 * Verdicts, from strongest to weakest:
 *   · header+values — the header names the kind AND the values share
 *     its shape (the email column full of emails);
 *   · header — the header names the kind (names have no value shape to
 *     verify; a header like "phone" with messy values still warrants a
 *     look);
 *   · values — no header hint, but ≥ 80% of the values share a strong
 *     shape (a "contact" column full of card numbers).
 * Pure.
 */
export function detectPiiColumns(headers: readonly string[], rows: readonly string[][]): PiiColumn[] {
    const out: PiiColumn[] = [];
    headers.forEach((header, index) => {
        // gather this column's non-empty sample values (capped for speed).
        const values: string[] = [];
        for (const row of rows) {
            const cell = (row[index] ?? "").trim();
            if (cell.length > 0) values.push(cell);
            if (values.length >= 200) break;
        }
        const nonEmpty = Math.max(1, values.length);
        const ratioFor = (kind: PiiKind) => values.filter((v) => VALUE_SHAPE_TEST[kind](v)).length / nonEmpty;
        // ── the header's own hints (first match wins).
        const hint = HEADER_HINTS.find((h) => h.re.test(header));
        if (hint) {
            const kind = hint.kind;
            // "name" has NO value shape to verify — the header form is the
            // whole signal. Every other kind reports header+values when the
            // values share its shape (≥ 60%) and the weaker header-only
            // verdict otherwise (the form still warrants a look — the user
            // confirms in the preview).
            const verified = kind !== "name" && values.length > 0 && ratioFor(kind) >= HEADER_VERIFY_RATIO;
            out.push({index, header, kind, confidence: verified ? "header+values" : "header"});
            return;
        }
        // ── no header hint: a strong shape over ≥ 80% of the values.
        for (const kind of STRONG_VALUE_KINDS) {
            if (values.length > 0 && ratioFor(kind) >= VALUES_ONLY_RATIO) {
                out.push({index, header, kind, confidence: "values"});
                return;
            }
        }
    });
    return out;
}

/* ── MASKING STRATEGIES (all pure, all deterministic) ──────────────── */

/** The redaction placeholder every strategy's redact uses. */
export const REDACTED = "[redacted]";

/** Redact — every value becomes the same opaque placeholder. */
export function redactValues(values: readonly string[]): string[] {
    return values.map(() => REDACTED);
}

/** The tiny sync FNV-1a pseudonym — the browser-free / test default.
 *  Two rounds with different offset bases widen the 32-bit digest into
 *  a 16-hex-char stable pseudonym ("anon-…"). */
export function fnv1aPseudonym(value: string): string {
    const fnv = (input: string, offset: number): number => {
        let hash = offset;
        for (let i = 0; i < input.length; i++) {
            hash ^= input.charCodeAt(i);
            hash = Math.imul(hash, 0x01000193) >>> 0;
        }
        return hash >>> 0;
    };
    const a = fnv(value, 0x811c9dc5);
    const b = fnv(value + "\u0000salt", 0x9747b28c);
    return `anon-${a.toString(16).padStart(8, "0")}${b.toString(16).padStart(8, "0")}`;
}

/** Hash — each value maps through the INJECTABLE hash function (same
 *  value → same pseudonym, different values → different pseudonyms
 *  with overwhelming probability). */
export function hashValues(values: readonly string[], hashFn: HashFn = fnv1aPseudonym): string[] {
    return values.map((v) => hashFn(v));
}

/** The mulberry32 PRNG — a tiny seeded 32-bit generator (deterministic
 *  across runs and platforms). */
export function mulberry32(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

/** Shuffle — a seeded Fisher-Yates permutation WITHIN the column: the
 *  multiset of values survives (stats stay plausible), the row-wise
 *  pairing is destroyed. */
export function shuffleValues(values: readonly string[], seed: number): string[] {
    const out = [...values];
    const rand = mulberry32(seed);
    for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(rand() * (i + 1));
        const tmp = out[i]!;
        out[i] = out[j]!;
        out[j] = tmp;
    }
    return out;
}

/** The faker-lite dummy names (a fixed, obviously-fake pool). */
const FAKE_NAMES: readonly string[] = [
    "Alice Sample", "Bob Example", "Carol Demo", "Dave Placeholder",
    "Eve Mock", "Frank Testdata", "Grace Fixture", "Heidi Synthetic",
    "Ivan Dummy", "Judy Specimen", "Karl Stub", "Luna Trial",
];

/** A Luhn check digit for the 15-digit prefix (computed, not random —
 *  every emitted card is engine-valid). */
function luhnCheckDigit(prefixDigits: string): number {
    let sum = 0;
    let alt = true; // the check digit sits at the LAST (even) position
    for (let i = prefixDigits.length - 1; i >= 0; i--) {
        let d = prefixDigits.charCodeAt(i) - 48;
        if (alt) {
            d *= 2;
            if (d > 9) d -= 9;
        }
        sum += d;
        alt = !alt;
    }
    return (10 - (sum % 10)) % 10;
}

/** Faker-lite — format-preserving dummy values, deterministic per
 *  (kind, seed, value): the same input value always yields the same
 *  dummy, so joins across columns stay coherent. */
export function fakeValue(kind: PiiKind, value: string, seed: number): string {
    // a stable per-value index from the seeded PRNG.
    const rand = mulberry32(seed ^ (fnv1aPseudonym(value).length * 7919) ^ hashStringLite(value));
    switch (kind) {
        case "email": {
            const n = 1 + Math.floor(rand() * 999);
            return `user${String(n).padStart(3, "0")}@example.com`;
        }
        case "creditCard": {
            // 4111-1111-1111-#### : the 12 fixed digits, 3 seeded digits,
            // then the Luhn check digit so the 16-digit card is valid.
            const digits = "411111111111" + String(Math.floor(rand() * 1000)).padStart(3, "0");
            const check = luhnCheckDigit(digits);
            const sixteen = digits + String(check);
            return `${sixteen.slice(0, 4)}-${sixteen.slice(4, 8)}-${sixteen.slice(8, 12)}-${sixteen.slice(12)}`;
        }
        case "phone": {
            // the 555-01XX fictional exchange — realistic shape, reserved fake.
            const n = Math.floor(rand() * 100);
            return `+1-555-01${String(n).padStart(2, "0")}`;
        }
        case "ipv4": {
            // RFC-1918 private ranges — the shape survives, the host is fake.
            return `10.${Math.floor(rand() * 256)}.${Math.floor(rand() * 256)}.${1 + Math.floor(rand() * 254)}`;
        }
        case "isoDate": {
            // a fixed plausible date, preserving the date-only vs datetime
            // shape of the original.
            return /([T ]\d{2}:\d{2})/.test(value) ? "2000-01-01T00:00:00Z" : "2000-01-01";
        }
        case "name": {
            return FAKE_NAMES[Math.floor(rand() * FAKE_NAMES.length)]!;
        }
    }
}

/** A tiny string hash for seeding (XOR-fold of char codes). */
function hashStringLite(value: string): number {
    let h = 2166136261;
    for (let i = 0; i < value.length; i++) {
        h = (h ^ value.charCodeAt(i)) >>> 0;
        h = Math.imul(h, 16777619) >>> 0;
    }
    return h >>> 0;
}

/** The per-column transform — one strategy applied to one column. The
 *  "custom" strategy needs the column's validated Python expression
 *  (absent or unusable → redaction: a privacy tool never falls back to
 *  keeping the raw value). */
function maskColumn(
    kind: PiiKind | null,
    values: readonly string[],
    strategy: MaskStrategy,
    seed: number,
    hashFn: HashFn,
    customExpr?: string
): string[] {
    switch (strategy) {
        case "keep":
            return [...values];
        case "redact":
            return redactValues(values);
        case "hash":
            return hashValues(values, hashFn);
        case "shuffle":
            return shuffleValues(values, seed);
        case "fake":
            return values.map((v) => (v.trim().length === 0 ? v : fakeValue(kind ?? "name", v, seed)));
        case "custom":
            return values.map((v) => ApplyCustomAnonymizer(customExpr ?? "", v) ?? REDACTED);
    }
}

/* ── CSV MODE ──────────────────────────────────────────────────────── */

/** The anonymization plan: column index (CSV) / "table.column" (SQL) →
 *  strategy. Columns absent from the plan stay untouched. */
export type AnonymizePlan = Record<string, MaskStrategy>;

/** The shared options: the RNG seed + the injectable hash function. */
export interface AnonymizeOptions {
    seed?: number;
    hashFn?: HashFn;
    /** The per-column Python expressions the "custom" strategy applies,
     *  keyed exactly like the plan (the CSV column index as a string,
     *  "table.column" in SQL-dump mode). A custom column without a valid
     *  expression falls back to redaction — never to leaking the value. */
    customExpressions?: Record<string, string>;
}

/** The default seed (deterministic output across runs unless changed). */
export const DEFAULT_ANONYMIZE_SEED = 1337;

/**
 * Anonymize a parsed table (headers + rows) — CSV mode's core. The plan
 * keys are the column INDEXES as strings ("0", "3", …). Structure
 * (header count, row count, quoting) is preserved. Pure.
 */
export function anonymizeTable(
    headers: readonly string[],
    rows: readonly string[][],
    plan: AnonymizePlan,
    options: AnonymizeOptions = {}
): { headers: string[]; rows: string[][] } {
    const seed = options.seed ?? DEFAULT_ANONYMIZE_SEED;
    const hashFn = options.hashFn ?? fnv1aPseudonym;
    const detected = new Map(detectPiiColumns(headers, rows).map((c) => [String(c.index), c.kind]));
    // per-column value transforms, applied in one pass over the columns.
    const transformed = new Map<number, string[]>();
    headers.forEach((_, index) => {
        const strategy = plan[String(index)];
        if (!strategy || strategy === "keep") return;
        const columnValues = rows.map((row) => row[index] ?? "");
        // each column gets its own deterministic seed offset so the
        // shuffles / fakes differ between columns.
        const columnSeed = (seed + index * 1009) >>> 0;
        transformed.set(index, maskColumn(detected.get(String(index)) ?? null, columnValues, strategy, columnSeed, hashFn, options.customExpressions?.[String(index)]));
    });
    return {
        headers: [...headers],
        rows: rows.map((row, rowIndex) => row.map((cell, colIndex) => transformed.get(colIndex)?.[rowIndex] ?? cell)),
    };
}

/** Anonymize a CSV document — parse, mask, stringify. Pure. */
export function anonymizeCsvText(text: string, plan: AnonymizePlan, options: AnonymizeOptions = {}): string {
    const {headers, rows} = parseCsv(text);
    const masked = anonymizeTable(headers, rows, plan, options);
    return stringifyCsv(masked);
}

/* ── SQL DUMP MODE ─────────────────────────────────────────────────── */

/** One value token of a tuple: its span in the source + whether it is
 *  a single-quoted string literal (only literals are ever rewritten). */
interface ValueToken {
    start: number;
    end: number;
    isLiteral: boolean;
    /** the unquoted, ''-unescaped literal content. */
    inner: string;
}

/** One tuple of an INSERT: its paren span + its value tokens. */
interface InsertTuple {
    start: number;
    end: number;
    tokens: ValueToken[];
}

/** One parsed INSERT statement region: its span in the source text and
 *  the (table, columns, tuples) it carries — every span is ABSOLUTE so
 *  the rewriter can copy the untouched bytes verbatim. */
interface InsertRegion {
    start: number;
    /** the offset just past the VALUES keyword (tuples begin here). */
    valuesEnd: number;
    end: number;
    table: string;
    columns: string[];
    tuples: InsertTuple[];
}

/** Skip one single-quoted SQL literal (with '' doubling) starting at
 *  `i` (the opening quote); returns the index AFTER the closing quote. */
function skipSqlLiteral(sql: string, i: number): number {
    let j = i + 1;
    while (j < sql.length) {
        if (sql[j] === "'") {
            if (sql[j + 1] === "'") {
                j += 2;
                continue;
            }
            return j + 1;
        }
        j++;
    }
    return j;
}

/** Unquote "name" / `name` / [name] / bare — SQL-identifier style. */
function unquoteSqlIdent(raw: string): string {
    let s = raw.trim();
    if (
        (s.startsWith('"') && s.endsWith('"')) ||
        (s.startsWith("`") && s.endsWith("`")) ||
        (s.startsWith("[") && s.endsWith("]"))
    ) {
        s = s.slice(1, -1);
    }
    return s;
}

/** Parse one tuple's body into value tokens with ABSOLUTE spans. */
function parseTupleTokens(sql: string, bodyStart: number, bodyEnd: number): ValueToken[] {
    const tokens: ValueToken[] = [];
    let tokenStart = -1;
    let i = bodyStart;
    while (i <= bodyEnd) {
        const ch = i < bodyEnd ? sql[i] : ",";
        if (ch === "'") {
            // a literal OPENS its token here (the quote is part of it).
            if (tokenStart < 0) tokenStart = i;
            i = skipSqlLiteral(sql, i);
            continue;
        }
        if (ch === "," || i === bodyEnd) {
            if (tokenStart >= 0) {
                const raw = sql.slice(tokenStart, i).trim();
                const rawStart = tokenStart + (sql.slice(tokenStart, i).length - sql.slice(tokenStart, i).trimStart().length);
                const rawEnd = rawStart + raw.length;
                const isLiteral = raw.startsWith("'") && raw.endsWith("'") && raw.length >= 2;
                tokens.push({
                    start: rawStart,
                    end: rawEnd,
                    isLiteral,
                    inner: isLiteral ? raw.slice(1, -1).replace(/''/g, "'") : raw,
                });
                tokenStart = -1;
            }
            i++;
            continue;
        }
        if (tokenStart < 0 && !/\s/.test(ch)) tokenStart = i;
        i++;
    }
    return tokens;
}

/** Parse every INSERT \u2026 VALUES region of a dump (string-literal
 *  aware, tolerant of multi-row VALUES). Returns [] for dumps without
 *  INSERTs (or with column-less INSERTs, whose values cannot be mapped
 *  to columns and are therefore left verbatim). */
function parseInsertRegions(sql: string): InsertRegion[] {
    const regions: InsertRegion[] = [];
    const headRe = /INSERT\s+(?:OR\s+\w+\s+)?INTO\s+/gi;
    let m: RegExpExecArray | null;
    while ((m = headRe.exec(sql)) !== null) {
        let i = m.index + m[0].length;
        // the table name (quoted or bare, optional schema prefix).
        const nameMatch = /^((?:"[^"]+"|`[^`]+`|\[[^\]]+\]|[A-Za-z0-9_$.]+))/.exec(sql.slice(i));
        if (!nameMatch) continue;
        const table = unquoteSqlIdent((nameMatch[1]!.split(".").pop() ?? nameMatch[1]!));
        i += nameMatch[1]!.length;
        // skip whitespace.
        while (i < sql.length && /\s/.test(sql[i]!)) i++;
        // the optional column list — without it, values cannot be mapped
        // to columns, so the region is skipped (left verbatim).
        let columns: string[] | null = null;
        if (sql[i] === "(") {
            const close = sql.indexOf(")", i);
            if (close === -1) continue;
            columns = sql
                .slice(i + 1, close)
                .split(",")
                .map((c) => unquoteSqlIdent(c))
                .filter((c) => c.length > 0);
            i = close + 1;
            while (i < sql.length && /\s/.test(sql[i]!)) i++;
        }
        // the VALUES keyword.
        const valuesMatch = /^VALUES\s+/i.exec(sql.slice(i));
        if (!valuesMatch || !columns) continue;
        i += valuesMatch[0].length;
        const valuesEnd = i;
        // the tuples: ( \u2026 ) ( \u2026 ) ( \u2026 ) up to the statement's
        // semicolon (or EOF / the next statement boundary).
        const tuples: InsertTuple[] = [];
        while (i < sql.length) {
            const ch = sql[i]!;
            if (ch === "'") {
                i = skipSqlLiteral(sql, i);
                continue;
            }
            if (ch === "(") {
                const tupleStart = i;
                let depth = 1;
                i++;
                let bodyEnd = -1;
                while (i < sql.length && depth > 0) {
                    const c = sql[i]!;
                    if (c === "'") {
                        i = skipSqlLiteral(sql, i);
                        continue;
                    }
                    if (c === "(") depth++;
                    else if (c === ")") {
                        depth--;
                        if (depth === 0) bodyEnd = i;
                    }
                    i++;
                }
                if (bodyEnd === -1) break;
                tuples.push({start: tupleStart, end: bodyEnd, tokens: parseTupleTokens(sql, tupleStart + 1, bodyEnd)});
                continue;
            }
            if (ch === ";") {
                i++;
                break;
            }
            // anything else between tuples (commas, whitespace) just advances.
            i++;
        }
        if (tuples.length > 0) {
            regions.push({start: m.index, valuesEnd, end: i, table, columns, tuples});
        }
    }
    return regions;
}

/** One detected SQL-dump target (a table + its column list + the
 *  literal-only sample rows, so the SAME PII detection can run). */
export interface SqlDumpTarget {
    table: string;
    columns: string[];
    /** the tuples' unquoted values (a sample, capped). */
    samples: string[][];
}

/** Enumerate the dump's INSERT targets — one entry per distinct table,
 *  with its column list and sampled rows. Pure. */
export function detectSqlDumpTargets(sql: string): SqlDumpTarget[] {
    const regions = parseInsertRegions(sql);
    const byTable = new Map<string, SqlDumpTarget>();
    for (const region of regions) {
        const existing = byTable.get(region.table);
        const samples = region.tuples.map((tuple) => tuple.tokens.map((token) => token.inner));
        if (existing) {
            // append the samples (capped so a giant dump stays cheap).
            for (const row of samples) {
                if (existing.samples.length >= 200) break;
                existing.samples.push(row);
            }
            continue;
        }
        byTable.set(region.table, {table: region.table, columns: region.columns, samples});
    }
    return [...byTable.values()];
}

/** Re-escape one value as a single-quoted SQL literal. */
function quoteSqlLiteral(value: string): string {
    return `'${value.replace(/'/g, "''")}'`;
}

/**
 * Anonymize a SQL dump — ONLY the single-quoted string literals inside
 * INSERT \u2026 VALUES tuples are rewritten (per the "table.column"
 * plan); numbers, NULLs, schema, comments and every other statement
 * are copied VERBATIM (the rewriter walks absolute spans, so every
 * separator, newline and parenthesis between the rewritten literals is
 * the original byte). Pure.
 */
export function anonymizeSqlDump(sql: string, plan: AnonymizePlan, options: AnonymizeOptions = {}): string {
    const seed = options.seed ?? DEFAULT_ANONYMIZE_SEED;
    const hashFn = options.hashFn ?? fnv1aPseudonym;
    const regions = parseInsertRegions(sql);
    if (regions.length === 0) return sql;
    let out = "";
    let copied = 0;
    for (const region of regions) {
        // the PII kinds of this table's columns (over its own tuples).
        const detected = new Map(
            detectPiiColumns(region.columns, region.tuples.map((t) => t.tokens.map((tok) => tok.inner))).map((c) => [
                String(c.index),
                c.kind,
            ])
        );
        for (const tuple of region.tuples) {
            for (let colIndex = 0; colIndex < tuple.tokens.length; colIndex++) {
                const token = tuple.tokens[colIndex]!;
                // copy everything before the token verbatim.
                out += sql.slice(copied, token.start);
                copied = token.end;
                const column = region.columns[colIndex] ?? "";
                const strategy = plan[`${region.table}.${column}`];
                if (!strategy || strategy === "keep" || !token.isLiteral) {
                    out += sql.slice(token.start, token.end);
                    continue;
                }
                // mask the literal's content, per-column seeded.
                const columnSeed = (seed + colIndex * 1009 + hashStringLite(region.table)) >>> 0;
                const kind = detected.get(String(colIndex)) ?? null;
                const [value] = maskColumn(kind, [token.inner], strategy, columnSeed, hashFn, options.customExpressions?.[`${region.table}.${column}`]);
                out += quoteSqlLiteral(value!);
            }
        }
    }
    // everything after the last rewritten token (the rest of the dump).
    out += sql.slice(copied);
    return out;
}

/* ── CUSTOM STRATEGY — a sandboxed Python-expression evaluator ──────
 *
 * The "custom" strategy lets the user write ONE Python expression over
 * the incoming cell value — `value.lower()`, `value[:3] + "…"`,
 * `str(int(value) * 7)`. There is NO Python runtime behind it: a tiny
 * recursive-descent parser + evaluator right here walks a deliberately
 * small, closed subset of Python expressions (literals, `value`,
 * arithmetic, comparisons, and/or/not, the conditional expression,
 * indexing + slicing, an allowlist of str/list methods and of builtins).
 * Everything else is refused — by the gate below (before a word is
 * ever saved) and by the evaluator itself (a runtime error redacts the
 * value rather than leaking it). No eval, no Function, no imports, no
 * attribute escape hatches: `__` is refused outright, method names are
 * matched against a fixed allowlist, and names other than `value` /
 * True / False / None must be allowlisted builtins in call position.
 * Everything is pure and offline — the same pipeline applies the
 * transform per row that applies redact / hash / shuffle / fake. */

/** The hard length cap a custom expression must stay within. */
export const CUSTOM_ANONYMIZER_MAX_CHARS = 400;

/** One runtime value of the evaluator (Python-shaped). */
type PyValue = string | number | boolean | null | PyValue[];

/** One lexed token of the expression. */
interface PyToken {
    kind: "num" | "str" | "name" | "op";
    value: string;
}

/** Lex a Python expression: numbers, strings (backslash escapes), names
 *  and multi-char operators, skipping `#` comments. Throws on an
 *  unterminated string or a character the subset does not use. */
function lexPythonExpression(source: string): PyToken[] {
    const tokens: PyToken[] = [];
    let i = 0;
    while (i < source.length) {
        const ch = source[i]!;
        // whitespace rides between tokens.
        if (/\s/.test(ch)) {
            i++;
            continue;
        }
        // a `#` comment runs to the end of the line.
        if (ch === "#") {
            while (i < source.length && source[i] !== "\n") i++;
            continue;
        }
        // a string literal — backslash escapes only ('' doubling is SQL).
        if (ch === "'" || ch === '"') {
            let out = "";
            i++;
            let closed = false;
            while (i < source.length) {
                if (source[i] === "\\") {
                    const esc = source[i + 1] ?? "";
                    out += esc === "n" ? "\n" : esc === "t" ? "\t" : esc === "r" ? "\r" : esc === "0" ? "\0" : esc;
                    i += 2;
                    continue;
                }
                if (source[i] === ch) {
                    closed = true;
                    i++;
                    break;
                }
                out += source[i]!;
                i++;
            }
            if (!closed) throw new Error("the expression has an unterminated string literal");
            tokens.push({kind: "str", value: out});
            continue;
        }
        // a number literal.
        if (/[0-9]/.test(ch)) {
            const m = /^\d+(\.\d+)?([eE][+-]?\d+)?/.exec(source.slice(i))!;
            tokens.push({kind: "num", value: m[0]});
            i += m[0].length;
            continue;
        }
        // a name.
        if (/[A-Za-z_]/.test(ch)) {
            const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(source.slice(i))!;
            tokens.push({kind: "name", value: m[0]});
            i += m[0].length;
            continue;
        }
        // operators, longest first.
        const two = source.slice(i, i + 2);
        if (two === "**" || two === "//" || two === "<=" || two === ">=" || two === "==" || two === "!=" || two === ":=") {
            if (two === ":=") throw new Error("the walrus ':=' is not allowed — write a plain expression");
            tokens.push({kind: "op", value: two});
            i += 2;
            continue;
        }
        if ("+-*/%()[],:.<>".includes(ch)) {
            tokens.push({kind: "op", value: ch});
            i++;
            continue;
        }
        throw new Error(`the character "${ch}" is not part of the supported expression subset`);
    }
    return tokens;
}

/** One AST node of the parsed expression. */
type PyNode =
    | {t: "const"; v: PyValue}
    | {t: "name"; name: string}
    | {t: "bin"; op: string; l: PyNode; r: PyNode}
    | {t: "unary"; op: string; e: PyNode}
    | {t: "cond"; c: PyNode; a: PyNode; b: PyNode}
    | {t: "bool"; op: "and" | "or"; l: PyNode; r: PyNode}
    | {t: "not"; e: PyNode}
    | {t: "cmp"; op: string; l: PyNode; r: PyNode}
    | {t: "in"; neg: boolean; l: PyNode; r: PyNode}
    | {t: "index"; obj: PyNode; spec: {start?: PyNode; end?: PyNode; step?: PyNode; single: boolean; idx?: PyNode}}
    | {t: "method"; obj: PyNode; name: string; args: PyNode[]}
    | {t: "call"; name: string; args: PyNode[]}
    | {t: "list"; items: PyNode[]};

/** The string methods the evaluator implements (str values only). */
const PY_STRING_METHODS: ReadonlySet<string> = new Set([
    "lower", "upper", "strip", "lstrip", "rstrip", "title", "capitalize", "swapcase",
    "replace", "split", "startswith", "endswith", "zfill", "join",
]);
/** The list methods the evaluator implements (list values only). */
const PY_LIST_METHODS: ReadonlySet<string> = new Set(["index", "count"]);
/** The builtins callable in call position. */
const PY_BUILTINS: ReadonlySet<string> = new Set(["len", "str", "int", "float", "abs", "round", "min", "max", "bool"]);

/** The recursive-descent parser over the token stream. */
class PythonExpressionParser {
    private pos = 0;

    constructor(private readonly tokens: PyToken[]) {}

    /** The entry point — parses exactly one expression and requires the
     *  stream to be exhausted afterwards. */
    parse(): PyNode {
        const node = this.parseConditional();
        if (this.pos < this.tokens.length) {
            throw new Error(`unexpected "${this.tokens[this.pos]!.value}" after the expression — write a single expression`);
        }
        return node;
    }

    private peek(): PyToken | undefined {
        return this.tokens[this.pos];
    }

    private eat(kind: PyToken["kind"], value?: string): PyToken {
        const token = this.peek();
        if (!token || token.kind !== kind || (value !== undefined && token.value !== value)) {
            throw new Error(`expected ${value ?? kind} but found "${token?.value ?? "the end"}"`);
        }
        this.pos++;
        return token;
    }

    private at(value: string): boolean {
        const token = this.peek();
        return token !== undefined && (token.kind === "name" || token.kind === "op") && token.value === value;
    }

    /** conditional — `A if C else B` (lowest precedence, right-assoc). */
    private parseConditional(): PyNode {
        const a = this.parseOr();
        if (this.at("if")) {
            this.pos++;
            const c = this.parseOr();
            this.eat("name", "else");
            const b = this.parseConditional();
            return {t: "cond", c, a, b};
        }
        return a;
    }

    /** or. */
    private parseOr(): PyNode {
        let l = this.parseAnd();
        while (this.at("or")) {
            this.pos++;
            l = {t: "bool", op: "or", l, r: this.parseAnd()};
        }
        return l;
    }

    /** and. */
    private parseAnd(): PyNode {
        let l = this.parseNot();
        while (this.at("and")) {
            this.pos++;
            l = {t: "bool", op: "and", l, r: this.parseNot()};
        }
        return l;
    }

    /** not. */
    private parseNot(): PyNode {
        if (this.at("not")) {
            this.pos++;
            return {t: "not", e: this.parseNot()};
        }
        return this.parseComparison();
    }

    /** one comparison (`in` / `not in` included; chains are refused). */
    private parseComparison(): PyNode {
        const l = this.parseArith();
        for (const op of ["<=", ">=", "==", "!=", "<", ">"]) {
            if (this.at(op)) {
                this.pos++;
                return {t: "cmp", op, l, r: this.parseArith()};
            }
        }
        if (this.at("in")) {
            this.pos++;
            return {t: "in", neg: false, l, r: this.parseArith()};
        }
        if (this.at("not") && this.tokens[this.pos + 1]?.value === "in") {
            this.pos += 2;
            return {t: "in", neg: true, l, r: this.parseArith()};
        }
        return l;
    }

    /** additive arithmetic. */
    private parseArith(): PyNode {
        let l = this.parseTerm();
        while (this.at("+") || this.at("-")) {
            const op = this.tokens[this.pos]!.value;
            this.pos++;
            l = {t: "bin", op, l, r: this.parseTerm()};
        }
        return l;
    }

    /** multiplicative arithmetic (Python's `/` is float, `//` floors). */
    private parseTerm(): PyNode {
        let l = this.parseUnary();
        while (this.at("*") || this.at("/") || this.at("//") || this.at("%")) {
            const op = this.tokens[this.pos]!.value;
            this.pos++;
            l = {t: "bin", op, l, r: this.parseUnary()};
        }
        return l;
    }

    /** unary sign, then right-associative power. */
    private parseUnary(): PyNode {
        if (this.at("-") || this.at("+")) {
            const op = this.tokens[this.pos]!.value;
            this.pos++;
            return {t: "unary", op, e: this.parseUnary()};
        }
        return this.parsePower();
    }

    private parsePower(): PyNode {
        const base = this.parsePostfix();
        if (this.at("**")) {
            this.pos++;
            return {t: "bin", op: "**", l: base, r: this.parseUnary()};
        }
        return base;
    }

    /** postfix: indexing / slicing, then `.method(args)` chains. */
    private parsePostfix(): PyNode {
        let node = this.parsePrimary();
        for (;;) {
            if (this.at("[")) {
                this.pos++;
                node = {t: "index", obj: node, spec: this.parseIndexSpec()};
                continue;
            }
            if (this.at(".") && this.tokens[this.pos + 1]?.kind === "name") {
                this.pos++;
                const name = this.eat("name").value;
                this.eat("op", "(");
                const args: PyNode[] = [];
                if (!this.at(")")) {
                    do {
                        args.push(this.parseConditional());
                    } while (this.at(",") && (this.pos++, true));
                }
                this.eat("op", ")");
                node = {t: "method", obj: node, name, args};
                continue;
            }
            return node;
        }
    }

    /** the bracket content: a single index, or a slice with optional
     *  start / end / step (`[:3]`, `[1:]`, `[a:b:c]`, `[-2]`). */
    private parseIndexSpec(): {start?: PyNode; end?: PyNode; step?: PyNode; single: boolean; idx?: PyNode} {
        let start: PyNode | undefined;
        let end: PyNode | undefined;
        let step: PyNode | undefined;
        let hasColon = false;
        if (!this.at(":")) start = this.parseConditional();
        if (this.at(":")) {
            hasColon = true;
            this.pos++;
            if (!this.at("]") && !this.at(":")) end = this.parseConditional();
            if (this.at(":")) {
                this.pos++;
                if (!this.at("]")) step = this.parseConditional();
            }
        }
        this.eat("op", "]");
        if (!hasColon) return {single: true, idx: start};
        return {single: false, start, end, step};
    }

    /** literals, names, parenthesized expressions and lists. */
    private parsePrimary(): PyNode {
        const token = this.peek();
        if (!token) throw new Error("the expression ended unexpectedly");
        if (token.kind === "num") {
            this.pos++;
            return {t: "const", v: Number(token.value)};
        }
        if (token.kind === "str") {
            this.pos++;
            return {t: "const", v: token.value};
        }
        if (token.kind === "op" && token.value === "(") {
            this.pos++;
            const inner = this.parseConditional();
            this.eat("op", ")");
            return inner;
        }
        if (token.kind === "op" && token.value === "[") {
            this.pos++;
            const items: PyNode[] = [];
            if (!this.at("]")) {
                do {
                    items.push(this.parseConditional());
                } while (this.at(",") && (this.pos++, true));
            }
            this.eat("op", "]");
            return {t: "list", items};
        }
        if (token.kind === "name") {
            this.pos++;
            if (token.value === "True") return {t: "const", v: true};
            if (token.value === "False") return {t: "const", v: false};
            if (token.value === "None") return {t: "const", v: null};
            // a call position name must be an allowlisted builtin.
            if (this.at("(")) {
                if (!PY_BUILTINS.has(token.value)) {
                    throw new Error(`"${token.value}(...)" is not an allowed function — the builtins are: ${[...PY_BUILTINS].join(", ")}`);
                }
                this.pos++;
                const args: PyNode[] = [];
                if (!this.at(")")) {
                    do {
                        args.push(this.parseConditional());
                    } while (this.at(",") && (this.pos++, true));
                }
                this.eat("op", ")");
                return {t: "call", name: token.value, args};
            }
            return {t: "name", name: token.value};
        }
        throw new Error(`unexpected "${token.value}"`);
    }
}

/** Walk the AST for names / methods the subset does not admit (the
 *  gate's structural pass — the parser already refused unknown
 *  builtins; this pins bare names to `value` and methods to the
 *  allowlists, so nothing escapes the sandbox even in nested spots). */
function assertNodeAllowed(node: PyNode): void {
    switch (node.t) {
        case "name":
            if (node.name !== "value") {
                throw new Error(`the only variable is "value" — "${node.name}" is not defined`);
            }
            return;
        case "method":
            assertNodeAllowed(node.obj);
            if (!PY_STRING_METHODS.has(node.name) && !PY_LIST_METHODS.has(node.name)) {
                throw new Error(`the method ".${node.name}()" is not in the supported set`);
            }
            node.args.forEach(assertNodeAllowed);
            return;
        case "call":
            node.args.forEach(assertNodeAllowed);
            return;
        case "list":
            node.items.forEach(assertNodeAllowed);
            return;
        case "index":
            assertNodeAllowed(node.obj);
            for (const part of [node.spec.idx, node.spec.start, node.spec.end, node.spec.step]) {
                if (part) assertNodeAllowed(part);
            }
            return;
        case "bin":
            assertNodeAllowed(node.l);
            assertNodeAllowed(node.r);
            return;
        case "unary":
            assertNodeAllowed(node.e);
            return;
        case "cond":
            assertNodeAllowed(node.c);
            assertNodeAllowed(node.a);
            assertNodeAllowed(node.b);
            return;
        case "bool":
            assertNodeAllowed(node.l);
            assertNodeAllowed(node.r);
            return;
        case "not":
            assertNodeAllowed(node.e);
            return;
        case "cmp":
            assertNodeAllowed(node.l);
            assertNodeAllowed(node.r);
            return;
        case "in":
            assertNodeAllowed(node.l);
            assertNodeAllowed(node.r);
            return;
        case "const":
            return;
    }
}

/** Python truthiness: falsy = empty / zero / None / False. */
function pyTruthy(v: PyValue): boolean {
    if (v === null) return false;
    if (typeof v === "string") return v.length > 0;
    if (typeof v === "boolean") return v;
    if (Array.isArray(v)) return v.length > 0;
    return v !== 0;
}

/** Python str() of a runtime value. */
function pyStr(v: PyValue): string {
    if (v === null) return "None";
    if (typeof v === "boolean") return v ? "True" : "False";
    if (typeof v === "string") return v;
    if (Array.isArray(v)) return `[${v.map((item) => (typeof item === "string" ? `'${item}'` : pyStr(item))).join(", ")}]`;
    return String(v);
}

/** Python int(): truncates numbers toward zero, parses strings strictly. */
function pyInt(v: PyValue): number {
    if (typeof v === "boolean") return v ? 1 : 0;
    if (typeof v === "number") return Math.trunc(v);
    if (typeof v === "string") {
        if (/^[+-]?\d+$/.test(v.trim())) return parseInt(v.trim(), 10);
        throw new Error(`int("${v}") is not a valid integer`);
    }
    throw new Error("int() needs a number or a numeric string");
}

/** Python float(): strict numeric strings only. */
function pyFloat(v: PyValue): number {
    if (typeof v === "boolean") return v ? 1 : 0;
    if (typeof v === "number") return v;
    if (typeof v === "string") {
        if (/^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/.test(v.trim())) return Number(v.trim());
        throw new Error(`float("${v}") is not a valid number`);
    }
    throw new Error("float() needs a number or a numeric string");
}

/** Python's floor-division and modulo (the sign follows the divisor). */
function pyFloorDiv(a: number, b: number): number {
    if (b === 0) throw new Error("floor division by zero");
    return Math.floor(a / b);
}

function pyMod(a: number, b: number): number {
    if (b === 0) throw new Error("modulo by zero");
    return ((a % b) + b) % b;
}

/** Python indexing / slicing semantics (negative wrap, clamp, step). */
function pyIndex(obj: PyValue, spec: {start?: PyNode; end?: PyNode; step?: PyNode; single: boolean; idx?: PyNode}, env: PyValue): PyValue {
    const seq = obj;
    if (typeof seq !== "string" && !Array.isArray(seq)) {
        throw new Error("only strings and lists can be indexed");
    }
    const len = typeof seq === "string" ? seq.length : (seq as PyValue[]).length;
    const resolve = (node: PyNode | undefined): number | undefined => {
        if (node === undefined) return undefined;
        const n = evalNode(node, env);
        if (typeof n !== "number" || !Number.isInteger(n)) throw new Error("an index must be an integer");
        return n;
    };
    if (spec.single) {
        let i = resolve(spec.idx);
        if (i === undefined) throw new Error("an index is required");
        if (i < 0) i += len;
        if (i < 0 || i >= len) throw new Error("the index is out of range");
        return typeof seq === "string" ? seq[i]! : (seq as PyValue[])[i]!;
    }
    // a slice: defaults depend on the step's sign, negatives wrap, bounds clamp.
    const step = resolve(spec.step) ?? 1;
    if (step === 0) throw new Error("a slice step cannot be zero");
    // the given endpoints are tracked SEPARATELY from the defaults: Python
    // reads an explicit [-1] as "len-1", but its default stop for a
    // negative step is "all the way past the front" — a sentinel would
    // collide, so an absent end is -infinity here.
    const endGiven = resolve(spec.end);
    let start = step > 0 ? (resolve(spec.start) ?? 0) : (resolve(spec.start) ?? len - 1);
    let end = step > 0 ? (endGiven ?? len) : (endGiven ?? Number.NEGATIVE_INFINITY);
    if (start < 0) start += len;
    if (endGiven !== undefined && end < 0) end += len;
    // clamped to the legal window for the step's direction (Python keeps
    // out-of-range slices silent — they just come back shorter).
    start = Math.min(Math.max(start, step > 0 ? 0 : -1), step > 0 ? len : len - 1);
    end = Math.min(Math.max(end, step > 0 ? 0 : -1), step > 0 ? len : len - 1);
    const parts: PyValue[] = [];
    for (let i = start; step > 0 ? i < end : i > end; i += step) {
        parts.push(typeof seq === "string" ? seq[i]! : (seq as PyValue[])[i]!);
    }
    return typeof seq === "string" ? parts.join("") : parts;
}

/** Evaluate the AST for one incoming cell value. Throws on any
 *  Python-level error (the caller redacts); never touches anything
 *  outside its arguments. */
function evalNode(node: PyNode, env: PyValue): PyValue {
    switch (node.t) {
        case "const":
            return node.v;
        case "name":
            return env;
        case "list":
            return node.items.map((item) => evalNode(item, env));
        case "cond":
            return pyTruthy(evalNode(node.c, env)) ? evalNode(node.a, env) : evalNode(node.b, env);
        case "bool": {
            const l = evalNode(node.l, env);
            if (node.op === "and") return pyTruthy(l) ? evalNode(node.r, env) : l;
            return pyTruthy(l) ? l : evalNode(node.r, env);
        }
        case "not":
            return !pyTruthy(evalNode(node.e, env));
        case "cmp": {
            const l = evalNode(node.l, env);
            const r = evalNode(node.r, env);
            if (typeof l === "string" && typeof r === "string") {
                switch (node.op) {
                    case "<": return l < r;
                    case "<=": return l <= r;
                    case ">": return l > r;
                    case ">=": return l >= r;
                    case "==": return l === r;
                    case "!=": return l !== r;
                }
            }
            if ((typeof l === "number" || typeof l === "boolean") && (typeof r === "number" || typeof r === "boolean")) {
                const ln = typeof l === "boolean" ? Number(l) : l;
                const rn = typeof r === "boolean" ? Number(r) : r;
                switch (node.op) {
                    case "<": return ln < rn;
                    case "<=": return ln <= rn;
                    case ">": return ln > rn;
                    case ">=": return ln >= rn;
                    case "==": return ln === rn;
                    case "!=": return ln !== rn;
                }
            }
            if (typeof node.op === "string" && (node.op === "==" || node.op === "!=")) {
                const same = JSON.stringify(l) === JSON.stringify(r);
                return node.op === "==" ? same : !same;
            }
            throw new Error(`"${pyStr(l)}" and "${pyStr(r)}" cannot be compared`);
        }
        case "in": {
            const needle = evalNode(node.l, env);
            const haystack = evalNode(node.r, env);
            let found: boolean;
            if (typeof haystack === "string" && typeof needle === "string") {
                found = haystack.includes(needle);
            } else if (Array.isArray(haystack)) {
                found = haystack.some((item) => JSON.stringify(item) === JSON.stringify(needle));
            } else {
                throw new Error("`in` needs a string or a list on the right");
            }
            return node.neg ? !found : found;
        }
        case "unary": {
            const v = evalNode(node.e, env);
            if (typeof v === "boolean") return node.op === "-" ? (v ? -1 : 0) : (v ? 1 : 0);
            if (typeof v !== "number") throw new Error(`unary "${node.op}" needs a number`);
            return node.op === "-" ? -v : v;
        }
        case "bin": {
            const l = evalNode(node.l, env);
            const r = evalNode(node.r, env);
            const ln = typeof l === "boolean" ? Number(l) : l;
            const rn = typeof r === "boolean" ? Number(r) : r;
            if (node.op === "+") {
                if (typeof l === "string" && typeof r === "string") return l + r;
                if (typeof ln === "number" && typeof rn === "number") return ln + rn;
                if (Array.isArray(l) && Array.isArray(r)) return [...l, ...r];
                throw new Error(`"${pyStr(l)}" and "${pyStr(r)}" cannot be added (str() the number first)`);
            }
            if (node.op === "*") {
                if (typeof ln === "number" && typeof rn === "number") return ln * rn;
                if (typeof l === "string" && typeof rn === "number") {
                    if (rn < 0 || !Number.isInteger(rn)) throw new Error("a string can only repeat a whole, positive number of times");
                    return l.repeat(rn);
                }
                throw new Error("multiplication needs two numbers, or a string and a count");
            }
            if (typeof ln !== "number" || typeof rn !== "number") {
                throw new Error(`"${node.op}" needs numbers (str() a value first)`);
            }
            switch (node.op) {
                case "-": return ln - rn;
                case "/":
                    if (rn === 0) throw new Error("division by zero");
                    return ln / rn;
                case "//": return pyFloorDiv(ln, rn);
                case "%": return pyMod(ln, rn);
                case "**": return Math.pow(ln, rn);
            }
            throw new Error(`the operator "${node.op}" is not supported`);
        }
        case "index":
            return pyIndex(evalNode(node.obj, env), node.spec, env);
        case "call": {
            const args = node.args.map((arg) => evalNode(arg, env));
            switch (node.name) {
                case "len": {
                    const [a] = args;
                    if (typeof a === "string" || Array.isArray(a)) return a.length;
                    throw new Error("len() needs a string or a list");
                }
                case "str":
                    if (args.length !== 1) throw new Error("str() needs exactly one argument");
                    return pyStr(args[0]!);
                case "int":
                    if (args.length !== 1) throw new Error("int() needs exactly one argument");
                    return pyInt(args[0]!);
                case "float":
                    if (args.length !== 1) throw new Error("float() needs exactly one argument");
                    return pyFloat(args[0]!);
                case "abs": {
                    const [a] = args;
                    if (typeof a === "number") return Math.abs(a);
                    throw new Error("abs() needs a number");
                }
                case "round": {
                    const [a, digits] = args;
                    if (typeof a !== "number") throw new Error("round() needs a number");
                    const d = typeof digits === "number" ? Math.trunc(digits) : 0;
                    const factor = Math.pow(10, d);
                    return d === 0 ? Math.round(a) : Math.round(a * factor) / factor;
                }
                case "min":
                case "max": {
                    if (args.length === 0) throw new Error(`${node.name}() needs at least one number`);
                    const nums = args.map((a) => (typeof a === "number" ? a : (() => {
                        throw new Error(`${node.name}() needs numbers`);
                    })()));
                    return node.name === "min" ? Math.min(...nums) : Math.max(...nums);
                }
                case "bool":
                    return pyTruthy(args[0] ?? null);
            }
            throw new Error(`"${node.name}" is not an allowed function`);
        }
        case "method": {
            const obj = evalNode(node.obj, env);
            const args = node.args.map((arg) => evalNode(arg, env));
            if (typeof obj === "string" || Array.isArray(obj)) {
                const str = (arg: PyValue | undefined, what: string): string => {
                    if (typeof arg !== "string") throw new Error(`${node.name}() needs a string ${what}`);
                    return arg;
                };
                const intArg = (arg: PyValue | undefined, what: string): number => {
                    if (typeof arg !== "number" || !Number.isInteger(arg)) throw new Error(`${node.name}() needs an integer ${what}`);
                    return arg;
                };
                switch (node.name) {
                    case "join": {
                        const sep = typeof obj === "string" ? obj : (() => {
                            throw new Error("join() runs on the separator string");
                        })();
                        const list = args[0];
                        if (!Array.isArray(list)) throw new Error("join() needs the list as its argument");
                        return list.map((item) => (typeof item === "string" ? item : pyStr(item))).join(sep);
                    }
                    case "split": {
                        if (typeof obj !== "string") throw new Error("split() runs on strings");
                        const sep = args[0];
                        if (sep === undefined) return obj.trim().split(/\s+/).filter((part) => part.length > 0);
                        const parts = obj.split(str(sep, "separator")).map((part) => part as PyValue);
                        const maxsplit = args[1];
                        if (maxsplit !== undefined) {
                            const limit = intArg(maxsplit, "maxsplit");
                            if (limit >= 0 && parts.length > limit + 1) {
                                const head = parts.slice(0, limit);
                                const tailStr = obj.split(str(sep, "separator")).slice(limit).join(str(sep, "separator"));
                                return [...head, tailStr];
                            }
                        }
                        return parts;
                    }
                    case "replace": {
                        if (typeof obj !== "string") throw new Error("replace() runs on strings");
                        return obj.split(str(args[0], "to-replace")).join(str(args[1], "replacement"));
                    }
                    case "startswith":
                    case "endswith": {
                        if (typeof obj !== "string") throw new Error(`${node.name}() runs on strings`);
                        return node.name === "startswith" ? obj.startsWith(str(args[0], "prefix")) : obj.endsWith(str(args[0], "suffix"));
                    }
                    case "zfill": {
                        if (typeof obj !== "string") throw new Error("zfill() runs on strings");
                        const width = intArg(args[0], "width");
                        return obj.padStart(width, "0");
                    }
                    case "strip":
                    case "lstrip":
                    case "rstrip": {
                        if (typeof obj !== "string") throw new Error(`${node.name}() runs on strings`);
                        if (node.name === "strip") return obj.trim();
                        return node.name === "lstrip" ? obj.replace(/^\s+/, "") : obj.replace(/\s+$/, "");
                    }
                    case "lower":
                        return typeof obj === "string" ? obj.toLowerCase() : (() => {
                            throw new Error("lower() runs on strings");
                        })();
                    case "upper":
                        return typeof obj === "string" ? obj.toUpperCase() : (() => {
                            throw new Error("upper() runs on strings");
                        })();
                    case "title":
                        return typeof obj === "string" ? obj.replace(/\w\S*/g, (word) => word[0]!.toUpperCase() + word.slice(1).toLowerCase()) : (() => {
                            throw new Error("title() runs on strings");
                        })();
                    case "capitalize":
                        return typeof obj === "string" ? (obj[0] ? obj[0]!.toUpperCase() + obj.slice(1).toLowerCase() : obj) : (() => {
                            throw new Error("capitalize() runs on strings");
                        })();
                    case "swapcase":
                        return typeof obj === "string"
                            ? obj.replace(/[a-zA-Z]/g, (c) => (c === c.toLowerCase() ? c.toUpperCase() : c.toLowerCase()))
                            : (() => {
                                throw new Error("swapcase() runs on strings");
                            })();
                }
                // the list methods.
                if (Array.isArray(obj)) {
                    if (node.name === "index") {
                        const needle = args[0];
                        const at = obj.findIndex((item) => JSON.stringify(item) === JSON.stringify(needle));
                        if (at < 0) throw new Error("index(): the value is not in the list");
                        return at;
                    }
                    if (node.name === "count") {
                        const needle = args[0];
                        return obj.filter((item) => JSON.stringify(item) === JSON.stringify(needle)).length;
                    }
                }
            }
            throw new Error(`the method ".${node.name}()" is not in the supported set`);
        }
    }
}

/** A single-slot parse cache — the SAME expression is applied to every
 *  row of a column, so its AST is parsed once, not per value. */
let cachedExpressionSource = "";
let cachedExpressionResult: {node: PyNode | null; error?: string} = {node: null};

/** Parse a custom expression to its AST (null when it cannot be parsed —
 *  the thrown detail rides the gate's reason string). */
function parseCustomExpression(source: string): {node: PyNode | null; error?: string} {
    if (source === cachedExpressionSource) return cachedExpressionResult;
    let result: {node: PyNode | null; error?: string};
    try {
        const tokens = lexPythonExpression(source);
        if (tokens.length === 0) {
            result = {node: null, error: "the expression is empty"};
        } else {
            const parser = new PythonExpressionParser(tokens);
            const node = parser.parse();
            assertNodeAllowed(node);
            result = {node};
        }
    } catch (err) {
        result = {node: null, error: (err as Error).message};
    }
    cachedExpressionSource = source;
    cachedExpressionResult = result;
    return result;
}

/** The shared gate: every refusal reason a user can act on. The checks
 *  run BEFORE any expression is saved or exported (the dialog shows the
 *  reason live under the editor and refuses the Export button while a
 *  custom column is invalid). Pure. */
export function ValidateCustomAnonymizer(source: string): { ok: boolean; reason?: string } {
    const trimmed = (source ?? "").trim();
    if (!trimmed) {
        return {ok: false, reason: "Write a Python expression over `value` — e.g. value.lower() or value[:3] + \"…\"."};
    }
    if (trimmed.length > CUSTOM_ANONYMIZER_MAX_CHARS) {
        return {ok: false, reason: `The expression must stay within ${CUSTOM_ANONYMIZER_MAX_CHARS} characters (got ${trimmed.length}).`};
    }
    // ── the character-level refusals run on the comment-stripped text
    //    with string literals masked, so content never trips them.
    let masked = "";
    {
        let i = 0;
        while (i < trimmed.length) {
            const ch = trimmed[i]!;
            if (ch === "#") {
                while (i < trimmed.length && trimmed[i] !== "\n") i++;
                continue;
            }
            if (ch === "'" || ch === '"') {
                masked += '""';
                i++;
                while (i < trimmed.length && trimmed[i] !== ch) i++;
                i++;
                continue;
            }
            masked += ch;
            i++;
        }
    }
    if (masked.includes("__")) {
        return {ok: false, reason: "Dunder access (__) is not allowed — the sandbox exposes only `value` and the allowlisted methods."};
    }
    if (/(?<![=!<>:])=(?!=)/.test(masked)) {
        return {ok: false, reason: "Assignment is not allowed — write one expression that computes the new value."};
    }
    if (masked.includes(";")) {
        return {ok: false, reason: "Semicolons are not allowed — one single expression."};
    }
    if (masked.includes(":")) {
        // a colon is legal ONLY inside indexing/slicing brackets — any
        // other colon is statement syntax (if / for / def …).
        const colonOutsideBrackets = (() => {
            let d = 0;
            for (const ch of masked) {
                if (ch === "(" || ch === "[") d++;
                else if (ch === ")" || ch === "]") d--;
                else if (ch === ":" && d === 0) return true;
            }
            return false;
        })();
        if (colonOutsideBrackets) {
            return {ok: false, reason: "Statements (if / for / def blocks …) are not allowed — write one expression."};
        }
    }
    // ── keyword refusals: imports, dynamic execution, IO, statements.
    const forbiddenKeyword = /\b(import|from|def|class|for|while|with|try|except|finally|raise|assert|yield|lambda|global|nonlocal|del|pass|return|async|await|exec|eval|compile|open|input|breakpoint|exit|quit|help|globals|locals|vars|dir|getattr|setattr|delattr)\b/.exec(masked);
    if (forbiddenKeyword) {
        return {ok: false, reason: `"${forbiddenKeyword[0]}" is not allowed — the sandbox takes one pure expression over \`value\` (no imports, no IO, no statements).`};
    }
    // ── an identifier glued to a quote is a string prefix (f/r/b) — the
    //    subset only knows plain quotes.
    if (/\b[A-Za-z_]\w*(?=['"])/.test(masked)) {
        return {ok: false, reason: "String prefixes (f\"…\", r'…') are not supported — write plain quotes and + or str() instead."};
    }
    // ── a newline outside brackets breaks the one-expression rule.
    {
        let d = 0;
        let multiline = false;
        for (const ch of masked) {
            if (ch === "(" || ch === "[") d++;
            else if (ch === ")" || ch === "]") d--;
            else if (ch === "\n" && d === 0) multiline = true;
        }
        if (multiline) {
            return {ok: false, reason: "Keep the expression on one line (wrap long expressions in parentheses)."};
        }
    }
    // ── the expression must actually mention `value`.
    if (!/\bvalue\b/.test(masked)) {
        return {ok: false, reason: "The expression must reference `value` (the cell it transforms)."};
    }
    // ── and it must parse inside the supported subset.
    const parsed = parseCustomExpression(trimmed);
    if (!parsed.node) {
        return {ok: false, reason: `Not a supported Python expression — ${parsed.error}.`};
    }
    return {ok: true};
}

/** Apply one validated custom expression to one cell value. Returns the
 *  stringified Python result, or null when the expression errored on
 *  this value (the caller redacts — a failed transform never leaks the
 *  raw value). Pure; no fallback to eval of any kind. */
export function ApplyCustomAnonymizer(source: string, value: string): string | null {
    const parsed = parseCustomExpression(source);
    if (!parsed.node) return null;
    try {
        return pyStr(evalNode(parsed.node, value));
    } catch {
        return null;
    }
}

/** The generated Python wrapper the export bundle carries: the user's
 *  expression wrapped EXACTLY as `def <name>(value): return (<expr>)`,
 *  so the same transform runs identically in a real Python offline.
 *  The function name defaults to Transform; multi-column bundles pass
 *  a per-column name. Pure. */
export function BuildCustomTransformScript(source: string, functionName = "Transform"): string {
    const name = /^[A-Za-z_][A-Za-z0-9_]*$/.test(functionName) ? functionName : "Transform";
    return `def ${name}(value):\n    return (${(source ?? "").trim()})\n`;
}
