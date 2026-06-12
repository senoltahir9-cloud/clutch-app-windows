const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");

const root = path.resolve(__dirname, "..");
const read = (name) => fs.readFileSync(path.join(root, name), "utf8");

test("Electron renderer is isolated", () => {
  const main = read("main.js");
  assert.match(main, /nodeIntegration:\s*false/);
  assert.match(main, /contextIsolation:\s*true/);
  assert.match(main, /sandbox:\s*true/);
  assert.match(main, /webSecurity:\s*true/);
  assert.doesNotMatch(main, /allowRunningInsecureContent:\s*true/);
});

test("personal seed data is not packaged", () => {
  const pkg = JSON.parse(read("package.json"));
  assert.ok(!JSON.stringify(pkg.build).includes("seed-user-data"));
  assert.ok(!pkg.build.files.some((entry) => entry.includes("seed-user-data")));
});

test("renderer does not use direct Node or Electron require", () => {
  const html = read("index.html");
  assert.doesNotMatch(html, /\brequire\s*\(/);
  assert.doesNotMatch(html, /\bipcRenderer\b/);
});

test("password implementation uses PBKDF2 and no plaintext remember password", () => {
  const auth = read("clutch-web/src/js/auth.js");
  const main = read("clutch-web/src/main.js");
  assert.match(auth, /PBKDF2/);
  assert.match(auth, /310000/);
  assert.doesNotMatch(main, /setItem\(['"]clutchRememberPass/);
});

test("backup import replaces instead of merging records", () => {
  const main = read("clutch-web/src/main.js");
  assert.match(main, /clearTablesBeforeImport:\s*true/);
  assert.doesNotMatch(main, /clearTablesBeforeImport:\s*false/);
});

test("legacy teams are recovered for the only local account", () => {
  const teamManager = read("clutch-web/src/js/teamManager.js");
  assert.match(teamManager, /users\.length === 1/);
  assert.match(teamManager, /recoverableTeams/);
});

test("recovery backup runs shortly after startup", () => {
  const runtime = read("security-runtime.js");
  assert.match(runtime, /setTimeout\(saveRecoveryBackup,\s*2000\)/);
});

test("built inline scripts remain valid JavaScript", () => {
  const html = read("index.html");
  const inlineScripts = Array.from(
    html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/gi),
    (match) => match[1],
  );

  assert.ok(inlineScripts.length > 0);
  inlineScripts.forEach((script, index) => {
    assert.doesNotThrow(
      () => new vm.Script(script, { filename: `index-inline-${index}.js` }),
    );
  });
});

test("matches and video analysis stay inside the main scroll area", () => {
  const sourceHtml = read("clutch-web/index.html");
  const builtHtml = read("index.html");
  const escapedMainClose =
    /class="backup-warning"[^>]*>[\s\S]*?<\/p>\s*<\/div>\s*<\/div>\s*<div id="matches"/;
  const expectedSectionFlow =
    /class="backup-warning"[^>]*>[\s\S]*?<\/p>\s*<\/div>\s*<div id="matches"[\s\S]*?<div id="pro-video"/;

  for (const html of [sourceHtml, builtHtml]) {
    assert.doesNotMatch(html, escapedMainClose);
    assert.match(html, expectedSectionFlow);
  }
});

test("video analysis keeps desktop layout and opens at the top", () => {
  const navigation = read("clutch-web/src/js/navigation.js");
  const styles = read("clutch-web/src/styles/main.css");

  assert.match(navigation, /tabId === "pro-video"/);
  assert.match(navigation, /mainContent\.scrollTop = 0/);
  assert.match(
    styles,
    /@media \(max-width: 1024px\) \{\s*#pro-video \.video-analysis-layout/,
  );
  assert.doesNotMatch(
    styles,
    /@media \(max-width: 1200px\) \{\s*#pro-video \.video-analysis-layout/,
  );
});

test("video analysis export preserves preview geometry across multiple freezes", () => {
  const sourceHtml = read("clutch-web/index.html");
  const builtHtml = read("index.html");

  for (const html of [sourceHtml, builtHtml]) {
    assert.match(
      html,
      /id="proVideoPlayer" style="width: 100%; height: 100%; object-fit: contain;/,
    );
    assert.match(html, /drawVideo16x9\(ctx, proVideo, c\.width, c\.height\)/);
    assert.match(
      html,
      /timelineTime >= start && timelineTime < start \+ \(Number\(f\.duration\) \|\| 0\)/,
    );
    assert.match(html, /videoEl\.currentTime = clampedTime/);
    assert.doesNotMatch(html, /videoEl\.fastSeek\(clampedTime\)/);
    assert.match(html, /let currentFreezeId = null/);
    assert.match(html, /new ResizeObserver\(\(\) => syncProCanvasSize\(\)\)/);
    assert.match(
      html,
      /drawFrame\(sourceTime, activeFreeze, timelineTime\)/,
    );
    assert.match(html, /const revealProgress = clamp01/);
  }
});

test("desktop video analysis converts unsupported codecs with bundled ffmpeg", () => {
  const main = read("main.js");
  const preload = read("preload.js");
  const sourceHtml = read("clutch-web/index.html");
  const pkg = JSON.parse(read("package.json"));

  assert.match(main, /ipcMain\.handle\("prepare-video-file"/);
  assert.match(main, /libx264/);
  assert.match(main, /yuv420p/);
  assert.match(preload, /webUtils\.getPathForFile\(file\)/);
  assert.match(preload, /prepareVideoFile/);
  assert.match(sourceHtml, /window\.clutchDesktop\?\.prepareVideoFile/);
  assert.match(sourceHtml, /Video uyumlu formata dönüştürülüyor/);
  assert.ok(
    pkg.build.asarUnpack.includes("node_modules/ffmpeg-static/**/*"),
  );
});
