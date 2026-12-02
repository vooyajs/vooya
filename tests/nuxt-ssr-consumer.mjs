import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { basename, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const root = fileURLToPath(new URL("..", import.meta.url));
const temporary = realpathSync(mkdtempSync(resolve(tmpdir(), "vooya-nuxt-ssr-")));
let server, browser;
let serverOutput = "";
try {
  run("npm", ["run", "build:packages"], root);
  cpSync(resolve(root, "tests/fixtures/nuxt-ssr"), temporary, { recursive: true });
  // Compiler panic locations can otherwise embed the producer's checkout in
  // the WASM itself. Keep this setting local to the packed consumer project.
  mkdirSync(resolve(temporary, ".cargo"));
  writeFileSync(resolve(temporary, ".cargo/config.toml"), `[target.wasm32-unknown-unknown]
rustflags = [${JSON.stringify(`--remap-path-prefix=${temporary}=.`)}]
`);
  const packs = resolve(temporary, "packs");
  mkdirSync(packs);
  const manifestPath = resolve(temporary, "package.json");
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
  for (const name of ["compiler", "core", "provider-rust", "build-core", "vite", "vue"]) {
    const output = run("npm", ["pack", "--pack-destination", packs, "--json"], resolve(root, "packages", name), true);
    manifest.dependencies[`@vooya/${name}`] = `file:${resolve(packs, JSON.parse(output)[0].filename)}`;
  }
  writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
  // The fixture pins @vitejs/devtools to the range shared by Nuxt (*) and
  // Vite (^0.7.1). Selecting 0.8 first makes npm 10 crash while replacing it
  // during optional peer resolution, even with Nuxt devtools disabled.
  run("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund"], temporary);
  const versions = Object.keys(manifest.dependencies).map(name => {
    const { version } = JSON.parse(readFileSync(resolve(temporary, "node_modules", name, "package.json"), "utf8"));
    return `${name}@${version}`;
  });
  const toolchains = ["rustc", "cargo", "wasm-bindgen"].map(tool => run(tool, ["--version"], temporary, true).trim());
  const buildNode = run("node", ["--version"], temporary, true).trim();
  console.log(`Nuxt artifact fixture: build Node ${buildNode}, SSR Node ${process.version}; ${[...versions, ...toolchains].join(", ")}`);
  browser = await chromium.launch({ headless: true });
  run("npm", ["run", "build"], temporary, false, { ...process.env, VOOYA_NUXT_SINGLE_ARTIFACT: "1" });
  await verifyProduction(false);
  await stopServer();

  run("npm", ["run", "build"], temporary);
  verifyArtifactRecovery();
  await verifyProduction(true);
} catch (error) {
  if (serverOutput) console.error(serverOutput);
  throw error;
} finally {
  await browser?.close();
  await stopServer();
  if (process.env.VOOYA_KEEP_NUXT_FIXTURE) console.log(`Kept fixture: ${temporary}`);
  else rmSync(temporary, { recursive: true, force: true });
}

