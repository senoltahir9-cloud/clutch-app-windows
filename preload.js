const { contextBridge, ipcRenderer, webUtils } = require("electron");
const { pathToFileURL } = require("url");

contextBridge.exposeInMainWorld(
  "clutchDesktop",
  Object.freeze({
    chooseVideoExportPath: (options) =>
      ipcRenderer.invoke("choose-video-export-path", options),
    prepareVideoFile: async (file) => {
      const filePath = webUtils.getPathForFile(file);
      if (!filePath) throw new Error("Video dosya yolu alinamadi.");
      const result = await ipcRenderer.invoke("prepare-video-file", {
        filePath,
        fileName: file.name,
      });
      return {
        ...result,
        url: pathToFileURL(result.filePath).href,
      };
    },
    saveScoutPdf: (options) => ipcRenderer.invoke("save-scout-pdf", options),
    saveHtmlPdf: (options) => ipcRenderer.invoke("save-html-pdf", options),
    openExternal: (url) => ipcRenderer.invoke("open-external", url),
    saveRecoveryBackup: (bytes) =>
      ipcRenderer.invoke("save-recovery-backup", { bytes }),
    checkForUpdates: () => ipcRenderer.invoke("check-for-updates"),
  }),
);
