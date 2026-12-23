/**
 * ocr-lang-gate.test.ts — the OCR tool's language-pack gate contract
 * (src/lib/ocr-langs.ts): the nine-code tessdata 4.0.0_best allowlist
 * (the exact set the /api/ocr-lang route accepts and the dropdown shows),
 * the exact case-sensitive IsAllowedOcrLang match (no paths, no case
 * games, no non-strings), the pack file name + the canonical download
 * URL each code resolves to, the gzip magic-byte check the route
 * verifies every download with (0x1f 0x8b — an HTML error page can
 * never masquerade as a pack), the 30 MB cap + the transfer deadline
 * the route enforces, and the human labels / byte formatting the
 * confirm dialog renders.
 */
import {describe, expect, it} from "vitest";
import {
    FormatPackBytes,
    HasGzipMagicBytes,
    IsAllowedOcrLang,
    OCR_LANG_ALLOWLIST,
    OCR_LANG_DOWNLOAD_TIMEOUT_MS,
    OCR_LANG_LABELS,
    OCR_LANG_PACK_MAX_BYTES,
    OcrLangDownloadUrl,
    OcrLangFileName,
    type OcrLangCode,
} from "../ocr-langs";

describe("OCR_LANG_ALLOWLIST", () => {
    it("pins the nine tessdata 4.0.0_best codes, English first", () => {
        expect([...OCR_LANG_ALLOWLIST]).toEqual([
            "eng",
            "ar",
            "fra",
            "deu",
            "spa",
            "ita",
            "por",
            "rus",
            "chi_sim",
        ]);
        // English ships inside the app — it must lead the list.
        expect(OCR_LANG_ALLOWLIST[0]).toBe("eng");
    });

    it("labels every allowlisted code (the dropdown never renders a missing label)", () => {
        for (const lang of OCR_LANG_ALLOWLIST) {
            expect(typeof OCR_LANG_LABELS[lang]).toBe("string");
            expect(OCR_LANG_LABELS[lang].length).toBeGreaterThan(0);
        }
        expect(OCR_LANG_LABELS.eng).toBe("English");
        expect(OCR_LANG_LABELS.chi_sim).toBe("Chinese (Simplified)");
    });
});

describe("IsAllowedOcrLang — the route's POST gate", () => {
    it("accepts exactly the allowlisted codes", () => {
        for (const lang of OCR_LANG_ALLOWLIST) {
            expect(IsAllowedOcrLang(lang)).toBe(true);
        }
    });

    it("refuses case games, path fragments and extensions", () => {
        expect(IsAllowedOcrLang("ENG")).toBe(false);
        expect(IsAllowedOcrLang("Eng")).toBe(false);
        expect(IsAllowedOcrLang("eng.gz")).toBe(false);
        expect(IsAllowedOcrLang("eng.traineddata.gz")).toBe(false);
        expect(IsAllowedOcrLang("/eng")).toBe(false);
        expect(IsAllowedOcrLang("public/tesseract")).toBe(false);
        expect(IsAllowedOcrLang("../eng")).toBe(false);
        expect(IsAllowedOcrLang("eng ar")).toBe(false);
    });

    it("refuses unknown codes and non-string values outright", () => {
        expect(IsAllowedOcrLang("jpn")).toBe(false);
        expect(IsAllowedOcrLang("")).toBe(false);
        expect(IsAllowedOcrLang(undefined)).toBe(false);
        expect(IsAllowedOcrLang(null)).toBe(false);
        expect(IsAllowedOcrLang(42)).toBe(false);
        expect(IsAllowedOcrLang(["eng"])).toBe(false);
        expect(IsAllowedOcrLang({lang: "eng"})).toBe(false);
    });

    it("narrows to the OcrLangCode type for accepted values", () => {
        const lang: OcrLangCode = "deu";
        expect(IsAllowedOcrLang(lang)).toBe(true);
    });
});

