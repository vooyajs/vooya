import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, extname, join } from "node:path";
import { promisify } from "node:util";
import { isFileServingAllowed, type Plugin, type ResolvedConfig, type ViteDevServer } from "vite";

const exec = promisify(execFile);
const query = "?vooya-wasm";
const extensions = new Set([".c", ".cpp", ".zig"]);

async function compile(zig: string, file: string, cwd: string): Promise<Buffer> {
  const { stdout } = await exec(zig, ["version"], { cwd });
  if (stdout.trim() !== "0.15.2") throw new Error(`Expected Zig 0.15.2, found ${stdout.trim()}`);
  const temporary = await mkdtemp(join(tmpdir(), "vooya-freestanding-"));
  try {
    const output = join(temporary, "module.wasm");
    const extension = extname(file);
    const args = extension === ".zig"
      ? ["build-exe", file, "-target", "wasm32-freestanding", "-O", "ReleaseSmall",
        "-fno-entry", "-rdynamic", "-femit-bin=" + output]
      : [extension === ".c" ? "cc" : "c++", "-target", "wasm32-freestanding", "-Oz",
        "-fvisibility=default", "-nostdlib", "-Wl,--no-entry", "-Wl,--export-dynamic", "-Wl,--strip-all", file, "-o", output];
    await exec(zig, args, { cwd, maxBuffer: 4 * 1024 * 1024 });
    return await readFile(output);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

export interface FreestandingWasmOptions {
  /** Path to the Zig 0.15.2 executable. Defaults to ZIG or the zig on PATH. */
  zig?: string;
}

export function freestandingWasm(options: FreestandingWasmOptions = {}): Plugin {
  const zig = options.zig ?? process.env.ZIG ?? "zig";
  let config: ResolvedConfig;
  let dev: ViteDevServer | undefined;
  const assets = new Map<string, Buffer>();
  // Loads of the same revision share one compiler process. Replacing the entry
  // invalidates both its bytes and any diagnostics still in flight.
  type Revision = { build?: Promise<Buffer>; url?: string };
  const sources = new Map<string, Revision>();
  return {
    name: "vooya-labs-freestanding-wasm",
    enforce: "pre",
    configResolved(resolved) {
      config = resolved;
    },
    configureServer(server) {
      dev = server;
      const prefix = config.base + "@vooya-freestanding/";
      server.middlewares.use((request, response, next) => {
        const url = request.url?.split("?")[0];
        if (!url?.startsWith(prefix)) return next();
        const bytes = assets.get(url);
        if (!bytes) { response.writeHead(404).end(); return; }
        response.writeHead(200, { "Content-Type": "application/wasm", "Content-Length": bytes.length });
        response.end(bytes);
      });
    },
    async resolveId(specifier, importer, resolveOptions) {
      if (!specifier.endsWith(query)) return null;
      const source = specifier.slice(0, -query.length);
      if (!extensions.has(extname(source))) this.error(`Expected a .c, .cpp or .zig source in ${specifier}`);
      const resolved = await this.resolve(source, importer, { ...resolveOptions, skipSelf: true });
      if (!resolved || resolved.external) this.error(`Cannot resolve freestanding WASM source ${source}`);
      return resolved.id + query;
    },
    async load(id) {
      if (!id.endsWith(query)) return null;
      const file = id.slice(0, -query.length);
      if (dev && !isFileServingAllowed(file, dev)) this.error(`WASM source is outside Vite's allowed files: ${file}`);
      this.addWatchFile(file);
      if (!dev) {
        const bytes = await compile(zig, file, config.root);
        const reference = this.emitFile({ type: "asset", name: basename(file, extname(file)) + ".wasm", source: bytes });
        return `export default import.meta.ROLLUP_FILE_URL_${reference};`;
      }

      // Vite can request the module again while a previous compile is pending.
      // Join the newest revision on both success and failure: a stale error sent
      // after a successful reload would leave its overlay over the repaired app.
      if (!sources.has(file)) sources.set(file, {});
      for (;;) {
        const revision = sources.get(file)!;
        const build = revision.build ??= compile(zig, file, config.root);
        let bytes: Buffer;
        try {
          bytes = await build;
        } catch (cause) {
          if (sources.get(file) !== revision) continue;
          if (revision.build === build) revision.build = undefined;
          throw cause;
        }
        if (sources.get(file) !== revision) continue;
        if (!revision.url) {
          const digest = createHash("sha256").update(file).update("\0").update(bytes).digest("hex");
          revision.url = config.base + "@vooya-freestanding/" + digest + ".wasm";
          assets.set(revision.url, bytes);
        }
        return `export default ${JSON.stringify(revision.url)};`;
      }
    },
    handleHotUpdate({ file, server, modules }) {
      const previous = sources.get(file);
      if (!previous) return;
      if (previous.url) assets.delete(previous.url);
      sources.set(file, {});
      for (const module of modules) server.moduleGraph.invalidateModule(module);
      server.ws.send({ type: "full-reload" });
      return [];
    },
  };
}
