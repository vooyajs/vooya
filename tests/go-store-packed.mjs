import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { preview } from "vite";
const root = resolve(".");
const directory = await mkdtemp(resolve(tmpdir(), "vooya-go-packed-"));
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
function run(command, args, cwd = directory) { return execFileSync(command, args, { cwd, encoding: "utf8", timeout: 120000, stdio: ["ignore", "pipe", "pipe"] }); }
try {
  const dependencies = {};
  for (const name of ["compiler", "core", "provider-rust", "build-core", "provider-go", "vite", "vue"]) {
    const packed = JSON.parse(run(npm, ["pack", "--workspace", `@vooya/${name}`, "--json", "--pack-destination", directory], root));
    assert.equal(packed.length, 1);
    if (name === "provider-go") {
      const files = new Set(packed[0].files.map((file) => file.path));
      for (const asset of ["go/go.mod", "go/store.go", "dist/index.js", "dist/worker.js", "dist/runtime.js"]) assert.ok(files.has(asset), `packed ${asset}`);
    }
    if (name === "vite") assert.ok(packed[0].files.some((file) => file.path === "dist/go-provider.js"));
    dependencies[`@vooya/${name}`] = `file:${resolve(directory, packed[0].filename)}`;
  }
  for (const name of ["vite", "vue"]) dependencies[name] = JSON.parse(await readFile(resolve(root, "node_modules", name, "package.json"), "utf8")).version;
  await writeFile(resolve(directory, "package.json"), JSON.stringify({ private: true, type: "module", dependencies }, null, 2));
  run(npm, ["install", "--ignore-scripts", "--no-audit", "--no-fund"]);
  await cp(resolve(root, "tests/fixtures/go-store/model"), resolve(directory, "model"), { recursive: true });
  await cp(resolve(root, "tests/fixtures/go-store/rational"), resolve(directory, "rational"), { recursive: true });
  const goMod = await readFile(resolve(directory, "model/go.mod"), "utf8");
  await writeFile(resolve(directory, "model/go.mod"), goMod.replace("../../../../packages/provider-go/go", "../node_modules/@vooya/provider-go/go"));
  for (const file of ["store.json", "vue.html", "main-vue.ts", "conformance.ts", "vite.config.mjs"]) await cp(resolve(root, "tests/fixtures/go-store", file), resolve(directory, file));
  for (const viteVersion of [dependencies.vite, "8.2.1"]) {
    if (viteVersion !== dependencies.vite) run(npm, ["install", `vite@${viteVersion}`, "--ignore-scripts", "--no-audit", "--no-fund"]);
    run(process.execPath, [resolve(directory, "node_modules/vite/bin/vite.js"), "build", "--config", "vite.config.mjs"]);
    const server = await preview({ configFile: resolve(directory, "vite.config.mjs"), preview: { host: "127.0.0.1", port: 0 } });
    const browser = await chromium.launch({ headless: true });
    try {
      const page = await browser.newPage();
      await page.goto(`${server.resolvedUrls.local[0]}vue.html`);
      await page.locator("#value").filter({ hasText: /^0$/ }).waitFor();
      assert.deepEqual(await page.evaluate(() => window.runGoConformance()), { passed: true });
      console.log(`Packed Go provider on Vite ${viteVersion}: clean npm consumer, bundled SDK, production assets and browser conformance passed`);
    } finally { await browser.close(); await new Promise((resolve) => server.httpServer.close(resolve)); }
  }
} finally { await rm(directory, { force: true, recursive: true }); }
