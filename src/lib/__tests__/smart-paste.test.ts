/**
 * Smart Paste tests — clipboard detection and the three conversions.
 */
import {describe, expect, it} from "vitest";
import {
    csvToDataFrame,
    detectPasteKind,
    jsonToPython,
    smartPasteOffers,
    urlToCitationComment,
} from "@/lib/smart-paste";

describe("clipboard detection", () => {
    it("detects CSV with headers and consistent columns", () => {
        const stats = detectPasteKind("name,score\nada,99\nlinus,87");
        expect(stats.kind).toBe("csv");
        expect(stats.headers).toEqual(["name", "score"]);
        expect(stats.rows).toBe(2);
        expect(stats.columns).toBe(2);
    });

    it("detects TAB-delimited spreadsheet copies as CSV", () => {
        const stats = detectPasteKind("city\tpop\ncairo\t9.5\n东京\t21\n");
        expect(stats.kind).toBe("csv");
        expect(stats.columns).toBe(2);
    });

    it("detects JSON objects and arrays", () => {
        expect(detectPasteKind('{"a": 1, "b": true}').kind).toBe("json-object");
        expect(detectPasteKind('[{"x": 1}, {"x": 2}]').kind).toBe("json-array");
    });

    it("detects bare URLs", () => {
        expect(detectPasteKind("https://example.com/paper?q=1").kind).toBe("url");
    });

    it("does not misread prose or code as structured data", () => {
        expect(detectPasteKind("hello world, how are you\nfine thanks").kind).toBe("text");
        expect(detectPasteKind("def f():\n    return 1").kind).toBe("code");
    });
});

describe("the conversions", () => {
    it("converts CSV into a pd.DataFrame literal with typed cells", () => {
        const py = csvToDataFrame("name,score,active\nada,99,true\nlinus,87,false");
        expect(py).toContain("import pandas as pd");
        expect(py).toContain('"name": ["ada", "linus"],');
        expect(py).toContain('"score": [99, 87],');
        expect(py).toContain('"active": [True, False],');
        expect(py).toContain("pd.DataFrame({");
    });

    it("deduplicates twin CSV headers", () => {
        const py = csvToDataFrame("x,x\n1,2\n3,4");
        expect(py).toContain('"x": [1, 3],');
        expect(py).toContain('"x_2": [2, 4],');
    });

    it("converts JSON objects into Python dict literals", () => {
        const py = jsonToPython('{"api": "v2", "ok": true, "retries": null, "limit": 5}');
        expect(py).toContain('"api": "v2"');
        expect(py).toContain('"ok": True');
        expect(py).toContain('"retries": None');
        expect(py).toContain('"limit": 5');
        expect(py.startsWith("data = {")).toBe(true);
    });

    it("converts JSON arrays into list literals", () => {
        const py = jsonToPython('[1, "two", {"three": false}]');
        expect(py).toContain("1,");
        expect(py).toContain('"two"');
        expect(py).toContain('"three": False');
        expect(py.startsWith("data: list = [")).toBe(true);
    });

    it("keeps nested structures indented and valid", () => {
        const py = jsonToPython('{"outer": {"inner": [1, 2]}}');
        expect(py).toContain('"outer": {');
        expect(py).toContain('"inner": [');
        expect(py).toContain("1,");
    });

    it("renders a dated citation comment for URLs", () => {
        const py = urlToCitationComment("https://www.example.com/paper");
        expect(py).toContain("# Source: example.com — https://www.example.com/paper");
        expect(py).toMatch(/# Accessed: \d{4}-\d{2}-\d{2}/);
        expect(py).toContain("# Citation: example.com.");
    });
});

describe("the offer list", () => {
    it("offers DataFrame for CSV, dict for JSON, citation for URLs", () => {
        expect(smartPasteOffers("a,b\n1,2").map((o) => o.id)).toEqual(["dataframe"]);
        expect(smartPasteOffers('{"x": 1}').map((o) => o.id)).toEqual(["dict"]);
        expect(smartPasteOffers("https://ex.com").map((o) => o.id)).toEqual(["citation"]);
    });

    it("offers nothing for plain text and code", () => {
        expect(smartPasteOffers("just words")).toEqual([]);
        expect(smartPasteOffers("def f(): pass")).toEqual([]);
    });
});
