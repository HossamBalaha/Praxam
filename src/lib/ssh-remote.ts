/**
 * SSH REMOTE — the pure halves of the remote-execution workbench
 * (/api/ssh + ssh-dialog.tsx).
 *
 * SCOPE, stated honestly: this is a remote-COMMAND workbench, not a
 * remote backend — commands run on the remote host as the configured
 * user (key or agent auth, NEVER a stored password; the key path
 * references the user's own local key), while the IDE itself stays
 * local. The pure functions here build the ssh/scp argv arrays and
 * enforce the output cap so the route only spawns.
 */

/** The connection config the dialog persists in localStorage — path
 *  data only, NO secrets (no passwords, no key CONTENTS). */
export interface SshConfig {
    host: string;
    port: number;
    user: string;
    /** The LOCAL key file path ("" = agent / default key). */
    keyPath: string;
}

/** The per-run limits (documented in the dialog's honest note). */
export const SSH_OUTPUT_CAP_BYTES = 1024 * 1024;
export const SSH_COMMAND_TIMEOUT_MS = 60_000;
export const SSH_CONNECT_TIMEOUT_MS = 5_000;

/** Validate a hostname / IP — no spaces or shell-hostile characters
 *  (the argv array is the real barrier; this keeps typos honest). */
export function validateSshHost(raw: unknown): string | null {
    if (typeof raw !== "string") return null;
    const host = raw.trim();
    if (!host || host.length > 253) return null;
    if (!/^[A-Za-z0-9._:-]+$/.test(host)) return null;
    return host.toLowerCase();
}

/** Validate a username — POSIX-ish, no shell-hostile characters. */
export function validateSshUser(raw: unknown): string | null {
    if (typeof raw !== "string") return null;
    const user = raw.trim();
    if (!user || user.length > 64) return null;
    if (!/^[a-z_][a-z0-9._-]*\$?$/i.test(user)) return null;
    return user;
}

/** Validate a port (1..65535). */
export function validateSshPort(raw: unknown): number | null {
    const port = typeof raw === "number" ? Math.round(raw) : Number.NaN;
    if (!Number.isInteger(port) || port < 1 || port > 65535) return null;
    return port;
}

/** Validate a LOCAL or REMOTE path for scp/ssh argv — absolute or
 *  ~/-relative, no spaces, no shell metacharacters, no control
 *  characters (scp argv paths cannot be quoted around this module's
 *  spawn discipline). */
