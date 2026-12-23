/**
 * runtime-download-spec.ts — the canonical-URL table for ASSISTED
 * RUNTIME DOWNLOADS, plus the pure verification helpers. Split from
 * lib/language-runtimes.ts (a server-side module that spawns
 * processes) so the client-side provisioning dialog can import the
 * spec table without pulling node built-ins into the browser chunk.
 * ASSISTED RUNTIME DOWNLOADS — the canonical-URL table.
 *
 * The OPT-IN side of runtime provisioning (Settings-gated, default
 * OFF): when the user enables "Assisted runtime downloads" and a
 * runtime is missing, /api/runtime-download fetches the OFFICIAL
 * installer/archive from the runtime's canonical URL and saves it
 * next to the projects — it NEVER executes the file and NEVER
 * installs silently; the manual command stays the primary path.
 *
 * URL TRUTH: these are the canonical per-platform artifacts the
 * projects themselves publish (python.org/ftp, nodejs.org/dist,
 * go.dev/dl). Each entry pins ONE version so the URL and the size
 * bounds stay meaningful.
 *
 * HASH PINNING happens PER-RELEASE, deliberately not here: a sha-256
 * baked into this table would silently rot the moment a runtime
 * repacked an artifact, and computing one without network access at
 * authoring time would be inventing data. The route instead verifies
 * the CONTENT-TYPE and the SIZE BOUNDS below (both per-release
 * realities), and the confirmation dialog names the exact URL — the
 * user can verify the digest against the release page before running
 * anything. Add a `sha256` field per release when pinning is wanted.
 * ────────────────────────────────────────────────────────────────── */

/** The platforms an assisted download can target. */
export type DownloadPlatform = "windows" | "macos" | "linux";

/** One runtime's canonical download specification. */
export interface RuntimeDownloadSpec {
    /** The runtime id (matches PROVISION_PLANS / RUNTIME_DEFS). */
    id: string;
    /** Human label. */
    label: string;
    /** The pinned release the URLs point at. */
    version: string;
    /** The canonical installer/archive URL per platform. */
    urls: Record<DownloadPlatform, string>;
    /** The destination file name per platform. */
    fileName: Record<DownloadPlatform, string>;
    /** Accepted response content types (installers and archives). */
    contentTypes: string[];
    /** Plausible size bounds in BYTES — outside the band = refused. */
    minBytes: number;
    maxBytes: number;
    /** The honest manual step AFTER the download (the route never runs it). */
    manualStep: string;
}

/** The table — the three runtimes with stable canonical artifacts. */
export const RUNTIME_DOWNLOAD_SPECS: Readonly<Record<string, RuntimeDownloadSpec>> = {
    python: {
        id: "python",
        label: "Python 3.12",
        version: "3.12.10",
        urls: {
            windows: "https://www.python.org/ftp/python/3.12.10/python-3.12.10-amd64.exe",
            macos: "https://www.python.org/ftp/python/3.12.10/python-3.12.10-macos11.pkg",
            linux: "https://www.python.org/ftp/python/3.12.10/Python-3.12.10.tgz",
        },
        fileName: {
            windows: "python-3.12.10-amd64.exe",
            macos: "python-3.12.10-macos11.pkg",
            linux: "Python-3.12.10.tgz",
        },
        contentTypes: [
            "application/octet-stream",
            "application/x-msdownload",
            "application/vnd.apple.installer+xml",
            "application/gzip",
            "application/x-gzip",
        ],
        minBytes: 8 * 1024 * 1024,
        maxBytes: 150 * 1024 * 1024,
        manualStep: "Run the installer yourself (check \"Add python.exe to PATH\" on Windows) — the IDE never launches it for you.",
    },
    node: {
        id: "node",
        label: "Node.js LTS 22",
        version: "22.14.0",
        urls: {
            windows: "https://nodejs.org/dist/v22.14.0/node-v22.14.0-x64.msi",
            macos: "https://nodejs.org/dist/v22.14.0/node-v22.14.0.pkg",
            linux: "https://nodejs.org/dist/v22.14.0/node-v22.14.0-linux-x64.tar.xz",
        },
        fileName: {
            windows: "node-v22.14.0-x64.msi",
            macos: "node-v22.14.0.pkg",
            linux: "node-v22.14.0-linux-x64.tar.xz",
        },
        contentTypes: [
            "application/octet-stream",
            "application/x-msi",
            "application/vnd.apple.installer+xml",
            "application/x-xz",
            "application/x-tar",
        ],
        minBytes: 10 * 1024 * 1024,
        maxBytes: 200 * 1024 * 1024,
        manualStep: "Run the installer (or untar the archive and add its bin to PATH) yourself — the IDE never launches it for you.",
    },
    go: {
        id: "go",
        label: "Go 1.23",
        version: "1.23.6",
        urls: {
            windows: "https://go.dev/dl/go1.23.6.windows-amd64.msi",
            macos: "https://go.dev/dl/go1.23.6.darwin-amd64.pkg",
            linux: "https://go.dev/dl/go1.23.6.linux-amd64.tar.gz",
        },
        fileName: {
            windows: "go1.23.6.windows-amd64.msi",
            macos: "go1.23.6.darwin-amd64.pkg",
            linux: "go1.23.6.linux-amd64.tar.gz",
        },
        contentTypes: [
            "application/octet-stream",
            "application/x-msi",
            "application/vnd.apple.installer+xml",
            "application/gzip",
            "application/x-gzip",
            "application/x-tar",
        ],
        minBytes: 20 * 1024 * 1024,
        maxBytes: 250 * 1024 * 1024,
        manualStep: "Run the MSI/PKG (or untar to /usr/local/go) yourself — the IDE never launches it for you.",
    },
};

