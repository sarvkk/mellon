const { app, BrowserWindow, Menu, shell, dialog, nativeImage, session } = require("electron");
const { spawn } = require("node:child_process");
const fs = require("node:fs");
const path = require("node:path");
const net = require("node:net");

const isDev = process.env.ELECTRON_DEV === "1";
const PREFERRED_PORT = Number(process.env.MELLON_PORT) || 3933;
const appDir = path.resolve(__dirname, "..");
const iconCandidates = [
  path.join(appDir, "public", "brand", "app-icon.png"),
  path.join(appDir, ".next", "standalone", "public", "brand", "app-icon.png"),
];
const iconPath = iconCandidates.find((candidate) => fs.existsSync(candidate)) ?? iconCandidates[0];

app.setName("Mellon");
if (process.platform === "linux" && typeof app.setDesktopName === "function") {
  app.setDesktopName("mellon.desktop");
}

let nextProcess = null;
let mainWindow = null;
let currentUrl = null;
let currentOrigin = null;
let currentZoomFactor = 1.0;
let quitting = false;

const MIN_ZOOM = 0.7;
const MAX_ZOOM = 1.6;
const ZOOM_STEP = 0.1;

function clampZoom(value) {
  const rounded = Math.round(value * 10) / 10;
  return Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, rounded));
}

function windowStatePath() {
  return path.join(app.getPath("userData"), "window-state.json");
}

function loadWindowState() {
  try {
    const raw = JSON.parse(fs.readFileSync(windowStatePath(), "utf8"));
    return {
      width: typeof raw.width === "number" && raw.width >= 1080 ? raw.width : 1480,
      height: typeof raw.height === "number" && raw.height >= 700 ? raw.height : 940,
      x: typeof raw.x === "number" ? raw.x : undefined,
      y: typeof raw.y === "number" ? raw.y : undefined,
      maximized: Boolean(raw.maximized),
      zoomFactor:
        typeof raw.zoomFactor === "number" && Number.isFinite(raw.zoomFactor)
          ? clampZoom(raw.zoomFactor)
          : 1.0,
    };
  } catch {
    return { width: 1480, height: 940, x: undefined, y: undefined, maximized: false, zoomFactor: 1.0 };
  }
}

function saveWindowState(win) {
  if (!win || win.isDestroyed()) return;
  try {
    const maximized = win.isMaximized();
    const bounds = maximized ? win.getNormalBounds() : win.getBounds();
    fs.writeFileSync(
      windowStatePath(),
      JSON.stringify({ ...bounds, maximized, zoomFactor: currentZoomFactor }, null, 2),
      "utf8",
    );
  } catch {
    // ignore disk errors
  }
}

function setAppZoom(nextFactor) {
  currentZoomFactor = clampZoom(nextFactor);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.setZoomFactor(currentZoomFactor);
    saveWindowState(mainWindow);
  }
}

function tryBindPort(port) {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(port, "127.0.0.1", () => {
      const address = server.address();
      const boundPort = typeof address === "object" && address ? address.port : port;
      server.close(() => resolve(boundPort));
    });
  });
}

