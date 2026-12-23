/**
 * semantic-fallback.test.ts — unit tests for src/lib/semantic-fallback.ts
 * (the PURE semantic-token classifier for languages WITHOUT an LSP
 * server).
 *
 * Covered on three language samples (JS, Java, Go):
 *   - definition-like: after def/func/function/let/const/class keywords
 *   - call-like (followed by "(") and method-like (.name())
 *   - type-like (Capitalized) and constant-like (ALL_CAPS → macro)
 *   - statement-start assignments ("=" and ":=", never "==" / "=>")
 *   - identifiers inside comments and strings never classify
 *   - the delta encoding matches the shared LSP legend + the standard
 *     five-int-per-token format (the same shape /api/lsp/semantic-tokens
 *     emits)
 */
import {describe, expect, it} from "vitest";
import {
    BuildFallbackTokens,
    BuildSemanticFallback,
    ClassifyIdentifier,
    EncodeFallbackTokens,
    MAX_FALLBACK_TOKENS,
} from "@/lib/semantic-fallback";
import {SEMANTIC_TOKENS_LEGEND} from "@/lib/lsp-mapping";

/** The classifier shorthand: classify `name` inside a full line. */
function classifyOf(line: string, name: string): string {
    const idx = line.indexOf(name);
    expect(idx).toBeGreaterThanOrEqual(0);
    return ClassifyIdentifier(line, idx, idx + name.length);
}

describe("ClassifyIdentifier — the JS sample", () => {
    const JS = [
        "const MAX_RETRIES = 3;",
        "let count = 0;",
        "function parseConfig(text) {",
        "  const result = JSON.parse(text);",
        "  if (result == null) return null;",
        "  return buildResponse(result);",
        "}",
    ].join("\n");

    it("classifies definitions, calls, methods, constants and variables", () => {
        expect(classifyOf("const MAX_RETRIES = 3;", "MAX_RETRIES")).toBe("macro");
        expect(classifyOf("let count = 0;", "count")).toBe("variable");
        expect(classifyOf("function parseConfig(text) {", "parseConfig")).toBe("function");
        // ALL_CAPS wins over Capitalized — JSON reads constant-like.
        expect(classifyOf("  const result = JSON.parse(text);", "JSON")).toBe("macro");
        expect(classifyOf("  const result = JSON.parse(text);", "parse")).toBe("method");
        expect(classifyOf("  const result = JSON.parse(text);", "result")).toBe("variable");
        expect(classifyOf("  return buildResponse(result);", "buildResponse")).toBe("function");
    });

    it("never treats a == comparison as an assignment", () => {
        expect(classifyOf("  if (result == null) return null;", "result")).toBe("");
    });

    it("skips identifiers inside comments and strings", () => {
        // A name that ONLY occurs inside a string never yields a token.
        const tokens = BuildFallbackTokens(JS, "app.js");
        const names = tokens.map((t) => t.tokenType);
        expect(names).not.toContain("comment");
        // The string literal's contents were masked — no token on the
        // \"text\" parameter beyond its identifier use.
        const jsWithString = "const greeting = \"function fake(x) {\";";
        const strTokens = BuildFallbackTokens(jsWithString, "app.js");
        expect(strTokens.some((t) => t.tokenType === "function")).toBe(false);
    });
});

describe("ClassifyIdentifier — the Java sample", () => {
    it("classifies classes, types and methods", () => {
        expect(classifyOf("public class Service {", "Service")).toBe("class");
        expect(classifyOf("  private final Logger logger = new Logger();", "Logger")).toBe("type");
        expect(classifyOf("    logger.info(\"hello\");", "info")).toBe("method");
        expect(classifyOf("    return new Service();", "Service")).toBe("class");
        expect(classifyOf("  public static final int LIMIT = 10;", "LIMIT")).toBe("macro");
    });
});

describe("ClassifyIdentifier — the Go sample", () => {
    it("classifies funcs, methods, := variables and constants", () => {
        expect(classifyOf("func main() {", "main")).toBe("function");
        expect(classifyOf("  fmt.Println(\"hi\")", "Println")).toBe("method");
        expect(classifyOf("  count := 0", "count")).toBe("variable");
        expect(classifyOf("  if err != nil {", "err")).toBe("");
        expect(classifyOf("const MaxSize = 100", "MaxSize")).toBe("variable");
        expect(classifyOf("const MAX_SIZE = 100", "MAX_SIZE")).toBe("macro");
        expect(classifyOf("  result := compute(data)", "compute")).toBe("function");
    });
});

describe("BuildFallbackTokens — masking + caps", () => {
    it("masks # comments for the hash-comment families", () => {
        // A .sh file: the whole # line must vanish from the tokens.
        const sh = [
            "# function fake(x) {",
            "echo hello",
        ].join("\n");
        const tokens = BuildFallbackTokens(sh, "run.sh");
        expect(tokens.some((t) => t.tokenType === "function")).toBe(false);
    });

    it("caps the emitted token count", () => {
        const many = Array(20000).fill("call_it()").join("\n");
        expect(BuildFallbackTokens(many, "big.js").length).toBe(MAX_FALLBACK_TOKENS);
    });
});

describe("EncodeFallbackTokens — the LSP wire shape", () => {
    it("delta-encodes against the SHARED legend (the same array the LSP route emits)", () => {
        const result = BuildSemanticFallback("function parse(text) {\n  return wrap(parse);\n}\n", "app.js");
        // The legend is the frozen shared list, not a copy of another.
        expect(result.legend).toBe(SEMANTIC_TOKENS_LEGEND);
        // Five ints per token, monotonically advancing lines.
        expect(result.data.length % 5).toBe(0);
        const tokens = BuildFallbackTokens("function parse(text) {\n  return wrap(parse);\n}\n", "app.js");
        expect(result.data.length).toBe(tokens.length * 5);
        // First token: line 1, char 9 ("parse"), length 5, type function.
        const fnIdx = SEMANTIC_TOKENS_LEGEND.indexOf("function");
        expect(result.data.slice(0, 5)).toEqual([1, 9, 5, fnIdx, 0]);
        // Decoding round-trip: line 2's first token resets the column.
        let line = 1;
        let char = 9;
        for (let i = 5; i < result.data.length; i += 5) {
            line += result.data[i];
            char = result.data[i] === 0 ? char + result.data[i + 1] : result.data[i + 1];
        }
        expect(line).toBe(tokens[tokens.length - 1].line);
    });

    it("skips unknown token types instead of emitting a corrupt row", () => {
        const encoded = EncodeFallbackTokens([{line: 1, startChar: 0, length: 3, tokenType: "not-a-legend-type"}]);
        expect(encoded.data).toEqual([]);
        // The legend still rides along.
        expect(encoded.legend).toBe(SEMANTIC_TOKENS_LEGEND);
    });
});
