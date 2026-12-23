"use client";

/**
 * BroadcastAnalytics — the ONE place the public web surfaces (the app's
 * every route, the GitHub Pages export, the marketing site) load the
 * Google Tag Manager container from. Rendering it inside the root
 * layout broadcasts it to every page dynamically — no page has to
 * remember to include it, and a single removal point exists.
 *
 * What it is and is not (the privacy pages say exactly the same):
 *   • anonymous usage measurement through the site's own GTM container
 *     (GTM-N3HPSS2S) — page views and coarse referrer only; the IDE's
 *     localhost runs are NOT measured (the script skips non-http(s)
 *     origins so a file:// or packaged desktop window never fetches it);
 *   • no cookies are set by this snippet itself (the container's tags
 *     decide; the privacy pages disclose the categories);
 *   • blocking a third-party request (an ad/tracker blocker, a strict
 *     CSP) removes analytics with zero functional impact — every page
 *     works identically without it;
 *   • the app itself still collects nothing — runs, files, and projects
 *     never leave the machine (see the privacy pages).
 */

import Script from "next/script";
import * as React from "react";

/** The site's GTM container id — one constant, one disclosure point. */
export const GTM_CONTAINER_ID = "GTM-N3HPSS2S";

/** Only http(s) origins load the container — a packaged desktop window
 *  (file://) or an offline session must not attempt the fetch. Pure. */
export function ShouldLoadAnalytics(origin: string | null): boolean {
    if (!origin) return false;
    return origin.startsWith("http://") || origin.startsWith("https://");
}

/** A visitor's OWN opt-out signals — the browser's Do-Not-Track flag
 *  or the Global Privacy Control signal — are honored before the
 *  container ever fetches (GTM itself ignores both, so the app checks
 *  them itself). Pure, testable in isolation from the window. */
export function ShouldRespectTrackingOptOut(
    doNotTrack: string | null | undefined,
    globalPrivacyControl: boolean | undefined
): boolean {
    const dnt = (doNotTrack ?? "").trim();
    return dnt === "1" || dnt === "yes" || globalPrivacyControl === true;
}

/** The gtag-style bootstrap the container expects (dataLayer + the
 *  container script). Rendered exactly once per document — next/script
 *  executes both the container load and the inline bootstrap properly
 *  (React-rendered raw <script> elements are not executed). */
export default function BroadcastAnalytics(): React.ReactNode {
    // Mount-time decision (a client component in the head) — checked
    // once; a static build without a window never fetches anything.
    const [enabled, setEnabled] = React.useState(false);
    React.useEffect(() => {
        try {
            const nav = window.navigator as Navigator & {globalPrivacyControl?: boolean};
            const optedOut = ShouldRespectTrackingOptOut(
                nav?.doNotTrack ?? null,
                nav?.globalPrivacyControl
            );
            setEnabled(!optedOut && ShouldLoadAnalytics(window.location?.origin ?? null));
        } catch {
            setEnabled(false);
        }
    }, []);
    if (!enabled) return null;
    return (
        <React.Fragment>
            <Script async src={`https://www.googletagmanager.com/gtm.js?id=${GTM_CONTAINER_ID}`}/>
            <Script
                id="gtm-gtag-bootstrap"
                dangerouslySetInnerHTML={{
                    __html: `window.dataLayer = window.dataLayer || [];
function gtag(){dataLayer.push(arguments);}
gtag('js', new Date());`,
                }}
            />
        </React.Fragment>
    );
}
