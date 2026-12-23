/**
 * DOCKER CLI OUTPUT PARSERS — the pure halves of the Docker container
 * manager (/api/docker + docker-panel.tsx). The route shells out to
 * the docker CLI with a strict allowlist; THESE functions turn its
 * output into rows the panel renders (and the unit tests feed
 * fixtures) — no spawning here.
 */

/** One container row (the panel's list). */
export interface DockerContainerRow {
    /** The container id prefix docker prints. */
    id: string;
    /** The container name (primary user handle). */
    name: string;
    /** The image it runs ("nginx:latest"). */
    image: string;
    /** running | exited | paused | created | restarting | dead | the raw state. */
    state: string;
    /** The human status ("Up 2 hours", "Exited (0) 3 days ago"). */
    status: string;
    /** The published-ports summary ("0.0.0.0:8080->80/tcp"). */
    ports: string;
    /** The creation timestamp docker prints. */
    createdAt: string;
}

/** Parse `docker ps -a --format json` output — PURE. Modern docker
 *  emits ONE JSON OBJECT PER LINE; ancient docker emitted a JSON
 *  ARRAY; both are accepted, garbage lines are skipped, the result is
 *  capped at 200 rows. */
export function parseDockerPsOutput(text: string): DockerContainerRow[] {
    const trimmed = text.trim();
    if (!trimmed) return [];
    // The array shape (old docker): parse once, then map.
    if (trimmed.startsWith("[")) {
        try {
            const parsed = JSON.parse(trimmed) as unknown[];
            return parsed.map(rowFromJson).filter((r): r is DockerContainerRow => r !== null).slice(0, 200);
        } catch {
            return [];
        }
    }
    // The JSONL shape (docker ≥ 25): one object per line.
    const rows: DockerContainerRow[] = [];
    for (const line of trimmed.split("\n")) {
        const clean = line.trim();
        if (!clean.startsWith("{")) continue;
        try {
            const parsed = JSON.parse(clean) as unknown;
            const row = rowFromJson(parsed);
            if (row) rows.push(row);
        } catch {
            /* a malformed line — the next one is independent */
        }
        if (rows.length >= 200) break;
    }
    return rows;
}

/** Coerce one raw `docker ps --format json` record into a row. */
function rowFromJson(raw: unknown): DockerContainerRow | null {
    if (typeof raw !== "object" || raw === null) return null;
    const r = raw as Record<string, unknown>;
    const id = typeof r.ID === "string" ? r.ID : typeof r.Id === "string" ? r.Id : "";
    const name = typeof r.Names === "string" ? r.Names : typeof r.names === "string" ? r.names : "";
    if (!id && !name) return null;
    return {
        id: id.slice(0, 64),
        name: name.split(",")[0] ?? name,
        image: typeof r.Image === "string" ? r.Image.slice(0, 200) : "",
        state: typeof r.State === "string" ? r.State.toLowerCase().slice(0, 40) : "",
        status: typeof r.Status === "string" ? r.Status.slice(0, 120) : "",
        ports: typeof r.Ports === "string" ? r.Ports.slice(0, 300) : "",
        createdAt: typeof r.CreatedAt === "string" ? r.CreatedAt.slice(0, 60) : "",
    };
}

/** A container NAME/ID docker accepts — the route's argument guard
 *  (names are [a-zA-Z0-9][a-zA-Z0-9_.-]*; id prefixes are hex). */
export function safeDockerRef(raw: unknown): string | null {
    if (typeof raw !== "string") return null;
    const ref = raw.trim();
    if (!ref || ref.length > 128) return null;
    if (ref.startsWith("-")) return null;
    if (!/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(ref)) return null;
    return ref;
}

/** One `docker inspect` record's distilled state — PURE. */
export interface DockerInspectInfo {
    name: string;
    running: boolean;
    paused: boolean;
    restarting: boolean;
    exitCode: number | null;
    startedAt: string;
    image: string;
}

/** Parse `docker inspect <ref>` output (a JSON array with one
 *  element) into the distilled info — null when unparseable. */
