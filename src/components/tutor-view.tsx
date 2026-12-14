"use client";

import * as React from "react";
import {AnimatePresence, motion} from "framer-motion";
import {
    ChevronLeft,
    ChevronRight,
    Download,
    GraduationCap,
    Lightbulb,
    Loader2,
    Maximize2,
    Minimize2,
    Pause,
    Play,
    RotateCcw,
    Terminal,
    TriangleAlert,
    ZoomIn,
    ZoomOut,
} from "lucide-react";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Skeleton} from "@/components/ui/skeleton";
import {
    DropdownMenu,
    DropdownMenuContent,
    DropdownMenuItem,
    DropdownMenuSeparator,
    DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {useToast} from "@/hooks/use-toast";
import {cn} from "@/lib/utils";
import {configuredInterpreter} from "@/lib/settings";
import {
    narrate,
    truncateValue,
} from "@/lib/tutor-narration";
import {
    COL_A_X,
    KIND_LABEL,
    STACK_X,
    buildDiagram,
    deriveFrames,
    traceStepDiagramSvg,
    type TimeTravelEvent,
    type TimeTravelTrace,
    type TraceEventKind,
} from "@/lib/tutor-diagram";
import {
    buildTraceCsv,
    buildTraceJson,
    buildTraceRows,
    buildTutorHtml,
    buildTutorMarkdown,
    buildTutorPdfSections,
    buildPdfReport,
    downloadTextFile,
    downloadBlobFile,
    exportBaseName,
    renderHtmlToPngBlob,
    svgToPngDataUrl,
    type TraceStepRow,
} from "@/lib/trace-export";

/**
 * the step-through TUTOR run mode — records one run through
 * POST /api/time-travel, then replays it as a memory-model diagram:
 * a call STACK column, a HEAP column of objects, and reference
 * arrows between them, all in pure SVG (no diagram libraries), with
 * a rule-based plain-language narrator and a terminal pane that
 * accumulates stdout up to the scrubbed step.
 *
 * the "export the figure" feature: the pure diagram pipeline
 * (deriveFrames / buildDiagram / diagramToSvg) lives in
 * src/lib/tutor-diagram.ts so the exports serialize the SAME
 * visualization the panel renders.
 */

/* ── backend contract (types re-exported from the lib) ─────────── */

export type {TimeTravelEvent, TimeTravelTrace, TraceEventKind};

/** Defensive normalizer — a malformed /api/time-travel body must never
 * crash the panel; unknown shapes degrade to empty events, not NaNs. */
function normalizeTrace(raw: unknown): TimeTravelTrace {
    const obj = (typeof raw === "object" && raw !== null ? raw : {}) as Record<string, unknown>;
    const rawEvents = Array.isArray(obj.events) ? obj.events : [];
    const events: TimeTravelEvent[] = rawEvents.map((e): TimeTravelEvent => {
        const ev = (typeof e === "object" && e !== null ? e : {}) as Record<string, unknown>;
        const kind = ev.event;
        const locals: Record<string, string> = {};
        if (typeof ev.locals === "object" && ev.locals !== null) {
            for (const [k, v] of Object.entries(ev.locals as Record<string, unknown>)) {
                locals[k] = typeof v === "string" ? v : String(v);
            }
        }
        return {
            line: typeof ev.line === "number" && Number.isFinite(ev.line) ? Math.max(0, Math.floor(ev.line)) : 0,
            event: kind === "call" || kind === "return" || kind === "exception" ? kind : "line",
            locals,
            func: typeof ev.func === "string" ? ev.func : undefined,
        };
    });
    const rawStdout = Array.isArray(obj.stdout) ? obj.stdout : [];
    const stdout = rawStdout
        .map((d): { afterEvent: number; text: string } | null => {
            if (typeof d === "object" && d !== null) {
                const dd = d as Record<string, unknown>;
                if (typeof dd.text === "string") {
                    return {afterEvent: typeof dd.afterEvent === "number" ? dd.afterEvent : 0, text: dd.text};
                }
            }
            return null;
        })
        .filter((d): d is { afterEvent: number; text: string } => d !== null);
    return {
        ok: obj.ok === true,
        fileName: typeof obj.fileName === "string" ? obj.fileName : "",
        totalEvents: typeof obj.totalEvents === "number" ? obj.totalEvents : events.length,
        capped: obj.capped === true,
        stdout,
        events,
        error: typeof obj.error === "string" ? obj.error : undefined,
    };
}

/* ── shared small helpers (kept local so the panel is standalone) ── */

const EMPTY_EVENTS: TimeTravelEvent[] = [];

/* "export EVERYTHING": the rule-based narrator + its helpers
 * moved to lib/tutor-narration so the page-level full-export collector
 * can build the SAME walkthrough text; truncate/shortVal stay aliased
 * here so every existing call site is untouched. */
const truncate = truncateValue;

/** stdout accumulated up to (and including) event `i`. */
function stdoutUpTo(stdout: Array<{ afterEvent: number; text: string }>, i: number): string {
    return stdout
        .filter((d) => d.afterEvent <= i)
        .map((d) => d.text)
        .join("");
}

/* ── rule-based narrator (pure) ── extracted to lib/tutor-narration ── */

/* ── custom scrollbar styling (matches the app's thin rails) ───── */

const SCROLLBAR =
    " [&::-webkit-scrollbar]:w-1.5 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-muted-foreground/30 hover:[&::-webkit-scrollbar-thumb]:bg-muted-foreground/50 [&::-webkit-scrollbar-track]:bg-transparent";

/* ── the panel ──────────────────────────────────────────────────── */

/** The zoom ladder for the advanced zoom controls . */
const ZOOM_STEPS = [0.75, 0.9, 1, 1.1, 1.25, 1.5];

export interface TutorViewProps {
    active: boolean;
    folderSlug: string;
    fileSlug: string;
    fileName: string;
    code?: string;
    onGoToLine?: (line: number) => void;
    /** "export EVERYTHING": the page lifts the LAST recorded
     *  tutor trace so the Tools ▸ Export family can bundle the Tutor
     *  section without re-recording. Fires on every successful record. */
    onTraceRecorded?: (trace: TimeTravelTrace) => void;
}

export function TutorView({active, folderSlug, fileSlug, fileName, code, onGoToLine, onTraceRecorded}: TutorViewProps) {
    const {toast} = useToast();
    const [trace, setTrace] = React.useState<TimeTravelTrace | null>(null);
    const [busy, setBusy] = React.useState(false);
    const [error, setError] = React.useState<string | null>(null);
    const [step, setStep] = React.useState(0);
    const [playing, setPlaying] = React.useState(false);
    // — "Show in large area": the SAME component instance is
    // promoted to a 90vw × 90vh centered overlay (CSS promotion, not a
    // second mount), so the recording, the step and the narration all
    // survive the round trip.
    const [expanded, setExpanded] = React.useState(false);
    // - advanced zoom controls: scale the tutor BODY (diagram,
    // narration, terminal) between 75% and 150%.
    const [zoom, setZoom] = React.useState(1);

    /** Step one rung up the zoom ladder (clamped at the top). */
    const zoomIn = () => {
        const next = ZOOM_STEPS[Math.min(ZOOM_STEPS.length - 1, ZOOM_STEPS.indexOf(zoom) + 1)];
        if (typeof next === "number") setZoom(next);
    };
    /** Step one rung down the zoom ladder (clamped at the bottom). */
    const zoomOut = () => {
        const next = ZOOM_STEPS[Math.max(0, ZOOM_STEPS.indexOf(zoom) - 1)];
        if (typeof next === "number") setZoom(next);
    };

    // Escape exits the large area (capture-phase so the panel never
    // depends on where focus sits).
    React.useEffect(() => {
        if (!expanded) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                e.stopPropagation();
                setExpanded(false);
            }
        };
        window.addEventListener("keydown", onKey, true);
        return () => window.removeEventListener("keydown", onKey, true);
    }, [expanded]);

    // a different file must never replay the previous file's recording
    React.useEffect(() => {
        setTrace(null);
        setError(null);
        setStep(0);
        setPlaying(false);
    }, [folderSlug, fileSlug]);

    const events = trace?.events ?? EMPTY_EVENTS;
    const total = events.length;
    const idx = total > 0 ? Math.min(step, total - 1) : 0;
    const ev = total > 0 ? events[idx] : undefined;
    const srcLines = React.useMemo(() => (code ?? "").split(/\r?\n/), [code]);
    const lineText = ev && ev.line >= 1 ? srcLines[ev.line - 1]?.trim() : undefined;

    const frames = React.useMemo(() => deriveFrames(events, idx), [events, idx]);
    const diagram = React.useMemo(() => buildDiagram(frames), [frames]);
    const printedNow = React.useMemo(
        () =>
            (trace?.stdout ?? [])
                .filter((d) => d.afterEvent === idx)
                .map((d) => d.text)
                .join(""),
        [trace, idx]
    );
    const narration = React.useMemo(
        () => (ev ? narrate(ev, idx > 0 ? events[idx - 1] : undefined, lineText, printedNow) : ""),
        [ev, events, idx, lineText, printedNow]
    );
    const stdoutText = React.useMemo(
        () => (trace ? stdoutUpTo(trace.stdout, idx) : ""),
        [trace, idx]
    );

    // - the exportable step rows (narration recomputed per step
    // through the same rule-based narrator the panel renders with).
    const exportRows: TraceStepRow[] = React.useMemo(
        () =>
            trace
                ? buildTraceRows(trace, srcLines, (i) => {
                    const e = trace.events[i];
                    const prev = i > 0 ? trace.events[i - 1] : undefined;
                    const src = e.line >= 1 ? srcLines[e.line - 1]?.trim() : undefined;
                    const printed = trace.stdout
                        .filter((d) => d.afterEvent === i)
                        .map((d) => d.text)
                        .join("");
                    return narrate(e, prev, src, printed);
                })
                : [],
        [trace, srcLines]
    );

    /** Export the recorded run in one of the six formats (the
     *  three latest — + styled HTML "good view", PNG image and a real PDF — and the
     *  expanded large-area view can reach every one of them; the menu
     *  now layers ABOVE the z-[81] expanded panel).
     *
     *  the "export the figure" feature: the memory-model DIAGRAM ships
     *  with every visual format — the CURRENT step's figure up top plus
     *  a per-step figure section in the HTML (and through it the PNG),
     *  the current figure rasterized INTO the PDF, and inlined in the
     *  Markdown. */
    const exportAs = async (format: "md" | "csv" | "json" | "html" | "png" | "pdf") => {
        if (!trace) return;
        const base = exportBaseName(fileName);
        // The exported figures: the diagram AT THE CURRENT SCRUB POSITION
        // (what the user sees) plus per-step diagrams for the HTML family.
        // Dark palette for the dark HTML/PNG surfaces, light for PDF/MD.
        const currentStepSvg = traceStepDiagramSvg(trace.events, idx, {dark: true});
        const currentStepSvgLight = traceStepDiagramSvg(trace.events, idx, {dark: false});
        if (format === "md") {
            downloadTextFile(
                buildTutorMarkdown(fileName, trace, exportRows, {currentStep: idx, diagramSvg: currentStepSvgLight}),
                `${base}-tutor-steps.md`,
                "text/markdown"
            );
        } else if (format === "csv") {
            downloadTextFile(buildTraceCsv(exportRows), `${base}-tutor-steps.csv`, "text/csv");
        } else if (format === "json") {
            downloadTextFile(
                buildTraceJson("tutor", fileName, trace, exportRows),
                `${base}-tutor-trace.json`,
                "application/json"
            );
        } else if (format === "html") {
            // Per-step figures (each collapsible, the current one pre-opened)
            // plus the current-step figure at the top of the document.
            const diagrams = trace.events.map((_, i) => traceStepDiagramSvg(trace.events, i, {dark: true}));
            downloadTextFile(
                buildTutorHtml(fileName, trace, exportRows, {diagrams, currentStep: idx}),
                `${base}-tutor-steps.html`,
                "text/html"
            );
        } else if (format === "png") {
            try {
                const blob = await renderHtmlToPngBlob(
                    buildTutorHtml(fileName, trace, exportRows, {diagrams: [currentStepSvg], currentStep: idx})
                );
                downloadBlobFile(blob, `${base}-tutor-steps.png`);
            } catch (err) {
                toast({title: "Image export failed", description: (err as Error).message, variant: "destructive"});
                return;
            }
        } else {
            try {
                // Rasterize the current-step figure (light palette — the PDF
                // sheet is white) and embed it as a real image page section.
                const figurePng = await svgToPngDataUrl(currentStepSvgLight, 1.5);
                const blob = await buildPdfReport(
                    "Step-through tutor",
                    `${fileName} - ${trace.events.length} events - exported ${new Date().toLocaleString()}`,
                    buildTutorPdfSections(fileName, trace, exportRows, {currentStep: idx, diagramPng: figurePng})
                );
                downloadBlobFile(blob, `${base}-tutor-steps.pdf`);
            } catch (err) {
                toast({title: "PDF export failed", description: (err as Error).message, variant: "destructive"});
                return;
            }
        }
        toast({title: "Export ready", description: `The tutor walkthrough was downloaded as ${format.toUpperCase()}.`});
    };

    const record = React.useCallback(async (): Promise<void> => {
        setBusy(true);
        setError(null);
        setPlaying(false);
        try {
            const interpreter = configuredInterpreter();
            const res = await fetch("/api/time-travel", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({
                    folder: folderSlug,
                    file: fileSlug,
                    ...(code ? {code} : {}),
                    ...(interpreter ? {interpreter} : {}),
                }),
            });
            const json: unknown = await res.json().catch(() => null);
            const normalized = normalizeTrace(json);
            if (!res.ok || !normalized.ok) {
                setError(normalized.error ?? `HTTP ${res.status}`);
                setTrace(null);
                toast({
                    title: "Recording failed",
                    description: normalized.error ?? `The tracer could not record ${fileName} (HTTP ${res.status}).`,
                    variant: "destructive",
                });
            } else {
                setTrace(normalized);
                setStep(0);
                // "export EVERYTHING": hand the fresh trace to the
                // page so the full-export collector sees it.
                onTraceRecorded?.(normalized);
                toast({
                    title: "Run recorded",
                    description:
                        normalized.events.length > 0
                            ? `${normalized.events.length} events captured — scrub through them below.`
                            : "The run produced no traceable events.",
                });
            }
        } catch (err) {
            const message = (err as Error).message;
            setError(message);
            setTrace(null);
            toast({title: "Recording failed", description: message, variant: "destructive"});
        } finally {
            setBusy(false);
        }
    }, [folderSlug, fileSlug, code, fileName, toast, onTraceRecorded]);

    // auto-advance at 800ms — a timeout keyed on the current step avoids
    // stale-closure drift and stops cleanly at the last event.
    React.useEffect(() => {
        if (!playing || total < 2) return;
        if (idx >= total - 1) {
            setPlaying(false);
            return;
        }
        const t = window.setTimeout(() => setStep(idx + 1), 800);
        return () => window.clearTimeout(t);
    }, [playing, idx, total]);

    const togglePlay = () => {
        if (total < 2) return;
        if (!playing && idx >= total - 1) setStep(0); // replay from the top
        setPlaying((p) => !p);
    };

    /* ── render ──────────────────────────────────────────────────── */

    const recordButton = (label: string) => (
        <Button size="sm" className="h-7 gap-1.5 text-xs" disabled={busy} onClick={() => void record()}>
            {busy ? <Loader2 className="size-3 animate-spin"/> : <RotateCcw className="size-3"/>}
            {label}
        </Button>
    );

    let body: React.ReactNode;
    if (busy) {
        body = (
            <div className="flex-1 min-h-0 flex flex-col gap-3 p-6">
                <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin" aria-hidden/>
                    Recording the run — the tracer executes {fileName} and captures every event…
                </div>
                <Skeleton className="h-8 w-2/3 rounded-md"/>
                <Skeleton className="h-48 w-full rounded-md"/>
                <Skeleton className="h-4 w-1/2 rounded"/>
                <Skeleton className="h-16 w-full rounded-md"/>
            </div>
        );
    } else if (error) {
        body = (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 p-6 text-center">
                <p className="max-w-md rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-xs text-red-600 dark:text-red-400"
                   role="alert">
                    {error}
                </p>
                {recordButton("Try again")}
            </div>
        );
    } else if (!trace) {
        body = (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-center">
                <div className="rounded-full bg-muted/60 p-3">
                    <GraduationCap className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden/>
                </div>
                <p className="text-sm font-semibold">Step-through tutor</p>
                <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">
                    Run once, then scrub every step — see the stack, the heap and the references at any point.
                </p>
                {recordButton("Record a run")}
            </div>
        );
    } else if (total === 0) {
        body = (
            <div className="flex-1 flex flex-col items-center justify-center gap-3 p-8 text-center">
                <p className="max-w-sm text-xs leading-relaxed text-muted-foreground">
                    The recording finished with 0 events — nothing traceable executed in this run.
                </p>
                {recordButton("Re-record")}
            </div>
        );
    } else {
        body = (
            <div className="flex-1 min-h-0 flex flex-col gap-2.5 px-4 pb-4">
                {/* current source line — click jumps the editor */}
                {ev &&
                    (onGoToLine ? (
                        <button
                            type="button"
                            onClick={() => onGoToLine(ev.line)}
                            className="group flex items-center gap-2 rounded-md border bg-muted/30 px-2.5 py-1.5 text-left transition-colors hover:bg-muted/70"
                            aria-label={`Jump to line ${ev.line} in the editor`}
                        >
              <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                L{ev.line}
              </span>
                            <span className="flex-1 truncate font-mono text-xs text-foreground">
                {lineText || "(source line unavailable)"}
              </span>
                            <span
                                className="text-[9px] text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100">
                jump
              </span>
                        </button>
                    ) : (
                        <div className="flex items-center gap-2 rounded-md border bg-muted/30 px-2.5 py-1.5">
              <span className="rounded bg-muted px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                L{ev.line}
              </span>
                            <span className="flex-1 truncate font-mono text-xs text-foreground">
                {lineText || "(source line unavailable)"}
              </span>
                        </div>
                    ))}

                {/* memory model — pure SVG */}
                <div
                    className={cn(
                        "flex-1 min-h-[240px] rounded-md border bg-muted/20 p-2 overflow-auto",
                        SCROLLBAR.trim()
                    )}
                >
                    <svg
                        viewBox={`0 0 ${diagram.width} ${diagram.height}`}
                        /* AUTO-WIDTH: the diagram scales to the container's
                           width (the SVG's viewBox keeps the layout proportional).
                           The old min-w-[600px] forced a horizontal scrollbar on
                           narrow panels; now the memory model always fits. */
                        className="block h-auto w-full max-w-full"
                        role="img"
                        aria-label={`Memory model at step ${idx + 1}: call stack frames on the left, heap objects on the right, reference arrows between them`}
                    >
                        <g className="text-muted-foreground" fill="currentColor">
                            <text x={STACK_X} y={14} fontSize={9} letterSpacing={1.2} fontWeight={600}>
                                CALL STACK
                            </text>
                            <text x={COL_A_X} y={14} fontSize={9} letterSpacing={1.2} fontWeight={600}>
                                HEAP — OBJECTS
                            </text>
                        </g>
                        {/* reference edges under the boxes */}
                        <g className="text-muted-foreground" fill="none">
                            {diagram.edges.map((e, i) => (
                                <g key={`e-${i}`} className={e.emphasis ? "text-foreground" : undefined}>
                                    <path
                                        d={e.d}
                                        stroke="currentColor"
                                        strokeOpacity={e.emphasis ? 0.7 : 0.4}
                                        strokeWidth={e.emphasis ? 1.5 : 1.1}
                                        fill="none"
                                    />
                                    <path
                                        d="M0 0 L-9 4.2 L-9 -4.2 Z"
                                        transform={`translate(${e.ax} ${e.ay}) rotate(${e.deg})`}
                                        fill="currentColor"
                                        fillOpacity={0.8}
                                        stroke="none"
                                    />
                                </g>
                            ))}
                        </g>
                        {/* stack frames — returning frames animate out */}
                        <AnimatePresence initial={false}>
                            {diagram.frames.map((f) => (
                                <motion.g
                                    key={f.key}
                                    initial={{opacity: 0, y: 14}}
                                    animate={{opacity: 1, y: 0}}
                                    exit={{opacity: 0, y: -16, transition: {duration: 0.22}}}
                                    transition={{duration: 0.2}}
                                >
                                    <rect
                                        x={f.x}
                                        y={f.y}
                                        width={f.w}
                                        height={f.h}
                                        rx={8}
                                        className={cn(
                                            f.returning
                                                ? "text-amber-600 dark:text-amber-400"
                                                : f.current
                                                    ? "text-emerald-600 dark:text-emerald-400"
                                                    : "text-foreground"
                                        )}
                                        fill="currentColor"
                                        fillOpacity={f.current || f.returning ? 0.05 : 0.03}
                                        stroke="currentColor"
                                        strokeOpacity={f.current || f.returning ? 0.8 : 0.3}
                                        strokeWidth={f.current || f.returning ? 1.5 : 1}
                                    />
                                    <text
                                        x={f.x + 10}
                                        y={f.y + 16}
                                        fontSize={11}
                                        fontWeight={600}
                                        fill="currentColor"
                                        className={f.current ? "text-foreground" : "text-muted-foreground"}
                                    >
                                        {truncate(f.func, 24)}
                                    </text>
                                    {f.chips.map((c) => (
                                        <g key={c.name}>
                                            <rect
                                                x={f.x + 6}
                                                y={c.cy - 9}
                                                width={f.w - 12}
                                                height={18}
                                                rx={4}
                                                className="text-foreground"
                                                fill="currentColor"
                                                fillOpacity={0.06}
                                                stroke="none"
                                            />
                                            <text x={f.x + 12} y={c.cy + 3.5} fontSize={10} fill="currentColor"
                                                  className="text-foreground">
                                                {truncate(c.name, 15)}
                                            </text>
                                            <text x={f.x + 106} y={c.cy + 3.5} fontSize={9.5} fill="currentColor"
                                                  className="text-muted-foreground font-mono">
                                                {truncate(c.value, 24)}
                                            </text>
                                        </g>
                                    ))}
                                    {f.moreLocals > 0 && (
                                        <text x={f.x + 10} y={f.y + f.h - 6} fontSize={8.5} fill="currentColor"
                                              className="text-muted-foreground">
                                            +{f.moreLocals} more local{f.moreLocals === 1 ? "" : "s"}
                                        </text>
                                    )}
                                    {f.empty && (
                                        <text x={f.x + 10} y={f.y + 26 + 6} fontSize={8.5} fill="currentColor"
                                              className="text-muted-foreground">
                                            (no locals yet)
                                        </text>
                                    )}
                                </motion.g>
                            ))}
                        </AnimatePresence>
                        {/* heap nodes — scalars as circles/pills, containers as boxes */}
                        <AnimatePresence initial={false}>
                            {diagram.nodes.map((n) => (
                                <motion.g
                                    key={n.id}
                                    initial={{opacity: 0}}
                                    animate={{opacity: 1}}
                                    exit={{opacity: 0}}
                                    transition={{duration: 0.18}}
                                >
                                    <g className="text-foreground">
                                        {n.shape === "circle" && (
                                            <>
                                                <circle
                                                    cx={n.cx}
                                                    cy={n.y + n.shapeH / 2}
                                                    r={n.r}
                                                    className="text-foreground"
                                                    stroke="currentColor"
                                                    strokeOpacity={0.5}
                                                    strokeWidth={1.2}
                                                    fill="currentColor"
                                                    fillOpacity={0.05}
                                                />
                                                <text
                                                    x={n.cx}
                                                    y={n.y + n.shapeH / 2 + 3.5}
                                                    textAnchor="middle"
                                                    fontSize={10.5}
                                                    fill="currentColor"
                                                    className="font-mono"
                                                >
                                                    {n.text}
                                                </text>
                                            </>
                                        )}
                                        {n.shape === "pill" && (
                                            <>
                                                <rect
                                                    x={n.x}
                                                    y={n.y}
                                                    width={n.w}
                                                    height={n.shapeH}
                                                    rx={n.shapeH / 2}
                                                    stroke="currentColor"
                                                    strokeOpacity={0.5}
                                                    strokeWidth={1.2}
                                                    fill="currentColor"
                                                    fillOpacity={0.05}
                                                />
                                                <text
                                                    x={n.cx}
                                                    y={n.y + n.shapeH / 2 + 3.5}
                                                    textAnchor="middle"
                                                    fontSize={10}
                                                    fill="currentColor"
                                                    className="font-mono"
                                                >
                                                    {n.text}
                                                </text>
                                            </>
                                        )}
                                        {n.shape === "box" &&
                                            (n.kind === "list" || n.kind === "tuple" || n.kind === "dict" ? (
                                                <>
                                                    <rect
                                                        x={n.x}
                                                        y={n.y}
                                                        width={n.w}
                                                        height={n.shapeH}
                                                        rx={7}
                                                        stroke="currentColor"
                                                        strokeOpacity={0.4}
                                                        strokeWidth={1.1}
                                                        fill="currentColor"
                                                        fillOpacity={0.03}
                                                    />
                                                    <text x={n.x + 8} y={n.y + 13} fontSize={8} letterSpacing={0.8}
                                                          fill="currentColor" className="text-muted-foreground">
                                                        {KIND_LABEL[n.kind]}
                                                        {n.kind !== "dict" && n.slotMore === 0 && n.slots.length > 0 ? ` · ${n.slots.length}` : ""}
                                                    </text>
                                                    {n.slots.map((s) => (
                                                        <text
                                                            key={s.label}
                                                            x={n.x + 10}
                                                            y={s.cy + 3}
                                                            fontSize={9}
                                                            fill="currentColor"
                                                            className="font-mono text-muted-foreground"
                                                        >
                                                            {truncate(s.label, 10)}
                                                        </text>
                                                    ))}
                                                    {n.slotMore > 0 && (
                                                        <text
                                                            x={n.x + 10}
                                                            y={n.y + 22 + n.slots.length * 20 + 10}
                                                            fontSize={8.5}
                                                            fill="currentColor"
                                                            className="text-muted-foreground"
                                                        >
                                                            +{n.slotMore} more
                                                        </text>
                                                    )}
                                                </>
                                            ) : (
                                                <>
                                                    <rect
                                                        x={n.x}
                                                        y={n.y}
                                                        width={n.w}
                                                        height={n.shapeH}
                                                        rx={5}
                                                        stroke="currentColor"
                                                        strokeOpacity={0.4}
                                                        strokeWidth={1.1}
                                                        fill="currentColor"
                                                        fillOpacity={0.03}
                                                    />
                                                    <text
                                                        x={n.cx}
                                                        y={n.y + n.shapeH / 2 + 3.5}
                                                        textAnchor="middle"
                                                        fontSize={9}
                                                        fill="currentColor"
                                                        className="font-mono text-muted-foreground"
                                                    >
                                                        {n.text}
                                                    </text>
                                                </>
                                            ))}
                                        {/* subtle type label — the "identity" tag under each node */}
                                        {n.labelY >= 0 && (
                                            <text
                                                x={n.cx}
                                                y={n.labelY}
                                                textAnchor="middle"
                                                fontSize={8}
                                                fill="currentColor"
                                                className="text-muted-foreground"
                                            >
                                                {KIND_LABEL[n.kind]}
                                                {n.refs > 1 ? ` · ${n.refs} refs` : ""}
                                            </text>
                                        )}
                                    </g>
                                </motion.g>
                            ))}
                        </AnimatePresence>
                    </svg>
                </div>

                {/* plain-language narration */}
                <p
                    className="flex items-start gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs leading-relaxed text-foreground"
                    aria-live="polite"
                >
                    <Lightbulb className="mt-0.5 size-3.5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden/>
                    {narration}
                </p>

                {/* stdout accumulated up to the current step */}
                <div className="shrink-0 overflow-hidden rounded-md border bg-muted/30">
                    <div className="flex items-center gap-1.5 border-b bg-muted/50 px-2 py-1">
                        <Terminal className="size-3 text-muted-foreground" aria-hidden/>
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
              Terminal — up to step {idx + 1}
            </span>
                    </div>
                    <pre
                        className={cn(
                            "min-h-[36px] max-h-40 overflow-y-auto whitespace-pre-wrap px-3 py-2 font-mono text-[11px] leading-relaxed",
                            SCROLLBAR.trim()
                        )}
                        aria-label="Program output accumulated up to the current step"
                    >
            {stdoutText || <span className="text-muted-foreground">no output yet at this step</span>}
          </pre>
                </div>
            </div>
        );
    }

    return (
        <>
            {/* Large-area backdrop  — click anywhere to exit. */}
            {expanded && (
                <div
                    className="fixed inset-0 z-[80] bg-black/60"
                    onClick={() => setExpanded(false)}
                    aria-hidden
                />
            )}
            <section
                aria-label={`Step-through tutor for ${fileName}`}
                className={cn(
                    "flex min-h-0 flex-col",
                    expanded
                        // "Show in large area": 90% of the screen,
                        // centered (5vw/5vh margins all around), above
                        // every dialog (z-80) — the full-step-through
                        // experience with the stack/heap diagram at real
                        // estate scale.
                        ? "fixed left-[5vw] top-[5vh] z-[81] h-[90vh] w-[90vw] rounded-lg border bg-background shadow-2xl"
                        : cn("h-full", active ? "flex" : "hidden")
                )}
            >
            {/* header row */}
            <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 pb-2 pt-3">
                <GraduationCap className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden/>
                <p className="text-sm font-semibold">Step-through tutor</p>
                {/* - the file-name badge WRAPS instead of truncating:
                    long names like "Cap 1 Phase 1 Descriptive Statistics for
                    Classification Models.py" stay fully readable (the old
                    max-w-[220px] truncate cut them mid-word). */}
                <Badge variant="secondary" className="max-w-none whitespace-normal break-all text-left text-[10px] font-normal leading-tight" title={fileName}>
                    {fileName}
                </Badge>
                {trace && (
                    <Badge variant="outline" className="text-[10px]">
                        {total} events
                    </Badge>
                )}
                {trace?.capped && (
                    <Badge
                        variant="outline"
                        className="gap-1 border-amber-500/40 bg-amber-500/10 text-[10px] text-amber-600 dark:text-amber-400"
                        title={`The tracer stopped after ${trace.totalEvents} events — the tail of the run was not recorded.`}
                    >
                        <TriangleAlert className="size-3" aria-hidden/>
                        capped at {trace.totalEvents} events
                    </Badge>
                )}
                <div className="ml-auto flex items-center gap-1.5">
                    {/* - zoom out / reset / zoom in (75%-150%). */}
                    <Button
                        variant="outline"
                        size="icon"
                        className="size-7"
                        onClick={zoomOut}
                        disabled={zoom <= ZOOM_STEPS[0]}
                        aria-label="Zoom the tutor out"
                        title="Zoom out (down to 75%)"
                    >
                        <ZoomOut className="size-3.5"/>
                    </Button>
                    <span
                        className="w-10 text-center font-mono text-[10px] text-muted-foreground"
                        aria-live="polite"
                        title="Current zoom level"
                    >
                        {Math.round(zoom * 100)}%
                    </span>
                    <Button
                        variant="outline"
                        size="icon"
                        className="size-7"
                        onClick={() => setZoom(1)}
                        disabled={zoom === 1}
                        aria-label="Reset the tutor zoom to 100%"
                        title="Reset zoom to 100%"
                    >
                        <RotateCcw className="size-3.5"/>
                    </Button>
                    <Button
                        variant="outline"
                        size="icon"
                        className="size-7"
                        onClick={zoomIn}
                        disabled={zoom >= ZOOM_STEPS[ZOOM_STEPS.length - 1]}
                        aria-label="Zoom the tutor in"
                        title="Zoom in (up to 150%)"
                    >
                        <ZoomIn className="size-3.5"/>
                    </Button>
                    {/* - export options (Markdown / CSV / JSON +
                        styled HTML "good view", PNG image, PDF).
                        The content layers at z-[90] so it opens ABOVE the
                        z-[81] large-area panel — the expanded view's
                        export menu used to render BEHIND it and read as
                        "not working". */}
                    <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                            <Button
                                variant="outline"
                                size="sm"
                                className="h-7 gap-1 text-xs"
                                disabled={!trace}
                                aria-label="Export the recorded run"
                                title="Export the recorded run — Markdown report, CSV step table, JSON trace, styled HTML, PNG image or PDF"
                            >
                                <Download className="size-3"/>
                                Export
                            </Button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="end" className="z-[90]">
                            <DropdownMenuItem onClick={() => void exportAs("html")}>
                                Styled HTML report (.html)
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => void exportAs("png")}>
                                PNG image (.png)
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => void exportAs("pdf")}>
                                PDF report (.pdf)
                            </DropdownMenuItem>
                            <DropdownMenuSeparator/>
                            <DropdownMenuItem onClick={() => void exportAs("md")}>
                                Markdown report (.md)
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => void exportAs("csv")}>
                                Step table (.csv)
                            </DropdownMenuItem>
                            <DropdownMenuItem onClick={() => void exportAs("json")}>
                                Full trace (.json)
                            </DropdownMenuItem>
                        </DropdownMenuContent>
                    </DropdownMenu>
                    {/* - show in large area (90% of the screen). */}
                    <Button
                        variant="outline"
                        size="icon"
                        className="size-7"
                        onClick={() => setExpanded((v) => !v)}
                        aria-label={expanded ? "Exit the large area" : "Show in large area"}
                        aria-expanded={expanded}
                        title={expanded ? "Back to the bottom panel (Esc)" : "Show in large area — 90% of the screen, centered, for the full experience (Esc to exit)"}
                    >
                        {expanded ? <Minimize2 className="size-3.5"/> : <Maximize2 className="size-3.5"/>}
                    </Button>
                    {trace && recordButton("Re-record")}
                </div>
            </div>

            {/* step scrubber — shown once a recording exists */}
            {trace && total > 0 && (
                <div className="flex shrink-0 flex-wrap items-center gap-2 px-4 pb-2">
                    <div className="flex items-center gap-1">
                        <Button
                            variant="outline"
                            size="icon"
                            className="size-7"
                            aria-label="Previous step"
                            disabled={idx <= 0}
                            onClick={() => setStep(Math.max(0, idx - 1))}
                        >
                            <ChevronLeft className="size-3.5"/>
                        </Button>
                        <Button
                            variant="outline"
                            size="icon"
                            className="size-7"
                            aria-label={playing ? "Pause auto-advance" : "Play auto-advance"}
                            disabled={total < 2}
                            onClick={togglePlay}
                        >
                            {playing ? <Pause className="size-3.5"/> : <Play className="size-3.5"/>}
                        </Button>
                        <Button
                            variant="outline"
                            size="icon"
                            className="size-7"
                            aria-label="Next step"
                            disabled={idx >= total - 1}
                            onClick={() => setStep(Math.min(total - 1, idx + 1))}
                        >
                            <ChevronRight className="size-3.5"/>
                        </Button>
                    </div>
                    <input
                        type="range"
                        min={0}
                        max={Math.max(0, total - 1)}
                        value={idx}
                        onChange={(e) => setStep(Number(e.target.value))}
                        className="h-6 min-w-[140px] flex-1 cursor-pointer accent-emerald-600"
                        aria-label="Step scrubber — scrub through the recorded run"
                        aria-valuetext={`Step ${idx + 1} of ${total}`}
                    />
                    <span className="whitespace-nowrap font-mono text-xs text-muted-foreground" aria-live="polite">
            Step {idx + 1} / {total}
          </span>
                </div>
            )}

            {/* - zoom wrapper: the body scales between 75% and
                150% with width/height compensation so the panel content
                keeps filling its box at every zoom level (the SVG diagram,
                the narration and the terminal all zoom together). */}
            <div className="flex-1 min-h-0">
                <div
                    className="flex flex-col"
                    style={{
                        width: `${100 / zoom}%`,
                        height: `${100 / zoom}%`,
                        transform: zoom === 1 ? undefined : `scale(${zoom})`,
                        transformOrigin: "top left",
                    }}
                >
                    {body}
                </div>
            </div>
        </section>
        </>
    );
}