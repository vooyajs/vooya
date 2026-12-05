// Packed Webpack and Rspack consumers that configure `rust.artifacts` must fail
// with the documented artifact-config diagnostic. The shared provider rejects
// the option before resolving the Rust toolchain, so this check proves the
// integration surface - not just the provider function - and never merges the
// units or emits a partial WASM build.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const temporary = mkdtempSync(resolve(tmpdir(), "vooya-artifact-rejection-"));
const packages = ["compiler", "core", "provider-rust", "build-core", "webpack", "rspack"];
const npm = process.platform === "win32" ? "npm.cmd" : "npm";

try {
  // Only the adapter graph is needed: the rejection happens before any Rust
  // build, so this evidence does not require Cargo or a wasm toolchain.
  run(npm, ["run", "build", "--workspace", "@vooya/build-core"], root);
  for (const workspace of ["@vooya/webpack", "@vooya/rspack"]) run(npm, ["run", "build", "--workspace", workspace], root);
  mkdirSync(resolve(temporary, "packages"));
  const packed = packages.map(name => pack(name));
  for (const bundler of ["webpack", "rspack"]) verifyRejection(bundler, packed);
} finally {
  if (!process.env.VOOYA_KEEP_ARTIFACT_REJECTION_FIXTURES) rmSync(temporary, { force: true, recursive: true });
  else console.log(`Kept fixtures: ${temporary}`);
}

function verifyRejection(bundler, packed) {
  const project = resolve(temporary, bundler);
  prepare(project, bundler);
  const otherBundler = bundler === "webpack" ? "vooya-rspack-" : "vooya-webpack-";
  run(npm, [
    "install",
    "--prefer-offline",
    "--ignore-scripts",
    "--no-audit",
    "--no-fund",
    ...packed.filter(file => !file.includes(otherBundler)),
  ], project);
  const result = spawnSync(npm, ["run", "build"], { cwd: project, encoding: "utf8", stdio: "pipe", shell: process.platform === "win32" });
  if (result.error) throw result.error;
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`;
  assert.notEqual(result.status, 0, `${bundler} build unexpectedly succeeded.\n${output}`);
  assert.match(output, /Multiple Rust artifacts are supported only by @vooya\/vite/, `${bundler} did not report the Vite-only boundary.\n${output}`);
  assert.match(output, /artifact-config/, `${bundler} diagnostic did not identify artifact-config.\n${output}`);
  assert.doesNotMatch(output, /Vooya could not find Cargo/, `${bundler} rejected the config through toolchain resolution instead.\n${output}`);
  assert.doesNotMatch(output, /\n\s+at .*node_modules/, `${bundler} leaked an internal stack.\n${output}`);
  const dist = resolve(project, "dist");
  assert.ok(
    !existsSync(dist) || !readdirSync(dist).some(name => name.endsWith(".wasm")),
    `${bundler} emitted a WASM artifact for a rejected config.\n${output}`,
  );
  console.log(`Verified packed ${bundler} rejects rust.artifacts with the artifact-config diagnostic.`);
}

function prepare(project, bundler) {
  mkdirSync(resolve(project, "src"), { recursive: true });
  writeFileSync(resolve(project, "src/main.js"), 'document.querySelector("#app").textContent = "bundle";\n');
  const devDependencies = bundler === "webpack"
    ? { webpack: "5.109.2", "webpack-cli": "7.2.2" }
    : { "@rspack/core": "2.1.10", "@rspack/cli": "2.1.10" };
  writeFileSync(resolve(project, "package.json"), JSON.stringify({
    private: true,
    type: "module",
    scripts: { build: `${bundler} --mode production --config bundler.config.mjs` },
    devDependencies,
  }, null, 2));
  const imports = bundler === "webpack"
    ? 'import { vooyaWebpack as integration } from "@vooya/webpack";'
    : 'import { vooyaRspack as integration } from "@vooya/rspack";';
  writeFileSync(resolve(project, "bundler.config.mjs"), `${imports}
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
const root = dirname(fileURLToPath(import.meta.url));
export default {
  context: root,
  mode: "production",
  entry: "./src/main.js",
  output: { path: resolve(root, "dist"), clean: true },
  plugins: [integration({ framework: "vue", rust: { artifacts: { light: { sourceRoot: "src/light" } } } })],
};\n`);
}

function pack(name) {
  const result = run(npm, ["pack", "--workspace", `@vooya/${name}`, "--pack-destination", resolve(temporary, "packages"), "--json"], root, true);
  return resolve(temporary, "packages", JSON.parse(result)[0].filename);
}

function run(command, args, cwd, capture = false) {
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    stdio: capture ? "pipe" : "inherit",
    shell: process.platform === "win32",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(" ")} failed: ${result.stderr ?? result.status}`);
  return result.stdout;
}
