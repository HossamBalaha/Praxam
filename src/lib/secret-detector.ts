/**
 * secret-detector.ts — the pure pattern-based pre-commit secret guard.
 *
 * Detects HIGH-CONFIDENCE credential shapes in text and unified diffs:
 * PEM private-key blocks, AWS access keys, GitHub / GitLab / Slack /
 * Google / Stripe / OpenAI tokens, Slack webhooks, JWTs, database URLs
 * with embedded credentials, and — with an entropy gate — generic
 * `password = "…"` style assignments. Everything is a pure function:
 * the commit route (src/app/api/git-commit) feeds it the commit
 * message + the staged diff's added lines and refuses the commit on
 * any HIGH-confidence hit; MEDIUM-confidence hits ride along as
 * warnings the commit dialog surfaces while the commit proceeds.
 *
 * Previews are ALWAYS masked (first 4 chars + … + last 2) — the middle
 * of a secret never reaches a log, a toast or a test fixture.
 *
 * The fixtures used in the unit tests are FAKE but structurally valid
 * (correct prefix + length + alphabet) — no real credential shape is
 * embedded in this repository.
 */

/** One detected secret. */
export interface SecretFinding {
    /** 1-based line number inside the scanned text (the NEW-file line for diff scans). */
    line: number;
    /** The file the finding came from (diff scans; "" for plain-text scans). */
    file: string;
    /** Machine-readable pattern id ("aws-access-key", "github-token", …). */
    kind: string;
    /** Human-readable label ("AWS access key", …). */
    label: string;
    /** MASKED preview — first 4 chars + … + last 2; the middle never leaks. */
    preview: string;
    confidence: "high" | "medium";
}

/** Shannon entropy over a candidate's characters, in bits — the
 *  classic cheap "is this random-looking?" test that cuts false
 *  positives like `password = "password"` (entropy ≈ 2.75 bits) while
 *  keeping genuinely random secrets (≥ 3.5 bits). */
export function shannonEntropy(text: string): number {
    if (!text) return 0;
    const counts = new Map<string, number>();
    for (const ch of text) {
        counts.set(ch, (counts.get(ch) ?? 0) + 1);
    }
    let entropy = 0;
    for (const count of counts.values()) {
        const p = count / text.length;
        entropy -= p * Math.log2(p);
    }
    return entropy;
}

/** Mask a secret for display: first 4 chars + "…" + last 2 chars.
 *  Secrets shorter than 7 chars collapse to just "…" (nothing of the
 *  middle ever leaks; short values are almost all prefix/suffix). */
export function maskSecret(secret: string): string {
    if (secret.length < 7) return "…";
    return `${secret.slice(0, 4)}…${secret.slice(-2)}`;
}

/** One entry in the pattern registry. `capture` names the regex group
 *  (or null for the whole match) whose text is masked as the preview;
 *  `entropyGroup` (when set) is the candidate the entropy gate runs on. */
interface SecretPattern {
    kind: string;
    label: string;
    re: RegExp;
    confidence: "high" | "medium";
    /** Named capture group holding the secret (null = the whole match). */
    capture: string | null;
    /** Named capture group the entropy gate must pass (the generic
     *  assignment's value) — when absent the pattern is unconditional. */
    entropyGroup?: string;
    /** Optional extra entropy threshold (bits) overriding GATE_DEFAULT. */
    entropyHighAt?: number;
}

/** Below this entropy (bits) a gated candidate is NOT flagged at all —
 *  the false-positive cut for `password: password`-style values. */
export const ENTROPY_GATE = 3.5;
/** At or above this entropy a gated candidate is HIGH confidence —
 *  random-string territory where an assignment is almost certainly a
 *  real secret, not a placeholder. */
export const ENTROPY_HIGH = 4.5;

/** The pattern registry. Order matters only for overlap dedupe (an
 *  earlier, more specific pattern wins the span — Stripe's sk_live_
 *  must not be re-reported as a generic OpenAI sk- key). */
