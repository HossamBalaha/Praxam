/**
 * emmet.test.ts — the abbreviation expander's contract: the element
 * syntax, nesting/sibling/grouping, repeats with $ numbering, implicit
 * tag names in context, text blocks, and the "not an abbreviation"
 * guard that keeps Tab's normal behavior for plain words.
 *
 * Plus the CSS half (property aliases + the value grammar: default px
 * units, "-" multi-values, explicit unit letters, Emmet-style hex
 * expansion, !important) and the "!"/"html:5" HTML5 boilerplate.
 */
import {describe, expect, it} from "vitest";
import {
    EmmetAppliesToKind,
    EmmetCssLike,
    EmmetWordBefore,
    ExpandEmmetAtCaret,
    TryExpandCssAbbreviation,
    TryExpandEmmet,
    type EmmetExpandContext,
} from "@/lib/emmet";

describe("TryExpandEmmet (the HTML subset)", () => {
    it("expands element + class + id + attributes.", () => {
        const out = TryExpandEmmet("div.card#wrapper[hidden]");
        expect(out).toContain('<div id="wrapper" class="card" hidden>');
        expect(out).toContain("</div>");
    });

    it("expands children with > and siblings with +.", () => {
        const out = TryExpandEmmet("ul>li");
        expect(out).toContain("<ul>");
        expect(out).toContain("<li>");
        expect(out.indexOf("<li>")).toBeGreaterThan(out.indexOf("<ul>"));
    });

    it("expands repeats with $ numbering.", () => {
        const out = TryExpandEmmet("li.item-$*3");
        expect(out).toContain('class="item-1"');
        expect(out).toContain('class="item-2"');
        expect(out).toContain('class="item-3"');
        expect(out.split("\n").length).toBe(3);
    });

    it("expands text blocks.", () => {
        const out = TryExpandEmmet("a{Home}");
        expect(out).toContain("<a>Home</a>");
    });

    it("resolves implicit tag names in context (ul > .item -> li).", () => {
        const out = TryExpandEmmet("ul>.item");
        expect(out).toContain("<li class=\"item\">");
    });

    it("returns \"\" for plain words (Tab keeps its normal behavior).", () => {
        expect(TryExpandEmmet("print")).toBe("");
        expect(TryExpandEmmet("")).toBe("");
    });

    it("returns \"\" for unparseable abbreviations.", () => {
        expect(TryExpandEmmet("div>")).toBe("");
        expect(TryExpandEmmet("((div")).toBe("");
    });

    it("regression: the no-context call keeps the MARKUP path (never CSS).", () => {
        // A CSS-looking alias with no operator is not a markup
        // abbreviation, and without css-like context it must not route
        // to the CSS resolver either.
        expect(TryExpandEmmet("p10")).toBe("");
        expect(TryExpandEmmet("db")).toBe("");
        // Real markup still expands with no context at all.
        expect(TryExpandEmmet("ul>li")).toContain("<ul>");
    });

    it("regression: markup abbreviations still expand in html context.", () => {
        const html: EmmetExpandContext = {kind: "html", fileName: "index.html"};
        expect(TryExpandEmmet("div.card", html)).toContain('<div class="card">');
        expect(TryExpandEmmet("ul>li.item*3", html)).toContain('<li class="item">');
        // …and a plain word is still not one.
        expect(TryExpandEmmet("print", html)).toBe("");
    });
});

describe("TryExpandEmmet — the ! / html:5 HTML5 boilerplate", () => {
    const skeleton = [
        "<!DOCTYPE html>",
        "<html lang=\"en\">",
        "<head>",
        "<meta charset=\"utf-8\" />",
        "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\" />",
        "<title>Document</title>",
        "</head>",
        "<body>",
        "  ...",
        "</body>",
        "</html>",
    ].join("\n");

    it("expands ! and html:5 to the classic skeleton.", () => {
        expect(TryExpandEmmet("!")).toBe(skeleton);
        expect(TryExpandEmmet("html:5")).toBe(skeleton);
        expect(TryExpandEmmet("HTML:5")).toBe(skeleton);
    });

    it("expands the boilerplate in html-like contexts too.", () => {
        expect(TryExpandEmmet("!", {kind: "html", fileName: "index.html"})).toBe(skeleton);
        expect(TryExpandEmmet("html:5", {kind: "markdown", fileName: "README.md"})).toBe(skeleton);
    });

    it("never expands the boilerplate in CSS contexts.", () => {
        expect(TryExpandEmmet("!", {kind: "css", fileName: "style.css"})).toBe("");
        expect(TryExpandEmmet("html:5", {kind: "css", fileName: "style.css"})).toBe("");
    });
});

