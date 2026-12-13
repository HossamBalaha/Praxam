import {beforeEach, describe, expect, it, vi} from "vitest";
import {buildHtmlPreviewDoc} from "../html-preview-doc";
import {decodeSlug, encodeSlug} from "../slug-codec";

/* The builder fetches linked stylesheets through /api/file — the
 * global fetch is stubbed per test with a tiny CSS body. */

describe("slug-codec — encode/decode round trip", () => {
    it("round-trips plain and unicode paths", () => {
        expect(decodeSlug(encodeSlug("styles.css"))).toBe("styles.css");
        expect(decodeSlug(encodeSlug("web/dist/styles.main.css"))).toBe("web/dist/styles.main.css");
        expect(decodeSlug(encodeSlug("ünïcode/ñame.css"))).toBe("ünïcode/ñame.css");
    });
});

describe("html-preview-doc — linked stylesheet capture", () => {
    beforeEach(() => {
        vi.stubGlobal(
            "fetch",
            vi.fn(async (url: string) => {
                if (String(url).includes(encodeSlug("styles.css"))) {
                    return new Response("body{color:red}", {status: 200});
                }
                return new Response("", {status: 404});
            })
        );
    });

    it("inlines <link rel=stylesheet> from the sibling folder", async () => {
        const html = `<html><head><link href="styles.css" rel="stylesheet"></head><body><p>Hi</p></body></html>`;
        const doc = await buildHtmlPreviewDoc(html, "MyFolder", encodeSlug("index.html"));
        expect(doc).toContain("<style");
        expect(doc).toContain("body{color:red}");
        expect(doc).not.toContain('<link href="styles.css"');
    });

    it("resolves subfolder links against the html file's directory", async () => {
        const html = `<link rel="stylesheet" href="theme/site.css">`;
        const doc = await buildHtmlPreviewDoc(html, "F", encodeSlug("pages/about.html"));
        // The fetch URL addresses pages/theme/site.css (404 stub → the
        // HTTP comment, proving the resolution went through the sibling).
        expect(doc).toContain("HTTP 404");
    });

    it("leaves absolute and inline URLs untouched", async () => {
        const html = `<link rel="stylesheet" href="https://cdn.example/x.css"><link rel="stylesheet" href="data:text/css,body{}">`;
        const doc = await buildHtmlPreviewDoc(html, "F", encodeSlug("index.html"));
        expect(doc).toContain("https://cdn.example/x.css");
        expect(doc).toContain("data:text/css,body{}");
    });

    it("rewrites relative media sources to /api/file URLs", async () => {
        const html = `<img src="pic.png"><script src="app.js"></script>`;
        const doc = await buildHtmlPreviewDoc(html, "F", encodeSlug("index.html"));
        expect(doc).toContain(`/api/file?folder=F&file=${encodeURIComponent(encodeSlug("pic.png"))}`);
        expect(doc).toContain(`/api/file?folder=F&file=${encodeURIComponent(encodeSlug("app.js"))}`);
    });

    it("returns the html untouched (besides the injected CSP) when nothing is relative", async () => {
        const html = `<p>No assets at all.</p>`;
        const doc = await buildHtmlPreviewDoc(html, "F", encodeSlug("index.html"));
        // The one deliberate mutation on the no-asset path is the preview
        // CSP meta ("iframes carry sandbox but no explicit CSP header
        // inside the frame") — prepended, with the payload byte-identical.
        expect(doc.endsWith(html)).toBe(true);
        expect(doc).toContain('http-equiv="Content-Security-Policy"');
        expect(doc).toContain("object-src 'none'");
    });
});
