/** Internal contract shared by the browser examples. */
export interface CounterSnapshot {
  readonly count: number;
  readonly label: string;
}

export interface CounterBackend {
  read(): CounterSnapshot;
  add(delta: number): void;
  reset(): void;
  dispose(): void;
}

function readSnapshot(backend: CounterBackend): CounterSnapshot {
  const { count, label } = backend.read();
  if (!Number.isInteger(count) || count < 0 || count > 0xffff_ffff) {
    throw new TypeError("Counter.snapshot.count must be a u32");
  }
  if (typeof label !== "string") throw new TypeError("Counter.snapshot.label must be a string");
  return Object.freeze({ count, label });
}

export async function createCounter(load: () => Promise<CounterBackend>) {
  let backend: CounterBackend | undefined = await load();
  let snapshot: CounterSnapshot;
  try {
    snapshot = readSnapshot(backend);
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
    const next = readSnapshot(live());
    if (snapshot.count === next.count && snapshot.label === next.label) return;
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
    add(delta: number) {
      const counter = live();
      if (!Number.isInteger(delta) || delta < -0x8000_0000 || delta > 0x7fff_ffff) {
        throw new RangeError("Counter.add.delta must be an i32");
      }
      counter.add(delta);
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
