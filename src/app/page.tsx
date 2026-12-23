import type {Metadata} from "next";
import Link from "next/link";
import {
    Boxes,
    Braces,
    Download,
    GitBranch,
    Languages,
    Lock,
    MonitorSmartphone,
    Puzzle,
    Rocket,
    ShieldCheck,
    Sparkles,
    Users,
} from "lucide-react";
import {SiteShell} from "@/components/site/site-shell";
import {LandingDemo} from "@/components/site/landing-demo";
import {PluginSpotlight} from "@/components/site/plugin-spotlight";
import {IdeDeepLinkForwarder} from "@/components/site/ide-deep-link-forwarder";
import {APP_VERSION} from "@/lib/config";
import {SiteAssetUrl} from "@/lib/site-nav";

/**
 * The PUBLIC LANDING PAGE — the marketing front page of Praxam. The
 * root route used to BE the IDE; since v0.3.0 the IDE lives at /ide
 * and this page is the indexable, server-rendered front door: the
 * promise, a LIVE read-only editor demo, the feature pillars and the
 * paths into every product surface (tour, download, templates,
 * extensions, feature pages, statements).
 *
 * Old deep links keep working: ?collab= / ?project= / ?template= and
 * #praxam= URLs that land here bounce straight into /ide (the
 * IdeDeepLinkForwarder island below).
 */

export const metadata: Metadata = {
    title: "Praxam — the browser & desktop polyglot IDE (Python first, plus 29+ languages)",
    description:
        "Praxam turns a folder of scripts into a full IDE that runs entirely on your machine — in the browser or as a desktop app. Python gets captured figures, DataFrames and a step-through tutor; 29+ other languages get a Run button. No accounts, no telemetry, local-first by design.",
    alternates: {
        // SiteAssetUrl, not a raw "/": the canonical resolves against the
        // metadataBase in layout.tsx, and a root-absolute path makes the
        // resolver drop the /Praxam base path — the landing page would
        // declare the HOST root (the author's personal site) as its own
        // canonical home instead of this project page. The Pages build
        // needs "/Praxam/" so the canonical matches the sitemap's own
        // root entry (hossambalaha.github.io/Praxam/).
        canonical: SiteAssetUrl("/"),
    },
    openGraph: {
        title: "Praxam — the browser & desktop polyglot IDE",
        description:
            "Python first, plus 29+ languages. Local-first: your projects stay on your disk, the runs execute on your machine. Try the live read-only demo, then open the full IDE — no install, no account.",
        type: "website",
    },
};

/** The six pillars — the feature grid under the hero. */
const PILLARS = [
    {
        icon: Braces,
        title: "Python, treated properly",
        body: "Captured matplotlib figures, DataFrame tables, a variable explorer, coverage, a step-through tutor and live input() answering from the Output panel.",
    },
    {
        icon: Languages,
        title: "30 languages, one IDE",
        body: "JavaScript to F#, Bash to OCaml — every runnable kind gets a detected runtime, a Run button and streaming output, with a worker sandbox and sanitized rendering.",
    },
    {
        icon: Lock,
        title: "Local-first privacy",
        body: "Projects live on your disk, runs execute on your machine, nothing phones home. The optional AI features use your own keys through your own provider.",
    },
    {
        icon: Users,
        title: "Live collaboration",
        body: "Share a room code or link: encrypted cursors, selections, edits and terminal output mirror across participants — with the door password always in your hands.",
    },
    {
        icon: Puzzle,
        title: "A growing extension system",
        body: "Built-in example plugins, installable JSON manifests, a permission model and a write-your-first-plugin guide that seeds the ecosystem.",
    },
    {
        icon: MonitorSmartphone,
        title: "Browser, desktop or Docker",
        body: "The same IDE in a tab, an Electron window (Windows / macOS / Linux) or a container — with the desktop download hub carrying checksums and install steps.",
    },
] as const;

