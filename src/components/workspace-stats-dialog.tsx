"use client";

/**
 * WorkspaceStatsDialog — the privacy-first telemetry dashboard: the
 * local-only counters the workspace-stats collector keeps, humanized
 * into a four-stat row, a top-languages bar list and the activity
 * dates. Everything renders from THIS browser's localStorage; the
 * only actions are an offline JSON export and a confirm-gated reset
 * — no history is kept, nothing phones home.
 */

import * as React from "react";
import {Download, Gauge, Trash2} from "lucide-react";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Skeleton} from "@/components/ui/skeleton";
import {useToast} from "@/hooks/use-toast";
import {STORAGE_PREFIX} from "@/lib/config";
import {LoadWorkspaceStats, RenderStatsHumanized, SaveWorkspaceStats, type WorkspaceStats} from "@/components/workspace-stats-collector";

export function WorkspaceStatsDialog({open, onOpenChange}: {open: boolean; onOpenChange: (open: boolean) => void}) {
  const {toast} = useToast();
  const [stats, setStats] = React.useState<WorkspaceStats | null>(null);

  // Read the record whenever the dialog opens — in an effect, so the
  // server-rendered shell and the hydrated numbers never disagree.
  React.useEffect(() => {
    if (open) {
      setStats(LoadWorkspaceStats());
    }
  }, [open]);

  // The humanized view of the loaded record — pure, recomputed per render.
  const human = stats === null ? null : RenderStatsHumanized(stats);
  // The four headline counters, in display order.
  const statCells = stats === null ? [] : [
    {label: "Files touched", value: stats.filesTouched},
    {label: "Lines written", value: stats.linesWritten},
    {label: "Runs started", value: stats.runsStarted},
    {label: "AI interactions", value: stats.aiInteractions},
  ];

  /** Download the raw record as a JSON file — a plain, offline save. */
  const exportStats = () => {
    if (stats === null) {
      return;
    }
    const fileName = `${STORAGE_PREFIX}-workspace-stats.json`;
    try {
      const blob = new Blob([JSON.stringify(stats, null, 2)], {type: "application/json"});
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      URL.revokeObjectURL(url);
      toast({title: "Stats exported", description: `Saved ${fileName}.`});
    } catch {
      toast({title: "Export failed", description: "The JSON file could not be created.", variant: "destructive"});
    }
  };

  /** Reset every counter to zero — behind a confirm gate, then re-read so the view reflects it. */
  const clearStats = () => {
    if (stats === null) {
      return;
    }
    if (!window.confirm("Clear all local workspace stats? The counters reset to zero — this cannot be undone.")) {
      return;
    }
    SaveWorkspaceStats({languagesUsed: {}, filesTouched: 0, linesWritten: 0, runsStarted: 0, aiInteractions: 0, lastActiveAt: 0, firstSeenAt: 0});
    setStats(LoadWorkspaceStats());
    toast({title: "Stats cleared", description: "The local counters are back to zero."});
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(30rem,calc(100vw-2rem))] sm:max-w-[30rem]">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Gauge className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
            Workspace Stats
          </DialogTitle>
          <DialogDescription>
            A local-only dashboard — counts live in this browser's storage and never leave the device.
          </DialogDescription>
        </DialogHeader>

        {stats === null || human === null ? (
          /* The skeleton — the read happens in the open effect, one frame earlier. */
          <div role="status" aria-label="Loading the workspace stats" className="flex flex-col gap-3">
            <Skeleton className="h-24 w-full rounded-lg"/>
            <Skeleton className="h-12 w-full rounded-lg"/>
            <Skeleton className="h-32 w-full rounded-lg"/>
          </div>
        ) : (
          <div className="grid gap-4">
            {/* The 4-stat row — the headline counters. */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {statCells.map((cell) => (
                <div key={cell.label} className="rounded-lg border bg-muted/20 p-3 text-center">
                  <p className="text-2xl font-semibold tabular-nums">{cell.value.toLocaleString()}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{cell.label}</p>
                </div>
              ))}
            </div>

            {/* Top languages — a pure-CSS bar list, share-proportional and emerald. */}
            <div className="rounded-lg border bg-muted/20 p-3">
              <p className="mb-2.5 text-sm font-medium">Top languages</p>
              {human.topLanguages.length === 0 ? (
                <p className="text-xs text-muted-foreground">No languages recorded yet — counts appear as you open and run files.</p>
              ) : (
                <ul className="grid gap-2.5">
                  {human.topLanguages.map((entry) => (
                    <li key={entry.language} className="flex items-center gap-3">
                      <span className="w-20 shrink-0 truncate text-xs font-medium" title={entry.language}>{entry.language}</span>
                      <div className="h-2.5 flex-1 overflow-hidden rounded-full bg-muted" role="presentation">
                        <div className="h-full rounded-full bg-gradient-to-r from-emerald-600 to-emerald-400" style={{width: `${entry.share}%`}}/>
                      </div>
                      <span className="w-8 shrink-0 text-right text-xs tabular-nums text-muted-foreground">{entry.count}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            {/* Activity — the days since the record's birth and the last touch. */}
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 rounded-lg border bg-muted/20 p-3">
              <p className="text-xs text-muted-foreground">
                <span className="font-semibold tabular-nums text-foreground">{human.activeDays.toLocaleString()}</span>{" "}
                active {human.activeDays === 1 ? "day" : "days"}
              </p>
              <p className="text-xs text-muted-foreground">
                Last active:{" "}
                <span className="font-medium text-foreground">{stats.lastActiveAt > 0 ? new Date(stats.lastActiveAt).toLocaleDateString() : "Not yet"}</span>
              </p>
            </div>
          </div>
        )}

        {/* The action row — an offline export and a confirm-gated reset, both local-only. */}
        <div className="flex flex-col gap-2 border-t pt-3 sm:flex-row sm:justify-end">
          <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={exportStats}>
            <Download className="size-3.5" aria-hidden="true"/>
            Export as JSON
          </Button>
          <Button type="button" variant="outline" size="sm" className="gap-1.5" onClick={clearStats}>
            <Trash2 className="size-3.5 text-red-500" aria-hidden="true"/>
            Clear stats
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
