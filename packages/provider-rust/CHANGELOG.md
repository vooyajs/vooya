# @vooya/provider-rust

## 0.2.0-alpha.2

### Minor Changes

- 814d106: Allow `async fn` Store actions. An async action takes `store: voo::Store<Self>` instead of a `self` receiver, commits through `store.dispatch`, and is declared to the host as returning a `Promise`. Argument, handle and action errors reject that promise.
  
  Update core and provider together. Async actions do not run off the main thread.
- bd1d104: Add opt-in Rust artifact groups with independent Cargo builds, target caches, WASM bindings and conversion type graphs. Vite maps each Rust import to its owning artifact, supports host dynamic imports without loading unrelated WASM, rebuilds affected groups during development, and emits a production artifact/loading manifest.
  
  Configure non-overlapping `rust.artifacts` source roots and keep heavy dependencies in their owning unit. The default remains one shared artifact. Other bundlers reject the new option until they integrate the multi-artifact builder. Store disposal releases instances while browser modules remain cached; full reload behavior is unchanged.
- 3b57564: Resolve ABI value types through Rust conversion traits and emit schema v2, preserving identities across aliases, inline modules and path overrides. Generate deterministic, reachable TypeScript types with separate input/output shapes when conversions differ. Manual conversions remain opaque (`unknown`); missing explicit metadata now fails instead of selecting a same-name type. Runtime prop categories also follow resolved aliases.
  
  Update core and the Rust provider together and rebuild artifacts. The provider still accepts legacy schema v1; runtime ABI v1 is unchanged. `ToJs` gains a default metadata associated constant and is no longer dyn-compatible. Existing concrete manual implementations need no additional member; replace `dyn ToJs` with a generic boundary or an application-owned object-safe conversion interface.
- a5d9c30: Preserve synchronous Store action return values through Rust exports and generated TypeScript bindings. Owned scalar, container and named results use output conversion metadata; standard `Result<T, JsValue>` signatures return the successful value and propagate errors. Unit actions continue to return undefined. State commits, change notifications and disposal keep their existing behavior.
  
  Breaking: an action's return value is now always converted, so an action that returned a type without `ToJs` (for example `&mut Self` for chaining, `&str`, or an alias of `Result<(), JsValue>`) no longer compiles. Return `()` or an owned ABI value.
  
  Update core and provider together and rebuild. Unsupported borrowed/recursive results produce authored-source diagnostics. React/Solid hook result declarations always include `undefined`, which is what a call before readiness returns; direct factories declare the concrete result type. Generic actions and aliases of the entire fallible Result signature remain outside this contract.
- 52d7c49: Add `voo::Buffer<T>` for `u8`, `i8`, `u16`, `i16`, `u32`, `i32`, `f32` and `f64`. It crosses the ABI as the matching typed array (`Uint8Array`, `Float32Array`, ...) with one copy, and generated TypeScript declares that class. `Vec<T>` keeps mapping to `T[]`.
  
  Update core and provider together.

### Patch Changes

- 6e2f262: Clarify generated Store declarations when snapshot conversion metadata is opaque,
  including hand-written `ToJs` conversions.
- af1f068: Fix defects found in the pre-release review.
  
  - core: a Store action parameter named `handle` no longer selects another Store instance, and one named `state` compiles. Destructured or `_` parameters are now a compile error instead of producing declarations that disagree with the export. An async action whose first parameter is not a `Store` handle gets the intended diagnostic.
  - provider-rust: `vooya clean` also removes isolated artifact output under `artifacts/`. A `.rs` file declaring more than one Component or Store now fails with a user-facing error naming the file; previously the later declaration silently replaced the earlier one.
  - preset: failing to reap a leftover install-lock candidate no longer aborts the install, and a failure to clear the cache destination no longer ends the rename retry early.
- a866b96: Reserve `Omit` among generated declaration helpers so a Rust type named `Omit`
  no longer shadows the TypeScript utility used by the generated Vue Store hook.
  Legacy schema v1 types now avoid every helper name (`Omit`, `Readonly`,
  `Promise`, ...) as well; such a type is renamed with its module prefix, or a
  numeric suffix when it has no source group.
