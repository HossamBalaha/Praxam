/**
 * runtime-download-spec.test.ts — the ASSISTED RUNTIME DOWNLOADS pure
 * logic in lib/language-runtimes.ts: spec lookup (with the
 * TypeScript→Node alias), platform normalization, and the
 * content-type + size-band verifier /api/runtime-download applies to
 * every response (declared AND actual byte counts).
 */
import {describe, expect, it} from "vitest";
import {
    downloadSpecForRuntime,
    downloadVerificationError,
    normalizeDownloadPlatform,
    RUNTIME_DOWNLOAD_SPECS,
} from "@/lib/language-runtimes";

describe("downloadSpecForRuntime — the canonical table lookup", () => {
    it("resolves python, node and go directly", () => {
        expect(downloadSpecForRuntime("python")?.id).toBe("python");
        expect(downloadSpecForRuntime("node")?.id).toBe("node");
        expect(downloadSpecForRuntime("go")?.id).toBe("go");
    });

    it("maps TypeScript/tsx/JavaScript onto the Node artifact (no standalone installer)", () => {
        for (const alias of ["typescript", "tsx", "javascript"]) {
            expect(downloadSpecForRuntime(alias)?.id).toBe("node");
        }
    });

    it("returns null for runtimes without a canonical artifact", () => {
        expect(downloadSpecForRuntime("matlab")).toBeNull();
        expect(downloadSpecForRuntime("")).toBeNull();
        expect(downloadSpecForRuntime("rustc")).toBeNull();
    });

    it("carries https URLs, per-platform filenames and manual steps only", () => {
        for (const spec of Object.values(RUNTIME_DOWNLOAD_SPECS)) {
            for (const url of Object.values(spec.urls)) {
                expect(url.startsWith("https://")).toBe(true);
            }
            expect(Object.keys(spec.urls).sort()).toEqual(["linux", "macos", "windows"]);
            expect(spec.manualStep.length).toBeGreaterThan(0);
        }
    });
});

describe("normalizeDownloadPlatform", () => {
    it("maps the Node/navigator spellings onto the three table platforms", () => {
        expect(normalizeDownloadPlatform("win32")).toBe("windows");
        expect(normalizeDownloadPlatform("Windows")).toBe("windows");
        expect(normalizeDownloadPlatform("darwin")).toBe("macos");
        expect(normalizeDownloadPlatform("Mac")).toBe("macos");
        expect(normalizeDownloadPlatform("linux")).toBe("linux");
        expect(normalizeDownloadPlatform(undefined)).toBe("linux");
        expect(normalizeDownloadPlatform(42)).toBe("linux");
    });
});

describe("downloadVerificationError — the content-type + size band", () => {
    const spec = RUNTIME_DOWNLOAD_SPECS.node!;

    it("accepts a plausible installer response", () => {
        expect(downloadVerificationError(spec, "application/octet-stream", 30 * 1024 * 1024)).toBeNull();
        expect(downloadVerificationError(spec, "application/x-msi; charset=binary", 40 * 1024 * 1024)).toBeNull();
    });

    it("refuses a text/html response (an error page, not an installer)", () => {
        const problem = downloadVerificationError(spec, "text/html", 30 * 1024 * 1024);
        expect(problem).toContain("content type");
    });

    it("refuses byte counts outside the plausible band", () => {
        expect(downloadVerificationError(spec, "application/octet-stream", 1024)).toContain("below the plausible size");
        expect(downloadVerificationError(spec, "application/octet-stream", 10 * spec.maxBytes)).toContain("bound");
    });

    it("tolerates a missing content type (the size band still guards)", () => {
        expect(downloadVerificationError(spec, "", 30 * 1024 * 1024)).toBeNull();
        expect(downloadVerificationError(spec, "", 512)).toContain("below the plausible size");
    });
});
