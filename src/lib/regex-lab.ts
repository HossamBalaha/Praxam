/**
 * The REGEX LAB engine — the matching math behind the IDE's embedded
 * Regex Lab side panel: compile a pattern with toggleable flags,
 * enumerate every match with its numbered and named groups, slice the
 * test text into highlighted segments for the live overlay, and
 * generate the equivalent Python `re` snippet (the Lab's export —
 * what you tested is what you paste into your script).
 *
 * Pure functions only: no DOM, no React — fully unit-testable and
 * shared by the dialog component and the tests.
 */

/** The toggleable RegExp flags the Lab exposes. */
export interface RegexFlagToggles {
    /** g — find every match, not just the first. */
    global: boolean;
    /** i — case-insensitive. */
    ignoreCase: boolean;
    /** m — ^ and $ match line boundaries. */
    multiline: boolean;
    /** s — dot matches newlines. */
    dotAll: boolean;
    /** x — free-spacing mode. */
    extended: boolean;
}

/** The default flag set — global + case-insensitive is what people
 *  reach for first. */
export const DEFAULT_REGEX_FLAGS: RegexFlagToggles = {
    global: true,
    ignoreCase: true,
    multiline: false,
    dotAll: false,
    extended: false,
};

/** The short flag letters, in canonical order. */
const FLAG_LETTERS: Array<{key: keyof RegexFlagToggles; letter: string; name: string}> = [
    {key: "global", letter: "g", name: "global — every match"},
    {key: "ignoreCase", letter: "i", name: "ignore case"},
    {key: "multiline", letter: "m", name: "multiline — ^ $ per line"},
    {key: "dotAll", letter: "s", name: "dotall — . spans newlines"},
    {key: "extended", letter: "x", name: "extended — free spacing"},
];

/** The flag catalog, exported for the dialog's toggle row. */
export const REGEX_FLAG_CATALOG = FLAG_LETTERS;

/** Render the toggles as the canonical flag string ("gimsx" order). */
export function flagsToString(toggles: RegexFlagToggles): string {
    return FLAG_LETTERS.filter((f) => toggles[f.key]).map((f) => f.letter).join("");
}

/** Parse a raw flag string into toggles (unknown letters ignored). */
export function stringToFlags(raw: string): RegexFlagToggles {
    const out: RegexFlagToggles = {...DEFAULT_REGEX_FLAGS, global: false, ignoreCase: false};
    for (const f of FLAG_LETTERS) {
        out[f.key] = raw.includes(f.letter);
    }
    return out;
}

/** One captured group: its span in the test text (slice indexes). */
export interface GroupCapture {
    /** 1-based group number ("0" for the whole match). */
    number: number;
    /** Named group name, when the pattern used (?<name>…). */
    name?: string;
    start: number;
    end: number;
    text: string;
}

/** One match: the whole span plus its groups. */
export interface RegexMatch {
    start: number;
    end: number;
    text: string;
    groups: GroupCapture[];
}

/** One segment of the test text — either a hit or the text between. */
export interface HighlightSegment {
    start: number;
    end: number;
    text: string;
    /** The 1-based match ordinal when this segment IS a match. */
    matchOrdinal?: number;
}

/** A compile attempt: either the RegExp or the human-readable error. */
export interface CompileResult {
    re: RegExp | null;
    error: string | null;
    /** The effective flags string that compiled (or failed). */
    flags: string;
}

/** Compile a pattern with the toggles — never throws: a bad pattern
 *  becomes {re: null, error} so the dialog can paint it inline. */
export function compileRegex(pattern: string, toggles: RegexFlagToggles): CompileResult {
    const flags = flagsToString(toggles);
    if (pattern.length === 0) {
        return {re: null, error: null, flags};
    }
    try {
        return {re: new RegExp(pattern, flags), error: null, flags};
    } catch (err) {
        return {
            re: null,
            error: err instanceof Error ? err.message : String(err),
            flags,
        };
    }
}

/** Enumerate matches (respecting the g flag: without it, only the
 *  first). Each match carries its numbered + named groups with spans.
 *  Guarded against zero-length infinite loops (empty matches advance
 *  by one, exactly like String.prototype.replaceAll). */
export function findMatches(re: RegExp, text: string, limit = 1000): RegexMatch[] {
    if (!re.global) {
        const m = re.exec(text);
        if (!m) return [];
        return [matchFromExec(m, text)];
    }
    const out: RegexMatch[] = [];
    let last = -1;
    let guard = 0;
    for (const m of text.matchAll(re)) {
        if (guard++ > limit) break;
        if (m.index === undefined) break;
        // A zero-length match at the same index as the previous end
        // would spin forever — matchAll already advances, so this is
        // belt-and-braces for adversarial inputs.
        if (m[0].length === 0 && m.index === last) continue;
        last = m.index + Math.max(m[0].length, 0);
        out.push(matchFromExec(m, text));
    }
    return out;
}

