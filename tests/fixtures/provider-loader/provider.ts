import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import type { Plugin } from "vite";

// A test-only subset of #110. Input comes from a trusted local provider.
type Asset = { path: string; required: true } & (
  | { kind: "javascript"; loadAs: "module" }
  | { kind: "wasm" | "data"; loadAs: "bytes" }
);

interface Release {
  formatVersion: 1;
  provider: string;
  loader: string;
  assets: Asset[];
  watchFiles: string[];
}

const runtime = "virtual:lab-runtime";

export function prebuilt(release: Release): Plugin {
  const { assets, loader, provider, formatVersion, watchFiles } = release;
  if (formatVersion !== 1 || !provider.trim()) throw new Error("Unsupported release");
  if (new Set(assets.map(asset => asset.path)).size !== assets.length) throw new Error("Duplicate asset");
  if (!assets.some(asset => asset.path === loader && asset.kind === "javascript")) {
    throw new Error("Missing JavaScript loader");
  }
  if (!assets.some(asset => asset.kind === "wasm")) throw new Error("Missing Wasm");
  for (const asset of assets) {
    const loadAs = asset.kind === "javascript" ? "module" : "bytes";
    if (!asset.required || asset.loadAs !== loadAs) throw new Error("Unsupported role: " + asset.path);
  }
  const files = new Set([...assets.map(asset => asset.path), ...watchFiles]);
  for (const file of files) {
    if (!/^[\w-][\w.-]*$/.test(file) || file === "__proto__") throw new Error("Invalid release file: " + file);
  }

  async function prepare(root: string, mode: string) {
    const contents = new Map(await Promise.all([...files].sort().map(async file =>
      [file, await readFile(resolve(root, file))] as const,
    )));
    const inputs = [...contents].map(([file, bytes]) => [file, createHash("sha256").update(bytes).digest("hex")]);
    const key = JSON.stringify([formatVersion, provider, loader, mode, assets, inputs]);
    return { contents, revision: createHash("sha256").update(key).digest("hex") };
  }

  type Snapshot = { revision: string; ticket: number; code: string; files: Map<string, Buffer> };
  let current: Snapshot | undefined;
  let previous: Snapshot | undefined;
  let sequence = 0;
  let root: string;
  let mode: string;
  let base: string;
  let development: boolean;
  return {
    name: "test-provider-loader",
    configResolved(config) {
      root = resolve(config.root, "release");
      mode = config.mode;
      development = config.command === "serve";
      base = config.base;
    },
    configureServer(server) {
      // A page may initialize its runtime after the next save.
      // Serve only the latest two prepared revisions, never mutable disk paths.
      server.middlewares.use((request, response, next) => {
        const path = (request.url ?? "").split("?")[0];
        if (!path.startsWith(base + "__prebuilt/")) return next();
        const bytes = current?.files.get(path) ?? previous?.files.get(path);
        if (!bytes) return response.writeHead(404).end();
        response.setHeader("Content-Type", path.endsWith(".wasm") ? "application/wasm" : "application/octet-stream");
        response.setHeader("Content-Length", bytes.length);
        response.end(bytes);
      });
    },
    resolveId(id) {
      if (id === runtime) return "\0" + runtime;
    },
    async load(id) {
      if (id !== "\0" + runtime) return;
      for (const file of files) this.addWatchFile(resolve(root, file));
      const ticket = ++sequence;
      const { contents, revision } = await prepare(root, mode);
      // An earlier read can finish after a newer version has been published.
      if (current && ticket < current.ticket) return current.code;


      // Keep relative imports and named bindings in Vite's normal ESM graph.
      // Both paths deliver exactly the binary buffers used for the revision.
      const entry = JSON.stringify("/release/" + loader);
      const lines = ["import start from " + entry, "export * from " + entry];
      const links: string[] = [];
      const binary = new Map<string, Buffer>();
      for (const asset of assets) {
        if (asset.loadAs !== "bytes") continue;
        const bytes = contents.get(asset.path);
        if (!bytes) throw new Error("Missing asset " + asset.path);
        let expression;
        if (development) {
          const path = base + "__prebuilt/" + revision + "/" + asset.path;
          binary.set(path, bytes);
          expression = JSON.stringify(path);
        } else {
          const ref = this.emitFile({ type: "asset", name: asset.path, source: bytes });
          expression = "import.meta.ROLLUP_FILE_URL_" + ref;
        }
        links.push(JSON.stringify(asset.path) + ": " + expression);
      }
      lines.push("export const revision = " + JSON.stringify(revision));
      lines.push("export default function init() { return start({ " + links.join(", ") + " }); }");
      const code = lines.join(";\n");
      if (development) {
        if (revision !== current?.revision) previous = current;
        current = { revision, ticket, code, files: binary };
      }
      return code;
    },
  };
}
