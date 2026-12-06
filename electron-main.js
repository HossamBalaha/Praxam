/* eslint-disable @typescript-eslint/no-require-imports */
const {app, BrowserWindow, dialog} = require("electron");
const PathModule = require("node:path");
const FileSystemModule = require("node:fs");
const NetModule = require("node:net");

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
 *  by 1 until one answers (or the attempt budget runs out — the
 *  default then carries and the server reports its own bind error). */
async function ResolveAvailablePort() {
  for (let attempt = 0; attempt < MAX_PORT_ATTEMPTS; attempt += 1) {
    const candidatePort = DEFAULT_PORT_NUMBER + attempt;
    if (await IsPortAvailable(candidatePort)) {
      return candidatePort;
    }
  }
  return DEFAULT_PORT_NUMBER;
}

// The resolved port (assigned before the server boots — see the
// app-whenReady handler below).
let portNumber = DEFAULT_PORT_NUMBER;
// Declare the variable for the main browser window instance.
let mainWindowInstance = null;
// Declare the variable for the splash browser window instance.
let splashWindowInstance = null;
// True once the user CONFIRMED exiting (the close interceptor asks
// "are you sure?" — see the window close handler below).
let isExitConfirmed = false;

// Determine if the app is running in a packaged state or development environment.
const isPackaged = app.isPackaged;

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
// Queue log messages produced before the debug log file path exists.
const deferredLogMessages = [];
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

// Terminate immediately if another instance already holds the lock.
if (!hasInstanceLock) {
  // Exit the current duplicate process to avoid port collisions.
  app.quit();
}

// Define the log file path in the user data directory for debugging packaged apps.
const logFilePath = PathModule.join(app.getPath("userData"), "PraxamDebugLog.log");

// Append a message to the debug log file with a timestamp.
function LogMessage(message) {
  // Generate the current ISO timestamp.
  const timestamp = new Date().toISOString();
  // Format the log entry string with the timestamp and message.
  const logEntry = `[${timestamp}] ${message}\n`;
  // Append the formatted log entry to the log file synchronously.
  FileSystemModule.appendFileSync(logFilePath, logEntry);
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
    const splashHtml = `<html><head><style>html,body{margin:0;padding:0;width:100%;height:100%;background:transparent;display:flex;align-items:center;justify-content:center;overflow:hidden;}img{max-width:100%;max-height:100%;object-fit:contain;-webkit-user-select:none;user-select:none;pointer-events:none;opacity:0;transform:scale(0.94);animation:splashIn 280ms ease-out 40ms forwards;}@keyframes splashIn{to{opacity:1;transform:scale(1);}}@media (prefers-reduced-motion:reduce){img{animation:none;opacity:1;transform:none;}}</style></head><body><img src="${imageDataUri}" alt="Praxam"></body></html>`;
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
    // Load the in-memory transparent HTML document into the splash window.
    splashWindowInstance.loadURL(`data:text/html;charset=utf-8,${encodeURIComponent(splashHtml)}`);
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
      // Check again — the window may already be gone.
      if (splashWindowInstance !== null) {
        // Close the splash window.
        splashWindowInstance.close();
        // Nullify the reference to allow garbage collection.
        splashWindowInstance = null;
        // Log the successful closure of the splash.
        LogMessage("Splash window closed.");
      }
    }, 320);
  }
}

// Prepare the Next.js standalone directory and start the server.
function PrepareAndStartServer() {
  // Log the initiation of the server preparation function.
  LogMessage("Starting PrepareAndStartServer function.");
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
    FileSystemModule.cpSync(staticSrc, staticDest, {recursive: true});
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
    FileSystemModule.cpSync(publicSrc, publicDest, {recursive: true});
  }

  // Configure the environment variable for the server port.
  process.env.PORT = String(portNumber);
  // Configure the environment variable for the server hostname.
  process.env.HOSTNAME = "127.0.0.1";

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
function WaitForServer(callback) {
  // Log the initiation of the server readiness check.
  LogMessage(`Waiting for server to be ready on port ${portNumber}.`);
  // Attempt to connect to the server port to verify readiness.
  const client = NetModule.connect({port: portNumber, host: "127.0.0.1"}, () => {
    // Terminate the test connection upon successful contact.
    client.end();
    // Log the successful verification of server readiness.
    LogMessage("Server is ready. Invoking callback.");
    // Execute the provided callback function to proceed with window creation.
    callback();
  });
  // Handle connection errors by retrying after a short delay.
  client.on("error", () => {
    // Schedule a recursive call to check server readiness again after 250 milliseconds.
    setTimeout(() => WaitForServer(callback), 250);
  });
}

// Create and configure the main Electron BrowserWindow.
function CreateMainWindow() {
  // Log the initiation of the main browser window creation.
  LogMessage("Creating main browser window.");
  try {
    // Instantiate the main BrowserWindow with specified dimensions and preferences.
    mainWindowInstance = new BrowserWindow({
      width: 1280,
      height: 800,
      show: false,
      title: "Praxam",
      icon: PathModule.join(publicDir, "android-chrome-512x512.png"),
      autoHideMenuBar: true,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
      },
    });

    // Maximize the main window to fill the screen.
    mainWindowInstance.maximize();
    // Load the IDE DIRECTLY — the marketing landing/intro is the WEBSITE's
    // job (the github.io surface); the desktop application is the IDE and
    // nothing else (the "desktop app should only have the IDE" report).
    // A user who wants the site can still navigate to it from the IDE's
    // own links.
    mainWindowInstance.loadURL(`http://127.0.0.1:${portNumber}/ide`);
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
app.whenReady().then(async () => {
  // Log the successful initialization of the Electron app.
  LogMessage("Electron app is ready.");
  // Register the remote-display screen-capture handler (the
  // collaboration "Screen video" engine): when the IDE's host asks
  // getDisplayMedia, Electron resolves it here WITHOUT an OS picker —
  // desktopCapturer auto-selects THIS app's own window, so the owner
  // shares their app seamlessly (the one-click screen share). The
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
            const selfWindow = sources.find((source) => String(source.name).includes("Praxam")) || sources[0];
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
  // Resolve the serving port FIRST — default 3333, incrementing by 1
  // until a free port is found (see ResolveAvailablePort above).
  portNumber = await ResolveAvailablePort();
  LogMessage(
    portNumber === DEFAULT_PORT_NUMBER
      ? `Serving on the default port ${portNumber}.`
      : `Default port ${DEFAULT_PORT_NUMBER} was busy — serving on ${portNumber} instead.`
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
  WaitForServer(CreateMainWindow);
});

// Quit the application when all windows are closed.
app.on("window-all-closed", () => {
  // Log the event of all windows being closed.
  LogMessage("All windows closed. Quitting app.");
  // Terminate the Electron application process.
  app.quit();
});