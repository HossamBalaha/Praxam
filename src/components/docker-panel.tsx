"use client";

import * as React from "react";
import {
    Activity,
    Container,
    Loader2,
    Play,
    RefreshCw,
    RotateCw,
    ScrollText,
    Square,
    TriangleAlert,
} from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {Button} from "@/components/ui/button";
import {cn} from "@/lib/utils";
import {
    DOCKER_ALERT_THRESHOLD_PCT,
    evaluateDockerUsageAlert,
    type DockerContainerRow,
    type DockerHostLimits,
    type DockerStatsRow,
} from "@/lib/docker-format";

/**
 * DockerPanel — the DOCKER CONTAINER MANAGER (Terminal ▸ Docker
 * Containers…). Read-only-first: the list (name, image, state, ports)
 * loads through /api/docker's strict-allowlist CLI bridge, logs are a
 * tail-100 viewer, and the lifecycle buttons (start / stop / restart)
 * always confirm first. An absent docker CLI surfaces the route's
 * honest 503 ("Docker is not available") instead of a mystery error.
 *
 * The RESOURCE PROFILE (the "Docker Container Resource Profiling"
 * feature): every RUNNING container carries live sparklines — CPU %
 * (amber) and memory % (blue) — sampled every 2 s through the route's
 * stats action while the panel is open (60 samples ≈ two minutes of
 * window; the poll PAUSES the moment the panel closes) — plus an
 * ALERT CHIP when a metric crosses 80% of the applicable limit: the
 * container's CONFIGURED memory cap when one is set (docker
 * inspect's HostConfig.Memory), else the MemPerc docker measures of
 * the host; CPU is judged against the CPUPerc docker reports of all
 * host cores. The chip's tooltip spells the exact threshold out.
 */

/** The pending lifecycle confirmation (verb + container). */
interface PendingAction {
    verb: "start" | "stop" | "restart";
    container: DockerContainerRow;
}

/** One poll every 2 s while the panel is open. */
const DOCKER_STATS_POLL_MS = 2_000;
/** The sparkline window — the last 60 samples (≈ 2 minutes). */
const DOCKER_STATS_MAX_SAMPLES = 60;
/** How many containers get their CONFIGURED limits seeded at load (the
 *  per-container stats+inspect burst stays bounded on huge daemons;
 *  containers beyond it alert on the MemPerc basis instead). */
const DOCKER_STATS_LIMIT_SEED_MAX = 20;

/** One metric sparkline — the sample window as a tiny polyline. */
function Sparkline({values, color, label}: {values: number[]; color: string; label: string}) {
    if (values.length === 0) {
        return <span className="h-4 w-[60px] shrink-0" aria-hidden="true"/>;
    }
    // Scale to the larger of the metric's natural 100% ceiling and
    // the observed peak — a 150% CPU spike stays inside the box.
    const max = Math.max(100, ...values);
    const points = values
        .map((v, i) => `${((i / Math.max(1, values.length - 1)) * 60).toFixed(1)},${(16 - Math.min(14.5, (v / max) * 14.5)).toFixed(1)}`)
        .join(" ");
    return (
        <svg viewBox="0 0 60 16" className="h-4 w-[60px] shrink-0" role="img" aria-label={`${label} — the last ${values.length} samples`}>
            <polyline points={points} fill="none" stroke={color} strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round"/>
        </svg>
    );
}

/** The state chip's tone for a container row. */
function stateTone(state: string): string {
    if (state === "running") return "text-emerald-600 dark:text-emerald-400";
    if (state === "restarting" || state === "paused") return "text-amber-600 dark:text-amber-400";
    return "text-muted-foreground";
}

/** One container row — the card identity, the LIVE resource profile
 *  (the sparklines + the 80% alert chips) and the action buttons. */
