"use client";

import * as React from "react";

/**
 * AnalyticsConsent — the public site's consent gate for the ONE
 * analytics container (GTM) the privacy pages disclose.
 *
 * Why it exists: the site loads an anonymous measurement container
 * (page views and coarse referrer). Under the ePrivacy/GDPR regime a
 * non-essential tracker needs the visitor's say-so BEFORE it loads, and
 * the visitor needs an equally easy decline. The gate is:
 *
 *   • shown ONLY on public hosts (the same ShouldLoadAnalytics origin
 *     check the loader uses — the IDE's own localhost/desktop runs see
 *     neither the banner nor the container);
 *   • pre-answered by the visitor's own signals — Do-Not-Track and the
 *     Global Privacy Control flag count as a decline with no banner at
 *     all;
 *   • sticky (localStorage, key `praxam.analyticsConsent`: "granted" |
 *     "denied"), and BroadcastAnalytics reads the same key before it
 *     ever fetches the container — a declined or undecided visitor
 *     generates ZERO third-party requests.
 *
 * The banner is dismissible three ways (Accept, Essential-only, and the
 * keyboard: Escape), re-focuses its trigger on close, and never blocks
 * navigation (it is a small fixed card, not a modal wall).
 */

/** The localStorage key shared with the analytics loader. */
export const ANALYTICS_CONSENT_KEY = "praxam.analyticsConsent";

/** Read the stored consent state (pure — for the loader and tests). */
export function ReadAnalyticsConsent(storage: Pick<Storage, "getItem">): "granted" | "denied" | null {
    try {
        const value = storage.getItem(ANALYTICS_CONSENT_KEY);
        return value === "granted" || value === "denied" ? value : null;
    } catch {
        return null;
    }
}

export default function AnalyticsConsent(): React.ReactNode {
    // Hidden until we know: public host + no stored decision + no
    // DNT/GPC signal (those auto-decline without a banner).
    const [visible, setVisible] = React.useState(false);
    const denyRef = React.useRef<HTMLButtonElement | null>(null);

    React.useEffect(() => {
        let publicHost = false;
        try {
            const origin = window.location?.origin ?? null;
            // Same gate as the loader — import lazily to keep this
            // component's render cost zero on IDE runs.
            import("@/components/broadcast-analytics").then(({ShouldLoadAnalytics, ShouldRespectTrackingOptOut}) => {
                publicHost = ShouldLoadAnalytics(origin);
                const nav = window.navigator as Navigator & {globalPrivacyControl?: boolean};
                const optedOut = ShouldRespectTrackingOptOut(nav?.doNotTrack ?? null, nav?.globalPrivacyControl);
                const stored = ReadAnalyticsConsent(window.localStorage);
                if (publicHost && stored === null && !optedOut) {
                    setVisible(true);
                }
            }).catch(() => {
                /* the banner stays hidden — the loader is equally dead */
            });
        } catch {
            /* hidden */
        }
    }, []);

    const decide = (choice: "granted" | "denied") => {
        try {
            window.localStorage.setItem(ANALYTICS_CONSENT_KEY, choice);
        } catch {
            /* storage blocked — the in-memory decision still applies */
        }
        setVisible(false);
        // The loader re-checks on this event (a grant can load the
        // container without a reload; a deny guarantees it never loads).
        try {
            window.dispatchEvent(new CustomEvent("praxam:analytics-consent", {detail: {choice}}));
        } catch {
            /* older engines — a reload also re-checks */
        }
    };

    if (!visible) return null;
    return (
        <div
            role="region"
            aria-label="Analytics consent"
            className="fixed bottom-3 left-3 z-40 max-w-sm rounded-lg border border-border bg-background/95 p-4 text-xs shadow-lg backdrop-blur supports-[backdrop-filter]:bg-background/85"
            onKeyDown={(event) => {
                // Escape = essential only — the keyboard path to decline.
                if (event.key === "Escape") {
                    event.preventDefault();
                    decide("denied");
                    // Return focus somewhere sane (the deny button is
                    // unmounting with the banner).
                    const next = denyRef.current;
                    if (next) {
                        next.blur();
                    }
                    (document.querySelector<HTMLElement>("main a, main button, body"))?.focus?.();
                }
            }}
        >
            <p className="leading-relaxed text-foreground">
                This public site loads one anonymous analytics container (page views and coarse referrer — no accounts,
                no cross-site profiles). The IDE itself never measures anything.
            </p>
            <div className="mt-3 flex items-center justify-end gap-2">
                <button
                    type="button"
                    ref={denyRef}
                    onClick={() => decide("denied")}
                    className="h-8 rounded-md border border-input bg-background px-3 font-medium text-foreground transition-colors hover:bg-accent hover:text-accent-foreground"
                >
                    Essential only
                </button>
                <button
                    type="button"
                    onClick={() => decide("granted")}
                    className="h-8 rounded-md bg-primary px-3 font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                >
                    Accept analytics
                </button>
            </div>
            <p className="mt-2 text-[11px] text-muted-foreground">
                Do-Not-Track and Global Privacy Control are honored automatically. See the privacy page.
            </p>
        </div>
    );
}
