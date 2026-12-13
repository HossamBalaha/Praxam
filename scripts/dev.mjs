#!/usr/bin/env bun
/**
 * Praxam — the dev-server launcher.
 *
 * The app-wide port rule: the DEFAULT port is 3333; when it is busy,
 * the next port wins by INCREMENTING +1 until one is free (3334,
 * 3335, …). `next dev -p 3333` does NOT do this by itself — an
 * explicit `-p` flag makes Next fail hard with EADDRINUSE (auto-
 * incrementing only happens for the built-in default port 3000, which
 * we do not use). So the dev script goes through THIS launcher: it
 * probes 3333 (and each next port) with a throwaway net server, then
 * boots `next dev -p <free port>` with the result.
 *
 * The chosen port is printed ("[dev] port 3333 is busy — using 3334
 * (+1).") so the shift is never a surprise, and the IDE's footer port
 * chip shows the actual port in the UI. An explicit `--port N` /
 * `PRAXAM_DEV_PORT` pin skips the search entirely.
 *
 * Usage:
 *   bun run dev                  # 3333, then +1 while busy
 *   bun run dev -- --port 4321   # pin a port (no probing)
 */
import {spawn} from "node:child_process";
import net from "node:net";

const DEFAULT_PORT = 3333;

const argv = process.argv.slice(2);
const portArgIdx = argv.indexOf("--port");
const portArg =
    portArgIdx >= 0 ? Number(argv[portArgIdx + 1]) : NaN;
const pinned =
    (Number.isFinite(portArg) && portArg > 0 && portArg < 65536 && portArg) ||
    (Number(process.env.PRAXAM_DEV_PORT) || NaN);

/** True when nothing is listening on the port (probe binds + releases). */
function isFree(port) {
    return new Promise((resolve) => {
        const probe = net
            .createServer()
            .once("error", () => resolve(false))
            .once("listening", () => probe.close(() => resolve(true)))
            .listen(port, "127.0.0.1");
    });
}

/** 3333, then +1 until a port is free (capped at 100 attempts). */
async function findPort() {
    for (let candidate = DEFAULT_PORT; candidate < DEFAULT_PORT + 100; candidate++) {
        if (await isFree(candidate)) return candidate;
    }
    return DEFAULT_PORT; // let next dev surface the EADDRINUSE itself
}

const port = Number.isFinite(pinned) ? pinned : await findPort();
if (!Number.isFinite(pinned) && port !== DEFAULT_PORT) {
    console.log(
        `[dev] port ${DEFAULT_PORT} is busy — using ${port} (+${port - DEFAULT_PORT}) instead.`
    );
}

const child = spawn("bunx", ["next", "dev", "-p", String(port)], {
    stdio: "inherit",
    env: process.env,
});
// #70 — a spawn failure (ENOENT: bunx missing from PATH) surfaces as an
// async "error" event, not a sync throw and not an "exit" code; without
// a listener it is silent and this launcher just hangs doing nothing.
child.on("error", (err) => {
    console.error(`[dev] failed to start the dev server: ${err.message}`);
    process.exit(1);
});
child.on("exit", (code) => process.exit(code ?? 0));
