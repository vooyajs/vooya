import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { build, createServer, preview } from "vite";
import { chromium } from "playwright";

const root = resolve("tests/fixtures/go-store");
const configFile = resolve(root, "vite.mixed.config.mjs");
await build({ configFile });
const declaration = await readFile(resolve(root, ".vooya/mixed/go/Statistics/store.d.ts"), "utf8");
assert.match(declaration, /@vooya\/vue/);
await readFile(resolve(root, ".vooya/mixed/types/rust/Counter.d.rs.ts"));
const browser = await chromium.launch({ headless: true });
const errors = [];
async function verify(server) {
  const page = await browser.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`${server.resolvedUrls.local[0]}mixed.html`);
  await page.waitForFunction(() => typeof window.runMixedStores === "function");
  assert.deepEqual(await page.evaluate(() => window.runMixedStores()), { rust: 3, go: 2, label: "2/3" });
  return page;
}
try {
  const production = await preview({ configFile, preview: { host: "127.0.0.1", port: 0 } });
  try { await (await verify(production)).close(); }
  finally { await new Promise((resolve) => production.httpServer.close(resolve)); }
  const server = await createServer({ configFile, server: { host: "127.0.0.1", port: 0 } });
  const dependencyPath = resolve(root, "rational/label.go");
  const original = await readFile(dependencyPath, "utf8");
  try {
    await server.listen();
    const page = await verify(server);
    const navigated = page.waitForEvent("framenavigated");
    await writeFile(dependencyPath, original.replace(".RatString()", '.RatString() + " mixed"'));
    await navigated;
    await page.waitForFunction(() => typeof window.runMixedStores === "function");
    assert.deepEqual(await page.evaluate(() => window.runMixedStores()), { rust: 3, go: 2, label: "2/3 mixed" });
    await page.close();
  } finally { await writeFile(dependencyPath, original); await server.close(); }
  assert.deepEqual(errors, []);
  console.log("Unified Rust + Go: production actions, shared workspace and dev rebuild coexistence passed");
} finally { await browser.close(); }
