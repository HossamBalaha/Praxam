"use client";

/**
 * CliBuilderTool — Reference category. Builds shell commands
 * interactively for curl, tar and ffmpeg: every parameter row shows
 * the flag it drives, a one-line explanation, and the matching
 * control (checkbox toggles, selects for enums, inputs for text,
 * repeatable rows for multi-value flags). The live preview quotes
 * values that contain spaces, escapes embedded double quotes, and
 * never wraps mid-token. All offline, purely deterministic.
 */

import * as React from "react";
import {Button} from "@/components/ui/button";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {useToast} from "@/hooks/use-toast";
import {Plus, X} from "lucide-react";

/* ─── the three tools and their state ──────────────────────────── */

type ToolKind = "curl" | "tar" | "ffmpeg";

interface CurlState {
  method: string;
  url: string;
  headers: string[];
  data: string;
  output: string;
  insecure: boolean;
  verbose: boolean;
  follow: boolean;
}

interface TarState {
  operation: "create" | "extract" | "list";
  file: string;
  verbose: boolean;
  compress: "none" | "gzip" | "bzip2" | "xz";
  includes: string[];
  excludes: string[];
}

interface FfmpegState {
  input: string;
  output: string;
  videoCodec: "copy" | "h264" | "libx264" | "vp9";
  audioCodec: "copy" | "aac" | "mp3" | "opus";
  bitrate: string;
  scaleW: string;
  scaleH: string;
  overwrite: boolean;
}

const CURL_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE", "HEAD"];

const initialCurl: CurlState = {method: "POST", url: "https://api.example.com/v1/users", headers: ["Content-Type: application/json"], data: "{\"name\": \"ada\", \"role\": \"admin\"}", output: "", insecure: false, verbose: false, follow: true};

const initialTar: TarState = {operation: "create", file: "backup.tar.gz", verbose: true, compress: "gzip", includes: ["src/", "docs/"], excludes: ["*.tmp"]};

const initialFfmpeg: FfmpegState = {input: "clip.mov", output: "clip.webm", videoCodec: "vp9", audioCodec: "opus", bitrate: "", scaleW: "", scaleH: "", overwrite: true};

/* ─── quoting and command assembly ────────────────────────────── */

/** Wrap values containing spaces in double quotes and escape any
 *  embedded double quote with a backslash. */
function quoteValue(value: string): string {
  if (/[\s"]/.test(value)) {
    return `"${value.replace(/"/g, '\\"')}"`;
  }
  return value;
}

function buildCurlCommand(s: CurlState): string {
  const parts = ["curl"];
  if (s.method.trim()) parts.push("-X", s.method.trim());
  for (const header of s.headers) {
    if (header.trim()) parts.push("-H", quoteValue(header.trim()));
  }
  if (s.data.trim()) parts.push("-d", quoteValue(s.data.trim()));
  if (s.output.trim()) parts.push("-o", quoteValue(s.output.trim()));
  if (s.insecure) parts.push("-k");
  if (s.verbose) parts.push("-v");
  if (s.follow) parts.push("-L");
  if (s.url.trim()) parts.push(quoteValue(s.url.trim()));
  return parts.join(" ");
}

function buildTarCommand(s: TarState): string {
  const parts = ["tar"];
  parts.push(s.operation === "create" ? "-c" : s.operation === "extract" ? "-x" : "-t");
  if (s.compress !== "none") parts.push(s.compress === "gzip" ? "-z" : s.compress === "bzip2" ? "-j" : "-J");
  if (s.verbose) parts.push("-v");
  if (s.file.trim()) parts.push("-f", quoteValue(s.file.trim()));
  for (const pattern of s.excludes) {
    if (pattern.trim()) parts.push("--exclude", quoteValue(pattern.trim()));
  }
  for (const item of s.includes) {
    if (item.trim()) parts.push(quoteValue(item.trim()));
  }
  return parts.join(" ");
}

function buildFfmpegCommand(s: FfmpegState): string {
  const parts = ["ffmpeg"];
  if (s.overwrite) parts.push("-y");
  if (s.input.trim()) parts.push("-i", quoteValue(s.input.trim()));
  if (s.videoCodec) parts.push("-c:v", s.videoCodec);
  if (s.audioCodec) parts.push("-c:a", s.audioCodec);
  if (s.bitrate.trim()) parts.push("-b:v", s.bitrate.trim());
  if (s.scaleW.trim() && s.scaleH.trim()) parts.push("-vf", quoteValue(`scale=${s.scaleW.trim()}:${s.scaleH.trim()}`));
  if (s.output.trim()) parts.push(quoteValue(s.output.trim()));
  return parts.join(" ");
}

/* ─── the parameter row components ─────────────────────────────── */

interface RowProps {
  label: string;
  hint: string;
}

/** A text parameter row — label, explanation, free-text input. */
function TextRow({label, hint, value, placeholder, onChange}: RowProps & {value: string; placeholder?: string; onChange: (value: string) => void}) {
  return (
    <div className="space-y-1.5 rounded-md border p-3">
      <Label className="text-xs">{label}</Label>
      <p className="text-[11px] leading-relaxed text-muted-foreground">{hint}</p>
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} className="h-8 font-mono text-xs" aria-label={label} />
    </div>
  );
}

