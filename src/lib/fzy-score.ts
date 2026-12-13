/**
 * fzy-score.ts — the fzy substring-scoring algorithm (pure, ported to
 * the app's conventions) behind the command palette's fuzzy parity
 * (VS Code/Sublime-style matching): consecutive-character runs, word
 * boundaries and path-segment starts all earn bonuses; a gap between
 * matched characters costs. Returns a NEGATIVE score for "no match"
 * (the caller drops the entry), higher is better, 0 = exact empty
 * query (everything matches equally).
 *
 * Unit-tested in __tests__/fzy-score.test.ts.
 */

/** The per-position bonuses (tuned to fzy's published weights). */
const BONUS_BOUNDARY = 8;
const BONUS_CAMEL = 6;
const BONUS_CONSECUTIVE = 4;
const PENALTY_GAP = -1;

/** Is `ch` a word-boundary predecessor (space, punctuation, slash)? */
function isBoundary(prev: string): boolean {
    return prev === "" || /[\s/_.\\\-:]/.test(prev);
}

/** Score one needle against one haystack (case-insensitive). A
 * negative return means NO match. */
export function fzyScore(needle: string, haystack: string): number {
    const n = needle.toLowerCase();
    const h = haystack.toLowerCase();
    if (n.length === 0) return 0;
    if (n.length > h.length) return -1;
    // Greedy forward pass: find the best end position, scoring bonuses.
    let score = 0;
    let hi = 0;
    let matched = 0;
    let lastMatch = -2;
    while (hi < h.length && matched < n.length) {
        if (h[hi] === n[matched]) {
            const prev = hi > 0 ? h[hi - 1] : "";
            if (lastMatch === hi - 1) score += BONUS_CONSECUTIVE;
            if (isBoundary(prev)) score += BONUS_BOUNDARY;
            else if (hi > 0 && /[a-z]/.test(h[hi]) && /[A-Z]/.test(haystack[hi] ?? "")) score += BONUS_CAMEL;
            lastMatch = hi;
            matched += 1;
        } else if (matched > 0) {
            score += PENALTY_GAP;
        }
        hi += 1;
    }
    // The whole needle must have matched.
    if (matched < n.length) return -1;
    // A match hugging the START of the haystack reads better.
    if (h.startsWith(n)) score += BONUS_BOUNDARY;
    return score;
}

/** The best of several haystacks (name + folder + kind…) — negative
 *  when none matches. */
export function fzyScoreAny(needle: string, haystacks: string[]): number {
    let best = -1;
    for (const hay of haystacks) {
        const s = fzyScore(needle, hay);
        if (s > best) best = s;
    }
    return best;
}
