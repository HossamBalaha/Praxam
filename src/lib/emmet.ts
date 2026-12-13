/**
 * emmet.ts — the EMMET ABBREVIATION EXPANDER for HTML/CSS editing
 * (top-tier IDE parity). A focused, real subset of the Emmet engine —
 * the abbreviations that cover day-to-day markup:
 *
 *   · element + classes + id + attributes:   div.card#wrapper[hidden]
 *   · nesting with >  and siblings with +:   ul>li.item*3, h1+p
 *   · climbing with ^ and grouping with ():  (div>a)+(div>span)
 *   · multiplication with $ numbering:       li.item-$*3
 *   · text with {}:                          a{Home}
 *   · implicit tag names in context:         .list>li  →  <ul class="list"><li>…
 *   · the HTML5 boilerplate:                 ! / html:5
 *   · CSS property aliases:                  p10, m10-20e, c#f2a, db!, w100p
 *
 * Everything here is PURE string logic (unit-tested in
 * __tests__/emmet.test.ts); the editors call ExpandEmmetAtCaret /
 * TryExpandEmmet on Tab (and via the praxam:emmet-expand palette
 * event) in HTML/CSS-ish buffers and fall through to the normal Tab
 * semantics when the word before the caret is not an abbreviation.
 */

/** One parsed abbreviation node. */
interface EmmetNode {
    tag: string;
    id?: string;
    classes: string[];
    attrs: Array<{name: string; value?: string}>;
    text?: string;
    /** Number of repeats (*N) — 1 when absent. */
    repeat: number;
    /** The $-numbering base (the first repeat's number, from $@N). */
    numberFrom: number;
    children: EmmetNode[];
}

/** Does the file kind look like markup/styles Emmet applies to? */
export function EmmetAppliesToKind(kind: string, fileName = ""): boolean {
    const k = kind.toLowerCase();
    if (k === "html" || k === "xml" || k === "svg" || k === "markdown") return true;
    const name = fileName.toLowerCase();
    return /\.(html?|xhtml|svg|vue|jsx|tsx|md|css|scss|less|sass)$/.test(name);
}

/** Optional per-buffer context that routes abbreviation resolution: a
 *  CSS-like kind/file routes to the CSS property resolver; anything
 *  else (and no context at all) keeps the markup grammar. */
export interface EmmetExpandContext {
    /** The buffer's file kind (e.g. "html", "css"). */
    kind?: string;
    /** The buffer's file name — the extension routes when kind is absent. */
    fileName?: string;
}

/** True when the kind/file is CSS-like — the CSS abbreviation
 *  resolver's domain (kind "css" covers .css/.scss/.less/.sass files,
 *  all of which the explorer classifies under one kind). Pure. */
export function EmmetCssLike(kind?: string, fileName?: string): boolean {
    const k = (kind ?? "").toLowerCase();
    if (k === "css" || k === "scss" || k === "less" || k === "sass") return true;
    return /\.(css|scss|less|sass)$/i.test(fileName ?? "");
}

/** The word (abbreviation candidate) ending at `end` — the run of
 *  abbreviation-legal characters before the caret. "" when nothing. */
