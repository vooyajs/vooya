import { test } from "node:test";
import assert from "node:assert/strict";
import { parseGoStoreContract, validateGoArguments, validateGoSnapshot, generateGoDeclaration } from "../dist/contract.js";
const input = { schemaVersion: 1, name: "Counter", snapshot: { value: "i32", label: "string", ratio: "f64", enabled: "bool" }, actions: { add: [{ name: "delta", type: "i32" }] } };
test("contract refuses unsupported shapes and names", () => {
  for (const invalid of [null, { ...input, schemaVersion: 2 }, { ...input, extra: true }, { ...input, snapshot: {} }, { ...input, snapshot: { value: "i64" } }, { ...input, actions: { then: [] } }, { ...input, actions: { dispose: [] } }, { ...input, actions: { add: [input.actions.add[0], input.actions.add[0]] } }]) assert.throws(() => parseGoStoreContract(invalid));
});
test("values preserve primitive types and numeric boundaries", () => {
  const contract = parseGoStoreContract(input);
  for (const value of [-2147483648, 2147483647, 0]) validateGoArguments(contract, "add", [value]);
  for (const value of ["1", true, null, NaN, Infinity, 0.5, 2147483648, -2147483649]) assert.throws(() => validateGoArguments(contract, "add", [value]));
  assert.throws(() => validateGoArguments(contract, "missing", []));
  assert.throws(() => validateGoArguments(contract, "add", []));
  const snapshot = { value: 1, label: "你好", ratio: 0.5, enabled: true };
  assert.ok(Object.isFrozen(validateGoSnapshot(snapshot, contract)));
  for (const bad of [{ ...snapshot, extra: 1 }, { ...snapshot, ratio: Infinity }, { ...snapshot, enabled: 1 }, { ...snapshot, label: 1 }]) assert.throws(() => validateGoSnapshot(bad, contract));
});
test("declarations reflect async actions and adapter readiness", () => {
  const contract = parseGoStoreContract(input);
  assert.match(generateGoDeclaration(contract, "vue"), /Ref<CounterSnapshot \| undefined>/);
  assert.match(generateGoDeclaration(contract, "react"), /Promise<void> \| undefined/);
  assert.match(generateGoDeclaration(contract, "solid"), /Accessor<CounterSnapshot \| undefined>/);
  assert.match(generateGoDeclaration(contract, "solid"), /Promise<void> \| undefined/);
  assert.match(generateGoDeclaration(contract, "svelte"), /Readable<CounterSnapshot \| undefined>/);
  assert.doesNotMatch(generateGoDeclaration(contract, "svelte"), /Promise<void> \| undefined/);
  assert.match(generateGoDeclaration(contract, "vue"), /"add"\(arg0: number\): Promise<void>/);
});
