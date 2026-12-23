/**
 * The AUTOMATED ENVIRONMENT PROVISIONING planner — the guided side of
 * the settings toggle (Settings → Python → Runtime provisioning):
 * when a runnable file's language runtime is missing, this module
 * maps the missing runtime to the exact install command per platform
 * (Windows winget / macOS brew / Linux apt + the official installer
 * fallbacks) plus the official docs URL, so the IDE can offer
 * one-command provisioning instead of a raw spawn error and manual
 * terminal archaeology.
 *
 * Pure data + pure functions (unit-tested): the dialog renders the
 * plan; the page decides when to show it (a run was attempted with
 * the runtime missing AND the setting says "prompt").
 */

/** The platforms a plan carries commands for. */
export type ProvisionPlatform = "windows" | "macos" | "linux";

/** One runtime's provisioning plan. */
export interface ProvisionPlan {
    /** The runtime id from /api/runtime-check (or "python"). */
    id: string;
    /** Human label ("Node.js", "GNU Octave"). */
    label: string;
    /** Why the IDE needs it (one honest sentence). */
    why: string;
    /** The install command per platform. */
    commands: Record<ProvisionPlatform, string>;
    /** The official docs URL. */
    docsUrl: string;
}

/** Detect the visitor's platform from the user agent (best-effort —
 *  the card renders all three commands with the detected one first). */
export function detectPlatform(userAgent: string): ProvisionPlatform {
    const ua = userAgent.toLowerCase();
    if (ua.includes("win")) return "windows";
    if (ua.includes("mac") || ua.includes("iphone") || ua.includes("ipad")) return "macos";
    return "linux";
}

/** The provisioning plans — every runtime the Run button knows about.
 *  Commands are the canonical installers: winget / Homebrew / apt,
 *  with the official installer or docs link as the source of truth. */