const PATTERNS: readonly SecretPattern[] = [
    {
        kind: "pem-private-key",
        label: "PEM private key",
        // Any -----BEGIN … PRIVATE KEY----- header (RSA / EC / DSA /
        // OPENSSH / ENCRYPTED / plain) — the header alone is the hit.
        re: /-----BEGIN (?:[A-Z0-9]+ )*PRIVATE KEY(?: BLOCK)?-----/,
        confidence: "high",
        capture: null,
    },
    {
        kind: "aws-access-key",
        label: "AWS access key id",
        re: /\b(AKIA[0-9A-Z]{16})\b/,
        confidence: "high",
        capture: "secret",
    },
    {
        kind: "github-token",
        label: "GitHub token",
        re: /\b(gh[pousre]_[A-Za-z0-9]{36,255})\b/,
        confidence: "high",
        capture: "secret",
    },
    {
        kind: "gitlab-token",
        label: "GitLab personal access token",
        re: /\b(glpat-[A-Za-z0-9_-]{20,})\b/,
        confidence: "high",
        capture: "secret",
    },
    {
        kind: "slack-token",
        label: "Slack token",
        re: /\b(xox[baprs]-[A-Za-z0-9-]{10,})\b/,
        confidence: "high",
        capture: "secret",
    },
    {
        kind: "google-api-key",
        label: "Google API key",
        re: /\b(AIza[0-9A-Za-z_-]{35})\b/,
        confidence: "high",
        capture: "secret",
    },
    {
        kind: "stripe-live-key",
        label: "Stripe live secret key",
        re: /\b((?:sk|rk)_live_[A-Za-z0-9]{10,})\b/,
        confidence: "high",
        capture: "secret",
    },
    {
        kind: "slack-webhook",
        label: "Slack webhook URL",
        re: /hooks\.slack\.com\/services\/[A-Za-z0-9/_-]+/,
        confidence: "high",
        capture: null,
    },
    {
        kind: "openai-key",
        label: "OpenAI-style API key",
        re: /\b(sk-(?:proj-)?[A-Za-z0-9_-]{20,})\b/,
        confidence: "high",
        capture: "secret",
    },
    {
        kind: "jwt",
        label: "JWT",
        // Three base64url segments, the first starting with eyJ (the
        // base64 of `{"`) — the JWT fingerprint.
        re: /\b(eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{4,}\.[A-Za-z0-9_-]{8,})\b/,
        confidence: "high",
        capture: "secret",
    },
    {
        kind: "db-url-credentials",
        label: "Database URL with embedded credentials",
        re: /\b(?:postgres(?:ql)?|mysql|mariadb|mongodb(?:\+srv)?|redis|rediss|amqp|mssql):\/\/[^\s:@/"']+:[^\s@/'"]+@[^\s"']+/,
        confidence: "high",
        capture: null,
    },
    {
        kind: "assigned-secret",
        label: "Secret-looking assignment",
        re: /\b(password|passwd|pwd|secret|token|api[_-]?key)\b\s*[:=]\s*["'](?<candidate>[^"']{8,})["']/gi,
        confidence: "medium",
        capture: null,
        entropyGroup: "candidate",
        entropyHighAt: ENTROPY_HIGH,
    },
];

/** Scan ONE line of text for every pattern. Findings whose spans
 *  overlap an already-accepted finding are dropped (the more specific
 *  pattern registered first wins — Stripe over the generic sk- form).
 *  The gated assignment pattern is filtered by its entropy: below
 *  ENTROPY_GATE it is not reported at all; at/above ENTROPY_HIGH it is
 *  promoted to high confidence. */
export function scanLine(line: string, lineNo: number, file = ""): SecretFinding[] {
    // The accepted spans (start offsets) for overlap dedupe.
    const taken: Array<[number, number]> = [];
    const findings: SecretFinding[] = [];
    for (const pattern of PATTERNS) {
        // Reset lastIndex — the assignment pattern is /g and stateful.
        pattern.re.lastIndex = 0;
        let match: RegExpExecArray | null;
        while ((match = pattern.re.exec(line)) !== null) {
            const start = match.index;
            const end = start + match[0].length;
            // Overlap check against already-accepted spans.
            if (taken.some(([a, b]) => start < b && end > a)) {
                if (pattern.re.global) continue;
                break;
            }
            // The secret text to mask (the named capture or the whole match).
            const secret = pattern.capture ? (match.groups?.[pattern.capture] ?? match[0]) : match[0];
            // The entropy gate (the generic assignment only).
            if (pattern.entropyGroup) {
                const candidate = match.groups?.[pattern.entropyGroup] ?? "";
                const entropy = shannonEntropy(candidate);
                if (entropy < ENTROPY_GATE) continue;
                findings.push({line: lineNo, file, kind: pattern.kind, label: pattern.label, preview: maskSecret(candidate), confidence: entropy >= (pattern.entropyHighAt ?? ENTROPY_HIGH) ? "high" : "medium"});
            } else {
                findings.push({line: lineNo, file, kind: pattern.kind, label: pattern.label, preview: maskSecret(secret), confidence: pattern.confidence});
            }
            taken.push([start, end]);
            if (!pattern.re.global) break;
        }
    }
    return findings;
}

/** Scan a whole text (a file's content or a commit message) — every
 *  line, with correct 1-based line numbers. */
export function scanText(text: string, file = ""): SecretFinding[] {
    const lines = text.split("\n");
    const findings: SecretFinding[] = [];
    for (let i = 0; i < lines.length; i++) {
        findings.push(...scanLine(lines[i]!, i + 1, file));
    }
    return findings;
}

/** True when a HIGH-confidence finding exists (the commit-block
 *  predicate — one call instead of a filter in every caller). */
export function hasHighConfidence(findings: readonly SecretFinding[]): boolean {
    return findings.some((finding) => finding.confidence === "high");
}

/** Scan a UNIFIED DIFF's ADDED lines only (+ lines, not the - lines and
 *  not the +++/--- headers): each hunk's header `@@ -a,b +c,d @@` seeds
 *  the NEW-file line counter so findings carry the line number the
 *  secret will live at after the commit. Findings are attributed to
 *  the diff's `+++ b/<path>` file. */
export function scanDiffAddedLines(diff: string): SecretFinding[] {
    const lines = diff.split("\n");
    const findings: SecretFinding[] = [];
    // The current file attribution ("" until the first +++ header).
    let file = "";
    // The running NEW-file line number (0 = not inside a hunk yet).
    let newLine = 0;
    for (const line of lines) {
        // A new file section header — attribute everything until the
        // next one to this path (the b/ prefix is stripped).
        if (line.startsWith("+++ ")) {
            file = line.slice(4).replace(/^b\//, "").trim();
            newLine = 0;
            continue;
        }
        // A hunk header — seed the counter from the +start field.
        const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
        if (hunk) {
            newLine = Number(hunk[1]);
            continue;
        }
        // Only lines INSIDE a hunk count (the file headers above a hunk
        // are context, not content).
        if (newLine === 0) continue;
        if (line.startsWith("+")) {
            // An added line — scan its CONTENT (without the + marker).
            findings.push(...scanLine(line.slice(1), newLine, file));
            newLine++;
        } else if (line.startsWith("-")) {
            // A removed line — not scanned (it disappears at commit),
            // and it does NOT advance the new-file counter.
            continue;
        } else {
            // A context line — advances the new-file counter, never scanned.
            newLine++;
        }
    }
    return findings;
}
