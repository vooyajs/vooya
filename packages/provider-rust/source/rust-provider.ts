// Rust reference provider: owns source discovery, Cargo/wasm-bindgen, schema
// extraction and transactional build artifacts. Bundlers use the public facade.
import { VOO_ABI_VERSION } from "@vooya/compiler/abi";
import { execFileSync, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cpSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, posix, relative, resolve } from "node:path";

import { acquireBuildLock } from "./build-lock.js";
import { CargoBuildError, VooyaUserError } from "./errors.js";
import { resolveRustBuildOptions } from "./cargo-manifest.js";
import type { RustBuildOptions, RustDependency } from "./cargo-manifest.js";
import { resolveToolchain } from "./toolchain.js";
import type { ResolvedToolchain, ToolchainEnvironment } from "./toolchain.js";
import {
  ensureVooyaWorkspace,
  resolveVooyaWorkspace,
  writeWorkspaceMetadata,
} from "./workspace.js";
import { buildRustComponentContracts, indexVooyaSchema, readVooyaSchema, validateVooyaSchemaGroups } from "./schema.js";
import { generateRustSchemaDeclaration, generateRustStoreDeclaration, RustSnapshotSchemaError, RustActionResultSchemaError } from "./schema-declarations.js";
import type { RustSchemaDocument } from "./schema.js";

import type { BuildProvider, BuildArtifact, MappedDiagnostic, GeneratedCss, GeneratedDeclaration } from "./provider.js";

const require = createRequire(import.meta.url);

// Strict and reserved Rust keywords cannot be emitted as module identifiers.
// Weak keywords remain valid module names outside their special contexts.
const rustModuleKeywords = new Set([
  "_", "abstract", "as", "async", "await", "become", "box", "break", "const",
  "continue", "crate", "do", "dyn", "else", "enum", "extern", "false", "final",
  "fn", "for", "gen", "if", "impl", "in", "let", "loop", "macro", "match", "mod",
  "move", "mut", "override", "priv", "pub", "ref", "return", "self", "static",
  "struct", "super", "trait", "true", "try", "type", "typeof", "unsafe", "unsized",
  "use", "virtual", "where", "while", "yield",
]);

export interface BuildMetadata {
  buildMode: "production" | "development";
  abiVersions: number[];
  wasmBindgenTarget: "web";
}

export interface BuildSpawnResult {
  status: number | null;
  stdout?: string | null;
  stderr?: string | null;
  error?: unknown;
}

export type BuildSpawn = (
  command: string,
  args: string[],
  options: {
    cwd: string;
    encoding: "utf8";
    env: ToolchainEnvironment;
  },
) => BuildSpawnResult;

export type BuildExec = (
  command: string,
  args: string[],
  options: {
    cwd: string;
    env: ToolchainEnvironment;
    stdio: "inherit";
  },
) => unknown;

export interface BuildApplicationOptions {
  applicationRoot: string;
  rust?: RustBuildOptions;
  runtimeCrateRoot?: string;
  workspaceRoot?: string;
  workspacePath?: string;
  outputDir?: string;
  buildMode?: "production" | "development";
  framework?: "vue" | "react" | "solid" | "svelte" | "octane";
  onRustBuildStart?: () => void;
  toolchain?: ResolvedToolchain;
  spawn?: BuildSpawn;
  exec?: BuildExec;
}

/** Convert a user Rust path into a deterministic Rust module identifier. */
export function rustModuleIdentifier(path: string): string {
  const stem = path.replaceAll("\\", "/").replace(/\.rs$/i, "").split("/").pop() ?? "module";
  const normalized = stem
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .replace(/[^A-Za-z0-9_]/g, "_")
    .replace(/^[^A-Za-z_]+/, "_")
    .toLowerCase();
  if (!normalized || normalized === "_") return "module";
  return rustModuleKeywords.has(normalized) ? `module_${normalized}` : normalized;
}

/**
 * Generate a crate root for ordinary Rust files. `publicFiles` are the only
 * files exposed from the JS-facing root; all other modules remain internal.
 */
export function generateRustCrateRoot(
  files: string[],
  publicFiles: string[] = [],
): string {
  const publicSet = new Set(publicFiles.map((file) => file.replaceAll("\\", "/")));
  const used = new Set<string>();
  const declarations: string[] = [];
  for (const file of [...files].sort()) {
    const normalized = file.replaceAll("\\", "/");
    let identifier = rustModuleIdentifier(normalized);
    if (used.has(identifier)) {
      let suffix = 2;
      while (used.has(`${identifier}_${suffix}`)) suffix += 1;
      identifier = `${identifier}_${suffix}`;
    }
    used.add(identifier);
    const visibility = publicSet.has(normalized) ? "pub " : "";
    declarations.push(`#[path = ${JSON.stringify(normalized)}] ${visibility}mod ${identifier};`);
  }
  return `${declarations.join("\n")}\n`;
}

