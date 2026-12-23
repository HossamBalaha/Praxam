"use client";

import * as React from "react";
import {
    Activity,
    FlaskConical,
    ListChecks,
    Package,
    RefreshCw,
    Scale,
    ShieldAlert,
    TriangleAlert,
} from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Skeleton} from "@/components/ui/skeleton";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "@/components/ui/table";
import {cn} from "@/lib/utils";
import {
    AssessLicenseRisk,
    countNpmAuditVulnerabilities,
    countTests,
    countTodoMarkers,
    healthBarTone,
    healthGrade,
    healthTone,
    overallHealth,
    projectLineCoverage,
    PIP_ADVISORY_WEIGHT,
    scoreDependencies,
    scoreStaleness,
    scoreTests,
    scoreTodo,
    type HealthFileText,
    type LicenseEntry,
    type TestStats,
    type TodoStats,
    type VulnerabilityStats,
} from "@/lib/project-health";

/**
 * ProjectHealthDialog — the ONE-GLANCE health card: test coverage,
 * TODO density and dependency staleness of the current project,
 * computed LOCALLY on demand (Tools ▸ Environment ▸ Project Health…).
 *
 * Nothing phones home: the TODO + test scans read the project's own
 * files through /api/file (bounded at 128 files, 256 KB each — the
 * same caps the dependency graph uses), the staleness check is the
 * selected environment's own `pip list --outdated` (the dependency
 * manager's action), and the coverage layer consumes the LATEST
 * coverage run's map when the caller passes one. Every pillar scores
 * 0..100, the overall blends them (tests 40% / TODO 30% / staleness
 * 30%) into a grade — with skeletons while each scan runs and honest
 * "not measured yet" states instead of invented numbers.
 */

/** One project file descriptor (the dep-graph's shape). */
export interface ProjectFileRef {
    folder: string;
    file: string;
    name: string;
    folderName: string;
}

/** The text extensions worth scanning (code + docs carry TODOs). */
const SCANNABLE_EXTS: ReadonlySet<string> = new Set([
    "py", "pyw", "js", "jsx", "mjs", "cjs", "ts", "tsx", "md", "txt",
    "css", "scss", "json", "yaml", "yml", "toml", "sh", "r", "sql",
]);

/** One outdated package row (the pip-list action's shape). */
interface OutdatedEntry {
    name: string;
    installed?: string;
    latest?: string;
}

const MAX_SCAN_FILES = 128;
const SCAN_CAP = 262_144;

/** Parse a JSON string defensively — null when it does not parse. */
function safeJsonParse(text: string): unknown {
    try {
        return JSON.parse(text) as unknown;
    } catch {
        return null;
    }
}

