#!/usr/bin/env node
/**
 * gen-extension-integrity.mjs - regenerates
 * src/lib/extension-integrity-table.ts (the baked SHA-256 table over
 * the BUILT-IN extension manifests).
 *
 * Run after any change to a builtin manifest (a new extension, an
 * edited one): node scripts/gen-extension-integrity.mjs
 * (or: bun run gen:integrity). The table is committed; the panel
 * flags drift between it and the live registry (see
 * lib/extension-integrity.ts).
 *
 * ── OPTIONAL Ed25519 TABLE SIGNING (#93) ──────────────────────────
 * The bare table is self-referential: an attacker who rebuilds the
 * whole bundle regenerates it too. When PRAXAM_INTEGRITY_SIGNING_KEY
 * is set, this script additionally signs the table's CANONICAL JSON
 * (key-sorted, JSON.stringify — see canonicalTableJson, which MUST
 * match lib/extension-integrity.ts byte-for-byte) with node:crypto
 * Ed25519 and emits:
 *
 *   export const BUILTIN_INTEGRITY_SIGNATURE: string  // base64 sig
 *   export const BUILTIN_INTEGRITY_PUBKEY: string     // base64 SPKI
 *
 * The key accepts either form:
 *   • a PEM private key ("-----BEGIN … PRIVATE KEY-----…")
 *   • a raw base64-encoded 32-byte Ed25519 seed
 *
 * RELEASE FLOW: the release pipeline sets the signing key (a secret —
 * NEVER commit it); the PUBLIC key is baked into the generated file
 * and ships with the bundle. Out-of-band verification (release
 * checks, a paranoid user) overrides the baked pubkey via
 * PRAXAM_INTEGRITY_PUBKEY (base64 SPKI) and compares the result
 * against the publisher's PUBLISHED key — that is the step a
 * rebuild-the-bundle attacker cannot forge, because they never hold
 * the signing key. When the env var is UNSET the exports are emitted
 * as empty strings and lib/extension-integrity.ts behaves exactly as
 * it did before signing existed ("unconfigured").
 */
import {readFile, writeFile} from "node:fs/promises";
import {createPrivateKey, createPublicKey, sign} from "node:crypto";

async function loadBuiltins() {
    const src = await readFile(new URL("../src/lib/extensions-registry.ts", import.meta.url), "utf8");
    const marker = "const BUILTIN_EXTENSIONS: ExtensionManifest[] = ";
    const start = src.indexOf(marker);
    if (start < 0) throw new Error("BUILTIN_EXTENSIONS marker not found");
    let i = start + marker.length;
    let depth = 0;
    for (; i < src.length; i++) {
        const ch = src[i];
        if (ch === "[") depth++;
        if (ch === "]") {
            depth--;
            if (depth === 0) break;
        }
    }
    const arrayText = src.slice(start + marker.length, i + 1);
    // Plain-data evaluation of repo-controlled source (not user input).
    return new Function("return " + arrayText)();
}

// stableStringify — MUST match lib/extension-integrity.ts byte-for-byte
// (key-sorted canonical JSON) so the generated table matches the TS digest.
function stableStringify(value) {
    if (Array.isArray(value)) return "[" + value.map((v) => stableStringify(v)).join(",") + "]";
    if (value && typeof value === "object") {
        const entries = Object.entries(value)
            .filter(([, v]) => v !== undefined)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
        return "{" + entries.map(([k, v]) => JSON.stringify(k) + ":" + stableStringify(v)).join(",") + "}";
    }
    return JSON.stringify(value);
}

