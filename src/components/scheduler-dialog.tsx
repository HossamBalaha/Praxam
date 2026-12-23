"use client";

/**
 * — the Scheduled Runs dialog.
 *
 * Lists the browser-side schedules (see lib/scheduler.ts), lets the
 * user schedule the current script at a fixed interval, toggle/pause,
 * fire immediately, or delete. A note makes the "only while a Praxam
 * tab is open" scope explicit.
 *
 *:
 *  • Paths WRAP (break-all) instead of ellipsizing — long
 *    Folder/File.py labels no longer clip, and the dialog grew 50%
 *    (max-w-[48rem] ≈ 768px, list max-h-[30rem] = 480px; was
 *    max-w-lg / max-h-80).
 *  • ADVANCED OPTIONS per schedule: a custom interval (every X
 *    minutes, beyond the presets), a daily firing window ("from
 *    HH:MM to HH:MM" — overnight windows wrap), a max-runs cap
 *    ("how many times") and a READY PATTERN — a regex the previous
 *    run's output must match before the schedule fires again.
 *    Existing rows show them as badges and can be edited in place.
 *  • fire only on chosen WEEKDAYS (the Days chip row),
 *    a per-schedule RECENT-RUNS popover (outcome + duration, stamped
 *    from the run history), DUPLICATE, export/import the whole set
 *    as JSON, a filter box for long lists, bulk pause/resume, and
 *    the next-fire line shows the absolute clock time too.
 */
import * as React from "react";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle,} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Badge} from "@/components/ui/badge";
import {Switch} from "@/components/ui/switch";
import {Input} from "@/components/ui/input";
import {Popover, PopoverContent, PopoverTrigger,} from "@/components/ui/popover";
import {Activity, CalendarClock, Clock, Copy, Download, Pencil, Play, Plus, SlidersHorizontal, Trash2, Upload,} from "lucide-react";
import {cn} from "@/lib/utils";
import {
    compileReadyPattern,
    DAY_LABELS,
    formatIn,
    formatInterval,
    formatNextAt,
    isExhausted,
    newScheduleId,
    nextDueAt,
    parseHHMM,
    parseSchedules,
    withinWindow,
    type Schedule,
} from "@/lib/scheduler";
import {downloadTextFile} from "@/lib/trace-export";

const INTERVALS = [1, 5, 10, 15, 30, 60, 120, 360, 720, 1440];

/** True when the ready-pattern input holds an INVALID regex. */
function isInvalidPattern(pattern: string): boolean {
    return pattern.trim().length > 0 && compileReadyPattern(pattern) === null;
}

/** The weekday toggle row shared by the add form and the row editor —
 *  an empty set (or all seven) means "every day". */
function DaysPicker({value, onChange}: { value: Set<number>; onChange: (next: Set<number>) => void }) {
    return (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
            <span className="text-muted-foreground">Days</span>
            {DAY_LABELS.map((label, dayIndex) => (
                <button
                    key={dayIndex}
                    type="button"
                    aria-pressed={value.has(dayIndex)}
                    aria-label={`${label} — toggle firing on this weekday`}
                    title={`Fire on ${label}s`}
                    onClick={() => {
                        const next = new Set(value);
                        if (next.has(dayIndex)) next.delete(dayIndex);
                        else next.add(dayIndex);
                        onChange(next);
                    }}
                    className={cn(
                        "h-6 w-7 rounded border text-[10px] transition-colors",
                        value.has(dayIndex)
                            ? "border-emerald-500/50 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
                            : "border-input text-muted-foreground hover:bg-muted/50"
                    )}
                >
                    {label[0]}
                </button>
            ))}
            <span className="text-[10px] text-muted-foreground">(all off or all on = every day)</span>
        </div>
    );
}

