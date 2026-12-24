---
"@vooya/vite": patch
---

Load generated WASM from disk when Vitest (including `vp test`) runs Rust
components and Stores in Node or a DOM environment such as happy-dom or jsdom.
Previously wasm-bindgen fetched the module from a dev-server URL that does not
exist during tests. Builds, the dev server, and real browsers keep the URL path.
