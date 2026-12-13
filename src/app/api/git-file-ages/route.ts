/**
 * GET /api/git-file-ages — the explorer's file-AGE lens data source.
 *
 * ONE `git log --name-only` walk with pretty record markers: each
 * record carries (timestamp\x1f author\x1f subject\x1e), followed by the
 * commit's file list. Log order is newest-first, so the FIRST record a
 * file appears in is its LAST commit — that's the {ts, author, subject}
 * we report. Files never committed simply never appear (the UI shows
 * them as "never committed").
 *
 * Paths are repo-relative FROM THE SCRIPTS ROOT — `--relative` rewrites
 * them against the cwd even when the repository root is an ANCESTOR of
 * the scripts directory (the porcelain shape git-status keys use, so
 * the tree's `${folderName}/${file.path}` keys match directly; without
 * it, git prints repo-root-relative paths and nested files would never
 * match).
 */
import {NextResponse} from "next/server";
import {getScriptsRoot} from "@/lib/scripts";
import {workspaceTrustGate} from "@/lib/server-trust";
import {execFile} from "node:child_process";
import {promisify} from "node:util";

const execFileAsync = promisify(execFile);

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** One file's last-commit info. */
export interface FileAge {
    /** Unix seconds. */
    ts: number;
    author: string;
    subject: string;
}

export async function GET() {
    const root = getScriptsRoot();
    // #90 — server-side trust gate (fail-open mirror): this route
    // spawns git; an explicitly declined workspace gets a 403.
    const trustGate = workspaceTrustGate(root);
    if (trustGate) return trustGate;
    try {
        const {stdout} = await execFileAsync(
            "git",
            ["log", "--name-only", "--relative", "--no-color", "--pretty=format:%x1e%at%x1f%an%x1f%s"],
            {cwd: root, maxBuffer: 16 * 1024 * 1024, timeout: 15_000}
        );
        const ages: Record<string, FileAge> = {};
        // Records are separated by \x1e; each record's header line is
        // ts\x1fauthor\x1fsubject, then its file lines until the next record.
        for (const rawRecord of stdout.split("\x1e")) {
            const lines = rawRecord.split("\n");
            const header = lines[0] ?? "";
            const parts = header.split("\x1f");
            if (parts.length < 3) continue;
            const ts = Number.parseInt(parts[0], 10);
            const author = parts[1] ?? "";
            const subject = parts.slice(2).join("\x1f");
            if (!Number.isFinite(ts)) continue;
            for (const f of lines.slice(1)) {
                const file = f.trim();
                if (!file || file.startsWith("commit ")) continue;
                if (!(file in ages)) ages[file] = {ts, author, subject};
            }
        }
        return NextResponse.json({ok: true, ages});
    } catch (err) {
        // Not a repo / git missing — ok:false (not an HTTP error): the
        // lens shows "no git history" instead of tinting.
        return NextResponse.json({
            ok: false,
            ages: {},
            error: (err as Error).message,
        });
    }
}
