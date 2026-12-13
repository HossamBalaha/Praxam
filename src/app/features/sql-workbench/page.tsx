import type {Metadata} from "next";
import Link from "next/link";
import {
    BookOpen,
    ChevronDown,
    Database,
    ExternalLink,
    FileSpreadsheet,
    Layers,
    MousePointerClick,
    Network,
    PenLine,
    Terminal,
} from "lucide-react";
import {SiteShell} from "@/components/site/site-shell";
import {APP_VERSION} from "@/lib/config";

/**
 * The "SQL workbench" feature page — the SEO page for SQLite and
 * DuckDB work inside Praxam. The facts come from the docs and the
 * components themselves: docs/guide/workbenches.md (the four
 * workbench views, the .db viewer's five tabs, the write-mode gate),
 * docs/guide/orm-models.md (the six ORM flavors, the DDL example
 * below is quoted verbatim from it), the sqlite-workbench.tsx and
 * duckdb-workbench.tsx headers, and the 0.3.0 changelog (the Edit
 * database button, the engine-matched type dropdowns).
 *
 * Server component throughout — the FAQ accordions are native
 * <details>/<summary>, so this page ships no client JavaScript.
 */

export const metadata: Metadata = {
    title: "SQL workbench — browse, query and edit SQLite and DuckDB in the IDE | Praxam",
    description:
        "Open local SQLite files into a schema diagram, tables, relations and ORM models; run free SQL with a read/write toggle; edit tables visually with real DDL; and query Parquet, CSV and Feather files through DuckDB — nothing leaves your machine.",
    alternates: {
        canonical: "/features/sql-workbench",
    },
};

/* The feature grid — the workbench's surfaces, one card per capability. */
const WORKBENCH_FEATURES = [
    {
        icon: Network,
        title: "Five views on every database file",
        body: "Opening a .db, .sqlite, .sqlite3 or .db3 file shows the schema card with five tabs — Schema Diagram, Tables, Relations, ORM Models and Schema SQL — under one header: SQLite database, N tables, M views, K relations, ~R rows.",
    },
    {
        icon: Terminal,
        title: "Free SQL, with a read/write toggle",
        body: "The query editor runs with Ctrl+Enter and is read-only by default — the server opens the file in mode=ro, so SQLite itself refuses mutations. Flip the write-mode toggle (remembered per browser) and INSERT, UPDATE, DELETE, CREATE, ALTER and DROP run for real. Saved queries and recent history are one click away.",
    },
    {
        icon: PenLine,
        title: "A visual schema editor and cell CRUD",
        body: "Create, rename and drop tables and columns in a form-driven editor — PK toggles, types and table.column foreign keys — compiled to real DDL and executed through the same write-mode connection. The Data grid edits cells inline, adds and deletes rows, and saves the diff as real SQL.",
    },
    {
        icon: Layers,
        title: "Engine-matched column types",
        body: "New Table rows and the Add Column form offer grouped type dropdowns keyed to the detected engine and version — SQLite 3.37+ gains the STRICT-table type set — with a live SQLite x.y.z engine badge in the header and a Custom… escape hatch for any spelling.",
    },
    {
        icon: FileSpreadsheet,
        title: "DuckDB for analytical files",
        body: "The DuckDB workbench runs SQL over .parquet, .csv and .feather files — schema chips, Run with Ctrl+Enter and a read-only results grid. When the duckdb package is missing from the selected Python environment, it shows the install command with a one-click pip install.",
    },
    {
        icon: MousePointerClick,
        title: "Edit database, one click from the viewer",
        body: "The .db viewer's header carries an Edit database button that opens the workbench straight in WRITE mode on the visual schema editor — and every save broadcasts, so the diagram, tables, relations, ORM models and Schema SQL tabs refresh the moment it lands.",
    },
] as const;

/* The six ORM flavors generated from the same live schema. */
const ORM_FLAVORS_PAGE = [
    {name: "SQLAlchemy", stack: "Python"},
    {name: "Django", stack: "Python"},
    {name: "Prisma", stack: "TypeScript"},
    {name: "Eloquent (Laravel)", stack: "PHP"},
    {name: "TypeORM", stack: "TypeScript"},
    {name: "GORM", stack: "Go"},
] as const;

/* The FAQ — rendered as details/summary AND reused verbatim in the
 * FAQPage JSON-LD below, so the structured data can never drift. */
