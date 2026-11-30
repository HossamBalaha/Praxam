/**
 *  — Scheduled runs.
 *
 * A tiny browser-side scheduler: "re-run this script every N minutes".
 * Honest scope (stated in the UI too): schedules fire only while a
 * Praxis tab is open — this is an IDE convenience (auto-refresh a
 * dashboard, poll a scraper while you work), NOT a cron replacement.
 *
 * Storage: localStorage under "praxis.schedules". The page wires a
 * tick (every 30 s) that fires due schedules through the normal run
 * flow, so output, history and notifications behave exactly like a
 * manual run.
 */

export interface Schedule {
    id: string;
    /** Display label — "Folder/File.py". */
    label: string;
    folderSlug: string;
    fileSlug: string;
    /** Optional saved run config to apply (args/env/stdin). */
    configId?: string;
    /** Fire every N minutes (>= 1). */
    everyMinutes: number;
    enabled: boolean;
    /** Epoch ms of the last fired tick (null = never fired; nextDue is
     *  computed from createdAt so a fresh schedule waits one period). */
    lastRunAt: number | null;
    lastOutcome?: "ok" | "fail" | null;
    createdAt: number;
    /* ── advanced options ──────────────────────────────── */
    /** Daily firing window, local "HH:MM"–"HH:MM" (either undefined =
     *  fire any time; a window that wraps midnight — e.g. 22:00–06:00 —
     *  is honored). */
    windowStart?: string;
    windowEnd?: string;
    /** Stop after N fires (undefined = run forever). */
    maxRuns?: number;
    /** Fires so far (drives the "3/10 runs" badge + exhaustion). */
    runCount?: number;
    /** Ready pattern — a regex the PREVIOUS run's output (stdout +
     *  stderr) must match before this schedule fires again (e.g. a
     *  pipeline that prints "READY"). Undefined = always ready. */
    readyPattern?: string;
    /** How many periods were skipped because the ready pattern did not
     *  match (display only — "waiting for pattern"). */
    waitingCount?: number;
    /* —— advanced options, round 2 ——————————————— */
    /** Fire only on these weekdays (0 = Sunday … 6 = Saturday,
     *  Date#getDay order). Undefined/empty/all-seven = every day. */
    daysOfWeek?: number[];
    /** Recent outcomes (newest first, capped at 10) — stamped from the
     *  run history by the page, shown in the schedule's history
     *  popover. */
    history?: ScheduleHistoryEntry[];
}

/** One stamped outcome in a schedule's run history. */
export interface ScheduleHistoryEntry {
    /** Epoch ms of the run start. */
    at: number;
    /** Whether the run succeeded. */
    ok: boolean;
    /** Run duration in ms. */
    ms: number;
}

/** Weekday labels in Date#getDay order (0 = Sunday). */
export const DAY_LABELS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const KEY = "praxis.schedules";
// One-time migration from the older key (state is preserved).
const LEGACY_KEY = "praxis.schedules.v1";
export const MIN_TICK_MS = 30_000;

export function loadSchedules(): Schedule[] {
    try {
        let raw = window.localStorage.getItem(KEY);
        if (!raw) {
            raw = window.localStorage.getItem(LEGACY_KEY);
            if (raw) window.localStorage.setItem(KEY, raw);
        }
        if (!raw) return [];
        const parsed = JSON.parse(raw) as Schedule[];
        if (!Array.isArray(parsed)) return [];
        return parsed.filter(
            (s) =>
                s &&
                typeof s.id === "string" &&
                typeof s.folderSlug === "string" &&
                typeof s.fileSlug === "string" &&
                typeof s.everyMinutes === "number" &&
                s.everyMinutes >= 1
        );
    } catch {
        return [];
    }
}
export function saveSchedules(schedules: Schedule[]): void {
    try {
        window.localStorage.setItem(KEY, JSON.stringify(schedules));
    } catch {
        /* storage — non-fatal */
    }
}

export function nextDueAt(s: Schedule): number {
    const base = s.lastRunAt ?? s.createdAt;
    return base + s.everyMinutes * 60_000;
}

/* ── advanced-option helpers (pure, unit-tested) ─────── */

/** Parse a local "HH:MM" string → minutes since midnight
 * (null when absent/malformed — "25:00" or "9"). */
export function parseHHMM(value?: string): number | null {
    if (!value) return null;
    const m = /^(\d{1,2}):(\d{2})$/.exec(value.trim());
    if (!m) return null;
    const h = Number(m[1]);
    const min = Number(m[2]);
    if (h > 23 || min > 59) return null;
    return h * 60 + min;
}

/** True when `now` falls inside the schedule's daily window.
 *  No window → always true. A window that wraps midnight
 *  (start > end, e.g. 22:00–06:00) is honored as a union. */
export function withinWindow(s: Schedule, now: number): boolean {
    const start = parseHHMM(s.windowStart);
    const end = parseHHMM(s.windowEnd);
    if (start === null && end === null) return true;
    const d = new Date(now);
    const cur = d.getHours() * 60 + d.getMinutes();
    if (start === null) return cur < (end as number);
    if (end === null) return cur >= start;
    if (start <= end) return cur >= start && cur < end;
    return cur >= start || cur < end; // overnight window
}

/** True when the schedule fired its maxRuns and is complete. */
export function isExhausted(s: Schedule): boolean {
    return typeof s.maxRuns === "number" && s.maxRuns >= 1 && (s.runCount ?? 0) >= s.maxRuns;
}

