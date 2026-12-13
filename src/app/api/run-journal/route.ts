import {NextResponse} from "next/server";
import {readRunJournal} from "@/lib/run-journal";
import {restoreActiveProjectRoot} from "@/lib/scripts";

/**
 * GET /api/run-journal?limit=N
 *
 * The read side of the structured run metadata journal
 * (`.praxam/runs.jsonl` — written by /api/run and /api/run-all at every
 * finalize): the newest-last run lines for the active project, bounded
 * by ?limit (clamped 1-2000, default 200). The future run-comparison
 * UI's data source — trends, regressions and failure rates need no run
 * bodies, just the compact lines.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
    // The active project root must be restored before the journal path
    // resolves (same contract as /api/project-outputs).
    await restoreActiveProjectRoot();
    // The limit (clamped).
    const raw = Number(new URL(request.url).searchParams.get("limit") ?? 200);
    const limit = Number.isFinite(raw) ? Math.min(2000, Math.max(1, Math.floor(raw))) : 200;
    // The lines (torn/hand-edited rows already dropped by the reader).
    const entries = await readRunJournal(limit);
    // The answer.
    return NextResponse.json({ok: true, entries, count: entries.length});
}
