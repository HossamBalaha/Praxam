/**
 * Unit tests for the native dependency-graph parsers: realistic CMake, Makefile, Cargo and go.mod manifests plus the empty-input contract.
 */
import {describe, expect, it} from "vitest";
import {ParseCargoDeps, ParseCmakeDeps, ParseGoModDeps, ParseMakefileDeps} from "@/lib/native-dep-graph";

describe("the CMake dependency parser", () => {
  it("collects targets, links, order violations and duplicate libraries", () => {
    const source = [
      "cmake_minimum_required(VERSION 3.16)",
      "project(NativeLab)",
      "",
      "# The core math library.",
      "add_library(mathlib STATIC src/math.cpp)",
      "add_executable(lab main.cpp)",
      "target_link_libraries(lab PRIVATE mathlib m)",
      "target_link_libraries(lab PRIVATE utils)",
      "add_library(utils src/utils.cpp)",
      "add_library(mathlib src/math.cpp)",
      "message(STATUS \"configuring NativeLab\")",
    ].join("\n");
    const graph = ParseCmakeDeps(source);
    expect(graph.system).toBe("cmake");
    expect(graph.issues).toEqual([
      "target lab links target utils before it is defined",
      "duplicate add_library: mathlib",
    ]);
    expect(graph.nodes).toHaveLength(4);
    const lab = graph.nodes.find((node) => node.id === "lab")!;
    expect(lab.kind).toBe("target");
    expect(lab.deps).toEqual(["mathlib", "m", "utils"]);
    expect(graph.nodes.find((node) => node.id === "utils")!.kind).toBe("target");
    expect(graph.nodes.find((node) => node.id === "m")!.kind).toBe("lib");
  });
});

describe("the Makefile dependency parser", () => {
  it("builds the target graph, skips recipes and flags two-node cycles", () => {
    const source = [
      "# Build the demo binary.",
      "CC = gcc",
      ".PHONY: all clean",
      "",
      "all: demo",
      "",
      "demo: main.o utils.o",
      "\tgcc -o demo main.o utils.o",
      "",
      "main.o: main.c utils.h",
      "\t$(CC) -c main.c",
      "",
      "utils.o: utils.c utils.h",
      "\t$(CC) -c utils.c",
      "",
      "clean:",
      "\trm -f *.o demo",
      "",
      "a: b",
      "b: a",
    ].join("\n");
    const graph = ParseMakefileDeps(source);
    expect(graph.system).toBe("makefile");
    expect(graph.nodes.map((node) => node.id)).toEqual(["all", "demo", "main.o", "utils.o", "clean", "a", "b"]);
    expect(graph.nodes.find((node) => node.id === "demo")!.deps).toEqual(["main.o", "utils.o"]);
    expect(graph.nodes.find((node) => node.id === "clean")!.deps).toEqual([]);
    expect(graph.issues).toEqual(["cycle: a -> b -> a"]);
  });
});

describe("the Cargo dependency parser", () => {
  it("collects crates, sub-tables, optional and git markers and conflicting duplicates", () => {
    const source = [
      "[package]",
      "name = \"native-lab\"",
      "version = \"0.1.0\"",
      "edition = \"2021\"",
      "",
      "[dependencies]",
      "serde = \"1.0.145\"",
      "regex = { version = \"1.6\", optional = true }",
      "rand = \"0.8.5\"",
      "left-pad = { git = \"https://github.com/left-pad/left-pad.git\", branch = \"master\" }",
      "",
      "[dependencies.tokio]",
      "version = \"1.21\"",
      "features = [\"full\"]",
      "",
      "[dev-dependencies]",
      "serde = \"1.0.145\"",
      "rand = \"0.9.0\"",
      "pretty_assertions = \"1.3\"",
    ].join("\n");
    const graph = ParseCargoDeps(source);
    expect(graph.system).toBe("cargo");
    expect(graph.nodes.map((node) => node.id)).toEqual(["serde", "regex", "rand", "left-pad", "tokio", "pretty_assertions"]);
    for (const node of graph.nodes) {
      expect(node.kind).toBe("crate");
      expect(node.deps).toEqual([]);
    }
    expect(graph.nodes.find((node) => node.id === "regex")!.issues).toEqual(["optional: regex"]);
    expect(graph.issues).toEqual([
      "git dependency: left-pad (unpinned)",
      "duplicate crate with conflicting versions: rand (0.8.5 vs 0.9.0)",
    ]);
  });
});

describe("the go.mod dependency parser", () => {
  it("collects the module root, requires, indirect notes and directives", () => {
    const source = [
      "module github.com/praxam/native-tools",
      "",
      "go 1.21",
      "",
      "require (",
      "\tgithub.com/spf13/cobra v1.7.0",
      "\tgithub.com/stretchr/testify v1.8.1 // indirect",
      ")",
      "",
      "require golang.org/x/tools v0.13.0",
      "",
      "require golang.org/x/tools v0.12.0",
      "",
      "exclude github.com/old/dep v0.9.0",
      "",
      "replace github.com/old/dep => github.com/new/dep v1.2.3",
    ].join("\n");
    const graph = ParseGoModDeps(source);
    expect(graph.system).toBe("gomod");
    expect(graph.nodes.map((node) => node.id)).toEqual([
      "github.com/praxam/native-tools",
      "github.com/spf13/cobra",
      "github.com/stretchr/testify",
      "golang.org/x/tools",
    ]);
    const root = graph.nodes.find((node) => node.id === "github.com/praxam/native-tools")!;
    expect(root.kind).toBe("module");
    expect(root.deps).toEqual(["github.com/spf13/cobra", "golang.org/x/tools"]);
    const testify = graph.nodes.find((node) => node.id === "github.com/stretchr/testify")!;
    expect(testify.issues).toEqual(["indirect: github.com/stretchr/testify v1.8.1"]);
    expect(graph.issues).toEqual([
      "duplicate require with different versions: golang.org/x/tools v0.13.0 vs v0.12.0",
      "exclude: github.com/old/dep v0.9.0",
      "replace: github.com/old/dep => github.com/new/dep v1.2.3",
    ]);
  });
});

describe("the native dependency-graph parsers on empty input", () => {
  it("return zero nodes and zero issues for empty manifests", () => {
    expect(ParseCmakeDeps("")).toEqual({system: "cmake", nodes: [], issues: []});
    expect(ParseMakefileDeps("")).toEqual({system: "makefile", nodes: [], issues: []});
    expect(ParseCargoDeps("")).toEqual({system: "cargo", nodes: [], issues: []});
    expect(ParseGoModDeps("")).toEqual({system: "gomod", nodes: [], issues: []});
  });
});
