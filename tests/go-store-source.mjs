import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { build, createServer, preview } from "vite";
const root = resolve("tests/fixtures/go-store");
const configFile = resolve(root, "vite.config.mjs");
const doctor = JSON.parse(execFileSync(process.execPath, [resolve("packages/vite/bin/vooya.mjs"), "doctor", "--provider", "go", "--json"], { encoding: "utf8" }));
assert.equal(doctor.ok, true);
assert.equal(doctor.provider, "go");
assert.deepEqual(doctor.target, { goos: "js", goarch: "wasm" });
const browser = await chromium.launch({ headless: true });
async function verifyPage(page, url) {
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(url);
  await page.locator("#value").filter({ hasText: /^0$/ }).waitFor();
  await page.locator("#add").click();
  await page.locator("#value").filter({ hasText: /^2$/ }).waitFor();
  assert.equal(await page.locator("#label").textContent(), "2/3");
  assert.deepEqual(await page.evaluate(() => window.runGoConformance()), { passed: true });
  await page.locator("#toggle").click();
  await page.waitForFunction(() => !document.querySelector("#value"));
  // Worker teardown is asynchronous; poll worker inventory outside the page.
  for (let i = 0; i < 50 && page.workers().length; i++) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(page.workers().length, 0, "unmount must close all workers");
  await page.locator("#toggle").click();
  await page.locator("#value").filter({ hasText: /^0$/ }).waitFor();
  assert.deepEqual(errors, []);
}
try {
  for (const framework of ["vue", "react", "solid", "svelte"]) {
    process.env.VOOYA_GO_FRAMEWORK = framework;
    await build({ configFile });
    execFileSync(process.execPath, [resolve("node_modules/typescript/bin/tsc"), "-p", resolve(root, `tsconfig.${framework}.json`)], { stdio: "inherit" });
    if (framework === "svelte") execFileSync(process.execPath, [resolve("node_modules/svelte-check/bin/svelte-check"), "--workspace", root, "--tsconfig", "./tsconfig.svelte.json"], { stdio: "inherit" });
    const server = await preview({ configFile, preview: { host: "127.0.0.1", port: 0 } });
    const page = await browser.newPage();
    try {
      await verifyPage(page, `${server.resolvedUrls.local[0]}${framework}.html`);
      console.log(`Go ${framework}: production, math/big, contracts, cancellation, disposal and remount passed`);
    } finally { await page.close(); await new Promise((resolve) => server.httpServer.close(resolve)); }
  }
  for (const framework of ["vue", "solid", "svelte"]) {
    process.env.VOOYA_GO_FRAMEWORK = framework;
    const server = await createServer({ configFile, server: { host: "127.0.0.1", port: 0 } });
    const sourcePath = resolve(root, "model/main.go");
    const original = await readFile(sourcePath, "utf8");
    const dependencyPath = resolve(root, "rational/label.go");
    const originalDependency = await readFile(dependencyPath, "utf8");
    await server.listen();
    const page = await browser.newPage();
    try {
      await verifyPage(page, `${server.resolvedUrls.local[0]}${framework}.html`);
      await page.locator("#add").click();
      await page.locator("#value").filter({ hasText: /^2$/ }).waitFor();
      const wasmPath = resolve(root, `.vooya/go/${framework}/program.wasm`);
      const previous = await readFile(wasmPath);
      await writeFile(sourcePath, `${original}\nsyntax error here\n`);
      await page.waitForFunction(() => !!document.querySelector("vite-error-overlay"));
      assert.deepEqual(await readFile(wasmPath), previous, "failed compilation must preserve the last artifact");
      await writeFile(sourcePath, original.replace('Label: "ready"', 'Label: "rebuilt"'));
      await page.locator("#label").filter({ hasText: /^rebuilt$/ }).waitFor({ timeout: 30000 });
      assert.equal(await page.locator("#value").textContent(), "0");
      assert.equal(page.workers().length, 1, "reload must replace the old runtime");
      await page.locator("#add").click();
      await page.locator("#value").filter({ hasText: /^2$/ }).waitFor();
      await writeFile(dependencyPath, originalDependency.replace(".RatString()", '.RatString() + " updated"'));
      await page.locator("#value").filter({ hasText: /^0$/ }).waitFor({ timeout: 30000 });
      await page.locator("#add").click();
      await page.locator("#label").filter({ hasText: /^2\/3 updated$/ }).waitFor();
      console.log(`Go ${framework} dev: diagnostics, retained artifact, rebuild recovery, dependency invalidation and runtime replacement passed`);
    } finally { await writeFile(sourcePath, original); await writeFile(dependencyPath, originalDependency); await page.close(); await server.close(); }
  }
} finally { await browser.close(); delete process.env.VOOYA_GO_FRAMEWORK; }