function ContainerRow({
    row,
    acting,
    bucket,
    limits,
    onLogs,
    onPending,
}: {
    row: DockerContainerRow;
    acting: boolean;
    bucket?: {cpu: number[]; mem: number[]; last: DockerStatsRow | null};
    limits?: DockerHostLimits;
    onLogs: (name: string) => void;
    onPending: (verb: "start" | "stop" | "restart", container: DockerContainerRow) => void;
}) {
    // The 80% alert rule — memory judges against the container's
    // CONFIGURED cap when one was seeded, else the MemPerc docker
    // measured of the host; CPU against the CPUPerc of all host cores.
    const alerts = bucket?.last ? evaluateDockerUsageAlert({
        cpuPerc: bucket.last.cpuPerc,
        memPerc: bucket.last.memPerc,
        memUsageBytes: bucket.last.memUsageBytes,
        memLimitBytes: limits && limits.memoryBytes > 0 ? limits.memoryBytes : null,
    }) : [];
    const liveTitle = bucket?.last
        ? `Live profile (sampled every ${DOCKER_STATS_POLL_MS / 1000} s while this panel is open): CPU ${bucket.last.cpuPerc !== null ? `${bucket.last.cpuPerc.toFixed(1)}%` : "—"} of all host cores · memory ${bucket.last.memPerc !== null ? `${bucket.last.memPerc.toFixed(1)}%` : "—"}${bucket.last.memUsageBytes !== null ? ` (${bucket.last.memUsageBytes} bytes used)` : ""} · PIDs ${bucket.last.pids ?? "—"}${limits ? ` · configured limits: ${(limits.memoryBytes / (1024 * 1024)).toFixed(0)} MiB memory, ${(limits.nanoCpus / 1e9).toFixed(2)} CPU cores` : ""}`
        : `Sampling every ${DOCKER_STATS_POLL_MS / 1000} s while this panel is open…`;
    return (
        <div role="listitem" className="flex flex-wrap items-center gap-2 rounded-xl border border-border/60 bg-card px-3 py-2">
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <span className="truncate font-mono text-[12.5px] font-semibold">{row.name}</span>
                <span className="truncate text-[11px] text-muted-foreground" title={`${row.image} — ${row.ports}`}>
                    {row.image}
                    {row.ports ? ` · ${row.ports}` : ""}
                </span>
            </div>
            {/* The LIVE RESOURCE PROFILE — CPU % (amber) + memory % (blue)
                sparklines; the latest numbers ride the tooltip. */}
            {row.state === "running" && (
                <div className="flex shrink-0 items-center gap-2" title={liveTitle}>
                    <Sparkline values={bucket?.cpu ?? []} color="#f59e0b" label={`${row.name} CPU`}/>
                    <Sparkline values={bucket?.mem ?? []} color="#0ea5e9" label={`${row.name} memory`}/>
                </div>
            )}
            {/* The 80% alert chips — one per crossed metric, the tooltip
                spelling the exact threshold basis out. */}
            {alerts.map((alert) => (
                <span
                    key={alert.metric}
                    title={`Alert: this sample sits at ${alert.usagePerc.toFixed(1)}% — the chip fires at ${DOCKER_ALERT_THRESHOLD_PCT}% of ${alert.basis}.`}
                    className="flex shrink-0 items-center gap-1 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400"
                >
                    <TriangleAlert className="size-3" aria-hidden="true"/>
                    {alert.metric === "cpu" ? "CPU" : "Memory"} {Math.round(alert.usagePerc)}%
                </span>
            ))}
            <span className={cn("shrink-0 font-mono text-[11px]", stateTone(row.state))} title={row.status}>
                {row.status || row.state}
            </span>
            <div className="flex shrink-0 items-center gap-1">
                <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="size-6"
                    aria-label={`Show the last 100 log lines of ${row.name}`}
                    title="Logs (last 100 lines)"
                    onClick={() => onLogs(row.name)}
                >
                    <ScrollText className="size-3"/>
                </Button>
                {row.state === "running" ? (
                    <>
                        <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            className="size-6 text-amber-600 dark:text-amber-400"
                            aria-label={`Stop ${row.name}`}
                            title="docker stop — asks first"
                            disabled={acting}
                            onClick={() => onPending("stop", row)}
                        >
                            <Square className="size-3"/>
                        </Button>
                        <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            className="size-6"
                            aria-label={`Restart ${row.name}`}
                            title="docker restart — asks first"
                            disabled={acting}
                            onClick={() => onPending("restart", row)}
                        >
                            <RotateCw className="size-3"/>
                        </Button>
                    </>
                ) : (
                    <Button
                        type="button"
                        variant="outline"
                        size="icon"
                        className="size-6 text-emerald-600 dark:text-emerald-400"
                        aria-label={`Start ${row.name}`}
                        title="docker start — asks first"
                        disabled={acting}
                        onClick={() => onPending("start", row)}
                    >
                        <Play className="size-3"/>
                    </Button>
                )}
            </div>
        </div>
    );
}

