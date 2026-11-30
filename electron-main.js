/* eslint-disable @typescript-eslint/no-require-imports */
const {app, BrowserWindow} = require("electron");
const path = require("path");
const fs = require("fs");
const net = require("net");
const {spawn} = require("child_process");

const PORT = 3000;
let mainWindow;
let serverProcess;

function prepareAndStartServer() {
  const standaloneDir = path.join(__dirname, ".next", "standalone");
  const serverPath = path.join(standaloneDir, "server.js");

  // Ensure Next.js static & public assets exist inside .next/standalone
  const staticSrc = path.join(__dirname, ".next", "static");
  const staticDest = path.join(standaloneDir, ".next", "static");
  if (fs.existsSync(staticSrc) && !fs.existsSync(staticDest)) {
    fs.cpSync(staticSrc, staticDest, {recursive: true});
  }

  const publicSrc = path.join(__dirname, "public");
  const publicDest = path.join(standaloneDir, "public");
  if (fs.existsSync(publicSrc) && !fs.existsSync(publicDest)) {
    fs.cpSync(publicSrc, publicDest, {recursive: true});
  }

  // Start the Next.js server as a child process to avoid blocking the main thread
  serverProcess = spawn("node", [serverPath], {
    cwd: standaloneDir,
    env: {...process.env, PORT: String(PORT), HOSTNAME: "127.0.0.1"},
    stdio: "inherit" // Logs server output to console for debugging
  });

  serverProcess.on("error", (err) => {
    console.error("Failed to start server:", err);
  });
}

function waitForServer(callback) {
  const client = net.connect({port: PORT, host: "127.0.0.1"}, () => {
    client.end();
    callback();
  });
  client.on("error", () => {
    setTimeout(() => waitForServer(callback), 250);
  });
}

function createWindow() {
  try {
    mainWindow = new BrowserWindow({
      width: 1280,
      height: 800,
      show: false,
      title: "Praxis",
      // Ensure icon path is absolute and correct
      icon: path.join(__dirname, "public", "android-chrome-512x512.png"),
      autoHideMenuBar: true,
      webPreferences: {
        nodeIntegration: false,
        contextIsolation: true,
      },
    });

    mainWindow.maximize();
    mainWindow.show();
    mainWindow.loadURL(`http://127.0.0.1:${PORT}`);

    mainWindow.on("closed", () => {
      mainWindow = null;
    });
  } catch (err) {
    console.error("Error creating window:", err);
  }
}

app.whenReady().then(() => {
  prepareAndStartServer();
  waitForServer(createWindow);
});

app.on("window-all-closed", () => {
  if (serverProcess) {
    serverProcess.kill();
  }
  app.quit();
});

app.on("quit", () => {
  if (serverProcess) {
    serverProcess.kill();
  }
});