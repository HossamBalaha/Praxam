/**
 * user-css.test — the custom CSS snippets' VALIDATION contract (the
 * pure half of lib/user-css; the DOM half — the <style> element — is
 * the e2e suite's job).
 *
 *  1. Plain rules pass untouched.
 *  2. The @import URL policy's two lanes: SAME-ORIGIN RELATIVE keeps
 *     the direct fetch; ABSOLUTE http(s) is REWRITTEN through the
 *     /api/http-proxy relay (the SSRF posture: the relay's allowlist
 *     + caps are the defense); every other scheme refuses.
 *  3. The default fetcher's relay lane: POST {url} to the relay, the
 *     32 KB re-bound, the relay error shape.
 *  4. The apply-time expansion: inlining, the ≤ 3-level depth cap,
 *     the per-import cap, the file ceiling and the total-size cap.
 *  5. A javascript: URL is refused with its line number.
 *  6. The size cap refuses an oversized paste.
 *  7. Load/save round-trip through localStorage (stubbed window), and
 *     a corrupt payload reads as empty.
 */
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {stubGlobal, unstubAllGlobals} from "./helpers/runner-compat";
import {
    expandUserCssImports,
    fetchUserCssImport,
    resolveUserCssImportUrl,
    USER_CSS_IMPORT_MAX_CHARS,
    USER_CSS_IMPORT_MAX_DEPTH,
    USER_CSS_IMPORT_MAX_FILES,
    USER_CSS_KEY,
    USER_CSS_MAX_CHARS,
    USER_CSS_PROXY_IMPORT_PATH,
    loadUserCss,
    saveUserCss,
    validateUserCss,
} from "@/lib/user-css";

// The localStorage stub backing the store.
function makeLocalStorage(): Storage {
    const store = new Map<string, string>();
    return {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => void store.set(k, String(v)),
        removeItem: (k: string) => void store.delete(k),
        clear: () => void store.clear(),
        key: (i: number) => Array.from(store.keys())[i] ?? null,
        get length() {
            return store.size;
        },
    };
}

let storage: Storage;

beforeEach(() => {
    storage = makeLocalStorage();
    stubGlobal("window", {localStorage: storage});
});

afterEach(() => {
    unstubAllGlobals();
});

describe("user-css — the validator contract", () => {
    it("accepts plain inert rules", () => {
        const css = ":root {\n    --radius: 0.5rem;\n}\n\n.muted {\n    opacity: 0.8;\n}\n";
        const check = validateUserCss(css);
        expect(check.ok).toBe(true);
        expect(check.reason).toBeUndefined();
    });

    it("refuses a javascript: URL and names it", () => {
        const css = ".x { background: url(javascript:alert(1)); }\n";
        const check = validateUserCss(css);
        expect(check.ok).toBe(false);
        expect(check.reason).toContain("Line 1");
        expect(check.reason).toContain("javascript:");
    });

    it("refuses an oversized paste at the cap", () => {
        const check = validateUserCss("a { color: red; }\n".repeat(10_000).slice(0, USER_CSS_MAX_CHARS + 1));
        expect(check.ok).toBe(false);
        expect(check.reason).toContain("limit");
    });

    it("persists and re-reads the snippet; a corrupt payload reads empty", () => {
        saveUserCss(".tweak { margin: 4px; }");
        expect(loadUserCss()).toBe(".tweak { margin: 4px; }");
        expect(storage.getItem(USER_CSS_KEY)).toBe(".tweak { margin: 4px; }");

        storage.setItem(USER_CSS_KEY, "{not json");
        expect(loadUserCss()).toBe("{not json"); // raw CSS — never JSON
        storage.removeItem(USER_CSS_KEY);
        expect(loadUserCss()).toBe("");
    });

    it("reads an empty snippet with no window at all (SSR safety)", () => {
        unstubAllGlobals();
        expect(loadUserCss()).toBe("");
    });
});

