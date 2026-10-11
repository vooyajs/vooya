// npm pack JSON is external process output and is validated at runtime.
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const expectedPackages = [
  "@vooya/compiler",
  "@vooya/core",
  "@vooya/provider-rust",
  "@vooya/provider-go",
  "@vooya/build-core",
  "@vooya/vite",
  "@vooya/vue",
  "@vooya/react",
  "@vooya/solid",
  "@vooya/svelte",
  "@vooya/preset",
  "@vooya/rspack",
  "@vooya/webpack",
];
const license = "MIT OR Apache-2.0";
const repositoryUrl = "git+https://github.com/vooyajs/vooya.git";
const mitLicense = readFileSync(new URL("../../LICENSE-MIT", import.meta.url), "utf8");
const apacheLicense = readFileSync(new URL("../../LICENSE-APACHE", import.meta.url), "utf8");

assert(mitLicense.includes("MIT License"), "repository", "LICENSE-MIT must contain the MIT license text");
assert(apacheLicense.includes("Apache License"), "repository", "LICENSE-APACHE must contain the Apache-2.0 license text");

const packDirectory = mkdtempSync(join(tmpdir(), "vooya-pack-check-"));

try {
  const packedPackages = new Map<string, PackedArchive>();
  for (const name of expectedPackages) {
    const manifest = readManifest(name);
    const packed = pack(name);
    packedPackages.set(name, packed);
    const files = new Set(packed.files.map(({ path }) => path));

    assert(files.has("package.json"), name, "archive is missing package.json");
    assert(manifest.license === license, name, `license must be ${license}`);
    assert(manifest.repository?.type === "git", name, "repository type must be git");
    assert(manifest.repository?.url === repositoryUrl, name, `repository URL must be ${repositoryUrl}`);
    assert(manifest.repository?.directory === `packages/${name.replace("@vooya/", "")}`, name, "repository directory must identify this package");
    assert(manifest.publishConfig?.access === "public", name, "publishConfig.access must be public");
    assert(files.has("LICENSE-MIT"), name, "archive is missing MIT license text");
    assert(files.has("LICENSE-APACHE"), name, "archive is missing Apache-2.0 license text");
    assert(readArchiveFile(packed.archivePath, "package/LICENSE-MIT") === mitLicense, name, "packed MIT license text must match the canonical root copy");
    assert(readArchiveFile(packed.archivePath, "package/LICENSE-APACHE") === apacheLicense, name, "packed Apache-2.0 license text must match the canonical root copy");
    for (const target of exportTargets(manifest.exports)) {
      assert(files.has(target), name, `archive is missing exported file ${target}`);
    }
    for (const [subpath, definition] of Object.entries(isRecord(manifest.exports) ? manifest.exports : {})) {
      if (!definition || !isRecord(definition) || !("import" in definition)) continue;
      assert(typeof definition.import === "string" && definition.import.endsWith(".js"), name, `${subpath} must export executable JavaScript`);
      assert(typeof definition.types === "string" && definition.types.endsWith(".d.ts"), name, `${subpath} must export TypeScript declarations`);
      assert(files.has(stripPrefix(definition.import)), name, `archive is missing JavaScript for ${subpath}`);
      assert(files.has(stripPrefix(definition.types)), name, `archive is missing declarations for ${subpath}`);
    }

    if (name === "@vooya/core") {
      assert(files.has("dist/vooya_app_bg.wasm"), name, "archive is missing runtime WASM");
      assert(files.has("dist/vooya_app.d.ts"), name, "archive is missing runtime types");
    }
    if (name === "@vooya/compiler") {
      assert(files.has("dist/index.js"), name, "archive is missing compiler JavaScript");
      assert(files.has("dist/index.d.ts"), name, "archive is missing compiler types");
    }
    if (name === "@vooya/build-core" || name === "@vooya/provider-rust") {
      assert(files.has("dist/index.js"), name, "archive is missing build JavaScript");
      assert(files.has("dist/index.d.ts"), name, "archive is missing build types");
    }
    if (name === "@vooya/provider-go") {
      for (const file of ["go/go.mod", "go/store.go", "dist/runtime.js", "dist/worker.js"]) {
        assert(files.has(file), name, `archive is missing Go provider asset ${file}`);
      }
    }
    if (name === "@vooya/build-core") {
      assert([...files].filter((file) => file.startsWith("dist/")).every((file) => ["dist/index.js", "dist/index.d.ts"].includes(file)), name, "facade archive must not retain old Rust implementation files");
    }
    if (name === "@vooya/vite") {
      for (const file of [
        "dist/index.d.ts",
        "dist/go-provider.js",
        "dist/go-provider.d.ts",
        "dist/go-doctor.js",
        "dist/go-doctor.d.ts",
        "dist/build-core.d.ts",
        "dist/voo-format.d.ts",
        "dist/runtime.d.ts",
      ]) {
        assert(files.has(file), name, `archive is missing public plugin types ${file}`);
      }
    }
    if (name === "@vooya/vue" || name === "@vooya/react" || name === "@vooya/solid" || name === "@vooya/svelte") {
      assert(files.has("dist/index.js"), name, "archive is missing adapter JavaScript");
      assert(files.has("dist/index.d.ts"), name, "archive is missing adapter types");
    }
    if (name === "@vooya/rspack") {
      for (const file of ["dist/index.js", "dist/index.d.ts", "dist/runtime.js", "dist/runtime.d.ts"]) assert(files.has(file), name, `archive is missing Rspack output ${file}`);
    }
    if (name === "@vooya/webpack") {
      for (const file of [
        "dist/index.js",
        "dist/index.d.ts",
        "dist/loader.js",
        "dist/loader.d.ts",
        "dist/runtime.js",
        "dist/runtime.d.ts",
      ]) assert(files.has(file), name, `archive is missing Webpack output ${file}`);
    }
    for (const file of files) {
      assert(!file.includes(".vooya/"), name, `archive contains application workspace state ${file}`);
      assert(!file.includes("VOOYA_COLLABORATION_LOG"), name, `archive leaks internal collaboration file ${file}`);
      assert(!file.includes("VOOYA_PRODUCT_OPERATING_PLAN"), name, `archive leaks internal planning file ${file}`);
      assert(!file.includes("/source/") && (!file.endsWith(".ts") || file.endsWith(".d.ts")), name, `archive must contain compiled JavaScript rather than TypeScript authoring source ${file}`);
    }

    console.log(`Verified ${name}@${packed.version}: ${files.size} archive files.`);
  }
  verifyTypeConsumer(packedPackages, false);
  verifyTypeConsumer(packedPackages, true);
} finally {
  rmSync(packDirectory, { force: true, recursive: true });
}