export function DockerPanel({
    open,
    onOpenChange,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}) {
    // The container list (null = loading, undefined never shown).
    const [containers, setContainers] = React.useState<DockerContainerRow[] | null>(null);
    // The list load error (absent docker / daemon down).
    const [listError, setListError] = React.useState<string | null>(null);
    // Whether a refresh is in flight.
    const [loading, setLoading] = React.useState(false);
    // The open log viewer (container name) + its text.
    const [logFor, setLogFor] = React.useState<string | null>(null);
    const [logText, setLogText] = React.useState<string | null>(null);
    const [logLoading, setLogLoading] = React.useState(false);
    // The pending lifecycle confirmation.
    const [pending, setPending] = React.useState<PendingAction | null>(null);
    // Whether a lifecycle call is running.
    const [acting, setActing] = React.useState(false);
    // ── The live resource profile: per-container sample buckets keyed
    // by container name (the sparklines render these) + the per-container
    // CONFIGURED limits (docker inspect's HostConfig) the alert chips
    // judge memory against. The poll runs only while the panel is open.
    const [statsByContainer, setStatsByContainer] = React.useState<Record<string, {cpu: number[]; mem: number[]; last: DockerStatsRow | null}>>({});
    const [limitsByContainer, setLimitsByContainer] = React.useState<Record<string, DockerHostLimits>>({});

    // Load the container list through the route.
    const loadList = React.useCallback(async () => {
        setLoading(true);
        setListError(null);
        try {
            const res = await fetch("/api/docker", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({action: "list"}),
            });
            const data = (await res.json().catch(() => ({}))) as {
                ok?: boolean;
                containers?: DockerContainerRow[];
                error?: string;
            };
            if (!res.ok || !data.ok) {
                setContainers([]);
                setListError(data.error ?? `HTTP ${res.status}`);
            } else {
                setContainers(data.containers ?? []);
            }
        } catch (err) {
            setContainers([]);
            setListError((err as Error).message || "Could not reach the docker route.");
        } finally {
            setLoading(false);
        }
    }, []);

    // Load on open.
    React.useEffect(() => {
        if (open) void loadList();
    }, [open, loadList]);

    // Take ONE stats snapshot — every running container in one call (the
    // route's no-ref shape); each row's sample lands in its bucket, the
    // buckets keep only the newest MAX window.
    const sampleStats = React.useCallback(async () => {
        try {
            const res = await fetch("/api/docker", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({action: "stats"}),
            });
            const data = (await res.json().catch(() => ({}))) as {ok?: boolean; stats?: DockerStatsRow[]};
            if (!res.ok || !data.ok || !Array.isArray(data.stats)) return;
            setStatsByContainer((prev) => {
                const next = {...prev};
                for (const row of data.stats ?? []) {
                    const bucket = next[row.name] ?? {cpu: [], mem: [], last: null};
                    const cpu = [...bucket.cpu, row.cpuPerc ?? 0];
                    const mem = [...bucket.mem, row.memPerc ?? 0];
                    next[row.name] = {
                        cpu: cpu.length > DOCKER_STATS_MAX_SAMPLES ? cpu.slice(cpu.length - DOCKER_STATS_MAX_SAMPLES) : cpu,
                        mem: mem.length > DOCKER_STATS_MAX_SAMPLES ? mem.slice(mem.length - DOCKER_STATS_MAX_SAMPLES) : mem,
                        last: row,
                    };
                }
                return next;
            });
        } catch {
            /* the next tick retries — a missed sample is a gap, not an error */
        }
    }, []);

    // The live poll: one snapshot immediately + one every 2 s, PAUSED
    // (and cleared) the moment the panel closes.
    React.useEffect(() => {
        if (!open) return;
        void sampleStats();
        const timer = window.setInterval(() => void sampleStats(), DOCKER_STATS_POLL_MS);
        return () => {
            window.clearInterval(timer);
            setStatsByContainer({});
            setLimitsByContainer({});
        };
    }, [open, sampleStats]);

    // Seed the CONFIGURED limits (and one early sample) per running
    // container — the named-container stats call rides them along from
    // docker inspect's HostConfig; bounded so a huge daemon stays a
    // burst, not a storm.
    React.useEffect(() => {
        if (!open || containers === null) return;
        const running = containers.filter((row) => row.state === "running").slice(0, DOCKER_STATS_LIMIT_SEED_MAX);
        let cancelled = false;
        void (async () => {
            for (const row of running) {
                if (cancelled) return;
                try {
                    const res = await fetch("/api/docker", {
                        method: "POST",
                        headers: {"Content-Type": "application/json"},
                        body: JSON.stringify({action: "stats", container: row.name}),
                    });
                    const data = (await res.json().catch(() => ({}))) as {ok?: boolean; stats?: DockerStatsRow[]; limits?: DockerHostLimits};
                    if (cancelled || !res.ok || !data.ok) continue;
                    if (data.limits) {
                        setLimitsByContainer((prev) => ({...prev, [row.name]: data.limits!}));
                    }
                    const first = data.stats?.[0];
                    if (first) {
                        setStatsByContainer((prev) => ({
                            ...prev,
                            [row.name]: {cpu: [first.cpuPerc ?? 0], mem: [first.memPerc ?? 0], last: first},
                        }));
                    }
                } catch {
                    /* limits are best-effort — the poll covers the live rows */
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [open, containers]);

    // Open the tail-100 log viewer for a container.
    const openLogs = React.useCallback(async (name: string) => {
        setLogFor(name);
        setLogText(null);
        setLogLoading(true);
        try {
            const res = await fetch("/api/docker", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({action: "logs", container: name, tail: 100}),
            });
            const data = (await res.json().catch(() => ({}))) as {ok?: boolean; log?: string; error?: string};
            setLogText(data.ok ? (data.log ?? "") : (data.error ?? "Could not read the logs."));
        } catch (err) {
            setLogText((err as Error).message || "Could not read the logs.");
        } finally {
            setLogLoading(false);
        }
    }, []);

    // Run the confirmed lifecycle action, then refresh the list.
    const runAction = async (verb: "start" | "stop" | "restart", name: string) => {
        setActing(true);
        try {
            const res = await fetch("/api/docker", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({action: verb, container: name}),
            });
            const data = (await res.json().catch(() => ({}))) as {ok?: boolean; output?: string; error?: string};
            if (!res.ok || !data.ok) {
                setListError(data.error ?? `HTTP ${res.status}`);
            }
            await loadList();
        } finally {
            setActing(false);
            setPending(null);
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[85vh] w-[min(54rem,95vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(54rem,95vw)]">
                <DialogHeader className="border-b border-border/60 px-5 py-4">
                    <DialogTitle className="flex items-center gap-2 text-base">
                        <Container className="size-4.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                        Docker containers
                    </DialogTitle>
                    <DialogDescription className="text-[12.5px]">
                        The local daemon&apos;s containers through a strict-allowlist docker CLI bridge —
                        read-only list and logs first; start / stop / restart always confirm.
                    </DialogDescription>
                </DialogHeader>

                <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-5 py-4">
                    {/* The toolbar. */}
                    <div className="flex items-center gap-2">
                        <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-7 gap-1.5 px-2.5 text-[12px]"
                            onClick={() => void loadList()}
                            disabled={loading}
                        >
                            <RefreshCw className={cn("size-3.5", loading && "animate-spin")}/>
                            Refresh
                        </Button>
                        <span className="text-[11px] text-muted-foreground">
                            {containers ? `${containers.length} container${containers.length === 1 ? "" : "s"}` : "…"}
                        </span>
                        {/* The live-profile legend (only when there is something
                            running to sample — the poll runs while this
                            panel is open). */}
                        {containers !== null && containers.some((row) => row.state === "running") && (
                            <span className="flex items-center gap-1.5 text-[11px] text-muted-foreground" title="CPU % (amber) and memory % (blue), sampled every 2 s while this panel is open — the sparkline holds the last 60 samples.">
                                <Activity className="size-3" aria-hidden="true"/>
                                live resources
                            </span>
                        )}
                    </div>

                    {/* The honest error banner (docker absent / daemon down). */}
                    {listError && (
                        <p className="flex items-start gap-1.5 rounded-xl border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11.5px] text-amber-700 dark:text-amber-400">
                            <TriangleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden="true"/>
                            {listError}
                        </p>
                    )}

                    {/* The container list. */}
                    {containers === null ? (
                        <p className="flex items-center gap-2 text-[12.5px] text-muted-foreground">
                            <Loader2 className="size-3.5 animate-spin"/>
                            Loading containers…
                        </p>
                    ) : containers.length === 0 ? (
                        <p className="rounded-xl border border-dashed border-border/60 p-4 text-center text-[12.5px] text-muted-foreground">
                            No containers (or Docker is not reachable on this machine).
                        </p>
                    ) : (
                        <div className="flex flex-col gap-1.5" role="list" aria-label="Docker containers">
                            {containers.map((row) => (
                                <ContainerRow
                                    key={`${row.id}-${row.name}`}
                                    row={row}
                                    acting={acting}
                                    bucket={statsByContainer[row.name]}
                                    limits={limitsByContainer[row.name]}
                                    onLogs={(name) => void openLogs(name)}
                                    onPending={(verb, container) => setPending({verb, container})}
                                />
                            ))}
                        </div>
                    )}

                    {/* The tail-100 log viewer. */}
                    {logFor && (
                        <div className="flex flex-col gap-1.5">
                            <div className="flex items-center gap-2">
                                <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                    Logs — {logFor} (last 100 lines)
                                </span>
                                <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="ml-auto h-6 px-2 text-[11px]"
                                    onClick={() => {
                                        setLogFor(null);
                                        setLogText(null);
                                    }}
                                >
                                    Close
                                </Button>
                            </div>
                            <pre className="max-h-64 overflow-auto rounded-xl border border-border/60 bg-muted/40 p-3 font-mono text-[10.5px] leading-relaxed">
{logLoading ? "reading logs…" : (logText ?? "")}
                            </pre>
                        </div>
                    )}
                </div>
            </DialogContent>

            {/* The lifecycle confirmation. */}
            <AlertDialog open={!!pending} onOpenChange={(v) => (v ? undefined : setPending(null))}>
                <AlertDialogContent className="max-w-sm">
                    <AlertDialogHeader>
                        <AlertDialogTitle className="flex items-center gap-2">
                            {pending?.verb === "stop" ? <Square className="size-4 text-amber-500"/> :
                                pending?.verb === "restart" ? <RotateCw className="size-4 text-amber-500"/> :
                                    <Play className="size-4 text-emerald-500"/>}
                            {pending ? `${pending.verb.charAt(0).toUpperCase()}${pending.verb.slice(1)} container?` : ""}
                        </AlertDialogTitle>
                        <AlertDialogDescription>
                            <code className="font-mono text-[11px]">{pending?.container.name}</code> will be
                            {" "}{pending?.verb === "stop" ? "stopped (docker stop — a 10 s grace period, then SIGKILL)" : pending?.verb === "restart" ? "restarted (docker restart)" : "started (docker start)"}.
                            The container&apos;s data is untouched; only its process lifecycle changes.
                        </AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Cancel</AlertDialogCancel>
                        <AlertDialogAction onClick={() => pending && void runAction(pending.verb, pending.container.name)}>
                            {pending?.verb ?? "Run"}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </Dialog>
    );
}
