import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { chromium } from "playwright";
import { startDevServer, stopDevServer } from "./helpers/dev-server.mjs";

const viteMajor = process.argv[2] ?? "7";
assert.ok(["7", "8"].includes(viteMajor), "expected Vite major 7 or 8");
const requestedFramework = process.argv[3];
const supportedFrameworks = ["vue", "react", "solid", "svelte"];
assert.ok(!requestedFramework || requestedFramework === "experimental" || supportedFrameworks.includes(requestedFramework), "Unknown artifact fixture");
const frameworks = requestedFramework === "experimental" ? ["solid", "svelte"]
  : requestedFramework ? [requestedFramework] : ["vue", "react"];
const repository = fileURLToPath(new URL("..", import.meta.url));
const vueFixture = resolve(repository, "tests/fixtures/rust-artifacts");
const root = mkdtempSync(resolve(tmpdir(), "vooya-isolated-artifacts-"));
const packages = resolve(root, "packages");
let server;
let browser;
let output = "";
try {
  mkdirSync(packages);
  run("npm", ["run", "build:core"], repository);
  for (const workspace of ["vite", ...frameworks]) run("npm", ["run", "build", "--workspace", `@vooya/${workspace}`], repository);
  const common = ["compiler", "core", "provider-rust", "build-core", "vite"];
  const tarballs = new Map([...common, ...frameworks].map(name => {
    const packed = spawnSync("npm", ["pack", "--json", "--workspace", `@vooya/${name}`, "--pack-destination", packages], {cwd: repository, encoding: "utf8", shell: process.platform === "win32"});
    assert.equal(packed.status, 0, packed.stderr);
    return [name, resolve(packages, JSON.parse(packed.stdout)[0].filename)];
  }));
  for (const framework of frameworks) {
    await verifyFixture(framework, [...common, framework].map(name => tarballs.get(name)));
  }
} finally {
  await browser?.close();
  await stop();
  if (!process.env.VOOYA_KEEP_ARTIFACT_FIXTURE) rmSync(root, {recursive:true, force:true});
  else console.log(`Kept artifact fixtures: ${root}`);
}