async function verifyProduction(isolated) {
  serverOutput = "";
  const port = await availablePort();
  const url = `http://127.0.0.1:${port}/storefront/`;
  server = spawn(process.execPath, [
    "--import", resolve(temporary, "ssr-wasm-guard.mjs"), resolve(temporary, ".output/server/index.mjs"),
  ], {
    cwd: temporary,
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port) },
    stdio: ["ignore", "pipe", "pipe"],
  });
  server.stdout.on("data", (chunk) => { serverOutput += chunk; });
  server.stderr.on("data", (chunk) => { serverOutput += chunk; });
  let serverError;
  server.on("error", (error) => { serverError = error; });
  const deadline = Date.now() + 30_000;
  while (true) {
    if (serverError) throw serverError;
    if (server.exitCode !== null) throw new Error(`Nuxt exited early:\n${serverOutput}`);
    try { if ((await fetch(url, { signal: AbortSignal.timeout(1000) })).ok) break; } catch {}
    if (Date.now() >= deadline) throw new Error(`Nuxt did not start:\n${serverOutput}`);
    await new Promise((done) => setTimeout(done, 100));
  }
  const pages = await Promise.all([fetch(url), fetch(url)].map(async (response) => {
    const result = await response;
    assert.equal(result.status, 200);
    return result.text();
  }));
  for (const html of pages) {
    assert.equal((html.match(/data-vooya-host/g) ?? []).length, 2);
    assert.equal((html.match(/Store pending/g) ?? []).length, 2);
    assert.ok(!html.includes("Count: 0"), "Rust DOM must not render on the server");
    assert.ok(!html.includes("Checks 3"), "the optional island must not mount on the server");
  }

  const page = await browser.newPage();
  page.setDefaultTimeout(30_000);
  const errors = [], wasmResponses = [], requests = new Set();
  page.on("request", (request) => requests.add(new URL(request.url()).pathname));
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (["error", "warning"].includes(message.type())) errors.push(message.text());
  });
  page.on("response", (response) => {
    // Initial HTML may hint the first WASM using a speculative prefetch. Count
    // actual wasm-bindgen fetches separately; requests above includes both.
    if (response.request().resourceType() === "fetch" && new URL(response.url()).pathname.endsWith(".wasm")) {
      wasmResponses.push({ path: new URL(response.url()).pathname, status: response.status(), type: response.headers()["content-type"] });
    }
  });
  await page.goto(url);
  const first = page.locator("#first");
  const second = page.locator("#second");
  await first.getByRole("button", { name: "Store 0", exact: true }).click();
  await first.getByRole("button", { name: "Count: 1", exact: true }).waitFor();
  await first.getByText("Selected 1", { exact: true }).waitFor();
  await second.getByRole("button", { name: "Store 0", exact: true }).waitFor();
  assert.equal(await first.locator(".counter").evaluate((node) => getComputedStyle(node).display), "flex");
  assert.equal(wasmResponses.length, 1);
  assert.ok(wasmResponses[0].status === 200 && wasmResponses[0].type?.startsWith("application/wasm"));
  const assets = isolated && artifactPaths(url);
  if (assets) await verifyOptionalIsland(page, assets, requests, wasmResponses);

  const before = await page.evaluate(() => ({
    components: globalThis.__vooyaComponentDisposals ?? 0,
    stores: globalThis.__vooyaStoreDisposals ?? 0,
  }));
  await page.evaluate(() => { globalThis.__vooyaNavigationMarker = true; });
  await page.getByRole("link", { name: "Away", exact: true }).click();
  await page.getByRole("heading", { name: "Away from counters" }).waitFor();
  await page.waitForFunction(({ components, stores }) =>
    globalThis.__vooyaComponentDisposals === components + 2 && globalThis.__vooyaStoreDisposals === stores + 2,
  before);
  await page.getByRole("link", { name: "Counters", exact: true }).click();
  await first.getByRole("button", { name: "Store 0", exact: true }).waitFor();
  await second.getByRole("button", { name: "Store 0", exact: true }).waitFor();
  assert.equal(await page.evaluate(() => globalThis.__vooyaNavigationMarker), true, "navigation must not reload the document");
  await first.getByRole("button", { name: "Store 0", exact: true }).click();
  await first.getByRole("button", { name: "Count: 1", exact: true }).waitFor();
  if (assets) {
    const optional = page.locator("#optional");
    await optional.waitFor({ state: "detached" });
    await page.getByRole("button", { name: "Toggle inspection" }).click();
    await optional.getByRole("button", { name: "Checks 3" }).click();
    await optional.getByText("Received 5", { exact: true }).waitFor();
    assert.deepEqual(wasmResponses.map(({ path }) => path), [assets.initial.wasm, assets.optional.wasm],
      "client navigation should reuse the initialized modules");
  }
  assert.deepEqual(errors, []);
  assert.doesNotMatch(serverOutput, /Unexpected server WebAssembly/);
  await page.close();
  console.log(`Nuxt ${isolated ? "isolated artifacts" : "default single artifact"} passed production SSR, hydration and client lifecycle.`);
}

async function verifyOptionalIsland(page, assets, requests, wasmResponses) {
  await page.waitForLoadState("networkidle");
  assert.ok(requests.has(assets.initial.wasm) && requests.has(assets.initial.chunk));
  assert.ok(!requests.has(assets.optional.wasm) && !requests.has(assets.optional.chunk),
    "the optional Rust JS/WASM must remain unfetched before activation");
  const toggle = page.getByRole("button", { name: "Toggle inspection" });
  const optional = page.locator("#optional");
  await toggle.click();
  const button = optional.getByRole("button", { name: "Checks 3" });
  const oldButton = await button.elementHandle();
  await button.click();
  await optional.getByText("Received 5", { exact: true }).waitFor();
  assert.ok(requests.has(assets.optional.chunk));
  assert.deepEqual(wasmResponses.map(({ path }) => path), [assets.initial.wasm, assets.optional.wasm]);
  assert.ok(wasmResponses.every(({ status, type }) => status === 200 && type?.startsWith("application/wasm")));
  await page.locator("#first").getByRole("button", { name: "Store 1", exact: true }).waitFor();
  await toggle.click();
  await optional.waitFor({ state: "detached" });
  assert.equal(await oldButton.evaluate(node => {
    node.click();
    return node.textContent;
  }), "Checks 5", "unmount must release the Rust listener on a retained DOM node");
  await oldButton.dispose();
  await toggle.click();
  await optional.getByText("Received 0", { exact: true }).waitFor();
  await optional.getByRole("button", { name: "Checks 3" }).click();
  await optional.getByText("Received 5", { exact: true }).waitFor();
}

