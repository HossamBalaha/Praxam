/**
 * The SNIPPET MARKETPLACE & SYNC engine — three pure-ish halves of
 * the snippet ecosystem's sharing layer:
 *
 *  1. The MARKETPLACE CATALOG — a curated, seed catalog of community
 *     snippets (browsable in the Snippet Manager's Marketplace tab;
 *     one click installs into the local library). The catalog ships
 *     with the app — no server, no account — and its entries follow
 *     the same {name, content, tags, author} shape as local snippets.
 *
 *  2. The E2E-ENCRYPTED SYNC PACK — cross-device snippet sync as a
 *     passphrase-encrypted file sealed with the shared envelope of
 *     lib/e2e-crypto (AES-GCM + PBKDF2-SHA256, Web Crypto): the
 *     passphrase NEVER leaves the device. Export on one machine,
 *     import on another with the same passphrase — zero-knowledge by
 *     construction: there is no server to trust.
 *
 *  3. The SNIPPET-TO-EXTENSION PROMOTER — turn any saved snippet into
 *     a mini plugin with one click: the builder emits a valid
 *     ExtensionManifest (id/name/description/permissions/snippets
 *     contribution + the minimal worker code) that installs through
 *     the regular extensions pipeline with its own permission prompt.
 */

import {decryptJson, encryptJson, type EncryptedEnvelope} from "@/lib/e2e-crypto";

/** One marketplace catalog entry (a local snippet + an author). */
export interface MarketSnippet {
    name: string;
    content: string;
    tags: string[];
    author: string;
    /** One line on what it is for (the card body). */
    blurb: string;
}

/** The seed catalog — community-tested starters, browsable + one-click. */
export const MARKETPLACE_CATALOG: readonly MarketSnippet[] = [
    {
        name: "main guard",
        content: 'if __name__ == "__main__":\n    main()\n',
        tags: ["python", "boilerplate"],
        author: "Praxam Community",
        blurb: "The Python entry-point guard — the first line of every runnable script.",
    },
    {
        name: "argparse skeleton",
        content: "import argparse\n\n\ndef parseArgs():\n    parser = argparse.ArgumentParser(description=\"Describe the tool.\")\n    parser.add_argument(\"input\", help=\"the input path\")\n    parser.add_argument(\"-v\", \"--verbose\", action=\"store_true\", help=\"chatty output\")\n    return parser.parse_args()\n",
        tags: ["python", "cli"],
        author: "Praxam Community",
        blurb: "A ready argparse CLI with a positional arg and a verbose flag.",
    },
    {
        name: "timing context",
        content: "import time\nfrom contextlib import contextmanager\n\n\n@contextmanager\ndef timer(label):\n    start = time.perf_counter()\n    try:\n        yield\n    finally:\n        print(f\"{label}: {time.perf_counter() - start:.3f}s\")\n",
        tags: ["python", "profiling"],
        author: "Praxam Community",
        blurb: "A `with timer(\"sort\"): …` context manager that prints the elapsed time.",
    },
    {
        name: "dataclass model",
        content: "from dataclasses import dataclass, field\n\n\n@dataclass\nclass Sample:\n    id: int\n    name: str\n    tags: list[str] = field(default_factory=list)\n",
        tags: ["python", "models"],
        author: "Praxam Community",
        blurb: "The modern dataclass model with a defaulted list field.",
    },
    {
        name: "rich table print",
        content: "from rich.console import Console\nfrom rich.table import Table\n\n\ndef printRows(rows, headers):\n    table = Table(*headers)\n    for row in rows:\n        table.add_row(*[str(cell) for cell in row])\n    Console().print(table)\n",
        tags: ["python", "output"],
        author: "Praxam Community",
        blurb: "Print rows as a rich table — the quick way to a readable report.",
    },
    {
        name: "csv rows",
        content: "import csv\nfrom pathlib import Path\n\n\ndef readRows(path):\n    with Path(path).open(newline=\"\", encoding=\"utf-8\") as handle:\n        return list(csv.DictReader(handle))\n",
        tags: ["python", "data"],
        author: "Praxam Community",
        blurb: "Read a CSV into a list of dicts — the analysis starting block.",
    },
    {
        name: "retry decorator",
        content: "import functools\nimport time\n\n\ndef retry(times=3, delay=0.5):\n    def wrap(fn):\n        @functools.wraps(fn)\n        def inner(*args, **kwargs):\n            for attempt in range(1, times + 1):\n                try:\n                    return fn(*args, **kwargs)\n                except Exception:\n                    if attempt == times:\n                        raise\n                    time.sleep(delay)\n        return inner\n    return wrap\n",
        tags: ["python", "resilience"],
        author: "Praxam Community",
        blurb: "A @retry(times=3) decorator with backoff for flaky calls.",
    },
    {
        name: "json pretty save",
        content: "import json\nfrom pathlib import Path\n\n\ndef saveJson(obj, path):\n    Path(path).write_text(json.dumps(obj, indent=2, ensure_ascii=False) + \"\\n\", encoding=\"utf-8\")\n",
        tags: ["python", "files"],
        author: "Praxam Community",
        blurb: "Save any object as readable UTF-8 JSON with a trailing newline.",
    },
    {
        name: "path walk",
        content: "from pathlib import Path\n\n\ndef walkFiles(root, suffix=\".py\"):\n    return sorted(p for p in Path(root).rglob(f\"*{suffix}\") if p.is_file())\n",
        tags: ["python", "files"],
        author: "Praxam Community",
        blurb: "Every file of a kind under a folder, deterministically sorted.",
    },
    {
        name: "fetch async",
        content: "async function getJson(url) {\n  const response = await fetch(url);\n  if (!response.ok) throw new Error(`HTTP ${response.status}`);\n  return response.json();\n}\n",
        tags: ["javascript", "http"],
        author: "Praxam Community",
        blurb: "The guarded async fetch — status-checked JSON in three lines.",
    },
    {
        name: "debounce",
        content: "function debounce(fn, ms = 200) {\n  let timer;\n  return (...args) => {\n    clearTimeout(timer);\n    timer = setTimeout(() => fn(...args), ms);\n  };\n}\n",
        tags: ["javascript", "events"],
        author: "Praxam Community",
        blurb: "The classic debounce wrapper — resize/input handlers' best friend.",
    },
    {
        name: "sql select frame",
        content: "SELECT\n    t.id,\n    t.name,\n    COUNT(e.id) AS entries\nFROM things AS t\nLEFT JOIN entries AS e ON e.thing_id = t.id\nGROUP BY t.id, t.name\nORDER BY entries DESC;\n",
        tags: ["sql", "query"],
        author: "Praxam Community",
        blurb: "A LEFT JOIN + GROUP BY skeleton for aggregate reports.",
    },
];