async function verifyFixture(framework, tarballs) {
  const project = resolve(root, framework);
  const fixture = framework === "vue" ? vueFixture : resolve(repository, `tests/fixtures/rust-artifacts-${framework}`);
  cpSync(fixture, project, {recursive: true, filter: path => !/(?:^|[/\\])(?:node_modules|dist|\.vooya)(?:[/\\]|$)/.test(path)});
  if (framework !== "vue") {
    for (const unit of ["light", "heavy"]) {
      cpSync(resolve(vueFixture, "src", unit), resolve(project, "src", unit), {recursive: true});
    }
  }
  const sveltePlugin = framework === "svelte" && viteMajor === "8" ? ["@sveltejs/vite-plugin-svelte@7.1.2"] : [];
  run("npm", ["install", "--ignore-scripts", "--no-audit", "--no-fund", ...tarballs, `vite@^${viteMajor}.0.0`, ...sveltePlugin], project);
  if (framework !== "vue") {
    const host = framework === "solid" ? "solid-js" : framework;
    const versions = ["vite", host].map(name => JSON.parse(readFileSync(resolve(project, "node_modules", name, "package.json"), "utf8")).version);
    const [viteVersion, hostVersion] = versions;
    assert.equal(viteVersion.split(".")[0], viteMajor);
    console.log(`${framework} artifact fixture: Node ${process.version}, Vite ${viteVersion}, ${host} ${hostVersion}`);
    run("npm", ["exec", "--offline", "--", "vooya", "doctor"], project);
  }
  run("npm", ["run", "build"], project);
  run("npm", ["run", "typecheck"], project);
  const manifest = JSON.parse(readFileSync(resolve(project, "dist/vooya-artifacts.json"), "utf8"));
  assert.equal(manifest.artifacts.length, 2);
  const light = manifest.artifacts.find(item => item.id === "light");
  const heavy = manifest.artifacts.find(item => item.id === "heavy");
  assert.equal(light.wasm.length, 1);
  assert.equal(heavy.wasm.length, 1);
  assert.notEqual(light.wasm[0], heavy.wasm[0]);
  assert.deepEqual(
    readdirSync(resolve(project, "dist"), {recursive: true})
      .filter(path => path.endsWith(".wasm"))
      .map(path => path.replaceAll("\\", "/"))
      .sort(),
    [light.wasm[0], heavy.wasm[0]].sort(),
  );
  assert.ok(heavy.wasmBytes > light.wasmBytes);
  const entry = manifest.chunks.find(chunk => chunk.entry);
  for (const artifact of [light, heavy]) assert.ok(entry.dynamicImports.includes(artifact.chunks[0]));
  assert.doesNotMatch(readFileSync(resolve(project, ".vooya/artifacts/light/build/Cargo.toml"), "utf8"), /bevy_ecs/);
  assert.match(readFileSync(resolve(project, ".vooya/artifacts/heavy/build/Cargo.toml"), "utf8"), /bevy_ecs/);

  const vite = resolve(project, "node_modules/vite/bin/vite.js");
  await start([vite, "preview", "--host", "127.0.0.1", "--port", "0"], project);
  browser ??= await chromium.launch();
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    window.__wasmInitializations = 0;
    for (const name of ["instantiate", "instantiateStreaming"]) {
      const original = WebAssembly[name];
      WebAssembly[name] = async (...args) => {
        const result = await original(...args);
        window.__wasmInitializations++;
        return result;
      };
    }
  });
  const requests = [];
  page.on("request", request => { if (request.url().includes(".wasm")) requests.push(request.url()); });
  await page.goto(url());
  await state(page, "light:0:0:0");
  if (framework !== "vue") await snapshot(page, {count: 0, light: true});
  assert.equal(requests.length, 1);
  assert.ok(requests[0].endsWith(light.wasm[0]));
  assert.equal(await page.evaluate(() => window.__wasmInitializations), 1);
  await page.getByRole("button", {name:"Add", exact:true}).click();
  await state(page, "light:1:1:0");
  if (framework !== "vue") await snapshot(page, {count: 1, light: true});
  await page.getByRole("button", {name:"Heavy route"}).click();
  await state(page, "heavy:0:0:1");
  if (framework !== "vue") await snapshot(page, {count: 0, heavy: "bevy"});
  assert.equal(requests.length, 2);
  assert.ok(requests[1].endsWith(heavy.wasm[0]));
  assert.equal(await page.evaluate(() => window.__wasmInitializations), 2);
  await page.getByRole("button", {name:"Add", exact:true}).click();
  await state(page, "heavy:1:1:1");
  if (framework !== "vue") await snapshot(page, {count: 1, heavy: "bevy"});
  await page.getByRole("button", {name:"Light route"}).click();
  await state(page, "light:0:0:2");
  await page.getByRole("button", {name:"Heavy route"}).click();
  await state(page, "heavy:0:0:3");
  assert.equal(requests.length, 2);
  assert.equal(await page.evaluate(() => window.__wasmInitializations), 2);
  assert.equal(await page.locator("#error").textContent(), "");
  assert.deepEqual(errors, []);
  await page.close();
  await stop();

  await start([vite, "--host", "127.0.0.1", "--port", "0"], project);
  const dev = await browser.newPage();
  await dev.goto(url());
  await state(dev, "light:0:0:0");
  const wasmPath = id => resolve(project, `.vooya/artifacts/${id}/wasm/vooya_app_bg.wasm`);
  const wasmTime = id => statSync(wasmPath(id), { bigint: true }).mtimeNs;
  // A successful rebuild replaces the output directory. Poll past that short
  // interval, then require the new file and the browser's full reload.
  const rebuilt = (id, previous) => {
    const time = statSync(wasmPath(id), { bigint: true, throwIfNoEntry: false })?.mtimeNs;
    return time !== undefined && time !== previous;
  };
  const lightBefore = wasmTime("light");
  const heavyBefore = wasmTime("heavy");
  const lightFile = resolve(project, "src/light/Counter.rs");
  const heavyFile = resolve(project, "src/heavy/Counter.rs");
  const lightSource = readFileSync(lightFile, "utf8");
  const heavySource = readFileSync(heavyFile, "utf8");
  let navigations = 0;
  dev.on("framenavigated", frame => { if (frame === dev.mainFrame()) navigations++; });
  writeFileSync(lightFile, lightSource.replace("self.count += 1", "self.count += 2"));
  await wait(() => rebuilt("light", lightBefore) && navigations > 0);
  await state(dev, "light:0:0:0");
  await dev.getByRole("button", {name:"Add", exact:true}).click();
  await state(dev, "light:2:1:0");
  assert.equal(wasmTime("heavy"), heavyBefore, "light edit rebuilt heavy Cargo unit");
  const lightAfter = wasmTime("light");
  const failureStart = output.length;
  writeFileSync(heavyFile, heavySource + "\nthis is invalid Rust\n");
  await wait(() => output.slice(failureStart).includes("Cargo build failed"));
  assert.ok(output.slice(failureStart).includes(heavyFile), "diagnostic did not map to authored heavy source");
  assert.equal(wasmTime("heavy"), heavyBefore, "failed unit replaced last good WASM");
  assert.equal(wasmTime("light"), lightAfter);
  if (framework !== "vue") {
    await state(dev, "light:2:1:0");
    await snapshot(dev, {count: 2, light: true});
  }
  const recoveryNav = navigations;
  writeFileSync(heavyFile, heavySource.replace('"bevy".into()', '"bevy recovered".into()'));
  await wait(() => rebuilt("heavy", heavyBefore) && navigations > recoveryNav);
  await state(dev, "light:0:0:0");
  assert.equal(wasmTime("light"), lightAfter, "heavy recovery rebuilt light Cargo unit");
  await dev.getByRole("button", {name:"Heavy route"}).click();
  await state(dev, "heavy:0:0:1");
  await dev.getByRole("button", {name:"Add", exact:true}).click();
  await state(dev, "heavy:1:1:1");
  if (framework !== "vue") {
    await snapshot(dev, {count: 1, heavy: "bevy recovered"});
    assert.equal(await dev.locator("#error").textContent(), "");
  }
  await dev.close();
  await stop();
  console.log(`Verified packed ${framework} isolated Rust artifacts on Vite ${viteMajor}: lazy fetch/initialization, independent types/Cargo, lifecycle, targeted rebuilds, diagnostics and recovery.`);
}
function run(command, args, cwd) {
  const result = spawnSync(command, args, {cwd, stdio:"inherit", shell: process.platform === "win32"});
  if (result.error || result.status !== 0) throw result.error ?? new Error(`${command} failed with ${result.status}`);
}
async function start(args, project) {
  output = "";
  server = startDevServer(process.execPath, args, {cwd:project, env:{...process.env, FORCE_COLOR:"1"}});
  server.stdout.on("data", data => output += data);
  server.stderr.on("data", data => output += data);
  await wait(() => /http:\/\/127\.0\.0\.1:\d+/.test(stripVTControlCharacters(output)));
}
// Vite colors the port separately in CI. Strip complete output so split ANSI
// sequences across stdout chunks cannot hide a ready server. Force color above
// to exercise the same parsing path during local acceptance.
function url() { return stripVTControlCharacters(output).match(/http:\/\/127\.0\.0\.1:\d+/)[0]; }
async function state(page, expected) {
  try { await page.waitForFunction(value => document.querySelector("#state")?.textContent === value, expected, {timeout:30000}); }
  catch (cause) { throw new Error(`Expected ${expected}; page: ${await page.locator("body").innerText()}\n${output}`, {cause}); }
}
async function snapshot(page, expected) {
  assert.deepEqual(JSON.parse(await page.locator("#snapshot").textContent()), expected);
}
async function wait(check) {
  const until = Date.now() + 120000;
  while (Date.now() < until) {
    if (check()) return;
    if (server?.exitCode !== null) throw new Error(`Server exited:\n${output}`);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`Timed out:\n${output}`);
}
async function stop() {
  const current = server;
  server = undefined;
  await stopDevServer(current);
}
