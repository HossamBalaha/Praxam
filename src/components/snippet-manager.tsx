"use client";

import * as React from "react";
import {Download, KeyRound, Lock, Pencil, Plus, Puzzle, Save, Scissors, Store, Trash2, Upload} from "lucide-react";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Textarea} from "@/components/ui/textarea";
import {Badge} from "@/components/ui/badge";
import {Skeleton} from "@/components/ui/skeleton";
import {useToast} from "@/hooks/use-toast";
import {cn} from "@/lib/utils";
import {installPlugin} from "@/lib/extensions-registry";
import {
    decryptSyncPack,
    encryptSyncPack,
    MARKETPLACE_CATALOG,
    promoteSnippetToManifest,
    type EncryptedSyncPack,
} from "@/lib/snippet-marketplace";

/**
 * the Snippet Manager — full CRUD over the snippet
 * library the Ctrl+/ palette reads (rename / edit body / tags /
 * delete), PLUS the ecosystem surfaces:
 *   • the MARKETPLACE tab — the browsable community catalog with
 *     one-click install into the local library (the seed entries
 *     ship with the app; no server, no account);
 *   • the E2E-ENCRYPTED SYNC — export the whole library as a
 *     passphrase-encrypted pack (AES-GCM + PBKDF2, Web Crypto) and
 *     import it on another machine with the same passphrase —
 *     cross-device sync with zero-knowledge by construction;
 *   • the PROMOTER — the Puzzle button on every saved snippet turns
 *     it into a mini extension (its own manifest + permission
 *     prompt) through the regular extensions pipeline.
 * Talks to the existing /api/snippets route (GET/POST/DELETE,
 * machine-wide ~/.praxam-snippets.json).
 */

interface Snippet {
    name: string;
    content: string;
    tags?: string[];
    createdAt: number;
}

interface SnippetManagerProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
}

