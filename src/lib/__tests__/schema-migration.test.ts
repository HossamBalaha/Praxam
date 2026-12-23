/**
 * schema-migration.test.ts — the Schema Designer's diff-based migration
 * builder (src/lib/schema-designer-model.ts): DiffSchemaModels (tables
 * and columns added / dropped, type + nullability changes, best-effort
 * same-position+close-name renames) and BuildMigrationStatements (the
 * added tables' CREATE TABLE in the export's exact shape, DROP TABLE,
 * ADD / DROP COLUMN with the SQLite version note, the ALTER COLUMN
 * comment + note lines, and the rename suggestion comment).
 */
import {describe, expect, it} from "vitest";
import {
    BuildMigrationStatements,
    createStarterModel,
    DiffSchemaModels,
    exportSchemaDdl,
    importSchemaDdl,
    type SchemaDesignerModel,
} from "@/lib/schema-designer-model";

/** A small hand-built model (positions are designer state, never diffed). */
function model(tables: Array<{name: string; columns: Array<[string, string, boolean?]>}>, dialect: "sqlite" | "duckdb" = "sqlite"): SchemaDesignerModel {
    return {
        dialect,
        tables: tables.map((table) => ({
            name: table.name,
            columns: table.columns.map(([name, type, nullable]) => ({
                name,
                type: type as SchemaDesignerModel["tables"][number]["columns"][number]["type"],
                pk: false,
                unique: false,
                nullable: nullable ?? true,
            })),
            position: {x: 0, y: 0},
        })),
    };
}

/** The classic baseline → after fixture pair. */
function fixture(): {before: SchemaDesignerModel; after: SchemaDesignerModel} {
    return {
        before: model([
            {name: "users", columns: [["id", "integer", false], ["email", "text"], ["nam", "text"], ["age", "integer"]]},
            {name: "legacy", columns: [["id", "integer"]]},
        ]),
        after: model([
            {name: "users", columns: [["id", "integer", false], ["email", "text"], ["name", "text"], ["note", "text"]]},
            {name: "orders", columns: [["id", "integer"]]},
        ]),
    };
}

describe("DiffSchemaModels", () => {
    it("detects tables and columns added / dropped", () => {
        const {before, after} = fixture();
        const changes = DiffSchemaModels(before, after);
        const kinds = changes.map((c) => `${c.kind}:${c.table}`);
        expect(kinds).toContain("table-added:orders");
        expect(kinds).toContain("table-dropped:legacy");
        expect(kinds).toContain("column-added:users");
        expect(kinds).toContain("column-dropped:users");
        // "age" is the dropped column, "note" the added one.
        expect(changes.find((c) => c.kind === "column-dropped" && c.table === "users")!.from).toBe("age");
        expect(changes.find((c) => c.kind === "column-added" && c.table === "users")!.to).toBe("note");
    });

    it("flags a same-position, close-name pair as a rename instead of add+drop", () => {
        const {before, after} = fixture();
        const changes = DiffSchemaModels(before, after);
        const rename = changes.find((c) => c.kind === "column-rename");
        expect(rename).toMatchObject({table: "users", from: "nam", to: "name"});
        // the pair is consumed — no separate add/drop for "nam"/"name".
        expect(changes.some((c) => c.from === "nam" && c.kind === "column-dropped")).toBe(false);
        expect(changes.some((c) => c.to === "name" && c.kind === "column-added")).toBe(false);
    });

    it("reports type and nullability changes on surviving columns", () => {
        const before = model([{name: "t", columns: [["a", "integer"], ["b", "text"]]}]);
        const after = model([{name: "t", columns: [["a", "text"], ["b", "text", false]]}]);
        const details = DiffSchemaModels(before, after).map((c) => c.detail).join(" | ");
        expect(details).toContain("integer → text");
        expect(details).toContain("nullable → NOT NULL");
    });

    it("reports nothing for identical models", () => {
        const {before} = fixture();
        expect(DiffSchemaModels(before, before)).toEqual([]);
    });
});

