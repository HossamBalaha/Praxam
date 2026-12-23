"use client";

import * as React from "react";
import {
    Copy,
    Database,
    Eye,
    EyeOff,
    Loader2,
    Plus,
    RotateCw,
    Save,
    Table2,
    Trash2,
    Undo2,
} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Badge} from "@/components/ui/badge";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {useToast} from "@/hooks/use-toast";
import {cn} from "@/lib/utils";
import {nextAriaGridCell} from "@/lib/aria-grid-nav";
import {configuredInterpreter} from "@/lib/settings";
import type {TableInfo} from "@/components/sqlite-workbench";

/**
 * table-data-editor.tsx — the GUI CRUD surface of the SQLite
 * workbench's "Data" view.
 *
 * One table at a time: rows load through the SAME /api/sqlite-query
 * endpoint the SQL view uses (read-only), the grid edits cells inline,
 * and "Save changes" compiles the diff into real SQL (UPDATE per
 * changed row, INSERT per new row, DELETE per removed row) which runs
 * through the write-mode connection. The DDL (CREATE TABLE statement)
 * of the table is one toggle away — "the schema content itself".
 */

/** Window event a successful save broadcasts so EVERY other surface of
 *  the same database (the inline DbFileViewer tabs, the workbench's own
 *  schema tree) refreshes — "once I CRUD and save, other tabs should be
 *  affected". The contract lives in sqlite-workbench.tsx
 *  (SQLITE_MUTATED_EVENT); the literal is repeated here on purpose so
 *  the grid never needs a circular value import from its host. */
const SQLITE_MUTATED_EVENT = "praxam:sqlite-mutated";

/** One editable row of the grid. */
interface EditableRow {
    /** SQLite rowid (stringified) — null for rows the user added. */
    rowid: string | null;
    /** Original cell values (rendering form, "" for NULL). */
    original: string[];
    /** Which original cells were SQL NULL. */
    wasNull: boolean[];
    /** Current cell values (rendering form). */
    values: string[];
    /** Row lifecycle: unchanged / edited / new / deleted. */
    status: "unchanged" | "edited" | "new" | "deleted";
}

interface TableDataEditorProps {
    folderSlug: string;
    fileSlug: string;
    /** Display name of the database file — attached to the mutation
     *  broadcast so other surfaces can tell which file changed. */
    fileName: string;
    /** The schema's tables (views excluded from editing targets). */
    tables: TableInfo[];
    /** True when the workbench write-mode toggle is ON. */
    writeMode: boolean;
    /** Ask the host to switch write mode ON (confirm + toast live there). */
    onRequestWriteMode: () => void;
    /** Called after a successful save so the host refreshes the schema. */
    onMutated: () => void;
    /** Table selected by the host (e.g. "Browse data" from the viewer). */
    initialTable?: string | null;
    /** Monotonic counter the host bumps after mutations made OUTSIDE this
     *  grid (its SQL editor ran DDL / INSERT / UPDATE / DELETE) — the grid
     *  reloads the live rows so the Data view never shows stale data. */
    refreshSignal?: number;
}

/** Query result shape shared with the workbench. */
interface DataQueryResult {
    columns: string[];
    rows: unknown[][];
}

/** Render a cell value for the input (NULL → "", sentinel kept simple). */
function cellText(value: unknown): string {
    if (value === null || value === undefined) return "";
    return String(value);
}

/** True for numeric SQL column types (emitted unquoted when parseable). */
function isNumericColumn(colType: string): boolean {
    return /^(INT|INTEGER|BIGINT|SMALLINT|TINYINT|MEDIUMINT|REAL|FLOAT|DOUBLE|NUMERIC|DECIMAL)/i.test(colType.trim());
}

/** Quote one SQL string literal ('' escaping). */
function sqlStringLiteral(value: string): string {
    return `'${value.replace(/'/g, "''")}'`;
}

/** Build the SQL literal for a cell value honoring the NULL intent. */
function sqlLiteral(value: string, asNull: boolean, colType: string): string {
    if (asNull) return "NULL";
    const trimmed = value.trim();
    if (trimmed === "") return "''";
    if (isNumericColumn(colType) && Number.isFinite(Number(trimmed))) return trimmed;
    return sqlStringLiteral(value);
}