/** Normalize a platform name from the request body ("win32" → windows,
 *  "darwin" → macos, anything else → linux) — PURE. */
export function normalizeDownloadPlatform(raw: unknown): DownloadPlatform {
    const value = typeof raw === "string" ? raw.toLowerCase() : "";
    if (value === "windows" || value === "win32" || value === "win") return "windows";
    if (value === "macos" || value === "darwin" || value === "mac") return "macos";
    return "linux";
}

/** Look up the download spec for a runtime id — the same alias table
 *  provisioning uses ("typescript" has no standalone installer, so it
 *  rides node) — PURE. */
export function downloadSpecForRuntime(id: string): RuntimeDownloadSpec | null {
    const direct = RUNTIME_DOWNLOAD_SPECS[id];
    if (direct) return direct;
    if (id === "typescript" || id === "tsx" || id === "javascript") {
        return RUNTIME_DOWNLOAD_SPECS.node ?? null;
    }
    return null;
}

/** Verify a response against a spec's content-type + size bounds —
 *  PURE (the route feeds it the parsed header and the byte count).
 *  Returns null when plausible, or a human reason when refused. */
export function downloadVerificationError(
    spec: RuntimeDownloadSpec,
    contentType: string,
    bytes: number
): string | null {
    const base = (contentType || "").split(";")[0].trim().toLowerCase();
    if (base !== "" && !spec.contentTypes.includes(base)) {
        return `Unexpected content type "${base}" — the canonical ${spec.label} artifact should be an installer or archive.`;
    }
    if (bytes < spec.minBytes) {
        return `The download is only ${bytes} bytes — far below the plausible size for ${spec.label} (${spec.minBytes}+). Refused.`;
    }
    if (bytes > spec.maxBytes) {
        return `The download exceeds the ${Math.round(spec.maxBytes / (1024 * 1024))} MB bound for ${spec.label}. Refused.`;
    }
    return null;
}

/* ── USER-CONFIGURED MIRRORS — the per-runtime download mirror store ──
 * The canonical URL stays the default; a user may point ONE runtime at
 * a mirror by storing a URL prefix under the runtime's id. The
 * preference is stored CLIENT-side only (localStorage), is validated to
 * an http/https URL on the way in AND on the way out (a corrupted row
 * degrades to the canonical URL, never to a fetch of garbage), and the
 * download's verification gates — the content-type check and the size
 * bounds above — are unchanged: whatever host serves the artifact, it
 * must still answer with the spec's content type inside the spec's size
 * band. */

/** The localStorage key the mirror preferences persist under (the
 *  praxam.* key family). */
