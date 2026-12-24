# Changelog

Historical entries were reconstructed from published package metadata and release
snapshots; see [release history evidence](../../docs/maintainers/release-history.md).

## 0.2.0-alpha.1

### Minor Changes

- 814d106: Allow `async fn` Store actions. An async action takes `store: voo::Store<Self>` instead of a `self` receiver, commits through `store.dispatch`, and is declared to the host as returning a `Promise`. Argument, handle and action errors reject that promise.
  
  Update core and provider together. Async actions do not run off the main thread.
- 3b57564: Resolve ABI value types through Rust conversion traits and emit schema v2, preserving identities across aliases, inline modules and path overrides. Generate deterministic, reachable TypeScript types with separate input/output shapes when conversions differ. Manual conversions remain opaque (`unknown`); missing explicit metadata now fails instead of selecting a same-name type. Runtime prop categories also follow resolved aliases.
  
  Update core and the Rust provider together and rebuild artifacts. The provider still accepts legacy schema v1; runtime ABI v1 is unchanged. `ToJs` gains a default metadata associated constant and is no longer dyn-compatible. Existing concrete manual implementations need no additional member; replace `dyn ToJs` with a generic boundary or an application-owned object-safe conversion interface.
- a5d9c30: Preserve synchronous Store action return values through Rust exports and generated TypeScript bindings. Owned scalar, container and named results use output conversion metadata; standard `Result<T, JsValue>` signatures return the successful value and propagate errors. Unit actions continue to return undefined. State commits, change notifications and disposal keep their existing behavior.
  
  Breaking: an action's return value is now always converted, so an action that returned a type without `ToJs` (for example `&mut Self` for chaining, `&str`, or an alias of `Result<(), JsValue>`) no longer compiles. Return `()` or an owned ABI value.
  
  Update core and provider together and rebuild. Unsupported borrowed/recursive results produce authored-source diagnostics. React/Solid hook result declarations always include `undefined`, which is what a call before readiness returns; direct factories declare the concrete result type. Generic actions and aliases of the entire fallible Result signature remain outside this contract.
- 52d7c49: Add `voo::Buffer<T>` for `u8`, `i8`, `u16`, `i16`, `u32`, `i32`, `f32` and `f64`. It crosses the ABI as the matching typed array (`Uint8Array`, `Float32Array`, ...) with one copy, and generated TypeScript declares that class. `Vec<T>` keeps mapping to `T[]`.
  
  Update core and provider together.

### Patch Changes

- af1f068: Fix defects found in the pre-release review.
  
  - core: a Store action parameter named `handle` no longer selects another Store instance, and one named `state` compiles. Destructured or `_` parameters are now a compile error instead of producing declarations that disagree with the export. An async action whose first parameter is not a `Store` handle gets the intended diagnostic.
  - provider-rust: `vooya clean` also removes isolated artifact output under `artifacts/`. A `.rs` file declaring more than one Component or Store now fails with a user-facing error naming the file; previously the later declaration silently replaced the earlier one.
  - preset: failing to reap a leftover install-lock candidate no longer aborts the install, and a failure to clear the cache destination no longer ends the rename retry early.

## 0.2.0-alpha.0

### Patch Changes

- 7fe6eb1: Resolve Rust imports through Vite so project-root paths and aliases work. Update
  Rust component styles during development and allow failed WASM loads to retry
  when components are mounted again.
  
  Propagate Store action errors when the Rust return type uses `std::result::Result`
  or `core::result::Result`, just as for the short `Result` spelling.
- c318524: Allow a Store change listener to dispose its own generated Store instance without
  holding the generated handle table borrow across synchronous notifications.
- 7bc0a50: Report unsupported fields and recursive references in resolved Store snapshot schemas instead of silently degrading their declarations. Diagnostics identify the field path and use additive Rust source positions when available; failed builds preserve the previous successful artifacts. Existing schema-v1 producers remain readable without source positions. Missing schema metadata remains explicitly unknown, including hand-written ToJs values that the current protocol cannot distinguish from missing metadata.

## 0.1.0-beta.0

### Patch Changes

- cca8100: Prepare the first 0.1 beta package set for Rust-file authoring. Keep internal
  dependencies aligned with the reviewed beta versions. Vue and React with Vite
  remain the supported path; experimental adapters retain their documented limits.
  Authors still provide a Rust/WASM toolchain; managed preset installation is
  planned separately for 0.2.
- c4a2698: Generate concrete TypeScript interfaces for derived Rust structs and unit enums
  used in component props, events, and Store snapshots. Preserve each framework's
  native Store state container. Missing schemas remain `unknown`; a known struct
  with unrepresentable fields falls back to `Record<string, unknown>` rather than
  promising an unverified shape. Includes the implementation merged in PR #122.

## 0.1.0-alpha.12

- The packaged authoring macros support an opt-in in-place component update hook for Canvas and other stateful browser surfaces.

## 0.1.0-alpha.11

- Coordinated alpha release; Rust runtime implementation is unchanged from alpha.10.

## 0.1.0-alpha.10

- Ship Rust authoring and macro crates alongside the browser runtime for installed source consumers.
- Add disposable signal subscriptions, batched transactions, reentrancy protection, tracked reactive effects, and keyed child reconciliation.
- Add signal-backed text/attributes, owned event bindings, host event emission, conditionals, and keyed loops to Rust `rsx!` authoring.

## 0.1.0-alpha.9

- Coordinated alpha release; browser runtime implementation is unchanged from alpha.8.

## 0.1.0-alpha.8

- Ship complete package metadata for the shared build-core integration; browser runtime behavior is unchanged from alpha.7.

## 0.1.0-alpha.7

- Adopt Semifold for coordinated alpha releases; browser runtime behavior is unchanged from alpha.6.

## 0.1.0-alpha.6

- Coordinated alpha release; browser runtime implementation is unchanged from alpha.5.

## 0.1.0-alpha.5

- Ship MIT and Apache-2.0 license texts in the package.

## 0.1.0-alpha.4

- Add mount cleanup callbacks that execute once in reverse order, including cleanup after a failed mount.

## 0.1.0-alpha.3

- Coordinated alpha release alongside adapter teardown and Vite HMR fixes; runtime source is unchanged from alpha.2.

## 0.1.0-alpha.2

- Unify public runtime branding and Rust crate references under Vooya.

## 0.1.0-alpha.1

- Ship Rust runtime sources and the `./rust/Cargo.toml` export for application-specific `.voo` compilation, with the structured Rust view API.

## 0.1.0-alpha.0

- Initial npm publication of the browser WASM runtime and generated JavaScript entry.
