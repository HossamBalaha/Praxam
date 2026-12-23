import type {Metadata} from "next";
import Link from "next/link";
import {
    ChevronDown,
    Download,
    ExternalLink,
    Laptop,
    Monitor,
    RefreshCw,
    Search,
    ShieldCheck,
    Terminal,
} from "lucide-react";
import {cn} from "@/lib/utils";
import {SiteShell} from "@/components/site/site-shell";
import packageJson from "../../../package.json";

/**
 * The DESKTOP DOWNLOAD HUB — the public page for the Electron builds
 * of Praxam. Every fact here mirrors the release pipeline: the
 * artifact names come from the electron-builder config in package.json
 * (the win/linux/mac artifactName templates), the checksum story from
 * .github/workflows/release-desktop.yml (SHA-256 files attached to
 * every GitHub Release), and the interpreter discovery note from the
 * README's desktop section.
 *
 * DYNAMIC RELEASE RESOLUTION: the version this page serves is NOT a
 * hardcoded constant. At render time the page asks GitHub for the
 * repository's latest published release (cached one hour through
 * Next's fetch revalidation), so the moment a newer release is
 * published, "Pick your platform" and every artifact name, checksum
 * row and verify command follow it automatically — no code change, no
 * redeploy of this page's content. When GitHub cannot be reached
 * (offline build, air-gapped mirror), the page falls back to the
 * version of the app that rendered it (package.json) and says so
 * plainly — never a wrong artifact name.
 */

export const metadata: Metadata = {
    title: "Download Praxam — desktop builds for Windows, macOS and Linux",
    description:
        "Portable executables and system installers for Windows, macOS and Linux — the same Praxam IDE as the browser, wrapped in an Electron window, with SHA-256 checksums published with every release.",
    alternates: {
        canonical: "/download",
    },
};

/** Revalidate the whole page hourly — the release lookup cadence. */
export const revalidate = 3600;

/** Where the artifacts and their checksum files are published. */
const RELEASES_URL = "https://github.com/HossamBalaha/Praxam/releases";

/** The GitHub API endpoint that answers the latest published release. */
const LATEST_RELEASE_API = "https://api.github.com/repos/HossamBalaha/Praxam/releases/latest";

/** The version of the app that rendered this page — the OFFLINE
 *  fallback when GitHub cannot be reached (never a stale guess). */
const BUNDLED_VERSION: string = packageJson.version;

/** The resolved release this page serves: version, tag, where it
 *  came from (so the hero can be honest about the source) and the
 *  LIVE sha256 digests of its assets. */
interface ResolvedRelease {
    /** Plain version number ("0.3.2") — builds every artifact name. */
    version: string;
    /** The git tag the artifacts are attached to ("v0.3.2"). */
    tag: string;
    /** True when the version came from the GitHub latest-release API;
     *  false when it is the bundled fallback. */
    fromGitHub: boolean;
    /** When the resolved release was published (ISO string, or null
     *  for the bundled fallback). */
    publishedAt: string | null;
    /** Live sha256 digests per artifact NAME (GitHub's own asset.digest
     *  values) — the checksum table pins the actual verification values
     *  instead of pointing at prose ("no checksum/signature pinning —
     *  surfaced, never verified"). Empty for the bundled fallback. */
    digests: Record<string, string>;
}

/** A loose semver-ish shape: 1..4 dot-separated numeric groups. */
const VERSION_RE = /^\d+(?:\.\d+){1,3}(?:[-+][0-9A-Za-z.-]+)?$/;

/** Ask GitHub for the latest published release; null on any failure
 *  (offline, rate-limited, malformed) so the caller falls back. The
 *  fetch is cached one hour by Next's data cache — the hourly page
 *  revalidation re-asks at most that often. */
