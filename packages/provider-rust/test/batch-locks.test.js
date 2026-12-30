import assert from "node:assert/strict";
import fs from "node:fs";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { resolve, sep } from "node:path";
import test from "node:test";
import { buildApplicationBatch } from "../dist/rust-provider.js";

const toolchain = {
  environment: {},
  cargo: { path: "/selected/cargo", version: "cargo 1.94.0" },
  rustc: { path: "/selected/rustc", version: "rustc 1.94.0", verboseVersion: "rustc 1.94.0", sysroot: "/selected" },
  target: { triple: "wasm32-unknown-unknown", libdir: "/selected/wasm" },
  wasmBindgen: { path: "/selected/wasm-bindgen", version: "0.2.115" },
};

test("a batch releases every lock when one release is refused", () => {
  const root = fs.mkdtempSync(resolve(tmpdir(), "vooya-batch-locks-"));
  const lockB = resolve(root, "b", ".build.lock");
  const originalUnlink = fs.unlinkSync;
  fs.unlinkSync = (path) => {
    const target = String(path);
    if (target === lockB || target.startsWith(lockB + sep)) {
      throw Object.assign(new Error("refused"), { code: "EPERM" });
    }
    return originalUnlink(path);
  };
  syncBuiltinESMExports();
  try {
    const refuse = () => { throw new Error("no build"); };
    const option = id => ({
      applicationRoot: root,
      workspaceRoot: resolve(root, id),
      toolchain,
      spawn: refuse,
      exec: refuse,
    });
    assert.throws(() => buildApplicationBatch([option("a"), option("b")]), { code: "EPERM" });
    assert.equal(fs.existsSync(resolve(root, "a", ".build.lock")), false, "the lock of a is still held");
  } finally {
    fs.unlinkSync = originalUnlink;
    syncBuiltinESMExports();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
