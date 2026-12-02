// Source tarballs and published registry archives use separate install paths.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { createInterface } from "node:readline";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { verifyRegistryLockfile } from "./helpers/registry-release-contract.mjs";

const registry = process.argv[2] === "--registry";
if (process.argv.length > (registry ? 3 : 2)) throw new Error("Usage: node tests/rust-bundler-source.mjs [--registry]");

const root = fileURLToPath(new URL("..", import.meta.url));
const temporary = mkdtempSync(resolve(tmpdir(), "vooya-rust-bundlers-"));
const packages = ["compiler", "core", "provider-rust", "build-core", "vue", "react", "webpack", "rspack"];
const vueApp = `import { createApp, h, ref } from "vue";
import Counter from "../Counter.rs";
import { useCart } from "../Store.rs";
const Island = { setup() {
  const { state, add } = useCart();
  const selected = ref(-1);
  return () => h("section", [
    h(Counter, { count: state.value?.count ?? 0, onSelected: (value) => { selected.value = value; } }),
    h("output", { id: "disposed" }, state.value?.disposed_carts), h("span", "Selected " + selected.value), h("button", { id: "add", onClick: () => add(1) }, "Add"),
  ]);
}};
createApp({ setup() {
  const visible = ref(true);
  return () => h("main", [h("button", { id: "toggle", onClick: () => { visible.value = !visible.value; } }, "Toggle"), visible.value ? h(Island) : null]);
}}).mount("#app");`;
const reactApp = `import { createElement as h, useState } from "react";
import { createRoot } from "react-dom/client";
import Counter from "../Counter.rs";
import { useCart } from "../Store.rs";
function Island() {
  const { state, add } = useCart();
  const [selected, setSelected] = useState(-1);
  return h("section", null,
    h(Counter, { count: state?.count ?? 0, onSelected: setSelected }),
    h("output", { id: "disposed" }, state?.disposed_carts), h("span", null, "Selected " + selected), h("button", { id: "add", onClick: () => add(1) }, "Add"));
}
function App() {
  const [visible, setVisible] = useState(true);
  return h("main", null, h("button", { id: "toggle", onClick: () => setVisible(!visible) }, "Toggle"), visible ? h(Island) : null);
}
createRoot(document.getElementById("app")).render(h(App));`;
try {
  const snapshot = registry ? await releaseSnapshot() : undefined;
  const packed = [];
  if (!registry) {
    mkdirSync(resolve(temporary, "packages"));
    packed.push(...packages.map((name) => pack(name)));
  }
  for (const bundler of ["webpack", "rspack"]) {
    for (const framework of ["vue", "react"]) {
      const project = resolve(temporary, `${bundler}-${framework}`);
      prepare(project, bundler, framework);
      if (registry) {
        installPublished(project, bundler, framework, snapshot);
      } else {
        run("npm", ["install", "--prefer-offline", "--ignore-scripts", "--no-audit", "--no-fund", ...packed.filter((file) => !file.includes(`vooya-${bundler === "webpack" ? "rspack" : "webpack"}-`))], project);
        if (framework === "vue") verifyArtifactRejection(project, bundler);
      }
      run("npm", ["run", "build"], project);
      const declaration = readFileSync(resolve(project, ".vooya/types/Counter.d.rs.ts"), "utf8");
      assert.match(declaration, /count: number/);
      assert.match(readFileSync(resolve(project, ".vooya/types/Store.d.rs.ts"), "utf8"), /useCart/);
      assert.ok(readdirSync(resolve(project, "dist")).some((name) => name.endsWith(".wasm")));
      if (registry) run("npm", ["run", "typecheck"], project);
      await verify(project);
      if (!registry) await verifyWatch(project, bundler, framework);
      console.log(`Verified ${registry ? "published" : "packed"} ${bundler} ${framework}: .rs component, scoped CSS, Store, props/events, unmount/remount, sourceRoot dot.`);
    }
  }
} finally {
  if (!process.env.VOOYA_KEEP_RUST_BUNDLER_FIXTURES) rmSync(temporary, { recursive: true, force: true });
  else console.log(`Kept fixtures: ${temporary}`);
}

