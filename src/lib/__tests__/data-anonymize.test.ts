/**
 * data-anonymize.test.ts — the pure core of the Anonymize Data tool:
 * the PII detectors (value shapes, Luhn, header + value-verified column
 * detection) and every masking strategy (redact / hash / shuffle /
 * faker-lite), plus the CSV and SQL-dump orchestrators.
 */
import {describe, expect, it} from "vitest";
import {
    anonymizeCsvText,
    anonymizeSqlDump,
    anonymizeTable,
    detectPiiColumns,
    detectSqlDumpTargets,
    fakeValue,
    fnv1aPseudonym,
    hashValues,
    isCreditCardShape,
    isEmailShape,
    isIsoDateShape,
    isIpv4Shape,
    isPhoneShape,
    luhnValid,
    mulberry32,
    redactValues,
    shuffleValues,
    type MaskStrategy,
} from "../data-anonymize";

/* ── value-shape detectors ────────────────────────────────────────── */

describe("value-shape detectors", () => {
    it("Luhn validates real card numbers and rejects typos", () => {
        expect(luhnValid("4111111111111111")).toBe(true);
        expect(luhnValid("4111111111111112")).toBe(false);
        expect(luhnValid("5500005555555559")).toBe(true);
        expect(luhnValid("not digits")).toBe(false);
    });

    it("emails, phones, cards, IPv4s and ISO dates", () => {
        expect(isEmailShape("ada@example.com")).toBe(true);
        expect(isEmailShape("not-an-email")).toBe(false);
        expect(isEmailShape("missing@tld")).toBe(false);
        expect(isPhoneShape("+1 (555) 010-1234")).toBe(true);
        expect(isPhoneShape("555.010.1234")).toBe(true);
        expect(isPhoneShape("12345")).toBe(false);
        expect(isCreditCardShape("4111 1111 1111 1111")).toBe(true);
        expect(isCreditCardShape("4111-1111-1111-1111")).toBe(true);
        expect(isCreditCardShape("4111-1111-1111-1112")).toBe(false);
        expect(isCreditCardShape("1234")).toBe(false);
        expect(isIpv4Shape("192.168.1.42")).toBe(true);
        expect(isIpv4Shape("256.1.1.1")).toBe(false);
        expect(isIpv4Shape("1.2.3")).toBe(false);
        expect(isIsoDateShape("2024-01-02")).toBe(true);
        expect(isIsoDateShape("2024-01-02T03:04:05Z")).toBe(true);
        expect(isIsoDateShape("2024-01-02 03:04:05")).toBe(true);
        expect(isIsoDateShape("02/01/2024")).toBe(false);
    });
});

/* ── column detection ─────────────────────────────────────────────── */

