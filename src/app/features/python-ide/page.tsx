import type {Metadata} from "next";
import Link from "next/link";
import {
    ChartLine,
    ChevronDown,
    Cpu,
    GraduationCap,
    HardDrive,
    Languages,
    MessageSquareText,
    Package,
    Rocket,
    ShieldCheck,
    Table,
    Variable,
} from "lucide-react";
import {SiteShell} from "@/components/site/site-shell";
import {APP_VERSION} from "@/lib/config";

/**
 * The "Online Python IDE" feature page — the SEO page for the search
 * intent behind "online Python IDE / compiler", answered honestly:
 * the IDE renders in a browser tab, but every run executes ON THE
 * USER'S MACHINE through the local server (no upload, no account, no
 * server-side notebooks). The facts come from the docs — the run
 * pipeline (docs/guide/running.md), the Python environment guide
 * (docs/guide/python-environments.md) and the feature inventory
 * (docs/features-overview.md).
 *
 * Server component throughout — the FAQ accordions are native
 * <details>/<summary>, so this page ships no client JavaScript.
 */

export const metadata: Metadata = {
    title: "Online Python IDE — run Python in your browser, keep your files on your machine | Praxam",
    description:
        "A Python IDE that lives in your browser tab and runs your code on your own machine — captured matplotlib figures, pandas DataFrame tables, a variable explorer, coverage, a step-through tutor and live input(). No upload, no account, your files stay on your disk.",
    alternates: {
        canonical: "/features/python-ide",
    },
};

/* The feature grid — the deep Python pipeline, one card per capability. */
const PYTHON_FEATURES = [
    {
        icon: ChartLine,
        title: "Captured matplotlib figures",
        body: "A per-run prelude captures the figures your script produces — they stabilize into the Figures tab while the run is still going, and a persistent figure gallery keeps them afterwards.",
    },
    {
        icon: Table,
        title: "DataFrames, rendered as tables",
        body: "pandas DataFrames are captured as HTML tables and land in the Tables tab beside the streaming text output — stdout, figures and tables from the same run, side by side.",
    },
    {
        icon: Variable,
        title: "The variable explorer",
        body: "Every run takes a variables snapshot into the Variables tab — see what the script built without sprinkling print() calls, and scrub recorded traces back through variable states.",
    },
    {
        icon: GraduationCap,
        title: "Coverage and the step-through tutor",
        body: "Line coverage lands in the Coverage tab and discovered tests in Tests. The Tutor tab records a trace and steps through it — scrubber, narration and a live memory-model diagram (call stack left, heap right) — exportable as HTML, PNG or PDF.",
    },
    {
        icon: MessageSquareText,
        title: "Live input(), answered inline",
        body: "When a script calls input(), a stdin box appears in the Output panel — type the answer and the run continues, with a visible hint that says exactly when the program is blocked.",
    },
    {
        icon: Package,
        title: "Your environments, discovered",
        body: "Conda, pyenv, uv and venv environments are found automatically — project-local venv/ and .venv/ included — Locate venv… pins one from anywhere on disk, a per-folder virtualenv is one click away, and the Dependency Manager installs packages into the selected interpreter.",
    },
] as const;

/* The Output panel's tabs, as documented in docs/guide/running.md. */
const RUN_TABS = [
    {name: "Text", body: "Streaming stdout and stderr, with a wrap toggle, search and folding of repeated lines."},
    {name: "Figures", body: "matplotlib figures, stabilized into the tab as the run produces them."},
    {name: "Tables", body: "DataFrame tables, rendered as proper tables."},
    {name: "Variables", body: "A snapshot of every variable the script built."},
    {name: "Coverage", body: "Line-by-line coverage of the run."},
    {name: "Tests", body: "Discovered pytest results, streaming live."},
] as const;

/* The local-first strip — execution, files, privacy. */
const LOCAL_STRIP = [
    {
        icon: Cpu,
        title: "Execution is local",
        body: "Runs execute on your machine with the interpreter you picked — every run, lint, format and rename is a localhost API call, never a cloud sandbox.",
    },
    {
        icon: HardDrive,
        title: "Files stay on your disk",
        body: "The workspace is a plain folder on your machine — python_scripts/ by default, or any folder you open. The Explorer lists it as it lies; nothing is imported or copied.",
    },
    {
        icon: ShieldCheck,
        title: "Nothing is uploaded",
        body: "There is no database, no account and no cloud. Your code never leaves the machine unless you ask an AI feature to look at it.",
    },
] as const;

/* The FAQ — rendered as details/summary AND reused verbatim in the
 * FAQPage JSON-LD below, so the structured data can never drift. */
const FAQ_ITEMS = [
    {
        question: "Is this an online Python compiler?",
        answer:
            "It runs in the browser, but it executes on your own machine through the local server — your code is never uploaded. There is no server-side notebook or hosted sandbox: the tab is the interface, and the runs happen on your hardware, with your interpreter.",
    },
    {
        question: "Do I need to install anything?",
        answer:
            "The IDE itself opens in your browser — nothing to install for the interface. To run code you need Python 3 on your machine (on PATH, or a specific interpreter picked in Settings → Python); matplotlib and pandas are needed for figure and DataFrame capture, and the built-in Dependency Manager can install them into the selected environment.",
    },
    {
        question: "Can it plot with matplotlib?",
        answer:
            "Yes. A per-run prelude captures matplotlib figures and streams them into the Figures tab while the script is still running, and the persistent figure gallery keeps them afterwards. If no figures appear, install matplotlib and check the interpreter in Settings → Python.",
    },
    {
        question: "Does it support pandas DataFrames?",
        answer:
            "Yes. DataFrames are captured as HTML tables and rendered in the Tables tab of the Output panel as the run streams — next to the text output, the figures and the variables from the same run.",
    },
    {
        question: "Can I use my own virtual environment?",
        answer:
            "Yes. Conda, pyenv, uv and venv environments are discovered automatically — including project-local venv/ and .venv/ folders and the pipenv and poetry homes — and the Locate venv… browser can pin a venv from anywhere on disk. The pick is probed server-side before it is used, and the Dependency Manager installs packages into whatever environment you selected.",
    },
] as const;