describe("TryExpandEmmet — the CSS abbreviation resolver", () => {
    const css: EmmetExpandContext = {kind: "css", fileName: "style.css"};

    it("expands property aliases; numbers default to px.", () => {
        expect(TryExpandEmmet("p10", css)).toBe("padding: 10px;");
        expect(TryExpandEmmet("m10", css)).toBe("margin: 10px;");
        expect(TryExpandEmmet("w100", css)).toBe("width: 100px;");
        expect(TryExpandEmmet("h50", css)).toBe("height: 50px;");
        expect(TryExpandEmmet("fs14", css)).toBe("font-size: 14px;");
        expect(TryExpandEmmet("bd1", css)).toBe("border: 1px;");
        expect(TryExpandEmmet("br8", css)).toBe("border-radius: 8px;");
        expect(TryExpandEmmet("mr5", css)).toBe("margin-right: 5px;");
        expect(TryExpandEmmet("pl2", css)).toBe("padding-left: 2px;");
    });

    it("keeps unitless properties unitless (z-index, opacity, font-weight, line-height).", () => {
        expect(TryExpandEmmet("z10", css)).toBe("z-index: 10;");
        expect(TryExpandEmmet("op5", css)).toBe("opacity: 5;");
        expect(TryExpandEmmet("fw700", css)).toBe("font-weight: 700;");
        expect(TryExpandEmmet("lh2", css)).toBe("line-height: 2;");
    });

    it("expands the zero-arg aliases purely from the table.", () => {
        expect(TryExpandEmmet("db", css)).toBe("display: block;");
        expect(TryExpandEmmet("di", css)).toBe("display: inline;");
        expect(TryExpandEmmet("dib", css)).toBe("display: inline-block;");
        expect(TryExpandEmmet("dn", css)).toBe("display: none;");
        expect(TryExpandEmmet("pos", css)).toBe("position: relative;");
        expect(TryExpandEmmet("posa", css)).toBe("position: absolute;");
        expect(TryExpandEmmet("posr", css)).toBe("position: relative;");
        expect(TryExpandEmmet("poss", css)).toBe("position: static;");
        expect(TryExpandEmmet("oa", css)).toBe("overflow: auto;");
        expect(TryExpandEmmet("oh", css)).toBe("overflow: hidden;");
    });

    it("resolves longest-match aliases (mx over m, mn over m).", () => {
        expect(TryExpandEmmet("mx200", css)).toBe("max-width: 200px;");
        expect(TryExpandEmmet("mn100", css)).toBe("min-width: 100px;");
        expect(TryExpandEmmet("m100", css)).toBe("margin: 100px;");
    });

    it("separates multiple values with \"-\" (space-joined).", () => {
        expect(TryExpandEmmet("p10-20", css)).toBe("padding: 10px 20px;");
        expect(TryExpandEmmet("m0-10-20", css)).toBe("margin: 0px 10px 20px;");
        expect(TryExpandEmmet("p10-20-30-40", css)).toBe("padding: 10px 20px 30px 40px;");
    });

    it("honors the explicit unit letters (p % e em r rem x px v vh w vw).", () => {
        expect(TryExpandEmmet("w100p", css)).toBe("width: 100%;");
        expect(TryExpandEmmet("m10e", css)).toBe("margin: 10em;");
        expect(TryExpandEmmet("p10r", css)).toBe("padding: 10rem;");
        expect(TryExpandEmmet("h50v", css)).toBe("height: 50vh;");
        expect(TryExpandEmmet("w50w", css)).toBe("width: 50vw;");
        expect(TryExpandEmmet("p10x", css)).toBe("padding: 10px;");
        // The unit letter binds to ITS number only.
        expect(TryExpandEmmet("p10-20e", css)).toBe("padding: 10px 20em;");
        expect(TryExpandEmmet("p10p-20", css)).toBe("padding: 10% 20px;");
    });

    it("expands hex colors on color-bearing properties like Emmet does.", () => {
        expect(TryExpandEmmet("c#f", css)).toBe("color: #ffffff;");
        expect(TryExpandEmmet("c#3", css)).toBe("color: #333333;");
        expect(TryExpandEmmet("c#f2a", css)).toBe("color: #ff22aa;");
        expect(TryExpandEmmet("c#fc0", css)).toBe("color: #ffcc00;");
        expect(TryExpandEmmet("bg#f2", css)).toBe("background: #f2f2f2;");
        expect(TryExpandEmmet("c#ff22aa", css)).toBe("color: #ff22aa;");
    });

    it("rejects hex values on non-color properties.", () => {
        expect(TryExpandEmmet("z#f", css)).toBe("");
        expect(TryExpandEmmet("p#f", css)).toBe("");
        expect(TryExpandEmmet("w#fff", css)).toBe("");
    });

    it("appends !important for the \"!\" suffix.", () => {
        expect(TryExpandEmmet("p10!", css)).toBe("padding: 10px !important;");
        expect(TryExpandEmmet("db!", css)).toBe("display: block !important;");
        expect(TryExpandEmmet("c#f!", css)).toBe("color: #ffffff !important;");
        expect(TryExpandEmmet("p10-20!", css)).toBe("padding: 10px 20px !important;");
    });

    it("passes whitelisted keyword values through.", () => {
        expect(TryExpandEmmet("m0-auto", css)).toBe("margin: 0px auto;");
        expect(TryExpandEmmet("ta-center", css)).toBe("text-align: center;");
        expect(TryExpandEmmet("fl-left", css)).toBe("float: left;");
        expect(TryExpandEmmet("bs-solid", css)).toBe("border-style: solid;");
        expect(TryExpandEmmet("cur-pointer", css)).toBe("cursor: pointer;");
    });

    it("returns \"\" for non-abbreviations (Tab keeps its normal behavior).", () => {
        // A plain word never parses (p + "rint" is not a value).
        expect(TryExpandEmmet("print", css)).toBe("");
        // A value-taking alias without a value does not expand.
        expect(TryExpandEmmet("p", css)).toBe("");
        expect(TryExpandEmmet("w", css)).toBe("");
        // Unknown alias / garbage value / unknown unit letter.
        expect(TryExpandEmmet("qq10", css)).toBe("");
        expect(TryExpandEmmet("p1x2y", css)).toBe("");
        expect(TryExpandEmmet("p10z", css)).toBe("");
        expect(TryExpandEmmet("p10-", css)).toBe("");
        // A leading "-" before DIGITS is not a negative number here.
        expect(TryExpandEmmet("p-10", css)).toBe("");
        // Markup abbreviations do NOT expand in CSS contexts.
        expect(TryExpandEmmet("ul>li", css)).toBe("");
        expect(TryExpandEmmet("div.card", css)).toBe("");
    });

    it("routes by file NAME too (scss / less / sass are css-like).", () => {
        expect(TryExpandEmmet("p10", {fileName: "theme.scss"})).toBe("padding: 10px;");
        expect(TryExpandEmmet("p10", {fileName: "theme.less"})).toBe("padding: 10px;");
        expect(TryExpandEmmet("p10", {fileName: "theme.sass"})).toBe("padding: 10px;");
        // …while html-ish names keep the markup grammar.
        expect(TryExpandEmmet("p10", {fileName: "page.html"})).toBe("");
        expect(TryExpandEmmet("div.card", {fileName: "page.html"})).toContain('<div class="card">');
    });

    it("TryExpandCssAbbreviation exposes the same resolver directly.", () => {
        expect(TryExpandCssAbbreviation("p10-20e")).toBe("padding: 10px 20em;");
        expect(TryExpandCssAbbreviation("db!")).toBe("display: block !important;");
        expect(TryExpandCssAbbreviation("print")).toBe("");
        expect(TryExpandCssAbbreviation("")).toBe("");
    });
});

