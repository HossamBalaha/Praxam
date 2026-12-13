import {readFileSync} from "node:fs";
import {resolve} from "node:path";
import {describe, expect, it} from "vitest";

/**
 * settings-index-drift — the guard against the settings-search index's
 * classic failure mode: the index is a HAND-MAINTAINED array whose
 * `label` strings must byte-match the SettingRow labels rendered in the
 * tabs; a row added without an index entry is INVISIBLE to search with
 * no error anywhere ("the settings-search index is hand-maintained — any
 * future SettingRow without an index entry is invisible to search").
 *
 * This test scans the actual component sources, extracts every rendered
 * row label — the STATIC <SettingRow label="…"> props AND the labels of
 * the DYNAMIC rows (inline row arrays whose object literals feed
 * label={<ident>.label} sites) — and fails listing the exact rows that
 * lack an entry; the drift is caught in CI the moment it happens, not
 * by a user who cannot find a setting.
 *
 * Guard history (each fix below was a real escape):
 *   1. The FIRST version of this guard matched ZERO rows (its
 *      /<SettingRow\b[^>]*?label="…/ regex cannot cross the `>` inside
 *      the icon={<Icon …/>} attribute that precedes label on every real
 *      row), so it passed vacuously and 4 genuinely unindexed settings
 *      rows shipped. The row extractor below is a small JSX-aware
 *      scanner: it walks the element's opening tag tracking quote state
 *      and JSX-expression brace depth, so attributes like
 *      icon={<X className="…"/>} (which contain both quotes and '>')
 *      no longer terminate the scan.
 *   2. The second version only saw STATIC label="…" props, so DYNAMIC
 *      rows (an inline array of {label: "…", …} objects mapped onto
 *      <SettingRow label={row.label}>) were silently skipped — and
 *      "Screenshot of the whole file" / "Screenshot of a dragged
 *      region" shipped unindexed. The dynamicRowLabels extractor below
 *      covers them, and indexLabels is bounded to the SETTINGS_INDEX
 *      array itself (an unbounded `label: "…"` scan would count the
 *      row arrays' own labels as index entries and make the dynamic
 *      assertion vacuous — the exact sin of fix 1).
 */
const FILES_WITH_ROWS = [
    "src/components/settings-dialog.tsx",
    "src/components/settings/collaboration-tab.tsx",
    "src/components/settings/focus-tab.tsx",
];

/** Static SettingRow labels from the source (label="…"); dynamic
 *  label={…} props are handled by dynamicRowLabels below. */
function rowLabels(source: string): string[] {
    const out: string[] = [];
    let i = source.indexOf("<SettingRow");
    while (i !== -1) {
        let j = i + "<SettingRow".length;
        let quote: string | null = null;
        let depth = 0;
        const buf: string[] = [];
        while (j < source.length) {
            const ch = source[j];
            if (quote) {
                buf.push(ch);
                if (ch === quote && source[j - 1] !== "\\") quote = null;
                j += 1;
                continue;
            }
            if (ch === "\"" || ch === "'" || ch === "`") {
                quote = ch;
                buf.push(ch);
                j += 1;
                continue;
            }
            if (ch === "{") depth += 1;
            if (ch === "}") depth -= 1;
            if (ch === ">" && depth === 0) break;
            buf.push(ch);
            j += 1;
        }
        const attrs = buf.join("");
        const m = /\blabel="((?:[^"\\]|\\.)*)"/.exec(attrs);
        if (m) out.push(m[1].replace(/\\"/g, "\""));
        i = source.indexOf("<SettingRow", j);
    }
    return out;
}

/** Labels of the DYNAMIC SettingRow rows: inline array literals
 *  (`( [ {label: "…", …}, … ] )`, optionally `as const` / `as {…}[]`)
 *  whose .map(<ident> => …) body renders a <SettingRow> with
 *  label={<ident>.label}. Every string `label:` property in such an
 *  array is a rendered row label. Option arrays that feed buttons /
 *  dropdown items (no <SettingRow label={…}> in the mapped body) are
 *  deliberately NOT rows and stay unflagged. */
