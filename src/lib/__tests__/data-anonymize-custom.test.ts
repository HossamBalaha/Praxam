/**
 * data-anonymize-custom.test.ts — the "custom" masking strategy's
 * contract (src/lib/data-anonymize.ts): the ValidateCustomAnonymizer
 * gate (the required refusals — imports, exec/eval/compile, open/input,
 * dunder access, statements, the 400-char cap, the `value` reference —
 * plus the sandbox's own parse check), the generated Transform wrapper
 * (BuildCustomTransformScript), the sandboxed Python-expression
 * evaluator's semantics (ApplyCustomAnonymizer — strings, slicing,
 * arithmetic, the conditional expression, methods, error → redaction)
 * and the strategy's application through the SAME pipeline the other
 * strategies use (anonymizeTable / anonymizeCsvText / anonymizeSqlDump).
 */
import {describe, expect, it} from "vitest";
import {
    anonymizeCsvText,
    anonymizeSqlDump,
    anonymizeTable,
    ApplyCustomAnonymizer,
    BuildCustomTransformScript,
    CUSTOM_ANONYMIZER_MAX_CHARS,
    ValidateCustomAnonymizer,
} from "../data-anonymize";

describe("ValidateCustomAnonymizer — accepted expressions", () => {
    it("accepts the supported subset over value", () => {
        for (const source of [
            "value.lower()",
            'value[:3] + "…"',
            "str(int(value) * 2)",
            'value if len(value) > 2 else "—"',
            "value.replace(\"@\", \" at \").strip()",
            '"x" if "@" in value else value',
            "value.split(\",\")[0]",
            "value.upper()[::-1]",
            "value  # a trailing comment is fine",
        ]) {
            expect(ValidateCustomAnonymizer(source)).toEqual({ok: true});
        }
    });

    it("refuses an empty or oversized expression", () => {
        expect(ValidateCustomAnonymizer("   ").ok).toBe(false);
        expect(ValidateCustomAnonymizer("x".repeat(CUSTOM_ANONYMIZER_MAX_CHARS + 1) + ".lower()").ok).toBe(false);
    });

    it("refuses imports and dynamic execution", () => {
        expect(ValidateCustomAnonymizer("import os").ok).toBe(false);
        expect(ValidateCustomAnonymizer("from pathlib import Path").ok).toBe(false);
        expect(ValidateCustomAnonymizer("__import__('os')").ok).toBe(false);
        expect(ValidateCustomAnonymizer("eval('2')").ok).toBe(false);
        expect(ValidateCustomAnonymizer("exec('pass')").ok).toBe(false);
        expect(ValidateCustomAnonymizer("compile('1', 'x', 'eval')").ok).toBe(false);
    });

    it("refuses IO and dunder access", () => {
        expect(ValidateCustomAnonymizer("open('/etc/passwd').read()").ok).toBe(false);
        expect(ValidateCustomAnonymizer("input()").ok).toBe(false);
        expect(ValidateCustomAnonymizer("value.__class__").ok).toBe(false);
        expect(ValidateCustomAnonymizer("value.__doc__").ok).toBe(false);
        // a dunder inside a string literal is inert content, not access —
        // the gate checks the literal-masked text (a string never escapes
        // the sandbox; its bytes just flow into the output).
        expect(ValidateCustomAnonymizer('value.replace("__", "x")').ok).toBe(true);
    });

    it("refuses non-expression statements and assignments", () => {
        expect(ValidateCustomAnonymizer("for i in value: pass").ok).toBe(false);
        expect(ValidateCustomAnonymizer("def f(value): return value").ok).toBe(false);
        expect(ValidateCustomAnonymizer("x = value.lower()").ok).toBe(false);
        expect(ValidateCustomAnonymizer("value.lower(); value.upper()").ok).toBe(false);
        expect(ValidateCustomAnonymizer("if value: pass").ok).toBe(false);
        expect(ValidateCustomAnonymizer("lambda v: v").ok).toBe(false);
        expect(ValidateCustomAnonymizer("value := 1").ok).toBe(false);
    });

    it("refuses an expression that never mentions value (outside literals)", () => {
        expect(ValidateCustomAnonymizer("'value'.lower()").ok).toBe(false);
        expect(ValidateCustomAnonymizer("len('abc')").ok).toBe(false);
        // the mention inside the comment does not count either
        expect(ValidateCustomAnonymizer("len('abc')  # uses value").ok).toBe(false);
    });

    it("refuses constructs the sandbox cannot evaluate, with actionable reasons", () => {
        const fstring = ValidateCustomAnonymizer('f"{value}"');
        expect(fstring.ok).toBe(false);
        expect(fstring.reason).toContain("prefixes");
        const unknown = ValidateCustomAnonymizer("value.madeUpMethod()");
        expect(unknown.ok).toBe(false);
        expect(unknown.reason).toContain("supported set");
        const walrus = ValidateCustomAnonymizer("(value := 1)");
        expect(walrus.ok).toBe(false);
        expect(walrus.reason).toContain("expression");
        const bare = ValidateCustomAnonymizer("value +");
        expect(bare.ok).toBe(false);
        expect(bare.reason).toContain("Not a supported Python expression");
    });
});