export const RUNTIME_MIRRORS_KEY = "praxam.runtimeMirrors";

/** The stored mirror map — runtime id → the URL prefix that substitutes
 *  the canonical URL's ORIGIN when set (the artifact's path and file
 *  name stay canonical, so the artifact identity — and with it the
 *  content-type + size bounds — stays anchored to the spec). */
export type RuntimeMirrorMap = Record<string, string>;

/** Validate one user-supplied mirror prefix — http:/https: URLs with a
 *  real host and no whitespace only. Returns null when acceptable, or
 *  the human refusal reason. PURE. */
export function runtimeMirrorPrefixError(prefix: string): string | null {
    const trimmed = prefix.trim();
    if (!trimmed) {
        return "The mirror URL is empty — leave it unset or use \"Reset to official\".";
    }
    if (/\s/.test(trimmed)) {
        return "The mirror URL must not contain whitespace.";
    }
    let parsed: URL;
    try {
        parsed = new URL(trimmed);
    } catch {
        return `"${trimmed}" is not a valid URL.`;
    }
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        return `The mirror must be an http:// or https:// URL (got "${parsed.protocol}").`;
    }
    if (!parsed.hostname) {
        return "The mirror URL needs a host.";
    }
    return null;
}

/** Load the stored mirror preferences — every row re-validated on read:
 *  a missing, corrupt or non-http(s) payload reads as an EMPTY map (the
 *  canonical URLs then apply), never a throw. */
export function loadRuntimeMirrors(): RuntimeMirrorMap {
    if (typeof window === "undefined") return {};
    try {
        const raw = window.localStorage.getItem(RUNTIME_MIRRORS_KEY);
        if (!raw) return {};
        const parsed: unknown = JSON.parse(raw);
        if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return {};
        const out: RuntimeMirrorMap = {};
        for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
            if (typeof id !== "string" || id.length === 0 || id.length > 64) continue;
            if (typeof value !== "string" || runtimeMirrorPrefixError(value) !== null) continue;
            out[id] = value.trim();
        }
        return out;
    } catch {
        return {};
    }
}

/** Persist the whole mirror map — best-effort (a blocked or quota-full
 *  storage keeps the in-session copy working). */
export function saveRuntimeMirrors(map: RuntimeMirrorMap): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(RUNTIME_MIRRORS_KEY, JSON.stringify(map));
    } catch { /* quota or private mode — ignore */
    }
}

/** Set (or clear, with an empty value) one runtime's mirror prefix —
 *  validated on the way in. Returns the refusal reason, or null when
 *  the preference was stored/cleared. */
export function setRuntimeMirror(runtimeId: string, prefix: string): string | null {
    const id = runtimeId.trim();
    const trimmed = prefix.trim();
    const next = {...loadRuntimeMirrors()};
    if (!trimmed) {
        delete next[id];
        saveRuntimeMirrors(next);
        return null;
    }
    const problem = runtimeMirrorPrefixError(trimmed);
    if (problem) return problem;
    next[id] = trimmed;
    saveRuntimeMirrors(next);
    return null;
}

/** Resolve the download URL for one runtime + platform — the
 *  user-configured mirror substituted when one is set (the mirror's
 *  ORIGIN replaces the canonical URL's origin; the artifact's path and
 *  file name stay canonical), the canonical URL itself otherwise (the
 *  default). Alias ids ride the RESOLVED spec's runtime (a mirror
 *  stored under "node" serves "typescript" too). Returns "" for a
 *  runtime with no canonical artifact. Reads the preference store, so a
 *  missing window (SSR) always resolves to the canonical URL. */
export function ResolveRuntimeDownloadUrl(runtimeId: string, platform: DownloadPlatform): string {
    const spec = downloadSpecForRuntime(runtimeId);
    if (!spec) return "";
    const canonical = spec.urls[platform];
    const mirror = loadRuntimeMirrors()[spec.id];
    if (!mirror) {
        return canonical;
    }
    try {
        const canonicalUrl = new URL(canonical);
        const mirrorUrl = new URL(mirror);
        return mirrorUrl.origin + canonicalUrl.pathname + canonicalUrl.search;
    } catch {
        return canonical;
    }
}
