import assert from "node:assert/strict";
import test from "node:test";

import { applyWatchEvent, createWatchEventState } from "./helpers/watch-events.mjs";

let sequence = 0;
const event = (kind) => ({ kind, sequence: ++sequence, bundler: "webpack", timestamp: Date.now() });

test("structured lifecycle events drive pending, counters and the event timeline", () => {
  const state = createWatchEventState();
  assert.equal(state.pending, true);
  assert.equal(state.successes, 0);

  assert.equal(applyWatchEvent(state, event("start")), true);
  assert.equal(state.pending, true);
  assert.equal(state.starts, 1);

  assert.equal(applyWatchEvent(state, event("success")), true);
  assert.equal(state.successes, 1);
  assert.equal(state.pending, true);

  assert.equal(applyWatchEvent(state, event("done")), true);
  assert.equal(state.pending, false);
  assert.equal(state.done, 1);

  assert.deepEqual(state.timeline.map((entry) => entry.kind), ["start", "success", "done"]);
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
  assert.equal(applyWatchEvent(state, event("start")), true);
  assert.equal(state.pending, true);
  assert.equal(applyWatchEvent(state, "WATCH_DONE"), false);
  assert.equal(state.pending, true);
  assert.equal(applyWatchEvent(state, event("done")), true);
  assert.equal(state.pending, false);
});

test("rejects unknown event kinds and incomplete events without corrupting the timeline", () => {
  const state = createWatchEventState();
  assert.equal(applyWatchEvent(state, event("start")), true);
  assert.equal(applyWatchEvent(state, { kind: "nonsense" }), false);
  assert.equal(applyWatchEvent(state, {}), false);
  assert.equal(applyWatchEvent(state, null), false);
  // Missing metadata (sequence, bundler, timestamp) is not a valid lifecycle event.
  assert.equal(applyWatchEvent(state, { kind: "done" }), false);
  assert.deepEqual(state.timeline.map((entry) => entry.kind), ["start"]);
  assert.equal(state.starts, 1);
});

test("out-of-order or duplicate sequence numbers do not change lifecycle state", () => {
  const state = createWatchEventState();
  const first = event("start");
  const second = event("done");

  // Reuse the second sequence after it has already been applied.
  assert.equal(applyWatchEvent(state, second), true);
  assert.equal(applyWatchEvent(state, first), false);
  assert.equal(applyWatchEvent(state, second), false);

  assert.equal(state.pending, false);
  assert.equal(state.starts, 0);
  assert.equal(state.done, 1);
  assert.deepEqual(state.timeline.map((entry) => entry.kind), ["done"]);
});

test("invalid then done preserves the accepted event counts", () => {
  const state = createWatchEventState();
  applyWatchEvent(state, event("invalid"));
  applyWatchEvent(state, event("start"));
  applyWatchEvent(state, event("error"));
  applyWatchEvent(state, event("done"));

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

test("lastActivity uses receipt time while the timeline keeps the emission timestamp", () => {
  const state = createWatchEventState();
  const emittedAt = Date.now() - 60_000;
  const receivedAt = Date.now();
  assert.equal(applyWatchEvent(state, { kind: "done", sequence: 1, bundler: "webpack", timestamp: emittedAt }), true);
  // The quiet window must start when the parent accepts the event so an IPC
  // delay cannot make a still-in-flight compilation look settled.
  assert.ok(state.lastActivity >= receivedAt, "lastActivity must be receipt time, not emission time");
  assert.equal(state.timeline[0].timestamp, emittedAt, "timeline keeps the emission timestamp");
});