export function parseDockerInspect(text: string): DockerInspectInfo | null {
    try {
        const parsed = JSON.parse(text) as Array<Record<string, unknown>>;
        const first = parsed?.[0];
        if (typeof first !== "object" || first === null) return null;
        const state = (typeof first.State === "object" && first.State !== null ? first.State : {}) as Record<string, unknown>;
        const name = typeof first.Name === "string" ? first.Name.replace(/^\//, "") : "";
        return {
            name: name.slice(0, 128),
            running: state.Running === true,
            paused: state.Paused === true,
            restarting: state.Restarting === true,
            exitCode: typeof state.ExitCode === "number" ? state.ExitCode : null,
            startedAt: typeof state.StartedAt === "string" ? state.StartedAt.slice(0, 40) : "",
            image: typeof first.Image === "string" ? first.Image.slice(0, 200) : "",
        };
    } catch {
        return null;
    }
}

/** Clamp a log tail request into docker's sane range (1..500). */
export function clampLogTail(raw: unknown): number {
    const value = typeof raw === "number" ? Math.round(raw) : Number.NaN;
    if (!Number.isFinite(value)) return 100;
    return Math.min(Math.max(value, 1), 500);
}

/* ── The live resource stats (docker stats --no-stream) ──────────── */

/** One container's live resource sample (the panel's sparklines and
 *  the 80% alert chips render these). */
export interface DockerStatsRow {
    /** The container name docker reports. */
    name: string;
    /** CPUPerc — % of ALL host cores (may exceed 100 on multicore). */
    cpuPerc: number | null;
    /** MemPerc — % of the host's memory docker measured. */
    memPerc: number | null;
    /** The used memory in bytes ("used" side of MemUsage). */
    memUsageBytes: number | null;
    /** The memory LIMIT docker paired with the usage (the host's total
     *  when the container has none of its own). */
    memLimitBytes: number | null;
    /** NetIO as docker printed it ("1.2kB / 0B") — kept raw for the UI. */
    netIO: string;
    /** BlockIO as docker printed it. */
    blockIO: string;
    /** PIDs — the container's process count. */
    pids: number | null;
}

/** Parse one docker size string into bytes — "1.5GiB", "950MiB",
 *  "512B", "0B" (docker's binary units) and the decimal "kB/MB/GB/TB"
 *  shapes older daemons print; a bare number is bytes. null when the
 *  text is not a size at all. PURE. */
export function parseDockerSizeToBytes(text: string): number | null {
    const match = /^\s*([\d.]+)\s*([kKmMgGtTpP]?i?[bB]?)\s*$/.exec(text);
    if (!match) return null;
    const value = Number(match[1]);
    if (!Number.isFinite(value) || value < 0) return null;
    const unit = match[2].toLowerCase();
    // Binary prefixes (KiB=2^10 … PiB=2^50) and their decimal
    // lookalikes (kB=10^3 … PB=10^15) — docker uses the former; a
    // decimal "MB" from an old daemon is read as its exact 10^6.
    const binary: Record<string, number> = {"": 1, b: 1};
    const kib = 1024;
    binary.k = kib;
    binary.kib = kib;
    binary.m = kib * kib;
    binary.mib = kib * kib;
    binary.g = kib * kib * kib;
    binary.gib = kib * kib * kib;
    binary.t = kib * kib * kib * kib;
    binary.tib = kib * kib * kib * kib;
    binary.p = kib * kib * kib * kib * kib;
    binary.pib = kib * kib * kib * kib * kib;
    const decimal: Record<string, number> = {"": 1, b: 1, kb: 1e3, mb: 1e6, gb: 1e9, tb: 1e12, pb: 1e15};
    const multiplier = binary[unit] ?? decimal[unit] ?? null;
    if (multiplier === null) return null;
    const bytes = value * multiplier;
    return Number.isFinite(bytes) ? bytes : null;
}

/** Parse `docker stats --no-stream --format json` output — one JSON
 *  object per line ({"BlockIO":"…","CPUPerc":"0.13%",…}) — into rows;
 *  garbage lines are skipped, the result is capped at 200 rows. PURE. */
export function parseDockerStatsOutput(text: string): DockerStatsRow[] {
    const trimmed = text.trim();
    if (!trimmed) return [];
    const rows: DockerStatsRow[] = [];
    for (const line of trimmed.split("\n")) {
        const clean = line.trim();
        if (!clean.startsWith("{")) continue;
        try {
            const parsed = JSON.parse(clean) as unknown;
            if (typeof parsed !== "object" || parsed === null) continue;
            const r = parsed as Record<string, unknown>;
            const name = typeof r.Name === "string" ? r.Name : typeof r.Container === "string" ? r.Container : "";
            if (!name) continue;
            // "MemUsage" is "used / limit" — both sides parse as bytes.
            const memParts = typeof r.MemUsage === "string" ? r.MemUsage.split("/") : [];
            const memUsageBytes = memParts.length > 0 ? parseDockerSizeToBytes(memParts[0]) : null;
            const memLimitBytes = memParts.length > 1 ? parseDockerSizeToBytes(memParts[1]) : null;
            const cpuPerc = typeof r.CPUPerc === "string" ? Number.parseFloat(r.CPUPerc.replace("%", "")) : null;
            const memPerc = typeof r.MemPerc === "string" ? Number.parseFloat(r.MemPerc.replace("%", "")) : null;
            const pids = typeof r.PIDs === "string" || typeof r.PIDs === "number" ? Number(r.PIDs) : null;
            rows.push({
                name: name.slice(0, 128),
                cpuPerc: cpuPerc !== null && Number.isFinite(cpuPerc) ? cpuPerc : null,
                memPerc: memPerc !== null && Number.isFinite(memPerc) ? memPerc : null,
                memUsageBytes,
                memLimitBytes,
                netIO: typeof r.NetIO === "string" ? r.NetIO.slice(0, 64) : "",
                blockIO: typeof r.BlockIO === "string" ? r.BlockIO.slice(0, 64) : "",
                pids: pids !== null && Number.isFinite(pids) ? pids : null,
            });
        } catch {
            /* a malformed line — the next one is independent */
        }
        if (rows.length >= 200) break;
    }
    return rows;
}

/** The container-side limits a `docker inspect` carries (0 = unset). */
export interface DockerHostLimits {
    /** HostConfig.Memory — the configured memory cap in bytes (0 = the
     *  container has no explicit limit; docker's stats then measure
     *  against the host's memory). */
    memoryBytes: number;
    /** HostConfig.NanoCpus — the CPU cap in 10^-9 cores (2 = two
     *  cores; 0 = unset). */
    nanoCpus: number;
}

/** Read the HOST-CONFIG limits out of one `docker inspect` output (the
 *  JSON array shape the inspect action already produces) — null when
 *  unparseable. PURE (the existing parseDockerInspect distills the
 *  state block; this reads the resource caps the profiling feature
 *  exposes alongside the live stats). */
export function parseDockerHostLimits(text: string): DockerHostLimits | null {
    try {
        const parsed = JSON.parse(text) as Array<Record<string, unknown>>;
        const first = parsed?.[0];
        if (typeof first !== "object" || first === null) return null;
        const hostConfig = (typeof first.HostConfig === "object" && first.HostConfig !== null ? first.HostConfig : {}) as Record<string, unknown>;
        return {
            memoryBytes: typeof hostConfig.Memory === "number" && Number.isFinite(hostConfig.Memory) && hostConfig.Memory > 0 ? hostConfig.Memory : 0,
            nanoCpus: typeof hostConfig.NanoCpus === "number" && Number.isFinite(hostConfig.NanoCpus) && hostConfig.NanoCpus > 0 ? hostConfig.NanoCpus : 0,
        };
    } catch {
        return null;
    }
}

/* ── The 80% usage alert (the profiling feature's threshold) ─────── */

/** The alert threshold — usage crossing 80% of the applicable limit. */
export const DOCKER_ALERT_THRESHOLD_PCT = 80;

/** One live usage sample the alert rule evaluates. */
export interface DockerUsageSample {
    /** CPUPerc as docker stats reports it (% of all host cores). */
    cpuPerc: number | null;
    /** MemPerc (% of the host memory docker measured). */
    memPerc: number | null;
    /** The used memory in bytes. */
    memUsageBytes: number | null;
    /** The container's CONFIGURED memory cap (HostConfig.Memory;
     *  0/null = no explicit limit — MemPerc becomes the basis). */
    memLimitBytes: number | null;
}

/** One crossing-the-threshold alert — the panel renders it as a chip. */
export interface DockerUsageAlert {
    metric: "cpu" | "memory";
    /** The usage as a percentage of the applicable limit. */
    usagePerc: number;
    /** The human explanation of WHAT the 80% is measured against —
     *  the tooltip's honest basis. */
    basis: string;
}

/** Evaluate the 80% alert rule for one sample — the chip appears only
 *  when a metric CROSSES the threshold: memory against the container's
 *  configured limit when one is set, else against the MemPerc docker
 *  measured (of the host's memory); CPU against the CPUPerc docker
 *  measured (of all host cores). Both metrics can fire at once; an
 *  empty list means nothing crossed. PURE. */
export function evaluateDockerUsageAlert(sample: DockerUsageSample): DockerUsageAlert[] {
    const alerts: DockerUsageAlert[] = [];
    if (sample.memLimitBytes !== null && sample.memLimitBytes > 0 && sample.memUsageBytes !== null && sample.memUsageBytes >= 0) {
        const usagePerc = (sample.memUsageBytes / sample.memLimitBytes) * 100;
        if (usagePerc >= DOCKER_ALERT_THRESHOLD_PCT) {
            alerts.push({
                metric: "memory",
                usagePerc,
                basis: `${DOCKER_ALERT_THRESHOLD_PCT}% of the container's configured memory limit`,
            });
        }
    } else if (sample.memPerc !== null && sample.memPerc >= 0 && sample.memPerc >= DOCKER_ALERT_THRESHOLD_PCT) {
        alerts.push({
            metric: "memory",
            usagePerc: sample.memPerc,
            basis: `${DOCKER_ALERT_THRESHOLD_PCT}% of the host memory docker reports (this container has no explicit limit)`,
        });
    }
    if (sample.cpuPerc !== null && sample.cpuPerc >= DOCKER_ALERT_THRESHOLD_PCT) {
        alerts.push({
            metric: "cpu",
            usagePerc: sample.cpuPerc,
            basis: `${DOCKER_ALERT_THRESHOLD_PCT}% of all host CPU cores docker measures`,
        });
    }
    return alerts;
}
