/**
 * runtime-download-mirrors.test.ts — the USER-CONFIGURED MIRROR half of
 * the assisted runtime downloads (lib/runtime-download-spec.ts): the
 * http/https mirror validation (and its refusal), the client-side
 * praxam.runtimeMirrors store's safe-load contract, and
 * ResolveRuntimeDownloadUrl's substitution — the mirror's ORIGIN
 * replaces the canonical URL's origin while the canonical path and
 * file name (and with them the spec's content-type + size caps) stay
 * anchored to the official artifact.
 */
import {afterEach, describe, expect, it} from "vitest";
import {stubGlobal, unstubAllGlobals} from "./helpers/runner-compat";
import {
    loadRuntimeMirrors,
    ResolveRuntimeDownloadUrl,
    RUNTIME_DOWNLOAD_SPECS,
    RUNTIME_MIRRORS_KEY,
    runtimeMirrorPrefixError,
    setRuntimeMirror,
} from "@/lib/runtime-download-spec";

// The in-memory localStorage the store tests run against (the plain
// node environment has no window).
function makeLocalStorage(): Storage {
    const store = new Map<string, string>();
    return {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => void store.set(k, String(v)),
        removeItem: (k: string) => void store.delete(k),
        clear: () => store.clear(),
        key: (i: number) => Array.from(store.keys())[i] ?? null,
        get length() {
            return store.size;
        },
    };
}

/** Seed a stubbed window carrying the given raw storage payload. */
function stubWindowWith(raw: Record<string, string> = {}): void {
    stubGlobal("window", {localStorage: makeLocalStorage()});
    for (const [key, value] of Object.entries(raw)) {
        window.localStorage.setItem(key, value);
    }
}

afterEach(() => {
    unstubAllGlobals();
});

describe("RUNTIME_MIRRORS_KEY — the pinned client-side key", () => {
    it("is exactly praxam.runtimeMirrors", () => {
        expect(RUNTIME_MIRRORS_KEY).toBe("praxam.runtimeMirrors");
    });
});

describe("runtimeMirrorPrefixError — the http/https validation", () => {
    it("accepts http and https URLs with a host", () => {
        expect(runtimeMirrorPrefixError("https://mirrors.example.org")).toBeNull();
        expect(runtimeMirrorPrefixError("http://10.0.0.8:8080")).toBeNull();
        expect(runtimeMirrorPrefixError("  https://mirrors.example.org/base  ")).toBeNull();
    });

    it("refuses non-http(s) schemes", () => {
        expect(runtimeMirrorPrefixError("ftp://mirrors.example.org")).toContain("http:// or https://");
        expect(runtimeMirrorPrefixError("file:///opt/runtimes")).toContain("http:// or https://");
    });

    it("refuses scheme-less strings, empty values and whitespace", () => {
        expect(runtimeMirrorPrefixError("mirrors.example.org")).toContain("not a valid URL");
        expect(runtimeMirrorPrefixError("")).toContain("empty");
        expect(runtimeMirrorPrefixError("   ")).toContain("empty");
        expect(runtimeMirrorPrefixError("https://example.org/py thon")).toContain("whitespace");
    });
});

describe("setRuntimeMirror / loadRuntimeMirrors — the preference store", () => {
    it("stores a valid mirror and loads it back", () => {
        stubWindowWith();
        expect(setRuntimeMirror("python", "https://mirrors.example.org")).toBeNull();
        expect(loadRuntimeMirrors()).toEqual({python: "https://mirrors.example.org"});
    });

    it("refuses an invalid mirror without storing anything", () => {
        stubWindowWith();
        const problem = setRuntimeMirror("python", "ftp://mirrors.example.org");
        expect(problem).toContain("http:// or https://");
        expect(loadRuntimeMirrors()).toEqual({});
    });

    it("clears the runtime's mirror on an empty value", () => {
        stubWindowWith();
        expect(setRuntimeMirror("python", "https://mirrors.example.org")).toBeNull();
        expect(setRuntimeMirror("python", "")).toBeNull();
        expect(loadRuntimeMirrors()).toEqual({});
    });

    it("drops corrupted, non-string and invalid rows on load (never a throw)", () => {
        stubWindowWith({
            [RUNTIME_MIRRORS_KEY]: JSON.stringify({
                python: "ftp://bad-mirror.example.org",
                node: 42,
                "": "https://mirrors.example.org",
                go: "https://mirrors.example.org",
            }),
        });
        expect(loadRuntimeMirrors()).toEqual({go: "https://mirrors.example.org"});
    });

    it("reads a corrupt or non-object payload as an empty map", () => {
        stubWindowWith({[RUNTIME_MIRRORS_KEY]: "{not json"});
        expect(loadRuntimeMirrors()).toEqual({});
        stubWindowWith({[RUNTIME_MIRRORS_KEY]: JSON.stringify(["https://a"])});
        expect(loadRuntimeMirrors()).toEqual({});
    });
});

