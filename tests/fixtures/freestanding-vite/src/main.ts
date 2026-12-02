import { createFreestandingCounter } from "@vooya-labs/freestanding-vite/counter";
import c from "./calc.c?vooya-wasm";
import cpp from "./calc.cpp?vooya-wasm";
import zig from "./calc.zig?vooya-wasm";
import counter from "./counter.c?vooya-wasm";

const sources: Record<"c" | "cpp" | "zig", string> = { c, cpp, zig };

async function loadCalculations() {
  const [left, right] = await Promise.all([createFreestandingCounter(counter), createFreestandingCounter(counter)]);
  try {
    left.add(3);
    if (left.getSnapshot().count !== 3 || right.getSnapshot().count !== 0) {
      throw new Error("Counter instances did not retain independent state");
    }
  } finally {
    left.dispose();
    right.dispose();
  }
  const results = await Promise.all(Object.entries(sources).map(async ([name, url]) => {
    const response = await fetch(url);
    if (!response.ok) throw new Error(`Failed to load ${name}: ${response.status}`);
    const { instance } = await WebAssembly.instantiateStreaming(response);
    const { calc } = instance.exports;
    if (typeof calc !== "function") throw new Error(`Missing calc export in ${name}`);
    return [name, { url: response.url, value: calc(10) }];
  }));
  document.getElementById("result")!.textContent = JSON.stringify(Object.fromEntries(results));
}

void loadCalculations();
