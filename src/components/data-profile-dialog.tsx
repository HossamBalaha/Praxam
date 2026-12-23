"use client";

import * as React from "react";
import {AlertTriangle, BarChart3, FileText, Hash, Type} from "lucide-react";
import {
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
} from "@/components/ui/dialog";
import {cn} from "@/lib/utils";
import {
    formatProfileNumber,
    parseCsvRows,
    profileColumns,
    type ColumnProfile,
} from "@/lib/data-profiler";

/**
 * DataProfileDialog — the IN-IDE DATA PROFILER: point it at any CSV
 * (or any table passed in as rows) and get an instant column-profile
 * CARD DECK docked beside the editor: every column's inferred kind,
 * missing/unique counts, the numeric five-number summary + outliers
 * (IQR), an 8-bucket distribution histogram, and the top values.
 *
 * The dialog works two ways: the page can hand in the rows of the
 * data file the user is looking at (initialRows), or the user drops /
 * picks / pastes a CSV right in the dialog — the profiler is always
 * one gesture away.
 */

/** The kind badge per profile kind. */
const KIND_META: Record<ColumnProfile["kind"], {icon: typeof Hash; label: string; cls: string}> = {
    numeric: {icon: Hash, label: "numeric", cls: "text-icon-info dark:text-icon-info border-icon-info/30 bg-icon-info/10"},
    text: {icon: Type, label: "text", cls: "text-violet-600 dark:text-violet-400 border-violet-500/30 bg-violet-500/10"},
    boolean: {icon: BarChart3, label: "boolean", cls: "text-amber-600 dark:text-amber-400 border-amber-500/30 bg-amber-500/10"},
    mixed: {icon: AlertTriangle, label: "mixed", cls: "text-rose-600 dark:text-rose-400 border-rose-500/30 bg-rose-500/10"},
};

