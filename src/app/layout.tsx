import type {Metadata} from "next";
import {GeistSans} from "geist/font/sans";
import localFont from "next/font/local";
import "./globals.css";
import {Toaster} from "@/components/ui/toaster";
import {ThemeProvider} from "@/components/theme-provider";
import {PWARegister} from "@/components/pwa-register";
import {ErrorBoundary} from "@/components/error-boundary";
import {MotionConfig} from "framer-motion";
import {APP_NAME, APP_TAGLINE, APP_VERSION, STORAGE_PREFIX} from "@/lib/config";
import {SiteAssetUrl} from "@/lib/site-nav";
import {PUBLIC_CSP_META} from "@/lib/public-csp";
import {BrowserSupportGate} from "@/components/browser-support-gate";
import BroadcastAnalytics from "@/components/broadcast-analytics";
import AnalyticsConsent from "@/components/analytics-consent";

// DEV/Geist used to come from `next/font/google`, which
// makes every cold dev start (and CI build) reach out to
// fonts.googleapis.com — and stall, or fail, whenever that is slow or
// unreachable. The `geist` npm package ships the SAME typeface as
// local files through next/font/local and defines the exact same
// `--font-geist-sans` CSS variable, so globals.css keeps working
// unchanged. Praxam is a localhost-first, offline-friendly tool, so
// the sans face is now self-hosted exactly like JetBrains Mono below.

// two monospace families (Geist Mono + JetBrains
// Mono) shipped ~91 KB of web fonts for one too many faces. JetBrains
// Mono is the dedicated code font every editor stack prefers, so it
// stays; Geist Mono is dropped and --font-mono now resolves to
// JetBrains Mono. Two families total: Geist + JetBrains Mono.
//
// the font is now SELF-HOSTED from the official variable
// release instead of Google Fonts. Reason: Google's per-subset slicing
// of JetBrains Mono STRIPS the contextual programming ligatures —
// the latin subset retains only 3 fraction ligatures, so `!=` could
// never render as `≠`, `<=` as `≤`, `>=` as `≥` or `->` as `→` even
// though that is JetBrains Mono's signature behavior in every editor
// that ships it.
// The full variable font keeps every `calt` rule, and the ligature
// glyphs are drawn to occupy EXACTLY the advance width of their
// component sequence, so all pixel math (squiggles, fold chevrons,
// whitespace overlay, char-width probing) stays correct. A settings
// toggle (Settings → Editor → Font ligatures) can turn them off.
const jetbrainsMono = localFont({
    src: [
        {path: "../fonts/JetBrainsMono-Variable.woff2", weight: "100 800", style: "normal"},
        {path: "../fonts/JetBrainsMono-Italic-Variable.woff2", weight: "100 800", style: "italic"},
    ],
    variable: "--font-jb-mono",
    display: "swap",
});

// NOTE (a11y / Atkinson Hyperlegible): the accessibility face for chat
// text is deliberately NOT wired through next/font/local — no Atkinson
// woff2 exists in src/fonts/ or /usr/share/fonts on this offline build
// host, and shipping a fake file would be worse than shipping none.
// Instead globals.css defines the --font-hyperlegible STACK
// (Atkinson Hyperlegible, Geist, system-ui) and applies it to the
// AI chat bubbles/markdown: users who installed the font locally
// (free, Braille Institute) get it automatically, everyone else gets
// the clean Geist fallback. If a licensed woff2 is ever added to
// src/fonts/, add a localFont({ src: …, variable: "--font-hyperlegible" })
// here and drop the stack override in globals.css.

