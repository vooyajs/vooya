import type { CounterBackend } from "../store";

type Dispatch = (action: string, delta?: number) => unknown;
interface GoCounterRuntime {
  create(): Dispatch;
  stop(): void;
}
interface SharedRuntime {
  ready: Promise<GoCounterRuntime>;
  users: number;
}
let current: SharedRuntime | undefined;

async function start(): Promise<GoCounterRuntime> {
  const { createGo, wasmUrl, wasmDigest } = await import("./generated/artifact.mjs");
  const response = await fetch(wasmUrl);
  if (!response.ok) throw new Error(`Go counter WASM request failed (HTTP ${response.status})`);
  const bytes = await response.arrayBuffer();
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  const actual = Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, "0")).join("");
  if (actual !== wasmDigest) throw new Error("Go counter WASM does not match its runtime artifact");

  let register!: (create: unknown, stop: unknown) => void;
  const ready = new Promise<GoCounterRuntime>((resolve, reject) => {
    register = (create, stop) => {
      if (typeof create !== "function" || typeof stop !== "function") {
        reject(new Error("Go counter registered invalid callbacks"));
        return;
      }
      resolve({
        create() {
          const value: unknown = create();
          if (typeof value !== "function") throw new Error("Go counter did not register a Store callback");
          return (action, delta) => delta === undefined ? value(action) : value(action, delta);
        },
        stop: () => { stop(); },
      });
    };
  });
  const go = createGo(register);
  const { instance } = await WebAssembly.instantiate(bytes, go.importObject);
  return Promise.race([
    ready,
    go.run(instance).then(() => { throw new Error("Go exited before registering the counter"); }),
  ]);
}

function release(shared: SharedRuntime, runtime: GoCounterRuntime | undefined) {
  if (--shared.users !== 0) return;
  if (current === shared) current = undefined;
  runtime?.stop();
}

export async function loadCounter(): Promise<CounterBackend> {
  const shared = current ??= { ready: start(), users: 0 };
  // Reserve before awaiting. A sibling may dispose while this load is queued.
  shared.users++;
  let runtime: GoCounterRuntime | undefined;
  try {
    runtime = await shared.ready;
    return makeBackend(runtime.create(), () => release(shared, runtime));
  } catch (error) {
    release(shared, runtime);
    throw error;
  }
}

function makeBackend(dispatch: Dispatch | undefined, onDispose: (() => void) | undefined): CounterBackend {
  const call = (action: string, delta?: number) => {
    if (!dispatch) throw new Error("Go counter is disposed");
    return dispatch(action, delta);
  };
  return {
    read() {
      const value = call("read");
      if (!value || typeof value !== "object" || !("count" in value) || !("label" in value)
        || typeof value.count !== "number" || !Number.isInteger(value.count) || value.count < 0
        || value.count > 0xffffffff || typeof value.label !== "string") {
        throw new TypeError("Go counter returned an invalid snapshot");
      }
      return { count: value.count, label: value.label };
    },
    add(delta) {
      const error = call("add", delta);
      if (typeof error === "string") throw new RangeError(error);
    },
    reset() { call("reset"); },
    dispose() {
      if (!dispatch) return;
      try {
        dispatch("dispose");
      } finally {
        dispatch = undefined;
        const releaseRuntime = onDispose;
        onDispose = undefined;
        releaseRuntime?.();
      }
    },
  };
}
