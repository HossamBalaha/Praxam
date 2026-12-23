"use client";

/**
 * ComposeGraphTool — Reference category. Paste a docker-compose.yml
 * and read it as a dependency list: one card per service with the
 * image or build stanza, ports / volumes / networks chips, and the
 * depends_on edges rendered as indented child rows. The YAML
 * parsing lives in @/lib/compose-graph — this file only renders.
 * Pure HTML/CSS cards, no canvas, fully offline.
 */

import * as React from "react";
import {Button} from "@/components/ui/button";
import {Textarea} from "@/components/ui/textarea";
import {type ComposeGraph, type ComposeService, ParseComposeFile} from "@/lib/compose-graph";

/** A realistic three-service compose sample so the tool demos itself. */
const SAMPLE_COMPOSE = [
  "services:",
  "  web:",
  "    image: nginx:1.27",
  "    ports:",
  "      - \"8080:80\"",
  "    depends_on:",
  "      - api",
  "    networks:",
  "      - frontend",
  "    volumes:",
  "      - site:/usr/share/nginx/html",
  "  api:",
  "    build:",
  "      context: ./api",
  "    ports:",
  "      - \"3000:3000\"",
  "    depends_on:",
  "      - db",
  "    networks:",
  "      - frontend",
  "      - backend",
  "    environment:",
  "      - DATABASE_URL=postgres://db:5432/app",
  "  db:",
  "    image: postgres:16",
  "    networks:",
  "      - backend",
  "    volumes:",
  "      - pgdata:/var/lib/postgresql/data",
  "networks:",
  "  frontend:",
  "  backend:",
  "volumes:",
  "  pgdata:",
].join("\n");

/** Normalize anything array-like of strings (defensive against the
 *  parser returning undefined for services with no stanza). */
function asStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.map((item) => String(item));
}

/** Render a build stanza that may be a plain string or an object
 *  with a context field. */
function buildSummary(build: unknown): string {
  if (!build) return "";
  if (typeof build === "string") return build;
  if (typeof build === "object" && build !== null && "context" in build) {
    const context = (build as {context?: unknown}).context;
    if (typeof context === "string") return context;
  }
  return "";
}

/** Render the environment stanza — list form or mapping form. */
function envEntries(environment: unknown): string[] {
  if (!Array.isArray(environment)) {
    if (environment && typeof environment === "object") {
      return Object.entries(environment as Record<string, unknown>).map(([key, value]) => `${key}=${String(value)}`);
    }
    return [];
  }
  return environment.map((entry) => String(entry));
}

/** n + pluralized word — used by the counts row. */
function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** A tiny chip row — renders nothing when the list is empty. */
function ChipRow({label, values, mono = true}: {label: string; values: string[]; mono?: boolean}) {
  if (values.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-1.5">
      <span className="text-[10px] uppercase text-muted-foreground">{label}</span>
      {values.map((value, i) => (
        <code key={`${value}-${i}`} className={mono ? "rounded bg-muted px-1.5 py-0.5 font-mono text-[11px]" : "rounded bg-muted px-1.5 py-0.5 text-[11px]"}>
          {value}
        </code>
      ))}
    </div>
  );
}

/** One service card — name, image/build, chips, depends_on child rows. */
function ServiceCard({service, known}: {service: ComposeService; known: Set<string>}) {
  const ports = asStringArray(service.ports);
  const volumes = asStringArray(service.volumes);
  const networks = asStringArray(service.networks);
  const environment = envEntries(service.environment);
  const dependsOn = asStringArray(service.dependsOn);
  const build = buildSummary(service.build);
  const source = service.image ? `image ${service.image}` : build ? `build ${build}` : "no image or build stanza";
  return (
    <div className="space-y-2 rounded-md border p-3">
      <div className="flex flex-wrap items-baseline gap-2">
        <code className="font-mono text-xs font-semibold">{service.name}</code>
        <span className="text-[11px] text-muted-foreground">{source}</span>
      </div>
      <ChipRow label="ports" values={ports} />
      {dependsOn.length > 0 && (
        <div className="space-y-1">
          <span className="text-[10px] uppercase text-muted-foreground">depends on →</span>
          <div className="ml-3 space-y-1 border-l pl-3">
            {dependsOn.map((dep, i) => (
              <div key={`${dep}-${i}`} className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <code className={known.has(dep) ? "font-mono underline" : "font-mono"}>{dep}</code>
                {known.has(dep) ? (
                  <span className="rounded bg-emerald-500/15 px-1 text-[10px] text-emerald-600 dark:text-emerald-400">service</span>
                ) : (
                  <span className="rounded bg-amber-500/15 px-1 text-[10px] text-amber-600 dark:text-amber-400">unknown</span>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
      <ChipRow label="volumes" values={volumes} />
      <ChipRow label="networks" values={networks} />
      <ChipRow label="environment" values={environment} mono={false} />
    </div>
  );
}

export function ComposeGraphTool() {
  const [source, setSource] = React.useState(SAMPLE_COMPOSE);
  const [graph, setGraph] = React.useState<ComposeGraph>(() => {
    try {
      return ParseComposeFile(SAMPLE_COMPOSE);
    } catch {
      return {services: [], networks: [], volumes: [], issues: []};
    }
  });

  const visualize = () => {
    try {
      setGraph(ParseComposeFile(source));
    } catch {
      setGraph({services: [], networks: [], volumes: [], issues: []});
    }
  };

  const known = React.useMemo(() => new Set(graph.services.map((service) => String(service.name))), [graph]);

  return (
    <div className="space-y-3 py-1">
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Visualize a docker-compose.yml as a dependency list — every service becomes a card with its image or build, its port / volume / network chips, and its depends_on edges. Parsed offline, nothing is pulled or run.
      </p>
      <Textarea
        value={source}
        onChange={(e) => setSource(e.target.value)}
        wrap="off"
        placeholder="Paste a docker-compose.yml…"
        className="min-h-[150px] w-full rounded-md border bg-muted/30 p-2 font-mono text-xs focus-visible:ring-1"
        aria-label="docker-compose.yml source"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">
          {plural(graph.services.length, "service")} · {plural(graph.networks.length, "network")} · {plural(graph.volumes.length, "volume")}
        </span>
        <Button size="sm" className="h-7 text-xs" onClick={visualize}>
          Visualize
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
      {graph.services.length === 0 ? (
        <p className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-600 dark:text-emerald-400">
          no services found in this compose source — paste a file with a services: block and press Visualize
        </p>
      ) : (
        <div className="space-y-2">
          {graph.services.map((service) => (
            <ServiceCard key={service.name} service={service} known={known} />
          ))}
        </div>
      )}
    </div>
  );
}
