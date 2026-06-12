const {
  app,
  BrowserWindow,
  Menu,
  shell,
  ipcMain,
  dialog,
  session,
} = require("electron");
const path = require("path");
const fs = require("fs");
const { spawn } = require("child_process");

let mainWindow;
let autoUpdater = null;

const ALLOWED_EXTERNAL_PROTOCOLS = new Set(["https:", "mailto:"]);
const MAX_PDF_HTML_BYTES = 8 * 1024 * 1024;
const MAX_RECOVERY_BYTES = 250 * 1024 * 1024;
const MAX_VIDEO_BYTES = 20 * 1024 * 1024 * 1024;

function writeCrashLog(kind, error) {
  try {
    const logDir = path.join(app.getPath("userData"), "logs");
    fs.mkdirSync(logDir, { recursive: true });
    const line = JSON.stringify({
      at: new Date().toISOString(),
      kind,
      message: error?.message || String(error),
      stack: error?.stack || "",
    });
    fs.appendFileSync(path.join(logDir, "crash.log"), `${line}\n`, "utf8");
  } catch {
    // Crash logging must never cause another crash.
  }
}

function isTrustedSender(event) {
  try {
    const senderUrl = new URL(event.senderFrame.url);
    return senderUrl.protocol === "file:";
  } catch {
    return false;
  }
}

function requireTrustedSender(event) {
  if (!isTrustedSender(event))
    throw new Error("Güvenilmeyen IPC isteği engellendi.");
}

