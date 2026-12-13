"use client";
/**
 * use-tab-lifecycle — the React wiring for editor-tab dirty state,
 * untitled drafts and save-to-disk routing.
 *
 * Phase 2 extraction: this hook owns the STATE and the I/O (the draft
 * map, the Save As picker, the file-create fetch), while every
 * DECISION is delegated to the pure rules in src/lib/tab-lifecycle.ts
 * (100% branch-covered by __tests__/tab-lifecycle.test.ts). page.tsx
 * consumes the hook and stays out of the lifecycle business.
 *
 * WHAT LIVES HERE (and only here):
 *   - the untitled draft counter + text map (refs — the workbench
 *     pushes serialized edits in without re-render round trips);
 *   - the Save As picker state (open flag, folder, name);
 *   - Tools ▸ API Client: gating + draft creation;
 *   - the Save As confirmation: write to disk, swap the draft tab for
 *     a real file tab, refresh the tree;
 *   - draft garbage collection: a draft's text survives while its tab
 *     is open OR parked in the reopen history, then is freed.
 */
import * as React from "react";
import type {EditorTab} from "@/components/editor-tabs";
import {
    draftTabFor,
    evictDeadDrafts,
    isHttpWorkbenchSurface,
    liveDraftIds,
    nextDraftFileIdentity,
    nextUntitledDraft,
    normalizeDraftSaveAsName,
    normalizeSaveAsName,
    realTabFor,
    swapDraftForRealTab,
    UNTITLED_HTTP_TEMPLATE,
} from "@/lib/tab-lifecycle";

/** The toast shape the page's toaster accepts (structural — no import cycle). */
export interface LifecycleToast {
    title: string;
    description?: string;
    variant?: "default" | "destructive" | "success";
}

/** The page surface the hook needs injected (all already page state). */
export interface UseTabLifecycleDeps {
    /** The open editor tabs (the draft tab lives among them). */
    openTabs: EditorTab[];
    /** The active tab id. */
    activeTabId: string | null;
    /** Recently-closed tabs (drafts parked here keep their text). */
    closedTabHistory: EditorTab[];
    /** The folder listing (Save As destinations + display names). */
    folders: Array<{ slug: string; name: string }>;
    /** Tab list setter. */
    setOpenTabs: React.Dispatch<React.SetStateAction<EditorTab[]>>;
    /** Active tab setter. */
    setActiveTabId: (id: string) => void;
    /** Tree selection setters (Save As points them at the new file). */
    setSelectedFolderSlug: (slug: string) => void;
    setSelectedFileSlug: (slug: string) => void;
    /** Blank-editor flag setter (opening a draft clears the blank state). */
    setEditorBlank: (blank: boolean) => void;
    /** Folder tree refresher (called after the Save As write). Returns
     *  the FRESH listing (or null when a silent refresh was coalesced) —
     *  the Save As flow reads the just-created folder's name from it
     *  instead of the stale `folders` render closure (#99). */
    refreshFolders: () => Promise<Array<{slug: string; name: string}> | null>;
    /** The page toaster. */
    toast: (toast: LifecycleToast) => void;
}

