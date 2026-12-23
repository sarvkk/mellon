const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("mellonDesktop", {
  isDesktop: true,
  platform: process.platform,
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
});
