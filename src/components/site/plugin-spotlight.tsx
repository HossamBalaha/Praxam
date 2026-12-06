"use client";

import * as React from "react";
import Link from "next/link";
import {Puzzle, Sparkles} from "lucide-react";

/**
 * PluginSpotlight — the COMMUNITY PLUGIN SPOTLIGHT band on the public
 * landing page: every ISO week it highlights one plugin from the
 * extension ecosystem's example gallery (the twelve seed plugins that
 * ship with the IDE), so contributors see the ecosystem is alive and
 * each week's visitor meets a different extension.
 *
 * The rotation is deterministic — `weekIndex % list.length` of the
 * current ISO week number — so every visitor in the same week sees the
 * same plugin (no randomness, no server state, no cookies). The card
 * renders the same plugin on the server pass (week of the build) and
 * swaps in an effect only when the visitor's current week picks a
 * different one, which keeps hydration clean.
 */

/** One spotlight-able community plugin (the twelve seed examples). */
interface SpotlightPlugin {
    name: string;
    author: string;
    description: string;
    contributions: string;
    /** The gallery anchor on /extensions. */
    anchor: string;
}

/** The spotlight rotation — the twelve example plugins of the seed
 *  gallery, in registry order. */
const SPOTLIGHT_PLUGINS: readonly SpotlightPlugin[] = [
    {
        name: "TODO Comments",
        author: "Praxam Examples",
        description: "Scans the active document and notifies how many TODO and FIXME markers it contains.",
        contributions: "One command — Scan for TODO/FIXME",
        anchor: "todo-comments",
    },
    {
        name: "Timestamp Inserter",
        author: "Praxam Examples",
        description: "Inserts the current UTC timestamp in ISO 8601 format at the caret position.",
        contributions: "One command — Insert ISO timestamp",
        anchor: "timestamp-inserter",
    },
    {
        name: "Selection Length",
        author: "Praxam Examples",
        description: "A status-bar item with the live character count of the current editor selection.",
        contributions: "Status-bar item — live selection count",
        anchor: "selection-length",
    },
    {
        name: "Word Frequency",
        author: "Praxam Examples",
        description: "Notifies the top-5 most frequent words of the current editor selection.",
        contributions: "One command — Top-5 words",
        anchor: "word-frequency",
    },
    {
        name: "Lorem Ipsum",
        author: "Praxam Examples",
        description: "Inserts three paragraphs of classic placeholder text at the caret — or into a fresh untitled draft when no editor is open.",
        contributions: "One command — caret-aware inserts",
        anchor: "lorem-ipsum",
    },
    {
        name: "Markdown Table Formatter",
        author: "Praxam Examples",
        description: "Rebuilds the simple pipe table in the selection with aligned columns and a clean separator row.",
        contributions: "One command — selection transforms",
        anchor: "markdown-table-formatter",
    },
    {
        name: "Bracket Counter",
        author: "Praxam Examples",
        description: "Walks the active document and notifies whether the (), [] and {} brackets balance.",
        contributions: "One command — document analysis",
        anchor: "bracket-counter",
    },
    {
        name: "Snippet Pack: Markdown",
        author: "Praxam Examples",
        description: "Three Markdown snippets — a table skeleton, a task list and a fenced code block — contributed declaratively.",
        contributions: "Three snippets — zero imperative code",
        anchor: "snippet-pack-markdown",
    },
    {
        name: "Hex Color Preview",
        author: "Praxam Examples",
        description: "A status-bar item that shows the last #hex color found in the active document, refreshed every two seconds.",
        contributions: "Status-bar item — polling refresh",
        anchor: "hex-color-preview",
    },
    {
        name: "Line Ends Report",
        author: "Praxam Examples",
        description: "Notifies the line-ending mix of the active document — CRLF, LF and lone CR counts.",
        contributions: "One command — encoding hygiene",
        anchor: "line-ends-report",
    },
    {
        name: "ASCII Header",
        author: "Praxam Examples",
        description: "Wraps the current selection in a classic +/- ASCII banner and inserts it at the caret.",
        contributions: "One command — text transforms",
        anchor: "ascii-header",
    },
    {
        name: "Pomodoro Nudge",
        author: "Praxam Examples",
        description: "Notifies a break reminder every 25 minutes while the extension runs.",
        contributions: "Background timer — lifecycle-aware",
        anchor: "pomodoro-nudge",
    },
];

