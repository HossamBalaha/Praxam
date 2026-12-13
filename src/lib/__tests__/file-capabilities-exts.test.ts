/**
 * file-capabilities-exts.test.ts — pins the SHARED extension lists in
 * src/lib/file-capabilities.ts against the two consumers:
 *
 *  • the server classifier (scripts.ts fileKindFromExt) maps every
 *    IMAGE_FILE_EXTS member to kind "image" (the two lists can never
 *    drift apart again — ".avif" had drifted out of the drop preview
 *    while the classifier carried it);
 *  • the editor drop preview's binary set (BINARY_PREVIEW_EXTS) covers
 *    the historical inline regex's extensions plus ".avif", and keeps
 *    ".svg" previewable as TEXT (it is XML — only the classifier
 *    renders it as a graphic).
 */
import {describe, expect, it} from "vitest";
import {BINARY_PREVIEW_EXTS, IMAGE_FILE_EXTS} from "@/lib/file-capabilities";
import {fileKindFromExt} from "@/lib/scripts";

describe("IMAGE_FILE_EXTS (classifier parity)", () => {
    it("classifies every member as kind image", () => {
        for (const ext of IMAGE_FILE_EXTS) {
            expect(fileKindFromExt(ext), ext).toBe("image");
        }
    });

    it("carries the .avif entry that had drifted out of the preview", () => {
        expect(IMAGE_FILE_EXTS).toContain(".avif");
        expect(fileKindFromExt(".avif")).toBe("image");
    });
});

describe("BINARY_PREVIEW_EXTS (drop preview set)", () => {
    it("blocks the image members the classifier carries", () => {
        for (const ext of [".png", ".jpg", ".jpeg", ".gif", ".webp", ".bmp", ".ico", ".tif", ".tiff"]) {
            expect(BINARY_PREVIEW_EXTS.has(ext), ext).toBe(true);
        }
        expect(BINARY_PREVIEW_EXTS.has(".avif")).toBe(true);
    });

    it("blocks the non-image binary extensions the inline regex carried", () => {
        for (const ext of [
            ".mp3", ".wav", ".ogg", ".flac", ".aac", ".m4a",
            ".mp4", ".avi", ".mov", ".mkv", ".webm",
            ".pdf",
            ".zip", ".gz", ".bz2", ".7z", ".rar",
            ".xlsx", ".xls", ".docx", ".doc", ".pptx", ".ppt",
            ".pkl", ".npy", ".npz", ".parquet", ".feather", ".h5", ".hdf5",
            ".db", ".sqlite", ".sqlite3",
        ]) {
            expect(BINARY_PREVIEW_EXTS.has(ext), ext).toBe(true);
        }
    });

    it("keeps textual formats previewable as drafts", () => {
        // .svg is XML — the drop preview opens it as a text draft (the
        // classifier still previews it as a graphic on disk).
        expect(BINARY_PREVIEW_EXTS.has(".svg")).toBe(false);
        expect(BINARY_PREVIEW_EXTS.has(".py")).toBe(false);
        expect(BINARY_PREVIEW_EXTS.has(".md")).toBe(false);
        expect(BINARY_PREVIEW_EXTS.has(".txt")).toBe(false);
        expect(BINARY_PREVIEW_EXTS.has("")).toBe(false);
    });
});
