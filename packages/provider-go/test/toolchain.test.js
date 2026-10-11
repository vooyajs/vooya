import assert from "node:assert/strict";
import test from "node:test";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { resolveGoToolchain } from "../dist/toolchain.js";

test("uses the selected local Go compiler and its matching support script", async () => {
  const root = await mkdtemp(resolve(tmpdir(), "vooya-go-toolchain-"));
  try {
    for (const location of ["lib/wasm", "misc/wasm"]) {
      const directory = resolve(root, location);
      await mkdir(directory, { recursive: true });
      await writeFile(resolve(directory, "wasm_exec.js"), "runtime");
      const compiler = resolve(root, "bin/go");
      const resolved = await resolveGoToolchain({ cwd: root, goPath: compiler, run: async (path, args, options) => {
        assert.equal(path, compiler);
        assert.deepEqual(args, ["env", "-json", "GOROOT", "GOVERSION", "GOWORK"]);
        assert.equal(options.cwd, root);
        assert.equal(options.env.GOTOOLCHAIN, "local");
        assert.equal(options.env.GOOS, "js");
        assert.equal(options.env.GOARCH, "wasm");
        assert.equal(options.env.CGO_ENABLED, "0");
        return JSON.stringify({ GOROOT: root, GOVERSION: "go1.25.7", GOWORK: "off" });
      } });
      assert.equal(resolved.supportScript, resolve(directory, "wasm_exec.js"));
      assert.equal(resolved.version, "go1.25.7");
      await rm(directory, { recursive: true });
    }
    for (const environment of [{}, { GOROOT: root, GOVERSION: "go1.22.9" }, { GOROOT: root, GOVERSION: "go1.25.7" }]) {
      await assert.rejects(resolveGoToolchain({ cwd: root, run: async () => JSON.stringify(environment) }), /invalid toolchain|1.23 or newer|missing wasm_exec/);
    }
  } finally { await rm(root, { recursive: true, force: true }); }
});
