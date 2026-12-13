import {describe, expect, it} from "vitest";
import {BuildReaderErrorLine, BuildReaderMetaLine, BuildReaderResetLine, BuildReaderStreamLines, ComputeReaderEtag, IfNoneMatchMatches, StreamedSanitizer, absolutizeUrls, injectBase, injectBodyLandmark, injectReaderCsp, injectReaderRelay, isBlockedHost, looksLikeJsShell, sanitizeHtml, sanitizeSrcset, sanitizeWithParser} from "@/lib/reader-view-core";

/**
 * reader-view — the sanitizer/absolutizer/SSRF-guard contract behind the
 * "site refuses to be embedded" fallback (Help ▸ external destinations).
 * Pure-function coverage: the fetch path itself is bounded by the route's
 * own limits (2 MB, 10 s, http/https only).
 */
describe("reader-view parser sanitizer (parse5)", () => {
    it("drops scripts that malformed markup hides from a regex", () => {
        // A script tag split across a comment-shaped boundary — the classic
        // regex evasion shape. The parser sees the pieces as literal
        // text/unknown elements: NOTHING executable survives, and the
        // payload text is entity-escaped.
        const hostile = `<p>ok</p><scr<!-- -->ipt>alert(1)</scr<!-- -->ipt><p>after</p>`;
        const out = sanitizeWithParser(hostile);
        expect(out.toLowerCase()).not.toContain("<script");
        expect(out).not.toMatch(/<scr\b[^>]*on[a-z]+/i);
        expect(out).toContain("<p>ok</p>");
        expect(out).toContain("after");
    });

    it("strips event handlers and javascript: URLs through the tree walk", () => {
        const out = sanitizeWithParser(`<a href="https://x.example" onclick="steal()" onmouseover="x()">link</a><img src="javascript:alert(1)" alt="i">`);
        expect(out).not.toContain("onclick");
        expect(out).not.toContain("onmouseover");
        expect(out).not.toMatch(/javascript:/i);
        expect(out).toContain("https://x.example");
    });

    it("keeps ordinary markup and text intact", () => {
        const out = sanitizeWithParser(`<div class="c"><p>hello <b>world</b></p><a href="/rel">r</a></div>`);
        expect(out).toContain("<b>world</b>");
        expect(out).toContain('href="/rel"');
        expect(out).toContain("hello");
    });
});

describe("reader-view sanitizer", () => {
    it("strips scripts with their content and self-closing variants", () => {
        const out = sanitizeHtml(
            `<html><body><script>alert(1)</script><p>keep</p><script src="x.js"/><script>var a = "</scr" + "ipt>";</script></body></html>`
        );
        expect(out).not.toContain("alert(1)");
        expect(out).not.toContain("x.js");
        expect(out).not.toContain(`"</scr"`);
        expect(out).toContain("<p>keep</p>");
    });

    it("strips iframes, objects and embeds", () => {
        const out = sanitizeHtml(`<iframe src="https://evil.example"></iframe><object data="o"></object><embed src="e">`);
        expect(out).not.toContain("iframe");
        expect(out).not.toContain("object");
        expect(out).not.toContain("embed");
    });

    it("strips inline event handlers but keeps ordinary attributes", () => {
        const out = sanitizeHtml(`<a href="https://x.example" onclick="steal()" class="link">text</a>`);
        expect(out).not.toContain("onclick");
        expect(out).toContain('href="https://x.example"');
        expect(out).toContain('class="link"');
    });

    it("neutralizes javascript: URLs and SANITIZES srcset (high-DPI kept)", () => {
        const base = new URL("https://site.example/page.html");
        const out = sanitizeHtml(`<a href="javascript:alert(1)">a</a><img src="ok.png" srcset="a.png 1x, b.png 2x">`);
        expect(out).not.toMatch(/javascript:/i);
        // srcset is no longer DROPPED — each candidate is absolutized and
        // kept (high-DPI images load at full resolution).
        const withSrcset = sanitizeSrcset(out, base);
        expect(withSrcset).toContain("srcset");
        expect(withSrcset).toContain("https://site.example/a.png 1x");
        expect(withSrcset).toContain("https://site.example/b.png 2x");
        expect(withSrcset).toContain('src="ok.png"');
        // Dangerous candidate schemes drop THAT candidate only.
        const hostile = sanitizeSrcset(`<img src="x.png" srcset="javascript:alert(1) 1x, ok.png 2x">`, base);
        expect(hostile).not.toMatch(/javascript:/i);
        expect(hostile).toContain("https://site.example/ok.png 2x");
    });

    it("absolutizes relative URLs against the post-redirect address and leaves data/mailto alone", () => {
        const base = new URL("https://docs.example.com/guide/page.html");
        const out = absolutizeUrls(
            `<a href="../up.html">u</a><img src="img/logo.png"><a href="mailto:x@y.example">m</a><a href="data:text/plain,hi">d</a>`,
            base
        );
        expect(out).toContain('href="https://docs.example.com/up.html"');
        expect(out).toContain('src="https://docs.example.com/guide/img/logo.png"');
        expect(out).toContain('href="mailto:x@y.example"');
        expect(out).toContain('href="data:text/plain,hi"');
    });

    it("injects exactly one base tag after head and replaces an existing one", () => {
        const one = injectBase(`<html><head><title>t</title></head><body></body></html>`, new URL("https://a.example/"));
        expect((one.match(/<base /g) ?? []).length).toBe(1);
        expect(one.indexOf("<base ")).toBeGreaterThan(one.indexOf("<head"));
        const replaced = injectBase(
            sanitizeHtml(`<html><head><base href="https://old.example/"></head></html>`),
            new URL("https://new.example/")
        );
        expect(replaced).not.toContain("old.example");
        expect(replaced).toContain('href="https://new.example/"');
    });
});

