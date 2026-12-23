/**
 * schema-designer-model.test.ts — unit tests for the Schema Designer's
 * pure model (src/lib/schema-designer-model.ts): the DDL round-trip
 * (export → the shared sql-schema-parser → import reproduces the
 * model), the dialect type families and their migration, FK emission
 * (inline REFERENCES read back as column edges), and the parser reuse
 * (import feeds foreign DDL through parseSqlSchema unchanged).
 */
import {describe, expect, it} from "vitest";
import {
    canonicalSchemaType,
    createStarterModel,
    exportSchemaDdl,
    importSchemaDdl,
    migrateSchemaDialect,
    schemaColumnTypes,
    schemaRelations,
    schemaTypeKeyword,
    structuralSchema,
    type SchemaDesignerModel,
} from "@/lib/schema-designer-model";

/** The two-table fixture both dialects round-trip. */
function fixtureModel(dialect: "sqlite" | "duckdb"): SchemaDesignerModel {
    const intType = dialect === "sqlite" ? "integer" : "int";
    const textType = dialect === "sqlite" ? "text" : "varchar";
    return {
        dialect,
        tables: [
            {
                name: "users",
                columns: [
                    {name: "id", type: intType, pk: true, unique: false, nullable: false},
                    {name: "email", type: textType, pk: false, unique: true, nullable: false},
                    {name: "bio", type: textType, pk: false, unique: false, nullable: true},
                ],
                position: {x: 10, y: 20},
            },
            {
                name: "orders",
                columns: [
                    {name: "order_id", type: intType, pk: true, unique: false, nullable: false},
                    {name: "user_id", type: intType, pk: false, unique: false, nullable: false, fk: {table: "users", column: "id"}},
                    {name: "amount", type: dialect === "sqlite" ? "real" : "double", pk: false, unique: false, nullable: true},
                ],
                position: {x: 400, y: 80},
            },
        ],
    };
}

describe("the dialect type families", () => {
    it("SQLite offers INTEGER/TEXT/REAL/BLOB/BOOLEAN/DATE/TIMESTAMP/JSON", () => {
        expect(schemaColumnTypes("sqlite")).toEqual(["integer", "text", "real", "blob", "boolean", "date", "timestamp", "json"]);
        expect(schemaTypeKeyword("sqlite", "integer")).toBe("INTEGER");
        expect(schemaTypeKeyword("sqlite", "json")).toBe("JSON");
    });

    it("DuckDB offers INT/BIGINT/VARCHAR/DOUBLE/DECIMAL/STRUCT/DATE/TIMESTAMP", () => {
        expect(schemaColumnTypes("duckdb")).toEqual(["int", "bigint", "varchar", "double", "decimal", "struct", "date", "timestamp"]);
        expect(schemaTypeKeyword("duckdb", "bigint")).toBe("BIGINT");
        expect(schemaTypeKeyword("duckdb", "struct")).toBe("STRUCT");
    });

    it("a dialect flip migrates every column into the new family", () => {
        const migrated = migrateSchemaDialect(fixtureModel("sqlite"), "duckdb");
        expect(migrated.dialect).toBe("duckdb");
        // INTEGER → INT, TEXT → VARCHAR, REAL → DOUBLE — every column in-family.
        expect(migrated.tables[0].columns.map((c) => c.type)).toEqual(["int", "varchar", "varchar"]);
        expect(migrated.tables[1].columns.map((c) => c.type)).toEqual(["int", "int", "double"]);
        expect(schemaColumnTypes("duckdb")).toEqual(expect.arrayContaining(migrated.tables.flatMap((t) => t.columns.map((c) => c.type))));
    });

    it("parsed keywords normalize canonically (family first, foreign family second)", () => {
        expect(canonicalSchemaType("sqlite", "INTEGER")).toBe("integer");
        expect(canonicalSchemaType("duckdb", "VARCHAR")).toBe("varchar");
        // A foreign dump still imports honestly: SQLite's INTEGER is DuckDB's INT.
        expect(canonicalSchemaType("duckdb", "INTEGER")).toBe("int");
        // Type modifiers strip before the lookup (DECIMAL(10,2) → the decimal slot).
        expect(canonicalSchemaType("duckdb", "DECIMAL(10,2)")).toBe("decimal");
        // Unknown keywords fall back to the family's text slot.
        expect(canonicalSchemaType("sqlite", "MUMBLE")).toBe("text");
    });
});

