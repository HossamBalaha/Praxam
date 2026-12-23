/**
 * ssh-remote.test.ts — the SSH workbench's pure logic
 * (lib/ssh-remote.ts): the argv assembly (BatchMode, connect timeout,
 * identity file, user@host), the validators (host / user / port /
 * paths), the config normalizer, and the 1 MB output cap.
 */
import {describe, expect, it} from "vitest";
import {
    buildScpArgs,
    buildSshBaseArgs,
    buildSshCommandArgs,
    capSshOutput,
    normalizeSshConfig,
    SSH_OUTPUT_CAP_BYTES,
    validateSshHost,
    validateSshPath,
    validateSshPort,
    validateSshUser,
} from "@/lib/ssh-remote";

const config = {host: "server.example.com", port: 2222, user: "deploy", keyPath: "~/.ssh/id_ed25519"};

describe("validators", () => {
    it("accepts clean hosts and refuses hostile ones", () => {
        expect(validateSshHost("server.example.com")).toBe("server.example.com");
        expect(validateSshHost("203.0.113.10")).toBe("203.0.113.10");
        expect(validateSshHost("host; rm -rf /")).toBeNull();
        expect(validateSshHost("has space")).toBeNull();
        expect(validateSshHost("")).toBeNull();
        expect(validateSshHost(42)).toBeNull();
    });

    it("accepts POSIX users and ports in range", () => {
        expect(validateSshUser("deploy")).toBe("deploy");
        expect(validateSshUser("root")).toBe("root");
        expect(validateSshUser("bad user")).toBeNull();
        expect(validateSshUser(";inject")).toBeNull();
        expect(validateSshPort(22)).toBe(22);
        expect(validateSshPort(65535)).toBe(65535);
        expect(validateSshPort(0)).toBeNull();
        expect(validateSshPort(70000)).toBeNull();
        expect(validateSshPort("22")).toBeNull();
    });

    it("accepts absolute or ~/-relative paths without spaces or shell characters", () => {
        expect(validateSshPath("/srv/app/data.csv")).toBe("/srv/app/data.csv");
        expect(validateSshPath("~/uploads/")).toBe("~/uploads/");
        expect(validateSshPath("relative/path")).toBeNull();
        expect(validateSshPath("/has space")).toBeNull();
        expect(validateSshPath("/bad$(cmd)")).toBeNull();
        expect(validateSshPath("")).toBeNull();
    });
});

describe("normalizeSshConfig", () => {
    it("normalizes a full config and defaults the port to 22", () => {
        expect(normalizeSshConfig({host: "EXAMPLE.com", user: "deploy", port: 2222, keyPath: "~/.ssh/k"}))
            .toEqual({host: "example.com", user: "deploy", port: 2222, keyPath: "~/.ssh/k"});
        expect(normalizeSshConfig({host: "example.com", user: "deploy"}))
            .toEqual({host: "example.com", user: "deploy", port: 22, keyPath: ""});
    });

    it("refuses invalid configs (no spawn ever happens)", () => {
        expect(normalizeSshConfig({host: "", user: "deploy"})).toBeNull();
        expect(normalizeSshConfig({host: "example.com", user: "bad user"})).toBeNull();
        expect(normalizeSshConfig({host: "example.com", user: "deploy", keyPath: "/has space"})).toBeNull();
        expect(normalizeSshConfig("junk")).toBeNull();
    });
});

describe("argv assembly", () => {
    it("builds the BatchMode + ConnectTimeout base with the identity file", () => {
        const args = buildSshBaseArgs(config);
        expect(args).toEqual([
            "-p", "2222",
            "-o", "BatchMode=yes",
            "-o", "ConnectTimeout=5",
            "-o", "StrictHostKeyChecking=accept-new",
            "-i", "~/.ssh/id_ed25519",
            "deploy@server.example.com",
        ]);
    });

    it("omits -i when no key path is configured (agent auth)", () => {
        const args = buildSshBaseArgs({host: "h.io", port: 22, user: "u", keyPath: ""});
        expect(args.includes("-i")).toBe(false);
        expect(args[args.length - 1]).toBe("u@h.io");
    });

    it("appends the remote command for ssh, and the pair for scp", () => {
        expect(buildSshCommandArgs(config, "uptime")).toEqual([
            "-p", "2222", "-o", "BatchMode=yes", "-o", "ConnectTimeout=5",
            "-o", "StrictHostKeyChecking=accept-new", "-i", "~/.ssh/id_ed25519",
            "deploy@server.example.com", "uptime",
        ]);
        const scp = buildScpArgs({host: "h.io", port: 22, user: "u", keyPath: ""}, "/local/a.py", "~/a.py");
        expect(scp).toEqual([
            "-P", "22", "-o", "BatchMode=yes", "-o", "ConnectTimeout=5",
            "-o", "StrictHostKeyChecking=accept-new",
            "/local/a.py", "u@h.io:~/a.py",
        ]);
        // scp uses -P (capital), ssh -p — the classic footgun, covered.
        expect(scp[0]).toBe("-P");
    });
});

describe("capSshOutput — the 1 MB ceiling", () => {
    it("passes through output under the cap untouched", () => {
        expect(capSshOutput("hello ", "world")).toEqual({text: "hello world", capped: false});
    });

    it("truncates at the cap with the honest marker", () => {
        const big = "x".repeat(SSH_OUTPUT_CAP_BYTES - 10);
        const result = capSshOutput(big, "0123456789ABCDEF");
        expect(result.capped).toBe(true);
        expect(result.text.length).toBe(SSH_OUTPUT_CAP_BYTES + "\n[praxam] output capped at 1 MB.".length);
        expect(result.text.endsWith("[praxam] output capped at 1 MB.")).toBe(true);
    });
});
