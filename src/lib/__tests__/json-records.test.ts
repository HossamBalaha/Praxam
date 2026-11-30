/**
 * json-records.test.ts — the record-stream scanner behind the JSON
 * inspector's .jsonl handling. Pins the "Records.jsonl shows
 * 'not valid JSON'" fix: pretty-printed multi-line record streams
 * (each record spanning several lines) must parse as an array of
 * records instead of surfacing the whole-document parse error.
 */
import {describe, expect, it} from "vitest";
import {parseJsonOrRecords, scanJsonRecordStream} from "@/lib/json-records";

/** The exact shape of the sample project's Records.jsonl (12
 * pretty-printed records, 6 lines each — record 2 begins at byte 87,
 * which is where the whole-document parse used to fail). */
const PRETTY_RECORDS = `{
  "sensorId": 1,
  "siteName": "alpha",
  "temperatureC": 21.4,
  "passedQc": true
}
{
  "sensorId": 2,
  "siteName": "beta",
  "temperatureC": -3.8,
  "passedQc": false
}
{
  "sensorId": 3,
  "siteName": "gamma",
  "temperatureC": 18.2,
  "passedQc": true
}`;

describe("scanJsonRecordStream", () => {
    it("scans pretty-printed multi-line object records", () => {
        const out = scanJsonRecordStream(PRETTY_RECORDS);
        expect(out).not.toBeNull();
        expect(out).toHaveLength(3);
        expect((out as Array<{ sensorId: number }>)[1]).toEqual({
            sensorId: 2,
            siteName: "beta",
            temperatureC: -3.8,
            passedQc: false,
        });
    });

    it("scans canonical one-record-per-line NDJSON", () => {
        const out = scanJsonRecordStream('{"a":1}\n{"a":2}\n{"a":3}\n');
        expect(out).toEqual([{a: 1}, {a: 2}, {a: 3}]);
    });

    it("coerces bare NaN / Infinity inside records to null", () => {
        const out = scanJsonRecordStream('{\n  "x": NaN\n}\n{\n  "y": -Infinity\n}');
        expect(out).toEqual([{x: null}, {y: null}]);
    });

    it("handles records containing strings with braces, quotes and escapes", () => {
        const tricky = `{ "code": "a\\"b}c{d", "note": "line\\nbreak \\\\ ok" }
{ "arr": [1, 2, {"deep": "}"}] }`;
        const out = scanJsonRecordStream(tricky);
        expect(out).toEqual([
            {code: 'a"b}c{d', note: "line\nbreak \\ ok"},
            {arr: [1, 2, {deep: "}"}]},
        ]);
    });

    it("accepts array, string and primitive records", () => {
        expect(scanJsonRecordStream("[1, 2]\n[3, 4]")).toEqual([[1, 2], [3, 4]]);
        expect(scanJsonRecordStream('"alpha"\n"beta"')).toEqual(["alpha", "beta"]);
        expect(scanJsonRecordStream("1\n2\n3")).toEqual([1, 2, 3]);
    });

    it("returns null for genuinely broken input", () => {
        // Unterminated object.
        expect(scanJsonRecordStream('{"a": 1')).toBeNull();
        // Trailing garbage after a record.
        expect(scanJsonRecordStream('{"a": 1}\nnot json at all')).toBeNull();
        // Unbalanced close bracket.
        expect(scanJsonRecordStream('{"a": 1}}')).toBeNull();
        // Empty / whitespace-only input.
        expect(scanJsonRecordStream("")).toBeNull();
        expect(scanJsonRecordStream("   \n  ")).toBeNull();
    });
});

describe("parseJsonOrRecords", () => {
    it("returns document for a single whole-document JSON value", () => {
        expect(parseJsonOrRecords('{"a": 1}')).toEqual({kind: "document", value: {a: 1}});
        expect(parseJsonOrRecords("[1, 2, 3]")).toEqual({kind: "document", value: [1, 2, 3]});
        expect(parseJsonOrRecords("42")).toEqual({kind: "document", value: 42});
    });

    it("returns ndjson for canonical line-delimited records", () => {
        expect(parseJsonOrRecords('{"a":1}\n{"a":2}')).toEqual({
            kind: "ndjson",
            value: [{a: 1}, {a: 2}],
        });
    });

    it("returns records for pretty-printed streams (the Records.jsonl fix)", () => {
        const out = parseJsonOrRecords(PRETTY_RECORDS);
        expect(out.kind).toBe("records");
        if (out.kind === "records") {
            expect(out.value).toHaveLength(3);
            expect(out.value[0]).toEqual({
                sensorId: 1,
                siteName: "alpha",
                temperatureC: 21.4,
                passedQc: true,
            });
        }
    });

    it("returns records for a single pretty record with bare NaN", () => {
        const out = parseJsonOrRecords('{\n  "x": NaN\n}');
        expect(out.kind).toBe("records");
        if (out.kind === "records") expect(out.value).toEqual([{x: null}]);
    });

    it("returns the original whole-document error for broken JSON", () => {
        const out = parseJsonOrRecords('{"a": 1}\nbroken {{{');
        expect(out.kind).toBe("error");
        if (out.kind === "error") expect(out.message).toMatch(/JSON|Unexpected/i);
    });

    it("empty content is a document-level error (no records to show)", () => {
        expect(parseJsonOrRecords("").kind).toBe("error");
    });
});
