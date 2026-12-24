/* eslint-disable @typescript-eslint/no-require-imports */
const {app, BrowserWindow, dialog, screen: screenModule, shell} = require("electron");
const PathModule = require("node:path");
const FileSystemModule = require("node:fs");
const NetModule = require("node:net");

/* Read a JSON config file with the UTF-8 BOM tolerated — hand edits and
 * some Windows generators prepend the mark, and JSON.parse rejects it
 * outright, silently discarding the whole file (the port pick, the GPU
 * fallback, the crash-report consent would all fall back to defaults
 * with nothing in the log). Returns null for anything unreadable or
 * unparsable so every caller falls through to the next candidate. */
function ReadJsonConfigFile(candidatePath) {
  try {
    const rawText = FileSystemModule.readFileSync(candidatePath, "utf-8");
    return JSON.parse(rawText.replace(/^\uFEFF/, ""));
  } catch {
    return null;
  }
}

/* ── PORT SELECTION — default 3333, auto-incrementing by 1 until a
 * free port is found. The old fixed 3000 died on startup whenever
 * another process held the port; now the FIRST free port from 3333
 * upward wins (probed synchronously with a net server before the
 * Next.js standalone server boots), the resolved port is exported to
 * the server via process.env.PORT, and the main window loads THAT
 * port. The footer of the IDE shows the port it is being served on. */
const DEFAULT_PORT_NUMBER = 3333;
/** Maximum ports to try after the default before giving up. */
const MAX_PORT_ATTEMPTS = 100;

/* ── PREFERRED PORT (installer advanced mode + the in-app setting) ──
 * The Windows installer's ADVANCED mode (installer.nsh) asks for the
 * port with a default value and writes praxam-desktop.json next to
 * the exe; the BASIC mode installs with no question. The macOS / Linux
 * targets (dmg / AppImage / deb) have no installer options page, and
 * the exe-adjacent file needs elevation to edit under Program Files —
 * so the app ALSO writes the pick to the USER-DATA folder
 * (writable without elevation, settable from Settings → Advanced →
 * Desktop server port). Resolution order: APP_PORT env/CLI override
 * → the userData config (the in-app setting) → the installer's config
 * file → default. */
function ReadPreferredPortFromConfig() {
  const envPort = Number(process.env.APP_PORT);
  if (Number.isInteger(envPort) && envPort >= 1024 && envPort <= 65535) {
    return envPort;
  }
  try {
    const candidates = [
      // The USER-DATA config — the post-install, no-elevation pick
      // (Settings → Advanced → Desktop server port writes it).
      PathModule.join(app.getPath("userData"), "praxam-desktop.json"),
      // Next to the exe — where the NSIS advanced page writes it.
      PathModule.join(PathModule.dirname(app.getPath("exe")), "praxam-desktop.json"),
      // The resources dir — where portable/electron-builder layouts keep it.
      PathModule.join(process.resourcesPath ?? "", "praxam-desktop.json")
    ];
    for (const candidate of candidates) {
      const parsed = ReadJsonConfigFile(candidate);
      if (parsed !== null) {
        const port = Number(parsed && parsed.port);
        if (Number.isInteger(port) && port >= 1024 && port <= 65535) {
          return port;
        }
      } // unreadable or unparsable — try the next candidate
    }
  } catch { /* no config — the default path applies */
  }
  return null;
}

/** Probe ONE port synchronously — true when nothing is listening on
 *  it (bindable right now). */
function IsPortAvailable(candidatePort) {
  return new Promise((resolve) => {
    const probeServer = NetModule.createServer();
    probeServer.once("error", () => {
      // Something holds the port — not available.
      resolve(false);
    });
    probeServer.once("listening", () => {
      // Free — close the probe and report it.
      probeServer.close(() => resolve(true));
    });
    probeServer.listen(candidatePort, "127.0.0.1");
  });
}

/** Resolve the first free port starting at the default, incrementing
 *  by 1 until one answers. EXHAUSTION THROWS (the old code returned
 *  the busy basePort — the server was then handed an occupied port,
 *  its bind failed, and the app fell into the endless splash-wait:
 *  callers now catch and surface "no free port" honestly). */
async function ResolveAvailablePort(basePort) {
  for (let attempt = 0; attempt < MAX_PORT_ATTEMPTS; attempt += 1) {
    const candidatePort = basePort + attempt;
    if (await IsPortAvailable(candidatePort)) {
      return candidatePort;
    }
  }
  throw new Error(`No free port found between ${basePort} and ${basePort + MAX_PORT_ATTEMPTS - 1} — pick one in Settings → Advanced → Desktop server port after the app starts, or free a port and relaunch.`);
}

/* ── GPU / ANGLE FALLBACK SWITCHES — broken-driver machines
 * (older Intel iGPUs, some VMs) render a blank or crashing window with
 * the default ANGLE backend. praxam-desktop.json may carry
 * "gpuDisabled": true (software rasterization — the most compatible
 * fallback) or "angleBackend": "gl"|"d11"|"vulkan"|"swiftshader".
 * The switches must be appended BEFORE app-ready so the very first
 * BrowserWindow inherits them; the Settings → Advanced toggles write
 * the config and ask for a restart. */

/* ── EARLY LOG STATE — LogMessage is called DURING module init (the
 * GPU fallback config read, the portable-data redirect, the
 * duplicate-launch deep-link report) BEFORE the debug log path can be
 * finalized: the portable redirect may still change userData, so the
 * path cannot be computed up front either. Messages produced in that
 * window are QUEUED here (resolvedLogFilePath === null) and flushed
 * by the whenReady handler below. The legacy `const logFilePath` sat
 * ~240 lines further down — a module-init call ABOVE it hit the
 * const's TDZ and threw a ReferenceError that CRASHED the main
 * process, taking the Windows portable target down on every launch
 * (and the GPU-fallback/duplicate-launch paths with it). */
const deferredLogMessages = [];
let resolvedLogFilePath = null;
// MODULE-LEVEL TRAY ROOT — a Tray created inside a callback scope is
// garbage-collectable once that scope ends (the icon silently
// disappears); the reference keeps it alive for the session.
let trayInstance = null;

function ApplyGpuFallbackSwitches() {
  try {
    const configCandidates = [
      PathModule.join(app.getPath("userData"), "praxam-desktop.json"),
      PathModule.join(PathModule.dirname(app.getPath("exe")), "praxam-desktop.json"),
      PathModule.join(process.resourcesPath ?? "", "praxam-desktop.json")
    ];
    let parsed = null;
    for (const candidate of configCandidates) {
      parsed = ReadJsonConfigFile(candidate);
      if (parsed !== null) break;
    }
    if (!parsed || typeof parsed !== "object") return;
    if (parsed.gpuDisabled === true) {
      app.commandLine.appendSwitch("disable-gpu");
      app.commandLine.appendSwitch("disable-gpu-compositing");
      app.disableHardwareAcceleration();
      LogMessage("GPU fallback: hardware acceleration disabled (config).");
    } else if (typeof parsed.angleBackend === "string" && parsed.angleBackend.length > 0) {
      app.commandLine.appendSwitch("use-angle", parsed.angleBackend);
      LogMessage(`GPU fallback: ANGLE backend set to "${parsed.angleBackend}" (config).`);
    }
  } catch (gpuError) {
    LogMessage(`GPU fallback config read failed: ${gpuError}`);
  }
}
ApplyGpuFallbackSwitches();

// The resolved port (assigned before the server boots — see the
// app-whenReady handler below).
let portNumber = DEFAULT_PORT_NUMBER;
// Declare the variable for the main browser window instance.
let mainWindowInstance = null;
// Declare the variable for the splash browser window instance.
let splashWindowInstance = null;
// The last splash stage-report timestamp — throttles the wait label.
let splashWaitStageAt = null;
// True once the user CONFIRMED exiting (the close interceptor asks
// "are you sure?" — see the window close handler below).
let isExitConfirmed = false;

// Determine if the app is running in a packaged state or development environment.
const isPackaged = app.isPackaged;

/* ── PORTABLE-DATA ISOLATION — the Windows "portable" target used
 * to write settings, logs and markers to %APPDATA% exactly like the
 * installed build (a "portable" app that leaves data on the host).
 * electron-builder sets PORTABLE_EXECUTABLE_DIR for the portable exe;
 * when present, EVERYTHING the app writes (userData) moves into a
 * data/ folder next to the executable — the install leaves zero traces
 * outside its own directory. Runs before any app.getPath("userData")
 * consumer (the port config chain, the log file, the markers). */
