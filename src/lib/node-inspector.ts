/**
 * node-inspector — the pure helpers behind the experimental "Debug With
 * Node" launcher (/api/debug/node + the NodeDebugDialog).
 *
 * `node --inspect-brk=0 <file>` prints its inspector banner to STDERR:
 *
 *   Debugger listening on ws://127.0.0.1:9229/46dab7c8-a5c4-4bd0-…
 *   For help, see: https://nodejs.org/en/docs/inspector
 *
 * The route captures stderr and waits (≤5 s) for the WebSocket URL;
 * parseInspectorWsUrl is the pure extractor so the vitest suite can
 * pin the grammar without spawning node.
 *
 * Zero React / DOM / node imports (see __tests__/node-inspector.test.ts).
 */

/**
 * Extract the inspector WebSocket URL from a chunk of `node
 * --inspect[-brk]` stderr. Returns the first well-formed ws:// URL
 * found (host:port + uuid path), or null when the banner hasn't
 * arrived yet / the text carries no WebSocket endpoint.
 */
export function parseInspectorWsUrl(text: string): string | null {
    if (typeof text !== "string" || text.length === 0) return null;
    // ws://host:port/uuid — host may be an IPv4 literal, "localhost" or
    // a bracketed IPv6 literal; the path is node's random inspector id.
    const m = /ws:\/\/(?:\[[0-9a-fA-F:.]+\]|[0-9A-Za-z_.-]+):(\d+)\/[^\s"'<>\\]+/.exec(text);
    if (!m) return null;
    const url = m[0];
    // Sanity: the port must parse and the whole URL must survive a URL
    // round-trip with the ws: scheme (rejects debris glued to a match).
    const port = parseInt(m[1], 10);
    if (!Number.isInteger(port) || port <= 0 || port > 65535) return null;
    try {
        const parsed = new URL(url);
        return parsed.protocol === "ws:" ? url : null;
    } catch {
        return null;
    }
}

/**
 * True for the file names the Node launcher accepts (.js / .mjs /
 * .cjs). The route's guard — a .jsx file needs a transpiler and is
 * refused with an explicit error instead of a confusing node crash.
 */
export function isNodeDebuggableFileName(name: string): boolean {
    return /\.(js|mjs|cjs)$/i.test(name);
}
