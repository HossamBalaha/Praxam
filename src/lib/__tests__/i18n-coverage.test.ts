import {describe, expect, it} from "vitest";
import {CountI18nCoverage, ListUntranslatedKeys} from "@/lib/i18n-coverage";
import {LANGUAGES} from "@/lib/i18n";

/**
 * i18n-coverage — unit tests for the coverage AUDIT heuristic.
 *
 * The audit is a PURE function over source strings: the fixtures
 * below are inline snippets that mirror the real call-site shapes
 * found in src/components and src/app (titles, aria-labels,
 * inline JSX children, variable assignments). No fixture reads the
 * filesystem — tree-wide scanning is the drift guard's job
 * (i18n-wiring.test.ts), not this one's.
 */

/** A fixture that mirrors a real menu-bar block: known keys, a repeated key, a comment, and a decoy split() call. */
const menuLikeFixture = [
  `
  <MenubarTrigger title={t("fileItemTriggerTip")}>{t("menuFile")}</MenubarTrigger>
  <MenubarTrigger title={t("editItemTriggerTip")}>{t("menuEdit")}</MenubarTrigger>
  // The save item reuses t("saveButton") — the same key, a second call site.
  <MenubarItem title={t("fileItemSaveTip")}>{t("saveButton")}</MenubarItem>
  const parts = header.split(" — ");
  <span>{t("saveButton")}</span>
  `,
];

/** A fixture that mirrors a dialog whose keys are NOT in the dictionary yet (the drift this audit exists to find). */
const untranslatedFixture = [
  `
  <DialogTitle>{t("themeDialogTitle")}</DialogTitle>
  <Button aria-label={t("themeApplyButton")}>OK</Button>
  <p>{t("themeDialogTitle")}</p>
  `,
];

/** A fixture whose only t() shape sits inside a plain string — the audit counts it (documented ceiling), decoys aside. */
const stringLiteralFixture = [
  `
  const help = 'Call t("menuHelp") from the translator to get the Help label.';
  const parts = value.split(" ");
  `,
];

describe("CountI18nCoverage (audit heuristic)", () => {
  it("counts every t(\"...\") call site — occurrences, not unique keys", () => {
    // saveButton appears three times (once inside a comment, twice in JSX): three call sites, one key.
    const coverage = CountI18nCoverage(menuLikeFixture);
    // The menu fixture holds eight call sites: three title attributes, four JSX children and one in-comment site.
    expect(coverage.total).toBe(8);
    // Every key in the fixture ships in both EN and AR, so all eight sites are translated.
    expect(coverage.translated).toBe(8);
  });

  it("reports call sites whose key is missing from the dictionary as untranslated", () => {
    // The untranslated fixture holds three call sites over two unknown keys.
    const coverage = CountI18nCoverage(untranslatedFixture);
    // All three sites are seen.
    expect(coverage.total).toBe(3);
    // None resolve to a dictionary entry, so none count as translated.
    expect(coverage.translated).toBe(0);
  });

  it("does not count look-alike calls such as split(\"…\") or .insert(\"…\") — only a standalone t identifier", () => {
    // The string-literal fixture contains one t("…") shape (inside a string) and one split("…") decoy.
    const coverage = CountI18nCoverage(stringLiteralFixture);
    // Only the in-string t("menuHelp") counts; the split(" ") decoy must not.
    expect(coverage.total).toBe(1);
    // menuHelp is a real dictionary key, so the single site is translated.
    expect(coverage.translated).toBe(1);
  });

  it("returns zeros for empty input", () => {
    // No sources means no call sites.
    expect(CountI18nCoverage([])).toEqual({total: 0, translated: 0});
  });

  it("mixes translated and untranslated sites in one pass", () => {
    // Combine both fixtures to prove the two counters move independently.
    const coverage = CountI18nCoverage([...menuLikeFixture, ...untranslatedFixture]);
    // Eleven call sites in total across the two fixtures.
    expect(coverage.total).toBe(11);
    // Only the eight dictionary-backed sites count as translated.
    expect(coverage.translated).toBe(8);
  });

  it("scores a full sweep of every shipped key as 100% translated", () => {
    // Build one giant source that calls t() once per dictionary key — the dictionary's own self-audit.
    const everyKeySource = Object.keys(LANGUAGES.en.strings).map((key) => `t("${key}")`).join("\n");
    // The sweep sees one call site per key.
    const coverage = CountI18nCoverage([everyKeySource]);
    // Total equals the dictionary size.
    expect(coverage.total).toBe(Object.keys(LANGUAGES.en.strings).length);
    // And every site resolves, because EN and AR carry the same key set.
    expect(coverage.translated).toBe(coverage.total);
  });
});

describe("ListUntranslatedKeys (audit helper)", () => {
  it("names each missing key once, in first-seen order", () => {
    // The untranslated fixture repeats themeDialogTitle; the list must deduplicate it.
    expect(ListUntranslatedKeys(untranslatedFixture)).toEqual(["themeDialogTitle", "themeApplyButton"]);
  });

  it("returns an empty list when every call site resolves", () => {
    // A fully-translated fixture has nothing to report.
    expect(ListUntranslatedKeys(menuLikeFixture)).toEqual([]);
  });

  it("keeps the two views consistent — untranslated sites equal total minus translated", () => {
    // Run both helpers over the combined fixtures.
    const sources = [...menuLikeFixture, ...untranslatedFixture];
    // The named missing keys are exactly the keys behind the untranslated sites.
    const coverage = CountI18nCoverage(sources);
    // Two distinct unknown keys cover the three untranslated sites.
    expect(coverage.total - coverage.translated).toBe(3);
    expect(ListUntranslatedKeys(sources).length).toBe(2);
  });
});
