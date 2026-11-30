/**
 * highlight-worker-parity.test.ts — unit tests for the
 * remaining-issues round: the highlight WORKER's grammar registry must
 * produce token trees IDENTICAL to the main-thread singleton's, and
 * the worker module must LOAD without crashing.
 *
 * Why this exists (the bugs this round fixed):
 *   ▸ the worker's REGISTRY registered grammars OUT OF DEPENDENCY
 *     ORDER — markdown (extends markup, embeds yaml) ran BEFORE either
 *     dependency, the partial grammar crashed the module at import
 *     ("undefined is not an object (evaluating
 *     'languages.markdown[url].inside')"), and EVERY
 *     tokenizeHighlight() call in the app silently fell back to the
 *     main thread (the CSS/HTML edit flicker + the view↔edit switch
 *     lag reports).
 *   ▸ 'clike' was never registered (javascript/java/c/go/… extend it).
 *   ▸ css ran BEFORE markup, so markup.tag.addInlined('style','css')
 *     never happened and the worker's <style> tokenization diverged
 *     from the main thread's.
 *   ▸ the main thread imported react-syntax-highlighter's ROOT index,
 *     which pulls the FULL refractor index (~270 grammars) onto the
 *     shared singleton — js-extras unshifts a control-flow alias onto
 *     javascript's keyword list, other extras mutate css — so even a
 *     healthy worker would have painted different trees than the sync
 *     keystroke-frame tokenizer (colors flipping between the typing
 *     frame and the 150 ms pause refresh). The highlighter now uses
 *     the deep prism-light entry and registers exactly the worker's
 *     grammar set.
 *
 * The worker module (src/lib/highlight-worker.ts) drives
 * `self.onmessage` — under vitest's node environment we shim a minimal
 * `self` (the same contract the browser module worker honors) and call
 * the handler directly, synchronously.
 */
import {beforeAll, describe, expect, it} from "vitest";

// MUST come before highlight-client: importing the shared highlighter
// registers every grammar on the refractor/core singleton — exactly
// what the app's module graph guarantees at runtime.
import "@/lib/highlighter";
import {tokenizeSyncMain, type SerializedToken} from "@/lib/highlight-client";

/* ── the worker harness (the browser contract, in-process) ───────── */

type WorkerReply = { id: number; tokens?: SerializedToken[]; error?: string };
const replies: WorkerReply[] = [];

beforeAll(async () => {
    // The worker source assigns self.onmessage and self.postMessage is
    // its reply channel — shim both on the Node global.
    // ORDER NOTE: `bun test` runs every file in ONE shared process, so
    // the worker module may ALREADY be imported by an earlier suite —
    // a cached import re-registers nothing on our replacement self
    // object. Preserve the already-registered handler across the swap
    // so this file works in EITHER file order under both runners (the
    // worker handler resolves `self` at CALL time, so its replies land
    // in OUR capture array once globalThis.self points here).
    const priorSelf = (globalThis as unknown as {self?: {onmessage?: unknown}}).self;
    const priorHandler = typeof priorSelf?.onmessage === "function" ? priorSelf.onmessage : null;
    (globalThis as unknown as { self: unknown }).self = {
        postMessage: (m: WorkerReply) => replies.push(m),
        onmessage: priorHandler as ((ev: { data: unknown }) => void) | null,
    };
    await import("@/lib/highlight-worker");
});

/** Drive the worker's onmessage synchronously and return its tokens. */
function workerTokenize(code: string, language: string): SerializedToken[] | null {
    const handler = (globalThis as unknown as { self: { onmessage: (ev: { data: unknown }) => void } }).self.onmessage;
    if (typeof handler !== "function") {
        throw new Error("worker onmessage was never wired — the module died at import");
    }
    const before = replies.length;
    handler({ data: { id: before + 1, code, language } });
    const reply = replies[replies.length - 1];
    if (replies.length === before || !reply) throw new Error("worker did not reply");
    if (reply.error) throw new Error("worker replied with an error: " + reply.error);
    return reply.tokens ?? null;
}

/* ── the parity matrix ───────────────────────────────────────────── */

/** Every language the app's language maps can hand to the pipeline:
 *  prismLanguageFor + jsxLanguageFor + the fence-language ids + the
 *  aliases the grammars themselves own (html/xml via markup, js). */
