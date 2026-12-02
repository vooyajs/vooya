/** Shape of the ESM wrapper around the installed Go toolchain's wasm_exec.js. */
export function createGo(register: (create: unknown, stop: unknown) => void): {
  importObject: WebAssembly.Imports;
  run(instance: WebAssembly.Instance): Promise<void>;
};
export const wasmUrl: URL;
export const wasmDigest: string;
