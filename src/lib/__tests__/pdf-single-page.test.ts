/**
 * pdf-single-page.test.ts — the minimal PDF writer's byte contract
 * (src/lib/pdf-single-page.ts): the header, the xref table's exact
 * offsets, the trailer's startxref, the embedded JPEG stream stored
 * VERBATIM behind /DCTDecode, and the page/content geometry.
 */
import {describe, expect, it} from "vitest";
import {buildSinglePagePdfJpeg, pdfBytesToLatin1} from "../pdf-single-page";

/** A REAL 8×6 JPEG (PIL, quality 90) — the fixture must be a decodable
 *  image, not just bytes, so the stream tests exercise a real codec
 *  payload (SOI/APP0/DQT/SOF0/DHT/SOS/…/EOI marker walk included). */
const REAL_JPEG_B64 =
    "/9j/4AAQSkZJRgABAQAAAQABAAD/2wBDAAMCAgMCAgMDAwMEAwMEBQgFBQQEBQoHBwYIDAoMDAsKCwsNDhIQDQ4RDgsLEBYQERMUFRUVDA8XGBYUGBIUFRT/2wBDAQMEBAUEBQkFBQkUDQsNFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBT/wAARCAAGAAgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwClRRRX9kH8nn//2Q==";

/** Base64 → bytes (btoa-free so the node test env works). */
function b64ToBytes(b64: string): Uint8Array {
    const bin = Buffer.from(b64, "base64");
    return new Uint8Array(bin);
}

/** Extract the object-4 image stream's bytes (between `stream\n` and
 *  `\nendstream` inside the object). */
function extractImageStream(pdf: Uint8Array, jpegLength: number): Uint8Array {
    const text = pdfBytesToLatin1(pdf);
    const streamAt = text.indexOf("4 0 obj");
    const streamStart = text.indexOf("stream\n", streamAt) + "stream\n".length;
    return pdf.subarray(streamStart, streamStart + jpegLength);
}

/** Walk a baseline JPEG's marker structure — SOI, then length-prefixed
 *  segments (APPn / DQT / SOF / DHT / SOS), then entropy data ending in
 *  EOI. A payload that survives this walk decodes as a JPEG. */
function jpegMarkerWalkOk(jpeg: Uint8Array): boolean {
    if (jpeg.length < 4) return false;
    if (jpeg[0] !== 0xff || jpeg[1] !== 0xd8) return false; // SOI
    let i = 2;
    let sawSos = false;
    while (i + 4 <= jpeg.length) {
        if (jpeg[i] !== 0xff) return false; // markers are FF-prefixed
        const marker = jpeg[i + 1]!;
        if (marker === 0xd9) return sawSos; // EOI — only after SOS
        if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
            i += 2; // standalone markers
            continue;
        }
        const len = (jpeg[i + 2]! << 8) | jpeg[i + 3]!;
        if (len < 2) return false;
        if (marker === 0xda) {
            // SOS: entropy-coded data runs to the EOI (FFD9).
            sawSos = true;
            const eoi = jpeg.length - 2;
            return jpeg[eoi] === 0xff && jpeg[eoi + 1] === 0xd9;
        }
        i += 2 + len;
    }
    return false;
}

describe("buildSinglePagePdfJpeg — header + trailer envelope", () => {
    const jpeg = b64ToBytes(REAL_JPEG_B64);
    const pdf = buildSinglePagePdfJpeg({jpegBytes: jpeg, widthPx: 8, heightPx: 6, title: "Sales chart"});
    const text = pdfBytesToLatin1(pdf);

    it("starts with the %PDF-1.4 header + binary comment line", () => {
        expect(text.startsWith("%PDF-1.4\n%")).toBe(true);
        // the binary comment line holds four high-bit bytes then a newline.
        expect(pdf[9]).toBe(0x25); // the comment line's %
        expect(pdf[10]).toBe(0xe2);
        expect(pdf[14]).toBe(0x0a);
    });

    it("ends with the trailer's startxref + %%EOF", () => {
        expect(text.trimEnd().endsWith("%%EOF")).toBe(true);
        expect(text).toContain("trailer");
        expect(text).toMatch(/startxref\n\d+\n%%EOF/);
    });
});