function safeFileName(value, fallback) {
  const cleaned = String(value || fallback)
    .replace(/[<>:"/\\|?*\u0000-\u001f]/g, "_")
    .slice(0, 160);
  return cleaned || fallback;
}

function validateReportHtml(value) {
  const html = String(value || "");
  if (!html || Buffer.byteLength(html, "utf8") > MAX_PDF_HTML_BYTES) {
    throw new Error("PDF içeriği geçersiz veya çok büyük.");
  }
  return html;
}

function getFfmpegPath() {
  const ffmpegPath = require("ffmpeg-static");
  if (!ffmpegPath) throw new Error("Video donusturucu bulunamadi.");
  return ffmpegPath.replace("app.asar", "app.asar.unpacked");
}

function transcodeVideoToMp4(inputPath, outputPath) {
  return new Promise((resolve, reject) => {
    const process = spawn(
      getFfmpegPath(),
      [
        "-y",
        "-i",
        inputPath,
        "-map",
        "0:v:0",
        "-map",
        "0:a?",
        "-c:v",
        "libx264",
        "-preset",
        "veryfast",
        "-crf",
        "20",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "160k",
        "-movflags",
        "+faststart",
        outputPath,
      ],
      {
        windowsHide: true,
        stdio: ["ignore", "ignore", "pipe"],
      },
    );
    let errorOutput = "";
    process.stderr.on("data", (chunk) => {
      errorOutput = `${errorOutput}${chunk}`.slice(-12000);
    });
    process.on("error", reject);
    process.on("close", (code) => {
      if (code === 0 && fs.existsSync(outputPath)) {
        resolve(outputPath);
        return;
      }
      reject(
        new Error(
          `Video donusturulemedi (kod ${code ?? "?"}). ${errorOutput.slice(-600)}`,
        ),
      );
    });
  });
}

async function saveHtmlAsPdf(event, options = {}) {
  requireTrustedSender(event);
  const html = validateReportHtml(options.html);
  const defaultName = safeFileName(options.defaultName, "Clutch_Rapor.pdf");
  const title = String(options.title || "PDF kaydet").slice(0, 100);
  const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
  const result = await dialog.showSaveDialog(win, {
    title,
    defaultPath: defaultName,
    filters: [{ name: "PDF Dosyası", extensions: ["pdf"] }],
  });
  if (result.canceled || !result.filePath)
    return { canceled: true, filePath: "" };

  const pdfWindow = new BrowserWindow({
    show: false,
    width: 900,
    height: 1200,
    webPreferences: {
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
    },
  });
  const tempHtmlPath = path.join(
    app.getPath("temp"),
    `clutch-report-${Date.now()}-${Math.random().toString(36).slice(2)}.html`,
  );

  try {
    fs.writeFileSync(tempHtmlPath, html, "utf8");
    await pdfWindow.loadFile(tempHtmlPath);
    await pdfWindow.webContents.executeJavaScript(`
      Promise.all(Array.from(document.images).map(async (image) => {
        if (!image.complete) {
          await new Promise((resolve) => {
            image.addEventListener('load', resolve, { once: true });
            image.addEventListener('error', resolve, { once: true });
          });
        }
        if (typeof image.decode === 'function') {
          try { await image.decode(); } catch {}
        }
      }))
    `);
    const pdfBuffer = await pdfWindow.webContents.printToPDF({
      printBackground: true,
      pageSize: "A4",
      marginsType: 0,
    });
    fs.writeFileSync(result.filePath, pdfBuffer);
    return { canceled: false, filePath: result.filePath };
  } finally {
    if (!pdfWindow.isDestroyed()) pdfWindow.close();
    try {
      fs.rmSync(tempHtmlPath, { force: true });
    } catch (error) {
      writeCrashLog("temporary-pdf-cleanup", error);
    }
  }
}

function registerIpcHandlers() {
  ipcMain.handle("prepare-video-file", async (event, options = {}) => {
    requireTrustedSender(event);
    const inputPath = path.resolve(String(options.filePath || ""));
    const stats = fs.statSync(inputPath);
    if (!stats.isFile() || stats.size <= 0 || stats.size > MAX_VIDEO_BYTES) {
      throw new Error("Video dosyasi gecersiz veya cok buyuk.");
    }
    const outputDir = path.join(app.getPath("temp"), "clutch-video-cache");
    fs.mkdirSync(outputDir, { recursive: true });
    const baseName = safeFileName(
      path.parse(options.fileName || inputPath).name,
      "clutch-video",
    );
    const outputPath = path.join(
      outputDir,
      `${baseName}-${Date.now()}-${Math.random().toString(36).slice(2)}.mp4`,
    );
    await transcodeVideoToMp4(inputPath, outputPath);
    return { filePath: outputPath };
  });

  ipcMain.handle("choose-video-export-path", async (event, options = {}) => {
    requireTrustedSender(event);
    const ext =
      String(options.ext || "").toLowerCase() === "mp4" ? "mp4" : "webm";
    const defaultName = safeFileName(
      options.defaultName,
      `Clutch_VideoAnaliz_Edit.${ext}`,
    );
    const win = BrowserWindow.fromWebContents(event.sender) || mainWindow;
    const result = await dialog.showSaveDialog(win, {
      title: "Video export kaydet",
      defaultPath: defaultName,
      filters: [{ name: `${ext.toUpperCase()} Video`, extensions: [ext] }],
    });
    return {
      canceled: Boolean(result.canceled),
      filePath: result.filePath || "",
    };
  });

  ipcMain.handle("save-scout-pdf", (event, options) =>
    saveHtmlAsPdf(event, {
      ...options,
      title: "Scout PDF kaydet",
    }),
  );
  ipcMain.handle("save-html-pdf", saveHtmlAsPdf);

  ipcMain.handle("open-external", async (event, value) => {
    requireTrustedSender(event);
    const url = new URL(String(value || ""));
    if (!ALLOWED_EXTERNAL_PROTOCOLS.has(url.protocol)) {
      throw new Error("Bu bağlantı türüne izin verilmiyor.");
    }
    await shell.openExternal(url.toString());
    return true;
  });

  ipcMain.handle("save-recovery-backup", async (event, payload = {}) => {
    requireTrustedSender(event);
    const bytes = Buffer.from(payload.bytes || []);
    if (!bytes.length || bytes.length > MAX_RECOVERY_BYTES) {
      throw new Error("Kurtarma yedeği geçersiz veya çok büyük.");
    }
    const recoveryDir = path.join(app.getPath("userData"), "recovery");
    fs.mkdirSync(recoveryDir, { recursive: true });
    const target = path.join(recoveryDir, "latest.clutch");
    const temporary = `${target}.tmp`;
    fs.writeFileSync(temporary, bytes);
    fs.renameSync(temporary, target);
    return { saved: true, filePath: target };
  });

  ipcMain.handle("check-for-updates", async (event) => {
    requireTrustedSender(event);
    if (!app.isPackaged || !autoUpdater)
      return { available: false, reason: "development" };
    const result = await autoUpdater.checkForUpdates();
    return {
      available: Boolean(
        result?.updateInfo?.version &&
        result.updateInfo.version !== app.getVersion(),
      ),
      version: result?.updateInfo?.version || app.getVersion(),
    };
  });
}

function installSecurityHeaders() {
  session.defaultSession.webRequest.onHeadersReceived((details, callback) => {
    callback({
      responseHeaders: {
        ...details.responseHeaders,
        "Content-Security-Policy": [
          "default-src 'self' data: blob:; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' data: https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-src 'self' blob:; form-action 'self'",
        ],
      },
    });
  });

  session.defaultSession.setPermissionRequestHandler(
    (_webContents, _permission, callback) => {
      callback(false);
    },
  );
}

function openExternalSafely(value) {
  try {
    const url = new URL(value);
    if (ALLOWED_EXTERNAL_PROTOCOLS.has(url.protocol))
      shell.openExternal(url.toString());
  } catch {
    // Invalid URLs are ignored.
  }
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1024,
    minHeight: 700,
    backgroundColor: "#0f0f13",
    show: false,
    icon: path.join(__dirname, "logo.png"),
    title: "ClutchApp",
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      allowRunningInsecureContent: false,
      devTools: !app.isPackaged,
    },
  });

  Menu.setApplicationMenu(null);
  mainWindow.loadFile("index.html");
  mainWindow.once("ready-to-show", () => {
    mainWindow.show();
    mainWindow.focus();
  });
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    openExternalSafely(url);
    return { action: "deny" };
  });
  mainWindow.webContents.on("will-navigate", (event, url) => {
    if (!url.startsWith("file://")) {
      event.preventDefault();
      openExternalSafely(url);
    }
  });
  mainWindow.webContents.on("render-process-gone", (_event, details) => {
    writeCrashLog(
      "renderer-process-gone",
      new Error(`${details.reason}: ${details.exitCode}`),
    );
  });
  mainWindow.on("unresponsive", () =>
    writeCrashLog(
      "window-unresponsive",
      new Error("Ana pencere yanıt vermiyor."),
    ),
  );
  mainWindow.on("closed", () => {
    mainWindow = null;
  });
}

async function setupAutoUpdater() {
  if (!app.isPackaged) return;
  try {
    ({ autoUpdater } = require("electron-updater"));
    autoUpdater.autoDownload = true;
    autoUpdater.autoInstallOnAppQuit = true;
    autoUpdater.on("error", (error) => writeCrashLog("auto-updater", error));
    await autoUpdater
      .checkForUpdates()
      .catch((error) => writeCrashLog("auto-update-check", error));
  } catch (error) {
    writeCrashLog("auto-updater-init", error);
  }
}

process.on("uncaughtException", (error) =>
  writeCrashLog("uncaught-exception", error),
);
process.on("unhandledRejection", (error) =>
  writeCrashLog("unhandled-rejection", error),
);

app.whenReady().then(async () => {
  installSecurityHeaders();
  registerIpcHandlers();
  createWindow();
  await setupAutoUpdater();
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});

app.on("activate", () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});
