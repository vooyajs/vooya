import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { chromium } from "playwright";

const repository = fileURLToPath(new URL("..", import.meta.url));
const viteVersion = { "7": "7.3.8", "8": "8.4.1" }[process.argv[2] ?? "7"];
if (!viteVersion) throw new Error("Choose Vite major 7 or 8.");
const scratch = realpathSync(mkdtempSync(join(tmpdir(), "vooya-native-vite-")));
const app = join(scratch, "app");
const packs = join(scratch, "packs");
const base = "/fixtures/native/";
let browser;
let server;
try {
  cpSync(join(repository, "tests/fixtures/freestanding-vite"), app, { recursive: true });
  cpSync(join(repository, "examples/provider-stores/native/counter.c"), join(app, "src/counter.c"));
  mkdirSync(packs);
  const pack = JSON.parse(npm(["pack", "--json", "--pack-destination", packs], join(repository, "examples/freestanding-vite"), true));
  npm(["install", "--ignore-scripts", "--no-fund", "--no-audit", "vite@" + viteVersion, join("..", "packs", pack[0].filename)], app);

  const consumer = createRequire(join(app, "package.json"));
  const vite = await import(pathToFileURL(consumer.resolve("vite")).href);
  execFileSync(process.execPath, [consumer.resolve("typescript/bin/tsc"), "--noEmit"], { cwd: app, stdio: "inherit" });
  await vite.build({ root: app });
  browser = await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const host = { host: "127.0.0.1", port: 0 };

  server = await vite.preview({ root: app, preview: host });
  await page.goto(serverUrl(server));
  const production = await verifyCalculations(page, 17);
  for (const { url } of Object.values(production)) {
    const asset = new URL(url).pathname.slice(base.length);
    assert.ok(asset.endsWith(".wasm"), `Expected a separate emitted WASM file: ${asset}`);
    assert.deepEqual([...readFileSync(join(app, "dist", asset)).subarray(0, 4)], [0, 97, 115, 109]);
  }
  assert.deepEqual(errors, []);
  await server.close();

  server = await vite.createServer({ root: app, server: host });
  await server.listen();
  await page.goto(serverUrl(server));
  await verifyCalculations(page, 17);
  const cFile = join(app, "src/calc.c");
  const original = readFileSync(cFile, "utf8");
  writeFileSync(cFile, original.replace("value + 7", "value + 13"));
  await verifyCalculations(page, 23);
  assert.deepEqual(errors, []);

  // Vite can send a compilation diagnostic through HMR or an HTTP transform error.
  const marker = "NATIVE_C_FIXTURE_COMPILE_ERROR";
  const diagnostic = Promise.any([
    page.waitForFunction((text) => document.querySelector("vite-error-overlay")?.shadowRoot?.textContent.includes(text), marker, { timeout: 30_000 }),
    page.waitForResponse(async (response) => response.status() === 500 && (await response.text()).includes(marker), { timeout: 30_000 }),
  ]);
  writeFileSync(cFile, `${original}\n#error ${marker}\n`);
  await diagnostic;
  errors.length = 0;
  writeFileSync(cFile, original.replace("value + 7", "value + 19"));
  await verifyCalculations(page, 29);
  await page.locator("vite-error-overlay").waitFor({ state: "detached" });
  assert.deepEqual(errors, []);
  console.log(`Verified packed ${pack[0].name}@${pack[0].version} with Vite ${vite.version} and Chromium ${browser.version()}: C, C++, and Zig production URLs, dev edits, compilation errors, and recovery.`);
} finally {
  try {
    await browser?.close();
  } finally {
    try {
      await server?.close();
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }
}

function npm(args, cwd, capture = false) {
  const options = { cwd, encoding: "utf8", stdio: capture ? ["ignore", "pipe", "inherit"] : "inherit" };
  if (process.env.npm_execpath?.endsWith("npm-cli.js")) {
    return execFileSync(process.execPath, [process.env.npm_execpath, ...args], options);
  }
  return execFileSync("npm", args, { ...options, shell: process.platform === "win32" });
}

function serverUrl(server) {
  return `http://127.0.0.1:${server.httpServer.address().port}${base}`;
}

async function verifyCalculations(page, expectedC) {
  const handle = await page.waitForFunction((expected) => {
    const text = document.getElementById("result")?.textContent;
    if (!text) return false;
    const results = JSON.parse(text);
    return results.c.value === expected && results;
  }, expectedC, { timeout: 30_000 });
  const results = await handle.jsonValue();
  await handle.dispose();
  assert.deepEqual(Object.keys(results).sort(), ["c", "cpp", "zig"]);
  assert.equal(results.cpp.value, 21);
  assert.equal(results.zig.value, 31);
  const urls = Object.values(results).map(({ url }) => new URL(url));
  assert.equal(new Set(urls.map(url => url.href)).size, 3);
  for (const url of urls) {
    assert.equal(url.origin, new URL(page.url()).origin);
    assert.ok(url.pathname.startsWith(base), `WASM URL escaped the configured Vite base: ${url}`);
  }
  return results;
}
