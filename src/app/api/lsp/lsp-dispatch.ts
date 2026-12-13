/**
 * lsp-dispatch.ts — the ONE language-gated dispatcher behind every
 * /api/lsp/* route (#22/#29/#31/#32).
 *
 * The split-brain bug this module kills: /api/lsp/document used to
 * forward EVERY open/change/close to the PYRIGHT manager (which opens
 * any doc with languageId ?? "python"), while the per-feature routes
 * separately didOpen'd the same uri into the generic sidecar — two
 * servers, one document, and the sidecar never saw a didClose. Now
 * every route resolves the owner through lspDispatchFor (pure, unit
 * tested in lsp-sidecar.test.ts) and talks to EXACTLY ONE manager:
 *
 *   python              → PyrightLspManager (interpreter-bound)
 *   go / ts / rust      → GenericSidecarManager (lsp-sidecar.ts)
 *   disabled group      → {kind: "off"} — the route answers
 *                         available:false without spawning anything
 *   non-LSP language    → {kind: "none"} — the route 400s (the
 *                         resolver only lets LSP languages through,
 *                         so this is a defensive branch)
 *
 * The per-server toggles (#31/#32) arrive on the WIRE because settings
 * are browser-local: the client sends `lspOff` (the disabled server
 * ids) as a body field on POST routes and a query param on GET routes
 * — parseLspToggles below accepts both shapes.
 */

import {
    type LspServerToggles,
    lspDispatchFor,
} from "@/lib/lsp-server-registry";
import {getSidecarManager, type GenericSidecarManager} from "@/lib/lsp-sidecar";
import {getPyrightLspManager, type PyrightLspManager} from "@/lib/pyright-lsp";

/** The ids a client may list in `lspOff` (anything else is ignored). */
const KNOWN_OFF_IDS = new Set(["python", "go", "typescript", "rust", "javascriptTypescript"]);

/** Normalize a raw `lspOff` value (string[] from a JSON body, a
 *  comma-separated string from a query param) to the known ids. */
function normalizeLspOff(raw: unknown): string[] {
    // The comma-separated form (query params / lenient bodies).
    if (typeof raw === "string") {
        return raw.split(",").map((s) => s.trim()).filter((s) => KNOWN_OFF_IDS.has(s));
    }
    // The array form (POST bodies).
    if (Array.isArray(raw)) {
        return raw.filter((s): s is string => typeof s === "string" && KNOWN_OFF_IDS.has(s));
    }
    // Absent / malformed — no disabled servers.
    return [];
}

/** Parse the wire toggles from a POST body (`lspOff` field). */
export function lspTogglesFromBody(body: unknown): LspServerToggles {
    // Absent body — defaults.
    if (!body || typeof body !== "object") return {};
    return togglesFrom(normalizeLspOff((body as Record<string, unknown>).lspOff));
}

/** Parse the wire toggles from a GET's query params (`lspOff` or
 *  `off` — the status route uses the shorter form). */
export function lspTogglesFromParams(params: URLSearchParams): LspServerToggles {
    // Either spelling, the comma-separated form only.
    const raw = params.get("lspOff") ?? params.get("off") ?? "";
    return togglesFrom(normalizeLspOff(raw));
}

/** The shared id → toggles mapping (mirrors the client's
 *  togglesFromLspOff in pyright-client.ts). */
function togglesFrom(off: string[]): LspServerToggles {
    // Defaults.
    if (off.length === 0) return {};
    const toggles: LspServerToggles = {};
    if (off.includes("python")) toggles.python = false;
    if (off.includes("go")) toggles.go = false;
    if (off.includes("typescript")) toggles.typescript = false;
    if (off.includes("rust")) toggles.rust = false;
    if (off.includes("javascriptTypescript")) toggles.javascriptTypescript = false;
    return toggles;
}

/** A resolved manager pairing: exactly one manager owns the document. */
export type LspManagerFor =
    | {kind: "pyright"; manager: PyrightLspManager}
    | {kind: "sidecar"; manager: GenericSidecarManager}
    /** The language's server group is OFF (#31/#32) — answer
     *  available:false, spawn nothing. */
    | {kind: "off"}
    /** Not an LSP language — the caller rejects the request. */
    | {kind: "none"};

/** Resolve which manager owns `fileName` under `toggles` (#22/#29).
 *  Pure wiring around the registry's lspDispatchFor — no spawning. */
export function lspManagerFor(fileName: string, toggles?: LspServerToggles): LspManagerFor {
    // The single source of truth decides.
    const dispatch = lspDispatchFor(fileName, toggles);
    if (dispatch.kind === "pyright") return {kind: "pyright", manager: getPyrightLspManager()};
    if (dispatch.kind === "sidecar") return {kind: "sidecar", manager: getSidecarManager(dispatch.spec)};
    if (dispatch.kind === "off") return {kind: "off"};
    return {kind: "none"};
}
