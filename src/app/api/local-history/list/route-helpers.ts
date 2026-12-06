import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import {deslugify, getScriptsRoot} from "@/lib/scripts";

/* ────────────────────────────────────────────────────────────────
   Slug containment validators (audit H1 — path traversal).

   Every local-history route takes the folder / file slugs straight
   from the client and joins them into filesystem paths (the snapshot
   dirs below are built from the RAW slugs, and the diff route joins
   the DESLUGIFIED names under the scripts root). slugify is lossless
   base64url, so a slug can encode ANY string — "..", "../..",
   absolute paths, Windows drive forms, NUL bytes. These validators
   pin exactly the two shapes the tree produces:
     - folder slugs: slugify of ONE folder name — the synthetic
       project-root entry uses the "." sentinel (see FolderInfo.isRoot
       in lib/scripts.ts), which path.join resolves to the root itself;
     - file slugs: slugify of a RELATIVE path inside the folder, which
       may contain "/" separators (nested files) but must never be
       absolute or contain ".." / backslash traversal.
   ──────────────────────────────────────────────────────────────── */

/** Windows drive-letter prefix ("C:…") — an absolute form on Windows. */
const DRIVE_LETTER_RE = /^[A-Za-z]:/;

/** True when the RAW slug text itself can never come from slugify:
 *  the base64url alphabet carries no separators, no dots and no NUL
 *  bytes, so any of those means the value is a raw path fragment
 *  ("../../etc") and is rejected before it is even decoded. */
function hasRawSlugHazards(slug: string): boolean {
    return (
        slug.length === 0 ||
        slug.startsWith("/") ||
        slug.startsWith(".") ||
        slug.includes("/") ||
        slug.includes("\\") ||
        slug.includes("\u0000")
    );
}

/**
 * True when `slug` is a safe FOLDER slug: it deslugifies to exactly
 * one folder segment — non-empty, no "/" or "\\" separators, no NUL
 * byte, no "~" home prefix, no absolute form (leading "/" or a
 * Windows drive letter) and not the ".." parent alias. The tree's
 * documented "." project-root sentinel is the one allowed dot form —
 * path.join(scriptsRoot, ".") resolves to the root itself, so it can
 * never traverse. Raw slug text containing "/", "\\", NUL or a
 * leading "." is rejected outright (defense in depth).
 */
export function isSafeFolderSlug(slug: string): boolean {
    // Defense in depth: no slugify output ever carries separators, NUL
    // bytes or a leading dot — such raw text is a path fragment.
    if (hasRawSlugHazards(slug)) {
        return false;
    }
    const decoded = deslugify(slug);
    // One safe segment: non-empty, separator-free, NUL-free, not a
    // home prefix and not an absolute (POSIX or Windows) form.
    return (
        decoded.length > 0 &&
        !decoded.includes("/") &&
        !decoded.includes("\\") &&
        !decoded.includes("\u0000") &&
        !decoded.startsWith("~") &&
        !decoded.startsWith("/") &&
        !DRIVE_LETTER_RE.test(decoded) &&
        decoded !== ".."
    );
}

/**
 * True when `slug` is a safe FILE slug: the deslugified value may
 * contain "/" separators (nested files ride slugify of their relative
 * path), but it must stay a RELATIVE path inside its folder — no NUL
 * byte, no "\\", not absolute (no leading "/", no drive-letter
 * "C:…" form), and every "/"-separated segment a real name (non-
 * empty, neither "." nor ".."). Raw slug text containing "\\", "/",
 * NUL or a leading "." is rejected outright (defense in depth).
 */
export function isSafeFileSlug(slug: string): boolean {
    // Defense in depth: base64url never contains separators, NUL bytes
    // or a leading dot — such raw text is a path fragment, not a slug.
    if (hasRawSlugHazards(slug)) {
        return false;
    }
    const decoded = deslugify(slug);
    // Relative-path guard: no NUL, no backslash, no absolute form.
    if (
        decoded.length === 0 ||
        decoded.includes("\u0000") ||
        decoded.includes("\\") ||
        decoded.startsWith("/") ||
        DRIVE_LETTER_RE.test(decoded)
    ) {
        return false;
    }
    // Every segment must be a real name — no empty, "." or ".." aliases.
    return decoded.split("/").every((segment) => {
        return segment.length > 0 && segment !== "." && segment !== "..";
    });
}

export function historyRoot(): string {
    return path.join(os.tmpdir(), "praxam-local-history");
}

/** The ACTIVE PROJECT's history dir — the 12-char-hash dir whose
 *  per-file snapshot subdirs every local-history route reads/writes.
 *  Exported so the periodic scheduler (lib/local-history-scheduler.ts)
 *  can keep its per-project state file next to the snapshots it
 *  writes through this same module. */
export function projectHistoryDir(): string {
    const projectHash = crypto
        .createHash("sha1")
        .update(getScriptsRoot())
        .digest("hex")
        .slice(0, 12);
    return path.join(historyRoot(), projectHash);
}

/** Canonical (12-char) project-hash dir — what every route READS and
 *  what file-write now WRITES (via the shared snapshotDir helper). */
export function snapshotDir(folderSlug: string, fileSlug: string): string {
    // Containment guard (audit H1): never join a slug that could
    // traverse outside the history root — callers validate first, but
    // the builder itself stays unsafe-input-proof.
    if (!isSafeFolderSlug(folderSlug) || !isSafeFileSlug(fileSlug)) {
        throw new Error("Unsafe snapshot slug");
    }
    const projectHash = crypto
        .createHash("sha1")
        .update(getScriptsRoot())
        .digest("hex")
        .slice(0, 12);
    return path.join(historyRoot(), projectHash, folderSlug, fileSlug);
}

