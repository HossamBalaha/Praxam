import {NextResponse} from "next/server";
import {isValidSnapshotCode, loadSnapshot} from "@/lib/snapshot-store";
import {presentableOrigin} from "@/lib/presentable-origin";

/**
 * GET /s/<code> — the SHORT-LINK opener of the Publish Snapshot flow.
 *
 * A stored snapshot redirects (302) to /ide#praxam=<payload> — the
 * exact URL shape every existing share link uses, so the boot side's
 * restore path (decode → validate → preload the workspace) runs
 * unchanged. Browsers honor the fragment on redirects (RFC 9110 §10.2.2
 * — a fragment in the Location field is used as-is).
 *
 * The giant-payload edge: a Location header near 2 MB can exceed some
 * browsers' practical URL limits, so payloads larger than 1.8 M chars
 * answer with a tiny self-replacing interstitial page instead (the
 * hash is assigned client-side — HTML bodies have no URL-length
 * ceiling). Real compressed snapshots sit far below that line; the
 * interstitial is the belt-and-suspenders path.
 *
 * Unknown/expired code → a styled 404 page that points the visitor
 * back to the app root (a short link dies with its server — that is
 * the honest difference from the self-contained offline link).
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** Payloads at/above this length switch to the interstitial page. */
const REDIRECT_MAX_CHARS = 1_800_000;

/** The hash marker the IDE listens for (mirrors lib/snapshot-link). */
const HASH_PREFIX = "#praxam=";

export async function GET(
    request: Request,
    {params}: {params: Promise<{code: string}>}
) {
    const {code} = await params;
    if (!isValidSnapshotCode(code)) {
        return new NextResponse(notFoundPage(), {
            status: 404,
            headers: {"Content-Type": "text/html; charset=utf-8"},
        });
    }
    const stored = loadSnapshot(code);
    if (!stored) {
        return new NextResponse(notFoundPage(), {
            status: 404,
            headers: {"Content-Type": "text/html; charset=utf-8"},
        });
    }
    if (stored.payload.length >= REDIRECT_MAX_CHARS) {
        // The interstitial: a body-less page that assigns the hash and
        // lands on /ide with zero visible flash of its own.
        return new NextResponse(interstitialPage(stored.payload), {
            status: 200,
            headers: {"Content-Type": "text/html; charset=utf-8"},
        });
    }
    return NextResponse.redirect(
        new URL(`/ide${HASH_PREFIX}${stored.payload}`, requestBaseUrl(request)),
        302
    );
}

/**
 * The visitor's own base URL — built from the request's HEADERS, never
 * from `new URL(request.url)`.
 *
 * THE REDIRECT BUG this closes (reproduced on the standalone
 * production server): Next synthesizes `request.url` from the BIND
 * hostname whenever one is set — and the standalone `server.js`
 * template binds `process.env.HOSTNAME || "0.0.0.0"`, so EVERY
 * request's synthesized origin reads `http://0.0.0.0:3000` no matter
 * what the browser typed. A 302 to `0.0.0.0` is a 302 to a wildcard:
 * Windows browsers refuse it ("does not open anything").
 *
 * Resolution order: `x-forwarded-host` (proxied deployments), then
 * the `host` header (what the visitor actually typed — browsers
 * always send it), then the request's own URL as the last resort.
 * Each candidate is sanitized through presentableOrigin so even a
 * wildcard bind hostname still lands on `localhost`.
 */
function requestBaseUrl(request: Request): string {
    const proto =
        (request.headers.get("x-forwarded-proto") ?? "http")
            .split(",")[0]
            .trim() || "http";
    const candidates = [
        request.headers.get("x-forwarded-host"),
        request.headers.get("host"),
    ];
    for (const candidate of candidates) {
        if (!candidate) continue;
        const authority = candidate.split(",")[0].trim();
        if (!authority) continue;
        try {
            return presentableOrigin(new URL(`${proto}://${authority}`).origin);
        } catch {
            /* unparseable candidate — try the next one */
        }
    }
    try {
        return presentableOrigin(new URL(request.url).origin);
    } catch {
        return "http://localhost";
    }
}

/** The styled 404 — the app's own look, no build pipeline needed. */
function notFoundPage(): string {
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Snapshot link not found — Praxam</title>
<style>
:root { color-scheme: light dark; }
body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
       font-family: system-ui, -apple-system, "Segoe UI", sans-serif; background: #09090b; color: #e4e4e7; }
.card { max-width: 34rem; margin: 2rem; padding: 2rem 2.25rem; border: 1px solid #27272a; border-radius: 1rem; background: #101013; }
h1 { font-size: 1.15rem; margin: 0 0 .75rem; }
p { font-size: .9rem; line-height: 1.6; color: #a1a1aa; margin: 0 0 .75rem; }
a { color: #34d399; }
code { font-family: ui-monospace, monospace; font-size: .85em; background: #1c1c1f; border: 1px solid #27272a; border-radius: .35rem; padding: .1rem .35rem; }
</style>
</head>
<body>
<div class="card">
<h1>That snapshot link is gone</h1>
<p>Short links live on the machine that published them — this server holds no snapshot under that code (it expired, was evicted, or was published elsewhere).</p>
<p>Ask the author for a fresh link, or use the <strong>offline link</strong> — the full self-contained form that carries the workspace inside the URL itself.</p>
<p><a href="/">Open the Praxam home page</a></p>
</div>
</body>
</html>`;
}

/** The client-side hash-assign interstitial (giant payloads). */
function interstitialPage(payload: string): string {
    return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Opening the snapshot… — Praxam</title>
<style>
body { margin: 0; min-height: 100vh; display: flex; align-items: center; justify-content: center;
       font-family: system-ui, -apple-system, "Segoe UI", sans-serif; background: #09090b; color: #a1a1aa; }
p { font-size: .9rem; }
</style>
</head>
<body>
<p>Opening the workspace snapshot…</p>
<script>
document.addEventListener("DOMContentLoaded", function () {
    window.location.replace("/ide${HASH_PREFIX}" + ${JSON.stringify(payload)});
});
</script>
</body>
</html>`;
}
