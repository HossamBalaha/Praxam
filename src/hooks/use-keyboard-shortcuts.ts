"use client";

import * as React from "react";
import {matchesShortcut} from "@/lib/shortcuts";

/**
 * useKeyboardShortcuts
 *
 * Wires up the global keyboard shortcuts:
 * Ctrl/Cmd+K → open the search dialog
 * Ctrl/Cmd+P → open the search dialog (the desktop editor "quick open" convention)
 * Ctrl/Cmd+H → open the run history drawer
 * Ctrl/Cmd+/ → open the snippet palette
 * Ctrl/Cmd+Enter → run the currently selected script
 * Ctrl/Cmd+, → open the Settings dialog
 * Ctrl/Cmd+B → toggle the file-tree sidebar (desktop) / drawer (mobile)
 * Ctrl/Cmd+J → toggle the bottom Output/Diagnostics/Notes panel
 * Ctrl/Cmd+Shift+R → refresh the folder tree from disk
 * (avoid clobbering the browser's Cmd+R reload)
 * Ctrl/Cmd+Shift+P → open the command palette (handled separately in page.tsx)
 * Ctrl/Cmd+Shift+T → reopen last closed tab (handled separately in page.tsx)
 * Ctrl/Cmd+. → stop the running script (if any)
 * Ctrl/Cmd+S → save the current file (via the CodeViewer imperative ref)
 * Ctrl/Cmd+Shift+F → format the current file (black/ruff, via the ref)
 * Ctrl/Cmd+Alt+S → save all open tabs
 * Ctrl/Cmd+Alt+F → open find-and-replace (via the ref)
 *
 * NOTE: ⌘⇧T is intentionally NOT bound here to avoid a double-fire
 * conflict with the editor's "reopen closed tab" handler in page.tsx.
 * The theme toggle has no global shortcut — use the Tools menu or the
 * right-edge theme button.
 *
 * CONTEXT-AWARE Ctrl/Cmd+A: "when the cursor is in the editor it selects
 * the code, and when the cursor is in the output it selects the output
 * code; if am outside those areas; don't do anything; don't select the
 * whole IDE". A focused INPUT/TEXTAREA keeps its native select-all (the
 * edit-mode editor textarea case); otherwise the last-clicked text region
 * decides — editor → the rendered code <pre>, output → the output tab's
 * readback text, other chrome → nothing (preventDefault, so the browser
 * never sweeps the whole IDE document).
 *
 * Modifier handling respects both Mac (Cmd) and Windows/Linux (Ctrl).
 * Shortcuts are disabled while the user is typing in a text field,
 * including Ctrl/Cmd+Enter (the global run binding used to
 * fire from inside any focused textarea — while the AI chat, commit
 * dialog and search dialog were typing there, one ⌘↵ both submitted
 * the dialog AND started a run). The stdin box keeps ⌘↵-to-run via
 * its own local handler in page.tsx. Save/format still target the
 * editor textarea and fire while it's focused.
 */
interface ShortcutHandlers {
    /** Clipboard-ring paste (Ctrl/Cmd+Shift+V + digit): insert the
     *  ring slot's entry (parity — see lib/ClipboardHistory.ts). */
    onClipboardRingPaste?: (slot: number) => void;
    onOpenSearch: () => void;
    onOpenHistory: () => void;
    onOpenSnippets?: () => void;
    onRun: () => void;
    onOpenSettings: () => void;
    onToggleSidebar?: () => void;
    onToggleBottomPanel?: () => void;
    onToggleAiChat?: () => void;
    onToggleHeaderSource?: () => void;
    onRefresh?: () => void;
    onStop?: () => void;
    canStop?: boolean;
    onSave?: () => void;
    onSaveAll?: () => void;
    onFormat?: () => void;
    onReplace?: () => void;
    // code font zoom (⌘= / ⌘- / ⌘0)…
    onZoomIn?: () => void;
    onZoomOut?: () => void;
    onZoomReset?: () => void;
    // …and editor-tab switching (⌘PageUp/Down + Alt+1…9).
    onNextTab?: () => void;
    onPrevTab?: () => void;
    onTabByIndex?: (n: number) => void;
    // CONTEXT-AWARE SELECT-ALL, the honest-empty half: when Ctrl/Cmd+A
    // resolves to a region with NOTHING to select (no code open, no
    // output, focus outside both panes) the handler fires this instead
    // of silently doing nothing — the page wires it to a toast
    // ("maybe u can toast nothing to select; the same when the code is
    // not opened or nothing to select; toast that").
    onNothingToSelect?: (reason: "no-code" | "no-output" | "outside") => void;
}

