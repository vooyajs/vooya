// Install packed public packages into independent applications: no workspace aliases.
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { applyWatchEvent, createWatchEventState } from "./helpers/watch-events.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const temporary = mkdtempSync(resolve(tmpdir(), "vooya-rust-bundlers-"));
const common = ["compiler", "core", "provider-rust", "build-core"];
const frameworks = {
  solid: { "solid-js": "1.9.15" },
  svelte: { svelte: "5.56.10" },
  vue: { vue: "3.5.30" },
  react: { react: "19.0.0", "react-dom": "19.0.0" },
};
const vueApp = `import { createApp, h, ref } from "vue";
import Counter from "../Counter.rs";
import { useCart } from "../Store.rs";
const Island = { setup() {
  const { state, add } = useCart();
  const selected = ref(-1);
  return () => h("section", [
    h(Counter, { count: state.value?.count ?? 0, onSelected: (value) => { selected.value = value; } }),
    h("span", "Selected " + selected.value), h("button", { id: "add", disabled: !state.value, onClick: () => add(1) }, "Add"),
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
    h("span", null, "Selected " + selected), h("button", { id: "add", disabled: !state, onClick: () => add(1) }, "Add"));
}
function App() {
  const [visible, setVisible] = useState(true);
  return h("main", null, h("button", { id: "toggle", onClick: () => setVisible(!visible) }, "Toggle"), visible ? h(Island) : null);
}
createRoot(document.getElementById("app")).render(h(App));`;
try {
  mkdirSync(resolve(temporary, "packages"));
  const bundlers = ["webpack", "rspack"];
  const packages = [...common, ...Object.keys(frameworks), ...bundlers];
  const packed = new Map(packages.map((name) => [name, pack(name)]));
  for (const framework of Object.keys(frameworks)) {
    for (const bundler of bundlers) {
      const project = resolve(temporary, `${bundler}-${framework}`);
      console.log(`Testing packed ${bundler} + ${framework}`);
      prepare(project, bundler, framework);
      const tarballs = [...common, framework, bundler].map((name) => packed.get(name));
      run("npm", ["install", "--prefer-offline", "--ignore-scripts", "--no-audit", "--no-fund", ...tarballs], project);
      run("npm", ["run", "build"], project);
      const declaration = readFileSync(resolve(project, ".vooya/types/Counter.d.rs.ts"), "utf8");
      assert.match(declaration, /count: number/);
      assert.match(readFileSync(resolve(project, ".vooya/types/Store.d.rs.ts"), "utf8"), /useCart/);
      assert.ok(readdirSync(resolve(project, "dist")).some((name) => name.endsWith(".wasm")));
      await verify(project);
      if (framework === "vue" || framework === "react") await verifyWatch(project, bundler, framework);
      console.log(`Verified packed ${bundler} ${framework}: .rs component, scoped CSS, Store, props/events, unmount/remount, sourceRoot dot.`);
    }
  }
} finally {
  if (!process.env.VOOYA_KEEP_RUST_BUNDLER_FIXTURES) rmSync(temporary, { recursive: true, force: true });
  else console.log(`Kept fixtures: ${temporary}`);
}

