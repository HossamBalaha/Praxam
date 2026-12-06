import {describe, expect, it} from "vitest";
import {parseSqlSchema} from "../sql-schema-parser";
import {
    ORM_FLAVORS,
    djangoModelsFromSchema,
    eloquentModelsFromSchema,
    generateOrmModels,
    gormModelsFromSchema,
    prismaSchemaFromSchema,
    relationsReportFromSchema,
    sqlalchemyModelsFromSchema,
    typeormEntitiesFromSchema,
} from "../sql-orm";

const DDL = `
CREATE TABLE authors (
  id INTEGER PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(255)
);
CREATE TABLE publishers (
  id INTEGER PRIMARY KEY,
  brand VARCHAR(80) NOT NULL
);
CREATE TABLE books (
  id INTEGER PRIMARY KEY,
  title VARCHAR(200) NOT NULL,
  author_id INTEGER REFERENCES authors(id),
  publisher_id INTEGER REFERENCES publishers(id),
  published DATE
);
`;

const schema = parseSqlSchema(DDL);

describe("sql-orm — SQLAlchemy", () => {
    it("generates classes, ForeignKey columns and paired relationships", () => {
        const code = sqlalchemyModelsFromSchema(schema.tables);
        expect(code).toContain("class Authors(Base):");
        expect(code).toContain('__tablename__ = "authors"');
        expect(code).toContain('ForeignKey("authors.id")');
        expect(code).toContain("relationship(back_populates=");
        // the parser keeps type modifiers now.
        expect(code).toContain("String(120)");
    });
});

describe("sql-orm — Django", () => {
    it("generates models with ForeignKey, db_column and Meta.db_table", () => {
        const code = djangoModelsFromSchema(schema.tables);
        expect(code).toContain("from django.db import models");
        expect(code).toContain("class Books(models.Model):");
        expect(code).toContain('"Authors"');
        expect(code).toContain("on_delete=models.CASCADE");
        expect(code).toContain('db_column="author_id"');
        expect(code).toContain('db_table = "books"');
        // VARCHAR(120) survives into max_length.
        expect(code).toContain("max_length=120");
    });
});

describe("sql-orm — Prisma models", () => {
    it("generates models with @@map and @relation pairs", () => {
        const code = prismaSchemaFromSchema(schema.tables);
        expect(code).toContain("model Books {");
        expect(code).toContain("@relation(fields: [author_id], references: [id])");
        expect(code).toContain("books Books[]");
        expect(code).toContain('provider = "prisma-client-js"');
    });
});

describe("sql-orm — relations report", () => {
    it("lists every FK edge and the total", () => {
        const report = relationsReportFromSchema(schema.tables);
        expect(report).toContain("2 relations across 1 table");
        expect(report).toContain("books.author_id  →  authors.id");
    });
});

describe("sql-orm — empty schema", () => {
    it("never crashes on no tables", () => {
        expect(sqlalchemyModelsFromSchema([])).toContain("no CREATE TABLE");
        expect(djangoModelsFromSchema([])).toContain("no CREATE TABLE");
        expect(prismaSchemaFromSchema([])).toContain("no CREATE TABLE");
    });
});

describe("sql-orm — Eloquent (Laravel) models", () => {
    it("generates classes with $table, $fillable, casts and relations", () => {
        const code = eloquentModelsFromSchema(schema.tables);
        expect(code).toContain("<?php");
        expect(code).toContain("class Books extends Model");
        expect(code).toContain('protected $table = "books";');
        expect(code).toContain('protected $fillable = [');
        expect(code).toContain("belongsTo(Authors::class");
        expect(code).toContain("hasMany(Books::class");
        // INTEGER columns pick up the native integer cast.
        expect(code).toContain('"author_id" => "integer"');
    });
});

describe("sql-orm — TypeORM entities", () => {
    it("generates @Entity classes with @ManyToOne / @OneToMany pairs", () => {
        const code = typeormEntitiesFromSchema(schema.tables);
        expect(code).toContain('@Entity("books")');
        expect(code).toContain("export class Books {");
        expect(code).toContain("@PrimaryColumn(\"int\")");
        expect(code).toContain("@ManyToOne(() => Authors");
        expect(code).toContain("books!: Books[]");
    });
});

describe("sql-orm — GORM structs", () => {
    it("generates structs with column tags and TableName()", () => {
        const code = gormModelsFromSchema(schema.tables);
        expect(code).toContain("type Books struct {");
        expect(code).toContain("gorm:\"column:author_id");
        expect(code).toContain("primaryKey");
        expect(code).toContain('func (Books) TableName() string { return "books" }');
    });
});

describe("sql-orm — unified generator", () => {
    it("routes every flavor and falls back to SQLAlchemy", () => {
        for (const flavor of ORM_FLAVORS) {
            const code = generateOrmModels(flavor, schema.tables);
            expect(code.length).toBeGreaterThan(0);
        }
        expect(generateOrmModels("sqlalchemy", schema.tables)).toContain("class Books(Base):");
        expect(generateOrmModels("eloquent", [])).toContain("no CREATE TABLE");
    });
});
