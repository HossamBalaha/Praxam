import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";

/**
 * run-journal tests — the structured run metadata journal: parse
 * hygiene (torn lines drop, never throw), append/round-trip, the
 * bounded trim, and the best-effort contract (a broken filesystem
 * never surfaces to a run's finalize).
 *
 * The scripts root is mocked to a fresh temp dir per test (the journal
 * path derives from it — vi.mock is hoisted, so the root lives in a
 * mutable the factory reads at CALL time).
 */
let tmpRoot = "";
vi.mock("@/lib/scripts", () => ({
    getScriptsRoot: () => tmpRoot,
    restoreActiveProjectRoot: async () => undefined,
}));

import {
    appendRunJournal,
    MAX_JOURNAL_LINES,
    parseRunJournalLine,
    readRunJournal,
    runJournalPath,
    TRIM_HYSTERESIS,
    type RunJournalEntry,
} from "@/lib/run-journal";

/** One well-formed entry for round-trips. */
const entry = (i: number): Omit<RunJournalEntry, "AppVersion"> => ({
    At: 1_700_000_000_000 + i,
    Kind: "run",
    File: `Demo/file${i}.py`,
    Language: "python",
    Ok: i % 2 === 0,
    ExitCode: i % 2 === 0 ? 0 : 1,
    DurationMs: 100 + i,
    TimedOut: false,
    Stopped: false,
    StdoutBytes: 10 * i,
    StderrBytes: i,
    Figures: 0,
});

beforeEach(async () => {
    tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), "praxam-journal-"));
});

afterEach(async () => {
    await fs.rm(tmpRoot, {recursive: true, force: true});
});

describe("parseRunJournalLine", () => {
    it("parses a well-formed line", () => {
        const line = JSON.stringify({...entry(1), AppVersion: "0.4.0"});
        const parsed = parseRunJournalLine(line);
        expect(parsed).not.toBeNull();
        expect(parsed?.File).toBe("Demo/file1.py");
        expect(parsed?.AppVersion).toBe("0.4.0");
    });

    it("drops torn and malformed lines as null", () => {
        expect(parseRunJournalLine("")).toBeNull();
        expect(parseRunJournalLine("   ")).toBeNull();
        expect(parseRunJournalLine('{"At":12')).toBeNull();
        expect(parseRunJournalLine("not json at all")).toBeNull();
        // The minimal trustworthy shape is enforced.
        expect(parseRunJournalLine('{"foo":1}')).toBeNull();
        expect(parseRunJournalLine('{"At":"x","File":"a.py","Ok":true}')).toBeNull();
    });
});

describe("appendRunJournal + readRunJournal", () => {
    it("appends and reads back in order", async () => {
        await appendRunJournal(entry(0));
        await appendRunJournal(entry(1));
        const rows = await readRunJournal();
        expect(rows).toHaveLength(2);
        expect(rows[0].File).toBe("Demo/file0.py");
        expect(rows[1].File).toBe("Demo/file1.py");
        // The app version stamp comes from the build, never the caller.
        expect(rows[0].AppVersion).toBeTruthy();
    });

    it("creates the .praxam folder when missing", async () => {
        expect(runJournalPath().startsWith(tmpRoot)).toBe(true);
        await appendRunJournal(entry(0));
        const raw = await fs.readFile(runJournalPath(), "utf8");
        expect(raw.trim()).toContain("Demo/file0.py");
    });

    it("survives a pre-existing torn line (reads the clean rows)", async () => {
        await fs.mkdir(path.join(tmpRoot, ".praxam"), {recursive: true});
        await fs.writeFile(runJournalPath(), '{"torn json\n', "utf8");
        await appendRunJournal(entry(0));
        const rows = await readRunJournal();
        expect(rows).toHaveLength(1);
        expect(rows[0].File).toBe("Demo/file0.py");
    });

    it("never throws when the journal path is unwritable", async () => {
        // A FILE where the .praxam folder belongs — mkdir fails inside.
        await fs.writeFile(path.join(tmpRoot, ".praxam"), "not a folder", "utf8");
        await expect(appendRunJournal(entry(0))).resolves.toBeUndefined();
    });

    it("keeps the journal bounded", async () => {
        // Append past the steady window AND past the hysteresis band —
        // the gate is byte-based (calibrated from the file's own average
        // line once a probe fires), so 2400 lines guarantees at least
        // one real trim pass regardless of line size.
        const appended = 2400;
        for (let i = 0; i < appended; i++) {
            await appendRunJournal(entry(i));
        }
        const rows = await readRunJournal();
        // The FILE is the thing that must stay bounded — count its raw
        // lines too (the read API caps at MAX by design, so a file at
        // the top of the hysteresis band reads back as MAX rows).
        const raw = (await fs.readFile(runJournalPath(), "utf8")).split("\n").filter((l) => l.trim().length > 0);
        expect(raw.length).toBeGreaterThanOrEqual(MAX_JOURNAL_LINES);
        expect(raw.length).toBeLessThanOrEqual(MAX_JOURNAL_LINES + TRIM_HYSTERESIS + 10);
        // A trim definitely happened (the file cannot hold all 2400).
        expect(raw.length).toBeLessThan(appended);
        // The steady window: MAX rows right after a trim, at most
        // MAX + the 10% hysteresis band before the next trim — never
        // unbounded.
        expect(rows.length).toBeLessThanOrEqual(MAX_JOURNAL_LINES + TRIM_HYSTERESIS);
        expect(rows.length).toBeGreaterThanOrEqual(MAX_JOURNAL_LINES);
        // The newest row always survives.
        expect(rows[rows.length - 1].File).toBe(`Demo/file${appended - 1}.py`);
        // FIFO — the survivors are exactly the LAST rows.length of the
        // sequence, contiguous, oldest dropped.
        for (let i = 0; i < rows.length; i++) {
            expect(rows[i].File).toBe(`Demo/file${appended - rows.length + i}.py`);
        }
    }, 20_000);
});
