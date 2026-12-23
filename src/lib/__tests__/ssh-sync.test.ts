/**
 * ssh-sync.test.ts — unit tests for the SSH REMOTE WORKBENCH FILE SYNC's
 * pure halves (src/lib/ssh-remote.ts):
 *
 *   • PlanSshFileSync — the diff planner: remote listing vs local
 *     listing → the exact plan rows (direction + reason + both sides'
 *     size/mtime); up-to-date files, changed-remote downloads,
 *     changed-local uploads, new-remote/new-local files, deletions
 *     propagated from the last-sync baseline, BOTH-DIRECTION
 *     conflicts (never auto-resolved), and the mtime-tie ambiguity;
 *   • the idempotence contract — a re-run after a clean apply plans
 *     nothing to move;
 *   • summarizeSshSyncPlan / countSshSyncTransfers — the gate's counts;
 *   • normalizeSshSyncBaseline — the manifest reader's shape guard;
 *   • parseSshFindOutput — GNU find -printf listing rows, and every
 *     line that must be COUNTED as skipped (a skipped line is a missing
 *     file, which the route refuses to plan around);
 *   • validateSshSyncPath / the remote command builders / the scp argv
 *     builders (the -p flag the idempotence contract depends on) /
 *     parseSshChecksumOutput (the download gate's probe output).
 */
import {describe, expect, it} from "vitest";
import {
    buildScpArgs,
    buildScpDownloadArgs,
    buildSshChecksumCommand,
    buildSshFindCommand,
    buildSshMkdirCommand,
    buildSshRmCommand,
    countSshSyncTransfers,
    normalizeSshSyncBaseline,
    parseSshChecksumOutput,
    parseSshFindOutput,
    PlanSshFileSync,
    summarizeSshSyncPlan,
    validateSshSyncPath,
    type SshConfig,
    type SshSyncBaseline,
    type SshSyncFileEntry,
} from "@/lib/ssh-remote";

/** The connection config the argv builders take (paths only). */
const CONFIG: SshConfig = {host: "build.example", port: 2222, user: "deploy", keyPath: "~/.ssh/id_ed25519"};

/** One file's listing row. */
function file(path: string, size: number, mtimeMs: number): SshSyncFileEntry {
    return {path, size, mtimeMs};
}

