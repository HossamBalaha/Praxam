"use client";

import * as React from "react";
import {
    Copy,
    Database,
    Download,
    GitCompare,
    KeyRound,
    Link2,
    Link2Off,
    Plus,
    Save,
    Trash2,
} from "lucide-react";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Badge} from "@/components/ui/badge";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {Textarea} from "@/components/ui/textarea";
import {useToast} from "@/hooks/use-toast";
import {cn} from "@/lib/utils";
import {
    BuildMigrationStatements,
    createStarterModel,
    DiffSchemaModels,
    exportSchemaDdl,
    importSchemaDdl,
    migrateSchemaDialect,
    schemaColumnTypes,
    schemaRelations,
    schemaTypeKeyword,
    type SchemaDesignerColumn,
    type SchemaDesignerModel,
    type SchemaDesignerTable,
    type SchemaDialect,
} from "@/lib/schema-designer-model";

/**
 * schema-designer.tsx — the Schema Designer workbench (Tools ▸
 * Workbenches ▸ Schema Designer…): a drag-and-drop ER canvas over the
 * pure model in lib/schema-designer-model.ts.
 *
 *   · draggable table cards — column rows with PK / FK / UNIQUE badges
 *     (click PK or UQ to toggle, click the FK chip to clear the edge);
 *   · add / rename / delete table and column, per-column type dropdown
 *     (the dialect's own keyword family);
 *   · drag a column ONTO another column to create the FK edge (rendered
 *     as a bezier between the two rows);
 *   · the SQLite ⇄ DuckDB dialect toggle (pure model migration);
 *   · DDL IMPORT (a textarea fed through the shared sql-schema-parser)
 *     and DDL EXPORT with copy + download.
 *
 * The dialog follows the anonymize-dialog pattern (open/onOpenChange;
 * mounted once by menu-bar.tsx next to the Docker/SSH panels).
 */

/** The card geometry the canvas + the bezier anchors share. */
const CARD_WIDTH = 232;
const CARD_HEADER_HEIGHT = 34;
const CARD_ROW_HEIGHT = 30;

/** The mime type a column drag carries (the FK edge's source end). */
const COLUMN_DRAG_MIME = "application/x-praxam-schema-column";

/** A unique table name for the Add-table button (table_N, collision-free). */
function nextTableName(model: SchemaDesignerModel): string {
    // The existing table_N names decide the next free index.
    const used = new Set(model.tables.map((t) => t.name));
    let n = model.tables.length + 1;
    while (used.has(`table_${n}`)) n++;
    return `table_${n}`;
}

/** A unique column name inside a table (col_N, collision-free). */
function nextColumnName(table: SchemaDesignerTable): string {
    // The existing col_N names decide the next free index.
    const used = new Set(table.columns.map((c) => c.name));
    let n = table.columns.length + 1;
    while (used.has(`col_${n}`)) n++;
    return `col_${n}`;
}

/** The type dropdown's keyword label a canonical type shows. */
function typeLabel(dialect: SchemaDialect, type: SchemaDesignerColumn["type"]): string {
    return schemaTypeKeyword(dialect, type);
}

