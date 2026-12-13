/**
 * POST /api/project-identity — mint the stable project identity that
 * workspace-trust decisions are double-keyed under (#68).
 *
 * Reads `<scriptsRoot>/.praxam/project-id`; when the file exists and
 * holds a valid identity (1–64 chars of [A-Za-z0-9_-]) it is returned
 * as-is (idempotent). When missing — or holding an invalid payload —
 * the route writes a fresh crypto.randomUUID() into it and returns
 * that. The identity travels with the folder (move/clone keeps trust);
 * brand-new folders mint their own on first decision.
 *
 * Writes stay INSIDE the scripts root: the target path is assembled
 * from constant segments and re-checked with the same
 * path.relative guard the file routes use (no client input reaches the
 * path — the guard is defense in depth).
 *
 * Response: {ok: true, projectId} | {ok: false, error}
 */
import {getScriptsRoot} from "@/lib/scripts";
import {isValidProjectId} from "@/lib/workspace-trust";
import fs from "node:fs/promises";
import path from "node:path";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/** The app-owned dotfolder at the workspace root. */
const PROJECT_ID_DIR = ".praxam";
const PROJECT_ID_FILE = "project-id";

export async function POST() {
    try {
        const root = getScriptsRoot();
        const dir = path.join(root, PROJECT_ID_DIR);
        const file = path.join(dir, PROJECT_ID_FILE);
        // Path-safety guard (the file routes' pattern): the resolved
        // target must stay INSIDE the scripts root — writes never
        // escape the workspace.
        const rel = path.relative(root, file);
        if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) {
            return Response.json(
                {ok: false, error: "Path traversal blocked."},
                {status: 403}
            );
        }
        // Existing identity? Return it (idempotent).
        try {
            const existing = (await fs.readFile(file, "utf-8")).trim();
            if (isValidProjectId(existing)) {
                return Response.json({ok: true, projectId: existing});
            }
            // Invalid payload (hand-edited / corrupt) — mint a fresh id.
        } catch {
            /* missing — mint below */
        }
        const projectId = crypto.randomUUID();
        try {
            await fs.mkdir(dir, {recursive: true});
            await fs.writeFile(file, projectId, "utf-8");
        } catch (e) {
            return Response.json(
                {ok: false, error: `Failed to create the project identity: ${e instanceof Error ? e.message : String(e)}`},
                {status: 500}
            );
        }
        return Response.json({ok: true, projectId});
    } catch (err) {
        return Response.json(
            {ok: false, error: `Failed to resolve the workspace root: ${(err as Error).message}`},
            {status: 500}
        );
    }
}
