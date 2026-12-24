# @vooya/preset

## 0.2.0-alpha.1

### Patch Changes

- af1f068: Fix defects found in the pre-release review.
  
  - core: a Store action parameter named `handle` no longer selects another Store instance, and one named `state` compiles. Destructured or `_` parameters are now a compile error instead of producing declarations that disagree with the export. An async action whose first parameter is not a `Store` handle gets the intended diagnostic.
  - provider-rust: `vooya clean` also removes isolated artifact output under `artifacts/`. A `.rs` file declaring more than one Component or Store now fails with a user-facing error naming the file; previously the later declaration silently replaced the earlier one.
  - preset: failing to reap a leftover install-lock candidate no longer aborts the install, and a failure to clear the cache destination no longer ends the rename retry early.
- f0de3f1: Retry publishing the managed toolchain cache on transient Windows rename errors
  (`EPERM`/`EBUSY`/`EACCES`/`ENOTEMPTY`/`EEXIST`) so a completed install is not
  discarded when the destination directory is still held briefly.
- 475936c: Reap orphaned install-lock candidate directories left by terminated processes while preserving candidates owned by live waiters.

## 0.2.0-alpha.0

### Minor Changes

- 0c50316: Add an optional managed Rust/WASM toolchain with pinned downloads, an isolated cache, and shared automatic selection for builds and doctor. Projects may explicitly select their system toolchain. Host linker/SDK prerequisites still apply.

### Patch Changes

- 5d99eef: Generate the managed-toolchain JavaScript and public declarations from strict TypeScript source. Keep the existing package entry points and runtime behavior while checking every installer module during the package build.

## 0.0.0

Unpublished package. Initial managed toolchain implementation.