describe("user-css — the @import URL policy (direct same-origin vs relayed cross-origin)", () => {
    it("accepts document-relative, ./ and ../ and site-absolute paths (query ok)", () => {
        for (const good of ["theme.css", "./theme.css", "../lib/theme.css", "/static/theme.css", "sub/dir/theme.css", "/theme.css?v=2"]) {
            const policy = resolveUserCssImportUrl(good);
            expect(policy.ok).toBe(true);
        }
    });

    it("rewrites an absolute http(s) URL through the relay with the target encoded", () => {
        for (const remote of ["https://cdn.example/theme.css", "http://cdn.example/theme.css", "HTTPS://CDN.EXAMPLE/t.css"]) {
            const policy = resolveUserCssImportUrl(remote);
            if (!policy.ok) throw new Error(`expected ${remote} to be relayed`);
            // THE CROSS-ORIGIN REWRITE: the returned URL is the app's
            // own relay path with the target encoded in ?url=.
            expect(policy.url).toBe(`${USER_CSS_PROXY_IMPORT_PATH}?url=${encodeURIComponent(remote)}`);
        }
    });

    it("refuses every other scheme — data, javascript, file, mailto, ftp — and protocol-relative URLs", () => {
        for (const bad of [
            "data:text/css,body{color:red}",
            "javascript:alert(1)",
            "file:///etc/passwd",
            "mailto:someone@example.com",
            "ftp://files.example/x.css",
            "//cdn.example/x.css",
        ]) {
            const policy = resolveUserCssImportUrl(bad);
            if (policy.ok) throw new Error(`expected a refusal for ${bad}`);
        }
    });

    it("refuses the empty spec, backslashes, fragments and spaced/control characters", () => {
        expect(resolveUserCssImportUrl("").ok).toBe(false);
        expect(resolveUserCssImportUrl("   ").ok).toBe(false);
        expect(resolveUserCssImportUrl("..\\..\\windows.css").ok).toBe(false);
        expect(resolveUserCssImportUrl("https://evil.example/x\\y.css").ok).toBe(false);
        expect(resolveUserCssImportUrl("theme.css#frag").ok).toBe(false);
        expect(resolveUserCssImportUrl("my theme.css").ok).toBe(false);
    });
});

describe("user-css — validation of @import lines", () => {
    it("accepts a same-origin relative @import in both url() and string form", () => {
        expect(validateUserCss("@import url('theme.css');\nbody { color: red; }").ok).toBe(true);
        expect(validateUserCss('@import "sub/theme.css";\nbody { color: red; }').ok).toBe(true);
        expect(validateUserCss('@import url("/static/dark.css") screen and (min-width: 600px);').ok).toBe(true);
    });

    it("accepts a cross-origin http(s) @import (the relay fetch happens at apply time)", () => {
        expect(validateUserCss("@import url('https://cdn.example/t.css');\nbody { color: red; }").ok).toBe(true);
        expect(validateUserCss('@import "http://cdn.example/t.css";').ok).toBe(true);
    });

    it("refuses data: and javascript: @import payloads", () => {
        expect(validateUserCss('@import url("data:text/css,body{}");').ok).toBe(false);
        expect(validateUserCss('@import "javascript:alert(1)";').ok).toBe(false);
    });

    it("keeps the refusal for a malformed bare @import keyword", () => {
        const check = validateUserCss(".x { color: red; }\n@import ;\n");
        expect(check.ok).toBe(false);
        expect(check.reason).toContain("Line 2");
    });
});