function prepare(project, bundler, framework) {
  mkdirSync(resolve(project, "src"), { recursive: true });
  // All frameworks use the same real Rust contract; Store declarations include named snapshot types.
  cpSync(resolve(root, "tests/fixtures/rust-solid/src/Counter.rs"), resolve(project, "Counter.rs"));
  cpSync(resolve(root, "tests/fixtures/rust-solid/src/Store.rs"), resolve(project, "Store.rs"));
  const counterPath = resolve(project, "Counter.rs");
  writeFileSync(counterPath, readFileSync(counterPath, "utf8")
    .replace("#[voo::component]", '#[voo::component]\n#[voo::style("./Counter.css", scoped)]')
    .replace('<button>{label}</button>', '<button class="rust-counter">{label}</button>'));
  writeFileSync(resolve(project, "Counter.css"), ".rust-counter { color: rgb(5, 103, 89); }\n");
  writeFileSync(resolve(project, "index.html"), '<!doctype html><div id="app"></div>');
  const fixtures = resolve(root, "tests/fixtures/rust-bundlers");
  if (framework === "solid" || framework === "svelte") {
    cpSync(resolve(fixtures, `${framework}.js`), resolve(project, "src/main.js"));
    if (framework === "svelte") cpSync(resolve(fixtures, "App.svelte"), resolve(project, "src/App.svelte"));
  } else {
    writeFileSync(resolve(project, "src/main.js"), framework === "vue" ? vueApp : reactApp);
  }
  const deps = bundler === "webpack"
    ? { webpack: "5.109.2", "webpack-cli": "7.2.2", "html-webpack-plugin": "5.6.3", "style-loader": "4.0.0", "css-loader": "7.1.2" }
    : { "@rspack/core": "2.1.10", "@rspack/cli": "2.1.10" };
  if (framework === "svelte") deps["svelte-loader"] = "3.2.4";
  writeFileSync(resolve(project, "package.json"), JSON.stringify({
    private: true, type: "module", scripts: { build: `${bundler} --mode production --config bundler.config.mjs` },
    dependencies: frameworks[framework], devDependencies: deps,
  }, null, 2));
  const imports = bundler === "webpack"
    ? 'import HtmlPlugin from "html-webpack-plugin";\nimport { vooyaWebpack as integration } from "@vooya/webpack";'
    : 'import { rspack } from "@rspack/core";\nimport { vooyaRspack as integration } from "@vooya/rspack";\nconst HtmlPlugin = rspack.HtmlRspackPlugin;';
  // Compile both the consumer component and the packaged @vooya/svelte host.
  const svelteRule = framework === "svelte"
    ? '{ test: /\\.svelte$/, loader: "svelte-loader", options: { hotReload: false, emitCss: false } },'
    : "";
  writeFileSync(resolve(project, "bundler.config.mjs"), `${imports}
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = dirname(fileURLToPath(import.meta.url));
const vooya = integration({ framework: ${JSON.stringify(framework)}, rust: { sourceRoot: "." } });
export default {
  context: root, entry: "./src/main.js", output: { path: resolve(root, "dist"), clean: true },
  experiments: { asyncWebAssembly: true${bundler === "rspack" ? ", css: true" : ""} },
  ${framework === "svelte" ? 'resolve: { conditionNames: ["svelte", "browser", "..."] },' : ""}
  module: { rules: [vooya.rule(), ${svelteRule} { test: /\\.css$/, ${bundler === "webpack" ? 'use: ["style-loader", "css-loader"]' : 'type: "css/auto"'} }] },
  plugins: [vooya, new HtmlPlugin({ template: "index.html" })],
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
async function verify(project, label = "Count", color = "rgb(5, 103, 89)") {
  const server = createServer((request, response) => {
    const url = request.url === "/" ? "/index.html" : request.url.split("?")[0];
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
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    // A zero prop alone can also mean the async Store is still loading.
    async function verifyFreshStore() {
      await page.getByRole("button", { name: `${label}: 0`, exact: true }).waitFor();
      await page.locator("#add").click();
      await page.getByRole("button", { name: `${label}: 1`, exact: true }).waitFor();
      await page.getByText("Selected 1", { exact: true }).waitFor();
    }
    await verifyFreshStore();
    assert.equal(await page.locator(".rust-counter").evaluate((node) => getComputedStyle(node).color), color);
    await page.locator("#toggle").click();
    await page.locator(".rust-counter").waitFor({ state: "detached" });
    await page.locator("#toggle").click();
    await verifyFreshStore();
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
let eventSequence = 0;
const emit = (kind) => { if (process.send) process.send({ kind, sequence: ++eventSequence, bundler: ${JSON.stringify(bundler)}, timestamp: Date.now() }); };
const compiler = build({ ...config, mode: "development" });
compiler.hooks.invalid.tap("vooya-watch-test", () => emit("invalid"));
compiler.hooks.watchRun.tap("vooya-watch-test", () => emit("start"));
let delayNextRun = false;
compiler.hooks.watchRun.tapPromise("vooya-watch-slow-runner", async () => {
  if (!delayNextRun) return;
  delayNextRun = false;
  console.log("WATCH_DELAY_START");
  await new Promise((done) => setTimeout(done, 2200));
  console.log("WATCH_DELAY_END");
});
compiler.hooks.done.tap("vooya-watch-test", () => emit("done"));
const watcher = compiler.watch({ aggregateTimeout: 100 }, (error, stats) => {
  if (error || stats.hasErrors()) {
    console.log("WATCH_ERROR", error?.message ?? stats.toString({ all: false, errors: true }));
    emit("error");
  } else emit("success");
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
  const state = createWatchEventState();
  const processHandle = spawn(process.execPath, ["watch.mjs"], { cwd: project, stdio: ["ignore", "pipe", "pipe", "ipc"] });
  processHandle.stdout.on("data", (chunk) => { output += chunk; });
  processHandle.stderr.on("data", (chunk) => { output += chunk; });
  processHandle.on("message", (event) => { applyWatchEvent(state, event); });
  const successes = () => state.successes;
  const watchState = () => ({ ...state });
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
    const errorsBeforeInvalid = state.errors;
    await waitFor(() => state.errors > errorsBeforeInvalid, () => output);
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
    const errorsBeforeNewFile = state.errors;
    const extraSource = resolve(project, "Extra.rs");
    writeFileSync(extraSource, "invalid new Rust module\n");
    await waitFor(() => state.errors > errorsBeforeNewFile, () => output);
    const beforeNewFileRecovery = successes();
    writeFileSync(extraSource, "pub fn value() -> u32 { 1 }\n");
    await waitFor(() => successes() > beforeNewFileRecovery, () => output);
    await settle(watchState, () => output);
    const errorsBeforeUndo = state.errors;
    const undoSource = resolve(project, "Undo.rs");
    writeFileSync(undoSource, "invalid new Rust module\n");
    await waitFor(() => state.errors > errorsBeforeUndo, () => output);
    const beforeUndo = successes();
    rmSync(undoSource);
    await waitFor(() => successes() > beforeUndo, () => output);
    await settle(watchState, () => output);
    console.log(`Verified ${bundler} ${framework} Rust-file watch: invalid Rust, recovery, stylesheet update, new .rs detection/recovery, edits during compilation, undo by deletion, and no generated-file rebuild loop.`);
  } catch (error) {
    console.error(boundedLog(output));
    console.error(`Timeline: ${JSON.stringify(state.timeline.map((entry) => `${entry.kind}#${entry.sequence}`))}\nState: ${JSON.stringify({ ...watchState(), timeline: undefined })}`);
    throw error;
  } finally {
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
  throw new Error(`Timed out waiting for Rust watch compilation.\n${boundedLog(detail())}`);
}

async function settle(state, detail) {
  const deadline = Date.now() + 10000;
  while (Date.now() < deadline) {
    const current = state();
    const idleFor = Date.now() - current.lastActivity;
    if (!current.pending && idleFor >= 1600) return;
    await new Promise((done) => setTimeout(done, 100));
  }
  const current = state();
  throw new Error(`Bundler did not settle after generated output.\nTimeline: ${JSON.stringify(current.timeline.map((entry) => `${entry.kind}#${entry.sequence}`))}\nState: ${JSON.stringify({ ...current, timeline: undefined })}\n${boundedLog(detail())}`);
}

const MAX_DIAGNOSTIC_BYTES = 8000;
// Keep failure diagnostics readable without dumping the entire child-process
// buffer or leaking the absolute temporary checkout path into CI logs.
function boundedLog(text) {
  const sanitized = temporary ? text.split(temporary).join("<fixture>") : text;
  const bytes = Buffer.from(sanitized, "utf8");
  if (bytes.length <= MAX_DIAGNOSTIC_BYTES) return sanitized;
  const marker = "\n…[earlier output truncated]…\n";
  const budget = MAX_DIAGNOSTIC_BYTES - Buffer.byteLength(marker, "utf8");
  const tail = bytes.subarray(bytes.length - budget).toString("utf8").replace(/^\uFFFD+/, "");
  return marker + tail;
}
