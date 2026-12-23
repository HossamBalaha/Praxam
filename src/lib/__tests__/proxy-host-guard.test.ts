/**
 * proxy-host-guard.test.ts — the SSRF classifiers of the /api/http-proxy
 * relay: loopback/private/link-local/metadata literals are private, and
 * the named-localhost families are caught before any resolution runs.
 */
import {describe, expect, it} from "vitest";
import {IsPrivateHostLiteral, IsPrivateIpv4, IsPrivateIpv6} from "@/lib/proxy-host-guard";

describe("IsPrivateIpv4", () => {
    it("blocks the loopback, private, link-local and CGNAT ranges", () => {
        expect(IsPrivateIpv4("127.0.0.1")).toBe(true);
        expect(IsPrivateIpv4("10.1.2.3")).toBe(true);
        expect(IsPrivateIpv4("172.16.0.1")).toBe(true);
        expect(IsPrivateIpv4("172.31.255.255")).toBe(true);
        expect(IsPrivateIpv4("192.168.1.1")).toBe(true);
        expect(IsPrivateIpv4("169.254.169.254")).toBe(true);
        expect(IsPrivateIpv4("0.0.0.0")).toBe(true);
        expect(IsPrivateIpv4("100.64.12.9")).toBe(true);
    });

    it("allows public addresses", () => {
        expect(IsPrivateIpv4("8.8.8.8")).toBe(false);
        expect(IsPrivateIpv4("172.32.0.1")).toBe(false);
        expect(IsPrivateIpv4("172.15.255.255")).toBe(false);
        expect(IsPrivateIpv4("1.1.1.1")).toBe(false);
    });

    it("rejects malformed literals as non-private (the resolver layer guards syntax)", () => {
        expect(IsPrivateIpv4("999.1.1.1")).toBe(false);
        expect(IsPrivateIpv4("not-an-ip")).toBe(false);
    });
});

describe("IsPrivateIpv6", () => {
    it("blocks loopback, unique-local, link-local and IPv4-mapped", () => {
        expect(IsPrivateIpv6("::1")).toBe(true);
        expect(IsPrivateIpv6("fd00::1234")).toBe(true);
        expect(IsPrivateIpv6("fe80::1%eth0")).toBe(true);
        expect(IsPrivateIpv6("::ffff:127.0.0.1")).toBe(true);
        expect(IsPrivateIpv6("::ffff:192.168.0.10")).toBe(true);
    });

    it("allows public IPv6", () => {
        expect(IsPrivateIpv6("2606:4700:4700::1111")).toBe(false);
        expect(IsPrivateIpv6("2001:db8::1")).toBe(false);
    });
});

describe("IsPrivateHostLiteral", () => {
    it("classifies literals and the loopback/metadata names", () => {
        expect(IsPrivateHostLiteral("localhost")).toBe(true);
        expect(IsPrivateHostLiteral("LOCALHOST")).toBe(true);
        expect(IsPrivateHostLiteral("my-machine.local")).toBe(true);
        expect(IsPrivateHostLiteral("metadata.google.internal")).toBe(true);
        expect(IsPrivateHostLiteral("[::1]")).toBe(true);
        expect(IsPrivateHostLiteral("192.168.1.50")).toBe(true);
    });

    it("leaves ordinary public hostnames to the resolver layer", () => {
        expect(IsPrivateHostLiteral("api.github.com")).toBe(false);
        expect(IsPrivateHostLiteral("example.com")).toBe(false);
    });
});