async function stopServer() {
  if (server && server.exitCode === null && server.pid) {
    const stopped = once(server, "exit");
    server.kill("SIGTERM");
    const force = setTimeout(() => server.kill("SIGKILL"), 5000);
    await stopped;
    clearTimeout(force);
  }
  server = undefined;
}

function availablePort() {
  return new Promise((done, reject) => {
    const socket = createServer();
    socket.once("error", reject);
    socket.listen(0, "127.0.0.1", () => {
      const port = socket.address().port;
      socket.close((error) => error ? reject(error) : done(port));
    });
  });
}

function verifyArtifactRecovery() {
  const compiled = (id) => readFileSync(resolve(temporary, "app/.vooya/artifacts", id, "wasm/vooya_app_bg.wasm"));
  const initial = compiled("initial"), optional = compiled("optional");
  assert.ok(!initial.equals(optional), "the two Rust groups must emit different WASM bytes");
  const source = resolve(temporary, "app/src/optional/Inspector.rs");
  const valid = readFileSync(source, "utf8");
  writeFileSync(source, valid + "\ncompile_error!(\"fixture: invalid Inspector\");\n");
  assert.throws(() => run("npm", ["run", "build"], temporary, true), error => {
    const output = `${error.stdout}\n${error.stderr}`;
    assert.match(output, /invalid Inspector/);
    assert.match(output, /Inspector\.rs/);
    return true;
  });
  assert.ok(compiled("initial").equals(initial), "failed optional build altered its sibling");
  assert.ok(compiled("optional").equals(optional), "failed optional build replaced good output");
  writeFileSync(source, valid.replace("count += 1;", "count += 2;"));
  run("npm", ["run", "build"], temporary);
  assert.ok(compiled("initial").equals(initial), "optional recovery changed its sibling's WASM bytes");
  assert.ok(!compiled("optional").equals(optional), "corrected optional unit kept stale WASM bytes");
}

function artifactPaths(base) {
  const publicRoot = resolve(temporary, ".output/public");
  const files = readdirSync(publicRoot, { recursive: true }).map(file => file.replaceAll("\\", "/"));
  const wasm = files.filter(file => file.endsWith(".wasm"));
  assert.equal(wasm.length, 2);
  for (const file of wasm) {
    const bytes = readFileSync(resolve(publicRoot, file));
    assert.ok(!bytes.includes(temporary) && !bytes.includes(root), `checkout path in ${file}`);
  }
  const contentsByFile = new Map(files.filter(file => /\.(?:m?js|css|json|map)$/.test(file))
    .map(file => [file, readFileSync(resolve(publicRoot, file), "utf8")]));
  for (const [file, contents] of contentsByFile) {
    assert.ok(!contents.includes(temporary) && !contents.includes(root), `checkout path in ${file}`);
  }
  function group(id) {
    // Nitro publishes hashed assets. Match the final distribution to the
    // compiler output after recovery, independently of intermediate manifests.
    const expected = readFileSync(resolve(temporary, "app/.vooya/artifacts", id, "wasm/vooya_app_bg.wasm"));
    const assets = wasm.filter(file => expected.equals(readFileSync(resolve(publicRoot, file))));
    assert.equal(assets.length, 1, `missing deployed ${id} WASM`);
    const [asset] = assets;
    const chunks = [...contentsByFile].filter(([file, content]) => file.endsWith(".js") && content.includes(basename(asset)));
    assert.equal(chunks.length, 1, `missing or shared ${id} runtime JS`);
    return { wasm: new URL(asset, base).pathname, chunk: new URL(chunks[0][0], base).pathname };
  }
  const result = { initial: group("initial"), optional: group("optional") };
  assert.notEqual(result.initial.chunk, result.optional.chunk, "runtime JS must split by group");
  return result;
}

function run(command, args, cwd, capture = false, env = process.env) {
  return execFileSync(command, args, { cwd, env, encoding: "utf8", stdio: capture ? "pipe" : "inherit" });
}