export function validateSshPath(raw: unknown): string | null {
    if (typeof raw !== "string") return null;
    const p = raw.trim();
    if (!p || p.length > 4096) return null;
    if (/\s/.test(p)) return null;
    if (!/^(\/|~\/|[A-Za-z]:[\\/])/.test(p)) return null;
    if (/[`$;&|<>"'\\]/.test(p)) return null;
    return p;
}

/** Normalize a config from the request body — null when any field
 *  fails validation (the route refuses before spawning). */
export function normalizeSshConfig(raw: unknown): SshConfig | null {
    if (typeof raw !== "object" || raw === null) return null;
    const r = raw as Record<string, unknown>;
    const host = validateSshHost(r.host);
    const user = validateSshUser(r.user);
    const port = validateSshPort(r.port) ?? 22;
    if (!host || !user) return null;
    // The key path is OPTIONAL ("" = agent/default identities).
    const keyRaw = typeof r.keyPath === "string" ? r.keyPath.trim() : "";
    const keyPath = keyRaw === "" ? "" : validateSshPath(keyRaw) ?? "";
    if (keyRaw !== "" && keyPath === "") return null;
    return {host, port, user, keyPath};
}

/** Build the ssh argv prefix every action shares: BatchMode (fail
 *  instead of prompting for a password — nothing is stored to answer
 *  with), a hard connect timeout, the optional identity file, and the
 *  user@host target. PURE. */
export function buildSshBaseArgs(config: SshConfig): string[] {
    const args = [
        "-p",
        String(config.port),
        "-o",
        "BatchMode=yes",
        "-o",
        `ConnectTimeout=${Math.round(SSH_CONNECT_TIMEOUT_MS / 1000)}`,
        "-o",
        "StrictHostKeyChecking=accept-new",
    ];
    // The identity file only when configured (absent = agent/default).
    if (config.keyPath) args.push("-i", config.keyPath);
    args.push(`${config.user}@${config.host}`);
    return args;
}

/** Build the full argv for one remote command — PURE. */
export function buildSshCommandArgs(config: SshConfig, command: string): string[] {
    return [...buildSshBaseArgs(config), command];
}

/** Build the scp argv for one upload (local → remote) — PURE. The
 *  optional preserveTimes flag adds -p (the SYNC feature needs it: a
 *  transfer that stamps the destination with NOW would look "changed"
 *  on the next dry run forever — preserved mtimes make the sync
 *  idempotent). */
export function buildScpArgs(config: SshConfig, localPath: string, remotePath: string, opts?: {preserveTimes?: boolean}): string[] {
    const args = [
        "-P",
        String(config.port),
        "-o",
        "BatchMode=yes",
        "-o",
        `ConnectTimeout=${Math.round(SSH_CONNECT_TIMEOUT_MS / 1000)}`,
        "-o",
        "StrictHostKeyChecking=accept-new",
    ];
    if (opts?.preserveTimes) args.push("-p");
    if (config.keyPath) args.push("-i", config.keyPath);
    args.push(localPath, `${config.user}@${config.host}:${remotePath}`);
    return args;
}

/** Build the scp argv for one DOWNLOAD (remote → local) — the mirror
 *  image of buildScpArgs; preserveTimes adds -p for the same
 *  idempotence reason. PURE. */
export function buildScpDownloadArgs(config: SshConfig, remotePath: string, localPath: string, opts?: {preserveTimes?: boolean}): string[] {
    const args = [
        "-P",
        String(config.port),
        "-o",
        "BatchMode=yes",
        "-o",
        `ConnectTimeout=${Math.round(SSH_CONNECT_TIMEOUT_MS / 1000)}`,
        "-o",
        "StrictHostKeyChecking=accept-new",
    ];
    if (opts?.preserveTimes) args.push("-p");
    if (config.keyPath) args.push("-i", config.keyPath);
    args.push(`${config.user}@${config.host}:${remotePath}`, localPath);
    return args;
}

/** Cap accumulated output at the byte limit with an honest marker —
 *  PURE (the run stream feeds it every chunk). Returns the new text
 *  plus whether the cap fired. */
export function capSshOutput(accumulated: string, chunk: string): {text: string; capped: boolean} {
    const total = accumulated + chunk;
    if (total.length <= SSH_OUTPUT_CAP_BYTES) return {text: total, capped: false};
    return {
        text: total.slice(0, SSH_OUTPUT_CAP_BYTES) + "\n[praxam] output capped at 1 MB.",
        capped: true,
    };
}

/* ── The BIDIRECTIONAL FILE SYNC (the "SSH Remote Workbench File Sync"
 *   feature) — every piece here is PURE so the unit tests can drive the
 *   planner without a network, an ssh binary, or a filesystem: the
 *   route lists both sides, feeds the planner, and only then spawns. */

/** One file on EITHER side of the sync: a RELATIVE path inside the
 *  synced roots (POSIX separators, no leading slash) plus its size and
 *  modification time. */
export interface SshSyncFileEntry {
    path: string;
    /** The file's size in bytes. */
    size: number;
    /** The file's modification time in epoch MILLISECONDS. */
    mtimeMs: number;
}

/** The last-sync BASELINE the manifest stores — one snapshot per side
 *  (deletion and both-edited detection compare each side against ITS
 *  OWN past, never against the other side). */
export interface SshSyncBaseline {
    remote: SshSyncFileEntry[];
    local: SshSyncFileEntry[];
}

/** Why one row exists — the table's REASON column. The four transfer
 *  reasons name what happened and where; the deletion reasons name the
 *  side the file vanished FROM; conflict and up-to-date need no side. */
export type SshSyncReason = "changed-remote" | "changed-local" | "new-remote" | "new-local" | "deleted-remote" | "deleted-local" | "conflict" | "up-to-date";

/** What the apply phase would DO with the row (conflict and up-to-date
 *  are never transferred — the apply skips them and says so). */
export type SshSyncDirection = "download" | "upload" | "delete-remote" | "delete-local" | "conflict" | "up-to-date";

/** One row of the dry-run table — the exact decision, both sides'
 *  evidence (size + mtime), and the reason behind it. */
export interface SshSyncPlanEntry {
    direction: SshSyncDirection;
    reason: SshSyncReason;
    /** The RELATIVE path shared by both roots. */
    path: string;
    remoteSize: number | null;
    remoteMtimeMs: number | null;
    localSize: number | null;
    localMtimeMs: number | null;
}

/** The counts the summary line and the confirmation gate read. */
export interface SshSyncPlanSummary {
    downloads: number;
    uploads: number;
    deleteRemote: number;
    deleteLocal: number;
    conflicts: number;
    upToDate: number;
}

/** The mtime slop both sides may drift within and still count as the
 *  same moment (scp preserves whole seconds; filesystems round; remote
 *  clocks skew) — configurable so the tests can be exact. */
export const SSH_SYNC_DEFAULT_MTIME_TOLERANCE_MS = 2_000;

/** The apply-phase cap — a sync that would move more files than this
 *  is refused (a mistyped directory must not become a mass copy). */
export const SSH_SYNC_MAX_TRANSFERS = 200;

/** The listing cap per side — a synced root with more files than this
 *  is refused before anything moves. */
export const SSH_SYNC_MAX_FILES = 2_000;

/** Build one side's lookup map — the LAST entry wins on a duplicated
 *  path (a listing should never duplicate; if one does, the newest
 *  evidence is the honest choice). */
function syncEntryMap(list: SshSyncFileEntry[]): Map<string, SshSyncFileEntry> {
    const map = new Map<string, SshSyncFileEntry>();
    for (const entry of list) map.set(entry.path, entry);
    return map;
}

/** Whether one side's file CHANGED since the baseline snapshot of that
 *  same side — a different size, or an mtime outside the tolerance. */
function syncSideChanged(current: SshSyncFileEntry, base: SshSyncFileEntry | undefined, tol: number): boolean {
    if (!base) return false;
    if (current.size !== base.size) return true;
    return Math.abs(current.mtimeMs - base.mtimeMs) > tol;
}

/**
 * The pure diff planner: remote listing vs local listing (plus the
 * optional last-sync baseline) → the EXACT table the dry run renders
 * and the apply phase executes. Rules, in order:
 *
 *   ▸ both sides, same size, mtimes within tolerance → up-to-date
 *   ▸ both sides, each side changed since ITS OWN baseline → conflict
 *     (a genuine both-direction edit — the sync never guesses a winner)
 *   ▸ both sides, mtimes within tolerance but sizes differ → conflict
 *     (simultaneous-looking edits the mtimes cannot rank)
 *   ▸ both sides, one newer → download (changed-remote) or upload
 *     (changed-local), the newer side wins
 *   ▸ remote only → download; new-remote, or deleted-local when the
 *     baseline says it existed locally before (the deletion propagates
 *     to the remote copy — direction delete-remote)
 *   ▸ local only → upload; new-local, or deleted-remote when the
 *     baseline says it existed remotely before (direction delete-local)
 *
 * Deterministic: rows are sorted by path, so the same inputs always
 * plan the same table. PURE — no fs, no ssh, no clock reads.
 */
export function PlanSshFileSync(remoteList: SshSyncFileEntry[], localList: SshSyncFileEntry[], baseline?: SshSyncBaseline | null, opts?: {mtimeToleranceMs?: number}): SshSyncPlanEntry[] {
    // The tolerance both the mtime ties and the baseline comparisons use.
    const tol = opts?.mtimeToleranceMs ?? SSH_SYNC_DEFAULT_MTIME_TOLERANCE_MS;
    // The three lookups every row consults.
    const remote = syncEntryMap(remoteList);
    const local = syncEntryMap(localList);
    const baseRemote = syncEntryMap(baseline?.remote ?? []);
    const baseLocal = syncEntryMap(baseline?.local ?? []);

    // Every path either side mentions (baseline-only paths — deleted on
    // both sides — have nothing left to plan and are skipped honestly).
    const paths = [...new Set([...remote.keys(), ...local.keys()])].sort();
    const plan: SshSyncPlanEntry[] = [];
    for (const path of paths) {
        const r = remote.get(path) ?? null;
        const l = local.get(path) ?? null;
        if ((r !== null) && (l !== null)) {
            // Both sides have it — the in-sync check comes first so a
            // later re-run with no changes plans nothing to move.
            if (r.size === l.size && Math.abs(r.mtimeMs - l.mtimeMs) <= tol) {
                plan.push({direction: "up-to-date", reason: "up-to-date", path, remoteSize: r.size, remoteMtimeMs: r.mtimeMs, localSize: l.size, localMtimeMs: l.mtimeMs});
                continue;
            }
            // A genuine both-direction edit — each side changed since
            // its own last-sync snapshot — is never auto-resolved.
            if (syncSideChanged(r, baseRemote.get(path), tol) && syncSideChanged(l, baseLocal.get(path), tol)) {
                plan.push({direction: "conflict", reason: "conflict", path, remoteSize: r.size, remoteMtimeMs: r.mtimeMs, localSize: l.size, localMtimeMs: l.mtimeMs});
                continue;
            }
            // Simultaneous-looking edits (mtimes tie within the
            // tolerance) with different bytes cannot be ranked.
            if (Math.abs(r.mtimeMs - l.mtimeMs) <= tol) {
                plan.push({direction: "conflict", reason: "conflict", path, remoteSize: r.size, remoteMtimeMs: r.mtimeMs, localSize: l.size, localMtimeMs: l.mtimeMs});
                continue;
            }
            // The newer side wins — the classic bidirectional rule.
            if (r.mtimeMs > l.mtimeMs) {
                plan.push({direction: "download", reason: "changed-remote", path, remoteSize: r.size, remoteMtimeMs: r.mtimeMs, localSize: l.size, localMtimeMs: l.mtimeMs});
            } else {
                plan.push({direction: "upload", reason: "changed-local", path, remoteSize: r.size, remoteMtimeMs: r.mtimeMs, localSize: l.size, localMtimeMs: l.mtimeMs});
            }
            continue;
        }
        if (r !== null) {
            // Remote only: a brand-new remote file downloads; one the
            // baseline saw locally before is a local deletion to
            // propagate (the remote copy is removed).
            if (baseLocal.get(path)) {
                plan.push({direction: "delete-remote", reason: "deleted-local", path, remoteSize: r.size, remoteMtimeMs: r.mtimeMs, localSize: null, localMtimeMs: null});
            } else {
                plan.push({direction: "download", reason: "new-remote", path, remoteSize: r.size, remoteMtimeMs: r.mtimeMs, localSize: null, localMtimeMs: null});
            }
            continue;
        }
        // Local only (l is non-null here): a brand-new local file
        // uploads; one the baseline saw remotely before is a remote
        // deletion to propagate (the local copy is removed).
        if (l === null) continue;
        if (baseRemote.get(path)) {
            plan.push({direction: "delete-local", reason: "deleted-remote", path, remoteSize: null, remoteMtimeMs: null, localSize: l.size, localMtimeMs: l.mtimeMs});
        } else {
            plan.push({direction: "upload", reason: "new-local", path, remoteSize: null, remoteMtimeMs: null, localSize: l.size, localMtimeMs: l.mtimeMs});
        }
    }
    return plan;
}

/** Count a plan into the summary the gate reads — PURE. */
export function summarizeSshSyncPlan(plan: SshSyncPlanEntry[]): SshSyncPlanSummary {
    const summary: SshSyncPlanSummary = {downloads: 0, uploads: 0, deleteRemote: 0, deleteLocal: 0, conflicts: 0, upToDate: 0};
    for (const entry of plan) {
        if (entry.direction === "download") summary.downloads += 1;
        else if (entry.direction === "upload") summary.uploads += 1;
        else if (entry.direction === "delete-remote") summary.deleteRemote += 1;
        else if (entry.direction === "delete-local") summary.deleteLocal += 1;
        else if (entry.direction === "conflict") summary.conflicts += 1;
        else summary.upToDate += 1;
    }
    return summary;
}

/** The count of rows the apply phase would ACT on (conflicts and
 *  up-to-date rows never move) — the confirmation gate's number. */
export function countSshSyncTransfers(summary: SshSyncPlanSummary): number {
    return summary.downloads + summary.uploads + summary.deleteRemote + summary.deleteLocal;
}

/** Normalize a manifest read back from disk into a baseline — null
 *  when the shape is wrong (a corrupt manifest degrades to the honest
 *  no-baseline first-sync behavior: nothing is deleted, everything
 *  new). PURE. */
export function normalizeSshSyncBaseline(raw: unknown): SshSyncBaseline | null {
    if (typeof raw !== "object" || raw === null) return null;
    const r = raw as Record<string, unknown>;
    if (!Array.isArray(r.remote) || !Array.isArray(r.local)) return null;
    /** Coerce one side's array of raw entries. */
    const coerceList = (list: unknown[]): SshSyncFileEntry[] | null => {
        const out: SshSyncFileEntry[] = [];
        for (const item of list) {
            if (typeof item !== "object" || item === null) return null;
            const e = item as Record<string, unknown>;
            if (typeof e.path !== "string" || typeof e.size !== "number" || typeof e.mtimeMs !== "number") return null;
            if (!e.path || e.size < 0 || !Number.isFinite(e.mtimeMs)) return null;
            out.push({path: e.path, size: e.size, mtimeMs: e.mtimeMs});
        }
        return out;
    };
    const remote = coerceList(r.remote);
    const local = coerceList(r.local);
    if (!remote || !local) return null;
    return {remote, local};
}

/** Parse the remote listing command's output — GNU find's
 *  `-printf "%P\t%s\t%T@"` (relative path, size, mtime in fractional
 *  epoch SECONDS) — into entries. Every line that does not parse is
 *  COUNTED in skipped (a skipped line means a missing file in the
 *  listing, which the planner would then mistake for a deletion — the
 *  route refuses the whole sync when skipped > 0 instead of guessing).
 *  PURE. */
export function parseSshFindOutput(text: string): {entries: SshSyncFileEntry[]; skipped: number} {
    const entries: SshSyncFileEntry[] = [];
    let skipped = 0;
    for (const line of text.split("\n")) {
        const clean = line.replace(/\r$/, "");
        if (clean.trim() === "") continue;
        const parts = clean.split("\t");
        if (parts.length !== 3) {
            skipped += 1;
            continue;
        }
        const path = parts[0];
        const size = Number(parts[1]);
        const mtimeSeconds = Number(parts[2]);
        // A path must be relative, non-empty, and free of traversal
        // segments — anything else is evidence the line is not a real
        // listing row (the route refuses rather than mis-plan).
        const segments = path.split("/");
        if (!path || path.startsWith("/") || size < 0 || !Number.isFinite(size) || !Number.isFinite(mtimeSeconds) || segments.some((segment) => segment === "" || segment === "." || segment === "..")) {
            skipped += 1;
            continue;
        }
        entries.push({path, size: Math.round(size), mtimeMs: Math.round(mtimeSeconds * 1000)});
    }
    return {entries, skipped};
}

/** Validate a remote directory / file path that gets EMBEDDED in a
 *  remote shell command (the sync listing, the checksum probe, the
 *  mkdir and the rm): the plain validateSshPath rules PLUS no glob or
 *  bracket characters — a "~"-relative path must stay UNQUOTED for the
 *  remote shell to expand the tilde, so nothing that a shell could
 *  expand may ride along. Trailing slashes are folded away. PURE. */
export function validateSshSyncPath(raw: unknown): string | null {
    const p = validateSshPath(raw);
    if (!p) return null;
    if (!/^[A-Za-z0-9._~/-]+$/.test(p)) return null;
    if (p.length > 1 && p.endsWith("/")) return p.slice(0, -1);
    return p;
}

/** Embed one VALIDATED (validateSshSyncPath) remote path into a remote
 *  shell command — "~"-relative paths stay unquoted (the remote shell
 *  expands ~ only outside quotes); every other path is double-quoted
 *  (its charset can never close the quote). PURE. */
function embedRemotePath(remotePath: string): string {
    return remotePath.startsWith("~") ? remotePath : `"${remotePath}"`;
}

/** Build the one remote command that lists a synced remote directory:
 *  every non-hidden file with its relative path, size and mtime — the
 *  `find` GNU coreutils provide (Linux remotes; a BSD/macOS remote
 *  fails -printf and the route says so honestly instead of guessing).
 *  The hidden-entry pruning uses -mindepth 1 so the DIRECTORY ITSELF
 *  may be hidden (syncing ~/.config must not yield an empty listing —
 *  an empty listing would masquerade as a wall of deletions), and it
 *  prunes hidden entries BELOW the root exactly like the local walk.
 *  PURE. */
export function buildSshFindCommand(remoteDir: string): string {
    return `find ${embedRemotePath(remoteDir)} -mindepth 1 -name ".*" -prune -o -type f -printf "%P\\t%s\\t%T@\\n"`;
}

/** Build the one remote command the DOWNLOAD dry-run comparison uses:
 *  whether the file exists, its exact byte size (POSIX wc), and its
 *  sha256 (sha256sum, with shasum -a 256 as the BSD fallback) — the
 *  two facts the overwrite gate compares. PURE. */
export function buildSshChecksumCommand(remotePath: string): string {
    const target = embedRemotePath(remotePath);
    return `if [ ! -f ${target} ]; then printf "XFER_MISSING\\n"; else printf "XFER_SIZE %s\\n" "$(wc -c < ${target})"; sum="$(sha256sum ${target} 2>/dev/null | cut -d" " -f1)"; if [ -z "$sum" ]; then sum="$(shasum -a 256 ${target} 2>/dev/null | cut -d" " -f1)"; fi; printf "XFER_SHA %s\\n" "$sum"; fi`;
}

/** Parse the checksum probe's output — PURE. missing=true when the
 *  remote file does not exist; sizeBytes/sha256 are null when the
 *  remote host could not produce them (the gate then refuses). */
export function parseSshChecksumOutput(text: string): {missing: boolean; sizeBytes: number | null; sha256: string | null} {
    if (/^XFER_MISSING\b/m.test(text)) return {missing: true, sizeBytes: null, sha256: null};
    const sizeMatch = /^XFER_SIZE (\d+)\s*$/m.exec(text);
    const shaMatch = /^XFER_SHA ([0-9a-f]{64})\s*$/m.exec(text);
    return {
        missing: false,
        sizeBytes: sizeMatch ? Number(sizeMatch[1]) : null,
        sha256: shaMatch ? shaMatch[1] : null,
    };
}

/** Build the remote command that creates the missing PARENT
 *  directories for uploads (scp refuses to invent them) — one call for
 *  the whole batch; every directory comes from validateSshSyncPath so
 *  nothing shell-hostile can ride along. PURE. */
export function buildSshMkdirCommand(remoteDirs: string[]): string {
    const quoted = remoteDirs.map((dir) => embedRemotePath(dir)).join(" ");
    return `mkdir -p ${quoted}`;
}

/** Build the remote command that removes ONE synced file (a deletion
 *  the plan propagated from the other side — always inside the synced
 *  remote root, always a validateSshSyncPath-validated absolute
 *  path). PURE. */
export function buildSshRmCommand(remotePath: string): string {
    return `rm -f ${embedRemotePath(remotePath)}`;
}
