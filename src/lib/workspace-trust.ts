/**
 * workspace-trust.ts — the per-workspace trust decision (parity with VS
 * Code's Workspace Trust): a workspace (project root) starts RESTRICTED
 * until the user explicitly trusts it. Restricted mode gates every
 * code-execution entry point (Run, Debug, Console kernel, pip install)
 * behind the trust dialog — file browsing/editing stay open.
 *
 * Storage: one JSON doc under `praxam.workspace-trust`, keyed by the
 * project root's absolute path (from /api/workspace-info), so two
 * different checkouts on the same machine decide independently. On top
 * of the raw path key, every decision is ALSO recorded under a stable
 * project identity (`project:<id>` — the `.praxam/project-id` file that
 * travels with the folder): moving or cloning the folder keeps the
 * decision, brand-new folders still prompt (#68).
 *
 * Doc shape (v2): { v: 2, entries: {root → decision}, dismissals:
 * {root → epoch ms} }. Docs written by older builds (a flat root →
 * decision map, no wrapper) parse fine — they migrate on read (#67).
 *
 * A "later" dismissal (Esc / the X) is PERSISTED per root and arms a
 * cooldown: the dialog's auto-open stays quiet while the last
 * dismissal is younger than TRUST_DISMISSAL_COOLDOWN_MS (24h). An
 * explicit decision clears the dismissal; a manual open (a gate
 * failure, Settings ▸ Review) is never blocked (#67).
 *
 * Every decision, dismissal and adoption is appended to a capped audit
 * log (100 entries, oldest dropped) under
 * `praxam.workspace-trust-log` (#71).
 *
 * Pure localStorage I/O — unit-testable with a jsdom-less mock by
 * injecting the storage (the tests use the real localStorage shim).
 */

// (No external imports — pure localStorage I/O plus ONE fire-and-
//  forget server sync (below) so the whole module stays unit-testable
//  with a jsdom localStorage shim; see __tests__/workspace-trust.test.ts.)

/** One workspace's decision. */
export interface WorkspaceTrustEntry {
    trusted: boolean;
    /** epoch ms of the decision (re-decisions overwrite). */
    decidedAt: number;
    /** The root path the decision was recorded for (audit/debug aid). */
    root: string;
}

export const WORKSPACE_TRUST_KEY = "praxam.workspace-trust";
export const WORKSPACE_TRUST_LOG_KEY = "praxam.workspace-trust-log";

/**
 * How long a "later" dismissal silences the dialog's AUTO-open (#67).
 * 24 hours — long enough that a deliberate "not now" isn't nagged on
 * every session, short enough that an undecided workspace resurfaces
 * the next day. Manual opens (execution gates, Settings ▸ Review) are
 * NEVER subject to the cooldown.
 */
export const TRUST_DISMISSAL_COOLDOWN_MS = 24 * 60 * 60 * 1000;

/** The audit log's cap — beyond this the OLDEST entries drop (#71). */
export const TRUST_LOG_CAP = 100;

/** How many recent log entries the dialog's "Recent decisions" shows. */
export const TRUST_LOG_DIALOG_ROWS = 6;

/**
 * A project identity's shape: 1–64 chars of [A-Za-z0-9_-] — what a
 * crypto.randomUUID() (and any hand-authored id) must fit to be
 * accepted as a trust key. Pure, shared by the API routes and the
 * client (#68).
 */
export const PROJECT_ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;

/** Type guard — a valid `.praxam/project-id` payload. */
export function isValidProjectId(v: unknown): v is string {
    return typeof v === "string" && PROJECT_ID_PATTERN.test(v);
}

/** The storage key a project identity's decision lives under. */
export function projectTrustKey(projectId: string): string {
    return `project:${projectId}`;
}

/**
 * Pure cooldown math (#67): is a dismissal recorded at `dismissedAt`
 * still suppressing the auto-open at `now`? Absent/invalid timestamps
 * never suppress; a future timestamp (clock skew) counts as cooling —
 * the conservative side.
 */
