import type {Metadata} from "next";
import Link from "next/link";
import {
    CheckCircle2,
    ChevronDown,
    Eye,
    KeyRound,
    Link2,
    Lock,
    Monitor,
    MousePointerClick,
    TriangleAlert,
    Users,
} from "lucide-react";
import {SiteShell} from "@/components/site/site-shell";

/**
 * The COLLABORATION EXPLAINER — the public page for Praxam's
 * remote-desktop-style remote display. The facts mirror the
 * implementation: the room-code shape and settings from
 * src/lib/collab-store.ts, the hello-frame / door-password contract
 * from src/app/api/collab/route.ts, the frame + input routing from
 * src/lib/remote-display.ts, the capture engines from
 * src/lib/remote-capture.ts, and the firewall guidance from the
 * bundled Caddyfile.
 */

export const metadata: Metadata = {
    title: "Live collaboration in Praxam — the remote display: hosting, joining, encryption and troubleshooting",
    description:
        "Remote-desktop-style sessions in a local-first IDE: guests open the thin /join page, watch the owner's actually running screen in their own draggable popups, and their clicks and keys execute on the owner's machine — every frame and input travels AES-GCM encrypted.",
    alternates: {
        canonical: "/collaboration",
    },
};

/** The table of contents — every section on this page is anchored. */
const PAGE_SECTIONS = [
    {id: "remote-display", label: "The remote display"},
    {id: "hosting", label: "Hosting a session"},
    {id: "joining", label: "Joining a session"},
    {id: "modes", label: "Mirror vs Individual"},
    {id: "encryption", label: "Encryption"},
    {id: "passwords", label: "Passwords"},
    {id: "troubleshooting", label: "Firewall and tunnel troubleshooting"},
];

/** The tunnel commands — the recommended path for public invites. */
const TUNNEL_COMMANDS = [
    {label: "cloudflared", command: "cloudflared tunnel --url http://localhost:3333"},
    {label: "ngrok", command: "ngrok http 3333"},
    {label: "Caddy (the bundled Caddyfile)", command: "caddy run --config Caddyfile"},
];

/** The FAQ — rendered as JSON-LD structured data below. */
const FAQ_ENTITIES = [
    {
        "@type": "Question",
        name: "Do guests need an account or an install?",
        acceptedAnswer: {
            "@type": "Answer",
            text: "No. A guest needs two things: the invite link (or the bare room code, or a phone scan of the invite QR) and the room's door password. The link opens a thin /join page that renders the owner's live screen in a draggable popup — no account, no install, no project download.",
        },
    },
    {
        "@type": "Question",
        name: "Is collaboration traffic encrypted?",
        acceptedAnswer: {
            "@type": "Answer",
            text: "Every frame and every input event is. Screen frames and guest input travel AES-GCM encrypted with a per-room key derived from the session secret handed out only in the room's hello frame, and the relay only ever forwards ciphertext. Routing metadata (frame size, sequence, the mode) stays plaintext by design.",
        },
    },
    {
        "@type": "Question",
        name: "Can guests on other networks connect?",
        acceptedAnswer: {
            "@type": "Answer",
            text: "Only when the host's Praxam is reachable from the internet. A localhost or 192.168.x.x invite cannot cross the router's NAT. Either forward the port in the router and open it in the host firewall, then set Access to External with the public base URL — or, recommended, put a tunnel in front: cloudflared tunnel --url http://localhost:3333, ngrok http 3333, or the bundled Caddyfile. The /api/collab relay is exempt from the PRAXAM_ACCESS_TOKEN wall, so the room's own door password is all a public-link guest needs.",
        },
    },
    {
        "@type": "Question",
        name: "What can a read-only guest do?",
        acceptedAnswer: {
            "@type": "Answer",
            text: "Watch the owner's live screen in their popup — the full stream — and control nothing: their input events are refused at the door and the popup shows a view-only badge. The host picks read-only or edit as the guest permission in Settings, Collaboration.",
        },
    },
    {
        "@type": "Question",
        name: "What exactly do guests see — a copy of the app?",
        acceptedAnswer: {
            "@type": "Answer",
            text: "Not a copy: the owner's actually running application. The host continuously captures its own app view (DOM frames by default — serialized on every visual change; or a WebRTC screen capture of the app window) and streams those frames to every guest's popup. When the host opens a menu, the guests see that menu open; when a run streams output, the guests watch it live.",
        },
    },
];

/* ── The page ─────────────────────────────────────────────────────── */

