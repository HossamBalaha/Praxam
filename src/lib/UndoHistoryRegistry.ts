"use client";

/**
 * UndoHistoryRegistry — the tiny module-level bridge between the ACTIVE
 * editor and the Undo History modal .
 *
 * Why a registry at all: the two editors (the Python CodeViewer and the
 * FileViewer's multi-language editor) each own their own
 * EditorUndoHistory instance inside refs the page cannot reach (the
 * FileViewer has no imperative handle), and they are NEVER mounted at
 * the same time (the page renders exactly one of them per the open
 * file's kind). Each editor therefore REGISTERS a live API here on
 * mount and unregisters on unmount — the modal (mounted once in
 * page.tsx) asks the registry whenever it needs the timeline, with zero
 * prop plumbing and zero re-renders of the page tree.
 *
 * The API functions read the editor's LIVE refs, so a single
 * registration per editor lifetime stays fresh: getHistory() always
 * answers with the current stacks, and jumpTo() always walks the engine
 * from the current buffer.
 */

import type {EditorUndoHistoryView} from "@/lib/editor-undo";

/** The live undo-history surface an editor exposes to the modal. */
export interface UndoHistoryApi {
    /** The live timeline (undo states oldest-first, redo states
     *  newest-first, plus the current buffer). Null when the editor is
     *  not in a state with a history (view mode, no buffer). */
    getHistory: () => EditorUndoHistoryView | null;
    /** Jump to the state with `seq` on the given stack ("undo" walks
     *  backward, "redo" walks forward). Returns true when a state was
     *  restored — false when the row was stale or the editor refused
     *  (view mode). */
    jumpTo: (seq: number, stack: "undo" | "redo") => boolean;
    /** The file name the history belongs to (for the modal's header). */
    fileName: () => string;
}

/** The registered API — at most ONE live editor owns it at a time. */
let activeApi: UndoHistoryApi | null = null;

/** The listeners notified whenever the active API changes (mount /
 *  unmount / file switch) — the modal refreshes its list on these. */
const listeners = new Set<() => void>();

/** Register the ACTIVE editor's API (called from the editor's mount
 *  effect). Returns the unregister function the editor's cleanup calls. */
export function RegisterUndoHistoryApi(api: UndoHistoryApi): () => void {
    // Take over as the active editor (the previous one unmounts with the
    // same tick — its own unregister runs right after ours).
    activeApi = api;
    // Notify every listener (the modal re-reads the new editor's list).
    for (const listener of listeners) listener();
    return () => {
        // Only clear when THIS api is still the registered one (a file
        // switch may already have registered the next editor).
        if (activeApi === api) {
            activeApi = null;
            for (const listener of listeners) listener();
        }
    };
}

/** The active editor's API (null when no editor with a history is
 *  mounted — the modal shows its empty state). */
export function ActiveUndoHistoryApi(): UndoHistoryApi | null {
    return activeApi;
}

/** Subscribe to active-API changes (mount / unmount / file switch).
 *  Returns the unsubscribe function. */
export function SubscribeUndoHistoryApi(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
}
