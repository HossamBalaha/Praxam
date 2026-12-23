/**
 * asan-parser.ts — the pure sanitizer-output parser of the native run pipeline.
 *
 * A crashing or misbehaving native run prints its report on stderr in the sanitizer runtime's own format: an "ERROR: <sanitizer>: <class> ..." or "WARNING: <sanitizer>: <class> ..." start line, the descriptive lines that follow, and "#N 0x... in <fn> <file>:<line>" stack frames. This module turns that raw text into structured diagnostics the diagnostics pane can render: a typed kind (memory, race, deadlock, leak, undefined-behavior), a severity, a clean "<Sanitizer>: <class>" title, the first descriptive line as the message and the captured frames — with the raw block kept as evidence.
 *
 * PURE: string analysis only. It never touches the DOM, never spawns processes, never reads files and never fetches anything — the run route hands it already-captured stderr, and the unit tests feed it fixture blocks. Anything that matches none of the supported report shapes yields an empty result; no diagnostic is ever fabricated.
 *
 * Block model: a report is a run of non-blank lines, and reports are separated by blank lines. Each block opens a diagnostic at its first start line and captures the frames that follow; a "SUMMARY: <sanitizer>: ..." block acts as a fallback title source when no full report was seen for that sanitizer, and a trailing SUMMARY that merely repeats an already-parsed diagnostic never produces a second one.
 */

/** One structured sanitizer diagnostic. */
export interface SanitizerDiagnostic {
  /** The report family the diagnostic belongs to. */
  kind: "memory" | "race" | "deadlock" | "leak" | "undefined-behavior";
  /** error for ERROR reports; leaks are warnings even though the runtime prints ERROR. */
  severity: "error" | "warning";
  /** "<Sanitizer>: <class>" — for example "AddressSanitizer: heap-buffer-overflow". */
  title: string;
  /** The first descriptive line of the report (the start line itself when the block carries no other). */
  message: string;
  /** The captured "#N ..." stack frames, in printed order. */
  frames: Array<{ file: string; line: number | null; fn: string | null }>;
  /** The raw block the diagnostic was parsed from, kept verbatim as evidence. */
  rawBlock: string;
}

/** One captured stack frame. */
interface SanitizerFrame {
  file: string;
  line: number | null;
  fn: string | null;
}

/** The working shape of a diagnostic while its block is still being parsed. */
interface DiagnosticDraft {
  sanitizer: string;
  startLine: string;
  diagnostic: SanitizerDiagnostic;
}

/**
 * Parse sanitizer stderr text into structured diagnostics.
 * PURE: it only reads the given string and returns fresh objects; it never mutates the input, never touches the DOM and never performs I/O.
 */
export function ParseSanitizerOutput(text: string): SanitizerDiagnostic[] {
  const diagnostics: SanitizerDiagnostic[] = [];
  const blocks = SplitTextIntoBlocks(text);
  for (const block of blocks) {
    ParseBlockIntoDiagnostics(block, block.join("\n"), diagnostics);
  }
  return diagnostics;
}

/**
 * Split raw text into blocks of consecutive non-blank lines (sanitizer reports are separated by blank lines).
 * PURE: string splitting only, no other effects.
 */
function SplitTextIntoBlocks(text: string): string[][] {
  const blocks: string[][] = [];
  let current: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    // A blank line ends the current block; anything else joins it.
    if (rawLine.trim().length === 0) {
      if (current.length > 0) blocks.push(current);
      current = [];
      continue;
    }
    current.push(rawLine);
  }
  if (current.length > 0) blocks.push(current);
  return blocks;
}

/**
 * Walk one block and append the diagnostics it contains onto the output list.
 * PURE: reads the block, mutates only the accumulator passed in by the caller.
 */