export function DataProfileDialog({
    open,
    onOpenChange,
    initialRows,
    fileName,
    folderSlug,
    fileSlug,
}: {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    /** The table to profile (rows[0] = header) — the page passes the
     *  data file's rows when one is open. */
    initialRows?: string[][] | null;
    /** The data file's name (the deck's caption). */
    fileName?: string | null;
    /** The open file's folder slug (fetches the CSV text itself when
     *  rows were not handed in). */
    folderSlug?: string | null;
    /** The open file's slug. */
    fileSlug?: string | null;
}) {
    // The rows being profiled (from props, or loaded locally).
    const [rows, setRows] = React.useState<string[][] | null>(null);
    const [source, setSource] = React.useState<string>("");
    const [name, setName] = React.useState<string | null>(null);
    const [fetching, setFetching] = React.useState(false);
    const fileRef = React.useRef<HTMLInputElement | null>(null);

    // Seed from props on every open; when a CSV/TSV file is open, fetch
    // its text and profile it (the "point at any CSV" gesture).
    React.useEffect(() => {
        if (!open) return;
        setSource("");
        setName(fileName ?? null);
        if (initialRows && initialRows.length > 0) {
            setRows(initialRows);
            return;
        }
        if (folderSlug && fileSlug && fileName && /\.(csv|tsv|txt)$/i.test(fileName)) {
            setRows(null);
            setFetching(true);
            void (async () => {
                try {
                    const res = await fetch(
                        `/api/file?folder=${encodeURIComponent(folderSlug)}&file=${encodeURIComponent(fileSlug)}`
                    );
                    if (res.ok) {
                        const text = await res.text();
                        setRows(parseCsvRows(text));
                        setName(fileName);
                    }
                } catch {
                    /* unreadable — the drop/paste surface stays available */
                } finally {
                    setFetching(false);
                }
            })();
            return;
        }
        setRows(null);
    }, [open, initialRows, fileName, folderSlug, fileSlug]);

    // Profile on every rows change (the whole math is the lib's).
    const profiles = React.useMemo(() => (rows ? profileColumns(rows) : []), [rows]);

    // Load a local CSV (drop or pick).
    const loadCsv = async (text: string, label: string) => {
        setRows(parseCsvRows(text));
        setName(label);
        setSource("");
    };
    const onDrop = async (e: React.DragEvent) => {
        e.preventDefault();
        const file = e.dataTransfer.files?.[0];
        if (!file) return;
        await loadCsv(await file.text(), file.name);
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[88vh] w-[min(60rem,96vw)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(60rem,96vw)]">
                <DialogHeader className="border-b border-border/60 px-5 py-4">
                    <DialogTitle className="flex items-center gap-2 text-base">
                        <BarChart3 className="size-4.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                        Data profiler
                    </DialogTitle>
                    <DialogDescription className="text-[12.5px]">
                        {name
                            ? `The column-profile deck for ${name} — ${profiles.length} columns, ${Math.max(0, (rows?.length ?? 1) - 1)} rows.`
                            : "Drop a CSV, pick a file, or paste tabular text — every column gets an instant profile card: types, nulls, distributions, outliers."}
                    </DialogDescription>
                </DialogHeader>

                <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
                    {fetching && <p className="text-[12.5px] text-muted-foreground">Reading {name}…</p>}
                    {rows && profiles.length > 0 ? (
                        /* ── The profile card deck. ─────────────────── */
                        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3" role="list" aria-label="The column profile cards">
                            {profiles.map((profile) => {
                                const meta = KIND_META[profile.kind];
                                return (
                                    <article key={profile.index} role="listitem" className="flex flex-col gap-2 rounded-xl border border-border/60 bg-card p-3.5">
                                        <div className="flex items-center gap-2">
                                            <span className="truncate font-mono text-[12.5px] font-semibold">{profile.header}</span>
                                            <span className={cn("ml-auto inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-medium", meta.cls)}>
                                                <meta.icon className="size-3" aria-hidden="true"/>
                                                {meta.label}
                                            </span>
                                        </div>
                                        {/* The count strip. */}
                                        <div className="flex flex-wrap gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                                            <span>{profile.count} rows</span>
                                            <span>·</span>
                                            <span className={profile.missing > 0 ? "text-rose-600 dark:text-rose-400" : undefined}>
                                                {profile.missing} missing
                                            </span>
                                            <span>·</span>
                                            <span>{profile.unique} unique</span>
                                        </div>
                                        {/* The numeric summary. */}
                                        {profile.numeric && (
                                            <>
                                                <div className="grid grid-cols-3 gap-x-2 gap-y-1 rounded-lg border border-border/50 bg-muted/20 p-2 text-center">
                                                    {[
                                                            ["min", profile.numeric.min],
                                                            ["median", profile.numeric.median],
                                                            ["max", profile.numeric.max],
                                                            ["p25", profile.numeric.p25],
                                                            ["p75", profile.numeric.p75],
                                                            ["std", profile.numeric.std],
                                                            ["mean", profile.numeric.mean],
                                                            ["IQR", profile.numeric.p75 - profile.numeric.p25],
                                                        ].map(([label, value]) => (
                                                            <span key={String(label)} className="flex flex-col">
                                                                <span className="text-[9.5px] uppercase tracking-wide text-muted-foreground">{label}</span>
                                                                <span className="font-mono text-[11px] tabular-nums">{formatProfileNumber(value as number)}</span>
                                                            </span>
                                                        ))}
                                                </div>
                                                {/* The distribution histogram (8 buckets). */}
                                                <div className="flex h-12 items-end gap-0.5" role="img" aria-label={`The distribution histogram of ${profile.header}`}>
                                                    {profile.numeric.histogram.map((bucket) => {
                                                        const peak = Math.max(1, ...profile.numeric!.histogram.map((b) => b.count));
                                                        return (
                                                            <span
                                                                key={bucket.bucket}
                                                                className="flex-1 rounded-t-sm bg-emerald-500/70"
                                                                style={{height: `${Math.max(3, (bucket.count / peak) * 100)}%`}}
                                                                title={`Bucket ${bucket.bucket}: ${bucket.count} values`}
                                                            />
                                                        );
                                                    })}
                                                </div>
                                                {profile.numeric.outliers > 0 && (
                                                    <span className="inline-flex items-center gap-1 text-[11px] text-amber-600 dark:text-amber-400">
                                                        <AlertTriangle className="size-3" aria-hidden="true"/>
                                                        {profile.numeric.outliers} outlier{profile.numeric.outliers === 1 ? "" : "s"} (IQR fences)
                                                    </span>
                                                )}
                                            </>
                                        )}
                                        {/* The top values (text + boolean). */}
                                        {profile.topValues.length > 0 && (
                                            <div className="flex flex-wrap gap-1">
                                                {profile.topValues.map((tv) => (
                                                    <span key={tv.value} className="rounded-full border border-border/60 bg-muted/30 px-2 py-0.5 font-mono text-[10px] text-muted-foreground" title={`${tv.count} rows`}>
                                                        {tv.value.length > 18 ? `${tv.value.slice(0, 17)}…` : tv.value} ×{tv.count}
                                                    </span>
                                                ))}
                                            </div>
                                        )}
                                    </article>
                                );
                            })}
                        </div>
                    ) : (
                        /* ── The drop / pick / paste surface. ───────── */
                        <div
                            onDragOver={(e) => e.preventDefault()}
                            onDrop={(e) => void onDrop(e)}
                            className="flex min-h-56 flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-border/60 p-6 text-center"
                        >
                            <FileText className="size-6 text-muted-foreground" aria-hidden="true"/>
                            <p className="text-[13px] font-medium">Drop a CSV here, pick a file, or paste tabular text</p>
                            <p className="max-w-md text-[12px] leading-relaxed text-muted-foreground">
                                Open a data file in the IDE and the profiler reads its table automatically;
                                anything else lands here — the deck profiles it locally, row by row.
                            </p>
                            <div className="flex flex-wrap items-center justify-center gap-2">
                                <button
                                    type="button"
                                    onClick={() => fileRef.current?.click()}
                                    className="rounded-lg border border-border px-3 py-1.5 text-[12px] font-medium transition-colors hover:bg-accent"
                                >
                                    Pick a CSV
                                </button>
                                <input
                                    ref={fileRef}
                                    type="file"
                                    accept=".csv,.tsv,.txt,text/csv"
                                    className="hidden"
                                    onChange={async (e) => {
                                        const f = e.target.files?.[0];
                                        if (f) await loadCsv(await f.text(), f.name);
                                        e.target.value = "";
                                    }}
                                />
                            </div>
                            <textarea
                                value={source}
                                onChange={(e) => setSource(e.target.value)}
                                placeholder={"Paste CSV text — the first row is the header…\ndarts,estimate\n100,3.12\n1000,3.128"}
                                aria-label="Paste CSV text to profile"
                                className="min-h-24 w-full max-w-lg rounded-lg border border-border bg-background p-2.5 font-mono text-[11.5px] outline-none focus:border-emerald-500/60"
                            />
                            <button
                                type="button"
                                disabled={source.trim().length === 0}
                                onClick={() => void loadCsv(source, "pasted text")}
                                className="rounded-lg bg-emerald-600 px-3 py-1.5 text-[12px] font-semibold text-white transition-colors hover:bg-emerald-700 disabled:opacity-50"
                            >
                                Profile the pasted text
                            </button>
                        </div>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
