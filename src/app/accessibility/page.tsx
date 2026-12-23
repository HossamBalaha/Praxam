import type {Metadata} from "next";
import Link from "next/link";
import {
    Accessibility,
    AudioLines,
    BookOpen,
    Contrast,
    ExternalLink,
    Focus,
    GraduationCap,
    Keyboard,
    Languages,
    LetterText,
    Palette,
    Repeat,
    TextCursorInput,
    TriangleAlert,
    Type,
    Vibrate,
    Wind,
    Zap,
} from "lucide-react";
import {SiteShell} from "@/components/site/site-shell";

/**
 * The ACCESSIBILITY statement page — the plain-language tour of the
 * accessibility suite. Every switch below is a shipped, verified
 * settings row (Settings → Accessibility, mirrored by the Tools
 * ▸ Accessibility submenu) whose names and effects come from the
 * settings reference docs: applied pre-paint as data-* attributes by
 * the root layout's bootstrap script, stackable, and paired with
 * keyboard-first navigation and an honest conformance section.
 */

export const metadata: Metadata = {
    title: "Praxam — Accessibility Statement",
    description:
        "The accessibility suite: high contrast, large text, dyslexia-friendly and color-blind modes, screen reader mode, enhanced focus rings and keyboard-first navigation — applied before first paint, no flash.",
    alternates: {
        canonical: "/accessibility",
    },
};

/** The suite — every verified Settings → Accessibility row. */
const SUITE = [
    {
        icon: Contrast,
        title: "High contrast mode",
        body: "Stronger borders and text contrast across the whole UI.",
    },
    {
        icon: Type,
        title: "Large text mode",
        body: "Bumps the base UI font size (125%). Code gets its own increase and decrease entries, and the editor's font size and zoom live in Settings \u2192 Editor.",
    },
    {
        icon: LetterText,
        title: "Dyslexia-friendly mode",
        body: "Relaxed letter and word spacing tuned for dyslexic readers, on the Atkinson Hyperlegible font stack.",
    },
    {
        icon: Palette,
        title: "Color-blind safe palette",
        body: "Two safe sets for the status colors: red-green safe (blue/orange) and blue-yellow safe (dark green/magenta).",
    },
    {
        icon: Wind,
        title: "Reduce motion",
        body: "Disables animations and transitions. The OS-level prefers-reduced-motion setting is honored as well.",
    },
    {
        icon: AudioLines,
        title: "Screen reader mode",
        body: "Extra ARIA labeling and simplified landmarks for assistive tech, plus a skip link, an aria-live region and focus-visible tooltips.",
    },
    {
        icon: Focus,
        title: "Enhanced focus indicators",
        body: "Thicker, high-visibility focus rings on every control.",
    },
    {
        icon: TextCursorInput,
        title: "Sticky cursor indicator",
        body: "Keeps a subtle marker on the last caret line while you scroll away.",
    },
    {
        icon: Keyboard,
        title: "Always show shortcut hints",
        body: "Keyboard hints on buttons and tooltips stay visible permanently.",
    },
    {
        icon: Repeat,
        title: "Wrap Tab navigation",
        body: "Tab and Shift+Tab move focus cyclically instead of escaping to the browser chrome at the edges.",
    },
    {
        icon: Languages,
        title: "Interface language",
        body: "English and Arabic, with a full right-to-left flip of the app shell.",
    },
] as const;

/** The guarantees that hold beyond the individual switches. */
const BEYOND = [
    {
        icon: Zap,
        title: "No flash on reload",
        body: "An inline bootstrap script in the root layout applies every accessibility theme — high contrast, reduce motion, screen reader, large text, enhanced focus, dyslexia-friendly, color-blind, shortcut hints, sticky cursor, wrap Tab — as data-* attributes on the root element before first paint. Your preferred modes are already active the moment the page paints.",
    },
    {
        icon: Vibrate,
        title: "Reduced motion, honored twice",
        body: "The animation runtime is configured to respect the OS-level prefers-reduced-motion preference, and the in-app Reduce motion switch covers everything else.",
    },
    {
        icon: Keyboard,
        title: "Keyboard-first surfaces",
        body: "Menus open and navigate from the keyboard with accelerators; the command palette, go-to-file, the tab switcher (Alt+1\u20269) and every dialog are keyboard operable. Dozens of shortcuts are rebindable in Settings \u2192 Shortcuts, with conflict detection.",
    },
    {
        icon: GraduationCap,
        title: "The shortcut trainer",
        body: "A built-in practice game in the Help menu that drills the shortcuts with live feedback — learn the keyboard surface instead of memorizing a card.",
    },
] as const;

/** The visible FAQ — mirrors the FAQPage structured data below. */
const FAQ = [
    {
        q: "Is there a high-contrast mode?",
        a: "Yes — plus a dyslexia-friendly mode, a color-blind friendly palette, large text mode and enhanced focus rings, all in Settings \u2192 Accessibility and the Tools \u2192 Accessibility submenu.",
    },
    {
        q: "Can I use the IDE without a mouse?",
        a: "Yes — every menu, panel and dialog is keyboard operable, with menu accelerators, the command palette and rebindable shortcuts covering the whole surface.",
    },
    {
        q: "Does it respect reduced-motion settings?",
        a: "Yes — both the OS-level prefers-reduced-motion preference and the in-app Reduce motion switch are honored.",
    },
] as const;

