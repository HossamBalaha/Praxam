/**
 * extension-integrity.test.ts — unit tests for the signed-metadata
 * layer (src/lib/extension-integrity.ts) + the shipped table.
 *
 * node >= 18 provides globalThis.crypto.subtle (vitest runs there).
 */
import {describe, expect, it} from "vitest";
import {
    canonicalExtensionRecord,
    extensionIntegrityDigest,
    INTEGRITY_BADGE_EXPLANATION,
    INTEGRITY_BADGE_GLYPH,
    type IntegrityBadgeKind,
    verifyExtensionIntegrity,
    verificationReceiptOutcome,
    withInstallReceipt,
} from "@/lib/extension-integrity";
import {BUILTIN_INTEGRITY_TABLE} from "@/lib/extension-integrity-table";
import {listBuiltinExtensions} from "@/lib/extensions-registry";

const base = {
    id: "test-ext",
    name: "Test",
    description: "A test manifest.",
    permissions: ["commands" as const],
    contributions: {commands: [{id: "test-ext.hi", title: "Hi"}]},
    code: "console.log(1)",
};

describe("canonicalExtensionRecord", () => {
    it("is deterministic across key order and permissions order", () => {
        const a = canonicalExtensionRecord(base as never);
        const b = canonicalExtensionRecord({
            ...base,
            permissions: ["commands" as const], // same set
            contributions: {commands: [{title: "Hi", id: "test-ext.hi"}]}, // key order swapped
        } as never);
        expect(a).toEqual(b);
    });
    it("sorts permissions so set order never changes the record", () => {
        const a = canonicalExtensionRecord({...base, permissions: ["commands", "notify"] as never} as never);
        const b = canonicalExtensionRecord({...base, permissions: ["notify", "commands"] as never} as never);
        expect(a.permissions).toEqual(b.permissions);
    });
});

describe("extensionIntegrityDigest", () => {
    it("produces a stable 64-hex sha256", async () => {
        const d1 = await extensionIntegrityDigest(base as never);
        const d2 = await extensionIntegrityDigest(base as never);
        expect(d1).toBe(d2);
        expect(d1).toMatch(/^[0-9a-f]{64}$/);
    });
    it("changes when the code changes (tamper evidence)", async () => {
        const d1 = await extensionIntegrityDigest(base as never);
        const d2 = await extensionIntegrityDigest({...base, code: "console.log(2)"} as never);
        expect(d1).not.toBe(d2);
    });
});

describe("verifyExtensionIntegrity", () => {
    it("flags a drifted builtin as modified", async () => {
        const verdict = await verifyExtensionIntegrity({...base, id: "word-count", code: "tampered"}, true);
        expect(verdict.kind).toBe("modified");
    });
    it("recognizes a valid receipt on a user plugin", async () => {
        const withReceipt = await withInstallReceipt(base as never);
        expect(typeof withReceipt.integrity).toBe("string");
        const verdict = await verifyExtensionIntegrity(withReceipt, false);
        expect(verdict.kind).toBe("receipt");
    });
    it("reports unsigned for a plugin without a receipt", async () => {
        const verdict = await verifyExtensionIntegrity(base as never, false);
        expect(verdict.kind).toBe("unsigned");
    });
});

describe("shipped table vs live registry", () => {
    it("every live builtin verifies as signed (no drift)", async () => {
        for (const b of listBuiltinExtensions()) {
            const verdict = await verifyExtensionIntegrity(b, true);
            expect(verdict.kind).toBe("signed");
        }
    });
    it("the table covers every builtin id", () => {
        for (const b of listBuiltinExtensions()) {
            expect(BUILTIN_INTEGRITY_TABLE[b.id]).toBeTruthy();
        }
    });
});

describe("verificationReceiptOutcome (receipt-history mapping, #55)", () => {
    it("maps a signed builtin to verified with the live digest", async () => {
        const builtin = listBuiltinExtensions()[0]!;
        const verdict = await verifyExtensionIntegrity(builtin, true);
        const outcome = verificationReceiptOutcome(verdict, builtin.integrity);
        expect(outcome.verdict).toBe("verified");
        if (verdict.kind === "signed") expect(outcome.digest).toBe(verdict.digest);
        expect(outcome.note).toContain("shipped table");
    });
    it("maps a drifted builtin to modified", async () => {
        const verdict = await verifyExtensionIntegrity({...base, id: "word-count", code: "tampered"}, true);
        const outcome = verificationReceiptOutcome(verdict, undefined);
        expect(outcome.verdict).toBe("modified");
        expect(outcome.note).toContain("shipped table");
    });
    it("maps a matching install receipt to verified, a drifted one to modified", async () => {
        const withReceipt = await withInstallReceipt(base as never);
        const ok = verificationReceiptOutcome(
            await verifyExtensionIntegrity(withReceipt, false),
            withReceipt.integrity
        );
        expect(ok.verdict).toBe("verified");
        expect(ok.note).toContain("install receipt");
        const stale = "0".repeat(64);
        const drifted = verificationReceiptOutcome(
            await verifyExtensionIntegrity({...base, integrity: stale} as never, false),
            stale
        );
        expect(drifted.verdict).toBe("modified");
        expect(drifted.note).toContain("install receipt");
    });
    it("maps unsigned to unsigned with an empty digest", async () => {
        const verdict = await verifyExtensionIntegrity(base as never, false);
        const outcome = verificationReceiptOutcome(verdict, undefined);
        expect(outcome.verdict).toBe("unsigned");
        expect(outcome.digest).toBe("");
    });
});

describe("integrity badge records (#56)", () => {
    it("explains every badge kind with distinct, non-empty strings", () => {
        const kinds: IntegrityBadgeKind[] = ["signed", "modified", "receipt", "unsigned"];
        for (const kind of kinds) {
            expect(INTEGRITY_BADGE_EXPLANATION[kind].length).toBeGreaterThan(10);
        }
        expect(new Set(Object.values(INTEGRITY_BADGE_EXPLANATION)).size).toBe(4);
    });
    it("gives every badge kind its glyph", () => {
        expect(INTEGRITY_BADGE_GLYPH).toEqual({signed: "✓", modified: "✗", receipt: "◆", unsigned: "—"});
    });
});