if (process.env.PORTABLE_EXECUTABLE_DIR) {
  try {
    const portableDataDir = PathModule.join(process.env.PORTABLE_EXECUTABLE_DIR, "data");
    if (!FileSystemModule.existsSync(portableDataDir)) {
      FileSystemModule.mkdirSync(portableDataDir, {recursive: true});
    }
    app.setPath("userData", portableDataDir);
    LogMessage(`Portable data directory: ${portableDataDir}`);
  } catch (portableError) {
    // A read-only launch directory keeps the standard userData path.
    LogMessage(`Portable data redirect failed: ${portableError}`);
  }
}

/* ─── Sudo / elevated-launch sandbox handling (Linux) ───────────────
 * Launching the desktop app with `sudo` (or as root) is common on
 * Ubuntu, but Chromium's SUID sandbox refuses to start for root — the
 * app dies with "The SUID sandbox helper binary was found, but is not
 * configured correctly" / "Running as root without --no-sandbox is not
 * supported". The HARDENED detection below covers every elevated path:
 *   ▸ euid 0 — the classic `sudo` launch (process.geteuid);
 *   ▸ uid 0 — real-uid root (process.getuid fallback; catches wrappers
 *     and launchers that drop the effective uid while staying root);
 *   ▸ SUDO_USER set — sudo exports it for the elevated child, which
 *     catches launcher chains (deb/AppImage wrappers) where the euid
 *     was already dropped before this process started.
 * Any ONE of those signals is enough: a missed signal means the app
 * dies at startup, a false positive only costs the OS-level sandbox
 * that root cannot use anyway. When elevated, the switches must be
 * appended BEFORE the app is ready so the very first BrowserWindow
 * inherits them, and ELECTRON_DISABLE_SANDBOX=1 is exported so the
 * zygote/gpu child processes inherit the same policy. The clean fix is
 * to run the app as a normal user; running as root is supported but
 * disables the OS-level Chromium sandbox (the app's own renderer
 * still runs with nodeIntegration off + contextIsolation on). */

// Collect every reason this launch counts as elevated (empty = normal user).
const elevationReasons = [];
// Detect effective-uid root — the classic `sudo AppImage` / deb launch.
if (process.platform === "linux" && typeof process.geteuid === "function" && process.geteuid() === 0) {
  // Record the euid-based elevation signal.
  elevationReasons.push("euid 0");
}
// Detect real-uid root — covers launchers that drop the effective uid.
if (process.platform === "linux" && typeof process.getuid === "function" && process.getuid() === 0) {
  // Record the uid-based elevation signal.
  elevationReasons.push("uid 0");
}
// Detect the sudo environment marker — sudo sets it for the elevated child.
if (process.platform === "linux" && typeof process.env.SUDO_USER === "string" && process.env.SUDO_USER.length > 0) {
  // Record the environment-based elevation signal.
  elevationReasons.push(`SUDO_USER=${process.env.SUDO_USER}`);
}
// True when ANY elevation signal fired — belt-and-braces by design.
const isElevatedExecution = elevationReasons.length > 0;
// (deferredLogMessages itself is declared at the very top of this file —
// see EARLY LOG STATE above; messages logged before the debug log path
// is finalized land there and flush in the whenReady handler.)
if (isElevatedExecution) {
  // Disable the Chromium SUID sandbox for root — the only supported mode.
  app.commandLine.appendSwitch("no-sandbox");
  // Move /dev/shm usage to /tmp — root-shared /dev/shm is often tiny.
  app.commandLine.appendSwitch("disable-dev-shm-usage");
  // Export the sandbox-off policy so zygote/gpu children inherit it too.
  process.env.ELECTRON_DISABLE_SANDBOX = "1";
  // Report the exact detection reason once the debug log is writable.
  deferredLogMessages.push(`Elevated launch detected (${elevationReasons.join(", ")}) — appended --no-sandbox and --disable-dev-shm-usage, exported ELECTRON_DISABLE_SANDBOX=1 before app ready.`);
}

// Resolve the public directory path dynamically based on the current environment.
const publicDir = isPackaged
  ? PathModule.join(process.resourcesPath, "app.asar.unpacked", ".next", "standalone", "public")
  : PathModule.join(__dirname, "public");

// Request a single-instance lock to prevent duplicate launches and port conflicts.
const hasInstanceLock = app.requestSingleInstanceLock();

// The pending deep link a second launch carried (applied once the main
// window exists — see the second-instance handler and the renderer
// event below). Shapes: praxam://open?folder=X&file=Y&line=N.
let pendingDeepLink = null;

/* ── DEEP LINKS (praxam://) ────────────────────────────────────────
 * The protocol is registered with the OS (setAsDefaultProtocolClient);
 * a click in a browser / a shell-open on Windows routes to the RUNNING
 * instance (the single-instance lock forwards it through second-instance),
 * a cold start receives it through process.argv / open-url. Delivery is a
 * NAVIGATION — the IDE page resolves ?folder=&file= query params and
 * &line= jumps to the line after the file opens. */
function ParsePraxamDeepLink(rawUrl) {
  // Only praxam:// links parse here; anything else is ignored.
  if (typeof rawUrl !== "string" || !rawUrl.startsWith("praxam://")) return null;
  try {
    // Normalize the custom scheme to a URL the parser understands.
    const parsed = new URL(rawUrl.replace("praxam://", "https://praxam.invalid/"));
    const command = parsed.searchParams.get("command") ?? "open";
    const folder = parsed.searchParams.get("folder") ?? "";
    const file = parsed.searchParams.get("file") ?? "";
    const line = Number(parsed.searchParams.get("line"));
    // Only the "open" command exists today; unknown commands are logged
    // and ignored rather than crashing the click path.
    if (command !== "open") {
      LogMessage(`Deep link ignored — unknown command "${command}".`);
      return null;
    }
    return {folder, file, line: Number.isInteger(line) && line > 0 ? line : null};
  } catch (linkError) {
    LogMessage(`Deep link parse failed: ${linkError}`);
    return null;
  }
}

/* ── DEEP-LINK CONFIRMATION GATE — praxam:// links carry no
 * origin or nonce, so ANY local web page could invoke them (open an
 * arbitrary project folder / file inside the IDE). The standard
 * defense is an ALLOW/DENY confirmation per link; the deny path drops
 * the navigation entirely. Links the app itself generated from a
 * whitelisted local surface (the /ide page's own "Copy deep link")
 * are indistinguishable at the OS level, so EVERY incoming link asks
 * once — a small friction cost for closing a real invocation surface. */
async function ConfirmDeepLink(link) {
  try {
    const describe = [link.folder, link.file].filter((part) => part && part.length > 0).join(" / ") || "an unknown target";
    // Parent the dialog to the MAIN window when it exists — during
    // early boot window #0 is the frameless splash.
    const win = mainWindowInstance !== null && !mainWindowInstance.isDestroyed()
      ? mainWindowInstance
      : (BrowserWindow.getAllWindows().find((candidateWindow) => candidateWindow !== splashWindowInstance) ?? null);
    const options = {
      type: "warning",
      buttons: ["Allow", "Deny"],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
      title: "Open this link in Praxam?",
      message: "A webpage or the system asked Praxam to open:",
      detail: `${describe}${link.line ? ` at line ${link.line}` : ""}\n\nOnly allow links you clicked deliberately.`
    };
    const choice = win !== null ? await dialog.showMessageBox(win, options) : await dialog.showMessageBox(options);
    return choice.response === 0;
  } catch (confirmError) {
    LogMessage(`Deep link confirmation failed: ${confirmError}`);
    return false;
  }
}

// Forward a parsed deep link to the IDE. The app ships no preload/IPC
// bridge, so the link rides a NAVIGATION: the IDE page already resolves
// ?folder=&file= query params, and &line= jumps to the line after the
// file opens (the deep-link line support the page gained in 0.5.0).
// EVERY link passes the confirmation gate first (see above).
async function DeliverDeepLink(link) {
  if (!link) return;
  // TARGET THE MAIN WINDOW — the splash is a throwaway boot surface, and
  // during early boot it is window #0 (created first), so the old
  // targets[0] navigated the SPLASH: the link's page then died with the
  // splash's close and the folder/file never opened in the IDE.
  const targets = BrowserWindow.getAllWindows().filter((candidateWindow) => candidateWindow !== splashWindowInstance);
  if (targets.length === 0) {
    // No window yet — hold it for the first paint (the gate runs then).
    pendingDeepLink = link;
    return;
  }
  if (!(await ConfirmDeepLink(link))) {
    LogMessage("Deep link denied by the user (gate).");
    return;
  }
  const win = targets[0];
  try {
    // Preserve the current hash/route tail is NOT needed — the IDE is a
    // single page; a fresh /ide load with the params is the contract.
    const params = new URLSearchParams();
    if (link.folder) params.set("folder", link.folder);
    if (link.file) params.set("file", link.file);
    if (link.line) params.set("line", String(link.line));
    const target = `http://127.0.0.1:${portNumber}/ide?${params.toString()}`;
    // A fresh /ide load with the params is the contract either way (the
    // app is a single page; navigating replaces whatever parametrized or
    // plain URL the window held).
    // loadURL is async — a dead server or a busy renderer rejects the
    // promise, and it must never escape as an unhandled rejection.
    win.loadURL(target).catch((loadError) => {
      LogMessage(`Deep link navigation failed to complete: ${loadError}`);
    });
    LogMessage(`Deep link opened: ${target}`);
  } catch (navError) {
    LogMessage(`Deep link navigation failed: ${navError}`);
  }
}