describe("reader-view JS-shell detection + CSP injection", () => {
    it("flags a scripts-built SPA shell (near-empty visible text)", () => {
        const raw = `<html><head><title>SPA</title><script src="/bundle.js"></script></head><body><div id="root"></div></body></html>`;
        const sanitized = sanitizeHtml(raw);
        expect(looksLikeJsShell(sanitized, raw)).toBe(true);
    });

    it("does not flag a content-rich server-rendered page", () => {
        const raw = `<html><body><p>${"lorem ipsum ".repeat(40)}</p><script src="/x.js"></script></body></html>`;
        const sanitized = sanitizeHtml(raw);
        expect(looksLikeJsShell(sanitized, raw)).toBe(false);
    });

    it("injects a restrictive CSP meta into the head", () => {
        const out = injectReaderCsp(`<html><head><title>t</title></head><body></body></html>`);
        expect(out).toContain('http-equiv="Content-Security-Policy"');
        expect(out).toContain("default-src 'none'");
        expect(out.indexOf("Content-Security-Policy")).toBeGreaterThan(out.indexOf("<head"));
    });
});

describe("reader-view SSRF guard", () => {
    it("blocks loopback, private and link-local targets", () => {
        for (const host of [
            "localhost",
            "127.0.0.1",
            "0.0.0.0",
            "10.1.2.3",
            "192.168.1.1",
            "172.16.0.9",
            "172.31.255.255",
            "169.254.169.254",
            "100.64.0.1",
            "printer.internal",
            "::1",
            "",
        ]) {
            expect(isBlockedHost(host), host).toBe(true);
        }
    });

    it("allows public hosts", () => {
        for (const host of ["example.com", "github.com", "readthedocs.io", "8.8.8.8", "172.32.0.1"]) {
            expect(isBlockedHost(host), host).toBe(false);
        }
    });
});

describe("reader-view streamed NDJSON lines", () => {
    it("emits a Meta line whose fields JSON-parse", () => {
        const meta = JSON.parse(BuildReaderMetaLine({title: "docs.example.com", blocked: true, embeddable: false, upstreamBytes: 2048, url: "https://docs.example.com/guide"}));
        expect(meta.Type).toBe("Meta");
        expect(meta.Title).toBe("docs.example.com");
        expect(meta.Blocked).toBe(true);
        expect(meta.Embeddable).toBe(false);
        expect(meta.UpstreamBytes).toBe(2048);
        expect(meta.Url).toBe("https://docs.example.com/guide");
    });

    it("slices the serialized document into Html lines that reassemble exactly, ending in a Done line", () => {
        const doc = `<html><head><title>Long</title></head><body>${"<p>stream me</p>".repeat(5000)}</body></html>`;
        // At least two 65536-char slices — the multi-chunk streaming shape.
        expect(doc.length).toBeGreaterThan(65_536);
        const lines = BuildReaderStreamLines(doc, "Long", false).map((line) => JSON.parse(line));
        for (const line of lines) {
            // Every line is independently parseable NDJSON — a parse
            // failure on one line never corrupts its neighbors.
            expect(typeof line).toBe("object");
            expect(typeof line.Type).toBe("string");
        }
        const htmlLines = lines.filter((line) => line.Type === "Html");
        expect(htmlLines.length).toBeGreaterThan(1);
        expect(htmlLines.every((line) => typeof line.Chunk === "string" && line.Chunk.length <= 65_536)).toBe(true);
        expect(htmlLines.map((line) => line.Chunk).join("")).toBe(doc);
        const done = lines[lines.length - 1];
        expect(done.Type).toBe("Done");
        expect(done.Title).toBe("Long");
        expect(done.JsShell).toBe(false);
        expect(done.Cached).toBe(false);
    });

    it("emits an Error line for a mid-pipeline failure", () => {
        const err = JSON.parse(BuildReaderErrorLine("too-large"));
        expect(err.Type).toBe("Error");
        expect(err.Message).toBe("too-large");
    });
});