describe("detectPiiColumns", () => {
    const headers = ["id", "full_name", "email", "phone", "card_number", "last_ip", "created_at", "amount"];
    const rows = [
        ["1", "Ada Lovelace", "ada@example.com", "+1 555 010 0001", "4111111111111111", "10.0.0.1", "2024-01-02T10:00:00Z", "12.5"],
        ["2", "Grace Hopper", "grace@example.com", "+1 555 010 0002", "5500005555555559", "10.0.0.2", "2024-01-03T11:00:00Z", "7.25"],
        ["3", "Alan Turing", "alan@example.com", "+1 555 010 0003", "4111111111111111", "10.0.0.3", "2024-01-04T12:00:00Z", "99.0"],
    ];

    it("flags header+value-verified columns with their kinds", () => {
        const found = new Map(detectPiiColumns(headers, rows).map((c) => [c.header, c]));
        expect(found.get("email")).toMatchObject({kind: "email", confidence: "header+values"});
        expect(found.get("phone")).toMatchObject({kind: "phone", confidence: "header+values"});
        expect(found.get("card_number")).toMatchObject({kind: "creditCard", confidence: "header+values"});
        expect(found.get("last_ip")).toMatchObject({kind: "ipv4", confidence: "header+values"});
        expect(found.get("created_at")).toMatchObject({kind: "isoDate", confidence: "header+values"});
        // names have no value shape — the header form is the signal.
        expect(found.get("full_name")).toMatchObject({kind: "name", confidence: "header"});
        // nothing PII-shaped about the amount / id columns.
        expect(found.has("id")).toBe(false);
        expect(found.has("amount")).toBe(false);
    });

    it("flags value-only columns when a strong shape dominates an unhelpful header", () => {
        const found = detectPiiColumns(["contact"], [["ada@example.com"], ["bob@example.com"], ["cyd@example.com"]]);
        expect(found).toHaveLength(1);
        expect(found[0]).toMatchObject({kind: "email", confidence: "values"});
    });

    it("does NOT value-flag a column whose values merely resemble a kind", () => {
        // ids that look numeric but nothing else — no detection.
        expect(detectPiiColumns(["ref"], [["42"], ["43"], ["44"]])).toHaveLength(0);
    });

    it("keeps the header verdict when the values are messy (still worth a look)", () => {
        const found = new Map(detectPiiColumns(["phone"], [["call me"], ["maybe?"]]).map((c) => [c.header, c]));
        expect(found.get("phone")).toMatchObject({kind: "phone", confidence: "header"});
    });
});

/* ── masking strategies ───────────────────────────────────────────── */

describe("redactValues", () => {
    it("replaces every value with the same placeholder", () => {
        expect(redactValues(["a@x.com", "b@y.com", ""])).toEqual(["[redacted]", "[redacted]", "[redacted]"]);
    });
});

describe("hashValues / fnv1aPseudonym", () => {
    it("is deterministic, collision-free on a small set, and injectable", () => {
        const values = ["ada@example.com", "grace@example.com", "ada@example.com"];
        const once = hashValues(values);
        const again = hashValues(values);
        expect(once).toEqual(again);
        expect(once[0]).toBe(once[2]); // same value → same pseudonym
        expect(once[0]).not.toBe(once[1]); // different value → different pseudonym
        expect(once[0]).toMatch(/^anon-[0-9a-f]{16}$/);
        // the default hash IS fnv1aPseudonym (the dialog's non-SHA fallback).
        expect(hashValues(values)).toEqual(values.map((v) => fnv1aPseudonym(v)));
        // the injectable hash — the component's SubtleCrypto path.
        expect(hashValues(values, (v) => `sha(${v})`)).toEqual(["sha(ada@example.com)", "sha(grace@example.com)", "sha(ada@example.com)"]);
    });
});

describe("shuffleValues (seeded permutation)", () => {
    it("preserves the value multiset and is deterministic per seed", () => {
        const values = ["a", "b", "c", "d", "e", "f", "g", "h"];
        const shuffled = shuffleValues(values, 42);
        expect([...shuffled].sort()).toEqual([...values].sort());
        expect(shuffled).toEqual(shuffleValues(values, 42));
        // a different seed (almost surely) permutes differently.
        expect(shuffleValues(values, 43)).not.toEqual(shuffled);
        // the ORIGINAL array is never mutated.
        expect(values).toEqual(["a", "b", "c", "d", "e", "f", "g", "h"]);
    });

    it("mulberry32 is a deterministic PRNG in [0,1)", () => {
        const a = mulberry32(7);
        const b = mulberry32(7);
        for (let i = 0; i < 10; i++) {
            const v = a();
            expect(v).toBeGreaterThanOrEqual(0);
            expect(v).toBeLessThan(1);
            expect(v).toBe(b());
        }
    });
});