describe("BuildCustomTransformScript", () => {
    it("wraps the expression exactly as def Transform(value): return (<expr>)", () => {
        expect(BuildCustomTransformScript("value.lower()")).toBe("def Transform(value):\n    return (value.lower())\n");
        expect(BuildCustomTransformScript("  value[:3] + \"…\"  ")).toBe('def Transform(value):\n    return (value[:3] + "…")\n');
    });

    it("names the function per column and falls back for invalid names", () => {
        expect(BuildCustomTransformScript("value.strip()", "transform_email")).toBe("def transform_email(value):\n    return (value.strip())\n");
        expect(BuildCustomTransformScript("value.strip()", "not a name!")).toBe("def Transform(value):\n    return (value.strip())\n");
    });
});

describe("ApplyCustomAnonymizer — the sandboxed evaluator", () => {
    it("evaluates strings, methods, slicing and builtins with Python semantics", () => {
        expect(ApplyCustomAnonymizer("value.lower()", "ABC")).toBe("abc");
        expect(ApplyCustomAnonymizer("value.strip()", "  pad  ")).toBe("pad");
        expect(ApplyCustomAnonymizer("value[:3]", "abcdef")).toBe("abc");
        expect(ApplyCustomAnonymizer("value[-2:]", "abcdef")).toBe("ef");
        expect(ApplyCustomAnonymizer("value[::-1]", "abcdef")).toBe("fedcba");
        expect(ApplyCustomAnonymizer("str(int(value) * 2)", "21")).toBe("42");
        expect(ApplyCustomAnonymizer("value.replace('@', ' at ')", "a@b")).toBe("a at b");
        expect(ApplyCustomAnonymizer('"—" if len(value) > 2 else value', "ab")).toBe("ab");
        expect(ApplyCustomAnonymizer('"—" if len(value) > 2 else value', "abc")).toBe("—");
        expect(ApplyCustomAnonymizer("value.split('@')[1]", "user@example.com")).toBe("example.com");
        expect(ApplyCustomAnonymizer("min(3, len(value))", "abcdef")).toBe("3");
        // Python stringifies booleans and None in its own spellings
        expect(ApplyCustomAnonymizer('"True" if "@" in value else "False"', "a@b")).toBe("True");
        expect(ApplyCustomAnonymizer("str(value)", "abc")).toBe("abc");
    });

    it("redacts (null) on any runtime error rather than leaking the value", () => {
        expect(ApplyCustomAnonymizer("str(int(value))", "not-a-number")).toBeNull();
        expect(ApplyCustomAnonymizer("value[5]", "abc")).toBeNull();
        expect(ApplyCustomAnonymizer("value / 0", "12")).toBeNull();
        expect(ApplyCustomAnonymizer("value + 1", "abc")).toBeNull();
        expect(ApplyCustomAnonymizer("made_up(value)", "abc")).toBeNull();
        // and an unparsable expression never evaluates at all
        expect(ApplyCustomAnonymizer("value +", "abc")).toBeNull();
    });
});

describe("the custom strategy through the shared pipeline", () => {
    it("applies the per-column expression in CSV mode", () => {
        const csv = "name,city\nAda,London\nGrace,New York\n";
        const out = anonymizeCsvText(
            csv,
            {"0": "custom", "1": "keep"},
            {customExpressions: {"0": 'value[0] + "."'}}
        );
        expect(out).toBe("name,city\nA.,London\nG.,New York\n");
    });

    it("redacts a custom column without a usable expression", () => {
        const out = anonymizeTable(
            ["name"],
            [["Ada"]],
            {"0": "custom"}
        );
        expect(out.rows[0]).toEqual(["[redacted]"]);
        const bad = anonymizeTable(
            ["name"],
            [["Ada"]],
            {"0": "custom"},
            {customExpressions: {"0": "value +"}}
        );
        expect(bad.rows[0]).toEqual(["[redacted]"]);
    });

    it("rewrites the literals of a planned SQL column with the expression", () => {
        const dump = "INSERT INTO users (id, email) VALUES (1, 'ada@example.com');";
        const out = anonymizeSqlDump(dump, {"users.email": "custom"}, {customExpressions: {"users.email": "value.upper()"}});
        expect(out).toBe("INSERT INTO users (id, email) VALUES (1, 'ADA@EXAMPLE.COM');");
        // non-literal (numeric) tokens stay verbatim
        const numeric = anonymizeSqlDump(dump, {"users.id": "custom"}, {customExpressions: {"users.id": "str(int(value) + 1)"}});
        expect(numeric).toBe(dump);
    });
});
