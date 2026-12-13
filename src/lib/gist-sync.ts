/**
 * The settings-profile cloud sync — the encrypted GitHub Gist pair the
 * Settings dialog's "Cloud sync (GitHub Gist)" block uses to move a
 * settings profile between machines.
 *
 * Zero-knowledge by construction: the profile JSON is sealed with
 * AES-256-GCM under a key derived from the user's passphrase through
 * PBKDF2-SHA256 (250 000 iterations, fresh random 16-byte salt, fresh
 * random 12-byte IV per push). ONLY the ciphertext envelope
 * {Ciphertext, Salt, Iv} (all base64) is stored — in a SECRET gist on
 * the user's OWN GitHub account. The personal access token (gist scope)
 * and the passphrase live in the dialog's component state for the
 * session: they are never persisted anywhere, and they leave this
 * device only inside the api.github.com requests themselves.
 *
 * Pure module: no DOM, no React — fully unit-tested with an injected
 * fetch (no network) and Node's own webcrypto.
 */

/** The KDF parameters (OWASP 2023 guidance for PBKDF2-SHA256). */
const KDF_ITERATIONS = 250_000;
const KDF_HASH = "SHA-256";

/** The GitHub REST API base + the pinned API version. */
const GITHUB_API_BASE = "https://api.github.com";
const GITHUB_API_VERSION = "2022-11-28";

/** The file name the encrypted envelope travels as inside the gist. */
export const GIST_PROFILE_FILE_NAME = "praxam-settings-profile.json";

/** The on-the-wire envelope — exactly what the gist file carries and
 *  what PullProfileEnvelope validates. */
export interface ProfileEnvelope {
    /** Base64 AES-256-GCM ciphertext of the profile JSON. */
    Ciphertext: string;
    /** Base64 PBKDF2 salt (16 random bytes). */
    Salt: string;
    /** Base64 AES-GCM IV (12 random bytes). */
    Iv: string;
}

/** WebCrypto must exist (browsers expose crypto.subtle only on secure
 *  contexts — https, localhost or file:). One clean explanatory error
 *  instead of a TypeError deep inside the derive. */
function requireWebCrypto(): Crypto {
    if (typeof crypto === "undefined" || typeof crypto.subtle === "undefined") {
        throw new Error(
            "WebCrypto is unavailable in this context — cloud sync needs crypto.subtle. Open Praxam over HTTPS (or localhost) and try again."
        );
    }
    return crypto;
}

/** base64 ↔ bytes helpers (the envelope's fields are base64 strings). */
function bytesToBase64(bytes: Uint8Array): string {
    let binary = "";
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
    const binary = atob(b64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
}

/** Derive the AES-256-GCM key from the passphrase + salt (PBKDF2). */
async function deriveKey(webcrypto: Crypto, passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
    const material = await webcrypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(passphrase) as unknown as BufferSource,
        "PBKDF2",
        false,
        ["deriveKey"]
    );
    return webcrypto.subtle.deriveKey(
        {name: "PBKDF2", salt: salt as unknown as BufferSource, iterations: KDF_ITERATIONS, hash: KDF_HASH},
        material,
        {name: "AES-GCM", length: 256},
        false,
        ["encrypt", "decrypt"]
    );
}

/** Seal one plaintext string under the passphrase — a fresh random
 *  salt (16 bytes) and IV (12 bytes) per call, so every envelope is
 *  unique even for identical input. */
export async function EncryptProfilePayload(
    plain: string,
    passphrase: string
): Promise<{Ciphertext: string; Salt: string; Iv: string}> {
    const webcrypto = requireWebCrypto();
    const salt = webcrypto.getRandomValues(new Uint8Array(16));
    const iv = webcrypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(webcrypto, passphrase, salt);
    const cipher = await webcrypto.subtle.encrypt(
        {name: "AES-GCM", iv: iv as unknown as BufferSource},
        key,
        new TextEncoder().encode(plain) as unknown as BufferSource
    );
    return {
        Ciphertext: bytesToBase64(new Uint8Array(cipher)),
        Salt: bytesToBase64(salt),
        Iv: bytesToBase64(iv),
    };
}

/** Open an envelope back into its plaintext. Any failure — a wrong
 *  passphrase (the GCM tag check), a tampered or corrupt envelope —
 *  surfaces as the SAME clean error, so the user sees one honest
 *  message instead of a WebCrypto stack trace. */
export async function DecryptProfilePayload(
    envelope: {Ciphertext: string; Salt: string; Iv: string},
    passphrase: string
): Promise<string> {
    const webcrypto = requireWebCrypto();
    try {
        const key = await deriveKey(webcrypto, passphrase, base64ToBytes(envelope.Salt));
        const plain = await webcrypto.subtle.decrypt(
            {name: "AES-GCM", iv: base64ToBytes(envelope.Iv) as unknown as BufferSource},
            key,
            base64ToBytes(envelope.Ciphertext) as unknown as BufferSource
        );
        return new TextDecoder().decode(plain);
    } catch {
        throw new Error("Wrong passphrase — decryption failed.");
    }
}

