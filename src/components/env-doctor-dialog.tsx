"use client";

/**
 * EnvDoctorDialog — the "Environment Doctor": a one-time health check
 * of the tools the IDE can drive (runtimes, formatters, language
 * servers), reported as a score ring plus one row per probed check,
 * each with its detected version and an expandable, per-platform fix
 * table. The probes run through POST /api/env-doctor on THIS machine
 * — the doctor only reports and suggests commands; nothing is ever
 * installed without the user copying and running a command by choice.
 */

import * as React from "react";
import {AlertTriangle, CheckCircle2, ChevronDown, ChevronRight, Copy, RefreshCw, ShieldCheck, Stethoscope, XCircle} from "lucide-react";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Skeleton} from "@/components/ui/skeleton";
import {Table, TableBody, TableCell, TableHead, TableHeader, TableRow} from "@/components/ui/table";
import {useToast} from "@/hooks/use-toast";
import {ENV_DOCTOR_CHECKS, GradeEnvDoctorResults, type EnvDoctorCheck, type EnvDoctorResult} from "@/lib/env-doctor";

/** The three platforms every fix table renders — the check's fixCommands keys. */
const PLATFORMS: Array<{key: "windows" | "macos" | "linux"; label: string}> = [
  {key: "windows", label: "Windows"},
  {key: "macos", label: "macOS"},
  {key: "linux", label: "Linux"},
];

/** Clamp a score into the ring's 0..100 span. */
function clampScore(score: number): number {
  return Math.max(0, Math.min(100, score));
}

/** The ring's tone — emerald when healthy, amber when mixed, red when required tools miss. */
function scoreTone(score: number): string {
  if (score >= 80) {
    return "#10b981";
  }
  if (score >= 50) {
    return "#f59e0b";
  }
  return "#ef4444";
}