async function fetchLatestRelease(): Promise<ResolvedRelease | null> {
    try {
        const res = await fetch(LATEST_RELEASE_API, {
            next: {revalidate: 3600},
            headers: {Accept: "application/vnd.github+json"},
            signal: AbortSignal.timeout(8_000),
        });
        if (!res.ok) return null;
        const data = (await res.json()) as {tag_name?: unknown; published_at?: unknown; assets?: unknown};
        const tag = typeof data.tag_name === "string" ? data.tag_name.trim() : "";
        if (!tag) return null;
        const version = tag.startsWith("v") ? tag.slice(1) : tag;
        if (!VERSION_RE.test(version)) return null;
        const publishedAt =
            typeof data.published_at === "string" && data.published_at.length > 0
                ? data.published_at
                : null;
        // The assets' OWN sha256 digests (GitHub computes and serves them
        // per asset) — rendered directly in the checksum table below so
        // the page pins the verification values a user should compare a
        // download against.
        const digests: Record<string, string> = {};
        if (Array.isArray(data.assets)) {
            for (const asset of data.assets as Array<{name?: unknown; digest?: unknown}>) {
                const name = typeof asset.name === "string" ? asset.name : "";
                const digest = typeof asset.digest === "string" ? asset.digest : "";
                if (name && digest.startsWith("sha256:")) digests[name] = digest.slice("sha256:".length);
            }
        }
        return {version, tag: `v${version}`, fromGitHub: true, publishedAt, digests};
    } catch {
        return null; // offline / timeout / DNS — the bundled fallback below
    }
}

/** Resolve the release this page documents: the GitHub answer when it
 *  is available, else the version of the running build. */
async function resolveRelease(): Promise<ResolvedRelease> {
    const latest = await fetchLatestRelease();
    if (latest) return latest;
    return {
        version: BUNDLED_VERSION,
        tag: `v${BUNDLED_VERSION}`,
        fromGitHub: false,
        publishedAt: null,
        digests: {},
    };
}

/** The direct-download URL of one release artifact (asset on the
 *  release tag — the button target of every download card). */
function releaseAssetUrl(tag: string, file: string): string {
    return `${RELEASES_URL}/download/${tag}/${file}`;
}

/** Human "released <…>" note for the hero badge (null → no note). */
function releasedLabel(release: ResolvedRelease): string | null {
    if (!release.publishedAt) return null;
    try {
        return new Date(release.publishedAt).toLocaleDateString("en-US", {
            year: "numeric",
            month: "short",
            day: "numeric",
        });
    } catch {
        return null;
    }
}

/* ── Data: the per-OS download cards ──────────────────────────────── */

/** One downloadable artifact: the exact file name plus a plain-language note. */
interface DownloadArtifact {
    file: string;
    note: string;
}

/** One OS card: icon, subtitle, artifacts, install steps, shell commands and requirements. */
interface OsCard {
    id: string;
    icon: typeof Monitor;
    title: string;
    subtitle: string;
    artifacts: DownloadArtifact[];
    steps: string[];
    commands: string[];
    requirements: string[];
}

/** The three platform cards — artifact names follow the electron-builder
 *  templates exactly, templated on the RESOLVED release version. */
function buildOsCards(version: string): OsCard[] {
    return [
        {
            id: "windows",
            icon: Monitor,
            title: "Windows",
            subtitle: "x64",
            artifacts: [
                {
                    file: `Praxam-${version}-win-x64-Portable.exe`,
                    note: "Portable — a single file, no install",
                },
                {
                    file: `Praxam-${version}-win-x64-Setup.exe`,
                    note: "Setup — the assisted NSIS installer",
                },
            ],
            steps: [
                "Setup: run the Setup exe. The assisted installer installs per-user, lets you choose the installation directory, and creates desktop and Start-menu shortcuts plus a run-after-install checkbox.",
                "Portable: launch the Portable exe directly. One file, nothing is installed — replace the file to upgrade.",
                "First launch: SmartScreen shows its caution prompt for the unsigned build. Choose More info, then Run anyway (portable) or Yes (installer).",
            ],
            commands: [],
            requirements: ["Windows 10 or newer", "64-bit (x64)"],
        },
        {
            id: "linux",
            icon: Terminal,
            title: "Linux",
            subtitle: "x64",
            artifacts: [
                {
                    file: `Praxam-${version}-linux-x64-Portable.AppImage`,
                    note: "Portable — the single-file AppImage",
                },
                {
                    file: `Praxam-${version}-linux-x64-Setup.deb`,
                    note: "Setup — the Debian/Ubuntu package",
                },
            ],
            steps: [
                "AppImage: make the file executable, then run it (commands below). Replace the file to upgrade.",
                "Debian/Ubuntu: install the Setup deb with apt — a newer Setup upgrades the installed package in place.",
                "First launch: Linux shows no OS prompt, but the AppImage and deb are unsigned like every other artifact.",
            ],
            commands: [
                `chmod +x Praxam-${version}-linux-x64-Portable.AppImage\n./Praxam-${version}-linux-x64-Portable.AppImage`,
                `sudo apt install ./Praxam-${version}-linux-x64-Setup.deb`,
            ],
            requirements: ["x64 with glibc 2.31 or newer", "Ubuntu 20.04 or newer (or an equivalent distribution)"],
        },
        {
            id: "macos",
            icon: Laptop,
            title: "macOS",
            subtitle: "arm64 and x64",
            artifacts: [
                {
                    file: `Praxam-${version}-mac-arm64-Portable.zip`,
                    note: "Portable — Apple Silicon — unzips a ready-to-run app",
                },
                {
                    file: `Praxam-${version}-mac-arm64-Setup.dmg`,
                    note: "Setup — Apple Silicon — the disk image with drag-to-Applications",
                },
                {
                    file: `Praxam-${version}-mac-x64-Portable.zip`,
                    note: "Portable — Intel — unzips a ready-to-run app",
                },
                {
                    file: `Praxam-${version}-mac-x64-Setup.dmg`,
                    note: "Setup — Intel — the disk image with drag-to-Applications",
                },
            ],
            steps: [
                "Setup: open the Setup dmg and drag Praxam into Applications. During an upgrade, Finder asks to Replace the older copy.",
                "Portable: unzip the Portable zip wherever you want and launch the app from there.",
                "First launch: the app is unsigned, so Gatekeeper blocks it. Right-click the app, choose Open, then Open again — or use System Settings, Privacy and Security, Open Anyway.",
            ],
            commands: [],
            requirements: ["macOS 11 Big Sur or newer", "Apple Silicon (arm64) or Intel (x64) — a build for each"],
        },
    ];
}

