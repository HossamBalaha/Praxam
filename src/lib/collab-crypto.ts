/**
 * The live-collaboration op crypto — the sealing/unsealing pair the
 * CollabSession transport uses for every op payload (buffers,
 * terminal output, voice signaling).
 *
 * TWO envelopes, picked by the SECURITY CONTEXT of the page:
 *
 *   • "enc:v1:" — AES-GCM over WebCrypto (the primary): a fresh
 *     12-byte IV per frame, the room's session secret hashed into a
 *     non-extractable AES-GCM key. Authenticated encryption — any
 *     tampered or wrong-key frame simply fails to open.
 *
 *   • "enc:v0:" — the INSECURE-CONTEXT fallback (the "public link
 *     over plain HTTP" case): browsers expose `crypto.subtle` ONLY on
 *     secure contexts, so a guest opening an http:// invite (LAN IP,
 *     self-hosted without TLS) previously derived NO key and the
 *     session silently dropped every buffer/terminal/voice op — the
 *     exact "only the cursors move" mirroring bug. v0 keeps the
 *     payload confidential through a SHA-256 keystream (secret ‖
 *     nonce ‖ block counter, XOR'd over the plaintext) built on the
 *     audited js-sha256 package, with a random 12-byte nonce per
 *     frame. It provides confidentiality but NOT integrity (no AEAD
 *     tag) — the session card says so plainly, and the door password
 *     plus the network boundary remain the access control. Serve the
 *     app over HTTPS and every frame flips back to v1 AES-GCM.
 *
 * Both sides of every conversation understand both envelopes (the
 * prefix dispatches), so a v0 sender talking to a v1 receiver just
 * works — mixed contexts interoperate.
 *
 * Pure module: no DOM, no React — fully unit-tested (Node's own
 * webcrypto gives the tests a secure context for the v1 path).
 */

import {sha256} from "js-sha256";

/** The AES-GCM envelope marker (WebCrypto, secure contexts). */
export const ENC_PREFIX = "enc:v1:";

/** The SHA-256-keystream envelope marker (insecure-context fallback). */
export const FALLBACK_PREFIX = "enc:v0:";

/** Whether this page can use WebCrypto AES-GCM (a secure context —
 *  https, localhost, or file:; plain-HTTP LAN origins cannot). */
export function supportsAesGcm(): boolean {
    return (
        typeof crypto !== "undefined" &&
        typeof crypto.subtle !== "undefined" &&
        typeof crypto.subtle.encrypt === "function"
    );
}

/** Derive the room's AES-GCM key from the hello frame's session
 *  secret: SHA-256 of the secret, imported raw + non-extractable.
 *  Null when WebCrypto is unavailable (insecure context). */
export async function deriveRoomKey(secret: string): Promise<CryptoKey | null> {
    if (!supportsAesGcm()) return null;
    try {
        const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
        return await crypto.subtle.importKey("raw", digest, "AES-GCM", false, ["encrypt", "decrypt"]);
    } catch {
        return null;
    }
}

/* ── The v0 keystream (SHA-256 counter mode over the secret) ─────── */

/** One 32-byte keystream block: SHA-256(secret ‖ nonce ‖ u32le(i)). */
function keystreamBlock(secretBytes: Uint8Array, nonce: Uint8Array, blockIndex: number): Uint8Array {
    const input = new Uint8Array(secretBytes.length + nonce.length + 4);
    input.set(secretBytes, 0);
    input.set(nonce, secretBytes.length);
    new DataView(input.buffer).setUint32(secretBytes.length + nonce.length, blockIndex, true);
    return sha256.array(input) as unknown as Uint8Array;
}

/** The full keystream for `length` bytes (block counter chained). */
function keystreamOf(secret: string, nonce: Uint8Array, length: number): Uint8Array {
    const secretBytes = new TextEncoder().encode(secret);
    const out = new Uint8Array(length);
    let block = 0;
    for (let off = 0; off < length; off += 32) {
        const digest = keystreamBlock(secretBytes, nonce, block);
        const take = Math.min(32, length - off);
        for (let i = 0; i < take; i++) out[off + i] = digest[i]!;
        block += 1;
    }
    return out;
}