function verifyTypeConsumer(packedPackages: ReadonlyMap<string, PackedArchive>, newerTypeScript: boolean): void {
  const consumer = join(packDirectory, newerTypeScript ? "type-consumer-ts59" : "type-consumer");
  const packages = expectedPackages;
  mkdirSync(consumer, { recursive: true });
  writeFileSync(
    join(consumer, "package.json"),
    `${JSON.stringify({
      private: true,
      type: "module",
      dependencies: Object.fromEntries(
        packages.map((name) => {
          const packed = packedPackages.get(name);
          assert(packed, name, "missing packed archive for type consumer");
          return [name, `file:${packed.archivePath}`];
        }),
      ),
      devDependencies: {
        typescript: newerTypeScript ? "5.9.3" : "~5.5.4",
        "@types/node": "22.12.0",
        vite: newerTypeScript ? "8.3.1" : "^7.0.0",
        "solid-js": "^1.9.9",
        svelte: "^5.56.10",
      },
    }, null, 2)}\n`,
  );
  writeFileSync(
    join(consumer, "tsconfig.json"),
    `${JSON.stringify({
      compilerOptions: {
        target: "ES2022",
        module: "NodeNext",
        moduleResolution: "NodeNext",
        strict: true,
        noEmit: true,
        skipLibCheck: false,
      },
      include: ["consumer.ts"],
    }, null, 2)}\n`,
  );
  writeFileSync(
    join(consumer, "consumer.ts"),
    `import { parseVooComponent } from "@vooya/compiler";
import type { SourceComponent } from "@vooya/compiler";
import { vooya } from "@vooya/vite";
import {
  buildApplication,
  cleanVooyaWorkspace,
  resolveVooyaWorkspace,
  writeVooDeclarations,
} from "@vooya/build-core";
import { buildApplication as buildRustApplication } from "@vooya/provider-rust";
import type { BuildApplicationOptions as RustOptions, BuildApplicationResult as RustResult } from "@vooya/provider-rust";
import type { BuildApplicationOptions as LegacyOptions, BuildApplicationResult as LegacyResult } from "@vooya/build-core";
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
type Assert<T extends true> = T;
type OptionsIdentity = Assert<Equal<RustOptions, LegacyOptions>>;
type ResultIdentity = Assert<Equal<RustResult, LegacyResult>>;
// The facade must preserve the entire function signature, not merely exports.
type FunctionIdentity = Assert<Equal<typeof buildRustApplication, typeof buildApplication>>;
const directBuilder: typeof buildApplication = buildRustApplication;
void directBuilder;
import { buildPrecompiledVueArtifact } from "@vooya/vite/build";
import { formatVooComponent } from "@vooya/vite/format";
import { assertVooAbiVersion, initializeWasm } from "@vooya/vite/runtime";
import { vooyaRsbuild, vooyaRspack } from "@vooya/rspack";
import { vooyaWebpack } from "@vooya/webpack";
import { defineVooyaStore as defineSolidVooyaStore } from "@vooya/solid";
import { defineVooyaStore as defineSvelteVooyaStore } from "@vooya/svelte";
import { prepareToolchain } from "@vooya/preset";

void parseVooComponent;
void vooya;
void vooya({ framework: "svelte" });
void vooya({ framework: "react", go: { moduleRoot: "model", contractPath: "store.json" } });
void vooya({ framework: "solid", go: { moduleRoot: "model", contractPath: "store.json" } });
void vooya({ framework: "svelte", go: { moduleRoot: "model", contractPath: "store.json" } });
void vooya({ framework: "vue", rust: {}, go: { moduleRoot: "model", contractPath: "store.json" }, workspace: { root: ".generated" } });
// @ts-expect-error framework is shared, not configured per provider.
void vooya({ go: { moduleRoot: "model", contractPath: "store.json", framework: "react" } });
// @ts-expect-error unknown framework adapters must fail at the public type boundary.
void vooya({ framework: "angular" });
const component: SourceComponent = {
  format: "source", id: "/consumer/Counter.voo", name: "Counter", props: [], events: [],
  rust: { content: "", startLine: 1 },
};
function verifyBuildCoreContract() {
  const result = buildApplication({
    applicationRoot: "/consumer", components: [component], rust: { webSysFeatures: ["Node"] },
    workspaceRoot: "/consumer/.vooya", workspacePath: "/consumer/.vooya/build", outputDir: "/consumer/.vooya/wasm",
    buildMode: "production", framework: "vue",
  });
  const wasm: Uint8Array = result.wasm.bytes;
  const css: string = result.css[0]?.code ?? "";
  const declaration: string = result.declarations[0]?.code ?? "";
  const diagnostic: string = result.diagnostics[0] ?? "";
  return [wasm, css, declaration, diagnostic];
}
void verifyBuildCoreContract;
void cleanVooyaWorkspace;
void resolveVooyaWorkspace;
void writeVooDeclarations;
void buildPrecompiledVueArtifact;
void formatVooComponent;
void assertVooAbiVersion;
void initializeWasm;
void vooyaRsbuild;
void vooyaRspack;
void vooyaWebpack;
void defineSolidVooyaStore;
void defineSvelteVooyaStore;
async function verifyManagedToolchainContract() {
  const result = await prepareToolchain();
  const cargo: string = result.cargoPath;
  const root: string = result.cacheRoot;
  return [cargo, root, result.environment];
}
void verifyManagedToolchainContract;
`,
  );

  writeFileSync(join(consumer, "provider-entry.mjs"), `
import assert from "node:assert/strict";
import * as provider from "@vooya/provider-rust";
import * as legacy from "@vooya/build-core";
assert.equal(typeof provider.buildApplication, "function");
assert.deepEqual(Object.keys(legacy).sort(), Object.keys(provider).sort());
for (const name of Object.keys(provider)) assert.equal(legacy[name], provider[name], name);
`);
  const npm = process.platform === "win32" ? "npm.cmd" : "npm";
  const install = spawnSync(npm, ["install", "--ignore-scripts", "--no-audit", "--no-fund", "--package-lock=false"], {
    cwd: consumer,
    encoding: "utf8",
  });
  if (install.status !== 0) {
    throw new Error(`packed type consumer install failed:\n${install.stderr || install.stdout}`);
  }
  const entry = spawnSync(process.execPath, ["provider-entry.mjs"], { cwd: consumer, encoding: "utf8" });
  if (entry.status !== 0) throw new Error(`packed provider/facade entry failed:\n${entry.stderr || entry.stdout}`);
  const tsc = join(consumer, "node_modules", ".bin", process.platform === "win32" ? "tsc.cmd" : "tsc");
  const typecheck = spawnSync(tsc, ["--project", "tsconfig.json"], { cwd: consumer, encoding: "utf8" });
  if (typecheck.status !== 0) {
    throw new Error(`packed type consumer failed:\n${typecheck.stderr || typecheck.stdout}`);
  }
  console.log(`Verified packed package declarations in a clean TypeScript ${newerTypeScript ? "5.9" : "5.5"} consumer.`);
}