/** Everything the page needs back from the hook. */
export interface UseTabLifecycleResult {
    /** The active untitled draft tab (null when a real file / nothing is open). */
    activeUntitledTab: EditorTab | null;
    /** The draft text for a tab id (the template for an unknown id). */
    draftTextFor: (tabId: string) => string;
    /** Live-sync a draft's text (the workbench's onSourceChange). */
    setDraftText: (tabId: string, text: string) => void;
    /** Tools ▸ API Client: gating + create the next untitled draft. */
    openApiClientDraft: () => void;
    /** Open ANY file as an in-memory draft — the example-preview flow
     *  (an example opened with NO project loaded becomes a preview tab
     *  instead of a file on disk). The draft lives ONLY in memory until
     *  Save As… (or ⌘S) writes it to a real folder. */
    openDraftFile: (fileName: string, content: string) => void;
    /** Open the Save As picker seeded for an untitled draft (⌘S routing). */
    openSaveAsPicker: (tab: EditorTab, selectedFolderSlug: string) => void;
    /** Confirm the Save As picker: write to disk and swap in the real tab. */
    confirmUntitledSave: () => Promise<void>;
    /** The Save As picker state (null = closed). fallbackExt rides
     *  along for GENERAL drafts (an example preview keeps its own
     *  extension when the typed name has none). */
    untitledSaveDialog: { tabId: string; fileName: string; fallbackExt?: string } | null;
    /** Setter pair the picker fields bind to. */
    setUntitledSaveDialog: React.Dispatch<React.SetStateAction<{ tabId: string; fileName: string; fallbackExt?: string } | null>>;
    untitledSaveFolder: string;
    setUntitledSaveFolder: (slug: string) => void;
    untitledSaveName: string;
    setUntitledSaveName: (name: string) => void;
    /** The Locate… browser's nested destination (relative path inside
     *  the picked folder; "" = the folder root). */
    untitledSaveSub: string;
    setUntitledSaveSub: (sub: string) => void;
    /** The ABSOLUTE destination chosen through Browse everywhere…
     *  (null = the classic project-folder flow above). */
    untitledSaveAbsoluteDir: string | null;
    setUntitledSaveAbsoluteDir: (dir: string | null) => void;
}