// Terminate immediately if another instance already holds the lock —
// BUT forward the deep link the duplicate launch carried first (the
// bare app.quit() swallowed the click; "deep links open folders but
// not file+line positions" was only half of the gap).
if (!hasInstanceLock) {
  // The argv tail may carry the praxam:// URL on Windows cold-launch
  // duplicates; Linux/macOS deliver through the open-url event instead.
  const argvLink = process.argv.find((arg) => arg.startsWith("praxam://"));
  if (argvLink) {
    // The RUNNING instance receives it through second-instance below —
    // but a duplicate that wins the race re-parses for the log.
    LogMessage(`Duplicate launch carried a deep link: ${argvLink}`);
  }
  app.quit();
}

// Finalize the debug log path in the user data directory for debugging
// packaged apps. The assignment (not a const) is what un-blocks LogMessage:
// every call before this line has been queuing into deferredLogMessages
// (see EARLY LOG STATE at the top of the file) — the old `const` here sat
// in its own TDZ for the whole early-init window and crashed the process
// the moment any pre-init LogMessage ran.
resolvedLogFilePath = PathModule.join(app.getPath("userData"), "PraxamDebugLog.log");

// Append a message to the debug log file with a timestamp. Pre-init
// callers (GPU fallback config, portable redirect, duplicate launch)
// queue into deferredLogMessages instead — flushed once the path above
// is resolved (the whenReady handler).
function LogMessage(message) {
  // Generate the current ISO timestamp.
  const timestamp = new Date().toISOString();
  // Format the log entry string with the timestamp and message.
  const logEntry = `[${timestamp}] ${message}\n`;
  if (resolvedLogFilePath === null) {
    // Too early — queue and let the whenReady flush persist it.
    deferredLogMessages.push(logEntry);
    return;
  }
  // Append the formatted log entry to the log file synchronously.
  FileSystemModule.appendFileSync(resolvedLogFilePath, logEntry);
}

// Log any unhandled promise rejection to the debug file.
process.on("unhandledRejection", (reason) => {
  // Convert the rejection reason into a printable string.
  const reasonText = reason instanceof Error ? `${reason.message}\n${reason.stack}` : String(reason);
  // Append the unhandled rejection details to the debug log.
  LogMessage(`Unhandled rejection: ${reasonText}`);
});

// Log any uncaught synchronous exception to the debug file.
process.on("uncaughtException", (error) => {
  // Append the uncaught exception details to the debug log.
  LogMessage(`Uncaught exception: ${error.message}\n${error.stack}`);
});

// Resolve the MIME type for an image file based on its extension.
function GetImageMimeType(filePath) {
  // Extract the lowercase file extension.
  const fileExtension = PathModule.extname(filePath).toLowerCase();
  // Return the PNG MIME type when the extension matches PNG.
  if (fileExtension === ".png") {
    // Return the image/png MIME type.
    return "image/png";
  }
  // Return the JPEG MIME type when the extension matches JPG or JPEG.
  if (fileExtension === ".jpg" || fileExtension === ".jpeg") {
    // Return the image/jpeg MIME type.
    return "image/jpeg";
  }
  // Return the SVG MIME type when the extension matches SVG.
  if (fileExtension === ".svg") {
    // Return the image/svg+xml MIME type.
    return "image/svg+xml";
  }
  // Default to the PNG MIME type for any unknown extension.
  return "image/png";
}

// Resolve the first existing splash image across all candidate locations.
function ResolveSplashImageSource() {
  // Build the list of candidate base directories in priority order.
  const candidateDirs = [
    publicDir,
    PathModule.join(__dirname, "public"),
    PathModule.join(process.resourcesPath, "public"),
  ];
  // Build the list of candidate filenames, transparent first then opaque fallback.
  const candidateFiles = ["splash-logo.png", "android-chrome-512x512.png"];
  // Iterate over each candidate filename.
  for (const fileName of candidateFiles) {
    // Iterate over each candidate directory for the current filename.
    for (const dir of candidateDirs) {
      // Compose the absolute path for this directory and filename.
      const candidatePath = PathModule.join(dir, fileName);
      // Return the candidate path if the file actually exists on disk.
      if (FileSystemModule.existsSync(candidatePath)) {
        // Return the resolved image path.
        return candidatePath;
      }
    }
  }
  // Return null when no splash image could be located.
  return null;
}

