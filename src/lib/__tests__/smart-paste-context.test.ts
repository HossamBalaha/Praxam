/**
 * Smart Paste CONTEXT AWARENESS tests — the three insertion-time
 * behaviors over (pastedText, bufferText, cursorLine): indentation
 * adaptation to the insertion line, import dedup against the buffer,
 * identifier collision renames, and the composed pipeline.
 */
import {describe, expect, it} from "vitest";
import {
    AdaptIndentation,
    ApplyPasteContext,
    DeduplicateImportLines,
    RenameCollidingDeclarations,
} from "@/lib/smart-paste";

describe("indentation adaptation", () => {
    it("re-indents a multi-line block to the insertion line's leading whitespace", () => {
        const pasted = "def helper():\n    return 42";
        const buffer = "if ready:\n    pass\n";
        expect(AdaptIndentation(pasted, buffer, 2)).toBe("    def helper():\n        return 42");
    });

    it("strips the block's common indent before applying the target indent", () => {
        const pasted = "        x = 1\n            y = 2";
        expect(AdaptIndentation(pasted, "x = 0\n", 1)).toBe("x = 1\n    y = 2");
    });

    it("leaves single-line pastes untouched and collapses whitespace-only lines", () => {
        expect(AdaptIndentation("import pandas as pd", "    if x:\n", 1)).toBe("import pandas as pd");
        expect(AdaptIndentation("a = 1\n   \nb = 2", "    if x:\n", 1)).toBe("    a = 1\n\n    b = 2");
    });

    it("keeps a trailing newline and clamps out-of-range cursor lines to the nearest edge", () => {
        expect(AdaptIndentation("a = 1\nb = 2\n", "    pass\n", 1)).toBe("    a = 1\n    b = 2\n");
        expect(AdaptIndentation("a = 1\nb = 2", "x = 0\n    deep = 1", 99)).toBe("    a = 1\n    b = 2");
    });
});

describe("import dedup", () => {
    it("skips an import the buffer already declares and collapses the stray blank line", () => {
        const pasted = "import pandas as pd\n\ndf = pd.DataFrame({\n    \"a\": [1],\n})";
        const buffer = "import pandas as pd\n\nold = 1\n";
        expect(DeduplicateImportLines(pasted, buffer)).toBe("df = pd.DataFrame({\n    \"a\": [1],\n})");
    });

    it("keeps the import when the buffer does not already declare it", () => {
        const pasted = "import numpy as np\n\narr = np.array([])";
        expect(DeduplicateImportLines(pasted, "import pandas as pd\n")).toBe(pasted);
    });

    it("matches imports regardless of internal whitespace differences", () => {
        expect(DeduplicateImportLines("import pandas as pd\nx = 1", "import   pandas   as   pd\ny = 2")).toBe("x = 1");
    });

    it("treats from-imports like plain imports, only when they truly collide", () => {
        const pasted = "from math import sqrt\nr = sqrt(2)";
        expect(DeduplicateImportLines(pasted, "from math import sqrt\n")).toBe("r = sqrt(2)");
        expect(DeduplicateImportLines(pasted, "from math import pi\n")).toBe(pasted);
    });

    it("never misreads identifiers that merely start with import", () => {
        const pasted = "important = 5\n";
        expect(DeduplicateImportLines(pasted, "important = 1\n")).toBe(pasted);
    });
});

describe("identifier collision renames", () => {
    it("renames a colliding assignment consistently across the snippet", () => {
        const pasted = "df = pd.DataFrame({\"a\": [1]})\nprint(df.head())";
        const buffer = "df = load(\"old.csv\")\n";
        const out = RenameCollidingDeclarations(pasted, buffer);
        expect(out).toContain("df_1 = pd.DataFrame");
        expect(out).toContain("print(df_1.head())");
        expect(out).not.toMatch(/(?:^|[^.\w])df\b/);
    });

    it("renames def and class declarations with all their references", () => {
        const pasted = "def process():\n    return 1\n\nclass Model:\n    pass\n\nprocess()";
        const buffer = "def process():\n    return 0\n\nclass Model:\n    x = 1\n";
        const out = RenameCollidingDeclarations(pasted, buffer);
        expect(out).toContain("def process_1():");
        expect(out).toContain("process_1()");
        expect(out).toContain("class Model_1:");
    });

    it("picks the first free numeric suffix", () => {
        expect(RenameCollidingDeclarations("x = 1", "x = 0\nx_1 = 0\n")).toBe("x_2 = 1");
    });

    it("renames several colliding declarations in one snippet", () => {
        const out = RenameCollidingDeclarations("a = 1\nb = 2\nprint(a, b)", "a = 0\nb = 0\n");
        expect(out).toBe("a_1 = 1\nb_1 = 2\nprint(a_1, b_1)");
    });

    it("leaves attribute access and quoted literals alone", () => {
        expect(RenameCollidingDeclarations("df = 1\nwrap.df = df\n", "df = 0\n")).toBe("df_1 = 1\nwrap.df = df_1\n");
        expect(RenameCollidingDeclarations("label = \"df\"\ndf = 1\n", "df = 0\n")).toBe("label = \"df\"\ndf_1 = 1\n");
    });

    it("leaves the snippet alone when nothing collides or the buffer declares nothing", () => {
        expect(RenameCollidingDeclarations("fresh = 1\nprint(fresh)", "other = 2\n")).toBe("fresh = 1\nprint(fresh)");
        expect(RenameCollidingDeclarations("x = 1\n", "    indented = 0\n")).toBe("x = 1\n");
    });
});

describe("the composed insertion pipeline", () => {
    it("dedups, renames, then re-indents in one pass", () => {
        const pasted = "import pandas as pd\n\ndf = pd.DataFrame({\n    \"a\": [1],\n})";
        const buffer = "import pandas as pd\n\ndf = 0\nif ready:\n    pass\n";
        const out = ApplyPasteContext(pasted, buffer, 5);
        expect(out).toBe("    df_1 = pd.DataFrame({\n        \"a\": [1],\n    })");
    });

    it("returns the paste unchanged without a buffer to match", () => {
        expect(ApplyPasteContext("x = 1", "", 1)).toBe("x = 1");
        expect(ApplyPasteContext("x = 1", null, 1)).toBe("x = 1");
        expect(ApplyPasteContext("x = 1", undefined, 1)).toBe("x = 1");
    });
});
