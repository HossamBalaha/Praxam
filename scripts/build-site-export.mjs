#!/usr/bin/env bun
/**
 * build-site-export — the GITHUB PAGES build of the Praxam site.
 *
 * Why this exists: the Pages host used to carry a hand-written
 * gh-pages/index.html — a one-page design that looked NOTHING like the
 * real site ("why i see different view in the gh-pages?"). This builder
 * exports the REAL Next.js marketing site (the same components, the
 * same styling — the same view) with the IDE carved out: the IDE needs
 * the local server (every run/format/LSP feature is a localhost API
 * call), so it cannot live on static hosting. What ships instead is
 * every marketing page plus a static /ide/ page that points visitors at
 * the released IDE.
 *
 * How it works (safe to run locally — the tree is restored even on
 * failure):
 *   1. Stash the server-only app routes (src/app/api, src/app/s —
 *      the short-link opener, src/app/release-notes.xml — the RSS
 *      feed, and src/app/ide — the IDE itself) into
 *      .site-export-stash/ (a plain rename; a route handler or a
 *      force-dynamic page cannot be statically exported).
 *   2. Write a small static src/app/ide/page.tsx — the "the IDE runs
 *      on your machine" page (same SiteShell chrome, links to the
 *      releases and the download page).
 *   3. Build with APP_SITE_EXPORT=1 (next.config.ts flips to
 *      output:"export", basePath from APP_SITE_BASE_PATH,
 *      trailingSlash, unoptimized images) — the output lands in out/.
 *   4. Finish the bundle: .nojekyll (GitHub Pages would otherwise
 *      ignore the _next/ asset directory — the underscore is a
 *      Jekyll special), and robots.txt + sitemap.xml regenerated for
 *      the actual Pages origin.
 *   5. Restore the stashed routes (finally — never leaves the tree
 *      mutated) and hand the bundle to scripts/check-gh-pages.mjs.
 *
 * Usage:
 *   bun scripts/build-site-export.mjs [--basePath /Praxam] \
 *       [--origin https://hossambalaha.github.io/Praxam] [--skipCheck]
 *
 * The workflow (.github/workflows/gh-pages.yml) calls this with the
 * repo name as the base path, then deploys out/ to GitHub Pages.
 */
import {spawnSync} from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const projectRoot = path.resolve(import.meta.dir, "..");

/** Parse the CLI flags (all optional; the defaults match the repo). */
const args = process.argv.slice(2);
const flag = (name, fallback) => {
    const idx = args.indexOf(`--${name}`);
    if (idx === -1) return fallback;
    const value = args[idx + 1];
    return typeof value === "string" && value !== "" && !value.startsWith("--") ? value : null;
};
// A GitHub Pages PROJECT site serves under /<repo-name>/ — the default
// matches this repository.
const BASE_PATH = flag("basePath", "/Praxam");
// The public origin the deployed site answers on (sitemap + robots).
const ORIGIN = flag("origin", "https://hossambalaha.github.io/Praxam");
const SKIP_CHECK = args.includes("--skipCheck");

/** The app routes that cannot be statically exported: the API surface
 * and the /s short-link opener (both need the running server). The
 * /release-notes.xml RSS route STAYS — it is force-static and
 * prerenders into the bundle, so the footer's feed link keeps working
 * on the Pages host. */
const STASH = [
    "src/app/api",
    "src/app/s",
    "src/app/ide",
];
const stashDir = path.join(projectRoot, ".site-export-stash");

/** Run a command, inherit stdio, fail the export on a non-zero exit. */
function run(cmd, cmdArgs, env) {
    const result = spawnSync(cmd, cmdArgs, {
        cwd: projectRoot,
        stdio: "inherit",
        env: {...process.env, ...env},
    });
    // A spawn failure (ENOENT: the tool missing from PATH) leaves status
    // null — surface the real cause instead of a misleading "exited with
    // null" and keep the exit code for every other failure.
    if (result.error) {
        throw new Error(`\`${cmd} ${cmdArgs.join(" ")}\` could not start: ${result.error.message}.`);
    }
    if (result.status !== 0) {
        throw new Error(`\`${cmd} ${cmdArgs.join(" ")}\` exited with ${result.status}.`);
    }
}

/**
 * The static /ide/ page (written over the stashed IDE route for the
 * site build only). The same SiteShell chrome as every marketing page;
 * the body explains WHY the IDE is not on the static host and where
 * the real one comes from. Server-component only — no client hooks.
 */
