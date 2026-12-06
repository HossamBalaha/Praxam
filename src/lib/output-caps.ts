"use client";

/* Render-ceiling helper shared by every surface that prints run/kernel
 * output OUTSIDE the Output panel (the console, the batch runner panes
 * and the notebook cells). The Output panel carries its own
 * line+character limiter (outputBufferLimit + MAX_RENDER_CHARS); the
 * surfaces below previously rendered their text UNBOUNDED, so a single
 * multi-megabyte entry re-tokenized the whole buffer through the ANSI
 * parser on every render — the "one heavy run freezes the Explorer"
 * class. Every call site keeps the TAIL (what a live tail wants) and
 * prefixes a one-line marker naming what was dropped, mirroring the
 * Output panel's notices. Pure function — unit-tested in
 * src/lib/__tests__/output-caps.test.ts. */

/** Default per-surface ceiling — the same figure the Output panel's
 *  MAX_RENDER_CHARS uses. One shared constant keeps the guarantees
 *  identical wherever run text renders. */
export const DEFAULT_OUTPUT_RENDER_CAP = 500_000;

/** Keep the LAST maxChars of text, prefixed with a marker naming the
 *  dropped amount. Short input returns unchanged (never allocates). */
export function tailCappedOutput(text: string, maxChars: number = DEFAULT_OUTPUT_RENDER_CAP): string {
    if (typeof text !== "string" || text.length <= maxChars) return text;
    const dropped = text.length - maxChars;
    return `… ${dropped.toLocaleString()} earlier characters hidden (output render cap) …\n` + text.slice(-maxChars);
}