export const metadata: Metadata = {
    // The canonical home is the GitHub Pages origin — robots.txt, the
    // sitemap and every absolute URL in the head resolve against ONE
    // origin (the previous GitHub-repo base signaled a second, different
    // canonical home to crawlers).
    metadataBase: new URL("https://hossambalaha.github.io/Praxam"),
    title: `${APP_NAME} — ${APP_TAGLINE}`,
    description: `${APP_NAME} is an interactive Python IDE and code browser: explore folders of Python scripts, view source code with syntax highlighting, and run any script in place to see stdout, figures (matplotlib), and data tables (pandas). A fast, offline-friendly notebook IDE for browsing, editing, and running a curated library of Python examples.`,
    keywords: [
        "Python",
        "Python IDE",
        "code browser",
        "code library",
        "script browser",
        "script runner",
        "interactive",
        "matplotlib",
        "pandas",
        "notebook IDE",
        "online Python editor",
        APP_NAME.toLowerCase(),
    ],
    authors: [{name: "Hossam Magdy Balaha"}],
    openGraph: {
        title: `${APP_NAME} — ${APP_TAGLINE}`,
        description: `${APP_NAME} is an interactive Python IDE and code browser: explore folders of Python scripts, view source code with syntax highlighting, and run any script in place to see stdout, figures (matplotlib), and data tables (pandas). A fast, offline-friendly notebook IDE for browsing, editing, and running a curated library of Python examples.`,
        type: "website",
        siteName: APP_NAME,
        // og:url — the canonical home page; OG consumers (social cards,
        // link unfurlers) prefer it over inferring from og:image alone.
        // Resolved against the metadataBase origin like every other
        // relative URL in this block.
        url: "/",
        // The OG image goes through SiteAssetUrl for the same reason as
        // the manifest/icons below: the resolver resolves "og:image"
        // against the metadataBase ORIGIN and drops the /Praxam base path
        // from a root-absolute URL — the crawler would then fetch
        // hossambalaha.github.io/og-image.png (the author's site root,
        // 404) instead of the deployed /Praxam/og-image.png. Check-gh-pages
        // never sees this (it scans href/src, not meta content), so the
        // head is the only place this can be caught.
        images: [
            {
                url: SiteAssetUrl("/og-image.png"),
                width: 1200,
                height: 630,
                alt: "Praxam — the browser and desktop polyglot IDE",
            },
        ],
    },
    twitter: {
        // Same base-path rule as the OG image above.
        images: [SiteAssetUrl("/og-image.png")],
        card: "summary_large_image",
        title: `${APP_NAME} — ${APP_TAGLINE}`,
        description: `${APP_NAME} is an interactive Python IDE and code browser: explore folders of Python scripts, view source code with syntax highlighting, and run any script in place to see stdout, figures (matplotlib), and data tables (pandas). A fast, offline-friendly notebook IDE for browsing, editing, and running a curated library of Python examples.`,
    },
    // The manifest and every icon URL go through SiteAssetUrl: the
    // Next metadata resolver passes ROOT-ABSOLUTE paths through verbatim —
    // it never applies the GitHub Pages base path to them — so a raw
    // "/site.webmanifest" 404s on the project-page host (the deployed
    // root is /Praxam/). SiteAssetUrl prefixes the Pages build only; the
    // localhost builds keep the raw paths byte-identical.
    manifest: SiteAssetUrl("/site.webmanifest"),
    icons: {
        // SVG favicon (modern browsers — crisp at any size).
        icon: [
            {url: SiteAssetUrl("/logo.svg"), type: "image/svg+xml"},
            {url: SiteAssetUrl("/favicon.ico"), sizes: "any"},
            {url: SiteAssetUrl("/favicon-32x32.png"), type: "image/png", sizes: "32x32"},
            {url: SiteAssetUrl("/favicon-16x16.png"), type: "image/png", sizes: "16x16"},
            {url: SiteAssetUrl("/favicon-96x96.png"), type: "image/png", sizes: "96x96"},
        ],
        // iOS home-screen icon (PNG — iOS doesn't support SVG here).
        apple: [
            {url: SiteAssetUrl("/apple-touch-icon.png"), sizes: "180x180"},
        ],
        // Android Chrome PWA icons.
        other: [
            {url: SiteAssetUrl("/android-chrome-192x192.png"), sizes: "192x192", type: "image/png"},
            {url: SiteAssetUrl("/android-chrome-512x512.png"), sizes: "512x512", type: "image/png"},
        ],
    },
    robots: {
        index: true,
        follow: true,
    },
};