export default function AccessibilityPage() {
    return (
        <SiteShell active="/accessibility">
            {/* ── Hero ──────────────────────────────────────────── */}
            <section aria-label="Introduction" className="border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[12px] font-medium text-emerald-700 dark:text-emerald-400">
                        <Accessibility className="size-3.5" aria-hidden="true"/>
                        Accessibility
                    </span>
                    <h1 className="mt-4 text-3xl font-bold tracking-tight sm:text-4xl">
                        The accessibility suite
                    </h1>
                    <p className="mt-3 max-w-2xl text-[15px] leading-relaxed text-muted-foreground">
                        The IDE is keyboard-first, with a screen reader mode and a dedicated
                        settings section for access needs: Settings → Accessibility collects the
                        switches in one tab, and the Tools → Accessibility submenu mirrors them
                        next to the code font size, current-line highlight and whitespace marks.
                        Every item below is in the shipped product today.
                    </p>
                </div>
            </section>

            {/* ── The suite ─────────────────────────────────────── */}
            <section aria-label="The accessibility suite" className="border-b border-border/60">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">The suite</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        Each switch applies instantly through page-level attributes, stacks freely
                        with the others, and persists across reloads.
                    </p>
                    <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                        {SUITE.map((item) => (
                            <div key={item.title} className="flex flex-col gap-2 rounded-2xl border border-border/60 bg-card p-5">
                                <item.icon className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                                <h3 className="text-[15px] font-semibold">{item.title}</h3>
                                <p className="text-[13px] leading-relaxed text-muted-foreground">{item.body}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* ── Beyond the switches ───────────────────────────── */}
            <section aria-label="Beyond the switches" className="border-b border-border/60 bg-muted/20">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">Beyond the switches</h2>
                    <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted-foreground">
                        The suite is not just a list of toggles — four structural guarantees hold
                        underneath it.
                    </p>
                    <div className="mt-8 grid gap-4 md:grid-cols-2">
                        {BEYOND.map((card) => (
                            <div key={card.title} className="flex flex-col gap-2.5 rounded-2xl border border-border/60 bg-card p-5">
                                <card.icon className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                                <h3 className="text-[15px] font-semibold">{card.title}</h3>
                                <p className="text-[13px] leading-relaxed text-muted-foreground">{card.body}</p>
                            </div>
                        ))}
                    </div>
                </div>
            </section>

            {/* ── Conformance & feedback ────────────────────────── */}
            <section aria-label="Conformance and feedback" className="bg-muted/30">
                <div className="mx-auto w-full max-w-6xl px-4 py-12 lg:py-16">
                    <h2 className="text-2xl font-bold tracking-tight">Conformance &amp; feedback</h2>
                    <div className="mt-4 flex flex-col gap-4">
                        {/* What the suite targets. */}
                        <div className="flex flex-col gap-2.5 rounded-2xl border border-border/60 bg-card p-5">
                            <div className="flex items-center gap-2.5">
                                <BookOpen className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                                <h3 className="text-[15px] font-semibold">What the suite targets</h3>
                            </div>
                            <p className="text-[13px] leading-relaxed text-muted-foreground">
                                The suite targets WCAG-informed practices: contrast (high contrast
                                mode, the color-blind palette), focus visibility (enhanced focus
                                indicators), keyboard operability (menus, the palette, dialogs) and
                                reduced motion (OS-level and in-app). This is a statement of
                                intent and of shipped behavior — not a formal third-party audit.
                            </p>
                        </div>
                        {/* Known limits — stated honestly. */}
                        <div className="flex flex-col gap-2.5 rounded-2xl border border-border/60 bg-card p-5">
                            <div className="flex items-center gap-2.5">
                                <TriangleAlert className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                                <h3 className="text-[15px] font-semibold">Known limits</h3>
                            </div>
                            <p className="text-[13px] leading-relaxed text-muted-foreground">
                                The code editor is a custom editing surface, not the platform&apos;s
                                native text control. The accessibility mode compensates — a live
                                region announces editor activity, and high-visibility carets keep
                                the position visible — but a custom surface is never a perfect
                                substitute for native text behaviors. If a screen reader misses
                                something in the editor, that is a bug worth reporting, not an
                                intended boundary.
                            </p>
                        </div>
                        {/* Where to report issues. */}
                        <div className="flex flex-col gap-2.5 rounded-2xl border border-border/60 bg-card p-5">
                            <div className="flex items-center gap-2.5">
                                <ExternalLink className="size-5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                                <h3 className="text-[15px] font-semibold">Where to report issues</h3>
                            </div>
                            <p className="text-[13px] leading-relaxed text-muted-foreground">
                                Accessibility problems are bugs like any other: report them on the{" "}
                                <a
                                    href="https://github.com/HossamBalaha/Praxam/issues"
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="font-medium text-emerald-600 underline-offset-2 hover:underline dark:text-emerald-400"
                                >
                                    GitHub repository issues
                                </a>{" "}
                                — say what you were doing, which accessibility switches were on,
                                and what the assistive technology announced.
                            </p>
                        </div>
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
                        The statement set continues with the{" "}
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
                            local-first privacy statement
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
