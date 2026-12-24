/**
 * Site navigation + shared constants for the PUBLIC marketing site
 * (the pages that live alongside the /ide app: the landing page, the
 * download hub, the feature pages and the statement pages).
 *
 * One source of truth: the header, the footer, the sitemap generator
 * and the in-app "website" links all read THESE entries, so a new
 * page joins the site once — here — and every surface finds it.
 */

/** A top-level site section (header + footer + sitemap entry). */
export interface SiteNavLink {
    /** Absolute path from the site root (must start with "/"). */
    href: string;
    /** The label rendered in the header/footer. */
    label: string;
    /** One-line description used by the footer and the sitemap. */
    description: string;
}

/** Primary sections — always visible in the header (desktop) and in
 *  the mobile menu. Ordered for a first-time visitor: try it, get it,
 *  learn more. */
export const SITE_NAV_PRIMARY: readonly SiteNavLink[] = [
    {href: "/ide/", label: "Open the IDE", description: "Launch the full Praxam IDE in your browser — no install, no account."},
    {href: "/tour", label: "Tour", description: "A guided, interactive walkthrough of the Praxam workflow."},
    {href: "/download", label: "Download", description: "Desktop builds for Windows, macOS and Linux with checksums and install steps."},
    {href: "/templates", label: "Templates", description: "Project starter kits that open straight into the IDE as preloaded drafts."},
    {href: "/extensions", label: "Extensions", description: "The plugin system, the example plugins and the write-your-first-plugin guide."},
];

/** Secondary sections — the Resources dropdown (desktop) and the
 *  lower half of the mobile menu; also the footer's middle column. */
export const SITE_NAV_SECONDARY: readonly SiteNavLink[] = [
    {href: "/collaboration", label: "Collaboration", description: "Hosting, joining, encryption, passwords and firewall/tunnel troubleshooting."},
    {href: "/features/python-ide", label: "Online Python IDE", description: "Run Python in the browser with figures, DataFrames and a step-through tutor."},
    {href: "/features/sql-workbench", label: "SQL Workbench", description: "Browse, query and EDIT SQLite and DuckDB databases with a visual schema editor."},
    {href: "/release-notes", label: "Release notes", description: "The dated changelog feed — RSS enabled for readers and search engines."},
    {href: "/architecture", label: "Architecture & Safety", description: "How a browser IDE runs 30 languages: worker sandbox, sanitized output, permissions."},
    {href: "/privacy", label: "Privacy (Local-First)", description: "What stays on your machine and what the optional AI features transmit."},
    {href: "/accessibility", label: "Accessibility", description: "The full accessibility suite in plain language."},
    {href: "/security", label: "Security", description: "The sandboxing model, the API guard and safe defaults."},
];

/** Project-level links (footer) — external destinations. */
export const SITE_NAV_PROJECT: readonly SiteNavLink[] = [
    {href: "https://github.com/HossamBalaha/Praxam", label: "GitHub", description: "Source code, issues and pull requests."},
    {href: "https://praxam.readthedocs.io/", label: "Documentation", description: "The full ReadTheDocs manual — guides, settings and the API reference."},
    {href: "https://github.com/HossamBalaha/Praxam/blob/main/LICENSE", label: "License", description: "CC-BY-NC-4.0 — the license, the IP notice and the citation terms (also linked from the docs' License & attribution section)."},
    {href: "https://hossambalaha.github.io/", label: "The author", description: "Hossam Magdy Balaha — the Praxam maintainer's site."},
    {href: "https://www.buymeacoffee.com/hossammbalaha", label: "Support the project ☕", description: "Praxam is free and stays free — an optional coffee on Buy Me A Coffee is the way to say thanks."},
];

/** The deployment base path — "" for the localhost builds (the IDE
 *  server and `bun run dev`), "/Praxam" for the GitHub Pages export.
 *  next.config.ts injects it as NEXT_PUBLIC_BASE_PATH only when the
 *  site-export build runs (APP_SITE_EXPORT=1 with
 *  APP_SITE_BASE_PATH), so reading it here stays a compile-time
 *  constant per build, never a runtime branch. */
export const SITE_BASE_PATH = process.env.NEXT_PUBLIC_BASE_PATH ?? "";

/** A root-absolute PUBLIC asset or site URL made deployment-relative.
 *
 *  WHY THIS EXISTS (the footer coffee-QR 404): only next/link and the
 *  Next-managed metadata pipeline get the Pages base path prefixed
 *  automatically — a plain <img src="/…"> or a raw <a href="/…"> in a
 *  client component ships VERBATIM, and the browser then resolves it
 *  against the HOST ORIGIN (hossambalaha.github.io/…), one level above
 *  the deployed project root (hossambalaha.github.io/Praxam/…) — a 404
 *  even though the file sits right there in the bundle. Every raw
 *  root-absolute reference on the public pages goes through this helper
 *  so the class cannot come back; scripts/check-gh-pages.mjs enforces
 *  it at deploy time now that the builder passes --basePath. */
export function SiteAssetUrl(assetPath: string): string {
    return `${SITE_BASE_PATH}${assetPath.startsWith("/") ? "" : "/"}${assetPath}`;
}

/** The RSS feed for the release notes (linked in the <head> of the
 *  release-notes page and advertised in the footer). The path is BASE-
 *  PATH-AWARE: the GitHub Pages build injects NEXT_PUBLIC_BASE_PATH
 *  (e.g. "/Praxam") so this URL — referenced from plain anchors and
 *  metadata, which next/link never prefixes — still points inside the
 *  deployed root on a project-page host. */
export const SITE_RELEASE_FEED_URL = SiteAssetUrl("/release-notes.xml");

/** The canonical public-site page paths (nav-primary + nav-secondary +
 *  the IDE route + the landing page). Kept as a small reference list
 *  for docs and checks — the SITEMAP GENERATOR itself walks the export
 *  bundle at build time (scripts/build-site-export.mjs's listSitePages),
 *  which stays correct even when routes are added outside the nav. The
 *  old comment claimed this constant fed the generator — it never did. */
export const SITE_SITEMAP_PATHS: readonly string[] = [
    "/",
    "/ide/",
    ...SITE_NAV_PRIMARY.filter((l) => l.href !== "/ide/").map((l) => l.href),
    ...SITE_NAV_SECONDARY.map((l) => l.href),
];
