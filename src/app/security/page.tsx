import type {Metadata} from "next";
import Link from "next/link";
import {
    Boxes,
    ExternalLink,
    FileKey,
    Globe,
    KeyRound,
    ListChecks,
    Lock,
    Server,
    ShieldAlert,
    ShieldCheck,
    TriangleAlert,
} from "lucide-react";
import {SiteShell} from "@/components/site/site-shell";

/**
 * The SECURITY statement page — the plain-language reading of the
 * repository's security policy (docs/security.md) against the code it
 * describes: the API guard in src/proxy.ts, the hardening headers in
 * next.config.ts, the collaboration room model in the collab relay
 * route, and the sandboxing boundaries of the architecture page. Six
 * layers, an exposed-port checklist, honest limits, and how to report.
 */

export const metadata: Metadata = {
    title: "Praxam — Security Statement",
    description:
        "The layered security model of a localhost-first IDE that runs code: the API guard (bearer token plus rate limiting), security headers, sandboxing, collaboration crypto and the exposed-port checklist.",
    alternates: {
        canonical: "/security",
    },
};

/** The six layers of the security posture. */
const LAYERS = [
    {
        icon: Server,
        title: "1. Localhost-first",
        body: "The server binds your machine and the browser UI talks to it same-origin; the desktop build binds the loopback interface strictly, keeping it unreachable from external network interfaces. Exposing the port — docker -p, a reverse proxy, an SSH tunnel — is a deliberate act, never an accident of a default.",
    },
    {
        icon: KeyRound,
        title: "2. The API guard",
        body: "An opt-in APP_ACCESS_TOKEN bearer wall for every /api route, compared without short-circuiting, answering 401 with a token prompt the UI surfaces once. Always-on per-IP sliding-window rate limiting: exec 60/min, AI 40/min, everything else 600/min. The health probe is exempt so uptime monitors can check; the collab relay is exempt because its room door password — a per-room sha256 verifier — authenticates every request itself.",
    },
    {
        icon: ShieldCheck,
        title: "3. Security headers",
        body: "A strict Content-Security-Policy on every route — default-src 'self', object-src 'none', frame-ancestors 'self', connect-src 'self' — with the two documented relaxations the Next.js runtime needs, and AI calls staying same-origin because they are proxied through the app's own routes. Plus nosniff, a no-referrer policy, a Permissions-Policy that disables camera, geolocation, payment and USB and allows the microphone only for the app's own origin (the collaboration session's opt-in voice chat), and HSTS over HTTPS. The e2e suite asserts the headers are present.",
    },
    {
        icon: Boxes,
        title: "4. Sandboxing",
        body: "Extension plugins run in a worker host behind the permission model — no DOM, no files, no network. HTML previews render in sandboxed iframes. Run output is rendered as sanitized text and data, never executed. And every process spawns as an argv array with shell: false, so no injection through filenames or arguments is possible.",
    },
    {
        icon: Lock,
        title: "5. Collaboration crypto",
        body: "Operation payloads ride AES-GCM with per-room keys — a session secret hashed to a non-extractable CryptoKey, a fresh IV per frame — while the relay forwards ciphertext only. Joining requires the room's door password, verified on every connect and every action, with optional rotation that only ever tells the host.",
    },
    {
        icon: FileKey,
        title: "6. No secrets in the repo",
        body: "Configuration is .env-based, and .env (plus .env.* except the example) is gitignored. AI provider keys stay in your browser or in the optional server keyring (~/.praxam/ai-keys.json, mode 0600) — raw keys are never returned by any keyring action.",
    },
] as const;

/** The exposed-port deployment checklist. */
const CHECKLIST = [
    {
        title: "Set APP_ACCESS_TOKEN",
        body: "Required before exposing the port beyond localhost or through the reverse proxy. One long random string in the server environment; the UI asks for it once.",
    },
    {
        title: "Put a TLS-terminating proxy in front",
        body: "The bundled Caddyfile is the worked example — and its flush_interval -1 matters: the collaboration, terminal and run streams are SSE and must never be buffered, or guests see frozen sessions.",
    },
    {
        title: "Keep the door password model",
        body: "Collaboration rooms authenticate with their own per-room password — the sha256 verifier the relay re-checks on every request. Public collaboration links rely on it; that is why the token wall exempts that one route.",
    },
    {
        title: "Consider container isolation",
        body: "The Docker image (Bun, Python and the scientific stack) with volume-mounted scripts keeps the writable surface to the mounted folders. Pin the image to a specific build.",
    },
    {
        title: "Tighten the rest",
        body: "Lower the rate classes for shared machines, and keep AI keys in the server keyring instead of the browser.",
    },
] as const;

