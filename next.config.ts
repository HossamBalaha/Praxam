import type {NextConfig} from "next";
import pkg from "./package.json";

/**
 * Security headers — audit hardening.
 *
 * Praxam renders untrusted local content by design (markdown files,
 * HTML sandboxes, CSVs), and exposes powerful APIs (/api/run, /api/term).
 * These headers reduce the blast radius if the port is ever reachable
 * from beyond localhost:
 *
 *   - CSP: everything same-origin. 'unsafe-eval' is required by Next's
 *     dev runtime (react-refresh); 'unsafe-inline' for scripts/styles is
 *     the pragmatic choice for a Next app without a nonce pipeline —
 *     Next injects inline hydration/bootstrap scripts.
 *   - blob:/data: are needed for figure URLs, drag-dropped file
 *     previews, and the sandboxed HTML preview iframes.
 *   - connect-src 'self' is enough: ALL AI provider calls are proxied
 *     through /api/ai-* routes (the SDK uses Node-only APIs, so it
 *     cannot run in the browser anyway).
 *   - X-Frame-Options + frame-ancestors: the app may frame ITSELF
 *     (FileViewer HTML preview), but nobody else may frame it.
 *
 * If you expose Praxam on a LAN with APP_ACCESS_TOKEN set (see
 * SECURITY.md), these headers are your second line of defense.
 */
const securityHeaders = [
    {
        key: "Content-Security-Policy",
        value: [
            "default-src 'self'",
            // 'unsafe-inline' + the analytics container's origin: the
            // GTM bootstrap (broadcast-analytics.tsx) loads
            // googletagmanager.com and beacons to the analytics endpoints —
            // the enforced policy is scoped to exactly those hosts, and the
            // privacy pages disclose every one of them.
            "script-src 'self' 'unsafe-eval' 'unsafe-inline' https://www.googletagmanager.com",
            "style-src 'self' 'unsafe-inline'",
            // ANY https image source renders in Markdown previews — READMEs
            // carry shields.io badge rows ("[![Amazon Kindle](https://img.shields.io/badge/…)](…)")
            // and other hosted images; blocking them (the old 'self' data: blob:)
            // rendered every badge as a broken image. http:// stays blocked.
            "img-src 'self' data: blob: https:",
            "media-src 'self' data: blob:",
            "font-src 'self' data:",
            // The analytics container's beacons (disclosed in the privacy
            // pages) — scoped to exactly the measurement endpoints, nothing
            // broader.
            "connect-src 'self' https://www.googletagmanager.com https://www.google-analytics.com https://analytics.google.com",
            // External https frames are the "Open in modal" embedded
            // preview (Help ▸ View On GitHub / Read The Docs / any
            // destination). The old 'self' data: blob: list blocked
            // EVERY external frame, so even embeddable sites painted a
            // blank white page ("open in modal is not working … blank
            // white page"). https: keeps plain http:// blocked; the
            // modal's iframe is sandboxed and the known refusers
            // (github.com and friends) are detected up front by the
            // blocklist + watchdog in menu-bar.tsx.
            "frame-src 'self' data: blob: https:",
            "worker-src 'self' blob:",
            "frame-ancestors 'self'",
            "base-uri 'self'",
            "form-action 'self'",
            "object-src 'none'",
        ].join("; "),
    },
    /* CSP REPORT-ONLY MONITOR — the enforced CSP above still
     * carries 'unsafe-inline'/'unsafe-eval' (Next.js's inline bootstrap
     * and the in-page run console need them), so violations of the
     * STRICTER policy were invisible: nothing reported, nothing could be
     * tightened safely. This report-only twin mirrors the enforced
     * policy WITHOUT the unsafe escapes — and WITHOUT the analytics
     * hosts (so the measurement beacons stay logged as tightening
     * candidates, never silently permitted) — browsers log every
     * violation to the console (and to report-uri when one is configured)
     * while nothing breaks; each logged violation is a concrete spot the
     * enforced policy can be tightened toward. */
    {
        key: "Content-Security-Policy-Report-Only",
        value: [
            "default-src 'self'",
            "script-src 'self'",
            "style-src 'self'",
            "img-src 'self' data: blob: https:",
            "media-src 'self' data: blob:",
            "font-src 'self' data:",
            "connect-src 'self'",
            "frame-src 'self' data: blob: https:",
            "worker-src 'self' blob:",
            "frame-ancestors 'self'",
            "base-uri 'self'",
            "form-action 'self'",
            "object-src 'none'",
        ].join("; "),
    },
    {key: "X-Content-Type-Options", value: "nosniff"},
    {key: "X-Frame-Options", value: "SAMEORIGIN"},
    {key: "Referrer-Policy", value: "no-referrer"},
    {
        key: "Permissions-Policy",
        // microphone=(self) — the collab session's VOICE CHAT (guest
        // microphones, getUserMedia) needs the mic on the app's own
        // origin; every other powerful capability stays disabled.
        value: "camera=(), microphone=(self), geolocation=(), payment=(), usb=()",
    },
    {key: "X-DNS-Prefetch-Control", value: "off"},
    // Only sent over HTTPS; harmless locally over http://localhost.
    {
        key: "Strict-Transport-Security",
        value: "max-age=31536000; includeSubDomains",
    },
];

