---
"@vooya/provider-rust": patch
"@vooya/vite": patch
---

Emit Vue host components and pending Store hooks during Vite server rendering
without importing browser-only Rust bindings into the server bundle. The
client build initializes the matching WASM artifact after hydration.