async function releaseSnapshot() {
  const release = JSON.parse(readFileSync(resolve(root, ".changeset/release.json"), "utf8"));
  const versions = new Map(release.packages.map(({ name, version }) => [name, version]));
  const manifests = {};
  for (const short of packages) {
    const name = `@vooya/${short}`;
    const version = versions.get(name);
    assert.match(version, /^\d+\.\d+\.\d+-alpha\.\d+$/, `${name} needs an exact alpha release snapshot`);
    const response = await fetch(`https://registry.npmjs.org/${encodeURIComponent(name)}/${version}`);
    if (!response.ok) throw new Error(`Registry metadata for ${name}@${version}: HTTP ${response.status}`);
    const manifest = await response.json();
    assert.equal(manifest.name, name);
    assert.equal(manifest.version, version);
    assert.match(manifest.dist.integrity, /^sha512-/);
    for (const field of ["dependencies", "optionalDependencies", "peerDependencies"]) {
      for (const [dependency, pin] of Object.entries(manifest[field] ?? {})) {
        if (dependency.startsWith("@vooya/")) assert.equal(pin, versions.get(dependency), `${name} must pin ${dependency} to the release snapshot`);
      }
    }
    manifests[name] = manifest;
  }
  return manifests;
}

function installPublished(project, bundler, framework, snapshot) {
  try {
    const roots = [bundler, framework].map((short) => `@vooya/${short}`);
    run("npm", ["install", "--save-exact", "--ignore-scripts", "--no-audit", "--no-fund",
      "--registry=https://registry.npmjs.org/", ...roots.map((name) => `${name}@${snapshot[name].version}`)], project);
    const lock = JSON.parse(readFileSync(resolve(project, "package-lock.json"), "utf8"));
    verifyRegistryLockfile(lock, framework, snapshot, bundler);
    const names = [bundler === "rspack" ? "@rspack/core" : "webpack", framework, ...Object.keys(snapshot)];
    const installed = names.flatMap((name) => {
      const entry = lock.packages[`node_modules/${name}`];
      return entry ? [`${name}@${entry.version}`] : [];
    });
    console.log(`Registry ${bundler}/${framework} on Node ${process.version}: ${installed.join(", ")}`);
  } catch (cause) {
    throw new Error(`Registry install or lockfile verification failed for ${bundler}/${framework}`, { cause });
  }
}