export function EnvDoctorDialog({open, onOpenChange}: {open: boolean; onOpenChange: (open: boolean) => void}) {
  const {toast} = useToast();
  const [results, setResults] = React.useState<EnvDoctorResult[] | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [expandedIds, setExpandedIds] = React.useState<ReadonlySet<string>>(() => new Set<string>());

  // The checks table, indexed by id — every result row joins its label, why sentence and fix commands here.
  const checkById = React.useMemo(() => {
    const map = new Map<string, EnvDoctorCheck>();
    for (const check of ENV_DOCTOR_CHECKS) {
      map.set(check.id, check);
    }
    return map;
  }, []);

  /** POST the doctor's local probe route and land the results (or an honest error). */
  const runCheck = React.useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await fetch("/api/env-doctor", {method: "POST"});
      const data = (await response.json()) as {ok?: boolean; results?: EnvDoctorResult[]};
      if (!response.ok || !data.ok || !Array.isArray(data.results)) {
        throw new Error("the probe route answered unexpectedly");
      }
      setResults(data.results);
      setExpandedIds(new Set<string>());
    } catch {
      setResults(null);
      setError("The environment check could not run — nothing was probed. Re-check in a moment.");
    } finally {
      setLoading(false);
    }
  }, []);

  // Probe whenever the dialog opens — and again on every Re-check press.
  React.useEffect(() => {
    if (open) {
      void runCheck();
    }
  }, [open, runCheck]);

  // The graded report — scores, the missing lists and the health flag all come from the lib.
  const report = React.useMemo(() => (results === null ? null : GradeEnvDoctorResults(results)), [results]);

  /** Copy one platform's fix command and confirm it with a toast. */
  const copyFix = async (command: string, platformLabel: string) => {
    try {
      await navigator.clipboard.writeText(command);
      toast({title: "Fix command copied", description: `${platformLabel}: ${command}`});
    } catch {
      toast({title: "Could not copy", description: command, variant: "destructive"});
    }
  };

  /** Expand or collapse one row's fix section. */
  const toggleExpanded = (id: string) => {
    setExpandedIds((previous) => {
      const next = new Set(previous);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(34rem,calc(100vw-2rem))] sm:max-w-[34rem]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Stethoscope className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
            Environment Doctor
          </DialogTitle>
          <DialogDescription>
            A one-time health check of the tools the IDE can drive. Everything is detected locally; nothing is
            installed without your action.
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          /* The skeleton — three shimmer rows while the local probes run. */
          <div role="status" aria-label="Checking your environment" className="flex flex-col gap-3">
            <Skeleton className="h-14 w-full rounded-lg"/>
            <Skeleton className="h-14 w-full rounded-lg"/>
            <Skeleton className="h-14 w-full rounded-lg"/>
          </div>
        ) : error !== null ? (
          /* The honest failure state — the Re-check button below is the way out. */
          <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-sm text-destructive">
            {error}
          </div>
        ) : report === null ? null : (
          <div className="grid gap-4">
            {/* The score ring + the single amber note for missing required tools. */}
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="flex flex-col items-center gap-1 self-center">
                <div className="relative grid size-20 place-items-center rounded-full bg-muted" role="img" aria-label={`Environment score ${report.score} out of 100`}>
                  <div aria-hidden="true" className="absolute inset-0 rounded-full" style={{background: `conic-gradient(${scoreTone(report.score)} ${Math.round(clampScore(report.score) * 3.6)}deg, transparent 0deg)`}}/>
                  <div className="relative grid size-16 place-items-center rounded-full bg-background">
                    <span className="text-2xl font-semibold leading-none tabular-nums">{report.score}</span>
                  </div>
                </div>
                <p className="text-xs text-muted-foreground">environment score</p>
              </div>
              {report.missingRequired.length > 0 && (
                <div className="flex items-start gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-amber-700 sm:flex-1 dark:text-amber-400">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true"/>
                  <p>These required tools are missing — the affected features are listed per row.</p>
                </div>
              )}
            </div>

            {/* One row per probed check, joined with the checks table by id. */}
            <div className="flex max-h-[45vh] flex-col gap-2 overflow-y-auto pr-1">
              {report.results.map((result) => {
                const check = checkById.get(result.id) ?? null;
                const optional = check !== null && check.optional;
                const Icon = result.ok ? CheckCircle2 : optional ? AlertTriangle : XCircle;
                const iconTone = result.ok ? "text-emerald-600 dark:text-emerald-400" : optional ? "text-amber-600 dark:text-amber-400" : "text-red-600 dark:text-red-400";
                const detail = result.ok ? (result.version || "detected") : (result.error || "not detected");
                const isOpen = expandedIds.has(result.id);
                return (
                  <div key={result.id} className="rounded-lg border bg-muted/20 p-3">
                    <div className="flex items-start gap-2.5">
                      <Icon className={`mt-0.5 size-4 shrink-0 ${iconTone}`} aria-hidden="true"/>
                      <div className="min-w-0 flex-1">
                        <p className="text-sm font-medium">{check !== null ? check.label : result.id}</p>
                        {result.ok ? (
                          <code className="mt-1 block truncate rounded bg-muted/60 px-1.5 py-0.5 text-[10.5px]">{detail}</code>
                        ) : (
                          <p className="mt-1 text-xs text-red-700 dark:text-red-400">{detail}</p>
                        )}
                      </div>
                      {check !== null && (
                        <Button type="button" variant="ghost" size="icon" aria-expanded={isOpen} aria-controls={`env-doctor-fix-${result.id}`} onClick={() => toggleExpanded(result.id)}>
                          {isOpen ? <ChevronDown className="size-4" aria-hidden="true"/> : <ChevronRight className="size-4" aria-hidden="true"/>}
                          <span className="sr-only">{isOpen ? `Hide the fix for ${check.label}` : `Show the fix for ${check.label}`}</span>
                        </Button>
                      )}
                    </div>
                    {isOpen && check !== null && (
                      <div id={`env-doctor-fix-${result.id}`} className="mt-3 grid gap-2.5 rounded-lg bg-muted/40 p-3">
                        <p className="text-xs leading-relaxed text-muted-foreground">{check.why}</p>
                        {check.commandHint && (
                          <p className="text-[10.5px] text-muted-foreground">
                            Detected locally via <code className="rounded bg-muted/60 px-1 py-0.5 text-[10.5px]">{check.commandHint}</code>.
                          </p>
                        )}
                        <Table>
                          <TableHeader>
                            <TableRow>
                              <TableHead className="h-8 text-xs font-medium">Platform</TableHead>
                              <TableHead className="h-8 text-xs font-medium">Command to run</TableHead>
                              <TableHead className="sr-only h-8">Copy</TableHead>
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {PLATFORMS.map((platform) => (
                              <TableRow key={platform.key}>
                                <TableCell className="py-1.5 text-xs font-medium">{platform.label}</TableCell>
                                <TableCell className="max-w-48 py-1.5">
                                  <code className="block truncate rounded bg-muted/70 px-1.5 py-0.5 text-[10.5px]" title={check.fixCommands[platform.key]}>{check.fixCommands[platform.key]}</code>
                                </TableCell>
                                <TableCell className="py-1.5 text-right">
                                  <Button type="button" variant="outline" size="sm" className="h-7 gap-1 px-2" onClick={() => void copyFix(check.fixCommands[platform.key], platform.label)}>
                                    <Copy className="size-3" aria-hidden="true"/>
                                    <span className="sr-only">Copy the {platform.label} fix command</span>
                                  </Button>
                                </TableCell>
                              </TableRow>
                            ))}
                          </TableBody>
                        </Table>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="flex flex-col gap-3 border-t pt-3 sm:flex-row sm:items-center sm:justify-between">
          <p className="flex items-start gap-1.5 text-xs leading-relaxed text-muted-foreground sm:max-w-[24rem]">
            <ShieldCheck className="mt-0.5 size-3.5 shrink-0" aria-hidden="true"/>
            The doctor never modifies your system — it only reports and suggests commands you choose to run.
          </p>
          <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={() => void runCheck()} disabled={loading}>
            <RefreshCw className={`size-3.5 ${loading ? "animate-spin" : ""}`} aria-hidden="true"/>
            Re-check
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
