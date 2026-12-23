/**
 * render-page-core.test.ts — the SERVER-SIDE RENDERER's pure halves
 * (lib/render-page-core.ts): the SSRF URL guard (private/loopback
 * rejection, scheme rules) and the serializer's script/handler/load
 * stripping, plus the DOM-size budget.
 */
import {describe, expect, it} from "vitest";
import {domTooLarge, guardRenderUrl, stripInteractiveSurfaces} from "@/lib/render-page-core";

describe("guardRenderUrl — the SSRF guard", () => {
    it("accepts public http(s) URLs", () => {
        expect(guardRenderUrl("https://example.com/page")).toEqual({ok: true, url: new URL("https://example.com/page")});
        expect(guardRenderUrl("http://example.com").ok).toBe(true);
        expect(guardRenderUrl("  https://example.com/docs  ").ok).toBe(true);
    });

    it("REFUSES localhost and the private ranges (the route never proxies them)", () => {
        for (const blocked of [
            "http://localhost:3000/",
            "http://127.0.0.1/",
            "http://0.0.0.0/",
            "http://[::1]/",
            "http://10.1.2.3/",
            "http://192.168.1.10/",
            "http://172.16.0.5/",
            "http://169.254.169.254/", // the cloud-metadata address
            "http://100.64.0.1/", // CGNAT
            "http://printer.local/",
            "http://host.internal/",
            "http://device.lan/",
        ]) {
            const verdict = guardRenderUrl(blocked);
            expect(verdict.ok).toBe(false);
        }
    });

    it("refuses non-http schemes, junk and empties", () => {
        expect(guardRenderUrl("file:///etc/passwd").ok).toBe(false);
        expect(guardRenderUrl("ftp://example.com").ok).toBe(false);
        expect(guardRenderUrl("javascript:alert(1)").ok).toBe(false);
        expect(guardRenderUrl("not a url").ok).toBe(false);
        expect(guardRenderUrl("").ok).toBe(false);
    });
});

describe("stripInteractiveSurfaces — the serializer", () => {
    it("removes every script element (inline and external)", () => {
        const html = '<html><body><h1>Hi</h1><script>alert(1)</script><script src="evil.js"></script></body></html>';
        const out = stripInteractiveSurfaces(html);
        expect(out).toContain("<h1>Hi</h1>");
        expect(out.toLowerCase()).not.toContain("<script");
        expect(out).not.toContain("alert(1)");
        expect(out).not.toContain("evil.js");
    });

    it("strips inline event handlers wherever they appear", () => {
        const html = '<body><img src="x.png" onerror="alert(1)"><div onclick="steal()">t</div></body>';
        const out = stripInteractiveSurfaces(html);
        expect(out.toLowerCase()).not.toContain("onerror");
        expect(out.toLowerCase()).not.toContain("onclick");
        expect(out).toContain("<div>t</div>");
    });

    it("neutralizes resource-loading attributes (no loads when displayed)", () => {
        const html = '<body><img src="https://cdn.example.com/x.png"><video poster="https://cdn.example.com/p.jpg"></video></body>';
        const out = stripInteractiveSurfaces(html);
        expect(out).not.toContain("cdn.example.com");
        // The element shape survives (empty attribute, not a removed tag).
        expect(out).toContain("<img");
        expect(out).toContain("<video");
    });

    it("drops embeddable subtrees entirely (iframe/object/embed/noscript)", () => {
        const html = "<body><iframe src=\"https://x.example\"></iframe><object data=\"o\"></object><embed src=\"e\"><noscript><p>no</p></noscript><p>keep</p></body>";
        const out = stripInteractiveSurfaces(html);
        expect(out).not.toContain("iframe");
        expect(out).not.toContain("object");
        expect(out).not.toContain("embed");
        expect(out).not.toContain("noscript");
        expect(out).toContain("<p>keep</p>");
    });
});

describe("domTooLarge — the element budget", () => {
    it("accepts sane pages and refuses 50k+ element trees", () => {
        expect(domTooLarge("<html><body><p>x</p></body></html>")).toBe(false);
        const huge = `<body>${'<div class="c"></div>'.repeat(50_001)}</body>`;
        expect(domTooLarge(huge)).toBe(true);
        const big = `<body>${'<div class="c"></div>'.repeat(49_999)}</body>`;
        expect(domTooLarge(big)).toBe(false);
    });
});
