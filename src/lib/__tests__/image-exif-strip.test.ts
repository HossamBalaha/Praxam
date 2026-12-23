/**
 * image-exif-strip.test.ts — unit tests for StripExifSegments in
 * src/lib/image-ops.ts: the pure JPEG marker-walk that removes the
 * APP1 (EXIF/XMP), APP13 (IPTC/IRB) and COM segments while keeping the
 * image data (everything from SOS onward) byte-for-byte.
 *
 * The synthetic JPEGs are minimal hand-built marker sequences — a SOI,
 * a few length-bearing segments, the SOS header, entropy bytes and
 * EOI — the exact shapes the stripper walks. Real JPEGs exercise the
 * same code path.
 */
import {describe, expect, it} from "vitest";
import {StripExifSegments, parseExif} from "@/lib/image-ops";

/** Build a synthetic length-bearing JPEG segment: FF <marker> <len>. */
function seg(marker: number, payload: number[]): number[] {
    const len = payload.length + 2;
    return [0xff, marker, (len >> 8) & 0xff, len & 0xff, ...payload];
}

/** A minimal synthetic JPEG: SOI, given segments, SOS header, entropy
 *  data bytes, EOI — the marker structure the stripper walks. */
function syntheticJpeg(...segments: number[][]): Uint8Array {
    const sos = seg(0xda, [0x00, 0x0c]); // SOS header (length-bearing, no entropy yet)
    const entropy = [0x12, 0x34, 0x56, 0x78, 0x9a, 0xbc];
    const eoi = [0xff, 0xd9];
    const bytes = [0xff, 0xd8, ...segments.flat(), ...sos, ...entropy, ...eoi];
    return new Uint8Array(bytes);
}

describe("StripExifSegments", () => {
    it("removes an APP1/Exif segment and keeps the image data intact", () => {
        const exif = seg(0xe1, [0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0xff, 0xd9, 0xff, 0xd9]); // "Exif\0\0" + TIFF
        const jpg = syntheticJpeg(exif);
        const {bytes, removed} = StripExifSegments(jpg);
        expect(removed).toBe(1);
        // The EXIF parser agrees the metadata is gone.
        const after = parseExif(bytes);
        expect(after.found).toBe(false);
        // The image data survives byte-for-byte: SOS header + entropy + EOI.
        const tail = Array.from(jpg).slice(jpg.length - 12);
        expect(Array.from(bytes).slice(bytes.length - 12)).toEqual(tail);
        // Structure: SOI, then SOS — the stripped file is still a JPEG.
        expect(bytes[0]).toBe(0xff);
        expect(bytes[1]).toBe(0xd8);
        expect(bytes[2]).toBe(0xff);
        expect(bytes[3]).toBe(0xda);
    });

    it("strips APP13 and COM alongside APP1, counts each one", () => {
        const exif = seg(0xe1, [0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x00, 0x00]);
        const iptc = seg(0xed, [0x50, 0x68, 0x6f, 0x74, 0x6f, 0x73, 0x68, 0x6f, 0x70]);
        const com = seg(0xfe, [0x63, 0x6f, 0x6d, 0x6d, 0x65, 0x6e, 0x74]);
        const jpg = syntheticJpeg(exif, iptc, com);
        const {bytes, removed} = StripExifSegments(jpg);
        expect(removed).toBe(3);
        // Only SOI + SOS header + entropy + EOI remain (2 + 6 + 6 + 2).
        expect(bytes.length).toBe(2 + 6 + 6 + 2);
        expect(parseExif(bytes).found).toBe(false);
    });

    it("preserves the segments it should (APP0/JFIF, DQT, DHT, SOF)", () => {
        const app0 = seg(0xe0, [0x4a, 0x46, 0x46, 0x00, 0x01]); // JFIF
        const dqt = seg(0xdb, [0x00, 0x11, 0x22]);
        const dht = seg(0xc4, [0x00, 0x11]);
        const sof = seg(0xc0, [0x08, 0x00, 0x40, 0x00, 0x40, 0x03]);
        const jpg = syntheticJpeg(app0, dqt, dht, sof);
        const {bytes, removed} = StripExifSegments(jpg);
        expect(removed).toBe(0);
        expect(Array.from(bytes)).toEqual(Array.from(jpg));
    });

    it("mixing kept and stripped segments keeps relative order", () => {
        const app0 = seg(0xe0, [0x4a, 0x46, 0x46, 0x00]);
        const exif = seg(0xe1, [0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x00, 0x00]);
        const dqt = seg(0xdb, [0x00, 0x11, 0x22]);
        const com = seg(0xfe, [0x78]);
        const jpg = syntheticJpeg(app0, exif, dqt, com);
        const {bytes, removed} = StripExifSegments(jpg);
        expect(removed).toBe(2);
        // SOI · APP0 · DQT · SOS · entropy · EOI, in that order.
        expect(Array.from(bytes)).toEqual(
            Array.from(syntheticJpeg(app0, dqt))
        );
    });

    it("a JPEG with nothing to strip returns an identical copy", () => {
        const dqt = seg(0xdb, [0x00, 0x11, 0x22]);
        const jpg = syntheticJpeg(dqt);
        const {bytes, removed} = StripExifSegments(jpg);
        expect(removed).toBe(0);
        expect(Array.from(bytes)).toEqual(Array.from(jpg));
    });

    it("non-JPEG bytes return a copy with removed=0", () => {
        const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
        const {bytes, removed} = StripExifSegments(png);
        expect(removed).toBe(0);
        expect(Array.from(bytes)).toEqual(Array.from(png));
    });

    it("stops safely on a truncated marker walk (no SOS, no EOI)", () => {
        const exif = seg(0xe1, [0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x00, 0x00]);
        const dqt = seg(0xdb, [0x00, 0x11, 0x22]);
        const truncated = new Uint8Array([0xff, 0xd8, ...exif, ...dqt, 0xff, 0x00]); // dangling FF00
        const {bytes, removed} = StripExifSegments(truncated);
        expect(removed).toBe(1);
        // DQT survives; the dangling tail rides along verbatim.
        expect(Array.from(bytes)).toEqual([0xff, 0xd8, ...dqt, 0xff, 0x00]);
    });

    it("the task-spec byte sequence: FFD8, FFE1 'Exif' APP1, FFE0, FFDA…", () => {
        const jpg = new Uint8Array([
            0xff, 0xd8, // SOI
            0xff, 0xe1, 0x00, 0x08, 0x45, 0x78, 0x69, 0x66, 0x00, 0x00, // APP1 "Exif\0\0" (len 8 = 6 payload + 2)
            0xff, 0xe0, 0x00, 0x02, // APP0, empty payload
            0xff, 0xda, 0x00, 0x02, // SOS
            0xab, 0xcd, 0xef, // entropy
            0xff, 0xd9, // EOI
        ]);
        const {bytes, removed} = StripExifSegments(jpg);
        expect(removed).toBe(1);
        expect(Array.from(bytes)).toEqual([
            0xff, 0xd8,
            0xff, 0xe0, 0x00, 0x02,
            0xff, 0xda, 0x00, 0x02,
            0xab, 0xcd, 0xef,
            0xff, 0xd9,
        ]);
    });
});
