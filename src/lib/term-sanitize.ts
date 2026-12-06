/**
 * Shared sanitizer for terminal / program output — the security seam
 * between attacker-controlled bytes and the ANSI renderer.
 *
 * WHY THIS EXISTS: everything a script prints (stdout, stderr, PTY
 * scrollback, notebook cell output) is ATTACKER-CONTROLLED text. A
 * crafted program can emit OSC 8 hyperlink payloads, DCS / other-OSC
 * bodies, cursor-mode CSI switches and stray C0 control bytes, and a
 * single un-sanitized path is enough for raw control payloads to
 * corrupt the surrounding DOM (the reported "Explorer tree can no
 * longer collapse/expand after a failed run" class of bug).
 *
 * The CONTRACT: only printable characters + SGR color codes may ever
 * reach the <Ansi> renderer (ansi-to-react); every other escape
 * payload is stripped whole. The <script>-style HTML payloads are
 * intentionally left as literal characters — they are passed to React
 * as TEXT children, so React HTML-escapes them at render time.
 *
 * No React / DOM here so the vitest suite can pin the contract
 * directly (src/lib/__tests__/term-sanitize.test.ts).
 */

/**
 * Keep SGR ("…m") color codes; strip every OTHER escape payload and
 * stray control characters.
 *
 * Kept verbatim: printable text, \n, \r, \t (the whitespace the ansi
 * renderer needs) and complete SGR sequences (ESC [ params m).
 * Dropped whole: OSC (…BEL/ST, incl. OSC 8 hyperlinks), any other
 * escape, complete NON-SGR CSI sequences (cursor moves \x1b[2J, mode
 * switches \x1b[?25l / \x1b[?1049h — meaningless in a static render)
 * and stray C0 controls. The pass is idempotent: its output re-parses
 * to itself, so sanitize(sanitize(x)) === sanitize(x).
 */
export function sanitizeTerminalText(text: string): string {
    if (!text) return text;
    let out = "";
    let i = 0;
    while (i < text.length) {
        const ch = text[i];
        if (ch === "\u001b") {
            // Full CSI sequence (params + one final letter). Only the SGR
            // final ("m" — colors, bold, reset) is ever emitted; every
            // other final is dropped WHOLE so no parameter debris leaks
            // out as visible text (ansi-to-react styles from SGR only,
            // cursor moves / mode switches are render no-ops anyway).
            const csi = /^\u001b\[[0-9;:?]*[A-Za-z]/.exec(text.slice(i));
            if (csi) {
                if (csi[0].endsWith("m")) out += csi[0];
                i += csi[0].length;
                continue;
            }
            // OSC (…BEL/ST), DCS, and any other escape: drop through the
            // terminator so nothing of the payload survives — this is
            // what neutralizes OSC 8 hyperlink payloads.
            const osc = /^\u001b\][^\u0007\u001b]*(?:\u0007|\u001b\\)?/.exec(text.slice(i));
            if (osc) {
                i += osc[0].length;
                continue;
            }
            // Two-character escape (ESC + one letter) — drop it.
            i += 2;
            continue;
        }
        // C0 controls: keep tab / newline / carriage return, drop the rest.
        if (ch < " " && ch !== "\n" && ch !== "\r" && ch !== "\t") {
            i += 1;
            continue;
        }
        out += ch;
        i += 1;
    }
    return out;
}
