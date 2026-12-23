/**
 * Unit tests for the compose graph parser: a realistic three-service file, unknown depends_on targets, duplicate services with a missing image/build pair and the empty "services: {}" form.
 */
import {describe, expect, it} from "vitest";
import {ParseComposeFile} from "@/lib/compose-graph";

describe("the compose graph parser", () => {
  it("parses a realistic three-service compose file with its top-level blocks", () => {
    const source = [
      "services:",
      "  web:",
      "    image: nginx:1.25",
      "    ports:",
      "      - \"8080:80\"",
      "      - \"443:443\"",
      "    depends_on:",
      "      - api",
      "      - db",
      "    networks:",
      "      - frontend",
      "  api:",
      "    build:",
      "      context: ./api",
      "      dockerfile: Dockerfile.api",
      "    volumes:",
      "      - ./api:/srv/app",
      "    environment:",
      "      - API_KEY=dev-only",
      "    networks:",
      "      - backend",
      "  db:",
      "    image: postgres:16",
      "    environment:",
      "      POSTGRES_PASSWORD: \"praxam-dev\"",
      "    volumes:",
      "      - dbdata:/var/lib/postgresql/data",
      "    networks:",
      "      - backend",
      "",
      "volumes:",
      "  dbdata:",
      "",
      "networks:",
      "  frontend:",
      "  backend:",
    ].join("\n");
    const graph = ParseComposeFile(source);
    expect(graph.services).toHaveLength(3);
    const web = graph.services.find((service) => service.name === "web")!;
    expect(web.image).toBe("nginx:1.25");
    expect(web.ports).toEqual(["8080:80", "443:443"]);
    expect(web.dependsOn).toEqual(["api", "db"]);
    expect(web.networks).toEqual(["frontend"]);
    const api = graph.services.find((service) => service.name === "api")!;
    expect(api.image).toBeNull();
    expect(api.build).toBe("./api");
    expect(api.volumes).toEqual(["./api:/srv/app"]);
    expect(api.environment).toEqual(["API_KEY=dev-only"]);
    const db = graph.services.find((service) => service.name === "db")!;
    expect(db.environment).toEqual(["POSTGRES_PASSWORD=praxam-dev"]);
    expect(db.volumes).toEqual(["dbdata:/var/lib/postgresql/data"]);
    expect(graph.volumes).toEqual(["dbdata"]);
    expect(graph.networks).toEqual(["frontend", "backend"]);
    expect(graph.issues).toEqual([]);
  });

  it("flags a depends_on entry that names an unknown service", () => {
    const source = [
      "services:",
      "  web:",
      "    image: nginx:1.25",
      "    depends_on:",
      "      - ghost",
    ].join("\n");
    const graph = ParseComposeFile(source);
    expect(graph.services).toHaveLength(1);
    expect(graph.issues).toEqual(["service web depends on unknown service ghost"]);
  });

  it("flags duplicate service names and a service with neither image nor build", () => {
    const source = [
      "services:",
      "  web:",
      "    image: nginx:1.25",
      "    depends_on:",
      "      - ghost",
      "  worker:",
      "    command: sleep infinity",
      "    depends_on:",
      "      web:",
      "        condition: service_healthy",
      "  web:",
      "    build: ./web",
    ].join("\n");
    const graph = ParseComposeFile(source);
    expect(graph.services.map((service) => service.name)).toEqual(["web", "worker"]);
    expect(graph.issues).toContain("service web depends on unknown service ghost");
    expect(graph.issues).toContain("service worker has no image and no build");
    expect(graph.issues).toContain("duplicate service name: web");
    const worker = graph.services.find((service) => service.name === "worker")!;
    expect(worker.dependsOn).toEqual(["web"]);
  });

  it("parses the minimal empty \"services: {}\" document", () => {
    const graph = ParseComposeFile("services: {}");
    expect(graph.services).toEqual([]);
    expect(graph.networks).toEqual([]);
    expect(graph.volumes).toEqual([]);
    expect(graph.issues).toEqual([]);
  });
});