describe("EmmetCssLike (the context router)", () => {
    it("accepts the css-like kinds.", () => {
        expect(EmmetCssLike("css")).toBe(true);
        expect(EmmetCssLike("scss")).toBe(true);
        expect(EmmetCssLike("less")).toBe(true);
        expect(EmmetCssLike("sass")).toBe(true);
        expect(EmmetCssLike("CSS")).toBe(true);
    });

    it("accepts css-like file names regardless of kind.", () => {
        expect(EmmetCssLike(undefined, "style.css")).toBe(true);
        expect(EmmetCssLike(undefined, "style.SCSS")).toBe(true);
        expect(EmmetCssLike("text", "a.less")).toBe(true);
    });

    it("rejects markup and unknown contexts.", () => {
        expect(EmmetCssLike("html")).toBe(false);
        expect(EmmetCssLike("python")).toBe(false);
        expect(EmmetCssLike(undefined, "page.html")).toBe(false);
        expect(EmmetCssLike(undefined, undefined)).toBe(false);
    });
});

describe("EmmetAppliesToKind", () => {
    it("applies to markup kinds and files.", () => {
        expect(EmmetAppliesToKind("html")).toBe(true);
        expect(EmmetAppliesToKind("text", "page.html")).toBe(true);
        expect(EmmetAppliesToKind("python")).toBe(false);
    });

    it("applies to every css-like extension the explorer classifies.", () => {
        expect(EmmetAppliesToKind("css", "style.css")).toBe(true);
        expect(EmmetAppliesToKind("css", "theme.scss")).toBe(true);
        expect(EmmetAppliesToKind("css", "theme.less")).toBe(true);
        expect(EmmetAppliesToKind("css", "theme.sass")).toBe(true);
    });
});

