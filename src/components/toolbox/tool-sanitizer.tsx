"use client";

/**
 * SanitizerOutputTool — Reference category. Paste sanitizer stderr
 * (AddressSanitizer, ThreadSanitizer, MemorySanitizer, LeakSanitizer)
 * and read it as structured diagnostic cards: a colored kind badge,
 * the title, the first frame file:line (clicking it selects the
 * text — a toolbox tool never navigates), the top frames in a mono
 * list, and the raw block behind a details toggle. The parsing
 * itself lives in @/lib/asan-parser — this file only renders.
 * Everything runs offline; nothing here executes the pasted program.
 */

import * as React from "react";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Textarea} from "@/components/ui/textarea";
import {type SanitizerDiagnostic, ParseSanitizerOutput} from "@/lib/asan-parser";
import {cn} from "@/lib/utils";

/** A realistic sample so the tool demos itself the moment it opens. */
const SAMPLE_ASAN_OUTPUT = [
  "=================================================================",
  "==29437==ERROR: AddressSanitizer: heap-buffer-overflow on address 0x602000000110 at pc 0x0000004e5b2d bp 0x7ffc8d1e2c40 sp 0x7ffc8d1e2b30",
  "WRITE of size 4 at 0x602000000110 thread T0",
  "    #0 0x4e5b2c in fill_buffer /src/praxam/buffer.c:42:9",
  "    #1 0x4e5a08 in process_packet /src/praxam/buffer.c:78:5",
  "    #2 0x4e58f1 in main /src/praxam/main.c:23:5",
  "    #3 0x7f6e9d42a554 in __libc_start_main /build/glibc/libc-start.c:308",
  "",
  "0x602000000110 is located 0 bytes to the right of 16-byte region [0x602000000100,0x602000000110)",
  "allocated by thread T0 here:",
  "    #0 0x49d6d8 in malloc /build/asan/asan_malloc.cc:124",
  "    #1 0x4e59d2 in alloc_buffer /src/praxam/buffer.c:30:12",
  "    #2 0x4e58f1 in main /src/praxam/main.c:23:5",
  "",
  "SUMMARY: AddressSanitizer: heap-buffer-overflow /src/praxam/buffer.c:42:9 in fill_buffer",
  "=================================================================",
  "==29438==WARNING: ThreadSanitizer: data race (pid=29438)",
  "  Read of size 4 at 0x7ffd6c3f9a60 by thread T1:",
  "    #0 worker_read /src/praxam/worker.c:118:13",
  "    #1 thread_start /build/glibc/libc-start.c:308",
  "",
  "  Previous write of size 4 at 0x7ffd6c3f9a60 by main thread:",
  "    #0 writer_update /src/praxam/writer.c:57:9",
  "    #1 main /src/praxam/main.c:64:5",
  "",
  "SUMMARY: ThreadSanitizer: data race /src/praxam/worker.c:118:9 in worker_read",
  "=================================================================",
  "==29439==ERROR: LeakSanitizer: detected memory leaks",
  "",
  "Direct leak of 128 byte(s) in 2 object(s) allocated from:",
  "    #0 0x49d6d8 in malloc /build/asan/asan_malloc.cc:124",
  "    #1 0x4e5d81 in load_config /src/praxam/config.c:57:9",
  "    #2 0x4e58f1 in main /src/praxam/main.c:26:5",
  "",
  "SUMMARY: AddressSanitizer: 128 byte(s) leaked in 2 allocation(s).",
].join("\n");

/** Badge color per diagnostic kind — memory red, race violet,
 *  deadlock orange, leak amber, undefined behavior sky. */
const KIND_BADGE: Record<string, string> = {
  memory: "bg-red-500 text-white",
  race: "bg-violet-500 text-white",
  deadlock: "bg-orange-500 text-white",
  leak: "bg-amber-500 text-white",
  "undefined-behavior": "bg-sky-500 text-white",
};

