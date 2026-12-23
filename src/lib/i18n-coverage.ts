/**
 * i18n-coverage.ts — the dictionary coverage AUDIT heuristic.
 *
 * The drift guard (src/lib/__tests__/i18n-wiring.test.ts) scans the
 * source tree at test time; this module exposes the SAME check as a
 * PURE function over source strings so scripts, code review or CI
 * jobs can ask "how much of this code is actually routed through
 * the translator?" without touching the filesystem.
 *
 * The heuristic mirrors the guard's assumptions exactly:
 *
 *   · a "call site" is the literal shape t("key") — the only form
 *     the type system permits for the translator (dynamic keys are
 *     rejected by the wiring test);
 *   · a call site is "translated" when its key carries a non-empty
 *     value in EVERY shipped locale — EN alone does not count,
 *     because a key missing from AR would render English inside an
 *     RTL shell;
 *   · text that merely LOOKS like a call site (a t("…") inside a
 *     comment or a string literal) still counts — the number is a
 *     heuristic ceiling, which is precisely what an audit wants.
 *
 * CountI18nCoverage(sources) returns {total, translated}; the
 * companion ListUntranslatedKeys(sources) names the offenders so an
 * audit can print them.
 */

import {LANGUAGES} from "./i18n";

/** The audit summary: call sites seen, and how many resolve in every locale. */
export interface I18nCoverageResult {
  total: number;
  translated: number;
}

/** The literal t("key") call-site shape — the same form the drift guard whitelists. */
const tCallSitePattern = /\bt\("([A-Za-z0-9]+)"\)/g;

/**
 * Collect every t("key") call-site key in the given source strings, in
 * order, duplicates included (each occurrence is one call site).
 */
function collectCallSiteKeys(sources: string[]): string[] {
  // Gather the keys across all sources into one ordered list.
  const siteKeys: string[] = [];
  // Scan each source string the caller handed over — no filesystem access, ever.
  for (const source of sources) {
    // matchAll walks a fresh internal matcher, so the shared /g pattern carries no state between sources.
    for (const match of source.matchAll(tCallSitePattern)) {
      // Push the captured key — group 1 is the identifier between the quotes.
      siteKeys.push(match[1]);
    }
  }
  // Hand back the ordered, duplicate-preserving call-site list.
  return siteKeys;
}

/** Build the set of keys that carry a non-empty value in EVERY locale (EN and AR both). */
function collectTranslatedKeys(): Set<string> {
  // Index the AR dictionary by key so membership + non-empty checks need no casts.
  const arValues = new Map(Object.entries(LANGUAGES.ar.strings));
  // Start from the EN key set — a key missing there is missing everywhere.
  const translatedKeys = new Set<string>();
  // A key counts only when AR translates it to a non-empty string; EN membership is implied by iteration.
  for (const key of Object.keys(LANGUAGES.en.strings)) {
    // Skip keys AR does not translate (absent or empty) — those render English in the RTL shell.
    if ((arValues.get(key) ?? "").length === 0) continue;
    // Record the fully-translated key.
    translatedKeys.add(key);
  }
  // Hand back the fully-translated key set.
  return translatedKeys;
}

/** Count the t("...") call sites in the given source strings vs the dictionary keys. */
export function CountI18nCoverage(sources: string[]): I18nCoverageResult {
  // Resolve the call-site keys once — the audit's unit of measurement.
  const siteKeys = collectCallSiteKeys(sources);
  // Resolve the fully-translated dictionary keys once — the audit's yardstick.
  const translatedKeys = collectTranslatedKeys();
  // Count the call sites whose key is translated in every locale.
  const translated = siteKeys.filter((key) => translatedKeys.has(key)).length;
  // Report total sites alongside the translated share.
  return {total: siteKeys.length, translated};
}

/** List the t("...") call-site keys that resolve in NO locale, unique, in first-seen order. */
export function ListUntranslatedKeys(sources: string[]): string[] {
  // Resolve the fully-translated dictionary keys once — anything outside them is a gap.
  const translatedKeys = collectTranslatedKeys();
  // Track keys already reported so the list stays unique.
  const reported = new Set<string>();
  // Collect the offending keys in call-site order.
  const missing: string[] = [];
  // Walk every call-site key the sources contain.
  for (const key of collectCallSiteKeys(sources)) {
    // Skip keys that resolve in every locale.
    if (translatedKeys.has(key)) continue;
    // Skip keys this audit already reported.
    if (reported.has(key)) continue;
    // Record the gap once, then keep scanning.
    reported.add(key);
    missing.push(key);
  }
  // Hand back the unique offenders, earliest call site first.
  return missing;
}
