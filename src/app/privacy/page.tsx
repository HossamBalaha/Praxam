import type {Metadata} from "next";
import Link from "next/link";
import {
    Check,
    Cloud,
    CloudOff,
    Globe,
    HardDrive,
    Image,
    MousePointerClick,
    RefreshCw,
    Sparkles,
    Trash2,
    Users,
} from "lucide-react";
import {SiteShell} from "@/components/site/site-shell";

/**
 * The LOCAL-FIRST PRIVACY statement page — the honest, plain-language
 * inventory of what stays on the machine and what can ever leave.
 * Every claim is drawn from the repository's own documents
 * (docs/security.md, DISCLAIMER.md, the AI guide, the collaboration
 * guide) and the code they point at: localStorage under praxam.*
 * keys, the optional server keyring, AES-GCM collaboration payloads,
 * the GitHub update check and the bring-your-own-endpoint AI model.
 */

export const metadata: Metadata = {
    title: "Praxam — Privacy (Local-First)",
    description:
        "The local-first privacy statement: what stays on your machine, what can leave (only opt-in AI calls, the update check, collaboration you host or join) — and the no-telemetry promise.",
    alternates: {
        canonical: "/privacy",
    },
};

/** What never leaves the machine — the local-first inventory. */
const STAYS = [
    {
        title: "Your project folders and every file",
        body: "Projects are real directories on your disk — nothing is uploaded; the Explorer simply lists them.",
    },
    {
        title: "Your editor buffers and undo history",
        body: "Tabs, split panes, dirty buffers and layout geometry survive reloads through session restore — and the undo history lives right there with your editing session. Nothing is synced.",
    },
    {
        title: "Your settings, snippets and local history",
        body: "Settings live in browser localStorage under praxam.* keys, snippets in ~/.praxam-snippets.json, history snapshots in per-project snapshot directories on disk.",
    },
    {
        title: "Every script run and its output",
        body: "stdout, stderr and cached results stay in browser storage; figures, tables and variables land in per-run temp directories on the machine.",
    },
    {
        title: "The terminal sessions",
        body: "Real shell and Python sessions with capped backlogs and a 30-minute TTL, held in the server's memory on your machine.",
    },
    {
        title: "Collaboration payloads",
        body: "Buffer edits, terminal output, voice chunks and whiteboard strokes travel sealed between participants (AES-GCM on secure origins). The relay holds the room's per-session key in memory and routes packets — it is not a zero-knowledge relay; presence frames (cursors, activity labels) ride as plaintext routing metadata.",
    },
    {
        title: "Extension plugin storage",
        body: "Per-plugin JSON bags in your browser, capped at 64 KB and namespaced by plugin id.",
    },
    {
        title: "Your AI provider configuration and keys",
        body: "Kept in your browser — or in the optional server keyring (~/.praxam/ai-keys.json), where raw keys never travel back to the page.",
    },
] as const;

/** The only things that can leave — each one optional and opt-in. */
const LEAVES = [
    {
        icon: Sparkles,
        title: "1. AI features",
        body: "Chat, completion, test generation and code review send the prompt context you trigger — and only that — to the AI provider you configured (Ollama, LM Studio, vLLM, llama.cpp or any OpenAI-compatible endpoint), using your own key. With no provider configured, nothing is sent and the feature says so.",
    },
    {
        icon: RefreshCw,
        title: "2. The update check",
        body: "A startup ping to the public GitHub Releases API through the app's local server proxy, to notice newer versions. Only the repository name is sent — no usage data. The cadence is configurable in Settings \u2192 Advanced: startup, daily, weekly, or off entirely.",
    },
    {
        icon: Users,
        title: "3. Collaboration",
        body: "If you host or join a session, your editor activity is relayed to the room's participants: cursors, selections and presence as lightweight frames, buffer edits and terminal output as AES-GCM-encrypted payloads. Sessions are off by default, and the hosting scope is a setting.",
    },
    {
        icon: Image,
        title: "4. Images you point an AI vision feature at",
        body: "The only images that can leave are the ones you explicitly ask an AI vision feature to look at — sent to the provider you configured, like every other AI call.",
    },
    {
        icon: Globe,
        title: "5. The optional public-IP lookup",
        body: "Building a collaboration invite with your device's public IP (Settings \u2192 Collaboration \u2192 Use device public IP) asks one of three public echo services (api.ipify.org, ifconfig.me, icanhazip.com). The request sends no payload — the response, your public IP, is written into the invite text you asked for. Never use the button and no lookup happens.",
    },
] as const;

