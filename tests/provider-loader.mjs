import assert from "node:assert/strict";
import { copyFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { build, createServer, preview } from "vite";

// (module (global $n (mut i32) (i32.const 0))
//   (func (export "add") (param i32) (result i32)
//     (global.set $n (i32.add (global.get $n) (local.get 0))) (global.get $n)))
const counter = Uint8Array.of(
  0, 97, 115, 109, 1, 0, 0, 0, 1, 6, 1, 96, 1, 127, 1, 127, 3, 2, 1, 0,
  6, 6, 1, 127, 1, 65, 0, 11, 7, 7, 1, 3, 97, 100, 100, 0, 0,
  10, 13, 1, 11, 0, 35, 0, 32, 0, 106, 36, 0, 35, 0, 11,
);

const fixture = fileURLToPath(new URL("./fixtures/provider-loader/", import.meta.url));
const root = mkdtempSync(resolve(fixture, "node-test-"));
const release = resolve(root, "release");
const host = "127.0.0.1";
const config = {
  root, logLevel: "error", envFile: false, cacheDir: resolve(root, ".cache"),
  server: { host, port: 0, hmr: false }, preview: { host, port: 0 },
};
const path = process.env.PATH;
const environment = process.env.NODE_ENV;
const seed = resolve(release, "seed.data");
const address = server => "http://" + host + ":" + server.address().port + "/preview/lab/";
let browser;
try {
  mkdirSync(release);
  for (const file of ["index.html", "provider.ts", "vite.config.ts"]) {
    copyFileSync(resolve(fixture, file), resolve(root, file));
  }
  copyFileSync(resolve(fixture, "loader.js"), resolve(release, "loader.js"));
  writeFileSync(resolve(release, "counter.wasm"), counter);
  writeFileSync(seed, Uint8Array.of(7));
  browser = await chromium.launch();
  process.env.PATH = "";
  const dev = await createServer(config);
  try {
    await dev.listen();
    await exercise(dev.httpServer);
    await exerciseUpdate(dev);
  } finally {
    await dev.close();
  }
  if (environment === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = environment;
  renameSync(seed, seed + ".missing");
  await assert.rejects(build({ ...config, logLevel: "silent" }), /seed\.data/);
  writeFileSync(seed, Uint8Array.of(7));
  await build(config);
  const production = await preview(config);
  try {
    await exercise(production.httpServer);
  } finally {
    await production.close();
  }
} finally {
  if (path === undefined) delete process.env.PATH;
  else process.env.PATH = path;
  if (environment === undefined) delete process.env.NODE_ENV;
  else process.env.NODE_ENV = environment;
  await browser?.close();
  rmSync(root, { recursive: true, force: true });
}

async function exercise(server) {
  const page = await browser.newPage();
  const base = address(server);
  const errors = [];
  const requests = [];
  let failNextData = false;
  page.setDefaultTimeout(8000);
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    const compile = WebAssembly.compile;
    window.compileCalls = 0;
    WebAssembly.compile = (...args) => {
      window.compileCalls++;
      return compile(...args);
    };
  });
  async function assertLoadCounts(label, pairs, compilations) {
    for (const path of requests) assert.ok(path.startsWith("/preview/lab/"), path);
    const wasm = requests.filter(file => file.endsWith(".wasm")).length;
    const data = requests.filter(file => file.endsWith(".data")).length;
    const calls = await page.evaluate(() => {
      const count = window.compileCalls;
      window.compileCalls = 0;
      return count;
    });
    assert.deepEqual([wasm, data, calls], [pairs, pairs, compilations], label);
    console.log(label, { wasm, data, compileCalls: calls });
    requests.length = 0;
  }
  await page.route("**/*", route => {
    const request = route.request();
    if (request.resourceType() === "fetch") {
      const file = new URL(request.url()).pathname;
      requests.push(file);
      if (failNextData && file.endsWith(".data")) {
        failNextData = false;
        return route.fulfill({ status: 503, body: "Offline" });
      }
    }
    return route.continue();
  });
  await page.goto(base);
  await page.waitForFunction(() => window.counter !== undefined);
  assert.deepEqual(requests, []);
  // Use the same loader and asset URLs in both cases. Playwright routing
  // disables HTTP caching, so these counts describe application requests.
  const direct = await page.evaluate(async () => {
    const [left, right] = await Promise.all([window.counter.openDirect(), window.counter.openDirect()]);
    const values = [left.add(2), right.add(5)];
    left.dispose();
    right.dispose();
    return values;
  });
  assert.deepEqual(direct, [9, 12]);
  await assertLoadCounts("Independent initialization", 2, 2);

  failNextData = true;
  const failure = await page.evaluate(async () => {
    const attempts = await Promise.allSettled([window.counter.open(), window.counter.open()]);
    return attempts.map(result => result.reason?.message);
  });
  assert.match(failure[0], /\.data.*503/);
  assert.equal(failure[1], failure[0]);
  await assertLoadCounts("Shared failure", 1, 0);

  const outcome = await page.evaluate(async () => {
    const [left, right] = await Promise.all([window.counter.open(), window.counter.open()]);
    const values = [left.add(2), right.add(5)];
    left.dispose();
    values.push(right.add(1));
    right.dispose();
    return values;
  });
  assert.deepEqual(outcome, [9, 12, 13]);
  await assertLoadCounts("Shared retry", 1, 1);

  assert.equal(await page.evaluate(firstValue), 7);
  await assertLoadCounts("Remount after disposal", 0, 0);
  assert.deepEqual(errors, []);
  await page.close();
}

async function firstValue() {
  const instance = await window.counter.open();
  const value = instance.add(0);
  instance.dispose();
  return value;
}

async function exerciseUpdate(dev) {
  const base = address(dev.httpServer);
  const page = await browser.newPage();
  const next = await browser.newPage();
  async function edit(value) {
    const before = dev.watcher.listenerCount("change");
    let timer, changed;
    try {
      await new Promise((done, reject) => {
        changed = file => {
          if (resolve(file) === seed) done();
        };
        timer = setTimeout(() => reject(new Error("Missing seed update")), 5000);
        dev.watcher.on("change", changed);
        writeFileSync(seed, Uint8Array.of(value));
      });
    } finally {
      clearTimeout(timer);
      dev.watcher.off("change", changed);
    }
    assert.equal(dev.watcher.listenerCount("change"), before, "seed watcher leaked");
    await next.goto(base);
    await next.waitForFunction(() => window.counter !== undefined);
    assert.equal(await next.evaluate(firstValue), value);
  }

  await page.goto(base);
  await page.waitForFunction(() => window.counter !== undefined);
  await edit(11);
  const old = page.waitForRequest(request => request.url().endsWith(".data"));
  assert.equal(await page.evaluate(firstValue), 7, "an older page must not mix in newer bytes");
  const url = (await old).url();
  await edit(13);
  assert.equal((await fetch(url)).status, 404, "retire the oldest revision");
  await next.close();
  await page.close();
  console.log("Delayed startup and revision expiry passed");
}