export function ProjectHealthDialog({
    open,
    onOpenChange,
    files,
    interpreter,
    /** The LATEST coverage run's map (file → covered lines) — the
     *  coverage pillar upgrades from test-presence to real numbers
     *  when this is present. */
    coverage,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    files: ProjectFileRef[];
    /** The environment selected in Settings (pythonInterpreter). */
    interpreter?: string;
    /** The LATEST coverage run's map — both coverage.json shapes
     *  (legacy line arrays + {lines, arcs}) normalize in the scorer. */
    coverage?: Record<string, unknown>;
}) {
    // The three scans' state (null = not run yet, loading = skeleton).
    const [texts, setTexts] = React.useState<HealthFileText[] | null>(null);
    const [scanning, setScanning] = React.useState(false);
    const [outdated, setOutdated] = React.useState<OutdatedEntry[] | null>(null);
    const [installedCount, setInstalledCount] = React.useState(0);
    const [stalenessLoading, setStalenessLoading] = React.useState(false);
    const [stalenessError, setStalenessError] = React.useState<string | null>(null);
    const [checkedAt, setCheckedAt] = React.useState<number | null>(null);
    // The Dependencies factor's vulnerability half (pip-audit via
    // /api/audit + npm audit via /api/health-deps).
    const [vulnStats, setVulnStats] = React.useState<VulnerabilityStats | null>(null);
    const [vulnLoading, setVulnLoading] = React.useState(false);
    const [vulnNotes, setVulnNotes] = React.useState<string[]>([]);
    // The LICENSE scan (the informational fourth pillar — additive info,
    // deliberately NOT part of the score blend): entries from
    // /api/health-licenses (npm node_modules + the Python table), the
    // honest skip notes, and the loading flag for the skeleton.
    const [licenseEntries, setLicenseEntries] = React.useState<LicenseEntry[] | null>(null);
    const [licenseNotes, setLicenseNotes] = React.useState<string[]>([]);
    const [licenseLoading, setLicenseLoading] = React.useState(false);

    const scannable = React.useMemo(
        () =>
            files
                .filter((f) => {
                    const ext = f.name.includes(".") ? f.name.split(".").pop()!.toLowerCase() : "";
                    return SCANNABLE_EXTS.has(ext);
                })
                .slice(0, MAX_SCAN_FILES),
        [files]
    );

    /** Read the project's scannable files (the TODO + test scans). */
    const scanFiles = React.useCallback(async () => {
        setScanning(true);
        try {
            const out: HealthFileText[] = [];
            const queue = [...scannable];
            const workers = Array.from({length: Math.min(4, queue.length)}, async () => {
                while (queue.length > 0) {
                    const f = queue.shift();
                    if (!f) break;
                    const path = `${f.folderName}/${f.name}`;
                    try {
                        const res = await fetch(
                            `/api/file?folder=${encodeURIComponent(f.folder)}&file=${encodeURIComponent(f.file)}`
                        );
                        if (!res.ok) continue;
                        out.push({path, text: (await res.text()).slice(0, SCAN_CAP)});
                    } catch {
                        /* unreadable — skipped */
                    }
                }
            });
            await Promise.all(workers);
            setTexts(out);
        } finally {
            setScanning(false);
        }
    }, [scannable]);

    /** The staleness check (pip list --outdated for the env). */
    const checkStaleness = React.useCallback(async () => {
        setStalenessLoading(true);
        setStalenessError(null);
        try {
            // The installed count from the plain list; the outdated set
            // from the action (both the dependency manager uses).
            const [listRes, outRes] = await Promise.all([
                fetch(
                    `/api/pip-list${interpreter ? `?interpreter=${encodeURIComponent(interpreter)}` : ""}`
                ).catch(() => null),
                fetch("/api/pip-list", {
                    method: "POST",
                    headers: {"Content-Type": "application/json"},
                    body: JSON.stringify({action: "outdated", interpreter}),
                }),
            ]);
            if (listRes && listRes.ok) {
                const listJson = (await listRes.json().catch(() => ({}))) as {
                    packages?: Array<{name: string}>;
                };
                setInstalledCount(Array.isArray(listJson.packages) ? listJson.packages.length : 0);
            }
            const outJson = (await outRes.json().catch(() => ({}))) as {
                ok?: boolean;
                outdated?: OutdatedEntry[];
                error?: string;
            };
            if (!outRes.ok || !outJson.ok) {
                setStalenessError(outJson.error ?? "The outdated check failed.");
                setOutdated([]);
            } else {
                setOutdated(outJson.outdated ?? []);
            }
            setCheckedAt(Date.now());
        } catch (err) {
            setStalenessError((err as Error).message || "The outdated check failed.");
            setOutdated([]);
        } finally {
            setStalenessLoading(false);
        }
    }, [interpreter]);

    /** The vulnerability scan — pip-audit (the /api/audit route's
     *  parsed list) plus npm audit --json for JS projects (the
     *  /api/health-deps route; absent npm / not-a-JS-project are
     *  HONEST skips, never fake zeros). */
    const checkVulnerabilities = React.useCallback(async () => {
        setVulnLoading(true);
        setVulnNotes([]);
        const notes: string[] = [];
        let pip = 0;
        let pipSkipped = false;
        let npm = 0;
        let npmWeighted = 0;
        let npmSkipped = false;
        try {
            // The Python side — the audit route needs a folder slug; the
            // project's first file attributes the environment.
            const folderSlug = files[0]?.folder ?? "";
            if (folderSlug) {
                try {
                    const res = await fetch("/api/audit", {
                        method: "POST",
                        headers: {"Content-Type": "application/json"},
                        body: JSON.stringify({folder: folderSlug, interpreter}),
                    });
                    const data = (await res.json().catch(() => ({}))) as {
                        ok?: boolean;
                        count?: number;
                        hint?: string;
                        error?: string;
                    };
                    if (data.ok) {
                        pip = data.count ?? 0;
                    } else {
                        pipSkipped = true;
                        notes.push(data.hint ?? data.error ?? "pip-audit was skipped");
                    }
                } catch {
                    pipSkipped = true;
                    notes.push("pip-audit was skipped (the audit route was unreachable)");
                }
            } else {
                pipSkipped = true;
                notes.push("pip-audit was skipped (no project files to attribute an environment)");
            }
            // The JS side — npm audit --json behind the honest skips.
            try {
                const res = await fetch("/api/health-deps", {method: "POST"});
                const data = (await res.json().catch(() => ({}))) as {
                    ok?: boolean;
                    npmSkipped?: boolean;
                    reason?: string;
                    json?: string;
                };
                if (data.ok && data.npmSkipped !== true && data.json) {
                    const counted = countNpmAuditVulnerabilities(safeJsonParse(data.json));
                    npm = counted.total;
                    npmWeighted = counted.weighted;
                } else {
                    npmSkipped = true;
                    notes.push(data.reason ?? "npm audit was skipped");
                }
            } catch {
                npmSkipped = true;
                notes.push("npm audit was skipped (the route was unreachable)");
            }
        } finally {
            setVulnNotes(notes);
            setVulnStats({
                pip,
                npm,
                weighted: pip * PIP_ADVISORY_WEIGHT + npmWeighted,
                pipSkipped,
                npmSkipped,
            });
            setVulnLoading(false);
        }
    }, [files, interpreter]);

    /** The license scan — GET /api/health-licenses reads the npm
     *  manifest's installed packages' license fields (node_modules) and
     *  looks the Python requirements entries up in the built-in PyPI
     *  table. The pure AssessLicenseRisk (memoized below) turns the
     *  entries into flags + the summary line. Honest skips ride the
     *  notes; the scan never touches the score. */
    const checkLicenses = React.useCallback(async () => {
        setLicenseLoading(true);
        try {
            const res = await fetch("/api/health-licenses", {cache: "no-store"});
            const data = (await res.json().catch(() => ({}))) as {
                ok?: boolean;
                npm?: LicenseEntry[];
                python?: LicenseEntry[];
                notes?: string[];
            };
            if (!res.ok || !data.ok) {
                setLicenseNotes(["The license scan failed — the route was unreachable."]);
                setLicenseEntries([]);
                return;
            }
            setLicenseNotes(Array.isArray(data.notes) ? data.notes : []);
            setLicenseEntries([
                ...(Array.isArray(data.npm) ? data.npm : []),
                ...(Array.isArray(data.python) ? data.python : []),
            ]);
        } catch (err) {
            setLicenseNotes([`The license scan failed — ${(err as Error).message}`]);
            setLicenseEntries([]);
        } finally {
            setLicenseLoading(false);
        }
    }, []);

    // Load everything on open (files scan + staleness + vulnerabilities
    // + licenses in parallel).
    React.useEffect(() => {
        if (!open) return;
        void scanFiles();
        void checkStaleness();
        void checkVulnerabilities();
        void checkLicenses();
    }, [open, scanFiles, checkStaleness, checkVulnerabilities, checkLicenses]);

    // The derived pillar stats + scores.
    const todoStats: TodoStats | null = React.useMemo(
        () => (texts ? countTodoMarkers(texts) : null),
        [texts]
    );
    const lineCoverage = React.useMemo(
        () => (texts && coverage ? projectLineCoverage(coverage, texts) : null),
        [texts, coverage]
    );
    const testStats: TestStats | null = React.useMemo(
        () => (texts ? countTests(texts, lineCoverage) : null),
        [texts, lineCoverage]
    );
    const pillars = React.useMemo(() => {
        const todo = todoStats ? scoreTodo(todoStats) : 0;
        const tests = testStats ? scoreTests(testStats) : 0;
        const staleness = outdated
            ? scoreStaleness(outdated.length, installedCount || outdated.length)
            : 0;
        // The Dependencies factor — the staleness score blended with
        // the severity-weighted vulnerability penalty (documented in
        // lib/project-health.ts). Only present once the scan answered
        // (skips included — they are honest, not absent).
        const dependencies =
            outdated && vulnStats
                ? scoreDependencies(
                    outdated.length,
                    installedCount || outdated.length,
                    vulnStats.weighted
                )
                : undefined;
        return {todo, tests, staleness, ...(dependencies !== undefined ? {dependencies} : {})};
    }, [todoStats, testStats, outdated, installedCount, vulnStats]);
    const overall = overallHealth(pillars);
    const ready = !!todoStats && !!testStats && !!outdated && !!vulnStats;

    // The informational license assessment (flags + the summary line).
    // NOT in the score — licenses are additive info by design.
    const licenseRisk = React.useMemo(
        () => (licenseEntries ? AssessLicenseRisk(licenseEntries) : null),
        [licenseEntries]
    );
    /** One entry's note cell: the flag's own hint (UNKNOWN carries the
     *  verify-manually wording), or the honest permissive note. */
    const licenseNoteFor = (entry: LicenseEntry): string => {
        const flag = licenseRisk?.flags.find((f) => f.name === entry.name && f.license === (entry.license || "UNKNOWN"));
        if (!flag) return "no flag — permissive or unlisted";
        if (flag.risk === "high") return `high-risk copyleft family (${flag.family}) — review before use/distribution`;
        if (flag.family === "UNKNOWN") return flag.note ?? "license unknown — verify manually";
        return `copyleft family (${flag.family}) — distribution obligations may apply`;
    };

    // The donut ring geometry.
    const R = 52;
    const CIRC = 2 * Math.PI * R;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[88vh] w-[min(56rem,96vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(56rem,96vw)]">
                <DialogHeader className="flex-row items-start gap-3 border-b border-border/60 px-5 py-4">
                    <div className="min-w-0 flex-1">
                        <DialogTitle className="flex items-center gap-2 text-base">
                            <Activity className="size-4.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                            Project health
                        </DialogTitle>
                        <DialogDescription className="text-[12.5px]">
                            One glance at the project&apos;s condition — test coverage, TODO density and
                            dependency staleness, all computed locally on demand, plus an informational
                            license scan of the dependencies. Nothing is sent anywhere.
                        </DialogDescription>
                    </div>
                    {/* The recheck control lives INLINE in the header row (with right
                        clearance from the dialog's built-in ✕ close button) — the old
                        absolute top-right placement sat exactly under the ✕ and the
                        two controls fought for the same click. */}
                    <Button
                        variant="outline"
                        size="sm"
                        className="mr-9 h-7 shrink-0 gap-1.5"
                        onClick={() => {
                            void scanFiles();
                            void checkStaleness();
                            void checkVulnerabilities();
                            void checkLicenses();
                        }}
                        disabled={scanning || stalenessLoading || vulnLoading || licenseLoading}
                        aria-label="Recheck — re-run every scan (files, tests, TODOs, outdated packages, vulnerabilities, licenses) and recompute the score"
                        title="Recheck — re-runs every scan: re-reads the project's files (test + TODO markers), re-queries the environment's outdated packages, audits its dependencies and re-scans the dependency licenses, then recomputes the overall score and grade. Use it after fixing tests, cleaning TODOs, updating packages, patching vulnerabilities or changing dependencies."
                    >
                        <RefreshCw className={cn("size-3.5", (scanning || stalenessLoading || vulnLoading || licenseLoading) && "animate-spin")}/>
                        Recheck
                    </Button>
                </DialogHeader>

                <div className="min-h-0 flex-1 overflow-y-auto">
                    {/* ── The score card: the ring + the grade. ── */}
                    <div className="relative flex flex-col items-center gap-4 border-b border-border/60 bg-muted/20 p-5 sm:flex-row sm:items-center sm:gap-8">
                        <div className="relative shrink-0" role="img" aria-label={`Overall health ${overall} of 100, grade ${healthGrade(overall)}`}>
                            <svg width={128} height={128} viewBox="0 0 128 128">
                                <circle cx="64" cy="64" r={R} fill="none" stroke="currentColor" strokeOpacity="0.12" strokeWidth="10"/>
                                <circle
                                    cx="64"
                                    cy="64"
                                    r={R}
                                    fill="none"
                                    className={cn(healthBarTone(overall), "stroke-current")}
                                    strokeWidth="10"
                                    strokeLinecap="round"
                                    strokeDasharray={`${(overall / 100) * CIRC} ${CIRC}`}
                                    transform="rotate(-90 64 64)"
                                />
                            </svg>
                            <span className="absolute inset-0 flex flex-col items-center justify-center">
                                <span className={cn("text-3xl font-bold tabular-nums", healthTone(overall))}>
                                    {ready ? overall : "…"}
                                </span>
                                <span className="text-[11px] text-muted-foreground">grade {ready ? healthGrade(overall) : "–"}</span>
                            </span>
                        </div>
                        <div className="flex min-w-0 flex-1 flex-col gap-2">
                            <span className="text-[13px] font-semibold">The four pillars</span>
                            {(
                                [
                                    {
                                        icon: FlaskConical,
                                        label: "Test coverage",
                                        score: testStats ? pillars.tests : null,
                                        caption: testStats
                                            ? `${testStats.testFiles} test file${testStats.testFiles === 1 ? "" : "s"} · ${testStats.testFunctions} test function${testStats.testFunctions === 1 ? "" : "s"} · ${testStats.sourceFiles} source file${testStats.sourceFiles === 1 ? "" : "s"}${lineCoverage != null ? ` · ${Math.round(lineCoverage * 100)}% lines covered (latest coverage run)` : " · no coverage run yet — scored on test presence"}`
                                            : "measuring…",
                                    },
                                    {
                                        icon: ListChecks,
                                        label: "TODO density",
                                        score: todoStats ? pillars.todo : null,
                                        caption: todoStats
                                            ? `${todoStats.markers} marker${todoStats.markers === 1 ? "" : "s"} in ${todoStats.files} files (${todoStats.perKloc.toFixed(1)} per 1k lines)`
                                            : "measuring…",
                                    },
                                    {
                                        icon: Package,
                                        label: "Dependency staleness",
                                        score: outdated ? pillars.staleness : null,
                                        caption: outdated
                                            ? stalenessError
                                                ? `not measured — ${stalenessError}`
                                                : `${outdated.length} outdated of ${installedCount || "…"} installed${checkedAt ? ` · checked just now` : ""}`
                                            : "checking…",
                                    },
                                    {
                                        icon: ShieldAlert,
                                        label: "Dependencies (staleness + advisories)",
                                        score: vulnStats && outdated ? (pillars.dependencies ?? null) : null,
                                        caption: vulnStats
                                            ? [
                                                `${outdated?.length ?? 0} outdated`,
                                                vulnStats.pipSkipped ? "pip-audit skipped" : `${vulnStats.pip} pip advisories`,
                                                vulnStats.npmSkipped ? "npm audit skipped" : `${vulnStats.npm} npm advisories`,
                                                `severity-weighted ${vulnStats.weighted}`,
                                            ].join(" · ")
                                            : "auditing…",
                                    },
                                ] as const
                            ).map((pillar) => {
                                const Icon = pillar.icon;
                                return (
                                    <div key={pillar.label} className="flex flex-col gap-1">
                                        <div className="flex items-center gap-2">
                                            <Icon className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true"/>
                                            <span className="text-[12.5px] font-medium">{pillar.label}</span>
                                            {pillar.score == null ? (
                                                <Skeleton className="ml-auto h-3 w-16"/>
                                            ) : (
                                                <span className={cn("ml-auto text-[12px] font-semibold tabular-nums", healthTone(pillar.score))}>
                                                    {pillar.score}/100
                                                </span>
                                            )}
                                        </div>
                                        {pillar.score == null ? (
                                            <Skeleton className="h-1.5 w-full rounded-full"/>
                                        ) : (
                                            <span className="h-1.5 w-full overflow-hidden rounded-full bg-muted" aria-hidden="true">
                                                <span className={cn("block h-full rounded-full", healthBarTone(pillar.score))} style={{width: `${pillar.score}%`}}/>
                                            </span>
                                        )}
                                        <span className="text-[11px] leading-snug text-muted-foreground">{pillar.caption}</span>
                                    </div>
                                );
                            })}
                        </div>
                    </div>

                    {/* The recheck helper line — says WHAT the button does so the
                        control is understandable without hovering (the "what does it
                        do" report). */}
                    <p className="flex items-center gap-1.5 border-b border-border/60 bg-muted/10 px-5 py-2 text-[11px] text-muted-foreground">
                        <RefreshCw className={cn("size-3 shrink-0", (scanning || stalenessLoading) && "animate-spin")} aria-hidden="true"/>
                        <span>
                            Recheck re-runs every scan — it re-reads the project&apos;s files (tests + TODO
                            markers) and re-queries the environment&apos;s outdated packages, then recomputes
                            this score. Use it after fixing tests, clearing TODOs or updating packages.
                            {checkedAt ? ` Last checked ${new Date(checkedAt).toLocaleTimeString()}.` : ""}
                        </span>
                    </p>

                    {/* ── The evidence: top TODO files + outdated chips. ── */}
                    <div className="grid gap-4 p-5 md:grid-cols-2">
                        {/* The TODO hotspots. */}
                        <div className="flex flex-col gap-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                Marker hotspots
                            </span>
                            {scanning || !todoStats ? (
                                <div className="flex flex-col gap-1.5">
                                    {Array.from({length: 3}, (_, i) => (
                                        <Skeleton key={i} className="h-6 w-full"/>
                                    ))}
                                </div>
                            ) : todoStats.top.length === 0 ? (
                                <span className="text-[12px] text-muted-foreground">
                                    No TODO / FIXME / XXX / HACK markers — clean slate.
                                </span>
                            ) : (
                                todoStats.top.map((hot) => (
                                    <span key={hot.path} className="flex min-w-0 items-center gap-2 text-[11.5px]">
                                        <span className="truncate font-mono text-muted-foreground" title={hot.path}>
                                            {hot.path}
                                        </span>
                                        <span className="ml-auto shrink-0 rounded-full bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-600 dark:text-amber-400">
                                            {hot.count}
                                        </span>
                                    </span>
                                ))
                            )}
                        </div>
                        {/* The outdated packages. */}
                        <div className="flex flex-col gap-2">
                            <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                Outdated packages
                            </span>
                            {stalenessLoading || !outdated ? (
                                <div className="flex flex-col gap-1.5">
                                    {Array.from({length: 3}, (_, i) => (
                                        <Skeleton key={i} className="h-6 w-full"/>
                                    ))}
                                </div>
                            ) : stalenessError ? (
                                <p className="flex items-start gap-1.5 text-[11.5px] text-muted-foreground">
                                    <TriangleAlert className="mt-0.5 size-3.5 shrink-0 text-amber-500" aria-hidden="true"/>
                                    {stalenessError} — open the Dependency Manager for the full environment.
                                </p>
                            ) : outdated.length === 0 ? (
                                <span className="text-[12px] text-muted-foreground">
                                    Every installed package matches its latest published version.
                                </span>
                            ) : (
                                <div className="flex flex-wrap gap-1.5">
                                    {outdated.slice(0, 12).map((pkg) => (
                                        <span
                                            key={pkg.name}
                                            className="rounded-full border border-amber-500/30 bg-amber-500/10 px-2 py-0.5 font-mono text-[10.5px] text-amber-700 dark:text-amber-400"
                                            title={pkg.installed && pkg.latest ? `${pkg.installed} → ${pkg.latest}` : "a newer release exists"}
                                        >
                                            {pkg.name}
                                            {pkg.latest ? ` → ${pkg.latest}` : ""}
                                        </span>
                                    ))}
                                    {outdated.length > 12 && (
                                        <span className="text-[10.5px] text-muted-foreground">+{outdated.length - 12} more</span>
                                    )}
                                </div>
                            )}
                        </div>
                    </div>

                    {/* The vulnerability-scan notes — the honest skips. */}
                    {vulnNotes.length > 0 && (
                        <div className="flex flex-col gap-1 border-t border-border/60 px-5 py-3">
                            {vulnNotes.map((note) => (
                                <p key={note} className="flex items-start gap-1.5 text-[11px] leading-snug text-muted-foreground">
                                    <TriangleAlert className="mt-0.5 size-3 shrink-0 text-amber-500" aria-hidden="true"/>
                                    {note}
                                </p>
                            ))}
                        </div>
                    )}

                    {/* ── The LICENSES section — the informational fourth
                        pillar: a table (package | license | note), the
                        risk summary line and the DISCLAIMER. Additive
                        info by design — never part of the score blend. */}
                    <div className="flex flex-col gap-2 border-t border-border/60 px-5 py-4">
                        <span className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                            <Scale className="size-3.5 shrink-0 text-icon-info" aria-hidden="true"/>
                            Licenses — dependency compliance
                        </span>
                        {licenseLoading || !licenseRisk ? (
                            <div className="flex flex-col gap-1.5">
                                {Array.from({length: 3}, (_, i) => (
                                    <Skeleton key={i} className="h-6 w-full"/>
                                ))}
                            </div>
                        ) : (
                            <>
                                <p className="text-[11.5px] leading-snug" aria-live="polite">
                                    {licenseRisk.summary}
                                </p>
                                {licenseEntries != null && licenseEntries.length === 0 ? (
                                    <p className="text-[11.5px] leading-snug text-muted-foreground">
                                        No dependencies were scanned — see the notes below for the honest skips.
                                    </p>
                                ) : (
                                    <div className="max-h-56 overflow-y-auto rounded-md border">
                                        <Table>
                                            <TableHeader>
                                                <TableRow>
                                                    <TableHead className="h-8 text-xs">Package</TableHead>
                                                    <TableHead className="h-8 w-36 text-xs">License</TableHead>
                                                    <TableHead className="h-8 text-xs">Note</TableHead>
                                                </TableRow>
                                            </TableHeader>
                                            <TableBody>
                                                {(licenseEntries ?? []).map((entry) => {
                                                    const note = licenseNoteFor(entry);
                                                    const isHigh = note.startsWith("high-risk");
                                                    const isNotice = note.startsWith("copyleft family") || note.includes("verify manually");
                                                    return (
                                                        <TableRow key={`${entry.name}::${entry.license}`}>
                                                            <TableCell className="py-1.5 font-mono text-[11px]">{entry.name}</TableCell>
                                                            <TableCell
                                                                className={cn("py-1.5 font-mono text-[11px]", isHigh && "text-rose-600 dark:text-rose-400", isNotice && !isHigh && "text-amber-600 dark:text-amber-400")}
                                                                title={entry.license}
                                                            >
                                                                {entry.license}
                                                            </TableCell>
                                                            <TableCell
                                                                className={cn("py-1.5 text-[11px] text-muted-foreground", isHigh && "font-medium text-rose-600 dark:text-rose-400", isNotice && !isHigh && "text-amber-700 dark:text-amber-400")}
                                                                title={note}
                                                            >
                                                                {note}
                                                            </TableCell>
                                                        </TableRow>
                                                    );
                                                })}
                                            </TableBody>
                                        </Table>
                                    </div>
                                )}
                                {/* The summary line + the disclaimer, stated
                          clearly: the whole assessment is informational. */}
                                <p className="flex items-start gap-1.5 text-[11px] leading-snug text-muted-foreground">
                                    <TriangleAlert className="mt-0.5 size-3 shrink-0 text-amber-500" aria-hidden="true"/>
                                    Informational only, not legal advice — the scan reads installed package metadata
                                    (node_modules) and a built-in table of common PyPI licenses; AGPL/SSPL/EPL/MPL flag
                                    high, GPL/LGPL and unknown licenses flag notice. Consult the licenses themselves
                                    before distribution decisions.
                                </p>
                            </>
                        )}
                        {/* The license scan's honest skips (no package.json,
                          absent node_modules, no requirements.txt…). */}
                        {licenseNotes.length > 0 && (
                            <div className="flex flex-col gap-1">
                                {licenseNotes.map((note) => (
                                    <p key={note} className="flex items-start gap-1.5 text-[11px] leading-snug text-muted-foreground">
                                        <TriangleAlert className="mt-0.5 size-3 shrink-0 text-amber-500" aria-hidden="true"/>
                                        {note}
                                    </p>
                                ))}
                            </div>
                        )}
                    </div>

                    {/* The honest method note. */}
                    <p className="border-t border-border/60 bg-muted/20 px-5 py-3 text-[11px] leading-relaxed text-muted-foreground">
                        Method — all local: TODO density counts TODO/FIXME/XXX/HACK markers per 1000 lines
                        across the project&apos;s first {MAX_SCAN_FILES} scannable files; test coverage blends
                        test presence (test files vs source files) with the latest coverage run&apos;s covered
                        lines when one exists (run a file with Run ▸ Run with coverage… to measure it);
                        staleness is the selected environment&apos;s own outdated check; the Dependencies
                        pillar blends staleness with the audit advisories (pip-audit + npm audit --json,
                        severity-weighted: critical ×3, high ×2, moderate ×1, low ×0.5 — each weighted
                        advisory costs 15 points); the Licenses section reads installed package metadata
                        and a built-in PyPI table (informational, not in the score). The overall score
                        weights tests 35%, dependencies 25%, TODO 25%, staleness 15%.
                    </p>
                </div>
            </DialogContent>
        </Dialog>
    );
}