/** A toggle parameter row — checkbox bound to a boolean flag. */
function ToggleRow({label, hint, checked, onChange}: RowProps & {checked: boolean; onChange: (checked: boolean) => void}) {
  return (
    <label className="flex cursor-pointer items-start justify-between gap-3 rounded-md border p-3">
      <span className="space-y-1">
        <span className="block text-xs font-medium">{label}</span>
        <span className="block text-[11px] leading-relaxed text-muted-foreground">{hint}</span>
      </span>
      <input type="checkbox" className="mt-0.5 size-4 shrink-0" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-label={label} />
    </label>
  );
}

/** An enum parameter row — a Select bound to a fixed option list. */
function SelectRow({label, hint, value, options, onChange}: RowProps & {value: string; options: string[]; onChange: (value: string) => void}) {
  return (
    <div className="space-y-1.5 rounded-md border p-3">
      <Label className="text-xs">{label}</Label>
      <p className="text-[11px] leading-relaxed text-muted-foreground">{hint}</p>
      <Select value={value} onValueChange={onChange}>
        <SelectTrigger size="sm" className="h-7 w-full font-mono text-xs" aria-label={label}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option} value={option}>
              {option}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** A repeatable multi-value row — add and remove value rows freely. */
function MultiRow({label, hint, values, placeholder, onChange}: RowProps & {values: string[]; placeholder?: string; onChange: (values: string[]) => void}) {
  return (
    <div className="space-y-1.5 rounded-md border p-3">
      <div className="flex items-center justify-between gap-2">
        <Label className="text-xs">{label}</Label>
        <Button variant="outline" size="sm" className="h-7 gap-1 text-xs" onClick={() => onChange([...values, ""])}>
          <Plus className="size-3" />
          Add
        </Button>
      </div>
      <p className="text-[11px] leading-relaxed text-muted-foreground">{hint}</p>
      <div className="space-y-1.5">
        {values.map((value, i) => (
          <div key={i} className="flex items-center gap-1.5">
            <Input
              value={value}
              onChange={(e) => onChange(values.map((v, j) => (j === i ? e.target.value : v)))}
              placeholder={placeholder}
              className="h-8 font-mono text-xs"
              aria-label={`${label} row ${i + 1}`}
            />
            <Button
              variant="ghost"
              size="sm"
              className="h-8 w-8 shrink-0 p-0 text-muted-foreground"
              aria-label={`Remove ${label} row ${i + 1}`}
              onClick={() => onChange(values.filter((_, j) => j !== i))}
            >
              <X className="size-3.5" />
            </Button>
          </div>
        ))}
        {values.length === 0 && <p className="text-[11px] text-muted-foreground">No rows yet — press Add.</p>}
      </div>
    </div>
  );
}

/* ─── the tool ─────────────────────────────────────────────────── */

export function CliBuilderTool() {
  const {toast} = useToast();
  const [tool, setTool] = React.useState<ToolKind>("curl");
  const [curl, setCurl] = React.useState<CurlState>(initialCurl);
  const [tar, setTar] = React.useState<TarState>(initialTar);
  const [ffmpeg, setFfmpeg] = React.useState<FfmpegState>(initialFfmpeg);

  const command = tool === "curl" ? buildCurlCommand(curl) : tool === "tar" ? buildTarCommand(tar) : buildFfmpegCommand(ffmpeg);

  const copyCommand = () => {
    void navigator.clipboard.writeText(command).then(() => toast({title: "Copied to clipboard", variant: "success"}));
  };

  return (
    <div className="space-y-3 py-1">
      <p className="text-[11px] leading-relaxed text-muted-foreground">
        Build a shell command flag by flag — pick a tool, fill in the rows, and the live preview below shows the exact command with values quoted. Everything runs offline; the command is only text until you paste it somewhere.
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <Label htmlFor="cli-builder-tool" className="text-xs text-muted-foreground">Tool</Label>
        <Select value={tool} onValueChange={(v) => setTool(v as ToolKind)}>
          <SelectTrigger id="cli-builder-tool" size="sm" className="h-7 w-36 font-mono text-xs">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="curl">curl</SelectItem>
            <SelectItem value="tar">tar</SelectItem>
            <SelectItem value="ffmpeg">ffmpeg</SelectItem>
          </SelectContent>
        </Select>
      </div>
      {tool === "curl" && (
        <div className="grid gap-2 sm:grid-cols-2">
          <SelectRow
            label="Method (-X)"
            hint="The HTTP method for the request — -X POST overrides curl's default GET."
            value={curl.method}
            options={CURL_METHODS}
            onChange={(method) => setCurl({...curl, method})}
          />
          <TextRow
            label="URL"
            hint="The request target — goes last so the flags stay readable in shell history."
            value={curl.url}
            placeholder="https://api.example.com/v1/users"
            onChange={(url) => setCurl({...curl, url})}
          />
          <MultiRow
            label="Headers (-H)"
            hint="One -H per header, repeatable — e.g. Content-Type: application/json or an Authorization bearer line."
            values={curl.headers}
            placeholder="Content-Type: application/json"
            onChange={(headers) => setCurl({...curl, headers})}
          />
          <TextRow
            label="Data (-d)"
            hint="Sends this body with the request — @file reads the payload from a file instead."
            value={curl.data}
            placeholder='{"name": "ada"}'
            onChange={(data) => setCurl({...curl, data})}
          />
          <TextRow
            label="Output (-o)"
            hint="Writes the response body to this file instead of stdout."
            value={curl.output}
            placeholder="response.json"
            onChange={(output) => setCurl({...curl, output})}
          />
          <ToggleRow
            label="Insecure (-k)"
            hint="Skips TLS certificate verification — local self-signed test servers only, never production."
            checked={curl.insecure}
            onChange={(insecure) => setCurl({...curl, insecure})}
          />
          <ToggleRow
            label="Verbose (-v)"
            hint="Prints the full request/response conversation, headers included, to stderr."
            checked={curl.verbose}
            onChange={(verbose) => setCurl({...curl, verbose})}
          />
          <ToggleRow
            label="Follow redirects (-L)"
            hint="Follows 3xx Location redirects, up to curl's 50-hop limit."
            checked={curl.follow}
            onChange={(follow) => setCurl({...curl, follow})}
          />
        </div>
      )}
      {tool === "tar" && (
        <div className="grid gap-2 sm:grid-cols-2">
          <SelectRow
            label="Operation"
            hint="-c creates an archive, -x extracts one, -t lists the members without extracting."
            value={tar.operation}
            options={["create", "extract", "list"]}
            onChange={(operation) => setTar({...tar, operation: operation as TarState["operation"]})}
          />
          <SelectRow
            label="Compress with"
            hint="The on-the-fly compression filter — -z gzip, -j bzip2, -J xz, or none for a plain tarball."
            value={tar.compress}
            options={["none", "gzip", "bzip2", "xz"]}
            onChange={(compress) => setTar({...tar, compress: compress as TarState["compress"]})}
          />
          <TextRow
            label="Archive file (-f)"
            hint="The archive file name — without -f tar writes to the default tape device."
            value={tar.file}
            placeholder="backup.tar.gz"
            onChange={(file) => setTar({...tar, file})}
          />
          <ToggleRow
            label="Verbose (-v)"
            hint="Lists every member as it is created, extracted or listed."
            checked={tar.verbose}
            onChange={(verbose) => setTar({...tar, verbose})}
          />
          <MultiRow
            label="Include (dirs / files)"
            hint="Directories and files to put in the archive — one argument per row, matched paths only."
            values={tar.includes}
            placeholder="src/"
            onChange={(includes) => setTar({...tar, includes})}
          />
          <MultiRow
            label="Exclude (--exclude)"
            hint="Skips members matching each glob pattern — repeat the flag once per pattern."
            values={tar.excludes}
            placeholder="*.tmp"
            onChange={(excludes) => setTar({...tar, excludes})}
          />
        </div>
      )}
      {tool === "ffmpeg" && (
        <div className="grid gap-2 sm:grid-cols-2">
          <TextRow
            label="Input file (-i)"
            hint="The source media file — comes before the output file on the command line."
            value={ffmpeg.input}
            placeholder="clip.mov"
            onChange={(input) => setFfmpeg({...ffmpeg, input})}
          />
          <TextRow
            label="Output file"
            hint="The target file — its extension picks the container format (e.g. .webm, .mp4)."
            value={ffmpeg.output}
            placeholder="clip.webm"
            onChange={(output) => setFfmpeg({...ffmpeg, output})}
          />
          <SelectRow
            label="Video codec (-c:v)"
            hint="copy keeps the original stream untouched; libx264 and vp9 re-encode it."
            value={ffmpeg.videoCodec}
            options={["copy", "h264", "libx264", "vp9"]}
            onChange={(videoCodec) => setFfmpeg({...ffmpeg, videoCodec: videoCodec as FfmpegState["videoCodec"]})}
          />
          <SelectRow
            label="Audio codec (-c:a)"
            hint="copy keeps the original audio stream; aac, mp3 and opus re-encode it."
            value={ffmpeg.audioCodec}
            options={["copy", "aac", "mp3", "opus"]}
            onChange={(audioCodec) => setFfmpeg({...ffmpeg, audioCodec: audioCodec as FfmpegState["audioCodec"]})}
          />
          <TextRow
            label="Video bitrate (-b:v)"
            hint="Target video bitrate for re-encodes — e.g. 2M or 1500k. Ignored by codec copy."
            value={ffmpeg.bitrate}
            placeholder="2M"
            onChange={(bitrate) => setFfmpeg({...ffmpeg, bitrate})}
          />
          <div className="space-y-1.5 rounded-md border p-3">
            <Label className="text-xs">Scale (-vf "scale=W:H")</Label>
            <p className="text-[11px] leading-relaxed text-muted-foreground">Resizes every frame — use -1 on one side to keep the aspect ratio (e.g. scale=-1:720).</p>
            <div className="flex items-center gap-1.5">
              <Input
                type="text"
                value={ffmpeg.scaleW}
                onChange={(e) => setFfmpeg({...ffmpeg, scaleW: e.target.value})}
                placeholder="1280"
                className="h-8 w-20 font-mono text-xs"
                aria-label="Scale width"
              />
              <span className="text-xs text-muted-foreground">:</span>
              <Input
                type="text"
                value={ffmpeg.scaleH}
                onChange={(e) => setFfmpeg({...ffmpeg, scaleH: e.target.value})}
                placeholder="720"
                className="h-8 w-20 font-mono text-xs"
                aria-label="Scale height"
              />
              <span className="font-mono text-[11px] text-muted-foreground">scale=W:H</span>
            </div>
          </div>
          <ToggleRow
            label="Overwrite (-y)"
            hint="Overwrites the output file without asking — without it ffmpeg stops on existing files."
            checked={ffmpeg.overwrite}
            onChange={(overwrite) => setFfmpeg({...ffmpeg, overwrite})}
          />
        </div>
      )}
      <div className="space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-medium text-muted-foreground">Command preview</span>
          <Button variant="outline" size="sm" className="h-7 text-xs" onClick={copyCommand}>
            Copy
          </Button>
        </div>
        <code className="block max-h-40 overflow-x-auto overflow-y-auto whitespace-pre rounded-md border bg-muted/30 p-2 font-mono text-xs">
          {command}
        </code>
        <p className="text-[10px] leading-relaxed text-muted-foreground">
          Copy without line breaks — the command is built as one single line, values with spaces come out quoted and embedded double quotes are escaped.
        </p>
      </div>
    </div>
  );
}