export function EmmetWordBefore(text: string, end: number): string {
    let start = end;
    while (start > 0 && /[A-Za-z0-9$.#>+*^\-{}()[\]@!_=:'"/\\,]/.test(text[start - 1] ?? "")) {
        start -= 1;
    }
    return text.slice(start, end);
}

/** Replace $ occurrences with the repeat number (1-based by default). */
function applyNumbering(pattern: string, n: number, base: number): string {
    const value = String(base + n);
    return pattern.replace(/\${1,}/g, () => value).replace(/\$+/g, () => value);
}

/** Parse ONE element token: tag, .classes, #id, [attrs], {text}, *N. */
function parseElementToken(token: string): EmmetNode | null {
    if (token.length === 0) return null;
    const node: EmmetNode = {tag: "", classes: [], attrs: [], repeat: 1, numberFrom: 1, children: []};
    let rest = token;
    // The tag: the leading run of letters (possibly empty for implicit tags).
    const tagMatch = rest.match(/^[A-Za-z][A-Za-z0-9-]*/);
    if (tagMatch) {
        node.tag = tagMatch[0];
        rest = rest.slice(tagMatch[0].length);
    }
    // The trailing repeat (*N with optional $@base numbering).
    const repeatMatch = rest.match(/\*(\d+)(?:@\s*(-?\d+))?$/);
    if (repeatMatch) {
        node.repeat = Math.max(1, Math.min(100, Number(repeatMatch[1])));
        if (repeatMatch[2] !== undefined) node.numberFrom = Number(repeatMatch[2]);
        rest = rest.slice(0, repeatMatch.index);
    }
    // The trailing text block {…}.
    const textMatch = rest.match(/\{([^}]*)\}$/);
    if (textMatch) {
        node.text = textMatch[1];
        rest = rest.slice(0, textMatch.index);
    }
    // Attributes […="…"] (possibly several).
    let attrMatch: RegExpMatchArray | null;
    while ((attrMatch = rest.match(/\[([^\]=]+)(?:=("([^"]*)"|'([^']*)'|([^\]]*)))?\]$/)) !== null) {
        node.attrs.unshift({
            name: attrMatch[1].trim(),
            value: attrMatch[3] ?? attrMatch[4] ?? attrMatch[5] ?? undefined,
        });
        rest = rest.slice(0, attrMatch.index);
    }
    // Classes and the id, right to left, INTERLEAVED — ".a#b.c" strips
    // whichever part sits at the END, then keeps going (a single
    // classes-then-id pass left ".c" behind after an id strip).
    for (;;) {
        let stripped = false;
        const classMatch = rest.match(/\.([A-Za-z0-9_:$-]+)$/);
        if (classMatch) {
            node.classes.unshift(classMatch[1]);
            rest = rest.slice(0, classMatch.index);
            stripped = true;
        }
        const idMatch = rest.match(/#([A-Za-z0-9_$-]+)$/);
        if (idMatch) {
            node.id = idMatch[1];
            rest = rest.slice(0, idMatch.index);
            stripped = true;
        }
        if (!stripped) break;
    }
    // Anything left after stripping the parts is not an abbreviation.
    if (rest.length > 0) return null;
    return node;
}

/** The parent-context implicit tag for an EMPTY tag name. */
function implicitTagFor(parentTag: string): string {
    const p = parentTag.toLowerCase();
    if (p === "ul" || p === "ol") return "li";
    if (p === "table" || p === "tbody" || p === "thead") return "tr";
    if (p === "tr") return "td";
    if (p === "select" || p === "optgroup" || p === "datalist") return "option";
    return "div";
}

/** Serialize one node (and its subtree) at the given indent. */
function serializeNode(node: EmmetNode, parentTag: string, indent: string, depth: number): string {
    const pad = "  ".repeat(depth);
    const tag = node.tag || implicitTagFor(parentTag);
    let open = `<${tag}`;
    if (node.id) open += ` id="${node.id}"`;
    for (const cls of node.classes) open += ` class="${cls}"`;
    for (const attr of node.attrs) {
        open += attr.value !== undefined ? ` ${attr.name}="${attr.value}"` : ` ${attr.name}`;
    }
    open += ">";
    const selfClosing = /^(br|hr|img|input|meta|link|source|area|col|embed|track|wbr)$/i.test(tag);
    const close = selfClosing ? "" : `</${tag}>`;
    const inner = node.children.length > 0
        ? "\n" + node.children.map((c) => serializeNode(c, tag, indent, depth + 1)).join("\n") + "\n" + pad
        : (node.text ?? "");
    return pad + open + inner + close;
}

/** Parse the abbreviation into a node tree (null when unparseable). */
function parseAbbreviation(abbr: string): EmmetNode | null {
    // Root parse with a simple recursive-descent over the grammar:
    //   node := element (">" node | "+" node | "^" climb | group)*
    let pos = 0;
    const climbStack: EmmetNode[] = [];

    const parseGroup = (): EmmetNode | null => {
        // A "(" … ")" group parses as its own subtree.
        if (abbr[pos] === "(") {
            pos += 1;
            const group = parseChain(null);
            if (!group || abbr[pos] !== ")") return null;
            pos += 1;
            return group;
        }
        // An element token: the run up to the next structure character.
        const start = pos;
        while (pos < abbr.length && !/[>()^+]/.test(abbr[pos] ?? "")) pos += 1;
        return parseElementToken(abbr.slice(start, pos));
    };

    const parseChain = (parent: EmmetNode | null): EmmetNode | null => {
        let head: EmmetNode | null = null;
        let tail: EmmetNode | null = null;
        for (;;) {
            // End of input: at the ROOT level the chain is complete;
            // inside a nested ">" chain it is a parse ERROR (a trailing
            // ">" with no child — "div>" is not an abbreviation).
            if (pos >= abbr.length) return parent ? null : head;
            const node = parseGroup();
            if (!node) return null;
            if (parent) {
                parent.children.push(node);
            } else if (head === null) {
                head = node;
                tail = node;
            } else if (tail) {
                // Chain a SIBLING onto the last child of the root —
                // repeated "+" stays inside the CURRENT parent.
                tail.children.push(node);
                tail = node;
            }
            const op = abbr[pos];
            if (op === ">") {
                pos += 1;
                // Everything after ">" nests inside `node`.
                const nested = parseChain(node);
                if (!nested) return null;
                continue;
            }
            if (op === "+") {
                pos += 1;
                continue;
            }
            if (op === "^") {
                pos += 1;
                climbStack.push(node);
                continue;
            }
            return head ?? node;
        }
    };

    const parsed = parseChain(null);
    if (parsed === null || pos !== abbr.length) return null;
    // Apply any ^ climbs: climb nodes attach at the root level.
    if (climbStack.length > 0) {
        // Climbs are rare; attach them after the root as siblings.
        for (const climbed of climbStack) parsed.children.push(climbed);
    }
    return parsed;
}

/** The classic HTML5 skeleton the "!" / "html:5" abbreviations expand
 *  to (the "no ! / html:5 boilerplate" gap). Indented with the same
 *  two-space unit serializeNode emits, so the skeleton nests exactly
 *  like every other markup expansion in this module. */
const HTML5_BOILERPLATE = [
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

/* ── THE CSS ABBREVIATION RESOLVER ────────────────────────────────
 * The markup grammar above only emits tags; CSS buffers need the
 * property-alias half of Emmet ("no CSS abbreviations"). The subset:
 *
 *   · property aliases:            p10 → padding: 10px;   db → display: block;
 *   · "-" separates values:        p10-20 → padding: 10px 20px;
 *   · explicit unit letters:       p→% e→em r→rem x→px v→vh w→vw
 *                                  (w100p → width: 100%;)
 *   · hex colors on color-bearing
 *     properties, Emmet-expanded:  c#f → color: #ffffff;  c#f2a → #ff22aa
 *   · whitelisted keywords:        m0-auto → margin: 0px auto;
 *   · "!" suffix → !important:     p10! → padding: 10px !important;
 *
 * Zero-arg aliases (db, posa, oa…) carry their value in the table;
 * value-taking aliases need a value that parses, so a plain word like
 * "print" (p + "rint") never expands — Tab keeps its normal behavior.
 */

/** One CSS alias: the property it expands to, an optional FIXED value
 *  (zero-arg aliases like db), and its value-grammar flags. */
interface CssAlias {
    /** The CSS property the alias expands to. */
    prop: string;
    /** The FIXED value of a zero-arg alias (db → "block"). */
    value?: string;
    /** True when the property accepts a #hex color value (c, bg). */
    color?: boolean;
    /** True for UNITLESS properties (z-index, opacity…) — a bare number
     *  carries no px. */
    unitless?: boolean;
}

/** The alias table (property → the day-to-day Emmet set). */
const CSS_ALIASES: Record<string, CssAlias> = {
    p: {prop: "padding"},
    pt: {prop: "padding-top"},
    pr: {prop: "padding-right"},
    pb: {prop: "padding-bottom"},
    pl: {prop: "padding-left"},
    m: {prop: "margin"},
    mt: {prop: "margin-top"},
    mr: {prop: "margin-right"},
    mb: {prop: "margin-bottom"},
    ml: {prop: "margin-left"},
    w: {prop: "width"},
    h: {prop: "height"},
    mx: {prop: "max-width"},
    mn: {prop: "min-width"},
    bg: {prop: "background", color: true},
    c: {prop: "color", color: true},
    db: {prop: "display", value: "block"},
    di: {prop: "display", value: "inline"},
    dib: {prop: "display", value: "inline-block"},
    dn: {prop: "display", value: "none"},
    fl: {prop: "float"},
    cl: {prop: "clear"},
    pos: {prop: "position", value: "relative"},
    posa: {prop: "position", value: "absolute"},
    posr: {prop: "position", value: "relative"},
    poss: {prop: "position", value: "static"},
    t: {prop: "top"},
    b: {prop: "bottom"},
    l: {prop: "left"},
    r: {prop: "right"},
    z: {prop: "z-index", unitless: true},
    fs: {prop: "font-size"},
    ff: {prop: "font-family"},
    fw: {prop: "font-weight", unitless: true},
    lh: {prop: "line-height", unitless: true},
    ta: {prop: "text-align"},
    td: {prop: "text-decoration"},
    tt: {prop: "text-transform"},
    bd: {prop: "border"},
    bdb: {prop: "border-bottom"},
    bdt: {prop: "border-top"},
    bdl: {prop: "border-left"},
    bdr: {prop: "border-right"},
    bs: {prop: "border-style"},
    bw: {prop: "border-width"},
    br: {prop: "border-radius"},
    o: {prop: "overflow"},
    oa: {prop: "overflow", value: "auto"},
    oh: {prop: "overflow", value: "hidden"},
    bxz: {prop: "box-sizing"},
    cur: {prop: "cursor"},
    op: {prop: "opacity", unitless: true},
    lis: {prop: "list-style"},
};

/** The explicit unit letters a number may carry (px when absent). */
const CSS_UNIT_BY_LETTER: Record<string, string> = {
    p: "%",
    e: "em",
    r: "rem",
    x: "px",
    v: "vh",
    w: "vw",
};

/** The keyword values allowed as free segments ("keyword values pass
 *  through") — a CURATED list so a plain word before the caret (p +
 * "rint") never parses as a padding value. */
const CSS_KEYWORD_VALUES: ReadonlySet<string> = new Set([
    "auto", "none", "solid", "dashed", "dotted", "double", "hidden", "visible",
    "scroll", "block", "inline", "center", "left", "right", "top", "bottom",
    "absolute", "relative", "static", "fixed", "pointer", "default", "inherit",
    "initial", "unset", "bold", "bolder", "normal", "italic", "underline",
    "uppercase", "lowercase", "capitalize", "wrap", "nowrap", "both",
    "ellipsis", "clip", "flex", "grid", "baseline",
]);

/** Expand a 1/2/3-digit hex color to its 6-digit form the way Emmet
 *  does: #f → #ffffff (the digit fills every channel), #f2 → #f2f2f2,
 *  #f2a → #ff22aa (each digit doubled); 6 digits pass through. Null
 *  for the in-between lengths. */
function expandHexColor(digits: string): string | null {
    const d = digits.toLowerCase();
    if (d.length === 6) return "#" + d;
    if (d.length === 3) return "#" + d.split("").map((ch) => ch + ch).join("");
    if (d.length === 2) return "#" + d.repeat(3);
    if (d.length === 1) return "#" + d.repeat(6);
    return null;
}

/** Parse ONE value segment: number[+unit letter] | #hex | keyword.
 *  Null when the segment is not a value the grammar accepts. */
function parseCssValueSegment(segment: string, colorOK: boolean, unitless: boolean): string | null {
    if (segment.length === 0) return null;
    // A hex color (color-bearing properties only).
    if (segment[0] === "#") {
        if (!colorOK || !/^#[0-9a-fA-F]{1,6}$/.test(segment)) return null;
        return expandHexColor(segment.slice(1));
    }
    // A number with an optional single-letter unit (px by default —
    // bare numbers on UNITLESS properties carry no unit at all).
    const num = segment.match(/^(\d+(?:\.\d+)?)([perxvw])?$/);
    if (num) {
        if (num[2] !== undefined) return num[1] + CSS_UNIT_BY_LETTER[num[2]];
        return num[1] + (unitless ? "" : "px");
    }
    // A whitelisted keyword passes through verbatim.
    if (CSS_KEYWORD_VALUES.has(segment)) return segment;
    return null;
}

/** Try to expand a CSS abbreviation (p10, db, m10-20e, c#f2a!…).
 *  Returns "" when the input is not one — the caller keeps its normal
 *  Tab behavior. Pure + unit-tested. */
export function TryExpandCssAbbreviation(abbr: string): string {
    const trimmed = abbr.trim();
    if (trimmed.length === 0) return "";
    // The trailing "!" marks !important.
    let body = trimmed;
    let important = false;
    if (body.endsWith("!")) {
        important = true;
        body = body.slice(0, -1);
        if (body.length === 0) return "";
    }
    // The alias is the leading run of letters (longest match: mx wins
    // over m, posa over pos).
    const aliasMatch = body.match(/^[A-Za-z]+/);
    if (!aliasMatch) return "";
    const entry = CSS_ALIASES[aliasMatch[0].toLowerCase()];
    if (!entry) return "";
    const valuePart = body.slice(aliasMatch[0].length);
    if (valuePart.length === 0) {
        // Zero-arg aliases (db, posa, oa…) carry their value in the
        // table; value-taking properties need a value that parses.
        if (entry.value === undefined) return "";
        return `${entry.prop}: ${entry.value}${important ? " !important" : ""};`;
    }
    // A LEADING "-" before letters is the keyword form's separator
    // (ta-center → text-align: center); before digits it stays a parse
    // error (p-10 is not a negative number in this grammar).
    const valueList = /^-[A-Za-z]/.test(valuePart) ? valuePart.slice(1) : valuePart;
    // "-" separates multiple values; EVERY segment must parse.
    const values: string[] = [];
    for (const segment of valueList.split("-")) {
        const value = parseCssValueSegment(segment, entry.color === true, entry.unitless === true);
        if (value === null) return "";
        values.push(value);
    }
    return `${entry.prop}: ${values.join(" ")}${important ? " !important" : ""};`;
}

/** Try to expand an abbreviation. Returns the markup ("" when the
 *  input is not an expandable abbreviation — the caller keeps its
 *  normal Tab behavior). Pure + unit-tested.
 *
 *  `context` routes the buffer: a CSS-like kind/file resolves through
 *  the CSS property resolver (no markup operator needed); everything
 *  else — including a missing context — keeps the markup grammar,
 *  which also owns the "!" / "html:5" boilerplate (html-like only:
 *  the CSS path never expands them). */
export function TryExpandEmmet(abbr: string, context?: EmmetExpandContext): string {
    const trimmed = abbr.trim();
    if (trimmed.length === 0) return "";
    // CSS contexts: the property-alias resolver owns the buffer.
    if (context && EmmetCssLike(context.kind, context.fileName)) {
        return TryExpandCssAbbreviation(trimmed);
    }
    // The classic HTML5 boilerplate abbreviations (html-like kinds).
    const lower = trimmed.toLowerCase();
    if (lower === "!" || lower === "html:5") return HTML5_BOILERPLATE;
    // A bare word with no Emmet syntax is NOT an abbreviation (Tab is
    // then indentation/snippet duty) — require at least one operator
    // or a class/id marker.
    if (!/[.#>+^*{}[\]@]/.test(trimmed)) return "";
    const tree = parseAbbreviation(trimmed);
    if (!tree) return "";
    // Expand repeats at the ROOT level (li.item*3): the renderer clones
    // the root with $-numbering applied to classes/ids/text.
    const renderRoot = (root: EmmetNode, _index: number): string => {
        if (root.repeat <= 1) return serializeNode(root, "", "  ", 0);
        const out: string[] = [];
        for (let i = 0; i < root.repeat; i++) {
            const numbered: EmmetNode = {
                ...root,
                id: root.id ? applyNumbering(root.id, i, root.numberFrom) : root.id,
                classes: root.classes.map((c) => applyNumbering(c, i, root.numberFrom)),
                text: root.text !== undefined ? applyNumbering(root.text, i, root.numberFrom) : root.text,
            };
            out.push(serializeNode(numbered, "", "  ", 0));
        }
        return out.join("\n");
    };
    return renderRoot(tree, 0);
}

/** A computed expansion: the replacement text plus the source range
 *  [start, end) it replaces. */
export interface EmmetExpansion {
    text: string;
    start: number;
    end: number;
}

/** Expand the abbreviation ENDING at the caret — the shared entry
 *  point for the editors' Tab handling and the command palette's
 *  "Emmet: Expand Abbreviation" (the extracted, reusable core of the
 *  old inline Tab logic). `text` is the whole buffer; `caret` the
 *  offset the abbreviation runs up to. Null when the word before the
 *  caret is not an expandable abbreviation (the caller keeps its
 *  normal Tab behavior). Pure + unit-tested. */
export function ExpandEmmetAtCaret(
    text: string,
    caret: number,
    context?: EmmetExpandContext
): EmmetExpansion | null {
    const abbr = EmmetWordBefore(text, caret);
    if (abbr.length === 0) return null;
    const expanded = TryExpandEmmet(abbr, context);
    if (expanded.length === 0) return null;
    return {text: expanded, start: caret - abbr.length, end: caret};
}