/** Build one RegexMatch from a single exec result. */
function matchFromExec(m: RegExpExecArray, text: string): RegexMatch {
    const start = m.index ?? 0;
    const end = start + Math.max(m[0].length, 0);
    const groups: GroupCapture[] = [
        {number: 0, start, end, text: text.slice(start, end)},
    ];
    for (let i = 1; i < m.length; i++) {
        const g = m[i];
        if (g === undefined) continue;
        const inner = indexOfGroup(start, m[0], g);
        groups.push({
            number: i,
            start: inner,
            end: inner + g.length,
            text: g,
        });
    }
    // Overlay the NAMED groups onto their numbered captures — matched
    // by value (ambiguous only when two named groups capture the same
    // text, where either overlay paints the identical span).
    if (m.groups) {
        for (const [name, value] of Object.entries(m.groups)) {
            if (value === undefined) continue;
            const target = groups.find((g) => g.number > 0 && !g.name && g.text === value);
            if (target) target.name = name;
        }
    }
    return {start, end, text: m[0], groups};
}

/** Approximate the absolute index of a group's text (searches within
 *  the whole match first — correct for every non-pathological case). */
function indexOfGroup(matchStart: number, wholeMatch: string, groupText: string): number {
    const inner = wholeMatch.indexOf(groupText);
    return inner >= 0 ? matchStart + inner : matchStart;
}

/** Slice the test text into highlighted segments (matches marked with
 *  their 1-based ordinal; the gaps between are the plain text). */
export function buildHighlightSegments(text: string, matches: RegexMatch[]): HighlightSegment[] {
    const segments: HighlightSegment[] = [];
    let cursor = 0;
    matches.forEach((m, i) => {
        if (m.start > cursor) {
            segments.push({start: cursor, end: m.start, text: text.slice(cursor, m.start)});
        }
        segments.push({start: m.start, end: m.end, text: m.text, matchOrdinal: i + 1});
        cursor = Math.max(cursor, m.end);
    });
    if (cursor < text.length) {
        segments.push({start: cursor, end: text.length, text: text.slice(cursor)});
    }
    return segments;
}

/** Generate the equivalent PYTHON `re` snippet for what was tested —
 *  the Lab's export: findall for group-less patterns, finditer with
 *  named-group accessors when names exist, and the raw pattern string
 *  escaped as a Python literal (double quotes, backslashes doubled). */
export function toPythonSnippet(
    pattern: string,
    toggles: RegexFlagToggles,
    subjectVar = "text"
): string {
    const flags = flagsToString(toggles);
    const pyPattern = pattern.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    const flagsArg = flags.includes("g") ? flags.replace("g", "") : flags;
    const reLine = flagsArg
        ? `re.compile(r"${pyPattern}", re.${pyFlagNames(flagsArg).join(" | re.")})`
        : `re.compile(r"${pyPattern}")`;
    return [
        "# The equivalent Python re snippet — tested in the Praxam Regex Lab.",
        "import re",
        "",
        `${subjectVar} = "…"`,
        `pattern = ${reLine}`,
        "",
        "for m in pattern.finditer(" + subjectVar + "):",
        '    print("match:", m.group(0))',
    ].join("\n");
}

/** Map raw flag letters to Python re flag names (g is positional in
 *  JS but implicit in Python's finditer — dropped by the caller). */
function pyFlagNames(flags: string): string[] {
    const names: string[] = [];
    if (flags.includes("i")) names.push("IGNORECASE");
    if (flags.includes("m")) names.push("MULTILINE");
    if (flags.includes("s")) names.push("DOTALL");
    if (flags.includes("x")) names.push("VERBOSE");
    return names;
}

/* ──────────────────────────────────────────────────────────────────
 * PERFORMANCE PROFILING — the Lab's "Performance" tab. A pure
 * function times N passes of the compiled pattern over the sample
 * with an injectable clock, summarizes them (median + p95), and
 * probes for catastrophic backtracking by racing ONE execution
 * against a wall cap with plain time checks between iterations.
 * ──────────────────────────────────────────────────────────────── */

/** The wall cap (ms) both the probe and the profiling loop race against. */
export const REGEX_PROFILE_CAP_MS = 1500;

/** The iteration count used when the caller passes nothing usable. */
export const REGEX_PROFILE_DEFAULT_ITERATIONS = 500;

/** The clamp bounds for the profiling iteration count. */
export const REGEX_PROFILE_MIN_ITERATIONS = 10;
export const REGEX_PROFILE_MAX_ITERATIONS = 5000;

/** The result of ProfileRegex — the timing statistics of the timed
 *  passes plus the two danger flags. */
export interface RegexProfileResult {
    /** The median pass duration in milliseconds. */
    medianMs: number;
    /** The 95th-percentile pass duration (nearest-rank) in milliseconds. */
    p95Ms: number;
    /** Full passes per second, derived from the median. */
    opsPerSecond: number;
    /** Matches found in the probe pass (only the first without g). */
    matchCount: number;
    /** True when the probe caught a single execution at or over the cap — catastrophic backtracking. */
    catastrophic: boolean;
    /** True when the profiling did not finish inside the budget, so the statistics are partial. */
    timedOut: boolean;
}

