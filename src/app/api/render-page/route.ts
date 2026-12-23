import {NextResponse} from "next/server";
import {
    RENDER_MAX_BODY_BYTES,
    RENDER_SCRIPT_BUDGET_MS,
    domTooLarge,
    guardRenderUrl,
    stripInteractiveSurfaces,
} from "@/lib/render-page-core";
import {PutRenderCache, RenderCacheBypassed, TryGetRenderCache} from "@/lib/render-page-cache";

/**
 * POST /api/render-page — the SERVER-SIDE page renderer.
 *
 * Body: { url }
 *
 * Pipeline (the http-proxy route's fetch hardening, mirrored):
 *   1. GUARD the URL (pure, unit-tested): http(s) only, and the SSRF
 *      rule — localhost / private / link-local / CGNAT hosts are
 *      refused BEFORE any fetch. This route must never proxy the
 *      local network.
 *   2. FETCH with a 15 s deadline (headers AND body), at most 3
 *      redirects followed by hand, credentials omitted, the body
 *      stream CANCELLED at the 2 MB cap.
 *   3. RENDER: jsdom — an OPTIONAL dependency loaded through a
 *      guarded dynamic import, NOT in package.json. When present, the
 *      document is parsed with runScripts:"outside-only" and ONLY the
 *      INLINE scripts are evaluated against the DOM (window.eval per
 *      script element — external scripts are removed untouched, no
 *      subresource is ever fetched), inside a 3 s budget. When jsdom
 *      is ABSENT the route degrades honestly: the sanitized static
 *      HTML ships with {rendered:false} and a note.
 *   4. SERIALIZE with every script, inline event handler and
 *      external resource load stripped (pure, unit-tested).
 *   5. CACHE — successful renders land in a small PROCESS-LOCAL,
 *      time-based cache (url → html; a 5-minute TTL —
 *      APP_RENDER_CACHE_TTL_MS overrides — and a 16-entry LRU cap;
 *      src/lib/render-page-cache.ts, unit-tested on its own). Keys
 *      are the REQUESTED url only, and ?fresh=1 on the request skips
 *      the cache layer entirely (no read, no write — the caller wants
 *      a re-render NOW).
 *
 * The DOM budget: bodies beyond 2 MB or 50k elements are refused
 * (domTooLarge) — no unbounded trees.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The whole-fetch deadline. */
const FETCH_TIMEOUT_MS = 15_000;
/** The redirect ceiling (http-proxy's rule). */
const MAX_REDIRECTS = 3;

/** The structural jsdom surface the route consumes. */
interface JsdosmWindow {
    document: {
        querySelectorAll: (selector: string) => Array<{getAttribute: (n: string) => string | null; textContent: string | null; remove: () => void}>;
        /** The serialized root — the serialize step reads its outerHTML. */
        documentElement: {outerHTML: string} | null;
    };
    eval: (code: string) => unknown;
    close: () => void;
}
interface JsdomCtor {
    new (html: string, options: {url: string; runScripts?: "outside-only"}): {window: JsdosmWindow};
}

/** The module id kept in a VARIABLE — the bundler must not trace the
 *  optional dependency and tsc must not demand its types. */
const JSDOM_MODULE_ID = "jsdom";

/** Load jsdom ONCE per process (guarded; null when absent). */
let cachedJsdom: JsdomCtor | null | undefined;
async function loadJsdom(): Promise<JsdomCtor | null> {
    if (cachedJsdom !== undefined) return cachedJsdom;
    try {
        const moduleId = JSDOM_MODULE_ID;
        const mod = (await import(/* webpackIgnore: true */ /* turbopackIgnore: true */ moduleId)) as {
            JSDOM?: JsdomCtor;
        };
        cachedJsdom = typeof mod.JSDOM === "function" ? mod.JSDOM : null;
    } catch {
        cachedJsdom = null;
    }
    return cachedJsdom;
}

