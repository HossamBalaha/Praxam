import type {Metadata} from "next";
import Link from "next/link";
import {
    Boxes,
    Braces,
    Cpu,
    Database,
    EyeOff,
    Globe,
    KeyRound,
    Laptop,
    Play,
    Puzzle,
    Radio,
    Terminal,
    TriangleAlert,
    Zap,
} from "lucide-react";
import {SiteShell} from "@/components/site/site-shell";

/**
 * The ARCHITECTURE & SAFETY statement page — the public, plain-language
 * answer to "how can a browser tab run 30 languages without giving the
 * page the keys?". Every claim is drawn from the repository's own
 * contract (docs/developer/architecture.md, docs/SECURITY.md, the
 * plugin guide): the execution ladder, the
 * worker sandbox, sanitized output, the permission model — and the
 * honest section about what is deliberately NOT sandboxed.
 */

export const metadata: Metadata = {
    title: "Praxam — Architecture & Safety",
    description:
        "How a browser IDE runs 30 languages safely: the local execution ladder (POST /api/run, your interpreters, SSE streaming), the worker sandbox, sanitized output and the permission model.",
    alternates: {
        canonical: "/architecture",
    },
};

/** The four run-pipeline steps — the "execution ladder". */
const LADDER = [
    {
        icon: Play,
        title: "1. The editor calls the local API",
        body: "Pressing Run POSTs the script to the same-origin /api/run route served by the Next.js server on your machine. The server sits next to your folders — no code is uploaded anywhere.",
    },
    {
        icon: Cpu,
        title: "2. The server picks the interpreter",
        body: "Python runs through the interpreter you picked: venvs are discovered automatically (conda, pyenv, uv and plain venvs). The other 29 runtimes route through their detected system binaries — node, Rscript, gcc, go run, rustc and the rest — each with install hints when missing.",
    },
    {
        icon: Radio,
        title: "3. Output streams back live",
        body: "stdout and stderr flow back over Server-Sent Events while the script is still running. Every spawn is an argv array with shell: false, under a per-run hard timeout (60 s default, up to 600 s) and output caps.",
    },
    {
        icon: Boxes,
        title: "4. Results are captured, not scraped",
        body: "A per-run prelude captures matplotlib figures, DataFrame tables, a variables snapshot and line coverage into structured results under a per-run temp directory, swept after 24 hours. The Output panel renders them as tabs while the run is live.",
    },
] as const;

/** The three worker-sandbox boundaries. */
const SANDBOX = [
    {
        icon: Zap,
        title: "Highlighting never blocks the UI",
        body: "Syntax tokenization runs in a Web Worker — a 96-entry LRU cache keyed by content digest, with a main-thread fallback if the worker breaks — so the tab stays responsive on 20,000-line files. Heavy text work such as CSV parsing and diffs runs off the main thread too.",
    },
    {
        icon: Puzzle,
        title: "Extensions run in a worker host",
        body: "A plugin is a JSON manifest whose code is injected into a classic Web Worker built from a Blob URL. The worker has no DOM, no file access and no network; it reaches the app only through the praxam.* RPC bridge, and every bridge call is checked against the manifest's declared permissions before the host acts. A failing plugin is logged and shown as stopped — it can never take the IDE down with it.",
    },
    {
        icon: Globe,
        title: "HTML previews render in sandboxed iframes",
        body: "The HTML preview (read mode and the live edit preview) renders inside sandboxed iframe documents, with relative stylesheets and media rewritten through the guarded /api/file route. Notebook HTML output goes further and renders in a fully opaque origin.",
    },
] as const;

/** The sanitized-output rules. */
const SANITIZED = [
    {
        icon: Terminal,
        title: "Terminal output is ANSI-safe",
        body: "Every output surface funnels through the terminal sanitizer before rendering. Hostile control sequences — OSC hyperlink payloads, cursor-mode switches, stray C0 bytes, unterminated escapes — can never corrupt the surrounding DOM; an e2e spec pins exactly that.",
    },
    {
        icon: Database,
        title: "Tables are data, figures are images",
        body: "DataFrames render as table data and variables as grids — never as HTML strings. Matplotlib figures render as images served from the guarded per-run figure route, which validates the run id and figure name and enforces path containment before serving anything.",
    },
    {
        icon: EyeOff,
        title: "Nothing that comes back is executed",
        body: "Run output is rendered by the framework as text and structured data. It is never injected as code, so a script cannot reach back into the UI through its own output.",
    },
    {
        icon: Braces,
        title: "Previews are sanitized before render",
        body: "Markdown renders through a structured pipeline that does not execute embedded HTML. HTML previews live in their sandboxed iframe, and exported HTML inlines SVG figures as base64 so untrusted SVG markup cannot execute.",
    },
] as const;