const IDE_PAGE = `import type {Metadata} from "next";
import Link from "next/link";
import {Download, ExternalLink, MonitorSmartphone, Rocket, Terminal} from "lucide-react";
import {SiteShell} from "@/components/site/site-shell";

/**
 * The STATIC /ide page — the GitHub Pages stand-in for the real IDE.
 * The IDE itself is a full application: every run, format, LSP and
 * terminal feature is a localhost API call to the local Praxam server,
 * which static hosting cannot provide. This page keeps every "Open the
 * IDE" link on the site working: it explains where the real IDE lives
 * (the releases, the download hub, the docs) instead of 404-ing.
 */
export const metadata: Metadata = {
    title: "The Praxam IDE runs on your machine — get the app",
    description:
        "The Praxam IDE is a full application: runs, workbenches and the terminal all execute on your own machine through the local Praxam server, so it cannot run on static hosting. Get the browser server or the desktop build here.",
    alternates: {
        canonical: "/ide/",
    },
};

export default function IdeOnStaticSitePage() {
    return (
        <SiteShell active="">
            <section className="border-b border-border/60 bg-gradient-to-b from-muted/40 to-background">
                <div className="mx-auto flex w-full max-w-3xl flex-col items-center gap-6 px-4 py-20 text-center">
                    <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[12px] font-medium text-emerald-700 dark:text-emerald-400">
                        <MonitorSmartphone className="size-3.5" aria-hidden="true"/>
                        The IDE runs on your machine
                    </span>
                    <h1 className="text-3xl font-bold leading-tight tracking-tight sm:text-4xl">
                        The Praxam IDE is a real application,
                        <span className="text-emerald-600 dark:text-emerald-400"> not a static demo</span>
                    </h1>
                    <p className="max-w-xl text-[15px] leading-relaxed text-muted-foreground">
                        Every run executes on your own machine through the local Praxam server, the terminal
                        streams from your own shell, and the files stay on your disk — a GitHub Pages site
                        cannot run any of that. This page is the signpost: the real IDE is one download away.
                    </p>
                    <div className="flex flex-wrap items-center justify-center gap-3">
                        <a
                            href="https://github.com/HossamBalaha/Praxam/releases"
                            className="inline-flex items-center gap-2 rounded-xl bg-emerald-600 px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-emerald-700"
                        >
                            <Rocket className="size-4" aria-hidden="true"/>
                            Get the released IDE
                        </a>
                        <Link
                            href="/download/"
                            className="inline-flex items-center gap-2 rounded-xl border border-border px-5 py-2.5 text-sm font-semibold transition-colors hover:bg-accent"
                        >
                            <Download className="size-4" aria-hidden="true"/>
                            The download hub
                        </Link>
                    </div>
                </div>
            </section>
            <section aria-label="How to run the IDE" className="border-b border-border/60">
                <div className="mx-auto grid w-full max-w-3xl gap-6 px-4 py-12 md:grid-cols-2">
                    <div className="rounded-2xl border border-border bg-card p-5 text-left">
                        <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                            <Terminal className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                            Run it from the repository
                        </h2>
                        <p className="text-[13px] leading-relaxed text-muted-foreground">
                            Clone, <code className="rounded bg-muted px-1 py-0.5 font-mono text-[12px]">bun install</code>,
                            then <code className="rounded bg-muted px-1 py-0.5 font-mono text-[12px]">bun run dev</code> —
                            the browser IDE opens on port 3333 with every feature: the runner, the workbenches,
                            collaboration and the toolbox.
                        </p>
                    </div>
                    <div className="rounded-2xl border border-border bg-card p-5 text-left">
                        <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold">
                            <Download className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                            Or take the desktop build
                        </h2>
                        <p className="text-[13px] leading-relaxed text-muted-foreground">
                            Windows, macOS and Linux installers with published SHA-256 checksums — the same IDE
                            as the browser build, wrapped in an Electron window that boots straight into the editor.
                        </p>
                    </div>
                </div>
            </section>
            <section className="mx-auto w-full max-w-3xl px-4 py-10 text-center">
                <p className="text-[13px] text-muted-foreground">
                    Arrived here through a snapshot or a collaboration invite link? Those open the
                    sender&rsquo;s running Praxam server —
                    <a
                        className="ml-1 inline-flex items-center gap-1 font-medium text-emerald-600 underline-offset-2 hover:underline dark:text-emerald-400"
                        href="https://praxam.readthedocs.io/"
                        rel="noopener noreferrer"
                        target="_blank"
                    >
                        the docs explain how the links work
                        <ExternalLink className="size-3" aria-hidden="true"/>
                    </a>
                    .
                </p>
            </section>
        </SiteShell>
    );
}
`;

/** The pages of the exported bundle, walked from out/ (sitemap + robots). */
function listSitePages(outDir) {
    const pages = [];
    const walk = (dir, rel) => {
        for (const entry of fs.readdirSync(dir, {withFileTypes: true})) {
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                walk(full, `${rel}/${entry.name}`);
            } else if (entry.name === "index.html") {
                pages.push(rel === "" ? "/" : `${rel}/`);
            }
        }
    };
    walk(outDir, "");
    // The release-notes FEED ships in the bundle (the RSS route is
    // force-static) — listing it in the sitemap lets crawlers discover
    // the feed for every release announcement without a page linking it.
    if (fs.existsSync(path.join(outDir, "release-notes.xml"))) {
        pages.push("/release-notes.xml");
    }
    return pages.sort();
}

