import { execFile } from "node:child_process";
import { relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { defineConfig, type Plugin } from "vite";

const root = fileURLToPath(new URL(".", import.meta.url));
const exec = promisify(execFile);
const inputs = {
  native: ["counter.c", "counter.cpp", "counter.zig", "build.mjs"],
  go: ["main.go", "go.mod", "artifact.d.mts", "build.mjs"],
  tinygo: ["counter.go", "build.mjs"],
};
type Provider = keyof typeof inputs;

async function buildProvider(provider: Provider) {
  await exec(process.execPath, [resolve(root, provider, "build.mjs")]);
}

function sourceStores(): Plugin {
  // Serialize compiler runs so a second edit can repair an in-flight failed build.
  let queued = Promise.resolve();
  return {
    name: "example-source-stores",
    async buildStart() {
      for (const provider of Object.keys(inputs) as Provider[]) {
        for (const input of inputs[provider]) this.addWatchFile(resolve(root, provider, input));
        await buildProvider(provider);
      }
    },
    async handleHotUpdate({ file, server }) {
      const input = relative(root, file);
      const provider = (Object.keys(inputs) as Provider[]).find(name =>
        inputs[name].some(source => input === name + sep + source));
      if (!provider) return;
      const rebuild = queued.then(() => buildProvider(provider));
      queued = rebuild.catch(() => {});
      await rebuild;
      server.moduleGraph.invalidateAll();
      server.ws.send({ type: "full-reload" });
      return [];
    },
  };
}

export default defineConfig({
  plugins: [sourceStores()],
  server: { watch: { ignored: ["**/generated/**"] } },
});