function dynamicRowLabels(source: string): string[] {
    const out: string[] = [];
    const sites = /\(\s*\[/g;
    let site: RegExpExecArray | null;
    while ((site = sites.exec(source))) {
        const i = site.index + site[0].length;
        // 1) Scan to the array literal's closing "]" (quote-aware, so
        //    hints containing quotes or brackets cannot end it early).
        let j = i;
        let depth = 1;
        let quote: string | null = null;
        // A tiny quote/comment-aware scanner: line + block comments are
        // skipped wholesale (row arrays carry COMMENTS between their
        // elements, and those comments contain apostrophes and even
        // unpaired quotes — `the navbar")` — that must not derail the
        // bracket tracking), and only " / ` open strings (the enforced
        // double-quote style; a bare apostrophe is prose, not a string).
        while (j < source.length && depth > 0) {
            const ch = source[j];
            if (quote) {
                if (ch === quote && source[j - 1] !== "\\") quote = null;
                j += 1;
                continue;
            }
            if (ch === "/" && source[j + 1] === "/") {
                const nl = source.indexOf("\n", j);
                j = nl === -1 ? source.length : nl;
                continue;
            }
            if (ch === "/" && source[j + 1] === "*") {
                const end = source.indexOf("*/", j);
                j = end === -1 ? source.length : end + 2;
                continue;
            }
            if (ch === "\"" || ch === "`") {
                quote = ch;
                j += 1;
                continue;
            }
            if (ch === "[") depth += 1;
            if (ch === "]") depth -= 1;
            j += 1;
        }
        // 2) The closing "]" must be followed by an optional type
        //    assertion and ").map(" — i.e. this array feeds a map.
        const after = source.slice(j, j + 600);
        const close = after.indexOf(").map(");
        if (close !== -1 && /^\s*(as[\s\S]*)?$/.test(after.slice(0, close))) {
            const mapAt = j + close + ").map(".length;
            const param = /^\(\s*(\w+)\s*\)\s*=>/.exec(source.slice(mapAt, mapAt + 120));
            // 3) The mapped body must render a SettingRow labelled from
            //    THIS array's objects (label={<ident>.label}).
            const body = source.slice(mapAt, mapAt + 1600);
            if (param && body.includes("<SettingRow") && body.includes(`label={${param[1]}.label}`)) {
                const seg = source.slice(i, j);
                const re = /\blabel:\s*"((?:[^"\\]|\\.)*)"/g;
                let m: RegExpExecArray | null;
                while ((m = re.exec(seg))) out.push(m[1].replace(/\\"/g, "\""));
            }
        }
    }
    return out;
}

/** The index's labels — `label: "…"` properties of the entries INSIDE
 *  the SETTINGS_INDEX array literal only (anywhere in the entry object,
 *  not only line-anchored: short entries share a line with their key).
 *  Bounded on purpose: an unbounded scan would also collect the row
 *  arrays' own `label: "…"` strings and the dynamic-row assertion
 *  would pass vacuously. */
function indexLabels(source: string): Set<string> {
    const out = new Set<string>();
    const start = source.indexOf("const SETTINGS_INDEX");
    if (start === -1) return out;
    // The "[" of the array LITERAL — not the brackets of the
    // `: SettingIndexEntry[]` type annotation that precedes it.
    const eq = source.indexOf("=", start);
    if (eq === -1) return out;
    const open = source.indexOf("[", eq);
    if (open === -1) return out;
    let depth = 0;
    let quote: string | null = null;
    let end = -1;
    // Quote + comment aware (same rules as dynamicRowLabels): the
    // entries' comments may contain apostrophes and unpaired quotes.
    for (let j = open; j < source.length; j++) {
        const ch = source[j];
        if (quote) {
            if (ch === quote && source[j - 1] !== "\\") quote = null;
            continue;
        }
        if (ch === "/" && source[j + 1] === "/") {
            const nl = source.indexOf("\n", j);
            if (nl === -1) break;
            j = nl;
            continue;
        }
        if (ch === "/" && source[j + 1] === "*") {
            const stop = source.indexOf("*/", j);
            if (stop === -1) break;
            j = stop + 1;
            continue;
        }
        if (ch === "\"" || ch === "`") {
            quote = ch;
            continue;
        }
        if (ch === "[") depth += 1;
        if (ch === "]") {
            depth -= 1;
            if (depth === 0) {
                end = j;
                break;
            }
        }
    }
    if (end === -1) return out;
    const span = source.slice(open, end);
    const re = /\blabel:\s*"((?:[^"\\]|\\.)*)"/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(span))) out.add(m[1].replace(/\\"/g, "\""));
    return out;
}

