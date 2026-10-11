import { execFile } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { access, copyFile, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { promisify } from "node:util";
import { generateGoDeclaration, isRecord, parseGoStoreContract, type GoStoreContract } from "./contract.js";

const execute = promisify(execFile);
export interface GoBuildOptions {
  applicationRoot: string;
  /** Directory containing the authored main package and go.mod. */
  moduleRoot: string;
  contractPath: string;
  framework?: "vue" | "react";
  outputDir?: string;
  goPath?: string;
  buildMode?: "development" | "production";
  signal?: AbortSignal;
}
export interface GoDiagnostic { message: string; file?: string; line?: number; column?: number }
export class GoBuildError extends Error {
  constructor(message: string, readonly diagnostics: GoDiagnostic[], options?: ErrorOptions) {
    super(message, options);
    this.name = "GoBuildError";
  }
}
export interface GoBuildArtifact {
  schemaVersion: 1;
  provider: "standard-go";
  contract: GoStoreContract;
  runtimeEntry: string;
  assets: { wasm: string; supportScript: string; declaration: string };
  toolchain: { path: string; version: string; root: string };
  watchedFiles: string[];
  watchedDirectories: string[];
  fingerprint: string;
  buildMode: "development" | "production";
  requirements: { worker: true; trustedCode: true };
}

export function isInside(path: string, root: string): boolean {
  const part = relative(root, path);
  return part === "" || (!isAbsolute(part) && part !== ".." && !part.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`));
}

async function command(path: string, args: string[], cwd: string, signal?: AbortSignal): Promise<string> {
  try {
    const { stdout } = await execute(path, args, {
      cwd, encoding: "utf8", maxBuffer: 32 * 1024 * 1024, timeout: 120_000, signal,
      env: { ...process.env, GOOS: "js", GOARCH: "wasm", CGO_ENABLED: "0", GOTOOLCHAIN: "local" },
    });
    return stdout;
  } catch (cause) {
    if (signal?.aborted) throw signal.reason ?? new Error("Go build aborted.");
    const stderr = isRecord(cause) && typeof cause.stderr === "string" ? cause.stderr.trim() : "";
    const message = stderr || (cause instanceof Error ? cause.message : String(cause));
    const diagnostics = message.split(/\r?\n/).filter(Boolean).map((line) => {
      const match = /^(.*\.go):(\d+):(\d+):\s*(.*)$/.exec(line);
      return match ? { file: resolve(cwd, match[1]), line: Number(match[2]), column: Number(match[3]), message: match[4] } : { message: line };
    });
    throw new GoBuildError(`Go js/wasm build failed using ${path}:\n${message}`, diagnostics, { cause });
  }
}

/** Build standard Go plus its matching support script without Cargo or a preset. */
export async function buildGoStore(options: GoBuildOptions): Promise<GoBuildArtifact> {
  const applicationRoot = resolve(options.applicationRoot);
  const moduleRoot = resolve(applicationRoot, options.moduleRoot);
  const contractPath = resolve(applicationRoot, options.contractPath);
  const contract = parseGoStoreContract(JSON.parse(await readFile(contractPath, "utf8")) as unknown);
  const framework = options.framework ?? "vue";
  if (framework !== "vue" && framework !== "react") throw new Error("Go Stores currently support Vue and React only.");
  const goPath = options.goPath ?? "go";
  const environment: unknown = JSON.parse(await command(goPath, ["env", "-json", "GOROOT", "GOVERSION", "GOWORK"], moduleRoot, options.signal));
  if (!isRecord(environment) || typeof environment.GOROOT !== "string" || typeof environment.GOVERSION !== "string") {
    throw new Error("Go returned an invalid toolchain environment.");
  }
  const version = /^go1\.(\d+)/.exec(environment.GOVERSION);
  if (!version || Number(version[1]) < 23) throw new Error("The experimental Go provider requires standard Go 1.23 or newer.");
  const goRoot = environment.GOROOT;
  let supportScript = resolve(goRoot, "lib/wasm/wasm_exec.js");
  try { await access(supportScript); } catch { supportScript = resolve(goRoot, "misc/wasm/wasm_exec.js"); }
  await access(supportScript);
  const files = new Set([contractPath, resolve(moduleRoot, "go.mod"), supportScript]);
  const directories = new Set([moduleRoot]);
  const packages = await command(goPath, ["list", "-deps", "-json=Dir,GoFiles,IgnoredGoFiles,EmbedFiles,Module", "."], moduleRoot, options.signal);
  for (const entry of parseGoPackageList(packages)) {
    if (!isRecord(entry) || typeof entry.Dir !== "string") throw new Error("Go returned invalid dependency metadata.");
    if (isInside(entry.Dir, goRoot)) continue;
    directories.add(entry.Dir);
    for (const key of ["GoFiles", "IgnoredGoFiles", "EmbedFiles"]) {
      if (entry[key] === undefined) continue;
      if (!Array.isArray(entry[key]) || entry[key].some((file: unknown) => typeof file !== "string")) throw new Error(`Go returned invalid ${key}.`);
      for (const file of entry[key] as string[]) files.add(resolve(entry.Dir, file));
    }
    if (isRecord(entry.Module) && typeof entry.Module.GoMod === "string") files.add(entry.Module.GoMod);
  }
  for (const path of [resolve(moduleRoot, "go.sum"), resolve(moduleRoot, "go.work"), resolve(moduleRoot, "go.work.sum")]) {
    try { await access(path); files.add(path); } catch { /* Optional Go manifests. */ }
  }
  if (typeof environment.GOWORK === "string" && environment.GOWORK && environment.GOWORK !== "off") {
    files.add(environment.GOWORK);
    try { await access(`${environment.GOWORK}.sum`); files.add(`${environment.GOWORK}.sum`); } catch { /* Optional workspace checksums. */ }
  }
  const hash = createHash("sha256").update(JSON.stringify({ contract, version: environment.GOVERSION, goPath, framework, mode: options.buildMode ?? "development", flags: process.env.GOFLAGS ?? "" }));
  for (const file of [...files].sort()) hash.update(file).update(await readFile(file));
  const output = resolve(applicationRoot, options.outputDir ?? `.vooya/go/${contract.name}`);
  if (isInside(moduleRoot, output) || [...files].some((file) => isInside(file, output))) {
    throw new Error("Go output directory must not contain authored inputs.");
  }
  const staging = `${output}.staging-${randomUUID()}`;
  await mkdir(staging, { recursive: true });
  try {
    const wasm = resolve(staging, "program.wasm");
    const args = ["build", "-trimpath", "-o", wasm];
    if (options.buildMode === "production") args.push("-ldflags=-s -w");
    args.push(".");
    await command(goPath, args, moduleRoot, options.signal);
    const bytes = await readFile(wasm);
    if (!bytes.subarray(0, 8).equals(Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]))) throw new Error("Go did not emit an executable WebAssembly module.");
    await copyFile(supportScript, resolve(staging, "wasm-exec.js"));
    await writeFile(resolve(staging, "worker.js"), `import "./wasm-exec.js";\nimport { runGoWorker } from "@vooya/provider-go/worker";\nrunGoWorker(new URL("./program.wasm", import.meta.url), ${JSON.stringify(contract)});\n`);
    await writeFile(resolve(staging, "store.d.ts"), generateGoDeclaration(contract, framework));
    const artifact: GoBuildArtifact = {
      schemaVersion: 1, provider: "standard-go", contract,
      runtimeEntry: resolve(output, "worker.js"),
      assets: { wasm: resolve(output, "program.wasm"), supportScript: resolve(output, "wasm-exec.js"), declaration: resolve(output, "store.d.ts") },
      toolchain: { path: goPath, version: environment.GOVERSION, root: goRoot },
      watchedFiles: [...files].sort(), watchedDirectories: [...directories].sort(), fingerprint: hash.digest("hex"),
      buildMode: options.buildMode ?? "development", requirements: { worker: true, trustedCode: true },
    };
    await writeFile(resolve(staging, "artifact.json"), `${JSON.stringify(artifact, null, 2)}\n`);
    options.signal?.throwIfAborted();
    await installOutput(staging, output);
    return artifact;
  } finally { await rm(staging, { force: true, recursive: true }); }
}

async function installOutput(staging: string, output: string): Promise<void> {
  await mkdir(dirname(output), { recursive: true });
  const backup = `${output}.previous-${randomUUID()}`;
  let moved = false;
  try {
    try { await rename(output, backup); moved = true; } catch (error) {
      if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
    }
    await rename(staging, output);
  } catch (cause) {
    if (moved) await rename(backup, output);
    throw cause;
  }
  if (moved) await rm(backup, { force: true, recursive: true }).catch((cause: unknown) => process.emitWarning(`Could not clean old Go output: ${String(cause)}`));
}

/** go list emits adjacent JSON objects, not an array or JSON Lines. */
export function parseGoPackageList(input: string): unknown[] {
  const values: unknown[] = [];
  let start = -1, depth = 0, quoted = false, escaped = false;
  for (let index = 0; index < input.length; index++) {
    const character = input[index];
    if (start < 0) {
      if (/\s/.test(character)) continue;
      if (character !== "{") throw new Error("Invalid Go dependency JSON stream.");
      start = index;
    }
    if (quoted) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === '"') quoted = false;
    } else if (character === '"') quoted = true;
    else if (character === "{") depth++;
    else if (character === "}" && --depth === 0) {
      values.push(JSON.parse(input.slice(start, index + 1)) as unknown);
      start = -1;
    }
  }
  if (start >= 0 || !values.length) throw new Error("Incomplete Go dependency JSON stream.");
  return values;
}
