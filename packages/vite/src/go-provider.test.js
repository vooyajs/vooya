import assert from "node:assert/strict";
import test from "node:test";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { vooya } from "../dist/index.js";

const go = { moduleRoot: "model", contractPath: "store.json" };
test("the common entry selects only requested providers and preserves Rust defaults", () => {
  assert.equal(vooya().name, "vooya");
  assert.equal(vooya({ rust: {} }).name, "vooya");
  assert.equal(vooya({ go }).name, "vooya-go");
  assert.deepEqual(vooya({ rust: {}, go }).map((plugin) => plugin.name), ["vooya", "vooya-go"]);
});
test("Go rejects unsupported host adapters before starting a build", () => {
  for (const framework of ["octane"]) {
    assert.throws(() => vooya({ framework, go }), /Go Store provider supports Vue, React, Solid and Svelte/);
    assert.throws(() => vooya({ framework, rust: {}, go }), /Go Store provider supports Vue, React, Solid and Svelte/);
  }
});

function fixture() {
  const root = mkdtempSync(resolve(tmpdir(), "vooya-go-workspace-"));
  writeFileSync(resolve(root, "store.json"), JSON.stringify({
    schemaVersion: 1, name: "Counter", snapshot: { value: "i32" }, actions: {},
  }));
  return root;
}
function goPlugin(options) {
  const plugins = vooya(options);
  return Array.isArray(plugins) ? plugins.find((plugin) => plugin.name === "vooya-go") : plugins;
}

test("rejects Go outputs outside their namespace before either provider compiles", async () => {
  const root = fixture();
  try {
    mkdirSync(resolve(root, ".vooya/wasm"), { recursive: true });
    const protectedFile = resolve(root, ".vooya/wasm/vooya_app_bg.wasm");
    writeFileSync(protectedFile, "existing Rust output");
    for (const rust of [undefined, {}]) {
      for (const outputDir of [".", ".vooya", ".vooya/go", ".vooya/wasm", ".vooya/wasm/nested",
        ".vooya/types", ".vooya/cache", ".vooya/build", ".vooya/go/../wasm", "outside",
        resolve(root, ".vooya/wasm")]) {
        const plugin = goPlugin({ rust, go: { ...go, outputDir } });
        await assert.rejects(plugin.configResolved({ root, command: "build" }), /dedicated subdirectory/);
      }
    }
    assert.equal(readFileSync(protectedFile, "utf8"), "existing Rust output");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("accepts default and nested Go output within a custom shared workspace", async () => {
  const root = fixture();
  try {
    for (const outputDir of [undefined, ".generated/go/vue", resolve(root, ".generated/go/nested/vue")]) {
      const plugin = goPlugin({ rust: {}, workspace: { root: ".generated" }, go: { ...go, outputDir } });
      await plugin.configResolved({ root, command: "build" });
    }
    const oldWorkspace = goPlugin({ workspace: { root: ".generated" }, go: { ...go, outputDir: ".vooya/go/vue" } });
    await assert.rejects(oldWorkspace.configResolved({ root, command: "build" }), /dedicated subdirectory/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("rejects output symlinks during config and after config changes on disk", async () => {
  const root = fixture();
  try {
    mkdirSync(resolve(root, ".vooya/wasm"), { recursive: true });
    const protectedFile = resolve(root, ".vooya/wasm/keep.txt");
    writeFileSync(protectedFile, "keep");
    symlinkSync(resolve(root, ".vooya/wasm"), resolve(root, ".vooya/go"), "junction");
    const plugin = goPlugin({ go });
    await assert.rejects(plugin.configResolved({ root, command: "build" }), /symbolic links/);
    rmSync(resolve(root, ".vooya/go"));
    await plugin.configResolved({ root, command: "build" });
    mkdirSync(resolve(root, ".vooya/go"));
    symlinkSync(resolve(root, ".vooya/wasm"), resolve(root, ".vooya/go/Counter"), "junction");
    await assert.rejects(plugin.buildStart(), /symbolic links/);
    assert.equal(readFileSync(protectedFile, "utf8"), "keep");
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("the clean CLI removes Go-only and mixed output and preserves unrelated files", () => {
  const root = fixture();
  try {
    for (const workspace of [".vooya", ".generated"]) {
      const output = resolve(root, workspace, "go/nested/Counter");
      mkdirSync(output, { recursive: true });
      writeFileSync(resolve(output, "program.wasm"), "Go artifact");
      if (workspace === ".generated") {
        mkdirSync(resolve(root, workspace, "wasm"));
        writeFileSync(resolve(root, workspace, "wasm/rust.wasm"), "Rust artifact");
      }
      const keep = resolve(root, workspace, "keep.txt");
      writeFileSync(keep, "unrelated");
      execFileSync(process.execPath, [resolve(import.meta.dirname, "../bin/vooya.mjs"), "clean",
        ...(workspace === ".vooya" ? [] : ["--workspace-root", workspace])], { cwd: root });
      assert.equal(existsSync(resolve(root, workspace, "go")), false);
      assert.equal(existsSync(resolve(root, workspace, "wasm")), false);
      assert.equal(readFileSync(keep, "utf8"), "unrelated");
      assert.ok(existsSync(resolve(root, "store.json")));
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
});
