---
"@vooya/core": minor
"@vooya/provider-rust": minor
---

Add `voo::Buffer<T>` for `u8`, `i8`, `u16`, `i16`, `u32`, `i32`, `f32` and `f64`. It crosses the ABI as the matching typed array (`Uint8Array`, `Float32Array`, ...) with one copy, and generated TypeScript declares that class. `Vec<T>` keeps mapping to `T[]`.

Update core and provider together: an older provider rejects the new `buffer` schema record.