/* ── The E2E-encrypted sync pack ─────────────────────────────── */

/** One sync snippet record (the plaintext payload unit). */
export interface SyncSnippet {
    name: string;
    content: string;
    tags?: string[];
    createdAt?: number;
}

/** The sync pack envelope — the shared E2E crypto (lib/e2e-crypto):
 *  AES-GCM + PBKDF2 under the user's passphrase. */
export type EncryptedSyncPack = EncryptedEnvelope;

/** Encrypt a snippet list into the sync envelope. The passphrase is
 *  used, never stored, never transmitted — the envelope alone leaves
 *  the machine. */
export async function encryptSyncPack(
    snippets: SyncSnippet[],
    passphrase: string
): Promise<EncryptedSyncPack> {
    return encryptJson(snippets, passphrase, "praxam-snippet-sync");
}

/** Decrypt a sync envelope back into snippets. A wrong passphrase (or
 *  a tampered file) fails the GCM authenticity check — the error says
 *  so honestly. */
export async function decryptSyncPack(
    pack: EncryptedSyncPack,
    passphrase: string
): Promise<SyncSnippet[]> {
    const parsed = await decryptJson<unknown>(pack, passphrase, "praxam-snippet-sync");
    if (!Array.isArray(parsed)) throw new Error("The pack does not hold a snippet list.");
    return parsed.filter(
        (s): s is SyncSnippet =>
            typeof s === "object" && s !== null &&
            typeof (s as SyncSnippet).name === "string" &&
            typeof (s as SyncSnippet).content === "string"
    );
}

/* ── The snippet-to-extension promoter ────────────────────────── */

/** The minimal worker code every promoted snippet plugin runs —
 *  nothing: the snippet is a DECLARATIVE contribution, so the host
 *  inserts it without the worker doing anything at all. */
const PROMOTED_CODE = "// Promoted from a snippet — a declarative plugin: the host inserts the snippet; this worker needs no logic.\n";

/** Build the installable manifest for one snippet. The ONE permission
 *  the prompt shows: editor.insertText (the host inserts the snippet
 *  body at the caret — the snippets contribution itself is declarative
 *  data, not a capability). Nothing more, ever. */
export function promoteSnippetToManifest(snippet: SyncSnippet): {
    id: string;
    name: string;
    description: string;
    author: string;
    permissions: string[];
    contributions: {snippets: Array<{label: string; body: string; language?: string}>};
    code: string;
} {
    const cleanName = snippet.name.trim() || "snippet";
    // The id: kebab-safe, unique-ish, stable for re-installs (the same
    // snippet promotes to the same id — a re-promote replaces).
    const id = `snippet-${cleanName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "pack"}`.slice(0, 64);
    // The language hint from the tags (python default — the IDE is
    // Python-first; the palette still inserts anywhere).
    const langTag = (snippet.tags ?? []).find((t) =>
        ["python", "javascript", "typescript", "sql", "bash", "markdown"].includes(t.toLowerCase())
    );
    return {
        id,
        name: `Snippet: ${cleanName}`,
        description: `Auto-promoted from the saved snippet "${cleanName}" — inserts the snippet body through the snippet palette.`,
        author: "You (snippet promoter)",
        permissions: ["editor.insertText"],
        contributions: {
            snippets: [
                {
                    label: cleanName,
                    body: snippet.content,
                    ...(langTag ? {language: langTag.toLowerCase()} : {}),
                },
            ],
        },
        code: PROMOTED_CODE,
    };
}