/** The tab-lifecycle hook — see the module doc above for ownership. */
export function useTabLifecycle(deps: UseTabLifecycleDeps): UseTabLifecycleResult {
    // Destructure once; the hook body only reads these.
    const {
        openTabs,
        activeTabId,
        closedTabHistory,
        folders,
        setOpenTabs,
        setActiveTabId,
        setSelectedFolderSlug,
        setSelectedFileSlug,
        setEditorBlank,
        refreshFolders,
        toast,
    } = deps;

    /* The draft counter — 0-based, incremented BEFORE use, so the first
     * draft is Untitled-1.http. */
    const untitledHttpCounterRef = React.useRef(0);
    /* Counter for GENERAL file drafts (the example-preview flow). */
    const draftFileCounterRef = React.useRef(0);
    /* Draft text per untitled tab id — a ref, not state: the workbench
     * pushes every serialized edit into it via setDraftText without a
     * re-render round trip, and the active pane reads it at render time. */
    const untitledHttpDraftsRef = React.useRef<Record<string, string>>({});
    /* The Save As destination picker state (null = closed). fallbackExt
     * rides along: the HTTP flow forces .http/.rest, a general draft
     * keeps its own extension (added only when the typed name has none). */
    const [untitledSaveDialog, setUntitledSaveDialog] = React.useState<{
        tabId: string;
        fileName: string;
        fallbackExt?: string;
    } | null>(null);
    /* Destination fields of that picker — folder slug + file name (and
     * the Locate… browser's nested `sub` path, "" = the folder root).
     * untitledSaveAbsoluteDir holds the ABSOLUTE destination picked
     * through Browse everywhere… (null = the project-folder flow). */
    const [untitledSaveFolder, setUntitledSaveFolder] = React.useState("");
    const [untitledSaveName, setUntitledSaveName] = React.useState("");
    const [untitledSaveSub, setUntitledSaveSub] = React.useState("");
    const [untitledSaveAbsoluteDir, setUntitledSaveAbsoluteDir] = React.useState<string | null>(null);

    /* The active untitled tab (null when a real file / no file is open) —
     * drives the render branch that mounts the draft workbench. */
    const activeUntitledTab = React.useMemo(
        () => (activeTabId ? openTabs.find((t) => t.id === activeTabId && t.untitled) ?? null : null),
        [openTabs, activeTabId]
    );

    /* Draft garbage collection: a draft lives while its tab is open OR
     * while it sits in the reopen history (Ctrl/Cmd+Shift+T can bring it
     * back with its edits); once fully forgotten the text is freed. The
     * eviction RULE is pure (lib/tab-lifecycle.ts); this effect just
     * applies it whenever either list changes. */
    React.useEffect(() => {
        // Compute the survivors and swap the ref in place (the render reads
        // through draftTextFor, so no state update is needed).
        untitledHttpDraftsRef.current = evictDeadDrafts(
            untitledHttpDraftsRef.current,
            liveDraftIds(openTabs, closedTabHistory)
        );
    }, [openTabs, closedTabHistory]);

    /** The draft text for a tab id (the template for an unknown id). */
    const draftTextFor = React.useCallback(
        (tabId: string): string => {
            // Unknown ids fall back to the template (a draft evicted mid-read).
            return untitledHttpDraftsRef.current[tabId] ?? UNTITLED_HTTP_TEMPLATE;
        },
        []
    );

    /** Live-sync a draft's text (the workbench's onSourceChange). */
    const setDraftText = React.useCallback((tabId: string, text: string) => {
        // Ref write only — no re-render for every keystroke.
        untitledHttpDraftsRef.current[tabId] = text;
    }, []);

    /** Open ANY file as an in-memory draft — the example-preview flow
     *  (an example opened with NO project loaded becomes a preview tab
     *  instead of a file on disk). Nothing touches disk: the content
     *  rides the SAME draft map the API client uses, the tab carries the
     *  example's own file name, and ⌘S / Save As… opens the general
     *  picker (its own extension kept). Run presses are intercepted by
     *  the page ("save it first"). */
    const openDraftFile = React.useCallback(
        (fileName: string, content: string) => {
            draftFileCounterRef.current += 1;
            const {tabId} = nextDraftFileIdentity(draftFileCounterRef.current, fileName);
            untitledHttpDraftsRef.current[tabId] = content;
            const newTab = draftTabFor(tabId, fileName, "Unsaved example");
            setOpenTabs((prev) => [...prev, newTab]);
            setActiveTabId(tabId);
            setEditorBlank(false);
            setSelectedFolderSlug("");
            setSelectedFileSlug("");
        },
        [setOpenTabs, setActiveTabId, setEditorBlank, setSelectedFolderSlug, setSelectedFileSlug]
    );

    /** Tools ▸ API Client: gating + create the next untitled draft. */
    const openApiClientDraft = React.useCallback(() => {
        // The active tab decides the gating branch.
        const active = openTabs.find((t) => t.id === activeTabId);
        if (active) {
            // A real .http/.rest file is fully the client's surface already.
            if (isHttpWorkbenchSurface(active.fileName)) {
                toast({
                    title: "The API client is open",
                    description: `${active.fileName} is showing in the API client workbench.`
                });
                return;
            }
            // An untitled draft is already the in-memory client.
            if (active.untitled) {
                toast({
                    title: "The API client is open",
                    description: `${active.fileName} is an in-memory draft — Save As writes it where you choose.`
                });
                return;
            }
        }
        // Name and seed the next draft (Untitled-1.http, then Untitled-2.http).
        untitledHttpCounterRef.current += 1;
        const {tabId, fileName} = nextUntitledDraft(untitledHttpCounterRef.current);
        // The draft starts from the shared template and lives ONLY in memory.
        untitledHttpDraftsRef.current[tabId] = UNTITLED_HTTP_TEMPLATE;
        // The tab: empty slugs (no disk file), a dirty dot (never saved), the untitled flag.
        const newTab = draftTabFor(tabId, fileName);
        // Append + activate in one go; clearing the slugs keeps the stale
        // selection (the previously open file) out of the draft pane.
        setOpenTabs((prev) => (prev.some((t) => t.id === tabId) ? prev : [...prev, newTab]));
        setActiveTabId(tabId);
        setEditorBlank(false);
        setSelectedFolderSlug("");
        setSelectedFileSlug("");
        toast({
            title: "Untitled API client draft",
            description: "Working in memory only — press ⌘S or Save As… to pick where it lives on disk."
        });
    }, [openTabs, activeTabId, setOpenTabs, setActiveTabId, setEditorBlank, setSelectedFolderSlug, setSelectedFileSlug, toast]);

    /** Open the Save As picker seeded for an untitled draft (⌘S routing). */
    const openSaveAsPicker = React.useCallback(
        (tab: EditorTab, selectedFolderSlug: string) => {
            // HTTP drafts keep the classic seeding; a GENERAL draft seeds
            // its own name and rides its extension as the fallback (the
            // example-preview flow's .py / .md / … files keep their type).
            const isHttp = isHttpWorkbenchSurface(tab.fileName);
            setUntitledSaveFolder(selectedFolderSlug || folders[0]?.slug || "");
            setUntitledSaveSub("");
            // The DEFAULT destination is the current project (the classic
            // dropdown) — Browse everywhere… can still relocate it.
            setUntitledSaveAbsoluteDir(null);
            setUntitledSaveName(isHttp ? "requests.http" : tab.fileName);
            setUntitledSaveDialog({
                tabId: tab.id,
                fileName: tab.fileName,
                fallbackExt: isHttp ? undefined : (tab.fileName.match(/\.[A-Za-z0-9]{1,12}$/)?.[0] ?? ".txt"),
            });
        },
        [folders]
    );

    /** Confirm the Save As picker: write to disk and swap in the real tab. */
    const confirmUntitledSave = React.useCallback(async () => {
        // Nothing to do when the picker was closed before the click landed.
        if (!untitledSaveDialog) {
            return;
        }
        // Normalize the file name: an HTTP draft forces .http/.rest (the
        // classic rule); a GENERAL draft keeps whatever extension was
        // typed, with its own as the fallback when none was (pure rules).
        const isHttp = isHttpWorkbenchSurface(untitledSaveDialog.fileName);
        const name = isHttp
            ? normalizeSaveAsName(untitledSaveName)
            : normalizeDraftSaveAsName(untitledSaveName, untitledSaveDialog.fallbackExt ?? ".txt");
        // An empty name is a no-op — the dialog stays open for a retry.
        if (name === "") {
            return;
        }
        // The draft text as of RIGHT NOW (the workbench kept it synced live).
        const content = untitledHttpDraftsRef.current[untitledSaveDialog.tabId] ?? UNTITLED_HTTP_TEMPLATE;
        try {
            // ── The ABSOLUTE-DESTINATION flow (Browse everywhere…): the
            // file writes anywhere on the machine. When the target is
            // inside the active project the route answers with the
            // classic folder/slug shape (the draft tab swaps for a real
            // one below); an EXTERNAL target keeps the draft tab open —
            // nothing in the project tree changed — with a toast naming
            // the written path.
            if (untitledSaveAbsoluteDir) {
                const res = await fetch("/api/file-create", {
                    method: "POST",
                    headers: {"Content-Type": "application/json"},
                    body: JSON.stringify({
                        absoluteDir: untitledSaveAbsoluteDir,
                        fileName: name,
                        content,
                    }),
                });
                // #98: a non-JSON error body (502 HTML from a proxy, a plain
                // 500 text page) used to throw a cryptic "Unexpected token"
                // from res.json(); parse defensively so the real HTTP status
                // surfaces in the toast instead.
                const data = await res.json().catch(() => ({})) as {
                    ok?: boolean;
                    slug?: string;
                    folder?: string;
                    absolutePath?: string;
                    external?: boolean;
                    error?: string;
                };
                if (!res.ok || !data.ok) throw new Error(data.error ?? `HTTP ${res.status}`);
                if (data.external !== false && !data.slug) {
                    // Saved OUTSIDE the project — the draft stays open (the
                    // file is not part of the project tree), the toast
                    // names exactly where it landed.
                    setUntitledSaveDialog(null);
                    toast({
                        title: "Saved outside the project",
                        description: `${name} written to "${data.absolutePath ?? untitledSaveAbsoluteDir}" — the draft tab stays open (the file lives outside the current project).`,
                        variant: "success",
                    });
                    return;
                }
                // The target turned out to be INSIDE the project — fall
                // through to the classic tab swap with the route's
                // folder/slug answer.
                await refreshFolders();
                const realTab = realTabFor(data.folder ?? "", data.slug ?? "", name, "");
                setOpenTabs((prev) => swapDraftForRealTab(prev, untitledSaveDialog.tabId, realTab));
                setActiveTabId(realTab.id);
                setSelectedFolderSlug(data.folder ?? "");
                setSelectedFileSlug(data.slug ?? "");
                setEditorBlank(false);
                delete untitledHttpDraftsRef.current[untitledSaveDialog.tabId];
                setUntitledSaveDialog(null);
                toast({
                    title: "Draft saved",
                    description: `${name} written to "${data.absolutePath ?? untitledSaveAbsoluteDir}".`,
                    variant: "success",
                });
                return;
            }
            // Resolve the destination folder (the picked one, else the first).
            // The Locate… browser may have picked a NESTED destination — that
            // rides as `sub` (a relative path inside the folder) plus the
            // possibly-new FOLDER name; the file-create route mkdirs it.
            const folderSlug = untitledSaveFolder || folders[0]?.slug || "";
            if (!folderSlug) {
                toast({
                    title: "No folder to save into",
                    description: "Pick a destination with Browse everywhere… — or open a project folder first.",
                    variant: "destructive"
                });
                return;
            }
            // Create the file on disk — the ONLY write this flow ever performs.
            // `sub` carries the Locate… picker's nested path ("" = the
            // folder root); a NEW folder from the picker is just a `sub`
            // that does not exist yet (the route mkdirs recursively).
            const res = await fetch("/api/file-create", {
                method: "POST",
                headers: {"Content-Type": "application/json"},
                body: JSON.stringify({
                    folder: folderSlug,
                    fileName: name,
                    content,
                    ...(untitledSaveSub ? {sub: untitledSaveSub} : {}),
                }),
            });
            // #98: defensive parse — see the absolute-destination branch.
            const data = await res.json().catch(() => ({})) as { ok?: boolean; slug?: string; error?: string };
            if (!res.ok || !data.ok || !data.slug) throw new Error(data.error ?? `HTTP ${res.status}`);
            // Refresh the tree so the new file is visible and selectable.
            // #99: read the FRESH listing — the `folders` closure predates the
            // refresh, so a folder created moments ago (via Locate…) resolved
            // to "" and the success toast said `written to ""`.
            const freshListing = await refreshFolders();
            // The folder's display name for the new tab + the toast.
            const folderName =
                freshListing?.find((f) => f.slug === folderSlug)?.name ??
                folders.find((f) => f.slug === folderSlug)?.name ??
                folderSlug;
            // The real tab replacing the draft (standard id/slug shape).
            const realTab = realTabFor(folderSlug, data.slug, name, folderName);
            // Swap in place; dedupe against an already-open tab of the same file.
            setOpenTabs((prev) => swapDraftForRealTab(prev, untitledSaveDialog.tabId, realTab));
            // Activate + select the real file; drop the in-memory draft.
            setActiveTabId(realTab.id);
            setSelectedFolderSlug(folderSlug);
            setSelectedFileSlug(data.slug);
            setEditorBlank(false);
            delete untitledHttpDraftsRef.current[untitledSaveDialog.tabId];
            setUntitledSaveDialog(null);
            toast({
                title: "Draft saved",
                description: `${name} written to "${folderName}${untitledSaveSub ? "/" + untitledSaveSub : ""}".`,
                variant: "success",
            });
        } catch (err) {
            toast({title: "Could not save the draft", description: (err as Error).message, variant: "destructive"});
        }
    }, [untitledSaveDialog, untitledSaveFolder, untitledSaveSub, untitledSaveAbsoluteDir, untitledSaveName, folders, refreshFolders, setOpenTabs, setActiveTabId, setSelectedFolderSlug, setSelectedFileSlug, setEditorBlank, toast]);

    // The full public surface of the hook.
    return {
        activeUntitledTab,
        draftTextFor,
        setDraftText,
        openApiClientDraft,
        openDraftFile,
        openSaveAsPicker,
        confirmUntitledSave,
        untitledSaveDialog,
        setUntitledSaveDialog,
        untitledSaveFolder,
        setUntitledSaveFolder,
        untitledSaveName,
        setUntitledSaveName,
        untitledSaveSub,
        setUntitledSaveSub,
        untitledSaveAbsoluteDir,
        setUntitledSaveAbsoluteDir,
    };
}
