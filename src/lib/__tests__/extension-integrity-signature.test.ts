/**
 * extension-integrity-signature.test.ts — unit tests for the OPTIONAL
 * Ed25519 table signature (#93): canonicalTableJson (the canonical,
 * key-sorted projection that gets signed) and
 * verifyBuiltinTableSignature (the ok / failed / unconfigured
 * verdicts), plus the fail-closed overlay inside
 * verifyExtensionIntegrity.
 *
 * The signing side uses node:crypto in the TEST (the generator signs
 * with node:crypto too); the verification side under test is the
 * WebCrypto implementation lib/extension-integrity.ts ships — the
 * same standard Ed25519 math, exercised through the runtime's
 * globalThis.crypto.subtle.
 */
import {createPublicKey, generateKeyPairSync, sign as nodeSign} from "node:crypto";
import {describe, expect, it} from "vitest";
import {
    canonicalTableJson,
    verifyBuiltinTableSignature,
    verifyExtensionIntegrity,
} from "@/lib/extension-integrity";
import {
    BUILTIN_INTEGRITY_PUBKEY,
    BUILTIN_INTEGRITY_SIGNATURE,
} from "@/lib/extension-integrity-table";
import {listBuiltinExtensions} from "@/lib/extensions-registry";

/** A small standalone table fixture (sorted output is easy to pin). */
const TABLE: Record<string, string> = {
    "zeta-ext": "ccc",
    "alpha-ext": "aaa",
    "mid-ext": "bbb",
};

/** One Ed25519 keypair: PEM private + base64-SPKI public (generator shapes). */
function makeKeypair(): {signB64: (table: Record<string, string>) => string; pubB64: string} {
    const {privateKey, publicKey} = generateKeyPairSync("ed25519");
    return {
        signB64: (table) =>
            nodeSign(null, Buffer.from(canonicalTableJson(table), "utf8"), privateKey).toString("base64"),
        pubB64: publicKey.export({type: "spki", format: "der"}).toString("base64"),
    };
}

describe("canonicalTableJson (the SIGNED projection)", () => {
    it("is key-sorted regardless of the object's insertion order", () => {
        expect(canonicalTableJson(TABLE)).toBe(
            JSON.stringify({"alpha-ext": "aaa", "mid-ext": "bbb", "zeta-ext": "ccc"})
        );
        const reordered: Record<string, string> = {};
        for (const k of ["mid-ext", "zeta-ext", "alpha-ext"]) reordered[k] = TABLE[k];
        expect(canonicalTableJson(reordered)).toBe(canonicalTableJson(TABLE));
    });

    it("changes when any digest changes (tamper evidence)", () => {
        expect(canonicalTableJson({...TABLE, "mid-ext": "bbb "})).not.toBe(canonicalTableJson(TABLE));
    });
});

