/**
 * lsp-server-registry.ts — which language server owns which file
 * extension, and the dispatcher the /api/lsp/* routes call.
 *
 * Python stays on the EXISTING PyrightLspManager (interpreter-bound,
 * unchanged). Go / TypeScript / Rust go through the generic sidecar
 * (lsp-sidecar.ts) — same pipe (JSON-RPC over stdio), same routes,
 * same client contract; a missing server degrades to the built-in
 * regex features exactly like an absent pyright does.
 *
 * The tsserver note: tsserver's native protocol is NOT LSP — the
 * standard LSP wrapper is typescript-language-server (npm). That
 * wrapper is what this registry spawns; it needs tsserver (ships with
 * any typescript install) behind it.
 *
 * ── Per-server toggles ────────────────────────────────
 * Settings are browser-local (localStorage + the project file the
 * client merges in), so the server cannot read them on its own: the
 * client forwards the RESOLVED toggles with every /api/lsp request
 * (body fields on POST, query flags on GET — see app/api/lsp/lsp-dispatch.ts)
 * and gates client-side too (use-pyright-lsp skips disabled languages
 * entirely). lspLanguageForFile/lspDispatchFor below are the SINGLE
 * source of truth for the mapping; both run identically on the client
 * (the hook decodes the file name from its slug) and on the server.
 */

/** The language a file belongs to (for server dispatch). */
export type LspLanguageId = "python" | "go" | "typescript" | "rust" | null;

/**
 * The per-server enable toggles. Every field defaults to
 * TRUE; `false` means the user switched that server group off. Kept
 * boolean-only so it survives a JSON round-trip through query params
 * unchanged.
 */
export interface LspServerToggles {
    /** The Python group (pyright). */
    python?: boolean;
    /** The Go group (gopls). */
    go?: boolean;
    /** The TypeScript group (typescript-language-server / tsserver). */
    typescript?: boolean;
    /** The Rust group (rust-analyzer). */
    rust?: boolean;
    /** .js/.jsx/.mjs/.cjs ride the TypeScript server (default
     *  true — tsserver handles JS too). False = plain-JS files get NO
     *  language server (the built-in regex features stay). */
    javascriptTypescript?: boolean;
}

/** Map a file name to its server language. Pure.
 *
 *  `toggles` (optional, default-all-on) narrows the answer the same
 *  way the routes do: a disabled server's files map to null, and with
 *  javascriptTypescript off the .js family maps to null too. */
export function lspLanguageForFile(fileName: string, toggles?: LspServerToggles): LspLanguageId {
    const ext = fileName.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
    switch (ext) {
        case "py":
        case "pyw":
            return toggles?.python === false ? null : "python";
        case "go":
            return toggles?.go === false ? null : "go";
        case "ts":
        case "tsx":
        case "mts":
        case "cts":
            return toggles?.typescript === false ? null : "typescript";
        case "js":
        case "jsx":
        case "mjs":
        case "cjs":
            // tsserver handles JS too — but only while the user keeps
            // that pairing on (".js always mapped to typescript
            // with no opt-out").
            if (toggles?.typescript === false) return null;
            return toggles?.javascriptTypescript === false ? null : "typescript";
        case "rs":
            return toggles?.rust === false ? null : "rust";
        default:
            return null;
    }
}

import {type LspServerSpec} from "@/lib/lsp-sidecar";

/** The specs for the generic sidecar (python is NOT here — it has its
 *  own manager; see lspLanguageForFile + the route dispatcher). */
export const GENERIC_LSP_SERVERS: LspServerSpec[] = [
    {
        id: "gopls",
        label: "gopls",
        extensions: [".go"],
        languageId: "go",
        installHint: "Install it with: go install golang.org/x/tools/gopls@latest",
        commands: [["gopls"]],
        // The per-server memory budget (the crash-budgeted sidecar contract):
        // gopls trims toward GOMEMLIMIT (a Go soft limit) instead of ballooning.
        memoryBudgetMb: 2048,
    },
    {
        id: "typescript-language-server",
        label: "typescript-language-server (tsserver)",
        extensions: [".ts", ".tsx", ".js", ".jsx", ".mts", ".cts", ".mjs", ".cjs"],
        languageId: "typescript",
        installHint: "Install it with: npm install -g typescript typescript-language-server",
        commands: [["typescript-language-server", "--stdio"], ["npx", "--no-install", "typescript-language-server", "--stdio"]],
        // tsserver is a Node program: the budget rides NODE_OPTIONS --max-old-space-size.
        memoryBudgetMb: 4096,
        nodeBased: true,
    },
    {
        id: "rust-analyzer",
        label: "rust-analyzer",
        extensions: [".rs"],
        languageId: "rust",
        installHint: "Install it from rustup (rustup component add rust-analyzer) or your package manager",
        commands: [["rust-analyzer"]],
        // rust-analyzer exposes no supported heap cap — the budget stays
        // unenforced and the auto-restart backoff owns its recovery.
    },
];

/** The pyright row's stable id (the status block's first row). */
export const PYRIGHT_SERVER_ID = "pyright";

/** One row of the /api/lsp/status `servers` array + the diagnostics
 *  panel's "Language servers" block. */
export interface LspServerStatusRow {
    id: string;
    /** The registry's human label for the row. */
    label: string;
    state: "stopped" | "starting" | "running" | "ready" | "failed" | "unavailable" | "off";
    reason: string | null;
    serverVersion: string | null;
}

/** Human labels for the status rows (id → "name (languages)"). */
export const LSP_SERVER_LABELS: Record<string, string> = {
    [PYRIGHT_SERVER_ID]: "pyright (Python)",
    gopls: "gopls (Go)",
    "typescript-language-server": "typescript-language-server (TypeScript / JavaScript)",
    "rust-analyzer": "rust-analyzer (Rust)",
};

/** What owns a file under the toggles — the decision every /api/lsp
 *  route shares (exactly ONE server per document). */
export type LspDispatch =
    | {kind: "pyright"; language: "python"}
    | {kind: "sidecar"; language: "go" | "typescript" | "rust"; spec: LspServerSpec}
    /** The file's language is known but its server group is OFF. */
    | {kind: "off"; language: LspLanguageId}
    /** Not an LSP language at all (markdown, plain text, …). */
    | {kind: "none"};

/** Resolve which manager owns `fileName` under `toggles`. Pure — the
 *  routes map the result to a manager instance, the unit tests pin
 *  every branch. */
export function lspDispatchFor(fileName: string, toggles?: LspServerToggles): LspDispatch {
    // Which language does the file belong to with the toggles applied?
    // (A disabled server's files come back null here — distinguish that
    // from "not an LSP language" by re-mapping without the toggles.)
    const language = lspLanguageForFile(fileName, toggles);
    if (language === "python") return {kind: "pyright", language};
    if (language === "go" || language === "typescript" || language === "rust") {
        const spec = GENERIC_LSP_SERVERS.find((s) => s.languageId === language);
        if (spec) return {kind: "sidecar", language, spec};
    }
    // Null: either a non-LSP file, or an LSP file whose server is off.
    if (lspLanguageForFile(fileName) !== null) {
        return {kind: "off", language: lspLanguageForFile(fileName)};
    }
    return {kind: "none"};
}
