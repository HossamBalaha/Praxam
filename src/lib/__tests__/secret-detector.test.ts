/**
 * secret-detector.test.ts — the pure pre-commit secret guard: every
 * pattern in the registry (fake but STRUCTURALLY valid fixtures —
 * correct prefix, length and alphabet; no real credential is embedded
 * in this repository), the Shannon-entropy gate (the
 * `password = "password"` false positive must NOT be flagged),
 * masked previews (the middle of a secret never leaks), multi-line
 * scans with correct 1-based line numbers, and the unified-diff mode
 * (added + lines only, with new-file line attribution).
 */
import {describe, expect, it} from "vitest";
import {
    ENTROPY_GATE,
    ENTROPY_HIGH,
    hasHighConfidence,
    maskSecret,
    scanDiffAddedLines,
    scanLine,
    scanText,
    shannonEntropy,
} from "../secret-detector";

/* ── fixtures — FAKE but structurally valid (doc placeholders and
 * constructed strings with the right shape). ─────────────────────── */

// The canonical AWS documentation placeholder key (AKIA + 16 of [0-9A-Z]).
const FAKE_AWS_KEY = "AKIAIOSFODNN7EXAMPLE";
// gh[pousre]_ + 36 alphanumerics.
const FAKE_GITHUB_TOKEN = `ghp_${"0123456789abcdefghijklmnopqrstuvwxyz"}`;
// glpat- + 20 of [A-Za-z0-9_-].
const FAKE_GITLAB_TOKEN = `glpat-${"0123456789abcdefghij"}`;
// xox[baprs]- + 10+ of [A-Za-z0-9-].
const FAKE_SLACK_TOKEN = `xoxb-${"0123456789abcd"}`;
// AIza + 35 of [0-9A-Za-z_-].
const FAKE_GOOGLE_KEY = `AIza${"aB01".repeat(9).slice(0, 35)}`;
// (sk|rk)_live_ + 10+ alphanumerics.
const FAKE_STRIPE_KEY = `sk_live_${"0123456789abcdef"}`;
// sk- and sk-proj- OpenAI-style keys (20+ chars after the prefix).
const FAKE_OPENAI_KEY = `sk-${"0123456789abcdefghijk"}`;
const FAKE_OPENAI_PROJ_KEY = `sk-proj-${"0123456789abcdefghijk"}`;
// The classic JWT doc example — three base64url segments, eyJ first.
const FAKE_JWT = "eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.SflKxwRJSMeKKF2QT4fwpMeJf36POk6yJV_adQssw5c";
// A credential-bearing database URL.
const FAKE_DB_URL = "postgres://admin:hunter2secret@db.example.com:5432/prod";
// A Slack webhook URL.
const FAKE_SLACK_WEBHOOK = "https://hooks.slack.com/services/T00000000/B00000000/XXXXXXXXXXXXXXXXXXXXXXXX";

/* ── the entropy function + gate ─────────────────────────────────── */

describe("shannon entropy + the gate", () => {
    it("measures bits per character (uniform vs repeated)", () => {
        // A single repeated character — zero entropy.
        expect(shannonEntropy("aaaaaaaa")).toBeCloseTo(0, 9);
        // A 32-character hex string — near log2(16) = 4 bits.
        const hex = "a1b2c3d4e5f60718293a4b5c6d7e8f90";
        expect(shannonEntropy(hex)).toBeGreaterThan(3.9);
        expect(shannonEntropy(hex)).toBeLessThan(4.1);
        expect(shannonEntropy("")).toBe(0);
    });

    it("the gate constants are the documented thresholds", () => {
        expect(ENTROPY_GATE).toBe(3.5);
        expect(ENTROPY_HIGH).toBe(4.5);
        // "password" (≈ 2.75 bits) sits BELOW the gate — the cut.
        expect(shannonEntropy("password")).toBeLessThan(ENTROPY_GATE);
    });
});

/* ── masking ─────────────────────────────────────────────────────── */

describe("maskSecret", () => {
    it("shows the first 4 chars + … + the last 2, never the middle", () => {
        const secret = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
        expect(maskSecret(secret)).toBe("ABCD…YZ");
        // The middle is unreachable.
        expect(maskSecret(secret)).not.toContain("EFGHIJ");
        // Short values collapse to a bare ellipsis.
        expect(maskSecret("short")).toBe("…");
        expect(maskSecret("123456")).toBe("…");
        expect(maskSecret("1234567")).toBe("1234…67");
    });
});

/* ── the pattern registry — one fixture per pattern ──────────────── */