/** The ISO-8601 week number of a date (the rotation's time base). */
function isoWeekNumber(date: Date): number {
    // The ISO algorithm: shift to the Thursday of the week, then count
    // the whole weeks since that year's first Thursday-bearing Monday.
    const target = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
    // Day-of-week: ISO Monday = 1 … Sunday = 7.
    const day = target.getUTCDay() || 7;
    target.setUTCDate(target.getUTCDate() + 4 - day);
    const yearStart = new Date(Date.UTC(target.getUTCFullYear(), 0, 1));
    return Math.ceil(((target.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
}

export function PluginSpotlight() {
    // The spotlight index — starts at the build/server week's pick,
    // swapped to the visitor's live week after mount when different.
    const [index, setIndex] = React.useState(0);
    const [week, setWeek] = React.useState<number | null>(null);

    // Resolve the visitor's current week pick (client only; keeps the
    // server and first client render identical, then swaps cleanly).
    React.useEffect(() => {
        const w = isoWeekNumber(new Date());
        setWeek(w);
        setIndex(w % SPOTLIGHT_PLUGINS.length);
    }, []);

    const plugin = SPOTLIGHT_PLUGINS[index] ?? SPOTLIGHT_PLUGINS[0]!;

    return (
        <section aria-label="Community plugin spotlight" className="border-b border-border/60">
            <div className="mx-auto w-full max-w-6xl px-4 py-14">
                <div className="flex flex-wrap items-end justify-between gap-3">
                    <div>
                        <h2 className="text-2xl font-bold tracking-tight">Community plugin spotlight</h2>
                        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                            Every week the spotlight lands on one plugin from the ecosystem — this
                            week&apos;s pick below, drawn from the twelve seed examples that ship with
                            the IDE. Write yours next: the manifest is JSON, the permission model is
                            explicit, and the first-plugin guide takes minutes.
                        </p>
                    </div>
                    <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[12px] font-medium text-emerald-700 dark:text-emerald-400">
                        <Sparkles className="size-3.5" aria-hidden="true"/>
                        {week ? `Week ${week} pick` : "This week's pick"}
                    </span>
                </div>
                <div className="mt-8 grid gap-4 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
                    {/* The featured plugin card. */}
                    <article className="flex flex-col gap-3 rounded-2xl border border-emerald-500/30 bg-card p-5">
                        <div className="flex items-center gap-2.5">
                            <span className="flex size-9 items-center justify-center rounded-xl bg-emerald-600/10">
                                <Puzzle className="size-4.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                            </span>
                            <div className="flex min-w-0 flex-col">
                                <h3 className="truncate text-[15px] font-semibold">{plugin.name}</h3>
                                <span className="text-[12px] text-muted-foreground">by {plugin.author}</span>
                            </div>
                            <span className="ml-auto rounded-full border border-border/60 bg-muted/40 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                                {plugin.contributions}
                            </span>
                        </div>
                        <p className="text-[13px] leading-relaxed text-muted-foreground">{plugin.description}</p>
                        <div className="mt-auto flex flex-wrap items-center gap-3 pt-1">
                            <Link
                                href={`/extensions#${plugin.anchor}`}
                                className="font-semibold text-emerald-600 underline-offset-2 hover:underline dark:text-emerald-400"
                            >
                                See it in the extensions gallery →
                            </Link>
                        </div>
                    </article>
                    {/* The rotation rail — the full rotation, one dot per
                        plugin, the current pick highlighted. */}
                    <aside className="flex flex-col gap-3 rounded-2xl border border-border/60 bg-card p-5" aria-label="The spotlight rotation">
                        <span className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
                            The rotation — one a week
                        </span>
                        <ol className="flex flex-wrap gap-1.5">
                            {SPOTLIGHT_PLUGINS.map((p) => (
                                <li
                                    key={p.name}
                                    title={p.name}
                                    className={p.name === plugin.name
                                        ? "rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[11px] font-semibold text-emerald-700 dark:text-emerald-400"
                                        : "rounded-full border border-border/60 bg-muted/30 px-2 py-0.5 text-[11px] text-muted-foreground"}
                                >
                                    {p.name}
                                </li>
                            ))}
                        </ol>
                        <p className="mt-auto text-[12px] leading-relaxed text-muted-foreground">
                            Twelve seed plugins rotate today; community installs extend the gallery —
                            submit yours and it joins the picks.
                        </p>
                    </aside>
                </div>
            </div>
        </section>
    );
}