describe("PlanSshFileSync — the diff planner", () => {
    it("marks identical files (same size, mtimes within the tolerance) as up-to-date.", () => {
        const plan = PlanSshFileSync(
            [file("src/a.py", 100, 10_000), file("src/b.py", 50, 5_000)],
            [file("src/a.py", 100, 11_500), file("src/b.py", 50, 4_000)]
        );
        expect(plan).toHaveLength(2);
        expect(plan.every((entry) => (entry.direction === "up-to-date" && entry.reason === "up-to-date"))).toBe(true);
        const summary = summarizeSshSyncPlan(plan);
        expect(summary).toEqual({downloads: 0, uploads: 0, deleteRemote: 0, deleteLocal: 0, conflicts: 0, upToDate: 2});
        expect(countSshSyncTransfers(summary)).toBe(0);
    });

    it("plans a download for a newer remote file and an upload for a newer local file.", () => {
        const plan = PlanSshFileSync(
            [file("remote-newer.py", 120, 20_000), file("local-newer.py", 80, 900)],
            [file("remote-newer.py", 100, 5_000), file("local-newer.py", 80, 15_000)]
        );
        const byPath = new Map(plan.map((entry) => [entry.path, entry]));
        expect(byPath.get("remote-newer.py")).toMatchObject({direction: "download", reason: "changed-remote"});
        expect(byPath.get("local-newer.py")).toMatchObject({direction: "upload", reason: "changed-local"});
        // Both sides' evidence rides along for the table.
        expect(byPath.get("remote-newer.py")).toMatchObject({remoteSize: 120, remoteMtimeMs: 20_000, localSize: 100, localMtimeMs: 5_000});
    });

    it("plans downloads for new-remote files and uploads for new-local files.", () => {
        const plan = PlanSshFileSync(
            [file("only-remote.py", 10, 1)],
            [file("only-local.py", 20, 2)]
        );
        const byPath = new Map(plan.map((entry) => [entry.path, entry]));
        expect(byPath.get("only-remote.py")).toMatchObject({direction: "download", reason: "new-remote", localSize: null, localMtimeMs: null});
        expect(byPath.get("only-local.py")).toMatchObject({direction: "upload", reason: "new-local", remoteSize: null, remoteMtimeMs: null});
    });

    it("without a baseline there is NO deletion detection — an unpaired file is only ever new.", () => {
        const plan = PlanSshFileSync(
            [file("vanished-locally.py", 10, 1)],
            [file("vanished-remotely.py", 20, 2)]
        );
        const byPath = new Map(plan.map((entry) => [entry.path, entry]));
        expect(byPath.get("vanished-locally.py")).toMatchObject({direction: "download", reason: "new-remote"});
        expect(byPath.get("vanished-remotely.py")).toMatchObject({direction: "upload", reason: "new-local"});
        expect(plan.some((entry) => (entry.direction === "delete-remote" || entry.direction === "delete-local"))).toBe(false);
    });

    it("propagates deletions from the last-sync baseline: local deletion removes the remote copy and vice versa.", () => {
        const baseline: SshSyncBaseline = {
            remote: [file("gone-local.py", 10, 1), file("gone-remote.py", 20, 1)],
            local: [file("gone-local.py", 10, 1), file("gone-remote.py", 20, 1)],
        };
        // The remote still has gone-local.py but the local side deleted it;
        // the local side still has gone-remote.py but the remote deleted it.
        const plan = PlanSshFileSync(
            [file("gone-local.py", 10, 1)],
            [file("gone-remote.py", 20, 1)],
            baseline
        );
        const byPath = new Map(plan.map((entry) => [entry.path, entry]));
        expect(byPath.get("gone-local.py")).toMatchObject({direction: "delete-remote", reason: "deleted-local"});
        expect(byPath.get("gone-remote.py")).toMatchObject({direction: "delete-local", reason: "deleted-remote"});
        const summary = summarizeSshSyncPlan(plan);
        expect(summary.deleteRemote).toBe(1);
        expect(summary.deleteLocal).toBe(1);
        expect(countSshSyncTransfers(summary)).toBe(2);
    });

    it("a BOTH-DIRECTION edit (each side changed since its own baseline snapshot) is a conflict, never auto-resolved.", () => {
        const baseline: SshSyncBaseline = {
            remote: [file("both.py", 100, 1_000)],
            local: [file("both.py", 100, 1_000)],
        };
        // The remote grew and moved; the local side shrank and moved too.
        const plan = PlanSshFileSync(
            [file("both.py", 110, 10_000)],
            [file("both.py", 90, 20_000)],
            baseline
        );
        expect(plan).toHaveLength(1);
        expect(plan[0]).toMatchObject({direction: "conflict", reason: "conflict"});
        expect(summarizeSshSyncPlan(plan).conflicts).toBe(1);
        // The apply phase skips conflicts — the gate's transfer count is 0.
        expect(countSshSyncTransfers(summarizeSshSyncPlan(plan))).toBe(0);
    });

    it("a one-sided edit with a baseline stays a normal transfer (not a conflict).", () => {
        const baseline: SshSyncBaseline = {
            remote: [file("one-sided.py", 100, 1_000)],
            local: [file("one-sided.py", 100, 1_000)],
        };
        // Only the remote changed since the baseline — the newer side wins.
        const plan = PlanSshFileSync(
            [file("one-sided.py", 120, 10_000)],
            [file("one-sided.py", 100, 1_000)],
            baseline
        );
        expect(plan[0]).toMatchObject({direction: "download", reason: "changed-remote"});
    });

    it("mtimes that tie within the tolerance but different bytes are an ambiguous conflict.", () => {
        const plan = PlanSshFileSync(
            [file("tied.py", 10, 5_000)],
            [file("tied.py", 20, 5_000)]
        );
        expect(plan[0]).toMatchObject({direction: "conflict", reason: "conflict"});
    });

    it("the mtime tolerance is configurable.", () => {
        // A 1 ms drift: an up-to-date row at the default 2 s tolerance…
        const withinDefault = PlanSshFileSync(
            [file("drift.py", 5, 1_000)],
            [file("drift.py", 5, 1_001)]
        );
        expect(withinDefault[0].direction).toBe("up-to-date");
        // …and a changed-local upload when the tolerance is squeezed to 0.
        const exact = PlanSshFileSync(
            [file("drift.py", 5, 1_000)],
            [file("drift.py", 5, 1_001)],
            null,
            {mtimeToleranceMs: 0}
        );
        expect(exact[0]).toMatchObject({direction: "upload", reason: "changed-local"});
    });

    it("is deterministic — rows sort by path and identical inputs re-plan identically.", () => {
        const remoteList = [file("b.py", 1, 3), file("a.py", 1, 2)];
        const localList = [file("c.py", 1, 1), file("a.py", 1, 9)];
        const first = PlanSshFileSync(remoteList, localList);
        const second = PlanSshFileSync(remoteList, localList);
        expect(first.map((entry) => entry.path)).toEqual(["a.py", "b.py", "c.py"]);
        expect(second).toEqual(first);
    });

    it("the idempotence contract: after a clean apply (scp -p, mtimes equal) a re-run plans NOTHING to move.", () => {
        // The state after every changed-remote download ran with -p: the
        // local copies carry the remote mtimes.
        const remoteList = [file("a.py", 100, 10_000), file("d/b.py", 40, 20_000)];
        const localList = [file("a.py", 100, 10_000), file("d/b.py", 40, 20_000)];
        const plan = PlanSshFileSync(remoteList, localList);
        expect(countSshSyncTransfers(summarizeSshSyncPlan(plan))).toBe(0);
        // And applying that answer again is still nothing.
        expect(plan.every((entry) => (entry.direction === "up-to-date"))).toBe(true);
    });

    it("empty listings plan an empty table.", () => {
        expect(PlanSshFileSync([], [])).toEqual([]);
        expect(summarizeSshSyncPlan([])).toEqual({downloads: 0, uploads: 0, deleteRemote: 0, deleteLocal: 0, conflicts: 0, upToDate: 0});
    });
});