describe("the pattern registry (structurally valid FAKE fixtures)", () => {
    it("PEM private key headers", () => {
        expect(scanLine("-----BEGIN RSA PRIVATE KEY-----", 1)).toHaveLength(1);
        expect(scanLine("-----BEGIN OPENSSH PRIVATE KEY-----", 1)).toHaveLength(1);
        expect(scanLine("-----BEGIN PRIVATE KEY-----", 1)).toHaveLength(1);
        expect(scanLine("-----BEGIN PUBLIC KEY-----", 1)).toHaveLength(0);
        const [finding] = scanLine("-----BEGIN EC PRIVATE KEY-----", 1);
        expect(finding!.kind).toBe("pem-private-key");
        expect(finding!.confidence).toBe("high");
    });

    it("AWS access keys", () => {
        const [finding] = scanLine(`aws_key = "${FAKE_AWS_KEY}"`, 1);
        expect(finding?.kind).toBe("aws-access-key");
        expect(finding?.confidence).toBe("high");
        // Too short / wrong alphabet → no hit.
        expect(scanLine("AKIA1234", 1)).toHaveLength(0);
        expect(scanLine("akiaiosfodnn7example", 1)).toHaveLength(0);
    });

    it("GitHub tokens (every prefix)", () => {
        for (const prefix of ["ghp_", "gho_", "ghu_", "ghs_", "ghe_"]) {
            const [finding] = scanLine(`token: ${prefix}${"0".repeat(36)}`, 1);
            expect(finding?.kind).toBe("github-token");
            expect(finding?.confidence).toBe("high");
        }
        // Too short → no hit.
        expect(scanLine("ghp_0123456789", 1)).toHaveLength(0);
    });

    it("GitLab / Slack / Google / Stripe / OpenAI tokens", () => {
        expect(scanLine(FAKE_GITLAB_TOKEN, 1)[0]?.kind).toBe("gitlab-token");
        expect(scanLine(FAKE_SLACK_TOKEN, 1)[0]?.kind).toBe("slack-token");
        expect(scanLine(FAKE_GOOGLE_KEY, 1)[0]?.kind).toBe("google-api-key");
        expect(scanLine(FAKE_STRIPE_KEY, 1)[0]?.kind).toBe("stripe-live-key");
        expect(scanLine(FAKE_OPENAI_KEY, 1)[0]?.kind).toBe("openai-key");
        expect(scanLine(FAKE_OPENAI_PROJ_KEY, 1)[0]?.kind).toBe("openai-key");
        // All high confidence.
        for (const fixture of [FAKE_GITLAB_TOKEN, FAKE_SLACK_TOKEN, FAKE_GOOGLE_KEY, FAKE_STRIPE_KEY, FAKE_OPENAI_KEY, FAKE_OPENAI_PROJ_KEY]) {
            expect(scanLine(fixture, 1)[0]?.confidence).toBe("high");
        }
    });

    it("Slack webhooks and JWTs", () => {
        expect(scanLine(FAKE_SLACK_WEBHOOK, 1)[0]?.kind).toBe("slack-webhook");
        expect(scanLine(FAKE_SLACK_WEBHOOK, 1)[0]?.confidence).toBe("high");
        expect(scanLine(`auth = "${FAKE_JWT}"`, 1)[0]?.kind).toBe("jwt");
        // Two dots required — a bare eyJ… string is not a JWT.
        expect(scanLine("eyJhbGciOiJIUzI1NiJ9onlyonesegment", 1)).toHaveLength(0);
    });

    it("database URLs with embedded credentials", () => {
        const [finding] = scanLine(`DATABASE_URL = "${FAKE_DB_URL}"`, 1);
        expect(finding?.kind).toBe("db-url-credentials");
        expect(finding?.confidence).toBe("high");
        // No password → no hit.
        expect(scanLine("postgres://admin@db.example.com:5432/prod", 1)).toHaveLength(0);
        expect(scanLine("mysql://root:sekritpass@127.0.0.1/db", 1)[0]?.kind).toBe("db-url-credentials");
    });

    it("generic assignments: entropy < 3.5 NOT flagged, ≥ 3.5 medium, ≥ 4.5 high", () => {
        // The false-positive cut — "password: password" is not a secret.
        expect(scanLine(`password = 'password'`, 1)).toHaveLength(0);
        expect(scanLine(`PASSWORD: "letmein123"`, 1)).toHaveLength(0);
        expect(scanLine(`api_key = "api_key"`, 1)).toHaveLength(0);
        // A medium-confidence secret-looking assignment (≈ 3.9 bits).
        const [medium] = scanLine(`password = "Tr0ub4dor&3xYzpQ9"`, 1);
        expect(medium?.kind).toBe("assigned-secret");
        expect(medium?.confidence).toBe("medium");
        // A fully random assignment (log2(24 distinct chars) ≈ 4.6 bits) — high.
        const [high] = scanLine(`password = "a7Xk!2mQ9vLzR4wNbT8cJ6pG"`, 1);
        expect(high?.kind).toBe("assigned-secret");
        expect(high?.confidence).toBe("high");
        // The assignment keywords (case-insensitive, api[_-]?key variants).
        expect(scanLine(`TOKEN = "Tr0ub4dor&3xYzpQ9"`, 1)[0]?.kind).toBe("assigned-secret");
        expect(scanLine(`api-key: "Tr0ub4dor&3xYzpQ9"`, 1)[0]?.kind).toBe("assigned-secret");
        // Too short a value (< 8 chars) → not flagged.
        expect(scanLine(`password = "abc123"`, 1)).toHaveLength(0);
    });

    it("hasHighConfidence is the block predicate", () => {
        expect(hasHighConfidence(scanLine(FAKE_AWS_KEY, 1))).toBe(true);
        expect(hasHighConfidence(scanLine(`password = "Tr0ub4dor&3xYzpQ9"`, 1))).toBe(false);
        expect(hasHighConfidence(scanLine(`password = "a7Xk!2mQ9vLzR4wNbT8cJ6pG"`, 1))).toBe(true);
        expect(hasHighConfidence([])).toBe(false);
    });
});

