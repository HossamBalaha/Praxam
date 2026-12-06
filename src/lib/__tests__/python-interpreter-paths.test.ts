/**
 * python-interpreter-paths.test.ts — unit tests for the PURE parts of
 * src/lib/python-interpreter.ts.
 *
 * discoverEnvs/locateVenvAtPath spawn real interpreters, so they are
 * NOT unit-tested here; listVenvCandidateDirs is deliberately pure
 * (platform + homedir in, candidate list out — no filesystem, no
 * environment reads) so these tests pin the discovery DIRECTORY LIST
 * on BOTH platforms without depending on the host OS:
 *   - posix: the classic Linux/macOS venv homes (.venv,
 *     .virtualenvs, Envs, venvs, .venvs, pipenv, poetry), the conda
 *     env parks, pyenv, and the system-level parks (/opt, /srv)
 *   - win32: the Windows equivalents (AppData pipenv/poetry,
 *     ProgramData conda) with backslash separators produced even when
 *     the tests run on a Linux host
 *   - structure invariants: exactly one direct entry, every entry
 *     carries a non-empty dir/label and a known kind, and the list is
 *     deterministic across calls
 */
import {describe, expect, it} from "vitest";
import {listVenvCandidateDirs} from "@/lib/python-interpreter";

/** Map a candidate list to its bare dir strings for membership checks. */
function dirsOf(platform: NodeJS.Platform, homedir: string): string[] {
    return listVenvCandidateDirs(platform, homedir).map((c) => c.dir);
}

describe("listVenvCandidateDirs — posix (the Ubuntu detection complaint)", () => {
    const dirs = dirsOf("linux", "/home/tester");

    it("covers the classic single-venv and virtualenvwrapper homes", () => {
        expect(dirs).toContain("/home/tester/.venv");
        expect(dirs).toContain("/home/tester/.virtualenvs");
        expect(dirs).toContain("/home/tester/Envs");
        expect(dirs).toContain("/home/tester/venvs");
        expect(dirs).toContain("/home/tester/.venvs");
    });

    it("covers pipenv and poetry", () => {
        expect(dirs).toContain("/home/tester/.local/share/virtualenvs");
        expect(dirs).toContain("/home/tester/.cache/pypoetry/virtualenvs");
    });

    it("covers conda (CLI-less) and pyenv", () => {
        expect(dirs).toContain("/home/tester/.conda/envs");
        expect(dirs).toContain("/home/tester/miniconda3/envs");
        expect(dirs).toContain("/home/tester/anaconda3/envs");
        expect(dirs).toContain("/home/tester/.pyenv/versions");
        expect(dirs).toContain("/opt/conda/envs");
        // The /opt installer layouts the minimal desktop PATH never exposes
        // (the hardened Ubuntu detection round).
        expect(dirs).toContain("/opt/miniconda3/envs");
        expect(dirs).toContain("/opt/anaconda3/envs");
        expect(dirs).toContain("/opt/micromamba/envs");
    });

    it("covers micromamba's per-user envs root", () => {
        expect(dirs).toContain("/home/tester/.local/share/mamba/envs");
    });

    it("covers the system-level venv parks", () => {
        expect(dirs).toContain("/opt/venvs");
        expect(dirs).toContain("/srv/venvs");
    });

    it("treats ~/.venv as the only DIRECT family (a venv itself)", () => {
        const families = listVenvCandidateDirs("linux", "/home/tester");
        const direct = families.filter((f) => f.kind === "direct");
        expect(direct.map((f) => f.dir)).toEqual(["/home/tester/.venv"]);
        expect(direct[0].label).toBe("venv: ~/.venv");
        expect(direct[0].source).toBe("venv");
    });

    it("keeps macOS on the same posix list (no Mac-specific omissions)", () => {
        expect(dirsOf("darwin", "/Users/tester")).toContain("/Users/tester/.venv");
        expect(dirsOf("darwin", "/Users/tester")).toContain("/opt/conda/envs");
    });
});

describe("listVenvCandidateDirs — win32 equivalents", () => {
    const dirs = dirsOf("win32", "C:\\Users\\tester");

    it("covers the classic home venv families with backslash paths", () => {
        expect(dirs).toContain("C:\\Users\\tester\\.venv");
        expect(dirs).toContain("C:\\Users\\tester\\.virtualenvs");
        expect(dirs).toContain("C:\\Users\\tester\\Envs");
        expect(dirs).toContain("C:\\Users\\tester\\venvs");
        expect(dirs).toContain("C:\\Users\\tester\\.venvs");
        expect(dirs).toContain("C:\\Users\\tester\\.pyenv\\versions");
    });

    it("covers pipenv/poetry under AppData and conda under ProgramData", () => {
        expect(dirs).toContain("C:\\Users\\tester\\AppData\\Local\\virtualenvs");
        expect(dirs).toContain("C:\\Users\\tester\\AppData\\Local\\pypoetry\\Cache\\virtualenvs");
        expect(dirs).toContain("C:\\Users\\tester\\AppData\\Roaming\\pypoetry\\virtualenvs");
        expect(dirs).toContain("C:\\ProgramData\\miniconda3\\envs");
        expect(dirs).toContain("C:\\ProgramData\\anaconda3\\envs");
        expect(dirs).toContain("C:\\Users\\tester\\.conda\\envs");
        expect(dirs).toContain("C:\\Users\\tester\\miniconda3\\envs");
        expect(dirs).toContain("C:\\Users\\tester\\anaconda3\\envs");
    });

    it("never leaks posix-only parks into the Windows list", () => {
        expect(dirs).not.toContain("/opt/venvs");
        expect(dirs).not.toContain("/srv/venvs");
        expect(dirs.some((d) => d.startsWith("/"))).toBe(false);
    });
});

describe("listVenvCandidateDirs — structure invariants", () => {
    it("gives every entry a non-empty dir, label and a known shape", () => {
        for (const platform of ["linux", "darwin", "win32"] as const) {
            for (const candidate of listVenvCandidateDirs(platform, "/home/tester")) {
                expect(candidate.dir.length).toBeGreaterThan(1);
                expect(candidate.label.length).toBeGreaterThan(0);
                expect(["venv", "conda", "pyenv"]).toContain(candidate.source);
                expect(["direct", "nested"]).toContain(candidate.kind);
            }
        }
    });

    it("marks every family except the home .venv as nested", () => {
        const families = listVenvCandidateDirs("linux", "/home/tester");
        expect(families.filter((f) => f.kind === "nested").length).toBe(
            families.length - 1
        );
    });

    it("is deterministic across calls", () => {
        const first = listVenvCandidateDirs("linux", "/home/tester");
        const second = listVenvCandidateDirs("linux", "/home/tester");
        expect(second).toEqual(first);
    });
});