describe("fakeValue (faker-lite, format-preserving)", () => {
    it("emails → user###@example.com, stable per value", () => {
        const one = fakeValue("email", "ada@example.com", 1);
        expect(one).toMatch(/^user\d{3}@example\.com$/);
        expect(fakeValue("email", "ada@example.com", 1)).toBe(one);
    });

    it("cards → 4111-1111-1111-#### with a LUHN-VALID last digit", () => {
        for (let i = 0; i < 8; i++) {
            const fake = fakeValue("creditCard", `card-${i}`, i + 1);
            expect(fake).toMatch(/^4111-1111-1111-\d{4}$/);
            expect(luhnValid(fake.replace(/-/g, ""))).toBe(true);
        }
    });

    it("phones → the reserved 555-01XX fictional exchange", () => {
        expect(fakeValue("phone", "+1 555 010 0001", 3)).toMatch(/^\+1-555-01\d{2}$/);
    });

    it("IPv4s → a private-range dummy with the dotted-quad shape", () => {
        const fake = fakeValue("ipv4", "203.0.113.9", 3);
        expect(fake).toMatch(/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/);
    });

    it("ISO dates preserve the date-only vs datetime shape", () => {
        expect(fakeValue("isoDate", "2024-01-02", 3)).toBe("2000-01-01");
        expect(fakeValue("isoDate", "2024-01-02T03:04:05Z", 3)).toBe("2000-01-01T00:00:00Z");
    });

    it("names come from the fixed fake pool", () => {
        const fake = fakeValue("name", "Ada Lovelace", 3);
        expect(fake).toMatch(/^(Alice Sample|Bob Example|Carol Demo|Dave Placeholder|Eve Mock|Frank Testdata|Grace Fixture|Heidi Synthetic|Ivan Dummy|Judy Specimen|Karl Stub|Luna Trial)$/);
    });
});

/* ── CSV mode ─────────────────────────────────────────────────────── */

describe("anonymizeTable / anonymizeCsvText", () => {
    const csv = [
        "id,full_name,email,card_number,note",
        "1,Ada Lovelace,ada@example.com,4111111111111111,keeps structure",
        '2,Grace Hopper,grace@example.com,5500005555555559,"quoted, comma"',
    ].join("\n");

    it("applies per-column strategies and preserves the structure", () => {
        const plan: Record<string, MaskStrategy> = {
            "1": "redact", // full_name
            "2": "fake", // email
            "3": "hash", // card_number
        };
        const out = anonymizeCsvText(csv, plan);
        const lines = out.trimEnd().split("\n");
        expect(lines[0]).toBe("id,full_name,email,card_number,note");
        const cells = lines[1]!.split(",");
        expect(cells[0]).toBe("1");
        expect(cells[1]).toBe("[redacted]");
        expect(cells[2]).toMatch(/^user\d{3}@example\.com$/);
        expect(cells[3]).toMatch(/^anon-[0-9a-f]{16}$/);
        expect(cells[4]).toBe("keeps structure");
        // the quoted comma cell round-trips through the RFC-4180 stringifier.
        expect(lines[2]).toContain('"quoted, comma"');
    });

    it("untouched columns keep their exact values", () => {
        const out = anonymizeTable(
            ["id", "email"],
            [["7", "a@x.com"]],
            {"0": "redact"}
        );
        expect(out.rows[0]).toEqual(["[redacted]", "a@x.com"]);
    });

    it("shuffle keeps the column's multiset across rows", () => {
        const rows = [
            ["1", "a@x.com"],
            ["2", "b@x.com"],
            ["3", "c@x.com"],
        ];
        const out = anonymizeTable(["id", "email"], rows, {"1": "shuffle"}, {seed: 5});
        const emails = out.rows.map((r) => r[1]).sort();
        expect(emails).toEqual(["a@x.com", "b@x.com", "c@x.com"]);
        // and a shuffle actually permuted (3! = 6 orders; seed chosen so
        // the permutation differs from identity for this fixture).
        expect(out.rows.some((r, i) => r[1] !== rows[i]![1])).toBe(true);
    });
});

/* ── SQL dump mode ────────────────────────────────────────────────── */