function ParseBlockIntoDiagnostics(lines: string[], blockText: string, out: SanitizerDiagnostic[]): void {
  let draft: DiagnosticDraft | null = null;
  for (const line of lines) {
    // A start line opens a new diagnostic; an already-open one is flushed first.
    const start = MatchStartLine(line);
    if (start) {
      if (draft) {
        FinishDraft(draft);
        out.push(draft.diagnostic);
      }
      draft = OpenStartDraft(start.severity, start.sanitizer, start.remainder, line, blockText);
      continue;
    }
    const summary = MatchSummaryLine(line);
    if (summary) {
      // A SUMMARY line inside an open report only confirms the title the start line already provided, so it is skipped there.
      if (draft) continue;
      // A SUMMARY block after a full report of the same sanitizer is the trailing echo of that report, not a new one.
      if (LastDiagnosticIs(out, summary.sanitizer)) continue;
      draft = OpenSummaryDraft(summary.sanitizer, summary.remainder, line, blockText);
      continue;
    }
    const frame = ParseFrameLine(line);
    if (frame && draft) {
      draft.diagnostic.frames.push(frame);
      continue;
    }
    // The first plain descriptive line after the start line becomes the message.
    if (draft && draft.diagnostic.message.length === 0 && !/^=+$/.test(line.trim())) draft.diagnostic.message = line.trim();
  }
  if (draft) {
    FinishDraft(draft);
    out.push(draft.diagnostic);
  }
}

/**
 * Open a draft from an "ERROR:/WARNING:" start line.
 * PURE: builds and returns a fresh draft object.
 */
function OpenStartDraft(severity: "error" | "warning", sanitizer: string, remainder: string, startLine: string, blockText: string): DiagnosticDraft {
  const className = ExtractStartClass(remainder);
  const diagnostic: SanitizerDiagnostic = {
    kind: KindFor(sanitizer, className),
    severity: sanitizer === "LeakSanitizer" ? "warning" : severity,
    title: sanitizer + ": " + className,
    message: "",
    frames: [],
    rawBlock: blockText,
  };
  return {sanitizer, startLine, diagnostic};
}

/**
 * Open a draft from a bare "SUMMARY: <sanitizer>: ..." line when no full report was seen.
 * PURE: builds and returns a fresh draft object, frames included from the summary location.
 */
function OpenSummaryDraft(sanitizer: string, remainder: string, summaryLine: string, blockText: string): DiagnosticDraft {
  const className = ExtractSummaryClass(sanitizer, remainder);
  const diagnostic: SanitizerDiagnostic = {
    kind: KindFor(sanitizer, className),
    severity: sanitizer === "AddressSanitizer" ? "error" : "warning",
    title: sanitizer + ": " + className,
    message: summaryLine.trim(),
    frames: [],
    rawBlock: blockText,
  };
  const frame = ParseSummaryLocation(remainder);
  if (frame) diagnostic.frames.push(frame);
  return {sanitizer, startLine: summaryLine, diagnostic};
}

/**
 * Fill the message fallback (the start line itself) before a draft is pushed out.
 * PURE: mutates only the draft it is handed.
 */
function FinishDraft(draft: DiagnosticDraft): void {
  if (draft.diagnostic.message.length === 0) draft.diagnostic.message = draft.startLine.trim();
}

/**
 * Match a sanitizer report START line ("ERROR: AddressSanitizer: ..." / "WARNING: ThreadSanitizer: ...") anywhere inside a line, tolerating the "==pid==" prefix real runtimes print.
 * PURE: a regex test that returns a fresh object or null.
 */
function MatchStartLine(line: string): {severity: "error" | "warning"; sanitizer: string; remainder: string} | null {
  const match = line.match(/(ERROR|WARNING): (AddressSanitizer|ThreadSanitizer|MemorySanitizer|LeakSanitizer): (.*)/);
  if (!match) return null;
  return {severity: match[1] === "ERROR" ? "error" : "warning", sanitizer: match[2]!, remainder: match[3]!};
}

/**
 * Match a "SUMMARY: <sanitizer>: ..." line, the fallback title source.
 * PURE: a regex test that returns a fresh object or null.
 */
function MatchSummaryLine(line: string): {sanitizer: string; remainder: string} | null {
  const match = line.match(/SUMMARY: (AddressSanitizer|ThreadSanitizer|MemorySanitizer|LeakSanitizer): (.*)/);
  if (!match) return null;
  return {sanitizer: match[1]!, remainder: match[2]!};
}

/**
 * True when the most recent diagnostic already came from the same sanitizer, meaning this trailing SUMMARY only repeats it.
 * PURE: a read-only prefix check.
 */
function LastDiagnosticIs(out: SanitizerDiagnostic[], sanitizer: string): boolean {
  if (out.length === 0) return false;
  return out[out.length - 1]!.title.startsWith(sanitizer + ": ");
}