export function isDismissalInCooldown(
    dismissedAt: number | undefined | null,
    now: number
): boolean {
    if (typeof dismissedAt !== "number" || !Number.isFinite(dismissedAt) || dismissedAt <= 0) {
        return false;
    }
    return now - dismissedAt < TRUST_DISMISSAL_COOLDOWN_MS;
}

/** One audit-log row (#71). */
export interface TrustLogEntry {
    root: string;
    projectId?: string;
    trusted: boolean;
    /** ISO timestamp of the event. */
    at: string;
    source: "decision" | "dismissal" | "adopted";
}

/**
 * The stored doc (v2). `entries` holds the decisions (path keys AND
 * `project:<id>` keys); `dismissals` holds the per-root "later"
 * timestamps. Older builds wrote a flat root → decision map — parsed
 * as v1 and migrated on read (see parseStoredDoc).
 */
export interface StoredTrustDoc {
    v: 2;
    entries: Record<string, WorkspaceTrustEntry>;
    dismissals: Record<string, number>;
}

const EMPTY_DOC: StoredTrustDoc = {v: 2, entries: {}, dismissals: {}};

/**
 * Parse a stored doc. Backward compatible (#67/#68): a v1 payload (the
 * old flat `{root: {trusted, decidedAt, root}}` map — no wrapper) loads
 * as entries with no dismissals; a v2 wrapper loads as written;
 * anything corrupt loads empty. Pure.
 */
export function parseStoredDoc(raw: string | null): StoredTrustDoc {
    if (!raw) return {...EMPTY_DOC, entries: {}, dismissals: {}};
    try {
        const parsed: unknown = JSON.parse(raw);
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            return {...EMPTY_DOC, entries: {}, dismissals: {}};
        }
        const doc = parsed as {
            v?: unknown;
            entries?: unknown;
            dismissals?: unknown;
        };
        // v2 wrapper — recognized by the `entries` object (a v1 doc's
        // keys are absolute paths, never the literal "entries").
        if (doc.entries && typeof doc.entries === "object" && !Array.isArray(doc.entries)) {
            const entries = doc.entries as Record<string, WorkspaceTrustEntry>;
            const dismissals =
                doc.dismissals && typeof doc.dismissals === "object" && !Array.isArray(doc.dismissals)
                    ? (doc.dismissals as Record<string, number>)
                    : {};
            return {v: 2, entries, dismissals};
        }
        // v1 — the flat root → decision map older builds wrote.
        return {v: 2, entries: parsed as Record<string, WorkspaceTrustEntry>, dismissals: {}};
    } catch {
        return {...EMPTY_DOC, entries: {}, dismissals: {}};
    }
}

/** Client-side module cache of the parsed doc. */
let cache: StoredTrustDoc | null = null;

function ensureCache(): StoredTrustDoc {
    if (cache !== null) return cache;
    let next: StoredTrustDoc = {v: 2, entries: {}, dismissals: {}};
    if (typeof window !== "undefined") {
        try {
            const raw = window.localStorage.getItem(WORKSPACE_TRUST_KEY);
            next = parseStoredDoc(raw);
        } catch {
            next = {v: 2, entries: {}, dismissals: {}};
        }
    }
    cache = next;
    return next;
}

function persist(): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(WORKSPACE_TRUST_KEY, JSON.stringify(cache ?? {}));
    } catch {
        /* private mode / quota — the in-memory view still works */
    }
    window.dispatchEvent(new CustomEvent("praxam:trust-changed"));
}

/* ─── Audit log (#71) ──────────────────────────────────────────── */

function readLogRaw(): TrustLogEntry[] {
    if (typeof window === "undefined") return [];
    try {
        const raw = window.localStorage.getItem(WORKSPACE_TRUST_LOG_KEY);
        const parsed = raw ? JSON.parse(raw) : null;
        return Array.isArray(parsed) ? (parsed as TrustLogEntry[]) : [];
    } catch {
        return [];
    }
}

/**
 * Append one audit row, capped at TRUST_LOG_CAP (the OLDEST entries
 * drop). Never throws — the log is best-effort bookkeeping.
 */