/** Escape a URL for XML text content. */
const xmlEscape = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

try {
    // 1 — stash the server-only routes.
    if (fs.existsSync(stashDir)) {
        fs.rmSync(stashDir, {recursive: true, force: true});
    }
    fs.mkdirSync(stashDir, {recursive: true});
    for (const route of STASH) {
        const from = path.join(projectRoot, route);
        if (!fs.existsSync(from)) {
            throw new Error(`Expected route folder ${route} — the export plan is stale.`);
        }
        fs.renameSync(from, path.join(stashDir, path.basename(route)));
        console.log(`[site-export] stashed ${route}`);
    }

    // 2 — the static /ide/ stand-in page.
    fs.mkdirSync(path.join(projectRoot, "src/app/ide"), {recursive: true});
    fs.writeFileSync(path.join(projectRoot, "src/app/ide/page.tsx"), IDE_PAGE);
    console.log("[site-export] wrote the static /ide page");

    // 3 — the export build (output: out/).
    run("bunx", ["next", "build"], {
        APP_SITE_EXPORT: "1",
        APP_SITE_BASE_PATH: BASE_PATH,
        NEXT_TELEMETRY_DISABLED: "1",
    });

    // 4 — finish the bundle.
    const outDir = path.join(projectRoot, "out");
    if (!fs.existsSync(path.join(outDir, "index.html"))) {
        throw new Error("The export produced no out/index.html.");
    }
    // .nojekyll — without it GitHub Pages runs the bundle through
    // Jekyll, which silently DELETES the _next/ asset directory (the
    // leading underscore is a Jekyll special): a broken site.
    fs.writeFileSync(path.join(outDir, ".nojekyll"), "");

    // robots.txt + sitemap.xml FOR THIS DEPLOYMENT ORIGIN (the repo's
    // public/ pair cannot know the Pages host; the walk also keeps the
    // list in sync with the pages that actually shipped).
    const pages = listSitePages(outDir);
    fs.writeFileSync(
        path.join(outDir, "robots.txt"),
        `User-agent: *\nAllow: /\n\nSitemap: ${ORIGIN.replace(/\/+$/, "")}/sitemap.xml\n`
    );
    const today = new Date().toISOString().slice(0, 10);
    fs.writeFileSync(
        path.join(outDir, "sitemap.xml"),
        `<?xml version="1.0" encoding="UTF-8"?>\n` +
            `<!-- Praxam sitemap — generated by scripts/build-site-export.mjs for ${ORIGIN}. -->\n` +
            `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n` +
            pages
                .map(
                    (p) =>
                        `    <url>\n` +
                        `        <loc>${xmlEscape(`${ORIGIN.replace(/\/+$/, "")}${p === "/" ? "/" : p}`)}</loc>\n` +
                        `        <lastmod>${today}</lastmod>\n` +
                        `        <changefreq>${p === "/" ? "weekly" : "monthly"}</changefreq>\n` +
                        `        <priority>${p === "/" ? "1.0" : p === "/ide/" ? "0.9" : "0.8"}</priority>\n` +
                        `    </url>`
                )
                .join("\n") +
            `\n</urlset>\n`
    );
    console.log(`[site-export] bundle: ${pages.length} page(s) under ${BASE_PATH}`);
} finally {
    // 5 — restore the tree, ALWAYS (a failed export must not leave the
    // repository mutated). Every guard matters when the failure hit
    // EARLY: a run that died before the stash existed used to throw a
    // masking ENOENT out of this finally (the original error vanished),
    // and one that died BEFORE the IDE route was stashed used to delete
    // the REAL src/app/ide (the generated stand-in's removal ran
    // unconditionally) — the tree lost the IDE source outright.
    const stashExisted = fs.existsSync(stashDir);
    const stashedIde = stashExisted && fs.existsSync(path.join(stashDir, "ide"));
    if (stashedIde) {
        // Only remove the generated stand-in when the REAL IDE route is
        // safely in the stash, waiting to be renamed back over it.
        fs.rmSync(path.join(projectRoot, "src/app/ide"), {recursive: true, force: true});
    }
    if (stashExisted) {
        for (const entry of fs.readdirSync(stashDir, {withFileTypes: true})) {
            fs.renameSync(path.join(stashDir, entry.name), path.join(projectRoot, "src/app", entry.name));
        }
        fs.rmSync(stashDir, {recursive: true, force: true});
    }
    console.log("[site-export] tree restored");
}

// 6 — the deploy gate (unless --skipCheck). The gate gets the SAME base
// path the bundle was built with: without it the gate can only check
// bundle EXISTENCE, and the footer coffee-QR class — a root-absolute src
// whose file sat in the bundle while the browser resolved it against the
// host origin, one level above the deployed root — passed green. With the
// base path known the gate also rejects root-absolute escapes.
if (!SKIP_CHECK) {
    run("node", ["scripts/check-gh-pages.mjs", "out", "--basePath", BASE_PATH]);
}
