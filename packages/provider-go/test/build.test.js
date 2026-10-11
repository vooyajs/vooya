import { test } from "node:test";
import assert from "node:assert/strict";
import { parseGoPackageList, isInside } from "../dist/build.js";
test("Go dependency metadata handles adjacent nested JSON and escaped strings", () => {
  const entries = [{ Dir: '/a/"b{c}', Module: { GoMod: "/a/go.mod" } }, { Dir: "/b", GoFiles: ["main.go"] }];
  assert.deepEqual(parseGoPackageList(entries.map((entry) => JSON.stringify(entry, null, 2)).join("\n")), entries);
  for (const invalid of ["", "[]", '{"Dir":', '{} garbage']) assert.throws(() => parseGoPackageList(invalid));
});
test("output containment uses path boundaries", () => {
  assert.equal(isInside("/tmp/model/main.go", "/tmp/model"), true);
  assert.equal(isInside("/tmp/model-other/main.go", "/tmp/model"), false);
  assert.equal(isInside("/tmp/model/../other", "/tmp/model"), false);
});
