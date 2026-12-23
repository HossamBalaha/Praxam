/**
 * docker-format.test.ts — the Docker manager's pure CLI-output
 * parsers (lib/docker-format.ts): the `docker ps -a --format json`
 * shapes (modern JSONL + the ancient JSON array), the inspect
 * distillation, the container-ref guard, and the log-tail clamp.
 */
import {describe, expect, it} from "vitest";
import {
    clampLogTail,
    parseDockerInspect,
    parseDockerPsOutput,
    safeDockerRef,
} from "@/lib/docker-format";

describe("parseDockerPsOutput", () => {
    it("parses the modern one-object-per-line JSONL shape", () => {
        const text = [
            '{"Command":"\\"nginx\\"","CreatedAt":"2024-01-15 10:00:00 +0000 UTC","ID":"abc123def456","Image":"nginx:latest","Names":"web","Networks":"bridge","Ports":"0.0.0.0:8080->80/tcp","RunningFor":"2 hours","State":"running","Status":"Up 2 hours"}',
            '{"Command":"\\"sleep\\"","CreatedAt":"2024-01-14 09:00:00 +0000 UTC","ID":"fff999","Image":"alpine","Names":"sidecar","Ports":"","State":"exited","Status":"Exited (0) 3 days ago"}',
        ].join("\n");
        const rows = parseDockerPsOutput(text);
        expect(rows).toHaveLength(2);
        expect(rows[0]).toEqual({
            id: "abc123def456",
            name: "web",
            image: "nginx:latest",
            state: "running",
            status: "Up 2 hours",
            ports: "0.0.0.0:8080->80/tcp",
            createdAt: "2024-01-15 10:00:00 +0000 UTC",
        });
        expect(rows[1]!.name).toBe("sidecar");
        expect(rows[1]!.state).toBe("exited");
    });

    it("parses the ancient JSON-array shape", () => {
        const rows = parseDockerPsOutput(
            '[{"ID":"a1","Names":"one","Image":"img","State":"running","Status":"Up","Ports":"","CreatedAt":""}]'
        );
        expect(rows).toHaveLength(1);
        expect(rows[0]!.name).toBe("one");
    });

    it("skips garbage lines and keeps the good ones", () => {
        const rows = parseDockerPsOutput("noise\n{\"ID\":\"a1\",\"Names\":\"one\"}\n{broken json\n");
        expect(rows).toHaveLength(1);
        expect(rows[0]!.name).toBe("one");
        expect(parseDockerPsOutput("")).toEqual([]);
        expect(parseDockerPsOutput("totally not json")).toEqual([]);
    });

    it("takes the first name when docker lists several (a replica set)", () => {
        const rows = parseDockerPsOutput('{"ID":"a1","Names":"web-1,web-2","Image":"nginx"}');
        expect(rows[0]!.name).toBe("web-1");
    });
});

describe("safeDockerRef — the argv guard", () => {
    it("accepts names and id prefixes, refuses flags and shell food", () => {
        expect(safeDockerRef("web")).toBe("web");
        expect(safeDockerRef("my-app_1.2")).toBe("my-app_1.2");
        expect(safeDockerRef("abc123def")).toBe("abc123def");
        expect(safeDockerRef("--format")).toBeNull();
        expect(safeDockerRef("web; rm -rf")).toBeNull();
        expect(safeDockerRef("has space")).toBeNull();
        expect(safeDockerRef("")).toBeNull();
        expect(safeDockerRef(42)).toBeNull();
    });
});

describe("parseDockerInspect", () => {
    it("distills the state block", () => {
        const info = parseDockerInspect(
            JSON.stringify([
                {
                    Name: "/web",
                    Image: "sha256:abc",
                    State: {Running: true, Paused: false, Restarting: false, ExitCode: 0, StartedAt: "2024-01-15T10:00:00Z"},
                },
            ])
        );
        expect(info).toEqual({
            name: "web",
            running: true,
            paused: false,
            restarting: false,
            exitCode: 0,
            startedAt: "2024-01-15T10:00:00Z",
            image: "sha256:abc",
        });
    });

    it("returns null for unparseable output", () => {
        expect(parseDockerInspect("nope")).toBeNull();
        expect(parseDockerInspect("[]")).toBeNull();
    });
});

describe("clampLogTail", () => {
    it("defaults missing values to 100 and clamps into 1..500", () => {
        expect(clampLogTail(undefined)).toBe(100);
        expect(clampLogTail(Number.NaN)).toBe(100);
        expect(clampLogTail(100)).toBe(100);
        expect(clampLogTail(0)).toBe(1);
        expect(clampLogTail(-5)).toBe(1);
        expect(clampLogTail(10_000)).toBe(500);
        expect(clampLogTail(250.4)).toBe(250);
    });
});
