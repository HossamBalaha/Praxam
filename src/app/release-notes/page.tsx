import type {Metadata} from "next";
import Link from "next/link";
import {ChevronDown, Download, ExternalLink, Rocket, Rss} from "lucide-react";
import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {SiteShell} from "@/components/site/site-shell";
import {SITE_RELEASE_FEED_URL} from "@/lib/site-nav";

/**
 * The RELEASE NOTES page — the dated, RSS-enabled changelog feed.
 *
 * The repository-root CHANGELOG.md is the single source of truth:
 * this page reads it with node:fs AT BUILD TIME (force-static means
 * it is prerendered — there is no runtime filesystem access), parses
 * the "## [version] - date" headings and their "### Section" lists,
 * and renders the latest release fully expanded plus every older
 * release as a native <details>. ZERO entries are hardcoded — the
 * same file feeds the /release-notes.xml RSS route.
 *
 * Server component throughout (an async one, for the await readFile).
 */

/** Prerendered at build time — the CHANGELOG.md read happens then. */
export const dynamic = "force-static";

export const metadata: Metadata = {
    title: "Release notes — Praxam",
    description:
        "The dated changelog of Praxam, the browser and desktop polyglot IDE — every release's additions, changes and fixes, rendered straight from CHANGELOG.md and served as an RSS feed for readers and search engines.",
    alternates: {
        canonical: "/release-notes",
        types: {
            "application/rss+xml": SITE_RELEASE_FEED_URL,
        },
    },
};

/** One release section: a "### Heading" plus its "- " bullet entries. */
interface ReleaseSection {
    heading: string;
    entries: string[];
}

/** One release: a "## [version] - date" heading plus its sections. */
interface Release {
    version: string;
    date: string;
    sections: ReleaseSection[];
}

/** Strip markdown emphasis — "**bold**" becomes plain text; backticks
 * are left as-is (they are plain text to React and XML alike). */
function cleanEntryText(raw: string): string {
    return raw.replace(/\*\*/g, "").trim();
}

/** Parse the Keep-a-Changelog format minimally: split on
 * /^## \[(.+?)\] - (\d{4}-\d{2}-\d{2})/ release headings, then collect
 * each "### Section" with its "- " entries until the next ## or ###. */
function parseChangelog(raw: string): Release[] {
    const releases: Release[] = [];
    let current: Release | null = null;
    let currentSection: ReleaseSection | null = null;

    for (const line of raw.split("\n")) {
        // "## [0.3.0] - 2026-12-04" — a new release starts here.
        const releaseMatch = /^## \[(.+?)] - (\d{4}-\d{2}-\d{2})/.exec(line);
        if (releaseMatch) {
            current = {version: releaseMatch[1], date: releaseMatch[2], sections: []};
            releases.push(current);
            currentSection = null;
            continue;
        }

        // "### Added" — a section heading inside the current release.
        const sectionMatch = /^### (.+)$/.exec(line);
        if (sectionMatch && current) {
            currentSection = {heading: sectionMatch[1].trim(), entries: []};
            current.sections.push(currentSection);
            continue;
        }

        // "- entry" — a bullet of the current section (until the next
        // ## or ### resets the context above).
        if (current && currentSection && line.startsWith("- ")) {
            currentSection.entries.push(cleanEntryText(line.slice(2)));
        }
    }

    return releases;
}

/** The shared body of a release — its "###" sections as heading +
 * bullet lists. Entry text renders as STRING children, so React
 * escapes anything that could break the markup. */
function ReleaseSections({sections}: {sections: ReleaseSection[]}) {
    return (
        <div className="flex flex-col gap-6">
            {sections.map((section) => (
                <div key={section.heading} className="flex flex-col gap-2">
                    <h3 className="text-[15px] font-semibold">{section.heading}</h3>
                    <ul className="flex flex-col gap-1.5">
                        {section.entries.map((entry, index) => (
                            <li key={index} className="flex gap-2.5">
                                <span
                                    aria-hidden="true"
                                    className="mt-[9px] h-px w-3 shrink-0 bg-emerald-600/60 dark:bg-emerald-400/60"
                                />
                                <span className="text-[13px] leading-relaxed text-muted-foreground">{entry}</span>
                            </li>
                        ))}
                    </ul>
                </div>
            ))}
        </div>
    );
}

