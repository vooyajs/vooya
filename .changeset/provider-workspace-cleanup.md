---
"@vooya/vite": patch
"@vooya/provider-rust": patch
"@vooya/provider-go": patch
---

Keep Vite Go output in dedicated directories under the shared workspace's `go/` tree, rejecting conflicting paths and symbolic links before compilation. Include Go artifacts in explicit workspace cleanup while preserving them during Rust-only metadata migration. Correct the Go guide to document automatic disposal by generated Store hooks and explicit lifecycle ownership through Store factories.