/** The six extension permissions — the whole plugin security story. */
const PERMISSIONS = [
    {
        name: "commands",
        body: "Register and run commands — the buttons a plugin contributes to the Extensions panel.",
    },
    {
        name: "statusbar",
        body: "Register status-bar items, rendered as chips in the IDE footer (up to four at once).",
    },
    {
        name: "notify",
        body: "Push notifications into the panel's queue.",
    },
    {
        name: "clipboard",
        body: "Declared but reserved — no RPC uses it yet.",
    },
    {
        name: "editor.insertText",
        body: "The single editor permission: insertText, plus hasActiveEditor, getDocument and getSelection reads.",
    },
    {
        name: "storage",
        body: "A per-plugin JSON bag, capped at 64 KB and namespaced by plugin id.",
    },
] as const;

/** The visible FAQ — mirrors the FAQPage structured data below. */
const FAQ = [
    {
        q: "Where does my code run?",
        a: "On your own machine. The editor POSTs the script to the local /api/run route, and the server sitting next to your folders executes it with the interpreter you picked. Nothing is uploaded to a cloud service.",
    },
    {
        q: "Are extensions sandboxed?",
        a: "Yes. Extension code runs in a Web Worker host with no DOM, no file access and no network, reaching the app only through a permission-gated API — every call is checked against the manifest's declared permissions before the host acts.",
    },
    {
        q: "What happens to my output?",
        a: "It is rendered as sanitized text and data — ANSI-safe terminal lines, tables as data, figures as images — never executed. Markdown and HTML previews are sanitized before render.",
    },
] as const;