/** Every artifact of the release, in workflow order — the checksums table body. */
function buildChecksumArtifacts(version: string): string[] {
    return [
        `Praxam-${version}-win-x64-Portable.exe`,
        `Praxam-${version}-win-x64-Setup.exe`,
        `Praxam-${version}-linux-x64-Portable.AppImage`,
        `Praxam-${version}-linux-x64-Setup.deb`,
        `Praxam-${version}-mac-arm64-Portable.zip`,
        `Praxam-${version}-mac-arm64-Setup.dmg`,
        `Praxam-${version}-mac-x64-Portable.zip`,
        `Praxam-${version}-mac-x64-Setup.dmg`,
    ];
}

/** The three verification commands, one per platform. */
function buildVerifyCommands(version: string) {
    return [
        {
            label: "Windows (Command Prompt)",
            command: `certutil -hashfile Praxam-${version}-win-x64-Setup.exe SHA256`,
        },
        {
            label: "macOS (Terminal)",
            command: `shasum -a 256 Praxam-${version}-mac-arm64-Setup.dmg`,
        },
        {
            label: "Linux",
            command: `sha256sum Praxam-${version}-linux-x64-Portable.AppImage`,
        },
    ];
}

/** In-browser digest verification — the page is a SERVER
 *  component, so the Verify buttons ride this tiny vanilla script
 *  instead of a client component: one delegated click listener wires
 *  every row (the window flag keeps it single-install under React
 *  re-mounts). Clicking streams the artifact with fetch + body
 *  getReader(), shows live progress (bytes vs Content-Length when the
 *  server sends one), hashes the accumulated bytes with
 *  crypto.subtle.digest("SHA-256", …), and compares the lowercase hex
 *  against the published digest (a leading "sha256:" is stripped).
 *  Results render inline next to the button: "Verified ✓" (green) /
 *  "Digest mismatch ✗" (red, computed hash on hover) / "Verification
 *  failed (network)" for fetch errors — the table itself never
 *  breaks. */
