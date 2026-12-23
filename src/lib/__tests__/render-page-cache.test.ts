/**
 * render-page-cache.test.ts — the time-based, LRU-capped render cache
 * behind /api/render-page (lib/render-page-cache.ts), driven through
 * the injectable clock so TTL expiry and eviction are deterministic:
 *
 *  1. TTL — a cached render serves inside the window, expires past
 *     it (and is dropped so the cap counts live entries only);
 *     APP_RENDER_CACHE_TTL_MS overrides the default.
 *  2. LRU — the cap evicts the least recently USED entry (a hit
 *     refreshes recency; a re-put overwrites without growing).
 *  3. fresh — ?fresh=1 opts a request out of the cache layer
 *     entirely (the route's bypass predicate).
 */
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {
  ClearRenderCache,
  PutRenderCache,
  RENDER_CACHE_MAX_ENTRIES,
  RENDER_CACHE_TTL_MS,
  RenderCacheBypassed,
  TryGetRenderCache,
} from "@/lib/render-page-cache";

beforeEach(() => {
  ClearRenderCache();
  delete process.env.APP_RENDER_CACHE_TTL_MS;
});

afterEach(() => {
  delete process.env.APP_RENDER_CACHE_TTL_MS;
});

describe("the render cache — TTL expiry", () => {
  it("serves a cached render inside the TTL window", () => {
    let now = 1_000;
    const clock = () => now;
    PutRenderCache("https://example.com/a", "<html>a</html>", clock);
    now = 1_000 + RENDER_CACHE_TTL_MS - 1;
    expect(TryGetRenderCache("https://example.com/a", clock)).toEqual({hit: true, html: "<html>a</html>"});
  });

  it("expires an entry past the TTL and drops it from the store", () => {
    let now = 1_000;
    const clock = () => now;
    PutRenderCache("https://example.com/a", "<html>a</html>", clock);
    now = 1_000 + RENDER_CACHE_TTL_MS + 1;
    expect(TryGetRenderCache("https://example.com/a", clock).hit).toBe(false);
    // The expired entry was DROPPED, not just skipped: rewinding the
    // clock cannot resurrect it.
    now = 1_000;
    expect(TryGetRenderCache("https://example.com/a", clock).hit).toBe(false);
  });

  it("honors the APP_RENDER_CACHE_TTL_MS override (and falls back on junk)", () => {
    process.env.APP_RENDER_CACHE_TTL_MS = "1000";
    let now = 5_000;
    const clock = () => now;
    PutRenderCache("https://example.com/t", "<html>t</html>", clock);
    now = 5_500;
    expect(TryGetRenderCache("https://example.com/t", clock).hit).toBe(true);
    now = 6_001;
    expect(TryGetRenderCache("https://example.com/t", clock).hit).toBe(false);

    process.env.APP_RENDER_CACHE_TTL_MS = "not a number";
    PutRenderCache("https://example.com/f", "<html>f</html>", clock);
    now = 6_002;
    const insideDefault = TryGetRenderCache("https://example.com/f", clock);
    expect(insideDefault.hit).toBe(true); // the 5-minute default applies
  });

  it("keeps keys independent (a different url never hits another's entry)", () => {
    let now = 10;
    const clock = () => now;
    PutRenderCache("https://example.com/x", "<html>x</html>", clock);
    now = 20;
    expect(TryGetRenderCache("https://example.com/y", clock).hit).toBe(false);
    expect(TryGetRenderCache("https://example.com/x", clock)).toEqual({hit: true, html: "<html>x</html>"});
  });
});

describe("the render cache — LRU eviction at the entry cap", () => {
  it("evicts the least recently USED entry at the cap (a hit refreshes recency)", () => {
    let now = 0;
    const clock = () => now;
    // Fill the cache to the cap: entries 0 … 15, put in order.
    for (let i = 0; i < RENDER_CACHE_MAX_ENTRIES; i++) {
      PutRenderCache(`https://example.com/${i}`, `<html>${i}</html>`, clock);
      now += 1;
    }
    // Touch the OLDEST entry — the second-oldest becomes the LRU victim.
    now += 1;
    expect(TryGetRenderCache("https://example.com/0", clock)).toEqual({hit: true, html: "<html>0</html>"});
    // One more put crosses the cap: entry 1 (not the touched 0) goes.
    now += 1;
    PutRenderCache("https://example.com/new", "<html>new</html>", clock);
    expect(TryGetRenderCache("https://example.com/1", clock).hit).toBe(false);
    expect(TryGetRenderCache("https://example.com/0", clock).hit).toBe(true);
    expect(TryGetRenderCache("https://example.com/new", clock).hit).toBe(true);
    expect(TryGetRenderCache("https://example.com/15", clock).hit).toBe(true);
  });

  it("overwrites the same key without growing the store", () => {
    let now = 0;
    const clock = () => now;
    PutRenderCache("https://example.com/same", "<html>v1</html>", clock);
    now += 1;
    PutRenderCache("https://example.com/same", "<html>v2</html>", clock);
    expect(TryGetRenderCache("https://example.com/same", clock)).toEqual({hit: true, html: "<html>v2</html>"});
    // No phantom entry: the oldest key still answers after the cap fills.
    for (let i = 0; i < RENDER_CACHE_MAX_ENTRIES - 1; i++) {
      PutRenderCache(`https://example.com/fill-${i}`, `<html>${i}</html>`, clock);
      now += 1;
    }
    expect(TryGetRenderCache("https://example.com/same", clock).hit).toBe(true);
  });
});

describe("the render cache — the fresh=1 bypass predicate", () => {
  it("bypasses only when the request query carries fresh=1", () => {
    expect(RenderCacheBypassed("http://localhost:3333/api/render-page?fresh=1")).toBe(true);
    expect(RenderCacheBypassed("http://localhost:3333/api/render-page?other=1&fresh=1")).toBe(true);
    expect(RenderCacheBypassed("http://localhost:3333/api/render-page")).toBe(false);
    expect(RenderCacheBypassed("http://localhost:3333/api/render-page?fresh=0")).toBe(false);
    expect(RenderCacheBypassed("http://localhost:3333/api/render-page?refresh=1")).toBe(false);
  });

  it("never throws on an unparsable request url", () => {
    expect(RenderCacheBypassed("not a url at all")).toBe(false);
    expect(RenderCacheBypassed("")).toBe(false);
  });
});
