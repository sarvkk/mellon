const {
  app,
  BrowserWindow,
  Menu,
  Tray,
  globalShortcut,
  clipboard,
  screen,
  shell,
  dialog,
  nativeImage,
  session,
  ipcMain,
  Notification,
} = require("electron");
const crypto = require("node:crypto");
const { spawn, execFileSync } = require("node:child_process");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const { hydrateMacProcessPath } = require("./mac-env.cjs");
const {
  createReadySignalDetector,
  tryBindPort,
  waitForServer,
  createBootReadinessGate,
} = require("./readiness.cjs");

// Hydrate PATH early on macOS so Finder-launched apps discover Homebrew and user ACP CLIs.
hydrateMacProcessPath();

// Electron selects its display backend before this file runs. A late Ozone
// switch can put the GPU process on X11 while the window uses Wayland.
// Set any explicit backend on the executable command line (see launch.cjs).

function loadOrCreateLocalSessionToken() {
  const mellonHome = (process.env.MELLON_HOME || "").trim() || path.join(os.homedir(), ".mellon");
  const tokenPath = path.join(mellonHome, "session-token");
  try {
    const existing = fs.readFileSync(tokenPath, "utf8").trim();
    if (existing.length >= 32) return existing;
  } catch {
    // Token file does not exist yet.
  }
  const generated = crypto.randomBytes(24).toString("hex");
  try {
    fs.mkdirSync(mellonHome, { recursive: true });
    fs.writeFileSync(tokenPath, `${generated}\n`, { mode: 0o600, flag: "wx" });
    return generated;
  } catch (err) {
    if (err && err.code === "EEXIST") {
      try {
        const raced = fs.readFileSync(tokenPath, "utf8").trim();
        if (raced.length >= 32) return raced;
      } catch {
        // Fall back to in-memory token.
      }
    }
    return generated;
  }
}

const isDev = process.env.ELECTRON_DEV === "1";
const PREFERRED_PORT = Number(process.env.MELLON_PORT) || 3933;
const CUSTOM_FRONTEND_URL = (process.env.MELLON_FRONTEND_URL || "").trim();
const sessionToken =
  (process.env.MELLON_SESSION_TOKEN || "").trim() ||
  (CUSTOM_FRONTEND_URL ? "" : loadOrCreateLocalSessionToken());
const isSmokeTest = process.env.MELLON_SMOKE_TEST === "1";
const appDir = path.resolve(__dirname, "..");

let autoUpdater = null;
let updaterListenersAttached = false;
const updaterState = {
  supported: false,
  status: "unsupported",
  currentVersion: app.getVersion(),
  version: null,
  percent: null,
  message: "Auto-update is available in packaged builds (AppImage, DMG, NSIS).",
  checkedAt: null,
};

function publishUpdaterState(patch) {
  Object.assign(updaterState, patch, { checkedAt: new Date().toISOString() });
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send("mellon:updater-state", { ...updaterState });
  }
}

function setupAutoUpdater() {
  if (!app.isPackaged) {
    Object.assign(updaterState, {
      supported: false,
      status: "unsupported",
      message:
        "Auto-update is available in packaged builds. Use GitHub Releases in development.",
    });
    return;
  }
  try {
    ({ autoUpdater } = require("../.next/standalone/electron-updater.cjs"));
  } catch {
    Object.assign(updaterState, {
      supported: false,
      status: "unsupported",
      message: "electron-updater is not available in this build.",
    });
    return;
  }
  Object.assign(updaterState, {
    supported: true,
    status: "idle",
    message: null,
    version: null,
    percent: null,
  });
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  if (!updaterListenersAttached) {
    updaterListenersAttached = true;
    autoUpdater.on("checking-for-update", () =>
      publishUpdaterState({ status: "checking", message: null, percent: null }),
    );
    autoUpdater.on("update-available", (info) =>
      publishUpdaterState({
        status: "available",
        version: info?.version ?? null,
        percent: null,
        message: "Downloading update…",
      }),
    );
    autoUpdater.on("update-not-available", (info) =>
      publishUpdaterState({
        status: "not-available",
        version: info?.version ?? updaterState.currentVersion,
        percent: null,
        message: null,
      }),
    );
    autoUpdater.on("download-progress", (progress) =>
      publishUpdaterState({
        status: "downloading",
        percent:
          typeof progress?.percent === "number" && Number.isFinite(progress.percent)
            ? Math.round(progress.percent)
            : null,
      }),
    );
    autoUpdater.on("update-downloaded", (info) =>
      publishUpdaterState({
        status: "downloaded",
        version: info?.version ?? updaterState.version,
        percent: 100,
        message: "Restart Mellon to install the update.",
      }),
    );
    autoUpdater.on("error", (err) =>
      publishUpdaterState({
        status: "error",
        message: err instanceof Error ? err.message : String(err),
      }),
    );
  }
}

