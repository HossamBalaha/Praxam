/* eslint-disable @typescript-eslint/no-require-imports */
const {app, BrowserWindow} = require("electron");
const PathModule = require("node:path");
const FileSystemModule = require("node:fs");
const NetModule = require("node:net");

// Define the port number for the Next.js server.
const portNumber = 3000;
// Declare the variable for the main browser window instance.
let mainWindowInstance = null;
// Declare the variable for the splash browser window instance.
let splashWindowInstance = null;

// Determine if the app is running in a packaged state or development environment.
const isPackaged = app.isPackaged;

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
const logFilePath = PathModule.join(app.getPath("userData"), "PraxisDebugLog.log");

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
    const splashHtml = `<html><head><style>html,body{margin:0;padding:0;width:100%;height:100%;background:transparent;display:flex;align-items:center;justify-content:center;overflow:hidden;}img{max-width:100%;max-height:100%;object-fit:contain;-webkit-user-select:none;user-select:none;pointer-events:none;}</style></head><body><img src="${imageDataUri}" alt="Praxis"></body></html>`;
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

// Close and destroy the splash window instance safely.
function CloseSplashWindow() {
  // Check if the splash window instance currently exists.
  if (splashWindowInstance !== null) {
    // Close the splash window.
    splashWindowInstance.close();
    // Nullify the reference to allow garbage collection.
    splashWindowInstance = null;
    // Log the successful closure of the splash window.
    LogMessage("Splash window closed.");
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
      title: "Praxis",
      icon: PathModule.join(publicDir, "android-chrome-512x512.png"),
      autoHideMenuBar: true,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
      },
    });

    // Maximize the main window to fill the screen.
    mainWindowInstance.maximize();
    // Load the Next.js application URL into the main window.
    mainWindowInstance.loadURL(`http://127.0.0.1:${portNumber}`);
    // Log the successful loading of the URL into the main window.
    LogMessage("Browser window created and URL loaded.");

    // Attach an event listener for when the window content is ready to be shown.
    mainWindowInstance.once("ready-to-show", () => {
      // Close the splash window now that the main window is ready.
      CloseSplashWindow();
      // Display the main window to the user.
      mainWindowInstance.show();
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
  } catch (error) {
    // Log the error message if window creation fails.
    LogMessage(`Error creating browser window: ${error.message}`);
    // Log the full error stack trace for debugging purposes.
    LogMessage(error.stack);
  }
}

// Initialize the application when the Electron framework is ready.
app.whenReady().then(() => {
  // Log the successful initialization of the Electron app.
  LogMessage("Electron app is ready.");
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