export async function POST(request: Request) {
    let body: {url?: string};
    try {
        body = await request.json();
    } catch {
        return NextResponse.json({ok: false, error: "Invalid JSON body."}, {status: 400});
    }

    // ── 1. The URL guard (SSRF — never localhost / private). ───────
    const guarded = guardRenderUrl(String(body.url ?? ""));
    if (!guarded.ok) {
        return NextResponse.json({ok: false, error: guarded.error}, {status: 400});
    }

    // ── 1b. The render cache — a HIT returns the stored html without
    // touching the network or jsdom. ?fresh=1 skips the layer ENTIRELY
    // (no read, no write); the key is the requested url only.
    const cacheKey = guarded.url.href;
    const bypassCache = RenderCacheBypassed(request.url);
    if (!bypassCache) {
        const cached = TryGetRenderCache(cacheKey);
        if (cached.hit) {
            return NextResponse.json({ok: true, cached: true, url: cacheKey, html: cached.html});
        }
    }

    // ── 2. The hardened fetch (redirects by hand, capped, timed). ─
    const controller = new AbortController();
    const deadline = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);
    let currentUrl = guarded.url;
    let redirects = 0;
    let res: Response;
    try {
        for (;;) {
            res = await fetch(currentUrl, {
                method: "GET",
                redirect: "manual",
                credentials: "omit",
                signal: controller.signal,
            });
            const location = res.headers.get("location");
            if (res.status >= 300 && res.status < 400 && location) {
                if (redirects >= MAX_REDIRECTS) break;
                let next: URL;
                try {
                    next = new URL(location, currentUrl);
                } catch {
                    break;
                }
                // The SSRF rule applies to EVERY hop — a public URL that
                // redirects into 127.0.0.1 is the classic bypass.
                const hopGuard = guardRenderUrl(next.href);
                if (!hopGuard.ok) {
                    clearTimeout(deadline);
                    return NextResponse.json({ok: false, error: hopGuard.error}, {status: 400});
                }
                if (next.protocol !== "http:" && next.protocol !== "https:") break;
                redirects += 1;
                currentUrl = next;
                continue;
            }
            break;
        }
    } catch (err) {
        clearTimeout(deadline);
        const aborted = controller.signal.aborted;
        return NextResponse.json(
            {ok: false, error: aborted ? `The fetch timed out after ${FETCH_TIMEOUT_MS / 1000}s.` : (err as Error).message || "The fetch failed."},
            {status: aborted ? 504 : 502}
        );
    }

    if (!res.ok) {
        clearTimeout(deadline);
        return NextResponse.json(
            {ok: false, error: `The page answered HTTP ${res.status}.`},
            {status: 502}
        );
    }

    // The capped body read (the stream is CANCELLED at the cap — a 5 GB
    // page never lands in memory).
    const reader = res.body?.getReader();
    let html = "";
    if (reader) {
        const chunks: Uint8Array[] = [];
        let received = 0;
        let truncated = false;
        try {
            for (;;) {
                const {done, value} = await reader.read();
                if (done) break;
                if (value && value.byteLength > 0) {
                    chunks.push(value);
                    received += value.byteLength;
                    if (received >= RENDER_MAX_BODY_BYTES) {
                        truncated = true;
                        try {
                            await reader.cancel();
                        } catch {
                            /* already closed */
                        }
                        break;
                    }
                }
            }
        } finally {
            try {
                reader.releaseLock();
            } catch {
                /* cancelled readers refuse the release — fine */
            }
        }
        clearTimeout(deadline);
        const total = chunks.reduce((n, c) => n + c.byteLength, 0);
        const all = new Uint8Array(total);
        let offset = 0;
        for (const c of chunks) {
            all.set(c, offset);
            offset += c.byteLength;
        }
        html = new TextDecoder("utf-8").decode(all.subarray(0, RENDER_MAX_BODY_BYTES));
        if (truncated) {
            return NextResponse.json(
                {ok: false, error: "The page exceeds the 2 MB rendering budget."},
                {status: 413}
            );
        }
    } else {
        clearTimeout(deadline);
    }

    // The DOM budget — an unbounded tree is refused, not half-rendered.
    if (domTooLarge(html)) {
        return NextResponse.json(
            {ok: false, error: "The page carries more than 50,000 elements — too large to render here."},
            {status: 413}
        );
    }

    // ── 3. The render tier — jsdom when present, honest skip when not. ──
    const Jsdosm = await loadJsdom();
    if (!Jsdosm) {
        // The degraded mode: sanitized static HTML, rendered:false, and
        // the honest note about the optional dependency.
        const staticHtml = stripInteractiveSurfaces(html);
        // A finished (even degraded) render seeds the cache — unless
        // the request opted out with ?fresh=1.
        if (!bypassCache) PutRenderCache(cacheKey, staticHtml);
        return NextResponse.json({
            ok: true,
            rendered: false,
            url: currentUrl.href,
            html: staticHtml,
            note: "jsdom (an optional dependency) is not installed, so inline scripts were not executed — this is the sanitized static HTML. Install jsdom to enable script rendering.",
        });
    }

    // runScripts:"outside-only" — the page's own <script> tags never
    // auto-run; ONLY the inline ones are evaluated below, and NO
    // subresource (external script, stylesheet, image) is fetched.
    let dom: {window: JsdosmWindow};
    try {
        dom = new Jsdosm(html, {url: currentUrl.href, runScripts: "outside-only"});
    } catch (err) {
        return NextResponse.json(
            {ok: false, error: `The page could not be parsed: ${(err as Error).message}`},
            {status: 502}
        );
    }

    // The inline-script evaluation, inside the 3 s budget: external
    // scripts are REMOVED (never fetched, never run), inline ones run
    // against the DOM through window.eval; a throwing script costs its
    // own evaluation only.
    const scriptErrors: string[] = [];
    const startedAt = Date.now();
    const scripts = [...dom.window.document.querySelectorAll("script")];
    for (const script of scripts) {
        if (Date.now() - startedAt > RENDER_SCRIPT_BUDGET_MS) {
            scriptErrors.push("the 3 s script budget ran out — remaining scripts were skipped");
            break;
        }
        const src = script.getAttribute("src");
        if (src !== null) {
            // External script — stripped, never fetched.
            script.remove();
            continue;
        }
        const code = script.textContent ?? "";
        if (code.trim().length === 0) continue;
        try {
            dom.window.eval(code);
        } catch (err) {
            scriptErrors.push((err as Error).message.slice(0, 200));
        }
    }

    // The settle window: give setTimeout-driven scripts the rest of
    // the 3 s budget to touch the DOM (polling ticks, no busy spin).
    const remaining = RENDER_SCRIPT_BUDGET_MS - (Date.now() - startedAt);
    if (remaining > 0) {
        await new Promise((resolveSettle) => setTimeout(resolveSettle, Math.min(remaining, 750)));
    }

    // ── 4. Serialize — scripts, handlers and loads stripped. ───────
    const rendered = stripInteractiveSurfaces(dom.window.document.documentElement?.outerHTML ?? "");
    dom.window.close();
    // The finished render seeds the cache — unless ?fresh=1 opted out.
    if (!bypassCache) PutRenderCache(cacheKey, rendered);

    return NextResponse.json({
        ok: true,
        rendered: true,
        url: currentUrl.href,
        html: rendered,
        scriptsEvaluated: scripts.filter((s) => s.getAttribute("src") === null).length,
        scriptErrors,
        redirects,
    });
}