/** Select the text inside the clicked node (no navigation here). */
function selectNodeText(e: React.MouseEvent<HTMLElement>) {
  const range = document.createRange();
  range.selectNodeContents(e.currentTarget);
  const selection = window.getSelection();
  if (selection) {
    selection.removeAllRanges();
    selection.addRange(range);
  }
}

function kindBadgeClass(kind: string): string {
  return KIND_BADGE[kind] ?? "bg-muted text-foreground";
}

/** One diagnostic card — badge, title, message, frames, raw block. */
function DiagnosticCard({diagnostic}: {diagnostic: SanitizerDiagnostic}) {
  const frames = Array.isArray(diagnostic.frames) ? diagnostic.frames : [];
  const firstFrame = frames[0];
  return (
    <div className="space-y-2 rounded-md border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Badge className={cn(kindBadgeClass(String(diagnostic.kind)))}>{String(diagnostic.kind)}</Badge>
        <span className="text-xs font-semibold">{diagnostic.title}</span>
        {diagnostic.severity && (
          <span className="font-mono text-[10px] uppercase text-muted-foreground">{String(diagnostic.severity)}</span>
        )}
      </div>
      {diagnostic.message && <p className="text-xs leading-relaxed">{diagnostic.message}</p>}
      {firstFrame && (
        <button type="button" onClick={selectNodeText} title="Click to select this file:line reference" className="cursor-text rounded bg-muted/50 px-1.5 py-0.5 text-left font-mono text-[11px] hover:bg-muted">
          {firstFrame.file}:{firstFrame.line}
          {firstFrame.fn ? ` — ${firstFrame.fn}` : ""}
        </button>
      )}
      {frames.length > 0 && (
        <div className="max-h-48 space-y-0.5 overflow-y-auto rounded-md border bg-muted/30 p-2">
          {frames.slice(0, 5).map((frame, i) => (
            <div key={i} className="font-mono text-[11px]">
              <span className="text-muted-foreground">#{i}</span> {frame.fn} — {frame.file}:{frame.line}
            </div>
          ))}
        </div>
      )}
      {diagnostic.rawBlock && (
        <details className="text-xs">
          <summary className="cursor-pointer text-muted-foreground">raw block</summary>
          <pre className="mt-1.5 max-h-64 overflow-auto rounded-md border bg-muted/30 p-2 font-mono text-[11px] whitespace-pre-wrap break-all">{diagnostic.rawBlock}</pre>
        </details>
      )}
    </div>
  );
}

export function SanitizerOutputTool() {
  const [text, setText] = React.useState(SAMPLE_ASAN_OUTPUT);
  const [diagnostics, setDiagnostics] = React.useState<SanitizerDiagnostic[]>(() => {
    try {
      return ParseSanitizerOutput(SAMPLE_ASAN_OUTPUT);
    } catch {
      return [];
    }
  });

  const parse = () => {
    try {
      setDiagnostics(ParseSanitizerOutput(text));
    } catch {
      setDiagnostics([]);
    }
  };

  return (
    <div className="space-y-3 py-1">
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Paste AddressSanitizer / ThreadSanitizer / MemorySanitizer / LeakSanitizer stderr and get structured cards — one per finding, with the top frames and the raw block kept for reference.
      </p>
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        wrap="off"
        placeholder="Paste sanitizer output here…"
        className="min-h-[160px] w-full rounded-md border bg-muted/30 p-2 font-mono text-xs focus-visible:ring-1"
        aria-label="Sanitizer output to parse"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">
          {diagnostics.length} diagnostic{diagnostics.length === 1 ? "" : "s"} — offline parser, nothing runs
        </span>
        <Button size="sm" className="h-7 text-xs" onClick={parse}>
          Parse
        </Button>
      </div>
      {diagnostics.length === 0 ? (
        <p className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-600 dark:text-emerald-400">
          no sanitizer findings in the pasted output
        </p>
      ) : (
        <div className="space-y-2">
          {diagnostics.map((diagnostic, i) => (
            <DiagnosticCard key={i} diagnostic={diagnostic} />
          ))}
        </div>
      )}
    </div>
  );
}
