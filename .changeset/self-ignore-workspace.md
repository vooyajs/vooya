---
"@vooya/provider-rust": patch
---

Write a `.gitignore` inside the generated `.vooya/` workspace so Git, formatters,
and linters such as `vp check` skip generated Cargo output, WASM glue, and
declarations. `vooya clean` removes it with the other generated entries.
