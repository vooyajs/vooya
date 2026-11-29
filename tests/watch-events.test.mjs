import assert from "node:assert/strict";
import test from "node:test";

import { applyWatchEvent, createWatchEventState } from "./helpers/watch-events.mjs";

test("structured lifecycle events drive pending, counters and the event timeline", () => {
  const state = createWatchEventState();
  assert.equal(state.pending, true);
  assert.equal(state.successes, 0);

  applyWatchEvent(state, { kind: "start" });
  assert.equal(state.pending, true);
  assert.equal(state.starts, 1);

  applyWatchEvent(state, { kind: "success" });
  assert.equal(state.successes, 1);
  assert.equal(state.pending, true);

  applyWatchEvent(state, { kind: "done" });
  assert.equal(state.pending, false);
  assert.equal(state.done, 1);

  assert.deepEqual(state.timeline, ["start", "success", "done"]);
});

test("unrelated tool output cannot satisfy a structured convergence predicate", () => {
  const state = createWatchEventState();

  // Compiler/bundler lines that merely contain a marker string must never be
  // accepted as lifecycle events, even when the marker is split across input.
  for (const text of ["WATCH_DONE", "WATCH_START", "WATCH_DONE", "split marker"]) {
    assert.equal(applyWatchEvent(state, text), false);
    assert.equal(applyWatchEvent(state, { kind: text }), false);
  }
  assert.deepEqual(state.timeline, []);

  // A textual marker must not clear pending state: only a structured done event
  // completes the in-flight compilation.
  applyWatchEvent(state, { kind: "start" });
  assert.equal(state.pending, true);
  applyWatchEvent(state, "WATCH_DONE");
  assert.equal(state.pending, true);
  applyWatchEvent(state, { kind: "done" });
  assert.equal(state.pending, false);
});

test("rejects unknown event kinds without corrupting the timeline", () => {
  const state = createWatchEventState();
  applyWatchEvent(state, { kind: "start" });
  assert.equal(applyWatchEvent(state, { kind: "nonsense" }), false);
  assert.equal(applyWatchEvent(state, {}), false);
  assert.equal(applyWatchEvent(state, null), false);
  assert.deepEqual(state.timeline, ["start"]);
  assert.equal(state.starts, 1);
});

test("invalid then done preserves the accepted event counts", () => {
  const state = createWatchEventState();
  applyWatchEvent(state, { kind: "invalid" });
  applyWatchEvent(state, { kind: "start" });
  applyWatchEvent(state, { kind: "error" });
  applyWatchEvent(state, { kind: "done" });

  assert.deepEqual(
    {
      invalid: state.invalid,
      starts: state.starts,
      errors: state.errors,
      done: state.done,
      pending: state.pending,
    },
    { invalid: 1, starts: 1, errors: 1, done: 1, pending: false },
  );
});
