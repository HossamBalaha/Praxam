"use client";
import {useEffect} from "react";
import {SiteAssetUrl} from "@/lib/site-nav";

/**
 * Service-worker lifecycle.
 *
 * Production: register /sw.js (offline app shell + static asset cache).
 *
 * Development: actively UNREGISTER any service worker and purge its
 * caches. Registration is production-only, but a worker installed by an
 * earlier production run on the same origin (e.g. `npm run build &&
 * npm start`, later returning to `npm run dev` on the same port) stays
 * active across dev sessions — and its cache-first handling of
 * /_next/static assets would keep serving the OLD build's chunks, so
 * UI fixes silently never appear. Clearing it here makes every dev
 * session see the real, current code.
 */
export function PWARegister() {
    useEffect(() => {
        if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
            return;
        }
        if (process.env.NODE_ENV === "production") {
            // REGISTRATION-URL VERSIONING — the SW file's own URL is
            // stamped with the build id (public/build-id.json, written by
            // the build script). A changed URL forces the browser to
            // byte-check sw.js IMMEDIATELY (the same-URL check is throttled
            // to 24 h by spec), and the fresh worker's activate pass purges
            // every older cache — "no cache versioning for the highlight
            // worker" class of staleness closed at the registration layer.
            // BOTH URLs go through SiteAssetUrl: the GitHub Pages export
            // deploys under the /Praxam base path, where a root-absolute
            // /sw.js and /build-id.json 404 — the worker never even
            // registered on the deployed site (register() failed silently
            // through the best-effort catch).
            (async () => {
                try {
                    let version = "";
                    try {
                        const idRes = await fetch(SiteAssetUrl("/build-id.json"), {cache: "no-store"});
                        if (idRes.ok) {
                            const idData = (await idRes.json()) as {id?: string};
                            if (idData && typeof idData.id === "string") version = idData.id;
                        }
                    } catch {
                        /* offline first run — register unversioned */
                    }
                    const swUrl = SiteAssetUrl(version ? `/sw.js?v=${encodeURIComponent(version)}` : "/sw.js");
                    await navigator.serviceWorker.register(swUrl);
                } catch {
                    /* registration is best-effort */
                }
            })();
            return;
        }
        // Development — remove any leftover worker + its caches.
        (async () => {
            try {
                const regs = await navigator.serviceWorker.getRegistrations();
                await Promise.all(regs.map((r) => r.unregister()));
                if (typeof caches !== "undefined") {
                    const keys = await caches.keys();
                    await Promise.all(keys.map((k) => caches.delete(k)));
                }
            } catch {
                /* best-effort — a missing API or a locked-down context is fine */
            }
        })();
    }, []);
    return null;
}
