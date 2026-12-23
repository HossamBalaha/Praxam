/**
 * header-source-toggle.ts — the C/C++ header ↔ source pairing engine
 * behind the "Toggle Header / Source" command (the command palette's
 * navigate entry + the Ctrl/Cmd+Alt+O shortcut).
 *
 * Given the active file's name plus the project's file list, it finds
 * THE paired file on the other side of the header/source split:
 *   ── a source file (.c/.cc/.cpp/.cxx/.c++) pairs with the header of
 *      the same stem (.h, then .hh, then .hpp — first match wins);
 *   ── a header (.h/.hh/.hpp) pairs with the source of the same stem
 *      (.cpp, then .cc, then .c, then .cxx — first match wins);
 *   ── anything else returns null (the command reports "not a C/C++
 *      file" instead of guessing).
 *
 * Stems compare CASE-INSENSITIVELY (Foo.CPP ↔ foo.h is a legal pair on
 * case-insensitive filesystems, and Windows builds are common), and a
 * path-insensitive stem match is preferred but a path-SENSITIVE match
 * (same directory, or the same project-relative prefix) outranks a
 * same-stem file elsewhere in the tree. Everything here is PURE
 * string math — unit-tested in __tests__/header-source-toggle.test.ts.
 */

/** The source-file extensions the toggle recognizes (lowercase, with dot). */
const SOURCE_EXTS = [".cpp", ".cc", ".cxx", ".c++", ".c"];
/** The header extensions the toggle recognizes (lowercase, with dot). */
const HEADER_EXTS = [".h", ".hh", ".hpp"];
/** Preference order for the header partner of a source file. */
const HEADER_PREF = [".h", ".hh", ".hpp"];
/** Preference order for the source partner of a header. */
const SOURCE_PREF = [".cpp", ".cc", ".cxx", ".c++", ".c"];

/** The lowercase extension of a path ("" when none) — the last dot's tail. */
function ExtOf(name: string): string {
    const dot = name.lastIndexOf(".");
    return dot <= 0 ? "" : name.slice(dot).toLowerCase();
}

/** The stem of a file name — everything before the last dot. */
function StemOf(name: string): string {
    const dot = name.lastIndexOf(".");
    return dot <= 0 ? name : name.slice(0, dot);
}

/** The file name part of a path (after the last / or \). */
function BaseName(path: string): string {
    const slash = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
    return slash >= 0 ? path.slice(slash + 1) : path;
}

/** The directory part of a path (before the last / or \; "" at root). */
function DirOf(path: string): string {
    const slash = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
    return slash >= 0 ? path.slice(0, slash) : "";
}

export interface HeaderSourcePair {
    /** The file the command should open (the found partner). */
    partner: string;
    /** Which side the partner is on — shown in the toast. */
    kind: "header" | "source";
}

/**
 * Find the header/source partner of `activePath` inside `projectFiles`
 * (project-relative or absolute paths; matching is case-insensitive).
 * Returns null when the active file is neither a recognized header nor
 * a source file, or when no partner exists in the list. PURE.
 */
export function FindHeaderSourcePartner(activePath: string, projectFiles: readonly string[]): HeaderSourcePair | null {
    const activeName = BaseName(activePath);
    const activeExt = ExtOf(activeName);
    const activeStem = StemOf(activeName).toLowerCase();
    const activeDir = DirOf(activePath).toLowerCase();
    if (!activeExt || !activeStem) return null;
    const wantHeaders = SOURCE_EXTS.includes(activeExt);
    const wantSources = HEADER_EXTS.includes(activeExt);
    if (!wantHeaders && !wantSources) return null;
    const pref = wantHeaders ? HEADER_PREF : SOURCE_PREF;
    const partnerKind: "header" | "source" = wantHeaders ? "header" : "source";
    // Two passes: same-directory matches outrank anywhere-in-tree matches,
    // and within each pass the extension preference order decides.
    for (const pass of [0, 1] as const) {
        for (const ext of pref) {
            for (const candidate of projectFiles) {
                const candidateName = BaseName(candidate);
                if (ExtOf(candidateName) !== ext) continue;
                if (StemOf(candidateName).toLowerCase() !== activeStem) continue;
                // Skip the active file itself (a case-insensitive self-match).
                if (candidate.toLowerCase() === activePath.toLowerCase()) continue;
                const candidateDir = DirOf(candidate).toLowerCase();
                if (pass === 0 && candidateDir === activeDir) {
                    return {partner: candidate, kind: partnerKind};
                }
                if (pass === 1) {
                    return {partner: candidate, kind: partnerKind};
                }
            }
        }
    }
    // No partner among the recognized extensions — but the list may carry
    // a custom source/header extension the catalog above does not know.
    for (const candidate of projectFiles) {
        const candidateName = BaseName(candidate);
        const candidateExt = ExtOf(candidateName);
        if (!candidateExt || candidateExt === activeExt) continue;
        if (StemOf(candidateName).toLowerCase() !== activeStem) continue;
        const candidateIsHeader = candidateExt.length >= 2 && candidateExt.endsWith("h");
        if (wantHeaders && candidateIsHeader) return {partner: candidate, kind: "header"};
        if (wantSources && !candidateIsHeader) return {partner: candidate, kind: "source"};
    }
    return null;
}