/** The visible FAQ — mirrors the FAQPage structured data below. */
const FAQ = [
    {
        q: "Is the API protected when I expose the port?",
        a: "Yes — set APP_ACCESS_TOKEN and every /api route requires the bearer token, with per-IP rate limiting (exec 60/min, AI 40/min, other 600/min) always on. The health probe and the collaboration relay are the two documented exemptions.",
    },
    {
        q: "How are collaboration payloads protected?",
        a: "AES-GCM with per-room keys — a session secret hashed to a non-extractable CryptoKey and a fresh IV per frame. The relay only ever forwards ciphertext, and joining requires the room's door password.",
    },
    {
        q: "What is the model for running code?",
        a: "It runs as your user, locally — the safety is transparency plus sandboxed rendering, not isolation from your own machine. Only run code you read.",
    },
] as const;

export default function SecurityPage() {
    return (
        <SiteShell active="/security">
            {/* ── Hero ──────────────────────────────────────────── */}
            <section aria-label="Introduction" className="border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[12px] font-medium text-emerald-700 dark:text-emerald-400">
                        <ShieldCheck className="size-3.5" aria-hidden="true"/>
                        Security
                    </span>
                    <h1 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">
                        Safe defaults for a tool that runs code
                    </h1>
                    <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
                        Praxam executes code and reads real folders by design, so the posture is
                        layered and written down: a strict filesystem sandbox, argv-only process
                        spawning, opt-in bearer auth, always-on rate limiting, hardening headers
                        on every route, and honest documentation of every deliberate trust
                        decision. The policy is written from the code — file names included — so
                        every claim below can be verified in the repository.
                    </p>
                </div>
            </section>

            {/* ── The layers ────────────────────────────────────── */}
            <section aria-label="The layers" className="border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">The layers</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        Six boundaries, each enforced by a module, a header rule or a test — not
                        by convention.
                    </p>
                    <div className="mt-8 grid gap-4 md:grid-cols-2 lg:grid-cols-3">
                        {LAYERS.map((layer) => (
                            <div key={layer.title} className="flex flex-col gap-2.5 rounded-2xl border border-border/60 bg-card p-5">
                                <layer.icon className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                                <h3 className="text-[15px] font-semibold">{layer.title}</h3>
                                <p className="text-[13px] leading-relaxed text-muted-foreground">{layer.body}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* ── If you expose Praxam ──────────────────────────── */}
            <section aria-label="If you expose Praxam" className="border-b border-border/60 bg-muted/20">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <div className="flex items-center gap-2.5">
                        <Globe className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                        <h2 className="text-2xl font-bold tracking-tight">If you expose Praxam</h2>
                    </div>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        Localhost is the supported default. If you deliberately go beyond it — a
                        LAN share, a container port, a public collaboration host — run the
                        checklist first.
                    </p>
                    {/* The checklist, as cards. */}
                    <div className="mt-8 grid gap-4 md:grid-cols-2">
                        {CHECKLIST.map((item) => (
                            <div key={item.title} className="flex gap-3 rounded-2xl border border-border/60 bg-card p-5">
                                <ListChecks
                                    className="mt-0.5 size-5 shrink-0 text-emerald-600 dark:text-emerald-400"
                                    aria-hidden="true"
                                />
                                <div className="flex flex-col gap-1">
                                    <h3 className="text-[15px] font-semibold">{item.title}</h3>
                                    <p className="text-[13px] leading-relaxed text-muted-foreground">{item.body}</p>
                                </div>
                            </div>
                        ))}
                    </div>
                    {/* The two configuration snippets that matter. */}
                    <div className="mt-6 grid gap-4 lg:grid-cols-2">
                        <pre
                            aria-label="The access token and rate limit environment variables"
                            className="overflow-x-auto rounded-xl border border-border/60 bg-muted/40 p-4 font-mono text-[12px] leading-relaxed"
                        >{`# the wall, before anything else
APP_ACCESS_TOKEN=<long-random-string>

# per-IP rate classes (requests per minute; 0 disables)
APP_RATE_LIMIT_EXEC=60      # run, console, term, debug, tests
APP_RATE_LIMIT_AI=40        # the ai- routes
APP_RATE_LIMIT_OTHER=600    # everything else`}</pre>
                        <pre
                            aria-label="The bundled Caddyfile reverse proxy excerpt"
                            className="overflow-x-auto rounded-xl border border-border/60 bg-muted/40 p-4 font-mono text-[12px] leading-relaxed"
                        >{`# the bundled Caddyfile: TLS in front,
# SSE never buffered
reverse_proxy localhost:3333 {
    flush_interval -1
}`}</pre>
                    </div>
                    {/* Honest limits — stated plainly. */}
                    <div className="mt-6 flex flex-col gap-2.5 rounded-2xl border border-border/60 bg-card p-5">
                        <div className="flex items-center gap-2.5">
                            <TriangleAlert className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                            <h3 className="text-[15px] font-semibold">Honest limits</h3>
                        </div>
                        <ul className="flex list-disc flex-col gap-1.5 pl-5 text-[13px] leading-relaxed text-muted-foreground">
                            <li>
                                The rate-limit buckets live in the proxy runtime&apos;s memory:
                                accurate for a single self-hosted instance, not a distributed
                                deployment.
                            </li>
                            <li>
                                The API-client workbench includes a relay that can fetch any
                                http/https URL — behind the token wall it is your SSRF surface,
                                so scope it at your reverse proxy if that matters to you.
                            </li>
                            <li>
                                Desktop release binaries are not code-signed: expect the
                                operating system&apos;s caution prompt on first launch, and verify
                                downloads against the SHA-256 checksums attached to every
                                release.
                            </li>
                        </ul>
                    </div>
                </div>
            </section>

            {/* ── Reporting & FAQ ───────────────────────────────── */}
            <section aria-label="Reporting and frequently asked questions" className="bg-muted/30">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <div className="flex items-center gap-2.5">
                        <ShieldAlert className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                        <h2 className="text-2xl font-bold tracking-tight">Reporting</h2>
                    </div>
                    <div className="mt-4 flex flex-col gap-3 rounded-2xl border border-border/60 bg-card p-5">
                        <p className="text-[13px] leading-relaxed text-muted-foreground">
                            The policy ships with the repository: report privately through the
                            repository&apos;s security contact (GitHub security advisories) or the
                            author&apos;s email in CITATION.cff — do not open public issues for
                            exploitable findings. Include the route or file involved and a
                            minimal reproduction; a fix plus a regression test is the expected
                            outcome.
                        </p>
                        <p className="text-[13px] leading-relaxed text-muted-foreground">
                            Everything else — bugs, hardening ideas, documentation gaps — goes to{" "}
                            <a
                                href="https://github.com/HossamBalaha/Praxam/issues"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-medium text-emerald-600 underline-offset-2 hover:underline dark:text-emerald-400"
                            >
                                the repository issues
                                <ExternalLink className="size-3.5" aria-hidden="true"/>
                            </a>, and the full policy lives in the repository&apos;s{" "}
                            <a
                                href="https://github.com/HossamBalaha/Praxam/blob/main/docs/security.md"
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 font-medium text-emerald-600 underline-offset-2 hover:underline dark:text-emerald-400"
                            >
                                SECURITY.md
                                <ExternalLink className="size-3.5" aria-hidden="true"/>
                            </a>
                            .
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
                    <p className="mt-8 text-[13px] leading-relaxed text-muted-foreground">
                        Want the full picture — how runs are fenced, what the workers do, what is
                        deliberately not sandboxed? Read the{" "}
                        <Link
                            href="/architecture"
                            className="font-medium text-emerald-600 underline-offset-2 hover:underline dark:text-emerald-400"
                        >
                            architecture &amp; safety page
                        </Link>{" "}
                        and the{" "}
                        <Link
                            href="/privacy"
                            className="font-medium text-emerald-600 underline-offset-2 hover:underline dark:text-emerald-400"
                        >
                            privacy statement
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
