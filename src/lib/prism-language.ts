/**
 * prism-language — the Prism language id for a file kind.
 *
 * Extracted from components/file-viewer.tsx (the
 * remaining-issues round kept that file under the 8,500-line lint
 * ceiling; the map is pure and shared by the viewer, the edit-mode
 * backdrop and the fence-language helpers).
 *
 * One map for every consumer: the view-mode highlighter, the
 * EDIT-mode backdrop (the textarea text turns transparent and a Prism
 * <pre> shines through), and fenced markdown code blocks.
 * `.ini/.cfg/.conf` text files map to the ini grammar (it was already
 * registered but never reachable — the view map fell to undefined for
 * the whole `text` kind).
 */
import type {FileKind} from "@/lib/scripts";

export function prismLanguageFor(kind: FileKind, fileName: string): string | undefined {
    switch (kind) {
        case "json":
            return "json";
        case "yaml":
            return "yaml";
        case "toml":
            return "toml";
        case "sql":
            return "sql";
        case "css":
            return "css";
        case "r":
            return "r";
        case "javascript":
            return "javascript";
        case "typescript":
            return "typescript";
        case "matlab":
            return "matlab";
        case "java":
            return "java";
        case "c":
            return "c";
        case "cpp":
            return "cpp";
        case "shell":
            return "bash";
        // the remaining registry languages.
        case "ruby":
            return "ruby";
        case "php":
            return "php";
        case "go":
            return "go";
        // FIX
        // also some other languages"): html → "markup" and markdown →
        // "markdown" were MISSING from this map, so the view source / the
        // edit-mode backdrop fell through to NO grammar (plain gray) — the
        // "markup" grammar wasn't even registered in highlighter.ts.
        case "html":
            return "markup";
        case "markdown":
            return "markdown";
        // the six new registry languages.
        case "lua":
            return "lua";
        case "perl":
            return "perl";
        case "rust":
            return "rust";
        case "julia":
            return "julia";
        case "kotlin":
            return "kotlin";
        case "swift":
            return "swift";
        // the Windows-native scripting pair.
        case "powershell":
            return "powershell";
        case "batch":
            return "batch";
        case "zig":
            return "zig";
        case "dart":
            return "dart";
        case "groovy":
            return "groovy";
        case "scala":
            return "scala";
        case "elixir":
            return "elixir";
        case "haskell":
            return "haskell";
        case "erlang":
            return "erlang";
        case "clojure":
            return "clojure";
        case "ocaml":
            return "ocaml";
        case "fsharp":
            return "fsharp";
        case "graphql":
            return "graphql";
        case "text":
            //.diff /.patch highlight with the DIFF grammar
            // (registered) — +/- lines, hunk headers, file
            // headers all get their own colors.
            if (/\.(diff|patch)$/i.test(fileName)) return "diff";
            return /\.(ini|cfg|conf)$/i.test(fileName) ? "ini" : undefined;
        default:
            return undefined;
    }
}
