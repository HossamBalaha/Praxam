/**
 * watch-completions — the pure filtering core of the Debug panel's
 * watch-expression input (diagnostics-panel.tsx #20).
 *
 * While typing, the input offers the current stop's LOCAL VARIABLE
 * names plus previously-added watch expressions, filtered by the
 * trailing token's prefix. An expression whose trailing token contains
 * a "." is a MEMBER access — member completion is out of scope, so no
 * suggestions are offered there.
 *
 * Pure — unit-tested in __tests__/watch-completions.test.ts.
 */

/**
 * The trailing whitespace-delimited token of the input ("x + to" →
 * "to"), or null when there is nothing to complete (empty token) or
 * the token is a member access after a "." (out of scope).
 */
export function watchCompletionToken(input: string): string | null {
    if (typeof input !== "string") return null;
    const token = input.split(/\s+/).pop() ?? "";
    if (token.length === 0) return null;
    if (token.includes(".")) return null; // member completion — out of scope
    return token;
}

/**
 * The suggestion list for the current input: locals first, then the
 * existing watch expressions, de-duplicated, case-insensitively
 * prefixed by the trailing token, never the token itself. Capped so
 * the popup stays a popup.
 */
export function filterWatchSuggestions(
    input: string,
    locals: readonly string[],
    watches: readonly string[],
    cap = 12
): string[] {
    const token = watchCompletionToken(input);
    if (token === null) return [];
    const lower = token.toLowerCase();
    const seen = new Set<string>();
    const out: string[] = [];
    for (const candidate of [...locals, ...watches]) {
        if (typeof candidate !== "string" || candidate.length === 0) continue;
        if (candidate === token) continue; // already fully typed
        if (!candidate.toLowerCase().startsWith(lower)) continue;
        if (seen.has(candidate)) continue;
        seen.add(candidate);
        out.push(candidate);
        if (out.length >= cap) break;
    }
    return out;
}
