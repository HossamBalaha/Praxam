#!/usr/bin/env node
/**
 * clean-desktop-output.mjs — remove the electron-builder output tree
 * (dist-desktop/) BEFORE packaging.
 *
 * Why: electron-builder replaces win-unpacked/ on each run but KEEPS
 * stale artifacts beside it (old installers, old blockmaps, stale
 * builder-effective-config.yaml). Two failure modes came from that:
 *   1. the stale artifacts ride along into checksums/uploads when a
 *      glob is loose, and a failed NSIS pass leaves a half-written
 *      praxam-<v>-x64.nsis.7z that the NEXT run's makensis mmap fails
 *      on ("File: failed creating mmap of ...nsis.7z");
 *   2. combined with a stale dist-desktop nested inside
 *      .next/standalone (whole-project tracing — now pruned by
 *      copy-standalone.mjs), the archive carried installers inside
 *      installers.
 * A clean output dir makes every packaging run deterministic. The
 * removal is BEST-EFFORT: a locked file (an AV scan mid-run, an open
 * Explorer window into win-unpacked) logs a warning instead of
 * killing the build — electron-builder will overwrite what it can.
 */
import {rmSync} from "node:fs";
import {join} from "node:path";
import {fileURLToPath} from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const outputDir = join(root, "dist-desktop");

try {
  // maxRetries — Windows AV scans and Explorer windows into the tree
  // hold files with a transient EBUSY/EPERM; a short retry lets the
  // best-effort removal below actually succeed instead of warning on
  // a lock that clears in milliseconds.
  rmSync(outputDir, {recursive: true, force: true, maxRetries: 5, retryDelay: 200});
  console.log("[clean-desktop-output] dist-desktop/ removed — packaging starts from a clean output.");
} catch (err) {
  console.warn(`[clean-desktop-output] could not fully remove dist-desktop/ (${err instanceof Error ? err.message : String(err)}) — a file is likely locked (AV scan, open Explorer window). Stale artifacts may remain; close the locker and re-run if packaging misbehaves.`);
}
