/**
 * env-doctor.ts — the pure check catalog and result grading of the environment doctor.
 *
 * The catalog describes exactly the seven external tools the IDE can use: the required trio (python3, git, node) plus the optional quartet (docker, bun, curl, make). Each check carries the probe hint, the human "why", and REAL install commands per platform — winget IDs on Windows, brew on macOS, apt on Linux — so the doctor can always tell the user how to fix a missing tool.
 *
 * The probing route (written separately) shells out once per check and returns EnvDoctorResult values; this module only grades those results onto the catalog: which required checks are missing, which optional ones, which results are healthy, and the 0-100 score. Score formula: round(100 * (healthyRequired + 0.5 * healthyOptional) / (required + 0.5 * optional)) — optional tools count half, so a missing curl never fails an otherwise perfect environment.
 *
 * PURE: no process spawning, no fs and no DOM anywhere — the catalog is static data and the grader is a pure function over the results it is given, fully unit-testable offline.
 */

/** One catalog entry: an external tool the IDE can probe for. */
export interface EnvDoctorCheck {
  /** The probe/result identifier ("python3", "git", ...). */
  id: string;
  /** The human label shown in the doctor UI. */
  label: string;
  /** The tool family the check belongs to. */
  kind: "runtime" | "vcs" | "container" | "package-manager" | "lsp-helper";
  /** The command the probe runs (and the user can run to self-check). */
  commandHint: string;
  /** Why the tool matters, in one sentence. */
  why: string;
  /** Real, working install commands per platform. */
  fixCommands: Record<"windows" | "macos" | "linux", string>;
  /** False for the tools the IDE cannot work without. */
  optional: boolean;
}

/** One probed result, produced by the probing route (not by this module). */
export interface EnvDoctorResult {
  /** The catalog check id this result belongs to. */
  id: string;
  /** True when the probe found the tool working. */
  ok: boolean;
  /** The version string the probe parsed, or null. */
  version: string | null;
  /** The probe's error text, or null. */
  error: string | null;
}

/** The graded report the doctor dialog renders. */
export interface EnvDoctorReport {
  /** The results as given, untouched. */
  results: EnvDoctorResult[];
  /** Required checks with no healthy result. */
  missingRequired: EnvDoctorCheck[];
  /** Optional checks with no healthy result. */
  missingOptional: EnvDoctorCheck[];
  /** Results whose check came back healthy. */
  healthy: EnvDoctorResult[];
  /** The 0-100 score (required checks weigh double the optional ones). */
  score: number;
}

/** The check catalog: exactly the seven tools, three required and four optional. */
export const ENV_DOCTOR_CHECKS: readonly EnvDoctorCheck[] = [
  {
    id: "python3",
    label: "Python 3",
    kind: "runtime",
    commandHint: "python3 --version",
    why: "runs the Python-first pipeline, the console kernel and the toolbox converters",
    fixCommands: {
      windows: "winget install -e --id Python.Python.3.12",
      macos: "brew install python@3.12",
      linux: "sudo apt-get update && sudo apt-get install -y python3 python3-pip python3-venv",
    },
    optional: false,
  },
  {
    id: "git",
    label: "Git",
    kind: "vcs",
    commandHint: "git --version",
    why: "version control: diffs, blame, branching and project snapshots all shell out to git",
    fixCommands: {
      windows: "winget install -e --id Git.Git",
      macos: "brew install git",
      linux: "sudo apt-get update && sudo apt-get install -y git",
    },
    optional: false,
  },
  {
    id: "node",
    label: "Node.js",
    kind: "runtime",
    commandHint: "node --version",
    why: "the desktop shell and language helpers ride on Node",
    fixCommands: {
      windows: "winget install -e --id OpenJS.NodeJS",
      macos: "brew install node",
      linux: "sudo apt-get update && sudo apt-get install -y nodejs",
    },
    optional: false,
  },
  {
    id: "docker",
    label: "Docker",
    kind: "container",
    commandHint: "docker --version",
    why: "containerized run targets and the compose visualizer use it when present",
    fixCommands: {
      windows: "winget install -e --id Docker.DockerDesktop",
      macos: "brew install --cask docker",
      linux: "sudo apt-get update && sudo apt-get install -y docker.io",
    },
    optional: true,
  },
  {
    id: "bun",
    label: "Bun",
    kind: "package-manager",
    commandHint: "bun --version",
    why: "the fastest way to install dependencies and run the unit-test suite; the repo's packageManager is bun",
    fixCommands: {
      windows: "powershell -c \"irm bun.sh/install.ps1 | iex\"",
      macos: "brew install bun",
      linux: "curl -fsSL https://bun.sh/install | bash",
    },
    optional: true,
  },
  {
    id: "curl",
    label: "curl",
    kind: "lsp-helper",
    commandHint: "curl --version",
    why: "runtime downloads and several helper fetches use curl under the hood",
    fixCommands: {
      windows: "curl ships with Windows 10 1803+; if missing run winget install -e --id cURL.cURL",
      macos: "brew install curl",
      linux: "sudo apt-get update && sudo apt-get install -y curl",
    },
    optional: true,
  },
  {
    id: "make",
    label: "GNU Make",
    kind: "runtime",
    commandHint: "make --version",
    why: "native build graphs parse makefiles and can run targets when make exists",
    fixCommands: {
      windows: "winget install -e --id GnuWin32.Make",
      macos: "brew install make",
      linux: "sudo apt-get update && sudo apt-get install -y build-essential",
    },
    optional: true,
  },
];

/**
 * Grade probe results against the catalog: required checks missing, optional checks missing, healthy results and the 0-100 score (required checks weigh 1, optional ones 0.5).
 * PURE: it reads the given results and the static catalog and returns fresh lists; result ids that match no catalog check are ignored by the grading and never crash it.
 */
export function GradeEnvDoctorResults(results: EnvDoctorResult[]): EnvDoctorReport {
  const byId = new Map<string, EnvDoctorResult>();
  for (const result of results) byId.set(result.id, result);
  const missingRequired: EnvDoctorCheck[] = [];
  const missingOptional: EnvDoctorCheck[] = [];
  const healthy: EnvDoctorResult[] = [];
  let healthyWeight = 0;
  let totalWeight = 0;
  for (const check of ENV_DOCTOR_CHECKS) {
    const weight = check.optional ? 0.5 : 1;
    totalWeight += weight;
    const result = byId.get(check.id);
    if (result && result.ok) {
      // A healthy result contributes its check's full weight to the numerator.
      healthy.push(result);
      healthyWeight += weight;
      continue;
    }
    if (check.optional) missingOptional.push(check);
    else missingRequired.push(check);
  }
  // An empty catalog would divide by zero; the real catalog never does, but the guard keeps the grader total.
  const score = totalWeight > 0 ? Math.round(100 * healthyWeight / totalWeight) : 0;
  return {results: [...results], missingRequired, missingOptional, healthy, score};
}