describe("user-css — apply-time @import expansion (injectable fetcher)", () => {
    /** A fake fetcher backed by a Map — tests stay offline + deterministic.
     *  Records every requested URL so nesting tests can see what was fetched. */
    function makeFetcher(files: Record<string, string | { error: string }>) {
        const requested: string[] = [];
        const fetcher = async (url: string): Promise<{ ok: true; text: string } | { ok: false; reason: string }> => {
            requested.push(url);
            const hit = files[url];
            if (hit === undefined) return {ok: false, reason: `"${url}" answered HTTP 404`};
            if (typeof hit === "string") return {ok: true, text: hit};
            return {ok: false, reason: hit.error};
        };
        return {fetcher, requested};
    }

    it("inlines the fetched rules in place of the directive, order preserved", async () => {
        const css = ".base { margin: 4px; }\n@import url('theme.css');\n.after { padding: 2px; }";
        const expanded = await expandUserCssImports(css, makeFetcher({"theme.css": ".theme { color: blue; }"}).fetcher);
        expect(expanded.ok).toBe(true);
        expect(expanded.css).toBe(
            ".base { margin: 4px; }\n.theme { color: blue; }\n.after { padding: 2px; }"
        );
    });

    it("expands multiple imports and the quoted-string form", async () => {
        const css = '@import "a.css";\n@import url("b.css");';
        const expanded = await expandUserCssImports(css, makeFetcher({"a.css": "A{}", "b.css": "B{}"}).fetcher);
        expect(expanded.ok).toBe(true);
        expect(expanded.css).toBe("A{}\nB{}");
    });

    it("wraps a media-tailed import in a matching @media block", async () => {
        const css = '@import url("print.css") print;';
        const expanded = await expandUserCssImports(css, makeFetcher({"print.css": ".x { display: none; }"}).fetcher);
        expect(expanded.ok).toBe(true);
        expect(expanded.css).toContain("@media print {");
        expect(expanded.css).toContain(".x { display: none; }");
    });

    it("inlines a three-level import chain (the depth cap allows exactly three)", async () => {
        const {fetcher} = makeFetcher({
            "l1.css": "@import 'l2.css';\n.a{}",
            "l2.css": "@import 'l3.css';\n.b{}",
            "l3.css": ".c{}",
        });
        const expanded = await expandUserCssImports("@import 'l1.css';", fetcher);
        expect(expanded.ok).toBe(true);
        expect(expanded.css).toBe(".c{}\n.b{}\n.a{}");
    });

    it("refuses a chain that nests deeper than the 3-level cap (the 4th file is never fetched)", async () => {
        const {fetcher, requested} = makeFetcher({
            "l1.css": "@import 'l2.css';",
            "l2.css": "@import 'l3.css';",
            "l3.css": "@import 'l4.css';",
            "l4.css": ".never{}",
        });
        const expanded = await expandUserCssImports("@import 'l1.css';", fetcher);
        expect(expanded.ok).toBe(false);
        expect(expanded.reason).toContain(`${USER_CSS_IMPORT_MAX_DEPTH}-level cap`);
        expect(requested).not.toContain("l4.css");
    });

    it("refuses a wide fan-out past the fetched-file ceiling", async () => {
        const files: Record<string, string> = {};
        const lines: string[] = [];
        for (let i = 0; i < USER_CSS_IMPORT_MAX_FILES + 1; i++) {
            files[`f${i}.css`] = ".x{}";
            lines.push(`@import 'f${i}.css';`);
        }
        const {fetcher} = makeFetcher(files);
        const expanded = await expandUserCssImports(lines.join("\n"), fetcher);
        expect(expanded.ok).toBe(false);
        expect(expanded.reason).toContain(`${USER_CSS_IMPORT_MAX_FILES}-file ceiling`);
    });

    it("refuses when the inlined bodies push the expanded sheet past the snippet cap", async () => {
        const big = "x".repeat(31_000); // under the per-import cap, over the cap twice over
        const {fetcher} = makeFetcher({"a.css": big, "b.css": big});
        const expanded = await expandUserCssImports("@import 'a.css';\n@import 'b.css';", fetcher);
        expect(expanded.ok).toBe(false);
        expect(expanded.reason).toContain("the limit is 60,000");
    });

    it("refuses an oversized fetched body at the 32 KB cap", async () => {
        const css = "@import url('huge.css');";
        const expanded = await expandUserCssImports(
            css,
            makeFetcher({"huge.css": ".x { color: red; }\n".repeat(4000).slice(0, USER_CSS_IMPORT_MAX_CHARS + 1)}).fetcher
        );
        expect(expanded.ok).toBe(false);
        expect(expanded.reason).toContain("Line 1");
        expect(expanded.reason).toContain("import cap");
    });

    it("refuses on a fetch error and names the URL", async () => {
        const css = "@import url('missing.css');";
        const expanded = await expandUserCssImports(css, makeFetcher({}).fetcher);
        expect(expanded.ok).toBe(false);
        expect(expanded.reason).toContain("Line 1");
        expect(expanded.reason).toContain("missing.css");
    });

    it("re-checks the URL policy at expansion time (defense in depth)", async () => {
        const css = '@import "ftp://files.example/x.css";';
        const expanded = await expandUserCssImports(css, makeFetcher({}).fetcher);
        expect(expanded.ok).toBe(false);
        expect(expanded.reason).toContain("ftp");
    });

    it("returns the snippet untouched when it has no imports", async () => {
        const css = ".plain { color: red; }";
        const expanded = await expandUserCssImports(css, makeFetcher({}).fetcher);
        expect(expanded.ok).toBe(true);
        expect(expanded.css).toBe(css);
    });
});

