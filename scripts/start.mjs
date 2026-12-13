#!/usr/bin/env bun
/**
 * Praxam — the production-server launcher (the standalone twin of
 * scripts/dev.mjs).
 *
 * The app-wide port rule: the DEFAULT port is 3333; when busy, the next
 * port wins by INCREMENTING +1 until one is free (3334, 3335, …). The
 * dev path (scripts/dev.mjs), the desktop launcher (scripts/desktop.mjs)
 * and the Electron build all honor it — but the STANDALONE server
 * (`.next/standalone/server.js`) reads `process.env.PORT` and defaults
 * to **3000** when it is unset, so a plain
 * `NODE_ENV=production bun .next/standalone/server.js` (the old
 * `bun run start`) served on http://localhost:3000 while every doc,
 * the footer's port chip and the collaboration invite flow promised
 * 3333 ("the docs say 3333 but it runs on 3000"). This launcher closes
 * that gap: it probes 3333 (and each next port) with a throwaway net
 * server first, then boots the standalone server with the PORT env var
 * pinned to the result — the SAME contract as `bun run dev`.
 *
 * An explicit `--port N` argument or a pre-set PORT environment
 * variable pins the port (no probing), which keeps the pinned paths
 * working unchanged: the Playwright prod server (`PORT=3333 bun run
 * start`), the collab relay verifier (`PORT=3999 …`) and Docker
 * deployments (the Dockerfile sets ENV PORT=3333).
 *
 * Usage:
 *   bun run start                 # 3333, then +1 while busy
 *   bun run start -- --port 4321  # pin a port (no probing)
 *   PORT=3333 bun run start       # the PORT env also pins
 */
import {spawn} from "node:child_process";
import net from "node:net";
import {existsSync} from "node:fs";
import {join} from "node:path";
import {fileURLToPath} from "node:url";

const DEFAULT_PORT = 3333;

const argv = process.argv.slice(2);
const portArgIdx = argv.indexOf("--port");
const portArg =
    portArgIdx >= 0 ? Number(argv[portArgIdx + 1]) : NaN;
const pinned =
    (Number.isFinite(portArg) && portArg > 0 && portArg < 65536 && portArg) ||
    (Number(process.env.PORT) || NaN);

const root = fileURLToPath(new URL("..", import.meta.url));
const serverEntry = join(root, ".next", "standalone", "server.js");

if (!existsSync(serverEntry)) {
    console.error(
        "[start] .next/standalone/server.js not found — run `bun run build` first."
    );
    process.exit(1);
}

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
    return DEFAULT_PORT; // let the server surface the EADDRINUSE itself
}

const port = Number.isFinite(pinned) ? pinned : await findPort();
if (!Number.isFinite(pinned) && port !== DEFAULT_PORT) {
    console.log(
        `[start] port ${DEFAULT_PORT} is busy — using ${port} (+${port - DEFAULT_PORT}) instead.`
    );
}

const child = spawn("bun", [serverEntry], {
    stdio: "inherit",
    env: {
        ...process.env,
        NODE_ENV: "production",
        PORT: String(port),
    },
});
// #70 — a spawn failure (ENOENT: bun missing from PATH) surfaces as an
// async "error" event, not a sync throw and not an "exit" code; without
// a listener it is silent and this launcher just hangs doing nothing.
child.on("error", (err) => {
    console.error(`[start] failed to start the standalone server: ${err.message}`);
    process.exit(1);
});
child.on("exit", (code) => process.exit(code ?? 0));
