import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { expect } from "@playwright/test";
import { chromium } from "playwright";

const repo = fileURLToPath(new URL("..", import.meta.url));
const example = join(repo, "examples/provider-stores");
const clean = realpathSync(mkdtempSync(join(tmpdir(), "vooya-store-consumer-")));
const providers = ["go", "tinygo", "c", "cpp", "zig"];
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
function runNpm(args, cwd) {
  return execFileSync(npm, args, { cwd, encoding: "utf8", shell: process.platform === "win32" });
}

// Install the two packed adapters in a standalone application with prebuilt
// provider assets. No authored guest files or build scripts enter the consumer.
function prepareConsumer() {
  for (const file of ["index.html", "main.ts", "languages.ts", "store.ts", "contract.ts", "tsconfig.json", "env.d.ts"]) {
    cpSync(join(example, file), join(clean, file));
  }
  for (const provider of ["go", "tinygo", "native"]) {
    mkdirSync(join(clean, provider));
    cpSync(join(example, provider, "loader.ts"), join(clean, provider, "loader.ts"));
    cpSync(join(example, provider, "generated"), join(clean, provider, "generated"), { recursive: true });
  }
  cpSync(join(example, "native/from-wasm.ts"), join(clean, "native/from-wasm.ts"));
  const dependencies = {};
  for (const name of ["vue", "react", "react-dom", "vite"]) {
    dependencies[name] = JSON.parse(readFileSync(join(repo, "node_modules", name, "package.json"), "utf8")).version;
  }
  for (const adapter of ["vue", "react"]) {
    const [packed] = JSON.parse(runNpm(["pack", "--json", "--pack-destination", clean], join(repo, "packages", adapter)));
    dependencies["@vooya/" + adapter] = "file:./" + packed.filename;
  }
  writeFileSync(join(clean, "package.json"), JSON.stringify({ private: true, type: "module", dependencies }));
  // Carry the checkout's locked third-party resolutions into the new install.
  // npm prunes unused entries and resolves the two adapters from our tarballs.
  const lock = JSON.parse(readFileSync(join(repo, "package-lock.json"), "utf8"));
  const external = Object.entries(lock.packages).filter(([path, pkg]) =>
    path.startsWith("node_modules/") && !pkg.link && pkg.resolved?.startsWith("https://"));
  writeFileSync(join(clean, "package-lock.json"), JSON.stringify({
    lockfileVersion: 3,
    packages: { "": { dependencies }, ...Object.fromEntries(external) },
  }));
  runNpm(["install", "--ignore-scripts", "--prefer-offline", "--no-audit", "--no-fund"], clean);
}