/* ── masked previews never leak the middle ───────────────────────── */

describe("masked previews never leak a secret's middle", () => {
    const fixtures = [
        FAKE_AWS_KEY,
        FAKE_GITHUB_TOKEN,
        FAKE_GITLAB_TOKEN,
        FAKE_SLACK_TOKEN,
        FAKE_GOOGLE_KEY,
        FAKE_STRIPE_KEY,
        FAKE_OPENAI_KEY,
        FAKE_OPENAI_PROJ_KEY,
        FAKE_JWT,
        FAKE_DB_URL,
        FAKE_SLACK_WEBHOOK,
    ];
    it("every fixture's preview is the masked form and omits the middle", () => {
        for (const fixture of fixtures) {
            const [finding] = scanLine(fixture, 1);
            expect(finding).toBeDefined();
            // The preview is short and ends with the masked ellipsis shape.
            expect(finding!.preview.length).toBeLessThanOrEqual(fixture.length);
            expect(finding!.preview).toMatch(/^.{0,4}….{0,2}$/);
            // The middle of the secret is NOWHERE in the preview.
            const middle = fixture.slice(6, Math.max(7, fixture.length - 4));
            expect(finding!.preview).not.toContain(middle);
        }
    });
});

/* ── multi-line scans with correct line numbers ──────────────────── */

describe("multi-line text scans", () => {
    it("reports 1-based line numbers for each finding", () => {
        const text = [
            "import os",
            `AWS_KEY = "${FAKE_AWS_KEY}"`,
            "# a clean comment",
            `GITHUB = "${FAKE_GITHUB_TOKEN}"`,
            "print('done')",
        ].join("\n");
        const findings = scanText(text, "config.py");
        expect(findings.map((f) => f.line)).toEqual([2, 4]);
        expect(findings.every((f) => f.file === "config.py")).toBe(true);
    });

    it("multiple findings on one line all report", () => {
        const line = `aws = "${FAKE_AWS_KEY}" gh = "${FAKE_GITHUB_TOKEN}"`;
        const findings = scanLine(line, 7);
        expect(findings.map((f) => f.kind)).toEqual(["aws-access-key", "github-token"]);
        expect(findings.every((f) => f.line === 7)).toBe(true);
    });
});

/* ── diff mode — added lines only, new-file line attribution ─────── */

describe("unified diff scanning (added lines only)", () => {
    const diff = [
        "diff --git a/config.py b/config.py",
        "index 1234567..89abcde 100644",
        "--- a/config.py",
        "+++ b/config.py",
        "@@ -1,3 +1,5 @@",
        " import os",
        `+AWS_KEY = "${FAKE_AWS_KEY}"`,
        `+password = "a7Xk!2mQ9vLzR4wNbT8cJ6pG"`,
        `-OLD_KEY = "${FAKE_AWS_KEY}"`,
        "+print('ready')",
    ].join("\n");

    it("scans only the + lines and tracks the NEW-file line numbers", () => {
        const findings = scanDiffAddedLines(diff);
        // The context line (line 1) and the - line are never scanned;
        // +AWS_KEY lands on new-file line 2, +password on line 3,
        // +print lands on line 5 (the - line does not advance the counter).
        expect(findings.map((f) => `${f.kind}@${f.line}`)).toEqual(["aws-access-key@2", "assigned-secret@3"]);
        expect(findings.every((f) => f.file === "config.py")).toBe(true);
    });

    it("attributes findings to the +++ file of each section", () => {
        const twoFiles = [
            "--- a/one.py",
            "+++ b/one.py",
            "@@ -1,1 +1,2 @@",
            " keep",
            `+token = "${FAKE_GITHUB_TOKEN}"`,
            "--- a/two.py",
            "+++ b/two.py",
            "@@ -5,1 +5,2 @@",
            " keep",
            `+key = "${FAKE_AWS_KEY}"`,
        ].join("\n");
        const findings = scanDiffAddedLines(twoFiles);
        expect(findings.map((f) => `${f.file}:${f.line}`)).toEqual(["one.py:2", "two.py:6"]);
    });

    it("a secret on a REMOVED line is not flagged (it disappears at commit)", () => {
        const removedOnly = ["--- a/x.py", "+++ b/x.py", "@@ -1,1 +1,1 @@", `-deleted = "${FAKE_AWS_KEY}"`, " kept = 1"].join("\n");
        expect(scanDiffAddedLines(removedOnly)).toEqual([]);
    });

    it("an empty or hunk-less diff scans nothing", () => {
        expect(scanDiffAddedLines("")).toEqual([]);
        expect(scanDiffAddedLines("--- a/x.py\n+++ b/x.py\nsome prose without a hunk")).toEqual([]);
    });
});