- 4beedf4: Reject `rust.artifacts` in the Webpack and Rspack integrations before resolving the Rust toolchain, so a configuration that only Vite supports fails with the `artifact-config` diagnostic naming the Vite-only boundary instead of a toolchain error or a silently merged build. The shared guard is exported as `assertSingleRustArtifact` from `@vooya/provider-rust` and re-exported by `@vooya/build-core`; the single-artifact path is unchanged.
- 7d1cead: Write a `.gitignore` inside the generated `.vooya/` workspace so Git, formatters,
  and linters such as `vp check` skip generated Cargo output, WASM glue, and
  declarations. The file is written only when missing, so a project that tracks
  part of the workspace can edit it; `vooya clean` removes it only while it is
  unedited.
- 48218c6: Narrow the generated Vue `useName(options?)` hook options type to omit `disposeOnUnmount`. The generated hook always owns and disposes its instance, so the option was silently ignored; `useVooyaStore` keeps the explicit `disposeOnUnmount` option for manual ownership.
- Updated dependencies [814d106]
- Updated dependencies [3579265]
- Updated dependencies [4a407ca]
- Updated dependencies [af1f068]
- Updated dependencies [3b57564]
- Updated dependencies [a5d9c30]
- Updated dependencies [52d7c49]
  - @vooya/core@0.2.0-alpha.1
  - @vooya/compiler@0.2.0-alpha.1

## 0.2.0-alpha.1

### Minor Changes

- ffdb8ce: Retire the custom component source format from the current development line.
  Compile ordinary Rust Components and Stores through schema-driven bindings in
  Vite, Webpack, and Rspack. Remove the old parser, formatter, loader branches,
  declaration exports, and `buildApplication({ components })` input. Migrate
  examples and acceptance fixtures to Rust and referenced CSS. Schema-generated
  React declarations retain the host `className` prop. Existing
  applications using removed inputs or APIs must follow the migration guide;
  historical releases retain their original behavior.

### Patch Changes

- 040fef3: Require patched CSS selector and TOML parsers to avoid excessive parsing time on large flat selectors and TOML documents. Raise the postcss-selector-parser minimum to 7.1.6 and pin smol-toml to 1.9.1 while preserving the existing CSS and Cargo manifest APIs.
- 7fe6eb1: Allow generated Rust component and Store modules to retry WASM loading after a failed request. Keep pending and successful initialization shared across consumers.
- c94d8fc: Match Rust macro export names for components and Stores containing acronyms, so names such as `HTTPView` and `HTTPClient` load their WASM bindings correctly.
- 7bc0a50: Report unsupported fields and recursive references in resolved Store snapshot schemas instead of silently degrading their declarations. Diagnostics identify the field path and use additive Rust source positions when available; failed builds preserve the previous successful artifacts. Existing schema-v1 producers remain readable without source positions. Missing schema metadata remains explicitly unknown, including hand-written ToJs values that the current protocol cannot distinguish from missing metadata.
- Updated dependencies [040fef3]
- Updated dependencies [ffdb8ce]
- Updated dependencies [7fe6eb1]
- Updated dependencies [c318524]
- Updated dependencies [7bc0a50]
  - @vooya/compiler@0.2.0-alpha.0
  - @vooya/core@0.2.0-alpha.0

## 0.2.0-alpha.0

### Minor Changes

- 4230642: Move Rust compilation, schema handling, workspace management, and toolchain
  selection into `@vooya/provider-rust`. Keep `@vooya/build-core` as a compatible
  entry point sharing the same functions, error classes, and cache. Existing
  Rust projects need no configuration changes. This extraction does not add a
  public provider registry or support for another source language.

### Patch Changes

- d2f41cf: Normalize public module paths as well as their source-root prefix so dot segments do not suppress Rust root exports.

## 0.0.0

Unpublished package. Rust build implementation extracted from `@vooya/build-core`.
