---
"@vooya/provider-rust": patch
---

Require a path boundary when matching Rust schema group suffixes during fallback source lookup, so files such as `MyCounter.rs` are not resolved for a `Counter.rs` schema group.
