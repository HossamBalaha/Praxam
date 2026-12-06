/**
 * presentable-origin.test.ts — unit tests for the wildcard-bind
 * origin sanitizer (the minted-link half of the short-link redirect
 * fix).
 *
 * The bug: the standalone server binds HOSTNAME || "0.0.0.0" and
 * prints "Network: http://0.0.0.0:3000"; a user who opens that line
 * browses the IDE at a wildcard bind address, and every link minted
 * from window.location.origin then carries a destination no browser
 * can connect to (Windows refuses 0.0.0.0 outright). The sanitizer
 * maps ONLY the wildcard bind hosts to localhost — every real
 * hostname (LAN IPs, tunnel domains) must pass through untouched, or
 * LAN collaboration invites would break.
 */
import {describe, expect, it} from "vitest";
import {presentableOrigin} from "@/lib/presentable-origin";

describe("presentableOrigin (the wildcard-bind sanitizer)", () => {
    it("rewrites the wildcard bind hosts to localhost, keeping scheme and port.", () => {
        expect(presentableOrigin("http://0.0.0.0:3000")).toBe("http://localhost:3000");
        expect(presentableOrigin("http://0.0.0.0:3333")).toBe("http://localhost:3333");
        expect(presentableOrigin("https://0.0.0.0")).toBe("https://localhost");
        expect(presentableOrigin("http://[::]:3333")).toBe("http://localhost:3333");
        expect(presentableOrigin("https://[::]:8080")).toBe("https://localhost:8080");
    });

    it("passes every REAL host through untouched (LAN invites must keep pointing at the host's machine).", () => {
        expect(presentableOrigin("http://localhost:3333")).toBe("http://localhost:3333");
        expect(presentableOrigin("http://127.0.0.1:3333")).toBe("http://127.0.0.1:3333");
        expect(presentableOrigin("http://192.168.1.5:3333")).toBe("http://192.168.1.5:3333");
        expect(presentableOrigin("http://10.0.0.7:8080")).toBe("http://10.0.0.7:8080");
        expect(presentableOrigin("https://praxam.example.com")).toBe("https://praxam.example.com");
        expect(presentableOrigin("http://[::1]:3333")).toBe("http://[::1]:3333");
    });

    it("tolerates a full URL (only the hostname is rewritten) and garbage input (returned unchanged).", () => {
        expect(presentableOrigin("http://0.0.0.0:3000/ide#praxam=x")).toBe("http://localhost:3000/ide#praxam=x");
        expect(presentableOrigin("")).toBe("");
        expect(presentableOrigin("not a url")).toBe("not a url");
    });
});
