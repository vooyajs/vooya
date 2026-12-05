---
"@vooya/provider-rust": patch
"@vooya/webpack": patch
"@vooya/rspack": patch
---

Reject `rust.artifacts` in the Webpack and Rspack integrations before resolving the Rust toolchain, so a configuration that only Vite supports fails with the `artifact-config` diagnostic naming the Vite-only boundary instead of a toolchain error or a silently merged build. The shared guard is exported as `assertSingleRustArtifact` from `@vooya/provider-rust` and re-exported by `@vooya/build-core`; the single-artifact path is unchanged.
