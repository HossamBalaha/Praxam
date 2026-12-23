"use client";

import * as React from "react";
import {CircleAlert, FileUp, Loader2, Table2} from "lucide-react";
import {Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {ScrollArea} from "@/components/ui/scroll-area";
import {useToast} from "@/hooks/use-toast";
import {cn} from "@/lib/utils";
import {separatorForExt} from "@/lib/csv-io";
import {configuredInterpreter} from "@/lib/settings";
import {
    buildCreateTableSql,
    chunkedInsertSql,
    deriveTableName,
    planCsvText,
    type CsvImportPlan,
} from "@/lib/csv-import";

/**
 * The CSV → SQLite importer — the SQL workbench's "Import CSV…"
 * toolbar button plus the dialog it opens. Everything happens
 * client-side up to the SQL itself:
 *
 *   ▸ PICK — a .csv/.tsv file is read as text and parsed by the
 *     RFC 4180 parser in csv-io.ts (separator from the extension);
 *   ▸ PLAN — the dialog shows the detected columns with inferred
 *     SQLite affinities (INTEGER / REAL / TEXT, sampled from the
 *     first 50 rows — the same 500-row INSERT chunking below), an
 *     editable table name defaulted from the filename, and a preview
 *     of the first 5 rows;
 *   ▸ IMPORT — CREATE TABLE then the rows as multi-row INSERTs
 *     through the workbench's existing /api/sqlite-query path
 *     (write mode), one chunk per request at 500 rows. The route
 *     executes exactly one statement per POST, so one 500-row chunk is
 *     one statement — and therefore atomic by itself. A failed chunk
 *     surfaces its error with a toast + a Retry button that resumes
 *     from the failed chunk (the CREATE step is remembered, not
 *     repeated); a completed import resets every piece of state.
 */

interface SqliteCsvImportButtonProps {
    folderSlug: string;
    fileSlug: string;
    fileName: string;
    /** The workbench's write-mode toggle state — importing needs it ON
     *  (the DDL + INSERTs only run through the write connection). */
    writeMode: boolean;
    /** Ask the host to turn write mode on (the workbench's own toggle
     *  toasts the state change) — wired to toggleWriteMode(true). */
    onRequestWriteMode?: () => void;
    /** Fired after a successful import so the workbench refreshes the
     *  schema tree / Data view and broadcasts the mutation. */
    onImported?: () => void;
}

/** The parsed-and-planned import awaiting confirmation. */
interface PreparedImport extends CsvImportPlan {
    /** The picked file's name (for the default table name + display). */
    sourceName: string;
}

const PREVIEW_ROWS = 5;

export function SqliteCsvImportButton({
                                          folderSlug,
                                          fileSlug,
                                          fileName,
                                          writeMode,
                                          onRequestWriteMode,
                                          onImported,
                                      }: SqliteCsvImportButtonProps) {
    const {toast} = useToast();
    const [open, setOpen] = React.useState(false);
    /** The planned import — null while no file is picked. */
    const [prepared, setPrepared] = React.useState<PreparedImport | null>(null);
    const [tableName, setTableName] = React.useState("");
    /** Read error (bad file / unparseable) — shown in the dialog. */
    const [loadError, setLoadError] = React.useState<string | null>(null);
    /** Import run state: null = idle, otherwise the progress label. */
    const [running, setRunning] = React.useState<string | null>(null);
    /** The failed import's error message + the resume point — the
     *  Retry button re-runs from the failed chunk. */
    const [failure, setFailure] = React.useState<{ message: string; resume: () => void } | null>(null);
    const fileInputRef = React.useRef<HTMLInputElement | null>(null);

    /** Reset every piece of picker/dialog state (after import or close). */
    const reset = () => {
        setPrepared(null);
        setTableName("");
        setLoadError(null);
        setRunning(null);
        setFailure(null);
        if (fileInputRef.current) fileInputRef.current.value = "";
    };

    const pickFile = async (file: File) => {
        setLoadError(null);
        try {
            const ext = file.name.slice(file.name.lastIndexOf(".")).toLowerCase();
            const sep = separatorForExt(ext);
            const text = await file.text();
            const plan = planCsvText(text, sep);
            if (plan.columns.length === 0) {
                setPrepared(null);
                setLoadError("No header row was detected — the first CSV row names the columns.");
                setOpen(true);
                return;
            }
            setPrepared({...plan, sourceName: file.name});
            setTableName(deriveTableName(file.name));
            setOpen(true);
        } catch (err) {
            setPrepared(null);
            setLoadError((err as Error).message);
            setOpen(true);
        }
    };

    /** One statement through the workbench's query path — write mode
     *  only; non-ok responses throw with the route's own message. */
    const runSql = async (sql: string): Promise<void> => {
        const res = await fetch("/api/sqlite-query", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({
                folder: folderSlug,
                file: fileSlug,
                sql,
                interpreter: configuredInterpreter(),
                write: true,
            }),
        });
        const json = (await res.json().catch(() => ({}))) as {ok?: boolean; error?: string};
        if (!res.ok || json.ok !== true) {
            throw new Error(json.error ?? `HTTP ${res.status}`);
        }
    };

    /** CREATE TABLE + every chunk; `fromChunk`/`tableCreated` resume a
     *  failed run from exactly where it stopped (both advance after
     *  each successful statement, so the catch closure below always
     *  holds the live resume point). */
    const runImport = async (plan: PreparedImport, name: string, fromChunk: number, tableCreated: boolean) => {
        const statements = chunkedInsertSql(name, plan.columns, plan.rows);
        try {
            setFailure(null);
            if (!tableCreated) {
                setRunning("Creating table…");
                await runSql(buildCreateTableSql(name, plan.columns));
                tableCreated = true;
            }
            for (let i = fromChunk; i < statements.length; i++) {
                setRunning(`Inserting rows… chunk ${i + 1} of ${statements.length}`);
                await runSql(statements[i]!);
                fromChunk = i + 1;
            }
            toast({
                title: "CSV imported",
                description: `${plan.rows.length.toLocaleString()} rows into “${name}” (${plan.columns.length} columns).`,
                variant: "success",
            });
            setOpen(false);
            reset();
            onImported?.();
        } catch (err) {
            const message = (err as Error).message;
            toast({
                title: "CSV import failed",
                description: message,
                variant: "destructive",
            });
            // Retry resumes from the chunk that failed — the CREATE step
            // already done is not repeated (a re-created table would
            // collide); the chunks already inserted are kept, which the
            // failure note below says plainly.
            setFailure({
                message,
                resume: () => {
                    void runImport(plan, name, fromChunk, tableCreated);
                },
            });
        } finally {
            setRunning(null);
        }
    };

    const confirmImport = () => {
        if (!prepared || running) return;
        const name = tableName.trim();
        if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) {
            toast({
                title: "Invalid table name",
                description: "Use letters, digits and underscores; start with a letter or underscore.",
                variant: "destructive",
            });
            return;
        }
        if (!writeMode) onRequestWriteMode?.();
        void runImport(prepared, name, 0, false);
    };

    const preview = prepared ? prepared.rows.slice(0, PREVIEW_ROWS) : [];

    return (
        <>
            <Button
                variant="outline"
                size="sm"
                className="h-7 gap-1.5 text-xs"
                onClick={() => fileInputRef.current?.click()}
                disabled={!!running}
                title="Pick a .csv/.tsv file, review the detected columns and types, then create the table and insert its rows"
            >
                <FileUp className="size-3.5"/>
                Import CSV…
            </Button>
            <input
                ref={fileInputRef}
                type="file"
                accept=".csv,.tsv,text/csv,text/tab-separated-values"
                className="hidden"
                aria-label="Pick a CSV or TSV file to import"
                onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (f) void pickFile(f);
                }}
            />
            <Dialog
                open={open}
                onOpenChange={(v) => {
                    if (running) return;
                    setOpen(v);
                    if (!v) reset();
                }}
            >
                <DialogContent className="sm:max-w-2xl max-h-[85vh] flex flex-col">
                    <DialogHeader>
                        <DialogTitle className="flex items-center gap-2">
                            <Table2 className="size-5"/>
                            Import CSV into {fileName}
                        </DialogTitle>
                        <DialogDescription>
                            Detected columns and inferred SQLite types (INTEGER / REAL / TEXT, sampled from the first
                            50 rows), an editable table name, and a {PREVIEW_ROWS}-row preview.
                        </DialogDescription>
                    </DialogHeader>

                    {loadError && (
                        <p className="flex items-start gap-2 rounded-md bg-red-500/10 p-2 text-xs text-red-600 dark:text-red-400">
                            <CircleAlert className="size-3.5 shrink-0 mt-0.5"/>
                            {loadError}
                        </p>
                    )}

                    {prepared && (
                        <div className="flex flex-col gap-3 min-h-0 flex-1" aria-busy={running != null}>
                            {/* Table name — editable, defaulted from the filename. */}
                            <label className="flex items-center gap-2 text-xs">
                                <span className="text-muted-foreground shrink-0">Table name</span>
                                <Input
                                    value={tableName}
                                    onChange={(e) => setTableName(e.target.value)}
                                    className="h-7 text-xs font-mono flex-1 min-w-0"
                                    spellCheck={false}
                                    disabled={!!running}
                                    aria-label="Table name for the import"
                                />
                                <span className="text-[10px] text-muted-foreground shrink-0">
                  {prepared.rows.length.toLocaleString()} rows
                </span>
                            </label>

                            {!writeMode && (
                                <p className="text-[11px] text-amber-600 dark:text-amber-400">
                                    Write mode is off — importing turns it on for this database (INSERT / CREATE
                                    execute for real).
                                </p>
                            )}

                            {/* Detected columns + inferred types. */}
                            <div className="rounded-md border overflow-hidden">
                                <div className="grid grid-cols-[1fr_auto] bg-muted/40 px-2 py-1 text-[10px] uppercase tracking-wider text-muted-foreground border-b">
                                    <span>Column</span>
                                    <span>Type</span>
                                </div>
                                <ScrollArea className="max-h-40">
                                    <div className="grid grid-cols-[1fr_auto] text-xs">
                                        {prepared.columns.map((c) => (
                                            <React.Fragment key={c.name}>
                                                <span className="px-2 py-1 font-mono truncate border-t">{c.name}</span>
                                                <span
                                                    className={cn(
                                                        "px-2 py-1 border-t font-mono text-[10px]",
                                                        c.type === "INTEGER" && "text-icon-info dark:text-icon-info",
                                                        c.type === "REAL" && "text-violet-600 dark:text-violet-400",
                                                        c.type === "TEXT" && "text-muted-foreground"
                                                    )}
                                                >
                          {c.type}
                        </span>
                                            </React.Fragment>
                                        ))}
                                    </div>
                                </ScrollArea>
                            </div>

                            {/* First-5-rows preview. */}
                            <div className="rounded-md border overflow-hidden min-h-0">
                                <div className="bg-muted/40 px-2 py-1 text-[10px] uppercase tracking-wider text-muted-foreground border-b">
                                    Preview — first {preview.length} of {prepared.rows.length.toLocaleString()} rows
                                </div>
                                <ScrollArea className="max-h-48">
                                    <table className="w-full text-xs font-mono border-collapse">
                                        <thead>
                                        <tr className="bg-muted/20">
                                            {prepared.columns.map((c) => (
                                                <th
                                                    key={c.name}
                                                    scope="col"
                                                    className="px-2 py-1 text-left font-medium truncate max-w-40"
                                                    title={c.name}
                                                >
                                                    {c.name}
                                                </th>
                                            ))}
                                        </tr>
                                        </thead>
                                        <tbody>
                                        {preview.map((row, i) => (
                                            <tr key={i} className="border-t">
                                                {prepared.columns.map((c, j) => (
                                                    <td key={c.name} className="px-2 py-0.5 truncate max-w-40" title={row[j] ?? ""}>
                                                        {row[j] === "" ? <span className="text-muted-foreground/40">∅</span> : row[j]}
                                                    </td>
                                                ))}
                                            </tr>
                                        ))}
                                        </tbody>
                                    </table>
                                </ScrollArea>
                            </div>

                            {failure && (
                                <div className="rounded-md bg-red-500/10 p-2 text-xs text-red-600 dark:text-red-400">
                                    <p className="flex items-start gap-2">
                                        <CircleAlert className="size-3.5 shrink-0 mt-0.5"/>
                                        <span>
                      {failure.message} — rows already inserted stay in the table; retrying continues from the
                      chunk that failed.
                                        </span>
                                    </p>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        className="mt-2 h-6 gap-1 text-[11px]"
                                        onClick={failure.resume}
                                    >
                                        Retry import
                                    </Button>
                                </div>
                            )}

                            <DialogFooter className="gap-2 sm:justify-between">
                                <span className="text-[10px] text-muted-foreground">
                                    {running
                                        ? running
                                        : `Rows import as multi-row INSERTs, chunked at 500 rows per statement.`}
                                </span>
                                <span className="flex items-center gap-2">
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        className="h-7 text-xs"
                                        disabled={!!running}
                                        onClick={() => {
                                            setOpen(false);
                                            reset();
                                        }}
                                    >
                                        Cancel
                                    </Button>
                                    <Button
                                        size="sm"
                                        className="h-7 gap-1.5 text-xs"
                                        disabled={!!running || prepared.rows.length === 0}
                                        onClick={confirmImport}
                                    >
                                        {running ? <Loader2 className="size-3.5 animate-spin"/> : <Table2 className="size-3.5"/>}
                                        {running
                                            ? "Importing…"
                                            : writeMode
                                                ? `Import ${prepared.rows.length.toLocaleString()} rows`
                                                : "Turn on write mode & import"}
                                    </Button>
                                </span>
                            </DialogFooter>
                        </div>
                    )}
                </DialogContent>
            </Dialog>
        </>
    );
}