/** The common auth headers every gist API call carries. The token has
 *  the gist scope only; it rides the Authorization header and nowhere
 *  else (never a query param, never logged). */
function githubHeaders(token: string): Record<string, string> {
    return {
        Authorization: `Bearer ${token}`,
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": GITHUB_API_VERSION,
    };
}

/** Turn one non-2xx GitHub response into a clean Error carrying the
 *  API's own message ("Bad credentials", "Not Found"…) when it has
 *  one, plus the HTTP status. */
async function githubError(res: Response, action: string): Promise<Error> {
    let detail = "";
    try {
        const data = (await res.json()) as {message?: unknown};
        if (typeof data.message === "string" && data.message) detail = data.message;
    } catch {
        /* non-JSON body — fall back to the bare status */
    }
    return new Error(`${action} failed (HTTP ${res.status})${detail ? `: ${detail}` : ""}`);
}

/** PUSH the encrypted envelope to the user's own GitHub account —
 *  creating a NEW secret gist (POST /gists) when gistId is null, or
 *  updating the existing one (PATCH /gists/{id}). Returns the gist id
 *  + the new revision, so the caller can remember them for future
 *  one-click pulls. The optional fetchImpl keeps this fully
 *  unit-testable (no network in tests). */
export async function PushProfileToGist(
    token: string,
    gistId: string | null,
    fileName: string,
    envelope: object,
    fetchImpl?: typeof fetch
): Promise<{GistId: string; Revision: string}> {
    if (!token.trim()) {
        throw new Error("The GitHub token is empty — paste a personal access token with the gist scope.");
    }
    const doFetch = fetchImpl ?? fetch;
    const res = await doFetch(
        gistId ? `${GITHUB_API_BASE}/gists/${encodeURIComponent(gistId)}` : `${GITHUB_API_BASE}/gists`,
        {
            method: gistId ? "PATCH" : "POST",
            headers: {...githubHeaders(token), "Content-Type": "application/json"},
            body: JSON.stringify({
                description: "Praxam settings profile (encrypted)",
                public: false,
                files: {[fileName]: {content: JSON.stringify(envelope, null, 2)}},
            }),
        }
    );
    if (!res.ok) throw await githubError(res, gistId ? "Updating the gist" : "Creating the gist");
    const data = (await res.json()) as {id?: unknown; history?: Array<{version?: unknown}>};
    if (typeof data.id !== "string" || !data.id) {
        throw new Error("GitHub returned no gist id — the profile was not pushed.");
    }
    const revision = data.history?.[0]?.version;
    return {GistId: data.id, Revision: typeof revision === "string" ? revision : ""};
}

/** PULL the encrypted envelope back from a gist: GET the gist, read
 *  the profile file (the exact fileName when present, else the first
 *  .json file that has content), parse it and validate the three
 *  envelope fields. A missing file, a non-JSON body, or a malformed
 *  envelope each becomes a clean Error. */
export async function PullProfileEnvelope(
    gistId: string,
    token: string,
    fetchImpl?: typeof fetch,
    fileName: string = GIST_PROFILE_FILE_NAME
): Promise<{Ciphertext: string; Salt: string; Iv: string}> {
    if (!token.trim()) {
        throw new Error("The GitHub token is empty — paste a personal access token with the gist scope.");
    }
    if (!gistId.trim()) {
        throw new Error("The gist id is empty — push once (or paste a gist id) before pulling.");
    }
    const doFetch = fetchImpl ?? fetch;
    const res = await doFetch(`${GITHUB_API_BASE}/gists/${encodeURIComponent(gistId.trim())}`, {
        method: "GET",
        headers: githubHeaders(token),
    });
    if (!res.ok) throw await githubError(res, "Fetching the gist");
    const data = (await res.json()) as {files?: Record<string, {content?: unknown}>};
    const files = data.files ?? {};
    // Prefer the exact profile file; fall back to the first .json file
    // that actually has content (a gist renamed by hand, or pushed by a
    // build with a different file name).
    let chosen: {content?: unknown} | null =
        files[fileName] && typeof files[fileName].content === "string" ? files[fileName] : null;
    if (!chosen) {
        const fallbackName = Object.keys(files)
            .sort()
            .find(
                (name) =>
                    name.toLowerCase().endsWith(".json") &&
                    typeof files[name]?.content === "string" &&
                    (files[name].content as string).length > 0
            );
        chosen = fallbackName ? files[fallbackName] : null;
    }
    if (!chosen) {
        throw new Error(`The gist has no "${fileName}" file (nor any .json file) — is this the right gist id?`);
    }
    let envelope: ProfileEnvelope;
    try {
        envelope = JSON.parse(chosen.content as string) as ProfileEnvelope;
    } catch {
        throw new Error("The gist's profile file is not valid JSON.");
    }
    for (const field of ["Ciphertext", "Salt", "Iv"] as const) {
        if (typeof envelope[field] !== "string" || !(envelope[field] as string)) {
            throw new Error(
                `The gist's profile file is missing the "${field}" field — not an encrypted Praxam profile.`
            );
        }
    }
    return {Ciphertext: envelope.Ciphertext, Salt: envelope.Salt, Iv: envelope.Iv};
}
