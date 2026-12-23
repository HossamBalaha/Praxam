import {readFileSync, readdirSync, statSync} from "node:fs";
import {join, resolve} from "node:path";
import {describe, expect, it} from "vitest";
import {LANGUAGES} from "@/lib/i18n";

/**
 * i18n-wiring — the drift guard for the chrome-string dictionary. The
 * module's KEY WIRING STATUS doc claims every key is consumed; before
 * this guard, nothing checked that. A key added to the dictionary
 * (EN + AR) but never referenced by any component is dead weight that
 * LOOKS like translated chrome — the exact drift this test fails on.
 *
 * The scan is deliberately simple: every consumer goes through the
 * t("key") call shape (the useChromeLanguage translator), so each
 * dictionary key must appear as t("key") somewhere under src/. Keys
 * consumed through a computed name cannot exist (the translator's
 * parameter type is the literal key union).
 *
 * The guard runs BOTH WAYS: a t("key") call site whose key is missing
 * from EITHER locale renders English inside the RTL Arabic shell, so
 * the reverse test fails on any call site that resolves in no locale
 * (or in only one). The AR-quality describe block below locks the
 * translation layer itself: genuine Arabic script, surviving
 * {placeholders}, and code identifiers kept intact for RTL readers.
 */

/** Recursively collect the .ts/.tsx sources under a directory. */
function collectSources(dir: string, out: string[] = []): string[] {
    for (const entry of readdirSync(dir)) {
        const fullPath = join(dir, entry);
        const stats = statSync(fullPath);
        if (stats.isDirectory()) {
            collectSources(fullPath, out);
        } else if (/\.(ts|tsx)$/.test(entry)) {
            out.push(fullPath);
        }
    }
    return out;
}

