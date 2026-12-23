/**
 * header-source-toggle.test.ts — the pure pairing engine behind the
 * "Toggle Header / Source" command: source ↔ header of the same stem,
 * case-insensitively, same-directory matches outranking tree-wide ones.
 */
import {describe, expect, it} from "vitest";
import {FindHeaderSourcePartner} from "@/lib/header-source-toggle";

describe("FindHeaderSourcePartner", () => {
    it("pairs a .cpp with its same-directory .h header", () => {
        const files = ["src/core/Engine.cpp", "src/core/Engine.h", "src/core/other.h"];
        expect(FindHeaderSourcePartner("src/core/Engine.cpp", files)).toEqual({partner: "src/core/Engine.h", kind: "header"});
    });

    it("pairs a .h with its .cpp source when no same-dir source exists", () => {
        const files = ["include/Engine.h", "src/Engine.cpp"];
        expect(FindHeaderSourcePartner("include/Engine.h", files)).toEqual({partner: "src/Engine.cpp", kind: "source"});
    });

    it("prefers the .hh over the .hpp when both exist", () => {
        const files = ["a.hpp", "a.hh"];
        expect(FindHeaderSourcePartner("a.cc", files)?.partner).toBe("a.hh");
    });

    it("matches case-insensitively (Windows-style stems)", () => {
        const files = ["Kernel/Driver.CPP", "Kernel/driver.h"];
        expect(FindHeaderSourcePartner("Kernel/driver.h", files)?.partner).toBe("Kernel/Driver.CPP");
    });

    it("returns null for a non-C/C++ file", () => {
        expect(FindHeaderSourcePartner("main.py", ["main.py", "main.h"])).toBeNull();
    });

    it("returns null when no partner exists in the project", () => {
        expect(FindHeaderSourcePartner("src/util.cpp", ["src/util.cpp", "src/other.h"])).toBeNull();
    });

    it("never pairs the active file with itself", () => {
        expect(FindHeaderSourcePartner("Engine.h", ["Engine.h"])).toBeNull();
    });

    it("same-directory matches outrank anywhere-in-tree matches", () => {
        const files = ["lib/a.cc", "lib/a.h", "share/a.h"];
        expect(FindHeaderSourcePartner("lib/a.cc", files)?.partner).toBe("lib/a.h");
    });
});
