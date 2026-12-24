"use client";

import * as React from "react";
import {SiteAssetUrl} from "@/lib/site-nav";

/**
 * IdeDeepLinkForwarder — keeps every OLD deep link working after the
 * IDE moved from "/" to "/ide/" (the marketing landing page now owns
 * the root).
 *
 * The IDE's deep links are query/hash-shaped: ?collab=<room> (a live
 * session invite), ?project=<slug>&folder=&file= (a restored
 * workspace), ?template=<id> (a starter-kit preloaded draft) and
 * #praxam=<payload> (a shared snapshot — the hash never reaches the
 * server, so only a client-side check can forward it). When any of
 * them arrives on a MARKETING page (an old bookmark, an invite
 * pasted at the domain root), this component bounces the visitor to
 * /ide with the exact query + hash preserved, exactly once, without
 * adding a history entry (location.replace).
 *
 * Rendering: nothing — it is a pure effect mounted from the landing
 * page (and only there; the IDE pages obviously do not need it).
 */
export function IdeDeepLinkForwarder() {
    React.useEffect(() => {
        try {
            const params = new URLSearchParams(window.location.search);
            // The parameters that only make sense inside the IDE.
            // (`draft` is deliberately absent — nothing in the IDE reads a
            // draft param, and forwarding it yanked visitors off the
            // marketing page for a parameter that meant nothing.)
            const isIdeDeepLink =
                params.has("collab") ||
                params.has("project") ||
                params.has("template") ||
                window.location.hash.startsWith("#praxam=");
            if (isIdeDeepLink) {
                // The replace target goes through SiteAssetUrl:
                // location.replace is a RAW navigation (next/link never
                // prefixes it), and a root-absolute "/ide/" jumps to the
                // HOST origin on the GitHub Pages build — one level above
                // the deployed /Praxam/ root, a 404. With the base path
                // the invite lands on the static /ide page the site
                // export ships, which is exactly where its "arrived
                // through an invite link?" note lives.
                window.location.replace(`${SiteAssetUrl("/ide/")}${window.location.search}${window.location.hash}`);
            }
        } catch {
            // A malformed URL (rare) simply stays on the marketing page.
        }
    }, []);
    return null;
}
