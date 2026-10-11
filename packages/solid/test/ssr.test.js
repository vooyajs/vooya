import { execFileSync } from "node:child_process";
import test from "node:test";

test("server rendering never starts a Store factory", () => {
  execFileSync(process.execPath, ["--input-type=module", "-e", `
    import assert from "node:assert/strict";
    import { createRoot } from "solid-js";
    import { defineVooyaStore } from "./dist/index.js";
    let created = 0;
    const useStore = defineVooyaStore({ name: "Server", actions: [], create() { created++; throw new Error("server factory"); } });
    createRoot(() => assert.equal(useStore().state(), undefined));
    await Promise.resolve();
    assert.equal(created, 0);
  `], { cwd: new URL("..", import.meta.url), stdio: "pipe" });
});
