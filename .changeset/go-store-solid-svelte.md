---
"@vooya/provider-go": minor
"@vooya/vite": minor
"@vooya/solid": patch
"@vooya/svelte": patch
---

Extend experimental Go Stores to Solid and Svelte through the shared `vooya({ framework, go })` entry, with framework-native Accessor/Readable declarations and asynchronous action types. Defer Solid and Svelte Store factories until client mount so SSR never creates a browser runtime. Add Go toolchain diagnostics to `vooya doctor --provider go`, sharing compiler and runtime validation with Go builds, and verify four-framework packed consumers plus Solid/Svelte hydration and lifecycle behavior.
