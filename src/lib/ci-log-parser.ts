/**
 * THE CI LOG PARSER — the pure half of the CI Log Visualizer (Tools ▸
 * Code Analysis ▸ CI Log Visualizer…). Parses the PLAIN-TEXT log a
 * GitHub Actions workflow run exports (the .txt from the run page —
 * pasted or dropped into the dialog; NO network calls anywhere).
 *
 * The format's anchors (documented GitHub Actions raw-log shape):
 *   ▸ every system line carries a timestamp prefix
 *     `2024-01-15T10:23:45.1234567Z …`
 *   ▸ `##[group]<label>` opens a step group (the label is the step
 *     name — "Run npm test", "Set up job", "Complete job"…);
 *     `##[endgroup]` closes it
 *   ▸ `##[error]…` / `##[warning]…` / `##[notice]…` are annotations —
 *     an error inside a step marks it FAILED, a warning marks it
 *     WARNED, and both carry the marker's text
 *   ▸ `Set up job` / `Complete job` groups delimit a JOB; steps in
 *     between belong to it (a log without them parses as one job)
 *
 * Everything is defensive: missing timestamps (null), unknown markers
 * (kept as plain lines), unterminated groups (closed at EOF) — the
 * visualizer always renders SOMETHING honest.
 */

/** One parsed step (a ##[group]…##[endgroup] span). */
export interface CiStep {
    /** The group label ("Run npm test"). */
    name: string;
    /** success | failed (carries an ##[error]) | warning (a ##[warning]). */
    status: "success" | "failed" | "warning";
    /** Epoch ms of the group's first timestamp (null when absent). */
    startedAt: number | null;
    /** Epoch ms of the group's last timestamp (null when absent). */
    endedAt: number | null;
    /** endedAt − startedAt when both exist. */
    durationMs: number | null;
    /** The ##[error] texts, in order (the failure excerpt's head). */
    errors: string[];
    /** The ##[warning] texts, in order. */
    warnings: string[];
    /** The first lines following the first error (the excerpt tail). */
    excerpt: string[];
    /** Raw lines the step carried (evidence count). */
    lineCount: number;
}

/** One parsed job (a Set up job … Complete job span, or the whole log). */
export interface CiJob {
    /** "Job 1" style — the raw text does not carry the configured name. */
    name: string;
    steps: CiStep[];
    status: "success" | "failed" | "warning";
    startedAt: number | null;
    endedAt: number | null;
    durationMs: number | null;
}

/** The whole parsed run. */
export interface CiRun {
    jobs: CiJob[];
    /** Error annotations that appeared OUTSIDE any step group. */
    orphanErrors: string[];
    /** Warning annotations that appeared OUTSIDE any step group. */
    orphanWarnings: string[];
    /** Lines with no parseable timestamp (kept, counted, not dated). */
    undatedLines: number;
    /** True when not a single ##[group] marker was found — the text is
     *  probably not a GitHub Actions export. */
    looksLikeActionsLog: boolean;
}

/** The timestamp prefix every GitHub Actions system line carries. */
const TIMESTAMP_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.\d+)?Z\s?/;

/** Parse one timestamped prefix into epoch ms (null when absent). */
function parseTimestamp(line: string): {at: number | null; rest: string} {
    const match = TIMESTAMP_RE.exec(line);
    if (!match) return {at: null, rest: line};
    // Date.UTC mirrors the Z (UTC) suffix; the fractional part is
    // dropped (sub-second precision never matters for durations here).
    const at = Date.UTC(
        Number(match[1]),
        Number(match[2]) - 1,
        Number(match[3]),
        Number(match[4]),
        Number(match[5]),
        Number(match[6])
    );
    return {at, rest: line.slice(match[0].length)};
}

/** The annotation markers a line may carry after its timestamp. */
const ANNOTATION_RE = /^##\[(error|warning|notice)\]\s*(.*)$/;
/** The group-open marker. */
const GROUP_OPEN_RE = /^##\[group\]\s*(.*)$/;