describe("settings search index drift guard", () => {
    it("every static SettingRow label has a SETTINGS_INDEX entry", () => {
        const dialogSource = readFileSync(resolve(process.cwd(), "src/components/settings-dialog.tsx"), "utf-8");
        const indexed = indexLabels(dialogSource);
        expect(indexed.size, "the index label extractor must find real entries (a zero means the guard is vacuous again)").toBeGreaterThan(100);
        const missing: string[] = [];
        for (const file of FILES_WITH_ROWS) {
            const source = readFileSync(resolve(process.cwd(), file), "utf-8");
            const rows = rowLabels(source);
            expect(rows.length, `${file}: the row extractor must find SettingRow labels (a zero means the guard is vacuous again)`).toBeGreaterThan(0);
            for (const label of rows) {
                if (!indexed.has(label)) missing.push(`${file}: "${label}"`);
            }
        }
        expect(missing, `SettingRow labels missing from SETTINGS_INDEX (search cannot find them):\n${missing.join("\n")}`).toEqual([]);
    });

    it("every DYNAMIC row-array label has a SETTINGS_INDEX entry", () => {
        const dialogSource = readFileSync(resolve(process.cwd(), "src/components/settings-dialog.tsx"), "utf-8");
        const indexed = indexLabels(dialogSource);
        const missing: string[] = [];
        for (const file of FILES_WITH_ROWS) {
            const source = readFileSync(resolve(process.cwd(), file), "utf-8");
            for (const label of dynamicRowLabels(source)) {
                if (!indexed.has(label)) missing.push(`${file}: "${label}"`);
            }
        }
        expect(missing, `Dynamic row labels (inline row arrays feeding label={…}) missing from SETTINGS_INDEX:\n${missing.join("\n")}`).toEqual([]);
    });

    it("the dynamic-row extractor sees the real inline row arrays (not vacuous)", () => {
        const dialogSource = readFileSync(resolve(process.cwd(), "src/components/settings-dialog.tsx"), "utf-8");
        const dynamic = dynamicRowLabels(dialogSource);
        // The three capture kinds, the naming-style rows and the whole
        // quick-action switch family all ride inline row arrays.
        for (const label of [
            "Screenshot of the IDE window",
            "Screenshot of the whole file",
            "Screenshot of a dragged region",
            "Variables",
            "Dict keys / JSON fields",
            "Command palette",
            "Keyboard shortcuts",
        ]) {
            expect(dynamic, `the extractor must see the dynamic row "${label}"`).toContain(label);
        }
        expect(dynamic.length).toBeGreaterThan(30);
    });

    it("the dynamic-row extractor does not swallow dropdown-option arrays", () => {
        // The collaboration tab's "Rotate password every" presets are
        // BUTTONS (option arrays), not SettingRow labels — they must
        // stay out of the row-label net.
        const collabSource = readFileSync(resolve(process.cwd(), "src/components/settings/collaboration-tab.tsx"), "utf-8");
        const dynamic = dynamicRowLabels(collabSource);
        expect(dynamic).toEqual([]);
    });

    it("the index lives in the dialog source with labels to compare", () => {
        const dialogSource = readFileSync(resolve(process.cwd(), "src/components/settings-dialog.tsx"), "utf-8");
        expect(dialogSource).toContain("SETTINGS_INDEX");
        expect(indexLabels(dialogSource).size).toBeGreaterThan(100);
    });
});
