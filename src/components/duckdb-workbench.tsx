"use client";

import * as React from "react";
import {
    Copy,
    Database,
    Download,
    FileDown,
    FileSearch,
    History,
    Lightbulb,
    Loader2,
    PackageX,
    PenLine,
    Play,
    Rows3,
    Timer,
    Trash2,
    Wand2,
    X,
} from "lucide-react";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Badge} from "@/components/ui/badge";
import {Skeleton} from "@/components/ui/skeleton";
import {Textarea} from "@/components/ui/textarea";
import {Popover, PopoverContent, PopoverTrigger} from "@/components/ui/popover";
import {DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,} from "@/components/ui/dropdown-menu";
import {useToast} from "@/hooks/use-toast";
import {cn} from "@/lib/utils";
import {STORAGE_PREFIX} from "@/lib/config";
import {configuredInterpreter, interpreterQuery} from "@/lib/settings";
import {PipInstallButton} from "@/components/pip-install-button";
import {Nl2sqlQuestionRow} from "@/components/nl2sql-question-row";
import {
    buildWriteVerdict,
    detectWriteStatement,
    type WriteStatementVerdict,
} from "@/lib/sql-write-sandbox";

/**
 * the DuckDB SQL workbench — schema chips + SQL editor + read-only
 * results grid over /api/duckdb-query, for analytical files
 * (.parquet / .csv / .feather). Mirrors the SQLite workbench layout:
 * header (icon + file + engine badge), editor with Run (Ctrl/Cmd+Enter),
 * results table (zebra, mono cells, sticky header, horizontal scroll),
 * and a query history in localStorage.
 */

interface DuckDBWorkbenchProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    folderSlug: string;
    fileSlug: string;
    fileName: string;
    /** — fired when the user picks a file from the no-file
     * picker card, so the PARENT can retarget its own state (the
     * workbench also applies the pick internally). */
    onPickFile?: (folderSlug: string, fileSlug: string, fileName: string) => void;
}

interface SchemaColumn {
    name: string;
    type: string;
    sample: string;
}

interface SchemaInfo {
    table: string;
    columns: SchemaColumn[];
    rowCountApprox: number | null;
}

interface QueryResult {
    columns: string[];
    rows: unknown[][];
    totalNoticed?: number;
    truncated?: boolean;
    elapsedMs?: number;
}

/** Failure payload — `missing` marks the duckdb-not-installed case. */
interface RunFailure {
    error: string;
    missing?: string;
    hint?: string;
}

/** localStorage history of the last 8 queries (newest first). */
const HISTORY_KEY = `${STORAGE_PREFIX}.duckdb.history`;
const HISTORY_MAX = 8;

function loadHistory(): string[] {
    try {
        const raw = window.localStorage.getItem(HISTORY_KEY);
        return raw ? (JSON.parse(raw) as string[]).slice(0, HISTORY_MAX) : [];
    } catch {
        return [];
    }
}

function saveHistory(queries: string[]): void {
    try {
        window.localStorage.setItem(HISTORY_KEY, JSON.stringify(queries.slice(0, HISTORY_MAX)));
    } catch {
        /* quota — ignore */
    }
}

/** Mirrors the server's safe_name() so the default query can be seeded
 *  before the schema round-trip completes (ASCII-only guess; corrected
 *  from the GET response once it lands). */
function guessTableName(fileName: string): string {
    const stem = fileName.replace(/\.[^.]+$/, "");
    const cleaned = stem.replace(/[^0-9A-Za-z]/g, "_");
    if (!cleaned) return "t";
    if (/[0-9]/.test(cleaned[0])) return `t_${cleaned}`;
    return cleaned;
}

// ─── analytical-file picker  ──────────────────────────────

/** One pickable analytical file discovered in the project. */
export interface AnalyticalFileTarget {
    folderName: string;
    folderSlug: string;
    fileName: string;
    fileSlug: string;
    size: number;
}

/** The extensions the DuckDB workbench can query. */
const ANALYTICAL_EXTS = /\.(parquet|csv|feather)$/i;

/** Collect every analytical file (.parquet / .csv / .feather) of a
 * project listing (the /api/folders shape — `files` carries every
 * file with its slug, `dataFiles` the data-extension subset),
 * biggest-first so the most substantial tables lead the picker.
 * Pure + exported for the unit tests; malformed rows are skipped,
 * never thrown. */
export function collectAnalyticalFiles(
    folders: ReadonlyArray<{
        name?: unknown;
        slug?: unknown;
        files?: ReadonlyArray<{name?: unknown; slug?: unknown; size?: unknown}>;
        dataFiles?: ReadonlyArray<{name?: unknown; slug?: unknown; size?: unknown}>;
    }>
): AnalyticalFileTarget[] {
    const out: AnalyticalFileTarget[] = [];
    const seen = new Set<string>();
    for (const folder of folders ?? []) {
        if (!folder || typeof folder !== "object") continue;
        const folderName = typeof folder.name === "string" ? folder.name : "";
        const folderSlug = typeof folder.slug === "string" ? folder.slug : "";
        if (!folderSlug) continue;
        // Union of both listings — `files` and `dataFiles` overlap for
        // top-level data files, so the seen-set dedupes by slug.
        const rows = [...(folder.files ?? []), ...(folder.dataFiles ?? [])];
        for (const file of rows) {
            if (!file || typeof file !== "object") continue;
            const fileName = typeof file.name === "string" ? file.name : "";
            const fileSlug = typeof file.slug === "string" ? file.slug : "";
            if (!fileName || !fileSlug || !ANALYTICAL_EXTS.test(fileName)) continue;
            const key = `${folderSlug}/${fileSlug}`;
            if (seen.has(key)) continue;
            seen.add(key);
            out.push({
                folderName,
                folderSlug,
                fileName,
                fileSlug,
                size: typeof file.size === "number" && Number.isFinite(file.size) ? file.size : 0,
            });
        }
    }
    out.sort((a, b) => b.size - a.size);
    return out;
}

