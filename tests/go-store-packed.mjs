import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cp, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { preview } from "vite";
const root = resolve(".");
const directory = await mkdtemp(resolve(tmpdir(), "vooya-go-packed-"));
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
function run(command, args, cwd = directory) {
  return execFileSync(command, args, {
    cwd, env: { ...process.env, npm_config_cache: resolve(directory, "npm-cache") },
    encoding: "utf8", timeout: command === npm ? 300000 : 120000, stdio: ["ignore", "pipe", "pipe"],
  });
}
try {
  const dependencies = {};
  for (const name of ["compiler", "core", "provider-rust", "build-core", "provider-go", "vite", "vue", "react", "solid", "svelte"]) {
    const packed = JSON.parse(run(npm, ["pack", "--workspace", `@vooya/${name}`, "--json", "--pack-destination", directory], root));
    assert.equal(packed.length, 1);
    if (name === "provider-go") {
      const files = new Set(packed[0].files.map((file) => file.path));
      for (const asset of ["go/go.mod", "go/store.go", "dist/index.js", "dist/worker.js", "dist/runtime.js"]) assert.ok(files.has(asset), `packed ${asset}`);
    }
    if (name === "vite") assert.ok(packed[0].files.some((file) => file.path === "dist/go-provider.js"));
    dependencies[`@vooya/${name}`] = `file:${resolve(directory, packed[0].filename)}`;
  }
  for (const name of ["vite", "vue", "react", "react-dom", "solid-js", "svelte", "vite-plugin-solid", "@sveltejs/vite-plugin-svelte", "typescript", "svelte-check", "@types/react", "@types/react-dom"]) dependencies[name] = JSON.parse(await readFile(resolve(root, "node_modules", name, "package.json"), "utf8")).version;
  await writeFile(resolve(directory, "package.json"), JSON.stringify({ private: true, type: "module", dependencies }, null, 2));
  run(npm, ["install", "--ignore-scripts", "--no-audit", "--no-fund"]);
  await cp(resolve(root, "tests/fixtures/go-store/model"), resolve(directory, "model"), { recursive: true });
  await cp(resolve(root, "tests/fixtures/go-store/rational"), resolve(directory, "rational"), { recursive: true });
  const goMod = await readFile(resolve(directory, "model/go.mod"), "utf8");
  await writeFile(resolve(directory, "model/go.mod"), goMod.replace("../../../../packages/provider-go/go", "../node_modules/@vooya/provider-go/go"));
  for (const file of await readdir(resolve(root, "tests/fixtures/go-store"), { withFileTypes: true })) {
    if (file.isFile()) await cp(resolve(root, "tests/fixtures/go-store", file.name), resolve(directory, file.name));
  }
  for (const viteVersion of [dependencies.vite, "8.2.1"]) {
    if (viteVersion !== dependencies.vite) {
      // Use a clean dependency graph for each Vite major: the Svelte plugins
      // have different inspector peers that npm cannot always upgrade in place.
      await rm(resolve(directory, "node_modules"), { recursive: true, force: true });
      await rm(resolve(directory, "package-lock.json"), { force: true });
      await writeFile(resolve(directory, "package.json"), JSON.stringify({ private: true, type: "module", dependencies: {
        ...dependencies, vite: viteVersion, "@sveltejs/vite-plugin-svelte": "7.1.2",
      } }, null, 2));
      run(npm, ["install", "--ignore-scripts", "--no-audit", "--no-fund"]);
    }
    for (const framework of ["vue", "react", "solid", "svelte"]) {
      process.env.VOOYA_GO_FRAMEWORK = framework;
      run(process.execPath, [resolve(directory, "node_modules/vite/bin/vite.js"), "build", "--config", "vite.config.mjs"]);
      run(process.execPath, [resolve(directory, "node_modules/typescript/bin/tsc"), "-p", `tsconfig.${framework}.json`]);
      if (framework === "svelte") run(process.execPath, [resolve(directory, "node_modules/svelte-check/bin/svelte-check"), "--tsconfig", "./tsconfig.svelte.json"]);
      const server = await preview({ configFile: false, root: directory, build: { outDir: `dist/${framework}` }, preview: { host: "127.0.0.1", port: 0 } });
      const browser = await chromium.launch({ headless: true });
      try {
        const page = await browser.newPage();
        await page.goto(`${server.resolvedUrls.local[0]}${framework}.html`);
        await page.locator("#value").filter({ hasText: /^0$/ }).waitFor();
        assert.deepEqual(await page.evaluate(() => window.runGoConformance()), { passed: true });
        await page.locator("#add").click();
        await page.locator("#value").filter({ hasText: /^2$/ }).waitFor();
        await page.locator("#toggle").click();
        await page.waitForFunction(() => !document.querySelector("#value"));
        for (let i = 0; i < 50 && page.workers().length; i++) await new Promise((resolve) => setTimeout(resolve, 20));
        assert.equal(page.workers().length, 0);
        console.log(`Packed Go ${framework} on Vite ${viteVersion}: clean npm install, types, production actions, conformance and disposal passed`);
      } finally { await browser.close(); await new Promise((resolve) => server.httpServer.close(resolve)); }
    }
  }
} finally { delete process.env.VOOYA_GO_FRAMEWORK; await rm(directory, { force: true, recursive: true }); }
