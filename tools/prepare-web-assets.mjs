import { cp, mkdir, rm } from "node:fs/promises";
import path from "node:path";

const root = path.resolve(process.cwd());
const source = path.join(root, "assets");
const target = path.join(root, "clutch-web", "assets");

if (!target.startsWith(`${root}${path.sep}`)) {
  throw new Error("Web asset target is outside the project directory.");
}

await rm(target, { recursive: true, force: true });
await mkdir(target, { recursive: true });
await cp(source, target, { recursive: true });

console.log("Web build assetleri hazirlandi.");
