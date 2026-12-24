"use client";

import * as React from "react";
import Link from "next/link";
import {useTheme} from "next-themes";
import {ExternalLink, Menu, Moon, Sun, X} from "lucide-react";
import {Coffee} from "lucide-react";
import {cn} from "@/lib/utils";
import {APP_VERSION} from "@/lib/config";
import {SITE_NAV_PRIMARY, SITE_NAV_PROJECT, SITE_NAV_SECONDARY, SITE_RELEASE_FEED_URL, SiteAssetUrl} from "@/lib/site-nav";
import {SiteLogo} from "@/components/site/site-logo";
import {ScrollToTop} from "@/components/site/scroll-to-top";

/**
 * SiteShell — the shared chrome for every PUBLIC marketing page (the
 * landing page, the download hub, the feature and statement pages).
 *
 * The IDE at /ide deliberately renders WITHOUT this shell — it is the
 * product, not the brochure. The shell owns:
 *   • a sticky, responsive header (inline links on desktop, a
 *     hamburger overlay on mobile — no horizontal scrolling at any
 *     width, keyboard reachable, closes on outside click and Escape);
 *   • a theme toggle (light/dark — the same next-themes provider the
 *     IDE uses, so the visitor's choice carries into the app);
 *   • a footer with the three link columns (Product / Resources /
 *     Project), the RSS feed link, the version and the license.
 *
 * Pages pass their content as children plus the ACTIVE path so the
 * header can mark the current section.
 */

/** Which header entry is highlighted (exact path match). */

/** The coffee-QR viewer modal — clicking the footer's small QR opens the
 *  SAME story at phone-scannable size. Follows the IDE dialog aesthetic
 *  (border + bg-background + shadow + rounded, the backdrop dim + blur,
 *  Escape/outside-click close, body scroll locked while open) so the
 *  public pages and the app feel like one product. */
function SupportQrModal({open, onClose}: {open: boolean; onClose: () => void}) {
    // Escape closes — keyboard parity with the app's dialogs.
    React.useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") onClose();
        };
        window.addEventListener("keydown", onKey);
        return () => window.removeEventListener("keydown", onKey);
    }, [open, onClose]);
    // Lock the page scroll behind the modal while it is open.
    React.useEffect(() => {
        if (!open) return;
        const prev = document.body.style.overflow;
        document.body.style.overflow = "hidden";
        return () => {
            document.body.style.overflow = prev;
        };
    }, [open]);
    /* FOCUS MANAGEMENT (aria-modal=true earns it): focus MOVES into the
     * dialog on open (the close button — the guaranteed-present control),
     * Tab/Shift+Tab cycle INSIDE the dialog, and focus RETURNS to the
     * element that opened it on close. The old dialog left focus on the
     * page behind the backdrop: keyboard users toured invisible content
     * under the dim, and after close focus fell back to <body>. */
    const dialogRef = React.useRef<HTMLDivElement | null>(null);
    const closeBtnRef = React.useRef<HTMLButtonElement | null>(null);
    const returnFocusRef = React.useRef<HTMLElement | null>(null);
    React.useEffect(() => {
        if (!open) return;
        returnFocusRef.current = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        closeBtnRef.current?.focus();
        return () => {
            returnFocusRef.current?.focus();
        };
    }, [open]);
    const trapFocus = (e: React.KeyboardEvent<HTMLDivElement>) => {
        if (e.key !== "Tab") return;
        const dlg = dialogRef.current;
        if (!dlg) return;
        const focusables = Array.from(
            dlg.querySelectorAll<HTMLElement>("button, [href], input, select, textarea")
        ).filter((el) => !el.hasAttribute("disabled"));
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey && (active === first || !dlg.contains(active))) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && (active === last || !dlg.contains(active))) {
            e.preventDefault();
            first.focus();
        }
    };
    if (!open) return null;
    return (
        <div
            className="fixed inset-0 z-[80] flex items-center justify-center bg-black/60 p-4 backdrop-blur-sm"
            role="presentation"
            onClick={onClose}
        >
            <div
                ref={dialogRef}
                onKeyDown={trapFocus}
                role="dialog"
                aria-modal="true"
                aria-label="Support the project — the coffee QR, enlarged"
                className="relative w-full max-w-sm rounded-lg border border-border bg-background p-5 shadow-2xl"
                onClick={(e) => e.stopPropagation()}
            >
                <button
                    ref={closeBtnRef}
                    type="button"
                    onClick={onClose}
                    aria-label="Close the support QR dialog"
                    className="absolute right-3 top-3 inline-flex size-7 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                    <X className="size-4" aria-hidden="true"/>
                </button>
                <p className="flex items-center gap-2 text-sm font-semibold">
                    <Coffee className="size-5 text-amber-600 dark:text-amber-400" aria-hidden="true"/>
                    Support the project ☕
                </p>
                <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
                    Praxam is free and stays free (CC-BY-NC-4.0). Point a phone camera at the QR — it opens the
                    support page directly; never required, always appreciated.
                </p>
                <div className="mt-4 flex flex-col items-center gap-3">
                    {/* The enlarged QR — the same asset the footer chip and the IDE's Help ▸ Support dialog show.
                        The src goes through SiteAssetUrl so the GitHub Pages deployment (which serves under
                        /Praxam/) finds the file: a raw "/support/…" would resolve against the host origin,
                        one level above the deployed root, and 404. */}
                    <img
                        src={SiteAssetUrl("/support/qr-code.png")}
                        alt="A QR code that opens the Buy Me A Coffee support page — scan it with a phone camera"
                        width={288}
                        height={288}
                        className="size-72 rounded-lg bg-white p-3"
                        draggable={false}
                    />
                    <code className="block break-all rounded bg-muted/60 px-2 py-1 text-[11px]">
                        buymeacoffee.com/hossammbalaha
                    </code>
                    <a
                        href="https://www.buymeacoffee.com/hossammbalaha"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs font-medium text-amber-700 transition-colors hover:bg-amber-500/20 dark:text-amber-300"
                    >
                        <ExternalLink className="size-3.5" aria-hidden="true"/>
                        Open the support page
                    </a>
                </div>
            </div>
        </div>
    );
}

