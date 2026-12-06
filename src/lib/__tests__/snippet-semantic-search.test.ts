/**
 * The semantic snippet search tests — shape matching that survives
 * renamed identifiers, different literals, extra comments and partial
 * queries, while ranking structurally different code low.
 */
import {describe, expect, it} from "vitest";
import {
    detectLanguage,
    searchByShape,
    shapeSimilarity,
    tokenizeShape,
} from "@/lib/snippet-semantic-search";

describe("the shape tokenizer", () => {
    it("collapses identifiers and numbers, drops comments entirely", () => {
        const tokens = tokenizeShape("total = 0  # start fresh\ncount = 10", "python");
        expect(tokens).toContain("id");
        expect(tokens).toContain("num");
        expect(tokens).toContain("=");
        // Comments are shape-neutral — no tokens at all.
        expect(tokens).not.toContain("#");
        expect(tokens).not.toContain("start");
    });

    it("keeps keywords verbatim and tracks Python indentation", () => {
        const tokens = tokenizeShape("def f():\n    for i in x:\n        pass", "python");
        expect(tokens.filter((t) => t === "def").length).toBe(1);
        expect(tokens.filter((t) => t === "for").length).toBe(1);
        expect(tokens.filter((t) => t === "«ind»").length).toBe(2);
    });

    it("detects the language by markers", () => {
        expect(detectLanguage("def main():\n    pass")).toBe("python");
        expect(detectLanguage("const x = () => { return 1 };")).toBe("js");
    });
});

describe("shape similarity", () => {
    it("scores the same program modulo names/literals/comments near 1", () => {
        const a = "def estimate(n):\n    total = 0\n    for i in range(n):\n        total += i * 2\n    return total";
        const b = "def sum_up(count):\n    acc = 0  # accumulate\n    for j in range(count):\n        acc += j * 3\n    return acc";
        expect(shapeSimilarity(a, b)).toBeGreaterThan(0.85);
    });

    it("scores the exact same code at 1", () => {
        const code = "with open(path) as f:\n    data = f.read()";
        expect(shapeSimilarity(code, code)).toBe(1);
    });

    it("scores structurally different code low", () => {
        const loop = "for i in range(10):\n    total += i\nprint(total)";
        const branch = "if x > 10:\n    print('big')\nelse:\n    print('small')";
        expect(shapeSimilarity(loop, branch)).toBeLessThan(0.5);
    });

    it("survives a partial query against the fuller saved snippet", () => {
        const saved =
            "def read_config(path):\n    try:\n        with open(path) as f:\n            return json.load(f)\n    except FileNotFoundError:\n        return {}";
        const query = "with open(path) as f:\n    json.load(f)";
        expect(shapeSimilarity(query, saved)).toBeGreaterThan(0.35);
    });
});

describe("searchByShape ranking", () => {
    const library = [
        {
            name: "sum-loop",
            content: "def sum_up(n):\n    acc = 0\n    for i in range(n):\n        acc += i\n    return acc",
        },
        {
            name: "file-read",
            content: "with open('data.txt') as f:\n    text = f.read()",
        },
        {
            name: "dict-count",
            content: "counts = {}\nfor word in words:\n    counts[word] = counts.get(word, 0) + 1",
        },
        {
            name: "branch",
            content: "if value > limit:\n    print('over')\nelse:\n    print('under')",
        },
    ];

    it("finds the loop snippet for a loop-shaped query, ranked first", () => {
        const hits = searchByShape("total = 0\nfor k in range(size):\n    total += k", library);
        expect(hits.length).toBeGreaterThan(0);
        expect(hits[0]!.snippet.name).toBe("sum-loop");
    });

    it("finds the dict-count snippet by its shape", () => {
        const hits = searchByShape("result = {}\nfor item in items:\n    result[item] = result.get(item, 0) + 1", library);
        expect(hits[0]!.snippet.name).toBe("dict-count");
    });

    it("returns nothing for too-short queries", () => {
        expect(searchByShape("x = 1", library)).toEqual([]);
    });
});