async function testHosts(browser, url, language) {
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  try {
    await page.goto(url + "?language=" + language);
    const vue = page.getByRole("region", { name: "Vue", exact: true });
    const react = page.getByRole("region", { name: "React", exact: true });
    const count = (host, n) => expect(host.locator("output")).toHaveText("counter: " + n);
    await count(vue, 0);
    await count(react, 0);
    await vue.getByRole("button", { name: "Add" }).click();
    await count(vue, 1);
    await count(react, 0);
    await react.getByRole("button", { name: "Add" }).click();
    await count(react, 1);
    await vue.getByRole("button", { name: "Unmount" }).click();
    await react.getByRole("button", { name: "Add" }).click();
    await count(react, 2);
    await vue.getByRole("button", { name: "Mount", exact: true }).click();
    await count(vue, 0);
    await count(react, 2);
    await react.getByRole("button", { name: "Reset" }).click();
    await count(react, 0);
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

async function testColdLoad(browser, url, language, failFirst) {
  const page = await browser.newPage();
  try {
    let release;
    const response = new Promise(resolve => { release = resolve; });
    const requested = page.waitForRequest(request => new URL(request.url()).pathname.endsWith(".wasm"), { timeout: 10000 });
    let fail = failFirst;
    await page.route(url => url.pathname.endsWith(".wasm"), async route => {
      await response;
      if (fail) await route.fulfill({ status: 503, body: "Temporarily unavailable" });
      else await route.continue();
    });
    await page.goto(url + "?language=" + language, { waitUntil: "domcontentloaded" });
    await requested;
    const vue = page.getByRole("region", { name: "Vue", exact: true });
    const react = page.getByRole("region", { name: "React", exact: true });
    await vue.getByRole("button", { name: "Unmount" }).click();
    release();
    if (failFirst) await expect(react.locator("output")).toContainText("503");
    else await expect(react.locator("output")).toHaveText("counter: 0");
    await expect(vue.locator("output")).toHaveCount(0);
    fail = false;
    await vue.getByRole("button", { name: "Mount", exact: true }).click();
    await expect(vue.locator("output")).toHaveText("counter: 0");
    await react.getByRole("button", { name: "Unmount" }).click();
    await react.getByRole("button", { name: "Mount", exact: true }).click();
    await expect(react.locator("output")).toHaveText("counter: 0");
  } finally {
    await page.close();
  }
}

async function testContract(browser, url) {
  const page = await browser.newPage();
  try {
    await page.goto(url + "?language=c");
    const results = await page.evaluate(async languages => {
      const { counterFactory } = await import("./languages.ts");
      const rejected = (action, type) => {
        try { action(); } catch (error) { return error instanceof type; }
        return false;
      };
      // Keep one Store of every kind alive concurrently, including both Go runtimes.
      const globalGo = window.Go;
      const stores = await Promise.all(languages.map(name => counterFactory(name)()));
      if (globalGo !== window.Go) throw new Error("Provider replaced window.Go");
      return stores.map(store => {
        const changes = [];
        const initial = store.getSnapshot();
        const stop = store.subscribe(() => changes.push(store.getSnapshot().count));
        const invalid = [NaN, 2 ** 31, 1.5, "3", -1].every(value => rejected(() => store.add(value), RangeError));
        const kept = store.getSnapshot() === initial;
        store.add(0);
        store.add(0x7fffffff);
        store.add(0x7fffffff);
        store.add(1);
        const overflow = rejected(() => store.add(1), RangeError);
        const max = store.getSnapshot().count;
        store.add(-0x80000000);
        store.reset();
        store.reset();
        stop();
        let late = 0;
        store.subscribe(() => store.dispose());
        store.subscribe(() => { late++; });
        store.add(1);
        store.dispose();
        return { initial, invalid, kept, changes, overflow, max, late, closed: rejected(() => store.add(1), Error) };
      });
    }, providers);
    for (const result of results) {
      assert.deepEqual(result, {
        initial: { count: 0, label: "counter" }, invalid: true, kept: true,
        changes: [2147483647, 4294967294, 4294967295, 2147483647, 0],
        overflow: true, max: 4294967295, late: 0, closed: true,
      });
    }
  } finally {
    await page.close();
  }
}

// Supply malformed inputs and backend snapshots through the same entry each
// real provider uses. An invalid read must leave the previous snapshot visible.
async function testFieldDiagnostics(browser, url) {
  const page = await browser.newPage();
  try {
    await page.goto(url + "?language=c");
    const results = await page.evaluate(async () => {
      const { createCounter } = await import("./store.ts");
      let value = { count: 0, label: "counter" };
      let writes = 0;
      let disposals = 0;
      const backend = {
        read: () => value,
        add: () => { writes++; },
        reset() {},
        dispose: () => { disposals++; },
      };
      const store = await createCounter(async () => backend);
      const original = store.getSnapshot();
      let changes = 0;
      store.subscribe(() => { changes++; });
      function failure(operation) {
        try { operation(); } catch (error) { return [error.name, error.message]; }
        throw new Error("Expected a contract error");
      }
      const input = failure(() => store.add(-0x80000001));
      const writesAfterInput = writes;
      const invalid = [null, {}, { count: 0x100000000, label: "counter" },
        { count: 1.5, label: "counter" }, { count: 0, label: 3 }].map(next => {
        value = next;
        return failure(() => store.reset());
      });
      const kept = original === store.getSnapshot() && changes === 0;
      value = { count: 0xffffffff, label: "updated" };
      store.reset();
      const accepted = store.getSnapshot();
      value.label = "changed outside the Store";
      store.dispose();
      value = { count: "0", label: "counter" };
      let startupError;
      try { await createCounter(async () => backend); }
      catch (error) { startupError = [error.name, error.message]; }
      return { input, writesAfterInput, invalid, kept, accepted, frozen: Object.isFrozen(accepted),
        changes, startupError, disposals };
    });
    const badCount = ["TypeError", "Counter.snapshot.count must be a u32"];
    assert.deepEqual(results, {
      input: ["RangeError", "Counter.add.delta must be an i32"], writesAfterInput: 0,
      invalid: [["TypeError", "Counter.snapshot must be a record"], badCount, badCount, badCount,
        ["TypeError", "Counter.snapshot.label must be a string"]],
      kept: true, accepted: { count: 0xffffffff, label: "updated" }, frozen: true, changes: 1,
      startupError: badCount, disposals: 2,
    });
  } finally {
    await page.close();
  }
}

async function testSourceEdits(vite, browser) {
  cpSync(join(example, "vite.config.ts"), join(clean, "vite.config.ts"));
  for (const dir of ["native", "go", "tinygo"]) {
    cpSync(join(example, dir), join(clean, dir), { recursive: true,
      filter: path => !path.endsWith("/generated") && !path.endsWith("\\generated") });
  }
  const server = await vite.createServer({ root: clean, logLevel: "silent", server: { host: "127.0.0.1", port: 0 } });
  let page;
  try {
    await server.listen();
    page = await browser.newPage();
    await page.goto(`http://127.0.0.1:${server.httpServer.address().port}/?language=c`);
    const output = page.locator("#vue output");
    await expect(output).toHaveText("counter: 0");
    const file = join(clean, "native/counter.c");
    const authored = readFileSync(file, "utf8");
    writeFileSync(file, authored + "\n#error invalid counter source\n");
    await expect(page.locator("vite-error-overlay")).toBeAttached({ timeout: 30000 });
    writeFileSync(file, authored.replace('= "counter";', '= "rebuilt";'));
    await expect(output).toHaveText("rebuilt: 0", { timeout: 30000 });
    await expect(page.locator("#react output")).toHaveText("rebuilt: 0");
    console.log("C source edit recovered from a compiler error in both browser hosts");
  } finally {
    try { await page?.close(); } finally { await server.close(); }
  }
}

let browser;
try {
  prepareConsumer();
  const entry = join(clean, "test-vite.mjs");
  writeFileSync(entry, 'export * from "vite";\n');
  const vite = await import(pathToFileURL(entry));
  const base = "/nested/stores/";
  const config = { root: clean, base, configFile: false, logLevel: "warn" };
  browser = await chromium.launch();
  for (const mode of ["development", "production"]) {
    const options = { host: "127.0.0.1", port: 0 };
    let server;
    try {
      if (mode === "development") {
        server = await vite.createServer({ ...config, server: options });
        await server.listen();
      } else {
        await vite.build(config);
        server = await vite.preview({ ...config, preview: options });
      }
      const url = `http://127.0.0.1:${server.httpServer.address().port}${base}`;
      if (mode === "development") {
        await testContract(browser, url);
        await testFieldDiagnostics(browser, url);
      }
      for (const language of providers) {
        await testHosts(browser, url, language);
        if (mode === "production") {
          await testColdLoad(browser, url, language, true);
          await testColdLoad(browser, url, language, false);
        }
        console.log(`${language}: Vue and React ${mode} Store checks passed`);
      }
    } finally {
      await server?.close();
    }
  }
  if (process.argv.includes("--source-edits")) await testSourceEdits(vite, browser);
} finally {
  try { await browser?.close(); } finally { rmSync(clean, { recursive: true, force: true }); }
}
