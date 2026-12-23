"use client";

/**
 * VulnScanTool — Security category. An offline dependency
 * vulnerability scan: pick the manifest kind (package.json or
 * requirements.txt), paste it, and every match against the curated
 * offline advisory table renders as a row — severity badge, the
 * declared version, the fixed-in line, the summary and the
 * reference (as plain text — toolbox tools stay offline, no
 * anchors). The matching table lives in @/lib/dep-vuln-scan —
 * this file only renders. No network calls anywhere.
 */

import * as React from "react";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Label} from "@/components/ui/label";
import {Textarea} from "@/components/ui/textarea";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {type VulnHit, ScanManifestForVulns} from "@/lib/dep-vuln-scan";

type ManifestKind = "package.json" | "requirements.txt";

/** A small sample per manifest kind so the tool demos itself. */
const SAMPLE_MANIFESTS: Record<ManifestKind, string> = {
  "package.json": [
    "{",
    "  \"name\": \"legacy-app\",",
    "  \"version\": \"1.4.2\",",
    "  \"dependencies\": {",
    "    \"lodash\": \"^4.17.15\",",
    "    \"express\": \"^4.17.1\",",
    "    \"minimist\": \"1.2.0\"",
    "  }",
    "}",
  ].join("\n"),
  "requirements.txt": [
    "requests==2.19.1",
    "django==1.11.29",
    "flask==0.12.2",
    "pyyaml==3.13",
  ].join("\n"),
};

/** Severity badge — critical red, high orange, medium amber. */
const SEVERITY_BADGE: Record<string, string> = {
  critical: "bg-red-500 text-white",
  high: "bg-orange-500 text-white",
  medium: "bg-amber-500 text-white",
  low: "bg-slate-500 text-white",
};

function severityBadgeClass(severity: string): string {
  return SEVERITY_BADGE[severity] ?? "bg-muted text-foreground";
}

function safeScan(kind: ManifestKind, text: string): VulnHit[] {
  try {
    return ScanManifestForVulns({kind, text});
  } catch {
    return [];
  }
}

export function VulnScanTool() {
  const [kind, setKind] = React.useState<ManifestKind>("package.json");
  const [text, setText] = React.useState(SAMPLE_MANIFESTS["package.json"]);
  const [hits, setHits] = React.useState<VulnHit[]>(() => safeScan("package.json", SAMPLE_MANIFESTS["package.json"]));

  const changeKind = (value: string) => {
    const next = value as ManifestKind;
    setKind(next);
    setText(SAMPLE_MANIFESTS[next]);
    setHits(safeScan(next, SAMPLE_MANIFESTS[next]));
  };

  const scan = () => {
    setHits(safeScan(kind, text));
  };

  return (
    <div className="space-y-3 py-1">
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Check a dependency manifest against the offline advisory table — npm and pip manifests are both understood, and every match shows the severity, the fixed-in version and the summary. Nothing leaves this tab.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor="vuln-scan-kind" className="text-xs text-muted-foreground">Manifest kind</Label>
        <Select value={kind} onValueChange={changeKind}>
          <SelectTrigger id="vuln-scan-kind" size="sm" className="h-7 w-44 font-mono text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="package.json">package.json</SelectItem>
            <SelectItem value="requirements.txt">requirements.txt</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <Textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        wrap="off"
        placeholder="Paste the manifest to scan…"
        className="min-h-[130px] w-full rounded-md border bg-muted/30 p-2 font-mono text-xs focus-visible:ring-1"
        aria-label="Dependency manifest to scan"
      />
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">
          {hits.length} advisory{hits.length === 1 ? "" : " match"}{hits.length === 1 ? "" : "es"} found
        </span>
        <Button size="sm" className="h-7 text-xs" onClick={scan}>
          Scan
        </Button>
      </div>
      {hits.length === 0 ? (
        <p className="rounded-md border border-emerald-500/40 bg-emerald-500/10 px-3 py-2 text-xs text-emerald-600 dark:text-emerald-400">
          no known advisories in the offline table match this manifest
        </p>
      ) : (
        <div className="max-h-96 space-y-2 overflow-y-auto">
          {hits.map((hit, i) => (
            <div key={`${hit.name}-${i}`} className="space-y-1.5 rounded-md border p-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge className={severityBadgeClass(String(hit.advisory.severity))}>{String(hit.advisory.severity)}</Badge>
                <code className="font-mono text-xs font-semibold">{hit.name} {hit.declaredVersion}</code>
                <span className="text-[11px] text-emerald-600 dark:text-emerald-400">→ fixed in {hit.advisory.fixedIn}</span>
                <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] uppercase text-muted-foreground">{hit.ecosystem}</span>
              </div>
              <p className="text-xs leading-relaxed">{hit.advisory.summary}</p>
              <p className="break-all font-mono text-[11px] text-muted-foreground">{hit.advisory.reference}</p>
              <p className="font-mono text-[11px] text-muted-foreground">vulnerable range: {hit.advisory.vulnerableRange}</p>
            </div>
          ))}
        </div>
      )}
      <p className="text-[10px] leading-relaxed text-muted-foreground">
        Offline advisory table — a tiny curated set, not a live CVE feed. Run a real audit for the full picture.
      </p>
    </div>
  );
}