function prepare(project, bundler, framework) {
  mkdirSync(resolve(project, "src"), { recursive: true });
  // Both frameworks use the same real Rust contract; Store declarations include named snapshot types.
  cpSync(resolve(root, "tests/fixtures/rust-solid/src/Counter.rs"), resolve(project, "Counter.rs"));
  cpSync(resolve(root, registry ? "tests/fixtures/registry-bundlers/Store.rs" : "tests/fixtures/rust-solid/src/Store.rs"), resolve(project, "Store.rs"));
  const counterPath = resolve(project, "Counter.rs");
  writeFileSync(counterPath, readFileSync(counterPath, "utf8")
    .replace("#[voo::component]", '#[voo::component]\n#[voo::style("./Counter.css", scoped)]')
    .replace('<button>{label}</button>', '<button class="rust-counter">{label}</button>'));
  writeFileSync(resolve(project, "Counter.css"), ".rust-counter { color: rgb(5, 103, 89); }\n");
  writeFileSync(resolve(project, "index.html"), '<!doctype html><div id="app"></div>');
  writeFileSync(resolve(project, "src/main.js"), framework === "vue" ? vueApp : reactApp);
  const deps = bundler === "webpack"
    ? { webpack: "5.109.2", "webpack-cli": "7.2.2", "html-webpack-plugin": "5.6.3", "style-loader": "4.0.0", "css-loader": "7.1.2" }
    : { "@rspack/core": "2.1.10", "@rspack/cli": "2.1.10" };
  if (registry) {
    cpSync(resolve(root, "tests/fixtures/registry-bundlers/contracts.ts"), resolve(project, "contracts.ts"));
    const props = framework === "vue"
      ? 'InstanceType<typeof Counter>["$props"]' : 'import("react").ComponentProps<typeof Counter>';
    writeFileSync(resolve(project, "component-contract.ts"), `import Counter from "./Counter.rs";
type Props = ${props};
const valid: Props = { count: 1, onSelected: (count: number) => void count };
// @ts-expect-error The generated component requires a numeric Rust prop.
const invalidCount: Props = { count: "one" };
// @ts-expect-error The generated event emits a number.
const invalidEvent: Props = { count: 1, onSelected: (value: string) => void value };
void [valid, invalidCount, invalidEvent];
`);
    writeFileSync(resolve(project, "tsconfig.json"), JSON.stringify({
      compilerOptions: { strict: true, noEmit: true, skipLibCheck: false, allowArbitraryExtensions: true,
        module: "ESNext", moduleResolution: "Bundler", target: "ES2022", lib: ["ES2022", "DOM", "DOM.Iterable"],
        rootDirs: [".", ".vooya/types"], types: [] },
      include: ["contracts.ts", "component-contract.ts", ".vooya/types/**/*.ts"],
    }));
    deps.typescript = "5.5.4";
    if (framework === "react") deps["@types/react"] = "19.0.7";
    if (bundler === "webpack") deps["mini-css-extract-plugin"] = "2.10.0";
  }
  const vue = { vue: "3.5.30" };
  const react = { react: "19.0.0", "react-dom": "19.0.0" };
  const dependencies = registry ? { vue, react }[framework] : { ...vue, ...react };
  writeFileSync(resolve(project, "package.json"), JSON.stringify({
    private: true, type: "module", scripts: { build: `${bundler} --mode production --config bundler.config.mjs`, ...(registry && { typecheck: "tsc --noEmit" }) },
    dependencies, devDependencies: deps,
  }, null, 2));
  const imports = bundler === "webpack"
    ? 'import HtmlPlugin from "html-webpack-plugin";\nimport { vooyaWebpack as integration } from "@vooya/webpack";'
    : 'import { rspack } from "@rspack/core";\nimport { vooyaRspack as integration } from "@vooya/rspack";\nconst HtmlPlugin = rspack.HtmlRspackPlugin;';
  const extractCss = registry && bundler === "webpack";
  const cssRule = bundler === "rspack" ? 'type: "css/auto"'
    : extractCss ? 'use: [ExtractCss.loader, "css-loader"]' : 'use: ["style-loader", "css-loader"]';
  writeFileSync(resolve(project, "bundler.config.mjs"), `${imports}
${extractCss ? 'import ExtractCss from "mini-css-extract-plugin";' : ""}
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = dirname(fileURLToPath(import.meta.url));
const rust = process.env.VOOYA_TEST_ISOLATED_ARTIFACTS === "1"
  ? { artifacts: { light: { sourceRoot: "." }, heavy: { sourceRoot: "src" } } }
  : { sourceRoot: "." };
const vooya = integration({ framework: ${JSON.stringify(framework)}, rust });
export default {
  context: root, entry: "./src/main.js", output: { path: resolve(root, "dist"), clean: true },
  experiments: { asyncWebAssembly: true${bundler === "rspack" ? ", css: true" : ""} },
  module: { rules: [vooya.rule(), { test: /\\.css$/, ${cssRule} }] },
  plugins: [vooya, ${extractCss ? "new ExtractCss(), " : ""}new HtmlPlugin({ template: "index.html" })],
};\n`);
}