async function digest(m) {
    const record = {
        id: m.id,
        name: m.name,
        description: m.description,
        author: typeof m.author === "string" ? m.author : null,
        permissions: [...(m.permissions ?? [])].sort(),
        contributions: stableStringify(m.contributions ?? {}),
        code: m.code,
    };
    const bytes = new TextEncoder().encode(JSON.stringify(record));
    const buf = await globalThis.crypto.subtle.digest("SHA-256", bytes);
    return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

// canonicalTableJson — MUST match lib/extension-integrity.ts
// byte-for-byte: the SIGNED projection of the table is plain
// JSON.stringify over a KEY-SORTED copy, so neither the manifest
// array order nor the emitted file's key layout can change what was
// signed.
function canonicalTableJson(table) {
    const sorted = {};
    for (const key of Object.keys(table).sort()) sorted[key] = table[key];
    return JSON.stringify(sorted);
}

/** Accept a PEM private key or a raw base64 32-byte Ed25519 seed. */
function loadSigningKey(raw) {
    if (raw.includes("-----BEGIN")) return createPrivateKey(raw);
    const seed = Buffer.from(raw.trim(), "base64");
    if (seed.length !== 32) {
        throw new Error(
            "PRAXAM_INTEGRITY_SIGNING_KEY must be a PEM private key or a base64 32-byte Ed25519 seed " +
                `(got ${seed.length} bytes after base64-decoding)`
        );
    }
    // Raw seed → PKCS#8 DER wrap (the fixed 16-byte Ed25519 prefix +
    // the 32-byte seed — the standard "seed only" private-key form;
    // node's JWK import rejects an OKP key without the public `x`).
    const pkcs8 = Buffer.concat([Buffer.from("302e020100300506032b657004220420", "hex"), seed]);
    return createPrivateKey({key: pkcs8, format: "der", type: "pkcs8"});
}

const builtins = await loadBuiltins();
const table = {};
for (const m of builtins) table[m.id] = await digest(m);

const signingKeyRaw = process.env.PRAXAM_INTEGRITY_SIGNING_KEY?.trim();
let signatureB64 = "";
let pubkeyB64 = "";
if (signingKeyRaw) {
    const privateKey = loadSigningKey(signingKeyRaw);
    const signature = sign(null, Buffer.from(canonicalTableJson(table), "utf8"), privateKey); // Ed25519
    signatureB64 = signature.toString("base64");
    pubkeyB64 = createPublicKey(privateKey).export({type: "spki", format: "der"}).toString("base64");
}

const out = [
    "/**",
    " * extension-integrity-table.ts - GENERATED by",
    " * scripts/gen-extension-integrity.mjs. DO NOT EDIT BY HAND.",
    " * Regenerate: node scripts/gen-extension-integrity.mjs",
    " * Generated at: " + new Date().toISOString(),
    " * Builtins covered: " + Object.keys(table).length,
    " *",
    " * OPTIONAL Ed25519 table signature (#93). When the generator ran",
    " * with PRAXAM_INTEGRITY_SIGNING_KEY set, BUILTIN_INTEGRITY_SIGNATURE",
    " * carries the base64 Ed25519 signature over the table's canonical",
    " * JSON (key-sorted, JSON.stringify — see canonicalTableJson in the",
    " * generator and lib/extension-integrity.ts) and BUILTIN_INTEGRITY_PUBKEY",
    " * the base64 SPKI public key that verifies it. Empty strings mean the",
    " * table is UNSIGNED: verification reports \"unconfigured\" and the",
    " * panel behaves exactly as before signing existed.",
    " *",
    " * RELEASE FLOW: the release pipeline sets the signing key (a secret —",
    " * never commit it); the PUBLIC key above is baked into the bundle.",
    " * Out-of-band verification overrides it via PRAXAM_INTEGRITY_PUBKEY",
    " * and compares against the publisher's PUBLISHED key — the one step a",
    " * rebuild-the-bundle attacker cannot forge without the signing key.",
    " */",
    "export const BUILTIN_INTEGRITY_TABLE: Record<string, string> = " + JSON.stringify(table, null, 4) + ";",
    "",
    "/** Base64 Ed25519 signature over the canonical JSON of the table",
    " *  above — empty when generated without PRAXAM_INTEGRITY_SIGNING_KEY. */",
    "export const BUILTIN_INTEGRITY_SIGNATURE: string = " + JSON.stringify(signatureB64) + ";",
    "",
    "/** Base64 SPKI public key matching BUILTIN_INTEGRITY_SIGNATURE —",
    " *  empty when generated without a signing key. */",
    "export const BUILTIN_INTEGRITY_PUBKEY: string = " + JSON.stringify(pubkeyB64) + ";",
    "",
].join("\n");

await writeFile(new URL("../src/lib/extension-integrity-table.ts", import.meta.url), out, "utf8");
console.log(
    "extension-integrity-table.ts regenerated (" + Object.keys(table).length + " builtins, " +
        (signatureB64 ? "SIGNED (Ed25519)" : "unsigned — set PRAXAM_INTEGRITY_SIGNING_KEY to sign") + ")"
);
