import type { CounterBackend } from "../store";
import c from "./generated/c.wasm?url&no-inline";
import cpp from "./generated/cpp.wasm?url&no-inline";
import zig from "./generated/zig.wasm?url&no-inline";

const assets = { c, cpp, zig };
const modules = new Map<string, Promise<WebAssembly.Module>>();
const utf8 = new TextDecoder("utf-8", { fatal: true });

async function compile(url: string) {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Counter WASM request failed (HTTP ${response.status})`);
  return WebAssembly.compile(await response.arrayBuffer());
}

function open(exports: WebAssembly.Exports) {
  const { memory, counter_count, counter_add, counter_reset, counter_label, counter_label_len } = exports;
  if (!(memory instanceof WebAssembly.Memory) ||
      typeof counter_count !== "function" || typeof counter_add !== "function" ||
      typeof counter_reset !== "function" || typeof counter_label !== "function" ||
      typeof counter_label_len !== "function") {
    throw new TypeError("Counter WASM exports do not match the freestanding Store contract");
  }
  return {
    read() {
      const bytes = new Uint8Array(memory.buffer, counter_label() >>> 0, counter_label_len() >>> 0);
      return { count: counter_count() >>> 0, label: utf8.decode(bytes) };
    },
    add(delta: number) {
      if (counter_add(delta) !== 1) throw new RangeError("Counter result must be a u32");
    },
    reset() { counter_reset(); },
  };
}

export async function loadNative(language: keyof typeof assets): Promise<CounterBackend> {
  const url = assets[language];
  let module = modules.get(url);
  if (!module) {
    module = compile(url).catch(error => { modules.delete(url); throw error; });
    modules.set(url, module);
  }
  // Own a fresh linear memory per Store while sharing the compiled code.
  let instance: ReturnType<typeof open> | undefined = open((await WebAssembly.instantiate(await module)).exports);
  function live() {
    if (!instance) throw new Error("Counter is disposed");
    return instance;
  }
  return {
    read: () => live().read(),
    add: delta => live().add(delta),
    reset: () => live().reset(),
    dispose: () => { instance = undefined; },
  };
}