/** The user-triggered downloads and requests — none of them is automatic, each one
 *  follows an explicit click or a tool you started, and each names the host it
 *  talks to. Disclosed so the "what can leave" list is complete. */
const TRIGGERED = [
    {
        title: "OCR language packs",
        body: "The OCR engine and its English model ship inside the app; loading an additional language (a confirm dialog) downloads that one pack from tessdata.projectnaptha.com — never any image you processed.",
    },
    {
        title: "Assisted runtime installs",
        body: "Installing Python, Node or Go through the runtime manager downloads the installer from the language's official host (python.org, nodejs.org, go.dev) with your confirmation.",
    },
    {
        title: "GitHub import, gist sync and PR review",
        body: "Opening a repository or gist, syncing your encrypted settings profile, or posting a review comment talks to api.github.com / codeload.github.com — only when you invoke that tool, with the token you supplied for it (the settings profile is encrypted before it ever leaves).",
    },
    {
        title: "HTTP workbench, page renderer and SSH",
        body: "The HTTP request workbench and the page-render tool fetch the URLs you type (with private-address protections); SSH sessions connect to the hosts you configure; pip/npm installs fetch the packages you name from their registries.",
    },
    {
        title: "Download page release info",
        body: "The download page queries the GitHub Releases API for the latest version number and file sizes so the links always match reality; the desktop build's auto-updater checks the same release feed at launch, and never downloads an update without asking.",
    },
    {
        title: "Markdown badge images",
        body: "Previews of README-style markdown fetch the badge images a document embeds (for example img.shields.io) — the same images any markdown viewer would show, fetched only while the preview is open.",
    },
] as const;

const FAQ = [
    {
        q: "Does Praxam collect anything?",
        a: "The IDE collects nothing: no keystrokes, no files, no run history leave your machine. The WEBSITE pages (not the IDE runs — the loader skips every loopback, private and desktop origin by code) load one analytics container — Google Tag Manager (GTM-N3HPSS2S) — that measures anonymous page views, and only after you accept the consent card (your browser's Do-Not-Track flag or Global Privacy Control signal is honored automatically). After consent, the container's tags may set their own measurement cookies; declining leaves exactly zero third-party requests. It never touches your code, and blocking it changes nothing.",
    },
    {
        q: "Do AI calls send my whole project?",
        a: "No. Only the prompt context you trigger — the open file or selection, the chat messages — is sent, and only to the provider you configured with your own key.",
    },
    {
        q: "Where are my settings stored?",
        a: "In your browser's localStorage on your machine, under praxam.* keys. Projects are real folders on your disk; nothing is synced anywhere.",
    },
    {
        q: "What does the update check send?",
        a: "A read-only query to GitHub's releases API through the app's local server proxy — the repository name only, no code, no identifiers. It can be disabled in Settings \u2192 Advanced.",
    },
] as const;

