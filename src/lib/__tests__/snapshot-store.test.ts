/**
 * snapshot-store.test.ts — unit tests for the server-side snapshot
 * store's PURE halves (the SHORT-LINK layer of the Publish Snapshot
 * flow):
 *
 *   • isValidSnapshotCode — the /s/<code> shape (exactly 8 chars of
 *     the unambiguous base62 alphabet; anything else is refused so
 *     the route can never be tricked into a path-shaped "code");
 *   • validateSnapshotPayload — the server-side re-validation of a
 *     stored payload: the plain form must parse as a real snapshot
 *     document, the compressed form must inflate + parse, and
 *     garbage/oversize payloads are refused (a stored snapshot can
 *     never redirect the /s/ route into a boot-time parse error).
 *
 * The fs-backed save/load halves are integration surfaces (they write
 * ~/.praxam/snapshots) and stay behind the /api/snapshots route; the
 * validation contract is what the route's correctness rests on, so it
 * is what this suite pins.
 */
import {describe, expect, it} from "vitest";
import zlib from "node:zlib";
import {encodeSnapshot} from "@/lib/snapshot-link";
import {isValidSnapshotCode, MAX_PAYLOAD_CHARS, validateSnapshotPayload} from "@/lib/snapshot-store";

/** Encode a tiny workspace through the REAL codec (plain base64 form). */
function plainPayloadOf(files: Array<{path: string; content: string}>): string {
    const hash = encodeSnapshot(files, "test");
    if (typeof hash !== "string") throw new Error("encodeSnapshot refused a tiny workspace");
    return hash.slice("#praxam=".length);
}

describe("isValidSnapshotCode (the /s/<code> shape)", () => {
    it("accepts exactly 8 chars of the unambiguous alphabet.", () => {
        expect(isValidSnapshotCode("abcdefgh")).toBe(true);
        expect(isValidSnapshotCode("ab3xY9kQ")).toBe(true);
    });

    it("refuses wrong lengths.", () => {
        expect(isValidSnapshotCode("")).toBe(false);
        expect(isValidSnapshotCode("abcdefg")).toBe(false);
        expect(isValidSnapshotCode("abcdefghi")).toBe(false);
    });

    it("refuses ambiguous and path-shaped characters (no O/0/1/l/I, no slashes/dots).", () => {
        expect(isValidSnapshotCode("abcd0fgh")).toBe(false); // 0
        expect(isValidSnapshotCode("abcOefgh")).toBe(false); // O
        expect(isValidSnapshotCode("abcd1fgh")).toBe(false); // 1
        expect(isValidSnapshotCode("abcIefgh")).toBe(false); // I
        expect(isValidSnapshotCode("abc/defg")).toBe(false); // slash
        expect(isValidSnapshotCode("a.cdefgh")).toBe(false); // dot
        expect(isValidSnapshotCode("a cdefgh")).toBe(false); // space
    });
});

describe("validateSnapshotPayload (the store's re-validation)", () => {
    it("accepts a real plain-base64 payload and returns it verbatim.", () => {
        const payload = plainPayloadOf([{path: "main.py", content: "print('hello')\n"}]);
        expect(validateSnapshotPayload(payload)).toBe(payload);
    });

    it("refuses garbage (not base64, not a snapshot document).", () => {
        expect(validateSnapshotPayload("not base64 at all!!!")).toBeNull();
        expect(validateSnapshotPayload("!!")).toBeNull();
    });

    it("refuses empty and oversized payloads.", () => {
        expect(validateSnapshotPayload("")).toBeNull();
        expect(validateSnapshotPayload("A".repeat(MAX_PAYLOAD_CHARS + 1))).toBeNull();
    });

    it("refuses valid base64 that is not a snapshot document.", () => {
        // base64 of "hello world" — decodes fine, parses as no snapshot.
        expect(validateSnapshotPayload(Buffer.from("hello world").toString("base64"))).toBeNull();
    });

    it("refuses a compressed-marked body that does not inflate to a snapshot.", () => {
        // "C" + base64 of raw-deflated garbage is not a snapshot JSON.
        const deflated = zlib.deflateRawSync(Buffer.from("garbage")).toString("base64");
        expect(validateSnapshotPayload(`C${deflated}`)).toBeNull();
    });

    it("accepts a real compressed (C-marked) payload.", () => {
        const json = JSON.stringify(
            (JSON.parse(
                Buffer.from(plainPayloadOf([{path: "a.py", content: "x = 1\n"}]), "base64").toString()
            ) as object)
        );
        const deflated = zlib.deflateRawSync(Buffer.from(json)).toString("base64");
        expect(validateSnapshotPayload(`C${deflated}`)).toBe(`C${deflated}`);
    });
});