describe("user-css — the default fetcher's relay lane", () => {
    /** A fake fetch recording every call, answering relay-shaped JSON. */
    function makeRelayFetch(payload: unknown, status = 200) {
        const calls: Array<{url: string; init: RequestInit}> = [];
        const fake = async (url: string, init?: RequestInit) => {
            calls.push({url, init: init ?? {}});
            return new Response(JSON.stringify(payload), {status, headers: {"content-type": "application/json"}});
        };
        return {calls, fake};
    }

    it("POSTs the relay target and inlines the relayed body", async () => {
        stubGlobal("window", {location: {href: "http://app.example/ide", origin: "http://app.example"}});
        const {calls, fake} = makeRelayFetch({ok: true, status: 200, bodyText: ".relay { color: blue; }", truncated: false});
        stubGlobal("fetch", fake);
        const relayUrl = `${USER_CSS_PROXY_IMPORT_PATH}?url=${encodeURIComponent("https://cdn.example/t.css")}`;
        const outcome = await fetchUserCssImport(relayUrl);
        // the relay POST: same-origin /api/http-proxy, target in the body.
        expect(calls).toHaveLength(1);
        expect(calls[0]!.url).toBe("http://app.example/api/http-proxy?url=https%3A%2F%2Fcdn.example%2Ft.css");
        expect(calls[0]!.init.method).toBe("POST");
        expect(JSON.parse(String(calls[0]!.init.body))).toEqual({
            url: "https://cdn.example/t.css",
            method: "GET",
            timeoutMs: 15_000,
        });
        if (!outcome.ok) throw new Error(`expected a relayed body, got: ${outcome.reason}`);
        expect(outcome.text).toBe(".relay { color: blue; }");
    });

    it("refuses a relayed body over the 32 KB re-bound", async () => {
        stubGlobal("window", {location: {href: "http://app.example/ide", origin: "http://app.example"}});
        const {fake} = makeRelayFetch({ok: true, status: 200, bodyText: "x".repeat(USER_CSS_IMPORT_MAX_CHARS + 1)});
        stubGlobal("fetch", fake);
        const outcome = await fetchUserCssImport(`${USER_CSS_PROXY_IMPORT_PATH}?url=${encodeURIComponent("https://cdn.example/big.css")}`);
        if (outcome.ok) throw new Error("expected the 32 KB relay re-bound to refuse");
        expect(outcome.reason).toContain("import cap");
    });

    it("refuses a relay error payload and a relayless relay URL", async () => {
        stubGlobal("window", {location: {href: "http://app.example/ide", origin: "http://app.example"}});
        const {fake} = makeRelayFetch({ok: false, error: "Scheme ftp: is not allowed — use http or https."});
        stubGlobal("fetch", fake);
        const refused = await fetchUserCssImport(`${USER_CSS_PROXY_IMPORT_PATH}?url=${encodeURIComponent("ftp://x/y.css")}`);
        if (refused.ok) throw new Error("expected a relay refusal");
        expect(refused.reason).toContain("could not be relayed");
        expect(refused.reason).toContain("Scheme ftp:");
        // a relay URL with no ?url= target never reaches the network.
        const noTarget = await fetchUserCssImport(USER_CSS_PROXY_IMPORT_PATH);
        if (noTarget.ok) throw new Error("expected a no-target refusal");
        expect(noTarget.reason).toContain("no ?url= target");
    });
});

describe("user-css — the default fetcher's guards", () => {
    it("refuses without a window (SSR / test env) — no network is touched", async () => {
        unstubAllGlobals();
        const outcome = await fetchUserCssImport("theme.css");
        if (outcome.ok) throw new Error("expected a no-window refusal");
    });

    it("refuses a cross-origin resolution and a non-http(s) protocol", async () => {
        stubGlobal("window", {location: {href: "https://app.example/ide", origin: "https://app.example"}});
        // a bare cross-origin URL that bypassed the policy has no relay
        // lane — the fetcher refuses it (defense in depth).
        const cross = await fetchUserCssImport("https://cdn.example/x.css");
        if (cross.ok) throw new Error("expected a cross-origin refusal");
        expect(cross.reason).toContain(USER_CSS_PROXY_IMPORT_PATH);
        stubGlobal("window", {location: {href: "file:///app/ide", origin: "null"}});
        const proto = await fetchUserCssImport("theme.css");
        if (proto.ok) throw new Error("expected a protocol refusal");
    });
});
