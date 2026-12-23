"use client";

import * as React from "react";
import {smartPasteOffers} from "@/lib/smart-paste";

/**
 * useSmartPaste — the Smart Paste interceptor hook: a capture-phase
 * document paste listener that, when a paste lands in a CODE EDITOR
 * textarea (the CodeViewer's or the FileViewer's — marked with the
 * data-smart-paste-scope attribute) while a PYTHON file is open and
 * the clipboard carries convertible structure (CSV / JSON / URL —
 * lib/smart-paste's detector), holds the native paste and opens the
 * Smart Paste dialog with the conversion offers. Prose, code and
 * every non-Python file paste untouched.
 *
 * Returns the dialog's open state, the intercepted clipboard text
 * and the insert helper (refocuses the held textarea and runs the
 * same execCommand insert the extension-insert path uses — native
 * undo stays intact; execCommand refusals fall back to a manual
 * selection splice + input event).
 */
export function useSmartPaste({
    isPythonFile,
    codeViewerInsert,
}: {
    /** Whether the OPEN file is Python (the offer only applies there). */
    isPythonFile: boolean;
    /** Manual-open fallback: insert with no held textarea target (the
     *  praxam:clipboard-insert window event the CodeViewer /
     *  FileViewer listen for). */
    codeViewerInsert: (text: string) => void;
}) {
    const [smartPasteOpen, setSmartPasteOpen] = React.useState(false);
    const [smartPasteText, setSmartPasteText] = React.useState("");
    // The EDITOR CONTEXT captured at interception time (the "Smart Paste
    // context awareness" feature): the target textarea's full buffer +
    // the caret's 1-based line — the dialog adapts indentation, dedupes
    // imports and renames colliding declarations against THIS snapshot.
    const [smartPasteContext, setSmartPasteContext] = React.useState<{bufferText: string; cursorLine: number} | null>(null);
    // The editor textarea the intercepted paste landed in (refocused
    // when the chosen conversion inserts).
    const smartPasteTargetRef = React.useRef<HTMLTextAreaElement | null>(null);
    // isPythonFile lives in a ref so the listener identity stays
    // stable across renders (one add/remove pair per mount).
    const isPythonRef = React.useRef(isPythonFile);
    React.useEffect(() => {
        isPythonRef.current = isPythonFile;
    }, [isPythonFile]);

    // The interceptor itself.
    React.useEffect(() => {
        const onPaste = (e: ClipboardEvent) => {
            if (e.defaultPrevented) return;
            const target = e.target;
            if (!(target instanceof HTMLTextAreaElement)) return;
            if (!target.closest("[data-smart-paste-scope]")) return;
            if (target.dataset.multicaret === "1") {
                // MULTI-CARET SMART-PASTE CONVERSIONS: the paste used to fall
                // straight through to raw multi-caret insertion (the dialog is
                // single-caret-scoped). Python files with a CONVERTIBLE
                // clipboard now get the SAME offer dialog — the chosen
                // conversion comes back through praxam:multicaret-paste and
                // inserts at EVERY caret (one undo group). Non-Python files
                // and non-convertible text keep the raw multi-caret paste.
                if (!isPythonRef.current) return;
                const mcText = e.clipboardData?.getData("text/plain") ?? "";
                if (!mcText.trim()) return;
                if (smartPasteOffers(mcText).length === 0) return;
                e.preventDefault();
                smartPasteTargetRef.current = target;
                setSmartPasteText(mcText);
                setSmartPasteContext({bufferText: target.value, cursorLine: target.value.slice(0, target.selectionStart).split("\n").length});
                setSmartPasteOpen(true);
                return;
            }
            if (!isPythonRef.current) return;
            const text = e.clipboardData?.getData("text/plain") ?? "";
            if (!text.trim()) return;
            if (smartPasteOffers(text).length === 0) return;
            e.preventDefault();
            smartPasteTargetRef.current = target;
            setSmartPasteText(text);
            setSmartPasteContext({bufferText: target.value, cursorLine: target.value.slice(0, target.selectionStart).split("\n").length});
            setSmartPasteOpen(true);
        };
        document.addEventListener("paste", onPaste, {capture: true});
        return () => document.removeEventListener("paste", onPaste, {capture: true} as EventListenerOptions);
    }, []);

    /** Insert the chosen conversion at the intercepted caret (or the
     *  editor-insert path when the dialog was opened manually). */
    const applySmartPaste = React.useCallback(
        (insert: string) => {
            const ta = smartPasteTargetRef.current;
            if (ta) {
                // MULTI-CARET ROUTE: the held paste came from a multi-caret
                // editor — the conversion inserts at EVERY caret through the
                // viewer's praxam:multicaret-paste listener (one undo group).
                if (ta.dataset.multicaret === "1") {
                    ta.focus();
                    window.dispatchEvent(new CustomEvent("praxam:multicaret-paste", {detail: {text: insert}}));
                    smartPasteTargetRef.current = null;
                    return;
                }
                ta.focus();
                const ok = document.execCommand("insertText", false, insert);
                if (!ok) {
                    // execCommand refused (rare) — splice manually at the
                    // selection and fire input so the editor syncs.
                    const start = ta.selectionStart;
                    const end = ta.selectionEnd;
                    ta.value = ta.value.slice(0, start) + insert + ta.value.slice(end);
                    ta.selectionStart = ta.selectionEnd = start + insert.length;
                    ta.dispatchEvent(new Event("input", {bubbles: true}));
                }
                smartPasteTargetRef.current = null;
                return;
            }
            codeViewerInsert(insert);
        },
        [codeViewerInsert]
    );

    return {
        smartPasteOpen,
        setSmartPasteOpen,
        smartPasteText,
        setSmartPasteText,
        smartPasteContext,
        applySmartPaste,
    };
}
