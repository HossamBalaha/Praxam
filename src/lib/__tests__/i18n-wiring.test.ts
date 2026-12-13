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

    it("no source builds a t() key DYNAMICALLY (template literals or concatenation) — dynamically-built keys evade this guard and the type system (#72).", () => {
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
        const sources = collectSources(srcRoot).map((p) => ({path: p, text: readFileSync(p, "utf8")}));
        const unconsumed: string[] = [];
        for (const key of Object.keys(LANGUAGES.en.strings)) {
            const needle = `t("${key}")`;
            if (!sources.some((s) => s.text.includes(needle))) unconsumed.push(key);
        }
        expect(unconsumed, `dictionary keys nothing consumes: ${unconsumed.join(", ")}`).toEqual([]);
    });
});