describe("summarizeSshSyncPlan / countSshSyncTransfers", () => {
    it("count every direction and keep conflicts plus up-to-date rows out of the gate's number.", () => {
        const plan = PlanSshFileSync(
            [file("new.py", 1, 5), file("tie.py", 2, 5), file("same.py", 9, 9)],
            [file("tie.py", 3, 5), file("local-only.py", 1, 1), file("same.py", 9, 9)]
        );
        const summary = summarizeSshSyncPlan(plan);
        expect(summary).toEqual({downloads: 1, uploads: 1, deleteRemote: 0, deleteLocal: 0, conflicts: 1, upToDate: 1});
        expect(countSshSyncTransfers(summary)).toBe(2);
    });
});

describe("normalizeSshSyncBaseline — the manifest reader's shape guard", () => {
    it("accepts a well-formed manifest.", () => {
        const baseline = normalizeSshSyncBaseline({
            version: 1,
            savedAt: 123,
            remote: [{path: "a.py", size: 10, mtimeMs: 1.5}],
            local: [{path: "a.py", size: 10, mtimeMs: 2.5}],
        });
        expect(baseline).toEqual({
            remote: [{path: "a.py", size: 10, mtimeMs: 1.5}],
            local: [{path: "a.py", size: 10, mtimeMs: 2.5}],
        });
    });

    it("refuses corrupt shapes (null — the honest first-sync degradation).", () => {
        expect(normalizeSshSyncBaseline(null)).toBeNull();
        expect(normalizeSshSyncBaseline("nope")).toBeNull();
        expect(normalizeSshSyncBaseline({remote: [], local: "x"})).toBeNull();
        expect(normalizeSshSyncBaseline({remote: [{path: "", size: 1, mtimeMs: 1}], local: []})).toBeNull();
        expect(normalizeSshSyncBaseline({remote: [{path: "a", size: -1, mtimeMs: 1}], local: []})).toBeNull();
        expect(normalizeSshSyncBaseline({remote: [{path: "a", size: 1, mtimeMs: Number.NaN}], local: []})).toBeNull();
        expect(normalizeSshSyncBaseline({remote: [{path: "a", size: 1}], local: []})).toBeNull();
    });
});

