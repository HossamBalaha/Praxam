/**
 * doc-inventory.test.ts — unit tests for src/lib/doc-inventory.ts (the
 * PURE project-documentation inventory behind Docstring Studio's
 * "Generate README section" action).
 *
 * Covered:
 *   - counts: module-level functions, classes and their methods, with
 *     correct 1-based line references
 *   - private (_leading-underscore) and __dunder__ names are skipped
 *   - the `__all__` export list parses (quoted names, multi-entry)
 *   - self/cls are stripped from method parameter lists
 *   - decorators never shift a function's reported line
 *   - the module docstring survives a shebang/comment header
 *   - the renderer's Markdown shape (headings, bullets, L refs)
 */
import {describe, expect, it} from "vitest";
import {BuildDocInventory, BuildModuleInventory, RenderReadmeSection} from "@/lib/doc-inventory";

/** The fixture module — every shape the inventory must handle. */
const MODULE_SOURCE = [
    "#!/usr/bin/env python",
    "# a license header comment",
    "\"\"\"A service module.",
    "",
    "It does things.",
    "\"\"\"",
    "",
    "from typing import Any",
    "",
    "__all__ = [\"load\", \"save\", \"Store\"]",
    "",
    "MAX_RETRIES = 3",
    "",
    "def load(path, *, encoding=\"utf-8\"):",
    "    \"\"\"Load a document. Returns the parsed tree.\"\"\"",
    "    return {}",
    "",
    "def _private_helper(x):",
    "    \"\"\"Never appears in the inventory.\"\"\"",
    "    return x",
    "",
    "def save(path, data, indent=2):",
    "    return True",
    "",
    "class Store:",
    "    \"\"\"A tiny key-value store.\"\"\"",
    "",
    "    def __init__(self, path):",
    "        self.path = path",
    "",
    "    def get(self, key, default=None):",
    "        \"\"\"Fetch one key.\"\"\"",
    "        return default",
    "",
    "    def _compact(self):",
    "        pass",
    "",
    "async def flush():",
    "    \"\"\"Flush the store to disk.\"\"\"",
    "    return None",
].join("\n");

describe("BuildModuleInventory — counts and line refs", () => {
    const inv = BuildModuleInventory("pkg/store.py", MODULE_SOURCE);

    it("counts the public module-level functions (private skipped)", () => {
        expect(inv.functions.map((f) => f.name)).toEqual(["load", "save", "flush"]);
    });

    it("reports each function's 1-based def line (decorators and comments never shift it)", () => {
        const byName = new Map(inv.functions.map((f) => [f.name, f]));
        expect(byName.get("load")?.line).toBe(14);
        expect(byName.get("save")?.line).toBe(22);
        // The async keyword is part of the header, not a shift.
        expect(byName.get("flush")?.line).toBe(38);
    });

    it("counts the public class and its PUBLIC methods (self stripped, _compact and __init__ skipped)", () => {
        expect(inv.classes).toHaveLength(1);
        const store = inv.classes[0];
        expect(store.name).toBe("Store");
        expect(store.line).toBe(25);
        // _compact and the __init__ dunder are not API — only get survives.
        expect(store.methods.map((m) => m.name)).toEqual(["get"]);
    });

    it("strips self/cls from method params but keeps the rest", () => {
        const get = inv.classes[0].methods.find((m) => m.name === "get");
        expect(get?.params).toEqual(["key", "default"]);
    });

    it("parses the __all__ export list", () => {
        expect(inv.exports).toEqual(["load", "save", "Store"]);
    });

    it("extracts the module docstring after the shebang/comment header", () => {
        expect(inv.doc).toBe("A service module.");
    });

    it("extracts first-sentence function docstrings", () => {
        const load = inv.functions.find((f) => f.name === "load");
        expect(load?.doc).toBe("Load a document.");
        const get = inv.classes[0].methods.find((m) => m.name === "get");
        expect(get?.doc).toBe("Fetch one key.");
    });

    it("collects parameter names with defaults and keyword-only markers", () => {
        const load = inv.functions.find((f) => f.name === "load");
        expect(load?.params).toEqual(["path", "encoding"]);
        const save = inv.functions.find((f) => f.name === "save");
        expect(save?.params).toEqual(["path", "data", "indent"]);
    });
});

describe("BuildDocInventory — totals across modules", () => {
    it("totals functions (module-level + methods) and classes", () => {
        const inventory = BuildDocInventory([
            {path: "pkg/store.py", source: MODULE_SOURCE},
            {path: "empty.py", source: "\"\"\"Nothing here.\"\"\"\n"},
        ]);
        // load/save/flush + Store.get — the __init__ dunder and
        // _private helpers are skipped, so public functions = 4.
        expect(inventory.totals.modules).toBe(2);
        expect(inventory.totals.functions).toBe(4);
        expect(inventory.totals.classes).toBe(1);
        expect(inventory.totals.exports).toBe(3);
        // The empty module still carries its docstring.
        expect(inventory.modules[1].doc).toBe("Nothing here.");
    });
});

describe("RenderReadmeSection — the Markdown draft", () => {
    const inventory = BuildDocInventory([{path: "pkg/store.py", source: MODULE_SOURCE}]);

    it("renders the heading, totals line, module section and L refs", () => {
        const md = RenderReadmeSection(inventory, {projectName: "My Project"});
        expect(md).toContain("## My Project — API overview");
        expect(md).toContain("1 Python module");
        expect(md).toContain("### `pkg/store`");
        expect(md).toContain("A service module.");
        expect(md).toContain("**Exports:** `load`, `save`, `Store`");
        expect(md).toContain("- `Store` (L25) — A tiny key-value store.");
        expect(md).toContain("- `load(path, encoding)` (L14) — Load a document.");
        expect(md).toContain("  - `get(key, default)` (L31)");
        // Private helpers never leak into the draft.
        expect(md).not.toContain("_private_helper");
        expect(md).not.toContain("_compact");
    });

    it("renders the empty-project placeholder", () => {
        const md = RenderReadmeSection({modules: [], totals: {modules: 0, functions: 0, classes: 0, exports: 0}});
        expect(md).toContain("_No Python modules found in this project._");
    });
});