/**
 * SITE-EXPORT MODE (the GitHub Pages build, scripts/build-site-export.mjs):
 * APP_SITE_EXPORT=1 flips the build from the standalone server bundle
 * to a fully STATIC export of the marketing site — the same view, minus
 * the IDE (every run/format/LSP feature is a localhost API call, so the
 * IDE cannot live on static hosting). GitHub Pages serves a project
 * site under /<repo-name>/, so the base path comes in through
 * APP_SITE_BASE_PATH (default "/Praxam") and every asset URL follows
 * it; trailingSlash maps every route to a directory-style URL (no
 * .html suffixes on the Pages host); images ship unoptimized (the
 * optimizer needs the server).
 */
const siteExport = process.env.APP_SITE_EXPORT === "1";
const siteBasePath =
    siteExport && process.env.APP_SITE_BASE_PATH && process.env.APP_SITE_BASE_PATH.trim() !== ""
        ? process.env.APP_SITE_BASE_PATH.trim().replace(/\/+$/, "")
        : "";

const nextConfig: NextConfig = {
    // Standalone server (the IDE build) or the static site export (the
    // GitHub Pages build) — one config, two output modes.
    output: siteExport ? "export" : "standalone",
    // The Pages base path (project sites serve under /<repo-name>/).
    ...(siteExport && siteBasePath ? {basePath: siteBasePath, assetPrefix: siteBasePath} : {}),
    // The image optimizer needs a server — static pages ship the files.
    ...(siteExport ? {images: {unoptimized: true}} : {}),
    // Directory-style URLs on the static host (tour/ resolves tour/index.html).
    ...(siteExport ? {trailingSlash: true} : {}),
    // The app's own version, baked into the client bundle at build time
    // (lib/config APP_VERSION) — drives the GitHub update check.
    env: {
        NEXT_PUBLIC_APP_VERSION: pkg.version,
        // The deployed base path (only set by the GitHub Pages site
        // export) — SITE_RELEASE_FEED_URL and other raw hrefs read it so
        // they stay inside the deployed root on a project-page host.
        ...(siteExport ? {NEXT_PUBLIC_BASE_PATH: siteBasePath} : {}),
    },
    // node-unrar-js loads its unrar.wasm from its own dist folder at
    // runtime (fs + __dirname) — bundling it into the server chunks would
    // break that path. Keeping it external makes the standalone build
    // require it from node_modules, where the WASM actually lives.
    serverExternalPackages: ["node-unrar-js"],
    // Next 16's dev server only trusts
    // `localhost` by default — browsing via 127.0.0.1 (or a LAN IP) gets
    // its cross-origin check failed silently: the page shell renders but
    // HMR/hydration requests are dropped, so NOTHING hydrates (menus
    // dead, no API calls, "0 chapters" while /api/chapters returns data).
    // Declaring the origins explicitly keeps 127.0.0.1 usable in dev.
    allowedDevOrigins: [
        "http://localhost:3333",
        "http://127.0.0.1:3333",
    ],
    // Type errors are checked by `bun run typecheck` (tsc --noEmit) —
    // part of `bun run check` (lint + typecheck + unit tests) — instead
    // of inside `next build`. Reason: the build's TypeScript step spawns
    // tsc WHILE the turbopack compile memory is still held, and on a
    // 4 GB machine that combination gets OOM-killed (the same constraint
    // the React Compiler opt-in notes below). Running tsc standalone
    // passes with the same result, just within the memory budget.
    typescript: {
        ignoreBuildErrors: true,
    },
    // Note: Next.js 16 removed the `eslint` config property. ESLint
    // during builds is now controlled via the project's eslint config
    // (eslint.config.mjs) + the `next lint` command, not next.config.
    reactStrictMode: true,
    // React Compiler (stable, Next 16): the main page is a single
    // ~12,900-line component with 140+ useState / 83 useEffect — every
    // file-open, dirty-flip and run-stream tick re-rendered the whole
    // tree through 150 hand-written callbacks. The compiler auto-memoizes
    // components and hook results at build time.
    //
    // MEMORY NOTE: the Babel pass over the two 500KB+ components
    // (page.tsx, code-viewer.tsx) needs a LOT of RAM — a 4 GB machine
    // gets OOM-killed mid-compile. It is therefore OPT-IN through
    // APP_REACT_COMPILER=1 (bun run build:compiler); machines with
    // 8 GB+ build fine with it and get the full auto-memoization.
    ...(process.env.APP_REACT_COMPILER === "1" ? {reactCompiler: true} : {}),
    // Custom headers need the standalone server — the static export
    // build must not declare them (Next refuses headers with
    // output: "export").
    ...(siteExport ? {} : {async headers() {
        return [
            {
                // Apply to every route (pages + API). API responses benefit
                // from nosniff + CSP frame-ancestors too.
                source: "/:path*",
                headers: securityHeaders,
            },
            {
                // DOWNLOAD PAGE — RELEASE DIGEST VERIFICATION: the "Verify"
                // button streams the artifact straight from GitHub (the
                // release download + the API's objects.githubusercontent.com
                // redirect target) and hashes it with crypto.subtle, so this
                // one route needs a connect-src that admits those two hosts.
                // Everything else keeps the strict global 'self' policy.
                source: "/download",
                headers: securityHeaders.map((h) =>
                    h.key === "Content-Security-Policy"
                        ? {
                            ...h,
                            value: h.value.replace(
                                "connect-src 'self'",
                                "connect-src 'self' https://github.com https://objects.githubusercontent.com"
                            ),
                        }
                        : h
                ),
            },
        ];
    }}),
    // Next 16 auto-generates an AGENTS.md in the repo root on every dev
    // run — Praxam's contributor docs live in CONTRIBUTING.md / the
    // docs tree, and the stray generated file keeps reappearing
    // ("remove the agents file" — it was never wanted). Off.
    agentRules: false,
};

export default nextConfig;