/**
 * Extract the report class from a start line's remainder ("heap-buffer-overflow on address ..." yields "heap-buffer-overflow").
 * PURE: substring slicing only.
 */
function ExtractStartClass(remainder: string): string {
  let cut = remainder.length;
  // The class ends before the first " on ", " in " or " (" marker the runtimes use to continue the sentence.
  for (const marker of [" on ", " in ", " ("]) {
    const idx = remainder.indexOf(marker);
    if (idx >= 0 && idx < cut) cut = idx;
  }
  return remainder.slice(0, cut).trim();
}

/**
 * Extract the report class from a SUMMARY line's remainder ("data race /src/a.cpp:1 in fn" yields "data race"), with the LeakSanitizer summary pinned to its class.
 * PURE: token filtering only.
 */
function ExtractSummaryClass(sanitizer: string, remainder: string): string {
  if (sanitizer === "LeakSanitizer") return "detected memory leaks";
  const classTokens: string[] = [];
  // SUMMARY classes are plain word tokens ("data race", "heap-buffer-overflow"); the first token carrying a path, colon or parenthesis ends them.
  for (const token of remainder.split(/\s+/)) {
    if (!/^[A-Za-z][A-Za-z0-9_-]*$/.test(token)) break;
    classTokens.push(token);
  }
  if (classTokens.length > 0) return classTokens.join(" ");
  return remainder.split(/\s+/)[0] ?? "unknown";
}

/**
 * Parse one "#N 0x... in <fn> <file>:<line>" frame line into a frame, tolerating missing file:line parts, Windows paths, a missing " in <fn>" segment and trailing module annotations such as "(a.out+0x11)" or "(Discriminator 2)".
 * PURE: returns a fresh frame object or null; never touches anything else.
 */
function ParseFrameLine(line: string): SanitizerFrame | null {
  const match = line.match(/^\s*#(\d+)\s+(.*)$/);
  if (!match) return null;
  let body = match[2]!.trim();
  // The runtime address token ("0x...") opens the body; strip it when present.
  body = body.replace(/^0x[0-9a-fA-F]+\s*/, "");
  // The literal "in " introduces the function symbol; strip it when present and remember that a symbol can exist.
  const hasSymbol = body.startsWith("in ");
  if (hasSymbol) body = body.replace(/^in\s+/, "");
  // Drop a trailing parenthesized annotation some runtimes append after the location.
  body = body.replace(/\s+\([^()]*\)$/, "").trim();
  // Try the "<fn> <file>:<line>[:<col>]" shape first, then a bare "<file>:<line>" with no symbol.
  const located = body.match(/^(.*?)\s+(\S+?):(\d+)(?::\d+)?$/);
  if (located) {
    const fn = located[1]!.trim();
    return {file: located[2]!, line: parseInt(located[3]!, 10), fn: fn.length > 0 ? fn : null};
  }
  const bare = body.match(/^(\S+?):(\d+)(?::\d+)?$/);
  if (bare) {
    return {file: bare[1]!, line: parseInt(bare[2]!, 10), fn: null};
  }
  // No location at all: the leftover text is the symbol, except for module-only frames like "(/lib/x.so+0x1)" which carry none.
  const fn = body.length > 0 && !body.startsWith("(") ? body : null;
  return {file: "", line: null, fn: fn};
}

/**
 * Pull the "<file>:<line> [in <fn>]" tail of a SUMMARY line into a single frame when present.
 * PURE: returns a fresh frame object or null.
 */
function ParseSummaryLocation(remainder: string): SanitizerFrame | null {
  const match = remainder.match(/(\S+):(\d+)(?::\d+)?(?:\s+in\s+(\S+))?/);
  if (!match) return null;
  return {file: match[1]!, line: parseInt(match[2]!, 10), fn: match[3] ?? null};
}

/**
 * Derive the diagnostic kind from the sanitizer name and the report class (ThreadSanitizer lock-order inversion reports become deadlocks, everything else non-race becomes memory or its own family).
 * PURE: a lookup with no side effects.
 */
function KindFor(sanitizer: string, className: string): SanitizerDiagnostic["kind"] {
  if (sanitizer === "LeakSanitizer") return "leak";
  if (sanitizer === "MemorySanitizer") return "undefined-behavior";
  if (sanitizer === "ThreadSanitizer") {
    if (/deadlock|lock-order/.test(className)) return "deadlock";
    return "race";
  }
  return "memory";
}