async function getPreferredPort(preferred) {
  // Prefer a deterministic loopback port so Chromium's origin-scoped localStorage
  // survives Electron restarts; fall back to an ephemeral port only if occupied.
  try {
    return await tryBindPort(preferred);
  } catch {
    return tryBindPort(0);
  }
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
  const args = isDev
    ? [nextBin, "dev", "--turbopack", "--port", String(port), "--hostname", "127.0.0.1"]
    : [path.join(appDir, ".next", "standalone", "server.js")];

  nextProcess = spawn(process.execPath, args, {
    // Production runs the self-contained standalone server from its own folder;
    // dev keeps the repo root so Turbopack watches project files.
    cwd: isDev ? appDir : path.join(appDir, ".next", "standalone"),
    env: {
      ...process.env,
      ELECTRON_RUN_AS_NODE: "1",
      NODE_ENV: isDev ? "development" : "production",
      NEXT_TELEMETRY_DISABLED: "1",
      ...(isDev ? {} : { PORT: String(port), HOSTNAME: "127.0.0.1" }),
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
  const proc = nextProcess;
  nextProcess = null;
  if (!proc || proc.exitCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(killTimer);
      resolve();
    };
    proc.once("exit", finish);
    const killTimer = setTimeout(() => {
      if (proc.exitCode === null) {
        try {
          proc.kill("SIGKILL");
        } catch {
          // ignore
        }
      }
      finish();
    }, 2500);
    try {
      proc.kill("SIGTERM");
    } catch {
      finish();
    }
  });
}

function createWindow(url) {
  const appIcon = nativeImage.createFromPath(iconPath);
  const state = loadWindowState();
  mainWindow = new BrowserWindow({
    width: state.width,
    height: state.height,
    x: state.x,
    y: state.y,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: "#12151a",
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

  if (state.maximized) {
    mainWindow.maximize();
  }
  currentZoomFactor = state.zoomFactor;

  mainWindow.webContents.on("dom-ready", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.setZoomFactor(currentZoomFactor);
    }
  });
  mainWindow.webContents.on("did-finish-load", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.setZoomFactor(currentZoomFactor);
    }
  });

  // Single authoritative handler for Ctrl/Cmd + (+ / = / - / _ / 0) and Numpad zoom.
  // Menu items below set registerAccelerator: false so a single keypress never double-zooms.
  mainWindow.webContents.on("before-input-event", (event, input) => {
    if (input.type !== "keyDown") return;
    const mod = process.platform === "darwin" ? input.meta : input.control;
    if (!mod || input.alt) return;
    const isZoomIn =
      input.key === "=" ||
      input.key === "+" ||
      input.key === "Add" ||
      input.code === "Equal" ||
      input.code === "NumpadAdd";
    const isZoomOut =
      input.key === "-" ||
      input.key === "_" ||
      input.key === "Subtract" ||
      input.code === "Minus" ||
      input.code === "NumpadSubtract";
    const isZoomReset =
      input.key === "0" ||
      input.code === "Digit0" ||
      input.code === "Numpad0";

    if (isZoomIn) {
      event.preventDefault();
      setAppZoom(currentZoomFactor + ZOOM_STEP);
    } else if (isZoomOut) {
      event.preventDefault();
      setAppZoom(currentZoomFactor - ZOOM_STEP);
    } else if (isZoomReset) {
      event.preventDefault();
      setAppZoom(1.0);
    }
  });

  mainWindow.once("ready-to-show", () => mainWindow?.show());
  mainWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    if (target.startsWith("http://") || target.startsWith("https://")) {
      shell.openExternal(target);
    }
    return { action: "deny" };
  });

  // Prevent top-level navigation away from the local Mellon server.
  mainWindow.webContents.on("will-navigate", (event, target) => {
    try {
      const targetOrigin = new URL(target).origin;
      if (currentOrigin && targetOrigin === currentOrigin) return;
    } catch {
      // fall through and block
    }
    event.preventDefault();
    if (target.startsWith("http://") || target.startsWith("https://")) {
      shell.openExternal(target);
    }
  });

  mainWindow.on("close", () => saveWindowState(mainWindow));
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
        {
          label: "Actual Size",
          accelerator: "CmdOrCtrl+0",
          registerAccelerator: false,
          click: () => setAppZoom(1.0),
        },
        {
          label: "Zoom In",
          accelerator: "CmdOrCtrl+Plus",
          registerAccelerator: false,
          click: () => setAppZoom(currentZoomFactor + ZOOM_STEP),
        },
        {
          label: "Zoom Out",
          accelerator: "CmdOrCtrl+-",
          registerAccelerator: false,
          click: () => setAppZoom(currentZoomFactor - ZOOM_STEP),
        },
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
    // Deny Chromium permissions (camera, mic, geolocation, notifications, etc.) by default.
    session.defaultSession.setPermissionRequestHandler((_wc, _permission, callback) => {
      callback(false);
    });
    session.defaultSession.setPermissionCheckHandler(() => false);

    buildMenu();
    try {
      const port = await getPreferredPort(PREFERRED_PORT);
      currentOrigin = `http://127.0.0.1:${port}`;
      currentUrl = currentOrigin;
      startNextServer(port);
      await waitForServer(currentUrl);
      createWindow(currentUrl);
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
    if (BrowserWindow.getAllWindows().length === 0 && currentUrl) {
      createWindow(currentUrl);
    }
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  app.on("before-quit", (event) => {
    if (quitting) return;
    quitting = true;
    event.preventDefault();
    stopNextServer().finally(() => app.exit(0));
  });

  process.on("exit", () => {
    if (nextProcess && nextProcess.exitCode === null) {
      try {
        nextProcess.kill("SIGKILL");
      } catch {
        // ignore
      }
    }
  });
}
