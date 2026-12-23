/**
 * pdf-single-page.ts — a MINIMAL, dependency-free PDF writer that
 * embeds one JPEG as the only object of a single-page document (the
 * Chart Preview's "export as PDF" path: the chart is rasterized to an
 * offscreen canvas, encoded as JPEG, and wrapped here — no PDF library,
 * no font subsetter, no new dependency).
 *
 * What it emits (PDF 1.4, seven indirect objects):
 *   1  Catalog → 2 Pages
 *   2  Pages → one Page (object 3)
 *   3  Page — MediaBox sized to the image (default: 96 dpi pixels →
 *      72 dpi points, i.e. × 0.75), Resources → one XObject (/Im0)
 *   4  Image XObject — the JPEG bytes verbatim behind /DCTDecode
 *      (PDF stores DCT streams untransformed, so the decoder IS the
 *      bytes we were handed)
 *   5  Content stream — `q W 0 0 H 0 0 cm /Im0 Do Q` (draw the image
 *      scaled to the full page)
 *   6  Info — /Producer + /Title (the chart name)
 *
 * The xref table and startxref offsets are computed over the EXACT
 * bytes written, so the file is structurally valid: every xref entry
 * points at its `N 0 obj` and the trailer's startxref points at the
 * `xref` keyword. Unit-tested byte-by-byte (see
 * __tests__/pdf-single-page.test.ts).
 */

/** The builder's input: one JPEG + the page geometry. */
export interface SinglePagePdfJpegInput {
    /** The raw JPEG bytes (a canvas.toBlob("image/jpeg") payload). */
    jpegBytes: Uint8Array;
    /** The image's width in pixels (the XObject's /Width). */
    widthPx: number;
    /** The image's height in pixels (the XObject's /Height). */
    heightPx: number;
    /** The page's width in PDF points (1/72 in). Default: px × 0.75
     *  (a 96 dpi bitmap mapped onto 72 dpi points). */
    pageWidthPt?: number;
    /** The page's height in PDF points. Default: px × 0.75. */
    pageHeightPt?: number;
    /** The document /Title (the chart name). */
    title?: string;
}

/** One byte chunk of the assembly (strings are ASCII here — the JPEG
 *  is the only binary payload). */
type PdfPart = Uint8Array | string;

/** Latin-1/ASCII encode a string to bytes (all our strings are ASCII). */
function asciiBytes(text: string): Uint8Array {
    const out = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) {
        out[i] = text.charCodeAt(i) & 0xff;
    }
    return out;
}

/** Escape a text string for a PDF literal (...) — backslashes and
 *  parens double up so the title can carry any characters. */
function pdfEscapeText(text: string): string {
    return text.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
}

/** Zero-pad a byte offset to the xref table's fixed 10 digits. */
function padXrefOffset(offset: number): string {
    return offset.toString().padStart(10, "0");
}

/**
 * Build the single-page PDF. Pure — bytes in, bytes out, no DOM, no
 * Node APIs, no state; unit-tested directly.
 */
export function buildSinglePagePdfJpeg(input: SinglePagePdfJpegInput): Uint8Array {
    const jpeg = input.jpegBytes;
    const widthPx = Math.max(1, Math.round(input.widthPx));
    const heightPx = Math.max(1, Math.round(input.heightPx));
    const pageW = Math.max(1, input.pageWidthPt ?? widthPx * (72 / 96));
    const pageH = Math.max(1, input.pageHeightPt ?? heightPx * (72 / 96));
    const title = pdfEscapeText(input.title ?? "Chart");

    // ── the content stream: paint /Im0 across the whole page. The cm
    //    matrix [w 0 0 h 0 0] maps the image's unit square onto the
    //    page's width/height in points.
    const contentOps = `q\n${pageW.toFixed(2)} 0 0 ${pageH.toFixed(2)} 0 0 cm\n/Im0 Do\nQ\n`;
    const contentBytes = asciiBytes(contentOps);

    // ── the object headers/bodies as ASCII parts; the JPEG bytes slot
    //    in as the one binary part between its stream markers.
    const catalogObj = "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n";
    const pagesObj = "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n";
    const pageObj =
        `3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW.toFixed(2)} ${pageH.toFixed(2)}] ` +
        `/Resources << /XObject << /Im0 4 0 R >> >> /Contents 5 0 R >>\nendobj\n`;
    const imageObjHead =
        `4 0 obj\n<< /Type /XObject /Subtype /Image /Width ${widthPx} /Height ${heightPx} ` +
        `/ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`;
    const imageObjTail = "\nendstream\nendobj\n";
    const contentObj =
        `5 0 obj\n<< /Length ${contentBytes.length} >>\nstream\n` + contentOps + "endstream\nendobj\n";
    const infoObj =
        `6 0 obj\n<< /Producer (Praxam chart export) /Title (${title}) >>\nendobj\n`;

    // ── assemble: track the byte offset of every object start so the
    //    xref entries can point at them exactly.
    const header = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
    const parts: PdfPart[] = [header];
    let offset = asciiBytes(header).length;
    const objectOffsets: number[] = [];
    const pushPart = (part: PdfPart) => {
        parts.push(part);
        offset += typeof part === "string" ? asciiBytes(part).length : part.length;
    };
    const beginObject = () => {
        objectOffsets.push(offset);
    };

    beginObject();
    pushPart(catalogObj);
    beginObject();
    pushPart(pagesObj);
    beginObject();
    pushPart(pageObj);
    beginObject();
    pushPart(imageObjHead);
    pushPart(jpeg);
    pushPart(imageObjTail);
    beginObject();
    pushPart(contentObj);
    beginObject();
    pushPart(infoObj);

    // ── the xref table (entries are EXACTLY 20 bytes: 10 offset digits,
    //    space, 5 generation digits, space, 2-char EOL) + trailer.
    const xrefOffset = offset;
    let xref = "xref\n0 7\n0000000000 65535 f \n";
    for (const objOffset of objectOffsets) {
        xref += `${padXrefOffset(objOffset)} 00000 n \n`;
    }
    const trailer =
        `trailer\n<< /Size 7 /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
    pushPart(xref);
    pushPart(trailer);

    // ── flatten the parts into the final byte buffer.
    const total = parts.reduce((sum, part) => sum + (typeof part === "string" ? asciiBytes(part).length : part.length), 0);
    const out = new Uint8Array(total);
    let at = 0;
    for (const part of parts) {
        const bytes = typeof part === "string" ? asciiBytes(part) : part;
        out.set(bytes, at);
        at += bytes.length;
    }
    return out;
}

/** Decode the built PDF's bytes back to a Latin-1 string — the tests'
 *  helper for asserting on the textual objects (the JPEG payload may
 *  mangle to replacement chars; only the ASCII regions are asserted). */
export function pdfBytesToLatin1(bytes: Uint8Array): string {
    let out = "";
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) {
        out += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
    }
    return out;
}
