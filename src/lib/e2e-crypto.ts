/**
 * The shared E2E crypto envelope — the exact pair of primitives the
 * snippet sync packs and the session-replay recordings both use:
 * a passphrase (never stored, never transmitted) derives an AES-GCM
 * key through PBKDF2-SHA256 (600k iterations, random salt), and the
 * payload is sealed with a random IV. The envelope carries salt + IV
 * + ciphertext — zero-knowledge by construction: there is no server
 * to trust, only the passphrase.
 *
 * Web Crypto only (the browser's own audited implementation — rolling
 * our own crypto is strictly forbidden); async, fully unit-tested
 * round-trip.
 */

/** The KDF parameters (OWASP 2023 guidance for PBKDF2-SHA256). */
const KDF_ITERATIONS = 600_000;
const KDF_HASH = "SHA-256";

/** The on-disk envelope (what an exported file carries). */
export interface EncryptedEnvelope {
    /** The format tag — future readers can migrate by it. */
    format: string;
    /** The KDF + cipher parameters, recorded for forward compatibility. */
    kdf: {name: "PBKDF2"; hash: "SHA-256"; iterations: number};
    /** Hex salt (16 random bytes). */
    salt: string;
    /** Hex IV (12 random bytes — one per envelope, never reused). */
    iv: string;
    /** Base64 AES-GCM ciphertext of the JSON payload. */
    data: string;
}

/** Hex-encode a byte array. */
function toHex(bytes: Uint8Array): string {
    return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Hex-decode a string. */
function fromHex(hex: string): Uint8Array {
    const out = new Uint8Array(hex.length / 2);
    for (let i = 0; i < out.length; i++) {
        out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
}

/** Derive the AES-GCM key from the passphrase + salt. */
async function deriveKey(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
    const material = await crypto.subtle.importKey(
        "raw",
        new TextEncoder().encode(passphrase),
        "PBKDF2",
        false,
        ["deriveKey"]
    );
    return crypto.subtle.deriveKey(
        {name: "PBKDF2", salt: salt as unknown as BufferSource, iterations: KDF_ITERATIONS, hash: KDF_HASH},
        material,
        {name: "AES-GCM", length: 256},
        false,
        ["encrypt", "decrypt"]
    );
}

/** Seal any JSON-serializable payload under a passphrase. The minimum
 *  passphrase length is enforced here for every caller (8 chars). */
export async function encryptJson(
    payload: unknown,
    passphrase: string,
    format: string
): Promise<EncryptedEnvelope> {
    if (passphrase.length < 8) {
        throw new Error("Pick a passphrase of at least 8 characters.");
    }
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const key = await deriveKey(passphrase, salt);
    const plaintext = new TextEncoder().encode(JSON.stringify(payload));
    const cipher = await crypto.subtle.encrypt(
        {name: "AES-GCM", iv: iv as unknown as BufferSource},
        key,
        plaintext as unknown as BufferSource
    );
    // CHUNKED base64 — a single String.fromCharCode(...bytes) spread
    // carries the whole ciphertext as ARGUMENTS and blows the engine's
    // call-argument limit (a large exported pack/recording threw
    // RangeError and the export failed). 32 KB slices are the same
    // discipline the remote frame serializer uses.
    const bytes = new Uint8Array(cipher);
    let binary = "";
    const CHUNK = 0x8000;
    for (let i = 0; i < bytes.length; i += CHUNK) {
        binary += String.fromCharCode(...bytes.subarray(i, i + CHUNK));
    }
    return {
        format,
        kdf: {name: "PBKDF2", hash: KDF_HASH, iterations: KDF_ITERATIONS},
        salt: toHex(salt),
        iv: toHex(iv),
        data: btoa(binary),
    };
}

/** Open an envelope back into its payload. A wrong passphrase (or a
 *  tampered file) fails the GCM authenticity check — the error says
 *  so honestly. */
export async function decryptJson<T>(
    envelope: EncryptedEnvelope,
    passphrase: string,
    expectedFormat: string
): Promise<T> {
    if (envelope?.format !== expectedFormat) {
        throw new Error(`Not a ${expectedFormat} file.`);
    }
    const salt = fromHex(envelope.salt);
    const iv = fromHex(envelope.iv);
    const key = await deriveKey(passphrase, salt);
    const bytes = Uint8Array.from(atob(envelope.data), (c) => c.charCodeAt(0));
    let plain: ArrayBuffer;
    try {
        plain = await crypto.subtle.decrypt(
            {name: "AES-GCM", iv: iv as unknown as BufferSource},
            key,
            bytes as unknown as BufferSource
        );
    } catch {
        throw new Error("Wrong passphrase (or the file was modified).");
    }
    return JSON.parse(new TextDecoder().decode(plain)) as T;
}