export function SiteShell({
                              active,
                              children,
                          }: {
    active: string;
    children: React.ReactNode;
}) {
    // The mobile menu overlay (open state only — the desktop header is
    // always inline).
    const [menuOpen, setMenuOpen] = React.useState(false);
    // The Resources popover (audit I7): a controlled trigger + panel —
    // the old native disclosure element never closed on outside click,
    // ignored Escape and wore role="menu"/"menuitem" labels whose
    // arrow-key promises it did not keep.
    const [resourcesOpen, setResourcesOpen] = React.useState(false);
    // The popover wrapper (outside-click containment), the trigger
    // button (re-focused on Escape) and the rendered link elements
    // (arrow-key roving targets).
    const resourcesRef = React.useRef<HTMLDivElement | null>(null);
    const resourcesTriggerRef = React.useRef<HTMLButtonElement | null>(null);
    const resourcesLinkRefs = React.useRef<Array<HTMLAnchorElement | null>>([]);
    // The link index to focus once an open-with-Keyboard render commits
    // (the link only exists after the panel renders — a plain focus()
    // before that would silently no-op).
    const resourcesPendingFocusRef = React.useRef<number | null>(null);
    // The theme toggle reads next-themes (mounted guard avoids the
    // hydration mismatch of server-rendered icon choice).
    const {resolvedTheme, setTheme} = useTheme();
    const [mounted, setMounted] = React.useState(false);
    React.useEffect(() => {
        setMounted(true);
    }, []);
    // The footer coffee QR's enlarged viewer (SupportQrModal above).
    const [supportQrOpen, setSupportQrOpen] = React.useState(false);

    // Close the mobile menu on Escape — keyboard users must never be
    // trapped in the overlay.
    React.useEffect(() => {
        if (!menuOpen) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") setMenuOpen(false);
        };
        window.addEventListener("keydown", onKey);
        // The listener is removed on close/unmount by the cleanup below.
        return () => window.removeEventListener("keydown", onKey);
    }, [menuOpen]);

    /* Mobile-menu FOCUS MANAGEMENT (aria-modal=true earns it): focus
     * moves to the FIRST menu link when the overlay opens and returns
     * to the hamburger when it closes; Tab cycles INSIDE the panel.
     * The old overlay left focus on the hamburger — Tab then toured the
     * dimmed page behind the fixed backdrop on every marketing page at
     * mobile widths. */
    const mobileMenuRef = React.useRef<HTMLDivElement | null>(null);
    const hamburgerRef = React.useRef<HTMLButtonElement | null>(null);
    // Track "was open" so the MOUNT run (menuOpen=false, never opened)
    // does not steal focus to the hamburger on every page load.
    const mobileMenuWasOpenRef = React.useRef(false);
    React.useEffect(() => {
        if (!menuOpen) {
            if (mobileMenuWasOpenRef.current) {
                // Close: the hamburger regains focus (it is still in the
                // DOM — the header never unmounts) so the keyboard user
                // is not dropped onto <body>.
                hamburgerRef.current?.focus();
                mobileMenuWasOpenRef.current = false;
            }
            return;
        }
        mobileMenuWasOpenRef.current = true;
        const panel = mobileMenuRef.current;
        const firstLink = panel?.querySelector<HTMLElement>("a[href], button");
        firstLink?.focus();
    }, [menuOpen]);
    const trapMobileMenuFocus = (e: React.KeyboardEvent<HTMLDivElement>) => {
        if (e.key !== "Tab") return;
        const panel = mobileMenuRef.current;
        if (!panel) return;
        const focusables = Array.from(
            panel.querySelectorAll<HTMLElement>("a[href], button, input, select, textarea")
        ).filter((el) => !el.hasAttribute("disabled"));
        if (focusables.length === 0) return;
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement as HTMLElement | null;
        if (e.shiftKey && (active === first || !panel.contains(active))) {
            e.preventDefault();
            last.focus();
        } else if (!e.shiftKey && (active === last || !panel.contains(active))) {
            e.preventDefault();
            first.focus();
        }
    };

    // Focus a Resources link by index, wrapping around the ends — the
    // arrow-key roving helper (stable identity for the effects below).
    const focusResourcesLink = React.useCallback((index: number) => {
        const count = resourcesLinkRefs.current.length;
        if (count === 0) return;
        const wrapped = ((index % count) + count) % count;
        resourcesLinkRefs.current[wrapped]?.focus();
    }, []);

    // Close the Resources popover on outside pointer-down (the trigger
    // itself toggles via its onClick, so it stays exempt here), on Escape
    // (re-focusing the trigger so keyboard users are never stranded) and
    // when focus Tab-walks out of the popover.
    React.useEffect(() => {
        if (!resourcesOpen) return;
        const onPointerDown = (e: PointerEvent) => {
            if (resourcesRef.current && !resourcesRef.current.contains(e.target as Node)) {
                setResourcesOpen(false);
            }
        };
        const onKey = (e: KeyboardEvent) => {
            if (e.key === "Escape") {
                setResourcesOpen(false);
                resourcesTriggerRef.current?.focus();
            }
        };
        const onFocusOut = (e: FocusEvent) => {
            if (resourcesRef.current && !resourcesRef.current.contains(e.relatedTarget as Node | null)) {
                setResourcesOpen(false);
            }
        };
        document.addEventListener("pointerdown", onPointerDown);
        document.addEventListener("keydown", onKey);
        document.addEventListener("focusout", onFocusOut);
        // The listeners are removed on close/unmount by the cleanup below.
        return () => {
            document.removeEventListener("pointerdown", onPointerDown);
            document.removeEventListener("keydown", onKey);
            document.removeEventListener("focusout", onFocusOut);
        };
    }, [resourcesOpen]);

    // Land the pending focus after an ArrowKey-open render commits (see
    // resourcesPendingFocusRef above).
    React.useEffect(() => {
        if (!resourcesOpen) return;
        if (resourcesPendingFocusRef.current === null) return;
        const index = resourcesPendingFocusRef.current;
        resourcesPendingFocusRef.current = null;
        focusResourcesLink(index);
    }, [resourcesOpen, focusResourcesLink]);

    // Keyboard support on the wrapper (focus lives inside it — the
    // trigger or one of the links): ArrowDown/ArrowUp open the closed
    // popover onto the first/last link; with it open they rove between
    // the links; Home/End jump to the ends.
    const handleResourcesKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
            e.preventDefault();
            const count = SITE_NAV_SECONDARY.length;
            if (!resourcesOpen) {
                resourcesPendingFocusRef.current = e.key === "ArrowDown" ? 0 : count - 1;
                setResourcesOpen(true);
                return;
            }
            const links = resourcesLinkRefs.current;
            const currentIndex = links.findIndex((link) => link === document.activeElement);
            const step = e.key === "ArrowDown" ? 1 : -1;
            focusResourcesLink((currentIndex === -1 ? 0 : currentIndex) + step);
        }
        if (e.key === "Home" || e.key === "End") {
            if (!resourcesOpen) return;
            e.preventDefault();
            focusResourcesLink(e.key === "Home" ? 0 : SITE_NAV_SECONDARY.length - 1);
        }
    };

    // The IDE link is the primary call to action — visually distinct.
    const ideLink = SITE_NAV_PRIMARY[0];
    const headerLinks = SITE_NAV_PRIMARY.slice(1);

    return (
        <div className="flex min-h-screen flex-col bg-background text-foreground">
            {/* The back-to-top affordance (audit I3) — fixed, mounts once
                per shell so every marketing page has it. */}
            <ScrollToTop/>
            {/* ── Header ───────────────────────────────────────────
                Sticky, blurred, no horizontal scroll at any viewport
                (flex + truncation only). */}
            <header className="sticky top-0 z-50 border-b border-border/60 bg-background/90 backdrop-blur">
                <div className="mx-auto flex h-14 w-full max-w-6xl items-center gap-3 px-4">
                    {/* Brand — the wordmark links home. */}
                    <Link
                        href="/"
                        className="flex shrink-0 items-center gap-2 text-sm font-semibold"
                        aria-label="Praxam home"
                    >
            <SiteLogo size={24} className="shrink-0"/>
                        <span>Praxam</span>
                    </Link>
                    {/* Desktop links (md+) — the section links, then the
                        Resources dropdown with the secondary set. */}
                    <nav aria-label="Site sections" className="ml-auto hidden items-center gap-1 md:flex">
                        {headerLinks.map((link) => (
                            <Link
                                key={link.href}
                                href={link.href}
                                className={cn(
                                    "rounded-md px-2.5 py-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground",
                                    active === link.href && "bg-accent text-accent-foreground"
                                )}
                            >
                                {link.label}
                            </Link>
                        ))}
                        {/* Resources popover (audit I7) — a controlled
                            button + panel: closes on outside click, on
                            Escape (re-focusing the trigger) and on link
                            pick; the arrow keys rove between the links.
                            No role="menu"/"menuitem" — this is a plain
                            disclosure of nav links, so it promises (and
                            keeps) only what it implements. Click-to-open
                            only: a hover-open adds pointer traps on
                            touch devices, and the mobile surface has its
                            own overlay below. */}
                        <div
                            ref={resourcesRef}
                            className="relative"
                            onKeyDown={handleResourcesKeyDown}
                        >
                            <button
                                type="button"
                                ref={resourcesTriggerRef}
                                onClick={() => setResourcesOpen((v) => !v)}
                                aria-haspopup="true"
                                aria-expanded={resourcesOpen}
                                className={cn(
                                    "flex cursor-pointer items-center gap-1 rounded-md px-2.5 py-1.5 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2",
                                    SITE_NAV_SECONDARY.some((l) => l.href === active) &&
                                    "bg-accent text-accent-foreground"
                                )}
                            >
                                Resources
                                <span
                                    aria-hidden="true"
                                    className={cn("text-[10px] opacity-60 transition-transform motion-safe:duration-200", resourcesOpen && "rotate-180")}
                                >
                                    ▾
                                </span>
                            </button>
                            {/* The floating overlay — absolute, above all
                                content (the sticky header stacks it over
                                the page; no overflow-hidden ancestor
                                clips it), full width of its widest item. */}
                            {resourcesOpen && (
                                <div
                                    className="absolute right-0 top-full z-50 mt-1 w-72 overflow-hidden rounded-xl border border-border/70 bg-popover p-1 shadow-lg"
                                    aria-label="Resources menu"
                                >
                                    {SITE_NAV_SECONDARY.map((link, index) => (
                                        <Link
                                            key={link.href}
                                            href={link.href}
                                            ref={(el) => {
                                                resourcesLinkRefs.current[index] = el;
                                            }}
                                            onClick={() => setResourcesOpen(false)}
                                            className={cn(
                                                "flex flex-col gap-0.5 rounded-lg px-3 py-2 text-[13px] hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                                active === link.href && "bg-accent text-accent-foreground"
                                            )}
                                        >
                                            <span className="font-medium">{link.label}</span>
                                            <span className="line-clamp-2 text-[11px] text-muted-foreground">{link.description}</span>
                                        </Link>
                                    ))}
                                </div>
                            )}
                        </div>
                    </nav>
                    {/* The right cluster: theme toggle + the Open-the-IDE
                        CTA (always visible — the one action every page
                        must offer) + the mobile hamburger. */}
                    <div className="ml-auto flex items-center gap-1.5 md:ml-2">
                        <button
                            type="button"
                            onClick={() => setTheme(resolvedTheme === "dark" ? "light" : "dark")}
                            className="flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                            aria-label="Toggle light/dark theme"
                            title="Toggle light/dark theme"
                        >
                            {/* Mounted guard: render a neutral icon until the
                                client theme resolves (no hydration flash). */}
                            {mounted && resolvedTheme === "dark" ? <Sun className="size-4"/> : <Moon className="size-4"/>}
                        </button>
                        <Link
                            href={ideLink.href}
                            className="hidden rounded-lg bg-emerald-600 px-3 py-1.5 text-[13px] font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700 sm:inline-flex"
                        >
                            {ideLink.label}
                        </Link>
                        <button
                            ref={hamburgerRef}
                            type="button"
                            onClick={() => setMenuOpen((v) => !v)}
                            className="flex size-8 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-accent-foreground md:hidden"
                            aria-label={menuOpen ? "Close menu" : "Open menu"}
                            aria-expanded={menuOpen}
                        >
                            {menuOpen ? <X className="size-4"/> : <Menu className="size-4"/>}
                        </button>
                    </div>
                </div>
            </header>

            {/* ── Mobile menu overlay ───────────────────────────────
                The full-screen backdrop; the panel scrolls vertically
                only (never horizontally), closes on backdrop click. */}
            {menuOpen && (
                <div
                    className="fixed inset-0 z-[60] bg-black/50 md:hidden"
                    role="dialog"
                    aria-modal="true"
                    aria-label="Site menu"
                    onClick={() => setMenuOpen(false)}
                >
                    <div
                        ref={mobileMenuRef}
                        onKeyDown={trapMobileMenuFocus}
                        className="max-h-full w-72 overflow-y-auto border-r border-border/70 bg-background p-3"
                        onClick={(e) => e.stopPropagation()}
                    >
                        <div className="flex flex-col gap-1">
                            <span className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Product</span>
                            {SITE_NAV_PRIMARY.map((link) => (
                                <Link
                                    key={link.href}
                                    href={link.href}
                                    onClick={() => setMenuOpen(false)}
                                    className={cn(
                                        "rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                                        active === link.href && "bg-accent text-accent-foreground"
                                    )}
                                >
                                    {link.label}
                                </Link>
                            ))}
                            <span className="px-2 pb-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Resources</span>
                            {SITE_NAV_SECONDARY.map((link) => (
                                <Link
                                    key={link.href}
                                    href={link.href}
                                    onClick={() => setMenuOpen(false)}
                                    className={cn(
                                        "rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                                        active === link.href && "bg-accent text-accent-foreground"
                                    )}
                                >
                                    {link.label}
                                </Link>
                            ))}
                        </div>
                    </div>
                </div>
            )}

            {/* ── Page content ──────────────────────────────────── */}
            <main className="flex-1">{children}</main>

            {/* ── Footer ────────────────────────────────────────── */}
            <footer className="border-t border-border/60 bg-muted/20">
                <div className="mx-auto grid w-full max-w-6xl gap-8 px-4 py-10 sm:grid-cols-2 lg:grid-cols-4">
                    {/* Column 1 — the project blurb. Separated from the
                        link columns by generous breathing room on the
                        right (a vertical rule plus wide padding on
                        two-column layouts, even wider padding on
                        four-column ones) so the paragraph never touches
                        the Product column beside it at any width. */}
                    <div className="flex flex-col gap-2 border-b border-border/40 pb-6 pr-0 sm:border-b-0 sm:border-r sm:pb-0 sm:pr-10 md:pr-12 lg:border-b-0 lg:pr-16 xl:pr-20">
                        <span className="flex items-center gap-2 text-sm font-semibold">
              <SiteLogo size={24} className="shrink-0"/>
                            Praxam
                        </span>
                        <p className="text-[12px] leading-relaxed text-muted-foreground">
                            The browser &amp; desktop polyglot IDE — Python first, plus 29+ languages. Local-first:
                            your projects stay on your disk, the runs execute on your machine.
                        </p>
                    </div>
                    {/* Column 2 — the product pages. */}
                    <nav aria-label="Product pages" className="flex flex-col gap-1.5">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Product</span>
                        {[...SITE_NAV_PRIMARY, ...SITE_NAV_SECONDARY.slice(0, 3)].map((link) => (
                            <Link
                                key={link.href}
                                href={link.href}
                                className="w-fit text-[13px] text-muted-foreground transition-colors hover:text-foreground"
                            >
                                {link.label}
                            </Link>
                        ))}
                    </nav>
                    {/* Column 3 — the resources. */}
                    <nav aria-label="Resource pages" className="flex flex-col gap-1.5">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Resources</span>
                        {SITE_NAV_SECONDARY.slice(3).map((link) => (
                            <Link
                                key={link.href}
                                href={link.href}
                                className="w-fit text-[13px] text-muted-foreground transition-colors hover:text-foreground"
                            >
                                {link.label}
                            </Link>
                        ))}
                        {/* The RSS feed — for readers and search engines. */}
                        <a
                            href={SITE_RELEASE_FEED_URL}
                            className="flex w-fit items-center gap-1 text-[13px] text-muted-foreground transition-colors hover:text-foreground"
                        >
                            RSS feed <ExternalLink className="size-3" aria-hidden="true"/>
                        </a>
                    </nav>
                    {/* Column 4 — the project links. */}
                    <nav aria-label="Project links" className="flex flex-col gap-1.5">
                        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Project</span>
                        {SITE_NAV_PROJECT.map((link) => (
                            <a
                                key={link.href}
                                href={link.href}
                                target="_blank"
                                rel="noreferrer"
                                className="flex w-fit items-center gap-1 text-[13px] text-muted-foreground transition-colors hover:text-foreground"
                            >
                                {link.label} <ExternalLink className="size-3" aria-hidden="true"/>
                            </a>
                        ))}
                    </nav>
                </div>
                {/* The bottom line — version, license, author. */}
                <div className="border-t border-border/60">
                    <div className="mx-auto flex w-full max-w-6xl flex-wrap items-center gap-x-4 gap-y-1 px-4 py-4 text-[12px] text-muted-foreground">
                        {/* The version follows package.json (APP_VERSION reads it
                            at build time — no more hand-typed footer versions
                            lagging a release behind). */}
                        <span>Praxam v{APP_VERSION}</span>
                        <span aria-hidden="true">·</span>
                        <span>CC-BY-NC-4.0</span>
                        <span aria-hidden="true">·</span>
                        <span>© Hossam Magdy Balaha</span>
                        <span aria-hidden="true">·</span>
                        <span>Theory into practice</span>
                        {/* Support the project — the optional coffee chip with
                            the phone-scannable QR (the same asset the IDE's Help
                            ▸ Support dialog shows). Praxam stays free (CC-BY-NC
                            4.0); this is always clearly optional. Clicking the
                            QR opens the enlarged, IDE-themed viewer modal. */}
                        <span className="ml-auto flex items-center gap-2">
                            <a
                                href="https://www.buymeacoffee.com/hossammbalaha"
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/10 px-2.5 py-1 text-[11px] font-medium text-amber-700 transition-colors hover:bg-amber-500/20 dark:text-amber-300"
                                title="Praxam is free and stays free — an optional way to say thanks on Buy Me A Coffee"
                            >
                                Support the project ☕
                            </a>
                            <button
                                type="button"
                                onClick={() => setSupportQrOpen(true)}
                                className="rounded-md outline-none transition-transform hover:scale-105 focus-visible:ring-2 focus-visible:ring-ring"
                                aria-label="Open the enlarged support QR — scan it with a phone camera"
                                title="Click to enlarge — scan with a phone camera"
                            >
                                {/* The footer QR's src is base-path aware through SiteAssetUrl (a raw root-
                                    absolute src 404s on the project-page host — the same class as the modal's QR). */}
                                <img
                                    src={SiteAssetUrl("/support/qr-code.png")}
                                    alt="A QR code that opens the Buy Me A Coffee support page — click to enlarge"
                                    width={40}
                                    height={40}
                                    className="size-10 rounded-md bg-white p-1"
                                    loading="lazy"
                                />
                            </button>
                        </span>
                    </div>
                </div>
            </footer>
            {/* The footer QR's enlarged viewer — IDE-themed (SupportQrModal). */}
            <SupportQrModal open={supportQrOpen} onClose={() => setSupportQrOpen(false)}/>
        </div>
    );
}
