---
"@vooya/provider-rust": patch
---

Write a `.gitignore` inside the generated `.vooya/` workspace so Git, formatters,
and linters such as `vp check` skip generated Cargo output, WASM glue, and
declarations. The file is written only when missing, so a project that tracks
part of the workspace can edit it; `vooya clean` removes it only while it is
unedited.