function pack(name) {
  const result = run("npm", ["pack", "--workspace", `@vooya/${name}`, "--pack-destination", resolve(temporary, "packages"), "--json"], root, true);
  return resolve(temporary, "packages", JSON.parse(result)[0].filename);
}
function run(command, args, cwd, capture = false) {
  const result = spawnSync(command, args, { cwd, encoding: "utf8", stdio: capture ? "pipe" : "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed: ${result.stderr ?? result.status}`);
  return result.stdout;
}
function verifyArtifactRejection(project, bundler) {
  const result = spawnSync("npm", ["run", "build"], {
    cwd: project,
    encoding: "utf8",
    env: { ...process.env, VOOYA_TEST_ISOLATED_ARTIFACTS: "1" },
  });
  if (result.error) throw result.error;
  const output = result.stdout + result.stderr;
  assert.ok(result.status > 0, `${bundler} unexpectedly built rust.artifacts:\n${output}`);
  assert.match(output, /rust\.artifacts is supported by Vooya's Vite integration/);
  assert.match(output, /Remove rust\.artifacts to build a single artifact/);
  console.log(`Verified packed ${bundler} rejects rust.artifacts with a Vite diagnostic.`);
}

async function verify(project, label = "Count", color = "rgb(5, 103, 89)") {
  const base = registry ? "/fixture/" : "/";
  const server = createServer((request, response) => {
    const path = new URL(request.url, "http://localhost").pathname;
    if (!path.startsWith(base)) { response.writeHead(404).end(); return; }
    const url = "/" + (path.slice(base.length) || "index.html");
    try {
      const body = readFileSync(resolve(project, "dist", `.${url}`));
      response.setHeader("Content-Type", url.endsWith(".wasm") ? "application/wasm" : url.endsWith(".js") ? "text/javascript" : url.endsWith(".css") ? "text/css" : "text/html");
      response.end(body);
    } catch { response.writeHead(404).end(); }
  });
  await new Promise((done) => server.listen(0, "127.0.0.1", done));
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(error.message));
    page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
    const assets = new Set();
    if (registry) {
      page.on("response", (response) => {
        const url = new URL(response.url());
        if (url.hostname === "127.0.0.1" && response.ok()) assets.add(url.pathname.split(".").pop());
      });
    }
    await page.goto(`http://127.0.0.1:${server.address().port}${base}`);
    await page.getByRole("button", { name: `${label}: 0`, exact: true }).waitFor();
    assert.equal(await page.locator(".rust-counter").evaluate((node) => getComputedStyle(node).color), color);
    if (registry) {
      const outside = await page.evaluate(() => {
        const control = document.createElement("button");
        control.className = "rust-counter";
        document.body.append(control);
        const color = getComputedStyle(control).color;
        control.remove();
        return color;
      });
      assert.notEqual(outside, color, "Rust scoped CSS leaked onto a host button");
    }
    await page.locator("#add").click();
    await page.getByRole("button", { name: `${label}: 1`, exact: true }).waitFor();
    await page.getByText("Selected 1", { exact: true }).waitFor();
    await page.locator("#toggle").click();
    await page.locator(".rust-counter").waitFor({ state: "detached" });
    await page.locator("#toggle").click();
    await page.getByRole("button", { name: `${label}: 0`, exact: true }).waitFor();
    if (registry) {
      await page.locator("#disposed").filter({ hasText: /^1$/ }).waitFor();
      for (const type of ["wasm", "css", "js"]) assert.ok(assets.has(type), `Browser did not fetch a .${type} asset`);
    }
    assert.deepEqual(errors, []);
  } finally {
    await browser.close();
    await new Promise((done) => server.close(done));
  }
}


async function verifyWatch(project, bundler, framework) {
  const api = bundler === "webpack" ? 'import build from "webpack";' : 'import { rspack as build } from "@rspack/core";';
  writeFileSync(resolve(project, "watch.mjs"), `${api}
import config from "./bundler.config.mjs";
import { resolveToolchain } from "@vooya/build-core";
import { writeFileSync, chmodSync } from "node:fs";
import { resolve } from "node:path";
const cargo = resolveToolchain({ cwd: process.cwd(), mode: "system" }).cargo.path;
const wrapper = resolve("watch-cargo.cjs");
writeFileSync(wrapper, \`#!\${process.execPath}
const { spawnSync } = require("node:child_process");
const { existsSync, readFileSync, writeFileSync, unlinkSync } = require("node:fs");
const args = process.argv.slice(2);
const result = spawnSync(\${JSON.stringify(cargo)}, args, { stdio: "inherit", env: process.env });
const marker = \${JSON.stringify(resolve("race-edit.json"))};
if (result.status === 0 && args.includes("--message-format=json") && existsSync(marker)) {
  const edit = JSON.parse(readFileSync(marker, "utf8"));
  writeFileSync(edit.path, edit.source);
  unlinkSync(marker);
  console.log("WATCH_RACE_EDIT");
}
process.exit(result.status ?? 1);
\`);
chmodSync(wrapper, 0o755);
config.plugins[0].toolchain = { mode: "system", cargoPath: wrapper };
const compiler = build({ ...config, mode: "development" });
compiler.hooks.invalid.tap("vooya-watch-test", () => console.log("WATCH_INVALID"));
compiler.hooks.watchRun.tap("vooya-watch-test", () => console.log("WATCH_START"));
let delayNextRun = false;
compiler.hooks.watchRun.tapPromise("vooya-watch-slow-runner", async () => {
  if (!delayNextRun) return;
  delayNextRun = false;
  console.log("WATCH_DELAY_START");
  await new Promise((done) => setTimeout(done, 2200));
  console.log("WATCH_DELAY_END");
});
compiler.hooks.done.tap("vooya-watch-test", () => console.log("WATCH_DONE"));
const watcher = compiler.watch({ aggregateTimeout: 100 }, (error, stats) => {
  if (error || stats.hasErrors()) console.log("WATCH_ERROR", error?.message ?? stats.toString({ all: false, errors: true }));
  else console.log("WATCH_SUCCESS");
});
process.on("message", (message) => {
  if (message !== "slow-rebuild") return;
  delayNextRun = true;
  watcher.invalidate();
});
process.on("SIGTERM", () => watcher.close(() => compiler.close(() => process.exit(0))));
`);
  const sourcePath = resolve(project, "Counter.rs");
  const original = readFileSync(sourcePath, "utf8");
  let output = "";
  let lastWatchActivity = Date.now();
  let watchPending = true;
  const processHandle = spawn(process.execPath, ["watch.mjs"], { cwd: project, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  processHandle.stdout.on("data", (chunk) => { output += chunk; });
  processHandle.stderr.on("data", (chunk) => { output += chunk; });
  // stdout carries the lifecycle protocol. readline preserves complete markers
  // across pipe chunks; stderr diagnostics must not splice into those markers.
  const watchLines = createInterface({ input: processHandle.stdout });
  watchLines.on("line", (line) => {
    const event = /^WATCH_(INVALID|START|DONE|SUCCESS|ERROR)(?:\s|$)/.exec(line);
    if (event) {
      lastWatchActivity = Date.now();
      if (event[1] === "INVALID" || event[1] === "START") watchPending = true;
      if (event[1] === "DONE") watchPending = false;
    }
  });
  const successes = () => output.match(/WATCH_SUCCESS/g)?.length ?? 0;
  const watchState = () => ({
    invalid: output.match(/WATCH_INVALID/g)?.length ?? 0,
    starts: output.match(/WATCH_START/g)?.length ?? 0,
    done: output.match(/WATCH_DONE/g)?.length ?? 0,
    successes: successes(),
    pending: watchPending,
    lastActivity: lastWatchActivity,
  });
  try {
    await waitFor(() => successes() > 0, () => output);
    await settle(watchState, () => output);
    const initial = successes();
    await new Promise((done) => setTimeout(done, 1200));
    assert.equal(successes(), initial, `${bundler} rebuilt its own generated assets without an authored edit.\n${output}`);
    // After startup convergence, explicitly rebuild unchanged inputs. This avoids
    // a cold Cargo build while testing a pending run longer than the idle window.
    processHandle.send("slow-rebuild");
    await waitFor(() => output.includes("WATCH_DELAY_START"), () => output);
    await settle(watchState, () => output);
    assert.ok(output.includes("WATCH_DELAY_END") && successes() > initial,
      `${bundler} settled before the delayed compilation completed.\n${output}`);
    // Simulate a second save after Cargo has already consumed the first edit.
    // The first artifact must not acknowledge that newer source fingerprint.
    writeFileSync(resolve(project, "race-edit.json"), JSON.stringify({ path: sourcePath, source: original.replace("Count: {}", "During build: {}") }));
    const beforeRace = successes();
    writeFileSync(sourcePath, original.replace("Count: {}", "First edit: {}"));
    await waitFor(() => output.includes("WATCH_RACE_EDIT") && successes() > beforeRace + 1, () => output);
    await settle(watchState, () => output);
    await verify(project, "During build");
    writeFileSync(sourcePath, `${original}\ninvalid Rust\n`);
    await waitFor(() => output.includes("WATCH_ERROR"), () => output);
    assert.equal(processHandle.exitCode, null, `${bundler} watch exited after Rust error.`);
    const beforeRecovery = successes();
    writeFileSync(sourcePath, original.replace("Count: {}", "Recovered: {}"));
    await waitFor(() => successes() > beforeRecovery, () => output);
    await verify(project, "Recovered");
    await settle(watchState, () => output);
    const recovered = successes();
    await new Promise((done) => setTimeout(done, 1200));
    assert.equal(successes(), recovered, `${bundler} did not settle after Rust recovery.\n${output}`);
    const stylePath = resolve(project, "Counter.css");
    writeFileSync(stylePath, ".rust-counter { color: rgb(90, 30, 70); }\n");
    await waitFor(() => successes() > recovered, () => output);
    // Generated CSS can invalidate its Webpack module in the following watch pass.
    await settle(watchState, () => output);
    await verify(project, "Recovered", "rgb(90, 30, 70)");
    const styled = successes();
    await new Promise((done) => setTimeout(done, 1200));
    assert.equal(successes(), styled, `${bundler} did not settle after stylesheet edit.\n${output}`);
    const errorsBeforeNewFile = output.match(/WATCH_ERROR/g)?.length ?? 0;
    const extraSource = resolve(project, "Extra.rs");
    writeFileSync(extraSource, "invalid new Rust module\n");
    await waitFor(() => (output.match(/WATCH_ERROR/g)?.length ?? 0) > errorsBeforeNewFile, () => output);
    const beforeNewFileRecovery = successes();
    writeFileSync(extraSource, "pub fn value() -> u32 { 1 }\n");
    await waitFor(() => successes() > beforeNewFileRecovery, () => output);
    await settle(watchState, () => output);
    const errorsBeforeUndo = output.match(/WATCH_ERROR/g)?.length ?? 0;
    const undoSource = resolve(project, "Undo.rs");
    writeFileSync(undoSource, "invalid new Rust module\n");
    await waitFor(() => (output.match(/WATCH_ERROR/g)?.length ?? 0) > errorsBeforeUndo, () => output);
    const beforeUndo = successes();
    rmSync(undoSource);
    await waitFor(() => successes() > beforeUndo, () => output);
    await settle(watchState, () => output);
    console.log(`Verified ${bundler} ${framework} Rust-file watch: invalid Rust, recovery, stylesheet update, new .rs detection/recovery, edits during compilation, undo by deletion, and no generated-file rebuild loop.`);
  } catch (error) {
    console.error(output);
    throw error;
  } finally {
    watchLines.close();
    processHandle.kill("SIGTERM");
    await Promise.race([new Promise((done) => processHandle.once("exit", done)), new Promise((done) => setTimeout(done, 3000))]);
    if (processHandle.exitCode === null) processHandle.kill("SIGKILL");
  }
}
async function waitFor(predicate, detail) {
  const deadline = Date.now() + 90000;
  while (Date.now() < deadline) {
    if (await predicate()) return;
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error(`Timed out waiting for Rust watch compilation.\n${detail()}`);
}

async function settle(state, detail) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const current = state();
    const idleFor = Date.now() - current.lastActivity;
    if (!current.pending && idleFor >= 1600) return;
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error(`Bundler did not settle after generated output.\n${JSON.stringify(state())}\n${detail()}`);
}
