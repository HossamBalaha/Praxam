/**
 * The live-collaboration op crypto tests: both envelopes round-trip,
 * cross-open, reject wrong secrets, and the v0 keystream never
 * repeats for different nonces (Node's webcrypto gives vitest a
 * secure context, so BOTH paths are exercised).
 */
import {describe, expect, it} from "vitest";
import {
    deriveRoomKey,
    FALLBACK_PREFIX,
    isEncryptedOp,
    openOp,
    sealOp,
    supportsAesGcm,
    ENC_PREFIX,
} from "@/lib/collab-crypto";

describe("the collab op crypto (v1 AES-GCM + v0 fallback)", () => {
    it("round-trips the v1 AES-GCM envelope on a secure context", async () => {
        if (!supportsAesGcm()) return; // environment without webcrypto
        const key = await deriveRoomKey("room-session-secret");
        expect(key).not.toBeNull();
        const sealed = await sealOp(key, "room-session-secret", "print('hello peer')");
        expect(sealed).toBeTruthy();
        expect(sealed!.startsWith(ENC_PREFIX)).toBe(true);
        expect(isEncryptedOp(sealed!)).toBe(true);
        const opened = await openOp(key, "room-session-secret", sealed!);
        expect(opened).toBe("print('hello peer')");
    });

    it("round-trips the v0 fallback envelope without any AES key", async () => {
        const sealed = await sealOp(null, "room-session-secret", "terminal line\nsecond line");
        expect(sealed).toBeTruthy();
        expect(sealed!.startsWith(FALLBACK_PREFIX)).toBe(true);
        // Opening needs only the secret — not a CryptoKey.
        const opened = await openOp(null, "room-session-secret", sealed!);
        expect(opened).toBe("terminal line\nsecond line");
    });

    it("interoperates by envelope prefix (a key+secret receiver opens both)", async () => {
        const key = await deriveRoomKey("room-session-secret");
        const v0 = await sealOp(null, "room-session-secret", "cross envelope");
        // The v0 frame opens with the key present too (prefix dispatch).
        const opened = await openOp(key, "room-session-secret", v0!);
        expect(opened).toBe("cross envelope");
        if (key) {
            const v1 = await sealOp(key, "room-session-secret", "cross envelope");
            const openedV1 = await openOp(key, "room-session-secret", v1!);
            expect(openedV1).toBe("cross envelope");
            // A secret-only receiver (no webcrypto) opens v0 — and v1
            // honestly fails (it cannot run AES-GCM at all; the session's
            // cryptocap handshake makes senders use v0 toward it).
            const openedV0SecretOnly = await openOp(null, "room-session-secret", v0!);
            expect(openedV0SecretOnly).toBe("cross envelope");
            expect(await openOp(null, "room-session-secret", v1!)).toBeNull();
        }
    });

    it("never leaks plaintext into either envelope", async () => {
        const key = await deriveRoomKey("room-session-secret");
        const payload = "SECRET-PAYLOAD-never-in-clear";
        for (const sealed of [
            await sealOp(key, "room-session-secret", payload),
            await sealOp(null, "room-session-secret", payload),
        ]) {
            expect(sealed).toBeTruthy();
            expect(sealed!).not.toContain("SECRET-PAYLOAD");
        }
    });

    it("rejects a wrong secret on both envelopes", async () => {
        const key = await deriveRoomKey("room-session-secret");
        const wrongKey = await deriveRoomKey("WRONG-secret");
        const v1 = await sealOp(key, "room-session-secret", "right secret");
        const v0 = await sealOp(null, "room-session-secret", "right secret");
        // v1 authenticates through the KEY (AEAD): a key derived from a
        // wrong secret fails the GCM tag.
        expect(await openOp(wrongKey, "room-session-secret", v1!)).toBeNull();
        // v0 authenticates through the SECRET: a wrong secret scrambles
        // the keystream (garbage, never the plaintext).
        expect(await openOp(null, "WRONG-secret", v0!)).not.toBe("right secret");
    });

    it("produces different ciphertexts for the same plaintext (fresh nonces)", async () => {
        const a = await sealOp(null, "room-session-secret", "same plaintext");
        const b = await sealOp(null, "room-session-secret", "same plaintext");
        expect(a).not.toBe(b);
        // ...and both still open to the same plaintext.
        expect(await openOp(null, "room-session-secret", a!)).toBe("same plaintext");
        expect(await openOp(null, "room-session-secret", b!)).toBe("same plaintext");
    });

    it("handles large payloads (a full buffer mirror)", async () => {
        const big = "x = 1\n".repeat(20_000); // ~120 KB
        const sealed = await sealOp(null, "room-session-secret", big);
        const opened = await openOp(null, "room-session-secret", sealed!);
        expect(opened).toBe(big);
    });

    it("flags legacy plaintext frames as unencrypted", () => {
        expect(isEncryptedOp("print('plain')")).toBe(false);
        expect(isEncryptedOp(FALLBACK_PREFIX + "x:y")).toBe(true);
    });
});