export default function ArchitecturePage() {
    return (
        <SiteShell active="/architecture">
            {/* ── Hero ──────────────────────────────────────────── */}
            <section aria-label="Introduction" className="border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[12px] font-medium text-emerald-700 dark:text-emerald-400">
                        <Laptop className="size-3.5" aria-hidden="true"/>
                        Architecture &amp; Safety
                    </span>
                    <h1 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">
                        How a browser IDE runs 30 languages safely
                    </h1>
                    <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
                        Praxam is a local-first IDE: the Next.js server sits next to your code and the
                        browser tab is the whole IDE. The whole point is powerful local execution
                        without giving the page the keys — every boundary below is a deliberate,
                        documented decision, written from the code and testable in the repository.
                    </p>
                    {/* Quick facts — the three promises this page unpacks. */}
                    <dl className="mt-6 grid gap-3 sm:grid-cols-3">
                        {[
                            ["Runs execute", "on your machine, never in a cloud"],
                            ["Extensions run", "in a worker sandbox behind permissions"],
                            ["Output renders", "as sanitized text and data"],
                        ].map(([term, def]) => (
                            <div key={term} className="rounded-xl border border-border/60 bg-card px-4 py-3">
                                <dt className="text-[13px] font-semibold">{term}</dt>
                                <dd className="text-[12px] leading-relaxed text-muted-foreground">{def}</dd>
                            </div>
                        ))}
                    </dl>
                </div>
            </section>

            {/* ── The execution ladder ──────────────────────────── */}
            <section aria-label="The execution ladder" className="border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">The execution ladder</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        What actually happens when you press Run — no cloud, no container service,
                        just your machine doing the work.
                    </p>
                    <div className="mt-8 grid gap-4 md:grid-cols-2">
                        {LADDER.map((step) => (
                            <div key={step.title} className="flex flex-col gap-2.5 rounded-2xl border border-border/60 bg-card p-5">
                                <step.icon className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                                <h3 className="text-[15px] font-semibold">{step.title}</h3>
                                <p className="text-[13px] leading-relaxed text-muted-foreground">{step.body}</p>
                            </div>
                        ))}
                    </div>
                    {/* The ladder, as one picture. */}
                    <pre
                        aria-label="The run pipeline from Run button to rendered output"
                        className="mt-6 overflow-x-auto rounded-xl border border-border/60 bg-muted/40 p-4 font-mono text-[12px] leading-relaxed"
                    >{`you press Run
   |
   |   POST /api/run ............. same-origin, the local server
   |
   |   resolve the interpreter ... Python: your pick or a discovered
   |                                venv (conda, pyenv, uv, plain venv)
   |                                others: the detected system runtime
   |
   |   spawn an argv array ........ shell: false, per-run timeout
   |                                (60 s default, up to 600 s)
   |
   |   stdout + stderr ............ SSE stream, live in the panel
   |
   +-- figures, tables, vars ..... structured results, rendered
                                   as data (per-run temp dir)`}</pre>
                    <p className="mt-4 max-w-3xl text-[13px] leading-relaxed text-muted-foreground">
                        All local: the run happens on your machine, with your interpreter, against
                        your folders. The full pipeline contract — SSE framing, timeouts, temp-dir
                        layout — is specified in the repository&apos;s architecture document.
                    </p>
                </div>
            </section>

            {/* ── The worker sandbox ────────────────────────────── */}
            <section aria-label="The worker sandbox" className="border-b border-border/60 bg-muted/20">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">The worker sandbox</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        Heavy work never runs on the UI thread, and third-party code never runs on
                        the page. Three boundaries hold that line.
                    </p>
                    <div className="mt-8 grid gap-4 lg:grid-cols-3">
                        {SANDBOX.map((card) => (
                            <div key={card.title} className="flex flex-col gap-2.5 rounded-2xl border border-border/60 bg-card p-5">
                                <card.icon className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                                <h3 className="text-[15px] font-semibold">{card.title}</h3>
                                <p className="text-[13px] leading-relaxed text-muted-foreground">{card.body}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* ── Sanitized output ──────────────────────────────── */}
            <section aria-label="Sanitized output" className="border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">Sanitized output</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        Everything that returns from a run is rendered as text or sanitized
                        structured data — never executed.
                    </p>
                    <div className="mt-8 grid gap-4 sm:grid-cols-2">
                        {SANITIZED.map((card) => (
                            <div key={card.title} className="flex flex-col gap-2.5 rounded-2xl border border-border/60 bg-card p-5">
                                <card.icon className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                                <h3 className="text-[15px] font-semibold">{card.title}</h3>
                                <p className="text-[13px] leading-relaxed text-muted-foreground">{card.body}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* ── The permission model ──────────────────────────── */}
            <section aria-label="The permission model" className="border-b border-border/60 bg-muted/20">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">The permission model</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        An extension manifest&apos;s <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[12px]">permissions</code> array
                        is the whole security story, enforced host-side on every remote call — a
                        worker can never reach a capability its manifest does not declare.
                    </p>
                    {/* The six permissions, as compact cards. */}
                    <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {PERMISSIONS.map((perm) => (
                            <div key={perm.name} className="flex flex-col gap-2 rounded-2xl border border-border/60 bg-card p-5">
                                <code className="w-fit rounded bg-muted px-1.5 py-0.5 font-mono text-[12px] text-emerald-700 dark:text-emerald-400">
                                    {perm.name}
                                </code>
                                <p className="text-[13px] leading-relaxed text-muted-foreground">{perm.body}</p>
                            </div>
                        ))}
                    </div>
                    {/* The validation gate — expandable detail. */}
                    <details
                        aria-label="The validation gate — expand for detail"
                        className="group mt-6 rounded-2xl border border-border/60 bg-card p-5"
                    >
                        <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
                            <span className="text-[15px] font-semibold">The validation gate</span>
                            <span
                                className="text-[12px] text-muted-foreground transition-transform group-open:rotate-90"
                                aria-hidden="true"
                            >
                                &#x25B8;
                            </span>
                        </summary>
                        <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">
                            Nothing is stored or executed before the check passes: ids must be 2–64
                            characters of letters, digits, dots, dashes or underscores; every
                            permission must be one of the six known values; the code source is
                            capped at 128 KB per plugin and the whole installed list at 512 KB.
                            Every branch is unit-tested, and a &quot;Verify Plugin&quot; tool reports
                            the per-check verdict on any manifest without installing it.
                        </p>
                    </details>
                    {/* The API guard for exposed deployments. */}
                    <div className="mt-6 flex flex-col gap-3 rounded-2xl border border-border/60 bg-card p-5">
                        <div className="flex items-center gap-2.5">
                            <KeyRound className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                            <h3 className="text-[15px] font-semibold">The API guard, for exposed deployments</h3>
                        </div>
                        <p className="text-[13px] leading-relaxed text-muted-foreground">
                            Localhost needs no wall — but the moment the port is exposed, set{" "}
                            <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[12px]">PRAXAM_ACCESS_TOKEN</code> and
                            every <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[12px]">/api</code> route
                            requires an Authorization bearer header, with per-IP rate limiting
                            always on. The health probe stays open for uptime checks, and the
                            collaboration relay is exempt because it carries its own per-room door
                            password — a sha256 verifier the route re-checks on every request.
                        </p>
                        <pre
                            aria-label="Enabling the API access token"
                            className="overflow-x-auto rounded-xl border border-border/60 bg-muted/40 p-4 font-mono text-[12px] leading-relaxed"
                        >{`# expose the port? wall the API first
PRAXAM_ACCESS_TOKEN=<long-random-string>`}</pre>
                        <p className="text-[13px] leading-relaxed text-muted-foreground">
                            The full policy — rate classes, headers, keyring — is on the{" "}
                            <Link
                                href="/security"
                                className="font-medium text-emerald-600 underline-offset-2 hover:underline dark:text-emerald-400"
                            >
                                security page
                            </Link>
                            .
                        </p>
                    </div>
                </div>
            </section>

            {/* ── What is NOT sandboxed ─────────────────────────── */}
            <section aria-label="What is not sandboxed and frequently asked questions" className="bg-muted/30">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">What is NOT sandboxed</h2>
                    <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-border/60 bg-card p-5">
                        <div className="flex items-center gap-2.5">
                            <TriangleAlert className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                            <h3 className="text-[15px] font-semibold">The honest section</h3>
                        </div>
                        <p className="text-[13px] leading-relaxed text-muted-foreground">
                            The runs execute with your user permissions on your machine — exactly
                            like running <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[12px]">python script.py</code> yourself
                            in a terminal. That is the product&apos;s premise: local-first means the
                            IDE can touch what you can touch. So only run code you read. The
                            sandboxing above protects the UI from output, and the permission model
                            protects the app from extensions — but nothing isolates your script
                            from your own files. That is a deliberate, documented trust boundary,
                            spelled out in the repository&apos;s security policy.
                        </p>
                        <p className="text-[13px] leading-relaxed text-muted-foreground">
                            Read the neighbors:{" "}
                            <Link
                                href="/security"
                                className="font-medium text-emerald-600 underline-offset-2 hover:underline dark:text-emerald-400"
                            >
                                the security statement
                            </Link>{" "}
                            for every layer and limit, and{" "}
                            <Link
                                href="/privacy"
                                className="font-medium text-emerald-600 underline-offset-2 hover:underline dark:text-emerald-400"
                            >
                                the privacy statement
                            </Link>{" "}
                            for what never leaves the machine.
                        </p>
                    </div>
                    {/* The visible FAQ — expandable answers. */}
                    <h3 className="mt-10 text-lg font-bold tracking-tight">Frequently asked</h3>
                    <div className="mt-4 flex flex-col gap-3">
                        {FAQ.map((item) => (
                            <details
                                key={item.q}
                                aria-label={`Question: ${item.q}`}
                                className="group rounded-2xl border border-border/60 bg-card p-5"
                            >
                                <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
                                    <span className="text-[15px] font-semibold">{item.q}</span>
                                    <span
                                        className="text-[12px] text-muted-foreground transition-transform group-open:rotate-90"
                                        aria-hidden="true"
                                    >
                                        &#x25B8;
                                    </span>
                                </summary>
                                <p className="mt-3 text-[13px] leading-relaxed text-muted-foreground">{item.a}</p>
                            </details>
                        ))}
                    </div>
                </div>
            </section>

            {/* ── Structured data: the FAQ ──────────────────────── */}
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                    __html: JSON.stringify({
                        "@context": "https://schema.org",
                        "@type": "FAQPage",
                        mainEntity: FAQ.map((item) => ({
                            "@type": "Question",
                            name: item.q,
                            acceptedAnswer: {
                                "@type": "Answer",
                                text: item.a,
                            },
                        })),
                    }),
                }}
            />
        </SiteShell>
    );
}
