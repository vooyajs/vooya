import type { CounterBackend } from "../store";
import wasm from "./generated/counter.wasm?url&no-inline";
import { Go } from "./generated/runtime.mjs";

const utf8 = new TextDecoder("utf-8", { fatal: true });

function counterExports(exports: WebAssembly.Exports) {
  const { memory, counter_count, counter_add, counter_reset, counter_label, counter_label_len } = exports;
  if (!(memory instanceof WebAssembly.Memory) || typeof counter_count !== "function" ||
      typeof counter_add !== "function" || typeof counter_reset !== "function" ||
      typeof counter_label !== "function" || typeof counter_label_len !== "function") {
    throw new TypeError("TinyGo module is missing counter exports");
  }
  return { memory, counter_count, counter_add, counter_reset, counter_label, counter_label_len };
}

export async function loadCounter(): Promise<CounterBackend> {
  const response = await fetch(wasm);
  if (!response.ok) throw new Error(`TinyGo counter request failed (HTTP ${response.status})`);
  const go = new Go();
  const { instance } = await WebAssembly.instantiate(await response.arrayBuffer(), go.importObject);
  await go.run(instance);

  let exports: ReturnType<typeof counterExports> | undefined = counterExports(instance.exports);
  function live() {
    if (!exports) throw new Error("Counter is disposed");
    return exports;
  }
  return {
    read() {
      const guest = live();
      const label = new Uint8Array(guest.memory.buffer, guest.counter_label() >>> 0, guest.counter_label_len() >>> 0);
      return { count: guest.counter_count() >>> 0, label: utf8.decode(label) };
    },
    add(delta) {
      const guest = live();
      if (!Number.isInteger(delta) || delta < -0x8000_0000 || delta > 0x7fff_ffff) {
        throw new RangeError("Counter.add.delta must be an i32");
      }
      if (guest.counter_add(delta) !== 1) throw new RangeError("Counter result must be a u32");
    },
    reset() { live().counter_reset(); },
    dispose() { exports = undefined; },
  };
}
