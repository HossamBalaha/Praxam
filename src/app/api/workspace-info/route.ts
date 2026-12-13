/**
 * GET /api/workspace-info — the trust dialog's identity source: the
 * canonical project root (getScriptsRoot()) plus a short label. The
 * client keys its workspace-trust decisions by this root, so two
 * checkouts on one machine decide independently.
 *
 * `projectId` (#68): the content of `<root>/.praxam/project-id` when
 * that file exists and holds a valid identity (1–64 chars of
 * [A-Za-z0-9_-]) — null otherwise. Read-only here; POST
 * /api/project-identity mints the file. The client double-keys trust
 * decisions under the path AND this identity, so a moved/cloned folder
 * keeps its decision while brand-new folders still prompt.
 */
import {getScriptsRoot} from "@/lib/scripts";
import {isValidProjectId} from "@/lib/workspace-trust";
import fs from "node:fs/promises";
import path from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The identity file lives in the app-owned dotfolder at the root. */
const PROJECT_ID_DIR = ".praxam";
const PROJECT_ID_FILE = "project-id";

/** Read `<root>/.praxam/project-id` — best-effort, read-only, path-safe
 *  (the path is built from constant segments and re-checked to stay
 *  inside the resolved root). Returns null when absent/invalid. */
async function readProjectId(root: string): Promise<string | null> {
    const file = path.join(root, PROJECT_ID_DIR, PROJECT_ID_FILE);
    // Path-safety guard (the same pattern the file routes use): the
    // resolved target must stay INSIDE the workspace root.
    const rel = path.relative(root, file);
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) return null;
    try {
        const raw = (await fs.readFile(file, "utf-8")).trim();
        return isValidProjectId(raw) ? raw : null;
    } catch {
        return null; // missing / unreadable — no identity yet
    }
}

export async function GET() {
    try {
        const root = getScriptsRoot();
        const projectId = await readProjectId(root);
        return new Response(
            JSON.stringify({root, label: path.basename(root) || root, projectId}),
            {status: 200, headers: {"Content-Type": "application/json"}}
        );
    } catch (err) {
        return new Response(
            JSON.stringify({error: `Failed to resolve the workspace root: ${(err as Error).message}`}),
            {status: 500, headers: {"Content-Type": "application/json"}}
        );
    }
}
