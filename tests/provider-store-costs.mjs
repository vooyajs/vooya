// Local measurement for the browser counter examples. Requires prebuilt guests.
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { chromium } from "playwright";
import { build, preview } from "vite";

const root = fileURLToPath(new URL("../examples/provider-stores/", import.meta.url));
const dist = mkdtempSync(join(tmpdir(), "vooya-counter-costs-"));
const entry = "virtual:counter-costs";
let browser;
let server;
try {
  await build({
    root, configFile: false, logLevel: "warn",
    plugins: [{
      name: "counter-costs",
      resolveId(id) { if (id === entry) return "\0" + id; },
      load(id) {
        if (id === "\0" + entry) return 'import { counterFactory } from "/languages.ts"; globalThis.counterFactory = counterFactory;';
      },
    }],
    build: { outDir: dist, emptyOutDir: true, rollupOptions: { input: entry, output: { entryFileNames: "measure.js" } } },
  });
  writeFileSync(join(dist, "index.html"), '<!doctype html><title>Counter costs</title><script type="module" src="./measure.js"></script>');
  server = await preview({ root, configFile: false, build: { outDir: dist }, preview: { host: "127.0.0.1", port: 0 } });
  const url = `http://127.0.0.1:${server.httpServer.address().port}/`;
  browser = await chromium.launch();
  console.log("Node", process.version, process.platform, process.arch, "Chromium", browser.version());
  const median = values => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
  const table = [];
  for (const language of ["go", "tinygo", "c", "cpp", "zig"]) {
    const ready = [], updates = [], disposal = [];
    let wasmBytes, wasmGzipBytes, lazyJsGzipBytes;
    for (let trial = 0; trial < 9; trial++) {
      // A fresh context has its own HTTP cache and application/module instances.
      const context = await browser.newContext();
      try {
        const page = await context.newPage();
        await page.goto(url);
        const scripts = [];
        page.on("response", res => {
          if (new URL(res.url()).pathname.endsWith(".js")) scripts.push(res);
        });
        const response = page.waitForResponse(res => new URL(res.url()).pathname.endsWith(".wasm") && res.ok());
        const sample = await page.evaluate(async name => {
          const create = globalThis.counterFactory(name);
          const start = performance.now();
          const store = await create();
          const first = performance.now();
          let notices = 0;
          store.subscribe(() => { notices++; });
          const updateStart = performance.now();
          for (let i = 0; i < 1000; i++) store.add(1);
          const after = performance.now();
          const count = store.getSnapshot().count;
          const disposeStart = performance.now();
          store.dispose();
          return { ready: first - start, updates: after - updateStart, disposal: performance.now() - disposeStart, count, notices };
        }, language);
        assert.equal(sample.count, 1000);
        assert.equal(sample.notices, 1000);
        const body = await (await response).body();
        wasmBytes = body.length;
        wasmGzipBytes = gzipSync(body).length;
        const scriptBodies = await Promise.all(scripts.map(res => res.body()));
        lazyJsGzipBytes = scriptBodies.reduce((sum, js) => sum + gzipSync(js).length, 0);
        ready.push(sample.ready);
        updates.push(sample.updates);
        disposal.push(sample.disposal);
      } finally {
        await context.close();
      }
    }
    const memory = await inspectDisposal(browser, url, language);
    table.push({ language, wasmBytes, wasmGzipBytes, lazyJsGzipBytes, ...memory, readyMs: median(ready).toFixed(1),
      thousandUpdatesMs: median(updates).toFixed(1), disposeMs: median(disposal).toFixed(1) });
  }
  console.table(table);
} finally {
  try { await browser?.close(); } finally {
    try { await server?.close(); } finally { rmSync(dist, { recursive: true, force: true }); }
  }
}

async function inspectDisposal(browser, url, language) {
  const page = await browser.newPage();
  try {
    // Observe guest memory separately from wall-clock measurements. Keep the
    // disposed public handles reachable to catch accidental ownership of WASM.
    await page.addInitScript(() => {
      const observed = [];
      window.guestMemories = observed;
      const instantiate = WebAssembly.instantiate.bind(WebAssembly);
      WebAssembly.instantiate = async (...args) => {
        const result = await instantiate(...args);
        const instance = result.instance ?? result;
        const memory = Object.values(instance.exports).find(value => value instanceof WebAssembly.Memory);
        if (memory) observed.push(new WeakRef(memory));
        return result;
      };
    });
    await page.goto(url);
    const linearBytes = await page.evaluate(async name => {
      const create = window.counterFactory(name);
      window.disposedStores = [];
      let bytes;
      for (let cycle = 0; cycle < 12; cycle++) {
        const store = await create();
        store.add(1);
        bytes ??= window.guestMemories.at(-1)?.deref()?.buffer.byteLength;
        store.dispose();
        window.disposedStores.push(store);
      }
      return bytes;
    }, language);
    assert.ok(linearBytes > 0, "guest did not export observable linear memory");
    const session = await page.context().newCDPSession(page);
    await session.send("HeapProfiler.collectGarbage");
    const observed = await page.evaluate(() => ({
      total: window.guestMemories.length,
      live: window.guestMemories.filter(ref => ref.deref() !== undefined).length,
    }));
    assert.equal(observed.total, 12);
    return { linearBytes, retainedOf12: observed.live };
  } finally {
    await page.close();
  }
}