const VERIFY_WIRING_SNIPPET = `
(function () {
    if (window.__praxamVerifyWired) return;
    window.__praxamVerifyWired = true;

    function bytesLabel(n) {
        if (n >= 1048576) return (n / 1048576).toFixed(1) + " MB";
        if (n >= 1024) return Math.round(n / 1024) + " KB";
        return n + " B";
    }

    function paint(slot, text, classes, title) {
        slot.textContent = text;
        slot.className = classes;
        if (title) slot.setAttribute("title", title);
        else slot.removeAttribute("title");
    }

    async function verifyArtifact(button) {
        var slot = document.getElementById(button.getAttribute("data-verify-out") || "");
        if (!slot) return;
        var expected = (button.getAttribute("data-verify-digest") || "").replace(/^sha256:/, "").toLowerCase();
        if (!expected) return;
        button.disabled = true;
        var idle = "font-mono text-[11px] text-muted-foreground";
        var good = "font-mono text-[11px] text-emerald-600 dark:text-emerald-400";
        var bad = "font-mono text-[11px] text-red-600 dark:text-red-400";
        paint(slot, "Verifying…", idle);
        try {
            var response = await fetch(button.getAttribute("data-verify-url") || "");
            if (!response.ok || !response.body) throw new Error("HTTP " + response.status);
            var total = parseInt(response.headers.get("Content-Length") || "0", 10) || 0;
            var reader = response.body.getReader();
            var chunks = [];
            var received = 0;
            for (;;) {
                var step = await reader.read();
                if (step.done) break;
                chunks.push(step.value);
                received += step.value.byteLength;
                paint(
                    slot,
                    total > 0
                        ? "Verifying… " + Math.min(99, Math.round((received * 100) / total)) + "%"
                        : "Verifying… " + bytesLabel(received),
                    idle
                );
            }
            var bytes = new Uint8Array(received);
            var offset = 0;
            for (var i = 0; i < chunks.length; i++) {
                bytes.set(chunks[i], offset);
                offset += chunks[i].byteLength;
            }
            var digest = await crypto.subtle.digest("SHA-256", bytes);
            var hex = Array.prototype.map.call(
                new Uint8Array(digest),
                function (byte) { return byte.toString(16).padStart(2, "0"); }
            ).join("");
            if (hex === expected) {
                paint(slot, "Verified ✓", good, "Computed SHA-256: " + hex);
            } else {
                paint(slot, "Digest mismatch ✗", bad, "Computed SHA-256: " + hex + " — published: " + expected);
            }
        } catch (error) {
            paint(slot, "Verification failed (network)", bad, String((error && error.message) || error));
        } finally {
            button.disabled = false;
        }
    }

    document.addEventListener("click", function (event) {
        var target = event.target;
        var button = target && target.closest ? target.closest("[data-verify-url]") : null;
        if (!button) return;
        event.preventDefault();
        verifyArtifact(button);
    });
})();
`;

/** The FAQ — rendered as native details/summary items AND as FAQPage JSON-LD below. */
const FAQ_ITEMS = [
    {
        "@type": "Question",
        name: "Why does the download show a generic icon while it is downloading?",
        acceptedAnswer: {
            "@type": "Answer",
            text: "An in-progress download is an unfinished temporary file, and no browser reads inside an unfinished executable to find its icon — so Firefox, Chrome, Edge and Safari all show their own generic placeholder glyph for every app on every site, Praxam included. The moment the download completes, the operating system reads the icon that was embedded in the file at build time and the real Praxam icon replaces the placeholder automatically. The icon was never a sign of what the file contains: verify the download against the SHA-256 checksums published with each release instead.",
        },
    },
    {
        "@type": "Question",
        name: "Is there a portable version?",
        acceptedAnswer: {
            "@type": "Answer",
            text: "Yes. Every platform ships a portable artifact next to its installer: a single-file .exe on Windows, an AppImage on Linux, and a .zip with a ready-to-run app on macOS. Nothing is installed and nothing outside the folder you launch it from is touched — replace the file to upgrade.",
        },
    },
    {
        "@type": "Question",
        name: "Does the desktop app bundle Python?",
        acceptedAnswer: {
            "@type": "Answer",
            text: "No. The desktop app is the same IDE as the browser version and ships no interpreter. It discovers the Pythons on your machine automatically — system interpreters plus conda, pyenv, uv and venv environments, including your own venvs when the app is launched under sudo — and you pin the one to run with in Settings, Python. If nothing is found, install Python 3 on your PATH.",
        },
    },
    {
        "@type": "Question",
        name: "Are the builds signed?",
        acceptedAnswer: {
            "@type": "Answer",
            text: "No. The release binaries are not code-signed, so Windows SmartScreen and macOS Gatekeeper show their standard caution prompt on first launch — expected for unsigned builds, not a sign of corruption. Verify your download against the SHA-256 checksums published with each release, then open past the prompt: on Windows choose More info, then Run anyway; on macOS right-click the app and choose Open; on Linux make the AppImage executable with chmod +x.",
        },
    },
    {
        "@type": "Question",
        name: "How does this page know which version is latest?",
        acceptedAnswer: {
            "@type": "Answer",
            text: "The page asks the GitHub Releases API for the repository's latest published release when it renders (and re-asks at most once an hour), so a newly published release shows up here automatically — the version badge, every artifact name, the checksum table and the verification commands all follow it. If GitHub cannot be reached, the page falls back to the version of the build that served it and labels that clearly, so it never lists artifact names that do not exist.",
        },
    },
];