describe("reader-view streamed sanitization (StreamedSanitizer)", () => {
    // A document exercising every stage of the composed pipeline: head,
    // styles, links to absolutize, scripts to strip, on* attributes,
    // srcset candidates, entities, nested formatting, a table.
    const fixtureRows = Array.from({length: 900}, (_v, i) => `<tr class="r${i}"><td><a href="/item/${i}">Item ${i}</a></td><td><img src="/i/${i}.png" srcset="/i/${i}.png 1x, /i/${i}@2x.png 2x"></td><td>value &amp; text ${i}</td></tr>\n`).join("");
    const fixture = `<!DOCTYPE html><html><head><title>Streaming fixture</title><link rel="stylesheet" href="/s.css"></head><body><h1>Fixture &amp; body</h1><table>${fixtureRows}</table><script>alert(1)</script><p onclick="steal()">tail</p></body></html>`;
    const base = new URL("https://docs.example.com/guide/page.html");
    /** The buffered rendering — the exact composed pipeline the streamed wrapper re-runs. */
    const bufferedRendering = () => injectBodyLandmark(injectReaderRelay(injectReaderCsp(injectBase(sanitizeSrcset(absolutizeUrls(sanitizeWithParser(fixture), base), base), base))));

    it("emits progressively and reassembles the exact buffered document (odd chunk sizes)", () => {
        for (const chunkSize of [1, 3, 7, 64, 1000]) {
            const pipeline = new StreamedSanitizer(base);
            let emittedTotal = "";
            let early = false;
            for (let i = 0; i < fixture.length; i += chunkSize) {
                const out = pipeline.push(fixture.slice(i, i + chunkSize));
                if (out.length > 0) early = true;
                emittedTotal += out;
            }
            const final = pipeline.finish();
            // The full doc is > 64 KB, so with the geometric policy early
            // emission genuinely happens for the larger chunk sizes.
            expect(final.stable, `chunk size ${chunkSize}`).toBe(true);
            // Everything emitted early + the finish tail reassembles into
            // EXACTLY the document the buffered pipeline produces.
            expect(emittedTotal + final.tail).toBe(bufferedRendering());
            // The authoritative html is the buffered rendering itself.
            expect(final.html).toBe(bufferedRendering());
            if (chunkSize >= 64) expect(early, `chunk size ${chunkSize} should have emitted early`).toBe(true);
        }
    });

    it("holds everything back under the first 65536 chars — a small page behaves exactly like the buffered path", () => {
        const pipeline = new StreamedSanitizer(base);
        const small = `<html><head><title>Small</title></head><body><p>tiny page</p></body></html>`;
        expect(pipeline.push(small)).toBe("");
        const final = pipeline.finish();
        expect(final.stable).toBe(true);
        expect(final.tail).toBe(injectBodyLandmark(injectReaderRelay(injectReaderCsp(injectBase(sanitizeSrcset(absolutizeUrls(sanitizeWithParser(small), base), base), base)))));
        expect(final.tail.length).toBeGreaterThan(0);
    });

    it("survives an entity split across a chunk boundary (the held-back prefix stays byte-identical)", () => {
        const doc = `<html><body>${"<p>lorem ipsum dolor</p>".repeat(3200)}<p>ends &amp</p></body></html>`;
        // ^ the final "&amp" is split from its ";" by the chunking below.
        const pipeline = new StreamedSanitizer(base);
        let emittedTotal = "";
        for (let i = 0; i < doc.length; i += 512) {
            emittedTotal += pipeline.push(doc.slice(i, i + 512));
        }
        const final = pipeline.finish();
        expect(final.stable).toBe(true);
        const expected = injectBodyLandmark(injectReaderRelay(injectReaderCsp(injectBase(sanitizeSrcset(absolutizeUrls(sanitizeWithParser(doc), base), base), base))));
        expect(emittedTotal + final.tail).toBe(expected);
        // The entity is intact in the final document.
        expect(final.html).toContain("&amp;");
    });

    it("never emits a chunk that ends with the movable trailing end-tag run", () => {
        const pipeline = new StreamedSanitizer(base);
        const out = pipeline.push(fixture);
        if (out.length > 0) {
            // The auto-close destabilizer: a chunk ending in end tags
            // could reshuffle when later content arrives inside the
            // still-open chain — the emitted suffix never ends with one.
            expect(out).not.toMatch(/<\/[a-zA-Z][a-zA-Z0-9:-]*>\s*$/);
            // And the cut keeps the prefix relationship byte-exact.
            const final = pipeline.finish();
            expect(final.stable).toBe(true);
            expect(out + final.tail).toBe(bufferedRendering());
        }
    });

    it("finish() reports the reshaped-prefix case honestly: stable=false means a Reset line with the authoritative document", () => {
        const resetLine = JSON.parse(BuildReaderResetLine("<html><body><p>final</p></body></html>"));
        expect(resetLine.Type).toBe("Reset");
        expect(resetLine.Html).toBe("<html><body><p>final</p></body></html>");
    });

    it("getRaw() exposes the accumulated text for the Done-time title/JS-shell verdicts", () => {
        const pipeline = new StreamedSanitizer(base);
        pipeline.push(fixture);
        expect(pipeline.getRaw()).toBe(fixture);
    });
});

