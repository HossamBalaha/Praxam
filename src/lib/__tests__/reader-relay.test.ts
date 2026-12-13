import {describe, expect, it} from "vitest";
import {BuildReaderBootstrapDoc, READER_FRAME_CSP, READER_FRAME_CSP_TAG, READER_RELAY_SCRIPT} from "@/lib/reader-relay";
import {injectReaderCsp, injectReaderRelay} from "@/lib/reader-view-core";

/**
 * reader-relay — the contract of the ONE script the reader frame runs
 * (navigation relay + paint receiver) and of the bootstrap document the
 * client boots the frame from. The security-critical invariants:
 *
 * — the paint receiver only accepts messages from window.parent and
 *   only the exact {PraxamReader: "paint", …} envelope;
 * — the relay posts its acks to the parent (relay-ready/relay-done)
 *   and relays link clicks / form submits instead of navigating;
 * — the bootstrap the client builds and the CSP the server injects are
 *   byte-identical constants, so the streamed document and the frame
 *   it is painted into carry the SAME policy.
 */
describe("reader relay script", () => {
    it("carries the paint receiver with the parent-only source guard", () => {
        expect(READER_RELAY_SCRIPT).toContain("PraxamReader");
        expect(READER_RELAY_SCRIPT).toContain('data.PraxamReader !== "paint"');
        // Only the parent's messages reach the paint receiver.
        expect(READER_RELAY_SCRIPT).toContain("ev.source !== PARENT");
        // The four paint operations the client drives.
        expect(READER_RELAY_SCRIPT).toContain('data.Op === "begin"');
        expect(READER_RELAY_SCRIPT).toContain('data.Op === "chunk"');
        expect(READER_RELAY_SCRIPT).toContain('data.Op === "reset"');
        expect(READER_RELAY_SCRIPT).toContain('data.Op === "done"');
        // begin/reset open the document; done closes it and acks.
        expect(READER_RELAY_SCRIPT).toContain("document.open()");
        expect(READER_RELAY_SCRIPT).toContain("document.close()");
        expect(READER_RELAY_SCRIPT).toContain('PARENT.postMessage({PraxamReader: "relay-done"}, "*")');
        // The handshake the client waits for before streaming.
        expect(READER_RELAY_SCRIPT).toContain('PARENT.postMessage({PraxamReader: "relay-ready"}, "*")');
    });

    it("keeps the navigation relay: intercepted clicks/submits, never navigates", () => {
        expect(READER_RELAY_SCRIPT).toContain("praxam-reader-nav");
        expect(READER_RELAY_SCRIPT).toContain('document.addEventListener("click"');
        expect(READER_RELAY_SCRIPT).toContain('document.addEventListener("submit"');
        expect(READER_RELAY_SCRIPT).toContain("ev.preventDefault()");
        // A hash link never relays (in-page anchors stay in the frame).
        expect(READER_RELAY_SCRIPT).toContain('raw.charAt(0) === "#"');
    });

    it("is exactly one inline script element", () => {
        expect((READER_RELAY_SCRIPT.match(/<script\b/g) ?? []).length).toBe(1);
        expect((READER_RELAY_SCRIPT.match(/<\/script>/g) ?? []).length).toBe(1);
        // No remote loads inside the relay itself.
        expect(READER_RELAY_SCRIPT).not.toMatch(/https?:\/\//i);
    });
});

describe("reader frame bootstrap", () => {
    it("is a complete document carrying the shared CSP and the relay", () => {
        const doc = BuildReaderBootstrapDoc();
        expect(doc).toContain("<!DOCTYPE html>");
        expect(doc).toContain(READER_FRAME_CSP_TAG);
        expect(doc).toContain(READER_RELAY_SCRIPT);
        // The CSP tag precedes the relay so the policy is in force first.
        expect(doc.indexOf("Content-Security-Policy")).toBeLessThan(doc.indexOf("<script>"));
    });

    it("matches the policy and the relay the SERVER injects into every snapshot", () => {
        const bootstrap = BuildReaderBootstrapDoc();
        // The CSP text in the bootstrap is the same constant the route's
        // injectReaderCsp writes (route imports the same lib).
        const injected = injectReaderCsp("<html><head><title>t</title></head><body></body></html>");
        expect(injected).toContain(READER_FRAME_CSP_TAG);
        // The relay the server injects is the same script the bootstrap runs.
        const relayInjected = injectReaderRelay(injected);
        expect(relayInjected).toContain(READER_RELAY_SCRIPT);
        expect((bootstrap.match(/<script\b/g) ?? []).length).toBe((relayInjected.match(/<script\b/g) ?? []).length);
    });

    it("admits no origins: default-src 'none', one inline script, no form submission", () => {
        expect(READER_FRAME_CSP).toContain("default-src 'none'");
        // script-src lists ONLY 'unsafe-inline' (the relay itself) — no
        // origin, no scheme, no remote script can ever load.
        expect(READER_FRAME_CSP).toMatch(/script-src 'unsafe-inline';/);
        expect(READER_FRAME_CSP).toContain("form-action 'none'");
        expect(READER_FRAME_CSP).toContain("frame-ancestors 'none'");
    });
});