/* ── base64 helpers (shared by both envelopes) ───────────────────── */

function bytesToBase64(bytes: Uint8Array): string {
    let binary = "";
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array<ArrayBuffer> {
    const binary = atob(b64);
    const out = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
    return out;
}

/** Whether one wrapped op payload is encrypted at all (either
 *  envelope); legacy plaintext frames carry neither prefix. */
export function isEncryptedOp(wrapped: string): boolean {
    return wrapped.startsWith(ENC_PREFIX) || wrapped.startsWith(FALLBACK_PREFIX);
}

/**
 * Seal one op payload. v1 (AES-GCM) whenever WebCrypto exists — even
 * when a v0 frame is being answered — else v0. The room's session
 * secret feeds both paths; the AES key is passed when available.
 * Returns null only when nothing could seal the payload.
 */
export async function sealOp(
    key: CryptoKey | null,
    secret: string,
    plain: string
): Promise<string | null> {
    // Primary: AES-GCM with a fresh IV per frame.
    if (key && supportsAesGcm()) {
        try {
            const iv = crypto.getRandomValues(new Uint8Array(12));
            const cipher = await crypto.subtle.encrypt(
                {name: "AES-GCM", iv},
                key,
                new TextEncoder().encode(plain)
            );
            return ENC_PREFIX + bytesToBase64(iv) + ":" + bytesToBase64(new Uint8Array(cipher));
        } catch {
            /* fall through to v0 */
        }
    }
    // Fallback: the SHA-256 keystream (insecure contexts — plain HTTP).
    try {
        const nonce = crypto.getRandomValues(new Uint8Array(12));
        const bytes = new TextEncoder().encode(plain);
        const stream = keystreamOf(secret, nonce, bytes.length);
        const out = new Uint8Array(bytes.length);
        for (let i = 0; i < bytes.length; i++) out[i] = bytes[i]! ^ stream[i]!;
        return FALLBACK_PREFIX + bytesToBase64(nonce) + ":" + bytesToBase64(out);
    } catch {
        return null;
    }
}

/**
 * Open one wrapped op payload — dispatching on the envelope prefix.
 * v1 needs the AES key (and a secure context); v0 needs only the raw
 * session secret. Returns null when the frame is corrupt, unknown, or
 * the key does not match (the caller skips that op).
 */
export async function openOp(
    key: CryptoKey | null,
    secret: string,
    wrapped: string
): Promise<string | null> {
    // v1 — AES-GCM.
    if (wrapped.startsWith(ENC_PREFIX)) {
        if (!key || !supportsAesGcm()) return null;
        try {
            const rest = wrapped.slice(ENC_PREFIX.length);
            const sep = rest.indexOf(":");
            if (sep <= 0) return null;
            const iv = base64ToBytes(rest.slice(0, sep));
            const cipher = base64ToBytes(rest.slice(sep + 1));
            const plain = await crypto.subtle.decrypt({name: "AES-GCM", iv}, key, cipher);
            return new TextDecoder().decode(plain);
        } catch {
            return null;
        }
    }
    // v0 — the SHA-256 keystream.
    if (wrapped.startsWith(FALLBACK_PREFIX)) {
        try {
            const rest = wrapped.slice(FALLBACK_PREFIX.length);
            const sep = rest.indexOf(":");
            if (sep <= 0) return null;
            const nonce = base64ToBytes(rest.slice(0, sep));
            const cipher = base64ToBytes(rest.slice(sep + 1));
            const stream = keystreamOf(secret, nonce, cipher.length);
            const out = new Uint8Array(cipher.length);
            for (let i = 0; i < cipher.length; i++) out[i] = cipher[i]! ^ stream[i]!;
            return new TextDecoder().decode(out);
        } catch {
            return null;
        }
    }
    return null; // unknown envelope — caller treats as opaque
}
