"use client";

/**
 * BroadcastAnalytics — the ONE place the PUBLIC web surfaces (the
 *  marketing routes, the GitHub Pages export) load the Google Tag
 *  Manager container from. Rendering it inside the root layout
 *  broadcasts it to every page dynamically — no page has to remember
 *  to include it, and a single removal point exists.
 *
 * What it is and is not (the privacy pages say exactly the same):
 *   • anonymous usage measurement through the site's own GTM container
 *     (GTM-N3HPSS2S) — page views and coarse referrer only; the IDE's
 *     own runs are NOT measured (the gate below skips every loopback,
 *     private and link-local host — `bun run dev`, the packaged
 *     desktop window's embedded 127.0.0.1 server, LAN self-hosts);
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

/** Only PUBLIC http(s) origins load the container — every loopback,
 *  private-network and link-local host is an IDE run, never a measured
 *  website visitor: `bun run dev` (localhost), the packaged desktop
 *  window's embedded server (127.0.0.1:<port>), a LAN self-host
 *  (192.168.x.x / 10.x.x.x / 172.16-31.x), and file:// or offline
 *  sessions are all excluded so the privacy pages' "the IDE runs are
 *  never measured" promise is enforced by code, not prose. Pure. */
export function ShouldLoadAnalytics(origin: string | null): boolean {
    if (!origin) return false;
    if (!origin.startsWith("http://") && !origin.startsWith("https://")) return false;
    try {
        const host = new URL(origin).hostname.toLowerCase();
        // Loopback and local names in every spelling.
        if (host === "localhost" || host.endsWith(".localhost") || host === "::1" || host === "[::1]" || host.endsWith(".local") || host.endsWith(".internal")) return false;
        // IPv4 / IPv6 literal hosts (127.0.0.1, ::1, 192.168.x.x, a VPS
        // IP) — every one of them is a SELF-HOSTED instance (the
        // embedded desktop server, a LAN or VPS self-host), never the
        // marketing website: excluded outright.
        if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(":")) return false;
        return true;
    } catch {
        return false;
    }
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
    // The CONSENT gate (analytics-consent.tsx) writes the same
    // localStorage key: the container only ever fetches after an
    // explicit "granted" on a public host with no DNT/GPC signal —
    // undecided and declined visitors generate zero third-party
    // requests, and a later grant loads it without a reload (the
    // consent event below re-runs the check).
    const [enabled, setEnabled] = React.useState(false);
    React.useEffect(() => {
        const evaluate = () => {
            try {
                const nav = window.navigator as Navigator & {globalPrivacyControl?: boolean};
                const optedOut = ShouldRespectTrackingOptOut(
                    nav?.doNotTrack ?? null,
                    nav?.globalPrivacyControl
                );
                let consent: "granted" | "denied" | null = null;
                try {
                    const value = window.localStorage?.getItem("praxam.analyticsConsent");
                    consent = value === "granted" || value === "denied" ? value : null;
                } catch {
                    consent = null;
                }
                setEnabled(!optedOut && consent === "granted" && ShouldLoadAnalytics(window.location?.origin ?? null));
            } catch {
                setEnabled(false);
            }
        };
        evaluate();
        // A later grant (the consent banner's Accept) loads the container
        // without a page reload; a deny guarantees it stays unloaded.
        const onConsent = () => evaluate();
        window.addEventListener("praxam:analytics-consent", onConsent);
        return () => window.removeEventListener("praxam:analytics-consent", onConsent);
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
