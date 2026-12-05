import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import test from "node:test";
import { tmpdir } from "node:os";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";

import {
  createRustBuildProgress,
  generateRustComponentModule,
  generateRustSolidModule,
  generateRustSolidStoreModule,
  generateRustSvelteModule,
  generateRustSvelteStoreModule,
  generateRustStoreModule,
  generateRustVueModule,
  generateRustVueStoreModule,
  loadWasmFromDiskInNode,
  vooya,
} from "../dist/index.js";
import { indexRustRecordsByFile, isVooyaSourceChange, unresolvedRustImportMessage } from "../dist/module-resolution.js";

test("reports stable Rust/WASM build stages with their elapsed duration", () => {
  const messages = [];
  let time = 100;
  const progress = createRustBuildProgress({ info(message) { messages.push(message); } }, () => time);

  progress.complete();
  progress.start();
  time = 142.4;
  progress.complete();
  progress.start();
  time = 200;
  progress.fail();

  assert.deepEqual(messages, [
    "Vooya: building Rust/WASM source…",
    "Vooya: Rust/WASM build complete in 42ms.",
    "Vooya: building Rust/WASM source…",
    "Vooya: Rust/WASM build failed after 58ms.",
  ]);
});

test("resolves Rust-file imports with Vite query parameters", () => {
  const plugin = vooya();
  const importer = "/consumer/src/App.vue?vue&type=script";
  const resolved = plugin.resolveId.call({ resolve(source, from, options) {
    assert.equal(source, "./Counter.rs?import");
    assert.equal(from, importer);
    assert.equal(options.skipSelf, true);
    return "/consumer/src/Counter.rs?import";
  } }, "./Counter.rs?import", importer);
  assert.equal(resolved, "/consumer/src/Counter.rs?import");
});

test("explains unsupported nested Rust-file imports", () => {
  assert.match(
    unresolvedRustImportMessage("/consumer/src/components/Counter.rs", "/consumer"),
    /nested Rust file.*conventional mod\.rs chain.*src\/\*\.rs.*rust\.entry/s,
  );
});

test("ignores generated Rust copies when frameworks watch dot directories", () => {
  assert.equal(isVooyaSourceChange("/consumer/.vooya/build/src/rust/src/Counter.rs", "/consumer/.vooya"), false);
  assert.equal(isVooyaSourceChange("/consumer/src/Counter.rs", "/consumer/.vooya"), true);
});

test("generates a Vue virtual module for a Rust-file component contract", () => {
  const output = generateRustVueModule({
    component: { version: 1, kind: "component", id: "cart::Cart", name: "Cart", group: "src/Cart.rs", params: [] },
    props: { version: 1, kind: "props", id: "cart::Props", name: "Props", group: "src/Cart.rs", fields: [{ name: "count", type: "u32" }] },
    events: { version: 1, kind: "events", id: "cart::Events", name: "Events", group: "src/Cart.rs", methods: [] },
  });
  assert.match(output, /voo_cart_mount/);
  assert.match(output, /voo_cart_update_props/);
  assert.match(output, /currentProps/);
  assert.match(output, /defineVooyaComponent/);
});

test("generates scoped Rust-file style imports from schema metadata", () => {
  const output = generateRustVueModule({
    component: {
      version: 1,
      kind: "component",
      id: "cart::Cart",
      name: "Cart",
      group: "/consumer/src/Cart.rs",
      params: [],
      styles: [{ path: "./Cart.css", scoped: true }],
    },
    props: undefined,
    events: undefined,
  });
  assert.match(output, /virtual:vooya-rust-style:/);
  assert.match(output, /scopeId/);
});