/**
 * Generate a module index inside an authored source root. Conventional `mod`
 * declarations are important here: unlike a crate-root `#[path]` declaration,
 * they preserve Rust's `Entry.rs` -> `Entry/*.rs` and `Entry/mod.rs` module
 * lookup rules for maintainable multi-file components.
 */
export function generateRustSourceRoot(
  files: string[],
  publicFiles: string[] = [],
  rootPrefix = "",
): string {
  const prefix = posix.normalize(rootPrefix.replaceAll("\\", "/")).replace(/^\.$/, "").replace(/\/$/, "");
  const publicSet = new Set(publicFiles.map((file) => posix.normalize(file.replaceAll("\\", "/"))));
  const declarations: string[] = [];
  const used = new Set<string>();
  for (const file of selectRustRootModules(files, prefix)) {
    const relativePath = prefix && file.startsWith(`${prefix}/`)
      ? file.slice(prefix.length + 1)
      : file;
    const parts = relativePath.split("/");
    const sourceName = parts.length === 2 && parts[1] === "mod.rs"
      ? parts[0]
      : parts[0].replace(/\.rs$/i, "");
    const conventional = /^[A-Za-z_][A-Za-z0-9_]*$/.test(sourceName) && !rustModuleKeywords.has(sourceName);
    let identifier = conventional ? sourceName : rustModuleIdentifier(relativePath);
    if (used.has(identifier)) {
      let suffix = 2;
      while (used.has(`${identifier}_${suffix}`)) suffix += 1;
      identifier = `${identifier}_${suffix}`;
    }
    used.add(identifier);
    const visibility = publicSet.has(file) ? "pub " : "";
    const attribute = conventional && identifier === sourceName
      ? "#[allow(non_snake_case)]\n"
      : `#[path = ${JSON.stringify(relativePath)}]\n`;
    declarations.push(`${attribute}${visibility}mod ${identifier};`);
  }
  return `${declarations.join("\n")}\n`;
}

/** Keep only files that can be declared directly by a conventional crate root. */
export function selectRustRootModules(files: string[], rootPrefix = ""): string[] {
  const prefix = posix.normalize(rootPrefix.replaceAll("\\", "/")).replace(/^\.$/, "").replace(/\/$/, "");
  return [...files]
    .map((file) => posix.normalize(file.replaceAll("\\", "/")))
    .filter((file) => {
      const relative = prefix && file.startsWith(`${prefix}/`) ? file.slice(prefix.length + 1) : file;
      const parts = relative.split("/");
      return parts.length === 1 || (parts.length === 2 && parts[1] === "mod.rs");
    })
    .sort();
}

/** Resolve only an explicitly configured authored entry. */
export function resolveVooyaCrateRoot(
  applicationRoot: string,
  configuredEntry?: string,
): string | undefined {
  if (!configuredEntry) return undefined;
  return [configuredEntry]
    .map((candidate) => resolve(applicationRoot, candidate))
    .find((candidate) => {
      try { return statSync(candidate).isFile(); } catch { return false; }
    });
}

/** Discover authored Rust modules without requiring a manifest edit. */
export function discoverRustSourceFiles(applicationRoot: string, configuredRoot = "src", excludedRoots: readonly string[] = []): string[] {
  const sourceRoot = resolve(applicationRoot, configuredRoot);
  const files: string[] = [];
  const excluded = new Set(excludedRoots.map((directory) => resolve(applicationRoot, directory)));
  const visit = (directory: string): void => {
    if (excluded.has(resolve(directory))) return;
    const entries = (() => {
      try {
        return readdirSync(directory, { withFileTypes: true, encoding: "utf8" });
      } catch {
        return [];
      }
    })();
    for (const entry of entries.sort((left, right) => left.name.localeCompare(right.name))) {
      const path = resolve(directory, entry.name);
      if (entry.isDirectory()) {
        if (!["target", ".vooya", "node_modules", ".git"].includes(entry.name)) visit(path);
      } else if (entry.isFile() && entry.name.endsWith(".rs") && entry.name !== "lib.rs" && entry.name !== "main.rs") {
        files.push(path);
      }
    }
  };
  visit(sourceRoot);
  return files;
}