describe("BuildMigrationStatements", () => {
    it("emits the export's exact CREATE TABLE for an added table", () => {
        const {before, after} = fixture();
        const statements = BuildMigrationStatements(before, after, "sqlite");
        const create = statements.find((s) => s.startsWith('CREATE TABLE "orders"'));
        expect(create).toBeDefined();
        // the added table's statement matches a direct export of it.
        const direct = exportSchemaDdl({dialect: "sqlite", tables: after.tables.filter((t) => t.name === "orders")}).trim();
        expect(create).toBe(direct);
    });

    it("emits DROP TABLE for a dropped table, last", () => {
        const {before, after} = fixture();
        const statements = BuildMigrationStatements(before, after, "sqlite");
        expect(statements).toContain('DROP TABLE "legacy";');
        expect(statements[statements.length - 1]).toBe('DROP TABLE "legacy";');
    });

    it("emits ADD COLUMN for added columns", () => {
        const {before, after} = fixture();
        const statements = BuildMigrationStatements(before, after, "sqlite");
        expect(statements).toContain('ALTER TABLE "users" ADD COLUMN "note" TEXT;');
    });

    it("emits DROP COLUMN with the SQLite version note, plain for DuckDB", () => {
        const {before, after} = fixture();
        const sqlite = BuildMigrationStatements(before, after, "sqlite");
        const dropIndex = sqlite.indexOf('ALTER TABLE "users" DROP COLUMN "age";');
        expect(dropIndex).toBeGreaterThan(-1);
        expect(sqlite[dropIndex - 1]).toContain("SQLite 3.35+");
        const duck = BuildMigrationStatements(before, after, "duckdb");
        expect(duck).toContain('ALTER TABLE "users" DROP COLUMN "age";');
        expect(duck.some((s) => s.includes("SQLite 3.35+"))).toBe(false);
    });

    it("emits a comment + note lines for type changes, never a bare ALTER", () => {
        const before = model([{name: "t", columns: [["a", "integer"]]}]);
        const after = model([{name: "t", columns: [["a", "text"]]}]);
        const statements = BuildMigrationStatements(before, after, "duckdb");
        expect(statements.join("\n")).toContain('column change "t"."a"');
        expect(statements.join("\n")).toContain("INT → VARCHAR");
        expect(statements.join("\n")).toContain("SET DATA TYPE VARCHAR");
        expect(statements.join("\n")).toContain("SQLite has no ALTER COLUMN");
        // no executable statement was emitted for the type change
        expect(statements.some((s) => !s.startsWith("--"))).toBe(false);
    });

    it("emits the best-effort rename as a comment with the RENAME suggestion", () => {
        const {before, after} = fixture();
        const statements = BuildMigrationStatements(before, after, "sqlite");
        const joined = statements.join("\n");
        expect(joined).toContain("best-effort rename");
        expect(joined).toContain('ALTER TABLE "users" RENAME COLUMN "nam" TO "name";');
        // and the pair did NOT also emit an ADD / DROP for the same names
        expect(statements.some((s) => s.includes('ADD COLUMN "name"'))).toBe(false);
        expect(statements.some((s) => s.includes('DROP COLUMN "nam"'))).toBe(false);
    });

    it("keeps the statement dialect in-family for a duckdb target", () => {
        const {before, after} = fixture();
        const duck = BuildMigrationStatements(before, after, "duckdb");
        expect(duck).toContain('ALTER TABLE "users" ADD COLUMN "note" VARCHAR;');
    });

    it("round-trips an imported DDL into a clean baseline (no statements)", () => {
        // the real flow: import DDL → that IS the baseline → no diff.
        const ddl = 'CREATE TABLE "users" (\n    "id" INTEGER PRIMARY KEY,\n    "email" TEXT NOT NULL UNIQUE\n);';
        const {model: imported} = importSchemaDdl(ddl, "sqlite");
        expect(BuildMigrationStatements(imported, imported, "sqlite")).toEqual([]);
        expect(DiffSchemaModels(imported, imported)).toEqual([]);
    });

    it("detects the diff of a real import after canvas edits", () => {
        const ddl = 'CREATE TABLE "users" (\n    "id" INTEGER PRIMARY KEY,\n    "email" TEXT\n);';
        const {model: baseline} = importSchemaDdl(ddl, "sqlite");
        const edited: SchemaDesignerModel = {
            dialect: "sqlite",
            tables: [
                {name: "users", position: {x: 0, y: 0}, columns: [
                    {name: "id", type: "integer", pk: true, unique: false, nullable: false},
                    {name: "email", type: "text", pk: false, unique: false, nullable: false},
                ]},
            ],
        };
        const statements = BuildMigrationStatements(baseline, edited, "sqlite");
        expect(statements.join("\n")).toContain("nullable → NOT NULL");
    });

    it("still exports a fresh starter model unchanged", () => {
        // the shared CREATE emitter must not have drifted for the export.
        const starter = createStarterModel("sqlite");
        expect(exportSchemaDdl(starter)).toContain('CREATE TABLE "table_1" (');
        expect(exportSchemaDdl(starter)).toContain('    "id" INTEGER NOT NULL PRIMARY KEY');
    });
});
