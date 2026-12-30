async function bytes(url) {
  const response = await fetch(url, { cache: "no-cache" });
  if (!response.ok) throw new Error(url + " returned " + response.status);
  return new Uint8Array(await response.arrayBuffer());
}

// This provider owns the meaning of its auxiliary file and the lifetime of
// each instance. Only the compiled module and initial value are shared.
export default async function start(urls) {
  const [wasm, seed] = await Promise.all([bytes(urls["counter.wasm"]), bytes(urls["seed.data"])]);
  if (seed.length !== 1) throw new Error("Expected one seed byte");
  const module = await WebAssembly.compile(wasm);
  return function mount() {
    let instance = new WebAssembly.Instance(module);
    instance.exports.add(seed[0]);
    return {
      add(value) {
        if (!instance) throw new Error("Counter was disposed");
        return instance.exports.add(value);
      },
      dispose() { instance = undefined; },
    };
  };
}
