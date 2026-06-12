const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld(
  "clutchDesktop",
  Object.freeze({
    chooseVideoExportPath: (options) =>
      ipcRenderer.invoke("choose-video-export-path", options),
    saveScoutPdf: (options) => ipcRenderer.invoke("save-scout-pdf", options),
    saveHtmlPdf: (options) => ipcRenderer.invoke("save-html-pdf", options),
    openExternal: (url) => ipcRenderer.invoke("open-external", url),
    saveRecoveryBackup: (bytes) =>
      ipcRenderer.invoke("save-recovery-backup", { bytes }),
    checkForUpdates: () => ipcRenderer.invoke("check-for-updates"),
  }),
);
