import {describe, expect, it} from "vitest";
import {GTM_CONTAINER_ID, ShouldLoadAnalytics, ShouldRespectTrackingOptOut} from "@/components/broadcast-analytics";

describe("broadcast analytics gates", () => {
    it("loads only on http(s) origins", () => {
        expect(ShouldLoadAnalytics("http://localhost:3333")).toBe(true);
        expect(ShouldLoadAnalytics("https://hossambalaha.github.io")).toBe(true);
        expect(ShouldLoadAnalytics("file://")).toBe(false);
        expect(ShouldLoadAnalytics(null)).toBe(false);
        expect(ShouldLoadAnalytics("")).toBe(false);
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