/** Human byte size for the picker rows. */
function formatBytes(bytes: number): string {
    if (!Number.isFinite(bytes) || bytes <= 0) return "—";
    if (bytes >= 1_048_576) return `${(bytes / 1_048_576).toFixed(1)} MB`;
    if (bytes >= 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${bytes} B`;
}

// ─── naive SQL formatter (pure, in-file) ─────────────────────────────

/** Words uppercased as whole words (clause starters included so the
 *  lowercase input also feeds the newline pass below). */
const KEYWORD_SET = new Set([
    "SELECT", "DISTINCT", "AS", "AND", "OR", "NOT", "NULL", "IS", "IN", "LIKE",
    "BETWEEN", "CASE", "WHEN", "THEN", "ELSE", "END", "BY", "ON", "WITH",
    "COUNT", "SUM", "AVG", "MIN", "MAX", "OVER", "ASC", "DESC", "USING",
    "FROM", "WHERE", "GROUP", "HAVING", "ORDER", "LIMIT", "OFFSET", "UNION",
    "ALL", "FULL", "OUTER", "LEFT", "RIGHT", "INNER", "CROSS", "JOIN",
]);
/** Clause starters that get a newline before them. */
const CLAUSE_RE = /\b(FROM|WHERE|GROUP BY|HAVING|ORDER BY|LIMIT|OFFSET|UNION ALL|UNION|FULL OUTER JOIN|FULL JOIN|LEFT JOIN|RIGHT JOIN|INNER JOIN|CROSS JOIN|JOIN)\b/g;

/** Naive keyword-uppercase + clause-newline formatter. No real parser —
 *  quoted literals are masked first so their contents are never
 *  rewritten. Good enough for readability, never a full pretty-printer. */
function formatSql(input: string): string {
    if (!input.trim()) return input;
    const quoted: string[] = [];
    let text = input.replace(/'(?:[^']|'')*'|"(?:[^"]|"")*"/g, (m) => {
        quoted.push(m);
        return `\u0000${quoted.length - 1}\u0000`;
    });
    text = text.replace(/\s+/g, " ").trim();
    // uppercase whole words that are keywords
    text = text.replace(/[A-Za-z_]+/g, (word) => {
        const up = word.toUpperCase();
        return KEYWORD_SET.has(up) ? up : word;
    });
    // newline before major clauses (the leading one is trimmed below)
    text = text.replace(CLAUSE_RE, (m) => `\n${m}`);
    text = text.replace(/^\n+/, "");
    // restore the masked literals verbatim
    return text.replace(/\u0000(\d+)\u0000/g, (m, i) => quoted[Number(i)] ?? m);
}

// ─── export helpers (pure, in-file) ─────────────────────────────────

function csvQuote(v: unknown): string {
    if (v === null || v === undefined) return "";
    const s = String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function toCsv(columns: string[], rows: unknown[][]): string {
    return [columns.map(csvQuote).join(","), ...rows.map((r) => r.map(csvQuote).join(","))].join("\n");
}

function toJsonObjectArray(columns: string[], rows: unknown[][]): string {
    const objects = rows.map((r) => Object.fromEntries(columns.map((c, i) => [c, r[i]])));
    return JSON.stringify(objects, null, 2);
}

function downloadTextBlob(fileName: string, text: string, mime: string): void {
    const blob = new Blob([text], {type: mime});
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    URL.revokeObjectURL(url);
}

export function DuckDBWorkbench({open, onOpenChange, folderSlug, fileSlug, fileName, onPickFile}: DuckDBWorkbenchProps) {
    const {toast} = useToast();
    const [schema, setSchema] = React.useState<SchemaInfo | null>(null);
    const [schemaError, setSchemaError] = React.useState<string | null>(null);
    const [schemaMissing, setSchemaMissing] = React.useState(false);
    const [sql, setSql] = React.useState("");
    const [result, setResult] = React.useState<QueryResult | null>(null);
    const [failure, setFailure] = React.useState<RunFailure | null>(null);
    const [busy, setBusy] = React.useState(false);
    const [history, setHistory] = React.useState<string[]>([]);
    /** The NL→SQL row's explanation hint (dismissible; cleared on a
     *  target switch + whenever a new question replaces the editor). */
    const [nlHint, setNlHint] = React.useState<string | null>(null);
    /** The write-sandbox review card — a model-produced INSERT /
     *  UPDATE / DELETE lands HERE instead of the editor, with the
     *  dry-run validation verdict (never executed by this app). */
    const [writeReview, setWriteReview] = React.useState<{ sql: string; verdict: WriteStatementVerdict } | null>(null);
    /** the default query injected after the schema loads — replaced on a
     *  file switch unless the user typed something of their own. */
    const defaultSqlRef = React.useRef("");

    // ── no-file picker state ────────────────────────────────
    /** The file picked INSIDE the picker card — overrides the prop
     * target for this open cycle (the workbench is self-sufficient
     * even when the parent has no analytical file active). */
    const [picked, setPicked] = React.useState<AnalyticalFileTarget | null>(null);
    /** The project listing scan behind the picker card. */
    const [pickerTargets, setPickerTargets] = React.useState<AnalyticalFileTarget[] | null>(null);
    const [pickerError, setPickerError] = React.useState<string | null>(null);

    /** — bumps to re-run the schema fetch after the missing
     * duckdb package is installed from the missing-package card (the
     * install button sits next to the copy command; a successful pip
     * install clears the card and reloads the schema chips without
     * reopening the dialog). */
    const [schemaNonce, setSchemaNonce] = React.useState(0);

    // Effective target — the prop pair while one is active, else the
    // internally picked one. With NO target the workbench shows the
    // picker card instead of firing a doomed schema request.
    const effFolderSlug = picked ? picked.folderSlug : folderSlug;
    const effFileSlug = picked ? picked.fileSlug : fileSlug;
    const effFileName = picked ? picked.fileName : fileName;
    const hasTarget = Boolean(effFolderSlug && effFileSlug);

    React.useEffect(() => {
        if (open) setHistory(loadHistory());
    }, [open]);

    // Reset the internal pick + the picker scan whenever the dialog
    // fully closes, so the next open re-evaluates from the props.
    React.useEffect(() => {
        if (!open) {
            setPicked(null);
            setPickerTargets(null);
            setPickerError(null);
        }
    }, [open]);

    // The picker card's project scan — runs when the dialog opens
    // WITHOUT a target (and after a picker reset). Skeleton rows hold
    // the list's shape while it streams in.
    React.useEffect(() => {
        if (!open || hasTarget || pickerTargets !== null) return;
        let cancelled = false;
        setPickerError(null);
        void (async () => {
            try {
                const res = await fetch("/api/folders");
                const json = (await res.json()) as {folders?: unknown};
                if (cancelled) return;
                if (!res.ok || !Array.isArray(json.folders)) {
                    setPickerError(`Could not scan the project (HTTP ${res.status}).`);
                    setPickerTargets([]);
                    return;
                }
                setPickerTargets(collectAnalyticalFiles(json.folders as Parameters<typeof collectAnalyticalFiles>[0]));
            } catch (err) {
                if (!cancelled) {
                    setPickerError((err as Error).message);
                    setPickerTargets([]);
                }
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [open, hasTarget, pickerTargets]);

    // Schema inference whenever the dialog opens for a new file —
    // ONLY with a target (the no-file path renders the picker
    // card and never fires the request, so the raw 400 text can no
    // longer surface).
    React.useEffect(() => {
        if (!open || !hasTarget) return;
        let cancelled = false;
        // Retire any in-flight query from the PREVIOUS target: bumping the
        // generation makes its late response drop itself (see runQuery), and
        // clearing busy hands the panel back to the user — the run belonged
        // to a file that is no longer open.
        runQueryGeneration.current++;
        setBusy(false);
        setSchema(null);
        setSchemaError(null);
        setSchemaMissing(false);
        setResult(null);
        setFailure(null);
        setNlHint(null);
        setWriteReview(null);
        defaultSqlRef.current = "";
        setSql("");
        void (async () => {
            try {
                const res = await fetch(
                    `/api/duckdb-query?folder=${encodeURIComponent(effFolderSlug)}&file=${encodeURIComponent(effFileSlug)}${interpreterQuery()}`
                );
                const json = await res.json();
                if (cancelled) return;
                if (!res.ok || json.ok !== true) {
                    if (json.missing) setSchemaMissing(true);
                    setSchemaError(json.error ?? json.hint ?? `HTTP ${res.status}`);
                    setSchema({table: guessTableName(effFileName), columns: [], rowCountApprox: null});
                } else {
                    const info: SchemaInfo = {
                        table: typeof json.table === "string" ? json.table : guessTableName(effFileName),
                        columns: Array.isArray(json.columns) ? (json.columns as SchemaColumn[]) : [],
                        rowCountApprox: typeof json.rowCountApprox === "number" ? json.rowCountApprox : null,
                    };
                    setSchema(info);
                    const d = `SELECT *\nFROM "${info.table}"\nLIMIT 100`;
                    defaultSqlRef.current = d;
                    setSql(d);
                }
            } catch (err) {
                if (!cancelled) setSchemaError((err as Error).message);
            }
        })();
        return () => {
            cancelled = true;
        };
    }, [open, hasTarget, effFolderSlug, effFileSlug, effFileName, schemaNonce]);

    /** — the missing-package cards' Install button finished: the
     * duckdb package now exists in the selected environment, so drop the
     * error surfaces and re-fire the schema inference (the nonce re-runs
     * the effect above with the same target). */
    const handleDuckdbInstalled = React.useCallback(() => {
        setSchemaMissing(false);
        setSchemaError(null);
        setFailure(null);
        setSchemaNonce((n) => n + 1);
    }, []);

    /** Schema summary for the NL→SQL prompt — the inferred table with its
     *  typed columns + approximate row count, exactly what the schema
     *  chips show. */
    const nl2sqlTables = React.useMemo(() => {
        if (!schema) return undefined;
        const cols = schema.columns.map((c) => `${c.name} ${c.type}`).join(", ");
        const rows =
            schema.rowCountApprox != null ? ` -- ~${schema.rowCountApprox.toLocaleString()} rows` : "";
        return `${schema.table}(${cols})${rows}`;
    }, [schema]);

    const runQueryGeneration = React.useRef(0);
    const runQuery = async (text?: string) => {
        const statement = (text ?? sql).trim();
        if (!statement || busy || !hasTarget) return;
        // GENERATION GUARD — a stale response from the previous target file
        // used to land after a switch and render under the new title. Each
        // query mints a generation (only AFTER the early-returns above, so a
        // rejected Run never invalidates an in-flight query), and every state
        // write below is gated on still being the current generation: the
        // schema-inference effect bumps the same counter on a target switch,
        // which retires whatever the old fetch brings back.
        const myGen = ++runQueryGeneration.current;
        setBusy(true);
        setFailure(null);
        setResult(null);
        try {
            const res = await fetch("/api/duckdb-query", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({
                    folder: effFolderSlug,
                    file: effFileSlug,
                    sql: statement,
                    interpreter: configuredInterpreter(),
                }),
            });
            const json = await res.json();
            // Stale response — a newer query or a target switch retired this
            // generation; landing its state would paint the previous file's
            // answer under the new target's title, so drop it wholesale.
            if (myGen !== runQueryGeneration.current) return;
            if (!res.ok || json.ok !== true) {
                setFailure({
                    error: json.error ?? json.hint ?? `HTTP ${res.status}`,
                    missing: json.missing,
                    hint: json.hint,
                });
            } else {
                setResult({
                    columns: (json.columns ?? []) as string[],
                    rows: (json.rows ?? []) as unknown[][],
                    totalNoticed: typeof json.totalNoticed === "number" ? json.totalNoticed : undefined,
                    truncated: json.truncated === true,
                    elapsedMs: typeof json.elapsedMs === "number" ? json.elapsedMs : undefined,
                });
                const next = [statement, ...history.filter((q) => q !== statement)].slice(0, HISTORY_MAX);
                setHistory(next);
                saveHistory(next);
            }
        } catch (err) {
            if (myGen === runQueryGeneration.current) {
                setFailure({error: (err as Error).message});
            }
        } finally {
            // Only the current generation may clear the shared busy flag — a
            // retired run clearing it would re-enable Run mid-query for the
            // newer one. A retired generation with no successor is cleared by
            // the reset effect that bumped the counter.
            if (myGen === runQueryGeneration.current) {
                setBusy(false);
            }
        }
    };

    const copyText = async (text: string, what: string) => {
        try {
            await navigator.clipboard.writeText(text);
            toast({title: `${what} copied`});
        } catch {
            toast({title: "Copy failed", description: "Clipboard is unavailable.", variant: "destructive"});
        }
    };

    /** 3 quick examples referencing the inferred table (post-schema). */
    const examples = React.useMemo(() => {
        const table = schema?.table;
        if (!table) return [] as Array<{ label: string; sql: string }>;
        const firstCol = schema.columns[0]?.name ? `"${schema.columns[0].name}"` : null;
        const list: Array<{ label: string; sql: string }> = [
            {label: "Preview rows", sql: `SELECT *\nFROM "${table}"\nLIMIT 100`},
            {label: "Row count", sql: `SELECT COUNT(*) AS row_count\nFROM "${table}"`},
        ];
        if (firstCol) {
            list.push({
                label: "Top values",
                sql: `SELECT ${firstCol}, COUNT(*) AS n\nFROM "${table}"\nGROUP BY ${firstCol}\nORDER BY n DESC\nLIMIT 20`,
            });
        }
        return list;
    }, [schema]);

    const csvBaseName = `${effFileName.replace(/\.[^.]+$/, "")}-query.csv`;

    // ── the no-file PICKER body — opened without an analytical
    // file (a .py active, or nothing open), the workbench explains what
    // it queries and lists every pickable file of the project instead
    // of firing a doomed schema request.
    if (!hasTarget) {
        return (
            <Dialog open={open} onOpenChange={onOpenChange}>
                <DialogContent className="sm:max-w-2xl max-h-[85vh] flex flex-col overflow-hidden gap-3">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2 flex-wrap">
                            <Database className="size-4 text-emerald-500"/>
                            DuckDB Workbench
                            <Badge className="text-[10px] gap-1" variant="secondary">
                                <Database className="size-3"/> DuckDB
                            </Badge>
                        </DialogTitle>
                        <DialogDescription>
                            Full analytical SQL (joins, window functions, CTEs) over
                            <span className="font-medium"> .parquet</span>,
                            <span className="font-medium"> .csv</span> and
                            <span className="font-medium"> .feather</span> files.
                        </DialogDescription>
                    </DialogHeader>

                    <div
                        className="flex-1 min-h-0 overflow-y-auto pr-1"
                        role="status"
                        aria-label="Analytical file picker"
                        data-testid="duckdb-picker"
                    >
                        <div className="rounded-lg border border-dashed p-4 space-y-3">
                            <div className="flex items-center gap-2">
                                <FileSearch className="size-4 text-emerald-500 shrink-0" aria-hidden/>
                                <p className="text-sm font-semibold">No analytical file selected</p>
                            </div>
                            <p className="text-xs text-muted-foreground">
                                Open a <code className="font-mono">.parquet</code> / <code
                                className="font-mono">.csv</code> / <code className="font-mono">.feather</code> file in
                                the explorer to auto-target it — or pick one from this project:
                            </p>

                            {pickerTargets === null && !pickerError && (
                                <div className="space-y-2" aria-label="Scanning the project for analytical files">
                                    <Skeleton className="h-10 w-full"/>
                                    <Skeleton className="h-10 w-5/6"/>
                                    <Skeleton className="h-10 w-4/6"/>
                                </div>
                            )}
                            {pickerError && (
                                <p className="text-xs text-red-600 dark:text-red-400" role="alert">{pickerError}</p>
                            )}
                            {pickerTargets !== null && pickerTargets.length === 0 && !pickerError && (
                                <p className="text-xs text-muted-foreground py-2">
                                    No analytical files in this project yet. Add a <code
                                    className="font-mono">.parquet</code>, <code className="font-mono">.csv</code> or
                                    <code className="font-mono">.feather</code> file (drag &amp; drop it onto the
                                    explorer, or File ▸ Import Files) and it will appear here.
                                </p>
                            )}
                            {pickerTargets !== null && pickerTargets.length > 0 && (
                                <ul className="space-y-1.5">
                                    {pickerTargets.map((t) => (
                                        <li key={`${t.folderSlug}/${t.fileSlug}`}>
                                            <button
                                                type="button"
                                                className="w-full text-left rounded-md border px-3 py-2 hover:border-emerald-500/50 hover:bg-emerald-500/5 transition-colors flex items-center gap-2"
                                                onClick={() => {
                                                    setPicked(t);
                                                    setPickerTargets(null);
                                                    onPickFile?.(t.folderSlug, t.fileSlug, t.fileName);
                                                }}
                                                title={`Query ${t.folderName}/${t.fileName} with DuckDB`}
                                            >
                                                <Database className="size-3.5 text-emerald-500 shrink-0" aria-hidden/>
                                                <span className="flex-1 min-w-0">
                                                    <span className="block text-xs font-medium break-all">{t.fileName}</span>
                                                    <span className="block text-[10px] text-muted-foreground break-all">{t.folderName}</span>
                                                </span>
                                                <Badge variant="outline"
                                                       className="text-[10px] shrink-0">{formatBytes(t.size)}</Badge>
                                            </button>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                    </div>
                </DialogContent>
            </Dialog>
        );
    }

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-5xl max-h-[85vh] flex flex-col overflow-hidden gap-3">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2 flex-wrap">
                        <Database className="size-4 text-emerald-500"/>
                        DuckDB Workbench — {effFileName}
                        <Badge className="text-[10px] gap-1" variant="secondary">
                            <Database className="size-3"/> DuckDB
                        </Badge>
                    </DialogTitle>
                    <DialogDescription>
                        Read-only (SELECT) queries — joins, window functions, CTEs — over the file loaded as table{" "}
                        <code className="font-mono text-[11px]">{schema ? `"${schema.table}"` : "…"}</code>
                        {schema?.rowCountApprox != null && (
                            <> · ~{schema.rowCountApprox.toLocaleString()} rows</>
                        )}
                        .
                    </DialogDescription>
                </DialogHeader>

                {/* scrollable body — the dialog frame itself never scrolls */}
                <div className="flex-1 min-h-0 overflow-y-auto pr-1 flex flex-col gap-3" role="main"
                     aria-label="DuckDB workbench body">
                    {/* ── schema chip row (fetched on open; skeleton while loading) */}
                    <div
                        className="flex flex-wrap items-center gap-1.5 min-h-8"
                        aria-label="Inferred schema"
                        data-testid="duckdb-schema"
                    >
                        {schema === null && !schemaError && (
                            <>
                                <Skeleton className="h-6 w-24 rounded-md"/>
                                <Skeleton className="h-6 w-28 rounded-md"/>
                                <Skeleton className="h-6 w-20 rounded-md"/>
                                <Skeleton className="h-6 w-24 rounded-md"/>
                            </>
                        )}
                        {schemaError && !schemaMissing && (
                            <p className="text-xs text-red-600 dark:text-red-400">{schemaError}</p>
                        )}
                        {schemaMissing && (
                            <p className="text-xs text-amber-600 dark:text-amber-400">Schema unavailable — duckdb is not
                                installed.</p>
                        )}
                        {schema?.columns.map((c) => (
                            <Badge
                                key={c.name}
                                variant="outline"
                                className="text-[10px] font-mono gap-1 max-w-56"
                                title={c.sample ? `sample: ${c.sample}` : `column ${c.name} (${c.type})`}
                            >
                                <span className="font-semibold truncate">{c.name}</span>
                                <span className="opacity-60 truncate">{c.type}</span>
                            </Badge>
                        ))}
                        {schema && schema.columns.length === 0 && !schemaError && (
                            <p className="text-xs text-muted-foreground">No columns inferred.</p>
                        )}
                    </div>

                    {/* ── missing-package card (schema load caught it too) —
                        the Install button runs pip into the SELECTED
                        environment and re-loads the schema on success. */}
                    {schemaMissing && (
                        <div className="rounded-md border border-red-500/30 bg-red-500/10 p-3" role="alert">
                            <div className="flex items-center gap-2 flex-wrap">
                                <PackageX className="size-4 text-red-500 shrink-0"/>
                                <p className="text-xs text-muted-foreground flex-1 min-w-40">
                                    duckdb is not installed in the selected Python environment. Run:
                                </p>
                                <code className="text-xs font-mono bg-muted px-1.5 py-0.5 rounded select-all">pip
                                    install duckdb</code>
                                <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-6 px-2 text-[10px] gap-1"
                                    onClick={() => void copyText("pip install duckdb", "Install command")}
                                    aria-label="Copy pip install duckdb"
                                >
                                    <Copy className="size-3"/> Copy
                                </Button>
                                <PipInstallButton
                                    module="duckdb"
                                    label="Install duckdb"
                                    className="h-6 px-2 text-[10px]"
                                    onInstalled={handleDuckdbInstalled}
                                />
                            </div>
                        </div>
                    )}

                    {/* ── Ask in plain English — the NL→SQL row over the
                        configured AI provider (/api/ai-nl2sql). A returned
                        SELECT only FILLS the editor and the explanation
                        rides the dismissible hint above — the user still
                        presses Run themselves. A returned WRITE
                        statement (the route's dry-run sandbox) never
                        touches the editor: it renders in the amber
                        review card below for manual approval. */}
                    <Nl2sqlQuestionRow
                        dialect="duckdb"
                        tables={nl2sqlTables}
                        disabled={busy}
                        placeholder={`top 5 rows in "${schema?.table ?? "the table"}" by some column…`}
                        onSql={({sql: generated, explanation}) => {
                            if (detectWriteStatement(generated)) {
                                // The row's pass-through payload does not
                                // carry the server verdict, so the SAME
                                // pure sandbox re-runs it here with the
                                // one table this workbench's catalog has
                                // — identical lib, identical input,
                                // identical verdict.
                                setWriteReview({
                                    sql: generated,
                                    verdict: buildWriteVerdict(generated, schema ? [schema.table] : []),
                                });
                                setNlHint(explanation || null);
                                return;
                            }
                            setWriteReview(null);
                            setSql(generated);
                            setNlHint(explanation || null);
                        }}
                    />
                    {/* ── the write-statement review card (amber) — the
                        sandboxed INSERT/UPDATE/DELETE with its dry-run
                        verdict, a code area, a Copy button and the
                        validation reasons. Read-only engine by design:
                        review, copy, apply manually elsewhere. */}
                    {writeReview && (
                        <div
                            className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 space-y-2"
                            role="status"
                            aria-label="AI write statement — review before use"
                            data-testid="duckdb-write-review"
                        >
                            <div className="flex flex-wrap items-center gap-2">
                                <PenLine className="size-3.5 shrink-0 text-amber-600 dark:text-amber-400" aria-hidden/>
                                <p className="min-w-0 flex-1 text-xs font-semibold text-amber-700 dark:text-amber-400">
                                    {writeReview.verdict.validated
                                        ? "Write statement — validated, review before use"
                                        : "Write statement — validation failed, review the reasons"}
                                </p>
                                <Button
                                    size="sm"
                                    variant="outline"
                                    className="h-6 px-2 text-[10px] gap-1"
                                    onClick={() => void copyText(writeReview.sql, "Write statement")}
                                    aria-label="Copy the write statement to the clipboard"
                                    title="Copy the statement — paste it into a writable database yourself after review"
                                >
                                    <Copy className="size-3"/> Copy
                                </Button>
                                <button
                                    type="button"
                                    className="shrink-0 rounded p-0.5 text-muted-foreground/70 transition-colors hover:bg-foreground/10 hover:text-foreground"
                                    onClick={() => setWriteReview(null)}
                                    aria-label="Dismiss the write statement review card"
                                    title="Dismiss the write statement review"
                                >
                                    <X className="size-3.5"/>
                                </button>
                            </div>
                            <pre
                                className="max-h-40 overflow-auto rounded-md border border-amber-500/30 bg-background/60 p-2 font-mono text-[13px] whitespace-pre-wrap break-words"
                            >{writeReview.sql}</pre>
                            <ul className="space-y-0.5" aria-label="The dry-run validation reasons">
                                {writeReview.verdict.reasons.map((reason, i) => (
                                    <li key={i} className="flex items-start gap-1.5 text-[11px] leading-relaxed text-amber-700 dark:text-amber-400">
                                        <span aria-hidden>•</span>
                                        <span className="min-w-0 break-words">{reason}</span>
                                    </li>
                                ))}
                            </ul>
                            <p className="text-[10px] leading-relaxed text-muted-foreground">
                                The DuckDB workbench engine is read-only by design — it never executes write statements.
                                Review the statement, copy it and run it yourself in a connected, writable database.
                            </p>
                        </div>
                    )}
                    {nlHint && (
                        <div
                            className="flex items-start gap-2 rounded-md border border-icon-info/30 bg-icon-info/10 px-3 py-2"
                            role="status"
                            aria-label="AI query explanation"
                        >
                            <Lightbulb className="size-3.5 shrink-0 text-icon-info mt-0.5" aria-hidden/>
                            <span className="min-w-0 flex-1 break-words text-xs leading-relaxed">
                                {nlHint}
                            </span>
                            <button
                                type="button"
                                className="shrink-0 rounded p-0.5 text-muted-foreground/70 transition-colors hover:bg-foreground/10 hover:text-foreground"
                                onClick={() => setNlHint(null)}
                                aria-label="Dismiss the AI query explanation"
                                title="Dismiss the explanation hint"
                            >
                                <X className="size-3.5"/>
                            </button>
                        </div>
                    )}

                    {/* ── SQL editor */}
                    <Textarea
                        value={sql}
                        onChange={(e) => setSql(e.target.value)}
                        onKeyDown={(e) => {
                            if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                                e.preventDefault();
                                void runQuery();
                            }
                        }}
                        placeholder={"SELECT *\nFROM …"}
                        aria-label="SQL statement"
                        className="min-h-[120px] font-mono text-[13px] bg-muted/30 resize-y"
                        spellCheck={false}
                    />

                    {/* ── editor toolbar: run / format / examples */}
                    <div className="flex flex-wrap items-center gap-2">
                        <Button size="sm" className="h-7 gap-1.5 text-xs" disabled={busy || !sql.trim()}
                                onClick={() => void runQuery()}>
                            {busy ? <Loader2 className="size-3 animate-spin"/> : <Play className="size-3"/>}
                            Run (Ctrl+↵)
                        </Button>
                        <Button
                            size="sm"
                            variant="outline"
                            className="h-7 gap-1.5 text-xs"
                            disabled={!sql.trim()}
                            onClick={() => {
                                setSql(formatSql(sql));
                                toast({title: "Formatted", description: "Naive keyword uppercase + clause newlines."});
                            }}
                            title="Uppercase keywords and newline before major clauses"
                        >
                            <Wand2 className="size-3"/> Format
                        </Button>
                        <Popover>
                            <PopoverTrigger asChild>
                                <Button size="sm" variant="outline" className="h-7 gap-1.5 text-xs"
                                        disabled={examples.length === 0}>
                                    <Lightbulb className="size-3"/> Examples
                                </Button>
                            </PopoverTrigger>
                            <PopoverContent className="w-72 p-2" align="start">
                                <p className="text-xs text-muted-foreground mb-1.5 px-1">Quick queries on table <span
                                    className="font-mono">{schema?.table}</span></p>
                                <div className="space-y-1">
                                    {examples.map((ex) => (
                                        <button
                                            key={ex.label}
                                            type="button"
                                            className="w-full text-left rounded-md px-2 py-1.5 hover:bg-muted/60 transition-colors"
                                            onClick={() => {
                                                setSql(ex.sql);
                                                toast({
                                                    title: "Example loaded",
                                                    description: `${ex.label} — press Run (Ctrl+↵).`
                                                });
                                            }}
                                        >
                                            <span className="block text-xs font-medium">{ex.label}</span>
                                            <span
                                                className="block text-[10px] font-mono text-muted-foreground truncate">{ex.sql.replace(/\n/g, " ")}</span>
                                        </button>
                                    ))}
                                </div>
                            </PopoverContent>
                        </Popover>
                    </div>

                    {/* ── error card + missing-package hint */}
                    {failure && (
                        <div className="rounded-md border border-red-500/30 bg-red-500/10 p-3 space-y-2" role="alert">
                            <p className="text-xs text-red-600 dark:text-red-400 break-words font-mono">{failure.error}</p>
                            {failure.missing && (
                                <div className="rounded-md border bg-background/60 p-2 flex items-center gap-2 flex-wrap">
                                    <PackageX className="size-4 text-red-500 shrink-0"/>
                                    <p className="text-xs text-muted-foreground flex-1 min-w-40">
                                        The Python interpreter needs the duckdb package. Run:
                                    </p>
                                    <code className="text-xs font-mono bg-muted px-1.5 py-0.5 rounded select-all">pip
                                        install duckdb</code>
                                    <Button
                                        size="sm"
                                        variant="outline"
                                        className="h-6 px-2 text-[10px] gap-1"
                                        onClick={() => void copyText("pip install duckdb", "Install command")}
                                        aria-label="Copy pip install duckdb"
                                    >
                                        <Copy className="size-3"/> Copy
                                    </Button>
                                    <PipInstallButton
                                        module="duckdb"
                                        label="Install duckdb"
                                        className="h-6 px-2 text-[10px]"
                                        onInstalled={handleDuckdbInstalled}
                                    />
                                </div>
                            )}
                        </div>
                    )}

                    {/* ── results (read-only grid) */}
                    {busy && (
                        <div className="rounded-md border p-3 space-y-2" aria-busy="true" aria-label="Query running">
                            <Skeleton className="h-5 w-40"/>
                            <Skeleton className="h-4 w-full"/>
                            <Skeleton className="h-4 w-5/6"/>
                            <Skeleton className="h-4 w-4/6"/>
                        </div>
                    )}
                    {!busy && result && (
                        <div className="space-y-2">
                            <div className="flex flex-wrap items-center gap-1.5">
                                <Badge variant="secondary" className="text-[10px] gap-1" title="Rows returned">
                                    <Rows3 className="size-3"/>
                                    {result.rows.length.toLocaleString()}
                                    {result.totalNoticed !== undefined && result.totalNoticed > result.rows.length
                                        ? ` of ~${result.totalNoticed.toLocaleString()}`
                                        : ""}
                                    {result.truncated ? " (capped at 1000)" : ""}
                                </Badge>
                                {result.elapsedMs !== undefined && (
                                    <Badge variant="outline" className="text-[10px] gap-1"
                                           title="Server-side elapsed time">
                                        <Timer className="size-3"/> {result.elapsedMs} ms
                                    </Badge>
                                )}
                                <div className="flex-1"/>
                                <DropdownMenu>
                                    <DropdownMenuTrigger asChild>
                                        <Button size="sm" variant="outline" className="h-6 px-2 text-[10px] gap-1"
                                                disabled={result.rows.length === 0}>
                                            <Download className="size-3"/> Export
                                        </Button>
                                    </DropdownMenuTrigger>
                                    <DropdownMenuContent align="end">
                                        <DropdownMenuItem
                                            onClick={() => void copyText(toCsv(result.columns, result.rows), "CSV")}>
                                            <Copy className="size-3.5"/> Copy as CSV
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                            onClick={() => void copyText(toJsonObjectArray(result.columns, result.rows), "JSON")}>
                                            <Copy className="size-3.5"/> Copy as JSON
                                        </DropdownMenuItem>
                                        <DropdownMenuItem
                                            onClick={() => downloadTextBlob(csvBaseName, toCsv(result.columns, result.rows), "text/csv")}>
                                            <FileDown className="size-3.5"/> Download .csv
                                        </DropdownMenuItem>
                                    </DropdownMenuContent>
                                </DropdownMenu>
                            </div>
                            <div className="rounded-md border overflow-auto max-h-[32vh]">
                                {result.columns.length === 0 ? (
                                    <p className="text-xs text-muted-foreground p-3">Statement executed — no result
                                        set.</p>
                                ) : (
                                    <table className="w-full text-[13px] font-mono" role="grid"
                                           aria-rowcount={result.rows.length} aria-label="Query results">
                                        <thead className="sticky top-0 bg-muted">
                                        <tr className="[&>th]:border-b" role="row">
                                            <th className="w-10 text-right font-normal text-muted-foreground px-2 py-1 border-b whitespace-nowrap"
                                                aria-label="Row index">#
                                            </th>
                                            {result.columns.map((c) => (
                                                <th key={c} role="columnheader"
                                                    className="text-left font-medium px-2 py-1 border-b whitespace-nowrap">{c}</th>
                                            ))}
                                        </tr>
                                        </thead>
                                        <tbody>
                                        {result.rows.map((row, i) => (
                                            <tr key={i} role="row" aria-rowindex={i + 1}
                                                className={cn(i % 2 === 1 && "bg-muted/30")}>
                                                <td className="text-right text-muted-foreground tabular-nums select-none px-2 py-1 border-b border-border/40"
                                                    aria-label={`Row ${i + 1}`}>{i + 1}</td>
                                                {row.map((cell, j) => (
                                                    <td key={j} role="gridcell"
                                                        className="px-2 py-1 border-b border-border/40 whitespace-nowrap font-mono text-[13px]"
                                                        title={cell === null ? "NULL" : String(cell)}>
                                                        {cell === null ? <span
                                                            className="text-muted-foreground italic">NULL</span> : String(cell)}
                                                    </td>
                                                ))}
                                            </tr>
                                        ))}
                                        </tbody>
                                    </table>
                                )}
                            </div>
                        </div>
                    )}

                    {/* ── history (last 8 queries, click to refill the editor) */}
                    {history.length > 0 && (
                        <details className="text-xs">
                            <summary className="cursor-pointer text-muted-foreground flex items-center gap-1.5">
                                <History className="size-3"/> Recent queries ({history.length})
                            </summary>
                            <ul className="pl-3 space-y-1 py-1">
                                {history.slice(0, HISTORY_MAX).map((q) => (
                                    <li key={q} className="flex items-center gap-1.5 group">
                                        <button
                                            type="button"
                                            className="text-left font-mono text-[13px] hover:text-emerald-600 dark:hover:text-emerald-400 truncate flex-1"
                                            onClick={() => setSql(q)}
                                            title={q}
                                        >
                                            {q.slice(0, 90)}
                                        </button>
                                        <button
                                            type="button"
                                            className="opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-red-500"
                                            onClick={() => {
                                                const next = history.filter((h) => h !== q);
                                                setHistory(next);
                                                saveHistory(next);
                                            }}
                                            aria-label="Remove this query from history"
                                            title="Remove from history"
                                        >
                                            <Trash2 className="size-3"/>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </details>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