function readManifest(name: string) {
  const directory = name.replace("@vooya/", "");
  const value: unknown = JSON.parse(readFileSync(join(root, "packages", directory, "package.json"), "utf8"));
  assert(isRecord(value), name, "package manifest must be an object");
  return {
    license: value.license,
    repository: isRecord(value.repository) ? value.repository : undefined,
    publishConfig: isRecord(value.publishConfig) ? value.publishConfig : undefined,
    exports: value.exports,
  };
}

function pack(name: string): PackedArchive {
  const result = spawnSync("npm", ["pack", "--json", "--pack-destination", packDirectory, "--workspace", name], {
    cwd: root,
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`${name}: npm pack --dry-run failed:\n${result.stderr || result.stdout}`);
  }
  const archives: unknown = JSON.parse(result.stdout);
  assert(Array.isArray(archives) && archives.length === 1, name, "expected one archive in npm pack JSON");
  const archive: unknown = archives[0];
  assert(isRecord(archive) && typeof archive.filename === "string" && typeof archive.version === "string" && Array.isArray(archive.files), name, "invalid npm pack archive metadata");
  const files = archive.files.map((file: unknown) => {
    assert(isRecord(file) && typeof file.path === "string", name, "invalid npm pack file entry");
    return { path: file.path };
  });
  return { version: archive.version, files, archivePath: join(packDirectory, archive.filename) };
}

function readArchiveFile(archivePath: string, path: string): string {
  const result = spawnSync("tar", ["-xOf", archivePath, path], { encoding: "utf8" });
  if (result.status !== 0) {
    throw new Error(`could not read ${path} from ${archivePath}:\n${result.stderr || result.stdout}`);
  }
  return result.stdout;
}

function exportTargets(value: unknown): string[] {
  if (typeof value === "string") return [stripPrefix(value)];
  if (!value || typeof value !== "object") return [];
  return [...new Set(Object.values(value).flatMap(exportTargets))];
}

function stripPrefix(path: string): string {
  return path.replace(/^\.\//, "");
}

function assert(condition: unknown, name: string, message: string): asserts condition {
  if (!condition) throw new Error(`${name}: ${message}`);
}

interface PackedArchive {
  version: string;
  files: { path: string }[];
  archivePath: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}
