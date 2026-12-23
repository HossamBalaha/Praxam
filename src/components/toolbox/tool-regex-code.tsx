"use client";

/**
 * RegexToCodeTool — Reference category. Turns a regex into equivalent
 * Python re / JavaScript / Go regexp / Java java.util.regex snippets:
 * the escaped pattern literal, a small compile + find usage snippet,
 * a token-by-token plain-English breakdown with per-language spelling
 * notes, and a live match tester. All offline, all deterministic —
 * the regex is compiled with new RegExp(pattern, flags) in a
 * try/catch and invalid patterns show the compile error inline.
 */

import * as React from "react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Tabs, TabsContent, TabsList, TabsTrigger} from "@/components/ui/tabs";
import {useToast} from "@/hooks/use-toast";

/* ─── the four target languages ─────────────────────────────────── */

type LangId = "python" | "javascript" | "go" | "java";

const LANGS: Array<{id: LangId; label: string; note: string}> = [
  {id: "python", label: "Python", note: "re module"},
  {id: "javascript", label: "JavaScript", note: "RegExp object"},
  {id: "go", label: "Go", note: "regexp (RE2)"},
  {id: "java", label: "Java", note: "java.util.regex"},
];

/* ─── the built-in token table (plain English + language notes) ─── */

interface TokenNote {
  meaning: string;
  langs?: Partial<Record<LangId, string>>;
}

const TOKEN_INFO: Record<string, TokenNote> = {
  "\\b": {meaning: "word boundary — the empty spot between a word character and a non-word character", langs: {java: "boundary uses the ASCII \\w set by default — careful with non-ASCII text"}},
  "\\B": {meaning: "not a word boundary — the empty spot inside a word"},
  "\\w": {meaning: "word character — letters, digits and underscore", langs: {go: "RE2 matches ASCII [A-Za-z0-9_] only", java: "ASCII only unless you pass Pattern.UNICODE_CHARACTER_CLASS", python: "Unicode-aware for str patterns"}},
  "\\W": {meaning: "non-word character — anything \\w does not match", langs: {go: "RE2 is ASCII-only here too", java: "ASCII only unless you pass Pattern.UNICODE_CHARACTER_CLASS"}},
  "\\s": {meaning: "whitespace — space, tab, newline and friends", langs: {go: "RE2 matches ASCII whitespace [\\t\\n\\f\\r ] only", java: "ASCII set unless Pattern.UNICODE_CHARACTER_CLASS"}},
  "\\S": {meaning: "non-whitespace — anything \\s does not match", langs: {go: "RE2 is ASCII-only here too"}},
  "\\d": {meaning: "digit — the same as [0-9] in most engines", langs: {go: "RE2 matches ASCII digits only", java: "ASCII only unless Pattern.UNICODE_CHARACTER_CLASS", python: "matches Unicode digits for str patterns"}},
  "\\D": {meaning: "non-digit — anything \\d does not match", langs: {go: "RE2 is ASCII-only here too"}},
  "\\n": {meaning: "literal newline (LF)"},
  "\\t": {meaning: "literal tab"},
  "\\r": {meaning: "literal carriage return (CR)"},
  "+": {meaning: "quantifier — one or more of the previous item (greedy)"},
  "*": {meaning: "quantifier — zero or more of the previous item (greedy)"},
  "?": {meaning: "quantifier — zero or one of the previous item (greedy)"},
  "+?": {meaning: "lazy form of + — takes as few repeats as possible"},
  "*?": {meaning: "lazy form of * — takes as few repeats as possible"},
  "??": {meaning: "lazy form of ? — prefers matching nothing"},
  "{n,m}": {meaning: "bounded repeat — the previous item n to m times ({n,} = n or more, {n} = exactly n)"},
  "(": {meaning: "capturing group — the matched text is addressable by its number"},
  "(?:": {meaning: "non-capturing group — groups without taking a capture number"},
  "(?<name>": {meaning: "named capture group — the matched text is addressable by name", langs: {python: "spelled (?P<name>…)", go: "also spelled (?P<name>…)", javascript: "spelled (?<name>…) natively", java: "spelled (?<name>…) natively"}},
  "(?P<name>": {meaning: "named capture group, Python spelling", langs: {python: "native spelling", javascript: "JS wants (?<name>…) instead", java: "Java wants (?<name>…) instead", go: "Go also accepts (?P<name>…)"}},
  "(?=…)": {meaning: "lookahead — the position must be followed by … (zero-width, matches nothing)", langs: {go: "lookarounds are not supported by RE2"}},
  "(?!…)": {meaning: "negative lookahead — the position must NOT be followed by …", langs: {go: "lookarounds are not supported by RE2"}},
  "(?<=…)": {meaning: "lookbehind — the position must be preceded by … (zero-width)", langs: {go: "lookarounds are not supported by RE2", python: "fixed-width lookbehind only in the re module"}},
  "(?<!…)": {meaning: "negative lookbehind — the position must NOT be preceded by …", langs: {go: "lookarounds are not supported by RE2"}},
  "[set]": {meaning: "character set — any one character listed (ranges like a-z allowed, ^ at the front negates)"},
  "|": {meaning: "alternation — either side of the bar may match"},
  "^": {meaning: "anchor — start of the string (start of each line with the m flag)"},
  "$": {meaning: "anchor — end of the string (end of each line with the m flag)"},
  ".": {meaning: "any character except newline (newline included with the s flag)"},
};