describe("ExpandEmmetAtCaret (the shared expand-at-caret helper)", () => {
    it("expands the word before the caret and reports its source range.", () => {
        const buf = "  div.card";
        const expansion = ExpandEmmetAtCaret(buf, buf.length, {kind: "html", fileName: "x.html"});
        expect(expansion).not.toBeNull();
        expect(expansion?.start).toBe(2);
        expect(expansion?.end).toBe(buf.length);
        expect(expansion?.text).toContain('<div class="card">');
    });

    it("expands CSS abbreviations in css-like buffers.", () => {
        const buf = "body { p10";
        const expansion = ExpandEmmetAtCaret(buf, buf.length, {kind: "css", fileName: "style.css"});
        expect(expansion).not.toBeNull();
        expect(expansion?.start).toBe(7);
        expect(expansion?.end).toBe(buf.length);
        expect(expansion?.text).toBe("padding: 10px;");
    });

    it("expands the ! boilerplate before the caret in html buffers.", () => {
        const buf = "<!";
        const expansion = ExpandEmmetAtCaret(buf, buf.length, {kind: "html", fileName: "index.html"});
        expect(expansion).not.toBeNull();
        expect(expansion?.start).toBe(1);
        expect(expansion?.text).toContain("<!DOCTYPE html>");
    });

    it("returns null for non-abbreviations (Tab keeps its behavior).", () => {
        expect(ExpandEmmetAtCaret("print", 5)).toBeNull();
        expect(ExpandEmmetAtCaret("", 0)).toBeNull();
        // The word before a whitespace boundary is empty.
        expect(ExpandEmmetAtCaret("div.card ", 9)).toBeNull();
        // A css alias in a NON-css context is not an abbreviation.
        expect(ExpandEmmetAtCaret("p10", 3, {kind: "html", fileName: "x.html"})).toBeNull();
    });
});

describe("EmmetWordBefore", () => {
    it("captures the abbreviation run ending at the caret.", () => {
        // end is the caret position: the character AT end is not included.
        expect(EmmetWordBefore("  div.card>", 11)).toBe("div.card>");
        expect(EmmetWordBefore("  div.card", 10)).toBe("div.card");
    });

    it("returns \"\" at a newline boundary.", () => {
        expect(EmmetWordBefore("hello\nworld", 6)).toBe("");
    });

    it("captures css abbreviation shapes (dashes, #, !).", () => {
        expect(EmmetWordBefore("p10-20e", 7)).toBe("p10-20e");
        expect(EmmetWordBefore("c#f2a!", 6)).toBe("c#f2a!");
        expect(EmmetWordBefore("db!", 3)).toBe("db!");
    });
});