/** Double-quoted SQL identifier. */
function sqlIdent(name: string): string {
    return `"${name.replace(/"/g, '""')}"`;
}

export function TableDataEditor({
                                    folderSlug,
                                    fileSlug,
                                    fileName,
                                    tables,
                                    writeMode,
                                    onRequestWriteMode,
                                    onMutated,
                                    initialTable,
                                    refreshSignal = 0,
                                }: TableDataEditorProps) {
    const {toast} = useToast();
    const editableTables = React.useMemo(() => tables.filter((t) => t.type === "table"), [tables]);

    const [table, setTable] = React.useState<string>(initialTable ?? editableTables[0]?.name ?? "");
    // Follow the host's initial table whenever it changes meaningfully.
    React.useEffect(() => {
        if (initialTable) setTable(initialTable);
    }, [initialTable]);

    const [columns, setColumns] = React.useState<string[]>([]);
    const [columnTypes, setColumnTypes] = React.useState<Record<string, string>>({});
    const [rows, setRows] = React.useState<EditableRow[]>([]);
    const [loading, setLoading] = React.useState(false);
    const [gridError, setGridError] = React.useState<string | null>(null);
    /** False when the table has no rowid (WITHOUT ROWID) — browse only. */
    const [editable, setEditable] = React.useState(true);
    const [emptyAsNull, setEmptyAsNull] = React.useState(true);
    const [saving, setSaving] = React.useState(false);
    const [ddlOpen, setDdlOpen] = React.useState(false);
    const [ddlText, setDdlText] = React.useState<string | null>(null);
    const [ddlLoading, setDdlLoading] = React.useState(false);

    /* ── ARIA GRID KEYBOARD NAVIGATION (the CSV editor's roving-tabindex
     * pattern, plus a browse/edit split): exactly ONE data cell is the
     * grid's tab stop (the focused cell, or the first cell when nothing
     * is focused yet) so Tab enters/leaves the grid once while the
     * arrows roam inside it. Cells have two modes —
     *   · BROWSE: the <td> itself is focusable; arrows / Home / End /
     *     PageUp / PageDown / Ctrl+Home / Ctrl+End move the focus;
     *   · EDIT: Enter / F2 / double-click / a plain click opens the
     *     cell's input (autofocused, text selected); Enter commits and
     *     steps DOWN (spreadsheet convention), Escape reverts the cell
     *     to its original value and closes, Tab moves naturally, and
     *     Left / Right / Home / End respect the in-cell caret first. */
    const gridRef = React.useRef<HTMLTableElement | null>(null);
    const [focusCellIdx, setFocusCellIdx] = React.useState<{ r: number; c: number } | null>(null);
    const [editingCell, setEditingCell] = React.useState<{ r: number; c: number } | null>(null);

    /** Move the DOM focus to a cell (and scroll it into view) — the
     *  imperative half of the roving tabindex. */
    const focusGridCell = (r: number, c: number) => {
        const table = gridRef.current;
        if (!table) return;
        const el = table.querySelector<HTMLElement>(`[data-grid-r="${r}"][data-grid-c="${c}"]`);
        if (el) {
            el.focus();
            el.scrollIntoView({block: "nearest", inline: "nearest"});
        }
    };

    /** Begin editing a cell — referentially stable so a click on the
     *  already-open input (placing the caret) never re-triggers the
     *  focus+select effect below. */
    const beginEdit = (r: number, c: number) => {
        setEditingCell((prev) => (prev && prev.r === r && prev.c === c ? prev : {r, c}));
    };

    /** Autofocus + select the freshly opened editing input. */
    React.useEffect(() => {
        if (!editingCell) return;
        const table = gridRef.current;
        if (!table) return;
        const input = table.querySelector<HTMLInputElement>(`input[data-grid-r="${editingCell.r}"][data-grid-c="${editingCell.c}"]`);
        if (input) {
            input.focus();
            input.select();
        }
    }, [editingCell]);

    /** The active table's column types from the schema list. */
    React.useEffect(() => {
        const info = editableTables.find((t) => t.name === table);
        const typeMap: Record<string, string> = {};
        for (const col of info?.columns ?? []) typeMap[col.name] = col.type;
        setColumnTypes(typeMap);
    }, [table, editableTables]);

    /** Run one SQL statement through the shared endpoint. */
    const runStatement = React.useCallback(
        async (statement: string, write: boolean): Promise<{ ok: boolean; result: DataQueryResult | null; error: string | null }> => {
            try {
                const res = await fetch("/api/sqlite-query", {
                    method: "POST",
                    headers: {"Content-Type": "application/json"},
                    body: JSON.stringify({
                        folder: folderSlug,
                        file: fileSlug,
                        sql: statement,
                        interpreter: configuredInterpreter(),
                        write,
                    }),
                });
                const json = await res.json();
                if (!res.ok || !json.ok) {
                    return {ok: false, result: null, error: json.error ?? `HTTP ${res.status}`};
                }
                return {
                    ok: true,
                    result: {columns: json.columns ?? [], rows: json.rows ?? []},
                    error: null,
                };
            } catch (err) {
                return {ok: false, result: null, error: (err as Error).message};
            }
        },
        [folderSlug, fileSlug]
    );

    /** Load the table's rows (rowid first so edits can target rows). */
    const loadRows = React.useCallback(async () => {
        if (!table) return;
        setLoading(true);
        setGridError(null);
        // the cell focus / open editor belong to the PREVIOUS table's
        // geometry — drop both so the roving tabindex re-anchors.
        setFocusCellIdx(null);
        setEditingCell(null);
        // First attempt WITH rowid — the editable path.
        const withRowid = await runStatement(
            `SELECT rowid AS "__rowid__", * FROM ${sqlIdent(table)} LIMIT 200`,
            false
        );
        if (withRowid.ok && withRowid.result && withRowid.result.columns[0] === "__rowid__") {
            const cols = withRowid.result.columns.slice(1);
            const rowidIndex = 0;
            setColumns(cols);
            setEditable(true);
            setRows(
                withRowid.result.rows.map((r) => {
                    const cells = r.slice(1);
                    return {
                        rowid: String(r[rowidIndex] ?? ""),
                        original: cells.map(cellText),
                        wasNull: cells.map((c) => c === null || c === undefined),
                        values: cells.map(cellText),
                        status: "unchanged" as const,
                    };
                })
            );
            setLoading(false);
            return;
        }
        // Fallback: plain SELECT (WITHOUT ROWID tables) — browse only.
        const plain = await runStatement(`SELECT * FROM ${sqlIdent(table)} LIMIT 200`, false);
        if (!plain.ok) {
            setGridError(plain.error);
            setRows([]);
            setColumns([]);
            setLoading(false);
            return;
        }
        setEditable(false);
        setColumns(plain.result?.columns ?? []);
        setRows(
            (plain.result?.rows ?? []).map((r) => ({
                rowid: null,
                original: r.map(cellText),
                wasNull: r.map((c) => c === null || c === undefined),
                values: r.map(cellText),
                status: "unchanged" as const,
            }))
        );
        setLoading(false);
    }, [table, runStatement]);

    // Load whenever the selected table changes.
    React.useEffect(() => {
        if (table) void loadRows();
    }, [table, loadRows]);

    /* CROSS-VIEW SYNC — the host bumps refreshSignal after a mutation ran
     * in the workbench's SQL editor; the grid reloads the pristine rows so
     * the Data view reflects it. Uncommitted grid edits win: a reload would
     * silently drop them, so the refresh waits for an idle grid (the user's
     * own Refresh / table switch picks the fresh rows up). The ref guard
     * adopts the signal WITHOUT reloading on the first run after a mount —
     * the mount-time load already read the post-mutation rows. */
    const appliedSignalRef = React.useRef<number | null>(null);
    React.useEffect(() => {
        if (refreshSignal <= 0) return;
        if (appliedSignalRef.current === null) {
            appliedSignalRef.current = refreshSignal;
            return;
        }
        if (appliedSignalRef.current === refreshSignal) return;
        appliedSignalRef.current = refreshSignal;
        if (rows.some((r) => r.status !== "unchanged")) return;
        void loadRows();
    }, [refreshSignal, rows, loadRows]);

    /** Mark one cell edit on a row. */
    const editCell = (rowIndex: number, colIndex: number, value: string) => {
        setRows((prev) =>
            prev.map((row, i) => {
                if (i !== rowIndex) return row;
                if (row.status === "new") {
                    const values = [...row.values];
                    values[colIndex] = value;
                    return {...row, values};
                }
                if (row.values[colIndex] === value) return row;
                const values = [...row.values];
                values[colIndex] = value;
                const changed = values.some((v, j) => v !== row.original[j]);
                return {...row, values, status: changed ? "edited" : "unchanged"};
            })
        );
    };

    /** Toggle row deletion (deleted rows stay visible, struck through). */
    const toggleRowDeleted = (rowIndex: number) => {
        // a deleted row's cells are no longer editable — close the editor.
        setEditingCell(null);
        setRows((prev) =>
            prev.map((row, i) => {
                if (i !== rowIndex) return row;
                if (row.status === "new") return {...row, status: "deleted"};
                if (row.status === "deleted") return {...row, status: "edited"};
                return {...row, status: "deleted"};
            })
        );
    };

    /** Append one blank new row. */
    const addRow = () => {
        setRows((prev) => [
            ...prev,
            {
                rowid: null,
                original: columns.map(() => ""),
                wasNull: columns.map(() => true),
                values: columns.map(() => ""),
                status: "new",
            },
        ]);
    };

    /** Discard every edit and reload the pristine rows. */
    const discardChanges = () => {
        void loadRows();
    };

    const changedCount = rows.filter((r) => r.status !== "unchanged").length;

    /** The grid's shared keydown handler — browse-mode movement, the
     *  Ctrl/Cmd table corners, and the edit-mode Enter / Escape contract
     *  (see the ARIA block above the state). Non-cell targets (toolbar
     *  controls, the row-delete buttons) fall through untouched. */
    const handleGridKeyDown = (e: React.KeyboardEvent<HTMLTableElement>) => {
        const el = e.target as HTMLElement;
        const rAttr = el.getAttribute("data-grid-r");
        const cAttr = el.getAttribute("data-grid-c");
        if (rAttr === null || cAttr === null) return;
        const r = parseInt(rAttr, 10);
        const c = parseInt(cAttr, 10);
        const inEditingInput = el.tagName === "INPUT";
        const cellEditable = editable && rows[r]?.status !== "deleted";
        // Ctrl/Cmd+Home / Ctrl/Cmd+End — the table corners (works in both
        // modes; the caret never owns a MODIFIED Home/End).
        if ((e.ctrlKey || e.metaKey) && (e.key === "Home" || e.key === "End")) {
            e.preventDefault();
            const next = nextAriaGridCell(e.key === "Home" ? "tableHome" : "tableEnd", r, c, rows.length, columns.length, false);
            if (next) {
                setEditingCell(null);
                setFocusCellIdx(next);
                focusGridCell(next.r, next.c);
            }
            return;
        }
        if (e.ctrlKey || e.metaKey || e.altKey) return;
        // ── EDIT MODE: the input owns printable keys and its caret.
        if (inEditingInput) {
            if (e.key === "Enter") {
                // commit (values are live) and step DOWN, spreadsheet-style.
                e.preventDefault();
                setEditingCell(null);
                const next = nextAriaGridCell("ArrowDown", r, c, rows.length, columns.length, false);
                if (next) {
                    setFocusCellIdx(next);
                    focusGridCell(next.r, next.c);
                }
                return;
            }
            if (e.key === "Escape") {
                // revert this cell to its loaded value and close the editor.
                e.preventDefault();
                const original = rows[r]?.original[c] ?? "";
                if (rows[r]) editCell(r, c, original);
                setEditingCell(null);
                focusGridCell(r, c);
                return;
            }
            if (e.key === "Tab") return; // natural — never intercepted
            const input = el as HTMLInputElement;
            const len = input.value.length;
            const next = nextAriaGridCell(
                e.key as "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight" | "Home" | "End" | "PageUp" | "PageDown",
                r,
                c,
                rows.length,
                columns.length,
                true,
                {atStart: input.selectionStart === 0 && input.selectionEnd === 0, atEnd: input.selectionStart === len && input.selectionEnd === len}
            );
            if (next) {
                e.preventDefault();
                setEditingCell(null);
                setFocusCellIdx(next);
                focusGridCell(next.r, next.c);
            }
            return;
        }
        // ── BROWSE MODE: the focused td.
        if (e.key === "Enter" || e.key === "F2") {
            if (cellEditable) {
                e.preventDefault();
                beginEdit(r, c);
            }
            return;
        }
        const next = nextAriaGridCell(
            e.key as "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight" | "Home" | "End" | "PageUp" | "PageDown",
            r,
            c,
            rows.length,
            columns.length,
            false
        );
        if (next) {
            e.preventDefault();
            setFocusCellIdx(next);
            focusGridCell(next.r, next.c);
        }
    };

    /** Compile the diff into SQL statements (edits, inserts, deletes). */
    const buildStatements = (): string[] => {
        const statements: string[] = [];
        for (const row of rows) {
            if (row.status === "deleted" && row.rowid !== null) {
                // DELETE by rowid.
                statements.push(`DELETE FROM ${sqlIdent(table)} WHERE rowid = ${Number(row.rowid)}`);
            } else if (row.status === "edited" && row.rowid !== null) {
                // UPDATE only the changed columns.
                const sets: string[] = [];
                columns.forEach((col, j) => {
                    if (row.values[j] !== row.original[j]) {
                        const asNull = emptyAsNull && row.values[j].trim() === "";
                        sets.push(`${sqlIdent(col)} = ${sqlLiteral(row.values[j], asNull, columnTypes[col] ?? "")}`);
                    }
                });
                if (sets.length > 0) {
                    statements.push(
                        `UPDATE ${sqlIdent(table)} SET ${sets.join(", ")} WHERE rowid = ${Number(row.rowid)}`
                    );
                }
            } else if (row.status === "new") {
                // INSERT the non-empty cells (empty stays NULL when asked).
                const insertCols: string[] = [];
                const insertValues: string[] = [];
                columns.forEach((col, j) => {
                    const asNull = emptyAsNull && row.values[j].trim() === "";
                    if (!asNull) {
                        insertCols.push(sqlIdent(col));
                        insertValues.push(sqlLiteral(row.values[j], false, columnTypes[col] ?? ""));
                    }
                });
                if (insertCols.length > 0) {
                    statements.push(
                        `INSERT INTO ${sqlIdent(table)} (${insertCols.join(", ")}) VALUES (${insertValues.join(", ")})`
                    );
                }
            }
        }
        return statements;
    };

    /** Broadcast this file's mutation to every other surface (the inline
     *  viewer's tabs refetch on it — see SQLITE_MUTATED_EVENT above).
     *  Source "workbench": the host workbench's own listener ignores
     *  self-broadcasts (its nonces were already bumped). */
    const broadcastMutation = () => {
        window.dispatchEvent(
            new CustomEvent(SQLITE_MUTATED_EVENT, {
                detail: {fileName, folderSlug, fileSlug, source: "workbench"},
            })
        );
    };

    /** Save the whole diff — requires write mode; asks to enable it. */
    const saveChanges = async () => {
        if (!writeMode) {
            toast({
                title: "Write mode is off",
                description: "GUI edits run real INSERT / UPDATE / DELETE statements — enable write mode to save.",
                variant: "warning",
            });
            onRequestWriteMode();
            return;
        }
        const statements = buildStatements();
        if (statements.length === 0) {
            toast({title: "Nothing to save", description: "No changed cells, new rows or deletions."});
            return;
        }
        setSaving(true);
        let applied = 0;
        try {
            for (const statement of statements) {
                const outcome = await runStatement(statement, true);
                if (!outcome.ok) {
                    toast({
                        title: "Save stopped on an error",
                        description: `${applied} statement(s) applied before it failed: ${outcome.error}`,
                        variant: "destructive",
                    });
                    /* A PARTIAL save still mutated the file — broadcast + host
                     * refresh so the other tabs reflect whatever did land. */
                    if (applied > 0) broadcastMutation();
                    await loadRows();
                    onMutated();
                    return;
                }
                applied++;
            }
            /* Broadcast the save so every OTHER surface of this database
             * (the inline viewer's tabs: diagram / tables / relations /
             * ORM / schema SQL) refetches — in addition to the host's
             * onMutated schema refresh. */
            broadcastMutation();
            toast({
                title: "Changes saved",
                description: `${applied} statement${applied === 1 ? "" : "s"} applied to ${table}.`,
                variant: "success",
            });
            await loadRows();
            onMutated();
        } finally {
            setSaving(false);
        }
    };

    /** Load and show the table's CREATE statement (the schema content). */
    const loadDdl = async () => {
        const next = !ddlOpen;
        setDdlOpen(next);
        if (!next || ddlText !== null) return;
        setDdlLoading(true);
        const outcome = await runStatement(
            `SELECT sql FROM sqlite_master WHERE type IN ('table', 'index') AND tbl_name = ${sqlStringLiteral(table)}`,
            false
        );
        setDdlLoading(false);
        if (!outcome.ok) {
            setDdlText(`-- DDL unavailable: ${outcome.error}`);
            return;
        }
        const lines = (outcome.result?.rows ?? [])
            .map((r) => cellText(r[0]))
            .filter((l) => l.trim().length > 0);
        setDdlText(lines.length > 0 ? lines.join(";\n\n") + ";" : "-- no DDL found for this table");
    };

    if (editableTables.length === 0) {
        return (
            <p className="p-4 text-xs text-muted-foreground">
                This database has no tables — create one first (SQL view, write mode ON).
            </p>
        );
    }

    return (
        <div className="flex min-h-0 flex-1 flex-col gap-2 pt-1">
            {/* Toolbar — table picker + DDL + row actions. */}
            <div className="flex flex-wrap items-center gap-1.5">
                <Select value={table} onValueChange={(v) => setTable(v)}>
                    <SelectTrigger className="h-8 w-56 text-xs font-mono" aria-label="Table">
                        <Table2 className="size-3.5 text-emerald-500"/>
                        <SelectValue placeholder="Pick a table"/>
                    </SelectTrigger>
                    <SelectContent>
                        {editableTables.map((t) => (
                            <SelectItem key={t.name} value={t.name} className="text-xs font-mono">
                                {t.name}
                                {t.rows !== null && (
                                    <span className="ml-1 text-[10px] text-muted-foreground">({t.rows})</span>
                                )}
                            </SelectItem>
                        ))}
                    </SelectContent>
                </Select>
                <Button
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1.5 text-xs"
                    onClick={() => void loadRows()}
                    disabled={loading}
                    title="Reload the table's rows"
                >
                    {loading ? <Loader2 className="size-3.5 animate-spin"/> : <RotateCw className="size-3.5"/>} Refresh
                </Button>
                <Button
                    variant="outline"
                    size="sm"
                    className="h-8 gap-1.5 text-xs"
                    onClick={() => void loadDdl()}
                    aria-pressed={ddlOpen}
                    title="Show this table's CREATE statement (and its indexes) — the schema content itself"
                >
                    {ddlOpen ? <EyeOff className="size-3.5"/> : <Eye className="size-3.5"/>} DDL
                </Button>
                <div className="flex-1"/>
                {editable && (
                    <>
                        <label
                            className="inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[10px] font-medium cursor-pointer select-none"
                            title="When ON, an emptied cell writes NULL; when OFF it writes an empty string"
                        >
                            <input
                                type="checkbox"
                                checked={emptyAsNull}
                                onChange={(e) => setEmptyAsNull(e.target.checked)}
                                className="size-3 accent-emerald-500"
                                aria-label="Treat emptied cells as NULL"
                            />
                            Empty = NULL
                        </label>
                        <Button
                            variant="outline"
                            size="sm"
                            className="h-8 gap-1.5 text-xs"
                            onClick={addRow}
                            title="Append a blank row — fill any cells, leave the rest NULL"
                        >
                            <Plus className="size-3.5"/> Add row
                        </Button>
                        <Button
                            variant="outline"
                            size="sm"
                            className="h-8 gap-1.5 text-xs"
                            onClick={discardChanges}
                            disabled={changedCount === 0 || saving}
                            title="Discard every pending edit and reload"
                        >
                            <Undo2 className="size-3.5"/> Discard
                        </Button>
                        <Button
                            size="sm"
                            className="h-8 gap-1.5 text-xs"
                            onClick={() => void saveChanges()}
                            disabled={changedCount === 0 || saving}
                            title={writeMode ? "Apply the pending edits as real SQL" : "Write mode is off — enabling it is asked on click"}
                        >
                            {saving ? (
                                <Loader2 className="size-3.5 animate-spin"/>
                            ) : (
                                <Save className="size-3.5"/>
                            )}
                            Save changes ({changedCount})
                        </Button>
                    </>
                )}
            </div>

            {/* DDL panel — the table's schema content, collapsible. */}
            {ddlOpen && (
                <div className="rounded-md border bg-muted/20 p-2">
                    <div className="mb-1 flex items-center gap-2">
                        <p className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
                            CREATE statements — {table}
                        </p>
                        {ddlText !== null && (
                            <Button
                                variant="ghost"
                                size="sm"
                                className="h-6 gap-1 px-1.5 text-[10px]"
                                onClick={() => {
                                    void navigator.clipboard?.writeText(ddlText).then(() =>
                                        toast({title: "DDL copied", variant: "success"})
                                    );
                                }}
                                title="Copy the DDL"
                            >
                                <Copy className="size-3"/> Copy
                            </Button>
                        )}
                    </div>
                    {ddlLoading ? (
                        <div className="flex items-center gap-2 py-2 text-xs text-muted-foreground">
                            <Loader2 className="size-3 animate-spin"/> Reading DDL…
                        </div>
                    ) : (
                        <pre className="max-h-40 overflow-auto rounded border bg-background p-2 font-mono text-[11px] whitespace-pre-wrap">
                            {ddlText ?? "—"}
                        </pre>
                    )}
                </div>
            )}

            {/* Read-only notice for rowid-less tables. */}
            {!editable && (
                <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-700 dark:text-amber-400">
                    This table has no rowid (WITHOUT ROWID) — browse it here and edit through the SQL view.
                </p>
            )}
            {gridError && (
                <p className="rounded-md border border-red-500/40 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-600 dark:text-red-400">
                    {gridError}
                </p>
            )}

            {/* The grid — ARIA grid roles with the roving-tabindex cell
                navigation (see handleGridKeyDown above): browse-mode
                cells are the focusable <td>s, the open editor is an
                input carrying the SAME data-grid coordinates. */}
            <div className="min-h-0 flex-1 overflow-auto rounded-md border">
                <table className="w-full text-[13px] font-mono" role="grid" aria-label={`${table} data grid`}
                       aria-rowcount={rows.length} ref={gridRef} onKeyDown={handleGridKeyDown}>
                    <thead className="sticky top-0 bg-muted">
                        <tr className="[&>th]:border-b" role="row">
                            <th className="w-10 text-right font-normal text-muted-foreground px-2 py-1 border-b" aria-colindex={1}>#</th>
                            {columns.map((c, colIdx) => (
                                <th key={c} role="columnheader" aria-colindex={colIdx + 2}
                                    className="text-left font-medium px-2 py-1 border-b whitespace-nowrap">
                                    {c}
                                    <span className="ml-1 text-[10px] font-normal italic text-muted-foreground">
                                        {columnTypes[c] || ""}
                                    </span>
                                </th>
                            ))}
                            {editable && <th className="w-8 border-b"/>}
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((row, i) => (
                            <tr
                                key={row.rowid !== null ? `r-${row.rowid}` : `n-${i}`}
                                role="row"
                                aria-rowindex={i + 1}
                                className={cn(
                                    i % 2 === 1 && "bg-muted/30",
                                    row.status === "deleted" && "opacity-50 line-through",
                                    row.status === "new" && "bg-emerald-500/5"
                                )}
                            >
                                <td role="gridcell" aria-colindex={1}
                                    className="text-right text-muted-foreground tabular-nums select-none px-2 py-1 border-b border-border/40">
                                    {row.rowid !== null ? row.rowid : "+"}
                                </td>
                                {columns.map((c, j) => {
                                    const cellEditable = editable && row.status !== "deleted";
                                    const isEditing = editingCell !== null && editingCell.r === i && editingCell.c === j;
                                    const isFocusStop = editingCell === null &&
                                        ((focusCellIdx !== null && focusCellIdx.r === i && focusCellIdx.c === j) ||
                                            (focusCellIdx === null && i === 0 && j === 0));
                                    return (
                                        <td
                                            key={c}
                                            role="gridcell"
                                            aria-colindex={j + 2}
                                            aria-selected={isFocusStop || isEditing}
                                            data-grid-r={i}
                                            data-grid-c={j}
                                            tabIndex={isEditing || isFocusStop ? 0 : -1}
                                            onFocus={() => setFocusCellIdx({r: i, c: j})}
                                            onClick={() => (cellEditable ? beginEdit(i, j) : undefined)}
                                            className={cn(
                                                "border-b border-border/40 px-1 py-0.5 outline-none",
                                                isFocusStop && "ring-1 ring-inset ring-emerald-500/50"
                                            )}
                                        >
                                            {cellEditable && isEditing ? (
                                                <input
                                                    value={row.values[j]}
                                                    onChange={(e) => editCell(i, j, e.target.value)}
                                                    onBlur={() => setEditingCell(null)}
                                                    data-grid-r={i}
                                                    data-grid-c={j}
                                                    className={cn(
                                                        "w-full min-w-24 rounded border-0 bg-transparent px-1 py-0.5 font-mono text-[13px] outline-none",
                                                        "focus:bg-background focus:ring-1 focus:ring-emerald-500/50",
                                                        row.values[j] !== row.original[j] && "bg-amber-500/10",
                                                        row.wasNull[j] && row.values[j] === row.original[j] && "italic text-muted-foreground"
                                                    )}
                                                    placeholder={row.wasNull[j] ? "NULL" : ""}
                                                    aria-label={`${table} row ${row.rowid ?? "new"} column ${c}`}
                                                />
                                            ) : (
                                                <span
                                                    className={cn(
                                                        "block px-1",
                                                        row.wasNull[j] && "italic text-muted-foreground",
                                                        cellEditable && "cursor-text",
                                                        row.values[j] !== row.original[j] && "bg-amber-500/10"
                                                    )}
                                                    title={row.wasNull[j] && row.values[j] === row.original[j] ? "NULL — press Enter to edit" : undefined}
                                                >
                                                    {row.wasNull[j] && row.values[j] === row.original[j] ? "NULL" : row.values[j]}
                                                </span>
                                            )}
                                        </td>
                                    );
                                })}
                                {editable && (
                                    <td className="border-b border-border/40 text-center">
                                        <button
                                            type="button"
                                            onClick={() => toggleRowDeleted(i)}
                                            className="rounded p-1 text-muted-foreground/60 hover:bg-red-500/10 hover:text-red-500"
                                            aria-label={row.status === "deleted" ? "Restore this row" : "Delete this row"}
                                            title={row.status === "deleted" ? "Restore this row" : "Delete this row (applies on Save)"}
                                        >
                                            <Trash2 className="size-3"/>
                                        </button>
                                    </td>
                                )}
                            </tr>
                        ))}
                        {rows.length === 0 && !loading && (
                            <tr>
                                <td colSpan={columns.length + 2} className="px-3 py-6 text-center text-xs text-muted-foreground">
                                    <Database className="mx-auto mb-1 size-4 opacity-50"/>
                                    No rows in the first 200 of {table}.
                                </td>
                            </tr>
                        )}
                    </tbody>
                </table>
            </div>

            {/* Footnote — the GUI compiles to SQL; nothing hidden. */}
            <p className="shrink-0 text-[10px] text-muted-foreground">
                GUI edits compile to plain SQL (UPDATE by rowid / INSERT / DELETE) and run through the same
                write-mode connection as the SQL view — first 200 rows shown per load.
                {changedCount > 0 && (
                    <Badge variant="secondary" className="ml-1.5 text-[9px]">
                        {changedCount} pending change{changedCount === 1 ? "" : "s"}
                    </Badge>
                )}
            </p>
        </div>
    );
}