describe("parseSshFindOutput — the GNU find -printf listing", () => {
    it("parses relative paths, sizes and fractional-epoch mtimes into milliseconds.", () => {
        const text = "src/a.py\t120\t1705312023.123456789\n\nd/b.py\t0\t999\n";
        const parsed = parseSshFindOutput(text);
        expect(parsed.skipped).toBe(0);
        expect(parsed.entries).toEqual([
            {path: "src/a.py", size: 120, mtimeMs: 1_705_312_023_123},
            {path: "d/b.py", size: 0, mtimeMs: 999_000},
        ]);
    });

    it("folds a trailing carriage return (a CRLF remote).", () => {
        const parsed = parseSshFindOutput("a.py\t5\t10\r\n");
        expect(parsed.entries).toEqual([{path: "a.py", size: 5, mtimeMs: 10_000}]);
        expect(parsed.skipped).toBe(0);
    });

    it("COUNTS every unparsable line as skipped (the route refuses the whole sync).", () => {
        const text = [
            "good.py\t7\t100",
            "tab in\tpath\t7\t100\textra",      // too many fields
            "one-field-only",
            "/absolute/path.py\t7\t100",        // not relative
            "up/../escape.py\t7\t100",           // traversal segment
            "dot/./here.py\t7\t100",
            "no-size.py\tnot-a-number\t100",
            "no-mtime.py\t7\tnope",
            "empty//segment.py\t7\t100",
        ].join("\n");
        const parsed = parseSshFindOutput(text);
        expect(parsed.entries).toEqual([{path: "good.py", size: 7, mtimeMs: 100_000}]);
        expect(parsed.skipped).toBe(8);
        expect(parseSshFindOutput("")).toEqual({entries: [], skipped: 0});
    });
});

describe("validateSshSyncPath — the remote shell embedding guard", () => {
    it("accepts clean absolute and ~-relative paths, folds trailing slashes.", () => {
        expect(validateSshSyncPath("/srv/app")).toBe("/srv/app");
        expect(validateSshSyncPath("~/project")).toBe("~/project");
        expect(validateSshSyncPath("~/project/")).toBe("~/project");
        expect(validateSshSyncPath("/")).toBe("/");
    });

    it("refuses spaces, quotes, shell characters, globs and relative junk.", () => {
        expect(validateSshSyncPath("/srv/my app")).toBeNull();
        expect(validateSshSyncPath("/srv/a;b")).toBeNull();
        expect(validateSshSyncPath('/srv/a"b')).toBeNull();
        expect(validateSshSyncPath("/srv/*.py")).toBeNull();
        expect(validateSshSyncPath("relative/path")).toBeNull();
        expect(validateSshSyncPath("")).toBeNull();
        expect(validateSshSyncPath(42)).toBeNull();
    });
});