/** Parse a GitHub Actions plain-text log — PURE. */
export function parseGithubActionsLog(text: string): CiRun {
    // The accumulators.
    const jobs: CiJob[] = [];
    const orphanErrors: string[] = [];
    const orphanWarnings: string[] = [];
    let undatedLines = 0;
    let sawGroupMarker = false;

    // The current job (created lazily so a group-less log still parses).
    let job: CiJob | null = null;
    // The current step (null between groups).
    let step: CiStep | null = null;
    // The excerpt tail: the lines following the FIRST error of the
    // current step (capped below).
    let excerptAfterError = false;

    /** Close the open step into its job (if any). */
    const closeStep = (at: number | null) => {
        if (!step) return;
        if (at !== null) step.endedAt = at;
        if (step.startedAt !== null && step.endedAt !== null) {
            step.durationMs = Math.max(0, step.endedAt - step.startedAt);
        }
        step.status = step.errors.length > 0 ? "failed" : step.warnings.length > 0 ? "warning" : "success";
        const owner = job ?? (jobs[0] ?? null);
        if (owner) owner.steps.push(step);
        step = null;
        excerptAfterError = false;
    };

    /** Ensure a job exists (the implicit first one). */
    const ensureJob = (): CiJob => {
        if (!job) {
            job = {name: "Job 1", steps: [], status: "success", startedAt: null, endedAt: null, durationMs: null};
            jobs.push(job);
        }
        return job;
    };

    for (const rawLine of text.split(/\r?\n/)) {
        // Blank lines carry no signal — skipped before any accounting.
        if (rawLine.trim() === "") continue;
        const {at, rest} = parseTimestamp(rawLine);
        if (at === null) undatedLines += 1;

        // The group-open marker: a new step (and "Set up job" also
        // opens a new JOB — the raw log's job delimiter).
        const groupMatch = GROUP_OPEN_RE.exec(rest);
        if (groupMatch) {
            sawGroupMarker = true;
            const label = groupMatch[1].trim();
            closeStep(at);
            if (/^set up job$/i.test(label)) {
                // A new job begins — number it honestly (the configured
                // display name is not part of the raw text).
                const previous = job;
                if (previous) {
                    previous.status = previous.steps.some((s) => s.status === "failed")
                        ? "failed"
                        : previous.steps.some((s) => s.status === "warning") ? "warning" : "success";
                }
                job = {
                    name: `Job ${jobs.length + 1}`,
                    steps: [],
                    status: "success",
                    startedAt: at,
                    endedAt: at,
                    durationMs: null,
                };
                jobs.push(job);
            } else {
                ensureJob();
                if (job!.startedAt === null && at !== null) job!.startedAt = at;
                if (at !== null) job!.endedAt = at;
            }
            step = {
                name: label || "(unnamed step)",
                status: "success",
                startedAt: at,
                endedAt: at,
                durationMs: null,
                errors: [],
                warnings: [],
                excerpt: [],
                lineCount: 0,
            };
            continue;
        }

        // The group-close marker: the step ends.
        if (rest.startsWith("##[endgroup]")) {
            closeStep(at);
            if (job && at !== null) job.endedAt = at;
            continue;
        }

        // Annotations — the status markers.
        const annotationMatch = ANNOTATION_RE.exec(rest);
        if (annotationMatch) {
            const kind = annotationMatch[1];
            const message = annotationMatch[2].trim();
            if (kind === "error") {
                if (step) {
                    step.errors.push(message);
                    excerptAfterError = true;
                } else {
                    orphanErrors.push(message);
                }
            } else if (kind === "warning") {
                if (step) {
                    step.warnings.push(message);
                } else {
                    orphanWarnings.push(message);
                }
            }
            // notice annotations carry no status — dropped honestly.
            continue;
        }

        // Plain content: evidence inside the step (the excerpt tail
        // right after the first error, capped at 3 lines — the
        // timestamp-stripped rest, not the raw prefixed line).
        if (step) {
            step.lineCount += 1;
            if (at !== null) step.endedAt = at;
            if (excerptAfterError && step.excerpt.length < 3 && rest.trim().length > 0) {
                step.excerpt.push(rest.trim());
            }
        }
    }
    // EOF closes any unterminated group — the visualizer still renders.
    closeStep(null);

    // Job rollups: status + span from the steps.
    for (const j of jobs) {
        j.status = j.steps.some((s) => s.status === "failed")
            ? "failed"
            : j.steps.some((s) => s.status === "warning") ? "warning" : "success";
        if (j.startedAt !== null && j.endedAt !== null) {
            j.durationMs = Math.max(0, j.endedAt - j.startedAt);
        }
    }

    return {
        jobs,
        orphanErrors,
        orphanWarnings,
        undatedLines,
        looksLikeActionsLog: sawGroupMarker,
    };
}