export default function PrivacyPage() {
    return (
        <SiteShell active="/privacy">
            {/* ── Hero ──────────────────────────────────────────── */}
            <section aria-label="Introduction" className="border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[12px] font-medium text-emerald-700 dark:text-emerald-400">
                        <HardDrive className="size-3.5" aria-hidden="true"/>
                        Privacy — Local-First
                    </span>
                    <h1 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">
                        Local-first is a design decision, not a slogan.
                    </h1>
                    <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
                        Praxam is a localhost-first, single-user tool: the server sits next to your
                        folders, the projects are real directories on your disk, and the per-browser
                        state lives in storage on your machine. This page lists, honestly and in
                        plain language, what stays local and what can ever leave — every item is
                        verifiable in the repository.
                    </p>
                </div>
            </section>

            {/* ── The two lists ─────────────────────────────────── */}
            
            {/* User-triggered requests: the rest of the honest egress list. */}
            <section aria-label="User-triggered requests" className="border-b border-border/60 bg-muted/20">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">User-triggered requests</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        None of these happens on its own. Each one starts with a click or a tool
                        you explicitly started, names the host it talks to, and stops the moment
                        you close it.
                    </p>
                    <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                        {TRIGGERED.map((item) => (
                            <div key={item.title} className="flex flex-col gap-1.5 rounded-2xl border border-border/60 bg-card p-5">
                                <MousePointerClick className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                                <h3 className="text-[15px] font-semibold">{item.title}</h3>
                                <p className="text-[12px] leading-relaxed text-muted-foreground">{item.body}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

<section aria-label="What stays and what can leave" className="border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">The two lists</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        One column never leaves the machine. The other is optional, opt-in, and
                        pointed at services you chose.
                    </p>
                    <div className="mt-8 grid gap-4 lg:grid-cols-2">
                        {/* Stays on your machine. */}
                        <div className="flex flex-col gap-4 rounded-2xl border border-border/60 bg-card p-5">
                            <div className="flex items-center gap-2.5">
                                <HardDrive className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                                <h3 className="text-[15px] font-semibold">What stays on your machine</h3>
                            </div>
                            <ul className="flex flex-col gap-3">
                                {STAYS.map((item) => (
                                    <li key={item.title} className="flex gap-2.5">
                                        <Check
                                            className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                                            aria-hidden="true"
                                        />
                                        <div className="flex flex-col gap-0.5">
                                            <span className="text-[13px] font-medium">{item.title}</span>
                                            <span className="text-[12px] leading-relaxed text-muted-foreground">{item.body}</span>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                        </div>
                        {/* Can leave the machine — all optional, all opt-in. */}
                        <div className="flex flex-col gap-4 rounded-2xl border border-border/60 bg-card p-5">
                            <div className="flex items-center gap-2.5">
                                <Cloud className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                                <h3 className="text-[15px] font-semibold">
                                    What can leave the machine — all optional, all opt-in
                                </h3>
                            </div>
                            <ul className="flex flex-col gap-4">
                                {LEAVES.map((item) => (
                                    <li key={item.title} className="flex gap-2.5">
                                        <item.icon
                                            className="mt-0.5 size-4 shrink-0 text-emerald-600 dark:text-emerald-400"
                                            aria-hidden="true"
                                        />
                                        <div className="flex flex-col gap-0.5">
                                            <span className="text-[13px] font-medium">{item.title}</span>
                                            <span className="text-[12px] leading-relaxed text-muted-foreground">{item.body}</span>
                                        </div>
                                    </li>
                                ))}
                            </ul>
                            <p className="text-[12px] leading-relaxed text-muted-foreground">
                                AI calls leave through the app&apos;s own server routes — the page
                                itself is pinned same-origin by the Content-Security-Policy, and
                                your key is never sent anywhere except the provider you configured
                                it for.
                            </p>
                        </div>
                    </div>
                </div>
            </section>

            {/* ── No telemetry ──────────────────────────────────── */}
            <section aria-label="No telemetry" className="border-b border-border/60 bg-muted/20">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">No telemetry</h2>
                    <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-border/60 bg-card p-5">
                        <div className="flex items-center gap-2.5">
                            <CloudOff className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                            <h3 className="text-[15px] font-semibold">Nothing phones home</h3>
                        </div>
                        <p className="text-[13px] leading-relaxed text-muted-foreground">
                            The IDE collects nothing: no keystrokes, no files, no run history, no
                            crash reports ever leave your machine (the desktop build's opt-in crash
                            dumps stay on your disk), no accounts — and there is no Praxam backend to phone
                            home to. The only automatic outbound call a default install makes is
                            the update check above, and it can be switched off. The one thing the
                            WEBSITE (not the IDE runs) loads is a disclosed analytics container —
                            Google Tag Manager (GTM-N3HPSS2S) — measuring anonymous page views
                            on the public pages, and only after you accept the consent card — your
                            browser's Do-Not-Track flag and the Global Privacy Control signal are
                            honored automatically, and the loader skips every localhost, private
                            and desktop origin by code, so the packaged desktop window never loads
                            it. It never touches your code, and blocking it changes nothing
                            functional.
                        </p>
                    </div>
                </div>
            </section>

            {/* ── Your data, your deletion ──────────────────────── */}
            <section aria-label="Your data, your deletion" className="border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">Your data, your deletion</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        Everything local lives in browser storage or your own folders — clear it
                        from Settings or your disk directly.
                    </p>
                    <div className="mt-8 grid gap-4 md:grid-cols-3">
                        {[
                            {
                                title: "Browser storage",
                                body: "Settings, sessions, run history, the output cache and AI provider configs sit in localStorage under praxam.* keys — the app's own Settings carries clear buttons for the output cache and the run history, and the rest clears with the browser.",
                            },
                            {
                                title: "Your disk",
                                body: "Project folders, the snippets file (~/.praxam-snippets.json), the optional AI keyring (~/.praxam/) and local-history snapshots are ordinary files — delete them like any others.",
                            },
                            {
                                title: "Temp directories",
                                body: "Per-run artifacts (figures, table and variable captures) live in per-run temp directories that are swept automatically after 24 hours.",
                            },
                        ].map((card) => (
                            <div key={card.title} className="flex flex-col gap-2 rounded-2xl border border-border/60 bg-card p-5">
                                <Trash2 className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                                <h3 className="text-[15px] font-semibold">{card.title}</h3>
                                <p className="text-[13px] leading-relaxed text-muted-foreground">{card.body}</p>
                            </div>
                        ))}
                    </div>
                    <p className="mt-6 max-w-3xl text-[13px] leading-relaxed text-muted-foreground">
                        There is no export request to file and no retention window to argue about:
                        if it is gone from your browser and your disk, it is gone. The liability,
                        AI-content and local-execution disclaimers ship with the repository, and
                        the security boundaries are on the{" "}
                        <Link
                            href="/security"
                            className="font-medium text-emerald-600 underline-offset-2 hover:underline dark:text-emerald-400"
                        >
                            security page
                        </Link>
                        .
                    </p>
                </div>
            </section>


            {/* Controller / contact block: who is responsible for the public site. */}
            <section aria-label="Who is responsible" className="border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">Who is responsible</h2>
                    <p className="mt-3 max-w-3xl text-[13px] leading-relaxed text-muted-foreground">
                        The public website and documentation are published by the author, Hossam
                        Magdy Balaha (operator details and contact channels are listed in the
                        project{"'"}s terms page and the repository profile). The IDE itself is
                        self-hosted software running on your own machine — there is no operated
                        service, so no operator sees anything you do with it. For anything touching
                        the website{"'"}s page-view measurement (access, correction or deletion of
                        the anonymous measurement records held by the analytics provider), contact
                        the author through the repository or the portfolio site; the cleanest
                        self-service option is declining the consent card or enabling Do-Not-Track
                        / Global Privacy Control, either of which prevents the measurement from
                        happening at all.
                    </p>
                </div>
            </section>

            {/* ── FAQ ───────────────────────────────────────────── */}
            <section aria-label="Frequently asked questions" className="bg-muted/30">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">Frequently asked</h2>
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
                    <p className="mt-8 text-[13px] leading-relaxed text-muted-foreground">
                        Curious how the runs are fenced instead? Read the{" "}
                        <Link
                            href="/architecture"
                            className="font-medium text-emerald-600 underline-offset-2 hover:underline dark:text-emerald-400"
                        >
                            architecture &amp; safety page
                        </Link>
                        .
                    </p>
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