const FAQ_ITEMS = [
    {
        question: "Can it edit my database, not just read it?",
        answer:
            "Yes. The SQL editor has an explicit write-mode toggle, the visual schema editor compiles create / rename / drop into real DDL, and the Data grid saves cell edits as real SQL — all through the same write-mode connection. Read-only is the default: with the toggle off, the server opens SQLite in mode=ro and the engine itself refuses mutations.",
    },
    {
        question: "What engines are supported?",
        answer:
            "SQLite — .db, .sqlite, .sqlite3 and .db3 files — with a live engine badge showing the detected SQLite version, and DuckDB for analytical work over .parquet, .csv and .feather files. On SQLite 3.37+ the schema editors additionally offer the STRICT-table type set.",
    },
    {
        question: "Can I query Parquet files?",
        answer:
            "Yes. The DuckDB workbench opens .parquet, .csv and .feather files and runs SQL over them with a read-only results grid. It needs the duckdb package in the selected Python environment — the workbench shows the pip command and a one-click install when it is missing.",
    },
    {
        question: "Does it generate ORM models?",
        answer:
            "Yes — six flavors from the same live schema: SQLAlchemy, Django, Prisma, Eloquent (Laravel), TypeORM and GORM. The generation is client-side and offline, preserves the exact table and column names, and pairs every foreign key into a two-sided relation. The output regenerates instantly when you switch flavors, and Copy places the whole file on the clipboard.",
    },
    {
        question: "Where do my databases live?",
        answer:
            "On your disk. The workbench opens local files through localhost API calls — nothing is uploaded, and there is no account or cloud copy. The same is true of the analytical files the DuckDB workbench queries.",
    },
] as const;