/* ── TEXT-REGION TRACKING for the context-aware Ctrl/Cmd+A ─────────
 * The last pane the user CLICKED into (editor surface vs bottom panel
 * vs other chrome) — a click on non-focusable rendered text (the view-
 * mode code, the output readback) never moves DOM focus, so focus alone
 * can't tell where "the cursor" is. Capture-phase mousedown records the
 * region; Ctrl+A resolves against it. */
let lastTextRegion: "editor" | "output" | null = null;

/** Read the last-clicked text region (module-level tracker) — the page's
 * zoom callbacks use it to route ⌘=/⌘-/⌘0 to the OUTPUT zoom when the
 * user's last click landed in the bottom panel, mirroring the editor
 * toolbar's behavior (the keyboard path used to always zoom the code
 * font regardless of where the caret was). */
export function getLastTextRegion(): "editor" | "output" | null {
    return lastTextRegion;
}

/** Select every text node of one element (single Range). */
function selectContentsOf(el: Element) {
    const sel = window.getSelection();
    if (!sel) return;
    const range = document.createRange();
    range.selectNodeContents(el);
    sel.removeAllRanges();
    sel.addRange(range);
}

export function useKeyboardShortcuts(handlers: ShortcutHandlers) {
    // Keep a ref to the latest handlers so we don't re-bind the listener
    // every render.
    const ref = React.useRef(handlers);
    React.useEffect(() => {
        ref.current = handlers;
    }, [handlers]);

    React.useEffect(() => {
        // ── TEXT-REGION TRACKER — capture-phase so it fires before any
        //    component's own mousedown handlers can stopPropagation.
        const trackTextRegion = (e: Event) => {
            const target = e.target as HTMLElement | null;
            if (!target || typeof target.closest !== "function") return;
            if (target.closest('[data-bottom-panel]')) {
                // The TERMINAL sits inside the bottom panel but shares the
                // CODE font and its zoom rule (Ctrl+wheel over it adjusts the
                // code font) — a click there must track the EDITOR region so
                // the keyboard zoom path (Ctrl+= / Ctrl+- / Ctrl+0) adjusts
                // the code font too, not the output zoom (the wheel path
                // already excludes the terminal; the keyboard path did not).
                lastTextRegion = target.closest('[data-tutorial="terminal-panel"]') ? "editor" : "output";
                return;
            }
            if (target.closest('[data-tutorial="code-viewer"]')) {
                lastTextRegion = "editor";
                return;
            }
            lastTextRegion = null;
        };
        window.addEventListener("mousedown", trackTextRegion, true);

        // The clipboard-ring chord state (Ctrl/Cmd+Shift+V then a digit).
        let ringChordArmed = false;

        const onKeyDown = (e: KeyboardEvent) => {
            // ── Alt+1…9 → jump straight to editor tab N (9 =
            //    the LAST tab, browser convention). Checked BEFORE the ⌘
            //    gate below (Alt-modified keys carry no Ctrl/Meta). Resolved
            //    via e.code so macOS's special-character Alt combos can't
            //    spoof the digit, and it works on every keyboard layout.
            //    TYPING GATE — on macOS Option+digit TYPES a special
            //    character (¡ ™ £ …); while the caret is in an input,
            //    textarea or contenteditable the switch must NOT fire
            //    (it used to preventDefault() the character AND yank the
            //    tab out from under the user mid-typing — every sibling
            //    branch below gates on isTyping; this one ran first).
            const tabSwitchTarget = e.target as HTMLElement | null;
            const altTyping =
                !!tabSwitchTarget &&
                (tabSwitchTarget.tagName === "INPUT" ||
                    tabSwitchTarget.tagName === "TEXTAREA" ||
                    tabSwitchTarget.isContentEditable);
            if (
                e.altKey &&
                !e.metaKey &&
                !e.ctrlKey &&
                !e.shiftKey &&
                !e.repeat &&
                !altTyping &&
                /^Digit[1-9]$/.test(e.code) &&
                ref.current.onTabByIndex
            ) {
                e.preventDefault();
                ref.current.onTabByIndex(Number(e.code.slice(5)));
                return;
            }

            const mod = e.metaKey || e.ctrlKey;
            if (!mod) {
                // MOD RELEASED — the chord state dies with the modifier:
                // the disarm check below used to sit AFTER this early
                // return, so keys typed with Ctrl/Cmd released never
                // disarmed the chord and a later ⌘⇧<digit> fired a phantom
                // ring paste (the documented contract is "any other key
                // disarms").
                if (ringChordArmed) ringChordArmed = false;
                return;
            }
            if (e.repeat) return;

            // ── CLIPBOARD RING PASTE (parity): Ctrl/Cmd+Shift+V followed
            //    by a digit 0..9 inserts that RING SLOT's entry directly
            //    (9 = the newest copy … 0 = the ring's tail). Implemented
            //    as the chord — Ctrl+Shift+V ALONE keeps the OS
            //    paste-without-formatting behavior; the DIGIT pressed
            //    while the chord is held performs the ring paste.
            if (e.shiftKey && !e.altKey && (e.key === "v" || e.key === "V")) {
                ringChordArmed = true;
                return; // the next digit keydown completes the chord
            }
            if (ringChordArmed && e.shiftKey && !e.altKey && /^Digit[0-9]$/.test(e.code)) {
                // MOD GUARD: the digit must be pressed while the FULL
                // chord (Ctrl/Cmd + Shift) is still held — the check below used
                // to pass with Shift ALONE, so a plain Shift+5 typed after
                // arming fired a phantom clipboard-ring paste.
                if (!e.metaKey && !e.ctrlKey) {
                    ringChordArmed = false; // chord broken — disarm
                } else {
                    ringChordArmed = false;
                    e.preventDefault();
                    const slot = Number(e.code.slice(5));
                    if (ref.current.onClipboardRingPaste) ref.current.onClipboardRingPaste(slot);
                }
                return;
            }
            if (ringChordArmed && (!e.shiftKey || e.key === "Escape")) {
                ringChordArmed = false; // any other key disarms the chord
            }

            const target = e.target as HTMLElement | null;
            const isTyping =
                !!target &&
                (target.tagName === "INPUT" ||
                    target.tagName === "TEXTAREA" ||
                    target.isContentEditable);

            // ── CONTEXT-AWARE SELECT-ALL (Ctrl/Cmd+A, no Shift/Alt). A
            //    focused field keeps the native behavior (the edit-mode
            //    editor textarea selects its code; a search input selects
            //    its text). Otherwise the last-clicked region decides:
            //    editor → select the rendered code <pre>; output → select
            //    the output tab's readback text; anything else → nothing
            //    at all (preventDefault keeps the browser from sweeping
            //    the whole IDE document — "don't select the whole IDE!").
            if (
                !e.shiftKey &&
                !e.altKey &&
                (e.key === "a" || e.key === "A" || e.code === "KeyA")
            ) {
                if (isTyping) return; // native field select-all
                e.preventDefault();
                if (lastTextRegion === "editor") {
                    const pre = document.querySelector(
                        '[data-tutorial="code-viewer"] pre'
                    );
                    if (pre) {
                        selectContentsOf(pre);
                    } else {
                        // No code surface — nothing to select.
                        ref.current.onNothingToSelect?.("no-code");
                    }
                } else if (lastTextRegion === "output") {
                    const panel = document.querySelector("[data-bottom-panel]");
                    if (!panel) {
                        ref.current.onNothingToSelect?.("no-output");
                        return;
                    }
                    // The visible output readback text (marked
                    // data-selectable-output in the Output panel). ONLY
                    // the marked readback surfaces are selectable — the
                    // old whole-panel fallback swept the PANEL CHROME
                    // (tab strip, toolbar buttons, resize handles) when
                    // no marked element was visible but other bottom-
                    // panel text existed ("can still select panel
                    // chrome"). No visible readback → the nothing-to-
                    // select toast, exactly like Ctrl+A on an empty
                    // panel.
                    const marked = Array.from(
                        panel.querySelectorAll<HTMLElement>("[data-selectable-output]")
                    ).filter((el) => el.offsetParent !== null);
                    if (marked.length > 0) {
                        selectContentsOf(marked[0]);
                    } else {
                        // The panel is up but carries no selectable readback.
                        ref.current.onNothingToSelect?.("no-output");
                    }
                } else {
                    // Focus/click outside both text panes — nothing to
                    // select, and the default is already prevented so the
                    // browser can't sweep the whole IDE document.
                    ref.current.onNothingToSelect?.("outside");
                }
                return;
            }

            // ── Use the customizable shortcut bindings via matchesShortcut.
            // This reads the effective binding (custom if the user
            //    rebound it in Settings → Shortcuts, else the default) and
            //    checks whether the event matches. Falls back gracefully if
            //    a shortcut ID isn't in the config.

            // view.searchScripts — open search palette (⌘K).
            if (matchesShortcut(e, "view.searchScripts")) {
                if (isTyping) return;
                e.preventDefault();
                ref.current.onOpenSearch();
                return;
            }

            // view.history — open run history drawer (⌘⇧H). Previously bound
            // to ⌘H which hijacks macOS's system-wide "Hide Application"
            // shortcut. Routed through matchesShortcut so users can rebind
            // it via Settings → Shortcuts (the old hardcoded check bypassed
            // the customizable bindings system).
            if (matchesShortcut(e, "view.toggleHistory")) {
                if (isTyping) return;
                e.preventDefault();
                ref.current.onOpenHistory();
                return;
            }

            // nav.snippets — open snippet palette (⌘⇧S by default).
            // this used to be a HARDCODED ⌘/ check that collided
            // with editor.toggleComment's ⌘/ (the double-bind) and bypassed
            // the customizable bindings system — it now routes through
            // matchesShortcut like every other binding.
            if (matchesShortcut(e, "nav.snippets")) {
                if (isTyping) return;
                if (ref.current.onOpenSnippets) {
                    e.preventDefault();
                    ref.current.onOpenSnippets();
                    return;
                }
            }

            // file.settings — open Settings dialog (⌘,).
            if (matchesShortcut(e, "file.settings")) {
                if (isTyping) return;
                e.preventDefault();
                ref.current.onOpenSettings();
                return;
            }

            // view.toggleHeaderSource — the C/C++ header ↔ source jump (⌘⌥O).
            if (matchesShortcut(e, "view.toggleHeaderSource")) {
                if (ref.current.onToggleHeaderSource) {
                    e.preventDefault();
                    ref.current.onToggleHeaderSource();
                    return;
                }
            }

            // view.toggleSidebar — toggle the file-tree sidebar (⌘B).
            if (matchesShortcut(e, "view.toggleSidebar")) {
                if (isTyping) return;
                if (ref.current.onToggleSidebar) {
                    e.preventDefault();
                    ref.current.onToggleSidebar();
                    return;
                }
            }

            // view.toggleBottomPanel — toggle the bottom panel (⌘J).
            if (matchesShortcut(e, "view.toggleBottomPanel")) {
                if (isTyping) return;
                if (ref.current.onToggleBottomPanel) {
                    e.preventDefault();
                    ref.current.onToggleBottomPanel();
                    return;
                }
            }

            // view.toggleAiChat — toggle the AI chat sidebar (⌘⇧L).
            if (matchesShortcut(e, "view.toggleAiChat")) {
                if (isTyping) return;
                if (ref.current.onToggleAiChat) {
                    e.preventDefault();
                    ref.current.onToggleAiChat();
                    return;
                }
            }

            // view.refreshTree — refresh the folder tree (⌘⇧R).
            if (matchesShortcut(e, "view.refreshTree")) {
                if (isTyping) return;
                if (ref.current.onRefresh) {
                    e.preventDefault();
                    ref.current.onRefresh();
                    return;
                }
            }

            // view.zoomIn / view.zoomOut / view.zoomReset — font zoom + tab switching.
            // ⌘= / ⌘- / ⌘0 adjust the CODE font size (the same setting the
            // View menu and Settings → Editor drive, 10–20 px). Deliberately
            // NOT gated behind isTyping: zooming while the caret sits in the
            // editor textarea is the normal the desktop editor flow, and the combos have
            // no in-textarea meaning to clobber.
            if (matchesShortcut(e, "view.zoomIn")) {
                e.preventDefault();
                ref.current.onZoomIn?.();
                return;
            }
            if (matchesShortcut(e, "view.zoomOut")) {
                e.preventDefault();
                ref.current.onZoomOut?.();
                return;
            }
            if (matchesShortcut(e, "view.zoomReset")) {
                e.preventDefault();
                ref.current.onZoomReset?.();
                return;
            }

            // nav.nextTab / nav.prevTab — ⌘PageDown / ⌘PageUp
            // cycle the editor tabs. Also not isTyping-gated (the desktop editor switches
            // tabs from inside the editor too; the browser reserves these
            // combos for tab switching, which we intentionally override).
            if (matchesShortcut(e, "nav.nextTab")) {
                if (ref.current.onNextTab) {
                    e.preventDefault();
                    ref.current.onNextTab();
                    return;
                }
            }
            if (matchesShortcut(e, "nav.prevTab")) {
                if (ref.current.onPrevTab) {
                    e.preventDefault();
                    ref.current.onPrevTab();
                    return;
                }
            }

            // run.stop — stop the running script (⌘.). Not in config —
            // hardcoded fallback.
            if (mod && !e.shiftKey && !e.altKey && e.key === ".") {
                if (isTyping) return;
                if (ref.current.onStop && ref.current.canStop) {
                    e.preventDefault();
                    ref.current.onStop();
                    return;
                }
            }

            // file.save — save the current file (⌘S).
            if (matchesShortcut(e, "file.save")) {
                if (target && target.tagName === "TEXTAREA") {
                    if (ref.current.onSave) {
                        e.preventDefault();
                        ref.current.onSave();
                        return;
                    }
                }
                if (!isTyping && ref.current.onSave) {
                    e.preventDefault();
                    ref.current.onSave();
                    return;
                }
            }

            // file.saveAll — save all open tabs (⌘⌥S).
            if (matchesShortcut(e, "file.saveAll")) {
                if (isTyping) return;
                if (ref.current.onSaveAll) {
                    e.preventDefault();
                    ref.current.onSaveAll();
                    return;
                }
            }

            // edit.format — format the current file (⌘⇧F).
            if (matchesShortcut(e, "edit.format")) {
                if (target && target.tagName === "TEXTAREA") {
                    if (ref.current.onFormat) {
                        e.preventDefault();
                        ref.current.onFormat();
                        return;
                    }
                }
                if (!isTyping && ref.current.onFormat) {
                    e.preventDefault();
                    ref.current.onFormat();
                    return;
                }
            }

            // edit.replace — find and replace (⌘⌥F).
            if (matchesShortcut(e, "edit.replace")) {
                if (isTyping) return;
                if (ref.current.onReplace) {
                    e.preventDefault();
                    ref.current.onReplace();
                    return;
                }
            }

            // run.run — run the current script (⌘↵). Not in config —
            // hardcoded fallback.
            // gated behind isTyping like every other global
            // shortcut — pressing ⌘↵ while typing in the chat input, commit
            // message or search box must submit THAT component, not also
            // start a script run.
            if (mod && !e.shiftKey && !e.altKey && e.key === "Enter") {
                if (isTyping) return;
                e.preventDefault();
                ref.current.onRun();
                return;
            }
        };

        window.addEventListener("keydown", onKeyDown);
        return () => {
            window.removeEventListener("keydown", onKeyDown);
            window.removeEventListener("mousedown", trackTextRegion, true);
        };
    }, []);
}