describe("buildSinglePagePdfJpeg — the xref table's byte structure", () => {
    const jpeg = b64ToBytes(REAL_JPEG_B64);
    const pdf = buildSinglePagePdfJpeg({jpegBytes: jpeg, widthPx: 8, heightPx: 6});
    const text = pdfBytesToLatin1(pdf);

    it("declares 7 entries (the free head + six objects)", () => {
        expect(text).toContain("xref\n0 7\n");
        expect(text).toContain("0000000000 65535 f \n");
    });

    it("every xref entry is 20 bytes and points at its `N 0 obj`", () => {
        const xrefAt = text.indexOf("xref\n");
        const tableStart = xrefAt + "xref\n0 7\n".length;
        // the first entry is the free head; objects 1..6 follow.
        for (let obj = 1; obj <= 6; obj++) {
            const entryAt = tableStart + obj * 20;
            const entry = text.slice(entryAt, entryAt + 20);
            expect(entry).toMatch(/^\d{10} 00000 n \n$/);
            const offset = parseInt(entry.slice(0, 10), 10);
            // the offset points at this object's declaration, in bytes.
            const at = pdfBytesToLatin1(pdf.subarray(offset, offset + 7));
            expect(at).toBe(`${obj} 0 obj`);
        }
    });

    it("startxref points exactly at the xref keyword", () => {
        const start = /startxref\n(\d+)\n/.exec(pdfBytesToLatin1(pdf))!;
        const offset = parseInt(start[1]!, 10);
        expect(pdfBytesToLatin1(pdf.subarray(offset, offset + 4))).toBe("xref");
    });
});

describe("buildSinglePagePdfJpeg — the embedded JPEG stream", () => {
    const jpeg = b64ToBytes(REAL_JPEG_B64);
    const pdf = buildSinglePagePdfJpeg({jpegBytes: jpeg, widthPx: 8, heightPx: 6});
    const text = pdfBytesToLatin1(pdf);

    it("stores the JPEG bytes VERBATIM behind /DCTDecode with the right /Length", () => {
        expect(text).toContain("/Filter /DCTDecode");
        expect(text).toContain(`/Length ${jpeg.length}`);
        const stream = extractImageStream(pdf, jpeg.length);
        // byte-for-byte equality — the PDF carries the exact payload.
        expect(stream.length).toBe(jpeg.length);
        expect(Buffer.from(stream).equals(Buffer.from(jpeg))).toBe(true);
        // the stream is followed by endstream/endobj.
        const after = pdfBytesToLatin1(pdf.subarray(extractImageStream(pdf, jpeg.length).byteOffset + jpeg.length));
        expect(after.startsWith("\nendstream")).toBe(true);
    });

    it("the embedded stream is a structurally decodable JPEG (marker walk)", () => {
        const stream = extractImageStream(pdf, jpeg.length);
        expect(jpegMarkerWalkOk(stream)).toBe(true);
    });

    it("declares the image's pixel geometry in the XObject", () => {
        expect(text).toContain("/Subtype /Image");
        expect(text).toContain("/Width 8");
        expect(text).toContain("/Height 6");
        expect(text).toContain("/ColorSpace /DeviceRGB");
        expect(text).toContain("/BitsPerComponent 8");
    });
});

describe("buildSinglePagePdfJpeg — page geometry + content stream", () => {
    const jpeg = b64ToBytes(REAL_JPEG_B64);

    it("sizes the MediaBox to the image at 96dpi→72dpi (px × 0.75)", () => {
        const text = pdfBytesToLatin1(buildSinglePagePdfJpeg({jpegBytes: jpeg, widthPx: 800, heightPx: 600}));
        expect(text).toContain("/MediaBox [0 0 600.00 450.00]");
    });

    it("honors an explicit page size in points", () => {
        const text = pdfBytesToLatin1(
            buildSinglePagePdfJpeg({jpegBytes: jpeg, widthPx: 800, heightPx: 600, pageWidthPt: 595.28, pageHeightPt: 841.89})
        );
        expect(text).toContain("/MediaBox [0 0 595.28 841.89]");
    });

    it("the content stream paints /Im0 across the full page", () => {
        const text = pdfBytesToLatin1(buildSinglePagePdfJpeg({jpegBytes: jpeg, widthPx: 800, heightPx: 600}));
        expect(text).toContain("q\n600.00 0 0 450.00 0 0 cm\n/Im0 Do\nQ\n");
    });
});

describe("buildSinglePagePdfJpeg — metadata", () => {
    it("carries the producer + an escaped title", () => {
        const jpeg = b64ToBytes(REAL_JPEG_B64);
        const text = pdfBytesToLatin1(buildSinglePagePdfJpeg({jpegBytes: jpeg, widthPx: 8, heightPx: 6, title: "Q4 (revenue) \\ trend"}));
        expect(text).toContain("/Producer (Praxam chart export)");
        expect(text).toContain("/Title (Q4 \\(revenue\\) \\\\ trend)");
        expect(text).toContain("/Info 6 0 R");
    });

    it("defaults the title to Chart", () => {
        const jpeg = b64ToBytes(REAL_JPEG_B64);
        const text = pdfBytesToLatin1(buildSinglePagePdfJpeg({jpegBytes: jpeg, widthPx: 8, heightPx: 6}));
        expect(text).toContain("/Title (Chart)");
    });
});
