import {describe, expect, it} from "vitest";
import {fitRect} from "@/lib/replay-webm";

/** fitRect tests — the WebM export's letterbox math (pure, browser-free
 *  part of the renderer). */

describe("fitRect", () => {
    it("centers a same-size frame exactly", () => {
        expect(fitRect(1280, 720, 1280, 720)).toEqual({x: 0, y: 0, w: 1280, h: 720});
    });

    it("letterboxes a wide frame into a tall box", () => {
        const r = fitRect(1600, 800, 800, 800);
        expect(r.w).toBe(800);
        expect(r.h).toBe(400);
        expect(r.x).toBe(0);
        expect(r.y).toBe(200);
    });

    it("letterboxes a tall frame into a wide box", () => {
        const r = fitRect(800, 1600, 800, 800);
        expect(r.w).toBe(400);
        expect(r.h).toBe(800);
        expect(r.x).toBe(200);
        expect(r.y).toBe(0);
    });

    it("never scales up", () => {
        const r = fitRect(400, 300, 1600, 900);
        expect(r.w).toBe(400);
        expect(r.h).toBe(300);
        expect(r.x).toBe(600);
        expect(r.y).toBe(300);
    });

    it("degenerates to zero on impossible inputs", () => {
        expect(fitRect(0, 100, 100, 100)).toEqual({x: 0, y: 0, w: 0, h: 0});
        expect(fitRect(100, 100, 0, 0)).toEqual({x: 0, y: 0, w: 0, h: 0});
    });
});
