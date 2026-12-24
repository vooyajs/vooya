# RFC 0012: typed buffers

Status: implemented in current source for the 0.2 line.

## Decision

`voo::Buffer<T>` carries numeric data across the ABI as one typed array:

| Rust | TypeScript |
| --- | --- |
| `Buffer<u8>` / `Buffer<i8>` | `Uint8Array` / `Int8Array` |
| `Buffer<u16>` / `Buffer<i16>` | `Uint16Array` / `Int16Array` |
| `Buffer<u32>` / `Buffer<i32>` | `Uint32Array` / `Int32Array` |
| `Buffer<f32>` / `Buffer<f64>` | `Float32Array` / `Float64Array` |

```rust
#[voo::action]
pub fn invert(&mut self, bytes: voo::Buffer<u8>) -> voo::Buffer<u8> {
    bytes.iter().map(|byte| 255 - byte).collect::<Vec<u8>>().into()
}
```

`Buffer<T>` wraps a `Vec<T>`, dereferences to it, and converts with `From`.
It is valid wherever an owned ABI value is: props, event parameters, action
parameters and results, snapshots, and struct fields.

## Why a wrapper

`Vec<T>` already maps to `T[]` through one generic implementation, and stable
Rust has no specialization, so `Vec<u8>` cannot map differently without
changing a published TypeScript type. An explicit wrapper is additive: existing
`Vec<u8>` declarations keep producing `number[]`.

## Boundaries

- Each crossing copies the data once. Views into WASM memory are not exposed,
  because they are invalidated when that memory grows.
- Input must be an instance of the matching typed-array class (subclasses such
  as Node's `Buffer` qualify). A plain array, another element type, or a typed
  array created in another realm such as an iframe is rejected with an ABI
  error; copy the latter with `new Uint8Array(value)` first.
- Float buffers pass `NaN` and infinities through unchecked. A `NaN` inside a
  snapshot never compares equal, so every dispatch then notifies.
- 64-bit integer element types and `Uint8ClampedArray` are not included.
- The schema gains `{ "kind": "buffer", "name": "<element>" }`. A provider
  older than the Rust runtime rejects that record, so update both together.
