/**
 * ocr-langs.ts — the pure gate behind the OCR tool's downloadable
 * language packs (src/components/toolbox/image-to-text.tsx +
 * /api/ocr-lang). The OCR engine (tesseract.js, fully offline — its
 * worker, WASM core and the English model ship inside the app) can load
 * additional tessdata language models; this module pins WHICH codes may
 * ever be downloaded, from WHERE, and how the downloaded bytes are
 * verified before they land in public/tesseract.
 *
 *  ▸ ALLOWLIST — the nine tessdata 4.0.0_best codes the route accepts
 *    (eng ships inside the app; the rest are optional downloads).
 *  ▸ MAGIC BYTES — a .traineddata.gz is a gzip member: 0x1f 0x8b. The
 *    route checks the first two bytes of every download before writing
 *    it, so a proxy page or an HTML error body can never masquerade
 *    as a language pack.
 *
 * Everything here is pure — no fetch, no fs. Unit-tested in
 * __tests__/ocr-lang-gate.test.ts; the route imports it, the component
 * imports the labels for its dropdown.
 */

/** The tessdata language codes the OCR tool knows (4.0.0_best set). */
export const OCR_LANG_ALLOWLIST = [
    "eng",
    "ar",
    "fra",
    "deu",
    "spa",
    "ita",
    "por",
    "rus",
    "chi_sim",
] as const;

/** One allowed language code. */
export type OcrLangCode = (typeof OCR_LANG_ALLOWLIST)[number];

/** The human label each code shows in the dropdown. */
export const OCR_LANG_LABELS: Record<OcrLangCode, string> = {
    eng: "English",
    ar: "Arabic",
    fra: "French",
    deu: "German",
    spa: "Spanish",
    ita: "Italian",
    por: "Portuguese",
    rus: "Russian",
    chi_sim: "Chinese (Simplified)",
};

/** Validate a requested language code against the allowlist — EXACT
 *  match, case-sensitive (tessdata codes are lowercase; "ENG", "eng.gz"
 *  and every path fragment are refused outright). Pure. */
export function IsAllowedOcrLang(raw: unknown): raw is OcrLangCode {
    return typeof raw === "string" && (OCR_LANG_ALLOWLIST as readonly string[]).includes(raw);
}

/** The pack file name a code downloads as (and the worker loads):
 *  `<lang>.traineddata.gz`, resolved under /tesseract/. Pure. */
export function OcrLangFileName(lang: OcrLangCode): string {
    return `${lang}.traineddata.gz`;
}

/** The canonical tessdata CDN URL a pack downloads from (the
 *  4.0.0_best line the vendored English model belongs to). Pure. */
export function OcrLangDownloadUrl(lang: OcrLangCode): string {
    return `https://tessdata.projectnaptha.com/4.0.0_best/${OcrLangFileName(lang)}`;
}

/** True when a byte stream starts with the gzip magic bytes
 *  (0x1f 0x8b — RFC 1952 §2.3.1). Short buffers can never be a pack, so
 *  anything under two bytes is refused. Pure. */
export function HasGzipMagicBytes(bytes: Uint8Array): boolean {
    if (bytes.length < 2) return false;
    return bytes[0] === 0x1f && bytes[1] === 0x8b;
}

/** The largest pack the route will ever accept (the 4.0.0_best models
 *  top out around 15 MB; the cap leaves headroom and stops a lying
 *  Content-Length or a hostile stream). Exported for the route + the
 *  confirm dialog's size note. */
export const OCR_LANG_PACK_MAX_BYTES = 30 * 1024 * 1024;

/** The whole transfer (headers + body) of one pack download must finish
 *  inside this budget — an upstream that trickles bytes forever loses. */
export const OCR_LANG_DOWNLOAD_TIMEOUT_MS = 120_000;

/** Human bytes for the confirm dialog ("12.3 MB"). Pure. */
export function FormatPackBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return "—";
    if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${bytes} B`;
}