export interface BuildApplicationResult extends BuildArtifact {
  schema: RustSchemaDocument;
  metadata: BuildMetadata;
}

interface DiagnosticMapping {
  id: string;
}

interface CargoDiagnostic {
  level?: string;
  message: string;
  rendered?: string;
  spans?: Array<{
    file_name: string;
    line_start: number;
    column_start: number;
  }>;
}

export function resolveRuntimeCrateRoot(): string {
  return dirname(require.resolve("@vooya/core/rust/Cargo.toml"));
}

/** Resolve the public authoring crate shipped alongside the runtime in the
 * workspace, or alongside `@vooya/core` in a packed installation. */
export function resolveVooyaAuthoringCrateRoot(runtimeCrateRoot = resolveRuntimeCrateRoot()): string | undefined {
  const candidates = [
    resolve(runtimeCrateRoot, "authoring"),
    resolve(runtimeCrateRoot, "..", "authoring"),
    resolve(runtimeCrateRoot, "..", "..", "..", "crates/vooya"),
  ];
  return candidates.find((candidate) => {
    try { return statSync(resolve(candidate, "Cargo.toml")).isFile(); } catch { return false; }
  });
}

export function resolveRustDependencyRoots(
  rust: RustBuildOptions = {},
  applicationRoot: string,
): string[] {
  return Object.values(rust.dependencies ?? {})
    .filter(
      (specification): specification is Exclude<RustDependency, string> =>
        typeof specification !== "string" && typeof specification.path === "string",
    )
    .map((specification) => resolve(applicationRoot, specification.path as string));
}

/**
 * Single-artifact integrations reject `rust.artifacts` before resolving the
 * Rust toolchain: a configuration error should not surface as "Cargo not
 * found" on a machine that never needed Cargo for the rejected build.
 */
export function assertSingleRustArtifact(rust: RustBuildOptions | undefined): void {
  if (!rust?.artifacts) return;
  throw new VooyaUserError(
    "Multiple Rust artifacts are supported only by @vooya/vite; this integration supports a single artifact (artifact-config). Configure one rust.sourceRoot or use the Vite plugin.",
    { kind: "artifact-config" },
  );
}

/**
 * Build authored Rust into a reusable WASM application artifact.
 * Callers retain all bundler-specific IO.
 */
export function buildApplication(options: BuildApplicationOptions): BuildApplicationResult {
  assertSingleRustArtifact(options.rust);
  if (!options.applicationRoot) throw new Error("Vooya build requires applicationRoot.");
  const workspace = resolveVooyaWorkspace(options.applicationRoot, options.workspaceRoot);
  const release = acquireBuildLock(workspace.root);
  try {
    return buildApplicationUnlocked(options);
  } finally {
    release();
  }
}

/** Internal multi-artifact transaction: keep every served output until the batch succeeds. */
export function buildApplicationBatch(options: BuildApplicationOptions[]): BuildApplicationResult[] {
  const staged: Array<{ staging: string; destination: string }> = [];
  const releases: Array<() => void> = [];
  try {
    for (const option of options) {
      const workspace = resolveVooyaWorkspace(option.applicationRoot, option.workspaceRoot);
      releases.push(acquireBuildLock(workspace.root));
    }
    const results = options.map(option => buildApplicationUnlocked(option, staged));
    commitStagedArtifacts(staged);
    return results;
  } finally {
    for (const entry of staged) discardStaging(entry.staging);
    releaseAllLocks(releases);
  }
}

/** Release every acquired lock even if an earlier release throws. */
export function releaseAllLocks(releases: readonly (() => void)[]): void {
  const failures: unknown[] = [];
  for (let index = releases.length - 1; index >= 0; index -= 1) {
    try {
      releases[index]();
    } catch (cause) {
      failures.push(cause);
    }
  }
  if (failures.length === 1) throw failures[0];
  if (failures.length > 1) throw new AggregateError(failures, "Vooya could not release every artifact build lock.");
}

