import { resolveVooyaWorkspace } from "@vooya/build-core";
import { lstat, readFile } from "node:fs/promises";
import { dirname, relative, resolve } from "node:path";
import { normalizePath, type Plugin, type ResolvedConfig, type ViteDevServer } from "vite";
import { buildGoStore, isInside, type GoBuildArtifact, type GoBuildOptions } from "@vooya/provider-go";
import { parseGoStoreContract, type GoStoreContract, type GoFramework } from "@vooya/provider-go";

export type VooyaGoOptions = Omit<GoBuildOptions, "applicationRoot" | "buildMode" | "signal" | "framework">;

/** Internal provider plugin, composed by the public vooya() entry. */
export function createGoPlugin(options: VooyaGoOptions, framework: GoFramework, workspaceRoot?: string): Plugin {
  let config: ResolvedConfig;
  let server: ViteDevServer | undefined;
  let contract: GoStoreContract;
  let artifact: GoBuildArtifact | undefined;
  let failure: unknown;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let closed = false;
  let queue = Promise.resolve();
  const controller = new AbortController();
  let outputDir: string;
  let goRoot: string;
  const moduleId = () => `virtual:vooya-go/${contract.name}`;
  const compile = async (): Promise<void> => {
    try {
      await assertGoOutputDirectory(outputDir, goRoot);
      const built = await buildGoStore({ ...options, framework, outputDir, applicationRoot: config.root,
        buildMode: config.command === "build" ? "production" : "development", signal: controller.signal });
      if (built.contract.name !== contract.name) throw new Error("Changing a Go Store name requires restarting Vite.");
      artifact = built;
      failure = undefined;
      server?.watcher.add([...built.watchedFiles, ...built.watchedDirectories]);
    } catch (cause) { failure = cause; throw cause; }
  };
  const enqueue = (): Promise<void> => {
    const next = queue.then(compile);
    queue = next.catch(() => {});
    return next;
  };
  const relevant = (file: string): boolean => {
    const path = resolve(file);
    const output = outputDir;
    if (isInside(path, output) || path.startsWith(`${output}.staging-`) || path.startsWith(`${output}.previous-`)) return false;
    return path === resolve(config.root, options.contractPath) ||
      (artifact?.watchedFiles.includes(path) ?? false) ||
      (artifact?.watchedDirectories ?? [resolve(config.root, options.moduleRoot)]).some((root) => isInside(path, root));
  };
  const schedule = (file: string): void => {
    if (closed || !relevant(file)) return;
    clearTimeout(timer);
    timer = setTimeout(() => {
      void enqueue().then(() => {
        if (closed) return;
        server?.moduleGraph.invalidateAll();
        server?.ws.send({ type: "full-reload" });
      }).catch((cause: unknown) => {
        if (!closed) server?.ws.send({ type: "error", err: { message: cause instanceof Error ? cause.message : String(cause), stack: "", plugin: "vooya-go" } });
      });
    }, 80);
  };
  const cleanup = (): void => {
    closed = true;
    clearTimeout(timer);
    controller.abort();
    server?.watcher.off("add", schedule).off("change", schedule).off("unlink", schedule);
  };
  return {
    name: "vooya-go",
    enforce: "pre",
    async configResolved(resolved) {
      config = resolved;
      contract = parseGoStoreContract(JSON.parse(await readFile(resolve(config.root, options.contractPath), "utf8")) as unknown);
      const workspace = resolveVooyaWorkspace(config.root, workspaceRoot);
      goRoot = resolve(workspace.root, "go");
      outputDir = options.outputDir === undefined
        ? resolve(goRoot, contract.name)
        : resolve(config.root, options.outputDir);
      await assertGoOutputDirectory(outputDir, goRoot);
    },
    async buildStart() {
      try { await enqueue(); } catch (cause) {
        if (config.command === "build") throw cause;
        config.logger.error(cause instanceof Error ? cause.message : String(cause));
      }
    },
    resolveId(id) { if (id === moduleId()) return `\0${id}`; },
    load(id) {
      if (id !== `\0${moduleId()}`) return;
      if (failure) throw failure;
      if (!artifact) throw new Error("Go Store artifact is not ready.");
      return renderGoModule(artifact, framework);
    },
    configureServer(devServer) {
      server = devServer;
      server.watcher.add([resolve(server.config.root, options.moduleRoot), resolve(server.config.root, options.contractPath)]);
      server.watcher.on("add", schedule).on("change", schedule).on("unlink", schedule);
      server.httpServer?.once("close", cleanup);
    },
    closeBundle: cleanup,
    handleHotUpdate({ file }) { if (relevant(file)) return []; },
  };
}

async function assertGoOutputDirectory(output: string, goRoot: string): Promise<void> {
  if (relative(goRoot, output) === "" || !isInside(output, goRoot)) {
    throw new Error(`go.outputDir must be a dedicated subdirectory of ${goRoot}. Use workspace.root to relocate generated state.`);
  }
  // Generated output must not escape into another provider through a symlink.
  // Check again before rebuilds, since directories can change during dev.
  for (let path = output; ; path = dirname(path)) {
    try {
      if ((await lstat(path)).isSymbolicLink()) {
        throw new Error(`Go output directories must not contain symbolic links: ${path}.`);
      }
    } catch (cause) {
      if (!(cause instanceof Error && "code" in cause && cause.code === "ENOENT")) throw cause;
    }
    if (relative(goRoot, path) === "") break;
  }
}

export function renderGoModule(artifact: GoBuildArtifact, framework: GoFramework): string {
  const { contract } = artifact;
  const actions = Object.keys(contract.actions).map((name) =>
    `${JSON.stringify(name)}: (...args) => store.dispatch(${JSON.stringify(name)}, args)`).join(",\n");
  return `import GoWorker from ${JSON.stringify(`${normalizePath(artifact.runtimeEntry)}?worker`)};
import { createGoStore } from "@vooya/provider-go/runtime";
import { defineVooyaStore } from "@vooya/${framework}";
const contract = ${JSON.stringify(contract)};
const instances = new Set();
const loading = new Set();
let retired = false;
export async function create${contract.name}Store(options = {}) {
  if (retired) throw new Error("Go Store module has been replaced.");
  const controller = new AbortController();
  const abort = () => controller.abort(options.signal?.reason);
  if (options.signal?.aborted) abort();
  else options.signal?.addEventListener("abort", abort, { once: true });
  loading.add(controller);
  try {
    const store = await createGoStore(() => new GoWorker(), contract, { ...options, signal: controller.signal });
    instances.add(store);
    void store.closed.then(() => instances.delete(store));
    return Object.assign(store, { ${actions} });
  } finally {
    loading.delete(controller);
    options.signal?.removeEventListener("abort", abort);
  }
}
export const use${contract.name} = defineVooyaStore({
  name: contract.name, create: create${contract.name}Store, actions: Object.keys(contract.actions),
});
export const metadata = contract;
export default create${contract.name}Store;
if (import.meta.hot) import.meta.hot.dispose(() => {
  retired = true;
  for (const controller of loading) controller.abort();
  for (const store of instances) store.dispose();
});
`;
}