export default function RootLayout({
                                       children,
                                   }: Readonly<{
    children: React.ReactNode;
}>) {
    return (
        <html lang="en" suppressHydrationWarning>
        <head>
            {/* Favicon links — explicit <link> tags in addition to the
            Next.js metadata.icons block above, so legacy browsers
            that don't understand the metadata format still find the
            icons. Order matters: ICO first (legacy), then SVG
            (modern), then PNGs (specific sizes). Every href goes
            through SiteAssetUrl for the same base-path reason as the
            metadata block: a hand-written root-absolute href ships
            verbatim and 404s on the project-page host. */}
            <link rel="icon" href={SiteAssetUrl("/favicon.ico")} sizes="any"/>
            <link rel="icon" href={SiteAssetUrl("/logo.svg")} type="image/svg+xml"/>
            <link rel="icon" href={SiteAssetUrl("/favicon-32x32.png")} type="image/png" sizes="32x32"/>
            <link rel="icon" href={SiteAssetUrl("/favicon-16x16.png")} type="image/png" sizes="16x16"/>
            <link rel="apple-touch-icon" href={SiteAssetUrl("/apple-touch-icon.png")}/>
            <link rel="mask-icon" href={SiteAssetUrl("/logo.svg")} color="#059669"/>
            <meta name="msapplication-TileColor" content="#059669"/>
            <meta name="msapplication-config" content={SiteAssetUrl("/browserconfig.xml")}/>
            <meta name="theme-color" content="#059669"/>
            {/* Referrer policy as a META tag — the served builds send the
            same value as an HTTP header (next.config.ts), but the static
            GitHub Pages export cannot set headers, so the meta keeps the
            deployed pages equally silent about where a visitor came
            from. */}
            <meta name="referrer" content="no-referrer"/>
            {/* CSP for the STATIC export — the same enforced policy the
            server sends as a header (src/lib/public-csp.ts is the one
            shared source), carried as a meta tag because GitHub Pages
            cannot set response headers. On served builds the meta and
            the header are identical, so their intersection changes
            nothing. */}
            <meta http-equiv="Content-Security-Policy" content={PUBLIC_CSP_META}/>
            {/* Frame-buster (anti-clickjacking) — the served builds carry
            X-Frame-Options/frame-ancestors, the static export cannot; if
            this page ever lands inside a third-party frame, take over the
            top window. Deliberately ES5 + try/catch so nothing here can
            break a legacy engine either. */}
            <script dangerouslySetInnerHTML={{
                __html: `
          try {
            if (window.top !== window.self) {
              window.top.location = window.self.location;
            }
          } catch (e) { /* cross-origin frame — CSS/frame-ancestors still guards */ }
        `
            }}/>
            {/* Scheme-aware browser/PWA chrome: the light UI's emerald for
            light scheme, the manifest's dark background color when the
            visitor's OS is dark — the address bar / title bar tint then
            matches the app the visitor actually sees. */}
            <meta name="theme-color" content="#0a0a0a" media="(prefers-color-scheme: dark)"/>
            {/* — badge-host preconnects: README badge rows
            (img.shields.io and friends) load on FIRST paint of any
            markdown file. Pre-resolving DNS + TLS for the two dominant
            badge hosts removes the multi-hundred-ms cold handshake that
            made badges "take time and sometimes not show". Harmless when
            no markdown is open (an unused preconnection simply idles). */}
            <link rel="preconnect" href="https://img.shields.io" crossOrigin=""/>
            <link rel="dns-prefetch" href="https://img.shields.io"/>
            <link rel="preconnect" href="https://badgen.net" crossOrigin=""/>
            <link rel="dns-prefetch" href="https://badgen.net"/>
            <link rel="preconnect" href="https://www.googletagmanager.com" crossOrigin=""/>
            <link rel="dns-prefetch" href="https://www.googletagmanager.com"/>
            {/* BROADCAST ANALYTICS — the site's GTM container, one component
            broadcast to the PUBLIC routes from this layout (the Pages
            export, the marketing site). It self-gates to PUBLIC http(s)
            hosts (loopback, private and IP-literal origins — the IDE's
            own runs and the packaged desktop window — never fetch it)
            and the privacy pages disclose it; blocking it changes
            nothing functional. */}
            <BroadcastAnalytics/>
            {/* The consent gate for the container above — a small banner
            on public hosts ONLY (IDE runs never see it); undecided and
            declined visitors generate zero third-party requests. */}
            <AnalyticsConsent/>
            {/* STRUCTURED DATA — a three-entity @graph: the software
            (SoftwareApplication), the website (WebSite + SearchAction —
            the in-SERP search box targets the REAL documentation search
            on the ReadTheDocs site), and the author (Person, tied to the
            portfolio). Search engines read JSON-LD for rich results; every
            value below mirrors the metadata block and the package facts
            (name, version, the Pages origin, the repo). It is a static
            <script> with no user data — nothing here can identify a
            visitor, it only describes the software. */}
            <script
                type="application/ld+json"
                dangerouslySetInnerHTML={{
                    __html: JSON.stringify({
                        "@context": "https://schema.org",
                        "@graph": [
                            {
                                "@type": "SoftwareApplication",
                                name: APP_NAME,
                                description: metadata.description,
                                url: "https://hossambalaha.github.io/Praxam/",
                                applicationCategory: "DeveloperApplication",
                                applicationSubCategory: "IDE",
                                operatingSystem: "Web browser, Windows, macOS",
                                softwareVersion: APP_VERSION,
                                author: {"@type": "Person", name: "Hossam Magdy Balaha", url: "https://hossambalaha.github.io/"},
                                license: "https://github.com/HossamBalaha/Praxam/blob/main/LICENSE",
                                isAccessibleForFree: true,
                                sameAs: ["https://github.com/HossamBalaha/Praxam"],
                            },
                            {
                                "@type": "WebSite",
                                name: `${APP_NAME} — ${APP_TAGLINE}`,
                                url: "https://hossambalaha.github.io/Praxam/",
                                inLanguage: "en",
                                publisher: {"@type": "Person", name: "Hossam Magdy Balaha"},
                                potentialAction: {
                                    "@type": "SearchAction",
                                    target: {
                                        "@type": "EntryPoint",
                                        urlTemplate: "https://praxam.readthedocs.io/en/latest/search.html?q={search_term_string}",
                                    },
                                    "query-input": "required name=search_term_string",
                                },
                            },
                            {
                                "@type": "Person",
                                name: "Hossam Magdy Balaha",
                                url: "https://hossambalaha.github.io/",
                                jobTitle: "AI Researcher & Senior Full-Stack / Cross-Platform Engineer",
                                knowsAbout: ["Python", "Machine Learning", "Deep Learning", "Medical Image Analysis", "Software Engineering"],
                                sameAs: ["https://github.com/HossamBalaha", "https://hossambalaha.github.io/"],
                            },
                        ],
                    }),
                }}
            />
            {/* LEGACY-BROWSER GATE — runs BEFORE hydration, written in
            deliberately ES5-only syntax so even pre-2017 engines can
            parse it. If the browser is legacy or too old (missing the
            modern web-platform pieces the IDE is built on), we stamp
            <html data-browser-unsupported="1">, inject a static
            full-screen notice and a CSS kill-switch (globals.css) hides
            the app shell. The React half (BrowserSupportGate below)
            re-checks after mount for marginal-but-hydrating browsers. */}
            <script dangerouslySetInnerHTML={{
                __html: `
          (function () {
            function showLegacyNotice() {
              try {
                var d = document.documentElement;
                d.setAttribute('data-browser-unsupported', '1');
                var n = document.createElement('div');
                n.id = 'praxam-legacy-notice';
                n.setAttribute('role', 'alert');
                n.innerHTML =
                  '<div class="lg-card">' +
                  '<div class="lg-icon">\u26a0</div>' +
                  '<h1>Your browser is not supported</h1>' +
                  '<p>Your browser is legacy or too old to run the IDE. Please install the latest version of <a href="https://www.google.com/chrome/" target="_blank" rel="noreferrer">Chrome</a>, <a href="https://www.microsoft.com/edge" target="_blank" rel="noreferrer">Edge</a>, <a href="https://www.mozilla.org/firefox/" target="_blank" rel="noreferrer">Firefox</a> or <a href="https://www.apple.com/safari/" target="_blank" rel="noreferrer">Safari</a> and reload this page.</p>' +
                  '<p class="lg-small">Supported: Chrome / Edge 90+, Firefox 90+, Safari 14.1+, Opera 76+.</p>' +
                  '</div>';
                (document.body || d).insertBefore(n, (document.body || d).firstChild);
              } catch (e) { /* degrade silently */ }
            }
            function unsupported() {
              if (document.readyState === 'loading') {
                document.addEventListener('DOMContentLoaded', function () { showLegacyNotice(); });
              } else {
                showLegacyNotice();
              }
            }
            try {
              var ok = true;
              ok = ok && typeof window.fetch === 'function';
              ok = ok && typeof window.AbortController === 'function';
              ok = ok && typeof window.ResizeObserver === 'function';
              ok = ok && typeof window.BroadcastChannel === 'function';
              ok = ok && typeof window.structuredClone === 'function';
              ok = ok && typeof window.Request === 'function';
              ok = ok && typeof window.Promise === 'function' && typeof window.Promise.allSettled === 'function';
              ok = ok && typeof Array.prototype.at === 'function';
              ok = ok && typeof String.prototype.replaceAll === 'function';
              ok = ok && typeof window.CSS === 'object' && typeof window.CSS.supports === 'function' && window.CSS.supports('display', 'grid');
              var ua = navigator && navigator.userAgent ? navigator.userAgent : '';
              var legacy = /MSIE\\s|Trident\\/|Edge\\/\\d{2}\\./.test(ua)
                || (/(?:Chrome|CriOS)\\/(\\d+)/.test(ua) && Number(RegExp.$1) < 90)
                || (/Version\\/(\\d+)[.\\d]* Safari/.test(ua) && Number(RegExp.$1) < 14)
                || (/Firefox\\/(\\d+)/.test(ua) && Number(RegExp.$1) < 90)
                || (/OPR\\/(\\d+)/.test(ua) && Number(RegExp.$1) < 76)
                || /Opera\\/[2-9]\\.|Presto\\//.test(ua);
              if (!ok || legacy) { unsupported(); }
            } catch (e) { /* assume modern — React gate re-checks */ }
          })();
        `
            }}/>
            {/* Apply the high-contrast accessibility theme before
            hydration so there is no flash of the regular theme on
            reload. The <html> element's data-high-contrast attribute
            is kept in sync with settings.highContrastMode from
            page.tsx once React mounts. */}
            <script dangerouslySetInnerHTML={{
                __html: `
          try {
            var s = JSON.parse(localStorage.getItem('${STORAGE_PREFIX}.settings') || '{}');
            if (s.highContrastMode) document.documentElement.setAttribute('data-high-contrast', 'true');
            // Apply the four accessibility-effect settings
            // before first paint so users see their preferred modes immediately.
            if (s.reduceMotion) document.documentElement.setAttribute('data-reduce-motion', 'true');
            if (s.screenReaderMode) document.documentElement.setAttribute('data-screen-reader', 'true');
            if (s.largeTextMode) document.documentElement.setAttribute('data-large-text', 'true');
            if (s.enhancedFocusIndicators) document.documentElement.setAttribute('data-enhanced-focus', 'true');
            // Extended accessibility modes — applied
            // pre-hydration to avoid a flash of the default styles.
            if (s.dyslexiaFriendlyMode) document.documentElement.setAttribute('data-dyslexia-friendly', 'true');
            // The color-blind-safe palette is a THREE-WAY mode: 'red-green'
            // (and the legacy boolean true) keep the historical 'true'
            // attribute; 'blue-yellow' sets the tritanopia-safe value; off
            // (and legacy false) leaves it unset.
            if (s.colorBlindMode === 'blue-yellow') document.documentElement.setAttribute('data-color-blind', 'blue-yellow');
            else if (s.colorBlindMode === 'red-green' || s.colorBlindMode === true) document.documentElement.setAttribute('data-color-blind', 'true');
            if (s.alwaysShowShortcutHints) document.documentElement.setAttribute('data-always-show-shortcuts', 'true');
            if (s.stickyCursorIndicator) document.documentElement.setAttribute('data-sticky-cursor', 'true');
            if (s.wrapTabNavigation) document.documentElement.setAttribute('data-wrap-tab', 'true');
            if (s.highlightCurrentLine) document.documentElement.setAttribute('data-highlight-current-line', 'true');
            if (s.showWhitespace) document.documentElement.setAttribute('data-show-whitespace', 'true');
            // RTL (i18n): set <html dir> + lang BEFORE hydration too —
            // useDocumentDirection used to flip them only after React
            // mounted, so Arabic users got an LTR flash and a wrong
            // lang="en" on every reload. The key matches i18n.ts's
            // STORAGE_KEY ("praxam.language"); "ar" is the only RTL
            // language today. (suppressHydrationWarning on <html> keeps
            // the server/client attribute mismatch non-fatal.)
            if (localStorage.getItem('praxam.language') === 'ar') {
              document.documentElement.setAttribute('dir', 'rtl');
              document.documentElement.setAttribute('lang', 'ar');
            }
          } catch(e) {}
        `
            }}/>
        </head>
        <body
            className={`${GeistSans.variable} ${jetbrainsMono.variable} antialiased bg-background text-foreground`}
        >
        <ThemeProvider
            attribute="class"
            defaultTheme="light"
            enableSystem
            disableTransitionOnChange
        >
            {/* MotionConfig reducedMotion="user" makes Framer Motion
respect the OS-level prefers-reduced-motion
setting (and the in-app reduceMotion setting, which sets
data-reduce-motion on <html>). Without this, Framer's
JS-driven animations (drawer slide-ins, panel
expand/collapse, theme-picker height) ignore the CSS
reduce-motion rule. */}
            <MotionConfig reducedMotion="user">
                <ErrorBoundary>
                    <BrowserSupportGate>{children}</BrowserSupportGate>
                </ErrorBoundary>
                <Toaster/>
                <PWARegister/>
            </MotionConfig>
        </ThemeProvider>
        </body>
        </html>
    );
}