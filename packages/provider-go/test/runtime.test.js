import { test } from "node:test";
import assert from "node:assert/strict";
import { createGoStore } from "../dist/runtime.js";
const contract = { schemaVersion: 1, name: "Counter", snapshot: { value: "i32" }, actions: { add: [{ name: "delta", type: "i32" }], reset: [] } };
class FakeWorker extends EventTarget {
  messages = [];
  terminated = 0;
  postMessage(message) { this.messages.push(message); }
  terminate() { this.terminated++; }
  send(data) { this.dispatchEvent(new MessageEvent("message", { data })); }
}
async function ready(options) {
  const worker = new FakeWorker();
  const loading = createGoStore(() => worker, contract, options);
  worker.send({ type: "ready", snapshot: { value: 0 } });
  return { worker, store: await loading };
}
function result(worker, value, ok = true) {
  const message = worker.messages.at(-1);
  worker.send({ type: "result", id: message.id, ok, snapshot: { value }, ...(ok ? {} : { error: "model failed" }) });
}
function dispose(worker, store) { store.dispose(); worker.send({ type: "disposed", graceful: true }); }
test("actions notify changes once, retain snapshot identity, propagate model errors", async () => {
  const { worker, store } = await ready();
  let calls = 0;
  const callback = () => calls++;
  const off = store.subscribe(callback);
  store.subscribe(callback);
  const original = store.getSnapshot();
  let action = store.dispatch("reset", []); result(worker, 0); await action;
  assert.equal(store.getSnapshot(), original); assert.equal(calls, 0);
  action = store.dispatch("add", [1]); result(worker, 1); await action;
  assert.equal(calls, 2);
  off(); off();
  action = store.dispatch("add", [1]); result(worker, 2, false);
  await assert.rejects(action, /model failed/); assert.equal(calls, 3); assert.equal(store.getSnapshot().value, 2);
  assert.throws(() => store.dispatch("add", ["1"]), /not coerced/);
  assert.throws(() => store.dispatch("missing", []), /Unknown/);
  dispose(worker, store); assert.deepEqual(await store.closed, { graceful: true });
  store.dispose(); assert.equal(worker.terminated, 1); assert.throws(() => store.getSnapshot(), /disposed/);
});
test("pre-abort creates no worker; loading abort terminates worker", async () => {
  const controller = new AbortController(); controller.abort();
  await assert.rejects(createGoStore(() => { throw new Error("must not create"); }, contract, { signal: controller.signal }), { name: "AbortError" });
  const second = new AbortController(); const worker = new FakeWorker();
  const loading = createGoStore(() => worker, contract, { signal: second.signal });
  second.abort(); await assert.rejects(loading, { name: "AbortError" }); assert.equal(worker.terminated, 1);
});
test("malformed readiness and transport errors fail closed", async () => {
  for (const data of [null, { type: "ready", snapshot: { value: "1" } }, { type: "fatal", error: "panic" }]) {
    const worker = new FakeWorker(); const loading = createGoStore(() => worker, contract);
    worker.send(data); await assert.rejects(loading); assert.equal(worker.terminated, 1);
  }
  const { worker, store } = await ready();
  const action = store.dispatch("add", [1]); worker.dispatchEvent(new Event("messageerror"));
  await assert.rejects(action, /decoded/); assert.deepEqual(await store.closed, { graceful: false });
});
test("loading and action deadlines terminate stalled Go runtimes", async () => {
  const worker = new FakeWorker();
  await assert.rejects(createGoStore(() => worker, contract, { timeoutMs: 10 }), /not become ready/);
  assert.equal(worker.terminated, 1);
  const pair = await ready({ timeoutMs: 10 });
  await assert.rejects(pair.store.dispatch("add", [1]), /exceeded/);
  assert.deepEqual(await pair.store.closed, { graceful: false });
});
test("dispose rejects pending work and forces termination without exit ack", async () => {
  const { worker, store } = await ready();
  const action = store.dispatch("add", [1]); store.dispose();
  await assert.rejects(action, /disposed/);
  assert.deepEqual(await store.closed, { graceful: false }); assert.equal(worker.terminated, 1);
});
test("listener disposal stops remaining callbacks", async () => {
  const { worker, store } = await ready();
  let calls = 0;
  store.subscribe(() => store.dispose()); store.subscribe(() => calls++);
  const action = store.dispatch("add", [1]); result(worker, 1);
  await assert.rejects(action, /disposed/); assert.equal(calls, 0);
  worker.send({ type: "disposed", graceful: true }); await store.closed;
});

test("abort during worker construction cannot miss cancellation", async () => {
  const controller = new AbortController(); const worker = new FakeWorker();
  await assert.rejects(createGoStore(() => { controller.abort(); return worker; }, contract, { signal: controller.signal }), { name: "AbortError" });
  assert.equal(worker.messages.length, 0); assert.equal(worker.terminated, 1);
});