export default function LandingPage() {
    return (
        <SiteShell active="/">
            {/* Old ?collab= / ?project= / ?template= / #praxam= links
                bounce into the IDE before anything renders on top. */}
            <IdeDeepLinkForwarder/>

            {/* ── Hero ──────────────────────────────────────────── */}
            <section className="border-b border-border/60 bg-gradient-to-b from-muted/40 to-background">
                <div className="mx-auto flex w-full max-w-6xl flex-col gap-10 px-4 py-14 lg:py-20">
                    <div className="flex max-w-2xl flex-col gap-5">
                        <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[12px] font-medium text-emerald-700 dark:text-emerald-400">
                            <Sparkles className="size-3.5" aria-hidden="true"/>
                            v{APP_VERSION} — the top-tier IDE parity round
                        </span>
                        <h1 className="text-4xl font-bold leading-tight tracking-tight sm:text-5xl">
                            The polyglot IDE that runs
                            <span className="text-emerald-600 dark:text-emerald-400"> entirely on your machine</span>
                        </h1>
                        <p className="max-w-xl text-[15px] leading-relaxed text-muted-foreground">
                            Praxam turns a folder of scripts into a full IDE — in the browser or as a desktop
                            app. Python first (captured figures, DataFrames, a step-through tutor), plus 29+
                            other languages with a Run button. No accounts. No telemetry. Your code never
                            leaves the machine unless you ask an AI feature to look at it.
                        </p>
                        <div className="flex flex-wrap items-center gap-3">
                            <Link
                                href="/ide/"
                                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700"
                            >
                                <Rocket className="size-4" aria-hidden="true"/>
                                Open the IDE — free, in your browser
                            </Link>
                            <Link
                                href="/tour"
                                className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-accent"
                            >
                                Take the 2-minute tour
                            </Link>
                        </div>
                        <p className="text-[12px] text-muted-foreground">
                            Prefer a window?{" "}
                            <Link href="/download" className="font-medium text-emerald-600 underline-offset-2 hover:underline dark:text-emerald-400">
                                Download the desktop build
                            </Link>{" "}
                            — Windows, macOS and Linux, checksums included.
                        </p>
                    </div>
                    {/* The live, read-only demo — the hero's proof. */}
                    <LandingDemo/>
                </div>
            </section>

            {/* ── The three-step "how it works" strip ────────────── */}
            <section aria-label="How Praxam works" className="border-b border-border/60">
                <div className="mx-auto grid w-full max-w-6xl gap-6 px-4 py-12 md:grid-cols-3">
                    {[
                        {
                            step: "1",
                            title: "Point it at your folder",
                            body: "The projects you already have — a directory of Python scripts, notebooks-in-progress, SQL dumps, Markdown docs. Nothing to upload; the Explorer lists it.",
                            visual: (
                                <div className="flex flex-col gap-1 rounded-lg border border-border/50 bg-muted/30 p-2 font-mono text-[9.5px] text-muted-foreground" aria-hidden="true">
                                    <span className="text-foreground">▾ Python Projects</span>
                                    <span className="pl-3">HelloPraxam.py</span>
                                    <span className="pl-3">MonteCarloPi.py</span>
                                    <span className="pl-3">results.csv</span>
                                    <span>▸ Data &amp; Docs</span>
                                </div>
                            ),
                        },
                        {
                            step: "2",
                            title: "Press Run",
                            body: "Runs execute locally with the interpreter you picked (venvs discovered automatically). Output, figures, tables and variables are captured into the panel.",
                            visual: (
                                <div className="flex flex-col gap-1.5 rounded-lg border border-border/50 bg-muted/30 p-2" aria-hidden="true">
                                    <div className="flex items-center gap-1.5">
                                        <span className="rounded bg-emerald-600 px-1.5 py-0.5 text-[9px] font-semibold text-white">Run</span>
                                        <span className="ml-auto rounded-full border border-border/50 bg-background px-1.5 py-0.5 text-[9px] tabular-nums">1.24s</span>
                                    </div>
                                    <div className="flex flex-col gap-0.5 font-mono text-[9.5px] text-muted-foreground">
                                        <span>100 darts → pi ≈ 3.1600</span>
                                        <span className="text-sky-600 dark:text-sky-400">Figure 1 captured ✓</span>
                                    </div>
                                </div>
                            ),
                        },
                        {
                            step: "3",
                            title: "Share only when you want",
                            body: "Publish a read-only snapshot link, start an encrypted collaboration session, or export everything — figures, tables and history included.",
                            visual: (
                                <div className="flex flex-col gap-1.5 rounded-lg border border-border/50 bg-muted/30 p-2" aria-hidden="true">
                                    <span className="w-fit rounded-full border border-emerald-500/40 bg-emerald-500/10 px-2 py-0.5 text-[9px] font-medium text-emerald-700 dark:text-emerald-400">● live collab room</span>
                                    <span className="w-fit rounded-full border border-border/50 bg-background px-2 py-0.5 text-[9px] text-muted-foreground">read-only snapshot link</span>
                                    <span className="w-fit rounded-full border border-border/50 bg-background px-2 py-0.5 text-[9px] text-muted-foreground">export: HTML · .ipynb · .zip</span>
                                </div>
                            ),
                        },
                    ].map((s) => (
                        <div key={s.step} className="flex flex-col gap-2 rounded-2xl border border-border/60 bg-card p-5">
                            <span
                                className="flex size-8 items-center justify-center rounded-full bg-emerald-600/10 text-sm font-bold text-emerald-600 dark:text-emerald-400"
                                aria-hidden="true"
                            >
                                {s.step}
                            </span>
                            <h3 className="text-[15px] font-semibold">{s.title}</h3>
                            <p className="text-[13px] leading-relaxed text-muted-foreground">{s.body}</p>
                            {/* The miniature visual — each step shows the surface it describes. */}
                            {s.visual}
                        </div>
                    ))}
                </div>
            </section>

            {/* ── The feature pillars ───────────────────────────── */}
            <section aria-label="What Praxam does" className="border-b border-border/60 bg-muted/20">
                <div className="mx-auto w-full max-w-6xl px-4 py-14">
                    <h2 className="text-2xl font-bold tracking-tight">One IDE, the whole practice</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        Theory into practice: everything a script needs between <em>write</em> and{" "}
                        <em>understand</em>, without sending your work to someone else&apos;s computer.
                    </p>
                    <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {PILLARS.map((pillar) => (
                            <div key={pillar.title} className="flex flex-col gap-2.5 rounded-2xl border border-border/60 bg-card p-5">
                                <pillar.icon className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                                <h3 className="text-[15px] font-semibold">{pillar.title}</h3>
                                <p className="text-[13px] leading-relaxed text-muted-foreground">{pillar.body}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* ── The paths into the product ────────────────────── */}
            <section aria-label="Explore Praxam" className="border-b border-border/60">
                <div className="mx-auto grid w-full max-w-6xl gap-4 px-4 py-14 md:grid-cols-2 lg:grid-cols-4">
                    {[
                        {
                            href: "/templates",
                            icon: Boxes,
                            title: "Starter kits",
                            body: "Project templates that open straight into the IDE as preloaded drafts.",
                        },
                        {
                            href: "/extensions",
                            icon: Puzzle,
                            title: "Extensions",
                            body: "The plugin system, example plugins and the first-plugin guide.",
                        },
                        {
                            href: "/collaboration",
                            icon: GitBranch,
                            title: "Collaboration",
                            body: "Hosting, joining, encryption, passwords and firewall troubleshooting.",
                        },
                        {
                            href: "/privacy",
                            icon: ShieldCheck,
                            title: "Local-first privacy",
                            body: "Exactly what stays on the machine and what AI features transmit.",
                        },
                    ].map((card) => (
                        <Link
                            key={card.href}
                            href={card.href}
                            className="group flex flex-col gap-2 rounded-2xl border border-border/60 bg-card p-5 transition-colors hover:border-emerald-500/40 hover:bg-emerald-500/[0.04]"
                        >
                            <card.icon className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                            <h3 className="text-[15px] font-semibold group-hover:text-emerald-700 dark:group-hover:text-emerald-400">
                                {card.title}
                            </h3>
                            <p className="text-[13px] leading-relaxed text-muted-foreground">{card.body}</p>
                        </Link>
                    ))}
                </div>
            </section>

            {/* ── The community plugin spotlight ─────────────── */}
            <PluginSpotlight/>

            <section aria-label="Get started" className="bg-muted/30">
                <div className="mx-auto flex w-full max-w-6xl flex-col items-center gap-4 px-4 py-16 text-center">
                    <h2 className="text-2xl font-bold tracking-tight">Your folder is already a project</h2>
                    <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
                        Open the IDE in this tab and point it at a folder of scripts — or install the desktop
                        app and keep the whole workshop in your dock.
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

            {/* ── Structured data: the app itself ───────────────── */}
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
                            "The browser & desktop polyglot IDE — Python first, plus 29+ languages. Local-first, offline-friendly, with live collaboration and an extension system.",
                        license: "https://creativecommons.org/licenses/by-nc/4.0/",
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
