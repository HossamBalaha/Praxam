"use client";

import * as React from "react";
import {FolderTree, Loader2, Sparkles} from "lucide-react";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {useToast} from "@/hooks/use-toast";
import {cn} from "@/lib/utils";
// The catalog lives in the SHARED lib module — the Scaffold dialog, the
// public /templates gallery and the IDE's ?template= draft boot all
// read the same blueprints (one source of truth).
import {BLUEPRINTS} from "@/lib/project-blueprints";

/**
 * "Scaffold From Blueprint…" — ready-made mini-project
 * skeletons (folders + starter files) created inside a chosen parent
 * folder via the existing /api/folder-create + /api/file-create
 * routes. PascalCase names, camelCase variables — the app's defaults.
 */

interface ScaffoldDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    folders: Array<{ slug: string; name: string }>;
    onDone: () => void;
}


export function ScaffoldDialog({open, onOpenChange, folders, onDone}: ScaffoldDialogProps) {
    const {toast} = useToast();
    const [blueprintId, setBlueprintId] = React.useState(BLUEPRINTS[0].id);
    const [name, setName] = React.useState("");
    const [parentSlug, setParentSlug] = React.useState("");
    const [busy, setBusy] = React.useState(false);

    React.useEffect(() => {
        if (open) {
            setBlueprintId(BLUEPRINTS[0].id);
            setName("");
            setParentSlug(folders[0]?.slug ?? "");
        }
    }, [open, folders]);

    const scaffold = async () => {
        const bp = BLUEPRINTS.find((b) => b.id === blueprintId);
        const rootName = (name || `${bp?.name.replace(/\s+/g, "")}Project`).trim();
        if (!bp || !parentSlug) return;
        setBusy(true);
        try {
            // Root folder under the chosen parent.
            let res = await fetch("/api/folder-create", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({name: rootName, folder: parentSlug}),
            });
            let json = await res.json();
            if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
            // Sub-folders (nested paths are created stepwise).
            for (const folder of bp.folders) {
                const segs = folder.split("/");
                let rel = "";
                for (const seg of segs) {
                    rel = rel ? `${rel}/${seg}` : seg;
                    const slugified = rel
                        .split("/")
                        .map((s) => s.replace(/\s+/g, ""))
                        .join("/");
                    res = await fetch("/api/folder-create", {
                        method: "POST",
                        headers: {"Content-Type": "application/json"},
                        body: JSON.stringify({
                            name: seg,
                            folder: parentSlug,
                            sub: `${rootName}/${slugified.split("/").slice(0, -1).join("/")}`.replace(/\/$/, "") || rootName
                        }),
                    });
                    // 409 = already exists — fine for idempotent scaffolds.
                    if (!res.ok && res.status !== 409) {
                        json = await res.json();
                        throw new Error(json.error ?? `HTTP ${res.status} for ${seg}`);
                    }
                }
            }
            // Starter files.
            for (const file of bp.files) {
                res = await fetch("/api/file-create", {
                    method: "POST",
                    headers: {"Content-Type": "application/json"},
                    body: JSON.stringify({
                        folder: parentSlug,
                        fileName: `${rootName}/${file.path}`,
                        content: file.content,
                    }),
                });
                if (!res.ok && res.status !== 409) {
                    const json = await res.json();
                    throw new Error(json.error ?? `HTTP ${res.status} for ${file.path}`);
                }
            }
            toast({
                title: `Scaffolded "${rootName}"`,
                description: `${bp.folders.length} folder(s), ${bp.files.length} starter file(s).`,
                variant: "success",
            });
            onDone();
            onOpenChange(false);
        } catch (err) {
            toast({title: "Scaffold failed", description: (err as Error).message, variant: "destructive"});
        } finally {
            setBusy(false);
        }
    };

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-lg max-h-[85vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle className="flex items-center gap-2">
                        <Sparkles className="size-4 text-emerald-500"/>
                        Scaffold From Blueprint
                    </DialogTitle>
                    <DialogDescription>
                        Create a ready-made mini-project (folders + starter files) inside a parent folder.
                    </DialogDescription>
                </DialogHeader>

                <div className="space-y-3">
                    <div className="grid grid-cols-2 gap-2">
                        {BLUEPRINTS.map((b) => (
                            <button
                                key={b.id}
                                type="button"
                                onClick={() => setBlueprintId(b.id)}
                                className={cn(
                                    "rounded-md border p-2.5 text-left transition",
                                    blueprintId === b.id ? "border-emerald-500/60 bg-emerald-500/10" : "hover:bg-muted/50"
                                )}
                            >
                                <p className="text-xs font-medium flex items-center gap-1.5">
                                    <FolderTree className="size-3.5 text-emerald-500"/>
                                    {b.name}
                                </p>
                                <p className="text-[11px] text-muted-foreground mt-1 leading-snug">{b.description}</p>
                                <p className="text-[10px] text-muted-foreground mt-1 font-mono">
                                    {b.folders.join(" · ")}
                                </p>
                            </button>
                        ))}
                    </div>

                    <div className="space-y-1.5">
                        <p className="text-xs font-medium">Parent folder</p>
                        <select
                            value={parentSlug}
                            onChange={(e) => setParentSlug(e.target.value)}
                            className="h-8 w-full rounded-md border bg-background px-2 text-xs"
                        >
                            {folders.map((f) => (
                                <option key={f.slug} value={f.slug}>{f.name}</option>
                            ))}
                        </select>
                    </div>
                    <div className="space-y-1.5">
                        <p className="text-xs font-medium">Project folder name</p>
                        <Input
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            placeholder={BLUEPRINTS.find((b) => b.id === blueprintId)?.name.replace(/\s+/g, "") + "Project"}
                            className="h-8 text-xs"
                        />
                    </div>

                    <Button size="sm" className="h-8 gap-1.5 text-xs w-full" disabled={busy || !parentSlug}
                            onClick={() => void scaffold()}>
                        {busy ? <Loader2 className="size-3.5 animate-spin"/> : <Sparkles className="size-3.5"/>}
                        Create scaffold
                    </Button>
                </div>
            </DialogContent>
        </Dialog>
    );
}
