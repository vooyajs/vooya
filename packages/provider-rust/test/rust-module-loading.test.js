import assert from "node:assert/strict";
import test from "node:test";
import { renderRustComponentModule, renderRustStoreModule } from "../dist/rust-modules.js";

for (const kind of ["component", "store"]) {
  test(`generated Rust ${kind} with an acronym name resolves exports and retries failed WASM loading`, async () => {
    const runtimeUrl = moduleUrl(`
      // Independent initialization state for the ${kind} module.
      export const state = { loads: 0, created: 0 };
      let complete, fail;
      export default function init() {
        state.loads++;
        return new Promise((resolve, reject) => { complete = resolve; fail = reject; });
      }
      export function resolveInitialization() { complete(); }
      export function rejectInitialization(error) { fail(error); }
      export function voo_abi_version() { return 1; }
      export function voo_h_t_t_p_view_mount() { return ++state.created; }
      export function voo_h_t_t_p_view_update_props() {}
      export function voo_h_t_t_p_view_dispose() {}
      export function voo_h_t_t_p_client_store_create() { return ++state.created; }
      export function voo_h_t_t_p_client_store_snapshot(handle) { return handle; }
      export function voo_h_t_t_p_client_store_subscribe() { return 1; }
      export function voo_h_t_t_p_client_store_unsubscribe() {}
      export function voo_h_t_t_p_client_store_dispose() {}
    `);
    const helpersUrl = moduleUrl(`
      export function initializeWasm(init) { return init(); }
      export function assertVooAbiVersion(actual) {
        if (actual !== 1) throw new Error("ABI mismatch");
      }
    `);
    const adapterUrl = moduleUrl(`
      export function defineVooyaComponent(bridge) { return bridge; }
      export function defineVooyaStore(bridge) { return bridge; }
    `);
    const options = { runtimeModule: runtimeUrl, runtimeHelpers: helpersUrl };
    const source = kind === "component"
      ? renderRustComponentModule({ component: { name: "HTTPView", id: "HTTPView", params: [] } }, "vue", "HTTPView.rs", options)
      : renderRustStoreModule({ name: "HTTPClient", actions: [], snapshot: "u32" }, "vue", options);
    const generated = await import(moduleUrl(source.replace('"@vooya/vue"', JSON.stringify(adapterUrl))));
    const runtime = await import(runtimeUrl);
    const load = kind === "component" ? generated.default.loadBindings : generated.createHTTPClientStore;

    const failed = Promise.allSettled([load(), load()]);
    assert.equal(runtime.state.loads, 1, "concurrent consumers share one pending load");
    const cause = new Error("WASM request failed");
    runtime.rejectInitialization(cause);
    const failures = await failed;
    assert.deepEqual(failures.map((result) => result.status), ["rejected", "rejected"]);
    assert.ok(failures.every((result) => result.reason === cause));
    assert.equal(runtime.state.created, 0, "failed initialization cannot create Rust instances");

    const first = load();
    const second = load();
    const retried = Promise.allSettled([first, second]);
    assert.equal(runtime.state.loads, 2, "the next mount retries the failed request once");
    runtime.resolveInitialization();
    const successes = await retried;
    assert.deepEqual(successes.map((result) => result.status), ["fulfilled", "fulfilled"]);
    const [left, right] = successes.map((result) => result.value);
    if (kind === "component") assert.strictEqual(left, right, "successful bindings stay shared");
    else assert.notEqual(left.getSnapshot(), right.getSnapshot(), "Store instances remain independent");

    await load();
    assert.equal(runtime.state.loads, 2, "successful initialization is not repeated");
  });
}

test("server modules expose the Vue contract without linking a browser runtime", async () => {
  const options = { runtimeModule: "missing-browser-wasm", runtimeHelpers: "missing-browser-helpers", serverRender: true };
  const adapter = moduleUrl("export const defineVooyaComponent = x => x, defineVooyaStore = x => x;");
  const evaluate = (source) => import(moduleUrl(source.replace('"@vooya/vue"', JSON.stringify(adapter))));
  const component = await evaluate(renderRustComponentModule({
    component: { name: "Panel", id: "Panel", params: [] },
  }, "vue", "Panel.rs", options));
  assert.equal(component.default.contract.name, "Panel");
  assert.equal(component.metadata.name, "Panel");
  await assert.rejects(component.default.loadBindings(), /mount in the browser/);

  const store = await evaluate(renderRustStoreModule({
    name: "Cart", actions: [{ name: "add", params: [] }], snapshot: "u32",
  }, "vue", options));
  assert.equal(store.default, store.createCartStore);
  assert.equal(store.useCart.create, store.createCartStore);
  assert.deepEqual(store.useCart.actions, ["add"]);
  await assert.rejects(store.createCartStore(), /created in the browser/);
});

function moduleUrl(source) {
  return `data:text/javascript;base64,${Buffer.from(source).toString("base64")}`;
}