function appendTrustLog(entry: TrustLogEntry): void {
    if (typeof window === "undefined") return;
    try {
        const log = readLogRaw();
        log.push(entry);
        while (log.length > TRUST_LOG_CAP) log.shift();
        window.localStorage.setItem(WORKSPACE_TRUST_LOG_KEY, JSON.stringify(log));
    } catch {
        /* private mode / quota — the decision itself already persisted */
    }
}

/**
 * The audit log, NEWEST first (index 0 = the most recent event). The
 * dialog renders the first TRUST_LOG_DIALOG_ROWS rows.
 */
export function readTrustLog(): TrustLogEntry[] {
    return readLogRaw().reverse();
}

/** Wipe the audit log (Settings ▸ review / privacy). */
export function clearTrustLog(): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.removeItem(WORKSPACE_TRUST_LOG_KEY);
    } catch {
        /* ignore */
    }
}

/* ─── The decision store ───────────────────────────────────────── */

/** The three states a surface can be in. */
export type WorkspaceTrustStatus = "undecided" | "trusted" | "restricted";

/** Read-only view for one root (never mutates). */
export function getWorkspaceTrustStatus(root: string): WorkspaceTrustStatus {
    const entry = ensureCache().entries[root];
    if (!entry) return "undecided";
    return entry.trusted ? "trusted" : "restricted";
}

/**
 * Record a decision for one root. Idempotent; fires trust-changed.
 * The optional `projectId` (the `.praxam/project-id` identity, #68)
 * double-keys the decision under `project:<id>` so it survives a
 * move/clone, and the decision clears any pending dismissal (#67).
 * Every call appends to the audit log (#71).
 */
export function setWorkspaceTrust(root: string, trusted: boolean, projectId?: string): void {
    const doc = ensureCache();
    const decidedAt = Date.now();
    const entry: WorkspaceTrustEntry = {trusted, decidedAt, root};
    doc.entries[root] = entry;
    // An explicit decision supersedes the "later" dismissal (#67).
    delete doc.dismissals[root];
    const identity = projectId !== undefined && isValidProjectId(projectId) ? projectId : null;
    if (identity) {
        doc.entries[projectTrustKey(identity)] = {...entry, root: projectTrustKey(identity)};
    }
    persist();
    appendTrustLog({
        root,
        projectId: identity ?? undefined,
        trusted,
        at: new Date(decidedAt).toISOString(),
        source: "decision",
    });
    // #90 — mirror the decision to the server (fire-and-forget; never
    // throws) so the spawn-capable routes enforce it too.
    syncWorkspaceTrustToServer(root, trusted);
}

/** Forget a root's decision (Settings ▸ "Review workspace trust").
 * When the project identity is known, its double-keyed decision goes
 * too — otherwise the next load would adopt it right back. */
export function clearWorkspaceTrust(root: string, projectId?: string): void {
    const doc = ensureCache();
    let touched = false;
    if (root in doc.entries) {
        delete doc.entries[root];
        touched = true;
    }
    if (projectId !== undefined && isValidProjectId(projectId)) {
        const key = projectTrustKey(projectId);
        if (key in doc.entries) {
            delete doc.entries[key];
            touched = true;
        }
    }
    if (root in doc.dismissals) {
        delete doc.dismissals[root];
        touched = true;
    }
    if (touched) persist();
}

/** All recorded decisions (the settings row's list — path keys only;
 *  the internal `project:<id>` double-keys are bookkeeping, not rows). */
export function listWorkspaceTrust(): Array<{ root: string } & WorkspaceTrustEntry> {
    return Object.entries(ensureCache().entries)
        .filter(([root]) => !root.startsWith("project:"))
        .map(([root, e]) => ({...e, root}));
}

/* ─── Dismissals (#67) ─────────────────────────────────────────── */

/** Record a "later" dismissal (Esc / the X) for one root. The dialog's
 *  AUTO-open stays quiet for TRUST_DISMISSAL_COOLDOWN_MS; a decision
 *  clears it. Appends to the audit log (#71). */
export function recordTrustDismissal(root: string): void {
    const doc = ensureCache();
    doc.dismissals[root] = Date.now();
    persist();
    appendTrustLog({
        root,
        trusted: false,
        at: new Date(doc.dismissals[root]).toISOString(),
        source: "dismissal",
    });
}

