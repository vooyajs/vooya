// These are the only values shared by this counter. Integers keep their guest
// width at the JS boundary, even though both widths map to TypeScript number.
const scalar = {
  u32(value: unknown, path: string): number {
    if (typeof value !== "number" || !Number.isInteger(value) || value < 0 || value > 0xffff_ffff) {
      throw new TypeError(`${path} must be a u32`);
    }
    return value;
  },
  i32(value: unknown, path: string): number {
    if (typeof value !== "number" || !Number.isInteger(value) || value < -0x8000_0000 || value > 0x7fff_ffff) {
      throw new RangeError(`${path} must be an i32`);
    }
    return value;
  },
  string(value: unknown, path: string): string {
    if (typeof value !== "string") throw new TypeError(`${path} must be a string`);
    return value;
  },
};

const counter = {
  snapshot: { count: "u32", label: "string" },
  add: { delta: "i32" },
} as const;

type Fields = typeof counter.snapshot;
export type CounterSnapshot = { readonly [K in keyof Fields]: ReturnType<(typeof scalar)[Fields[K]]> };
export type CounterDelta = ReturnType<(typeof scalar)[typeof counter.add.delta]>;

const fields = Object.keys(counter.snapshot) as (keyof Fields)[];

export function readCounterSnapshot(value: unknown): CounterSnapshot {
  if (value === null || typeof value !== "object" || Array.isArray(value)) {
    throw new TypeError("Counter.snapshot must be a record");
  }
  const entries = fields.map(name => {
    const read = scalar[counter.snapshot[name]];
    return [name, read(Reflect.get(value, name), `Counter.snapshot.${name}`)] as const;
  });
  // fromEntries erases the keys. Every declared field was decoded above.
  return Object.freeze(Object.fromEntries(entries)) as CounterSnapshot;
}

export function sameSnapshot(left: CounterSnapshot, right: CounterSnapshot): boolean {
  return fields.every(name => left[name] === right[name]);
}

export function readCounterDelta(value: unknown): CounterDelta {
  return scalar[counter.add.delta](value, "Counter.add.delta");
}