/** Look the token up in the table, deriving a note for escapes and
 *  sets that are not literal table keys. */
function tokenNote(token: string): TokenNote {
  if (TOKEN_INFO[token]) return TOKEN_INFO[token];
  if (token.startsWith("(?<") && token.endsWith(">")) return TOKEN_INFO["(?<name>"];
  if (token.startsWith("(?P<") && token.endsWith(">")) return TOKEN_INFO["(?P<name>"];
  if (token.startsWith("[") && token.endsWith("]")) return TOKEN_INFO["[set]"];
  if (token.startsWith("(?=")) return TOKEN_INFO["(?=…)"];
  if (token.startsWith("(?!")) return TOKEN_INFO["(?!…)"];
  if (token.startsWith("(?<=")) return TOKEN_INFO["(?<=…)"];
  if (token.startsWith("(?<!")) return TOKEN_INFO["(?<!…)"];
  if (/^\\\d$/.test(token)) return {meaning: `backreference — matches the same text capture group ${token[1]} matched again`, langs: {go: "backreferences are not supported by RE2"}};
  if (/^\\.$/.test(token)) return {meaning: `literal ${token[1]} — the character itself, stripped of any special meaning`};
  if (/^\{\d+(,\d*)?\}$/.test(token)) return TOKEN_INFO["{n,m}"];
  return {meaning: "literal text — matches itself"};
}

/** Walk the pattern left to right and collect the tokens it uses
 *  (first occurrence order, no duplicates). */
