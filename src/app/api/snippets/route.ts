import {NextResponse} from "next/server";
import fs from "node:fs/promises";
import path from "node:path";
import {STORAGE_PREFIX} from "@/lib/config";
import {buildStarterSnippets} from "@/lib/snippet-seed";

/**
 * Snippets API — CRUD over a small library of reusable code snippets
 * the user can insert into any script via the Ctrl+/ palette.
 *
 * GET /api/snippets → list all
 * POST /api/snippets → create or update { name, content, tags? }
 * DELETE /api/snippets?name=<n> → delete by name
 *
 * Snippets live in `~/.praxam-snippets.json` (or, if STORAGE_PREFIX
 * is set, `~/.<prefix>-snippets.json`). They are scoped per-machine
 * since they're really user preferences, not project data.
 */
export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Sanitize STORAGE_PREFIX so it can only contain [a-z0-9-].
 * This prevents path traversal if a user sets a malicious
 * NEXT_PUBLIC_STORAGE_PREFIX env var (e.g. "../../etc/cron.d").
 */
function safePrefix(prefix: string): string {
    const cleaned = prefix.replace(/[^a-z0-9-]/gi, "-").toLowerCase();
    return cleaned || "praxam";
}

const SNIPPETS_FILE = path.join(
    process.env.HOME || process.env.USERPROFILE || "/tmp",
    `.${safePrefix(STORAGE_PREFIX)}-snippets.json`
);

interface Snippet {
    name: string;
    content: string;
    tags?: string[];
    createdAt: number;
    updatedAt: number;
}

async function loadAll(): Promise<Snippet[]> {
    try {
        const text = await fs.readFile(SNIPPETS_FILE, "utf-8");
        return JSON.parse(text) as Snippet[];
    } catch {
        /* the file does not exist (fresh machine) — seed the
         * starter pack instead of returning an empty library. A user
         * who deleted every snippet HAS the file (empty array), so a
         * deliberate zero stays zero; only the never-initialized state
         * seeds. The seeded rows are ordinary snippets (edit/delete/
         * export) — no special-casing downstream. */
        try {
            const seeded = buildStarterSnippets();
            await saveAll(seeded);
            return seeded;
        } catch {
            return [];
        }
    }
}

async function saveAll(snippets: Snippet[]) {
    // write-temp-then-rename. The read-modify-write
    // used to write the file in place — two concurrent POSTs could each
    // load the old list and the second save silently dropped the first
    // one's snippet; a crash mid-write left a truncated JSON file that
    // loadAll then treated as empty (all snippets lost). The atomic
    // rename means readers only ever see the old or the new complete file.
    const tmpFile = `${SNIPPETS_FILE}.${process.pid}.tmp`;
    await fs.writeFile(
        tmpFile,
        JSON.stringify(snippets, null, 2),
        "utf-8"
    );
    await fs.rename(tmpFile, SNIPPETS_FILE);
}

/* ── in-process serialization of mutations ─────────────────────────
 * The atomic rename above made each single save crash-safe, but the
 * loadAll → mutate → saveAll read-modify-write STILL races: two
 * concurrent POST/DELETE calls both load the same old list and the
 * later rename silently drops the earlier one's change (a lost
 * update — exactly the bug the in-place write comment above already
 * describes, surviving the rename fix). Every mutation now runs
 * through ONE module-level promise chain, stored on globalThis so
 * Turbopack HMR re-instantiations can't drop it — the same idiom
 * /api/git-command uses for its index writers. GETs are read-only and
 * stay un-serialized. */
const g = globalThis as unknown as { __snippetMutationChain?: Promise<unknown> };
if (!g.__snippetMutationChain) g.__snippetMutationChain = Promise.resolve();

function serialize<T>(job: () => Promise<T>): Promise<T> {
    const run = g.__snippetMutationChain!.then(job, job);
    g.__snippetMutationChain = run.catch(() => undefined);
    return run;
}

export async function GET() {
    const all = await loadAll();
    return NextResponse.json({snippets: all});
}

const MAX_SNIPPETS = 200;
const MAX_SNIPPET_NAME = 120;
const MAX_SNIPPET_CHARS = 60_000;
const MAX_SNIPPET_TAGS = 8;
function validateSnippet(body: {name?: unknown; content?: unknown; tags?: unknown}): string | null {
    if (typeof body.name !== "string" || !body.name.trim()) return "A snippet needs a name.";
    if (body.name.length > MAX_SNIPPET_NAME) return "The name is too long (120 max).";
    if (typeof body.content !== "string" || !body.content.trim()) return "A snippet needs content.";
    if (body.content.length > MAX_SNIPPET_CHARS) return "The snippet is too long (60,000 chars max).";
    if (body.tags !== undefined) {
        if (!Array.isArray(body.tags) || body.tags.length > MAX_SNIPPET_TAGS) return "At most 8 tags.";
        if (body.tags.some((x) => typeof x !== "string" || x.length > 40)) return "Tags are 40-char strings.";
    }
    return null;
}

export async function POST(request: Request) {
    let body: { name?: string; content?: string; tags?: string[] };
    try {
        body = await request.json();
    } catch {
        return NextResponse.json({error: "Invalid JSON body."}, {status: 400});
    }
    const {name, content, tags} = body;
    if (!name || !content) {
        return NextResponse.json(
            {error: "Body must include 'name' and 'content'."},
            {status: 400}
        );
    }
    // Validation caps: name ≤ 120 chars, content ≤ 60,000 chars, ≤ 8 tags of
    // ≤ 40 chars each — the shape the snippet palette renders. validateSnippet
    // returns the user-facing error string, so the cap failures read like the
    // other 400s instead of a silent truncation or a corrupt library entry.
    const validationError = validateSnippet(body);
    if (validationError) {
        return NextResponse.json({error: validationError}, {status: 400});
    }
    // Lost-update fix: the loadAll→saveAll critical section below runs
    // through the module-level chain (see serialize above) so a concurrent
    // POST/DELETE can no longer interleave its own load between this load
    // and this save — the later rename used to drop the earlier change.
    return serialize(async () => {
        const all = await loadAll();
        const now = Date.now();
        const existing = all.find((s) => s.name === name);
        if (existing) {
            existing.content = content;
            existing.tags = tags;
            existing.updatedAt = now;
        } else {
            // Entry cap: a new snippet past MAX_SNIPPETS would push the
            // palette (and the JSON file) past the size the feature was
            // built for; updates to EXISTING names stay exempt so an
            // over-cap library can still be edited down.
            if (all.length >= MAX_SNIPPETS) {
                return NextResponse.json({error: `The snippet library is full (${MAX_SNIPPETS} max) — delete one first.`}, {status: 400});
            }
            all.push({
                name,
                content,
                tags,
                createdAt: now,
                updatedAt: now,
            });
        }
        await saveAll(all);
        return NextResponse.json({ok: true, snippet: all.find((s) => s.name === name)});
    });
}

export async function DELETE(request: Request) {
    const {searchParams} = new URL(request.url);
    const name = searchParams.get("name");
    if (!name) {
        return NextResponse.json(
            {error: "Missing 'name' query parameter."},
            {status: 400}
        );
    }
    // Lost-update fix: same chain as POST — the filter+save below used to
    // race a concurrent POST's load, and whichever rename landed last threw
    // away the other's change (a delete that "un-deletes" a just-created
    // snippet, or vice versa).
    return serialize(async () => {
        const all = await loadAll();
        const next = all.filter((s) => s.name !== name);
        await saveAll(next);
        return NextResponse.json({ok: true, deleted: all.length - next.length});
    });
}