function buildApplicationUnlocked({
  applicationRoot,
  rust = {},
  runtimeCrateRoot = resolveRuntimeCrateRoot(),
  workspaceRoot,
  workspacePath,
  outputDir,
  buildMode = "production",
  framework = "vue",
  onRustBuildStart = () => {},
  toolchain = resolveToolchain({ cwd: applicationRoot }),
  spawn = spawnSync,
  exec = execFileSync,
}: BuildApplicationOptions, batch?: Array<{ staging: string; destination: string }>): BuildApplicationResult {
  const resolvedRust = resolveRustBuildOptions(applicationRoot, rust);
  rust = resolvedRust.rust;
  const workspace = resolveVooyaWorkspace(applicationRoot, workspaceRoot);
  ensureVooyaWorkspace(workspace);
  workspacePath ??= workspace.build;
  outputDir ??= workspace.wasm;

  const rustSourceDir = resolve(workspacePath, "src/rust");
  const targetDir = resolve(workspacePath, "target");
  const diagnosticMappings = new Map<string, DiagnosticMapping>();

  // This directory is generated state. Reconcile it on every build so removed
  // or renamed source files cannot remain as phantom Rust modules.
  removeDirectory(rustSourceDir);
  mkdirSync(rustSourceDir, { recursive: true });
  const authoredEntry = resolveVooyaCrateRoot(applicationRoot, rust.entry);
  const configuredSourceRoot = rust.sourceRoot ?? "src";
  const rustFiles = [...new Set([
    ...discoverRustSourceFiles(applicationRoot, configuredSourceRoot, [workspace.root]),
    ...(rust.files ?? []).map((file) => resolve(applicationRoot, file)),
  ])];
  const copiedRustFiles: string[] = [];
  for (const file of rustFiles) {
    const relativePath = relative(applicationRoot, file).replaceAll("\\", "/");
    const destination = resolve(rustSourceDir, relativePath);
    mkdirSync(dirname(destination), { recursive: true });
    writeIfChanged(destination, readFileSync(file, "utf8"));
    diagnosticMappings.set(destination, {
      id: file,
    });
    copiedRustFiles.push(`rust/${relativePath}`);
  }
  if (authoredEntry && !rustFiles.includes(authoredEntry)) {
    const relativePath = relative(applicationRoot, authoredEntry).replaceAll("\\", "/");
    const destination = resolve(rustSourceDir, relativePath);
    mkdirSync(dirname(destination), { recursive: true });
    writeIfChanged(destination, readFileSync(authoredEntry, "utf8"));
    diagnosticMappings.set(destination, {
      id: authoredEntry,
    });
    copiedRustFiles.push(`rust/${relativePath}`);
  }

  writeIfChanged(
    resolve(workspacePath, "Cargo.toml"),
    generatedCargoManifest({
      applicationRoot,
      runtimeCrateRoot,
      authoringCrateRoot: resolveVooyaAuthoringCrateRoot(runtimeCrateRoot),
      rust,
    }),
  );
  const authoredModule = authoredEntry
    ? `#[path = ${JSON.stringify(`rust/${relative(applicationRoot, authoredEntry).replaceAll("\\", "/")}`)}] pub mod app;\npub use app::*;`
    : (() => {
        const rootPrefix = posix.normalize(`rust/${configuredSourceRoot}`.replaceAll("\\", "/"));
        const publicFiles = (rust.public ?? []).map(
          (file) => `${rootPrefix}/${file.replaceAll("\\", "/")}`,
        );
        const sourceRoot = resolve(workspacePath, "src", rootPrefix);
        const generatedRoot = resolve(sourceRoot, "__vooya_root.rs");
        writeIfChanged(
          generatedRoot,
          generateRustSourceRoot(copiedRustFiles, publicFiles, rootPrefix),
        );
        const hasPublicModules = selectRustRootModules(publicFiles, rootPrefix).length > 0;
        return `#[path = ${JSON.stringify(`${rootPrefix}/__vooya_root.rs`)}] mod authored;${hasPublicModules ? "\npub use authored::*;" : ""}`;
      })();
  writeIfChanged(
    resolve(workspacePath, "src/lib.rs"),
    `pub use vooya_core::*;\n\n${authoredModule}\n\n#[wasm_bindgen::prelude::wasm_bindgen]\npub fn voo_abi_version() -> u32 { ${VOO_ABI_VERSION} }\n`,
  );

  onRustBuildStart();
  const diagnostics = runCargo(
    toolchain,
    applicationRoot,
    [
      "build",
      "--manifest-path",
      resolve(workspacePath, "Cargo.toml"),
      ...(buildMode === "development" ? [] : ["--release"]),
      "--target",
      "wasm32-unknown-unknown",
      "--target-dir",
      targetDir,
    ],
    diagnosticMappings,
    spawn,
    workspacePath,
  );

  const stagingOutputDir = createStagingDirectory(outputDir);
  const stagingMetadata = `${workspace.metadata}.staging-${randomUUID()}`;
  try {
    exec(
      toolchain.wasmBindgen.path,
      [
        resolve(
          targetDir,
          `${toolchain.target.triple}/${buildMode === "development" ? "debug" : "release"}/vooya_app.wasm`,
        ),
        "--target",
        "web",
        "--out-dir",
        stagingOutputDir,
      ],
      { cwd: applicationRoot, env: toolchain.environment, stdio: "inherit" },
    );
  } catch (cause) {
    discardStaging(stagingOutputDir);
    const detail = cause instanceof Error ? cause.message : String(cause);
    throw new VooyaUserError(
      `wasm-bindgen failed using ${toolchain.wasmBindgen.path}: ${detail}`,
      { kind: "wasm-bindgen", cause },
    );
  }

  const stagedWasm = resolve(stagingOutputDir, "vooya_app_bg.wasm");
  let wasmBytes: Uint8Array;
  try {
    wasmBytes = new Uint8Array(readFileSync(stagedWasm));
    // Test doubles and legacy precompiled artifacts may not contain a full WASM
    // binary. Treat those as schema-less artifacts; a real WASM binary is still
    // parsed strictly and malformed schema sections fail the build.
    const schema = isWasmBinary(wasmBytes)
      ? readVooyaSchema(wasmBytes)
      : { version: 1 as const, records: [] };
    const schemaIndex = indexVooyaSchema(schema);
    validateVooyaSchemaGroups(schemaIndex);
    const abiVersions = [VOO_ABI_VERSION];
    const runtimeModule = resolve(outputDir, "vooya_app.js");
    const wasm = resolve(outputDir, "vooya_app_bg.wasm");
    const schemaContracts = buildRustComponentContracts(schemaIndex);
    const result: BuildApplicationResult = {
      workspaceRoot: workspace.root,
      runtimeModule,
      javascript: { path: runtimeModule, code: readFileSync(resolve(stagingOutputDir, "vooya_app.js"), "utf8") },
      wasm: { path: wasm, bytes: wasmBytes },
      schema,
      css: [],
      declarations: [
        ...schemaContracts.map((contract) => ({
          componentId: contract.component.id, framework,
          code: generateRustSchemaDeclaration({ contract, framework, types: schemaIndex.types }),
        })),
        ...schemaIndex.stores.map((store) => ({
          componentId: store.id, framework,
          code: generateRustStoreDeclaration(store, framework, schemaIndex.types),
        })),
      ],
      watchedFiles: [
        ...(resolvedRust.manifestPath ? [resolvedRust.manifestPath] : []),
        resolve(runtimeCrateRoot, "src"),
        resolve(applicationRoot, configuredSourceRoot),
        ...resolveRustDependencyRoots(rust, applicationRoot),
      ],
      diagnostics,
      metadata: {
        buildMode,
        abiVersions,
        wasmBindgenTarget: "web",
      },
    };
    // Complete every fallible artifact read, CSS/declaration transform, and
    // metadata write before replacing the last successful output.
    cpSync(workspace.metadata, stagingMetadata);
    writeWorkspaceMetadata({ ...workspace, metadata: stagingMetadata }, {
      abiVersions,
      toolchain: {
        cargo: toolchain.cargo.version,
        rustc: toolchain.rustc.version,
        target: toolchain.target.triple,
        wasmBindgen: toolchain.wasmBindgen.version,
      },
    });
    const staged = [
      { staging: stagingOutputDir, destination: outputDir },
      { staging: stagingMetadata, destination: workspace.metadata },
    ];
    if (batch) batch.push(...staged);
    else commitStagedArtifacts(staged);
    return result;
  } catch (cause) {
    discardStaging(stagingOutputDir);
    discardStaging(stagingMetadata);
    if ((cause instanceof RustSnapshotSchemaError || cause instanceof RustActionResultSchemaError) && cause.source) {
      const source = cause.source;
      const mapping = diagnosticMappings.get(resolve(workspacePath, source.file)) ?? diagnosticMappings.get(resolve(source.file));
      if (mapping) {
        const SchemaError = cause instanceof RustActionResultSchemaError ? RustActionResultSchemaError : RustSnapshotSchemaError;
        throw new SchemaError(cause.storeId, cause.fieldPath, cause.reason, { ...source, file: mapping.id });
      }
    }
    throw cause;
  }
}