/** The default clock — performance.now when the platform has it, Date.now otherwise. */
function DefaultProfileClock(): number {
    if (typeof performance !== "undefined" && typeof performance.now === "function") {
        return performance.now();
    }
    return Date.now();
}

/** Clamp the requested iteration count to the profiling bounds (10..5000, 500 when unusable). */
export function ClampProfileIterations(iterations: number): number {
    const raw = Number.isFinite(iterations) && iterations > 0 ? Math.floor(iterations) : REGEX_PROFILE_DEFAULT_ITERATIONS;
    return Math.min(REGEX_PROFILE_MAX_ITERATIONS, Math.max(REGEX_PROFILE_MIN_ITERATIONS, raw));
}

/** The median of the samples — the middle value, or the mean of the two middles. */
export function MedianOf(samples: number[]): number {
    if (samples.length === 0) return 0;
    const sorted = [...samples].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    if (sorted.length % 2 === 1) return sorted[mid]!;
    return (sorted[mid - 1]! + sorted[mid]!) / 2;
}

/** The 95th percentile of the samples, nearest-rank (the ceil(0.95·n)-th smallest). */
export function Percentile95(samples: number[]): number {
    if (samples.length === 0) return 0;
    const sorted = [...samples].sort((a, b) => a - b);
    const rank = Math.max(1, Math.ceil(0.95 * sorted.length));
    return sorted[Math.min(sorted.length, rank) - 1]!;
}

/** One full pass of a compiled regex over the sample — every match when global, the first otherwise. */
function RunOneProfilePass(re: RegExp, sample: string): void {
    if (!re.global) {
        re.exec(sample);
        return;
    }
    re.lastIndex = 0;
    let guard = 0;
    for (;;) {
        const m = re.exec(sample);
        if (!m) return;
        if (m[0].length === 0) re.lastIndex += 1;
        guard += 1;
        if (guard > 200000) return;
    }
}

/** Profile a pattern: run the compiled regex over the sample a clamped
 *  number of times, measure each pass with the (injectable) clock,
 *  summarize median + p95, and race one execution against
 *  REGEX_PROFILE_CAP_MS to detect catastrophic backtracking. A plain
 *  time check runs between iterations, so a slow-but-finite pattern is
 *  caught after its first over-cap pass instead of looping N times. */
export function ProfileRegex(
    pattern: string,
    flags: string,
    sample: string,
    iterations: number,
    now: () => number = DefaultProfileClock
): RegexProfileResult {
    const count = ClampProfileIterations(iterations);
    let re: RegExp;
    try {
        re = new RegExp(pattern, flags);
    } catch {
        // A pattern that does not compile profiles as zeroes — the dialog gates the Run button on a good compile anyway.
        return {medianMs: 0, p95Ms: 0, opsPerSecond: 0, matchCount: 0, catastrophic: false, timedOut: false};
    }
    // The probe pass — one full execution decomposed into per-match steps, each raced against the cap with a plain time check between iterations.
    let matchCount = 0;
    let worstStep = 0;
    if (re.global) {
        re.lastIndex = 0;
        let guard = 0;
        for (;;) {
            const stepStart = now();
            const m = re.exec(sample);
            const stepMs = now() - stepStart;
            if (stepMs > worstStep) worstStep = stepMs;
            if (!m) break;
            matchCount += 1;
            if (m[0].length === 0) re.lastIndex += 1;
            if (stepMs >= REGEX_PROFILE_CAP_MS) break;
            guard += 1;
            if (guard > 200000) break;
        }
    } else {
        const stepStart = now();
        const m = re.exec(sample);
        worstStep = now() - stepStart;
        matchCount = m ? 1 : 0;
    }
    if (worstStep >= REGEX_PROFILE_CAP_MS) {
        // Catastrophic backtracking: a single execution lost the race, so it is reported as the only sample and the N timed passes are skipped.
        return {
            medianMs: worstStep,
            p95Ms: worstStep,
            opsPerSecond: worstStep > 0 ? 1000 / worstStep : 0,
            matchCount,
            catastrophic: true,
            timedOut: true,
        };
    }
    // The timed passes — each one measured, with a plain wall-clock check between iterations so a slow pattern stops at the budget.
    const durations: number[] = [];
    let timedOut = false;
    const measureStart = now();
    for (let i = 0; i < count; i += 1) {
        const t0 = now();
        RunOneProfilePass(re, sample);
        const t1 = now();
        durations.push(t1 - t0);
        if (t1 - measureStart >= REGEX_PROFILE_CAP_MS) {
            timedOut = true;
            break;
        }
    }
    const medianMs = MedianOf(durations);
    return {
        medianMs,
        p95Ms: Percentile95(durations),
        opsPerSecond: medianMs > 0 ? 1000 / medianMs : 0,
        matchCount,
        catastrophic: false,
        timedOut,
    };
}
