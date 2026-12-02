import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath, pathToFileURL } from "node:url";

test("Go shares initialization, retries failed assets and exits after cleanup", async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "vooya-go-runtime-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const assets = join(directory, "go/generated");
  mkdirSync(assets, { recursive: true });
  copyFileSync(new URL("../contract.ts", import.meta.url), join(directory, "contract.ts"));
  const loader = join(directory, "go/loader.ts");
  copyFileSync(new URL("loader.ts", import.meta.url), loader);
  execFileSync(process.execPath, [fileURLToPath(new URL("build.mjs", import.meta.url)), assets]);
  const { loadCounter } = await import(pathToFileURL(loader).href);
  const { createGo, wasmUrl } = await import(pathToFileURL(join(assets, "artifact.mjs")).href);
  const bytes = readFileSync(wasmUrl);
  const originalConstructor = globalThis.Go;
  let requests = 0;
  t.mock.method(globalThis, "fetch", async (url) => {
    assert.equal(url.href, wasmUrl.href);
    requests++;
    if (requests === 1) return new Response(null, { status: 404 });
    if (requests === 2) return new Response(new Uint8Array([0]));
    return new Response(bytes);
  });
  await assert.rejects(loadCounter(), /HTTP 404/);
  await assert.rejects(loadCounter(), /does not match/);

  const [first, sibling] = await Promise.all([loadCounter(), loadCounter()]);
  assert.equal(requests, 3);
  first.add(0x7fffffff);
  first.add(0x7fffffff);
  first.add(1);
  assert.throws(() => first.add(1), RangeError);
  assert.deepEqual(first.read(), { count: 0xffffffff, label: "counter" });
  assert.deepEqual(sibling.read(), { count: 0, label: "counter" });
  first.dispose();
  assert.throws(() => first.read(), /disposed/);

  const pending = loadCounter();
  sibling.dispose();
  const successor = await pending;
  assert.equal(requests, 3);
  successor.add(3);
  successor.dispose();
  successor.dispose();
  const fresh = await loadCounter();
  assert.equal(requests, 4);
  assert.equal(fresh.read().count, 0);
  fresh.dispose();

  // Observe completion of the actual Go.run Promise, separately from releasing
  // the Store's js.Func. A leaked resident main goroutine would time out here.
  let stop;
  const go = createGo((create, stopRuntime) => {
    assert.equal(typeof create, "function");
    stop = stopRuntime;
  });
  const { instance } = await WebAssembly.instantiate(bytes, go.importObject);
  const exited = go.run(instance);
  assert.equal(typeof stop, "function");
  stop();
  await exited;
  assert.equal(globalThis.Go, originalConstructor);
});
