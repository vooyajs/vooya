import { execFile } from "node:child_process";
import { stat } from "node:fs/promises";
import { resolve } from "node:path";
import { promisify } from "node:util";
import { isRecord } from "./contract.js";

const execute = promisify(execFile);
export const GO_BUILD_ENV = { GOOS: "js", GOARCH: "wasm", CGO_ENABLED: "0", GOTOOLCHAIN: "local" } as const;
export interface GoToolchainOptions {
  cwd: string;
  goPath?: string;
  signal?: AbortSignal;
  run?: (path: string, args: string[], options: { cwd: string; env: NodeJS.ProcessEnv; signal?: AbortSignal }) => Promise<string>;
}
export interface ResolvedGoToolchain {
  path: string;
  version: string;
  root: string;
  supportScript: string;
  workspace?: string;
}

/** Shared by builds and diagnostics; never installs or downloads a compiler. */
export async function resolveGoToolchain({ cwd, goPath = "go", signal, run = runGo }: GoToolchainOptions): Promise<ResolvedGoToolchain> {
  const environment: unknown = JSON.parse(await run(goPath, ["env", "-json", "GOROOT", "GOVERSION", "GOWORK"], {
    cwd, signal, env: { ...process.env, ...GO_BUILD_ENV },
  }));
  if (!isRecord(environment) || typeof environment.GOROOT !== "string" || !environment.GOROOT || typeof environment.GOVERSION !== "string") {
    throw new Error("Go returned an invalid toolchain environment.");
  }
  const version = /^go1\.(\d+)(?:\.|rc|beta|$)/.exec(environment.GOVERSION);
  if (!version || Number(version[1]) < 23) throw new Error("The experimental Go provider requires standard Go 1.23 or newer.");
  const root = environment.GOROOT;
  for (const relative of ["lib/wasm/wasm_exec.js", "misc/wasm/wasm_exec.js"]) {
    const supportScript = resolve(root, relative);
    if (await stat(supportScript).then((file) => file.isFile(), () => false)) {
      return { path: goPath, version: environment.GOVERSION, root, supportScript,
        ...(typeof environment.GOWORK === "string" && environment.GOWORK && environment.GOWORK !== "off" ? { workspace: environment.GOWORK } : {}) };
    }
  }
  throw new Error(`The selected Go installation is missing wasm_exec.js under ${root}.`);
}

async function runGo(path: string, args: string[], options: { cwd: string; env: NodeJS.ProcessEnv; signal?: AbortSignal }): Promise<string> {
  const { stdout } = await execute(path, args, { ...options, encoding: "utf8", timeout: 15_000, maxBuffer: 1024 * 1024 });
  return stdout;
}