export default async function ReleaseNotesPage() {
    // The single source of truth, read once at build time.
    const raw = await readFile(join(process.cwd(), "CHANGELOG.md"), "utf8");
    const releases = parseChangelog(raw);
    const [latest, ...older] = releases;

    return (
        <SiteShell active="/release-notes">
            {/* ── Header + the RSS chip ─────────────────────────── */}
            <section className="border-b border-border/60 bg-gradient-to-b from-muted/40 to-background">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">Release notes</h1>
                    <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
                        Every Praxam release in one dated log — Added, Changed, Fixed and Housekeeping —
                        rendered straight from the repository&apos;s CHANGELOG.md at build time, so this page and
                        the feed can never drift from the source. The RSS feed carries the releases for readers
                        and search engines, and the same log ships inside the docs.
                    </p>
                    <div className="mt-6 flex flex-wrap items-center gap-3">
                        <a
                            href={SITE_RELEASE_FEED_URL}
                            aria-label="Subscribe to the Praxam release notes RSS feed"
                            className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-4 py-1.5 text-[13px] font-semibold text-emerald-700 transition-colors hover:bg-emerald-500/20 dark:text-emerald-400"
                        >
                            <Rss className="size-4" aria-hidden="true"/>
                            RSS feed — {SITE_RELEASE_FEED_URL}
                        </a>
                        <a
                            href="https://praxam.readthedocs.io/"
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:text-foreground"
                        >
                            Read the docs
                            <ExternalLink className="size-3.5" aria-hidden="true"/>
                        </a>
                    </div>
                </div>
            </section>

            {/* ── The changelog ─────────────────────────────────── */}
            <section aria-label="The changelog" className="border-b border-border/60">
                <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 px-4 py-12 lg:py-16">
                    {latest ? (
                        <>
                            {/* The latest release — fully expanded, highlighted. */}
                            <article
                                aria-label={`Praxam ${latest.version}, the latest release`}
                                className="rounded-2xl border border-emerald-500/40 bg-card p-5 sm:p-6"
                            >
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                                    <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                                        Latest
                                    </span>
                                    <h2 className="text-[15px] font-semibold">Praxam {latest.version}</h2>
                                    <span className="text-[13px] text-muted-foreground">{latest.date}</span>
                                    <a
                                        href={`https://github.com/HossamBalaha/Praxam/releases/tag/v${latest.version}`}
                                        target="_blank"
                                        rel="noreferrer"
                                        className="ml-auto inline-flex items-center gap-1 text-[12px] font-medium text-muted-foreground transition-colors hover:text-foreground"
                                    >
                                        GitHub release
                                        <ExternalLink className="size-3" aria-hidden="true"/>
                                    </a>
                                </div>
                                <div className="mt-5">
                                    <ReleaseSections sections={latest.sections}/>
                                </div>
                            </article>

                            {/* Every older release — collapsed, same body inside. */}
                            {older.map((release) => (
                                <details key={release.version} className="group rounded-2xl border border-border/60 bg-card p-5">
                                    <summary className="flex cursor-pointer list-none items-center gap-3 text-[15px] font-semibold [&::-webkit-details-marker]:hidden">
                                        {release.version}
                                        <span className="text-[13px] font-normal text-muted-foreground">
                                            — {release.date}
                                        </span>
                                        <ChevronDown
                                            className="ml-auto size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
                                            aria-hidden="true"
                                        />
                                    </summary>
                                    <div className="mt-5">
                                        <ReleaseSections sections={release.sections}/>
                                    </div>
                                </details>
                            ))}
                        </>
                    ) : (
                        <p className="text-[13px] leading-relaxed text-muted-foreground">
                            No releases were parsed from CHANGELOG.md.
                        </p>
                    )}
                </div>
            </section>

            {/* ── Closing CTA ───────────────────────────────────── */}
            <section aria-label="Get the latest release" className="bg-muted/30">
                <div className="mx-auto flex w-full max-w-6xl flex-col items-center gap-4 px-4 py-12 text-center lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">Run the latest release</h2>
                    <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
                        Open the IDE in this tab, or grab the desktop build — the download page carries the
                        Windows, macOS and Linux builds with checksums and install steps.
                    </p>
                    <div className="flex flex-wrap justify-center gap-3">
                        <Link
                            href="/ide/"
                            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700"
                        >
                            <Rocket className="size-4" aria-hidden="true"/>
                            Open the IDE
                        </Link>
                        <Link
                            href="/download"
                            className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-accent"
                        >
                            <Download className="size-4" aria-hidden="true"/>
                            Desktop downloads
                        </Link>
                    </div>
                </div>
            </section>

            {/* ── Structured data: the releases as an ItemList ──── */}
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                    __html: JSON.stringify({
                        "@context": "https://schema.org",
                        "@type": "ItemList",
                        name: "Praxam release notes",
                        itemListElement: releases.map((release, index) => ({
                            "@type": "ListItem",
                            position: index + 1,
                            name: `Praxam ${release.version}`,
                            datePublished: release.date,
                        })),
                    }),
                }}
            />
        </SiteShell>
    );
}