export default function PythonIdeFeaturePage() {
    return (
        <SiteShell active="/features/python-ide">
            {/* ── Hero ──────────────────────────────────────────── */}
            <section className="border-b border-border/60 bg-gradient-to-b from-muted/40 to-background">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
                        Online Python IDE — run Python in your browser,{" "}
                        <span className="text-emerald-600 dark:text-emerald-400">keep your files on your machine</span>
                    </h1>
                    <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
                        Praxam is a Python IDE that lives in a browser tab but executes on your own machine,
                        through a local server. Your scripts and data stay in a plain folder on your disk —
                        nothing is uploaded, there is no account to create, and no server-side notebook ever
                        runs your code. Figures, DataFrames, variables and coverage stream into the output
                        panel while the run is still going.
                    </p>
                    <div className="mt-8 flex flex-wrap items-center gap-3">
                        <Link
                            href="/ide/"
                            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700"
                        >
                            <Rocket className="size-4" aria-hidden="true"/>
                            Open the Python IDE
                        </Link>
                        <Link
                            href="/"
                            className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-accent"
                        >
                            <Languages className="size-4" aria-hidden="true"/>
                            See all 30 languages
                        </Link>
                    </div>
                </div>
            </section>

            {/* ── The feature grid ──────────────────────────────── */}
            <section aria-label="The Python pipeline" className="border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">The Python pipeline</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        Python is treated properly, not simulated: a per-run prelude captures what the script
                        produces and streams it into a tabbed output panel — live, while the run is still going.
                    </p>
                    <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {PYTHON_FEATURES.map((feature) => (
                            <div key={feature.title} className="flex flex-col gap-2.5 rounded-2xl border border-border/60 bg-card p-5">
                                <feature.icon className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                                <h3 className="text-[15px] font-semibold">{feature.title}</h3>
                                <p className="text-[13px] leading-relaxed text-muted-foreground">{feature.body}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* ── What a run looks like ─────────────────────────── */}
            <section aria-label="What a run looks like" className="border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">What a run looks like</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        Press Run (Ctrl+Enter) and the output streams live — the six tabs below fill while the
                        script is still running, and a script that calls input() waits for an answer typed
                        straight into the Output panel.
                    </p>
                    <div className="mt-8 grid gap-6 lg:grid-cols-2">
                        <pre
                            aria-label="An example Python script using pandas, input and matplotlib"
                            className="overflow-x-auto rounded-xl border border-border/60 bg-muted/40 p-4 font-mono text-[12px] leading-relaxed"
                        >{`import matplotlib.pyplot as plt
import pandas as pd

df = pd.DataFrame({"chapter": ["Getting Started", "Projects"], "runs": [42, 17]})
name = input("Your name: ")

print(f"Hello {name}, the table has {len(df)} rows")
plt.bar(df["chapter"], df["runs"])`}</pre>
                        <div className="flex flex-col gap-3">
                            <p className="text-[13px] font-semibold">The Output panel's six tabs, filling live</p>
                            <ul className="flex flex-col gap-2.5">
                                {RUN_TABS.map((tab) => (
                                    <li key={tab.name} className="flex flex-col gap-0.5 rounded-xl border border-border/60 bg-card p-3.5">
                                        <span className="font-mono text-[12px] font-semibold text-emerald-600 dark:text-emerald-400">
                                            {tab.name}
                                        </span>
                                        <span className="text-[13px] leading-relaxed text-muted-foreground">{tab.body}</span>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    </div>
                </div>
            </section>

            {/* ── How it stays yours ────────────────────────────── */}
            <section aria-label="How it stays yours" className="border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">How it stays yours</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        The "online" part is the interface, not your code. Three guarantees hold on every run.
                    </p>
                    <div className="mt-8 grid gap-4 md:grid-cols-3">
                        {LOCAL_STRIP.map((item) => (
                            <div key={item.title} className="flex flex-col gap-2.5 rounded-2xl border border-border/60 bg-card p-5">
                                <item.icon className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                                <h3 className="text-[15px] font-semibold">{item.title}</h3>
                                <p className="text-[13px] leading-relaxed text-muted-foreground">{item.body}</p>
                            </div>
                        ))}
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
                    <h2 className="text-2xl font-bold tracking-tight">Run your first script</h2>
                    <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
                        Open the IDE in this tab and point it at a folder of scripts — or take the language tour
                        first and see the other 29 runtimes.
                    </p>
                    <div className="flex flex-wrap justify-center gap-3">
                        <Link
                            href="/ide/"
                            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700"
                        >
                            <Rocket className="size-4" aria-hidden="true"/>
                            Open the Python IDE
                        </Link>
                        <Link
                            href="/"
                            className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-accent"
                        >
                            <Languages className="size-4" aria-hidden="true"/>
                            See all 30 languages
                        </Link>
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
                            "A local-first browser and desktop IDE with a deep Python pipeline — captured matplotlib figures, DataFrame tables, a variable explorer, coverage, a step-through tutor and live input().",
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
