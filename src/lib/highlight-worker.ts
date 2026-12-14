/**
 * highlight-worker — REAL off-main-thread Prism tokenization.
 *
 * For a long time the "Web worker highlighting" setting existed but
 * gated no worker at all: Prism tokenized on the main thread
 * (~1.8 s per 500-line chunk per the code's own measurements),
 * which was the root cause of the "show full code" freeze on long
 * Python files. This module is the actual Worker: it registers the
 * SAME grammars the main-thread PrismLight build registers (via the
 * refractor language modules react-syntax-highlighter itself uses),
 * tokenizes `code` with Prism.tokenize and posts back a serialized
 * token tree (plain JSON — structured-clone safe).
 *
 * The main thread renders the tree through the SAME
 * react-syntax-highlighter createElement pipeline (see
 * src/components/worker-highlight.tsx), so the painted output is
 * pixel-identical to the main-thread path.
 */

// MUST be first: sets self.Prism.{manual, disableWorkerMessageHandler}
// before prismjs evaluates, or Prism's own JSON-based worker listener
// throws on our structured-clone messages (see worker-globals.ts).
import "./worker-globals";
// remaining-issues fix: import the PRISM-CORE ONLY build — the
// SAME base module refractor/core builds on (prismjs/components/
// prism-core). The full "prismjs" entry ships with the markup / css /
// clike / javascript grammars pre-registered: the refractor grammar
// modules below then silently skipped them ("do not duplicate
// registrations"), and the resulting token trees DISAGREED with the
// main thread's refractor/core tokenization for exactly the constructs
// those built-ins own — the CSS inside a <style>…</style> block was a
// colored "property" token on the main thread (the synchronous
// keystroke-frame tokenizer) and RAW PLAIN TEXT from the worker (the
// 150 ms pause refresh), so editing an HTML file flipped the colors
// on/off on every typing pause ("coloring is not persistent during
// writing the code"). With the clean core, both sides run the SAME
// grammar modules over the SAME Prism base and produce identical
// trees for every language.
import Prism from "prismjs/components/prism-core";
// The token → plain-JSON serializer is SHARED with the main-thread
// synchronous tokenizer (src/lib/highlight-client.ts) so both sides
// produce the exact same SerializedToken tree.
import {serializeTokens} from "./highlight-serialize";
// The grammar set mirrors src/lib/highlighter.ts (PrismLight).
import python from "refractor/lang/python.js";
import bash from "refractor/lang/bash.js";
import json from "refractor/lang/json.js";
import markdown from "refractor/lang/markdown.js";
import yaml from "refractor/lang/yaml.js";
import toml from "refractor/lang/toml.js";
import sql from "refractor/lang/sql.js";
import r from "refractor/lang/r.js";
import javascript from "refractor/lang/javascript.js";
import typescript from "refractor/lang/typescript.js";
import jsx from "refractor/lang/jsx.js";
import tsx from "refractor/lang/tsx.js";
import matlab from "refractor/lang/matlab.js";
import java from "refractor/lang/java.js";
import c from "refractor/lang/c.js";
import cpp from "refractor/lang/cpp.js";
// clike — the base of javascript/java/c/go/kotlin/dart/groovy/fsharp.
// refractor/core bundles it on the MAIN thread; the worker's clean
// prism-core build does NOT, so it must be imported and registered
// explicitly (see the REGISTRY comment).
import clike from "refractor/lang/clike.js";
import css from "refractor/lang/css.js";
import ini from "refractor/lang/ini.js";
import ruby from "refractor/lang/ruby.js";
import markupTemplating from "refractor/lang/markup-templating.js";
import php from "refractor/lang/php.js";
import go from "refractor/lang/go.js";
import markup from "refractor/lang/markup.js";
import lua from "refractor/lang/lua.js";
import perl from "refractor/lang/perl.js";
import rust from "refractor/lang/rust.js";
import julia from "refractor/lang/julia.js";
import kotlin from "refractor/lang/kotlin.js";
import swift from "refractor/lang/swift.js";
import powershell from "refractor/lang/powershell.js";
import batch from "refractor/lang/batch.js";
import zig from "refractor/lang/zig.js";
import dart from "refractor/lang/dart.js";
import groovy from "refractor/lang/groovy.js";
import scala from "refractor/lang/scala.js";
import elixir from "refractor/lang/elixir.js";
import haskell from "refractor/lang/haskell.js";
import erlang from "refractor/lang/erlang.js";
import clojure from "refractor/lang/clojure.js";
import ocaml from "refractor/lang/ocaml.js";
import fsharp from "refractor/lang/fsharp.js";
import graphql from "refractor/lang/graphql.js";
import diff from "refractor/lang/diff.js";

