import { readCounterDelta, readCounterSnapshot, sameSnapshot, type CounterDelta, type CounterSnapshot } from "./contract.js";

export type { CounterSnapshot } from "./contract.js";

export interface CounterBackend {
  read(): CounterSnapshot;
  add(delta: CounterDelta): void;
  reset(): void;
  dispose(): void;
}

export async function createCounter(load: () => Promise<CounterBackend>) {
  let backend: CounterBackend | undefined = await load();
  let snapshot: CounterSnapshot;
  try {
    snapshot = readCounterSnapshot(backend.read());
  } catch (error) {
    backend.dispose();
    throw error;
  }

  const listeners = new Set<() => void>();
  function live() {
    if (!backend) throw new Error("Counter is disposed");
    return backend;
  }
  function refresh() {
    const next = readCounterSnapshot(live().read());
    if (sameSnapshot(snapshot, next)) return;
    snapshot = next;
    for (const notify of [...listeners]) {
      if (listeners.has(notify)) notify();
    }
  }
  return {
    getSnapshot() {
      live();
      return snapshot;
    },
    add(delta: CounterDelta) {
      const counter = live();
      counter.add(readCounterDelta(delta));
      refresh();
    },
    reset() {
      live().reset();
      refresh();
    },
    subscribe(listener: () => void) {
      live();
      const notify = () => listener();
      listeners.add(notify);
      return () => { listeners.delete(notify); };
    },
    dispose() {
      const owned = backend;
      if (!owned) return;
      backend = undefined;
      listeners.clear();
      owned.dispose();
    },
  };
}