/** file-write used to build the snapshot dir
 *  with a 16-char hash while list/restore/diff read a 12-char one —
 *  snapshots were written but NEVER visible. The canonical dir is now
 *  the 12-char one everywhere; this returns the legacy 16-char sibling
 *  so existing on-disk snapshots stay readable. */
export function legacySnapshotDir(folderSlug: string, fileSlug: string): string {
    // Containment guard (audit H1): same traversal refusal as the
    // canonical dir — no path may be built from an unsafe slug pair.
    if (!isSafeFolderSlug(folderSlug) || !isSafeFileSlug(fileSlug)) {
        throw new Error("Unsafe snapshot slug");
    }
    const legacyHash = crypto
        .createHash("sha1")
        .update(getScriptsRoot())
        .digest("hex")
        .slice(0, 16);
    return path.join(historyRoot(), legacyHash, folderSlug, fileSlug);
}

/** Both possible dirs for a folder/file pair (canonical first). */
export function snapshotDirs(folderSlug: string, fileSlug: string): string[] {
    return [snapshotDir(folderSlug, fileSlug), legacySnapshotDir(folderSlug, fileSlug)];
}

/** Path of snapshot `id` — the file that EXISTS (canonical first, then
 *  the legacy 16-char dir), or the canonical path when neither does
 *  (so callers get a sensible ENOENT). */
export async function resolveSnapshotFile(
    folderSlug: string,
    fileSlug: string,
    id: string
): Promise<string> {
    const canonical = path.join(snapshotDir(folderSlug, fileSlug), `${id}.txt`);
    try {
        await fs.access(canonical);
        return canonical;
    } catch {
        /* fall through to the legacy dir */
    }
    const legacy = path.join(legacySnapshotDir(folderSlug, fileSlug), `${id}.txt`);
    try {
        await fs.access(legacy);
        return legacy;
    } catch {
        return canonical; // caller's readFile reports the canonical ENOENT
    }
}

export function validateSnapshotId(id: string): boolean {
    return /^\d{13,}$/.test(id);
}

/* ────────────────────────────────────────────────────────────────────
   Shared snapshot WRITER.

   Both editing paths (the non-Python /api/file-write AND Python saves
   through /api/import-py) call this one helper so every edit gets a
   pre-write snapshot (same layout the list / diff / restore routes
   already read: <tmp>/praxam-local-history/<hash>/<folderSlug>/
   <fileSlug>/<ms>.txt) with the same 50-snapshot prune.

   The periodic scheduler (lib/local-history-scheduler.ts) and the
   manual /api/local-history/save route write through THE SAME helper
   so every producer lands in the one layout the timeline UI reads.
   ──────────────────────────────────────────────────────────────────── */

/** Snapshots kept per file before the oldest start dropping. */
const SNAPSHOT_PRUNE_LIMIT = 50;

/** Optional extras for snapshot writes. */
export interface SnapshotWriteOptions {
    /** Human label sidecar (<id>.label) the list route renders next to
     *  the time — used by MANUAL snapshots (the save route) and by the
     *  periodic scheduler's "periodic" marker. Absent = automatic
     *  save-time snapshot. */
    label?: string;
}

/**
 * Write one snapshot (best-effort — a failure must never break the
 * actual save that calls it). Returns the new snapshot id (epoch ms)
 * or null when the write failed.
 *
 * @param folderSlug the folder slug as the client sent it (canonical
 *                  12-char-hash dir layout below it).
 * @param fileSlug  the FILE slug the Local History dialog lists with
 *                  (slugify of the file's relative path — for a
 *                  folder-root file that is plain slugify(name)).
 * @param label    optional sidecar label (see SnapshotWriteOptions).
 */
export async function saveLocalHistorySnapshot(
    folderSlug: string,
    fileSlug: string,
    content: string,
    options?: SnapshotWriteOptions
): Promise<string | null> {
    try {
        const dir = snapshotDir(folderSlug, fileSlug);
        await fs.mkdir(dir, {recursive: true});
        const id = String(Date.now());
        await fs.writeFile(path.join(dir, `${id}.txt`), content, "utf-8");
        // A .label sidecar the list route picks up and renders next to
        // the time (only when a label was given — automatic snapshots
        // carry none, which is exactly what the UI expects).
        const label = options?.label;
        if (label && label.trim()) {
            await fs.writeFile(
                path.join(dir, `${id}.label`),
                label.trim().slice(0, 80),
                "utf-8"
            );
        }
        // Prune to the newest N snapshots.
        const entries = await fs.readdir(dir);
        const txts = entries.filter((n) => n.endsWith(".txt")).sort();
        if (txts.length > SNAPSHOT_PRUNE_LIMIT) {
            await Promise.all(
                txts
                    .slice(0, txts.length - SNAPSHOT_PRUNE_LIMIT)
                    .flatMap((n) => {
                        // drop the label sidecar with its snapshot so no orphan
                        // .label files survive their .txt partners.
                        const unlinkTxt = fs.unlink(path.join(dir, n)).catch(() => {
                        });
                        const unlinkLabel = fs
                            .unlink(path.join(dir, `${n.slice(0, -4)}.label`))
                            .catch(() => {
                            });
                        return [unlinkTxt, unlinkLabel];
                    })
            );
        }
        return id;
    } catch {
        /* best-effort — the caller's real write must not fail because a
           history snapshot could not be taken (disk-full, permissions…). */
        return null;
    }
}
