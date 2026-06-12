import { cp, copyFile, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";

const root = process.cwd();
const webDist = path.join(root, "clutch-web", "dist");
const rootAssets = path.join(root, "assets");

await rm(rootAssets, { recursive: true, force: true });
await mkdir(rootAssets, { recursive: true });
await cp(path.join(webDist, "assets"), rootAssets, { recursive: true });
const builtHtmlPath = path.join(webDist, "index.html");
const rootHtmlPath = path.join(root, "index.html");
await copyFile(builtHtmlPath, rootHtmlPath);

let html = await readFile(rootHtmlPath, "utf8");
html = html.replace(
  "document.getElementById('history./assets/chart-DCc9bG1L.jslex';",
  "document.getElementById('historyModal').style.display = 'flex';",
);
html = html.replace(
  '<div style./assets/export-CMlOQ6nx.jsgn:center; font-size:10px; color:#aaa; border-top:1px solid #eee; padding-top:10px;">',
  '<div style="margin-top:40px; text-align:center; font-size:10px; color:#aaa; border-top:1px solid #eee; padding-top:10px;">',
);
html = html.replace(
  "${handoutLinesHtml(h../assets/export-CMlOQ6nx.js                      </div>",
  "${handoutLinesHtml(h.oppDefense)}\n                                    </div>",
);
await writeFile(rootHtmlPath, html, "utf8");

console.log("Web build kök Electron paketine aktarıldı.");
