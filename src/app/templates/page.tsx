import type {Metadata} from "next";
import Link from "next/link";
import {Boxes, FileText, FolderTree, HardDrive, Rocket} from "lucide-react";
import {SiteShell} from "@/components/site/site-shell";
import {BLUEPRINTS} from "@/lib/project-blueprints";

/**
 * The Template & Starter-Kit Gallery — the browsable catalog of
 * Praxam's project blueprints. Every card links straight into the IDE
 * (/ide/?template=<id>): the kit's files open as preloaded in-memory
 * drafts, nothing touches disk until the visitor saves. The catalog
 * itself is the SAME module the IDE's Scaffold dialog uses
 * (src/lib/project-blueprints.ts), so this page can never drift from
 * what the app actually ships.
 */

export const metadata: Metadata = {
    title: "Templates & starter kits — project blueprints that open straight into the Praxam IDE",
    description:
        "A browsable catalog of Praxam starter kits: data analysis, package skeleton, ML experiment, report bundle, CLI tool and a FastAPI app. Every template opens in the IDE as preloaded drafts — no install, nothing written until you save.",
    alternates: {
        canonical: "/templates",
    },
    openGraph: {
        title: "Praxam templates & starter kits",
        description:
            "Six project blueprints that open straight into the IDE as preloaded drafts — point, click, start coding.",
        type: "website",
    },
};

export default function TemplatesPage() {
    return (
        <SiteShell active="/templates">
            {/* ── Hero ──────────────────────────────────────────── */}
            <section className="border-b border-border/60 bg-gradient-to-b from-muted/40 to-background">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
                        Start from a kit, not a blank file
                    </h1>
                    <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
                        These are the same blueprints the IDE&apos;s{" "}
                        <em>Scaffold From Blueprint…</em> dialog builds on disk — shown here as a
                        catalog you can browse and open instantly. Clicking a card launches the IDE
                        with the kit&apos;s files preloaded as <strong>unsaved in-memory drafts</strong>:
                        look around, edit freely, and only Save As… writes anything to your disk.
                    </p>
                    <div className="mt-5 flex flex-wrap gap-3">
                        <Link
                            href="/ide/"
                            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700"
                        >
                            <Rocket className="size-4" aria-hidden="true"/>
                            Just open the IDE
                        </Link>
                        <span className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-2.5 text-sm text-muted-foreground">
                            <HardDrive className="size-4" aria-hidden="true"/>
                            Nothing is written until you save
                        </span>
                    </div>
                </div>
            </section>

            {/* ── The catalog ──────────────────────────────────── */}
            <section aria-label="The starter-kit catalog" className="border-b border-border/60">
                <div className="mx-auto grid w-full max-w-6xl gap-4 px-4 py-12 md:grid-cols-2 lg:grid-cols-3">
                    {BLUEPRINTS.map((blueprint) => (
                        <article
                            key={blueprint.id}
                            className="flex flex-col gap-3 rounded-2xl border border-border/60 bg-card p-5"
                        >
                            {/* The card head — name + the folder list. */}
                            <div className="flex items-start gap-2">
                                <Boxes className="mt-0.5 size-5 shrink-0 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                                <div className="min-w-0">
                                    <h2 className="text-[15px] font-semibold">{blueprint.name}</h2>
                                    <p className="mt-1 text-[13px] leading-relaxed text-muted-foreground">{blueprint.description}</p>
                                </div>
                            </div>
                            {/* The folder tree — what the scaffold creates. */}
                            <div className="flex flex-wrap gap-1.5">
                                {blueprint.folders.map((folder) => (
                                    <span
                                        key={folder}
                                        className="inline-flex items-center gap-1 rounded-md border border-border/60 bg-muted/40 px-1.5 py-0.5 font-mono text-[11px] text-muted-foreground"
                                    >
                                        <FolderTree className="size-3 shrink-0" aria-hidden="true"/>
                                        {folder}/
                                    </span>
                                ))}
                            </div>
                            {/* The starter files — names + line counts. */}
                            <ul className="flex flex-col gap-1" aria-label={`${blueprint.name} starter files`}>
                                {blueprint.files.map((file) => (
                                    <li key={file.path} className="flex items-center gap-1.5 text-[12px] text-muted-foreground">
                                        <FileText className="size-3.5 shrink-0 text-muted-foreground/70" aria-hidden="true"/>
                                        <span className="truncate font-mono">{file.path}</span>
                                        <span className="ml-auto shrink-0 tabular-nums">{file.content.split("\n").length} lines</span>
                                    </li>
                                ))}
                            </ul>
                            {/* The deep link — opens the kit as preloaded drafts. */}
                            <Link
                                href={`/ide/?template=${blueprint.id}`}
                                className="mt-auto inline-flex items-center justify-center gap-2 rounded-xl bg-emerald-600 px-4 py-2 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700"
                                aria-label={`Open the ${blueprint.name} starter kit in the Praxam IDE`}
                            >
                                Open in the IDE
                            </Link>
                        </article>
                    ))}
                </div>
            </section>

            {/* ── How the two paths differ ─────────────────────── */}
            <section aria-label="Drafts versus scaffolds" className="bg-muted/30">
                <div className="mx-auto grid w-full max-w-6xl gap-4 px-4 py-12 md:grid-cols-2">
                    <div className="flex flex-col gap-2 rounded-2xl border border-border/60 bg-card p-5">
                        <h2 className="text-[15px] font-semibold">From this page: preloaded drafts</h2>
                        <p className="text-[13px] leading-relaxed text-muted-foreground">
                            The gallery link opens every starter file as an unsaved in-memory draft in
                            the IDE — perfect for trying a kit without committing anything. Keep what
                            you like (Save As… writes it wherever you choose), close the rest, and the
                            machine stays exactly as it was.
                        </p>
                    </div>
                    <div className="flex flex-col gap-2 rounded-2xl border border-border/60 bg-card p-5">
                        <h2 className="text-[15px] font-semibold">From the IDE: a real scaffold on disk</h2>
                        <p className="text-[13px] leading-relaxed text-muted-foreground">
                            Once a project folder exists, the IDE&apos;s File ▸ Scaffold From
                            Blueprint… dialog creates the full folder tree with the same starter files
                            written into it — the classic &quot;new project&quot; flow, idempotent and
                            re-runnable.
                        </p>
                    </div>
                </div>
            </section>

            {/* ── Structured data: the catalog as a list ───────── */}
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                    __html: JSON.stringify({
                        "@context": "https://schema.org",
                        "@type": "ItemList",
                        name: "Praxam starter kits",
                        itemListElement: BLUEPRINTS.map((b, i) => ({
                            "@type": "ListItem",
                            position: i + 1,
                            name: b.name,
                            description: b.description,
                        })),
                    }),
                }}
            />
        </SiteShell>
    );
}