describe("ResolveRuntimeDownloadUrl — the substitution", () => {
    it("resolves the CANONICAL url when no mirror is stored (the default)", () => {
        stubWindowWith();
        expect(ResolveRuntimeDownloadUrl("python", "windows")).toBe(RUNTIME_DOWNLOAD_SPECS.python.urls.windows);
        expect(ResolveRuntimeDownloadUrl("node", "linux")).toBe(RUNTIME_DOWNLOAD_SPECS.node.urls.linux);
    });

    it("resolves the canonical url without a window at all (SSR)", () => {
        expect(ResolveRuntimeDownloadUrl("python", "macos")).toBe(RUNTIME_DOWNLOAD_SPECS.python.urls.macos);
    });

    it("substitutes the mirror's ORIGIN while the canonical path and file name stay official", () => {
        stubWindowWith({[RUNTIME_MIRRORS_KEY]: JSON.stringify({python: "https://mirrors.example.org"})});
        expect(ResolveRuntimeDownloadUrl("python", "windows")).toBe("https://mirrors.example.org/ftp/python/3.12.10/python-3.12.10-amd64.exe");
        expect(ResolveRuntimeDownloadUrl("python", "linux")).toBe("https://mirrors.example.org/ftp/python/3.12.10/Python-3.12.10.tgz");
    });

    it("keeps the mirror's port and scheme and drops any base-path portion of the mirror", () => {
        stubWindowWith({[RUNTIME_MIRRORS_KEY]: JSON.stringify({node: "http://127.0.0.1:8000/node-dist"})});
        expect(ResolveRuntimeDownloadUrl("node", "linux")).toBe("http://127.0.0.1:8000/dist/v22.14.0/node-v22.14.0-linux-x64.tar.xz");
    });

    it("applies a mirror stored under the RESOLVED runtime to its alias ids", () => {
        stubWindowWith({[RUNTIME_MIRRORS_KEY]: JSON.stringify({node: "https://mirrors.example.org"})});
        expect(ResolveRuntimeDownloadUrl("typescript", "windows")).toBe("https://mirrors.example.org/dist/v22.14.0/node-v22.14.0-x64.msi");
    });

    it("falls back to the canonical url when the stored row is invalid", () => {
        stubWindowWith({[RUNTIME_MIRRORS_KEY]: JSON.stringify({go: "ftp://bad-mirror.example.org"})});
        expect(ResolveRuntimeDownloadUrl("go", "linux")).toBe(RUNTIME_DOWNLOAD_SPECS.go.urls.linux);
    });

    it("returns an empty string for a runtime with no canonical artifact", () => {
        stubWindowWith();
        expect(ResolveRuntimeDownloadUrl("matlab", "windows")).toBe("");
        expect(ResolveRuntimeDownloadUrl("", "linux")).toBe("");
    });

    it("never rewrites the canonical spec table (the caps + content types stay official)", () => {
        stubWindowWith({[RUNTIME_MIRRORS_KEY]: JSON.stringify({python: "https://mirrors.example.org"})});
        ResolveRuntimeDownloadUrl("python", "windows");
        expect(RUNTIME_DOWNLOAD_SPECS.python.urls.windows).toBe("https://www.python.org/ftp/python/3.12.10/python-3.12.10-amd64.exe");
        expect(RUNTIME_DOWNLOAD_SPECS.python.minBytes).toBe(8 * 1024 * 1024);
        expect(RUNTIME_DOWNLOAD_SPECS.python.maxBytes).toBe(150 * 1024 * 1024);
    });
});
