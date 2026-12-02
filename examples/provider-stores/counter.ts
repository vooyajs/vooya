import { loadFreestandingCounter } from "./native/from-wasm.js";
import { createCounter } from "./store.js";

export type { CounterSnapshot } from "./contract.js";

/** Create one independently disposable Store from the example counter ABI. */
export function createFreestandingCounter(url: string) {
  return createCounter(() => loadFreestandingCounter(url));
}