type Register = (P: typeof Prism) => void;
// refractor v3 grammar modules (jsx/tsx and friends) call Prism.register(fn)
// for their dependencies — an API raw prismjs does NOT ship (refractor's
// core.js adds it on its own instance). Without this shim the REGISTRY loop
// below dies at import with "Prism.register is not a function", killing the
// whole worker and silently falling highlighting back to the main thread.
// The shim mirrors refractor core's register() exactly: run the grammar
// once, deduped by its displayName.
type RegistrableGrammar = Register & { displayName?: string };
if (typeof (Prism as unknown as { register?: unknown }).register !== "function") {
    (Prism as unknown as {
        register: (grammar: RegistrableGrammar) => void
    }).register = (grammar: RegistrableGrammar): void => {
        if (grammar.displayName && Prism.languages[grammar.displayName] === undefined) {
            grammar(Prism);
        }
    };
}
// The REGISTRY in STRICT DEPENDENCY ORDER (the remaining-issues
// pass). The previous order listed languages roughly by "popularity"
// (python, bash, json, markdown …, markup way down the order) — but the
// refractor grammar modules are Prism functions that EXTEND / READ
// their dependencies DURING registration:
//   ▸ markdown extends 'markup' and reads 'yaml' (front-matter) —
//     registered BEFORE either, `Prism.languages.extend('markup', {})`
//     cloned undefined, the insertBefore loop then built a PARTIAL
//     grammar, and the cross-reference pass at the bottom of the
//     markdown module threw ("undefined is not an object (evaluating
//     'languages.markdown[url].inside')") — the WORKER DIED AT IMPORT,
//     every tokenizeHighlight() call failed, and every surface fell
//     back to main-thread Prism (the CSS/HTML edit-mode flicker +
//     the view↔edit switch lag reports).
//   ▸ 'clike' was NEVER registered — javascript/java/c/go/kotlin/
//     dart/groovy/fsharp all `extend('clike', …)` and would have
//     crashed the same way once markdown stopped dying first.
//   ▸ css registers `markup.tag.addInlined('style', 'css')` so the CSS
//     inside an HTML <style> block tokenizes — css BEFORE markup meant
//     the embed never happened and the worker's HTML trees DISAGREED
//     with the main thread's (the "colors flip off/on while writing"
//     report).
//   ▸ jsx extends 'markup' + 'javascript', tsx extends 'jsx' +
//     'typescript', scala extends 'java', cpp extends 'c',
//     graphql embeds 'markdown', php needs 'markup-templating'.
// The order below registers every dependency before its dependents —
// verified by unit test (worker-vs-main token equality for every
// language the app maps) and by the startup crash being gone.
const REGISTRY: Array<[string, Register | Register[]]> = [
    // ── base grammars (no dependencies) ──
    ["markup", markup],
    ["clike", clike],
    // css AFTER markup so markup.tag.addInlined('style', 'css') runs
    // (the HTML <style> embed).
    ["css", css],
    // javascript AFTER clike (it extends clike).
    ["javascript", [javascript, typescript, jsx, tsx]],
    ["typescript", typescript],
    ["jsx", jsx],
    ["tsx", tsx],
    // yaml BEFORE markdown (markdown's front-matter block embeds it).
    ["yaml", yaml],
    // markdown AFTER markup + yaml.
    ["markdown", markdown],
    // graphql AFTER markdown (its block strings embed markdown).
    ["graphql", graphql],
    // c AFTER clike; cpp AFTER c; java AFTER clike; scala AFTER java.
    ["c", c],
    ["cpp", cpp],
    ["java", java],
    ["scala", scala],
    // the clike-family remainder.
    ["go", go],
    ["kotlin", kotlin],
    ["dart", dart],
    ["groovy", groovy],
    ["fsharp", fsharp],
    // markup-templating AFTER markup; php AFTER markup-templating.
    ["markup-templating", markupTemplating],
    ["php", php],
    // ── standalone grammars (any order) ──
    ["python", python],
    ["bash", bash],
    ["json", json],
    ["toml", toml],
    ["sql", sql],
    ["r", r],
    ["matlab", matlab],
    ["ini", ini],
    ["ruby", ruby],
    ["lua", lua],
    ["perl", perl],
    ["rust", rust],
    ["julia", julia],
    ["swift", swift],
    ["powershell", powershell],
    ["batch", batch],
    ["zig", zig],
    ["elixir", elixir],
    ["haskell", haskell],
    ["erlang", erlang],
    ["clojure", clojure],
    ["ocaml", ocaml],
    ["diff", diff],
];
for (const [name, mod] of REGISTRY) {
    if (Array.isArray(mod)) {
        for (const m of mod) m(Prism);
        // Group entries (["javascript", [javascript, typescript, jsx,
        // tsx]]) name a language whose grammar the FIRST module sets —
        // mirror it under the group name when the module itself did
        // not (defense in depth; javascript does set it).
        const primary = Prism.languages[(mod[0] as RegistrableGrammar).displayName as string];
        if (!Prism.languages[name] && primary) {
            Prism.languages[name] = primary;
        }
    } else {
        mod(Prism);
    }
}
// Aliases PrismLight registers on the main thread — keep the worker's
// language lookup table in lockstep with it.
if (Prism.languages.javascript) Prism.languages.js = Prism.languages.javascript;

// The serialized token shape + serializer live in the shared module
// (re-exported here so the existing "from ./highlight-worker" type
// imports keep resolving unchanged).
export type {SerializedToken} from "./highlight-serialize";

self.onmessage = (ev: MessageEvent) => {
    const {id, code, language} = ev.data as { id: number; code: string; language?: string };
    try {
        const grammar =
            (language && Prism.languages[language]) || Prism.languages.python;
        const tokens = serializeTokens(Prism.tokenize(code, grammar));
        (self as unknown as Worker).postMessage({id, tokens});
    } catch (err) {
        (self as unknown as Worker).postMessage({
            id,
            error: err instanceof Error ? err.message : String(err),
        });
    }
};