const SQL_DUMP = [
    "CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, email TEXT, card TEXT);",
    "INSERT INTO users (id, name, email, card) VALUES (1, 'Ada Lovelace', 'ada@example.com', '4111111111111111');",
    "INSERT INTO users (id, name, email, card) VALUES",
    "  (2, 'Grace Hopper', 'grace@example.com', '5500005555555559'),",
    "  (3, 'Alan Turing', 'alan@example.com', '4111111111111111');",
    "UPDATE users SET name = 'should not touch' WHERE id = 1;",
    "INSERT INTO logs (id, msg) VALUES (9, 'string with ''quoted'' and, commas');",
].join("\n");

describe("detectSqlDumpTargets", () => {
    it("enumerates each table with its columns and literal samples", () => {
        const targets = detectSqlDumpTargets(SQL_DUMP);
        const users = targets.find((t) => t.table === "users");
        expect(users).toBeDefined();
        expect(users!.columns).toEqual(["id", "name", "email", "card"]);
        expect(users!.samples).toHaveLength(3);
        expect(users!.samples[0]).toEqual(["1", "Ada Lovelace", "ada@example.com", "4111111111111111"]);
        const logs = targets.find((t) => t.table === "logs");
        expect(logs!.samples[0]![1]).toBe("string with 'quoted' and, commas");
    });

    it("runs the PII detection over the SQL targets too", () => {
        const users = detectSqlDumpTargets(SQL_DUMP).find((t) => t.table === "users")!;
        const found = new Map(detectPiiColumns(users.columns, users.samples).map((c) => [c.header, c]));
        expect(found.get("email")).toMatchObject({kind: "email", confidence: "header+values"});
        expect(found.get("name")).toMatchObject({kind: "name", confidence: "header"});
    });
});

describe("anonymizeSqlDump", () => {
    it("rewrites ONLY literals in INSERT VALUES tuples of the planned table.column", () => {
        const out = anonymizeSqlDump(SQL_DUMP, {
            "users.name": "redact",
            "users.email": "fake",
            "users.card": "hash",
        });
        // the masked INSERT line.
        expect(out).toContain("(1, '[redacted]', 'user");
        expect(out).toContain("@example.com', 'anon-");
        // the multi-row INSERT is fully rewritten.
        expect(out).not.toContain("'Ada Lovelace'");
        expect(out).not.toContain("'grace@example.com'");
        // non-INSERT statements and untouched tables survive verbatim.
        expect(out).toContain("CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, email TEXT, card TEXT);");
        expect(out).toContain("UPDATE users SET name = 'should not touch' WHERE id = 1;");
        expect(out).toContain("'string with ''quoted'' and, commas'");
        // numbers / NULLs in planned columns stay as-is.
        expect(out).toMatch(/\(1, '\[redacted\]'/);
    });

    it("keeps a column-less INSERT verbatim (values cannot be mapped)", () => {
        const dump = "INSERT INTO t VALUES (1, 'x', 'y');";
        expect(anonymizeSqlDump(dump, {"t.x": "redact"})).toBe(dump);
    });

    it("handles escaped quotes inside rewritten literals", () => {
        const dump = "INSERT INTO t (a, b) VALUES (1, 'it''s PII');";
        const out = anonymizeSqlDump(dump, {"t.b": "redact"});
        expect(out).toBe("INSERT INTO t (a, b) VALUES (1, '[redacted]');");
    });

    it("is deterministic for a fixed seed and honors the hash injection", () => {
        const plan: Record<string, MaskStrategy> = {"users.email": "hash"};
        expect(anonymizeSqlDump(SQL_DUMP, plan, {seed: 9})).toBe(anonymizeSqlDump(SQL_DUMP, plan, {seed: 9}));
        const custom = anonymizeSqlDump(SQL_DUMP, plan, {hashFn: (v) => `sha(${v})`});
        expect(custom).toContain("'sha(ada@example.com)'");
    });
});