// Builds the empty runtime artifact shipped by @vooya/core without depending on
// the Vite package. The root is supplied by the repository build script.
export function buildCore(root = process.cwd()): BuildApplicationResult {
  syncPackagedAuthoringCrates(root);
  return buildApplication({
    applicationRoot: root,
    workspaceRoot: resolve(root, "target/vooya-package"),
    outputDir: resolve(root, "packages/core/dist"),
  });
}

/**
 * The Rust authoring crate is part of the published @vooya/core source bundle,
 * not a second npm package. Keep the checked-in crates as the source of truth
 * and materialize package-relative manifests immediately before packaging.
 */
function syncPackagedAuthoringCrates(root: string): void {
  const runtimeRoot = resolve(root, "packages/core/rust");
  const authoringRoot = resolve(runtimeRoot, "authoring");
  const macrosRoot = resolve(runtimeRoot, "vooya-macros");
  const sourceAuthoring = resolve(root, "crates/vooya");
  const sourceMacros = resolve(root, "crates/vooya-macros");

  rmSync(authoringRoot, { force: true, recursive: true });
  rmSync(macrosRoot, { force: true, recursive: true });
  mkdirSync(authoringRoot, { recursive: true });
  mkdirSync(macrosRoot, { recursive: true });
  cpSync(resolve(sourceAuthoring, "Cargo.toml"), resolve(authoringRoot, "Cargo.toml"));
  cpSync(resolve(sourceAuthoring, "src"), resolve(authoringRoot, "src"), { recursive: true });
  cpSync(resolve(sourceMacros, "Cargo.toml"), resolve(macrosRoot, "Cargo.toml"));
  cpSync(resolve(sourceMacros, "src"), resolve(macrosRoot, "src"), { recursive: true });

  const manifestPath = resolve(authoringRoot, "Cargo.toml");
  const manifest = readFileSync(manifestPath, "utf8")
    .replace("edition.workspace = true", 'edition = "2024"')
    .replace("license.workspace = true", 'license = "MIT OR Apache-2.0"')
    .replace("repository.workspace = true", 'repository = "https://github.com/vooyajs/vooya"')
    .replace('path = "../../packages/core/rust"', 'path = ".."')
    .replace(
      /\r?\n\[\[example\]\]\r?\nname = "rsx_browser"\r?\ncrate-type = \["cdylib"\]\r?\n\r?\n\[dev-dependencies\]\r?\nwasm-bindgen-test = "=0\.3\.65"\r?\n?/m,
      "\n",
    );
  writeFileSync(manifestPath, manifest);

  const macrosManifestPath = resolve(macrosRoot, "Cargo.toml");
  const macrosManifest = readFileSync(macrosManifestPath, "utf8")
    .replace("edition.workspace = true", 'edition = "2024"')
    .replace("license.workspace = true", 'license = "MIT OR Apache-2.0"')
    .replace("repository.workspace = true", 'repository = "https://github.com/vooyajs/vooya"');
  writeFileSync(macrosManifestPath, macrosManifest);
}

