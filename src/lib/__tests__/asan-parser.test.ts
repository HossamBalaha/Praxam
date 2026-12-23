/**
 * Unit tests for the sanitizer-output parser: full ASan, TSan, MSan and LSan report blocks, frame edge cases (missing file/line, Windows paths) and the SUMMARY fallback.
 */
import {describe, expect, it} from "vitest";
import {ParseSanitizerOutput} from "@/lib/asan-parser";

describe("the sanitizer-output parser", () => {
  it("parses a full AddressSanitizer overflow block with its three frames", () => {
    const source = [
      "=================================================================",
      "==2752==ERROR: AddressSanitizer: heap-buffer-overflow on address 0x602000000014 at pc 0x55e1 bp 0x7ffe sp 0x7ffc T0",
      "READ of size 4 at 0x602000000014 thread T0",
      "    #0 0x55e2 in ReadOverflow /home/dev/app/main.cpp:10:5",
      "    #1 0x55e3 in RunPipeline /home/dev/app/pipeline.cpp:42:9",
      "    #2 0x7f22 in main /home/dev/app/main.cpp:77:3",
      "",
      "SUMMARY: AddressSanitizer: heap-buffer-overflow /home/dev/app/main.cpp:10 in ReadOverflow",
      "==2752==ABORTING",
    ].join("\n");
    const diagnostics = ParseSanitizerOutput(source);
    expect(diagnostics).toHaveLength(1);
    const diagnostic = diagnostics[0]!;
    expect(diagnostic.kind).toBe("memory");
    expect(diagnostic.severity).toBe("error");
    expect(diagnostic.title).toBe("AddressSanitizer: heap-buffer-overflow");
    expect(diagnostic.message).toBe("READ of size 4 at 0x602000000014 thread T0");
    expect(diagnostic.frames).toHaveLength(3);
    expect(diagnostic.frames[0]).toEqual({file: "/home/dev/app/main.cpp", line: 10, fn: "ReadOverflow"});
    expect(diagnostic.frames[1]).toEqual({file: "/home/dev/app/pipeline.cpp", line: 42, fn: "RunPipeline"});
    expect(diagnostic.frames[2]).toEqual({file: "/home/dev/app/main.cpp", line: 77, fn: "main"});
    expect(diagnostic.rawBlock).toContain("heap-buffer-overflow");
  });

  it("parses a ThreadSanitizer data-race block", () => {
    const source = [
      "==================",
      "WARNING: ThreadSanitizer: data race (pid=4113)",
      "  Read of size 8 at 0x7f01a5c0e9c0 by thread T2:",
      "    #0 0x7f02 in Worker /home/dev/app/worker.cpp:15:9 (a.out+0x40)",
      "  Previous write of size 8 at 0x7f01a5c0e9c0 by main thread:",
      "    #0 0x7f03 in main /home/dev/app/main.cpp:30:5",
      "",
      "SUMMARY: ThreadSanitizer: data race /home/dev/app/worker.cpp:15 in Worker",
    ].join("\n");
    const diagnostics = ParseSanitizerOutput(source);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]!.kind).toBe("race");
    expect(diagnostics[0]!.severity).toBe("warning");
    expect(diagnostics[0]!.title).toBe("ThreadSanitizer: data race");
    expect(diagnostics[0]!.frames).toHaveLength(2);
    expect(diagnostics[0]!.frames[0]).toEqual({file: "/home/dev/app/worker.cpp", line: 15, fn: "Worker"});
  });

  it("parses a LeakSanitizer block as a warning-grade leak", () => {
    const source = [
      "==9044==ERROR: LeakSanitizer: detected memory leaks",
      "Direct leak of 64 byte(s) in 1 object(s) allocated from:",
      "    #0 0x7f44 in malloc (/usr/lib/x86_64-linux-gnu/libc.so.6+0x272f)",
      "    #1 0x7f55 in MakeBuffer /home/dev/app/buffer.cpp:12:8",
      "",
      "SUMMARY: LeakSanitizer: 64 byte(s) leaked in 1 allocation(s).",
    ].join("\n");
    const diagnostics = ParseSanitizerOutput(source);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]!.kind).toBe("leak");
    expect(diagnostics[0]!.severity).toBe("warning");
    expect(diagnostics[0]!.title).toBe("LeakSanitizer: detected memory leaks");
    expect(diagnostics[0]!.frames).toHaveLength(2);
    expect(diagnostics[0]!.frames[0]).toEqual({file: "", line: null, fn: "malloc"});
    expect(diagnostics[0]!.frames[1]).toEqual({file: "/home/dev/app/buffer.cpp", line: 12, fn: "MakeBuffer"});
  });

  it("maps MemorySanitizer use-of-uninitialized-value to the undefined-behavior kind", () => {
    const source = [
      "WARNING: MemorySanitizer: use-of-uninitialized-value in MixValue /home/dev/app/mix.cpp:20:7",
      "    #0 0x7c1 in MixValue /home/dev/app/mix.cpp:20:7",
      "    #1 0x7c2 in main /home/dev/app/main.cpp:5:3",
    ].join("\n");
    const diagnostics = ParseSanitizerOutput(source);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]!.kind).toBe("undefined-behavior");
    expect(diagnostics[0]!.severity).toBe("warning");
    expect(diagnostics[0]!.title).toBe("MemorySanitizer: use-of-uninitialized-value");
    expect(diagnostics[0]!.frames).toHaveLength(2);
  });

  it("maps ThreadSanitizer lock-order inversion to the deadlock kind", () => {
    const source = [
      "WARNING: ThreadSanitizer: lock-order-inversion (potential deadlock)",
      "  Mutex 8F4 acquired while holding 8F0:",
      "    #0 0x7a22 in MutexLocker /home/dev/app/locks.cpp:8:5 (a.out+0x8a)",
    ].join("\n");
    const diagnostics = ParseSanitizerOutput(source);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]!.kind).toBe("deadlock");
    expect(diagnostics[0]!.severity).toBe("warning");
    expect(diagnostics[0]!.frames[0]).toEqual({file: "/home/dev/app/locks.cpp", line: 8, fn: "MutexLocker"});
  });

  it("returns an empty list for plain compiler stderr", () => {
    const source = [
      "main.c: In function 'main':",
      "main.c:12:5: error: 'ptr' undeclared (first use in this function)",
      "   12 |     return *ptr;",
      "      |            ^",
      "make: *** [Makefile:4: main.o] Error 1",
    ].join("\n");
    expect(ParseSanitizerOutput(source)).toEqual([]);
  });

  it("tolerates frames with no file or line at all", () => {
    const source = [
      "==1==ERROR: AddressSanitizer: heap-use-after-free on address 0x603 at pc 0x55 bp 0x77 sp 0x88",
      "READ of size 1 at 0x603 thread T0",
      "    #0 0x55 in UseAfterFree",
      "    #1 0x56 (/usr/lib/libc.so.6+0x1234)",
      "    #2 0x57 in main /home/dev/app/main.cpp:9:2",
    ].join("\n");
    const diagnostics = ParseSanitizerOutput(source);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]!.frames).toEqual([
      {file: "", line: null, fn: "UseAfterFree"},
      {file: "", line: null, fn: null},
      {file: "/home/dev/app/main.cpp", line: 9, fn: "main"},
    ]);
  });

  it("tolerates Windows paths and trailing module annotations", () => {
    const source = [
      "==4242==ERROR: AddressSanitizer: heap-buffer-overflow on address 0x611 at pc 0x7a bp 0x7b sp 0x7c",
      "WRITE of size 2 at 0x611 thread T0",
      "    #0 0x7a in ReadWide C:\\Users\\dev\\app\\wide.cpp:31:9 (wide.exe+0x7a)",
    ].join("\n");
    const diagnostics = ParseSanitizerOutput(source);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]!.frames[0]).toEqual({file: "C:\\Users\\dev\\app\\wide.cpp", line: 31, fn: "ReadWide"});
  });

  it("falls back to a SUMMARY line when no full report block precedes it", () => {
    const source = "SUMMARY: AddressSanitizer: heap-use-after-free /home/dev/app/widget.cpp:42 in Worker";
    const diagnostics = ParseSanitizerOutput(source);
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0]!.kind).toBe("memory");
    expect(diagnostics[0]!.severity).toBe("error");
    expect(diagnostics[0]!.title).toBe("AddressSanitizer: heap-use-after-free");
    expect(diagnostics[0]!.frames).toEqual([{file: "/home/dev/app/widget.cpp", line: 42, fn: "Worker"}]);
    expect(diagnostics[0]!.message).toContain("SUMMARY: AddressSanitizer: heap-use-after-free");
  });
});