export default function CollaborationPage() {
    return (
        <SiteShell active="/collaboration">
            {/* ── Hero: the promise + the on-this-page nav ────────── */}
            <section aria-label="Live collaboration in Praxam" className="border-b border-border/60 bg-gradient-to-b from-muted/40 to-background">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[12px] font-medium text-emerald-700 dark:text-emerald-400">
                        <Monitor className="size-3.5" aria-hidden="true"/>
                        Remote-desktop-style sessions — frames in, input back
                    </span>
                    <h1 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">
                        Live collaboration, remodeled as a true remote display
                    </h1>
                    <p className="mt-4 max-w-3xl text-[15px] leading-relaxed text-muted-foreground">
                        The old state-sync is gone. When you host a session, your <strong>actually
                        running application</strong> is captured as a live stream of frames and
                        rendered inside every guest&rsquo;s own draggable popup — they are literally
                        looking at your screen. When they click, scroll or type inside that popup,
                        the coordinates are mapped into your screen&rsquo;s space and injected into
                        your live app: you process the action, and the next frames carry the change
                        back to everyone. Guests never run a local instance of the project — their
                        whole world is the thin <code>/join</code> page and the popup.
                    </p>
                    <nav aria-label="Sections on this page" className="mt-6 flex flex-wrap gap-2">
                        {PAGE_SECTIONS.map((s) => (
                            <a key={s.id} href={`#${s.id}`}
                               className="rounded-full border border-border/70 bg-background/70 px-3 py-1 text-xs font-medium text-muted-foreground transition-colors hover:bg-muted/60 hover:text-foreground">
                                {s.label}
                            </a>
                        ))}
                    </nav>
                </div>
            </section>

            {/* ── The remote display: how it actually works ─────────── */}
            <section id="remote-display" aria-label="How the remote display works" className="scroll-mt-20 border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">The remote display, end to end</h2>
                    <div className="mt-6 grid gap-4 md:grid-cols-3">
                        <div className="rounded-xl border border-border/70 bg-muted/20 p-5">
                            <Monitor className="size-5 text-sky-500" aria-hidden="true"/>
                            <h3 className="mt-3 text-sm font-semibold">View / frame transfer</h3>
                            <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
                                The host captures its application view continuously — by default through
                                DOM serialization (a self-contained SVG of the app shell, shipped on
                                every visual change, deflate-compressed, vector-sharp at any zoom), or
                                optionally through WebRTC screen capture rasterized to pixel frames
                                (the smoothest tier; the desktop app auto-picks its own window).
                            </p>
                        </div>
                        <div className="rounded-xl border border-border/70 bg-muted/20 p-5">
                            <MousePointerClick className="size-5 text-violet-500" aria-hidden="true"/>
                            <h3 className="mt-3 text-sm font-semibold">Input mapping + injection</h3>
                            <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
                                A guest&rsquo;s click, scroll or keystroke in the popup is mapped from the
                                popup&rsquo;s viewport into the frame&rsquo;s coordinate space and relayed to the
                                host, which resolves the element under that point and injects a real event
                                sequence into its live DOM. The host app processes it for real; the next
                                frames reflect the change for everyone.
                            </p>
                        </div>
                        <div className="rounded-xl border border-border/70 bg-muted/20 p-5">
                            <Users className="size-5 text-emerald-500" aria-hidden="true"/>
                            <h3 className="mt-3 text-sm font-semibold">Multi-collaborator popups</h3>
                            <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
                                Every guest gets their OWN independent draggable popup window — drag,
                                resize, minimize, maximize, geometry remembered per room. The host sees
                                each acting guest as a colored ghost cursor over their own screen, and
                                every guest sees the owner&rsquo;s cursor position in the stream itself.
                            </p>
                        </div>
                    </div>
                </div>
            </section>

            {/* ── Hosting ────────────────────────────────────────────── */}
            <section id="hosting" aria-label="Hosting a session" className="scroll-mt-20 border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">Hosting a session</h2>
                    <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-muted-foreground">
                        <strong>Collaborate ▸ Create Session…</strong> opens the dialog: a fresh room
                        code, the door password (the room code itself, or your own), the participant
                        cap (2–16), the interaction mode, and the invite link with its QR. Press
                        Start and the floating session bar appears — your screen is live, streamed to
                        every guest that joins. The session card can switch the capture engine live
                        (DOM frames ↔ screen video) and the interaction mode at any time.
                    </p>
                    <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {[
                            "The room code doubles as the door password by default",
                            "Custom passwords + scheduled rotation in Settings → Collaboration",
                            "Invites carry the /join guest page; the QR opens it on a phone",
                            "Guest permission: watch-only rooms or drive-enabled rooms",
                            "Ghost cursors show you exactly where each guest is acting",
                            "The relay runs inside your own app — nothing leaves your machine",
                        ].map((item) => (
                            <li key={item} className="flex items-start gap-2 text-[13px] leading-relaxed">
                                <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-emerald-500" aria-hidden="true"/>
                                {item}
                            </li>
                        ))}
                    </ul>
                </div>
            </section>

            {/* ── Joining ────────────────────────────────────────────── */}
            <section id="joining" aria-label="Joining a session" className="scroll-mt-20 border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">Joining a session</h2>
                    <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-muted-foreground">
                        Open the invite link — or paste the room code in <strong>Collaborate ▸ Join
                        Session…</strong>, or scan the QR with a phone. The thin <code>/join</code>
                        page knocks on the door and tells the truth before connecting: waiting for
                        the host, wrong password, session full, or an unreachable server each get
                        their own card. Once in, your draggable popup renders the owner&rsquo;s live
                        screen — and your clicks and keys execute on their machine.
                    </p>
                    <div className="mt-5 grid gap-3 sm:grid-cols-3">
                        <div className="rounded-lg border border-border/70 bg-muted/20 p-4 text-[13px] leading-relaxed">
                            <div className="flex items-center gap-1.5 font-semibold"><Link2 className="size-3.5 text-sky-500" aria-hidden="true"/>No account</div>
                            <p className="mt-1.5 text-muted-foreground">The door password is the only credential — rooms are ephemeral and live where they were created.</p>
                        </div>
                        <div className="rounded-lg border border-border/70 bg-muted/20 p-4 text-[13px] leading-relaxed">
                            <div className="flex items-center gap-1.5 font-semibold"><Monitor className="size-3.5 text-violet-500" aria-hidden="true"/>No app install</div>
                            <p className="mt-1.5 text-muted-foreground">The guest page is a lightweight viewer — it never boots the IDE and never runs the project locally.</p>
                        </div>
                        <div className="rounded-lg border border-border/70 bg-muted/20 p-4 text-[13px] leading-relaxed">
                            <div className="flex items-center gap-1.5 font-semibold"><Eye className="size-3.5 text-emerald-500" aria-hidden="true"/>Read-only or drive</div>
                            <p className="mt-1.5 text-muted-foreground">In a read-only room your input is refused at the door and the popup says so; otherwise you drive the owner&rsquo;s screen.</p>
                        </div>
                    </div>
                </div>
            </section>

            {/* ── The modes ──────────────────────────────────────────── */}
            <section id="modes" aria-label="Mirror versus Individual modes" className="scroll-mt-20 border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">Mirror vs Individual</h2>
                    <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-muted-foreground">
                        The stream itself is the same in both modes — the difference is the popups&rsquo;
                        <strong> viewport policy</strong>. The host owns the mode and can switch it live
                        from the session card; every popup&rsquo;s badge follows instantly.
                    </p>
                    <div className="mt-5 grid gap-4 md:grid-cols-2">
                        <div className="rounded-xl border border-sky-500/30 bg-sky-500/5 p-5">
                            <h3 className="text-sm font-semibold text-sky-700 dark:text-sky-400">Mirror mode (broadcast)</h3>
                            <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
                                All guests see the exact same stream of frames, and the popups share one
                                zoom level. Any UI action performed by any participant is mapped to the
                                host, executed on the owner&rsquo;s machine, and the resulting updated frames
                                are broadcast to all connected participants simultaneously.
                            </p>
                        </div>
                        <div className="rounded-xl border border-violet-500/30 bg-violet-500/5 p-5">
                            <h3 className="text-sm font-semibold text-violet-700 dark:text-violet-400">Individual mode (independent viewports)</h3>
                            <p className="mt-2 text-[13px] leading-relaxed text-muted-foreground">
                                All guests still interact with the same underlying owner screen, but each
                                guest has independent viewport controls — zoom, pan, fit — that only affect
                                that specific guest&rsquo;s popup. Actions still execute on the host in both modes.
                            </p>
                        </div>
                    </div>
                </div>
            </section>

            {/* ── Encryption ─────────────────────────────────────────── */}
            <section id="encryption" aria-label="Encryption" className="scroll-mt-20 border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="mt-3 text-2xl font-bold tracking-tight">Encryption</h2>
                    <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-muted-foreground">
                        Every frame and every guest input op travels <strong>AES-GCM
                        encrypted</strong> with a key derived from the room&rsquo;s per-session secret —
                        64 random hex characters handed only to authenticated clients in the hello
                        frame. The relay only ever forwards ciphertext: it cannot read your screen
                        or your keystrokes. Frames show the owner&rsquo;s screen — the same content a
                        shoulder-surfer would see — which is exactly why they are sealed.
                    </p>
                    <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {[
                            "Per-room session secret, random at room creation",
                            "AES-GCM (v1) on secure origins; a SHA-256 keystream fallback (v0) for plain-HTTP LAN origins",
                            "A mixed room interops: senders seal with the lowest common envelope",
                            "Door passwords are salted-hash verified, never stored in the clear",
                            "The relay is exempt from the API token wall — the door password is the credential",
                            "Presence (labels, viewport zoom) stays plaintext routing metadata",
                        ].map((item) => (
                            <li key={item} className="flex items-start gap-2 text-[13px] leading-relaxed">
                                <Lock className="mt-0.5 size-4 shrink-0 text-emerald-500" aria-hidden="true"/>
                                {item}
                            </li>
                        ))}
                    </ul>
                </div>
            </section>

            {/* ── Passwords ───────────────────────────────────────────── */}
            <section id="passwords" aria-label="Passwords" className="scroll-mt-20 border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="mt-3 text-2xl font-bold tracking-tight">Passwords</h2>
                    <p className="mt-3 max-w-3xl text-[15px] leading-relaxed text-muted-foreground">
                        A room&rsquo;s door password is the room code itself by default; Settings →
                        Collaboration can switch to a custom password, and an optional rotation
                        replaces it every N minutes (the fresh one is told to the host only —
                        connected guests were authenticated at the door and stay connected).
                        Every GET and POST re-verifies the salted hash of room + password.
                    </p>
                    <div className="mt-4 flex flex-wrap gap-2 text-xs text-muted-foreground">
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-muted/30 px-3 py-1">
                            <KeyRound className="size-3.5" aria-hidden="true"/>
                            room-code mode — the code doubles as the password
                        </span>
                        <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-muted/30 px-3 py-1">
                            <TriangleAlert className="size-3.5 text-amber-500" aria-hidden="true"/>
                            rotation changes the door, not the session
                        </span>
                    </div>
                </div>
            </section>

            {/* ── Troubleshooting ─────────────────────────────────────── */}
            <section id="troubleshooting" aria-label="Firewall and tunnel troubleshooting" className="scroll-mt-20 border-b border-border/60 bg-muted/20">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <div className="rounded-2xl border border-amber-500/40 bg-amber-500/5 p-6">
                        <h2 className="text-2xl font-bold tracking-tight text-amber-700 dark:text-amber-400">
                            Firewall and tunnel troubleshooting
                        </h2>
                        <p className="mt-3 text-[15px] leading-relaxed text-amber-900/80 dark:text-amber-100/80">
                            The honest part: a guest on another network can only reach your session if
                            they can reach your Praxam server at all. An invite built from
                            <code className="mx-1">localhost</code> or <code className="mx-1">192.168.x.x</code>
                            stops at your router. The join page tells them exactly that — &ldquo;this server
                            cannot be reached&rdquo; — instead of a misleading password prompt.
                        </p>
                        <div className="mt-4 grid gap-2.5">
                            {TUNNEL_COMMANDS.map((t) => (
                                <div key={t.label} className="flex flex-wrap items-center gap-3 rounded-lg border border-border/60 bg-background/70 px-3 py-2 text-sm">
                                    <span className="font-semibold">{t.label}</span>
                                    <code className="flex-1 truncate rounded bg-muted/60 px-2 py-1 font-mono text-xs">{t.command}</code>
                                </div>
                            ))}
                        </div>
                        <p className="mt-4 text-[13px] leading-relaxed text-muted-foreground">
                            Put a tunnel in front of your server, then set Settings → Collaboration →
                            Access to <strong>External</strong> with the tunnel&rsquo;s public base URL — invites
                            and the QR are built from it, and the reachability probe validates it before
                            you share. A raw public IP also works (the <em>Use device public IP</em>
                            button fills it), but most networks need a firewall rule plus a router
                            port-forward for inbound connections.
                        </p>
                    </div>
                </div>
            </section>

            {/* ── CTA ─────────────────────────────────────────────────── */}
            <section aria-label="Start collaborating" className="bg-muted/30">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <div className="flex flex-col items-start gap-4 sm:flex-row sm:items-center">
                        <div className="flex-1">
                            <h2 className="text-2xl font-bold tracking-tight">Start a session in your own IDE</h2>
                            <p className="mt-2 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
                                Host from the Collaborate menu, share the invite (or the QR), and watch your
                                screen appear in your collaborator&rsquo;s popup — then let their clicks drive yours.
                            </p>
                        </div>
                        <Link href="/download"
                              className="inline-flex h-10 items-center gap-2 rounded-lg bg-emerald-600 px-5 text-sm font-semibold text-white transition-colors hover:bg-emerald-700">
                            Get Praxam
                            <ChevronDown className="size-4 -rotate-90" aria-hidden="true"/>
                        </Link>
                    </div>
                </div>
            </section>

            {/* ── The FAQ as structured data (the in-SERP answers) ──── */}
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                    __html: JSON.stringify({
                        "@context": "https://schema.org",
                        "@graph": [
                            {
                                "@type": "FAQPage",
                                mainEntity: FAQ_ENTITIES,
                            },
                        ],
                    }),
                }}
            />
        </SiteShell>
    );
}