/** The one-line aggregate the dialog's header shows. */
export function runSummary(run: CiRun): {
    jobs: number;
    steps: number;
    failed: number;
    warnings: number;
} {
    const steps = run.jobs.reduce((n, j) => n + j.steps.length, 0);
    const failed = run.jobs.reduce((n, j) => n + j.steps.filter((s) => s.status === "failed").length, 0);
    const warnings =
        run.jobs.reduce((n, j) => n + j.steps.filter((s) => s.status === "warning").length, 0) +
        run.orphanWarnings.length;
    return {jobs: run.jobs.length, steps, failed, warnings};
}

/** A human duration ("1.2s", "3m05s") for the pipeline labels. */
export function formatDuration(ms: number | null): string {
    if (ms === null || !Number.isFinite(ms)) return "—";
    if (ms < 1000) return `${ms}ms`;
    const seconds = ms / 1000;
    if (seconds < 60) return `${seconds.toFixed(1)}s`;
    const minutes = Math.floor(seconds / 60);
    return `${minutes}m${String(Math.round(seconds % 60)).padStart(2, "0")}s`;
}

/* ── The ERROR CLUSTERING (the "Top failure groups" section) ─────── */

/** One clustered failure group — the near-identical errors collapsed
 *  behind one fingerprint, ranked by how often they fired. */
export interface ClusteredLogError {
    /** The normalized fingerprint every member shares. */
    fingerprint: string;
    /** How many log occurrences carry this fingerprint. */
    count: number;
    /** The FIRST raw occurrence, human-readable (the timestamp and
     *  annotation markers stripped) — the group's headline. */
    sample: string;
    /** The distinct normalized tokens of the fingerprint (error type +
     *  frames) — the expandable token list the dialog renders. */
    tokenSet: string[];
}

/** Strip a GitHub-Actions timestamp prefix and any ##[…] annotation
 *  marker — the identity of a line starts after them. */
function stripLogPrefixes(line: string): {text: string; wasErrorMarker: boolean} {
    let rest = line.replace(/^\d{4}-\d{2}-\d{2}T[\d:.]+Z\s*/, "");
    const marker = /^##\[error\]\s*/.exec(rest);
    let wasErrorMarker = false;
    if (marker) {
        rest = rest.slice(marker[0].length);
        wasErrorMarker = true;
    }
    return {text: rest, wasErrorMarker};
}

/** Normalize one error line or stack frame for FINGERPRINTING: paths
 *  collapse to their basename (machine-absolute runner paths differ
 *  run to run), line:col and stray numbers and hex ids are trimmed to
 *  stable placeholders, and case/whitespace fold — so the SAME error
 *  on another checkout or another id hashes to the SAME fingerprint
 *  while a genuinely different error never does. Pure. */
function normalizeErrorToken(text: string): string {
    return text
        // Paths (absolute, drive-lettered, URL-ish) keep only their
        // basename — "/home/runner/work/x/x/src/a.py" → "a.py".
        .replace(/(?:[A-Za-z]:)?[^\s"']*[/\\][^\s"']*/g, (m) => m.replace(/^.*[/\\]/, ""))
        // line:col (with either side optional) — "a.py:12:3" → "a.py".
        .replace(/:\d+(?::\d+)?(?=[)\]}\s,]|$)/g, "")
        // Hex ids (0x-prefixed object ids, hashes, addresses) — long
        // bare runs too: ids differ, the failure does not.
        .replace(/0x[0-9a-f]{6,}/gi, "<hex>")
        .replace(/\b[0-9a-f]{8,}\b/gi, "<hex>")
        // Numbers (ids, counts, addresses, durations).
        .replace(/\b\d+(?:\.\d+)?\b/g, "#")
        .toLowerCase()
        .replace(/\s+/g, " ")
        .trim();
}

/** Whether a (prefix-stripped) line is a stack FRAME — the lines that
 *  follow an error and pin down WHERE it fired. */
