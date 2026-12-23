/**
 * docker-stats.test.ts — unit tests for the Docker manager's RESOURCE
 * PROFILING pure halves (src/lib/docker-format.ts):
 *
 *   • parseDockerStatsOutput — the `docker stats --no-stream --format
 *     json` JSONL shape: percentages, the "used / limit" MemUsage
 *     pair, NetIO/BlockIO kept raw, PIDs, garbage skipped;
 *   • parseDockerSizeToBytes — docker's size strings (binary KiB/MiB/GiB,
 *     the decimal lookalikes, bare bytes);
 *   • parseDockerHostLimits — the HostConfig.Memory / NanoCpus caps a
 *     `docker inspect` carries (0 = unset);
 *   • evaluateDockerUsageAlert — the 80% threshold rule: memory against
 *     the container's CONFIGURED limit when one exists, else against
 *     the MemPerc docker measured; CPU against the CPUPerc of all host
 *     cores; nothing crossed = no chips.
 */
import {describe, expect, it} from "vitest";
import {
    DOCKER_ALERT_THRESHOLD_PCT,
    evaluateDockerUsageAlert,
    parseDockerHostLimits,
    parseDockerSizeToBytes,
    parseDockerStatsOutput,
} from "@/lib/docker-format";

/** One realistic docker stats JSONL line. */
const WEB_LINE = JSON.stringify({
    BlockIO: "12.3MB / 33.6GB",
    CPUPerc: "0.13%",
    Container: "abc123def456",
    ID: "abc123def456",
    MemPerc: "0.64%",
    MemUsage: "15.62MiB / 1.944GiB",
    Name: "kind-morse",
    NetIO: "526B / 0B",
    PIDs: "5",
});

describe("parseDockerStatsOutput (the stats parser)", () => {
    it("parses the modern one-object-per-line JSONL shape.", () => {
        const rows = parseDockerStatsOutput([WEB_LINE, JSON.stringify({
            BlockIO: "0B / 0B",
            CPUPerc: "91.20%",
            MemPerc: "82.5%",
            MemUsage: "1.5GiB / 1.944GiB",
            Name: "hot-app",
            NetIO: "1.2kB / 3.4kB",
            PIDs: "12",
        })].join("\n"));
        expect(rows).toHaveLength(2);
        expect(rows[0]).toEqual({
            name: "kind-morse",
            cpuPerc: 0.13,
            memPerc: 0.64,
            memUsageBytes: 15.62 * 1024 * 1024,
            memLimitBytes: 1.944 * 1024 * 1024 * 1024,
            netIO: "526B / 0B",
            blockIO: "12.3MB / 33.6GB",
            pids: 5,
        });
        expect(rows[1].cpuPerc).toBe(91.2);
        expect(rows[1].memPerc).toBe(82.5);
        expect(rows[1].name).toBe("hot-app");
    });

    it("accepts the Container key when Name is absent.", () => {
        const rows = parseDockerStatsOutput(JSON.stringify({Container: "id-only", CPUPerc: "1%", MemUsage: "10MiB / 1GiB"}));
        expect(rows).toHaveLength(1);
        expect(rows[0].name).toBe("id-only");
        expect(rows[0].memUsageBytes).toBe(10 * 1024 * 1024);
        expect(rows[0].memPerc).toBeNull();
        expect(rows[0].netIO).toBe("");
    });

    it("skips garbage lines and caps at 200 rows; empty input is an empty list.", () => {
        expect(parseDockerStatsOutput("noise\n" + WEB_LINE + "\n{broken\n")).toHaveLength(1);
        expect(parseDockerStatsOutput("")).toEqual([]);
        expect(parseDockerStatsOutput("totally not json")).toEqual([]);
        const many = Array.from({length: 230}, (_, i) => JSON.stringify({Name: `c${i}`, CPUPerc: "0%"})).join("\n");
        expect(parseDockerStatsOutput(many)).toHaveLength(200);
    });
});

describe("parseDockerSizeToBytes (docker's size strings)", () => {
    it("parses binary, decimal and bare-byte shapes.", () => {
        expect(parseDockerSizeToBytes("512B")).toBe(512);
        expect(parseDockerSizeToBytes("0B")).toBe(0);
        expect(parseDockerSizeToBytes("950MiB")).toBe(950 * 1024 * 1024);
        expect(parseDockerSizeToBytes("1.5GiB")).toBe(1.5 * 1024 * 1024 * 1024);
        expect(parseDockerSizeToBytes("1.2kB")).toBe(1_200);
        expect(parseDockerSizeToBytes("3MB")).toBe(3_000_000);
        expect(parseDockerSizeToBytes("2048")).toBe(2_048);
    });

    it("refuses non-size text.", () => {
        expect(parseDockerSizeToBytes("nonsense")).toBeNull();
        expect(parseDockerSizeToBytes("")).toBeNull();
        expect(parseDockerSizeToBytes("-5B")).toBeNull();
        expect(parseDockerSizeToBytes("1.2 ZZ")).toBeNull();
    });
});