export const PROVISION_PLANS: Readonly<Record<string, ProvisionPlan>> = {
    python: {
        id: "python",
        label: "Python 3",
        why: "Python files run with a local interpreter — the IDE discovers system Pythons, venvs, conda, pyenv and uv automatically once one exists.",
        commands: {
            windows: "winget install -e --id Python.Python.3.12",
            macos: "brew install python@3.12",
            linux: "sudo apt install python3 python3-venv python3-pip",
        },
        docsUrl: "https://www.python.org/downloads/",
    },
    node: {
        id: "node",
        label: "Node.js",
        why: "JavaScript and TypeScript files run through the node runtime.",
        commands: {
            windows: "winget install -e --id OpenJS.NodeJS.LTS",
            macos: "brew install node",
            linux: "sudo apt install nodejs npm",
        },
        docsUrl: "https://nodejs.org/en/download",
    },
    tsx: {
        id: "tsx",
        label: "tsx (TypeScript runner)",
        why: "TypeScript files run through the tsx runner on top of Node.",
        commands: {
            windows: "npm install -g tsx",
            macos: "npm install -g tsx",
            linux: "npm install -g tsx",
        },
        docsUrl: "https://www.npmjs.com/package/tsx",
    },
    matlab: {
        id: "matlab",
        label: "MATLAB",
        why: "MATLAB files run in batch mode (a licensed install is required).",
        commands: {
            windows: "winget install -e --id MathWorks.MATLAB",
            macos: "brew install --cask matlab",
            linux: "see the MATLAB installer for Linux",
        },
        docsUrl: "https://www.mathworks.com/downloads/",
    },
    octave: {
        id: "octave",
        label: "GNU Octave",
        why: "The open-source MATLAB-compatible runtime — .m files also run with it.",
        commands: {
            windows: "winget install -e --id GNU.Octave",
            macos: "brew install octave",
            linux: "sudo apt install octave",
        },
        docsUrl: "https://octave.org/download",
    },
    rscript: {
        id: "rscript",
        label: "R",
        why: "R files run through Rscript.",
        commands: {
            windows: "winget install -e --id RProject.R",
            macos: "brew install r",
            linux: "sudo apt install r-base",
        },
        docsUrl: "https://cran.r-project.org/",
    },
    bash: {
        id: "bash",
        label: "Bash",
        why: "Shell scripts run through bash (preinstalled on macOS and Linux).",
        commands: {
            windows: "winget install -e --id Git.Git",
            macos: "bash is preinstalled",
            linux: "bash is preinstalled",
        },
        docsUrl: "https://git-scm.com/downloads",
    },
    java: {
        id: "java",
        label: "Java",
        why: "Java files are compiled and run with javac + java.",
        commands: {
            windows: "winget install -e --id EclipseAdoptium.Temurin.21.JDK",
            macos: "brew install --cask temurin",
            linux: "sudo apt install default-jdk",
        },
        docsUrl: "https://adoptium.net/",
    },
    gcc: {
        id: "gcc",
        label: "GCC (C / C++)",
        why: "C and C++ files are compiled with gcc / g++.",
        commands: {
            windows: "winget install -e --id BrechtSanders.WinLibs.POSIX.UCRT",
            macos: "xcode-select --install",
            linux: "sudo apt install build-essential",
        },
        docsUrl: "https://gcc.gnu.org/install/",
    },
    ruby: {
        id: "ruby",
        label: "Ruby",
        why: "Ruby files run with the ruby interpreter.",
        commands: {
            windows: "winget install -e --id RubyInstallerTeam.Ruby.3.3",
            macos: "brew install ruby",
            linux: "sudo apt install ruby-full",
        },
        docsUrl: "https://www.ruby-lang.org/en/downloads/",
    },
    php: {
        id: "php",
        label: "PHP",
        why: "PHP files run with the php interpreter.",
        commands: {
            windows: "winget install -e --id PHP.PHP.8.3",
            macos: "brew install php",
            linux: "sudo apt install php-cli",
        },
        docsUrl: "https://www.php.net/downloads",
    },
    go: {
        id: "go",
        label: "Go",
        why: "Go files run with go run.",
        commands: {
            windows: "winget install -e --id GoLang.Go",
            macos: "brew install go",
            linux: "sudo apt install golang-go",
        },
        docsUrl: "https://go.dev/dl/",
    },
    lua: {
        id: "lua",
        label: "Lua",
        why: "Lua files run with the lua interpreter.",
        commands: {
            windows: "winget install -e --id DEVCOM.Lua",
            macos: "brew install lua",
            linux: "sudo apt install lua5.4",
        },
        docsUrl: "https://www.lua.org/download.html",
    },
    perl: {
        id: "perl",
        label: "Perl",
        why: "Perl files run with the perl interpreter.",
        commands: {
            windows: "winget install -e --id StrawberryPerl.StrawberryPerl",
            macos: "perl is preinstalled",
            linux: "sudo apt install perl",
        },
        docsUrl: "https://www.perl.org/get.html",
    },
    rustc: {
        id: "rustc",
        label: "Rust",
        why: "Rust files are compiled and run with rustc.",
        commands: {
            windows: "winget install -e --id Rustlang.Rustup",
            macos: "curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh",
            linux: "curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh",
        },
        docsUrl: "https://rustup.rs/",
    },
    julia: {
        id: "julia",
        label: "Julia",
        why: "Julia files run with the julia interpreter.",
        commands: {
            windows: "winget install -e --id JuliaLang.Julia",
            macos: "brew install --cask julia",
            linux: "sudo apt install julia",
        },
        docsUrl: "https://julialang.org/downloads/",
    },
    kotlin: {
        id: "kotlin",
        label: "Kotlin",
        why: "Kotlin scripts run through kotlinc.",
        commands: {
            windows: "winget install -e --id JetBrains.Kotlin",
            macos: "brew install kotlin",
            linux: "sudo snap install kotlin --classic",
        },
        docsUrl: "https://kotlinlang.org/docs/command-line.html",
    },
    swift: {
        id: "swift",
        label: "Swift",
        why: "Swift scripts run with swift.",
        commands: {
            windows: "winget install -e --id Swift.Toolchain",
            macos: "swift ships with the macOS command-line tools (xcode-select --install)",
            linux: "see swift.org/install for the distro package",
        },
        docsUrl: "https://www.swift.org/install/",
    },
    docker: {
        id: "docker",
        label: "Docker",
        why: "The Dockerfile workflows build images through the docker CLI.",
        commands: {
            windows: "winget install -e --id Docker.DockerDesktop",
            macos: "brew install --cask docker",
            linux: "curl -fsSL https://get.docker.com | sh",
        },
        docsUrl: "https://docs.docker.com/get-docker/",
    },
};

/** Look up the plan for a runtime id (or a language id mapped through
 *  the alias table — "r" → rscript, "c" → gcc, …). */
const LANGUAGE_ALIASES: Readonly<Record<string, string>> = {
    r: "rscript",
    c: "gcc",
    cpp: "gcc",
    "c++": "gcc",
    shell: "bash",
    typescript: "tsx",
    javascript: "node",
};

export function planForRuntime(idOrLanguage: string): ProvisionPlan | null {
    const direct = PROVISION_PLANS[idOrLanguage];
    if (direct) return direct;
    const alias = LANGUAGE_ALIASES[idOrLanguage];
    return alias ? PROVISION_PLANS[alias] ?? null : null;
}

/** Order the plan's platforms with the visitor's first (the dialog
 *  highlights the command they can actually paste). */
export function orderedPlatforms(platform: ProvisionPlatform): ProvisionPlatform[] {
    return [platform, ...(["windows", "macos", "linux"] as ProvisionPlatform[]).filter((p) => p !== platform)];
}