export function SchemaDesignerDialog({open, onOpenChange}: {open: boolean; onOpenChange: (v: boolean) => void}) {
    const {toast} = useToast();
    // The live document (seeded once; the dialog keeps it across opens).
    const [model, setModel] = React.useState<SchemaDesignerModel>(() => createStarterModel("sqlite"));
    // The table card being dragged (null = none) — pointer-drag state (baseX/baseY = the scroll container's viewport origin at grab time).
    const [dragging, setDragging] = React.useState<{table: string; grabX: number; grabY: number; baseX: number; baseY: number} | null>(null);
    // The FK drop target row highlight (the column drag's hover feedback).
    const [dropTarget, setDropTarget] = React.useState<string | null>(null);
    // The import textarea's live text (applied on Import).
    const [importText, setImportText] = React.useState("");
    // The BASELINE — the model as the last DDL import stored it. Every
    // canvas edit after that becomes a migration diff against it (the
    // Migration panel below); "Set current as baseline" re-anchors it.
    const [baseline, setBaseline] = React.useState<SchemaDesignerModel | null>(null);
    // The exported DDL (recomputed from the model on every change).
    const ddl = React.useMemo(() => exportSchemaDdl(model), [model]);
    // The detected changes + generated ALTER statements (baseline → live).
    const migrationChanges = React.useMemo(() => (baseline ? DiffSchemaModels(baseline, model) : []), [baseline, model]);
    const migrationStatements = React.useMemo(() => (baseline ? BuildMigrationStatements(baseline, model, model.dialect) : []), [baseline, model]);

    /* ── table-card dragging — pointer events on the header ─────── */
    React.useEffect(() => {
        if (!dragging) return;
        // The window-level listeners survive leaving the card's bounds.
        const onMove = (e: PointerEvent) => {
            // The card tracks the pointer: pointer − the grab offset − the container's origin (clamped to the canvas).
            const nextX = Math.max(0, e.clientX - dragging.grabX - dragging.baseX);
            const nextY = Math.max(0, e.clientY - dragging.grabY - dragging.baseY);
            setModel((prev) => ({...prev, tables: prev.tables.map((t) => (t.name === dragging.table ? {...t, position: {x: nextX, y: nextY}} : t))}));
        };
        const onUp = () => setDragging(null);
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
        return () => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
        };
    }, [dragging]);

    /** Begin a card drag (the header's pointer-down — buttons inside stop propagation). */
    const beginCardDrag = (table: string, e: React.PointerEvent) => {
        // The card's current canvas position rides along so the grab point never jumps.
        const card = model.tables.find((t) => t.name === table);
        if (!card) return;
        const canvas = (e.currentTarget as HTMLElement).closest("[data-schema-canvas-scroll]") as HTMLElement | null;
        const rect = canvas?.getBoundingClientRect();
        if (!rect) return;
        setDragging({table, grabX: e.clientX - (rect.left + card.position.x), grabY: e.clientY - (rect.top + card.position.y), baseX: rect.left, baseY: rect.top});
    };

    /* ── model edits — every mutation is a pure map over the model ── */

    /** Add a fresh table card (staggered so it never lands on an existing one). */
    const addTable = () => {
        setModel((prev) => {
            // The new card's position: a diagonal cascade past the last card.
            const last = prev.tables[prev.tables.length - 1];
            const position = last ? {x: last.position.x + 260, y: last.position.y + 60} : {x: 24, y: 24};
            const name = nextTableName(prev);
            const intType = prev.dialect === "sqlite" ? "integer" : "int";
            const textType = prev.dialect === "sqlite" ? "text" : "varchar";
            return {...prev, tables: [...prev.tables, {name, columns: [{name: "id", type: intType, pk: true, unique: false, nullable: false}, {name: "name", type: textType, pk: false, unique: false, nullable: true}], position}]};
        });
    };

    /** Rename a table (the FK references follow — the edges never dangle). */
    const renameTable = (oldName: string, next: string) => {
        const name = next.trim();
        if (!name || name === oldName) return;
        setModel((prev) => ({...prev, tables: prev.tables.map((t) => (t.name === oldName ? {...t, name} : t)).map((t) => ({...t, columns: t.columns.map((c) => (c.fk?.table === oldName ? {...c, fk: {...c.fk, table: name}} : c))}))}));
    };

    /** Delete a table (every FK edge pointing at it is cleared). */
    const deleteTable = (name: string) => {
        setModel((prev) => ({...prev, tables: prev.tables.filter((t) => t.name !== name).map((t) => ({...t, columns: t.columns.map((c) => (c.fk?.table === name ? {...c, fk: undefined} : c))}))}));
    };

    /** Add a column to a table. */
    const addColumn = (tableName: string) => {
        setModel((prev) => ({...prev, tables: prev.tables.map((t) => {
            if (t.name !== tableName) return t;
            const type = prev.dialect === "sqlite" ? "text" : "varchar";
            return {...t, columns: [...t.columns, {name: nextColumnName(t), type, pk: false, unique: false, nullable: true}]};
        })}));
    };

    /** Patch one column of a table (the single edit entry every row control uses). */
    const patchColumn = (tableName: string, columnName: string, patch: Partial<SchemaDesignerColumn> & {fk?: {table: string; column: string} | undefined}) => {
        setModel((prev) => ({...prev, tables: prev.tables.map((t) => (t.name !== tableName ? t : {...t, columns: t.columns.map((c) => (c.name === columnName ? {...c, ...patch} : c))}))}));
    };

    /** Rename a column (every FK reference to it follows). */
    const renameColumn = (tableName: string, oldName: string, next: string) => {
        const name = next.trim();
        if (!name || name === oldName) return;
        setModel((prev) => ({...prev, tables: prev.tables.map((t) => ({...t, columns: t.columns.map((c) => {
            if (t.name === tableName && c.name === oldName) return {...c, name};
            // The referencing FK columns follow the rename.
            if (c.fk?.table === tableName && c.fk.column === oldName) return {...c, fk: {...c.fk, column: name}};
            return c;
        })}))}));
    };

    /** Delete a column (edges from it die with it). */
    const deleteColumn = (tableName: string, columnName: string) => {
        setModel((prev) => ({...prev, tables: prev.tables.map((t) => (t.name !== tableName ? t : {...t, columns: t.columns.filter((c) => c.name !== columnName)}))}));
    };

    /** Flip the dialect (the pure migration — every column stays in-family). */
    const flipDialect = (next: SchemaDialect) => {
        if (next === model.dialect) return;
        setModel((prev) => migrateSchemaDialect(prev, next));
        toast({title: `Dialect switched to ${next === "sqlite" ? "SQLite" : "DuckDB"}`, description: "Every column's type migrated to the new dialect's family.", variant: "success"});
    };

    /** Import the textarea's DDL (same-named tables keep their canvas position). */
    const runImport = () => {
        if (!importText.trim()) {
            toast({title: "Nothing to import", description: "Paste CREATE TABLE statements first.", variant: "destructive"});
            return;
        }
        // The current positions survive for tables that keep their name.
        const keep = new Map(model.tables.map((t) => [t.name, t.position]));
        const {model: imported, skipped} = importSchemaDdl(importText, model.dialect, keep);
        if (imported.tables.length === 0) {
            toast({title: "No tables found", description: "The parser found no CREATE TABLE statement in the text.", variant: "destructive"});
            return;
        }
        setModel(imported);
        // the imported DDL becomes the BASELINE — the migration diff's
        // "before" (every later canvas edit shows up against it).
        setBaseline(imported);
        toast({title: `Imported ${imported.tables.length} table${imported.tables.length === 1 ? "" : "s"}`, description: skipped.length > 0 ? `Skipped: ${skipped.join(", ")}.` : "Every CREATE TABLE statement became a card.", variant: "success"});
    };

    /** Copy the exported DDL to the clipboard. */
    const copyDdl = async () => {
        if (!ddl.trim()) return;
        try {
            await navigator.clipboard.writeText(ddl);
            toast({title: "DDL copied", description: `${model.tables.length} CREATE TABLE statement${model.tables.length === 1 ? "" : "s"} (${model.dialect}).`, variant: "success"});
        } catch (err) {
            toast({title: "Could not copy", description: (err as Error).message, variant: "destructive"});
        }
    };

    /** Download the exported DDL as a .sql file. */
    const downloadDdl = () => {
        if (!ddl.trim()) return;
        // The anonymize-dialog download path: a revoked blob URL anchor click.
        const blob = new Blob([ddl], {type: "application/sql"});
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `schema-${model.dialect}.sql`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(a.href);
        toast({title: "Schema downloaded", description: `schema-${model.dialect}.sql`, variant: "success"});
    };

    /** Copy the generated migration script to the clipboard. */
    const copyMigration = async () => {
        if (migrationStatements.length === 0) return;
        try {
            await navigator.clipboard.writeText(migrationStatements.join("\n"));
            toast({title: "Migration script copied", description: `${migrationStatements.length} line${migrationStatements.length === 1 ? "" : "s"} (${model.dialect}) — review before running.`, variant: "success"});
        } catch (err) {
            toast({title: "Could not copy", description: (err as Error).message, variant: "destructive"});
        }
    };

    /** Download the generated migration script as a .sql file. */
    const downloadMigration = () => {
        if (migrationStatements.length === 0) return;
        const blob = new Blob([migrationStatements.join("\n") + "\n"], {type: "application/sql"});
        const a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = `migration-${model.dialect}.sql`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(a.href);
        toast({title: "Migration script downloaded", description: `migration-${model.dialect}.sql — statements are never executed by the designer.`, variant: "success"});
    };

    /* ── the bezier anchors (card geometry + the column row index) ── */

    /** One card's column-row anchor point ({x, y} in canvas coordinates). */
    const columnAnchor = (tableName: string, columnName: string): {x: number; y: number; side: "left" | "right"} | null => {
        const table = model.tables.find((t) => t.name === tableName);
        if (!table) return null;
        const rowIndex = table.columns.findIndex((c) => c.name === columnName);
        if (rowIndex < 0) return null;
        return {x: table.position.x, y: table.position.y + CARD_HEADER_HEIGHT + rowIndex * CARD_ROW_HEIGHT + CARD_ROW_HEIGHT / 2, side: "left"};
    };

    /** The bezier path of one relation (null when an endpoint vanished). */
    const relationPath = (relation: {fromTable: string; fromColumn: string; toTable: string; toColumn: string}): string | null => {
        const fromTable = model.tables.find((t) => t.name === relation.fromTable);
        const toTable = model.tables.find((t) => t.name === relation.toTable);
        if (!fromTable || !toTable) return null;
        const from = columnAnchor(relation.fromTable, relation.fromColumn);
        // A dangling FK (the referenced column was renamed away) still draws to the table's header.
        const to = columnAnchor(relation.toTable, relation.toColumn) ?? {x: toTable.position.x + CARD_WIDTH / 2, y: toTable.position.y + CARD_HEADER_HEIGHT / 2, side: "left" as const};
        if (!from) return null;
        // Each endpoint attaches to the edge of its card FACING the other card.
        const fromRight = toTable.position.x >= fromTable.position.x + CARD_WIDTH;
        const x1 = fromRight ? fromTable.position.x + CARD_WIDTH : fromTable.position.x;
        const x2 = fromRight ? toTable.position.x : toTable.position.x + CARD_WIDTH;
        // The horizontal control offset — a third of the gap, at least 40px.
        const dx = Math.max(40, Math.abs(x2 - x1) / 3);
        const c1x = fromRight ? x1 + dx : x1 - dx;
        const c2x = fromRight ? x2 - dx : x2 + dx;
        return `M ${x1} ${from.y} C ${c1x} ${from.y}, ${c2x} ${to.y}, ${x2} ${to.y}`;
    };

    // The canvas bounds — every card fully inside, plus a scroll margin.
    const canvasWidth = Math.max(800, ...model.tables.map((t) => t.position.x + CARD_WIDTH + 48));
    const canvasHeight = Math.max(420, ...model.tables.map((t) => t.position.y + CARD_HEADER_HEIGHT + Math.max(1, t.columns.length) * CARD_ROW_HEIGHT + 48));
    // The derived FK edges (the SVG layer's source list).
    const relations = schemaRelations(model);

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[88vh] flex-col sm:max-w-6xl">
                <DialogHeader>
                    <DialogTitle className="flex flex-wrap items-center gap-2 pr-8">
                        <Database className="size-4 shrink-0 text-emerald-500"/>
                        Schema Designer
                        <Badge variant="secondary" className="text-[10px]">{model.dialect === "sqlite" ? "SQLite" : "DuckDB"}</Badge>
                        <Badge variant="outline" className="text-[10px]">{model.tables.length} table{model.tables.length === 1 ? "" : "s"}</Badge>
                        <Badge variant="outline" className="text-[10px]">{relations.length} relation{relations.length === 1 ? "" : "s"}</Badge>
                    </DialogTitle>
                    <DialogDescription>
                        Drag the cards, edit columns, drag a column onto another column to draw a foreign key, then import or export DDL. Everything stays local in your browser.
                    </DialogDescription>
                </DialogHeader>

                {/* ── the toolbar: dialect toggle + add table ── */}
                <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex overflow-hidden rounded-md border" role="group" aria-label="The DDL dialect">
                        {(["sqlite", "duckdb"] as SchemaDialect[]).map((dialect) => (
                            <button
                                key={dialect}
                                type="button"
                                onClick={() => flipDialect(dialect)}
                                className={cn("px-3 py-1 text-xs font-medium transition-colors", model.dialect === dialect ? "bg-emerald-500/15 text-emerald-600 dark:text-emerald-400" : "text-muted-foreground hover:bg-foreground/5")}
                                title={dialect === "sqlite" ? "INTEGER / TEXT / REAL / BLOB / BOOLEAN / DATE / TIMESTAMP / JSON" : "INT / BIGINT / VARCHAR / DOUBLE / DECIMAL / STRUCT / DATE / TIMESTAMP"}
                            >
                                {dialect === "sqlite" ? "SQLite" : "DuckDB"}
                            </button>
                        ))}
                    </div>
                    <Button size="sm" variant="outline" className="h-7 gap-1.5 text-xs" onClick={addTable} title="Add a new table card to the canvas">
                        <Plus className="size-3"/> Add table
                    </Button>
                    <p className="ml-auto text-[10px] text-muted-foreground">
                        drag a column onto another column to create a foreign key · click PK / UQ to toggle · click an FK chip to clear it
                    </p>
                </div>

                {/* ── the ER canvas (cards + the bezier edges) ── */}
                <div data-schema-canvas-scroll className="min-h-0 flex-1 overflow-auto rounded-md border bg-muted/20" aria-label="The schema canvas">
                    <div className="relative" style={{width: `${canvasWidth}px`, height: `${canvasHeight}px`}}>
                        {/* The FK edges — an SVG under the cards, pointer-transparent. */}
                        <svg className="pointer-events-none absolute inset-0" width={canvasWidth} height={canvasHeight} aria-hidden="true">
                            {relations.map((relation, i) => {
                                // The path (a vanished endpoint draws nothing).
                                const path = relationPath(relation);
                                if (!path) return null;
                                const dangling = model.tables.find((t) => t.name === relation.toTable)?.columns.some((c) => c.name === relation.toColumn) !== true;
                                return (
                                    <g key={`rel-${i}`}>
                                        <path d={path} fill="none" stroke="rgba(16,185,129,0.65)" strokeWidth={1.75} strokeDasharray={dangling ? "4 4" : undefined}/>
                                    </g>
                                );
                            })}
                        </svg>
                        {/* The table cards. */}
                        {model.tables.map((table) => (
                            <div
                                key={table.name}
                                className="absolute z-10 rounded-md border bg-popover shadow-md"
                                style={{left: `${table.position.x}px`, top: `${table.position.y}px`, width: `${CARD_WIDTH}px`}}
                                aria-label={`Table ${table.name}`}
                            >
                                {/* The header — the drag handle + rename + delete. */}
                                <div
                                    className="flex h-[34px] cursor-grab items-center gap-1 rounded-t-md border-b bg-muted/60 px-2 active:cursor-grabbing"
                                    onPointerDown={(e) => beginCardDrag(table.name, e)}
                                    title="Drag to move the card"
                                >
                                    <Database className="size-3 shrink-0 text-emerald-500"/>
                                    <input
                                        value={table.name}
                                        onChange={(e) => renameTable(table.name, e.target.value)}
                                        onPointerDown={(e) => e.stopPropagation()}
                                        className="h-6 min-w-0 flex-1 rounded-sm border-none bg-transparent px-1 text-xs font-semibold outline-none focus:bg-background focus:ring-1 focus:ring-emerald-500"
                                        aria-label={`Table name ${table.name}`}
                                        spellCheck={false}
                                    />
                                    <button
                                        type="button"
                                        onClick={() => deleteTable(table.name)}
                                        onPointerDown={(e) => e.stopPropagation()}
                                        className="rounded-sm p-1 text-muted-foreground opacity-60 transition-opacity hover:bg-destructive/10 hover:text-destructive hover:opacity-100"
                                        title={`Delete the ${table.name} table and its edges`}
                                    >
                                        <Trash2 className="size-3"/>
                                    </button>
                                </div>
                                {/* The column rows. */}
                                {table.columns.map((column) => {
                                    // The row's identity for the drop-target highlight.
                                    const rowKey = `${table.name}.${column.name}`;
                                    return (
                                        <div
                                            key={rowKey}
                                            className={cn("flex items-center gap-1 border-b px-1.5 last:border-b-0", dropTarget === rowKey && "bg-emerald-500/15")}
                                            style={{height: `${CARD_ROW_HEIGHT}px`}}
                                            onDragOver={(e) => {
                                                // Accepting the column drag marks this row as the FK target.
                                                if (e.dataTransfer.types.includes(COLUMN_DRAG_MIME)) {
                                                    e.preventDefault();
                                                    setDropTarget(rowKey);
                                                }
                                            }}
                                            onDragLeave={() => setDropTarget((prev) => (prev === rowKey ? null : prev))}
                                            onDrop={(e) => {
                                                // The FK edge lands: the dragged column references THIS column.
                                                e.preventDefault();
                                                setDropTarget(null);
                                                const raw = e.dataTransfer.getData(COLUMN_DRAG_MIME);
                                                if (!raw) return;
                                                try {
                                                    const source = JSON.parse(raw) as {table: string; column: string};
                                                    if (source.table === table.name && source.column === column.name) return;
                                                    patchColumn(source.table, source.column, {fk: {table: table.name, column: column.name}});
                                                    toast({title: "Foreign key created", description: `${source.table}.${source.column} → ${table.name}.${column.name}`, variant: "success"});
                                                } catch {
                                                    /* a foreign payload is ignored */
                                                }
                                            }}
                                        >
                                            {/* The badges — PK / UQ toggle on click. */}
                                            <button
                                                type="button"
                                                onClick={() => patchColumn(table.name, column.name, {pk: !column.pk})}
                                                className={cn("shrink-0 rounded px-1 text-[9px] font-bold transition-colors", column.pk ? "bg-amber-500/20 text-amber-600 dark:text-amber-400" : "text-muted-foreground/40 hover:bg-foreground/10")}
                                                title={column.pk ? "Primary key — click to remove" : "Mark this column as a primary key"}
                                            >
                                                PK
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => patchColumn(table.name, column.name, {unique: !column.unique})}
                                                className={cn("shrink-0 rounded px-1 text-[9px] font-bold transition-colors", column.unique ? "bg-violet-500/20 text-violet-600 dark:text-violet-400" : "text-muted-foreground/40 hover:bg-foreground/10")}
                                                title={column.unique ? "UNIQUE constraint — click to remove" : "Add a UNIQUE constraint"}
                                            >
                                                UQ
                                            </button>
                                            {/* The FK chip — the edge's source handle (draggable) + clear. */}
                                            {column.fk ? (
                                                <span
                                                    draggable
                                                    onDragStart={(e) => {
                                                        // The edge's source end rides the drag payload.
                                                        e.dataTransfer.setData(COLUMN_DRAG_MIME, JSON.stringify({table: table.name, column: column.name}));
                                                        e.dataTransfer.effectAllowed = "link";
                                                    }}
                                                    className="inline-flex shrink-0 cursor-grab items-center gap-0.5 rounded bg-icon-info/15 px-1 text-[9px] font-semibold text-icon-info dark:text-icon-info active:cursor-grabbing"
                                                    title={`Foreign key → ${column.fk.table}.${column.fk.column} — drag onto a column to re-point, click ✕ to clear`}
                                                >
                                                    <Link2 className="size-2.5"/>
                                                    <button
                                                        type="button"
                                                        onClick={() => patchColumn(table.name, column.name, {fk: undefined})}
                                                        className="rounded-sm px-0.5 hover:bg-foreground/10"
                                                        title={`Clear the foreign key (${column.name} → ${column.fk.table}.${column.fk.column})`}
                                                    >
                                                        <Link2Off className="size-2.5"/>
                                                    </button>
                                                </span>
                                            ) : (
                                                /* The plain column name is the drag handle for a NEW edge. */
                                                <span
                                                    draggable
                                                    onDragStart={(e) => {
                                                        e.dataTransfer.setData(COLUMN_DRAG_MIME, JSON.stringify({table: table.name, column: column.name}));
                                                        e.dataTransfer.effectAllowed = "link";
                                                    }}
                                                    className="shrink-0 cursor-grab text-muted-foreground/30 hover:text-muted-foreground"
                                                    title="Drag onto another column to create a foreign key"
                                                >
                                                    <KeyRound className="size-2.5"/>
                                                </span>
                                            )}
                                            {/* The name — inline-editable (referencing FKs follow renames). */}
                                            <input
                                                value={column.name}
                                                onChange={(e) => renameColumn(table.name, column.name, e.target.value)}
                                                className="h-6 min-w-0 flex-1 rounded-sm border-none bg-transparent px-1 font-mono text-[11px] outline-none focus:bg-background focus:ring-1 focus:ring-emerald-500"
                                                aria-label={`Column name ${table.name}.${column.name}`}
                                                spellCheck={false}
                                            />
                                            {/* The type dropdown (the dialect's own family). */}
                                            <Select
                                                value={column.type}
                                                onValueChange={(v) => patchColumn(table.name, column.name, {type: v as SchemaDesignerColumn["type"]})}
                                            >
                                                <SelectTrigger className="h-6 w-[86px] shrink-0 rounded-sm border-none bg-muted/50 px-1 text-[10px] font-mono" aria-label={`Type of ${table.name}.${column.name}`}>
                                                    <SelectValue/>
                                                </SelectTrigger>
                                                <SelectContent>
                                                    {schemaColumnTypes(model.dialect).map((type) => (
                                                        <SelectItem key={type} value={type} className="text-[11px] font-mono">{typeLabel(model.dialect, type)}</SelectItem>
                                                    ))}
                                                </SelectContent>
                                            </Select>
                                            {/* Nullable + delete. */}
                                            <button
                                                type="button"
                                                onClick={() => patchColumn(table.name, column.name, {nullable: !column.nullable})}
                                                className={cn("shrink-0 rounded px-0.5 text-[8px] font-bold transition-colors", column.nullable ? "text-muted-foreground/40 hover:bg-foreground/10" : "bg-rose-500/15 text-rose-600 dark:text-rose-400")}
                                                title={column.nullable ? "Nullable — click to require a value (NOT NULL)" : "NOT NULL — click to allow NULLs"}
                                            >
                                                NN
                                            </button>
                                            <button
                                                type="button"
                                                onClick={() => deleteColumn(table.name, column.name)}
                                                className="shrink-0 rounded-sm p-0.5 text-muted-foreground/40 hover:bg-destructive/10 hover:text-destructive hover:opacity-100"
                                                title={`Delete the ${column.name} column`}
                                            >
                                                <Trash2 className="size-2.5"/>
                                            </button>
                                        </div>
                                    );
                                })}
                                {/* The add-column row. */}
                                <button
                                    type="button"
                                    onClick={() => addColumn(table.name)}
                                    className="flex w-full items-center gap-1 px-2 py-1 text-[10px] text-muted-foreground transition-colors hover:bg-foreground/5"
                                    title="Add a column to this table"
                                >
                                    <Plus className="size-2.5"/> column
                                </button>
                            </div>
                        ))}
                        {/* The empty canvas affordance. */}
                        {model.tables.length === 0 && (
                            <div className="absolute inset-0 flex items-center justify-center">
                                <p className="text-xs text-muted-foreground">No tables — Add table or import DDL below.</p>
                            </div>
                        )}
                    </div>
                </div>

                {/* ── the import / export strip ── */}
                <div className="grid gap-2 md:grid-cols-2">
                    {/* The import half. */}
                    <div className="space-y-1.5">
                        <p className="flex items-center gap-1.5 text-xs font-medium">
                            <Database className="size-3 text-emerald-500"/> Import DDL
                        </p>
                        <Textarea
                            value={importText}
                            onChange={(e) => setImportText(e.target.value)}
                            placeholder={'Paste CREATE TABLE statements…\n\nCREATE TABLE "users" (\n    "id" INTEGER PRIMARY KEY,\n    "email" TEXT NOT NULL UNIQUE\n);'}
                            className="min-h-24 w-full rounded-md border bg-muted/30 p-2 font-mono text-xs"
                            aria-label="The DDL to import"
                            spellCheck={false}
                        />
                        <Button size="sm" variant="outline" className="h-7 gap-1.5 text-xs" onClick={runImport} title="Parse the DDL through the shared SQL schema parser and replace the canvas">
                            <Plus className="size-3"/> Import (replaces the canvas)
                        </Button>
                    </div>
                    {/* The export half. */}
                    <div className="space-y-1.5">
                        <p className="flex items-center gap-1.5 text-xs font-medium">
                            <Copy className="size-3 text-emerald-500"/> Exported DDL ({model.dialect === "sqlite" ? "SQLite" : "DuckDB"})
                        </p>
                        <Textarea
                            readOnly
                            value={ddl}
                            className="min-h-24 w-full rounded-md border bg-muted/30 p-2 font-mono text-xs"
                            aria-label="The exported DDL"
                            spellCheck={false}
                        />
                        <div className="flex gap-2">
                            <Button size="sm" variant="outline" className="h-7 gap-1.5 text-xs" onClick={copyDdl} disabled={!ddl.trim()} title="Copy the DDL to the clipboard">
                                <Copy className="size-3"/> Copy
                            </Button>
                            <Button size="sm" className="h-7 gap-1.5 text-xs" onClick={downloadDdl} disabled={!ddl.trim()} title="Download the DDL as a .sql file">
                                <Download className="size-3"/> Download
                            </Button>
                        </div>
                    </div>
                </div>

                {/* ── the Migration panel — the diff of the live canvas
                    against the BASELINE (the last DDL import), rendered as
                    ALTER statements. Pure generation: the designer never
                    executes anything; review, copy or save the script and
                    apply it to the real database yourself. */}
                <div className="rounded-md border" data-testid="schema-migration-panel">
                    <div className="flex flex-wrap items-center gap-2 border-b bg-muted/40 px-2 py-1.5">
                        <GitCompare className="size-3.5 text-emerald-500"/>
                        <p className="text-xs font-medium">Migration</p>
                        {baseline ? (
                            <Badge variant="outline" className="text-[10px]">
                                baseline: {baseline.tables.length} table{baseline.tables.length === 1 ? "" : "s"}
                            </Badge>
                        ) : (
                            <Badge variant="outline" className="text-[10px]">no baseline yet</Badge>
                        )}
                        <Badge variant="outline" className="text-[10px]">{migrationChanges.length} change{migrationChanges.length === 1 ? "" : "s"}</Badge>
                        <div className="ml-auto flex gap-1.5">
                            <Button
                                size="sm"
                                variant="outline"
                                className="h-6 px-2 text-[10px] gap-1"
                                onClick={() => setBaseline(model)}
                                title="Anchor the diff here — the current canvas becomes the new baseline (the change list empties until you edit again)"
                            >
                                <Save className="size-3"/> Set current as baseline
                            </Button>
                            <Button
                                size="sm"
                                variant="ghost"
                                className="h-6 px-2 text-[10px] gap-1"
                                disabled={!baseline}
                                onClick={() => setBaseline(null)}
                                title="Stop diffing — drop the stored baseline"
                            >
                                <Trash2 className="size-3"/> Clear baseline
                            </Button>
                        </div>
                    </div>
                    {!baseline ? (
                        <p className="px-3 py-2 text-xs text-muted-foreground">
                            Paste a CREATE TABLE dump below and press Import — the imported DDL is stored as the
                            baseline, and every edit you make on the canvas afterwards is listed here with its
                            ALTER statement (SQLite / DuckDB dialect notes included).
                        </p>
                    ) : migrationChanges.length === 0 ? (
                        <p className="px-3 py-2 text-xs text-muted-foreground">
                            The canvas matches the baseline — no changes detected.
                        </p>
                    ) : (
                        <div className="space-y-2 px-2 py-2">
                            {/* the detected changes table */}
                            <div className="max-h-40 overflow-auto rounded-md border">
                                <table className="w-full text-xs" aria-label="Detected schema changes">
                                    <thead className="sticky top-0 bg-muted">
                                    <tr className="[&>th]:border-b [&>th]:py-1 text-left text-[10px] uppercase tracking-wider text-muted-foreground">
                                        <th className="px-2 font-normal">Change</th>
                                        <th className="px-2 font-normal">Table</th>
                                        <th className="px-2 font-normal">Detail</th>
                                    </tr>
                                    </thead>
                                    <tbody>
                                    {migrationChanges.map((change, i) => (
                                        <tr key={`${change.kind}-${change.table}-${i}`} className="[&>td]:border-b [&>td]:py-1">
                                            <td className="px-2">
                                                <Badge
                                                    variant="outline"
                                                    className={
                                                        change.kind === "table-dropped" || change.kind === "column-dropped"
                                                            ? "text-[10px] text-red-600 dark:text-red-400"
                                                            : change.kind === "column-rename" || change.kind === "column-type"
                                                                ? "text-[10px] text-amber-600 dark:text-amber-400"
                                                                : "text-[10px] text-emerald-600 dark:text-emerald-400"
                                                    }
                                                >
                                                    {change.kind}
                                                </Badge>
                                            </td>
                                            <td className="px-2 font-mono">{change.table}</td>
                                            <td className="px-2 text-muted-foreground">{change.detail}</td>
                                        </tr>
                                    ))}
                                    </tbody>
                                </table>
                            </div>
                            {/* the generated statements — read-only, copyable, saveable */}
                            <Textarea
                                readOnly
                                value={migrationStatements.join("\n")}
                                className="min-h-24 w-full rounded-md border bg-muted/30 p-2 font-mono text-xs"
                                aria-label="The generated migration statements"
                                spellCheck={false}
                            />
                            <div className="flex gap-2">
                                <Button size="sm" variant="outline" className="h-7 gap-1.5 text-xs" onClick={() => void copyMigration()} title="Copy the generated statements to the clipboard">
                                    <Copy className="size-3"/> Copy
                                </Button>
                                <Button size="sm" className="h-7 gap-1.5 text-xs" onClick={downloadMigration} title="Download the migration script as a .sql file">
                                    <Download className="size-3"/> Save as file
                                </Button>
                                <p className="ml-auto self-center text-[10px] text-muted-foreground">
                                    statements are never executed — review and apply them yourself
                                </p>
                            </div>
                        </div>
                    )}
                </div>
            </DialogContent>
        </Dialog>
    );
}