describe("the DDL round-trip", () => {
    it("export → parse → import reproduces the model (SQLite)", () => {
        const model = fixtureModel("sqlite");
        const ddl = exportSchemaDdl(model);
        // The emission is dialect-honest: SQLite keywords only.
        expect(ddl).toContain("INTEGER");
        expect(ddl).toContain("REAL");
        expect(ddl).not.toContain("INT\n");
        const roundTrip = importSchemaDdl(ddl, "sqlite");
        expect(structuralSchema(roundTrip.model)).toEqual(structuralSchema(model));
    });

    it("export → parse → import reproduces the model (DuckDB)", () => {
        const model = fixtureModel("duckdb");
        const ddl = exportSchemaDdl(model);
        expect(ddl).toContain("BIGINT".replace("BIGINT", "INT")); // INT keyword present
        expect(ddl).toContain("DOUBLE");
        const roundTrip = importSchemaDdl(ddl, "duckdb");
        expect(structuralSchema(roundTrip.model)).toEqual(structuralSchema(model));
    });

    it("every family type round-trips through its own dialect", () => {
        for (const dialect of ["sqlite", "duckdb"] as const) {
            for (const type of schemaColumnTypes(dialect)) {
                const model: SchemaDesignerModel = {
                    dialect,
                    tables: [{name: "t", columns: [{name: "c", type, pk: false, unique: false, nullable: true}], position: {x: 0, y: 0}}],
                };
                const roundTrip = importSchemaDdl(exportSchemaDdl(model), dialect);
                expect(roundTrip.model.tables[0].columns[0].type).toBe(type);
            }
        }
    });

    it("a starter model round-trips too (the canvas seed is valid DDL)", () => {
        for (const dialect of ["sqlite", "duckdb"] as const) {
            const model = createStarterModel(dialect);
            const roundTrip = importSchemaDdl(exportSchemaDdl(model), dialect);
            expect(structuralSchema(roundTrip.model)).toEqual(structuralSchema(model));
        }
    });
});

describe("FK emission + the derived relations", () => {
    it("an FK exports as inline REFERENCES and reads back as the same edge", () => {
        const model = fixtureModel("sqlite");
        const ddl = exportSchemaDdl(model);
        // Inline REFERENCES on the referencing column.
        expect(ddl).toContain('REFERENCES "users" ("id")');
        const relations = schemaRelations(model);
        expect(relations).toEqual([{fromTable: "orders", fromColumn: "user_id", toTable: "users", toColumn: "id"}]);
        // The round-trip preserves the edge (the column's fk target).
        const roundTrip = importSchemaDdl(ddl, "sqlite");
        expect(schemaRelations(roundTrip.model)).toEqual(relations);
    });

    it("composite primary keys export as the table-level clause and read back", () => {
        const model: SchemaDesignerModel = {
            dialect: "sqlite",
            tables: [
                {
                    name: "line_items",
                    columns: [
                        {name: "order_id", type: "integer", pk: true, unique: false, nullable: false},
                        {name: "line_no", type: "integer", pk: true, unique: false, nullable: false},
                        {name: "product", type: "text", pk: false, unique: false, nullable: true},
                    ],
                    position: {x: 0, y: 0},
                },
            ],
        };
        const ddl = exportSchemaDdl(model);
        expect(ddl).toContain("PRIMARY KEY (\"order_id\", \"line_no\")");
        const roundTrip = importSchemaDdl(ddl, "sqlite");
        expect(structuralSchema(roundTrip.model)).toEqual(structuralSchema(model));
    });
});

describe("the parser reuse (import feeds parseSqlSchema)", () => {
    it("a foreign hand-written dump imports with types normalized to the family", () => {
        const dump = `
CREATE TABLE customers (
  id INTEGER PRIMARY KEY,
  full_name VARCHAR(80) NOT NULL,
  tier TEXT UNIQUE,
  since DATE
);
CREATE TABLE invoices (
  invoice_id INTEGER PRIMARY KEY,
  customer_id INTEGER NOT NULL REFERENCES customers (id),
  total DECIMAL(10, 2)
);
`;
        const {model, skipped} = importSchemaDdl(dump, "duckdb");
        expect(skipped).toEqual([]);
        expect(model.dialect).toBe("duckdb");
        // INTEGER → int, VARCHAR → varchar, DECIMAL → decimal (family-first normalization).
        const customers = model.tables[0];
        expect(customers.columns.map((c) => [c.name, c.type])).toEqual([
            ["id", "int"],
            ["full_name", "varchar"],
            ["tier", "varchar"],
            ["since", "date"],
        ]);
        // The flags the shared parser captured: NOT NULL / UNIQUE / the FK edge.
        expect(customers.columns[1].nullable).toBe(false);
        expect(customers.columns[2].unique).toBe(true);
        const invoices = model.tables[1];
        expect(invoices.columns[1].fk).toEqual({table: "customers", column: "id"});
        expect(invoices.columns[1].nullable).toBe(false);
    });

    it("non-table statements land in skipped exactly as parseSqlSchema reports them", () => {
        const {model, skipped} = importSchemaDdl("CREATE VIEW v AS SELECT 1;", "sqlite");
        expect(model.tables).toEqual([]);
        expect(skipped).toEqual(["VIEW v"]);
    });
});
