# ORM Model Generation

```{admonition} TL;DR
:class: tip
How to turn a parsed SQL schema — the CREATE TABLE statements in a .sql file or a live .db database — into ORM models in one click, client-side, offline. Six flavors are covered — SQLAlchemy 2.0 declarative, Django, Prisma, Eloquent, TypeORM, GORM — and every generator preserves exact table and column names and pairs each foreign key into a two-sided relation. Open a .sql or .db file, pick a flavor in the ORM tab, and copy the output.
```

Any parsed SQL schema — a `.sql` file's `CREATE TABLE` statements or a live `.db` database — can be turned into ORM
models **client-side, offline, in one click**. Both the `.sql` viewer (ORM Models tab) and the `.db` viewer / workbench
carry the same flavor selector.

## The six flavors

| Flavor                 | Output                 | Highlights                                                                                                            |
|------------------------|------------------------|-----------------------------------------------------------------------------------------------------------------------|
| **SQLAlchemy**         | Python `models.py`     | SQLAlchemy 2.0 declarative classes with `Mapped[]`/`mapped_column`, `ForeignKey` columns and paired `relationship()`s |
| **Django**             | Python `models.py`     | `models.ForeignKey(on_delete=…)`, `db_column` preserved, `Meta.db_table` + `managed = False`                          |
| **Prisma**             | `schema.prisma`        | models with `@id`/`@map`, `@relation(fields: […], references: […])` pairs                                             |
| **Eloquent (Laravel)** | PHP `app/Models/*.php` | `protected $table`, `$fillable`, native `$casts`, `belongsTo()` / `hasMany()` methods with return types               |
| **TypeORM**            | TypeScript entities    | `@Entity("…")` with `@PrimaryColumn`/`@Column`, `@ManyToOne` / `@OneToMany` pairs, nullable + length options          |
| **GORM**               | Go structs             | `gorm:"column:…;primaryKey"` tags, JSON tags, a `TableName()` method pinning the exact table name                     |

Every generator:

- preserves the **exact table and column names** (quoted/mapped where the target language needs it),
- pairs **every foreign key** into a two-sided relation with de-duplicated attribute names,
- emits a header noting the generation date and asking you to review types/nullability against the real DDL,
- is covered by unit tests (`src/lib/__tests__/sql-orm.test.ts`).

## Example — Eloquent

Input DDL:

```sql
CREATE TABLE authors (id INTEGER PRIMARY KEY, name VARCHAR(120) NOT NULL);
CREATE TABLE books (id INTEGER PRIMARY KEY, title VARCHAR(200) NOT NULL,
                    author_id INTEGER REFERENCES authors(id));
```

Output (excerpt):

```php
class Books extends Model
{
    protected $table = "books";
    protected $fillable = ["title", "author_id"];
    protected $casts = [
        "author_id" => "integer",
    ];

    public function authors(): BelongsTo
    {
        return $this->belongsTo(Authors::class, "author_id", "id");
    }
}
```

## Using it

1. Open a `.sql` file (the ORM tab appears when `CREATE TABLE` statements parse) or a `.db` file (ORM Models tab).
2. Pick a flavor from the selector — the output regenerates instantly.
3. **Copy** places the whole output on the clipboard.

The generation is pure client-side code (`src/lib/sql-orm.ts`) — no server round-trip, no network, works offline.

## Model pipeline

| Stage  | Tool                 | Output                     |
|--------|----------------------|----------------------------|
| Parse  | `src/lib/sql-orm.ts` | Tables, columns, relations |
| Render | ORM panel            | Schema tree + SQL preview  |
| Export | `/api/export`        | DDL for SQLite/DuckDB      |

```mermaid
flowchart LR
  A[Python ORM classes] --> B[AST import walk]
  B --> C[Table + relation model]
  C --> D[ORM panel]
  C --> E[SQL DDL preview]
```
