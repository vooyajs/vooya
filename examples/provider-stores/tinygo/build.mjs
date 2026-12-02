import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const cwd = fileURLToPath(new URL(".", import.meta.url));
const output = join(cwd, "generated");
const compiler = process.env.TINYGO ?? "tinygo";
const root = execFileSync(compiler, ["env", "TINYGOROOT"], { encoding: "utf8" }).trim();
const goRoot = execFileSync("go", ["env", "GOROOT"], { encoding: "utf8" }).trim();
const license = [join(goRoot, "LICENSE"), join(goRoot, "..", "LICENSE")].find(existsSync);
if (!license) throw new Error("Cannot locate the Go license for TinyGo’s browser runtime");
const shim = readFileSync(join(root, "targets", "wasm_exec.js"), "utf8");
if (!shim.includes("globalThis.Go = class")) {
  throw new Error("This example requires the TinyGo wasm_exec.js that installs globalThis.Go (tested with TinyGo 0.45.0).");
}
mkdirSync(output, { recursive: true });
execFileSync(compiler, [
  "build", "-target=wasm", "-buildmode=c-shared", "-scheduler=none", "-no-debug",
  "-o", join(output, "counter.wasm"), "counter.go",
], { cwd, stdio: "inherit" });

// The upstream shim assigns its constructor and browser polyfills to globalThis.
// Supply a module-private target so TinyGo can coexist with standard Go in a page.
writeFileSync(join(output, "runtime.mjs"), [
  `/*!\n${readFileSync(license, "utf8")}*/`,
  "function install(globalThis) {",
  shim,
  "return globalThis.Go;",
  "}",
  "export const Go = install({ crypto: globalThis.crypto, performance: globalThis.performance, TextEncoder, TextDecoder });",
  "",
].join("\n"));
writeFileSync(join(output, "runtime.d.mts"), [
  "export class Go {",
  "  readonly importObject: WebAssembly.Imports;",
  "  run(instance: WebAssembly.Instance): Promise<void>;",
  "}",
  "",
].join("\n"));
