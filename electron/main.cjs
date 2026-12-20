const { app, BrowserWindow, Menu, shell, dialog, nativeImage } = require("electron");
const { spawn } = require("node:child_process");
const path = require("node:path");
const net = require("node:net");

const isDev = process.env.ELECTRON_DEV === "1";
const appDir = path.resolve(__dirname, "..");
const iconPath = path.join(appDir, "public", "brand", "app-icon.png");

app.setName("Mellon");
if (process.platform === "linux" && typeof app.setDesktopName === "function") {
  app.setDesktopName("mellon.desktop");
}

let nextProcess = null;
let mainWindow = null;
let quitting = false;

function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const address = server.address();
      const port = typeof address === "object" && address ? address.port : 0;
      server.close(() => resolve(port));
    });
  });
}

async function waitForServer(url, timeoutMs = 90000) {
  const started = Date.now();
  let lastError = "";
  while (Date.now() - started < timeoutMs) {
    if (nextProcess && nextProcess.exitCode !== null) {
      throw new Error(`Next.js exited early with code ${nextProcess.exitCode}. ${lastError}`);
    }
    try {
      const res = await fetch(url, { method: "GET" });
      if (res.ok) return;
      lastError = `HTTP ${res.status}`;
    } catch (err) {
      lastError = err instanceof Error ? err.message : String(err);
    }
    await new Promise((r) => setTimeout(r, 350));
  }
  throw new Error(`Timed out waiting for ${url}: ${lastError}`);
}

function startNextServer(port) {
  const nextBin = path.join(appDir, "node_modules", "next", "dist", "bin", "next");
  const args = [nextBin, isDev ? "dev" : "start", "--port", String(port), "--hostname", "127.0.0.1"];
  if (isDev) args.push("--turbopack");

  nextProcess = spawn(process.execPath, args, {
    cwd: appDir,
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      NODE_ENV: isDev ? "development" : "production",
      NEXT_TELEMETRY_DISABLED: "1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  const log = (chunk) => {
    const text = chunk.toString("utf8").trimEnd();
    if (text) console.log(`[next] ${text}`);
  };
  nextProcess.stdout.on("data", log);
  nextProcess.stderr.on("data", log);
  nextProcess.on("error", (err) => console.error("[next] spawn error:", err));

  return nextProcess;
}

function stopNextServer() {
  if (!nextProcess || nextProcess.exitCode !== null) return;
  try {
    nextProcess.kill("SIGTERM");
  } catch {
    // ignore
  }
  nextProcess = null;
}

function createWindow(url) {
  const appIcon = nativeImage.createFromPath(iconPath);
  mainWindow = new BrowserWindow({
    width: 1480,
    height: 940,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: "#000000",
    title: "Mellon",
    icon: appIcon.isEmpty() ? iconPath : appIcon,
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    if (target.startsWith("http://") || target.startsWith("https://")) {
      shell.openExternal(target);
    }
    return { action: "deny" };
  });

  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  if (isDev) mainWindow.webContents.openDevTools({ mode: "detach" });

  mainWindow.loadURL(url);
}

function buildMenu() {
  const template = [
    ...(process.platform === "darwin"
      ? [{ role: "appMenu", submenu: [{ role: "about" }, { type: "separator" }, { role: "quit" }] }]
      : []),
    {
      label: "Mellon",
      submenu: [
        { role: "reload", accelerator: "CmdOrCtrl+R" },
        { role: "forceReload" },
        { role: "toggleDevTools", accelerator: "CmdOrCtrl+Shift+I" },
        { type: "separator" },
        { role: "resetZoom" },
        { role: "zoomIn" },
        { role: "zoomOut" },
        { type: "separator" },
        { role: "quit", accelerator: "CmdOrCtrl+Q" },
      ],
    },
    {
      label: "Edit",
      submenu: [
        { role: "undo" },
        { role: "redo" },
        { type: "separator" },
        { role: "cut" },
        { role: "copy" },
        { role: "paste" },
        { role: "selectAll" },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on("second-instance", () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    buildMenu();
    let port = 3933;
    try {
      port = await getFreePort();
      const url = `http://127.0.0.1:${port}`;
      startNextServer(port);
      await waitForServer(url);
      createWindow(url);
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      dialog.showErrorBox(
        "Mellon failed to start",
        `${message}\n\nTry running "pnpm build" before "pnpm app", or "pnpm app:dev" for development mode.`,
      );
      app.quit();
    }
  });

  app.on("activate", () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      app.relaunch();
      app.exit(0);
    }
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  app.on("before-quit", () => {
    if (quitting) return;
    quitting = true;
    stopNextServer();
  });

  process.on("exit", stopNextServer);
}