/** Compile the ready pattern safely (null = absent or invalid). */
export function compileReadyPattern(pattern?: string): RegExp | null {
    if (!pattern || !pattern.trim()) return null;
    try {
        return new RegExp(pattern, "i");
    } catch {
        return null;
    }
}

/** True when the schedule may fire: no pattern → always; a pattern
 *  requires the PREVIOUS run's output to match it (no previous
 *  output at all → NOT ready — the schedule waits, it never fires
 *  blind). An INVALID pattern also waits (the dialog validates at
 *  input time; this is the safe fallback). */
export function readyPatternSatisfied(s: Schedule, lastOutput: string | null): boolean {
    const re = compileReadyPattern(s.readyPattern);
    if (!re) return !s.readyPattern?.trim(); // no pattern → ready
    if (lastOutput === null || lastOutput.length === 0) return false;
    return re.test(lastOutput);
}

/** True when `now` falls on one of the schedule's weekdays.
 *  No days (or all seven) → every day. */
export function withinDays(s: Schedule, now: number): boolean {
    const days = s.daysOfWeek;
    if (!days || days.length === 0 || days.length >= 7) return true;
    return days.includes(new Date(now).getDay());
}

/** Parse an imported schedules JSON document. Returns the valid
 *  entries (id/folder/file/interval present and sane), or null when
 *  nothing usable is in there. */
export function parseSchedules(raw: string): Schedule[] | null {
    try {
        const parsed = JSON.parse(raw) as unknown;
        if (!Array.isArray(parsed)) return null;
        const valid = parsed.filter(
            (s): s is Schedule =>
                !!s &&
                typeof s === "object" &&
                typeof (s as Schedule).id === "string" &&
                typeof (s as Schedule).folderSlug === "string" &&
                typeof (s as Schedule).fileSlug === "string" &&
                typeof (s as Schedule).everyMinutes === "number" &&
                (s as Schedule).everyMinutes >= 1 &&
                (!Array.isArray((s as Schedule).daysOfWeek) ||
                    (s as Schedule).daysOfWeek!.every((d) => typeof d === "number" && d >= 0 && d <= 6))
        );
        return valid.length > 0 ? valid : null;
    } catch {
        return null;
    }
}

/** Format a due timestamp as a local "HH:MM" clock time (the
 *  absolute counterpart of the "in 12m" relative display). */
export function formatNextAt(due: number): string {
    const d = new Date(due);
    return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/* ── the tick planner (pure, unit-tested) ───────────────
 * One 30 s tick's decision over the whole schedule list, honoring
 * the advanced options:
 *  • exhausted schedules (maxRuns reached) never fire again;
 *  • a due schedule OUTSIDE its daily window waits (lastRunAt is
 *    NOT bumped, so it fires the moment the window opens);
 *  • a due schedule whose READY PATTERN does not match the previous
 *    run's output defers one period and counts the skip;
 *  • a firing schedule increments runCount and auto-disables itself
 *    when the cap is reached.
 * `next` is the SAME reference when nothing fired and nothing
 * waited (the caller skips the persist entirely). */
export interface TickPlan {
    /** Schedules to fire this tick (the caller fires the first). */
    due: Schedule[];
    /** Due schedules deferred by an unsatisfied ready pattern. */
    patternWaiting: Schedule[];
    /** The updated schedule list (same reference when unchanged). */
    next: Schedule[];
}

export function computeTickPlan(
    schedules: ReadonlyArray<Schedule>,
    now: number,
    lastOutputFor: (s: Schedule) => string | null
): TickPlan {
    const due: Schedule[] = [];
    const patternWaiting: Schedule[] = [];
    for (const s of schedules) {
        if (!s.enabled || isExhausted(s)) continue; // paused / completed
        if (now < nextDueAt(s)) continue; // not due yet
        if (!withinWindow(s, now)) continue; // outside the daily window — waits
        if (!withinDays(s, now)) continue; // outside the weekly days — waits
        if (s.readyPattern?.trim() && !readyPatternSatisfied(s, lastOutputFor(s))) {
            patternWaiting.push(s); // defer one period, count the skip
            continue;
        }
        due.push(s);
    }
    let next = schedules as Schedule[];
    if (due.length === 0 && patternWaiting.length === 0) return {due, patternWaiting, next};
    if (patternWaiting.length > 0) {
        next = next.map((s) =>
            patternWaiting.some((w) => w.id === s.id)
                ? {...s, lastRunAt: now, waitingCount: (s.waitingCount ?? 0) + 1}
                : s
        );
    }
    if (due.length > 0) {
        next = next.map((s) => {
            if (!due.some((d) => d.id === s.id)) return s;
            const runCount = (s.runCount ?? 0) + 1;
            const completed = typeof s.maxRuns === "number" && runCount >= s.maxRuns;
            return {
                ...s,
                lastRunAt: now,
                runCount,
                waitingCount: 0,
                enabled: completed ? false : s.enabled,
            };
        });
    }
    return {due, patternWaiting, next};
}

export function newScheduleId(): string {
    return `sch-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** Format an interval for display: 1m / 15m / 2h / 24h. */
export function formatInterval(minutes: number): string {
    if (minutes % 60 === 0) return `${minutes / 60}h`;
    return `${minutes}m`;
}

/** Human "in 4m 12s" for the dialog's next-run column. */
export function formatIn(ms: number): string {
    if (ms <= 0) return "due now";
    const totalSec = Math.ceil(ms / 1000);
    const m = Math.floor(totalSec / 60);
    const s = totalSec % 60;
    if (m === 0) return `in ${s}s`;
    return `in ${m}m ${s.toString().padStart(2, "0")}s`;
}