test("loads and scopes Rust-file CSS through the bundler hook", () => {
  const root = mkdtempSync(resolve(tmpdir(), "vooya-rust-style-"));
  const componentId = resolve(root, "Counter.rs");
  writeFileSync(resolve(root, "Counter.css"), ".counter { color: red; }");
  try {
    const plugin = vooya();
    const source = `virtual:vooya-rust-style:${Buffer.from(JSON.stringify({
      componentId,
      name: "Counter",
      styles: [{ path: "./Counter.css", scoped: true }],
    })).toString("base64url")}.css`;
    const resolved = plugin.resolveId(source);
    assert.doesNotMatch(resolved, /[\0{}"']/);
    const watched = [];
    const css = plugin.load.call({ addWatchFile(path) { watched.push(path); } }, resolved);
    assert.deepEqual(watched, [resolve(root, "Counter.css")]);
    assert.match(css, /data-voo-scope/);
    assert.match(css, /color: red/);
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});

test("generates a Vue virtual module for an instance-scoped Rust store", () => {
  const output = generateRustVueStoreModule({
    version: 1,
    kind: "store",
    id: "cart::Cart",
    name: "Cart",
    group: "src/Cart.rs",
    snapshot: "CartSnapshot",
    actions: [{ name: "add", params: [{ name: "quantity", type: "u32" }] }],
  });
  assert.match(output, /voo_cart_store_create/);
  assert.match(output, /voo_cart_store_snapshot/);
  assert.match(output, /voo_cart_store_add/);
  assert.match(output, /createCartStore/);
  assert.match(output, /subscribe\(listener\)/);
  assert.match(output, /from "@vooya\/vue"/);
  assert.match(output, /import \{ defineVooyaStore \} from "@vooya\/vue"/);
  assert.match(output, /const storeBridge = \{/);
  assert.match(output, /create: createCartStore/);
  assert.match(output, /actions: \["add"\]/);
  assert.match(output, /export const useCart = defineVooyaStore\(storeBridge\)/);
});

test("generates React virtual modules from the same Rust contracts", () => {
  const component = generateRustComponentModule({
    component: { version: 1, kind: "component", id: "cart::Cart", name: "Cart", group: "src/Cart.rs", params: [] },
    props: { version: 1, kind: "props", id: "cart::Props", name: "Props", group: "src/Cart.rs", fields: [{ name: "count", type: "u32" }] },
    events: { version: 1, kind: "events", id: "cart::Events", name: "Events", group: "src/Cart.rs", methods: [] },
  }, "react");
  assert.match(component, /from "@vooya\/react"/);
  assert.doesNotMatch(component, /currently supports only/);
  assert.match(component, /updateProps\(values\)/);

  const store = generateRustStoreModule({
    version: 1,
    kind: "store",
    id: "cart::Cart",
    name: "Cart",
    group: "src/Cart.rs",
    snapshot: "CartSnapshot",
    actions: [{ name: "add", params: [{ name: "quantity", type: "u32" }] }],
  }, "react");
  assert.match(store, /from "@vooya\/react"/);
  assert.match(store, /defineVooyaStore/);
  assert.match(store, /export const useCart = defineVooyaStore\(storeBridge\)/);
  assert.match(store, /createCartStore/);
});

test("generates Solid virtual modules with owner-bound accessor stores", () => {
  const component = generateRustSolidModule({
    component: { version: 1, kind: "component", id: "cart::Cart", name: "Cart", group: "src/Cart.rs", params: [] },
    props: { version: 1, kind: "props", id: "cart::Props", name: "Props", group: "src/Cart.rs", fields: [{ name: "count", type: "u32" }] },
    events: { version: 1, kind: "events", id: "cart::Events", name: "Events", group: "src/Cart.rs", methods: [] },
  });
  assert.match(component, /from "@vooya\/solid"/);
  assert.match(component, /updateProps\(values\)/);
  assert.match(component, /defineVooyaComponent\(\{\s*contract:/);

  const store = generateRustSolidStoreModule({
    version: 1,
    kind: "store",
    id: "cart::Cart",
    name: "Cart",
    group: "src/Cart.rs",
    snapshot: "CartSnapshot",
    actions: [{ name: "add", params: [{ name: "quantity", type: "u32" }] }],
  });
  assert.match(store, /from "@vooya\/solid"/);
  assert.match(store, /export const useCart = defineVooyaStore\(storeBridge\)/);
  assert.match(store, /create: createCartStore/);
  assert.match(store, /actions: \["add"\]/);
});

test("generates Svelte virtual modules with readable stores", () => {
  const component = generateRustSvelteModule({
    component: { version: 1, kind: "component", id: "cart::Cart", name: "Cart", group: "src/Cart.rs", params: [] },
    props: { version: 1, kind: "props", id: "cart::Props", name: "Props", group: "src/Cart.rs", fields: [{ name: "count", type: "u32" }] },
    events: { version: 1, kind: "events", id: "cart::Events", name: "Events", group: "src/Cart.rs", methods: [] },
  });
  assert.match(component, /from "@vooya\/svelte"/);
  assert.match(component, /updateProps\(values\)/);
  assert.match(component, /defineVooyaComponent\(\{\s*contract:/);

  const store = generateRustSvelteStoreModule({
    version: 1,
    kind: "store",
    id: "cart::Cart",
    name: "Cart",
    group: "src/Cart.rs",
    snapshot: "CartSnapshot",
    actions: [{ name: "add", params: [{ name: "quantity", type: "u32" }] }],
  });
  assert.match(store, /from "@vooya\/svelte"/);
  assert.match(store, /export const useCart = defineVooyaStore\(storeBridge\)/);
});

test("rejects unknown framework adapters instead of silently using Vue", () => {
  assert.throws(() => vooya({ framework: "angular" }), /Unknown Vooya framework angular/);
});


test("Rust-file lookup omits schema records without a source group", () => {
  const root = mkdtempSync(resolve(tmpdir(), "vooya-schema-groups-"));
  const id = resolve(root, "Counter.rs");
  const records = [{ name: "NoGroup" }, { name: "NullGroup", group: null }, { name: "Counter", group: "Counter.rs" }];
  writeFileSync(id, "// authored Rust source\n");
  try {
    const map = indexRustRecordsByFile(root, records, (record) => record.group);
    assert.deepEqual([...map], [[id, records[2]]]);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test("rejects malformed Rust style metadata before reading files", () => {
  const plugin = vooya();
  for (const payload of [null, [], { componentId: 3, name: "Counter" },
    { componentId: "/Counter.rs", name: "Counter", styles: [{ path: 3, scoped: true }] }]) {
    const id = `virtual:vooya-rust-style:${Buffer.from(JSON.stringify(payload)).toString("base64url")}.css`;
    assert.throws(() => plugin.load.call({ error(message) { throw new Error(message); } }, id), /Invalid Vooya Rust style module payload/);
  }
});

test("loads wasm-bindgen WASM from disk when Vitest executes the runtime in Node", async () => {
  const root = mkdtempSync(resolve(tmpdir(), "vooya-vitest-wasm-"));
  try {
    const runtime = resolve(root, "vooya_app.js");
    writeFileSync(resolve(root, "vooya_app_bg.wasm"), Buffer.from([0, 97, 115, 109, 1, 0, 0, 0]));
    const code = "export const load = () => new URL('vooya_app_bg.wasm', import.meta.url);";
    const rewritten = loadWasmFromDiskInNode(code, runtime);
    assert.match(rewritten, /new URL\('vooya_app_bg\.wasm', import\.meta\.url\)\);$/);
    writeFileSync(runtime, rewritten);
    const { load } = await import(`${pathToFileURL(runtime).href}?t=${Date.now()}`);
    assert.ok(WebAssembly.validate(await load()));
    assert.equal(loadWasmFromDiskInNode("export {};", runtime), "export {};");
  } finally {
    rmSync(root, { force: true, recursive: true });
  }
});
