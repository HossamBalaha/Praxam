import {describe, expect, it} from "vitest";
import {GTM_CONTAINER_ID, ShouldLoadAnalytics, ShouldRespectTrackingOptOut} from "@/components/broadcast-analytics";

describe("broadcast analytics gates", () => {
    it("loads only on public http(s) named hosts — never an IDE run", () => {
        // The public surfaces (the Pages site, a custom domain).
        expect(ShouldLoadAnalytics("https://hossambalaha.github.io")).toBe(true);
        expect(ShouldLoadAnalytics("https://praxam.example.com")).toBe(true);
        // The IDE's own runs — dev, the packaged desktop's embedded
        // server, LAN/VPS self-hosts — are never measured.
        expect(ShouldLoadAnalytics("http://localhost:3333")).toBe(false);
        expect(ShouldLoadAnalytics("http://127.0.0.1:3333")).toBe(false);
        expect(ShouldLoadAnalytics("http://192.168.1.20:3333")).toBe(false);
        expect(ShouldLoadAnalytics("http://10.0.0.5:3333")).toBe(false);
        expect(ShouldLoadAnalytics("http://203.0.113.10:3333")).toBe(false);
        expect(ShouldLoadAnalytics("http://[::1]:3333")).toBe(false);
        // Non-web and absent origins never fetch.
        expect(ShouldLoadAnalytics("file://")).toBe(false);
        expect(ShouldLoadAnalytics(null)).toBe(false);
        expect(ShouldLoadAnalytics("")).toBe(false);
        expect(ShouldLoadAnalytics("not a url")).toBe(false);
    });

    it("honors the Do-Not-Track flag in both of its spellings", () => {
        expect(ShouldRespectTrackingOptOut("1", undefined)).toBe(true);
        expect(ShouldRespectTrackingOptOut("yes", undefined)).toBe(true);
        expect(ShouldRespectTrackingOptOut("0", undefined)).toBe(false);
        expect(ShouldRespectTrackingOptOut(null, undefined)).toBe(false);
        expect(ShouldRespectTrackingOptOut("unspecified", undefined)).toBe(false);
    });

    it("honors the Global Privacy Control signal", () => {
        expect(ShouldRespectTrackingOptOut(null, true)).toBe(true);
        expect(ShouldRespectTrackingOptOut("0", true)).toBe(true);
        expect(ShouldRespectTrackingOptOut(null, false)).toBe(false);
    });

    it("trims whitespace around the DNT value before matching", () => {
        expect(ShouldRespectTrackingOptOut(" 1 ", undefined)).toBe(true);
        expect(ShouldRespectTrackingOptOut(" 0 ", undefined)).toBe(false);
    });

    it("carries the one disclosed container id", () => {
        expect(GTM_CONTAINER_ID).toBe("GTM-N3HPSS2S");
    });
});
