/**
 * server-trust.ts — the SERVER-SIDE mirror of the workspace-trust
 * decision (#90).
 *
 * THE GAP: workspace trust was client-side only (localStorage in
 * lib/workspace-trust.ts). The UI gates its Run / Debug / Terminal
 * buttons on it, but the spawn-capable routes (/api/run, /api/term,
 * /api/debug, /api/hierarchy's Python walker, /api/git-file-ages's
 * git, …) never saw the decision — any direct API caller sailed past
 * the gate the moment it knew the URL.
 *
 * THE MIRROR: whenever the client RECORDS a decision, it also POSTs
 * {root, trusted} to /api/trust (fire-and-forget; see
 * lib/workspace-trust.ts) and the dialog re-syncs the standing
 * decision once per boot. This module keeps that decision in an
 * in-memory map {root → {trusted, at}}.
 *
 * FAIL-OPEN BY DESIGN: serverTrustAllows(root) returns true when
 * there is NO entry (a fresh checkout, an API-only caller, a server
 * restart — the mirror is volatile) or the entry says trusted:true.
 * It returns false ONLY for an explicit trusted:false entry — a
 * deliberate "Keep restricted" decision the server enforces too.
 * This is the same trust level the app has always shipped: the gate
 * tightens exactly one notch (declined workspaces) and never breaks
 * the localhost-first, single-user flows that never recorded a
 * decision.
 *
 * THE STORE is anchored on globalThis (the codebase's pattern for
 * cross-bundle server state — api/collab, lint, git-diff caches) so
 * the /api/trust route and every gated route share ONE map even
 * though Next.js bundles each route separately. All helpers are pure
 * over an injectable store (+ injectable now) for the unit tests in
 * __tests__/server-trust.test.ts.
 */
import {NextResponse} from "next/server";

/** One root's mirrored decision. */
export interface ServerTrustEntry {
    trusted: boolean;
    /** epoch ms of the mirrored decision (audit/debug aid). */
    at: number;
}

/** root → mirrored decision. */
export type ServerTrustStore = Map<string, ServerTrustEntry>;

/** A fresh isolated store (tests inject this). */
export function createServerTrustStore(): ServerTrustStore {
    return new Map();
}

const SHARED_STORE_KEY = "__praxamServerTrust";

/** The process-wide store shared by /api/trust and the gated routes
 *  (globalThis so every route bundle sees ONE map — see header). */
export function sharedServerTrustStore(): ServerTrustStore {
    const g = globalThis as typeof globalThis & {[k: string]: unknown};
    if (!(g[SHARED_STORE_KEY] instanceof Map)) {
        g[SHARED_STORE_KEY] = createServerTrustStore();
    }
    return g[SHARED_STORE_KEY] as ServerTrustStore;
}

/** Record (or overwrite) one root's mirrored decision. */
export function recordServerTrust(
    root: string,
    trusted: boolean,
    store: ServerTrustStore = sharedServerTrustStore(),
    now: number = Date.now()
): void {
    store.set(root, {trusted, at: now});
}

/**
 * The gate predicate — FAIL-OPEN: no entry or trusted:true → true;
 * only an explicit trusted:false entry → false. (Rationale in the
 * header comment.)
 */
export function serverTrustAllows(
    root: string,
    store: ServerTrustStore = sharedServerTrustStore()
): boolean {
    const entry = store.get(root);
    if (!entry) return true; // never decided (fresh checkout / restart / API caller)
    return entry.trusted !== false;
}

/** The shared 403 body every gated route returns. */
export const RESTRICTED_WORKSPACE_ERROR =
    "Workspace is in restricted mode (trust was declined). Mark the workspace as trusted to enable this.";

/**
 * The ~4-line gate the spawn-capable routes call at the top of their
 * handlers: null = allowed, a ready 403 Response = the root carries
 * an explicit "Keep restricted" decision.
 */
export function workspaceTrustGate(
    root: string,
    store: ServerTrustStore = sharedServerTrustStore()
): Response | null {
    if (serverTrustAllows(root, store)) return null;
    return NextResponse.json({ok: false, error: RESTRICTED_WORKSPACE_ERROR}, {status: 403});
}

/** Test hook — empty the shared store. */
export function resetServerTrustForTests(): void {
    sharedServerTrustStore().clear();
}
