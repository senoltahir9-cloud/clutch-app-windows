import { readFile, writeFile } from "node:fs/promises";
import path from "node:path";

const filePath = path.join(process.cwd(), "clutch-web", "index.html");
let html = await readFile(filePath, "utf8");

html = html
  .replace(/<button\b(?![^>]*\btype=)/gi, '<button type="button"')
  .replace(/<img\b(?![^>]*\balt=)/gi, '<img alt=""')
  .replace(
    '<script src="./security-runtime.js"></script>',
    '<script type="module" src="/security-runtime.js"></script>',
  )
  .replace(
    '<script type="module" src="./security-runtime.js"></script>',
    '<script type="module" src="/security-runtime.js"></script>',
  );

await writeFile(filePath, html, "utf8");