/** The root's last dismissal timestamp, if any (read-only). */
export function getTrustDismissal(root: string): number | undefined {
    const at = ensureCache().dismissals[root];
    return typeof at === "number" && Number.isFinite(at) ? at : undefined;
}

/* ─── Project identity (#68) ───────────────────────────────────── */

/**
 * Adoption: the folder moved/renamed/cloned (new path, same
 * `.praxam/project-id`), the path key is undecided but the identity
 * carries a decision — copy it under the path key. Fires trust-changed
 * and appends an "adopted" audit row. Returns true when a decision was
 * adopted; false when there was nothing to adopt (or the root already
 * decided — the path's own decision always wins). Best-effort: never
 * throws.
 */
export function adoptProjectTrust(root: string, projectId: string): boolean {
    try {
        if (!isValidProjectId(projectId)) return false;
        const doc = ensureCache();
        if (doc.entries[root]) return false;
        const projectEntry = doc.entries[projectTrustKey(projectId)];
        if (!projectEntry) return false;
        doc.entries[root] = {...projectEntry, root};
        // Adopting IS deciding — a pending dismissal is moot now.
        delete doc.dismissals[root];
        persist();
        appendTrustLog({
            root,
            projectId,
            trusted: projectEntry.trusted,
            at: new Date().toISOString(),
            source: "adopted",
        });
        return true;
    } catch {
        return false;
    }
}

/**
 * Backfill: the decision was recorded under the path key BEFORE the
 * project identity existed (the id file is minted lazily at decision
 * time); copy the standing decision under the identity key so it
 * travels with the folder from now on. No audit row — this is the SAME
 * decision, not a new one. Returns true when the link was written.
 * Best-effort: never throws.
 */
export function linkWorkspaceTrustProject(root: string, projectId: string): boolean {
    try {
        if (!isValidProjectId(projectId)) return false;
        const doc = ensureCache();
        const entry = doc.entries[root];
        if (!entry) return false;
        const key = projectTrustKey(projectId);
        if (doc.entries[key]) return false; // already linked
        doc.entries[key] = {...entry, root: key};
        persist();
        return true;
    } catch {
        return false;
    }
}

/**
 * The execution GATE every code-executing surface calls. Returns true
 * when the workspace is trusted; when undecided/restricted it returns
 * false and the CALLER opens the dialog (the dialog records the
 * decision; the user retries the action afterwards).
 */
export function workspaceAllowsExecution(root: string): boolean {
    return getWorkspaceTrustStatus(root) === "trusted";
}

/** Test hook — drop the cache + storage (both docs). */
export function resetWorkspaceTrustForTests(): void {
    cache = null;
    if (typeof window !== "undefined") {
        try {
            window.localStorage.removeItem(WORKSPACE_TRUST_KEY);
            window.localStorage.removeItem(WORKSPACE_TRUST_LOG_KEY);
        } catch {
            /* ignore */
        }
    }
}

/* ─── Server-side mirror sync (#90) ───────────────────────────── */

/**
 * Best-effort POST of one decision to /api/trust so the spawn-capable
 * routes can enforce an explicit "Keep restricted" server-side too
 * (lib/server-trust.ts — fail-open: nothing recorded means allowed).
 *
 * Fire-and-forget by contract: SSR-safe (no window → no-op) and it
 * NEVER throws or rejects — a dropped sync just leaves the server
 * mirror at its previous state, which fail-open semantics already
 * handle. The dialog ALSO calls this once per boot to re-sync a
 * standing decision after a server restart.
 */
export function syncWorkspaceTrustToServer(root: string, trusted: boolean): void {
    if (typeof window === "undefined") return; // SSR / tests without a DOM
    try {
        void fetch("/api/trust", {
            method: "POST",
            headers: {"Content-Type": "application/json"},
            body: JSON.stringify({root, trusted}),
        }).catch(() => undefined);
    } catch {
        /* fetch unavailable / invalid URL — the server mirror stays
         * fail-open, exactly like an undecided workspace */
    }
}
