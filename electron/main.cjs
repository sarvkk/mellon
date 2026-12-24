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
const path = require("node:path");
const net = require("node:net");
const { hydrateMacProcessPath } = require("./mac-env.cjs");

// Hydrate PATH early on macOS so Finder-launched apps discover Homebrew and user ACP CLIs.
hydrateMacProcessPath();

// GNOME's native Wayland compositor chooses window positions. Use XWayland
// for coordinate-based placement unless the launcher explicitly chose a backend.
if (process.platform === "linux" && process.env.WAYLAND_DISPLAY && process.env.DISPLAY &&
    process.env.XDG_CURRENT_DESKTOP?.split(":").includes("GNOME") &&
    !process.argv.some((arg) => arg.startsWith("--ozone-platform="))) {
  app.commandLine.appendSwitch("ozone-platform", "x11");
}

const isDev = process.env.ELECTRON_DEV === "1";
const PREFERRED_PORT = Number(process.env.MELLON_PORT) || 3933;
const CUSTOM_FRONTEND_URL = (process.env.MELLON_FRONTEND_URL || "").trim();
const sessionToken =
  (process.env.MELLON_SESSION_TOKEN || "").trim() ||
  (CUSTOM_FRONTEND_URL ? "" : crypto.randomBytes(24).toString("hex"));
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

function canConnectLoopback(port, host = "127.0.0.1") {
  return new Promise((resolve) => {
    const socket = net.createConnection({ port, host });
    const done = (ok) => {
      socket.removeAllListeners();
      socket.destroy();
      resolve(ok);
    };
    socket.setTimeout(250);
    socket.once("connect", () => done(true));
    socket.once("error", () => done(false));
    socket.once("timeout", () => done(false));
  });
}

async function waitForServer(url, timeoutMs = 90000, readySignal = null) {
  const started = Date.now();
  let lastError = "";
  let signalFired = false;
  let signalError = null;
  if (readySignal) {
    readySignal.then(
      () => {
        signalFired = true;
      },
      (err) => {
        signalError = err;
      },
    );
  }
  const parsed = new URL(url);
  const port = Number(parsed.port) || (parsed.protocol === "https:" ? 443 : 80);
  const host = parsed.hostname === "localhost" ? "127.0.0.1" : parsed.hostname;

  while (Date.now() - started < timeoutMs) {
    if (signalError) throw signalError;
    if (nextProcess && nextProcess.exitCode !== null) {
      throw new Error(`Next.js exited early with code ${nextProcess.exitCode}. ${lastError}`);
    }
    if (readySignal) {
      // For our managed Next.js standalone child, `Ready in` is emitted only
      // after Next's server is listening and prepare() has finished; verify the
      // loopback socket accepts connections so we skip a redundant full GET /.
      if (signalFired && (await canConnectLoopback(port, host))) return;
    } else {
      try {
        const res = await fetch(url, { method: "GET" });
        if (res.ok) return;
        lastError = `HTTP ${res.status}`;
      } catch (err) {
        lastError = err instanceof Error ? err.message : String(err);
      }
    }
    if (readySignal && !signalFired) {
      await Promise.race([
        readySignal.catch(() => {}),
        new Promise((r) => setTimeout(r, 25)),
      ]);
    } else {
      await new Promise((r) => setTimeout(r, 25));
    }
  }
  throw new Error(`Timed out waiting for ${url}: ${lastError}`);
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
      ...(sessionToken ? { MELLON_SESSION_TOKEN: sessionToken } : {}),
      ...(isDev ? {} : { PORT: String(port), HOSTNAME: "127.0.0.1" }),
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

  const log = (chunk) => {
    const text = chunk.toString("utf8").trimEnd();
    if (text) console.log(`[next] ${text}`);
    if (text.includes("Ready in")) resolveReady();
  };
  nextProcess.stdout.on("data", log);
  nextProcess.stderr.on("data", log);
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
  try {
    await session.defaultSession.cookies.set({
      url: currentOrigin,
      name: "mellon_session",
      value: sessionToken,
      httpOnly: true,
      sameSite: "lax",
      secure: currentOrigin.startsWith("https://"),
    });
  } catch (err) {
    console.error("[mellon] failed to set session cookie:", err);
  }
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
  ipcMain.handle("mellon:open-micro-drill", (_event, payload) => {
    toggleMicroDrillPopover({
      tab: payload?.tab === "capture" ? "capture" : "drill",
      clip: typeof payload?.clip === "string" ? payload.clip : "",
      forceShow: true,
    });
    return true;
  });
  ipcMain.handle("mellon:focus-main", (_event, payload) => {
    if (microDrillWindow && !microDrillWindow.isDestroyed()) {
      microDrillWindow.hide();
    }
    if (mainWindow && !mainWindow.isDestroyed()) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.show();
      mainWindow.focus();
      if (typeof payload?.prompt === "string" && payload.prompt.trim()) {
        mainWindow.webContents.send("mellon:inject-prompt", payload.prompt.trim());
      }
    }
    return true;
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
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, "preload.cjs"),
    },
  });

  microDrillWindow.webContents.setWindowOpenHandler(({ url: target }) => {
    if (target.startsWith("http://") || target.startsWith("https://")) {
      shell.openExternal(target);
    }
    return { action: "deny" };
  });

  microDrillWindow.webContents.on("will-navigate", (event, target) => {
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
  });
  microDrillWindow.once("ready-to-show", () => {
    microDrillWindow?.show();
    microDrillWindow?.focus();
  });
  microDrillWindow.loadURL(targetUrl);
}