/* ── The page ─────────────────────────────────────────────────────── */

export default async function DownloadHubPage() {
    // The resolved release — GitHub's latest, or the bundled fallback.
    const release = await resolveRelease();
    const osCards = buildOsCards(release.version);
    const checksumArtifacts = buildChecksumArtifacts(release.version);
    const verifyCommands = buildVerifyCommands(release.version);
    const released = releasedLabel(release);

    return (
        <SiteShell active="/download">
            {/* ── Hero: the promise + the releases button ─────────── */}
            <section aria-label="Praxam desktop download" className="border-b border-border/60 bg-gradient-to-b from-muted/40 to-background">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[12px] font-medium text-emerald-700 dark:text-emerald-400">
                        <Download className="size-3.5" aria-hidden="true"/>
                        v{release.version} — Windows, macOS and Linux
                        {released ? ` · released ${released}` : ""}
                    </span>
                    {/* The honest source line: where this version number
                        came from — the live GitHub answer, or this
                        build's own version because GitHub was
                        unreachable. */}
                    <p className="mt-2 flex flex-wrap items-center gap-1.5 text-[12px] text-muted-foreground">
                        <RefreshCw className="size-3" aria-hidden="true"/>
                        {release.fromGitHub ? (
                            <>
                                This is the latest published release (checked live against GitHub, refreshed hourly).
                                A newer release appears here automatically.
                            </>
                        ) : (
                            <>
                                GitHub could not be reached from this server, so this page lists the version it was
                                built with — the{" "}
                                <a
                                    href={RELEASES_URL}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="font-medium text-emerald-600 underline-offset-2 hover:underline dark:text-emerald-400"
                                >
                                    Releases page
                                </a>{" "}
                                always carries the true latest.
                            </>
                        )}
                    </p>
                    <h1 className="mt-2 text-3xl font-bold tracking-tight sm:text-4xl">Praxam on your desktop</h1>
                    <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
                        The same IDE you can open in a browser tab, wrapped in an Electron window for Windows,
                        macOS and Linux. Every release publishes portable executables and system installers
                        built from the release tag by GitHub Actions, with SHA-256 checksums alongside.
                    </p>
                    <div className="mt-6 flex flex-wrap items-center gap-3">
                        <a
                            href={RELEASES_URL}
                            target="_blank"
                            rel="noreferrer"
                            aria-label="Get the latest release on the GitHub Releases page"
                            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700"
                        >
                            <Download className="size-4" aria-hidden="true"/>
                            Get the latest release
                        </a>
                        <Link
                            href="/ide/"
                            aria-label="Open the IDE in your browser instead"
                            className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-accent"
                        >
                            Open the IDE in your browser
                        </Link>
                    </div>
                </div>
            </section>

            {/* ── The three OS cards ───────────────────────────────── */}
            <section aria-label="Downloads by operating system" className="border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">Pick your platform</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        The desktop app wraps the same IDE in an Electron 45 window, so the requirements
                        below follow the runtime. Every download button links straight to the matching
                        artifact on the {release.tag} release — a portable build you just run, and a
                        setup one that installs (macOS ships both for Apple Silicon and Intel).
                    </p>
                    <div className="mt-8 grid gap-4 md:grid-cols-3">
                        {osCards.map((os) => (
                            <div key={os.id} className="flex flex-col gap-4 rounded-2xl border border-border/60 bg-card p-5">
                                {/* Card header: icon, OS name, arch badge. */}
                                <div className="flex items-center gap-2.5">
                                    <os.icon className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                                    <h3 className="text-[15px] font-semibold">{os.title}</h3>
                                    <span className="ml-auto rounded-full border border-border/60 bg-muted/40 px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                                        {os.subtitle}
                                    </span>
                                </div>
                                {/* The download buttons — one per artifact,
                                    linking straight to the release asset. */}
                                <ul className="flex flex-col gap-2">
                                    {os.artifacts.map((artifact, index) => (
                                        <li key={artifact.file}>
                                            <a
                                                href={releaseAssetUrl(release.tag, artifact.file)}
                                                aria-label={`Download ${artifact.file} from the ${release.tag} release`}
                                                className={cn(
                                                    "flex items-center gap-2 rounded-xl border px-3 py-2 text-left transition-colors",
                                                    index === 0
                                                        ? "border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20"
                                                        : "border-border/60 bg-muted/30 hover:bg-muted/60"
                                                )}
                                            >
                                                <span
                                                    className={cn(
                                                        "flex size-7 shrink-0 items-center justify-center rounded-lg",
                                                        index === 0
                                                            ? "bg-emerald-600 text-white"
                                                            : "border border-border/60 bg-background text-muted-foreground"
                                                    )}
                                                    aria-hidden="true"
                                                >
                                                    <Download className="size-3.5"/>
                                                </span>
                                                <span className="flex min-w-0 flex-col gap-0.5">
                                                    <span
                                                        className={cn(
                                                            "break-all font-mono text-[12px] font-semibold",
                                                            index === 0 && "text-emerald-700 dark:text-emerald-400"
                                                        )}
                                                    >
                                                        {artifact.file}
                                                    </span>
                                                    <span className="text-[11px] text-muted-foreground">{artifact.note}</span>
                                                </span>
                                            </a>
                                        </li>
                                    ))}
                                </ul>
                                {/* Installation steps as an ordered list. */}
                                <div className="flex flex-col gap-2">
                                    <h4 className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
                                        Installation
                                    </h4>
                                    <ol className="list-outside list-decimal space-y-1.5 pl-5 text-[13px] leading-relaxed text-muted-foreground">
                                        {os.steps.map((step) => (
                                            <li key={step}>{step}</li>
                                        ))}
                                    </ol>
                                </div>
                                {/* Shell commands where the platform needs them (Linux). */}
                                {os.commands.length > 0 && (
                                    <div className="flex flex-col gap-2" aria-label={`Terminal commands for ${os.title}`}>
                                        {os.commands.map((command) => (
                                            <pre
                                                key={command}
                                                className="overflow-x-auto rounded-xl border border-border/60 bg-muted/40 p-4 font-mono text-[12px] leading-relaxed"
                                            >
                                                {command}
                                            </pre>
                                        ))}
                                    </div>
                                )}
                                {/* System requirements. */}
                                <div className="flex flex-col gap-2 border-t border-border/40 pt-3">
                                    <h4 className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
                                        System requirements
                                    </h4>
                                    <ul className="list-outside list-disc space-y-1 pl-5 text-[13px] leading-relaxed text-muted-foreground">
                                        {os.requirements.map((requirement) => (
                                            <li key={requirement}>{requirement}</li>
                                        ))}
                                    </ul>
                                </div>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* ── Checksums: what ships, how to verify ────────────── */}
            <section aria-label="SHA-256 checksums and verification" className="border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[12px] font-medium text-emerald-700 dark:text-emerald-400">
                        <ShieldCheck className="size-3.5" aria-hidden="true"/>
                        Verify what you downloaded
                    </span>
                    <h2 className="mt-3 text-2xl font-bold tracking-tight">Checksums with every release</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        Every release ships a <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[12px]">checksums-&lt;platform&gt;.txt</code> file
                        published alongside the artifacts on
                        the <a href={RELEASES_URL} target="_blank" rel="noreferrer" aria-label="Praxam releases on GitHub" className="font-medium text-emerald-600 underline-offset-2 hover:underline dark:text-emerald-400">GitHub Releases page <ExternalLink className="inline size-3 align-baseline" aria-hidden="true"/></a> —
                        the SHA-256 hash of each artifact exactly as CI produced it. Hash your download,
                        compare it to the matching line, and a match proves your copy is bit-identical
                        to the build.
                    </p>
                    {/* The artifact table — every name wraps, so it never overflows. */}
                    <div className="mt-6 overflow-hidden rounded-2xl border border-border/60 bg-card">
                        <table className="w-full border-collapse text-left">
                            <caption className="sr-only">Desktop artifacts and where their SHA-256 checksums are published</caption>
                            <thead>
                                <tr className="border-b border-border/60 bg-muted/40">
                                    <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
                                        Artifact
                                    </th>
                                    <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
                                        SHA-256
                                    </th>
                                    <th scope="col" className="px-4 py-2.5 text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
                                        Verify
                                    </th>
                                </tr>
                            </thead>
                            <tbody>
                                {checksumArtifacts.map((artifact, index) => {
                                    // The published digest for this artifact — empty for the
                                    // bundled fallback (no digests at all) or an asset GitHub
                                    // has not stamped yet.
                                    const digest = release.digests[artifact] ?? "";
                                    return (
                                        <tr key={artifact} className="border-b border-border/40 last:border-b-0">
                                            <td className="break-all px-4 py-2 font-mono text-[12px]">{artifact}</td>
                                            <td className="break-all px-4 py-2 font-mono text-[12px] text-muted-foreground">
                                                {digest || "published with each release"}
                                            </td>
                                            <td className="whitespace-nowrap px-4 py-2">
                                                {/* In-browser digest check — the button is
                                                    plain HTML; the wiring script below the table owns the
                                                    click. No digest → disabled with the explanatory title. */}
                                                <span className="inline-flex items-center gap-2">
                                                    <button
                                                        type="button"
                                                        data-verify-url={releaseAssetUrl(release.tag, artifact)}
                                                        data-verify-digest={digest}
                                                        data-verify-out={`verify-result-${index}`}
                                                        disabled={!digest}
                                                        title={digest ? "Stream this artifact and compare its SHA-256 against the published digest, right here in the browser" : "No digest published for this asset"}
                                                        className="rounded-lg border border-border/60 bg-muted/40 px-2.5 py-1 text-[11px] font-semibold text-foreground transition-colors hover:bg-muted/80 disabled:cursor-not-allowed disabled:opacity-50"
                                                    >
                                                        Verify
                                                    </button>
                                                    {/* The inline result slot the wiring script fills in
                                                        (Verified ✓ / Digest mismatch ✗ / live progress). */}
                                                    <span
                                                        id={`verify-result-${index}`}
                                                        aria-live="polite"
                                                        className="font-mono text-[11px] text-muted-foreground"
                                                    />
                                                </span>
                                            </td>
                                        </tr>
                                    );
                                })}
                            </tbody>
                        </table>
                    </div>
                    {/* The verification wiring — a plain script element so
                        the page stays a server component; see VERIFY_WIRING_SNIPPET above
                        for what it does. */}
                    <script
                        dangerouslySetInnerHTML={{
                            __html: VERIFY_WIRING_SNIPPET,
                        }}
                    />
                    {/* The verification command per platform. */}
                    <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {verifyCommands.map((item) => (
                            <div key={item.label} className="flex flex-col gap-2">
                                <span className="text-[12px] font-semibold uppercase tracking-wide text-muted-foreground">
                                    {item.label}
                                </span>
                                <pre className="overflow-x-auto rounded-xl border border-border/60 bg-muted/40 p-4 font-mono text-[12px] leading-relaxed">
                                    {item.command}
                                </pre>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* ── Bring your own Python ───────────────────────────── */}
            <section aria-label="Python in the desktop app" className="border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <div className="flex flex-col gap-4 rounded-2xl border border-border/60 bg-card p-5 sm:flex-row sm:items-start">
                        <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600/10 text-emerald-600 dark:text-emerald-400" aria-hidden="true">
                            <Search className="size-4.5"/>
                        </span>
                        <div className="flex flex-col gap-2">
                            <h2 className="text-[15px] font-semibold">Bring your own Python</h2>
                            <p className="text-[13px] leading-relaxed text-muted-foreground">
                                The desktop app does not bundle a Python — it is the same IDE as the browser
                                tab, and it uses the interpreters already on your machine. On launch it
                                discovers them automatically: system Pythons plus conda, pyenv, uv and venv
                                environments, including your own venvs when the app is launched under sudo
                                (the scan reads the invoking user&apos;s home too, not just root&apos;s).
                                Pin the one your project runs on in <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[12px]">Settings → Python</code> —
                                and if nothing is found at all, install Python 3 on your PATH or pick a
                                specific interpreter there.
                            </p>
                        </div>
                    </div>
                </div>
            </section>

            {/* -- The download icon phases (browser behavior) -- */}
            <section aria-label="What the download icon looks like at each phase" className="border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">The icon while it downloads</h2>
                    <p className="mt-2 max-w-3xl text-[13px] leading-relaxed text-muted-foreground">
                        A download in progress is an unfinished file, and no browser reads inside a file it has not
                        finished writing — so the placeholder icon you see during the download is the browser&apos;s
                        own generic glyph, on every site, for every app. The real Praxam icon appears the moment the
                        download completes.
                    </p>
                    <div className="mt-5 overflow-x-auto rounded-xl border border-border/60">
                        <table className="w-full text-left text-[13px]">
                            <thead className="bg-muted/60">
                                <tr>
                                    <th scope="col" className="px-4 py-2.5 font-semibold">Phase</th>
                                    <th scope="col" className="px-4 py-2.5 font-semibold">What the download shows</th>
                                    <th scope="col" className="px-4 py-2.5 font-semibold">Why it looks that way</th>
                                </tr>
                            </thead>
                            <tbody className="divide-y divide-border/60">
                                <tr>
                                    <td className="px-4 py-2.5 align-top font-medium">While it downloads</td>
                                    <td className="px-4 py-2.5 align-top">The browser&apos;s own placeholder — a generic file/download glyph in Firefox, Chrome, Edge and Safari alike; not the Praxam icon</td>
                                    <td className="px-4 py-2.5 align-top text-muted-foreground">The in-flight file is an incomplete temp file (<code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[12px]">.part</code> in Firefox, <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[12px]">.crdownload</code> in Chrome/Edge) — it carries no embedded icon yet, and no browser reads inside an unfinished executable to look for one</td>
                                </tr>
                                <tr>
                                    <td className="px-4 py-2.5 align-top font-medium">The moment it completes</td>
                                    <td className="px-4 py-2.5 align-top">The real Praxam icon — the same mark as the installed app, its window, the taskbar entry and the shortcuts</td>
                                    <td className="px-4 py-2.5 align-top text-muted-foreground">The finished <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[12px]">.exe</code> / <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[12px]">.dmg</code> / <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[12px]">.AppImage</code> is a complete file, so the operating system&apos;s icon service reads the icon embedded at build time — the placeholder is swapped automatically</td>
                                </tr>
                                <tr>
                                    <td className="px-4 py-2.5 align-top font-medium">If it stays generic after</td>
                                    <td className="px-4 py-2.5 align-top">An icon-association quirk of that machine&apos;s file explorer — the file itself is still the artifact</td>
                                    <td className="px-4 py-2.5 align-top text-muted-foreground">How the OS <em>paints</em> a file says nothing about its <em>contents</em>: the SHA-256 checksum published with every release proves the file is the one CI built, regardless of what the icon looks like</td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                    <p className="mt-3 text-[12px] text-muted-foreground">
                        The generic icon while downloading is expected — let the download finish and the Praxam icon
                        appears, exactly as it does on the installed application. Verify against the release checksum
                        before the first run either way: the checksum, never the icon, is the proof.
                    </p>
                </div>
            </section>

            {/* ── FAQ + closing CTA ───────────────────────────────── */}
            <section aria-label="Download FAQ and next steps" className="bg-muted/30">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">Before you download</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        The four questions every desktop visitor asks — answered honestly.
                    </p>
                    {/* Native details/summary accordions — no client JS needed. */}
                    <div className="mt-6 flex flex-col gap-3">
                        {FAQ_ITEMS.map((faq) => (
                            <details key={faq.name} className="group rounded-2xl border border-border/60 bg-card p-4">
                                <summary
                                    className="flex cursor-pointer list-none items-center justify-between gap-3 text-[14px] font-semibold [&::-webkit-details-marker]:hidden"
                                    aria-label={`Frequently asked question: ${faq.name}`}
                                >
                                    {faq.name}
                                    <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" aria-hidden="true"/>
                                </summary>
                                <p className="mt-2.5 text-[13px] leading-relaxed text-muted-foreground">
                                    {faq.acceptedAnswer.text}
                                </p>
                            </details>
                        ))}
                    </div>
                    {/* The closing CTA. */}
                    <div className="mt-10 flex flex-col items-center gap-4 text-center">
                        <h3 className="text-xl font-bold tracking-tight">Same IDE, one window</h3>
                        <p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
                            Grab the build for your machine — or keep reading what the desktop app can do,
                            from encrypted collaboration sessions to the plugin system.
                        </p>
                        <div className="flex flex-wrap justify-center gap-3">
                            <a
                                href={RELEASES_URL}
                                target="_blank"
                                rel="noreferrer"
                                aria-label="Get the latest release on the GitHub Releases page"
                                className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700"
                            >
                                <Download className="size-4" aria-hidden="true"/>
                                Get the latest release
                            </a>
                            <Link
                                href="/collaboration"
                                aria-label="Read how live collaboration works"
                                className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-accent"
                            >
                                How collaboration works
                            </Link>
                        </div>
                    </div>
                </div>
            </section>

            {/* ── Structured data: the download FAQ ───────────────── */}
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                    __html: JSON.stringify({
                        "@context": "https://schema.org",
                        "@type": "FAQPage",
                        mainEntity: FAQ_ITEMS,
                    }),
                }}
            />
        </SiteShell>
    );
}
