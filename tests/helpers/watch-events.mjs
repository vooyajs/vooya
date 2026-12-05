// @ts-check

/**
 * Test-only structured lifecycle event state for the Rust bundler watch fixture.
 * The parent process consumes events over Node IPC; it must never derive
 * convergence or pending/idle state from compiler or bundler log text.
 *
 * @typedef {Object} WatchLifecycleEvent
 * @property {"invalid" | "start" | "done" | "success" | "error"} kind
 * @property {number} sequence
 * @property {string} bundler
 * @property {number} timestamp
 *
 * @typedef {Object} WatchEventState
 * @property {number} invalid
 * @property {number} starts
 * @property {number} done
 * @property {number} successes
 * @property {number} errors
 * @property {boolean} pending
 * @property {number} lastActivity
 * @property {number} lastSequence
 * @property {WatchLifecycleEvent[]} timeline
 */

const LIFECYCLE_KINDS = ["invalid", "start", "done", "success", "error"];

/** @returns {WatchEventState} */
export function createWatchEventState() {
  return {
    invalid: 0,
    starts: 0,
    done: 0,
    successes: 0,
    errors: 0,
    pending: true,
    lastActivity: Date.now(),
    lastSequence: -1,
    timeline: [],
  };
}

/**
 * Apply one structured lifecycle event. Returns false when the event is not a
 * valid, strictly ordered lifecycle event; such input must never change state.
 *
 * @param {WatchEventState} state
 * @param {unknown} event
 * @returns {boolean}
 */
export function applyWatchEvent(state, event) {
  if (!isWatchLifecycleEvent(event)) return false;
  if (event.sequence <= state.lastSequence) return false;
  state.lastSequence = event.sequence;
  // The quiet window starts when the parent accepts the event, not when the
  // child emitted it. Using the emission timestamp would let an IPC delay shrink
  // the idle window and settle before a still-in-flight "start" is observed.
  state.lastActivity = Date.now();
  state.timeline.push(event);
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

/**
 * @param {unknown} event
 * @returns {event is WatchLifecycleEvent}
 */
function isWatchLifecycleEvent(event) {
  if (!event || typeof event !== "object") return false;
  const candidate = /** @type {{ kind?: unknown, sequence?: unknown, bundler?: unknown, timestamp?: unknown }} */ (event);
  return typeof candidate.kind === "string"
    && LIFECYCLE_KINDS.includes(/** @type {string} */ (candidate.kind))
    && typeof candidate.sequence === "number"
    && Number.isInteger(candidate.sequence)
    && typeof candidate.bundler === "string"
    && typeof candidate.timestamp === "number";
}
