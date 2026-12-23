"use client";

/**
 * NativeDepsTool — Reference category. Paste a native build manifest
 * — CMakeLists.txt, a Makefile, Cargo.toml or go.mod — and see its
 * dependency graph as rows: a kind chip (target emerald, lib blue,
 * crate orange, module violet), the label, and the deps rendered as
 * "→ dep1 · dep2" where known node ids are underlined. The parsing
 * lives in @/lib/native-dep-graph — this file only renders. All
 * offline, deterministic.
 */

import * as React from "react";
import {Button} from "@/components/ui/button";
import {Label} from "@/components/ui/label";
import {Textarea} from "@/components/ui/textarea";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {type NativeDepGraph, type NativeDepNode, ParseCargoDeps, ParseCmakeDeps, ParseGoModDeps, ParseMakefileDeps} from "@/lib/native-dep-graph";

type DepSystem = "cmake" | "makefile" | "cargo" | "gomod";

const SYSTEM_LABELS: Record<DepSystem, string> = {
  cmake: "CMake",
  makefile: "Makefile",
  cargo: "Cargo.toml",
  gomod: "go.mod",
};

/** A small realistic sample per system — switched with the selector. */
const SYSTEM_SAMPLES: Record<DepSystem, string> = {
  cmake: [
    "cmake_minimum_required(VERSION 3.16)",
    "project(demo CXX)",
    "",
    "add_library(core STATIC src/core.cpp)",
    "target_link_libraries(core PRIVATE fmt)",
    "",
    "add_executable(app src/main.cpp)",
    "target_link_libraries(app PRIVATE core)",
  ].join("\n"),
  makefile: [
    "CFLAGS := -Wall -O2",
    "",
    "all: app",
    "",
    "app: main.o util.o",
    "\t$(CC) $(CFLAGS) -o $@ $^",
    "",
    "main.o: main.c",
    "\t$(CC) $(CFLAGS) -c main.c",
    "",
    "util.o: util.c util.h",
    "\t$(CC) $(CFLAGS) -c util.c",
    "",
    "clean:",
    "\trm -f *.o app",
  ].join("\n"),
  cargo: [
    "[package]",
    "name = \"demo\"",
    "version = \"0.1.0\"",
    "edition = \"2021\"",
    "",
    "[dependencies]",
    "serde = { version = \"1.0\", features = [\"derive\"] }",
    "serde_json = \"1.0\"",
    "",
    "[dev-dependencies]",
    "criterion = \"0.5\"",
  ].join("\n"),
  gomod: [
    "module example.com/demo",
    "",
    "go 1.22",
    "",
    "require github.com/spf13/cobra v1.8.0",
    "",
    "require (",
    "    github.com/spf13/viper v1.18.2",
    "    golang.org/x/text v0.14.0 // indirect",
    ")",
  ].join("\n"),
};

/** Kind chip color — target emerald, lib blue, crate orange, module violet. */
const KIND_CHIP: Record<string, string> = {
  target: "bg-emerald-500 text-white",
  lib: "bg-blue-500 text-white",
  crate: "bg-orange-500 text-white",
  module: "bg-violet-500 text-white",
};

function kindChipClass(kind: string): string {
  return KIND_CHIP[kind] ?? "bg-muted text-foreground";
}

/** Route the parse to the right per-system parser. */
function parseForSystem(system: DepSystem, text: string): NativeDepGraph {
  if (system === "cmake") return ParseCmakeDeps(text);
  if (system === "makefile") return ParseMakefileDeps(text);
  if (system === "cargo") return ParseCargoDeps(text);
  return ParseGoModDeps(text);
}

function safeParse(system: DepSystem, text: string): NativeDepGraph {
  try {
    return parseForSystem(system, text);
  } catch {
    return {system, nodes: [], issues: []};
  }
}

export function NativeDepsTool() {
  const [system, setSystem] = React.useState<DepSystem>("cmake");
  const [text, setText] = React.useState(SYSTEM_SAMPLES.cmake);
  const [graph, setGraph] = React.useState<NativeDepGraph>(() => safeParse("cmake", SYSTEM_SAMPLES.cmake));

  const changeSystem = (value: string) => {
    const next = value as DepSystem;
    setSystem(next);
    setText(SYSTEM_SAMPLES[next]);
    setGraph(safeParse(next, SYSTEM_SAMPLES[next]));
  };

  const knownIds = React.useMemo(() => new Set(graph.nodes.map((node) => node.id)), [graph]);

  return (
    <div className="space-y-3 py-1">
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Parse a native build manifest and read its dependency graph — targets, libraries, crates and modules with their edges. Underlined deps resolve to nodes in this manifest; plain ones are external or missing.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor="native-deps-system" className="text-xs text-muted-foreground">Manifest system</Label>
        <Select value={system} onValueChange={changeSystem}>
          <SelectTrigger id="native-deps-system" size="sm" className="h-7 w-36 text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="cmake">CMake</SelectItem>
            <SelectItem value="makefile">Makefile</SelectItem>
            <SelectItem value="cargo">Cargo.toml</SelectItem>
            <SelectItem value="gomod">go.mod</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        wrap="off"
        placeholder={`Paste a ${SYSTEM_LABELS[system]} here…`}
        className="min-h-[130px] w-full rounded-md border bg-muted/30 p-2 font-mono text-xs focus-visible:ring-1"
        aria-label="Build manifest source"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">
          {graph.nodes.length} node{graph.nodes.length === 1 ? "" : "s"} · {SYSTEM_LABELS[system]}
        </span>
        <Button size="sm" className="h-7 text-xs" onClick={() => setGraph(safeParse(system, text))}>
          Parse
        </Button>
      </div>
      {graph.issues.length > 0 && (
        <div className="space-y-1">
          {graph.issues.map((issue, i) => (
            <p key={i} className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-xs text-amber-700 dark:text-amber-300">
              {issue}
            </p>
          ))}
        </div>
      )}
      {graph.nodes.length === 0 ? (
        <p className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-600 dark:text-emerald-400">
          no targets or dependencies found in this manifest
        </p>
      ) : (
        <div className="max-h-96 space-y-1.5 overflow-y-auto">
          {graph.nodes.map((node: NativeDepNode) => (
            <div key={node.id} className="space-y-1 rounded-md border p-2.5">
              <div className="flex flex-wrap items-center gap-2">
                <span className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${kindChipClass(node.kind)}`}>{node.kind}</span>
                <code className="font-mono text-xs">{node.label}</code>
              </div>
              <div className="text-[11px]">
                {node.deps.length === 0 ? (
                  <span className="text-muted-foreground">no deps</span>
                ) : (
                  <span className="font-mono text-muted-foreground">
                    {"→ "}
                    {node.deps.map((dep, i) => (
                      <React.Fragment key={`${node.id}-${dep}-${i}`}>
                        {i > 0 && " · "}
                        <span className={knownIds.has(dep) ? "text-foreground underline" : undefined}>{dep}</span>
                      </React.Fragment>
                    ))}
                  </span>
                )}
              </div>
              {node.issues.map((issue, i) => (
                <p key={i} className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2 py-1 text-[11px] text-amber-700 dark:text-amber-300">
                  {issue}
                </p>
              ))}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