describe("parseDockerHostLimits (the inspect HostConfig caps)", () => {
    it("reads Memory and NanoCpus; 0 means unset.", () => {
        const limits = parseDockerHostLimits(JSON.stringify([
            {Name: "/web", HostConfig: {Memory: 268435456, NanoCpus: 1500000000}},
        ]));
        expect(limits).toEqual({memoryBytes: 268_435_456, nanoCpus: 1_500_000_000});
        const unset = parseDockerHostLimits(JSON.stringify([{Name: "/free", HostConfig: {Memory: 0, NanoCpus: 0}}]));
        expect(unset).toEqual({memoryBytes: 0, nanoCpus: 0});
        const missing = parseDockerHostLimits(JSON.stringify([{Name: "/no-hostconfig"}]));
        expect(missing).toEqual({memoryBytes: 0, nanoCpus: 0});
    });

    it("returns null for unparseable output.", () => {
        expect(parseDockerHostLimits("nope")).toBeNull();
        expect(parseDockerHostLimits("[]")).toBeNull();
    });
});

describe("evaluateDockerUsageAlert (the 80% threshold rule)", () => {
    it("no chips below the threshold.", () => {
        expect(evaluateDockerUsageAlert({cpuPerc: 12, memPerc: 30, memUsageBytes: 100, memLimitBytes: 1_000})).toEqual([]);
        expect(evaluateDockerUsageAlert({cpuPerc: 79.9, memPerc: 79.9, memUsageBytes: 799, memLimitBytes: 1_000})).toEqual([]);
    });

    it("memory fires against the CONFIGURED limit when one is set — even when MemPerc disagrees.", () => {
        // A 512 MiB container on a 16 GiB host: usage 450 MiB is 88% of
        // the container's limit but under 3% of the host — the chip
        // must still fire on the CONFIGURED basis.
        const alerts = evaluateDockerUsageAlert({
            cpuPerc: 5,
            memPerc: 2.7,
            memUsageBytes: 450 * 1024 * 1024,
            memLimitBytes: 512 * 1024 * 1024,
        });
        expect(alerts).toHaveLength(1);
        expect(alerts[0].metric).toBe("memory");
        expect(alerts[0].usagePerc).toBeCloseTo(87.9, 0);
        expect(alerts[0].basis).toContain("configured memory limit");
        expect(alerts[0].basis).toContain(String(DOCKER_ALERT_THRESHOLD_PCT));
    });

    it("memory falls back to MemPerc when the container has no explicit limit.", () => {
        const alerts = evaluateDockerUsageAlert({cpuPerc: 5, memPerc: 85, memUsageBytes: null, memLimitBytes: null});
        expect(alerts).toHaveLength(1);
        expect(alerts[0].usagePerc).toBe(85);
        expect(alerts[0].basis).toContain("no explicit limit");
        // The same usage with MemPerc under 80% stays silent.
        expect(evaluateDockerUsageAlert({cpuPerc: 5, memPerc: 79, memUsageBytes: null, memLimitBytes: null})).toEqual([]);
    });

    it("CPU fires at 80% of the CPUPerc docker reports.", () => {
        const alerts = evaluateDockerUsageAlert({cpuPerc: 95, memPerc: 10, memUsageBytes: 10, memLimitBytes: 1_000});
        expect(alerts).toHaveLength(1);
        expect(alerts[0].metric).toBe("cpu");
        expect(alerts[0].usagePerc).toBe(95);
        expect(alerts[0].basis).toContain("all host CPU cores");
    });

    it("both metrics can fire at once, and null samples stay silent.", () => {
        const alerts = evaluateDockerUsageAlert({cpuPerc: 100, memPerc: 91, memUsageBytes: null, memLimitBytes: null});
        expect(alerts.map((a) => a.metric)).toEqual(["memory", "cpu"]);
        expect(evaluateDockerUsageAlert({cpuPerc: null, memPerc: null, memUsageBytes: null, memLimitBytes: null})).toEqual([]);
    });

    it("the threshold is 80%, inclusive.", () => {
        expect(evaluateDockerUsageAlert({cpuPerc: 80, memPerc: 0, memUsageBytes: null, memLimitBytes: null})).toHaveLength(1);
        expect(DOCKER_ALERT_THRESHOLD_PCT).toBe(80);
    });
});