export default function SqlWorkbenchFeaturePage() {
    return (
        <SiteShell active="/features/sql-workbench">
            {/* ── Hero ──────────────────────────────────────────── */}
            <section className="border-b border-border/60 bg-gradient-to-b from-muted/40 to-background">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
                        SQL workbench — browse, query and edit{" "}
                        <span className="text-emerald-600 dark:text-emerald-400">SQLite and DuckDB</span>, right in
                        the IDE
                    </h1>
                    <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
                        Open a local database file and the workbench appears around it: the schema diagram, the
                        tables, the relations report and generated ORM models — plus a SQL editor with an explicit
                        read/write toggle, a visual schema editor and a data grid with cell-level CRUD. Analytical
                        files (.parquet, .csv, .feather) get the DuckDB workbench. Everything runs against files on
                        your disk; nothing is uploaded.
                    </p>
                    <div className="mt-8 flex flex-wrap items-center gap-3">
                        <Link
                            href="/ide/"
                            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700"
                        >
                            <Database className="size-4" aria-hidden="true"/>
                            Open the IDE
                        </Link>
                        <a
                            href="https://praxam.readthedocs.io/"
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-accent"
                        >
                            <BookOpen className="size-4" aria-hidden="true"/>
                            Read the workbench guide
                            <ExternalLink className="size-3.5" aria-hidden="true"/>
                        </a>
                    </div>
                </div>
            </section>

            {/* ── The feature grid ──────────────────────────────── */}
            <section aria-label="The SQL workbench" className="border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">The workbench</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        One workbench, both engines: a read-first browsing surface over the schema, an honest
                        write path for when you mean it, and ORM generation straight from the live database.
                    </p>
                    <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {WORKBENCH_FEATURES.map((feature) => (
                            <div key={feature.title} className="flex flex-col gap-2.5 rounded-2xl border border-border/60 bg-card p-5">
                                <feature.icon className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                                <h3 className="text-[15px] font-semibold">{feature.title}</h3>
                                <p className="text-[13px] leading-relaxed text-muted-foreground">{feature.body}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* ── From DDL to ORM models ────────────────────────── */}
            <section aria-label="ORM model generation" className="border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">From DDL to ORM models in one click</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        Any parsed SQL schema — the CREATE TABLE statements of a .sql file, or a live .db database —
                        turns into ORM models client-side, offline, in one click. Every generator preserves the
                        exact table and column names, pairs every foreign key into a two-sided relation, and
                        regenerates instantly when you switch flavors.
                    </p>
                    <div className="mt-8 grid gap-6 lg:grid-cols-2">
                        <div className="flex flex-col gap-3">
                            <p className="text-[13px] font-semibold">The input — two CREATE TABLE statements</p>
                            <pre
                                aria-label="Example SQL schema with a foreign key between authors and books"
                                className="overflow-x-auto rounded-xl border border-border/60 bg-muted/40 p-4 font-mono text-[12px] leading-relaxed"
                            >{`CREATE TABLE authors (id INTEGER PRIMARY KEY, name VARCHAR(120) NOT NULL);
CREATE TABLE books (id INTEGER PRIMARY KEY, title VARCHAR(200) NOT NULL,
                    author_id INTEGER REFERENCES authors(id));`}</pre>
                        </div>
                        <div className="flex flex-col gap-3">
                            <p className="text-[13px] font-semibold">The output — six flavors, same schema</p>
                            <ul className="flex flex-col gap-2.5">
                                {ORM_FLAVORS_PAGE.map((flavor) => (
                                    <li
                                        key={flavor.name}
                                        className="flex items-center justify-between gap-3 rounded-xl border border-border/60 bg-card p-3.5"
                                    >
                                        <span className="text-[13px] font-semibold text-emerald-600 dark:text-emerald-400">
                                            {flavor.name}
                                        </span>
                                        <span className="text-[12px] text-muted-foreground">{flavor.stack}</span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    </div>
                </div>
            </section>

            {/* ── FAQ ───────────────────────────────────────────── */}
            <section aria-label="Frequently asked questions" className="border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">Frequently asked questions</h2>
                    <div className="mt-8 flex flex-col gap-3">
                        {FAQ_ITEMS.map((faq) => (
                            <details key={faq.question} className="group rounded-2xl border border-border/60 bg-card p-5">
                                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-[15px] font-semibold [&::-webkit-details-marker]:hidden">
                                    {faq.question}
                                    <ChevronDown
                                        className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                                        aria-hidden="true"
                                    />
                                </summary>
                                <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">{faq.answer}</p>
                            </details>
                        ))}
                    </div>
                </div>
            </section>

            {/* ── Closing CTA ───────────────────────────────────── */}
            <section aria-label="Get started" className="bg-muted/30">
                <div className="mx-auto flex w-full max-w-6xl flex-col items-center gap-4 px-4 py-12 text-center lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">Point it at a database</h2>
                    <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
                        The workbench is part of the IDE — open it in this tab and drop a .db file in, or read
                        the full guide on the documentation site.
                    </p>
                    <div className="flex flex-wrap justify-center gap-3">
                        <Link
                            href="/ide/"
                            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700"
                        >
                            <Database className="size-4" aria-hidden="true"/>
                            Open the IDE
                        </Link>
                        <a
                            href="https://praxam.readthedocs.io/"
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-accent"
                        >
                            <BookOpen className="size-4" aria-hidden="true"/>
                            Read the workbench guide
                            <ExternalLink className="size-3.5" aria-hidden="true"/>
                        </a>
                    </div>
                </div>
            </section>

            {/* ── Structured data: the FAQ (verbatim) ───────────── */}
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                    __html: JSON.stringify({
                        "@context": "https://schema.org",
                        "@type": "FAQPage",
                        mainEntity: FAQ_ITEMS.map((faq) => ({
                            "@type": "Question",
                            name: faq.question,
                            acceptedAnswer: {
                                "@type": "Answer",
                                text: faq.answer,
                            },
                        })),
                    }),
                }}
            />

            {/* ── Structured data: the application ──────────────── */}
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                    __html: JSON.stringify({
                        "@context": "https://schema.org",
                        "@type": "SoftwareApplication",
                        name: "Praxam",
                        applicationCategory: "DeveloperApplication",
                        operatingSystem: "Web, Windows, macOS, Linux",
                        softwareVersion: APP_VERSION,
                        description:
                            "A local-first browser and desktop IDE with SQLite and DuckDB workbenches — schema diagrams, ORM model generation, a visual schema editor and GUI data CRUD over local database files.",
                        author: {
                            "@type": "Person",
                            name: "Hossam Magdy Balaha",
                            url: "https://hossambalaha.github.io/",
                        },
                        offers: {
                            "@type": "Offer",
                            price: "0",
                            priceCurrency: "USD",
                        },
                    }),
                }}
            />
        </SiteShell>
    );
}