function isWasmBinary(bytes: Uint8Array): boolean {
  return bytes.length >= 8 && bytes[0] === 0 && bytes[1] === 0x61 && bytes[2] === 0x73 && bytes[3] === 0x6d;
}

export function generatedCargoManifest({
  applicationRoot,
  runtimeCrateRoot,
  authoringCrateRoot,
  rust = {},
}: {
  applicationRoot: string;
  runtimeCrateRoot: string;
  authoringCrateRoot?: string;
  rust?: RustBuildOptions;
}): string {
  const dependencies = generatedUserDependencies(rust.dependencies, applicationRoot);
  return `[package]
name = "vooya-app"
version = "0.0.0"
edition = "2024"

[workspace]

[lib]
crate-type = ["cdylib"]

# Keep release WASM artifacts compact. These settings apply to
# the generated application crate only; an existing user workspace remains
# under the user's control.
[profile.release]
opt-level = "s"
lto = true
codegen-units = 1
panic = "abort"

[dependencies]
vooya-core = { path = ${JSON.stringify(runtimeCrateRoot)} }
${authoringCrateRoot ? `vooya = { path = ${JSON.stringify(authoringCrateRoot)} }\n` : ""}js-sys = "=0.3.92"
wasm-bindgen = "=0.2.115"
web-sys = { version = "=0.3.92", features = [
${mergedWebSysFeatures(rust.webSysFeatures)
  .map((feature) => `  ${JSON.stringify(feature)},`)
  .join("\n")}
] }
${dependencies}
`;
}

const builtInWebSysFeatures = [
  "CustomEvent",
  "CustomEventInit",
  "Document",
  "Element",
  "Event",
  "EventTarget",
  "HtmlCollection",
  "HtmlElement",
  "HtmlInputElement",
  "Node",
  "Window",
];
const reservedDependencies = new Set(["js-sys", "vooya", "vooya-core", "wasm-bindgen", "web-sys"]);
const dependencyKeys = new Set([
  "branch",
  "defaultFeatures",
  "features",
  "git",
  "package",
  "path",
  "rev",
  "tag",
  "version",
]);

