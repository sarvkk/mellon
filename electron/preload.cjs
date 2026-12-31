const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("mellonDesktop", {
  isDesktop: true,
  platform: process.platform,
  customTitlebar: process.platform !== "darwin",
  notify: (payload) => ipcRenderer.invoke("mellon:notify", payload),
  getVersion: () => ipcRenderer.invoke("mellon:get-version"),
  updaterStatus: () => ipcRenderer.invoke("mellon:updater-status"),
  checkForUpdater: () => ipcRenderer.invoke("mellon:updater-check"),
  installUpdater: () => ipcRenderer.invoke("mellon:updater-install"),
  onUpdaterState: (handler) => {
    if (typeof handler !== "function") return () => {};
    const listener = (_event, state) => handler(state);
    ipcRenderer.on("mellon:updater-state", listener);
    return () => ipcRenderer.removeListener("mellon:updater-state", listener);
  },
  minimizeWindow: () => ipcRenderer.invoke("mellon:window-minimize"),
  toggleMaximizeWindow: () => ipcRenderer.invoke("mellon:window-toggle-maximize"),
  closeWindow: () => ipcRenderer.invoke("mellon:window-close"),
  isWindowMaximized: () => ipcRenderer.invoke("mellon:window-is-maximized"),
  onWindowMaximizedChange: (handler) => {
    if (typeof handler !== "function") return () => {};
    const listener = (_event, maximized) => handler(Boolean(maximized));
    ipcRenderer.on("mellon:window-maximized-changed", listener);
    return () => ipcRenderer.removeListener("mellon:window-maximized-changed", listener);
  },
  isWindowFullScreen: () => ipcRenderer.invoke("mellon:window-is-fullscreen"),
  onWindowFullScreenChange: (handler) => {
    if (typeof handler !== "function") return () => {};
    const listener = (_event, fullScreen) => handler(Boolean(fullScreen));
    ipcRenderer.on("mellon:window-fullscreen-changed", listener);
    return () => ipcRenderer.removeListener("mellon:window-fullscreen-changed", listener);
  },
  setWindowTheme: (payload) => ipcRenderer.invoke("mellon:window-set-theme", payload),
  onCaptureClip: (handler) => {
    const receive = async () => {
      const text = await ipcRenderer.invoke("mellon:take-clip");
      if (text) handler(text);
    };
    ipcRenderer.on("mellon:clip-ready", receive);
    void receive();
    return () => ipcRenderer.removeListener("mellon:clip-ready", receive);
  },
  openMicroDrill: (payload) => ipcRenderer.invoke("mellon:open-micro-drill", payload),
  focusMainWindow: (prompt) =>
    ipcRenderer.invoke("mellon:focus-main", typeof prompt === "string" ? { prompt } : {}),
  onInjectPrompt: (handler) => {
    if (typeof handler !== "function") return () => {};
    const listener = (_event, prompt) => {
      if (typeof prompt === "string") handler(prompt);
    };
    ipcRenderer.on("mellon:inject-prompt", listener);
    return () => ipcRenderer.removeListener("mellon:inject-prompt", listener);
  },
  saveFile: (payload) => ipcRenderer.invoke("mellon:save-file", payload),
});