export function SchedulerDialog({
                                    open,
                                    onOpenChange,
                                    schedules,
                                    onChange,
                                    currentTarget,
                                    onRunNow,
                                }: {
    open: boolean;
    onOpenChange: (v: boolean) => void;
    /** The live schedule list (owned by the page). */
    schedules: Schedule[];
    onChange: (next: Schedule[]) => void;
    /** Current selection target for the "add" row (null = nothing open). */
    currentTarget: { label: string; folderSlug: string; fileSlug: string } | null;
    /** Fire a schedule's script through the normal run flow. */
    onRunNow: (s: Schedule) => void;
}) {
    const [minutes, setMinutes] = React.useState(10);
    const [customMinutes, setCustomMinutes] = React.useState("");
    const [advancedOpen, setAdvancedOpen] = React.useState(false);
    // Advanced-option inputs for the ADD row.
    const [windowStart, setWindowStart] = React.useState("");
    const [windowEnd, setWindowEnd] = React.useState("");
    const [maxRuns, setMaxRuns] = React.useState("");
    const [readyPattern, setReadyPattern] = React.useState("");
    // The weekday set for the add row, the list filter, and the
    // import feedback note.
    const [activeDays, setActiveDays] = React.useState<Set<number>>(new Set());
    const [filterText, setFilterText] = React.useState("");
    const [importNote, setImportNote] = React.useState<string | null>(null);
    const importInputRef = React.useRef<HTMLInputElement>(null);
    // The schedule being EDITED in place (row editor), by id.
    const [editingId, setEditingId] = React.useState<string | null>(null);
    const [, forceTick] = React.useState(0);

    // Re-render every 5 s while open so the "next run in …" column moves.
    React.useEffect(() => {
        if (!open) return;
        const t = setInterval(() => forceTick((n) => n + 1), 5000);
        return () => clearInterval(t);
    }, [open]);

    // The interval that will be applied: the custom input wins when it
    // holds a valid >=1 number, else the preset select.
    const customMinutesValue = Number.parseInt(customMinutes, 10);
    const effectiveMinutes =
        customMinutes.trim() !== "" && Number.isFinite(customMinutesValue) && customMinutesValue >= 1
            ? customMinutesValue
            : minutes;

    const patternInvalid = isInvalidPattern(readyPattern);
    const maxRunsValue = Number.parseInt(maxRuns, 10);
    const maxRunsValid = maxRuns.trim() === "" || (Number.isFinite(maxRunsValue) && maxRunsValue >= 1);
    const windowValid = parseHHMM(windowStart) !== null || windowStart === "";
    const windowEndValid = parseHHMM(windowEnd) !== null || windowEnd === "";

    const addCurrent = () => {
        if (!currentTarget) return;
        onChange([
            ...schedules,
            {
                id: `sch-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
                label: currentTarget.label,
                folderSlug: currentTarget.folderSlug,
                fileSlug: currentTarget.fileSlug,
                everyMinutes: effectiveMinutes,
                enabled: true,
                lastRunAt: null,
                lastOutcome: null,
                createdAt: Date.now(),
                // Advanced options (only set when actually provided).
                ...(windowStart ? {windowStart} : {}),
                ...(windowEnd ? {windowEnd} : {}),
                ...(maxRuns.trim() !== "" && Number.isFinite(maxRunsValue) && maxRunsValue >= 1
                    ? {maxRuns: maxRunsValue}
                    : {}),
                ...(readyPattern.trim() ? {readyPattern: readyPattern.trim()} : {}),
                ...(activeDays.size > 0 && activeDays.size < 7
                    ? {daysOfWeek: [...activeDays].sort((a, b) => a - b)}
                    : {}),
            },
        ]);
        // Clear the advanced inputs after adding (the base interval stays).
        setWindowStart("");
        setWindowEnd("");
        setMaxRuns("");
        setReadyPattern("");
        setActiveDays(new Set());
    };

    /** Apply the row editor's fields to one schedule. */
    const applyEdit = (s: Schedule, patch: Partial<Schedule>) => {
        onChange(schedules.map((x) => (x.id === s.id ? {...x, ...patch} : x)));
    };

    /** The advanced badges one schedule shows under its label. */
    const advancedBadges = (s: Schedule): React.ReactNode => {
        const badges: React.ReactNode[] = [];
        if (s.windowStart || s.windowEnd) {
            badges.push(
                <Badge key="win" variant="outline" className="text-[9px] font-normal"
                       title={`Fires only between ${s.windowStart ?? "00:00"} and ${s.windowEnd ?? "23:59"} (local time)`}>
                    <Clock className="size-2.5"/>
                    {(s.windowStart ?? "00:00")}–{(s.windowEnd ?? "23:59")}
                </Badge>
            );
        }
        if (typeof s.maxRuns === "number") {
            badges.push(
                <Badge key="runs" variant="outline"
                       className={cn("text-[9px] font-normal", isExhausted(s) && "border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400")}
                       title={`Fires at most ${s.maxRuns} times (${s.runCount ?? 0} so far)`}>
                    {s.runCount ?? 0}/{s.maxRuns} runs
                </Badge>
            );
        }
        if (s.daysOfWeek && s.daysOfWeek.length > 0 && s.daysOfWeek.length < 7) {
            badges.push(
                <Badge key="days" variant="outline" className="text-[9px] font-normal"
                       title={`Fires only on ${s.daysOfWeek.map((d) => DAY_LABELS[d] ?? d).join(", ")}`}>
                    <CalendarClock className="size-2.5"/>
                    {s.daysOfWeek.map((d) => DAY_LABELS[d] ?? d).join("/")}
                </Badge>
            );
        }
        if (s.readyPattern) {
            badges.push(
                <Badge key="pat" variant="outline"
                       className="text-[9px] font-normal border-icon-info/40 bg-icon-info/10 text-icon-info dark:text-icon-info"
                       title={`Only fires when the previous run's output matches /${s.readyPattern}/${(s.waitingCount ?? 0) > 0 ? ` — skipped ${s.waitingCount} period(s) waiting for it` : ""}`}>
                    ready: /{s.readyPattern}/
                    {(s.waitingCount ?? 0) > 0 ? ` · waiting (${s.waitingCount})` : ""}
                </Badge>
            );
        }
        return badges.length > 0 ? <span className="flex flex-wrap gap-1 pt-0.5">{badges}</span> : null;
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            {/* 50% bigger — max-w-[48rem] (was max-w-lg = 32rem). */}
            <DialogContent className="sm:max-w-[48rem]">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <CalendarClock className="size-4"/>
                        Scheduled Runs
                    </DialogTitle>
                    <DialogDescription>
                        Re-run scripts automatically on a fixed interval — with a daily window, a run cap and
                        ready patterns. Schedules fire only while a Praxam tab is open — think of it as a
                        convenient auto-refresh, not a system cron.
                    </DialogDescription>
                </DialogHeader>

                {/* Toolbar: export / import schedules as JSON. */}
                <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                        size="sm"
                        variant="outline"
                        className="h-7 gap-1 text-xs"
                        disabled={schedules.length === 0}
                        onClick={() => {
                            downloadTextFile(
                                JSON.stringify(schedules, null, 2),
                                `praxam-schedules-${new Date().toISOString().slice(0, 10)}.json`,
                                "application/json"
                            );
                        }}
                        title="Download every schedule as a JSON file (share it, or re-import on another machine)"
                    >
                        <Download className="size-3"/>
                        Export
                    </Button>
                    <Button
                        size="sm"
                        variant="outline"
                        className="h-7 gap-1 text-xs"
                        onClick={() => importInputRef.current?.click()}
                        title="Import schedules from a JSON file (entries with an existing id are skipped)"
                    >
                        <Upload className="size-3"/>
                        Import
                    </Button>
                    <input
                        ref={importInputRef}
                        type="file"
                        accept="application/json,.json"
                        className="hidden"
                        aria-hidden
                        onChange={(e) => {
                            const file = e.target.files?.[0];
                            e.target.value = "";
                            if (!file) return;
                            void file.text().then((raw) => {
                                const parsed = parseSchedules(raw);
                                if (!parsed) {
                                    setImportNote("No valid schedules found in that file.");
                                    return;
                                }
                                const existing = new Set(schedules.map((s) => s.id));
                                const fresh = parsed.filter((s) => !existing.has(s.id));
                                onChange([...schedules, ...fresh]);
                                const skipped = parsed.length - fresh.length;
                                setImportNote(
                                    `Imported ${fresh.length} schedule${fresh.length === 1 ? "" : "s"}`
                                    + (skipped > 0 ? ` (${skipped} duplicate${skipped === 1 ? "" : "s"} skipped)` : "")
                                    + "."
                                );
                            });
                        }}
                    />
                    {importNote && (
                        <span className="text-[10px] text-muted-foreground" role="status">{importNote}</span>
                    )}
                </div>

                {/* Add row */}
                <div className="rounded-md border border-border p-2.5 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                        <div className="flex-1 min-w-52 text-xs">
                            {currentTarget ? (
                                <span className="break-all">
                                    Schedule <span
                                    className="font-medium">{currentTarget.label}</span> every
                                </span>
                            ) : (
                                "Open a script first to schedule it"
                            )}
                        </div>
                        <select
                            value={minutes}
                            onChange={(e) => {
                                setMinutes(Number(e.target.value));
                                setCustomMinutes("");
                            }}
                            className="h-7 rounded-md border border-input bg-background px-2 text-xs"
                            aria-label="Interval preset"
                            title="Interval preset — or type a custom number of minutes on the right"
                        >
                            {INTERVALS.map((m) => (
                                <option key={m} value={m}>
                                    {formatInterval(m)}
                                </option>
                            ))}
                        </select>
                        {/* Custom interval — every X minutes . */}
                        <Input
                            type="number"
                            min={1}
                            value={customMinutes}
                            onChange={(e) => setCustomMinutes(e.target.value)}
                            placeholder="custom min…"
                            aria-label="Custom interval in minutes"
                            title="Custom interval — every X minutes (overrides the preset while set)"
                            className="h-7 w-28 text-xs"
                        />
                        <Button
                            size="sm"
                            variant="outline"
                            className="h-7 gap-1 text-xs shrink-0"
                            onClick={() => setAdvancedOpen((v) => !v)}
                            aria-expanded={advancedOpen}
                            title="Advanced options — daily window, run cap, ready pattern"
                        >
                            <SlidersHorizontal className="size-3"/>
                            {advancedOpen ? "Hide advanced" : "Advanced"}
                        </Button>
                        <Button
                            size="sm"
                            className="h-7 gap-1 text-xs shrink-0"
                            onClick={addCurrent}
                            disabled={
                                !currentTarget ||
                                patternInvalid ||
                                !maxRunsValid ||
                                !windowValid ||
                                !windowEndValid ||
                                effectiveMinutes < 1 ||
                                schedules.some((s) => s.enabled && s.folderSlug === currentTarget?.folderSlug && s.fileSlug === currentTarget?.fileSlug)
                            }
                            title={
                                schedules.some((s) => s.folderSlug === currentTarget?.folderSlug && s.fileSlug === currentTarget?.fileSlug)
                                    ? "This script already has a schedule"
                                    : patternInvalid
                                        ? "The ready pattern is not a valid regex"
                                        : "Add a schedule for the current script"
                            }
                        >
                            <Plus className="size-3"/>
                            Add
                        </Button>
                    </div>

                    {/* Advanced options  — window, run cap, ready pattern. */}
                    {advancedOpen && (
                        <div className="rounded-md bg-muted/30 p-2.5 space-y-2">
                            <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                Advanced options
                            </p>
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                                <label htmlFor="sch-win-start" className="text-muted-foreground">From</label>
                                <Input
                                    id="sch-win-start"
                                    type="time"
                                    value={windowStart}
                                    onChange={(e) => setWindowStart(e.target.value)}
                                    aria-label="Daily window start"
                                    title="Fire only from this local time (leave both empty for any time)"
                                    className="h-7 w-28 text-xs"
                                />
                                <label htmlFor="sch-win-end" className="text-muted-foreground">to</label>
                                <Input
                                    id="sch-win-end"
                                    type="time"
                                    value={windowEnd}
                                    onChange={(e) => setWindowEnd(e.target.value)}
                                    aria-label="Daily window end"
                                    title="…until this local time (a window that wraps midnight, like 22:00–06:00, is honored)"
                                    className="h-7 w-28 text-xs"
                                />
                                <span className="text-[10px] text-muted-foreground">
                                    (empty = any time · overnight windows wrap)
                                </span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                                <label htmlFor="sch-max-runs" className="text-muted-foreground">How many
                                    times</label>
                                <Input
                                    id="sch-max-runs"
                                    type="number"
                                    min={1}
                                    value={maxRuns}
                                    onChange={(e) => setMaxRuns(e.target.value)}
                                    aria-label="Maximum number of runs"
                                    title="Stop after this many fires (empty = run forever)"
                                    placeholder="∞"
                                    className={cn("h-7 w-24 text-xs", !maxRunsValid && "border-red-500")}
                                />
                                <span className="text-[10px] text-muted-foreground">(empty = forever)</span>
                            </div>
                            <div className="flex flex-wrap items-center gap-2 text-xs">
                                <label htmlFor="sch-ready" className="text-muted-foreground">Ready
                                    pattern</label>
                                <Input
                                    id="sch-ready"
                                    value={readyPattern}
                                    onChange={(e) => setReadyPattern(e.target.value)}
                                    aria-label="Ready pattern (regex)"
                                    title="A regex the PREVIOUS run's output must match before this schedule fires — e.g. a pipeline that prints READY"
                                    placeholder="e.g. READY|pipeline finished"
                                    className={cn("h-7 flex-1 min-w-56 font-mono text-xs", patternInvalid && "border-red-500")}
                                />
                                {patternInvalid ? (
                                    <span className="text-[10px] text-red-600 dark:text-red-400">
                                        not a valid regex
                                    </span>
                                ) : (
                                    <span className="text-[10px] text-muted-foreground">
                                        (empty = always fire)
                                    </span>
                                )}
                            </div>
                            {/* Fire only on chosen weekdays. */}
                            <DaysPicker value={activeDays} onChange={setActiveDays}/>
                        </div>
                    )}
                </div>

                {/* List — paths WRAP (break-all) and the list grew
                    50% (max-h-[30rem] = 480px; was max-h-80 = 320px). */}
                {schedules.length === 0 ? (
                    <p className="py-6 text-center text-xs text-muted-foreground">
                        No schedules yet.
                    </p>
                ) : (
                    <React.Fragment>
                        {/* Filter + bulk pause/resume. */}
                        <div className="flex flex-wrap items-center gap-2 pb-1">
                            {schedules.length > 6 && (
                                <Input
                                    value={filterText}
                                    onChange={(e) => setFilterText(e.target.value)}
                                    placeholder="filter by file…"
                                    aria-label="Filter schedules by file name"
                                    className="h-7 flex-1 min-w-40 text-xs"
                                />
                            )}
                            <div className={cn("flex items-center gap-1.5", schedules.length <= 6 && "ml-auto")}>
                                <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-7 text-xs"
                                    onClick={() => onChange(schedules.map((s) => ({...s, enabled: false})))}
                                    title="Pause every schedule (nothing fires until resumed)"
                                >
                                    Pause all
                                </Button>
                                <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-7 text-xs"
                                    onClick={() => onChange(schedules.map((s) =>
                                        isExhausted(s) ? s : {...s, enabled: true, waitingCount: 0}
                                    ))}
                                    title="Resume every schedule (completed run caps stay completed)"
                                >
                                    Resume all
                                </Button>
                            </div>
                        </div>
                        <ul className="space-y-1.5 max-h-[30rem] overflow-auto">
                        {schedules
                            .filter((s) => {
                                const needle = filterText.trim().toLowerCase();
                                if (!needle) return true;
                                return s.label.toLowerCase().includes(needle);
                            })
                            .map((s) => {
                            const due = nextDueAt(s);
                            const live = s.enabled && Date.now() >= due;
                            const exhausted = isExhausted(s);
                            const inWindow = withinWindow(s, Date.now());
                            return (
                                <li
                                    key={s.id}
                                    className="rounded-md border border-border px-2.5 py-2 space-y-1.5"
                                >
                                    <div className="flex items-center gap-2">
                                        <Switch
                                            checked={s.enabled && !exhausted}
                                            disabled={exhausted}
                                            onCheckedChange={(v) =>
                                                onChange(
                                                    schedules.map((x) => (x.id === s.id ? {
                                                        ...x,
                                                        enabled: v,
                                                        // Re-enabling resets the waiting counter.
                                                        waitingCount: v ? 0 : x.waitingCount,
                                                    } : x))
                                                )
                                            }
                                            title={exhausted ? "This schedule completed its run cap" : s.enabled ? "Pause this schedule" : "Resume this schedule"}
                                        />
                                        <div className="flex-1 min-w-0">
                                            {/* break-all — the full path stays
                                    readable, no ellipsis, no horizontal scroll. */}
                                            <p className="text-xs font-medium break-all">{s.label}</p>
                                            <p className="text-[10px] text-muted-foreground break-all">
                                                every {formatInterval(s.everyMinutes)} ·{" "}
                                                {exhausted
                                                    ? `completed — ${(s.runCount ?? 0)}/${s.maxRuns} runs`
                                                    : !s.enabled
                                                        ? "paused"
                                                        : !inWindow
                                                            ? `outside window (${s.windowStart ?? "00:00"}–${s.windowEnd ?? "23:59"}) — waits inside it`
                                                            : live
                                                                ? "due now — firing on the next tick"
                                                                : `${formatIn(due - Date.now())} · ${formatNextAt(due)}`}
                                                {s.lastOutcome === "ok" && " · last: OK"}
                                                {s.lastOutcome === "fail" && " · last: FAILED"}
                                            </p>
                                        </div>
                                        <Button
                                            size="sm"
                                            variant="ghost"
                                            className="h-7 gap-1 text-xs shrink-0"
                                            onClick={() => onRunNow(s)}
                                            title="Run this script now (counts as its scheduled run)"
                                            aria-label="Run this script now"
                                        >
                                            <Play className="size-3"/>
                                        </Button>
                                        {/* Recent outcomes popover. */}
                                        {s.history && s.history.length > 0 && (
                                            <Popover>
                                                <PopoverTrigger asChild>
                                                    <Button
                                                        size="sm"
                                                        variant="ghost"
                                                        className="h-7 text-xs shrink-0"
                                                        aria-label={`Run history — last ${s.history.length} outcomes`}
                                                        title={`The last ${s.history.length} outcome${s.history.length === 1 ? "" : "s"} of this script (any run of the file, newest first)`}
                                                    >
                                                        <Activity className="size-3"/>
                                                    </Button>
                                                </PopoverTrigger>
                                                <PopoverContent align="end" className="w-64 p-2">
                                                    <p className="mb-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                                                        Recent runs
                                                    </p>
                                                    <ul className="max-h-48 space-y-1 overflow-y-auto">
                                                        {s.history.map((h, hi) => (
                                                            <li key={hi} className="flex items-center gap-2 text-[11px]">
                                                                <span
                                                                    className={cn(
                                                                        "size-1.5 shrink-0 rounded-full",
                                                                        h.ok ? "bg-emerald-500" : "bg-red-500"
                                                                    )}
                                                                    aria-hidden
                                                                />
                                                                <span className="font-mono">
                                                                    {new Date(h.at).toLocaleDateString()}
                                                                    {" "}
                                                                    {formatNextAt(h.at)}
                                                                </span>
                                                                <span className="text-muted-foreground">
                                                                    {h.ok ? "ok" : "failed"}
                                                                </span>
                                                                <span className="ml-auto font-mono text-muted-foreground">
                                                                    {(h.ms / 1000).toFixed(1)}s
                                                                </span>
                                                            </li>
                                                        ))}
                                                    </ul>
                                                </PopoverContent>
                                            </Popover>
                                        )}
                                        {/* Duplicate (counters reset). */}
                                        <Button
                                            size="sm"
                                            variant="ghost"
                                            className="h-7 text-xs shrink-0"
                                            onClick={() => onChange([
                                                ...schedules,
                                                {
                                                    ...s,
                                                    id: newScheduleId(),
                                                    createdAt: Date.now(),
                                                    lastRunAt: null,
                                                    runCount: undefined,
                                                    waitingCount: undefined,
                                                    history: undefined,
                                                    enabled: true,
                                                },
                                            ])}
                                            aria-label="Duplicate this schedule"
                                            title="Duplicate this schedule (the copy starts fresh — counters and history reset)"
                                        >
                                            <Copy className="size-3"/>
                                        </Button>
                                        <Button
                                            size="sm"
                                            variant="ghost"
                                            className="h-7 text-xs shrink-0"
                                            onClick={() => setEditingId(editingId === s.id ? null : s.id)}
                                            aria-label="Edit this schedule's advanced options"
                                            title="Edit the interval, window, run cap or ready pattern"
                                        >
                                            <Pencil className="size-3"/>
                                        </Button>
                                        <Button
                                            size="sm"
                                            variant="ghost"
                                            className="h-7 text-xs shrink-0 text-muted-foreground hover:text-red-400"
                                            onClick={() => onChange(schedules.filter((x) => x.id !== s.id))}
                                            title="Delete this schedule"
                                            aria-label="Delete this schedule"
                                        >
                                            <Trash2 className="size-3"/>
                                        </Button>
                                    </div>
                                    {advancedBadges(s)}

                                    {/* Row editor — the same fields as the add row,
                            applied to THIS schedule. */}
                                    {editingId === s.id && (
                                        <div className="rounded-md bg-muted/30 p-2.5 space-y-2">
                                            <ScheduleRowEditor
                                                schedule={s}
                                                onApply={(patch) => applyEdit(s, patch)}
                                                onDone={() => setEditingId(null)}
                                            />
                                        </div>
                                    )}
                                </li>
                            );
                        })}
                        </ul>
                    </React.Fragment>
                )}
            </DialogContent>
        </Dialog>
    );
}

/** The in-place editor for one schedule's advanced fields. */
function ScheduleRowEditor({
                               schedule,
                               onApply,
                               onDone,
                           }: {
    schedule: Schedule;
    onApply: (patch: Partial<Schedule>) => void;
    onDone: () => void;
}) {
    const [minutes, setMinutes] = React.useState(String(schedule.everyMinutes));
    const [windowStart, setWindowStart] = React.useState(schedule.windowStart ?? "");
    const [windowEnd, setWindowEnd] = React.useState(schedule.windowEnd ?? "");
    const [maxRuns, setMaxRuns] = React.useState(
        typeof schedule.maxRuns === "number" ? String(schedule.maxRuns) : ""
    );
    const [readyPattern, setReadyPattern] = React.useState(schedule.readyPattern ?? "");
    const [days, setDays] = React.useState<Set<number>>(new Set(schedule.daysOfWeek ?? []));

    const minutesValue = Number.parseInt(minutes, 10);
    const minutesValid = Number.isFinite(minutesValue) && minutesValue >= 1;
    const patternInvalid = isInvalidPattern(readyPattern);
    const maxRunsValue = Number.parseInt(maxRuns, 10);
    const maxRunsValid = maxRuns.trim() === "" || (Number.isFinite(maxRunsValue) && maxRunsValue >= 1);

    const apply = () => {
        if (!minutesValid || patternInvalid || !maxRunsValid) return;
        onApply({
            everyMinutes: minutesValue,
            windowStart: windowStart || undefined,
            windowEnd: windowEnd || undefined,
            maxRuns: maxRuns.trim() !== "" && Number.isFinite(maxRunsValue) ? maxRunsValue : undefined,
            readyPattern: readyPattern.trim() || undefined,
            waitingCount: 0,
            daysOfWeek: days.size > 0 && days.size < 7 ? [...days].sort((a, b) => a - b) : undefined,
        });
        onDone();
    };

    return (
        <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-muted-foreground">Every</span>
                <Input
                    type="number"
                    min={1}
                    value={minutes}
                    onChange={(e) => setMinutes(e.target.value)}
                    aria-label="Interval in minutes"
                    className={cn("h-7 w-24 text-xs", !minutesValid && "border-red-500")}
                />
                <span className="text-muted-foreground">minutes</span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-muted-foreground">From</span>
                <Input
                    type="time"
                    value={windowStart}
                    onChange={(e) => setWindowStart(e.target.value)}
                    aria-label="Daily window start"
                    className="h-7 w-28 text-xs"
                />
                <span className="text-muted-foreground">to</span>
                <Input
                    type="time"
                    value={windowEnd}
                    onChange={(e) => setWindowEnd(e.target.value)}
                    aria-label="Daily window end"
                    className="h-7 w-28 text-xs"
                />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-muted-foreground">How many times</span>
                <Input
                    type="number"
                    min={1}
                    value={maxRuns}
                    onChange={(e) => setMaxRuns(e.target.value)}
                    aria-label="Maximum number of runs"
                    placeholder="∞"
                    className={cn("h-7 w-24 text-xs", !maxRunsValid && "border-red-500")}
                />
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-muted-foreground">Ready pattern</span>
                <Input
                    value={readyPattern}
                    onChange={(e) => setReadyPattern(e.target.value)}
                    aria-label="Ready pattern (regex)"
                    placeholder="e.g. READY"
                    className={cn("h-7 flex-1 min-w-48 font-mono text-xs", patternInvalid && "border-red-500")}
                />
            </div>
            <DaysPicker value={days} onChange={setDays}/>
            <div className="flex items-center gap-2">
                <Button size="sm" className="h-7 text-xs" onClick={apply}
                        disabled={!minutesValid || patternInvalid || !maxRunsValid}>
                    Apply
                </Button>
                <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={onDone}>
                    Cancel
                </Button>
            </div>
        </div>
    );
}