function mergedWebSysFeatures(features: string[] = []): string[] {
  for (const feature of features) {
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(feature)) {
      throw new Error(`Invalid web-sys feature ${JSON.stringify(feature)}.`);
    }
  }
  return [...new Set([...builtInWebSysFeatures, ...features])].sort();
}

function generatedUserDependencies(
  dependencies: Record<string, RustDependency> = {},
  applicationRoot: string,
): string {
  return Object.entries(dependencies)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([name, specification]) => {
      if (!/^[A-Za-z0-9_-]+$/.test(name)) {
        throw new Error(`Invalid Rust dependency name ${JSON.stringify(name)}.`);
      }
      if (reservedDependencies.has(name)) {
        throw new Error(
          `Rust dependency ${JSON.stringify(name)} is managed by Vooya and cannot be overridden.`,
        );
      }
      return `${JSON.stringify(name)} = ${generatedDependencySpecification(
        name,
        specification,
        applicationRoot,
      )}`;
    })
    .join("\n");
}

function generatedDependencySpecification(
  name: string,
  specification: RustDependency,
  root: string,
): string {
  if (typeof specification === "string") {
    if (!specification) throw new Error(`Rust dependency ${JSON.stringify(name)} must not be empty.`);
    return JSON.stringify(specification);
  }

  const unknown = Object.keys(specification).find((key) => !dependencyKeys.has(key));
  if (unknown) {
    throw new Error(
      `Rust dependency ${JSON.stringify(name)} has unsupported option ${JSON.stringify(unknown)}.`,
    );
  }
  if (!specification.version && !specification.path && !specification.git) {
    throw new Error(`Rust dependency ${JSON.stringify(name)} requires version, path, or git.`);
  }
  if (specification.path && specification.git) {
    throw new Error(`Rust dependency ${JSON.stringify(name)} cannot combine path and git.`);
  }

  const references = ["branch", "tag", "rev"].filter(
    (key) => specification[key as "branch" | "tag" | "rev"],
  );
  if (references.length > 0 && !specification.git) {
    throw new Error(
      `Rust dependency ${JSON.stringify(name)} option ${references[0]} requires git.`,
    );
  }
  if (references.length > 1) {
    throw new Error(
      `Rust dependency ${JSON.stringify(name)} can use only one of branch, tag, or rev.`,
    );
  }

  const values: string[] = [];
  for (const key of ["version", "path", "git", "branch", "tag", "rev", "package"] as const) {
    const value = specification[key];
    if (value === undefined) continue;
    if (!value) {
      throw new Error(`Rust dependency ${JSON.stringify(name)} option ${key} must be a string.`);
    }
    values.push(`${key} = ${JSON.stringify(key === "path" ? resolve(root, value) : value)}`);
  }
  if (specification.defaultFeatures !== undefined) {
    values.push(`default-features = ${specification.defaultFeatures}`);
  }
  if (specification.features !== undefined) {
    if (specification.features.some((feature) => !feature)) {
      throw new Error(
        `Rust dependency ${JSON.stringify(name)} option features must be a string array.`,
      );
    }
    values.push(
      `features = [${specification.features
        .map((feature) => JSON.stringify(feature))
        .join(", ")}]`,
    );
  }
  return `{ ${values.join(", ")} }`;
}

export function remapRustDiagnostic(
  message: CargoDiagnostic,
  mappings: Map<string, DiagnosticMapping>,
  generatedRoot = process.cwd(),
): string {
  let rendered = message.rendered ?? `${message.level ?? "error"}: ${message.message}\n`;
  for (const span of message.spans ?? []) {
    const mapping = mappings.get(resolve(generatedRoot, span.file_name)) ?? mappings.get(resolve(span.file_name));
    if (!mapping) continue;
    rendered = rendered.replaceAll(
      `${span.file_name}:${span.line_start}:${span.column_start}`,
      `${mapping.id}:${span.line_start}:${span.column_start}`,
    );
  }
  return rendered;
}