describe("verifyBuiltinTableSignature (injectable fields)", () => {
    it("round trip: a node:crypto Ed25519 signature verifies as ok", async () => {
        const kp = makeKeypair();
        expect(await verifyBuiltinTableSignature(TABLE, kp.signB64(TABLE), kp.pubB64)).toBe("ok");
    });

    it("a flipped signature byte → failed (fail-closed on tamper)", async () => {
        const kp = makeKeypair();
        const sig = Buffer.from(kp.signB64(TABLE), "base64");
        sig[0] = sig[0]! ^ 0xff; // flip one byte, re-encode
        expect(await verifyBuiltinTableSignature(TABLE, sig.toString("base64"), kp.pubB64)).toBe("failed");
    });

    it("a tampered table under the original signature → failed", async () => {
        const kp = makeKeypair();
        const forged = {...TABLE, "evil-ext": "ddd"};
        expect(await verifyBuiltinTableSignature(forged, kp.signB64(TABLE), kp.pubB64)).toBe("failed");
        // …and so does editing one digest of the signed table.
        expect(
            await verifyBuiltinTableSignature({...TABLE, "mid-ext": "000"}, kp.signB64(TABLE), kp.pubB64)
        ).toBe("failed");
    });

    it("a signature from a DIFFERENT key → failed (the forged-table attack)", async () => {
        const signer = makeKeypair();
        const attacker = makeKeypair(); // rebuilt the bundle, re-signed
        // The out-of-band check pins the PUBLISHER's pubkey — the
        // attacker's own signature fails against it.
        expect(
            await verifyBuiltinTableSignature(TABLE, attacker.signB64(TABLE), signer.pubB64)
        ).toBe("failed");
    });

    it("a malformed pubkey / signature → failed (not a silent pass)", async () => {
        const kp = makeKeypair();
        expect(await verifyBuiltinTableSignature(TABLE, kp.signB64(TABLE), "not!base64!!")).toBe("failed");
        expect(await verifyBuiltinTableSignature(TABLE, "not!base64!!", kp.pubB64)).toBe("failed");
    });

    it("missing signature or pubkey → unconfigured (exactly today's behavior)", async () => {
        const kp = makeKeypair();
        expect(await verifyBuiltinTableSignature(TABLE, "", kp.pubB64)).toBe("unconfigured");
        expect(await verifyBuiltinTableSignature(TABLE, kp.signB64(TABLE), "")).toBe("unconfigured");
        expect(await verifyBuiltinTableSignature(TABLE, "", "")).toBe("unconfigured");
    });

    it("the committed table ships UNSIGNED — the default verdict is unconfigured", async () => {
        expect(BUILTIN_INTEGRITY_SIGNATURE).toBe("");
        expect(BUILTIN_INTEGRITY_PUBKEY).toBe("");
        expect(await verifyBuiltinTableSignature()).toBe("unconfigured");
    });
});

describe("verifyExtensionIntegrity's table-signature overlay (#93)", () => {
    it("a failed table signature marks EVERY builtin modified (fail-closed)", async () => {
        const builtin = listBuiltinExtensions()[0]!;
        const verdict = await verifyExtensionIntegrity(builtin, true, {tableStatus: "failed"});
        expect(verdict.kind).toBe("modified");
    });

    it("an ok signature keeps the per-entry behavior (matching → signed)", async () => {
        const builtin = listBuiltinExtensions()[0]!;
        const verdict = await verifyExtensionIntegrity(builtin, true, {tableStatus: "ok"});
        expect(verdict.kind).toBe("signed");
    });

    it("an ok signature still flags genuine per-entry drift", async () => {
        const builtin = listBuiltinExtensions()[0]!;
        const verdict = await verifyExtensionIntegrity(
            {...builtin, code: "tampered()"},
            true,
            {tableStatus: "ok"}
        );
        expect(verdict.kind).toBe("modified");
    });

    it("an unconfigured signature keeps today's behavior exactly", async () => {
        const builtin = listBuiltinExtensions()[0]!;
        const verdict = await verifyExtensionIntegrity(builtin, true, {tableStatus: "unconfigured"});
        expect(verdict.kind).toBe("signed");
    });

    it("the overlay touches builtins only (a user plugin is unaffected)", async () => {
        const plugin = {
            id: "test-ext",
            name: "Test",
            description: "A test manifest.",
            permissions: ["commands" as const],
            contributions: {},
            code: "console.log(1)",
        };
        const verdict = await verifyExtensionIntegrity(plugin as never, false, {tableStatus: "failed"});
        expect(verdict.kind).toBe("unsigned"); // no receipt → unsigned, not modified
    });
});

describe("end-to-end: a node:crypto-signed table through the real verifier", () => {
    it("a SPKI public key re-created from the DER bytes still verifies (out-of-band shape)", async () => {
        const kp = makeKeypair();
        // The release check reconstructs the key from the PUBLISHED
        // base64 SPKI — exactly what the verifier does internally.
        const pub = createPublicKey({key: Buffer.from(kp.pubB64, "base64"), format: "der", type: "spki"});
        const reB64 = pub.export({type: "spki", format: "der"}).toString("base64");
        expect(await verifyBuiltinTableSignature(TABLE, kp.signB64(TABLE), reB64)).toBe("ok");
    });
});
