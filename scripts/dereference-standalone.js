import fs from "node:fs";
import path from "node:path";
import {fileURLToPath} from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function dereferenceDir(dir) {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir)) {
    const fullPath = path.join(dir, entry);
    const stat = fs.lstatSync(fullPath);

    if (stat.isSymbolicLink()) {
      // A DANGLING link has no target to materialize — realpathSync
      // throws ENOENT and used to kill the whole desktop build on a
      // single stale link left behind by an interrupted install. Drop
      // the dead link and keep walking.
      let target;
      try {
        target = fs.realpathSync(fullPath);
      } catch (err) {
        if (err && err.code === "ENOENT") {
          try {
            fs.unlinkSync(fullPath);
            console.warn(`[dereference-standalone] removed a dangling symlink: ${fullPath}`);
          } catch {
            /* already gone — nothing else to do */
          }
          continue;
        }
        throw err;
      }
      let unlinked = false;
      try {
        fs.unlinkSync(fullPath);
        unlinked = true;
      } catch (err) {
        // Windows can transiently refuse the unlink (EBUSY/EPERM while an
        // AV scan holds the entry) — warn and keep the link rather than
        // aborting the dereference pass.
        console.warn(`[dereference-standalone] could not unlink ${fullPath} (${err && err.message ? err.message : err}) — skipped.`);
      }
      if (unlinked) {
        // dereference:true — the copy must land REAL files: the walk only
        // descends into plain directories, so the symlinks hidden inside
        // a link's target tree were copied as links and rode into the
        // asar untouched before.
        try {
          fs.cpSync(target, fullPath, {recursive: true, dereference: true});
        } catch (err) {
          console.warn(`[dereference-standalone] could not materialize ${fullPath} from ${target} (${err && err.message ? err.message : err}) — skipped.`);
        }
      }
    } else if (stat.isDirectory()) {
      dereferenceDir(fullPath);
    }
  }
}

dereferenceDir(path.join(__dirname, "..", ".next", "standalone"));
console.log("Dereferenced standalone symlinks successfully.");

/* ── The NSIS installer icon guard ──────────────────────────────────
 * package.json's build.nsis block points installerIcon + uninstallerIcon
 * at build/installer-icon.ico. The file is COMMITTED (a byte-identical
 * copy of the canonical public/icon.ico), but a fresh checkout that
 * skipped it, a clean step, or a partial clone would make electron-builder
 * fail with `cannot find specified resource "build/installer-icon.ico"`
 * — the exact NSIS failure the v0.5.0 desktop build hit at the very last
 * step (the web build, the portable .exe and the packaging all succeeded;
 * only the installer resources were missing). This script already runs in
 * BOTH packaging paths (npm run desktop:build and the release-desktop.yml
 * workflow's explicit step) BEFORE `bunx electron-builder`, so regenerating
 * the icon here closes the gap for every path that can reach packaging. */
const repoRoot = path.join(__dirname, "..");
const canonicalIcon = path.join(repoRoot, "public", "icon.ico");
const installerIcon = path.join(repoRoot, "build", "installer-icon.ico");
try {
  const canonicalOk = fs.existsSync(canonicalIcon) && fs.statSync(canonicalIcon).isFile() && fs.statSync(canonicalIcon).size > 0;
  const installerOk = fs.existsSync(installerIcon) && fs.statSync(installerIcon).isFile() && fs.statSync(installerIcon).size > 0;
  if (canonicalOk && !installerOk) {
    fs.mkdirSync(path.dirname(installerIcon), {recursive: true});
    fs.copyFileSync(canonicalIcon, installerIcon);
    console.log(`[dereference-standalone] restored build/installer-icon.ico from public/icon.ico (${fs.statSync(installerIcon).size} bytes) — the NSIS installer/uninstaller icon was missing.`);
  } else if (!canonicalOk && !installerOk) {
    // Neither exists: fail loudly — a silent skip reproduces the NSIS build failure.
    console.error("[dereference-standalone] build/installer-icon.ico is missing and public/icon.ico (the canonical source) does not exist — the NSIS packaging step will fail. Restore public/icon.ico (generated from logo.svg) and retry.");
    process.exitCode = 1;
  }
} catch (err) {
  const message = err instanceof Error ? err.message : String(err);
  console.error(`[dereference-standalone] installer-icon guard failed: ${message}`);
  process.exitCode = 1;
}