function isFrameLine(text: string): boolean {
    if (/^\s*at\s+[^\s(]/.test(text)) return true;
    if (/^\s*File\s+"[^"]+",\s*line\s+\d+/.test(text)) return true;
    if (/^\s*-->\s+[^\s]/.test(text)) return true;
    if (/^\s*raise\s+\S/.test(text)) return true;
    return false;
}

/** Whether a (prefix-stripped) line ANCHORS an error occurrence — the
 *  exception line, the FAILED verdict, the ##[error] annotation's text
 *  or a build tool's "error:" line. */
function isErrorAnchor(text: string): boolean {
    // The pytest short-traceback marker — "E   AssertionError: …" —
    // with the marker stripped so it clusters with the bare form.
    if (/^E\s{2,}\S/.test(text)) return true;
    if (/^Traceback \(most recent call last\)/.test(text)) return true;
    if (/^(?:FAILED|FAIL)\b/.test(text)) return true;
    if (/^--- FAIL:/.test(text)) return true;
    if (/^[✖✗]/.test(text)) return true;
    if (/\berror\b\s*:/i.test(text)) return true;
    // The classic exception heads — "TypeError: …", "AssertionError:",
    // "java.lang.NullPointerException: …" (dot-qualified names too).
    if (/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*(?:Error|Exception|Interrupt|Timeout|Failure)\s*:/.test(text)) return true;
    return false;
}

/** The FINGERPRINT CORE of one anchor line — the pytest "E   " marker
 *  and mocha's ✖ glyph fold away so every surface of the same failure
 *  lands on one identity. */
function anchorCore(text: string): string {
    return text.replace(/^E\s{2,}/, "").replace(/^[✖✗]\s*/, "");
}

/**
 * Cluster a raw log's error occurrences into ranked failure groups.
 * Every line that anchors an error (an ##[error] annotation's text, a
 * FAILED verdict, an exception head, a build tool's "error:", a
 * Python traceback) starts one occurrence; the following ≤2 stack
 * frames join it; the three pieces are normalized (paths to their
 * basename, line:col and numbers and hex ids to stable placeholders,
 * case/whitespace folded) and joined into a FINGERPRINT. Same
 * fingerprint = the same failure firing again (count++); different
 * errors never share one. Ranked by count, so the TOP failure groups
 * surface first. PURE.
 */
export function ClusterLogErrors(lines: string[]): ClusteredLogError[] {
    // The scrubbed lines — timestamps, ##[…] markers and ANSI color
    // codes gone; the error-marker flag rides along.
    const scrubbed = lines.map((line) => {
        const bare = line.replace(/\u001b\[[0-9;]*[A-Za-z]/g, "").replace(/\r/g, "");
        const stripped = stripLogPrefixes(bare);
        const isMarker = stripped.wasErrorMarker;
        const text = stripped.text;
        return {text, anchor: isMarker ? anchorCore(text) : (isErrorAnchor(text) ? anchorCore(text) : null)};
    });
    const groups = new Map<string, {count: number; sample: string; order: number}>();
    let order = 0;
    for (let i = 0; i < scrubbed.length; i++) {
        const entry = scrubbed[i];
        if (entry.anchor === null) continue;
        // The occurrence's top frames — up to 2 frame-shaped lines that
        // directly follow (a blank line or the next anchor ends them).
        const frames: string[] = [];
        for (let j = i + 1; j < scrubbed.length && frames.length < 2 && j <= i + 4; j++) {
            const candidate = scrubbed[j];
            if (candidate.anchor !== null) break;
            if (candidate.text.trim() === "") break;
            if (isFrameLine(candidate.text)) frames.push(candidate.text.trim());
        }
        const fingerprint = [normalizeErrorToken(entry.anchor), ...frames.map((f) => normalizeErrorToken(f))].join(" ‖ ");
        const existing = groups.get(fingerprint);
        if (existing) {
            existing.count += 1;
        } else {
            groups.set(fingerprint, {count: 1, sample: entry.anchor, order});
            order += 1;
        }
    }
    // Rank by count (the biggest failure first), ties by first sight.
    const ranked = [...groups.entries()].sort((a, b) => (b[1].count - a[1].count) || (a[1].order - b[1].order));
    return ranked.map(([fingerprint, group]) => ({
        fingerprint,
        count: group.count,
        sample: group.sample,
        tokenSet: [...new Set(fingerprint.split(/\W+/).filter((t) => t.length >= 2))].sort().slice(0, 24),
    }));
}
