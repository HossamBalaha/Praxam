import {describe, expect, it} from "vitest";
// term-sanitize — the shared sanitizer every ANSI render path (output
// panel, terminal scrollback) funnels program output through. The
// tests pin the SECURITY contract: program output is
// attacker-controlled text, so only printable characters + SGR color
// codes may survive — OSC 8 hyperlinks, other OSC bodies, non-SGR CSI
// sequences (cursor moves / mode switches) and stray C0 controls are
// stripped, HTML-ish payloads pass through as inert literal text
// (React escapes them at render), and the pass is idempotent.
import {sanitizeTerminalText} from "@/lib/term-sanitize";

describe("sanitizeTerminalText", () => {
    it("keeps SGR color codes so colored tracebacks still render", () => {
        expect(sanitizeTerminalText("\x1b[31mred\x1b[0m")).toBe("\x1b[31mred\x1b[0m");
        expect(sanitizeTerminalText("\x1b[1;93;41mbold\x1b[0m normal")).toBe("\x1b[1;93;41mbold\x1b[0m normal");
    });

    it("keeps the whitespace controls the ansi renderer needs", () => {
        expect(sanitizeTerminalText("a\nb\r c\td")).toBe("a\nb\r c\td");
    });

    it("strips OSC 8 hyperlink sequences but keeps the visible label", () => {
        expect(sanitizeTerminalText("\x1b]8;;https://evil.example\x1b\\click\x1b]8;;\x1b\\")).toBe("click");
        // BEL-terminated variant.
        expect(sanitizeTerminalText("\x1b]8;;https://evil.example\u0007click\u0007")).toBe("click");
    });

    it("strips other OSC payloads entirely (window title)", () => {
        expect(sanitizeTerminalText("\x1b]0;evil title\u0007rest")).toBe("rest");
    });

    it("strips non-SGR CSI sequences (cursor moves / mode switches)", () => {
        expect(sanitizeTerminalText("A\x1b[?25lB")).toBe("AB");
        expect(sanitizeTerminalText("\x1b[2J\x1b[?1049h")).toBe("");
        expect(sanitizeTerminalText("x\x1b[10Cy")).toBe("xy");
    });

    it("strips stray C0 controls except \\n, \\r and \\t", () => {
        expect(sanitizeTerminalText("a\u0000b\u0007c\u0008d\u001fe")).toBe("abcde");
        expect(sanitizeTerminalText("\u000bvertical\u000ctab")).toBe("verticaltab");
    });

    it("passes hostile HTML payloads through as plain text (React escapes at render)", () => {
        const payload = "\x1b]8;;https://evil.example\x1b\\<script>alert(1)</script>\x1b]8;;\x1b\\";
        const out = sanitizeTerminalText(payload);
        // The markup stays LITERAL characters — React renders it as text
        // children and HTML-escapes it; the sanitizer only guarantees no
        // escape/control bytes ride along.
        expect(out).toContain("<script>alert(1)</script>");
        expect(out).not.toContain("\u001b");
        expect(out).not.toMatch(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/);
    });

    it("is idempotent — sanitizing twice never changes the result", () => {
        const samples = [
            "",
            "plain text",
            "\x1b[31mred\x1b[0m",
            "\x1b]8;;https://evil.example\x1b\\click\x1b]8;;\x1b\\",
            "A\x1b[?25lB\x1b[2J\u0000<script>alert(1)</script>",
            "\u001b\u001b[0m\u001b]0;t\u0007\u000b\u000c",
            "line\nline\r\n\ttab \u001f end",
        ];
        for (const sample of samples) {
            const once = sanitizeTerminalText(sample);
            expect(sanitizeTerminalText(once)).toBe(once);
        }
    });
});