export function SnippetManager({open, onOpenChange}: SnippetManagerProps) {
    const {toast} = useToast();
    const [snippets, setSnippets] = React.useState<Snippet[]>([]);
    const [loading, setLoading] = React.useState(false);
    /** The snippet being edited + its ORIGINAL name (rename detection). */
    const [editing, setEditing] = React.useState<{ snippet: Snippet; originalName: string } | null>(null);
    const [filter, setFilter] = React.useState("");
    const fileInputRef = React.useRef<HTMLInputElement | null>(null);
    // The active tab: "mine" (the library) or "market" (the catalog).
    const [tab, setTab] = React.useState<"mine" | "market">("mine");
    // The encrypted-sync flow: passphrase inputs + busy state.
    const [syncPass, setSyncPass] = React.useState("");
    const [importPass, setImportPass] = React.useState("");
    const [syncBusy, setSyncBusy] = React.useState(false);
    const syncImportRef = React.useRef<HTMLInputElement | null>(null);
    // The promoter confirm state (the permission prompt).
    const [promoting, setPromoting] = React.useState<Snippet | null>(null);
    const [promoteBusy, setPromoteBusy] = React.useState(false);

    const reload = React.useCallback(async () => {
        setLoading(true);
        try {
            const res = await fetch("/api/snippets");
            const json = await res.json();
            if (res.ok) setSnippets((json.snippets ?? []) as Snippet[]);
        } catch {
            /* leave the old list */
        } finally {
            setLoading(false);
        }
    }, []);

    React.useEffect(() => {
        if (open) void reload();
    }, [open, reload]);

    const save = async (snippet: Snippet, originalName?: string) => {
        try {
            // Renames are a create-under-new-name + delete-of-old pair —
            // in THIS order. The old delete-first flow destroyed the
            // original BEFORE the create ran, so a failed create
            // (validation / conflict / network) was pure data loss — the
            // snippet was gone with only a "Save failed" toast. Creating
            // first keeps the original alive on every failure path; the
            // old name is deleted only once the new one is safely stored.
            const res = await fetch("/api/snippets", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify(snippet),
            });
            const json = await res.json();
            if (!res.ok || !json.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
            if (originalName && originalName !== snippet.name) {
                const del = await fetch(`/api/snippets?name=${encodeURIComponent(originalName)}`, {method: "DELETE"});
                if (!del.ok) {
                    // New name stored, old name could NOT be removed — say so
                    // instead of silently keeping both copies in the library.
                    toast({
                        title: `Saved "${snippet.name}", but "${originalName}" stayed`,
                        description: `Deleting the old name failed (HTTP ${del.status}) — it may still be in the library.`,
                        variant: "destructive",
                    });
                }
            }
            toast({title: `Saved "${snippet.name}"`, variant: "success"});
            setEditing(null);
            await reload();
        } catch (err) {
            toast({title: "Save failed", description: (err as Error).message, variant: "destructive"});
        }
    };

    const remove = async (name: string) => {
        try {
            const res = await fetch(`/api/snippets?name=${encodeURIComponent(name)}`, {method: "DELETE"});
            if (!res.ok) throw new Error(`HTTP ${res.status}`);
            setSnippets((prev) => prev.filter((s) => s.name !== name));
            if (editing?.originalName === name) setEditing(null);
        } catch (err) {
            toast({title: "Delete failed", description: (err as Error).message, variant: "destructive"});
        }
    };

    const exportPack = () => {
        const blob = new Blob([JSON.stringify({praxamSnippetPack: snippets}, null, 2)], {
            type: "application/json",
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = "praxam-snippets.json";
        a.click();
        URL.revokeObjectURL(url);
    };

    const importPack = async (file: File) => {
        try {
            const text = await file.text();
            const json = JSON.parse(text) as { praxamSnippetPack?: Snippet[] } | Snippet[];
            const incoming = Array.isArray(json) ? json : (json.praxamSnippetPack ?? []);
            if (!Array.isArray(incoming)) throw new Error("Not a snippet pack.");
            let imported = 0;
            let failed = 0;
            for (const s of incoming) {
                if (!s?.name || typeof s.content !== "string") continue;
                const res = await fetch("/api/snippets", {
                    method: "POST",
                    headers: {"Content-Type": "application/json"},
                    body: JSON.stringify({name: s.name, content: s.content, tags: s.tags ?? []}),
                });
                // The route answers {ok: boolean} (see save()) — the old
                // loop incremented on EVERY fetch without looking, so failed
                // POSTs were still reported as "Imported N snippet(s)".
                const body = (await res.json().catch(() => ({}))) as { ok?: boolean };
                if (!res.ok || !body.ok) {
                    failed++;
                    continue;
                }
                imported++;
            }
            if (failed > 0) {
                toast({
                    title: `Imported ${imported} snippet(s), ${failed} failed`,
                    description: "Some snippets could not be saved (conflict, validation or network error) — they were skipped.",
                    variant: "destructive",
                });
            } else {
                toast({title: `Imported ${imported} snippet(s)`, variant: "success"});
            }
            await reload();
        } catch (err) {
            toast({title: "Import failed", description: (err as Error).message, variant: "destructive"});
        }
    };

    /* ── The encrypted sync export/import (AES-GCM pack). ─────── */

    const exportEncrypted = async () => {
        if (snippets.length === 0) {
            toast({title: "Nothing to sync", description: "Save a snippet first."});
            return;
        }
        setSyncBusy(true);
        try {
            const pack = await encryptSyncPack(snippets, syncPass);
            const blob = new Blob([JSON.stringify(pack, null, 2)], {type: "application/json"});
            const url = URL.createObjectURL(blob);
            const a = document.createElement("a");
            a.href = url;
            a.download = "praxam-snippets-sync.enc.json";
            a.click();
            URL.revokeObjectURL(url);
            toast({
                title: "Encrypted pack exported",
                description: "AES-GCM with your passphrase — import it on another machine with the same passphrase.",
                variant: "success",
            });
            setSyncPass("");
        } catch (err) {
            toast({title: "Encryption failed", description: (err as Error).message, variant: "destructive"});
        } finally {
            setSyncBusy(false);
        }
    };

    const importEncrypted = async (file: File) => {
        setSyncBusy(true);
        try {
            const parsed = JSON.parse(await file.text()) as EncryptedSyncPack;
            const restored = await decryptSyncPack(parsed, importPass);
            if (restored.length === 0) throw new Error("The pack holds no snippets.");
            let imported = 0;
            let failed = 0;
            for (const s of restored) {
                const res = await fetch("/api/snippets", {
                    method: "POST",
                    headers: {"Content-Type": "application/json"},
                    body: JSON.stringify({name: s.name, content: s.content, tags: s.tags ?? []}),
                });
                // Same honesty as the plain-pack importer: a failed POST is
                // a failed snippet, not a synced one.
                const body = (await res.json().catch(() => ({}))) as { ok?: boolean };
                if (!res.ok || !body.ok) {
                    failed++;
                    continue;
                }
                imported++;
            }
            if (failed > 0) {
                toast({
                    title: `Synced ${imported} snippet(s), ${failed} failed`,
                    description: "Some snippets from the pack could not be saved (conflict, validation or network error) — they were skipped.",
                    variant: "destructive",
                });
            } else {
                toast({title: `Synced ${imported} snippet(s)`, description: "Decrypted and merged into this machine's library.", variant: "success"});
            }
            setImportPass("");
            await reload();
        } catch (err) {
            toast({title: "Sync import failed", description: (err as Error).message, variant: "destructive"});
        } finally {
            setSyncBusy(false);
        }
    };

    /* ── The marketplace install + the promoter. ─────────────── */

    const installFromMarket = async (entry: (typeof MARKETPLACE_CATALOG)[number]) => {
        try {
            const res = await fetch("/api/snippets", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({name: entry.name, content: entry.content, tags: entry.tags}),
            });
            const json = await res.json();
            if (!res.ok || !json.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
            toast({title: `Installed "${entry.name}"`, description: "Insert it from the Ctrl+/ palette.", variant: "success"});
            await reload();
        } catch (err) {
            toast({title: "Install failed", description: (err as Error).message, variant: "destructive"});
        }
    };

    const confirmPromote = async () => {
        if (!promoting) return;
        setPromoteBusy(true);
        try {
            const manifest = promoteSnippetToManifest(promoting);
            const result = await installPlugin(manifest);
            if (!result.ok) throw new Error(result.error ?? "The plugin could not be installed.");
            toast({
                title: `Promoted "${promoting.name}"`,
                description: "Installed as a mini extension — it lives in Extensions ▸ Installed Plugins.",
                variant: "success",
            });
            setPromoting(null);
        } catch (err) {
            toast({title: "Promotion failed", description: (err as Error).message, variant: "destructive"});
        } finally {
            setPromoteBusy(false);
        }
    };

    const visible = snippets.filter(
        (s) =>
            !filter ||
            s.name.toLowerCase().includes(filter.toLowerCase()) ||
            (s.tags ?? []).some((t) => t.toLowerCase().includes(filter.toLowerCase()))
    );

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-2xl max-h-[85vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Scissors className="size-4 text-emerald-500"/>
                        Snippet Manager
                    </DialogTitle>
                    <DialogDescription>
                        The library behind the Ctrl+/ palette — machine-wide, stored in
                        <code className="mx-1 text-[11px]">~/.praxam-snippets.json</code> — plus the
                        community marketplace and the encrypted cross-device sync.
                    </DialogDescription>
                </DialogHeader>

                {editing ? (
                    <div className="space-y-2.5">
                        <div className="flex gap-2">
                            <Input
                                value={editing.snippet.name}
                                onChange={(e) => setEditing({
                                    ...editing,
                                    snippet: {...editing.snippet, name: e.target.value}
                                })}
                                placeholder="Snippet name (type its prefix in the palette to insert)"
                                className="h-8 text-xs"
                            />
                            <Input
                                value={(editing.snippet.tags ?? []).join(", ")}
                                onChange={(e) => setEditing({
                                    ...editing,
                                    snippet: {
                                        ...editing.snippet,
                                        tags: e.target.value.split(",").map((t) => t.trim()).filter(Boolean)
                                    }
                                })}
                                placeholder="tags, comma-separated"
                                className="h-8 w-44 text-xs"
                            />
                        </div>
                        <Textarea
                            value={editing.snippet.content}
                            onChange={(e) => setEditing({
                                ...editing,
                                snippet: {...editing.snippet, content: e.target.value}
                            })}
                            className="font-mono text-xs min-h-[180px]"
                            aria-label="Snippet body"
                        />
                        <div className="flex gap-2">
                            <Button size="sm" className="h-8 gap-1.5 text-xs"
                                    onClick={() => void save(editing.snippet, editing.originalName)}>
                                <Save className="size-3"/>
                                Save snippet
                            </Button>
                            <Button size="sm" variant="outline" className="h-8 text-xs"
                                    onClick={() => setEditing(null)}>
                                Cancel
                            </Button>
                        </div>
                        <p className="text-[11px] text-muted-foreground">
                            Rename = save under the new name (the old one is deleted automatically).
                        </p>
                    </div>
                ) : (
                    <div className="space-y-2.5">
                        {/* The tab strip: library | marketplace. */}
                        <div className="flex items-center gap-1 rounded-lg border border-border p-0.5" role="tablist" aria-label="Snippet sources">
                            <button
                                type="button"
                                role="tab"
                                aria-selected={tab === "mine"}
                                onClick={() => setTab("mine")}
                                className={cn(
                                    "flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                                    tab === "mine" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:bg-background/60"
                                )}
                            >
                                <Scissors className="size-3" aria-hidden="true"/>
                                My snippets ({snippets.length})
                            </button>
                            <button
                                type="button"
                                role="tab"
                                aria-selected={tab === "market"}
                                onClick={() => setTab("market")}
                                className={cn(
                                    "flex flex-1 items-center justify-center gap-1.5 rounded-md px-2.5 py-1 text-xs font-medium transition-colors",
                                    tab === "market" ? "bg-background text-foreground shadow-sm" : "text-muted-foreground hover:bg-background/60"
                                )}
                            >
                                <Store className="size-3" aria-hidden="true"/>
                                Marketplace
                            </button>
                        </div>

                        {tab === "mine" ? (
                            <>
                                <div className="flex flex-wrap items-center gap-2">
                                    <Input value={filter} onChange={(e) => setFilter(e.target.value)}
                                           placeholder="Filter by name or tag…" className="h-8 flex-1 min-w-40 text-xs"/>
                                    <Button size="sm" className="h-8 gap-1.5 text-xs" onClick={() => setEditing({
                                        snippet: {
                                            name: "",
                                            content: "",
                                            tags: [],
                                            createdAt: Date.now()
                                        }, originalName: ""
                                    })}>
                                        <Plus className="size-3"/>
                                        New
                                    </Button>
                                    <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs" onClick={exportPack}
                                            disabled={snippets.length === 0}>
                                        <Download className="size-3"/>
                                        Export pack
                                    </Button>
                                    <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs"
                                            onClick={() => fileInputRef.current?.click()}>
                                        <Upload className="size-3"/>
                                        Import pack
                                    </Button>
                                    <input
                                        ref={fileInputRef}
                                        type="file"
                                        accept="application/json,.json"
                                        className="hidden"
                                        onChange={(e) => {
                                            const f = e.target.files?.[0];
                                            if (f) void importPack(f);
                                            e.target.value = "";
                                        }}
                                    />
                                </div>

                                {/* The E2E-encrypted sync band. */}
                                <div className="rounded-lg border border-border/70 bg-muted/20 p-2.5">
                                    <div className="flex items-center gap-1.5 pb-1.5">
                                        <Lock className="size-3.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                                        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
                                            Encrypted cross-device sync
                                        </span>
                                    </div>
                                    <div className="flex flex-wrap items-center gap-2">
                                        <div className="flex min-w-44 flex-1 items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1">
                                            <KeyRound className="size-3 shrink-0 text-muted-foreground" aria-hidden="true"/>
                                            <input
                                                type="password"
                                                value={syncPass}
                                                onChange={(e) => setSyncPass(e.target.value)}
                                                placeholder="Passphrase (8+ chars) to encrypt a sync pack…"
                                                aria-label="The sync passphrase for exporting an encrypted pack"
                                                className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
                                            />
                                        </div>
                                        <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs"
                                                disabled={syncBusy || syncPass.length < 8}
                                                onClick={() => void exportEncrypted()}>
                                            <Download className="size-3"/>
                                            Export encrypted
                                        </Button>
                                        <Button size="sm" variant="outline" className="h-8 gap-1.5 text-xs"
                                                disabled={syncBusy}
                                                onClick={() => syncImportRef.current?.click()}>
                                            <Upload className="size-3"/>
                                            Import encrypted
                                        </Button>
                                        <input
                                            ref={syncImportRef}
                                            type="file"
                                            accept="application/json,.json"
                                            className="hidden"
                                            onChange={(e) => {
                                                const f = e.target.files?.[0];
                                                if (f) void importEncrypted(f);
                                                e.target.value = "";
                                            }}
                                        />
                                    </div>
                                    <div className="flex min-w-0 flex-1 items-center gap-1.5 pt-2">
                                        <div className="flex min-w-0 flex-1 items-center gap-1.5 rounded-md border border-border bg-background px-2 py-1">
                                            <KeyRound className="size-3 shrink-0 text-muted-foreground" aria-hidden="true"/>
                                            <input
                                                type="password"
                                                value={importPass}
                                                onChange={(e) => setImportPass(e.target.value)}
                                                placeholder="Passphrase of the pack you are importing…"
                                                aria-label="The sync passphrase for importing an encrypted pack"
                                                className="min-w-0 flex-1 bg-transparent text-xs outline-none placeholder:text-muted-foreground"
                                            />
                                        </div>
                                        <span className="shrink-0 text-[10.5px] text-muted-foreground">
                                            AES-GCM · PBKDF2 · never leaves this device
                                        </span>
                                    </div>
                                </div>

                                {loading && (
                                    <div className="space-y-2" aria-busy="true" aria-label="Loading snippets…">
                                        {/* Pending snippets: each h-10 row mirrors a real list row (name line + meta). */}
                                        {Array.from({length: 5}).map((_, i) => (
                                            <div key={i} className="flex items-center h-10 px-2.5">
                                                <Skeleton className="h-4 w-2/3 rounded-md"/>
                                            </div>
                                        ))}
                                    </div>
                                )}

                                <div className="rounded-md border divide-y max-h-[50vh] overflow-y-auto">
                                    {visible.length === 0 && !loading && (
                                        <p className="text-xs text-muted-foreground p-4 text-center">No snippets yet — create
                                            one or import a pack.</p>
                                    )}
                                    {visible.map((s) => (
                                        <div key={s.name} className="flex items-center gap-2 px-2.5 py-2">
                                            <div className="min-w-0 flex-1">
                                                <p className="text-xs font-medium truncate">{s.name}</p>
                                                <p className="text-[10px] text-muted-foreground font-mono truncate">
                                                    {s.content.split("\n")[0].slice(0, 70) || "(empty)"}
                                                </p>
                                                {(s.tags ?? []).length > 0 && (
                                                    <div className="flex gap-1 pt-0.5">
                                                        {(s.tags ?? []).slice(0, 5).map((t) => (
                                                            <Badge key={t} variant="secondary"
                                                                   className="text-[9px] px-1.5">{t}</Badge>
                                                        ))}
                                                    </div>
                                                )}
                                            </div>
                                            <span className="text-[10px] text-muted-foreground shrink-0">
                    {new Date(s.createdAt).toLocaleDateString()}
                  </span>
                                            {/* The promoter — snippet → mini extension. */}
                                            <Button size="sm" variant="ghost" className="h-7 px-1.5"
                                                    title="Promote this snippet to a mini extension"
                                                    aria-label={`Promote the snippet ${s.name} to an extension`}
                                                    onClick={() => setPromoting(s)}>
                                                <Puzzle className="size-3.5"/>
                                            </Button>
                                            <Button size="sm" variant="ghost" className="h-7 px-1.5" title="Edit"
                                                    aria-label={`Edit the snippet ${s.name}`}
                                                    onClick={() => setEditing({snippet: {...s}, originalName: s.name})}>
                                                <Pencil className="size-3.5"/>
                                            </Button>
                                            <Button size="sm" variant="ghost"
                                                    className="h-7 px-1.5 text-red-600 dark:text-red-400" title="Delete"
                                                    aria-label={`Delete the snippet ${s.name}`}
                                                    onClick={() => void remove(s.name)}>
                                                <Trash2 className="size-3.5"/>
                                            </Button>
                                        </div>
                                    ))}
                                </div>
                                <p className={cn("text-[11px] text-muted-foreground")}>
                                    {snippets.length} snippet(s) · insert with Ctrl+/ then type the name prefix.
                                </p>
                            </>
                        ) : (
                            /* ── The marketplace tab. ────────────────────── */
                            <div className="flex flex-col gap-2">
                                <p className="text-[11.5px] text-muted-foreground">
                                    The community catalog — {MARKETPLACE_CATALOG.length} curated snippets that
                                    install into your library with one click (no account, no network).
                                </p>
                                <div className="grid gap-2 sm:grid-cols-2 max-h-[52vh] overflow-y-auto pr-0.5" role="list" aria-label="Marketplace snippets">
                                    {MARKETPLACE_CATALOG.map((entry) => {
                                        const installed = snippets.some((s) => s.name === entry.name);
                                        return (
                                            <div key={entry.name} role="listitem"
                                                 className="flex flex-col gap-1.5 rounded-lg border border-border/60 bg-card p-3">
                                                <div className="flex items-center gap-2">
                                                    <span className="truncate font-mono text-[12px] font-semibold">{entry.name}</span>
                                                    {installed && (
                                                        <Badge variant="secondary" className="ml-auto shrink-0 text-[9px] px-1.5">installed</Badge>
                                                    )}
                                                </div>
                                                <p className="text-[11px] leading-relaxed text-muted-foreground">{entry.blurb}</p>
                                                <pre className="max-h-16 overflow-hidden rounded-md border border-border/50 bg-muted/30 p-1.5 font-mono text-[9.5px] leading-snug text-muted-foreground">
                                                    {entry.content.split("\n").slice(0, 3).join("\n")}
                                                </pre>
                                                <div className="flex items-center gap-1.5">
                                                    <div className="flex flex-wrap gap-1">
                                                        {entry.tags.slice(0, 3).map((t) => (
                                                            <Badge key={t} variant="secondary" className="text-[9px] px-1.5">{t}</Badge>
                                                        ))}
                                                    </div>
                                                    <Button
                                                        size="sm"
                                                        variant={installed ? "outline" : "default"}
                                                        className="ml-auto h-7 px-2.5 text-[11px]"
                                                        disabled={installed}
                                                        onClick={() => void installFromMarket(entry)}
                                                    >
                                                        {installed ? "In your library" : "Install"}
                                                    </Button>
                                                </div>
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        )}
                    </div>
                )}

                {/* ── The promoter's permission prompt. ─────────────── */}
                {promoting && (
                    <div
                        role="alertdialog"
                        aria-modal="true"
                        aria-label="Promote this snippet to an extension"
                        className="rounded-xl border border-border/70 bg-background p-4 shadow-lg"
                    >
                        <p className="flex items-center gap-1.5 text-[13px] font-semibold">
                            <Puzzle className="size-4 text-emerald-600 dark:text-emerald-400" aria-hidden="true"/>
                            Promote &quot;{promoting.name}&quot; to a mini extension?
                        </p>
                        <p className="mt-1 text-[12px] leading-relaxed text-muted-foreground">
                            This installs the snippet as a plugin with its own manifest. It requests exactly
                            one permission — <code className="rounded bg-muted px-1 font-mono text-[11px]">editor.insertText</code> (the
                            host inserts the body at the caret; the snippet contribution itself is declarative
                            data, not a capability) — and runs no logic of its own.
                        </p>
                        <div className="mt-3 flex justify-end gap-2">
                            <Button size="sm" variant="outline" className="h-8 text-xs" onClick={() => setPromoting(null)}>
                                Cancel
                            </Button>
                            <Button size="sm" className="h-8 gap-1.5 text-xs" disabled={promoteBusy}
                                    onClick={() => void confirmPromote()}>
                                <Puzzle className="size-3.5"/>
                                {promoteBusy ? "Installing…" : "Install the extension"}
                            </Button>
                        </div>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}