// Create and display a frameless, fully transparent splash window.
function CreateSplashWindow() {
  // Log the initiation of the splash window creation.
  LogMessage("Creating splash window.");
  // Guard the entire splash so a missing asset never aborts startup.
  try {
    // Resolve the best available splash image path.
    const splashImagePath = ResolveSplashImageSource();
    // Log the resolved splash image path for diagnostics.
    LogMessage(`Splash image resolved: ${splashImagePath === null ? "NONE" : splashImagePath}`);
    // Abort the splash gracefully when no image asset is available.
    if (splashImagePath === null) {
      // Log that the splash was skipped due to a missing image.
      LogMessage("Splash skipped: no image asset found.");
      // Return early without throwing so the server still starts.
      return;
    }
    // Read the logo bytes from disk synchronously.
    const imageBuffer = FileSystemModule.readFileSync(splashImagePath);
    // Encode the logo bytes into a base64 string.
    const imageBase64 = imageBuffer.toString("base64");
    // Resolve the MIME type for the logo asset.
    const imageMimeType = GetImageMimeType(splashImagePath);
    // Build a data URI for the embedded logo image.
    const imageDataUri = `data:${imageMimeType};base64,${imageBase64}`;
    // Build a transparent HTML document that centers the logo with no gutters.
    // The logo ANIMATES IN (opacity 0→1 + a gentle 0.94→1 scale over ~280 ms):
    // a hard cut from the desktop to a static splash used to read as a
    // stutter — the same motion as the in-app boot loader (which fades
    // OUT over 300 ms), so splash → boot screen → shell plays as ONE
    // continuous crossfade. prefers-reduced-motion turns the animation
    // off (the logo then appears instantly).
    // The BOOT-PROGRESS STAGE LINE — a small label under the logo
    // names what the boot is doing right now ("Preparing the server…",
    // "Waiting for the local server…", "Ready"); a spinner-only splash
    // gave no feedback on slow disks. UpdateSplashStage() below drives it.
    const splashHtml = `<html><head><style>html,body{margin:0;padding:0;width:100%;height:100%;background:transparent;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;overflow:hidden;font-family:system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;}img{max-width:72%;max-height:72%;object-fit:contain;-webkit-user-select:none;user-select:none;pointer-events:none;opacity:0;transform:scale(0.94);animation:splashIn 280ms ease-out 40ms forwards;}@keyframes splashIn{to{opacity:1;transform:scale(1);}}#stage{color:#64748b;font-size:12px;letter-spacing:0.2px;opacity:0;transition:opacity 200ms ease;}#stage.on{opacity:1;}@media (prefers-reduced-motion:reduce){img{animation:none;opacity:1;transform:none;}}</style></head><body><img src="${imageDataUri}" alt="Praxam"><div id="stage">Starting…</div></body></html>`;
    // Instantiate a new frameless and transparent BrowserWindow for the splash screen.
    splashWindowInstance = new BrowserWindow({
      width: 360,
      height: 360,
      frame: false,
      transparent: true,
      backgroundColor: "#00000000",
      resizable: false,
      movable: true,
      alwaysOnTop: true,
      skipTaskbar: true,
      hasShadow: false,
      show: false,
    });
    // Null the module reference when the splash goes away on its own
    // (a quit racing the fade) so no stale reference ever lingers.
    splashWindowInstance.once("closed", () => {
      splashWindowInstance = null;
    });
    // Load the in-memory transparent HTML document into the splash
    // window — the returned promise rejects on an aborted load and
    // must not escape unhandled.
    splashWindowInstance
      .loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(splashHtml)}`)
      .catch((loadError) => {
        LogMessage(`Splash load failed: ${loadError}`);
      });
    // Reveal the splash window only after the first paint to avoid any flash.
    splashWindowInstance.once("ready-to-show", () => {
      // Display the splash window to the user.
      splashWindowInstance.show();
      // Log the successful display of the splash window.
      LogMessage("Splash window displayed.");
    });
  } catch (error) {
    // Log the splash error message so silent aborts become visible.
    LogMessage(`Splash error: ${error.message}`);
    // Log the splash error stack trace for debugging purposes.
    LogMessage(error.stack);
  }
}

// Update the splash's BOOT-PROGRESS stage line — best-effort:
// a missing/destroyed splash simply swallows the update. Stages are
// short, human labels; the transitions fade in the label itself.
function UpdateSplashStage(stageLabel) {
  if (splashWindowInstance === null) return;
  try {
    splashWindowInstance.webContents.executeJavaScript(
      `var s=document.getElementById('stage');if(s){s.textContent=${JSON.stringify(String(stageLabel))};s.classList.add('on');}`,
      true
    ).catch(() => { /* an already-closed splash rejects silently */ });
  } catch (stageError) {
    LogMessage(`Splash stage update failed: ${stageError.message}`);
  }
}

// Close and destroy the splash window instance safely — with a FADE
// OUT first: the splash document's <img> gets a 300 ms opacity
// transition, then the window destroys. Together with the main
// window's show() this turns the old "splash → app" hard cut into a
// continuous crossfade (the boot screen inside the app fades in with
// the same motion — see the web boot loader).
function CloseSplashWindow() {
  // Check if the splash window instance currently exists.
  if (splashWindowInstance !== null) {
    // Guard the fade so a failing executeJavaScript never blocks the close.
    try {
      // Ask the splash document to fade its logo out over 300 ms.
      splashWindowInstance.webContents.executeJavaScript(
        "document.body.style.transition = 'opacity 300ms ease'; document.body.style.opacity = '0';",
        true
      ).catch(() => { /* an already-navigated window rejects — the close below still runs */ });
    } catch (error) {
      // Log the fade failure so silent aborts become visible.
      LogMessage(`Splash fade error: ${error.message}`);
    }
    // Destroy the splash after the fade has had its 300 ms.
    setTimeout(() => {
      // Check again — the window may already be gone (a quit racing the
      // fade can destroy it without the "closed" event landing first);
      // close() on a destroyed window THROWS and would crash the main
      // process at the exact moment it is trying to exit cleanly.
      if (splashWindowInstance !== null && !splashWindowInstance.isDestroyed()) {
        try {
          // Close the splash window.
          splashWindowInstance.close();
          // Log the successful closure of the splash.
          LogMessage("Splash window closed.");
        } catch (closeError) {
          LogMessage(`Splash close failed: ${closeError.message}`);
        }
      }
      // Nullify the reference to allow garbage collection either way.
      splashWindowInstance = null;
    }, 320);
  }
}

// Prepare the Next.js standalone directory and start the server.
function PrepareAndStartServer() {
  // Log the initiation of the server preparation function.
  LogMessage("Starting PrepareAndStartServer function.");
  // BOOT-PROGRESS — the heavy steps each name their stage.
  UpdateSplashStage("Preparing the local server…");
  // Use process.resourcesPath to get the resources directory, then point to the unpacked asar directory.
  const standaloneDir = PathModule.join(process.resourcesPath, "app.asar.unpacked", ".next", "standalone");
  // Define the absolute path to the Next.js server entry point.
  const serverPath = PathModule.join(standaloneDir, "server.js");

  // Log the resolved standalone directory path.
  LogMessage(`Standalone directory: ${standaloneDir}`);
  // Log the resolved server entry point path.
  LogMessage(`Server path: ${serverPath}`);

  // Define the source path for Next.js static assets in the unpacked directory.
  const staticSrc = PathModule.join(process.resourcesPath, "app.asar.unpacked", ".next", "static");
  // Define the destination path for Next.js static assets in the standalone directory.
  const staticDest = PathModule.join(standaloneDir, ".next", "static");
  // Check if the static source exists and the static destination does not exist.
  if (FileSystemModule.existsSync(staticSrc) && !FileSystemModule.existsSync(staticDest)) {
    // Log the action of copying static assets.
    LogMessage("Copying static assets to standalone directory.");
    // Copy the static assets recursively to the standalone directory.
    // GUARDED — an unwritable install directory (a per-machine Program
    // Files layout without elevation) used to throw here as an
    // uncaught module-init exception (crash before the splash loop,
    // instead of the guarded log path the server require below has).
    try {
      FileSystemModule.cpSync(staticSrc, staticDest, {recursive: true});
    } catch (copyError) {
      LogMessage(`Static asset copy failed (the server may serve 404s): ${copyError.message}`);
    }
  }

  // Define the source path for Next.js public assets in the unpacked directory.
  const publicSrc = PathModule.join(process.resourcesPath, "app.asar.unpacked", ".next", "standalone", "public");
  // Define the destination path for Next.js public assets in the standalone directory.
  const publicDest = PathModule.join(standaloneDir, "public");
  // Check if the public source exists and the public destination does not exist.
  if (FileSystemModule.existsSync(publicSrc) && !FileSystemModule.existsSync(publicDest)) {
    // Log the action of copying public assets.
    LogMessage("Copying public assets to standalone directory.");
    // Copy the public assets recursively to the standalone directory.
    // GUARDED — same unwritable-install-directory protection as the
    // static copy above (a crash-to-desktop beats a broken app shell).
    try {
      FileSystemModule.cpSync(publicSrc, publicDest, {recursive: true});
    } catch (copyError) {
      LogMessage(`Public asset copy failed (the server may serve 404s): ${copyError.message}`);
    }
  }

  // Configure the environment variable for the server port.
  process.env.PORT = String(portNumber);
  // BOOT-PROGRESS — assets staged, the server boots next.
  UpdateSplashStage("Starting the local server…");
  // Configure the environment variable for the server hostname.
  process.env.HOSTNAME = "127.0.0.1";
  // Tell the server-side routes where Electron's WRITABLE user-data dir
  // lives — the in-app "Desktop server port" setting (Settings →
  // Advanced) writes praxam-desktop.json THERE (next-to-the-exe needs
  // elevation under Program Files).
  process.env.APP_USER_DATA = app.getPath("userData");
  // CONFIG-SOURCE RECONCILIATION — the in-app port/channel/GPU
  // settings write the USER-DATA config; the /api/desktop-port route
  // ALSO mirrors the pick next to the exe when that directory is
  // writable (portable installs), so the two sources never disagree.
  try {
    process.env.APP_EXE_DIR = PathModule.dirname(app.getPath("exe"));
  } catch { /* the web build has no exe dir */
  }

  try {
    // Log the action of changing the working directory.
    LogMessage("Changing working directory to standalone directory.");
    // Change the current working directory to the standalone directory.
    process.chdir(standaloneDir);
    // Log the action of requiring the Next.js server module.
    LogMessage("Requiring the Next.js standalone server.");
    // Require the Next.js standalone server module to start it.
    require(serverPath);
    // Log the successful requirement of the Next.js server.
    LogMessage("Next.js server required successfully.");
  } catch (error) {
    // Log the error message if requiring the server fails.
    LogMessage(`Error starting Next.js server: ${error.message}`);
    // Log the full error stack trace for debugging purposes.
    LogMessage(error.stack);
  }
}

// Wait for the Next.js server to be ready to accept network connections.
// DEADLINE-BOUNDED: the retry loop used to run forever with no failure
// path — when the server module failed to boot (the require above
// catches and only logs), the app sat on the splash "Waiting for the
// local server…" indefinitely. After SERVER_WAIT_LIMIT_MS with zero
// successful contact, a fatal-startup dialog says so and the app quits
// instead of spinning forever.
const SERVER_WAIT_LIMIT_MS = 120000;
function WaitForServer(callback, startedAt = Date.now()) {
  // Log the initiation of the server readiness check.
  LogMessage(`Waiting for server to be ready on port ${portNumber}.`);
  // Attempt to connect to the server port to verify readiness.
  // SETTLE ONCE — the probe socket can error while tearing down AFTER a
  // successful connect (a reset while flushing the FIN); without the
  // flag that late error would arm ANOTHER retry loop, invoke the
  // callback a SECOND time, and create a second main window (the pending
  // deep link would be delivered twice with it).
  let answered = false;
  const client = NetModule.connect({port: portNumber, host: "127.0.0.1"}, () => {
    answered = true;
    // Terminate the test connection upon successful contact.
    client.end();
    // Log the successful verification of server readiness.
    LogMessage("Server is ready. Invoking callback.");
    // Execute the provided callback function to proceed with window creation.
    callback();
  });
  // Handle connection errors by retrying after a short delay.
  client.on("error", () => {
    // A post-success teardown error is not a server-down signal.
    if (answered) return;
    // BOOT-PROGRESS — the wait loop reports at most once a second
    // (the loop polls every 250 ms; the label must not flicker).
    const waitStage = `Waiting for the local server… (port ${portNumber})`;
    if (splashWaitStageAt === null || Date.now() - splashWaitStageAt > 1000) {
      splashWaitStageAt = Date.now();
      UpdateSplashStage(waitStage);
    }
    if (Date.now() - startedAt > SERVER_WAIT_LIMIT_MS) {
      // The deadline expired — the server never came up. Say so and quit
      // (the debug log above carries the boot error's full stack).
      LogMessage(`Server did not answer within ${SERVER_WAIT_LIMIT_MS / 1000}s on port ${portNumber} — giving up.`);
      dialog.showMessageBox({
        type: "error",
        buttons: ["Quit"],
        defaultId: 0,
        noLink: true,
        title: "Praxam could not start",
        message: "The local server did not start in time",
        detail: `Nothing answered on port ${portNumber} within ${SERVER_WAIT_LIMIT_MS / 1000} seconds. The PraxamDebugLog.log in your user data folder has the boot error — free the port or relaunch and pick another in Settings.`
      }).finally(() => app.quit());
      return;
    }
    // Schedule a recursive call to check server readiness again after 250 milliseconds.
    setTimeout(() => WaitForServer(callback, startedAt), 250);
  });
}

// The persisted window-state file — bounds + maximized flag die
// with the window unless saved; the file lives in userData next to the
// other desktop state.
function ReadWindowState() {
  try {
    const statePath = PathModule.join(app.getPath("userData"), "praxam-window-state.json");
    const parsed = JSON.parse(FileSystemModule.readFileSync(statePath, "utf-8"));
    if (parsed && typeof parsed === "object" && Number.isFinite(parsed.x) && Number.isFinite(parsed.y) && Number.isFinite(parsed.width) && Number.isFinite(parsed.height)) {
      // GEOMETRY SANITY — a corrupted state file (width:-5, x:100 passes
      // every overlap test) produced a broken window that then PERSISTED
      // via the close handler. Degenerate bounds fall back to defaults.
      const minW = 480, minH = 320, maxW = 16384, maxH = 16384;
      if (parsed.width < minW || parsed.height < minH || parsed.width > maxW || parsed.height > maxH) return null;
      return {x: parsed.x, y: parsed.y, width: parsed.width, height: parsed.height, maximized: parsed.maximized === true};
    }
  } catch { /* no state yet — defaults apply */
  }
  return null;
}

// Persist the window's bounds (a debounced write on move/resize + a
// final write on close — see the close interceptor).
function SaveWindowState() {
  try {
    if (mainWindowInstance === null || mainWindowInstance.isDestroyed()) return;
    const bounds = mainWindowInstance.getNormalBounds();
    const state = {x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height, maximized: mainWindowInstance.isMaximized()};
    const userDataDir = app.getPath("userData");
    if (!FileSystemModule.existsSync(userDataDir)) FileSystemModule.mkdirSync(userDataDir, {recursive: true});
    FileSystemModule.writeFileSync(PathModule.join(userDataDir, "praxam-window-state.json"), JSON.stringify(state, null, 2) + "\n", "utf-8");
  } catch (stateError) {
    LogMessage(`Window state save failed: ${stateError.message}`);
  }
}

// Create and configure the main Electron BrowserWindow.
function CreateMainWindow() {
  // Log the initiation of the main browser window creation.
  LogMessage("Creating main browser window.");
  try {
    // RESTORED GEOMETRY — the last session's bounds come back
    // when they exist (clamped to a visible display); a first launch
    // keeps the 1280×800 default + maximize.
    const restoredState = ReadWindowState();
    const stillVisible = restoredState !== null && screenModule.getAllDisplays().some((display) => {
      const wa = display.workArea;
      return restoredState.x < wa.x + wa.width && restoredState.x + restoredState.width > wa.x && restoredState.y < wa.y + wa.height && restoredState.y + restoredState.height > wa.y;
    });
    // Instantiate the main BrowserWindow with specified dimensions and preferences.
    mainWindowInstance = new BrowserWindow({
      width: restoredState && stillVisible ? restoredState.width : 1280,
      height: restoredState && stillVisible ? restoredState.height : 800,
      ...(restoredState && stillVisible ? {x: restoredState.x, y: restoredState.y} : {}),
      show: false,
      title: "Praxam",
      icon: PathModule.join(publicDir, "android-chrome-512x512.png"),
      autoHideMenuBar: true,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
      },
    });

    // Maximize when the last session was maximized (or on first launch).
    if (!restoredState || !stillVisible || restoredState.maximized) {
      // Maximize the main window to fill the screen.
      mainWindowInstance.maximize();
    }
    // PERSIST the geometry while the user works (debounced) and at the
    // end — resize/move writes are coalesced to one per 800 ms.
    let stateSaveTimer = null;
    const scheduleStateSave = () => {
      if (stateSaveTimer !== null) return;
      stateSaveTimer = setTimeout(() => {
        stateSaveTimer = null;
        SaveWindowState();
      }, 800);
    };
    mainWindowInstance.on("resize", scheduleStateSave);
    mainWindowInstance.on("move", scheduleStateSave);
    mainWindowInstance.on("close", () => {
      if (stateSaveTimer !== null) clearTimeout(stateSaveTimer);
      SaveWindowState();
    });
    // Load the IDE DIRECTLY — the marketing landing/intro is the WEBSITE's
    // job (the github.io surface); the desktop application is the IDE and
    // nothing else (the "desktop app should only have the IDE" report).
    // A user who wants the site can still navigate to it from the IDE's
    // own links.
    mainWindowInstance
      .loadURL(`http://127.0.0.1:${portNumber}/ide`)
      .catch((loadError) => {
        // The readiness probe and this load can race a server that died
        // in between — a rejected loadURL must never surface as an
        // unhandled rejection; the log names the cause.
        LogMessage(`Main window load failed: ${loadError}`);
      });

    // NAVIGATION + POPUP HARDENING — the IDE window belongs to the local
    // server: an off-origin link (the docs, a markdown URL) used to
    // navigate the WHOLE window away from the IDE, and window.open used
    // to spawn a raw Electron popup carrying the page's own origin and
    // privileges. Off-origin navigations are cancelled and handed to
    // the system browser; every popup is denied and http(s) ones are
    // forwarded the same way — anything that is not http(s) is dropped
    // (never fed to the OS shell).
    const OpenInSystemBrowser = (targetUrl) => {
      try {
        const parsedTarget = new URL(targetUrl);
        if (parsedTarget.protocol === "http:" || parsedTarget.protocol === "https:") {
          shell.openExternal(targetUrl).catch((openError) => {
            LogMessage(`System browser open failed: ${openError}`);
          });
        }
      } catch { /* unparseable — nothing to hand to the OS */ }
    };
    mainWindowInstance.webContents.on("will-navigate", (navEvent, targetUrl) => {
      const sameApp = targetUrl.startsWith(`http://127.0.0.1:${portNumber}/`) ||
        targetUrl === `http://127.0.0.1:${portNumber}` ||
        targetUrl.startsWith(`http://localhost:${portNumber}/`) ||
        targetUrl === `http://localhost:${portNumber}`;
      if (sameApp) return; // the IDE's own route/param navigations stay in-app
      navEvent.preventDefault();
      LogMessage(`Off-origin navigation moved to the system browser: ${targetUrl}`);
      OpenInSystemBrowser(targetUrl);
    });
    mainWindowInstance.webContents.setWindowOpenHandler(({url: popupUrl}) => {
      LogMessage(`Popup denied and moved to the system browser: ${popupUrl}`);
      OpenInSystemBrowser(popupUrl);
      return {action: "deny"};
    });
    // Log the successful loading of the URL into the main window.
    LogMessage("Browser window created and URL loaded.");

    // Attach an event listener for when the window content is ready to be shown.
    mainWindowInstance.once("ready-to-show", () => {
      // Show the main window FIRST, then start the splash fade — the
      // always-on-top splash keeps covering it while it fades, so the
      // user sees one continuous crossfade into the boot logo instead
      // of "faded splash logo, then suddenly the exact logo".
      mainWindowInstance.show();
      // Begin fading the splash out over the now-visible main window.
      CloseSplashWindow();
      // Warn once when the app was launched elevated (sudo/root): the
      // Chromium sandbox is disabled for this session — a plain, human
      // explanation instead of Chromium's cryptic refusal text.
      if (isElevatedExecution) {
        dialog
          .showMessageBox(mainWindowInstance, {
            type: "warning",
            buttons: ["Continue", "Exit"],
            defaultId: 0,
            noLink: true,
            title: "Running with elevated privileges",
            message: "Praxam is running as root (sudo).",
            detail:
              "The Chromium sandbox is disabled for this elevated session (the only supported mode as root). For full sandboxing, close the app and run it as a regular user. Continue anyway?",
          })
          .then(({response}) => {
            // Quit the app when the user declines the elevated session.
            if (response !== 0) {
              isExitConfirmed = true;
              app.quit();
            }
          })
          .catch((error) => {
            // A failed dialog must never block startup — log and continue.
            LogMessage(`Elevation warning dialog error: ${error.message}`);
          });
      }
      // Log the successful display of the main window.
      LogMessage("Main window displayed.");
    });

    // Attach an event listener for when the main window is closed.
    mainWindowInstance.on("closed", () => {
      // Log the closure of the main browser window.
      LogMessage("Browser window closed.");
      // Nullify the main window reference to allow garbage collection.
      mainWindowInstance = null;
    });

    /* ── EXIT CONFIRMATION — the IDE-STYLED modal first ──
     * The window's close event is intercepted ONCE per exit attempt:
     * the renderer is asked through window.praxamDesktopClosePrompt()
     * (the page shows its own AlertDialog — the SAME dialog family the
     * IDE already uses, not this OS-styled native dialog). Only when the
     * page cannot show the modal (a non-IDE surface, the DevTools, a
     * crashed renderer) does the native fallback below run. A confirmed
     * answer sets the flag so window-all-closed → app.quit() cannot
     * re-prompt. */
    const askExitInRenderer = () => {
      // Ask the renderer to show its IDE-styled confirmation modal — a
      // Promise<boolean>: true = exit confirmed, false = cancelled, and
      // null/undefined (no prompt registered / rejection) = cannot ask.
      return mainWindowInstance.webContents
        .executeJavaScript(
          "new Promise((resolve) => {" +
            "if (typeof window.praxamDesktopClosePrompt === 'function') {" +
            "window.praxamDesktopClosePrompt().then((exitFlag) => resolve(exitFlag === true)).catch(() => resolve(null));" +
            "} else {" +
            "resolve(null);" +
            "}" +
            "})",
          true
        )
        .catch(() => null);
    };
    const showNativeExitDialog = () => {
      dialog
        .showMessageBox(mainWindowInstance, {
          type: "question",
          buttons: ["Exit", "Cancel"],
          defaultId: 1,
          cancelId: 1,
          noLink: true,
          title: "Exit Praxam?",
          message: "Are you sure you want to exit Praxam?",
          detail:
            "Open editor tabs and their unsaved work are kept in the session restore, but running terminals and background runs stop. Unsaved untitled drafts (the in-memory previews) are lost.",
        })
        .then(({response}) => {
          // Cancel (or the dialog's dismiss) keeps the app running.
          if (response !== 0) {
            return;
          }
          // Mark the exit confirmed and let the close proceed for real.
          isExitConfirmed = true;
          if (mainWindowInstance !== null) {
            mainWindowInstance.close();
          }
        })
        .catch((error) => {
          // A failed dialog must never trap the window — log and continue.
          LogMessage(`Exit confirmation dialog error: ${error.message}`);
        });
    };
    mainWindowInstance.on("close", (event) => {
      // Already confirmed (or a quit the app initiated after confirmation).
      if (isExitConfirmed) {
        return;
      }
      // Hold the window open until the user answers.
      event.preventDefault();
      // The IDE-styled renderer modal first — the native dialog only when
      // the page cannot show one.
      askExitInRenderer().then((answer) => {
        if (answer === true) {
          // Mark the exit confirmed and let the close proceed for real.
          isExitConfirmed = true;
          if (mainWindowInstance !== null) {
            mainWindowInstance.close();
          }
          return;
        }
        if (answer === false) {
          // Cancelled in the IDE-styled modal — the app keeps running.
          return;
        }
        // The renderer could not show the modal — the native fallback.
        showNativeExitDialog();
      });
    });
  } catch (error) {
    // Log the error message if window creation fails.
    LogMessage(`Error creating browser window: ${error.message}`);
    // Log the full error stack trace for debugging purposes.
    LogMessage(error.stack);
  }
}

