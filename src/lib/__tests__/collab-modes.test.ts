/**
 * collab-modes.test.ts — unit tests for the interaction-mode contract
 * + the legacy action-label vocabulary that survived the remote-display
 * remodel (lib/collab-modes.ts): the two session modes' metadata and
 * describeMirrorAction's friendly labels — the words the activity
 * feeds, the session card and the Session Replay Studio render.
 */

import {describe, expect, it} from "vitest";
import {COLLAB_MODE_META, describeMirrorAction, type MirrorAction} from "@/lib/collab-modes";

describe("COLLAB_MODE_META (the session's interaction modes)", () => {
    it("documents both remote-display modes.", () => {
        expect(Object.keys(COLLAB_MODE_META).sort()).toEqual(["individual", "mirror"]);
        expect(COLLAB_MODE_META.mirror.short).toBe("Mirror");
        expect(COLLAB_MODE_META.individual.short).toBe("Individual");
        // The blurbs describe the VIEWPORT policy, not the wire: the
        // same stream reaches every popup in both modes.
        expect(COLLAB_MODE_META.mirror.blurb).toContain("same");
        expect(COLLAB_MODE_META.individual.blurb).toContain("own viewport controls");
    });
});

describe("describeMirrorAction (the label-only vocabulary)", () => {
    it("labels the surface changes the IDE page reports.", () => {
        const cases: Array<[MirrorAction, string]> = [
            [{kind: "openFile", folderSlug: "lab", fileSlug: "notes.txt"}, "opened notes.txt"],
            [{kind: "runFile", folderSlug: "lab", fileSlug: "main.py"}, "ran main.py"],
            [{kind: "saveFile", folderSlug: "lab", fileSlug: "main.py"}, "saved main.py"],
            [{kind: "menu", menuId: "file", open: true, sub: null}, "opened the File menu"],
            [{kind: "menu", menuId: "collaborate", open: false}, "closed the Collaborate menu"],
            [{kind: "menuClick", label: "run-file", menuId: "run", x: 1, y: 1}, "used Run file"],
            [{kind: "sidebar", open: false}, "closed the sidebar"],
            [{kind: "rightPanel", open: true}, "opened the right panel"],
            [{kind: "distractionFree", on: true}, "entered distraction-free mode"],
            [{kind: "theme", id: "nord"}, "picked the nord theme"],
            [{kind: "bottomPanel", open: true, tab: "terminal"}, "opened the terminal panel"],
            [{kind: "openTerminal"}, "opened the terminal"],
            [{kind: "stopRun"}, "stopped the run"],
            [{kind: "filesChanged"}, "the project tree changed"],
        ];
        for (const [action, label] of cases) {
            expect(describeMirrorAction(action)).toBe(label);
        }
    });

    it("labels the viewer/keyboard surfaces too.", () => {
        expect(describeMirrorAction({kind: "editMode", on: true})).toBe("switched the editor to edit mode");
        expect(describeMirrorAction({kind: "editMode", on: false})).toBe("switched the editor to view mode");
        expect(describeMirrorAction({kind: "scroll", container: "editor", x: 0.5, y: 0.7})).toBe("scrolled a panel");
        expect(describeMirrorAction({kind: "openDialog", dialogId: "settings"})).toBe("opened settings");
        expect(describeMirrorAction({kind: "closeDialog", dialogId: "search"})).toBe("closed search");
        expect(describeMirrorAction({kind: "switchTab", tabId: "a/b.py"})).toBe("switched to a tab");
        expect(describeMirrorAction({kind: "closeTab", tabId: "a/b.py"})).toBe("closed a tab");
        expect(describeMirrorAction({kind: "dropdown", open: true, label: "New", x: 1, y: 1})).toBe("opened the New dropdown");
        expect(describeMirrorAction({kind: "contextMenu", open: true, x: 0.5, y: 0.5})).toBe("opened a context menu");
        expect(describeMirrorAction({kind: "workspaceState", folder: null, tabs: [], selected: null})).toBe("restored the workspace");
    });
});
