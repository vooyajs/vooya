import { compileComponentStyle } from "@vooya/compiler";
import type { Plugin, Logger } from "vite";
import type { RustComponentContract, RustStoreSchema, ResolvedToolchain } from "@vooya/build-core";
import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import {
  buildApplication,
  createRustArtifactBuilder,
  clearToolchainCache,
  formatResolvedToolchain,
  isVooyaUserError,
  resolveVooyaWorkspace,
  resolveRuntimeCrateRoot,
  resolveRustBuildOptions,
  resolveRustDependencyRoots,
  resolveToolchain,
  buildRustComponentContracts,
  indexVooyaSchema,
  writeRustSchemaDeclarations,
  renderRustComponentModule,
  renderRustStoreModule,
} from "@vooya/build-core";
import type { RustBuildOptions, BuiltRustArtifact, RustDeclarationArtifact } from "@vooya/build-core";
import { createBuildScheduler } from "./build-scheduler.js";
import { inspectGeneratedTypesConfiguration } from "./typescript-config.js";
import {
  indexRustRecordsByFile,
  isPathInside,
  isVooyaSourceChange,
  modulePath,
  unresolvedRustImportMessage,
} from "./module-resolution.js";

const rustExtension = ".rs";
// Match Vite's explicit raw asset query; normal imports still compile.
const rawQuery = /(?:\?|&)raw(?:&|$)/;
const runtimeId = "virtual:vooya-runtime";
const rustStylePrefix = "virtual:vooya-rust-style:";
const wasmBindgenUrl = /new URL\((["'])([^"']+\.wasm)\1, import\.meta\.url\)/g;

export type VooyaFramework = "vue" | "react" | "solid" | "svelte" | "octane";

export interface VooyaPluginOptions {
  framework?: VooyaFramework;
  rust?: RustBuildOptions;
  toolchain?: { cargoPath?: string; mode?: "auto" | "system" | "managed" };
  workspace?: { root?: string };
}

export function vooya({
  framework = "vue",
  rust = {},
  toolchain: toolchainOptions = {},
  workspace: workspaceOptions = {},
}: VooyaPluginOptions = {}): Plugin {
  if (!isSupportedFramework(framework)) {
    throw new Error(`Unknown Vooya framework ${framework}.`);
  }
  let applicationRoot: string;
  let buildScheduler: ReturnType<typeof createBuildScheduler> | undefined;
  let runtimeModule: string | undefined;
  let artifactBuilder: ReturnType<typeof createRustArtifactBuilder> | undefined;
  let artifactProgress: ReturnType<typeof createRustBuildProgress> | undefined;
  let builtArtifacts: BuiltRustArtifact[] = [];
  let runtimeBySource = new Map<string, string>();
  const changedRustFiles = new Set<string>();
  let updateWatchRoots: ((roots: string[]) => void) | undefined;
  let toolchain: ResolvedToolchain | undefined;
  let rustContracts: RustComponentContract[] = [];
  let rustStores: RustStoreSchema[] = [];
  let rustContractsByFile = new Map<string, RustComponentContract>();
  let rustStoresByFile = new Map<string, RustStoreSchema>();
  let watchedRustRoots: string[] = [];
  let logger: Logger | undefined;
  let hasInitialBuild = false;
  let generatedWorkspaceRoot: string | undefined;

  const handleVooyaHotUpdate = ({ file }: { file: string }) => {
    if (!isVooyaSourceChange(file, generatedWorkspaceRoot, watchedRustRoots)) return;
    changedRustFiles.add(file);
    buildScheduler?.schedule();
    // The generated WASM module owns live component handles. Letting the
    // framework hot-replace a Rust importer first would run cleanup against a
    // newly initialized WASM instance, so only send our post-build reload.
    return [];
  };

  const compile = () => {
    const progress = createRustBuildProgress(logger);
    try {
      if (!toolchain) {
        toolchain = resolveToolchain({
          cwd: applicationRoot,
          cargoPath: toolchainOptions?.cargoPath,
          mode: toolchainOptions?.mode,
        });
        logger?.info(`Vooya: selected Rust/WASM toolchain: ${formatResolvedToolchain(toolchain)}.`);
        if (toolchain.cargoPathWarning) {
          logger?.warn(`Vooya: WARNING: ${toolchain.cargoPathWarning} This may differ from the toolchain you intended to use.`);
        }
      }
      if (rust.artifacts) {
        artifactProgress = progress;
        artifactBuilder ??= createRustArtifactBuilder({ applicationRoot, rust, framework,
          workspaceRoot: generatedWorkspaceRoot, toolchain,
          onRustBuildStart: () => artifactProgress?.start() });
        const changes = [...changedRustFiles];
        changedRustFiles.clear();
        builtArtifacts = artifactBuilder.build(hasInitialBuild ? changes : undefined);
        const nextContracts = new Map<string, RustComponentContract>();
        const nextStores = new Map<string, RustStoreSchema>();
        const nextRuntimes = new Map<string, string>();
        const declarations: RustDeclarationArtifact[] = [];
        for (const artifact of builtArtifacts) {
          const index = indexVooyaSchema(artifact.result.schema);
          const contracts = buildRustComponentContracts(index);
          const components = indexRustRecordsByFile(applicationRoot, contracts, contract => contract.component.group);
          const stores = indexRustRecordsByFile(applicationRoot, index.stores, store => store.group);
          for (const source of new Set([...components.keys(), ...stores.keys()])) {
            if (nextRuntimes.has(source)) throw new Error(`Rust source ${source} is exposed by multiple artifacts.`);
            nextRuntimes.set(source, artifact.result.runtimeModule.replaceAll("\\", "/"));
          }
          for (const [source, contract] of components) nextContracts.set(source, contract);
          for (const [source, store] of stores) nextStores.set(source, store);
          declarations.push({ contracts, stores: index.stores, types: index.types });
        }
        writeRustSchemaDeclarations({ applicationRoot, contracts: [], artifacts: declarations,
          framework, workspaceRoot: workspaceOptions.root });
        rustContractsByFile = nextContracts;
        rustStoresByFile = nextStores;
        runtimeBySource = nextRuntimes;
        watchedRustRoots = artifactBuilder.watchedFiles();
        updateWatchRoots?.(watchedRustRoots);
      } else {
        const buildResult = buildApplication({
          applicationRoot,
          rust,
          framework,
          workspaceRoot: generatedWorkspaceRoot,
          toolchain,
          onRustBuildStart: progress.start,
        });
        runtimeModule = buildResult.runtimeModule;
        const schemaIndex = indexVooyaSchema(buildResult.schema);
        rustContracts = buildRustComponentContracts(schemaIndex);
        rustStores = schemaIndex.stores;
        rustContractsByFile = new Map();
        rustStoresByFile = new Map();
        rustContractsByFile = indexRustRecordsByFile(applicationRoot, rustContracts, (contract: RustComponentContract) => contract.component.group);
        rustStoresByFile = indexRustRecordsByFile(applicationRoot, rustStores, (store) => store.group);
        writeRustSchemaDeclarations({
          applicationRoot,
          contracts: rustContracts,
          stores: schemaIndex.stores,
          types: schemaIndex.types,
          framework,
          workspaceRoot: workspaceOptions.root,
        });
      }
      progress.complete();
    } catch (error) {
      if (isToolchainExecutionError(error)) {
        toolchain = undefined;
        artifactBuilder = undefined;
        clearToolchainCache();
      }
      // Cargo has already rendered source-mapped Rust diagnostics. Keep this
      // summary separate so Vite can preserve those diagnostics verbatim.
      progress.fail();
      throw error;
    }
  };

  const ensureCompiled = () => {
    if (hasInitialBuild && (runtimeModule || artifactBuilder)) return;
    compile();
    hasInitialBuild = true;
  };

  return {
    name: "vooya",
    enforce: "pre",
    configResolved(config) {
      applicationRoot = config.root;
      logger = config.logger;
      generatedWorkspaceRoot = resolveVooyaWorkspace(applicationRoot, workspaceOptions.root).root;
      const typesProblem = inspectGeneratedTypesConfiguration(
        applicationRoot,
        workspaceOptions.root,
      );
      if (typesProblem) logger?.warn(`Vooya: WARNING: ${typesProblem.message}`);
    },
    buildStart() {
      // Astro creates multiple Vite environments from one plugin instance.
      // They share one generated browser artifact and must not race rebuilding it.
      ensureCompiled();
    },
    resolveId(source, importer, options) {
      if (source === runtimeId) return runtimeModule;
      if (source.startsWith(rustStylePrefix)) return source;
      if (rawQuery.test(source)) return null;
      if (!importer) return null;
      const sourcePath = modulePath(source);
      if (!sourcePath.endsWith(rustExtension)) return null;
      // Preserve Vite's root, alias and package semantics without re-entering
      // this plugin for the delegated request.
      return this.resolve(source, importer, { ...options, skipSelf: true });
    },
    load(id) {
      if (rawQuery.test(id)) return null;
      const cleanId = modulePath(id);
      if (cleanId.startsWith(rustStylePrefix)) {
        const payload: unknown = JSON.parse(Buffer.from(cleanId.slice(rustStylePrefix.length, -4), "base64url").toString("utf8"));
        if (!isRustStylePayload(payload)) this.error("Invalid Vooya Rust style module payload.");
        const componentId = payload.componentId;
        const componentName = payload.name;
        const styles = payload.styles ?? [];
        const content = styles.map((style) => {
          const stylePath = resolve(dirname(componentId), style.path);
          this.addWatchFile(stylePath);
          return readFileSync(stylePath, "utf8");
        }).join("\n");
        const scoped = styles.some((style) => style.scoped);
        return compileComponentStyle({
          id: componentId,
          name: componentName,
          style: { content, scoped },
        });
      }
      if (cleanId.endsWith(rustExtension)) {
        ensureCompiled();
        const contract = rustContractsByFile.get(resolve(cleanId));
        if (contract) {
          return generateRustComponentModule(contract, framework, cleanId, runtimeBySource.get(resolve(cleanId)));
        }
        const store = rustStoresByFile.get(resolve(cleanId));
        if (store) {
          return generateRustStoreModule(store, framework, runtimeBySource.get(resolve(cleanId)));
        }
        const sourceOptions = artifactBuilder?.units.find(unit => isPathInside(resolve(cleanId), unit.sourceRoot))?.rust ?? rust;
        this.error(unresolvedRustImportMessage(cleanId, applicationRoot, sourceOptions));
      }
      return null;
    },
    configureServer(server) {
      updateWatchRoots = roots => server.watcher.add(roots);
      if (rust.artifacts) {
        // Build initializes the shared provider session and discovers unit manifests.
        ensureCompiled();
        watchedRustRoots = artifactBuilder!.watchedFiles();
      } else {
        const resolvedRust = resolveRustBuildOptions(applicationRoot, rust);
        watchedRustRoots = [
          resolve(resolveRuntimeCrateRoot(), "src"),
          ...(resolvedRust.manifestPath ? [resolvedRust.manifestPath] : []),
          ...resolveRustDependencyRoots(resolvedRust.rust, applicationRoot),
        ];
      }
      server.watcher.add(watchedRustRoots);
      buildScheduler = createBuildScheduler({
        build: compile,
        onSuccess() {
          server.ws.send({ type: "full-reload" });
        },
        onError(cause) {
          const error = cause instanceof Error ? cause : new Error(String(cause));
          const stack = isVooyaUserError(error) ? "" : error.stack ?? "";
          server.config.logger.error(isVooyaUserError(error) ? error.message : stack);
          server.ws.send({
            type: "error",
            err: { message: error.message, stack },
          });
        },
      });
      server.httpServer?.once("close", () => buildScheduler?.dispose());
    },
    generateBundle(_options, bundle) {
      if (!rust.artifacts) return;
      const chunks = Object.values(bundle).filter(output => output.type === "chunk");
      const artifacts = builtArtifacts.map(artifact => ({
        id: artifact.id,
        wasmBytes: artifact.result.wasm.bytes.byteLength,
        wasm: Object.values(bundle).filter(output => output.type === "asset" && output.fileName.endsWith(".wasm") && Buffer.from(output.source).equals(Buffer.from(artifact.result.wasm.bytes))).map(output => output.fileName),
        chunks: chunks.filter(chunk => Object.keys(chunk.modules).some(id => modulePath(id) === artifact.result.runtimeModule.replaceAll("\\", "/"))).map(chunk => chunk.fileName),
      }));
      this.emitFile({ type: "asset", fileName: "vooya-artifacts.json", source: JSON.stringify({
        version: 1, artifacts,
        chunks: chunks.map(chunk => ({ file: chunk.fileName, entry: chunk.isEntry, imports: chunk.imports, dynamicImports: chunk.dynamicImports })),
      }, null, 2) });
    },
    transform(code, id) {
      if (!process.env.VITEST) return null;
      const path = resolve(modulePath(id));
      const runtimes = [runtimeModule, ...runtimeBySource.values()].filter((runtime): runtime is string => !!runtime);
      if (!runtimes.some(runtime => resolve(runtime) === path)) return null;
      const rewritten = loadWasmFromDiskInNode(code, path);
      return rewritten === code ? null : { code: rewritten, map: null };
    },
    hotUpdate: handleVooyaHotUpdate,
  };
}

/**
 * Vitest runs browser-like environments without a server for wasm-bindgen's
 * `fetch(new URL("*.wasm", import.meta.url))`; read the bytes from disk when
 * the module executes in Node and keep the URL for real browsers.
 */
export function loadWasmFromDiskInNode(code: string, modulePathname: string): string {
  return code.replace(wasmBindgenUrl, (url, _quote: string, file: string) => {
    const wasmPath = JSON.stringify(resolve(dirname(modulePathname), file));
    return `(globalThis.process?.getBuiltinModule?.("node:fs")?.promises.readFile(${wasmPath}) ?? ${url})`;
  });
}

function formatBuildDuration(duration: number) {
  return `${Math.max(0, Math.round(duration))}ms`;
}

export function createRustBuildProgress(logger: Pick<Logger, "info"> | undefined, now = () => performance.now()) {
  let startedAt: number | undefined;
  const elapsed = (start: number) => formatBuildDuration(now() - start);
  return {
    start() {
      startedAt = now();
      logger?.info("Vooya: building Rust/WASM source…");
    },
    complete() {
      if (startedAt !== undefined) logger?.info(`Vooya: Rust/WASM build complete in ${elapsed(startedAt)}.`);
    },
    fail() {
      if (startedAt !== undefined) logger?.info(`Vooya: Rust/WASM build failed after ${elapsed(startedAt)}.`);
    },
  };
}

function isToolchainExecutionError(error: unknown) {
  return (
    (error instanceof Error && "code" in error && typeof error.code === "string" && ["EACCES", "ENOENT", "EPERM"].includes(error.code)) ||
    (isVooyaUserError(error) && ["cargo-start", "wasm-bindgen"].includes(error.kind))
  );
}

export function generateRustComponentModule(contract: RustComponentContract, framework: VooyaFramework = "vue", componentId = contract.component.group ?? contract.component.name, artifactRuntime = runtimeId) {
  const styles = contract.component.styles ?? [];
  const styleModule = styles.length
    ? `${rustStylePrefix}${Buffer.from(JSON.stringify({ componentId, name: contract.component.name, styles })).toString("base64url")}.css`
    : undefined;
  return renderRustComponentModule(contract, framework, componentId, {
    runtimeModule: artifactRuntime,
    runtimeHelpers: "@vooya/vite/runtime",
    styleModule,
  });
}

export function generateRustStoreModule(store: RustStoreSchema, framework: VooyaFramework = "vue", artifactRuntime = runtimeId) {
  return renderRustStoreModule(store, framework, {
    runtimeModule: artifactRuntime,
    runtimeHelpers: "@vooya/vite/runtime",
  });
}

export const generateRustVueModule = (contract: RustComponentContract) => generateRustComponentModule(contract, "vue");
export const generateRustSolidModule = (contract: RustComponentContract) => generateRustComponentModule(contract, "solid");
export const generateRustSvelteModule = (contract: RustComponentContract) => generateRustComponentModule(contract, "svelte");
export const generateRustVueStoreModule = (store: RustStoreSchema) => generateRustStoreModule(store, "vue");
export const generateRustSolidStoreModule = (store: RustStoreSchema) => generateRustStoreModule(store, "solid");
export const generateRustSvelteStoreModule = (store: RustStoreSchema) => generateRustStoreModule(store, "svelte");

function isSupportedFramework(framework: unknown): framework is VooyaFramework {
  return framework === "vue" || framework === "react" || framework === "solid" || framework === "svelte" || framework === "octane";
}

interface RustStylePayload { componentId: string; name: string; styles?: { path: string; scoped: boolean }[] }
function isRustStylePayload(value: unknown): value is RustStylePayload {
  if (!value || typeof value !== "object" || !("componentId" in value) || typeof value.componentId !== "string" || !("name" in value) || typeof value.name !== "string") return false;
  if (!("styles" in value) || value.styles === undefined) return true;
  return Array.isArray(value.styles) && value.styles.every((style: unknown) => !!style && typeof style === "object" && "path" in style && typeof style.path === "string" && "scoped" in style && typeof style.scoped === "boolean");
}
