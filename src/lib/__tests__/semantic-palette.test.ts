/**
 * semantic-palette.test — the user palette of the semantic-highlight
 * FALLBACK overlay: the load gate (valid hex survives, everything else
 * drops), the save path (cleaning + the empty-palette clear), and the
 * document-root application (a present class sets its variable, an
 * absent class removes the inline override so the theme default
 * cascades back).
 */
import {afterEach, describe, expect, it} from "vitest";
import {stubGlobal, unstubAllGlobals} from "./helpers/runner-compat";
import {
    ApplySemanticPalette,
    BootSemanticPalette,
    LoadSemanticPalette,
    SaveSemanticPalette,
    SEMANTIC_PALETTE_CLASSES,
} from "@/lib/semantic-palette";

// The localStorage stub backing the store (the user-css.test pattern).
function makeLocalStorage(): Storage {
    const store = new Map<string, string>();
    return {
        getItem: (k: string) => (store.has(k) ? store.get(k)! : null),
        setItem: (k: string, v: string) => void store.set(k, String(v)),
        removeItem: (k: string) => void store.delete(k),
        clear: () => void store.clear(),
        key: (i: number) => Array.from(store.keys())[i] ?? null,
        get length() {
            return store.size;
        },
    };
}

/** A window + document stub with a recording style map. */
function makeDom(): {style: Map<string, string>; listeners: Map<string, (event: StorageEvent) => void>} {
    const style = new Map<string, string>();
    const listeners = new Map<string, (event: StorageEvent) => void>();
    stubGlobal("window", {
        localStorage: makeLocalStorage(),
        addEventListener: (name: string, handler: (event: StorageEvent) => void) => void listeners.set(name, handler),
        removeEventListener: (name: string) => void listeners.delete(name),
    });
    stubGlobal("document", {
        documentElement: {
            style: {
                setProperty: (name: string, value: string) => void style.set(name, value),
                removeProperty: (name: string) => void style.delete(name),
            },
        },
    });
    return {style, listeners};
}

afterEach(() => {
    unstubAllGlobals();
});

describe("LoadSemanticPalette (the validation gate)", () => {
    it("reads an empty palette from a missing record.", () => {
        makeDom();
        expect(LoadSemanticPalette()).toEqual({});
    });

    it("keeps valid hex overrides and drops everything else.", () => {
        makeDom();
        window.localStorage.setItem(
            "praxam.semantic.palette",
            JSON.stringify({
                function: "#10b981",
                method: "#10B981", // upper-case hex is normalized, not dropped
                class: "javascript:alert(1)", // not a color — dropped
                type: "#12345", // too short — dropped
                macro: 42, // not a string — dropped
                unknownClass: "#ff0000", // not an overlay class — dropped
            })
        );
        const palette = LoadSemanticPalette();
        expect(palette).toEqual({function: "#10b981", method: "#10b981"});
    });

    it("treats a corrupt record as empty (never throws).", () => {
        makeDom();
        window.localStorage.setItem("praxam.semantic.palette", "{not json");
        expect(LoadSemanticPalette()).toEqual({});
    });
});

describe("SaveSemanticPalette + ApplySemanticPalette (the document-root wiring)", () => {
    it("saves the cleaned palette and sets the CSS variables it contains.", () => {
        makeDom();
        SaveSemanticPalette({function: "#ff5f00", type: "nonsense"});
        // The valid entry persisted; the invalid one never reached storage.
        expect(LoadSemanticPalette()).toEqual({function: "#ff5f00"});
    });

    it("applies every valid class and REMOVES the absent classes' overrides.", () => {
        const dom = makeDom();
        ApplySemanticPalette({function: "#123456", macro: "#abcdef"});
        expect(dom.style.get("--sem-function")).toBe("#123456");
        expect(dom.style.get("--sem-macro")).toBe("#abcdef");
        // An absent class must not carry a stale inline override — the
        // theme-default stylesheet value has to cascade back in.
        expect(dom.style.has("--sem-method")).toBe(false);
        // Re-applying an EMPTY palette clears every override.
        ApplySemanticPalette({});
        expect(dom.style.has("--sem-function")).toBe(false);
        expect(dom.style.has("--sem-macro")).toBe(false);
    });

    it("an empty palette clears the stored record (the theme defaults win).", () => {
        makeDom();
        SaveSemanticPalette({function: "#ff5f00"});
        expect(window.localStorage.getItem("praxam.semantic.palette")).not.toBeNull();
        SaveSemanticPalette({});
        expect(window.localStorage.getItem("praxam.semantic.palette")).toBeNull();
    });

    it("is a no-op without a DOM (SSR safety).", () => {
        unstubAllGlobals();
        expect(() => ApplySemanticPalette({function: "#123456"})).not.toThrow();
        expect(() => BootSemanticPalette()).not.toThrow();
    });
});

describe("BootSemanticPalette (the boot + cross-tab path)", () => {
    it("applies the stored palette on boot and returns a cleanup function.", () => {
        const dom = makeDom();
        window.localStorage.setItem("praxam.semantic.palette", JSON.stringify({type: "#00aa88"}));
        const dispose = BootSemanticPalette();
        expect(dom.style.get("--sem-type")).toBe("#00aa88");
        expect(typeof dispose).toBe("function");
        expect(dom.listeners.has("storage")).toBe(true);
        expect(() => dispose()).not.toThrow();
        expect(dom.listeners.has("storage")).toBe(false);
    });
});

describe("SEMANTIC_PALETTE_CLASSES (the class inventory)", () => {
    it("carries exactly the overlay's seven classes.", () => {
        expect([...SEMANTIC_PALETTE_CLASSES]).toEqual([
            "function",
            "method",
            "class",
            "type",
            "macro",
            "variable",
            "namespace",
        ]);
    });
});
