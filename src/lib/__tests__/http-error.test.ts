/**
 * http-error.test.ts — unit tests for the human-readable HTTP error
 * message extraction (src/lib/http-error.ts).
 */
import {describe, expect, it} from "vitest";
import {messageOfHttpError} from "@/lib/http-error";

describe("messageOfHttpError", () => {
    it("extracts the JSON error field", () => {
        expect(messageOfHttpError(413, '{"error":"Request body too large."}')).toBe("Request body too large.");
    });

    it("extracts the JSON message field when error is absent", () => {
        expect(messageOfHttpError(500, '{"message":"boom"}')).toBe("boom");
    });

    it("falls back to HTTP {status} for an empty body", () => {
        expect(messageOfHttpError(502, "")).toBe("HTTP 502");
    });

    it("falls back to HTTP {status} for an HTML error page", () => {
        const html = "<!doctype html><html><body><h1>500</h1></body></html>";
        expect(messageOfHttpError(500, html)).toBe("HTTP 500");
    });

    it("keeps a SHORT plain-text body verbatim", () => {
        expect(messageOfHttpError(418, "teapot")).toBe("teapot");
    });

    it("truncates an over-long plain-text body", () => {
        const long = "x".repeat(500);
        const out = messageOfHttpError(400, long);
        expect(out.length).toBeLessThanOrEqual(301);
        expect(out.endsWith("…")).toBe(true);
    });

    it("never leaks raw JSON braces when the field is a non-string", () => {
        // {"error":{"code":7}} — the old code showed the whole object.
        expect(messageOfHttpError(400, '{"error":{"code":7}}')).toBe("HTTP 400");
    });
});