const PARITY_MATRIX: Array<[string, string]> = [
    ["python", "import os\n\ndef f(x):\n    return x + 1\n"],
    ["bash", "# comment\necho \"hi\" | grep h\nfor i in 1 2; do ls; done\n"],
    ["json", "{\"a\": [1, 2], \"b\": \"s\"}\n"],
    ["yaml", "key: value\nlist:\n  - a\n  - b\n"],
    ["toml", "[section]\nkey = \"value\"\nnum = 3\n"],
    ["sql", "SELECT a, b FROM t WHERE c = 1;\n"],
    ["r", "x <- c(1, 2)\nmean(x)\n"],
    ["javascript", "const x = 1;\nasync function f() { return await g(); }\n"],
    ["js", "const x = 1;\n"],
    ["typescript", "const x: number = 1;\ninterface A { b: string }\n"],
    ["jsx", "const el = <div className=\"x\">{v}</div>;\n"],
    ["tsx", "const el = <div className=\"x\">{v}</div>;\n"],
    ["matlab", "x = [1 2];\nfor i = 1:3\n  disp(i)\nend\n"],
    ["java", "class A { int b = 3; void f() { return; } }\n"],
    ["c", "#include <stdio.h>\nint main() { return 0; }\n"],
    ["cpp", "namespace n { class A { public: int b; }; }\n"],
    // css + the HTML <style> embed — the user-reported flicker case.
    ["css", "/* c */\n@media screen {\n  .cls, #id {\n    color: red;\n    margin: 0 auto;\n  }\n}\n"],
    ["markup", "<html><head><title>T</title><style>\nbody {\n  color: red;\n  margin: 0 auto;\n}\n</style></head><body><p class=\"x\">hi</p></body></html>"],
    ["html", "<html><head><style>\nbody { color: red; }\n</style></head></html>"],
    ["xml", "<root attr=\"v\"><child>text</child></root>\n"],
    ["ini", "[section]\nkey = value\n"],
    ["ruby", "def f(x)\n  x.each { |y| puts y }\nend\n"],
    ["php", "<?php\nfunction f($x) { return $x + 1; }\n?>\n"],
    ["go", "package main\nfunc main() { println(\"hi\") }\n"],
    ["lua", "local x = 1\nfunction f() return x end\n"],
    ["perl", "my $x = 1;\nsub f { return $x; }\n"],
    ["rust", "fn main() {\n    let x: i32 = 3;\n    println!(\"{}\", x);\n}\n"],
    ["julia", "function f(x)\n    return x + 1\nend\n"],
    ["kotlin", "fun main() {\n    val x = 3\n}\n"],
    ["swift", "let x = 3\nfunc f() -> Int { return x }\n"],
    ["powershell", "Get-ChildItem | Where-Object { $_.Name -eq \"a\" }\n"],
    ["batch", "@echo off\nset X=1\nif \"%X%\"==\"1\" echo yes\n"],
    ["zig", "const std = @import(\"std\");\npub fn main() void {}\n"],
    ["dart", "void main() {\n  print('hi');\n}\n"],
    ["groovy", "def x = 3\nprintln \"hi ${x}\"\n"],
    ["scala", "object A {\n  def f(x: Int): Int = x + 1\n}\n"],
    ["elixir", "defmodule M do\n  def f(x), do: x + 1\nend\n"],
    ["haskell", "module M where\n\nf :: Int -> Int\nf x = x + 1\n"],
    ["erlang", "-module(m).\nf(X) -> X + 1.\n"],
    ["clojure", "(defn f [x] (+ x 1))\n"],
    ["ocaml", "let f x = x + 1\n"],
    ["fsharp", "let f x = x + 1\nprintfn \"hi\"\n"],
    ["graphql", "query Q {\n  field(arg: 1) {\n    sub\n  }\n}\n"],
    ["diff", "--- a/f\n+++ b/f\n@@ -1 +1 @@\n-a\n+b\n"],
    // markdown AFTER its dependencies are registered on BOTH sides —
    // front-matter (yaml embed) + fenced python code.
    ["markdown", "---\ntitle: t\n---\n\n# Head\n\nSome *text* and `code`.\n\n```python\nx = 1\n```\n"],
];

describe("highlight worker parity", () => {
    it("loads the worker module without crashing (dependency-ordered registry)", () => {
        // The pre-fix worker died at import (markdown registered before
        // markup/yaml) — onmessage was never wired.
        expect(typeof (globalThis as unknown as { self: { onmessage?: unknown } }).self.onmessage).toBe("function");
    });

    it("registers the base grammars the family languages extend", () => {
        // clike is the base of javascript/java/c/go/kotlin/dart/groovy/
        // fsharp — the old registry never registered it.
        const js = workerTokenize("const a = 1;", "javascript");
        expect(js).not.toBeNull();
        // The token tree must carry KEYWORD tokens (a broken extend
        // produces an empty/partial grammar with no keyword branch).
        const types = new Set<string>();
        const walk = (list: SerializedToken[] | undefined): void => {
            for (const t of list ?? []) {
                for (const ty of t.types) types.add(ty);
                if (t.children) walk(t.children);
            }
        };
        walk(js!);
        expect(types.has("keyword")).toBe(true);
    });

    it("embeds css inside HTML <style> blocks (markup registered before css)", () => {
        const html = workerTokenize("<style>\nbody {\n  color: red;\n}\n</style>", "markup");
        expect(html).not.toBeNull();
        // The embed tokenizes the declarations: property/value/color
        // tokens must appear INSIDE the style block (the pre-fix worker
        // registered css before markup so the embed never ran).
        const types = new Set<string>();
        const walk = (list: SerializedToken[] | undefined): void => {
            for (const t of list ?? []) {
                for (const ty of t.types) types.add(ty);
                if (t.children) walk(t.children);
            }
        };
        walk(html!);
        // language-css marks the embedded region; selector + property
        // prove the css grammar itself ran inside it.
        expect(types.has("language-css")).toBe(true);
        expect(types.has("selector")).toBe(true);
        expect(types.has("property")).toBe(true);
    });

    it.each(PARITY_MATRIX)(
        "paints identical trees for %s (worker === main-thread singleton)",
        (language, code) => {
            const main = tokenizeSyncMain(code, language);
            expect(main).not.toBeNull();
            const worker = workerTokenize(code, language);
            expect(JSON.stringify(worker)).toBe(JSON.stringify(main));
        }
    );

    it("keeps the main-thread grammar set unpolluted by full-refractor extras", () => {
        // react-syntax-highlighter's ROOT index pulls the full
        // refractor index; js-extras unshifts a control-flow alias onto
        // javascript's keyword list. The deep prism-light import keeps
        // the singleton's trees equal to the worker's — "return" must
        // stay a plain keyword token on BOTH sides.
        const main = tokenizeSyncMain("function f() { return 1; }", "javascript");
        const worker = workerTokenize("function f() { return 1; }", "javascript");
        const mainStr = JSON.stringify(main);
        expect(mainStr).not.toContain("control-flow");
        expect(JSON.stringify(worker)).toBe(mainStr);
    });
});
