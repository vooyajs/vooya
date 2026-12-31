import assert from "node:assert/strict";
import test from "node:test";
import { releaseAllLocks } from "../dist/rust-provider.js";

test("a batch releases every lock when one release is refused", () => {
  const released = [];
  const refusal = Object.assign(new Error("refused"), { code: "EPERM" });
  assert.throws(
    () => releaseAllLocks([
      () => released.push("a"),
      () => { released.push("b"); throw refusal; },
      () => released.push("c"),
    ]),
    (error) => error === refusal,
  );
  assert.deepEqual(released, ["c", "b", "a"]);
});

test("multiple release failures are aggregated after all locks are attempted", () => {
  const released = [];
  const first = Object.assign(new Error("first refused"), { code: "EPERM" });
  const second = Object.assign(new Error("second refused"), { code: "EACCES" });
  assert.throws(
    () => releaseAllLocks([
      () => released.push("a"),
      () => { released.push("b"); throw first; },
      () => { released.push("c"); throw second; },
    ]),
    (error) => error instanceof AggregateError && error.errors.length === 2
      && error.errors[0] === second && error.errors[1] === first,
  );
  assert.deepEqual(released, ["c", "b", "a"]);
});