function runCargo(
  toolchain: ResolvedToolchain,
  root: string,
  args: string[],
  mappings: Map<string, DiagnosticMapping>,
  spawn: BuildSpawn,
  generatedRoot: string,
): MappedDiagnostic[] {
  const result = spawn(toolchain.cargo.path, [...args, "--message-format=json"], {
    cwd: root,
    encoding: "utf8",
    env: { ...toolchain.environment, CARGO_TERM_COLOR: "never" },
  });
  const diagnostics: MappedDiagnostic[] = [];
  if (result.stderr) process.stderr.write(result.stderr);
  for (const line of (result.stdout ?? "").split(/\r?\n/)) {
    if (!line) continue;
    try {
      const message = JSON.parse(line) as { reason?: string; message?: CargoDiagnostic };
      if (message.reason === "compiler-message" && message.message) {
        const mapped = remapRustDiagnostic(message.message, mappings, generatedRoot);
        diagnostics.push(mapped);
        process.stderr.write(mapped);
      }
    } catch {
      process.stderr.write(`${line}\n`);
    }
  }
  if (result.error) {
    const detail = result.error instanceof Error ? result.error.message : String(result.error);
    throw new VooyaUserError(
      `Could not start Cargo at ${toolchain.cargo.path}: ${detail}`,
      { kind: "cargo-start", cause: result.error },
    );
  }
  const exitCode = result.status ?? -1;
  if (exitCode !== 0) {
    throw new CargoBuildError(
      `Cargo build failed with exit code ${exitCode} using cargo ${toolchain.cargo.path} and rustc ${toolchain.rustc.path}.`,
      {
        cargoPath: toolchain.cargo.path,
        rustcPath: toolchain.rustc.path,
        exitCode,
      },
    );
  }
  return diagnostics;
}

function writeIfChanged(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  try {
    if (readFileSync(path, "utf8") === content) return;
  } catch (error) {
    if (!(error instanceof Error && "code" in error && error.code === "ENOENT")) throw error;
  }
  writeFileSync(path, content);
}

function createStagingDirectory(outputDir: string): string {
  const staging = `${outputDir}.staging-${randomUUID()}`;
  removeDirectory(staging);
  mkdirSync(staging, { recursive: true });
  return staging;
}

/** Install output and metadata only after all transforms succeed. Keep every backup
 * until the complete install succeeds so a failed second rename can roll back
 * the first one as well. This covers build failures, not process/power loss. */
function commitStagedArtifacts(entries: Array<{ staging: string; destination: string }>): void {
  const pending = entries.map((entry) => ({
    ...entry,
    backup: `${entry.destination}.previous-${randomUUID()}`,
    backedUp: false,
    installed: false,
  }));
  try {
    for (const entry of pending) {
      if (statIfExists(entry.destination)) {
        renameWithRetry(entry.destination, entry.backup);
        entry.backedUp = true;
      }
      renameWithRetry(entry.staging, entry.destination);
      entry.installed = true;
    }
  } catch (cause) {
    const failures: unknown[] = [cause];
    for (const entry of [...pending].reverse()) {
      try {
        if (entry.installed) removeDirectory(entry.destination);
        if (entry.backedUp) renameWithRetry(entry.backup, entry.destination);
      } catch (rollbackCause) {
        failures.push(new Error(`Could not restore ${entry.destination}; recovery backup: ${entry.backup}`, { cause: rollbackCause }));
      }
    }
    if (failures.length > 1) throw new AggregateError(failures, "Vooya artifact install failed and rollback was incomplete; preserved backups require recovery.");
    throw cause;
  }
  // Cleanup must not turn a successfully committed build into a reported
  // failure after the old output has been removed. Leave busy backups to clean.
  for (const entry of pending) if (entry.backedUp) discardStaging(entry.backup);
}

function discardStaging(path: string): void {
  try { removeDirectory(path); } catch (cause) {
    process.emitWarning(`Vooya could not remove temporary build output ${path}: ${String(cause)}`);
  }
}

function statIfExists(path: string): boolean {
  try { statSync(path); return true; } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw cause;
  }
}

function renameWithRetry(from: string, to: string): void {
  let lastCause: unknown;
  for (const delay of [0, 25, 50, 100, 200]) {
    if (delay) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, delay);
    try { renameSync(from, to); return; } catch (cause) {
      lastCause = cause;
      if (!["ENOTEMPTY", "EBUSY", "EPERM", "EACCES"].includes((cause as NodeJS.ErrnoException).code ?? "")) throw cause;
    }
  }
  throw lastCause;
}

function removeDirectory(path: string): void {
  try { rmSync(path, { force: true, recursive: true, maxRetries: 4, retryDelay: 50 }); } catch (cause) {
    if ((cause as NodeJS.ErrnoException).code !== "ENOENT") throw cause;
  }
}

/** Internal reference provider; callers keep using buildApplication(). */
export const rustProvider: BuildProvider<BuildApplicationOptions, BuildApplicationResult> = {
  build: buildApplication,
};