describe("the sync's remote command and scp argv builders", () => {
    it("builds the find command with a QUOTED absolute directory.", () => {
        expect(buildSshFindCommand("/srv/app")).toBe('find "/srv/app" -mindepth 1 -name ".*" -prune -o -type f -printf "%P\\t%s\\t%T@\\n"');
    });

    it("keeps a ~-relative directory UNQUOTED (the remote shell expands ~ only outside quotes).", () => {
        expect(buildSshFindCommand("~/proj")).toBe('find ~/proj -mindepth 1 -name ".*" -prune -o -type f -printf "%P\\t%s\\t%T@\\n"');
    });

    it("builds the checksum probe around the same quoting rule.", () => {
        const command = buildSshChecksumCommand("/srv/app/a.py");
        expect(command.startsWith('if [ ! -f "/srv/app/a.py" ]; then printf "XFER_MISSING')).toBe(true);
        expect(command).toContain("sha256sum");
        expect(command).toContain("shasum -a 256");
        expect(buildSshChecksumCommand("~/p/a.py")).toContain("if [ ! -f ~/p/a.py ]; then");
    });

    it("builds the batch mkdir -p and the per-file rm with validated paths.", () => {
        expect(buildSshMkdirCommand(["/srv/app/d", "~/proj/e"])).toBe('mkdir -p "/srv/app/d" ~/proj/e');
        expect(buildSshRmCommand("/srv/app/d/x.py")).toBe('rm -f "/srv/app/d/x.py"');
    });

    it("builds the DOWNLOAD scp argv (remote first) and honors the -p preserve-times flag.", () => {
        const download = buildScpDownloadArgs(CONFIG, "/srv/app/a.py", "/tmp/mirror/a.py", {preserveTimes: true});
        expect(download).toEqual([
            "-P", "2222",
            "-o", "BatchMode=yes",
            "-o", "ConnectTimeout=5",
            "-o", "StrictHostKeyChecking=accept-new",
            "-p",
            "-i", "~/.ssh/id_ed25519",
            "deploy@build.example:/srv/app/a.py",
            "/tmp/mirror/a.py",
        ]);
        // Without preserveTimes there is no -p (the plain upload keeps its
        // existing behavior).
        expect(buildScpDownloadArgs(CONFIG, "/r", "/l")).not.toContain("-p");
    });

    it("extends the UPLOAD scp argv with -p only when asked.", () => {
        const upload = buildScpArgs(CONFIG, "/tmp/mirror/a.py", "/srv/app/a.py", {preserveTimes: true});
        expect(upload).toEqual([
            "-P", "2222",
            "-o", "BatchMode=yes",
            "-o", "ConnectTimeout=5",
            "-o", "StrictHostKeyChecking=accept-new",
            "-p",
            "-i", "~/.ssh/id_ed25519",
            "/tmp/mirror/a.py",
            "deploy@build.example:/srv/app/a.py",
        ]);
        expect(buildScpArgs(CONFIG, "/tmp/mirror/a.py", "/srv/app/a.py")).not.toContain("-p");
    });
});

describe("parseSshChecksumOutput — the download gate's probe", () => {
    /** A well-formed sha256 (64 lowercase hex characters). */
    const HEX = "a".repeat(64);

    it("reports a missing remote file.", () => {
        expect(parseSshChecksumOutput("XFER_MISSING\n")).toEqual({missing: true, sizeBytes: null, sha256: null});
    });

    it("reads the size and the checksum.", () => {
        expect(parseSshChecksumOutput(`XFER_SIZE 2048\nXFER_SHA ${HEX}\n`)).toEqual({missing: false, sizeBytes: 2048, sha256: HEX});
    });

    it("a remote without any sha256 tool answers with empty facts — the gate then refuses.", () => {
        expect(parseSshChecksumOutput("XFER_SIZE 2048\nXFER_SHA \n")).toEqual({missing: false, sizeBytes: 2048, sha256: null});
        expect(parseSshChecksumOutput("")).toEqual({missing: false, sizeBytes: null, sha256: null});
        expect(parseSshChecksumOutput("some noise")).toEqual({missing: false, sizeBytes: null, sha256: null});
        // Not a 64-hex digest — refused.
        expect(parseSshChecksumOutput(`XFER_SIZE 1\nXFER_SHA ${"z".repeat(64)}\n`).sha256).toBeNull();
    });
});