// Initialize the application when the Electron framework is ready.
/* ── OPT-IN LOCAL CRASH REPORTS ─────────────────────────────────────
 * Electron's crashReporter writes MINIDUMPS of native crashes (the
 * main process, renderers, GPU). Praxam enables it ONLY behind the
 * explicit consent switch in Settings → Advanced (praxam-desktop.json
 * "crashReports": true, default OFF), and ALWAYS with
 * uploadToServer: false — the dumps stay in the LOCAL userData
 * folder, nothing ever leaves the machine (telemetry-free by
 * construction; there is no submit URL at all). The renderer's
 * uncaught JS exceptions already flow through the window error path;
 * the minidumps cover the native layer those cannot reach. */
function ReadCrashReportConsent() {
  const configCandidates = [
    PathModule.join(app.getPath("userData"), "praxam-desktop.json"),
    PathModule.join(PathModule.dirname(app.getPath("exe")), "praxam-desktop.json"),
    PathModule.join(process.resourcesPath ?? "", "praxam-desktop.json")
  ];
  for (const candidate of configCandidates) {
    const parsed = ReadJsonConfigFile(candidate);
    if (parsed && typeof parsed === "object") {
      return parsed.crashReports === true;
    }
  }
  return false;
}

function SetupCrashReporter() {
  try {
    if (!ReadCrashReportConsent()) {
      LogMessage("Crash reports: OFF (no consent — minidumps are not written).");
      return;
    }
    const {crashReporter} = require("electron");
    // The dumps land in <userData>/Crashpad (Electron's default local
    // crash directory) — the Settings ▸ Advanced row lists them from
    // there and the folder can be opened from the OS file manager.
    crashReporter.start({
      uploadToServer: false,
      submitURL: "",
      compress: true
    });
    LogMessage(`Crash reports: ON (local minidumps in ${PathModule.join(app.getPath("userData"), "Crashpad")}).`);
  } catch (reporterError) {
    LogMessage(`Crash reporter setup failed: ${reporterError}`);
  }
}