async function checkForDesktopUpdate() {
  if (!updaterState.supported || !autoUpdater) {
    publishUpdaterState({
      status: "unsupported",
      message:
        updaterState.message ||
        "Auto-update is available in packaged builds (AppImage, DMG, NSIS).",
    });
    return { ...updaterState };
  }
  try {
    await autoUpdater.checkForUpdates();
  } catch (err) {
    publishUpdaterState({
      status: "error",
      message: err instanceof Error ? err.message : String(err),
    });
  }
  return { ...updaterState };
}

function installDesktopUpdate() {
  if (!updaterState.supported || !autoUpdater || updaterState.status !== "downloaded") {
    return { ...updaterState };
  }
  setImmediate(() => {
    try {
      autoUpdater.quitAndInstall();
    } catch (err) {
      publishUpdaterState({
        status: "error",
        message: err instanceof Error ? err.message : String(err),
      });
    }
  });
  return { ...updaterState };
}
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
let currentBackgroundColor = "#f3f1eb";
let quitting = false;
const bootGate = createBootReadinessGate();

function normalizeHexColor(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) return trimmed.toLowerCase();
  const rgbMatch = trimmed.match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/);
  if (rgbMatch) {
    const [r, g, b] = rgbMatch.slice(1, 4).map((n) => Math.max(0, Math.min(255, Number(n))));
    return `#${[r, g, b].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
  }
  return null;
}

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
      backgroundColor: normalizeHexColor(raw.backgroundColor) ?? "#f3f1eb",
    };
  } catch {
    return {
      width: 1480,
      height: 940,
      x: undefined,
      y: undefined,
      maximized: false,
      zoomFactor: 1.0,
      backgroundColor: "#f3f1eb",
    };
  }
}

function saveWindowState(win) {
  if (!win || win.isDestroyed()) return;
  try {
    const maximized = win.isMaximized();
    const bounds = maximized ? win.getNormalBounds() : win.getBounds();
    fs.writeFileSync(
      windowStatePath(),
      JSON.stringify(
        {
          ...bounds,
          maximized,
          zoomFactor: currentZoomFactor,
          backgroundColor: currentBackgroundColor,
        },
        null,
        2,
      ),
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

async function getPreferredPort(preferred) {
  // Prefer a deterministic loopback port so Chromium's origin-scoped localStorage
  // survives Electron restarts; fall back to an ephemeral port only if occupied.
  try {
    return await tryBindPort(preferred);
  } catch {
    return tryBindPort(0);
  }
}

let nextServerReadyPromise = null;

function startNextServer(port) {
  const nextBin = path.join(appDir, "node_modules", "next", "dist", "bin", "next");
  const args = isDev
    ? [
        "-r",
        path.join(appDir, "scripts", "mellon-ws-bridge.cjs"),
        nextBin,
        "dev",
        "--turbopack",
        "--port",
        String(port),
        "--hostname",
        "127.0.0.1",
      ]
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
      ...(isDev
        ? {}
        : {
            NODE_COMPILE_CACHE:
              process.env.NODE_COMPILE_CACHE ||
              path.join(app.getPath("userData"), "v8-compile-cache"),
            PORT: String(port),
            HOSTNAME: "127.0.0.1",
          }),
      ...(sessionToken ? { MELLON_SESSION_TOKEN: sessionToken } : {}),
    },
    detached: process.platform !== "win32",
    stdio: ["ignore", "pipe", "pipe"],
  });

  let resolveReady;
  let rejectReady;
  nextServerReadyPromise = new Promise((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });
  // Prevent unhandled rejection if Next exits before app.whenReady() awaits it.
  nextServerReadyPromise.catch(() => {});

  const readyDetector = createReadySignalDetector(() => resolveReady());
  const logStream = (streamKey) => (chunk) => {
    const raw = chunk.toString("utf8");
    const text = raw.trimEnd();
    if (text) console.log(`[next] ${text}`);
    readyDetector.push(raw, streamKey);
  };
  nextProcess.stdout.on("data", logStream("stdout"));
  nextProcess.stderr.on("data", logStream("stderr"));
  nextProcess.on("error", (err) => {
    console.error("[next] spawn error:", err);
    rejectReady(err);
  });
  nextProcess.once("exit", (code) => {
    rejectReady(new Error(`Next.js exited early with code ${code}.`));
  });

  return nextProcess;
}

function killProcessTree(proc, signal) {
  if (!proc) return;
  // On POSIX the Next server is spawned as its own process group leader
  // (`detached: true`), so signalling -pid also reaps every ACP child it spawned
  // (agy, claude-agent-acp, codex-acp, opencode, copilot).
  if (process.platform !== "win32" && typeof proc.pid === "number") {
    try {
      process.kill(-proc.pid, signal);
      return;
    } catch {
      // Group may already be gone; fall through to direct child signal.
    }
  }
  if (process.platform === "win32" && typeof proc.pid === "number") {
    try {
      execFileSync("taskkill", ["/pid", String(proc.pid), "/T", "/F"], { stdio: "ignore" });
      return;
    } catch {
      // fall through to proc.kill
    }
  }
  if (proc.exitCode !== null) return;
  try {
    proc.kill(signal);
  } catch {
    // ignore
  }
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
      killProcessTree(proc, "SIGKILL");
      finish();
    }, 2500);
    killProcessTree(proc, "SIGTERM");
  });
}

async function primeSessionCookie() {
  if (!sessionToken || !currentOrigin) return;
  await session.defaultSession.cookies.set({
    url: currentOrigin,
    name: "mellon_session",
    value: sessionToken,
    httpOnly: true,
    sameSite: "lax",
    secure: currentOrigin.startsWith("https://"),
  });
}

function registerDesktopIpc() {
  ipcMain.handle("mellon:notify", (_event, payload) => {
    if (!Notification.isSupported()) return false;
    const title =
      typeof payload?.title === "string" && payload.title.trim()
        ? payload.title.trim().slice(0, 120)
        : "Mellon";
    const body = typeof payload?.body === "string" ? payload.body.trim().slice(0, 320) : "";
    const notification = new Notification({ title, body, icon: iconPath });
    notification.on("click", () => {
      if (payload?.drill === true) {
        toggleMicroDrillPopover({ tab: "drill", forceShow: true });
        return;
      }
      if (mainWindow && !mainWindow.isDestroyed()) {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      }
    });
    notification.show();
    return true;
  });
  ipcMain.handle("mellon:get-version", () => app.getVersion());
  ipcMain.handle("mellon:updater-status", () => ({ ...updaterState }));
  ipcMain.handle("mellon:updater-check", () => checkForDesktopUpdate());
  ipcMain.handle("mellon:updater-install", () => installDesktopUpdate());
  ipcMain.handle("mellon:window-minimize", () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.minimize();
  });
  ipcMain.handle("mellon:window-toggle-maximize", () => {
    if (!mainWindow || mainWindow.isDestroyed()) return false;
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
    return mainWindow.isMaximized();
  });
  ipcMain.handle("mellon:window-close", () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.close();
  });
  ipcMain.handle("mellon:window-is-maximized", () => {
    return Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isMaximized());
  });
  ipcMain.handle("mellon:window-is-fullscreen", () => {
    return Boolean(mainWindow && !mainWindow.isDestroyed() && mainWindow.isFullScreen());
  });
  ipcMain.handle("mellon:window-set-theme", (_event, payload) => {
    const hex = normalizeHexColor(payload?.backgroundColor);
    if (!hex) return;
    currentBackgroundColor = hex;
    if (mainWindow && !mainWindow.isDestroyed()) {
      try {
        mainWindow.setBackgroundColor(hex);
      } catch {
        // ignore unsupported platform error
      }
      saveWindowState(mainWindow);
    }
  });
  ipcMain.handle("mellon:take-clip", (event) => {
    if (event.sender !== microDrillWindow?.webContents) return "";
    const clip = pendingClip;
    pendingClip = "";
    return clip;
  });
  ipcMain.handle("mellon:open-micro-drill", (_event, payload) => {
    return toggleMicroDrillPopover({
      tab: payload?.tab === "capture" ? "capture" : "drill",
      clip: typeof payload?.clip === "string" ? payload.clip : "",
      forceShow: true,
    });
  });
  ipcMain.handle("mellon:focus-main", (_event, payload) => {
    if (!mainWindow || mainWindow.isDestroyed() || mainWindow.webContents.isLoadingMainFrame()) return false;
    if (microDrillWindow && !microDrillWindow.isDestroyed()) {
      microDrillWindow.hide();
    }
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
    if (typeof payload?.prompt === "string" && payload.prompt.trim()) {
      mainWindow.webContents.send("mellon:inject-prompt", payload.prompt.trim());
    }
    return true;
  });
  ipcMain.handle("mellon:save-file", async (_event, payload) => {
    try {
      const filename = path.basename(
        typeof payload?.filename === "string" && payload.filename.trim()
          ? payload.filename.trim()
          : "mellon-export",
      );
      const encoding = payload?.encoding === "base64" ? "base64" : "utf8";
      const data = typeof payload?.data === "string" ? payload.data : "";
      const buffer = Buffer.from(data, encoding);
      if (buffer.length > 20 * 1024 * 1024) {
        return { status: "error", error: "File exceeds 20 MB export limit." };
      }
      const ext = path.extname(filename).replace(/^\./, "").toLowerCase();
      const filters = ext
        ? [{ name: ext.toUpperCase(), extensions: [ext] }, { name: "All Files", extensions: ["*"] }]
        : [{ name: "All Files", extensions: ["*"] }];
      const owner = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
      const result = await dialog.showSaveDialog(owner, {
        defaultPath: path.join(app.getPath("downloads"), filename),
        filters,
      });
      if (result.canceled || !result.filePath) {
        return { status: "canceled" };
      }
      fs.writeFileSync(result.filePath, buffer);
      return { status: "saved", filePath: result.filePath };
    } catch (err) {
      return {
        status: "error",
        error: err instanceof Error ? err.message : "Could not save file.",
      };
    }
  });
}

let tray = null;
let microDrillWindow = null;

function centeredDrillBounds(size = { width: 620, height: 390 }) {
  let { workArea } = screen.getPrimaryDisplay();
  try {
    workArea = screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).workArea;
  } catch {
    // Native Wayland may not expose global pointer coordinates.
  }
  const width = Math.min(size.width, workArea.width);
  const height = Math.min(size.height, workArea.height);
  return {
    width,
    height,
    x: workArea.x + Math.round((workArea.width - width) / 2),
    // Sit slightly above vertical center (Raycast/Spotlight HUD ergonomics).
    y: workArea.y + Math.round((workArea.height - height) * 0.36),
  };
}

let microDrillLastUrl = null;
let pendingClip = "";

const windowPreferences = {
  contextIsolation: true,
  nodeIntegration: false,
  sandbox: true,
  preload: path.join(__dirname, "preload.cjs"),
};

function guardNavigation(webContents) {
  webContents.setWindowOpenHandler(({ url: target }) => {
    if (target.startsWith("http://") || target.startsWith("https://")) {
      shell.openExternal(target);
    }
    return { action: "deny" };
  });

  webContents.on("will-navigate", (event, target) => {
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
}

function createMicroDrillWindow(targetUrl) {
  microDrillLastUrl = targetUrl;
  microDrillWindow = new BrowserWindow({
    ...centeredDrillBounds(),
    minWidth: 460,
    minHeight: 300,
    frame: false,
    resizable: true,
    minimizable: false,
    maximizable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: true,
    roundedCorners: true,
    show: false,
    backgroundColor: currentBackgroundColor || "#0b111b",
    title: "Mellon Micro-Drill",
    webPreferences: windowPreferences,
  });

  guardNavigation(microDrillWindow.webContents);

  microDrillWindow.on("blur", () => {
    if (microDrillWindow && !microDrillWindow.isDestroyed() && !isDev) {
      microDrillWindow.hide();
    }
  });
  // Keep the HUD warm on Esc/close so Ctrl+Shift+M reopens instantaneously like Raycast.
  microDrillWindow.on("close", (event) => {
    if (!quitting && microDrillWindow && !microDrillWindow.isDestroyed()) {
      event.preventDefault();
      microDrillWindow.hide();
    }
  });
  microDrillWindow.on("closed", () => {
    microDrillWindow = null;
    microDrillLastUrl = null;
    pendingClip = "";
  });
  microDrillWindow.once("ready-to-show", () => {
    microDrillWindow?.show();
    microDrillWindow?.focus();
  });
  microDrillWindow.loadURL(targetUrl);
}

function toggleMicroDrillPopover(opts = {}) {
  const readyOrigin = bootGate.getReadyOrigin();
  if (!readyOrigin) return false;
  const tab = opts.tab === "capture" ? "capture" : "drill";
  const params = new URLSearchParams();
  params.set("tab", tab);
  pendingClip = tab === "capture" && typeof opts.clip === "string" ? opts.clip.trim().slice(0, 2000) : "";
  const targetUrl = `${readyOrigin}/micro-drill?${params.toString()}`;

  if (microDrillWindow && !microDrillWindow.isDestroyed()) {
    if (!opts.forceShow && microDrillWindow.isVisible()) {
      microDrillWindow.hide();
      return true;
    }
    microDrillWindow.setBounds(centeredDrillBounds(microDrillWindow.getBounds()));
    if (microDrillLastUrl !== targetUrl) {
      microDrillLastUrl = targetUrl;
      microDrillWindow.loadURL(targetUrl);
    } else if (pendingClip) {
      microDrillWindow.webContents.send("mellon:clip-ready");
    }
    microDrillWindow.show();
    microDrillWindow.focus();
    return true;
  }
  createMicroDrillWindow(targetUrl);
  return true;
}

function openWorkspaceInBrowser() {
  const readyUrl = bootGate.getReadyUrl();
  if (!readyUrl) return;
  try {
    const target = new URL(readyUrl);
    if (sessionToken) {
      target.searchParams.set("token", sessionToken);
    }
    void shell.openExternal(target.toString());
  } catch {
    // Ignore malformed URL.
  }
}

function setupTrayAndShortcuts() {
  if (isSmokeTest) return;
  try {
    const rawIcon = nativeImage.createFromPath(iconPath);
    const trayIcon = rawIcon.isEmpty() ? rawIcon : rawIcon.resize({ width: 18, height: 18 });
    tray = new Tray(trayIcon);
    tray.setToolTip("Mellon — Active Learning Workbench");
    const menu = Menu.buildFromTemplate([
      {
        label: "60s Active Recall Drill",
        accelerator: "CmdOrCtrl+Shift+M",
        click: () => toggleMicroDrillPopover({ tab: "drill", forceShow: true }),
      },
      {
        label: "Quick Capture from Clipboard",
        accelerator: "CmdOrCtrl+Shift+C",
        click: () =>
          toggleMicroDrillPopover({
            tab: "capture",
            clip: clipboard.readText() || "",
            forceShow: true,
          }),
      },
      { type: "separator" },
      {
        label: "Open Mellon Workspace",
        click: () => {
          const readyUrl = bootGate.getReadyUrl();
          if (!readyUrl) return;
          if (mainWindow && !mainWindow.isDestroyed()) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            mainWindow.focus();
          } else {
            createWindow(readyUrl);
          }
        },
      },
      {
        label: "Open in Browser",
        click: () => openWorkspaceInBrowser(),
      },
      { type: "separator" },
      { label: "Quit Mellon", click: () => app.quit() },
    ]);
    tray.setContextMenu(menu);
    tray.on("click", () => toggleMicroDrillPopover({ tab: "drill" }));
  } catch (err) {
    console.warn("[mellon] tray initialization skipped:", err instanceof Error ? err.message : err);
  }

  // Register global shortcuts best-effort (Wayland may disallow global grabs).
  try {
    globalShortcut.register("CommandOrControl+Shift+M", () => {
      toggleMicroDrillPopover({ tab: "drill" });
    });
    globalShortcut.register("CommandOrControl+Shift+C", () => {
      toggleMicroDrillPopover({
        tab: "capture",
        clip: clipboard.readText() || "",
        forceShow: true,
      });
    });
  } catch (err) {
    console.warn("[mellon] global shortcuts unavailable:", err instanceof Error ? err.message : err);
  }
}

function createWindow(url) {
  const appIcon = nativeImage.createFromPath(iconPath);
  const state = loadWindowState();
  currentBackgroundColor = state.backgroundColor;
  const isMac = process.platform === "darwin";
  mainWindow = new BrowserWindow({
    width: state.width,
    height: state.height,
    x: state.x,
    y: state.y,
    minWidth: 1080,
    minHeight: 700,
    backgroundColor: state.backgroundColor,
    title: "Mellon",
    icon: appIcon.isEmpty() ? iconPath : appIcon,
    ...(isMac
      ? {
          // `hidden` keeps the native title text off the window, including the
          // extra title strip macOS draws above custom chrome in fullscreen.
          titleBarStyle: "hidden",
          trafficLightPosition: { x: 16, y: 18 },
        }
      : { frame: false }),
    autoHideMenuBar: true,
    show: false,
    webPreferences: windowPreferences,
  });

  if (state.maximized) {
    mainWindow.maximize();
  }
  currentZoomFactor = state.zoomFactor;

  const notifyMaximized = () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("mellon:window-maximized-changed", mainWindow.isMaximized());
    }
  };
  mainWindow.on("maximize", notifyMaximized);
  mainWindow.on("unmaximize", notifyMaximized);

  const notifyFullScreen = () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("mellon:window-fullscreen-changed", mainWindow.isFullScreen());
    }
  };
  mainWindow.on("enter-full-screen", () => {
    if (process.platform === "darwin" && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setWindowButtonVisibility(true);
    }
    notifyFullScreen();
  });
  mainWindow.on("leave-full-screen", () => {
    if (process.platform === "darwin" && mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.setWindowButtonVisibility(true);
      mainWindow.setWindowButtonPosition({ x: 16, y: 18 });
    }
    notifyFullScreen();
  });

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

  mainWindow.once("ready-to-show", () =>
    mainWindow?.show(),
  );
  mainWindow.webContents.once("did-finish-load", () => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send("mellon:updater-state", { ...updaterState });
    }
    // Packaged builds check once shortly after first paint; the user can also
    // trigger a check from Settings → System.
    if (updaterState.supported && autoUpdater && !isSmokeTest) {
      setTimeout(() => {
        checkForDesktopUpdate().catch(() => {});
      }, 4000);
    }
  });
  guardNavigation(mainWindow.webContents);

  mainWindow.on("close", () => saveWindowState(mainWindow));
  mainWindow.on("closed", () => {
    mainWindow = null;
  });

  if (isDev) mainWindow.webContents.openDevTools({ mode: "detach" });

  if (isSmokeTest) {
    mainWindow.webContents.once("did-finish-load", () => {
      console.log("[mellon-smoke] window-ready");
      const holdMs = Number(process.env.MELLON_SMOKE_HOLD_MS) || 900;
      setTimeout(() => app.quit(), holdMs);
    });
  }

  if (url) {
    mainWindow.loadURL(url);
  }
}

function buildMenu() {
  const template = [
    ...(process.platform === "darwin"
      ? [{ role: "appMenu", submenu: [{ role: "about" }, { type: "separator" }, { role: "quit" }] }]
      : []),
    {
      label: "Mellon",
      submenu: [
        {
          label: "Open in Browser",
          accelerator: "CmdOrCtrl+Shift+B",
          click: () => openWorkspaceInBrowser(),
        },
        { type: "separator" },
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
    if (mainWindow && !mainWindow.isDestroyed() && bootGate.canNavigate()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
    }
  });

  // Start allocating the loopback port and spawning the Next.js server right
  // away so server boot overlaps with Electron/Chromium initialization.
  let earlyBoot = null;
  if (!CUSTOM_FRONTEND_URL) {
    const portReady = getPreferredPort(PREFERRED_PORT).then((port) => {
      currentOrigin = `http://127.0.0.1:${port}`;
      currentUrl = currentOrigin;
      bootGate.setTarget(currentUrl, currentOrigin);
      startNextServer(port);
      return currentUrl;
    });
    const serverReady = portReady.then((url) =>
      waitForServer(url, {
        timeoutMs: 90000,
        readySignal: nextServerReadyPromise,
        getProcessState: () => ({
          exited: Boolean(nextProcess && nextProcess.exitCode !== null),
          exitCode: nextProcess ? nextProcess.exitCode : null,
        }),
      }),
    );
    portReady.catch(() => {});
    serverReady.catch(() => {});
    earlyBoot = { portReady, serverReady };
  }

  app.whenReady().then(async () => {
    // Deny Chromium permissions (camera, mic, geolocation, notifications, etc.) by default,
    // while allowing clipboard writes from our own local origin so Copy buttons work.
    session.defaultSession.setPermissionRequestHandler((wc, permission, callback) => {
      const sameOrigin = Boolean(currentOrigin && wc.getURL().startsWith(currentOrigin));
      callback(sameOrigin && permission === "clipboard-sanitized-write");
    });
    session.defaultSession.setPermissionCheckHandler((_wc, permission, requestingOrigin) => {
      const sameOrigin = Boolean(currentOrigin && requestingOrigin === currentOrigin);
      return sameOrigin && permission === "clipboard-sanitized-write";
    });

    buildMenu();
    registerDesktopIpc();
    setupAutoUpdater();
    try {
      if (CUSTOM_FRONTEND_URL) {
        const parsedCustom = new URL(CUSTOM_FRONTEND_URL);
        if (
          parsedCustom.hostname !== "127.0.0.1" &&
          parsedCustom.hostname !== "localhost" &&
          parsedCustom.hostname !== "::1"
        ) {
          throw new Error("MELLON_FRONTEND_URL must point to a loopback address.");
        }
        currentOrigin = parsedCustom.origin;
        currentUrl = parsedCustom.toString();
        bootGate.setTarget(currentUrl, currentOrigin);
        await waitForServer(currentUrl, { timeoutMs: 90000 });
        bootGate.markServerReady();
        await primeSessionCookie();
        bootGate.markCookiePrimed();
        createWindow(bootGate.getReadyUrl());
        setupTrayAndShortcuts();
      } else {
        await earlyBoot.portReady;
        const cookieReady = primeSessionCookie().then(() => {
          bootGate.markCookiePrimed();
        });
        // Pre-create the hidden BrowserWindow while Next.js finishes booting and
        // the session cookie is primed so Chromium renderer startup overlaps with
        // server initialization.
        createWindow(null);
        await Promise.all([earlyBoot.serverReady, cookieReady]);
        bootGate.markServerReady();
        setupTrayAndShortcuts();
        const readyUrl = bootGate.getReadyUrl();
        if (mainWindow && !mainWindow.isDestroyed() && readyUrl) {
          mainWindow.loadURL(readyUrl);
        }
      }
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
    const readyUrl = bootGate.getReadyUrl();
    if (BrowserWindow.getAllWindows().length === 0 && readyUrl) {
      createWindow(readyUrl);
    }
  });

  app.on("window-all-closed", () => {
    if (process.platform !== "darwin") app.quit();
  });

  app.on("before-quit", (event) => {
    if (quitting) return;
    quitting = true;
    event.preventDefault();
    try {
      globalShortcut.unregisterAll();
    } catch {
      // ignore
    }
    if (tray) {
      tray.destroy();
      tray = null;
    }
    stopNextServer().finally(() => app.exit(0));
  });

  process.on("exit", () => {
    killProcessTree(nextProcess, "SIGKILL");
  });

  const handleSignal = () => {
    if (quitting) {
      killProcessTree(nextProcess, "SIGKILL");
      process.exit(0);
      return;
    }
    quitting = true;
    stopNextServer().finally(() => process.exit(0));
  };
  process.on("SIGTERM", handleSignal);
  process.on("SIGINT", handleSignal);
  process.on("SIGHUP", handleSignal);
}