function toggleMicroDrillPopover(opts = {}) {
  if (!currentOrigin) return;
  const tab = opts.tab === "capture" ? "capture" : "drill";
  const params = new URLSearchParams();
  params.set("tab", tab);
  if (typeof opts.clip === "string" && opts.clip.trim()) {
    params.set("clip", opts.clip.trim().slice(0, 2000));
  }
  const targetUrl = `${currentOrigin}/micro-drill?${params.toString()}`;

  if (microDrillWindow && !microDrillWindow.isDestroyed()) {
    if (!opts.forceShow && microDrillWindow.isVisible()) {
      microDrillWindow.hide();
      return;
    }
    microDrillWindow.setBounds(centeredDrillBounds(microDrillWindow.getBounds()));
    if (microDrillLastUrl !== targetUrl) {
      microDrillLastUrl = targetUrl;
      microDrillWindow.loadURL(targetUrl);
    }
    microDrillWindow.show();
    microDrillWindow.focus();
    return;
  }
  createMicroDrillWindow(targetUrl);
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
          if (mainWindow && !mainWindow.isDestroyed()) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            mainWindow.focus();
          }
        },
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
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      preload: path.join(__dirname, "preload.cjs"),
    },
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

  // Start allocating the loopback port and spawning the Next.js server right
  // away so server boot overlaps with Electron/Chromium initialization.
  let earlyBoot = null;
  if (!CUSTOM_FRONTEND_URL) {
    const portReady = getPreferredPort(PREFERRED_PORT).then((port) => {
      currentOrigin = `http://127.0.0.1:${port}`;
      currentUrl = currentOrigin;
      startNextServer(port);
      return currentUrl;
    });
    const serverReady = portReady.then((url) =>
      waitForServer(url, 90000, nextServerReadyPromise),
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
        await waitForServer(currentUrl);
        await primeSessionCookie();
        createWindow(currentUrl);
        setupTrayAndShortcuts();
      } else {
        await earlyBoot.portReady;
        await primeSessionCookie();
        // Pre-create the hidden BrowserWindow while Next.js finishes booting so
        // Chromium renderer startup overlaps with server initialization.
        createWindow(null);
        setupTrayAndShortcuts();
        await earlyBoot.serverReady;
        if (mainWindow && !mainWindow.isDestroyed() && currentUrl) {
          mainWindow.loadURL(currentUrl);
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