function scanRegexTokens(pattern: string): string[] {
  const found: string[] = [];
  const seen = new Set<string>();
  const push = (token: string) => {
    if (!seen.has(token)) {
      seen.add(token);
      found.push(token);
    }
  };
  let i = 0;
  while (i < pattern.length) {
    const rest = pattern.slice(i);
    const ch = rest[0];
    // Named group — (?<name> but not the (?<= / (?<! lookbehinds.
    if (rest.startsWith("(?<") && rest[3] !== "=" && rest[3] !== "!") {
      const m = rest.match(/^\(\?<[A-Za-z_][A-Za-z0-9_]*>/);
      if (m) {
        push(m[0]);
        i += m[0].length;
        continue;
      }
    }
    // Python-spelled named group (?P<name>.
    if (rest.startsWith("(?P<")) {
      const m = rest.match(/^\(\?P<[A-Za-z_][A-Za-z0-9_]*>/);
      if (m) {
        push(m[0]);
        i += m[0].length;
        continue;
      }
    }
    // Lookarounds.
    if (rest.startsWith("(?=") || rest.startsWith("(?!")) {
      push(rest.slice(0, 3) + "…");
      i += 3;
      continue;
    }
    if (rest.startsWith("(?<=") || rest.startsWith("(?<!")) {
      push(rest.slice(0, 4) + "…");
      i += 4;
      continue;
    }
    // Non-capturing and plain groups.
    if (rest.startsWith("(?:")) {
      push("(?:");
      i += 3;
      continue;
    }
    if (ch === "(") {
      push("(");
      i += 1;
      continue;
    }
    // Character set — scan to the unescaped closing bracket.
    if (ch === "[") {
      let j = i + 1;
      if (pattern[j] === "^") j += 1;
      if (pattern[j] === "]") j += 1;
      while (j < pattern.length && pattern[j] !== "]") {
        if (pattern[j] === "\\") j += 1;
        j += 1;
      }
      const token = pattern.slice(i, Math.min(j + 1, pattern.length));
      push(token);
      i += token.length;
      continue;
    }
    // Escapes — the backslash and the next character form one token.
    if (ch === "\\") {
      push(pattern.slice(i, i + 2));
      i += 2;
      continue;
    }
    // Bounded repeat {n} / {n,} / {n,m}.
    if (ch === "{") {
      const m = rest.match(/^\{\d+(,\d*)?\}/);
      if (m) {
        push(m[0]);
        i += m[0].length;
        continue;
      }
      push(ch);
      i += 1;
      continue;
    }
    // Quantifiers, with an optional trailing ? for the lazy form.
    if (ch === "+" || ch === "*" || ch === "?") {
      const lazy = pattern[i + 1] === "?";
      const token = lazy ? ch + "?" : ch;
      push(token);
      i += token.length;
      continue;
    }
    // Anchors, alternation and the dot.
    if (ch === "|" || ch === "^" || ch === "$" || ch === ".") {
      push(ch);
      i += 1;
      continue;
    }
    i += 1;
  }
  return found;
}

/** RE2 (Go) rejects lookarounds and backreferences. */
function goUnsupported(pattern: string): boolean {
  return /\(\?(?:=|!|<=|<!)/.test(pattern) || /\\[1-9]/.test(pattern);
}

/* ─── per-language string literals and usage snippets ──────────── */

/** A double-quoted literal with escaped backslashes and quotes. */
function doubleQuoted(pattern: string): string {
  return `"${pattern.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** Python spells named groups (?P<name>…) — translate (?<name>…). */
function pythonPattern(pattern: string): string {
  return pattern.replace(/\(\?<(?![=!])/g, "(?P<");
}

/** A Python literal — raw string whenever quotes allow it. */
function pythonLiteral(pattern: string): string {
  const hasDouble = pattern.includes('"');
  const hasSingle = pattern.includes("'");
  if (!hasDouble) return `r"${pattern}"`;
  if (!hasSingle) return `r'${pattern}'`;
  return doubleQuoted(pattern);
}

/** A Go literal — backquoted raw string unless it would break. */
function goLiteral(pattern: string): string {
  if (pattern.includes("`") || pattern.includes("\n")) return doubleQuoted(pattern);
  return "`" + pattern + "`";
}

/** Python compile flags — i, m, s, x (g is a function choice, not a flag). */
function pythonFlags(flags: string): string {
  const names: string[] = [];
  if (flags.includes("i")) names.push("re.I");
  if (flags.includes("m")) names.push("re.M");
  if (flags.includes("s")) names.push("re.S");
  if (flags.includes("x")) names.push("re.X");
  return names.join(" | ");
}

/** Java compile flags — i, m, s (g is a manual find() loop). */
function javaFlags(flags: string): string {
  const names: string[] = [];
  if (flags.includes("i")) names.push("Pattern.CASE_INSENSITIVE");
  if (flags.includes("m")) names.push("Pattern.MULTILINE");
  if (flags.includes("s")) names.push("Pattern.DOTALL");
  return names.join(" | ");
}

/** Go spells flags inline — (?i)(?m)(?s) prepended to the pattern. */
function goInlineFlags(flags: string): string {
  let inline = "";
  if (flags.includes("i")) inline += "(?i)";
  if (flags.includes("m")) inline += "(?m)";
  if (flags.includes("s")) inline += "(?s)";
  return inline;
}

interface LangSnippet {
  literal: string;
  snippet: string;
}

/** Python — the re module, findall for the g flag, search otherwise. */
function buildPython(pattern: string, flags: string): LangSnippet {
  const literal = pythonLiteral(pythonPattern(pattern));
  const flagExpr = pythonFlags(flags);
  const compileArg = flagExpr ? `${literal}, ${flagExpr}` : literal;
  const lines = ["import re", "", `rx = re.compile(${compileArg})`];
  if (flags.includes("g")) lines.push("ms = rx.findall(text)  # every match — the g flag is findall/finditer here");
  else lines.push("m = rx.search(text)  # the first match only — findall for all of them");
  return {literal, snippet: lines.join("\n")};
}

/** JavaScript — the RegExp object, matchAll for the g flag, exec otherwise. */
function buildJavascript(pattern: string, flags: string): LangSnippet {
  const literal = doubleQuoted(pattern);
  const lines = [`const rx = new RegExp(${literal}, "${flags}");`];
  if (flags.includes("g")) lines.push("const ms = [...text.matchAll(rx)];  // every match, zero-width ones included");
  else lines.push("const m = rx.exec(text);  // the first match only");
  return {literal, snippet: lines.join("\n")};
}

/** Go — regexp.MustCompile, FindAllString for the g flag, FindString otherwise. */
function buildGo(pattern: string, flags: string): LangSnippet {
  const literal = goLiteral(goInlineFlags(flags) + pattern);
  const lines = [`rx := regexp.MustCompile(${literal})`];
  if (flags.includes("g")) lines.push("ms := rx.FindAllString(text, -1)  // every match — negative limit means all");
  else lines.push("m := rx.FindString(text)  // the leftmost match only");
  return {literal, snippet: lines.join("\n")};
}

/** Java — java.util.regex, matcher.find() advances for the g flag. */
function buildJava(pattern: string, flags: string): LangSnippet {
  const literal = doubleQuoted(pattern);
  const flagExpr = javaFlags(flags);
  const compileArg = flagExpr ? `${literal}, ${flagExpr}` : literal;
  const lines = ["import java.util.regex.Pattern;", "", `Pattern rx = Pattern.compile(${compileArg});`, "Matcher m = rx.matcher(text);", "m.find();  // loop m.find() for every match — the g flag by hand"];
  return {literal, snippet: lines.join("\n")};
}

function buildFor(id: LangId, pattern: string, flags: string): LangSnippet {
  if (id === "python") return buildPython(pattern, flags);
  if (id === "javascript") return buildJavascript(pattern, flags);
  if (id === "go") return buildGo(pattern, flags);
  return buildJava(pattern, flags);
}

/* ─── the tool ──────────────────────────────────────────────────── */

const SAMPLE_PATTERN = "\\b(?<word>\\w+)@(?<domain>[\\w.-]+)\\b";
const SAMPLE_TEST = "ping ada@example.com and ops@example.co.uk — no at-sign here";

/** Select the text inside an element (used by the copyable blocks). */
function selectText(node: HTMLElement) {
  const range = document.createRange();
  range.selectNodeContents(node);
  const selection = window.getSelection();
  if (selection) {
    selection.removeAllRanges();
    selection.addRange(range);
  }
}

export function RegexToCodeTool() {
  const {toast} = useToast();
  const [pattern, setPattern] = React.useState(SAMPLE_PATTERN);
  const [flags, setFlags] = React.useState("g");
  const [testString, setTestString] = React.useState(SAMPLE_TEST);
  const [lang, setLang] = React.useState<LangId>("python");

  // Compile with new RegExp(pattern, flags) and surface the error inline.
  const compileError = React.useMemo<string | null>(() => {
    try {
      new RegExp(pattern, flags);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : String(err);
    }
  }, [pattern, flags]);

  const tokens = React.useMemo(() => scanRegexTokens(pattern), [pattern]);

  // Live tester — count matches under the pattern's own flags (g scans
  // everything, otherwise 0 or 1), same number across the four languages.
  const tester = React.useMemo<{count: number | null; goBlocked: boolean; matches: string[]}>(() => {
    if (compileError || !pattern) return {count: null, goBlocked: false, matches: []};
    try {
      const re = new RegExp(pattern, flags.replace("g", "") + "g");
      const matches = Array.from(testString.matchAll(re), (m) => m[0]);
      const count = flags.includes("g") ? matches.length : matches.length > 0 ? 1 : 0;
      return {count, goBlocked: goUnsupported(pattern), matches};
    } catch {
      return {count: null, goBlocked: false, matches: []};
    }
  }, [pattern, flags, testString, compileError]);

  const copy = (text: string) => {
    void navigator.clipboard.writeText(text).then(() => toast({title: "Copied to clipboard", variant: "success"}));
  };

  return (
    <div className="space-y-3 py-1">
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Turn a regex into Python re, JavaScript, Go regexp and Java java.util.regex snippets — pattern literal, a small usage snippet, a token-by-token explanation, and a live match tester. Everything runs offline in this tab.
      </p>
      <div className="space-y-2">
        <div className="flex flex-wrap items-center gap-2">
          <Label htmlFor="regex-code-pattern" className="w-14 text-xs text-muted-foreground">Pattern</Label>
          <Input
            id="regex-code-pattern"
            value={pattern}
            onChange={(e) => setPattern(e.target.value)}
            className="h-8 flex-1 min-w-48 font-mono text-xs"
            placeholder="\\b(?<word>\\w+)@(?<domain>[\\w.-]+)\\b"
            aria-label="Regex pattern"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Label htmlFor="regex-code-flags" className="w-14 text-xs text-muted-foreground">Flags</Label>
          <Input
            id="regex-code-flags"
            value={flags}
            onChange={(e) => setFlags(e.target.value)}
            className="h-8 w-20 font-mono text-xs"
            aria-label="Regex flags"
          />
          <span className="text-[11px] text-muted-foreground">g global · i ignore case · m ^$ per line · s dot matches newline</span>
        </div>
      </div>
      {compileError && (
        <p className="rounded-md border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-600 dark:text-red-400">
          Invalid regex: {compileError}
        </p>
      )}
      <Tabs value={lang} onValueChange={(v) => setLang(v as LangId)}>
        <TabsList className="h-8">
          {LANGS.map((l) => (
            <TabsTrigger key={l.id} value={l.id} className="px-3 text-xs">
              {l.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {LANGS.map((l) => {
          const built = buildFor(l.id, pattern, flags);
          return (
            <TabsContent key={l.id} value={l.id} className="space-y-3 pt-2">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">Pattern literal ({l.note})</span>
                  <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => copy(built.literal)}>
                    Copy
                  </Button>
                </div>
                <code className="block overflow-x-auto whitespace-pre rounded-md border bg-muted/30 p-2 font-mono text-xs">
                  {built.literal || "—"}
                </code>
              </div>
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground">Usage — compile + one find/match call</span>
                  <Button variant="outline" size="sm" className="h-7 text-xs" onClick={() => copy(built.snippet)}>
                    Copy
                  </Button>
                </div>
                <pre className="overflow-x-auto rounded-md border bg-muted/30 p-2 font-mono text-xs whitespace-pre">{built.snippet}</pre>
              </div>
              <div className="space-y-1.5">
                <span className="text-xs font-medium text-muted-foreground">Tokens in this pattern</span>
                {tokens.length === 0 ? (
                  <p className="text-xs text-muted-foreground">—</p>
                ) : (
                  <div className="max-h-72 space-y-1.5 overflow-y-auto rounded-md border p-2">
                    {tokens.map((token) => {
                      const info = tokenNote(token);
                      const langNote = info.langs?.[l.id];
                      return (
                        <div key={`${l.id}-${token}`} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
                          <code className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">{token}</code>
                          <span className="text-muted-foreground">→</span>
                          <span>{info.meaning}</span>
                          {langNote && (
                            <span className="text-amber-600 dark:text-amber-400">
                              {l.label}: {langNote}
                            </span>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </TabsContent>
          );
        })}
      </Tabs>
      <div className="space-y-2 rounded-md border p-3">
        <div className="flex flex-wrap items-center gap-2">
          <Label htmlFor="regex-code-test" className="text-xs text-muted-foreground">Test string</Label>
          <Input
            id="regex-code-test"
            value={testString}
            onChange={(e) => setTestString(e.target.value)}
            className="h-8 flex-1 min-w-48 font-mono text-xs"
            aria-label="Test string"
          />
        </div>
        {tester.count === null ? (
          <p className="text-xs text-muted-foreground">Fix the pattern above to see live matches.</p>
        ) : (
          <div className="space-y-1.5">
            <div className="grid gap-1 text-xs sm:grid-cols-2">
              {LANGS.map((l) => (
                <div key={`count-${l.id}`} className="flex items-baseline gap-1.5">
                  <span className="font-medium">{l.label}:</span>
                  {l.id === "go" && tester.goBlocked ? (
                    <span className="text-amber-600 dark:text-amber-400">pattern not supported by RE2 — lookarounds or backreferences</span>
                  ) : (
                    <span className="font-mono">{tester.count} match{tester.count === 1 ? "" : "es"}</span>
                  )}
                </div>
              ))}
            </div>
            {tester.matches.length > 0 && (
              <div className="flex flex-wrap gap-1.5" onClick={(e) => selectText(e.currentTarget)}>
                {tester.matches.slice(0, 24).map((match, i) => (
                  <code key={`${match}-${i}`} className="rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]">
                    {match}
                  </code>
                ))}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
