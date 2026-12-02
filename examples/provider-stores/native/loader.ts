import { loadFreestandingCounter } from "./from-wasm";
import c from "./generated/c.wasm?url&no-inline";
import cpp from "./generated/cpp.wasm?url&no-inline";
import zig from "./generated/zig.wasm?url&no-inline";

const assets = { c, cpp, zig };

export function loadNative(language: keyof typeof assets) {
  return loadFreestandingCounter(assets[language]);
}
