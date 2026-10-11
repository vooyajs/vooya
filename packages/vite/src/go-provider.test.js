import assert from "node:assert/strict";
import test from "node:test";
import { vooya } from "../dist/index.js";

const go = { moduleRoot: "model", contractPath: "store.json" };
test("the common entry selects only requested providers and preserves Rust defaults", () => {
  assert.equal(vooya().name, "vooya");
  assert.equal(vooya({ rust: {} }).name, "vooya");
  assert.equal(vooya({ go }).name, "vooya-go");
  assert.deepEqual(vooya({ rust: {}, go }).map((plugin) => plugin.name), ["vooya", "vooya-go"]);
});
test("Go rejects unsupported host adapters before starting a build", () => {
  for (const framework of ["solid", "svelte", "octane"]) {
    assert.throws(() => vooya({ framework, go }), /Go Store provider supports Vue and React/);
    assert.throws(() => vooya({ framework, rust: {}, go }), /Go Store provider supports Vue and React/);
  }
});