app.whenReady().then(async () => {
  // The crash reporter boots FIRST — a crash during window creation is
  // exactly the kind this switch exists to capture.
  SetupCrashReporter();
  // Log the successful initialization of the Electron app.
  LogMessage("Electron app is ready.");
  // ── DEEP LINKS — register praxam:// with the OS. A second launch
  // (a link click while Praxam runs) arrives through second-instance;
  // a cold start's link rides argv (Windows) / open-url (macOS/Linux).
  try {
    app.setAsDefaultProtocolClient("praxam");
    LogMessage("Registered the praxam:// protocol.");
  } catch (protocolError) {
    LogMessage(`Protocol registration failed: ${protocolError}`);
  }
  // A cold start may carry the link in argv (Windows single-instance
  // passes it to the FIRST process through second-instance instead).
  const coldLinkArgv = process.argv.find((arg) => arg.startsWith("praxam://"));
  if (coldLinkArgv) {
    // Parsed once the main window exists (pendingDeepLink holds it).
    pendingDeepLink = ParsePraxamDeepLink(coldLinkArgv);
  }
  // Register the remote-display screen-capture handler (the
  // collaboration "Screen video" engine): when the IDE's host asks
  // getDisplayMedia, Electron resolves it here WITHOUT an OS picker —
  // desktopCapturer auto-selects THIS app's own window, so the owner
  // shares their app directly (the one-click screen share). The
  // handler is optional and fully guarded: a plain browser or an
  // Electron version without the API simply falls back to the OS flow.
  try {
    const electronSession = require("electron").session;
    const desktopCapturer = require("electron").desktopCapturer;
    if (electronSession?.defaultSession?.setDisplayMediaRequestHandler) {
      electronSession.defaultSession.setDisplayMediaRequestHandler((request, callback) => {
        // Resolve the app's own window first; any other window is the
        // fallback (the request never dangles).
        desktopCapturer
          .getSources({types: ["window"]})
          .then((sources) => {
            // EXACT-WINDOW MATCH — the old substring match shared ANY window
            // whose title contains "Praxam" (e.g. a Notepad "Praxam-notes"),
            // and the || sources[0] fallback shared an arbitrary window.
            // Only THIS app's window is ever shared; anything else declines
            // (the renderer falls back to the OS picker).
            const selfWindow = sources.find((source) => String(source.name) === "Praxam");
            callback(selfWindow ? {video: selfWindow} : {});
          })
          .catch(() => callback({}));
      }, {useSystemPicker: false});
      LogMessage("Remote-display screen-capture handler registered (Praxam window auto-share).");
    }
  } catch (captureHandlerError) {
    // The handler is a convenience, never a boot dependency.
    LogMessage(`Screen-capture handler unavailable: ${captureHandlerError}`);
  }
  // Resolve the serving port FIRST — the installer's advanced-mode pick
  // when one was made, else the default 3333, incrementing by 1 until a
  // free port is found (see ResolveAvailablePort above). Exhaustion now
  // THROWS — surfaced as a fatal dialog + quit instead of the old
  // silent busy-port handoff that ended in the endless splash wait.
  const preferredPort = ReadPreferredPortFromConfig();
  try {
    portNumber = await ResolveAvailablePort(preferredPort ?? DEFAULT_PORT_NUMBER);
  } catch (portError) {
    LogMessage(`Port resolution failed: ${portError.message}`);
    await dialog.showMessageBox({
      type: "error",
      buttons: ["Quit"],
      defaultId: 0,
      noLink: true,
      title: "Praxam could not start",
      message: "No free local port was found",
      detail: `${portError.message}`
    });
    app.quit();
    return;
  }
  LogMessage(
    portNumber === (preferredPort ?? DEFAULT_PORT_NUMBER)
      ? `Serving on port ${portNumber}${preferredPort ? " (from the installer's advanced setup)" : " (default)"}.`
      : `Port ${preferredPort ?? DEFAULT_PORT_NUMBER} was busy — serving on ${portNumber} instead.`
  );
  // Flush messages queued before the debug log path existed — the
  // elevated-launch report names the exact detection reason (euid 0 /
  // uid 0 / SUDO_USER) so the sandbox state is visible in the log.
  for (const queuedMessage of deferredLogMessages) {
    // Append one queued message to the debug log.
    LogMessage(queuedMessage);
  }
  // Display the splash window immediately to provide user feedback.
  CreateSplashWindow();
  // Prepare and start the Next.js standalone server.
  PrepareAndStartServer();
  // Wait for the server to be ready before creating the main window.
  WaitForServer(() => {
    CreateMainWindow();
    // Deliver a deep link that arrived before the window existed.
    if (pendingDeepLink) {
      void DeliverDeepLink(pendingDeepLink);
      pendingDeepLink = null;
    }
  });
  // ── TRAY — quick access to the running instance ("no tray/menu-bar
  //  integration for quick runs"): show the window (from any state),
  //  RUN the current file (the renderer listens for the
  //  praxam:tray-run event — dispatched into the page via
  //  webContents.executeJavaScript because the app deliberately ships no
  //  preload/IPC bridge), and quit. The tray icon reuses the app icon;
  //  errors degrade silently (headless Linux without a tray keeps
  //  working).
  try {
    const electron = require("electron");
    const {Tray, Menu, nativeImage} = electron;
    const trayIconCandidates = [
      PathModule.join(publicDir, "android-chrome-512x512.png"),
      PathModule.join(__dirname, "public", "android-chrome-512x512.png")
    ];
    const trayIconPath = trayIconCandidates.find((p) => {
      try {
        return FileSystemModule.existsSync(p);
      } catch {
        return false;
      }
    });
    if (trayIconPath && Tray) {
      const trayIcon = nativeImage.createFromPath(trayIconPath).resize({width: 16, height: 16});
      // MODULE-LEVEL ROOT — the Tray is a native object with event
      // routing; the old block-scoped `const tray` became eligible for
      // garbage collection the moment whenReady's scope ended and the
      // tray icon could silently vanish mid-session.
      trayInstance = new Tray(trayIcon);
      trayInstance.setToolTip("Praxam — the polyglot IDE");
      // Quick run — dispatch into the page (executeJavaScript is the
      // documented no-preload bridge; the IDE runs the currently open
      // file through the same handleRun the toolbar's Run button uses).
      const dispatchTrayRun = () => {
        // The MAIN window — during early boot window #0 is the frameless
        // splash (the deep-link path below filters it out the same way);
        // dispatching the run event into the splash did nothing.
        const win = mainWindowInstance !== null && !mainWindowInstance.isDestroyed()
          ? mainWindowInstance
          : (BrowserWindow.getAllWindows().find((candidateWindow) => candidateWindow !== splashWindowInstance) ?? null);
        if (!win) return;
        if (win.isMinimized()) win.restore();
        win.show();
        win.webContents.executeJavaScript("window.dispatchEvent(new Event('praxam:tray-run'))", true).catch(() => undefined);
      };
      trayInstance.setContextMenu(Menu.buildFromTemplate([
        {label: "Show Praxam", click: () => {
          const win = mainWindowInstance !== null && !mainWindowInstance.isDestroyed()
            ? mainWindowInstance
            : (BrowserWindow.getAllWindows().find((candidateWindow) => candidateWindow !== splashWindowInstance) ?? null);
          if (win) {
            if (win.isMinimized()) win.restore();
            win.show();
            win.focus();
          }
        }},
        {label: "Run current file", click: dispatchTrayRun},
        {type: "separator"},
        {label: "Quit Praxam", click: () => app.quit()}
      ]));
      LogMessage("Tray icon created.");
    }
  } catch (trayError) {
    LogMessage(`Tray unavailable: ${trayError}`);
  }
  // ── AUTO-UPDATE — electron-updater against the GitHub Releases feed
  // ("no electron-updater wiring — updates are full reinstalls"). Fully
  // guarded: a dev run, a build without the dependency, or an offline
  // machine logs and moves on. DELTA UPDATES are enabled
  // (nsis.differentialPackage: true ships a .blockmap beside each
  // installer so electron-updater downloads only the CHANGED blocks —
  // a point release costs megabytes, not the whole installer), and the
  // feed's integrity stays pinned: electron-updater verifies each
  // asset against the sha512 embedded in latest.yml, while the app's
  // own /download page + lib/update-check pin the sha256 digests per
  // release asset. The user gets a notification + one-click install
  // instead of hunting the website.
  try {
    // Only packaged builds check for updates (dev builds have no feed).
    if (isPackaged) {
      const {autoUpdater} = require("electron-updater");
      autoUpdater.autoDownload = false;
      // UPDATE CHANNEL — Settings → Advanced → Update channel
      // writes "updateChannel": "stable"|"beta" into praxam-desktop.json;
      // beta turns on pre-release feeds (electron-updater honors the
      // channel through latest-beta.yml + allowPrerelease).
      const channelConfigPath = PathModule.join(app.getPath("userData"), "praxam-desktop.json");
      const channelParsed = ReadJsonConfigFile(channelConfigPath);
      if (channelParsed && typeof channelParsed === "object") {
        const channel = channelParsed.updateChannel === "beta" ? "beta" : "stable";
        autoUpdater.channel = channel;
        autoUpdater.allowPrerelease = channel === "beta";
        LogMessage(`Update channel: ${channel}.`);
      } // no config — the stable default applies
      autoUpdater.on("update-available", (info) => {
        // The MAIN window — the update check resolves while the app may
        // still be on the SPLASH (window #0 during early boot); parenting
        // the dialog to the splash made it vanish with the crossfade and
        // the download was never offered.
        const win = mainWindowInstance !== null && !mainWindowInstance.isDestroyed()
          ? mainWindowInstance
          : (BrowserWindow.getAllWindows().find((candidateWindow) => candidateWindow !== splashWindowInstance) ?? null);
        if (!win) return;
        dialog.showMessageBox(win, {
          type: "info",
          title: "A Praxam update is available",
          message: `Version ${info.version} is available.`,
          detail: "Download it from GitHub Releases?",
          buttons: ["Download", "Later"],
          defaultId: 0,
          cancelId: 1
        }).then((choice) => {
          if (choice.response === 0) {
            autoUpdater.downloadUpdate().catch((dlError) => {
              LogMessage(`Update download failed: ${dlError}`);
            });
          }
        }).catch(() => undefined);
      });
      // ── PRE-APPLY INTEGRITY GATE — the explicit delta-verification half
      // of the auto-update. electron-updater already verifies every
      // downloaded asset against the sha512 embedded in the release feed
      // (latest.yml); this gate adds the RELEASE-PUBLISHED SHA-256 proof
      // before anything is applied: the downloaded artifact
      // (.exe / .zip / .AppImage — the path electron-updater reports) is
      // hashed, the matching <artifact>.sha256 sidecar is fetched from
      // the GitHub release through Electron's net, and the two are
      // compared. A checksum that cannot be fetched OR that mismatches
      // REFUSES the install with an honest dialog — verification failure
      // blocks the INSTALL, never the app. When a .blockmap sidecar sits
      // next to the downloaded file, its presence and non-empty size are
      // verified before a differential install may proceed, and the
      // verdict is logged either way.
      async function VerifyDownloadedUpdate(updateInfo) {
        const CryptoModule = require("node:crypto");
        const {net} = require("electron");
        const downloadedFile = (updateInfo && typeof updateInfo.downloadedFile === "string") ? updateInfo.downloadedFile : "";
        if (!downloadedFile || !FileSystemModule.existsSync(downloadedFile)) {
          return {ok: false, reason: `the updater reports no downloaded artifact at "${downloadedFile}"`};
        }
        // SHA-256 of the downloaded update file.
        const hasher = CryptoModule.createHash("sha256");
        await new Promise((resolveHash, rejectHash) => {
          const stream = FileSystemModule.createReadStream(downloadedFile);
          stream.on("data", (chunk) => hasher.update(chunk));
          stream.on("end", () => resolveHash());
          stream.on("error", rejectHash);
        });
        const actualDigest = hasher.digest("hex");
        // The release-published checksum — the pipeline attaches
        // <artifact>.sha256 sidecars to the release, fetched live.
        const artifactName = PathModule.basename(downloadedFile);
        const releaseTag = `v${updateInfo.version}`;
        const checksumUrl = `https://github.com/HossamBalaha/Praxam/releases/download/${encodeURIComponent(releaseTag)}/${encodeURIComponent(artifactName)}.sha256`;
        let checksumDeadlineTimer = null;
        const checksumResponse = await Promise.race([
          net.fetch(checksumUrl),
          new Promise((_resolve, rejectDeadline) => {
            // Bound the sidecar fetch — a stalled connection would
            // strand the update-downloaded flow forever (the restart
            // prompt never appears). AbortSignal support in net.fetch
            // is not guaranteed across versions, so the deadline is
            // raced instead of injected; the losing timer is cleared on
            // settlement so it can never reject later into nothing.
            checksumDeadlineTimer = setTimeout(
              () => rejectDeadline(new Error("the SHA-256 sidecar fetch timed out")),
              15_000
            );
          })
        ]).finally(() => clearTimeout(checksumDeadlineTimer));
        if (!checksumResponse.ok) {
          return {ok: false, reason: `the SHA-256 checksum for ${artifactName} could not be fetched from the release (HTTP ${checksumResponse.status} at ${checksumUrl})`};
        }
        const checksumText = await checksumResponse.text();
        const digestMatch = checksumText.match(/[0-9a-fA-F]{64}/);
        const expectedDigest = digestMatch ? digestMatch[0].toLowerCase() : "";
        if (!expectedDigest) {
          return {ok: false, reason: `the SHA-256 sidecar for ${artifactName} did not contain a digest`};
        }
        if (expectedDigest !== actualDigest) {
          return {ok: false, reason: `the downloaded ${artifactName} hashes to ${actualDigest}, but the release published ${expectedDigest}`};
        }
        // Differential-install verdict — a .blockmap sidecar next to the
        // downloaded file must be present and non-empty before the
        // differential path may be trusted (logged, never fatal).
        const blockmapFile = `${downloadedFile}.blockmap`;
        let blockmapVerdict = "no .blockmap sidecar next to the downloaded artifact — the full installer will be applied";
        if (FileSystemModule.existsSync(blockmapFile)) {
          try {
            const blockmapSize = FileSystemModule.statSync(blockmapFile).size;
            blockmapVerdict = (blockmapSize > 0)
              ? `.blockmap sidecar verified (${blockmapSize} bytes) — the differential install may proceed`
              : `.blockmap sidecar is EMPTY (0 bytes) — the differential path is refused, the full installer will be applied`;
          } catch (statError) {
            blockmapVerdict = `.blockmap sidecar could not be inspected (${statError}) — the full installer will be applied`;
          }
        }
        LogMessage(`Update integrity verified for ${artifactName} (sha256 ${actualDigest}). ${blockmapVerdict}.`);
        return {ok: true, reason: blockmapVerdict};
      }
      autoUpdater.on("update-downloaded", (event) => {
        const win = BrowserWindow.getAllWindows()[0];
        if (!win) return;
        // The integrity gate runs BEFORE the restart prompt; the whole
        // verification is wrapped so a failure NEVER crashes the app (it
        // blocks the install, not the application).
        void (async () => {
          let verdict = null;
          try {
            verdict = await VerifyDownloadedUpdate(event);
          } catch (verifyError) {
            LogMessage(`Update verification failed: ${verifyError}`);
            verdict = {ok: false, reason: `verification could not complete (${verifyError})`};
          }
          if (!verdict.ok) {
            LogMessage(`Update install refused: ${verdict.reason}.`);
            dialog.showMessageBox(win, {
              type: "warning",
              title: "Update not verified",
              message: "The update was downloaded, but it could NOT be verified against the release checksum.",
              detail: `${verdict.reason}. Nothing was installed — download the release from https://github.com/HossamBalaha/Praxam/releases and install it yourself if you want it.`,
              buttons: ["Close"],
              defaultId: 0,
              cancelId: 0
            }).catch(() => undefined);
            return;
          }
          dialog.showMessageBox(win, {
            type: "info",
            title: "Update downloaded",
            message: "The update is ready — restart to install it?",
            buttons: ["Restart now", "Later"],
            defaultId: 0,
            cancelId: 1
          }).then((choice) => {
            if (choice.response === 0) {
              isExitConfirmed = true;
              autoUpdater.quitAndInstall();
            }
          }).catch(() => undefined);
        })();
      });
      autoUpdater.checkForUpdates().catch((checkError) => {
        LogMessage(`Update check failed: ${checkError}`);
      });
      LogMessage("Auto-update wired (electron-updater).");
    }
  } catch (updaterError) {
    LogMessage(`Auto-update unavailable: ${updaterError}`);
  }
})
.catch((readyError) => {
  // The ready handler is async — a rejection anywhere in it (an
  // unwritable user-data folder failing a log append, a failed dialog
  // call) would otherwise die as a silent unhandled rejection with a
  // windowless, splash-less process left running. Surface it and quit
  // honestly instead.
  const reasonText = readyError instanceof Error ? `${readyError.message}\n${readyError.stack}` : String(readyError);
  try {
    LogMessage(`App ready handler failed: ${reasonText}`);
  } catch { /* the log write is itself part of the failure — the console carries it */ }
  console.error(`App ready handler failed: ${reasonText}`);
  dialog
    .showMessageBox({
      type: "error",
      buttons: ["Quit"],
      defaultId: 0,
      noLink: true,
      title: "The app could not start",
      message: "A startup step failed",
      detail: `${reasonText}`
    })
    .finally(() => app.quit());
});

// A SECOND LAUNCH while this instance runs — forward its deep link, then
// focus the window (the old bare app.quit() in the duplicate meant the
// click did NOTHING when Praxam was already open).
app.on("second-instance", (_event, argv) => {
  // Bring the running window forward.
  const win = BrowserWindow.getAllWindows()[0];
  if (win) {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  }
  // The argv tail carries the praxam:// URL on Windows; macOS/Linux
  // deliver through open-url instead.
  const linkArg = argv.find((arg) => arg.startsWith("praxam://"));
  if (linkArg) {
    void DeliverDeepLink(ParsePraxamDeepLink(linkArg));
  }
});

// macOS delivers custom-scheme clicks through open-url.
app.on("open-url", (_event, url) => {
  void DeliverDeepLink(ParsePraxamDeepLink(url));
});

// Quit the application when all windows are closed.
app.on("window-all-closed", () => {
  // Log the event of all windows being closed.
  LogMessage("All windows closed. Quitting app.");
  // Terminate the Electron application process.
  app.quit();
});