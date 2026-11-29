// Test-only structured lifecycle event state for the Rust bundler watch fixture.
// The parent process consumes events over Node IPC; it must never derive
// convergence or pending/idle state from compiler or bundler log text.

const LIFECYCLE_KINDS = ["invalid", "start", "done", "success", "error"];

export function createWatchEventState() {
  return {
    invalid: 0,
    starts: 0,
    done: 0,
    successes: 0,
    errors: 0,
    pending: true,
    lastActivity: Date.now(),
    timeline: [],
  };
}

export function applyWatchEvent(state, event) {
  if (!event || typeof event.kind !== "string" || !LIFECYCLE_KINDS.includes(event.kind)) {
    return false;
  }
  state.lastActivity = Date.now();
  state.timeline.push(event.kind);
  if (event.kind === "invalid") state.invalid += 1;
  if (event.kind === "start") {
    state.starts += 1;
    state.pending = true;
  }
  if (event.kind === "done") {
    state.done += 1;
    state.pending = false;
  }
  if (event.kind === "success") state.successes += 1;
  if (event.kind === "error") state.errors += 1;
  return true;
}