describe("the pack file name + the canonical download URL", () => {
    it("resolves every code to <lang>.traineddata.gz under the 4.0.0_best CDN", () => {
        for (const lang of OCR_LANG_ALLOWLIST) {
            expect(OcrLangFileName(lang)).toBe(`${lang}.traineddata.gz`);
            expect(OcrLangDownloadUrl(lang)).toBe(
                `https://tessdata.projectnaptha.com/4.0.0_best/${lang}.traineddata.gz`
            );
        }
    });

    it("pins the exact URL shape (the route's download source)", () => {
        expect(OcrLangDownloadUrl("eng")).toBe(
            "https://tessdata.projectnaptha.com/4.0.0_best/eng.traineddata.gz"
        );
        expect(OcrLangDownloadUrl("chi_sim")).toBe(
            "https://tessdata.projectnaptha.com/4.0.0_best/chi_sim.traineddata.gz"
        );
    });
});

describe("HasGzipMagicBytes — the post-flight content check", () => {
    it("accepts a stream that starts with the gzip magic bytes 1f 8b", () => {
        expect(HasGzipMagicBytes(new Uint8Array([0x1f, 0x8b, 0x08, 0x00]))).toBe(true);
        expect(HasGzipMagicBytes(new Uint8Array([0x1f, 0x8b]))).toBe(true);
    });

    it("refuses anything else — an HTML error body never masquerades as a pack", () => {
        expect(HasGzipMagicBytes(new Uint8Array([0x1f, 0x8a]))).toBe(false);
        expect(HasGzipMagicBytes(new Uint8Array([0x8b, 0x1f]))).toBe(false);
        expect(HasGzipMagicBytes(new Uint8Array([0x3c, 0x21, 0x44, 0x4f]))).toBe(false);
        expect(HasGzipMagicBytes(new Uint8Array([0x50, 0x4b, 0x03, 0x04]))).toBe(false);
        expect(HasGzipMagicBytes(new Uint8Array([0x00, 0x00]))).toBe(false);
    });

    it("refuses buffers under two bytes outright", () => {
        expect(HasGzipMagicBytes(new Uint8Array([]))).toBe(false);
        expect(HasGzipMagicBytes(new Uint8Array([0x1f]))).toBe(false);
        expect(HasGzipMagicBytes(new Uint8Array([0x1f, 0x8b]).slice(0, 1))).toBe(false);
    });
});

describe("the size cap + the transfer deadline the route enforces", () => {
    it("caps a pack at 30 MB (the confirm dialog quotes the same number)", () => {
        expect(OCR_LANG_PACK_MAX_BYTES).toBe(30 * 1024 * 1024);
        expect(OCR_LANG_PACK_MAX_BYTES).toBeGreaterThan(15 * 1024 * 1024);
    });

    it("gives the whole transfer a bounded deadline (never a hanging socket)", () => {
        expect(OCR_LANG_DOWNLOAD_TIMEOUT_MS).toBe(120_000);
        expect(OCR_LANG_DOWNLOAD_TIMEOUT_MS).toBeGreaterThan(0);
    });
});

describe("FormatPackBytes — the confirm dialog's size note", () => {
    it("renders megabytes, kilobytes and plain bytes", () => {
        expect(FormatPackBytes(512)).toBe("512 B");
        expect(FormatPackBytes(2048)).toBe("2.0 KB");
        expect(FormatPackBytes(10 * 1024 * 1024)).toBe("10.0 MB");
        expect(FormatPackBytes(OCR_LANG_PACK_MAX_BYTES)).toBe("30.0 MB");
    });

    it("renders a dash for zero, non-finite or negative sizes", () => {
        expect(FormatPackBytes(0)).toBe("—");
        expect(FormatPackBytes(Number.NaN)).toBe("—");
        expect(FormatPackBytes(Number.POSITIVE_INFINITY)).toBe("—");
        expect(FormatPackBytes(-1)).toBe("—");
    });
});