describe("i18n dictionary wiring (drift guard)", () => {
    it("EN and AR carry the same key set (the type enforces it — verify the runtime shape too)", () => {
        const en = Object.keys(LANGUAGES.en.strings).sort();
        const ar = Object.keys(LANGUAGES.ar.strings).sort();
        expect(ar).toEqual(en);
    });

    it("no source builds a t() key DYNAMICALLY (template literals or concatenation) — dynamically-built keys evade this guard and the type system.", () => {
        const srcDir = resolve(__dirname, "../..");
        const sources = collectSources(srcDir).filter((p) => !p.includes("__tests__"));
        const offenders: string[] = [];
        // t(`prefix.${expr}`) — a template literal with interpolation.
        const dynamicTemplate = /\bt\(\s*[`"'][^`"']*[${]/;
        // t("prefix." + expr) — string concatenation inside the call.
        const dynamicConcat = /\bt\(\s*["'][^"']*["']\s*\+/;
        for (const file of sources) {
            const text = readFileSync(file, "utf-8");
            const lines = text.split("\n");
            lines.forEach((line, i) => {
                if (dynamicTemplate.test(line) || dynamicConcat.test(line)) {
                    offenders.push(`${file.replace(srcDir, "")}:${i + 1}`);
                }
            });
        }
        expect(offenders).toEqual([]);
    });

    it("every dictionary key is consumed as t(\"key\") somewhere in src/", () => {
        const srcRoot = resolve(__dirname, "../..");
        const sources = collectSources(srcRoot);
        // ONE PASS, THEN SET-DIFFERENCE: harvest every t("key") call
        // shape into a Set and subtract the dictionary from it. The old
        // shape re-scanned EVERY file's text for EVERY key (685 keys ×
        // ~1,000 files of substring searches), which pushed the test
        // past its 5 s default budget under a loaded runner and flaked
        // the suite on timeout alone. The call-site regex matches the
        // reverse guard's own shape exactly (keys are [A-Za-z0-9]+ —
        // verified), so the two guards stay symmetric.
        const consumed = new Set<string>();
        const callSite = /\bt\("([A-Za-z0-9]+)"\)/g;
        for (const file of sources) {
            const text = readFileSync(file, "utf8");
            for (const match of text.matchAll(callSite)) consumed.add(match[1]);
        }
        const unconsumed = Object.keys(LANGUAGES.en.strings).filter((key) => !consumed.has(key));
        expect(unconsumed, `dictionary keys nothing consumes: ${unconsumed.join(", ")}`).toEqual([]);
    }, 30_000);

    it("every t(\"key\") call site references a key that exists in BOTH locales (the reverse drift guard)", () => {
      // Resolve the src root the same way the sibling scans do.
      const srcRoot = resolve(__dirname, "../..");
      // Exclude the tests, the dictionary module and the audit module — their doc comments and fixtures ILLUSTRATE the t("key") shape without being call sites.
      const sources = collectSources(srcRoot).filter((p) => !p.includes("__tests__") && !p.endsWith("i18n.ts") && !p.endsWith("i18n-coverage.ts"));
      // Snapshot both runtime key sets once — membership checks below are O(1).
      const enKeys = new Set(Object.keys(LANGUAGES.en.strings));
      const arKeys = new Set(Object.keys(LANGUAGES.ar.strings));
      // The same literal call-site shape the forward guard whitelists.
      const callSite = /\bt\("([A-Za-z0-9]+)"\)/g;
      // Collect file+key offenders with enough context to fix them.
      const offenders: string[] = [];
      // Walk every scanned source and every t("key") occurrence in it.
      for (const file of sources) {
        // Read the file once and match all call sites in one pass.
        const text = readFileSync(file, "utf-8");
        for (const match of text.matchAll(callSite)) {
          // A call site is wired only when BOTH locales define its key.
          if (enKeys.has(match[1]) && arKeys.has(match[1])) continue;
          // Record the offender as path:line with the unresolved key.
          const line = text.slice(0, match.index ?? 0).split("\n").length;
          offenders.push(`${file.replace(srcRoot, "")}:${line} t("${match[1]}")`);
        }
      }
      // Fail with the full offender list — a partial list hides drift.
      expect(offenders, `t() call sites missing from EN and/or AR: ${offenders.join(", ")}`).toEqual([]);
    });
});

describe("i18n dictionary quality (AR)", () => {
  /** Keys whose AR value is intentionally identifier-only — empty today; list one when a genuine case appears. */
  const arabicScriptAllowlist: string[] = [];

  it("every AR value carries genuine Arabic script — no transliterated English, no untranslated EN copies", () => {
    // Any Arabic codepoint in the value marks it as translated script.
    const arabicScript = /[\u0600-\u06FF]/;
    // Collect the keys whose AR value has no Arabic script and is not allowlisted.
    const offenders = Object.entries(LANGUAGES.ar.strings)
      .filter(([key, value]) => !arabicScript.test(value) && !arabicScriptAllowlist.includes(key))
      .map(([key, value]) => `${key}: ${JSON.stringify(value)}`);
    // Fail with the value so the fix is obvious.
    expect(offenders, `AR values without Arabic script: ${offenders.join(", ")}`).toEqual([]);
  });

  it("every EN and AR value is a non-empty string", () => {
    // Collect empty or missing values from either locale.
    const offenders: string[] = [];
    // Check EN and AR symmetrically.
    for (const locale of ["en", "ar"] as const) {
      // Walk every entry of this locale's dictionary.
      for (const [key, value] of Object.entries(LANGUAGES[locale].strings)) {
        // An empty string renders as a blank label — always a bug.
        if (typeof value === "string" && value.length > 0) continue;
        // Record the offending locale+key.
        offenders.push(`${locale}.${key}`);
      }
    }
    // Fail listing every blank value.
    expect(offenders, `empty dictionary values: ${offenders.join(", ")}`).toEqual([]);
  });

  it("every {placeholder} in an EN value survives into the AR value — same tokens, same counts", () => {
    // The interpolation shape the components substitute ({n}, {m}, {q}, {root}, {kind}…).
    const placeholder = /\{[a-zA-Z]+\}/g;
    // Index the AR dictionary once — the loop below only reads it.
    const arStrings = new Map(Object.entries(LANGUAGES.ar.strings));
    // Collect keys whose placeholder multiset differs between locales.
    const offenders: string[] = [];
    // Compare EN against AR entry by entry.
    for (const [key, en] of Object.entries(LANGUAGES.en.strings)) {
      // Look the AR twin up in the prebuilt map so no index cast is needed.
      const ar = arStrings.get(key) ?? "";
      // Sort both token lists so order-independent comparison catches drops AND dups.
      const enTokens = (en.match(placeholder) ?? []).sort().join(",");
      const arTokens = (ar.match(placeholder) ?? []).sort().join(",");
      // Identical multisets mean the AR sentence still interpolates every value the EN one does.
      if (enTokens === arTokens) continue;
      // Record the key with both token lists.
      offenders.push(`${key}: en=[${enTokens}] ar=[${arTokens}]`);
    }
    // Fail with both sides so the missing token is visible.
    expect(offenders, `placeholder drift between EN and AR: ${offenders.join(", ")}`).toEqual([]);
  });

  it("code identifiers embedded in EN values (snake_case names, file extensions) survive VERBATIM in AR", () => {
    // snake_case identifiers (top_p, python_scripts) are API surface names — they must never be translated.
    const snakeCase = /[A-Za-z0-9]+(?:_[A-Za-z0-9]+)+/g;
    // Dot-led file extensions (.py, .rst, .tex) — capped length keeps prose abbreviations out.
    const extensionLike = /\.[A-Za-z][A-Za-z0-9]{0,7}/g;
    // Collect keys where an EN identifier is missing from the AR value.
    const offenders: string[] = [];
    // Walk the EN entries with their AR twins.
    const arStrings = new Map(Object.entries(LANGUAGES.ar.strings));
    for (const [key, en] of Object.entries(LANGUAGES.en.strings)) {
      // Every identifier token in the EN value, snake_case and extension-shaped alike.
      const tokens = [...en.matchAll(snakeCase), ...en.matchAll(extensionLike)];
      for (const token of tokens) {
        // The match offset — every matchAll result carries one, but the type is optional.
        const start = token.index ?? 0;
        // "e.g." / "i.e." / "Node.js" — a dot glued to a word is prose, not an extension; skip it.
        const before = start > 0 ? en[start - 1] : "";
        // Only standalone dot-led tokens count as extensions.
        if (token[0].startsWith(".") && /[A-Za-z0-9.]/.test(before)) continue;
        // The AR value must embed the identifier verbatim for RTL embedding to stay correct.
        if ((arStrings.get(key) ?? "").includes(token[0])) continue;
        // Record the key and the lost identifier.
        offenders.push(`${key}: "${token[0]}" missing from AR`);
      }
    }
    // Fail with every lost identifier.
    expect(offenders, `code identifiers lost in AR: ${offenders.join(", ")}`).toEqual([]);
  });
});