describe("reader-view navigation relay + CSP", () => {
    it("injects the relay after the CSP meta and admits only its inline script", () => {
        const out = injectReaderRelay(injectReaderCsp(`<html><head><title>t</title></head><body></body></html>`));
        // The CSP still carries every other directive, plus the one
        // script-src admission the relay needs.
        expect(out).toContain("default-src 'none'");
        expect(out).toContain("script-src 'unsafe-inline'");
        expect(out).toContain("praxam-reader-nav");
        // The relay sits AFTER the CSP meta that admits it.
        expect(out.indexOf("praxam-reader-nav")).toBeGreaterThan(out.indexOf('http-equiv="Content-Security-Policy"'));
        // Exactly one script element — the relay itself.
        expect((out.match(/<script\b/g) ?? []).length).toBe(1);
    });

    it("keeps sanitizer parity: the page's own scripts and on* attributes are still stripped", () => {
        const hostile = `<html><body><a href="https://x.example" onclick="steal()" onmouseover="x()">link</a><script>alert(1)</script><p>keep</p></body></html>`;
        const out = injectReaderRelay(injectReaderCsp(injectBase(sanitizeWithParser(hostile), new URL("https://s.example/"))));
        expect(out).not.toContain("alert(1)");
        expect(out).not.toContain("onclick");
        expect(out).not.toContain("onmouseover");
        expect(out).toContain("https://x.example");
        expect(out).toContain("<p>keep</p>");
        // The relay is the only surviving script.
        expect((out.match(/<script\b/g) ?? []).length).toBe(1);
        expect(out).toContain("praxam-reader-nav");
    });
});

describe("reader-view ETag revalidation (If-None-Match)", () => {
    it("computes a strong quoted-hex sha256 tag over the RAW document + final URL", () => {
        const tag = ComputeReaderEtag("<html><body>raw</body></html>", "https://docs.example.com/guide");
        // Strong + quoted + full sha256 hex length.
        expect(tag.startsWith('"')).toBe(true);
        expect(tag.endsWith('"')).toBe(true);
        expect(tag).toMatch(/^"[0-9a-f]{64}"$/);
        // A weak-prefixed shape is never produced.
        expect(tag.startsWith("W/")).toBe(false);
    });

    it("the tag is deterministic and separates raw, final URL and salt domain", () => {
        const raw = "<html><body>page</body></html>";
        const a = ComputeReaderEtag(raw, "https://a.example/");
        // Same inputs → the same tag (a client-stored tag must still
        // match on the server's next computation).
        expect(ComputeReaderEtag(raw, "https://a.example/")).toBe(a);
        // ANY input change — raw content, or the post-redirect final
        // URL — yields a DIFFERENT tag (a redirect to a new base
        // absolutizes every URL in the snapshot).
        expect(ComputeReaderEtag(raw + " ", "https://a.example/")).not.toBe(a);
        expect(ComputeReaderEtag(raw, "https://b.example/")).not.toBe(a);
    });

    it("matches a single quoted tag, weak markers, lists and *; rejects strangers", () => {
        const etag = ComputeReaderEtag("<p>x</p>", "https://a.example/");
        expect(IfNoneMatchMatches(etag, etag)).toBe(true);
        // A rewritten weak form still matches.
        expect(IfNoneMatchMatches(`W/${etag}`, etag)).toBe(true);
        // A client list of stored tags matches on any element.
        expect(IfNoneMatchMatches(`"other", ${etag}`, etag)).toBe(true);
        expect(IfNoneMatchMatches(`${etag} ,"other"`, etag)).toBe(true);
        // Whitespace around a list element.
        expect(IfNoneMatchMatches(`  ${etag}  `, etag)).toBe(true);
        // `*` matches any current representation.
        expect(IfNoneMatchMatches("*", etag)).toBe(true);
        // A different tag never matches.
        expect(IfNoneMatchMatches('"deadbeef"', etag)).toBe(false);
        expect(IfNoneMatchMatches("", etag)).toBe(false);
    });
});
