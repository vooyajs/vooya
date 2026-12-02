import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const source = fileURLToPath(new URL(".", import.meta.url));
const output = process.argv[2] ? resolve(process.argv[2]) : join(source, "generated");
mkdirSync(output, { recursive: true });
const staging = mkdtempSync(join(output, ".go-build-"));
const env = {
  ...process.env, GOOS: "js", GOARCH: "wasm", CGO_ENABLED: "0",
  GOWORK: "off", GOTOOLCHAIN: "local", GOPROXY: "off",
};
const runGo = (args) => execFileSync("go", args, { cwd: source, env, encoding: "utf8" }).trim();
const sha256 = (data) => createHash("sha256").update(data).digest("hex");
try {
  const [goRoot, version] = runGo(["env", "GOROOT", "GOVERSION"]).split(/\r?\n/);
  const glue = readFileSync(join(goRoot, "lib", "wasm", "wasm_exec.js"), "utf8");
  const license = [join(goRoot, "LICENSE"), join(goRoot, "..", "LICENSE")].find(existsSync);
  if (!license) throw new Error("Cannot locate the license for the selected Go runtime");
  // An instance-local globalThis keeps Go's registration callback, constructor,
  // and browser polyfills separate from other runtimes. The stock shim also
  // references fs as a free variable in its stdout/stderr implementation.
  const module = [
    `/*!\n${readFileSync(license, "utf8")}*/`,
    "function install(globalThis) {",
    glue,
    "const fs = globalThis.fs;",
    "return new globalThis.Go();",
    "}",
    "export function createGo(registerCounter) {",
    "  return install({ registerCounter, Object, Array, Date, Uint8Array, console,",
    "    crypto: globalThis.crypto, performance: globalThis.performance, TextEncoder, TextDecoder });",
    "}",
    "",
  ].join("\n");
  const glueName = `wasm-exec-${sha256(module).slice(0, 16)}.mjs`;
  runGo(["build", "-trimpath", "-buildvcs=false", "-o", join(staging, "counter.wasm"), "."]);
  const wasm = readFileSync(join(staging, "counter.wasm"));
  const digest = sha256(wasm);
  const wasmName = `counter-${digest.slice(0, 16)}.wasm`;
  const entry = [
    `export { createGo } from "./${glueName}";`,
    `export const wasmUrl = new URL("./${wasmName}", import.meta.url);`,
    `export const wasmDigest = "${digest}";`,
    "",
  ].join("\n");
  renameSync(join(staging, "counter.wasm"), join(output, wasmName));
  writeFileSync(join(output, glueName), module);
  copyFileSync(join(source, "artifact.d.mts"), join(output, "artifact.d.mts"));
  // Consumers observe the new entry only after both matching assets exist.
  writeFileSync(join(staging, "artifact.mjs"), entry);
  renameSync(join(staging, "artifact.mjs"), join(output, "artifact.mjs"));
  console.log(`${version} js/wasm: ${wasm.length} bytes, wasm_exec.js sha256 ${sha256(glue)}`);
} finally {
  rmSync(staging, { recursive: true, force: true });
}
