import type {Metadata} from "next";
import Link from "next/link";
import {SiteAssetUrl} from "@/lib/site-nav";
import {SiteLogo} from "@/components/site/site-logo";

/** The branded 404 — exported by Next as the static 404.html, so the
 *  GitHub Pages build serves it for every unknown path (the framework's
 *  default would be an unstyled blank page). */
export const metadata: Metadata = {
    title: "Page not found",
    robots: {index: false, follow: true},
};

export default function NotFound() {
    return (
        <main className="flex min-h-screen flex-col items-center justify-center bg-background px-6 text-center text-foreground">
            <div className="flex flex-col items-center gap-6">
                <SiteLogo size={56}/>
                <p className="font-mono text-sm text-muted-foreground">404</p>
                <h1 className="text-2xl font-semibold tracking-tight">This page does not exist</h1>
                <p className="max-w-md text-sm text-muted-foreground">
                    The address may be mistyped, the page moved, or the link predates the current site layout. The
                    documentation site carries a search box for anything you were trying to look up.
                </p>
                <div className="flex flex-wrap items-center justify-center gap-3">
                    <Link
                        href="/"
                        className="inline-flex h-10 items-center rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                    >
                        Back to the home page
                    </Link>
                    <a
                        href="https://praxam.readthedocs.io/en/latest/search.html"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex h-10 items-center rounded-md border border-input bg-background px-5 text-sm font-medium transition-colors hover:bg-accent hover:text-accent-foreground"
                    >
                        Search the documentation
                    </a>
                </div>
                <img
                    src={SiteAssetUrl("/splash-logo.png")}
                    alt=""
                    aria-hidden="true"
                    className="mt-4 h-16 w-16 opacity-20"
                />
            </div>
        </main>
    );
}
